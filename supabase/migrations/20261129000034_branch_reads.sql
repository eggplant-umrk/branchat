-- branchchat：話し合いごとの「新しい発言 n 件」（第9周 I3、質問 8 の a：未読の印だけ）
--
-- 足すだけの migration：表を 1 つ・関数を 2 つ足す。今ある表・関数・データには触れない。
-- 打ち消す SQL：supabase/rollback/20261129000034_branch_reads.down.sql
--
-- branch_reads：人ごと・話し合いごとに 1 行。最後に読んだ時刻を持つ。
-- 読めるのは自分の行だけ。書くのは下の mark_branch_read だけ（画面から直接は insert / update / delete できない）。
--
-- RPC
--   mark_branch_read(p_branch_id)
--     その話し合いを読んだ時刻を、今（now()）にする。戻さない（greatest）
--     エラー：not_authenticated / not_found（入れない人には、話し合いがあるかどうかも見せない）
--   branch_unread_counts(p_project_id) returns table (branch_id, unread)
--     プロジェクトの話し合いごとの、自分でない人の新しい発言の数。0 件の話し合いは返さない。100 で頭打ち（画面は「99+」）。
--     数え始めは、プロジェクトのメンバーになったときと話し合いの作成の遅い方。読んだ印があれば、それより後だけ。
--     （デモの見本の発言は、デモに入った＝メンバーになったときより前の時刻なので数えない）
--     メンバーでない人には 0 行

create table public.branch_reads (
  branch_id uuid not null references public.branches (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  last_read_at timestamptz not null default now(),
  primary key (branch_id, user_id)
);
create index branch_reads_user_id_idx on public.branch_reads (user_id);

comment on table public.branch_reads is '話し合いを最後に読んだ時刻（人ごと）。「新しい発言 n 件」に使う。書くのは mark_branch_read だけ。';

alter table public.branch_reads enable row level security;

-- anon には何も見せない。authenticated は読むだけ（書くのは RPC）
revoke all on public.branch_reads from anon, authenticated;
grant select on public.branch_reads to authenticated;

create policy branch_reads_select on public.branch_reads
  for select to authenticated
  using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------
-- RPC：読んだ時刻を今にする（話し合いに入れる人だけ）
-- ---------------------------------------------------------------
create function public.mark_branch_read(p_branch_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if not public.can_access_branch(p_branch_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  insert into public.branch_reads as r (branch_id, user_id, last_read_at)
  values (p_branch_id, v_uid, now())
  on conflict (branch_id, user_id) do update
    -- 時刻は戻さない（2 つのタブの順番が入れ替わっても、新しいほうを残す）
    set last_read_at = greatest(r.last_read_at, excluded.last_read_at);
end;
$$;

revoke execute on function public.mark_branch_read(uuid) from public, anon;
grant execute on function public.mark_branch_read(uuid) to authenticated;

-- ---------------------------------------------------------------
-- RPC：話し合いごとの新しい発言の数（メンバーだけ。1 回で全話し合いの分）
-- 話し合いごとに messages_branch_id_created_at_idx で新しい所だけを見る。
-- 発言の RLS を 1 行ずつ通さないよう security definer にし、メンバーかどうかは自分のメンバーの行との結合で確かめる
-- ---------------------------------------------------------------
create function public.branch_unread_counts(p_project_id uuid)
returns table (branch_id uuid, unread integer)
language sql
stable
security definer
set search_path = ''
as $$
  select b.id, c.n
  from public.project_members pm
  join public.branches b on b.project_id = pm.project_id
  left join public.branch_reads r on r.branch_id = b.id and r.user_id = pm.user_id
  cross join lateral (
    select count(*)::integer as n
    from (
      select 1
      from public.messages m
      where m.branch_id = b.id
        -- greatest は null を無視する（読んだ印が無いときは、数え始めだけ）
        and m.created_at >= greatest(pm.created_at, b.created_at, r.last_read_at)
        and (r.last_read_at is null or m.created_at > r.last_read_at)
        -- 退会した人の発言（user_id が null）は、ほかの人の発言として数える
        and m.user_id is distinct from pm.user_id
      limit 100
    ) hit
  ) c
  where pm.project_id = p_project_id
    and pm.user_id = (select auth.uid())
    and c.n > 0;
$$;

revoke execute on function public.branch_unread_counts(uuid) from public, anon;
grant execute on function public.branch_unread_counts(uuid) to authenticated;
