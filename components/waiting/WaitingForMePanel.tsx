"use client";

// 自分待ちの一覧：自分の番の未完了の main 項目、担当が自分の未完了のやること、owner なら open のマージ依頼、
// 自分が出したマージ依頼で決まったことが先に変わったものを、待たせている時間の長い順に並べる。
// 見直し日・期限を過ぎたものは色で区別する。

import type { ReactNode } from "react";
import Link from "next/link";
import { MAIN_ITEM_KIND_LABEL } from "@/lib/types/database";
import {
  CHANGED_SINCE_MARK,
  countOverdue,
  describeItemBranch,
  describeWaiting,
  waitingActionLabel,
  waitingTitle,
  WAITING_HINT,
  type WaitingEntry,
} from "@/lib/waiting";
import { useWords } from "@/lib/useWords";
import { useWaitingList } from "./useWaitingList";

type Props = {
  projectId: string;
};

export function WaitingForMePanel({ projectId }: Props) {
  const t = useWords();
  const { state, reload } = useWaitingList(projectId);
  const entries = state.status === "ready" ? state.entries : [];
  const overdue = countOverdue(entries);

  return (
    <section
      aria-labelledby="waiting-heading"
      className="rounded-lg border border-slate-200 bg-white text-slate-900"
    >
      <div className="border-b border-slate-200 px-4 py-2">
        <div className="flex items-center justify-between gap-2">
          <h2 id="waiting-heading" className="text-sm font-semibold text-slate-900">
            あなたの番
            {state.status === "ready" && (
              <span className="ml-2 font-normal text-slate-500">{entries.length} 件</span>
            )}
          </h2>
          {state.status === "ready" && entries.length > 0 && (
            <span className="text-xs text-slate-500">番が来た順</span>
          )}
        </div>
        {/* 第8周 G1：何を数えているかを一言添える（H1 で担当のやること・先に変わった反映のお願いも数えるようにした） */}
        <p className="mt-0.5 text-xs text-slate-500" data-testid="waiting-hint">
          {t(WAITING_HINT)}
        </p>
      </div>

      {state.status === "loading" && <Notice>読み込み中…</Notice>}
      {state.status === "signed_out" && <Notice>ログインすると、あなたの番のものが出ます。</Notice>}
      {state.status === "not_found" && <Notice>見つからないか、権限がありません。</Notice>}
      {state.status === "error" && (
        <p className="px-4 py-3 text-sm">
          <span className="text-red-600">{state.message}</span>
          <button
            type="button"
            onClick={reload}
            className="ml-3 rounded-md border border-slate-300 px-2 py-1 text-sm text-slate-900 hover:bg-slate-50"
          >
            もう一度読み込む
          </button>
        </p>
      )}
      {state.status === "ready" && entries.length === 0 && (
        <Notice>いまあなたの番のものはありません</Notice>
      )}
      {state.status === "ready" && entries.length > 0 && (
        <>
          {overdue > 0 && (
            <p className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900">
              見直し日か期限を過ぎたものが {overdue} 件あります。
            </p>
          )}
          <ul className="divide-y divide-slate-100">
            {entries.map((entry) => (
              <WaitingRow key={entry.key} entry={entry} />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function WaitingRow({ entry }: { entry: WaitingEntry }) {
  const t = useWords();
  const rowTone = entry.dueOverdue
    ? "border-l-4 border-l-red-400 bg-red-50/40"
    : entry.reviewOverdue
      ? "border-l-4 border-l-amber-400 bg-amber-50/50"
      : "";
  const what = entry.itemKind ? MAIN_ITEM_KIND_LABEL[entry.itemKind] : t("反映のお願い");
  const actionLabel = t(waitingActionLabel(entry));
  const title = waitingTitle(entry, t);

  return (
    <li className={`flex items-start gap-3 px-4 py-3 ${rowTone}`}>
      <div className="min-w-0 flex-1">
        <p className="break-words text-sm font-medium text-slate-900">
          <Link href={entry.href} className="hover:text-indigo-600 hover:underline">
            {title}
          </Link>
        </p>
        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
          <span>{what}</span>
          <span className={entry.dueOverdue || entry.reviewOverdue ? "font-medium text-slate-700" : undefined}>
            {describeWaiting(entry)}
          </span>
          {entry.dueOverdue && (
            <span className="rounded bg-red-100 px-1.5 py-0.5 font-medium text-red-800">
              期限を過ぎています
            </span>
          )}
          {entry.reviewOverdue && (
            <span className="rounded bg-amber-100 px-1.5 py-0.5 font-medium text-amber-800">
              見直し日を過ぎています
            </span>
          )}
          {entry.changedSince && (
            <span
              data-testid="waiting-changed-since"
              className="rounded bg-amber-100 px-1.5 py-0.5 font-medium text-amber-800"
            >
              {t(CHANGED_SINCE_MARK)}
            </span>
          )}
        </p>
        {entry.branch && (
          <p className="mt-1 text-xs text-slate-500">
            <span className="rounded bg-indigo-50 px-1.5 py-0.5 font-medium text-indigo-700">
              {t(describeItemBranch(entry.branch))}
            </span>
            <Link
              href={entry.branch.latestBranchHref}
              className="ml-2 break-words text-indigo-600 hover:underline"
            >
              「{entry.branch.latestBranchTitle}」を開く
            </Link>
          </p>
        )}
      </div>
      <Link
        href={entry.href}
        aria-label={`${title}：${actionLabel}`}
        className="shrink-0 rounded-md bg-indigo-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-indigo-700"
      >
        {actionLabel}
      </Link>
    </li>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return <p className="px-4 py-3 text-sm text-slate-500">{children}</p>;
}
