import "server-only";

import Anthropic from "@anthropic-ai/sdk";
import { readApiKey } from "../config";
import { DEFAULT_TIMEOUT_MS, parseModelJson, type ProviderOptions } from "../http";
import { toClaudeSchema, validateJson } from "../schema";
import { AiProviderError, type AiProvider, type AiUsage, type GenerateJsonInput } from "../types";

// Claude の provider。公式の SDK（@anthropic-ai/sdk）の messages.create を使う。
// 決まった形の JSON は構造化出力（output_config.format の json_schema）で受け取る。
// 書き方は SDK の型（resources/messages/messages.d.ts の OutputConfig・JSONOutputFormat）で確かめた（SDK 1.14.0）：
//   output_config: { effort?: "low" | ... | "max", format?: { type: "json_schema", schema } }
// temperature は送らない（SDK が送る API バージョン 2026-10-21 では temperature を送ると 400 になるため）。
// 考える量は output_config.effort で絞る（"low"）。effort は考える過程を含む出力のトークン全体に効く。
// max_tokens は考える過程と答えを合わせた上限なので 16000 にする。
// maxRetries は 0：SDK は既定で 429・5xx などを 2 回まで黙って再試行するが、見えない再試行でお金を使わないため。
// エラーは SDK の型（Anthropic.RateLimitError など）で分ける。文言の比較はしない。

/** max_tokens。考える過程（adaptive thinking）のトークンもここに含まれるので、呼ぶ側がこれより小さくしても 16000 を下回らせない */
export const DEFAULT_CLAUDE_MAX_TOKENS = 16000;
/** 考える量（output_config.effort） */
export const CLAUDE_EFFORT = "low";

/** Messages API のリクエストの本文を作る（テストで形を確かめるために外へ出してある） */
export function buildClaudeRequest(model: string, input: GenerateJsonInput): Anthropic.MessageCreateParamsNonStreaming {
  return {
    model,
    max_tokens: Math.max(input.maxOutputTokens ?? 0, DEFAULT_CLAUDE_MAX_TOKENS),
    system: input.system,
    messages: [{ role: "user", content: input.prompt }],
    output_config: {
      effort: CLAUDE_EFFORT,
      format: { type: "json_schema", schema: toClaudeSchema(input.schema) },
    },
  };
}

/** 応答の usage を共通の形にする */
export function readClaudeUsage(message: { usage?: { input_tokens?: unknown; output_tokens?: unknown } | null }): AiUsage | null {
  const usage = message.usage;
  if (!usage || typeof usage.input_tokens !== "number" || typeof usage.output_tokens !== "number") return null;
  return { inputTokens: usage.input_tokens, outputTokens: usage.output_tokens };
}

type ClaudeMessageLike = {
  content?: { type?: unknown; text?: unknown }[] | null;
  stop_reason?: unknown;
};

/** 応答から JSON の文字列を取り出す。断られた・途中で切れたときは invalid_output（usage は記録用に付ける） */
export function readClaudeText(message: ClaudeMessageLike, usage: AiUsage | null = null): string {
  if (message.stop_reason === "refusal") {
    throw new AiProviderError("Claude が応答を断りました。", "claude", false, "invalid_output", usage);
  }
  if (message.stop_reason === "max_tokens") {
    throw new AiProviderError("Claude の応答が長すぎて途中で切れました。", "claude", false, "invalid_output", usage);
  }
  // thinking などのブロックは除き、text ブロックだけをつなぐ
  return (message.content ?? [])
    .filter((block) => block.type === "text" && typeof block.text === "string")
    .map((block) => block.text as string)
    .join("");
}

/**
 * SDK のエラーを AiProviderError に分ける（SDK の型で見分ける。文言は見ない）。
 * - 支出の上限の 429（EnforcedSpendLimitReachedError など）・402（PaymentRequiredError）・type が billing_error：credit_exhausted
 * - 429：rate_limited（retryable）
 * - 408・5xx・529・タイムアウト・接続できない：unavailable（retryable）
 * - ほか（400・401・403・404 など）：unknown
 */
export function classifyClaudeError(error: unknown): AiProviderError {
  if (error instanceof AiProviderError) return error;

  if (error instanceof Anthropic.APIConnectionTimeoutError) {
    return new AiProviderError("Claude の応答が時間内に返りませんでした。", "claude", true, "unavailable");
  }
  if (error instanceof Anthropic.APIUserAbortError || error instanceof Anthropic.APIConnectionError) {
    return new AiProviderError("Claude に接続できませんでした。", "claude", true, "unavailable");
  }
  // RateLimitError の子なので、先に見る
  if (error instanceof Anthropic.EnforcedSpendLimitReachedError || error instanceof Anthropic.ContractSpendLimitReachedError) {
    return new AiProviderError("Claude の組織の支出の上限に達しました。", "claude", false, "credit_exhausted");
  }
  if (error instanceof Anthropic.PaymentRequiredError || (error instanceof Anthropic.APIError && error.type === "billing_error")) {
    return new AiProviderError("Claude のクレジットが足りないか、支払いに問題があります。", "claude", false, "credit_exhausted");
  }
  if (error instanceof Anthropic.RateLimitError) {
    return new AiProviderError(
      "Claude が混み合っています（利用回数の上限）。しばらくしてからもう一度試してください。",
      "claude",
      true,
      "rate_limited",
    );
  }
  if (error instanceof Anthropic.InternalServerError || error instanceof Anthropic.RequestTimeoutError) {
    return new AiProviderError(`Claude が一時的に使えません（HTTP ${error.status}）。`, "claude", true, "unavailable");
  }
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
    return new AiProviderError(
      `Claude の API キーが正しくないか、権限がありません（HTTP ${error.status}）。`,
      "claude",
      false,
      "unknown",
    );
  }
  if (error instanceof Anthropic.APIError) {
    return new AiProviderError(
      `Claude へのリクエストが受け付けられませんでした（HTTP ${String(error.status)}）。`,
      "claude",
      false,
      "unknown",
    );
  }
  // 200 でも本文が JSON でない（途中の装置が HTML を返した など）
  return new AiProviderError("Claude の応答を読めませんでした。", "claude", true, "unavailable");
}

export function createClaudeProvider(model: string, options: ProviderOptions = {}): AiProvider {
  return {
    name: "claude",
    model,
    async generateJson<T>(input: GenerateJsonInput) {
      const apiKey = options.apiKey ?? readApiKey("claude");
      if (!apiKey) {
        throw new AiProviderError("Claude の API キーが設定されていません。", "claude", false, "missing_key");
      }

      const customFetch = options.fetch;
      const client = new Anthropic({
        apiKey,
        // 見えない再試行でお金を使わない
        maxRetries: 0,
        timeout: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
        ...(customFetch
          ? {
              fetch: (url: string | URL | Request, init?: RequestInit) =>
                customFetch(url instanceof Request ? url.url : String(url), init ?? {}),
            }
          : {}),
      });

      let message: Anthropic.Message;
      try {
        message = await client.messages.create(buildClaudeRequest(model, input));
      } catch (error) {
        throw classifyClaudeError(error);
      }

      // 200 でも本文が JSON でない（途中の装置が HTML を返した など）と、SDK は文字列を返す
      if (typeof message !== "object" || message === null || !Array.isArray(message.content)) {
        throw new AiProviderError("Claude の応答を読めませんでした。", "claude", true, "unavailable");
      }
      const usage = readClaudeUsage(message);
      let data: unknown;
      try {
        data = parseModelJson("claude", readClaudeText(message, usage));
      } catch (error) {
        if (error instanceof AiProviderError && error.usage === null) {
          throw new AiProviderError(error.message, error.provider, error.retryable, error.code, usage);
        }
        throw error;
      }
      const mismatch = validateJson(input.schema, data);
      if (mismatch) {
        throw new AiProviderError(
          `Claude の応答が決めた形に合いませんでした（${mismatch}）。`,
          "claude",
          false,
          "invalid_output",
          usage,
        );
      }
      return { data: data as T, usage };
    },
  };
}
