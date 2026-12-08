"use client";

// 担当④：ブランチ画面（リアルタイムのチャット）

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { toJapaneseError, useUser } from "@/lib/supabase/hooks";
import type { Branch, Message } from "@/lib/types/database";
import { isClosedBranchState } from "@/components/meeting/meetingToDraft";
import { BranchHeader } from "./BranchHeader";
import { BranchInfo, type ParentItem } from "./BranchInfo";
import { DecideFromMessageDialog } from "./DecideFromMessageDialog";
import { DraftFromTalkButton } from "./DraftFromTalkButton";
import { MessageComposer } from "./MessageComposer";
import { MessageList } from "./MessageList";
import { useBranchMessages } from "./useBranchMessages";
import { markJustPlaced } from "@/components/project/justPlaced";
import { useWords } from "@/lib/useWords";

type ScreenState =
  | { status: "loading" }
  | { status: "not_found" }
  | { status: "error"; message: string }
  | {
      status: "ready";
      branch: Branch;
      projectName: string;
      /** デモのプロジェクトか（見本の発言の話し手の札を表示に使う） */
      isDemo: boolean;
      parent: ParentItem | null;
      /** 却下したマージ依頼の数（担当L） */
      rejectedCount: number;
      /** 管理する人の user_id（担当G：「決まったことにする」を出す人） */
      ownerIds: string[];
      /** 発言から決まったことに載せたもの（発言の id → 項目の id） */
      decided: Record<string, string>;
    };

export function BranchScreen() {
  const { projectId, branchId } = useParams<{ projectId: string; branchId: string }>();
  // ブランチを移ったら中の状態（一覧・購読・入力欄）をまるごと作り直す
  return <BranchView key={`${projectId}/${branchId}`} projectId={projectId} branchId={branchId} />;
}

function BranchView({ projectId, branchId }: { projectId: string; branchId: string }) {
  const user = useUser();
  const [screen, setScreen] = useState<ScreenState>({ status: "loading" });

  useEffect(() => {
    let active = true;

    const load = async (): Promise<ScreenState> => {
      const supabase = createClient();
      // RLS により、メンバーでないブランチは「行が無い」として返る
      const { data: branch, error } = await supabase
        .from("branches")
        .select("*")
        .eq("id", branchId)
        .eq("project_id", projectId)
        .maybeSingle();
      if (error) {
        // id が UUID の形でないときも「見つからない」扱いにする
        if (error.code === "22P02") return { status: "not_found" };
        return { status: "error", message: toJapaneseError(error) };
      }
      if (!branch) return { status: "not_found" };

      const [projectRes, parentRes, rejectedRes, ownersRes, decidedRes] = await Promise.all([
        supabase.from("projects").select("name, is_demo").eq("id", projectId).maybeSingle(),
        branch.parent_main_item_id
          ? supabase
              .from("main_items")
              .select("id, kind, title, status")
              .eq("id", branch.parent_main_item_id)
              .maybeSingle()
          : Promise.resolve({ data: null, error: null }),
        supabase
          .from("merge_requests")
          .select("id", { count: "exact", head: true })
          .eq("branch_id", branchId)
          .eq("status", "rejected"),
        supabase.from("project_members").select("user_id").eq("project_id", projectId).eq("role", "owner"),
        // 発言から決まったことに載せた記録（op = add で発言の id が入っている行）
        supabase
          .from("main_history")
          .select("source_message_id, main_item_id")
          .eq("project_id", projectId)
          .eq("op", "add")
          .not("source_message_id", "is", null),
      ]);
      if (projectRes.error) return { status: "error", message: toJapaneseError(projectRes.error) };
      if (!projectRes.data) return { status: "not_found" };

      return {
        status: "ready",
        branch,
        projectName: projectRes.data.name,
        isDemo: projectRes.data.is_demo === true,
        parent: parentRes.data ?? null,
        // 数えられなかったときはリンクを出さないだけにする（チャットは使える）
        rejectedCount: rejectedRes.error ? 0 : (rejectedRes.count ?? 0),
        // 読めなかったときはボタンを出さないだけにする（チャットは使える）
        ownerIds: ownersRes.error ? [] : (ownersRes.data ?? []).map((m) => m.user_id),
        decided: Object.fromEntries(
          (decidedRes.error ? [] : (decidedRes.data ?? []))
            .filter((h) => h.source_message_id && h.main_item_id)
            .map((h) => [h.source_message_id as string, h.main_item_id as string]),
        ),
      };
    };

    load()
      .then((next) => {
        if (active) setScreen(next);
      })
      .catch((e: unknown) => {
        if (active) setScreen({ status: "error", message: toJapaneseError(e instanceof Error ? e : null) });
      });

    return () => {
      active = false;
    };
  }, [projectId, branchId]);

  const ready = screen.status === "ready";
  const myUserId = user?.id ?? null;
  const { messages, names, agentNames, loadState, loadError, send } = useBranchMessages(branchId, ready, myUserId);
  const isOwner = ready && myUserId !== null && screen.ownerIds.includes(myUserId);
  const [deciding, setDeciding] = useState<Message | null>(null);
  const t = useWords();
  const closeDialog = useCallback(() => setDeciding(null), []);
  // 載せた直後の知らせ（3 秒ほどで消える）
  const [decidedToast, setDecidedToast] = useState(0);
  useEffect(() => {
    if (decidedToast === 0) return;
    const timer = window.setTimeout(() => setDecidedToast(0), 3500);
    return () => window.clearTimeout(timer);
  }, [decidedToast]);
  const handleDecided = useCallback((messageId: string, itemId: string) => {
    setDeciding(null);
    setDecidedToast((n) => n + 1);
    // プロジェクトの画面へ行ったとき、この項目を光らせる
    markJustPlaced(projectId, [itemId]);
    setScreen((prev) =>
      prev.status === "ready" ? { ...prev, decided: { ...prev.decided, [messageId]: itemId } } : prev,
    );
  }, [projectId]);

  // 発言の下に出すもの：載せた発言には項目へのリンク、まだなら（管理する人だけ）「決まったことにする」
  const renderActions = (m: Message) => {
    if (!ready) return null;
    const itemId = screen.decided[m.id];
    if (itemId) {
      return (
        <Link
          href={`/projects/${projectId}/items/${itemId}`}
          className="mt-1 inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-800 hover:border-emerald-300 hover:bg-emerald-100"
          data-testid="decided-link"
        >
          <span aria-hidden="true">✓</span>
          {t("決まったことに載っています")}
        </Link>
      );
    }
    if (!isOwner) return null;
    return (
      <button
        type="button"
        onClick={() => setDeciding(m)}
        className="mt-1 text-xs text-indigo-600 hover:text-indigo-700"
        data-testid="decide-button"
      >
        {t("決まったことにする")}
      </button>
    );
  };

  // 高さは画面に合わせる。使い方の吹き出しが画面の下にあるときは、その分（--tour-dock-h）だけ低くして、最後の発言と入力欄を隠させない
  return (
    <div
      data-tour-fixed-layout
      className="flex h-[calc(100dvh-var(--demo-banner-h,0px)-var(--tour-dock-h,0px))] flex-col bg-slate-50 text-slate-900"
    >
      <BranchHeader
        projectId={projectId}
        projectName={ready ? screen.projectName : null}
        branchTitle={ready ? screen.branch.title : null}
      />

      {screen.status === "loading" && <BranchSkeleton />}

      {screen.status === "not_found" && (
        <div className="mx-auto mt-12 w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 text-center">
          <p className="text-slate-900">見つからないか、権限がありません</p>
          <Link href="/projects" className="mt-4 inline-block text-sm text-indigo-600 hover:text-indigo-700">
            プロジェクト一覧へ戻る
          </Link>
        </div>
      )}

      {screen.status === "error" && (
        <div className="mx-auto mt-12 w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 text-center">
          <p role="alert" className="text-sm text-red-600">
            {t(screen.message)}
          </p>
        </div>
      )}

      {screen.status === "ready" && (
        <>
          <BranchInfo
            branch={screen.branch}
            parent={screen.parent}
            rejectedCount={screen.rejectedCount}
          />
          {/* AI の入口は「決まったことの下書きを作る」1 つだけ（議事録から来た話し合いも同じボタン）。 */}
          {/* 反映ずみ・終わった話し合いでは出さない（AI の回数を無駄に使わせない） */}
          {!isClosedBranchState(screen.branch.state) && (
            <DraftFromTalkButton projectId={projectId} branchId={branchId} origin={screen.branch.origin} />
          )}
          {loadState === "loading" && messages.length === 0 ? (
            <MessagesSkeleton />
          ) : loadState === "error" && messages.length === 0 ? (
            <p role="alert" className="flex-1 p-6 text-sm text-red-600">
              {loadError ?? "メッセージを読み込めませんでした。"}
            </p>
          ) : (
            <MessageList
              messages={messages}
              names={names}
              myUserId={myUserId}
              agentNames={agentNames}
              renderActions={renderActions}
              speakerTags={screen.isDemo}
            />
          )}
          {/* 反映ずみ・終わった話し合いでも送信欄は閉じない。そのことが分かる一文だけ上に添える（第8周） */}
          {isClosedBranchState(screen.branch.state) && (
            <p
              data-testid="closed-branch-note"
              className="shrink-0 border-t border-slate-200 bg-slate-50 px-4 py-2 text-center text-xs text-slate-500"
            >
              {t(
                screen.branch.state === "merged"
                  ? "この話し合いは反映ずみです。発言は書き込めますが、決まったことをさらに変えるときは新しい話し合いを始めてください。"
                  : "この話し合いは終わっています。発言は書き込めますが、決まったことを変えるときは新しい話し合いを始めてください。",
              )}
            </p>
          )}
          <MessageComposer onSend={send} disabled={!myUserId} />
          {decidedToast > 0 && (
            <div
              role="status"
              data-testid="decided-toast"
              className="fixed inset-x-0 top-16 z-40 mx-auto flex w-fit max-w-[calc(100%-2rem)] items-center gap-3 rounded-lg border border-emerald-200 bg-white px-4 py-2 text-sm text-slate-900 shadow-lg"
            >
              <span className="font-medium text-emerald-700">
                <span aria-hidden="true">✓ </span>{t("決まったことに載せました")}
              </span>
              <Link href={`/projects/${projectId}`} className="text-indigo-600 underline-offset-2 hover:text-indigo-700 hover:underline">
                一覧で見る
              </Link>
            </div>
          )}
          {deciding && (
            <DecideFromMessageDialog
              projectId={projectId}
              message={deciding}
              onClose={closeDialog}
              onDecided={handleDecided}
            />
          )}
        </>
      )}
    </div>
  );
}

/** 話し合いの画面の読み込み中の骨組み（動きを減らす設定の人には動かさない） */
function BranchSkeleton() {
  return (
    <div aria-busy="true" aria-label="読み込み中" className="flex flex-1 flex-col">
      <div className="space-y-2 border-b border-slate-200 bg-white px-4 py-3 motion-safe:animate-pulse">
        <div className="h-4 w-1/3 rounded bg-slate-200" />
        <div className="h-3 w-1/2 rounded bg-slate-200" />
      </div>
      <MessagesSkeleton />
    </div>
  );
}

/** 発言の一覧の骨組み */
function MessagesSkeleton() {
  return (
    <div aria-busy="true" aria-label="読み込み中" className="flex-1 px-4 py-4">
      <ul className="mx-auto flex max-w-3xl flex-col gap-4 motion-safe:animate-pulse">
        {["w-2/3", "w-1/2 self-end", "w-3/5", "w-2/5 self-end"].map((width, i) => (
          <li key={i} className={`flex flex-col gap-1 ${width}`}>
            <div className="h-3 w-16 rounded bg-slate-200" />
            <div className="h-10 rounded-lg bg-slate-200" />
          </li>
        ))}
      </ul>
    </div>
  );
}
