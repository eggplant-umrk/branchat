// npm run build のあと、standalone のサーバーが public と .next/static を配れるようにコピーする。
//   npm run build && npm run standalone:copy && node .next/standalone/server.js
// （Next.js の standalone は public と .next/static を自動ではコピーしない）

import { cpSync, existsSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const standalone = join(root, ".next", "standalone");

if (!existsSync(standalone)) {
  console.error(".next/standalone がありません。先に npm run build を流してください（next.config の output: 'standalone'）。");
  process.exit(1);
}

cpSync(join(root, "public"), join(standalone, "public"), { recursive: true });
cpSync(join(root, ".next", "static"), join(standalone, ".next", "static"), { recursive: true });
console.log("public と .next/static を .next/standalone にコピーしました");
