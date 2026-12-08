// lib/stale.ts の単体テスト（npm run test:unit）

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  branchActivityAt,
  branchIdleDays,
  isBranchStale,
  isDueOverdue,
  isReviewOverdue,
  jstToday,
} from "../../lib/stale";

// 今：2026-11-28 12:00（日本時間 21:00）
const NOW = new Date("2026-11-28T12:00:00Z");

function branch(
  over: Partial<{ state: "discussing" | "merge_pending" | "merged" | "stale" | "closed"; last_message_at: string | null; created_at: string }>,
) {
  return {
    state: "discussing" as const,
    last_message_at: null,
    created_at: "2026-11-28T00:00:00Z",
    ...over,
  };
}

function item(over: Partial<{ status: "open" | "done" | "superseded"; next_review_date: string | null; due_date: string | null }>) {
  return { status: "open" as const, next_review_date: null, due_date: null, ...over };
}

test("最後に動いた時刻は last_message_at、無ければ created_at", () => {
  assert.equal(
    branchActivityAt({ last_message_at: "2026-11-20T00:00:00Z", created_at: "2026-11-01T00:00:00Z" }),
    "2026-11-20T00:00:00Z",
  );
  assert.equal(branchActivityAt({ last_message_at: null, created_at: "2026-11-01T00:00:00Z" }), "2026-11-01T00:00:00Z");
});

test("議論中で 7 日より長く発言が無ければ放置", () => {
  assert.equal(isBranchStale(branch({ last_message_at: "2026-11-20T12:00:00Z" }), 7, NOW), true);
});

test("ちょうど 7 日はまだ放置ではない", () => {
  assert.equal(isBranchStale(branch({ last_message_at: "2026-11-21T12:00:00Z" }), 7, NOW), false);
  assert.equal(isBranchStale(branch({ last_message_at: "2026-11-21T11:59:59Z" }), 7, NOW), true);
});

test("発言が無ければ作った時刻で判断する", () => {
  assert.equal(isBranchStale(branch({ created_at: "2026-11-01T00:00:00Z" }), 7, NOW), true);
  assert.equal(isBranchStale(branch({ created_at: "2026-11-27T00:00:00Z" }), 7, NOW), false);
});

test("古く作られても最近発言があれば放置ではない", () => {
  assert.equal(
    isBranchStale(branch({ created_at: "2026-10-01T00:00:00Z", last_message_at: "2026-11-27T00:00:00Z" }), 7, NOW),
    false,
  );
});

test("マージ待ちも放置になる", () => {
  assert.equal(isBranchStale(branch({ state: "merge_pending", created_at: "2026-11-01T00:00:00Z" }), 7, NOW), true);
});

test("マージ済み・クローズ・状態が放置のものは対象外", () => {
  for (const state of ["merged", "closed", "stale"] as const) {
    assert.equal(isBranchStale(branch({ state, created_at: "2026-01-01T00:00:00Z" }), 7, NOW), false, state);
  }
});

test("日数の設定が変われば結果も変わる", () => {
  const b = branch({ last_message_at: "2026-11-18T12:00:00Z" }); // 10 日前
  assert.equal(isBranchStale(b, 7, NOW), true);
  assert.equal(isBranchStale(b, 14, NOW), false);
  assert.equal(isBranchStale(b, 1, NOW), true);
});

test("何日経ったかは切り捨て", () => {
  assert.equal(branchIdleDays({ last_message_at: "2026-11-18T13:00:00Z", created_at: "2026-11-01T00:00:00Z" }, NOW), 9);
  assert.equal(branchIdleDays({ last_message_at: "2026-11-18T12:00:00Z", created_at: "2026-11-01T00:00:00Z" }, NOW), 10);
  assert.equal(branchIdleDays({ last_message_at: null, created_at: "2026-11-28T11:00:00Z" }, NOW), 0);
});

test("未来の時刻や読めない時刻でも負にならない", () => {
  assert.equal(branchIdleDays({ last_message_at: "2026-12-01T00:00:00Z", created_at: "2026-11-01T00:00:00Z" }, NOW), 0);
  assert.equal(branchIdleDays({ last_message_at: "読めない", created_at: "2026-11-01T00:00:00Z" }, NOW), 0);
  assert.equal(isBranchStale(branch({ last_message_at: "読めない" }), 7, NOW), false);
});

test("日本時間の今日：UTC 15:00 で日付が変わる", () => {
  assert.equal(jstToday(new Date("2026-11-28T14:59:59Z")), "2026-11-28");
  assert.equal(jstToday(new Date("2026-11-28T15:00:00Z")), "2026-11-29");
});

test("見直し日：昨日なら過ぎている、今日と明日はまだ", () => {
  assert.equal(isReviewOverdue(item({ next_review_date: "2026-11-27" }), NOW), true);
  assert.equal(isReviewOverdue(item({ next_review_date: "2026-11-28" }), NOW), false);
  assert.equal(isReviewOverdue(item({ next_review_date: "2026-11-29" }), NOW), false);
  assert.equal(isReviewOverdue(item({ next_review_date: null }), NOW), false);
});

test("見直し日は日本時間の日付で比べる", () => {
  // UTC ではまだ 11/28 だが、日本時間では 11/29 になっている
  const lateNight = new Date("2026-11-28T15:30:00Z");
  assert.equal(isReviewOverdue(item({ next_review_date: "2026-11-28" }), lateNight), true);
  // UTC では 11/28 だが、日本時間でもまだ 11/28
  assert.equal(isReviewOverdue(item({ next_review_date: "2026-11-28" }), new Date("2026-11-28T14:00:00Z")), false);
});

test("完了・置き換え済みの項目は見直し日を過ぎても対象外", () => {
  assert.equal(isReviewOverdue(item({ status: "done", next_review_date: "2026-01-01" }), NOW), false);
  assert.equal(isReviewOverdue(item({ status: "superseded", next_review_date: "2026-01-01" }), NOW), false);
});

test("期限切れも同じ決まり", () => {
  assert.equal(isDueOverdue(item({ due_date: "2026-11-27" }), NOW), true);
  assert.equal(isDueOverdue(item({ due_date: "2026-11-28" }), NOW), false);
  assert.equal(isDueOverdue(item({ due_date: null }), NOW), false);
  assert.equal(isDueOverdue(item({ status: "done", due_date: "2026-11-01" }), NOW), false);
});
