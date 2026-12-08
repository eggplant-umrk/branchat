-- branchchat：ユーザーを削除できるようにする（docs/decisions.md「ユーザーの削除」）
--
-- これまでは、発言・ブランチ作成・マージ依頼・プロジェクト作成をした人は、外部キーに on delete の指定が
-- 無いため auth.users から消せなかった（消そうとすると外部キー違反）。
-- 消した人の書いたもの・作ったものは残し、「だれが」の参照だけを null にする。画面では「（退会したユーザー）」と出す。
--
-- profiles（= auth.users と 1 対 1、auth.users を消すと profiles も消える）を参照する外部キーの洗い出し
--   変えるもの（on delete の指定が無かった。not null も外す）
--     projects.created_by           作った人
--     branches.created_by           作った人
--     messages.user_id              発言した人
--     merge_requests.created_by     依頼を作った人
--     merge_requests.merged_by      マージした人（もともと null 可）
--   変えないもの（すでに指定がある）
--     main_items.assignee_id・ball_holder_id               on delete set null
--     merge_request_items.assignee_id・ball_holder_id      on delete set null
--     main_history.changed_by                              on delete set null（migration 0011）
--     project_members.user_id                              on delete cascade（メンバーから外れる）
--     project_visits (project_id, user_id)                 project_members への on delete cascade
--     ai_usage.user_id                                     on delete cascade（回数の記録は本人と一緒に消える）
--
-- null の行の扱い（RLS・RPC を読んで確かめた）
--   ・null の行は「だれのものでもない」。created_by = auth.uid() や user_id = auth.uid() は null では真にならないので、
--     消えた人の行を、ほかの人が自分のものとして扱うことはない
--   ・projects_select は「作った人 または メンバー」。作った人が null になっても、メンバーには今まで通り見える
--   ・insert のポリシー（projects / branches / messages / merge_requests）は「自分の id で」を求めたまま。
--     null で新しく作ることはできない（列の既定値は auth.uid() のまま）
--   ・created_by・user_id・merged_by は画面から書き換えられない（migration 0004・0006 の列ごとの権限）
--   ・マージ依頼の提出・却下・マージの RPC は「作った人」を見ていない（プロジェクトのメンバー・owner を見る）ので、
--     作った人が消えたマージ依頼も、owner がこれまで通り却下・マージできる
--
-- owner が消えたときの扱い（ここで決めた）
--   ・project_members の行は cascade で消える。メンバーが残っていれば、プロジェクトはそのまま残す
--   ・owner がひとりもいなくなると、メンバーの追加・マージ・プロジェクトの削除がだれにもできなくなる。
--     そこで、owner がいなくなったら、残っているメンバーのうち一番前から入っている人（created_at が一番古い人）を
--     owner にする（下のトリガー）
--   ・メンバーがだれも残らなければ、プロジェクトは消さずに残す（だれにも見えなくなる）。データを消すかどうかは
--     人が決めることにして、自動では消さない
--   ・owner が自分で抜けることは今もできない（project_members_delete）。なので、このトリガーが働くのは
--     実際にはユーザーを消したときだけ。プロジェクトごと消したときは、メンバーの行がまとめて消えた後に動くので、
--     繰り上げる相手がおらず何もしない

-- ---------------------------------------------------------------
-- 外部キーを on delete set null に付け替える
-- ---------------------------------------------------------------
alter table public.projects
  alter column created_by drop not null,
  drop constraint projects_created_by_fkey,
  add constraint projects_created_by_fkey
    foreign key (created_by) references public.profiles (id) on delete set null;

alter table public.branches
  alter column created_by drop not null,
  drop constraint branches_created_by_fkey,
  add constraint branches_created_by_fkey
    foreign key (created_by) references public.profiles (id) on delete set null;

alter table public.messages
  alter column user_id drop not null,
  drop constraint messages_user_id_fkey,
  add constraint messages_user_id_fkey
    foreign key (user_id) references public.profiles (id) on delete set null;

alter table public.merge_requests
  alter column created_by drop not null,
  drop constraint merge_requests_created_by_fkey,
  add constraint merge_requests_created_by_fkey
    foreign key (created_by) references public.profiles (id) on delete set null,
  drop constraint merge_requests_merged_by_fkey,
  add constraint merge_requests_merged_by_fkey
    foreign key (merged_by) references public.profiles (id) on delete set null;

-- ---------------------------------------------------------------
-- owner がいなくなったら、一番前から入っているメンバーを owner にする
-- ---------------------------------------------------------------
create or replace function public.handle_owner_left()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_next uuid;
begin
  if old.role <> 'owner' then
    return null;
  end if;

  -- ほかに owner が残っていれば何もしない
  if exists (
    select 1 from public.project_members m
    where m.project_id = old.project_id and m.role = 'owner'
  ) then
    return null;
  end if;

  select m.user_id into v_next
  from public.project_members m
  where m.project_id = old.project_id
  order by m.created_at, m.user_id
  limit 1;

  -- メンバーがだれも残っていなければ、プロジェクトはそのまま残す（自動では消さない）
  if v_next is null then
    return null;
  end if;

  update public.project_members
  set role = 'owner'
  where project_id = old.project_id and user_id = v_next;

  return null;
end;
$$;

revoke execute on function public.handle_owner_left() from public, anon, authenticated;

create trigger on_project_member_deleted
  after delete on public.project_members
  for each row execute function public.handle_owner_left();
