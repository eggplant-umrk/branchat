"use client";

// 自分待ちの件数のバッジ（ボタンやタブの横に置く小さな部品）。
// 読み込み中・エラーのときは何も出さない。見直し日・期限を過ぎたものがあれば色を変える。

import { countOverdue } from "@/lib/waiting";
import { useWaitingList } from "./useWaitingList";

type Props = {
  projectId: string;
};

export function WaitingCountBadge({ projectId }: Props) {
  const { state } = useWaitingList(projectId);
  if (state.status !== "ready") return null;

  const count = state.entries.length;
  const overdue = countOverdue(state.entries);
  const tone =
    count === 0
      ? "bg-slate-100 text-slate-500"
      : overdue > 0
        ? "bg-amber-500 text-white"
        : "bg-indigo-600 text-white";
  const label =
    overdue > 0
      ? `あなたの番 ${count} 件（うち見直し日か期限を過ぎたもの ${overdue} 件）`
      : `あなたの番 ${count} 件`;

  return (
    <span
      title={label}
      aria-label={label}
      className={`inline-flex min-w-5 items-center justify-center rounded-full px-1.5 py-0.5 text-xs font-medium ${tone}`}
    >
      {count}
    </span>
  );
}
