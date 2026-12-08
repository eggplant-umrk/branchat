"use client";

// 「前 → 後」の並び（第8周 H3）。変わった記録の画面と同じ見せ方にする：
// ふだんは「期限：2026/12/07 → 2026/12/05」（前は取り消し線）、エンジニアモードは「- 期限：…」「+ 期限：…」の 2 行

import {
  MAIN_ITEM_KIND_LABEL,
  MAIN_ITEM_STATUS_LABEL,
  type MainItemKind,
  type MainItemStatus,
} from "@/lib/types/database";
import { HISTORY_FIELD_LABEL } from "@/components/history/historyLogic";
import type { BeforeAfterLine, ValueFormatter } from "@/lib/beforeAfter";
import { useWordMode, useWords } from "@/lib/useWords";
import { formatDate } from "./shared";

/** 値の出し方（担当者・番の人は名前、日付は 2026/12/05、種類・状態は日本語の名前） */
export function mergeValueFormatter(nameOf: (userId: string) => string): ValueFormatter {
  return (field, value) => {
    if (field === "kind") return MAIN_ITEM_KIND_LABEL[value as MainItemKind] ?? value;
    if (field === "status") return MAIN_ITEM_STATUS_LABEL[value as MainItemStatus] ?? value;
    if (field === "assignee_id" || field === "ball_holder_id") return nameOf(value);
    if (field === "due_date" || field === "next_review_date") return formatDate(value);
    return value;
  };
}

export function BeforeAfterList({
  lines,
  testId,
  className = "",
}: {
  lines: BeforeAfterLine[];
  testId: string;
  className?: string;
}) {
  const t = useWords();
  const [mode] = useWordMode();
  if (lines.length === 0) return null;
  if (mode === "engineer") {
    return (
      <ul className={`space-y-0.5 font-mono text-xs ${className}`} data-testid={testId}>
        {lines.map((l) => (
          <li key={l.field} className="whitespace-pre-wrap break-words">
            <div className="rounded-sm bg-red-50 px-2 py-0.5 text-red-800">
              - {t(HISTORY_FIELD_LABEL[l.field])}：{l.before}
            </div>
            <div className="rounded-sm bg-emerald-50 px-2 py-0.5 text-emerald-800">
              + {t(HISTORY_FIELD_LABEL[l.field])}：{l.after}
            </div>
          </li>
        ))}
      </ul>
    );
  }
  return (
    <ul className={`space-y-0.5 text-xs ${className}`} data-testid={testId}>
      {lines.map((l) => (
        <li key={l.field} className="whitespace-pre-wrap break-words">
          <span className="text-slate-500">{t(HISTORY_FIELD_LABEL[l.field])}：</span>
          <span className="text-slate-500 line-through">{l.before}</span>
          {/* 文字を写したときも「前 → 後」と読めるよう、矢印の両側は本当の空白にする */}
          <span className="text-slate-400"> → </span>
          <span className="text-slate-900">{l.after}</span>
        </li>
      ))}
    </ul>
  );
}
