// AI の下書き（議事録 → 候補）の外れを数える台本。本物の指示文（lib/ai/draft.ts）で Gemini を呼ぶ。
// Claude は呼ばない（Gemini の provider を直接作る。AI_FALLBACK も見ない）。
//
//   npx tsx tests/eval/draft-eval.ts --label before --runs 3            … 5 場面 × 3 回 Gemini を呼んで数える
//   npx tsx tests/eval/draft-eval.ts --label before --rescore           … 保存した生の出力を、今の受け取る側で数え直す（AI は呼ばない）
//   npx tsx tests/eval/draft-eval.ts --dry                              … 呼ばずに、指示文の長さだけ出す
//   オプション：--scene sales（場面を絞る）、--out <dir>（生の出力の置き場。既定は OS の一時フォルダ）
//
// キーは EVAL_ENV_FILE（既定はリポジトリ直下の .env.local）の GEMINI_API_KEY・GEMINI_MODEL を読む。値は表示しない。
// 生の出力（AI の文）は --out の下にだけ置く。リポジトリには入れない。
// 呼んだ回数を --out の calls.json に足していき、EVAL_MAX_CALLS（既定 40）を超える呼び出しはしない。

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import type { DraftItem } from "@/lib/ai/contracts";
import { EVAL_AUTHOR, EVAL_MEMBERS, EVAL_SCENES, EVAL_TODAY, type EvalScene } from "./scenes";
import { scoreRun, type Miss } from "./score";

// "server-only" は Next.js の外で読むと例外を投げるので、この台本の中だけ空のモジュールに差し替える
const nodeRequire = createRequire(__filename);
const serverOnlyPath = nodeRequire.resolve("server-only");
nodeRequire.cache[serverOnlyPath] = { id: serverOnlyPath, filename: serverOnlyPath, loaded: true, exports: {} } as NodeJS.Module;

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const flag = (name: string) => process.argv.includes(`--${name}`);

/** .env.local から必要な項目だけを読む（値は表示しない） */
function loadEnv(file: string) {
  if (!existsSync(file)) throw new Error(`キーのファイルがありません：${file}`);
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*(GEMINI_API_KEY|GEMINI_MODEL)\s*=\s*(.*)\s*$/);
    if (m) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  process.env.AI_PROVIDER = "gemini";
  delete process.env.AI_FALLBACK;
  delete process.env.ANTHROPIC_API_KEY;
}

function sceneMessages(scene: EvalScene) {
  return [{ id: `msg-${scene.id}`, body: scene.minutes, author: EVAL_AUTHOR }];
}

async function main() {
  const label = arg("label") ?? "run";
  const runs = Number(arg("runs") ?? "3");
  const only = arg("scene");
  const outRoot = path.resolve(arg("out") ?? path.join(tmpdir(), "branchchat-prompt-eval"));
  const outDir = path.join(outRoot, label);
  const scenes = EVAL_SCENES.filter((s) => !only || s.id === only);
  const draft = await import("@/lib/ai/draft");

  if (flag("dry")) {
    for (const s of scenes) {
      const prompt = draft.buildMeetingPrompt(s.branchTitle, s.mainItems, sceneMessages(s), { today: EVAL_TODAY, members: EVAL_MEMBERS });
      console.log(`${s.label}：指示文 ${draft.MEETING_CANDIDATES_SYSTEM.length} 文字、入力 ${prompt.length} 文字`);
    }
    return;
  }

  mkdirSync(outDir, { recursive: true });
  const rescore = flag("rescore");
  let generate: ((s: EvalScene) => Promise<unknown>) | undefined;

  if (!rescore) {
    loadEnv(process.env.EVAL_ENV_FILE ?? path.resolve(".env.local"));
    const callsFile = path.join(outRoot, "calls.json");
    const used = existsSync(callsFile) ? Number(JSON.parse(readFileSync(callsFile, "utf8")).count ?? 0) : 0;
    const max = Number(process.env.EVAL_MAX_CALLS ?? "40");
    const need = scenes.length * runs;
    if (used + need > max) throw new Error(`呼び出しの上限を超えます（これまで ${used} 回、今回 ${need} 回、上限 ${max} 回）`);

    const { getProvider } = await import("@/lib/ai/index");
    const gemini = getProvider("gemini");
    console.log(`Gemini（${gemini.model}）を ${need} 回呼びます（これまで ${used} 回）`);
    let count = used;
    generate = async (s) => {
      count += 1;
      writeFileSync(callsFile, JSON.stringify({ count }));
      const result = await gemini.generateJson<{ candidates?: unknown }>({
        system: draft.MEETING_CANDIDATES_SYSTEM,
        prompt: draft.buildMeetingPrompt(s.branchTitle, s.mainItems, sceneMessages(s), { today: EVAL_TODAY, members: EVAL_MEMBERS }),
        schema: draft.MEETING_CANDIDATES_SCHEMA,
        temperature: 0.2,
        maxOutputTokens: 8192,
      });
      return result.data?.candidates;
    };
  }

  const summary: { scene: string; run: number; items: number; misses: Miss[] }[] = [];
  for (const s of scenes) {
    for (let run = 1; run <= runs; run++) {
      const rawFile = path.join(outDir, `${s.id}-${run}.json`);
      let raw: unknown;
      if (generate) {
        try {
          raw = await generate(s);
        } catch (error) {
          console.log(`${s.label} ${run} 回目：呼び出しに失敗（${error instanceof Error ? error.message : "不明"}）`);
          continue;
        }
        writeFileSync(rawFile, JSON.stringify(raw, null, 2));
      } else {
        if (!existsSync(rawFile)) continue;
        raw = JSON.parse(readFileSync(rawFile, "utf8"));
      }
      const messages = sceneMessages(s);
      const refs = draft.buildRefTable(messages, s.mainItems, EVAL_MEMBERS);
      const items: DraftItem[] = draft.sanitizeDraftItems(raw, refs, { today: EVAL_TODAY, members: EVAL_MEMBERS });
      const misses = scoreRun(s, items, EVAL_MEMBERS);
      summary.push({ scene: s.id, run, items: items.length, misses });
      console.log(`${s.label} ${run} 回目：項目 ${items.length}、外れ ${misses.length}`);
      for (const m of misses) console.log(`  - ${m.kind}：${m.detail}`);
    }
  }

  console.log("\n場面ごとの外れ（合計）");
  let total = 0;
  for (const s of scenes) {
    const rows = summary.filter((r) => r.scene === s.id);
    const n = rows.reduce((a, r) => a + r.misses.length, 0);
    total += n;
    console.log(`| ${s.label} | ${rows.length} 回 | 外れ ${n} |`);
  }
  console.log(`合計 外れ ${total}（${summary.length} 回分）`);
  writeFileSync(path.join(outDir, rescore ? "summary-rescore.json" : "summary.json"), JSON.stringify(summary, null, 2));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
