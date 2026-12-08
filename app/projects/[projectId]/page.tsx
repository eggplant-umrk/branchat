import { Suspense } from "react";
import { ProjectScreen } from "@/components/project/ProjectScreen";

// 担当③：プロジェクト画面（左に main、右にブランチ一覧）
// projectId はクライアント側で useParams() から読む
export default function ProjectPage() {
  return (
    <Suspense fallback={<p className="p-6 text-sm text-slate-500">読み込み中…</p>}>
      <ProjectScreen />
    </Suspense>
  );
}
