-- 001 適用後に実行。既存のデータ、権限、ポリシーには触れない。
begin;
create schema if not exists lab_private;
create table if not exists lab_private.login_window (
 singleton boolean primary key default true check(singleton),
 started timestamptz not null,
 attempts integer not null check(attempts between 1 and 30)
);
alter table lab_private.login_window enable row level security;
revoke all on lab_private.login_window from public,anon,authenticated;

-- 同一行のロックで全 Edge インスタンスの同時リクエストを直列化
create or replace function public.lab_take_attempt() returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  ts timestamptz := clock_timestamp();
begin
  insert into lab_private.login_window as w (started,attempts) values (ts,1)
  on conflict (singleton) do update set
    started = case when ts >= w.started + interval '60 seconds' then ts else w.started end,
    attempts = case when ts >= w.started + interval '60 seconds' then 1 else w.attempts+1 end
  where w.attempts < 30 or ts >= w.started + interval '60 seconds';
  return found;
end
$$;
revoke all on function public.lab_take_attempt() from public,anon,authenticated;
grant execute on function public.lab_take_attempt() to service_role;
commit;
