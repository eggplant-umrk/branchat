// 「AI：Gemini」の小さな表示（担当U）
// AI の API の応答に入っている provider（lib/ai/contracts.ts）から作る。
// モデル名（英語の型番）は使う人に意味が無いので出さない（受け入れの声。担当 F2）。
// 下書きを作ったあとは反映のお願いの画面へ移るので、その画面でも出せるように、話し合いごとにブラウザに少しだけ覚えておく。
// 単体テストは tests/unit/ai-label.test.ts

const PROVIDER_NAME: Record<string, string> = {
  gemini: "Gemini",
  claude: "Claude",
  anthropic: "Claude",
};

/** 「AI：Gemini」。provider が空なら null（何も出さない）。model は受け取るが出さない */
export function formatAiLabel(provider: string | null | undefined, _model?: string | null): string | null {
  void _model;
  const key = (provider ?? "").trim().toLowerCase();
  if (key === "") return null;
  // 本番は Gemini が主で、Claude は Gemini が答えられないときの予備（docs/decisions.md）。予備で答えたことが分かるように出す
  if (PROVIDER_NAME[key] === "Claude") return "AI：Claude（予備）";
  const name = PROVIDER_NAME[key] ?? provider!.trim();
  return `AI：${name}`;
}

const storageKey = (branchId: string) => `branchchat:ai-used:${branchId}`;

/** 話し合いで最後に使った AI を覚えておく（使えないブラウザでは何もしない） */
export function rememberAiUsed(branchId: string, provider: string, model: string): void {
  try {
    window.sessionStorage.setItem(storageKey(branchId), JSON.stringify({ provider, model }));
  } catch {
    // 覚えられなくても、表示が出ないだけ
  }
}

/** 覚えておいた AI の表示。無ければ null */
export function readAiUsedLabel(branchId: string): string | null {
  try {
    const raw = window.sessionStorage.getItem(storageKey(branchId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { provider?: unknown; model?: unknown };
    return formatAiLabel(
      typeof parsed.provider === "string" ? parsed.provider : null,
      typeof parsed.model === "string" ? parsed.model : null,
    );
  } catch {
    return null;
  }
}
