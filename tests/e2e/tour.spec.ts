import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  FIRST_STEP,
  TOUR_KEY,
  box,
  enterDemo,
  fakeAi,
  gap,
  keepPlainWords,
  overlaps,
  switchTo,
  type Box,
} from "./helpers/demo";

// 使い方の案内（ツアー）の E2E。第7周 T5：本筋の 1 周＋視点の 1 往復（スポットライト型のまま）。
// 2 人の流れ（営業・PTA）：営業で入る → 話し合いを始める → 話す → AI の下書き → 確かめてもらう
//   → PM に切り替える → 反映する → 決まったことの一覧に載る → 営業に戻る（7 歩）
// 1 人の流れ（個人開発者）：始める → 話す → 下書き → 反映する → 決まったことの一覧に載る（5 歩）
// 第8周 G1：最後の歩みは変わった記録の画面ではなく、プロジェクトの画面の一覧の「いま載った」項目
// 先に：ローカルの Supabase（Docker）で匿名ログインを有効にして起動し、npm run test:e2e で流す。
// 実際の AI は呼ばない（偽の応答）。TOUR_SHOTS にフォルダを入れると、歩みごとの写真をそこに撮る。

const DRAFT_TITLES = ["見積もりを金曜までに作る", "保守は月額 5 万円のプランで出す", "提案書の表紙を直す"];
const DRAFT_TITLE_RE = /見積もりを金曜までに作る|保守は月額 5 万円のプランで出す|提案書の表紙を直す/;
const PROJECT_URL = /\/projects\/[0-9a-f-]+$/;
/** 最後の歩みの吹き出しの題 */
const PLACED_STEP = "決まったことの一覧に載りました";
const SHOTS = process.env.TOUR_SHOTS;

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

// 画面が動き終わる（指す先と吹き出しの場所が 300ms 変わらない）のを待って、2 つの場所を返す
async function settledBoxes(page: Page, target: Locator, bubble: Locator): Promise<{ a: Box; b: Box }> {
  let last = "";
  for (let i = 0; i < 20; i++) {
    const a = await box(target);
    const b = await box(bubble);
    const now = JSON.stringify([a, b]);
    if (now === last) return { a, b };
    last = now;
    await page.waitForTimeout(300);
  }
  throw new Error("画面の動きが止まらない");
}

/** 覆いがあり、指す先だけが切り抜かれている。切り抜きの中の指す先はそのまま押せる（いちばん上にある） */
async function expectSpotlight(page: Page, target: Locator) {
  const overlay = page.locator('[data-testid="tour-overlay"]:visible');
  await expect(overlay).toBeAttached();
  await settledBoxes(page, target, overlay);
  const o = await box(overlay);
  const t = await box(target);
  expect(o.x).toBeLessThanOrEqual(t.x);
  expect(o.y).toBeLessThanOrEqual(t.y);
  expect(o.x + o.width).toBeGreaterThanOrEqual(t.x + t.width);
  expect(o.y + o.height).toBeGreaterThanOrEqual(t.y + t.height);
  expect(t.x - o.x).toBeLessThanOrEqual(8);
  expect(o.x + o.width - (t.x + t.width)).toBeLessThanOrEqual(8);
  expect(await overlay.evaluate((el) => getComputedStyle(el).boxShadow)).toContain("9999px");
  const onTop = await target.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return hit !== null && el.contains(hit);
  });
  expect(onTop).toBe(true);
}

/** 吹き出しが指す先のすぐ横：端と端の距離が 24px 以内で、重ならない。画面からはみ出さない。矢印がある */
async function expectNear(page: Page, target: Locator, bubble: Locator) {
  const { a, b } = await settledBoxes(page, target, bubble);
  expect(overlaps(a, b)).toBe(false);
  expect(gap(a, b)).toBeLessThanOrEqual(24);
  const vp = page.viewportSize()!;
  expect(b.x).toBeGreaterThanOrEqual(0);
  expect(b.y).toBeGreaterThanOrEqual(0);
  expect(b.x + b.width).toBeLessThanOrEqual(vp.width);
  expect(b.y + b.height).toBeLessThanOrEqual(vp.height);
  await expect(bubble.getByTestId("tour-arrow")).toBeAttached();
  if (vp.width < 640) expect(["top", "bottom"]).toContain(await bubble.getAttribute("data-side"));
}

/**
 * 狭い画面の、中身を確かめる歩み（4 / 7・6 / 7）：吹き出しは画面の下に固定（第8周）。
 * 押す所・ボタンのすぐ下の説明文・1 件目の項目のどれとも重ならず、説明文と 1 件目は画面の中に見えている
 */
async function expectDockedBelow(page: Page, target: Locator, bubble: Locator) {
  await expect(bubble).toHaveAttribute("data-docked", "bottom");
  const { a, b } = await settledBoxes(page, target, bubble);
  expect(overlaps(a, b)).toBe(false);
  const vp = page.viewportSize()!;
  expect(b.x).toBeGreaterThanOrEqual(0);
  expect(b.x + b.width).toBeLessThanOrEqual(vp.width);
  expect(b.y + b.height).toBeLessThanOrEqual(vp.height);
  const description = page.locator("main p").filter({ hasText: /^(下書きです|確かめ待ちです)/ }).first();
  const firstItem = page.locator("main ul.space-y-2 > li").first();
  for (const content of [description, firstItem]) {
    await expect(content).toBeInViewport({ ratio: 1 });
    expect(overlaps(b, await box(content))).toBe(false);
  }
}

/** 切り抜きの光る枠（外へ 8px）が、隣のボタンにかからない */
async function expectRingClear(page: Page, neighbor: Locator) {
  const o = await box(page.locator('[data-testid="tour-overlay"]:visible'));
  const ring = { x: o.x - 8, y: o.y - 8, width: o.width + 16, height: o.height + 16 };
  expect(overlaps(ring, await box(neighbor))).toBe(false);
}

async function expectNoHorizontalScroll(page: Page) {
  const vp = page.viewportSize()!;
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(vp.width);
}

/** 文字そのものの範囲（要素の箱は行の右端まで広がるので） */
async function textBox(locator: Locator): Promise<Box> {
  return locator.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const r = range.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  });
}

const step = (page: Page, name: string) => page.getByRole("dialog", { name });

/**
 * 前回から変わったことの箱が「変化なし」にならない（第8周 H6）。
 * 変化を数えられたときは、いま反映した項目が箱の一覧に出る。数えられないときは、一覧への案内の文になる
 */
async function expectSinceNotEmpty(page: Page) {
  const sinceBox = page
    .locator('section[aria-labelledby="changes-since-heading"], [data-testid="changes-since-placed"]')
    .first();
  await expect(sinceBox).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("から変わったことはありません")).toHaveCount(0);
  await expect(page.getByText("まずはこれを試してください")).toHaveCount(0);
  if ((await sinceBox.getAttribute("data-testid")) === "changes-since-placed") {
    await expect(sinceBox).toContainText("いま反映した項目は、下の「決まったこと」の一覧に載っています");
  } else {
    await expect(sinceBox).toContainText(DRAFT_TITLE_RE);
  }
}

/**
 * 幅 1280 の 7 歩目：吹き出しは「いま載った」項目の真上か真下で、決まったことの列の内側に収まり、
 * 右の列（話し合いの一覧など）の文字に重ならない（第8周 H6）
 */
async function expectInsideMainColumn(page: Page, placed: Locator, bubble: Locator) {
  await settledBoxes(page, placed, bubble);
  expect(["top", "bottom"]).toContain(await bubble.getAttribute("data-side"));
  await expectClearOfRightColumn(page, bubble);
}

/** 吹き出しが決まったことの列の内側に収まり、右の列の文字に重ならない */
async function expectClearOfRightColumn(page: Page, bubble: Locator) {
  const b = await box(bubble);
  const main = await box(page.locator('[data-tour="main-items"]:visible').first());
  expect(b.x).toBeGreaterThanOrEqual(main.x - 1);
  expect(b.x + b.width).toBeLessThanOrEqual(main.x + main.width + 1);
  const right = page.locator('[data-tour="main-items"]:visible + div');
  await expect(right).toBeVisible();
  expect(overlaps(b, await box(right))).toBe(false);
  // 右の列の見出しと話し合いの名前の文字そのものにも重ならない
  for (const text of await right.locator("h2, h3, a").all()) {
    if (!(await text.isVisible())) continue;
    expect(overlaps(b, await textBox(text))).toBe(false);
  }
}

/** 1 歩目：いちばん上の 1 行の案内の「新しい話し合い」→ 題名の欄 → 「話し合いを始める」。話し合いの URL を返す */
async function doStart(page: Page, total: number, prefix: string): Promise<string> {
  const s1 = step(page, "話し合いを始める");
  await expect(s1).toContainText(`使い方 1 / ${total}`);
  const top = page.locator('[data-tour="new-branch-top"]:visible');
  await expect(s1).toContainText("「新しい話し合い」を押します");
  await expectSpotlight(page, top);
  await expectNear(page, top, s1);
  // 1 行の案内の文を、吹き出しも切り抜きの縁取りも隠さない（ボタンは文の下の行）
  const hintText = await top.evaluate((button) => {
    const range = document.createRange();
    range.setStartBefore(button.parentElement!.firstChild!);
    range.setEndBefore(button);
    const r = range.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  });
  expect(hintText.height).toBeGreaterThan(10);
  expect(overlaps(await box(s1), hintText)).toBe(false);
  expect(overlaps(await box(page.locator('[data-testid="tour-overlay"]:visible')), hintText)).toBe(false);
  await shot(page, `${prefix}-1a`);
  await top.click();
  // 題名の欄が開き、見本の題名が入っている。吹き出しは欄を指す
  const form = page.locator('[data-tour="branch-form"]:visible');
  await expect(s1).toContainText("見本の題名を入れておきました");
  const title = page.getByRole("textbox", { name: "話し合いの題名" });
  await expect(title).not.toHaveValue("");
  await expectSpotlight(page, form);
  await expectNear(page, form, s1);
  await shot(page, `${prefix}-1b`);
  await form.getByRole("button", { name: "話し合いを始める" }).click();
  await page.waitForURL(/\/branches\/[0-9a-f-]+$/);
  return page.url();
}

/** 2 歩目：入力欄に見本の発言が入っていて、「送信」を押すだけ */
async function doTalk(page: Page, total: number, prefix: string) {
  const s2 = step(page, "話す");
  await expect(s2).toContainText(`使い方 2 / ${total}`);
  await expect(s2).toContainText("「送信」を押して");
  const composer = page.locator('[data-tour="composer"]:visible');
  const input = page.getByTestId("message-input");
  await expect(input).toHaveValue(/^決定：.+\nやること：.+までに/);
  const message = await input.inputValue();
  await expectSpotlight(page, composer);
  await expectNear(page, composer, s2);
  await shot(page, `${prefix}-2`);
  await composer.getByRole("button", { name: "送信" }).click();
  // 発言は「決定：」「やること：」の 2 行。1 行ずつ確かめる
  for (const line of message.split("\n")) await expect(page.getByText(line).first()).toBeVisible();
}

/** 3 歩目：「決まったことの下書きを作る」（偽の AI）→ 反映のお願いの画面 */
async function doDraft(page: Page, total: number, prefix: string) {
  const s3 = step(page, "AI に下書きを作らせる");
  await expect(s3).toContainText(`使い方 3 / ${total}`);
  await expect(s3).toContainText("「決まったことの下書きを作る」を押します");
  const button = page.locator('[data-tour="draft-button"]:visible');
  await expectSpotlight(page, button);
  await expectNear(page, button, s3);
  await shot(page, `${prefix}-3`);
  await button.click();
  await page.waitForURL(/\/merge$/, { timeout: 30_000 });
  await expect(page.getByTestId("merge-request-status")).toHaveText("下書き");
}

for (const width of [1280, 375] as const) {
  test(`営業で入る → 7 歩を最後まで（PM に切り替えて反映し、一覧に載った項目を見て営業に戻る）幅 ${width}`, async ({ page }) => {
    const narrow = width < 640;
    if (narrow) await page.setViewportSize({ width: 375, height: 740 });
    await fakeAi(page, DRAFT_TITLES);
    const prefix = narrow ? "sp" : "pc";
    await enterDemo(page, "sales");
    // 最初の視点は営業（出す側）
    await expect(page.getByRole("button", { name: "アカウントのメニュー" })).toContainText(
      "営業（あなた）",
    );
    // 狭い画面も広い画面と同じ 2 つ並び（第8周）
    await expect(page.locator('[data-testid="perspective-switch"]:visible').getByRole("button", { name: "営業", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    if (narrow) expect(await page.evaluate(() => window.scrollY)).toBeLessThanOrEqual(5);

    await doStart(page, 7, prefix);
    await doTalk(page, 7, prefix);
    await doDraft(page, 7, prefix);

    // 4 歩目：営業は反映できない → 「確かめてもらう」
    const s4 = step(page, "反映のお願いを出す");
    await expect(s4).toContainText("使い方 4 / 7");
    await expect(s4).toContainText("「確かめてもらう」を押します。営業は反映できないので、PM に確かめてもらいます");
    const open = page.locator('[data-tour="open-request"]:visible');
    await expectSpotlight(page, open);
    if (narrow) await expectDockedBelow(page, open, s4);
    else await expectNear(page, open, s4);
    await expect(page.getByRole("button", { name: "反映する" })).toHaveCount(0);
    if (!narrow) {
      // 広い画面では右の空いている所：題・説明・1 件目を隠さない
      await expect(s4).toHaveAttribute("data-side", "right");
      const first = await textBox(page.getByText(DRAFT_TITLES[1]).first());
      expect(overlaps(await box(s4), first)).toBe(false);
      expect(overlaps(await box(s4), await box(page.getByRole("heading", { level: 1, name: "反映のお願い" })))).toBe(false);
    }
    await shot(page, `${prefix}-4`);
    await open.click();
    await expect(page.getByTestId("merge-request-status")).toHaveText("確かめ待ち");

    // 5 歩目：PM に切り替える（切り替えのボタンを切り抜く）
    const s5 = step(page, "PM に切り替える");
    await expect(s5).toContainText("使い方 5 / 7");
    await expect(s5).toContainText(narrow ? "上の「PM」を押すと" : "右上の「PM」を押すと");
    const sw = page.locator('[data-testid="perspective-switch"]:visible');
    await expectSpotlight(page, sw);
    await expectNear(page, sw, s5);
    await shot(page, `${prefix}-5`);
    const mergeUrl = page.url();
    await switchTo(page, "PM");
    expect(page.url()).toBe(mergeUrl);

    // 6 歩目：PM として確かめて反映する（読み込み直しても続きから）
    const s6 = step(page, "PM として確かめて反映する");
    await expect(s6).toContainText("使い方 6 / 7");
    await expect(s6).toContainText("営業が出した反映のお願いです");
    await expect(page.getByTestId("merge-request-requester")).toHaveText("出した人：営業");
    const merge = page.locator('[data-tour="merge-request"]:visible');
    await expectSpotlight(page, merge);
    if (narrow) await expectDockedBelow(page, merge, s6);
    else await expectNear(page, merge, s6);
    await expectRingClear(page, page.getByRole("button", { name: "見送る" }));
    await shot(page, `${prefix}-6`);
    page.once("dialog", (d) => void d.accept());
    await merge.click();
    await page.waitForURL(PROJECT_URL, { timeout: 30_000 });

    // 7 歩目：プロジェクトの画面へ戻り、決まったことの一覧の「いま載った」項目を切り抜く（第8周 G1）
    // 文で押させるのは吹き出しの「営業に戻る」（ボタンの文字と文がそろう）
    const s7 = step(page, PLACED_STEP);
    await expect(s7).toContainText("使い方 7 / 7");
    await expect(s7).toContainText("下の「営業に戻る」を押して");
    await expect(s7).not.toContainText("右上");
    const placed = page.locator('[data-tour="just-placed"]:visible').first();
    await expect(placed).toContainText(DRAFT_TITLE_RE);
    await expect(placed).toContainText("いま載った");
    await expectSpotlight(page, placed);
    await expectNear(page, placed, s7);
    if (!narrow) await expectInsideMainColumn(page, placed, s7);
    await expectSinceNotEmpty(page);
    if (!narrow) {
      // 7 歩目を読み込み直しても、同じ項目を切り抜き、右の列に重ならない（第9周 K1）
      await page.reload();
      await expect(placed).toContainText("いま載った");
      await expectSpotlight(page, placed);
      await expectInsideMainColumn(page, placed, s7);
    }
    const back = s7.getByRole("button", { name: "営業に戻る" });
    await expect(back).toBeVisible();
    await expect(s7.getByRole("button", { name: "閉じる" })).toBeVisible();
    await shot(page, `${prefix}-7a`);
    const projectUrl = page.url();
    await back.click();
    await expect(page.getByRole("button", { name: "アカウントのメニュー" })).toContainText("営業（あなた）", {
      timeout: 20_000,
    });
    expect(page.url()).toBe(projectUrl);
    await expect(s7).toContainText("営業に戻りました");
    await expect(s7).toContainText("営業の一覧にも同じ項目が載っています");
    await expect(s7).toContainText("「閉じる」で終わります");
    // 2 人で 1 周した締め：通った 4 段を振り返る
    await expect(s7).toContainText(
      "これで 2 人で 1 周です：話し合いを分けて話す → 営業が反映のお願いを出す → PM が確かめて反映 → 決まったことの一覧に載る",
    );
    await expect(s7.getByRole("button", { name: "営業に戻る" })).toHaveCount(0);
    // 読み込み直したあとも、同じ項目を「いま載った」で切り抜く
    const placedB = page.locator('[data-tour="just-placed"]:visible').first();
    await expect(placedB).toContainText(DRAFT_TITLE_RE);
    await expectSpotlight(page, placedB);
    await expectNear(page, placedB, s7);
    if (!narrow) await expectInsideMainColumn(page, placedB, s7);
    // 出す側に戻った直後も、前回から変わったことの箱は「変化なし」にならない（自分のお願いが反映されたのに、と不安にさせない）
    await expectSinceNotEmpty(page);
    await shot(page, `${prefix}-7b`);
    await expectNoHorizontalScroll(page);
    await s7.getByRole("button", { name: "閉じる" }).click();
    await expect(page.getByTestId("tour-bubble")).toHaveCount(0);
    await expect(page.locator('[data-testid="tour-overlay"]:visible')).toHaveCount(0);
    expect(await page.evaluate((key) => localStorage.getItem(key), TOUR_KEY)).toContain("done");
    // 終えた人には「まずはこれ」の代わりに「次は：…」（第9周 K1）
    await expect(page.getByText("次は：").locator("..")).toContainText("もう一方の視点（PM）に切り替えて");
    await expect(page.getByText("まずはこれを試してください")).toHaveCount(0);
    // 読み込み直しても案内は出ず、「いま載った」の札も消える
    await page.reload();
    await expect(page.getByText(DRAFT_TITLE_RE).first()).toBeVisible();
    await page.waitForTimeout(1_500);
    await expect(page.locator('[data-tour="just-placed"]')).toHaveCount(0);
    await expect(page.getByTestId("tour-bubble")).toHaveCount(0);
  });
}

test("途中で読み込み直しても続きから出る（話す・確かめてもらうの歩み）", async ({ page }) => {
  await fakeAi(page, DRAFT_TITLES);
  await enterDemo(page, "sales");
  await doStart(page, 7, "reload");
  await expect(step(page, "話す")).toBeVisible();
  await page.reload();
  // 読み込み直しても 2 歩目。見本の発言も入っている
  await expect(step(page, "話す")).toContainText("使い方 2 / 7");
  await expect(page.getByTestId("message-input")).toHaveValue(/^決定：.*3 部構成にします。\nやること：/);
  await doTalk(page, 7, "reload");
  await doDraft(page, 7, "reload");
  await page.reload();
  await expect(step(page, "反映のお願いを出す")).toContainText("使い方 4 / 7");
  await expectSpotlight(page, page.locator('[data-tour="open-request"]:visible'));
});

test("飛ばすと一言が出て、ヘッダーの「使い方を見る」から 1 歩目に戻る。Esc でも飛ばせる", async ({ page }) => {
  await enterDemo(page, "sales");
  const bubble = step(page, FIRST_STEP);
  await bubble.getByRole("button", { name: "飛ばす" }).click();
  await expect(page.getByTestId("tour-bubble")).toHaveCount(0);
  await expect(page.locator('[data-testid="tour-overlay"]:visible')).toHaveCount(0);
  expect(await page.evaluate((key) => localStorage.getItem(key), TOUR_KEY)).toContain("skipped");
  const notice = page.getByTestId("tour-skip-notice");
  expect((await notice.innerText()).replace(/\s+/g, "")).toBe("あとで右上の「使い方を見る」からいつでも見られます");
  const help = page.getByRole("button", { name: "使い方を見る" });
  await expect(help).toHaveAttribute("data-glow", "true");
  await expect(page.getByTestId("tour-skip-notice")).toHaveCount(0, { timeout: 10_000 });

  // 読み込み直しても自動では出ない
  await page.reload();
  await expect(page.getByRole("heading", { name: "決まったこと", exact: true })).toBeVisible();
  await page.waitForTimeout(1_000);
  await expect(page.getByTestId("tour-bubble")).toHaveCount(0);

  // 押すと 1 歩目から（2 人の流れの 7 歩）
  await help.click();
  await expect(step(page, FIRST_STEP)).toContainText("使い方 1 / 7");
  await expectSpotlight(page, page.locator('[data-tour="new-branch-top"]:visible'));
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("tour-bubble")).toHaveCount(0);
  await expect(page.getByTestId("tour-skip-notice")).toBeVisible();
});

for (const width of [375, 1280] as const) {
  test(`幅 ${width}：飛ばしたあとの一言は画面の下に出て、ヘッダーの押す所・下の入力欄に重ならない`, async ({ page }) => {
    await page.setViewportSize({ width, height: 740 });
    await keepPlainWords(page);
    await enterDemo(page, "sales");
    const notice = page.getByTestId("tour-skip-notice");
    const expectClear = async () => {
      await expect(notice).toBeVisible();
      const n = await box(notice);
      expect(n.y + n.height).toBeLessThanOrEqual(740);
      expect(n.x + n.width).toBeLessThanOrEqual(width);
      const controls = page.locator("header a:visible, header button:visible, [data-testid=\"demo-banner\"] button:visible");
      expect(await controls.count()).toBeGreaterThan(2);
      for (const c of await controls.all()) expect(overlaps(n, await box(c))).toBe(false);
      return n;
    };
    await step(page, FIRST_STEP).getByRole("button", { name: "飛ばす" }).click();
    await expectClear();
    // 開いたアカウントのメニューにも重ならない
    if (width === 1280) {
      await page.getByRole("button", { name: "アカウントのメニュー" }).click();
      await expectClear();
      await page.keyboard.press("Escape");
    }
    // 話し合いの画面：入力欄のすぐ上
    await page.getByRole("button", { name: "使い方を見る" }).click();
    await doStart(page, 7, `skip-${width}`);
    await step(page, "話す").getByRole("button", { name: "飛ばす" }).click();
    const n = await expectClear();
    expect(overlaps(n, await box(page.locator('[data-tour="composer"]:visible')))).toBe(false);
  });
}

test("途中の画面（話し合い・反映のお願い・一覧）で「使い方を見る」を押すと、プロジェクトの画面で 1 歩目から", async ({ page }) => {
  const projectUrl = await enterDemo(page, "sales");
  await step(page, FIRST_STEP).getByRole("button", { name: "飛ばす" }).click();
  const sampleHref = (await page.locator('[data-tour="sample-branch"]:visible').getAttribute("href"))!;
  const mergeHref = (await page.getByRole("link", { name: "保守の料金をどうするか" }).first().getAttribute("href"))!;
  for (const url of [sampleHref, mergeHref.endsWith("/merge") ? mergeHref : `${mergeHref}/merge`, "/projects"]) {
    await page.goto(url);
    await page.getByRole("button", { name: "使い方を見る" }).click();
    await page.waitForURL(projectUrl, { timeout: 20_000 });
    const bubble = step(page, FIRST_STEP);
    await expect(bubble).toContainText("使い方 1 / 7");
    await expectSpotlight(page, page.locator('[data-tour="new-branch-top"]:visible'));
    await page.waitForTimeout(1_500);
    await expect(bubble).toContainText("使い方 1 / 7");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("tour-bubble")).toHaveCount(0);
  }
});

test("ほかの所を押しても覆いは残り、指す先を示す（動きを減らす設定では枠を太くする）", async ({ page }) => {
  await enterDemo(page, "sales");
  const bubble = step(page, FIRST_STEP);
  const overlay = page.locator('[data-testid="tour-overlay"]:visible');
  await expect(overlay).toBeAttached();
  const url = page.url();
  await page.getByRole("heading", { name: "決まったこと", exact: true }).click();
  await expect(overlay).toHaveAttribute("data-nudges", "1");
  await expect(bubble.getByTestId("tour-nudge-hint")).toHaveText("まず明るくなっている所を押してください（やめるときは「飛ばす」）。");
  // 話し合いの一覧のリンクは押せない
  await page.locator('[data-tour="sample-branch"]:visible').click();
  await expect(overlay).toHaveAttribute("data-nudges", "2");
  expect(page.url()).toBe(url);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.getByRole("heading", { name: "決まったこと", exact: true }).click();
  await expect(overlay).toHaveAttribute("data-nudges", "3");
  expect(await overlay.evaluate((el) => getComputedStyle(el).boxShadow)).toContain("13px");
  // 切り抜きの中は押せる：題名の欄が開く
  await page.locator('[data-tour="new-branch-top"]:visible').click();
  await expect(page.locator('[data-tour="branch-form"]:visible')).toBeVisible();
});

test("幅 375：反映のお願いの画面では、ページを動かすと吹き出しが画面の下の小さな 1 行になり、どの項目も隠さない", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  const five = ["一件目の引き継ぎ", "二件目の見積もり", "三件目の資料", "四件目の下見", "五件目の連絡"];
  await fakeAi(page, five);
  await enterDemo(page, "sales");
  await doStart(page, 7, "sp-five");
  await doTalk(page, 7, "sp-five");
  await doDraft(page, 7, "sp-five");
  const bubble = step(page, "反映のお願いを出す");
  const open = page.locator('[data-tour="open-request"]:visible');
  await expectDockedBelow(page, open, bubble);
  // いちばん下まで動かす：押す所は画面の上の外、吹き出しは画面の下の小さな 1 行
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(bubble).toHaveAttribute("data-offscreen", "above");
  await expect(bubble).toHaveAttribute("data-compact", "true");
  const b = await box(bubble);
  expect(b.height).toBeLessThan(90);
  expect(b.y + b.height).toBeLessThanOrEqual(740);
  // 覆いを外して中身を読めるようにする
  await expect(page.locator('[data-testid="tour-overlay"]:visible')).toHaveCount(0);
  // 5 件とも、いちばん下まで動かした画面で読めて、吹き出しに隠れない（並びに依らない）
  for (const title of five) {
    const item = page.getByText(title).first();
    await expect(item).toBeInViewport();
    expect(overlaps(b, await textBox(item))).toBe(false);
  }
  await expectNoHorizontalScroll(page);
  await shot(page, "sp-4-scrolled");
  // 「案内の場所へ戻る」で押す所へ戻る（押す所は画面の上のほう、吹き出しは画面の下に固定）
  await bubble.getByRole("button", { name: "案内の場所へ戻る" }).click();
  await expect(open).toBeInViewport();
  await expect(bubble).not.toHaveAttribute("data-offscreen", /./);
  await expectDockedBelow(page, open, bubble);
  // 押す所以外を押すと、押す所まで動かす
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(bubble).toHaveAttribute("data-offscreen", "above");
  await page.mouse.click(8, 300);
  await expect(open).toBeInViewport();
  await expect(bubble.getByTestId("tour-nudge-hint")).toBeVisible();
  // 小さな 1 行の「飛ばす」でも飛ばせる
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await bubble.getByRole("button", { name: "飛ばす" }).click();
  await expect(page.getByTestId("tour-skip-notice")).toBeVisible();
  expect((await page.getByTestId("tour-skip-notice").innerText()).replace(/\s+/g, "")).toBe(
    "あとで右上の「使い方」からいつでも見られます",
  );
  await expect(page.getByRole("button", { name: "使い方を見る" })).toBeInViewport();
});

test("個人開発者の場面は 1 人の短い流れ（5 歩）：自分で反映して、決まったことの一覧で終わる", async ({ page }) => {
  await fakeAi(page, DRAFT_TITLES);
  await keepPlainWords(page);
  await enterDemo(page, "dev");
  await expect(page.locator('[data-testid="perspective-switch"]:visible')).toHaveCount(0);
  await expect(page.getByRole("button", { name: "アカウントのメニュー" })).toContainText("あなた（デモ）");
  await doStart(page, 5, "dev");
  await doTalk(page, 5, "dev");
  await doDraft(page, 5, "dev");
  const s4 = step(page, "中身を確かめて反映する");
  await expect(s4).toContainText("使い方 4 / 5");
  await expect(s4).toContainText("「反映する」を押します");
  const merge = page.locator('[data-tour="merge-request"]:visible');
  await expectSpotlight(page, merge);
  await expectNear(page, merge, s4);
  await expectRingClear(page, page.getByRole("button", { name: "見送る" }));
  // 幅 1280：吹き出しは右の空いている所で、項目の操作と「見送る」を隠さない
  await expect(s4).toHaveAttribute("data-side", "right");
  const firstItem = page.locator("main ul.space-y-2 > li").first();
  for (const control of [
    page.getByRole("button", { name: "見送る" }),
    page.getByRole("button", { name: "項目を足す" }),
    firstItem.getByRole("button", { name: "直す", exact: true }),
    firstItem.getByRole("button", { name: "消す", exact: true }),
  ]) {
    expect(overlaps(await box(s4), await box(control))).toBe(false);
  }
  await shot(page, "dev-4");
  page.once("dialog", (d) => void d.accept());
  await merge.click();
  await page.waitForURL(PROJECT_URL, { timeout: 30_000 });
  const s5 = step(page, PLACED_STEP);
  await expect(s5).toContainText("使い方 5 / 5");
  await expect(s5).toContainText("「閉じる」で終わります");
  await expect(s5).toContainText("「変わった記録」で見られます");
  await expect(s5).not.toContainText("戻って");
  await expect(s5.getByRole("button", { name: /に戻る$/ })).toHaveCount(0);
  const placed = page.locator('[data-tour="just-placed"]:visible').first();
  await expect(placed).toContainText(DRAFT_TITLE_RE);
  await expectSpotlight(page, placed);
  await expectNear(page, placed, s5);
  await shot(page, "dev-5");
  await s5.getByRole("button", { name: "閉じる" }).click();
  await expect(page.getByTestId("tour-bubble")).toHaveCount(0);
  // 切り替えの無い場面の「次は：…」（第9周 K1）
  await expect(page.getByText("次は：").locator("..")).toContainText("話し合いを増やして");
  await expect(page.getByText("まずはこれを試してください")).toHaveCount(0);
});

test("PTA は営業と同じ流れで、名前は役員・会長", async ({ page }) => {
  await enterDemo(page, "pta");
  await expect(page.getByRole("button", { name: "アカウントのメニュー" })).toContainText("役員（あなた）");
  const s1 = step(page, FIRST_STEP);
  await expect(s1).toContainText("使い方 1 / 7");
  await expect(s1).toContainText("まず役員として");
  // 5 歩目の名前（歩みを書き換えて確かめる）
  await page.evaluate((key) => localStorage.setItem(key, JSON.stringify({ status: "active", step: 4, flow: "pair" })), TOUR_KEY);
  await page.reload();
  const s5 = step(page, "会長に切り替える");
  await expect(s5).toContainText("右上の「会長」を押すと");
  await expectSpotlight(page, page.locator('[data-testid="perspective-switch"]:visible'));
});

test("エンジニアモードでは、案内の文も画面と同じ言葉になる", async ({ page }) => {
  await page.goto("/demo?scene=sales");
  await page.waitForURL(/\/projects\/[0-9a-f-]+$/, { timeout: 60_000 });
  await page.evaluate(() => localStorage.setItem("branchchat:word-mode", "engineer"));
  await page.evaluate((key) => localStorage.removeItem(key), TOUR_KEY);
  await page.reload();
  const s1 = step(page, "ブランチを切る");
  await expect(s1).toContainText("「新しいブランチ」を押します");
  await expect(s1).not.toContainText("話し合い");
  // 4 歩目・7 歩目の言葉
  await page.evaluate((key) => localStorage.setItem(key, JSON.stringify({ status: "active", step: 3, flow: "pair" })), TOUR_KEY);
  await page.reload();
  const s4 = step(page, "PR を出す");
  await expect(s4).toBeVisible();
  await expect(s4).toContainText("PR の画面で続きます");
  // 7 歩目は反映した PM の側で見る（「いま載った」の項目が無いので、一覧と変わった記録の場所を言う一言になる）
  await switchTo(page, "PM");
  await page.evaluate((key) => localStorage.setItem(key, JSON.stringify({ status: "active", step: 6, flow: "pair" })), TOUR_KEY);
  await page.reload();
  const s7 = step(page, "main の一覧に載りました");
  await expect(s7).toContainText("「コミットログ」で見られます");
  await expect(s7).not.toContainText("変わった記録");
  await expect(s7.getByRole("button", { name: "営業に戻る" })).toBeVisible();
});

test("幅 1280：7 歩目を「いま載った」の札が無いまま読み込み直しても、吹き出しが右の列の文字と重ならない（第9周 K1）", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await keepPlainWords(page);
  await enterDemo(page, "sales");
  await switchTo(page, "PM");
  await page.evaluate((key) => localStorage.setItem(key, JSON.stringify({ status: "active", step: 6, flow: "pair" })), TOUR_KEY);
  const s7 = step(page, PLACED_STEP);
  // 札が無い（別のタブで開き直したなど）：指す項目が無いので、画面の下の一言になる。反映する側・出す側の両方で確かめる
  for (const text of ["「決まったこと」の一覧に載っています", "営業に戻りました"]) {
    if (text === "営業に戻りました") await switchTo(page, "営業");
    await page.reload();
    await expect(s7).toContainText(text);
    await expect(s7).toHaveAttribute("data-docked", "true");
    await settledBoxes(page, page.locator('[data-tour="main-items"]:visible').first(), s7);
    await expectClearOfRightColumn(page, s7);
    // いちばん下まで動かしても重ならない
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expectClearOfRightColumn(page, s7);
  }
});

test("7 歩目：ヘッダーの視点の切り替えで営業に戻っても同じに続き、ほかの画面へ移ると終わる（第8周 G1）", async ({ page }) => {
  await keepPlainWords(page);
  await enterDemo(page, "sales");
  await switchTo(page, "PM");
  await page.evaluate((key) => localStorage.setItem(key, JSON.stringify({ status: "active", step: 6, flow: "pair" })), TOUR_KEY);
  await page.reload();
  // 「いま載った」の項目が無いとき（読み込み直したなど）は、画面の下に一覧の場所を言う一言
  const s7 = step(page, PLACED_STEP);
  await expect(s7).toContainText("「決まったこと」の一覧に載っています");
  await expect(s7.getByRole("button", { name: "営業に戻る" })).toBeVisible();
  // プロジェクトの画面にいるので、プロジェクトの画面へのリンクは出さない
  await expect(s7.getByRole("link", { name: "プロジェクトの画面へ" })).toHaveCount(0);
  const projectUrl = page.url();
  // 吹き出しのボタンではなく、ヘッダーの視点の切り替えで戻る
  await switchTo(page, "営業");
  expect(page.url()).toBe(projectUrl);
  await expect(s7).toContainText("営業に戻りました");
  await expect(s7.getByRole("button", { name: "閉じる" })).toBeVisible();
  // 閉じずに変わった記録の画面へ移ると、案内は終わる
  await page.getByTestId("history-link").first().click();
  await page.waitForURL(/\/history$/);
  await expect(page.getByTestId("tour-bubble")).toHaveCount(0);
  await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), TOUR_KEY)).toContain("done");
});
