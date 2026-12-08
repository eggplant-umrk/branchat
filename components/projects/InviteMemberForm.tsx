"use client";

// メールアドレスで既存ユーザーをメンバーに追加する（RPC add_member_by_email）。
// ③がプロジェクト画面に置く。props は変えないこと。
import { useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import { toJapaneseError } from "@/lib/supabase/hooks";
import type { AddMemberResult } from "@/lib/types/database";

export type InviteMemberFormProps = {
  projectId: string;
  /** 追加できたら呼ぶ（メンバー一覧の再読み込み用） */
  onAdded?: () => void;
};

type Result = { kind: "success" | "info" | "error"; text: string };

function isAddMemberResult(value: unknown): value is AddMemberResult {
  if (!value || typeof value !== "object") return false;
  const status = (value as { status?: unknown }).status;
  return status === "added" || status === "already_member";
}

export function InviteMemberForm({ projectId, onAdded }: InviteMemberFormProps) {
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const trimmed = email.trim();
    if (trimmed === "") {
      setResult({ kind: "error", text: "メールアドレスを入れてください。" });
      return;
    }
    setSubmitting(true);
    setResult(null);
    try {
      const supabase = createClient();
      const { data, error } = await supabase.rpc("add_member_by_email", {
        p_project_id: projectId,
        p_email: trimmed,
      });
      if (error) {
        setResult({ kind: "error", text: toJapaneseError(error) });
        return;
      }
      if (!isAddMemberResult(data)) {
        setResult({ kind: "error", text: "思わぬ返事が返ってきました。もう一度試してください。" });
        return;
      }
      const name = data.display_name || trimmed;
      if (data.status === "added") {
        setResult({ kind: "success", text: `${name} さんをメンバーに追加しました。` });
        setEmail("");
        onAdded?.();
      } else {
        setResult({ kind: "info", text: `${name} さんはすでにメンバーです。` });
      }
    } catch (err) {
      setResult({ kind: "error", text: toJapaneseError(err instanceof Error ? err : null) });
    } finally {
      setSubmitting(false);
    }
  }

  const resultClass =
    result?.kind === "success"
      ? "bg-green-50 text-green-700"
      : result?.kind === "info"
        ? "bg-slate-100 text-slate-700"
        : "bg-red-50 text-red-700";

  return (
    <form onSubmit={handleSubmit} className="space-y-2">
      <label className="block">
        <span className="text-sm text-slate-700">メンバーを追加（登録済みのメールアドレス）</span>
        <div className="mt-1 flex gap-2">
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@example.com"
            required
            className="min-w-0 flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none placeholder:text-slate-500"
          />
          <button
            type="submit"
            disabled={submitting}
            className="shrink-0 rounded-md bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            {submitting ? "追加中…" : "追加"}
          </button>
        </div>
      </label>
      {result && (
        <p role={result.kind === "error" ? "alert" : "status"} className={`rounded-md px-3 py-2 text-sm ${resultClass}`}>
          {result.text}
        </p>
      )}
    </form>
  );
}
