// Mieteinzug in einem anderen Programm (#1119): welcher Monat an das Objekt kommt (`Property.rentElsewhereFrom`), und was
// die Rückfrage dazu sagt. Rein. Den Monat wählt niemand: Es ist immer der früheste, ab dem kein erfasstes Geld verloren
// geht. Ohne erfasste Miete der Beginn des ältesten Mietverhältnisses (dann war nie etwas geführt), sonst der Monat nach
// dem letzten, den eine erfasste Mietzahlung in irgendeinem Mietverhältnis tilgt. Ein früherer nähme dieser Zahlung ihren
// Monat und machte sie zum Guthaben.
import { monthSpanText } from '../../shared/heatingPeriod.ts'
import { calendarYearPeriod } from '../../shared/period.ts'
import { euro } from '../../shared/operatingPower.ts'
import { compareText } from './apportion.ts'
import { CARETAKER_OFFSET_PREFIX } from './caretaker.ts'
import { rentLedger } from './calc.ts'
import { allocateRentPayments, ledgerTenancy, paymentsOfTenancy } from './rentAllocation.ts'
import { snapshotFor } from './snapshot.ts'
import { keepsLedgerIn } from './tenantClaims.ts'

type Source = Parameters<typeof snapshotFor>[0]
export type EarliestElsewhere = { month: string; because?: { tenantName: string; month: string; paidOn?: string } }

const nextMonth = (month: string): string => {
  const k = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7))
  return `${String(Math.floor(k / 12)).padStart(4, '0')}-${String((k % 12) + 1).padStart(2, '0')}`
}
const later = (a: string, b: string): string => (compareText(a, b) >= 0 ? a : b)

const without = (source: Source, propertyId: string): Source =>
  ({ ...source, properties: (source.properties ?? []).map((p) => (p.id === propertyId ? { ...p, rentElsewhereFrom: undefined } : p)) })

export function earliestElsewhere(source: Source, propertyId: string, today: string): EarliestElsewhere {
  const year = Number(today.slice(0, 4))
  const snapshot = snapshotFor(without(source, propertyId), propertyId, calendarYearPeriod(year))
  const starts = snapshot.tenancies.map((t) => t.start.slice(0, 7))
  const first = starts.reduce<string | null>((a, m) => (a === null || compareText(m, a) < 0 ? m : a), null)
  if (first === null) return { month: today.slice(0, 7) }
  const payments = snapshot.payments.filter((p) => p.caretakerOffset !== true).map((p) => ({ ...p, kind: p.kind ?? ('rent' as const) }))
  if (!keepsLedgerIn(payments, new Set(snapshot.tenancies.map((t) => t.id)), new Set(source.depositPaymentIds ?? []))) return { month: first }
  let last: { month: string; tenantName: string; paidOn?: string } | null = null
  for (const t of snapshot.tenancies) {
    for (const s of allocateRentPayments(ledgerTenancy(t, snapshot.payments, year, snapshot.tenancies), paymentsOfTenancy(snapshot.payments, t.id))) {
      // Auch eine Zahlung, die später zurückging: Ihr Monat war gezahlt und steht danach zu Recht offen.
      if (s.month === null || s.cents <= 0 || s.paymentId.startsWith(CARETAKER_OFFSET_PREFIX)) continue
      if (last === null || compareText(s.month, last.month) > 0 || (s.month === last.month && compareText(s.paidOn, last.paidOn ?? '') > 0)) last = { month: s.month, tenantName: t.tenantName, paidOn: s.paidOn }
    }
    // Eine Ratenvereinbarung über Monatsmieten bleibt im Mietkonto; ihre Monate müssen geführt sein.
    for (const month of (t.deferredRent ?? []).flatMap((d) => d.parts.map((x) => x.month))) {
      if (last === null || compareText(month, last.month) > 0) last = { month, tenantName: t.tenantName }
    }
  }
  if (last === null) return { month: nextMonth(payments.filter((p) => p.kind === 'rent' && p.amountCents > 0).reduce((a, p) => later(a, p.date.slice(0, 7)), first)) }
  return { month: nextMonth(last.month), because: { tenantName: last.tenantName, month: last.month, ...(last.paidOn !== undefined ? { paidOn: last.paidOn } : {}) } }
}

const germanDay = (iso: string): string => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`
const month = (m: string): string => monthSpanText([m])

// Der offene Rückstand des Objekts zum Tag, wie die Mietkonto-Seite ihn summiert.
function openCents(source: Source, propertyId: string, today: string): number {
  return rentLedger(snapshotFor(source, propertyId, calendarYearPeriod(Number(today.slice(0, 4)))), { asOf: today }).totals.openCents
}

// Der Satz der Rückfrage, bevor die Angabe gesetzt (`from`) oder zurückgenommen (`null`) wird. `null`: Es ändert sich nichts,
// was jemand wissen müsste (kein Mietverhältnis).
export function elsewhereQuestion(source: Source, propertyId: string, today: string, earliest: EarliestElsewhere | null): string | null {
  const units = new Set(source.units.filter((u) => u.propertyId === propertyId).map((u) => u.id))
  if (!source.tenancies.some((t) => units.has(t.unitId))) return null
  const base = without(source, propertyId)
  if (earliest === null) {
    const now = openCents(source, propertyId, today)
    const then = openCents(base, propertyId, today)
    return 'Mietfuchs führt die Mieten dann wieder selbst. Monate ohne erfasste Zahlung stehen wieder offen: ' +
      `Der offene Betrag im Mietkonto beträgt danach ${euro(then)} (bisher ${euro(now)}). ` +
      'Sind diese Mieten eingegangen, erfassen Sie sie über „Monate als bezahlt erfassen …“ im Mietkonto oder über den Kontoauszug.'
  }
  const on = { ...base, properties: (base.properties ?? []).map((p) => (p.id === propertyId ? { ...p, rentElsewhereFrom: earliest.month } : p)) }
  const rest = openCents(on, propertyId, today)
  const because = earliest.because
  const open = `Der offene Betrag im Mietkonto beträgt danach ${euro(rest)} (bisher ${euro(openCents(base, propertyId, today))}).`
  if (because === undefined) return `Mietfuchs führt dann keine Mieten dieses Objekts: kein Rückstand, keine Zahlungserinnerung. ${open} In der Abrechnung gelten die Vorauszahlungen laut Vertrag als gezahlt, und in der Steuerübersicht fehlen die Mieten.`
  const why = because.paidOn === undefined
    ? `der letzte Monat der Ratenvereinbarung mit ${because.tenantName} ist ${month(because.month)}`
    : `die letzte erfasste Miete ist die für ${month(because.month)} von ${because.tenantName}, gezahlt am ${germanDay(because.paidOn)}`
  return `Mietfuchs führt die Mieten dieses Objekts dann nur bis ${month(because.month)}: ${why}. Ab ${month(earliest.month)} gibt es keinen Rückstand und keine Zahlungserinnerung. ${open} ` +
    `In der Abrechnung gelten die Vorauszahlungen ab ${month(earliest.month)} laut Vertrag als gezahlt, und in der Steuerübersicht fehlen die Mieten ab diesem Monat.` +
    (compareText(earliest.month, nextMonth(today.slice(0, 7))) > 0 ? ' Die Zahlung reicht in die Zukunft; berichtigen Sie sie im Mietkonto, wenn der Wechsel früher war.' : '')
}
