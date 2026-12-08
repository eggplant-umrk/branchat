"use client";

import { AppHeader, CrumbSep } from "@/components/site/AppHeader";

// ヘッダー：左にパンくず（branchat / プロジェクト名）、右に UserMenu
// 狭い画面（スマホ）では 2 行目にプロジェクト名を読める幅で出す（第8周：「見…」と切れていた）
export function ProjectHeader({ projectName }: { projectName?: string }) {
  return (
    <AppHeader
      current={projectName ?? null}
      crumbs={
        projectName !== undefined && (
          <>
            <CrumbSep />
            <li className="min-w-0 truncate text-slate-900">{projectName}</li>
          </>
        )
      }
    />
  );
}
