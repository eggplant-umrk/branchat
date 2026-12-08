// 案内の最後の歩みに添える一言（エンジニアモードがあること）の単体テスト（npm run test:unit）

import assert from "node:assert/strict";
import { test } from "node:test";
import { PAIR_STEPS, SOLO_STEPS, finishAction, stepNote } from "@/components/tour/tourSteps";

const lastPair = PAIR_STEPS[PAIR_STEPS.length - 1];
const lastSolo = SOLO_STEPS[SOLO_STEPS.length - 1];

test("最後の歩みで「閉じる」のときだけ、広い画面は「名前のメニュー」、狭い画面は「人の印のメニュー」と言う", () => {
  const wide = stepNote(lastSolo, { narrow: false, engineer: false, finish: "close" });
  assert.ok(wide);
  assert.match(wide.text, /右上の名前のメニュー/);
  assert.match(wide.text, /エンジニアモード/);
  assert.match(wide.text, /PR・マージ・main/);
  assert.equal(wide.glow, 'button[aria-label="アカウントのメニュー"]');
  const narrow = stepNote(lastSolo, { narrow: true, engineer: false, finish: "close" });
  assert.ok(narrow);
  assert.match(narrow.text, /右上の人の印のメニュー/);
});

test("エンジニアモードで見ている人には出さない", () => {
  assert.equal(stepNote(lastSolo, { narrow: false, engineer: true, finish: "close" }), null);
  assert.equal(stepNote(lastPair, { narrow: true, engineer: true, finish: "close" }), null);
});

test("2 人の流れで反映する側（「{member}に戻る」を押す前）には出さず、出す側に戻ったら出す", () => {
  const i = PAIR_STEPS.length - 1;
  assert.equal(stepNote(lastPair, { narrow: false, engineer: false, finish: finishAction("pair", i, "owner") }), null);
  assert.ok(stepNote(lastPair, { narrow: false, engineer: false, finish: finishAction("pair", i, "member") }));
});

test("最後の歩みのほかには添えない（歩数は増やさない）", () => {
  for (const step of [...PAIR_STEPS.slice(0, -1), ...SOLO_STEPS.slice(0, -1)]) {
    assert.equal(stepNote(step, { narrow: false, engineer: false, finish: "close" }), null, step.id);
  }
  assert.equal(PAIR_STEPS.length, 7);
  assert.equal(SOLO_STEPS.length, 5);
});
