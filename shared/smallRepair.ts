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
import { looseDayNumber } from './time/day.ts'
import { isCalendarDay } from './calendarDay.ts'
import { compareText } from './apportion.ts'
import { claimIncome, claimTargetOf, smallRepairDesignation } from './claims.ts'
import { monthSoll, rateInMonth, type SollTenancy } from './monthRate.ts'
import type { CostItem, Payment, SmallRepairAssignment, SmallRepairClause, Tenancy } from './types.ts'
import { practiceSmallRepairPerRepair, practiceSmallRepairYearPercent } from './law/practice.ts'
import { LAW_AS_OF, valueAt } from './law/register.ts'
import { daysOfKind, kindAt, type KindUnit } from './unitKind.ts'
import { vatStepAt } from './vat.ts'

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
  // Gewerbe ohne Jahresgrenze (Durchsicht S1): Er trägt die Rechnung nach dem Vertrag; die Rechtsprechung zur
  // Unwirksamkeit ohne Jahresgrenze betrifft Wohnraum.
  | 'commercial'

export type SmallRepairLine = {
  costItemId: string
  description: string
  repairedOn: string
  // Der Betrag, an dem die Grenzen gemessen werden: ohne die Vorsteuer, wenn die Position sie nennt (Durchsicht S2).
  amountCents: number
  tenantCents: number
  reason: SmallRepairReason
  // Tag der letzten Zahlung auf die Reparatur und die Summe der Zahlungen (#1035: Zahlungen der Art „Forderung“ mit
  // `kleinreparatur:<Position>`, `smallRepairPaid`); beide `null` ohne Zahlung.
  paidOn: string | null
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
  // Gezahlt (Summe der Zahlungen auf die Reparaturen des Jahres) und was vom Angerechneten noch offen ist (nie unter 0).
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
    // Das Jahr vierstellig: Beim Tippen meldet ein Datumsfeld auch das Jahr 2 oder 202.
    const month = `${String(year).padStart(4, '0')}-${String(m).padStart(2, '0')}`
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

// Gewerbe im Sinne der Kleinreparatur (Durchsicht S1): Die Einheit ist während des Mietverhältnisses (irgendwann) Gewerbe,
// Stellplatz oder Lager (kein Wohnraum, wie `isNonResidential`), oder das Mietverhältnis ist mit Umsatzsteuer optiert (§ 9 UStG setzt eine Nutzung für Umsätze voraus, die den
// Vorsteuerabzug nicht ausschließen, also keine reine Wohnnutzung). Gemischte Nutzung zählt damit als Gewerbe.
export function smallRepairCommercial(t: Pick<Tenancy, 'start' | 'end' | 'vat'>, unit: KindUnit, parent?: Pick<KindUnit, 'kind' | 'kindChanges'>): boolean {
  if ((t.vat ?? []).some((v) => v.treatment === 'opted')) return true
  const to = t.end ?? '2999-12-31'
  return (['gewerbe', 'stellplatz', 'lager'] as const).some((kind) => daysOfKind(unit, kind, t.start, to, parent) > 0)
}

export const smallRepairOpted = (t: Pick<Tenancy, 'vat'>): boolean => (t.vat ?? []).some((v) => v.treatment === 'opted')

// Ob das Mietverhältnis am Tag `day` steuerpflichtig vermietet ist (Gegenprüfung zu S2): Stufe der Steuerstaffel im Monat
// des Tags mit Option oder Stellplatz mit Umsatzsteuer. Nur dann zieht der Vermieter für eine Reparatur in diesen Räumen
// Vorsteuer ab; für eine steuerfreie Wohnung nicht (§ 15 Abs. 2 Satz 1 Nr. 1 UStG), auch wenn ein anderes
// Mietverhältnis im Objekt optiert hat und die Position deshalb ihre Steuer nennt.
export function smallRepairTaxedOn(t: Pick<Tenancy, 'vat'>, day: string): boolean {
  const treatment = vatStepAt(t.vat, day.slice(0, 7))?.treatment
  return treatment === 'opted' || treatment === 'parking'
}

// Gewerbe am Tag der Reparatur (Gegenprüfung, Kann): steuerpflichtig vermietet oder die Einheit an diesem Tag Gewerbe,
// Stellplatz oder Lager. Eine Umwidmung nach der Reparatur ändert nichts an ihr.
export function smallRepairCommercialOn(t: Pick<Tenancy, 'vat'>, unit: KindUnit, parent: Pick<KindUnit, 'kind' | 'kindChanges'> | undefined, day: string): boolean {
  if (smallRepairTaxedOn(t, day)) return true
  const kind = kindAt(unit, day, parent)
  return kind === 'gewerbe' || kind === 'stellplatz' || kind === 'lager'
}

// Der Betrag einer Rechnung, an dem die Grenzen gemessen werden (Durchsicht S2, Gegenprüfung): Ist das zugeordnete
// Mietverhältnis am Tag der Reparatur steuerpflichtig vermietet (`taxed`, `smallRepairTaxedOn`), zieht der Vermieter die
// Vorsteuer ab und trägt nur den Nettobetrag; die Grenze der Klausel misst, was die Reparatur ihn kostet. Sonst
// (steuerfreie Wohnung, § 4 Nr. 12 UStG) gilt der Bruttobetrag, auch wenn die Position ihre Steuer nennt.
export const smallRepairBase = (c: Pick<CostItem, 'amountCents' | 'inputVatCents'>, taxed: boolean): number =>
  taxed && c.inputVatCents !== undefined && c.inputVatCents !== null && c.inputVatCents > 0 ? c.amountCents - c.inputVatCents : c.amountCents

// Was der Mieter je zugeordneter Reparatur eines Jahres trägt. `items` darf alle Positionen enthalten; gezählt werden
// nur die diesem Mietverhältnis zugeordneten mit Reparatur in `year`. `commercialOn` (`smallRepairCommercialOn`, je Tag
// der Reparatur): ohne Jahresgrenze nach dem Vertrag statt nichts.
export function smallRepairYear(
  t: Pick<Tenancy, 'id' | 'start' | 'end' | 'baseRents' | 'prepayments' | 'flatRates' | 'heatingPrepayments' | 'parking' | 'parkingRents' | 'smallRepair'> & Partial<Pick<Tenancy, 'vat'>>,
  items: readonly (Pick<CostItem, 'id' | 'description' | 'amountCents' | 'smallRepair'> & Partial<Pick<CostItem, 'inputVatCents'>>)[],
  year: number,
  options: { commercialOn?: (day: string) => boolean; paid?: ReadonlyMap<string, SmallRepairPaid> } = {},
): SmallRepairYear {
  const clause = t.smallRepair
  const own = items
    .filter((c) => c.smallRepair?.tenancyId === t.id && yearOfRepair(c.smallRepair.repairedOn) === year)
    .map((c) => ({ ...c, amountCents: smallRepairBase(c, smallRepairTaxedOn(t, c.smallRepair?.repairedOn ?? '')) }))
    .sort((a, b) => compareText(a.smallRepair?.repairedOn ?? '', b.smallRepair?.repairedOn ?? '') || a.amountCents - b.amountCents || compareText(a.id, b.id))
  const { limitCents, rentCents } = clause ? smallRepairYearLimit(t, clause, year) : { limitCents: null, rentCents: null }
  let charged = 0
  const lines: SmallRepairLine[] = own.map((c) => {
    const a = c.smallRepair
    const paid = options.paid?.get(c.id)
    const paidCents = paid?.cents ?? null
    const base = { costItemId: c.id, description: c.description, repairedOn: a?.repairedOn ?? '', amountCents: c.amountCents, paidOn: paid?.lastOn ?? null, paidCents }
    const line = (tenantCents: number, reason: SmallRepairReason): SmallRepairLine => ({ ...base, tenantCents, reason, paidDiffers: paidCents !== null && paidCents !== tenantCents })
    if (!clause) return line(0, 'noClause')
    if (c.amountCents < 0) return line(0, 'credit')
    if (c.amountCents > clause.perRepairCents) return line(0, 'overPerRepair')
    if (limitCents === null) {
      if (!(options.commercialOn?.(base.repairedOn) ?? false)) return line(0, 'noYearCap')
      charged += c.amountCents
      return line(c.amountCents, 'commercial')
    }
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

// Was der Mieter je Position gezahlt hat (#1035): Summe und Tag der letzten Zahlung der Art „Forderung“ mit der
// Bestimmung `kleinreparatur:<Position>`, nur Zahlungen des zugeordneten Mietverhältnisses (eine Zahlung eines anderen
// Mieters ist keine Erstattung dieser Reparatur; server/src/tenantClaims.ts nennt sie unter `stale`).
export type SmallRepairPaid = { cents: number; lastOn: string }
export function smallRepairPaid(
  items: readonly Pick<CostItem, 'id' | 'smallRepair'>[],
  claimPayments: readonly Pick<Payment, 'tenancyId' | 'date' | 'amountCents' | 'designatedClaim'>[],
): Map<string, SmallRepairPaid> {
  const tenancyOf = new Map(items.flatMap((c) => (c.smallRepair ? [[c.id, c.smallRepair.tenancyId] as const] : [])))
  const out = new Map<string, SmallRepairPaid>()
  for (const p of claimPayments) {
    const target = p.designatedClaim ? claimTargetOf(p.designatedClaim) : null
    if (target?.kind !== 'smallRepair' || tenancyOf.get(target.costItemId) !== p.tenancyId) continue
    const before = out.get(target.costItemId)
    out.set(target.costItemId, { cents: (before?.cents ?? 0) + p.amountCents, lastOn: before && compareText(before.lastOn, p.date) > 0 ? before.lastOn : p.date })
  }
  return out
}

// Erstattungen der Mieter für Kleinreparaturen, die im Kalenderjahr zugeflossen sind (#982, seit #1035 aus den Zahlungen
// der Art „Forderung“): jede Zahlung mit `kleinreparatur:` im Jahr ihres Datums, nicht der gerechnete Anteil. Steuerlich
// sind sie Einnahmen aus Vermietung und Verpachtung im Jahr des Zuflusses (§ 8 Abs. 1 Satz 2, § 11 Abs. 1 EStG:
// „nachträgliche Kostenerstattungen“); die Reparatur bleibt in voller Höhe Werbungskosten. Gezählt wird nach der Form der
// Bestimmung, auch wenn die Position inzwischen gelöscht oder anders zugeordnet ist (Durchsicht des Entwurfs, M3: Geld vom
// Mieter fällt nie still aus der Steuer). Die Mietverhältnisse begrenzen auf den Bestand (Schnappschuss eines Objekts).
export function smallRepairIncome(
  tenancies: readonly Pick<Tenancy, 'id'>[],
  claimPayments: readonly Pick<Payment, 'tenancyId' | 'date' | 'amountCents' | 'designatedClaim'>[],
  year: number,
): number {
  return claimIncome(new Set(tenancies.map((t) => t.id)), claimPayments, [], year).smallRepairCents
}

// ---------- Verdacht auf Doppelzählung (Durchsicht M2) ----------

// Seit #1035 hat der Kontoabgleich das Ziel „Forderung“. Erfasst der Vermieter dieselbe Überweisung zusätzlich als Miete,
// zählt sie in der Steuer doppelt (als Miete und als Erstattung) und tilgt im Mietkonto Miete, die nicht gezahlt ist.
// Mietfuchs warnt deshalb weiter (Entwurf #982, 2.9): eine
// Mietzahlung desselben Mietverhältnisses in Höhe des gezahlten Betrags bis 14 Tage vor oder nach dem Tag der Zahlung,
// **und** im Monat dieser Mietzahlung ging mehr Miete ein als geschuldet (Gegenprüfung, Soll 2). Ohne die Überzahlung
// warnte jede regelmäßige Miete in Höhe der Erstattung (Garage 80 €, Reparatur 80 €).
export const SMALL_REPAIR_DOUBLE_DAYS = 14

export type SmallRepairDouble = { costItemId: string; paymentId: string; date: string; amountCents: number }

// Zahlungen und Reparaturen kommen wie gespeichert: Ein unlesbarer Tag ergibt keinen Treffer (`looseDayNumber`).

export function smallRepairDoubleCount(
  year: Pick<SmallRepairYear, 'tenancyId' | 'lines'>,
  payments: readonly Pick<Payment, 'id' | 'tenancyId' | 'date' | 'amountCents' | 'kind'>[],
  tenancy: SollTenancy,
  // #1035 K4: die einzelnen Zahlungen auf die Reparaturen; mit ihnen zählt jede Rate für sich, sonst nur die Summe am Tag
  // der letzten.
  claimPayments?: readonly Pick<Payment, 'tenancyId' | 'date' | 'amountCents' | 'designatedClaim'>[],
): SmallRepairDouble[] {
  const rents = payments.filter((p) => p.tenancyId === year.tenancyId && p.kind === 'rent')
  const overpaid = (month: string): boolean => {
    const received = rents.filter((p) => p.date.slice(0, 7) === month).reduce((sum, p) => sum + p.amountCents, 0)
    const owed = Object.values(monthSoll(tenancy, month)).reduce((sum, c) => sum + c, 0)
    return received > owed
  }
  const out: SmallRepairDouble[] = []
  for (const line of year.lines) {
    if (line.paidOn === null || line.paidCents === null) continue
    const designation = smallRepairDesignation(line.costItemId)
    const own = claimPayments?.filter((p) => p.tenancyId === year.tenancyId && p.designatedClaim === designation && p.amountCents > 0) ?? []
    const probes = own.length > 0 ? own.map((p) => ({ day: looseDayNumber(p.date), cents: p.amountCents })) : [{ day: looseDayNumber(line.paidOn), cents: line.paidCents }]
    const hit = probes
      .flatMap(({ day, cents }) => rents
        .filter((p) => p.amountCents === cents && Math.abs(looseDayNumber(p.date) - day) <= SMALL_REPAIR_DOUBLE_DAYS && overpaid(p.date.slice(0, 7)))
        .map((p) => ({ p, distance: Math.abs(looseDayNumber(p.date) - day) })))
      .sort((a, b) => a.distance - b.distance || compareText(a.p.date, b.p.date) || compareText(a.p.id, b.p.id))[0]?.p
    if (hit) out.push({ costItemId: line.costItemId, paymentId: hit.id, date: hit.date, amountCents: hit.amountCents })
  }
  return out
}

const dateText = (iso: string): string => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`

export function smallRepairDoubleText(d: SmallRepairDouble): string {
  return `Am ${dateText(d.date)} steht im Mietkonto eine Mietzahlung über ${euroText(d.amountCents)}, so viel, wie der Mieter auf diese Reparatur gezahlt hat, und in diesem Monat ging mehr Miete ein als geschuldet. Ist es dieselbe Überweisung, zählt sie doppelt: als Miete und als Erstattung. Bitte prüfen Sie, ob diese Zahlung die Erstattung ist; dann ordnen Sie sie im Mietkonto nicht als Miete zu.`
}

// Eine Reparatur außerhalb des Mietverhältnisses (Gegenprüfung, Kann): Neu zuordnen lehnt der Server ab
// (`guardSmallRepair`), aber ein später vorgezogenes Ende oder ein späterer Beginn lässt eine bestehende Zuordnung
// stehen. Die Übersicht nennt sie, damit der Vermieter Tag oder Mietverhältnis prüft.
export function smallRepairOutsideNotes(t: Pick<Tenancy, 'start' | 'end'>, year: Pick<SmallRepairYear, 'lines'>): string[] {
  return year.lines.flatMap((l) => {
    if (l.repairedOn < t.start) return [`Die Reparatur vom ${dateText(l.repairedOn)} liegt vor dem Beginn des Mietverhältnisses am ${dateText(t.start)}. Prüfen Sie den Tag der Reparatur oder die Zuordnung.`]
    if (t.end !== null && l.repairedOn > t.end) return [`Die Reparatur vom ${dateText(l.repairedOn)} liegt nach dem Ende des Mietverhältnisses am ${dateText(t.end)}. Prüfen Sie den Tag der Reparatur oder die Zuordnung.`]
    return []
  })
}

// ---------- Eingabe prüfen (Server und Formular) ----------

const isCents = (v: unknown, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= max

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
  if (!isCalendarDay(v.repairedOn)) return { problem: 'Kleinreparatur: Geben Sie den Tag der Reparatur an, etwa 15.03.2026.' }
  // #1035: Die Zahlung des Mieters steht nicht mehr an der Zuordnung, sondern im Mietkonto. Ein Rumpf, der sie hier
  // nennt (ein älterer Tab), wird abgelehnt statt still verworfen.
  if ((v.paidOn ?? undefined) !== undefined || (v.paidCents ?? undefined) !== undefined) return { problem: SMALL_REPAIR_PAID_ELSEWHERE }
  return { assignment: { tenancyId: v.tenancyId, repairedOn: v.repairedOn } }
}

export const SMALL_REPAIR_PAID_ELSEWHERE = 'Kleinreparatur: Was der Mieter gezahlt hat, erfassen Sie im Mietkonto als Zahlung der Art „Forderung“ für diese Reparatur. Laden Sie die Seite neu und speichern Sie erneut.'

// ---------- Warnungen zur Klausel (Entwurf 3) ----------

const euroText = (cents: number): string => `${(cents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`
const percentText = (tenths: number): string => `${(tenths / 10).toLocaleString('de-DE')} %`

// Die Rechtsprechung zur Kleinreparaturklausel prüft Formularverträge (§ 307 Abs. 1 BGB); eine einzeln ausgehandelte
// Vereinbarung ist keine Allgemeine Geschäftsbedingung (§ 305 Abs. 1 Satz 3 BGB). Jeder Satz zu Wohnraum sagt das.
const PREFORMULATED = 'Das gilt in einem vorformulierten Mietvertrag; eine einzeln ausgehandelte Vereinbarung kann anders zu beurteilen sein (§ 305 Abs. 1 Satz 3 BGB).'

// Was an der Klausel rechtlich angreifbar ist, je ein Satz mit Fundstelle (Durchsicht M3: nur selbst gelesene, Register
// in shared/law/practice.ts). Mietfuchs rechnet trotzdem nach dem Vertrag (außer ohne Jahresgrenze bei Wohnraum: dann
// nichts, gesicherte Rechtsprechung). Bei Gewerbe (Durchsicht S1) nur ein Hinweis, dass die Urteile Wohnraum betreffen;
// mit Option zur Umsatzsteuer (Durchsicht S2) dazu, dass die Erstattung Teil des steuerpflichtigen Entgelts ist.
export function smallRepairClauseNotes(clause: SmallRepairClause, options: { commercial?: boolean; opted?: boolean } = {}): string[] {
  const notes: string[] = []
  if (options.commercial) {
    notes.push('Die Urteile zu den Grenzen der Kleinreparaturklausel, auf die Mietfuchs sich stützt, betreffen Wohnraum. Bei Gewerberaum rechnet Mietfuchs deshalb nach Ihrem Vertrag, auch ohne Jahresgrenze, und warnt nicht vor zu hohen Grenzen.')
  } else {
    if (clause.yearCents === undefined && clause.yearPercentTenths === undefined) {
      notes.push(`Ohne Höchstbetrag für alle Kleinreparaturen eines Jahres ist die Klausel unwirksam (BGH VIII ZR 91/88, bestätigt in VIII ZR 129/91). ${PREFORMULATED} Mietfuchs rechnet dem Mieter deshalb nichts an.`)
    }
    const perRepair = valueAt(practiceSmallRepairPerRepair, LAW_AS_OF)
    if (clause.perRepairCents > perRepair) {
      notes.push(`Die Grenze je Reparatur von ${euroText(clause.perRepairCents)} liegt über ${euroText(perRepair)}. Das ist strittig: 120 € wurden gehalten (AG Neukölln 10 C 332/12) und verworfen (AG Bingen 25 C 19/13, das 75 bis 100 € für zulässig hielt). Ist die Grenze zu hoch, ist die ganze Klausel unwirksam, und der Mieter trägt nichts (§ 306 Abs. 2 BGB, keine geltungserhaltende Reduktion). ${PREFORMULATED} Mietfuchs rechnet nach Ihrem Vertrag.`)
    }
    const percent = valueAt(practiceSmallRepairYearPercent, LAW_AS_OF)
    if (clause.yearPercentTenths !== undefined && clause.yearPercentTenths > percent) {
      notes.push(`Die Jahresgrenze von ${percentText(clause.yearPercentTenths)} der Jahresmiete liegt über ${percentText(percent)}. Eine gesicherte Obergrenze gibt es nicht; Gerichte haben bis 8 % der Jahresmiete gehalten (AG Würzburg 13 C 670/10; der BGH referiert in VIII ZR 91/88 Grenzen bis 8 % ohne Beanstandung). Ist die Grenze zu hoch, ist die ganze Klausel unwirksam. ${PREFORMULATED} Mietfuchs rechnet nach Ihrem Vertrag.`)
    }
  }
  if (options.opted) {
    notes.push('Das Mietverhältnis ist mit Umsatzsteuer vermietet: Die Erstattung einer Kleinreparatur ist Teil des steuerpflichtigen Entgelts (§ 10 Abs. 1 Satz 2 UStG). Stellen Sie sie mit Umsatzsteuer in Rechnung und melden Sie die Steuer an; Mietfuchs rechnet die Umsatzsteuer auf die Erstattung nicht aus. Die Grenzen misst Mietfuchs am Nettobetrag, wenn die Position die Vorsteuer nennt.')
  }
  return notes
}

// Je Mietverhältnis mit Klausel oder zugeordneter Reparatur im Jahr (Route `GET /api/small-repairs`).
// `commercial` (Durchsicht S1), damit die Vorschau im Formular wie der Server rechnet.
export type SmallRepairOverviewRow = SmallRepairYear & { tenantName: string; unitName: string; clause: SmallRepairClause | null; notes: string[]; doubleCount: SmallRepairDouble[]; commercial: boolean }
