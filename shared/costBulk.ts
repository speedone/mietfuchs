// Mehrere Kostenpositionen gemeinsam ändern (#1012, Entwurf docs/superpowers/specs/2026-12-19-kosten-mehrfachauswahl-design.md).
// Gemeinsam geändert wird nur, was für alle ausgewählten Positionen dasselbe bedeutet und keine Angabe verliert. Hier
// steht, für welche Position eine Änderung gilt; die Seite Kosten lässt die übrigen außen vor und nennt sie, der Server
// (`bulkCostItems` in server/src/db/repository.ts) lehnt eine solche Position ab. Beide fragen dieselbe Regel.
import type { CostItem, CostKey } from './types.ts'
import { HEATING_CATEGORY } from './heating.ts'
import { isNotAllocable, isReserveCategory } from './categories.ts'
import { recordMark } from './recordMark.ts'

// Der Stand einer Position, wie die Liste sie zeigte, als kurzer Prüfwert über `recordMark` (Durchsicht S4): Der ganze
// Inhalt je Position machte den Rumpf bei vielen Positionen mit langen Notizen größer als erlaubt. FNV-1a mit zwei
// 32-Bit-Hälften, 16 Hexzeichen; es geht um „anders als gesehen“, nicht um Sicherheit.
export function costItemMark(item: object): string {
  const text = recordMark(item)
  let a = 0x811c9dc5
  let b = 0x01000193 ^ 0x5bd1e995
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    a = Math.imul(a ^ c, 0x01000193) >>> 0
    b = Math.imul(b ^ c, 0x01000193 + 0x200) >>> 0
  }
  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0')
}

// Die Schlüssel ohne weitere Angabe: Teilnehmer, Vorwegabzug für Gewerbe (`COMMERCIAL_SHARE_KEYS`) und
// Umlagevereinbarung gelten für alle drei gleich und bleiben beim Wechsel stehen.
export const BULK_KEYS = ['area', 'persons', 'units'] as const satisfies readonly CostKey[]
export type BulkKey = (typeof BULK_KEYS)[number]
export const isBulkKey = (key: unknown): key is BulkKey => (BULK_KEYS as readonly unknown[]).includes(key)

export type BulkChange = { key: BulkKey } | { taxYear: number }

// Warum eine Position außen vor bleibt. `otherPeriod` kennt nur die Seite (eine Heizposition mit eigener Heizperiode
// steht mit ihrem eigenen Zeitraum in der Liste), `outsideSpan` nur der Server (die Seite bietet nur die zwei Jahre an).
export type BulkSkip = 'heating' | 'notAllocable' | 'ownKey' | 'operatingPower' | 'withDeduction' | 'splitPart' | 'oneYear' | 'outsideSpan' | 'paidOn' | 'spread' | 'deduction' | 'reserve' | 'otherPeriod' | 'unchanged'

const SKIP_TEXT: Record<BulkSkip, string> = {
  heating: 'Heizkosten verteilt die Heizkostenverordnung',
  notAllocable: 'nicht umlagefähige Kosten und Rücklagen verteilt die Abrechnung nicht',
  ownKey: 'ihr Schlüssel braucht eigene Angaben wie Wohnung, Zähler oder Beträge',
  operatingPower: 'Betriebsstrom der Heizung ändern Sie im Fenster „Bearbeiten“',
  withDeduction: 'aus ihr ist ein Abzug für den Betriebsstrom gerechnet, der denselben Schlüssel tragen muss',
  splitPart: 'sie ist Teil einer aufgeteilten Rechnung, deren Teile denselben Schlüssel tragen',
  oneYear: 'ihr Zeitraum liegt in einem Kalenderjahr',
  outsideSpan: 'das Jahr liegt nicht in ihrem Zeitraum',
  paidOn: 'ein Zahlungsdatum bestimmt das Jahr schon',
  spread: 'sie ist nach § 82b EStDV verteilt',
  deduction: 'ein Abzug beim Betriebsstrom steht im Jahr seiner Stromrechnung',
  reserve: 'bei Rücklagen zählt das Jahr der Zuführung oder Entnahme',
  otherPeriod: 'sie gehört zu einer Heizperiode mit eigenem Zeitraum',
  unchanged: 'sie hat diesen Wert schon',
}
export const skipReasonText = (r: BulkSkip): string => SKIP_TEXT[r]

type KeyItem = Pick<CostItem, 'id' | 'category' | 'key' | 'operatingPower' | 'operatingPowerItemId' | 'sourceId'>
// Die Positionen, aus denen ein Abzug beim Betriebsstrom gerechnet ist (Stromrechnung oder Betriebsstrom-Position): Ihr
// Abzug verteilt mit eigenem Schlüssel, und verschiedene Schlüssel verschöben die Anteile am Allgemeinstrom
// (`heating.operating-power-key` in server/src/calc.ts).
export function deductionSources(items: readonly Pick<CostItem, 'operatingPowerItemId' | 'operatingPowerGeneralId'>[]): Set<string> {
  return new Set(items.flatMap((c) => [c.operatingPowerItemId, c.operatingPowerGeneralId].filter((x): x is string => typeof x === 'string')))
}
// `null`: Die Position kann einen der drei Schlüssel bekommen. `sources`: aus `deductionSources` über alle Positionen.
export function keyBlocker(item: KeyItem, sources: ReadonlySet<string> = new Set()): BulkSkip | null {
  if (item.category === HEATING_CATEGORY) return 'heating'
  if (isNotAllocable(item.category) || isReserveCategory(item.category)) return 'notAllocable'
  // Stromrechnung mit Betriebsstrom und Abzug gehören zusammen (Heizung PR 15)
  if (item.operatingPower !== undefined || item.operatingPowerItemId !== undefined) return 'operatingPower'
  if (sources.has(item.id)) return 'withDeduction'
  if (!isBulkKey(item.key)) return 'ownKey'
  // Die Teile einer aufgeteilten Rechnung stehen in anderen Zeiträumen und behielten den alten Schlüssel (Gegenprüfung S1)
  if (item.sourceId !== undefined) return 'splitPart'
  return null
}

export type YearSpan = { startYear: number; endYear: number }
type TaxItem = Pick<CostItem, 'category' | 'paidOn' | 'spreadYears' | 'operatingPower'>
// `span`: die Kalenderjahre des Zeitraums der Position, `null`, wenn er in einem Kalenderjahr liegt (dann gibt es kein
// Jahr der Zahlung, `requireTaxYear`). Die Frage nach einem Jahr außerhalb der Spanne (`taxYearQuestions`) entsteht so
// nie; die Verteilung nach § 82b fragt bei jedem neuen Jahr (`requireSpread`), sie bleibt deshalb außen vor.
export function taxYearBlocker(item: TaxItem, span: YearSpan | null, year: number): BulkSkip | null {
  if (span === null || span.startYear === span.endYear) return 'oneYear'
  if (year !== span.startYear && year !== span.endYear) return 'outsideSpan'
  if (item.operatingPower === 'deduction') return 'deduction'
  if (isReserveCategory(item.category)) return 'reserve'
  if (item.paidOn !== undefined) return 'paidOn'
  if (item.spreadYears !== undefined) return 'spread'
  return null
}
