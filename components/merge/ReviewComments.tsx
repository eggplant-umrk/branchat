"use client";

// 反映のお願いの項目ごとのコメント（第7周 PB）
// 話し合いの発言（messages）とは別のもの。読み書きできるのはメンバーだけ（RLS。migration 0029）。
// 書けるのは進めている（下書き・確かめ待ちの）反映のお願いのあいだだけ。直す・消すは今は無い。

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { REVIEW_COMMENT_MAX_LENGTH, type MergeRequestItemComment } from "@/lib/types/database";
import { useWords } from "@/lib/useWords";
import { formatDateTime, toMergeError, type MemberName } from "./shared";

/** 項目の id → コメント（古い順） */
export type CommentsByItem = Record<string, MergeRequestItemComment[]>;

/** 反映のお願いの項目のコメントをまとめて読む。itemIds が変わる・reload() で読み直す */
export function useItemComments(itemIds: string[]) {
  const key = [...itemIds].sort().join(",");
  const [comments, setComments] = useState<CommentsByItem>({});
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    const ids = key ? key.split(",") : [];
    if (ids.length === 0) {
      const timer = window.setTimeout(() => {
        if (active) setComments({});
      }, 0);
      return () => {
        active = false;
        window.clearTimeout(timer);
      };
    }
    createClient()
      .from("merge_request_item_comments")
      .select("*")
      .in("merge_request_item_id", ids)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .then(({ data, error: e }) => {
        if (!active) return;
        if (e) {
          setError(toMergeError(e));
          return;
        }
        setError(null);
        const next: CommentsByItem = {};
        for (const row of data ?? []) (next[row.merge_request_item_id] ??= []).push(row);
        setComments(next);
      });
    return () => {
      active = false;
    };
  }, [key, version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { comments, error, reload };
}

export function ReviewComments({
  itemId,
  comments,
  members,
  canWrite,
  onAdded,
}: {
  itemId: string;
  comments: MergeRequestItemComment[];
  members: MemberName[];
  canWrite: boolean;
  onAdded: () => void;
}) {
  const t = useWords();
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const nameOf = (id: string | null) =>
    id === null ? "（退会したユーザー）" : (members.find((m) => m.user_id === id)?.display_name ?? "（退出したメンバー）");

  async function submit() {
    const text = body.trim();
    if (!text || busy) return;
    setBusy(true);
    setError(null);
    const { error: e } = await createClient()
      .from("merge_request_item_comments")
      .insert({ merge_request_item_id: itemId, body: text });
    setBusy(false);
    if (e) {
      setError(
        e.code === "42501"
          ? "コメントを付けられませんでした。反映ずみ・見送りになったか、権限がありません。画面を読み直してください。"
          : toMergeError(e),
      );
      return;
    }
    setBody("");
    setOpen(false);
    onAdded();
  }

  if (comments.length === 0 && !canWrite) return null;

  return (
    <div className="mt-2 border-t border-slate-100 pt-2" data-testid="review-comments">
      {comments.length > 0 && (
        <ul className="space-y-1.5" aria-label="コメント">
          {comments.map((c) => (
            <li key={c.id} data-testid="review-comment" className="rounded-md bg-slate-50 px-2.5 py-1.5 text-sm">
              <p className="text-xs text-slate-500">
                <span className="font-medium text-slate-700">{nameOf(c.user_id)}</span>
                <span className="ml-2">{formatDateTime(c.created_at)}</span>
              </p>
              <p className="mt-0.5 whitespace-pre-wrap break-words text-slate-900">{c.body}</p>
            </li>
          ))}
        </ul>
      )}
      {canWrite &&
        (open ? (
          <div className="mt-2">
            <label className="block text-xs text-slate-500">
              この項目へのコメント
              <textarea
                value={body}
                onChange={(e) => setBody(e.target.value)}
                maxLength={REVIEW_COMMENT_MAX_LENGTH}
                rows={2}
                className="mt-1 block w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm text-slate-900 placeholder:text-slate-500"
                placeholder={t("気になる所・確かめたい所を書きます（話し合いの発言とは別に、この項目に残ります）")}
              />
            </label>
            {error && (
              <p role="alert" className="mt-1 text-xs text-red-600">
                {t(error)}
              </p>
            )}
            <div className="mt-1 flex gap-2">
              <button
                type="button"
                onClick={submit}
                disabled={busy || body.trim() === ""}
                className="rounded-md bg-indigo-600 px-2.5 py-1 text-xs text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {busy ? "送っています…" : "コメントする"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  setError(null);
                }}
                className="rounded-md border border-slate-300 px-2.5 py-1 text-xs text-slate-900 hover:bg-slate-50"
              >
                やめる
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="-ml-1 inline-flex min-h-10 items-center rounded-md px-1 text-xs text-indigo-600 hover:text-indigo-700 sm:ml-0 sm:mt-1 sm:min-h-0 sm:px-0"
          >
            コメントを書く{comments.length > 0 ? "" : "（まだありません）"}
          </button>
        ))}
    </div>
  );
}
