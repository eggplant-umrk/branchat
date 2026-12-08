import "server-only";

// AI の共通の入口。Route Handler（app/api/...）からだけ呼ぶ。ブラウザのコードから import しない。
//
//   const { data } = await generateJson<{ items: string[] }>({ system, prompt, schema });
//
// AI_PROVIDER で claude / gemini を選ぶ（既定は claude。Gemini の無料枠は予備で、切り替えは人が環境変数で行う）。
// AI_FALLBACK=true で、かつ AI_PROVIDER=gemini と ANTHROPIC_API_KEY があるときだけ、Gemini が一時的なエラーで失敗したら
// Claude で 1 回だけ試す（Claude から Gemini への自動の切り替えは作らない）。同じ AI の再試行もしない（SDK の再試行も 0 回）。
// お金はアプリ側でも 1 日の上限で止める（lib/ai/handlers.ts、lib/ai/pricing.ts）。

import { getAiConfig, hasApiKey } from "./config";
import type { FetchLike } from "./http";
import { createClaudeProvider } from "./providers/claude";
import { createGeminiProvider } from "./providers/gemini";
import {
  AiProviderError,
  type AiProvider,
  type AiProviderName,
  type AiUsage,
  type GenerateJsonInput,
  type GenerateJsonResult,
} from "./types";

export type { AiProviderName, AiUsage, GenerateJsonInput, GenerateJsonResult, JsonSchema } from "./types";
export { AiProviderError } from "./types";

export type GenerateOptions = {
  /** テスト用の差し替え口（本番の Route Handler からは渡さない） */
  fetch?: FetchLike;
  /** テスト用の差し替え口（本番の Route Handler からは渡さない） */
  timeoutMs?: number;
  /** テスト用の差し替え口：1 つめの AI だけの制限時間（省略時は timeoutMs、それも無ければ primaryTimeoutMs の決まり） */
  primaryTimeoutMs?: number;
  /**
   * AI_FALLBACK で 2 つめの AI（Claude）を呼ぶ直前に呼ぶ。Route Handler はここで回数をもう 1 回分予約する。
   * 例外を投げれば 2 つめの AI は呼ばず、その例外をそのまま投げる（上限を超えていたときなど）
   */
  beforeFallback?: (provider: AiProviderName) => Promise<void>;
  /**
   * AI を 1 回呼び終わるたびに呼ぶ（成功でも失敗でも）。usage は応答から分かったトークン数（分からなければ null）。
   * Route Handler はここで金額を記録する。ここで投げた例外は無視する（AI の結果を優先する）
   */
  afterCall?: (call: { provider: AiProviderName; model: string; usage: AiUsage | null }) => Promise<void>;
};

/** 1 つの provider を呼び、終わったら afterCall に知らせる */
async function callProvider<T>(provider: AiProvider, input: GenerateJsonInput, options: GenerateOptions) {
  const notify = async (usage: AiUsage | null) => {
    try {
      await options.afterCall?.({ provider: provider.name, model: provider.model, usage });
    } catch {
      // 記録の失敗で AI の結果を捨てない（呼ぶ側が自分で記録の失敗を残す）
    }
  };
  try {
    const result = await provider.generateJson<T>(input);
    await notify(result.usage);
    return result;
  } catch (error) {
    await notify(error instanceof AiProviderError ? error.usage : null);
    throw error;
  }
}

export function getProvider(name: AiProviderName, options: GenerateOptions = {}): AiProvider {
  const config = getAiConfig();
  return name === "claude"
    ? createClaudeProvider(config.claudeModel, options)
    : createGeminiProvider(config.geminiModel, options);
}

/** 予備の Claude に回せるとき、Gemini を打ち切るまでの時間（ミリ秒）。60 秒待たせないため */
export const GEMINI_FALLBACK_TIMEOUT_MS = 20_000;

/**
 * 1 つめの AI の制限時間。予備の Claude に回せる Gemini だけ 20 秒で打ち切る（それ以外は各 provider の既定の 60 秒）。
 * override はテスト用の差し替え口
 */
export function primaryTimeoutMs(fallbackReady: boolean, override?: number): number | undefined {
  if (override !== undefined) return override;
  return fallbackReady ? GEMINI_FALLBACK_TIMEOUT_MS : undefined;
}

export async function generateJson<T>(
  input: GenerateJsonInput,
  options: GenerateOptions = {},
): Promise<GenerateJsonResult<T>> {
  const config = getAiConfig();
  const fallbackReady = config.fallback && config.provider === "gemini" && hasApiKey("claude");
  const primaryTimeout = primaryTimeoutMs(fallbackReady, options.primaryTimeoutMs ?? options.timeoutMs);
  const primary = getProvider(config.provider, primaryTimeout === undefined ? options : { ...options, timeoutMs: primaryTimeout });

  try {
    const { data, usage } = await callProvider<T>(primary, input, options);
    return { data, provider: primary.name, model: primary.model, usage };
  } catch (error) {
    const canFallback =
      config.fallback &&
      primary.name === "gemini" &&
      // Gemini の失敗はどの種類でも（キーが無い・429・5xx・時間切れ・モデル名の誤りなどの 4xx・答えの形の誤り）、
      // 予備の Claude で続ける（持ち主の決まり、2026-11-28）。Claude の分には別の上限がある（handlers.ts）
      error instanceof AiProviderError &&
      hasApiKey("claude");
    if (!canFallback) throw error;

    const secondary = getProvider("claude", options);
    // お金がかかる 2 回目の呼び出しも、呼ぶ前に数える（上限を超えていれば、ここで止まる）
    await options.beforeFallback?.(secondary.name);
    const { data, usage } = await callProvider<T>(secondary, input, options);
    return { data, provider: secondary.name, model: secondary.model, usage };
  }
}

/** health 用：いまの設定（キーは有無だけ） */
export function getAiStatus() {
  const config = getAiConfig();
  // generateJson の canFallback と同じ条件（AI_FALLBACK=true でも Claude のキーが無ければ切り替わらない）
  const fallbackToClaude = config.fallback && config.provider === "gemini" && hasApiKey("claude");
  return {
    provider: config.provider,
    model: config.provider === "claude" ? config.claudeModel : config.geminiModel,
    fallback: config.fallback,
    fallbackToClaude,
    claudeMayBeCalled: (config.provider === "claude" && hasApiKey("claude")) || fallbackToClaude,
    keys: {
      gemini: hasApiKey("gemini"),
      claude: hasApiKey("claude"),
    },
  };
}
