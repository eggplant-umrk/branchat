-- 放置の設定（projects.stale_after_days）のテスト（pgTAP）
-- owner（プロジェクトを作る）と member（招待される）の2人

begin;
create extension if not exists pgtap with schema extensions;

select plan(8);

insert into auth.users (id, email, raw_user_meta_data, aud, role)
values
  ('11111111-1111-1111-1111-111111111111', 'owner@test.local', '{}', 'authenticated', 'authenticated'),
  ('22222222-2222-2222-2222-222222222222', 'member@test.local', '{}', 'authenticated', 'authenticated');

create or replace function pg_temp.login(p_user uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
$$;

-- owner がプロジェクトを作り、member を招待する
select pg_temp.login('11111111-1111-1111-1111-111111111111');
insert into public.projects (id, name) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '放置のテスト');
select public.add_member_by_email('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'member@test.local');

select is((select stale_after_days from public.projects where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  7, '放置とみなす日数の既定は 7');

select lives_ok($$
  update public.projects set stale_after_days = 14 where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
$$, 'owner は放置とみなす日数を変えられる');

select is((select stale_after_days from public.projects where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  14, '変えた日数が入っている');

select lives_ok($$
  update public.projects set name = '放置のテスト（改）' where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
$$, '既存の権限は壊れていない：owner はプロジェクト名も変えられる');

select throws_ok($$
  update public.projects set stale_after_days = 0 where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
$$, '23514', null, '0 日は拒否される');

select throws_ok($$
  update public.projects set stale_after_days = 366 where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
$$, '23514', null, '366 日は拒否される');

-- member：ポリシーで 0 行になり、値は変わらない
select pg_temp.login('22222222-2222-2222-2222-222222222222');
update public.projects set stale_after_days = 30 where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
select is((select stale_after_days from public.projects where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  14, 'member は放置とみなす日数を変えられない');

-- 作成者は相変わらず書き換えられない
select pg_temp.login('11111111-1111-1111-1111-111111111111');
select throws_ok($$
  update public.projects set created_by = '22222222-2222-2222-2222-222222222222'
  where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
$$, '42501', null, '列の権限を足しても、作成者は書き換えられないまま');

select * from finish();
rollback;
