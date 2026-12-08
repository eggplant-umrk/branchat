"use client";

// マージ依頼の画面で使うデータをまとめて読む（担当A）

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type {
  Branch,
  Json,
  MainHistory,
  MainItem,
  MainItemKind,
  MergeRequest,
  MergeRequestItem,
  MemberRole,
} from "@/lib/types/database";
import { toMergeError, type MemberName } from "./shared";
import { compareMergeItems } from "./itemOrder";
import { withYou } from "@/components/demo/youMark";
import type { TargetOption } from "./MergeItemForm";

export type MergeData = {
  branch: Branch;
  projectName: string;
  myRole: MemberRole;
  members: MemberName[];
  /** 決まったことの項目（選ぶ欄と、「変える」の行で前の値を出すのに使う） */
  targets: MergeTarget[];
  /** このブランチのマージ依頼（新しい順） */
  requests: MergeRequest[];
  /** 進行中（draft / open）のマージ依頼 */
  current: MergeRequest | null;
  items: MergeRequestItem[];
  /** マージ済みのマージ依頼ごとの、main に反映した項目（main_history） */
  reflected: Record<string, ReflectedItem[]>;
  /** 却下したマージ依頼ごとの項目（main には残らないので、merge_request_items をそのまま見せる） */
  rejectedItems: Record<string, MergeRequestItem[]>;
  /** 却下した人の名前（メンバーでなくなった人も含む。読めない人は入らない） */
  rejectedByNames: Record<string, string>;
  /** 進行中の反映のお願いを出した人（「営業（あなた）」・「AI セッション（名前）から」など。読めなければ null。第7周） */
  currentRequester: string | null;
};

/** 決まったことの項目：選ぶ欄に出す所と、「変える」の行で比べる今の値（第8周 H3） */
export type MergeTarget = TargetOption &
  Pick<MainItem, "body" | "assignee_id" | "due_date" | "ball_holder_id" | "next_review_date">;

/** マージで main に反映した 1 項目（main_history の 1 行から作る） */
export type ReflectedItem = {
  id: string;
  op: MainHistory["op"];
  mainItemId: string | null;
  title: string;
  kind: MainItemKind | null;
};

function readTitle(value: Json | null): string | null {
  if (value && typeof value === "object" && !Array.isArray(value) && typeof value.title === "string") return value.title;
  return null;
}

function readKind(value: Json | null): MainItemKind | null {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const kind = value.kind;
    if (kind === "decision" || kind === "task" || kind === "pending") return kind;
  }
  return null;
}

export function toReflectedItem(row: Pick<MainHistory, "id" | "op" | "main_item_id" | "before" | "after">): ReflectedItem {
  return {
    id: row.id,
    op: row.op,
    mainItemId: row.main_item_id,
    title: readTitle(row.after) ?? readTitle(row.before) ?? "（タイトル不明）",
    kind: readKind(row.after) ?? readKind(row.before),
  };
}

export type MergeDataState =
  | { status: "loading" }
  | { status: "not_found" }
  | { status: "error"; message: string }
  | { status: "ready"; data: MergeData };


async function loadMergeData(projectId: string, branchId: string, userId: string): Promise<MergeDataState> {
  const supabase = createClient();

  const { data: branch, error: branchError } = await supabase
    .from("branches")
    .select("*")
    .eq("id", branchId)
    .eq("project_id", projectId)
    .maybeSingle();
  if (branchError) {
    if (branchError.code === "22P02") return { status: "not_found" };
    return { status: "error", message: toMergeError(branchError) };
  }
  if (!branch) return { status: "not_found" };

  const [projectRes, membersRes, targetsRes, requestsRes] = await Promise.all([
    supabase.from("projects").select("name").eq("id", projectId).maybeSingle(),
    supabase.from("project_members").select("user_id, role").eq("project_id", projectId),
    supabase
      .from("main_items")
      .select("id, kind, title, status, body, assignee_id, due_date, ball_holder_id, next_review_date")
      .eq("project_id", projectId)
      .order("created_at", { ascending: true }),
    supabase
      .from("merge_requests")
      .select("*")
      .eq("branch_id", branchId)
      .order("created_at", { ascending: false }),
  ]);
  const firstError = projectRes.error ?? membersRes.error ?? targetsRes.error ?? requestsRes.error;
  if (firstError) return { status: "error", message: toMergeError(firstError) };
  if (!projectRes.data) return { status: "not_found" };

  const memberRows = membersRes.data ?? [];
  const me = memberRows.find((m) => m.user_id === userId);
  if (!me) return { status: "not_found" };

  const { data: profiles, error: profilesError } = await supabase
    .from("profiles")
    .select("id, display_name")
    .in(
      "id",
      memberRows.map((m) => m.user_id),
    );
  if (profilesError) return { status: "error", message: toMergeError(profilesError) };
  // デモの人（匿名ログイン）は、いまログインしている人の名前に「（あなた）」を付ける（2 人の表示名は役割の名前だけ。0031）
  const { data: auth } = await supabase.auth.getSession();
  const markMe = auth.session?.user.is_anonymous === true;
  const nameById = new Map(
    (profiles ?? []).map((p) => [
      p.id,
      p.display_name ? withYou(p.display_name, markMe && p.id === userId) : p.display_name,
    ]),
  );
  const members: MemberName[] = memberRows
    .map((m) => ({ user_id: m.user_id, role: m.role, display_name: nameById.get(m.user_id) || "（名前なし）" }))
    .sort((a, b) => a.display_name.localeCompare(b.display_name, "ja"));

  const requests = requestsRes.data ?? [];
  const current = requests.find((r) => r.status === "draft" || r.status === "open") ?? null;

  let items: MergeRequestItem[] = [];
  if (current) {
    const { data, error } = await supabase.from("merge_request_items").select("*").eq("merge_request_id", current.id);
    if (error) return { status: "error", message: toMergeError(error) };
    items = (data ?? []).sort(compareMergeItems);
  }

  const reflected: Record<string, ReflectedItem[]> = {};
  const mergedIds = requests.filter((r) => r.status === "merged").map((r) => r.id);
  if (mergedIds.length > 0) {
    const { data, error } = await supabase
      .from("main_history")
      .select("id, merge_request_id, main_item_id, op, before, after, created_at")
      .in("merge_request_id", mergedIds)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true });
    if (error) return { status: "error", message: toMergeError(error) };
    for (const row of data ?? []) {
      if (!row.merge_request_id) continue;
      (reflected[row.merge_request_id] ??= []).push(toReflectedItem(row));
    }
  }

  // 却下したマージ依頼の中身（担当L）：項目と、却下した人
  const rejectedItems: Record<string, MergeRequestItem[]> = {};
  const rejectedByNames: Record<string, string> = {};
  const rejected = requests.filter((r) => r.status === "rejected");
  if (rejected.length > 0) {
    const { data, error } = await supabase
      .from("merge_request_items")
      .select("*")
      .in(
        "merge_request_id",
        rejected.map((r) => r.id),
      );
    if (error) return { status: "error", message: toMergeError(error) };
    for (const row of (data ?? []).sort(compareMergeItems)) {
      (rejectedItems[row.merge_request_id] ??= []).push(row);
    }
    const rejecterIds = [
      ...new Set(rejected.map((r) => r.rejected_by).filter((id): id is string => !!id && !nameById.has(id))),
    ];
    for (const r of rejected) {
      if (r.rejected_by && nameById.has(r.rejected_by)) {
        rejectedByNames[r.rejected_by] = nameById.get(r.rejected_by) || "（名前なし）";
      }
    }
    if (rejecterIds.length > 0) {
      const { data: more, error: moreError } = await supabase
        .from("profiles")
        .select("id, display_name")
        .in("id", rejecterIds);
      if (moreError) return { status: "error", message: toMergeError(moreError) };
      for (const p of more ?? []) rejectedByNames[p.id] = p.display_name || "（名前なし）";
    }
  }

  // 進行中の反映のお願いを出した人：AI セッションから出したものはトークンの名前、それ以外はメンバーの名前
  let currentRequester: string | null = null;
  if (current?.agent_token_id) {
    const { data } = await supabase.from("agent_tokens").select("name").eq("id", current.agent_token_id).maybeSingle();
    currentRequester = `AI セッション（${data?.name ?? "名前なし"}）から`;
  } else if (current?.created_by) {
    currentRequester = nameById.get(current.created_by) || null;
  }

  return {
    status: "ready",
    data: {
      branch,
      projectName: projectRes.data.name,
      myRole: me.role,
      members,
      targets: targetsRes.data ?? [],
      requests,
      current,
      items,
      reflected,
      rejectedItems,
      rejectedByNames,
      currentRequester,
    },
  };
}

/** userId が決まってから読む。reload() で読み直す（読み直し中は前のデータを出したまま） */
export function useMergeData(projectId: string, branchId: string, userId: string | null | undefined) {
  const [state, setState] = useState<MergeDataState>({ status: "loading" });
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    loadMergeData(projectId, branchId, userId)
      .then((next) => {
        if (active) setState(next);
      })
      .catch((e: unknown) => {
        if (active) setState({ status: "error", message: toMergeError(e instanceof Error ? e : null) });
      });
    return () => {
      active = false;
    };
  }, [projectId, branchId, userId, version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { state, reload };
}
