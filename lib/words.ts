// 画面に出す言葉の切り替え（エンジニアモード。第7周）
// 既定（plain）は今の言葉（非エンジニア向け。docs/product/glossary.md）。
// エンジニアモード（engineer）では、用語集で言い換えの元になった git・GitHub の言葉で出す。
// 変えるのは画面に出る言葉だけ。DB・型・URL・API・AI の指示文と出力は変えない。
// 対応表は用語集の「エンジニアモードの対応表」の節と同じにする。単体テストは tests/unit/words.test.ts

export type WordMode = "plain" | "engineer";

/** ブラウザに覚えるときのキー（branchchat: で始める） */
export const WORD_MODE_STORAGE_KEY = "branchchat:word-mode";

/** 切り替えたことを同じタブの部品に知らせる合図 */
export const WORD_MODE_EVENT = "branchchat:word-mode";

/**
 * 言葉の対応表（前から順に当てる。長い言い回し・活用を先に）。
 * 用語集に git の言葉の対応が無いもの（決定・やること・保留・番 など）は入れない。
 * 「話し合い中」は「ブランチ中」にならないよう、先に「オープン」に当てる。
 */
export const ENGINEER_WORDS: ReadonlyArray<readonly [string, string]> = [
  // 文として言い換えた方が通じるもの
  ["この話し合いで決まったことを、「決まったこと」に反映するためのお願いです。", "このブランチの変更を main にマージするための PR です。"],
  ["話し合いで決めたか", "ブランチで決めたか"],
  // 反映のお願い（プルリクエスト）
  ["反映のお願い中", "PR 中"],
  ["反映のお願い", "PR"],
  // 反映（マージ）
  ["反映ずみ", "マージ済み"],
  ["反映", "マージ"],
  // 決まったこと（main）
  // 発言ごとの「決まったことにする」は、git のどの操作か迷わないよう「発言から main 項目を作る」と言う（第8周）
  ["決まったことにする", "この発言から main 項目を作る"],
  ["決まったことにした", "main 項目を作った"],
  ["決まったことにできる", "main 項目を作れる"],
  // AI の下書きは、案内で言う「PR のドラフト」とそろえる（第8周）
  ["決まったことの下書き", "PR のドラフト"],
  // 使い方の 1 歩目の「「決まったこと」の下書き」も同じ（「「main」のドラフト」にしない。第8周）
  ["「決まったこと」の下書き", "PR のドラフト"],
  // 反映のお願いの画面（下書き）の「…を押すと「決まったこと」に載ります」（第8周）
  ["を押すと「決まったこと」に載ります", "を押すと main にマージされます"],
  ["を押すと「決まったこと」に反映されます", "を押すと main にマージされます"],
  // 変わった記録の画面の説明（「main がコミットログを」にならないように。第8周）
  ["決まったことが変わった記録", "main のコミットログ"],
  // 反映の確認の窓（第8周）
  ["決まったことに載せます。よろしいですか？", "main にマージします。よろしいですか？"],
  ["決まったこと", "main"],
  ["もとの項目", "親の main 項目"],
  // 話し合い（ブランチ）
  ["この項目について話し合う", "この項目でブランチを切る"],
  ["話し合いを始める", "ブランチを切る"],
  // 話し合いの状態「話し合い中」は「オープン」（「ブランチ中」にしない。第8周）
  ["話し合い中", "オープン"],
  ["話し合い", "ブランチ"],
  // 下書き（ドラフト）
  ["下書き", "ドラフト"],
  // 見送る（クローズ）
  ["見送りま", "クローズしま"],
  ["見送った", "クローズした"],
  ["見送る", "クローズする"],
  ["見送り", "クローズ"],
  // 確かめてもらう（レビューに出す）・確かめ待ち（レビュー待ち）
  ["確かめてもらったり", "レビューに出したり"],
  ["確かめてもらえません", "レビューに出せません"],
  ["確かめてもらう", "レビューに出す"],
  ["確かめ待ち", "レビュー待ち"],
  // 変わった記録（コミットログ）
  ["変わった記録", "コミットログ"],
  // 根拠のメッセージは中身がチャットの発言なので、コミットと呼ばず「根拠の発言」（第8周）
  ["根拠のメッセージ", "根拠の発言"],
  // 変更を取り消す（リバート）。第7周の全体の変わった記録の画面
  ["この変更を取り消しま", "このコミットをリバートしま"],
  ["この変更を取り消す", "リバート"],
  ["変更を取り消しま", "リバートしま"],
  ["変更の取り消し", "リバート"],
  ["取り消された変更", "リバート済み"],
  ["取り消せません", "リバートできません"],
  ["取り消せます", "リバートできます"],
  // 反映のお願いの一覧・ぶつかり（第7周 PB）
  ["進めている反映のお願い", "オープン中の PR"],
  ["進めているもの", "オープン"],
  ["ぶつかり", "コンフリクト"],
];

/** かな・カタカナ・漢字（記号は含めない。「・」（U+30FB）も外す：「書き込む・ PR」と余分な空白が入っていた） */
const JA = /[\u3040-\u30fa\u30fc-\u30ff\u4e00-\u9fff]/;
const ASCII_WORD = /[A-Za-z0-9]/;

/**
 * 文の中の言葉を、モードに合わせて言い換える。plain はそのまま返す。
 * 英字で始まる・終わる言葉（main・PR）を入れたとき、前後が日本語の文字なら半角の空白を 1 つ入れる。
 * 言い換えた後の言葉はもう一度言い換えない（2 回通しても同じ）。
 */
export function toWords(text: string, mode: WordMode): string {
  if (mode !== "engineer" || text === "") return text;
  // 1 文字ずつ見て、前から当てる（置き換えた所はもう見ない）
  const parts: { text: string; replaced: boolean }[] = [];
  let i = 0;
  let plain = "";
  while (i < text.length) {
    const hit = ENGINEER_WORDS.find(([from]) => text.startsWith(from, i));
    if (hit) {
      if (plain) parts.push({ text: plain, replaced: false });
      plain = "";
      parts.push({ text: hit[1], replaced: true });
      i += hit[0].length;
    } else {
      plain += text[i];
      i += 1;
    }
  }
  if (plain) parts.push({ text: plain, replaced: false });

  let out = "";
  for (let k = 0; k < parts.length; k++) {
    const part = parts[k];
    let s = part.text;
    if (part.replaced) {
      const prev = out.slice(-1);
      if (ASCII_WORD.test(s[0] ?? "") && JA.test(prev)) s = ` ${s}`;
      const next = parts[k + 1]?.text[0] ?? "";
      if (ASCII_WORD.test(s.slice(-1)) && JA.test(next)) s = `${s} `;
    }
    out += s;
  }
  return out;
}

/** 覚えていた文字列からモードを読む。知らない値・無いときは既定（plain） */
export function parseWordMode(raw: string | null | undefined): WordMode {
  return raw === "engineer" ? "engineer" : "plain";
}

/** ブラウザに覚えたモード（読めなければ既定） */
export function readWordMode(): WordMode {
  try {
    return parseWordMode(window.localStorage.getItem(WORD_MODE_STORAGE_KEY));
  } catch {
    return "plain";
  }
}

/** モードを覚えて、同じタブの部品に知らせる（覚えられなくても、このタブの中では切り替わる） */
export function writeWordMode(mode: WordMode): void {
  try {
    if (mode === "engineer") window.localStorage.setItem(WORD_MODE_STORAGE_KEY, mode);
    else window.localStorage.removeItem(WORD_MODE_STORAGE_KEY);
  } catch {
    // 覚えられないブラウザでは、読み込み直すと既定に戻る
  }
  try {
    window.dispatchEvent(new CustomEvent(WORD_MODE_EVENT, { detail: mode }));
  } catch {
    // 知らせられなくても、次に描くときに読む
  }
}
