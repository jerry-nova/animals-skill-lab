// Supabase Dashboard 用の単一ファイル。リクエストと Auth の応答をログに残さない。
import estimate from 'npm:zxcvbn@4.4.2'

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
}
const reply = (data, status = 200) => Response.json(data, { headers, status })
const deny = () => reply({ error: 'Login unavailable' }, 401)
const encode = (text) => new TextEncoder().encode(text)
const hex = (bytes) => Array.from(bytes, (n) => n.toString(16).padStart(2, '0')).join('')

function valid(code) {
  if (typeof code !== 'string' || !code.isWellFormed() || /[\p{Cc}\p{Cf}]/u.test(code)) return false
  const length = Array.from(code).length
  return length >= 8 && length <= 128
}

// 発行時のみ照会。SHA-1 は Pwned Passwords の範囲検索用で、認証には使わない。
async function safeToIssue(code, send) {
  const terms = ['animals', 'skill', 'lab', 'jerry', 'tiffany', 'nova', 'dj', 'パスワード']
  const normalized = code.normalize('NFKC').trim()
  if (Array.from(normalized).length < 8 || estimate(normalized, terms).guesses < 1e8) return false

  const digest = hex(new Uint8Array(await crypto.subtle.digest('SHA-1', encode(code)))).toUpperCase()
  const response = await send('https://api.pwnedpasswords.com/range/' + digest.slice(0, 5), {
    headers: { 'Add-Padding': 'true' },
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  })
  if (response.status !== 200) return false
  const rows = (await response.text()).trim().split(/\r?\n/)
  let hasData = false
  for (const row of rows) {
    if (!/^[A-F0-9]{35}:\d+$/i.test(row)) return false
    if (Number(row.slice(36)) > 0) {
      hasData = true
      if (row.slice(0, 35).toUpperCase() === digest.slice(5)) return false
    }
  }
  return hasData
}

async function credentials(code, pepper) {
  const key = await crypto.subtle.importKey(
    'raw',
    encode(pepper),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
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

    async function api(path, data, key, method = 'POST') {
      const response = await send(root + path, {
        method,
        redirect: 'error',
        headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      })
      if (!response.ok) throw new Error('Rejected')
      return response.json()
    }

    if ((await api('/rest/v1/rpc/lab_take_attempt', {}, service)) !== true) return deny()
    if (Number(request.headers.get('content-length')) > 4096) return deny()
    const input = await request.json()
    const { code } = input
    if (!valid(code)) return deny()
    if (input.action === 'issue') {
      // 初期設定時のみ有効。新規 Auth ユーザーには DB 権限を付与しない。
      const setup = env('LAB_ISSUE_SECRET')
      if (!setup || setup.length < 32 || setup === pepper || input.secret !== setup) return deny()
      if (code === setup || code === pepper || !(await safeToIssue(code, send))) return deny()
      // 同じ入力は同じ内部メールになる。並行発行も Auth の一意制約で拒否する。
      const identity = await credentials(code, pepper)
      // 再発行先は管理画面で固定。呼び出し元には UID を選ばせない。
      const uid = env('LAB_ROTATE_UID')
      if (uid && !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(uid)) return deny()
      const path = '/auth/v1/admin/users' + (uid ? '/' + uid : '')
      if (uid) {
        const current = await api(path, undefined, service, 'GET')
        if (current.id !== uid || !current.email || current.email === identity.email) return deny()
      }
      const user = await api(path, { ...identity, email_confirm: true }, service, uid ? 'PUT' : 'POST')
      if (!user.id) return deny()
      return reply({ uid: user.id })
    }

    if (input.action !== undefined) return deny()
    const auth = await api('/auth/v1/token?grant_type=password', await credentials(code, pepper), anon)
    if (!auth.access_token || !auth.refresh_token) return deny()
    return reply({ access_token: auth.access_token, refresh_token: auth.refresh_token })
  } catch {
    return deny()
  }
}

if (typeof Deno !== 'undefined') Deno.serve((request) => login(request, (name) => Deno.env.get(name)))
