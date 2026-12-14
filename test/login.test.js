import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID, createHash } from 'node:crypto'
import { registerHooks } from 'node:module'

// Node 24 で Deno の npm: 指定を同じ固定バージョンに解決
const hook = registerHooks({
  resolve(specifier, context, next) {
    return next(specifier === 'npm:zxcvbn@4.4.2' ? 'zxcvbn' : specifier, context)
  },
})
const { login } = await import('../supabase/functions/lab-login/index.js')
hook.deregister()

function fixture() {
  const config = {
    SUPABASE_URL: 'https://example.org',
    SUPABASE_ANON_KEY: randomUUID(),
    SUPABASE_SERVICE_ROLE_KEY: randomUUID(),
    LAB_PEPPER: randomUUID(),
    LAB_ISSUE_SECRET: randomUUID(),
  }
  const users = new Map()
  const state = { allowed: true, ranges: [], calls: 0, rangeBody: 'A'.repeat(35) + ':3' }
  const send = async (url, options) => {
    if (url.startsWith('https://api.pwnedpasswords.com/range/')) {
      state.ranges.push({ url, headers: options.headers })
      return new Response(state.rangeBody)
    }
    if (url.endsWith('lab_take_attempt')) return Response.json(state.allowed)
    state.calls++
    const id = url.split('/').pop()
    if (options.method === 'GET') return Response.json(users.get(id))
    const data = JSON.parse(options.body)
    const existing = [...users.values()].find((user) => user.email === data.email)
    if (url.includes('/admin/users')) {
      if (existing) return new Response(null, { status: 422 })
      const uid = options.method === 'PUT' ? id : randomUUID()
      users.set(uid, { ...data, id: uid })
      return Response.json({ id: uid })
    }
    if (options.headers.apikey !== config.SUPABASE_ANON_KEY || existing?.password !== data.password)
      return Response.json({ detail: 'private' }, { status: 400 })
    return Response.json({ access_token: 'access', refresh_token: 'refresh', user: data })
  }
  const invoke = (body) =>
    login(
      new Request(config.SUPABASE_URL, {
        method: 'POST',
        body: JSON.stringify(body),
      }),
      (name) => config[name],
      send,
    )
  const issue = (code) => invoke({ action: 'issue', secret: config.LAB_ISSUE_SECRET, code })
  return { invoke, issue, users, config, state }
}
async function denied(promise) {
  const res = await promise
  assert.equal(res.status, 401)
  assert.deepEqual(await res.json(), { error: 'Login unavailable' })
}
const sample = 'K4#m8!aQ'

test('8-character issuance, uniqueness, UID-preserving rotation and session privacy', async () => {
  const { invoke, issue, users, config, state } = fixture()
  const { uid, ...rest } = await (await issue(sample)).json()
  assert.ok(users.has(uid))
  assert.deepEqual(rest, {})
  assert.ok(!JSON.stringify([...users]).includes(sample))
  await denied(issue(sample))
  const other = randomUUID()
  assert.equal((await issue(other)).status, 200)
  config.LAB_ROTATE_UID = uid
  await denied(issue(other))
  await denied(issue(sample))
  assert.equal((await invoke({ code: sample })).status, 200)
  const code = randomUUID().repeat(3)
  assert.deepEqual(await (await issue(code)).json(), { uid })
  assert.equal(users.size, 2)
  const checks = state.ranges.length
  delete config.LAB_ISSUE_SECRET
  await denied(issue(randomUUID()))
  await denied(invoke({ code: sample }))
  const session = await invoke({ code })
  assert.deepEqual(await session.json(), { access_token: 'access', refresh_token: 'refresh' })
  assert.equal(session.headers.get('cache-control'), 'no-store')
  assert.equal(state.ranges.length, checks)
})

test('reject invalid, weak and compromised choices before Auth writes', async () => {
  const { invoke, issue, state, config } = fixture()
  for (const code of [null, [], {}, 'a'.repeat(129), '😀'.repeat(7), '1234567', 'a\nbcdefg!']) {
    await denied(issue(code))
    await denied(invoke({ code }))
  }
  for (const code of [
    '12345678',
    'Tiffany2026!',
    'Animals2026!',
    config.LAB_PEPPER,
    config.LAB_ISSUE_SECRET,
  ])
    await denied(issue(code))
  assert.equal(state.ranges.length, 0)
  const digest = createHash('sha1').update(sample).digest('hex').toUpperCase()
  state.rangeBody = digest.slice(5) + ':1\r\n'
  await denied(issue(sample))
  assert.deepEqual(state.ranges, [
    {
      url: 'https://api.pwnedpasswords.com/range/' + digest.slice(0, 5),
      headers: { 'Add-Padding': 'true' },
    },
  ])
  state.rangeBody = 'invalid'
  await denied(issue(sample))
  assert.equal(state.calls, 0)
})

test('fail closed on short keys, missing throttle or exhausted budget', async () => {
  const { invoke, issue, state, config } = fixture()
  config.LAB_ISSUE_SECRET = 's'.repeat(31)
  await denied(issue(sample))
  config.LAB_ISSUE_SECRET = config.LAB_PEPPER
  await denied(issue(sample))
  config.LAB_ISSUE_SECRET = randomUUID()
  state.allowed = false
  await denied(issue(sample))
  await denied(invoke({ code: sample }))
  state.allowed = true
  config.LAB_PEPPER = 'x'.repeat(31)
  await denied(invoke({ code: sample }))
  assert.equal(state.calls, 0)
  assert.equal(state.ranges.length, 0)
  config.LAB_PEPPER = randomUUID()
  await denied(
    login(
      new Request(config.SUPABASE_URL, { method: 'POST', body: JSON.stringify({ code: sample }) }),
      (key) => config[key],
      async () => {
        throw Error()
      },
    ),
  )
})
