"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Message } from "@/lib/types/database";
import { speakerFromBody } from "./speakerTag";
import { PENDING_ID_PREFIX } from "./useBranchMessages";

type Props = {
  messages: Message[];
  names: Record<string, string>;
  myUserId: string | null;
  /** AI セッションのトークンの名前（agent_token_id → 名前）。無ければ「AI セッション」とだけ出す */
  agentNames?: Record<string, string>;
  /** 発言ごとに、吹き出しの下に出すもの（担当G：「決まったことにする」など） */
  renderActions?: (message: Message) => ReactNode;
  /**
   * デモのプロジェクトのとき true（担当U）。見本の発言は本文の先頭に「【営業 田中】」の札があるので、
   * 話し手の欄に札の名前を出し、本文から札を外して表示する（DB は変えない）
   */
  speakerTags?: boolean;
};

// 一番下から何 px 以内なら「一番下にいる」とみなすか
const BOTTOM_THRESHOLD = 80;

const timeFormat = new Intl.DateTimeFormat("ja-JP", { hour: "2-digit", minute: "2-digit" });
const dateTimeFormat = new Intl.DateTimeFormat("ja-JP", {
  month: "numeric",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
  return sameDay ? timeFormat.format(d) : dateTimeFormat.format(d);
}

// メッセージ一覧（古い順）。新着で一番下へ自動スクロールする。
// 上にスクロールして読んでいる間は動かさず、「新着あり」ボタンを出す。
export function MessageList({ messages, names, myUserId, agentNames = {}, renderActions, speakerTags = false }: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const atBottomRef = useRef(true);
  const lastIdRef = useRef<string | null>(null);
  const [atBottom, setAtBottom] = useState(true);
  // 一番下で最後に見たメッセージの id
  const [seenLastId, setSeenLastId] = useState<string | null>(null);

  const last = messages.length > 0 ? messages[messages.length - 1] : null;

  // 変わった記録から「#message-<id>」で来たときは、その発言まで動かして目立たせる（読み込みのあと 1 回だけ）
  const [targetId, setTargetId] = useState<string | null>(null);
  const jumpedRef = useRef(false);
  useEffect(() => {
    if (jumpedRef.current || messages.length === 0) return;
    const hash = window.location.hash;
    if (!hash.startsWith("#message-")) return;
    const id = decodeURIComponent(hash.slice("#message-".length));
    const el = document.getElementById(`message-${id}`);
    if (!el) return;
    jumpedRef.current = true;
    atBottomRef.current = false;
    el.scrollIntoView({ block: "center" });
    // 描画のあとで印を付ける（effect の中で同期して state を変えない）
    const timer = window.setTimeout(() => setTargetId(id), 0);
    return () => window.clearTimeout(timer);
  }, [messages]);

  useEffect(() => {
    const el = scrollRef.current;
    const newLast = messages.length > 0 ? messages[messages.length - 1] : null;
    const newLastId = newLast?.id ?? null;
    if (newLastId === lastIdRef.current) return;
    lastIdRef.current = newLastId;
    if (!el || !newLast) return;
    // 一番下を見ているとき、または自分の発言のときだけ下へ動かす（AI セッションの発言は自分の発言に数えない）
    if (atBottomRef.current || (newLast.user_id === myUserId && !newLast.agent_token_id)) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, myUserId]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const bottom = el.scrollHeight - el.scrollTop - el.clientHeight <= BOTTOM_THRESHOLD;
    atBottomRef.current = bottom;
    setAtBottom(bottom);
    if (bottom) setSeenLastId(lastIdRef.current);
  };

  const scrollToBottom = () => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  };

  const hasNew = !atBottom && last !== null && last.id !== seenLastId;

  return (
    <div className="relative min-h-0 flex-1">
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="h-full overflow-y-auto px-4 py-4"
        data-testid="message-list"
        aria-live="polite"
      >
        {messages.length === 0 ? (
          <p className="mt-8 text-center text-sm text-slate-500">まだ発言はありません。最初の発言をどうぞ。</p>
        ) : (
          <ul className="mx-auto flex max-w-3xl flex-col gap-3">
            {messages.map((m) => {
              // AI セッションから書かれた発言は、発行した人（user_id）の名前でも「自分の発言」にはしない
              const fromAgent = Boolean(m.agent_token_id);
              // デモの見本の発言：札の名前の人が話したものとして、ほかの人の発言の形で出す
              const tagged = speakerTags && !fromAgent ? speakerFromBody(m.body) : null;
              const mine = myUserId !== null && m.user_id === myUserId && !fromAgent && !tagged;
              // 送信を待っている発言（一覧に先に出したもの）
              const pending = m.id.startsWith(PENDING_ID_PREFIX);
              // 発言者が null なのは、その人のアカウントが消されたとき（退会したユーザー）
              const person =
                m.user_id === null
                  ? "（退会したユーザー）"
                  : names[m.user_id] || (mine || m.user_id === myUserId ? "自分" : "（名前を読み込み中）");
              const name = tagged
                ? tagged.speaker
                : fromAgent
                ? `AI セッション（${(m.agent_token_id && agentNames[m.agent_token_id]) || "名前を読み込み中"}）から・${person} が発行`
                : person;
              return (
                <li
                  key={m.id}
                  id={`message-${m.id}`}
                  data-testid="message-item"
                  data-mine={mine ? "true" : "false"}
                  data-agent={fromAgent ? "true" : "false"}
                  data-pending={pending ? "true" : undefined}
                  className={`flex flex-col ${mine ? "items-end" : "items-start"}`}
                >
                  <div className={`mb-1 flex items-baseline gap-2 text-xs ${mine ? "flex-row-reverse" : ""}`}>
                    <span className="font-medium text-slate-700">{mine ? `${name}（自分）` : name}</span>
                    {pending ? (
                      <span className="text-slate-500">送信中…</span>
                    ) : (
                      <time dateTime={m.created_at} className="text-slate-500">
                        {formatTime(m.created_at)}
                      </time>
                    )}
                  </div>
                  <div
                    className={`max-w-[80%] whitespace-pre-wrap break-words rounded-lg px-3 py-2 text-base leading-relaxed ${
                      targetId === m.id ? "ring-2 ring-amber-400 " : ""
                    }${pending ? "opacity-70 " : ""}${
                      mine
                        ? "bg-indigo-600 text-white"
                        : fromAgent
                          ? "border border-dashed border-indigo-300 bg-indigo-50 text-slate-900"
                          : "border border-slate-200 bg-white text-slate-900"
                    }`}
                  >
                    {tagged ? tagged.text : m.body}
                  </div>
                  {!pending && renderActions?.(m)}
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {hasNew && (
        <button
          type="button"
          onClick={scrollToBottom}
          data-testid="new-messages"
          className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-indigo-600 px-4 py-1.5 text-sm text-white shadow hover:bg-indigo-700"
        >
          新着あり ↓
        </button>
      )}
    </div>
  );
}
