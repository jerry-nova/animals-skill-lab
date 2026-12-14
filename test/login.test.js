import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { login } from '../supabase/functions/lab-login/index.js'

test('issuance, private credentials, uniform errors and fail-closed rate limit', async () => {
  const config = {
    SUPABASE_URL:'https://example.org', SUPABASE_ANON_KEY:randomUUID(),
    SUPABASE_SERVICE_ROLE_KEY:randomUUID(), LAB_PEPPER:randomUUID(), LAB_ISSUE_SECRET:randomUUID()
  }
  let allowed = true
  const users = new Map()
  let calls = 0
  const send = async (url, options) => {
    const data = JSON.parse(options.body)
    if (url.endsWith('lab_take_attempt')) return Response.json(allowed)
    calls++
    if (options.method === 'PUT') return Response.json({id:url.split('/').pop()})
    if (url.endsWith('/admin/users')) {
      users.set(data.email,data.password)
      return Response.json({id:randomUUID()})
    }
    if (options.headers.apikey !== config.SUPABASE_ANON_KEY || users.get(data.email)!==data.password)
      return Response.json({detail:'private'},{status:400})
    return Response.json({access_token:'access',refresh_token:'refresh',user:data})
  }
  const invoke = body => login(new Request(config.SUPABASE_URL,{
    method:'POST',body:JSON.stringify(body)
  }), name=>config[name],send)
  const issue = {action:'issue',secret:config.LAB_ISSUE_SECRET}
  const {code} = await (await invoke(issue)).json()
  assert.match(code,/^[a-f0-9]{48}$/)
  assert.notEqual((await (await invoke(issue)).json()).code,code)
  assert.equal(users.size,2)
  assert.ok(!JSON.stringify([...users]).includes(code))
  config.LAB_ROTATE_UID = randomUUID()
  const rotated = await (await invoke({...issue,uid:randomUUID()})).json()
  assert.equal(rotated.uid,config.LAB_ROTATE_UID)
  assert.notEqual(rotated.code,code)
  delete config.LAB_ISSUE_SECRET
  const session = await invoke({code})
  assert.deepEqual(await session.json(),{access_token:'access',refresh_token:'refresh'})
  assert.equal(session.headers.get('cache-control'),'no-store')
  for (const body of [issue,{}, {code:'0'.repeat(48)}]) {
    const res = await invoke(body)
    assert.equal(res.status,401)
    assert.deepEqual(await res.json(),{error:'Login unavailable'})
  }
  allowed = false
  const previous = calls
  assert.equal((await invoke({code})).status,401)
  assert.equal(calls,previous)
  assert.equal((await login(new Request(config.SUPABASE_URL,{method:'POST'}),
    key=>config[key],async()=>{throw Error()})).status,401)
})
