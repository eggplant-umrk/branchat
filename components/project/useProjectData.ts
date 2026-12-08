"use client";

// プロジェクト画面で使うデータ（プロジェクト・メンバー・main 項目・ブランチ）をまとめて読む。

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { toJapaneseError } from "@/lib/supabase/hooks";
import { branchReadsSettled } from "@/components/branch/branchRead";
import { firstBranch } from "./branchOrder";
import { lastMessageLine } from "./lastMessage";
import { unreadByBranch } from "./unread";
import type { Branch, MainItem, MemberRole, Project, ProjectEvent } from "@/lib/types/database";

export type MemberWithProfile = {
  user_id: string;
  role: MemberRole;
  display_name: string;
};

export type ProjectData = {
  project: Project;
  members: MemberWithProfile[];
  mainItems: MainItem[];
  branches: Branch[];
  /** 一覧の 1 つ目の話し合いの最後の発言（発言が無い・読めないときは null） */
  lastMessage: LastMessage | null;
  /** 話し合いの id → 自分でない人の新しい発言の数（無い話し合いは入らない） */
  unread: Record<string, number>;
  /** 読み込んだ時刻。放置・見直し日の判定はこの時刻で行う（描画中に時計を読まないため） */
  now: Date;
  /** プロジェクトの出来事（owner の自動の付け替えなど。新しい順に数件。担当L） */
  events: ProjectEventView[];
};

/** 最後の発言の 1 行（「話し手：中身」）と、その話し合い */
export type LastMessage = { branchId: string; line: string };

/** 画面に出すプロジェクトの出来事。userName は名前が読めなければ null（userId も null なら退会した人） */
export type ProjectEventView = Pick<ProjectEvent, "id" | "kind" | "user_id" | "created_at"> & {
  userName: string | null;
};

const EVENTS_LIMIT = 5;

export type ProjectDataState =
  | { status: "loading" }
  | { status: "not_found" }
  | { status: "error"; message: string }
  | { status: "ready"; data: ProjectData };

/** 話し合いの最後の発言を 1 件だけ読む。補足の 1 行なので、読めなくても画面のエラーにはしない */
async function loadLastMessage(
  branch: Branch | null,
  isDemo: boolean,
): Promise<LastMessage | null> {
  if (!branch?.last_message_at) return null;
  const supabase = createClient();
  const { data: message } = await supabase
    .from("messages")
    .select("user_id, body, agent_token_id")
    .eq("branch_id", branch.id)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!message) return null;

  const [profileRes, agentRes] = await Promise.all([
    message.user_id
      ? supabase.from("profiles").select("display_name").eq("id", message.user_id).maybeSingle()
      : null,
    // ハッシュの列は読めないので、列を選んで読む
    message.agent_token_id
      ? supabase.from("agent_tokens").select("name").eq("id", message.agent_token_id).maybeSingle()
      : null,
  ]);
  // 名前が読めないときは「話し手：」を正しく書けないので出さない
  if (profileRes?.error || agentRes?.error) return null;
  // プロジェクトを抜けた人の profile は RLS で見えない
  const profile = profileRes?.data;
  return {
    branchId: branch.id,
    line: lastMessageLine({
      body: message.body,
      personName: message.user_id ? (profile ? profile.display_name || "（名前なし）" : "（退出したメンバー）") : null,
      agentName: message.agent_token_id ? agentRes?.data?.name || "名前なし" : null,
      isDemo,
    }),
  };
}

/** 話し合いごとの新しい発言の数を 1 回で読む。補足の印なので、読めなくても画面のエラーにはしない（印が出ないだけ） */
async function loadUnread(projectId: string): Promise<Record<string, number>> {
  try {
    // 話し合いの画面から戻った直後：付けている途中の「読んだ」印が終わってから数える
    await branchReadsSettled();
    const { data } = await createClient().rpc("branch_unread_counts", { p_project_id: projectId });
    return unreadByBranch(data);
  } catch {
    return {};
  }
}

async function loadProjectData(projectId: string, userId: string): Promise<ProjectDataState> {
  const supabase = createClient();

  const { data: project, error: projectError } = await supabase
    .from("projects")
    .select("*")
    .eq("id", projectId)
    .maybeSingle();
  // id が uuid の形でないときもエラーになるので「見つからない」として扱う
  if (projectError) {
    if (projectError.code === "22P02") return { status: "not_found" };
    return { status: "error", message: toJapaneseError(projectError) };
  }
  if (!project) return { status: "not_found" };

  const [membersRes, itemsRes, branchesRes, eventsRes, unread] = await Promise.all([
    supabase.from("project_members").select("user_id, role").eq("project_id", projectId),
    supabase
      .from("main_items")
      .select("*")
      .eq("project_id", projectId)
      .order("created_at", { ascending: true }),
    supabase.from("branches").select("*").eq("project_id", projectId),
    supabase
      .from("project_events")
      .select("id, kind, user_id, created_at")
      .eq("project_id", projectId)
      .order("created_at", { ascending: false })
      .limit(EVENTS_LIMIT),
    loadUnread(projectId),
  ]);
  const firstError = membersRes.error ?? itemsRes.error ?? branchesRes.error ?? eventsRes.error;
  if (firstError) return { status: "error", message: toJapaneseError(firstError) };

  const memberRows = membersRes.data ?? [];
  // 作った人でもメンバーでなければ見せない
  if (!memberRows.some((m) => m.user_id === userId)) return { status: "not_found" };

  const eventRows = eventsRes.data ?? [];
  // 出来事に出てくる人（もうメンバーでない人もいる）も名前を引く
  const ids = [
    ...new Set([
      ...memberRows.map((m) => m.user_id),
      ...eventRows.map((e) => e.user_id).filter((id): id is string => !!id),
    ]),
  ];
  const branches = branchesRes.data ?? [];
  const now = new Date();
  const [{ data: profiles, error: profilesError }, lastMessage] = await Promise.all([
    supabase.from("profiles").select("id, display_name").in("id", ids),
    loadLastMessage(firstBranch(branches, now), project.is_demo === true).catch(() => null),
  ]);
  if (profilesError) return { status: "error", message: toJapaneseError(profilesError) };
  const nameById = new Map((profiles ?? []).map((p) => [p.id, p.display_name]));

  const members: MemberWithProfile[] = memberRows
    .map((m) => ({
      user_id: m.user_id,
      role: m.role,
      display_name: nameById.get(m.user_id) || "（名前なし）",
    }))
    .sort((a, b) => {
      if (a.role !== b.role) return a.role === "owner" ? -1 : 1;
      return a.display_name.localeCompare(b.display_name, "ja");
    });

  return {
    status: "ready",
    data: {
      project,
      members,
      mainItems: itemsRes.data ?? [],
      branches,
      lastMessage,
      unread,
      now,
      events: eventRows.map((e) => ({
        ...e,
        userName: e.user_id ? nameById.get(e.user_id) || null : null,
      })),
    },
  };
}

/** userId が決まってから読む。reload() で読み直す（読み直し中は前のデータを出したまま） */
export function useProjectData(projectId: string, userId: string | null | undefined) {
  const [state, setState] = useState<ProjectDataState>({ status: "loading" });
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    loadProjectData(projectId, userId)
      .then((next) => {
        if (active) setState(next);
      })
      .catch((e: unknown) => {
        if (active) {
          setState({ status: "error", message: toJapaneseError(e instanceof Error ? e : null) });
        }
      });
    return () => {
      active = false;
    };
  }, [projectId, userId, version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);

  return { state, reload };
}
