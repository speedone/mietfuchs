// Bericht „Instandhaltung je Objekt“ (#1110, Seite „Berichte“, Entwurf
// docs/superpowers/specs/2026-12-21-auswertungen-design.md): je Kalenderjahr und je Wohnung (dazu „Ganzes Haus“) die
// Erhaltung aus „Kosten je Wohnung“, aufgeschlüsselt nach den Arbeiten aus „Ausstattung & Wartung“, dazu das Mittel der
// letzten vollen Jahre je m². Gerechnet wird im Server (server/src/maintenanceHistory.ts); hier stehen die Form der
// Antwort und was Route, Seitenfenster und CSV gleich nennen müssen.
import type { WorkKind } from './types.ts'
import { WORK_KIND_LABELS } from './works.ts'
import { fileNamePart } from './exportNames.ts'

// Eine Einheit der Tabelle: jede Wohnung des Objekts, zuletzt „Ganzes Haus“ (`unitId` null). Fläche heute (Wohnungen haben
// kein Datum, ab dem es sie gibt): ein Zimmer mit seiner eigenen, eine Wohnung mit Zimmern ohne deren Fläche (die Kosten
// eines Zimmers stehen in seiner Zeile), „Ganzes Haus“ die Fläche aller Wohnungen samt Zimmern; die Zeilen ergeben so
// zusammen das Haus.
export type MaintenanceRow = { unitId: string | null; name: string; areaM2: number }

export type MaintenanceWork = { id: string; doneOn: string; kind: WorkKind; contractor: string | null; description: string | null }
export type MaintenanceItem = { costItemId: string; description: string; category: string; vendor: string | null; amountCents: number }
// Die Positionen einer Einheit mit denselben Arbeiten; `works` leer heißt: ohne eingetragene Arbeit. Eine Position, die
// auf mehrere Arbeiten verweist, steht genau einmal (in der Gruppe dieser Arbeiten).
export type MaintenanceGroup = { unitId: string | null; works: MaintenanceWork[]; items: MaintenanceItem[]; amountCents: number }
// Eine Arbeit (Wartung, Reparatur, Erneuerung, Einbau) ohne Betrag in dieser Auswertung, im Jahr ihres Tags:
// `noCostItem` ohne verknüpfte Kostenposition, `running` nur mit Positionen der Betriebskosten (etwa eine umlagefähige
// Wartung), `otherYear` mit Erhaltung, die in keinem gerechneten Jahr steht (bezahlt außerhalb oder das Jahr mit Fehler).
export type MaintenanceUnpricedReason = 'noCostItem' | 'running' | 'otherYear'
export type MaintenanceUnpriced = { unitId: string | null; work: MaintenanceWork; reason: MaintenanceUnpricedReason }

// Abgleich mit der Steuer (Werbungskosten der Kostenarten „Nicht umlagefähig“ und „Entnahme Erhaltungsrücklage“):
// `amountCents` gleicht der Erhaltung, abziehbar = Betrag − privat − unentgeltlich − in Folgejahre verteilt + aus Vorjahren.
export type MaintenanceTax = {
  amountCents: number
  privateCents: number
  gratuitousCents: number
  deferredOutCents: number
  carriedInCents: number
  deductibleCents: number
}

export type MaintenanceYear =
  | {
    year: number
    ok: true
    // Je Einheit in der Reihenfolge von `rows`
    cells: number[]
    totalCents: number
    fromWorksCents: number
    groups: MaintenanceGroup[]
    unpriced: MaintenanceUnpriced[]
    // `null` nur in einer gefilterten Sicht (#1144): Die Werbungskosten gibt es nur für das ganze Objekt
    tax: MaintenanceTax | null
  }
  | { year: number; ok: false; error: string; unpriced: MaintenanceUnpriced[] }

// Das Mittel über die letzten `MAINTENANCE_AVERAGE_YEARS` Kalenderjahre vor dem laufenden (ab dem ersten gezeigten), je
// Einheit und gesamt, je Jahr und je m² und Jahr; `null` je m² ohne Fläche. Ein Jahr darin, das sich nicht rechnen ließ,
// zählt nicht und steht in `skipped` (es wird nicht durch ein älteres ersetzt). Ist das Objekt archiviert (etwa verkauft),
// endet das Fenster mit dem Jahr der Archivierung (`endedIn`); spätere Jahre zählen nicht als 0. Ebenso beginnt es nicht vor dem
// Jahr des Eigentumsübergangs (`startedIn`, nur gesetzt, wenn er das Fenster verkürzt).
export type MaintenanceAverage = {
  fromYear: number
  toYear: number
  years: number
  skipped: number[]
  endedIn: number | null
  startedIn?: number
  cells: { avgCents: number; perM2Cents: number | null }[]
  total: { avgCents: number; perM2Cents: number | null }
}

export type MaintenanceHistory = {
  propertyId: string
  propertyName: string
  // Das laufende Jahr, bis zu dem gezeigt wird
  toYear: number
  // Gesetzt, wenn ältere Jahre wegen der Obergrenze fehlen: das erste gezeigte Jahr
  cappedFrom: number | null
  areaM2: number
  // Jahr des Eigentumsübergangs und der Archivierung, soweit angegeben: Grenzen des Mittels
  ownedFrom?: number
  endedIn?: number
  rows: MaintenanceRow[]
  // Aufsteigend, ab dem ersten Jahr mit Erhaltung oder Arbeit
  years: MaintenanceYear[]
  average: MaintenanceAverage | null
}

export const perM2 = (cents: number, area: number): number | null => (area > 0 ? Math.round(cents / area) : null)

// Das Mittel über die letzten `MAINTENANCE_AVERAGE_YEARS` Kalenderjahre vor dem laufenden, ab dem ersten Jahr des Objekts und
// höchstens bis zum Jahr der Archivierung; Jahre mit Fehler darin zählen nicht und werden genannt. `range` (#1144): stattdessen
// die gewählten vollen Jahre. In shared/, weil die Seite „Berichte“ es für gewählte Jahre und gefilterte Zeilen neu bildet, immer
// aus den addierten Jahren und nie aus gerundeten Mitteln.
export function averageOf(h: Pick<MaintenanceHistory, 'years' | 'rows' | 'areaM2' | 'toYear' | 'ownedFrom' | 'endedIn'>, range: { from: number; to: number } | null = null): MaintenanceAverage | null {
  const firstShown = h.years[0]?.year
  if (firstShown === undefined) return null
  const endedIn = h.endedIn ?? null
  const last = Math.min(h.toYear - 1, endedIn ?? h.toYear - 1, range?.to ?? h.toYear - 1)
  const start = Math.max(firstShown, range?.from ?? h.toYear - MAINTENANCE_AVERAGE_YEARS)
  const from = Math.max(start, h.ownedFrom ?? start)
  const window = h.years.filter((y) => y.year >= from && y.year <= last)
  const full = window.filter((y): y is Extract<MaintenanceYear, { ok: true }> => y.ok)
  const [firstYear, lastYear] = [window[0], window[window.length - 1]]
  if (full.length === 0 || !firstYear || !lastYear) return null
  const n = full.length
  const mean = (sum: number, area: number) => ({ avgCents: Math.round(sum / n), perM2Cents: perM2(sum / n, area) })
  return {
    fromYear: firstYear.year, toYear: lastYear.year, years: n,
    skipped: window.filter((y) => !y.ok).map((y) => y.year), endedIn: endedIn !== null && endedIn < h.toYear ? endedIn : null, ...(from > start ? { startedIn: from } : {}),
    cells: h.rows.map((row, i) => mean(full.reduce((a, y) => a + (y.cells[i] ?? 0), 0), row.areaM2)),
    total: mean(full.reduce((a, y) => a + y.totalCents, 0), h.areaM2),
  }
}

// Der Satz zum Abgleich mit der Steuer (Fenster und CSV); leer, wenn beide gleich sind
export function taxNote(tax: MaintenanceTax, fmt: (cents: number) => string): string {
  if (tax.deductibleCents === tax.amountCents) return ''
  const parts = [
    tax.privateCents !== 0 ? `${fmt(tax.privateCents)} selbst genutzt` : '',
    tax.gratuitousCents !== 0 ? `${fmt(tax.gratuitousCents)} unentgeltlich (verbilligte Vermietung)` : '',
    tax.deferredOutCents !== 0 ? `${fmt(tax.deferredOutCents)} nach § 82b EStDV in Folgejahre verteilt` : '',
    tax.carriedInCents !== 0 ? `${fmt(tax.carriedInCents)} verteilt aus Vorjahren dazu` : '',
  ].filter((p) => p !== '')
  return `Werbungskosten ${fmt(tax.deductibleCents)}: ${parts.join(', ')}.`
}

// Eine Arbeit in Worten: „Reparatur am 03.05.2024 Firma Muster“ (Fenster und CSV)
export function workLabel(w: Pick<MaintenanceWork, 'kind' | 'doneOn' | 'contractor'>): string {
  const day = `${w.doneOn.slice(8, 10)}.${w.doneOn.slice(5, 7)}.${w.doneOn.slice(0, 4)}`
  return [`${WORK_KIND_LABELS[w.kind]} am ${day}`, w.contractor?.trim() ?? ''].filter((t) => t !== '').join(' ')
}

export const MAINTENANCE_AVERAGE_YEARS = 5
export const MAINTENANCE_MAX_YEARS = 30

// „Nicht umlagefähig“ hat kein Merkmal, das Verwaltung oder Zinsen von Erhaltung trennt (dieselbe Kostenart, dieselbe Gruppe
// der Anlage V, eine Arbeit ist freiwillig): Gezählt wird alles, das Mittel ist deshalb eine Obergrenze.
export const MAINTENANCE_NOTE = 'Gezählt werden die nicht umlagefähigen Kosten und Entnahmen aus der Erhaltungsrücklage im Jahr der Zahlung, wie in „Kosten je Wohnung“ und der Steuer, auch Verwaltung und Zinsen. Je m² mit der heutigen Fläche aller Einheiten des Objekts, anders als „Betriebskosten je m² im Verlauf“, das je Zeitraum die Fläche der Abrechnung nimmt. Das Mittel je m² ist deshalb eine Obergrenze, keine Empfehlung für die Höhe einer Rücklage. Eine als Betriebskosten gebuchte Wartung steht ohne Betrag.'

export const UNPRICED_LABELS: Record<MaintenanceUnpricedReason, string> = {
  noCostItem: 'ohne Kostenposition',
  running: 'Kosten unter Betriebskosten',
  otherYear: 'Kosten in keinem gerechneten Jahr',
}

// Der Name der CSV-Datei wie die übrigen klein mit Bindestrichen (Integrationsdurchsicht 0.28)
export const maintenanceFilename = (propertyName: string): string => `instandhaltung-${fileNamePart(propertyName, 'objekt')}.csv`
