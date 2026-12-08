"use client";

// AI の入口を 1 つにまとめたもの（第5周の減らす C）：「決まったことの下書きを作る」
// 押すと、AI が話し合いから項目を作り、反映のお願いの下書き（merge_requests.status = draft）に入れる。
// - 議事録から来た話し合い：/api/ai/meeting-candidates（議事録から候補を出す）
// - それ以外：/api/ai/merge-draft（会話から下書きを作る）
// 下書きへの入れ方はどちらも RPC add_candidates_to_draft（下書きを用意・重なりを除く・所属を確かめるを 1 度に）。
// AI は下書きまで。入ったら下書きの画面へ移り、人が確かめて出す。
// 下書き（status = draft）がすでにあるときは「下書きを作り直す」：前に AI が入れたままの項目を、新しい下書きで置き換える
// （RPC redo_ai_draft、migration 0027。人が手で直した・足した項目は残す）。
// 確かめ待ち（open）があるときは AI を呼ばず、反映のお願いの画面へ案内する（使い方の案内もそれを見る：data-open-request）。

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AI_ENDPOINTS,
  type AiErrorResponse,
  type DraftItem,
  type MeetingCandidatesResponse,
  type MergeDraftResponse,
} from "@/lib/ai/contracts";
import { describeAiTruncation } from "@/lib/meeting";
import { notifyTour, readTourScene, readTourState } from "@/components/tour/tourStore";
import { isDraftStep } from "@/components/tour/tourSteps";
import {
  forgetSampleDraft,
  rememberSampleDraft,
  sampleDraftItems,
  sampleReasonOf,
} from "@/components/tour/sampleDraft";
import type { Branch } from "@/lib/types/database";
import {
  BRANCH_CLOSED_MESSAGE,
  OPEN_REQUEST_MESSAGE,
  addCandidatesToDraft,
  readDraftTarget,
} from "@/components/meeting/addCandidatesToDraft";
import type { DraftTarget } from "@/components/meeting/meetingToDraft";
import { formatAiLabel, readAiUsedLabel, rememberAiUsed } from "./aiLabel";
import { useWords } from "@/lib/useWords";

type Props = {
  projectId: string;
  branchId: string;
  origin: Branch["origin"];
};

type Notice = { kind: "error" | "info"; message: string; showLink: boolean } | null;

/** そのまま画面に出してよい（日本語にした）エラー */
class ShownError extends Error {}

/** AI の API が失敗した（status が null はサーバーにつながらなかった）。案内の中では見本の下書きに切り替える */
class AiCallError extends ShownError {
  constructor(
    message: string,
    readonly status: number | null,
  ) {
    super(message);
  }
}

/** AI の API のエラーを日本語にする */
async function readAiError(res: Response): Promise<string> {
  const body = (await res.json().catch(() => null)) as AiErrorResponse | null;
  if (res.status === 401) return "ログインし直してください。";
  if (res.status === 404) return "話し合いが見つからないか、権限がありません。";
  if (res.status === 501) return "決まったことの下書きは、まだ使えません（準備中です）。";
  if (res.status === 429) return body?.error ?? "今日の AI の利用回数の上限に達しました。";
  if (res.status === 503) return body?.error ?? "いまは AI を使えません。";
  return body?.error ?? `決まったことの下書きを作れませんでした（${res.status}）。`;
}

/** 話し合いの種類に合わせて AI を呼び、下書きに入れる項目と、渡しきれなかったときの説明を返す */
async function fetchDraftItems(
  branchId: string,
  fromMeeting: boolean,
): Promise<{ items: DraftItem[]; truncatedNote: string | null; provider: string; model: string }> {
  let res: Response;
  try {
    res = await fetch(fromMeeting ? AI_ENDPOINTS.meetingCandidates : AI_ENDPOINTS.mergeDraft, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ branchId }),
    });
  } catch {
    throw new AiCallError("サーバーにつながりません。", null);
  }
  if (!res.ok) throw new AiCallError(await readAiError(res), res.status);
  const body = (await res.json()) as MeetingCandidatesResponse | MergeDraftResponse;
  const raw = fromMeeting
    ? (body as MeetingCandidatesResponse).candidates
    : (body as MergeDraftResponse).items;
  const truncatedNote =
    body.truncated && typeof body.passedChars === "number"
      ? describeAiTruncation(body.passedChars, fromMeeting ? "head" : "latest")
      : null;
  return {
    items: Array.isArray(raw) ? raw : [],
    truncatedNote,
    provider: typeof body.provider === "string" ? body.provider : "",
    model: typeof body.model === "string" ? body.model : "",
  };
}

/** 下書きに入れられなかったときの説明を、画面の言葉（用語集）にする */
function toDraftMessage(message: string): string {
  if (message === OPEN_REQUEST_MESSAGE) {
    return "確かめ待ちの反映のお願いがあります。確かめが終わるまで、下書きには入れられません。";
  }
  if (message === BRANCH_CLOSED_MESSAGE) return "この話し合いは終わっているため、下書きには入れられません。";
  return message;
}

/** 確かめ待ちの反映のお願いがあるときの一言 */
const OPEN_NOTE = "確かめ待ちの反映のお願いがあります。確かめが終わるまで、下書きは作れません。";

export function DraftFromTalkButton({ projectId, branchId, origin }: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const t = useWords();
  // この話し合いで最後に使った AI（さりげなく小さく出す）。前に作ったことがあれば、そのときのもの
  const [aiLabel, setAiLabel] = useState<string | null>(null);
  useEffect(() => {
    // ブラウザに覚えたものを読むので、描画のあとで（サーバーの描画とずれないように）
    const timer = window.setTimeout(() => setAiLabel(readAiUsedLabel(branchId)), 0);
    return () => window.clearTimeout(timer);
  }, [branchId]);
  // この話し合いの進行中の反映のお願い（下書きがあれば「作り直す」、確かめ待ちなら AI を呼ばない）。読めるまでは null
  const [target, setTarget] = useState<DraftTarget["kind"] | null>(null);
  useEffect(() => {
    let cancelled = false;
    void readDraftTarget(branchId).then((res) => {
      if (!cancelled && "target" in res) setTarget(res.target.kind);
    });
    return () => {
      cancelled = true;
    };
  }, [branchId]);
  const draftHref = `/projects/${projectId}/branches/${branchId}/merge`;
  const redo = target === "draft";

  /** 案内の 3 歩目で AI が使えなかったとき、見本の下書きを入れて下書きの画面へ進む。入れられたら true */
  async function trySampleInTour(error: AiCallError, redoKind: DraftTarget["kind"] | null): Promise<boolean> {
    if (!isDraftStep(readTourState())) return false;
    const reason = sampleReasonOf(error.status, error.message);
    if (!reason) return false;
    const result = await addCandidatesToDraft(projectId, branchId, sampleDraftItems(readTourScene()), {
      replaceAi: redoKind === "draft",
    });
    if (!result.ok || result.mergeRequestId === null) return false;
    rememberSampleDraft(branchId, reason);
    setTarget("draft");
    notifyTour("draft-created");
    router.push(draftHref);
    return true;
  }

  async function handleClick() {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    // 押した時点の下書きの状態（見本に切り替えるとき、作り直しかどうかに使う）
    let redoKind: DraftTarget["kind"] | null = target;
    try {
      // 押した時点の状態で決める（ほかの人が下書きを作った・出したかもしれない）
      const current = await readDraftTarget(branchId);
      const kind = "target" in current ? current.target.kind : target;
      redoKind = kind;
      if (kind) setTarget(kind);
      // 確かめ待ちなら AI を呼ばない（下の一言とリンクで反映のお願いの画面へ案内する）
      if (kind === "open") return;
      const { items, truncatedNote, provider, model } = await fetchDraftItems(branchId, origin === "meeting");
      rememberAiUsed(branchId, provider, model);
      forgetSampleDraft(branchId);
      setAiLabel(formatAiLabel(provider, model));
      if (items.length === 0) {
        setNotice({
          kind: "info",
          message: ["話し合いから、下書きに入れる項目は見つかりませんでした。", truncatedNote].filter(Boolean).join(""),
          showLink: false,
        });
        return;
      }
      const result = await addCandidatesToDraft(projectId, branchId, items, { replaceAi: kind === "draft" });
      if (!result.ok) {
        if (result.message === OPEN_REQUEST_MESSAGE) setTarget("open");
        setNotice({
          kind: "error",
          message: toDraftMessage(result.message),
          showLink: result.message === OPEN_REQUEST_MESSAGE,
        });
        return;
      }
      // 使い方の案内：下書きが入ったら次の歩み（反映のお願いの画面で確かめる）へ
      if (result.mergeRequestId !== null) {
        setTarget("draft");
        notifyTour("draft-created");
      }
      // 入ったら下書きの画面で確かめてもらう。渡しきれなかったときは、それを先に読めるようにここに残る
      if (result.added > 0 && !truncatedNote) {
        router.push(draftHref);
        return;
      }
      const notes = [
        result.added > 0
          ? `決まったことの下書きに ${result.added} 件入れました。中身を確かめてください。`
          : result.replaced > 0
            ? "下書きを作り直しました。手で直した・足した項目と同じ内容だったので、新しく入れた項目はありません。"
            : "新しく下書きに入れる項目はありませんでした（すでに入っている項目と同じ内容でした）。",
        truncatedNote,
      ].filter(Boolean);
      setNotice({ kind: "info", message: notes.join(""), showLink: result.mergeRequestId !== null });
    } catch (e: unknown) {
      // 使い方の案内の 3 歩目だけ：AI が使えなければ、見本の下書きを入れて先へ進める（案内の外では今までどおり知らせるだけ）
      if (e instanceof AiCallError && (await trySampleInTour(e, redoKind))) return;
      setNotice({
        kind: "error",
        message: e instanceof ShownError ? e.message : "サーバーにつながりません。",
        showLink: false,
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="min-w-0 shrink-0 border-b border-slate-200 bg-slate-50 px-4 py-2"
      data-open-request={target === "open" ? "true" : undefined}
      data-draft-ready={redo ? "true" : undefined}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
        <button
          type="button"
          onClick={handleClick}
          disabled={busy || target === "open"}
          data-tour="draft-button"
          className="shrink-0 rounded-md bg-indigo-600 px-3 py-1.5 text-sm text-white hover:bg-indigo-700 disabled:opacity-50"
        >
          {t(busy ? "下書きを作っています…" : redo ? "下書きを作り直す" : "決まったことの下書きを作る")}
        </button>
        {/* 狭い画面では 1 行を使って折り返す（右端が切れないように） */}
        <span
          className="min-w-0 flex-1 basis-full whitespace-normal break-words text-xs text-slate-500 sm:basis-auto"
          data-testid="draft-note"
        >
          {target === "open" ? (
            <>
              {t(OPEN_NOTE)}
              <Link href={draftHref} className="ml-1 text-indigo-600 hover:text-indigo-700">
                {t("反映のお願いを開く")}
              </Link>
            </>
          ) : redo ? (
            <>
              <Link href={draftHref} className="mr-1 font-medium text-indigo-600 hover:text-indigo-700">
                {t("下書きを開く")}
              </Link>
              {t("作り直すと、前に AI が入れた項目を新しい下書きで置き換えます（手で直した・足した項目は残ります）。確かめてから出すのは人です。")}
            </>
          ) : (
            t("AI が話し合いから下書きを作ります。確かめてから出すのは人です。")
          )}
        </span>
        {aiLabel && (
          <span className="text-[11px] text-slate-400" data-testid="ai-label">
            {aiLabel}
          </span>
        )}
      </div>
      {notice && (
        <p
          role={notice.kind === "error" ? "alert" : "status"}
          data-tour="draft-notice"
          className={`mt-2 text-sm ${notice.kind === "error" ? "text-red-600" : "text-slate-700"}`}
        >
          {t(notice.message)}
          {notice.showLink && (
            <Link href={draftHref} className="ml-2 text-indigo-600 hover:text-indigo-700">
              {t("下書きを開く")}
            </Link>
          )}
        </p>
      )}
    </div>
  );
}
