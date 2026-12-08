import "server-only";

// AI の設定を環境変数から読む。キーの値はここから外に出さない（有無だけを返す関数を用意）。

import type { AiProviderName } from "./types";

// 既定の provider は Claude（ユーザーの方針、2026-11-28）。Gemini の無料枠は予備で、切り替えは人が AI_PROVIDER で行う。
// モデル名は公式の資料で確かめた（2026-11-28）。
// gemini-2.5-flash は非推奨になり、2026-12-01 から gemini-3.5-flash-lite へ自動で振り替えられる
// （https://aistudio.google.com/docs/models）。そのため Gemini の既定は gemini-3.5-flash-lite にした。
// Claude の既定は安い Haiku 系の claude-haiku-5-5（claude-api の 2026-11-03 時点の料金表。日付を付けない名前）。
// 比べる相手は claude-sonnet-5-5（CLAUDE_MODEL で変えられる）。料金は lib/ai/pricing.ts
export const DEFAULT_PROVIDER: AiProviderName = "claude";
export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
export const DEFAULT_CLAUDE_MODEL = "claude-haiku-5-5";

/** アプリ側の 1 日（日本時間の 0 時で戻る、全員の合計）の AI の金額の上限（米ドル）。AI_DAILY_COST_LIMIT_USD が無い・正しくないとき */
export const DEFAULT_AI_DAILY_COST_LIMIT_USD = 10;

export type AiConfig = {
  provider: AiProviderName;
  fallback: boolean;
  geminiModel: string;
  claudeModel: string;
};

function readProvider(value: string | undefined): AiProviderName {
  const v = (value ?? "").trim().toLowerCase();
  if (v === "gemini") return "gemini";
  if (v === "claude") return "claude";
  return DEFAULT_PROVIDER;
}

export function getAiConfig(): AiConfig {
  return {
    provider: readProvider(process.env.AI_PROVIDER),
    fallback: (process.env.AI_FALLBACK ?? "").trim().toLowerCase() === "true",
    geminiModel: process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL,
    claudeModel: process.env.CLAUDE_MODEL?.trim() || DEFAULT_CLAUDE_MODEL,
  };
}

/** キーが設定されているか（値は返さない） */
export function hasApiKey(provider: AiProviderName): boolean {
  const key = provider === "gemini" ? process.env.GEMINI_API_KEY : process.env.ANTHROPIC_API_KEY;
  return typeof key === "string" && key.trim() !== "";
}

/** provider の中でだけ使う。呼んだ結果をログやレスポンスに出さないこと */
export function readApiKey(provider: AiProviderName): string | undefined {
  const key = provider === "gemini" ? process.env.GEMINI_API_KEY : process.env.ANTHROPIC_API_KEY;
  return key?.trim() || undefined;
}

/** 金額の上限の環境変数を読む共通の決まり：0 以上の数（小数可）はその金額。ほか（空・負・文字・無限）は既定 */
function readUsd(value: string | undefined, fallback: number): number {
  const text = (value ?? "").trim();
  if (!/^\d+(\.\d+)?$/.test(text)) return fallback;
  const n = Number(text);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * 環境変数 AI_DAILY_COST_LIMIT_USD を読む（米ドル、全員の合計、日本時間の 0 時で戻る）。
 * 0 は「AI を使わせない」。0 以上の数（小数可）はその金額。ほか（空・負・文字・無限）は既定の 10
 */
export function readDailyCostLimitUsd(value: string | undefined = process.env.AI_DAILY_COST_LIMIT_USD): number {
  return readUsd(value, DEFAULT_AI_DAILY_COST_LIMIT_USD);
}

// Claude で答えた分だけの上限（米ドル、全員の合計）。Claude の API の分はほかのハッカソンでも使うクレジットから出るので、
// branchat が使い切らないよう、全体の上限（AI_DAILY_COST_LIMIT_USD）とは別に、Claude の分だけでも止める。
// 1 か月は暦の月（日本時間の 1 日 0 時から）。Anthropic のワークスペースの上限も月ごとなのでそろえた
/** CLAUDE_DAILY_COST_LIMIT_USD が無い・正しくないとき（日本時間の 0 時から） */
export const DEFAULT_CLAUDE_DAILY_COST_LIMIT_USD = 0.5;
/** CLAUDE_MONTHLY_COST_LIMIT_USD が無い・正しくないとき（日本時間の 1 日 0 時から） */
export const DEFAULT_CLAUDE_MONTHLY_COST_LIMIT_USD = 5;

/** 環境変数 CLAUDE_DAILY_COST_LIMIT_USD を読む。0 は「Claude を使わない」。ほか（空・負・文字）は既定の 0.5 */
export function readClaudeDailyCostLimitUsd(
  value: string | undefined = process.env.CLAUDE_DAILY_COST_LIMIT_USD,
): number {
  return readUsd(value, DEFAULT_CLAUDE_DAILY_COST_LIMIT_USD);
}

/** 環境変数 CLAUDE_MONTHLY_COST_LIMIT_USD を読む。0 は「Claude を使わない」。ほか（空・負・文字）は既定の 5 */
export function readClaudeMonthlyCostLimitUsd(
  value: string | undefined = process.env.CLAUDE_MONTHLY_COST_LIMIT_USD,
): number {
  return readUsd(value, DEFAULT_CLAUDE_MONTHLY_COST_LIMIT_USD);
}
