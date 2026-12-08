// 公開版が「待つ番号」の版に入れ替わるまで待つ（当て推量の「4 分待つ」の代わり）。
// 使い方：npm run wait:deploy [-- <commit の短い番号>]
//   待つ番号：引数 → 環境変数 EXPECT_VERSION → `git rev-parse --short origin/main` の順（先に git fetch しておく）
//   行き先：BASE_URL（既定は公開版）。上限：WAIT_DEPLOY_TIMEOUT_MIN（既定 20 分）
// 公開版の /api/health の version が待つ番号と同じになったら 0 で終わる。
// version が "src-…"（ソースの中身の印。デプロイナウは .git を除外するため）なら、
// 待つ番号の commit の中身から同じ印を計算して比べる（scripts/source-version.ts）。
// 上限を過ぎた、または version が "unknown"（ビルドで版の印が取れていない）なら 1 で終わる。
// 外には何も書き込まない（/api/health を読むだけ）。
import { execFileSync } from "node:child_process";
import { collectFromGit, computeSourceVersion } from "./source-version";

const BASE = (process.env.BASE_URL || "https://branchat.lolipop-now.app").replace(/\/$/, "");
const TIMEOUT_MIN = Number(process.env.WAIT_DEPLOY_TIMEOUT_MIN || 20);
const INTERVAL_MS = Number(process.env.WAIT_DEPLOY_INTERVAL_SEC || 15) * 1000;
const VERSION_PATTERN = /^[0-9A-Za-z]{7,12}$/;

function fail(message: string): never {
  console.error(`× ${message}`);
  process.exit(1);
}

function targetVersion(): { value: string; from: string } {
  const given = (process.argv[2] || process.env.EXPECT_VERSION || "").trim();
  if (given) return { value: given, from: process.argv[2] ? "引数" : "環境変数 EXPECT_VERSION" };
  try {
    const v = execFileSync("git", ["rev-parse", "--short", "origin/main"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return { value: v, from: "git rev-parse --short origin/main" };
  } catch {
    fail("待つ番号が分からない（git で origin/main が読めない）。引数か EXPECT_VERSION で渡す");
  }
}

/** 短い番号の長さが違っても（7 文字と 8 文字など）、片方がもう片方の頭なら同じ版とみなす */
function sameVersion(a: string, b: string) {
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  return x.startsWith(y) || y.startsWith(x);
}

/** /api/health を 1 回読む。読めなければ理由の短い文を返す */
async function readHealth(): Promise<{ code: number; body: { ok?: unknown; version?: unknown } | null; error?: string }> {
  try {
    const res = await fetch(`${BASE}/api/health`, { cache: "no-store", signal: AbortSignal.timeout(10_000) });
    const body = await res.json().catch(() => null);
    return { code: res.status, body };
  } catch (e) {
    return { code: 0, body: null, error: String((e as Error)?.name || e).slice(0, 60) };
  }
}

const target = targetVersion();
if (!VERSION_PATTERN.test(target.value)) fail(`待つ番号の形が変（英数字 7〜12 文字）：${target.value.slice(0, 20)}`);
console.log(`待つ番号：${target.value}（${target.from}）。行き先：${BASE}/api/health。上限 ${TIMEOUT_MIN} 分`);

// 待つ番号の commit の中身から作った印（公開版が src-… を返したときに比べる）。一度だけ計算する
let expectedSource: string | null | undefined;
function sourceVersionOfTarget(): string | null {
  if (expectedSource === undefined) {
    try {
      expectedSource = computeSourceVersion(collectFromGit(target.value));
    } catch {
      fail(`待つ番号 ${target.value} の中身を git で読めない（先に git fetch する）`);
    }
    console.log(`待つ番号の中身の印：${expectedSource}`);
  }
  return expectedSource;
}

async function main() {
  const started = Date.now();
  const deadline = started + TIMEOUT_MIN * 60_000;
  for (;;) {
    const { code, body, error } = await readHealth();
    const elapsed = `${Math.round((Date.now() - started) / 1000)} 秒`;
    const version = typeof body?.version === "string" ? body.version : null;

    if (version === "unknown") {
      fail(
        "公開版の版の印が取れない（/api/health の version が unknown）。デプロイナウのビルドで git の番号も環境変数もソースの中身の印も取れていない。" +
          "待つのをやめる（当て推量で待たない）。docs/deploy.md の「版の印」を見て、リーダーが直し方を決める",
      );
    }
    const matched = version?.startsWith("src-") ? version === sourceVersionOfTarget() : version && sameVersion(version, target.value);
    if (version && matched) {
      console.log(`○ 公開版が ${version} になった（${elapsed}、ok=${body?.ok}）`);
      process.exit(0);
    }
    // version が無い＝版の印を足す前の古い版がまだ動いている。違う番号＝まだ前の版
    const now = error ? `読めない（${error}）` : `${code} version=${version ?? "（まだ無い：古い版）"}`;
    console.log(`… ${elapsed}：${now}`);
    if (Date.now() + INTERVAL_MS > deadline) {
      fail(`${TIMEOUT_MIN} 分待っても公開版が ${target.value} にならなかった（最後：${now}）。デプロイナウのダッシュボードでビルドの失敗を見る`);
    }
    await new Promise((r) => setTimeout(r, INTERVAL_MS));
  }
}

void main();
