import { expect, test, type Locator, type Page } from "@playwright/test";
import { PROJECT_URL, TOUR_KEY, box, enterDemoSkipped, fakeAi, switchTo } from "./helpers/demo";

// 第8周：経緯を知らない使い手役（PTA の役員、スマホ 375）が公開版で困った所の E2E。
// - 上の帯で、いまの画面の名前が読める（2 行目）。横にはみ出さない。押す所は指で押せる大きさ
// - 視点の切り替えは広い画面と同じ 2 つ並び（［役員｜会長］）
// - 話し合いの入力欄は、見本の発言の全部の行が見える高さになる
// - 案内の最後の歩みは、元の視点に戻ったあと、閉じずにほかの画面へ移ったら終わる（同じ画面へもう一度誘わない）
// 先に：ローカルの Supabase（Docker）で匿名ログインを有効にして起動し、npm run test:e2e で流す。
// 実際の AI は呼ばない（偽の応答）。MOBILE_SHOTS にフォルダを入れると、写真をそこに撮る。

const SHOTS = process.env.MOBILE_SHOTS;
const W = 375;
const H = 740;

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

/** 上の帯：いまの画面の名前が 4 文字以上読め、帯も画面も横にはみ出さない */
async function expectHeaderReadable(page: Page, name: string | RegExp) {
  // Next.js 16 は前に開いた画面を隠して残すので、見えている帯だけを見る
  const current = page.locator('[data-testid="header-current"]:visible');
  await expect(current).toBeVisible();
  await expect(current).toHaveText(name);
  const info = await current.evaluate((el) => {
    const text = (el.textContent ?? "").trim();
    const size = parseFloat(getComputedStyle(el).fontSize);
    return { length: [...text].length, width: el.clientWidth, full: el.scrollWidth <= el.clientWidth + 1, size };
  });
  expect(info.length).toBeGreaterThanOrEqual(4);
  // 切れていても、少なくとも 4 文字分の幅が見えている
  expect(info.full || info.width >= info.size * 4).toBe(true);
  expect(info.width).toBeGreaterThanOrEqual(Math.min(info.length, 4) * info.size - 1);
  const header = page.locator('[data-testid="app-header"]:visible').first();
  const hb = await box(header);
  expect(hb.x).toBeGreaterThanOrEqual(0);
  expect(hb.x + hb.width).toBeLessThanOrEqual(W);
  for (const b of await header.locator("a:visible, button:visible").all()) {
    const r = await box(b);
    expect(r.x).toBeGreaterThanOrEqual(0);
    expect(r.x + r.width).toBeLessThanOrEqual(W);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(W);
}

async function heightOf(locator: Locator) {
  return (await box(locator)).height;
}

test("幅 375：上の帯の 2 行目にいまの画面の名前が読め、押す所は高さ 40 以上（プロジェクト・話し合い・反映のお願い・変わった記録）", async ({ page }) => {
  await page.setViewportSize({ width: W, height: H });
  await fakeAi(page, ["出店の募集のお知らせを配る"]);
  const projectUrl = await enterDemoSkipped(page, "pta");
  await expectHeaderReadable(page, /さくら小 PTA/);
  // 押す所：視点の 2 つ・使い方・▾・ログアウト・デモの帯の「入り直す」
  const sw = page.locator('[data-testid="perspective-switch"]:visible');
  for (const b of [
    sw.getByRole("button", { name: "役員", exact: true }),
    sw.getByRole("button", { name: "会長", exact: true }),
    page.getByRole("button", { name: "使い方を見る" }),
    page.getByRole("button", { name: "アカウントのメニュー" }),
    page.getByRole("button", { name: "ログアウト" }),
    page.getByTestId("demo-banner").getByRole("link", { name: "入り直す" }),
  ]) {
    expect(await heightOf(b)).toBeGreaterThanOrEqual(40);
  }
  await shot(page, "header-project");

  // 話し合いの画面：題名が読め、「‹」でプロジェクトへ戻れる
  const minutes = page.getByRole("link", { name: /\d{1,2}\/\d{1,2} 運営委員会の議事録/ }).first();
  await minutes.click();
  await page.waitForURL(/\/branches\/[0-9a-f-]+$/);
  const current = page.locator('[data-testid="header-current"]:visible');
  await expect(current).toHaveText(/^\d{1,2}\/\d{1,2} 運営委員会の議事録$/);
  // 0036：見本の日付は入った日から数えるので、出ている題名を読む
  const title = (await current.innerText()).trim();
  await expectHeaderReadable(page, title);
  const nav = page.getByRole("navigation", { name: "パンくずリスト" });
  await expect(nav.getByRole("link", { name: /へ戻る$/ })).toBeVisible();
  await shot(page, "header-branch");

  // 反映のお願いの画面
  await page.locator('[data-tour="draft-button"]').click();
  await page.waitForURL(/\/merge$/, { timeout: 30_000 });
  await expectHeaderReadable(page, "反映のお願い");
  await shot(page, "header-merge");

  // 変わった記録の画面
  await page.goto(`${projectUrl}/history`);
  await expectHeaderReadable(page, "変わった記録");
  expect(PROJECT_URL.test(new URL(projectUrl).pathname)).toBe(true);
});

test("幅 375：視点の切り替えは 2 つ並び（いまの視点が押された状態）。高さ 40 以上で、押すと切り替わる", async ({ page }) => {
  await page.setViewportSize({ width: W, height: H });
  await enterDemoSkipped(page, "pta");
  const sw = page.locator('[data-testid="perspective-switch"]:visible');
  const member = sw.getByRole("button", { name: "役員", exact: true });
  const owner = sw.getByRole("button", { name: "会長", exact: true });
  await expect(member).toBeVisible();
  await expect(owner).toBeVisible();
  await expect(member).toHaveAttribute("aria-pressed", "true");
  await expect(owner).toHaveAttribute("aria-pressed", "false");
  const m = await box(member);
  const o = await box(owner);
  expect(m.height).toBeGreaterThanOrEqual(40);
  expect(o.height).toBeGreaterThanOrEqual(40);
  // 横に並ぶ
  expect(Math.abs(m.y - o.y)).toBeLessThanOrEqual(2);
  expect(o.x).toBeGreaterThan(m.x);
  await expect(page.getByRole("button", { name: /^視点：いまは/ })).toHaveCount(0);
  await shot(page, "perspective-switch");
  await owner.click();
  await expect(sw.getByRole("button", { name: "会長", exact: true })).toHaveAttribute("aria-pressed", "true", {
    timeout: 20_000,
  });
  await expect(page.getByRole("button", { name: "アカウントのメニュー" })).toContainText("会長（あなた）");
});

test("幅 375：案内の「話す」の見本の発言は、入力欄の中で切れずに全部の行が見える", async ({ page }) => {
  await page.setViewportSize({ width: W, height: H });
  await enterDemoSkipped(page, "pta");
  await page.getByRole("link", { name: /\d{1,2}\/\d{1,2} 運営委員会の議事録/ }).first().click();
  await page.waitForURL(/\/branches\/[0-9a-f-]+$/);
  // 2 歩目（話す）にして読み込み直す：入力欄に見本の発言が入る
  await page.evaluate((key) => localStorage.setItem(key, JSON.stringify({ status: "active", step: 1, flow: "pair" })), TOUR_KEY);
  await page.reload();
  const input = page.getByTestId("message-input");
  await expect(input).not.toHaveValue("");
  const fits = await input.evaluate((el) => el.scrollHeight <= el.clientHeight + 1);
  expect(fits).toBe(true);
  // 3 行以上の文なので、2 行の高さより高くなっている
  expect(await heightOf(input)).toBeGreaterThan(60);
});

test("案内の最後の歩み：元の視点（役員）に戻ったあと、閉じずにほかの画面へ移ったら案内は終わる", async ({ page }) => {
  await page.setViewportSize({ width: W, height: H });
  const projectUrl = await enterDemoSkipped(page, "pta");
  // 2 人の視点がそろってから（会長で反映して役員に戻ったところ）にする。視点を一度も切り替えていないと、どちらの視点かが決まらない
  await switchTo(page, "会長");
  await page.evaluate((key) => localStorage.setItem(key, JSON.stringify({ status: "active", step: 6, flow: "pair" })), TOUR_KEY);
  await switchTo(page, "役員");
  // プロジェクトの画面では「戻りました」と「閉じる」を見せる（第8周 G1：最後の歩みは決まったことの一覧）
  await page.goto(projectUrl);
  const last = page.getByRole("dialog", { name: "決まったことの一覧に載りました" });
  await expect(last).toContainText("役員に戻りました");
  await expect(last.getByRole("button", { name: "閉じる" })).toBeVisible();
  await expect(last.getByRole("button", { name: "役員に戻る" })).toHaveCount(0);
  // 閉じずにほかの画面（変わった記録）へ：案内は終わり、もう誘わない
  await page.goto(`${projectUrl}/history`);
  await page.waitForURL(/\/history$/);
  await page.waitForTimeout(1_500);
  await expect(page.getByTestId("tour-bubble")).toHaveCount(0);
  expect(await page.evaluate((key) => localStorage.getItem(key), TOUR_KEY)).toContain("done");
});

test("幅 375：上の帯に役目の説明の一行が見え、帯は横にはみ出さない。メニューの押す所は人の形の印で 40×40 以上（第8周 F12）", async ({ page }) => {
  await page.setViewportSize({ width: W, height: H });
  await enterDemoSkipped(page, "pta");
  const summary = page.locator('[data-testid="perspective-summary"]:visible');
  await expect(summary).toHaveText("役員＝反映のお願いを出す人／会長＝確かめて反映する人");
  const sb = await box(summary);
  expect(sb.x).toBeGreaterThanOrEqual(0);
  expect(sb.x + sb.width).toBeLessThanOrEqual(W);
  // 1 行に収まる（切れていない）
  expect(await summary.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  expect(sb.height).toBeLessThanOrEqual(20);
  await expectHeaderReadable(page, /さくら小 PTA/);
  const header = page.locator('[data-testid="app-header"]:visible').first();
  // 3 行になっても帯は高くなりすぎない
  expect((await box(header)).height).toBeLessThanOrEqual(120);

  const menu = page.getByRole("button", { name: "アカウントのメニュー" });
  const mb = await box(menu);
  expect(mb.width).toBeGreaterThanOrEqual(40);
  expect(mb.height).toBeGreaterThanOrEqual(40);
  await expect(menu.locator("svg")).toBeVisible();
  await menu.click();
  const opened = page.getByRole("menu", { name: "アカウントのメニュー" });
  await expect(opened).toContainText("表示名：役員（あなた）");
  await expect(opened.getByRole("menuitemcheckbox", { name: /エンジニアモード/ })).toBeVisible();
  await shot(page, "header-summary-menu");
});

test("PC：役目の説明の一行がヘッダーの下に見え、視点のボタンは高さ 32 前後（第8周 F12）", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await enterDemoSkipped(page, "sales");
  await expect(page.locator('[data-testid="perspective-summary"]:visible')).toHaveText(
    "営業＝反映のお願いを出す人／PM＝確かめて反映する人",
  );
  const sw = page.locator('[data-testid="perspective-switch"]:visible');
  for (const name of ["営業", "PM"]) {
    const h = (await box(sw.getByRole("button", { name, exact: true }))).height;
    expect(h).toBeGreaterThanOrEqual(30);
    expect(h).toBeLessThanOrEqual(34);
  }
});

test("PM の視点で「使い方を見る」を押すと、営業に戻ってから 1 / 7 が出る。1 歩目の 2 画面目は「1 / 7（続き）」（第8周 F12）", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await enterDemoSkipped(page, "sales");
  const sw = page.locator('[data-testid="perspective-switch"]:visible');
  await sw.getByRole("button", { name: "PM", exact: true }).click();
  await expect(sw.getByRole("button", { name: "PM", exact: true })).toHaveAttribute("aria-pressed", "true", { timeout: 20_000 });
  await page.getByRole("button", { name: "使い方を見る" }).click();
  await expect(sw.getByRole("button", { name: "営業", exact: true })).toHaveAttribute("aria-pressed", "true", {
    timeout: 20_000,
  });
  const first = page.getByRole("dialog", { name: "話し合いを始める" });
  await expect(first).toContainText("使い方 1 / 7");
  await expect(first).not.toContainText("（続き）");
  await expect(first).toContainText("まず営業として");
  await first.page().locator('[data-tour="new-branch-top"]:visible, [data-tour="new-branch"]:visible').first().click();
  await expect(page.getByRole("dialog", { name: "話し合いを始める" })).toContainText("使い方 1 / 7（続き）");
});

for (const scene of ["sales", "pta"] as const) {
  test(`幅 375：プロジェクトの一覧（/projects）も、上の帯の視点の切り替え・使い方・ログアウトが横にはみ出さない（${scene}。第8周 G2）`, async ({ page }) => {
    await page.setViewportSize({ width: W, height: H });
    await enterDemoSkipped(page, scene);
    await page.goto("/projects");
    await expect(page.getByRole("heading", { name: "プロジェクト一覧" })).toBeVisible();
    // いちばん幅を取る視点の切り替えが出てから測る
    await expect(page.locator('[data-testid="perspective-switch"]:visible')).toBeVisible({ timeout: 20_000 });
    const header = page.locator('[data-testid="app-header"]:visible').first();
    for (const b of await header.locator("a:visible, button:visible").all()) {
      const r = await box(b);
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.x + r.width).toBeLessThanOrEqual(W);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(W);
    await shot(page, `projects-${scene}`);
  });
}
