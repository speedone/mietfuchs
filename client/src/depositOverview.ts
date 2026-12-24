// Übersicht der Kautionen (#886), ohne DOM prüfbar (depositOverview.test.ts): je Mietverhältnis mit Kaution vereinbarte
// Höhe, Form, Zu- und Abflüsse und Stand, dazu Summen je Objekt. Rechnet nichts neu: Der Stand ist `depositState`
// (shared/deposit.ts, wie im Seitenfenster „Kaution“), Einbehalt und Auszahlung nach dem Auszug sind die der Aufstellung
// zum Auszug (`depositSettlement`), und welche Kaution nach dem Auszug noch nicht abgerechnet ist, sagt
// `depositsAfterMoveOut` wie „Demnächst fällig“ im Cockpit, ebenso der Hinweis auf den Erwerber.
import { compareName } from '../../shared/compareName.ts'
import { depositState, depositsAfterMoveOut, type DepositState } from '../../shared/deposit.ts'
import { fmtDate, fmtEuro } from './api'
import { DEPOSIT_HAND_OVER_CHECK_TEXT, DEPOSIT_HANDED_OVER_TEXT, DEPOSIT_OVER_TEXT, depositKindText, depositStanding, depositStatusLabel, type DepositStanding, HANDED_OVER_STATUS, formWithoutMoney, receivedOverAgreed, signedCents } from './depositForm'
import { DEPOSIT_ACQUIRER_ACTION, DEPOSIT_ACQUIRER_TEXT } from './upcomingView'
import { depositMayPassToAcquirer, handOverProblem, isArchived, passesToAcquirer } from '../../shared/archive.ts'
import { depositSettlement } from './depositSettlement'
import { DEPOSIT_FORM_LABELS, DEPOSIT_STATUS_LABELS } from './types'
import type { DepositEntry, DepositForm, Property, Tenancy, Unit } from './types'

// Was an einer Kaution zu tun ist: `settle` abrechnen (ausgezogen, laut den Buchungen liegt noch Geld), `settleOrHandOver`
// dasselbe bei einem Mietende am oder nach dem Übergang eines verkauften oder übertragenen Objekts (Satz und Regel wie im
// Cockpit, `depositMayPassToAcquirer`), `handOver` dem Erwerber übergeben (verkauft oder übertragen, der Mieter bleibt, laut den
// Buchungen oder laut Stammdaten liegt noch Geld, #1145, #1169), `checkHandOver` eine gebuchte Übergabe prüfen (das Objekt ist nicht
// als verkauft archiviert), `check` prüfen (ausgezogen ohne Buchung, laut Stammdaten noch erhalten).
// Umfang des Reiters „Kautionen“ (#991, Schritt 4): „Alle Objekte“ nur ab zwei nicht archivierten Objekten, sonst das
// gewählte. Eine Regel für den Reiter und die Kontextzeile der Seite (Durchsicht Schritt 4, C4).
export type DepositOverviewScope = 'property' | 'all'
export const depositScopeShown = (scope: DepositOverviewScope, properties: readonly Pick<Property, 'archivedOn'>[]): DepositOverviewScope =>
  properties.filter((p) => !isArchived(p)).length >= 2 ? scope : 'property'

export type DepositAttention = 'settle' | 'settleOrHandOver' | 'handOver' | 'checkHandOver' | 'check'
export const DEPOSIT_ATTENTION_LABELS: Record<DepositAttention, string> = {
  settle: 'abrechnen',
  settleOrHandOver: DEPOSIT_ACQUIRER_ACTION,
  handOver: 'noch dem Erwerber zu übergeben',
  checkHandOver: 'Übergabe prüfen',
  check: 'prüfen',
}
// Wie `archiveOpenItems` (shared/archive.ts): Mit dem Erwerber geht bei bleibendem Mieter auch die Kaution über
const HAND_OVER_TEXT = 'Das Objekt ist verkauft oder übertragen, und der Mieter bleibt. Übergeben Sie die Kaution dem Erwerber und belegen Sie die Übergabe; erhält der Mieter sie von ihm nicht, haften Sie weiter (§ 566a BGB).'
// Was nach dem Übergang an einen Erwerber mit der Kaution zu tun ist, solange laut den Buchungen noch Geld liegt; eine Regel
// für Marke und Knopf „Übergabe erfassen“ (#1169).
export function acquirerAttention(t: Pick<Tenancy, 'end'>, state: Pick<DepositState, 'derived' | 'balanceCents'>, archive: Pick<Property, 'archivedOn' | 'archiveReason'>, today: string): 'settleOrHandOver' | 'handOver' | null {
  if (!state.derived || state.balanceCents <= 0) return null
  if (t.end !== null && t.end <= today) return depositMayPassToAcquirer(t.end, archive) ? 'settleOrHandOver' : null
  return transferred(archive, today) ? 'handOver' : null
}
const transferred = (archive: Pick<Property, 'archivedOn' | 'archiveReason'>, today: string): boolean =>
  isArchived(archive) && (archive.archivedOn ?? '') <= today && passesToAcquirer(archive.archiveReason)
// Eine Übergabe ist gebucht, das Objekt aber nicht (mehr) als verkauft oder übertragen archiviert. Geklärt ist das, wenn die
// Buchung weg ist oder danach ebenso viel wieder einging.
export function handOverToCheck(entries: readonly DepositEntry[], archive: Pick<Property, 'archivedOn' | 'archiveReason'>): boolean {
  if (handOverProblem(archive) === null) return false
  let openCents = 0
  for (const e of [...entries].sort(byDate)) {
    if (e.kind === 'handedOver') openCents += e.amountCents
    else if (e.kind === 'received') openCents = Math.max(0, openCents - e.amountCents)
  }
  return openCents > 0
}
// Was von der vereinbarten Kaution noch fehlt; `null`, wenn nichts oder wenn sie zurückgezahlt oder dem Erwerber übergeben ist
export const depositMissing = (t: Tenancy, state: DepositState): number | null => {
  const agreed = t.depositCents ?? null
  return state.derived && agreed !== null && !formWithoutMoney(t) && state.status !== 'zurückgezahlt' && state.receivedCents < agreed ? agreed - state.receivedCents : null
}
// Beendet ist ein Mietverhältnis für die Kaution schon am letzten Miettag
export const depositEnded = (t: Pick<Tenancy, 'end'>, today: string): boolean => t.end !== null && t.end <= today
// Was an der Kaution eines Mietverhältnisses zu tun ist; `null`, wenn nichts. Dieselbe Regel für den Reiter „Kautionen“ und die
// Akte (#1168). `own`: nur die Buchungen dieses Mietverhältnisses.
export function depositAttention(t: Tenancy, own: readonly DepositEntry[], archive: Pick<Property, 'archivedOn' | 'archiveReason'>, today: string): DepositAttention | null {
  const state = depositState(t, own)
  const acquirer = acquirerAttention(t, state, archive, today)
  if (acquirer !== null) return acquirer
  if (handOverToCheck(own, archive)) return 'checkHandOver'
  if (depositsAfterMoveOut([t], own, today).length > 0) return 'settle'
  if (state.derived || (state.status !== 'erhalten' && state.status !== 'teilweise')) return null
  if (depositEnded(t, today)) return 'check'
  return !formWithoutMoney(t) && transferred(archive, today) ? 'handOver' : null
}
export const ACQUIRER_TEXTS = { settleOrHandOver: DEPOSIT_ACQUIRER_TEXT, handOver: HAND_OVER_TEXT } as const

// Ob eine Kaution noch besteht (#1252): Laut den Buchungen oder laut Stammdaten liegt etwas beim Vermieter, oder es ist noch etwas zu klären.
// Eine vereinbarte, von der noch nichts einging, gehört nicht dazu.
export const isDepositHeld = (r: Pick<DepositOverviewRow, 'balanceCents' | 'attention' | 'storedHeld'>): boolean => (r.balanceCents ?? 0) > 0 || r.attention !== null || r.storedHeld
// Dieselben Gruppen im Filter des Reiters und des Berichts
export const DEPOSIT_FILTER_GROUPS = { held: 'Bestand', status: 'Status', form: 'Kautionsart' } as const
export const DEPOSIT_HELD_LABELS = { yes: 'noch bestehend', no: 'nichts hinterlegt' } as const
export const DEPOSIT_FORMS: readonly { id: DepositForm | 'none'; label: string }[] = [
  ...(['account', 'pledged', 'guarantee', 'other'] as const).map((id) => ({ id, label: DEPOSIT_FORM_LABELS[id] })), { id: 'none', label: 'ohne Angabe' },
]
// Ein archiviertes Objekt steht im Reiter und im Bericht nur, solange dort eine Kaution liegt oder etwas zu tun ist
export const hasOpenDeposit = (rows: readonly Pick<DepositOverviewRow, 'balanceCents' | 'attention' | 'storedHeld'>[]): boolean =>
  rows.some(isDepositHeld)

export type DepositOverviewEntry = { id: string; date: string; label: string; cents: number; note: string }

export type DepositOverviewRow = {
  tenancyId: string
  tenantName: string
  unitName: string
  // „seit …“, „ab …“ oder „… bis …“
  period: string
  agreedCents: number | null
  formLabel: string | null
  form: DepositForm | null
  // false: keine Kautionsbuchung, es gilt der Stand aus den Stammdaten; die Beträge sind dann `null`.
  derived: boolean
  statusLabel: string
  standing: DepositStanding
  receivedCents: number | null
  interestCents: number | null
  // Verrechnet und an den Mieter ausgezahlt zusammen
  outCents: number | null
  // Dem Erwerber übergeben (#1169), nie als ausgezahlt gezählt
  handedOverCents: number | null
  balanceCents: number | null
  // Vereinbart, aber noch nicht eingegangen (nur mit Buchungen und bei einer Form, bei der Geld fließt)
  missingCents: number | null
  hold: { cents: number; note: string } | null
  payoutCents: number | null
  // Ausgezogen, und laut den Buchungen liegt noch Geld beim Vermieter (`depositsAfterMoveOut`)
  unsettled: boolean
  // Ausgezogen, auch wenn die Kaution abgerechnet ist
  ended: boolean
  attention: DepositAttention | null
  // Ohne Buchung, laut Stammdaten „erhalten“ oder „teilweise erhalten“ (zählt nicht im Stand laut Buchungen)
  storedHeld: boolean
  // Dem Erwerber übergeben, und das Objekt ist verkauft oder übertragen: Die Haftung bleibt (`depositFootnotes`)
  liable: boolean
  // Kurz; was für mehrere gilt, steht einmal unter der Tabelle (`depositFootnotes`)
  notes: string[]
  entries: DepositOverviewEntry[]
}

export type DepositOverviewTotals = {
  receivedCents: number
  interestCents: number
  outCents: number
  handedOverCents: number
  balanceCents: number
  // Vereinbarte Kautionen der laufenden und künftigen Mietverhältnisse
  agreedOpenCents: number
  unsettledCount: number
  unsettledCents: number
  // Ausgezogen ohne Buchung, laut Stammdaten noch erhalten: ob abgerechnet, ist ungewiss
  uncertainCount: number
  // Alle ohne Buchung mit dem Stand „erhalten“ oder „teilweise erhalten“, und ihre vereinbarte Kaution
  storedHeldCount: number
  storedHeldAgreedCents: number
}

// Laufend oder künftig, ohne vereinbarte Kaution, Form und Buchung: Sie stehen nicht in der Tabelle, aber darunter mit dem
// Weg zum Eintragen (Bedienwege #991); vorher fehlten sie im Reiter ohne jeden Hinweis.
export type DepositMissingRow = { tenancyId: string; tenantName: string; unitName: string }

const periodText = (t: Pick<Tenancy, 'start' | 'end'>, today: string): string =>
  t.end !== null ? `${fmtDate(t.start)} bis ${fmtDate(t.end)}` : t.start > today ? `ab ${fmtDate(t.start)}` : `seit ${fmtDate(t.start)}`

const byDate = (a: DepositEntry, b: DepositEntry): number => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)

export function depositOverview(
  tenancies: readonly Tenancy[],
  units: readonly Pick<Unit, 'id' | 'name'>[],
  entries: readonly DepositEntry[],
  today: string,
  // Archiv des Objekts, für den Hinweis auf den Erwerber (#802)
  archive: Pick<Property, 'archivedOn' | 'archiveReason'> = {},
): { rows: DepositOverviewRow[]; totals: DepositOverviewTotals; withoutDeposit: DepositMissingRow[] } {
  const unitName = new Map(units.map((u) => [u.id, u.name]))
  const open = new Map(depositsAfterMoveOut(tenancies, entries, today).map((d) => [d.tenancyId, d]))
  const rows = tenancies.flatMap((t): DepositOverviewRow[] => {
    const own = entries.filter((e) => e.tenancyId === t.id)
    const agreedCents = t.depositCents ?? null
    if (agreedCents === null && t.depositForm == null && own.length === 0) return []
    const state = depositState(t, own)
    const ended = depositEnded(t, today)
    const unsettled = open.has(t.id)
    const settlement = depositSettlement(t, own, undefined, today)
    const missing = depositMissing(t, state)
    const storedHeld = !state.derived && (state.status === 'erhalten' || state.status === 'teilweise')
    const check = storedHeld && ended
    const attention = depositAttention(t, own, archive, today)
    const bookFirst = storedHeld && attention === 'handOver'
    const notes: string[] = []
    if (missing !== null) notes.push(`noch nicht eingegangen: ${fmtEuro(missing)}`)
    if (state.derived && receivedOverAgreed(state, t)) notes.push(DEPOSIT_OVER_TEXT)
    if (unsettled && t.end !== null) notes.push(`ausgezogen am ${fmtDate(t.end)}, Kaution noch nicht abgerechnet`)
    if (bookFirst) notes.push('zuerst den Eingang buchen')
    if (check && t.end !== null) {
      notes.push(`ausgezogen am ${fmtDate(t.end)}; laut Stammdaten ${DEPOSIT_STATUS_LABELS[state.status]}, ohne Kautionsbuchung. Buchen Sie Rückzahlung oder Verrechnung im Fenster „Kaution“ über den Knopf in dieser Zeile, oder setzen Sie beim Mietverhältnis den „Kautionsstatus“ auf „zurückgezahlt“.`)
    }
    if (unsettled && settlement?.hold) notes.push(`einbehalten ${fmtEuro(settlement.hold.cents)} (${settlement.hold.note}), auszuzahlen ${fmtEuro(settlement.payoutCents)}`)
    return [{
      tenancyId: t.id,
      tenantName: t.tenantName,
      unitName: unitName.get(t.unitId) ?? '',
      period: periodText(t, today),
      agreedCents,
      formLabel: t.depositForm ? DEPOSIT_FORM_LABELS[t.depositForm] : null,
      form: t.depositForm ?? null,
      derived: state.derived,
      statusLabel: depositStatusLabel(state),
      standing: depositStanding(state),
      receivedCents: state.derived ? state.receivedCents : null,
      interestCents: state.derived ? state.interestCents : null,
      outCents: state.derived ? state.appliedCents + state.refundedCents : null,
      handedOverCents: state.derived ? state.handedOverCents : null,
      balanceCents: state.derived ? state.balanceCents : null,
      missingCents: missing,
      hold: settlement?.hold ?? null,
      payoutCents: settlement?.payoutCents ?? null,
      unsettled,
      ended,
      attention,
      storedHeld,
      liable: state.handedOverCents > 0 && handOverProblem(archive) === null,
      notes,
      entries: [...own].sort(byDate).map((e) => ({ id: e.id, date: e.date, label: depositKindText(e), cents: signedCents(e), note: e.note ?? '' })),
    }]
  })
  // Was zu tun ist, zuerst; dann laufende und künftige nach Einheit, dann frühere, zuletzt ausgezogene zuerst.
  const endOf = (r: DepositOverviewRow): string => tenancies.find((x) => x.id === r.tenancyId)?.end ?? ''
  const rank = (r: DepositOverviewRow): number => (r.unsettled ? 0 : r.attention !== null ? 1 : r.ended ? 3 : 2)
  rows.sort((a, b) => rank(a) - rank(b)
    || (rank(a) === 3 ? compareText(endOf(b), endOf(a)) : 0)
    || compareName(a.unitName, b.unitName)
    || compareName(a.tenantName, b.tenantName))
  const listed = new Set(rows.map((r) => r.tenancyId))
  const withoutDeposit = tenancies
    .filter((t) => !listed.has(t.id) && (t.end === null || t.end > today))
    .map((t) => ({ tenancyId: t.id, tenantName: t.tenantName, unitName: unitName.get(t.unitId) ?? '' }))
    .sort((a, b) => compareName(a.unitName, b.unitName) || compareName(a.tenantName, b.tenantName))
  return { rows, withoutDeposit, totals: depositTotals(rows) }
}

// Die langen Sätze zu den Marken, je einmal unter der Tabelle, dem Blatt und dem Bericht statt in jeder Zeile (Durchsicht #1169)
export function depositFootnotes(rows: readonly Pick<DepositOverviewRow, 'attention' | 'liable'>[]): string[] {
  const has = (a: DepositAttention): boolean => rows.some((r) => r.attention === a)
  return [
    has('settleOrHandOver') && `„${DEPOSIT_ATTENTION_LABELS.settleOrHandOver}“: ${ACQUIRER_TEXTS.settleOrHandOver}`,
    has('handOver') && `„${DEPOSIT_ATTENTION_LABELS.handOver}“: ${ACQUIRER_TEXTS.handOver}`,
    has('checkHandOver') && `„${DEPOSIT_ATTENTION_LABELS.checkHandOver}“: ${DEPOSIT_HAND_OVER_CHECK_TEXT}`,
    rows.some((r) => r.liable) && `„${HANDED_OVER_STATUS}“: ${DEPOSIT_HANDED_OVER_TEXT}`,
  ].filter((x) => x !== false)
}

// Die Summen über Zeilen, für ein Objekt oder die Auswahl eines Berichts (#1145)
export function depositTotals(rows: readonly DepositOverviewRow[]): DepositOverviewTotals {
  const sum = (pick: (r: DepositOverviewRow) => number | null): number => rows.reduce((s, r) => s + (pick(r) ?? 0), 0)
  return {
    receivedCents: sum((r) => r.receivedCents),
    interestCents: sum((r) => r.interestCents),
    outCents: sum((r) => r.outCents),
    handedOverCents: sum((r) => r.handedOverCents),
    balanceCents: sum((r) => r.balanceCents),
    agreedOpenCents: sum((r) => (r.ended ? null : r.agreedCents)),
    unsettledCount: rows.filter((r) => r.unsettled).length,
    unsettledCents: sum((r) => (r.unsettled ? r.balanceCents : null)),
    uncertainCount: rows.filter((r) => r.attention === 'check').length,
    storedHeldCount: rows.filter((r) => r.storedHeld).length,
    storedHeldAgreedCents: sum((r) => (r.storedHeld ? r.agreedCents : null)),
  }
}

// Der Satz unter der Tabelle: was bei Ihnen liegt, was davon abzurechnen ist und was ohne Buchung nicht mitzählt
// `booked` falsch: Keine hat eine Buchung, dann wäre „0,00 €“ geraten (Bericht #1145).
export function depositTotalsText(t: DepositOverviewTotals, booked = true): string {
  const tenants = (n: number): string => (n === 1 ? 'Mieter' : 'Mietern')
  return [
    booked ? `Laut den Kautionsbuchungen liegen bei Ihnen ${fmtEuro(t.balanceCents)}.` : 'Eine Kautionsbuchung ist hier nicht erfasst.',
    t.unsettledCount > 0 && `Davon bei ${t.unsettledCount} ausgezogenen ${tenants(t.unsettledCount)} noch nicht abgerechnet: ${fmtEuro(t.unsettledCents)}${t.uncertainCount > 0 ? `; bei ${t.uncertainCount} weiteren ohne Buchung ungewiss.` : '.'}`,
    t.unsettledCount === 0 && t.uncertainCount > 0 && `Bei ${t.uncertainCount} ausgezogenen ${tenants(t.uncertainCount)} ohne Buchung ist ungewiss, ob die Kaution abgerechnet ist.`,
    t.storedHeldCount > 0 && `Dazu ${t.storedHeldCount} ${t.storedHeldCount === 1 ? 'Kaution' : 'Kautionen'} ohne Buchung, laut Stammdaten erhalten oder teilweise erhalten (vereinbart ${fmtEuro(t.storedHeldAgreedCents)}).`,
  ].filter(Boolean).join(' ')
}

const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)
