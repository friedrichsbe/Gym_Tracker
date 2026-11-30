import {
  addDays,
  dailyActivity,
  dateKeyOf,
  levelScale,
  loadStatsData,
  metricValue,
  startOfWeek,
  todayKey,
  type DateKey,
} from '../analytics/analytics'
import { db } from '../data/db'
import { getSettings } from '../data/settings'
import { instant } from '../domain/time'
import type { WeightUnit, WorkoutSession } from '../domain/types'
import { summarizeSession } from '../workout/workoutService'

/** How many exercises of the last workout the widget gets at most (its largest size shows about six). */
export const WIDGET_MAX_EXERCISES = 8

/**
 * What the Android "last workout" widget shows. Plain data only (no Capacitor here) so it is testable on the web.
 * Bump `v` when the shape changes; the widget ignores payloads it does not understand.
 * Week counts are sent raw (not as "this week" / "streak") because the widget redraws for days without the app
 * running: it derives both from `weeks` at render time, so they stay right across week boundaries.
 */
export interface LastWorkoutPayload {
  v: 2
  /** Title as History shows it: "Day type · Preset", or "Workout". */
  name: string
  /** End of the workout, epoch ms. The widget turns it into "2 days ago" at render time. */
  endedAt: number
  durationSeconds: number | null
  sets: number
  exercises: number
  /** Total volume in the unit with the most volume; null when no weighted sets. */
  volume: number | null
  unit: WeightUnit | null
  /** Exercises of the last workout with at least one completed set, in workout order (at most WIDGET_MAX_EXERCISES). */
  exerciseList: { name: string; sets: number }[]
  /** Completed workouts per week, keyed by the Monday ("YYYY-MM-DD") of the week they were started in. */
  weeks: Record<DateKey, number>
}

const finishedAt = (s: WorkoutSession) => instant(s.endedAt ?? s.startedAt)

/** Same week rule as the streak trophies: a workout counts for the week (Mon–Sun) of the day it was started. */
export function workoutsPerWeek(sessions: Pick<WorkoutSession, 'startedAt'>[]): Record<DateKey, number> {
  const weeks: Record<DateKey, number> = {}
  for (const s of sessions) {
    const week = startOfWeek(dateKeyOf(s.startedAt))
    weeks[week] = (weeks[week] ?? 0) + 1
  }
  return weeks
}

export async function buildWidgetPayload(): Promise<LastWorkoutPayload | null> {
  const done = await db.sessions.where('status').equals('completed').toArray()
  const session = done.sort((a, b) => finishedAt(b) - finishedAt(a))[0]
  if (!session) return null
  const summary = await summarizeSession(session.id)
  const [unit, volume] = (Object.entries(summary.volume) as [WeightUnit, number][]).sort((a, b) => b[1] - a[1])[0] ?? []

  const instances = (await db.workoutExercises.where('sessionId').equals(session.id).toArray()).sort(
    (a, b) => a.position - b.position,
  )
  const setsPer = new Map<string, number>()
  for (const s of await db.sets.where('sessionId').equals(session.id).toArray())
    if (s.isCompleted) setsPer.set(s.workoutExerciseId, (setsPer.get(s.workoutExerciseId) ?? 0) + 1)
  const exerciseList = instances
    .filter((we) => setsPer.has(we.id))
    .slice(0, WIDGET_MAX_EXERCISES)
    .map((we) => ({ name: we.performedNameSnapshot, sets: setsPer.get(we.id)! }))

  return {
    v: 2,
    name: [session.dayTypeNameSnapshot, session.routineNameSnapshot].filter(Boolean).join(' · ') || 'Workout',
    endedAt: finishedAt(session),
    durationSeconds: summary.durationSeconds,
    sets: summary.completedSets,
    exercises: summary.exercisesDone,
    volume: volume != null ? Math.round(volume) : null,
    unit: unit ?? null,
    exerciseList,
    weeks: workoutsPerWeek(done),
  }
}

/** Weeks of history the heatmap widget gets; it shows as many of the latest as fit (about 26 at 4x2). */
export const HEATMAP_WEEKS = 53

/**
 * What the Android "activity" heatmap widget shows: per training day its colour level (0–4, same quartile scale
 * and "sets" metric as the Progress calendar) and the number of workouts. Days without a mark are left out.
 */
export interface HeatmapPayload {
  v: 1
  /** "YYYY-MM-DD" -> [level 1–4, workouts]. Only the last HEATMAP_WEEKS weeks. */
  days: Record<DateKey, [number, number]>
}

export async function buildHeatmapPayload(today: DateKey = todayKey()): Promise<HeatmapPayload | null> {
  const [data, settings] = await Promise.all([loadStatsData(), getSettings()])
  const activity = dailyActivity(data, { includeWarmups: settings.includeWarmupsInStats })
  if (activity.size === 0) return null
  // Levels over all of history, like the calendar, so the widget and the app agree on a day's colour.
  const level = levelScale([...activity.values()].map((d) => metricValue(d, 'sets')))
  const from = addDays(startOfWeek(today), -7 * (HEATMAP_WEEKS - 1))
  const days: HeatmapPayload['days'] = {}
  for (const d of [...activity.values()].sort((a, b) => a.date.localeCompare(b.date)))
    if (d.date >= from) days[d.date] = [level(metricValue(d, 'sets')), d.workouts]
  return { v: 1, days }
}
