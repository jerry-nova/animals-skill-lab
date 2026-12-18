import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

test('PostgreSQL: row isolation, immutable ratings, coach permissions and private objects', async (t) => {
  const db = new PGlite()
  t.after(() => db.close())
  const [admin, student, stranger, pair, audio] = [1, 2, 3, 4, 5].map(
    (n) => '00000000-0000-4000-8000-00000000000' + n,
  )
  await db.exec(`
    create role service_role; create role anon; create role authenticated;
    create schema auth; create schema storage;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql as $$ select current_setting('app.uid')::uuid $$;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(bucket_id text,name text,metadata jsonb);
    alter table storage.objects enable row level security;
    grant usage on schema auth,storage to authenticated,anon;
    grant select on storage.objects to authenticated,anon;
    grant insert,delete on storage.objects to authenticated;
  `)
  await db.exec(await readFile('supabase/migrations/001_lab.sql', 'utf8'))
  await db.exec(`
    insert into auth.users values ('${admin}'),('${student}'),('${stranger}');
    insert into profiles values ('${admin}','A','admin'),('${student}','S','student'),('${stranger}','B','coach');
    insert into pairs(id,coach,coach_role,student) values ('${pair}','${admin}','admin','${student}');
    insert into audio(id,pair_id,owner_id,title,kind,bytes,duration,ext)
    values ('${audio}','${pair}','${student}','test','free',100,1,'mp3');
    insert into storage.objects values ('lab-audio','${pair}/${audio}.mp3');
    set role anon;
  `)
  const count = async (table, n) =>
    assert.equal((await db.query('select * from ' + table)).rows.length, n, table)
  const denied = (sql) => assert.rejects(db.exec(sql), { code: '42501' })
  const login = (id) => db.exec("set role authenticated; set app.uid='" + id + "'")
  await db.exec('reset role')
  const migration = await readFile('supabase/migrations/002_login_limit.sql', 'utf8')
  await db.exec(migration)
  await db.exec(migration)
  await db.exec(await readFile('supabase/migrations/003_v1.sql', 'utf8'))
  await db.exec(await readFile('supabase/migrations/004_missions.sql', 'utf8'))
  await db.exec('set role service_role')
  const allowed = async () => (await db.query('select lab_take_attempt() as ok')).rows[0].ok
  for (let i = 0; i < 30; i++) assert.equal(await allowed(), true)
  assert.equal(await allowed(), false)
  await db.exec(
    "reset role; update lab_private.login_window set started=now()-interval '61 seconds'; set role service_role",
  )
  assert.equal(await allowed(), true)
  await db.exec('set role anon')
  await denied('select lab_take_attempt()')
  await denied('select * from profiles')
  await count('storage.objects', 0)
  await login(student)
  await denied('select lab_take_attempt()')
  await count('skills', 10)
  await count('storage.objects', 1)
  await denied("update profiles set role='admin'")
  const mission = `insert into missions(pair_id,title,description,difficulty) values ('${pair}','test','',1)`
  await denied(mission)
  await denied("insert into skills(position,name,description) values (11,'test','')")
  const rate = `insert into ratings(pair_id,skill,score) select '${pair}',id,2 from skills limit 1`
  await db.exec(rate)
  await denied('update ratings set score=3')
  await login(admin)
  await db.exec(mission)
  await db.exec(rate)
  await count('ratings', 2)
  const scalar = async (sql) => Object.values((await db.query(sql)).rows[0])[0]
  const before = await scalar('select lab_revision()')
  const task = await scalar(
    `select lab_assign('${pair}','mix','brief',2,null,array(select id from skills limit 1))`,
  )
  await count('mission_skills', 1)
  assert.notEqual(await scalar('select lab_revision()'), before)
  const advance = `select lab_advance('${task}')`
  const state = () => scalar(`select status from missions where id='${task}'`)
  await denied(advance)
  await login(student)
  await denied("update missions set status='合格'")
  await denied(`select lab_assign('${pair}','bad','',1,null,array(select id from skills limit 1))`)
  await db.exec(advance)
  assert.equal(await state(), '練習中')
  const reserve = (
    kind = 'submission',
    size = 1024,
  ) => `insert into audio(pair_id,mission,title,kind,bytes,duration,ext)
    values ('${pair}','${task}','take','${kind}',${size},10,'wav') returning id`
  const object = (id, bytes = 1024) =>
    `insert into storage.objects values ('lab-audio','${pair}/${id}.wav','{"size":${bytes}}')`
  const finish = (id, remove = false) => `select lab_finish('${id}',${remove})`
  const take = await scalar(reserve())
  await denied(object(take, 1025))
  await denied(
    `insert into submissions(pair_id,mission,audio_id) values ('${pair}','${task}','${take}')`,
  )
  await login(admin)
  await denied(object(take))
  await denied(finish(take))
  await denied(reserve())
  const demo = await scalar(reserve('demo'))
  await db.exec(object(demo))
  await db.exec(finish(demo))
  await login(student)
  await db.exec(object(take))
  await db.exec(finish(take))
  assert.equal(await state(), '提出済み')
  await denied(advance)
  const comment = (body) =>
    `insert into comments(pair_id,audio_id,body,at_ms) values ('${pair}','${take}','${body}',123) returning id`
  const note = await scalar(comment('cue'))
  await db.exec("update comments set body='edit'")
  const review = (pass) => `insert into reviews(pair_id,submission,body,passed)
    select '${pair}',id,'review',${pass} from submissions order by created_at desc limit 1`
  await denied(review(true))
  await login(admin)
  await db.exec("update comments set body='bad'; delete from comments")
  assert.equal(await scalar('select body from comments'), 'edit')
  await db.exec(`insert into comments(pair_id,audio_id,body,at_ms,reply_to)
    values ('${pair}','${take}','good',123,'${note}')`)
  await db.exec("delete from storage.objects where name like '%" + take + "%'")
  await count('storage.objects', 3)
  await db.exec(advance)
  assert.equal(await state(), '評価中')
  await db.exec(review(false))
  assert.equal(await state(), '再提出')
  await login(student)
  const take2 = await scalar(reserve())
  await db.exec(object(take2))
  await db.exec(finish(take2))
  await count('submissions', 2)
  await login(admin)
  await db.exec(review(true))
  assert.equal(await state(), '合格')
  await login(student)
  await denied(reserve())
  await db.exec(`delete from storage.objects where name='${pair}/${take}.wav'`)
  await db.exec(finish(take, true))
  await count('comments', 2)
  await count('reviews', 2)
  await count('submissions', 2)
  // 実データがある状態で V1.1 → V1.2。再実行しても既存の分類と履歴は維持する。
  await db.exec('reset role')
  const levels = await readFile('supabase/migrations/006_skill_levels.sql', 'utf8')
  await db.exec(levels)
  await db.exec(levels)
  const groupScore = (level, score) => `insert into ratings(pair_id,skill,score)
    select '${pair}',id,${score} from skills where level=${level}`
  const upper = await scalar('select id from skills where level=3 limit 1')
  const edit = (targets) => `select lab_edit_mission('${task}','updated','notes',1,null,${targets})`
  const advanced = `array['${upper}'::uuid]`
  assert.deepEqual(
    (await db.query('select count(*)::int n from skills group by level order by level')).rows.map(
      (r) => r.n,
    ),
    [4, 3, 3],
  )
  await login(student)
  await db.exec(groupScore(1, 3))
  await denied(groupScore(2, 3))
  await login(admin)
  await denied(edit(advanced))
  await db.exec(groupScore(1, 3))
  await denied(groupScore(3, 3))
  await db.exec(groupScore(2, 3))
  await db.exec(groupScore(3, 3))
  await db.exec(edit(advanced))
  for (const score of [2, 1, 0]) {
    await db.exec(groupScore(1, score))
    await denied(groupScore(2, 3))
    await login(student)
    await denied(groupScore(3, 3))
    await login(admin)
    await db.exec(edit('array[]::uuid[]'))
    assert.equal(await scalar(`select skill from mission_skills where mission='${task}'`), upper)
    await db.exec(groupScore(1, 3))
    await db.exec(edit(advanced))
  }
  await login(student)
  await db.exec(groupScore(3, 2))
  assert.equal(
    await scalar(`select count(*) from ratings where author='${admin}' and skill='${upper}'`),
    1,
  )
  await count('comments', 2)
  await count('reviews', 2)
  await count('submissions', 2)
  await count('audio', 4)
  assert.equal(await state(), '合格')
  // 既存の全履歴と固定項目と同名の独自項目を含む V1.2 から更新する。
  await login(admin)
  const extraId = await scalar(
    "insert into skills(position,name,description,level) values(11,'BAR COUNT','独自',1) returning id",
  )
  const original = (await db.query('select id,name from skills where position<=10 order by name')).rows
  const snapshot = async () =>
    Promise.all(
      ['ratings', 'missions', 'mission_skills', 'audio', 'submissions', 'reviews', 'comments'].map(
        async (table) => scalar(`select json_agg(t order by t::text)::text from ${table} t`),
      ),
    )
  const beforeUpgrade = await snapshot()
  await db.exec('reset role')
  const migration7 = await readFile('supabase/migrations/007_curriculum.sql', 'utf8')
  await db.exec(migration7)
  const fixed = async () =>
    (await db.query('select * from skills where curriculum_no is not null order by curriculum_no')).rows
  const catalog = await fixed()
  await db.exec(migration7)
  await login(admin)
  assert.deepEqual(await fixed(), catalog)
  assert.equal(catalog.length, 89)
  assert.equal(new Set(catalog.map((s) => s.name)).size, 89)
  assert.deepEqual(await snapshot(), beforeUpgrade)
  for (const s of original) assert.equal(catalog.find((c) => c.name === s.name).id, s.id)
  for (const [i, s] of catalog.entries()) {
    assert.equal(s.curriculum_no, i + 1)
    assert.equal(s.level, Math.min(3, 1 + Math.floor(i / 20)))
    assert.match(s.label_ja, /[ぁ-龥]/u)
    assert.match(s.description, /[ぁ-龥]/u)
  }
  assert.equal(
    await scalar(`select description from skills where id='${extraId}' and curriculum_no is null`),
    '独自',
  )
  await db.exec("update skills set level=3,name='禁止' where curriculum_no=1")
  assert.deepEqual(await fixed(), catalog)
  await denied('update skills set curriculum_no=null')
  await denied("insert into skills(position,name,description,curriculum_no) values(100,'fake','fake',1)")
  await db.exec(`update skills set level=2 where id='${extraId}'`)
  const rateRange = (start, end, score = 3) =>
    `insert into ratings(pair_id,skill,score) select '${pair}',id,${score} from skills where curriculum_no between ${start} and ${end}`
  const bonus = `array['${catalog[88].id}'::uuid]`
  await denied(edit(bonus))
  await login(student)
  await db.exec(rateRange(1, 5))
  await denied(rateRange(6, 6))
  await login(admin)
  for (let n = 1; n <= 60; n += 5) {
    await denied(rateRange(n + 5, n + 5))
    await db.exec(rateRange(n, n + 4))
  }
  await db.exec(edit(bonus))
  await db.exec(rateRange(61, 89))
  await db.exec(rateRange(12, 12, 2))
  await denied(rateRange(16, 16))
  await denied(rateRange(61, 61))
  await db.exec(edit('array[]::uuid[]'))
  assert.equal(await scalar(`select skill from mission_skills where mission='${task}'`), catalog[88].id)
  await login(student)
  await denied(rateRange(89, 89))
  await login(admin)
  await db.exec(rateRange(12, 12))
  await login(student)
  await db.exec(rateRange(89, 89))
  assert.equal(await scalar('select lab_usage()'), 2148)
  assert.ok((await scalar('select count(*) from notifications')) > 0)
  await db.exec('update notifications set read_at=now()')
  await db.exec(`delete from comments where id='${note}'`)
  assert.equal(await scalar('select reply_to from comments'), null)
  for (let i = 0; i < 19; i++) await db.exec(reserve('free', 50000000))
  await assert.rejects(db.exec(reserve('free', 50000000)), /容量不足/)
  // V1.8: preserve historical audio and use one shared quota for private images.
  await db.exec('reset role')
  const oldAudio=await scalar("select jsonb_agg(to_jsonb(a) order by id)::text from audio a")
  const v18=await readFile('supabase/migrations/008_lab_media_notifications.sql','utf8')
  await db.exec(v18)
  await db.exec(v18)
  assert.equal(await scalar("select jsonb_agg(to_jsonb(a)-'image_mime' order by id)::text from audio a"),oldAudio)
  assert.equal(await scalar("select public from storage.buckets where id='lab-images'"),false)
  await login(student)
  const usageBefore=await scalar('select lab_usage()')
  const photo=await scalar(`insert into audio(pair_id,title,kind,bytes,duration,ext,image_mime)
    values ('${pair}','photo','free',1000,0,'heic','image/heic') returning id`)
  const photoObject=`insert into storage.objects values ('lab-images','${pair}/${photo}.heic','{"size":1000,"mimetype":"image/heic"}')`
  assert.equal(await scalar('select lab_usage()'),Number(usageBefore)+1000)
  await denied(`insert into storage.objects values ('lab-audio','${pair}/${photo}.heic','{"size":1000,"mimetype":"image/heic"}')`)
  await login(admin)
  await denied(photoObject)
  assert.equal(await scalar("select count(*) from storage.objects where bucket_id='lab-images'"),0)
  await login(student)
  await db.exec(photoObject)
  await db.exec(finish(photo))
  await login(admin)
  assert.equal(await scalar("select count(*) from storage.objects where bucket_id='lab-images'"),1)
  assert.match(await scalar("select body from notifications where body like '%画像が届きました%' limit 1"),/S：画像が届きました/)
  await db.exec(`insert into comments(pair_id,audio_id,body,at_ms) values ('${pair}','${photo}','image comment',0)`)
  await denied(`insert into comments(pair_id,audio_id,body,at_ms) values ('${pair}','${photo}','bad',1)`)
  await db.exec("update comments set body='updated image comment' where audio_id='"+photo+"'")
  await login(student)
  assert.equal(await scalar("select count(*) from notifications where body like '%画像%コメント%届きました%'"),1)
  assert.equal(await scalar("select count(*) from notifications where body like '%画像%コメント%更新%'"),1)
  await db.exec(`delete from storage.objects where name='${pair}/${photo}.heic'`)
  await db.exec(finish(photo,true))
  assert.equal(await scalar('select lab_usage()'),usageBefore)
  assert.equal(await scalar("select count(*) from comments where audio_id='"+photo+"'"),1)
  await login(stranger)
  await count('profiles', 1)
  for (const table of [
    'pairs',
    'missions',
    'ratings',
    'audio',
    'comments',
    'notifications',
    'reviews',
    'submissions',
    'mission_skills',
    'storage.objects',
  ])
    await count(table, 0)
  await denied(comment('bad'))
  await denied(reserve('free'))
  await denied(finish(take2, true))
  await denied(rate)
  await denied(mission)
})
