// 議事録の取り込みで使う純粋な関数（DB にも画面にも触らない。tests/unit/meeting-split.test.ts で確かめる）

/** messages.body の上限（DB の check と同じ。char_length は文字数で数える） */
export const MESSAGE_MAX_CHARS = 10000;

/** 一度に取り込める議事録の上限（メッセージが増えすぎないように） */
export const MEETING_MAX_TOTAL_CHARS = 200000;

/**
 * AI（論点と候補）に渡す議事録の上限（先頭からの文字数）。lib/ai/handlers.ts もこの値を使う。
 * 取り込める上限（MEETING_MAX_TOTAL_CHARS）より小さいので、長い議事録は先頭だけが AI に渡る。
 * 取り込みの画面ではこの値を見て、先に知らせる。
 */
export const MEETING_AI_MAX_CHARS = 80000;

/** AI に渡しきれなかったときの説明 */
export function describeAiTruncation(passedChars: number, where: "head" | "latest" = "head"): string {
  const n = passedChars.toLocaleString("ja-JP");
  return where === "head"
    ? `議事録が長いため、先頭 ${n} 文字だけを AI に渡しました。それより後ろの内容は候補に入っていません。`
    : `会話が長いため、新しい発言から ${n} 文字だけを AI に渡しました。それより古い発言は下書きに入っていません。`;
}

/** ブランチのタイトルの上限（DB の check と同じ） */
export const BRANCH_TITLE_MAX_CHARS = 200;

/** 分けたときの見出し（「【議事録 2/3】」）のために空けておく文字数 */
const LABEL_RESERVE = 20;

/** 文字数（サロゲートペアを 1 文字と数える。Postgres の char_length と同じ数え方） */
export function charCount(text: string): number {
  return Array.from(text).length;
}

/** 改行を \n にそろえ、行末の空白と前後の空行を落とす */
export function normalizeMinutes(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t　]+$/, ""))
    .join("\n")
    .replace(/^\n+|\n+$/g, "");
}

/** 文字数で切る（サロゲートペアを途中で切らない） */
function hardSplit(text: string, max: number): string[] {
  const chars = Array.from(text);
  const out: string[] = [];
  for (let i = 0; i < chars.length; i += max) out.push(chars.slice(i, i + max).join(""));
  return out;
}

/** 区切り sep でつながった pieces を、max 文字以内のかたまりに詰めていく */
function pack(pieces: string[], sep: string, max: number): string[] {
  const out: string[] = [];
  let current = "";
  let currentLen = 0;
  const sepLen = charCount(sep);
  for (const piece of pieces) {
    const len = charCount(piece);
    if (current === "") {
      current = piece;
      currentLen = len;
    } else if (currentLen + sepLen + len <= max) {
      current += sep + piece;
      currentLen += sepLen + len;
    } else {
      out.push(current);
      current = piece;
      currentLen = len;
    }
  }
  if (current !== "") out.push(current);
  return out;
}

/** 一つの段落が長すぎるとき：行の切れ目で分け、それでも長い行は文字数で切る */
function splitLongParagraph(paragraph: string, max: number): string[] {
  const lines = paragraph.split("\n").flatMap((line) =>
    charCount(line) > max ? hardSplit(line, max) : [line],
  );
  return pack(lines, "\n", max);
}

/**
 * 議事録を max 文字以内のかたまりに分ける。
 * - 段落（空行）の切れ目で分ける。段落はなるべくまとめて詰める
 * - 一つの段落が max を超えるときだけ、行の切れ目 → 文字数の順で切る
 * - 空白だけのかたまりは出さない
 */
export function splitMeetingMinutes(text: string, max: number = MESSAGE_MAX_CHARS): string[] {
  if (!Number.isInteger(max) || max < 1) throw new Error("max は 1 以上の整数にしてください");
  const normalized = normalizeMinutes(text);
  if (normalized.trim() === "") return [];

  const paragraphs = normalized
    .split(/\n[ \t　]*\n+/)
    .map((p) => p.replace(/^\n+|\n+$/g, ""))
    .filter((p) => p.trim() !== "");

  const pieces = paragraphs.flatMap((p) => (charCount(p) > max ? splitLongParagraph(p, max) : [p]));
  return pack(pieces, "\n\n", max).filter((chunk) => chunk.trim() !== "");
}

export type MeetingInput = {
  minutes: string;
  /** 会議の日付（YYYY-MM-DD）。空なら入れない */
  meetingDate?: string | null;
};

/**
 * 取り込むメッセージの本文を順に作る。
 * - 先頭に「会議の日付：…」を付ける（日付があるとき）
 * - 1 通に収まらないときは段落の切れ目で分け、各通の頭に「【議事録 i/n】」を付ける
 * どの本文も max 文字以内になる。
 */
export function buildMeetingMessages(input: MeetingInput, max: number = MESSAGE_MAX_CHARS): string[] {
  const minutes = normalizeMinutes(input.minutes);
  if (minutes.trim() === "") return [];
  const date = input.meetingDate?.trim();
  const text = date ? `会議の日付：${date}\n\n${minutes}` : minutes;

  if (charCount(text) <= max) return [text];

  const chunks = splitMeetingMinutes(text, Math.max(1, max - LABEL_RESERVE));
  const n = chunks.length;
  return chunks.map((chunk, i) => `【議事録 ${i + 1}/${n}】\n${chunk}`);
}

export type MeetingFormErrors = {
  title?: string;
  meetingDate?: string;
  minutes?: string;
};

/** 入力の確かめ。問題が無ければ空のオブジェクト */
export function validateMeetingForm(input: {
  title: string;
  meetingDate: string;
  minutes: string;
}): MeetingFormErrors {
  const errors: MeetingFormErrors = {};
  const title = input.title.trim();
  if (!title) errors.title = "タイトルを入れてください。";
  else if (charCount(title) > BRANCH_TITLE_MAX_CHARS) {
    errors.title = `タイトルは ${BRANCH_TITLE_MAX_CHARS} 文字までです。`;
  }

  const date = input.meetingDate.trim();
  if (date && !isValidDate(date)) errors.meetingDate = "日付は YYYY-MM-DD の形で入れてください。";

  const minutes = normalizeMinutes(input.minutes);
  if (minutes.trim() === "") errors.minutes = "議事録を貼り付けてください。";
  else if (charCount(minutes) > MEETING_MAX_TOTAL_CHARS) {
    errors.minutes = `議事録は ${MEETING_MAX_TOTAL_CHARS.toLocaleString("ja-JP")} 文字までです。`;
  }
  return errors;
}

function isValidDate(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

/** 途中で失敗したときの説明（何通目まで入ったか） */
export function describeImportProgress(inserted: number, total: number): string {
  if (inserted >= total) return `議事録を ${total} 件のメッセージとして取り込みました。`;
  if (inserted === 0) return `話し合いは作りましたが、議事録は 1 件も入っていません（全 ${total} 件）。`;
  return `話し合いは作りました。議事録は全 ${total} 件のうち ${inserted} 件目まで入り、${inserted + 1} 件目で止まりました。`;
}
