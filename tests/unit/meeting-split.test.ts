// 議事録の分け方（lib/meeting.ts）の単体テスト
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MESSAGE_MAX_CHARS,
  buildMeetingMessages,
  charCount,
  describeImportProgress,
  normalizeMinutes,
  splitMeetingMinutes,
  validateMeetingForm,
} from "../../lib/meeting";

test("短い議事録は 1 つのまま", () => {
  assert.deepEqual(splitMeetingMinutes("議題1\n\n議題2"), ["議題1\n\n議題2"]);
});

test("空や空白だけなら何も出さない", () => {
  assert.deepEqual(splitMeetingMinutes(""), []);
  assert.deepEqual(splitMeetingMinutes("  \n\n 　 \n"), []);
  assert.deepEqual(buildMeetingMessages({ minutes: " \n " }), []);
});

test("改行コードをそろえ、前後の空行と行末の空白を落とす", () => {
  assert.equal(normalizeMinutes("\r\n\r\nあ  \r\nい　\r\n\r\n"), "あ\nい");
});

test("段落の切れ目で分け、段落をなるべくまとめて詰める", () => {
  const text = ["aaaa", "bbbb", "cccc", "dddd"].join("\n\n");
  // "aaaa\n\nbbbb" は 10 文字
  assert.deepEqual(splitMeetingMinutes(text, 10), ["aaaa\n\nbbbb", "cccc\n\ndddd"]);
  assert.deepEqual(splitMeetingMinutes(text, 9), ["aaaa", "bbbb", "cccc", "dddd"]);
});

test("3 つ以上の空行や空白だけの行も段落の切れ目として扱う", () => {
  assert.deepEqual(splitMeetingMinutes("aaaa\n\n\n\nbbbb\n  \ncccc", 4), ["aaaa", "bbbb", "cccc"]);
});

test("長すぎる段落は行の切れ目で分ける", () => {
  const paragraph = ["111", "222", "333"].join("\n");
  assert.deepEqual(splitMeetingMinutes(paragraph, 7), ["111\n222", "333"]);
});

test("長すぎる行は文字数で切る（サロゲートペアは途中で切らない）", () => {
  const line = "😀".repeat(5);
  const chunks = splitMeetingMinutes(line, 2);
  assert.deepEqual(chunks, ["😀😀", "😀😀", "😀"]);
  for (const c of chunks) assert.ok(charCount(c) <= 2);
});

test("どのかたまりも上限以内で、つなぐと元の文字がすべて残る", () => {
  const paragraphs = Array.from({ length: 40 }, (_, i) => `議題${i}：` + "あ".repeat(700 + i * 13));
  const text = paragraphs.join("\n\n");
  const chunks = splitMeetingMinutes(text);
  assert.ok(chunks.length > 1);
  for (const c of chunks) {
    assert.ok(charCount(c) <= MESSAGE_MAX_CHARS);
    assert.ok(c.trim() !== "");
  }
  assert.equal(chunks.join("\n\n"), text);
});

test("max が変な値なら例外", () => {
  assert.throws(() => splitMeetingMinutes("a", 0));
  assert.throws(() => splitMeetingMinutes("a", 1.5));
});

test("日付があれば先頭に付ける", () => {
  assert.deepEqual(buildMeetingMessages({ minutes: "本文", meetingDate: "2026-11-28" }), [
    "会議の日付：2026-11-28\n\n本文",
  ]);
  assert.deepEqual(buildMeetingMessages({ minutes: "本文", meetingDate: "" }), ["本文"]);
});

test("10000 文字ちょうどなら 1 通、超えたら見出し付きで分ける", () => {
  const exact = "あ".repeat(MESSAGE_MAX_CHARS);
  assert.deepEqual(buildMeetingMessages({ minutes: exact }), [exact]);

  const text = ["あ".repeat(6000), "い".repeat(6000), "う".repeat(6000)].join("\n\n");
  const messages = buildMeetingMessages({ minutes: text, meetingDate: "2026-11-28" });
  assert.equal(messages.length, 3);
  assert.ok(messages[0].startsWith("【議事録 1/3】\n会議の日付：2026-11-28\n\n"));
  assert.ok(messages[1].startsWith("【議事録 2/3】\n"));
  assert.ok(messages[2].startsWith("【議事録 3/3】\n"));
  for (const m of messages) assert.ok(charCount(m) <= MESSAGE_MAX_CHARS);
});

test("段落の無い長い議事録でも上限以内に収まる", () => {
  const messages = buildMeetingMessages({ minutes: "x".repeat(25000) });
  assert.equal(messages.length, 3);
  for (const m of messages) assert.ok(charCount(m) <= MESSAGE_MAX_CHARS);
});

test("入力の確かめ", () => {
  assert.deepEqual(validateMeetingForm({ title: "定例", meetingDate: "", minutes: "本文" }), {});
  assert.deepEqual(validateMeetingForm({ title: "定例", meetingDate: "2026-02-28", minutes: "本文" }), {});
  const errors = validateMeetingForm({ title: " ", meetingDate: "2026-02-30", minutes: "\n" });
  assert.ok(errors.title);
  assert.ok(errors.meetingDate);
  assert.ok(errors.minutes);
  assert.ok(validateMeetingForm({ title: "a".repeat(201), meetingDate: "", minutes: "x" }).title);
  assert.ok(validateMeetingForm({ title: "a", meetingDate: "", minutes: "x".repeat(200001) }).minutes);
});

test("どこまで入ったかの説明", () => {
  assert.match(describeImportProgress(3, 3), /3 件/);
  assert.match(describeImportProgress(0, 2), /1 件も入っていません/);
  assert.match(describeImportProgress(1, 3), /3 件のうち 1 件目まで入り、2 件目で止まりました/);
});
