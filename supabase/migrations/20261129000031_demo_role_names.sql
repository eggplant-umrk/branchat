-- デモの 2 人の表示名を役割の名前だけにする（第7周 T5。0030 の続き）
-- 0030 では 2 人とも表示名に「（あなた）」を付けていた（営業（あなた）・PM（あなた）／役員（あなた）・会長（あなた））。
-- そのため、営業の視点でもメンバー一覧・変わった記録などに「PM（あなた）」と出て、どちらが自分か分からなかった。
-- これからは表示名は役割の名前だけ（営業・PM／役員・会長）にし、「（あなた）」は画面の側で、いまログインしている人にだけ付ける。
--
-- 変える所（関数のほかの中身は 0030 と同じ）
--   ・join_demo_project：2 人に付ける表示名から「（あなた）」を外す
--   ・create_demo_project：「あなた（デモ）」に戻す対象に、新しい名前（PM・会長）も入れる
--   ・いまある 2 人の表示名からも「（あなた）」を外す（デモの匿名の人だけ）

update public.profiles p
set display_name = replace(p.display_name, '（あなた）', '')
where p.display_name in ('営業（あなた）', 'PM（あなた）', '役員（あなた）', '会長（あなた）')
  and exists (select 1 from auth.users u where u.id = p.id and u.is_anonymous);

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
  set display_name = case v_scene when 'pta' then '役員' else '営業' end
  where id = v_uid;
  update public.profiles
  set display_name = case v_scene when 'pta' then '会長' else 'PM' end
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
    and (btrim(display_name) = '' or display_name in ('PM（あなた）', '会長（あなた）', 'PM', '会長'));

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
