// components/project/justPlaced.ts（いま載った項目をプロジェクトの画面へ渡す）の単体テスト

import assert from "node:assert/strict";
import { test } from "node:test";
import { parseIds, splitByOp } from "@/components/project/justPlaced";

test("覚えていた id の並びを読む（壊れた値は空）", () => {
  assert.deepEqual(parseIds(null), []);
  assert.deepEqual(parseIds("{"), []);
  assert.deepEqual(parseIds(JSON.stringify({ a: 1 })), []);
  assert.deepEqual(parseIds(JSON.stringify(["a", "", 3, "b"])), ["a", "b"]);
});

test("反映の記録を、足した項目（いま載った）と、変えた・終えた項目（いま変わった）に分ける", () => {
  assert.deepEqual(
    splitByOp([
      { main_item_id: "a", op: "add" },
      { main_item_id: "b", op: "update" },
      { main_item_id: "c", op: "close" },
      { main_item_id: "b", op: "close" },
      { main_item_id: "a", op: "update" },
      { main_item_id: null, op: "update" },
    ]),
    { placed: ["a"], changed: ["b", "c"] },
  );
  assert.deepEqual(splitByOp([]), { placed: [], changed: [] });
});
