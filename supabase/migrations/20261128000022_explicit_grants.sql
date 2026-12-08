-- branchat：表の権限をはっきり書く（リーダー、2026-11-28）
--
-- 新しく作ったクラウドの Supabase のプロジェクトでは、public の表に anon・authenticated の権限が自動では付かない
-- （手元のローカルの Supabase（Docker）や PGlite では、既定の権限で付いていた）。そのため公開版で
-- 「permission denied for table projects」になった。手元の DB の権限を書き出し、画面が使う読み書き
-- （SELECT・INSERT・UPDATE・DELETE）だけを、同じ表・同じ列で付ける。どの行を読めて書けるかは今までどおり RLS が守る。
-- あわせて、要らない TRUNCATE（RLS を通らずに表を空にできる）・TRIGGER・REFERENCES は、どこでも外す。

revoke truncate, trigger, references on all tables in schema public from anon, authenticated;

grant DELETE, INSERT, SELECT on public.profiles to authenticated;
grant DELETE, INSERT, SELECT, UPDATE on public.main_history to authenticated;
grant DELETE, INSERT, SELECT, UPDATE on public.project_members to authenticated;
grant DELETE, SELECT on public.branches to authenticated;
grant DELETE, SELECT on public.main_items to authenticated;
grant DELETE, SELECT on public.merge_request_items to authenticated;
grant DELETE, SELECT on public.merge_requests to authenticated;
grant DELETE, SELECT on public.projects to authenticated;
grant DELETE, SELECT, UPDATE on public.messages to authenticated;
grant INSERT (assignee_id, ball_holder_id, body, conclusion, due_date, id, kind, merge_request_id, next_review_date, op, source_message_ids, target_main_item_id, title) on public.merge_request_items to authenticated;
grant INSERT (assignee_id, ball_holder_id, body, due_date, id, kind, next_review_date, project_id, title) on public.main_items to authenticated;
grant INSERT (body, branch_id, id) on public.messages to authenticated;
grant INSERT (branch_id, created_by, id) on public.merge_requests to authenticated;
grant INSERT (created_by, id, name, stale_after_days) on public.projects to authenticated;
grant INSERT (created_by, id, parent_main_item_id, project_id, title) on public.branches to authenticated;
grant INSERT (kind, project_id, user_id) on public.ai_usage to authenticated;
grant SELECT on public.project_visits to authenticated;
grant SELECT (created_at, created_by, id, last_used_at, name, project_id, revoked_at, revoked_by, token_hint) on public.agent_tokens to authenticated;
grant SELECT on public.ai_usage to authenticated;
grant SELECT on public.project_events to authenticated;
grant UPDATE (assignee_id, ball_holder_id, body, conclusion, due_date, kind, next_review_date, op, source_message_ids, target_main_item_id, title) on public.merge_request_items to authenticated;
grant UPDATE (display_name) on public.profiles to authenticated;
grant UPDATE (name, stale_after_days) on public.projects to authenticated;
grant UPDATE (parent_main_item_id, state, title) on public.branches to authenticated;
