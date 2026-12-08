// lib/health.ts の単体テスト（npm run test:unit）

import { test } from "node:test";
import assert from "node:assert/strict";
import { checkHealth, normalizeVersion, resolveBuildVersion } from "../../lib/health";

const NOW = () => new Date("2026-11-29T14:00:00.000Z");

test("DB を読めたら 200 で ok と時刻と版の印だけ", async () => {
  let calls = 0;
  const r = await checkHealth(
    async () => {
      calls += 1;
      return null;
    },
    NOW,
    "2e7d235",
  );
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { ok: true, time: "2026-11-29T14:00:00.000Z", version: "2e7d235" });
  assert.equal(calls, 1, "DB は 1 回だけ読む");
});

test("DB が返事をしなければ 503（Actions が失敗になる）。理由の文は返さない", async () => {
  const r = await checkHealth(async () => "問い合わせに失敗", NOW);
  assert.equal(r.status, 503);
  assert.deepEqual(Object.keys(r.body).sort(), ["ok", "time", "version"]);
  assert.equal(r.body.ok, false);
});

test("読む途中で例外が出ても 503。例外の中身は返さない", async () => {
  const r = await checkHealth(async () => {
    throw new Error("接続先 https://example.supabase.co に届かない");
  }, NOW);
  assert.equal(r.status, 503);
  assert.equal(JSON.stringify(r.body).includes("supabase"), false);
});

// 版の印（commit の短い番号）

test("版の印は英数字 7〜12 文字だけ受け付ける", () => {
  assert.equal(normalizeVersion("2e7d235"), "2e7d235");
  assert.equal(normalizeVersion("2e7d2351ab3c"), "2e7d2351ab3c");
  assert.equal(normalizeVersion(" 2e7d235\n"),"2e7d235", "前後の空白・改行は落とす");
  for (const bad of ["", "2e7d23", "2e7d2351ab3cd", "cycle8/h5", "abc def1", "2e7d235;rm", "<script>", "日本語の文字列です"]) {
    assert.equal(normalizeVersion(bad), "unknown", `${JSON.stringify(bad)} は受け付けない`);
  }
  assert.equal(normalizeVersion(undefined), "unknown");
  assert.equal(normalizeVersion(null), "unknown");
  assert.equal(normalizeVersion(1234567), "unknown");
});

test("版の印が無い・形が変なときも ok は DB だけで決まり、version は unknown", async () => {
  const r1 = await checkHealth(async () => null, NOW);
  assert.deepEqual(r1.body, { ok: true, time: "2026-11-29T14:00:00.000Z", version: "unknown" });
  const r2 = await checkHealth(async () => null, NOW, "main; secret=xyz");
  assert.equal(r2.status, 200);
  assert.equal(r2.body.version, "unknown");
  assert.equal(JSON.stringify(r2.body).includes("secret"), false);
});

test("ビルドの版の印：まず git の短い番号を使う", () => {
  assert.equal(resolveBuildVersion(() => "abc1234", { GITHUB_SHA: "f".repeat(40) }), "abc1234");
});

test("ビルドの版の印：git が使えなければ環境変数の commit の番号を 7 文字にする", () => {
  const noGit = () => {
    throw new Error("not a git repository");
  };
  const sha = "0123456789abcdef0123456789abcdef01234567";
  assert.equal(resolveBuildVersion(noGit, { GITHUB_SHA: sha }), "0123456");
  assert.equal(resolveBuildVersion(() => null, { COMMIT_SHA: sha.toUpperCase() }), "0123456");
  assert.equal(resolveBuildVersion(() => "", { SOURCE_VERSION: sha }), "0123456");
  // 並びの先のものを使う
  assert.equal(resolveBuildVersion(noGit, { COMMIT_SHA: "bbbbbbb", GITHUB_SHA: "aaaaaaa" }), "aaaaaaa");
});

test("ビルドの版の印：どれも無い・形が変なら unknown（変な値は使わない）", () => {
  const noGit = () => {
    throw new Error("git が無い");
  };
  assert.equal(resolveBuildVersion(noGit, {}), "unknown");
  assert.equal(resolveBuildVersion(() => "fatal: not a git repo", { GITHUB_SHA: "main" }), "unknown");
  assert.equal(resolveBuildVersion(noGit, { COMMIT_SHA: "ghijklm", SOURCE_VERSION: "refs/heads/main" }), "unknown");
  assert.equal(resolveBuildVersion(noGit, { GITHUB_SHA: "abc" }), "unknown", "短すぎる番号は使わない");
});
