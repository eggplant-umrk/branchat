"use client";

// デモの人（匿名ログイン）にだけ、画面のいちばん上に 1 行で「デモです（24 時間で消えます）」と出す。
// ヘッダーや本文に重ならないように、浮かせずに並びの中に置く（高さ 24px。狭い画面は「入り直す」を押しやすいよう 40px）。
// 高さぴったりの画面（チャット）は、この高さを --demo-banner-h で受け取って、その分だけ低くする。
// 「入り直す」は /demo?reset=1 へ。今の場面の見本を作り直す（新しく入ったのと同じ状態に）。
// 前の /demo の画面の続きにならないように、Link ではなくふつうのリンクで開き直す。

import { useEffect, useSyncExternalStore } from "react";
import { useUser } from "@/lib/supabase/hooks";
import { DEMO_RESET_HREF } from "./demoScene";

const BANNER_HEIGHT = "24px";
/** 狭い画面（幅 640 未満）の高さ。「入り直す」を指で押しやすい高さにする（第8周：48×16 で押しにくかった） */
const BANNER_HEIGHT_NARROW = "40px";

const NARROW_QUERY = "(max-width: 639.98px)";
function subscribeNarrow(onChange: () => void): () => void {
  const mq = window.matchMedia(NARROW_QUERY);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}
function useIsNarrow(): boolean {
  return useSyncExternalStore(
    subscribeNarrow,
    () => window.matchMedia(NARROW_QUERY).matches,
    () => false,
  );
}

export function DemoBanner() {
  const user = useUser();
  const show = user?.is_anonymous === true;
  const height = useIsNarrow() ? BANNER_HEIGHT_NARROW : BANNER_HEIGHT;

  useEffect(() => {
    if (!show) return;
    const root = document.documentElement;
    root.style.setProperty("--demo-banner-h", height);
    return () => {
      root.style.removeProperty("--demo-banner-h");
    };
  }, [show, height]);

  if (!show) return null;

  return (
    <div
      data-testid="demo-banner"
      style={{ height }}
      className="flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap bg-amber-100 px-4 text-xs text-amber-900"
    >
      デモです（24 時間で消えます）
      <a href={DEMO_RESET_HREF} className="flex h-10 items-center px-2 underline hover:text-amber-700 sm:h-6 sm:px-0">
        入り直す
      </a>
    </div>
  );
}
