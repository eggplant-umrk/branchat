import { expect, test, type Browser, type Page } from "@playwright/test";
import { SEED_PROJECT_NAME, SEED_USERS, seedPassword } from "../../scripts/seed-constants";
import { PROJECT_URL, enterDemoAsOwner } from "./helpers/demo";

// 決まったこと全体の変わった記録（/projects/[projectId]/history）と、変更の取り消し（第7周、担当 HA）の E2E。
// 先に：ローカルの Supabase（Docker）で匿名ログインを有効にして起動し、db reset → npm run seed。
// 実際の AI は呼ばない（見本の確かめ待ちの反映のお願いを反映するだけ）。

/** 営業のデモに入り、案内を飛ばしたことにして、反映する側（PM）でプロジェクトの画面を開く */
async function openSalesProject(page: Page) {
  const url = await enterDemoAsOwner(page, "sales");
  await expect(page.getByRole("heading", { level: 2, name: "決まったこと" })).toBeVisible();
  return url;
}

/** 記録の時刻（新しい順に並んでいるか） */
async function entryTimes(page: Page) {
  return page.getByTestId("history-entry").locator("time").evaluateAll((els) => els.map((e) => e.getAttribute("datetime") ?? ""));
}

async function count(page: Page) {
  const text = (await page.getByTestId("history-count").textContent()) ?? "";
  return Number(text.match(/(\d+) 件/)?.[1] ?? "NaN");
}

test("owner：反映した変更が新しい順に出て、取り消すと前の状態に戻り記録が 1 件増える。エンジニアモードでは対応表の言葉", async ({ page }) => {
  const projectUrl = await openSalesProject(page);

  // 見本の確かめ待ちの反映のお願いを反映する
  const href = await page.getByRole("link", { name: "保守の料金をどうするか" }).first().getAttribute("href");
  await page.goto(href!.endsWith("/merge") ? href! : `${href}/merge`);
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "反映する" }).click();
  await page.waitForURL(projectUrl, { timeout: 30_000 });

  // プロジェクト画面から 1 回で行ける
  await page.getByTestId("history-link").click();
  await page.waitForURL(/\/history$/);
  await expect(page.getByRole("heading", { level: 1, name: "決まったことの変わった記録" })).toBeVisible();
  await expect(page.getByTestId("history-entry").first()).toBeVisible();

  // 新しい順。いちばん上は今反映した変更（反映のお願いへのリンク付き）
  const times = await entryTimes(page);
  expect(times.length).toBeGreaterThan(1);
  expect([...times].sort().reverse()).toEqual(times);
  const top = page.getByTestId("history-entry").first();
  await expect(top).toContainText("反映のお願いから");
  await expect(top.getByTestId("history-merge-link")).toHaveText("反映のお願い");

  // その項目を「すぐできること」で 2 回変える（番の人・見直し日）
  await top.getByTestId("history-item-title").click();
  await page.waitForURL(/\/items\/[0-9a-f-]+$/);
  const itemUrl = page.url();
  const holder = page.getByLabel("番を渡す", { exact: true });
  const before = await holder.inputValue();
  const options = await holder.locator("option").evaluateAll((els) => els.map((e) => (e as HTMLOptionElement).value));
  const next = options.find((v) => v !== before)!;
  await holder.selectOption(next);
  await expect(page.getByText(/の番にしました|番の人を空にしました/)).toBeVisible();
  await page.getByRole("button", { name: "+1 日" }).click();
  await expect(page.getByText(/見直し日を \+1 日/)).toBeVisible();

  await page.goto(`${projectUrl}/history`);
  await expect(page.getByTestId("history-entry").first()).toContainText("直接の変更");
  const n = await count(page);
  // いちばん新しい変更（見直し日）は取り消せる。その前の変更（番の人）は、あとで同じ項目が変わったので理由が出る
  const latest = page.getByTestId("history-entry").nth(0);
  const older = page.getByTestId("history-entry").nth(1);
  await expect(latest).toContainText("次に見直す日");
  await expect(older).toContainText("番の人");
  await expect(older.getByTestId("history-revert-blocked")).toHaveText(
    "このあとに同じ項目がさらに変わっているため、取り消せません。",
  );
  await expect(older.getByTestId("history-revert")).toHaveCount(0);

  page.once("dialog", (d) => {
    expect(d.message()).toContain("この変更を取り消しますか？");
    void d.accept();
  });
  await latest.getByTestId("history-revert").click();
  await expect(page.getByTestId("history-notice")).toHaveText("変更を取り消しました。");
  await expect.poll(() => count(page)).toBe(n + 1);
  const revertRow = page.getByTestId("history-entry").first();
  await expect(revertRow).toContainText("変更の取り消し");
  await expect(revertRow).toContainText("変更を取り消しました");
  await expect(revertRow).toContainText(/対象：.+ の記録/);
  await expect(page.getByTestId("history-entry").nth(1).getByTestId("history-reverted")).toHaveText("取り消された変更");

  // 項目の見直し日は前の状態に戻っている（番の人は変えたまま）
  const reverted = page.getByTestId("history-entry").nth(1);
  const diff = (await reverted.getByTestId("history-diff").textContent()) ?? "";
  const beforeDate = diff.match(/次に見直す日：(.+?)→/)?.[1]?.trim();
  await page.goto(itemUrl);
  await expect(page.getByLabel("番を渡す", { exact: true })).toHaveValue(next);
  if (beforeDate && beforeDate !== "なし") {
    await expect(page.getByText(beforeDate).first()).toBeVisible();
  }

  // エンジニアモード（ブラウザに覚える値で切り替え）
  await page.goto(projectUrl);
  await page.evaluate(() => localStorage.setItem("branchchat:word-mode", "engineer"));
  await page.reload();
  await expect(page.getByTestId("history-link")).toHaveText("コミットログ");
  await page.getByTestId("history-link").click();
  await page.waitForURL(/\/history$/);
  await expect(page.getByRole("heading", { level: 1, name: "main のコミットログ" })).toBeVisible();
  await expect(page.getByTestId("history-entry").first()).toContainText("リバート");
  // リバートの対象は日時ではなく、短い記号（7 桁）と題名
  await expect(page.getByTestId("history-entry").first()).toContainText(/対象：[0-9a-f]{7} 「.+」/);
  await expect(page.getByTestId("history-entry").nth(1).getByTestId("history-reverted")).toHaveText("リバート済み");
  await expect(page.getByTestId("history-entry").nth(1).getByTestId("history-diff")).toContainText("- 次に見直す日：");
  await expect(page.getByTestId("history-entry").nth(1).getByTestId("history-diff")).toContainText("+ 次に見直す日：");
  await expect(page.getByTestId("history-entry").first().getByTestId("history-revert")).toHaveText("リバート");
  await expect(page.getByText("PR から").first()).toBeVisible();
  await expect(page.getByText("変わった記録")).toHaveCount(0);
  await expect(page.getByText("取り消す")).toHaveCount(0);
  await page.evaluate(() => localStorage.removeItem("branchchat:word-mode"));
});

async function login(browser: Browser, email: string): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/login");
  await page.getByLabel("メールアドレス").fill(email);
  await page.getByLabel("パスワード", { exact: true }).fill(seedPassword());
  await page.locator("form").getByRole("button", { name: "ログイン", exact: true }).click();
  await page.waitForURL("**/projects");
  await page.getByRole("link", { name: SEED_PROJECT_NAME }).first().click();
  await page.waitForURL(PROJECT_URL);
  return page;
}

test("member には取り消しが出ない（owner には出る）。絞り込みは画面の中で効く", async ({ browser }) => {
  // owner（alice）が項目を 1 つ変える
  const alice = await login(browser, SEED_USERS[0].email);
  const projectUrl = alice.url();
  await alice.getByTestId("history-link").click();
  await alice.waitForURL(/\/history$/);
  await alice.getByTestId("history-item-title").first().click();
  await alice.waitForURL(/\/items\/[0-9a-f-]+$/);
  await alice.getByRole("button", { name: "+1 日" }).click();
  await expect(alice.getByText(/見直し日を \+1 日/)).toBeVisible();
  await alice.goto(`${projectUrl}/history`);
  await expect(alice.getByTestId("history-entry").first().getByTestId("history-revert")).toBeVisible();

  // 絞り込み：人（Alice）・言葉
  const total = await count(alice);
  await alice.getByTestId("history-filter-person").selectOption({ label: SEED_USERS[0].displayName });
  await expect(alice.getByTestId("history-count")).toContainText(`/ ${total} 件`);
  await alice.getByTestId("history-filter-text").fill("どこにもない言葉のはず");
  await expect(alice.getByText("絞り込みに合う記録はありません。")).toBeVisible();
  await alice.getByRole("button", { name: "絞り込みを外す" }).click();
  await expect(alice.getByTestId("history-count")).toHaveText(`${total} 件`);

  // member（bob）には同じ記録が見えるが、取り消しのボタンも理由も出ない
  const bob = await login(browser, SEED_USERS[1].email);
  await bob.goto(`${projectUrl}/history`);
  await expect(bob.getByTestId("history-entry").first()).toBeVisible();
  expect(await count(bob)).toBe(total);
  await expect(bob.getByTestId("history-revert")).toHaveCount(0);
  await expect(bob.getByTestId("history-revert-blocked")).toHaveCount(0);
  // member が RPC を直接呼んでも取り消せないことは pgTAP（supabase/tests/database/history_revert.test.sql）で確かめる
});
