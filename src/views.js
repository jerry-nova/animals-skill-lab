import { curriculum } from './levels.js'
import { clock, isImage } from './audio.js'
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';')
export const when = (v) =>
  v ? new Date(v).toLocaleString('ja-JP', { dateStyle: 'short', timeStyle: 'short' }) : '期限なし'
export const marks = ['×', '△', '○', '◎']
export const kinds = { practice: '練習', submission: '課題提出', demo: 'お手本', free: '上手くいったMIX' }
export const mb = (n) => (n / 1e6).toFixed(2) + ' MB'
export const btn = (action, label, id = '') =>
  `<button type="button" data-act="${action}" data-id="${esc(id)}">${esc(label)}</button>`
const panel = (title, body, className = '') => `<article class="${className}" data-panel="${esc(title)}"><h3>${title}</h3>${body || '<p class="empty-state">まだありません</p>'}</article>`
const mark = (r) => marks[r?.score] ?? '未評価'
const row = (text, action = '') => `<div class="row"><div>${text}</div>${action}</div>`
const pct = (n, total) => (total ? Math.round((n * 100) / total) : 0)

function ratingEntry(r, label, coach) {
  const comment = r.body ? `<p>${esc(r.body)}</p>` : ''
  const long = r.body && (r.body.length > 120 || r.body.split('\n').length > 4)
  return `<div class="rating-entry">
    <div><span class="${coach ? 'blue' : 'pink'}">${label}　${mark(r)}</span>
    <time datetime="${esc(r.created_at)}">${when(r.created_at)}</time></div>
    ${long ? `<details class="full-comment"><summary>コメントを読む</summary>${comment}</details>` : comment}</div>`
}

const newestFirst = (a, b) => b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id)

// 履歴を開いたスキルだけ直近5件を描画する。古い記録はDBに保持する。
export function bindHistories(screen, ratings, team) {
  const bySkill = new Map()
  for (const rating of ratings) {
    if (rating.pair_id !== team.id) continue
    if (!bySkill.has(rating.skill)) bySkill.set(rating.skill, [])
    bySkill.get(rating.skill).push(rating)
  }
  for (const details of screen.querySelectorAll('.skill-history')) {
    const entries = (bySkill.get(details.dataset.skill) ?? []).sort(newestFirst)
    const recent = entries.slice(0, 5)
    details.querySelector('summary').append(entries.length > 5 ? '（直近5件）' : '（' + recent.length + '件）')
    const records = details.querySelector('.history-list')
    details.ontoggle = () => {
      if (!details.open || records.childElementCount) return
      records.innerHTML = recent.map(r => {
        const coach = r.author === team.coach
        return ratingEntry(r, coach ? '講師評価' : '自己評価', coach)
      }).join('') || '<p>まだ評価がありません</p>'
    }
  }
}

function radar(skills, latest, team) {
  const n = skills.length, cx = 120, cy = 113, radius = 78
  const pt = (i, k) => [cx + Math.sin(i * 2 * Math.PI / n) * radius * k, cy - Math.cos(i * 2 * Math.PI / n) * radius * k]
  const points = (f) => skills.map((_, i) => pt(i, f(i)).join(',')).join(' ')
  return `<svg class="radar" viewBox="0 0 240 226" role="img" aria-label="自己評価と講師評価の比較">
    ${[1/3,2/3,1].map(k => `<polygon class="radar-grid" points="${points(()=>k)}"/>`).join('')}
    ${skills.map((_,i)=>{const [x,y]=pt(i,1),[lx,ly]=pt(i,1.22);return `<line class="radar-axis" x1="${cx}" y1="${cy}" x2="${x}" y2="${y}"/><text class="radar-label" x="${lx}" y="${ly}" dominant-baseline="middle" text-anchor="middle">${i+1}</text>`}).join('')}
    ${[team.student,team.coach].map((id,j)=>`<polygon class="${j?'radar-coach':'radar-self'}" points="${points(i=>Math.max(0,latest(skills[i].id,id)?.score ?? 0)/3)}"/>`).join('')}
    ${skills.map((s,i)=>{const [x,y]=pt(i,Math.max(0,latest(s.id,team.coach)?.score ?? 0)/3);return `<circle cx="${x}" cy="${y}" r="2.5" fill="#92efff"/>`}).join('')}
    </svg>`
}

const stageDescriptions = [
  '音楽の構造とリズムの基礎を身につける。',
  'デッキ操作と拍・フレーズを揃える技術を磨く。',
  '音量・フェーダー・EQを扱い、ミックスの音質をコントロールする。',
  '曲と曲を自然に繋ぐ基本ミックスを習得する。',
  'さまざまな曲の展開に合わせた切り替えを習得する。',
  'キューとループを活用し、演奏の流れを操る。',
  'エフェクトを活かしてミックスの表現力を広げる。',
  'テンポやキー、楽曲同士の相性を活かして繋ぐ。',
  '複数の音素材を創造的に組み合わせる。',
  '多彩なテクニックを組み合わせて即興演奏を磨く。',
  '選曲や構成を設計し、セット全体の流れを作る。',
  'フロアに応じたプロフェッショナルな演奏を磨く。',
  'レコードやジョグを使ったスクラッチ技術を磨く。',
  'ターンテーブルを使った専門パフォーマンスを習得する。',
  'ステム分離を活かした演奏を習得する。',
  'DJと他の機材を組み合わせて表現を広げる。',
  '演出を音楽と組み合わせてステージを作る。',
]
const tiers=['初級','中級','上級','番外編']
const lockIcon='<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3.5" y="7" width="9" height="7" rx="1.5"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/></svg>'

export function view(d, team, me, page, options = {}) {
  const coach = me === team.coach
  const { groups, current, courses, latest, requiredDone, extraDone } = curriculum(d, team)
  const visible = groups.flatMap((g) => g.skills)
  const ids = new Set(visible.map((s) => s.id))
  const name = (id) => esc(d.profiles.find((p) => p.id === id)?.name)
  const skill = (id) => {
    const item = d.skills.find((s) => s.id === id)
    return esc(item?.label_ja ?? item?.name)
  }
  const comparison = (s) =>
    `<span class="pink">${mark(latest(s.id, team.student))}</span> / <span class="blue">${mark(latest(s.id, team.coach))}</span>`
  const track = (a) =>
    row(
      `<strong>${esc(a.title)}</strong><time>${kinds[a.kind]} · ${name(a.owner_id)} · ${when(a.created_at)}</time>
  <p>${isImage(a)?'画像':clock(a.duration)}　${mb(a.bytes)}　${a.ext.toUpperCase()}　${esc(a.body)}</p>${esc(d.missions.find((m) => m.id === a.mission)?.title)}`,
      a.deleted_at
        ? '<details><summary>削除済み · 添削履歴</summary>' +
            (d.comments
              .filter((c) => c.audio_id === a.id)
              .map(
                (c) =>
                  `<p>${isImage(a)?'画像コメント':clock(c.at_ms / 1000)}　${name(c.author)} · ${when(c.created_at)}<br>${esc(c.body)}</p>`,
              )
              .join('') || 'コメントなし') +
            '</details>'
        : `<div>${a.ready ? btn('play', isImage(a)?'画像を見る':'▶ 試聴', a.id) + btn('download', '保存', a.id) : btn('finish', '送信確認', a.id)}
  ${a.owner_id === me ? btn('delete', '削除', a.id) : ''}</div>`,
    )
  const active = d.missions.filter((m) => !m.archived_at && m.status !== '合格')
  const todo = active.filter((m) => ['未着手', '練習中', '再提出'].includes(m.status))
  const usage = panel(
    'STORAGE',
    `<b>${(d.usage / 1e7).toFixed(2)}%</b><meter min="0" max="1000000000" value="${d.usage}"></meter>
    ${mb(d.usage)} 使用 · 残り ${mb(1e9 - d.usage)}${d.usage >= 8e8 ? '<p class="warn">80% 以上使用中。不要な音源・画像を削除してください。</p>' : ''}`,
  )
  const legend = '<span class="pink">● 自己評価</span>　<span class="blue">● 講師評価</span>'
  if (page === 'HOME') {
    const feedback = d.ratings
      .filter((r) => r.pair_id === team.id && r.author === team.coach)
      .sort(newestFirst)
      .slice(0, 3)
      .map((r) => ratingEntry(r, skill(r.skill), true))
      .join('')
    const complete = extraDone === 29 && requiredDone === 60
    const done = current.done
    const stageIndex = courses.indexOf(current)
    const percent = pct(requiredDone,60), extraPercent = pct(extraDone,29)
    const selectedTier = tiers.includes(options.tier) ? options.tier : current.level
    const stepMarks = (course) => Array.from({length:course.size},(_,i)=>`<i class="${i<course.done?'on':''}"></i>`).join('')
    const road = tiers.map(level => `<div class="stage-list course-map ${level==='番外編'?'extra-map':''}" data-tier-map="${level}" ${level===selectedTier?'':'hidden'}>${courses.filter(c=>c.level===level).map(c=>{
      const isDone=c.open&&c.done===c.size
      return `<button type="button" class="stage-node course ${isDone?'done ':''}${c.open?'':coach?'locked previewable':'locked'}" data-act="select-stage" data-id="${c.code}" ${c===current?'aria-current="step"':''} ${c.open||coach?'':'aria-disabled="true"'}>
      <div class="node-head"><time class="node-code">${c.code}</time><span class="node-status">${isDone?'✓ 習得済':c.open?(c===current?'● 進行中':'解放済'):coach?'ロック · 閲覧可':'ロック'}</span></div>
      <span class="node-title">${esc(c.title)}</span>
      <div class="node-meter">${stepMarks(c)}<span>${c.done} / ${c.size}</span></div>
      <meter class="sr-only" aria-label="${c.code}" value="${c.done}" max="${c.size}"></meter></button>`
    }).join('')}</div>`).join('')
    const ratingCell = (r,cls) => `<span class="${cls}">${esc(mark(r)==='未評価'?'—':mark(r))}</span>`
    const stageStats = courses.slice(0,12)
    return `<div class="home-layout">
      <section class="console stage-now" data-panel="CURRENT STAGE">
        <div class="lighting" aria-hidden="true"><div class="beam b1"></div><div class="beam b2"></div><div class="beam b3"></div></div>
        <img class="watermark" src="./symbol.svg" alt="">
        <div class="console-top"><div class="section-label"><i class="led"></i>${complete?'ALL COMPLETE':'CURRENT STAGE'}</div><div class="stage-id">${current.code} / ${current.level}</div></div>
        <div class="console-body">
          <div class="hero-copy"><h2 class="stage-title">${current.title.split(/\s+/).map(word=>`<span class="stage-title-word">${esc(word)}</span>`).join(' ')}</h2><p class="stage-description">${stageDescriptions[stageIndex]}</p>
            <div class="stage-steps" aria-hidden="true">${stepMarks(current)}</div><p class="stage-progress-text"><b>${done} / ${current.size}</b> 項目習得済み</p>
            <button type="button" class="primary" data-act="open-skills">スキルを確認 <span class="arr">↗</span></button>
          </div>
          <div class="deck-frame"><div class="jog dial" role="img" aria-label="必修習得率 ${percent}%">
            <div class="jog-light"></div><svg class="ring-svg" viewBox="0 0 100 100" aria-hidden="true">
              <defs><linearGradient id="ringgrad"><stop stop-color="#a09bff"/><stop offset="1" stop-color="#83eaff"/></linearGradient></defs>
              <circle class="ring-bg" cx="50" cy="50" r="46" pathLength="100"/>
              <circle class="ring-value dial-progress" cx="50" cy="50" r="46" pathLength="100" stroke-dasharray="${percent} 100" stroke-linecap="${percent?'round':'butt'}"/>
              </svg><div class="jog-readout"><img src="./symbol.svg" alt="" class="jog-symbol"><div class="dial-number"><span data-count="${percent}" data-suffix="">${percent}</span><span class="pct-sign">%</span></div><span class="jog-caption">REQUIRED MASTERY</span></div>
          </div></div>
          <div class="totals">
          <div class="metric"><div class="metric-label"><span class="metric-title">REQUIRED</span>必修</div><strong>${requiredDone} <small>/ 60</small></strong><meter aria-label="必修習得数" min="0" max="60" value="${requiredDone}"></meter><div class="metric-note">講師評価 ◎ の習得数</div></div>
          <div class="metric ${requiredDone<60?'muted':''}"><div class="metric-label"><span class="metric-title">EXTRA</span><span class="locked-word">${requiredDone<60?lockIcon+'ロック中':'解放済'}</span></div><strong>${extraDone} <small>/ 29</small></strong><meter aria-label="番外編習得数" min="0" max="29" value="${extraDone}"></meter><div class="metric-note">${requiredDone<60?'必修60項目の習得で解放':'習得率 '+extraPercent+'%'}</div></div>
          </div>
        </div>
        <div class="session-footer"><span>必修ステージ</span><div class="spectrum stage-leds" aria-hidden="true">${stageStats.map(c=>`<i class="${c.open&&c.done===c.size?'completed':c===current?'active':''}"></i>`).join('')}</div><span>${stageStats.filter(c=>c.open&&c.done===c.size).length} / 12 習得済</span></div>
      </section>
      <section class="roadmap"><div class="section-head"><h3 class="section-title">TRAINING MAP</h3><div class="tiers" aria-label="カリキュラム区分">${tiers.map(level=>`<button type="button" class="tier" data-act="tier" data-id="${level}" aria-pressed="${level===selectedTier}">${level}</button>`).join('')}</div></div>${road}</section>
      <div class="lower">
        <section class="module analysis-panel"><div class="subhead"><h3 class="section-title">SKILL ANALYSIS</h3><span class="legend"><span><i></i>自己</span><span><i class="blue"></i>講師</span></span></div><div class="analysis">${radar(current.skills,latest,team)}<div><div class="skill-row analysis-header"><span>現在のスキル</span><span>自己</span><span>講師</span></div>${current.skills.map((s,i)=>`<div class="skill-row"><span>${String(i+1).padStart(2,'0')}　${esc(s.label_ja??s.name)}<small>${esc(s.name)}</small></span>${ratingCell(latest(s.id,team.student),'pink')}${ratingCell(latest(s.id,team.coach),'blue')}</div>`).join('')}</div></div></section>
        <article class="module feedback feedback-panel" data-panel="COACH FEEDBACK"><div class="subhead"><h3 class="section-title">COACH FEEDBACK</h3><button type="button" class="text-action" data-act="open-skills">スキル履歴 ↗</button></div>${feedback||'<p class="empty-state">まだありません</p>'}
          ${active.length?`<div class="feed-mission"><div><strong>次の課題</strong><button type="button" class="text-action" data-act="missions">MISSION ↗</button></div><span>${esc(active[0].title)}</span></div>`:''}
        </article>
      </div>
      <div class="home-secondary">
        ${panel('MISSION　未提出 ' + todo.length,active.map(m=>row(esc(m.title)+'<br><time>'+when(m.due_at)+'</time>',btn('missions',m.status))).join(''),'module')}
        ${panel('RECENT FILES',d.audio.filter(a=>a.ready&&!a.deleted_at).slice(0,3).map(track).join(''),'module')}
        ${usage}
      </div>
    </div>`
  }
  if (page === 'SKILLS') {
    const admin = d.profiles.find((p) => p.id === me)?.role === 'admin'
    // The instructor sees the entire fixed catalog, but locked items remain read-only.
    // Do not change groups/ids: they are also used for rating and assignment eligibility.
    const listed = coach ? [...courses, ...groups.filter(g => g.code === '追加')] : groups
    const listedIds = new Set(listed.flatMap(g => g.skills.map(s => s.id)))
    const visited = new Set()
    function branch(s, group, readOnly) {
      if (visited.has(s.id)) return ''
      visited.add(s.id)
      const children = group
        .filter((c) => c.parent === s.id)
        .map((child) => branch(child, group, readOnly))
        .join('')
      return `<div class="branch">
        <strong>${esc(s.label_ja ?? s.name)}</strong>${s.label_ja && s.label_ja !== s.name ? `<small>${esc(s.name)}</small>` : ''}<p>${esc(s.description)}</p>
        <div class="skill-controls">
          <span>${comparison(s)}</span>
          ${readOnly ? '' : `<div>${btn('rate', coach ? '講師評価' : '自己評価', s.id)}
          ${admin && s.curriculum_no == null ? btn('skill', '編集', s.id) : ''}</div>`}
          <details class="skill-history" data-skill="${esc(s.id)}">
            <summary aria-label="${esc(s.name)}の評価履歴">評価履歴</summary>
            <div class="history-list"></div>
          </details>
        </div>
        ${children}</div>`
    }
    const historicalIds = new Set(d.ratings.filter((r) => r.pair_id === team.id).map((r) => r.skill))
    const lockedHistory = d.skills.filter((s) => !listedIds.has(s.id) && historicalIds.has(s.id))
    return panel(
      'SKILLS',
      legend +
        '<p>◎ 習得済み　○ 概ねできる　△ 練習が必要　× 未習得</p>' +
        (admin ? btn('skill', '＋ スキル追加') : '') +
        listed
          .map(
            ({ code, title, skills: group, level, open }) =>
              `<details class="stage-group${open ? '' : ' stage-preview'}" data-stage="${esc(code)}" ${(options.stage || current.code) === code || code === '追加' ? 'open' : ''}><summary>${level} · ${code}　${title}${open ? '' : '<span class="preview-status">'+lockIcon+'ロック中 · 閲覧のみ</span>'}</summary>` +
              (open ? '' : `<p class="preview-note">${level === '番外編' ? '必修60項目をすべて習得すると解放されます。' : '前の全ステージを習得すると解放されます。'} 解放までは評価・課題への追加はできません。</p>`) +
              [...group.filter((s) => !group.some((p) => p.id === s.parent)), ...group]
                .map((s) => branch(s, group, !open))
                .join('') +
              '</details>',
          )
          .join('') +
        (lockedHistory.length ? `<details class="stage-group"><summary>ロック中の評価履歴（閲覧のみ）</summary>${lockedHistory.map((s) => `<div class="branch"><strong>${esc(s.label_ja ?? s.name)}</strong><small>${esc(s.name)} · ロック中</small><details class="skill-history" data-skill="${esc(s.id)}"><summary aria-label="${esc(s.name)}の評価履歴">評価履歴</summary><div class="history-list"></div></details></div>`).join('')}</details>` : ''),
      'page-shell skills-page',
    )
  }
  if (page === 'MISSION')
    return (
      '<section class="page-shell mission-page"><h1>MISSION</h1>' +
      (coach ? btn('new', '＋ 課題を作成') : '') +
      (d.missions
        .map((m) => {
          const attempts = d.submissions.filter((s) => s.mission === m.id)
          const buttons = m.archived_at
            ? ''
            : coach
              ? btn('edit-mission', '編集', m.id) +
                btn('remove-mission', '削除', m.id) +
                btn('demo', 'お手本を添付', m.id) +
                (m.status === '提出済み' ? btn('advance', '評価開始', m.id) : '')
              : (m.status === '未着手' ? btn('advance', '練習開始', m.id) : '') +
                (todo.includes(m) ? btn('submit', m.status === '再提出' ? '再提出' : '提出', m.id) : '')
          return panel(
            esc(m.title),
            `<b>${m.archived_at ? 'アーカイブ · ' : ''}${m.status}</b>　LV ${m.difficulty}　期限 ${when(m.due_at)}
      <p>${esc(m.description)}</p>${d.mission_skills
        .filter((t) => t.mission === m.id && ids.has(t.skill))
        .map((t) => skill(t.skill))
        .join(' / ')}
      <div>${buttons}</div>
      ${d.audio
        .filter((a) => a.ready && a.mission === m.id && a.kind !== 'submission')
        .map(track)
        .join('')}
      ${attempts
        .map((s, i) => {
          const review = d.reviews.find((r) => r.submission === s.id)
          const a = d.audio.find((a) => a.id === s.audio_id)
          return (
            '<h4>提出 ' +
            (attempts.length - i) +
            ' · ' +
            when(s.created_at) +
            '</h4>' +
            (a ? track(a) : esc(s.body)) +
            (review
              ? row(
                  (review.passed ? '合格' : '再提出') +
                    '　' +
                    esc(review.body) +
                    '<br><time>' +
                    when(review.created_at) +
                    '</time>',
                )
              : coach && !i && !m.archived_at
                ? btn('review', '講師レビュー', s.id)
                : '')
          )
        })
        .join('')}`,
          )
        })
        .join('') || '<p class="empty-state">まだ課題がありません</p>') + '</section>'
    )
  return (
    '<section class="page-shell audio-page"><h1>AUDIO LAB</h1>' +
    btn('upload', '＋ 音源・画像をアップロード') +
    usage +
    panel(
      'MEDIA FILES',
      d.audio
        .filter((a) => a.ready || (!a.deleted_at && a.owner_id === me))
        .map(track)
        .join(''),
    ) + '</section>'
  )
}
