// 担当J：議事録の候補をマージ依頼の下書きの項目にする（画面から外に出して、単体テストできるようにした）

import type { DraftItem } from "@/lib/ai/contracts";
import { dropDuplicateRows, toInsertRows, type DraftRow } from "@/components/merge/draftRows";
import type { Branch, MergeRequest, MergeRequestItem } from "@/lib/types/database";

/** マージ済み・クローズのブランチか（候補の AI も、下書きに入れるのも止める） */
export function isClosedBranchState(state: Branch["state"]): boolean {
  return state === "merged" || state === "closed";
}

/** このブランチのマージ依頼のうち、候補を入れる先 */
export type DraftTarget =
  /** 下書きがある：そこに入れる */
  | { kind: "draft"; id: string }
  /** レビュー待ちがある：入れられない */
  | { kind: "open"; id: string }
  /** 進行中が無い：下書きを作ってから入れる */
  | { kind: "none" };

/** 進行中（draft / open）のマージ依頼から、候補を入れる先を決める */
export function pickDraftTarget(requests: Pick<MergeRequest, "id" | "status">[]): DraftTarget {
  const open = requests.find((r) => r.status === "open");
  if (open) return { kind: "open", id: open.id };
  const draft = requests.find((r) => r.status === "draft");
  if (draft) return { kind: "draft", id: draft.id };
  return { kind: "none" };
}

/**
 * 選んだ候補を merge_request_items の行にする。
 * 形が合わないもの（対象が別プロジェクトなど）は外し、今ある項目と同じ内容（op・対象・タイトル）のものと、
 * 選んだ候補どうしで重なったものも外す
 */
export function candidatesToRows(
  candidates: DraftItem[],
  mergeRequestId: string,
  targets: { id: string }[],
  branchMessageIds: Set<string>,
  existing: Pick<MergeRequestItem, "op" | "target_main_item_id" | "title">[],
): { rows: DraftRow[]; skipped: number; duplicates: number } {
  const converted = toInsertRows(candidates, mergeRequestId, targets, branchMessageIds);
  const { rows, duplicates } = dropDuplicateRows(converted.rows, existing);
  return { rows, skipped: converted.skipped, duplicates };
}

/** RPC add_candidates_to_draft の戻り値 */
export type AddCandidatesRpcResult = {
  mergeRequestId: string | null;
  /** 入れる先の状態。入れる先が無かった（入れるものが無く、下書きも作らなかった）ときは null */
  status: "draft" | "open" | null;
  added: number;
  skipped: number;
  duplicates: number;
  /** 作り直したとき（redo_ai_draft）に消した、前に AI が入れた項目の数。足すだけのときは 0 */
  replaced: number;
};

/** RPC の戻り値（jsonb）を読む。形が違えば null */
export function parseAddCandidatesResult(value: unknown): AddCandidatesRpcResult | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : null);
  const added = num(v.added);
  const skipped = num(v.skipped);
  const duplicates = num(v.duplicates);
  if (added === null || skipped === null || duplicates === null) return null;
  const status = v.status === "draft" || v.status === "open" ? v.status : v.status === null ? null : undefined;
  if (status === undefined) return null;
  const mergeRequestId = typeof v.merge_request_id === "string" ? v.merge_request_id : null;
  if (status !== null && mergeRequestId === null) return null;
  const replaced = num(v.replaced) ?? 0;
  return { mergeRequestId, status, added, skipped, duplicates, replaced };
}

/** 入れた結果を日本語の 1 文にする */
export function describeAddResult(added: number, skipped: number, duplicates: number): string {
  const notes = [
    skipped > 0 ? `${skipped} 件は形が合わないため外しました` : null,
    duplicates > 0 ? `${duplicates} 件はすでに入っている項目と同じ内容なので入れませんでした` : null,
  ].filter((n): n is string => n !== null);
  const noteText = notes.length > 0 ? `（${notes.join("。")}）` : "";
  if (added === 0) return `新しく入れる項目はありませんでした${noteText}。`;
  return `候補から ${added} 件を反映のお願いの下書きに入れました${noteText}。`;
}
