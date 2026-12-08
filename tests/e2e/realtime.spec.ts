import { expect, test, type Browser, type Page } from "@playwright/test";
import {
  SEED_BRANCH_STANDALONE,
  SEED_PROJECT_NAME,
  SEED_USERS,
  seedPassword,
} from "../../scripts/seed-constants";

// 2人（alice と bob）が別々のブラウザでログインし、同じブランチでメッセージがリアルタイムに届くか。

async function loginAndOpenBranch(browser: Browser, email: string): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/login");
  await page.getByLabel("メールアドレス").fill(email);
  await page.getByLabel("パスワード", { exact: true }).fill(seedPassword());
  // 「ログイン」は切り替えタブにもあるので、form の送信ボタンを押す
  await page.locator("form").getByRole("button", { name: "ログイン", exact: true }).click();
  await page.waitForURL("**/projects");

  await page.getByRole("link", { name: SEED_PROJECT_NAME }).first().click();
  await page.waitForURL(/\/projects\/[0-9a-f-]+$/);

  await page.getByRole("link", { name: new RegExp(SEED_BRANCH_STANDALONE) }).first().click();
  await page.waitForURL(/\/branches\/[0-9a-f-]+$/);
  await expect(page.getByTestId("message-input")).toBeVisible();
  // 既存のメッセージが読み込まれるまで待つ（購読の準備ができたとみなす）
  await expect(page.getByTestId("message-item").first()).toBeVisible();
  return page;
}

test("2人のあいだでメッセージがリアルタイムに届く", async ({ browser }) => {
  const alice = await loginAndOpenBranch(browser, SEED_USERS[0].email);
  const bob = await loginAndOpenBranch(browser, SEED_USERS[1].email);
  // Realtime の購読が張られるまで少し待つ
  await alice.waitForTimeout(1500);

  const fromAlice = `alice から ${Date.now()}`;
  await alice.getByTestId("message-input").fill(fromAlice);
  await alice.getByTestId("message-send").click();

  await expect(alice.getByTestId("message-item").filter({ hasText: fromAlice })).toHaveCount(1);
  // bob の画面には再読み込みなしで届く
  await expect(bob.getByTestId("message-item").filter({ hasText: fromAlice })).toHaveCount(1);

  const fromBob = `bob から ${Date.now()}`;
  await bob.getByTestId("message-input").fill(fromBob);
  await bob.getByTestId("message-input").press("Enter");

  await expect(alice.getByTestId("message-item").filter({ hasText: fromBob })).toHaveCount(1);
  // 自分の送信が二重に表示されない
  await expect(bob.getByTestId("message-item").filter({ hasText: fromBob })).toHaveCount(1);
});
