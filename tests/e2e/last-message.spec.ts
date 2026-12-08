import { expect, test, type Page } from "@playwright/test";
import { box, enterDemoSkipped, keepPlainWords, switchTo } from "./helpers/demo";

// 第9周 I2：話し合いの一覧の 1 つ目に、最後の発言が「話し手：中身」で 1 行出る。
// 第9周 I4：デモの見本では、1 つ目は議事録ではなく短い会話の話し合い（migration 20261129000035_demo_sample_order）。
// 先に：ローカルの Supabase（Docker）で匿名ログインを有効にして起動し、npm run test:e2e で流す。AI は呼ばない。

const W = 375;
const TALK = "導入事例の資料、どれを使うか";
const FIRST = {
  sales: { title: TALK, line: /^鈴木：数字入りの版を金曜（\d+\/\d+）までに用意します。$/ },
  pta: { title: "申し送り書に何を書き足すか", line: "鈴木：ベルマークの集計が負担だという声も、書いておきましょうか？" },
  dev: { title: "次に出す機能をどれにするか", line: "自分：試してくれた人の声では、レシートのほうが多かったです。ただ、費用の見積もりはまだです。" },
} as const;

/** 見えている話し合いの一覧（Next.js 16 は前に開いた画面を隠して残すので、見えているものだけを見る） */
const panelOf = (page: Page) => page.locator('section[aria-labelledby="branches-heading"]:visible');

for (const scene of ["sales", "pta", "dev"] as const) {
  test(`デモの見本（${scene}）：一覧の 1 つ目は会話の話し合いで、最後の発言が短い 1 行で出る`, async ({ page }) => {
    await keepPlainWords(page);
    await enterDemoSkipped(page, scene);
    const first = panelOf(page).locator("li").first();
    await expect(first).toContainText(FIRST[scene].title);
    await expect(first.getByTestId("last-message-line")).toHaveText(FIRST[scene].line);
    // 元の項目の行は、話し手に見えないように「もとの項目：」で始まる（第9周 K2）
    await expect(first.getByText(/^もとの項目：(決定|やること|保留)／/)).toHaveCount(1);
  });
}

test("営業のデモ：一覧の 1 つ目に最後の発言が「話し手：中身」で 1 行出る。ほかの行には出ない。発言して戻ると新しい発言になる", async ({ page }) => {
  await keepPlainWords(page);
  const projectUrl = await enterDemoSkipped(page, "sales");
  const panel = panelOf(page);
  const rows = panel.locator("li");
  const line = panel.getByTestId("last-message-line");

  await expect(rows.first()).toContainText(TALK);
  expect(await rows.count()).toBeGreaterThan(1);
  // 1 つ目の行にだけ出る
  await expect(line).toHaveCount(1);
  await expect(rows.first().getByTestId("last-message-line")).toHaveText(FIRST.sales.line);
  // 1 行に収まっている
  expect(await line.evaluate((el) => el.textContent ?? "")).not.toContain("\n");
  expect((await box(line)).height).toBeLessThanOrEqual(20);

  // 話し合いを開いて発言し、戻ると新しい最後の発言（自分の発言も同じ形）
  const message = "見積書は明日の朝に送ります";
  await rows.first().getByRole("link").click();
  await page.waitForURL(/\/branches\/[0-9a-f-]+$/);
  await page.getByTestId("message-input").fill(message);
  await page.locator('[data-tour="composer"]:visible').getByRole("button", { name: "送信" }).click();
  await expect(page.locator('[data-testid="message-item"]:visible', { hasText: message })).toHaveCount(1);
  await expect(page.locator('[data-testid="message-item"][data-pending="true"]')).toHaveCount(0);
  await page.goBack();
  await page.waitForURL(projectUrl);
  await expect(line).toHaveText(`営業：${message}`);

  // PM の視点に切り替えても、話し手は発言した人のまま
  await switchTo(page, "PM");
  await expect(line).toHaveText(`営業：${message}`);
});

test("幅 375：最後の発言は 1 行で切れ、画面も一覧も横にはみ出さない", async ({ page }) => {
  await page.setViewportSize({ width: W, height: 740 });
  await keepPlainWords(page);
  const projectUrl = await enterDemoSkipped(page, "sales");
  const panel = panelOf(page);
  const line = panel.getByTestId("last-message-line");
  await expect(line).toHaveCount(1);

  // 見本の最後の発言は短いので、改行のある長い発言をして戻り、画面の幅で切れることを確かめる
  const long = "見積書は明日の朝に送ります。\n保守は月額と年額の両方を載せ、値引きは 5% までにします。先方の返事が来たら、この話し合いに書きます。";
  await panel.locator("li").first().getByRole("link").click();
  await page.waitForURL(/\/branches\/[0-9a-f-]+$/);
  await page.getByTestId("message-input").fill(long);
  await page.locator('[data-tour="composer"]:visible').getByRole("button", { name: "送信" }).click();
  await expect(page.locator('[data-testid="message-item"]:visible', { hasText: "先方の返事が来たら" })).toHaveCount(1);
  await expect(page.locator('[data-testid="message-item"][data-pending="true"]')).toHaveCount(0);
  await page.goBack();
  await page.waitForURL(projectUrl);
  await expect(line).toHaveText(/^営業：見積書は明日の朝に送ります。 保守は/);
  expect(await line.evaluate((el) => el.textContent ?? "")).not.toContain("\n");
  expect(await line.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  const b = await box(line);
  expect(b.height).toBeLessThanOrEqual(20);
  expect(b.x).toBeGreaterThanOrEqual(0);
  expect(b.x + b.width).toBeLessThanOrEqual(W);
  const p = await box(panel);
  expect(p.x + p.width).toBeLessThanOrEqual(W);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(W);
});
