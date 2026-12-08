// AI セッションから書き込む口（/api/agent/...）を、ローカルの Supabase（Docker）と組み立て済みのサーバーで確かめる
// 使い方：npm run build のあと `npx next start -p 3300` を立てて、node tests/walkthrough/agent-api-check.mjs
// トークンの値は表示しない（先頭だけ）
import { createClient } from "@supabase/supabase-js";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
const BASE = process.env.AGENT_CHECK_BASE ?? "http://127.0.0.1:3300";
const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: false },
});

const out = {};
const { error: loginError } = await supabase.auth.signInWithPassword({
  email: "alice@example.com",
  password: process.env.SEED_PASSWORD || "seed-password-local-only",
});
if (loginError) throw loginError;

const { data: project } = await supabase.from("projects").select("id").eq("name", "シード：新サービスの立ち上げ").single();
const { data: issued, error: issueError } = await supabase.rpc("issue_agent_token", {
  p_project_id: project.id,
  p_name: "確かめ用",
});
if (issueError) throw issueError;
const token = issued.token;
out["発行したトークンの形"] = /^bca_[0-9a-f]{64}$/.test(token) ? "bca_ + 64 文字（値は出さない）" : "形が違う";

// 列の権限：ハッシュの列は select * でも読めない
const star = await supabase.from("agent_tokens").select("*").limit(1);
out["select * はハッシュの列のために弾かれる"] = Boolean(star.error);
const hash = await supabase.from("agent_tokens").select("token_hash").limit(1);
out["token_hash を名指しでも読めない"] = Boolean(hash.error);

const call = async (method, path, body, auth = token) => {
  const res = await fetch(BASE + path, {
    method,
    headers: { "content-type": "application/json", ...(auth ? { authorization: `Bearer ${auth}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try {
    json = await res.json();
  } catch {}
  return { status: res.status, json };
};

const ctx = await call("GET", "/api/agent/context");
out["context"] = `${ctx.status}（main の項目 ${ctx.json?.main_items?.length ?? ctx.json?.items?.length ?? "?"} 件）`;

const br = await call("POST", "/api/agent/branches", { title: "AI セッションからの相談", body: "最初のメッセージ" });
out["ブランチを作る"] = br.status;
const branchId = br.json?.branch_id;

const msg = await call("POST", "/api/agent/messages", { branchId, body: "見積もりは済んだ" });
out["メッセージを送る"] = msg.status;

const draft = await call("POST", "/api/agent/merge-drafts", {
  branchId,
  items: [{ op: "add", kind: "decision", title: "月額 1000 円にする" }],
});
out["下書きに足す"] = `${draft.status}（${JSON.stringify(draft.json)}）`;

const noAuth = await call("GET", "/api/agent/context", null, null);
out["トークン無し"] = `${noAuth.status} ${noAuth.json?.error ?? ""}`;
const wrong = await call("GET", "/api/agent/context", null, "bca_" + "0".repeat(64));
out["でたらめのトークン"] = `${wrong.status} ${wrong.json?.error ?? ""}`;

// anon から マージ・main の直接の変更はできない
const anon = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: false },
});
const anonMerge = await anon.rpc("merge_merge_request", { p_merge_request_id: draft.json?.merge_request_id });
out["anon からマージ"] = anonMerge.error ? `弾かれた（${anonMerge.error.code}）` : "通ってしまった";
const anonPrivate = await anon.schema("private").rpc("agent_use_token", { p_token_hash: "x", p_kind: "x", p_limit: 1 });
out["private の関数を外から呼ぶ"] = anonPrivate.error ? `呼べない（${anonPrivate.error.code ?? anonPrivate.error.message}）` : "呼べてしまった";

// 取り消すと使えない
const { data: list } = await supabase.from("agent_tokens").select("id, name").eq("name", "確かめ用");
await supabase.rpc("revoke_agent_token", { p_token_id: list[0].id });
const revoked = await call("GET", "/api/agent/context");
out["取り消したあと"] = `${revoked.status} ${revoked.json?.error ?? ""}`;

console.log(JSON.stringify(out, null, 1));
