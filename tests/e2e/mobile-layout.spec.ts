import { expect, test, type Locator, type Page } from "@playwright/test";
import { box, enterDemoSkipped, fakeAi } from "./helpers/demo";

// 第9周 P2：スマホでの崩れの E2E。
// - 幅 300（文字を大きくした iPhone に当たる幅）〜430 と、375 で文字を 125% にしたときに、横にはみ出さない
// - 触る機器では、入力欄・選ぶ欄の文字が 16px 以上（小さいと iPhone の Safari が触れた瞬間に画面を拡大する）
// - 広い画面（マウス）の入力欄の大きさは今のまま
// 先に：ローカルの Supabase（Docker）で匿名ログインを有効にして起動し、npm run test:e2e で流す。
// 実際の AI は呼ばない（偽の応答）。MOBILE_SHOTS にフォルダを入れると、写真をそこに撮る。

const SHOTS = process.env.MOBILE_SHOTS;
const WIDTHS = [300, 320, 375, 430];
const H = 740;
const FIELDS =
  'input:not([type="checkbox"], [type="radio"], [type="button"], [type="submit"], [type="reset"], [type="image"], [type="file"], [type="range"], [type="color"], [type="hidden"]), textarea, select';

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.screenshot({ path: `${SHOTS}/layout-${name}.png` });
}

/** 画面も、見えている上の帯の押す所・入力欄も、横にはみ出さない */
async function expectNoOverflow(page: Page, width: number, name: string) {
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth), { message: `${name}：横にはみ出さない` })
    .toBeLessThanOrEqual(width);
  const out = await page.evaluate(
    ({ fields, w }) =>
      [...document.querySelectorAll<HTMLElement>(`header a, header button, ${fields}`)]
        .map((el) => ({ el, r: el.getBoundingClientRect() }))
        // 隠れているもの（幅 0）と、読み上げだけのもの（幅 1）は見ない
        .filter(({ r }) => r.width > 1 && (r.left < -0.5 || r.right > w + 0.5))
        .map(({ el, r }) => `${el.tagName} ${el.getAttribute("aria-label") ?? el.textContent ?? ""} ${r.left}〜${r.right}`),
    { fields: FIELDS, w: width },
  );
  expect(out, `${name}：部品が画面の外に出ない`).toEqual([]);
}

/** いまの画面を、幅ごとと、375 で文字 125% のときに確かめる */
async function checkWidths(page: Page, name: string) {
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: H });
    await expectNoOverflow(page, width, `${name}（幅 ${width}）`);
    await shot(page, `${name}-${width}`);
  }
  await page.setViewportSize({ width: 375, height: H });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "125%";
  });
  await expectNoOverflow(page, 375, `${name}（幅 375・文字 125%）`);
  await shot(page, `${name}-375-125`);
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "";
  });
}

/** 見えている入力欄・選ぶ欄の文字が 16px 以上。欄が少なくとも min 個ある */
async function expectBigFields(page: Page, name: string, min: number) {
  const sizes = await page.evaluate(
    (fields) =>
      [...document.querySelectorAll<HTMLElement>(fields)]
        .filter((el) => el.getClientRects().length > 0)
        .map((el) => ({
          label: el.getAttribute("aria-label") ?? el.getAttribute("placeholder") ?? el.tagName,
          size: parseFloat(getComputedStyle(el).fontSize),
        })),
    FIELDS,
  );
  expect(sizes.length, `${name}：入力欄の数`).toBeGreaterThanOrEqual(min);
  expect(
    sizes.filter((s) => s.size < 16),
    `${name}：16px より小さい欄が無い`,
  ).toEqual([]);
}

test.describe("スマホ（触る機器）", () => {
  test.use({ viewport: { width: 375, height: H }, isMobile: true, hasTouch: true });

  test("最初の画面・ログイン：横にはみ出さず、入力欄の文字は 16px 以上", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await page.evaluate(() => matchMedia("(pointer: coarse)").matches)).toBe(true);
    await checkWidths(page, "最初の画面");

    await page.goto("/login");
    // 画面の JavaScript が動き出す前に押しても切り替わらないので、切り替わるまで押す
    await expect(async () => {
      await page.getByRole("button", { name: "新規登録" }).click();
      await expect(page.getByLabel("表示名")).toBeVisible({ timeout: 1_000 });
    }).toPass();
    await expectBigFields(page, "ログイン", 3);
    await checkWidths(page, "ログイン");
  });

  test("プロジェクト・話し合い・変わった記録・項目・反映のお願い：横にはみ出さず、入力欄の文字は 16px 以上", async ({
    page,
  }) => {
    test.setTimeout(240_000);
    await fakeAi(page, ["出店の募集のお知らせを配る"]);
    const projectUrl = await enterDemoSkipped(page, "pta");
    // いちばん幅を取る視点の切り替えが出てから測る
    const ready = () =>
      expect(page.locator('[data-testid="perspective-switch"]:visible')).toBeVisible({ timeout: 20_000 });
    await ready();
    const main = page.locator('section[aria-labelledby="main-heading"]:visible');
    const itemHref = (await main.locator('a[href*="/items/"]').first().getAttribute("href"))!;
    const branchHref = (await page
      .getByRole("link", { name: /\d{1,2}\/\d{1,2} 運営委員会の議事録/ })
      .first()
      .getAttribute("href"))!;

    // プロジェクト：話し合いを始める欄と、決まったことを足す欄も開く
    await page.locator('[data-tour="new-branch"]:visible').click();
    await page.getByRole("button", { name: "議事録を貼る（任意）" }).click();
    await page.getByRole("button", { name: "項目を追加" }).click();
    await expectBigFields(page, "プロジェクト", 8);
    // 長い選び先を選んでも、はみ出さない
    await main.getByRole("combobox", { name: "状態で絞る" }).selectOption({ label: "置き換え済み" });
    await main.getByRole("combobox", { name: "担当で絞る" }).selectOption({ label: "担当なし" });
    await checkWidths(page, "プロジェクト");

    // 項目（番を渡す・見直す日の欄）
    await page.goto(itemHref);
    await ready();
    await expect(page.getByLabel("番を渡す", { exact: true })).toBeVisible();
    await expectBigFields(page, "項目", 2);
    await checkWidths(page, "項目");

    // 変わった記録（絞り込みの欄）
    await page.goto(`${projectUrl}/history`);
    await ready();
    await expect(page.getByTestId("history-filter-text")).toBeVisible();
    await expectBigFields(page, "変わった記録", 3);
    await checkWidths(page, "変わった記録");

    // 話し合い：長い文を書いた欄も、はみ出さない
    await page.goto(branchHref);
    await ready();
    await page.getByTestId("message-input").fill("募集のお知らせは明日の朝に配ります。\n会場の図は、あとでこの話し合いに載せます。");
    await expectBigFields(page, "話し合い", 1);
    await checkWidths(page, "話し合い");

    // 反映のお願い：下書きに項目を足す欄を開く
    await page.locator('[data-tour="draft-button"]:visible').click();
    await page.waitForURL(/\/merge$/, { timeout: 30_000 });
    await ready();
    await page.getByRole("button", { name: "項目を足す" }).click();
    await expectBigFields(page, "反映のお願い", 4);
    await checkWidths(page, "反映のお願い");
  });

  test("上の帯：ふつうの文字で幅 360〜430 は 1 段のまま。幅 300 では折り返し、押す所は高さ 40 以上のまま", async ({
    page,
  }) => {
    await enterDemoSkipped(page, "pta");
    const header = page.locator('[data-testid="app-header"]:visible').first();
    const sw = header.getByTestId("perspective-switch");
    await expect(sw).toBeVisible({ timeout: 20_000 });
    const logout = header.getByRole("button", { name: "ログアウト" });
    const center = async (l: Locator) => {
      const b = await box(l);
      return b.y + b.height / 2;
    };
    for (const width of [360, 375, 390, 430]) {
      await page.setViewportSize({ width, height: H });
      await expect.poll(async () => Math.abs((await center(sw)) - (await center(logout)))).toBeLessThanOrEqual(2);
    }
    await page.setViewportSize({ width: 300, height: H });
    await expect.poll(async () => (await center(logout)) - (await center(sw))).toBeGreaterThan(20);
    for (const b of await header.locator("button:visible").all()) {
      expect((await box(b)).height).toBeGreaterThanOrEqual(40);
    }
  });
});

test("広い画面（マウス）の入力欄の文字の大きさは今のまま（14px・12px）", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await enterDemoSkipped(page, "sales");
  await expect(page.getByRole("searchbox", { name: "決まったことを言葉で探す" })).toHaveCSS("font-size", "14px");
  await expect(page.getByRole("combobox", { name: "状態で絞る" })).toHaveCSS("font-size", "12px");
});
