// デモの場面（/demo?scene=sales|pta|dev）の読み方。画面に依らない部分だけ（単体テストで確かめる）。
// - scene が無い：null（持っているデモをそのまま開く。無ければ営業の見本で作る）
// - sales・pta・dev：その場面
// - 知らない値：sales
// - reset=1：今の場面の見本を作り直す（デモの帯の「入り直す」）

import { DEMO_SCENES, type DemoScene } from "@/lib/types/database";

export function parseDemoScene(raw: string | null | undefined): DemoScene | null {
  if (raw === null || raw === undefined) return null;
  return (DEMO_SCENES as readonly string[]).includes(raw) ? (raw as DemoScene) : "sales";
}

/** その場面のデモの入口の URL */
export function demoHref(scene: DemoScene): string {
  return `/demo?scene=${scene}`;
}

/** デモの帯の「入り直す」の行き先：今の場面の見本を作り直す */
export const DEMO_RESET_HREF = "/demo?reset=1";

/** reset=1 のときだけ作り直す */
export function parseDemoReset(raw: string | null | undefined): boolean {
  return raw === "1";
}

/** ブラウザに覚える「最後に開いたデモのプロジェクト」のキー（branchchat: で始める） */
export const DEMO_PROJECT_STORAGE_KEY = "branchchat:demo-project";

/** ブラウザに覚える「使い方の案内を最後まで終えた場面」のキー（branchchat: で始める） */
export const TOUR_DONE_SCENES_STORAGE_KEY = "branchchat:tour-done-scenes";

/** ブラウザに覚える「いま入っているデモの場面」のキー（案内を最後まで終えたとき、この場面を終えたと覚える） */
export const DEMO_SCENE_STORAGE_KEY = "branchchat:demo-scene";

/** 覚えていた場面の一覧を読む。読めないもの・知らない場面は捨てる */
export function parseSeenScenes(raw: string | null): DemoScene[] {
  if (!raw) return [];
  try {
    const value = JSON.parse(raw) as unknown;
    if (!Array.isArray(value)) return [];
    return DEMO_SCENES.filter((s) => value.includes(s));
  } catch {
    return [];
  }
}

/** 場面を一覧に足す（同じものは重ねない） */
export function addSeenScene(seen: readonly DemoScene[], scene: DemoScene): DemoScene[] {
  return seen.includes(scene) ? [...seen] : [...seen, scene];
}

/**
 * デモに入ったときの、使い方の案内の扱い（第6周 T4：持ち主が飛ばしたら二度と出ず、使い方が分からなかったため）。
 * - restart：この場面の案内をまだ最後まで終えていない（飛ばした・途中・初めて）。最初から自動で出す
 * - quiet：この場面の案内を最後まで終えた。自動では出さない（ヘッダーの「使い方を見る」ではいつでも出せる）
 */
export function tourOnEnter(doneScenes: readonly DemoScene[], scene: DemoScene): "restart" | "quiet" {
  return doneScenes.includes(scene) ? "quiet" : "restart";
}
