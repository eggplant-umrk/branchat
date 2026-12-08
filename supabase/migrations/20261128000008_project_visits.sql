-- branchchat：プロジェクトを前回いつ見たか（担当E「前回見てから変わったこと」）
--
-- project_visits：人ごと・プロジェクトごとに 1 行。最後にプロジェクトを開いた時刻を持つ。
-- 読めるのは自分の行だけ。書くのは下の RPC だけ（画面から直接は insert / update / delete できない）。
-- メンバーから外れたら、その人の行も消える（project_members への外部キーの連鎖）。
--
-- RPC
--   touch_project_visit(p_project_id) returns timestamptz
--     前回の時刻を返して、今（now()）に更新する。初めてなら null を返して行を作る
-- エラー（短いコード）
--   not_authenticated / not_found（メンバーでない人には、プロジェクトがあるかどうかも見せない）

create table public.project_visits (
  project_id uuid not null,
  user_id uuid not null,
  last_seen_at timestamptz not null default now(),
  primary key (project_id, user_id),
  -- メンバーである間だけ行を持つ。プロジェクトを消したとき・メンバーから外れたときに一緒に消える
  foreign key (project_id, user_id)
    references public.project_members (project_id, user_id)
    on delete cascade
);
create index project_visits_user_id_idx on public.project_visits (user_id);

alter table public.project_visits enable row level security;

-- anon には何も見せない。authenticated は読むだけ（書くのは RPC）
revoke all on public.project_visits from anon;
revoke insert, update, delete, truncate on public.project_visits from authenticated;

create policy project_visits_select on public.project_visits
  for select to authenticated
  using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------
-- RPC：前回の時刻を返して、今に更新する（メンバーだけ）
-- 同じ人が同じ瞬間に 2 回呼ぶと、2 回目は 1 回目の時刻を返す。
-- 画面（React の StrictMode で effect が 2 回走る）では、呼び出しを 1 回にまとめること
-- ---------------------------------------------------------------
create or replace function public.touch_project_visit(p_project_id uuid)
returns timestamptz
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_previous timestamptz;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if not public.is_project_member(p_project_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  select v.last_seen_at into v_previous
  from public.project_visits v
  where v.project_id = p_project_id and v.user_id = v_uid
  for update;

  insert into public.project_visits as v (project_id, user_id, last_seen_at)
  values (p_project_id, v_uid, now())
  on conflict (project_id, user_id) do update
    -- 時刻は戻さない（同時に開いた 2 つのタブの順番が入れ替わっても、新しいほうを残す）
    set last_seen_at = greatest(v.last_seen_at, excluded.last_seen_at);

  return v_previous;
end;
$$;

revoke execute on function public.touch_project_visit(uuid) from public, anon;
grant execute on function public.touch_project_visit(uuid) to authenticated;
