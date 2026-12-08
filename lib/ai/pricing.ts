// AI の料金の表と、1 回の呼び出しの金額の計算（米ドル）。
// アプリ側の 1 日の上限（AI_DAILY_COST_LIMIT_USD）は、ここで計算した金額の合計で判断する。
//
// 確かめた日：2026-11-28
// 資料：
//   Claude：claude-api（Anthropic の公式の資料）の 2026-11-03 時点の料金表（100 万トークンあたり、標準の料金）
//     claude-haiku-5-5  入力 $0.10・出力 $0.50。入力が 10 万トークンを超える呼び出しは $0.50・$2.50
//     claude-sonnet-5-5 入力 $2.00・出力 $10.00
//     claude-opus-5-5   入力 $4.00・出力 $20.00
//     いちばん高い行は claude-fable-5-1 など（入力 $10.00・出力 $50.00）
//   Gemini：docs/cost_estimate.md（https://aistudio.google.com/docs/pricing、2026-11-28 に担当 D が確認）
//     gemini-3.5-flash-lite・gemini-2.5-flash 入力 $0.30・出力 $2.50（有料のときの料金）
//     無料枠では実際には 0 円だが、お金を守る方を優先して有料のときの料金で数える
//
// 知らないモデルは、高い方（表のいちばん高い行）の料金で数える（少なく数えて上限を超えないように）。
// 出力のトークンには考える過程（thinking）も入る（どちらの AI も出力として請求される）。

import type { AiUsage } from "./types";

export const PRICING_CHECKED_ON = "2026-11-28";
export const PRICING_SOURCE = "claude-api の料金表（2026-11-03 時点）と docs/cost_estimate.md（Gemini）";

/** 100 万トークンあたりの料金（米ドル） */
export type ModelPrice = {
  inputPerMTok: number;
  outputPerMTok: number;
  /** 入力がこのトークン数を超える呼び出しは、呼び出し全体を高い料金で数える */
  longContext?: { overInputTokens: number; inputPerMTok: number; outputPerMTok: number };
};

export const MODEL_PRICES: Readonly<Record<string, ModelPrice>> = {
  "claude-haiku-5-5": {
    inputPerMTok: 0.1,
    outputPerMTok: 0.5,
    longContext: { overInputTokens: 100_000, inputPerMTok: 0.5, outputPerMTok: 2.5 },
  },
  "claude-sonnet-5-5": { inputPerMTok: 2, outputPerMTok: 10 },
  "claude-opus-5-5": { inputPerMTok: 4, outputPerMTok: 20 },
  "gemini-3.5-flash-lite": { inputPerMTok: 0.3, outputPerMTok: 2.5 },
  "gemini-2.5-flash": { inputPerMTok: 0.3, outputPerMTok: 2.5 },
};

/** 表に無いモデルの料金（表のいちばん高い行：claude-fable-5-1 などの入力 $10・出力 $50） */
export const UNKNOWN_MODEL_PRICE: ModelPrice = { inputPerMTok: 10, outputPerMTok: 50 };

export function priceOf(model: string): ModelPrice {
  return MODEL_PRICES[model.trim().toLowerCase()] ?? UNKNOWN_MODEL_PRICE;
}

/** 1 回の呼び出しの金額（米ドル）。小数第 6 位（0.000001 ドル）で切り上げる（少なく数えないように） */
export function costUsd(model: string, usage: AiUsage): number {
  const price = priceOf(model);
  const input = Math.max(0, usage.inputTokens);
  const output = Math.max(0, usage.outputTokens);
  const rate =
    price.longContext && input > price.longContext.overInputTokens
      ? { inputPerMTok: price.longContext.inputPerMTok, outputPerMTok: price.longContext.outputPerMTok }
      : price;
  const raw = (input * rate.inputPerMTok + output * rate.outputPerMTok) / 1_000_000;
  // 浮動小数の誤差で 1 つ上に切り上がらないよう、先に 1e-9 の桁で丸めてから切り上げる
  return Math.ceil(Math.round(raw * 1e9) / 1e3) / 1e6;
}
