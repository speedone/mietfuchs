// Übersicht der Kautionen (#886), ohne DOM prüfbar (depositOverview.test.ts): je Mietverhältnis mit Kaution vereinbarte
// Höhe, Form, Zu- und Abflüsse und Stand, dazu Summen je Objekt. Rechnet nichts neu: Der Stand ist `depositState`
// (shared/deposit.ts, wie im Seitenfenster „Kaution“), Einbehalt und Auszahlung nach dem Auszug sind die der Aufstellung
// zum Auszug (`depositSettlement`), und welche Kaution nach dem Auszug noch nicht abgerechnet ist, sagt
// `depositsAfterMoveOut` wie „Demnächst fällig“ im Cockpit.
import { compareName } from '../../shared/compareName.ts'
import { depositState, depositsAfterMoveOut } from '../../shared/deposit.ts'
import { fmtDate, fmtEuro } from './api'
import { depositKindText, depositStatusLabel, formWithoutMoney, signedCents } from './depositForm'
import { depositSettlement } from './depositSettlement'
import { DEPOSIT_FORM_LABELS, DEPOSIT_STATUS_LABELS } from './types'
import type { DepositEntry, Tenancy, Unit } from './types'

export type DepositOverviewEntry = { id: string; date: string; label: string; cents: number; note: string }

export type DepositOverviewRow = {
  tenancyId: string
  tenantName: string
  unitName: string
  // „seit …“, „ab …“ oder „… bis …“
  period: string
  agreedCents: number | null
  formLabel: string | null
  // false: keine Kautionsbuchung, es gilt der Stand aus den Stammdaten; die Beträge sind dann `null`.
  derived: boolean
  statusLabel: string
  receivedCents: number | null
  interestCents: number | null
  // Verrechnet und an den Mieter ausgezahlt zusammen
  outCents: number | null
  balanceCents: number | null
  // Vereinbart, aber noch nicht eingegangen (nur mit Buchungen und bei einer Form, bei der Geld fließt)
  missingCents: number | null
  hold: { cents: number; note: string } | null
  payoutCents: number | null
  // Ausgezogen, und laut den Buchungen liegt noch Geld beim Vermieter (`depositsAfterMoveOut`)
  unsettled: boolean
  // Hervorgehoben: `unsettled`, oder ausgezogen ohne Buchung mit dem Stand „erhalten“ bzw. „teilweise erhalten“
  highlight: boolean
  notes: string[]
  entries: DepositOverviewEntry[]
}

export type DepositOverviewTotals = {
  receivedCents: number
  interestCents: number
  outCents: number
  balanceCents: number
  // Vereinbarte Kautionen der laufenden und künftigen Mietverhältnisse
  agreedOpenCents: number
  unsettledCount: number
  unsettledCents: number
}

const periodText = (t: Pick<Tenancy, 'start' | 'end'>, today: string): string =>
  t.end !== null ? `${fmtDate(t.start)} bis ${fmtDate(t.end)}` : t.start > today ? `ab ${fmtDate(t.start)}` : `seit ${fmtDate(t.start)}`

const byDate = (a: DepositEntry, b: DepositEntry): number => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)

export function depositOverview(
  tenancies: readonly Tenancy[],
  units: readonly Pick<Unit, 'id' | 'name'>[],
  entries: readonly DepositEntry[],
  today: string,
): { rows: DepositOverviewRow[]; totals: DepositOverviewTotals } {
  const unitName = new Map(units.map((u) => [u.id, u.name]))
  const open = new Map(depositsAfterMoveOut(tenancies, entries, today).map((d) => [d.tenancyId, d]))
  const rows = tenancies.flatMap((t): DepositOverviewRow[] => {
    const own = entries.filter((e) => e.tenancyId === t.id)
    const agreedCents = t.depositCents ?? null
    if (agreedCents === null && t.depositForm == null && own.length === 0) return []
    const state = depositState(t, own)
    const ended = t.end !== null && t.end <= today
    const unsettled = open.has(t.id)
    const settlement = depositSettlement(t, own, undefined, today)
    const missing = state.derived && agreedCents !== null && !formWithoutMoney(t) && state.status !== 'zurückgezahlt' && state.receivedCents < agreedCents
      ? agreedCents - state.receivedCents : null
    const storedHeld = !state.derived && ended && (state.status === 'erhalten' || state.status === 'teilweise')
    const notes: string[] = []
    if (missing !== null) notes.push(`noch nicht eingegangen: ${fmtEuro(missing)}`)
    if (unsettled && t.end !== null) notes.push(`ausgezogen am ${fmtDate(t.end)}, Kaution noch nicht abgerechnet`)
    if (storedHeld && t.end !== null) notes.push(`ausgezogen am ${fmtDate(t.end)}; laut Stammdaten ${DEPOSIT_STATUS_LABELS[state.status]}, ohne Kautionsbuchung`)
    if (unsettled && settlement?.hold) notes.push(`einbehalten ${fmtEuro(settlement.hold.cents)} (${settlement.hold.note}), auszuzahlen ${fmtEuro(settlement.payoutCents)}`)
    return [{
      tenancyId: t.id,
      tenantName: t.tenantName,
      unitName: unitName.get(t.unitId) ?? '',
      period: periodText(t, today),
      agreedCents,
      formLabel: t.depositForm ? DEPOSIT_FORM_LABELS[t.depositForm] : null,
      derived: state.derived,
      statusLabel: depositStatusLabel(state),
      receivedCents: state.derived ? state.receivedCents : null,
      interestCents: state.derived ? state.interestCents : null,
      outCents: state.derived ? state.appliedCents + state.refundedCents : null,
      balanceCents: state.derived ? state.balanceCents : null,
      missingCents: missing,
      hold: settlement?.hold ?? null,
      payoutCents: settlement?.payoutCents ?? null,
      unsettled,
      highlight: unsettled || storedHeld,
      notes,
      entries: [...own].sort(byDate).map((e) => ({ id: e.id, date: e.date, label: depositKindText(e), cents: signedCents(e), note: e.note ?? '' })),
    }]
  })
  // Was zu tun ist, zuerst; dann laufende und künftige nach Einheit, dann frühere, zuletzt ausgezogene zuerst.
  const ended = (r: DepositOverviewRow): boolean => {
    const t = tenancies.find((x) => x.id === r.tenancyId)
    return t?.end != null && t.end <= today
  }
  const endOf = (r: DepositOverviewRow): string => tenancies.find((x) => x.id === r.tenancyId)?.end ?? ''
  const rank = (r: DepositOverviewRow): number => (r.highlight ? 0 : ended(r) ? 2 : 1)
  rows.sort((a, b) => rank(a) - rank(b)
    || (rank(a) === 2 ? compareText(endOf(b), endOf(a)) : 0)
    || compareName(a.unitName, b.unitName)
    || compareName(a.tenantName, b.tenantName))
  const sum = (pick: (r: DepositOverviewRow) => number | null): number => rows.reduce((s, r) => s + (pick(r) ?? 0), 0)
  return {
    rows,
    totals: {
      receivedCents: sum((r) => r.receivedCents),
      interestCents: sum((r) => r.interestCents),
      outCents: sum((r) => r.outCents),
      balanceCents: sum((r) => r.balanceCents),
      agreedOpenCents: sum((r) => (ended(r) ? null : r.agreedCents)),
      unsettledCount: open.size,
      unsettledCents: [...open.values()].reduce((s, d) => s + d.balanceCents, 0),
    },
  }
}

const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)
