-- branchchat：デモで「出す側」と「反映する側」の両方を体験する（担当 PV、第7周）
-- docs/decisions.md「デモの視点の切り替え」。
-- 今のデモは 1 人で全部やるので、反映する側の体験しかできなかった。branchat の価値は
-- 「誰かが反映のお願いを出し、別の人が確かめて反映する」人と人の流れなので、デモに 2 つのアカウントを用意する。
--   owner（反映する側）：今までどおり、デモに入った人の匿名ユーザー。create_demo_project で作ったプロジェクトの owner
--   member（出す側）  ：同じブラウザが 2 つ目の匿名ログインで作るユーザー。下の RPC で同じプロジェクトの member になる
-- 画面のヘッダーの「視点：営業 ⇄ PM」で、ブラウザに持った 2 つのセッションを入れ替える（権限は本物どおり。member は反映できない）。
--
-- 他人を足せないようにする作り
--   1. issue_demo_partner_code(p_project_id)：owner が、自分が作ったデモのプロジェクトについてだけ、使い捨ての合言葉を出す。
--      10 分で切れる。値は返すだけで、DB にはハッシュだけを置く。営業・PTA の場面だけ（dev は切り替え無し）。相手は 1 人まで
--   2. join_demo_project(p_code)：2 人目が自分で合言葉を出して入る（相手の同意なしに足すことはできない）。
--      入れるのは、匿名で・どのプロジェクトにも入っていない人だけ。一度組んだ相手（demo_partners）は、ほかの人のデモには入れない
--   → owner が他人を足すことも、2 人目が他人のデモに勝手に入ることもできない（合言葉は本人のブラウザの中だけにある）
--
-- 匿名ログインの回数の上限との関係
--   2 人目の匿名ユーザーは、ブラウザが signInAnonymously で作る。Supabase の匿名ログインのレート制限（1 つの IP あたり 1 時間 30 回）と、
--   before_user_created の hook（0020）をそのまま通るので、守りは今までと同じ。サーバーにユーザーを作る口は足していない
--   （サービスロールで作る口を足すと、レート制限を通らずに数を増やせてしまうため）。
--   入り直す・場面を変えるときは、同じ 2 人目を新しいプロジェクトに入れ直す（新しく作らない）。
--
-- 24 時間で消える
--   2 人目はプロジェクトのメンバーなので、プロジェクトが 24 時間で消えると「どのプロジェクトにも入っていない匿名ユーザー」になり、
--   今の片付け（create_demo_project の中、0019 から）で消える。組んだ印（demo_partners）は auth.users の削除で一緒に消える。
--
-- 見本：場面ごとに 1 つある確かめ待ちの反映のお願いを、出す側が出した形にする
--   営業・PTA：2 人目が入ったとき、その反映のお願いと話し合いの「作った人」を 2 人目にする
--   dev：今ある「AI セッションから書き込む口」で AI が出した形にする（AI セッションの鍵の行を作り、反映のお願いに agent_token_id を付ける。
--        鍵の値はだれにも渡さないので使えない）
--
-- create_demo_project は 0027 と同じ中身で、次の所だけ違う
--   ・2 人目（demo_partners にいる人）は呼べない（demo_partner）。呼べると、owner のデモを残したまま 2 人目が自分のデモを作れてしまう
--   ・作るたびに owner の表示名を「あなた（デモ）」に戻す（2 人目が入ると「PM（あなた）」などに変わるため）
--   ・dev の見本の反映のお願いを AI セッションが出した形にする
--
-- エラー（短いコード）
--   invalid_code（22023）     合言葉が違う・切れている
--   demo_not_allowed（42501） デモの決まりで使えない（自分のデモでない・dev・相手がもういる・ほかのデモに入っている など）
--   demo_partner（42501）     2 人目はデモを作れない

-- ---------------------------------------------------------------
-- 表：合言葉・組んだ相手（画面からは読めない・書けない）
-- ---------------------------------------------------------------
create table public.demo_partner_invites (
  project_id uuid primary key references public.projects (id) on delete cascade,
  owner_id uuid not null references auth.users (id) on delete cascade,
  code_hash text not null unique check (code_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table public.demo_partners (
  user_id uuid primary key references auth.users (id) on delete cascade,
  owner_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  check (user_id <> owner_id)
);
create index demo_partners_owner_id_idx on public.demo_partners (owner_id);

alter table public.demo_partner_invites enable row level security;
alter table public.demo_partners enable row level security;
-- ポリシーは作らない（下の RPC の中からだけ使う）
revoke all on public.demo_partner_invites from anon, authenticated;
revoke all on public.demo_partners from anon, authenticated;

-- ---------------------------------------------------------------
-- RPC：2 人目を入れるための合言葉を出す（owner だけ）
-- 戻り値：合言葉（10 分で切れる。一度使うと消える）
-- ---------------------------------------------------------------
create or replace function public.issue_demo_partner_code(p_project_id uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_scene text;
  v_code text;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if not public.is_anonymous_user() then
    raise exception 'not_anonymous' using errcode = '42501';
  end if;

  -- 2 人目は合言葉を出せない（2 人目がさらに人を呼べないように）
  if exists (select 1 from public.demo_partners d where d.user_id = v_uid) then
    raise exception 'demo_not_allowed' using errcode = '42501';
  end if;

  -- 本人が作ったデモのプロジェクトで、本人が owner のときだけ
  select coalesce(p.demo_scene, 'sales') into v_scene
  from public.projects p
  where p.id = p_project_id and p.is_demo = true and p.created_by = v_uid;

  if v_scene is null or not public.is_project_owner(p_project_id) then
    raise exception 'demo_not_allowed' using errcode = '42501';
  end if;

  -- 切り替えがあるのは営業・PTA だけ
  if v_scene not in ('sales', 'pta') then
    raise exception 'demo_not_allowed' using errcode = '42501';
  end if;

  -- 相手は 1 人まで（本人のほかにメンバーがいれば出さない）
  if exists (select 1 from public.project_members m where m.project_id = p_project_id and m.user_id <> v_uid) then
    raise exception 'demo_not_allowed' using errcode = '42501';
  end if;

  v_code := 'bcd_' || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');

  insert into public.demo_partner_invites (project_id, owner_id, code_hash, expires_at)
  values (p_project_id, v_uid, encode(sha256(convert_to(v_code, 'UTF8')), 'hex'), now() + interval '10 minutes')
  on conflict (project_id) do update
    set owner_id = excluded.owner_id,
        code_hash = excluded.code_hash,
        expires_at = excluded.expires_at,
        created_at = now();

  return v_code;
end;
$$;

revoke execute on function public.issue_demo_partner_code(uuid) from public, anon;
grant execute on function public.issue_demo_partner_code(uuid) to authenticated;

-- ---------------------------------------------------------------
-- RPC：2 人目が合言葉でデモのプロジェクトに入る（member になる）
-- 戻り値：プロジェクトの id
-- ---------------------------------------------------------------
create or replace function public.join_demo_project(p_code text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_invite public.demo_partner_invites%rowtype;
  v_scene text;
  v_bound_owner uuid;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if not public.is_anonymous_user() then
    raise exception 'not_anonymous' using errcode = '42501';
  end if;

  if not exists (select 1 from public.profiles p where p.id = v_uid) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if p_code is null or char_length(p_code) > 200 then
    raise exception 'invalid_code' using errcode = '22023';
  end if;

  select i.* into v_invite
  from public.demo_partner_invites i
  where i.code_hash = encode(sha256(convert_to(p_code, 'UTF8')), 'hex')
  for update;

  if not found or v_invite.expires_at <= now() or v_invite.owner_id = v_uid then
    raise exception 'invalid_code' using errcode = '22023';
  end if;

  -- 同じプロジェクトに 2 人同時に入らないように、owner の鍵（create_demo_project と同じ）で順番にする
  perform pg_advisory_xact_lock(hashtext('branchchat.demo:' || v_invite.owner_id::text));

  -- 入れるのは、どのプロジェクトにも入っていない人だけ（自分のデモを持っている人・ほかのデモに入っている人は入れない）
  if exists (select 1 from public.project_members m where m.user_id = v_uid) then
    raise exception 'demo_not_allowed' using errcode = '42501';
  end if;

  -- 一度組んだ相手は、同じ owner のデモにだけ入れる（入り直し・場面を変えたとき）
  select d.owner_id into v_bound_owner from public.demo_partners d where d.user_id = v_uid;
  if v_bound_owner is not null and v_bound_owner <> v_invite.owner_id then
    raise exception 'demo_not_allowed' using errcode = '42501';
  end if;

  -- プロジェクトがまだ owner のデモで、相手がまだいないこと
  select coalesce(p.demo_scene, 'sales') into v_scene
  from public.projects p
  where p.id = v_invite.project_id and p.is_demo = true and p.created_by = v_invite.owner_id;

  if v_scene is null or v_scene not in ('sales', 'pta')
     or exists (select 1 from public.project_members m
                where m.project_id = v_invite.project_id and m.user_id <> v_invite.owner_id) then
    raise exception 'demo_not_allowed' using errcode = '42501';
  end if;

  insert into public.demo_partners (user_id, owner_id)
  values (v_uid, v_invite.owner_id)
  on conflict (user_id) do nothing;

  insert into public.project_members (project_id, user_id, role)
  values (v_invite.project_id, v_uid, 'member');

  -- 合言葉は一度きり
  delete from public.demo_partner_invites i where i.project_id = v_invite.project_id;

  -- 表示名：場面の役割（画面の「視点」と同じ言葉）
  update public.profiles
  set display_name = case v_scene when 'pta' then '役員（あなた）' else '営業（あなた）' end
  where id = v_uid;
  update public.profiles
  set display_name = case v_scene when 'pta' then '会長（あなた）' else 'PM（あなた）' end
  where id = v_invite.owner_id;

  -- 見本の確かめ待ちの反映のお願い（と、その話し合い）を、出す側が出した形にする
  update public.branches b
  set created_by = v_uid
  where b.project_id = v_invite.project_id
    and b.created_by = v_invite.owner_id
    and exists (
      select 1 from public.merge_requests r
      where r.branch_id = b.id and r.status = 'open' and r.agent_token_id is null
    );

  update public.merge_requests r
  set created_by = v_uid
  from public.branches b
  where b.id = r.branch_id
    and b.project_id = v_invite.project_id
    and r.status = 'open'
    and r.created_by = v_invite.owner_id
    and r.agent_token_id is null;

  return v_invite.project_id;
end;
$$;

revoke execute on function public.join_demo_project(text) from public, anon;
grant execute on function public.join_demo_project(text) to authenticated;

-- ---------------------------------------------------------------
-- 見本（dev）：確かめ待ちの反映のお願いを、AI セッションが出した形にする（create_demo_project の中からだけ）
-- 鍵の値はここで捨てる（ハッシュだけ残すので、だれも使えない）
-- ---------------------------------------------------------------
create or replace function public.demo_mark_agent_request(p_project_id uuid, p_uid uuid)
returns void
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_token text := 'bca_' || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  v_token_id uuid;
begin
  insert into public.agent_tokens (project_id, name, token_hash, token_hint, created_by, created_at)
  values (
    p_project_id, 'セッション C（DB 担当）',
    encode(sha256(convert_to(v_token, 'UTF8')), 'hex'),
    left(v_token, 10),
    p_uid,
    now() - interval '3 days'
  )
  returning id into v_token_id;

  update public.merge_requests r
  set agent_token_id = v_token_id
  from public.branches b
  where b.id = r.branch_id and b.project_id = p_project_id and r.status = 'open';
end;
$$;

revoke execute on function public.demo_mark_agent_request(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------
-- RPC：デモのプロジェクトを作る（0027 と同じ中身。先頭のコメントの 3 か所だけ違う）
-- ---------------------------------------------------------------
create or replace function public.create_demo_project(p_scene text default null)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_now timestamptz := now();
  v_expired uuid[];
  -- null：場面を言っていない（持っていればそれを開く）
  v_scene text := case
    when p_scene is null then null
    when p_scene in ('sales', 'pta', 'dev') then p_scene
    else 'sales'
  end;
  v_project_id uuid;
  v_current_scene text;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if not public.is_anonymous_user() then
    raise exception 'not_anonymous' using errcode = '42501';
  end if;

  -- 片付けでユーザーが消えたあとに、古いトークンで呼ばれたとき
  if not exists (select 1 from public.profiles p where p.id = v_uid) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  -- 2 人目（出す側）はデモを作れない（0030）
  if exists (select 1 from public.demo_partners d where d.user_id = v_uid) then
    raise exception 'demo_partner' using errcode = '42501';
  end if;

  -- 同じ人が 2 回続けて押しても 1 つだけ作る
  perform pg_advisory_xact_lock(hashtext('branchchat.demo:' || v_uid::text));

  -- ---- 片付け：24 時間たったデモのプロジェクト（is_demo = true だけ） ----
  select coalesce(array_agg(old.id), array[]::uuid[]) into v_expired
  from (
    select p.id from public.projects p
    where p.is_demo = true
      and p.created_at < v_now - interval '24 hours'
    order by p.created_at
    limit 100
  ) old;

  if cardinality(v_expired) > 0 then
    -- 反映のお願いを先に消す（0019 と同じ理由）
    delete from public.merge_requests r
    using public.branches b
    where b.id = r.branch_id and b.project_id = any (v_expired);

    delete from public.projects p
    where p.id = any (v_expired) and p.is_demo = true;
  end if;

  -- ---- 片付け：24 時間たった匿名ユーザーで、どのプロジェクトにも入っていない人（2 人目も入る） ----
  begin
    delete from auth.users u
    where u.id in (
      select a.id from auth.users a
      where a.is_anonymous = true
        and a.created_at < v_now - interval '24 hours'
        and a.id <> v_uid
        and not exists (select 1 from public.project_members m where m.user_id = a.id)
      order by a.created_at
      limit 100
    );
  exception when insufficient_privilege then
    null;
  end;

  -- ---- すでに持っていれば ----
  select p.id, coalesce(p.demo_scene, 'sales') into v_project_id, v_current_scene
  from public.projects p
  join public.project_members m on m.project_id = p.id and m.user_id = v_uid
  where p.is_demo = true
  order by p.created_at desc
  limit 1;

  if v_project_id is not null then
    -- 場面を言っていない・同じ場面：そのまま開く
    if v_scene is null or v_scene = v_current_scene then
      return v_project_id;
    end if;

    -- 違う場面：本人が作ったデモのプロジェクトだけを消して、作り直す
    delete from public.merge_requests r
    using public.branches b, public.projects p
    where b.id = r.branch_id and p.id = b.project_id
      and p.is_demo = true and p.created_by = v_uid;

    delete from public.projects p
    where p.is_demo = true and p.created_by = v_uid;
  end if;

  v_scene := coalesce(v_scene, 'sales');

  -- 表示名を「あなた（デモ）」にする（名前が空のとき・2 人目が入って役割の名前になっていたとき）
  update public.profiles
  set display_name = 'あなた（デモ）'
  where id = v_uid
    and (btrim(display_name) = '' or display_name in ('PM（あなた）', '会長（あなた）'));

  -- ---- プロジェクト（作った人が owner になる：handle_new_project） ----
  insert into public.projects (name, created_by, is_demo, demo_scene)
  values (
    case v_scene
      when 'pta' then '見本：さくら小 PTA 運営委員会'
      when 'dev' then '見本：家計簿アプリの開発（AI 3 体で並行）'
      else '見本：A 社への新サービスの提案'
    end,
    v_uid, true, v_scene
  )
  returning id into v_project_id;

  if v_scene = 'pta' then
    perform public.demo_seed_pta(v_project_id, v_uid, v_now);
  elsif v_scene = 'dev' then
    perform public.demo_seed_dev(v_project_id, v_uid, v_now);
    -- 確かめ待ちの反映のお願いは、AI セッションが出した形（0030）
    perform public.demo_mark_agent_request(v_project_id, v_uid);
  else
    perform public.demo_seed_sales(v_project_id, v_uid, v_now);
  end if;

  -- 見本の項目の作成の記録の日時を、項目の作成日にそろえる（0027）
  perform public.demo_align_history(v_project_id);

  return v_project_id;
end;
$$;

revoke execute on function public.create_demo_project(text) from public, anon;
grant execute on function public.create_demo_project(text) to authenticated;
