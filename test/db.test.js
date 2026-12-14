import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

test('PostgreSQL: row isolation, immutable ratings, coach permissions and private objects', async t => {
  const db = new PGlite()
  t.after(() => db.close())
  const [admin, student, stranger, pair, audio] = [1,2,3,4,5].map(n=>'00000000-0000-4000-8000-00000000000'+n)
  await db.exec(`
    create role service_role; create role anon; create role authenticated;
    create schema auth; create schema storage;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql as $$ select current_setting('app.uid')::uuid $$;
    create table storage.buckets(id text,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(bucket_id text,name text);
    alter table storage.objects enable row level security;
    grant usage on schema auth,storage to authenticated,anon;
    grant select on storage.objects to authenticated,anon;
  `)
  await db.exec(await readFile('supabase/migrations/001_lab.sql','utf8'))
  await db.exec(`
    insert into auth.users values ('${admin}'),('${student}'),('${stranger}');
    insert into profiles values ('${admin}','A','admin'),('${student}','S','student'),('${stranger}','B','coach');
    insert into pairs(id,coach,coach_role,student) values ('${pair}','${admin}','admin','${student}');
    insert into audio(id,pair_id,owner_id,title,kind,bytes,duration,ext)
    values ('${audio}','${pair}','${student}','test','free',100,1,'mp3');
    insert into storage.objects values ('lab-audio','${pair}/${audio}.mp3');
    set role anon;
  `)
  const count = async (table,n) => assert.equal((await db.query('select * from '+table)).rows.length,n,table)
  const denied = sql => assert.rejects(db.exec(sql),{code:'42501'})
  const login = id => db.exec("set role authenticated; set app.uid='"+id+"'")
  await db.exec('reset role')
  const migration = await readFile('supabase/migrations/002_login_limit.sql','utf8')
  await db.exec(migration)
  await db.exec(migration)
  await db.exec('set role service_role')
  const allowed = async () => (await db.query('select lab_take_attempt() as ok')).rows[0].ok
  for(let i=0;i<30;i++) assert.equal(await allowed(),true)
  assert.equal(await allowed(),false)
  await db.exec("reset role; update lab_private.login_window set started=now()-interval '61 seconds'; set role service_role")
  assert.equal(await allowed(),true)
  await db.exec('set role anon')
  await denied('select lab_take_attempt()')
  await denied('select * from profiles')
  await count('storage.objects',0)
  await login(student)
  await denied('select lab_take_attempt()')
  await count('skills',10)
  await count('storage.objects',1)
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
  await count('ratings',2)
  await login(stranger)
  await count('profiles',1)
  for (const table of ['pairs','missions','ratings','audio','storage.objects']) await count(table,0)
  await denied(rate)
  await denied(mission)
})
