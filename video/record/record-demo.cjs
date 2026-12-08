// 録画の台本（下書き）：公開のデモ（https://branchat.lolipop-now.app）を Playwright で操作し、
// 録画の場面（下書き・切り替え・反映・変わった記録）に使う画面を 1 本の動画（webm）に撮る。
// 流れ：営業が下書き（Gemini）→「確かめてもらう」→ ヘッダーの視点で PM に切り替え → PM が「反映する」→ 変わった記録
//
// ※ 動かすのはリーダーの合図のあと（本番の AI が Gemini に切り替わってから）。
//   1 回動かすと、デモのプロジェクトが 1 つ作られ、Gemini の呼び出しが 1 回起きる（無料枠の範囲）。
//
// 動かし方（video/ で）：
//   node record/record-demo.cjs            … 画面を出さずに撮る
//   HEADED=1 node record/record-demo.cjs   … ブラウザを見ながら撮る
//
// できるもの：
//   public/rec/demo-take-<日時>.webm      … 録画（1640×756。動画の中のブラウザ枠と同じ比率）
//   public/rec/demo-take-<日時>.json      … 各場面の合図の秒数と見せたい所の位置
//
// 合図のあとの手順（video/ で、3 つだけ）：
//   1. npm run record        … 撮る（3〜5 分）
//   2. npm run apply-take    … 録画を本編の 3 場面へはめる（src/recordings.take.json を書く）
//   3. npm run render        … 書き出す（out/branchat-demo.mp4、5 分ほど）。先に npm run studio で見てもよい
//
// Playwright はアプリ側（リポジトリ直下の node_modules）に入っているものを使う。video/ には入れない。

const path = require("node:path");
const fs = require("node:fs");

const BASE_URL = process.env.BASE_URL || "https://branchat.lolipop-now.app";
const VIDEO_DIR = path.join(__dirname, "..", "public", "rec");
// 動画の中のブラウザ枠の中身の大きさ（AppFrame.tsx の BrowserFrame：1640×800 から URL 欄 44 を引いた大きさ）
const SIZE = { width: 1640, height: 756 };
// アプリの文字は 14px 前後で動画では小さいので、画面ごと拡大して撮る（1.0 で等倍）
const ZOOM = Number(process.env.ZOOM || 1.25);

function loadPlaywright() {
  const appRoot = path.join(__dirname, "..", "..");
  const resolved = require.resolve("playwright", { paths: [path.join(__dirname, ".."), appRoot] });
  return require(resolved);
}

async function main() {
  const { chromium } = loadPlaywright();
  fs.mkdirSync(VIDEO_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..+$/, "");
  const marks = [];
  let t0 = Date.now();
  // 合図：名前・録画の何秒目か・見せたい所の位置（録画の中の x・y・幅・高さ。apply-take.cjs が寄る先に使う）
  const mark = async (key, name, selector) => {
    const sec = (Date.now() - t0) / 1000;
    let box = null;
    if (selector) {
      const b = await page.locator(selector).first().boundingBox().catch(() => null);
      if (b) box = { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) };
    }
    marks.push({ key, name, sec: Math.round(sec * 10) / 10, box });
    console.log(`[${sec.toFixed(1)} 秒] ${name}`);
  };

  const browser = await chromium.launch({ headless: !process.env.HEADED });
  const context = await browser.newContext({
    viewport: SIZE,
    locale: "ja-JP",
    recordVideo: { dir: VIDEO_DIR, size: SIZE },
  });
  // 使い方の案内（ツアー）は録画では出さない。文字を大きくする
  await context.addInitScript(
    ({ zoom }) => {
      try {
        window.localStorage.setItem("branchchat:tour", JSON.stringify({ status: "skipped" }));
      } catch {}
      document.addEventListener("DOMContentLoaded", () => {
        document.documentElement.style.zoom = String(zoom);
        // マウスの位置を控えめに見せる（録画にはマウスが映らないため。小さな点とうすい indigo の輪）
        const dot = document.createElement("div");
        dot.style.cssText =
          "position:fixed;left:-100px;top:-100px;width:14px;height:14px;margin:-7px 0 0 -7px;border-radius:50%;background:#0f172a;border:2px solid #fff;box-shadow:0 0 0 14px rgba(79,70,229,.14);z-index:2147483647;pointer-events:none;transition:transform .12s";
        document.body.appendChild(dot);
        addEventListener("mousemove", (e) => {
          dot.style.left = e.clientX / zoom + "px";
          dot.style.top = e.clientY / zoom + "px";
        });
        addEventListener("mousedown", () => (dot.style.transform = "scale(.75)"));
        addEventListener("mouseup", () => (dot.style.transform = ""));
      });
    },
    { zoom: ZOOM },
  );

  const page = await context.newPage();
  t0 = Date.now(); // 録画はページを作ったときから始まる
  // 「反映する」の確認の窓（window.confirm「決まったことに反映します。よろしいですか？」）は OK を押す
  page.on("dialog", (d) => d.accept());
  const pause = (ms) => page.waitForTimeout(ms);
  // マウスをゆっくり部品の中央へ動かす
  const moveTo = async (selector) => {
    const b = await page.locator(selector).first().boundingBox().catch(() => null);
    if (b) await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 30 });
  };

  try {
    // 0. 営業のデモに入る（匿名でログイン → デモのプロジェクトの画面へ。最初は営業の視点）
    await page.goto(`${BASE_URL}/demo?scene=sales`);
    await page.waitForURL(/\/projects\/[^/]+$/, { timeout: 60_000 });
    const projectUrl = page.url();
    await page.waitForSelector('[data-tour="sample-branch"]', { timeout: 30_000 });
    // 入ると使い方の案内（画面を薄く覆うスポットライト型の吹き出し）が出る。録画には映さないので、すぐ「飛ばす」を押し、
    // そのあとの小さな知らせ「あとで右上の…」が消えるのを待つ（案内が出なければ何もしない）
    const skip = page.getByRole("dialog").getByRole("button", { name: "飛ばす" });
    if (await skip.waitFor({ timeout: 8_000 }).then(() => true, () => false)) {
      await skip.click().catch(() => page.keyboard.press("Escape"));
      console.log("使い方の案内を飛ばしました");
    }
    await page.getByRole("dialog").first().waitFor({ state: "hidden", timeout: 10_000 }).catch(() => {});
    await page
      .locator('[data-testid="tour-skip-notice"]')
      .waitFor({ state: "hidden", timeout: 20_000 })
      .catch(() => console.log("知らせが 20 秒で消えませんでした"));
    await pause(1500);

    // ヘッダー右の「視点：営業｜PM」と表示名「営業（あなた）」をまとめた位置（切り替えの場面で寄る先）
    const headerBox = async () => {
      const a = await page.locator('[data-testid="perspective-switch"] >> visible=true').first().boundingBox().catch(() => null);
      const b = await page.locator('button[aria-label="アカウントのメニュー"] >> visible=true').first().boundingBox().catch(() => null);
      if (!a || !b) return a || b;
      const x = Math.min(a.x, b.x);
      const y = Math.min(a.y, b.y);
      return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
    };
    const markBox = async (key, name, getBox) => {
      const sec = (Date.now() - t0) / 1000;
      const b = await getBox();
      const box = b ? { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) } : null;
      marks.push({ key, name, sec: Math.round(sec * 10) / 10, box });
      console.log(`[${sec.toFixed(1)} 秒] ${name}`);
    };

    // 1. 見本の話し合いを開く（営業として）
    await page.click('[data-tour="sample-branch"]');
    await page.waitForSelector('[data-tour="draft-button"]', { timeout: 30_000 });
    await page.mouse.move(700, 500);
    await pause(2000);

    // 2. 場面 3：Gemini が下書きを作る（AI の名前の札も映る）
    await moveTo('[data-tour="draft-button"]');
    await pause(400);
    await mark("press", "下書き：ボタンを押す", '[data-tour="draft-button"]');
    await page.click('[data-tour="draft-button"]');
    await Promise.race([
      page.waitForURL(/\/merge$/, { timeout: 90_000 }),
      page.getByText("下書きを開く").waitFor({ timeout: 90_000 }),
    ]);
    await mark("ready", "下書き：できた");
    if (!/\/merge$/.test(page.url())) {
      await pause(2500);
      await page.getByText("下書きを開く").click();
    }
    await page.waitForSelector('[data-tour="open-request"]', { timeout: 30_000 });
    await pause(800);
    await mark("open", "下書き：中身を見せる", "main");
    await pause(6000);

    // 3. 営業が「確かめてもらう」を押す（営業は反映できない）
    await moveTo('[data-tour="open-request"]');
    await pause(600);
    await mark("send", "営業：確かめてもらう", '[data-tour="open-request"]');
    await page.click('[data-tour="open-request"]');
    await page.waitForSelector('[data-request-status="open"]', { timeout: 30_000 });
    await mark("sent", "営業：出した");
    await pause(1800);

    // 4. 切り替え：ヘッダーの「視点：営業｜PM」で PM へ（読み込み直し）
    await markBox("toSwitch", "切り替え：視点の所へ", headerBox);
    // 同じ部品が見えない所にもある（狭い幅用など）ので、見えているものだけ
    const pmButton = page.locator('[data-testid="perspective-switch"] [role="group"] button:text-is("PM") >> visible=true').first();
    await moveTo('[data-testid="perspective-switch"] [role="group"] button:text-is("PM") >> visible=true');
    await pause(1200);
    await mark("switch", "切り替え：PM を押す");
    await pmButton.click();
    await page.waitForLoadState("load");
    await page.waitForSelector('[data-tour="merge-request"]', { timeout: 30_000 });
    await page.getByText("PM（あなた）").first().waitFor({ timeout: 15_000 }).catch(() => console.log("「PM（あなた）」が見つかりません"));
    await markBox("switched", "切り替え：PM になった", headerBox);
    await pause(2500);

    // 5. PM が確かめて「反映する」→ 確認の窓で OK
    await mark("toMerge", "PM：反映するへ動く", '[data-tour="merge-request"]');
    await moveTo('[data-tour="merge-request"]');
    await pause(700);
    await mark("merge", "PM：反映する", '[data-tour="merge-request"]');
    await page.click('[data-tour="merge-request"]');
    await page.waitForURL(/\/projects\/[^/]+$/, { timeout: 30_000 });
    await mark("merged", "PM：反映した");

    // 6. 決まったことの変わった記録（いちばん上に、誰が・いつ・どの発言から）
    await page.goto(`${projectUrl}/history`);
    await page.waitForSelector('[data-tour="history-latest"]', { timeout: 30_000 });
    await pause(400);
    await mark("history", "変わった記録", '[data-tour="history-latest"]');
    await moveTo('[data-tour="history-latest"]');
    await pause(7000);
    await mark("end", "おわり");
  } finally {
    const video = page.video();
    await context.close(); // ここで動画が書き出される
    await browser.close();
    if (video) {
      const src = await video.path();
      const dest = path.join(VIDEO_DIR, `demo-take-${stamp}.webm`);
      fs.renameSync(src, dest);
      fs.writeFileSync(dest.replace(/\.webm$/, ".json"), JSON.stringify({ zoom: ZOOM, marks }, null, 2));
      console.log(`録画：${path.relative(process.cwd(), dest)}`);
    }
  }
}

main().catch((e) => {
  console.error("録画に失敗しました：", e.message);
  process.exit(1);
});
