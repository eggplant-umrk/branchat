"use client";

// ブラウザ用の Supabase クライアント（1つだけ作って使い回す）。
// 注意：ビルド時のプリレンダーでは環境変数が無いことがあるので、
// 描画中ではなく useEffect やイベントの中で呼ぶこと。

import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/types/database";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL, assertSupabaseEnv } from "./env";

export type TypedSupabaseClient = SupabaseClient<Database>;

let client: TypedSupabaseClient | null = null;

export function createClient(): TypedSupabaseClient {
  if (client) return client;
  assertSupabaseEnv();
  client = createBrowserClient<Database>(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
  return client;
}
