"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { isDueOverdue, isReviewOverdue } from "@/lib/stale";
import {
  MAIN_ITEM_KIND_LABEL,
  MAIN_ITEM_STATUS_LABEL,
  type MainItem,
  type MainItemKind,
  type MainItemStatus,
} from "@/lib/types/database";
import { shortenConclusion } from "@/components/items/conclusion";
import { useWords } from "@/lib/useWords";
import { CreateBranchForm } from "./CreateBranchForm";
import { MainItemForm } from "./MainItemForm";
import { formatDate } from "./format";
import { markJustPlaced, takeJustPlaced, type JustKind } from "./justPlaced";
import { readTourState } from "@/components/tour/tourStore";
import { isShowingPlaced } from "@/components/tour/tourSteps";
import { EMPTY_FILTER, filterMainItems, isFilterActive, NO_ASSIGNEE, type MainFilter } from "./mainFilter";
import type { MemberWithProfile } from "./useProjectData";

const KINDS = Object.keys(MAIN_ITEM_KIND_LABEL) as MainItemKind[];
const STATUS_ORDER: Record<MainItemStatus, number> = { open: 0, done: 1, superseded: 2 };
const STATUS_BADGE: Record<MainItemStatus, string> = {
  open: "bg-indigo-50 text-indigo-700",
  done: "bg-emerald-50 text-emerald-700",
  superseded: "bg-slate-100 text-slate-500",
};

type Props = {
  projectId: string;
  userId: string;
  items: MainItem[];
  members: MemberWithProfile[];
  /** 読み込んだ時刻（見直し日・期限の判定に使う） */
  now: Date;
  onChanged: () => void;
};

export function MainPanel({ projectId, userId, items, members, now, onChanged }: Props) {
  const nameById = new Map(members.map((m) => [m.user_id, m.display_name]));
  const t = useWords();
  const reviewOverdueCount = items.filter((item) => isReviewOverdue(item, now)).length;
  const dueOverdueCount = items.filter((item) => isDueOverdue(item, now)).length;
  /** 未完了 → 完了 → 置き換え済み。未完了の中では、見直し日・期限を過ぎたものを上に */
  const needsAttention = (item: MainItem) => isReviewOverdue(item, now) || isDueOverdue(item, now);

  // 反映した直後・「決まったことにする」の直後に来たとき：いま載った項目を 2 秒ほど淡く光らせ、札はこの訪問の間だけ出す
  // （足した項目は「いま載った」、反映で変えた・終えた項目は「いま変わった」。第9周 K2）
  const [justPlaced, setJustPlaced] = useState<Record<JustKind, string[]>>({ placed: [], changed: [] });
  const justKindOf = (itemId: string): JustKind | null =>
    justPlaced.placed.includes(itemId) ? "placed" : justPlaced.changed.includes(itemId) ? "changed" : null;
  const [glow, setGlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const placed = takeJustPlaced(projectId);
      const changed = takeJustPlaced(projectId, "changed");
      if (placed.length === 0 && changed.length === 0) return;
      // 使い方の案内の最後の歩み（一覧の「いま載った」を見せる）の間は残す：視点を切り替えて読み込み直しても、
      // 同じ項目を見せられるように（案内を閉じたら TourHelp が消す。第8周 G1）
      if (isShowingPlaced(readTourState())) {
        markJustPlaced(projectId, placed);
        markJustPlaced(projectId, changed, "changed");
      }
      setJustPlaced({ placed, changed });
      setGlow(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [projectId]);
  useEffect(() => {
    if (!glow) return;
    // 最初の 1 件までスクロールする（動きを減らす設定なら、すっと動かさずに飛ぶ）
    const first = document.querySelector<HTMLElement>('[data-just-placed="true"]');
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    first?.scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" });
    const timer = window.setTimeout(() => setGlow(false), 2000);
    return () => window.clearTimeout(timer);
  }, [glow]);

  // 検索と絞り込み（画面の中だけ。何も入れていなければ今のまま）
  const [filter, setFilter] = useState<MainFilter>(EMPTY_FILTER);
  const filtering = isFilterActive(filter);
  const shown = filterMainItems(items, filter);
  const kindsToShow = filtering
    ? KINDS.filter((kind) => shown.some((item) => item.kind === kind))
    : KINDS;

  return (
    <section aria-labelledby="main-heading" className="space-y-4" data-tour="main-items">
      <div className="flex items-center justify-between">
        <h2 id="main-heading" className="text-lg font-semibold text-slate-900">
          {t("決まったこと")}
        </h2>
        <Link href={`/projects/${projectId}/history`} className="text-sm text-indigo-600 hover:text-indigo-700" data-testid="history-link">{t("変わった記録")}</Link>
      </div>
      {(reviewOverdueCount > 0 || dueOverdueCount > 0) && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-900">
          {reviewOverdueCount > 0 && (
            <span className="mr-4">見直し日を過ぎた項目が {reviewOverdueCount} 件あります。</span>
          )}
          {dueOverdueCount > 0 && <span>期限を過ぎた項目が {dueOverdueCount} 件あります。</span>}
        </p>
      )}
      <MainItemForm projectId={projectId} members={members} onAdded={onChanged} />
      {items.length > 0 && (
        <MainFilterBar
          filter={filter}
          members={members}
          onChange={setFilter}
          total={items.length}
          shownCount={filtering ? shown.length : null}
        />
      )}
      {filtering && shown.length === 0 && (
        <p className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm text-slate-500">
          当てはまる項目はありません。
          <button
            type="button"
            onClick={() => setFilter(EMPTY_FILTER)}
            className="ml-2 text-indigo-600 underline hover:text-indigo-700"
          >
            絞り込みを外す
          </button>
        </p>
      )}
      {kindsToShow.map((kind) => {
        const list = shown
          .filter((item) => item.kind === kind)
          .sort(
            (a, b) =>
              STATUS_ORDER[a.status] - STATUS_ORDER[b.status] ||
              Number(needsAttention(b)) - Number(needsAttention(a)),
          );
        return (
          <div key={kind} className="rounded-lg border border-slate-200 bg-white">
            <h3 className="border-b border-slate-200 px-4 py-2 text-sm font-semibold text-slate-900">
              {MAIN_ITEM_KIND_LABEL[kind]}
              <span className="ml-2 font-normal text-slate-500">{list.length} 件</span>
            </h3>
            {list.length === 0 ? (
              <p className="px-4 py-3 text-sm text-slate-500">まだありません。</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {list.map((item) => (
                  <MainItemRow
                    key={item.id}
                    item={item}
                    projectId={projectId}
                    userId={userId}
                    assigneeName={item.assignee_id ? nameById.get(item.assignee_id) : undefined}
                    reviewOverdue={isReviewOverdue(item, now)}
                    dueOverdue={isDueOverdue(item, now)}
                    just={justKindOf(item.id)}
                    // 案内が切り抜くのは「いま載った」項目（足した項目が無い反映では、変わった項目）
                    tourTarget={justKindOf(item.id) === (justPlaced.placed.length > 0 ? "placed" : "changed")}
                    glow={glow && justKindOf(item.id) !== null}
                  />
                ))}
              </ul>
            )}
          </div>
        );
      })}
    </section>
  );
}

const STATUSES = Object.keys(MAIN_ITEM_STATUS_LABEL) as MainItemStatus[];

/** 言葉で探す欄と、種類・担当・状態の絞り込みを 1 行に（幅 360 でも 1 行。それより狭いときや文字が大きいときは、選ぶ欄 3 つをまとめて次の行へ。選んだ絞り込みは縁を濃く） */
function MainFilterBar({
  filter,
  members,
  onChange,
  total,
  shownCount,
}: {
  filter: MainFilter;
  members: MemberWithProfile[];
  onChange: (filter: MainFilter) => void;
  total: number;
  /** 絞り込み中に当てはまった件数（絞り込んでいなければ null） */
  shownCount: number | null;
}) {
  const t = useWords();
  const selectClass = (on: boolean) =>
    `min-w-0 max-w-[4.5rem] shrink rounded-md border bg-white py-1 pl-1.5 pr-0.5 text-xs sm:max-w-[9rem] ${
      on ? "border-indigo-500 text-indigo-700" : "border-slate-300 text-slate-700"
    }`;
  return (
    <div className="space-y-1">
      <div role="search" className="flex flex-wrap items-center gap-1.5 sm:flex-nowrap">
        <input
          type="search"
          value={filter.q}
          onChange={(e) => onChange({ ...filter, q: e.target.value })}
          placeholder="言葉で探す"
          aria-label={t("決まったことを言葉で探す")}
          className="min-w-0 flex-1 basis-[5.25rem] rounded-md border border-slate-300 px-2 py-1 text-sm text-slate-900"
        />
        <div className="flex min-w-0 items-center gap-1.5">
          <select
            aria-label="種類で絞る"
            value={filter.kind}
            onChange={(e) => onChange({ ...filter, kind: e.target.value as MainFilter["kind"] })}
            className={selectClass(filter.kind !== "")}
          >
            <option value="">種類</option>
            {KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {MAIN_ITEM_KIND_LABEL[kind]}
              </option>
            ))}
          </select>
          <select
            aria-label="担当で絞る"
            value={filter.assignee}
            onChange={(e) => onChange({ ...filter, assignee: e.target.value })}
            className={selectClass(filter.assignee !== "")}
          >
            <option value="">担当</option>
            {members.map((m) => (
              <option key={m.user_id} value={m.user_id}>
                {m.display_name}
              </option>
            ))}
            <option value={NO_ASSIGNEE}>担当なし</option>
          </select>
          <select
            aria-label="状態で絞る"
            value={filter.status}
            onChange={(e) => onChange({ ...filter, status: e.target.value as MainFilter["status"] })}
            className={selectClass(filter.status !== "")}
          >
            <option value="">状態</option>
            {STATUSES.map((status) => (
              <option key={status} value={status}>
                {MAIN_ITEM_STATUS_LABEL[status]}
              </option>
            ))}
          </select>
        </div>
      </div>
      {shownCount !== null && shownCount > 0 && (
        <p className="text-xs text-slate-500" aria-live="polite">
          {total} 件中 {shownCount} 件
          <button
            type="button"
            onClick={() => onChange(EMPTY_FILTER)}
            className="ml-2 text-indigo-600 underline hover:text-indigo-700"
          >
            絞り込みを外す
          </button>
        </p>
      )}
    </div>
  );
}

function MainItemRow({
  item,
  projectId,
  userId,
  assigneeName,
  reviewOverdue,
  dueOverdue,
  just,
  tourTarget,
  glow,
}: {
  item: MainItem;
  projectId: string;
  userId: string;
  assigneeName?: string;
  reviewOverdue: boolean;
  dueOverdue: boolean;
  /** いま載った・いま変わった項目か（札を出す） */
  just: JustKind | null;
  /** 使い方の案内の最後の歩みで切り抜く項目か */
  tourTarget: boolean;
  /** いま光らせているか（2 秒ほどで消す。消えるときの色の変化は motion-safe のときだけ） */
  glow: boolean;
}) {
  const [branching, setBranching] = useState(false);
  const t = useWords();
  const faded = item.status !== "open";
  const rowTone = glow
    ? "bg-indigo-50"
    : dueOverdue
    ? "border-l-4 border-l-red-400 bg-red-50/40"
    : reviewOverdue
      ? "border-l-4 border-l-amber-400 bg-amber-50/50"
      : "";

  return (
    <li
      data-just-placed={just ? "true" : undefined}
      data-tour={tourTarget ? "just-placed" : undefined}
      className={`scroll-mt-20 px-4 py-3 motion-safe:transition-colors motion-safe:duration-700 ${rowTone}`}
    >
      {/* 狭い画面では「この項目について話し合う」を題名の下に回す（横に並べると題名が 1 行 7〜8 字に詰まる） */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
        <div className="flex min-w-0 flex-1 items-start gap-2">
          {/* 状態の札はやることだけ（決定・保留に「未完了」は合わない）。置き換え済みは、取り消し線だけでは伝わらないので種類によらず出す */}
          {(item.kind === "task" || item.status === "superseded") && (
            <span
              className={`mt-0.5 shrink-0 rounded px-1.5 py-0.5 text-xs ${STATUS_BADGE[item.status]}`}
            >
              {MAIN_ITEM_STATUS_LABEL[item.status]}
            </span>
          )}
          <div className="min-w-0 flex-1">
            <p
              className={`break-words text-sm font-medium ${
                faded ? "text-slate-500" : "text-slate-900"
              } ${item.status === "superseded" ? "line-through" : ""}`}
            >
              <Link
                href={`/projects/${projectId}/items/${item.id}`}
                title={t("変わった記録を見る")}
                className="hover:text-indigo-600 hover:underline"
              >
                {item.title}
              </Link>
              {just && (
                <span className="ml-2 inline-block rounded bg-indigo-100 px-1.5 py-0.5 align-middle text-xs font-medium text-indigo-700 no-underline">
                  {just === "placed" ? "いま載った" : "いま変わった"}
                </span>
              )}
            </p>
            {(reviewOverdue || dueOverdue) && (
              <p className="mt-1 flex flex-wrap gap-2 text-xs font-medium">
                {dueOverdue && (
                  <span className="rounded bg-red-100 px-1.5 py-0.5 text-red-800">期限を過ぎています</span>
                )}
                {reviewOverdue && (
                  <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-800">
                    見直し日を過ぎています
                  </span>
                )}
              </p>
            )}
            {/* 担当L：完了の項目は結論（何に決めたか）を短く出す。全文は項目の画面で */}
            {item.status === "done" && item.conclusion && (
              <p className="mt-1 break-words text-sm text-emerald-800" title={item.conclusion}>
                <span className="mr-1 rounded bg-emerald-50 px-1 text-xs">結論</span>
                {shortenConclusion(item.conclusion)}
              </p>
            )}
            {item.body && (
              <p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-500">{item.body}</p>
            )}
            {(item.assignee_id || item.due_date || item.next_review_date) && (
              <p className="mt-1 text-xs text-slate-500">
                {item.assignee_id && <span className="mr-3">担当：{assigneeName ?? "（不明）"}</span>}
                {item.due_date && (
                  <span className={`mr-3 ${dueOverdue ? "font-medium text-red-700" : ""}`}>
                    期限：{formatDate(item.due_date)}
                  </span>
                )}
                {item.next_review_date && (
                  <span className={reviewOverdue ? "font-medium text-amber-800" : ""}>
                    見直し日：{formatDate(item.next_review_date)}
                  </span>
                )}
              </p>
            )}
          </div>
        </div>
        {!branching && (
          <button
            type="button"
            onClick={() => setBranching(true)}
            className="shrink-0 self-start rounded-md border border-slate-300 px-2 py-1 text-xs text-slate-900 hover:bg-slate-50"
          >
            {t("この項目について話し合う")}
          </button>
        )}
      </div>
      {branching && (
        <CreateBranchForm
          projectId={projectId}
          userId={userId}
          parentMainItemId={item.id}
          defaultTitle={item.title}
          onCancel={() => setBranching(false)}
        />
      )}
    </li>
  );
}
