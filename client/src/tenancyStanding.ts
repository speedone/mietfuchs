// „Stand des Mietverhältnisses“ (#1140): ein Blatt zu **einem** Mietverhältnis mit Mietkonto, Abrechnungen, sonstigen
// Forderungen, Raten und Kaution, zum Weitergeben oder für die eigenen Unterlagen. Ohne DOM (tenancyStanding.test.ts),
// gezeichnet in components/RentLetter.tsx, geöffnet im Druckfenster des Mietkontos (RentLetterDrawer.tsx).
//
// **Keine zweite Rechnung.** Mietkonto, Posten, Forderungen und Raten kommen vom Server, wie die Seite sie zeigt; der Stand der
// Kaution ist `depositState` (shared/deposit.ts) wie im Fenster „Kaution führen“. Hier wird gewählt und beschrieben.
//
// **Nur heute.** Posten, Forderungen, Raten und Kaution gibt es nur mit dem Stand von heute; ein früherer Tag für das
// Mietkonto allein mischte zwei Stände auf einem Blatt.
//
// **Nur dieser Vertrag.** Jede Liste wird hier nach `tenancyId` gefiltert, nicht beim Aufrufer. Notizen (Forderung, Raten,
// Kautionsbuchung) und der vorgemerkte Einbehalt sind intern und fehlen.
//
// **Nichts verrechnet, nichts erklärt.** Rückstand, Nachzahlung, Guthaben und Kaution stehen getrennt und ohne Gesamtsumme:
// Aufrechnen müsste der Vermieter erklären (§ 388 BGB). Damit das Blatt weder mahnt noch anerkennt, hat es keine Anrede,
// keine Bitte um Zahlung und keine Unterschrift, nennt keine Rechtsfolge und spricht von Mieter und Vermieter, nicht von „Ihnen“.
import { everyClaim } from '../../shared/claims.ts'
import { depositState } from '../../shared/deposit.ts'
import { monthSpanText } from '../../shared/heatingPeriod.ts'
import { statedInSettlement } from '../../shared/notDemandable.ts'
import { dayText, fmtDate, fmtEuro } from './api'
import { depositStatusLabel, formWithoutMoney } from './depositForm'
import { ratePaidParts } from '../../shared/installments.ts'
import { arrearsPlanLine, otherwiseText, rateStateLabel } from './installmentForm'
import { rentUnknownText, fullyElsewhere, transferredText, unclaimedText, withoutRentAfterTransfer } from './ledgerView'
import { monthLabel } from './monthText'
import { frameOf, whereOf, type Head, type LetterInput } from './rentLetter'
import { claimsForYear, claimView } from './settlementClaimsView'
import { claimRowView, claimsTotalText } from './tenantClaimsView'
import { DEPOSIT_FORM_LABELS } from './types'
import type { DepositEntry, InstallmentPlanView, Property, RentStatementView, SettlementClaim, SettlementClaims, Tenancy, TenantClaims } from './types'

export type StandingTable = { label: string; head: { text: string; num?: true }[] | null; rows: string[][] }
export type StandingSection = { title: string; tables: { before?: string; table: StandingTable }[]; notes: string[] }
export type TenancyStanding = {
  head: Head
  // Kein Brief: ohne Unterschrift (`depositSenderMissing` liest das Feld)
  signature: ''
  subject: string
  facts: StandingTable
  sections: StandingSection[]
  closing: string[]
  footnote: string
}
// Was das Druckfenster dafür lädt, immer für heute.
export type StandingData = { view: RentStatementView; settlements: SettlementClaims; claims: TenantClaims; plans: readonly InstallmentPlanView[]; deposits: readonly DepositEntry[] }
export type TenancyStandingInput = Omit<LetterInput, 'tenancy' | 'property' | 'view'> & StandingData & {
  tenancy: Tenancy
  property: Pick<Property, 'name' | 'address' | 'rentElsewhereFrom'> | null
}

const NONE = '-'
const lines = (label: string, rows: string[][]): StandingTable => ({ label, head: null, rows })
const asOfOf = (i: Pick<TenancyStandingInput, 'view'>): string => i.view.reminder.asOf

export const tenancyStandingTitle = (i: Pick<TenancyStandingInput, 'view' | 'tenancy'>): string => `Stand Mietverhältnis ${i.tenancy.tenantName} ${fmtDate(asOfOf(i))}`

// Zusammenhängende Monate in einem Eintrag: Der Text dazu ist eine Spanne und gälte sonst auch für die Lücke.
function runs(list: readonly { month: string; cents: number }[]): { months: string[]; cents: number }[] {
  const at = (m: string): number => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7))
  const out: { months: string[]; cents: number }[] = []
  for (const x of list) {
    const run = out.at(-1)
    const before = run?.months.at(-1)
    if (run && before !== undefined && at(before) + 1 === at(x.month)) {
      run.months.push(x.month)
      run.cents += x.cents
    } else out.push({ months: [x.month], cents: x.cents })
  }
  return out
}

// Offene Vorauszahlungen, die nur noch über eine Abrechnung laufen und dort noch nicht stehen (#1213): Was die erteilte
// Abrechnung schon im Saldo führt, steht als Nachzahlung da und bliebe hier auch nach deren Bezahlung stehen.
export function notInStatementCents(s: Pick<RentStatementView['statement'], 'row' | 'account'>): number {
  if (s.account === null) return 0
  return Math.max(0, s.account.notDemandableCents - statedInSettlement(s.account.notDemandable ?? s.row?.notDemandable ?? []))
}

// Auch für die Akte (#1168, tenancyFile.ts): Sie zeigt dieselben Sätze, wo ein Stand fehlt oder nur zum Teil gilt.
// `here`: wo der Leser den Stand sucht; das Druckblatt spricht von sich, die Akte nicht.
export function rentSection(i: Pick<TenancyStandingInput, 'view' | 'tenancy' | 'property'>, here = 'auf diesem Blatt'): StandingSection {
  const s = i.view.statement
  const asOf = asOfOf(i)
  const { row, account, recording } = s
  const title = 'Mietkonto'
  const only = (text: string): StandingSection => ({ title, tables: [], notes: [text] })
  // Vor dem Jahr ausgezogen gibt es keine Zeile; dann sagt nur die Angabe am Objekt, ob ein anderes Programm die Mieten führt.
  const from = i.property?.rentElsewhereFrom
  const goneElsewhere = row === null && from !== undefined && i.tenancy.end !== null && i.tenancy.end.slice(0, 7) >= from
  if ((row && fullyElsewhere(row)) || (account === null && goneElsewhere)) return only(`Die Mieten dieses Mietverhältnisses werden in einem anderen Programm geführt. Ihr Stand steht nicht ${here}.`)
  if (account === null && i.tenancy.start > asOf) {
    const starts = `Das Mietverhältnis beginnt am ${fmtDate(i.tenancy.start)}.`
    if (recording.rentReceivedCents <= 0) return only(from !== undefined && i.tenancy.start.slice(0, 7) >= from ? `${starts} Die Mieten werden in einem anderen Programm geführt.` : `${starts} Fällige Mieten gibt es noch nicht.`)
    return { title, tables: [{ table: lines('Stand des Mietkontos', [['Miete schon eingegangen', fmtEuro(recording.rentReceivedCents)]]) }], notes: [starts] }
  }
  // #1161: Wem diese Mieten zu zahlen sind, bleibt offen: Der Vermieter wechselt erst mit der Eintragung im Grundbuch (§ 566 BGB).
  const transferredNote = row ? transferredText(row, s.year) : null
  const transferred = transferredNote === null ? [] : [transferredNote]
  if (row && withoutRentAfterTransfer(row) && row.paidYearCents === 0 && s.openTotalCents === 0 && (account === null || account.closingBalanceCents === 0)) return only(transferred.join(' '))
  if (row && account && row.sollYearCents === 0 && row.paidYearCents === 0 && s.openTotalCents === 0 && account.closingBalanceCents === 0) return only('Für dieses Mietverhältnis ist keine Miete hinterlegt.')
  // Ohne jede Mietzahlung im Objekt ist „offen“ keine Auskunft: Erfasst hat sie niemand, und frühere Jahre zählt das Konto nicht.
  if (!recording.rentRecorded) return only(`Für dieses Objekt sind keine Mietzahlungen erfasst. Ob Mieten offen sind, steht deshalb nicht ${here}.`)
  if (account === null) return only('Für dieses Mietverhältnis sind keine Mieten erfasst.')

  const elsewhere = row?.rentElsewhere !== undefined || goneElsewhere
  const rows: string[][] = []
  if (row) rows.push([`Miete eingegangen ${s.year}`, fmtEuro(row.paidYearCents)])
  if (row && i.view.depositRentCents > 0) rows.push(['davon aus der Kaution', fmtEuro(i.view.depositRentCents)])
  rows.push([`Rückstand aus fälligen Monaten${elsewhere ? ', soweit hier erfasst' : ''}`, fmtEuro(s.openTotalCents)])
  if (account.deferredCents > 0) rows.push(['Laut Ratenvereinbarung gestundet, zählt nicht als Rückstand', fmtEuro(account.deferredCents)])
  const notInStatement = notInStatementCents(s)
  if (notInStatement > 0) rows.push(['Vorauszahlungen, nicht mehr einzeln einforderbar (über die Abrechnung)', fmtEuro(notInStatement)])
  let awaited = false
  for (const mo of s.months) {
    const cents = mo.openCents - (mo.deferredCents ?? 0)
    if (mo.status !== 'notDue' || mo.dueOn === undefined || mo.dueOn > asOf || cents <= 0) continue
    awaited = true
    rows.push([`${monthLabel(mo.month)}, fällig seit ${fmtDate(mo.dueOn)}, zählt noch nicht als Rückstand`, fmtEuro(cents)])
  }
  // Der Endsaldo gleicht eine Vorauszahlung mit einem offenen Monat aus, auch mit einem, der schon in der Abrechnung steckt. Ist beides da, stehen die gezahlten Monate selbst.
  const open = awaited || s.openTotalCents > 0 || account.deferredCents > 0 || account.notDemandableCents > 0
  if (open && recording.prepaid.length > 0 && !account.rentUnknown) {
    for (const r of runs(recording.prepaid)) rows.push([`Schon gezahlt für ${monthSpanText(r.months)}`, fmtEuro(r.cents)])
  } else if (account.closingBalanceCents > 0 && !account.rentUnknown) {
    const ends = i.tenancy.end !== null && i.tenancy.end <= `${s.year}-12-31`
    rows.push([ends ? 'Mehr gezahlt als bis zum Mietende vereinbart' : `Vorausbezahlt über den 31.12.${s.year} hinaus`, fmtEuro(account.closingBalanceCents)])
  }
  const tables: StandingSection['tables'] = [{ table: lines('Stand des Mietkontos', rows) }]
  if (s.open.length > 0) {
    tables.push({ before: 'Der Rückstand nach Monaten:', table: {
      label: 'Offene Monate', head: [{ text: 'Monat' }, { text: 'Fällig am' }, { text: 'Offen', num: true }],
      rows: s.open.map((o) => [monthLabel(o.month), o.dueOn ? fmtDate(o.dueOn) : NONE, fmtEuro(o.openCents)]),
    } })
  }
  const notes: string[] = []
  if (recording.from !== null) notes.push(`Monate vor ${monthSpanText([recording.from])} sind nicht erfasst und fehlen hier.`)
  if (elsewhere) {
    const since = row?.rentElsewhere ? row.rentElsewhere.from : from ?? null
    notes.push(since === null ? 'Weitere Mieten werden in einem anderen Programm geführt und fehlen hier.' : `Die Mieten ab ${monthSpanText([since])} werden in einem anderen Programm geführt und fehlen hier.`)
  }
  if (account.rentUnknown) notes.push(rentUnknownText(s.openTotalCents))
  notes.push(...transferred)
  const unclaimed = row?.rentElsewhere?.unclaimedCents ?? row?.rentTransfer?.unclaimedCents ?? 0
  if (unclaimed > 0) notes.push(unclaimedText(unclaimed, s.year))
  return { title, tables, notes }
}

const paymentsText = (list: readonly { date: string; cents: number }[]): string => list.map((p) => `${fmtEuro(p.cents)} am ${fmtDate(p.date)}`).join(', ')

// Ohne Versand ist das Ergebnis dem Mieter noch nicht mitgeteilt: Es steht da, zählt aber nicht als offen. In Raten
// vereinbart kennt er es.
export const undelivered = (c: SettlementClaim, asOf: string): boolean => (c.sentAt === null || c.sentAt > asOf) && !(c.openCents === 0 && c.payments.length > 0)
export const unsent = (c: SettlementClaim, asOf: string): boolean => undelivered(c, asOf) && c.installmentPlanId === undefined
// Für den Hinweis im Druckfenster, auch die in Raten vereinbarten: Das Versanddatum fehlt dort genauso.
export const unsentLabels = (i: Pick<TenancyStandingInput, 'tenancy' | 'settlements' | 'view'>): string[] => shownSettlements(i).shown.filter((c) => undelivered(c, asOfOf(i))).map((c) => c.label)

// Der Rest eines Postens wie auf der Seite; ein Guthaben in voller Höhe, denn hier ist nichts mit dem Rückstand verrechnet.
const settlementRest = (c: SettlementClaim): string => (c.openCents < 0 ? `${fmtEuro(-c.openCents)} zu erstatten` : claimView(c).badge.text)

function shownSettlements(i: Pick<TenancyStandingInput, 'tenancy' | 'settlements' | 'view'>): { own: SettlementClaim[]; shown: SettlementClaim[] } {
  const own = i.settlements.claims.filter((c) => c.tenancyId === i.tenancy.id)
  const year = Number(asOfOf(i).slice(0, 4))
  const last = own.reduce<SettlementClaim | null>((a, c) => (a === null || c.periodTo > a.periodTo ? c : a), null)
  const current = new Set(claimsForYear(own, year, year))
  return { own, shown: own.filter((c) => c === last || current.has(c)) }
}

function settlementSection(i: TenancyStandingInput): StandingSection {
  const { own, shown } = shownSettlements(i)
  const left = own.length - shown.length
  const loose = i.settlements.unassigned.filter((u) => u.tenancyId === i.tenancy.id)
  const notes: string[] = []
  if (own.length === 0) notes.push('Eine abgeschlossene Abrechnung ist nicht erfasst.')
  if (left > 0) notes.push(left === 1 ? 'Eine frühere Abrechnung ist beglichen und nicht aufgeführt.' : `${left} frühere Abrechnungen sind beglichen und nicht aufgeführt.`)
  if (loose.length > 0) notes.push(`Keiner Abrechnung zugeordnet: ${paymentsText(loose)}.`)
  return {
    title: 'Abrechnungen',
    tables: shown.length === 0 ? [] : [{ table: {
      label: 'Ergebnisse der Abrechnungen', head: [{ text: 'Abrechnung' }, { text: 'Ergebnis' }, { text: 'Stand' }],
      rows: shown.map((c) => {
        const v = claimView(c)
        const later = c.laterPrepaymentCents ?? 0
        const offset = i.view.statement.recording.rentRecorded ? c.rentArrearsOffsetCents ?? 0 : 0
        const waiting = unsent(c, asOfOf(i))
        return [
          `${c.label}, ${c.sentAt && !waiting ? `versandt am ${fmtDate(c.sentAt)}` : `abgeschlossen am ${fmtDate(c.closedOn)}`}`,
          [v.result, ...(v.paid ? [v.paid] : []),
            ...(later > 0 ? [`Gezahlte Vorauszahlungen, die die Abrechnung nicht anrechnet: ${fmtEuro(later)}`] : []),
            ...(offset > 0 ? [`Davon steht ein Betrag von ${fmtEuro(offset)} auch als Rückstand im Mietkonto; hier ist nichts verrechnet.`] : [])].join('\n'),
          waiting ? 'noch nicht versandt' : settlementRest(c),
        ]
      }),
    } }],
    notes,
  }
}

function claimSection(i: TenancyStandingInput): StandingSection {
  const open = everyClaim(i.claims).filter((c) => c.tenancyId === i.tenancy.id && !c.superseded && c.openCents !== 0)
  const stale = i.claims.stale.filter((p) => p.tenancyId === i.tenancy.id)
  const total = claimsTotalText(open)
  return {
    title: 'Sonstige Forderungen',
    tables: open.length === 0 ? [] : [{ table: {
      label: 'Offene Forderungen', head: [{ text: 'Forderung' }, { text: 'Betrag', num: true }, { text: 'Gezahlt' }, { text: 'Stand' }],
      rows: open.map((c) => {
        const v = claimRowView(c)
        return [c.label, v.amount, v.paid ?? 'nichts', v.badge.text]
      }),
    } }],
    notes: [
      ...(open.length === 0 ? ['Offene sonstige Forderungen sind nicht erfasst.'] : total ? [`${total}.`] : []),
      ...(stale.length > 0 ? [`Keiner Forderung zugeordnet: ${paymentsText(stale)}.`] : []),
    ],
  }
}

function installmentSection(i: TenancyStandingInput): StandingSection[] {
  const own = i.plans.filter((p) => p.tenancyId === i.tenancy.id && p.openCents > 0)
  if (own.length === 0) return []
  return [{
    title: 'Ratenvereinbarungen',
    tables: own.map((p) => {
      const parts = ratePaidParts(p)
      const otherwise = parts.some((x) => x.otherwise > 0)
      return {
        before: `${arrearsPlanLine(p)}, vereinbart am ${dayText(p.agreedOn)}. Noch offene Raten:`,
        table: {
          label: `Raten: ${p.label}`, head: [{ text: 'Fällig am' }, { text: 'Rate', num: true as const }, { text: 'Gezahlt', num: true as const }, ...(otherwise ? [{ text: 'Anders erledigt', num: true as const }] : []), { text: 'Stand' }],
          rows: p.rates.flatMap((r, k) => (r.state === 'paid' || r.state === 'untracked' ? []
            : [[dayText(r.dueOn), fmtEuro(r.cents), fmtEuro(parts[k]?.paid ?? 0), ...(otherwise ? [fmtEuro(parts[k]?.otherwise ?? 0)] : []), rateStateLabel(r.state, parts[k])]])),
        },
      }
    }),
    notes: [
      ...own.flatMap((p) => otherwiseText(p, true) ?? []),
      ...(own.some((p) => p.capped) ? ['Offen ist weniger als die Summe der Raten; es gilt der genannte Rest.'] : []),
      // Ohne erfasste Mieten nennt das Mietkonto oben keinen Rückstand, auf den der Satz verweisen könnte
      own.some((p) => p.subject === 'arrears') && !i.view.statement.recording.rentRecorded
        ? 'Die Raten teilen den vereinbarten Betrag auf und sind keine weiteren Forderungen.'
        : 'Die Raten gehören zu den oben genannten Beträgen und sind keine weiteren Forderungen.',
    ],
  }]
}

// „auf Ihren Namen“ meint in der Oberfläche den Vermieter; auf dem Blatt liest es der Mieter.
const formLabel = (form: NonNullable<Tenancy['depositForm']>): string => (form === 'account' ? 'Kautionskonto oder Sparbuch auf den Namen des Vermieters' : DEPOSIT_FORM_LABELS[form])

function depositSection(i: TenancyStandingInput): StandingSection {
  const t = i.tenancy
  const title = 'Kaution'
  const own = i.deposits.filter((e) => e.tenancyId === t.id)
  // Wie die Übersicht der Kautionen: ohne Höhe, Form und Buchung ist keine erfasst (ein gespeicherter Status außer „offen“ zählt hier mit).
  if (t.depositCents == null && t.depositForm == null && (t.depositStatus ?? 'offen') === 'offen' && own.length === 0) return { title, tables: [], notes: ['Eine Kaution ist nicht erfasst.'] }
  const state = depositState(t, own)
  const rows = [['Vereinbart', t.depositCents == null ? NONE : fmtEuro(t.depositCents)]]
  if (t.depositForm) rows.push(['Form', formLabel(t.depositForm)])
  const noMoney = formWithoutMoney(t)
  rows.push(['Status', !state.derived && t.depositStatus == null ? 'nicht angegeben' : depositStatusLabel(state)])
  if (state.derived) {
    rows.push(['Eingegangen', fmtEuro(state.receivedCents)])
    if (state.interestCents !== 0) rows.push(['Erträge (Zinsen)', fmtEuro(state.interestCents)])
    if (state.appliedCents !== 0) rows.push(['Verrechnet', fmtEuro(state.appliedCents)])
    if (state.refundedCents !== 0) rows.push(['An den Mieter zurückgezahlt', fmtEuro(state.refundedCents)])
    if (state.handedOverCents !== 0) rows.push(['An den Erwerber übergeben', fmtEuro(state.handedOverCents)])
  }
  if (state.derived || !noMoney) rows.push(['Stand laut Buchungen', state.derived ? fmtEuro(state.balanceCents) : NONE])
  // Solange das Mietverhältnis läuft, sagt der Satz, wozu die Kaution da ist; danach wäre er falsch, denn dann ist sie
  // abzurechnen. Liegt nichts beim Vermieter, steht keiner. Ohne Angabe zum Status bleibt es im laufenden bei der Sicherheit.
  const held = !noMoney && (state.derived ? state.balanceCents > 0 : t.depositStatus === 'erhalten' || t.depositStatus === 'teilweise')
  const ended = t.end !== null && t.end < asOfOf(i)
  const unknown = !noMoney && !state.derived && t.depositStatus == null
  const purpose = ended
    ? (held ? ['Über die Kaution wird gesondert abgerechnet.'] : unknown ? ['Über eine geleistete Kaution wird gesondert abgerechnet.'] : [])
    : held || unknown ? ['Die Kaution ist eine Sicherheit für den Vermieter und kein Guthaben zur Zahlung.'] : []
  return {
    title,
    tables: [{ table: lines('Stand der Kaution', rows) }],
    notes: [
      ...(state.derived ? [] : noMoney ? ['Bei dieser Form liegt kein Geld beim Vermieter.'] : ['Einzelne Kautionsbuchungen sind nicht erfasst.']),
      ...purpose,
    ],
  }
}

export function tenancyStanding(i: TenancyStandingInput): TenancyStanding {
  const t = i.tenancy
  const asOf = asOfOf(i)
  const day = fmtDate(asOf)
  const where = whereOf(i.view.statement.unitName, i.property, i.unit, i.units)
  const own = <X extends { tenancyId: string }>(list: readonly X[]): X[] => list.filter((x) => x.tenancyId === t.id)
  const later = i.view.statement.recording.afterAsOf || [...own(i.settlements.claims).flatMap((c) => c.payments), ...own(everyClaim(i.claims)).flatMap((c) => c.payments), ...own(i.settlements.unassigned), ...own(i.claims.stale), ...own(i.deposits)].some((p) => p.date > asOf)
  return {
    head: frameOf(i).head,
    signature: '',
    subject: `Stand des Mietverhältnisses zum ${day}${where ? `\n${where}` : ''}`,
    facts: lines('Angaben zum Mietverhältnis', [
      ['Mieter', t.tenantName],
      ['Mietsache', where || NONE],
      ['Mietbeginn', fmtDate(t.start)],
      ...(t.end !== null ? [['Mietende', fmtDate(t.end)]] : []),
    ]),
    sections: [rentSection(i), settlementSection(i), claimSection(i), ...installmentSection(i), depositSection(i)],
    closing: [
      'Rückstand, Nachzahlungen, Guthaben, sonstige Forderungen und Kaution stehen getrennt nebeneinander und sind hier nicht miteinander verrechnet; genannt sind nur schon gebuchte Verrechnungen.',
      `Die Übersicht gibt wieder, was am ${day} für dieses Mietverhältnis erfasst ist${later ? `, auch schon eingetragene Buchungen mit einem Tag nach dem ${day}` : ''}. Sie ist keine Mahnung und keine Aufforderung zur Zahlung. Ansprüche werden damit weder anerkannt noch aufgegeben.`,
    ],
    footnote: [`Stand des Mietverhältnisses zum ${day}`, t.tenantName, where].filter((x) => x !== '').join(', '),
  }
}
