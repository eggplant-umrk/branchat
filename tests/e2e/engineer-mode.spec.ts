import { expect, test, type Page } from "@playwright/test";
import { enterDemoAsOwner } from "./helpers/demo";

// エンジニアモード（画面の言葉を git の言葉に切り替える。第7周）の E2E。
// 先に：ローカルの Supabase（Docker）で匿名ログインを有効にして起動し、npm run test:e2e で流す。
// 実際の AI は呼ばない：/api/ai/meeting-candidates をブラウザの中で偽の応答に差し替える。


async function fakeMeetingCandidates(page: Page) {
  await page.route("**/api/ai/meeting-candidates", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        topics: ["引き継ぎ"],
        candidates: [{ op: "add", kind: "task", title: "後任の方への引き継ぎ資料を送る", source_message_ids: [] }],
        provider: "gemini",
        model: "偽の応答",
      }),
    });
  });
}

/** 営業のデモに入り、案内を飛ばしたことにして、反映する側（PM）でプロジェクトの画面を開く */
async function openSalesProject(page: Page) {
  return enterDemoAsOwner(page, "sales");
}

/** アカウントのメニューの「エンジニアモード」を押す */
async function toggleEngineerMode(page: Page) {
  await page.getByRole("button", { name: "アカウントのメニュー" }).click();
  await page.getByRole("menuitemcheckbox", { name: /エンジニアモード/ }).click();
  await expect(page.getByRole("menu")).toHaveCount(0);
}

test("メニューからエンジニアモードにすると、プロジェクト・話し合い・反映のお願いの画面が git の言葉になり、読み込み直しても覚えていて、戻すと元の言葉", async ({ page }) => {
  await fakeMeetingCandidates(page);
  const projectUrl = await openSalesProject(page);

  // 既定は今の言葉
  await expect(page.getByRole("heading", { level: 2, name: "決まったこと" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "話し合い" })).toBeVisible();

  // ① 切り替える：プロジェクトの画面
  await toggleEngineerMode(page);
  await expect(page.getByRole("heading", { level: 2, name: "main" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "ブランチ" })).toBeVisible();
  await expect(page.locator('[data-tour="new-branch"]:visible')).toHaveText("新しいブランチ");
  await expect(page.getByRole("button", { name: "この項目でブランチを切る" }).first()).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "決まったこと" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "この項目について話し合う" })).toHaveCount(0);

  // メニューの印も付いている
  await page.getByRole("button", { name: "アカウントのメニュー" }).click();
  await expect(page.getByRole("menuitemcheckbox", { name: /エンジニアモード/ })).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");

  // ② 読み込み直しても覚えている
  await page.reload();
  await expect(page.getByRole("heading", { level: 2, name: "main" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "ブランチ" })).toBeVisible();

  // 話し合いの画面
  await page.getByRole("link", { name: /\d{1,2}\/\d{1,2} 社内打ち合わせの議事録/ }).first().click();
  await page.waitForURL(/\/branches\/[0-9a-f-]+$/);
  const button = page.locator('[data-tour="draft-button"]');
  await expect(button).toHaveText("PR のドラフトを作る");
  await expect(page.getByRole("link", { name: "PR", exact: true })).toBeVisible();
  await expect(page.getByTestId("draft-note")).toContainText("AI がブランチからドラフトを作ります");

  // 反映のお願いの画面
  await button.click();
  await page.waitForURL(/\/merge$/, { timeout: 30_000 });
  await expect(page.getByRole("heading", { level: 1, name: "PR" })).toBeVisible();
  await expect(page.getByTestId("merge-request-status")).toHaveText("ドラフト");
  await expect(page.getByRole("button", { name: "マージする" })).toBeVisible();
  await expect(page.getByRole("button", { name: "クローズする" })).toBeVisible();
  await expect(page.getByText("ドラフトです。中身を確かめて、よければ「マージする」を押すと main にマージされます。")).toBeVisible();
  await expect(page.getByRole("button", { name: "反映する" })).toHaveCount(0);

  // ③ 戻すと元の言葉
  await toggleEngineerMode(page);
  await expect(page.getByRole("heading", { level: 1, name: "反映のお願い" })).toBeVisible();
  await expect(page.getByTestId("merge-request-status")).toHaveText("下書き");
  await expect(page.getByRole("button", { name: "反映する" })).toBeVisible();
  await expect(page.getByRole("button", { name: "見送る" })).toBeVisible();

  await page.goto(projectUrl);
  await expect(page.getByRole("heading", { level: 2, name: "決まったこと" })).toBeVisible();
  await expect(page.locator('[data-tour="new-branch"]:visible')).toHaveText("新しい話し合い");
  expect(await page.evaluate(() => localStorage.getItem("branchchat:word-mode"))).toBeNull();
});

// 使い方の案内の文の言葉は tests/e2e/tour.spec.ts（エンジニアモードでは、案内の文も画面と同じ言葉になる）で確かめる
