"use client";

// 自分待ちの一覧を読む（RLS が効くブラウザのクライアントで）。
// WaitingForMePanel と WaitingCountBadge が使う。

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { toJapaneseError, useUser } from "@/lib/supabase/hooks";
import { buildWaitingList, type WaitingEntry, type WaitingInput } from "@/lib/waiting";

/** 番の人などが変わったときに投げるイベントの名前 */
export const WAITING_CHANGED_EVENT = "branchchat:waiting-changed";

/** 自分待ちの一覧を読み直させる（同じ画面にある一覧とバッジがすべて読み直す） */
export function notifyWaitingChanged(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(WAITING_CHANGED_EVENT));
}

export type WaitingState =
  | { status: "loading" }
  | { status: "signed_out" }
  | { status: "not_found" }
  | { status: "error"; message: string }
  | { status: "ready"; entries: WaitingEntry[]; isOwner: boolean; now: Date };

type LoadedState = Exclude<WaitingState, { status: "loading" } | { status: "signed_out" }>;

async function loadWaiting(projectId: string, userId: string): Promise<LoadedState> {
  const supabase = createClient();

  const [memberRes, itemsRes] = await Promise.all([
    supabase
      .from("project_members")
      .select("role")
      .eq("project_id", projectId)
      .eq("user_id", userId)
      .maybeSingle(),
    supabase
      .from("main_items")
      .select(
        "id, project_id, kind, title, status, ball_holder_id, assignee_id, next_review_date, due_date, updated_at, created_at",
      )
      .eq("project_id", projectId)
      // 番の人が自分か、担当が自分の「やること」（第8周 H1）
      .or(`ball_holder_id.eq.${userId},and(kind.eq.task,assignee_id.eq.${userId})`)
      .eq("status", "open"),
  ]);
  const firstError = memberRes.error ?? itemsRes.error;
  if (firstError) {
    // id が uuid の形でないときもエラーになるので「見つからない」として扱う
    if (firstError.code === "22P02") return { status: "not_found" };
    return { status: "error", message: toJapaneseError(firstError) };
  }
  if (!memberRes.data) return { status: "not_found" };

  const isOwner = memberRes.data.role === "owner";
  const items = itemsRes.data ?? [];
  const itemIds = items.map((i) => i.id);

  // 読む量を絞る：ブランチは自分待ちの項目から切ったものだけ（項目が 0 件なら読まない）。
  // マージ依頼は、owner ならこのプロジェクトの open のもの全部、owner でなければ自分が出した open のものだけを、
  // ブランチ（題名）をつないで読む（自分が出したものは、先に変わったかを確かめるため。第8周 H1）
  const requestQuery = supabase
    .from("merge_requests")
    .select("id, branch_id, status, created_at, opened_at, created_by, branches!inner(id, project_id, title), merge_request_items(op)")
    .eq("branches.project_id", projectId)
    .eq("status", "open");
  const [branchesRes, requestsRes] = await Promise.all([
    itemIds.length > 0
      ? supabase
          .from("branches")
          // parent_main_item_id・created_at・last_message_at・state は自分待ちの行の「ブランチあり」の印に使う
          .select("id, project_id, title, parent_main_item_id, created_at, last_message_at, state")
          .eq("project_id", projectId)
          .in("parent_main_item_id", itemIds)
      : Promise.resolve({ data: [], error: null }),
    isOwner ? requestQuery : requestQuery.eq("created_by", userId),
  ]);
  const loadError = branchesRes.error ?? requestsRes.error;
  if (loadError) return { status: "error", message: toJapaneseError(loadError) };

  const itemBranches: WaitingInput["branches"][number][] = branchesRes.data ?? [];
  const mergeRequests: WaitingInput["mergeRequests"][number][] = [];
  const branches = [...itemBranches];
  const branchIds = new Set(branches.map((b) => b.id));
  // 先に変わりうるもの（「変える」「終える」の行があるもの）だけを、あとで確かめる
  const toCheck: string[] = [];
  for (const r of requestsRes.data ?? []) {
    if (r.merge_request_items.some((i) => i.op !== "add")) toCheck.push(r.id);
    mergeRequests.push({
      id: r.id,
      branch_id: r.branch_id,
      status: r.status,
      created_at: r.created_at,
      opened_at: r.opened_at,
      created_by: r.created_by,
    });
    // マージ依頼の行の題名とプロジェクトの確認に使う（項目から切ったブランチと重なれば、そちらを残す）
    const b = r.branches;
    if (b && !branchIds.has(b.id)) {
      branchIds.add(b.id);
      branches.push({ id: b.id, project_id: b.project_id, title: b.title });
    }
  }

  // 自分が出したもの（owner なら、確かめる番の全部。第9周 K2）は、反映のお願いの画面のぶつかりの知らせと同じ関数で、先に変わったかを確かめる。
  // 読めなかったものは数えない（一覧そのものは出す）
  const changedSinceByRequest = new Map<string, string>();
  const changedResults = await Promise.all(
    toCheck.map((id) => supabase.rpc("merge_request_changed_since", { p_merge_request_id: id })),
  );
  toCheck.forEach((id, i) => {
    const rows = changedResults[i].data ?? [];
    if (changedResults[i].error || rows.length === 0) return;
    const first = rows.map((row) => row.changed_at).sort()[0];
    changedSinceByRequest.set(id, first);
  });

  // 描画中に時計を読まないため、読み込んだ時刻で日数を数える
  const now = new Date();
  const entries = buildWaitingList(
    {
      projectId,
      userId,
      isOwner,
      mainItems: items,
      mergeRequests,
      branches,
      changedSinceByRequest,
    },
    now,
  );
  return { status: "ready", entries, isOwner, now };
}

/** 自分待ちの一覧。reload() か notifyWaitingChanged() で読み直す（読み直し中は前の一覧を出したまま） */
export function useWaitingList(projectId: string) {
  const user = useUser();
  const userId = user?.id;
  // どのプロジェクト・どの人の結果かも覚えておき、切り替わったら「読み込み中」に戻す
  const [loaded, setLoaded] = useState<{ key: string; value: LoadedState } | null>(null);
  const [version, setVersion] = useState(0);
  const key = `${projectId}:${userId ?? ""}`;

  useEffect(() => {
    if (!userId) return;
    let active = true;
    const loadKey = `${projectId}:${userId}`;
    loadWaiting(projectId, userId)
      .then((next) => {
        if (active) setLoaded({ key: loadKey, value: next });
      })
      .catch((e: unknown) => {
        if (active) {
          setLoaded({
            key: loadKey,
            value: { status: "error", message: toJapaneseError(e instanceof Error ? e : null) },
          });
        }
      });
    return () => {
      active = false;
    };
  }, [projectId, userId, version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    window.addEventListener(WAITING_CHANGED_EVENT, reload);
    return () => window.removeEventListener(WAITING_CHANGED_EVENT, reload);
  }, [reload]);

  let state: WaitingState;
  if (user === null) state = { status: "signed_out" };
  else if (user === undefined || loaded === null || loaded.key !== key) state = { status: "loading" };
  else state = loaded.value;

  return { state, reload };
}
