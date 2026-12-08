// 「前 → 後」を作る小さな計算（第8周 H3）
// 反映のお願いの画面で、「変える」の行と、先に変わった記録（黄色い囲み）に前の値を添えるために使う。
// 欄の名前は変わった記録の画面（components/history/historyLogic.ts の HISTORY_FIELD_LABEL）と同じものを画面側で付ける。
// 単体テストは tests/unit/before-after.test.ts

/** 前と後を比べる欄（変わった記録の画面で比べる列と同じ名前） */
export type DiffField =
  | "kind"
  | "title"
  | "body"
  | "status"
  | "conclusion"
  | "assignee_id"
  | "due_date"
  | "ball_holder_id"
  | "next_review_date";

/** 1 つの欄の前と後（値は DB のまま。null は空） */
export type FieldDiff = { field: DiffField; before: string | null; after: string | null };

/** 「変える」の行で変えられる欄（反映の DB 関数が上書きする列） */
export const UPDATE_FIELDS = [
  "kind",
  "title",
  "body",
  "assignee_id",
  "due_date",
  "ball_holder_id",
  "next_review_date",
] as const;
type UpdateField = (typeof UPDATE_FIELDS)[number];

export type UpdateValues = Partial<Record<UpdateField, string | null>>;

/**
 * 「変える」の行を、決まったことの今の値と比べて、変わる欄だけを返す。
 * 行で空（null）の欄は「変えない」（反映の DB 関数は coalesce で今の値を残す）ので出さない。
 * 今の値と同じ欄も出さない。今の値が分からない（対象が消えた）ときは空を返す
 */
export function updateDiffs(item: UpdateValues, current: UpdateValues | null | undefined): FieldDiff[] {
  if (!current) return [];
  const diffs: FieldDiff[] = [];
  for (const field of UPDATE_FIELDS) {
    const after = item[field] ?? null;
    if (after === null) continue;
    const before = current[field] ?? null;
    if ((before ?? "") === after) continue;
    diffs.push({ field, before, after });
  }
  return diffs;
}

/** 画面に出す 1 行（値は人が読める形に直したもの） */
export type BeforeAfterLine = { field: DiffField; before: string; after: string };

/** 値を人が読める形にする（担当者の名前・日付の形・種類の名前など）。空の値は呼ばれない */
export type ValueFormatter = (field: DiffField, value: string) => string;

/** 空の値の出し方（変わった記録の画面と同じ） */
export const EMPTY_VALUE = "なし";

/**
 * 前と後を画面に出す形にする。
 * maxLength を渡すと、長い値（本文・結論など）を「…」で切る（黄色い囲みのように、1〜数行で見せたいところ）
 */
export function toBeforeAfterLines(
  diffs: readonly FieldDiff[],
  format: ValueFormatter,
  maxLength?: number,
): BeforeAfterLine[] {
  const show = (field: DiffField, value: string | null) => {
    if (value === null || value === "") return EMPTY_VALUE;
    const text = format(field, value);
    return maxLength && [...text].length > maxLength ? `${[...text].slice(0, maxLength).join("")}…` : text;
  };
  return diffs.map((d) => ({ field: d.field, before: show(d.field, d.before), after: show(d.field, d.after) }));
}
