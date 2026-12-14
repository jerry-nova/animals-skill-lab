begin;
alter table public.skills add column if not exists level smallint not null default 1 check (level between 1 and 3);
commit;
