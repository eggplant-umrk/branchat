import { expect, test, type Page } from "@playwright/test";
import { TOUR_KEY, ROLE, box, fakeAi, overlaps, switchTo, type Scene } from "../e2e/helpers/demo";

// 公開版で、営業・PTA・開発者の 3 場面の案内を最後まで通す（12/5、固める前の確かめ）。
// 実際の AI は呼ばない（ブラウザの中で偽の応答・偽の失敗に差し替える）。デモに入るので、公開版にデモのデータが増える（ふつうの利用と同じ）。
// 各歩みで：指す所が見える・吹き出しに隠れない・横にはみ出さない。歩みごとの画面の写しを SHOT_DIR に置く。

const SHOT_DIR = process.env.PROD_TOUR_SHOTS ?? "test-results/prod-tour-shots";
const TITLES = ["もちつき大会の係を決める", "会費の案内を配る"];
const TITLE_RE = /もちつき大会の係を決める|会費の案内を配る/;
const SAMPLE_RE =
  /A 社への提案書は、導入事例を先に見せる 3 部構成にする|提案書の下書きを作る（営業）|バザーは .+に体育館で開く|出店の募集のお知らせを配る（役員）|データのバックアップは、毎日 1 回、自動で取る|バックアップから戻す手順を書く/;
const PROJECT = /\/projects\/[0-9a-f-]+$/;

function bubble(page: Page, n: number, total: number) {
  return page.getByRole("dialog").filter({ hasText: `使い方 ${n} / ${total}` }).first();
}

const problems: string[] = [];

async function check(page: Page, tag: string, selector: string, n: number, total: number) {
  const target = page.locator(`${selector}:visible`).first();
  await expect(target).toBeVisible({ timeout: 20_000 });
  const b = bubble(page, n, total);
  await expect(b).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(600);
  await target.scrollIntoViewIfNeeded().catch(() => {});
  const bb = await box(b);
  const tb = await box(target);
  const vw = page.viewportSize()!.width;
  const sw = await page.evaluate(() => document.documentElement.scrollWidth);
  if (overlaps(bb, tb)) problems.push(`${tag} ${n} 歩目：吹き出しが指す所に重なる`);
  if (sw > vw) problems.push(`${tag} ${n} 歩目：横にはみ出す（${sw} > ${vw}）`);
  if (bb.x < 0 || bb.x + bb.width > vw + 1) problems.push(`${tag} ${n} 歩目：吹き出しが画面の横からはみ出す`);
  await page.screenshot({ path: `${SHOT_DIR}/${tag}-${n}.png` });
  expect(overlaps(bb, tb), `${n} 歩目の吹き出しが指す所に重なる`).toBe(false);
  expect(sw, `${n} 歩目で横にはみ出す`).toBeLessThanOrEqual(vw);
  return target;
}

/** 入力欄の文字が 16px 未満だと、iPhone では入力のときに画面が拡大される */
async function smallInputs(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll("input:not([type=hidden]):not([type=checkbox]):not([type=radio]), textarea, select")]
      .filter((el) => (el as HTMLElement).offsetParent !== null)
      .filter((el) => parseFloat(getComputedStyle(el).fontSize) < 16)
      .map((el) => `${el.tagName.toLowerCase()}[${el.getAttribute("aria-label") ?? el.getAttribute("name") ?? ""}] ${getComputedStyle(el).fontSize}`),
  );
}

for (const scene of ["sales", "pta", "dev"] as Scene[]) {
  test(`${scene}：案内を最後まで`, async ({ page }, info) => {
    const big = info.project.name.includes("文字大");
    const mobile = (page.viewportSize()?.width ?? 1280) < 768;
    const sample = info.project.name.includes("見本");
    const tag = `${info.project.name}-${scene}`.replace(/[^\w一-龠ぁ-んァ-ヶー-]/g, "_");
    const total = scene === "dev" ? 5 : 7;
    if (big) {
      await page.addInitScript(() => {
        const s = document.createElement("style");
        s.textContent = "html{font-size:125% !important}";
        document.addEventListener("DOMContentLoaded", () => document.head.appendChild(s));
      });
    }
    if (sample) {
      for (const url of ["**/api/ai/merge-draft", "**/api/ai/meeting-candidates"]) {
        await page.route(url, (route) =>
          route.fulfill({
            status: 429,
            contentType: "application/json",
            body: JSON.stringify({ error: "デモでは、AI の下書きは 1 日 5 回までです。今日の分を使い切りました。" }),
          }),
        );
      }
    } else {
      await fakeAi(page, TITLES, "decision");
    }

    await page.goto(`/demo?scene=${scene}`);
    await page.waitForURL(PROJECT, { timeout: 90_000 });
    await (await check(page, tag, '[data-tour="new-branch-top"]', 1, total)).click();
    await expect(bubble(page, 1, total)).toContainText("見本の題名を入れておきました", { timeout: 20_000 });
    if (mobile) {
      const small = await smallInputs(page);
      if (small.length) problems.push(`${tag} 題名の欄などの文字が 16px 未満：${small.join(" / ")}`);
    }
    await page.screenshot({ path: `${SHOT_DIR}/${tag}-1b.png` });
    await expect(async () => {
      await page
        .locator('[data-tour="branch-form"]:visible')
        .getByRole("button", { name: /^(話し合いを始める|ブランチを切る)$/ })
        .click({ timeout: 3_000 });
      await page.waitForURL(/\/branches\/[0-9a-f-]+$/, { timeout: 5_000 });
    }).toPass({ timeout: 60_000 });
    await (await check(page, tag, '[data-tour="composer"]', 2, total)).getByRole("button", { name: "送信" }).click();
    await (await check(page, tag, '[data-tour="draft-button"]', 3, total)).click();
    await page.waitForURL(/\/merge$/, { timeout: 40_000 });
    if (sample) await expect(page.getByTestId("sample-draft-note")).toBeVisible();

    if (scene === "dev") {
      page.once("dialog", (d) => void d.accept());
      await (await check(page, tag, '[data-tour="merge-request"]', 4, total)).click();
    } else {
      await (await check(page, tag, '[data-tour="open-request"]', 4, total)).click();
      await expect(page.getByTestId("merge-request-status")).toHaveText("確かめ待ち", { timeout: 20_000 });
      await check(page, tag, '[data-testid="perspective-switch"]', 5, total);
      await switchTo(page, ROLE[scene as "sales" | "pta"].owner);
      page.once("dialog", (d) => void d.accept());
      await (await check(page, tag, '[data-tour="merge-request"]', 6, total)).click();
    }
    await page.waitForURL(PROJECT, { timeout: 40_000 });
    const placed = await check(page, tag, '[data-tour="just-placed"]', total, total);
    await expect(placed).toContainText(sample ? SAMPLE_RE : TITLE_RE);
    if (scene !== "dev") {
      await bubble(page, total, total).getByRole("button", { name: `${ROLE[scene as "sales" | "pta"].member}に戻る` }).click();
      await expect(page.getByRole("button", { name: "アカウントのメニュー" })).toContainText(
        `${ROLE[scene as "sales" | "pta"].member}（あなた）`,
        { timeout: 30_000 },
      );
    }
    await bubble(page, total, total).getByRole("button", { name: "閉じる" }).click();
    await expect(page.getByTestId("tour-bubble")).toHaveCount(0);
    expect(await page.evaluate((key) => localStorage.getItem(key), TOUR_KEY)).toContain("done");
  });
}

test.afterAll(async ({}, info) => {
  if (problems.length) console.log(`【気になる所 ${info.project.name}】\n` + problems.join("\n"));
});
