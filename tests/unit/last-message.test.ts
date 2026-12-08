// components/project/lastMessage.ts（話し合いの一覧の 1 つ目に出す最後の発言）の単体テスト

import assert from "node:assert/strict";
import { test } from "node:test";
import { lastMessageLine, toOneLine } from "@/components/project/lastMessage";

const base = { personName: "PM", agentName: null, isDemo: true };

test("改行は空白に置き換え、続いた空白は 1 つにする", () => {
  assert.equal(toOneLine("  一行目\r\n・二行目\n\n　三行目  "), "一行目 ・二行目 三行目");
});

test("長い文は切って「…」を付ける。ちょうどの長さなら切らない。絵文字の途中で切らない", () => {
  assert.equal(toOneLine("あいうえお", 5), "あいうえお");
  assert.equal(toOneLine("あいうえおか", 5), "あいうえお…");
  assert.equal(toOneLine("あ\u{1F600}い", 2), "あ\u{1F600}…");
  assert.equal([...toOneLine("あ".repeat(10000))].length, 101);
});

test("「話し手：中身」の形。議事録の見出しは話し手にしない", () => {
  assert.equal(lastMessageLine({ ...base, body: "了解です\nやります" }), "PM：了解です やります");
  assert.equal(lastMessageLine({ ...base, body: "【議事録】11/27 打ち合わせ" }), "PM：【議事録】11/27 打ち合わせ");
});

test("デモの見本の発言は、札の名前が話し手になる。デモでなければ札は本文のまま", () => {
  const body = "【営業 田中】見積書を出します。";
  assert.equal(lastMessageLine({ ...base, body }), "田中：見積書を出します。");
  assert.equal(lastMessageLine({ ...base, body, isDemo: false }), `PM：${body}`);
});

test("AI セッションの発言・退会した人の発言", () => {
  assert.equal(
    lastMessageLine({ ...base, body: "【営業 田中】作りました", agentName: "一覧画面担当" }),
    "AI セッション（一覧画面担当）：【営業 田中】作りました",
  );
  assert.equal(lastMessageLine({ ...base, body: "はい", personName: null }), "（退会したユーザー）：はい");
});
