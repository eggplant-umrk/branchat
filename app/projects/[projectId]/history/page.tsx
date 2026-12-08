import { Suspense } from "react";
import { HistoryScreen } from "@/components/history/HistoryScreen";

// 決まったこと全体の変わった記録（第7周、担当 HA）
// projectId はクライアント側で useParams() から読む
export default function ProjectHistoryPage() {
  return (
    <Suspense fallback={<p className="p-6 text-sm text-slate-500">読み込み中…</p>}>
      <HistoryScreen />
    </Suspense>
  );
}
