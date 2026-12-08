import type { Metadata } from "next";
import { Landing } from "@/components/landing/Landing";
import { HERO_DESCRIPTION } from "@/components/landing/copy";

// 最初の画面：ログインしていない人に「何のプロダクトか」を見せる。
// ログインしている人（デモの人も）は proxy（lib/supabase/proxy.ts）がプロジェクト一覧へ回す。
export const metadata: Metadata = {
  title: "branchat：決まったことが、流れて消えない",
  description: HERO_DESCRIPTION,
};

export default function Home() {
  return <Landing />;
}
