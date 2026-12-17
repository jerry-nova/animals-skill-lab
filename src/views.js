import { curriculum } from './levels.js'
import { clock } from './audio.js'
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';')
export const when = (v) =>
  v ? new Date(v).toLocaleString('ja-JP', { dateStyle: 'short', timeStyle: 'short' }) : '期限なし'
export const marks = ['×', '△', '○', '◎']
export const kinds = { practice: '練習', free: '自由練習', demo: 'お手本', submission: '課題提出' }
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

// 履歴を開いたスキルだけ描画する。
export function bindHistories(screen, ratings, team) {
  const bySkill = new Map()
  for (const rating of ratings) {
    if (rating.pair_id !== team.id) continue
    if (!bySkill.has(rating.skill)) bySkill.set(rating.skill, [])
    bySkill.get(rating.skill).push(rating)
  }
  for (const details of screen.querySelectorAll('.skill-history')) {
    const entries = (bySkill.get(details.dataset.skill) ?? []).sort(newestFirst)
    details.querySelector('summary').append('（' + entries.length + '件）')
    const records = details.querySelector('.history-list')
    let offset = 0
    function more() {
      const batch = entries.slice(offset, offset + 5)
      const html = batch
        .map((r) => {
          const coach = r.author === team.coach
          return ratingEntry(r, coach ? '講師評価' : '自己評価', coach)
        })
        .join('')
      offset += batch.length
      records.querySelector('button')?.remove()
      records.insertAdjacentHTML('beforeend', html || '<p>まだ評価がありません</p>')
      if (offset < entries.length) {
        const button = document.createElement('button')
        button.type = 'button'
        button.textContent = '以前の評価を表示（残り' + (entries.length - offset) + '件）'
        button.onclick = more
        records.append(button)
      }
    }
    details.ontoggle = () => {
      if (details.open && !records.childElementCount) more()
    }
  }
}

function radar(skills, latest, team) {
  const n = skills.length
  function pt(i, r) {
    const a = (2 * Math.PI * i) / n
    return [160 + Math.sin(a) * r, 160 - Math.cos(a) * r]
  }
  const polygon = (r, color, fill = 'none') =>
    `<polygon points="${skills.map((_, i) => pt(i, r(i))).join(' ')}" fill="${fill}" fill-opacity=".12" stroke="${color}" stroke-width="2"/>`
  return `<svg class="radar" viewBox="-55 -15 430 350" aria-label="スキル番号ごとの自己評価と講師評価" role="img">
  ${[40, 80, 120].map((r) => polygon(() => r, '#3d3e43')).join('')}
  ${skills
    .map((s, i) => {
      const [x, y] = pt(i, 120),
        [tx, ty] = pt(i, 140)
      return `<path d="M160 160 L${x} ${y}" stroke="#303035"/><text x="${tx}" y="${ty + 4}" fill="#e0e0e5" text-anchor="middle" font-size="11">${esc(s.label_ja ?? s.name)}</text>`
    })
    .join('')}
  ${[team.student, team.coach]
    .map((id, j) => {
      const color = j ? '#61aaff' : '#ff72bb'
      return `<g class="radar-series">${polygon((i) => (latest(skills[i].id, id)?.score || 0) * 40, color, color)}${skills.map((skill,i) => { const [x,y] = pt(i,(latest(skill.id,id)?.score || 0)*40); return `<circle cx="${x}" cy="${y}" r="2.5" fill="${color}"/>` }).join('')}</g>`
    })
    .join('')}</svg>`
}

export function view(d, team, me, page) {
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
  <p>${clock(a.duration)}　${mb(a.bytes)}　${a.ext.toUpperCase()}　${esc(a.body)}</p>${esc(d.missions.find((m) => m.id === a.mission)?.title)}`,
      a.deleted_at
        ? '<details><summary>削除済み · 添削履歴</summary>' +
            (d.comments
              .filter((c) => c.audio_id === a.id)
              .map(
                (c) =>
                  `<p>${clock(c.at_ms / 1000)}　${name(c.author)} · ${when(c.created_at)}<br>${esc(c.body)}</p>`,
              )
              .join('') || 'コメントなし') +
            '</details>'
        : `<div>${a.ready ? btn('play', '▶ 試聴', a.id) + btn('download', '保存', a.id) : btn('finish', '送信確認', a.id)}
  ${a.owner_id === me ? btn('delete', '削除', a.id) : ''}</div>`,
    )
  const active = d.missions.filter((m) => !m.archived_at && m.status !== '合格')
  const todo = active.filter((m) => ['未着手', '練習中', '再提出'].includes(m.status))
  const usage = panel(
    'STORAGE',
    `<b>${(d.usage / 1e7).toFixed(2)}%</b><meter min="0" max="1000000000" value="${d.usage}"></meter>
    ${mb(d.usage)} 使用 · 残り ${mb(1e9 - d.usage)}${d.usage >= 8e8 ? '<p class="warn">80% 以上使用中。不要な音源を削除してください。</p>' : ''}`,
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
    const done = current.skills.filter(s => latest(s.id, team.coach)?.score === 3).length
    const dial = (label, n, total) => {
      const percent = pct(n, total)
      return `<div class="progress-stat"><span class="stat-label">${label}</span><div class="dial" role="img" aria-label="${label}習得率 ${percent}%"><svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="42" fill="none" stroke="#333338" stroke-width="5"/><circle class="dial-progress" cx="50" cy="50" r="42" fill="none" stroke="#f0f0f4" stroke-width="5" stroke-linecap="${percent ? 'round' : 'butt'}" pathLength="100" stroke-dasharray="${percent} 100" transform="rotate(-90 50 50)"/><text x="50" y="50" dominant-baseline="central" text-anchor="middle" class="dial-number" data-count="${percent}">${percent}%</text></svg></div><time>${n} / ${total}</time><meter class="sr-only" aria-label="${label}習得数" value="${n}" max="${total}"></meter></div>`
    }
    const road = ['初級','中級','上級','番外編'].map(level => `<section class="course-tier"><h4>${level}</h4><div class="course-map">${courses.filter(c => c.level === level).map(c => `<div class="course ${c.open ? '' : 'locked'}" ${c === current ? 'aria-current="step"' : ''}><div class="course-top"><time>${c.code}</time><span class="course-state">${c.done === c.size && c.open ? '✓' : c.open ? (c === current ? '進行中' : '解放済') : 'ロック'}</span></div><div class="course-title">${c.title}</div><div class="course-bottom"><meter aria-label="${c.code}" value="${c.done}" max="${c.size}"></meter><span>${c.done} / ${c.size}</span></div></div>`).join('')}</div></section>`).join('')
    return `<div class="home-grid">
      ${panel(complete ? 'ALL COMPLETE' : 'CURRENT STAGE', `<div class="stage-hero"><div class="stage-now"><span class="stage-kicker">${current.level} <span>·</span> ${current.code}</span><h2>${current.title}</h2><div class="stage-actions"><div class="stage-mastery"><span class="stage-counter">${done}<small> / ${current.size}</small></span><span>習得済み</span></div>${btn('open-skills', 'スキルを確認 →')}</div><meter aria-label="現在のステージ習得数" value="${done}" max="${current.size}"></meter></div><div class="totals">${dial('必修',requiredDone,60)}${dial('番外編',extraDone,29)}</div></div>`, 'hero-panel')}
      <div class="content-stack main-stack">
      ${panel('CURRENT SKILLS', `<div class="stage-analysis"><div class="chart-block"><div class="legend">${legend}</div>${radar(current.skills, latest, team)}</div><div class="skill-overview"><div class="overview-head"><span>スキル</span><span>自己 / 講師</span></div>${current.skills.map(s => row(esc(s.label_ja ?? s.name), comparison(s))).join('')}</div></div>`, 'analysis-panel')}
      ${panel('STAGE PROGRESS', road, 'roadmap-panel')}
      </div><div class="content-stack side-stack">
      ${panel('COACH FEEDBACK', feedback, 'feedback-panel')}
      ${panel('MISSION　未提出 ' + todo.length, active.map(m => row(esc(m.title) + '<br><time>' + when(m.due_at) + '</time>', btn('missions', m.status))).join(''), 'mission-panel')}
      ${panel('INBOX', d.notifications.map(n => row(esc(n.body) + '<br><time>' + when(n.created_at) + '</time>', n.read_at ? '<span>既読</span>' : btn('read', '既読にする', n.id))).join(''), 'inbox-panel')}
      ${panel('RECENT AUDIO', d.audio.filter(a => a.ready && !a.deleted_at).slice(0, 3).map(track).join(''), 'audio-panel')}
      ${usage}</div>
      </div>`
  }
  if (page === 'SKILLS') {
    const admin = d.profiles.find((p) => p.id === me)?.role === 'admin'
    const visited = new Set()
    function branch(s, group) {
      if (visited.has(s.id)) return ''
      visited.add(s.id)
      const children = group
        .filter((c) => c.parent === s.id)
        .map((child) => branch(child, group))
        .join('')
      return `<div class="branch">
        <strong>${esc(s.label_ja ?? s.name)}</strong>${s.label_ja && s.label_ja !== s.name ? `<small>${esc(s.name)}</small>` : ''}<p>${esc(s.description)}</p>
        <div class="skill-controls">
          <span>${comparison(s)}</span>
          <div>${btn('rate', coach ? '講師評価' : '自己評価', s.id)}
          ${admin && s.curriculum_no == null ? btn('skill', '編集', s.id) : ''}</div>
          <details class="skill-history" data-skill="${esc(s.id)}">
            <summary aria-label="${esc(s.name)}の評価履歴">評価履歴</summary>
            <div class="history-list"></div>
          </details>
        </div>
        ${children}</div>`
    }
    const historicalIds = new Set(d.ratings.filter((r) => r.pair_id === team.id).map((r) => r.skill))
    const lockedHistory = d.skills.filter((s) => !ids.has(s.id) && historicalIds.has(s.id))
    return panel(
      'SKILL TREE',
      legend +
        '<p>◎ 習得済み　○ 概ねできる　△ 練習が必要　× 未習得</p>' +
        (admin ? btn('skill', '＋ スキル追加') : '') +
        groups
          .map(
            ({ code, title, skills: group, level }) =>
              `<details class="stage-group" ${current.code === code || code === '追加' ? 'open' : ''}><summary>${level} · ${code}　${title}</summary>` +
              [...group.filter((s) => !group.some((p) => p.id === s.parent)), ...group]
                .map((s) => branch(s, group))
                .join('') +
              '</details>',
          )
          .join('') +
        (lockedHistory.length ? `<details class="stage-group"><summary>ロック中の評価履歴（閲覧のみ）</summary>${lockedHistory.map((s) => `<div class="branch"><strong>${esc(s.label_ja ?? s.name)}</strong><small>${esc(s.name)} · ロック中</small><details class="skill-history" data-skill="${esc(s.id)}"><summary aria-label="${esc(s.name)}の評価履歴">評価履歴</summary><div class="history-list"></div></details></div>`).join('')}</details>` : ''),
    )
  }
  if (page === 'MISSION')
    return (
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
        .join('') || panel('MISSION', ''))
    )
  return (
    btn('upload', '＋ 音源をアップロード') +
    usage +
    panel(
      'AUDIO LAB',
      d.audio
        .filter((a) => a.ready || (!a.deleted_at && a.owner_id === me))
        .map(track)
        .join(''),
    )
  )
}
