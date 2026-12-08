import { expect, test, type Page } from "@playwright/test";
import { TOUR_KEY, box, enterDemoSkipped, keepPlainWords, overlaps, switchTo } from "./helpers/demo";

// 案内の最後の歩みに添える一言：エンジニアモードがあることを伝え、右上のメニューを軽く光らせる（第8周）。
// 歩数は増やさない。エンジニアモードの人には出さない。
// 先に：ローカルの Supabase（Docker）で db reset → npm run seed

/** 2 人の視点をそろえてから（PM で反映して営業に戻ったところ）、最後の歩みを開く */
async function openLastStepAsMember(page: Page) {
  const projectUrl = await enterDemoSkipped(page, "sales");
  await switchTo(page, "PM");
  await page.evaluate((key) => localStorage.setItem(key, JSON.stringify({ status: "active", step: 6, flow: "pair" })), TOUR_KEY);
  await switchTo(page, "営業");
  await page.goto(projectUrl);
  // 題はエンジニアモードで言い換わるので、吹き出しの目印で探す
  const last = page.getByTestId("tour-bubble");
  await expect(last).toBeVisible();
  return last;
}

for (const width of [1280, 375]) {
  test(`幅 ${width}：最後の歩みに一言が出て、メニューが光り、一言は吹き出しの中で項目や押す所に重ならない`, async ({ page }) => {
    await keepPlainWords(page);
    await page.setViewportSize({ width, height: width === 375 ? 740 : 800 });
    const last = await openLastStepAsMember(page);
    const note = last.getByTestId("tour-note");
    await expect(note).toBeVisible();
    await expect(note).toContainText(width === 375 ? "右上の人の印のメニュー" : "右上の名前のメニュー");
    await expect(note).toContainText("エンジニアモード");
    // 読み飛ばされない大きさ（14px）で、「エンジニアモード」の言葉だけ太字
    await expect(note).toHaveCSS("font-size", "14px");
    await expect(note.locator("strong")).toHaveText("エンジニアモード");
    const menu = page.getByRole("button", { name: "アカウントのメニュー" });
    await expect(menu).toHaveAttribute("data-tour-glow", "true");
    // 一言は吹き出しの内側にある（はみ出さない）
    const b = await box(last);
    const n = await box(note);
    expect(n.y + n.height).toBeLessThanOrEqual(b.y + b.height + 1);
    expect(n.x + n.width).toBeLessThanOrEqual(b.x + b.width + 1);
    // 吹き出しはメニューの押す所を隠さない（光らせた所が見える）
    expect(overlaps(b, await box(menu))).toBe(false);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    // 閉じれば光は消える
    await last.getByRole("button", { name: "閉じる" }).click();
    await expect(menu).not.toHaveAttribute("data-tour-glow", "true");
  });
}

test("エンジニアモードで案内を見ている人には、一言を出さず、メニューも光らせない", async ({ page }) => {
  await keepPlainWords(page);
  const last = await openLastStepAsMember(page);
  await expect(last.getByTestId("tour-note")).toBeVisible();
  // デモにはふつうの言葉で入り、ここでエンジニアモードにして読み込み直す（入る手順の題がモードで変わるため）
  await page.evaluate(() => localStorage.setItem("branchchat:word-mode", "engineer"));
  await page.reload();
  await expect(page.getByTestId("tour-bubble")).toBeVisible();
  await expect(page.getByTestId("tour-note")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "アカウントのメニュー" })).not.toHaveAttribute("data-tour-glow", "true");
});
