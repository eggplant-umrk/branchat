"use client";

// main 項目の「番の人」を画面から変える小さな部品。
// メンバーと項目の今の値を自分で読み、変えたら RPC quick_update_main_item で ball_holder_id を変える
// （main_items は直接 UPDATE できない。変更は履歴に「手での変更」として残る）。
// 変えたあとは notifyWaitingChanged() で、同じ画面の自分待ちの一覧とバッジを読み直させる。

import { useEffect, useId, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { toJapaneseError } from "@/lib/supabase/hooks";
import { toQuickUpdateError } from "@/components/items/QuickActions";
import { notifyWaitingChanged } from "./useWaitingList";

type Props = {
  projectId: string;
  itemId: string;
  currentUserId: string | null;
  onChanged?: () => void;
};

type Option = { user_id: string; display_name: string };

type LoadState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; members: Option[]; holderId: string | null };

const NONE = "";

async function loadOptions(projectId: string, itemId: string): Promise<LoadState> {
  const supabase = createClient();
  const [itemRes, membersRes] = await Promise.all([
    supabase
      .from("main_items")
      .select("ball_holder_id")
      .eq("id", itemId)
      .eq("project_id", projectId)
      .maybeSingle(),
    supabase.from("project_members").select("user_id").eq("project_id", projectId),
  ]);
  const firstError = itemRes.error ?? membersRes.error;
  if (firstError) return { status: "error", message: toJapaneseError(firstError) };
  if (!itemRes.data) return { status: "error", message: "項目が見つからないか、権限がありません。" };

  const ids = (membersRes.data ?? []).map((m) => m.user_id);
  let nameById = new Map<string, string>();
  if (ids.length > 0) {
    const { data: profiles, error } = await supabase
      .from("profiles")
      .select("id, display_name")
      .in("id", ids);
    if (error) return { status: "error", message: toJapaneseError(error) };
    nameById = new Map((profiles ?? []).map((p) => [p.id, p.display_name]));
  }
  const members = ids
    .map((id) => ({ user_id: id, display_name: nameById.get(id) || "（名前なし）" }))
    .sort((a, b) => a.display_name.localeCompare(b.display_name, "ja"));

  return { status: "ready", members, holderId: itemRes.data.ball_holder_id };
}

export function BallHolderSelect({ projectId, itemId, currentUserId, onChanged }: Props) {
  const selectId = useId();
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    loadOptions(projectId, itemId)
      .then((next) => {
        if (active) setState(next);
      })
      .catch((e: unknown) => {
        if (active) setState({ status: "error", message: toJapaneseError(e instanceof Error ? e : null) });
      });
    return () => {
      active = false;
    };
  }, [projectId, itemId]);

  async function handleChange(value: string) {
    if (state.status !== "ready") return;
    const nextHolder = value === NONE ? null : value;
    if (nextHolder === state.holderId) return;
    setSaving(true);
    setSaveError(null);
    try {
      const supabase = createClient();
      const { error } = await supabase.rpc(
        "quick_update_main_item",
        nextHolder === null
          ? { p_item_id: itemId, p_clear_ball_holder: true }
          : { p_item_id: itemId, p_ball_holder_id: nextHolder },
      );
      if (error) {
        setSaveError(toQuickUpdateError(error));
        return;
      }
      setState({ ...state, holderId: nextHolder });
      notifyWaitingChanged();
      onChanged?.();
    } catch (e: unknown) {
      setSaveError(toQuickUpdateError(e instanceof Error ? e : null));
    } finally {
      setSaving(false);
    }
  }

  if (state.status === "loading") {
    return <span className="text-xs text-slate-500">番の人を読み込み中…</span>;
  }
  if (state.status === "error") {
    return <span className="text-xs text-red-600">{state.message}</span>;
  }

  // 自分を先頭に。今の持ち主がメンバーから外れていても、選択肢に残して見えるようにする
  const own = state.members.find((m) => m.user_id === currentUserId);
  const others = state.members.filter((m) => m.user_id !== currentUserId);
  const holderMissing =
    state.holderId !== null && !state.members.some((m) => m.user_id === state.holderId);

  return (
    <span className="inline-flex flex-wrap items-center gap-2 text-xs text-slate-500">
      <label htmlFor={selectId}>番の人</label>
      <select
        id={selectId}
        value={state.holderId ?? NONE}
        disabled={saving}
        onChange={(e) => void handleChange(e.target.value)}
        className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 disabled:opacity-60"
      >
        <option value={NONE}>（なし）</option>
        {own && <option value={own.user_id}>自分（{own.display_name}）</option>}
        {others.map((m) => (
          <option key={m.user_id} value={m.user_id}>
            {m.display_name}
          </option>
        ))}
        {holderMissing && state.holderId && (
          <option value={state.holderId}>（メンバーでない人）</option>
        )}
      </select>
      {saving && <span>保存中…</span>}
      {saveError && <span className="text-red-600">{saveError}</span>}
    </span>
  );
}
