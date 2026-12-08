import "server-only";

// service role のクライアント。RLS を通らないので、使う場所はサーバー側の決まった処理だけにする。
// キーは SUPABASE_SERVICE_ROLE_KEY（NEXT_PUBLIC_ を付けない）。今回の画面では使っていない。

import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/types/database";
import { SUPABASE_URL } from "./env";

export function createAdminClient() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!SUPABASE_URL || !key) {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY または NEXT_PUBLIC_SUPABASE_URL が設定されていません。");
  }
  return createClient<Database>(SUPABASE_URL, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
