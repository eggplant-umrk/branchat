"use client";

import Link from "next/link";
import { AppHeader, CrumbSep } from "@/components/site/AppHeader";

type Props = {
  projectId: string;
  projectName: string | null;
  branchTitle: string | null;
};

// ヘッダー：左にパンくず（branchat / プロジェクト名 / ブランチ名）、右に UserMenu
// 狭い画面（スマホ）では 2 行：2 行目にプロジェクトへの戻るリンク（‹）と話し合いの名前
// （1 行に全部を並べると「秋」のように 1 文字に切れて読めないため。第8周）
export function BranchHeader({ projectId, projectName, branchTitle }: Props) {
  const projectHref = `/projects/${projectId}`;
  return (
    <AppHeader
      current={branchTitle ?? projectName}
      back={branchTitle !== null && projectName !== null ? { href: projectHref, label: projectName } : null}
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
          {branchTitle !== null && (
            <>
              <CrumbSep />
              <li className="min-w-0 truncate font-medium text-slate-900" aria-current="page">
                {branchTitle}
              </li>
            </>
          )}
        </>
      }
    />
  );
}
