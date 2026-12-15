import { db } from '../data/db'
import { instant } from '../domain/time'
import type { CardioEntry, Exercise, SetRecord, WorkoutExercise, WorkoutSession } from '../domain/types'
import {
  dateKeyOf,
  estimateOneRepMax,
  startOfWeek,
  addDays,
  toKg,
  weekdayMon0,
  type DateKey,
} from '../analytics/analytics'

// "Wrapped": a year in review, shown as a story during the last three weeks of the year.
// Everything is derived from the raw data of one calendar year (by the local day the workout started).

/** Wrapped can be opened from this day of December until the end of the year. */
export const WRAPPED_FROM_DAY = 11

export function wrappedYearFor(now: Date = new Date()): number | null {
  return now.getMonth() === 11 && now.getDate() >= WRAPPED_FROM_DAY ? now.getFullYear() : null
}

export interface WrappedInput {
  sessions: WorkoutSession[]
  instances: WorkoutExercise[]
  sets: SetRecord[]
  cardio: CardioEntry[]
  exercises: Exercise[]
}

export interface RankedName {
  name: string
  count: number
}

export interface GlowUp {
  name: string
  /** Best estimated 1RM in kg in the first and in the last month the exercise was done. */
  fromKg: number
  toKg: number
}

export type Persona = 'earlyBird' | 'lunchLifter' | 'afterWork' | 'nightOwl'

export interface WrappedStats {
  year: number
  workouts: number
  activeDays: number
  hours: number
  sets: number
  reps: number
  volumeKg: number
  firstWorkout: DateKey | null
  /** Workouts per month, Jan … Dec. */
  months: number[]
  bestMonth: number
  /** Workouts per weekday, Mon … Sun. */
  weekdays: number[]
  favoriteWeekday: number
  /** Workouts by start hour, 0 … 23. */
  hoursOfDay: number[]
  persona: Persona
  /** Longest run of consecutive weeks with at least one workout. */
  longestWeekStreak: number
  topExercises: RankedName[]
  distinctExercises: number
  topDayType: RankedName | null
  topLocation: RankedName | null
  locations: number
  heaviest: { name: string; kg: number; reps: number } | null
  glowUp: GlowUp | null
  longestWorkout: { minutes: number; date: DateKey } | null
  cardio: { sessions: number; minutes: number; km: number; floors: number }
}

export async function loadWrappedInput(year: number): Promise<WrappedInput> {
  const sessions = (await db.sessions.where('status').equals('completed').toArray()).filter((s) =>
    dateKeyOf(s.startedAt).startsWith(`${year}-`),
  )
  const ids = new Set(sessions.map((s) => s.id))
  const [instances, sets, cardio, exercises] = await Promise.all([
    db.workoutExercises
      .where('sessionId')
      .anyOf([...ids])
      .toArray(),
    db.sets
      .where('sessionId')
      .anyOf([...ids])
      .toArray(),
    db.cardio
      .where('sessionId')
      .anyOf([...ids])
      .toArray(),
    db.exercises.toArray(),
  ])
  return { sessions, instances, sets: sets.filter((s) => s.isCompleted), cardio, exercises }
}

const MAX_SESSION_MIN = 5 * 60 // a forgotten "finish" must not count as a 14-hour workout

const argmax = (xs: number[]) => xs.reduce((best, v, i) => (v > xs[best] ? i : best), 0)

function rank(counts: Map<string, number>): RankedName[] {
  return [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
}

const bump = (m: Map<string, number>, k: string, n = 1) => m.set(k, (m.get(k) ?? 0) + n)

export function personaOf(hoursOfDay: number[]): Persona {
  const sum = (from: number, to: number) => hoursOfDay.slice(from, to).reduce((a, b) => a + b, 0)
  const buckets: [Persona, number][] = [
    ['earlyBird', sum(0, 11)],
    ['lunchLifter', sum(11, 15)],
    ['afterWork', sum(15, 20)],
    ['nightOwl', sum(20, 24)],
  ]
  return buckets.reduce((a, b) => (b[1] > a[1] ? b : a))[0]
}

export function computeWrapped(input: WrappedInput, year: number, opts: { includeWarmups: boolean }): WrappedStats {
  const sessions = [...input.sessions].sort((a, b) => instant(a.startedAt) - instant(b.startedAt))
  const instanceById = new Map(input.instances.map((i) => [i.id, i]))
  const twoSided = new Set(input.exercises.filter((e) => e.unilateral).map((e) => e.id))
  const sets = input.sets.filter((s) => opts.includeWarmups || s.setType !== 'warmup')

  const months = Array(12).fill(0) as number[]
  const weekdays = Array(7).fill(0) as number[]
  const hoursOfDay = Array(24).fill(0) as number[]
  const days = new Set<DateKey>()
  const weeks = new Set<DateKey>()
  const dayTypes = new Map<string, number>()
  const locations = new Map<string, number>()
  let minutes = 0
  let longestWorkout: WrappedStats['longestWorkout'] = null

  for (const s of sessions) {
    const date = dateKeyOf(s.startedAt)
    days.add(date)
    weeks.add(startOfWeek(date))
    months[+date.slice(5, 7) - 1] += 1
    weekdays[weekdayMon0(date)] += 1
    hoursOfDay[+s.startedAt.slice(11, 13)] += 1
    if (s.dayTypeNameSnapshot) bump(dayTypes, s.dayTypeNameSnapshot)
    if (s.locationNameSnapshot) bump(locations, s.locationNameSnapshot)
    if (s.endedAt) {
      const m = Math.min(MAX_SESSION_MIN, Math.max(0, (instant(s.endedAt) - instant(s.startedAt)) / 60_000))
      minutes += m
      if (!longestWorkout || m > longestWorkout.minutes) longestWorkout = { minutes: Math.round(m), date }
    }
  }

  // Longest run of consecutive training weeks.
  let longestWeekStreak = 0
  for (const w of weeks) {
    if (weeks.has(addDays(w, -7))) continue // not the start of a run
    let n = 1
    while (weeks.has(addDays(w, 7 * n))) n++
    longestWeekStreak = Math.max(longestWeekStreak, n)
  }

  let reps = 0
  let volumeKg = 0
  const exerciseSets = new Map<string, number>()
  let heaviest: WrappedStats['heaviest'] = null
  // Best e1RM per exercise and month, for the "glow-up".
  const e1rmByExercise = new Map<string, { name: string; byMonth: Map<number, number> }>()
  const sessionMonth = new Map(sessions.map((s) => [s.id, +dateKeyOf(s.startedAt).slice(5, 7)]))

  for (const s of sets) {
    const inst = instanceById.get(s.workoutExerciseId)
    if (!inst) continue
    const name = inst.performedNameSnapshot
    bump(exerciseSets, name)
    reps += s.reps ?? 0
    if (s.loadType !== 'weight' || s.weightValue == null || !s.reps) continue
    const kg = toKg(s.weightValue, s.weightUnit)
    volumeKg += kg * s.reps * (twoSided.has(inst.performedExerciseId) ? 2 : 1)
    if (s.setType !== 'warmup' && (!heaviest || kg > heaviest.kg)) heaviest = { name, kg, reps: s.reps }
    const est = estimateOneRepMax(kg, s.reps)
    if (est != null && s.setType !== 'warmup') {
      const e = e1rmByExercise.get(inst.performedExerciseId) ?? { name, byMonth: new Map() }
      const m = sessionMonth.get(s.sessionId) ?? 1
      e.byMonth.set(m, Math.max(e.byMonth.get(m) ?? 0, est))
      e1rmByExercise.set(inst.performedExerciseId, e)
    }
  }

  // Glow-up: the largest relative gain from the first to the last month the exercise was trained (≥ 2 months apart).
  let glowUp: GlowUp | null = null
  let bestGain = 0
  for (const { name, byMonth } of e1rmByExercise.values()) {
    const ms = [...byMonth.keys()].sort((a, b) => a - b)
    if (ms.length < 2 || ms[ms.length - 1] - ms[0] < 2) continue
    const from = byMonth.get(ms[0])!
    const to = byMonth.get(ms[ms.length - 1])!
    const gain = to / from - 1
    if (gain > bestGain) {
      bestGain = gain
      glowUp = { name, fromKg: from, toKg: to }
    }
  }

  const cardio = { sessions: new Set(input.cardio.map((c) => c.sessionId)).size, minutes: 0, km: 0, floors: 0 }
  for (const c of input.cardio) {
    cardio.minutes += (c.durationSeconds ?? 0) / 60
    cardio.km += c.distanceKm ?? 0
    cardio.floors += c.floors ?? 0
  }

  const rankedLocations = rank(locations)
  return {
    year,
    workouts: sessions.length,
    activeDays: days.size,
    hours: minutes / 60,
    sets: sets.length,
    reps,
    volumeKg,
    firstWorkout: sessions[0] ? dateKeyOf(sessions[0].startedAt) : null,
    months,
    bestMonth: argmax(months),
    weekdays,
    favoriteWeekday: argmax(weekdays),
    hoursOfDay,
    persona: personaOf(hoursOfDay),
    longestWeekStreak,
    topExercises: rank(exerciseSets).slice(0, 5),
    distinctExercises: exerciseSets.size,
    topDayType: rank(dayTypes)[0] ?? null,
    topLocation: rankedLocations[0] ?? null,
    locations: rankedLocations.length,
    heaviest,
    glowUp,
    longestWorkout,
    cardio,
  }
}

/** A tangible comparison for the total volume. */
export function volumeComparison(kg: number): { count: number; thing: string; emoji: string } {
  const things = [
    { kg: 150_000, thing: 'blue whales', emoji: '🐋' },
    { kg: 6_000, thing: 'elephants', emoji: '🐘' },
    { kg: 1_500, thing: 'cars', emoji: '🚗' },
    { kg: 500, thing: 'grand pianos', emoji: '🎹' },
    { kg: 4, thing: 'house cats', emoji: '🐈' },
  ]
  const t = things.find((x) => kg / x.kg >= 3) ?? things[things.length - 1]
  return { count: Math.round((kg / t.kg) * 10) / 10, thing: t.thing, emoji: t.emoji }
}

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const MONTHS_LONG = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]
export const WEEKDAYS = ['Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays', 'Sundays']

export const PERSONAS: Record<Persona, { title: string; emoji: string; text: string }> = {
  earlyBird: { title: 'The Early Bird', emoji: '🌅', text: 'While the city slept, you were already under the bar.' },
  lunchLifter: { title: 'The Lunch Lifter', emoji: '🥪', text: 'Midday gains. Your lunch break never stood a chance.' },
  afterWork: {
    title: 'The After-Work Warrior',
    emoji: '🌆',
    text: 'Clock out, lift heavy. The evening belonged to you.',
  },
  nightOwl: { title: 'The Night Owl', emoji: '🦉', text: 'Empty gym, loud music, late-night PRs.' },
}

/**
 * Accent colour of the final slide and share image. Steps through the palette year by year (2026 = orange), so
 * pictures saved in different years are easy to tell apart in the gallery, while one year always looks the same.
 */
export const YEAR_ACCENTS = [
  { name: 'Ember', hex: '#ff6a3d' },
  { name: 'Ice', hex: '#35d0ff' },
  { name: 'Lime', hex: '#b6f03c' },
  { name: 'Rose', hex: '#ff5fa2' },
  { name: 'Violet', hex: '#9d7bff' },
  { name: 'Gold', hex: '#ffc233' },
  { name: 'Mint', hex: '#2ee6c5' },
  { name: 'Coral', hex: '#ff4d5e' },
] as const

export function yearAccent(year: number): (typeof YEAR_ACCENTS)[number] {
  const n = YEAR_ACCENTS.length
  return YEAR_ACCENTS[(((year - 2026) % n) + n) % n]
}
