// Google カレンダーに予定を入れるリンク（第7周）。
// Google カレンダーの予定作成の URL を作るだけ（OAuth・API は使わない。新しいタブで開き、保存は使う人が押す）。
// 日付は終日の予定：dates=YYYYMMDD/YYYYMMDD で、終わりの日は次の日（Google の終日の決まり）。
// 単体テストは tests/unit/calendar.test.ts

/** 予定のもとにする項目（main_items の一部） */
export type CalendarItem = {
  id: string;
  kind: "decision" | "task" | "pending";
  status: "open" | "done" | "superseded";
  title: string;
  due_date: string | null;
  next_review_date: string | null;
};

/** 画面のボタンの言葉（git の言葉が無いので、エンジニアモードでも同じ） */
export const CALENDAR_LINK_LABEL = "カレンダーに追加";

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** "2026-12-31" → ["20261231", "20270101"]（終日の始まりと、次の日）。形が違えば null */
export function allDayRange(date: string): [string, string] | null {
  const m = DATE_RE.exec(date.slice(0, 10));
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const start = new Date(Date.UTC(y, mo - 1, d));
  // 2026-02-30 のような無い日付は作らない
  if (start.getUTCFullYear() !== y || start.getUTCMonth() !== mo - 1 || start.getUTCDate() !== d) return null;
  const end = new Date(Date.UTC(y, mo - 1, d + 1));
  return [toYmd(start), toYmd(end)];
}

function toYmd(d: Date): string {
  const y = String(d.getUTCFullYear()).padStart(4, "0");
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}${m}${day}`;
}

/** 予定にする日付：やることは期限、保留は見直す日。それ以外（決定・終わった項目・日付なし）は null */
export function calendarDate(item: Pick<CalendarItem, "kind" | "status" | "due_date" | "next_review_date">): string | null {
  if (item.status !== "open") return null;
  if (item.kind === "task") return item.due_date || null;
  if (item.kind === "pending") return item.next_review_date || null;
  return null;
}

/**
 * 項目から Google カレンダーの予定作成の URL を作る。日付が無ければ null（ボタンを出さない）。
 * origin は branchat のオリジン（画面では window.location.origin）。説明に項目の画面へのリンクを入れる。
 */
export function googleCalendarUrl(item: CalendarItem, projectId: string, origin: string): string | null {
  const date = calendarDate(item);
  if (!date) return null;
  const range = allDayRange(date);
  if (!range) return null;
  const itemUrl = `${origin.replace(/\/+$/, "")}/projects/${encodeURIComponent(projectId)}/items/${encodeURIComponent(item.id)}`;
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: item.title,
    dates: `${range[0]}/${range[1]}`,
    details: `branchat の項目\n${itemUrl}`,
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}
