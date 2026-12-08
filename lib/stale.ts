// 放置の検知（定期処理は作らず、画面を開いたときに計算する）
// どれも純粋な関数。今の時刻は引数 now で受け取る（テストで時刻を固定できるように）。
// DB の branches.state は書き換えない。

import type { Branch, MainItem } from "@/lib/types/database";

/** 止まっている（放置）とみなす日数。設定欄は設けず 7 日に固定する（projects.stale_after_days の列は使わない） */
export const STALE_AFTER_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** 放置かどうかを見る状態（まだ動いているはずのもの） */
const ACTIVE_STATES: ReadonlySet<Branch["state"]> = new Set(["discussing", "merge_pending"]);

type BranchLike = Pick<Branch, "state" | "last_message_at" | "created_at">;
type ItemLike = Pick<MainItem, "status" | "next_review_date" | "due_date">;

/** 最後に動いた時刻（最後の発言、発言が無ければ作った時刻） */
export function branchActivityAt(branch: Pick<Branch, "last_message_at" | "created_at">): string {
  return branch.last_message_at ?? branch.created_at;
}

/** 最後に動いてから何日経ったか（切り捨て。時刻が読めなければ 0） */
export function branchIdleDays(
  branch: Pick<Branch, "last_message_at" | "created_at">,
  now: Date,
): number {
  const at = new Date(branchActivityAt(branch)).getTime();
  if (Number.isNaN(at)) return 0;
  return Math.max(0, Math.floor((now.getTime() - at) / DAY_MS));
}

/**
 * ブランチが放置か：議論中かマージ待ちで、最後に動いてから staleAfterDays 日より長く経っている。
 * （ちょうど staleAfterDays 日はまだ放置ではない）
 */
export function isBranchStale(branch: BranchLike, staleAfterDays: number, now: Date): boolean {
  if (!ACTIVE_STATES.has(branch.state)) return false;
  const at = new Date(branchActivityAt(branch)).getTime();
  if (Number.isNaN(at)) return false;
  return now.getTime() - at > staleAfterDays * DAY_MS;
}

/** 日本時間での今日の日付（"YYYY-MM-DD"） */
export function jstToday(now: Date): string {
  return new Date(now.getTime() + JST_OFFSET_MS).toISOString().slice(0, 10);
}

/** 日付（"YYYY-MM-DD"）が日本時間の今日より前か。今日はまだ過ぎていない */
function isBeforeJstToday(date: string | null, now: Date): boolean {
  if (!date) return false;
  return date.slice(0, 10) < jstToday(now);
}

/** 未完了の項目で、見直し日（next_review_date）を過ぎているか */
export function isReviewOverdue(item: ItemLike, now: Date): boolean {
  return item.status === "open" && isBeforeJstToday(item.next_review_date, now);
}

/** 未完了の項目で、期限（due_date）を過ぎているか */
export function isDueOverdue(item: ItemLike, now: Date): boolean {
  return item.status === "open" && isBeforeJstToday(item.due_date, now);
}
