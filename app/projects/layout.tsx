import { DemoBanner } from "@/components/demo/DemoBanner";

// /projects の下の画面すべてに共通：デモの人にだけ「デモです」の札を出す（各画面の部品には手を入れない）
export default function ProjectsLayout({ children }: LayoutProps<"/projects">) {
  return (
    <>
      <DemoBanner />
      {children}
    </>
  );
}
