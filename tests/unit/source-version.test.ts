// scripts/source-version.ts（ソースの中身の印）と、版の印の決め方の単体テスト（npm run test:unit）

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { normalizeVersion, resolveBuildVersion } from "../../lib/health";
import {
  SOURCE_ROOTS,
  collectFromDir,
  collectFromGit,
  computeSourceVersion,
  isSourcePath,
  type SourceFile,
} from "../../scripts/source-version";

const enc = (s: string) => new TextEncoder().encode(s);
const FILES: SourceFile[] = [
  { path: "app/page.tsx", content: enc("export default function Page() {\n  return null;\n}\n") },
  { path: "lib/health.ts", content: enc("export const a = 1;\n") },
  { path: "package.json", content: enc('{ "name": "branchchat" }\n') },
];

test("中身の印は src- ＋ 16 進 7 文字で、形の検査を通る", () => {
  const v = computeSourceVersion(FILES);
  assert.match(v ?? "", /^src-[0-9a-f]{7}$/);
  assert.equal(normalizeVersion(v), v);
  assert.equal(normalizeVersion("src-1a2b3c"), "unknown", "6 文字は受け付けない");
  assert.equal(normalizeVersion("src-1a2b3cz"), "unknown", "16 進でないものは受け付けない");
  assert.equal(normalizeVersion("src-1A2B3C4"), "unknown", "大文字は受け付けない");
});

test("中身の印は改行の \\r の有無で変わらない", () => {
  const crlf = FILES.map((f) => ({
    path: f.path,
    content: enc(new TextDecoder().decode(f.content).replace(/\n/g, "\r\n")),
  }));
  assert.equal(computeSourceVersion(crlf), computeSourceVersion(FILES));
});

test("中身の印は並び順に左右されない", () => {
  assert.equal(computeSourceVersion([...FILES].reverse()), computeSourceVersion(FILES));
});

test("中身が 1 文字変われば印も変わる", () => {
  const changed = FILES.map((f, i) => (i === 1 ? { ...f, content: enc("export const a = 2;\n") } : f));
  assert.notEqual(computeSourceVersion(changed), computeSourceVersion(FILES));
});

test("除外するファイル（.env*・node_modules・.next・対象外の拡張子・対象外のフォルダー）は混ざらない", () => {
  const extra: SourceFile[] = [
    ".env.local",
    "app/.env",
    "lib/.DS_Store",
    "app/node_modules/x/index.js",
    ".next/server/app.js",
    "lib/types/tsconfig.tsbuildinfo",
    "app/key.pem",
    "app/debug.log",
    "tests/unit/health.test.ts",
    "README.md",
    "next-env.d.ts",
  ].map((p) => ({ path: p, content: enc("SECRET=xyz\n") }));
  for (const f of extra) assert.equal(isSourcePath(f.path), false, `${f.path} は入らない`);
  assert.equal(computeSourceVersion([...FILES, ...extra]), computeSourceVersion(FILES));
  assert.equal(computeSourceVersion(extra), null, "対象が 1 つも無ければ null");
});

test("対象のファイルの形", () => {
  for (const p of [
    "app/page.tsx",
    "app/icon.svg",
    "app/opengraph-image.alt.txt",
    "components/a/B.tsx",
    "lib/health.ts",
    "proxy.ts",
    "package.json",
    "package-lock.json",
    "next.config.ts",
  ]) {
    assert.equal(isSourcePath(p), true, `${p} は入る`);
  }
});

test("ビルドの版の印：git も環境変数も無ければ中身の印、それも無ければ unknown", () => {
  const noGit = () => {
    throw new Error("git が無い");
  };
  assert.equal(resolveBuildVersion(noGit, {}, () => "src-1a2b3c4"), "src-1a2b3c4");
  assert.equal(resolveBuildVersion(() => "abc1234", {}, () => "src-1a2b3c4"), "abc1234", "git があれば git");
  assert.equal(resolveBuildVersion(noGit, { GITHUB_SHA: "0123456789" }, () => "src-1a2b3c4"), "0123456", "環境変数が先");
  assert.equal(resolveBuildVersion(noGit, {}, () => null), "unknown");
  assert.equal(resolveBuildVersion(noGit, {}, () => "abc1234"), "unknown", "中身の印は src- の形だけ");
  assert.equal(
    resolveBuildVersion(noGit, {}, () => {
      throw new Error("読めない");
    }),
    "unknown",
  );
});

test("フォルダーを歩いた印と、git の HEAD の中身から作った印が同じ（対象のファイルに変更が無いとき）", (t) => {
  let dirty = "";
  try {
    dirty = execFileSync("git", ["status", "--porcelain", "--", ...SOURCE_ROOTS], { encoding: "utf8" });
  } catch {
    t.skip("git が使えない");
    return;
  }
  if (dirty.trim()) {
    t.skip("対象のファイルに commit していない変更がある");
    return;
  }
  assert.equal(computeSourceVersion(collectFromDir(process.cwd())), computeSourceVersion(collectFromGit("HEAD")));
});
