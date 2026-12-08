// components/demo/youMark.ts（「（あなた）」の付け方）の単体テスト

import assert from "node:assert/strict";
import { test } from "node:test";
import { withYou } from "@/components/demo/youMark";

test("いまログインしている人にだけ「（あなた）」を付ける。名前にもう「あなた」があれば付けない", () => {
  assert.equal(withYou("営業", true), "営業（あなた）");
  assert.equal(withYou("PM", false), "PM");
  assert.equal(withYou("会長", true), "会長（あなた）");
  assert.equal(withYou("あなた（デモ）", true), "あなた（デモ）");
  assert.equal(withYou("営業（あなた）", true), "営業（あなた）");
});
