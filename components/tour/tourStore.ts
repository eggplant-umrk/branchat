"use client";

// 使い方の案内の進み具合を、ブラウザ（localStorage）に覚える。
// localStorage が使えない（プライベートモードなど）ときは、このタブの中だけで覚える。
// 視点の切り替え（画面を読み込み直す）をはさんでも続きから出るよう、最後の歩みも「閉じる」まで覚えておく（第7周 T5）。
// 「終わった」になったら、いま入っているデモの場面を「最後まで終えた場面」に足す（入り直しても自動では出さない）

import { useMemo, useSyncExternalStore } from "react";
import {
  TOUR_STORAGE_KEY,
  applyTourEvent,
  parseTourState,
  sampleKindAt,
  type TourEvent,
  type TourState,
} from "./tourSteps";
import { tourSampleFor } from "./tourSamples";
import {
  DEMO_SCENE_STORAGE_KEY,
  TOUR_DONE_SCENES_STORAGE_KEY,
  addSeenScene,
  parseDemoScene,
  parseSeenScenes,
} from "@/components/demo/demoScene";
import type { DemoScene } from "@/lib/types/database";

const CHANGE_EVENT = "branchchat:tour-change";
const SERVER_SNAPSHOT = "server";
let memory: string | null = null;

function readRaw(): string | null {
  try {
    return window.localStorage.getItem(TOUR_STORAGE_KEY) ?? memory;
  } catch {
    return memory;
  }
}

/** 今の進み具合の文字列 */
function readSnapshot(): string | null {
  return readRaw();
}

export function readTourState(): TourState | null {
  return parseTourState(readSnapshot());
}

/** いま入っているデモの場面を「最後まで終えた場面」に足す（デモでなければ何もしない） */
function markSceneDone(): void {
  try {
    const raw = window.localStorage.getItem(DEMO_SCENE_STORAGE_KEY);
    if (!raw) return;
    const scene = parseDemoScene(raw);
    if (!scene) return;
    const done = parseSeenScenes(window.localStorage.getItem(TOUR_DONE_SCENES_STORAGE_KEY));
    window.localStorage.setItem(TOUR_DONE_SCENES_STORAGE_KEY, JSON.stringify(addSeenScene(done, scene)));
  } catch {
    // 覚えられないときは、次に入ったとき案内がまた出るだけ
  }
}

export function writeTourState(state: TourState): void {
  const raw = JSON.stringify(state);
  memory = raw;
  try {
    window.localStorage.setItem(TOUR_STORAGE_KEY, raw);
  } catch {
    // 覚えられなくても、このタブの中では memory で続ける
  }
  if (state.status === "done") markSceneDone();
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/** 実際の操作が終わったことを知らせる（今の歩みが待っている合図なら次へ進む）。知らせたあとの進み具合を返す */
export function notifyTour(event: TourEvent): TourState | null {
  const current = readTourState();
  const next = applyTourEvent(current, event);
  if (next && next !== current) writeTourState(next);
  return next;
}

function subscribe(onChange: () => void): () => void {
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === TOUR_STORAGE_KEY) onChange();
  };
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

/** 今の進み具合。サーバーでの描画中と、まだ覚えていないときは null */
export function useTourState(): { state: TourState | null; loaded: boolean } {
  // 文字列のまま比べる（毎回新しいオブジェクトを返すと描き直しが止まらない）
  const raw = useSyncExternalStore(subscribe, () => readSnapshot() ?? "", () => SERVER_SNAPSHOT);
  const loaded = raw !== SERVER_SNAPSHOT;
  const state = useMemo(() => (loaded && raw ? parseTourState(raw) : null), [loaded, raw]);
  return { state, loaded };
}

/** 覚えていた進み具合を消す（デモに入ったとき、まだ最後まで終えていない場面なら案内を最初から出すため） */
export function clearTourState(): void {
  memory = null;
  try {
    window.localStorage.removeItem(TOUR_STORAGE_KEY);
  } catch {
    // 消せなくても続ける
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/**
 * 自動では出さないようにする（最後まで終えた場面に入り直したとき）。
 * 「終わった」と覚える。ヘッダーの「使い方を見る」ではいつでも出せる
 */
export function quietTourState(): void {
  writeTourState({ status: "done" });
}

function readDemoSceneRaw(): string | null {
  try {
    return window.localStorage.getItem(DEMO_SCENE_STORAGE_KEY);
  } catch {
    return null;
  }
}

/** いま入っているデモの場面（覚えていなければ null。ふつうのアカウントも null） */
export function readTourScene(): DemoScene | null {
  const raw = typeof window === "undefined" ? null : readDemoSceneRaw();
  return raw ? parseDemoScene(raw) : null;
}

/**
 * 案内の歩みで入力欄にあらかじめ入れておく見本の文（題名は「話し合いを始める」、発言は「話す」の歩みのときだけ）。
 * 場面はデモに入ったときに覚えたもの（無ければ一般的な見本）。それ以外の歩みでは null
 */
export function useTourSample(kind: "title" | "message"): string | null {
  const { state } = useTourState();
  if (sampleKindAt(state) !== kind) return null;
  const raw = typeof window === "undefined" ? null : readDemoSceneRaw();
  const sample = tourSampleFor(raw ? parseDemoScene(raw) : null);
  return kind === "title" ? sample.title : sample.message;
}
