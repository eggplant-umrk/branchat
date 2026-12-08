import { Suspense } from "react";
import { LoginForm } from "@/components/auth/LoginForm";

// 担当②：ログイン画面
export default function LoginPage() {
  return (
    <main className="flex flex-1 items-center justify-center p-6">
      <Suspense fallback={<p className="text-sm text-slate-500">読み込み中…</p>}>
        <LoginForm />
      </Suspense>
    </main>
  );
}
