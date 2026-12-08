import "server-only";

// AI セッションの書き込む口で使う Supabase クライアント。
// service role キーは使わず、公開してよいキー（anon / publishable）で、ログインしていない状態のまま RPC を呼ぶ。
// 守りはデータベースの側（トークンのハッシュから project を決める security definer の RPC）にある。
// cookie も読まない（AI セッションは Authorization: Bearer で来るため）。

import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/types/database";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL, assertSupabaseEnv } from "@/lib/supabase/env";

export function createAgentSupabase() {
  assertSupabaseEnv();
  return createClient<Database>(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
