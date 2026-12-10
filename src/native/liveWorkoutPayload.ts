import { cardioName } from '../cardio/cardioKinds'
import { isRunning } from '../cardio/cardioService'
import { db } from '../data/db'
import { getSettings } from '../data/settings'
import { instant } from '../domain/time'
import type { CardioSlot, SetRecord, WorkoutExercise } from '../domain/types'
import { formatNumber, formatSetShort } from '../ui/format'
import { getNameLang } from '../ui/lang'
import type { RestState } from '../workout/restTimer'
import { getActiveSession } from '../workout/workoutService'

/**
 * What the Android live notification shows during a workout (src/native/liveWorkout.ts ->
 * android/.../LiveWorkoutPlugin.kt). Plain data, testable on the web. Bump `v` when the shape changes.
 */
export interface LiveWorkoutPayload {
  v: 2
  /** Workout start, epoch ms (the notification counts up from it while not resting). */
  startedAt: number
  /** "Day type · Preset", or "Workout". */
  title: string
  /** Running cardio block, if any; takes precedence over `next` while active. */
  cardio: {
    name: string
    /** Cardio start, epoch ms (the notification counts up from it). */
    startedAt: number
    slot: CardioSlot
  } | null
  /** Completed cardio blocks in this workout. */
  cardioDone: number
  /** The next open set; null when every planned set is done. */
  next: {
    exercise: string
    setNumber: number
    /** Sets of that exercise, done and open. */
    setCount: number
    /** "80 kg × 8", "BW × 10"; null when nothing is entered yet. */
    target: string | null
  } | null
  /** Completed / all sets of the workout. */
  done: number
  total: number
  /** Sets per exercise in workout order (the progress bar's segments). */
  segments: number[]
  /** Index into `segments` of the exercise the next set belongs to (highlighted); null when all sets are done or cardio is running. */
  current: number | null
  /** Vibrate when a rest is over (Settings → Rest timer); the notification does it while the app is not on screen. */
  vibrate: boolean
  /** Running rest timer; the notification counts down to `endsAt`. */
  rest: { endsAt: number; durationSec: number } | null
}

export type LiveWorkoutBase = Omit<LiveWorkoutPayload, 'rest'>

function target(s: SetRecord): string | null {
  if (s.weightValue == null && s.reps == null) return null
  if (s.loadType === 'weight' && s.weightValue != null)
    return `${formatNumber(s.weightValue)} ${s.weightUnit} × ${s.reps ?? '?'}`
  return formatSetShort(s).replace('×', ' × ')
}

/**
 * The next set: the first exercise (in workout order) with an open set decides; inside a superset the round goes
 * on with the lowest open set number across its members, so A1 → B1 → A2 … like the workout screen.
 */
function nextSet(exercises: WorkoutExercise[], sets: SetRecord[]): { we: WorkoutExercise; set: SetRecord } | null {
  const open = (we: WorkoutExercise) =>
    sets.filter((s) => s.workoutExerciseId === we.id && !s.isCompleted).sort((a, b) => a.setNumber - b.setNumber)
  const first = exercises.find((we) => open(we).length > 0)
  if (!first) return null
  const group = first.supersetGroupId ? exercises.filter((we) => we.supersetGroupId === first.supersetGroupId) : [first]
  let best: { we: WorkoutExercise; set: SetRecord } | null = null
  for (const we of group) {
    const s = open(we)[0]
    if (s && (!best || s.setNumber < best.set.setNumber)) best = { we, set: s }
  }
  return best
}

/** Training-data part (reactive via liveQuery); null without an active workout or with the feature turned off. */
export async function buildLiveWorkoutPayload(): Promise<LiveWorkoutBase | null> {
  const [session, settings] = await Promise.all([getActiveSession(), getSettings()])
  if (!session || !settings.liveNotification) return null
  const [rawExercises, sets, cardioEntries] = await Promise.all([
    db.workoutExercises.where('sessionId').equals(session.id).toArray(),
    db.sets.where('sessionId').equals(session.id).toArray(),
    db.cardio.where('sessionId').equals(session.id).toArray(),
  ])
  const exercises = rawExercises.sort((a, b) => a.position - b.position)
  const runningCardio = cardioEntries.find(isRunning) ?? null
  const cardioDone = cardioEntries.filter((c) => !isRunning(c)).length
  const next = nextSet(exercises, sets)
  const count = (we: WorkoutExercise) => sets.filter((s) => s.workoutExerciseId === we.id).length
  const withSets = exercises.filter((we) => count(we) > 0)
  return {
    v: 2,
    startedAt: instant(session.startedAt),
    title: [session.dayTypeNameSnapshot, session.routineNameSnapshot].filter(Boolean).join(' · ') || 'Workout',
    cardio: runningCardio && {
      name: cardioName(runningCardio.kind, getNameLang()),
      startedAt: instant(runningCardio.startedAt),
      slot: runningCardio.slot,
    },
    cardioDone,
    next: next && {
      exercise: next.we.performedNameSnapshot,
      setNumber: next.set.setNumber,
      setCount: count(next.we),
      target: target(next.set),
    },
    done: sets.filter((s) => s.isCompleted).length,
    total: sets.length,
    segments: withSets.map(count),
    current: runningCardio ? null : next ? withSets.indexOf(next.we) : null,
    vibrate: settings.restVibrate,
  }
}

/** Adds the rest timer (kept in localStorage, not the database); a finished rest is dropped. */
export function withRest(base: LiveWorkoutBase, rest: RestState | null, now = Date.now()): LiveWorkoutPayload {
  return { ...base, rest: rest && rest.endsAt > now ? { endsAt: rest.endsAt, durationSec: rest.durationSec } : null }
}
