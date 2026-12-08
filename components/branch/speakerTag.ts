// 発言の本文の先頭にある話し手の札（「【営業 田中】」）を扱う部品（担当U）
// デモの見本の発言は、デモの人自身の発言として入っていて、本文の先頭に話した人の札が付いている
// （supabase/migrations/20261128000019_demo.sql）。画面ではその札の名前を話し手の欄に出し、本文から札を外す。
// 単体テストは tests/unit/speaker-tag.test.ts

/** 先頭の「【…】」とその後ろの空白。札の中に改行や別の【】は入れない */
const TAG_PATTERN = /^\s*【([^【】\n]{1,30})】[ \t　]*/;

/** 議事録の見出し（「【議事録】」「【議事録 2/3】」）は話し手の札ではない */
function isMeetingTag(tag: string): boolean {
  return tag.startsWith("議事録");
}

/**
 * 本文の先頭の話し手の札を読む。札が無い・議事録の見出しのときは null。
 * - 「【営業 田中】」→ 話し手は「田中」（空白で区切った最後のことば）
 * - 「【田中】」→「田中」
 * - 「【セッション A（ログイン担当）】」→ 札の全体（最後のことばが英数字で始まる記号のような名前なので、
 *   「A」だけにすると誰か分からない）
 * - 「【セッション C（DB 担当）】」→ 札の全体（括弧の中の空白では区切らない。前は「担当）」だけになっていた）
 * text は札を外した本文
 */
export function speakerFromBody(body: string): { speaker: string; text: string } | null {
  const match = TAG_PATTERN.exec(body);
  if (!match) return null;
  const tag = match[1].trim();
  if (tag === "" || isMeetingTag(tag)) return null;
  const words = splitOutsideParens(tag);
  const lastWord = words[words.length - 1];
  if (!lastWord) return null;
  const speaker = /^[A-Za-z0-9]/.test(lastWord) ? words.join(" ") : lastWord;
  return { speaker, text: body.slice(match[0].length) };
}

/** 空白で区切る。ただし括弧（（）・()）の中の空白では区切らない（「C（DB 担当）」は 1 つのことば） */
function splitOutsideParens(tag: string): string[] {
  const words: string[] = [];
  let current = "";
  let depth = 0;
  for (const ch of tag) {
    if (ch === "（" || ch === "(") depth += 1;
    else if ((ch === "）" || ch === ")") && depth > 0) depth -= 1;
    if ((ch === " " || ch === "　") && depth === 0) {
      push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  push(current);
  return words;

  // 括弧で始まることば（「C (DB team)」の「(DB team)」）は、前のことばの続きにする
  function push(word: string) {
    if (word === "") return;
    if (/^[（(]/.test(word) && words.length > 0) words[words.length - 1] += ` ${word}`;
    else words.push(word);
  }
}

/** 本文の先頭の話し手の札を外す（札が無ければそのまま） */
export function stripSpeakerTag(body: string): string {
  return speakerFromBody(body)?.text ?? body;
}
