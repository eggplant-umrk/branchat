"use client";

// 担当G：発言から「決まったことにする」確認の窓（反映のお願いを作って確かめて反映する、の近道）
// 必須は題名だけ。種類（既定は決定）と置き換える項目（既定は「置き換えない（新しく足す）」）を選んで、1 回押すと載る。
// 書き込みは RPC decide_from_message（管理する人だけ・同じプロジェクトかを DB が確かめる）。

import { useEffect, useId, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  MAIN_ITEM_KIND_LABEL,
  type DecideFromMessageResult,
  type MainItemKind,
  type Message,
} from "@/lib/types/database";
import { TITLE_MAX_LENGTH, draftFromMessage, toDecideError } from "./decideFromMessage";
import { useWords } from "@/lib/useWords";

const KINDS: MainItemKind[] = ["decision", "task", "pending"];

type OpenItem = { id: string; kind: MainItemKind; title: string };

type Props = {
  projectId: string;
  message: Message;
  onClose: () => void;
  /** 載ったとき（新しい項目の id） */
  onDecided: (messageId: string, itemId: string) => void;
};

const inputClass = "mt-1 block w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm text-slate-900";

export function DecideFromMessageDialog({ projectId, message, onClose, onDecided }: Props) {
  const initial = draftFromMessage(message.body);
  const [title, setTitle] = useState(initial.title);
  const [body, setBody] = useState(initial.body);
  const [kind, setKind] = useState<MainItemKind>("decision");
  // 空 = 置き換えない（新しく足す）。項目を選べば置き換える
  const [replaceId, setReplaceId] = useState("");
  const [openItems, setOpenItems] = useState<OpenItem[] | null>(null);
  const [itemsError, setItemsError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const t = useWords();
  const savingRef = useRef(false);
  const titleRef = useRef<HTMLInputElement>(null);
  const headingId = useId();

  useEffect(() => {
    titleRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // 置き換えられる項目（まだ終わっていない項目）を、窓を開いたときに読む
  useEffect(() => {
    let active = true;
    createClient()
      .from("main_items")
      .select("id, kind, title")
      .eq("project_id", projectId)
      .eq("status", "open")
      .order("created_at", { ascending: true })
      .then(({ data, error: loadError }) => {
        if (!active) return;
        if (loadError) setItemsError(toDecideError(loadError));
        else setOpenItems(data ?? []);
      });
    return () => {
      active = false;
    };
  }, [projectId]);

  const trimmedTitle = title.trim();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    // state の反映を待たずに二重に押されたのを止める
    if (savingRef.current) return;
    if (trimmedTitle === "") {
      setError("題名を入れてください。");
      titleRef.current?.focus();
      return;
    }
    if (Array.from(trimmedTitle).length > TITLE_MAX_LENGTH) {
      setError(`題名は ${TITLE_MAX_LENGTH} 文字までにしてください。`);
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setError(null);
    const { data, error: rpcError } = await createClient()
      .rpc("decide_from_message", {
        p_message_id: message.id,
        p_title: trimmedTitle,
        p_kind: kind,
        p_body: body,
        ...(replaceId ? { p_replace_item_id: replaceId } : {}),
      })
      .then(
        (res) => res,
        // 通信が切れたときも、ボタンを元に戻して日本語で知らせる
        () => ({ data: null, error: { message: "Failed to fetch" } }),
      );
    savingRef.current = false;
    setSaving(false);
    if (rpcError) {
      setError(toDecideError(rpcError));
      return;
    }
    const result = data as DecideFromMessageResult | null;
    if (result?.id) onDecided(message.id, result.id);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-4 sm:items-center"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        onSubmit={submit}
        data-testid="decide-dialog"
        className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-lg border border-slate-200 bg-white p-4 text-slate-900 shadow-lg"
      >
        <h2 id={headingId} className="text-base font-semibold">
          {t("決まったことにする")}
        </h2>
        <p className="mt-1 text-xs text-slate-500">{t("この発言を、決まったことの一覧に載せます。")}</p>

        <label className="mt-3 block text-sm">
          題名<span className="ml-1 text-xs text-red-600">必須</span>
          <input
            ref={titleRef}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={TITLE_MAX_LENGTH}
            className={inputClass}
            data-testid="decide-title"
          />
        </label>

        <label className="mt-3 block text-sm">
          中身
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={3}
            className={inputClass}
            data-testid="decide-body"
          />
        </label>

        <fieldset className="mt-3 text-sm">
          <legend>種類</legend>
          <div className="mt-1 flex flex-wrap gap-3">
            {KINDS.map((k) => (
              <label key={k} className="flex items-center gap-1">
                <input type="radio" name="kind" checked={kind === k} onChange={() => setKind(k)} />
                {MAIN_ITEM_KIND_LABEL[k]}
              </label>
            ))}
          </div>
        </fieldset>

        {/* 置き換えはたまにしか使わないので、最初は閉じておく（新しく足すときは開かなくてよい） */}
        <details className="mt-3 text-sm" data-testid="decide-replace-details">
          <summary className="cursor-pointer select-none text-slate-700 hover:text-slate-900">
            前に決めたことを直すとき
          </summary>
        <label className="mt-2 block text-sm">
          置き換える項目
          <span className="ml-1 text-xs text-slate-500">（選ぶと、前の項目は「置き換え済み」になります）</span>
          <select
            value={replaceId}
            onChange={(e) => setReplaceId(e.target.value)}
            disabled={openItems === null}
            className={inputClass}
            data-testid="decide-replace"
          >
            <option value="">置き換えない（新しく足す）</option>
            {(openItems ?? []).map((item) => (
              <option key={item.id} value={item.id}>
                {`［${MAIN_ITEM_KIND_LABEL[item.kind]}］${item.title}`}
              </option>
            ))}
          </select>
          {itemsError && (
            <span role="alert" className="mt-1 block text-red-600">
              {itemsError}
            </span>
          )}
        </label>
        </details>

        {error && (
          <p role="alert" className="mt-3 text-sm text-red-600">
            {t(error)}
          </p>
        )}

        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-900 hover:bg-slate-50"
          >
            やめる
          </button>
          <button
            type="submit"
            disabled={saving}
            data-testid="decide-submit"
            className="rounded-md bg-indigo-600 px-3 py-1.5 text-sm text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            {saving ? "載せています…" : t("決まったことにする")}
          </button>
        </div>
      </form>
    </div>
  );
}
