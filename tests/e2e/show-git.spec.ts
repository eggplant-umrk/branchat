import { expect, test, type Page } from "@playwright/test";
import { PROJECT_URL, TOUR_KEY } from "./helpers/demo";

// 第8周 F10：git の形（ブランチ・PR・マージ）を見せる直しの E2E。
// - トップの 1 枚の図（PC は横長、スマホは縦長）。幅 375 ではみ出さない
// - 最初の画面（トップ）には git の言葉を出さない（見えない側の図・読み上げの文も）
// - 開発者の場面（dev）で入ると最初からエンジニアモード。営業は今の言葉。人が切り替えたあとはその人の選んだほう
// - 開発者の場面のプロジェクト画面に「AI のセッションから PR を出すには」の入口
// 先に：ローカルの Supabase（Docker）で匿名ログインを有効にして起動し、npm run test:e2e で流す。AI は呼ばない。
// SHOW_GIT_SHOTS にフォルダを入れると、写真をそこに撮る

const SHOTS = process.env.SHOW_GIT_SHOTS;

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false });
}

/** 場面のデモに入り、案内が出るのを待ってから、飛ばしたことにして開き直す */
async function enterSkipped(page: Page, scene: "sales" | "dev") {
  await page.goto(`/demo?scene=${scene}`);
  await page.waitForURL(PROJECT_URL, { timeout: 60_000 });
  await expect(page.getByTestId("tour-bubble")).toBeVisible({ timeout: 30_000 });
  await page.evaluate((key) => localStorage.setItem(key, JSON.stringify({ status: "skipped" })), TOUR_KEY);
  await page.reload();
}

test("トップに枝分かれの図があり、PC は横長の図、幅 375 では縦長の図ではみ出さない", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  const section = page.getByTestId("landing-branch-diagram");
  await expect(section.getByRole("heading", { name: "話し合いは枝分かれ、決まったことは 1 本" })).toBeVisible();
  await expect(page.getByTestId("branch-diagram-wide")).toBeVisible();
  await expect(page.getByTestId("branch-diagram-narrow")).toBeHidden();
  await expect(section).toContainText("branch（枝分かれ）＋ chat");
  // 今あるトップの部品は残っている
  await expect(page.getByRole("heading", { name: "使い方は 3 つだけ" })).toBeVisible();
  await expect(page.getByTestId("scene-try-dev")).toBeVisible();
  await section.scrollIntoViewIfNeeded();
  await shot(page, "landing-diagram-pc");

  await page.setViewportSize({ width: 375, height: 812 });
  await page.reload();
  await expect(page.getByTestId("branch-diagram-narrow")).toBeVisible();
  await expect(page.getByTestId("branch-diagram-wide")).toBeHidden();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const box = await page.getByTestId("branch-diagram-narrow").boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(375);
  // 図の中の字が図の外にはみ出さない
  const textOut = await page.getByTestId("branch-diagram-narrow").evaluate((svg) => {
    const r = svg.getBoundingClientRect();
    return Array.from(svg.querySelectorAll("text")).filter((t) => {
      const b = t.getBoundingClientRect();
      return b.left < r.left - 1 || b.right > r.right + 1;
    }).length;
  });
  expect(textOut).toBe(0);
  await section.scrollIntoViewIfNeeded();
  await shot(page, "landing-diagram-sp");
});

test("図は「デモで入る」のすぐ下（場面のカードより上）にあり、PC 1280×800 の最初の画面に上端が入る", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  const diagram = page.getByTestId("landing-branch-diagram");
  await expect(diagram).toBeVisible();
  const top = (await diagram.boundingBox())!.y;
  expect(top).toBeLessThan(800);
  const demoButton = (await page.getByRole("link", { name: "デモで入る" }).first().boundingBox())!;
  const scenes = (await page.getByRole("heading", { name: "こんな場面で" }).boundingBox())!;
  expect(top).toBeGreaterThan(demoButton.y);
  expect(top).toBeLessThan(scenes.y);
  await shot(page, "r2-landing-pc-first-view");

  await page.setViewportSize({ width: 375, height: 812 });
  await page.reload();
  await expect(page.getByTestId("branch-diagram-narrow")).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const spTop = (await diagram.boundingBox())!.y;
  const spScenes = (await page.getByRole("heading", { name: "こんな場面で" }).boundingBox())!;
  expect(spTop).toBeLessThan(spScenes.y);
  await shot(page, "r2-landing-sp-first-view");
  await diagram.scrollIntoViewIfNeeded();
  await shot(page, "r2-landing-sp-diagram");
});

test("最初の画面に git の言葉（ブランチ・PR・マージ・main など）が出ない。図の言葉はふつうの言葉だけ", async ({ page }) => {
  // どちらの幅でも、隠れている側の図・sr-only・title・aria-label・画像の説明も見る
  const GIT_WORDS = /ブランチ|マージ|コミット|プルリク|リポジトリ|(?<![A-Za-z])(?:PR|main|git)(?![A-Za-z])/i;
  for (const size of [
    { width: 1280, height: 800 },
    { width: 375, height: 812 },
  ]) {
    await page.setViewportSize(size);
    await page.goto("/");
    await expect(page.getByTestId("landing-branch-diagram")).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("branchchat:word-mode"))).not.toBe("engineer");
    const texts = await page.evaluate(() => {
      const out: string[] = [document.title];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (!n.parentElement?.closest("script, style, noscript, template")) out.push(n.textContent ?? "");
      }
      for (const el of document.body.querySelectorAll("[aria-label], [title], [alt]")) {
        for (const name of ["aria-label", "title", "alt"]) out.push(el.getAttribute(name) ?? "");
      }
      return out.map((t) => t.trim()).filter(Boolean);
    });
    expect(texts).toContain("確かめて反映");
    expect(texts.filter((t) => GIT_WORDS.test(t))).toEqual([]);
    // 図の中の文字はふつうの言葉の 5 つだけ（形は同じまま、線と丸も残っている）
    for (const id of ["branch-diagram-wide", "branch-diagram-narrow"]) {
      const words = await page.getByTestId(id).locator("text").allTextContents();
      expect(words.map((w) => w.trim()).sort()).toEqual(["決まったこと", "話し合い", "反映のお願い", "確かめて反映", "一覧に載る"].sort());
      await expect(page.getByTestId(id).locator("circle")).toHaveCount(5);
    }
  }
});

test("開発者の場面で入ると最初からエンジニアモード。AI のセッションの口への入口があり開ける", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/demo?scene=dev");
  await page.waitForURL(PROJECT_URL, { timeout: 60_000 });
  // 案内の 1 歩目も git の言葉
  await expect(page.getByRole("dialog", { name: "ブランチを切る" })).toBeVisible({ timeout: 30_000 });
  expect(await page.evaluate(() => localStorage.getItem("branchchat:word-mode"))).toBe("engineer");
  await page.evaluate((key) => localStorage.setItem(key, JSON.stringify({ status: "skipped" })), TOUR_KEY);
  await page.reload();

  await expect(page.getByRole("heading", { level: 2, name: "main" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "ブランチ" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "決まったこと" })).toHaveCount(0);
  await page.getByRole("button", { name: "アカウントのメニュー" }).click();
  await expect(page.getByRole("menuitemcheckbox", { name: /エンジニアモード/ })).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");

  // 入口：1 行。開くと口の要点（鍵の値は無く、置き場の名前だけ）
  const howto = page.getByTestId("agent-howto");
  await expect(howto).toHaveCount(1);
  await expect(howto.locator("summary")).toHaveText(/AI のセッションから PR を出すには/);
  await shot(page, "dev-project");
  await howto.locator("summary").click();
  await expect(howto).toContainText("/api/agent/merge-drafts");
  await expect(howto).toContainText("$BRANCHAT_TOKEN");
  await expect(howto).toContainText("管理する人の設定");
  await howto.scrollIntoViewIfNeeded();
  await shot(page, "dev-project-howto");

  // 人が今の言葉に切り替えたら、入り直しても今の言葉のまま
  await page.getByRole("button", { name: "アカウントのメニュー" }).click();
  await page.getByRole("menuitemcheckbox", { name: /エンジニアモード/ }).click();
  await expect(page.getByRole("heading", { level: 2, name: "決まったこと" })).toBeVisible();
  await page.goto("/demo?scene=dev");
  await page.waitForURL(PROJECT_URL, { timeout: 60_000 });
  await expect(page.getByRole("heading", { level: 2, name: "決まったこと" })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("branchchat:word-mode"))).toBeNull();
});

test("営業の場面では今の言葉のまま、AI のセッションの口の入口も出ない", async ({ page }) => {
  await enterSkipped(page, "sales");
  await expect(page.getByRole("heading", { level: 2, name: "決まったこと" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "main" })).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("branchchat:word-mode"))).toBeNull();
  await page.waitForTimeout(1_000);
  await expect(page.getByTestId("agent-howto")).toHaveCount(0);
});
