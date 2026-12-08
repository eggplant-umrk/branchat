// 話し合いを「読んだ」印（DB の branch_reads）。話し合いの画面が付け、プロジェクトの画面の「新しい発言 n 件」が 0 に戻る。
// 印は補足なので、付けられなくても画面のエラーにはしない（次に開いたときに付く）。

import { createClient } from "@/lib/supabase/client";

/**
 * 同じ話し合いの呼び出しをまとめる入れ物。
 * 呼び出し中にまた頼まれたら、終わってから 1 回だけ呼び直す（続けて届いた発言の数だけ呼ばない）。
 * 単体テスト：tests/unit/branch-read.test.ts
 */
export function createReadMarker(call: (branchId: string) => Promise<unknown>) {
  const running = new Map<string, { again: boolean; done: Promise<void> }>();

  function mark(branchId: string): void {
    const current = running.get(branchId);
    if (current) {
      current.again = true;
      return;
    }
    const entry = { again: false, done: Promise.resolve() };
    running.set(branchId, entry);
    entry.done = (async () => {
      do {
        entry.again = false;
        try {
          await call(branchId);
        } catch {
          // 付けられなくても、次に開いたときに付く
        }
      } while (entry.again);
      running.delete(branchId);
    })();
  }

  /** 付けている途中の印が終わるのを待つ（長くても timeoutMs まで） */
  async function settled(timeoutMs = 1500): Promise<void> {
    if (running.size === 0) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      Promise.all(Array.from(running.values(), (entry) => entry.done)),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, timeoutMs);
      }),
    ]);
    clearTimeout(timer);
  }

  return { mark, settled };
}

const marker = createReadMarker(async (branchId) => {
  await createClient().rpc("mark_branch_read", { p_branch_id: branchId });
});

/** この話し合いを読んだことにする（待たなくてよい） */
export const markBranchRead = marker.mark;

/** 話し合いの画面からすぐ戻ったとき、付けている途中の印が終わってから数えるために待つ */
export const branchReadsSettled = marker.settled;
