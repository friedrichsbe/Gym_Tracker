import { formatMass } from '../achievements/achievements'
import type { WeightUnit } from '../domain/types'
import { MONTHS, PERSONAS, WEEKDAYS, type WrappedStats } from './wrapped'

// The shareable summary: a 1080×1920 PNG (story format) drawn on a canvas, so it looks the same everywhere.

const W = 1080
const H = 1920
const FONT = `'Inter Variable', Inter, system-ui, sans-serif`
const int = new Intl.NumberFormat('en')

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text
  let t = text
  while (t.length > 1 && ctx.measureText(`${t}…`).width > maxWidth) t = t.slice(0, -1)
  return `${t.trimEnd()}…`
}

function glow(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r)
  g.addColorStop(0, color)
  g.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, W, H)
}

export async function renderShareCard(s: WrappedStats, unit: WeightUnit): Promise<Blob> {
  try {
    await document.fonts.load(`900 100px 'Inter Variable'`)
  } catch {
    // fallback font is fine
  }
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')!

  // Background: deep night with coloured glows.
  const bg = ctx.createLinearGradient(0, 0, W, H)
  bg.addColorStop(0, '#1a0b2e')
  bg.addColorStop(0.55, '#120a1f')
  bg.addColorStop(1, '#05040a')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, W, H)
  glow(ctx, 900, 180, 620, 'rgba(255,94,58,0.55)')
  glow(ctx, 120, 820, 560, 'rgba(155,81,224,0.45)')
  glow(ctx, 880, 1700, 600, 'rgba(30,215,96,0.30)')

  const pad = 80
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = 'rgba(255,255,255,0.75)'
  ctx.font = `700 34px ${FONT}`
  ctx.fillText('GYM TRACKER · WRAPPED', pad, 140)

  ctx.fillStyle = '#ffffff'
  ctx.font = `900 260px ${FONT}`
  const yearGrad = ctx.createLinearGradient(pad, 200, pad + 700, 400)
  yearGrad.addColorStop(0, '#ffb347')
  yearGrad.addColorStop(0.5, '#ff5e3a')
  yearGrad.addColorStop(1, '#ff2d95')
  ctx.fillStyle = yearGrad
  ctx.fillText(String(s.year), pad - 10, 380)

  const persona = PERSONAS[s.persona]
  ctx.fillStyle = '#ffffff'
  ctx.font = `800 52px ${FONT}`
  ctx.fillText(`${persona.emoji}  ${persona.title}`, pad, 470)

  // Stat tiles, 2 × 3.
  const tiles: [string, string][] = [
    [int.format(s.workouts), 'workouts'],
    [`${int.format(Math.round(s.hours))} h`, 'trained'],
    [formatMass(s.volumeKg, unit), 'moved'],
    [int.format(s.sets), 'sets'],
    [`${s.longestWeekStreak} wk`, 'best streak'],
    [int.format(s.activeDays), 'gym days'],
  ]
  const gap = 28
  const tw = (W - pad * 2 - gap) / 2
  const th = 160
  tiles.forEach(([value, label], i) => {
    const x = pad + (i % 2) * (tw + gap)
    const y = 540 + Math.floor(i / 2) * (th + gap)
    roundRect(ctx, x, y, tw, th, 36)
    ctx.fillStyle = 'rgba(255,255,255,0.08)'
    ctx.fill()
    ctx.strokeStyle = 'rgba(255,255,255,0.12)'
    ctx.lineWidth = 2
    ctx.stroke()
    ctx.fillStyle = '#ffffff'
    ctx.font = `900 76px ${FONT}`
    ctx.fillText(fitText(ctx, value, tw - 70), x + 36, y + 92)
    ctx.fillStyle = 'rgba(255,255,255,0.65)'
    ctx.font = `600 32px ${FONT}`
    ctx.fillText(label, x + 36, y + 136)
  })

  // Top exercises.
  let y = 540 + 3 * (th + gap) + 50
  ctx.fillStyle = 'rgba(255,255,255,0.75)'
  ctx.font = `700 30px ${FONT}`
  ctx.fillText('TOP EXERCISES', pad, y)
  y += 24
  s.topExercises.slice(0, 3).forEach((e, i) => {
    y += 66
    ctx.fillStyle = i === 0 ? '#1ed760' : 'rgba(255,255,255,0.5)'
    ctx.font = `900 54px ${FONT}`
    ctx.fillText(String(i + 1), pad, y)
    ctx.fillStyle = '#ffffff'
    ctx.font = `700 48px ${FONT}`
    ctx.fillText(fitText(ctx, e.name, W - pad * 2 - 260), pad + 70, y)
    ctx.fillStyle = 'rgba(255,255,255,0.6)'
    ctx.font = `600 34px ${FONT}`
    const c = `${e.count} sets`
    ctx.fillText(c, W - pad - ctx.measureText(c).width, y)
  })

  // Months bar chart.
  y += 70
  ctx.fillStyle = 'rgba(255,255,255,0.75)'
  ctx.font = `700 30px ${FONT}`
  ctx.fillText('WORKOUTS PER MONTH', pad, y)
  const chartTop = y + 30
  const chartH = 150
  const max = Math.max(1, ...s.months)
  const bw = (W - pad * 2) / 12
  s.months.forEach((n, i) => {
    const h = Math.max(6, (n / max) * chartH)
    const x = pad + i * bw + 8
    roundRect(ctx, x, chartTop + chartH - h, bw - 16, h, 10)
    ctx.fillStyle = i === s.bestMonth ? '#1ed760' : 'rgba(255,255,255,0.28)'
    ctx.fill()
    ctx.fillStyle = 'rgba(255,255,255,0.6)'
    ctx.font = `600 24px ${FONT}`
    const m = MONTHS[i][0]
    ctx.fillText(m, x + (bw - 16 - ctx.measureText(m).width) / 2, chartTop + chartH + 38)
  })

  // Footer facts.
  y = chartTop + chartH + 95
  const facts = [
    s.heaviest ? `🏋️ Heaviest: ${s.heaviest.name} · ${formatMass(s.heaviest.kg, unit)}` : null,
    `📅 Favourite day: ${WEEKDAYS[s.favoriteWeekday]}`,
    s.topLocation ? `📍 Home gym: ${s.topLocation.name}` : null,
  ].filter((f): f is string => !!f)
  ctx.font = `600 36px ${FONT}`
  for (const f of facts) {
    ctx.fillStyle = 'rgba(255,255,255,0.85)'
    ctx.fillText(fitText(ctx, f, W - pad * 2), pad, y)
    y += 54
  }

  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not render image'))), 'image/png'),
  )
}
