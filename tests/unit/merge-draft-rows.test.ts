// 「AI で下書き」で同じ項目が二重に足されないこと（components/merge/draftRows.ts）

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { draftItemKey, dropDuplicateRows, toInsertRows, type DraftRow } from "@/components/merge/draftRows";

const MR = "f1f1f1f1-0000-0000-0000-000000000001";
const TARGET = "b1b1b1b1-0000-0000-0000-000000000001";

const add = (title: string): DraftRow => ({ merge_request_id: MR, op: "add", kind: "decision", title, body: "" });

describe("AI の下書きの重なりを外す", () => {
  test("今ある項目と同じ op・対象・タイトルの行は足さない", () => {
    const existing = [{ op: "add" as const, target_main_item_id: null, title: "月額 1000 円にする" }];
    const result = dropDuplicateRows([add("月額 1000 円にする"), add("無料枠は 5 つ")], existing);
    assert.deepEqual(
      result.rows.map((r) => r.title),
      ["無料枠は 5 つ"],
    );
    assert.equal(result.duplicates, 1);
  });

  test("2 回目の下書き（同じ結果）は全部外れる", () => {
    const first = dropDuplicateRows([add("A"), add("B")], []);
    assert.equal(first.rows.length, 2);
    const existing = first.rows.map((r) => ({ op: r.op, target_main_item_id: r.target_main_item_id ?? null, title: r.title ?? null }));
    const second = dropDuplicateRows([add("A"), add("B")], existing);
    assert.equal(second.rows.length, 0);
    assert.equal(second.duplicates, 2);
  });

  test("下書きの中で重なった行も 1 つにする", () => {
    const result = dropDuplicateRows([add("A"), add(" A "), add("A")], []);
    assert.equal(result.rows.length, 1);
    assert.equal(result.duplicates, 2);
  });

  test("前後の空白・続く空白の違いは同じとみなす", () => {
    assert.equal(draftItemKey(add("月額  1000 円")), draftItemKey(add(" 月額 1000 円 ")));
  });

  test("op か対象が違えば別の行として残す", () => {
    const rows: DraftRow[] = [
      { merge_request_id: MR, op: "update", target_main_item_id: TARGET, title: "A" },
      { merge_request_id: MR, op: "close", target_main_item_id: TARGET, title: null },
    ];
    const existing = [{ op: "add" as const, target_main_item_id: null, title: "A" }];
    const result = dropDuplicateRows(rows, existing);
    assert.equal(result.rows.length, 2);
    assert.equal(result.duplicates, 0);
  });

  test("同じ項目を閉じる行は 1 つだけ（タイトルが無くても重なりとみなす）", () => {
    const existing = [{ op: "close" as const, target_main_item_id: TARGET, title: null }];
    const result = dropDuplicateRows(
      [{ merge_request_id: MR, op: "close", target_main_item_id: TARGET, title: null }],
      existing,
    );
    assert.equal(result.rows.length, 0);
  });

  test("toInsertRows の結果をそのまま渡せる", () => {
    const { rows } = toInsertRows(
      [
        { op: "add", kind: "task", title: "見積もりを出す", body: "", source_message_ids: [] },
        { op: "close", target_main_item_id: TARGET, source_message_ids: [] },
      ] as Parameters<typeof toInsertRows>[0],
      MR,
      [{ id: TARGET }],
      new Set(),
    );
    const result = dropDuplicateRows(rows, [{ op: "add", target_main_item_id: null, title: "見積もりを出す" }]);
    assert.deepEqual(
      result.rows.map((r) => r.op),
      ["close"],
    );
  });
});
