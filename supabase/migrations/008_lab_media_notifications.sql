-- V1.8: backward-compatible additions. Existing audio, ratings, and all histories remain intact.
begin;
alter table public.audio add column if not exists image_mime text;
alter table public.audio drop constraint if exists audio_duration_check;
alter table public.audio drop constraint if exists audio_ext_check;
alter table public.audio drop constraint if exists audio_media_check;
alter table public.audio add constraint audio_media_check check (
  (image_mime is null and ext in ('mp3','wav','m4a') and duration>0)
  or (image_mime is not null and image_mime ~ '^image/[a-z0-9][a-z0-9.+_-]{0,126}$'
    and ext ~ '^[a-z0-9]{1,12}$' and ext not in ('mp3','wav','m4a') and duration=0 and peaks is null)
);
grant insert(image_mime) on public.audio to authenticated;
-- Images have their own private MIME-restricted bucket. Both buckets share the same quota.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('lab-images','lab-images',false,50000000,array['image/*']) on conflict (id) do nothing;

drop policy if exists lab_upload on storage.objects;
create policy lab_upload on storage.objects for insert to authenticated with check (
 bucket_id='lab-audio' and exists(select from public.audio a where a.image_mime is null
 and a.owner_id=auth.uid() and not a.ready and a.deleted_at is null and a.created_at>now()-interval '1 hour'
 and storage.objects.name=a.pair_id::text||'/'||a.id::text||'.'||a.ext
 and coalesce((storage.objects.metadata->>'size')::bigint,a.bytes)=a.bytes));
drop policy if exists lab_image_upload on storage.objects;
create policy lab_image_upload on storage.objects for insert to authenticated with check (
 bucket_id='lab-images' and exists(select from public.audio a where a.image_mime is not null
 and a.owner_id=auth.uid() and not a.ready and a.deleted_at is null and a.created_at>now()-interval '1 hour'
 and storage.objects.name=a.pair_id::text||'/'||a.id::text||'.'||a.ext
 and coalesce((storage.objects.metadata->>'size')::bigint,a.bytes)=a.bytes));
drop policy if exists lab_image_view on storage.objects;
create policy lab_image_view on storage.objects for select to authenticated using (
 bucket_id='lab-images' and exists(select from public.audio a where a.image_mime is not null
 and a.deleted_at is null and (a.ready or a.owner_id=auth.uid())
 and storage.objects.name=a.pair_id::text||'/'||a.id::text||'.'||a.ext));
drop policy if exists lab_image_remove on storage.objects;
create policy lab_image_remove on storage.objects for delete to authenticated using (
 bucket_id='lab-images' and exists(select from public.audio a where a.image_mime is not null
 and a.owner_id=auth.uid() and storage.objects.name=a.pair_id::text||'/'||a.id::text||'.'||a.ext));

create or replace function public.lab_usage() returns bigint language sql security definer
set search_path='' as $$
 select coalesce(sum(bytes),0)::bigint from public.audio
 where deleted_at is null and (ready or created_at > now()-interval '1 hour'
   or exists(select from storage.objects o where o.bucket_id=case when audio.image_mime is null then 'lab-audio' else 'lab-images' end
    and o.name=audio.pair_id::text||'/'||audio.id::text||'.'||audio.ext))
 and exists(select from public.pairs where auth.uid() in (coach,student))
$$;

create or replace function public.lab_finish(target uuid, removing boolean) returns void
language plpgsql security definer set search_path='' as $$
declare a public.audio; actual bigint; mime text;
begin
 select * into a from public.audio where id=target and owner_id=auth.uid() and deleted_at is null
 and pair_id in (select id from public.pairs where auth.uid() in (coach,student)) for update;
 if not found then raise insufficient_privilege; end if;
 select (metadata->>'size')::bigint, metadata->>'mimetype' into actual,mime from storage.objects
 where bucket_id=case when a.image_mime is null then 'lab-audio' else 'lab-images' end
 and name=a.pair_id::text||'/'||a.id::text||'.'||a.ext;
 if removing then
   if found then raise exception 'Storage にファイルが残っています'; end if;
   update public.audio set deleted_at=now() where id=target;
   return;
 end if;
 if a.ready or actual is distinct from a.bytes or
   (a.image_mime is not null and mime is distinct from a.image_mime)
 then raise exception 'ファイルを確認できません'; end if;
 if a.kind='submission' then
   update public.missions m set status='提出済み' from public.pairs p
   where m.id=a.mission and p.id=a.pair_id and p.student=auth.uid()
   and m.archived_at is null and m.status in ('未着手','練習中','再提出');
   if not found then raise insufficient_privilege; end if;
   insert into public.submissions(pair_id,mission,audio_id,body) values(a.pair_id,a.mission,a.id,a.body);
 end if;
 update public.audio set ready=true where id=target;
end $$;
revoke all on function public.lab_usage(),public.lab_finish(uuid,boolean) from public,anon;
grant execute on function public.lab_usage(),public.lab_finish(uuid,boolean) to authenticated;

-- The existing recipient-only inbox is reused; notifications are generated in the same DB transaction.
create or replace function lab_private.notify_pair() returns trigger language plpgsql security definer set search_path='' as $$
declare message text;
begin
 message := tg_argv[0];
 if tg_table_name='audio' then
   if new.image_mime is not null then message := '画像が届きました'; end if;
   if new.kind='submission' then message := '課題が提出されました'; end if;
 elsif tg_table_name='ratings' then
   message := case when exists(select 1 from public.pairs where id=new.pair_id and coach=auth.uid())
     then '講師評価が届きました' else '自己評価が記録されました' end;
 elsif tg_table_name='comments' then
   if exists(select 1 from public.audio where id=new.audio_id and image_mime is not null) then
     message := case when tg_op='UPDATE' then '画像のコメントが更新されました' else '画像にコメントが届きました' end;
   end if;
 end if;
 insert into public.notifications(recipient,body)
 select case when p.coach=auth.uid() then p.student else p.coach end,
   coalesce((select name from public.profiles where id=auth.uid())||'：','')||message
 from public.pairs p where p.id=new.pair_id and auth.uid() in (p.coach,p.student);
 return new;
end $$;
drop trigger if exists mission_edit_notice on public.missions;
create trigger mission_edit_notice after update of title,description,difficulty,due_at,archived_at on public.missions
 for each row when ((new.title,new.description,new.difficulty,new.due_at,new.archived_at) is distinct from (old.title,old.description,old.difficulty,old.due_at,old.archived_at))
 execute function lab_private.notify_pair('課題が更新されました');
drop trigger if exists mission_progress_notice on public.missions;
create trigger mission_progress_notice after update of status on public.missions
 for each row when (new.status is distinct from old.status and new.status in ('練習中','評価中'))
 execute function lab_private.notify_pair('課題の進行状況が更新されました');
drop trigger if exists comment_edit_notice on public.comments;
create trigger comment_edit_notice after update of body on public.comments
 for each row when (new.body is distinct from old.body)
 execute function lab_private.notify_pair('コメントが更新されました');
commit;
