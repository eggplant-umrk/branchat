-- AI セッションから書き込む口（migration 0016）のテスト（pgTAP）
-- 4人：owner（プロジェクト A を作る）、member（A に招待される）、stranger（無関係。プロジェクト B を持つ）、
--      owner2（A に招待されたあと owner ではない。抜ける人の役）

begin;
create extension if not exists pgtap with schema extensions;

select plan(54);

insert into auth.users (id, email, raw_user_meta_data, aud, role)
values
  ('11111111-1111-1111-1111-111111111111', 'owner@test.local', '{}', 'authenticated', 'authenticated'),
  ('22222222-2222-2222-2222-222222222222', 'member@test.local', '{}', 'authenticated', 'authenticated'),
  ('33333333-3333-3333-3333-333333333333', 'stranger@test.local', '{}', 'authenticated', 'authenticated');

create or replace function pg_temp.login(p_user uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
$$;

create or replace function pg_temp.as_anon() returns void language sql as $$
  select set_config('role', 'anon', true),
         set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
$$;

create or replace function pg_temp.h(p_token text) returns text language sql as $$
  select encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
$$;

-- stranger のプロジェクト B（ブランチ・項目・メッセージ）
select pg_temp.login('33333333-3333-3333-3333-333333333333');
insert into public.projects (id, name) values ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'よそのプロジェクト');
insert into public.main_items (id, project_id, kind, title)
values ('b9b9b9b9-0000-0000-0000-000000000099', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'task', 'よその項目');
insert into public.branches (id, project_id, title, created_by)
values ('c9c9c9c9-0000-0000-0000-000000000099', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'よその相談', '33333333-3333-3333-3333-333333333333');
insert into public.messages (id, branch_id, body)
values ('d9d9d9d9-0000-0000-0000-000000000099', 'c9c9c9c9-0000-0000-0000-000000000099', 'よその発言');

-- owner のプロジェクト A
select pg_temp.login('11111111-1111-1111-1111-111111111111');
insert into public.projects (id, name) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'AI から書く');
select public.add_member_by_email('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'member@test.local');
insert into public.main_items (id, project_id, kind, title)
values ('b1b1b1b1-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'task', '見積もりを出す');

create temp table t (k text primary key, v text);
grant all on t to authenticated, anon;

create or replace function pg_temp.v(p_k text) returns text language sql as $$
  select v from t where k = p_k;
$$;

-- ---------------------------------------------------------------
-- 発行（owner だけ）
-- ---------------------------------------------------------------
-- 1
select ok(
  has_function_privilege('authenticated', 'public.issue_agent_token(uuid, text)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.issue_agent_token(uuid, text)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.revoke_agent_token(uuid)', 'EXECUTE'),
  '発行・取り消しは authenticated だけが呼べる（anon は呼べない）'
);
-- 2（private スキーマは名前を引くこと自体が authenticated にはできないので、管理者として確かめる）
reset role;
select ok(
  not has_function_privilege('anon', 'private.agent_use_token(text, text, int)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'private.agent_use_token(text, text, int)', 'EXECUTE')
  and not has_schema_privilege('anon', 'private', 'USAGE')
  and not has_schema_privilege('authenticated', 'private', 'USAGE'),
  '内部用の agent_use_token はだれからも直接は呼べない（private スキーマにも入れない）'
);
select pg_temp.login('11111111-1111-1111-1111-111111111111');
-- 3
insert into t select 'issued', public.issue_agent_token('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', ' Claude Code 用 ')::text;
select ok(
  (pg_temp.v('issued')::jsonb ->> 'token') ~ '^bca_[0-9a-f]{64}$'
  and (pg_temp.v('issued')::jsonb ->> 'name') = 'Claude Code 用',
  'owner は発行でき、トークンの値（bca_ + 64 文字）が 1 回だけ返る'
);
insert into t values ('token', pg_temp.v('issued')::jsonb ->> 'token');
insert into t values ('token_id', pg_temp.v('issued')::jsonb ->> 'id');
-- 4
select is(
  (select row(t2.token_hint, t2.created_by, t2.revoked_at)::text from public.agent_tokens t2
   where t2.id = pg_temp.v('token_id')::uuid),
  row(left(pg_temp.v('token'), 10), '11111111-1111-1111-1111-111111111111'::uuid, null::timestamptz)::text,
  '一覧には先頭の数文字・作った人が入る'
);
-- 5
select throws_ok(
  $$ insert into public.agent_tokens (project_id, name, token_hash, token_hint)
     values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '直接', repeat('a', 64), 'bca_aaaaaa') $$,
  '42501', null, 'owner でも agent_tokens に直接は入れられない（発行は RPC だけ）'
);
-- 6
select throws_ok(
  format($$ update public.agent_tokens set revoked_at = null where id = %L $$, pg_temp.v('token_id')),
  '42501', null, 'agent_tokens を直接は直せない'
);
-- 7
select throws_ok(
  $$ select public.issue_agent_token('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '   ') $$,
  '22023', 'invalid_name', '名前が空なら発行できない'
);

select pg_temp.login('22222222-2222-2222-2222-222222222222');
-- 8
select throws_ok(
  $$ select public.issue_agent_token('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'member のトークン') $$,
  '42501', 'not_owner', 'owner でないメンバーは発行できない'
);
-- 9
select throws_ok(
  format($$ select public.revoke_agent_token(%L) $$, pg_temp.v('token_id')),
  '42501', 'not_owner', 'owner でないメンバーは取り消せない'
);
-- 10
select is(
  (select count(*)::int from public.agent_tokens where project_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  1, 'メンバーは一覧を見られる'
);
-- 11
select throws_ok(
  $$ select token_hash from public.agent_tokens $$,
  '42501', null, 'メンバーにもハッシュの列は見えない'
);
-- 12
select throws_ok(
  $$ select * from public.agent_tokens $$,
  '42501', null, 'select * もハッシュの列を含むので弾かれる（列を選んで読む）'
);

select pg_temp.login('33333333-3333-3333-3333-333333333333');
-- 13
select throws_ok(
  $$ select public.issue_agent_token('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'よそ者') $$,
  'P0002', 'not_found', 'メンバーでない人は発行できない（見つからない扱い）'
);
-- 14
select is(
  (select count(*)::int from public.agent_tokens where project_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  0, 'メンバーでない人には一覧が見えない'
);
-- 15
select throws_ok(
  format($$ select public.revoke_agent_token(%L) $$, pg_temp.v('token_id')),
  'P0002', 'not_found', 'メンバーでない人は取り消せない（見つからない扱い）'
);
-- stranger もプロジェクト B のトークンを持つ
insert into t values ('token_b', public.issue_agent_token('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'B 用') ->> 'token');

-- ---------------------------------------------------------------
-- anon（Route Handler）からトークンで書く
-- ---------------------------------------------------------------
select pg_temp.as_anon();
-- 16
select throws_ok(
  $$ select id from public.agent_tokens $$,
  '42501', null, 'anon は agent_tokens を読めない'
);
-- 17
select throws_ok(
  $$ select public.agent_get_context('not-a-hash', 100) $$,
  '28000', 'invalid_token', 'ハッシュの形でなければ invalid_token'
);
-- 18
select throws_ok(
  format($$ select public.agent_get_context(%L, 100) $$, repeat('0', 64)),
  '28000', 'invalid_token', '知らないハッシュは invalid_token'
);
-- 19
select throws_ok(
  format($$ select public.agent_get_context(%L, 100) $$, pg_temp.v('token')),
  '28000', 'invalid_token', 'ハッシュでなくトークンの値そのものを渡しても通らない'
);
-- 20
insert into t values ('ctx', public.agent_get_context(pg_temp.h(pg_temp.v('token')), 100)::text);
select is(
  (select row(c -> 'project' ->> 'name', jsonb_array_length(c -> 'main_items'), jsonb_array_length(c -> 'branches'))::text
   from (select pg_temp.v('ctx')::jsonb as c) x),
  row('AI から書く', 1, 0)::text,
  'context：そのプロジェクトの名前・未完了の main 項目・ブランチの一覧だけが返る'
);
-- 21
insert into t values ('created', public.agent_create_branch(
  pg_temp.h(pg_temp.v('token')), 100, ' 料金の相談 ', 'b1b1b1b1-0000-0000-0000-000000000001', '料金は月 1000 円でどうか')::text);
-- 確かめの読み出しはデータベースの管理者として行う（anon は表を読めない）
reset role;
select is(
  (select row(b.project_id, b.title, b.created_by, b.agent_token_id, b.origin, b.state)::text
   from public.branches b where b.id = (pg_temp.v('created')::jsonb ->> 'branch_id')::uuid),
  row('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'::uuid, '料金の相談', '11111111-1111-1111-1111-111111111111'::uuid,
      pg_temp.v('token_id')::uuid, 'chat'::public.branch_origin, 'discussing'::public.branch_state)::text,
  'ブランチを作れる。作成者はトークンを発行した人、agent_token_id に印が付く'
);
insert into t values ('branch', pg_temp.v('created')::jsonb ->> 'branch_id');
insert into t values ('msg1', pg_temp.v('created')::jsonb ->> 'message_id');
-- 22
select is(
  (select row(m.branch_id, m.user_id, m.agent_token_id)::text from public.messages m where m.id = pg_temp.v('msg1')::uuid),
  row(pg_temp.v('branch')::uuid, '11111111-1111-1111-1111-111111111111'::uuid, pg_temp.v('token_id')::uuid)::text,
  '最初のメッセージも、発行した人の名前で AI の印付きで入る'
);
-- 23
select pg_temp.as_anon();
insert into t values ('msg2', public.agent_post_message(pg_temp.h(pg_temp.v('token')), 100, pg_temp.v('branch')::uuid, '見積もりは済んだ') ->> 'message_id');
reset role;
select is(
  (select m.agent_token_id from public.messages m where m.id = pg_temp.v('msg2')::uuid),
  pg_temp.v('token_id')::uuid,
  'メッセージを送れる'
);
-- 24
select pg_temp.as_anon();
select is(
  (public.agent_add_draft_items(pg_temp.h(pg_temp.v('token')), 100, pg_temp.v('branch')::uuid, jsonb_build_array(
     jsonb_build_object('op', 'add', 'kind', 'decision', 'title', ' 月額 1000 円にする ', 'body', '理由',
       'source_message_ids', jsonb_build_array(pg_temp.v('msg1'))),
     jsonb_build_object('op', 'close', 'target_main_item_id', 'b1b1b1b1-0000-0000-0000-000000000001'),
     jsonb_build_object('op', 'add', 'kind', 'decision', 'title', '月額 1000 円にする')
   )) - 'merge_request_id'),
  '{"status": "draft", "added": 2, "duplicates": 1}'::jsonb,
  'マージ依頼の下書きを作って項目を足せる（重なりは外す）'
);
-- 25
reset role;
insert into t select 'mr', id::text from public.merge_requests where branch_id = pg_temp.v('branch')::uuid;
select is(
  (select row(r.status, r.created_by, r.agent_token_id, count(i.id), count(i.agent_token_id))::text
   from public.merge_requests r join public.merge_request_items i on i.merge_request_id = r.id
   where r.branch_id = pg_temp.v('branch')::uuid
   group by r.status, r.created_by, r.agent_token_id),
  row('draft'::public.merge_request_status, '11111111-1111-1111-1111-111111111111'::uuid,
      pg_temp.v('token_id')::uuid, 2::bigint, 2::bigint)::text,
  '下書きのまま（提出はしない）。下書きと項目に AI の印が付く'
);
-- 26
select is(
  (select row(count(*), count(*) filter (where status = 'open'))::text from public.main_items
   where project_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  row(1::bigint, 1::bigint)::text,
  '下書きを作っても main は変わらない'
);

-- ---------------------------------------------------------------
-- そのプロジェクトの中でしか書けない
-- ---------------------------------------------------------------
-- 27
select pg_temp.as_anon();
select throws_ok(
  format($$ select public.agent_post_message(%L, 100, 'c9c9c9c9-0000-0000-0000-000000000099', '越境') $$, pg_temp.h(pg_temp.v('token'))),
  'P0002', 'not_found', '別プロジェクトのブランチにはメッセージを送れない'
);
-- 28
select throws_ok(
  format($$ select public.agent_create_branch(%L, 100, '越境', 'b9b9b9b9-0000-0000-0000-000000000099') $$, pg_temp.h(pg_temp.v('token'))),
  '23514', 'parent_not_in_project', '別プロジェクトの項目からはブランチを作れない'
);
-- 29
select throws_ok(
  format($$ select public.agent_add_draft_items(%L, 100, 'c9c9c9c9-0000-0000-0000-000000000099', '[{"op":"add","kind":"task","title":"越境"}]') $$,
    pg_temp.h(pg_temp.v('token'))),
  'P0002', 'not_found', '別プロジェクトのブランチの下書きには足せない'
);
-- 30
select throws_ok(
  format($$ select public.agent_add_draft_items(%L, 100, %L, '[{"op":"close","target_main_item_id":"b9b9b9b9-0000-0000-0000-000000000099"}]') $$,
    pg_temp.h(pg_temp.v('token')), pg_temp.v('branch')),
  '23514', 'target_not_in_project', '別プロジェクトの main 項目を対象にできない'
);
-- 31
select throws_ok(
  format($$ select public.agent_add_draft_items(%L, 100, %L, '[{"op":"add","kind":"task","title":"根拠がよそ","source_message_ids":["d9d9d9d9-0000-0000-0000-000000000099"]}]') $$,
    pg_temp.h(pg_temp.v('token')), pg_temp.v('branch')),
  '23514', 'source_not_in_branch', '別のブランチのメッセージを根拠にできない'
);
-- 32
select throws_ok(
  format($$ select public.agent_add_draft_items(%L, 100, %L, '[{"op":"add","kind":"task","title":"よい"},{"op":"add","title":"種類が無い"}]') $$,
    pg_temp.h(pg_temp.v('token')), pg_temp.v('branch')),
  '22023', 'invalid_item', '形が合わない項目があれば全体をエラーにする'
);
-- 33
reset role;
select is(
  (select count(*)::int from public.merge_request_items i join public.merge_requests r on r.id = i.merge_request_id
   where r.branch_id = pg_temp.v('branch')::uuid),
  2, 'エラーのときは 1 件も入らない'
);
-- 34
select is(
  (select count(*)::int from public.messages where branch_id = 'c9c9c9c9-0000-0000-0000-000000000099'),
  1, '別プロジェクトには何も書かれていない'
);
-- 35
select pg_temp.as_anon();
select is(
  (public.agent_get_context(pg_temp.h(pg_temp.v('token_b')), 100) -> 'project' ->> 'name'),
  'よそのプロジェクト',
  'プロジェクト B のトークンは B だけを読む'
);

-- ---------------------------------------------------------------
-- マージ・main の変更・メンバーの操作はできない（anon には権限が無い）
-- ---------------------------------------------------------------
-- 36
select ok(
  not has_function_privilege('anon', 'public.merge_merge_request(uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.open_merge_request(uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.reject_merge_request(uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.quick_update_main_item(uuid, public.main_item_status, uuid, boolean, date, boolean, text)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.add_member_by_email(uuid, text)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.add_candidates_to_draft(uuid, jsonb)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.import_meeting(uuid, text, uuid, text[])', 'EXECUTE'),
  'anon はマージ・提出・却下・その場の変更・メンバーの追加・人用の下書きの RPC を呼べない'
);
-- 37
select throws_ok(
  format($$ select public.merge_merge_request(%L) $$, pg_temp.v('mr')),
  '42501', null, 'anon はマージできない'
);
-- 38
select throws_ok(
  $$ update public.main_items set title = '書き換え' where id = 'b1b1b1b1-0000-0000-0000-000000000001' $$,
  '42501', null, 'anon は main 項目を直接直せない'
);
-- 39
select throws_ok(
  $$ insert into public.main_items (project_id, kind, title) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'task', '直接') $$,
  '42501', null, 'anon は main 項目を直接足せない'
);
-- 40
select throws_ok(
  $$ delete from public.project_members where project_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' $$,
  '42501', null, 'anon はメンバーを外せない'
);
-- 41
select throws_ok(
  $$ insert into public.messages (branch_id, body) values ('c9c9c9c9-0000-0000-0000-000000000099', '直接') $$,
  '42501', null, 'anon はメッセージを直接は書けない（RPC だけ）'
);

-- ---------------------------------------------------------------
-- 画面からは AI の印を付けられない
-- ---------------------------------------------------------------
select pg_temp.login('22222222-2222-2222-2222-222222222222');
-- 42
select throws_ok(
  format($$ insert into public.messages (branch_id, body, agent_token_id) values (%L, 'なりすまし', %L) $$,
    pg_temp.v('branch'), pg_temp.v('token_id')),
  '42501', null, 'メンバーは agent_token_id を付けてメッセージを入れられない'
);
-- 43
select throws_ok(
  format($$ insert into public.merge_request_items (merge_request_id, op, kind, title, agent_token_id) values (%L, 'add', 'task', 'なりすまし', %L) $$,
    pg_temp.v('mr'), pg_temp.v('token_id')),
  '42501', null, 'メンバーは agent_token_id を付けて下書きの項目を入れられない'
);
-- 44
select lives_ok(
  format($$ insert into public.merge_request_items (merge_request_id, op, kind, title) values (%L, 'add', 'task', '人が足した') $$,
    pg_temp.v('mr')),
  'agent_token_id を付けなければ、今まで通り下書きの項目を入れられる'
);
-- 45
select is(
  (select row(last_used_at is not null, revoked_at)::text from public.agent_tokens where id = pg_temp.v('token_id')::uuid),
  row(true, null::timestamptz)::text,
  '最後に使った時刻が記録される'
);

-- ---------------------------------------------------------------
-- レビュー待ちの下書きには足せない
-- ---------------------------------------------------------------
select public.open_merge_request(pg_temp.v('mr')::uuid);
select pg_temp.as_anon();
-- 46
select throws_ok(
  format($$ select public.agent_add_draft_items(%L, 100, %L, '[{"op":"add","kind":"task","title":"後から"}]') $$,
    pg_temp.h(pg_temp.v('token')), pg_temp.v('branch')),
  '55000', 'merge_request_open', 'レビュー待ちのマージ依頼には足せない'
);

-- ---------------------------------------------------------------
-- 回数の上限
-- ---------------------------------------------------------------
-- 47（ここまでで、このトークンは今日 4 回使った：context・作成・送信・下書き。失敗した呼び出しは数えない）
select throws_ok(
  format($$ select public.agent_get_context(%L, 4) $$, pg_temp.h(pg_temp.v('token'))),
  '54000', 'rate_limited', '上限に達したら rate_limited'
);
-- 48
select throws_ok(
  format($$ select public.agent_get_context(%L, 0) $$, pg_temp.h(pg_temp.v('token'))),
  '22023', 'invalid_limit', '上限が 1 より小さければ invalid_limit'
);
-- 49
select lives_ok(
  format($$ select public.agent_get_context(%L, 5) $$, pg_temp.h(pg_temp.v('token'))),
  '上限の内なら呼べる'
);

-- ---------------------------------------------------------------
-- 取り消し済み・発行した人がメンバーでないトークンは弾く
-- ---------------------------------------------------------------
select pg_temp.login('11111111-1111-1111-1111-111111111111');
-- 50
select ok(
  (public.revoke_agent_token(pg_temp.v('token_id')::uuid) ->> 'revoked_at') is not null,
  'owner は取り消せる'
);
select pg_temp.as_anon();
-- 51
select throws_ok(
  format($$ select public.agent_post_message(%L, 100, %L, '取り消し後') $$, pg_temp.h(pg_temp.v('token')), pg_temp.v('branch')),
  '28000', 'token_revoked', '取り消し済みのトークンでは書けない'
);

-- 「発行した人がメンバーでなくなった」：member を A の 2 人目の owner にして発行させ、そのあと A から外す
-- （owner は自分では抜けられないので、外すのはデータベースの管理者として行う）
reset role;
update public.project_members set role = 'owner'
where project_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and user_id = '22222222-2222-2222-2222-222222222222';
select pg_temp.login('22222222-2222-2222-2222-222222222222');
insert into t values ('token_c', public.issue_agent_token('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '2 人目の owner の') ->> 'token');
select pg_temp.as_anon();
-- 52
select lives_ok(
  format($$ select public.agent_get_context(%L, 100) $$, pg_temp.h(pg_temp.v('token_c'))),
  '発行した人がメンバーのあいだは使える'
);
reset role;
delete from public.project_members
where project_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and user_id = '22222222-2222-2222-2222-222222222222';
select pg_temp.as_anon();
-- 53
select throws_ok(
  format($$ select public.agent_create_branch(%L, 100, '抜けた人のトークン') $$, pg_temp.h(pg_temp.v('token_c'))),
  '42501', 'token_inactive', '発行した人がメンバーでなくなったトークンでは書けない'
);

-- 54
select is(
  encode(sha256(convert_to('abc', 'UTF8')), 'hex'),
  'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  'ハッシュの計算は Route Handler（tests/unit/agent-handlers.test.ts）と同じ値になる'
);

select * from finish();
rollback;
