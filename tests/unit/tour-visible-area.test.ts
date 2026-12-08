// components/tour/visibleArea.ts（キーボードが出ているときの、案内の吹き出しの置き方）の単体テスト

import assert from "node:assert/strict";
import { test } from "node:test";
import { placeBubbleNear } from "../../components/tour/tourSteps";
import { aboveKeyboardStyle, keyboardVisibleArea, placeBubbleVisible } from "../../components/tour/visibleArea";

const VP = { width: 390, height: 740 };
const NARROW = { narrow: true };
const KEYBOARD = { top: 0, bottom: 440 };
const target = (top: number, height = 44) => ({ top, left: 100, width: 190, height });

test("キーボードが無い（visualViewport が無い・画面と同じ・端数やスクロールの棒の差だけ）なら null", () => {
  assert.equal(keyboardVisibleArea(740, null), null);
  assert.equal(keyboardVisibleArea(740, undefined), null);
  assert.equal(keyboardVisibleArea(740, { offsetTop: 0, height: 740, scale: 1 }), null);
  assert.equal(keyboardVisibleArea(740, { offsetTop: 0, height: 739.6, scale: 1 }), null);
  assert.equal(keyboardVisibleArea(740, { offsetTop: 0, height: 725, scale: 1 }), null);
});

test("指で拡大しただけ（キーボードは無い）なら null", () => {
  assert.equal(keyboardVisibleArea(740, { offsetTop: 100, height: 370, scale: 2 }), null);
});

test("キーボードが出ていれば、見えている所の上と下の端", () => {
  assert.deepEqual(keyboardVisibleArea(740, { offsetTop: 0, height: 440, scale: 1 }), KEYBOARD);
  assert.deepEqual(keyboardVisibleArea(740, { offsetTop: 120, height: 440, scale: 1 }), { top: 120, bottom: 560 });
  // 拡大とキーボードの両方
  assert.deepEqual(keyboardVisibleArea(740, { offsetTop: 50, height: 352, scale: 1.25 }), { top: 50, bottom: 402 });
  // 見えている所の下の端が、もう画面の下の端なら動かさない
  assert.equal(keyboardVisibleArea(740, { offsetTop: 300, height: 440, scale: 1 }), null);
});

test("下に固定する吹き出し：キーボードが無ければ何も足さず、出ていれば下の端を見えている所の下の端に合わせる", () => {
  assert.equal(aboveKeyboardStyle(null, 8), undefined);
  const style = aboveKeyboardStyle({ top: 120, bottom: 560 }, 8);
  assert.equal(style?.top, 552);
  assert.equal(style?.bottom, "auto");
  assert.equal(style?.transform, "translateY(-100%)");
  assert.equal(style?.maxHeight, 424);
});

test("置き場所：キーボードが無ければ placeBubbleNear と同じ", () => {
  for (const top of [-200, 0, 100, 300, 500, 690, 800]) {
    assert.deepEqual(
      placeBubbleVisible(target(top), { height: 160 }, VP, NARROW, null),
      placeBubbleNear(target(top), { height: 160 }, VP, NARROW),
    );
  }
});

test("置き場所：キーボードが出ていれば、見えている所に入る側（下に入らなければ上）に置く", () => {
  assert.equal(placeBubbleVisible(target(300), { height: 160 }, VP, NARROW, null).side, "bottom");
  const place = placeBubbleVisible(target(300), { height: 160 }, VP, NARROW, KEYBOARD);
  assert.equal(place.side, "top");
  assert.equal(place.top, 300 - 12 - 160);
  // 見えている所がずれている（offsetTop）ときは、その分を足して返す
  const moved = placeBubbleVisible(target(220), { height: 160 }, VP, NARROW, { top: 200, bottom: 640 });
  assert.equal(moved.side, "bottom");
  assert.equal(moved.top, 220 + 44 + 12);
});

test("置き場所：見えている所の上下に入らないときは、書いている欄に重ねず、キーボードが無いときと同じ場所に置く", () => {
  const form = target(130, 250);
  assert.deepEqual(
    placeBubbleVisible(form, { height: 160 }, VP, NARROW, KEYBOARD),
    placeBubbleNear(form, { height: 160 }, VP, NARROW),
  );
});

test("置き場所：指す先がキーボードの後ろに隠れたら、画面の外と同じに扱う", () => {
  assert.equal(placeBubbleVisible(target(500), { height: 160 }, VP, NARROW, KEYBOARD).offscreen, "below");
});
