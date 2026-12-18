import { curriculum, levelNames, levelOf } from './levels.js'
import { bindHistories, view, esc, when, btn, marks, kinds } from './views.js'
import { inspect, upload, draw, pathOf, clock, isImage, bucketOf, imageCanPreview, fileAccept } from './audio.js'
import './lab.css'

const $ = (s) => document.querySelector(s)
const tables = [
  'profiles',
  'pairs',
  'skills',
  'mission_skills',
  'missions',
  'submissions',
  'reviews',
  'ratings',
  'audio',
  'comments',
  'notifications',
]
const pages = ['HOME', 'SKILLS', 'MISSION', 'AUDIO LAB']
const navIcons = [
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 10 9-7 9 7v11H14v-7h-4v7H3Z"/></svg>',
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 20v-6h4v6zM10 20V9h4v11zM17 20V4h4v16z"/></svg>',
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3h14v18H5Z"/><path d="M8 8h8M8 12h8M8 16h5"/></svg>',
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 10v4M7 6v12M12 3v18M17 7v10M21 10v4"/></svg>',
]
async function result(request) {
  const { data, error } = await request
  if (error) throw Error('データを処理できません。権限・容量・接続を確認してください。')
  return data
}
async function rows(db, table) {
  const key =
    table === 'skills'
      ? 'position'
      : ['pairs', 'profiles'].includes(table)
        ? 'id'
        : table === 'mission_skills'
          ? 'mission'
          : 'created_at'
  const list = []
  do {
    let query = db
      .from(table)
      .select('*')
      .order(key, { ascending: key !== 'created_at' })
    if (key !== 'id') query = query.order(table === 'mission_skills' ? 'skill' : 'id')
    const batch = await result(query.range(list.length, list.length + 499))
    list.push(...batch)
    if (batch.length < 500) return list
  } while (true)
}
const field = (label, name, value = '', extra = 'required') =>
  `<label>${label}<input name="${name}" value="${esc(value)}" ${extra}></label>`
const area = (label = 'コメント', value = '', required = false) =>
  `<label>${label}<textarea maxlength="4000" name="body" ${required ? 'required' : ''}>${esc(value)}</textarea></label>`
const select = (label, name, options, value = '', extra = '') =>
  `<label>${label}<select name="${name}" ${extra}>${options.map(([k, v]) => `<option value="${esc(k)}" ${(Array.isArray(value) ? value.includes(k) : k === value) ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>`

// Use native radios for keyboard and screen-reader support, with transparent
// in-dialog choices rather than a second, browser-controlled select popup.
const ratingChoices = () =>
  `<fieldset class="rating-choices"><legend>評価</legend><div class="rating-options">${[['', '未評価'], ...marks.map((v, i) => [String(i), v])].map(([value, label]) => `<label class="rating-option"><input type="radio" name="score" value="${esc(value)}" ${value === '' ? 'checked' : ''}><span>${esc(label)}</span></label>`).join('')}</div></fieldset>`

export function mount(db, me) {
  const lab = $('#lab'),
    screen = $('#screen'),
    player = $('#player'),
    editor = $('#editor'),
    sync = $('#sync'),
    nav = $('nav'),
    motionButton = $('#motion')
  const cancel = new AbortController()
  const bucket = a => db.storage.from(bucketOf(a))
  let version,
    all,
    d,
    team,
    page = 'HOME',
    selectedTier,
    selectedStage,
    playing,
    serial = 0,
    busy = false,
    pending = false,
    lastRender,
    frame,
    achievementTimer
  const achievement = $('#achievement')
  const bell = $('#notificationBell'), badge = $('#notificationBadge')
  const inbox = $('#notificationDialog'), inboxList = $('#notificationList'), inboxError = $('#notificationError')
  let inboxBusy = false, initialInbox = true
  const unread = () => (all?.notifications || []).filter(n=>!n.read_at)
  function renderInbox() {
    const notices = unread()
    bell.hidden = false
    badge.hidden = !notices.length
    badge.textContent = notices.length > 99 ? '99+' : String(notices.length)
    bell.setAttribute('aria-label', notices.length ? '通知、未読'+notices.length+'件' : '通知、未読なし')
    inboxList.innerHTML = notices.length
      ? `<div class="notice-summary"><span>未読 ${notices.length}件</span><button type="button" data-notice="all">すべて既読</button></div>`+
        notices.map(n=>`<div class="notice-item"><div><p>${esc(n.body)}</p><time>${when(n.created_at)}</time></div><button type="button" data-notice="${esc(n.id)}">既読</button></div>`).join('')
      : '<p class="empty-state">未読の通知はありません</p>'
    if (inboxBusy) for (const b of inboxList.querySelectorAll('button')) b.disabled=true
  }
  function openInbox() {
    if (inbox.open || editor.open) return
    inboxError.textContent=''
    renderInbox()
    inbox.showModal()
    bell.setAttribute('aria-expanded','true')
  }
  bell.onclick = openInbox
  inbox.onclose = () => bell.setAttribute('aria-expanded','false')
  inbox.onclick = async e => {
    const button=e.target.closest('[data-notice]')
    if (!button) return
    if (button.dataset.notice==='close') { inbox.close(); return }
    if (inboxBusy) return
    const ids=unread().filter(n=>button.dataset.notice==='all'||n.id===button.dataset.notice).map(n=>n.id)
    if (!ids.length) return
    inboxBusy=true
    inboxError.textContent=''
    renderInbox()
    const now=new Date().toISOString()
    try {
      await result(db.from('notifications').update({read_at:now}).in('id',ids))
      if (disposed()) return
      for (const n of all.notifications) if(ids.includes(n.id)) n.read_at=now
      await refresh(true)
    } catch { inboxError.textContent='既読にできませんでした。再試行してください。' }
    finally { inboxBusy=false; if(!disposed()) renderInbox() }
  }
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
  let motion = !reducedMotion.matches
  function setMotion() {
    document.documentElement.dataset.motion = motion ? 'on' : 'off'
    motionButton.setAttribute('aria-pressed', String(motion))
    motionButton.textContent = 'MOTION ' + (motion ? 'ON' : 'OFF')
    motionButton.disabled = reducedMotion.matches
    if (reducedMotion.matches) motionButton.title = 'OSの視覚効果を減らす設定が有効です'
    else motionButton.removeAttribute('title')
    if (!motion) {
      cancelAnimationFrame(frame)
      for (const n of screen.querySelectorAll('[data-count]')) n.textContent = n.dataset.count + (n.dataset.suffix ?? '%')
    }
  }
  motionButton.onclick = () => { motion = !motion; setMotion() }
  reducedMotion.addEventListener('change', () => { motion = !reducedMotion.matches; setMotion() }, { signal: cancel.signal })
  setMotion()
  function announce(message) {
    clearTimeout(achievementTimer)
    achievement.textContent = message
    achievement.hidden = false
    achievementTimer = setTimeout(() => { achievement.hidden = true; achievement.textContent = '' }, 5000)
  }
  function countProgress() {
    cancelAnimationFrame(frame)
    if (!motion || reducedMotion.matches) return
    const numbers = [...screen.querySelectorAll('[data-count]')]
    if (!numbers.length) return
    const start = performance.now()
    function tick(now) {
      const t = Math.min(1, (now - start) / 700)
      for (const n of numbers) n.textContent = Math.round(Number(n.dataset.count) * (1 - (1 - t) ** 3)) + (n.dataset.suffix ?? '%')
      if (t < 1 && !disposed()) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
  }
  const disposed = () => cancel.signal.aborted
  lab.hidden = false
  const notice = (msg) => {
    if (!disposed()) sync.textContent = msg
  }
  const rpc = (name, args) => result(db.rpc('lab_' + name, args))
  const insert = (name, values) => result(db.from(name).insert({ pair_id: team.id, ...values }))
  function closePlayer() {
    playing = null
    player.querySelector('audio')?.pause()
    player.replaceChildren()
    player.hidden = true
  }
  function render() {
    if (!team) {
      $('#toolbar').replaceChildren()
      nav.replaceChildren()
      nav.hidden = true
      lastRender = undefined
      screen.textContent = '担当ペアが未登録です。管理者にご確認ください。'
      closePlayer()
      return
    }
    d = Object.fromEntries(
      Object.entries(all).map(([k, v]) => [
        k,
        Array.isArray(v) ? v.filter((r) => !r.pair_id || r.pair_id === team.id) : v,
      ]),
    )
    // Only the instructor needs to identify and switch between their students.
    // The visible select shows the student's name only; its purpose is accessible.
    const coached = all.pairs.filter(t => t.coach === me)
    $('#toolbar').innerHTML = team.coach === me
      ? `<select name="team" aria-label="受講生を選択">${coached.map(t => `<option value="${esc(t.id)}" ${t.id === team.id ? 'selected' : ''}>${esc(all.profiles.find(p => p.id === t.student)?.name ?? '受講生')}</option>`).join('')}</select>`
      : ''
    const state = curriculum(d, team)
    const previous = lastRender
    const enter = !previous || previous.team !== team.id || previous.page !== page
    const sameTeam = previous?.team === team.id
    const unlocked = sameTeam ? state.courses.filter(c => c.open && !previous.open.includes(c.code)) : []
    const progress = sameTeam && (previous.required !== state.requiredDone || previous.extra !== state.extraDone)
    lastRender = { team: team.id, page, open: state.courses.filter(c => c.open).map(c => c.code), required: state.requiredDone, extra: state.extraDone }
    if (enter) nav.innerHTML = pages
      .map((p,i) => `<button data-act="page" data-id="${p}" aria-pressed="${page===p}" aria-current="${page===p}">${navIcons[i]}<span>${p}</span></button>`)
      .join('')
    nav.hidden = false
    $('#pageLabel').textContent = page
    if (selectedStage && !(team.coach === me ? state.courses : state.groups).some(g=>g.code===selectedStage)) selectedStage = undefined
    cancelAnimationFrame(frame)
    screen.classList.toggle('motion-enter', enter)
    screen.classList.toggle('motion-progress', progress)
    screen.innerHTML = view(d, team, me, page, { tier: selectedTier, stage: selectedStage })
    if (enter || progress) countProgress()
    if (unlocked.length) {
      announce(unlocked.some(c => c.level === '番外編') ? '必修達成！番外編が解放されました。' : unlocked.map(c => c.code).join('・') + ' 解放！')
    } else if (progress && state.requiredDone + state.extraDone === 89) announce('全89項目、習得完了！')
    if (page === 'SKILLS') bindHistories(screen, d.ratings, team)
    if (playing) {
      if (!d.audio.some((a) => a.id === playing.id && !a.deleted_at)) closePlayer()
      else comments()
    }
  }
  async function refresh(force = false) {
    const id = ++serial
    try {
      const nextVersion = await rpc('revision')
      if (disposed() || id !== serial || (!force && editor.open)) return
      if (!force && all && version === nextVersion) {
        notice('')
        return
      }
      const values = await Promise.all([...tables.map((t) => rows(db, t)), rpc('usage')])
      if (disposed() || id !== serial || (!force && editor.open)) return
      const next = Object.fromEntries([...tables, 'usage'].map((t, i) => [t, values[i]]))
      if (next.pairs.length && next.skills.filter((s) => s.curriculum_no != null).length !== 89) {
        notice(
          '固定カリキュラムを確認できません。管理者は 007_curriculum.sql の適用状況をご確認ください。',
        )
        return
      }
      if (force || JSON.stringify(next) !== JSON.stringify(all)) {
        all = next
        renderInbox()
        if (initialInbox) {
          initialInbox=false
          const seen='lab-notice-seen:'+me
          if (!sessionStorage.getItem(seen)) {
            sessionStorage.setItem(seen,'1')
            if (unread().length) openInbox()
          }
        }
        team = all.pairs.find((t) => t.id === team?.id) || all.pairs[0]
        render()
      }
      version = nextVersion
      notice('')
    } catch (e) {
      if (id === serial) notice('同期できません。自動で再試行します。')
    }
  }
  notice('データを読み込み中…')
  refresh()
  const poll = () => {
    if (!document.hidden && !busy && !editor.open) refresh()
  }
  const timer = setInterval(poll, 10000)
  document.addEventListener('visibilitychange', poll, { signal: cancel.signal })
  lab.onchange = (e) => {
    if (e.target.name === 'team') {
      const next = all.pairs.find((t) => t.id === e.target.value && t.coach === me)
      if (!next) return
      team = next
      selectedTier = selectedStage = undefined
      achievement.hidden = true
      achievement.textContent = ''
      closePlayer()
      render()
    }
  }
  function dialog(title, content, save) {
    editor.innerHTML = `<form><h3>${esc(title)}</h3>${content}<progress hidden max="1"></progress>
      <p role="alert"></p><button>保存</button>${btn('cancel', 'キャンセル')}</form>`
    editor.showModal()
    editor.oncancel = (e) => {
      if (busy) e.preventDefault()
    }
    editor.querySelector('[data-act=cancel]').onclick = () => {
      if (!busy) editor.close()
    }
    editor.querySelector('form').onsubmit = async (e) => {
      e.preventDefault()
      if (busy) return
      busy = true
      const data = new FormData(e.target)
      const alert = editor.querySelector('[role=alert]')
      alert.textContent = '処理中…'
      e.target.querySelectorAll('button').forEach((b) => (b.disabled = true))
      try {
        await save(Object.fromEntries(data), data)
        if (!disposed()) {
          editor.close()
          const previousMessage = achievement.textContent
          await refresh(true)
          if (!disposed() && achievement.textContent === previousMessage) announce('保存しました')
        }
      } catch (err) {
        alert.textContent = err.message
      } finally {
        busy = false
        e.target.querySelectorAll('button').forEach((b) => (b.disabled = false))
      }
    }
  }
  const finish = (target, removing = false) => rpc('finish', { target, removing })
  function uploadForm(action, id) {
    const fixedKind = action === 'demo' ? 'demo' : action === 'submit' ? 'submission' : null
    const canSubmit = team.student===me
    const available = d.missions.filter(m=>!m.archived_at)
    const submittable = available.filter(m=>['未着手','練習中','再提出'].includes(m.status))
    const choices = Object.entries(kinds)
    const defaultKind = fixedKind || 'practice'
    const kindCards = `<fieldset class="rating-choices kind-choices"><legend>種別</legend><div class="rating-options kind-options">${choices.map(([value,label])=>{
      const unavailable=(fixedKind!==null && value!==fixedKind) || (value==='submission' && (!canSubmit || !submittable.length))
      return `<label class="rating-option"><input type="radio" name="kind" value="${esc(value)}" ${value===defaultKind?'checked':''} ${unavailable?'disabled':''}><span>${esc(label)}</span></label>`
    }).join('')}</div></fieldset>`
    const missionField = select('課題','mission', id ? [[id,d.missions.find(m=>m.id===id).title]] : [['','なし'],...available.map(m=>[m.id,m.title])])
    dialog(
      'AUDIO LAB',
      field('タイトル', 'title') + kindCards + missionField +
      field('音源・画像 • 最大50MB', 'file', '', `type="file" required accept="${esc(fileAccept)}"`) +
      '<p class="file-hint">音源：MP3・WAV・M4A ／ 画像：各種画像形式</p>' + area(),
      async ({ file, mission, ...form }) => {
        if (form.kind==='submission' && (!canSubmit || !submittable.some(m=>m.id===mission))) throw Error('提出する課題を選択してください。')
        const progress = editor.querySelector('progress')
        progress.hidden = false
        progress.removeAttribute('value')
        const meta = await inspect(file, d.usage)
        if (disposed()) return
        const track = await result(
          db.from('audio').insert({ ...meta, ...form, mission: mission || null, pair_id: team.id }).select().single(),
        )
        progress.value = 0
        try {
          await upload(db, track, file, progress, cancel.signal)
          await finish(track.id)
        } catch {
          await refresh(true)
          throw Error('送信または確定に失敗しました。AUDIO LAB で送信確認か削除を選んでください。')
        }
      },
    )
    const missionSelect=editor.querySelector('[name=mission]')
    const updateMission=()=>{
      const submission=editor.querySelector('[name=kind]:checked')?.value==='submission'
      for (const option of missionSelect.options) option.disabled=submission&&!submittable.some(m=>m.id===option.value)
      missionSelect.required=submission
      if(missionSelect.selectedOptions[0]?.disabled) missionSelect.value=submission?(submittable[0]?.id||''):''
    }
    editor.querySelector('.kind-options').addEventListener('change',updateMission)
    updateMission()
  }
  function comments() {
    if (!playing) return
    const audio = player.querySelector('audio')
    const image = isImage(playing)
    const list = d.comments.filter(c=>c.audio_id===playing.id).sort((a,b)=>a.at_ms-b.at_ms)
    if(audio) {
      const paint=()=>{
        draw(player.querySelector('canvas'),playing,audio.currentTime,list)
        player.querySelector('output').textContent=clock(audio.currentTime)+' / '+clock(playing.duration)
      }
      audio.ontimeupdate=paint
      paint()
    }
    player.querySelector('.notes').innerHTML=list.map(c=>{
      const parent=list.find(r=>r.id===c.reply_to)
      return `<div class="note">${image?'':btn('seek',clock(c.at_ms/1000),c.id)}
        ${esc(d.profiles.find(p=>p.id===c.author)?.name)} · ${when(c.created_at)}
        ${parent?'<blockquote>↳ '+esc(parent.body)+'</blockquote>':''}<p>${esc(c.body)}</p>
        ${btn('reply','返信',c.id)}${c.author===me?btn('edit','編集',c.id)+btn('remove','削除',c.id):''}</div>`
    }).join('')
  }
  async function openTrack(a) {
    closePlayer()
    playing=a
    player.hidden=false
    const image=isImage(a)
    const preview=imageCanPreview(a)
    player.innerHTML=`<h3>${esc(a.title)}</h3>${btn('close','閉じる')}
      ${image?`<div class="image-preview">${preview?'<img alt="共有画像" hidden>':''}<p class="image-fallback" ${preview?'hidden':''}>この形式は端末上でプレビューできない場合があります。元の画像を保存して確認してください。</p></div>${btn('download','画像を保存',a.id)}${btn('comment','＋ 画像にコメント')}`:
      `<canvas width="1400" height="180" aria-label="波形上をタップして移動"></canvas><output></output>${a.peaks?'':'　この音源の波形はありません'}<audio controls preload="metadata"></audio>${btn('comment','＋ 現在位置にコメント')}`}
      <p role="status"></p><div class="notes"></div>`
    const audio=player.querySelector('audio'), img=player.querySelector('.image-preview img')
    comments()
    player.scrollIntoView({block:'start'})
    if(image&&!preview) return
    const {signedUrl}=await result(bucket(a).createSignedUrl(pathOf(a),7200))
    if(playing?.id!==a.id||disposed()) return
    if(img) {
      img.onload=()=>{img.hidden=false}
      img.onerror=()=>{img.hidden=true;player.querySelector('.image-fallback').hidden=false}
      img.src=signedUrl
    } else if(audio){
      audio.onerror=()=>{player.querySelector('[role=status]').textContent='再生できません。再度開くか MP3 に変換してください。'}
      player.querySelector('canvas').onclick=e=>{audio.currentTime=(e.offsetX/e.currentTarget.clientWidth)*a.duration}
      audio.src=signedUrl
    }
  }
  async function act(action, id) {
    const track = d.audio.find((a) => a.id === id)
    const note = d.comments.find((c) => c.id === id)
    const audio = player.querySelector('audio')
    const { groups, courses } = curriculum(d, team)
    const visible = groups.flatMap((g) => g.skills)

    const available = visible.map((s) => [s.id, s.name])
    switch (action) {
      case 'tier': {
        selectedTier = id
        for (const button of screen.querySelectorAll('[data-act=tier]')) button.setAttribute('aria-pressed', String(button.dataset.id === id))
        for (const group of screen.querySelectorAll('[data-tier-map]')) group.hidden = group.dataset.tierMap !== id
        return
      }
      case 'select-stage': {
        if (!(team.coach === me ? courses : groups).some(g => g.code === id)) {
          announce('未解放のステージです。前のステージを習得すると解放されます。')
          return
        }
        selectedStage = id
        page = 'SKILLS'
        render()
        if (team.coach === me && !groups.some(g => g.code === id)) {
          const target = [...screen.querySelectorAll('[data-stage]')].find(g => g.dataset.stage === id)
          target?.scrollIntoView({ block: 'start', behavior: 'instant' })
        } else window.scrollTo({ top: 0, behavior: 'instant' })
        return
      }
      case 'page':
      case 'missions':
      case 'open-skills':
        page = action === 'page' ? id : action === 'open-skills' ? 'SKILLS' : 'MISSION'
        selectedStage = undefined
        if (page === 'HOME') selectedTier = undefined
        render()
        window.scrollTo({ top: 0, behavior: 'instant' })
        return
      case 'rate':
        if (!visible.some((s) => s.id === id)) throw Error('未解放のスキルです。')
        return dialog(
          d.skills.find((s) => s.id === id).name,
          ratingChoices() + area(),
          (v) =>
            insert('ratings', {
              skill: id,
              score: v.score === '' ? null : Number(v.score),
              body: v.body,
            }),
        )
      case 'skill': {
        const skill = visible.find((s) => s.id === id)
        if (skill?.curriculum_no) throw Error('固定項目は変更できません。')
        if (id && !skill) throw Error('未解放のスキルです。')
        const hiddenParent = skill?.parent && !visible.some((s) => s.id === skill.parent)
        return dialog(
          'SKILL',
          field('項目名', 'name', skill?.name) +
            field('説明', 'description', skill?.description) +
            select(
              '段階',
              'level',
              levelNames.map((n, i) => [String(i + 1), n]),
              String(levelOf(skill || {})),
            ) +
            (hiddenParent
              ? ''
              : select(
                  '親スキル',
                  'parent',
                  [['', 'なし'], ...available.filter(([k]) => k !== id)],
                  skill?.parent,
                )),
          (v) => {
            v.parent = hiddenParent ? skill.parent : v.parent || null
            v.level = Number(v.level)
            let parent = v.parent
            const seen = new Set([id])
            while (parent) {
              if (seen.has(parent)) throw Error('親スキルが循環しています。')
              seen.add(parent)
              parent = d.skills.find((s) => s.id === parent)?.parent
            }
            return result(
              id
                ? db.from('skills').update(v).eq('id', id)
                : db.from('skills').insert({ ...v, position: d.skills.length + 1 }),
            )
          },
        )
      }
      case 'remove-mission': {
        const m = d.missions.find((m) => m.id === id)
        if (
          !m ||
          !confirm(
            '課題「' + m.title + '」を削除しますか？ 音源・提出履歴がある場合はアーカイブします。',
          )
        )
          return
        await rpc('remove_mission', { target: id })
        break
      }
      case 'edit-mission':
      case 'new': {
        const m = action === 'edit-mission' ? d.missions.find((m) => m.id === id) : null
        const local = m?.due_at
          ? new Date(new Date(m.due_at).getTime() - new Date(m.due_at).getTimezoneOffset() * 60000)
              .toISOString()
              .slice(0, 16)
          : ''
        return dialog(
          m ? 'EDIT MISSION' : 'NEW MISSION',
          field('タイトル', 'name', m?.title) +
            area('説明', m?.description || '', true) +
            '<fieldset class="targets"><legend>対象スキル（複数選択可）</legend>' +
            groups
              .map(
                (g) =>
                  `<h4>${g.level} · ${g.code}　${g.title}</h4>` +
                  g.skills
                    .map((s) => {
                      const checked =
                        m && d.mission_skills.some((t) => t.mission === id && t.skill === s.id)
                      return `<label><input type="checkbox" name="targets" value="${esc(s.id)}" ${checked ? 'checked' : ''}>${esc(s.label_ja ?? s.name)}</label>`
                    })
                    .join(''),
              )
              .join('') +
            '</fieldset>' +
            field(
              '難易度 1〜5',
              'level_no',
              String(m?.difficulty || 1),
              'required type="number" min="1" max="5"',
            ) +
            field('提出期限', 'deadline', local, 'type="datetime-local"'),
          (v, data) => {
            const targets = [
              ...data.getAll('targets'),
              ...(m
                ? d.mission_skills
                    .filter((t) => t.mission === id && !visible.some((s) => s.id === t.skill))
                    .map((t) => t.skill)
                : []),
            ]
            if (!targets.length) throw Error('対象スキルを1つ以上選択してください。')
            return rpc(m ? 'edit_mission' : 'assign', {
              name: v.name,
              notes: v.body,
              targets,
              level_no: Number(v.level_no),
              deadline: v.deadline ? new Date(v.deadline).toISOString() : null,
              ...(m ? { target: id } : { team: team.id }),
            })
          },
        )
      }
      case 'review':
        return dialog(
          'REVIEW',
          select('判定', 'passed', [
            ['no', '再提出'],
            ['yes', '合格'],
          ]) + area('講師コメント', '', true),
          (v) => insert('reviews', { submission: id, body: v.body, passed: v.passed === 'yes' }),
        )
      case 'advance':
        await rpc('advance', { target: id })
        break
      case 'submit':
      case 'demo':
      case 'upload':
        return uploadForm(action, id)
      case 'finish':
        await finish(id)
        break
      case 'delete':
        if (!confirm('ファイルを削除しますか？ 履歴と添削は残ります。')) return
        await result(bucket(track).remove([pathOf(track)]))
        await finish(id, true)
        break
      case 'play':
        return openTrack(track)
      case 'close':
        return closePlayer()
      case 'download': {
        const { signedUrl } = await result(
          bucket(track).createSignedUrl(pathOf(track), 120, { download: track.title + '.' + track.ext }),
        )
        if (!disposed()) location.assign(signedUrl)
        return
      }
      case 'seek':
        audio.currentTime = note.at_ms / 1000
        return
      case 'remove':
        if (!confirm('コメントを削除しますか？')) return
        await result(db.from('comments').delete().eq('id', id))
        break
      case 'comment':
      case 'edit':
      case 'reply': {
        audio?.pause()
        const at = note?.at_ms ?? (audio ? Math.round(audio.currentTime * 1000) : 0)
        return dialog(
          isImage(playing) ? '画像コメント' : clock(at / 1000),
          area(action === 'reply' ? '返信' : 'コメント', action === 'edit' ? note.body : '', true),
          (v) =>
            action === 'edit'
              ? result(db.from('comments').update(v).eq('id', id))
              : insert('comments', { ...v, audio_id: playing.id, at_ms: at, reply_to: id || null }),
        )
      }
    }
    await refresh(true)
  }
  const handleClick = async (e) => {
    const b = e.target.closest('[data-act]')
    if (!b || pending || busy) return
    pending = true
    try {
      await act(b.dataset.act, b.dataset.id)
    } catch (err) {
      notice(err.message)
    } finally {
      pending = false
    }
  }
  lab.onclick = nav.onclick = handleClick
  return () => {
    cancel.abort()
    clearInterval(timer)
    clearTimeout(achievementTimer)
    cancelAnimationFrame(frame)
    achievement.hidden = true
    achievement.textContent = ''
    screen.classList.remove('motion-enter', 'motion-progress')
    closePlayer()
    editor.close()
    editor.replaceChildren()
    inbox.close()
    bell.hidden=true
    badge.hidden=true
    bell.onclick=inbox.onclick=inbox.onclose=null
    inboxList.replaceChildren()
    inboxError.textContent=''
    lab.hidden = true
    lab.onclick = lab.onchange = nav.onclick = motionButton.onclick = null
    nav.hidden = true
    delete document.documentElement.dataset.motion
    for (const node of [screen, sync, $('#toolbar'), nav]) node.replaceChildren()
  }
}
