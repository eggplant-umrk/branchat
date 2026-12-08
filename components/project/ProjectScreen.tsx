"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { AgentTokensPanel } from "@/components/agent-tokens/AgentTokensPanel";
import { AgentHowTo } from "@/components/demo/AgentHowTo";
import { ChangesSincePanel } from "@/components/digest/ChangesSincePanel";
import { RequestsLink } from "@/components/requests/RequestsLink";
import { WaitingForMePanel } from "@/components/waiting/WaitingForMePanel";
import { notifyWaitingChanged } from "@/components/waiting/useWaitingList";
import { useUser } from "@/lib/supabase/hooks";
import { BranchPanel } from "./BranchPanel";
import { MainPanel } from "./MainPanel";
import { MembersPanel } from "./MembersPanel";
import { ProjectHeader } from "./ProjectHeader";
import { UnreadJump } from "./UnreadJump";
import { totalUnread } from "./unread";
import { useProjectData } from "./useProjectData";

// プロジェクト画面：左に main（決定事項・やること・保留事項）、右にブランチ一覧とメンバー
export function ProjectScreen() {
  const { projectId } = useParams<{ projectId: string }>();
  const user = useUser();
  const { state, reload } = useProjectData(projectId, user?.id);
  // main を直したら、自分待ちの一覧も読み直す
  const reloadAll = () => {
    reload();
    notifyWaitingChanged();
  };

  let content: ReactNode;
  if (user === null) {
    content = (
      <Notice>
        ログインしてください。
        <Link href="/login" className="ml-2 text-indigo-600 hover:underline">
          ログイン画面へ
        </Link>
      </Notice>
    );
  } else if (user === undefined || state.status === "loading") {
    content = <ProjectSkeleton />;
  } else if (state.status === "not_found") {
    content = (
      <Notice>
        見つからないか、権限がありません。
        <Link href="/projects" className="ml-2 text-indigo-600 hover:underline">
          プロジェクト一覧へ
        </Link>
      </Notice>
    );
  } else if (state.status === "error") {
    content = (
      <Notice>
        <span className="text-red-600">{state.message}</span>
        <button
          type="button"
          onClick={reload}
          className="ml-3 rounded-md border border-slate-300 px-2 py-1 text-sm text-slate-900 hover:bg-slate-50"
        >
          もう一度読み込む
        </button>
      </Notice>
    );
  } else {
    const { members, mainItems, branches, lastMessage, unread, now, events, project } = state.data;
    const isOwner = members.some((m) => m.user_id === user.id && m.role === "owner");
    content = (
      <div className="mx-auto max-w-7xl space-y-6 p-4 lg:p-6">
        {/* スマホの幅だけ：新しい発言があれば、下の話し合いの一覧へ移る 1 行 */}
        <UnreadJump count={totalUnread(branches, unread)} />
        {/* 朝に開いたとき最初に見る 2 つ（第2周）：前回から変わったことと、自分待ち */}
        <div className="grid gap-6 lg:grid-cols-2">
          <ChangesSincePanel projectId={projectId} />
          <WaitingForMePanel projectId={projectId} />
        </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <MainPanel
          projectId={projectId}
          userId={user.id}
          items={mainItems}
          members={members}
          now={now}
          onChanged={reloadAll}
        />
        {/* min-w-0：1 行で切る文字（truncate）の長さで、狭い画面の列が横に広がらないように */}
        <div className="min-w-0 space-y-6">
          <BranchPanel
            projectId={projectId}
            userId={user.id}
            branches={branches}
            mainItems={mainItems}
            lastMessage={lastMessage}
            unread={unread}
            now={now}
          />
          <RequestsLink projectId={projectId} />
          {/* 開発者の場面のデモだけ：AI のセッションから書き込む口（/api/agent/*）への入口を 1 行 */}
          {user.is_anonymous && project.demo_scene === "dev" && <AgentHowTo />}
          <MembersPanel
            projectId={projectId}
            userId={user.id}
            members={members}
            isOwner={isOwner}
            onAdded={reloadAll}
            events={events}
          />
          {/* AI からの書き込み用の鍵。最初は閉じた「管理する人の設定」の奥。作る・取り消すのは owner だけ。デモ（匿名ログイン）では鍵を作れないので出さない */}
          {!user.is_anonymous && <AgentTokensPanel projectId={projectId} isOwner={isOwner} />}
        </div>
      </div>
      </div>
    );
  }

  const projectName = state.status === "ready" ? state.data.project.name : undefined;

  return (
    <div className="min-h-dvh bg-slate-50 text-slate-900">
      <ProjectHeader projectName={projectName} />
      <main>{content}</main>
    </div>
  );
}

/** 読み込み中の骨組み：できあがりの画面と同じ並び（上に 2 枚、下に決まったことと話し合い）。動きを減らす設定の人には動かさない */
function ProjectSkeleton() {
  const card = "rounded-lg border border-slate-200 bg-white p-4";
  const lines = (n: number) =>
    Array.from({ length: n }, (_, i) => (
      <div key={i} className={`h-4 rounded bg-slate-200 ${i % 2 === 0 ? "w-4/5" : "w-3/5"}`} />
    ));
  return (
    <div
      aria-busy="true"
      aria-label="読み込み中"
      className="mx-auto max-w-7xl space-y-6 p-4 motion-safe:animate-pulse lg:p-6"
    >
      <div className="grid gap-6 lg:grid-cols-2">
        {[0, 1].map((i) => (
          <div key={i} className={`${card} space-y-3`}>
            <div className="h-5 w-1/3 rounded bg-slate-200" />
            {lines(2)}
          </div>
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className={`${card} space-y-3`}>
          <div className="h-5 w-1/4 rounded bg-slate-200" />
          {lines(5)}
        </div>
        <div className={`${card} space-y-3`}>
          <div className="h-5 w-1/3 rounded bg-slate-200" />
          {lines(3)}
        </div>
      </div>
    </div>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return <p className="p-6 text-sm text-slate-500">{children}</p>;
}
