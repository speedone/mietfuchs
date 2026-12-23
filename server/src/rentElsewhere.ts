// Mieteinzug in einem anderen Programm (#1119): welcher Monat an das Objekt kommt (`Property.rentElsewhereFrom`), und was
// die Rückfrage dazu sagt. Rein. Den Monat wählt niemand. Ohne erfasste Miete ist es der Beginn des ältesten Mietverhältnisses
// (dann war nie etwas geführt), sonst der Monat nach dem spätesten, den eine erfasste Mietzahlung tilgt, je Zahlung höchstens
// der Monat ihres Datums: Eine Vorauszahlung eines Mieters bleibt auch danach in ihrem Monat (rentAllocation.ts) und darf
// die übrigen nicht länger führen, sonst stünden deren Monate offen.
import { monthSpanText } from '../../shared/heatingPeriod.ts'
import { calendarYearPeriod } from '../../shared/period.ts'
import { euro } from '../../shared/operatingPower.ts'
import { compareText } from './apportion.ts'
import { CARETAKER_OFFSET_PREFIX } from './caretaker.ts'
import { rentOpenByMonth, rentSlicesOf, rentStatement, trackedTenancyOf } from './calc.ts'
import { untrackedArrears } from './installments.ts'
import { ledgerStatementsOfYear, type LedgerClosedSource } from './ledgerStatements.ts'
import { allocateRentPayments, ledgerTenancy, paymentsOfTenancy } from './rentAllocation.ts'
import { andList } from '../../shared/wording.ts'
import { storedClaimDesignation } from '../../shared/claims.ts'
import type { InstallmentPlan, Payment, StoredTenantClaim } from '../../shared/types.ts'
import { snapshotFor } from './snapshot.ts'
import { keepsLedgerIn } from './tenantClaims.ts'

type Source = Parameters<typeof snapshotFor>[0]
type QuestionSource = Source & LedgerClosedSource
// `guessed`: Die Zahlung nennt keinen Monat, die Tilgung hat ihn bestimmt.
export type EarliestElsewhere = { month: string; because?: { tenantName: string; month: string; paidOn?: string; guessed?: true } }

const nextMonth = (month: string): string => {
  const k = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7))
  return `${String(Math.floor(k / 12)).padStart(4, '0')}-${String((k % 12) + 1).padStart(2, '0')}`
}
const previousMonth = (month: string): string => {
  const k = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 2
  return `${String(Math.floor(k / 12)).padStart(4, '0')}-${String((k % 12) + 1).padStart(2, '0')}`
}
const later = (a: string, b: string): string => (compareText(a, b) >= 0 ? a : b)

const without = <S extends Source>(source: S, propertyId: string): S =>
  ({ ...source, properties: (source.properties ?? []).map((p) => (p.id === propertyId ? { ...p, rentElsewhereFrom: undefined } : p)) })

export function earliestElsewhere(source: Source, propertyId: string, today: string): EarliestElsewhere {
  const year = Number(today.slice(0, 4))
  const snapshot = snapshotFor(without(source, propertyId), propertyId, calendarYearPeriod(year))
  const starts = snapshot.tenancies.map((t) => t.start.slice(0, 7))
  const first = starts.reduce<string | null>((a, m) => (a === null || compareText(m, a) < 0 ? m : a), null)
  if (first === null) return { month: today.slice(0, 7) }
  const payments = snapshot.payments.filter((p) => p.caretakerOffset !== true).map((p) => ({ ...p, kind: p.kind ?? ('rent' as const) }))
  if (!keepsLedgerIn(payments, new Set(snapshot.tenancies.map((t) => t.id)), new Set(source.depositPaymentIds ?? []))) return { month: first }
  const named = new Set(snapshot.payments.filter((p) => p.designatedMonth).map((p) => p.id))
  let last: { until: string; month: string; tenantName: string; paidOn?: string; guessed?: true } | null = null
  for (const t of snapshot.tenancies) {
    for (const s of allocateRentPayments(ledgerTenancy(t, snapshot.payments, year, snapshot.tenancies), paymentsOfTenancy(snapshot.payments, t.id))) {
      // Auch eine Zahlung, die später zurückging: Ihr Monat war gezahlt und steht danach zu Recht offen.
      if (s.month === null || s.cents <= 0 || s.paymentId.startsWith(CARETAKER_OFFSET_PREFIX)) continue
      const paidIn = s.paidOn.slice(0, 7)
      const until = compareText(s.month, paidIn) < 0 ? s.month : paidIn
      if (last === null || compareText(until, last.until) > 0 || (until === last.until && compareText(s.paidOn, last.paidOn ?? '') > 0)) last = { until, month: s.month, tenantName: t.tenantName, paidOn: s.paidOn, ...(named.has(s.paymentId) ? {} : { guessed: true as const }) }
    }
    // Eine Ratenvereinbarung über Monatsmieten bleibt im Mietkonto; ihre Monate müssen geführt sein.
    for (const month of (t.deferredRent ?? []).flatMap((d) => d.parts.map((x) => x.month))) {
      if (last === null || compareText(month, last.until) > 0) last = { until: month, month, tenantName: t.tenantName }
    }
  }
  if (last === null) return { month: nextMonth(payments.filter((p) => p.kind === 'rent' && p.amountCents > 0).reduce((a, p) => later(a, p.date.slice(0, 7)), first)) }
  return { month: nextMonth(last.until), because: { tenantName: last.tenantName, month: last.month, ...(last.paidOn !== undefined ? { paidOn: last.paidOn } : {}), ...(last.guessed ? { guessed: true as const } : {}) } }
}

// Mehrere Mieter als Liste, einer je Zeile: Als Fließtext wird die Rückfrage bei zehn Mietern unlesbar. Die Rückfrage im
// Fenster behält Zeilenumbrüche (`.dialog-msg`, white-space: pre-line).
export const inLines = (items: readonly string[]): string => (items.length === 1 ? ` ${items[0]}. ` : `\n${items.map((x) => `• ${x}`).join('\n')}\n`)

export const germanDay = (iso: string): string => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`
const month = (m: string): string => monthSpanText([m])

// Der offene Rückstand des Objekts zum Tag, wie das Mietkonto ihn zeigt: mit den Abrechnungen, nach denen eine offene
// Vorauszahlung nicht mehr einzeln einforderbar ist. Dazu je Mietverhältnis Betrag und Monate.
type OpenOf = { tenancyId: string; tenantName: string; cents: number; text: string }
function openRent(source: QuestionSource, propertyId: string, today: string, only?: ReadonlySet<string>): { cents: number; list: string[]; rows: OpenOf[] } {
  const span = calendarYearPeriod(Number(today.slice(0, 4)))
  const snapshot = snapshotFor(source, propertyId, span)
  const options = { asOf: today, statements: ledgerStatementsOfYear(source, snapshot, propertyId, span) }
  const rows = snapshot.tenancies.filter((t) => only === undefined || only.has(t.id)).flatMap((t): OpenOf[] => {
    const s = rentStatement(snapshot, t.id, options)
    return s === null || s.openTotalCents <= 0 ? [] : [{ tenancyId: t.id, tenantName: t.tenantName, cents: s.openTotalCents, text: `${t.tenantName}: ${euro(s.openTotalCents)} (${monthSpanText(s.open.map((o) => o.month))})` }]
  })
  return { cents: rows.reduce((a, o) => a + o.cents, 0), list: rows.map((o) => o.text), rows }
}

// Was laut Mietkonto am Tag aus geführten Monaten offen ist, auch das Gestundete: so viel tilgt eine Verrechnung mit
// „Mietrückstand“ ohne gewählte Forderung höchstens (S2). Mehr stünde als Guthaben im Mietkonto, das nichts tilgt.
// `except`: die eigene bisherige Zahlung einer Buchung, die geändert wird.
export function openBeforeElsewhere(source: QuestionSource, propertyId: string, tenancyId: string, today: string, except?: string): number {
  const own = except === undefined ? source : { ...source, payments: source.payments.filter((p) => p.id !== except) }
  const span = calendarYearPeriod(Number(today.slice(0, 4)))
  const snapshot = snapshotFor(own, propertyId, span)
  const open = rentOpenByMonth(snapshot, tenancyId, { asOf: today, statements: ledgerStatementsOfYear(own, snapshot, propertyId, span) })
  return [...open.values()].reduce((a, c) => a + Math.max(0, c), 0)
}

// Mietrückstände aus dem anderen Programm, auf die hier gezahlt, verrechnet oder in Raten vereinbart ist (Teil 2, M3): Ohne
// die Angabe nähme die Forderung nichts mehr an, und die Buchungen stünden ohne sie da. Der Satz nennt sie und den Weg.
export type HeldSource = {
  tenancies: readonly { id: string; tenantName: string }[]; tenantClaims?: readonly StoredTenantClaim[]; claimPayments: readonly Payment[]
  depositPaymentIds?: readonly string[]; installmentPlans?: readonly { tenancyId: string; subject: string; designation?: string }[]
}
export function heldArrearsText(source: HeldSource, holds: (c: StoredTenantClaim) => boolean, consequence: string, afterwards = ''): string | null {
  const fromDeposit = new Set(source.depositPaymentIds ?? [])
  const held = (source.tenantClaims ?? []).filter((c) => c.kind === 'arrears' && holds(c)).flatMap((c) => {
    const designation = storedClaimDesignation(c.id)
    const paid = source.claimPayments.filter((p) => p.designatedClaim === designation)
    const days = (list: readonly Payment[]) => andList([...new Set(list.map((p) => p.date))].sort(compareText).map(germanDay))
    const [direct, offset] = [paid.filter((p) => !fromDeposit.has(p.id)), paid.filter((p) => fromDeposit.has(p.id))]
    const ways = [
      ...(direct.length > 0 ? [`die Zahlung${direct.length > 1 ? 'en' : ''} vom ${days(direct)} im Mietkonto unter „Zahlungseingänge“`] : []),
      ...(offset.length > 0 ? [`die Verrechnung${offset.length > 1 ? 'en' : ''} mit der Kaution vom ${days(offset)} in den Stammdaten beim Mietverhältnis unter „Mehr“ bei „Kaution führen“`] : []),
      ...((source.installmentPlans ?? []).some((p) => p.subject === 'claim' && p.designation === designation) ? ['die Ratenvereinbarung in den Stammdaten beim Mietverhältnis unter „Mehr“ bei „Ratenvereinbarung …“'] : []),
    ]
    return ways.length === 0 ? [] : [`${source.tenancies.find((t) => t.id === c.tenancyId)?.tenantName ?? 'Mietverhältnis'} (${euro(c.amountCents)}): ${andList(ways)}`]
  })
  return held.length === 0 ? null : `${consequence} Löschen Sie zuerst, was am Mietrückstand aus einem anderen Programm hängt: ${held.join('; ')}.${afterwards === '' ? '' : ` ${afterwards}`} Gespeichert wurde nichts.`
}

// #1185: Raten über Monatsmieten, die das Konto am Objekt nicht führt, je Mietverhältnis.
function untrackedRates(source: QuestionSource, propertyId: string, today: string, only: ReadonlySet<string>): Map<string, { cents: number; text: string; unrecorded: boolean }> {
  const plans: readonly InstallmentPlan[] = (source.installmentPlans ?? []).filter((p) => p.subject === 'arrears' && only.has(p.tenancyId))
  if (plans.length === 0) return new Map()
  const snapshot = snapshotFor(source, propertyId, calendarYearPeriod(Number(today.slice(0, 4))))
  return new Map([...new Set(plans.map((p) => p.tenancyId))].flatMap((id) => {
    const t = trackedTenancyOf(snapshot, id)
    const gone = t === undefined ? [] : plans.filter((p) => p.tenancyId === id).flatMap((p) => untrackedArrears(p, t, rentSlicesOf(snapshot, id), today))
    const from = gone.map((u) => u.from).sort(compareText)[0]
    const cents = gone.reduce((a, u) => a + u.cents, 0)
    return t === undefined || from === undefined ? [] : [[id, { cents, unrecorded: gone.some((u) => u.reason === 'unrecorded'), text: `${t.tenantName}: ${euro(cents)} (Mieten ab ${month(from)})` }] as const]
  }))
}

// Eine Wohnung wechselt das Objekt, und an einem von beiden steht die Angabe: Ihre Mieten folgen dem neuen Objekt, und Monate
// stehen auf einmal offen oder nicht mehr. Ihre Zahlungen bestimmen auch, ab wann ein Objekt als geführt gilt; deshalb nennt
// der Satz zusätzlich jeden übrigen Mieter beider Objekte, bei dem sich der offene Betrag ändert (Durchsicht M1). `null` ohne
// Mietverhältnis und ohne Unterschied.
export function movedUnitQuestion(before: QuestionSource, after: QuestionSource, unitId: string, today: string): string | null {
  const homeIn = (s: QuestionSource) => {
    const id = s.units.find((u) => u.id === unitId)?.propertyId
    return s.properties?.find((p) => p.id === id)
  }
  const [from, to] = [homeIn(before), homeIn(after)]
  if (!from || !to || from.id === to.id) return null
  const tenancyIds = new Set(after.tenancies.filter((t) => t.unitId === unitId).map((t) => t.id))
  if (tenancyIds.size === 0) return null
  // Das Häkchen am Objekt führt die Monate einer Ratenvereinbarung weiter (`earliestElsewhere`); hier steht der Monat am neuen
  // Objekt fest, und ein späterer ließe dessen übrige Mieten offen stehen. Deshalb nennt die Frage den Betrag (#1185).
  const heldBefore = untrackedRates(before, from.id, today, tenancyIds)
  const lost = [...untrackedRates(after, to.id, today, tenancyIds)].filter(([id, u]) => u.cents > (heldBefore.get(id)?.cents ?? 0)).map(([, u]) => u)
  const dropped = lost.map((u) => u.text)
  const noPlan = 'Verschieben Sie die Wohnung erst nach der letzten Rate, oder achten Sie selbst auf diese Zahlungen.'
  const droppedText = dropped.length === 0 ? '' : `In Raten vereinbart, noch nicht gezahlt und danach nicht mehr im Mietkonto:${inLines(dropped)}Mietfuchs erinnert dann nicht mehr an diese Raten. `
  // Ohne die Angabe an einem der Objekte fehlen im Mietkonto nur Monate vor der Erfassung des neuen oder nach seinem Übergang (#1188)
  if (from.rentElsewhereFrom === undefined && to.rentElsewhereFrom === undefined) return dropped.length === 0 ? null : `${lost.some((u) => u.unrecorded) ? 'Im neuen Objekt führt Mietfuchs die Mieten erst ab einem späteren Monat. ' : ''}${droppedText}${noPlan}`
  const others = [from.id, to.id].flatMap((id) => {
    const [was, is] = [before, after].map((s) => new Map(openRent(s, id, today).rows.map((r) => [r.tenancyId, r])))
    return [...new Set([...(was?.keys() ?? []), ...(is?.keys() ?? [])])].filter((t) => !tenancyIds.has(t)).flatMap((t) => {
      const [then, now] = [was?.get(t)?.cents ?? 0, is?.get(t)?.cents ?? 0]
      return then === now ? [] : [`${is?.get(t)?.tenantName ?? was?.get(t)?.tenantName ?? ''}: ${euro(now)} statt ${euro(then)}`]
    })
  })
  if (from.rentElsewhereFrom === to.rentElsewhereFrom && others.length === 0 && dropped.length === 0) return null
  const then = openRent(after, to.id, today, tenancyIds)
  const kept = (p: { rentElsewhereFrom?: string }): string => (p.rentElsewhereFrom === undefined ? 'führt Mietfuchs die Mieten' : `ziehen Sie die Mieten ab ${month(p.rentElsewhereFrom)} in einem anderen Programm ein`)
  return (`Im bisherigen Objekt ${kept(from)}, im neuen ${kept(to)}. Die Wohnung folgt der Angabe am neuen Objekt: ` +
    `Offen sind im Mietkonto danach ${euro(then.cents)} (bisher ${euro(openRent(before, from.id, today, tenancyIds).cents)})${then.list.length > 0 ? `:${inLines(then.list)}` : '. '}` +
    (droppedText === '' ? '' : `${droppedText}${lost.some((u) => u.unrecorded) ? noPlan : 'Führen Sie sie im anderen Programm weiter oder verschieben Sie die Wohnung erst nach der letzten Rate.'} `) +
    (others.length === 0 ? '' : `Mit den Zahlungen der Wohnung ändert sich, ab wann Mietfuchs die Mieten der Objekte führt. Bei den übrigen Mietern sind danach offen:${inLines(others)}`) +
    (to.rentElsewhereFrom === undefined && then.cents > 0 ? 'Sind diese Mieten eingegangen, erfassen Sie sie danach im Mietkonto des neuen Objekts über „Monate als bezahlt erfassen …“.' : '')).trim()
}

// Der Satz der Rückfrage, bevor die Angabe gesetzt (`from`) oder zurückgenommen (`null`) wird. `null`: Es ändert sich nichts,
// was jemand wissen müsste (kein Mietverhältnis).
export function elsewhereQuestion(source: QuestionSource, propertyId: string, today: string, earliest: EarliestElsewhere | null): string | null {
  const units = new Set(source.units.filter((u) => u.propertyId === propertyId).map((u) => u.id))
  if (!source.tenancies.some((t) => units.has(t.unitId))) return null
  const base = without(source, propertyId)
  if (earliest === null) {
    const now = openRent(source, propertyId, today).cents
    const then = openRent(base, propertyId, today).cents
    return 'Mietfuchs führt die Mieten dann wieder selbst. Monate ohne erfasste Zahlung stehen wieder offen: ' +
      `Der offene Betrag im Mietkonto beträgt danach ${euro(then)} (bisher ${euro(now)}). ` +
      'Sind diese Mieten eingegangen, erfassen Sie sie über „Monate als bezahlt erfassen …“ im Mietkonto oder über den Kontoauszug.'
  }
  const on = { ...base, properties: (base.properties ?? []).map((p) => (p.id === propertyId ? { ...p, rentElsewhereFrom: earliest.month } : p)) }
  const rest = openRent(on, propertyId, today)
  const because = earliest.because
  const open = `Der offene Betrag im Mietkonto beträgt danach ${euro(rest.cents)} (bisher ${euro(openRent(base, propertyId, today).cents)}).` +
    (rest.list.length === 0 ? '' : ` Offen bleiben:${inLines(rest.list)}Sind diese Mieten eingegangen, erfassen Sie sie im Mietkonto über „Monate als bezahlt erfassen …“.${because?.guessed && because.paidOn ? ` War die Zahlung vom ${germanDay(because.paidOn)} für einen früheren Monat, tragen Sie ihn zuerst an der Zahlung ein.` : ''}`)
  if (because === undefined) return `Mietfuchs führt dann keine Mieten dieses Objekts: kein Rückstand, keine Zahlungserinnerung. ${open} In der Abrechnung gelten die Vorauszahlungen laut Vertrag als gezahlt, und in der Steuerübersicht fehlen die Mieten.`
  const ahead = compareText(because.month, earliest.month) >= 0
  const why = because.paidOn === undefined
    ? `der letzte Monat der Ratenvereinbarung mit ${because.tenantName} ist ${month(because.month)}`
    : `die letzte erfasste Miete ist die für ${month(because.month)} von ${because.tenantName}, gezahlt am ${germanDay(because.paidOn)}`
  return `Mietfuchs führt die Mieten dieses Objekts dann nur bis ${month(previousMonth(earliest.month))}: ${why}. ${ahead ? 'Im Voraus Gezahltes bleibt in seinem Monat. ' : ''}Ab ${month(earliest.month)} gibt es keinen Rückstand und keine Zahlungserinnerung. ${open} ` +
    `In der Abrechnung gelten die Vorauszahlungen ab ${month(earliest.month)} laut Vertrag als gezahlt, und in der Steuerübersicht fehlen die Mieten ab diesem Monat${ahead ? ', soweit sie nicht hier erfasst sind' : ''}.`
}
