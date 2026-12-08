// Docker 無しで migrations と RLS テストを流す（PGlite = WebAssembly の Postgres）。
//   npm run db:test:pglite
// 1. Supabase の最小の代用品（ロール・auth・publication）を作る
// 2. supabase/migrations/*.sql を順に流す（ここで落ちたら migrations の書き間違い）
// 3. supabase/tests/database/*.test.sql を、pgTAP の代用品で流す
// 本物の確認は supabase start の上で npm run db:test。

import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
// SUPABASE_DIR：migrations と tests を読むフォルダ（既定は ./supabase）。テストの効き目を確かめるときに差し替える
const supabaseDir = process.env.SUPABASE_DIR ?? join(root, "supabase");
const read = (p) =>
  readFileSync(p.startsWith("supabase/") ? join(supabaseDir, p.slice("supabase/".length)) : join(root, p), "utf8");

async function freshDb() {
  const db = new PGlite();
  await db.exec(read("tests/sql-pglite/supabase-shim.sql"));
  const migrations = readdirSync(join(supabaseDir, "migrations")).filter((f) => f.endsWith(".sql")).sort();
  for (const file of migrations) {
    try {
      await db.exec(read(`supabase/migrations/${file}`));
    } catch (error) {
      throw new Error(`migration ${file} で失敗：${error.message}`);
    }
  }
  await db.exec(read("tests/sql-pglite/pgtap-shim.sql"));
  // テストからは plan / is などを修飾なしで呼ぶので、search_path に tap を足す
  await db.exec("alter database template1 set search_path = public, tap, extensions;");
  return { db, migrations };
}

let failed = 0;
let passed = 0;

const { db: first, migrations } = await freshDb();
console.log(`migrations：${migrations.length} 本とも流れた（${migrations.join(", ")}）`);
await first.close();

const tests = readdirSync(join(supabaseDir, "tests/database")).filter((f) => f.endsWith(".test.sql")).sort();
for (const file of tests) {
  const { db } = await freshDb();
  let sql = read(`supabase/tests/database/${file}`);
  // pgTAP の拡張は無いので外す。最後の rollback は結果を読んでから行う
  sql = sql.replace(/create extension if not exists pgtap[^;]*;/i, "");
  sql = sql.replace(/\brollback;\s*$/i, "");
  await db.exec("set search_path = public, tap, extensions;");
  try {
    await db.exec(sql);
  } catch (error) {
    console.log(`\n✗ ${file}：途中で止まった：${error.message}`);
    failed += 1;
    await db.close();
    continue;
  }
  await db.exec("reset role; select set_config('request.jwt.claims', '', true);");
  const { rows } = await db.query("select n, ok, description, detail from tap.results order by n");
  await db.exec("rollback;");
  console.log(`\n${file}`);
  for (const r of rows) {
    if (r.ok) passed += 1;
    else failed += 1;
    console.log(`  ${r.ok ? "ok    " : "NG    "} ${r.n}. ${r.description}${r.detail ? `  （${r.detail}）` : ""}`);
  }
  await db.close();
}

console.log(`\n合計：OK ${passed} / NG ${failed}`);
// process.exit() だと Windows で PGlite の後始末中に Node が落ちて出力が消えるので、exitCode で終える
process.exitCode = failed > 0 ? 1 : 0;
