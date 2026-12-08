// 公開版の確かめ（デプロイのたびと見回りで流す）。外に何も書き込まない読むだけの確かめ。
// 使い方：node tests/prod/prod-check.mjs   （BASE_URL で行き先を変えられる）
// デプロイの直後は、先に npm run wait:deploy で公開版が main の最新に入れ替わるのを待つ
//（まとめて流すなら npm run test:prod:after-deploy）
// 通ったら 0、どれか落ちたら 1 で終わる。「公開した」と報告するのは、これが通ってから。
import { chromium } from "@playwright/test";

const BASE = (process.env.BASE_URL || "https://branchat.lolipop-now.app").replace(/\/$/, "");
const results = [];
const check = (name, ok, note = "") => results.push({ name, ok, note });

async function status(path) {
  const res = await fetch(BASE + path, { redirect: "manual" });
  return { code: res.status, type: res.headers.get("content-type") ?? "" };
}

// 1. ページとロゴ・OGP の画像
for (const p of ["/", "/demo", "/login", "/terms", "/privacy"]) {
  const r = await status(p);
  check(`ページ ${p}`, r.code === 200, String(r.code));
}
for (const [p, kind] of [["/icon.svg", "svg"], ["/opengraph-image.png", "image/png"], ["/twitter-image.png", "image/png"], ["/favicon.ico", "icon"]]) {
  const r = await status(p);
  check(`画像 ${p}`, r.code === 200 && r.type.includes(kind), `${r.code} ${r.type}`);
}
// 確かめ口（DB を 1 回読む。GitHub Actions が毎日開く口と同じ）
{
  const res = await fetch(BASE + "/api/health", { cache: "no-store" });
  let body = null;
  try {
    body = await res.json();
  } catch {}
  check("確かめ口 /api/health（DB を読めて ok）", res.status === 200 && body?.ok === true, String(res.status));
  // 版の印（commit の短い番号か、ソースの中身の印 src-…）。"unknown" ならビルドで印が取れていない
  const version = typeof body?.version === "string" ? body.version : "（無い）";
  console.log(`公開版の版の印：${version}`);
  check("版の印が取れている", /^(?:[0-9A-Za-z]{7,12}|src-[0-9a-f]{7})$/.test(version), version);
}
const top = await (await fetch(BASE + "/")).text();
check("OGP のメタ情報（og:image）", /property="og:image"[^>]+opengraph-image/.test(top));
check("X のカード（summary_large_image）", /name="twitter:card"[^>]+summary_large_image/.test(top));

// 2. デモに入り、ロゴと AI の向き先を見る（AI は呼ばない）
const browser = await chromium.launch();
try {
  const page = await (await browser.newContext()).newPage();
  await page.goto(BASE + "/demo");
  await page.waitForURL(/\/projects\/[0-9a-f-]+$/, { timeout: 45_000 });
  check("デモに入れる", true);
  const logo = await page.locator('header svg, header img[src*="icon"]').count();
  check("ヘッダーにロゴ", logo > 0, `${logo} 個`);
  const health = JSON.parse(await page.evaluate(async () => (await fetch("/api/ai/health", { cache: "no-store" })).text()));
  check("AI の向き先が Gemini", health.provider === "gemini", `${health.provider} ${health.model}`);
  check("Gemini のキーが届いている", health.keys?.gemini === true);
  check("予備の Claude のキーが届いている", health.keys?.claude === true);
  check("予備に切り替える設定", health.fallback === true);
} catch (e) {
  check("デモに入る・AI の様子", false, String(e).slice(0, 120));
} finally {
  await browser.close();
}

for (const r of results) console.log(`${r.ok ? "○" : "×"} ${r.name}${r.note ? `（${r.note}）` : ""}`);
const bad = results.filter((r) => !r.ok).length;
console.log(bad === 0 ? `すべて通った（${results.length} 件）` : `${bad} 件落ちた（${results.length} 件中）`);
process.exit(bad === 0 ? 0 : 1);
