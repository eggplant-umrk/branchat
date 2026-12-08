// AI の料金の表と金額の計算（lib/ai/pricing.ts）の単体テスト。

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { MODEL_PRICES, UNKNOWN_MODEL_PRICE, costUsd, priceOf } from "@/lib/ai/pricing";

describe("料金の表", () => {
  test("claude-haiku-5-5 は入力 0.10・出力 0.50 ドル、入力 10 万トークン超えは 0.50・2.50 ドル", () => {
    assert.deepEqual(MODEL_PRICES["claude-haiku-5-5"], {
      inputPerMTok: 0.1,
      outputPerMTok: 0.5,
      longContext: { overInputTokens: 100_000, inputPerMTok: 0.5, outputPerMTok: 2.5 },
    });
  });

  test("claude-sonnet-5-5 は入力 2・出力 10 ドル", () => {
    assert.deepEqual(MODEL_PRICES["claude-sonnet-5-5"], { inputPerMTok: 2, outputPerMTok: 10 });
  });

  test("知らないモデルは表のいちばん高い料金で数える", () => {
    assert.equal(priceOf("claude-something-new"), UNKNOWN_MODEL_PRICE);
    for (const price of Object.values(MODEL_PRICES)) {
      assert.ok(UNKNOWN_MODEL_PRICE.inputPerMTok >= price.inputPerMTok);
      assert.ok(UNKNOWN_MODEL_PRICE.outputPerMTok >= (price.longContext?.outputPerMTok ?? price.outputPerMTok));
    }
  });

  test("モデル名の大文字・前後の空白は気にしない", () => {
    assert.equal(priceOf(" Claude-Haiku-5-5 "), MODEL_PRICES["claude-haiku-5-5"]);
  });
});

describe("1 回の金額", () => {
  test("Haiku：入力 1 万・出力 2 千トークン = 0.001 + 0.001 = 0.002 ドル", () => {
    assert.equal(costUsd("claude-haiku-5-5", { inputTokens: 10_000, outputTokens: 2_000 }), 0.002);
  });

  test("Haiku：入力がちょうど 10 万トークンまでは安い料金、超えたら呼び出し全体を高い料金", () => {
    assert.equal(costUsd("claude-haiku-5-5", { inputTokens: 100_000, outputTokens: 1_000 }), 0.0105);
    // 100001 × 0.50 / 100 万 + 1000 × 2.50 / 100 万 = 0.0500005 + 0.0025 = 0.0525005 → 0.052501（切り上げ）
    assert.equal(costUsd("claude-haiku-5-5", { inputTokens: 100_001, outputTokens: 1_000 }), 0.052501);
  });

  test("Sonnet：入力 1 万・出力 2 千トークン = 0.02 + 0.02 = 0.04 ドル", () => {
    assert.equal(costUsd("claude-sonnet-5-5", { inputTokens: 10_000, outputTokens: 2_000 }), 0.04);
  });

  test("知らないモデル：入力 1 万・出力 2 千トークン = 0.1 + 0.1 = 0.2 ドル", () => {
    assert.equal(costUsd("mystery-model", { inputTokens: 10_000, outputTokens: 2_000 }), 0.2);
  });

  test("100 万分の 1 ドルより細かい端数は切り上げる（少なく数えない）", () => {
    // 1 トークン × 0.10 / 100 万 = 0.0000001 → 0.000001
    assert.equal(costUsd("claude-haiku-5-5", { inputTokens: 1, outputTokens: 0 }), 0.000001);
    assert.equal(costUsd("claude-haiku-5-5", { inputTokens: 0, outputTokens: 0 }), 0);
  });

  test("負のトークン数は 0 として数える", () => {
    assert.equal(costUsd("claude-haiku-5-5", { inputTokens: -5, outputTokens: -5 }), 0);
  });
});
