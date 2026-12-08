-- migration 20261129000034_branch_reads.sql を打ち消す SQL（戻すときだけ、手で流す。ふだんは流さない）
-- 0034 は関数 2 つと表 public.branch_reads を足しただけなので、それを外せば 0034 の前と同じになる。ほかの表・列・データには触れない。
-- 消えるのは「どこまで読んだか」の時刻だけ（発言・話し合い・決まったことは消えない）。
-- 流し方（クラウド）：Supabase のダッシュボードの SQL Editor に貼って流す。
-- そのあと migration の記録からも外す：npx supabase migration repair --status reverted 20261129000034 --linked
-- 先に、画面（components/project/useProjectData.ts・components/branch/useBranchMessages.ts）を戻しておくこと
-- （関数が無くても画面は使えて印が出ないだけだが、呼ぶたびに 404 が記録に残る）
drop function if exists public.branch_unread_counts(uuid);
drop function if exists public.mark_branch_read(uuid);
drop table if exists public.branch_reads;
