"use client";

// 担当C：取り込んだ議事録から、AI で論点と候補（決定・やること・保留）を出して見せる
// API は担当Dが作る（形は lib/ai/contracts.ts）。ここでは fetch で呼ぶだけ。

import { useState } from "react";
import {
  AI_ENDPOINTS,
  type AiErrorResponse,
  type DraftItem,
  type MeetingCandidatesRequest,
  type MeetingCandidatesResponse,
} from "@/lib/ai/contracts";
import { describeAiTruncation } from "@/lib/meeting";
import { formatAiLabel } from "@/components/branch/aiLabel";
import { MAIN_ITEM_KIND_LABEL, type MainItem, type MainItemKind } from "@/lib/types/database";

type Props = {
  branchId: string;
  mainItems: Pick<MainItem, "id" | "kind" | "title">[];
  /**
   * 担当J：渡したときだけ、候補にチェックを付けて「マージ依頼の下書きに入れる」を出す。
   * AI は呼ばない（出した候補をそのまま渡す）
   */
  onAddToDraft?: (items: DraftItem[]) => Promise<void>;
  /** 入れられないときの理由（マージ済み・クローズのときなど）。あればボタンを押せなくする */
  addBlockedMessage?: string | null;
  /** 入れる前の注意（レビュー待ちのマージ依頼があるときなど）。出すだけで、ボタンは止めない（押したときに確かめ直す） */
  addNoticeMessage?: string | null;
};

type AiState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; result: MeetingCandidatesResponse };

const KIND_ORDER: MainItemKind[] = ["decision", "task", "pending"];

const OP_LABEL: Record<DraftItem["op"], string> = {
  add: "足す",
  update: "変える",
  close: "終える",
};

/** status ごとの日本語のメッセージ */
function messageForStatus(status: number, body: AiErrorResponse | null): string {
  switch (status) {
    case 501:
      return "AI の論点出しはまだ準備中で使えません。";
    case 503:
      // サーバーが理由（キーが無い・一時的に使えない など）を返すので、それを出す
      return body?.error ?? "いまは AI を使えません（AI の設定が済んでいないか、AI につながりません）。";
    case 401:
      return "ログインし直してください。";
    case 429:
      return body?.error ?? "今日の AI の利用回数の上限に達しました。明日もう一度試してください。";
    case 404:
      return "見つからないか、権限がありません。";
    case 400:
      return body?.error ? `入力に問題があります：${body.error}` : "入力に問題があります。";
    default:
      return body?.error
        ? `AI で候補を出せませんでした：${body.error}`
        : `AI で候補を出せませんでした（コード ${status}）。`;
  }
}

function isResponse(value: unknown): value is MeetingCandidatesResponse {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Partial<MeetingCandidatesResponse>;
  return Array.isArray(v.topics) && Array.isArray(v.candidates);
}

export function MeetingCandidates({ branchId, mainItems, onAddToDraft, addBlockedMessage, addNoticeMessage }: Props) {
  const [state, setState] = useState<AiState>({ status: "idle" });
  // 選んだ候補（state.result.candidates の添字）
  const [selected, setSelected] = useState<Set<number>>(() => new Set());
  const [adding, setAdding] = useState(false);
  const titleById = new Map(mainItems.map((item) => [item.id, item.title]));
  const selectable = onAddToDraft !== undefined;

  function toggle(index: number) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  }

  async function handleAdd() {
    if (!onAddToDraft || state.status !== "ready" || selected.size === 0) return;
    const items = state.result.candidates.filter((_, i) => selected.has(i));
    setAdding(true);
    try {
      await onAddToDraft(items);
    } finally {
      setAdding(false);
    }
  }

  async function handleRun() {
    setSelected(new Set());
    setState({ status: "loading" });
    try {
      const request: MeetingCandidatesRequest = { branchId };
      const res = await fetch(AI_ENDPOINTS.meetingCandidates, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(request),
      });
      const body: unknown = await res.json().catch(() => null);
      if (!res.ok) {
        const errorBody =
          typeof body === "object" && body !== null && typeof (body as AiErrorResponse).error === "string"
            ? (body as AiErrorResponse)
            : null;
        setState({ status: "error", message: messageForStatus(res.status, errorBody) });
        return;
      }
      if (!isResponse(body)) {
        setState({ status: "error", message: "AI の応答の形が想定と違います。" });
        return;
      }
      setState({ status: "ready", result: body });
    } catch {
      setState({ status: "error", message: "サーバーにつながりません。" });
    }
  }

  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4 lg:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-slate-900">論点と候補</h2>
        <button
          type="button"
          onClick={handleRun}
          disabled={state.status === "loading"}
          className="rounded-md bg-indigo-600 px-4 py-2 text-sm text-white hover:bg-indigo-700 disabled:opacity-50"
        >
          {state.status === "loading"
            ? "AI が考え中…"
            : state.status === "ready"
              ? "もう一度 AI で出す"
              : "AI で論点と候補を出す"}
        </button>
      </div>
      <p className="mt-1 text-sm text-slate-500">
        候補は下書きです。決まったことに入れるには、話し合いから反映のお願いを出してください。
      </p>

      {state.status === "error" && (
        <p role="alert" className="mt-3 text-sm text-red-600">
          {state.message}
        </p>
      )}

      {state.status === "ready" && state.result.truncated && typeof state.result.passedChars === "number" && (
        <p role="status" className="mt-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          {describeAiTruncation(state.result.passedChars, "head")}
        </p>
      )}

      {state.status === "ready" && (
        <div className="mt-4 space-y-5">
          <div>
            <h3 className="text-sm font-medium text-slate-900">論点</h3>
            {state.result.topics.length === 0 ? (
              <p className="mt-1 text-sm text-slate-500">論点は見つかりませんでした。</p>
            ) : (
              <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-slate-900">
                {state.result.topics.map((topic, i) => (
                  <li key={i}>{topic}</li>
                ))}
              </ul>
            )}
          </div>

          {KIND_ORDER.map((kind) => {
            const items = indexed(state.result.candidates).filter(({ item }) => candidateKind(item, mainItems) === kind);
            return (
              <div key={kind}>
                <h3 className="text-sm font-medium text-slate-900">
                  {MAIN_ITEM_KIND_LABEL[kind]}の候補
                  <span className="ml-1 text-xs font-normal text-slate-500">（{items.length} 件）</span>
                </h3>
                {items.length === 0 ? (
                  <p className="mt-1 text-sm text-slate-500">ありません。</p>
                ) : (
                  <ul className="mt-1 space-y-2">
                    {items.map(({ item, index }) => (
                      <CandidateRow
                        key={index}
                        item={item}
                        titleById={titleById}
                        checked={selectable ? selected.has(index) : undefined}
                        onToggle={() => toggle(index)}
                      />
                    ))}
                  </ul>
                )}
              </div>
            );
          })}

          {(() => {
            const others = indexed(state.result.candidates).filter(
              ({ item }) => candidateKind(item, mainItems) === null,
            );
            if (others.length === 0) return null;
            return (
              <div>
                <h3 className="text-sm font-medium text-slate-900">そのほかの候補</h3>
                <ul className="mt-1 space-y-2">
                  {others.map(({ item, index }) => (
                    <CandidateRow
                      key={index}
                      item={item}
                      titleById={titleById}
                      checked={selectable ? selected.has(index) : undefined}
                      onToggle={() => toggle(index)}
                    />
                  ))}
                </ul>
              </div>
            );
          })()}

          {/* 入れるボタンの帯は下に固定する（候補が多くても、帯の中をスクロールせずにボタンが見えるように） */}
          {selectable && state.result.candidates.length > 0 && (
            <div data-bottom-bar className="sticky bottom-0 z-10 -mx-4 space-y-2 border-t border-slate-200 bg-white px-4 pb-3 pt-4 shadow-[0_-4px_8px_-6px_rgba(15,23,42,0.15)] lg:-mx-6 lg:px-6">
              {(addBlockedMessage || addNoticeMessage) && (
                <p role="status" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                  {addBlockedMessage || addNoticeMessage}
                </p>
              )}
              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setSelected(
                      selected.size === state.result.candidates.length
                        ? new Set()
                        : new Set(state.result.candidates.map((_, i) => i)),
                    )
                  }
                  disabled={adding}
                  className="rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 hover:bg-slate-50 disabled:opacity-50"
                >
                  {selected.size === state.result.candidates.length ? "選ぶのをやめる" : "すべて選ぶ"}
                </button>
                <button
                  type="button"
                  onClick={handleAdd}
                  disabled={adding || selected.size === 0 || !!addBlockedMessage}
                  className="rounded-md bg-indigo-600 px-4 py-2 text-sm text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {adding ? "入れています…" : `反映のお願いの下書きに入れる（${selected.size} 件）`}
                </button>
              </div>
              <p className="text-xs text-slate-500">
                入れるときに AI は使いません。すでに入っている項目と同じ内容のものは、二重に入れません。
              </p>
            </div>
          )}

          <p className="text-xs text-slate-500">
            {formatAiLabel(state.result.provider, state.result.model)}
          </p>
        </div>
      )}
    </section>
  );
}

/** 候補の種類。add は kind、update / close は対象の項目の種類 */
function candidateKind(
  item: DraftItem,
  mainItems: Pick<MainItem, "id" | "kind">[],
): MainItemKind | null {
  if (item.kind) return item.kind;
  const target = mainItems.find((m) => m.id === item.target_main_item_id);
  return target?.kind ?? null;
}

/** 候補に、元の並びでの添字を付ける（種類ごとに分けて出しても、どれを選んだか分かるように） */
function indexed(candidates: DraftItem[]): { item: DraftItem; index: number }[] {
  return candidates.map((item, index) => ({ item, index }));
}

function CandidateRow({
  item,
  titleById,
  checked,
  onToggle,
}: {
  item: DraftItem;
  titleById: Map<string, string>;
  /** undefined のときはチェックを出さない */
  checked?: boolean;
  onToggle?: () => void;
}) {
  const targetTitle = item.target_main_item_id ? titleById.get(item.target_main_item_id) : undefined;
  const label = item.title || targetTitle || "（タイトルなし）";
  return (
    <li className="rounded-md border border-slate-200 p-3">
      <div className="flex items-start gap-2">
        {checked !== undefined && (
          <input
            type="checkbox"
            checked={checked}
            onChange={onToggle}
            aria-label={`「${label}」を選ぶ`}
            className="mt-1 shrink-0"
          />
        )}
        <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-700">
          {OP_LABEL[item.op] ?? item.op}
        </span>
        <div className="min-w-0">
          <p className="text-sm font-medium text-slate-900">
            {label}
          </p>
          {item.op !== "add" && (
            <p className="text-xs text-slate-500">
              対象：{targetTitle ?? "（見つからない項目）"}
            </p>
          )}
          {item.body && <p className="mt-1 whitespace-pre-wrap text-sm text-slate-700">{item.body}</p>}
        </div>
      </div>
    </li>
  );
}
