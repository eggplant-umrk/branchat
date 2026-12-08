import { expect, test } from "@playwright/test";
import { keepPlainWords } from "./helpers/demo";

// 場面ごとの見本が入ったデモの E2E（migration 0023・最初の画面の「この場面で試す」）。
// 先に：ローカルの Supabase（Docker）で匿名ログインを有効にして起動し、npm run test:e2e で流す。
// AI は呼ばない。第7周 T5：案内は「新しい話し合い」から始まる本筋の 1 周（営業・PTA は 7 歩、個人開発者は 5 歩）。

const SCENES = [
  { id: "sales", project: "見本：A 社への新サービスの提案", sample: "導入事例の資料、どれを使うか", total: 7, as: "まず営業として" },
  { id: "pta", project: "見本：さくら小 PTA 運営委員会", sample: "申し送り書に何を書き足すか", total: 7, as: "まず役員として" },
  { id: "dev", project: "見本：家計簿アプリの開発（AI 3 体で並行）", sample: "次に出す機能をどれにするか", total: 5, as: "まず、" },
] as const;
const FIRST_STEP = "話し合いを始める";

// このファイルは今の言葉で確かめる（dev の最初からエンジニアモードは show-git.spec.ts）
test.beforeEach(async ({ page }) => {
  await keepPlainWords(page);
});

const PROJECT_URL = /\/projects\/[0-9a-f-]+$/;
const TOUR_KEY = "branchchat:tour";

for (const scene of SCENES) {
  test(`「この場面で試す」（${scene.id}）→ デモに入る → 使い方 1 / ${scene.total} →「新しい話し合い」で題名の欄が開く`, async ({ page }) => {
    await page.goto("/");
    await page.getByTestId(`scene-try-${scene.id}`).click();
    await page.waitForURL(PROJECT_URL, { timeout: 60_000 });

    // その場面の見本のプロジェクト
    await expect(page.getByText(scene.project).first()).toBeVisible();

    // 歩み 1：いちばん上の 1 行の案内の「新しい話し合い」に吹き出し
    const bubble = page.getByRole("dialog", { name: FIRST_STEP });
    await expect(bubble).toBeVisible();
    await expect(bubble).toContainText(`使い方 1 / ${scene.total}`);
    // 最初に何をするプロダクトかを言い、押すボタンの名前を画面の文字と同じに「」で囲む。役割の名前は場面ごと
    await expect(bubble).toContainText("branchat は、");
    await expect(bubble).toContainText(scene.as);
    await expect(bubble).toContainText("「新しい話し合い」を押します");
    // 見本の話し合いも一覧にある（いちばん新しく動いたのは、短い会話の話し合い。migration 0035）
    await expect(page.locator('[data-tour="sample-branch"]:visible')).toContainText(scene.sample);

    // 押すと題名の欄が開き、見本の題名が入っている
    await page.locator('[data-tour="new-branch-top"]:visible').click();
    await expect(page.getByRole("textbox", { name: "話し合いの題名" })).not.toHaveValue("");
    await expect(bubble).toContainText("見本の題名を入れておきました");
  });
}

test("別の場面を押すと、古いデモを消して作り直し、案内も最初から出る。場面を言わないと今のデモを開く", async ({ page }) => {
  await page.goto("/demo?scene=pta");
  await page.waitForURL(PROJECT_URL, { timeout: 60_000 });
  const ptaUrl = page.url();
  await expect(page.getByText(SCENES[1].project).first()).toBeVisible();

  // 案内を飛ばしておく
  await page.getByRole("dialog", { name: FIRST_STEP }).getByRole("button", { name: "飛ばす" }).click();
  await expect(page.getByTestId("tour-bubble")).toHaveCount(0);

  // 別の場面（ログイン中は最初の画面に戻れないので、入口の URL を直接開く）
  await page.goto("/demo?scene=dev");
  await page.waitForURL(PROJECT_URL, { timeout: 60_000 });
  expect(page.url()).not.toBe(ptaUrl);
  await expect(page.getByText(SCENES[2].project).first()).toBeVisible();
  await expect(page.getByRole("dialog", { name: FIRST_STEP })).toContainText("使い方 1 / 5");
  const devUrl = page.url();

  // 場面を言わない（「デモで入る」と同じ）：今のデモをそのまま開く
  await page.goto("/demo");
  await page.waitForURL(PROJECT_URL, { timeout: 60_000 });
  expect(page.url()).toBe(devUrl);

  // 古い PTA のデモは開けない
  await page.goto(ptaUrl);
  await expect(page.getByText(SCENES[1].project)).toHaveCount(0);
});

test("幅 375 でも、場面のカードと「この場面で試す」が画面からはみ出さない", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await page.goto("/");
  for (const scene of SCENES) {
    const link = page.getByTestId(`scene-try-${scene.id}`);
    await link.scrollIntoViewIfNeeded();
    await expect(link).toBeVisible();
    const box = await link.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(375);
  }
  // 横にスクロールしない
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

test("幅 375：「デモで入る」のすぐ下に、場面を選ぶ 3 つ（営業・PTA・開発者）が最初の画面に並び、行き先はカードと同じ（第8周 G2）", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await page.goto("/");
  const main = (await page.getByRole("link", { name: "デモで入る" }).first().boundingBox())!;
  for (const [scene, label] of [
    [SCENES[0], "営業"],
    [SCENES[1], "PTA"],
    [SCENES[2], "開発者"],
  ] as const) {
    const pick = page.getByTestId(`hero-scene-${scene.id}`);
    await expect(pick).toBeVisible();
    await expect(pick).toContainText(label);
    expect(await pick.getAttribute("href")).toBe(await page.getByTestId(`scene-try-${scene.id}`).getAttribute("href"));
    const b = (await pick.boundingBox())!;
    expect(b.y).toBeGreaterThan(main.y);
    expect(b.y + b.height).toBeLessThanOrEqual(740);
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(375);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

test("最初の画面：見出しの上に小さな一言、下に説明。幅 375 ではみ出さず、ページの説明とも同じ文（第9周 I1）", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await page.goto("/");
  const description = "話し合いはふつうのチャット。決まったことだけは Gemini が下書きして一覧に残すので、流れて消えません。";
  const lead = page.getByTestId("hero-lead");
  const body = page.getByTestId("hero-description");
  const heading = page.getByRole("heading", { level: 1 });
  await expect(lead).toHaveText("Slack の代わりに使える、チーム向けのチャット");
  await expect(heading).toHaveText("決まったことが、流れて消えない。");
  await expect(body).toHaveText(description);
  const [l, h, b] = [(await lead.boundingBox())!, (await heading.boundingBox())!, (await body.boundingBox())!];
  expect(l.y + l.height).toBeLessThanOrEqual(h.y);
  expect(h.y + h.height).toBeLessThanOrEqual(b.y);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  // 他社の名前は比べる言葉として 1 回だけ
  expect((await page.locator("body").innerText()).match(/Slack/g)).toHaveLength(1);
  // ページの説明・共有の説明も同じ文
  await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", description);
  await expect(page.locator('meta[property="og:description"]')).toHaveAttribute("content", description);
  await expect(page.locator('meta[name="twitter:description"]')).toHaveAttribute("content", description);
});

test("同じ場面にカードから入り直すと、同じデモが開き、飛ばしただけの案内は最初から出る", async ({ page }) => {
  await page.goto("/demo?scene=pta");
  await page.waitForURL(PROJECT_URL, { timeout: 60_000 });
  const first = page.url();
  await page.getByRole("dialog", { name: FIRST_STEP }).getByRole("button", { name: "飛ばす" }).click();
  await expect(page.getByTestId("tour-bubble")).toHaveCount(0);

  await page.goto("/demo?scene=pta");
  await page.waitForURL(PROJECT_URL, { timeout: 60_000 });
  expect(page.url()).toBe(first);
  // まだ最後まで終えていないので、もう一度最初から出る
  await expect(page.getByRole("dialog", { name: FIRST_STEP })).toContainText("使い方 1 / 7");
});

test("デモの帯の「入り直す」は止まらずに、その場面の見本を作り直す（反映した項目は残らない）", async ({ page }) => {
  await page.goto("/demo?scene=dev");
  await page.waitForURL(PROJECT_URL, { timeout: 60_000 });
  const before = page.url();
  await page.getByRole("dialog", { name: FIRST_STEP }).getByRole("button", { name: "飛ばす" }).click();

  // 見本の確かめ待ちの反映のお願いを反映しておく
  await page.getByRole("link", { name: "DB の表の名前をそろえる" }).first().click();
  // 反映のお願い中の話し合いは、リンクから直接、下書きの画面（…/merge）に移る
  await page.waitForURL(/\/branches\/[0-9a-f-]+(\/merge)?$/);
  if (!page.url().endsWith("/merge")) await page.goto(`${page.url()}/merge`);
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "反映する" }).click();
  await page.waitForURL(PROJECT_URL, { timeout: 30_000 });
  await expect(page.getByText("表の名前は英語の複数形にそろえる").first()).toBeVisible();

  // 帯は 1 行で、ヘッダーに重ならない
  // Next.js 16 は前に開いた画面を隠して残すので、見えている header を測る
  await page.evaluate(() => window.scrollTo(0, 0));
  const banner = page.getByTestId("demo-banner");
  await expect(banner).toBeVisible();
  const bannerBox = await banner.boundingBox();
  const headerBox = await page.locator("header:visible").first().boundingBox();
  expect(bannerBox!.y + bannerBox!.height).toBeLessThanOrEqual(headerBox!.y + 0.5);

  // 入り直す：「用意しています…」で止まらずに、新しいデモが開く
  await banner.getByRole("link", { name: "入り直す" }).click();
  await page.waitForURL((url) => PROJECT_URL.test(url.pathname) && url.href !== before, { timeout: 20_000 });
  await expect(page.getByText(SCENES[2].project).first()).toBeVisible();
  // 反映した項目は残らない。案内は、この場面ではまだ最後まで終えていない（飛ばしただけ）ので、最初から出る
  await expect(page.getByText("表の名前は英語の複数形にそろえる")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "決まったこと", exact: true })).toBeVisible();
  await expect(page.getByRole("dialog", { name: FIRST_STEP })).toContainText("使い方 1 / 5");
});

test("案内は最後まで終えるまで入り直すたびに出て、終えた場面では入り直しても・読み込み直しても出ない。「使い方を見る」でいつでも出せる", async ({ page }) => {
  await page.goto("/demo?scene=dev");
  await page.waitForURL(PROJECT_URL, { timeout: 60_000 });
  await expect(page.getByRole("dialog", { name: FIRST_STEP })).toBeVisible();

  // 飛ばさずに、デモの帯の「入り直す」：まだ終えていないので、また最初から出る
  const before = page.url();
  await page.getByTestId("demo-banner").getByRole("link", { name: "入り直す" }).click();
  await page.waitForURL((url) => PROJECT_URL.test(url.pathname) && url.href !== before, { timeout: 20_000 });
  await expect(page.getByText(SCENES[2].project).first()).toBeVisible();
  await expect(page.getByRole("dialog", { name: FIRST_STEP })).toContainText("使い方 1 / 5");

  // 最後まで終える：歩み 4（反映する）から、見本の確かめ待ちの反映のお願いを反映して、歩み 5 の「閉じる」
  await page.evaluate((key) => localStorage.setItem(key, JSON.stringify({ status: "active", step: 3, flow: "solo" })), TOUR_KEY);
  await page.reload();
  await expect(page.getByRole("heading", { name: "決まったこと", exact: true })).toBeVisible();
  const href = await page.getByRole("link", { name: "DB の表の名前をそろえる" }).first().getAttribute("href");
  await page.goto(href!);
  await page.waitForURL(/\/branches\/[0-9a-f-]+(\/merge)?$/);
  if (!page.url().endsWith("/merge")) await page.goto(`${page.url()}/merge`);
  await expect(page.getByRole("dialog", { name: "中身を確かめて反映する" })).toBeVisible();
  page.once("dialog", (d) => void d.accept());
  await page.locator('[data-tour="merge-request"]:visible').click();
  // 第8周 G1：反映したらプロジェクトの画面へ移り、一覧の「いま載った」項目で最後の歩みを見せる
  await page.waitForURL((url) => PROJECT_URL.test(url.pathname), { timeout: 30_000 });
  const step5 = page.getByRole("dialog", { name: "決まったことの一覧に載りました" });
  await expect(step5).toBeVisible();
  await expect(step5).toContainText("使い方 5 / 5");
  await step5.getByRole("button", { name: "閉じる" }).click();
  await expect(page.getByTestId("tour-bubble")).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("branchchat:tour-done-scenes"))).toContain("dev");

  // 終えた場面：帯の「入り直す」・カードから・読み込み直す、どれでも出ない
  const doneUrl = page.url();
  await page.getByTestId("demo-banner").getByRole("link", { name: "入り直す" }).click();
  await page.waitForURL((url) => PROJECT_URL.test(url.pathname) && url.href !== doneUrl, { timeout: 20_000 });
  await expect(page.getByText(SCENES[2].project).first()).toBeVisible();
  await page.waitForTimeout(2_000);
  await expect(page.getByTestId("tour-bubble")).toHaveCount(0);
  await page.goto("/demo?scene=dev");
  await page.waitForURL(PROJECT_URL, { timeout: 60_000 });
  await expect(page.getByRole("heading", { name: "決まったこと", exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "決まったこと", exact: true })).toBeVisible();
  await page.waitForTimeout(2_000);
  await expect(page.getByTestId("tour-bubble")).toHaveCount(0);

  // 「使い方を見る」では出せる
  await page.getByRole("button", { name: "使い方を見る" }).click();
  await expect(page.getByRole("dialog", { name: FIRST_STEP })).toContainText("使い方 1 / 5");
  await page.keyboard.press("Escape");

  // まだ終えていない別の場面に入る：出る
  await page.goto("/demo?scene=pta");
  await page.waitForURL(PROJECT_URL, { timeout: 60_000 });
  await expect(page.getByText(SCENES[1].project).first()).toBeVisible();
  await expect(page.getByRole("dialog", { name: FIRST_STEP })).toContainText("使い方 1 / 7");
});

test("幅 375：話し合いの画面のヘッダーは、ロゴと戻るリンクと話し合いの名前だけ", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await page.goto("/demo?scene=sales");
  await page.waitForURL(PROJECT_URL, { timeout: 60_000 });
  // 案内の覆いの間はほかのリンクを押せないので、URL で開く
  await page.goto((await page.locator('[data-tour="sample-branch"]').first().getAttribute("href"))!);
  await page.waitForURL(/\/branches\/[0-9a-f-]+$/);
  const nav = page.getByRole("navigation", { name: "パンくずリスト" });
  await expect(nav.getByText(SCENES[0].sample)).toBeVisible();
  await expect(nav.getByText(SCENES[0].project)).toBeHidden();
  await expect(nav.getByRole("link", { name: `${SCENES[0].project}へ戻る` })).toBeVisible();
  // 狭い幅では、入力欄に「Enter で送信」を出さない
  await expect(page.getByTestId("message-input")).toHaveAttribute("placeholder", "メッセージを入力");
});
