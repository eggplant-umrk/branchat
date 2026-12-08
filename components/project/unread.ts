// 話し合いの一覧の「新しい発言 n 件」の言い方と数え方。
// 画面に依らない純粋な部分だけ（単体テスト：tests/unit/unread.test.ts）。数えるのは DB の branch_unread_counts。

/** 画面に出す数の上限。DB は 100 で頭打ちにして返すので、これを超えたら「99+」にする */
const MAX_SHOWN = 99;

/** DB の行（話し合いの id と数）を、id から引ける形にする。0 件・おかしな数は入れない */
export function unreadByBranch(
  rows: readonly { branch_id: string; unread: number }[] | null | undefined,
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const row of rows ?? []) {
    if (Number.isFinite(row.unread) && row.unread > 0) counts[row.branch_id] = row.unread;
  }
  return counts;
}

/** 一覧に出ている話し合いの、新しい発言の合計（スマホの上のほうの 1 行に出す。一覧の印と同じ数を足すだけ） */
export function totalUnread(branches: readonly { id: string }[], unread: Record<string, number>): number {
  return branches.reduce((sum, branch) => sum + (unread[branch.id] ?? 0), 0);
}

/**
 * 印の言葉。新しい発言が無ければ null。
 * shown は画面に見える文字、full は読み上げと、印に重ねたときの文（違うのは 99 件を超えたときだけ）
 */
export function unreadLabel(count: number | undefined): { shown: string; full: string } | null {
  if (!count || count <= 0) return null;
  return count > MAX_SHOWN
    ? { shown: `新しい発言 ${MAX_SHOWN}+ 件`, full: `新しい発言 ${MAX_SHOWN} 件以上` }
    : { shown: `新しい発言 ${count} 件`, full: `新しい発言 ${count} 件` };
}
