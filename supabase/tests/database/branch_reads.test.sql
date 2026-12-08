-- 話し合いごとの新しい発言の数（branch_reads・mark_branch_read・branch_unread_counts。migration 0034）のテスト（pgTAP）
-- 3人：owner（プロジェクトを作る）、member（招待される）、stranger（無関係）。最後に、デモに入った 1 人
-- テストのトランザクションの中では now() が変わらないので、時刻は手で動かす

begin;
create extension if not exists pgtap with schema extensions;

select plan(38);

insert into auth.users (id, email, raw_user_meta_data, aud, role)
values
  ('11111111-1111-1111-1111-111111111111', 'owner@test.local', '{}', 'authenticated', 'authenticated'),
  ('22222222-2222-2222-2222-222222222222', 'member@test.local', '{}', 'authenticated', 'authenticated'),
  ('33333333-3333-3333-3333-333333333333', 'stranger@test.local', '{}', 'authenticated', 'authenticated');
insert into auth.users (id, email, raw_user_meta_data, is_anonymous, created_at, aud, role)
values ('a1111111-1111-4111-8111-111111111111', null, '{}', true, now(), 'authenticated', 'authenticated');

create or replace function pg_temp.login(p_user uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
$$;
create or replace function pg_temp.login_anon(p_user uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims',
                    json_build_object('sub', p_user, 'role', 'authenticated', 'is_anonymous', true)::text, true);
$$;

-- 話し合い p_branch の新しい発言の数（返らなければ 0）
create or replace function pg_temp.unread(p_branch uuid) returns int language sql as $$
  select coalesce((
    select c.unread from public.branch_unread_counts('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa') c
    where c.branch_id = p_branch
  ), 0);
$$;

select pg_temp.login('11111111-1111-1111-1111-111111111111');
insert into public.projects (id, name) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '新しい発言のテスト');
select public.add_member_by_email('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'member@test.local');
insert into public.branches (id, project_id, title) values
  ('bbbbbbbb-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '話し合い 1'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '話し合い 2');

-- owner は 10 日前から、member は 5 日前から。話し合い 1 は 8 日前、話し合い 2 は 2 日前に作った
reset role;
update public.project_members set created_at = now() - interval '10 days'
where user_id = '11111111-1111-1111-1111-111111111111';
update public.project_members set created_at = now() - interval '5 days'
where user_id = '22222222-2222-2222-2222-222222222222';
update public.branches set created_at = now() - interval '8 days' where id = 'bbbbbbbb-0000-0000-0000-000000000001';
update public.branches set created_at = now() - interval '2 days' where id = 'bbbbbbbb-0000-0000-0000-000000000002';

-- 話し合い 1：owner の発言が、member が入る前に 2 つ・入った後に 3 つ。member の発言が 1 つ
-- 話し合い 2：作る前の時刻の発言（見本のような昔の発言）が 1 つ、作ったのと同じ時刻の発言（議事録など）が 1 つ、後に 1 つ
insert into public.messages (branch_id, user_id, body, created_at) values
  ('bbbbbbbb-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', '昔 1', now() - interval '7 days'),
  ('bbbbbbbb-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', '昔 2', now() - interval '6 days'),
  ('bbbbbbbb-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', '新 1', now() - interval '4 days'),
  ('bbbbbbbb-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', '新 2', now() - interval '3 days'),
  ('bbbbbbbb-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', '返事', now() - interval '2 days'),
  ('bbbbbbbb-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', '新 3', now() - interval '1 day'),
  ('bbbbbbbb-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', '作る前', now() - interval '3 days'),
  ('bbbbbbbb-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', '議事録', now() - interval '2 days'),
  ('bbbbbbbb-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', '補足', now() - interval '1 day');

-- ---------------------------------------------------------------
-- 作りの確認
-- ---------------------------------------------------------------
select ok(
  (select c.relrowsecurity from pg_class c where c.oid = 'public.branch_reads'::regclass),
  'branch_reads は RLS が有効'
);
select ok(
  (select p.prosecdef and p.proconfig @> array['search_path=""']
   from pg_proc p where p.oid = 'public.mark_branch_read(uuid)'::regprocedure),
  'mark_branch_read は security definer で search_path を固定している'
);
select ok(
  (select p.prosecdef and p.proconfig @> array['search_path=""']
   from pg_proc p where p.oid = 'public.branch_unread_counts(uuid)'::regprocedure),
  'branch_unread_counts は security definer で search_path を固定している'
);
select is(
  (select provolatile::text from pg_proc where oid = 'public.branch_unread_counts(uuid)'::regprocedure),
  's',
  'branch_unread_counts は書き込まない（stable）'
);
select ok(not has_table_privilege('anon', 'public.branch_reads', 'select'), 'anon は branch_reads を読めない');
select ok(
  has_table_privilege('authenticated', 'public.branch_reads', 'select')
  and not has_table_privilege('authenticated', 'public.branch_reads', 'insert')
  and not has_table_privilege('authenticated', 'public.branch_reads', 'update')
  and not has_table_privilege('authenticated', 'public.branch_reads', 'delete'),
  'ログインした人は branch_reads を読むだけ'
);

-- ---------------------------------------------------------------
-- 数え始め（読んだ印が無いとき）と、自分の発言
-- ---------------------------------------------------------------
select pg_temp.login('22222222-2222-2222-2222-222222222222');
select is(pg_temp.unread('bbbbbbbb-0000-0000-0000-000000000001'), 3,
  'member：メンバーになる前の発言と自分の発言は数えない');
select is(pg_temp.unread('bbbbbbbb-0000-0000-0000-000000000002'), 2,
  'member：話し合いを作る前の時刻の発言は数えない（作ったのと同じ時刻の発言は数える）');

select pg_temp.login('11111111-1111-1111-1111-111111111111');
select is(pg_temp.unread('bbbbbbbb-0000-0000-0000-000000000001'), 1, 'owner：数えるのは member の発言だけ');
select is(
  (select count(*)::int from public.branch_unread_counts('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')),
  1,
  '自分の発言しか無い話し合いの行は返らない（0 件は返さない）'
);

-- ---------------------------------------------------------------
-- 読んだら 0。ほかの話し合い・ほかの人には関わらない
-- ---------------------------------------------------------------
select pg_temp.login('22222222-2222-2222-2222-222222222222');
select lives_ok($$ select public.mark_branch_read('bbbbbbbb-0000-0000-0000-000000000001') $$, 'member は読んだ印を付けられる');
select is(
  (select last_read_at from public.branch_reads where branch_id = 'bbbbbbbb-0000-0000-0000-000000000001'),
  now(),
  '読んだ時刻は今'
);
select is(pg_temp.unread('bbbbbbbb-0000-0000-0000-000000000001'), 0, '読んだら 0');
select is(pg_temp.unread('bbbbbbbb-0000-0000-0000-000000000002'), 2, '読んでいない話し合いの数はそのまま');
select pg_temp.login('11111111-1111-1111-1111-111111111111');
select is(pg_temp.unread('bbbbbbbb-0000-0000-0000-000000000001'), 1, 'owner の数は、member が読んでも変わらない');

-- 読んだ後の発言だけ数える（読んだ時刻を 36 時間前にすると「新 3」だけ）
reset role;
update public.branch_reads set last_read_at = now() - interval '36 hours'
where user_id = '22222222-2222-2222-2222-222222222222';
select pg_temp.login('22222222-2222-2222-2222-222222222222');
select is(pg_temp.unread('bbbbbbbb-0000-0000-0000-000000000001'), 1, '読んだ後の発言だけ数える');

-- 読んだ時刻と同じ時刻の発言は、読んだもの
reset role;
update public.branch_reads set last_read_at = now() - interval '1 day'
where user_id = '22222222-2222-2222-2222-222222222222';
select pg_temp.login('22222222-2222-2222-2222-222222222222');
select is(pg_temp.unread('bbbbbbbb-0000-0000-0000-000000000001'), 0, '読んだ時刻ちょうどの発言は数えない');

-- 外れて入り直した人（読んだ印が、入り直した時刻より古い）：入り直した後だけ
reset role;
update public.branch_reads set last_read_at = now() - interval '9 days'
where user_id = '22222222-2222-2222-2222-222222222222';
update public.project_members set created_at = now() - interval '2 days'
where user_id = '22222222-2222-2222-2222-222222222222';
select pg_temp.login('22222222-2222-2222-2222-222222222222');
select is(pg_temp.unread('bbbbbbbb-0000-0000-0000-000000000001'), 1, '入り直した人は、入り直した後の発言だけ数える');

-- 時刻は戻さない
reset role;
update public.branch_reads set last_read_at = now() + interval '1 hour'
where user_id = '22222222-2222-2222-2222-222222222222';
select pg_temp.login('22222222-2222-2222-2222-222222222222');
select public.mark_branch_read('bbbbbbbb-0000-0000-0000-000000000001');
select is(
  (select last_read_at from public.branch_reads where branch_id = 'bbbbbbbb-0000-0000-0000-000000000001'),
  now() + interval '1 hour',
  '保存されている時刻より前には戻さない'
);

-- 退会した人の発言（user_id が null）は数える。100 で頭打ち
reset role;
insert into public.messages (branch_id, user_id, body, created_at)
select 'bbbbbbbb-0000-0000-0000-000000000002', null, '退会した人 ' || i, now() - interval '1 hour'
from generate_series(1, 150) i;
select pg_temp.login('11111111-1111-1111-1111-111111111111');
select is(pg_temp.unread('bbbbbbbb-0000-0000-0000-000000000002'), 100, '退会した人の発言も数え、100 で頭打ち');

-- ---------------------------------------------------------------
-- 自分の行だけ。直接は書けない
-- ---------------------------------------------------------------
select is((select count(*)::int from public.branch_reads), 0, 'owner には member の行が見えない');
select public.mark_branch_read('bbbbbbbb-0000-0000-0000-000000000001');
select is((select count(*)::int from public.branch_reads), 1, 'owner に見えるのは自分の行だけ');
select throws_ok($$
  insert into public.branch_reads (branch_id, user_id, last_read_at)
  values ('bbbbbbbb-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', now())
$$, '42501', null, '自分の行でも直接は入れられない');
select throws_ok($$
  insert into public.branch_reads (branch_id, user_id, last_read_at)
  values ('bbbbbbbb-0000-0000-0000-000000000002', '22222222-2222-2222-2222-222222222222', now())
$$, '42501', null, 'ほかの人の行は入れられない');
select throws_ok($$
  update public.branch_reads set last_read_at = now() - interval '1 day'
$$, '42501', null, '直接は書き換えられない');
select throws_ok($$
  delete from public.branch_reads
$$, '42501', null, '直接は消せない');

-- ---------------------------------------------------------------
-- メンバーでない人・ログインしていない人
-- ---------------------------------------------------------------
select pg_temp.login('33333333-3333-3333-3333-333333333333');
select is(
  (select count(*)::int from public.branch_unread_counts('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')),
  0,
  'メンバーでない人には 0 行'
);
select throws_ok($$
  select public.mark_branch_read('bbbbbbbb-0000-0000-0000-000000000001')
$$, 'P0002', 'not_found', 'メンバーでない人は読んだ印を付けられない（話し合いがあるかも見せない）');
select throws_ok($$
  select public.mark_branch_read('bbbbbbbb-0000-0000-0000-0000000000ff')
$$, 'P0002', 'not_found', '無い話し合いも同じ not_found');

select set_config('request.jwt.claims', '', true);
select throws_ok($$
  select public.mark_branch_read('bbbbbbbb-0000-0000-0000-000000000001')
$$, '28000', 'not_authenticated', 'ログインしていなければ not_authenticated');
select is(
  (select count(*)::int from public.branch_unread_counts('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')),
  0,
  'ログインしていなければ 0 行'
);

reset role;
set local role anon;
select throws_ok($$
  select public.mark_branch_read('bbbbbbbb-0000-0000-0000-000000000001')
$$, '42501', null, 'anon は mark_branch_read を呼べない');
select throws_ok($$
  select public.branch_unread_counts('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')
$$, '42501', null, 'anon は branch_unread_counts を呼べない');

-- ---------------------------------------------------------------
-- 外れた人は 0 行になる。話し合いを消すと読んだ印も消える
-- ---------------------------------------------------------------
reset role;
delete from public.project_members where user_id = '22222222-2222-2222-2222-222222222222';
select pg_temp.login('22222222-2222-2222-2222-222222222222');
select is(
  (select count(*)::int from public.branch_unread_counts('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')),
  0,
  'メンバーから外れた人には 0 行'
);
reset role;
delete from public.branches where id = 'bbbbbbbb-0000-0000-0000-000000000001';
select is((select count(*)::int from public.branch_reads), 0, '話し合いを消すと、読んだ印も消える');

-- ---------------------------------------------------------------
-- デモ：入ったときの見本の発言は、入った人にも、あとから入った 2 人目にも新しくない
-- ---------------------------------------------------------------
select pg_temp.login_anon('a1111111-1111-4111-8111-111111111111');
select set_config('test.demo', public.create_demo_project('sales')::text, true);
select is(
  (select count(*)::int from public.branch_unread_counts(current_setting('test.demo')::uuid)),
  0,
  'デモに入った人：見本の発言は新しくない'
);
-- 2 人目（デモの合言葉の手順は demo_perspective のテストが見るので、ここではメンバーの行だけ足す）
reset role;
insert into public.project_members (project_id, user_id)
values (current_setting('test.demo')::uuid, '33333333-3333-3333-3333-333333333333');
select pg_temp.login('33333333-3333-3333-3333-333333333333');
select is(
  (select count(*)::int from public.branch_unread_counts(current_setting('test.demo')::uuid)),
  0,
  '2 人目：入る前からある見本の発言は新しくない'
);
-- 入った後の 1 人目の発言は新しい
reset role;
insert into public.messages (branch_id, user_id, body, created_at)
select b.id, 'a1111111-1111-4111-8111-111111111111', '入った後の発言', now() + interval '1 minute'
from public.branches b where b.project_id = current_setting('test.demo')::uuid limit 1;
select pg_temp.login('33333333-3333-3333-3333-333333333333');
select is(
  (select sum(c.unread)::int from public.branch_unread_counts(current_setting('test.demo')::uuid) c),
  1,
  '2 人目：入った後の発言だけ 1 件'
);

select * from finish();
rollback;
