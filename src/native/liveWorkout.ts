import { registerPlugin } from '@capacitor/core'
import { liveQuery } from 'dexie'
import { getRest, subscribeRest } from '../workout/restTimer'
import { buildLiveWorkoutPayload, withRest, type LiveWorkoutBase, type LiveWorkoutPayload } from './liveWorkoutPayload'

/** Custom native plugin (android/app/src/main/java/dev/kiste/gymtracker/LiveWorkoutPlugin.kt). */
interface LiveWorkoutPlugin {
  /** Shows/updates the ongoing workout notification; `payload: null` removes it. */
  update(options: { payload: string | null }): Promise<void>
  /** Android 13+: asks for the notification permission unless it was already decided. */
  ensurePermission(): Promise<{ granted: boolean }>
}

const LiveWorkout = registerPlugin<LiveWorkoutPlugin>('LiveWorkout')

let last: string | null | undefined
let asked = false

async function push(payload: LiveWorkoutPayload | null) {
  const json = payload ? JSON.stringify(payload) : null
  if (json === last) return
  last = json
  try {
    if (payload && !asked) {
      asked = true
      await LiveWorkout.ensurePermission()
    }
    await LiveWorkout.update({ payload: json })
  } catch (e) {
    last = undefined // retry next time
    console.warn('Live workout notification failed', e)
  }
}

/**
 * Keeps the notification in step with the active workout (sets ticked, exercises added, finish/discard) and the
 * rest timer (start, ±15 s, skip). The countdown itself runs natively, so nothing ticks here.
 */
export function watchLiveWorkout(): () => void {
  let base: LiveWorkoutBase | null = null
  const send = () => void push(base && withRest(base, getRest()))
  const sub = liveQuery(buildLiveWorkoutPayload).subscribe({
    next: (p) => {
      base = p
      send()
    },
    error: (e) => console.warn('Live workout watch failed', e),
  })
  const unsubscribeRest = subscribeRest(send)
  return () => {
    sub.unsubscribe()
    unsubscribeRest()
  }
}
