"use client";

// プロジェクトの画面から、反映のお願いの一覧へ 1 回で行く入口（第7周 PB）

import Link from "next/link";
import { useWords } from "@/lib/useWords";

export function RequestsLink({ projectId }: { projectId: string }) {
  const t = useWords();
  return (
    <Link
      href={`/projects/${projectId}/requests`}
      data-testid="requests-link"
      className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm hover:bg-slate-50"
    >
      <span>
        <span className="font-medium text-indigo-600">{t("反映のお願いの一覧")}</span>
        <span className="mt-0.5 block text-xs text-slate-500">{t("進めているもの・反映ずみ・見送りを並べて見る")}</span>
      </span>
      <span aria-hidden className="text-slate-400">
        ›
      </span>
    </Link>
  );
}
