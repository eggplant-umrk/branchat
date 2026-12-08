// 第4周 J：ハッカソンの振り返りを議事録として取り込み、あとから候補を出して下書きに入れ、main へ
// AI のキーは無いので、(a) 本物の API で理由が出るまで、(b) 偽の応答で「下書きに入れる」から先を見る
import { open, main, text, openProject, submitForReview, createProject, shot4, shotEl4, one } from "./c4-helpers.mjs";

const result = {};
let { browser, page } = await open("alice@example.com");
const { url: projectUrl } = await createProject(page, "持ち主 C4J ハッカソン");
console.log("PROJECT", projectUrl);

// 議事録のメッセージの id を拾う（偽の応答の根拠に使う）
const messageIds = [];
page.on("response", async (res) => {
  if (!/\/rest\/v1\/messages/.test(res.url()) || res.request().method() !== "GET") return;
  try {
    const body = await res.json();
    for (const m of Array.isArray(body) ? body : [body]) if (m?.id && !messageIds.includes(m.id)) messageIds.push(m.id);
  } catch {}
});

// 1. 画面から議事録を取り込む
await main(page).getByRole("link", { name: "議事録を取り込む" }).or(main(page).getByRole("button", { name: "議事録を取り込む" })).first().click();
await page.getByText("会議の議事録を取り込む").waitFor();
await page.getByLabel(/ブランチのタイトル/).fill("ハッカソンの振り返り（11/27）");
await page.getByLabel(/会議の日付/).fill("2026-11-27").catch(() => {});
await page.getByLabel(/^議事録/).fill(
`ハッカソン振り返り 2026-11-27
参加：持ち主、担当1〜4（AI）

決まったこと
- 決定：認証は Supabase Auth のメールとパスワードにする。
- 決定：デモの前日 18 時でコードを凍結する。

やること
- 行動：デモの台本を作る（担当はまだ決めていない）。

感想
- 担当どうしの相談が親元に集中して待ちが出た。`);
await page.getByRole("button", { name: "取り込む", exact: true }).click();
await page.getByRole("link", { name: "ブランチを開く" }).or(page.getByRole("button", { name: "ブランチを開く" })).first().waitFor();
await page.waitForTimeout(1000);
console.log("--- 取り込み直後 ---\n" + one(await page.locator("body").innerText()).slice(0, 1500));
await shot4(page, "J-01-議事録を取り込んだ直後", true);

// 2. いったん別の画面へ（プロジェクト画面）→ ブランチの欄から議事録のブランチを開き直す
await openProject(page, projectUrl);
const t0 = await text(page, 6000);
console.log("--- プロジェクト画面のブランチの欄 ---\n" + t0.slice(Math.max(0, t0.indexOf("ブランチ\n"))).slice(0, 800));
await main(page).getByRole("link", { name: /ハッカソンの振り返り/ }).last().click();
await page.waitForURL(/\/branches\/[0-9a-f-]+$/);
const branchUrl = page.url();
await page.locator("[data-testid=message-item]:visible").first().waitFor();
await page.waitForTimeout(1500);
const panelBtn = page.getByRole("button", { name: /議事録の論点と候補を出す/ }).filter({ visible: true });
result.ブランチ画面にボタン = (await panelBtn.count()) > 0;
await shot4(page, "J-02-開き直した議事録のブランチ（論点と候補を出すの帯）");
await panelBtn.first().click();
const runBtn = page.getByRole("button", { name: /AI で論点と候補を出す/ }).filter({ visible: true });
await runBtn.first().waitFor();
await page.waitForTimeout(800);

// (a) 本物の API（キーなし）
let apiCalls = 0;
page.on("request", (r) => { if (r.url().includes("/api/ai/meeting-candidates")) apiCalls++; });
await runBtn.first().click();
await page.getByRole("alert").filter({ visible: true }).first().waitFor({ timeout: 30000 }).catch(() => {});
await page.waitForTimeout(1000);
const realMsg = (await page.getByRole("alert").filter({ visible: true }).allInnerTexts()).join(" / ");
console.log("本物の API の結果：", realMsg);
result.キーなしの理由 = realMsg;
await shot4(page, "J-03-キーが無いときの理由");

// (b) 偽の応答
console.log("拾ったメッセージの id", messageIds);
const src = messageIds.slice(0, 1);
let mockCalls = 0;
await page.route("**/api/ai/meeting-candidates", async (route) => {
  mockCalls++;
  await route.fulfill({
    status: 200, contentType: "application/json",
    body: JSON.stringify({
      topics: ["認証のやり方", "デモ前のコード凍結", "デモの台本の担当"],
      candidates: [
        { op: "add", kind: "decision", title: "認証は Supabase Auth のメールとパスワードにする", body: "ハッカソンの振り返りで決定。", source_message_ids: src },
        { op: "add", kind: "decision", title: "デモの前日 18 時でコードを凍結する", body: "", source_message_ids: src },
        { op: "add", kind: "task", title: "デモの台本を作る", body: "担当は未定。", source_message_ids: src },
      ],
      provider: "偽の応答（確かめ用）", model: "mock",
    }),
  });
});
await runBtn.first().click();
await page.getByText("決定事項の候補").filter({ visible: true }).first().waitFor();
await page.waitForTimeout(800);
await shot4(page, "J-04-偽の応答で出た候補");
await page.getByRole("button", { name: "すべて選ぶ" }).filter({ visible: true }).click();
const addBtn = page.getByRole("button", { name: /マージ依頼の下書きに入れる/ }).filter({ visible: true });
console.log("ボタン：", await addBtn.innerText());
await addBtn.click();
await page.waitForURL(/\/merge/, { timeout: 30000 }).catch(() => {});
await page.waitForTimeout(3000);
const mergeUrl = page.url();
const m1 = await text(page, 4000);
console.log("--- 入れたあとの画面", mergeUrl, "---\n" + m1);
result.マージ依頼の画面へ = /\/merge/.test(mergeUrl);
result.入った_認証 = m1.includes("認証は Supabase Auth");
result.入った_凍結 = m1.includes("凍結");
result.入った_台本 = m1.includes("デモの台本");
await shot4(page, "J-05-マージ依頼の画面に入った3件", true);

// 3. もう一度同じ候補を入れる：ブランチへ戻る
await page.goBack();
await page.locator("[data-testid=message-item]:visible").first().waitFor();
await page.waitForTimeout(1500);
const stillOpen = await page.getByText("決定事項の候補").filter({ visible: true }).count();
console.log("戻ったとき候補が残っているか", stillOpen > 0, "／偽の応答の回数", mockCalls);
result.戻ると候補が残る = stillOpen > 0;
if (!stillOpen) {
  const pb = page.getByRole("button", { name: /議事録の論点と候補を出す/ }).filter({ visible: true });
  const expanded = await pb.getAttribute("aria-expanded");
  if (expanded !== "true") await pb.click();
  await runBtn.first().waitFor();
  await runBtn.first().click();
  await page.getByText("決定事項の候補").filter({ visible: true }).first().waitFor();
}
await page.waitForTimeout(1000);
const blockedNote = await page.getByRole("status").filter({ visible: true }).allInnerTexts();
console.log("ふたたび出した候補の欄の知らせ", blockedNote);
console.log("戻ったときのボタン", await addBtn.innerText());
await shot4(page, "J-06a-戻ると候補と選んだ印が残っている");
if (await page.getByRole("button", { name: "すべて選ぶ" }).filter({ visible: true }).count())
  await page.getByRole("button", { name: "すべて選ぶ" }).filter({ visible: true }).click();
await addBtn.click();
await page.waitForTimeout(3000);
console.log("2 回目に入れたあとの URL", page.url());
const notes = [...(await page.getByRole("status").filter({ visible: true }).allInnerTexts()), ...(await page.getByRole("alert").filter({ visible: true }).allInnerTexts())];
console.log("2 回目の知らせ", notes);
result.二回目の知らせ = notes.join(" / ");
await shot4(page, "J-06-同じ候補をもう一度入れたとき");
result.AIを呼んだ回数 = { 本物: apiCalls - mockCalls, 偽: mockCalls };

// 戻るボタンではなく、URL を開き直したら候補は残るか（翌日にもう一度入れたくなったとき）
await page.goto(branchUrl);
await page.locator("[data-testid=message-item]:visible").first().waitFor();
await page.waitForTimeout(1500);
result.開き直すと候補が残る = (await page.getByText("決定事項の候補").filter({ visible: true }).count()) > 0;
const pb2 = page.getByRole("button", { name: /議事録の論点と候補を出す/ }).filter({ visible: true });
console.log("開き直したときの帯", await pb2.innerText(), await pb2.getAttribute("aria-expanded"));

// マージ依頼の項目数
await page.goto(mergeUrl);
await main(page).getByText(/項目/).first().waitFor();
await page.waitForTimeout(2500);
const m2 = await text(page, 5000);
const count = (s, w) => s.split(w).length - 1;
result.二重になっていない = count(m2, "デモの台本を作る") === count(m1, "デモの台本を作る") && count(m2, "凍結する") === count(m1, "凍結する");
console.log("台本の出現回数 1 回目/2 回目", count(m1, "デモの台本を作る"), count(m2, "デモの台本を作る"));
result.担当の表示 = m2.match(/担当[^\n]{0,20}/g);

// 4. レビューに出してマージ
await submitForReview(page);
await page.waitForTimeout(1500);
await main(page).getByRole("button", { name: "マージ", exact: true }).click();
await main(page).getByText(/main に反映しました/).waitFor({ timeout: 30000 }).catch((e) => console.log("マージの知らせが出ない", e.message.slice(0, 100)));
await page.waitForTimeout(1500);
console.log("--- マージ後 ---\n" + one(await text(page, 1500)));
await shot4(page, "J-07-マージした直後");

// 5. main に入ったか
await openProject(page, projectUrl);
const p = await text(page, 6000);
console.log("--- プロジェクト画面 ---\n" + p.slice(0, 3000));
result.mainに入った = p.includes("認証は Supabase Auth") && p.includes("凍結") && p.includes("デモの台本");
await shot4(page, "J-08-mainに入った3件", true);
// 項目を開いて根拠（議事録）へたどれるか
await main(page).getByRole("link", { name: /デモの台本を作る/ }).first().click();
await page.waitForURL(/\/items\//);
await page.waitForTimeout(2500);
console.log("--- 台本の項目 ---\n" + (await text(page, 2000)));
await shot4(page, "J-09-入った行動の項目（担当は）", true);
console.log("BRANCH", branchUrl);
console.log("RESULT", JSON.stringify(result, null, 1));
await browser.close();
