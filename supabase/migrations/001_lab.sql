-- 新規プロジェクトで一度だけ実行
begin;

create table public.profiles (
 id uuid primary key references auth.users on delete cascade,
 name text not null check(length(name) between 1 and 60),
 role text not null check(role in ('admin','coach','student')),
 unique(id,role)
);
create table public.pairs (
 id uuid primary key default gen_random_uuid(),
 coach uuid not null,
 coach_role text not null check(coach_role in ('admin','coach')),
 student uuid not null,
 student_role text generated always as ('student'::text) stored,
 foreign key(coach,coach_role) references public.profiles(id,role),
 foreign key(student,student_role) references public.profiles(id,role),
 unique(coach,student)
);
create index on public.pairs(student);
create table public.skills (
 id uuid primary key default gen_random_uuid(),
 position int not null, name text unique not null, description text not null,
 parent uuid references public.skills
);
insert into public.skills(position,name,description) values
(1,'BPM MATCH','2曲のBPMを合わせる'),
(2,'BEAT MATCH','拍のズレを修正する'),
(3,'PHRASE MATCH','小節・フレーズの頭を合わせる'),
(4,'GAIN CONTROL','音量差を調整する'),
(5,'EQ MIX','周波数帯域を調整してミックスする'),
(6,'FADER CONTROL','フェーダーを適切に操作する'),
(7,'CUE POINT','適切なCUEポイントを設定・活用する'),
(8,'LONG MIX','16〜32小節のミックス'),
(9,'SHORT MIX','4〜8小節のミックス'),
(10,'QUICK MIX','短時間で連続的に楽曲を切り替える');

create table public.ratings (
 id uuid primary key default gen_random_uuid(),
 pair_id uuid not null references public.pairs,
 skill uuid not null references public.skills,
 author uuid not null default auth.uid() references public.profiles,
 score smallint check(score between 0 and 3),
 body text, created_at timestamptz not null default now()
);
create index on public.ratings(pair_id,skill,author,created_at desc);
create table public.missions (
 id uuid primary key default gen_random_uuid(),
 pair_id uuid not null references public.pairs,
 title text not null, description text not null,
 difficulty smallint not null check(difficulty between 1 and 5),
 due_at timestamptz, created_at timestamptz not null default now(),
 status text not null default '未着手' check(status in ('未着手','練習中','提出済み','評価中','再提出','合格')),
 unique(pair_id,id)
);
create table public.mission_skills (
 pair_id uuid not null, mission uuid not null, skill uuid references public.skills,
 primary key(pair_id,mission,skill),
 foreign key(pair_id,mission) references public.missions(pair_id,id)
);
create table public.audio (
 id uuid primary key default gen_random_uuid(),
 pair_id uuid not null references public.pairs,
 owner_id uuid not null default auth.uid() references public.profiles,
 mission uuid, title text not null, body text,
 kind text not null check(kind in ('practice','demo','submission','free')),
 bytes bigint not null check(bytes between 1 and 50000000),
 duration numeric not null check(duration>0),
 ext text not null check(ext in ('mp3','wav','m4a')),
 created_at timestamptz not null default now(), deleted_at timestamptz,
 foreign key(pair_id,mission) references public.missions(pair_id,id),
 unique(pair_id,id), unique(pair_id,mission,id)
);
create table public.submissions (
 id uuid primary key default gen_random_uuid(),
 pair_id uuid not null, mission uuid not null, audio_id uuid not null,
 body text, created_at timestamptz not null default now(),
 foreign key(pair_id,mission,audio_id) references public.audio(pair_id,mission,id),
 unique(pair_id,id)
);
create table public.reviews (
 id uuid primary key default gen_random_uuid(),
 pair_id uuid not null, submission uuid not null, body text not null,
 passed boolean not null, created_at timestamptz not null default now(),
 foreign key(pair_id,submission) references public.submissions(pair_id,id)
);
create index on public.reviews(pair_id,submission);
create table public.comments (
 id uuid primary key default gen_random_uuid(),
 pair_id uuid not null, audio_id uuid not null,
 author uuid not null default auth.uid() references public.profiles,
 at_ms integer not null check(at_ms>=0), body text not null check(length(body) between 1 and 4000),
 reply_to uuid, created_at timestamptz not null default now(),
 unique(pair_id,audio_id,id),
 foreign key(pair_id,audio_id) references public.audio(pair_id,id),
 foreign key(pair_id,audio_id,reply_to) references public.comments(pair_id,audio_id,id) on delete set null (reply_to)
);
create table public.notifications (
 id uuid primary key default gen_random_uuid(),
 recipient uuid not null references public.profiles,
 body text not null, created_at timestamptz not null default now(), read_at timestamptz
);
create index on public.notifications(recipient,created_at desc);

do $$
declare t text;
begin
 foreach t in array array['profiles','pairs','skills','ratings','missions','mission_skills','audio','submissions','reviews','comments','notifications'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant select on public.%I to authenticated',t);
 if t in ('ratings','missions','mission_skills','audio','submissions','reviews','comments') then
 execute format('create policy participants on public.%I for select to authenticated using (pair_id in (select id from public.pairs))',t);
 end if;
 end loop;
end $$;
create policy members on public.pairs for select to authenticated using (auth.uid() in (coach,student));
create policy directory on public.profiles for select to authenticated using (
 id=auth.uid() or exists(select from public.pairs p where profiles.id in (p.coach,p.student)));
create policy syllabus on public.skills for select to authenticated using (
 exists(select from public.profiles where id=auth.uid()));
grant insert,update on public.skills to authenticated;
create policy manage on public.skills for all to authenticated using (
 exists(select from public.profiles where id=auth.uid() and role='admin'));
grant insert(pair_id,skill,score,body) on public.ratings to authenticated;
create policy append on public.ratings for insert to authenticated with check (
 author=auth.uid() and pair_id in (select id from public.pairs));
grant insert(pair_id,title,description,difficulty,due_at),update(title,description,difficulty,due_at,status) on public.missions to authenticated;
create policy teach on public.missions for all to authenticated using (
 pair_id in (select id from public.pairs where coach=auth.uid()));
grant insert,delete on public.mission_skills to authenticated;
create policy teach on public.mission_skills for all to authenticated using (
 pair_id in (select id from public.pairs where coach=auth.uid()));
grant insert(pair_id,submission,body,passed) on public.reviews to authenticated;
create policy assess on public.reviews for insert to authenticated with check (
 pair_id in (select id from public.pairs where coach=auth.uid()));
grant insert(pair_id,mission,audio_id,body) on public.submissions to authenticated;
create policy submit on public.submissions for insert to authenticated with check (
 pair_id in (select id from public.pairs where student=auth.uid())
 and exists(select from public.audio where id=audio_id and owner_id=auth.uid() and kind='submission' and deleted_at is null));
grant insert(pair_id,audio_id,at_ms,body,reply_to),update(body),delete on public.comments to authenticated;
create policy own on public.comments for all to authenticated using (
 author=auth.uid() and pair_id in (select id from public.pairs));
grant update(read_at) on public.notifications to authenticated;
create policy inbox on public.notifications for all to authenticated using (recipient=auth.uid());

-- Phase 1 では音源の書き込みを開放しない。容量予約・削除処理は Phase 4 で追加。
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('lab-audio','lab-audio',false,50000000,array['audio/mpeg','audio/wav','audio/x-wav','audio/mp4','audio/x-m4a']);
create policy lab_listen on storage.objects for select to authenticated using (
 bucket_id='lab-audio' and exists(select from public.audio a where a.deleted_at is null
 and storage.objects.name=a.pair_id::text||'/'||a.id::text||'.'||a.ext));
commit;
