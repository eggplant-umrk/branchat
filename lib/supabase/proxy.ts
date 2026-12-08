// proxy.ts（旧 middleware）から呼ぶ：セッションの更新と、ログインしていない人の振り分け。
// 本当の守りは RLS。ここは「ログイン画面へ回す」だけの楽観的なチェック。

import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import type { Database } from "@/lib/types/database";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL, hasSupabaseEnv } from "./env";

// ログインしていなくても開けるパス
// "/" は最初の画面（何のプロダクトかの説明）、"/demo" は「デモで入る」の入口（匿名ログインをする）
// "/terms"・"/privacy"・"/contact" は利用規約・プライバシーポリシー・問い合わせ（使い始める前に読めるように）
const PUBLIC_PATHS = ["/login", "/api/ai/health", "/demo", "/terms", "/privacy", "/contact"];

function isPublicPath(pathname: string): boolean {
  if (pathname === "/") return true;
  return PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** API（/api/...）は振り分けない。未ログインなら Route Handler が 401 の JSON を返す（リダイレクトすると fetch が HTML を受け取ってしまう） */
export function isApiPath(pathname: string): boolean {
  return pathname === "/api" || pathname.startsWith("/api/");
}

/** ログイン画面へ回すか */
export function shouldRedirectToLogin(pathname: string, isLoggedIn: boolean): boolean {
  return !isLoggedIn && !isPublicPath(pathname) && !isApiPath(pathname);
}

export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });

  // 接続先が未設定なら何もしない（画面側でエラーを表示する）
  if (!hasSupabaseEnv()) return response;

  const supabase = createServerClient<Database>(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
        for (const [key, value] of Object.entries(headers ?? {})) {
          response.headers.set(key, value);
        }
      },
    },
  });

  // getClaims() でトークンを確かめ、必要なら更新する（この呼び出しを消さないこと）
  const { data } = await supabase.auth.getClaims();
  const isLoggedIn = Boolean(data?.claims?.sub);
  const { pathname } = request.nextUrl;

  if (shouldRedirectToLogin(pathname, isLoggedIn)) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = pathname === "/" ? "" : `?next=${encodeURIComponent(pathname)}`;
    return NextResponse.redirect(url);
  }

  // ログインしている人（デモの人も）は、最初の画面ではなくプロジェクト一覧へ
  if (isLoggedIn && (pathname === "/login" || pathname === "/")) {
    const url = request.nextUrl.clone();
    url.pathname = "/projects";
    url.search = "";
    return NextResponse.redirect(url);
  }

  return response;
}
