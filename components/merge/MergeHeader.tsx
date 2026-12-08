"use client";

import Link from "next/link";
import { AppHeader } from "@/components/site/AppHeader";

export type Crumb = { label: string; href?: string };

// ヘッダー：左にパンくず、右に UserMenu
// 狭い画面（スマホ）では 2 行：1 行目にロゴのマークと押す所、2 行目に 1 つ上への戻るリンク（‹）と今のページの名前
// （1 行に全部を並べると「見· / 1· /」や「反」のように切れて読めないため。第8周）
export function MergeHeader({ crumbs }: { crumbs: Crumb[] }) {
  const last = crumbs.length - 1;
  const parent = crumbs
    .slice(0, Math.max(last, 0))
    .reverse()
    .find((c) => c.href);
  return (
    <AppHeader
      current={crumbs[last]?.label ?? null}
      back={parent?.href ? { href: parent.href, label: parent.label } : null}
      crumbs={crumbs.map((crumb, i) => (
        <li key={`${i}-${crumb.label}`} className="flex min-w-0 items-center gap-2">
          <span aria-hidden className="text-slate-400">
            /
          </span>
          {crumb.href ? (
            <Link href={crumb.href} className="min-w-0 truncate text-slate-700 hover:text-indigo-700">
              {crumb.label}
            </Link>
          ) : (
            <span className="min-w-0 truncate font-medium text-slate-900" aria-current="page">
              {crumb.label}
            </span>
          )}
        </li>
      ))}
    />
  );
}
