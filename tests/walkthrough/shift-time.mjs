// 画面で作れない「何日も前の発言」を作るためだけに、ローカル DB の時刻をずらす。
// 使い方：node tests/walkthrough/shift-time.mjs <branchId> <何日前>
import { config } from "dotenv";
import { createClient } from "@supabase/supabase-js";
config({ path: ".env.local", quiet: true });
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(url ?? "")) throw new Error("ローカルの DB ではないので止めます");
const db = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const [branchId, daysStr] = process.argv.slice(2);
const at = new Date(Date.now() - Number(daysStr) * 86400000 - 3600000).toISOString();
const m = await db.from("messages").update({ created_at: at }).eq("branch_id", branchId).select("id");
if (m.error) throw m.error;
const b = await db.from("branches").update({ created_at: at, last_message_at: at }).eq("id", branchId).select("id,last_message_at");
if (b.error) throw b.error;
console.log("ずらした発言", m.data.length, "件／ブランチ", b.data);
