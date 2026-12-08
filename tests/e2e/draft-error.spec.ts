import { expect, test, type Page } from "@playwright/test";
import { FIRST_STEP, TOUR_KEY, box, enterDemo, fakeAi, overlaps } from "./helpers/demo";

// 第9周 Q1：案内の 3 歩目で AI が失敗したとき、失敗の知らせが吹き出しの裏に隠れず読めて、
// もう一度押す・飛ばすのどちらもできる。
// 12/3 から、回数切れ・金額の上限・AI の失敗（429・5xx・つながらない）では見本の下書きで先へ進む（tour-sample-draft.spec.ts）。
// ここでは、見本に切り替えない失敗（400：入力の誤りなど）で、知らせの見え方を確かめる。
// 先に：ローカルの Supabase（Docker）で匿名ログインを有効にして起動し、npm run test:e2e で流す。
// 実際の AI は呼ばない（偽の失敗と偽の応答）。

const CASES = [
  { status: 400, error: "話し合いの中身を読み取れませんでした。少し直してから、もう一度押してください（偽の失敗の文です。狭い画面では折り返します）。" },
];

const draftStep = (page: Page) => page.getByRole("dialog", { name: "AI に下書きを作らせる" });
const draftButton = (page: Page) => page.locator('[data-tour="draft-button"]:visible');

/** AI の下書きの API を失敗にすげ替える。呼ばれた回数を返す */
async function failAi(page: Page, status: number, error: string) {
  let calls = 0;
  await page.route("**/api/ai/merge-draft", async (route) => {
    calls += 1;
    await route.fulfill({ status, contentType: "application/json", body: JSON.stringify({ error }) });
  });
  return () => calls;
}

/** 案内の 1・2 歩目を進めて、3 歩目を出す */
async function toDraftStep(page: Page) {
  await enterDemo(page, "sales");
  await page.locator('[data-tour="new-branch-top"]:visible').click();
  await expect(page.getByRole("dialog", { name: FIRST_STEP })).toContainText("見本の題名を入れておきました");
  // 切り抜きが題名の欄へ移りきる前の押下は案内が受け付けないので、進むまで押し直す（tour-scenes.spec.ts と同じ）
  await expect(async () => {
    await page
      .locator('[data-tour="branch-form"]:visible')
      .getByRole("button", { name: "話し合いを始める" })
      .click({ timeout: 3_000 });
    await page.waitForURL(/\/branches\/[0-9a-f-]+$/, { timeout: 5_000 });
  }).toPass({ timeout: 40_000 });
  await expect(page.getByTestId("message-input")).not.toHaveValue("");
  await page.locator('[data-tour="composer"]:visible').getByRole("button", { name: "送信" }).click();
  await expect(draftStep(page)).toBeVisible({ timeout: 20_000 });
  await expect(draftButton(page)).toBeEnabled();
}

/** 失敗の知らせが画面の中でいちばん手前に見え、吹き出しは知らせにも押す所にも重ならない */
async function expectErrorReadable(page: Page, error: string) {
  const alert = page.locator('[data-tour="draft-notice"]:visible');
  await expect(alert).toHaveText(error);
  await expect(alert).toHaveAttribute("role", "alert");
  await expect(async () => {
    await expect(alert).toBeInViewport({ ratio: 1, timeout: 500 });
    const a = await box(alert);
    const bubble = await box(draftStep(page));
    expect(overlaps(a, bubble)).toBe(false);
    expect(overlaps(await box(draftButton(page)), bubble)).toBe(false);
    const vp = page.viewportSize()!;
    expect(bubble.y).toBeGreaterThanOrEqual(0);
    expect(bubble.y + bubble.height).toBeLessThanOrEqual(vp.height);
    expect(bubble.x).toBeGreaterThanOrEqual(0);
    expect(bubble.x + bubble.width).toBeLessThanOrEqual(vp.width);
  }).toPass({ timeout: 5_000 });
  // 覆い（押しても素通りなので、当たりでは分からない）より手前に、白地で出ている
  const overlay = page.locator('[data-testid="tour-overlay"]:visible');
  const overlayZ = await overlay.evaluate((el) => Number(getComputedStyle(el).zIndex));
  const look = await alert.evaluate((el) => {
    const s = getComputedStyle(el);
    return { z: Number(s.zIndex), position: s.position };
  });
  expect(look.position).toBe("relative");
  expect(look.z).toBeGreaterThan(overlayZ);
  await expect(alert).toHaveClass(/bg-white/);
}

for (const width of [375, 1280] as const) {
  for (const { status, error } of CASES) {
    test(`幅 ${width}：3 歩目で AI が ${status} でも、知らせが吹き出しに隠れず、もう一度押すと次へ進む`, async ({ page }) => {
      await page.setViewportSize(width === 375 ? { width, height: 740 } : { width, height: 720 });
      const calls = await failAi(page, status, error);
      await toDraftStep(page);
      await draftButton(page).click();
      await expectErrorReadable(page, error);
      // もう一度失敗しても同じ
      await draftButton(page).click();
      await expect.poll(calls).toBe(2);
      await expect(draftButton(page)).toBeEnabled();
      await expectErrorReadable(page, error);
      // ほかの所（話し合いの状態の札）を押して吹き出しの一言が増えても隠れない
      await page.getByTestId("branch-state").click();
      await expect(draftStep(page).getByTestId("tour-nudge-hint")).toBeVisible();
      await expectErrorReadable(page, error);
      // 成功にすげ替えて、もう一度押すと次の歩みへ
      await page.unroute("**/api/ai/merge-draft");
      await fakeAi(page, ["見積もりを金曜までに作る"]);
      await draftButton(page).click();
      await page.waitForURL(/\/merge$/, { timeout: 30_000 });
      await expect(page.getByRole("dialog", { name: "反映のお願いを出す" })).toContainText("使い方 4 / 7");
    });
  }

  test(`幅 ${width}：3 歩目で AI が失敗したあと、飛ばせる（知らせは残る）`, async ({ page }) => {
    await page.setViewportSize(width === 375 ? { width, height: 740 } : { width, height: 720 });
    const { status, error } = CASES[0];
    await failAi(page, status, error);
    await toDraftStep(page);
    await draftButton(page).click();
    await expectErrorReadable(page, error);
    await draftStep(page).getByRole("button", { name: "飛ばす" }).click();
    await expect(page.getByTestId("tour-bubble")).toHaveCount(0);
    await expect(page.locator('[data-testid="tour-overlay"]:visible')).toHaveCount(0);
    expect(await page.evaluate((key) => localStorage.getItem(key), TOUR_KEY)).toContain("skipped");
    // 知らせは残り、手前に出す見た目は元に戻る
    const alert = page.locator('[data-tour="draft-notice"]:visible');
    await expect(alert).toHaveText(error);
    expect(await alert.evaluate((el) => getComputedStyle(el).position)).toBe("static");
  });
}
