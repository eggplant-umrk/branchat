// プロジェクト画面の話し合いの一覧の並び。一覧（BranchPanel）と、1 つ目の話し合いの最後の発言を読む所（useProjectData）が、
// 同じ並びを使うように 1 か所で決める。画面に依らない純粋な部分だけ（単体テスト：tests/unit/branch-order.test.ts）。

import { STALE_AFTER_DAYS, branchActivityAt, isBranchStale } from "@/lib/stale";
import { BRANCH_STATE_LABEL, type Branch, type BranchState } from "@/lib/types/database";

type BranchLike = Pick<Branch, "id" | "state" | "last_message_at" | "created_at">;

// 「放置」の欄は先頭にまとめて出すので、状態ごとの欄からは外す
const STATES = (Object.keys(BRANCH_STATE_LABEL) as BranchState[]).filter((s) => s !== "stale");

/** 新しく動いたものが上 */
function byActivityDesc(a: BranchLike, b: BranchLike): number {
  return branchActivityAt(b).localeCompare(branchActivityAt(a));
}

/**
 * 一覧の欄を上から順に返す（空の欄は入れない）。
 * 先頭は止まっているもの（DB の状態が stale のもの ＋ 話し合い中・反映のお願い中で発言が途絶えたもの。DB は書き換えない）。
 * 続いて状態ごと（話し合い中 → 反映のお願い中 → 反映ずみ → 終わった）。欄の中は新しく動いたものが上
 */
export function groupBranches<T extends BranchLike>(
  branches: readonly T[],
  now: Date,
): { state: BranchState; list: T[] }[] {
  const isStale = (b: T) => b.state === "stale" || isBranchStale(b, STALE_AFTER_DAYS, now);
  const rest = branches.filter((b) => !isStale(b));
  const groups: { state: BranchState; list: T[] }[] = [
    { state: "stale", list: branches.filter(isStale) },
    ...STATES.map((state) => ({ state, list: rest.filter((b) => b.state === state) })),
  ];
  return groups
    .filter((group) => group.list.length > 0)
    .map((group) => ({ ...group, list: group.list.sort(byActivityDesc) }));
}

/** 一覧でいちばん上に出る話し合い（1 つも無ければ null） */
export function firstBranch<T extends BranchLike>(branches: readonly T[], now: Date): T | null {
  return groupBranches(branches, now)[0]?.list[0] ?? null;
}
