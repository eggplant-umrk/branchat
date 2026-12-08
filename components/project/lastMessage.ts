// 話し合いの一覧の 1 つ目に出す、最後の発言の 1 行（「話し手：中身」）。
// 画面に依らない純粋な部分だけ（単体テスト：tests/unit/last-message.test.ts）。
// 話し手の名前の出し方は、話し合いの画面（components/branch/MessageList.tsx）に合わせる。

import { speakerFromBody } from "@/components/branch/speakerTag";

/** 行に入れる中身の長さ（文字）。画面では 1 行に入る分だけ見え、残りは CSS で切れる */
const MAX_LENGTH = 100;

/** 改行と続いた空白を 1 つの空白にし、長すぎる分は切って「…」を付ける */
export function toOneLine(text: string, max = MAX_LENGTH): string {
  const line = text.replace(/\s+/g, " ").trim();
  const chars = [...line];
  return chars.length <= max ? line : `${chars.slice(0, max).join("").trimEnd()}…`;
}

type LastMessageInput = {
  body: string;
  /** 発言した人の表示名。退会した人なら null */
  personName: string | null;
  /** AI セッションから書かれた発言なら、その名前（それ以外は null） */
  agentName: string | null;
  /** デモのプロジェクトか（見本の発言は、本文の先頭の札「【営業 田中】」の人を話し手にする） */
  isDemo: boolean;
};

/** 最後の発言の 1 行「話し手：中身」。自分の発言でも同じ形 */
export function lastMessageLine({ body, personName, agentName, isDemo }: LastMessageInput): string {
  const tagged = isDemo && agentName === null ? speakerFromBody(body) : null;
  const speaker =
    tagged?.speaker ?? (agentName !== null ? `AI セッション（${agentName}）` : (personName ?? "（退会したユーザー）"));
  return `${speaker}：${toOneLine(tagged?.text ?? body)}`;
}
