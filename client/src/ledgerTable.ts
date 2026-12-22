// Die Listen des Mietkontos mit Suche, Filter, Gruppen, Druck und CSV (#1139, #1140): Übersicht je Mieter, sonstige
// Forderungen, Nachzahlungen und Guthaben aus Abrechnungen. Hier wird nichts gerechnet: Beträge und Texte kommen aus dem
// Mietkonto des Servers und aus ledgerView.ts, tenantClaimsView.ts und settlementClaimsView.ts.
import { fmtDate, fmtEuro } from './api'
import { closingLines, deferredText, ledgerStartText, ownSollCents, rentElsewhereText, rentUnclaimedText, rowStanding } from './ledgerView'
import { arrearsOffsetNote, claimView, payoutCents } from './settlementClaimsView'
import { centsSearchText, type TableSpec } from './tableView'
import { SUPERSEDED_TEXT } from './tenantClaimForm'
import { claimRowView, limitationText } from './tenantClaimsView'
import type { RentLedger, RentLedgerRow, SettlementClaim, TenantClaimView } from './types'
import { LIMITATION_IN_RATES } from './claimLetter'

const sum = <R,>(rows: readonly R[], pick: (r: R) => number | null): number | null => {
  const known = rows.map(pick).filter((c): c is number => c !== null)
  return known.length === 0 ? null : known.reduce((a, c) => a + c, 0)
}
const cents = (...list: (number | null)[]): string => list.flatMap((c) => (c === null ? [] : [centsSearchText(c)])).join(' ')
const joined = (parts: readonly (string | null | undefined | false)[]): string | null => parts.filter(Boolean).join(' ') || null

// ---------- Mietkonto je Mieter ----------

export type LedgerStanding = 'arrears' | 'credit' | 'even' | 'unknown' | 'elsewhere'
const STANDING: Record<LedgerStanding, { label: string; order: number }> = {
  arrears: { label: 'Im Rückstand', order: 0 }, credit: { label: 'Vorausbezahlt', order: 1 }, even: { label: 'Nichts offen', order: 2 }, unknown: { label: 'Nicht erfasst', order: 3 },
  elsewhere: { label: 'In einem anderen Programm', order: 4 },
}
// `row`: die Zeile des Mietkontos; `null` bei einem Mietverhältnis, das vor dem Jahr endete. `null` in einem Betrag heißt
// nicht erfasst oder nicht bekannt, nie 0.
export type LedgerTableRow = {
  tenancyId: string; tenantName: string; unitName: string
  row: RentLedgerRow | null
  sollCents: number | null; paidCents: number | null; arrearsCents: number | null; notDemandableCents: number | null
  openingCents: number | null; closingCents: number | null; settlementCents: number | null
  standing: LedgerStanding; status: string; note: string | null
  // Teile des Jahres sind nicht erfasst
  gaps: boolean
}

function statusOf(row: RentLedgerRow, asOf: string | undefined): { standing: LedgerStanding; status: string } {
  const s = rowStanding(row, asOf)
  switch (s.kind) {
    case 'arrears': return { standing: 'arrears', status: `${fmtEuro(s.cents)} offen` }
    case 'viaSettlement': return { standing: 'even', status: 'über die Abrechnung' }
    case 'credit': return { standing: 'credit', status: `${fmtEuro(s.cents)} vorausbezahlt` }
    case 'dueAwaiting': return { standing: 'even', status: s.since ? `fällig seit ${fmtDate(s.since)}` : 'fällig' }
    case 'nothingDue': return { standing: 'even', status: 'noch nichts fällig' }
    case 'paidSoFar': return { standing: 'even', status: 'bisher bezahlt' }
    case 'paid': return { standing: 'even', status: 'vollständig bezahlt' }
    case 'elsewhere': return { standing: 'even', status: 'nichts offen erfasst' }
  }
}

export function ledgerTableRows(ledger: RentLedger, { claims, plans, currentYear }: {
  claims: readonly SettlementClaim[]
  // Ratenvereinbarungen über den Rückstand, als Satz wie auf der Karte
  plans: readonly { tenancyId: string; text: string }[]
  currentYear: number
}): LedgerTableRow[] {
  const inYear = ledger.rows.map((row): LedgerTableRow => {
    const id = { tenancyId: row.tenancyId, tenantName: row.tenantName, unitName: row.unitName, row }
    const due = row.months.filter((m) => m.sollCents > 0)
    // #1119: Monate, die ein anderes Programm führt, fehlen hier zu Recht; der Hinweis nennt sie, „nicht erfasst“ hieße Lücke.
    const away = row.rentElsewhere
    const isAway = (m: { month: number }): boolean => away !== undefined && (away.from === null || `${ledger.year}-${String(m.month).padStart(2, '0')}` >= away.from)
    const missing = due.filter((m) => m.status === 'notRecorded' && !isAway(m)).length
    const sollCents = ownSollCents(row)
    const settlementCents = row.settlementYearCents || null
    const noRent = row.sollYearCents === 0
    const unknown = !noRent && missing === due.length && missing > 0 && row.paidYearCents === 0 && row.arrearsCents === 0
    const deferred = row.months.reduce((a, m) => a + (m.deferredCents ?? 0), 0)
    const others = (row.designatedOutside?.length ?? 0) > 0 || (row.offsetMissed?.length ?? 0) > 0 || row.vatParkingNotParking !== undefined
    const note = joined([
      rentElsewhereText(row, ledger.year), rentUnclaimedText(row),
      ...plans.filter((p) => p.tenancyId === row.tenancyId).map((p) => p.text),
      missing > 0 && !unknown && `${missing} ${missing === 1 ? 'Monat' : 'Monate'} nicht erfasst.`,
      ledgerStartText(row),
      deferred > 0 && `${deferredText({ deferredCents: deferred })}.`,
      row.arrearsCents > 0 && arrearsOffsetNote(claims, row.tenancyId, ledger.year, currentYear),
      others && 'Weitere Hinweise stehen am Mietkonto des Mieters.',
    ])
    if (away && due.every(isAway) && row.paidYearCents === 0 && row.arrearsCents === 0 && row.closingBalanceCents === 0) {
      return { ...id, sollCents: null, paidCents: null, arrearsCents: null, notDemandableCents: row.notDemandableCents || null, openingCents: null, closingCents: null, settlementCents, standing: 'elsewhere', status: 'in einem anderen Programm', note, gaps: true }
    }
    if (unknown) return { ...id, sollCents, paidCents: null, arrearsCents: null, notDemandableCents: null, openingCents: null, closingCents: null, settlementCents, standing: 'unknown', status: 'nicht erfasst', note, gaps: true }
    const status = noRent && row.arrearsCents === 0 ? { standing: 'unknown' as const, status: 'keine Kaltmiete hinterlegt' } : statusOf(row, ledger.asOf)
    return {
      ...id, ...status, note, gaps: missing > 0 || away !== undefined, settlementCents,
      sollCents: noRent ? null : sollCents, paidCents: noRent && row.paidYearCents === 0 ? null : row.paidYearCents,
      arrearsCents: noRent && row.arrearsCents === 0 ? null : row.arrearsCents, notDemandableCents: row.notDemandableCents || null,
      openingCents: row.openingBalanceCents || null, closingCents: noRent && row.closingBalanceCents === 0 ? null : closingLines(row, ledger.year)[0]?.cents ?? row.closingBalanceCents,
    }
  })
  const settled = new Map((ledger.settlementOnly ?? []).map((s) => [s.tenancyId, s]))
  const carried = (ledger.carriedOnly ?? []).map((c): LedgerTableRow => ({
    tenancyId: c.tenancyId, tenantName: c.tenantName, unitName: c.unitName, row: null, sollCents: null, paidCents: null, openingCents: null, closingCents: null,
    arrearsCents: c.openCents, notDemandableCents: c.notDemandableCents || null, settlementCents: settled.get(c.tenancyId)?.settlementYearCents ?? null,
    standing: c.openCents > 0 ? 'arrears' : 'even', status: `${c.openCents > 0 ? `${fmtEuro(c.openCents)} offen` : 'über die Abrechnung'}, ausgezogen am ${fmtDate(c.end)}`, note: null, gaps: false,
  }))
  const known = new Set([...inYear, ...carried].map((r) => r.tenancyId))
  const others = [...settled.values()].filter((s) => !known.has(s.tenancyId)).map((s): LedgerTableRow => ({
    tenancyId: s.tenancyId, tenantName: s.tenantName, unitName: s.unitName, row: null, sollCents: null, paidCents: null, arrearsCents: null, notDemandableCents: null, openingCents: null, closingCents: null,
    settlementCents: s.settlementYearCents, standing: 'even', status: 'früheres Mietverhältnis, nur Abrechnung', note: null, gaps: false,
  }))
  return [...inYear, ...carried, ...others]
}

export const ledgerTableSpec = (year: number): TableSpec<LedgerTableRow> => ({
  key: (r) => r.tenancyId,
  text: (r) => [r.tenantName, r.unitName, r.status, cents(r.arrearsCents, r.sollCents, r.paidCents, r.closingCents)].join(' '),
  columns: [
    { id: 'tenant', label: 'Mieter', value: (r) => r.tenantName },
    { id: 'unit', label: 'Wohnung', value: (r) => r.unitName, then: (r) => r.tenantName },
    { id: 'opening', label: `Übertrag aus ${year - 1}`, value: (r) => r.openingCents, format: 'cents', in: ['print', 'csv'] },
    { id: 'soll', label: `Soll ${year}`, value: (r) => r.sollCents, format: 'cents' },
    { id: 'paid', label: 'gezahlt', value: (r) => r.paidCents, format: 'cents' },
    { id: 'arrears', label: 'Rückstand', value: (r) => r.arrearsCents, format: 'cents' },
    { id: 'notDemandable', label: 'nicht mehr einzeln einforderbar', value: (r) => r.notDemandableCents, format: 'cents', in: ['print', 'csv'] },
    { id: 'closing', label: `Stand 31.12.${year}`, value: (r) => r.closingCents, format: 'cents' },
    // Auf dem Blatt sagt es der Stand („500,00 € vorausbezahlt“)
    { id: 'credit', label: 'vorausbezahlt', value: (r) => (r.standing === 'credit' ? r.closingCents : null), format: 'cents', in: ['csv'] },
    { id: 'settlement', label: 'aus Abrechnungen', value: (r) => r.settlementCents, format: 'cents', in: ['print', 'csv'] },
    { id: 'status', label: 'Stand', value: (r) => r.status, in: ['print', 'csv'] },
    { id: 'hint', label: 'Hinweis', value: (r) => r.note, in: ['print', 'csv'] },
  ],
  groupings: [{ id: 'standing', label: 'Stand', of: (r) => ({ key: r.standing, ...STANDING[r.standing] }) }],
  sums: [
    { label: 'Soll', format: 'cents', of: (rows) => sum(rows, (r) => r.sollCents) },
    {
      label: 'gezahlt', format: 'cents', of: (rows) => sum(rows, (r) => r.paidCents),
      note: (rows) => {
        const n = rows.filter((r) => r.gaps).length
        return n === 0 ? null : `bei ${n} ${n === 1 ? 'Mietverhältnis' : 'Mietverhältnissen'} nicht oder nur teilweise erfasst`
      },
    },
    { label: 'Rückstand', format: 'cents', of: (rows) => sum(rows, (r) => r.arrearsCents) },
  ],
  filters: (Object.keys(STANDING) as LedgerStanding[]).map((s) => ({ id: s, label: STANDING[s].label, group: 'Stand', test: (r: LedgerTableRow) => r.standing === s })),
})

// ---------- Sonstige Forderungen ----------

export const claimKey = (c: Pick<TenantClaimView, 'tenancyId' | 'designation'>): string => `${c.tenancyId}|${c.designation}`
const openOf = (c: TenantClaimView): number | null => (c.superseded ? null : c.openCents)
export function claimTableSpec(today: string): TableSpec<TenantClaimView> {
  const remarks = (c: TenantClaimView): string | null => {
    const v = claimRowView(c)
    const limit = limitationText(c.limitation, today)
    return joined([
      v.paid && `${v.paid}.`, c.superseded && SUPERSEDED_TEXT, v.installment, limit?.text,
      limit && c.installmentPlanId !== undefined && c.limitation?.rule !== 'regular' && LIMITATION_IN_RATES,
    ])
  }
  const status = (c: TenantClaimView): string => claimRowView(c).badge.text
  return {
    key: claimKey,
    text: (c) => [c.tenantName, c.unitName, c.label, status(c), cents(c.amountCents, openOf(c))].join(' '),
    columns: [
      { id: 'tenant', label: 'Mieter', value: (c) => c.tenantName, then: (c) => c.date },
      { id: 'unit', label: 'Wohnung', value: (c) => c.unitName, in: ['print', 'csv'] },
      { id: 'claim', label: 'Forderung', value: (c) => c.label },
      { id: 'date', label: 'entstanden am', value: (c) => c.date, format: 'date', in: ['print', 'csv'] },
      { id: 'amount', label: 'Betrag', value: (c) => c.amountCents, format: 'cents' },
      { id: 'open', label: 'noch offen', value: openOf, format: 'cents', in: ['csv'] },
      { id: 'status', label: 'Stand', value: (c) => openOf(c), show: status },
      { id: 'hint', label: 'Hinweis', value: remarks, in: ['print', 'csv'] },
    ],
    groupings: [
      { id: 'tenant', label: 'Mieter', of: (c) => ({ key: c.tenancyId, label: `${c.tenantName} · ${c.unitName}` }) },
      { id: 'status', label: 'Stand', of: (c) => (c.superseded ? { key: 'superseded', label: 'Abgelöst', order: 3 } : c.openCents > 0 ? { key: 'open', label: 'Offen', order: 0 } : c.openCents < 0 ? { key: 'over', label: 'Zu erstatten', order: 1 } : { key: 'settled', label: 'Beglichen', order: 2 }) },
    ],
    // Zu viel Gezahltes steht für sich: Es mindert nicht, was andere schulden (wie `claimsTotalText`).
    sums: [
      { label: 'Noch offen', format: 'cents', of: (list) => sum(list, (c) => Math.max(openOf(c) ?? 0, 0)) },
      { label: 'Zu erstatten', format: 'cents', of: (list) => sum(list, (c) => ((openOf(c) ?? 0) < 0 ? -c.openCents : null)) },
    ],
    filters: [
      { id: 'open', label: 'offen', group: 'Stand', test: (c) => !c.superseded && c.openCents > 0 },
      { id: 'over', label: 'zu erstatten', group: 'Stand', test: (c) => !c.superseded && c.openCents < 0 },
      { id: 'settled', label: 'beglichen oder abgelöst', group: 'Stand', test: (c) => c.superseded === true || c.openCents === 0 },
    ],
  }
}

// ---------- Nachzahlungen und Guthaben aus Abrechnungen ----------

// Was von der Nachzahlung offen ist, und was der Vermieter auszahlt (ohne den Teil, der sich mit dem Rückstand ausgleicht)
const demanded = (c: SettlementClaim): number | null => (c.openCents > 0 ? c.openCents : null)
const owed = (c: SettlementClaim): number | null => { const p = payoutCents(c); return p < 0 ? -p : null }
export const settlementClaimTableSpec: TableSpec<SettlementClaim> = {
  key: (c) => c.key,
  text: (c) => [c.tenantName, c.unitName, claimView(c).meta, claimView(c).badge.text, cents(c.dueCents, c.openCents)].join(' '),
  columns: [
    { id: 'tenant', label: 'Mieter', value: (c) => c.tenantName, then: (c) => c.periodTo },
    { id: 'unit', label: 'Wohnung', value: (c) => c.unitName, in: ['print', 'csv'] },
    { id: 'statement', label: 'Abrechnung', value: (c) => c.periodTo, then: (c) => c.label, show: (c) => c.label },
    { id: 'sent', label: 'versandt am', value: (c) => c.sentAt, format: 'date', in: ['print', 'csv'] },
    { id: 'due', label: 'Ergebnis', value: (c) => c.dueCents, format: 'cents' },
    { id: 'open', label: 'noch offen', value: demanded, format: 'cents', in: ['csv'] },
    { id: 'owed', label: 'noch zu erstatten', value: owed, format: 'cents', in: ['csv'] },
    { id: 'status', label: 'Stand', value: (c) => c.openCents, show: (c) => claimView(c).badge.text },
    {
      id: 'hint', label: 'Hinweis', in: ['print', 'csv'],
      value: (c) => {
        const v = claimView(c)
        return joined([
          `${v.result}.`, c.sentAt === null && `Abgeschlossen am ${fmtDate(c.closedOn)}, ohne Versanddatum.`, c.tenancyEnd !== null && v.meta.includes('ausgezogen am') && `Ausgezogen am ${fmtDate(c.tenancyEnd)}.`,
          v.later && `${v.later}.`, v.paid && `${v.paid}.`, v.offset, v.installment,
        ])
      },
    },
  ],
  groupings: [
    { id: 'statement', label: 'Abrechnung', of: (c) => ({ key: c.designation, label: c.label, order: c.periodTo }) },
    { id: 'tenant', label: 'Mieter', of: (c) => ({ key: c.tenancyId, label: `${c.tenantName} · ${c.unitName}` }) },
  ],
  sums: [
    { label: 'Nachzahlungen offen', format: 'cents', of: (list) => sum(list, demanded) },
    { label: 'Guthaben zu erstatten', format: 'cents', of: (list) => sum(list, owed) },
  ],
  filters: [
    { id: 'open', label: 'Nachzahlung offen', group: 'Stand', test: (c) => c.openCents > 0 },
    { id: 'owed', label: 'zu erstatten', group: 'Stand', test: (c) => owed(c) !== null },
    { id: 'settled', label: 'ausgeglichen', group: 'Stand', test: (c) => c.openCents <= 0 && owed(c) === null },
  ],
}
