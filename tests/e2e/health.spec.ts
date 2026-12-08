import { expect, test } from "@playwright/test";

// 公開版の確かめ口（/api/health）。ログイン無しで、DB を 1 回読んで「ok」と時刻と版の印だけ返す（第8周）
test("確かめ口はログイン無しで 200 と ok・時刻・版の印だけを返し、使い回しの保存をさせない", async ({ request }) => {
  const res = await request.get("/api/health");
  expect(res.status()).toBe(200);
  expect(res.headers()["cache-control"]).toContain("no-store");
  const body = await res.json();
  expect(Object.keys(body).sort()).toEqual(["ok", "time", "version"]);
  expect(body.ok).toBe(true);
  expect(Number.isNaN(Date.parse(body.time))).toBe(false);
  // 版の印は commit の短い番号（英数字 7〜12 文字）か、ソースの中身の印（src-…）か、取れなければ "unknown"
  expect(body.version).toMatch(/^([0-9A-Za-z]{7,12}|src-[0-9a-f]{7}|unknown)$/);
});
