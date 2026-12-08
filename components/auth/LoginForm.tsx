"use client";

// ログインと新規登録（同じ画面で切り替える）
import { useState, useSyncExternalStore, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { toJapaneseError } from "@/lib/supabase/hooks";
import { Logo } from "@/components/site/Logo";

type Mode = "login" | "signup";

// React が画面に取り付いたか（サーバーの描画では false、ブラウザでは true）。
// 取り付く前に押すと、ブラウザが素のフォーム送信をして /login? に戻ってしまうため、それまでは押せないようにする
const noopSubscribe = () => () => {};
function useHydrated(): boolean {
  return useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
}

/** ?next= は同じサイト内のパスだけ受け付ける（外のサイトへ飛ばされないように）。
 *  "/\t/evil.example" のような、解析するとプロトコル相対になる値もあるので、URL として解析して origin を比べる */
function safeNext(next: string | null): string {
  if (!next || !next.startsWith("/")) return "/projects";
  try {
    const url = new URL(next, window.location.origin);
    if (url.origin !== window.location.origin) return "/projects";
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return "/projects";
  }
}

export function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const hydrated = useHydrated();
  // window を使うので、描画中ではなく送信のときに safeNext を通す
  const nextParam = searchParams.get("next");

  const [mode, setMode] = useState<Mode>("login");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  function switchMode(nextMode: Mode) {
    setMode(nextMode);
    setError(null);
    setNotice(null);
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (mode === "signup" && displayName.trim() === "") {
      setError("表示名を入れてください。");
      return;
    }
    if (password.length < 6) {
      setError("パスワードは 6 文字以上にしてください。");
      return;
    }

    setSubmitting(true);
    try {
      const supabase = createClient();
      if (mode === "login") {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (signInError) {
          setError(toJapaneseError(signInError));
          return;
        }
      } else {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { data: { display_name: displayName.trim() } },
        });
        if (signUpError) {
          setError(toJapaneseError(signUpError));
          return;
        }
        if (!data.session) {
          // メールの確認が必要な設定のとき
          setNotice("確認のメールを送りました。メールのリンクを開いてからログインしてください。");
          setMode("login");
          return;
        }
      }
      router.replace(safeNext(nextParam));
      router.refresh();
    } catch (err) {
      setError(toJapaneseError(err instanceof Error ? err : null));
    } finally {
      setSubmitting(false);
    }
  }

  const isLogin = mode === "login";

  return (
    <div className="w-full max-w-sm rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
      <h1 className="text-xl">
        <Logo size={26} />
      </h1>
      <p className="mt-1 text-sm text-slate-500">
        {isLogin ? "メールアドレスとパスワードでログインします。" : "新しくアカウントを作ります。"}
      </p>

      <div className="mt-4 grid grid-cols-2 rounded-md border border-slate-300 p-1 text-sm">
        <button
          type="button"
          onClick={() => switchMode("login")}
          className={`rounded px-3 py-1.5 ${isLogin ? "bg-indigo-600 text-white" : "text-slate-700 hover:bg-slate-100"}`}
        >
          ログイン
        </button>
        <button
          type="button"
          onClick={() => switchMode("signup")}
          className={`rounded px-3 py-1.5 ${!isLogin ? "bg-indigo-600 text-white" : "text-slate-700 hover:bg-slate-100"}`}
        >
          新規登録
        </button>
      </div>

      <form onSubmit={handleSubmit} className="mt-4 space-y-3">
        {!isLogin && (
          <label className="block">
            <span className="text-sm text-slate-700">表示名</span>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              required
              maxLength={50}
              autoComplete="nickname"
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
            />
          </label>
        )}
        <label className="block">
          <span className="text-sm text-slate-700">メールアドレス</span>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoComplete="email"
            className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
          />
        </label>
        <label className="block">
          <span className="text-sm text-slate-700">パスワード</span>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={6}
            autoComplete={isLogin ? "current-password" : "new-password"}
            className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
          />
        </label>

        {error && (
          <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="rounded-md bg-indigo-50 px-3 py-2 text-sm text-indigo-700">
            {notice}
          </p>
        )}

        <button
          type="submit"
          disabled={submitting || !hydrated}
          className="w-full rounded-md bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
        >
          {submitting ? "送信中…" : isLogin ? "ログイン" : "登録してはじめる"}
        </button>
      </form>
    </div>
  );
}
