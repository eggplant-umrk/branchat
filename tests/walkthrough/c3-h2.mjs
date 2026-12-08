// 第3周 H の続き：同じタブを開いたまま夜を越すと「前回から」はどうなるか
import { open, main, text, openProject, shot, createProject, addItem, newBranch, one } from "./c3-helpers.mjs";

const top = async (p) => one((await text(p, 400)).split("自分待ち")[0]);

// alice：プロジェクトを作り、そのタブを閉じずに置いておく（寝る前の確認を 2 回）
const a = await open("alice@example.com");
const { url: projectUrl } = await createProject(a.page, "持ち主の個人開発 C3H2");
console.log("PROJECT", projectUrl);
await addItem(a.page, { title: "リリース作業", kind: "やること", due: "2026-12-01" });
await openProject(a.page, projectUrl);
console.log("寝る前 1 回目：", await top(a.page));
// 別のブラウザ（スマホの代わり）でも一度開いておく
const phone = await open("alice@example.com");
await openProject(phone.page, projectUrl);
console.log("スマホで開く：", await top(phone.page));
await a.page.reload();
await main(a.page).getByRole("heading", { name: "main" }).waitFor();
await a.page.waitForTimeout(2500);
console.log("寝る前 2 回目（同じタブで F5）：", await top(a.page));

// 夜：bob が新しいブランチを作って発言
const b = await open("bob@example.com");
await newBranch(b.page, projectUrl, "担当5：通知の相談", "メール通知は毎朝まとめて送る案。判断がほしい。");
await b.browser.close();

// 朝：同じタブで F5
await a.page.reload();
await main(a.page).getByRole("heading", { name: "main" }).waitFor();
await a.page.waitForTimeout(3000);
console.log("朝（昨夜のタブで F5）：", await top(a.page));
await shot(a.page, "H-06-昨夜のタブのままF5すると");
// 朝：同じタブでプロジェクト一覧から入り直す
await a.page.goto(projectUrl.replace(/\/projects\/.*$/, "/projects"));
await a.page.waitForTimeout(1500);
await a.page.getByRole("link", { name: /C3H2/ }).first().click();
await main(a.page).getByRole("heading", { name: "main" }).waitFor();
await a.page.waitForTimeout(3000);
console.log("朝（同じタブで一覧から入り直す）：", await top(a.page));
// 朝：スマホで開く
await openProject(phone.page, projectUrl);
console.log("朝（スマホ＝別のブラウザ）：", await top(phone.page));
await a.browser.close();
await phone.browser.close();
