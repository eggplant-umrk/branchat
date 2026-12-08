"use client";

// 担当A：マージ依頼の画面
// 流れ：マージ依頼を作る（下書き）→ 項目を足す・直す・消す →「レビューに出す」（open）→ owner が「マージ」
// 管理する人が自分で下書きを開いたときは「反映する」1 回で、open → マージを順に呼ぶ（RPC はそのまま。変わった記録も同じに残る）。
// 反映したら、載った項目を justPlaced で渡してプロジェクトの画面へ移る（一覧で光らせる）

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useUser } from "@/lib/supabase/hooks";
import {
  MAIN_ITEM_KIND_LABEL,
  MERGE_REQUEST_STATUS_LABEL,
  type MergeRequest,
  type MergeRequestItem,
  type MergeResult,
} from "@/lib/types/database";
import { notifyTour } from "@/components/tour/tourStore";
import { afterMergeDestination } from "@/components/tour/tourSteps";
import { markJustPlaced, splitByOp } from "@/components/project/justPlaced";
import { readAiUsedLabel } from "@/components/branch/aiLabel";
import { readSampleDraftNote } from "@/components/tour/sampleDraft";
import { useWords } from "@/lib/useWords";
import { useDemoRoleNames } from "@/components/demo/useDemoRoleNames";
import { MergeHeader } from "./MergeHeader";
import { MergeItemForm } from "./MergeItemForm";
import {
  MERGE_ITEM_OP_LABEL,
  formatDate,
  formatDateTime,
  primaryButton,
  secondaryButton,
  toMergeError,
  type MemberName,
} from "./shared";
import { useMergeData, type MergeData, type MergeTarget, type ReflectedItem } from "./useMergeData";
import { BeforeAfterList, mergeValueFormatter } from "./BeforeAfterList";
import { toBeforeAfterLines, updateDiffs } from "@/lib/beforeAfter";
import { ConflictNotice } from "./ConflictNotice";
import type { ChangedVia } from "./conflicts";
import { ReviewComments, useItemComments } from "./ReviewComments";
import { useReviewSignals } from "./useReviewSignals";
import { notifySlack } from "./notifySlack";

/** そのまま画面に出してよい（日本語にした）エラー */
class ShownError extends Error {}

/** 決まったことに反映する前の確認（戻せない操作なので窓は残す） */
const MERGE_CONFIRM = "決まったことに載せます。よろしいですか？";

/** 反映する前の知らせの、先に変わった種類（words で言い換える） */
const CHANGED_VIA_LABEL: Record<ChangedVia, string> = {
  merge: "先に反映された変更",
  direct: "先に直接の変更",
  revert: "先に変更の取り消し",
};

const STATUS_BADGE: Record<MergeRequest["status"], string> = {
  draft: "bg-slate-100 text-slate-700 border-slate-200",
  open: "bg-amber-50 text-amber-700 border-amber-200",
  merged: "bg-emerald-50 text-emerald-700 border-emerald-200",
  rejected: "bg-red-50 text-red-700 border-red-200",
};

export function MergeScreen() {
  const { projectId, branchId } = useParams<{ projectId: string; branchId: string }>();
  return <MergeView key={`${projectId}/${branchId}`} projectId={projectId} branchId={branchId} />;
}

function MergeView({ projectId, branchId }: { projectId: string; branchId: string }) {
  const user = useUser();
  const t = useWords();
  const { state, reload } = useMergeData(projectId, branchId, user?.id);
  const ready = state.status === "ready";

  return (
    <div className="min-h-dvh bg-slate-50 text-slate-900">
      <MergeHeader
        crumbs={
          ready
            ? [
                { label: state.data.projectName, href: `/projects/${projectId}` },
                { label: state.data.branch.title, href: `/projects/${projectId}/branches/${branchId}` },
                { label: t("反映のお願い") },
              ]
            : [{ label: t("反映のお願い") }]
        }
      />
      <main className="mx-auto w-full max-w-3xl space-y-4 p-4">
        {user === null ? (
          <Notice>
            ログインしてください。
            <Link href="/login" className="ml-2 text-indigo-600 hover:text-indigo-700">
              ログインへ
            </Link>
          </Notice>
        ) : state.status === "loading" ? (
          <p className="text-sm text-slate-500">読み込み中…</p>
        ) : state.status === "not_found" ? (
          <Notice>
            見つからないか、権限がありません。
            <Link href="/projects" className="ml-2 text-indigo-600 hover:text-indigo-700">
              プロジェクト一覧へ戻る
            </Link>
          </Notice>
        ) : state.status === "error" ? (
          <Notice>
            <span role="alert" className="text-red-600">
              {state.message}
            </span>
          </Notice>
        ) : (
          <MergeBody projectId={projectId} branchId={branchId} data={state.data} reload={reload} />
        )}
      </main>
    </div>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto mt-8 max-w-md rounded-lg border border-slate-200 bg-white p-6 text-center text-sm">
      {children}
    </div>
  );
}

function MergeBody({
  projectId,
  branchId,
  data,
  reload,
}: {
  projectId: string;
  branchId: string;
  data: MergeData;
  reload: () => void;
}) {
  const { current, items, targets, members, myRole, requests, branch, reflected, rejectedItems, rejectedByNames } = data;
  const isOwner = myRole === "owner";
  const router = useRouter();
  const t = useWords();
  // 反映する人の呼び方：営業・PTA のデモでは場面の名前（PM・会長）、ほかは「管理する人」（第8周 F8）
  const ownerRole = useDemoRoleNames()?.owner ?? "管理する人";
  // 「PM が」のように、英字の名前のあとは半角の空白を 1 つ入れる
  const ownerName = /[A-Za-z0-9]$/.test(ownerRole) ? `${ownerRole} ` : ownerRole;
  // マージ済み・クローズのブランチでは、新しいマージ依頼を作れない・open にできない（DB でも弾く）
  const branchClosed = branch.state === "merged" || branch.state === "closed";
  const [busy, setBusy] = useState(false);
  // 押した瞬間にボタンの文字を変えるため、いま何をしているか（state の反映を待たずに二重に押されたのも止める）
  const [running, setRunning] = useState<"merge" | "open" | null>(null);
  const busyRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const editable = current?.status === "draft";
  // 話し合いの画面で AI に下書きを作らせたときの「AI：Gemini（モデル名）」（下書きのあいだだけ、小さく出す）
  const [aiLabel, setAiLabel] = useState<string | null>(null);
  // 使い方の案内で AI が使えず、見本の下書きを入れたときの一言（sampleDraft.ts）
  const [sampleNote, setSampleNote] = useState<string | null>(null);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setAiLabel(readAiUsedLabel(branchId));
      setSampleNote(readSampleDraftNote(branchId));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [branchId]);
  const past = requests.filter((r) => r.id !== current?.id);
  // ぶつかり・先に反映された変更（第7周 PB）。反映は止めず、反映する前に 1 回知らせる
  const signals = useReviewSignals(projectId, data);
  const hasWarnings = signals.conflicts.length > 0 || signals.changedSince.length > 0;
  const [warnFor, setWarnFor] = useState<"open" | "draft" | null>(null);
  // 項目ごとのコメント（第7周 PB）
  const { comments, error: commentsError, reload: reloadComments } = useItemComments(items.map((i) => i.id));

  async function run(action: () => Promise<string | null>, kind: "merge" | "open" | null = null) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setRunning(kind);
    setError(null);
    setNotice(null);
    try {
      const message = await action();
      if (message) setNotice(message);
    } catch (e) {
      setError(e instanceof ShownError ? e.message : toMergeError(e instanceof Error ? e : null));
    } finally {
      busyRef.current = false;
      setBusy(false);
      setRunning(null);
      reload();
    }
  }

  const createRequest = () =>
    run(async () => {
      const { error: e } = await createClient().from("merge_requests").insert({ branch_id: branchId });
      if (e) throw new ShownError(toMergeError(e));
      return "反映のお願い（下書き）を作りました。項目を足してください。";
    });

  const openRequest = (id: string) =>
    run(async () => {
      const { error: e } = await createClient().rpc("open_merge_request", { p_merge_request_id: id });
      if (e) throw new ShownError(toMergeError(e));
      notifySlack(id, "opened");
      notifyTour("request-opened");
      return `確かめ待ちにしました。${ownerName}が確かめて反映できます。`;
    }, "open");

  const rejectRequest = (id: string) => {
    if (!window.confirm(t("この反映のお願いを見送りますか？"))) return;
    return run(async () => {
      const { error: e } = await createClient().rpc("reject_merge_request", { p_merge_request_id: id });
      if (e) throw new ShownError(toMergeError(e));
      return "反映のお願いを見送りました。";
    });
  };

  /** 反映する（確かめ待ちになっているもの）。載った項目を渡して、プロジェクトの画面へ移る */
  async function mergeOpened(id: string): Promise<string> {
    const supabase = createClient();
    const { data: result, error: e } = await supabase.rpc("merge_merge_request", {
      p_merge_request_id: id,
    });
    if (e) throw new ShownError(toMergeError(e));
    // Slack への知らせ（結果は待たない。失敗しても反映は終わっている）
    notifySlack(id, "merged");
    // 載った項目（読めなくても反映は終わっているので、光らせないだけ）
    const { data: rows } = await supabase.from("main_history").select("main_item_id, op").eq("merge_request_id", id);
    const { placed, changed } = splitByOp(rows ?? []);
    markJustPlaced(projectId, placed);
    markJustPlaced(projectId, changed, "changed");
    // 使い方の案内を次の歩み（一覧の「いま載った」を見せる）へ進めて、プロジェクトの画面へ
    notifyTour("request-merged");
    router.push(afterMergeDestination(projectId));
    const r = result as unknown as MergeResult | null;
    return r
      ? `決まったことに反映しました（新しく追加 ${r.added} 件・変える ${r.updated} 件・終える ${r.closed} 件）。`
      : "決まったことに反映しました。";
  }

  const mergeRequest = (id: string, warned = false) => {
    if (hasWarnings && !warned) {
      setWarnFor("open");
      return;
    }
    if (!window.confirm(t(MERGE_CONFIRM))) return;
    return run(() => mergeOpened(id), "merge");
  };

  /** 管理する人が下書きから 1 回で反映する（確かめ待ちにする → 反映する、を順に呼ぶ） */
  const mergeDraft = (id: string, warned = false) => {
    if (hasWarnings && !warned) {
      setWarnFor("draft");
      return;
    }
    if (!window.confirm(t(MERGE_CONFIRM))) return;
    return run(async () => {
      const { error: e } = await createClient().rpc("open_merge_request", { p_merge_request_id: id });
      if (e) throw new ShownError(toMergeError(e));
      return mergeOpened(id);
    }, "merge");
  };

  const deleteItem = (item: MergeRequestItem) => {
    if (!window.confirm("この項目を消しますか？")) return;
    return run(async () => {
      const { error: e } = await createClient().from("merge_request_items").delete().eq("id", item.id);
      if (e) throw new ShownError(toMergeError(e));
      return null;
    });
  };

  return (
    <>
      <section className="rounded-lg border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <h1 className="text-lg font-semibold">{t("反映のお願い")}</h1>
            {current && (
              <span
                data-testid="merge-request-status"
                data-request-status={current.status}
                className={`rounded-full border px-2 py-0.5 text-xs font-medium ${STATUS_BADGE[current.status]}`}
              >
                {t(MERGE_REQUEST_STATUS_LABEL[current.status])}
              </span>
            )}
          </div>
          {/* 横の間は 20px：使い方の案内の光る枠（はみ出し 6＋縁取り 8。太い枠は 6＋13）が、隣の「見送る」にかからないように */}
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {!current && !branchClosed && (
              <button type="button" onClick={createRequest} disabled={busy} className={primaryButton}>
                {t("反映のお願いを作る")}
              </button>
            )}
            {/* マージ済み・クローズのブランチでは、レビューに出すことを出さない。 */}
            {/* AI の下書きは、話し合いの画面の「決まったことの下書きを作る」1 か所から（第5周の減らす C） */}
            {/* 広い画面では、確かめ待ちのときと同じく「反映する」を右端に置く
                （案内の吹き出しがすぐ右に出るので、「見送る」や下の「項目を足す」・1 件目の操作を隠さない） */}
            {current?.status === "draft" && !branchClosed && isOwner && (
              <button
                type="button"
                onClick={() => mergeDraft(current.id)}
                disabled={busy || items.length === 0}
                data-tour="merge-request"
                className={`${primaryButton} sm:order-last`}
              >
                {t(running === "merge" ? "反映しています…" : "反映する")}
              </button>
            )}
            {current?.status === "draft" && !branchClosed && !isOwner && (
              <button
                type="button"
                onClick={() => openRequest(current.id)}
                disabled={busy || items.length === 0}
                data-tour="open-request"
                className={primaryButton}
              >
                {t(running === "open" ? "出しています…" : "確かめてもらう")}
              </button>
            )}
            {current && isOwner && (
              <button type="button" onClick={() => rejectRequest(current.id)} disabled={busy} className={secondaryButton}>
                {t("見送る")}
              </button>
            )}
            {current?.status === "open" && isOwner && (
              <button
                type="button"
                onClick={() => mergeRequest(current.id)}
                disabled={busy}
                className={primaryButton}
                data-tour="merge-request"
              >
                {t(running === "merge" ? "反映しています…" : "反映する")}
              </button>
            )}
          </div>
        </div>
        <p className="mt-2 text-sm text-slate-500">
          {t(!current
            ? branch.state === "merged"
              ? "この話し合いは反映ずみです。新しい反映のお願いは作れません。反映した項目は下の「これまでの反映のお願い」で見られます。"
              : branch.state === "closed"
                ? "この話し合いは終わっています。新しい反映のお願いは作れません。"
                : "この話し合いで決まったことを、「決まったこと」に反映するためのお願いです。"
            : current.status === "draft"
              ? branchClosed
                ? "下書きですが、話し合いが反映ずみ・終わっているため、確かめてもらえません。"
                : isOwner
                  ? "下書きです。中身を確かめて、よければ「反映する」を押すと「決まったこと」に載ります。"
                  : "下書きです。項目を足し終えたら「確かめてもらう」を押してください。"
              : isOwner
                ? "確かめ待ちです。中身を確かめて「反映する」を押すと「決まったこと」に反映されます。"
                : `確かめ待ちです。${ownerName}が確かめて反映するのを待っています。`)}
        </p>
        {current && data.currentRequester && current.status !== "draft" && (
          <p className="mt-1 text-xs text-slate-500" data-testid="merge-request-requester">
            {t(`出した人：${data.currentRequester}`)}
          </p>
        )}
        {sampleNote && editable && items.length > 0 && (
          <p
            role="status"
            data-testid="sample-draft-note"
            className="mt-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"
          >
            {t(sampleNote)}
          </p>
        )}
        {aiLabel && !sampleNote && editable && items.length > 0 && (
          <p className="mt-1 text-[11px] text-slate-400" data-testid="ai-label">
            {aiLabel}
          </p>
        )}
        {warnFor && current && (
          <div
            role="alert"
            data-testid="merge-warning"
            className="mt-3 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"
          >
            <p className="font-medium">{t("反映する前に確かめてください")}</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5">
              {signals.conflicts.map((g) => (
                <li key={`c-${g.mainItemId}`} className="break-words">
                  {t("ぶつかり")}：{g.title}（{t(`ほかに ${g.entries.length - 1} 件の反映のお願いが変えよう・終えようとしています`)}）
                </li>
              ))}
              {signals.changedSince.map((c, i) => (
                <li key={`s-${c.mainItemId}-${i}`} className="break-words">
                  {t(CHANGED_VIA_LABEL[c.via])}：{c.title}
                </li>
              ))}
            </ul>
            <p className="mt-1 text-amber-800">{t("反映はできます。この反映のお願いで変える欄だけが変わり、ほかの欄は今のまま残ります。")}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  const kind = warnFor;
                  setWarnFor(null);
                  if (kind === "open") mergeRequest(current.id, true);
                  else mergeDraft(current.id, true);
                }}
                disabled={busy}
                className={primaryButton}
              >
                {t("それでも反映する")}
              </button>
              <button type="button" onClick={() => setWarnFor(null)} className={secondaryButton}>
                やめる
              </button>
            </div>
          </div>
        )}
        {notice && <p className="mt-2 whitespace-pre-line text-sm text-emerald-700">{t(notice)}</p>}
        {error && (
          <p role="alert" className="mt-2 text-sm text-red-600">
            {t(error)}
          </p>
        )}
      </section>

      {current && (
        <ConflictNotice
          projectId={projectId}
          conflicts={signals.conflicts}
          changedSince={signals.changedSince}
          canMerge={isOwner}
          ownerName={ownerName}
          members={members}
        />
      )}

      {current && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">
              項目<span className="ml-2 font-normal text-slate-500">{items.length} 件</span>
            </h2>
            {editable && !adding && (
              <button type="button" onClick={() => setAdding(true)} className={primaryButton}>
                項目を足す
              </button>
            )}
          </div>
          {adding && editable && (
            <MergeItemForm
              mergeRequestId={current.id}
              targets={targets}
              members={members}
              onCancel={() => setAdding(false)}
              onDone={() => {
                setAdding(false);
                reload();
              }}
            />
          )}
          {commentsError && (
            <p role="alert" className="text-sm text-red-600">
              コメントを読めませんでした：{commentsError}
            </p>
          )}
          {items.length === 0 ? (
            <p className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm text-slate-500">
              {t("まだ項目がありません。話し合いの画面の「決まったことの下書きを作る」で AI に作らせるか、「項目を足す」で足してください。")}
            </p>
          ) : (
            <ul className="space-y-2">
              {items.map((item) =>
                editingId === item.id && editable ? (
                  <li key={item.id}>
                    <MergeItemForm
                      mergeRequestId={current.id}
                      item={item}
                      targets={targets}
                      members={members}
                      onCancel={() => setEditingId(null)}
                      onDone={() => {
                        setEditingId(null);
                        reload();
                      }}
                    />
                  </li>
                ) : (
                  <MergeItemRow
                    key={item.id}
                    item={item}
                    projectId={projectId}
                    targets={targets}
                    members={members}
                    editable={editable && !busy}
                    compareWithCurrent
                    onEdit={() => setEditingId(item.id)}
                    onDelete={() => deleteItem(item)}
                    footer={
                      <ReviewComments
                        itemId={item.id}
                        comments={comments[item.id] ?? []}
                        members={members}
                        canWrite
                        onAdded={reloadComments}
                      />
                    }
                  />
                ),
              )}
            </ul>
          )}
        </section>
      )}

      {past.length > 0 && (
        <section id="past" className="scroll-mt-4 rounded-lg border border-slate-200 bg-white">
          <h2 className="border-b border-slate-200 px-4 py-2 text-sm font-semibold">{t("これまでの反映のお願い")}</h2>
          <ul className="divide-y divide-slate-100">
            {past.map((r) => (
              <li key={r.id} id={`request-${r.id}`} className="px-4 py-2 text-sm">
                <div className="flex flex-wrap items-center gap-3">
                  <span className={`rounded-full border px-2 py-0.5 text-xs ${STATUS_BADGE[r.status]}`}>
                    {t(MERGE_REQUEST_STATUS_LABEL[r.status])}
                  </span>
                  <span className="text-slate-500">作成 {formatDateTime(r.created_at)}</span>
                  {r.merged_at && <span className="text-slate-500">{t("反映")} {formatDateTime(r.merged_at)}</span>}
                  {r.status === "rejected" && (
                    <span className="text-slate-500">
                      {/* この migration（0015）より前に却下したものは、却下した人・日時が残っていない */}
                      {t("見送り")} {r.rejected_at ? formatDateTime(r.rejected_at) : "（日時の記録なし）"}・
                      {r.rejected_by
                        ? (rejectedByNames[r.rejected_by] ?? "（退出したメンバー）")
                        : r.rejected_at
                          ? "（退会したユーザー）"
                          : t("（見送った人の記録なし）")}
                    </span>
                  )}
                </div>
                {r.status === "merged" && (
                  <ReflectedList projectId={projectId} items={reflected[r.id] ?? []} />
                )}
                {r.status === "rejected" && (
                  <details className="mt-2">
                    <summary className="cursor-pointer text-xs text-slate-500">
                      {t("見送った中身")}（{(rejectedItems[r.id] ?? []).length} {t("件。決まったことには反映していません")}）
                    </summary>
                    {(rejectedItems[r.id] ?? []).length === 0 ? (
                      <p className="mt-1 text-xs text-slate-500">項目はありません。</p>
                    ) : (
                      <ul className="mt-2 space-y-2">
                        {(rejectedItems[r.id] ?? []).map((item) => (
                          <MergeItemRow
                            key={item.id}
                            item={item}
                            projectId={projectId}
                            targets={targets}
                            members={members}
                            editable={false}
                            onEdit={() => {}}
                            onDelete={() => {}}
                          />
                        ))}
                      </ul>
                    )}
                  </details>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

/** マージ済みのマージ依頼で、main に反映した項目の一覧 */
function ReflectedList({ projectId, items }: { projectId: string; items: ReflectedItem[] }) {
  const t = useWords();
  return (
    <details className="mt-2" open>
      <summary className="cursor-pointer text-xs text-slate-500">{t("決まったことに反映した項目")}（{items.length} 件）</summary>
      {items.length === 0 ? (
        <p className="mt-1 text-xs text-slate-500">{t("反映した項目の記録が見つかりません。")}</p>
      ) : (
        <ul className="mt-1 space-y-1">
          {items.map((item) => (
            <li key={item.id} className="flex items-start gap-2">
              <span className="mt-0.5 shrink-0 rounded bg-emerald-50 px-1.5 py-0.5 text-xs text-emerald-700">
                {MERGE_ITEM_OP_LABEL[item.op]}
              </span>
              <span className="min-w-0 break-words">
                {item.kind && <span className="mr-1 text-slate-500">［{MAIN_ITEM_KIND_LABEL[item.kind]}］</span>}
                {item.mainItemId ? (
                  <Link
                    href={`/projects/${projectId}/items/${item.mainItemId}`}
                    className="text-indigo-600 hover:text-indigo-700"
                  >
                    {item.title}
                  </Link>
                ) : (
                  <span>
                    {item.title}
                    <span className="ml-1 text-xs text-slate-500">{t("（決まったことから消されています）")}</span>
                  </span>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}

function MergeItemRow({
  item,
  projectId,
  targets,
  members,
  editable,
  compareWithCurrent = false,
  onEdit,
  onDelete,
  footer,
}: {
  item: MergeRequestItem;
  projectId: string;
  targets: MergeTarget[];
  members: MemberName[];
  editable: boolean;
  /**
   * 「変える」の行を、決まったことの今の値と比べて「前 → 後」で出すか（第8周 H3）。
   * 進めている反映のお願いだけ。見送った中身は、今の値と比べても当時の前の値ではないので今までどおり
   */
  compareWithCurrent?: boolean;
  onEdit: () => void;
  onDelete: () => void;
  /** 項目の下に出すもの（コメント） */
  footer?: ReactNode;
}) {
  const t = useWords();
  const target = item.target_main_item_id ? targets.find((t) => t.id === item.target_main_item_id) : undefined;
  const nameOf = (id: string | null) => (id ? (members.find((m) => m.user_id === id)?.display_name ?? "（不明）") : null);
  // 「変える」の行は、今の値と比べて変わる欄だけ「前 → 後」で出す（変わらない欄は出さない）
  const showDiff = compareWithCurrent && item.op === "update" && !!target;
  const diffLines = showDiff
    ? toBeforeAfterLines(updateDiffs(item, target), mergeValueFormatter((id) => nameOf(id) ?? "（不明）"))
    : [];
  const details = [
    !showDiff && item.kind && item.op !== "add" ? `種類：${MAIN_ITEM_KIND_LABEL[item.kind]}` : null,
    !showDiff && item.op !== "add" && item.title ? `タイトル：${item.title}` : null,
    !showDiff && nameOf(item.assignee_id) ? `担当：${nameOf(item.assignee_id)}` : null,
    !showDiff && item.due_date ? `期限：${formatDate(item.due_date)}` : null,
    !showDiff && nameOf(item.ball_holder_id) ? `番の人：${nameOf(item.ball_holder_id)}` : null,
    !showDiff && item.next_review_date ? `見直し：${formatDate(item.next_review_date)}` : null,
    item.source_message_ids.length > 0 ? t(`根拠の発言 ${item.source_message_ids.length} 件`) : null,
  ].filter((d): d is string => d !== null);

  return (
    <li className="rounded-lg border border-slate-200 bg-white px-4 py-3">
      <div className="flex items-start gap-2">
        <span className="mt-0.5 shrink-0 rounded bg-indigo-50 px-1.5 py-0.5 text-xs text-indigo-700">
          {MERGE_ITEM_OP_LABEL[item.op]}
        </span>
        <div className="min-w-0 flex-1 text-sm">
          {item.op === "add" ? (
            <p className="break-words font-medium">
              {item.kind && <span className="mr-1 text-slate-500">［{MAIN_ITEM_KIND_LABEL[item.kind]}］</span>}
              {item.title}
            </p>
          ) : target ? (
            <p className="break-words">
              <span className="text-slate-500">対象：</span>
              <Link href={`/projects/${projectId}/items/${target.id}`} className="text-indigo-600 hover:text-indigo-700">
                {target.title}
              </Link>
            </p>
          ) : (
            <p className="text-red-600">対象の項目が見つかりません（消された可能性があります）</p>
          )}
          {/* 「前 → 後」を出す行では、本文は変わるときだけ並びの中に出す */}
          {item.body && !showDiff && <p className="mt-1 whitespace-pre-wrap break-words text-slate-500">{item.body}</p>}
          {item.op === "close" && (
            <p className="mt-1 whitespace-pre-wrap break-words">
              <span className="text-slate-500">結論：</span>
              {item.conclusion ?? <span className="text-slate-500">なし</span>}
            </p>
          )}
          {showDiff &&
            (diffLines.length > 0 ? (
              <BeforeAfterList lines={diffLines} testId="merge-item-diff" className="mt-1" />
            ) : (
              <p className="mt-1 text-xs text-slate-500" data-testid="merge-item-diff">
                今と違う中身がありません
              </p>
            ))}
          {/* 12/5：狭い画面で「期／限」のように言葉の途中で折り返さないよう、補足は 1 つずつのかたまりにする */}
          {details.length > 0 && (
            <p className="mt-1 text-xs text-slate-500">
              {details.map((d) => (
                <span key={d} className="mr-3 inline-block max-w-full break-words">
                  {d}
                </span>
              ))}
            </p>
          )}
        </div>
        {editable && (
          <div className="flex shrink-0 gap-1">
            <button type="button" onClick={onEdit} className="rounded-md border border-slate-300 px-2 py-1 text-xs hover:bg-slate-50">
              直す
            </button>
            <button type="button" onClick={onDelete} className="rounded-md border border-slate-300 px-2 py-1 text-xs text-red-600 hover:bg-red-50">
              消す
            </button>
          </div>
        )}
      </div>
      {footer}
    </li>
  );
}
