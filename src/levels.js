export const levelNames = ['初級', '中級', '上級']
export const levelOf = (s) => s.level ?? 1
const stages = [
  'MUSIC FUNDAMENTALS',
  'DECK CONTROL',
  'MIXER CONTROL',
  'BASIC MIXING',
  'TRANSITION TECHNIQUES',
  'PERFORMANCE CONTROL',
  'EFFECT TECHNIQUES',
  'MUSICAL MIXING',
  'CREATIVE MIXING',
  'ADVANCED PERFORMANCE',
  'SET DESIGN',
  'PROFESSIONAL PERFORMANCE',
]
const extras = ['SCRATCH', 'TURNTABLISM', 'STEMS PERFORMANCE', 'HYBRID DJ', 'SHOW PERFORMANCE']
const number = (n) => String(n).padStart(2, '0')
const catalog = [
  ...stages.map((title, i) => ({
    title,
    code: 'STAGE ' + number(i + 1),
    level: levelNames[Math.floor(i / 4)],
    size: 5,
  })),
  ...extras.map((title, i) => ({
    title,
    code: 'EX.' + number(i + 1),
    level: '番外編',
    size: [8, 6, 5, 5, 5][i],
  })),
]

export function curriculum(d, team) {
  // PostgreSQL と同じ優先順位。API の配列順や別ペアの評価には依存しない。
  const scores = new Map()
  for (const r of d.ratings) {
    if (r.pair_id !== team.id) continue
    const key = r.author + ':' + r.skill
    const old = scores.get(key)
    if (!old || r.created_at > old.created_at || (r.created_at === old.created_at && r.id < old.id))
      scores.set(key, r)
  }
  const latest = (skill, author) => scores.get(author + ':' + skill)
  const fixed = new Map(d.skills.map((s) => [s.curriculum_no, s]))
  let next = 1,
    unlocked = true
  const courses = catalog.map((entry, i) => {
    const skills = Array.from({ length: entry.size }, () => fixed.get(next++)).filter(Boolean)
    const done = skills.filter((s) => latest(s.id, team.coach)?.score === 3).length
    const open = unlocked
    if (i < 12 && done !== entry.size) unlocked = false
    return { ...entry, skills, open, done }
  })
  const required = courses.slice(0, 12)
  const extra = courses.slice(12)
  const current =
    required.find((c) => c.done < c.size) || extra.find((c) => c.done < c.size) || extra.at(-1)
  const custom = levelNames.map((level, i) => ({
    code: '追加',
    level,
    title: '独自スキル',
    open: required[i * 4].open,
    skills: d.skills.filter((s) => s.curriculum_no == null && levelOf(s) === i + 1),
  }))
  const groups = [...courses, ...custom].filter((c) => c.open && c.skills.length)
  const sum = (list) => list.reduce((n, c) => n + c.done, 0)
  return { courses, groups, current, latest, requiredDone: sum(required), extraDone: sum(extra) }
}
