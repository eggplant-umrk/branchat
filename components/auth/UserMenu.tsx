"use client";

// ヘッダーの右端に置く：表示名とログアウト。
// ③④もこの部品をヘッダーに置く。props は変えないこと。
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { toJapaneseError, useUser } from "@/lib/supabase/hooks";
import { TourHelp } from "@/components/tour/TourHelp";
import { useWordMode } from "@/lib/useWords";
import { PerspectiveSwitch } from "@/components/demo/PerspectiveSwitch";
import { clearDemoSessions } from "@/components/demo/demoSessions";
import { markWordModeChosen } from "@/components/demo/demoWordMode";
import { withYou } from "@/components/demo/youMark";

type ProfileState =
  | { userId: string; status: "ok"; name: string }
  | { userId: string; status: "error"; message: string };

export function UserMenu() {
  const router = useRouter();
  const user = useUser();
  const [profile, setProfile] = useState<ProfileState | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const [wordMode, setWordMode] = useWordMode();

  // メニューの外を押す・Esc で閉じる
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  useEffect(() => {
    if (!user) return;
    let active = true;
    const supabase = createClient();
    supabase
      .from("profiles")
      .select("display_name")
      .eq("id", user.id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!active) return;
        if (error) {
          setProfile({ userId: user.id, status: "error", message: toJapaneseError(error) });
        } else {
          setProfile({ userId: user.id, status: "ok", name: data?.display_name || user.email || "名前なし" });
        }
      });
    return () => {
      active = false;
    };
  }, [user]);

  async function handleSignOut() {
    setSigningOut(true);
    setSignOutError(null);
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.signOut();
      if (error) {
        setSignOutError(toJapaneseError(error));
        return;
      }
      // デモの視点の切り替えのために覚えたトークンを捨てる（第7周）
      clearDemoSessions();
      router.replace("/login");
      router.refresh();
    } catch (err) {
      setSignOutError(toJapaneseError(err instanceof Error ? err : null));
    } finally {
      setSigningOut(false);
    }
  }

  if (user === undefined) {
    return <span className="text-sm text-slate-500">読み込み中…</span>;
  }
  if (user === null) {
    return (
      <Link href="/login" className="text-sm text-indigo-600 hover:underline">
        ログイン
      </Link>
    );
  }

  const current = profile && profile.userId === user.id ? profile : null;
  let label: string;
  if (!current) label = "読み込み中…";
  // デモの人は「営業（あなた）」のように、自分だと分かる印を付ける（表示名は役割の名前だけ。0031）
  else if (current.status === "ok") label = withYou(current.name, user.is_anonymous === true);
  else label = user.email ?? "名前を読めませんでした";

  return (
    <div className="flex flex-wrap items-center justify-end gap-x-1.5 gap-y-1 sm:flex-nowrap sm:gap-3">
      {/* デモの「視点：営業 ⇄ PM」（営業・PTA のデモで、2 人目を用意できたときだけ出る。第7周） */}
      {user.is_anonymous === true && <PerspectiveSwitch userId={user.id} />}
      {/* 使い方の「？」と案内の吹き出し（どの画面のヘッダーにも出る） */}
      <TourHelp isDemo={user.is_anonymous === true} userId={user.id} />
      {/* 表示名を押すと開くメニュー。中は言葉の切り替えの 1 行だけ（エンジニアモード。第7周） */}
      <div ref={menuRef} className="relative">
        <button
          type="button"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          aria-label="アカウントのメニュー"
          title={current?.status === "error" ? current.message : label}
          onClick={() => setMenuOpen((v) => !v)}
          className="flex h-11 min-w-11 items-center justify-center gap-0.5 rounded-md border border-slate-300 px-1 py-1 text-sm text-slate-900 hover:bg-slate-100 sm:h-auto sm:min-w-0 sm:gap-1 sm:border-0 sm:px-1.5"
        >
          {/* 狭い画面では名前の代わりに人の形の印（押すと名前とエンジニアモードのメニューが出ると分かるように。第8周 F12） */}
          <svg
            aria-hidden="true"
            viewBox="0 0 20 20"
            fill="currentColor"
            className="h-5 w-5 text-slate-600 sm:hidden"
          >
            <path d="M10 10a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8a7 7 0 0 1 14 0v.5a.5.5 0 0 1-.5.5h-13a.5.5 0 0 1-.5-.5V18Z" />
          </svg>
          <span className="hidden max-w-[12rem] truncate sm:inline">{label}</span>
          <span aria-hidden="true" className="text-[10px] text-slate-500 sm:text-xs">
            ▾
          </span>
        </button>
        {menuOpen && (
          <div
            role="menu"
            aria-label="アカウントのメニュー"
            className="absolute right-0 z-50 mt-1 w-64 rounded-lg border border-slate-200 bg-white p-1 shadow-lg"
          >
            <p className="truncate px-3 py-1.5 text-xs text-slate-500 sm:hidden">表示名：{label}</p>
            <button
              type="button"
              role="menuitemcheckbox"
              aria-checked={wordMode === "engineer"}
              onClick={() => {
                setWordMode(wordMode === "engineer" ? "plain" : "engineer");
                // 人が選んだので、これからはデモの場面（dev は最初からエンジニアモード）で変えない
                markWordModeChosen();
                setMenuOpen(false);
              }}
              className="flex w-full items-start gap-2 rounded-md px-3 py-2 text-left text-sm text-slate-900 hover:bg-slate-100"
            >
              <span aria-hidden="true" className="w-4 shrink-0 text-indigo-600">
                {wordMode === "engineer" ? "✓" : ""}
              </span>
              <span>
                エンジニアモード
                <span className="block text-xs text-slate-500">git の言葉（main・ブランチ・PR）で表示</span>
              </span>
            </button>
          </div>
        )}
      </div>
      <button
        type="button"
        onClick={handleSignOut}
        disabled={signingOut}
        className="h-11 shrink-0 whitespace-nowrap rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-700 hover:bg-slate-100 disabled:opacity-50 sm:h-auto sm:px-2.5 sm:text-sm"
      >
        {signingOut ? "ログアウト中…" : "ログアウト"}
      </button>
      {signOutError && (
        <span role="alert" className="text-xs text-red-700">
          {signOutError}
        </span>
      )}
    </div>
  );
}
