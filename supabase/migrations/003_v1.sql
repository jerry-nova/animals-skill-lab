-- 001・002 適用後に一度だけ実行。既存音源は確定済みとして扱う。
begin;
alter table public.audio add column ready boolean not null default true;
alter table public.audio add column peaks real[] check(cardinality(peaks)<=640);
alter table public.audio alter column ready set default false;
create index audio_recent on public.audio(pair_id,created_at desc);
create index submissions_recent on public.submissions(pair_id,mission,created_at desc);
create unique index one_review on public.reviews(submission);
create unique index one_submission on public.submissions(audio_id);
create index comments_time on public.comments(audio_id,at_ms);
revoke update(status) on public.missions from authenticated;
revoke insert(pair_id,mission,audio_id,body) on public.submissions from authenticated;

create function public.lab_usage() returns bigint language sql security definer
set search_path='' as $$
 select coalesce(sum(bytes),0)::bigint from public.audio
 where deleted_at is null and (ready or created_at > now()-interval '1 hour'
   or exists(select from storage.objects o where o.bucket_id='lab-audio'
    and o.name=audio.pair_id::text||'/'||audio.id::text||'.'||audio.ext))
 and exists(select from public.pairs where auth.uid() in (coach,student))
$$;

-- 同時予約を直列化。クライアントには owner、ready、日時を指定させない。
create function lab_private.reserve() returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(4711903);
 if public.lab_usage()+new.bytes>1000000000 then raise exception '容量不足'; end if;
 return new;
end $$;
create trigger reserve before insert on public.audio for each row execute function lab_private.reserve();
grant insert(pair_id,mission,title,body,kind,bytes,duration,ext,peaks) on public.audio to authenticated;
create policy reserve on public.audio for insert to authenticated with check (
 owner_id=auth.uid() and pair_id in (select id from public.pairs)
 and (kind<>'submission' or exists(select from public.missions m join public.pairs p on p.id=m.pair_id
 where m.id=audio.mission and p.student=auth.uid() and m.status in ('未着手','練習中','再提出')))
);
create policy lab_upload on storage.objects for insert to authenticated with check (
 bucket_id='lab-audio' and exists(select from public.audio a where
 a.owner_id=auth.uid() and not a.ready and a.deleted_at is null and a.created_at>now()-interval '1 hour'
 and storage.objects.name=a.pair_id::text||'/'||a.id::text||'.'||a.ext
 and coalesce((storage.objects.metadata->>'size')::bigint,a.bytes)=a.bytes));
create policy lab_remove on storage.objects for delete to authenticated using (
 bucket_id='lab-audio' and exists(select from public.audio a where a.owner_id=auth.uid()
 and storage.objects.name=a.pair_id::text||'/'||a.id::text||'.'||a.ext));

create function public.lab_advance(target uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 update public.missions m set status=case when m.status='未着手' then '練習中' else '評価中' end
 from public.pairs p where m.id=target and m.pair_id=p.id and
 ((m.status='未着手' and p.student=auth.uid()) or (m.status='提出済み' and p.coach=auth.uid()));
 if not found then raise insufficient_privilege; end if;
end $$;

create function public.lab_finish(target uuid, removing boolean) returns void
language plpgsql security definer set search_path='' as $$
declare a public.audio; actual bigint;
begin
 select * into a from public.audio where id=target and owner_id=auth.uid() and deleted_at is null
 and pair_id in (select id from public.pairs where auth.uid() in (coach,student)) for update;
 if not found then raise insufficient_privilege; end if;
 select (metadata->>'size')::bigint into actual from storage.objects
 where bucket_id='lab-audio' and name=a.pair_id::text||'/'||a.id::text||'.'||a.ext;
 if removing then
   if found then raise exception 'Storage に音源が残っています'; end if;
   update public.audio set deleted_at=now() where id=target;
   return;
 end if;
 if a.ready or actual is distinct from a.bytes
 then raise exception '音源を確認できません'; end if;
 if a.kind='submission' then
   update public.missions m set status='提出済み' from public.pairs p
   where m.id=a.mission and p.id=a.pair_id and p.student=auth.uid() and m.status in ('未着手','練習中','再提出');
   if not found then raise insufficient_privilege; end if;
   insert into public.submissions(pair_id,mission,audio_id,body) values(a.pair_id,a.mission,a.id,a.body);
 end if;
 update public.audio set ready=true where id=target;
end $$;

create function lab_private.review() returns trigger language plpgsql security definer set search_path='' as $$
begin
 update public.missions m set status=case when new.passed then '合格' else '再提出' end
 from public.pairs p where m.pair_id=new.pair_id and p.id=new.pair_id and p.coach=auth.uid()
 and m.status in ('提出済み','評価中') and new.submission=(
 select id from public.submissions where mission=m.id order by created_at desc limit 1);
 if not found then raise insufficient_privilege; end if;
 return new;
end $$;
create trigger review before insert on public.reviews for each row execute function lab_private.review();

create function lab_private.notify_pair() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.notifications(recipient,body)
 select case when coach=auth.uid() then student else coach end, tg_argv[0]
 from public.pairs where id=new.pair_id and auth.uid() in (coach,student);
 return new;
end $$;
create trigger rate_notice after insert on public.ratings for each row execute function lab_private.notify_pair('スキル評価が届きました');
create trigger task_notice after insert on public.missions for each row execute function lab_private.notify_pair('課題が発行されました');
create trigger review_notice after insert on public.reviews for each row execute function lab_private.notify_pair('課題の評価が届きました');
create trigger comment_notice after insert on public.comments for each row execute function lab_private.notify_pair('音源にコメントが届きました');
create trigger track_notice after update of ready on public.audio for each row when(new.ready and not old.ready)
execute function lab_private.notify_pair('音源が届きました');
revoke all on function public.lab_usage(), public.lab_advance(uuid), public.lab_finish(uuid,boolean) from public,anon;
grant execute on function public.lab_usage(), public.lab_advance(uuid), public.lab_finish(uuid,boolean) to authenticated;
create function public.lab_assign(team uuid, name text, notes text, level_no int, deadline timestamptz, targets uuid[])
returns uuid language plpgsql security invoker set search_path='' as $$
declare task uuid;
begin
 if coalesce(cardinality(targets),0)=0 then raise exception '対象スキルが必要です'; end if;
 insert into public.missions(pair_id,title,description,difficulty,due_at)
 values(team,name,notes,level_no,deadline) returning id into task;
 insert into public.mission_skills(pair_id,mission,skill) select team,task,unnest(targets);
 return task;
end $$;
revoke all on function public.lab_assign(uuid,text,text,int,timestamptz,uuid[]) from public,anon;
grant execute on function public.lab_assign(uuid,text,text,int,timestamptz,uuid[]) to authenticated;
-- RLS で見える行の版だけ比較し、変更がないときの音源波形・履歴の再送を避ける。
create function public.lab_revision() returns text language sql stable security invoker set search_path='' as $$
 select md5(string_agg(v,',' order by v)) from (
  select 'p'||id||xmin::text v from public.profiles
  union all select 't'||id||xmin::text from public.pairs
  union all select 'k'||id||xmin::text from public.skills
  union all select 'r'||id||xmin::text from public.ratings
  union all select 'm'||id||xmin::text from public.missions
  union all select 'l'||mission||skill||xmin::text from public.mission_skills
  union all select 's'||id||xmin::text from public.submissions
  union all select 'v'||id||xmin::text from public.reviews
  union all select 'a'||id||xmin::text from public.audio
  union all select 'c'||id||xmin::text from public.comments
  union all select 'n'||id||xmin::text from public.notifications
  union all select 'u'||public.lab_usage()
 ) visible
$$;
revoke all on function public.lab_revision() from public,anon;
grant execute on function public.lab_revision() to authenticated;

create policy valid_position on public.comments as restrictive for insert to authenticated
with check(exists(select from public.audio a where a.id=audio_id and a.ready and a.deleted_at is null
 and at_ms<=round(a.duration*1000)));
commit;
