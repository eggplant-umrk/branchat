"use client";

// 担当G：項目の画面の上に置く「すぐできること」欄（受け入れ第3回で「さばく」から言い換え）。
// 自分待ちを見つけたその場で、完了にする・番を渡す・見直し日を延ばす・ブランチを切る。
// 変えるのは RPC quick_update_main_item だけ（状態・番の人・見直し日・結論。タイトル・本文・種類はマージ依頼で）。
// 変えたら履歴に「直接の変更」（マージ依頼なし・押した人つき）として残る。onChanged で画面を読み直し、notifyWaitingChanged() で自分待ちを読み直させる。
// 担当L：「完了にする」で結論を入れる（決定・保留は必須、やることは任意）。決定も直接完了にできるようにした

import { useId, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { toJapaneseError } from "@/lib/supabase/hooks";
import type { MainItem, MainItemStatus } from "@/lib/types/database";
import { notifyWaitingChanged } from "@/components/waiting/useWaitingList";
import { CreateBranchForm } from "@/components/project/CreateBranchForm";
import { useWords } from "@/lib/useWords";
import { extendReviewDate } from "./reviewDate";
import { conclusionErrorMessage, conclusionLabel, needsConclusion, validateConclusion } from "./conclusion";

export type QuickMember = { user_id: string; display_name: string };

type Props = {
  projectId: string;
  item: MainItem;
  members: QuickMember[];
  currentUserId: string | null;
  /** 変えたあとに呼ぶ（画面の読み直し） */
  onChanged: () => void;
};

type Change = {
  p_status?: MainItemStatus;
  p_ball_holder_id?: string;
  p_clear_ball_holder?: boolean;
  p_next_review_date?: string;
  p_clear_next_review_date?: boolean;
  p_conclusion?: string;
};

const NONE = "";

const EXTEND_CHOICES: { label: string; days: number }[] = [
  { label: "+1 日", days: 1 },
  { label: "+3 日", days: 3 },
  { label: "+1 週", days: 7 },
];

/** RPC のエラーコードを日本語にする */
export function toQuickUpdateError(error: { message?: string; code?: string } | null | undefined): string {
  const message = error?.message ?? "";
  const conclusionError = conclusionErrorMessage(message);
  if (conclusionError) return conclusionError;
  if (message.includes("person_not_member")) return "番は、プロジェクトのメンバーにだけ渡せます。";
  if (message.includes("conflicting_args")) return "指定が食い違っています。画面を読み直してください。";
  if (message.includes("not_authenticated")) return "ログインし直してください。";
  if (message.includes("not_found")) return "項目が見つからないか、権限がありません。";
  return toJapaneseError(error);
}

export function QuickActions({ projectId, item, members, currentUserId, onChanged }: Props) {
  const holderSelectId = useId();
  const dateInputId = useId();
  const t = useWords();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [pickedDate, setPickedDate] = useState("");
  const [branching, setBranching] = useState(false);
  const conclusionId = useId();
  const [completing, setCompleting] = useState(false);
  const [conclusion, setConclusion] = useState("");

  async function apply(change: Change, doneMessage: string): Promise<boolean> {
    setSaving(true);
    setError(null);
    setDone(null);
    try {
      const supabase = createClient();
      const { data, error: rpcError } = await supabase.rpc("quick_update_main_item", {
        p_item_id: item.id,
        ...change,
      });
      if (rpcError) {
        setError(toQuickUpdateError(rpcError));
        return false;
      }
      const changed =
        data && typeof data === "object" && !Array.isArray(data) && Array.isArray(data.changed)
          ? data.changed.length
          : 0;
      setDone(changed > 0 ? doneMessage : "今と同じなので、変えませんでした。");
      if (changed > 0) {
        notifyWaitingChanged();
        onChanged();
      }
      return true;
    } catch (e: unknown) {
      setError(toQuickUpdateError(e instanceof Error ? e : null));
      return false;
    } finally {
      setSaving(false);
    }
  }

  // 決定・やること・保留のどれも直接完了にできる（決定・保留は結論が必須）
  const canComplete = item.status === "open" || item.status === "done";

  async function complete() {
    const problem = validateConclusion(item.kind, conclusion);
    if (problem) {
      setDone(null);
      setError(problem);
      return;
    }
    const trimmed = conclusion.trim();
    const ok = await apply(
      { p_status: "done", ...(trimmed ? { p_conclusion: trimmed } : {}) },
      trimmed ? "結論を残して完了にしました。" : "完了にしました。",
    );
    if (ok) {
      setCompleting(false);
      setConclusion("");
    }
  }
  const nameOf = (id: string) => members.find((m) => m.user_id === id)?.display_name ?? "（メンバーでない人）";
  const own = members.find((m) => m.user_id === currentUserId);
  const others = members.filter((m) => m.user_id !== currentUserId);
  const holderMissing = item.ball_holder_id !== null && !members.some((m) => m.user_id === item.ball_holder_id);

  function handleHolderChange(value: string) {
    const next = value === NONE ? null : value;
    if (next === item.ball_holder_id) return;
    if (next === null) {
      void apply({ p_clear_ball_holder: true }, "番の人を空にしました。");
    } else {
      const who = next === currentUserId ? "自分" : nameOf(next);
      void apply({ p_ball_holder_id: next }, `${who} の番にしました。`);
    }
  }

  function extend(days: number, label: string) {
    const next = extendReviewDate(item.next_review_date, days);
    void apply({ p_next_review_date: next }, `見直し日を ${label}（${next.replaceAll("-", "/")}）にしました。`);
  }

  const buttonClass =
    "rounded-md border border-slate-300 bg-white px-3 py-1 text-sm text-slate-900 hover:bg-slate-50 disabled:opacity-50";

  return (
    <section aria-labelledby={`${holderSelectId}-title`} className="rounded-lg border border-slate-200 bg-white p-4">
      <h2 id={`${holderSelectId}-title`} className="text-sm font-semibold">
        すぐできること
        <span className="ml-2 font-normal text-slate-500">
          {t("済ませる・決める・番を渡すは、ここでその場で（タイトル・本文・種類を変えるときは反映のお願いで）")}
        </span>
      </h2>

      <div className="mt-3 space-y-3 text-sm">
        {canComplete && (
          <div className="flex flex-wrap items-center gap-2">
            {item.status === "open" ? (
              completing ? (
                <form
                  className="w-full space-y-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void complete();
                  }}
                >
                  <label htmlFor={conclusionId} className="block text-slate-500">
                    {conclusionLabel(item.kind)}
                  </label>
                  <textarea
                    id={conclusionId}
                    value={conclusion}
                    onChange={(e) => setConclusion(e.target.value)}
                    rows={3}
                    maxLength={2000}
                    required={needsConclusion(item.kind)}
                    placeholder={needsConclusion(item.kind) ? "例：月額 1000 円にする" : "例：見積もりを送った"}
                    className="block w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm text-slate-900 placeholder:text-slate-500"
                  />
                  <div className="flex gap-2">
                    <button
                      type="submit"
                      disabled={saving}
                      className="rounded-md bg-indigo-600 px-3 py-1 text-sm text-white hover:bg-indigo-700 disabled:opacity-50"
                    >
                      完了にする
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => {
                        setCompleting(false);
                        setError(null);
                      }}
                      className={buttonClass}
                    >
                      やめる
                    </button>
                  </div>
                </form>
              ) : (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    setCompleting(true);
                    setDone(null);
                  }}
                  className="rounded-md bg-indigo-600 px-3 py-1 text-sm text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  完了にする
                </button>
              )
            ) : (
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  if (item.conclusion && !window.confirm(t("未完了に戻すと、結論は空になります（前の結論は変わった記録に残ります）。戻しますか？"))) {
                    return;
                  }
                  void apply({ p_status: "open" }, "未完了に戻しました。");
                }}
                className={buttonClass}
              >
                未完了に戻す
              </button>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor={holderSelectId} className="text-slate-500">
            番を渡す
          </label>
          <select
            id={holderSelectId}
            value={item.ball_holder_id ?? NONE}
            disabled={saving}
            onChange={(e) => handleHolderChange(e.target.value)}
            className="rounded-md border border-slate-300 bg-white px-2 py-1 text-sm text-slate-900 disabled:opacity-60"
          >
            <option value={NONE}>（なし）</option>
            {own && <option value={own.user_id}>自分（{own.display_name}）</option>}
            {others.map((m) => (
              <option key={m.user_id} value={m.user_id}>
                {m.display_name}
              </option>
            ))}
            {holderMissing && item.ball_holder_id && (
              <option value={item.ball_holder_id}>（メンバーでない人）</option>
            )}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* 第8周 H2：やることには期限もあり、「+1 日」で期限を延ばしたつもりになったので、変わるのは見直す日だと書く */}
          {item.kind === "task" ? (
            <span className="text-slate-500" data-testid="review-date-note">
              次に見直す日を延ばす<span className="ml-1 text-xs">（期限は変わりません）</span>
            </span>
          ) : (
            <span className="text-slate-500">見直し日を延ばす</span>
          )}
          {EXTEND_CHOICES.map((c) => (
            <button
              key={c.days}
              type="button"
              disabled={saving}
              onClick={() => extend(c.days, c.label)}
              className={buttonClass}
            >
              {c.label}
            </button>
          ))}
          <label htmlFor={dateInputId} className="sr-only">
            見直し日を選ぶ
          </label>
          <input
            id={dateInputId}
            type="date"
            value={pickedDate}
            onChange={(e) => setPickedDate(e.target.value)}
            className="rounded-md border border-slate-300 px-2 py-1 text-sm text-slate-900"
          />
          <button
            type="button"
            disabled={saving || !pickedDate}
            onClick={() =>
              void apply({ p_next_review_date: pickedDate }, `見直し日を ${pickedDate.replaceAll("-", "/")} にしました。`)
            }
            className={buttonClass}
          >
            この日にする
          </button>
          {item.next_review_date && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void apply({ p_clear_next_review_date: true }, "見直し日を空にしました。")}
              className="text-sm text-slate-500 underline hover:text-slate-700 disabled:opacity-50"
            >
              見直し日を空にする
            </button>
          )}
        </div>

        <div>
          {branching && currentUserId ? (
            <CreateBranchForm
              projectId={projectId}
              userId={currentUserId}
              parentMainItemId={item.id}
              defaultTitle={item.title}
              submitLabel="話し合いを始める"
              onCancel={() => setBranching(false)}
            />
          ) : (
            <button
              type="button"
              disabled={!currentUserId}
              onClick={() => setBranching(true)}
              className={buttonClass}
            >
              {t("この項目について話し合う")}
            </button>
          )}
        </div>

        <div aria-live="polite" className="min-h-5">
          {saving && <span className="text-slate-500">保存中…</span>}
          {error && (
            <span role="alert" className="text-red-600">
              {t(error)}
            </span>
          )}
          {done && !saving && (
            <span className="text-slate-700">
              {done}
              <Link href={`/projects/${projectId}`} className="ml-2 text-indigo-600 hover:text-indigo-700">
                プロジェクト画面へ戻る
              </Link>
            </span>
          )}
        </div>
      </div>
    </section>
  );
}
