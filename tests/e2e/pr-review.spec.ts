import { expect, test, type Browser, type Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/types/database";
import { SEED_PROJECT_NAME, SEED_USERS, seedPassword } from "../../scripts/seed-constants";

// 反映のお願いの一覧・項目ごとのコメント・ぶつかりの知らせ（第7周 PB）の E2E。
// 先に：ローカルの Supabase（Docker）→ supabase db reset → npm run seed。実際の AI は呼ばない。
// 準備のデータ（話し合い・反映のお願い）は、alice（管理する人）と bob（メンバー）の名前で、画面を通さずに作る。

const TOUR_KEY = "branchchat:tour";
const stamp = Date.now().toString(36);
const T = {
  item: `PB の対象の項目 ${stamp}`,
  a: `PB 料金の相談 A ${stamp}`,
  b: `PB 料金の相談 B ${stamp}`,
  merged: `PB 反映ずみ ${stamp}`,
  rejected: `PB 見送り ${stamp}`,
  comment: `この題名で大丈夫ですか ${stamp}`,
};
const ids = { project: "", a: "", b: "" };

type Client = SupabaseClient<Database>;

async function signIn(email: string): Promise<Client> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error(".env.local に接続先がありません");
  const client = createClient<Database>(url, key, { auth: { persistSession: false } });
  const { error } = await client.auth.signInWithPassword({ email, password: seedPassword() });
  if (error) throw error;
  return client;
}

function must<T>(res: { data: T; error: unknown }, what: string): NonNullable<T> {
  if (res.error || res.data == null) throw new Error(`${what}：${JSON.stringify(res.error)}`);
  return res.data as NonNullable<T>;
}

/** 話し合いと、反映のお願い（下書き）を作る */
async function branchWithRequest(client: Client, title: string) {
  const branch = must(
    await client.from("branches").insert({ project_id: ids.project, title }).select("id").single(),
    `話し合い「${title}」`,
  );
  const request = must(
    await client.from("merge_requests").insert({ branch_id: branch.id }).select("id").single(),
    `反映のお願い「${title}」`,
  );
  return { branchId: branch.id, requestId: request.id };
}

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  const alice = await signIn(SEED_USERS[0].email);
  const bob = await signIn(SEED_USERS[1].email);
  const project = must(
    await alice.from("projects").select("id").eq("name", SEED_PROJECT_NAME).order("created_at", { ascending: false }).limit(1).single(),
    "シードのプロジェクト",
  );
  ids.project = project.id;
  const item = must(
    await alice.from("main_items").insert({ project_id: ids.project, kind: "task", title: T.item, due_date: "2026-12-07" }).select("id").single(),
    "対象の項目",
  );

  // bob：A は項目を「変える」（題名と期限。確かめ待ちにする）、B は同じ項目を「終える」（下書きのまま）
  const a = await branchWithRequest(bob, T.a);
  must(
    await bob.from("merge_request_items").insert({ merge_request_id: a.requestId, op: "update", target_main_item_id: item.id, title: `${T.item}（直した）`, due_date: "2026-12-05" }).select("id"),
    "A の項目",
  );
  must(await bob.rpc("open_merge_request", { p_merge_request_id: a.requestId }), "A を確かめ待ちにする");
  const b = await branchWithRequest(bob, T.b);
  must(
    await bob.from("merge_request_items").insert({ merge_request_id: b.requestId, op: "close", target_main_item_id: item.id }).select("id"),
    "B の項目",
  );
  ids.a = a.branchId;
  ids.b = b.branchId;

  // alice：反映ずみ 1 件と、見送り 1 件
  const merged = await branchWithRequest(alice, T.merged);
  must(
    await alice.from("merge_request_items").insert({ merge_request_id: merged.requestId, op: "add", kind: "decision", title: `PB 決めたこと ${stamp}` }).select("id"),
    "反映ずみの項目",
  );
  must(await alice.rpc("open_merge_request", { p_merge_request_id: merged.requestId }), "確かめ待ちにする");
  must(await alice.rpc("merge_merge_request", { p_merge_request_id: merged.requestId }), "反映する");
  const rejected = await branchWithRequest(alice, T.rejected);
  must(await alice.rpc("reject_merge_request", { p_merge_request_id: rejected.requestId }), "見送る");
});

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

const mergeUrl = (branchId: string) => `/projects/${ids.project}/branches/${branchId}/merge`;

test("一覧：プロジェクトの画面から 1 回で開け、進めているもの・反映ずみ・見送りに分かれ、ぶつかりの印が付く", async ({ browser }) => {
  const page = await login(browser, SEED_USERS[0].email);
  await page.goto(`/projects/${ids.project}`);
  await page.getByTestId("requests-link").click();
  await page.waitForURL(/\/requests$/);
  await expect(page.getByRole("heading", { level: 1, name: "反映のお願いの一覧" })).toBeVisible();

  const active = page.getByTestId("requests-active");
  const merged = page.getByTestId("requests-merged");
  const rejected = page.getByTestId("requests-rejected");
  await expect(active.getByRole("heading", { name: /進めているもの（下書き・確かめ待ち）/ })).toBeVisible();
  const rowA = active.getByTestId("request-row").filter({ hasText: T.a });
  const rowB = active.getByTestId("request-row").filter({ hasText: T.b });
  await expect(rowA).toContainText("確かめ待ち");
  await expect(rowA).toContainText("出した人：Bob");
  await expect(rowA).toContainText("項目 1 件");
  await expect(rowA.getByTestId("conflict-mark")).toHaveText(/ぶつかりあり/);
  await expect(rowB).toContainText("下書き");
  await expect(rowB.getByTestId("conflict-mark")).toBeVisible();
  await expect(merged.getByTestId("request-row").filter({ hasText: T.merged })).toContainText("反映ずみ");
  await expect(rejected.getByTestId("request-row").filter({ hasText: T.rejected })).toContainText("見送り");
  // 違う所には出ない
  await expect(merged.getByText(T.a)).toHaveCount(0);
  await expect(active.getByText(T.merged)).toHaveCount(0);
  await expect(active.getByText(T.rejected)).toHaveCount(0);

  // 題名から、その反映のお願いを開ける
  await rowA.getByRole("link", { name: T.a }).click();
  await page.waitForURL(/\/merge$/);
  await expect(page.getByRole("heading", { level: 1, name: "反映のお願い" })).toBeVisible();
});

test("コメント：項目にコメントを付けると、自分にも別のメンバーにも見える", async ({ browser }) => {
  const bob = await login(browser, SEED_USERS[1].email);
  await bob.goto(mergeUrl(ids.a));
  await bob.getByRole("button", { name: /コメントを書く/ }).click();
  await bob.getByLabel("この項目へのコメント").fill(T.comment);
  await bob.getByRole("button", { name: "コメントする" }).click();
  const mine = bob.getByTestId("review-comment").filter({ hasText: T.comment });
  await expect(mine).toBeVisible();
  await expect(mine).toContainText("Bob");

  const alice = await login(browser, SEED_USERS[0].email);
  await alice.goto(mergeUrl(ids.a));
  const seen = alice.getByTestId("review-comment").filter({ hasText: T.comment });
  await expect(seen).toBeVisible();
  await expect(seen).toContainText("Bob");
  // 話し合いの発言には入らない
  await alice.goto(`/projects/${ids.project}/branches/${ids.a}`);
  await expect(alice.getByTestId("message-input")).toBeVisible();
  await expect(alice.getByText(T.comment)).toHaveCount(0);
});

test("エンジニアモード：一覧と知らせの言葉が対応表どおり（PR・オープン・マージ済み・クローズ・コンフリクト）", async ({ browser }) => {
  const page = await login(browser, SEED_USERS[0].email);
  await page.goto(`/projects/${ids.project}/requests`);
  await expect(page.getByRole("heading", { level: 1, name: "反映のお願いの一覧" })).toBeVisible();
  await page.getByRole("button", { name: "アカウントのメニュー" }).click();
  await page.getByRole("menuitemcheckbox", { name: /エンジニアモード/ }).click();

  await expect(page.getByRole("heading", { level: 1, name: "PR の一覧" })).toBeVisible();
  await expect(page.getByTestId("requests-active").getByRole("heading", { name: /オープン（ドラフト・レビュー待ち）/ })).toBeVisible();
  await expect(page.getByTestId("requests-merged").getByRole("heading", { name: /マージ済み/ })).toBeVisible();
  await expect(page.getByTestId("requests-rejected").getByRole("heading", { name: /クローズ/ })).toBeVisible();
  const rowA = page.getByTestId("requests-active").getByTestId("request-row").filter({ hasText: T.a });
  await expect(rowA).toContainText("レビュー待ち");
  await expect(rowA.getByTestId("conflict-mark")).toHaveText(/コンフリクトあり/);
  await expect(page.getByText("反映のお願い", { exact: false })).toHaveCount(0);

  // 反映のお願いの画面の知らせ
  await page.goto(mergeUrl(ids.a));
  await expect(page.getByRole("heading", { level: 1, name: "PR" })).toBeVisible();
  await expect(page.getByTestId("conflict-list").getByRole("heading", { name: "コンフリクトがあります" })).toBeVisible();
  await expect(page.getByText("ぶつかり")).toHaveCount(0);
  // 「変える」の行の前と後は、変わった記録の画面と同じ「-」「+」の 2 行（第8周 H3）
  const diff = page.getByTestId("merge-item-diff");
  await expect(diff).toContainText("- 期限：2026/12/07");
  await expect(diff).toContainText("+ 期限：2026/12/05");
});

test("ぶつかり：同じ項目を変える 2 つの反映のお願いで、画面と反映する前に知らせ、反映したあとは残った側に「先に反映された変更」", async ({ browser }) => {
  const page = await login(browser, SEED_USERS[0].email);
  await page.goto(mergeUrl(ids.a));
  const notice = page.getByTestId("conflict-list");
  await expect(notice.getByRole("heading", { name: "ぶつかりがあります" })).toBeVisible();
  await expect(notice).toContainText(T.item);
  const other = notice.locator("li li").filter({ hasText: T.b });
  await expect(other).toContainText("終える");
  await expect(other).toContainText("下書き");
  await expect(notice.locator("li li").filter({ hasText: "この反映のお願い" })).toContainText("変える");

  // 「変える」の行：今の値と比べて、変わる欄だけ「前 → 後」で出る（第8周 H3）
  const diff = page.getByTestId("merge-item-diff");
  await expect(diff).toContainText("期限：2026/12/07 → 2026/12/05");
  await expect(diff).toContainText(`タイトル：${T.item} → ${T.item}（直した）`);
  // 変えない欄（担当者など）は出ない
  await expect(diff).not.toContainText("担当者");

  // 反映する → 確認の窓の前に知らせる（窓はまだ出ない）
  let dialogs = 0;
  page.on("dialog", (d) => {
    dialogs += 1;
    void d.accept();
  });
  await page.getByRole("button", { name: "反映する", exact: true }).click();
  const warning = page.getByTestId("merge-warning");
  await expect(warning).toBeVisible();
  await expect(warning).toContainText(`ぶつかり：${T.item}`);
  await expect(warning).toContainText("この反映のお願いで変える欄だけが変わり、ほかの欄は今のまま残ります。");
  await expect(warning).not.toContainText("上書き");
  expect(dialogs).toBe(0);
  // やめると何も起きない
  await warning.getByRole("button", { name: "やめる" }).click();
  await expect(warning).toHaveCount(0);
  // もう一度押して、それでも反映する → いつもの確認の窓 → 反映される（止めない）
  await page.getByRole("button", { name: "反映する", exact: true }).click();
  await page.getByTestId("merge-warning").getByRole("button", { name: "それでも反映する" }).click();
  await page.waitForURL(/\/projects\/[0-9a-f-]+$/, { timeout: 30_000 });
  expect(dialogs).toBe(1);
  // 変えただけの項目の札は「いま載った」ではなく「いま変わった」（第9周 K2）
  const changedRow = page.locator('section[aria-labelledby="main-heading"]:visible li').filter({ hasText: T.item });
  await expect(changedRow).toContainText("いま変わった");
  await expect(changedRow).not.toContainText("いま載った");

  // 残った B：ぶつかりは消え、先に反映された変更が出る
  await page.goto(mergeUrl(ids.b));
  const changed = page.getByTestId("changed-since");
  await expect(changed.getByRole("heading", { name: "決まったことが先に変わっています" })).toBeVisible();
  await expect(changed).toContainText(T.a);
  await expect(changed).toContainText("変えられました");
  // 何が先に変わったかが、囲みの中に「前 → 後」で出る（第8周 H3）
  await expect(changed.getByTestId("changed-since-diff")).toContainText("期限：2026/12/07 → 2026/12/05");
  await expect(page.getByTestId("conflict-list")).toHaveCount(0);

  // 一覧でも A は反映ずみに移り、B の印は消える
  await page.goto(`/projects/${ids.project}/requests`);
  await expect(page.getByTestId("requests-merged").getByTestId("request-row").filter({ hasText: T.a })).toBeVisible();
  const rowB = page.getByTestId("requests-active").getByTestId("request-row").filter({ hasText: T.b });
  await expect(rowB).toBeVisible();
  await expect(rowB.getByTestId("conflict-mark")).toHaveCount(0);
});
