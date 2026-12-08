// 画面で作れない「何日も前から待たせている保留」を作るためだけに、ローカル DB の main 項目の updated_at をずらす。
// updated_at は更新のトリガーで今の時刻に戻るので、ローカルの DB コンテナの psql で、このトランザクションの中だけトリガーを止める。
// 使い方：node tests/walkthrough/c2-shift-item.mjs <mainItemId> <何日前>
import { execFileSync } from "node:child_process";
const [id, daysStr] = process.argv.slice(2);
if (!/^[0-9a-f-]{36}$/.test(id ?? "") || !/^\d+$/.test(daysStr ?? "")) throw new Error("引数が違います");
const sql = `begin; set local session_replication_role = replica;
update public.main_items set updated_at = now() - interval '${Number(daysStr)} days' - interval '1 hour' where id = '${id}' returning title, updated_at;
commit;`;
const out = execFileSync("docker", ["exec", "-i", "supabase_db_branchchat", "psql", "-U", "postgres", "-At", "-c", sql], { encoding: "utf8" });
console.log("ずらした項目", out.trim().replace(/\n/g, " "));
