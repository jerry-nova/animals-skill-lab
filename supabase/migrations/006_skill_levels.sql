-- 004 適用後。既存の ID・評価・関連付けを変更せず、未分類の項目のみ初期化する。
begin;
alter table public.skills add column if not exists level smallint check (level between 1 and 3);
update public.skills set level = case
  when name in ('PHRASE MATCH','EQ MIX','FADER CONTROL') then 2
  when name in ('LONG MIX','SHORT MIX','QUICK MIX') then 3
  else 1 end
-- PR 初版の 006 で全件が既定値 1 の場合も一度だけ分類する。
where level is null or (
  to_regprocedure('lab_private.skill_open(uuid,uuid)') is null
  and not exists (select from public.skills where level > 1)
  and name in ('PHRASE MATCH','EQ MIX','FADER CONTROL','LONG MIX','SHORT MIX','QUICK MIX')
);
alter table public.skills alter column level set default 1, alter column level set not null;

-- 空の段階は未達成。ペアの講師による各項目の最新評価だけが有効。
create or replace function lab_private.skill_open(team uuid, target uuid)
returns boolean language sql stable set search_path='' as $$
  select exists (
    select from public.skills chosen join public.pairs p on p.id=team
    where chosen.id=target and not exists (
      select from generate_series(1, chosen.level-1) stages(n)
      left join public.skills s on s.level=stages.n
      where (select score from public.ratings r
             where r.pair_id=p.id and r.skill=s.id and r.author=p.coach
             order by r.created_at desc,r.id asc limit 1) is distinct from 3
    )
  )
$$;

-- 別端末で再ロックされた後の古い入力フォームからの書き込みも防ぐ。
create or replace function lab_private.guard_skill_level()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if not exists(select from public.pairs where id=new.pair_id and auth.uid() in (coach,student))
     or not lab_private.skill_open(new.pair_id,new.skill) then
    raise insufficient_privilege using message='未解放のスキルです';
  end if;
  return new;
end $$;
create or replace trigger check_rating_level before insert on public.ratings
for each row execute function lab_private.guard_skill_level();
create or replace trigger check_mission_level before insert on public.mission_skills
for each row execute function lab_private.guard_skill_level();

-- 004 の全件差し替えを差分更新に変更。非表示の既存リンクはそのまま残す。
create or replace function public.lab_edit_mission(target uuid, name text, notes text, level_no int,
 deadline timestamptz, targets uuid[]) returns void language plpgsql security definer set search_path='' as $$
declare team uuid;
begin
 if length(trim(name))=0 then raise exception 'Invalid mission'; end if;
 update public.missions m set title=name,description=notes,difficulty=level_no,due_at=deadline
 where m.id=target and m.archived_at is null and exists(select 1 from public.pairs p where p.id=m.pair_id and p.coach=auth.uid()) returning pair_id into team;
 if not found then raise insufficient_privilege; end if;
 delete from public.mission_skills where mission=target
   and lab_private.skill_open(team,skill) and not (skill=any(coalesce(targets,'{}')));
 insert into public.mission_skills(pair_id,mission,skill)
 select distinct team,target,k from unnest(targets) as requested(k)
 where not exists(select from public.mission_skills where mission=target and skill=k);
 if not exists(select from public.mission_skills where mission=target) then raise exception '対象スキルが必要です'; end if;
end $$;
commit;
