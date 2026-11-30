import { describe, expect, it } from 'vitest'
import { createCustomExercise } from '../exercises/exerciseService'
import { completeSet, finishWorkout, loadSessionView, startWorkout } from '../workout/workoutService'
import { buildHeatmapPayload, buildWidgetPayload, workoutsPerWeek } from './widgetPayload'

describe('widget payload (last completed workout)', () => {
  it('is null without a completed workout (empty state), also while one is running', async () => {
    expect(await buildWidgetPayload()).toBeNull()
    const e = (await createCustomExercise({ name: 'Squat' })).exercise
    await startWorkout({ exerciseIds: [e.id] })
    expect(await buildWidgetPayload()).toBeNull()
  })

  it('describes the latest finished workout: sets, volume, exercises and weeks', async () => {
    const bench = (await createCustomExercise({ name: 'Bench' })).exercise
    const row = (await createCustomExercise({ name: 'Row' })).exercise
    const skipped = (await createCustomExercise({ name: 'Curl' })).exercise
    const s = await startWorkout({ exerciseIds: [bench.id, row.id, skipped.id] })
    const view = (await loadSessionView(s.id))!
    await completeSet(view.exercises[0].sets[0].id, { weightValue: 100, reps: 5, setType: 'working' })
    await completeSet(view.exercises[0].sets[1].id, { weightValue: 100, reps: 5, setType: 'working' })
    await completeSet(view.exercises[1].sets[0].id, { weightValue: 50, reps: 10, setType: 'working' })
    await finishWorkout({ sessionId: s.id })

    const p = await buildWidgetPayload()
    expect(p).toMatchObject({ v: 2, name: 'Workout', sets: 3, exercises: 2, volume: 1500 })
    expect(p!.exerciseList).toEqual([
      { name: 'Bench', sets: 2 },
      { name: 'Row', sets: 1 },
    ])
    expect(Object.values(p!.weeks)).toEqual([1])
    expect(p!.unit).toBeTruthy()
    expect(p!.endedAt).toBeGreaterThan(Date.now() - 60_000)
    // Survives the JSON hop to the native side unchanged.
    expect(JSON.parse(JSON.stringify(p))).toEqual(p)
  })

  it('heatmap: null without training, then levels and workouts per training day', async () => {
    expect(await buildHeatmapPayload()).toBeNull()
    const e = (await createCustomExercise({ name: 'Press' })).exercise
    const s = await startWorkout({ exerciseIds: [e.id] })
    const sets = (await loadSessionView(s.id))!.exercises[0].sets
    await completeSet(sets[0].id, { weightValue: 40, reps: 10, setType: 'working' })
    await finishWorkout({ sessionId: s.id })

    const p = await buildHeatmapPayload()
    expect(p?.v).toBe(1)
    const days = Object.entries(p!.days)
    expect(days).toHaveLength(1)
    expect(days[0][1]).toEqual([1, 1])
  })

  it('counts workouts per Monday-based week of their start day', () => {
    expect(
      workoutsPerWeek([
        { startedAt: '2026-11-30T08:00:00+01:00' }, // Monday
        { startedAt: '2026-12-06T20:00:00+01:00' }, // Sunday, same week
        { startedAt: '2026-11-29T10:00:00+01:00' }, // Sunday before
      ]),
    ).toEqual({ '2026-11-30': 2, '2026-11-23': 1 })
  })
})
