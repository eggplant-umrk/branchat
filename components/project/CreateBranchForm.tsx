"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { toJapaneseError } from "@/lib/supabase/hooks";
import { useWords } from "@/lib/useWords";
import { notifyTour, useTourSample } from "@/components/tour/tourStore";
import {
  BRANCH_TITLE_MAX_CHARS,
  MEETING_AI_MAX_CHARS,
  buildMeetingMessages,
  charCount,
  validateMeetingForm,
} from "@/lib/meeting";

type Props = {
  projectId: string;
  userId: string;
  /** main 項目から切るときの親。単独のブランチなら null */
  parentMainItemId: string | null;
  defaultTitle?: string;
  submitLabel?: string;
  /** 「議事録を貼る」欄を出すか（プロジェクト画面の「新しい話し合い」だけで出す） */
  allowMinutes?: boolean;
  /** 使い方の案内の「話し合いを始める」の歩みのあいだ、題名の欄に見本の題名を入れておくか */
  tourSample?: boolean;
  onCancel: () => void;
};

/** 議事録を貼って作るとき（RPC import_meeting）のエラーを日本語にする */
function toImportError(error: { message?: string; code?: string } | null | undefined): string {
  const message = error?.message ?? "";
  if (message.includes("not_found")) return "プロジェクトが見つからないか、権限がありません。";
  if (message.includes("parent_not_in_project")) return "元の項目が、このプロジェクトのものではありません。";
  if (message.includes("too_large")) return "議事録が大きすぎます。分けて貼ってください。";
  if (message.includes("no_chunks")) return "議事録を貼り付けてください。";
  if (message.includes("branches_title_check")) return `題名は 1〜${BRANCH_TITLE_MAX_CHARS} 文字にしてください。`;
  if (message.includes("messages_body_check")) return "議事録の分け方に問題がありました。もう一度試してください。";
  return toJapaneseError(error);
}

/**
 * 題名を入れて話し合い（ブランチ）を作り、作った話し合いの画面へ移る。
 * 議事録を貼ったときは、RPC import_meeting で「議事録から」の話し合いと議事録のメッセージを 1 度に作る
 * （もとの議事録の取り込みの専用画面をここにまとめた。題名だけでも作れる）
 */
export function CreateBranchForm({
  projectId,
  userId,
  parentMainItemId,
  defaultTitle = "",
  submitLabel = "話し合いを始める",
  allowMinutes = false,
  tourSample = false,
  onCancel,
}: Props) {
  const router = useRouter();
  const t = useWords();
  // 使う人がまだ書いていない（null）あいだは、案内の見本の題名（無ければ defaultTitle）を出す
  const [typed, setTyped] = useState<string | null>(null);
  const sample = useTourSample("title");
  const title = typed ?? (tourSample && sample ? sample : defaultTitle);
  const setTitle = (value: string) => setTyped(value);
  const [showMinutes, setShowMinutes] = useState(false);
  const [minutes, setMinutes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) {
      setError("題名を入れてください。");
      return;
    }
    if (trimmed.length > 200) {
      setError("題名は 200 文字までです。");
      return;
    }
    setSaving(true);
    setError(null);
    const supabase = createClient();

    // 議事録を貼ったとき：話し合いの作成とメッセージの追加を 1 つの RPC（1 トランザクション）で行う
    if (allowMinutes && minutes.trim() !== "") {
      const errors = validateMeetingForm({ title: trimmed, meetingDate: "", minutes });
      const firstError = errors.title ?? errors.minutes;
      if (firstError) {
        setSaving(false);
        setError(firstError);
        return;
      }
      try {
        const { data, error: rpcError } = await supabase.rpc("import_meeting", {
          p_project_id: projectId,
          p_title: trimmed,
          p_parent_main_item_id: parentMainItemId,
          p_chunks: buildMeetingMessages({ minutes }),
        });
        if (rpcError || typeof data !== "string") {
          setSaving(false);
          setError(toImportError(rpcError));
          return;
        }
        notifyTour("branch-created");
        router.push(`/projects/${projectId}/branches/${data}`);
        // 画面は移ってもメモリに残る（戻ると同じ状態で出る）ので、フォームを閉じて片付ける（第9周：「作成中…」のまま残っていた）
        onCancel();
      } catch (err: unknown) {
        setSaving(false);
        setError(toImportError(err instanceof Error ? err : null));
      }
      return;
    }

    const { data, error: insertError } = await supabase
      .from("branches")
      .insert({
        project_id: projectId,
        title: trimmed,
        parent_main_item_id: parentMainItemId,
        created_by: userId,
      })
      .select("id")
      .single();
    if (insertError || !data) {
      setSaving(false);
      setError(toJapaneseError(insertError));
      return;
    }
    notifyTour("branch-created");
    router.push(`/projects/${projectId}/branches/${data.id}`);
    // 画面は移ってもメモリに残る（戻ると同じ状態で出る）ので、フォームを閉じて片付ける（第9周：「作成中…」のまま残っていた）
    onCancel();
  }

  return (
    <form onSubmit={handleSubmit} className="mt-2 space-y-2">
      <input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder={t("話し合いの題名")}
        aria-label={t("話し合いの題名")}
        maxLength={200}
        autoFocus
        className="block w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm text-slate-900 placeholder:text-slate-500"
      />
      {allowMinutes &&
        (showMinutes ? (
          <div>
            <textarea
              value={minutes}
              onChange={(e) => setMinutes(e.target.value)}
              placeholder="会議の議事録を貼り付けてください（任意）"
              aria-label="議事録（任意）"
              rows={8}
              className="block w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm text-slate-900 placeholder:text-slate-500"
            />
            <p className="mt-1 text-xs text-slate-500">
              {t("貼った議事録は、話し合いの最初の発言として入ります。")}
              {charCount(minutes) > MEETING_AI_MAX_CHARS &&
                t(`長いため、決まったことの下書きを作るときは先頭 ${MEETING_AI_MAX_CHARS.toLocaleString("ja-JP")} 文字だけを AI に渡します。`)}
            </p>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setShowMinutes(true)}
            className="text-xs text-indigo-600 hover:underline"
          >
            議事録を貼る（任意）
          </button>
        ))}
      {error && <p className="text-sm text-red-600">{t(error)}</p>}
      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-md border border-slate-300 px-3 py-1 text-sm text-slate-900 hover:bg-slate-50"
        >
          やめる
        </button>
        <button
          type="submit"
          disabled={saving}
          className="rounded-md bg-indigo-600 px-3 py-1 text-sm text-white hover:bg-indigo-700 disabled:opacity-50"
        >
          {saving ? "作成中…" : t(submitLabel)}
        </button>
      </div>
    </form>
  );
}
