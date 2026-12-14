export const levelNames = ['初級', '中級', '上級']
export const levelOf = s => s.level ?? 1
export function unlockedSkills(d, team) {
  const latest = new Map()
  for (const r of d.ratings) {
    if (r.author !== team.coach || (r.pair_id && r.pair_id !== team.id)) continue
    const old = latest.get(r.skill)
    if (!old || r.created_at > old.created_at || (r.created_at === old.created_at && r.id < old.id)) latest.set(r.skill, r)
  }
  const visible = []
  for (let level = 1; level <= 3; level++) {
    const group = d.skills.filter(s => levelOf(s) === level)
    visible.push(...group)
    if (!group.length || !group.every(s => latest.get(s.id)?.score === 3)) break
  }
  return visible
}
