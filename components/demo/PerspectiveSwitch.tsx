"use client";

// ヘッダーの「視点：営業 ⇄ PM」（第7周。<UserMenu /> の中、使い方の「？」の左に 1 か所）。
// 押すと本当にそのアカウントに切り替わる（ブラウザに覚えた 2 つのセッションを入れ替えて、画面を読み込み直す）。
// 権限は本物どおり：出す側（member）は反映できない。名前は場面で変わる（営業 ⇄ PM、役員 ⇄ 会長）。
// 出すのは、デモの人で、切り替えのある場面（営業・PTA）で、2 人目を用意できたときだけ（dev には出さない）。
// 使い方の案内からは data-tour="perspective-switch" で指せる。

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useUser } from "@/lib/supabase/hooks";
import { useWords } from "@/lib/useWords";
import {
  DEMO_SESSIONS_EVENT,
  DEMO_SESSIONS_STORAGE_KEY,
  PERSPECTIVE_ROLE,
  canSwitch,
  currentPerspective,
  perspectiveLabels,
  perspectiveSummary,
  type DemoSessions,
  type Perspective,
} from "./demoPerspective";
import { readDemoSessions, switchPerspective } from "./demoSessions";
import { notifyTour } from "@/components/tour/tourStore";

/** ブラウザに覚えた 2 つのセッション（切り替え・入り直しで読み直す） */
function useDemoSessions(): DemoSessions | null {
  const [sessions, setSessions] = useState<DemoSessions | null>(null);
  useEffect(() => {
    const read = () => setSessions(readDemoSessions());
    read();
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === DEMO_SESSIONS_STORAGE_KEY) read();
    };
    window.addEventListener(DEMO_SESSIONS_EVENT, read);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(DEMO_SESSIONS_EVENT, read);
      window.removeEventListener("storage", onStorage);
    };
  }, []);
  return sessions;
}

export function PerspectiveSwitch({ userId }: { userId: string }) {
  const t = useWords();
  const sessions = useDemoSessions();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!sessions || !canSwitch(sessions, userId)) return null;
  const labels = perspectiveLabels(sessions.scene);
  const now = currentPerspective(sessions, userId);
  if (!labels || !now) return null;

  async function choose(target: Perspective) {
    if (target === now || busy) return;
    setBusy(true);
    setError(null);
    try {
      const ok = await switchPerspective(createClient(), target);
      if (ok) {
        // 使い方の案内：切り替えを待っている歩みなら次へ（読み込み直しても続きから出る）
        notifyTour(target === "owner" ? "switched-owner" : "switched-member");
        // 画面のデータ・リアルタイムの購読・ログイン中の人を、切り替えた人で読み直す
        window.location.reload();
        return;
      }
      setError("切り替えられませんでした。デモの帯の「入り直す」から入り直してください。");
    } catch {
      setError("切り替えられませんでした。通信の状態を確かめて、もう一度お試しください。");
    }
    setBusy(false);
  }

  // 説明の一行（PC・スマホで同じ言い方。第8周 F8）
  const summary = t(perspectiveSummary(labels));
  const order: Perspective[] = ["member", "owner"];
  return (
    <div className="flex flex-wrap items-center justify-end gap-1.5 sm:flex-nowrap" data-tour="perspective-switch" data-testid="perspective-switch">
      <span className="hidden text-xs text-slate-500 md:inline">視点</span>
      <div
        role="group"
        aria-label={`視点の切り替え（いまは${labels[now]}）`}
        className="flex shrink-0 rounded-md border border-slate-300 bg-white p-0.5"
      >
        {order.map((p) => {
          const selected = p === now;
          return (
            <button
              key={p}
              type="button"
              aria-pressed={selected}
              disabled={busy}
              title={summary}
              onClick={() => void choose(p)}
              className={`h-10 min-w-10 whitespace-nowrap rounded px-2 py-0.5 text-xs font-medium disabled:opacity-60 sm:h-8 sm:min-w-0 sm:px-2.5 ${
                selected ? "bg-indigo-600 text-white" : "text-slate-700 hover:bg-slate-100"
              }`}
            >
              {labels[p]}
            </button>
          );
        })}
      </div>
      <span role="status" aria-live="polite" className="sr-only">
        {busy ? "切り替えています" : `いまは${labels[now]}の視点（${t(PERSPECTIVE_ROLE[now])}）。${summary}`}
      </span>
      {error && (
        <span role="alert" className="max-w-[10rem] text-xs text-red-700">
          {error}
        </span>
      )}
    </div>
  );
}

/**
 * 上の帯のいちばん下に出す視点の説明の一行（第8周 F12）。
 * 前は title（指を乗せたとき）と読み上げだけで、画面には見えていなかった。PC・スマホとも小さな文字で 1 行見せる
 * （スマホは左寄せ、PC は視点のボタンの下に来るよう右寄せ）。
 * 視点の切り替えが出るとき（デモの人・営業か PTA・2 人目を用意できた）だけ出す
 */
export function PerspectiveSummaryLine() {
  const t = useWords();
  const user = useUser();
  const sessions = useDemoSessions();
  if (!user || user.is_anonymous !== true || !sessions || !canSwitch(sessions, user.id)) return null;
  const labels = perspectiveLabels(sessions.scene);
  if (!labels || !currentPerspective(sessions, user.id)) return null;
  return (
    <p
      data-testid="perspective-summary"
      className="-mt-0.5 truncate pb-1 text-[11px] leading-4 text-slate-500 sm:-mt-1.5 sm:text-right sm:text-xs"
    >
      {t(perspectiveSummary(labels))}
    </p>
  );
}
