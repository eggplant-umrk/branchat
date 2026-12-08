import { expect, test, type Page } from "@playwright/test";
import { asOwner, enterDemoAsOwner, enterDemoSkipped, keepPlainWords, switchTo } from "./helpers/demo";

// 「あなたの番」に、担当が自分のやることと、自分が出して決まったことが先に変わった反映のお願いも出す（第8周 H1）の E2E。
// 先に：ローカルの Supabase（Docker）で匿名ログインを有効にして起動し、npm run test:e2e で流す。AI は呼ばない。
// 営業のデモで確かめる（営業＝反映のお願いを出す人、PM＝確かめて反映する人）。

const stamp = Date.now().toString(36);
const MAINTENANCE_REQUEST = "「保守の料金をどうするか」の反映のお願い";

function waitingPanel(page: Page) {
  return page.locator('section[aria-labelledby="waiting-heading"]');
}

/** 一覧の読み込みが終わるまで待つ（見出しに件数が出る） */
async function waitReady(page: Page) {
  await expect(waitingPanel(page).getByRole("heading", { name: /あなたの番\s*\d+ 件/ })).toBeVisible({ timeout: 20_000 });
}

/** 決まったことに、やることを手で足す（担当と番の人を選ぶ） */
async function addTask(page: Page, title: string, assignee: string, holder: string) {
  const main = page.locator('section[aria-labelledby="main-heading"]');
  await main.getByRole("button", { name: "項目を追加" }).click();
  const form = main.locator("form").filter({ has: page.getByRole("button", { name: "追加する" }) });
  // ラベルの中に選ぶ欄がある形なので、getByLabel の完全一致ではなく、欄の名前で探す
  await form.getByRole("combobox", { name: "種類", exact: true }).selectOption({ label: "やること" });
  await form.getByRole("textbox", { name: "タイトル", exact: true }).fill(title);
  await form.getByRole("combobox", { name: "担当者（やる人・任意）" }).selectOption({ label: assignee });
  await form.getByRole("combobox", { name: "番の人（いま返事・判断をする人・任意）" }).selectOption({ label: holder });
  await form.getByRole("button", { name: "追加する" }).click();
  await expect(main.getByRole("link", { name: title })).toBeVisible();
}

test("担当が自分のやることが、あなたの番に出る（番の人がほかの人でも。番の人も自分なら 1 行）", async ({ page }) => {
  await keepPlainWords(page);
  const projectUrl = await enterDemoAsOwner(page, "sales");
  const onlyAssigned = `H1 担当は営業・番は PM ${stamp}`;
  const both = `H1 担当も番も営業 ${stamp}`;
  await addTask(page, onlyAssigned, "営業", "PM");
  await addTask(page, both, "営業", "営業");

  // PM：番の人が自分の 1 件だけ（担当が営業のものは、番でなければ出ない）
  await waitReady(page);
  const pmPanel = waitingPanel(page);
  await expect(pmPanel.locator("li").filter({ hasText: onlyAssigned })).toHaveCount(1);
  await expect(pmPanel.locator("li").filter({ hasText: both })).toHaveCount(0);

  // 営業：担当が自分のやることが 2 件とも出る（番も担当も自分のものは 1 行）
  await switchTo(page, "営業");
  await waitReady(page);
  const panel = waitingPanel(page);
  await expect(panel.getByTestId("waiting-hint")).toHaveText(
    "あなたが動く番のもの",
  );
  await expect(panel.locator("li").filter({ hasText: onlyAssigned })).toHaveCount(1);
  await expect(panel.locator("li").filter({ hasText: both })).toHaveCount(1);

  // 行の行き先は、今ある項目の画面
  const action = panel.getByRole("link", { name: `${onlyAssigned}：項目を見る` });
  await expect(action).toHaveText("項目を見る");
  await action.click();
  await page.waitForURL(/\/items\/[0-9a-f-]+$/);
  await expect(page.getByText(onlyAssigned).first()).toBeVisible();
  expect(page.url().startsWith(projectUrl)).toBe(true);
  // やることの「+1 日」で変わるのは見直す日で、期限ではないと書いてある（第8周 H2）
  await expect(page.getByTestId("review-date-note")).toHaveText("次に見直す日を延ばす（期限は変わりません）");
});

test("ぶつかった反映のお願いが、出した人のあなたの番に出る（エンジニアモードでも言葉がそろう）", async ({ page }) => {
  await keepPlainWords(page);
  const projectUrl = await enterDemoSkipped(page, "sales");

  // 営業：見本の確かめ待ちの反映のお願いは営業が出したもの。まだ何も先に変わっていないので出ない
  await waitReady(page);
  await expect(waitingPanel(page).locator("li").filter({ hasText: MAINTENANCE_REQUEST })).toHaveCount(0);

  // PM：反映のお願いが終えようとしている項目を、直接の変更で先に変える（見直し日を延ばす）
  await asOwner(page, "sales");
  const main = page.locator('section[aria-labelledby="main-heading"]');
  const href = await main.getByRole("link", { name: "保守の料金は月額か年額か" }).first().getAttribute("href");
  await page.goto(href!);
  await page.waitForURL(/\/items\/[0-9a-f-]+$/);
  await page.getByRole("button", { name: "+1 日" }).click();
  await expect(page.getByText(/見直し日を \+1 日/)).toBeVisible();

  // PM の行は今のまま「反映する」で、出した側と同じ印が付く（第9周 K2）
  await page.goto(projectUrl);
  await waitReady(page);
  const pmRow = waitingPanel(page).locator("li").filter({ hasText: MAINTENANCE_REQUEST });
  await expect(pmRow).toHaveCount(1);
  await expect(pmRow.getByRole("link", { name: `${MAINTENANCE_REQUEST}：反映する` })).toBeVisible();
  await expect(pmRow.getByTestId("waiting-changed-since")).toHaveText("決まったことが先に変わっています");

  // 営業：出した人の番に「確かめる」で出て、印が付く
  await switchTo(page, "営業");
  await waitReady(page);
  const row = waitingPanel(page).locator("li").filter({ hasText: MAINTENANCE_REQUEST });
  await expect(row).toHaveCount(1);
  await expect(row.getByTestId("waiting-changed-since")).toHaveText("決まったことが先に変わっています");
  const action = row.getByRole("link", { name: `${MAINTENANCE_REQUEST}：確かめる` });
  await expect(action).toHaveText("確かめる");

  // エンジニアモード：反映のお願いの画面の知らせと同じ言葉（main が先に変わっています・PR）
  await page.evaluate(() => {
    localStorage.setItem("branchchat:word-mode", "engineer");
    localStorage.setItem("branchchat:word-mode-chosen", "1");
  });
  await page.reload();
  await waitReady(page);
  const engRow = waitingPanel(page).locator("li").filter({ hasText: "「保守の料金をどうするか」の PR" });
  await expect(engRow).toHaveCount(1);
  await expect(engRow.getByTestId("waiting-changed-since")).toHaveText("main が先に変わっています");
  await expect(waitingPanel(page).getByTestId("waiting-hint")).toHaveText(
    "あなたが動く番のもの",
  );

  // 行き先は今ある反映のお願いの画面で、同じ知らせが出ている
  await engRow.getByRole("link", { name: /確かめる$/ }).click();
  await page.waitForURL(/\/merge$/, { timeout: 30_000 });
  await expect(page.getByTestId("changed-since")).toBeVisible();
  // 営業は反映できないので、「確かめてから反映して」ではなく、コメントで PM に伝える案内（第8周 H2）
  await expect(page.getByTestId("changed-since")).toContainText("必要ならコメントで PM に伝えてください。");
  await expect(page.getByTestId("changed-since")).not.toContainText("確かめてから");
  // 何が先に変わったか（PM の「+1 日」で延びた見直し日）が囲みの中に出る。エンジニアモードなので「-」「+」の 2 行（第8周 H3）
  const changed = page.getByTestId("changed-since");
  await expect(changed.getByTestId("changed-since-diff").first()).toBeVisible();
  await expect(changed).toContainText(/- 次に見直す日：\d{4}\/\d{2}\/\d{2}/);
  await expect(changed).toContainText(/\+ 次に見直す日：\d{4}\/\d{2}\/\d{2}/);
});
