-- branchat：反映のお願いの項目ごとのコメントと、ぶつかり（コンフリクト）を見つける関数（第7周、担当 PB）
--
-- 1. merge_request_item_comments：反映のお願いの項目 1 件ごとのコメント（誰が・いつ・本文）。
--    話し合いの発言（messages）とは別のもの。読めるのはプロジェクトのメンバーだけ（RLS）。
--    書けるのもメンバーだけで、書けるのは進めている（下書き・確かめ待ちの）反映のお願いの項目だけ
--    （反映ずみ・見送りのあとは読むだけ）。直す・消すは今は作らない（項目が消えたらコメントも一緒に消える）。
--    書いた人が退会したら user_id は null にして本文は残す（migration 0012 と同じ決まり）。
-- 2. merge_request_conflicts(p_project_id)：進めている反映のお願いが 2 つ以上、同じ決まったことの項目を
--    変える・終えるとき、その行を返す。security invoker なので、どの行が見えるかは RLS のまま（メンバーでない人には 0 行）。
-- 3. merge_request_changed_since(p_merge_request_id)：その反映のお願いが変えよう・終えようとしている項目が、
--    反映のお願いを作ったあとに、ほかの反映（や直接の書き換え）で変わっていたら、その変わった記録を返す。
--    あとから反映する側に「先に反映された変更があります」と出すため。
-- 反映を止めるかどうか：今は知らせるだけ（止めない）。理由は docs/decisions.md。
-- 権限は migration 0022 のやり方どおり、使う分だけをはっきり付ける。

-- ---------------------------------------------------------------
-- 1. 項目ごとのコメント
-- ---------------------------------------------------------------
create table public.merge_request_item_comments (
  id uuid primary key default gen_random_uuid(),
  merge_request_item_id uuid not null references public.merge_request_items (id) on delete cascade,
  user_id uuid default auth.uid() references public.profiles (id) on delete set null,
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index merge_request_item_comments_item_idx
  on public.merge_request_item_comments (merge_request_item_id, created_at);
create index merge_request_item_comments_user_idx
  on public.merge_request_item_comments (user_id);

alter table public.merge_request_item_comments enable row level security;

-- その項目の反映のお願いを見られるか（= プロジェクトのメンバーか）
create or replace function public.can_access_merge_request_item(p_item_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.merge_request_items i
    join public.merge_requests r on r.id = i.merge_request_id
    join public.branches b on b.id = r.branch_id
    join public.project_members m on m.project_id = b.project_id
    where i.id = p_item_id
      and m.user_id = (select auth.uid())
  );
$$;

-- その項目の反映のお願いが進めている（下書き・確かめ待ち）か
create or replace function public.merge_request_item_is_active(p_item_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.merge_request_items i
    join public.merge_requests r on r.id = i.merge_request_id
    where i.id = p_item_id
      and r.status in ('draft', 'open')
  );
$$;

revoke execute on function public.can_access_merge_request_item(uuid) from public, anon;
revoke execute on function public.merge_request_item_is_active(uuid) from public, anon;
grant execute on function public.can_access_merge_request_item(uuid) to authenticated;
grant execute on function public.merge_request_item_is_active(uuid) to authenticated;

create policy merge_request_item_comments_select on public.merge_request_item_comments
  for select to authenticated
  using (public.can_access_merge_request_item(merge_request_item_id));

create policy merge_request_item_comments_insert on public.merge_request_item_comments
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and public.can_access_merge_request_item(merge_request_item_id)
    and public.merge_request_item_is_active(merge_request_item_id)
  );

-- 表の権限：読むのと、項目と本文だけを書くこと。直す・消すは渡さない
revoke all on table public.merge_request_item_comments from public, anon, authenticated;
grant select on public.merge_request_item_comments to authenticated;
grant insert (merge_request_item_id, body) on public.merge_request_item_comments to authenticated;

-- ---------------------------------------------------------------
-- 2. ぶつかり：進めている反映のお願いどうしが、同じ項目を変える・終える
-- ---------------------------------------------------------------
create or replace function public.merge_request_conflicts(p_project_id uuid)
returns table (
  main_item_id uuid,
  merge_request_id uuid,
  merge_request_item_id uuid,
  op public.merge_op,
  status public.merge_request_status,
  branch_id uuid
)
language sql
stable
security invoker
set search_path = ''
as $$
  with active as (
    select
      i.target_main_item_id as main_item_id,
      r.id as merge_request_id,
      i.id as merge_request_item_id,
      i.op as op,
      r.status as status,
      r.branch_id as branch_id
    from public.merge_request_items i
    join public.merge_requests r on r.id = i.merge_request_id
    join public.branches b on b.id = r.branch_id
    where b.project_id = p_project_id
      and r.status in ('draft', 'open')
      and i.op in ('update', 'close')
      and i.target_main_item_id is not null
  )
  select a.main_item_id, a.merge_request_id, a.merge_request_item_id, a.op, a.status, a.branch_id
  from active a
  where exists (
    select 1 from active o
    where o.main_item_id = a.main_item_id
      and o.merge_request_id <> a.merge_request_id
  )
  order by a.main_item_id, a.merge_request_id, a.merge_request_item_id;
$$;

-- ---------------------------------------------------------------
-- 3. 先に反映された変更：作ったあとに、対象の項目が変わった記録
-- ---------------------------------------------------------------
create or replace function public.merge_request_changed_since(p_merge_request_id uuid)
returns table (
  main_item_id uuid,
  history_id uuid,
  by_merge_request_id uuid,
  op public.merge_op,
  changed_at timestamptz
)
language sql
stable
security invoker
set search_path = ''
as $$
  select distinct h.main_item_id, h.id, h.merge_request_id, h.op, h.created_at
  from public.merge_requests r
  join public.merge_request_items i on i.merge_request_id = r.id
  join public.main_history h on h.main_item_id = i.target_main_item_id
  where r.id = p_merge_request_id
    and r.status in ('draft', 'open')
    and i.op in ('update', 'close')
    and h.created_at > r.created_at
    and h.merge_request_id is distinct from r.id
  order by h.created_at, h.id;
$$;

revoke execute on function public.merge_request_conflicts(uuid) from public, anon;
revoke execute on function public.merge_request_changed_since(uuid) from public, anon;
grant execute on function public.merge_request_conflicts(uuid) to authenticated;
grant execute on function public.merge_request_changed_since(uuid) to authenticated;
