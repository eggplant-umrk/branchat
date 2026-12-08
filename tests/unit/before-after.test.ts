// 「前 → 後」を作る計算（第8周 H3）の単体テスト（npm run test:unit）
// lib/beforeAfter.ts と、先に変わった記録に中身を付ける components/merge/conflicts.ts の toChangedSince

import { test } from "node:test";
import assert from "node:assert/strict";
import { EMPTY_VALUE, toBeforeAfterLines, updateDiffs, type ValueFormatter } from "@/lib/beforeAfter";
import { toChangedSince } from "@/components/merge/conflicts";

const current = {
  kind: "task",
  title: "見積もりを出す",
  body: "",
  assignee_id: "u-pm",
  due_date: "2026-12-07",
  ball_holder_id: null,
  next_review_date: "2026-12-03",
};

const names: Record<string, string> = { "u-pm": "PM", "u-sales": "営業（あなた）" };
const format: ValueFormatter = (field, value) => {
  if (field === "assignee_id" || field === "ball_holder_id") return names[value] ?? "（不明）";
  if (field === "due_date" || field === "next_review_date") return value.replaceAll("-", "/");
  return value;
};

test("変える行：今の値と違う欄だけを、前と後で返す", () => {
  const diffs = updateDiffs(
    { kind: null, title: null, body: null, assignee_id: "u-sales", due_date: "2026-12-05", ball_holder_id: null, next_review_date: null },
    current,
  );
  assert.deepEqual(diffs, [
    { field: "assignee_id", before: "u-pm", after: "u-sales" },
    { field: "due_date", before: "2026-12-07", after: "2026-12-05" },
  ]);
  assert.deepEqual(toBeforeAfterLines(diffs, format), [
    { field: "assignee_id", before: "PM", after: "営業（あなた）" },
    { field: "due_date", before: "2026/12/07", after: "2026/12/05" },
  ]);
});

test("変える行：空の欄（変えない）と、今と同じ値の欄は出さない", () => {
  assert.deepEqual(updateDiffs({ title: "見積もりを出す", due_date: "2026-12-07", assignee_id: null }, current), []);
  // 本文の空文字は「空にする」なので、今の本文があれば前と後に出る
  assert.deepEqual(updateDiffs({ body: "" }, { ...current, body: "古い本文" }), [
    { field: "body", before: "古い本文", after: "" },
  ]);
});

test("変える行：今の値が空なら「なし」から、対象が分からなければ何も出さない", () => {
  const diffs = updateDiffs({ ball_holder_id: "u-pm" }, current);
  assert.deepEqual(toBeforeAfterLines(diffs, format), [{ field: "ball_holder_id", before: EMPTY_VALUE, after: "PM" }]);
  assert.deepEqual(updateDiffs({ due_date: "2026-12-05" }, undefined), []);
  assert.deepEqual(updateDiffs({ due_date: "2026-12-05" }, null), []);
});

test("長い値は、文字数を決めると「…」で切る（黄色い囲み）", () => {
  const lines = toBeforeAfterLines([{ field: "body", before: "あいうえおかきくけこ", after: "短い" }], format, 5);
  assert.deepEqual(lines, [{ field: "body", before: "あいうえお…", after: "短い" }]);
  // 切らなければそのまま
  assert.equal(toBeforeAfterLines([{ field: "body", before: "あいうえおかきくけこ", after: null }], format)[0].before, "あいうえおかきくけこ");
});

test("先に変わった記録：記録の前と後から、変わった欄を付ける（読めなければ空）", () => {
  const X = "item-x";
  const before = { ...current, status: "open", conclusion: null };
  const list = toChangedSince(
    [
      { main_item_id: X, history_id: "h-1", by_merge_request_id: null, op: "update", changed_at: "2026-11-29T01:00:00Z" },
      { main_item_id: X, history_id: "h-2", by_merge_request_id: "mr-1", op: "update", changed_at: "2026-11-29T02:00:00Z" },
    ],
    new Map([[X, "見積もりを出す"]]),
    new Map([["mr-1", "料金の相談"]]),
    new Set(),
    new Map([["h-1", { before, after: { ...before, next_review_date: "2026-12-04" } }]]),
  );
  assert.deepEqual(list[0].changes, [{ field: "next_review_date", before: "2026-12-03", after: "2026-12-04" }]);
  assert.deepEqual(list[1].changes, []);
});

test("先に変わった記録：決定の状態（未完了・完了）は出さない（変わった記録の画面と同じ）", () => {
  const X = "item-d";
  const before = { ...current, kind: "decision", status: "open", conclusion: null };
  const [entry] = toChangedSince(
    [{ main_item_id: X, history_id: "h-1", by_merge_request_id: null, op: "close", changed_at: "2026-11-29T01:00:00Z" }],
    new Map(),
    new Map(),
    new Set(),
    new Map([["h-1", { before, after: { ...before, status: "done", conclusion: "月額にする" } }]]),
  );
  assert.deepEqual(entry.changes, [{ field: "conclusion", before: null, after: "月額にする" }]);
});
