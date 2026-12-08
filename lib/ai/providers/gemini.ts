import "server-only";

import { DEFAULT_GEMINI_MODEL, readApiKey } from "../config";
import { parseModelJson, postJson, type ProviderOptions } from "../http";
import { toGeminiSchema, validateJson } from "../schema";
import { AiProviderError, type AiProvider, type AiUsage, type GenerateJsonInput } from "../types";

// Gemini の provider。REST の models.generateContent を fetch で呼ぶ（SDK は使わない）。
// 決まった形の JSON は generationConfig の responseMimeType=application/json と responseSchema で受け取る。
// 資料：https://aistudio.google.com/api-reference/generate-content/generate-content（2026-11-28 に確認）
// キーは URL ではなくヘッダー（x-goog-api-key）で渡す（URL はログに残りやすいため）。

export const GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta";

type GeminiPart = { text?: unknown; thought?: unknown };
type GeminiResponse = {
  candidates?: { content?: { parts?: GeminiPart[] }; finishReason?: unknown }[];
  promptFeedback?: { blockReason?: unknown };
  usageMetadata?: { promptTokenCount?: unknown; candidatesTokenCount?: unknown; thoughtsTokenCount?: unknown };
};

function tokenCount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0;
}

/**
 * usageMetadata を共通の形にする。出力は答え（candidatesTokenCount）と考えた分（thoughtsTokenCount）の合計
 * （考えた分も出力として請求される）。usageMetadata が無ければ null
 */
export function readGeminiUsage(body: unknown): AiUsage | null {
  const meta = ((body ?? {}) as GeminiResponse).usageMetadata;
  if (!meta || typeof meta !== "object") return null;
  return {
    inputTokens: tokenCount(meta.promptTokenCount),
    outputTokens: tokenCount(meta.candidatesTokenCount) + tokenCount(meta.thoughtsTokenCount),
  };
}

/**
 * 考える量（generationConfig.thinkingConfig.thinkingLevel）。資料（2026-11-28 に確認）：
 *   https://aistudio.google.com/api-reference/generate-content/generate-content
 *     thinkingConfig { includeThoughts, thinkingBudget, thinkingLevel }。
 *     thinkingLevel は MINIMAL / LOW / MEDIUM / HIGH / XHIGH。Gemini 3 以降向けで、それより前のモデルに送るとエラー
 *   https://aistudio.google.com/docs/thinking
 *     MINIMAL が使えるのは gemini-3.5-flash-lite・gemini-3.1-flash-lite・gemini-3.6-flash・gemini-3-flash-preview など
 *     （Gemini 4 と gemini-3.8-flash は不可）。LOW はほぼすべての Gemini 3 以降で使える
 * いちばん小さい値を選ぶ。Gemini 2.x は thinkingLevel を送るとエラーになるので送らない（モデルの既定のまま）。
 * 返り値が undefined なら thinkingConfig を送らない。
 */
export function geminiThinkingLevel(model: string): "MINIMAL" | "LOW" | undefined {
  const m = model.trim().toLowerCase();
  if (/^gemini-[12](\.|-)/.test(m)) return undefined;
  if (m.includes("flash-lite") || /^gemini-3(\.6)?-flash/.test(m)) return "MINIMAL";
  return "LOW";
}

/** generateContent のリクエストの本文を作る（テストで形を確かめるために外へ出してある） */
export function buildGeminiRequest(input: GenerateJsonInput, model: string = DEFAULT_GEMINI_MODEL): Record<string, unknown> {
  const generationConfig: Record<string, unknown> = {
    responseMimeType: "application/json",
    responseSchema: toGeminiSchema(input.schema),
  };
  const thinkingLevel = geminiThinkingLevel(model);
  if (thinkingLevel) generationConfig.thinkingConfig = { thinkingLevel };
  // temperature は新しいモデル（3.6 Flash 以降）では無視されるが、送っても害はない
  if (input.temperature !== undefined) generationConfig.temperature = input.temperature;
  if (input.maxOutputTokens !== undefined) generationConfig.maxOutputTokens = input.maxOutputTokens;

  return {
    systemInstruction: { parts: [{ text: input.system }] },
    contents: [{ role: "user", parts: [{ text: input.prompt }] }],
    generationConfig,
  };
}

/** 応答から JSON の文字列を取り出す。止められた・途中で切れたときは invalid_output */
export function readGeminiText(body: unknown): string {
  const response = (body ?? {}) as GeminiResponse;
  if (response.promptFeedback?.blockReason) {
    throw new AiProviderError("Gemini が入力を受け付けませんでした（安全上の理由）。", "gemini", false, "invalid_output");
  }
  const candidate = response.candidates?.[0];
  if (!candidate) {
    throw new AiProviderError("Gemini の応答に候補がありませんでした。", "gemini", false, "invalid_output");
  }
  const finishReason = candidate.finishReason;
  if (finishReason === "MAX_TOKENS") {
    throw new AiProviderError("Gemini の応答が長すぎて途中で切れました。", "gemini", false, "invalid_output");
  }
  if (finishReason !== undefined && finishReason !== "STOP") {
    throw new AiProviderError("Gemini が応答を途中で止めました。", "gemini", false, "invalid_output");
  }
  // 考えた過程（thought: true）の部分は除く
  return (candidate.content?.parts ?? [])
    .filter((part) => part.thought !== true && typeof part.text === "string")
    .map((part) => part.text as string)
    .join("");
}

export function createGeminiProvider(model: string, options: ProviderOptions = {}): AiProvider {
  return {
    name: "gemini",
    model,
    async generateJson<T>(input: GenerateJsonInput) {
      const apiKey = options.apiKey ?? readApiKey("gemini");
      if (!apiKey) {
        throw new AiProviderError("Gemini の API キーが設定されていません。", "gemini", false, "missing_key");
      }

      const url = `${GEMINI_BASE_URL}/models/${encodeURIComponent(model)}:generateContent`;
      const body = await postJson("gemini", url, { "x-goog-api-key": apiKey }, buildGeminiRequest(input, model), options);

      const usage = readGeminiUsage(body);
      let data: unknown;
      try {
        data = parseModelJson("gemini", readGeminiText(body));
      } catch (error) {
        // 応答は返った（お金はかかりうる）ので、記録用に usage を付けて投げ直す
        if (error instanceof AiProviderError && error.usage === null) {
          throw new AiProviderError(error.message, error.provider, error.retryable, error.code, usage);
        }
        throw error;
      }
      const mismatch = validateJson(input.schema, data);
      if (mismatch) {
        throw new AiProviderError(
          `Gemini の応答が決めた形に合いませんでした（${mismatch}）。`,
          "gemini",
          false,
          "invalid_output",
          usage,
        );
      }
      return { data: data as T, usage };
    },
  };
}
