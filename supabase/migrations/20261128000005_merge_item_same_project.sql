-- branchchat：マージ依頼の項目は、同じプロジェクトの main 項目だけを指せる（レビューの指摘 9）
--
-- merge_request_items.target_main_item_id は外部キーだけなので、別プロジェクトの main_items.id も入ってしまう
-- （外部キーの確認は RLS を通らない）。次の作業で作るマージの RPC がこの id を信じると、
-- 他のプロジェクトの main を書き換えられる。入れる時点で弾いておく。

create or replace function public.check_merge_item_same_project()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.target_main_item_id is null then
    return new;
  end if;

  if not exists (
    select 1
    from public.merge_requests r
    join public.branches b on b.id = r.branch_id
    join public.main_items i on i.project_id = b.project_id
    where r.id = new.merge_request_id
      and i.id = new.target_main_item_id
  ) then
    raise exception 'target_not_in_project' using errcode = '23514';
  end if;

  return new;
end;
$$;

revoke execute on function public.check_merge_item_same_project() from public, anon, authenticated;

create trigger merge_request_items_same_project
  before insert or update of target_main_item_id, merge_request_id on public.merge_request_items
  for each row execute function public.check_merge_item_same_project();
