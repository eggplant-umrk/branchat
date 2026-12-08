import { expect, test, type Page } from "@playwright/test";
import { TOUR_KEY, ROLE, box, enterDemo, fakeAi, keepPlainWords, overlaps, switchTo } from "./helpers/demo";

// 案内を 3 つの場面で最後まで通す（第9周：質問 9 の見本の並びの変更に合わせて。営業は tour.spec.ts で通す）。
// 吹き出しの指す所が見え、吹き出しに隠れず、見本の中身（議事録・会話）とずれていないこと。
// 先に：ローカルの Supabase（Docker）で db reset → npm run seed

const TITLES = ["もちつき大会の係を決める", "会費の案内を配る"];
const TITLE_RE = /もちつき大会の係を決める|会費の案内を配る/;
const PROJECT = /\/projects\/[0-9a-f-]+$/;

/** いまの吹き出し（歩みの番号つき） */
function bubble(page: Page, n: number, total: number) {
  return page.getByRole("dialog").filter({ hasText: `使い方 ${n} / ${total}` }).first();
}

/** 指す所（切り抜き）が画面に見え、吹き出しに隠れていないこと */
async function expectTargetClear(page: Page, selector: string, n: number, total: number) {
  const target = page.locator(`${selector}:visible`).first();
  await expect(target).toBeVisible();
  const b = bubble(page, n, total);
  await expect(b).toBeVisible();
  await page.waitForTimeout(400);
  expect(overlaps(await box(b), await box(target))).toBe(false);
  return target;
}

test("PTA：7 歩を最後まで（会長に切り替えて反映し、役員に戻って閉じる）", async ({ page }) => {
  const total = 7;
  await keepPlainWords(page);
  await fakeAi(page, TITLES, "decision");
  await enterDemo(page, "pta");
  await expect(page.getByRole("button", { name: "アカウントのメニュー" })).toContainText(`${ROLE.pta.member}（あなた）`);
  await (await expectTargetClear(page, '[data-tour="new-branch-top"]', 1, total)).click();
  // 見本の題名が入り、切り抜きが題名の欄へ移るのを待ってから押す（移る前の押下は案内が受け付けない）
  await expect(bubble(page, 1, total)).toContainText("見本の題名を入れておきました");
  await expect(page.locator('[data-tour="branch-form"]:visible').getByRole("textbox").first()).not.toHaveValue("");
  // 移りきる前の押下は案内が受け付けないので、進むまで押し直す
  await expect(async () => {
    await page.locator('[data-tour="branch-form"]:visible').getByRole("button", { name: /^(話し合いを始める|ブランチを切る)$/ }).click({ timeout: 3_000 });
    await page.waitForURL(/\/branches\/[0-9a-f-]+$/, { timeout: 5_000 });
  }).toPass({ timeout: 40_000 });
  await (await expectTargetClear(page, '[data-tour="composer"]', 2, total)).getByRole("button", { name: "送信" }).click();
  await (await expectTargetClear(page, '[data-tour="draft-button"]', 3, total)).click();
  await page.waitForURL(/\/merge$/, { timeout: 30_000 });
  await (await expectTargetClear(page, '[data-tour="open-request"]', 4, total)).click();
  await expect(page.getByTestId("merge-request-status")).toHaveText("確かめ待ち");
  // 5 歩目：会長に切り替える
  await expectTargetClear(page, '[data-testid="perspective-switch"]', 5, total);
  await switchTo(page, ROLE.pta.owner);
  // 6 歩目：反映する（窓に OK）
  page.once("dialog", (d) => void d.accept());
  await (await expectTargetClear(page, '[data-tour="merge-request"]', 6, total)).click();
  await page.waitForURL(PROJECT, { timeout: 30_000 });
  // 7 歩目：一覧の「いま載った」項目（見本の議事録ではなく、今作ったもの）を指し、役員に戻って閉じる
  const placed = await expectTargetClear(page, '[data-tour="just-placed"]', 7, total);
  await expect(placed).toContainText(TITLE_RE);
  await bubble(page, 7, total).getByRole("button", { name: `${ROLE.pta.member}に戻る` }).click();
  await expect(page.getByRole("button", { name: "アカウントのメニュー" })).toContainText(`${ROLE.pta.member}（あなた）`, {
    timeout: 20_000,
  });
  await bubble(page, 7, total).getByRole("button", { name: "閉じる" }).click();
  await expect(page.getByTestId("tour-bubble")).toHaveCount(0);
  expect(await page.evaluate((key) => localStorage.getItem(key), TOUR_KEY)).toContain("done");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1280);
});

test("PTA・開発者：案内を飛ばして入り直しても、話し合いの一覧の 1 つ目は会話の話し合いで、題名と最後の発言がずれない", async ({ page }) => {
  await keepPlainWords(page);
  for (const scene of ["pta", "dev"] as const) {
    await page.goto(`/demo?scene=${scene}`);
    await page.waitForURL(PROJECT, { timeout: 60_000 });
    const line = page.getByTestId("last-message-line");
    await expect(line).toHaveCount(1);
    const text = await line.innerText();
    // 短い会話の 1 行（議事録の長い文ではない）。行の話し合いの題名が議事録・作業の記録ではない
    expect(text).not.toContain("議事録");
    expect(text.length).toBeLessThanOrEqual(130);
    const row = page.locator("a").filter({ has: line });
    await expect(row).not.toContainText("議事録");
    await page.getByRole("button", { name: "ログアウト" }).click();
    await page.waitForURL(/\/$|\/login/);
  }
});

test("開発者：5 歩を最後まで（自分で出して自分で反映し、閉じる）", async ({ page }) => {
  const total = 5;
  await keepPlainWords(page);
  await fakeAi(page, TITLES, "decision");
  await enterDemo(page, "dev");
  await (await expectTargetClear(page, '[data-tour="new-branch-top"]', 1, total)).click();
  // 見本の題名が入り、切り抜きが題名の欄へ移るのを待ってから押す（移る前の押下は案内が受け付けない）
  await expect(bubble(page, 1, total)).toContainText("見本の題名を入れておきました");
  await expect(page.locator('[data-tour="branch-form"]:visible').getByRole("textbox").first()).not.toHaveValue("");
  // 移りきる前の押下は案内が受け付けないので、進むまで押し直す
  await expect(async () => {
    await page.locator('[data-tour="branch-form"]:visible').getByRole("button", { name: /^(話し合いを始める|ブランチを切る)$/ }).click({ timeout: 3_000 });
    await page.waitForURL(/\/branches\/[0-9a-f-]+$/, { timeout: 5_000 });
  }).toPass({ timeout: 40_000 });
  await (await expectTargetClear(page, '[data-tour="composer"]', 2, total)).getByRole("button", { name: "送信" }).click();
  await (await expectTargetClear(page, '[data-tour="draft-button"]', 3, total)).click();
  await page.waitForURL(/\/merge$/, { timeout: 30_000 });
  page.once("dialog", (d) => void d.accept());
  await (await expectTargetClear(page, '[data-tour="merge-request"]', 4, total)).click();
  await page.waitForURL(PROJECT, { timeout: 30_000 });
  const placed = await expectTargetClear(page, '[data-tour="just-placed"]', 5, total);
  await expect(placed).toContainText(TITLE_RE);
  await bubble(page, 5, total).getByRole("button", { name: "閉じる" }).click();
  await expect(page.getByTestId("tour-bubble")).toHaveCount(0);
  expect(await page.evaluate((key) => localStorage.getItem(key), TOUR_KEY)).toContain("done");
});
