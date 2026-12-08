import { expect, test, type Locator, type Page } from "@playwright/test";
import { TOUR_KEY, box, enterDemoSkipped, fakeAi, overlaps } from "./helpers/demo";

// 場面ごとの受け入れ（第4回）で落ちた所の E2E（反映していない下書きがあるときの一言、スマホで吹き出しが中身を隠す）。
// 第7周 T5 で新しい案内（営業で入る 7 歩）に合わせた。「下書きの画面の吹き出しが 5 件目を隠す」が時々落ちたのは、
// 下書きの項目の並びが id（ランダム）順で、吹き出しのすぐ下に来る項目が回ごとに変わったため。並びを決まった順にし、
// ページを動かすと吹き出しを画面の下の小さな 1 行にたたむようにして、どの項目も読めるようにした（画面の不具合の直し）。
// 先に：ローカルの Supabase（Docker）で匿名ログインを有効にして起動し、npm run test:e2e で流す。
// 実際の AI は呼ばない：AI の API をブラウザの中で偽の応答に差し替える。

const FIVE = ["一件目の引き継ぎ", "二件目の見積もり", "三件目の資料", "四件目の下見", "五件目の連絡"];

/** 営業のデモに入り、案内を飛ばしたことにして、議事録の話し合いを開く */
async function openSalesMinutes(page: Page) {
  await enterDemoSkipped(page, "sales");
  await page.getByRole("link", { name: /\d{1,2}\/\d{1,2} 社内打ち合わせの議事録/ }).first().click();
  await page.waitForURL(/\/branches\/[0-9a-f-]+$/);
  return page.url();
}

/** 案内の歩みを書き換えて読み込み直す（2 人の流れ） */
async function setStep(page: Page, step: number) {
  await page.evaluate((s) => localStorage.setItem(s.key, JSON.stringify({ status: "active", step: s.step, flow: "pair" })), {
    key: TOUR_KEY,
    step,
  });
  await page.reload();
}

/** 下書きを作って（偽の AI）出さずに話し合いに戻り、案内を歩み 4（反映のお願いを出す）にする */
async function draftThenBackWithStep4(page: Page, titles: string[]) {
  await fakeAi(page, titles);
  const branchUrl = await openSalesMinutes(page);
  await page.locator('[data-tour="draft-button"]').click();
  await page.waitForURL(/\/merge$/, { timeout: 30_000 });
  await page.goto(branchUrl);
  await setStep(page, 3);
  await expect(page.locator('[data-tour="draft-button"]')).toHaveText("下書きを作り直す");
  return branchUrl;
}

async function textBox(locator: Locator) {
  return locator.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const r = range.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  });
}

test("まだ出していない下書きがある話し合いでは、吹き出し 4 / 7 は「下書きを開く」へ案内し、ボタンの横にそのリンクがある", async ({ page }) => {
  await draftThenBackWithStep4(page, ["後任の方への引き継ぎ資料を送る"]);
  const bubble = page.getByRole("dialog", { name: "反映のお願いを出す" });
  await expect(bubble).toContainText("まだ出していない下書きがあります");
  await expect(bubble).toContainText("「下書きを開く」");
  await expect(bubble).not.toContainText("下書きを作る」を押");
  await page.getByTestId("draft-note").getByRole("link", { name: "下書きを開く" }).click();
  await page.waitForURL(/\/merge$/);
  const onMerge = page.getByRole("dialog", { name: "反映のお願いを出す" });
  await expect(onMerge).toContainText("「確かめてもらう」を押します");
  await expect(page.locator('[data-testid="tour-overlay"]:visible')).toBeAttached();
});

test("幅 375：話し合いの画面の下の吹き出しは最後の発言と入力欄を隠さず、「小さくする」で 1 行にたためる", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await draftThenBackWithStep4(page, ["後任の方への引き継ぎ資料を送る"]);
  const bubble = page.getByTestId("tour-bubble");
  await expect(bubble).toContainText("まだ出していない下書きがあります");
  await page.waitForTimeout(500);
  // 入力欄と、いちばん下まで動かした最後の発言に重ならない
  const composer = page.locator('[data-tour="composer"]:visible');
  expect(overlaps(await box(bubble), await box(composer))).toBe(false);
  // 発言の一覧（中で動く枠）の下端が吹き出しより上：いちばん下まで動かせば最後の発言の終わりまで見える
  const list = page.locator("div.overflow-y-auto").filter({ has: page.locator("ul.mx-auto.max-w-3xl") }).first();
  expect(overlaps(await box(bubble), await box(list))).toBe(false);
  const last = page.locator("ul.mx-auto.max-w-3xl > li").last();
  await list.evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await page.waitForTimeout(300);
  const l = await box(last);
  expect(l.y + l.height).toBeLessThanOrEqual((await box(bubble)).y);
  const b = await box(bubble);
  expect(b.x + b.width).toBeLessThanOrEqual(375);

  // 小さくする → 1 行。広げる → 元に戻る
  await bubble.getByRole("button", { name: "小さくする" }).click();
  await expect(bubble).toHaveAttribute("data-collapsed", "true");
  expect((await box(bubble)).height).toBeLessThan(50);
  await expect(bubble).toContainText("使い方 4 / 7");
  await bubble.getByRole("button", { name: "広げる" }).click();
  await expect(bubble).not.toHaveAttribute("data-collapsed", "true");
  await expect(bubble).toContainText("まだ出していない下書きがあります");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

// 時々落ちていたもの（受け入れ第4回の直し）。並びが決まった順になったので、同じ下書きは何回開いても同じ並び
test("幅 375：下書きの画面の吹き出し 4 / 7 は「確かめてもらう」のすぐ横に出て、ページを動かすとどの項目も隠さない。並びは毎回同じ", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await fakeAi(page, FIVE);
  await openSalesMinutes(page);
  await page.locator('[data-tour="draft-button"]').click();
  await page.waitForURL(/\/merge$/, { timeout: 30_000 });
  await setStep(page, 3);
  const bubble = page.getByRole("dialog", { name: "反映のお願いを出す" });
  await expect(bubble).toBeVisible();
  // 第8周：押す所の下の中身を確かめる歩みなので、吹き出しは画面の下に固定する（押す所の切り抜きはそのまま）
  await expect(bubble).toHaveAttribute("data-docked", "bottom");
  await expect(page.locator('[data-testid="tour-overlay"]:visible')).toHaveCount(1);
  await page.waitForTimeout(500);
  const open = await box(page.locator('[data-tour="open-request"]'));
  expect(overlaps(await box(bubble), open)).toBe(false);

  // 並びは決まった順（読み込み直しても同じ）
  const titles = () =>
    page.locator("main ul > li").filter({ hasText: "件目" }).evaluateAll((els) =>
      els.map((e) => (e.textContent ?? "").match(/[一二三四五]件目の[^\s直]+/)?.[0] ?? ""),
    );
  const order = await titles();
  expect(order).toHaveLength(5);
  await page.reload();
  await expect(bubble).toBeVisible();
  expect(await titles()).toEqual(order);

  // 真下の項目を読みたいときは「小さくする」で 1 行にたためる（ボタンのすぐ下のまま）
  await page.waitForTimeout(500);
  const first = page.getByText(order[0]).first();
  await bubble.getByRole("button", { name: "小さくする" }).click();
  await expect(bubble).toHaveAttribute("data-collapsed", "true");
  await page.waitForTimeout(300);
  const folded = await box(bubble);
  expect(folded.height).toBeLessThan(50);
  expect(overlaps(folded, open)).toBe(false);
  expect(overlaps(folded, await textBox(first))).toBe(false);
  await bubble.getByRole("button", { name: "広げる" }).click();
  await expect(bubble).not.toHaveAttribute("data-collapsed", "true");

  // 12/8：たたんだまま、ほかの所を押すと、広がって理由の一言が出る（何も起きないままにしない）
  await bubble.getByRole("button", { name: "小さくする" }).click();
  await expect(bubble).toHaveAttribute("data-collapsed", "true");
  await first.click();
  await expect(bubble).not.toHaveAttribute("data-collapsed", "true");
  await expect(bubble.getByTestId("tour-nudge-hint")).toHaveText("まず明るくなっている所を押してください（やめるときは「飛ばす」）。");

  // いちばん下まで動かす：吹き出しは画面の下の小さな 1 行になり、5 件ともそれより上に見える
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(bubble).toHaveAttribute("data-compact", "true");
  await page.waitForTimeout(300);
  const compact = await box(bubble);
  // 第8周 F12：ヘッダーの下に視点の説明を 1 行足したのでページが少し長くなり、上の項目は画面の上へ外れることがある。
  // 見えている項目は吹き出しと重ならず、いちばん下の項目は吹き出しより上にすっかり見える
  let lowest = { y: -1, height: 0 };
  for (const title of FIVE) {
    const r = await textBox(page.getByText(title).first());
    if (r.y + r.height <= 0) continue;
    expect(overlaps(compact, r)).toBe(false);
    if (r.y > lowest.y) lowest = r;
  }
  expect(lowest.y).toBeGreaterThanOrEqual(0);
  expect(lowest.y + lowest.height).toBeLessThanOrEqual(compact.y);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});
