import { expect, test, type Page } from "@playwright/test";
import { SEED_PROJECT_NAME, SEED_USERS, seedPassword } from "../../scripts/seed-constants";

// 項目の画面の「カレンダーに追加」（第7周）。Google カレンダーの予定作成の URL を新しいタブで開くリンク。
// 先に：ローカルの Supabase（Docker）で db reset → npm run seed。Google には実際にはつながない（href を見るだけ）。

async function loginAndOpenProject(page: Page) {
  await page.goto("/login");
  await page.getByLabel("メールアドレス").fill(SEED_USERS[0].email);
  await page.getByLabel("パスワード", { exact: true }).fill(seedPassword());
  await page.locator("form").getByRole("button", { name: "ログイン", exact: true }).click();
  await page.waitForURL("**/projects");
  await page.getByRole("link", { name: SEED_PROJECT_NAME }).first().click();
  await page.waitForURL(/\/projects\/[0-9a-f-]+$/);
  return page.url();
}

async function openItem(page: Page, projectUrl: string, title: string) {
  await page.goto(projectUrl);
  await page.getByRole("link", { name: title }).first().click();
  await page.waitForURL(/\/items\/[0-9a-f-]+$/);
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
}

/** 今日から n 日後の終日（YYYYMMDD/次の日）。シードは UTC の日付で期限を入れている */
function allDay(n: number) {
  const ymd = (d: Date) => d.toISOString().slice(0, 10).replaceAll("-", "");
  const start = new Date(Date.now() + n * 86400000);
  const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate() + 1));
  return `${ymd(start)}/${ymd(end)}`;
}

test("期限のあるやること・見直す日のある保留には「カレンダーに追加」があり、日付の無い項目には出ない", async ({ page }) => {
  const projectUrl = await loginAndOpenProject(page);

  // やること（期限は 7 日後）
  await openItem(page, projectUrl, "料金プランの案を作る");
  const itemUrl = page.url();
  const link = page.getByRole("link", { name: /カレンダーに追加/ });
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", /noopener/);
  await expect(link).toHaveAttribute("rel", /noreferrer/);
  const href = new URL((await link.getAttribute("href"))!);
  expect(`${href.origin}${href.pathname}`).toBe("https://calendar.google.com/calendar/render");
  expect(href.searchParams.get("action")).toBe("TEMPLATE");
  expect(href.searchParams.get("text")).toBe("料金プランの案を作る");
  expect(href.searchParams.get("dates")).toBe(allDay(7));
  expect(href.searchParams.get("details")).toContain(itemUrl);

  // 保留（見直す日は 3 日後）
  await openItem(page, projectUrl, "ロゴの方向性");
  const pendingHref = new URL((await page.getByRole("link", { name: /カレンダーに追加/ }).getAttribute("href"))!);
  expect(pendingHref.searchParams.get("text")).toBe("ロゴの方向性");
  expect(pendingHref.searchParams.get("dates")).toBe(allDay(3));

  // 日付の無い決定には出ない
  await openItem(page, projectUrl, "対象は社内の議事録を使うチームにする");
  await expect(page.getByText("作成", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: /カレンダーに追加/ })).toHaveCount(0);
});
