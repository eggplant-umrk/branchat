// 「見本の話し合い」の選び方。使い方の案内の歩み 1（話し合いの一覧の data-tour="sample-branch"）と、
// プロジェクト画面の最初の 1 行の案内（まずはこれを試してください）が、同じ話し合いを指すように 1 か所で決める。
// 画面に依らない純粋な部分だけ（単体テストで確かめる）。

import { STALE_AFTER_DAYS, branchActivityAt, isBranchStale } from "@/lib/stale";
import type { Branch } from "@/lib/types/database";

type BranchLike = Pick<Branch, "id" | "state" | "last_message_at" | "created_at">;

/** 新しく動いたものが上 */
function byActivityDesc(a: BranchLike, b: BranchLike): number {
  return branchActivityAt(b).localeCompare(branchActivityAt(a));
}

/** 見本の話し合い：話し合い中で止まっていないもののうち、いちばん新しく動いたもの（無ければ一覧でいちばん新しいもの） */
export function pickSampleBranch<T extends BranchLike>(branches: readonly T[], now: Date): T | null {
  const discussing = branches.filter((b) => b.state === "discussing" && !isBranchStale(b, STALE_AFTER_DAYS, now));
  return [...discussing].sort(byActivityDesc)[0] ?? [...branches].sort(byActivityDesc)[0] ?? null;
}
