// „Überschuss je Objekt über die Jahre“ (#1100): was der Bericht aus der Antwort von `GET /api/tax/overview/years` macht,
// ohne DOM (surplusView.test.ts). Gerechnet wird nichts; die Zeilen kommen aus shared/surplusYears.ts (dieselben wie in der
// CSV-Datei), hier nur Texte, Diagramm und der Kopf des Blatts.
import { fmtEuro } from './api'
import { withProperty } from './property'
import { percentText, SURPLUS_ELSEWHERE, surplusRows, type SurplusRow, type SurplusScope, type SurplusYears } from '../../shared/surplusYears.ts'
import type { ChartSeries } from './components/Chart'

export const SURPLUS_PATH = '/api/tax/overview/years'

// Die Datei für den gewählten Umfang; ein Objekt mit `?property=`, alle ohne (installationsweit wie die Gesamtsicht).
export function surplusCsvPath(scope: SurplusScope): string {
  return scope.kind === 'all'
    ? `${SURPLUS_PATH}?format=csv&scope=all`
    : withProperty(`${SURPLUS_PATH}?format=csv&scope=property`, scope.propertyId)
}

// „+1.234,00 €“, „-56,00 €“; 0 ohne Vorzeichen
export const signedEuro = (cents: number): string => (cents > 0 ? `+${fmtEuro(cents)}` : fmtEuro(cents))

// Die Zeile mit ihren Texten: Veränderung als Betrag und Prozent (je eine Zeile in der Zelle, sonst ragte sie im Druck
// aus der Spalte) und Hinweis (`note`); die Zahlen bleiben in der Zeile.
export type SurplusViewRow = SurplusRow & { changeAmount: string; changePercent: string; note: string }

export function surplusViewRows(data: SurplusYears, scope: SurplusScope): SurplusViewRow[] {
  return surplusRows(data, scope).map((r) => (r.ok
    ? { ...r, changeAmount: r.change ? signedEuro(r.change.cents) : '', changePercent: r.change ? percentText(r.change.percentTenths) : '', note: [...(r.failed.length > 0 ? [`Ohne ${r.failed.join(', ')}: dort nicht berechnet.`] : []), ...(r.sums.rentElsewhereCents ? [`${SURPLUS_ELSEWHERE}.`] : [])].join(' ') }
    : { ...r, changeAmount: '', changePercent: '', note: `Nicht berechnet: ${r.error}` }))
}

// Das Diagramm: je gezeigtem Jahr Einnahmen, Werbungskosten und Überschuss nebeneinander; Jahre mit Fehler fehlen darin
// (die Tabelle nennt sie).
export function surplusChartOf(rows: readonly SurplusRow[]): { categories: string[]; series: ChartSeries[] } {
  const ok = rows.flatMap((r) => (r.ok ? [r] : []))
  return {
    categories: ok.map((r) => String(r.year)),
    series: [
      { key: 'income', label: 'Einnahmen', values: ok.map((r) => r.sums.incomeCents) },
      { key: 'deductible', label: 'Werbungskosten', values: ok.map((r) => r.sums.deductibleCents) },
      { key: 'surplus', label: 'Überschuss', values: ok.map((r) => r.sums.surplusCents) },
    ],
  }
}

export const scopeName = (data: SurplusYears, scope: SurplusScope): string =>
  scope.kind === 'all' ? 'Alle Objekte' : data.properties.find((p) => p.propertyId === scope.propertyId)?.name ?? ''

// „2021 bis 2026“, ein Jahr allein; ohne Zeile leer.
export function yearsText(rows: readonly SurplusRow[]): string {
  const first = rows[0]?.year
  const last = rows.at(-1)?.year
  if (first === undefined || last === undefined) return ''
  return first === last ? String(first) : `${first} bis ${last}`
}

// Der Kopf des Blatts: Objekt, Jahre, Stand (Tag des Drucks, TT.MM.JJJJ)
export function surplusHead(data: SurplusYears, scope: SurplusScope, rows: readonly SurplusRow[], today: string): { label: string; value: string }[] {
  const [y, m, d] = today.split('-')
  return [
    { label: scope.kind === 'all' ? 'Objekte' : 'Objekt', value: scopeName(data, scope) },
    { label: 'Jahre', value: yearsText(rows) },
    { label: 'Stand', value: `${d}.${m}.${y}` },
  ]
}

export const SURPLUS_EMPTY = 'Noch kein Jahr mit Einnahmen oder Werbungskosten. Der Bericht füllt sich, sobald Mieten oder Kosten erfasst sind.'
