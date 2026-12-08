// lib/calendar.ts の単体テスト（npm run test:unit）

import { test } from "node:test";
import assert from "node:assert/strict";
import { allDayRange, calendarDate, googleCalendarUrl, CALENDAR_LINK_LABEL, type CalendarItem } from "../../lib/calendar";
import { toWords } from "../../lib/words";

const ORIGIN = "https://branchat.lolipop-now.app";
const PID = "11111111-1111-1111-1111-111111111111";

function item(over: Partial<CalendarItem>): CalendarItem {
  return {
    id: "22222222-2222-2222-2222-222222222222",
    kind: "task",
    status: "open",
    title: "見積もりを送る",
    due_date: null,
    next_review_date: null,
    ...over,
  };
}

function parse(url: string) {
  const u = new URL(url);
  return { base: `${u.origin}${u.pathname}`, p: u.searchParams };
}

test("やることは期限の日の終日（終わりは次の日）", () => {
  const url = googleCalendarUrl(item({ due_date: "2026-12-10" }), PID, ORIGIN);
  assert.ok(url);
  const { base, p } = parse(url);
  assert.equal(base, "https://calendar.google.com/calendar/render");
  assert.equal(p.get("action"), "TEMPLATE");
  assert.equal(p.get("text"), "見積もりを送る");
  assert.equal(p.get("dates"), "20261210/20261211");
});

test("保留は見直す日の終日", () => {
  const url = googleCalendarUrl(item({ kind: "pending", next_review_date: "2026-12-03", due_date: "2026-12-20" }), PID, ORIGIN);
  assert.ok(url);
  assert.equal(parse(url).p.get("dates"), "20261203/20261204");
});

test("説明に branchat の項目へのリンクが入る（末尾の / は重ねない）", () => {
  const url = googleCalendarUrl(item({ due_date: "2026-12-10" }), PID, `${ORIGIN}/`);
  assert.ok(url);
  const details = parse(url).p.get("details") ?? "";
  assert.ok(details.includes(`${ORIGIN}/projects/${PID}/items/22222222-2222-2222-2222-222222222222`));
  assert.ok(!details.includes("app//projects"));
});

test("題名と説明の文字は符号化される（& # 空白 改行 日本語）", () => {
  const title = "A&B #1 打ち合わせ?x=1 100%";
  const url = googleCalendarUrl(item({ title, due_date: "2026-12-10" }), PID, ORIGIN);
  assert.ok(url);
  const query = url.split("?")[1];
  assert.ok(!query.includes("#"));
  assert.ok(!query.includes(" "));
  assert.ok(!/[぀-ヿ一-鿿]/.test(query));
  assert.equal(parse(url).p.get("text"), title);
  assert.ok((parse(url).p.get("details") ?? "").includes("\n"));
  assert.equal(parse(url).p.getAll("action").length, 1);
});

test("日付が無いと作らない", () => {
  assert.equal(googleCalendarUrl(item({}), PID, ORIGIN), null);
  assert.equal(googleCalendarUrl(item({ kind: "pending", due_date: "2026-12-10" }), PID, ORIGIN), null);
  assert.equal(googleCalendarUrl(item({ kind: "task", next_review_date: "2026-12-10" }), PID, ORIGIN), null);
  assert.equal(googleCalendarUrl(item({ due_date: "" }), PID, ORIGIN), null);
});

test("決定・終わった項目には作らない", () => {
  assert.equal(googleCalendarUrl(item({ kind: "decision", due_date: "2026-12-10" }), PID, ORIGIN), null);
  assert.equal(googleCalendarUrl(item({ status: "done", due_date: "2026-12-10" }), PID, ORIGIN), null);
  assert.equal(googleCalendarUrl(item({ status: "superseded", due_date: "2026-12-10" }), PID, ORIGIN), null);
});

test("月末・年末・うるう年をまたぐ", () => {
  assert.deepEqual(allDayRange("2026-11-30"), ["20261130", "20261201"]);
  assert.deepEqual(allDayRange("2026-12-31"), ["20261231", "20270101"]);
  assert.deepEqual(allDayRange("2026-02-28"), ["20260228", "20260301"]);
  assert.deepEqual(allDayRange("2028-02-28"), ["20280228", "20280229"]);
  assert.deepEqual(allDayRange("2028-02-29"), ["20280229", "20280301"]);
});

test("形の違う日付・無い日付は作らない", () => {
  assert.equal(allDayRange("2026/12/10"), null);
  assert.equal(allDayRange("2026-02-30"), null);
  assert.equal(allDayRange(""), null);
  assert.equal(googleCalendarUrl(item({ due_date: "2026-13-01" }), PID, ORIGIN), null);
});

test("calendarDate：やることは期限、保留は見直す日", () => {
  assert.equal(calendarDate(item({ due_date: "2026-12-10", next_review_date: "2026-12-01" })), "2026-12-10");
  assert.equal(calendarDate(item({ kind: "pending", due_date: "2026-12-10", next_review_date: "2026-12-01" })), "2026-12-01");
});

test("ボタンの言葉はエンジニアモードでも同じ", () => {
  assert.equal(toWords(CALENDAR_LINK_LABEL, "engineer"), CALENDAR_LINK_LABEL);
});
