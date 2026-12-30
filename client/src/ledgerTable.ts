// Die Listen des Mietkontos mit Suche, Filter, Gruppen, Druck und CSV (#1139, #1140): Übersicht je Mieter, sonstige
// Forderungen, Nachzahlungen und Guthaben aus Abrechnungen. Hier wird nichts gerechnet: Beträge und Texte kommen aus dem
// Mietkonto des Servers und aus ledgerView.ts, tenantClaimsView.ts und settlementClaimsView.ts.
import { fmtDate, fmtEuro } from './api'
import { RENT_UNKNOWN_STATUS, closingLines, creditYearsText, deferredText, fullyElsewhere, isElsewhereMonth, ledgerStartText, noRentOf, notDemandableNotes, possiblyMoreText, ownSollCents, rentElsewhereText, rentTransferText, rentUnclaimedText, rowStanding } from './ledgerView'
import { arrearsOffsetNote, claimView, payoutCents } from './settlementClaimsView'
import { centsSearchText, type TableSpec } from './tableView'
import { SUPERSEDED_TEXT } from './tenantClaimForm'
import { claimRowView, limitationText, unreadableClaimText } from './tenantClaimsView'
import type { NotDemandable, RentLedger, RentLedgerRow, SettlementClaim, TenantClaimView } from './types'
import { LIMITATION_IN_RATES } from './claimLetter'

const sum = <R,>(rows: readonly R[], pick: (r: R) => number | null): number | null => {
  const known = rows.map(pick).filter((c): c is number => c !== null)
  return known.length === 0 ? null : known.reduce((a, c) => a + c, 0)
}
const cents = (...list: (number | null)[]): string => list.flatMap((c) => (c === null ? [] : [centsSearchText(c)])).join(' ')
const joined = (parts: readonly (string | null | undefined | false)[]): string | null => parts.filter(Boolean).join(' ') || null
const sentences = (parts: readonly (string | null | undefined | false)[]): string[] => parts.filter((p): p is string => !!p)

// ---------- Mietkonto je Mieter ----------

export type LedgerStanding = 'arrears' | 'credit' | 'even' | 'unknown' | 'elsewhere'
// `even` umfasst auch „fällig seit …“ und „über die Abrechnung“: kein Rückstand, aber nicht „nichts offen“.
export const LEDGER_STANDING: Record<LedgerStanding, { label: string; order: number }> = {
  arrears: { label: 'Im Rückstand', order: 0 }, credit: { label: 'Vorausbezahlt', order: 1 }, even: { label: 'Kein Rückstand', order: 2 }, unknown: { label: 'Nicht erfasst', order: 3 },
  elsewhere: { label: 'In einem anderen Programm', order: 4 },
}
// `row`: die Zeile des Mietkontos; `null` bei einem Mietverhältnis, das vor dem Jahr endete. `null` in einem Betrag heißt
// nicht erfasst oder nicht bekannt, nie 0.
export type LedgerTableRow = {
  tenancyId: string; tenantName: string; unitName: string
  row: RentLedgerRow | null
  sollCents: number | null; paidCents: number | null; arrearsCents: number | null; notDemandableCents: number | null
  openingCents: number | null; closingCents: number | null; settlementCents: number | null
  // Was der Mieter außer der Miete schuldet: aus Abrechnungen und aus sonstigen Forderungen; `null`: nichts
  statementOpenCents: number | null; claimsOpenCents: number | null
  standing: LedgerStanding; status: string
  // Hinweise als einzelne Sätze; zu `notDemandable` steht auf dem Blatt ein kurzer Satz und die Erläuterung darunter
  notes: readonly string[]; notDemandable: readonly NotDemandable[]
  // Teile des Jahres sind nicht erfasst
  gaps: boolean
}

// Die Beträge stehen in ihren Spalten, der Status nennt sie nicht noch einmal.
function statusOf(row: RentLedgerRow, asOf: string | undefined): { standing: LedgerStanding; status: string } {
  const s = rowStanding(row, asOf)
  switch (s.kind) {
    case 'arrears': return { standing: 'arrears', status: 'im Rückstand' }
    case 'viaSettlement': return { standing: 'even', status: 'über die Abrechnung' }
    case 'rentUnknown': return { standing: 'unknown', status: RENT_UNKNOWN_STATUS }
    case 'credit': return { standing: 'credit', status: 'vorausbezahlt' }
    case 'dueAwaiting': return { standing: 'even', status: s.since ? `fällig seit ${fmtDate(s.since)}` : 'fällig' }
    case 'deferred': return { standing: 'even', status: 'gestundet (Ratenvereinbarung)' }
    case 'nothingDue': return { standing: 'even', status: 'noch nichts fällig' }
    case 'paidSoFar': return { standing: 'even', status: 'bisher bezahlt' }
    case 'paid': return { standing: 'even', status: 'vollständig bezahlt' }
    case 'elsewhere': return { standing: 'even', status: 'nichts offen erfasst' }
    case 'transferred': return { standing: 'even', status: 'nach dem Übergang' }
  }
}

// Offenes außerhalb der Miete je Mieter: Nachzahlungen und sonstige Forderungen, und was der Vermieter zurückzahlt.
type OtherOpen = { tenantName: string; unitName: string; statements: number; claims: number; owedStatements: number; owedClaims: number }
function otherOpenByTenancy(statements: readonly SettlementClaim[], claims: readonly TenantClaimView[]): Map<string, OtherOpen> {
  const map = new Map<string, OtherOpen>()
  const of = (c: { tenancyId: string; tenantName: string; unitName: string }): OtherOpen => {
    const own = map.get(c.tenancyId) ?? { tenantName: c.tenantName, unitName: c.unitName, statements: 0, claims: 0, owedStatements: 0, owedClaims: 0 }
    map.set(c.tenancyId, own)
    return own
  }
  for (const c of statements) { of(c).statements += demanded(c) ?? 0; of(c).owedStatements += owed(c) ?? 0 }
  for (const c of claims) { const open = openOf(c) ?? 0; of(c).claims += Math.max(open, 0); of(c).owedClaims += Math.max(-open, 0) }
  return map
}

export type LedgerInput = {
  claims: readonly SettlementClaim[]
  // Offene Posten und Forderungen, die die Seite im Jahr zeigt
  yearStatements?: readonly SettlementClaim[]
  yearClaims?: readonly TenantClaimView[]
  // Ratenvereinbarungen über den Rückstand, als Satz wie auf der Karte
  plans: readonly { tenancyId: string; text: string }[]
  currentYear: number
}
export function ledgerTableRows(ledger: RentLedger, { claims, yearStatements = [], yearClaims = [], plans, currentYear }: LedgerInput): LedgerTableRow[] {
  const others = otherOpenByTenancy(yearStatements, yearClaims)
  const openParts = (tenancyId: string): Pick<LedgerTableRow, 'statementOpenCents' | 'claimsOpenCents'> => ({
    statementOpenCents: others.get(tenancyId)?.statements || null, claimsOpenCents: others.get(tenancyId)?.claims || null,
  })
  const owedNote = (tenancyId: string): string | null => {
    const o = others.get(tenancyId)
    const amounts = [o && o.owedStatements > 0 && `${fmtEuro(o.owedStatements)} aus Abrechnungen`, o && o.owedClaims > 0 && `${fmtEuro(o.owedClaims)} aus sonstigen Forderungen`].filter(Boolean)
    return amounts.length > 0 ? `Zu erstatten: ${amounts.join(', ')}.` : null
  }
  const gapOf = new Map((ledger.rentGaps ?? []).map((g) => [g.tenancyId, possiblyMoreText(g)]))
  const inYear = ledger.rows.map((row): LedgerTableRow => {
    const due = row.months.filter((m) => m.sollCents > 0)
    // #1119: Monate, die ein anderes Programm führt, fehlen hier zu Recht; der Hinweis nennt sie, „nicht erfasst“ hieße Lücke.
    const away = row.rentElsewhere
    const isAway = (m: { month: number }): boolean => isElsewhereMonth(row, ledger.year, m.month)
    const missing = due.filter((m) => m.status === 'notRecorded' && !isAway(m)).length
    const sollCents = ownSollCents(row)
    const noRent = noRentOf(row) !== null
    const unknown = !noRent && missing === due.length && missing > 0 && row.paidYearCents === 0 && row.arrearsCents === 0
    const deferred = row.months.reduce((a, m) => a + (m.deferredCents ?? 0), 0)
    const more = (row.designatedOutside?.length ?? 0) > 0 || (row.offsetMissed?.length ?? 0) > 0 || row.vatParkingNotParking !== undefined
    const notes = sentences([
      rentElsewhereText(row, ledger.year), rentTransferText(row), rentUnclaimedText(row),
      ...plans.filter((p) => p.tenancyId === row.tenancyId).map((p) => p.text),
      gapOf.get(row.tenancyId),
      missing > 0 && !unknown && `${missing} ${missing === 1 ? 'Monat' : 'Monate'} nicht erfasst.`,
      ledgerStartText(row),
      deferred > 0 && `${deferredText({ deferredCents: deferred })}.`,
      row.arrearsCents > 0 && arrearsOffsetNote(claims, row.tenancyId, ledger.year, currentYear),
      owedNote(row.tenancyId),
      more && 'Weitere Hinweise stehen am Mietkonto des Mieters.',
    ])
    const base = {
      tenancyId: row.tenancyId, tenantName: row.tenantName, unitName: row.unitName, row, notes, notDemandable: row.notDemandable ?? [],
      settlementCents: row.settlementYearCents || null, ...openParts(row.tenancyId),
    }
    if (fullyElsewhere(row)) {
      return { ...base, sollCents: null, paidCents: null, arrearsCents: null, notDemandableCents: row.notDemandableCents || null, openingCents: null, closingCents: null, standing: 'elsewhere', status: 'in einem anderen Programm', gaps: true }
    }
    if (unknown) return { ...base, sollCents, paidCents: null, arrearsCents: null, notDemandableCents: null, openingCents: null, closingCents: null, standing: 'unknown', status: 'nicht erfasst', gaps: true }
    // Ausdrücklich 0 € vereinbart: Jede Zahlung ist vorausbezahlt. Ist gar nichts eingetragen, sagt es `rentUnknown`.
    const status = !noRent || row.arrearsCents > 0 ? statusOf(row, ledger.asOf)
      : row.closingBalanceCents > 0 && !row.rentUnknown ? { standing: 'credit' as const, status: 'vorausbezahlt' } : noRentOf(row) === 'zero' ? { standing: 'even' as const, status: '0 € Kaltmiete hinterlegt' }
        : { standing: 'unknown' as const, status: 'keine Kaltmiete hinterlegt' }
    return {
      ...base, ...status, gaps: missing > 0 || away !== undefined,
      sollCents: noRent ? null : sollCents, paidCents: noRent && row.paidYearCents === 0 ? null : row.paidYearCents,
      arrearsCents: noRent && row.arrearsCents === 0 ? null : row.arrearsCents, notDemandableCents: row.notDemandableCents || null,
      openingCents: row.rentUnknown ? null : row.openingBalanceCents || null, closingCents: row.rentUnknown || (noRent && row.closingBalanceCents === 0) ? null : closingLines(row, ledger.year)[0]?.cents ?? row.closingBalanceCents,
    }
  })
  const settled = new Map((ledger.settlementOnly ?? []).map((s) => [s.tenancyId, s]))
  const empty = { row: null, sollCents: null, paidCents: null, arrearsCents: null, notDemandableCents: null, openingCents: null, closingCents: null, notDemandable: [], gaps: false }
  const carried = (ledger.carriedOnly ?? []).map((c): LedgerTableRow => ({
    ...empty, ...openParts(c.tenancyId), tenancyId: c.tenancyId, tenantName: c.tenantName, unitName: c.unitName,
    arrearsCents: c.openCents, notDemandableCents: c.notDemandableCents || null, settlementCents: settled.get(c.tenancyId)?.settlementYearCents ?? null,
    standing: c.openCents > 0 ? 'arrears' : 'even', status: `${c.openCents > 0 ? 'im Rückstand' : 'über die Abrechnung'}, ausgezogen am ${fmtDate(c.end)}`,
    notes: sentences([gapOf.get(c.tenancyId), c.openCents > 0 && arrearsOffsetNote(claims, c.tenancyId, ledger.year, currentYear), owedNote(c.tenancyId)]), notDemandable: c.notDemandable ?? [],
  }))
  // #1288: ohne Rückstand (`null`), sonst stünden sie auch im Bericht „Mieteinnahmen“
  const credits = (ledger.creditOnly ?? []).map((c): LedgerTableRow => ({
    ...empty, ...openParts(c.tenancyId), tenancyId: c.tenancyId, tenantName: c.tenantName, unitName: c.unitName, closingCents: c.creditCents, settlementCents: settled.get(c.tenancyId)?.settlementYearCents ?? null,
    standing: 'credit', status: `zu viel gezahlt, ausgezogen am ${fmtDate(c.end)}`, notes: sentences([`Mehr Miete gezahlt als bis zum Mietende vereinbart, ${creditYearsText(c)}.`, owedNote(c.tenancyId)]),
  })).filter((c) => !carried.some((r) => r.tenancyId === c.tenancyId))
  // #1297: vor dem Jahr ausgezogen, nach dem Konto ausgeglichen, aber vielleicht nicht wirklich
  const uncertain = (ledger.rentGaps ?? []).filter((g) => g.end !== null && ![...carried, ...credits].some((r) => r.tenancyId === g.tenancyId)).map((g): LedgerTableRow => ({
    ...empty, ...openParts(g.tenancyId), tenancyId: g.tenancyId, tenantName: g.tenantName, unitName: g.unitName, settlementCents: settled.get(g.tenancyId)?.settlementYearCents ?? null,
    standing: 'unknown', status: `Rückstand möglich, ausgezogen am ${fmtDate(g.end ?? '')}`, notes: sentences([possiblyMoreText(g), owedNote(g.tenancyId)]),
  }))
  const known = new Set([...inYear, ...carried, ...credits, ...uncertain].map((r) => r.tenancyId))
  const former = [...settled.values()].filter((s) => !known.has(s.tenancyId)).map((s): LedgerTableRow => ({
    ...empty, ...openParts(s.tenancyId), tenancyId: s.tenancyId, tenantName: s.tenantName, unitName: s.unitName,
    settlementCents: s.settlementYearCents, standing: 'even', status: 'früheres Mietverhältnis, nur Abrechnung', notes: sentences([owedNote(s.tenancyId)]),
  }))
  return [...inYear, ...carried, ...credits, ...uncertain, ...former]
}

// Offenes von Mietern ohne Zeile im Mietkonto des Jahres (ausgezogen, nur noch ein Posten): Das Blatt nennt sie mit Betrag,
// sonst fehlte jemand auf der Frage „Wer schuldet mir wie viel?“.
export function openWithoutRow(rows: readonly LedgerTableRow[], statements: readonly SettlementClaim[], claims: readonly TenantClaimView[]): string[] {
  const known = new Set(rows.map((r) => r.tenancyId))
  return [...otherOpenByTenancy(statements, claims)].filter(([id, o]) => !known.has(id) && (o.statements > 0 || o.claims > 0 || o.owedStatements + o.owedClaims > 0)).map(([, o]) => {
    const amounts = [
      o.statements > 0 && `${fmtEuro(o.statements)} aus Abrechnungen offen`, o.claims > 0 && `${fmtEuro(o.claims)} aus sonstigen Forderungen offen`, o.owedStatements + o.owedClaims > 0 && `${fmtEuro(o.owedStatements + o.owedClaims)} zu erstatten`,
    ].filter(Boolean).join(', ')
    return `${o.tenantName}, ${o.unitName} (${amounts})`
  })
}
// Zahlungen, die in keiner Zeile stecken, mit Zahl und Betrag; Eingang und Auszahlung getrennt, sonst höben sie sich auf.
export function loosePaymentsText(list: readonly { cents: number }[], what: string): string | null {
  if (list.length === 0) return null
  const total = (sign: number) => list.reduce((a, p) => a + Math.max(sign * p.cents, 0), 0)
  const amounts = [total(1) > 0 && `${fmtEuro(total(1))} eingegangen`, total(-1) > 0 && `${fmtEuro(total(-1))} ausgezahlt`].filter(Boolean).join(', ')
  return `${list.length} ${list.length === 1 ? 'Zahlung' : 'Zahlungen'} ${what}${amounts ? ` (${amounts})` : ''}`
}

// Vorauszahlungen, die sich nicht mehr einzeln verlangen lassen: in der Zeile kurz, die Erläuterung einmal darunter.
const notDemandableShort = (r: LedgerTableRow): string[] => r.notDemandable.filter((n) => n.reason === 'creditedAsPaid')
  .map((n) => `Die Abrechnung ${n.label} rechnet ${fmtEuro(n.differenceCents ?? n.cents)} Vorauszahlung als gezahlt an, die nicht eingegangen sind.`)
const CREDITED_FOOTNOTE = 'Als gezahlt angerechnete Vorauszahlungen lassen sich nicht mehr einzeln verlangen. Ob eine berichtigte Abrechnung den Betrag noch einfordern kann, hängt an der Abrechnungsfrist (§ 556 Abs. 3 Satz 3 BGB); besprechen Sie das im Zweifel mit einer Beratung.'
const IN_STATEMENT_FOOTNOTE = 'Nicht mehr einzeln einforderbar: Eine nicht gezahlte Vorauszahlung steckt im Saldo der Abrechnung ihres Zeitraums; fordern Sie diesen, nicht die Vorauszahlung.'
const DEADLINE_FOOTNOTE = 'Nach Ablauf der Abrechnungsfrist lässt sich eine nicht gezahlte Vorauszahlung nicht mehr einzeln verlangen, nur noch über die Abrechnung.'
// Ein früheres Jahr: Der Rückstand ist der vom Jahresende, die übrigen offenen Beträge kommen vom heutigen Stand.
const PAST_YEAR_FOOTNOTE = (year: number): string => `Rückstand zum 31.12.${year}; offene Nachzahlungen und Forderungen nach dem heutigen Stand.`
const footnotes = (year: number, currentYear: number) => (rows: readonly LedgerTableRow[]): string[] => {
  const has = (reason: NotDemandable['reason']) => rows.some((r) => r.notDemandable.some((n) => n.reason === reason))
  const past = year < currentYear && rows.some((r) => r.statementOpenCents !== null || r.claimsOpenCents !== null)
  return [...(past ? [PAST_YEAR_FOOTNOTE(year)] : []), ...(has('inStatement') ? [IN_STATEMENT_FOOTNOTE] : []), ...(has('creditedAsPaid') ? [CREDITED_FOOTNOTE] : []), ...(has('deadlinePassed') ? [DEADLINE_FOOTNOTE] : [])]
}

export const ledgerTableSpec = (year: number, currentYear: number = year): TableSpec<LedgerTableRow> => ({
  key: (r) => r.tenancyId,
  text: (r) => [r.tenantName, r.unitName, r.status, cents(r.arrearsCents, r.sollCents, r.paidCents, r.closingCents, r.openingCents, r.settlementCents, r.statementOpenCents, r.claimsOpenCents)].join(' '),
  columns: [
    // Auf dem Blatt in einer Spalte, sonst wird es breiter als A4 quer
    { id: 'tenant', label: 'Mieter', value: (r) => r.tenantName, show: (r) => `${r.tenantName}\n${r.unitName}`, in: ['sort', 'print'] },
    { id: 'tenantName', label: 'Mieter', value: (r) => r.tenantName, in: ['csv'] },
    { id: 'unit', label: 'Wohnung', value: (r) => r.unitName, then: (r) => r.tenantName, in: ['sort', 'csv'] },
    { id: 'opening', label: `Übertrag aus ${year - 1}`, value: (r) => r.openingCents, format: 'cents', in: ['print', 'csv'] },
    { id: 'soll', label: `Soll ${year}`, value: (r) => r.sollCents, format: 'cents' },
    { id: 'paid', label: 'gezahlt', value: (r) => r.paidCents, format: 'cents' },
    { id: 'arrears', label: 'Rückstand', value: (r) => r.arrearsCents, format: 'cents' },
    { id: 'notDemandable', label: 'nicht mehr einzeln einforderbar', value: (r) => r.notDemandableCents, format: 'cents', in: ['print', 'csv'] },
    { id: 'closing', label: `Stand 31.12.${year}`, value: (r) => r.closingCents, format: 'cents' },
    { id: 'credit', label: 'vorausbezahlt', value: (r) => (r.standing === 'credit' ? r.closingCents : null), format: 'cents', in: ['csv'] },
    { id: 'statementOpen', label: 'Nachzahlungen offen', value: (r) => r.statementOpenCents, format: 'cents', in: ['print', 'csv'] },
    { id: 'claimsOpen', label: 'Forderungen offen', value: (r) => r.claimsOpenCents, format: 'cents', in: ['print', 'csv'] },
    // Nur in der Datei: Mit ihr wäre das Blatt breiter als A4 quer, und der Browser verkleinerte alles
    { id: 'settlement', label: 'gezahlt aus Abrechnungen', value: (r) => r.settlementCents, format: 'cents', in: ['csv'] },
    { id: 'status', label: 'Status', value: (r) => r.status, in: ['print', 'csv'] },
    { id: 'hint', label: 'Hinweis', value: (r) => r.notes.join(' ') || null, parts: (r) => [...r.notes, ...notDemandableShort(r)], in: ['print'] },
    { id: 'hintFull', label: 'Hinweis', value: (r) => joined([...r.notes, ...notDemandableNotes(r.notDemandable).map((n) => n.text)]), in: ['csv'] },
  ],
  groupings: [{ id: 'standing', label: 'Status', of: (r) => ({ key: r.standing, ...LEDGER_STANDING[r.standing] }) }],
  footnotes: footnotes(year, currentYear),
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
    { label: 'Nachzahlungen offen', format: 'cents', of: (rows) => sum(rows, (r) => r.statementOpenCents) },
    { label: 'Forderungen offen', format: 'cents', of: (rows) => sum(rows, (r) => r.claimsOpenCents) },
  ],
  filters: (Object.keys(LEDGER_STANDING) as LedgerStanding[]).map((s) => ({ id: s, label: LEDGER_STANDING[s].label, group: 'Status', test: (r: LedgerTableRow) => r.standing === s })),
})

// ---------- Sonstige Forderungen ----------

export const claimKey = (c: Pick<TenantClaimView, 'tenancyId' | 'designation'>): string => `${c.tenancyId}|${c.designation}`
const openOf = (c: TenantClaimView): number | null => (c.superseded || c.uncounted ? null : c.openCents)
export function claimTableSpec(today: string): TableSpec<TenantClaimView> {
  const remarks = (c: TenantClaimView): string[] => {
    const v = claimRowView(c)
    const limit = limitationText(c.limitation, today)
    return sentences([
      unreadableClaimText(c), v.paid && `${v.paid}.`, c.superseded && SUPERSEDED_TEXT, v.installment, limit?.text,
      limit && c.installmentPlanId !== undefined && c.limitation?.rule !== 'regular' && LIMITATION_IN_RATES,
    ])
  }
  const status = (c: TenantClaimView): string => claimRowView(c).badge.text
  return {
    key: claimKey,
    text: (c) => [c.tenantName, c.unitName, c.label, c.number ?? '', status(c), cents(c.amountCents, openOf(c))].join(' '),
    columns: [
      { id: 'tenant', label: 'Mieter', value: (c) => c.tenantName, then: (c) => c.date },
      { id: 'unit', label: 'Wohnung', value: (c) => c.unitName, in: ['print', 'csv'] },
      { id: 'claim', label: 'Forderung', value: (c) => c.label },
      { id: 'date', label: 'entstanden am', value: (c) => (c.dateUnreadable ? null : c.date), format: 'date', in: ['print', 'csv'] },
      { id: 'amount', label: 'Betrag', value: (c) => c.amountCents, format: 'cents' },
      { id: 'open', label: 'noch offen', value: openOf, format: 'cents', in: ['csv'] },
      { id: 'status', label: 'Stand', value: (c) => openOf(c), show: status },
      { id: 'hint', label: 'Hinweis', value: (c) => joined(remarks(c)), parts: (c) => [...(c.number !== undefined ? [`Nummer ${c.number}.`] : []), ...remarks(c)], in: ['print', 'csv'] },
      // #1250: im Druck steht sie im Hinweis, sonst hätte jede Liste ohne Nummern eine leere Spalte
      { id: 'number', label: 'Nummer', value: (c) => c.number ?? null, in: ['csv'] },
    ],
    groupings: [
      { id: 'tenant', label: 'Mieter', of: (c) => ({ key: c.tenancyId, label: `${c.tenantName} · ${c.unitName}` }) },
      { id: 'status', label: 'Stand', of: (c) => (c.superseded ? { key: 'superseded', label: 'Abgelöst', order: 3 } : c.uncounted ? { key: 'uncounted', label: 'Zählt nicht mit', order: 4 } : c.openCents > 0 ? { key: 'open', label: 'Offen', order: 0 } : c.openCents < 0 ? { key: 'over', label: 'Zu erstatten', order: 1 } : { key: 'settled', label: 'Beglichen', order: 2 }) },
    ],
    // Zu viel Gezahltes steht für sich: Es mindert nicht, was andere schulden (wie `claimsTotalText`).
    sums: [
      { label: 'Noch offen', format: 'cents', of: (list) => sum(list, (c) => Math.max(openOf(c) ?? 0, 0)) },
      { label: 'Zu erstatten', format: 'cents', of: (list) => sum(list, (c) => ((openOf(c) ?? 0) < 0 ? -c.openCents : null)) },
    ],
    filters: [
      { id: 'open', label: 'offen', group: 'Stand', test: (c) => !c.superseded && c.openCents > 0 },
      { id: 'over', label: 'zu erstatten', group: 'Stand', test: (c) => !c.superseded && c.openCents < 0 },
      { id: 'settled', label: 'beglichen oder abgelöst', group: 'Stand', test: (c) => c.superseded === true || (c.openCents === 0 && !c.uncounted) },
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
    // Auf dem Blatt „Guthaben 120,00 €“ wie auf der Seite, in der Datei dazu die Zahl mit Vorzeichen
    { id: 'due', label: 'Ergebnis', value: (c) => c.dueCents, format: 'cents', in: ['sort', 'csv'] },
    { id: 'result', label: 'Ergebnis', value: (c) => claimView(c).result, in: ['print'] },
    { id: 'resultText', label: 'Ergebnis in Worten', value: (c) => claimView(c).result, in: ['csv'] },
    { id: 'open', label: 'noch offen', value: demanded, format: 'cents', in: ['csv'] },
    { id: 'owed', label: 'noch zu erstatten', value: owed, format: 'cents', in: ['csv'] },
    { id: 'status', label: 'Stand', value: (c) => c.openCents, show: (c) => claimView(c).badge.text },
    {
      id: 'hint', label: 'Hinweis', in: ['print', 'csv'],
      value: (c) => {
        const v = claimView(c)
        return joined([
          c.sentAt === null && `Abgeschlossen am ${fmtDate(c.closedOn)}, ohne Versanddatum.`, c.tenancyEnd !== null && v.meta.includes('ausgezogen am') && `Ausgezogen am ${fmtDate(c.tenancyEnd)}.`,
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
