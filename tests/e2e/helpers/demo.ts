import { expect, type Locator, type Page } from "@playwright/test";

// E2E で使い回すデモの手順（第7周 T5：デモは出す側＝営業・役員で入るようになった）。
// 実際の AI は呼ばない：AI の API はブラウザの中で偽の応答に差し替える。

export const TOUR_KEY = "branchchat:tour";
export const PROJECT_URL = /\/projects\/[0-9a-f-]+$/;
/** 使い方の案内の 1 歩目の吹き出しの名前 */
export const FIRST_STEP = "話し合いを始める";

export type Scene = "sales" | "pta" | "dev";

/** 場面の視点の名前（dev は切り替え無し） */
export const ROLE: Record<"sales" | "pta", { member: string; owner: string }> = {
  sales: { member: "営業", owner: "PM" },
  pta: { member: "役員", owner: "会長" },
};

/** 偽の AI：会話からの下書き（merge-draft）と議事録からの候補（meeting-candidates）の両方を同じ項目で返す */
export async function fakeAi(page: Page, titles: string[], kind: "task" | "decision" = "task") {
  let calls = 0;
  const items = titles.map((title) => ({ op: "add", kind, title, source_message_ids: [] }));
  await page.route("**/api/ai/merge-draft", async (route) => {
    calls += 1;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ items, provider: "gemini", model: "偽の応答" }),
    });
  });
  await page.route("**/api/ai/meeting-candidates", async (route) => {
    calls += 1;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ topics: ["見本"], candidates: items, provider: "gemini", model: "偽の応答" }),
    });
  });
  return () => calls;
}

/**
 * 開発者の場面（dev）は最初からエンジニアモードで入る（第8周 F10）。今の言葉のまま確かめたいテストは、
 * 「人が今の言葉を選んだ」しるしを先に置く（人が選んだあとは場面で変えないので、今の言葉のまま）
 */
export async function keepPlainWords(page: Page) {
  await page.addInitScript(() => {
    try {
      localStorage.setItem("branchchat:word-mode-chosen", "1");
    } catch {
      // 読み込みの途中の画面では覚えられないことがある
    }
  });
}

/** 場面のデモに入る（案内の 1 歩目が出るまで待つ）。プロジェクトの URL を返す */
export async function enterDemo(page: Page, scene: Scene): Promise<string> {
  await page.goto(`/demo?scene=${scene}`);
  await page.waitForURL(PROJECT_URL, { timeout: 60_000 });
  await expect(page.getByRole("dialog", { name: FIRST_STEP })).toBeVisible({ timeout: 30_000 });
  return page.url();
}

/** 場面のデモに入り、案内を飛ばしたことにしてプロジェクトの画面を開き直す */
export async function enterDemoSkipped(page: Page, scene: Scene): Promise<string> {
  const url = await enterDemo(page, scene);
  await page.evaluate((key) => localStorage.setItem(key, JSON.stringify({ status: "skipped" })), TOUR_KEY);
  await page.reload();
  await expect(page.getByRole("heading", { name: "決まったこと", exact: true })).toBeVisible();
  return url;
}

/** 視点を切り替える（画面が読み込み直される）。広い画面も狭い画面も名前のボタン（第8周：狭い画面も 2 つ並び） */
export async function switchTo(page: Page, label: string) {
  const sw = page.locator('[data-testid="perspective-switch"]:visible');
  await sw.getByRole("button", { name: label, exact: true }).click();
  await expect(sw.getByRole("button", { name: label, exact: true })).toHaveAttribute("aria-pressed", "true", {
    timeout: 20_000,
  });
  await expect(page.getByRole("button", { name: "アカウントのメニュー" })).toContainText(`${label}（あなた）`);
}

/** 営業・PTA のデモで、反映する側（PM・会長）に切り替える */
export async function asOwner(page: Page, scene: "sales" | "pta") {
  await switchTo(page, ROLE[scene].owner);
}

/** 案内を飛ばしたことにして、反映する側でプロジェクトの画面を開く（営業・PTA）。dev はそのまま */
export async function enterDemoAsOwner(page: Page, scene: Scene): Promise<string> {
  const url = await enterDemoSkipped(page, scene);
  if (scene !== "dev") await asOwner(page, scene);
  return url;
}

export type Box = { x: number; y: number; width: number; height: number };

export const overlaps = (a: Box, b: Box) =>
  !(b.x + b.width <= a.x || a.x + a.width <= b.x || b.y + b.height <= a.y || a.y + a.height <= b.y);

/** 2 つの箱の端と端の距離（重なっていれば 0） */
export const gap = (a: Box, b: Box) =>
  Math.max(0, b.x - (a.x + a.width), a.x - (b.x + b.width), b.y - (a.y + a.height), a.y - (b.y + b.height));

export async function box(locator: Locator): Promise<Box> {
  return (await locator.boundingBox())!;
}
