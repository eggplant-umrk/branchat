import { Suspense } from "react";
import { BranchScreen } from "@/components/branch/BranchScreen";

// 担当④：ブランチ画面（リアルタイムのチャット）
// projectId・branchId はクライアント側で useParams() から読む
export default function BranchPage() {
  return (
    <Suspense fallback={<p className="p-6 text-sm text-slate-500">読み込み中…</p>}>
      <BranchScreen />
    </Suspense>
  );
}
