// 動作確認用のシードデータを入れる（ローカルの Supabase 向け）。
//   npm run seed
// .env.local の NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY を使う。
// ユーザーは auth.users に直接入れず、管理 API（auth.admin.createUser）で作る。
// 何度流しても同じ状態になる（同じ名前のプロジェクトは作り直す）。
//
// シード用ユーザー（ローカルの確認専用。本番では使わない）
//   alice@example.com / bob@example.com
//   パスワードは環境変数 SEED_PASSWORD、無ければ scripts/seed-constants.ts の既定値

import { config as loadEnv } from "dotenv";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "../lib/types/database";
import {
  SEED_BRANCH_STANDALONE,
  SEED_BRANCH_WITH_PARENT,
  SEED_PROJECT_NAME,
  SEED_USERS,
  seedPassword,
} from "./seed-constants";

loadEnv({ path: ".env.local", quiet: true });

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
// dotenv を読んだ後に取る（SEED_PASSWORD を .env.local に書いた場合も効くように）
const password = seedPassword();

if (!url || !serviceKey) {
  console.error("NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY を .env.local に書いてください。");
  process.exit(1);
}

// 誤って本番に流さないための守り（ローカル以外は SEED_ALLOW_REMOTE=true が要る）
const isLocal = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?/.test(url);
if (!isLocal && process.env.SEED_ALLOW_REMOTE !== "true") {
  console.error(`ローカル以外（${new URL(url).host}）には流しません。流すなら SEED_ALLOW_REMOTE=true を付けてください。`);
  process.exit(1);
}

const admin = createClient<Database>(url, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

type SeedUser = { email: string; displayName: string };
const USERS: SeedUser[] = [...SEED_USERS];

async function ensureUser(u: SeedUser): Promise<string> {
  const { data: list, error: listError } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (listError) throw listError;
  const existing = list.users.find((x) => x.email?.toLowerCase() === u.email);
  if (existing) {
    // パスワードと表示名をそろえ直す
    const { error } = await admin.auth.admin.updateUserById(existing.id, {
      password,
      user_metadata: { display_name: u.displayName },
    });
    if (error) throw error;
    await admin.from("profiles").update({ display_name: u.displayName }).eq("id", existing.id);
    return existing.id;
  }
  const { data, error } = await admin.auth.admin.createUser({
    email: u.email,
    password,
    email_confirm: true,
    user_metadata: { display_name: u.displayName },
  });
  if (error || !data.user) throw error ?? new Error("ユーザーを作れませんでした");
  return data.user.id;
}

function must<T>(result: { data: T; error: { message: string } | null }, what: string): NonNullable<T> {
  if (result.error || result.data === null || result.data === undefined) {
    throw new Error(`${what}に失敗しました：${result.error?.message ?? "データがありません"}`);
  }
  return result.data as NonNullable<T>;
}

async function main() {
  const [aliceId, bobId] = await Promise.all(USERS.map(ensureUser));
  console.log("ユーザー：alice, bob を用意しました");

  // 同じ名前のシード用プロジェクトは作り直す（関連データは cascade で消える）
  await admin.from("projects").delete().eq("name", SEED_PROJECT_NAME).eq("created_by", aliceId);

  // alice が作る → トリガーで alice が owner になる
  const project = must(
    await admin.from("projects").insert({ name: SEED_PROJECT_NAME, created_by: aliceId }).select().single(),
    "プロジェクトの作成",
  );
  must(
    await admin.from("project_members").insert({ project_id: project.id, user_id: bobId, role: "member" }).select(),
    "bob の追加",
  );

  const today = new Date();
  const addDays = (n: number) => new Date(today.getTime() + n * 86400000).toISOString().slice(0, 10);

  const items = must(
    await admin
      .from("main_items")
      .insert([
        {
          project_id: project.id,
          kind: "decision",
          title: "対象は社内の議事録を使うチームにする",
          body: "最初の利用者は社内の2チーム。",
        },
        {
          project_id: project.id,
          kind: "task",
          title: "料金プランの案を作る",
          body: "無料枠と有料プランの境目を決める。",
          assignee_id: bobId,
          due_date: addDays(7),
          ball_holder_id: bobId,
        },
        {
          project_id: project.id,
          kind: "pending",
          title: "ロゴの方向性",
          body: "デザイナーの返事待ち。",
          ball_holder_id: aliceId,
          next_review_date: addDays(3),
        },
        {
          project_id: project.id,
          kind: "task",
          title: "ドメインを取る",
          status: "done",
          assignee_id: aliceId,
        },
      ], { defaultToNull: false })
      .select(),
    "main 項目の作成",
  );
  const pricing = items.find((i) => i.title === "料金プランの案を作る")!;

  const branches = must(
    await admin
      .from("branches")
      .insert([
        { project_id: project.id, title: SEED_BRANCH_WITH_PARENT, parent_main_item_id: pricing.id, created_by: aliceId },
        { project_id: project.id, title: SEED_BRANCH_STANDALONE, created_by: bobId },
      ], { defaultToNull: false })
      .select(),
    "ブランチの作成",
  );
  const [pricingBranch, releaseBranch] = branches;

  // created_at をずらして並び順が分かるようにする
  const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60000).toISOString();
  must(
    await admin
      .from("messages")
      .insert([
        { branch_id: pricingBranch.id, user_id: aliceId, body: "無料枠はプロジェクト3つまででどうでしょう？", created_at: at(30) },
        { branch_id: pricingBranch.id, user_id: bobId, body: "3つだと試しにくいかも。5つは？", created_at: at(25) },
        { branch_id: pricingBranch.id, user_id: aliceId, body: "では5つで案を作ってください。", created_at: at(20) },
        { branch_id: releaseBranch.id, user_id: bobId, body: "リリースは来月の第2週を考えています。", created_at: at(10) },
        { branch_id: releaseBranch.id, user_id: aliceId, body: "了解です。テストの期間は1週間あれば足りますか？", created_at: at(5) },
      ], { defaultToNull: false })
      .select(),
    "メッセージの作成",
  );

  console.log(`プロジェクト「${project.name}」：main 項目 ${items.length} 件、ブランチ ${branches.length} 本、メッセージ 5 件`);
  console.log("ログイン：alice@example.com / bob@example.com（パスワードは SEED_PASSWORD か scripts/seed.ts の既定値）");
}

main().catch((error) => {
  console.error("シードに失敗しました：", error instanceof Error ? error.message : error);
  process.exit(1);
});
