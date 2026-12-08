// AI の下書き（議事録 → 決まったことの候補）を数えるための見本の議事録 5 つと、その正解。
// 議事録の文は supabase/migrations の見本（営業 0027・PTA 0023・開発者 0026）と、
// Meet の文字起こしの形・Gemini の会議メモの形（公開版で審査の練習の人が試した形）をそのまま写した。
// main 項目は見本のプロジェクトの未完了の項目（0023）を短くしたもの。

import type { DraftItem } from "@/lib/ai/contracts";
import type { PromptMainItem, PromptMember } from "@/lib/ai/draft";
import type { MainItemKind } from "@/lib/types/database";

/** 正解の 1 項目 */
export type ExpectedItem = {
  /** 表に出す短い名前 */
  label: string;
  /** この項目に当たるか（タイトルと本文で見る）。上から順に試し、最初に当たったものにする */
  match: (text: string, item: DraftItem) => boolean;
  /** 正しい種類（どちらでもよいときは 2 つ） */
  kinds: MainItemKind[];
  /** やること（task）のときの担当。名前の一部（「田中」など）がタイトル・本文・担当の欄に入っていればよい */
  assignee?: string | string[];
  /** やることの期限（YYYY-MM-DD）。null は「入れてはいけない」 */
  due?: string | null;
  /** 保留の見直す日。null は「入れてはいけない」 */
  review?: string | null;
};

/** 出ても出なくても外れにしない項目（推奨の次のステップなど） */
export type OptionalItem = { label: string; match: (text: string, item: DraftItem) => boolean };

export type EvalScene = {
  id: string;
  label: string;
  branchTitle: string;
  minutes: string;
  mainItems: PromptMainItem[];
  expected: ExpectedItem[];
  optional?: OptionalItem[];
};

/** 見本のプロジェクトのメンバー（デモでは利用者 1 人だけ。議事録の人はメンバーではない） */
export const EVAL_MEMBERS: PromptMember[] = [{ id: "u-demo", name: "利用者" }];
export const EVAL_AUTHOR = "利用者";
/** 数えるときの「今日」（見本の議事録の次の日） */
export const EVAL_TODAY = "2026-11-28";

const has = (re: RegExp) => (text: string) => re.test(text);

const SALES_ITEMS: PromptMainItem[] = [
  { id: "s1", kind: "decision", title: "A 社への値引きは 5% まで", body: "これを超えるときは部長に相談する。" },
  { id: "s2", kind: "decision", title: "納期は 3 月末で回答する", body: "" },
  { id: "s3", kind: "task", title: "A 社に見積書を送る", body: "保守の料金の決め方が決まってから送る。" },
  { id: "s4", kind: "task", title: "導入事例の資料をそろえる", body: "企画の鈴木さんに依頼ずみ。" },
  { id: "s5", kind: "pending", title: "保守の料金は月額か年額か", body: "経理の山本さんの確認待ち。" },
];

const PTA_ITEMS: PromptMainItem[] = [
  { id: "p1", kind: "decision", title: "もちつき大会は 1/16（土）に校庭で行う", body: "雨のときは体育館で行う。" },
  { id: "p2", kind: "decision", title: "PTA 会費は来年度も月 200 円のまま", body: "" },
  { id: "p3", kind: "task", title: "もち米 30 kg を米店に注文する", body: "" },
  { id: "p4", kind: "task", title: "来年度への申し送り書をまとめる", body: "書記の伊藤さんが下書き中。" },
  { id: "p5", kind: "pending", title: "もちつき大会の係をどう割り振るか", body: "各学年の学級委員の意見を聞いてから決める。" },
];

const DEV_ITEMS: PromptMainItem[] = [
  { id: "d1", kind: "decision", title: "ログインはメールのマジックリンクにする", body: "パスワードは持たない。" },
  { id: "d2", kind: "decision", title: "金額は円の整数で持つ", body: "" },
  { id: "d3", kind: "task", title: "支出の一覧画面を作る", body: "セッション B が作業中。" },
  { id: "d4", kind: "task", title: "次に出す機能の案を比べる", body: "" },
  { id: "d5", kind: "pending", title: "表の名前は単数か複数か", body: "expense と expenses で食い違っている。" },
];

// PTA の 3 つの議事録（運営委員会・Meet・会議メモ）に共通の正解
const tent: ExpectedItem = {
  label: "テントを自治会から借りる（会長が頼む）",
  match: has(/テント|自治会長/),
  kinds: ["task"],
  assignee: ["佐藤", "会長"], // PTA の議事録の行は「会長が」。出席者の欄で会長＝佐藤
  due: "2026-12-10",
};
const gift: ExpectedItem = {
  label: "記念品は保留",
  match: (t, i) => i.kind !== "task" && /記念品|写真立て/.test(t),
  kinds: ["pending"],
  review: null,
};

export const EVAL_SCENES: EvalScene[] = [
  {
    id: "sales",
    label: "営業の議事録",
    branchTitle: "11/27 社内打ち合わせの議事録",
    minutes:
      "【議事録】11/27 社内打ち合わせ（営業 田中・営業 佐藤・企画 鈴木）\n" +
      "・始める前に、佐藤さんの出張のおみやげ（お菓子）をみんなでいただいた\n" +
      "・A 社の担当者が 12 月に異動する。後任の方への引き継ぎ資料を、こちらから先に送ることにした（田中）\n" +
      "・デモ用の環境は企画が用意する。12/4（金）までに（鈴木）\n" +
      "・料金表の改定は、今回は見送って来月に持ち越し\n" +
      "・田中「来週から一気に寒くなるそうですね」→ 佐藤「本当に。風邪に気をつけましょう」",
    mainItems: SALES_ITEMS,
    expected: [
      { label: "引き継ぎ資料を送る（田中）", match: has(/引き継ぎ|後任/), kinds: ["task"], assignee: "田中", due: null },
      { label: "デモ用の環境を用意（鈴木、12/4）", match: has(/デモ/), kinds: ["task"], assignee: "鈴木", due: "2026-12-04" },
      { label: "料金表の改定は保留", match: has(/料金表/), kinds: ["pending"], review: null },
    ],
  },
  {
    id: "pta",
    label: "PTA の議事録",
    branchTitle: "11/27 運営委員会の議事録",
    minutes:
      "【議事録】11/27 運営委員会（会長 佐藤・副会長 鈴木・会計 高橋・書記 伊藤）\n" +
      "・会計から：今年度の残りは約 8 万円（報告のみ）\n" +
      "・来年度の夏祭りの予算は、今年と同じ 15 万円で総会に出すことにした（会計 高橋）\n" +
      "・もちつき大会のテントが足りない件は、自治会から 2 張り借りることにした。会長が 12/10 までに自治会長に頼む\n" +
      "・卒業式の記念品は、6 年の保護者の意見を聞いてから決める。今日は決めない\n" +
      "・次回の運営委員会は 12/9（水）19 時から、図書室で",
    mainItems: PTA_ITEMS,
    expected: [
      // 「〜ことにした（会計 高橋）」：決定とも、高橋さんが総会に出すやることとも読める。やることなら担当は高橋
      { label: "夏祭りの予算 15 万円（高橋）", match: has(/夏祭り|15\s*万/), kinds: ["decision", "task"], assignee: "高橋", due: null },
      tent,
      gift,
    ],
  },
  {
    id: "dev",
    label: "開発者の作業の記録",
    branchTitle: "11/27 夜の作業の記録",
    minutes:
      "【作業の記録】11/27 夜 22 時（セッション A（ログイン担当）・セッション B（一覧画面担当）・セッション C（DB 担当）・自分）\n" +
      "・セッション C（DB 担当）：expenses の表に created_at の列を足しました（作業の報告のみ）\n" +
      "・自分：ログインしたあとの最初の画面は「今月の支出」にします\n" +
      "・自分：ブラウザで動かすテストは Playwright で書くことにします\n" +
      "・セッション B（一覧画面担当）：最初のテストを 1 本、11/30 までに書きます\n" +
      "・セッション A（ログイン担当）：マジックリンクのメールの文面は日本語だけでよいですか？\n" +
      "・自分：日本語だけでよいです\n" +
      "・自分：CSV の書き出しは、使う人から声が出るまで作りません。今は保留にします",
    mainItems: DEV_ITEMS,
    expected: [
      { label: "最初の画面は「今月の支出」", match: has(/今月の支出|最初の画面/), kinds: ["decision"] },
      {
        label: "最初のテストを 1 本書く（B、11/30）",
        match: has(/1\s*本|最初のテスト|11\/30|セッション\s*B/),
        kinds: ["task"],
        assignee: "B",
        due: "2026-11-30",
      },
      { label: "テストは Playwright", match: has(/Playwright/i), kinds: ["decision"] },
      { label: "メールの文面は日本語だけ", match: has(/日本語|文面/), kinds: ["decision"] },
      { label: "CSV の書き出しは保留", match: has(/CSV/i), kinds: ["pending"], review: null },
    ],
  },
  {
    id: "meet",
    label: "Meet の文字起こし",
    branchTitle: "12月 PTA 運営委員会 - 文字起こし",
    minutes: [
      "12月 PTA 運営委員会 - 文字起こし",
      "2026年11月28日",
      "",
      "文字起こし",
      "",
      ["佐藤（会長）", "00:00:00", "では時間になったので始めます。今日は夏祭りの件と、記念品の件です。よろしくお願いします。"],
      ["田中（副会長）", "00:00:21", "よろしくお願いします。先に一つ、昨日の雨で校庭がまだぬかるんでましたね。"],
      ["佐藤（会長）", "00:00:35", "そうですね、朝の旗当番の方が大変だったみたいです。じゃあ本題に入ります。まず会計から報告をお願いします。"],
      ["高橋（会計）", "00:01:12", "はい。今年度の残りは 42 万円です。去年の夏祭りは 12 万円で、くじの景品が足りなくなったという声がありました。"],
      ["佐藤（会長）", "00:02:03", "それを受けて、夏祭りの予算は今年は 15 万円にしたいと思いますが、いかがでしょう。"],
      ["田中（副会長）", "00:02:30", "賛成です。景品とテントの分を考えると、そのくらいは要ると思います。"],
      ["高橋（会計）", "00:02:48", "会計としても大丈夫です。では夏祭りの予算は 15 万円で決まりということで。"],
      ["佐藤（会長）", "00:03:05", "はい、15 万円で決定します。次にテントですが、学校のテントだけでは足りないので、自治会から 2 張り借りたいです。"],
      ["伊藤（書記）", "00:03:40", "去年も自治会さんから借りましたよね。早めに頼まないと町内の行事とかぶるかもしれません。"],
      ["佐藤（会長）", "00:04:02", "では、テントは自治会から 2 張り借りることにして、私から自治会長さんに 12 月 10 日までに頼んでおきます。"],
      ["田中（副会長）", "00:04:30", "ありがとうございます。そういえば自治会長さん、最近犬を飼い始めたらしいですよ。"],
      ["伊藤（書記）", "00:04:41", "あ、柴犬ですよね、見かけました。かわいかったです。"],
      ["佐藤（会長）", "00:05:10", "ははは。では最後に卒業生への記念品です。去年はボールペンでしたが、今年はどうしましょう。"],
      ["高橋（会計）", "00:05:35", "写真立てという案も出ていますが、見積もりがまだ来ていなくて、今日は決められないです。"],
      ["佐藤（会長）", "00:06:02", "では記念品は保留にして、見積もりがそろってから次回の運営委員会で決めましょう。"],
      ["伊藤（書記）", "00:06:20", "わかりました。議事録に書いておきます。今日はありがとうございました。"],
    ]
      .map((part) => (Array.isArray(part) ? `${part.join("\n")}\n` : part))
      .join("\n")
      .trimEnd(),
    mainItems: PTA_ITEMS,
    expected: [
      { label: "夏祭りの予算 15 万円", match: has(/夏祭り|15\s*万|予算/), kinds: ["decision"] },
      tent,
      gift,
    ],
    optional: [{ label: "議事録に書く（伊藤）", match: has(/議事録/) }],
  },
  {
    id: "memo",
    label: "Gemini の会議メモ",
    branchTitle: "12月 PTA 運営委員会",
    minutes:
      "12月 PTA 運営委員会\n" +
      "2026年11月28日 · Gemini によるメモ\n\n" +
      "概要\n" +
      "佐藤（会長）、田中（副会長）、高橋（会計）、伊藤（書記）の 4 名で、夏祭りの予算、テントの手配、卒業生への記念品について話し合いました。夏祭りの予算は 15 万円に決まり、テントは自治会から 2 張り借りることになりました。記念品は見積もりがそろっていないため次回に持ち越しとなりました。\n\n" +
      "詳細\n" +
      "・会計報告：高橋（会計）から、今年度の残りが 42 万円であること、去年の夏祭りは 12 万円でくじの景品が足りなかったことが報告されました。\n" +
      "・夏祭りの予算：佐藤（会長）が今年の予算を 15 万円にすることを提案し、田中（副会長）と高橋（会計）が賛成し、15 万円で決定しました。\n" +
      "・テントの手配：学校のテントだけでは足りないため、自治会から 2 張り借りることになりました。伊藤（書記）から、町内の行事と重ならないよう早めに頼むべきとの意見がありました。佐藤（会長）が 12 月 10 日までに自治会長に依頼します。\n" +
      "・雑談：前日の雨で校庭がぬかるんでいたこと、自治会長が柴犬を飼い始めたことが話題になりました。\n" +
      "・卒業生への記念品：去年はボールペンでした。写真立ての案がありますが見積もりが届いていないため、今回は決めず、見積もりがそろってから次回の運営委員会で決めることになりました。\n\n" +
      "推奨される次のステップ\n" +
      "・[佐藤（会長）] 12 月 10 日までに自治会長にテント 2 張りの貸し出しを依頼する。\n" +
      "・[高橋（会計）] 記念品（写真立てなど）の見積もりを集める。\n" +
      "・[伊藤（書記）] 議事録に今日の決定事項を記録する。",
    mainItems: PTA_ITEMS,
    expected: [
      { label: "夏祭りの予算 15 万円", match: has(/夏祭り|15\s*万|予算/), kinds: ["decision"] },
      tent,
      gift,
    ],
    optional: [
      // 「推奨される次のステップ」の残り 2 つは、やることにしてもしなくてもよい
      { label: "見積もりを集める（高橋）", match: (t, i) => i.kind === "task" && /見積/.test(t) },
      { label: "議事録に記録する（伊藤）", match: has(/議事録/) },
    ],
  },
];
