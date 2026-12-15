import { formatMass } from '../achievements/achievements'
import type { WeightUnit } from '../domain/types'
import { MONTHS, PERSONAS, WEEKDAYS, yearAccent, type WrappedStats } from './wrapped'

// The shareable summary: a 1080×1920 PNG (story format) drawn on a canvas, so it looks the same everywhere.
// Editorial look: near-black ground, off-white type, one accent colour, hairline rules — no boxes, no emoji.

const W = 1080
const H = 1920
const PAD = 88
const FONT = `'Inter Variable', Inter, system-ui, sans-serif`

const C = {
  bg: '#0f0f11',
  ink: '#f4f1ea',
  muted: 'rgba(244,241,234,0.52)',
  faint: 'rgba(244,241,234,0.14)',
}

const int = new Intl.NumberFormat('en')

type Ctx = CanvasRenderingContext2D & { letterSpacing?: string }

function text(
  ctx: Ctx,
  s: string,
  x: number,
  y: number,
  o: { size: number; weight?: number; color?: string; align?: CanvasTextAlign; track?: number; max?: number },
) {
  ctx.font = `${o.weight ?? 600} ${o.size}px ${FONT}`
  ctx.fillStyle = o.color ?? C.ink
  ctx.textAlign = o.align ?? 'left'
  ctx.letterSpacing = `${o.track ?? 0}px`
  let t = s
  if (o.max && ctx.measureText(t).width > o.max) {
    while (t.length > 1 && ctx.measureText(`${t}…`).width > o.max) t = t.slice(0, -1)
    t = `${t.trimEnd()}…`
  }
  ctx.fillText(t, x, y)
  ctx.letterSpacing = '0px'
}

/** Small uppercase section label. */
const label = (ctx: Ctx, s: string, x: number, y: number, color = C.muted, align: CanvasTextAlign = 'left') =>
  text(ctx, s.toUpperCase(), x, y, { size: 24, weight: 700, color, track: 4, align })

/** Longest-first fit: one line from 34 px down to 28 px, else two lines (34 → 24 px), else three lines at 24 px, ending in an ellipsis if even that is not enough. */
function fitLines(ctx: Ctx, s: string, maxW: number, weight: number): { lines: string[]; size: number } {
  const font = (size: number) => (ctx.font = `${weight} ${size}px ${FONT}`)
  const wrap = (): string[] => {
    const lines: string[] = []
    let cur = ''
    for (const word of s.split(/\s+/)) {
      const next = cur ? `${cur} ${word}` : word
      if (cur && ctx.measureText(next).width > maxW) {
        lines.push(cur)
        cur = word
      } else cur = next
    }
    lines.push(cur)
    return lines
  }
  for (let size = 34; size >= 28; size -= 2) {
    font(size)
    if (ctx.measureText(s).width <= maxW) return { lines: [s], size }
  }
  for (let size = 34; size >= 24; size -= 2) {
    font(size)
    const lines = wrap()
    if (lines.length <= 2 && lines.every((l) => ctx.measureText(l).width <= maxW)) return { lines, size }
  }
  font(24)
  const lines = wrap()
  if (lines.length > 3) return { lines: [...lines.slice(0, 2), `${lines[2]}…`], size: 24 }
  return { lines, size: 24 }
}

const hexToRgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(',')

function rule(ctx: Ctx, y: number, x0 = PAD, x1 = W - PAD) {
  ctx.fillStyle = C.faint
  ctx.fillRect(x0, y, x1 - x0, 2)
}

export async function renderShareCard(s: WrappedStats, unit: WeightUnit): Promise<Blob> {
  try {
    await Promise.all([
      document.fonts.load(`800 100px 'Inter Variable'`),
      document.fonts.load(`600 40px 'Inter Variable'`),
    ])
  } catch {
    // fallback font is fine
  }
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d') as Ctx
  ctx.textBaseline = 'alphabetic'
  const accent = yearAccent(s.year).hex

  // Ground with one soft warm glow in the top corner.
  ctx.fillStyle = C.bg
  ctx.fillRect(0, 0, W, H)
  const g = ctx.createRadialGradient(W, 0, 0, W, 0, 900)
  g.addColorStop(0, `rgba(${hexToRgb(accent)},0.22)`)
  g.addColorStop(1, `rgba(${hexToRgb(accent)},0)`)
  ctx.fillStyle = g
  ctx.fillRect(0, 0, W, H)

  // Header
  label(ctx, 'Gym Tracker', PAD, 132, C.ink)
  label(ctx, 'Wrapped', W - PAD, 132, accent, 'right')
  rule(ctx, 164)

  // Year + persona
  text(ctx, String(s.year), PAD - 8, 400, { size: 270, weight: 800, track: -14 })
  ctx.fillStyle = accent
  ctx.beginPath()
  ctx.arc(PAD + ctx.measureText(String(s.year)).width - 4 * 14 + 22, 386, 17, 0, Math.PI * 2)
  ctx.fill()
  label(ctx, PERSONAS[s.persona].title, PAD, 470, accent)

  // Hero number
  rule(ctx, 520)
  text(ctx, int.format(s.workouts), PAD - 6, 722, { size: 200, weight: 800, track: -8 })
  label(ctx, 'Workouts', PAD, 772)
  text(ctx, `${int.format(s.activeDays)} days in the gym`, W - PAD, 772, {
    size: 30,
    weight: 600,
    color: C.muted,
    align: 'right',
  })

  // 2 × 2 stats separated by hairlines
  const cells: [string, string][] = [
    [`${int.format(Math.round(s.hours))} h`, 'Time trained'],
    [formatMass(s.volumeKg, unit), 'Total volume'],
    [int.format(s.sets), 'Sets'],
    [`${s.longestWeekStreak} ${s.longestWeekStreak === 1 ? 'week' : 'weeks'}`, 'Longest streak'],
  ]
  const colW = (W - PAD * 2) / 2
  const gridTop = 820
  const rowH = 160
  rule(ctx, gridTop)
  cells.forEach(([value, name], i) => {
    const col = i % 2
    const row = Math.floor(i / 2)
    const x = PAD + col * colW + (col ? 40 : 0)
    const y = gridTop + row * rowH
    text(ctx, value, x, y + 92, { size: 66, weight: 800, track: -2, max: colW - 60 })
    label(ctx, name, x, y + 134)
    if (row === 0) rule(ctx, gridTop + rowH)
  })
  ctx.fillStyle = C.faint
  ctx.fillRect(PAD + colW, gridTop + 30, 2, rowH * 2 - 60)
  rule(ctx, gridTop + rowH * 2)

  // Top exercises
  let y = gridTop + rowH * 2 + 70
  label(ctx, 'Top exercises', PAD, y)
  s.topExercises.slice(0, 3).forEach((e, i) => {
    y += 72
    text(ctx, String(i + 1).padStart(2, '0'), PAD, y, { size: 30, weight: 700, color: i === 0 ? accent : C.muted })
    text(ctx, e.name, PAD + 70, y, { size: 40, weight: 700, max: W - PAD * 2 - 260 })
    text(ctx, `${e.count} sets`, W - PAD, y, { size: 30, weight: 600, color: C.muted, align: 'right' })
  })

  // Workouts per month
  y += 80
  label(ctx, 'Workouts per month', PAD, y)
  label(ctx, `Peak · ${MONTHS[s.bestMonth]}`, W - PAD, y, accent, 'right')
  const chartTop = y + 30
  const chartH = 120
  const max = Math.max(1, ...s.months)
  const slot = (W - PAD * 2) / 12
  const bar = slot * 0.42
  s.months.forEach((n, i) => {
    const h = Math.max(4, (n / max) * chartH)
    const x = PAD + i * slot + (slot - bar) / 2
    ctx.fillStyle = i === s.bestMonth ? accent : 'rgba(244,241,234,0.28)'
    ctx.fillRect(x, chartTop + chartH - h, bar, h)
    text(ctx, MONTHS[i][0], x + bar / 2, chartTop + chartH + 36, {
      size: 22,
      weight: 600,
      color: C.muted,
      align: 'center',
    })
  })

  // Footer facts in three columns
  const factsTop = chartTop + chartH + 74
  rule(ctx, factsTop)
  const facts: [string, string][] = [
    ['Heaviest set', s.heaviest ? formatMass(s.heaviest.kg, unit) : '–'],
    ['Favourite day', WEEKDAYS[s.favoriteWeekday].replace(/s$/, '')],
    ['Home gym', s.topLocation?.name ?? '–'],
  ]
  // Columns sized by content: the gym name is the longest value and may shrink or wrap to a second line.
  const widths = [0.29, 0.29, 0.42].map((f) => f * (W - PAD * 2))
  let fx = PAD
  facts.forEach(([name, value], i) => {
    const colW = widths[i] - 24
    label(ctx, name, fx, factsTop + 56)
    const { lines, size } = fitLines(ctx, value, colW, 700)
    lines.forEach((line, n) =>
      text(ctx, line, fx, factsTop + 104 + n * Math.round(size * (lines.length > 2 ? 1.1 : 1.18)), {
        size,
        weight: 700,
        max: colW,
      }),
    )
    fx += widths[i]
  })

  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not render image'))), 'image/png'),
  )
}
