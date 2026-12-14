import { test } from 'node:test'
import assert from 'node:assert/strict'
import { unlockedSkills } from '../src/levels.js'
test('coach-only latest rating unlocks and relocks without losing history', () => {
  const team = { id: 'pair', coach: 'coach' }
  const d = {
    skills: [
      { id: 'a', level: 1 },
      { id: 'b', level: 1 },
      { id: 'c', level: 2 },
      { id: 'd', level: 3 },
    ],
    ratings: [],
  }
  const ids = () => unlockedSkills(d, team).map((s) => s.id)
  const rate = (skill, score, author = 'coach') =>
    d.ratings.push({
      skill,
      score,
      author,
      pair_id: 'pair',
      created_at: String(d.ratings.length).padStart(3, '0'),
      id: String(d.ratings.length),
    })
  assert.deepEqual(ids(), ['a', 'b'])
  rate('a', 3)
  rate('b', 3, 'student')
  assert.deepEqual(ids(), ['a', 'b'])
  rate('b', 3)
  assert.deepEqual(ids(), ['a', 'b', 'c'])
  rate('c', 3)
  assert.deepEqual(ids(), ['a', 'b', 'c', 'd'])
  rate('a', 2)
  assert.deepEqual(ids(), ['a', 'b'])
  rate('a', 3)
  assert.deepEqual(ids(), ['a', 'b', 'c', 'd'])
  rate('c', null)
  assert.deepEqual(ids(), ['a', 'b', 'c'])
  assert.equal(d.ratings.length, 7)
})

test('a different pair, an older rating or an empty stage cannot unlock the next level', () => {
  const team = { id: 'current', coach: 'teacher' }
  const d = { skills: [1, 2, 3].map((level) => ({ id: level, level })), ratings: [] }
  const score = (skill, value, created_at, pair_id = team.id) => ({
    skill,
    score: value,
    created_at,
    pair_id,
    author: team.coach,
  })
  d.ratings = [score(1, 2, '02'), score(1, 3, '01'), score(1, 3, '03', 'other'), score(2, 3, '01')]
  const levels = () => unlockedSkills(d, team).map((s) => s.level)
  assert.deepEqual(levels(), [1])
  d.ratings.push(score(1, 3, '04'))
  assert.deepEqual(levels(), [1, 2, 3])
  d.ratings.push(score(2, 0, '05'))
  assert.deepEqual(levels(), [1, 2])
  d.skills.splice(1, 1)
  assert.deepEqual(levels(), [1])
})
