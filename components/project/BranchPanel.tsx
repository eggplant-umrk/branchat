"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { STALE_AFTER_DAYS, branchIdleDays } from "@/lib/stale";
import {
  BRANCH_STATE_LABEL,
  MAIN_ITEM_KIND_LABEL,
  type Branch,
  type MainItem,
} from "@/lib/types/database";
import { useWords } from "@/lib/useWords";
import { groupBranches } from "./branchOrder";
import { CreateBranchForm } from "./CreateBranchForm";
import { formatDateTime } from "./format";
import { pickSampleBranch } from "./sampleBranch";
import { unreadLabel } from "./unread";
import type { LastMessage } from "./useProjectData";

/** 画面のほかの所（いちばん上の 1 行の案内）から「新しい話し合い」の欄を開く合図 */
export const OPEN_NEW_BRANCH_EVENT = "branchchat:open-new-branch";

type Props = {
  projectId: string;
  userId: string;
  branches: Branch[];
  mainItems: MainItem[];
  /** 一覧の 1 つ目の話し合いの最後の発言（無ければ null） */
  lastMessage: LastMessage | null;
  /** 話し合いの id → 自分でない人の新しい発言の数 */
  unread: Record<string, number>;
  /** 読み込んだ時刻（放置の判定に使う。日数は 7 日に固定） */
  now: Date;
};

export function BranchPanel({
  projectId,
  userId,
  branches,
  mainItems,
  lastMessage,
  unread,
  now,
}: Props) {
  const [creating, setCreating] = useState(false);
  const t = useWords();

  // いちばん上の 1 行の案内の「新しい話し合い」：欄を開いて、そこまで画面を動かす
  useEffect(() => {
    const open = () => {
      setCreating(true);
      requestAnimationFrame(() =>
        document.querySelector('[data-tour="branch-form"]')?.scrollIntoView({ block: "center", behavior: "auto" }),
      );
    };
    window.addEventListener(OPEN_NEW_BRANCH_EVENT, open);
    return () => window.removeEventListener(OPEN_NEW_BRANCH_EVENT, open);
  }, []);
  const itemById = new Map(mainItems.map((item) => [item.id, item]));

  // 使い方の案内の歩み 1 で指す話し合い：話し合い中のうち、いちばん新しく動いたもの（無ければ一覧の先頭）
  // （最初の 1 行の案内も同じ話し合いを指すよう、選び方は sampleBranch.ts の 1 か所）
  const sampleBranchId = pickSampleBranch(branches, now)?.id ?? null;

  function renderBranch(branch: Branch, showStale: boolean) {
    const parent = branch.parent_main_item_id ? itemById.get(branch.parent_main_item_id) : undefined;
    const idleDays = branchIdleDays(branch, now);
    const unreadText = unreadLabel(unread[branch.id]);
    return (
      <li key={branch.id}>
        <Link
          href={`/projects/${projectId}/branches/${branch.id}`}
          className="block px-4 py-3 hover:bg-slate-50"
          data-tour={branch.id === sampleBranchId ? "sample-branch" : undefined}
        >
          <div className="flex items-baseline justify-between gap-2">
            {/* 新しい発言の印があるときは、題名を 1 行で切る（印の幅で題名が折り返して、行が高くならないように） */}
            <span
              className={`min-w-0 text-sm font-medium text-slate-900 ${unreadText ? "truncate" : "break-words"}`}
              title={unreadText ? branch.title : undefined}
            >
              {showStale && (
                <span className="mr-2 rounded bg-amber-100 px-1.5 py-0.5 text-xs font-normal text-amber-800">
                  止まっている
                </span>
              )}
              {branch.title}
            </span>
            <span className="shrink-0 text-xs text-slate-500">
              {/* 新しい発言の印。「最後の発言」の文字と入れ替えて、題名の幅を残す（読み上げには残す） */}
              {unreadText && (
                <span
                  className="relative mr-1 rounded-full bg-indigo-600 px-1.5 py-0.5 text-[11px] font-medium text-white"
                  title={t(unreadText.full)}
                  data-testid="unread-badge"
                >
                  <span aria-hidden="true">{t(unreadText.shown)}</span>
                  <span className="sr-only">{t(unreadText.full)}</span>
                </span>
              )}
              {/* 何の時刻か書く（第8周 F8：反映のお願いの一覧の「出した」時刻と見比べて、ずれに見えたため） */}
              {branch.last_message_at ? (
                <span className="relative">
                  <span className={unreadText ? "sr-only" : undefined}>最後の発言 </span>
                  {formatDateTime(branch.last_message_at)}
                </span>
              ) : (
                "発言なし"
              )}
            </span>
          </div>
          {showStale && (
            <p className="mt-1 text-xs text-amber-800">
              {branch.last_message_at ? "最後の発言から" : "作ってから発言なしで"} {idleDays} 日
              {branch.state !== "stale" && (
                <span className="ml-2 text-slate-500">（状態：{t(BRANCH_STATE_LABEL[branch.state])}）</span>
              )}
            </p>
          )}
          {parent && (
            <p className="mt-1 truncate text-xs text-slate-500">
              {/* 「やること：…」だけだと話し手に見えかけるので、何の行かを頭に付ける（第9周） */}
              {t("もとの項目")}：{MAIN_ITEM_KIND_LABEL[parent.kind]}／{parent.title}
            </p>
          )}
          {/* 最後の発言（話し手：中身）は一覧の 1 つ目だけ。会話していることが最初に分かるように */}
          {branch.id === lastMessage?.branchId && (
            <p className="mt-1 truncate text-xs text-slate-700" data-testid="last-message-line">
              {lastMessage.line}
            </p>
          )}
        </Link>
      </li>
    );
  }

  return (
    <section aria-labelledby="branches-heading" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* tabIndex：スマホの上のほうの「新しい発言 n 件 →」から、ここへ移る */}
        <h2
          id="branches-heading"
          tabIndex={-1}
          className="scroll-mt-4 text-lg font-semibold text-slate-900 outline-none"
        >
          {t("話し合い")}
        </h2>
        <div className="flex items-center gap-2">
          {!creating && (
            <button
              type="button"
              onClick={() => setCreating(true)}
              data-tour="new-branch"
              className="rounded-md bg-indigo-600 px-3 py-1.5 text-sm text-white hover:bg-indigo-700"
            >
              {t("新しい話し合い")}
            </button>
          )}
        </div>
      </div>
      {creating && (
        <div className="rounded-lg border border-slate-200 bg-white p-4" data-tour="branch-form">
          <CreateBranchForm
            projectId={projectId}
            userId={userId}
            parentMainItemId={null}
            submitLabel={t("話し合いを始める")}
            allowMinutes
            tourSample
            onCancel={() => setCreating(false)}
          />
        </div>
      )}
      {branches.length === 0 ? (
        <p className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm text-slate-500">
          {t("話し合いはまだありません。「新しい話し合い」から始めてください（会議の議事録を貼って始めることもできます）。")}
        </p>
      ) : (
        <>
          {groupBranches(branches, now).map(({ state, list }) =>
            state === "stale" ? (
              <div key={state} className="rounded-lg border border-amber-300 bg-white">
                <h3 className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm font-semibold text-amber-900">
                  {STALE_AFTER_DAYS} 日以上止まっている
                  <span className="ml-2 font-normal text-amber-800">{list.length} 件</span>
                </h3>
                <ul className="divide-y divide-slate-100">{list.map((branch) => renderBranch(branch, true))}</ul>
              </div>
            ) : (
              <div key={state} className="rounded-lg border border-slate-200 bg-white">
                <h3 className="border-b border-slate-200 px-4 py-2 text-sm font-semibold text-slate-900">
                  {t(BRANCH_STATE_LABEL[state])}
                  <span className="ml-2 font-normal text-slate-500">{list.length} 件</span>
                </h3>
                <ul className="divide-y divide-slate-100">{list.map((branch) => renderBranch(branch, false))}</ul>
              </div>
            ),
          )}
        </>
      )}
    </section>
  );
}
