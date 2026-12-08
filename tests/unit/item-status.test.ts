// lib/itemStatus.ts（項目の状態の見せ方）の単体テスト

import assert from "node:assert/strict";
import { test } from "node:test";
import { statusSuffix } from "@/lib/itemStatus";

test("決定には未完了・完了を出さない（置き換え済みは出す）", () => {
  assert.equal(statusSuffix({ kind: "decision", status: "open" }), "");
  assert.equal(statusSuffix({ kind: "decision", status: "done" }), "");
  assert.equal(statusSuffix({ kind: "decision", status: "superseded" }), "（置き換え済み）");
});

test("やること・保留は今までどおり", () => {
  for (const kind of ["task", "pending"] as const) {
    assert.equal(statusSuffix({ kind, status: "open" }), "（未完了）");
    assert.equal(statusSuffix({ kind, status: "done" }), "（完了）");
  }
});
