// 使い方の案内の 3 歩目で AI が使えなかったときの見本の下書き（components/tour/sampleDraft.ts、12/3）
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  SAMPLE_ITEM_BODY,
  SAMPLE_NOTE,
  branchIdOfMergePath,
  sampleAwareText,
  sampleDraftItems,
  sampleReasonOf,
} from "@/components/tour/sampleDraft";
import { isDraftStep, PAIR_STEPS, SOLO_STEPS } from "@/components/tour/tourSteps";
// lib/ai/handlers.ts はサーバー専用で読み込めないので、文言はそのまま写す（変えたらここも合わせる）
const demoLimitMessage = (n: number) => `デモでは、AI の下書きは 1 日 ${n} 回までです。今日の分を使い切りました。`;
const costLimitMessage = (usd: number) => `今日の AI の上限（${usd} ドル相当）に達しました。明日もう一度試してください。`;
const CLAUDE_COST_LIMIT_MESSAGE = "今日の AI の上限に達しました。AI 以外の機能はそのまま使えます。";

describe("見本に切り替える理由", () => {
  test("回数切れ（デモ・ふつう）は count", () => {
    assert.equal(sampleReasonOf(429, demoLimitMessage(5)), "count");
    assert.equal(sampleReasonOf(429, "今日の AI の利用回数の上限（30 回）に達しました。"), "count");
  });
  test("金額の上限（全員・Claude の分）は cost", () => {
    assert.equal(sampleReasonOf(429, costLimitMessage(10)), "cost");
    assert.equal(sampleReasonOf(429, CLAUDE_COST_LIMIT_MESSAGE), "cost");
  });
  test("AI の失敗・使えない・つながらないは failed", () => {
    for (const s of [500, 502, 503, 504]) assert.equal(sampleReasonOf(s, "x"), "failed");
    assert.equal(sampleReasonOf(null, "サーバーにつながりません。"), "failed");
  });
  test("入力の誤り・ログイン切れ・権限なし・準備中は切り替えない", () => {
    for (const s of [400, 401, 404, 501]) assert.equal(sampleReasonOf(s, "x"), null);
  });
  test("一言は「見本の下書きを表示しています」と正直に言う", () => {
    assert.equal(SAMPLE_NOTE.count, "AI の回数を使い切ったため、見本の下書きを表示しています。");
    for (const note of Object.values(SAMPLE_NOTE)) assert.ok(note.includes("見本の下書き"));
  });
});

describe("見本の項目", () => {
  const today = new Date(2026, 11, 3); // 12/3（木）
  for (const scene of ["sales", "pta", "dev", null] as const) {
    test(`${scene ?? "ふつう"}：決まったこと 1 つとやること 1 つ。期限は今日以降。本文で見本と分かる`, () => {
      const items = sampleDraftItems(scene, today);
      assert.deepEqual(items.map((i) => [i.op, i.kind]), [
        ["add", "decision"],
        ["add", "task"],
      ]);
      for (const i of items) {
        assert.ok(i.title && i.title.length > 0);
        assert.equal(i.body, SAMPLE_ITEM_BODY);
        assert.deepEqual(i.source_message_ids, []);
      }
      assert.match(items[1].due_date ?? "", /^\d{4}-\d{2}-\d{2}$/);
      assert.ok((items[1].due_date ?? "") >= "2026-12-03");
    });
  }
  test("営業の期限は見本の発言と同じ金曜（12/3 なら 12/11）", () => {
    assert.equal(sampleDraftItems("sales", today)[1].due_date, "2026-12-11");
  });
});

describe("案内での使い方", () => {
  test("3 歩目（draft）のときだけ見本に切り替える", () => {
    const draftAt = (flow: "pair" | "solo") => (flow === "pair" ? PAIR_STEPS : SOLO_STEPS).findIndex((s) => s.id === "draft");
    assert.equal(isDraftStep({ status: "active", step: draftAt("pair"), flow: "pair" }), true);
    assert.equal(isDraftStep({ status: "active", step: draftAt("solo"), flow: "solo" }), true);
    assert.equal(isDraftStep({ status: "active", step: draftAt("pair") + 1, flow: "pair" }), false);
    assert.equal(isDraftStep({ status: "done" }), false);
    assert.equal(isDraftStep(null), false);
  });
  test("反映のお願いの画面の URL から話し合いの id", () => {
    assert.equal(branchIdOfMergePath("/projects/p1/branches/b1/merge"), "b1");
    assert.equal(branchIdOfMergePath("/projects/p1/branches/b1"), null);
    assert.equal(branchIdOfMergePath(null), null);
  });
  test("4 歩目の吹き出しで「AI が作った」と言わない", () => {
    for (const step of [...PAIR_STEPS, ...SOLO_STEPS]) {
      for (const text of [step.body, step.bodyFallback ?? ""]) {
        assert.ok(!sampleAwareText(text).includes("AI が作った"), `${step.id}: ${text}`);
      }
    }
  });
});
