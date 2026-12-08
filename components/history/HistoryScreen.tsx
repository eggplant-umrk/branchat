"use client";

// 決まったこと全体の変わった記録（git log のように、新しい順に。第7周、担当 HA）
// - 1 件ごとに：誰が（反映のお願いからの記録は、出した人 → 反映した人の 2 人。第8周 F8）・いつ・どの反映のお願いか・どの発言からか（あれば）・どの項目か・前 → 後
//   エンジニアモードでは「- 前 / + 後」の見た目にする（行ごとの差分は作らない）
// - この画面の中だけの小さな絞り込み（言葉・種類・人）
// - 管理する人（owner）には「この変更を取り消す」（RPC revert_main_history。権限は DB の側でも確かめる）
//   取り消しも記録の 1 件として残る。そのあとに項目が変わっていたら、取り消せない理由を出す

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useUser } from "@/lib/supabase/hooks";
import {
  MAIN_ITEM_KIND_LABEL,
  MAIN_ITEM_STATUS_LABEL,
  MERGE_OP_LABEL,
  type MainHistory,
  type MainItemKind,
  type MainItemStatus,
  type MemberRole,
} from "@/lib/types/database";
import { useWordMode, useWords } from "@/lib/useWords";
import { MergeHeader } from "@/components/merge/MergeHeader";
import { withYou } from "@/components/demo/youMark";
import { useDemoRoleNames } from "@/components/demo/useDemoRoleNames";
import { formatDate, formatDateTime, inputClass, toMergeError } from "@/components/merge/shared";
import {
  EMPTY_FILTER,
  HISTORY_FIELD_LABEL,
  describeHandOff,
  matchesFilter,
  readField,
  revertErrorMessage,
  revertState,
  shownChanges,
  type HistoryField,
  type HistoryFilter,
} from "./historyLogic";

/** 一度に読む記録の数（多すぎると重くなるので、新しいものからここまで） */
const HISTORY_LIMIT = 500;

const DELETED_USER = "（退会したユーザー）";
const LEFT_MEMBER = "（退出したメンバー）";
const KINDS = Object.keys(MAIN_ITEM_KIND_LABEL) as MainItemKind[];

type Entry = MainHistory & {
  /** 反映のお願いの話し合い（消えていれば null） */
  branch: { id: string; title: string } | null;
  /** 発言から載せた記録の、もとの発言がある話し合い */
  messageBranch: { id: string; title: string } | null;
  /** 誰が（手での変更・取り消しは変えた人、反映のお願いは反映した人） */
  who: string | null;
  /** 反映のお願いを出した人（反映のお願いからの記録だけ。null は退会した人、undefined は分からない・当てはまらない） */
  requester: string | null | undefined;
  /** 今の項目の題名（項目が消えていれば記録の中の題名） */
  itemTitle: string;
  itemExists: boolean;
};

type ScreenState =
  | { status: "loading" }
  | { status: "not_found" }
  | { status: "error"; message: string }
  | {
      status: "ready";
      projectName: string;
      myRole: MemberRole | null;
      names: Map<string, string>;
      /** 絞り込みの「人」に出す人（記録に出てくる人） */
      people: { id: string; name: string }[];
      entries: Entry[];
      truncated: boolean;
    };

export function HistoryScreen() {
  const { projectId } = useParams<{ projectId: string }>();
  return <HistoryView key={projectId} projectId={projectId} />;
}

async function load(projectId: string, userId: string | null): Promise<ScreenState> {
  const supabase = createClient();
  const [projectRes, historyRes, membersRes] = await Promise.all([
    supabase.from("projects").select("name").eq("id", projectId).maybeSingle(),
    supabase
      .from("main_history")
      .select("*")
      .eq("project_id", projectId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(HISTORY_LIMIT),
    supabase.from("project_members").select("user_id, role").eq("project_id", projectId),
  ]);
  if (projectRes.error) {
    if (projectRes.error.code === "22P02") return { status: "not_found" };
    return { status: "error", message: toMergeError(projectRes.error) };
  }
  const firstError = historyRes.error ?? membersRes.error;
  if (firstError) return { status: "error", message: toMergeError(firstError) };
  if (!projectRes.data) return { status: "not_found" };

  const history = historyRes.data ?? [];
  const ids = <T,>(xs: (T | null | undefined)[]) => [...new Set(xs.filter((x): x is T => !!x))];

  const itemIds = ids(history.map((h) => h.main_item_id));
  const requestIds = ids(history.map((h) => h.merge_request_id));
  const messageIds = ids(history.map((h) => h.source_message_id));
  const [itemsRes, requestsRes, messagesRes] = await Promise.all([
    itemIds.length
      ? supabase.from("main_items").select("id, title").in("id", itemIds)
      : Promise.resolve({ data: [], error: null }),
    requestIds.length
      ? supabase.from("merge_requests").select("id, branch_id, merged_by, created_by").in("id", requestIds)
      : Promise.resolve({ data: [], error: null }),
    messageIds.length
      ? supabase.from("messages").select("id, branch_id").in("id", messageIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  const secondError = itemsRes.error ?? requestsRes.error ?? messagesRes.error;
  if (secondError) return { status: "error", message: toMergeError(secondError) };

  const itemTitle = new Map((itemsRes.data ?? []).map((i) => [i.id, i.title]));
  const requestById = new Map((requestsRes.data ?? []).map((r) => [r.id, r]));
  const messageBranchId = new Map((messagesRes.data ?? []).map((m) => [m.id, m.branch_id]));

  const branchIds = ids([...(requestsRes.data ?? []).map((r) => r.branch_id), ...messageBranchId.values()]);
  const branchesRes = branchIds.length
    ? await supabase.from("branches").select("id, title").in("id", branchIds)
    : { data: [], error: null };
  if (branchesRes.error) return { status: "error", message: toMergeError(branchesRes.error) };
  const branchById = new Map((branchesRes.data ?? []).map((b) => [b.id, b]));

  const members = membersRes.data ?? [];
  const personIds = new Set<string>(members.map((m) => m.user_id));
  for (const r of requestsRes.data ?? []) {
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
    const { data: profiles, error } = await supabase
      .from("profiles")
      .select("id, display_name")
      .in("id", [...personIds]);
    if (error) return { status: "error", message: toMergeError(error) };
    // デモの人（匿名ログイン）は、いまログインしている人の名前に「（あなた）」を付ける（2 人の表示名は役割の名前だけ。0031）
    const { data: auth } = await supabase.auth.getSession();
    const markMe = auth.session?.user.is_anonymous === true;
    for (const p of profiles ?? []) {
      names.set(p.id, p.display_name ? withYou(p.display_name, markMe && p.id === userId) : "（名前なし）");
    }
  }

  const entries: Entry[] = history.map((h) => {
    const r = h.merge_request_id ? requestById.get(h.merge_request_id) : undefined;
    const mb = h.source_message_id ? messageBranchId.get(h.source_message_id) : undefined;
    const current = h.main_item_id ? itemTitle.get(h.main_item_id) : undefined;
    return {
      ...h,
      branch: r ? (branchById.get(r.branch_id) ?? null) : null,
      messageBranch: mb ? (branchById.get(mb) ?? null) : null,
      who: h.manual ? h.changed_by : (r?.merged_by ?? null),
      requester: !h.manual && r ? r.created_by : undefined,
      itemTitle: current ?? readField(h.after, "title") ?? readField(h.before, "title") ?? "（題名なし）",
      itemExists: current !== undefined,
    };
  });

  const peopleIds = ids(entries.flatMap((e) => [e.who, e.requester]));
  return {
    status: "ready",
    projectName: projectRes.data.name,
    myRole: members.find((m) => m.user_id === userId)?.role ?? null,
    names,
    people: peopleIds
      .map((id) => ({ id, name: names.get(id) ?? LEFT_MEMBER }))
      .sort((a, b) => a.name.localeCompare(b.name, "ja")),
    entries,
    truncated: history.length >= HISTORY_LIMIT,
  };
}

function HistoryView({ projectId }: { projectId: string }) {
  const user = useUser();
  const userId = user?.id ?? null;
  const t = useWords();
  const [screen, setScreen] = useState<ScreenState>({ status: "loading" });
  const [reloadKey, setReloadKey] = useState(0);
  const [filter, setFilter] = useState<HistoryFilter>(EMPTY_FILTER);
  const [revertingId, setRevertingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  // 取り消せる人の呼び方：営業・PTA のデモでは場面の名前（PM・会長）、ほかは「管理する人」（第8周）
  const ownerRole = useDemoRoleNames()?.owner ?? "管理する人";
  const ownerName = /[A-Za-z0-9]$/.test(ownerRole) ? `${ownerRole} ` : ownerRole;

  useEffect(() => {
    if (!userId) return;
    let active = true;
    load(projectId, userId)
      .then((next) => {
        if (active) setScreen(next);
      })
      .catch((e: unknown) => {
        if (active) setScreen({ status: "error", message: toMergeError(e instanceof Error ? e : null) });
      });
    return () => {
      active = false;
    };
  }, [projectId, userId, reloadKey]);

  const ready = screen.status === "ready" ? screen : null;
  const shown = useMemo(() => {
    if (!ready) return [];
    return ready.entries.filter((e) =>
      matchesFilter(e, filter, {
        words: [e.itemTitle, e.branch?.title, e.messageBranch?.title],
        who: [e.who, e.requester ?? null],
      }),
    );
  }, [ready, filter]);

  const revert = useCallback(
    async (entry: Entry) => {
      const ok = window.confirm(
        `${t("この変更を取り消しますか？")}\n「${entry.itemTitle}」${t(
          "が、この変更の前の状態に戻ります。取り消したことも変わった記録に残ります。",
        )}`,
      );
      if (!ok) return;
      setRevertingId(entry.id);
      setNotice(null);
      const supabase = createClient();
      const { error } = await supabase.rpc("revert_main_history", { p_history_id: entry.id });
      setRevertingId(null);
      if (error) {
        setNotice({ kind: "error", text: revertErrorMessage(error.message ?? "") ?? toMergeError(error) });
        // 取り消せなかった理由が「そのあとに変わった」などなら、今の記録を読み直して出し分けを合わせる
        setReloadKey((k) => k + 1);
        return;
      }
      setNotice({ kind: "success", text: "変更を取り消しました。" });
      setReloadKey((k) => k + 1);
    },
    [t],
  );

  const filtered = filter.text.trim() !== "" || filter.kind !== "" || filter.person !== "";

  return (
    <div className="min-h-dvh bg-slate-50 text-slate-900">
      <MergeHeader
        crumbs={
          ready
            ? [{ label: ready.projectName, href: `/projects/${projectId}` }, { label: t("変わった記録") }]
            : [{ label: t("変わった記録") }]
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
        {ready && (
          <>
            <div>
              <h1 className="text-lg font-semibold">{t("決まったことの変わった記録")}</h1>
              <p className="mt-1 text-sm text-slate-500">
                {t("決まったことが変わった記録を、新しいものから並べています。")}
                {/* 取り消せるのは変える・終えるの記録（直接の変更も反映も）。追加・置き換えは取り消せない（RPC revert_main_history と同じ）。
                    足した記録が取り消せない理由はここに 1 回だけ書く（第8周 G2：記録の全件に同じ文が繰り返し出ていた） */}
                {ready.myRole === "owner" &&
                  t(
                    `変えた・終えた記録は、${ownerName}が 1 件ずつ取り消せます。足した記録は取り消せません（項目ごと消えてしまうため。要らなければ項目を終えてください）。`,
                  )}
              </p>
            </div>

            <form
              role="search"
              aria-label="記録の絞り込み"
              className="flex flex-wrap items-end gap-2 rounded-lg border border-slate-200 bg-white p-3 text-sm"
              onSubmit={(e) => e.preventDefault()}
            >
              <label className="min-w-0 flex-1 basis-48">
                <span className="text-xs text-slate-500">言葉</span>
                <input
                  type="search"
                  value={filter.text}
                  onChange={(e) => setFilter((f) => ({ ...f, text: e.target.value }))}
                  placeholder={t("題名・中身・話し合い")}
                  className={inputClass}
                  data-testid="history-filter-text"
                />
              </label>
              <label>
                <span className="text-xs text-slate-500">種類</span>
                <select
                  value={filter.kind}
                  onChange={(e) => setFilter((f) => ({ ...f, kind: e.target.value as MainItemKind | "" }))}
                  className={inputClass}
                  data-testid="history-filter-kind"
                >
                  <option value="">すべて</option>
                  {KINDS.map((k) => (
                    <option key={k} value={k}>
                      {MAIN_ITEM_KIND_LABEL[k]}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span className="text-xs text-slate-500">人</span>
                <select
                  value={filter.person}
                  onChange={(e) => setFilter((f) => ({ ...f, person: e.target.value }))}
                  className={inputClass}
                  data-testid="history-filter-person"
                >
                  <option value="">すべて</option>
                  {ready.people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              {filtered && (
                <button
                  type="button"
                  onClick={() => setFilter(EMPTY_FILTER)}
                  className="rounded-md px-2 py-1.5 text-indigo-600 hover:text-indigo-700"
                >
                  絞り込みを外す
                </button>
              )}
            </form>

            {notice && (
              <p
                role={notice.kind === "error" ? "alert" : "status"}
                className={`rounded-lg border px-4 py-2 text-sm ${
                  notice.kind === "error"
                    ? "border-red-200 bg-red-50 text-red-700"
                    : "border-emerald-200 bg-emerald-50 text-emerald-800"
                }`}
                data-testid="history-notice"
              >
                {t(notice.text)}
              </p>
            )}

            <section className="rounded-lg border border-slate-200 bg-white">
              <h2 className="border-b border-slate-200 px-4 py-2 text-sm font-semibold">
                {t("変わった記録")}
                <span className="ml-2 font-normal text-slate-500" data-testid="history-count">
                  {filtered ? `${shown.length} / ${ready.entries.length} 件` : `${ready.entries.length} 件`}
                </span>
              </h2>
              {ready.entries.length === 0 ? (
                <p className="px-4 py-3 text-sm text-slate-500">
                  {t("変わった記録はまだありません（項目を足したり、反映のお願いを反映したりすると、ここに残ります）。")}
                </p>
              ) : shown.length === 0 ? (
                <p className="px-4 py-3 text-sm text-slate-500">絞り込みに合う記録はありません。</p>
              ) : (
                <ol className="divide-y divide-slate-100">
                  {shown.map((e, i) => (
                    <HistoryRow
                      key={e.id}
                      latest={i === 0 && !filtered}
                      entry={e}
                      projectId={projectId}
                      names={ready.names}
                      all={ready.entries}
                      isOwner={ready.myRole === "owner"}
                      reverting={revertingId === e.id}
                      busy={revertingId !== null}
                      onRevert={revert}
                    />
                  ))}
                </ol>
              )}
              {ready.truncated && (
                <p className="border-t border-slate-100 px-4 py-2 text-xs text-slate-500">
                  新しいものから {HISTORY_LIMIT} 件まで出しています。
                </p>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}

function HistoryRow({
  latest = false,
  entry,
  projectId,
  names,
  all,
  isOwner,
  reverting,
  busy,
  onRevert,
}: {
  /** いちばん新しい記録（使い方の案内の最後の歩みが指す） */
  latest?: boolean;
  entry: Entry;
  projectId: string;
  names: Map<string, string>;
  all: Entry[];
  isOwner: boolean;
  reverting: boolean;
  busy: boolean;
  onRevert: (entry: Entry) => void;
}) {
  const t = useWords();
  const [mode] = useWordMode();
  const changes = shownChanges(entry);
  const who = entry.who ? (names.get(entry.who) ?? LEFT_MEMBER) : DELETED_USER;
  // 反映のお願いからの記録：出した人 → 反映した人（同じ人・分からないときは反映した人だけ）
  const handOff = describeHandOff(
    entry.requester === undefined ? undefined : entry.requester ? (names.get(entry.requester) ?? LEFT_MEMBER) : DELETED_USER,
    who,
    entry.requester !== undefined && entry.requester !== null && entry.requester === entry.who,
    mode === "engineer",
  );
  const state = revertState(entry, all);
  const target = entry.reverts_history_id ? all.find((h) => h.id === entry.reverts_history_id) : undefined;
  const fromMessage =
    entry.manual &&
    !entry.reverts_history_id &&
    (entry.source_message_id !== null ||
      (entry.op === "add" && readField(entry.after, "source_message_id") !== null) ||
      (entry.op === "close" && readField(entry.after, "status") === "superseded"));

  const show = (field: HistoryField, value: string | null) => {
    if (value === null || value === "") return "なし";
    if (field === "kind") return MAIN_ITEM_KIND_LABEL[value as MainItemKind] ?? value;
    if (field === "status") return MAIN_ITEM_STATUS_LABEL[value as MainItemStatus] ?? value;
    if (field === "assignee_id" || field === "ball_holder_id") return names.get(value) ?? "（不明）";
    if (field === "due_date" || field === "next_review_date") return formatDate(value);
    return value;
  };

  let badge: { text: string; className: string };
  if (entry.reverts_history_id) badge = { text: t("変更の取り消し"), className: "bg-rose-50 text-rose-800" };
  else if (fromMessage) badge = { text: "発言から", className: "bg-emerald-50 text-emerald-800" };
  else if (entry.manual) badge = { text: entry.op === "add" ? "手で追加" : "直接の変更", className: "bg-amber-50 text-amber-800" };
  else badge = { text: t("反映のお願いから"), className: "bg-indigo-50 text-indigo-700" };

  return (
    <li
      className="px-4 py-3 text-sm"
      data-testid="history-entry"
      data-history-id={entry.id}
      data-tour={latest ? "history-latest" : undefined}
    >
      <div className="flex flex-wrap items-center gap-2">
        {mode === "engineer" && (
          <code className="rounded bg-slate-100 px-1 text-xs text-slate-600" title={entry.id}>
            {entry.id.slice(0, 7)}
          </code>
        )}
        <span className={`rounded px-1.5 py-0.5 text-xs ${badge.className}`}>{badge.text}</span>
        <span className="rounded border border-slate-200 px-1.5 py-0.5 text-xs text-slate-600">
          {MERGE_OP_LABEL[entry.op]}
        </span>
        {entry.itemExists && entry.main_item_id ? (
          <Link
            href={`/projects/${projectId}/items/${entry.main_item_id}`}
            className="min-w-0 break-words font-medium text-indigo-600 hover:text-indigo-700"
            data-testid="history-item-title"
          >
            {entry.itemTitle}
          </Link>
        ) : (
          <span className="min-w-0 break-words font-medium" data-testid="history-item-title">
            {entry.itemTitle}
            <span className="ml-1 text-xs font-normal text-slate-500">（項目は消されています）</span>
          </span>
        )}
        {state === "reverted" && (
          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-600" data-testid="history-reverted">
            {t("取り消された変更")}
          </span>
        )}
      </div>

      <p className="mt-1 text-xs text-slate-500">
        <time dateTime={entry.created_at}>{formatDateTime(entry.created_at)}</time>
        <span className="mx-1">・</span>
        {entry.reverts_history_id ? (
          <>
            {`${who} が`}
            {t("変更を取り消しました")}
            {target &&
              (mode === "engineer"
                ? `（対象：${target.id.slice(0, 7)} 「${target.itemTitle}」）`
                : `（対象：${formatDateTime(target.created_at)} の記録）`)}
          </>
        ) : fromMessage ? (
          <>
            {`${who} が`}
            {entry.messageBranch && entry.source_message_id ? (
              <>
                {t("話し合い")}「
                <Link
                  href={`/projects/${projectId}/branches/${entry.messageBranch.id}#message-${entry.source_message_id}`}
                  className="text-indigo-600 hover:text-indigo-700"
                >
                  {entry.messageBranch.title}
                </Link>
                」の発言から
              </>
            ) : (
              "発言（今は消されています）から"
            )}
            {entry.op === "add" ? t("決まったことにした") : "新しい項目に置き換えた"}
          </>
        ) : entry.manual ? (
          `${who} が${entry.op === "add" ? "「項目を追加」で作成" : t("直接変更（反映のお願いなし）")}`
        ) : (
          <span data-testid="history-handoff">
            {handOff.kind === "pair" ? (
              <span data-testid="history-requester">{`${handOff.requester} が`}</span>
            ) : (
              `${who} が`
            )}
            {entry.branch ? (
              <>
                {t("話し合い")}「
                <Link
                  href={`/projects/${projectId}/branches/${entry.branch.id}`}
                  className="text-indigo-600 hover:text-indigo-700"
                >
                  {entry.branch.title}
                </Link>
                」の
                {/* エンジニアモードは「の PR をマージ」と本当の空白を入れる（文字として読んでも詰まらないように。第8周） */}
                {mode === "engineer" && " "}
                <Link
                  href={`/projects/${projectId}/branches/${entry.branch.id}/merge`}
                  className={`${mode === "engineer" ? "" : "mx-1 "}text-indigo-600 hover:text-indigo-700`}
                  data-testid="history-merge-link"
                >
                  {t("反映のお願い")}
                </Link>
                {mode === "engineer" && " "}
                {handOff.kind === "pair" ? "を出し" : t("を反映")}
              </>
            ) : handOff.kind === "pair" ? (
              t("反映のお願い（今は消されています）を出し")
            ) : (
              t("反映（反映のお願いは消されています）")
            )}
            {handOff.kind === "pair" && (
              <>
                <span className="mx-1" aria-label="、そのあと">
                  →
                </span>
                <span className="font-medium text-slate-700" data-testid="history-merger">
                  {`${handOff.merger} ${handOff.mergedVerb}`}
                </span>
              </>
            )}
          </span>
        )}
      </p>

      {changes.length > 0 &&
        (mode === "engineer" ? (
          <ul className="mt-2 space-y-0.5 font-mono text-xs" data-testid="history-diff">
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
          <ul className="mt-2 space-y-1" data-testid="history-diff">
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

      {isOwner && state === "ok" && (
        <div className="mt-2">
          <button
            type="button"
            onClick={() => onRevert(entry)}
            disabled={busy}
            className="rounded-md border border-slate-300 px-2.5 py-1 text-xs text-slate-900 hover:bg-slate-50 disabled:opacity-50"
            data-testid="history-revert"
          >
            {reverting ? "取り消し中…" : t("この変更を取り消す")}
          </button>
        </div>
      )}
      {/* 足した記録は、上の説明に 1 回だけ書く（記録ごとには出さない。第8周 G2）。置き換えの記録は数が少ないので、ここで知らせる */}
      {isOwner && state === "not_revertible" && entry.op !== "add" && (
        <p className="mt-2 text-xs text-slate-400" data-testid="history-revert-unavailable">
          {t("置き換えの記録は取り消せません。")}
        </p>
      )}
      {isOwner && (state === "changed_after" || state === "item_missing") && (
        <p className="mt-2 text-xs text-slate-500" data-testid="history-revert-blocked">
          {state === "changed_after"
            ? t("このあとに同じ項目がさらに変わっているため、取り消せません。")
            : t("項目が消されているため、取り消せません。")}
        </p>
      )}
    </li>
  );
}
