"use client";

import Link from "next/link";
import { AppHeader, CrumbSep } from "@/components/site/AppHeader";

type Props = {
  projectId: string;
  projectName: string | null;
};

// ヘッダー：左にパンくず（branchat / プロジェクト名 / 議事録の取り込み）、右に UserMenu
// 狭い画面（スマホ）では 2 行目に、プロジェクトへの戻るリンク（‹）と「議事録の取り込み」（第8周）
export function MeetingHeader({ projectId, projectName }: Props) {
  const projectHref = `/projects/${projectId}`;
  return (
    <AppHeader
      current="議事録の取り込み"
      back={projectName !== null ? { href: projectHref, label: projectName } : null}
      crumbs={
        <>
          {projectName !== null && (
            <>
              <CrumbSep />
              <li className="min-w-0 truncate">
                <Link href={projectHref} className="text-slate-700 hover:text-indigo-700">
                  {projectName}
                </Link>
              </li>
            </>
          )}
          <CrumbSep />
          <li className="min-w-0 truncate font-medium text-slate-900" aria-current="page">
            議事録の取り込み
          </li>
        </>
      }
    />
  );
}
