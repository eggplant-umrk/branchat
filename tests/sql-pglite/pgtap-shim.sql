-- pgTAP の代わり（テストで使っている関数だけ）。PGlite には pgTAP が無いため。
-- 結果の記録だけ security definer。テストする SQL は呼んだロールのまま実行される（RLS が効く）。

create schema tap;
grant usage on schema tap to public;

create table tap.results (
  n serial primary key,
  ok boolean not null,
  description text not null,
  detail text
);
create table tap.plan (planned int);

create function tap._record(p_ok boolean, p_description text, p_detail text default null)
returns text language plpgsql security definer set search_path = '' as $$
begin
  insert into tap.results (ok, description, detail) values (coalesce(p_ok, false), coalesce(p_description, ''), p_detail);
  return case when coalesce(p_ok, false) then 'ok' else 'not ok' end || ' - ' || coalesce(p_description, '');
end;
$$;

create function tap.plan(p_count int) returns text language plpgsql security definer set search_path = '' as $$
begin
  delete from tap.plan;
  insert into tap.plan values (p_count);
  return '1..' || p_count;
end;
$$;

create function tap.ok(p_ok boolean, p_description text) returns text language sql as $$
  select tap._record(p_ok, p_description);
$$;

create function tap.is(p_have anyelement, p_want anyelement, p_description text) returns text language sql as $$
  select tap._record(p_have is not distinct from p_want, p_description,
    case when p_have is distinct from p_want then 'have=' || coalesce(p_have::text, 'NULL') || ' want=' || coalesce(p_want::text, 'NULL') end);
$$;

create function tap.isnt(p_have anyelement, p_want anyelement, p_description text) returns text language sql as $$
  select tap._record(p_have is distinct from p_want, p_description,
    case when p_have is not distinct from p_want then 'both=' || coalesce(p_have::text, 'NULL') end);
$$;

create function tap.lives_ok(p_sql text, p_description text) returns text language plpgsql as $$
begin
  execute p_sql;
  return tap._record(true, p_description);
exception when others then
  return tap._record(false, p_description, 'died: ' || sqlstate || ' ' || sqlerrm);
end;
$$;

create function tap.throws_ok(p_sql text, p_errcode text, p_errmsg text, p_description text) returns text language plpgsql as $$
begin
  execute p_sql;
  return tap._record(false, p_description, 'no exception');
exception when others then
  if sqlstate = p_errcode and (p_errmsg is null or sqlerrm = p_errmsg) then
    return tap._record(true, p_description);
  end if;
  return tap._record(false, p_description, 'got: ' || sqlstate || ' ' || sqlerrm || ' / want: ' || p_errcode || ' ' || coalesce(p_errmsg, '*'));
end;
$$;

create function tap.finish() returns setof text language plpgsql security definer set search_path = '' as $$
declare
  v_planned int;
  v_run int;
begin
  select planned into v_planned from tap.plan;
  select count(*) into v_run from tap.results;
  if v_planned is not null and v_planned <> v_run then
    insert into tap.results (ok, description, detail)
    values (false, 'plan の数と実行した数が合う', 'planned=' || v_planned || ' run=' || v_run);
  end if;
  return next 'finished';
end;
$$;

grant execute on all functions in schema tap to public;
