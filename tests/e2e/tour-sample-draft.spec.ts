import { expect, test, type Page } from "@playwright/test";
import { FIRST_STEP, ROLE, TOUR_KEY, enterDemo, keepPlainWords, switchTo, type Scene } from "./helpers/demo";

// 12/3：案内の 3 歩目で AI が使えない（回数切れ・金額の上限・AI の失敗）ときも、見本の下書きで最後まで進める。
// 見本であることは、反映のお願いの画面の一言・吹き出し・項目の本文で正直に出す。案内の外の振る舞いは変えない。
// 先に：ローカルの Supabase（Docker）で db reset → npm run seed。実際の AI は呼ばない（偽の失敗）。

const REASONS = {
  count: {
    status: 429,
    error: "デモでは、AI の下書きは 1 日 5 回までです。今日の分を使い切りました。AI 以外の機能（話し合い・決まったことに反映する、など）はそのまま使えます。",
    note: "AI の回数を使い切ったため、見本の下書きを表示しています。",
  },
  cost: {
    status: 429,
    error: "今日の AI の上限（10 ドル相当）に達しました。明日もう一度試してください。",
    note: "AI の今日の上限に達したため、見本の下書きを表示しています。",
  },
  failed: {
    status: 500,
    error: "AI の呼び出しに失敗しました（偽の失敗の文です）。",
    note: "AI が一時的に使えなかったため、見本の下書きを表示しています。",
  },
} as const;
type Reason = keyof typeof REASONS;

/** 場面ごとの見本の項目の題名（components/tour/sampleDraft.ts と同じ） */
const SAMPLE_TITLE: Record<Scene, RegExp> = {
  sales: /A 社への提案書は、導入事例を先に見せる 3 部構成にする|提案書の下書きを作る（営業）/,
  pta: /バザーは .+に体育館で開く|出店の募集のお知らせを配る（役員）/,
  dev: /データのバックアップは、毎日 1 回、自動で取る|バックアップから戻す手順を書く/,
};

const PROJECT = /\/projects\/[0-9a-f-]+$/;

function bubble(page: Page, n: number, total: number) {
  return page.getByRole("dialog").filter({ hasText: `使い方 ${n} / ${total}` }).first();
}

/** AI の下書きの API（会話・議事録の両方）を失敗にすげ替える。呼ばれた回数を返す */
async function failAi(page: Page, reason: Reason) {
  const { status, error } = REASONS[reason];
  let calls = 0;
  for (const url of ["**/api/ai/merge-draft", "**/api/ai/meeting-candidates"]) {
    await page.route(url, async (route) => {
      calls += 1;
      await route.fulfill({ status, contentType: "application/json", body: JSON.stringify({ error }) });
    });
  }
  return () => calls;
}

/** 1・2 歩目を進めて、3 歩目の吹き出しを出す */
async function toDraftStep(page: Page, total: number) {
  await page.locator('[data-tour="new-branch-top"]:visible').click();
  await expect(page.getByRole("dialog", { name: FIRST_STEP })).toContainText("見本の題名を入れておきました");
  // 切り抜きが題名の欄へ移りきる前の押下は案内が受け付けないので、進むまで押し直す（tour-scenes.spec.ts と同じ）
  await expect(async () => {
    await page
      .locator('[data-tour="branch-form"]:visible')
      .getByRole("button", { name: /^(話し合いを始める|ブランチを切る)$/ })
      .click({ timeout: 3_000 });
    await page.waitForURL(/\/branches\/[0-9a-f-]+$/, { timeout: 5_000 });
  }).toPass({ timeout: 40_000 });
  await expect(page.getByTestId("message-input")).not.toHaveValue("");
  await page.locator('[data-tour="composer"]:visible').getByRole("button", { name: "送信" }).click();
  await expect(bubble(page, 3, total)).toBeVisible({ timeout: 20_000 });
}

for (const width of [375, 1280] as const) {
  for (const scene of ["sales", "pta", "dev"] as const) {
    for (const reason of ["count", "cost", "failed"] as const) {
      test(`幅 ${width}・${scene}：3 歩目で AI が使えない（${reason}）と、見本の下書きで最後まで進む`, async ({ page }) => {
        const total = scene === "dev" ? 5 : 7;
        await page.setViewportSize(width === 375 ? { width, height: 740 } : { width, height: 720 });
        await keepPlainWords(page);
        const calls = await failAi(page, reason);
        await enterDemo(page, scene);
        await toDraftStep(page, total);

        // 3 歩目：押すと AI は失敗するが、見本の下書きが入って下書きの画面へ進む
        await page.locator('[data-tour="draft-button"]:visible').click();
        await page.waitForURL(/\/merge$/, { timeout: 30_000 });
        expect(calls()).toBe(1);
        await expect(page.getByTestId("sample-draft-note")).toHaveText(REASONS[reason].note);
        await expect(page.getByTestId("ai-label")).toHaveCount(0);
        await expect(page.getByText(SAMPLE_TITLE[scene]).first()).toBeVisible();

        // 4 歩目の吹き出しは「AI が作った」と言わず、見本だと言う
        const step4 = bubble(page, 4, total);
        await expect(step4).toBeVisible({ timeout: 20_000 });
        await expect(step4).toContainText("見本");
        await expect(step4).not.toContainText("AI が作った");

        if (scene === "dev") {
          page.once("dialog", (d) => void d.accept());
          await page.locator('[data-tour="merge-request"]:visible').click();
        } else {
          await page.locator('[data-tour="open-request"]:visible').click();
          await expect(page.getByTestId("merge-request-status")).toHaveText("確かめ待ち");
          await expect(bubble(page, 5, total)).toBeVisible();
          await switchTo(page, ROLE[scene].owner);
          await expect(bubble(page, 6, total)).toBeVisible({ timeout: 20_000 });
          page.once("dialog", (d) => void d.accept());
          await page.locator('[data-tour="merge-request"]:visible').click();
        }

        // 最後の歩み：見本の項目が一覧に載っている
        await page.waitForURL(PROJECT, { timeout: 30_000 });
        const last = bubble(page, total, total);
        await expect(last).toBeVisible({ timeout: 20_000 });
        await expect(page.locator('[data-tour="just-placed"]:visible').first()).toContainText(SAMPLE_TITLE[scene]);
        if (scene !== "dev") {
          await last.getByRole("button", { name: `${ROLE[scene].member}に戻る` }).click();
          await expect(page.getByRole("button", { name: "アカウントのメニュー" })).toContainText(
            `${ROLE[scene].member}（あなた）`,
            { timeout: 20_000 },
          );
        }
        await bubble(page, total, total).getByRole("button", { name: "閉じる" }).click();
        await expect(page.getByTestId("tour-bubble")).toHaveCount(0);
        expect(await page.evaluate((key) => localStorage.getItem(key), TOUR_KEY)).toContain("done");
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      });
    }
  }

  test(`幅 ${width}：案内の外（3 歩目で飛ばしたあと）では、今までどおり知らせるだけで見本は入れない`, async ({ page }) => {
    await page.setViewportSize(width === 375 ? { width, height: 740 } : { width, height: 720 });
    await keepPlainWords(page);
    const calls = await failAi(page, "count");
    await enterDemo(page, "sales");
    await toDraftStep(page, 7);
    await bubble(page, 3, 7).getByRole("button", { name: "飛ばす" }).click();
    await expect(page.getByTestId("tour-bubble")).toHaveCount(0);
    await page.locator('[data-tour="draft-button"]:visible').click();
    const alert = page.locator('[data-tour="draft-notice"]:visible');
    await expect(alert).toHaveText(REASONS.count.error);
    expect(calls()).toBe(1);
    // 下書きの画面へは移らず、見本も入らない
    await page.waitForTimeout(1_000);
    expect(page.url()).toMatch(/\/branches\/[0-9a-f-]+$/);
    await expect(page.locator('[data-testid="draft-note"]')).not.toContainText("下書きを開く");
  });
}
