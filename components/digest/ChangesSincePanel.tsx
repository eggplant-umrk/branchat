"use client";

// 「前回見てから変わったこと」の欄（担当E）。プロジェクト画面の上に置く。
// 自分で読み込む：touch_project_visit で前回の時刻を受け取り（同時に今の時刻に更新される）、
// 前回より後に変わった main 項目・マージ依頼・ブランチを読んで lib/digest.ts でまとめる。
// 担当H：更新の行に変わった所（main_history の before/after）と「手で」「マージで」の札、
// ブランチの行に前回より後の発言の件数と最後に話した人を出す。
// 第4周 K：決定・追加・更新の行に変えた人（「Bob が」、マージは「Bob が出した反映のお願いを、Alice が反映」。第8周 F8 で文を直した）を出す。
// 受け取った前回の時刻は sessionStorage にプロジェクトごとに置き、同じタブで読み込み直しても同じ一覧を出す。

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { formatDateTime } from "@/components/project/format";
import {
  buildDigest,
  describeChangers,
  describeMessages,
  DIGEST_SECTIONS,
  summarizeDigest,
  type BranchChange,
  type Digest,
  type DigestSectionKey,
  type ItemChange,
  type MergeRequestChange,
} from "@/lib/digest";
import { createClient } from "@/lib/supabase/client";
import { toJapaneseError, useUser } from "@/lib/supabase/hooks";
import { MAIN_ITEM_KIND_LABEL, MAIN_ITEM_STATUS_LABEL } from "@/lib/types/database";
import { useTourState } from "@/components/tour/tourStore";
import { DEFAULT_ROLE_NAMES, isShowingPlaced, nextHint } from "@/components/tour/tourSteps";
import { canSwitch, currentPerspective, perspectiveLabels } from "@/components/demo/demoPerspective";
import { readDemoSessions } from "@/components/demo/demoSessions";
import { OPEN_NEW_BRANCH_EVENT } from "@/components/project/BranchPanel";
import { useWords } from "@/lib/useWords";
import { readStoredSince, sinceScope, storeSince } from "./sinceStorage";
import { touchProjectVisitOnce } from "./touchVisit";

/** 1 つの種類で最初に見せる行数（残りは「残り N 件を見る」で開く） */
const FIRST_ROWS = 5;

type State =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; digest: Digest };

/** 前回の時刻を受け取ってから読む。onSince は前回の時刻を覚えておくため（読み直しで RPC を呼び直さない） */
async function loadDigest(
  projectId: string,
  knownSince: { since: string | null } | null,
  onSince: (since: string | null) => void,
): Promise<Digest> {
  const supabase = createClient();
  let since: string | null;
  // 覚える単位はプロジェクト × 人（デモの視点の切り替えで、2 人の「前回」が混ざらないように。第8周 H6）。
  // getSession はブラウザに覚えたセッションを読むだけ（通信しない）
  const { data: auth } = await supabase.auth.getSession();
  const scope = sinceScope(projectId, auth.session?.user.id);
  // 同じタブで読み込み直したときは、最初に受け取った前回の時刻（sessionStorage）を使う
  const stored = knownSince ?? readStoredSince(scope);
  if (stored) {
    since = stored.since;
    if (!knownSince) {
      onSince(since);
      // 開いたことは記録しておく（返ってくる時刻は、さっき開いた時刻なので使わない）
      touchProjectVisitOnce(supabase, projectId, scope).catch(() => {});
    }
  } else {
    since = await touchProjectVisitOnce(supabase, projectId, scope);
    storeSince(scope, since);
    onSince(since);
  }
  if (since === null) return { firstVisit: true };

  const [itemsRes, historyRes, branchesRes, openRequestsRes, messagesRes] = await Promise.all([
    supabase
      .from("main_items")
      .select("id, kind, title, status, created_at, updated_at")
      .eq("project_id", projectId)
      .gt("updated_at", since),
    // before / after は変わった所を出すため、manual は「手で」「マージで」を見分けるため、changed_by は「誰が」を出すため
    supabase
      .from("main_history")
      .select("main_item_id, merge_request_id, op, created_at, before, after, manual, changed_by")
      .eq("project_id", projectId)
      .gt("created_at", since),
    supabase.from("branches").select("id, title, created_at, last_message_at").eq("project_id", projectId),
    // マージ待ちの欄：前回より後に open になったマージ依頼だけ（opened_at が無い古い行は created_at で見る）。
    // merge_requests には project_id が無いので、ブランチをつないで絞る
    supabase
      .from("merge_requests")
      .select("id, branch_id, status, created_at, opened_at, merged_at, merged_by, created_by, branches!inner(project_id)")
      .eq("branches.project_id", projectId)
      .eq("status", "open")
      .or(`opened_at.gt."${since}",and(opened_at.is.null,created_at.gt."${since}")`),
    // 前回より後の発言（件数と最後に話した人を出すため。本文は読まない）
    supabase
      .from("messages")
      .select("branch_id, user_id, created_at, branches!inner(project_id)")
      .eq("branches.project_id", projectId)
      .gt("created_at", since),
  ]);
  const firstError =
    itemsRes.error ?? historyRes.error ?? branchesRes.error ?? openRequestsRes.error ?? messagesRes.error;
  if (firstError) throw firstError;

  const history = historyRes.data ?? [];

  // マージの欄と「誰が」：main_history に出てくるマージ依頼だけを読む
  // （マージすると必ず項目の履歴が残るので、前回より後のマージはここに入る）
  const historyRequestIds = [
    ...new Set(history.map((h) => h.merge_request_id).filter((id): id is string => id !== null)),
  ];
  const historyRequestsRes =
    historyRequestIds.length > 0
      ? await supabase
          .from("merge_requests")
          .select("id, branch_id, status, created_at, opened_at, merged_at, merged_by, created_by")
          .in("id", historyRequestIds)
      : { data: [], error: null };
  if (historyRequestsRes.error) throw historyRequestsRes.error;
  const messages = (messagesRes.data ?? []).map((m) => ({
    branch_id: m.branch_id,
    user_id: m.user_id,
    created_at: m.created_at,
  }));

  const requestById = new Map<string, Omit<NonNullable<typeof openRequestsRes.data>[number], "branches">>();
  for (const r of historyRequestsRes.data ?? []) requestById.set(r.id, r);
  for (const r of openRequestsRes.data ?? []) if (!requestById.has(r.id)) requestById.set(r.id, r);
  const mergeRequests = [...requestById.values()].map((r) => ({
    id: r.id,
    branch_id: r.branch_id,
    status: r.status,
    created_at: r.created_at,
    opened_at: r.opened_at,
    merged_at: r.merged_at,
    merged_by: r.merged_by,
    created_by: r.created_by,
  }));

  // 名前が要る人（番の人・担当の前後、最後に話した人、変えた人・マージした人）だけ profiles から読む
  const personIds = new Set<string>(
    messages.map((m) => m.user_id).filter((id): id is string => id !== null),
  );
  for (const h of history) if (h.changed_by) personIds.add(h.changed_by);
  for (const r of mergeRequests) if (r.merged_by) personIds.add(r.merged_by);
  // マージでの変更は「Bob が出した反映のお願いを、Alice が反映」と出すので、依頼した人の名前も読む
  for (const r of mergeRequests) if (r.created_by) personIds.add(r.created_by);
  for (const h of history) {
    for (const snapshot of [h.before, h.after]) {
      if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) continue;
      for (const field of ["ball_holder_id", "assignee_id"]) {
        const value = snapshot[field];
        if (typeof value === "string" && value) personIds.add(value);
      }
    }
  }
  let profiles: { id: string; display_name: string }[] | undefined = [];
  if (personIds.size > 0) {
    const profilesRes = await supabase.from("profiles").select("id, display_name").in("id", [...personIds]);
    // 名前が読めなくても欄は出す（番の人などの名前は「（不明）」、「誰が」は出さない）。
    // 読めたのに入っていない人は、プロジェクトから外れて見えなくなった人（「（退出したメンバー）」と出る）
    profiles = profilesRes.error ? undefined : (profilesRes.data ?? []);
  }

  return buildDigest({
    since,
    mainItems: itemsRes.data ?? [],
    history,
    messages,
    profiles,
    branches: branchesRes.data ?? [],
    mergeRequests,
  });
}

export function ChangesSincePanel({ projectId }: { projectId: string }) {
  const [state, setState] = useState<State>({ status: "loading" });
  const [version, setVersion] = useState(0);
  const t = useWords();
  // 受け取った前回の時刻。「もう一度読み込む」では RPC を呼び直さない
  // （呼び直すと、さっき書いた「今」が前回になり、変化が消えてしまう）
  const sinceRef = useRef<{ projectId: string; since: string | null } | null>(null);
  // 使い方の案内の最後の歩み（一覧に載った項目を見せている間）
  const placing = isShowingPlaced(useTourState().state);

  useEffect(() => {
    let active = true;
    const known = sinceRef.current?.projectId === projectId ? sinceRef.current : null;
    loadDigest(projectId, known, (since) => {
      sinceRef.current = { projectId, since };
    })
      .then((digest) => {
        if (active) setState({ status: "ready", digest });
      })
      .catch((e: unknown) => {
        if (active) {
          const err = e && typeof e === "object" && "message" in e ? (e as { message?: string }) : null;
          setState({ status: "error", message: toJapaneseError(err) });
        }
      });
    return () => {
      active = false;
    };
  }, [projectId, version]);

  if (state.status === "loading") {
    return <Card>前回からの変化を読み込み中…</Card>;
  }

  if (state.status === "error") {
    return (
      <Card>
        <span className="text-red-600">前回からの変化を読み込めませんでした。{state.message}</span>
        <button
          type="button"
          onClick={() => {
            setState({ status: "loading" });
            setVersion((v) => v + 1);
          }}
          className="ml-3 rounded-md border border-slate-300 px-2 py-1 text-sm text-slate-900 hover:bg-slate-50"
        >
          もう一度読み込む
        </button>
      </Card>
    );
  }

  const { digest } = state;
  // 案内の最後の歩みで、まだ数えられる変化が無い（はじめて開いた・視点を切り替えた直後に「前回」が今になった など）ときは、
  // 「変化なし」の代わりに一覧への案内を出す（自分の反映のお願いが載ったのに「変化なし」と出て、載っていないと思わせていた。第8周 H6）
  if (placing && (digest.firstVisit || digest.total === 0)) {
    return (
      <Card>
        <span data-testid="changes-since-placed">
          {t("いま反映した項目は、下の「決まったこと」の一覧に載っています。")}
        </span>
      </Card>
    );
  }
  if (digest.firstVisit) {
    return <FirstVisitCard />;
  }

  const sinceLabel = formatDateTime(digest.since);
  if (digest.total === 0) {
    return <Card>前回（{sinceLabel}）から変わったことはありません。</Card>;
  }

  /** 種類ごとの行（項目・マージ依頼・ブランチで、行の作りとリンク先が違う） */
  function rowsFor(key: DigestSectionKey): ReactNode[] {
    if (digest.firstVisit) return [];
    switch (key) {
      case "decided":
      case "added":
      case "updated":
        return digest[key].map((c) => <ItemRow key={c.id} projectId={projectId} change={c} />);
      case "merged":
      case "waiting":
        return digest[key].map((c) => (
          <MergeRequestRow key={c.id} projectId={projectId} change={c} merged={key === "merged"} />
        ));
      case "newBranches":
      case "activeBranches":
        return digest[key].map((c) => <BranchRow key={c.id} projectId={projectId} change={c} />);
    }
  }

  return (
    <section aria-labelledby="changes-since-heading" className="rounded-lg border border-slate-200 bg-white">
      <h2
        id="changes-since-heading"
        className="border-b border-slate-200 px-4 py-2 text-sm font-semibold text-slate-900"
      >
        前回（{sinceLabel}）から：
        <span className="font-normal">{t(summarizeDigest(digest))}</span>
      </h2>
      <div className="divide-y divide-slate-100">
        {DIGEST_SECTIONS.map(({ key, label }) => {
          const rows = rowsFor(key);
          if (rows.length === 0) return null;
          return <Section key={key} label={t(label)} rows={rows} />;
        })}
      </div>
    </section>
  );
}

function Card({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm text-slate-500">{children}</p>
  );
}

function Section({ label, rows }: { label: string; rows: ReactNode[] }) {
  const [open, setOpen] = useState(false);
  const shown = open ? rows : rows.slice(0, FIRST_ROWS);
  const rest = rows.length - shown.length;
  return (
    <div className="px-4 py-2">
      <h3 className="text-xs font-semibold text-slate-500">
        {label}
        <span className="ml-1 font-normal">{rows.length} 件</span>
      </h3>
      <ul className="mt-1 space-y-0.5">{shown}</ul>
      {rest > 0 && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="mt-1 text-xs text-indigo-600 hover:underline"
        >
          残り {rest} 件を見る
        </button>
      )}
    </div>
  );
}

function RowLink({ href, children, at }: { href: string; children: ReactNode; at: string }) {
  return (
    <li>
      <Link
        href={href}
        className="-mx-2 flex items-baseline justify-between gap-2 rounded px-2 py-1 hover:bg-slate-50"
      >
        <span className="min-w-0 break-words text-sm text-slate-900">{children}</span>
        <span className="shrink-0 text-xs text-slate-500">{formatDateTime(at)}</span>
      </Link>
    </li>
  );
}

function Tag({ children, tone = "slate" }: { children: ReactNode; tone?: "slate" | "indigo" | "amber" }) {
  const color =
    tone === "indigo"
      ? "bg-indigo-50 text-indigo-700"
      : tone === "amber"
        ? "bg-amber-50 text-amber-800"
        : "bg-slate-100 text-slate-600";
  // 札の中では折り返さない（「反映で」が「反映／で」に割れないように）
  return <span className={`mr-1.5 inline-block whitespace-nowrap rounded px-1.5 py-0.5 text-xs ${color}`}>{children}</span>;
}

/** 行の後ろに付ける補足（変わった所・発言の件数など） */
function Note({ children }: { children: ReactNode }) {
  return <span className="ml-1.5 text-xs text-slate-500">{children}</span>;
}

function ItemRow({ projectId, change }: { projectId: string; change: ItemChange }) {
  const t = useWords();
  const changers = describeChangers(change.changedBy);
  // 「営業 が出した反映のお願いを、PM が反映」と出したときは、後ろの「反映で」の札は重ねない
  const saysMerge = change.changedBy.some((c) => typeof c !== "string");
  const mergeTag = change.viaMerge && !saysMerge;
  return (
    <RowLink href={`/projects/${projectId}/items/${change.id}`} at={change.at}>
      <Tag>{MAIN_ITEM_KIND_LABEL[change.kind]}</Tag>
      {change.title}
      {/* 誰が変えたか・足したか（「Bob が」） */}
      {changers && <span className="ml-1.5 text-xs font-medium text-slate-700">{t(changers)}</span>}
      {/* 変わった所が出せるときはそれを、出せないときは今の状態を出す */}
      {change.details.length > 0 ? (
        <Note>{change.details.join("・")}</Note>
      ) : (
        change.status !== "open" && <Note>（{MAIN_ITEM_STATUS_LABEL[change.status]}）</Note>
      )}
      {(mergeTag || change.viaManual) && (
        <span className="ml-1.5">
          {mergeTag && <Tag tone="indigo">{t("反映で")}</Tag>}
          {change.viaManual && <Tag tone="amber">手で</Tag>}
        </span>
      )}
    </RowLink>
  );
}

function MergeRequestRow({
  projectId,
  change,
  merged,
}: {
  projectId: string;
  change: MergeRequestChange;
  /** 反映ずみの欄の行（話し合いはもう反映ずみなので、札は「新しい話し合い」ではなく「反映ずみ」。第8周） */
  merged: boolean;
}) {
  const t = useWords();
  const messages = describeMessages(change.messages);
  return (
    <RowLink href={`/projects/${projectId}/branches/${change.branchId}/merge`} at={change.at}>
      {merged ? (
        <Tag tone="indigo">{t("反映ずみ")}</Tag>
      ) : (
        change.newBranch && <Tag>{t("新しい話し合い")}</Tag>
      )}
      {/* 話し合いの名前は「」でくくる（「新しい話し合い」の札と続けて読まれないように。第8周） */}
      <span data-testid="digest-request-title">
        「{change.branchTitle ?? t("（読めない話し合い）")}」
      </span>
      <span className="text-xs text-slate-500">{t("の反映のお願い")}</span>
      {messages && <Note>発言 {messages}</Note>}
    </RowLink>
  );
}

function BranchRow({ projectId, change }: { projectId: string; change: BranchChange }) {
  const messages = describeMessages(change.messages);
  return (
    <RowLink href={`/projects/${projectId}/branches/${change.id}`} at={change.at}>
      {change.title}
      {messages && <Note>発言 {messages}</Note>}
    </RowLink>
  );
}

/**
 * はじめて開いたときの箱。デモの人（匿名ログイン）には、次にやることを 1 行で案内する
 * （審査の人が最初に見る画面なので、本筋の流れと押すボタンの名前を出す）。
 * 第7周 T5：使い方の案内の 1 歩目と同じく「新しい話し合い」から始める流れにした。
 * 押すボタンは文の下の行に置く（案内の吹き出しがボタンの下に出ても、切り抜きの縁取りもこの文を隠さない）
 */
function FirstVisitCard() {
  const user = useUser();
  const t = useWords();
  const isDemo = user?.is_anonymous === true;
  const tour = useTourState();
  // 使い方の案内（ツアー）の進み具合を読み終えるまでは出さない。
  // 案内の最中も出す：歩み 1 は、この中の「新しい話し合い」を指す（スマホでページの下まで動かさずに済むように）
  const tourPending = !tour.loaded;

  if (!isDemo || tourPending) {
    return <Card>はじめて開きました。次に開いたとき、ここに前回から変わったことが出ます。</Card>;
  }
  // 案内を最後まで終えた人には「次は：…」を出す（終えたあとも「まずはこれ」が出て、次が分からなかった。第9周 K1）
  const sessions = readDemoSessions();
  const next = nextHint(
    tour.state,
    canSwitch(sessions, user.id) ? currentPerspective(sessions, user.id) : null,
    perspectiveLabels(sessions.scene) ?? DEFAULT_ROLE_NAMES,
  );
  return (
    <div className="rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-slate-900">
      <span className="font-medium">{next ? "次は：" : "まずはこれを試してください："}</span>
      {t(
        next ??
          "議題を立てて話し合いを始め、少し話したら「決まったことの下書きを作る」で AI に反映のお願いの下書きを作らせます。出した反映のお願いを確かめて反映すると、決まったことに載ります。",
      )}
      <button
        type="button"
        data-tour="new-branch-top"
        onClick={() => window.dispatchEvent(new Event(OPEN_NEW_BRANCH_EVENT))}
        className="mt-3 block w-fit rounded-md border border-indigo-300 bg-white px-2 py-0.5 font-medium text-indigo-700 hover:bg-indigo-100 hover:text-indigo-800"
      >
        {t("新しい話し合い")}
      </button>
    </div>
  );
}
