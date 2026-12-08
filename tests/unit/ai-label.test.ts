// 「AI：Gemini」の表示（担当U・F2）の単体テスト（npm run test:unit）
// components/branch/aiLabel.ts
// モデル名（英語の型番）は画面に出さない

import { test } from "node:test";
import assert from "node:assert/strict";
import { formatAiLabel } from "@/components/branch/aiLabel";

test("gemini は「AI：Gemini」（モデル名は出さない）", () => {
  assert.equal(formatAiLabel("gemini", "gemini-3.5-flash-lite"), "AI：Gemini");
  assert.equal(formatAiLabel("gemini", ""), "AI：Gemini");
});

test("Claude（予備）で答えたときは「AI：Claude（予備）」（モデル名は出さない）", () => {
  assert.equal(formatAiLabel("claude", ""), "AI：Claude（予備）");
  assert.equal(formatAiLabel("claude", "claude-haiku-5-5"), "AI：Claude（予備）");
  assert.equal(formatAiLabel("anthropic", null), "AI：Claude（予備）");
});

test("provider が無ければ何も出さない。知らない provider はそのまま", () => {
  assert.equal(formatAiLabel("", "m"), null);
  assert.equal(formatAiLabel(undefined, undefined), null);
  assert.equal(formatAiLabel("other", "m"), "AI：other");
});
