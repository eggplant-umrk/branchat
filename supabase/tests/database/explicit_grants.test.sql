-- migration 0022（表の権限をはっきり書く）のテスト（pgTAP）
-- 新しいクラウドの Supabase では既定の権限が付かないので、画面が使う権限が migration で付いていることを確かめる
begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

select ok(has_table_privilege('authenticated', 'public.projects', 'select'), 'ログインした人はプロジェクトを読める（どの行かは RLS）');
select ok(has_table_privilege('authenticated', 'public.messages', 'select'), '発言を読める（リアルタイムにも要る）');
select ok(has_column_privilege('authenticated', 'public.messages', 'body', 'insert'), '発言を書ける（列を絞ったまま）');
select ok(not has_column_privilege('authenticated', 'public.main_items', 'replaces_item_id', 'insert'), '置き換えの列は画面から直接書けない');
select ok(
  not exists (
    select 1 from information_schema.role_table_grants
    where table_schema = 'public' and grantee in ('anon', 'authenticated')
      and privilege_type in ('TRUNCATE', 'TRIGGER', 'REFERENCES')
  ),
  'TRUNCATE・TRIGGER・REFERENCES はどの表にも付いていない');
select ok(not has_table_privilege('anon', 'public.projects', 'select'), 'ログインしていない人はプロジェクトの表を読めない');

select * from finish();
rollback;
