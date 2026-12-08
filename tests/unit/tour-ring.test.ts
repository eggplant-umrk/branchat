// 案内の光る枠を画面の内側に収める計算（components/tour/ringRect.ts）の単体テスト

import assert from "node:assert/strict";
import { test } from "node:test";
import { clipRing, insetRing } from "@/components/tour/ringRect";

const VP = { width: 375, height: 667 };

test("画面の中に余裕がある枠は、そのまま（縁取りは外側）", () => {
  const spot = { top: 100, left: 30, width: 200, height: 50 };
  assert.deepEqual(clipRing(spot, VP), { ...spot, clipped: false });
});

test("幅いっぱいの部品（入力欄）は、画面の端までに切って、内側の縁取りにする", () => {
  const r = clipRing({ top: 560, left: -6, width: 387, height: 113 }, VP);
  assert.equal(r.clipped, true);
  assert.equal(r.left, 0);
  assert.equal(r.left + r.width, 375);
  assert.equal(r.top + r.height, 667);
  assert.equal(r.top, 560);
});

test("上・左・右・下のどれか 1 つでも余白が足りなければ、内側にする。はみ出した分は画面の外に出さない", () => {
  for (const spot of [
    { top: -4, left: 40, width: 100, height: 40 },
    { top: 100, left: 2, width: 100, height: 40 },
    { top: 100, left: 270, width: 100, height: 40 },
    { top: 630, left: 40, width: 100, height: 40 },
  ]) {
    const r = clipRing(spot, VP);
    assert.equal(r.clipped, true, JSON.stringify(spot));
    assert.ok(r.left >= 0 && r.top >= 0 && r.left + r.width <= VP.width && r.top + r.height <= VP.height);
  }
});

test("内側の縁取りは inset で、強いときは太い", () => {
  assert.match(insetRing(false), /^inset 0 0 0 3px/);
  assert.match(insetRing(true), /^inset 0 0 0 5px/);
});
