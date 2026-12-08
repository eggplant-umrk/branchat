-- RLS のテスト（pgTAP）。npm run db:test（= supabase test db）で流す。
-- 3人：owner（プロジェクトを作る）、member（招待される）、stranger（無関係）

begin;
create extension if not exists pgtap with schema extensions;

select plan(41);

-- ---------------------------------------------------------------
-- 準備：ユーザー（テスト用に auth.users へ直接入れる。トランザクションごと捨てる）
-- ---------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data, aud, role)
values
  ('11111111-1111-1111-1111-111111111111', 'owner@test.local', '{"display_name":"オーナー"}', 'authenticated', 'authenticated'),
  ('22222222-2222-2222-2222-222222222222', 'member@test.local', '{}', 'authenticated', 'authenticated'),
  ('33333333-3333-3333-3333-333333333333', 'stranger@test.local', '{}', 'authenticated', 'authenticated');

-- 1. profiles はトリガーで作られる
select is((select count(*)::int from public.profiles where id in (
  '11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222', '33333333-3333-3333-3333-333333333333')),
  3, 'auth.users に入れると profiles ができる');
select is((select display_name from public.profiles where id = '11111111-1111-1111-1111-111111111111'),
  'オーナー', '表示名は user_metadata.display_name から');
select is((select display_name from public.profiles where id = '22222222-2222-2222-2222-222222222222'),
  'member', '表示名が無ければメールの @ の前');

-- ログインした人になりきる
create or replace function pg_temp.login(p_user uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
$$;

-- ---------------------------------------------------------------
-- owner：プロジェクトを作る
-- ---------------------------------------------------------------
select pg_temp.login('11111111-1111-1111-1111-111111111111');

select lives_ok($$
  insert into public.projects (id, name) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'テストのプロジェクト')
$$, 'owner はプロジェクトを作れる');

select is((select role::text from public.project_members
  where project_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and user_id = '11111111-1111-1111-1111-111111111111'),
  'owner', '作った人は自動で owner になる');

select throws_ok($$
  insert into public.projects (name, created_by) values ('なりすまし', '22222222-2222-2222-2222-222222222222')
$$, '42501', null, '他人の名前ではプロジェクトを作れない');

select lives_ok($$
  insert into public.main_items (id, project_id, kind, title)
  values ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'task', '料金を決める')
$$, 'owner は main 項目を足せる');

select lives_ok($$
  insert into public.branches (id, project_id, title, parent_main_item_id)
  values ('cccccccc-cccc-cccc-cccc-cccccccccccc', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '料金の相談', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb')
$$, 'owner は main 項目からブランチを切れる');

select lives_ok($$
  insert into public.messages (branch_id, body) values ('cccccccc-cccc-cccc-cccc-cccccccccccc', 'はじめます')
$$, 'owner はメッセージを書ける');

select isnt((select last_message_at from public.branches where id = 'cccccccc-cccc-cccc-cccc-cccccccccccc'),
  null, 'メッセージが入ると branches.last_message_at が更新される');

-- 招待
select throws_ok($$ select public.add_member_by_email('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'nobody@test.local') $$,
  'P0002', 'user_not_found', '存在しないメールは user_not_found');

select is((public.add_member_by_email('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'MEMBER@test.local') ->> 'status'),
  'added', 'owner はメールで既存ユーザーを追加できる（大文字小文字は無視）');

select is((public.add_member_by_email('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'member@test.local') ->> 'status'),
  'already_member', '2回目は already_member');

select throws_ok($$
  insert into public.project_members (project_id, user_id) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '33333333-3333-3333-3333-333333333333')
$$, '42501', null, 'project_members に直接は入れられない（RPC を使う）');

-- ---------------------------------------------------------------
-- member：読める・書ける・招待はできない
-- ---------------------------------------------------------------
select pg_temp.login('22222222-2222-2222-2222-222222222222');

select is((select count(*)::int from public.projects where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 1, 'member はプロジェクトが見える');
select is((select count(*)::int from public.messages where branch_id = 'cccccccc-cccc-cccc-cccc-cccccccccccc'), 1, 'member はメッセージが見える');
select is((select count(*)::int from public.profiles where id = '11111111-1111-1111-1111-111111111111'), 1, 'member は同じプロジェクトの人の profile が見える');

select lives_ok($$
  insert into public.messages (branch_id, body) values ('cccccccc-cccc-cccc-cccc-cccccccccccc', '参加しました')
$$, 'member はメッセージを書ける');

select throws_ok($$
  insert into public.messages (branch_id, user_id, body)
  values ('cccccccc-cccc-cccc-cccc-cccccccccccc', '11111111-1111-1111-1111-111111111111', 'なりすまし')
$$, '42501', null, 'member は他人の名前でメッセージを書けない');

select throws_ok($$ select public.add_member_by_email('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'stranger@test.local') $$,
  '42501', 'not_owner', 'member は招待できない');

-- member は main 項目を消せない（owner だけ）。RLS で 0 行になる
delete from public.main_items where id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
select is((select count(*)::int from public.main_items where id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'), 1, 'member は main 項目を消せない');

-- ---------------------------------------------------------------
-- stranger：何も見えない・書けない
-- ---------------------------------------------------------------
select pg_temp.login('33333333-3333-3333-3333-333333333333');

select is((select count(*)::int from public.projects), 0, 'stranger にはプロジェクトが見えない');
select is((select count(*)::int from public.project_members), 0, 'stranger にはメンバーが見えない');
select is((select count(*)::int from public.main_items), 0, 'stranger には main 項目が見えない');
select is((select count(*)::int from public.branches), 0, 'stranger にはブランチが見えない');
select is((select count(*)::int from public.messages), 0, 'stranger にはメッセージが見えない');
select is((select count(*)::int from public.profiles where id <> '33333333-3333-3333-3333-333333333333'), 0, 'stranger には他人の profile が見えない');

select throws_ok($$
  insert into public.messages (branch_id, body) values ('cccccccc-cccc-cccc-cccc-cccccccccccc', '割り込み')
$$, '42501', null, 'stranger はメッセージを書けない');

select throws_ok($$
  insert into public.branches (project_id, title) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '割り込み')
$$, '42501', null, 'stranger はブランチを作れない');

update public.projects set name = '乗っ取り' where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
select pg_temp.login('11111111-1111-1111-1111-111111111111');
select is((select name from public.projects where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 'テストのプロジェクト', 'stranger はプロジェクト名を変えられない');

-- ---------------------------------------------------------------
-- 別プロジェクトの項目からブランチは切れない（複合外部キー）
-- ---------------------------------------------------------------
select pg_temp.login('33333333-3333-3333-3333-333333333333');
insert into public.projects (id, name) values ('dddddddd-dddd-dddd-dddd-dddddddddddd', 'stranger のプロジェクト');
select throws_ok($$
  insert into public.branches (project_id, title, parent_main_item_id)
  values ('dddddddd-dddd-dddd-dddd-dddddddddddd', '他人の項目から', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb')
$$, '23503', null, '別プロジェクトの main 項目を親にできない');

-- ---------------------------------------------------------------
-- anon：何も見えない
-- ---------------------------------------------------------------
select set_config('role', 'anon', true), set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok($$ select count(*) from public.messages $$, '42501', null, 'anon は messages を読めない');

-- ---------------------------------------------------------------
-- 動かしてはいけない列（レビューで見つかった穴）
-- stranger は自分のプロジェクト dddd を持っている。owner も dddd に入れて「両方のメンバー」を作る
-- ---------------------------------------------------------------
select pg_temp.login('33333333-3333-3333-3333-333333333333');
select public.add_member_by_email('dddddddd-dddd-dddd-dddd-dddddddddddd', 'owner@test.local');

select pg_temp.login('11111111-1111-1111-1111-111111111111');
select throws_ok($$
  update public.branches set project_id = 'dddddddd-dddd-dddd-dddd-dddddddddddd'
  where id = 'cccccccc-cccc-cccc-cccc-cccccccccccc'
$$, '42501', null, '両方のメンバーでも、ブランチを別プロジェクトへ移せない');

select throws_ok($$
  update public.branches set created_by = '22222222-2222-2222-2222-222222222222'
  where id = 'cccccccc-cccc-cccc-cccc-cccccccccccc'
$$, '42501', null, 'ブランチの作成者を書き換えられない');

select throws_ok($$
  update public.main_items set project_id = 'dddddddd-dddd-dddd-dddd-dddddddddddd'
  where id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'
$$, '42501', null, 'main 項目を別プロジェクトへ移せない');

select throws_ok($$
  update public.projects set created_by = '33333333-3333-3333-3333-333333333333'
  where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
$$, '42501', null, 'owner でもプロジェクトの作成者を書き換えられない');

select lives_ok($$
  -- merge_pending・merged はマージ依頼の RPC だけが書く（migration 0009）ので、手で変えられる stale で確かめる
  update public.branches set title = '料金の相談（続き）', state = 'stale'
  where id = 'cccccccc-cccc-cccc-cccc-cccccccccccc'
$$, '題名と状態は直せる');

-- migration 0013 から、main 項目は直接 UPDATE できない（中身はマージ依頼、状態などは quick_update_main_item で、
-- どちらも履歴に残す）。0004 のころは「中身と状態は直せる」を確かめていた
select throws_ok($$
  update public.main_items set status = 'done', title = '料金を決めた'
  where id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'
$$, '42501', null, 'main 項目の中身と状態は直接は直せない（RPC を使う）');

select pg_temp.login('33333333-3333-3333-3333-333333333333');
select is((select count(*)::int from public.messages where branch_id = 'cccccccc-cccc-cccc-cccc-cccccccccccc'), 0,
  'ブランチは動いていないので、stranger にはメッセージが見えないまま');

-- ---------------------------------------------------------------
-- マージ依頼の項目は、同じプロジェクトの main 項目だけを指せる
-- ---------------------------------------------------------------
select pg_temp.login('11111111-1111-1111-1111-111111111111');
insert into public.main_items (id, project_id, kind, title)
values ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 'dddddddd-dddd-dddd-dddd-dddddddddddd', 'decision', 'dddd の項目');
insert into public.merge_requests (id, branch_id)
values ('ffffffff-ffff-ffff-ffff-ffffffffffff', 'cccccccc-cccc-cccc-cccc-cccccccccccc');

select lives_ok($$
  insert into public.merge_request_items (merge_request_id, op, target_main_item_id)
  values ('ffffffff-ffff-ffff-ffff-ffffffffffff', 'close', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb')
$$, 'マージ依頼の項目は、同じプロジェクトの main 項目を指せる');

select throws_ok($$
  insert into public.merge_request_items (merge_request_id, op, target_main_item_id)
  values ('ffffffff-ffff-ffff-ffff-ffffffffffff', 'close', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee')
$$, '23514', 'target_not_in_project', 'マージ依頼の項目は、別プロジェクトの main 項目を指せない');

select * from finish();
rollback;
