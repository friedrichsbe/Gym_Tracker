import { describe, expect, it } from 'vitest'
import type { SetRecord, WorkoutExercise, WorkoutSession } from '../domain/types'
import { computeWrapped, personaOf, volumeComparison, wrappedYearFor } from './wrapped'

const session = (id: string, start: string, minutes: number): WorkoutSession =>
  ({
    id,
    startedAt: `${start}:00.000+01:00`,
    endedAt: new Date(Date.parse(`${start}:00.000+01:00`) + minutes * 60_000).toISOString(),
    status: 'completed',
    dayTypeNameSnapshot: 'Push',
    locationNameSnapshot: 'Home Gym',
  }) as WorkoutSession

const inst = (id: string, sessionId: string, name: string): WorkoutExercise =>
  ({ id, sessionId, performedExerciseId: name, performedNameSnapshot: name }) as WorkoutExercise

const set = (id: string, sessionId: string, we: string, kg: number, reps: number): SetRecord =>
  ({
    id,
    sessionId,
    workoutExerciseId: we,
    setType: 'working',
    loadType: 'weight',
    weightValue: kg,
    weightUnit: 'kg',
    reps,
    isCompleted: true,
  }) as SetRecord

describe('wrapped', () => {
  it('is available from Dec 11 to Dec 31 only', () => {
    expect(wrappedYearFor(new Date(2026, 11, 10))).toBeNull()
    expect(wrappedYearFor(new Date(2026, 11, 11))).toBe(2026)
    expect(wrappedYearFor(new Date(2026, 11, 31))).toBe(2026)
    expect(wrappedYearFor(new Date(2027, 0, 1))).toBeNull()
  })

  it('summarises a year', () => {
    const s = computeWrapped(
      {
        sessions: [
          session('a', '2026-01-05T07:00', 60),
          session('b', '2026-01-12T07:30', 90),
          session('c', '2026-04-20T18:00', 45),
        ],
        instances: [inst('ia', 'a', 'Bench'), inst('ib', 'b', 'Bench'), inst('ic', 'c', 'Bench')],
        sets: [set('1', 'a', 'ia', 60, 5), set('2', 'b', 'ib', 62.5, 5), set('3', 'c', 'ic', 80, 3)],
        cardio: [],
        exercises: [],
      },
      2026,
      { includeWarmups: false },
    )
    expect(s.workouts).toBe(3)
    expect(s.hours).toBeCloseTo(3.25)
    expect(s.volumeKg).toBeCloseTo(300 + 312.5 + 240)
    expect(s.longestWeekStreak).toBe(2)
    expect(s.bestMonth).toBe(0)
    expect(s.favoriteWeekday).toBe(0)
    expect(s.persona).toBe('earlyBird')
    expect(s.heaviest).toEqual({ name: 'Bench', kg: 80, reps: 3 })
    expect(s.glowUp?.name).toBe('Bench')
    expect(s.topExercises[0]).toEqual({ name: 'Bench', count: 3 })
    expect(s.longestWorkout?.minutes).toBe(90)
  })

  it('picks a fitting comparison', () => {
    expect(volumeComparison(300_000).thing).toBe('elephants')
    expect(volumeComparison(1_000_000).thing).toBe('blue whales')
    expect(personaOf(Array.from({ length: 24 }, (_, h) => (h === 21 ? 5 : 0)))).toBe('nightOwl')
  })
})

describe('yearAccent', () => {
  it('changes every year, is stable per year, and starts with the original orange', async () => {
    const { yearAccent, YEAR_ACCENTS } = await import('./wrapped')
    expect(yearAccent(2026).hex).toBe('#ff6a3d')
    expect(yearAccent(2027).hex).not.toBe(yearAccent(2026).hex)
    expect(yearAccent(2026 + YEAR_ACCENTS.length).hex).toBe(yearAccent(2026).hex)
    expect(yearAccent(2020).hex).toMatch(/^#[0-9a-f]{6}$/) // years before 2026 still map into the palette
  })
})
