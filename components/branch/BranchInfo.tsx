"use client";

import { useState } from "react";
import Link from "next/link";
import { STALE_AFTER_DAYS, branchIdleDays, isBranchStale } from "@/lib/stale";
import {
  BRANCH_ORIGIN_LABEL,
  BRANCH_STATE_LABEL,
  MAIN_ITEM_KIND_LABEL,
  type Branch,
  type MainItem,
} from "@/lib/types/database";
import { statusSuffix } from "@/lib/itemStatus";
import { useWords } from "@/lib/useWords";

export type ParentItem = Pick<MainItem, "id" | "kind" | "title" | "status">;

type Props = {
  branch: Branch;
  parent: ParentItem | null;
  /** 却下したマージ依頼の数（担当L）。1 件以上なら、中身を見られるマージ依頼の画面へのリンクを出す */
  rejectedCount?: number;
};

const STATE_COLOR: Record<Branch["state"], string> = {
  discussing: "bg-indigo-50 text-indigo-700 border-indigo-200",
  merge_pending: "bg-amber-50 text-amber-700 border-amber-200",
  merged: "bg-emerald-50 text-emerald-700 border-emerald-200",
  stale: "bg-slate-100 text-slate-600 border-slate-200",
  closed: "bg-slate-100 text-slate-600 border-slate-200",
};

// 上部：ブランチの状態と、親の main 項目（あれば）
export function BranchInfo({ branch, parent, rejectedCount = 0 }: Props) {
  // 一覧で「放置」と出るのにここで「議論中」と出る食い違いをなくす（第1周の確かめ）。DB の state は書き換えない
  const [now] = useState(() => new Date());
  const t = useWords();
  // 日数は一覧と同じく 7 日に固定
  const stale = isBranchStale(branch, STALE_AFTER_DAYS, now);
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-slate-200 bg-white px-4 py-2 text-sm">
      <div className="flex items-center gap-2">
        <span className="text-slate-500">状態</span>
        <span
          data-testid="branch-state"
          className={`rounded-full border px-2 py-0.5 text-xs font-medium ${STATE_COLOR[branch.state]}`}
        >
          {t(BRANCH_STATE_LABEL[branch.state])}
        </span>
        {stale && (
          <span className="rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800">
            止まっている・最後の発言から {branchIdleDays(branch, now)} 日
          </span>
        )}
        {branch.origin === "meeting" && (
          <span className="rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-xs font-medium text-sky-700">
            {BRANCH_ORIGIN_LABEL.meeting}から
          </span>
        )}
      </div>
      {parent && (
        <div className="flex min-w-0 items-center gap-2">
          <span className="shrink-0 text-slate-500">{t("もとの項目")}</span>
          <span className="shrink-0 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-xs text-slate-700">
            {MAIN_ITEM_KIND_LABEL[parent.kind]}
          </span>
          <span className="min-w-0 truncate text-slate-900">{parent.title}</span>
          {statusSuffix(parent) && <span className="shrink-0 text-xs text-slate-500">{statusSuffix(parent)}</span>}
        </div>
      )}
      <div className="ml-auto flex flex-wrap items-center justify-end gap-2 sm:shrink-0 sm:flex-nowrap">
        {/* 担当L：却下したマージ依頼の中身（項目・却下した人・日時）は、マージ依頼の画面の「これまでのマージ依頼」で見る */}
        {rejectedCount > 0 && (
          <Link
            href={`/projects/${branch.project_id}/branches/${branch.id}/merge#past`}
            className="rounded-md border border-red-200 bg-red-50 px-2 py-1 text-xs text-red-700 hover:bg-red-100"
          >
            {t(`見送った反映のお願い ${rejectedCount} 件を見る`)}
          </Link>
        )}
        {/* 担当A：マージ依頼の画面へ */}
        <Link
          href={`/projects/${branch.project_id}/branches/${branch.id}/merge`}
          className="rounded-md border border-slate-300 px-2 py-1 text-xs text-slate-900 hover:bg-slate-50"
        >
          {t("反映のお願い")}
        </Link>
      </div>
    </div>
  );
}
