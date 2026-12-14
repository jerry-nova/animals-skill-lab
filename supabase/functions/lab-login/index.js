// Supabase Dashboard 用の単一ファイル。リクエストと Auth の応答をログに残さない。
const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
}
const reply = (data, status = 200) => Response.json(data, { headers, status })
const deny = () => reply({ error: 'Login unavailable' }, 401)
const encode = text => new TextEncoder().encode(text)
const hex = bytes => Array.from(bytes, n => n.toString(16).padStart(2, '0')).join('')

async function credentials(code, pepper) {
  const key = await crypto.subtle.importKey('raw', encode(pepper),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  async function derive(label) {
    const bytes = await crypto.subtle.sign('HMAC', key, encode(label + ':' + code))
    return hex(new Uint8Array(bytes))
  }
  return {
    email: (await derive('id')).slice(0, 48) + '@accounts.example.com',
    password: (await derive('password')) + 'aA1!',
  }
}

export async function login(request, env, send = fetch) {
  if (request.method === 'OPTIONS') return new Response(null, { headers })
  if (request.method !== 'POST') return deny()
  try {
    const root = env('SUPABASE_URL')
    const service = env('SUPABASE_SERVICE_ROLE_KEY')
    const anon = env('SUPABASE_ANON_KEY')
    const pepper = env('LAB_PEPPER')
    if (!root || !service || !anon || !pepper || pepper.length < 32) return deny()

    async function post(path, data, key, method = 'POST') {
      const response = await send(root + path, {
        method, redirect: 'error',
        headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      })
      if (!response.ok) throw new Error('Rejected')
      return response.json()
    }

    if (await post('/rest/v1/rpc/lab_take_attempt', {}, service) !== true) return deny()
    if (Number(request.headers.get('content-length')) > 512) return deny()
    const input = await request.json()
    if (input.action === 'issue') {
      // 初期設定時のみ有効。新規 Auth ユーザーには DB 権限を付与しない。
      const setup = env('LAB_ISSUE_SECRET')
      if (!setup || setup.length < 32 || setup === pepper || input.secret !== setup) return deny()
      const code = hex(crypto.getRandomValues(new Uint8Array(24)))
      // 再発行先は管理画面で固定。呼び出し元には UID を選ばせない。
      const uid = env('LAB_ROTATE_UID')
      if (uid && !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(uid)) return deny()
      const user = await post('/auth/v1/admin/users' + (uid ? '/' + uid : ''),
        { ...await credentials(code, pepper), email_confirm: true }, service, uid ? 'PUT' : 'POST')
      if (!user.id) return deny()
      return reply({ uid: user.id, code })
    }

    if (typeof input.code !== 'string' || !/^[0-9a-f]{48}$/.test(input.code)) return deny()
    const auth = await post('/auth/v1/token?grant_type=password',
      await credentials(input.code, pepper), anon)
    if (!auth.access_token || !auth.refresh_token) return deny()
    return reply({ access_token: auth.access_token, refresh_token: auth.refresh_token })
  } catch {
    return deny()
  }
}

if (typeof Deno !== 'undefined') Deno.serve(request => login(request, name => Deno.env.get(name)))
