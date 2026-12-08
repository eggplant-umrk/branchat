-- スキーマと Realtime の設定のテスト（pgTAP）
begin;
create extension if not exists pgtap with schema extensions;

select plan(5);

select ok(
  exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages'),
  'messages は supabase_realtime の対象'
);

select is(
  (select count(*)::int from pg_tables t
   where t.schemaname = 'public'
     and t.tablename in ('profiles','projects','project_members','main_items','branches','messages',
                         'merge_requests','merge_request_items','main_history')
     and t.rowsecurity),
  9, '全テーブルで RLS が有効'
);

select ok(
  (select prosecdef from pg_proc where proname = 'is_project_member' and pronamespace = 'public'::regnamespace),
  'is_project_member は security definer'
);

select ok(
  (select proconfig @> array['search_path=""'] from pg_proc where proname = 'add_member_by_email' and pronamespace = 'public'::regnamespace),
  'add_member_by_email は search_path を固定している'
);

select ok(
  not has_function_privilege('anon', 'public.add_member_by_email(uuid, text)', 'execute'),
  'anon は add_member_by_email を呼べない'
);

select * from finish();
rollback;
