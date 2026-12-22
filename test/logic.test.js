import { test } from 'node:test'
import assert from 'node:assert/strict'
import { suggestion, weekStatus, isTimedName, isBodyweightEq } from '../js/logic.js'

const dumbbell = { n: 'Dumbbell bench press', bp: 'chest', eq: 'dumbbell' }
const legPress = { n: '45° leg press', bp: 'upper legs', eq: 'sled machine' }
const pullup = { n: 'Assisted pull-up', bp: 'back', eq: 'assisted' }
const plank = { n: 'Front plank', bp: 'waist', eq: 'body weight' }
const entry = (sets = 3, max = 12) => ({ sets: [...Array(sets)].map(() => ({})), min: 10, max })
const last = (...sets) => ({ sets: sets.map(([w, r]) => ({ w, r })) })

/* ---------------- progression ---------------- */

test('no history: nothing to suggest', () => {
  assert.deepEqual(suggestion(entry(), null, dumbbell), { sets: [], hit: false, w: null })
})

test('hit the top of the range on every set: add 2.5 kg', () => {
  const s = suggestion(entry(), last([20, 12], [20, 12], [20, 12]), dumbbell)
  assert.equal(s.hit, true)
  assert.equal(s.w, 22.5)
})

test('one set short of the top: keep the weight', () => {
  const s = suggestion(entry(), last([20, 12], [20, 12], [20, 11]), dumbbell)
  assert.equal(s.hit, false)
  assert.equal(s.w, 20)
})

test('fewer sets than planned is not a hit', () => {
  const s = suggestion(entry(3), last([20, 12], [20, 12]), dumbbell)
  assert.equal(s.hit, false)
  assert.equal(s.w, 20)
})

test('big leg machine lifts jump 5 kg', () => {
  assert.equal(suggestion(entry(), last([100, 12], [100, 12], [100, 12]), legPress).w, 105)
})

test('uses the heaviest weight of the last session as the base', () => {
  assert.equal(suggestion(entry(), last([20, 12], [25, 12], [25, 12]), dumbbell).w, 27.5)
})

test('lb users get 5 lb (10 lb for big lifts) increments, stored in kg', () => {
  const small = suggestion(entry(), last([20, 12], [20, 12], [20, 12]), dumbbell, 'lb').w
  assert.ok(Math.abs(small - (20 + 5 / 2.2046226)) < 1e-9)
  const big = suggestion(entry(), last([100, 12], [100, 12], [100, 12]), legPress, 'lb').w
  assert.ok(Math.abs(big - (100 + 10 / 2.2046226)) < 1e-9)
})

test('assisted / bodyweight exercises never get extra weight', () => {
  const s = suggestion(entry(), last([0, 12], [0, 12], [0, 12]), pullup)
  assert.equal(s.hit, true)
  assert.equal(s.w, null)
  const s2 = suggestion(entry(), last([10, 12], [10, 12], [10, 12]), pullup)
  assert.equal(s2.w, 10)
})

test('timed exercises suggest 5 more seconds once the target is hit', () => {
  const e = entry(2, 30)
  const hit = suggestion(e, last([0, 30], [0, 30]), plank)
  assert.equal(hit.r, 35)
  assert.equal(suggestion(e, last([0, 30], [0, 25]), plank).r, null)
})

test('exercise classification', () => {
  assert.ok(isTimedName('Front plank'))
  assert.ok(isTimedName('Incline treadmill walk'))
  assert.ok(!isTimedName('Dumbbell bench press'))
  assert.ok(isBodyweightEq('body weight') && isBodyweightEq('assisted'))
  assert.ok(!isBodyweightEq('dumbbell'))
})

/* ---------------- week status ---------------- */

// Mon–Fri plan like the Beginner plan (dow: 1 = Monday … 5 = Friday)
const plan = { id: 'beginner', days: [1, 2, 3, 4, 5].map(dow => ({ dow })) }
// 2026-10-12 is a Monday
const day = d => new Date(2026, 9, 12 + d, 12) // 0 = Mon … 6 = Sun
const done = (d, dayIdx, planId = 'beginner') => ({ date: `2026-10-${String(12 + d)}`, planId, dayIdx })

test('start of week: today is the first workout, nothing missed', () => {
  const st = weekStatus(plan, [], '2026-10-01', day(0))
  assert.equal(st.todayIdx, 0)
  assert.deepEqual(st.missed, [])
  assert.equal(st.nextIdx, 1)
})

test('midweek: finished days are done, skipped days are missed', () => {
  const st = weekStatus(plan, [done(0, 0), done(2, 2)], '2026-10-01', day(3)) // Thursday
  assert.deepEqual([...st.doneIdx].sort(), [0, 2])
  assert.deepEqual(st.missed, [1]) // Tuesday skipped
  assert.equal(st.todayIdx, 3)
  assert.equal(st.nextIdx, 4)
})

test('weekend is a rest day; next workout is Friday-after-weekend → Monday', () => {
  const sat = weekStatus(plan, [], '2026-10-01', day(5))
  assert.equal(sat.todayIdx, -1)
  assert.equal(sat.nextIdx, 0) // wraps to Monday
  assert.deepEqual(sat.missed, [0, 1, 2, 3, 4])
})

test('a plan chosen midweek only counts days since then as missed', () => {
  const st = weekStatus(plan, [], '2026-10-14', day(4)) // picked Wednesday, now Friday
  assert.deepEqual(st.missed, [2, 3]) // Wed, Thu — not Mon/Tue
})

test('a plan chosen today owes nothing', () => {
  assert.deepEqual(weekStatus(plan, [], '2026-10-16', day(4)).missed, [])
})

test('Sunday still belongs to the week that started on Monday', () => {
  const st = weekStatus(plan, [done(0, 0)], '2026-10-01', day(6))
  assert.equal(st.todayIdx, -1)
  assert.deepEqual([...st.doneIdx], [0])
  assert.deepEqual(st.missed, [1, 2, 3, 4])
})

test('last week and other plans do not count as done', () => {
  const old = { date: '2026-10-09', planId: 'beginner', dayIdx: 0 } // previous Friday
  const other = { date: '2026-10-12', planId: 'fb3', dayIdx: 0 }
  const st = weekStatus(plan, [old, other], '2026-10-01', day(1))
  assert.equal(st.doneIdx.size, 0)
  assert.deepEqual(st.missed, [0])
})

/* ---------------- food log ---------------- */

import { dayTotals, summarize, MIN_KCAL } from '../js/logic.js'
import { sanitizeBackup } from '../js/store.js'

const item = (date, kcal, p) => ({ id: `${date}-${kcal}-${p}`, date, meal: 'Lunch', name: 'x', serving: '1', qty: 1, kcal, p })

test('dayTotals sums only the requested date', () => {
  const food = [item('2026-10-14', 500, 20), item('2026-10-14', 300, 10.5), item('2026-10-13', 999, 99)]
  assert.deepEqual(dayTotals(food, '2026-10-14'), { kcal: 800, p: 30.5, n: 2 })
  assert.deepEqual(dayTotals(food, '2026-10-01'), { kcal: 0, p: 0, n: 0 })
})

test('summarize averages only fully logged days and counts days at target', () => {
  const end = new Date(2026, 9, 14, 12)
  const food = [
    item('2026-10-14', 2000, 120), // complete, hits 115
    item('2026-10-13', 2400, 80), // complete, below
    item('2026-10-12', 400, 15), // half-logged: counted as logged, not in averages
    item('2026-09-01', 2000, 100) // outside the 30-day window
  ]
  const s = summarize(food, end, 30, 115)
  assert.equal(s.logged, 3)
  assert.equal(s.complete, 2)
  assert.equal(s.avgP, 100)
  assert.equal(s.avgKcal, 2200)
  assert.equal(s.hitDays, 1)
  assert.deepEqual(s.days.map(d => d.date), ['2026-10-13', '2026-10-14'])
  assert.ok(MIN_KCAL > 400)
})

test('summarize with nothing logged', () => {
  const s = summarize([], new Date(2026, 9, 14), 30, 115)
  assert.deepEqual([s.logged, s.complete, s.avgP, s.avgKcal, s.hitDays], [0, 0, 0, 0, 0])
})

test('backup keeps valid food entries and targets, drops bad ones', () => {
  const good = item('2026-10-14', 500, 20)
  const out = sanitizeBackup({ workouts: [], food: [good, { date: 'bad' }, null], settings: { proteinTarget: 130, kcalTarget: 'x' } })
  assert.deepEqual(out.food, [good])
  assert.equal(out.settings.proteinTarget, 130)
  assert.equal(out.settings.kcalTarget, 2300)
})

/* ---------------- weight labels ---------------- */

import { weightMode } from '../js/logic.js'

test('dumbbell moves are "each"; goblet squat, pullover and one-arm moves are a single weight', () => {
  assert.equal(weightMode({ n: 'Dumbbell bench press', eq: 'dumbbell' }), 'each')
  assert.equal(weightMode({ n: 'Dumbbell goblet squat', eq: 'dumbbell' }), 'total')
  assert.equal(weightMode({ n: 'Kettlebell swing', eq: 'kettlebell' }), 'total')
  assert.equal(weightMode({ n: 'Dumbbell one arm row', eq: 'dumbbell' }), 'total')
})

test('loaded bodyweight moves like walking lunge count each hand; machines are total', () => {
  assert.equal(weightMode({ n: 'Walking lunge', eq: 'body weight' }), 'each')
  assert.equal(weightMode({ n: 'Dead bug', eq: 'body weight' }), 'total')
  assert.equal(weightMode({ n: '45° leg press', eq: 'sled machine' }), 'total')
  assert.equal(weightMode({ n: 'Cable lat pulldown', eq: 'cable' }), 'total')
  assert.equal(weightMode(undefined), 'total')
})

test('your own setting always wins; junk values are ignored', () => {
  assert.equal(weightMode({ n: '45° leg press', eq: 'sled machine' }, 'side'), 'side')
  assert.equal(weightMode({ n: 'Dumbbell bench press', eq: 'dumbbell' }, 'total'), 'total')
  assert.equal(weightMode({ n: 'Dumbbell bench press', eq: 'dumbbell' }, 'nonsense'), 'each')
})

test('backup keeps valid weight settings only', () => {
  const out = sanitizeBackup({ workouts: [], weightModes: { 1: 'side', 2: 'bad' } })
  assert.deepEqual(out.weightModes, { 1: 'side' })
})

/* ---------------- rep goal ---------------- */

import { repGoal } from '../js/logic.js'

test('rep goal is one more than the weakest set', () => {
  assert.deepEqual(repGoal(entry(), last([32, 10], [32, 10], [32, 10]), dumbbell), { low: 10, aim: 11 })
  assert.deepEqual(repGoal(entry(), last([36, 15], [36, 10]), dumbbell), { low: 10, aim: 11 })
})

test('no rep goal without history, at the top of the range, or for timed work', () => {
  assert.equal(repGoal(entry(), null, dumbbell), null)
  assert.equal(repGoal(entry(), last([32, 12], [32, 12], [32, 12]), dumbbell), null)
  assert.equal(repGoal(entry(2, 45), last([0, 40], [0, 40]), plank), null)
})

/* ---------------- treadmill incline ---------------- */

import { inclineGoal } from '../js/logic.js'

const treadmill = { n: 'Incline treadmill walk', bp: 'cardio', eq: 'leverage machine' }
const rounds = (...sets) => ({ sets: sets.map(([r, inc]) => ({ w: 0, r, ...(inc == null ? {} : { inc }) })) })

test('incline goes up one step once every round is finished, up to 15', () => {
  const e = entry(3, 600)
  assert.deepEqual(inclineGoal(e, rounds([600, 5], [600, 5], [600, 6])), { at: 5, aim: 6 })
  assert.deepEqual(inclineGoal(e, rounds([600, 0], [600, 0], [600, 0])), { at: 0, aim: 1 })
  assert.equal(inclineGoal(e, rounds([600, 15], [600, 15], [600, 15])), null)
  assert.equal(inclineGoal(e, rounds([600, 5], [600, 5], [400, 5])), null)
  assert.equal(inclineGoal(e, rounds([600, 5], [600, 5])), null)
  assert.equal(inclineGoal(e, rounds([600], [600], [600])), null)
  assert.equal(inclineGoal(e, null), null)
})

test('long timed work never asks for more than the target time', () => {
  assert.equal(suggestion(entry(3, 600), rounds([600], [600], [600]), treadmill).r, 600)
})

test('backup accepts sets with or without a valid incline', () => {
  const w = inc => ({ workouts: [{ id: 'a', date: '2026-12-23', startedAt: 1, endedAt: 2, entries: [{ ex: '3666', sets: [{ w: 0, r: 600, ...inc }] }] }] })
  assert.equal(sanitizeBackup(w({ inc: 5 })).workouts[0].entries[0].sets[0].inc, 5)
  assert.ok(sanitizeBackup(w({})))
  assert.throws(() => sanitizeBackup(w({ inc: 'x' })))
})
