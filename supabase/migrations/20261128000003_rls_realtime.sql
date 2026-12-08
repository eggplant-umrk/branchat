-- branchchat：RLS と Realtime
-- 方針：プロジェクトのメンバーだけが読み書きできる。消すのは owner だけ。
-- ポリシーはすべて authenticated 向け。anon には何も見せない。

alter table public.profiles enable row level security;
alter table public.projects enable row level security;
alter table public.project_members enable row level security;
alter table public.main_items enable row level security;
alter table public.branches enable row level security;
alter table public.messages enable row level security;
alter table public.merge_requests enable row level security;
alter table public.merge_request_items enable row level security;
alter table public.main_history enable row level security;

-- anon からはテーブルを触れないようにする（RLS に加えて二重の守り）
revoke all on all tables in schema public from anon;

-- ---------------------------------------------------------------
-- profiles：自分と、同じプロジェクトの人だけ見える。直せるのは自分だけ
-- ---------------------------------------------------------------
create policy profiles_select on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or public.shares_project_with(id));

create policy profiles_update on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- ---------------------------------------------------------------
-- projects
-- insert ... returning のときは owner 追加のトリガーより先に SELECT ポリシーが評価されるので、
-- created_by = 自分 でも見えるようにしておく
-- ---------------------------------------------------------------
create policy projects_select on public.projects
  for select to authenticated
  using (created_by = (select auth.uid()) or public.is_project_member(id));

create policy projects_insert on public.projects
  for insert to authenticated
  with check (created_by = (select auth.uid()));

create policy projects_update on public.projects
  for update to authenticated
  using (public.is_project_owner(id))
  with check (public.is_project_owner(id));

create policy projects_delete on public.projects
  for delete to authenticated
  using (public.is_project_owner(id));

-- ---------------------------------------------------------------
-- project_members
-- 追加は add_member_by_email（RPC）とトリガーで行う。直接の insert / update は許さない
-- 抜けるのは：owner が他人を外す、または member が自分で抜ける
-- ---------------------------------------------------------------
create policy project_members_select on public.project_members
  for select to authenticated
  using (public.is_project_member(project_id));

create policy project_members_delete on public.project_members
  for delete to authenticated
  using (
    (public.is_project_owner(project_id) and user_id <> (select auth.uid()))
    or (user_id = (select auth.uid()) and role = 'member')
  );

-- ---------------------------------------------------------------
-- main_items：メンバーは読む・足す・直す。消すのは owner
-- ---------------------------------------------------------------
create policy main_items_select on public.main_items
  for select to authenticated
  using (public.is_project_member(project_id));

create policy main_items_insert on public.main_items
  for insert to authenticated
  with check (public.is_project_member(project_id));

create policy main_items_update on public.main_items
  for update to authenticated
  using (public.is_project_member(project_id))
  with check (public.is_project_member(project_id));

create policy main_items_delete on public.main_items
  for delete to authenticated
  using (public.is_project_owner(project_id));

-- ---------------------------------------------------------------
-- branches
-- ---------------------------------------------------------------
create policy branches_select on public.branches
  for select to authenticated
  using (public.is_project_member(project_id));

create policy branches_insert on public.branches
  for insert to authenticated
  with check (public.is_project_member(project_id) and created_by = (select auth.uid()));

create policy branches_update on public.branches
  for update to authenticated
  using (public.is_project_member(project_id))
  with check (public.is_project_member(project_id));

create policy branches_delete on public.branches
  for delete to authenticated
  using (public.is_project_owner(project_id));

-- ---------------------------------------------------------------
-- messages：読めるのはブランチのプロジェクトのメンバー。書くのは自分の名前でだけ
-- 直す・消すは今回は作らない
-- ---------------------------------------------------------------
create policy messages_select on public.messages
  for select to authenticated
  using (public.can_access_branch(branch_id));

create policy messages_insert on public.messages
  for insert to authenticated
  with check (user_id = (select auth.uid()) and public.can_access_branch(branch_id));

-- ---------------------------------------------------------------
-- merge_requests / merge_request_items（データの形だけ。権限はメンバー）
-- ---------------------------------------------------------------
create policy merge_requests_select on public.merge_requests
  for select to authenticated
  using (public.can_access_branch(branch_id));

create policy merge_requests_insert on public.merge_requests
  for insert to authenticated
  with check (public.can_access_branch(branch_id) and created_by = (select auth.uid()));

create policy merge_requests_update on public.merge_requests
  for update to authenticated
  using (public.can_access_branch(branch_id))
  with check (public.can_access_branch(branch_id));

create policy merge_request_items_select on public.merge_request_items
  for select to authenticated
  using (public.can_access_merge_request(merge_request_id));

create policy merge_request_items_insert on public.merge_request_items
  for insert to authenticated
  with check (public.can_access_merge_request(merge_request_id));

create policy merge_request_items_update on public.merge_request_items
  for update to authenticated
  using (public.can_access_merge_request(merge_request_id))
  with check (public.can_access_merge_request(merge_request_id));

create policy merge_request_items_delete on public.merge_request_items
  for delete to authenticated
  using (public.can_access_merge_request(merge_request_id));

-- ---------------------------------------------------------------
-- main_history：読むだけ。書くのは次の作業で作るマージの RPC（security definer）
-- ---------------------------------------------------------------
create policy main_history_select on public.main_history
  for select to authenticated
  using (public.is_project_member(project_id));

-- ---------------------------------------------------------------
-- Realtime：messages を配信の対象にする（postgres_changes は RLS の SELECT ポリシーで絞られる）
-- ---------------------------------------------------------------
alter publication supabase_realtime add table public.messages;
