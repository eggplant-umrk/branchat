-- branchchat：放置の検知の設定（担当B）
--
-- 放置かどうかは定期処理ではなく、画面を開いたときに計算する（lib/stale.ts）。
-- ここではプロジェクトごとに「何日発言が無ければ放置とみなすか」を持つだけ。
-- branches.state は書き換えない。

alter table public.projects
  add column stale_after_days int not null default 7
    constraint projects_stale_after_days_range check (stale_after_days between 1 and 365);

-- owner が画面から変えられるように、この列の UPDATE 権限を足す（migration 0004 の方式）。
-- 列単位の grant は足し算なので、既存の name の権限はそのまま残る。
-- 誰が更新できるかは projects_update ポリシー（owner だけ）が決める。
grant update (stale_after_days) on public.projects to authenticated;
