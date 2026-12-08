// デモに入ったときの言葉のモード（第8周 F10）。
// 開発者の場面（dev）では、最初から git の言葉（エンジニアモード）で見せる。営業・PTA は今の言葉のまま。
// 人が表示名の ▾ で切り替えたら、それからはその人の選んだほうを守る（場面では変えない）。
// - branchchat:word-mode-chosen：人が切り替えたしるし
// - branchchat:word-mode-auto：dev の場面で自動でエンジニアモードにしたしるし（ほかの場面に入ったら戻すため）
// 判断の部分（wordModeOnEnter）は画面に依らないので単体テストで確かめる（tests/unit/demo-word-mode.test.ts）

import { writeWordMode } from "@/lib/words";
import type { DemoScene } from "@/lib/types/database";

export const WORD_MODE_CHOSEN_STORAGE_KEY = "branchchat:word-mode-chosen";
export const WORD_MODE_AUTO_STORAGE_KEY = "branchchat:word-mode-auto";

/**
 * デモに入ったときに、言葉のモードをどうするか。
 * - 人が切り替えたことがある：変えない（null）
 * - dev：エンジニアモード
 * - ほかの場面：前に dev で自動でエンジニアモードにしていたら今の言葉に戻す。そうでなければ変えない
 */
export function wordModeOnEnter(
  scene: DemoScene,
  state: { chosen: boolean; auto: boolean },
): "engineer" | "plain" | null {
  if (state.chosen) return null;
  if (scene === "dev") return "engineer";
  return state.auto ? "plain" : null;
}

function readFlag(key: string): boolean {
  try {
    return window.localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

function writeFlag(key: string, on: boolean): void {
  try {
    if (on) window.localStorage.setItem(key, "1");
    else window.localStorage.removeItem(key);
  } catch {
    // 覚えられないブラウザでは、入るたびに場面に合わせるだけ
  }
}

/** デモに入るとき（DemoEntry）に、場面に合わせて言葉のモードを決める */
export function applyDemoWordMode(scene: DemoScene): void {
  const next = wordModeOnEnter(scene, {
    chosen: readFlag(WORD_MODE_CHOSEN_STORAGE_KEY),
    auto: readFlag(WORD_MODE_AUTO_STORAGE_KEY),
  });
  if (next === null) return;
  writeWordMode(next);
  writeFlag(WORD_MODE_AUTO_STORAGE_KEY, next === "engineer");
}

/** 人が表示名の ▾ で切り替えたとき（UserMenu）に呼ぶ。これからは場面で変えない */
export function markWordModeChosen(): void {
  writeFlag(WORD_MODE_CHOSEN_STORAGE_KEY, true);
  writeFlag(WORD_MODE_AUTO_STORAGE_KEY, false);
}
