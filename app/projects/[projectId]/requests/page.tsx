import { Suspense } from "react";
import { RequestsScreen } from "@/components/requests/RequestsScreen";

// 反映のお願いの一覧（第7周 PB）
// projectId はクライアント側で useParams() から読む
export default function RequestsPage() {
  return (
    <Suspense fallback={<p className="p-6 text-sm text-slate-500">読み込み中…</p>}>
      <RequestsScreen />
    </Suspense>
  );
}
