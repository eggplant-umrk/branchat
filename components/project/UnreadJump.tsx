"use client";

import type { MouseEvent } from "react";
import { useWords } from "@/lib/useWords";
import { unreadLabel } from "./unread";

/**
 * スマホの幅（640px 未満）だけ：新しい発言があるとき、画面の上のほうに出す 1 行（第9周 K3）。
 * 話し合いの一覧がずっと下にあって、印に気づけないため。押すと一覧の見出しへ移る（履歴は増やさない）。
 * 0 件のときは何も出さない
 */
export function UnreadJump({ count }: { count: number }) {
  const t = useWords();
  const label = unreadLabel(count);
  if (!label) return null;

  function jump(e: MouseEvent<HTMLButtonElement>) {
    // Next.js 16 は前に開いた画面を隠して残すので、同じ画面（main）の中の見出しを探す
    const heading = e.currentTarget.closest("main")?.querySelector<HTMLElement>("#branches-heading");
    if (!heading) return;
    heading.focus({ preventScroll: true });
    heading.scrollIntoView({ block: "start", behavior: "auto" });
  }

  return (
    <button
      type="button"
      onClick={jump}
      data-testid="unread-jump"
      className="mb-3 flex min-h-10 w-full items-center justify-between gap-2 rounded-md border border-indigo-200 bg-white px-3 text-left text-sm font-medium text-indigo-700 hover:bg-indigo-50 sm:hidden"
    >
      <span className="relative min-w-0 truncate">
        <span aria-hidden="true">{t(label.shown)}</span>
        <span className="sr-only">{t(`${label.full}。話し合いの一覧へ移る`)}</span>
      </span>
      <span aria-hidden="true">→</span>
    </button>
  );
}
