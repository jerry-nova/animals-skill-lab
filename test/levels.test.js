import { test } from 'node:test'
import assert from 'node:assert/strict'
import { curriculum } from '../src/levels.js'
const team = { id: 'pair', coach: 'coach' }
function fixture() {
  const d = {
    skills: Array.from({ length: 89 }, (_, i) => ({ id: i + 1, curriculum_no: i + 1 })),
    ratings: [],
  }
  function rate(skill, score = 3, author = 'coach', pair_id = 'pair') {
    const id = String(d.ratings.length).padStart(4, '0')
    d.ratings.push({ skill, score, author, pair_id, id, created_at: id })
  }
  return { d, rate, read: () => curriculum(d, team) }
}
test('all 12 stages require five latest coach marks each, then all extras open together', () => {
  const { d, rate, read } = fixture()
  for (let n = 1; n <= 60; n++) {
    rate(n, 3, 'student')
    rate(n, 3, 'coach', 'other')
    const { current, groups, requiredDone } = read()
    assert.equal(requiredDone, n - 1)
    assert.equal(groups.length, Math.ceil(n / 5))
    assert.equal(current.skills.length, 5)
    assert.equal(current.code, 'STAGE ' + String(Math.ceil(n / 5)).padStart(2, '0'))
    rate(n)
  }
  assert.equal(read().groups.length, 17)
  assert.deepEqual(
    read()
      .groups.slice(12)
      .map((c) => c.size),
    [8, 6, 5, 5, 5],
  )
  for (let i = 61; i <= 89; i++) rate(i)
  assert.equal(read().requiredDone, 60)
  assert.equal(read().extraDone, 29)
  rate(61, 0)
  assert.equal(read().groups.length, 17)
  for (const score of [2, 1, 0, null]) {
    rate(20, score)
    assert.equal(read().groups.length, 4)
    assert.equal(read().requiredDone, 59)
    rate(20)
    assert.equal(read().groups.length, 17)
    assert.equal(read().extraDone, 28)
  }
  d.ratings.reverse()
  assert.equal(read().groups.length, 17)
})
test('custom skills never gate progress or count toward mastery, missing fixed items fail closed', () => {
  const { d, rate, read } = fixture()
  d.skills.push({ id: 100, level: 1 }, { id: 101, level: 2 }, { id: 102, level: 3 })
  rate(100)
  assert.equal(read().requiredDone, 0)
  for (let i = 1; i <= 40; i++) rate(i)
  const visible = () => read().groups.flatMap((g) => g.skills.map((s) => s.id))
  assert.ok(visible().includes(102))
  rate(40, 1)
  assert.ok(!visible().includes(102))
  assert.ok(visible().includes(101))
  d.skills.splice(1, 1)
  assert.ok(!visible().includes(6))
})

test('coach can preview all fixed stages without changing unlocks or rating controls', async () => {
  const { view } = await import('../src/views.js')
  const { d, rate, read } = fixture()
  const pair = { ...team, student: 'student' }
  Object.assign(d, { profiles: [{ id: 'coach', role: 'admin' }, { id: 'student', role: 'student' }], missions: [], audio: [], comments: [], usage: 0 })
  d.skills.forEach(s => Object.assign(s, { name: `Skill ${s.id}`, description: `Description ${s.id} END` }))
  const coachSkills = () => view(d, pair, 'coach', 'SKILLS', { stage: 'EX.05' })
  const studentSkills = () => view(d, pair, 'student', 'SKILLS', { stage: 'EX.05' })
  const count = (html, fragment) => html.split(fragment).length - 1
  assert.equal(count(coachSkills(), 'class="stage-group stage-preview"'), 16)
  assert.equal(count(coachSkills(), 'class="skill-history"'), 89)
  assert.equal(count(coachSkills(), 'data-act="rate"'), 5)
  assert.match(coachSkills(), /data-stage="EX\.05" open/)
  assert.match(coachSkills(), /Description 89 END/)
  assert.equal(count(studentSkills(), 'class="stage-group stage-preview"'), 0)
  assert.equal(count(studentSkills(), 'class="skill-history"'), 5)
  assert.doesNotMatch(studentSkills(), /Description 89 END/)
  assert.equal(count(view(d, pair, 'coach', 'HOME'), 'locked previewable'), 16)
  assert.equal(count(view(d, pair, 'student', 'HOME'), 'aria-disabled="true"'), 16)
  assert.equal(read().groups.length, 1)
  for (let n = 1; n <= 60; n++) rate(n)
  assert.equal(count(coachSkills(), 'data-act="rate"'), 89)
  assert.equal(count(studentSkills(), 'data-act="rate"'), 89)
  rate(89)
  rate(1, 1)
  assert.equal(count(coachSkills(), 'class="skill-history"'), 89)
  assert.equal(count(coachSkills(), 'data-act="rate"'), 5)
  assert.equal(count(studentSkills(), 'data-act="rate"'), 5)
  assert.match(studentSkills(), /ロック中の評価履歴（閲覧のみ）/)
  assert.doesNotMatch(studentSkills(), /Description 89 END/)
})
