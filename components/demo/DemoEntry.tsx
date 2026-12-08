"use client";

// 「デモで入る」：Supabase の匿名ログイン → RPC create_demo_project() → そのプロジェクトの画面へ。
// すでに匿名でログインしていれば、ログインし直さずに自分のデモのプロジェクトへ（1 人 1 つまで）。
// ふつうのアカウントでログイン中の人は、デモに入らずに知らせるだけ（RPC も not_anonymous で断る）。
// 場面（/demo?scene=sales|pta|dev）：最初の画面のカードの「この場面で試す」から来る。知らない値は営業。
// - 場面を言わない（「デモで入る」）：持っているデモをそのまま開く。無ければ営業の見本
// - 場面を言う：同じ場面ならそのまま開き、違う場面なら古いデモを消して作り直す（DB の create_demo_project が決める）
// - reset=1（デモの帯の「入り直す」）：今の場面の見本を作り直す（新しく入ったのと同じ状態に）
// 使い方の案内は、その場面で最後まで終えていなければ、入るたびに最初から自動で出す（飛ばしただけでは消えたままにしない）。
// 最後まで終えた場面は、入り直しても自動では出さない（ヘッダーの「使い方を見る」ではいつでも出せる）
// 視点の切り替え（第7周）：営業・PTA では、反映のお願いを出す側の 2 人目を用意して同じプロジェクトに入れる（demoSessions.ts）。
// デモを作る・入り直すのは反映する側だけなので、2 人目でログインしていたら最初に反映する側へ戻す。
// 開く直前に、最初の視点（DEFAULT_PERSPECTIVE。第7周 T5 から出す側＝営業・役員）に切り替える
// 言葉のモード（第8周）：開発者の場面（dev）は最初からエンジニアモード。人が切り替えたあとは変えない（demoWordMode.ts）

import { Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { clearTourState, quietTourState } from "@/components/tour/tourStore";
import {
  DEMO_PROJECT_STORAGE_KEY,
  DEMO_SCENE_STORAGE_KEY,
  TOUR_DONE_SCENES_STORAGE_KEY,
  parseDemoReset,
  parseDemoScene,
  parseSeenScenes,
  tourOnEnter,
} from "./demoScene";
import { clearDemoSessions, ensureOwnerSession, preparePartner, readDemoSessions, switchPerspective } from "./demoSessions";
import { DEFAULT_PERSPECTIVE, needsPartner } from "./demoPerspective";
import { applyDemoWordMode } from "./demoWordMode";
import { Logo } from "@/components/site/Logo";
import type { DemoScene } from "@/lib/types/database";

type State =
  | { kind: "working" }
  | { kind: "normal_account" }
  | { kind: "error"; message: string };

/** デモの入口のエラーを日本語にする */
export function toDemoErrorMessage(message: string): string {
  if (/anonymous sign-ins are disabled|signups not allowed/i.test(message)) {
    return "いまはデモを使えない設定になっています。時間をおいてもう一度お試しください。";
  }
  if (/rate limit|too many/i.test(message)) {
    return "デモに入る人が多く、いまは入れません。少し時間をおいてもう一度お試しください。";
  }
  if (message.includes("Failed to fetch")) {
    return "サーバーにつながりません。通信の状態を確かめて、もう一度お試しください。";
  }
  return "デモの用意に失敗しました。もう一度お試しください。";
}

export function DemoEntry() {
  // useSearchParams は Suspense の内側で読む（cacheComponents のため）
  return (
    <Suspense
      fallback={
        <DemoShell>
          <Working />
        </DemoShell>
      }
    >
      <DemoEntryInner />
    </Suspense>
  );
}

function Working() {
  return (
    <div role="status" aria-live="polite" className="space-y-3">
      <div
        aria-hidden="true"
        className="mx-auto h-8 w-8 animate-spin rounded-full border-4 border-indigo-200 border-t-indigo-600"
      />
      <p className="font-bold">デモのプロジェクトを用意しています…</p>
      <p className="text-sm text-slate-500">見本のデータを入れています。数秒で開きます。</p>
    </div>
  );
}

function DemoShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-1 flex-col bg-slate-50 text-slate-900">
      <header className="flex h-14 items-center border-b border-slate-200 bg-white px-4">
        {/* 「/」は先読みしない：ログインした直後に先読みすると、proxy がログインしている人を /projects へ転送し、転送先の先読みが 404 になる。
            proxy には先読みの見出しが届かない（Next.js 16 が取り除く）ので、リンクの側で止める（第8周） */}
        <Link href="/" prefetch={false} className="flex items-center rounded hover:opacity-80">
          <Logo />
        </Link>
      </header>
      <main className="flex flex-1 items-center justify-center p-6">
        <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 text-center">{children}</div>
      </main>
    </div>
  );
}

function writeDemoProjectId(projectId: string): void {
  try {
    window.localStorage.setItem(DEMO_PROJECT_STORAGE_KEY, projectId);
  } catch {
    // 覚えられないときは、次に入ったとき案内が最初から出るだけ
  }
}

function readDoneScenes(): DemoScene[] {
  try {
    return parseSeenScenes(window.localStorage.getItem(TOUR_DONE_SCENES_STORAGE_KEY));
  } catch {
    return [];
  }
}

function writeDemoScene(scene: DemoScene): void {
  try {
    window.localStorage.setItem(DEMO_SCENE_STORAGE_KEY, scene);
  } catch {
    // 覚えられないときは、最後まで終えても次に入ったとき案内がまた出るだけ
  }
}

function DemoEntryInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const scene = parseDemoScene(searchParams.get("scene"));
  const reset = parseDemoReset(searchParams.get("reset"));
  const [state, setState] = useState<State>({ kind: "working" });
  // React の StrictMode で effect が 2 回走っても、匿名ログインは 1 回だけにする。
  // 開き終えたら下ろす：Next.js 16（cacheComponents）は前に開いた画面を隠して取っておき、
  // もう一度 /demo に来たときにそれを見せ直す。印が立ったままだと何もせず「用意しています…」で止まる
  const started = useRef(false);

  const enter = useCallback(async () => {
    setState({ kind: "working" });
    try {
      const supabase = createClient();
      // 2 人目（出す側）でログインしていたら、反映する側に戻す。戻せなければログアウトして入り直す
      if (!(await ensureOwnerSession(supabase))) {
        clearDemoSessions();
        await supabase.auth.signOut();
      }
      const { data: userData } = await supabase.auth.getUser();
      const user = userData.user;

      if (user && !user.is_anonymous) {
        setState({ kind: "normal_account" });
        return;
      }

      if (!user) {
        const { error } = await supabase.auth.signInAnonymously({
          options: { data: { display_name: "あなた（デモ）" } },
        });
        if (error) {
          setState({ kind: "error", message: toDemoErrorMessage(error.message) });
          return;
        }
      }

      // 入り直す：今の場面の見本を作り直す。それ以外：場面を言えばその場面、言わなければ持っているものを開く
      const callCreate = () =>
        reset
          ? supabase.rpc("reset_demo_project")
          : supabase.rpc("create_demo_project", scene ? { p_scene: scene } : {});
      let { data: projectId, error } = await callCreate();

      // 24 時間たってユーザーが片付けられていたら、ログインし直してもう 1 回だけ試す。
      // 2 人目（出す側）でログインしたまま、そのことを覚えていない（demo_partner。別のタブで同時に別の場面に入ったときなど）も同じ：
      // 2 人目はデモを作れないので、そのままだと「もう一度試す」を何度押しても抜け出せない（12/8 のレビュー）
      if (error?.message.includes("not_authenticated") || error?.message.includes("demo_partner")) {
        clearDemoSessions();
        await supabase.auth.signOut();
        const retry = await supabase.auth.signInAnonymously({
          options: { data: { display_name: "あなた（デモ）" } },
        });
        if (retry.error) {
          setState({ kind: "error", message: toDemoErrorMessage(retry.error.message) });
          return;
        }
        ({ data: projectId, error } = await callCreate());
      }

      if (error?.message.includes("not_anonymous")) {
        setState({ kind: "normal_account" });
        return;
      }
      if (error || !projectId) {
        setState({ kind: "error", message: toDemoErrorMessage(error?.message ?? "") });
        return;
      }

      // 開くデモの場面（入り直す・場面を言わないときは URL に無いので DB から読む。読めなければ URL の場面か営業）
      const { data: projectRow } = await supabase
        .from("projects")
        .select("demo_scene")
        .eq("id", projectId)
        .maybeSingle();
      const openedScene = parseDemoScene(projectRow?.demo_scene ?? null) ?? scene ?? "sales";
      // 出す側の 2 人目を用意する（できなくてもデモは開く。切り替えが出ないだけ）
      if (!(await preparePartner(supabase, projectId, openedScene))) {
        setState({ kind: "error", message: toDemoErrorMessage("") });
        return;
      }
      // 最初の視点が出す側なら、2 人目に切り替えて開く（切り替えられなければ反映する側のまま開く）
      if (DEFAULT_PERSPECTIVE === "member" && needsPartner(openedScene)) {
        const sessions = readDemoSessions();
        if (sessions.member && sessions.memberProjectId === projectId) await switchPerspective(supabase, "member");
      }
      writeDemoScene(openedScene);
      // 言葉のモード：開発者の場面は最初から git の言葉（人が切り替えたあとはその人の選んだほう）
      applyDemoWordMode(openedScene);
      if (tourOnEnter(readDoneScenes(), openedScene) === "restart") clearTourState();
      else quietTourState();
      writeDemoProjectId(projectId);
      started.current = false;
      router.replace(`/projects/${projectId}`);
      router.refresh();
    } catch (err) {
      setState({ kind: "error", message: toDemoErrorMessage(err instanceof Error ? err.message : "") });
    }
  }, [router, scene, reset]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void enter();
  }, [enter]);

  return (
    <DemoShell>
      {state.kind === "working" && <Working />}

      {state.kind === "normal_account" && (
        <div className="space-y-3">
          <p className="font-bold">いまはご自分のアカウントでログインしています</p>
          <p className="text-sm text-slate-500">
            デモは、ログアウトしてから最初の画面の「デモで入る」で試せます。
          </p>
          <Link
            href="/projects"
            className="inline-block rounded-md bg-indigo-600 px-4 py-2 text-sm font-bold text-white hover:bg-indigo-700"
          >
            プロジェクトの一覧へ
          </Link>
        </div>
      )}

      {state.kind === "error" && (
        <div className="space-y-3">
          <p role="alert" className="font-bold text-red-700">
            {state.message}
          </p>
          <div className="flex justify-center gap-3">
            <button
              type="button"
              onClick={() => void enter()}
              className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-bold text-white hover:bg-indigo-700"
            >
              もう一度試す
            </button>
            <Link href="/" prefetch={false} className="rounded-md px-4 py-2 text-sm text-slate-500 hover:text-slate-900">
              最初の画面へ
            </Link>
          </div>
        </div>
      )}
    </DemoShell>
  );
}
