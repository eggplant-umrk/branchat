"use client";

import { useLayoutEffect, useRef, useState, useSyncExternalStore, type FormEvent, type KeyboardEvent } from "react";
import { notifyTour, useTourSample } from "@/components/tour/tourStore";

type Props = {
  onSend: (body: string) => Promise<void>;
  disabled?: boolean;
};

const MAX_LENGTH = 10000;
/** 入力欄を中身に合わせて高くするときの上限（px）。これより長い文は欄の中で動かして読む */
const MAX_INPUT_HEIGHT = 160;
/** 狭い画面の上限：文字が 16px になるので、幅 300 でも見本の発言（8 行）が切れない高さにする */
const MAX_INPUT_HEIGHT_NARROW = 208;

// 広い画面（キーボードのある PC）か。狭い画面（スマホ）では「Enter で送信、Shift+Enter で改行」を出さない
const WIDE_QUERY = "(min-width: 640px)";
function subscribeWide(onChange: () => void): () => void {
  const mq = window.matchMedia(WIDE_QUERY);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}
function useIsWide(): boolean {
  return useSyncExternalStore(
    subscribeWide,
    () => window.matchMedia(WIDE_QUERY).matches,
    () => false,
  );
}

// 送信欄：Enter で送信、Shift+Enter で改行。空は送らない。送信中は二重送信を防ぐ。
// 使い方の案内の「話す」の歩みのあいだは、まだ何も書いていなければ見本の発言を入れておく（押すのは「送信」だけ）
export function MessageComposer({ onSend, disabled = false }: Props) {
  const [typed, setTyped] = useState<string | null>(null);
  const sample = useTourSample("message");
  const text = typed ?? sample ?? "";
  const setText = (value: string | ((current: string) => string)) =>
    setTyped((current) => (typeof value === "function" ? value(current ?? "") : value));
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // state の反映を待たずに二重送信を止めるための印
  const sendingRef = useRef(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const wide = useIsWide();

  // 入力欄を中身に合わせて高くする（スマホで見本の発言の 3 行目が欄の中で切れて見えなかった。第8周）
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    const border = el.offsetHeight - el.clientHeight;
    el.style.height = `${Math.min(el.scrollHeight + border, wide ? MAX_INPUT_HEIGHT : MAX_INPUT_HEIGHT_NARROW)}px`;
  }, [text, wide]);

  const canSend = !disabled && !sending && text.trim().length > 0;

  const submit = async () => {
    const body = text.trim();
    if (!body || disabled || sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);
    setError(null);
    // 送信を待たずに入力欄を空ける（発言は一覧に先に出る）。失敗したら書いた文を戻す
    setText("");
    try {
      await onSend(body);
      notifyTour("message-sent");
    } catch (e) {
      setText((current) => (current.trim() === "" ? body : current));
      setError(
        `${e instanceof Error ? e.message : "送信できませんでした。"}（書いた文は入力欄に戻しました）`,
      );
    } finally {
      sendingRef.current = false;
      setSending(false);
      inputRef.current?.focus();
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submit();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== "Enter" || e.shiftKey) return;
    // 日本語入力の変換確定の Enter では送らない
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    void submit();
  };

  return (
    <form onSubmit={handleSubmit} data-tour="composer" className="shrink-0 border-t border-slate-200 bg-white px-4 py-3">
      <div className="mx-auto max-w-3xl">
        {error && (
          <p role="alert" className="mb-2 text-sm text-red-600">
            {error}
          </p>
        )}
        <div className="flex items-end gap-2">
          <textarea
            ref={inputRef}
            data-testid="message-input"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={handleKeyDown}
            rows={2}
            maxLength={MAX_LENGTH}
            disabled={disabled}
            aria-label="メッセージ"
            placeholder={wide ? "メッセージを入力（Enter で送信、Shift+Enter で改行）" : "メッセージを入力"}
            className="min-h-[2.75rem] min-w-0 flex-1 resize-y rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500 disabled:bg-slate-100"
          />
          <button
            type="submit"
            data-testid="message-send"
            disabled={!canSend}
            className="shrink-0 rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {sending ? "送信中…" : "送信"}
          </button>
        </div>
      </div>
    </form>
  );
}
