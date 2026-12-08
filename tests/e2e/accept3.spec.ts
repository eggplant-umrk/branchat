import { expect, test, type Page } from "@playwright/test";
import { FIRST_STEP, TOUR_KEY, box, enterDemo, enterDemoSkipped, fakeAi, gap, keepPlainWords, overlaps } from "./helpers/demo";

// 場面ごとの受け入れ（第3回）で落ちた所の E2E。第7周 T5 で新しい案内（本筋の 1 周、営業で入る）に合わせた。
// 先に：ローカルの Supabase（Docker）で匿名ログインを有効にして起動し、npm run test:e2e で流す。
// 実際の AI は呼ばない：/api/ai/meeting-candidates をブラウザの中で偽の応答に差し替える。

/** 偽の AI の応答（議事録から候補を出す）。言い回しだけ違う 2 回目を返せるように、回ごとに中身を変える */
async function fakeMeetingCandidates(page: Page, rounds: { title: string; kind: string; due_date?: string }[][]) {
  let call = 0;
  await page.route("**/api/ai/meeting-candidates", async (route) => {
    const items = rounds[Math.min(call, rounds.length - 1)];
    call += 1;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        topics: ["引き継ぎ", "デモ用の環境"],
        candidates: items.map((i) => ({ op: "add", source_message_ids: [], ...i })),
        provider: "gemini",
        model: "偽の応答",
      }),
    });
  });
  return () => call;
}

/** 営業のデモに入り、案内を飛ばしたことにして、議事録の話し合いを開く */
async function openSalesMinutes(page: Page) {
  await enterDemoSkipped(page, "sales");
  await page.getByRole("link", { name: /\d{1,2}\/\d{1,2} 社内打ち合わせの議事録/ }).first().click();
  await page.waitForURL(/\/branches\/[0-9a-f-]+$/);
  return page.url();
}

test("下書きを作り直しても項目は重ならず、期限が欄に入る（偽の AI の応答）", async ({ page }) => {
  const calls = await fakeMeetingCandidates(page, [
    [
      { kind: "task", title: "後任の方への引き継ぎ資料を先に送る" },
      { kind: "task", title: "デモ用の環境を用意する", due_date: "2026-12-04" },
      { kind: "pending", title: "料金表の改定は来月に持ち越し" },
    ],
    [
      { kind: "task", title: "A 社の後任へ引き継ぎ資料を送る" },
      { kind: "task", title: "企画がデモ用の環境を用意する", due_date: "2026-12-04" },
      { kind: "pending", title: "料金表の改定（来月に持ち越し）" },
    ],
  ]);
  const branchUrl = await openSalesMinutes(page);

  // 1 回目：下書きを作る → 反映のお願いの画面へ
  const button = page.locator('[data-tour="draft-button"]');
  await expect(button).toHaveText("決まったことの下書きを作る");
  await button.click();
  await page.waitForURL(/\/merge$/, { timeout: 30_000 });
  const count = page.getByRole("heading", { level: 2, name: /^項目/ });
  await expect(count).toHaveText(/項目\s*3 件/);
  await expect(page.getByText("デモ用の環境を用意する").first()).toBeVisible();
  // 期限が欄（「期限：」）に入る
  await expect(page.getByText(/期限：2026\/12\/0?4/).first()).toBeVisible();

  // 反映せずに話し合いに戻ると、ボタンは「下書きを作り直す」
  await page.goto(branchUrl);
  await expect(button).toHaveText("下書きを作り直す");
  await expect(page.getByTestId("draft-note")).toContainText("前に AI が入れた項目を新しい下書きで置き換えます");

  // 2 回目：言い回しだけ違う同じ項目 → 置き換わり、3 件のまま
  await button.click();
  await page.waitForURL(/\/merge$/, { timeout: 30_000 });
  await expect(page.getByText("企画がデモ用の環境を用意する").first()).toBeVisible();
  await expect(page.getByText("デモ用の環境を用意する", { exact: true })).toHaveCount(0);
  await expect(page.getByText("後任の方への引き継ぎ資料を先に送る")).toHaveCount(0);
  await expect(count).toHaveText(/項目\s*3 件/);
  expect(calls()).toBe(2);
});

test("確かめ待ちの反映のお願いがある話し合いでは、AI を呼ばずに反映のお願いの画面へ案内する（吹き出し 3 / 7 も同じ）", async ({ page }) => {
  const calls = await fakeMeetingCandidates(page, [[{ kind: "task", title: "呼ばれないはず" }]]);
  await enterDemo(page, "sales");
  await page.evaluate((key) => localStorage.setItem(key, JSON.stringify({ status: "active", step: 2, flow: "pair" })), TOUR_KEY);
  await page.reload();
  await expect(page.getByRole("heading", { name: "決まったこと", exact: true })).toBeVisible();
  // 反映のお願い中の話し合い（リンクが …/merge のこともあるので、話し合いの画面を直接開く）
  const href = await page.getByRole("link", { name: "保守の料金をどうするか" }).first().getAttribute("href");
  await page.goto(href!.replace(/\/merge$/, ""));
  await expect(page.getByTestId("draft-note")).toContainText("確かめ待ちの反映のお願いがあります");
  await expect(page.locator('[data-tour="draft-button"]')).toBeDisabled();
  const bubble = page.getByRole("dialog", { name: "AI に下書きを作らせる" });
  await expect(bubble).toContainText("「反映のお願いを開く」");
  await expect(bubble).not.toContainText("下書きを作る」を押");
  await page.getByTestId("draft-note").getByRole("link", { name: "反映のお願いを開く" }).click();
  await page.waitForURL(/\/merge$/);
  expect(calls()).toBe(0);
});

test("入り直したあとのプロジェクトの画面の 1 行の案内は、吹き出しと同じ「新しい話し合い」から始まる流れ", async ({ page }) => {
  await enterDemo(page, "pta");
  await page.getByRole("dialog", { name: FIRST_STEP }).getByRole("button", { name: "飛ばす" }).click();
  await page.reload();
  const hint = page.getByText("まずはこれを試してください").locator("..");
  await expect(hint).toContainText("「決まったことの下書きを作る」");
  await expect(hint.getByRole("button", { name: "新しい話し合い" })).toBeVisible();
  await expect(hint).not.toContainText("発言の下の「決まったことにする」");
  // 1 行の案内の「新しい話し合い」で、話し合いの一覧の題名の欄が開く（案内を飛ばしたあとも使える）
  await hint.getByRole("button", { name: "新しい話し合い" }).click();
  await expect(page.getByRole("textbox", { name: "話し合いの題名" })).toBeInViewport();
});

test("あなたの番：やることのボタンは「項目を見る」、反映のお願いは「反映する」", async ({ page }) => {
  await keepPlainWords(page);
  await enterDemo(page, "dev");
  await page.getByRole("dialog", { name: FIRST_STEP }).getByRole("button", { name: "飛ばす" }).click();
  const panel = page.locator("section").filter({ hasText: "あなたの番" }).first();
  await expect(panel.getByRole("link", { name: "支出の一覧画面を作る：項目を見る" })).toHaveText("項目を見る");
  await expect(panel.getByRole("link", { name: /反映のお願い：反映する$/ })).toHaveText("反映する");
});

test("幅 375：話し合いの画面の下書きボタンの説明は折り返して、右端が切れない", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await openSalesMinutes(page);
  const note = page.getByTestId("draft-note");
  await expect(note).toBeVisible();
  const b = (await note.boundingBox())!;
  expect(b.x + b.width).toBeLessThanOrEqual(375);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

// 第6周 T4：吹き出しは画面の下に寄せず、押すボタンのすぐ横に出す（持ち主が試して、下の説明と左上のボタンが結び付かなかった）
// 第7周 T5：反映のお願いの画面の吹き出しは、広い画面では右の空いている所に出し、題・説明・1 件目・パンくずを隠さない
test("吹き出し 3 / 7・4 / 7 は押すボタンのすぐ横に出て、ボタンを隠さない。4 / 7 は反映のお願いの 1 件目もパンくずも隠さない", async ({ page }) => {
  await fakeAi(page, ["後任の方への引き継ぎ資料を送る", "デモ用の環境を用意する"]);
  await enterDemo(page, "sales");
  await page.evaluate((key) => localStorage.setItem(key, JSON.stringify({ status: "active", step: 2, flow: "pair" })), TOUR_KEY);
  await page.reload();
  await expect(page.getByRole("heading", { name: "決まったこと", exact: true })).toBeVisible();
  await page.goto((await page.getByRole("link", { name: /\d{1,2}\/\d{1,2} 社内打ち合わせの議事録/ }).first().getAttribute("href"))!);
  await page.waitForURL(/\/branches\/[0-9a-f-]+$/);
  const step3 = page.getByRole("dialog", { name: "AI に下書きを作らせる" });
  await expect(step3).toBeVisible();
  await expect(page.getByText(/【議事録】\d{1,2}\/\d{1,2} 社内打ち合わせ/).first()).toBeVisible();
  await page.waitForTimeout(500);
  const button = page.locator('[data-tour="draft-button"]');
  const b3 = await box(step3);
  expect(overlaps(b3, await box(button))).toBe(false);
  expect(gap(b3, await box(button))).toBeLessThanOrEqual(24);

  // 歩み 4：下書きができたら、反映のお願いの画面で「確かめてもらう」の右
  await button.click();
  await page.waitForURL(/\/merge$/, { timeout: 30_000 });
  const step4 = page.getByRole("dialog", { name: "反映のお願いを出す" });
  await expect(step4).toBeVisible();
  const first = page.getByText("後任の方への引き継ぎ資料を送る").first();
  await expect(first).toBeVisible();
  await page.waitForTimeout(500);
  const open = await box(page.locator('[data-tour="open-request"]'));
  const b4 = await box(step4);
  expect(overlaps(b4, open)).toBe(false);
  expect(gap(b4, open)).toBeLessThanOrEqual(24);
  await expect(step4).toHaveAttribute("data-side", "right");
  const firstText = await first.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const r = range.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  });
  expect(overlaps(b4, firstText)).toBe(false);
  const crumbs = page.getByRole("navigation", { name: "パンくずリスト" });
  expect(overlaps(b4, (await crumbs.boundingBox())!)).toBe(false);
  // ヘッダーの右のボタン（使い方を見る・アカウント）も隠さない
  expect(overlaps(b4, await box(page.getByRole("button", { name: "使い方を見る" })))).toBe(false);
});
