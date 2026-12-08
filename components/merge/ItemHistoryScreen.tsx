"use client";

// 担当A：main 項目の中身と変更履歴（main_history を新しい順に。どのマージ依頼・ブランチ由来か）
// 担当G：上に「すぐできること」欄（components/items/QuickActions）。履歴では「手での変更」と「マージ依頼から」を分けて見せる
// 第7周：やること（期限あり）・保留（見直す日あり）には「カレンダーに追加」（Google カレンダーの予定作成を新しいタブで開くだけ）
// 担当G（migration 0021）：発言から「決まったことにする」で載せた・置き換えた記録には、もとの発言へのリンクを出す。
//   項目には「置き換えた前の項目」「置き換わった先の項目」を出す

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useUser } from "@/lib/supabase/hooks";
import {
  MAIN_ITEM_KIND_LABEL,
  MAIN_ITEM_STATUS_LABEL,
  MERGE_OP_LABEL,
  type MainHistory,
  type MainItem,
  type MainItemKind,
  type MainItemStatus,
} from "@/lib/types/database";
import { QuickActions, type QuickMember } from "@/components/items/QuickActions";
import { needsConclusion } from "@/components/items/conclusion";
import { useWordMode, useWords } from "@/lib/useWords";
import {
  HISTORY_FIELD_LABEL,
  describeHandOff,
  readField,
  shownChanges,
  type HistoryField,
} from "@/components/history/historyLogic";
import { CALENDAR_LINK_LABEL, googleCalendarUrl } from "@/lib/calendar";
import { MergeHeader } from "./MergeHeader";
import { formatDate, formatDateTime, toMergeError } from "./shared";

type LinkedItem = { id: string; title: string };

type HistoryEntry = MainHistory & {
  branch: { id: string; title: string } | null;
  /** 発言から載せた記録の、もとの発言がある話し合い（発言が消えていれば null） */
  messageBranch: { id: string; title: string } | null;
  mergedBy: string | null;
  // マージ依頼からの履歴なのに、マージした人が null（その人のアカウントが消された）
  mergedByDeleted: boolean;
  /** 反映のお願いを出した人（反映のお願いからの記録だけ。null は退会した人、undefined は当てはまらない。第8周 F8） */
  requestedBy: string | null | undefined;
};

// 名前の出し方：人の id が null = アカウントが消された（退会したユーザー）。
// id はあるのに profile が見えない = プロジェクトを抜けた人（同じプロジェクトにいない人の profile は RLS で見えない）。
// 消された人の id は on delete set null で必ず null になるので、この 2 つは言い分けられる
const DELETED_USER = "（退会したユーザー）";
const LEFT_MEMBER = "（退出したメンバー）";

type ScreenState =
  | { status: "loading" }
  | { status: "not_found" }
  | { status: "error"; message: string }
  | {
      status: "ready";
      item: MainItem;
      projectName: string;
      sourceBranchTitle: string | null;
      /** この項目が置き換えた前の項目 */
      replaces: LinkedItem | null;
      /** この項目を置き換えた新しい項目 */
      replacedBy: LinkedItem | null;
      names: Map<string, string>;
      members: QuickMember[];
      history: HistoryEntry[];
    };

export function ItemHistoryScreen() {
  const { projectId, itemId } = useParams<{ projectId: string; itemId: string }>();
  return <ItemHistoryView key={`${projectId}/${itemId}`} projectId={projectId} itemId={itemId} />;
}

async function load(projectId: string, itemId: string): Promise<ScreenState> {
  const supabase = createClient();
  const { data: item, error } = await supabase
    .from("main_items")
    .select("*")
    .eq("id", itemId)
    .eq("project_id", projectId)
    .maybeSingle();
  if (error) {
    if (error.code === "22P02") return { status: "not_found" };
    return { status: "error", message: toMergeError(error) };
  }
  if (!item) return { status: "not_found" };

  const [projectRes, historyRes, membersRes, sourceRes, replacesRes, replacedByRes] = await Promise.all([
    supabase.from("projects").select("name").eq("id", projectId).maybeSingle(),
    supabase.from("main_history").select("*").eq("main_item_id", itemId).order("created_at", { ascending: false }),
    supabase.from("project_members").select("user_id").eq("project_id", projectId),
    item.source_branch_id
      ? supabase.from("branches").select("title").eq("id", item.source_branch_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    item.replaces_item_id
      ? supabase.from("main_items").select("id, title").eq("id", item.replaces_item_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    supabase.from("main_items").select("id, title").eq("replaces_item_id", itemId).limit(1).maybeSingle(),
  ]);
  const firstError =
    projectRes.error ??
    historyRes.error ??
    membersRes.error ??
    sourceRes.error ??
    replacesRes.error ??
    replacedByRes.error;
  if (firstError) return { status: "error", message: toMergeError(firstError) };
  if (!projectRes.data) return { status: "not_found" };

  const history = historyRes.data ?? [];
  const requestIds = [...new Set(history.map((h) => h.merge_request_id).filter((id): id is string => !!id))];
  const requestsRes = requestIds.length
    ? await supabase.from("merge_requests").select("id, branch_id, merged_by, created_by").in("id", requestIds)
    : { data: [], error: null };
  if (requestsRes.error) return { status: "error", message: toMergeError(requestsRes.error) };
  const requests = requestsRes.data ?? [];

  // 発言から載せた記録：発言 → 話し合い
  const messageIds = [...new Set(history.map((h) => h.source_message_id).filter((id): id is string => !!id))];
  const messagesRes = messageIds.length
    ? await supabase.from("messages").select("id, branch_id").in("id", messageIds)
    : { data: [], error: null };
  if (messagesRes.error) return { status: "error", message: toMergeError(messagesRes.error) };
  const messageBranchId = new Map((messagesRes.data ?? []).map((m) => [m.id, m.branch_id]));

  const branchIds = [...new Set([...requests.map((r) => r.branch_id), ...messageBranchId.values()])];
  const branchesRes = branchIds.length
    ? await supabase.from("branches").select("id, title").in("id", branchIds)
    : { data: [], error: null };
  if (branchesRes.error) return { status: "error", message: toMergeError(branchesRes.error) };
  const branchById = new Map((branchesRes.data ?? []).map((b) => [b.id, b]));
  const requestById = new Map(requests.map((r) => [r.id, r]));

  // 名前を引く人：メンバーと、履歴・マージに出てくる人
  const personIds = new Set<string>((membersRes.data ?? []).map((m) => m.user_id));
  for (const r of requests) {
    if (r.merged_by) personIds.add(r.merged_by);
    if (r.created_by) personIds.add(r.created_by);
  }
  for (const h of history) {
    if (h.changed_by) personIds.add(h.changed_by);
    for (const snap of [h.before, h.after]) {
      for (const key of ["assignee_id", "ball_holder_id"] as const) {
        const v = readField(snap, key);
        if (v) personIds.add(v);
      }
    }
  }
  const names = new Map<string, string>();
  if (personIds.size > 0) {
    const { data: profiles, error: profilesError } = await supabase
      .from("profiles")
      .select("id, display_name")
      .in("id", [...personIds]);
    if (profilesError) return { status: "error", message: toMergeError(profilesError) };
    for (const p of profiles ?? []) names.set(p.id, p.display_name || "（名前なし）");
  }

  return {
    status: "ready",
    item,
    projectName: projectRes.data.name,
    sourceBranchTitle: sourceRes.data?.title ?? null,
    replaces: replacesRes.data ?? null,
    replacedBy: replacedByRes.data ?? null,
    names,
    members: (membersRes.data ?? [])
      .map((m) => ({ user_id: m.user_id, display_name: names.get(m.user_id) ?? "（名前なし）" }))
      .sort((a, b) => a.display_name.localeCompare(b.display_name, "ja")),
    history: history.map((h) => {
      const r = h.merge_request_id ? requestById.get(h.merge_request_id) : undefined;
      const mb = h.source_message_id ? messageBranchId.get(h.source_message_id) : undefined;
      return {
        ...h,
        branch: r ? (branchById.get(r.branch_id) ?? null) : null,
        messageBranch: mb ? (branchById.get(mb) ?? null) : null,
        mergedBy: r?.merged_by ?? null,
        mergedByDeleted: !!r && r.merged_by === null,
        requestedBy: r ? r.created_by : undefined,
      };
    }),
  };
}

function ItemHistoryView({ projectId, itemId }: { projectId: string; itemId: string }) {
  const [screen, setScreen] = useState<ScreenState>({ status: "loading" });
  const [reloadKey, setReloadKey] = useState(0);
  const user = useUser();
  const t = useWords();
  // さばいたあとに読み直す（読み直しのあいだも今の中身を出したまま）
  const reload = useCallback(() => setReloadKey((k) => k + 1), []);

  useEffect(() => {
    let active = true;
    load(projectId, itemId)
      .then((next) => {
        if (active) setScreen(next);
      })
      .catch((e: unknown) => {
        if (active) setScreen({ status: "error", message: toMergeError(e instanceof Error ? e : null) });
      });
    return () => {
      active = false;
    };
  }, [projectId, itemId, reloadKey]);

  const ready = screen.status === "ready";

  return (
    <div className="min-h-dvh bg-slate-50 text-slate-900">
      <MergeHeader
        crumbs={
          ready
            ? [
                { label: screen.projectName, href: `/projects/${projectId}` },
                { label: screen.item.title },
              ]
            : [{ label: t("決まったことの項目") }]
        }
      />
      <main className="mx-auto w-full max-w-3xl space-y-4 p-4">
        {screen.status === "loading" && <p className="text-sm text-slate-500">読み込み中…</p>}
        {screen.status === "not_found" && (
          <div className="mx-auto mt-8 max-w-md rounded-lg border border-slate-200 bg-white p-6 text-center text-sm">
            見つからないか、権限がありません。
            <Link href="/projects" className="ml-2 text-indigo-600 hover:text-indigo-700">
              プロジェクト一覧へ戻る
            </Link>
          </div>
        )}
        {screen.status === "error" && (
          <p role="alert" className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-red-600">
            {t(screen.message)}
          </p>
        )}
        {screen.status === "ready" && (
          <>
            <QuickActions
              projectId={projectId}
              item={screen.item}
              members={screen.members}
              currentUserId={user?.id ?? null}
              onChanged={reload}
            />
            <ItemCard
              projectId={projectId}
              item={screen.item}
              names={screen.names}
              sourceBranchTitle={screen.sourceBranchTitle}
              replaces={screen.replaces}
              replacedBy={screen.replacedBy}
            />
            <section className="rounded-lg border border-slate-200 bg-white">
              <h2 className="border-b border-slate-200 px-4 py-2 text-sm font-semibold">
                {t("変わった記録")}<span className="ml-2 font-normal text-slate-500">{screen.history.length} 件</span>
              </h2>
              {screen.history.length === 0 ? (
                <p className="px-4 py-3 text-sm text-slate-500">
                  {t("変わった記録はまだありません（「すぐできること」で変えたものと、反映のお願いで変わったものがここに残ります）。")}
                </p>
              ) : (
                <ol className="divide-y divide-slate-100">
                  {screen.history.map((h) => (
                    <HistoryRow key={h.id} entry={h} all={screen.history} projectId={projectId} names={screen.names} />
                  ))}
                </ol>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}

function ItemCard({
  projectId,
  item,
  names,
  sourceBranchTitle,
  replaces,
  replacedBy,
}: {
  projectId: string;
  item: MainItem;
  names: Map<string, string>;
  sourceBranchTitle: string | null;
  replaces: LinkedItem | null;
  replacedBy: LinkedItem | null;
}) {
  const t = useWords();
  // 項目の画面は読み込み後（ブラウザの中）でだけ描くので、オリジンはそのまま読める
  const calendarUrl = googleCalendarUrl(
    item,
    projectId,
    typeof window === "undefined" ? "https://branchat.lolipop-now.app" : window.location.origin,
  );
  const rows: [string, string][] = [
    // 決定には状態（未完了・完了）を出さない（第8周）
    ...(item.kind === "decision" ? [] : ([["状態", MAIN_ITEM_STATUS_LABEL[item.status]]] as [string, string][])),
    ["担当者（やる人）", item.assignee_id ? (names.get(item.assignee_id) ?? "（不明）") : "なし"],
    ["期限", item.due_date ? formatDate(item.due_date) : "なし"],
    ["番の人（いま返事・判断をする人）", item.ball_holder_id ? (names.get(item.ball_holder_id) ?? "（不明）") : "なし"],
    ["次に見直す日", item.next_review_date ? formatDate(item.next_review_date) : "なし"],
    ["作成", formatDateTime(item.created_at)],
    ["更新", formatDateTime(item.updated_at)],
  ];
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4">
      <div className="flex items-start gap-2">
        <span className="mt-0.5 shrink-0 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-xs text-slate-700">
          {MAIN_ITEM_KIND_LABEL[item.kind]}
        </span>
        <h1 className="min-w-0 break-words text-lg font-semibold">{item.title}</h1>
      </div>
      {item.body && <p className="mt-2 whitespace-pre-wrap break-words text-sm text-slate-700">{item.body}</p>}
      {replacedBy && (
        <p className="mt-3 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm" data-testid="replaced-by">
          この項目は
          <Link
            href={`/projects/${projectId}/items/${replacedBy.id}`}
            className="mx-1 text-indigo-600 hover:text-indigo-700"
          >
            {replacedBy.title}
          </Link>
          に置き換わりました。
        </p>
      )}
      {replaces && (
        <p className="mt-3 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm" data-testid="replaces">
          この項目は
          <Link
            href={`/projects/${projectId}/items/${replaces.id}`}
            className="mx-1 text-indigo-600 hover:text-indigo-700"
          >
            {replaces.title}
          </Link>
          を置き換えました。
        </p>
      )}
      {/* 担当L：完了にしたときの結論（何に決めたか） */}
      {item.conclusion ? (
        <div className="mt-3 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm">
          <p className="text-xs font-medium text-emerald-800">結論</p>
          <p className="mt-0.5 whitespace-pre-wrap break-words text-slate-900">{item.conclusion}</p>
        </div>
      ) : (
        item.status === "done" &&
        needsConclusion(item.kind) && (
          <p className="mt-3 text-xs text-slate-500">結論は記録されていません（結論を残す決まりより前に完了したもの）。</p>
        )
      )}
      <dl className="mt-3 grid grid-cols-[8rem_1fr] gap-x-3 gap-y-1 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-slate-500">{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
        {item.source_branch_id && (
          <div className="contents">
            <dt className="text-slate-500">出どころ</dt>
            <dd>
              <Link
                href={`/projects/${projectId}/branches/${item.source_branch_id}`}
                className="text-indigo-600 hover:text-indigo-700"
              >
                {sourceBranchTitle ?? t("話し合い")}
              </Link>
            </dd>
          </div>
        )}
      </dl>
      {calendarUrl && (
        <p className="mt-3 text-right">
          <a
            href={calendarUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="calendar-link"
            className="inline-flex items-center rounded-md border border-slate-300 px-2 py-1 text-xs text-slate-700 hover:bg-slate-50"
          >
            {t(CALENDAR_LINK_LABEL)}
            <span className="sr-only">（Google カレンダーを新しいタブで開きます）</span>
          </a>
        </p>
      )}
    </section>
  );
}

function HistoryRow({
  entry,
  all,
  projectId,
  names,
}: {
  entry: HistoryEntry;
  /** この項目の記録すべて（取り消しの対象を探す） */
  all: HistoryEntry[];
  projectId: string;
  names: Map<string, string>;
}) {
  const t = useWords();
  const [mode] = useWordMode();
  // 変わった列（全体の変わった記録の画面と同じ計算。決定には状態を出さない）
  const changes = shownChanges(entry);

  const show = (field: HistoryField, value: string | null) => {
    if (value === null || value === "") return "なし";
    if (field === "kind") return MAIN_ITEM_KIND_LABEL[value as MainItemKind] ?? value;
    if (field === "status") return MAIN_ITEM_STATUS_LABEL[value as MainItemStatus] ?? value;
    if (field === "assignee_id" || field === "ball_holder_id") return names.get(value) ?? "（不明）";
    if (field === "due_date" || field === "next_review_date") return formatDate(value);
    return value;
  };

  // 発言から「決まったことにする」で載せた・置き換えた記録（発言が消えても、記録の中身から見分ける）
  const fromMessage =
    entry.manual &&
    !entry.reverts_history_id &&
    (entry.source_message_id !== null ||
      (entry.op === "add" && readField(entry.after, "source_message_id") !== null) ||
      (entry.op === "close" && readField(entry.after, "status") === "superseded"));
  const who = entry.changed_by ? (names.get(entry.changed_by) ?? LEFT_MEMBER) : DELETED_USER;
  // 反映のお願いからの記録：出した人 → 反映した人（同じ人・分からないときは「反映：PM」のまま）
  const nameOrGone = (id: string | null) => (id ? (names.get(id) ?? LEFT_MEMBER) : DELETED_USER);
  const merger = entry.mergedBy ? nameOrGone(entry.mergedBy) : entry.mergedByDeleted ? DELETED_USER : null;
  const handOff =
    merger === null
      ? null
      : describeHandOff(
          entry.requestedBy === undefined ? undefined : nameOrGone(entry.requestedBy),
          merger,
          !!entry.requestedBy && entry.requestedBy === entry.mergedBy,
          mode === "engineer",
        );

  // 取り消し（リバート）の記録：全体の変わった記録の画面と同じ札と言葉にする（第8周）
  const target = entry.reverts_history_id ? all.find((h) => h.id === entry.reverts_history_id) : undefined;
  // エンジニアモードでは、記録の短い記号（7 桁）を頭に出す
  const shortId =
    mode === "engineer" ? (
      <code className="rounded bg-slate-100 px-1 text-xs text-slate-600" title={entry.id} data-testid="item-history-id">
        {entry.id.slice(0, 7)}
      </code>
    ) : null;

  return (
    <li className="px-4 py-3 text-sm" data-testid="item-history-entry">
      {entry.reverts_history_id ? (
        <div className="flex flex-wrap items-center gap-2">
          {shortId}
          <span className="rounded bg-rose-50 px-1.5 py-0.5 text-xs text-rose-800">{t("変更の取り消し")}</span>
          <span className="text-slate-500">{formatDateTime(entry.created_at)}</span>
          <span className="text-slate-500">
            {`${who} が`}
            {t("変更を取り消しました")}
            {target &&
              (mode === "engineer"
                ? `（対象：${target.id.slice(0, 7)}）`
                : `（対象：${formatDateTime(target.created_at)} の記録）`)}
          </span>
        </div>
      ) : fromMessage ? (
        <div className="flex flex-wrap items-center gap-2">
          {shortId}
          <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-xs text-emerald-800">
            {entry.op === "add" ? "発言から追加" : "置き換え"}
          </span>
          <span className="text-slate-500">{formatDateTime(entry.created_at)}</span>
          <span className="text-slate-500">
            {`${who} が`}
            {entry.messageBranch && entry.source_message_id ? (
              <>
                {t("話し合い")}
                <Link
                  href={`/projects/${projectId}/branches/${entry.messageBranch.id}#message-${entry.source_message_id}`}
                  className="mx-1 text-indigo-600 hover:text-indigo-700"
                >
                  {entry.messageBranch.title}
                </Link>
                の発言から
              </>
            ) : (
              "発言（今は消されています）から"
            )}
            {entry.op !== "add"
              ? "新しい項目に置き換えた"
              : readField(entry.after, "replaces_item_id")
                ? t("決まったことにした（前の項目を置き換え）")
                : t("決まったことにした")}
          </span>
        </div>
      ) : (
      <div className="flex flex-wrap items-center gap-2">
        {shortId}
        {entry.manual ? (
          <span className="rounded bg-amber-50 px-1.5 py-0.5 text-xs text-amber-800">
            {entry.op === "add" ? "手で追加" : "直接の変更"}
          </span>
        ) : (
          <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-xs text-indigo-700">{MERGE_OP_LABEL[entry.op]}</span>
        )}
        <span className="text-slate-500">{formatDateTime(entry.created_at)}</span>
        {entry.manual ? (
          <span className="text-slate-500">
            {/* 手での履歴には必ず変えた人が入るので、null は変えた人が退会したとき。
                追加（op = add）は「項目を追加」から作ったとき（migration 0013 から履歴に残る） */}
            {`${entry.changed_by ? (names.get(entry.changed_by) ?? LEFT_MEMBER) : DELETED_USER} が${
              entry.op === "add" ? "「項目を追加」で作成" : t("直接変更（反映のお願いなし）")
            }`}
          </span>
        ) : entry.branch ? (
          <span className="text-slate-500">
            {t("話し合い")}
            <Link
              href={`/projects/${projectId}/branches/${entry.branch.id}`}
              className="mx-1 text-indigo-600 hover:text-indigo-700"
            >
              {entry.branch.title}
            </Link>
            の
            {/* エンジニアモードは「の PR から」と本当の空白を入れる（第8周） */}
            {mode === "engineer" && " "}
            <Link
              href={`/projects/${projectId}/branches/${entry.branch.id}/merge`}
              className={`${mode === "engineer" ? "" : "mx-1 "}text-indigo-600 hover:text-indigo-700`}
            >
              {t("反映のお願い")}
            </Link>
            {mode === "engineer" && " "}
            から
          </span>
        ) : (
          <span className="text-slate-500">{t("（反映のお願いは消されています）")}</span>
        )}
        {handOff?.kind === "pair" ? (
          <span className="text-slate-500" data-testid="item-history-handoff">
            <span data-testid="history-requester">{`${handOff.requester} が出し`}</span>
            <span className="mx-1" aria-label="、そのあと">
              →
            </span>
            <span className="font-medium text-slate-700" data-testid="history-merger">
              {`${handOff.merger} ${handOff.mergedVerb}`}
            </span>
          </span>
        ) : (
          handOff && (
            <span className="text-slate-500">
              {t("反映")}：{handOff.merger}
            </span>
          )
        )}
      </div>
      )}
      {changes.length > 0 &&
        (mode === "engineer" ? (
          <ul className="mt-2 space-y-0.5 font-mono text-xs" data-testid="item-history-diff">
            {changes.map((c) => (
              <li key={c.field} className="break-words">
                {entry.op !== "add" && (
                  <div className="rounded-sm bg-red-50 px-2 py-0.5 text-red-800">
                    - {HISTORY_FIELD_LABEL[c.field]}：{show(c.field, c.before)}
                  </div>
                )}
                <div className="rounded-sm bg-emerald-50 px-2 py-0.5 text-emerald-800">
                  + {HISTORY_FIELD_LABEL[c.field]}：{show(c.field, c.after)}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <ul className="mt-2 space-y-1" data-testid="item-history-diff">
            {changes.map((c) => (
              <li key={c.field} className="break-words">
                <span className="text-slate-500">{HISTORY_FIELD_LABEL[c.field]}：</span>
                {entry.op === "add" ? (
                  <span>{show(c.field, c.after)}</span>
                ) : (
                  <>
                    <span className="text-slate-500 line-through">{show(c.field, c.before)}</span>
                    <span className="mx-1 text-slate-400">→</span>
                    <span>{show(c.field, c.after)}</span>
                  </>
                )}
              </li>
            ))}
          </ul>
        ))}
    </li>
  );
}
