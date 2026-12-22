// Bericht „Betriebskosten je m² im Verlauf“ (#1101, Entwurf docs/superpowers/specs/2026-12-21-auswertungen-design.md):
// je Abrechnungszeitraum eines Objekts die Kosten der Abrechnung je Kostenart, die Betriebskosten je m² der Verteilbasis
// nach Wohnfläche und die Veränderung zum vorigen Zeitraum. Der Server rechnet die Zeiträume (server/src/costPerArea.ts),
// Ansicht und CSV nehmen von hier dieselbe Regel für die Veränderung und dieselben Sätze.

import { CATEGORIES } from './categories.ts'
import { compareName } from './compareName.ts'
import { periodMismatch, type PeriodMismatch } from './period.ts'

// Teil der Kosten: umlagefähige Betriebskosten (in €/m²), Heizung und Warmwasser (nach HeizkostenV verteilt, oft mit
// eigener Fläche, deshalb ohne €/m²), nicht umlagefähig (Rücklage, „Nicht umlagefähig“; keine Betriebskosten). `balance` ist
// keine Kostenart: Ergeben die Anteile je Kostenart nicht die Gesamtkosten (ein Stand, der die Regel verletzt), steht der
// Unterschied dort, zählt in die Gesamtkosten und in keine Summe eines Teils (Durchsicht #1101, 1).
export type CostPerAreaGroup = 'operating' | 'heating' | 'notAllocable' | 'balance'
export type CostPerAreaCategory = { category: string; group: CostPerAreaGroup; cents: number }

// Warum ein Zeitraum kein €/m² hat: Der Abschluss stammt aus einer Version, die die Fläche nicht einfror, oder es ist
// keine Wohnfläche hinterlegt.
export type AreaMissing = 'notFrozen' | 'noArea'

export type CostPerAreaPeriod = {
  key: string
  label: string
  from: string
  to: string
  months: number
  closed: boolean
  // Der Zeitraum endet erst heute oder später: Es fehlen noch Kosten, deshalb keine Veränderung in Prozent.
  running: boolean
  areaM2: number | null
  areaMissing: AreaMissing | null
  // Einheiten der Abrechnungseinheit ohne Wohnfläche (ohne Garagen und Stellplätze ohne Bewohner): Sie fehlen im Nenner,
  // der Betrag je m² ist deshalb zu hoch. Aus der Abrechnung (`areaBasisMissingUnits`), ein älterer Stand nennt keine.
  unitsWithoutArea: string[]
  // Je Kostenart der Anteil an den Kosten des Zeitraums, zusammen `totalCents`; Reihenfolge der Kostenarten wie im Formular.
  categories: CostPerAreaCategory[]
  operatingCents: number
  heatingCents: number
  notAllocableCents: number
  // Der Ausgleich zur Abrechnung (0, wenn die Kostenarten aufgehen)
  balanceCents: number
  // Die „Gesamtkosten“ der Seite Abrechnung (`settlementTotals(s).totalCents`), centgenau
  totalCents: number
  // Heizperioden dieses Zeitraums, die getrennt abgerechnet werden (Weg d): Ihre Heizkosten fehlen hier wie auf der Abrechnung.
  separateHeating: boolean
  // Die Heizperioden dieses und des vorigen Zeitraums passen nicht zusammen (`heatingMismatches`, #1174): keine Veränderung bei
  // Heizkosten und Gesamtkosten, die Betriebskosten vergleichen wie sonst.
  heatingMismatch?: PeriodMismatch
  // Der Zeitraum ist nicht zu rechnen (Integrationsdurchsicht 0.28, S3): der Grund als Satz, etwa ein Abschluss aus einer
  // neueren Version oder ein fehlender Einzug. Dann ohne Beträge; die übrigen Zeiträume stehen wie sonst da.
  problem?: string
}

export type CostPerAreaReport = { propertyName: string; periods: CostPerAreaPeriod[] }

export const GROUP_LABEL: Record<CostPerAreaGroup, string> = {
  operating: 'Betriebskosten',
  heating: 'Heizung und Warmwasser',
  notAllocable: 'Nicht umlagefähig',
  balance: 'Ausgleich zur Abrechnung',
}

const ORDER = new Map<string, number>(CATEGORIES.map((c, i) => [c, i]))
const GROUP_ORDER: Record<CostPerAreaGroup, number> = { operating: 0, heating: 1, notAllocable: 2, balance: 3 }
// Reihenfolge der Kostenarten: nach Teil, darin wie im Formular, eigene nach Namen
export const byCategory = (a: CostPerAreaCategory, b: CostPerAreaCategory): number =>
  GROUP_ORDER[a.group] - GROUP_ORDER[b.group] || (ORDER.get(a.category) ?? CATEGORIES.length) - (ORDER.get(b.category) ?? CATEGORIES.length) || compareName(a.category, b.category)

export const AREA_MISSING_TEXT: Record<AreaMissing, string> = {
  notFrozen: 'Fläche im Abschluss nicht gespeichert: Der Zeitraum wurde mit einer älteren Version abgeschlossen. Mietfuchs rechnet sie nicht aus den heutigen Stammdaten nach, die seitdem geändert sein können.',
  noArea: 'Keine Wohnfläche hinterlegt: Tragen Sie die Wohnfläche der Wohnungen in den Stammdaten ein.',
}

export const COST_PER_AREA_NOTE = 'Die Beträge sind die Gesamtkosten der Abrechnung je Zeitraum, ein abgeschlossener Zeitraum mit seinem Stand. Je m² heißt: geteilt durch die Fläche, nach der die Abrechnung nach Wohnfläche verteilt, mit Leerstand und selbst genutzten Wohnungen. Ein abgeschlossener Zeitraum teilt durch die Fläche, die mit seinem Abschluss gespeichert wurde, ein offener durch die Wohnflächen von heute. Heizkosten verteilt die Heizkostenverordnung, sie stehen deshalb getrennt und ohne €/m².'
export const SEPARATE_HEATING_NOTE = 'Heizkosten einer getrennten Heizkostenabrechnung fehlen in diesem Zeitraum wie auf der Seite Abrechnung.'

export const RUNNING_STATE = 'läuft noch'
export const periodState = (p: Pick<CostPerAreaPeriod, 'closed' | 'running'>): string => (p.closed ? 'abgeschlossen' : p.running ? RUNNING_STATE : 'offen')
// Gefiltert ist die Summe nicht die der Abrechnung und heißt deshalb nicht „Gesamtkosten“ (#1144)
export const SELECTION_TOTAL = 'Summe der Auswahl'
// Gefiltert bleibt ein Zeitraum ohne eine der Kostenarten stehen, damit der Vergleich zum Zeitraum davor stimmt
export const hasNoCosts = (p: Pick<CostPerAreaPeriod, 'categories'>): boolean => p.categories.length === 0
export const RUNNING_NOTE = 'Der Zeitraum läuft noch, es fehlen noch Kosten; deshalb keine Veränderung in Prozent.'

const EURO = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
// Der Satz zum Ausgleich: `cents` ist Gesamtkosten minus Summe der Kostenarten.
export function balanceNote(cents: number): string {
  return `Die Kostenarten ergeben ${EURO.format(Math.abs(cents) / 100)} € ${cents > 0 ? 'weniger' : 'mehr'} als die Gesamtkosten der Abrechnung; der Unterschied steht als „Ausgleich zur Abrechnung“ in den Gesamtkosten, nicht bei den Betriebskosten.`
}

const andList = (names: readonly string[]): string => (names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} und ${names.at(-1)}`)
export function unitsWithoutAreaNote(names: readonly string[]): string {
  return `Ohne Wohnfläche: ${andList(names)}. ${names.length === 1 ? 'Sie fehlt' : 'Sie fehlen'} in der Fläche der Verteilbasis, der Betrag je m² ist deshalb zu hoch.`
}

export const problemNote = (problem: string): string => `Nicht berechnet: ${problem}`

// Ob Heizkosten im Vergleich stecken, deren Heizperioden nicht zusammenpassen; mit einem Filter ohne Heizung nicht
export const heatingBlocked = (prev: Pick<CostPerAreaPeriod, 'heatingCents'> | undefined, cur: Pick<CostPerAreaPeriod, 'heatingCents' | 'heatingMismatch'>): boolean =>
  cur.heatingMismatch !== undefined && prev !== undefined && (prev.heatingCents !== 0 || cur.heatingCents !== 0)
export const heatingMismatchNote = (kind: PeriodMismatch): string =>
  `Keine Veränderung in Prozent bei den Heizkosten und den Gesamtkosten, weil die Heizperioden ${kind === 'length' ? 'verschieden lang sind' : 'nicht im selben Monat beginnen'}.`

// Die Sätze unter einem Zeitraum, für Seitenfenster, Druck und CSV
export function periodNotes(prev: CostPerAreaPeriod | undefined, p: CostPerAreaPeriod): string[] {
  if (p.problem !== undefined) return [problemNote(p.problem)]
  const compare = comparisonOf(prev, p)
  return [
    p.areaMissing ? AREA_MISSING_TEXT[p.areaMissing] : '',
    p.unitsWithoutArea.length > 0 ? unitsWithoutAreaNote(p.unitsWithoutArea) : '',
    compare.ok ? (p.heatingMismatch && heatingBlocked(prev, p) ? heatingMismatchNote(p.heatingMismatch) : '') : compare.reason ?? '',
    p.separateHeating ? SEPARATE_HEATING_NOTE : '',
    p.balanceCents !== 0 ? balanceNote(p.balanceCents) : '',
  ].filter((t) => t !== '')
}

// Cent je m², gerundet; ohne Fläche nichts
export function perM2Cents(cents: number, areaM2: number | null): number | null {
  return areaM2 !== null && areaM2 > 0 ? Math.round(cents / areaM2) : null
}

const nextDay = (iso: string): string => {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}

// Ob ein Zeitraum mit dem davor gelisteten vergleichbar ist: Er schließt unmittelbar an (sonst hatte der dazwischen keine
// Kosten), ist gleich lang (sonst wechselte der Rhythmus, ein Rumpf ist kein Jahr) und beginnt im selben Monat (`periodMismatch`), und er läuft nicht mehr (Durchsicht
// #1101, 2: ein halb erfasster Zeitraum gegen ein ganzes Jahr). `reason: null` beim ersten Zeitraum.
export type Comparison = { ok: true } | { ok: false; reason: string | null }
export function comparisonOf(prev: Pick<CostPerAreaPeriod, 'from' | 'to' | 'months'> & { problem?: string } | undefined, cur: Pick<CostPerAreaPeriod, 'from' | 'to' | 'months'> & { running?: boolean; problem?: string }): Comparison {
  if (cur.problem !== undefined) return { ok: false, reason: null }
  if (cur.running) return { ok: false, reason: RUNNING_NOTE }
  if (!prev) return { ok: false, reason: null }
  if (prev.problem !== undefined) return { ok: false, reason: 'Der Zeitraum davor ist nicht berechnet, deshalb keine Veränderung in Prozent.' }
  if (nextDay(prev.to) !== cur.from) return { ok: false, reason: 'Der Zeitraum davor hatte keine Kosten.' }
  if (prev.months !== cur.months) return { ok: false, reason: `Anders lang als der Zeitraum davor (${cur.months} statt ${prev.months} Monate), deshalb keine Veränderung in Prozent.` }
  if (periodMismatch(prev, cur) === 'startMonth') return { ok: false, reason: 'Beginnt in einem anderen Monat als der Zeitraum davor, deshalb keine Veränderung in Prozent.' }
  return { ok: true }
}

// Veränderung in Prozent, eine Nachkommastelle; ohne Vergleich oder von 0 aus nichts
export function percentChange(prev: number | null, cur: number | null): number | null {
  if (prev === null || cur === null || prev === 0) return null
  return Math.round((cur / prev - 1) * 1000) / 10
}

// Die Veränderung eines Betrags zum vorigen Zeitraum
export function changeOf(prev: CostPerAreaPeriod | undefined, cur: CostPerAreaPeriod, pick: (p: CostPerAreaPeriod) => number): number | null {
  return prev && comparisonOf(prev, cur).ok ? percentChange(pick(prev), pick(cur)) : null
}

// Die Veränderung der Betriebskosten je m² (ungerundet verglichen): nur mit Fläche in beiden Zeiträumen
export function perM2ChangeOf(prev: CostPerAreaPeriod | undefined, cur: CostPerAreaPeriod): number | null {
  if (!prev || !comparisonOf(prev, cur).ok || prev.areaM2 === null || cur.areaM2 === null || prev.areaM2 <= 0 || cur.areaM2 <= 0) return null
  return percentChange(prev.operatingCents / prev.areaM2, cur.operatingCents / cur.areaM2)
}

// Die Kosten einer Kostenart in einem Zeitraum (0, wenn sie dort fehlt)
export const categoryCents = (p: CostPerAreaPeriod, category: string): number => p.categories.find((c) => c.category === category)?.cents ?? 0

// „+4,5 %“, „-2,0 %“, „0,0 %“
export function percentText(percent: number | null): string {
  if (percent === null) return ''
  const text = Math.abs(percent).toFixed(1).replace('.', ',')
  return `${percent > 0 ? '+' : percent < 0 ? '-' : ''}${text} %`
}

// Wie die Müllmeldung (shared/wasteReport.ts): nur Buchstaben, Ziffern und Bindestriche
export function costPerAreaFilename(propertyName: string): string {
  const part = propertyName.normalize('NFC').replace(/[^\w\-äöüÄÖÜß]+/g, '-').replace(/^-+|-+$/g, '')
  return `betriebskosten-je-m2-${part || 'objekt'}.csv`
}
