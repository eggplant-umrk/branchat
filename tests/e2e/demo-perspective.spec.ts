import { expect, test, type Page } from "@playwright/test";
import { keepPlainWords } from "./helpers/demo";

// デモの視点の切り替え（第7周。migration 20261129000030_demo_perspective・components/demo/PerspectiveSwitch.tsx）の E2E。
// 先に：ローカルの Supabase（Docker）で匿名ログインを有効にして起動し、npm run test:e2e で流す。AI は呼ばない。
// 第7周 T5：最初の視点は出す側（営業・役員）。使い方の案内が出す側から始まる本筋の 1 周になったため

const TOUR_KEY = "branchchat:tour";
const PROJECT_URL = /\/projects\/[0-9a-f-]+$/;

/** 場面のデモに入り、案内を飛ばしたことにしてプロジェクトの画面を開き直す */
async function enterDemo(page: Page, scene: "sales" | "pta" | "dev") {
  // 今の言葉で確かめる（dev は最初からエンジニアモードのため）
  await keepPlainWords(page);
  await page.goto(`/demo?scene=${scene}`);
  await page.waitForURL(PROJECT_URL, { timeout: 60_000 });
  await expect(page.getByRole("dialog", { name: "話し合いを始める" })).toBeVisible();
  await page.evaluate((key) => localStorage.setItem(key, JSON.stringify({ status: "skipped" })), TOUR_KEY);
  await page.reload();
  return page.url();
}

/** 視点を切り替える（画面が読み込み直される） */
async function switchTo(page: Page, label: string) {
  const sw = page.locator('[data-testid="perspective-switch"]:visible');
  await sw.getByRole("button", { name: label, exact: true }).click();
  await expect(sw.getByRole("button", { name: label, exact: true })).toHaveAttribute("aria-pressed", "true", {
    timeout: 20_000,
  });
}

async function openMergeOf(page: Page, projectUrl: string, branchTitle: string) {
  if (page.url() !== projectUrl) await page.goto(projectUrl);
  const href = await page.getByRole("link", { name: branchTitle }).first().getAttribute("href");
  await page.goto(href!.endsWith("/merge") ? href! : `${href}/merge`);
  await page.waitForURL(/\/merge$/, { timeout: 30_000 });
}

test("営業の場面：営業の視点で反映のお願いを出せる・反映はできない → PM に切り替えて反映 → 営業に戻ると反映されたのが見える", async ({ page }) => {
  const projectUrl = await enterDemo(page, "sales");

  // 切り替えはヘッダーに 1 か所。最初は営業（反映のお願いを出す側）
  const sw = page.locator('[data-testid="perspective-switch"]:visible');
  await expect(sw).toBeVisible();
  await expect(sw).toHaveAttribute("data-tour", "perspective-switch");
  await expect(sw.getByRole("button", { name: "営業", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(sw.getByRole("button", { name: "PM", exact: true })).toHaveAttribute("aria-pressed", "false");
  // 視点の説明の一行（第8周：PC・スマホで同じ言い方）
  await expect(sw.getByRole("button", { name: "営業", exact: true })).toHaveAttribute(
    "title",
    "営業＝反映のお願いを出す人／PM＝確かめて反映する人",
  );
  await expect(page.getByRole("button", { name: "アカウントのメニュー" })).toContainText("営業（あなた）");
  await expect(page.getByText("見本：A 社への新サービスの提案").first()).toBeVisible();

  // 見本の確かめ待ちの反映のお願いは営業が出したもの。営業は反映できない
  await openMergeOf(page, projectUrl, "保守の料金をどうするか");
  await expect(page.getByTestId("merge-request-requester")).toHaveText("出した人：営業（あなた）");
  // デモでは「管理する人」ではなく場面の名前（PM）で言う（第8周）
  await expect(page.getByText("確かめ待ちです。PM が確かめて反映するのを待っています。")).toBeVisible();
  await expect(page.getByRole("button", { name: "反映する" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "見送る" })).toHaveCount(0);

  // 営業の視点で、新しい反映のお願いを出す
  await openMergeOf(page, projectUrl, "導入事例の資料、どれを使うか");
  await page.getByRole("button", { name: "反映のお願いを作る" }).click();
  await expect(page.getByTestId("merge-request-status")).toHaveText("下書き");
  await page.getByRole("button", { name: "項目を足す" }).click();
  await page.getByLabel("タイトル").fill("導入事例は B 社の事例を使う");
  await page.locator("form").getByRole("button", { name: "項目を足す" }).click();
  await expect(page.getByText("導入事例は B 社の事例を使う").first()).toBeVisible();
  await page.getByRole("button", { name: "確かめてもらう" }).click();
  await expect(page.getByTestId("merge-request-status")).toHaveText("確かめ待ち");
  await expect(page.getByRole("button", { name: "反映する" })).toHaveCount(0);
  const mergeUrl = page.url();

  // PM に切り替える：確かめて反映できる
  await switchTo(page, "PM");
  expect(page.url()).toBe(mergeUrl);
  await expect(page.getByTestId("merge-request-requester")).toHaveText("出した人：営業");
  page.once("dialog", (d) => void d.accept());
  await page.locator('[data-tour="merge-request"]').click();
  await page.waitForURL(projectUrl, { timeout: 30_000 });
  await expect(page.getByText("導入事例は B 社の事例を使う").first()).toBeVisible();

  // 営業に戻ると、反映されたのが見える
  await switchTo(page, "営業");
  await expect(page.getByRole("button", { name: "アカウントのメニュー" })).toContainText("営業（あなた）");
  await expect(page.getByText("導入事例は B 社の事例を使う").first()).toBeVisible();

  // 変わった記録の行に、出した人（営業）と確かめて反映した人（PM）の 2 人が出る（第8周）
  await page.goto(`${projectUrl}/history`);
  const row = page.getByTestId("history-entry").filter({ hasText: "導入事例は B 社の事例を使う" }).first();
  await expect(row.getByTestId("history-requester")).toHaveText("営業（あなた） が");
  await expect(row.getByTestId("history-merger")).toHaveText("PM が確かめて反映");
  await expect(row.getByTestId("history-handoff")).toContainText("反映のお願いを出し");
  // 項目の詳細の変わった記録も同じ
  await row.getByTestId("history-item-title").click();
  await expect(page.getByTestId("item-history-handoff").first()).toContainText(/営業(（あなた）)? が出し/);
  await expect(page.getByTestId("item-history-handoff").first()).toContainText("PM が確かめて反映");
  // エンジニアモードでは「PR を出し → PM がマージ」
  await page.evaluate(() => localStorage.setItem("branchchat:word-mode", "engineer"));
  await page.goto(`${projectUrl}/history`);
  const rowEn = page.getByTestId("history-entry").filter({ hasText: "導入事例は B 社の事例を使う" }).first();
  await expect(rowEn.getByTestId("history-merge-link")).toHaveText("PR");
  await expect(rowEn.getByTestId("history-handoff")).toContainText("を出し");
  await expect(rowEn.getByTestId("history-merger")).toHaveText("PM がマージ");
  await page.evaluate(() => localStorage.removeItem("branchchat:word-mode"));
  await page.goto(projectUrl);

  // 入り直しても切り替えは残る（同じ 2 人目を新しいデモに入れ直す）。入り直すと最初の視点（営業）
  await switchTo(page, "PM");
  const before = page.url();
  await page.getByTestId("demo-banner").getByRole("link", { name: "入り直す" }).click();
  await page.waitForURL((url) => PROJECT_URL.test(url.pathname) && url.href !== before, { timeout: 60_000 });
  await expect(
    page.locator('[data-testid="perspective-switch"]:visible').getByRole("button", { name: "営業", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "アカウントのメニュー" })).toContainText("営業（あなた）");
  await expect(page.getByText("導入事例は B 社の事例を使う")).toHaveCount(0);
});

test("幅 375：切り替えは広い画面と同じ 2 つ並び（営業｜PM）で、押すとその視点になる。話し合いのパンくずは隠れない", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await enterDemo(page, "sales");
  const sw = page.locator('[data-testid="perspective-switch"]:visible');
  await expect(sw.getByRole("button", { name: "営業", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(sw.getByRole("button", { name: "PM", exact: true })).toHaveAttribute("aria-pressed", "false");
  await sw.getByRole("button", { name: "PM", exact: true }).click();
  await expect(sw.getByRole("button", { name: "PM", exact: true })).toHaveAttribute("aria-pressed", "true", {
    timeout: 20_000,
  });
  const href = await page.getByRole("link", { name: /\d{1,2}\/\d{1,2} 社内打ち合わせの議事録/ }).first().getAttribute("href");
  await page.goto(href!);
  await page.waitForURL(/\/branches\/[0-9a-f-]+$/);
  await expect(page.getByRole("navigation", { name: "パンくずリスト" }).getByText(/^\d{1,2}\/\d{1,2} 社内打ち合わせの議事録$/)).toBeVisible();
});

test("PTA の場面：視点の名前は役員 ⇄ 会長", async ({ page }) => {
  await enterDemo(page, "pta");
  const sw = page.locator('[data-testid="perspective-switch"]:visible');
  await expect(sw.getByRole("button", { name: "役員", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "アカウントのメニュー" })).toContainText("役員（あなた）");
  await switchTo(page, "会長");
  await expect(page.getByRole("button", { name: "アカウントのメニュー" })).toContainText("会長（あなた）");
  await expect(page.getByText("見本：さくら小 PTA 運営委員会").first()).toBeVisible();
  await expect(sw.getByRole("button", { name: "営業", exact: true })).toHaveCount(0);
});

test("個人開発者の場面：切り替えは出ず、見本の反映のお願いは AI セッションから出したもの", async ({ page }) => {
  const projectUrl = await enterDemo(page, "dev");
  await expect(page.getByRole("button", { name: "アカウントのメニュー" })).toContainText("あなた（デモ）");
  await page.waitForTimeout(1_500);
  await expect(page.getByTestId("perspective-switch")).toHaveCount(0);
  await openMergeOf(page, projectUrl, "DB の表の名前をそろえる");
  await expect(page.getByTestId("merge-request-requester")).toHaveText("出した人：AI セッション（セッション C（DB 担当））から");
  await expect(page.locator('[data-tour="merge-request"]')).toBeVisible();
  // 一覧でも、反映のお願いの画面と同じ書き方（第8周）
  await page.goto(`${projectUrl}/requests`);
  await expect(
    page.getByTestId("request-row").filter({ hasText: "DB の表の名前をそろえる" }).getByTestId("request-author"),
  ).toHaveText("出した人：AI セッション（セッション C（DB 担当））から");
});
