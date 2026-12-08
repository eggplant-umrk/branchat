"use client";

// 反映のお願いの画面で、ぶつかりと先に反映された変更を読む（第7周 PB）
// 読めなくても反映の画面は使えるので、エラーは小さく出すだけ（反映は止めない）

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  groupConflicts,
  toChangedSince,
  type ChangedSinceEntry,
  type ConflictGroup,
  type HistorySnapshot,
} from "./conflicts";
import type { MergeData } from "./useMergeData";

export type ReviewSignals = {
  conflicts: ConflictGroup[];
  changedSince: ChangedSinceEntry[];
  error: boolean;
};

const EMPTY: ReviewSignals = { conflicts: [], changedSince: [], error: false };

async function loadSignals(projectId: string, data: MergeData): Promise<ReviewSignals> {
  const current = data.current;
  if (!current) return EMPTY;
  const supabase = createClient();
  const [conflictRes, changedRes] = await Promise.all([
    supabase.rpc("merge_request_conflicts", { p_project_id: projectId }),
    supabase.rpc("merge_request_changed_since", { p_merge_request_id: current.id }),
  ]);
  if (conflictRes.error || changedRes.error) return { ...EMPTY, error: true };
  const conflictRows = conflictRes.data ?? [];
  const changedRows = changedRes.data ?? [];

  // 先に反映した反映のお願い → 話し合い
  const byIds = [...new Set(changedRows.map((r) => r.by_merge_request_id).filter((v): v is string => !!v))];
  const branchOfRequest = new Map<string, string>();
  if (byIds.length > 0) {
    const { data: rows, error } = await supabase.from("merge_requests").select("id, branch_id").in("id", byIds);
    if (error) return { ...EMPTY, error: true };
    for (const r of rows ?? []) branchOfRequest.set(r.id, r.branch_id);
  }
  const branchIds = [...new Set([...conflictRows.map((r) => r.branch_id), ...branchOfRequest.values()])];
  const branchTitles = new Map<string, string>([[data.branch.id, data.branch.title]]);
  if (branchIds.length > 0) {
    const { data: rows, error } = await supabase.from("branches").select("id, title").in("id", branchIds);
    if (error) return { ...EMPTY, error: true };
    for (const b of rows ?? []) branchTitles.set(b.id, b.title);
  }
  // 先に変わった記録の中身を読む（第8周 H3 で、取り消しの見分けに使っていた読み込みに前と後の中身を足した）
  // - どれが変更の取り消し（リバート）か（見出しと行で書き分けるため。読めなければ直接の変更として出す）
  // - 何が変わったか（黄色い囲みに「次に見直す日：… → …」を添えるため。読めなければ出さない）
  const revertHistoryIds = new Set<string>();
  const snapshots = new Map<string, HistorySnapshot>();
  const historyIds = [...new Set(changedRows.map((r) => r.history_id))];
  if (historyIds.length > 0) {
    const { data: rows } = await supabase
      .from("main_history")
      .select("id, reverts_history_id, before, after")
      .in("id", historyIds);
    for (const r of rows ?? []) {
      if (r.reverts_history_id) revertHistoryIds.add(r.id);
      snapshots.set(r.id, { before: r.before, after: r.after });
    }
  }
  const itemTitles = new Map(data.targets.map((t) => [t.id, t.title]));
  const branchTitleByRequest = new Map<string, string>();
  for (const [requestId, branchId] of branchOfRequest) {
    const title = branchTitles.get(branchId);
    if (title) branchTitleByRequest.set(requestId, title);
  }
  return {
    conflicts: groupConflicts(conflictRows, itemTitles, branchTitles, current.id),
    changedSince: toChangedSince(changedRows, itemTitles, branchTitleByRequest, revertHistoryIds, snapshots),
    error: false,
  };
}

/** data が読み直されるたびに読み直す */
export function useReviewSignals(projectId: string, data: MergeData): ReviewSignals {
  const [signals, setSignals] = useState<ReviewSignals>(EMPTY);
  useEffect(() => {
    let active = true;
    loadSignals(projectId, data)
      .then((next) => {
        if (active) setSignals(next);
      })
      .catch(() => {
        if (active) setSignals({ ...EMPTY, error: true });
      });
    return () => {
      active = false;
    };
  }, [projectId, data]);
  return data.current ? signals : EMPTY;
}
