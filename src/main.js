// Remove tracking parameters without reloading or altering other URL state.
const cleanUrl = new URL(window.location.href);
let trackingRemoved = false;
for (const key of [...cleanUrl.searchParams.keys()]) {
  if (/^utm_/i.test(key)) {
    cleanUrl.searchParams.delete(key);
    trackingRemoved = true;
  }
}
if (trackingRemoved) window.history.replaceState(window.history.state, '', cleanUrl.pathname + cleanUrl.search + cleanUrl.hash);

import '@fontsource/michroma/latin-400.css'
import '@fontsource/barlow-condensed/latin-700.css'
import '@fontsource/inter/latin-400.css'
import '@fontsource/inter/latin-700.css'
import '@fontsource-variable/noto-sans-jp'
import { mount } from './lab.js'
import { createClient } from '@supabase/supabase-js'

const db = createClient(
  'https://qqxrmxerftfspgyrhosp.supabase.co',
  'sb_publishable_Ms4JYqzy47N6wjJ-s9LKOQ_p4HHsU2z',
  { auth: { detectSessionInUrl: false, storage: sessionStorage } },
)
const el = (selector) => document.querySelector(selector)
const form = el('form')
const status = el('#status')
const logout = el('#logout')
const roles = { admin: '管理者・DJ講師', coach: 'DJ講師', student: '受講者' }
let revision = 0,
  dispose,
  active

db.auth.onAuthStateChange((event, session) => {
  if (session && active === session.user.id && dispose) return
  dispose?.()
  dispose = null
  if (!session && active) sessionStorage.removeItem('lab-notice-seen:'+active)
  active = session?.user.id
  const current = ++revision
  el('#login').hidden = !!session
  logout.hidden = !session
  el('#member').hidden = true
  el('#member h2').textContent = el('#role').textContent = el('#avatar').textContent = ''
  delete document.body.dataset.role
  status.textContent = session ? 'プロフィールを確認中…' : ''
  if (!session) return
  // Auth のロック解放後に RLS 対象のデータを取得
  setTimeout(async () => {
    const { data, error } = await db
      .from('profiles')
      .select('name,role')
      .eq('id', session.user.id)
      .maybeSingle()
    if (current !== revision) return
    if (error || !data || !Object.hasOwn(roles, data.role)) {
      status.textContent = '利用権限を確認できません。通信状態または管理者の登録設定をご確認ください。'
      return
    }
    document.body.dataset.role = data.role
    el('#member h2').textContent = data.name
    el('#avatar').textContent = Array.from(data.name || '?')[0]?.toUpperCase() ?? '?'
    el('#role').textContent = roles[data.role]
    el('#member').hidden = false
    dispose = mount(db, session.user.id)
    status.textContent = ''
  }, 0)
})

form.onsubmit = async (event) => {
  event.preventDefault()
  const code = form.elements.code.value
  const length = Array.from(code).length
  if (length < 8 || length > 128 || /[\p{Cc}\p{Cf}]/u.test(code)) {
    status.textContent = 'アクセスパスワードは制御文字を除く8〜128文字で入力してください。'
    return
  }
  const button = form.querySelector('button')
  button.disabled = true
  status.textContent = '認証中…'
  try {
    form.reset()
    const { data, error } = await db.functions.invoke('lab-login', { body: { code } })
    if (error || !data?.access_token || !data.refresh_token) throw new Error()
    const result = await db.auth.setSession(data)
    if (result.error || !result.data.session) throw new Error()
  } catch {
    status.textContent =
      'ログインできません。入力内容と通信状態を確認し、しばらく待って再試行してください。'
  } finally {
    button.disabled = false
  }
}
logout.onclick = async () => {
  logout.disabled = true
  try {
    const { error } = await db.auth.signOut({ scope: 'local' })
    if (error) throw error
  } catch {
    status.textContent = 'ログアウトできません。通信状態をご確認の上、再試行してください。'
  } finally {
    logout.disabled = false
  }
}
