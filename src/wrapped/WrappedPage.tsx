import { useLiveQuery } from 'dexie-react-hooks'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { formatMass } from '../achievements/achievements'
import { useSettings } from '../data/hooks'
import type { WeightUnit } from '../domain/types'
import { IconCheck, IconDownload, IconShare, IconX } from '../ui/icons'
import { useToast } from '../ui/toastContext'
import { saveImage } from './saveImage'
import { renderShareCard } from './shareCard'
import {
  computeWrapped,
  loadWrappedInput,
  MONTHS,
  MONTHS_LONG,
  PERSONAS,
  volumeComparison,
  WEEKDAYS,
  yearAccent,
  type WrappedStats,
} from './wrapped'
import './wrapped.css'

const SLIDE_MS = 7000
const int = new Intl.NumberFormat('en')

/** Counts up from 0 when it mounts. */
function CountUp({ value, decimals = 0, ms = 1600 }: { value: number; decimals?: number; ms?: number }) {
  const [shown, setShown] = useState(0)
  useEffect(() => {
    let raf = 0
    const start = performance.now()
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / ms)
      setShown(value * (1 - Math.pow(1 - p, 4)))
      if (p < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [value, ms])
  return (
    <>
      {new Intl.NumberFormat('en', { maximumFractionDigits: decimals, minimumFractionDigits: decimals }).format(shown)}
    </>
  )
}

/** Large totals: tonnes (or thousands of lb) so the number fits the screen. */
function bigMass(kg: number, unit: WeightUnit): { value: number; unit: string; decimals: number } {
  const n = massNumber(kg, unit)
  if (n < 10_000) return { value: Math.round(n), unit, decimals: 0 }
  const big = n / 1000
  return { value: big, unit: unit === 'lb' ? 'k lb' : 't', decimals: big < 100 ? 1 : 0 }
}

const massNumber = (kg: number, unit: WeightUnit) => (unit === 'lb' ? kg / 0.45359237 : kg)

interface Slide {
  id: string
  theme: string
  body: ReactNode
}

function buildSlides(s: WrappedStats, unit: WeightUnit, card: ReactNode): Slide[] {
  const slides: Slide[] = []
  const d = (i: number) => ({ animationDelay: `${i * 0.35}s` }) // staggered entrances

  slides.push({
    id: 'intro',
    theme: 'w-t-intro',
    body: (
      <div className="w-center">
        <p className="w-kicker w-in" style={d(0)}>
          Gym Tracker
        </p>
        <h1 className="w-year w-pop" style={d(1)}>
          {s.year}
        </h1>
        <p className="w-big w-in" style={d(2)}>
          Wrapped
        </p>
        <p className="w-text w-in" style={d(4)}>
          Every rep. Every set. Every early alarm.
          <br />
          Let's look back at your year.
        </p>
      </div>
    ),
  })

  slides.push({
    id: 'workouts',
    theme: 'w-t-fire',
    body: (
      <div className="w-stack">
        <p className="w-text w-in" style={d(0)}>
          {s.firstWorkout
            ? `It all started on ${MONTHS_LONG[+s.firstWorkout.slice(5, 7) - 1]} ${+s.firstWorkout.slice(8)}.`
            : 'It all started with one workout.'}
        </p>
        <p className="w-text w-in" style={d(1)}>
          This year you showed up
        </p>
        <p className="w-mega w-pop" style={d(2)}>
          <CountUp value={s.workouts} />
        </p>
        <p className="w-big w-in" style={d(3)}>
          times.
        </p>
        <div className="w-chips w-in" style={d(5)}>
          <span>
            <b>{int.format(s.activeDays)}</b> days in the gym
          </span>
          <span>
            <b>{int.format(Math.round(s.hours))}</b> hours under load
          </span>
        </div>
      </div>
    ),
  })

  const cmp = volumeComparison(s.volumeKg)
  slides.push({
    id: 'volume',
    theme: 'w-t-ocean',
    body: (
      <div className="w-stack">
        <p className="w-text w-in" style={d(0)}>
          {int.format(s.sets)} sets. {int.format(s.reps)} reps. Together you moved
        </p>
        <p className="w-mega w-pop" style={d(1)}>
          <CountUp value={bigMass(s.volumeKg, unit).value} decimals={bigMass(s.volumeKg, unit).decimals} />
          <span className="w-unit">{bigMass(s.volumeKg, unit).unit}</span>
        </p>
        <p className="w-text w-in" style={d(3)}>
          That's as heavy as
        </p>
        <p className="w-emoji-row w-pop" style={d(4)} aria-hidden="true">
          {cmp.emoji.repeat(Math.max(1, Math.min(5, Math.round(cmp.count))))}
        </p>
        <p className="w-big w-in" style={d(5)}>
          {cmp.count} {cmp.thing}
        </p>
      </div>
    ),
  })

  const maxMonth = Math.max(1, ...s.months)
  slides.push({
    id: 'months',
    theme: 'w-t-lime',
    body: (
      <div className="w-stack">
        <p className="w-text w-in" style={d(0)}>
          Your strongest month was
        </p>
        <p className="w-big w-pop" style={d(1)}>
          {MONTHS_LONG[s.bestMonth]}
        </p>
        <p className="w-text w-in" style={d(2)}>
          with {s.months[s.bestMonth]} workouts.
        </p>
        <div className="w-bars" aria-label="Workouts per month">
          {s.months.map((n, i) => (
            <div key={i} className={`w-bar${i === s.bestMonth ? ' best' : ''}`}>
              <span
                className="w-bar-fill"
                style={{ height: `${(n / maxMonth) * 100}%`, animationDelay: `${0.8 + i * 0.07}s` }}
              >
                {n > 0 && <em>{n}</em>}
              </span>
              <small>{MONTHS[i][0]}</small>
            </div>
          ))}
        </div>
      </div>
    ),
  })

  const p = PERSONAS[s.persona]
  slides.push({
    id: 'persona',
    theme: 'w-t-dusk',
    body: (
      <div className="w-center">
        <p className="w-text w-in" style={d(0)}>
          Your training personality
        </p>
        <p className="w-persona-emoji w-pop" style={d(1)} aria-hidden="true">
          {p.emoji}
        </p>
        <p className="w-big w-in" style={d(2)}>
          {p.title}
        </p>
        <p className="w-text w-in" style={d(3)}>
          {p.text}
        </p>
        <p className="w-text w-in" style={d(5)}>
          And your day? <b>{WEEKDAYS[s.favoriteWeekday]}</b>, {s.weekdays[s.favoriteWeekday]} times.
        </p>
      </div>
    ),
  })

  slides.push({
    id: 'streak',
    theme: 'w-t-fire',
    body: (
      <div className="w-center">
        <p className="w-text w-in" style={d(0)}>
          Consistency is the real flex.
        </p>
        <p className="w-persona-emoji w-pop w-flicker" style={d(1)} aria-hidden="true">
          🔥
        </p>
        <p className="w-mega w-pop" style={d(2)}>
          <CountUp value={s.longestWeekStreak} ms={1200} />
        </p>
        <p className="w-big w-in" style={d(3)}>
          {s.longestWeekStreak === 1 ? 'week' : 'weeks in a row'}
        </p>
        <p className="w-text w-in" style={d(4)}>
          was your longest streak without skipping a single week.
        </p>
      </div>
    ),
  })

  if (s.topExercises.length > 0) {
    slides.push({
      id: 'top',
      theme: 'w-t-orchid',
      body: (
        <div className="w-stack">
          <p className="w-text w-in" style={d(0)}>
            {s.distinctExercises} different exercises. But these were your heavy rotation:
          </p>
          <ol className="w-top">
            {s.topExercises.map((e, i) => (
              <li key={e.name} className="w-slide-in" style={{ animationDelay: `${0.6 + i * 0.3}s` }}>
                <span className="w-rank">{i + 1}</span>
                <span className="w-top-name">{e.name}</span>
                <span className="w-top-count">{e.count} sets</span>
              </li>
            ))}
          </ol>
        </div>
      ),
    })
  }

  if (s.heaviest) {
    slides.push({
      id: 'strength',
      theme: 'w-t-steel',
      body: (
        <div className="w-stack">
          <p className="w-text w-in" style={d(0)}>
            Your heaviest set of the year
          </p>
          <p className="w-mega w-pop" style={d(1)}>
            <CountUp value={massNumber(s.heaviest.kg, unit)} decimals={massNumber(s.heaviest.kg, unit) % 1 ? 1 : 0} />
            <span className="w-unit">{unit}</span>
          </p>
          <p className="w-big w-in" style={d(2)}>
            {s.heaviest.name}
          </p>
          <p className="w-text w-in" style={d(3)}>
            × {s.heaviest.reps} {s.heaviest.reps === 1 ? 'rep' : 'reps'}
          </p>
          {s.glowUp && (
            <div className="w-glow w-in" style={d(5)}>
              <p className="w-kicker">Biggest glow-up ✨</p>
              <p>
                <b>{s.glowUp.name}</b>: estimated 1RM from {formatMass(s.glowUp.fromKg, unit)} to{' '}
                <b>{formatMass(s.glowUp.toKg, unit)}</b>
              </p>
              <p className="w-glow-pct">+{Math.round((s.glowUp.toKg / s.glowUp.fromKg - 1) * 100)}%</p>
            </div>
          )}
        </div>
      ),
    })
  }

  if (s.topLocation || s.topDayType || s.longestWorkout) {
    slides.push({
      id: 'places',
      theme: 'w-t-lime',
      body: (
        <div className="w-stack">
          {s.topLocation && (
            <div className="w-fact w-in" style={d(0)}>
              <p className="w-kicker">📍 Your second home</p>
              <p className="w-big">{s.topLocation.name}</p>
              <p className="w-text">
                {s.topLocation.count} visits{s.locations > 1 ? ` · ${s.locations} gyms in total` : ''}
              </p>
            </div>
          )}
          {s.topDayType && (
            <div className="w-fact w-in" style={d(2)}>
              <p className="w-kicker">🗓️ Favourite day</p>
              <p className="w-big">{s.topDayType.name} day</p>
              <p className="w-text">{s.topDayType.count} times</p>
            </div>
          )}
          {s.longestWorkout && (
            <div className="w-fact w-in" style={d(4)}>
              <p className="w-kicker">⏱️ Marathon session</p>
              <p className="w-big">{s.longestWorkout.minutes} min</p>
              <p className="w-text">
                on {MONTHS_LONG[+s.longestWorkout.date.slice(5, 7) - 1]} {+s.longestWorkout.date.slice(8)}
              </p>
            </div>
          )}
        </div>
      ),
    })
  }

  if (s.cardio.sessions > 0) {
    slides.push({
      id: 'cardio',
      theme: 'w-t-ocean',
      body: (
        <div className="w-center">
          <p className="w-text w-in" style={d(0)}>
            And yes, you did cardio too.
          </p>
          <p className="w-persona-emoji w-pop" style={d(1)} aria-hidden="true">
            🫀
          </p>
          <p className="w-mega w-pop" style={d(2)}>
            <CountUp value={Math.round(s.cardio.minutes)} />
          </p>
          <p className="w-big w-in" style={d(3)}>
            cardio minutes
          </p>
          <div className="w-chips w-in" style={d(5)}>
            <span>
              <b>{s.cardio.sessions}</b> sessions
            </span>
            {s.cardio.km > 0 && (
              <span>
                <b>{Math.round(s.cardio.km * 10) / 10}</b> km
              </span>
            )}
            {s.cardio.floors > 0 && (
              <span>
                <b>{int.format(s.cardio.floors)}</b> floors climbed
              </span>
            )}
          </div>
        </div>
      ),
    })
  }

  slides.push({ id: 'summary', theme: 'w-t-ink', body: card })
  return slides
}

export function WrappedPage() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const settings = useSettings()
  const { show } = useToast()
  const [thisYear] = useState(() => new Date().getFullYear())
  const year = Number(params.get('year')) || thisYear
  const unit = settings.units

  const input = useLiveQuery(() => loadWrappedInput(year), [year])
  const stats = useMemo(
    () => (input ? computeWrapped(input, year, { includeWarmups: settings.includeWarmupsInStats }) : null),
    [input, year, settings.includeWarmupsInStats],
  )

  const [index, setIndex] = useState(0)
  const [paused, setPaused] = useState(false)
  const [image, setImage] = useState<{ url: string; blob: Blob } | null>(null)
  const [busy, setBusy] = useState<'share' | 'save' | null>(null)
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle')
  const [saveTarget, setSaveTarget] = useState<'gallery' | 'downloaded' | null>(null)
  const savingRef = useRef(false)

  useEffect(() => {
    if (!stats || stats.workouts === 0) return
    let url = ''
    let cancelled = false
    void renderShareCard(stats, unit).then((blob) => {
      if (cancelled) return
      url = URL.createObjectURL(blob)
      setImage({ url, blob })
      setSaveState('idle')
      setSaveTarget(null)
    })
    return () => {
      cancelled = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [stats, unit])

  const filename = `gym-tracker-wrapped-${year}.png`

  // Share: the system share sheet (browser without file sharing: a download).
  const share = useCallback(async () => {
    if (!image) return
    setBusy('share')
    try {
      const { deliver } = await import('../portability/exportData')
      const r = await deliver({ blob: image.blob, filename }, { share: true, isBackup: false })
      if (r === 'downloaded') show('Image saved')
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError') show('Could not share the image', { kind: 'error' })
    } finally {
      setBusy(null)
    }
  }, [image, filename, show])

  // Save: the clean image straight into the gallery, no sheet in between.
  const save = useCallback(async () => {
    if (!image || savingRef.current || saveState === 'saved') return
    savingRef.current = true
    setBusy('save')
    setSaveState('saving')
    try {
      const r = await saveImage({ blob: image.blob, filename })
      setSaveTarget(r)
      setSaveState('saved')
      show(r === 'gallery' ? 'Saved to Pictures/Gym Tracker' : 'Download started')
    } catch {
      setSaveState('idle')
      show('Could not save the image', { kind: 'error' })
    } finally {
      savingRef.current = false
      setBusy(null)
    }
  }, [image, filename, saveState, show])

  const card = (
    <div className="w-summary">
      <p className="w-kicker w-in">Your year on one page</p>
      {image ? (
        <img className="w-card-img w-pop" src={image.url} alt={`Gym Tracker Wrapped ${year} summary`} />
      ) : (
        <div className="w-card-img w-card-loading" />
      )}
      <div className="w-actions" onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
        <div className="w-actions-row">
          <button
            type="button"
            className={`w-btn primary${busy === 'share' ? ' saving' : ''}`}
            disabled={!image || busy !== null}
            onClick={() => void share()}
          >
            {busy === 'share' ? (
              <>
                <span className="w-spinner" aria-hidden="true" /> Sharing…
              </>
            ) : (
              <>
                <IconShare /> Share
              </>
            )}
          </button>
          <button
            type="button"
            className={`w-btn${saveState === 'saving' ? ' saving' : saveState === 'saved' ? ' saved' : ''}`}
            disabled={!image || busy !== null || saveState === 'saved'}
            onClick={() => void save()}
          >
            {saveState === 'saving' ? (
              <>
                <span className="w-spinner" aria-hidden="true" /> Saving…
              </>
            ) : saveState === 'saved' ? (
              <>
                <IconCheck /> Saved
              </>
            ) : (
              <>
                <IconDownload /> Save
              </>
            )}
          </button>
        </div>
        {saveState !== 'idle' && (
          <p className="w-save-status" role="status" aria-live="polite">
            {saveState === 'saving'
              ? 'Saving image — this may take a moment…'
              : saveTarget === 'gallery'
                ? 'Saved to Pictures/Gym Tracker. It may take a moment to appear in your gallery.'
                : 'Download started. It may take a moment to appear on your device.'}
          </p>
        )}
        <button type="button" className="w-btn ghost" onClick={() => setIndex(0)}>
          Watch again
        </button>
      </div>
    </div>
  )

  const slides = stats && stats.workouts > 0 ? buildSlides(stats, unit, card) : []
  const last = slides.length - 1
  const atEnd = index >= last

  // Auto-advance, paused while held and on the final slide.
  useEffect(() => {
    if (paused || atEnd || slides.length === 0) return
    const t = setTimeout(() => setIndex((i) => Math.min(last, i + 1)), SLIDE_MS)
    return () => clearTimeout(t)
  }, [index, paused, atEnd, last, slides.length])

  const close = () => navigate('/', { replace: true })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === ' ') setIndex((i) => Math.min(last, i + 1))
      else if (e.key === 'ArrowLeft') setIndex((i) => Math.max(0, i - 1))
      else if (e.key === 'Escape') navigate('/', { replace: true })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [last, navigate])

  // Tap left third = back, elsewhere = forward; holding pauses (like stories).
  const downAt = useRef(0)
  const onPointerDown = () => {
    downAt.current = Date.now()
    setPaused(true)
  }
  const onPointerUp = (e: React.PointerEvent) => {
    setPaused(false)
    if (Date.now() - downAt.current > 350) return // it was a hold, not a tap
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
    if (e.clientX - rect.left < rect.width / 3) setIndex((i) => Math.max(0, i - 1))
    else setIndex((i) => Math.min(last, i + 1))
  }

  if (!stats) return <div className="wrapped w-t-intro" />

  if (stats.workouts === 0) {
    return (
      <div className="wrapped w-t-intro">
        <button type="button" className="w-close" aria-label="Close" onClick={close}>
          <IconX />
        </button>
        <div className="w-slide">
          <div className="w-center">
            <h1 className="w-year w-pop">{year}</h1>
            <p className="w-big w-in">Nothing to wrap yet</p>
            <p className="w-text w-in">Finish your first workout and your story starts here.</p>
          </div>
        </div>
      </div>
    )
  }

  const slide = slides[Math.min(index, last)]
  return (
    <div
      className={`wrapped ${slide.theme}`}
      style={{ '--w-accent': yearAccent(year).hex } as React.CSSProperties}
      role="dialog"
      aria-label={`Wrapped ${year}`}
    >
      <div className="w-blobs" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
      <div className="w-progress" aria-hidden="true">
        {slides.map((sl, i) => (
          <span key={sl.id} className={i < index ? 'done' : i === index ? 'now' : ''}>
            <i
              key={i === index ? `${index}-run` : undefined}
              style={
                i === index
                  ? { animationDuration: `${SLIDE_MS}ms`, animationPlayState: paused ? 'paused' : 'running' }
                  : undefined
              }
            />
          </span>
        ))}
      </div>
      <button type="button" className="w-close" aria-label="Close" onClick={close}>
        <IconX />
      </button>
      <div
        className="w-slide"
        key={slide.id}
        onPointerDown={atEnd ? undefined : onPointerDown}
        onPointerUp={atEnd ? undefined : onPointerUp}
        onPointerCancel={() => setPaused(false)}
        onClick={
          atEnd
            ? (e) => {
                const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
                if (e.clientX - rect.left < rect.width / 3) setIndex((i) => Math.max(0, i - 1))
              }
            : undefined
        }
      >
        {slide.body}
      </div>
    </div>
  )
}
