// 動画全体の決まり（大きさ・速さ・色・場面の長さ）

export const FPS = 30;
export const WIDTH = 1920;
export const HEIGHT = 1080;

/** アプリと同じ色（Tailwind の値） */
export const COLOR = {
  indigo: "#4f46e5", // indigo-600（強調・主ボタン）
  indigoDark: "#4338ca", // indigo-700
  indigoSoft: "#eef2ff", // indigo-50
  bg: "#f8fafc", // slate-50（背景）
  text: "#0f172a", // slate-900（文字）
  sub: "#64748b", // slate-500（補足）
  border: "#e2e8f0", // slate-200（カードの線）
  input: "#cbd5e1", // slate-300（入力欄の線）
  amber: "#d97706",
  emerald: "#059669",
} as const;

const s = (sec: number) => Math.round(sec * FPS);

/** 場面の長さ（フレーム）。合わせて 85 秒（90 秒以内） */
export const DURATION = {
  problem: s(10),
  talk: s(9),
  draft: s(18),
  confirm: s(10),
  list: s(9),
  words: s(9),
  stack: s(10),
  community: s(5),
  ending: s(5),
} as const;

export const TOTAL_FRAMES = Object.values(DURATION).reduce((a, b) => a + b, 0);
