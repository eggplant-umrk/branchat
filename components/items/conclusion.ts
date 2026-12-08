// 結論（担当L）：完了にするときの「何に決めたか」。画面の部品から外に出して、単体テストできるようにした。
// 決まり（docs/decisions.md「閉じた相談（2026-11-28 朝・2 回目）」）：決定・保留は必須、やることは任意。DB でも同じ決まりで弾く。

import { CONCLUSION_MAX_LENGTH, CONCLUSION_REQUIRED_KINDS, type MainItemKind } from "@/lib/types/database";

/** この種類の項目を完了にするとき、結論が要るか */
export function needsConclusion(kind: MainItemKind | null | undefined): boolean {
  return !!kind && CONCLUSION_REQUIRED_KINDS.includes(kind);
}

/** 結論の入力を確かめる。問題があれば日本語のエラー、無ければ null */
export function validateConclusion(kind: MainItemKind | null | undefined, text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed && needsConclusion(kind)) return "決定・保留を完了にするときは、結論（何に決めたか）を入れてください。";
  if (trimmed.length > CONCLUSION_MAX_LENGTH) return `結論は ${CONCLUSION_MAX_LENGTH} 文字までです。`;
  return null;
}

/** 一覧に出すための短い結論（改行は空白にして、長ければ … で切る） */
export function shortenConclusion(text: string, max = 60): string {
  const oneLine = text.replace(/\s+/g, " ").trim();
  return oneLine.length > max ? `${oneLine.slice(0, max)}…` : oneLine;
}

/** 結論の欄の見出し（必須か任意か） */
export function conclusionLabel(kind: MainItemKind | null | undefined): string {
  return needsConclusion(kind) ? "結論（必須：何に決めたか）" : "結論（任意）";
}

/** 結論まわりの DB のエラーコードを日本語にする。当てはまらなければ null */
export function conclusionErrorMessage(message: string): string | null {
  if (message.includes("conclusion_required")) {
    return "決定・保留を完了にするときは、結論（何に決めたか）を入れてください。";
  }
  if (message.includes("conclusion_needs_done")) return "結論は、完了にするときだけ入れられます。";
  if (message.includes("conclusion_too_long")) return `結論は ${CONCLUSION_MAX_LENGTH} 文字までです。`;
  return null;
}
