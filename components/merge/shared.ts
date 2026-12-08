// マージ依頼・変更履歴の画面で共通に使うもの（担当A）

import { toJapaneseError } from "@/lib/supabase/hooks";
import { conclusionErrorMessage } from "@/components/items/conclusion";
import { MERGE_OP_LABEL, type MemberRole, type MergeOp } from "@/lib/types/database";

/**
 * 反映のお願いの画面で、項目に付ける札（足す・変える・終える）。
 * 「足す」はすぐ横の「項目を足す」ボタンと同じ言葉で紛らわしいので「新しく追加」にする（第8周 G2）。
 * エンジニアモードの言い換え（lib/words.ts）には「足す」が無いので、どちらのモードでも同じ
 */
export const MERGE_ITEM_OP_LABEL: Record<MergeOp, string> = { ...MERGE_OP_LABEL, add: "新しく追加" };

export type MemberName = {
  user_id: string;
  role: MemberRole;
  display_name: string;
};

/** マージの RPC・トリガーのエラーコードを日本語にする。ほかは toJapaneseError に任せる */
export function toMergeError(error: { message?: string; code?: string } | null | undefined): string {
  const message = error?.message ?? "";
  if (message.includes("merge_requests_one_active_per_branch") || error?.code === "23505") {
    return "この話し合いには、すでに進めている反映のお願いがあります。画面を読み直してください。";
  }
  if (message.includes("merge_request_locked")) {
    return "項目を変えられるのは下書きのあいだだけです（確かめ待ち・反映ずみ・見送りは変えられません）。";
  }
  if (message.includes("branch_closed")) {
    return "反映ずみ・終わった話し合いでは、反映のお願いを作ったり確かめてもらったりできません。";
  }
  const conclusionError = conclusionErrorMessage(message);
  if (conclusionError) return conclusionError;
  if (message.includes("update_no_change")) {
    return "「変える」の項目に、今と違う中身がありません。その項目を消すか、変える中身を入れてください。";
  }
  if (message.includes("target_not_in_project")) return "対象の項目が、このプロジェクトのものではありません。";
  if (message.includes("target_missing")) return "対象の項目が見つかりません（消された可能性があります）。";
  if (message.includes("target_required")) return "「変える」「終える」は、対象の項目を選んでください。";
  if (message.includes("source_not_in_branch")) return "根拠の発言が、この話し合いのものではありません。";
  if (message.includes("person_not_member")) return "担当者・番の人は、プロジェクトのメンバーから選んでください。";
  if (message.includes("no_items")) return "項目が 1 つもありません。先に項目を足してください。";
  if (message.includes("not_draft")) return "この反映のお願いは下書きではありません。画面を読み直してください。";
  if (message.includes("not_open")) return "この反映のお願いは確かめ待ちではありません。画面を読み直してください。";
  if (message.includes("user_not_found")) return toJapaneseError(error);
  if (message.includes("not_found")) return "反映のお願いが見つからないか、権限がありません。";
  if (message.includes("main_items_title_check")) return "タイトルは 1〜200 文字にしてください。";
  return toJapaneseError(error);
}

/** "2026-11-28" → "2026/11/28" */
export function formatDate(date: string): string {
  return date.replaceAll("-", "/");
}

/** timestamptz → "2026/11/28 14:05" */
export function formatDateTime(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const inputClass = "mt-1 block w-full rounded-md border border-slate-300 px-2 py-1.5 text-slate-900 placeholder:text-slate-500";
export const primaryButton =
  "rounded-md bg-indigo-600 px-3 py-1.5 text-sm text-white hover:bg-indigo-700 disabled:opacity-50";
export const secondaryButton =
  "rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-900 hover:bg-slate-50 disabled:opacity-50";
