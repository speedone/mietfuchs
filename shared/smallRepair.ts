// Kleinreparaturklausel (#982, Entwurf docs/superpowers/specs/2026-12-18-kleinreparatur-design.md), für Server und
// Oberfläche. Mietfuchs speichert die Grenzen, wie sie im Vertrag stehen (`Tenancy.smallRepair`), und rechnet je
// Mietverhältnis und Kalenderjahr, was der Mieter von den ihm zugeordneten Reparaturen trägt (`CostItem.smallRepair`):
//
//   - Liegt eine Rechnung über der Grenze je Reparatur, trägt der Mieter nichts, auch nicht bis zur Grenze (Entwurf 2.4).
//   - Sonst trägt er sie, aber nur bis zur Jahresgrenze; was darüber liegt, trägt der Vermieter (Entwurf 2.5).
//   - Ohne Jahresgrenze ist die Klausel unwirksam (BGH VIII ZR 91/88, bestätigt in VIII ZR 129/91), der Mieter trägt nichts (Entwurf 2.6).
//   - Eine Gutschrift (Betrag unter 0) trägt der Mieter nie.
//
// Die Reihenfolge innerhalb des Jahres ist der Tag der Reparatur, am selben Tag der kleinere Betrag, dann die Kennung
// (`compareText`): Wer zuerst repariert wurde, zählt zuerst gegen die Jahresgrenze. Der Betrag vor der Kennung, weil die
// Vorschau im Formular die Kennung einer neuen Position noch nicht kennt und sonst anders sortierte als der Server. Strittige Werte (Höhe der Grenzen) entscheidet Mietfuchs nicht,
// es warnt mit Fundstelle (`smallRepairClauseNotes`).
import { compareText } from './apportion.ts'
import { monthSoll, rateInMonth } from './monthRate.ts'
import type { CostItem, SmallRepairAssignment, SmallRepairClause, Tenancy } from './types.ts'
import { practiceSmallRepairPerRepair, practiceSmallRepairYearPercent } from './law/practice.ts'
import { LAW_AS_OF, valueAt } from './law/register.ts'

// Nur eine Reparatur der Kostenart „Nicht umlagefähig“ lässt sich dem Mieter zuordnen: Reparaturen sind keine
// Betriebskosten (§ 1 Abs. 2 Nr. 2 BetrKV), und eine Entnahme aus der Erhaltungsrücklage betrifft das gemeinschaftliche
// Eigentum, nicht die Gegenstände in der Wohnung.
export const SMALL_REPAIR_CATEGORY = 'Nicht umlagefähig'

// Grenzen der Eingabe (keine Rechtswerte): je Reparatur und Jahr höchstens 10.000 €, Anteil der Jahresmiete höchstens
// 100 % (in Zehntelprozent). Dieselben Zahlen stehen in den CHECKs (server/src/db/schema.ts).
export const SMALL_REPAIR_MAX_CENTS = 1_000_000
export const SMALL_REPAIR_MAX_PERCENT_TENTHS = 1000

export type SmallRepairReason =
  // Der Mieter trägt die ganze Rechnung.
  | 'full'
  // Die Jahresgrenze war schon teilweise verbraucht: Er trägt den Rest bis zur Grenze.
  | 'yearCapPartial'
  // Die Jahresgrenze ist erreicht: Er trägt nichts mehr.
  | 'yearCapReached'
  // Die Rechnung liegt über der Grenze je Reparatur: Er trägt nichts.
  | 'overPerRepair'
  // Die Klausel nennt keine Jahresgrenze und ist unwirksam: Er trägt nichts.
  | 'noYearCap'
  // Am Mietverhältnis steht keine Klausel (mehr): Er trägt nichts.
  | 'noClause'
  // Gutschrift: Er trägt nichts.
  | 'credit'

export type SmallRepairLine = {
  costItemId: string
  description: string
  repairedOn: string
  amountCents: number
  tenantCents: number
  reason: SmallRepairReason
  paidOn: string | null
  // Der gezahlte Betrag, wie er an der Zuordnung steht; `null` ohne Zahlung.
  paidCents: number | null
  // Gezahlt, aber nicht der gerechnete Anteil (Teilzahlung oder später verschobener Anteil): Hinweis an der Position und
  // in der Übersicht (Durchsicht M1).
  paidDiffers: boolean
}

export type SmallRepairYear = {
  tenancyId: string
  year: number
  // Die Jahresgrenze in Cent, die für dieses Jahr gilt; `null` ohne Jahresgrenze (Klausel unwirksam) oder ohne Klausel.
  yearLimitCents: number | null
  // Die Jahresmiete, aus der ein Anteil gerechnet wurde (nur mit `yearPercentTenths`).
  yearRentCents: number | null
  chargedCents: number
  // Was bis zur Jahresgrenze bleibt (nie unter 0); `null` ohne Jahresgrenze.
  remainingCents: number | null
  // Gezahlt (Summe der gespeicherten Beträge) und was vom Angerechneten noch offen ist (nie unter 0).
  paidCents: number
  openCents: number
  lines: SmallRepairLine[]
}

// Die Jahresmiete eines Kalenderjahres für den Anteil: die Summe der Monate, in denen das Mietverhältnis besteht (im
// angebrochenen Monat nach Tagen, `rateInMonth`). Bei `cold` die Kaltmiete (Nettokaltmiete) laut Staffel, bei `gross`
// das ganze Monats-Soll (Kaltmiete, Vorauszahlungen, Pauschale, Stellplatz als eigener Posten). Auslegung (Entwurf 2.5):
// Gezählt werden nur Monate mit Mietverhältnis, im Jahr des Einzugs ist die Grenze also kleiner.
export function smallRepairYearRent(t: Pick<Tenancy, 'start' | 'end' | 'baseRents' | 'prepayments' | 'flatRates' | 'heatingPrepayments' | 'parking' | 'parkingRents'>, basis: 'cold' | 'gross', year: number): number {
  let sum = 0
  for (let m = 1; m <= 12; m++) {
    const month = `${year}-${String(m).padStart(2, '0')}`
    if (basis === 'cold') sum += rateInMonth(t.baseRents, t, month)
    else {
      const s = monthSoll({ ...t, vatMonths: undefined }, month, null)
      sum += s.baseRent + s.prepayment + s.heatingPrepayment + s.flatRate + s.parkingRent
    }
  }
  return sum
}

// Die Jahresgrenze eines Kalenderjahres: der kleinere aus Betrag und Anteil der Jahresmiete, wenn beide im Vertrag
// stehen. `null`, wenn keiner steht (Klausel unwirksam).
export function smallRepairYearLimit(t: Pick<Tenancy, 'start' | 'end' | 'baseRents' | 'prepayments' | 'flatRates' | 'heatingPrepayments' | 'parking' | 'parkingRents'>, clause: SmallRepairClause, year: number): { limitCents: number | null; rentCents: number | null } {
  const rentCents = clause.yearPercentTenths !== undefined ? smallRepairYearRent(t, clause.yearBasis ?? 'cold', year) : null
  const fromPercent = rentCents !== null && clause.yearPercentTenths !== undefined ? Math.round(rentCents * clause.yearPercentTenths / 1000) : null
  const limits = [clause.yearCents, fromPercent].filter((x): x is number => typeof x === 'number')
  return { limitCents: limits.length === 0 ? null : Math.min(...limits), rentCents }
}

export const yearOfRepair = (repairedOn: string): number => Number(repairedOn.slice(0, 4))

// Was der Mieter je zugeordneter Reparatur eines Jahres trägt. `items` darf alle Positionen enthalten; gezählt werden
// nur die diesem Mietverhältnis zugeordneten mit Reparatur in `year`.
export function smallRepairYear(
  t: Pick<Tenancy, 'id' | 'start' | 'end' | 'baseRents' | 'prepayments' | 'flatRates' | 'heatingPrepayments' | 'parking' | 'parkingRents' | 'smallRepair'>,
  items: readonly Pick<CostItem, 'id' | 'description' | 'amountCents' | 'smallRepair'>[],
  year: number,
): SmallRepairYear {
  const clause = t.smallRepair
  const own = items
    .filter((c) => c.smallRepair?.tenancyId === t.id && yearOfRepair(c.smallRepair.repairedOn) === year)
    .slice()
    .sort((a, b) => compareText(a.smallRepair?.repairedOn ?? '', b.smallRepair?.repairedOn ?? '') || a.amountCents - b.amountCents || compareText(a.id, b.id))
  const { limitCents, rentCents } = clause ? smallRepairYearLimit(t, clause, year) : { limitCents: null, rentCents: null }
  let charged = 0
  const lines: SmallRepairLine[] = own.map((c) => {
    const a = c.smallRepair
    const paidCents = a?.paidOn !== undefined && a.paidCents !== undefined ? a.paidCents : null
    const base = { costItemId: c.id, description: c.description, repairedOn: a?.repairedOn ?? '', amountCents: c.amountCents, paidOn: a?.paidOn ?? null, paidCents }
    const line = (tenantCents: number, reason: SmallRepairReason): SmallRepairLine => ({ ...base, tenantCents, reason, paidDiffers: paidCents !== null && paidCents !== tenantCents })
    if (!clause) return line(0, 'noClause')
    if (c.amountCents < 0) return line(0, 'credit')
    if (c.amountCents > clause.perRepairCents) return line(0, 'overPerRepair')
    if (limitCents === null) return line(0, 'noYearCap')
    const left = Math.max(0, limitCents - charged)
    if (left === 0) return line(0, 'yearCapReached')
    const share = Math.min(c.amountCents, left)
    charged += share
    return line(share, share < c.amountCents ? 'yearCapPartial' : 'full')
  })
  const paidCents = lines.reduce((s, l) => s + (l.paidCents ?? 0), 0)
  return {
    tenancyId: t.id,
    year,
    yearLimitCents: limitCents,
    yearRentCents: rentCents,
    chargedCents: charged,
    remainingCents: limitCents === null ? null : Math.max(0, limitCents - charged),
    paidCents,
    openCents: Math.max(0, charged - paidCents),
    lines,
  }
}

// Der Anteil des Mieters an einer Position (für Steuer und Formular): aus dem Jahr ihrer Reparatur.
export function smallRepairShareOf(
  item: Pick<CostItem, 'id' | 'smallRepair'>,
  tenancies: readonly Parameters<typeof smallRepairYear>[0][],
  items: Parameters<typeof smallRepairYear>[1],
): SmallRepairLine | null {
  const a = item.smallRepair
  if (!a) return null
  const t = tenancies.find((x) => x.id === a.tenancyId)
  if (!t) return null
  return smallRepairYear(t, items, yearOfRepair(a.repairedOn)).lines.find((l) => l.costItemId === item.id) ?? null
}

// Erstattungen der Mieter für Kleinreparaturen, die im Kalenderjahr zugeflossen sind: der gespeicherte Betrag zum Tag der
// Zahlung (Durchsicht M1), nicht der gerechnete Anteil. Steuerlich sind sie Einnahmen aus Vermietung und Verpachtung im
// Jahr des Zuflusses (§ 8 Abs. 1 Satz 2, § 11 Abs. 1 EStG: „nachträgliche Kostenerstattungen“); die Reparatur bleibt in
// voller Höhe Werbungskosten. Ohne Tag der Zahlung ist nichts zugeflossen. Die Mietverhältnisse braucht es nur, damit
// eine Zuordnung an ein Mietverhältnis außerhalb des Bestands (Schnappschuss eines Objekts) nicht zählt.
export function smallRepairIncome(
  tenancies: readonly Pick<Tenancy, 'id'>[],
  items: readonly Pick<CostItem, 'smallRepair'>[],
  year: number,
): number {
  const known = new Set(tenancies.map((t) => t.id))
  let cents = 0
  for (const item of items) {
    const a = item.smallRepair
    if (a?.paidOn === undefined || a.paidCents === undefined || !known.has(a.tenancyId) || Number(a.paidOn.slice(0, 4)) !== year) continue
    cents += a.paidCents
  }
  return cents
}

// ---------- Eingabe prüfen (Server und Formular) ----------

const isCents = (v: unknown, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= max
const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/

// Die Klausel aus einem Rumpf: `null` entfernt sie, sonst ein Objekt mit Grenze je Reparatur (Pflicht) und wahlweise
// Jahresgrenze als Betrag, Anteil (mit Bezug) oder beides. Ein Fehler ist ein Satz für die Meldung (400).
export function readSmallRepairClause(value: unknown): { clause: SmallRepairClause | undefined } | { problem: string } {
  if (value === null || value === undefined) return { clause: undefined }
  if (typeof value !== 'object' || Array.isArray(value)) return { problem: 'Kleinreparaturklausel: Die Angabe fehlt in der erwarteten Form.' }
  const v = value as Record<string, unknown>
  if (!isCents(v.perRepairCents, SMALL_REPAIR_MAX_CENTS)) return { problem: 'Kleinreparaturklausel: Geben Sie die Grenze je Reparatur als Betrag über 0 € an (höchstens 10.000 €).' }
  const yearCents = v.yearCents ?? undefined
  if (yearCents !== undefined && !isCents(yearCents, SMALL_REPAIR_MAX_CENTS)) return { problem: 'Kleinreparaturklausel: Die Jahresgrenze muss ein Betrag über 0 € sein (höchstens 10.000 €).' }
  const percent = v.yearPercentTenths ?? undefined
  if (percent !== undefined && !isCents(percent, SMALL_REPAIR_MAX_PERCENT_TENTHS)) return { problem: 'Kleinreparaturklausel: Der Anteil der Jahresmiete muss zwischen 0,1 % und 100 % liegen.' }
  const basis = v.yearBasis ?? undefined
  if (basis !== undefined && basis !== 'cold' && basis !== 'gross') return { problem: 'Kleinreparaturklausel: Wählen Sie, von welcher Jahresmiete der Anteil gerechnet wird.' }
  if (basis !== undefined && percent === undefined) return { problem: 'Kleinreparaturklausel: Die Jahresmiete als Bezug gilt nur mit einem Anteil in Prozent.' }
  return {
    clause: {
      perRepairCents: v.perRepairCents,
      ...(yearCents !== undefined ? { yearCents } : {}),
      ...(percent !== undefined ? { yearPercentTenths: percent, yearBasis: basis ?? 'cold' } : {}),
    },
  }
}

// Die Zuordnung einer Reparatur aus einem Rumpf: `null` entfernt sie. Ob Mietverhältnis und Position zusammenpassen,
// prüft das Repository.
export function readSmallRepairAssignment(value: unknown): { assignment: SmallRepairAssignment | undefined } | { problem: string } {
  if (value === null || value === undefined) return { assignment: undefined }
  if (typeof value !== 'object' || Array.isArray(value)) return { problem: 'Kleinreparatur: Die Angabe fehlt in der erwarteten Form.' }
  const v = value as Record<string, unknown>
  if (typeof v.tenancyId !== 'string' || v.tenancyId === '') return { problem: 'Kleinreparatur: Wählen Sie den Mieter, dem die Reparatur zugeordnet ist.' }
  if (typeof v.repairedOn !== 'string' || !DAY.test(v.repairedOn)) return { problem: 'Kleinreparatur: Geben Sie den Tag der Reparatur an, etwa 15.03.2026.' }
  const paidOn = v.paidOn ?? undefined
  const paidCents = v.paidCents ?? undefined
  if (paidOn !== undefined && (typeof paidOn !== 'string' || !DAY.test(paidOn))) return { problem: 'Kleinreparatur: Der Tag, an dem der Mieter gezahlt hat, fehlt in der richtigen Form.' }
  if (paidOn === undefined && paidCents !== undefined) return { problem: 'Kleinreparatur: Geben Sie zum gezahlten Betrag den Tag an, an dem der Mieter gezahlt hat.' }
  if (paidOn === undefined) return { assignment: { tenancyId: v.tenancyId, repairedOn: v.repairedOn } }
  if (!isCents(paidCents, SMALL_REPAIR_MAX_CENTS)) return { problem: 'Kleinreparatur: Geben Sie zum Tag der Zahlung den gezahlten Betrag an (über 0 €, höchstens 10.000 €).' }
  if (paidOn < v.repairedOn) return { problem: 'Kleinreparatur: Der Tag der Zahlung liegt vor dem Tag der Reparatur.' }
  return { assignment: { tenancyId: v.tenancyId, repairedOn: v.repairedOn, paidOn, paidCents } }
}

// ---------- Warnungen zur Klausel (Entwurf 3) ----------

const euroText = (cents: number): string => `${(cents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`
const percentText = (tenths: number): string => `${(tenths / 10).toLocaleString('de-DE')} %`

// Was an der Klausel rechtlich angreifbar ist, je ein Satz mit Fundstelle. Mietfuchs rechnet trotzdem nach dem Vertrag
// (außer ohne Jahresgrenze: dann nichts, gesicherte Rechtsprechung).
export function smallRepairClauseNotes(clause: SmallRepairClause): string[] {
  const notes: string[] = []
  if (clause.yearCents === undefined && clause.yearPercentTenths === undefined) {
    notes.push('Ohne Höchstbetrag für alle Kleinreparaturen eines Jahres ist die Klausel unwirksam (BGH VIII ZR 91/88, bestätigt in VIII ZR 129/91). Mietfuchs rechnet dem Mieter deshalb nichts an.')
  }
  const perRepair = valueAt(practiceSmallRepairPerRepair, LAW_AS_OF)
  if (clause.perRepairCents > perRepair) {
    notes.push(`Die Grenze je Reparatur von ${euroText(clause.perRepairCents)} liegt über ${euroText(perRepair)}. Das ist strittig: Amtsgerichte haben 120 € gehalten (AG Neukölln 10 C 332/12) und verworfen (AG Bingen 25 C 19/13). Ist die Grenze zu hoch, ist die ganze Klausel unwirksam, und der Mieter trägt nichts (§ 306 Abs. 2 BGB, keine geltungserhaltende Reduktion). Mietfuchs rechnet nach Ihrem Vertrag.`)
  }
  const percent = valueAt(practiceSmallRepairYearPercent, LAW_AS_OF)
  if (clause.yearPercentTenths !== undefined && clause.yearPercentTenths > percent) {
    notes.push(`Die Jahresgrenze von ${percentText(clause.yearPercentTenths)} der Jahresmiete liegt über ${percentText(percent)}. Das ist strittig: 8 % wurden gehalten (AG Würzburg 13 C 670/10) und verworfen (AG Stuttgart-Bad Cannstatt 2 C 1438/13). Ist die Grenze zu hoch, ist die ganze Klausel unwirksam. Mietfuchs rechnet nach Ihrem Vertrag.`)
  }
  return notes
}

// Je Mietverhältnis mit Klausel oder zugeordneter Reparatur im Jahr (Route `GET /api/small-repairs`).
export type SmallRepairOverviewRow = SmallRepairYear & { tenantName: string; unitName: string; clause: SmallRepairClause | null; notes: string[] }
