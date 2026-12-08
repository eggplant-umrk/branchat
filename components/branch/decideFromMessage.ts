// 発言から「決まったことにする」で使う、画面に依存しない部品（担当G）
// 題名の作り方と、RPC decide_from_message のエラーの日本語化。単体テストは tests/unit/decide-from-message.test.ts

import { toJapaneseError } from "@/lib/supabase/hooks";
import { stripSpeakerTag } from "./speakerTag";

/** 題名の長さの上限（これより長い文は、先頭を題名にして「…」を付ける） */
export const DECIDE_TITLE_LENGTH = 60;
/** 題名の上限（DB の check と同じ） */
export const TITLE_MAX_LENGTH = 200;

/** 文を「。」「？」「?」と改行で区切る（区切りの記号は文に残す） */
function splitSentences(text: string): string[] {
  const sentences: string[] = [];
  let current = "";
  for (const ch of Array.from(text)) {
    if (ch === "\n") {
      if (current.trim() !== "") sentences.push(current.trim());
      current = "";
      continue;
    }
    current += ch;
    if (ch === "。" || ch === "？" || ch === "?") {
      if (current.trim() !== "") sentences.push(current.trim());
      current = "";
    }
  }
  if (current.trim() !== "") sentences.push(current.trim());
  return sentences.map((s) => s.replace(/\s+/g, " "));
}

const isQuestion = (sentence: string) => /[？?]$/.test(sentence);

/**
 * 発言の文から、確認の窓の題名と中身の初めの値を作る。
 * - 先頭の話し手の札（「【営業 田中】」）は題名に入れない
 * - 題名は最初の 1 文（「。」「？」改行まで）。最初の文が問いかけ（？で終わる）なら次の文
 * - 題名の終わりの「。」は外す。長すぎる文は先頭を題名にして「…」を付ける
 * - 発言がその 1 文だけなら中身は空。ほかに文があれば全文を中身に
 */
export function draftFromMessage(messageBody: string): { title: string; body: string } {
  const full = messageBody.replace(/\r\n/g, "\n").trim();
  const text = stripSpeakerTag(full).trim();
  const sentences = splitSentences(text);
  let chosen = sentences[0] ?? "";
  if (isQuestion(chosen) && sentences.length > 1) chosen = sentences[1];
  const plain = chosen.replace(/。$/, "");
  const chars = Array.from(plain);
  const title = chars.length > DECIDE_TITLE_LENGTH ? `${chars.slice(0, DECIDE_TITLE_LENGTH).join("")}…` : plain;
  const onlyThis = full === text && sentences.length <= 1 && title === chosen;
  return { title, body: onlyThis ? "" : full };
}

export const ALREADY_DECIDED_MESSAGE = "この発言はもう決まったことに載っています";

/** decide_from_message のエラーを日本語にする */
export function toDecideError(error: { message?: string; code?: string } | null | undefined): string {
  const message = error?.message ?? "";
  if (message.includes("already_decided")) return ALREADY_DECIDED_MESSAGE;
  if (message.includes("not_owner")) return "決まったことにできるのは、このプロジェクトの管理する人だけです。";
  if (message.includes("title_required")) return "題名を入れてください。";
  if (message.includes("title_too_long")) return `題名は ${TITLE_MAX_LENGTH} 文字までにしてください。`;
  if (message.includes("target_not_open")) {
    return "置き換える項目は、もう終わっています。画面を読み直して、ほかの項目を選んでください。";
  }
  if (message.includes("target_missing")) return "置き換える項目が見つかりません（消された可能性があります）。";
  if (message.includes("target_not_in_project")) return "置き換える項目が、このプロジェクトのものではありません。";
  if (message.includes("not_authenticated")) return "ログインし直してください。";
  if (message.includes("not_found")) return "発言が見つからないか、権限がありません。";
  return toJapaneseError(error);
}
