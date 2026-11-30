import { registerPlugin } from '@capacitor/core'
import { liveQuery } from 'dexie'
import { buildHeatmapPayload, buildWidgetPayload } from './widgetPayload'

/** Which home-screen widget a payload is for (one store key per widget on the native side). */
type WidgetKind = 'lastWorkout' | 'heatmap'

/** Custom native plugin (android/app/src/main/java/dev/kiste/gymtracker/WidgetBridgePlugin.kt). */
interface WidgetBridgePlugin {
  /**
   * Stores the payload for one kind of home-screen widget and redraws those widgets. `payload: null` = empty state.
   * `widget` defaults to "lastWorkout" (the only kind before the heatmap existed).
   */
  update(options: { widget?: WidgetKind; payload: string | null }): Promise<void>
}

const WidgetBridge = registerPlugin<WidgetBridgePlugin>('WidgetBridge')

const BUILDERS: Record<WidgetKind, () => Promise<object | null>> = {
  lastWorkout: buildWidgetPayload,
  heatmap: () => buildHeatmapPayload(),
}
const last: Partial<Record<WidgetKind, string>> = {}

async function push(widget: WidgetKind, payload: object | null, force = false) {
  const json = payload ? JSON.stringify(payload) : null
  const key = json ?? 'null'
  if (!force && key === last[widget]) return
  last[widget] = key
  try {
    await WidgetBridge.update({ widget, payload: json })
  } catch (e) {
    delete last[widget] // retry next time
    console.warn('Widget update failed', e)
  }
}

/** Pushes the current state of every widget now (app start, app pause). */
export async function syncWidget(force = false) {
  for (const widget of Object.keys(BUILDERS) as WidgetKind[]) await push(widget, await BUILDERS[widget](), force)
}

/**
 * Keeps the widgets in step with the data: any change to sessions or sets (finishing a workout, editing or deleting
 * one, an import) re-derives the payloads; identical payloads are not sent twice.
 */
export function watchWidget(): () => void {
  // liveQuery tracks every table range the callback reads and re-runs it when one of them changes.
  const subs = (Object.keys(BUILDERS) as WidgetKind[]).map((widget) =>
    liveQuery(BUILDERS[widget]).subscribe({
      next: (p) => void push(widget, p),
      error: (e) => console.warn('Widget watch failed', e),
    }),
  )
  return () => subs.forEach((s) => s.unsubscribe())
}
