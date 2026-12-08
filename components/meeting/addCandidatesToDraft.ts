// 担当J：選んだ議事録の候補を、ブランチの進行中（draft）のマージ依頼に項目として入れる。
// AI は呼ばない（候補は「論点と候補を出す」で 1 回だけ出したものを使う）。
// 「下書きを用意する・重なりを除く・入れる」は RPC add_candidates_to_draft が 1 トランザクションで行う
// （migration 0014。同時に押しても二重に入らない。対象の項目・根拠のメッセージの所属も RPC が確かめる）

import type { DraftItem } from "@/lib/ai/contracts";
import { toMergeError } from "@/components/merge/shared";
import { createClient } from "@/lib/supabase/client";
import type { Json } from "@/lib/types/database";
import { describeAddResult, parseAddCandidatesResult, pickDraftTarget, type DraftTarget } from "./meetingToDraft";

export type AddToDraftResult =
  | { ok: true; mergeRequestId: string | null; added: number; replaced: number; message: string }
  | { ok: false; message: string };

export const OPEN_REQUEST_MESSAGE =
  "この話し合いには、確かめ待ちの反映のお願いがあります。確かめが終わるまで、候補は入れられません。";

/** マージ済み・クローズのブランチで出す文言 */
export const BRANCH_CLOSED_MESSAGE = "この話し合いは反映ずみ（終わった）のため入れられません。";

/** このブランチの進行中（draft / open）のマージ依頼から、入れる先を読む */
export async function readDraftTarget(branchId: string): Promise<{ target: DraftTarget } | { error: string }> {
  const { data, error } = await createClient()
    .from("merge_requests")
    .select("id, status")
    .eq("branch_id", branchId)
    .in("status", ["draft", "open"]);
  if (error) return { error: toMergeError(error) };
  return { target: pickDraftTarget(data ?? []) };
}

/**
 * projectId は呼ぶ側との形を変えないために受け取る（所属の確かめは RPC がブランチから行う）。
 * options.replaceAi：下書きを作り直す。前に AI が入れたままの項目を消してから入れる（RPC redo_ai_draft、migration 0027）。
 * 人が手で直した・足した項目は残る
 */
export async function addCandidatesToDraft(
  _projectId: string,
  branchId: string,
  candidates: DraftItem[],
  options: { replaceAi?: boolean } = {},
): Promise<AddToDraftResult> {
  if (candidates.length === 0) return { ok: false, message: "入れる候補を選んでください。" };

  const args = { p_branch_id: branchId, p_items: candidates as unknown as Json };
  const { data, error } = options.replaceAi
    ? await createClient().rpc("redo_ai_draft", args)
    : await createClient().rpc("add_candidates_to_draft", args);
  if (error) {
    if ((error.message ?? "").includes("branch_closed")) return { ok: false, message: BRANCH_CLOSED_MESSAGE };
    return { ok: false, message: toMergeError(error) };
  }
  const result = parseAddCandidatesResult(data);
  if (!result) return { ok: false, message: "サーバーの応答の形が想定と違います。" };
  if (result.status === "open") return { ok: false, message: OPEN_REQUEST_MESSAGE };
  return {
    ok: true,
    mergeRequestId: result.mergeRequestId,
    added: result.added,
    replaced: result.replaced,
    message: describeAddResult(result.added, result.skipped, result.duplicates),
  };
}
