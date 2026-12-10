import { describe, expect, it } from 'vitest'
import { startCardio, stopCardio } from '../cardio/cardioService'
import { updateSettings } from '../data/settings'
import { createCustomExercise } from '../exercises/exerciseService'
import { completeSet, finishWorkout, loadSessionView, startWorkout } from '../workout/workoutService'
import { buildLiveWorkoutPayload, withRest } from './liveWorkoutPayload'

describe('live workout notification payload', () => {
  it('is null without an active workout, and when turned off', async () => {
    expect(await buildLiveWorkoutPayload()).toBeNull()
    const e = (await createCustomExercise({ name: 'Squat' })).exercise
    const s = await startWorkout({ exerciseIds: [e.id] })
    expect(await buildLiveWorkoutPayload()).not.toBeNull()
    await updateSettings({ liveNotification: false })
    expect(await buildLiveWorkoutPayload()).toBeNull()
    await updateSettings({ liveNotification: true })
    await finishWorkout({ sessionId: s.id })
    expect(await buildLiveWorkoutPayload()).toBeNull()
  })

  it('points at the next open set and counts progress', async () => {
    const bench = (await createCustomExercise({ name: 'Bench' })).exercise
    const row = (await createCustomExercise({ name: 'Row' })).exercise
    const s = await startWorkout({ exerciseIds: [bench.id, row.id] })
    const view = (await loadSessionView(s.id))!
    const benchSets = view.exercises[0].sets
    await completeSet(benchSets[0].id, { weightValue: 80, reps: 8, setType: 'working' })

    const p = (await buildLiveWorkoutPayload())!
    expect(p.next).toMatchObject({ exercise: 'Bench', setNumber: 2, setCount: benchSets.length })
    expect(p.done).toBe(1)
    expect(p.total).toBe(benchSets.length + view.exercises[1].sets.length)
    expect(p.segments).toEqual([benchSets.length, view.exercises[1].sets.length])
    expect(p.current).toBe(0)

    // Bench done: the highlight moves on to Row.
    for (const s of benchSets.slice(1)) await completeSet(s.id, { weightValue: 80, reps: 8, setType: 'working' })
    const after = (await buildLiveWorkoutPayload())!
    expect(after.next).toMatchObject({ exercise: 'Row', setNumber: 1 })
    expect(after.current).toBe(1)
  })

  it('tracks running and completed cardio blocks before and after strength', async () => {
    const bench = (await createCustomExercise({ name: 'Bench' })).exercise
    const s = await startWorkout({ exerciseIds: [bench.id] })
    const c1 = await startCardio({ sessionId: s.id, kind: 'treadmill', slot: 'start', now: '2026-03-02T07:00:00.000Z' })

    const duringStart = (await buildLiveWorkoutPayload())!
    expect(duringStart.cardio).toEqual({
      name: 'Treadmill',
      startedAt: Date.parse('2026-03-02T07:00:00.000Z'),
      slot: 'start',
    })
    expect(duringStart.cardioDone).toBe(0)
    expect(duringStart.current).toBeNull()

    await stopCardio(c1.id, '2026-03-02T07:10:00.000Z')
    const afterStart = (await buildLiveWorkoutPayload())!
    expect(afterStart.cardio).toBeNull()
    expect(afterStart.cardioDone).toBe(1)
    expect(afterStart.current).toBe(0)

    const view = (await loadSessionView(s.id))!
    for (const set of view.exercises[0].sets) {
      await completeSet(set.id, { weightValue: 60, reps: 8, setType: 'working' })
    }
    const c2 = await startCardio({ sessionId: s.id, kind: 'bike', slot: 'end', now: '2026-03-02T07:30:00.000Z' })
    const duringEnd = (await buildLiveWorkoutPayload())!
    expect(duringEnd.next).toBeNull()
    expect(duringEnd.cardio).toEqual({
      name: 'Indoor bike',
      startedAt: Date.parse('2026-03-02T07:30:00.000Z'),
      slot: 'end',
    })
    expect(duringEnd.cardioDone).toBe(1)

    await stopCardio(c2.id, '2026-03-02T07:45:00.000Z')
    const afterEnd = (await buildLiveWorkoutPayload())!
    expect(afterEnd.cardio).toBeNull()
    expect(afterEnd.cardioDone).toBe(2)
  })

  it('adds a running rest and drops a finished one', () => {
    const base = {
      v: 2 as const,
      startedAt: 0,
      title: 'Workout',
      cardio: null,
      cardioDone: 0,
      next: null,
      done: 0,
      total: 0,
      segments: [],
      current: null,
      vibrate: true,
    }
    const rest = { endsAt: 10_000, durationSec: 90, label: 'Bench' }
    expect(withRest(base, rest, 5_000).rest).toEqual({ endsAt: 10_000, durationSec: 90 })
    expect(withRest(base, rest, 10_000).rest).toBeNull()
    expect(withRest(base, null).rest).toBeNull()
  })
})
