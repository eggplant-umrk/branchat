import { expect, test, type Page } from "@playwright/test";

// 「決まったこと」の一覧の検索と絞り込み（第7周）の E2E。
// 先に：ローカルの Supabase（Docker）で匿名ログインを有効にして起動し、npm run test:e2e で流す。
// AI は呼ばない（この画面の絞り込みは画面の中だけ）。

const TOUR_KEY = "branchchat:tour";
const PROJECT_URL = /\/projects\/[0-9a-f-]+$/;

/** 営業のデモに入り、案内を飛ばしたことにしてプロジェクトの画面を開き直す */
async function openSalesProject(page: Page) {
  await page.goto("/demo?scene=sales");
  await page.waitForURL(PROJECT_URL, { timeout: 60_000 });
  // 案内が始まってから飛ばしたことにする（先に書くと、案内の始まりで上書きされる）
  await expect(page.getByRole("dialog", { name: "話し合いを始める" })).toBeVisible();
  await page.evaluate((key) => localStorage.setItem(key, JSON.stringify({ status: "skipped" })), TOUR_KEY);
  await page.reload();
  const panel = page.locator('section[aria-labelledby="main-heading"]');
  await expect(panel.getByRole("link", { name: "A 社に見積書を送る" })).toBeVisible();
  return panel;
}

test("言葉で絞れる・種類で絞れる・0 件なら一言と絞り込みを外すボタン", async ({ page }) => {
  const panel = await openSalesProject(page);
  const search = panel.getByRole("searchbox", { name: "決まったことを言葉で探す" });

  // 言葉で絞る（題名・本文から）
  await search.fill("見積");
  await expect(panel.getByRole("link", { name: "A 社に見積書を送る" })).toBeVisible();
  await expect(panel.getByRole("link", { name: /納期は \d{1,2} 月末で回答する/ })).toHaveCount(0);
  await expect(panel.getByText(/\d+ 件中 1 件/)).toBeVisible();

  // 外すと元に戻る
  await panel.getByRole("button", { name: "絞り込みを外す" }).click();
  await expect(search).toHaveValue("");
  await expect(panel.getByRole("link", { name: /納期は \d{1,2} 月末で回答する/ })).toBeVisible();

  // 種類で絞る：保留だけ
  await panel.getByRole("combobox", { name: "種類で絞る" }).selectOption({ label: "保留" });
  await expect(panel.getByRole("link", { name: "保守の料金は月額か年額か" })).toBeVisible();
  await expect(panel.getByRole("link", { name: "A 社に見積書を送る" })).toHaveCount(0);
  await expect(panel.getByRole("heading", { level: 3, name: /^決定/ })).toHaveCount(0);

  // 種類と状態の組み合わせ：保留で未完了なら残り、保留で完了は 0 件
  const status = panel.getByRole("combobox", { name: "状態で絞る" });
  await status.selectOption({ label: "未完了" });
  await expect(panel.getByRole("link", { name: "保守の料金は月額か年額か" })).toBeVisible();
  await status.selectOption({ label: "完了" });
  await expect(panel.getByText("当てはまる項目はありません。")).toBeVisible();
  await expect(panel.getByRole("link", { name: "保守の料金は月額か年額か" })).toHaveCount(0);

  // 言葉も足して 0 件のまま。「絞り込みを外す」で全部外れる
  await search.fill("どこにも無い言葉");
  await expect(panel.getByText("当てはまる項目はありません。")).toBeVisible();
  await expect(panel.getByRole("heading", { level: 3 })).toHaveCount(0);
  await panel.getByRole("button", { name: "絞り込みを外す" }).click();
  await expect(panel.getByText("当てはまる項目はありません。")).toHaveCount(0);
  await expect(panel.getByRole("combobox", { name: "種類で絞る" })).toHaveValue("");
  await expect(panel.getByRole("combobox", { name: "状態で絞る" })).toHaveValue("");
  await expect(panel.getByRole("heading", { level: 3 })).toHaveCount(3);
});

test("エンジニアモードでも言葉の欄の名前が main の言葉になる", async ({ page }) => {
  const panel = await openSalesProject(page);
  await page.getByRole("button", { name: "アカウントのメニュー" }).click();
  await page.getByRole("menuitemcheckbox", { name: /エンジニアモード/ }).click();
  await expect(panel.getByRole("searchbox", { name: "main を言葉で探す" })).toBeVisible();
  await panel.getByRole("searchbox", { name: "main を言葉で探す" }).fill("見積");
  await expect(panel.getByRole("link", { name: "A 社に見積書を送る" })).toBeVisible();
  // 戻しておく
  await page.getByRole("button", { name: "アカウントのメニュー" }).click();
  await page.getByRole("menuitemcheckbox", { name: /エンジニアモード/ }).click();
  await expect(panel.getByRole("searchbox", { name: "決まったことを言葉で探す" })).toBeVisible();
});

test("幅 375 でも検索の 1 段は 1 行に収まり、横にはみ出さない", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const panel = await openSalesProject(page);
  const bar = panel.getByRole("search");
  const parts = [
    bar.getByRole("searchbox"),
    bar.getByRole("combobox", { name: "種類で絞る" }),
    bar.getByRole("combobox", { name: "担当で絞る" }),
    bar.getByRole("combobox", { name: "状態で絞る" }),
  ];
  const boxes = [];
  for (const part of parts) {
    const box = await part.boundingBox();
    expect(box).not.toBeNull();
    boxes.push(box!);
  }
  // 全部が同じ行（縦の中心のずれが小さい）・画面の幅の中
  const centers = boxes.map((b) => b.y + b.height / 2);
  expect(Math.max(...centers) - Math.min(...centers)).toBeLessThan(8);
  for (const b of boxes) {
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(375);
  }
  // 言葉の欄が潰れていない
  expect(boxes[0].width).toBeGreaterThan(80);
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(scrollWidth).toBeLessThanOrEqual(375);

  // 長い選び先を選んでも 1 行のまま
  await parts[3].selectOption({ label: "置き換え済み" });
  await parts[2].selectOption({ label: "担当なし" });
  const after = await Promise.all(parts.map((p) => p.boundingBox()));
  const centers2 = after.map((b) => b!.y + b!.height / 2);
  expect(Math.max(...centers2) - Math.min(...centers2)).toBeLessThan(8);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});
