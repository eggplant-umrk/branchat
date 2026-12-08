"use client";

import { useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import { toJapaneseError } from "@/lib/supabase/hooks";
import { MAIN_ITEM_KIND_LABEL, type MainItemKind } from "@/lib/types/database";
import type { MemberWithProfile } from "./useProjectData";

const KINDS = Object.keys(MAIN_ITEM_KIND_LABEL) as MainItemKind[];

type Props = {
  projectId: string;
  members: MemberWithProfile[];
  onAdded: () => void;
};

/** main に項目を手で足すフォーム */
export function MainItemForm({ projectId, members, onAdded }: Props) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<MainItemKind>("decision");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [assigneeId, setAssigneeId] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [ballHolderId, setBallHolderId] = useState("");
  const [nextReviewDate, setNextReviewDate] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function reset() {
    setKind("decision");
    setTitle("");
    setBody("");
    setAssigneeId("");
    setDueDate("");
    setBallHolderId("");
    setNextReviewDate("");
    setError(null);
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) {
      setError("タイトルを入れてください。");
      return;
    }
    if (trimmed.length > 200) {
      setError("タイトルは 200 文字までです。");
      return;
    }
    setSaving(true);
    setError(null);
    const supabase = createClient();
    const { error: insertError } = await supabase.from("main_items").insert({
      project_id: projectId,
      kind,
      title: trimmed,
      body: body.trim(),
      assignee_id: assigneeId || null,
      due_date: dueDate || null,
      ball_holder_id: ballHolderId || null,
      next_review_date: nextReviewDate || null,
    });
    setSaving(false);
    if (insertError) {
      setError(toJapaneseError(insertError));
      return;
    }
    reset();
    setOpen(false);
    onAdded();
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="rounded-md bg-indigo-600 px-3 py-1.5 text-sm text-white hover:bg-indigo-700"
      >
        項目を追加
      </button>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
      <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
        <label className="block text-sm">
          <span className="text-slate-500">種類</span>
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value as MainItemKind)}
            className="mt-1 block w-full rounded-md border border-slate-300 px-2 py-1.5 text-slate-900"
          >
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {MAIN_ITEM_KIND_LABEL[k]}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm">
          <span className="text-slate-500">タイトル</span>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={200}
            required
            className="mt-1 block w-full rounded-md border border-slate-300 px-2 py-1.5 text-slate-900"
          />
        </label>
      </div>
      <label className="block text-sm">
        <span className="text-slate-500">本文</span>
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          rows={3}
          className="mt-1 block w-full rounded-md border border-slate-300 px-2 py-1.5 text-slate-900"
        />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm">
          <span className="text-slate-500">担当者（やる人・任意）</span>
          <select
            value={assigneeId}
            onChange={(e) => setAssigneeId(e.target.value)}
            className="mt-1 block w-full rounded-md border border-slate-300 px-2 py-1.5 text-slate-900"
          >
            <option value="">なし</option>
            {members.map((m) => (
              <option key={m.user_id} value={m.user_id}>
                {m.display_name}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm">
          <span className="text-slate-500">期限（任意）</span>
          <input
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            className="mt-1 block w-full rounded-md border border-slate-300 px-2 py-1.5 text-slate-900"
          />
        </label>
      </div>
      {/* 保留を手で作るときも、誰の判断待ちか・いつ見直すかを入れられるようにする（第1周の確かめで出たつまずき） */}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm">
          <span className="text-slate-500">番の人（いま返事・判断をする人・任意）</span>
          <select
            value={ballHolderId}
            onChange={(e) => setBallHolderId(e.target.value)}
            className="mt-1 block w-full rounded-md border border-slate-300 px-2 py-1.5 text-slate-900"
          >
            <option value="">なし</option>
            {members.map((m) => (
              <option key={m.user_id} value={m.user_id}>
                {m.display_name}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm">
          <span className="text-slate-500">見直し日（任意）</span>
          <input
            type="date"
            value={nextReviewDate}
            onChange={(e) => setNextReviewDate(e.target.value)}
            className="mt-1 block w-full rounded-md border border-slate-300 px-2 py-1.5 text-slate-900"
          />
        </label>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={() => {
            reset();
            setOpen(false);
          }}
          className="rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-900 hover:bg-slate-50"
        >
          やめる
        </button>
        <button
          type="submit"
          disabled={saving}
          className="rounded-md bg-indigo-600 px-3 py-1.5 text-sm text-white hover:bg-indigo-700 disabled:opacity-50"
        >
          {saving ? "追加中…" : "追加する"}
        </button>
      </div>
    </form>
  );
}
