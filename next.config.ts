import { execFileSync } from "node:child_process";
import type { NextConfig } from "next";
import { resolveBuildVersion } from "./lib/health";
import { collectFromDir, computeSourceVersion } from "./scripts/source-version";

// 版の印（commit の短い番号）。ビルドのときに 1 回だけ決めて埋め込む（実行のときに git は呼ばない）。
// ① git rev-parse --short HEAD ② よくある環境変数 ③ ソースの中身の印（src-…）④ "unknown" の順（中身は lib/health.ts）。
// このフォルダーが git の一番上のときだけ git の値を使う（外側の別のリポジトリの番号を拾わないように）。
// BUILD_VERSION_NO_GIT=1 で ① を飛ばせる（手元で、git の無いデプロイナウと同じ形を試すため）
const buildVersion = resolveBuildVersion(
  () => {
    if (process.env.BUILD_VERSION_NO_GIT === "1") return null;
    const git = (args: string[]) =>
      execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 5000 }).trim();
    if (git(["rev-parse", "--show-prefix"]) !== "") return null;
    return git(["rev-parse", "--short", "HEAD"]);
  },
  process.env,
  () => computeSourceVersion(collectFromDir(process.cwd())),
);

const nextConfig: NextConfig = {
  // ロリポップ！デプロイナウはサーバー実行に standalone 出力が必要（外さないこと）
  output: "standalone",
  // /api/health が返す版の印。公開してよい値（commit の短い番号か "unknown"）だけ
  env: { BUILD_VERSION: buildVersion },
  // 開発サーバーは既定で localhost 以外からの開発用ファイルの読み込みを止める。
  // 127.0.0.1 で開くと JavaScript が届かず画面が動かない（E2E で見つかった）ので許可する。本番には効かない
  allowedDevOrigins: ["127.0.0.1"],
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
