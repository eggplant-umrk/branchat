"use client";

// 画面の言葉の切り替え（エンジニアモード）の hook。対応表と言い換えは lib/words.ts。
// サーバーの描画と食い違わないよう、サーバーと読み込み直後の最初の描画は既定（plain）で描き、
// 描画のあとでブラウザに覚えたモードを読んで描き直す（useSyncExternalStore の getServerSnapshot）。
import { useCallback, useSyncExternalStore } from "react";
import { readWordMode, toWords, WORD_MODE_EVENT, WORD_MODE_STORAGE_KEY, writeWordMode, type WordMode } from "./words";

let current: WordMode | null = null;
const listeners = new Set<() => void>();
let attached = false;

function notify() {
  for (const l of listeners) l();
}

function onModeEvent(e: Event) {
  const detail = (e as CustomEvent<unknown>).detail;
  current = detail === "engineer" ? "engineer" : "plain";
  notify();
}

function onStorage(e: StorageEvent) {
  if (e.key !== null && e.key !== WORD_MODE_STORAGE_KEY) return;
  current = readWordMode();
  notify();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!attached) {
    attached = true;
    window.addEventListener(WORD_MODE_EVENT, onModeEvent);
    window.addEventListener("storage", onStorage);
  }
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): WordMode {
  if (current === null) current = readWordMode();
  return current;
}

function getServerSnapshot(): WordMode {
  return "plain";
}

/** 今のモードと、切り替える関数 */
export function useWordMode(): [WordMode, (mode: WordMode) => void] {
  const mode = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  return [mode, writeWordMode];
}

/** 画面の言葉を今のモードに言い換える関数（例：t("反映のお願い")） */
export function useWords(): (text: string) => string {
  const mode = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  return useCallback((text: string) => toWords(text, mode), [mode]);
}
