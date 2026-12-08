// AI の Route Handler と画面のあいだの約束（リーダーが決める。形を変えるときはリーダーに相談）
// ブラウザからも import してよい（型と定数だけ。キーや provider の中身は入れない）。

import type { MainItemKind } from "@/lib/types/database";

/** マージ依頼の項目の下書き（merge_request_items の 1 行に相当） */
export type DraftItem = {
  op: "add" | "update" | "close";
  /** add のとき必須 */
  kind?: MainItemKind;
  /** add のとき必須。update のときは新しいタイトル */
  title?: string;
  body?: string;
  /** update / close のとき必須。同じプロジェクトの main_items.id */
  target_main_item_id?: string;
  /** 根拠になったメッセージの id */
  source_message_ids: string[];
  /** やることの期限（YYYY-MM-DD）。話し合いに書かれていたときだけ */
  due_date?: string;
  /** 保留の見直す日（YYYY-MM-DD）。話し合いに書かれていたときだけ */
  next_review_date?: string;
  /** 担当（同じプロジェクトのメンバーの profiles.id）。メンバーでない人の名前は body に書く */
  assignee_id?: string;
};

/**
 * AI に渡しきれなかったとき（会話・議事録が長すぎるとき）だけ付く項目。渡しきれたときは付かない
 * - merge-draft：新しい発言から passedChars 文字だけを渡した（古い発言は渡していない）
 * - meeting-candidates：議事録の先頭から passedChars 文字だけを渡した
 */
export type AiInputTruncation = {
  truncated?: true;
  /** AI に渡した本文の文字数 */
  passedChars?: number;
};

/** POST /api/ai/merge-draft：ブランチの会話からマージ依頼の項目の下書きを作る */
export type MergeDraftRequest = { branchId: string };
export type MergeDraftResponse = { items: DraftItem[]; provider: string; model: string } & AiInputTruncation;

/** POST /api/ai/meeting-candidates：議事録（ブランチの最初のメッセージ）から論点と候補を出す */
export type MeetingCandidatesRequest = { branchId: string };
export type MeetingCandidatesResponse = {
  topics: string[];
  candidates: DraftItem[];
  provider: string;
  model: string;
} & AiInputTruncation;

/** エラーのときの形（status：400 入力が変 / 401 未ログイン / 404 見つからないか権限なし / 429 今日の利用回数の上限・全員の金額の上限・Gemini の無料枠 / 501 未実装 / 503 キー未設定・AI が使えない・クレジット切れ）。画面は error をそのまま出す */
export type AiErrorResponse = { error: string };

export const AI_ENDPOINTS = {
  mergeDraft: "/api/ai/merge-draft",
  meetingCandidates: "/api/ai/meeting-candidates",
} as const;
