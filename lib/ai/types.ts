// AI の共通の型。provider（Gemini / Claude）を差し替えても呼ぶ側は変わらない。

export type AiProviderName = "gemini" | "claude";

/**
 * 出力の形。JSON Schema のサブセット（object / array / string / number / integer / boolean / enum）。
 * 各 provider がそれぞれの「決まった形の JSON」機能に変換して渡す。
 */
export type JsonSchema = {
  type: "object" | "array" | "string" | "number" | "integer" | "boolean";
  description?: string;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  items?: JsonSchema;
  enum?: string[];
  nullable?: boolean;
};

export type GenerateJsonInput = {
  /** 指示（システムプロンプト） */
  system: string;
  /** 入力（ユーザーの内容） */
  prompt: string;
  /** 返してほしい JSON の形 */
  schema: JsonSchema;
  /** 0〜1。省略時は provider の既定 */
  temperature?: number;
  /** 出力の上限トークン数 */
  maxOutputTokens?: number;
};

/** 1 回の呼び出しで使ったトークン数（Claude は usage、Gemini は usageMetadata から） */
export type AiUsage = {
  inputTokens: number;
  /** 考える過程（thinking）のトークンも含む（どちらの AI も出力として請求される） */
  outputTokens: number;
};

export type GenerateJsonResult<T> = {
  data: T;
  /** 実際に答えた provider（フォールバックしたときは claude になる） */
  provider: AiProviderName;
  model: string;
  /** 答えた呼び出しのトークン数。応答に無ければ null */
  usage: AiUsage | null;
};

/** provider の 1 回の呼び出しの結果 */
export type ProviderResult<T> = { data: T; usage: AiUsage | null };

export interface AiProvider {
  readonly name: AiProviderName;
  readonly model: string;
  generateJson<T>(input: GenerateJsonInput): Promise<ProviderResult<T>>;
}

export type AiProviderErrorCode =
  | "not_implemented"
  | "missing_key"
  | "rate_limited"
  | "unavailable"
  | "invalid_output"
  /** クレジット（残高）を使い切った・支払いの問題・組織の支出の上限。待っても戻らないので retryable ではない */
  | "credit_exhausted"
  | "unknown";

/**
 * provider で起きたエラー。retryable が true のとき（レート制限・一時的な障害）だけフォールバックする。
 * usage は、応答は返ったが使えなかった（形が合わない・途中で切れた など）ときのトークン数。お金はかかっているので記録に使う
 */
export class AiProviderError extends Error {
  constructor(
    message: string,
    readonly provider: AiProviderName,
    readonly retryable: boolean,
    readonly code: AiProviderErrorCode,
    readonly usage: AiUsage | null = null,
  ) {
    super(message);
    this.name = "AiProviderError";
  }
}
