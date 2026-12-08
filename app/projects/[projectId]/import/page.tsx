import { Suspense } from "react";
import { MeetingImportScreen } from "@/components/meeting/MeetingImportScreen";

// もとの議事録の取り込みの画面。いまはプロジェクト画面（「新しい話し合い」の中の「議事録を貼る」）へ移すだけ
// projectId はクライアント側で useParams() から読む
export default function MeetingImportPage() {
  return (
    <Suspense fallback={<p className="p-6 text-sm text-slate-500">プロジェクト画面へ移動しています…</p>}>
      <MeetingImportScreen />
    </Suspense>
  );
}
