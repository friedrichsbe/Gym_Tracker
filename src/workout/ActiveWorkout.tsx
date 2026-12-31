import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { RecordsList } from '../analytics/RecordsList'
import { CardioSection } from '../cardio/CardioSection'
import { isRunning, loadCardio } from '../cardio/cardioService'
import { addExerciseToDayType, fitsDay } from '../daytypes/dayTypeService'
import { db } from '../data/db'
import { ExercisePicker } from '../exercises/ExercisePicker'
import { LocationPicker } from '../locations/LocationPicker'
import { useNow } from '../data/hooks'
import { instant } from '../domain/time'
import { formatDuration, formatDurationShort, formatVolume } from '../ui/format'
import { IconDumbbell, IconPin, IconPlus } from '../ui/icons'
import { Sheet } from '../ui/Sheet'
import { useToast } from '../ui/toastContext'
import { ExerciseCard } from './ExerciseCard'
import { RestTimerBar } from './RestTimerBar'
import { stopRest } from './restTimer'
import { SupersetFrame } from './SupersetFrame'
import { SupersetMenu } from './SupersetMenu'
import { moveBlockNext, supersetLetter, supersetNextMember, supersetRoundProgress, toBlocks } from './supersets'
import {
  addExercise,
  changeSessionLocation,
  discardWorkout,
  finishWorkout,
  loadSessionView,
  summarizeSession,
  type WorkoutExerciseView,
  type WorkoutSummary,
} from './workoutService'

export function ActiveWorkout({ sessionId }: { sessionId: string }) {
  const { guard, show } = useToast()
  const navigate = useNavigate()
  const data = useLiveQuery(() => loadSessionView(sessionId), [sessionId])
  const dayTypeId = data?.session.dayTypeId ?? null
  const routineId = data?.session.routineId ?? null
  const day =
    useLiveQuery(async () => (dayTypeId ? ((await db.dayTypes.get(dayTypeId)) ?? null) : null), [dayTypeId]) ?? null
  const routineExerciseIds = useLiveQuery(
    async () =>
      routineId
        ? (await db.routineExercises.where('routineId').equals(routineId).toArray()).map((r) => r.exerciseId)
        : [],
    [routineId],
  )
  const cardio = useLiveQuery(() => loadCardio(sessionId), [sessionId]) ?? []
  const extraFitIds = useMemo(() => new Set(routineExerciseIds ?? []), [routineExerciseIds])
  const now = useNow()
  const [pickingExercise, setPickingExercise] = useState(false)
  const [pickingLocation, setPickingLocation] = useState(false)
  const [finishing, setFinishing] = useState(false)

  // Coming back to a running workout (e.g. via the Workout tab): jump to the current exercise, once per visit.
  // Before the first completed set the top of the page is the right place, so nothing scrolls then.
  const scrolled = useRef(false)
  const loaded = !!data
  const anyLogged = !!data?.exercises.some((e) => e.sets.some((s) => s.isCompleted))
  useEffect(() => {
    if (!loaded || scrolled.current) return
    scrolled.current = true
    if (!anyLogged) return
    document.querySelector('.exercise.current')?.scrollIntoView({ block: 'start' })
  }, [loaded, anyLogged])

  if (!data) return null
  const { session, exercises } = data
  const logged = exercises.some((e) => e.sets.some((s) => s.isCompleted))
  const locationName = data.location?.name ?? session.locationNameSnapshot
  const blocks = toBlocks(exercises, (e) => e.we.supersetGroupId)
  const currentId = currentExerciseId(blocks)
  const inMidSuperset = blocks.some(
    (block) =>
      block.length > 1 &&
      supersetRoundProgress(
        block,
        (m) => m.we.status,
        (m) => m.sets,
      ).midRound,
  )

  return (
    <>
      <div className="workout-bar">
        <span className="elapsed" aria-label="Elapsed time">
          <span className="l" aria-hidden="true">
            <i className="live-dot" />
            Live
          </span>
          <span className="v num">{formatDuration((now - instant(session.startedAt)) / 1000)}</span>
        </span>
        <button
          type="button"
          className={`chip grow ${locationName ? '' : 'warn'}`}
          onClick={() => setPickingLocation(true)}
          aria-label={`Location: ${locationName ?? 'not set'}. Change`}
        >
          <IconPin />
          <span>{locationName ?? 'Location not set'}</span>
        </button>
        <button type="button" className="btn primary" onClick={() => setFinishing(true)}>
          Finish
        </button>
        <RestTimerBar hideManualStart={inMidSuperset} />
      </div>

      <div className="page-title">
        <span className="overline">
          {session.routineNameSnapshot ? `Preset · ${session.routineNameSnapshot}` : 'Workout'}
        </span>
        <h1>{session.dayTypeNameSnapshot ? `${session.dayTypeNameSnapshot} day` : 'Free workout'}</h1>
      </div>

      <PartDivider label="Cardio before" />
      <CardioSection sessionId={session.id} slot="start" entries={cardio} canAdd={!logged} />

      <PartDivider label="Strength" />

      {exercises.length === 0 && (
        <div className="empty card">
          <span className="empty-icon">
            <IconDumbbell />
          </span>
          <p className="empty-title">No exercises yet</p>
          <p>Add your first exercise to start logging.</p>
        </div>
      )}

      {blocks.map((block, bi) => {
        const inSuperset = block.length > 1
        const started = (v: WorkoutExerciseView) => v.sets.some((s) => s.isCompleted)
        // "Do next" would change something: for a member inside its superset, otherwise in the whole workout.
        const movesOnDoNext = (
          list: WorkoutExerciseView[],
          i: number,
          groupOf: (v: WorkoutExerciseView) => string | null | undefined,
        ) => moveBlockNext(list, i, groupOf, started).some((v, j) => v !== list[j])
        const blockMovesOnDoNext = movesOnDoNext(exercises, exercises.indexOf(block[0]), (v) => v.we.supersetGroupId)
        const round = inSuperset
          ? supersetRoundProgress(
              block,
              (m) => m.we.status,
              (m) => m.sets,
            )
          : null
        const roundLabel =
          round && round.total > 0
            ? round.completed >= round.total
              ? `${round.total} ${round.total === 1 ? 'round' : 'rounds'} done`
              : `Round ${round.current} / ${round.total}`
            : undefined
        const cards = block.map((view, mi) => {
          const i = exercises.indexOf(view)
          const next = exercises[i + 1]
          const gid = view.we.supersetGroupId ?? null
          return (
            <ExerciseCard
              key={view.we.id}
              view={view}
              sessionId={session.id}
              locationId={session.locationId}
              // Inside a superset, an exercise only moves among the other members; the frame moves the whole superset.
              isFirst={inSuperset ? mi === 0 : bi === 0}
              isLast={inSuperset ? mi === block.length - 1 : bi === blocks.length - 1}
              inSuperset={inSuperset}
              orderBadge={inSuperset ? undefined : String(bi + 1)}
              supersetBadge={inSuperset ? `${bi + 1}${supersetLetter(mi)}` : undefined}
              isCurrent={view.we.id === currentId}
              canLinkNext={!!next && (gid === null || next.we.supersetGroupId !== gid)}
              canDoNext={inSuperset ? movesOnDoNext(block, mi, () => null) : blockMovesOnDoNext}
              day={day}
              extraFitIds={extraFitIds}
            />
          )
        })
        return inSuperset ? (
          <SupersetFrame
            key={block[0].we.id}
            size={block.length}
            meta={roundLabel}
            menu={
              <SupersetMenu
                block={block}
                isFirst={bi === 0}
                isLast={bi === blocks.length - 1}
                canDoNext={blockMovesOnDoNext}
                day={day}
                extraFitIds={extraFitIds}
              />
            }
          >
            {cards}
          </SupersetFrame>
        ) : (
          cards
        )
      })}

      <button type="button" className="btn block dashed big" onClick={() => setPickingExercise(true)}>
        <IconPlus />
        Add exercise
      </button>

      <PartDivider label="Cardio after" />
      <CardioSection sessionId={session.id} slot="end" entries={cardio} />

      <ExercisePicker
        open={pickingExercise}
        mode="add"
        day={day}
        extraFitIds={extraFitIds}
        onClose={() => setPickingExercise(false)}
        onPick={(exercise) =>
          void guard(async () => {
            await addExercise({ sessionId: session.id, exerciseId: exercise.id })
            if (day && !fitsDay(exercise, day, extraFitIds)) {
              show(`${exercise.name} is outside ${day.name} day`, {
                actionLabel: `Count as ${day.name}`,
                onAction: () => void guard(() => addExerciseToDayType(day.id, exercise.id)),
              })
            }
          })
        }
      />

      <LocationPicker
        open={pickingLocation}
        currentId={session.locationId}
        askScope
        hasLoggedSets={logged}
        onClose={() => setPickingLocation(false)}
        onSelect={(locationId, scope) =>
          void guard(() => changeSessionLocation({ sessionId: session.id, locationId, scope }))
        }
      />

      <FinishSheet
        open={finishing}
        sessionId={session.id}
        cardioRunning={cardio.some(isRunning)}
        onClose={() => setFinishing(false)}
        onFinish={async (notes) => {
          const summary = await guard(() => finishWorkout({ sessionId: session.id, notes }))
          if (summary) {
            stopRest()
            show(`Workout saved · ${summary.completedSets} sets`)
            navigate(`/history/${session.id}`, { state: { justFinished: true } })
          }
        }}
        onDiscard={async () => {
          await guard(() => discardWorkout(session.id))
          stopRest()
          show('Workout discarded')
        }}
      />
    </>
  )
}

/**
 * The exercise being worked on: finds the block containing the most recently completed set.
 * - Inside a superset, focus immediately advances to the next member in the round (A -> B -> A -> B …).
 * - Outside a superset, stays on that exercise while it still has open sets.
 * - Once the block is finished, moves to the next unskipped block. Before the first set, the first unskipped exercise.
 */
function currentExerciseId(blocks: WorkoutExerciseView[][]): string | null {
  const openBlocks = blocks
    .map((b) => ({ all: b, open: b.filter((e) => e.we.status !== 'skipped') }))
    .filter((b) => b.open.length > 0)
  if (openBlocks.length === 0) return null

  let lastBlockIdx = -1
  let lastAt = ''
  openBlocks.forEach((b, bi) => {
    for (const e of b.open) {
      for (const s of e.sets) {
        if (s.isCompleted && (s.performedAt ?? '') >= lastAt) {
          lastAt = s.performedAt ?? ''
          lastBlockIdx = bi
        }
      }
    }
  })

  if (lastBlockIdx === -1) {
    const first = openBlocks[0]
    if (first.open.length > 1) {
      return (
        supersetNextMember(
          first.open,
          (m) => m.we.status,
          (m) => m.sets,
        )?.we.id ?? first.open[0].we.id
      )
    }
    return first.open[0].we.id
  }

  const last = openBlocks[lastBlockIdx]
  if (last.open.length > 1) {
    const next = supersetNextMember(
      last.open,
      (m) => m.we.status,
      (m) => m.sets,
    )
    if (next) return next.we.id
  } else if (last.open[0].sets.some((s) => !s.isCompleted)) {
    return last.open[0].we.id
  }

  const following = openBlocks[lastBlockIdx + 1]
  if (!following) return last.open[last.open.length - 1].we.id
  if (following.open.length > 1) {
    return (
      supersetNextMember(
        following.open,
        (m) => m.we.status,
        (m) => m.sets,
      )?.we.id ?? following.open[0].we.id
    )
  }
  return following.open[0].we.id
}

function FinishSheet(props: {
  open: boolean
  sessionId: string
  cardioRunning: boolean
  onClose: () => void
  onFinish: (notes: string) => Promise<void>
  onDiscard: () => Promise<void>
}) {
  const { open, sessionId, cardioRunning, onClose, onFinish, onDiscard } = props
  const [notes, setNotes] = useState('')
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const summary: WorkoutSummary | undefined = useLiveQuery(
    () => (open ? summarizeSession(sessionId) : undefined),
    [open, sessionId],
  )
  const empty = summary && summary.completedSets === 0 && summary.cardioCount === 0

  return (
    <Sheet open={open} title={empty ? 'Nothing logged yet' : 'Finish workout?'} onClose={onClose}>
      {summary && !empty && (
        <div className="summary-grid">
          <div className="metric">
            <div className="v num">{summary.completedSets}</div>
            <div className="l">sets completed</div>
          </div>
          <div className="metric">
            <div className="v num">{summary.exercisesDone}</div>
            <div className="l">
              exercises{summary.exercisesSkipped ? ` (${summary.exercisesSkipped} not done)` : ''}
            </div>
          </div>
          <div className="metric">
            <div className="v num">{formatVolume(summary.volume)}</div>
            <div className="l">volume (load × reps)</div>
          </div>
          <div className="metric">
            <div className="v num">{summary.workingSets}</div>
            <div className="l">working sets</div>
          </div>
        </div>
      )}
      {summary && !empty && summary.cardioCount > 0 && (
        <p className="secondary small">
          Cardio: {summary.cardioCount} {summary.cardioCount === 1 ? 'block' : 'blocks'} ·{' '}
          {formatDurationShort(summary.cardioSeconds)}
          {cardioRunning ? ' (the running timer stops when you save)' : ''}
        </p>
      )}
      {!empty && <RecordsList sessionId={sessionId} active={open} />}
      {summary && !empty && summary.exercisesSkipped > 0 && (
        <p className="hint">Exercises without completed sets are saved as skipped; unfilled sets are dropped.</p>
      )}
      {empty && <p className="secondary">There are no completed sets. You can keep going or discard this workout.</p>}

      {!empty && (
        <div className="field">
          <label htmlFor="notes">Notes (optional)</label>
          <textarea id="notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
      )}

      {!empty && (
        <button
          type="button"
          className="btn primary big"
          onClick={async () => {
            await onFinish(notes)
            onClose()
          }}
        >
          Save workout
        </button>
      )}
      <button type="button" className="btn block" onClick={onClose}>
        Keep going
      </button>

      {!confirmDiscard ? (
        <button type="button" className="btn ghost block" onClick={() => setConfirmDiscard(true)}>
          Discard workout…
        </button>
      ) : (
        <div className="banner error stack">
          <p>Discard this workout? It will be hidden from your history.</p>
          <button
            type="button"
            className="btn danger solid block"
            onClick={async () => {
              await onDiscard()
              setConfirmDiscard(false)
              onClose()
            }}
          >
            Yes, discard
          </button>
        </div>
      )}
    </Sheet>
  )
}

/** Thin labelled rule between the parts of a workout: cardio before, strength, cardio after. */
function PartDivider({ label }: { label: string }) {
  return (
    <div className="part-divider" role="separator" aria-label={label}>
      <span>{label}</span>
    </div>
  )
}
