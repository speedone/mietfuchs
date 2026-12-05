// Der einzige Baustein für Grafiken (#801, Entwurf 2026-12-04-wartung-design.md, E29): Balken (gruppiert oder gestapelt)
// und Linie als eigenes SVG, ohne Bibliothek. Darunter steht **immer** eine Tabelle derselben Zahlen; sie trägt die
// Aussage für Screenreader, Druck und schmale Bildschirme, die Grafik ist nur die Ansicht dazu. Farben kommen aus den
// Tokens `--chart-1` bis `--chart-4` (index.css, hell und dunkel, gedruckt hell), Schrift aus `--text`/`--muted`.
// Die Schnittstelle ist so geschnitten, dass sich dahinter später eine Bibliothek setzen ließe, ohne die Seiten zu ändern.
import { fmtEuro } from '../api'
import Table from './Table'

export type ChartSeries = { key: string; label: string; values: readonly number[] } // Werte in Cent
export type ChartKind = 'grouped' | 'stacked' | 'line'
export type ChartProps = {
  kind: ChartKind
  title: string // Beschriftung: aria-label des SVG und Überschrift der Tabelle (caption)
  categories: readonly string[] // x-Achse (z. B. Wohnungen oder Jahre)
  series: readonly ChartSeries[]
  format?: (cents: number) => string // Vorgabe fmtEuro
  categoryHeader?: string // Kopf der ersten Tabellenspalte
}

export const CHART_COLORS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)'] as const
export const colorOf = (index: number): string => CHART_COLORS[index % CHART_COLORS.length] ?? 'var(--chart-1)'

// Maße im Koordinatensystem des SVG; die Grafik skaliert über `viewBox` auf jede Breite.
export const CHART_WIDTH = 480
export const CHART_HEIGHT = 240
const PAD = { top: 12, right: 8, bottom: 28, left: 88 }
export const PLOT_HEIGHT = CHART_HEIGHT - PAD.top - PAD.bottom
const PLOT_WIDTH = CHART_WIDTH - PAD.left - PAD.right

const value = (s: ChartSeries, i: number): number => s.values[i] ?? 0

// Runde Teilstriche über den Bereich [min, max], der die Null immer enthält: Schritt 1, 2, 2,5 oder 5 mal einer
// Zehnerpotenz, etwa vier Abschnitte. Ohne Werte (alles 0) ein Bereich bis 1 €, damit die Achse nicht zusammenfällt.
export function chartTicks(min: number, max: number, count = 4): number[] {
  const lo = Math.min(0, min)
  let hi = Math.max(0, max)
  if (lo === 0 && hi === 0) hi = 100
  const raw = (hi - lo) / count
  const magnitude = 10 ** Math.floor(Math.log10(raw))
  const step = ([1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s >= raw) ?? 10 * magnitude)
  const first = Math.floor(lo / step) * step
  const last = Math.ceil(hi / step) * step
  const out: number[] = []
  for (let t = first; t <= last + step / 2; t += step) out.push(Math.round(t))
  return out
}

// Der Wertebereich je Art: gestapelt zählen die Summen der positiven und der negativen Anteile je Kategorie.
export function chartDomain(kind: ChartKind, categories: number, series: readonly ChartSeries[]): { min: number; max: number } {
  let min = 0
  let max = 0
  for (let i = 0; i < categories; i++) {
    if (kind === 'stacked') {
      const pos = series.reduce((a, s) => a + Math.max(0, value(s, i)), 0)
      const neg = series.reduce((a, s) => a + Math.min(0, value(s, i)), 0)
      max = Math.max(max, pos)
      min = Math.min(min, neg)
    } else {
      for (const s of series) {
        max = Math.max(max, value(s, i))
        min = Math.min(min, value(s, i))
      }
    }
  }
  return { min, max }
}

// Senkrechte Lage eines Werts zwischen dem untersten und obersten Teilstrich.
export const scaleY = (ticks: readonly number[]) => {
  const lo = ticks[0] ?? 0
  const hi = ticks[ticks.length - 1] ?? 1
  const span = hi - lo || 1
  return (v: number): number => PAD.top + PLOT_HEIGHT * (hi - v) / span
}

// Die Höhe eines Balkens im SVG, proportional zum Betrag (für Tests und die Zeichnung dieselbe Rechnung).
export const barHeight = (ticks: readonly number[], cents: number): number => {
  const y = scaleY(ticks)
  return Math.abs(y(0) - y(cents))
}

// Beschriftung kürzen statt überlaufen: etwa 6,5 Einheiten je Zeichen bei Schriftgröße 11.
export const fitLabel = (label: string, width: number): string => {
  const chars = Math.max(1, Math.floor(width / 6.5))
  return label.length <= chars ? label : `${label.slice(0, Math.max(1, chars - 1))}…`
}

type Rect = { key: string; series: number; category: number; x: number; y: number; w: number; h: number; cents: number }

function bars(kind: 'grouped' | 'stacked', categories: number, series: readonly ChartSeries[], ticks: readonly number[]): Rect[] {
  const y = scaleY(ticks)
  const slot = PLOT_WIDTH / Math.max(1, categories)
  const inner = slot * 0.7
  const out: Rect[] = []
  for (let i = 0; i < categories; i++) {
    const left = PAD.left + slot * i + (slot - inner) / 2
    if (kind === 'grouped') {
      const w = inner / Math.max(1, series.length)
      series.forEach((s, k) => {
        const v = value(s, i)
        out.push({ key: `${s.key}-${i}`, series: k, category: i, x: left + w * k, y: Math.min(y(0), y(v)), w, h: Math.abs(y(0) - y(v)), cents: v })
      })
    } else {
      let pos = 0
      let neg = 0
      series.forEach((s, k) => {
        const v = value(s, i)
        const base = v >= 0 ? pos : neg
        const top = base + v
        if (v >= 0) pos = top
        else neg = top
        out.push({ key: `${s.key}-${i}`, series: k, category: i, x: left, y: Math.min(y(base), y(top)), w: inner, h: Math.abs(y(base) - y(top)), cents: v })
      })
    }
  }
  return out
}

export default function Chart({ kind, title, categories, series, format = fmtEuro, categoryHeader = '' }: ChartProps) {
  const { min, max } = chartDomain(kind, categories.length, series)
  const ticks = chartTicks(min, max)
  const y = scaleY(ticks)
  const slot = PLOT_WIDTH / Math.max(1, categories.length)
  const centerX = (i: number) => PAD.left + slot * i + slot / 2
  const sums = categories.map((_, i) => series.reduce((a, s) => a + value(s, i), 0))
  const summary = `${kind === 'line' ? 'Linien' : 'Balken'} für ${series.map((s) => s.label).join(', ')} über ${categories.length} ${categories.length === 1 ? 'Eintrag' : 'Einträge'}; die Zahlen stehen in der Tabelle darunter.`

  return (
    <figure className="m-0">
      <svg role="img" aria-label={`${title}. ${summary}`} viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`} width="100%"
        preserveAspectRatio="xMidYMid meet" className="block max-w-full h-auto" fontSize={11} fontFamily="inherit">
        <title>{title}</title>
        {/* Teilstriche mit Beschriftung im deutschen Format */}
        <g shapeRendering="crispEdges">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={CHART_WIDTH - PAD.right} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeWidth={1} />
              <text data-tick={t} x={PAD.left - 6} y={y(t)} dy="0.32em" textAnchor="end" fill="var(--muted)">{format(t)}</text>
            </g>
          ))}
          <line x1={PAD.left} x2={CHART_WIDTH - PAD.right} y1={y(0)} y2={y(0)} stroke="var(--text)" strokeWidth={1} />
        </g>
        {kind === 'line'
          ? series.map((s, k) => {
            const points = categories.map((_, i) => [centerX(i), y(value(s, i))] as const)
            return (
              <g key={s.key} data-series={s.key}>
                <path d={points.map(([px, py], i) => `${i === 0 ? 'M' : 'L'}${px.toFixed(2)} ${py.toFixed(2)}`).join(' ')}
                  fill="none" stroke={colorOf(k)} strokeWidth={2} strokeLinejoin="round" />
                {points.map(([px, py], i) => (
                  <circle key={i} cx={px} cy={py} r={3.5} fill={colorOf(k)}>
                    <title>{`${s.label}, ${categories[i] ?? ''}: ${format(value(s, i))}`}</title>
                  </circle>
                ))}
              </g>
            )
          })
          : (
            <g shapeRendering="crispEdges">
              {bars(kind, categories.length, series, ticks).map((r) => (
                <rect key={r.key} data-series={series[r.series]?.key} x={r.x} y={r.y} width={r.w} height={r.h} fill={colorOf(r.series)}>
                  <title>{`${series[r.series]?.label ?? ''}, ${categories[r.category] ?? ''}: ${format(r.cents)}`}</title>
                </rect>
              ))}
            </g>
          )}
        {categories.map((c, i) => (
          <text key={i} x={centerX(i)} y={CHART_HEIGHT - PAD.bottom + 16} textAnchor="middle" fill="var(--text)">
            {fitLabel(c, slot)}
            {fitLabel(c, slot) !== c && <title>{c}</title>}
          </text>
        ))}
      </svg>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 list-none p-0 my-2 text-s" aria-label="Legende">
        {series.map((s, k) => (
          <li key={s.key} className="flex items-center gap-1">
            <svg width="12" height="12" aria-hidden="true"><rect width="12" height="12" rx="2" fill={colorOf(k)} /></svg>
            {s.label}
          </li>
        ))}
      </ul>
      <Table className="stacked">
        <caption className="text-left text-s text-muted">{title}</caption>
        <thead>
          <tr>
            <th>{categoryHeader}</th>
            {series.map((s) => <th key={s.key} className="num">{s.label}</th>)}
            {kind === 'stacked' && series.length > 1 && <th className="num">Summe</th>}
          </tr>
        </thead>
        <tbody>
          {categories.map((c, i) => (
            <tr key={i}>
              <td data-label={categoryHeader || 'Eintrag'}>{c}</td>
              {series.map((s) => <td key={s.key} className="num" data-label={s.label}>{format(value(s, i))}</td>)}
              {kind === 'stacked' && series.length > 1 && <td className="num" data-label="Summe">{format(sums[i] ?? 0)}</td>}
            </tr>
          ))}
        </tbody>
      </Table>
    </figure>
  )
}
