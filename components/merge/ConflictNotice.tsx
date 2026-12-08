"use client";

// ぶつかり（コンフリクト）と、先に反映された変更の知らせ（第7周 PB）
// 反映は止めない。知らせるだけ（docs/decisions.md）

import Link from "next/link";
import { MERGE_OP_LABEL, MERGE_REQUEST_STATUS_LABEL } from "@/lib/types/database";
import { useWords } from "@/lib/useWords";
import { toBeforeAfterLines } from "@/lib/beforeAfter";
import type { ChangedSinceEntry, ConflictGroup } from "./conflicts";
import { BeforeAfterList, mergeValueFormatter } from "./BeforeAfterList";
import { formatDateTime, type MemberName } from "./shared";

/** 黄色い囲みでは、長い値（本文・結論）をこの文字数で切る（1〜数行で見せる） */
const NOTICE_VALUE_MAX = 40;

/** 「○○の反映で変えられました」の動きの言葉 */
const PASSIVE: Record<keyof typeof MERGE_OP_LABEL, string> = {
  add: "足されました",
  update: "変えられました",
  close: "終えられました",
};

export function ConflictNotice({
  projectId,
  conflicts,
  changedSince,
  canMerge,
  ownerName,
  members,
}: {
  projectId: string;
  conflicts: ConflictGroup[];
  changedSince: ChangedSinceEntry[];
  /** 担当者・番の人の id を名前にする（何が変わったかを出すため） */
  members: MemberName[];
  /** この人が反映できるか（反映のボタンを出すかどうかと同じ判定） */
  canMerge: boolean;
  /** 反映する人の呼び方（「PM 」「会長」「管理する人」。画面のほかの文と同じ作り方） */
  ownerName: string;
}) {
  const t = useWords();
  if (conflicts.length === 0 && changedSince.length === 0) return null;
  const formatValue = mergeValueFormatter(
    (id) => members.find((m) => m.user_id === id)?.display_name ?? "（不明）",
  );
  return (
    <section
      data-testid="conflict-notice"
      aria-label={t("ぶつかりの知らせ")}
      className="space-y-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900"
    >
      {conflicts.length > 0 && (
        <div data-testid="conflict-list">
          <h2 className="font-semibold">{t("ぶつかりがあります")}</h2>
          <p className="mt-1 text-amber-800">
            {t("ほかの反映のお願いも、同じ項目を変えよう・終えようとしています。反映で変わるのは、それぞれの反映のお願いで変える欄だけです。同じ欄を変えるときは、あとから反映した方の中身になります。話し合って、どちらを反映するか決めてください。")}
          </p>
          <ul className="mt-2 space-y-2">
            {conflicts.map((g) => (
              <li key={g.mainItemId} className="rounded-md border border-amber-200 bg-white px-3 py-2">
                <p className="break-words font-medium text-slate-900">
                  <Link href={`/projects/${projectId}/items/${g.mainItemId}`} className="text-indigo-600 hover:text-indigo-700">
                    {g.title}
                  </Link>
                </p>
                <ul className="mt-1 space-y-0.5 text-slate-700">
                  {g.entries.map((e) => (
                    <li key={e.mergeRequestId} className="break-words">
                      <span className="mr-1 rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-800">
                        {e.ops.map((op) => MERGE_OP_LABEL[op]).join("・")}
                      </span>
                      {e.isCurrent ? (
                        <span>{t("この反映のお願い")}</span>
                      ) : (
                        <Link
                          href={`/projects/${projectId}/branches/${e.branchId}/merge`}
                          className="text-indigo-600 hover:text-indigo-700"
                        >
                          {e.branchTitle}
                        </Link>
                      )}
                      <span className="ml-1 text-xs text-slate-500">（{t(MERGE_REQUEST_STATUS_LABEL[e.status])}）</span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </div>
      )}
      {changedSince.length > 0 && (
        <div data-testid="changed-since">
          {/* 先に変えたのは反映とは限らない（直接の変更・変更の取り消しもある）ので、見出しは「先に変わっています」 */}
          <h2 className="font-semibold">{t("決まったことが先に変わっています")}</h2>
          {/* 第8周 H2：反映できない人（出す側）に「確かめてから反映して」と出しても、することが分からないので出し分ける。
              先に変えたのは反映する人とは限らない（直接の変更もある）ので、誰が変えたかは書かない */}
          <p className="mt-1 text-amber-800">
            {canMerge
              ? t("この反映のお願いを作ったあとに、変えよう・終えようとしている項目が変わりました。今の中身を確かめてから反映してください。")
              : t(`この反映のお願いを作ったあとに、変えよう・終えようとしている項目が変わりました。中身を見て、必要ならコメントで${
                  // 「コメントで PM に」のように、英字の名前の前にも半角の空白を 1 つ入れる
                  /^[A-Za-z0-9]/.test(ownerName) ? ` ${ownerName}` : ownerName
                }に伝えてください。`)}
          </p>
          <ul className="mt-2 space-y-1">
            {changedSince.map((c, i) => (
              <li key={`${c.mainItemId}-${c.changedAt}-${i}`} className="break-words rounded-md border border-amber-200 bg-white px-3 py-2 text-slate-700">
                <Link href={`/projects/${projectId}/items/${c.mainItemId}`} className="font-medium text-indigo-600 hover:text-indigo-700">
                  {c.title}
                </Link>
                {/* 話し合いの題名は人が書いた文なので言い換えない */}
                {c.via === "merge" && c.byBranchTitle ? (
                  <span className="ml-1">
                    は「{c.byBranchTitle}」{t(`の反映で${PASSIVE[c.op]}`)}
                  </span>
                ) : c.via === "revert" ? (
                  <span className="ml-1">{t("は変更の取り消しで元に戻されました")}</span>
                ) : (
                  <span className="ml-1">{t(`は直接の変更で${PASSIVE[c.op]}`)}</span>
                )}
                <span className="ml-1 text-xs text-slate-500">（{formatDateTime(c.changedAt)}）</span>
                {/* 何が先に変わったか（変わった記録の画面と同じ見せ方。第8周 H3） */}
                <BeforeAfterList
                  lines={toBeforeAfterLines(c.changes, formatValue, NOTICE_VALUE_MAX)}
                  testId="changed-since-diff"
                  className="mt-1"
                />
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
