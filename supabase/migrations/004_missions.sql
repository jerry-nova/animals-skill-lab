begin;
alter table public.missions add column archived_at timestamptz;
create function public.lab_edit_mission(target uuid, name text, notes text, level_no int, deadline timestamptz, targets uuid[]) returns void language plpgsql security definer set search_path='' as $$
declare team uuid;
begin
 if coalesce(cardinality(targets),0)=0 or length(trim(name))=0 then raise exception 'Invalid mission'; end if;
 update public.missions m set title=name,description=notes,difficulty=level_no,due_at=deadline
 where m.id=target and m.archived_at is null and exists(select 1 from public.pairs p where p.id=m.pair_id and p.coach=auth.uid()) returning pair_id into team;
 if not found then raise insufficient_privilege; end if;
 delete from public.mission_skills where mission=target;
 insert into public.mission_skills(pair_id,mission,skill) select team,target,unnest(targets);
end $$;
create function public.lab_remove_mission(target uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.missions m where m.id=target and m.archived_at is null and exists(select 1 from public.pairs p where p.id=m.pair_id and p.coach=auth.uid()) for update;
 if not found then raise insufficient_privilege; end if;
 if exists(select 1 from public.audio where mission=target) or exists(select 1 from public.submissions where mission=target) then
 update public.missions set archived_at=now() where id=target;
 else
 delete from public.mission_skills where mission=target;
 delete from public.missions where id=target;
 end if;
end $$;
create function lab_private.guard_archived_mission() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if old.archived_at is not null then raise exception 'Archived mission'; end if;
 return new;
end $$;
create trigger guard_archived_mission before update on public.missions for each row execute function lab_private.guard_archived_mission();
create function lab_private.guard_archived_audio() returns trigger language plpgsql security definer set search_path='' as $$
declare archived timestamptz;
begin
 if new.mission is not null then
 select archived_at into archived from public.missions where id=new.mission for update;
 if not found or archived is not null then raise exception 'Unavailable mission'; end if;
 end if;
 return new;
end $$;
create trigger guard_archived_audio before insert on public.audio for each row execute function lab_private.guard_archived_audio();
revoke all on function public.lab_edit_mission(uuid,text,text,int,timestamptz,uuid[]), public.lab_remove_mission(uuid) from public,anon;
grant execute on function public.lab_edit_mission(uuid,text,text,int,timestamptz,uuid[]), public.lab_remove_mission(uuid) to authenticated;
commit;
