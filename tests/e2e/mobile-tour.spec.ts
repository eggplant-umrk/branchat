import { expect, test, type Locator, type Page } from "@playwright/test";
import { FIRST_STEP, box, enterDemo } from "./helpers/demo";

// 第9周 P1：スマホで、キーボードが出たとき・読み込みで画面の中身がずれたとき・横向きにしたときも、
// 案内の吹き出しと光る枠が、見えている所・押す所からずれない。
// 先に：ローカルの Supabase（Docker）で匿名ログインを有効にして起動し、npm run test:e2e で流す。AI は呼ばない。

const W = 390;
const H = 740;
const KEYBOARD = 300;
/** 切り抜きの、押す所からのはみ出し（TourHelp の SPOT_PAD） */
const SPOT_PAD = 6;

/** window.visualViewport を偽のものにする（setKeyboard でキーボードの高さを決める） */
async function fakeVisualViewport(page: Page) {
  await page.addInitScript(() => {
    const fake = Object.assign(new EventTarget(), {
      keyboard: 0,
      offsetTop: 0,
      offsetLeft: 0,
      pageTop: 0,
      pageLeft: 0,
      scale: 1,
    });
    Object.defineProperty(fake, "width", { get: () => window.innerWidth });
    Object.defineProperty(fake, "height", { get: () => window.innerHeight - fake.keyboard });
    Object.defineProperty(window, "visualViewport", { configurable: true, value: fake });
  });
}

async function setKeyboard(page: Page, height: number) {
  await page.evaluate((h) => {
    const vv = window.visualViewport!;
    Object.assign(vv, { keyboard: h });
    vv.dispatchEvent(new Event("resize"));
  }, height);
}

/** 吹き出しの下の端 */
const bottomOf = async (bubble: Locator) => {
  const b = await box(bubble);
  return Math.round(b.y + b.height);
};

/** 枠が（何も言わなければ 1 秒以内に）、押す所から SPOT_PAD はみ出した所に来る */
async function expectSpotFollows(page: Page, target: Locator, timeout = 1_000) {
  const overlay = page.locator('[data-testid="tour-overlay"]:visible');
  await expect(async () => {
    const o = await overlay.boundingBox({ timeout: 500 });
    const t = await target.boundingBox({ timeout: 500 });
    expect(Math.abs(o!.x + SPOT_PAD - t!.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(o!.y + SPOT_PAD - t!.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(o!.width - SPOT_PAD * 2 - t!.width)).toBeLessThanOrEqual(1);
    expect(Math.abs(o!.height - SPOT_PAD * 2 - t!.height)).toBeLessThanOrEqual(1);
  }).toPass({ timeout, intervals: [100] });
}

test("幅 390：題名の欄に触れてキーボードが出たら、下に固定した案内は見えている所の中に上がり、閉じると元の場所に戻る", async ({ page }) => {
  await page.setViewportSize({ width: W, height: H });
  await fakeVisualViewport(page);
  const projectUrl = await enterDemo(page, "sales");
  const bubble = page.getByRole("dialog", { name: FIRST_STEP });
  await page.locator('[data-tour="new-branch-top"]:visible').click();
  await expect(bubble).toContainText("見本の題名を入れておきました");
  const form = page.locator('[data-tour="branch-form"]:visible');
  await expectSpotFollows(page, form, 15_000);
  await page.getByRole("textbox", { name: "話し合いの題名" }).click();

  // 押す所を画面の外へ動かす：案内は画面の下の小さな 1 行（欄がページの上のほうなら下へ、下のほうなら上へ動かす）
  const formTop = await form.evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
  await page.mouse.move(W / 2, H / 2);
  await page.mouse.wheel(0, formTop > H ? -20_000 : 20_000);
  await expect(bubble).toHaveAttribute("data-compact", "true");
  await expect.poll(() => bottomOf(bubble)).toBe(H - 8);
  await setKeyboard(page, KEYBOARD);
  await expect.poll(() => bottomOf(bubble)).toBe(H - KEYBOARD - 8);
  const compact = await box(bubble);
  expect(compact.y).toBeGreaterThanOrEqual(0);
  expect(compact.x).toBeGreaterThanOrEqual(0);
  expect(compact.x + compact.width).toBeLessThanOrEqual(W);
  await setKeyboard(page, 0);
  await expect.poll(() => bottomOf(bubble)).toBe(H - 8);

  // 「案内の場所へ戻る」は、キーボードが出ていても、欄を見えている所へ戻す
  await setKeyboard(page, KEYBOARD);
  await bubble.getByRole("button", { name: "案内の場所へ戻る" }).click();
  await expect(bubble).not.toHaveAttribute("data-compact", "true");
  await page.waitForTimeout(1_000);
  await expectSpotFollows(page, form);
  expect((await box(form)).y).toBeLessThan(H - KEYBOARD);

  // 押す所が無い画面の、下に固定した一言
  await page.goto(`${projectUrl}/history`);
  await expect(bubble).toHaveAttribute("data-docked", "true");
  await expect.poll(() => bottomOf(bubble)).toBe(H - 16);
  await setKeyboard(page, KEYBOARD);
  await expect.poll(() => bottomOf(bubble)).toBe(H - KEYBOARD - 16);
  expect((await box(bubble)).y).toBeGreaterThanOrEqual(0);
  await setKeyboard(page, 0);
  await expect.poll(() => bottomOf(bubble)).toBe(H - 16);
});

test("幅 390：読み込みでページの高さが変わっても（何の合図も起きない）、枠が 1 秒以内に押す所に追う", async ({ page }) => {
  await page.setViewportSize({ width: W, height: H });
  await enterDemo(page, "sales");
  const target = page.locator('[data-tour="new-branch-top"]:visible');
  await expectSpotFollows(page, target, 15_000);
  await page.waitForTimeout(500);
  const before = await box(target);
  // 上に 60px の空きを足す。head に足すだけで body の中は変えない
  // （案内が見ている DOM の変化・スクロール・大きさの変化の事件を起こさない）
  await page.evaluate(() => {
    const style = document.createElement("style");
    style.textContent = 'html{overflow-anchor:none} body::before{content:"";display:block;flex:none;height:60px}';
    document.head.append(style);
  });
  expect(Math.round((await box(target)).y - before.y)).toBe(60);
  await expectSpotFollows(page, target);
});

test("幅 390：横向きにして戻しても、枠が 1 秒以内に押す所に追い、吹き出しは画面の中にある", async ({ page }) => {
  await page.setViewportSize({ width: W, height: H });
  await enterDemo(page, "sales");
  const target = page.locator('[data-tour="new-branch-top"]:visible');
  const bubble = page.getByRole("dialog", { name: FIRST_STEP });
  await expectSpotFollows(page, target, 15_000);
  for (const size of [{ width: H, height: W }, { width: W, height: H }]) {
    await page.setViewportSize(size);
    await expect(async () => {
      const b = (await bubble.boundingBox({ timeout: 500 }))!;
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.y).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width).toBeLessThanOrEqual(size.width);
      expect(b.y + b.height).toBeLessThanOrEqual(size.height);
    }).toPass({ timeout: 1_000, intervals: [100] });
    // 横向きで押す所が画面の外に出たときは、枠は出ない（下の小さな 1 行になる）
    if ((await bubble.getAttribute("data-compact")) !== "true") await expectSpotFollows(page, target);
  }
});
