-- 確かめ口の関数 health_ping（migration 0033）
begin;
select plan(3);

set local role anon;
select ok(public.health_ping() is not null, 'ログインしていない人も health_ping を呼べ、時刻が返る');
select ok(abs(extract(epoch from (public.health_ping() - now()))) < 60, '返るのは DB の今の時刻');
reset role;

select is(
  (select provolatile::text from pg_proc where proname = 'health_ping' and pronamespace = 'public'::regnamespace),
  's',
  '書き込まない（stable）'
);

select * from finish();
rollback;
