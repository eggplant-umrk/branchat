import { expect, test, type Browser, type Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/types/database";
import { SEED_PROJECT_NAME, SEED_USERS, seedPassword } from "../../scripts/seed-constants";
import { box, enterDemoSkipped, keepPlainWords, overlaps, switchTo, TOUR_KEY } from "./helpers/demo";

// 第9周 I3：話し合いの一覧の「新しい発言 n 件」（migration 20261129000034_branch_reads）。
// 先に：ローカルの Supabase（Docker）で匿名ログインを有効にして起動 → supabase db reset → npm run seed。AI は呼ばない。

const W = 375;
// 0036：見本の日付は入った日から数えるので、日付を決めつけない形で探す
const MINUTES = /\d{1,2}\/\d{1,2} 社内打ち合わせの議事録/;
const MINUTES_EXACT = /^\d{1,2}\/\d{1,2} 社内打ち合わせの議事録$/;
const stamp = Date.now().toString(36);
const TITLE = `未読の印の相談 ${stamp}`;

type Client = SupabaseClient<Database>;

/** スマホの幅だけの、上のほうの「新しい発言 n 件 →」の 1 行（見えているものだけ） */
const jumpOf = (page: Page) => page.locator('[data-testid="unread-jump"]:visible');
/** 見えている話し合いの一覧（Next.js 16 は前に開いた画面を隠して残すので、見えているものだけを見る） */
const panelOf = (page: Page) => page.locator('section[aria-labelledby="branches-heading"]:visible');
const rowOf = (page: Page, title: string | RegExp) => panelOf(page).locator("li").filter({ hasText: title });
const badgeOf = (page: Page, title: string | RegExp) => rowOf(page, title).getByTestId("unread-badge");

async function signIn(email: string): Promise<Client> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error(".env.local に接続先がありません");
  const client = createClient<Database>(url, key, { auth: { persistSession: false } });
  const { error } = await client.auth.signInWithPassword({ email, password: seedPassword() });
  if (error) throw error;
  return client;
}

async function login(browser: Browser, email: string): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  // 使い方の案内は飛ばしたことにする
  await page.addInitScript((key) => localStorage.setItem(key, JSON.stringify({ status: "skipped" })), TOUR_KEY);
  await page.goto("/login");
  await page.getByLabel("メールアドレス").fill(email);
  await page.getByLabel("パスワード", { exact: true }).fill(seedPassword());
  await page.locator("form").getByRole("button", { name: "ログイン", exact: true }).click();
  await page.waitForURL("**/projects");
  return page;
}

async function post(client: Client, branchId: string, body: string) {
  const { error } = await client.from("messages").insert({ branch_id: branchId, body });
  if (error) throw error;
}

/** 読んだ印が DB に付くのを待ちながら、fn をする */
async function withRead(page: Page, fn: () => Promise<unknown>) {
  const read = page.waitForResponse((res) => res.url().includes("/rpc/mark_branch_read"));
  await fn();
  expect((await read).ok()).toBe(true);
}

async function openBranch(page: Page, title: string | RegExp) {
  await withRead(page, () => rowOf(page, title).getByRole("link").click());
  await page.waitForURL(/\/branches\/[0-9a-f-]+$/);
}

test("ふつうのアカウント 2 つ：相手の発言で 1 件、開くと消える、開いている間に届いた分も消える、自分の発言では増えない", async ({ browser }) => {
  const alice = await signIn(SEED_USERS[0].email);
  const bob = await signIn(SEED_USERS[1].email);
  const { data: project, error: projectError } = await alice
    .from("projects").select("id").eq("name", SEED_PROJECT_NAME).order("created_at", { ascending: false }).limit(1).single();
  if (projectError) throw projectError;
  const { data: branch, error: branchError } = await alice
    .from("branches").insert({ project_id: project.id, title: TITLE }).select("id").single();
  if (branchError) throw branchError;
  const projectUrl = `/projects/${project.id}`;

  const page = await login(browser, SEED_USERS[0].email);
  await page.goto(projectUrl);
  await expect(rowOf(page, TITLE)).toBeVisible();
  // 自分の発言では増えない
  await post(alice, branch.id, "alice の発言 1");
  await page.reload();
  await expect(rowOf(page, TITLE)).toContainText("最後の発言");
  await expect(badgeOf(page, TITLE)).toHaveCount(0);
  const before = await box(rowOf(page, TITLE));

  // bob が発言すると 1 件
  await post(bob, branch.id, "bob の発言 1");
  await page.reload();
  // 画面に見える文字も「新しい発言 1 件」
  await expect(badgeOf(page, TITLE).locator('[aria-hidden="true"]')).toHaveText("新しい発言 1 件");
  await expect(badgeOf(page, TITLE)).toHaveAttribute("title", "新しい発言 1 件");
  // 行の高さは増えない（一覧の 1 つ目の「最後の発言」の行は前からある）
  expect((await box(rowOf(page, TITLE))).height).toBeLessThanOrEqual(before.height);
  // bob の一覧には、自分の発言は数えず、alice の発言 1 の分だけ出る
  const bobPage = await login(browser, SEED_USERS[1].email);
  await bobPage.goto(projectUrl);
  await expect(rowOf(bobPage, TITLE)).toContainText("最後の発言");
  await expect(badgeOf(bobPage, TITLE)).toContainText("新しい発言 1 件");

  // エンジニアモード：見出しは変わり、印は発言のまま（コミットと呼ばない）
  await page.getByRole("button", { name: "アカウントのメニュー" }).click();
  await page.getByRole("menuitemcheckbox", { name: /エンジニアモード/ }).click();
  await expect(page.getByRole("heading", { level: 2, name: "ブランチ", exact: true })).toBeVisible();
  await expect(badgeOf(page, TITLE)).toContainText("新しい発言 1 件");
  await expect(badgeOf(page, TITLE)).not.toContainText("コミット");
  await page.getByRole("button", { name: "アカウントのメニュー" }).click();
  await page.getByRole("menuitemcheckbox", { name: /エンジニアモード/ }).click();
  await expect(page.getByRole("heading", { level: 2, name: "話し合い", exact: true })).toBeVisible();

  // 開いて戻ると消える
  await openBranch(page, TITLE);
  await page.goBack();
  await expect(rowOf(page, TITLE)).toBeVisible();
  await expect(badgeOf(page, TITLE)).toHaveCount(0);

  // 開いている間に届いた発言も読んだことになる（Realtime の購読が張られるまで少し待つ）
  await openBranch(page, TITLE);
  await expect(page.locator('[data-testid="message-item"]:visible', { hasText: "bob の発言 1" })).toHaveCount(1);
  await page.waitForTimeout(1500);
  await withRead(page, () => post(bob, branch.id, "bob の発言 2"));
  await expect(page.locator('[data-testid="message-item"]:visible', { hasText: "bob の発言 2" })).toHaveCount(1);
  await page.goBack();
  await expect(rowOf(page, TITLE)).toBeVisible();
  await page.reload();
  await expect(rowOf(page, TITLE)).toBeVisible();
  await expect(badgeOf(page, TITLE)).toHaveCount(0);

  // そのあとの発言は、また数える
  await post(bob, branch.id, "bob の発言 3");
  await post(bob, branch.id, "bob の発言 4");
  await page.reload();
  await expect(badgeOf(page, TITLE)).toContainText("新しい発言 2 件");
});

test("営業のデモ：見本の発言は新しくない。営業が発言すると PM の一覧に 1 件、開くと消える。営業には出ない", async ({ page }) => {
  await keepPlainWords(page);
  const projectUrl = await enterDemoSkipped(page, "sales");
  const badges = panelOf(page).getByTestId("unread-badge");
  await expect(rowOf(page, MINUTES)).toBeVisible();
  await expect(badges).toHaveCount(0);
  await switchTo(page, "PM");
  await expect(rowOf(page, MINUTES)).toBeVisible();
  await expect(badges).toHaveCount(0);

  await switchTo(page, "営業");
  await openBranch(page, MINUTES);
  const message = "見積書は明日の朝に送ります";
  await page.getByTestId("message-input").fill(message);
  await page.locator('[data-tour="composer"]:visible').getByRole("button", { name: "送信" }).click();
  await expect(page.locator('[data-testid="message-item"]:visible', { hasText: message })).toHaveCount(1);
  await expect(page.locator('[data-testid="message-item"][data-pending="true"]')).toHaveCount(0);
  await page.goBack();
  await page.waitForURL(projectUrl);
  await expect(panelOf(page).getByTestId("last-message-line")).toHaveText(`営業：${message}`);
  await expect(badges).toHaveCount(0);

  await switchTo(page, "PM");
  await expect(badges).toHaveCount(1);
  await expect(badgeOf(page, MINUTES)).toContainText("新しい発言 1 件");
  await openBranch(page, MINUTES);
  await page.goBack();
  await page.waitForURL(projectUrl);
  await expect(rowOf(page, MINUTES)).toBeVisible();
  await expect(badges).toHaveCount(0);
});

test("上のほうの「新しい発言 n 件 →」：幅 375 で相手の発言があると出て、押すと話し合いの一覧が見える。0 件のとき・幅 1280 では出ない", async ({ page }) => {
  await page.setViewportSize({ width: W, height: 740 });
  await keepPlainWords(page);
  const projectUrl = await enterDemoSkipped(page, "sales");
  await expect(rowOf(page, MINUTES)).toBeVisible();
  // 0 件のときは出ない（自分の発言でも出ない）
  await expect(jumpOf(page)).toHaveCount(0);
  await openBranch(page, MINUTES);
  await page.getByTestId("message-input").fill("確認しました");
  await page.locator('[data-tour="composer"]:visible').getByRole("button", { name: "送信" }).click();
  await expect(page.locator('[data-testid="message-item"]:visible', { hasText: "確認しました" })).toHaveCount(1);
  await expect(page.locator('[data-testid="message-item"][data-pending="true"]')).toHaveCount(0);
  await page.goBack();
  await page.waitForURL(projectUrl);
  await expect(panelOf(page).getByTestId("last-message-line")).toHaveText("営業：確認しました");
  await expect(jumpOf(page)).toHaveCount(0);

  // 相手（PM）には出る。押す所は 40px 以上、横にはみ出さず、上の帯とも「あなたの番」の箱とも重ならない
  await switchTo(page, "PM");
  await expect(badgeOf(page, MINUTES)).toBeVisible();
  const jump = jumpOf(page);
  await expect(jump).toHaveCount(1);
  await expect(jump.locator('[aria-hidden="true"]')).toHaveText(["新しい発言 1 件", "→"]);
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(jump).toBeInViewport();
  const j = await box(jump);
  expect(j.height).toBeGreaterThanOrEqual(40);
  expect(j.height).toBeLessThanOrEqual(48);
  expect(j.x).toBeGreaterThanOrEqual(0);
  expect(j.x + j.width).toBeLessThanOrEqual(W);
  expect(overlaps(j, await box(page.locator('[data-testid="app-header"]:visible')))).toBe(false);
  const waiting = await box(page.getByRole("heading", { level: 2, name: "あなたの番" }));
  expect(j.y + j.height).toBeLessThanOrEqual(waiting.y);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(W);

  // 押すと、同じ画面の話し合いの一覧が見える（URL も履歴も変わらない）
  const heading = panelOf(page).getByRole("heading", { level: 2, name: "話し合い", exact: true });
  await expect(heading).not.toBeInViewport();
  const historyBefore = await page.evaluate(() => history.length);
  await jump.click();
  await expect(heading).toBeInViewport();
  await expect(heading).toBeFocused();
  await expect(badgeOf(page, MINUTES)).toBeInViewport();
  expect(page.url()).toBe(projectUrl);
  expect(await page.evaluate(() => history.length)).toBe(historyBefore);

  // エンジニアモードでも「新しい発言」のまま
  await page.getByRole("button", { name: "アカウントのメニュー" }).click();
  await page.getByRole("menuitemcheckbox", { name: /エンジニアモード/ }).click();
  await expect(panelOf(page).getByRole("heading", { level: 2, name: "ブランチ", exact: true })).toBeVisible();
  await expect(jump).toContainText("新しい発言 1 件");

  // 広い画面では出ない（一覧の印は出たまま）
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(badgeOf(page, MINUTES)).toBeVisible();
  await expect(jumpOf(page)).toHaveCount(0);

  // 開いて戻ると 0 件になり、幅 375 でも出ない
  await page.setViewportSize({ width: W, height: 740 });
  await openBranch(page, MINUTES);
  await page.goBack();
  await page.waitForURL(projectUrl);
  await expect(rowOf(page, MINUTES)).toBeVisible();
  await expect(badgeOf(page, MINUTES)).toHaveCount(0);
  await expect(jumpOf(page)).toHaveCount(0);
});

test("幅 375：印があっても、横にはみ出さず、題名・最後の発言の行と重ならず、行の高さも増えない", async ({ page }) => {
  await page.setViewportSize({ width: W, height: 740 });
  await keepPlainWords(page);
  const projectUrl = await enterDemoSkipped(page, "sales");
  await openBranch(page, MINUTES);
  await page.getByTestId("message-input").fill("了解です");
  await page.locator('[data-tour="composer"]:visible').getByRole("button", { name: "送信" }).click();
  await expect(page.locator('[data-testid="message-item"]:visible', { hasText: "了解です" })).toHaveCount(1);
  await expect(page.locator('[data-testid="message-item"][data-pending="true"]')).toHaveCount(0);
  await page.goBack();
  await page.waitForURL(projectUrl);
  await expect(panelOf(page).getByTestId("last-message-line")).toHaveText("営業：了解です");
  const before = await box(rowOf(page, MINUTES));

  await switchTo(page, "PM");
  const badge = badgeOf(page, MINUTES);
  await expect(badge.locator('[aria-hidden="true"]')).toHaveText("新しい発言 1 件");
  // 題名は 1 行で切れる
  expect((await box(rowOf(page, MINUTES).getByText(MINUTES_EXACT))).height).toBeLessThanOrEqual(20);
  expect((await box(rowOf(page, MINUTES))).height).toBeLessThanOrEqual(before.height);
  const b = await box(badge);
  expect(b.x).toBeGreaterThanOrEqual(0);
  expect(b.x + b.width).toBeLessThanOrEqual(W);
  expect(overlaps(b, await box(panelOf(page).getByTestId("last-message-line")))).toBe(false);
  expect(overlaps(b, await box(rowOf(page, MINUTES).getByText(MINUTES_EXACT)))).toBe(false);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(W);
});
