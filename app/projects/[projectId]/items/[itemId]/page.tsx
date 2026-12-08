import { Suspense } from "react";
import { ItemHistoryScreen } from "@/components/merge/ItemHistoryScreen";

// 担当A：main 項目の中身と変更履歴
// projectId・itemId はクライアント側で useParams() から読む
export default function ItemPage() {
  return (
    <Suspense fallback={<p className="p-6 text-sm text-slate-500">読み込み中…</p>}>
      <ItemHistoryScreen />
    </Suspense>
  );
}
