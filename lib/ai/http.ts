// provider 共通の HTTP の下まわり。fetch を差し替えられるようにしてある（テストでは偽の fetch を渡す）。
// エラーの文言にキーやレスポンスの本文は入れない（ステータス番号だけ）。

import { AiProviderError, type AiProviderName } from "./types";

/** fetch と同じ形。テストで偽物を渡すための型 */
export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export type ProviderOptions = {
  /** 省略時は globalThis.fetch */
  fetch?: FetchLike;
  /** 省略時は環境変数から読む（呼ぶたびに読む） */
  apiKey?: string;
  /** 1 回の呼び出しの制限時間（ミリ秒）。省略時は 60 秒 */
  timeoutMs?: number;
};

export const DEFAULT_TIMEOUT_MS = 60_000;

export const PROVIDER_LABEL: Record<AiProviderName, string> = {
  gemini: "Gemini",
  claude: "Claude",
};

/** HTTP のステータスを AiProviderError に分ける。429・408・5xx は retryable */
export function errorFromStatus(provider: AiProviderName, status: number): AiProviderError {
  const label = PROVIDER_LABEL[provider];
  if (status === 429) {
    return new AiProviderError(
      `${label} が混み合っています（利用回数の上限）。しばらくしてからもう一度試してください。`,
      provider,
      true,
      "rate_limited",
    );
  }
  if (status === 408 || status >= 500) {
    return new AiProviderError(`${label} が一時的に使えません（HTTP ${status}）。`, provider, true, "unavailable");
  }
  if (status === 401 || status === 403) {
    return new AiProviderError(
      `${label} の API キーが正しくないか、権限がありません（HTTP ${status}）。`,
      provider,
      false,
      "unknown",
    );
  }
  return new AiProviderError(
    `${label} へのリクエストが受け付けられませんでした（HTTP ${status}）。`,
    provider,
    false,
    "unknown",
  );
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    (error.name === "AbortError" || error.name === "TimeoutError")
  );
}

/**
 * JSON を POST して、成功（2xx）なら本文の JSON を返す。
 * 失敗は AiProviderError（429・5xx・タイムアウト・接続できない は retryable）。
 */
export async function postJson(
  provider: AiProviderName,
  url: string,
  headers: Record<string, string>,
  body: unknown,
  options: ProviderOptions,
): Promise<unknown> {
  const label = PROVIDER_LABEL[provider];
  const doFetch: FetchLike = options.fetch ?? ((input, init) => fetch(input, init));
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  const controller = new AbortController();
  // fetch が中断の合図を無視しても、制限時間で必ず打ち切る
  let onTimeout: () => void = () => {};
  const timedOut = new Promise<never>((_, reject) => {
    onTimeout = () => reject(new DOMException("timeout", "TimeoutError"));
  });
  timedOut.catch(() => {}); // 誰も待っていないときの未処理の reject を防ぐ
  const timer = setTimeout(() => {
    controller.abort();
    onTimeout();
  }, timeoutMs);
  let status: number;
  let text: string;
  try {
    const response = await Promise.race([
      doFetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify(body),
        signal: controller.signal,
        cache: "no-store",
      }),
      timedOut,
    ]);
    status = response.status;
    // 本文を読み終わるまで制限時間を外さない（本文の途中で止まることもあるため）
    text = await Promise.race([response.text(), timedOut]);
  } catch (error) {
    if (error instanceof AiProviderError) throw error;
    if (isAbortError(error) || controller.signal.aborted) {
      throw new AiProviderError(`${label} の応答が時間内に返りませんでした。`, provider, true, "unavailable");
    }
    throw new AiProviderError(`${label} に接続できませんでした。`, provider, true, "unavailable");
  } finally {
    clearTimeout(timer);
  }

  if (status < 200 || status >= 300) throw errorFromStatus(provider, status);

  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new AiProviderError(`${label} の応答を JSON として読めませんでした。`, provider, true, "unavailable");
  }
}

/** モデルが返した文字列を JSON として読む。読めなければ invalid_output */
export function parseModelJson(provider: AiProviderName, text: string): unknown {
  const label = PROVIDER_LABEL[provider];
  const trimmed = text.trim();
  if (trimmed === "") {
    throw new AiProviderError(`${label} の応答が空でした。`, provider, false, "invalid_output");
  }
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    throw new AiProviderError(`${label} の応答が JSON ではありませんでした。`, provider, false, "invalid_output");
  }
}
