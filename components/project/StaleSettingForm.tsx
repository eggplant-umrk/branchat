"use client";

import { useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import { toJapaneseError } from "@/lib/supabase/hooks";
import { useWords } from "@/lib/useWords";

const MIN_DAYS = 1;
const MAX_DAYS = 365;

type Props = {
  projectId: string;
  staleAfterDays: number;
  onSaved: () => void;
};

/** 放置とみなす日数を変える（owner だけに見せる。権限そのものは RLS が守る） */
export function StaleSettingForm({ projectId, staleAfterDays, onSaved }: Props) {
  const [value, setValue] = useState(String(staleAfterDays));
  const t = useWords();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const days = Number(value);
    if (!Number.isInteger(days) || days < MIN_DAYS || days > MAX_DAYS) {
      setError(`${MIN_DAYS}〜${MAX_DAYS} の整数を入れてください。`);
      setSaved(false);
      return;
    }
    setSaving(true);
    setError(null);
    setSaved(false);
    const supabase = createClient();
    const { data, error: updateError } = await supabase
      .from("projects")
      .update({ stale_after_days: days })
      .eq("id", projectId)
      .select("id");
    setSaving(false);
    if (updateError) {
      setError(toJapaneseError(updateError));
      return;
    }
    // RLS で弾かれると 0 行になる（エラーにはならない）
    if (!data || data.length === 0) {
      setError("変更できませんでした。管理する人だけが変えられます。");
      return;
    }
    setSaved(true);
    onSaved();
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-wrap items-center gap-2 text-sm">
      <label htmlFor="stale-after-days" className="text-slate-500">
        発言が
      </label>
      <input
        id="stale-after-days"
        type="number"
        inputMode="numeric"
        min={MIN_DAYS}
        max={MAX_DAYS}
        step={1}
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          setSaved(false);
        }}
        className="w-20 rounded-md border border-slate-300 px-2 py-1 text-sm text-slate-900"
      />
      <span className="text-slate-500">{t("日より長く発言の無い話し合いを「止まっている」とみなす")}</span>
      <button
        type="submit"
        disabled={saving || value === String(staleAfterDays)}
        className="rounded-md bg-indigo-600 px-3 py-1 text-sm text-white hover:bg-indigo-700 disabled:opacity-50"
      >
        {saving ? "保存中…" : "保存"}
      </button>
      {saved && <span className="text-emerald-700">保存しました</span>}
      {error && <p className="w-full text-red-600">{error}</p>}
    </form>
  );
}
