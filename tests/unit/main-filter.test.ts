// components/project/mainFilter.ts（「決まったこと」の一覧の検索と絞り込み）の単体テスト

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  EMPTY_FILTER,
  filterMainItems,
  isFilterActive,
  NO_ASSIGNEE,
  type MainFilter,
} from "@/components/project/mainFilter";
import type { MainItem } from "@/lib/types/database";

function item(over: Partial<MainItem>): MainItem {
  return {
    id: "x",
    project_id: "p",
    kind: "decision",
    title: "",
    body: "",
    assignee_id: null,
    due_date: null,
    ball_holder_id: null,
    next_review_date: null,
    status: "open",
    source_branch_id: null,
    source_message_id: null,
    created_at: "2026-11-01T00:00:00Z",
    updated_at: "2026-11-01T00:00:00Z",
    conclusion: null,
    replaces_item_id: null,
    ...over,
  };
}

const ITEMS: MainItem[] = [
  item({ id: "a", kind: "decision", title: "見積もりは A 案にする", body: "価格を優先" }),
  item({ id: "b", kind: "task", title: "見積書を送る", assignee_id: "u1", status: "open" }),
  item({ id: "c", kind: "task", title: "提案書を直す", assignee_id: "u2", status: "done", conclusion: "Ｂ案で出した" }),
  item({ id: "d", kind: "pending", title: "納期の相談", body: "先方の返事待ち" }),
  item({ id: "e", kind: "decision", title: "古い決定", status: "superseded", assignee_id: "u1" }),
];

const ids = (filter: Partial<MainFilter>) => filterMainItems(ITEMS, { ...EMPTY_FILTER, ...filter }).map((i) => i.id);

test("何も入れていなければ全部を、並びを変えずに返す（空白だけの言葉も入れていない扱い）", () => {
  assert.equal(isFilterActive(EMPTY_FILTER), false);
  assert.equal(isFilterActive({ ...EMPTY_FILTER, q: "  　" }), false);
  assert.equal(filterMainItems(ITEMS, EMPTY_FILTER), ITEMS);
  assert.deepEqual(ids({ q: " 　 " }), ["a", "b", "c", "d", "e"]);
});

test("言葉は題名・本文・結論から探し、全角半角・大文字小文字を区別しない。空白で区切るとすべてを含むもの", () => {
  assert.deepEqual(ids({ q: "見積" }), ["a", "b"]);
  assert.deepEqual(ids({ q: "返事" }), ["d"]);
  assert.deepEqual(ids({ q: "b案" }), ["c"]);
  assert.deepEqual(ids({ q: "ａ" }), ["a"]);
  assert.deepEqual(ids({ q: "見積　送る" }), ["b"]);
});

test("種類・担当・状態で絞る", () => {
  assert.deepEqual(ids({ kind: "task" }), ["b", "c"]);
  assert.deepEqual(ids({ kind: "pending" }), ["d"]);
  assert.deepEqual(ids({ assignee: "u1" }), ["b", "e"]);
  assert.deepEqual(ids({ assignee: NO_ASSIGNEE }), ["a", "d"]);
  assert.deepEqual(ids({ status: "done" }), ["c"]);
  assert.deepEqual(ids({ status: "superseded" }), ["e"]);
  assert.equal(isFilterActive({ ...EMPTY_FILTER, status: "open" }), true);
});

test("組み合わせると、すべてに当てはまるものだけ", () => {
  assert.deepEqual(ids({ kind: "task", assignee: "u1" }), ["b"]);
  assert.deepEqual(ids({ kind: "decision", status: "open", q: "案" }), ["a"]);
  assert.deepEqual(ids({ q: "見積", kind: "task", status: "open", assignee: "u1" }), ["b"]);
});

test("当てはまるものが無ければ 0 件", () => {
  assert.deepEqual(ids({ q: "存在しない言葉" }), []);
  assert.deepEqual(ids({ kind: "pending", assignee: "u1" }), []);
  assert.deepEqual(ids({ kind: "decision", status: "done" }), []);
  assert.deepEqual(filterMainItems([], { ...EMPTY_FILTER, q: "見積" }), []);
});
