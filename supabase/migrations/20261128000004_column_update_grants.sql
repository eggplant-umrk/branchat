-- branchchat：UPDATE できる列を絞る（レビューで見つかった RLS の穴を塞ぐ）
--
-- RLS の with check は「更新後の行がポリシーを満たすか」しか見ないので、
-- 両方のプロジェクトに入っている人が branches.project_id を書き換えてブランチを別プロジェクトへ移し、
-- 移動先だけのメンバーにメッセージが見えてしまった。created_by・merged_by の書き換え（なりすまし）も同じ。
-- そこで authenticated の UPDATE 権限を、画面で直してよい列だけにする。
-- （トリガーが書く列、たとえば main_items.updated_at は、列の権限が無くても書ける）

-- profiles：表示名だけ
revoke update on public.profiles from authenticated;
grant update (display_name) on public.profiles to authenticated;

-- projects：名前だけ（created_by を変えると projects_select の「作った人」で部外者に見えてしまう）
revoke update on public.projects from authenticated;
grant update (name) on public.projects to authenticated;

-- main_items：中身と状態。project_id は動かせない
revoke update on public.main_items from authenticated;
grant update (
  kind, title, body, assignee_id, due_date, ball_holder_id, next_review_date,
  status, source_branch_id, source_message_id
) on public.main_items to authenticated;

-- branches：題名・状態・親の項目。project_id・created_by・origin は動かせない
revoke update on public.branches from authenticated;
grant update (title, state, parent_main_item_id) on public.branches to authenticated;

-- merge_requests：状態だけ（merged_by・merged_at は次の作業で作るマージの RPC が書く）
revoke update on public.merge_requests from authenticated;
grant update (status) on public.merge_requests to authenticated;

-- merge_request_items：中身だけ。merge_request_id は動かせない
revoke update on public.merge_request_items from authenticated;
grant update (
  op, target_main_item_id, kind, title, body, assignee_id, due_date,
  ball_holder_id, next_review_date, source_message_ids
) on public.merge_request_items to authenticated;
