import type { Metadata } from "next";
import { DemoEntry } from "@/components/demo/DemoEntry";

// 「デモで入る」の入口：匿名ログイン → その人専用のデモのプロジェクトを作る → プロジェクトの画面へ
export const metadata: Metadata = {
  title: "デモで入る：branchat",
};

export default function DemoPage() {
  return <DemoEntry />;
}
