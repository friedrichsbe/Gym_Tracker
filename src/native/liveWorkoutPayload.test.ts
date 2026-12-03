import { describe, expect, it } from 'vitest'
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

  it('adds a running rest and drops a finished one', () => {
    const base = {
      v: 1 as const,
      startedAt: 0,
      title: 'Workout',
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
