-- branchchat：権限を調べる関数・トリガー・RPC
-- security definer の関数は search_path を '' に固定し、名前はすべてスキーマ付きで書く

-- ---------------------------------------------------------------
-- 権限を調べる関数（RLS の自己参照による無限ループを避ける）
-- ---------------------------------------------------------------
create or replace function public.is_project_member(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.project_members m
    where m.project_id = p_project_id
      and m.user_id = (select auth.uid())
  );
$$;

create or replace function public.is_project_owner(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.project_members m
    where m.project_id = p_project_id
      and m.user_id = (select auth.uid())
      and m.role = 'owner'
  );
$$;

-- ブランチが属するプロジェクトのメンバーか（messages・merge_requests のポリシー用）
create or replace function public.can_access_branch(p_branch_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.branches b
    join public.project_members m on m.project_id = b.project_id
    where b.id = p_branch_id
      and m.user_id = (select auth.uid())
  );
$$;

create or replace function public.can_access_merge_request(p_merge_request_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.merge_requests r
    join public.branches b on b.id = r.branch_id
    join public.project_members m on m.project_id = b.project_id
    where r.id = p_merge_request_id
      and m.user_id = (select auth.uid())
  );
$$;

-- 自分と同じプロジェクトに入っている人か（profiles を見せる範囲）
create or replace function public.shares_project_with(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.project_members mine
    join public.project_members theirs on theirs.project_id = mine.project_id
    where mine.user_id = (select auth.uid())
      and theirs.user_id = p_user_id
  );
$$;

-- ---------------------------------------------------------------
-- トリガー
-- ---------------------------------------------------------------

-- auth.users に行が入ったら profiles を作る
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(
      nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''),
      split_part(coalesce(new.email, ''), '@', 1)
    )
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- プロジェクトを作った人を owner としてメンバーに入れる
create or replace function public.handle_new_project()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.project_members (project_id, user_id, role)
  values (new.id, new.created_by, 'owner')
  on conflict (project_id, user_id) do update set role = 'owner';
  return new;
end;
$$;

create trigger on_project_created
  after insert on public.projects
  for each row execute function public.handle_new_project();

-- 新しいメッセージが入ったら branches.last_message_at を更新する
create or replace function public.handle_new_message()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.branches
  set last_message_at = greatest(coalesce(last_message_at, new.created_at), new.created_at)
  where id = new.branch_id;
  return new;
end;
$$;

create trigger on_message_created
  after insert on public.messages
  for each row execute function public.handle_new_message();

-- main_items.updated_at を自動で更新する
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger main_items_set_updated_at
  before update on public.main_items
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------
-- RPC：メールアドレスで既存ユーザーをメンバーに追加する（owner だけ）
-- 戻り値：{ status: 'added' | 'already_member', user_id, display_name }
-- エラー：'not_authenticated' / 'not_owner' / 'user_not_found'
-- ---------------------------------------------------------------
create or replace function public.add_member_by_email(p_project_id uuid, p_email text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_display_name text;
  v_inserted int;
begin
  if (select auth.uid()) is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if not public.is_project_owner(p_project_id) then
    raise exception 'not_owner' using errcode = '42501';
  end if;

  select u.id into v_user_id
  from auth.users u
  where lower(u.email) = lower(btrim(p_email))
  limit 1;

  if v_user_id is null then
    raise exception 'user_not_found' using errcode = 'P0002';
  end if;

  insert into public.project_members (project_id, user_id, role)
  values (p_project_id, v_user_id, 'member')
  on conflict (project_id, user_id) do nothing;
  get diagnostics v_inserted = row_count;

  select p.display_name into v_display_name from public.profiles p where p.id = v_user_id;

  return jsonb_build_object(
    'status', case when v_inserted > 0 then 'added' else 'already_member' end,
    'user_id', v_user_id,
    'display_name', v_display_name
  );
end;
$$;

-- ---------------------------------------------------------------
-- 関数の実行権限：anon と public からは外し、ログインした人だけに渡す
-- ---------------------------------------------------------------
revoke execute on function public.is_project_member(uuid) from public, anon;
revoke execute on function public.is_project_owner(uuid) from public, anon;
revoke execute on function public.can_access_branch(uuid) from public, anon;
revoke execute on function public.can_access_merge_request(uuid) from public, anon;
revoke execute on function public.shares_project_with(uuid) from public, anon;
revoke execute on function public.add_member_by_email(uuid, text) from public, anon;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.handle_new_project() from public, anon, authenticated;
revoke execute on function public.handle_new_message() from public, anon, authenticated;

grant execute on function public.is_project_member(uuid) to authenticated;
grant execute on function public.is_project_owner(uuid) to authenticated;
grant execute on function public.can_access_branch(uuid) to authenticated;
grant execute on function public.can_access_merge_request(uuid) to authenticated;
grant execute on function public.shares_project_with(uuid) to authenticated;
grant execute on function public.add_member_by_email(uuid, text) to authenticated;
