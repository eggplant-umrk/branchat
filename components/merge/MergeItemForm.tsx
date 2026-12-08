"use client";

// マージ依頼の項目（add / update / close）を手で足す・直すフォーム

import { useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  MAIN_ITEM_KIND_LABEL,
  MERGE_OP_LABEL,
  type MainItem,
  type MainItemKind,
  type MergeOp,
  type MergeRequestItem,
  type TablesInsert,
} from "@/lib/types/database";
import { conclusionLabel, needsConclusion, validateConclusion } from "@/components/items/conclusion";
import { statusSuffix } from "@/lib/itemStatus";
import { useWords } from "@/lib/useWords";
import { MERGE_ITEM_OP_LABEL, inputClass, primaryButton, secondaryButton, toMergeError, type MemberName } from "./shared";

const OPS = Object.keys(MERGE_OP_LABEL) as MergeOp[];
const KINDS = Object.keys(MAIN_ITEM_KIND_LABEL) as MainItemKind[];

export type TargetOption = Pick<MainItem, "id" | "kind" | "title" | "status">;

type Props = {
  mergeRequestId: string;
  /** 直すときの元の項目。無ければ新しく足す */
  item?: MergeRequestItem;
  targets: TargetOption[];
  members: MemberName[];
  onDone: () => void;
  onCancel: () => void;
};

export function MergeItemForm({ mergeRequestId, item, targets, members, onDone, onCancel }: Props) {
  const t = useWords();
  const [op, setOp] = useState<MergeOp>(item?.op ?? "add");
  const [targetId, setTargetId] = useState(item?.target_main_item_id ?? "");
  const [kind, setKind] = useState<MainItemKind | "">(item?.kind ?? (item ? "" : "decision"));
  const [title, setTitle] = useState(item?.title ?? "");
  const [body, setBody] = useState(item?.body ?? "");
  const [assigneeId, setAssigneeId] = useState(item?.assignee_id ?? "");
  const [dueDate, setDueDate] = useState(item?.due_date ?? "");
  const [ballHolderId, setBallHolderId] = useState(item?.ball_holder_id ?? "");
  const [nextReviewDate, setNextReviewDate] = useState(item?.next_review_date ?? "");
  const [conclusion, setConclusion] = useState(item?.conclusion ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isAdd = op === "add";
  const isClose = op === "close";
  const targetKind = targets.find((t) => t.id === targetId)?.kind ?? null;

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const trimmedTitle = title.trim();
    if (isAdd) {
      if (!kind) return setError("種類を選んでください。");
      if (!trimmedTitle) return setError("タイトルを入れてください。");
    } else if (!targetId) {
      return setError("対象の項目を選んでください。");
    }
    if (trimmedTitle.length > 200) return setError("タイトルは 200 文字までです。");
    if (isClose) {
      // 決定・保留を完了にするときは結論が必須（DB でも弾く）
      const problem = validateConclusion(targetKind, conclusion);
      if (problem) return setError(problem);
    }

    // close は対象と結論だけ。update は空欄を「変えない」（null）として送る
    const row: Omit<TablesInsert<"merge_request_items">, "merge_request_id"> = isClose
      ? {
          op,
          target_main_item_id: targetId,
          kind: null,
          title: null,
          body: null,
          assignee_id: null,
          due_date: null,
          ball_holder_id: null,
          next_review_date: null,
          conclusion: conclusion.trim() || null,
        }
      : {
          conclusion: null,
          op,
          target_main_item_id: isAdd ? null : targetId,
          kind: kind || null,
          title: trimmedTitle || null,
          body: body.trim() ? body.trim() : isAdd ? "" : null,
          assignee_id: assigneeId || null,
          due_date: dueDate || null,
          ball_holder_id: ballHolderId || null,
          next_review_date: nextReviewDate || null,
        };

    setSaving(true);
    setError(null);
    const supabase = createClient();
    const { error: saveError } = item
      ? await supabase.from("merge_request_items").update(row).eq("id", item.id)
      : await supabase.from("merge_request_items").insert({ ...row, merge_request_id: mergeRequestId });
    setSaving(false);
    if (saveError) {
      setError(toMergeError(saveError));
      return;
    }
    onDone();
  }

  const optional = isAdd ? "（任意）" : "（空欄は変えない）";

  return (
    <form onSubmit={handleSubmit} className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
      <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
        <label className="block text-sm">
          <span className="text-slate-500">操作</span>
          <select
            value={op}
            onChange={(e) => {
              const next = e.target.value as MergeOp;
              // add では種類が必須、update では「変えない」が既定
              if (next === "add" && !kind) setKind("decision");
              if (next !== "add" && op === "add") setKind("");
              setOp(next);
            }}
            className={inputClass}
          >
            {OPS.map((o) => (
              <option key={o} value={o}>
                {MERGE_ITEM_OP_LABEL[o]}
              </option>
            ))}
          </select>
        </label>
        {isAdd ? (
          <label className="block text-sm">
            <span className="text-slate-500">種類</span>
            <select value={kind} onChange={(e) => setKind(e.target.value as MainItemKind)} className={inputClass}>
              {KINDS.map((k) => (
                <option key={k} value={k}>
                  {MAIN_ITEM_KIND_LABEL[k]}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <label className="block text-sm">
            <span className="text-slate-500">対象の項目</span>
            <select value={targetId} onChange={(e) => setTargetId(e.target.value)} className={inputClass}>
              <option value="">選んでください</option>
              {targets.map((t) => (
                <option key={t.id} value={t.id}>
                  {`［${MAIN_ITEM_KIND_LABEL[t.kind]}］${t.title}${statusSuffix(t)}`}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {isClose ? (
        <>
          <p className="text-sm text-slate-500">
            {t("反映すると、対象の項目が「完了」になり、結論が項目と変わった記録に残ります。")}
          </p>
          <label className="block text-sm">
            <span className="text-slate-500">{conclusionLabel(targetKind)}</span>
            <textarea
              value={conclusion}
              onChange={(e) => setConclusion(e.target.value)}
              rows={3}
              maxLength={2000}
              required={needsConclusion(targetKind)}
              placeholder={needsConclusion(targetKind) ? "例：月額 1000 円にする" : ""}
              className={inputClass}
            />
          </label>
        </>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
            {!isAdd ? (
              <label className="block text-sm">
                <span className="text-slate-500">種類{optional}</span>
                <select
                  value={kind}
                  onChange={(e) => setKind(e.target.value as MainItemKind | "")}
                  className={inputClass}
                >
                  <option value="">変えない</option>
                  {KINDS.map((k) => (
                    <option key={k} value={k}>
                      {MAIN_ITEM_KIND_LABEL[k]}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <span className="hidden sm:block" />
            )}
            <label className="block text-sm">
              <span className="text-slate-500">タイトル{isAdd ? "" : optional}</span>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={200}
                required={isAdd}
                className={inputClass}
              />
            </label>
          </div>
          <label className="block text-sm">
            <span className="text-slate-500">本文{optional}</span>
            <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={3} className={inputClass} />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <PersonSelect label={`担当者（やる人）${optional}`} value={assigneeId} onChange={setAssigneeId} members={members} />
            <label className="block text-sm">
              <span className="text-slate-500">期限{optional}</span>
              <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className={inputClass} />
            </label>
            <PersonSelect
              label={`番の人（いま返事・判断をする人）${optional}`}
              value={ballHolderId}
              onChange={setBallHolderId}
              members={members}
            />
            <label className="block text-sm">
              <span className="text-slate-500">次に見直す日{optional}</span>
              <input
                type="date"
                value={nextReviewDate}
                onChange={(e) => setNextReviewDate(e.target.value)}
                className={inputClass}
              />
            </label>
          </div>
        </>
      )}

      {error && (
        <p role="alert" className="text-sm text-red-600">
          {t(error)}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className={secondaryButton}>
          やめる
        </button>
        <button type="submit" disabled={saving} className={primaryButton}>
          {saving ? "保存中…" : item ? "保存する" : "項目を足す"}
        </button>
      </div>
    </form>
  );
}

function PersonSelect({
  label,
  value,
  onChange,
  members,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  members: MemberName[];
}) {
  return (
    <label className="block text-sm">
      <span className="text-slate-500">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className={inputClass}>
        <option value="">なし</option>
        {members.map((m) => (
          <option key={m.user_id} value={m.user_id}>
            {m.display_name}
          </option>
        ))}
      </select>
    </label>
  );
}
