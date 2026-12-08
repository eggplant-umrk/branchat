// 仮の画面に出す見本の中身（架空の会社の営業チームの、架空の話し合い）

export const PROJECT = "A 社との商談";
export const BRANCH = "値引きをどこまで認めるか";

export type Msg = { who: string; text: string; mark?: boolean };

/** 場面 1：営業チームのふだんのチャットに流れていく話（mark が「決まったこと」） */
export const FLOW_MESSAGES: Msg[] = [
  { who: "鈴木", text: "A 社さん、来週の商談の値引き、どこまでいけますか？" },
  { who: "佐藤", text: "A 社への値引きは 5% までで。それ以上は部長に相談してください", mark: true },
  { who: "鈴木", text: "承知しました！" },
  { who: "田中", text: "B 社のアポ、木曜 14 時で取れました" },
  { who: "高橋", text: "見積書のひな形、新しいのに差し替えました" },
  { who: "田中", text: "今月の数字、月末までにもう一件ほしいです" },
  { who: "佐藤", text: "週報、今日中にお願いします" },
  { who: "高橋", text: "C 社の担当の方、来月から変わるそうです" },
  { who: "田中", text: "展示会のブース、2 名で回せますか" },
  { who: "鈴木", text: "経費の精算、締めは明日ですよ" },
  { who: "高橋", text: "了解です" },
  { who: "田中", text: "A 社の件、7% で見積もり出しちゃいました…" },
  { who: "鈴木", text: "え、値引きは何 % までって、誰がいつ決めたっけ？" },
];

/** 場面 2〜3：branchat の「話し合い」 */
export const TALK_MESSAGES: Msg[] = [
  { who: "鈴木", text: "A 社さん、他社は 8% 引きだと言っています" },
  { who: "佐藤", text: "利益を考えると 5% までです。それ以上は部長に相談で" },
  { who: "田中", text: "では 5% までで決まり。見積書の直しは鈴木さん、金曜までに" },
  { who: "鈴木", text: "了解です。金曜までに出します" },
  { who: "高橋", text: "保守の料金は、来期の価格表が出てから決めましょう" },
];

export type DraftItem = { kind: "決定" | "やること" | "保留"; text: string; from: string };

/** 場面 3〜5：AI の下書き → 決まったこと */
export const DRAFT_ITEMS: DraftItem[] = [
  { kind: "決定", text: "A 社への値引きは 5% までにする", from: "佐藤さん・田中さんのメッセージ" },
  { kind: "やること", text: "鈴木さんが金曜までに見積書を作り直す", from: "田中さん・鈴木さんのメッセージ" },
  { kind: "保留", text: "保守の料金は来期の価格表が出てから決める", from: "高橋さんのメッセージ" },
];

export const KIND_STYLE: Record<DraftItem["kind"], string> = {
  決定: "bg-indigo-50 text-indigo-700 border-indigo-200",
  やること: "bg-slate-100 text-slate-700 border-slate-200",
  保留: "bg-slate-100 text-slate-500 border-slate-200",
};

export const AVATAR_STYLE: Record<string, string> = {
  佐藤: "bg-indigo-100 text-indigo-700",
  田中: "bg-slate-100 text-slate-600",
  鈴木: "bg-slate-100 text-slate-600",
  高橋: "bg-slate-100 text-slate-600",
};
