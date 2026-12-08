import { Suspense } from "react";
import { MergeScreen } from "@/components/merge/MergeScreen";

// 担当A：マージ依頼の画面
// projectId・branchId はクライアント側で useParams() から読む
export default function MergePage() {
  return (
    <Suspense fallback={<p className="p-6 text-sm text-slate-500">読み込み中…</p>}>
      <MergeScreen />
    </Suspense>
  );
}
