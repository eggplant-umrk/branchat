"use client";

// 担当C：議事録を貼って取り込む（RPC import_meeting で、origin='meeting' のブランチと議事録のメッセージを
// 1 トランザクションで作る。取り込む人は RPC がログイン中の人に決める）

import { useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { toJapaneseError } from "@/lib/supabase/hooks";
import {
  BRANCH_TITLE_MAX_CHARS,
  MEETING_AI_MAX_CHARS,
  buildMeetingMessages,
  charCount,
  describeImportProgress,
  validateMeetingForm,
  type MeetingFormErrors,
} from "@/lib/meeting";
import { MAIN_ITEM_KIND_LABEL, type MainItem, type MainItemKind } from "@/lib/types/database";
import { MeetingCandidatesToDraft } from "./MeetingCandidatesToDraft";

type ParentOption = Pick<MainItem, "id" | "kind" | "title" | "status">;

type Props = {
  projectId: string;
  mainItems: ParentOption[];
};

type ImportState =
  | { status: "idle" }
  | { status: "importing" }
  | { status: "failed"; message: string }
  | { status: "done"; branchId: string; total: number };

/** import_meeting のエラーを日本語にする */
function toImportError(error: { message?: string; code?: string } | null | undefined): string {
  const message = error?.message ?? "";
  if (message.includes("not_found")) return "プロジェクトが見つからないか、取り込む権限がありません。";
  if (message.includes("parent_not_in_project")) return "もとの項目が、このプロジェクトのものではありません。";
  if (message.includes("too_large")) return "議事録が大きすぎます。分けて取り込んでください。";
  if (message.includes("no_chunks")) return "議事録を貼り付けてください。";
  if (message.includes("branches_title_check")) return `タイトルは 1〜${BRANCH_TITLE_MAX_CHARS} 文字にしてください。`;
  if (message.includes("messages_body_check")) return "議事録の分け方に問題がありました。もう一度試してください。";
  return toJapaneseError(error);
}

const KIND_ORDER: MainItemKind[] = ["decision", "task", "pending"];

export function MeetingImportForm({ projectId, mainItems }: Props) {
  const [title, setTitle] = useState("");
  const [meetingDate, setMeetingDate] = useState("");
  const [minutes, setMinutes] = useState("");
  const [parentId, setParentId] = useState("");
  const [errors, setErrors] = useState<MeetingFormErrors>({});
  const [state, setState] = useState<ImportState>({ status: "idle" });

  const preview = useMemo(
    () => buildMeetingMessages({ minutes, meetingDate }),
    [minutes, meetingDate],
  );
  const minutesLength = useMemo(() => charCount(minutes), [minutes]);
  /** AI に渡る本文（分けたときの見出しも含む）の文字数 */
  const aiChars = useMemo(() => preview.reduce((sum, body) => sum + charCount(body), 0), [preview]);

  // 取り込んだあとは同じ入力で二重に作らないように、フォームを閉じる
  const locked = state.status === "done";
  const busy = state.status === "importing";

  const openItems = mainItems.filter((item) => item.status === "open");

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || locked) return;
    const nextErrors = validateMeetingForm({ title, meetingDate, minutes });
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    const messages = buildMeetingMessages({ minutes, meetingDate });
    setState({ status: "importing" });
    try {
      // ブランチ作成とメッセージの追加は 1 つの RPC（1 トランザクション）。失敗したら何も残らない
      const { data, error } = await createClient().rpc("import_meeting", {
        p_project_id: projectId,
        p_title: title.trim(),
        p_parent_main_item_id: parentId || null,
        p_chunks: messages,
      });
      if (error || typeof data !== "string") {
        setState({ status: "failed", message: toImportError(error) });
        return;
      }
      setState({ status: "done", branchId: data, total: messages.length });
    } catch (err: unknown) {
      setState({ status: "failed", message: toImportError(err instanceof Error ? err : null) });
    }
  }

  function handleReset() {
    setTitle("");
    setMeetingDate("");
    setMinutes("");
    setParentId("");
    setErrors({});
    setState({ status: "idle" });
  }

  const branchId = state.status === "done" ? state.branchId : null;

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-4 lg:p-6">
      <section className="rounded-lg border border-slate-200 bg-white p-4 lg:p-6">
        <h1 className="text-lg font-semibold text-slate-900">会議の議事録を取り込む</h1>
        <p className="mt-1 text-sm text-slate-500">
          議事録から「議事録」の話し合いを作り、本文を最初のメッセージとして入れます。
          1 万文字を超える議事録は、段落の切れ目でいくつかのメッセージに分けて入れます。
        </p>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4" noValidate>
          <div>
            <label htmlFor="meeting-title" className="block text-sm font-medium text-slate-900">
              話し合いのタイトル<span className="ml-1 text-red-600">*</span>
            </label>
            <input
              id="meeting-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例：11月28日 定例会議"
              maxLength={BRANCH_TITLE_MAX_CHARS}
              disabled={locked || busy}
              aria-invalid={errors.title ? true : undefined}
              className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 disabled:bg-slate-50 placeholder:text-slate-500"
            />
            {errors.title && <p className="mt-1 text-sm text-red-600">{errors.title}</p>}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="meeting-date" className="block text-sm font-medium text-slate-900">
                会議の日付<span className="ml-1 text-xs font-normal text-slate-500">（任意）</span>
              </label>
              <input
                id="meeting-date"
                type="date"
                value={meetingDate}
                onChange={(e) => setMeetingDate(e.target.value)}
                disabled={locked || busy}
                aria-invalid={errors.meetingDate ? true : undefined}
                className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 disabled:bg-slate-50"
              />
              {errors.meetingDate && <p className="mt-1 text-sm text-red-600">{errors.meetingDate}</p>}
            </div>

            <div>
              <label htmlFor="meeting-parent" className="block text-sm font-medium text-slate-900">
                もとの項目<span className="ml-1 text-xs font-normal text-slate-500">（任意）</span>
              </label>
              <select
                id="meeting-parent"
                value={parentId}
                onChange={(e) => setParentId(e.target.value)}
                disabled={locked || busy}
                className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 disabled:bg-slate-50"
              >
                <option value="">なし（単独の話し合い）</option>
                {KIND_ORDER.map((kind) => {
                  const items = openItems.filter((item) => item.kind === kind);
                  if (items.length === 0) return null;
                  return (
                    <optgroup key={kind} label={MAIN_ITEM_KIND_LABEL[kind]}>
                      {items.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.title}
                        </option>
                      ))}
                    </optgroup>
                  );
                })}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="meeting-minutes" className="block text-sm font-medium text-slate-900">
              議事録<span className="ml-1 text-red-600">*</span>
            </label>
            <textarea
              id="meeting-minutes"
              value={minutes}
              onChange={(e) => setMinutes(e.target.value)}
              placeholder="議事録のテキストを貼り付けてください"
              rows={14}
              disabled={locked || busy}
              aria-invalid={errors.minutes ? true : undefined}
              className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 disabled:bg-slate-50 placeholder:text-slate-500"
            />
            <p className="mt-1 text-xs text-slate-500">
              {minutesLength.toLocaleString("ja-JP")} 文字
              {preview.length > 1 && `（${preview.length} 件のメッセージに分けて入れます）`}
            </p>
            {aiChars > MEETING_AI_MAX_CHARS && (
              <p className="mt-1 text-xs text-amber-700">
                AI で論点と候補を出すときは、先頭 {MEETING_AI_MAX_CHARS.toLocaleString("ja-JP")} 文字だけを AI に渡します（取り込みは全文を入れます）。
              </p>
            )}
            {errors.minutes && <p className="mt-1 text-sm text-red-600">{errors.minutes}</p>}
          </div>

          {state.status === "failed" && (
            <p role="alert" className="text-sm text-red-600">
              取り込めませんでした（話し合いもメッセージも作っていません）。{state.message}
            </p>
          )}

          {!locked && (
            <div className="flex justify-end gap-2">
              <Link
                href={`/projects/${projectId}`}
                className="rounded-md border border-slate-300 px-4 py-2 text-sm text-slate-900 hover:bg-slate-50"
              >
                やめる
              </Link>
              <button
                type="submit"
                disabled={busy}
                className="rounded-md bg-indigo-600 px-4 py-2 text-sm text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {busy ? "取り込み中…" : "取り込む"}
              </button>
            </div>
          )}
        </form>
      </section>

      {state.status === "done" && (
        <section className="rounded-lg border border-slate-200 bg-white p-4" aria-live="polite">
          <p className="text-sm text-slate-900">{describeImportProgress(state.total, state.total)}</p>
          <div className="mt-3 flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={handleReset}
              className="rounded-md border border-slate-300 px-4 py-2 text-sm text-slate-900 hover:bg-slate-50"
            >
              別の議事録を取り込む
            </button>
            <Link
              href={`/projects/${projectId}/branches/${state.branchId}`}
              className="rounded-md bg-indigo-600 px-4 py-2 text-sm text-white hover:bg-indigo-700"
            >
              話し合いを開く
            </Link>
          </div>
        </section>
      )}

      {branchId && (
        <MeetingCandidatesToDraft projectId={projectId} branchId={branchId} mainItems={mainItems} />
      )}
    </div>
  );
}
