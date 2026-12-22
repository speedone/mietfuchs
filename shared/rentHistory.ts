// Bericht „Miete im Verlauf“ (#1107, Seite „Berichte“): je Wohnung des Objekts die Kaltmiete und die Kaltmiete je
// m² am 1. Januar jedes Jahres und heute, Tag und Art der letzten Änderung, der Abstand der Wohnungen untereinander je m².
// Gerechnet wird im Server (server/src/rentHistory.ts); hier stehen die Form der Antwort und was Route, Seitenfenster und
// CSV gleich nennen müssen.
import type { RentChangeReason } from './types.ts'

// Ein Stichtag: der 1. Januar eines Jahres oder heute
// `today`: der letzte Stichtag, der Stand jetzt mit der letzten Änderung. Bei einem archivierten Objekt ist das der Tag des
// Archivierens (`archived`, Integrationsdurchsicht 0.28, C5): Danach vermietet der Erwerber, eine Spalte „heute“ zeigte
// Mieten, die nicht mehr Ihre sind.
export type RentHistoryColumn = { day: string; today: boolean; archived?: true }

// Die Kaltmiete einer Wohnung am Stichtag. `null` statt einer Zelle heißt: an dem Tag kein Mietverhältnis (Leerstand oder
// selbst genutzt), eine Lücke und keine 0. `rentCents` ist die Stufe der Kaltmiete-Staffel des Monats, also das Soll der
// Kaltmiete im Mietkonto für einen vollen Monat; `null`, wenn für den Monat keine Stufe eingetragen ist.
export type RentHistoryCell = {
  tenancyId: string
  tenantName: string
  rentCents: number | null
  // Kaltmiete je m², auf den Cent abgerundet wie die Vergleichswohnungen der Mieterhöhung; `null` ohne Miete oder Fläche
  perM2Cents: number | null
  // Inklusivmiete (Betriebs- oder Heizkosten in der Miete): Die Zahl ist keine Nettokaltmiete und zählt nicht im Abstand.
  inclusive: boolean
  // Stellplatz in der Kaltmiete (`parking: 'included'`): zählt nicht im Abstand, wie bei den Vergleichswohnungen
  withParking: boolean
  // Garagenähnlich (`garageLike`, ohne Art vermietet ohne Bewohner): zählt nicht im Abstand
  garageLike: boolean
  // Ob die Zelle im Abstand zählt: Kaltmiete über 0 mit Fläche, keine Inklusivmiete, kein Stellplatz darin, nicht garagenähnlich
  inSpread: boolean
}

// Art der letzten Änderung: eine Stufe mit ihrer Art (`RentChangeReason`, ohne Angabe `agreement`), der Beginn des
// Mietverhältnisses (`newTenancy`, erste Stufe bis zum Einzugsmonat) oder `firstRecorded`: Die erste Stufe beginnt nach
// dem Einzugsmonat, die Miete davor ist nicht erfasst; datiert auf den Beginn der Stufe.
export type RentHistoryChangeKind = RentChangeReason | 'newTenancy' | 'firstRecorded'
export const RENT_CHANGE_LABELS: Record<RentHistoryChangeKind, string> = {
  newTenancy: 'Neuvermietung',
  firstRecorded: 'erste erfasste Miete',
  staggered: 'Staffel',
  index: 'Index',
  comparison: 'Erhöhung nach § 558 BGB',
  modernization: 'Modernisierung',
  agreement: 'Vereinbarung',
}

export type RentHistoryUnit = {
  unitId: string
  unitName: string
  // Zimmer einer Wohnung (#573): eigener Abstand, Zimmer werden nur mit Zimmern verglichen
  room: boolean
  areaM2: number
  // Je Stichtag in `columns` eine Zelle
  cells: (RentHistoryCell | null)[]
  // Die letzte Änderung der Kaltmiete des Mietverhältnisses heute; `null` ohne Mietverhältnis heute
  lastChange: { on: string; kind: RentHistoryChangeKind } | null
}

// Der Abstand der Wohnungen (bzw. Zimmer) untereinander je m² an einem Stichtag: niedrigste und höchste Kaltmiete je m²
// und ihr Unterschied. Erst ab zwei Werten, sonst `null`. Nur Zellen mit `inSpread`.
export type RentHistorySpreadCell = { minCents: number; maxCents: number; spreadCents: number; count: number }
export type RentHistorySpread = { group: 'flats' | 'rooms'; cells: (RentHistorySpreadCell | null)[] }

const hundredths = (areaM2: number): number => Math.round(areaM2 * 100)
// Wie die Vergleichswohnungen der Mieterhöhung (rentComparables.ts): auf den Cent abgerundet
export const perM2Of = (rentCents: number, areaM2: number): number | null =>
  hundredths(areaM2) > 0 ? Math.floor((rentCents * 100) / hundredths(areaM2)) : null

function spreadOf(units: readonly RentHistoryUnit[], room: boolean, columns: number): RentHistorySpread {
  const cells = Array.from({ length: columns }, (_, i): RentHistorySpreadCell | null => {
    const values = units.filter((u) => u.room === room).flatMap((u) => {
      const c = u.cells[i]
      return c && c.inSpread && c.perM2Cents !== null ? [c.perM2Cents] : []
    })
    if (values.length < 2) return null
    const minCents = Math.min(...values)
    const maxCents = Math.max(...values)
    return { minCents, maxCents, spreadCents: maxCents - minCents, count: values.length }
  })
  return { group: room ? 'rooms' : 'flats', cells }
}
// Wohnungen immer, Zimmer nur, wo es sie gibt. In shared/, weil der Bericht ihn aus den gefilterten Wohnungen neu bildet (#1144).
export const spreadsOf = (units: readonly RentHistoryUnit[], columns: number): RentHistorySpread[] =>
  [spreadOf(units, false, columns), ...(units.some((u) => u.room) ? [spreadOf(units, true, columns)] : [])]

export type RentHistoryReport = {
  propertyId: string
  propertyName: string
  today: string
  // Der Tag des Archivierens, wenn er nicht nach heute liegt; dann endet die Auswertung an ihm
  archivedOn: string | null
  columns: RentHistoryColumn[]
  units: RentHistoryUnit[]
  spreads: RentHistorySpread[]
  // Gewerbe, Stellplätze und Lager fehlen (wie in der Übersicht der Mieterhöhungen); ihre Zahl für den Satz darunter
  notResidential: number
}

export const RENT_HISTORY_NOTE =
  'Je Jahr der Stand am 1. Januar. Kaltmiete laut Staffel des Mietverhältnisses, wie sie das Mietkonto für einen vollen Monat fordert, ohne Vorauszahlungen, ' +
  'Pauschale, separaten Stellplatz und Umsatzsteuer; in einem Monat mit Ein- oder Auszug rechnet das Mietkonto sie anteilig nach Tagen. Je m² mit der heutigen Fläche der Wohnung. Ein Strich: an dem Tag nicht als Wohnraum vermietet. Inklusivmiete, ' +
  'Miete mit Stellplatz, eine Miete von 0 € und Einheiten ohne Bewohner zählen nicht im Abstand.'

// Satz unter der Tabelle bei einem archivierten Objekt (C5)
export const archivedNote = (day: string): string =>
  `Das Objekt ist archiviert: Die letzte Spalte zeigt den Stand am Tag des Übergangs, ${day.slice(8, 10)}.${day.slice(5, 7)}.${day.slice(0, 4)}.`

export const RENT_HISTORY_CSV_HEADER =
  'Einheit;Zimmer;Fläche (m²);Stichtag;Mieter;Kaltmiete (EUR);Kaltmiete je m² (EUR);Inklusivmiete;Letzte Änderung;Art der letzten Änderung'

// Der Name der Datei: Objekt ohne Zeichen, die ein Dateisystem ablehnt; hier, weil Route und Seitenfenster denselben nennen.
export function rentHistoryFilename(propertyName: string): string {
  const part = propertyName.normalize('NFC').replace(/[^\w\-äöüÄÖÜß]+/g, '-').replace(/^-+|-+$/g, '')
  return `miete-im-verlauf-${part || 'objekt'}.csv`
}
