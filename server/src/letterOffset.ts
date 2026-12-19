// Aufrechnung eines Guthabens gegen offene Grundmiete im Anschreiben (#1013): was am Tag des Briefs offen ist, und was
// mit dem Versanddatum gebucht wird. Entwurf und Entscheidungen in
// docs/superpowers/specs/2026-12-04-aufrechnung-anschreiben-design.md, Abschnitt „Umsetzung“.
//
// Die Aufrechnung wirkt mit ihrer Erklärung (§ 388 BGB), die mit dem Zugang des Anschreibens wirksam wird (§ 130 BGB).
// Mietfuchs kennt den Zugang nicht und bucht zum Versanddatum, wie es auch die Einwendungsfrist ansetzt. Zwei gebundene
// Buchungen je Mieter halten Mietkonto und offene Posten zusammen: je Monat eine Miete über den aufgerechneten Teil der
// Grundmiete (bestimmt für diesen Monat und nur die Grundmiete) und eine Zahlung der Art „Abrechnung“ über die Summe mit
// umgekehrtem Vorzeichen, bestimmt für diese Abrechnung. Ihre Summe ist 0: Es fließt kein Geld.
import type { LetterOffset, StatementLetter } from '../../shared/types.ts'
import { calendarYearPeriod } from '../../shared/period.ts'
import { monthName } from '../../shared/monthlyInfo.ts'
import { baseRentArrears } from './calc.ts'
import { recordingStart } from './rentAllocation.ts'
import { snapshotFor, TenancyStartMissing } from './snapshot.ts'
import type { Stock } from './db/read.ts'
import type { Executor } from './db/client.ts'
import { insertEntityIn } from './db/repository.ts'
import { bindOffsetPayment, dropOffsetPayments } from './db/letterOffsets.ts'
import { openFrozen } from './frozenStand.ts'
import { euro } from '../../shared/costItem.ts'
import { compareText } from '../../shared/apportion.ts'

export const OFFSET_RENT_NOTE = 'Aufrechnung mit dem Guthaben aus der Abrechnung'
export const OFFSET_SETTLEMENT_NOTE = 'Guthaben aufgerechnet gegen offene Grundmiete'

// Der Bestand, wie er am Tag `day` war: nur Zahlungen bis zu diesem Tag und ohne `without` (die gebundenen Buchungen
// einer früheren Aufrechnung derselben Abrechnung, die gleich neu entstehen). Durchsicht M1: Gemessen wird am
// Versanddatum; eine spätere Zahlung ändert nicht, was beim Versand offen war (§ 389 BGB wirkt auf den Zugang zurück).
export function stockAsOf<P extends { id: string, date: string }, S extends { payments: P[] }>(stock: S, day: string, without: ReadonlySet<string> = new Set()): S {
  const payments = stock.payments.filter((p) => !without.has(p.id) && compareText(p.date, day) <= 0)
  return payments.length === stock.payments.length ? stock : { ...stock, payments }
}

// Die offene Grundmiete fälliger Monate eines Mietverhältnisses am Tag `day`, älteste zuerst, mit den Zahlungen bis zu
// diesem Tag (`stockAsOf`); fällig heißt fällig an diesem Tag (Durchsicht S3). Ohne erfasste Mietzahlung im Objekt führt
// Mietfuchs kein Mietkonto, dann ist nichts bekannt (leer).
export function openBaseRentOf(stock: Parameters<typeof snapshotFor>[0], propertyId: string, tenancyId: string, day: string, without: ReadonlySet<string> = new Set()): { month: string; cents: number }[] {
  return openBaseRentReader(stock, propertyId, day, without)(tenancyId)
}

// Dasselbe für mehrere Mietverhältnisse desselben Objekts am selben Tag (#651): Der Schnappschuss entsteht einmal, beim
// ersten Aufruf, statt je Mieter (bei einem großen Bestand rund 75 ms je Schnappschuss).
export function openBaseRentReader<S extends Parameters<typeof snapshotFor>[0]>(stock: S, propertyId: string, day: string, without: ReadonlySet<string> = new Set()): (tenancyId: string) => { month: string; cents: number }[] {
  const year = Number(day.slice(0, 4))
  let snapshot: ReturnType<typeof snapshotFor> | null | undefined
  const snapshotOnce = (): ReturnType<typeof snapshotFor> | null => {
    if (snapshot !== undefined) return snapshot
    try {
      const made = snapshotFor(stockAsOf(stock, day, without), propertyId, calendarYearPeriod(year))
      snapshot = recordingStart(made.payments, year).fromPayment ? made : null
    } catch (e) {
      if (!(e instanceof TenancyStartMissing)) throw e
      snapshot = null
    }
    return snapshot
  }
  return (tenancyId) => {
    const made = snapshotOnce()
    if (made === null) return []
    try {
      return baseRentArrears(made, tenancyId, { asOf: day })
    } catch (e) {
      if (e instanceof TenancyStartMissing) return []
      throw e
    }
  }
}

// Je Mieter, bei dem ein Monat der Aufrechnung inzwischen weniger offen ist als im Brief: der Inhalt der Rückfrage.
// `credit` (Durchsicht S1): Das Guthaben war beim Versand nicht mehr so hoch wie im Brief (schon ausgezahlt).
export type OffsetChange = { tenancyId: string; tenantName: string; months: { month: string; frozenCents: number; openCents: number }[]; credit?: { frozenCents: number; openCents: number } }
export type OffsetPlan = { tenancyId: string; tenantName: string; months: { month: string; cents: number }[]; changed: OffsetChange['months']; credit?: OffsetChange['credit'] }

// Was zu buchen ist: je Monat höchstens, was am Versanddatum offen war (gegen eine erloschene Forderung geht die
// Aufrechnung ins Leere, § 389 BGB; über das Offene hinaus entstünde ein Guthaben im Mietkonto, das der Brief nicht
// erklärt), und zusammen höchstens das Guthaben, das am Versanddatum noch offen war (`creditOf`, Durchsicht S1; ältester
// Monat zuerst, wie im Brief). Ohne `creditOf` gilt das Guthaben des Briefs.
export function planOffsets(letters: Readonly<Record<string, Pick<StatementLetter, 'offset'>>>, tenantNames: ReadonlyMap<string, string>, openOf: (tenancyId: string) => { month: string; cents: number }[], creditOf?: (tenancyId: string) => number): OffsetPlan[] {
  const out: OffsetPlan[] = []
  for (const [tenancyId, letter] of Object.entries(letters)) {
    const offset: LetterOffset | undefined = letter.offset
    if (!offset || offset.cents <= 0) continue
    const open = new Map(openOf(tenancyId).map((o) => [o.month, o.cents]))
    const creditNow = creditOf === undefined ? offset.cents : Math.max(0, creditOf(tenancyId))
    let room = creditNow
    const months: OffsetPlan['months'] = []
    const changed: OffsetChange['months'] = []
    for (const m of offset.months) {
      const now = Math.max(0, open.get(m.month) ?? 0)
      const cents = Math.min(m.cents, now, room)
      room -= cents
      if (cents > 0) months.push({ month: m.month, cents })
      if (now < m.cents) changed.push({ month: m.month, frozenCents: m.cents, openCents: now })
    }
    // Gegenprüfung (Kann): verglichen mit dem Guthaben des Briefs; auch ein schon ausgezahlter Rest weicht vom Brief ab.
    const credit = creditNow < offset.creditCents ? { frozenCents: offset.creditCents, openCents: creditNow } : undefined
    out.push({ tenancyId, tenantName: tenantNames.get(tenancyId) ?? '', months, changed, ...(credit ? { credit } : {}) })
  }
  return out
}

export const offsetChangesOf = (plans: readonly OffsetPlan[]): OffsetChange[] =>
  plans.filter((p) => p.changed.length > 0 || p.credit !== undefined)
    .map((p) => ({ tenancyId: p.tenancyId, tenantName: p.tenantName, months: p.changed, ...(p.credit ? { credit: p.credit } : {}) }))

// Der Satz der Rückfrage (409 `offsetChanged`). Ohne Rat zum Wiederöffnen: Ist der Brief verschickt, hilft das nicht
// (Durchsicht, Kann-Befund).
export function offsetChangedText(changes: readonly OffsetChange[]): string {
  const parts = changes.map((c) => {
    const items = c.months.map((m) => `${monthName(m.month)} im Brief ${euro(m.frozenCents)}, am Versanddatum offen ${euro(m.openCents)}`)
    if (c.credit) items.push(`Guthaben im Brief ${euro(c.credit.frozenCents)}, am Versanddatum noch offen ${euro(c.credit.openCents)}`)
    return `${c.tenantName}: ${items.join('; ')}`
  })
  return `Am Versanddatum war weniger offen, als das Anschreiben aufrechnet (${parts.join(' / ')}). ` +
    'Gebucht wird die Aufrechnung nur, soweit Miete und Guthaben an diesem Tag noch offen waren; den Rest des Guthabens zahlen Sie aus.'
}

// Die Buchungen einer Abrechnung als Zeilen, ohne Datenbank (auch für die Steuer in calc-steuer-aufrechnung.test.ts):
// je Monat eine Miete nur für die Grundmiete (`component`), dazu die Gegenbuchung der Abrechnung über die Summe.
export type OffsetBooking = { id: string; tenancyId: string; date: string; amountCents: number; kind: 'rent' | 'settlement'; designatedMonth?: string; designatedSettlement?: string; note: string; component: 'baseRent' | null }
export function offsetBookings(plans: readonly OffsetPlan[], target: { designation: string; sentAt: string }, newId: () => string): OffsetBooking[] {
  const out: OffsetBooking[] = []
  for (const plan of plans) {
    const total = plan.months.reduce((a, m) => a + m.cents, 0)
    if (total <= 0) continue
    for (const m of plan.months) {
      out.push({ id: newId(), tenancyId: plan.tenancyId, date: target.sentAt, amountCents: m.cents, kind: 'rent', designatedMonth: m.month, note: OFFSET_RENT_NOTE, component: 'baseRent' })
    }
    out.push({ id: newId(), tenancyId: plan.tenancyId, date: target.sentAt, amountCents: -total, kind: 'settlement', designatedSettlement: target.designation, note: OFFSET_SETTLEMENT_NOTE, component: null })
  }
  return out
}

// Die Buchungen einer Abrechnung neu anlegen (vorher entfernt `dropOffsetPayments` die bisherigen).
export async function bookOffsets(db: Executor, plans: readonly OffsetPlan[], target: { doc: string; designation: string; sentAt: string }, newId: () => string): Promise<void> {
  for (const b of offsetBookings(plans, target, newId)) {
    const { id, component, ...row } = b
    await insertEntityIn(db, 'payments', id, row)
    await bindOffsetPayment(db, id, b.tenancyId, target.doc, component)
  }
}

export { dropOffsetPayments }

// Die Aufrechnung je Mieter aus einem eingefrorenen Stand (`letters.*.offset`, FrozenExtract); ohne sie leer.
export function frozenOffsets(raw: unknown): Record<string, Pick<StatementLetter, 'offset'>> {
  const stand = openFrozen(raw)
  const letters: unknown = stand === null ? undefined : Reflect.get(stand, 'letters')
  if (letters === null || typeof letters !== 'object') return {}
  const out: Record<string, Pick<StatementLetter, 'offset'>> = {}
  for (const [tenancyId, letter] of Object.entries(letters)) {
    const offset: unknown = letter !== null && typeof letter === 'object' ? Reflect.get(letter, 'offset') : undefined
    if (offset === null || typeof offset !== 'object') continue
    const months: unknown = Reflect.get(offset, 'months')
    const cents: unknown = Reflect.get(offset, 'cents')
    const creditCents: unknown = Reflect.get(offset, 'creditCents')
    const openAfterCents: unknown = Reflect.get(offset, 'openAfterCents')
    if (!Array.isArray(months) || typeof cents !== 'number' || typeof creditCents !== 'number' || typeof openAfterCents !== 'number') continue
    const list = months.flatMap((m: unknown) => {
      const month: unknown = m !== null && typeof m === 'object' ? Reflect.get(m, 'month') : undefined
      const c: unknown = m !== null && typeof m === 'object' ? Reflect.get(m, 'cents') : undefined
      return typeof month === 'string' && typeof c === 'number' ? [{ month, cents: c }] : []
    })
    out[tenancyId] = { offset: { months: list, cents, creditCents, openAfterCents } }
  }
  return out
}
