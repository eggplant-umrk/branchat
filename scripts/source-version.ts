// 「ソースの中身の印」（src- ＋ 16 進 7 文字）。git の番号も環境変数も取れないときの代わりの版の印。
// デプロイナウは .git を除外するため（docs/deploy.md 1-7）、ビルドの場所にあるファイルの中身から印を作る。
// - ビルドのとき（next.config.ts）：フォルダーを歩いて集める（collectFromDir）
// - 手元（scripts/wait-deploy.ts）：origin/main の中身から同じ集まりを作る（collectFromGit）
// どちらも isSourcePath で同じ形に絞り、パスの順に並べ、\r を取り除いてから sha256 にかける。
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

/** 印に使うフォルダーとファイル（リポジトリの一番上からのパス） */
export const SOURCE_ROOTS = ["app", "components", "lib", "proxy.ts", "package.json", "package-lock.json", "next.config.ts"];

/** 印に使う拡張子。.gitignore で除外されるもの（.env*・.pem・.log・.tsbuildinfo など）は入らない形にしてある */
const SOURCE_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".mjs", ".css", ".json", ".svg", ".png", ".ico", ".txt"]);

export type SourceFile = { path: string; content: Uint8Array };

/** 印に入れるファイルか（パスは / 区切り、一番上から） */
export function isSourcePath(p: string): boolean {
  const parts = p.split("/");
  // 「.」で始まる名前（.env・.next・.DS_Store など）と node_modules は入れない
  if (parts.some((s) => s === "" || s.startsWith(".") || s === "node_modules")) return false;
  if (parts.length === 1) return SOURCE_ROOTS.includes(p);
  if (!SOURCE_ROOTS.includes(parts[0])) return false;
  return SOURCE_EXTENSIONS.has(path.posix.extname(p).toLowerCase());
}

/** 中身の \r を取り除く（Windows の改行でも同じ印になるように） */
function stripCr(content: Uint8Array): Uint8Array {
  return content.includes(0x0d) ? content.filter((b) => b !== 0x0d) : content;
}

/** ファイルの集まりから印を作る。対象外のファイルは捨てる。1 つも無ければ null */
export function computeSourceVersion(files: SourceFile[]): string | null {
  const picked = files.filter((f) => isSourcePath(f.path)).sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  if (picked.length === 0) return null;
  const hash = createHash("sha256");
  for (const f of picked) {
    const body = stripCr(f.content);
    // パス・長さ・中身の順に入れる（ファイルの境目がずれても同じ印にならないように）
    hash.update(`${f.path}\n${body.length}\n`);
    hash.update(body);
  }
  return `src-${hash.digest("hex").slice(0, 7)}`;
}

/** ビルドの場所（git が無い）でフォルダーを歩いて集める */
export function collectFromDir(rootDir: string): SourceFile[] {
  const files: SourceFile[] = [];
  const walk = (rel: string) => {
    const abs = path.join(rootDir, rel);
    let st;
    try {
      st = statSync(abs);
    } catch {
      return;
    }
    if (st.isDirectory()) {
      for (const name of readdirSync(abs)) {
        const child = `${rel}/${name}`;
        // 入らないフォルダー（.next・node_modules など）には降りない
        if (name.startsWith(".") || name === "node_modules") continue;
        walk(child);
      }
    } else if (st.isFile() && isSourcePath(rel)) {
      files.push({ path: rel, content: readFileSync(abs) });
    }
  };
  for (const r of SOURCE_ROOTS) walk(r);
  return files;
}

/** git の ref（例：origin/main）の中身から同じ集まりを作る */
export function collectFromGit(ref: string, cwd = process.cwd()): SourceFile[] {
  const list = execFileSync("git", ["ls-tree", "-r", "-z", "--name-only", ref, "--", ...SOURCE_ROOTS], {
    cwd,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  })
    .split("\0")
    .filter((p) => p && isSourcePath(p));
  if (list.length === 0) return [];
  // まとめて読む（1 ファイルずつ git show を呼ぶと遅いため）
  const out = execFileSync("git", ["cat-file", "--batch"], {
    cwd,
    input: list.map((p) => `${ref}:${p}`).join("\n") + "\n",
    maxBuffer: 256 * 1024 * 1024,
  });
  const files: SourceFile[] = [];
  let pos = 0;
  for (const p of list) {
    const nl = out.indexOf(0x0a, pos);
    const header = out.subarray(pos, nl).toString("utf8"); // "<sha> blob <size>"
    const size = Number(header.split(" ")[2]);
    if (!Number.isFinite(size)) throw new Error(`git cat-file の読み取りに失敗：${p}`);
    files.push({ path: p, content: out.subarray(nl + 1, nl + 1 + size) });
    pos = nl + 1 + size + 1; // 中身のあとの改行を飛ばす
  }
  return files;
}
