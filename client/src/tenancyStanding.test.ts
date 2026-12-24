// „Stand des Mietverhältnisses“ (#1140): ein Blatt mit Mietkonto, Abrechnungen, Forderungen, Raten und Kaution eines
// Mietverhältnisses zum heutigen Tag. Geprüft: nur Daten dieses Vertrags, keine internen Vermerke, jede Zahl die der Seite,
// nichts verrechnet, fehlende Angaben nie als 0,00 €.
import { expect, test } from 'vitest'
import { periodKey } from '../../shared/period.ts'
import { tenancyStanding, tenancyStandingTitle, unsentLabels, type TenancyStandingInput } from './tenancyStanding'
import type { DepositEntry, InstallmentPlanView, RentLedgerRow, RentStatementView, SettlementClaim, TenantClaimView, Tenancy } from './types'

const TODAY = '2026-12-22'
const flat = (s: string) => s.replace(/\u00a0|\u202f/g, ' ')
const TENANCY: Tenancy = {
  id: 't1', unitId: 'u1', tenantName: 'Erika Mustermann', persons: 1, personHistory: [], start: '2024-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [],
  depositCents: 150000, depositForm: 'account', depositHoldCents: 7777, depositHoldNote: 'INTERN Einbehalt',
}
const ROW: RentLedgerRow = {
  tenancyId: 't1', tenantName: 'Erika Mustermann', unitName: 'EG links', months: [],
  sollYearCents: 720000, baseRentYearCents: 600000, prepaymentYearCents: 120000, flatRateYearCents: 0, paidYearCents: 600000, settlementYearCents: 0,
  balanceCents: -120000, dueSollCents: 720000, arrearsCents: 60000, notDemandableCents: 0, notDemandable: [], openMonths: 1,
  openingBalanceCents: 0, closingBalanceCents: -120000,
}
type Account = RentStatementView['statement']['account']
const view = (o: { row?: RentLedgerRow | null; account?: Account; total?: number; months?: RentStatementView['statement']['months']; recording?: Partial<RentStatementView['statement']['recording']>; deposit?: number } = {}): RentStatementView => {
  const total = o.total ?? 60000
  const open = total > 0 ? [{ month: '2026-11', dueOn: '2026-11-04', openCents: total }] : []
  return {
    statement: {
      year: 2026, asOf: TODAY, tenancyId: 't1', tenantName: 'Erika Mustermann', unitName: 'EG links', row: o.row === undefined ? ROW : o.row, months: o.months ?? [], open, openTotalCents: total,
      account: o.account === undefined ? { notDemandableCents: 0, deferredCents: 0, closingBalanceCents: -120000 } : o.account,
      recording: { rentRecorded: true, from: null, rentReceivedCents: 600000, afterAsOf: false, prepaid: [], ...o.recording },
    },
    depositRentCents: o.deposit ?? 0,
    reminder: { asOf: TODAY, open, totalCents: total },
  }
}
const settlement = (o: Partial<SettlementClaim> = {}): SettlementClaim => ({
  key: 'k', designation: 'objekt:h|2025-01', tenancyId: 't1', tenantName: 'Erika Mustermann', unitName: 'EG links', tenancyEnd: null,
  label: 'Abrechnung 2025', source: { kind: 'property', propertyId: 'h', period: periodKey('2025-01') }, periodTo: '2025-12-31',
  sentAt: '2026-02-20', closedOn: '2026-02-18', dueCents: 30000, openCents: 20000, payments: [{ paymentId: 'p', date: '2026-03-10', cents: 10000 }], ...o,
})
const claim = (o: Partial<TenantClaimView> = {}): TenantClaimView => ({
  designation: 'forderung:f1', tenancyId: 't1', tenantName: 'Erika Mustermann', unitName: 'EG links', kind: 'key', label: 'Verlorener Schlüssel: Haustür vom 01.05.2026',
  date: '2026-05-01', amountCents: 9000, paidCents: 2000, openCents: 7000, payments: [{ paymentId: 'q', date: '2026-06-01', cents: 2000 }], note: 'INTERN Forderung', ...o,
})
const plan = (o: Partial<InstallmentPlanView> = {}): InstallmentPlanView => ({
  id: 'r1', tenancyId: 't1', subject: 'claim', designation: 'forderung:f1', agreedOn: '2026-06-01', createdOn: '2026-06-01', totalCents: 7000, acceleration: false, note: 'INTERN Raten',
  rates: [{ dueOn: '2026-07-01', cents: 2000, paidCents: 2000, state: 'paid' }, { dueOn: '2026-12-01', cents: 2500, paidCents: 0, state: 'overdue' }, { dueOn: '2027-01-01', cents: 2500, paidCents: 0, state: 'open' }],
  tenantName: 'Erika Mustermann', unitName: 'EG links', label: 'Verlorener Schlüssel: Haustür', paidCents: 2000, openCents: 5000, overdueCents: 2500, ...o,
})
const entry = (o: Partial<DepositEntry> = {}): DepositEntry => ({ id: 'd1', tenancyId: 't1', date: '2024-01-05', kind: 'received', amountCents: 100000, note: 'INTERN Kaution', ...o })
const input = (o: Partial<TenancyStandingInput> = {}): TenancyStandingInput => ({
  tenancy: TENANCY, property: { name: 'Haus Birke', address: 'Lindenweg 12, 12345 Musterstadt' }, today: TODAY,
  landlord: { landlordName: 'Petra Vermieterin', landlordAddress: 'Gartenweg 3, 54321 Beispielstadt', landlordContact: '', iban: 'DE02120300000000202051' },
  view: view(), settlements: { claims: [], unassigned: [], staleDesignations: [] }, claims: { claims: [], stale: [] }, plans: [], deposits: [], ...o,
})
const all = (i: TenancyStandingInput) => flat(JSON.stringify(tenancyStanding(i)))
const section = (i: TenancyStandingInput, title: string) => {
  const s = tenancyStanding(i).sections.find((x) => x.title === title)
  if (!s) throw new Error(`Abschnitt „${title}“ fehlt`)
  return flat(JSON.stringify(s))
}

test('nur dieses Mietverhältnis: nichts von anderen Mietern, auch nicht in Summen, Fußzeile oder Dateiname', () => {
  const other = { tenancyId: 't2', tenantName: 'Fremder Nachbar', unitName: 'OG fremd' }
  const own = input({
    settlements: { claims: [settlement()], unassigned: [], staleDesignations: [] }, claims: { claims: [claim()], stale: [] }, plans: [plan()], deposits: [entry()],
  })
  const mixed = input({
    settlements: {
      claims: [settlement(), settlement({ ...other, key: 'x', label: 'Fremdabrechnung', openCents: 98765 })],
      unassigned: [{ paymentId: 'u', ...other, date: '2026-01-01', cents: 43210 }], staleDesignations: [],
    },
    claims: { claims: [claim(), claim({ ...other, designation: 'forderung:x', label: 'Fremdschaden', openCents: 55555 })], stale: [{ paymentId: 'z', tenancyId: 't2', date: '2026-01-01', cents: 11111, designatedClaim: 'forderung:weg' }] },
    plans: [plan(), plan({ ...other, id: 'r2', label: 'Fremde Raten' })], deposits: [entry(), entry({ id: 'd2', tenancyId: 't2', amountCents: 77700 })],
  })
  expect(tenancyStanding(mixed)).toEqual(tenancyStanding(own))
  expect(all(mixed) + tenancyStandingTitle(mixed)).not.toMatch(/fremd/i)
  expect(tenancyStandingTitle(mixed)).toBe('Stand Mietverhältnis Erika Mustermann 22.12.2026')
})

test('interne Notizen und der vorgemerkte Einbehalt stehen nicht auf dem Blatt', () => {
  const text = all(input({ claims: { claims: [claim()], stale: [] }, plans: [plan()], deposits: [entry()] }))
  expect(text).not.toContain('INTERN')
  expect(text).not.toContain('77,77')
})

test('Fußzeile: was das Blatt ist, Stichtag, Mieter und Wohnung', () => {
  expect(tenancyStanding(input()).footnote).toBe('Stand des Mietverhältnisses zum 22.12.2026, Erika Mustermann, EG links, Lindenweg 12, 12345 Musterstadt')
})

test('Mietkonto: Rückstand und offene Monate vom Server, gestundet und nicht mehr einforderbar getrennt', () => {
  const text = section(input({ view: view({ account: { notDemandableCents: 12000, deferredCents: 34000, closingBalanceCents: -1 } }) }), 'Mietkonto')
  expect(text).toContain('["Rückstand aus fälligen Monaten","600,00 €"]')
  expect(text).toContain('["Miete eingegangen 2026","6.000,00 €"]')
  expect(text).toContain('["November 2026","04.11.2026","600,00 €"]')
  expect(text).toMatch(/gestundet[^\]]*340,00 €/)
  expect(text).toMatch(/nicht mehr einzeln einforderbar[^\]]*120,00 €/)
})

test('Mietkonto: Vorauszahlung, die schon im Saldo der Abrechnung steckt, steht nur dort; eine als gezahlt angerechnete bleibt', () => {
  const account = (notDemandable: { reason: 'inStatement' | 'creditedAsPaid'; label: string; cents: number; differenceCents?: number }[]) => ({ notDemandableCents: notDemandable.reduce((a, n) => a + n.cents, 0), notDemandable, deferredCents: 0, closingBalanceCents: -1 })
  const inside = { reason: 'inStatement' as const, label: '2024', cents: 10000 }
  // Auch für vor dem Jahr Ausgezogene, die keine Zeile im Mietkonto haben
  for (const row of [ROW, null]) {
    expect(section(input({ view: view({ row, account: account([inside]) }) }), 'Mietkonto')).not.toContain('einforderbar')
    expect(section(input({ view: view({ row, account: account([inside, { reason: 'creditedAsPaid', label: '2025', cents: 2500 }]) }) }), 'Mietkonto')).toMatch(/nicht mehr einzeln einforderbar[^\]]*","25,00 €/)
    // Vereinbart 1.200 €, angepasst auf 1.100 €, gezahlt 1.000 €: Die anderen 100 € stecken im Saldo
    expect(section(input({ view: view({ row, account: account([{ reason: 'creditedAsPaid', label: '2025', cents: 20000, differenceCents: 10000 }]) }) }), 'Mietkonto')).toMatch(/nicht mehr einzeln einforderbar[^\]]*","100,00 €/)
  }
})

test('Mietkonto: Vorausbezahltes, nach dem Auszug zu viel Gezahltes, auch ohne Zeile im Jahr', () => {
  const account = { notDemandableCents: 0, deferredCents: 0, closingBalanceCents: 60000 }
  expect(section(input({ view: view({ total: 0, account }) }), 'Mietkonto')).toContain('["Vorausbezahlt über den 31.12.2026 hinaus","600,00 €"]')
  const gone = section(input({ tenancy: { ...TENANCY, end: '2025-06-30' }, view: view({ total: 0, row: null, account }) }), 'Mietkonto')
  expect(gone).toContain('["Mehr gezahlt als bis zum Mietende vereinbart","600,00 €"]')
  // Endet es erst noch, aber in diesem Jahr, gibt es danach nichts vorauszubezahlen
  expect(section(input({ tenancy: { ...TENANCY, end: '2026-12-31' }, view: view({ total: 0, account }) }), 'Mietkonto')).toContain('["Mehr gezahlt als bis zum Mietende vereinbart","600,00 €"]')
  expect(section(input({ tenancy: { ...TENANCY, end: '2027-03-31' }, view: view({ total: 0, account }) }), 'Mietkonto')).toContain('Vorausbezahlt über den 31.12.2026 hinaus')
  expect(gone).not.toContain('Miete eingegangen')
  // Durchsicht zu #1288: ohne durchgehend hinterlegte Kaltmiete kein Betrag, sondern der Grund
  const unknown = section(input({ tenancy: { ...TENANCY, end: '2025-06-30' }, view: view({ total: 0, row: null, account: { ...account, rentUnknown: true } }) }), 'Mietkonto')
  expect(unknown).not.toContain('600,00')
  // #1295: laufend, mit einem noch erwarteten Monat: auch „Schon gezahlt für“ stammte aus dem falschen Plus
  const running = view({ total: 0, account: { ...account, deferredCents: 100, rentUnknown: true } })
  running.statement.recording.prepaid = [{ month: '2026-12', cents: 60000 }]
  expect(section(input({ view: running }), 'Mietkonto')).not.toContain('600,00')
  expect(unknown).toContain('Die Kaltmiete ist nicht für die ganze Mietzeit hinterlegt.')
})

test('Mietkonto: fällig, Eingang noch erwartet, steht als eigene Zeile und nicht als Rückstand', () => {
  const months = [{ month: '2026-12', sollCents: 60000, paidCents: 10000, openCents: 50000, status: 'notDue' as const, dueOn: '2026-12-21', payments: [], laterPayments: [] }]
  expect(section(input({ view: view({ total: 0, months }) }), 'Mietkonto')).toContain('["Dezember 2026, fällig seit 21.12.2026, zählt noch nicht als Rückstand","500,00 €"]')
})

test('Führt ein anderes Programm die Mieten, steht der Satz da und kein Betrag; teilweise mit „soweit hier erfasst“', () => {
  const away: RentLedgerRow = { ...ROW, paidYearCents: 0, arrearsCents: 0, closingBalanceCents: 0, rentElsewhere: { from: null, sollCents: 720000 } }
  const text = section(input({ view: view({ total: 0, row: away, account: { notDemandableCents: 0, deferredCents: 0, closingBalanceCents: 0 } }) }), 'Mietkonto')
  expect(text).toContain('Die Mieten dieses Mietverhältnisses werden in einem anderen Programm geführt. Ihr Stand steht nicht auf diesem Blatt.')
  expect(text).not.toContain('€')
  // Vor dem Jahr ausgezogen, ohne geführtes Konto: Die Angabe steht am Objekt
  const gone = section(input({ tenancy: { ...TENANCY, end: '2025-06-30' }, property: { name: 'H', address: '', rentElsewhereFrom: '2024-01' }, view: view({ total: 0, row: null, account: null }) }), 'Mietkonto')
  expect(gone).toContain('in einem anderen Programm geführt')
  const part = section(input({ view: view({ row: { ...ROW, rentElsewhere: { from: '2026-07', sollCents: 360000 } } }) }), 'Mietkonto')
  expect(part).toContain('Rückstand aus fälligen Monaten, soweit hier erfasst')
  expect(part).toContain('Die Mieten ab Juli 2026 werden in einem anderen Programm geführt und fehlen hier.')
})

test('Ohne geführtes Konto oder ohne hinterlegte Miete steht ein Satz, nie „0,00 €“ Rückstand', () => {
  const none = section(input({ view: view({ total: 0, row: null, account: null }) }), 'Mietkonto')
  expect(none).toContain('keine Mieten erfasst')
  expect(none).not.toContain('€')
  const noRent = section(input({ view: view({ total: 0, row: { ...ROW, sollYearCents: 0, paidYearCents: 0, arrearsCents: 0 }, account: { notDemandableCents: 0, deferredCents: 0, closingBalanceCents: 0 } }) }), 'Mietkonto')
  expect(noRent).toContain('keine Miete hinterlegt')
  expect(noRent).not.toContain('€')
})

test('Mietkonto ab einem späteren Beginn sagt, dass frühere Monate fehlen', () => {
  expect(section(input({ view: view({ recording: { from: '2025-03' } }) }), 'Mietkonto')).toContain('Monate vor März 2025 sind nicht erfasst und fehlen hier.')
  // auch nach dem Auszug, ohne Zeile im Jahr
  expect(section(input({ tenancy: { ...TENANCY, end: '2025-06-30' }, view: view({ row: null, recording: { from: '2025-03' } }) }), 'Mietkonto')).toContain('Monate vor März 2025 sind nicht erfasst')
})

test('Abrechnungen: Ergebnis und offener Rest, ein Guthaben in voller Höhe neben dem Rückstand', () => {
  const credit = settlement({ key: 'g', label: 'Abrechnung 2024', periodTo: '2024-12-31', dueCents: -5000, laterPrepaymentCents: 10000, openCents: -15000, payments: [], rentArrearsOffsetCents: 10000 })
  const text = section(input({ settlements: { claims: [settlement(), credit], unassigned: [], staleDesignations: [] } }), 'Abrechnungen')
  expect(text).toContain('Nachzahlung 300,00 €')
  expect(text).toContain('gezahlt 100,00 € (10.03.2026)')
  expect(text).toContain('200,00 € offen')
  expect(text).toContain('150,00 € zu erstatten')
  expect(text).toContain('Davon steht ein Betrag von 100,00 € auch als Rückstand im Mietkonto; hier ist nichts verrechnet.')
})

test('Abrechnungen: zu viel Ausgezahltes heißt zurückzufordern; längst Beglichenes fehlt mit Satz, die letzte steht immer da', () => {
  const back = settlement({ dueCents: -5000, openCents: 6900, payments: [{ paymentId: 'a', date: '2026-03-01', cents: -11900 }] })
  expect(section(input({ settlements: { claims: [back], unassigned: [], staleDesignations: [] } }), 'Abrechnungen')).toContain('69,00 € zurückzufordern')
  const paid = (year: number) => settlement({ key: String(year), label: `Abrechnung ${year}`, periodTo: `${year}-12-31`, sentAt: `${year + 1}-02-01`, closedOn: `${year + 1}-02-01`, dueCents: 100, openCents: 0, payments: [{ paymentId: 'x', date: `${year + 1}-03-01`, cents: 100 }] })
  const old = section(input({ settlements: { claims: [paid(2022), paid(2023)], unassigned: [], staleDesignations: [] } }), 'Abrechnungen')
  expect(old).toContain('Abrechnung 2023')
  expect(old).not.toContain('Abrechnung 2022')
  expect(old).toContain('Eine frühere Abrechnung ist beglichen und nicht aufgeführt.')
})

test('Forderungen: offene mit Zahlungen und Summe, beglichene und abgelöste fehlen, zu viel Gezahltes getrennt', () => {
  const text = section(input({ claims: { claims: [
    claim(), claim({ designation: 'forderung:f2', label: 'Beglichenes', openCents: 0 }), claim({ designation: 'forderung:f3', label: 'Abgelöstes', superseded: true, openCents: 0 }),
    claim({ designation: 'forderung:f4', label: 'Reparatur', amountCents: 5000, paidCents: 6000, openCents: -1000, payments: [] }),
  ], stale: [] } }), 'Sonstige Forderungen')
  expect(text).toContain('["Verlorener Schlüssel: Haustür vom 01.05.2026","90,00 €","gezahlt 20,00 € am 01.06.2026","offen 70,00 €"]')
  expect(text).not.toMatch(/Beglichenes|Abgelöstes/)
  expect(text).toContain('Noch offen: 70,00 €. Zu viel gezahlt, zu erstatten: 10,00 €')
})

test('Zahlungen ohne Abrechnung oder Forderung verschwinden nicht', () => {
  const i = input({
    settlements: { claims: [], unassigned: [{ paymentId: 'u', tenancyId: 't1', tenantName: 'E', unitName: 'EG', date: '2026-01-05', cents: 4300 }], staleDesignations: [] },
    claims: { claims: [], stale: [{ paymentId: 'z', tenancyId: 't1', date: '2026-02-05', cents: 1200, designatedClaim: 'forderung:weg' }] },
  })
  expect(section(i, 'Abrechnungen')).toContain('Keiner Abrechnung zugeordnet: 43,00 € am 05.01.2026')
  expect(section(i, 'Sonstige Forderungen')).toContain('Keiner Forderung zugeordnet: 12,00 € am 05.02.2026')
})

test('Raten: Gezahlt nennt nur Zahlungen, anders Erledigtes steht in eigener Spalte mit Satz (#1289)', () => {
  const text = section(input({ plans: [plan({ paidCents: 2000, explainedCents: 500, viaStatementCents: 1500, capped: true, rates: [{ dueOn: '2026-12-01', cents: 3500, paidCents: 2000, state: 'overdue' }] })] }), 'Ratenvereinbarungen')
  expect(text).toContain('gezahlt 5,00 €, anders erledigt 15,00 €')
  expect(text).toContain('["01.12.2026","35,00 €","5,00 €","15,00 €","überfällig"]')
  expect(text).toContain('15,00 € sind nicht gezahlt, aber hier erledigt')
})

test('Raten: nur Vereinbarungen mit offenem Rest, die unbezahlten Raten, und dass sie keine weitere Forderung sind', () => {
  const text = section(input({ plans: [plan(), plan({ id: 'r9', label: 'Fertig', openCents: 0 })] }), 'Ratenvereinbarungen')
  expect(text).toContain('gesamt 70,00 €, gezahlt 20,00 €, Rest 50,00 €, davon überfällig 25,00 €')
  expect(text).toContain('["01.12.2026","25,00 €","0,00 €","überfällig"]')
  expect(text).toContain('["01.01.2027","25,00 €","0,00 €","offen"]')
  expect(text).not.toMatch(/01\.07\.2026|Fertig/)
  expect(text).toContain('keine weiteren Forderungen')
  expect(tenancyStanding(input()).sections.some((s) => s.title === 'Ratenvereinbarungen')).toBe(false)
})

// #1185
test('Raten: was das Mietkonto nicht mehr führt, steht nicht als offene Rate da und heißt nicht bezahlt', () => {
  const sold = plan({
    subject: 'arrears', totalCents: 5000, paidCents: 0, openCents: 2500, overdueCents: 0, untracked: [{ reason: 'acquirer', from: '2026-11', cents: 2500 }],
    rates: [{ dueOn: '2027-01-01', cents: 2500, paidCents: 0, state: 'open' }, { dueOn: '2027-02-01', cents: 2500, paidCents: 0, untrackedCents: 2500, state: 'untracked' }],
  })
  const text = section(input({ plans: [sold] }), 'Ratenvereinbarungen')
  expect(text).toContain('gezahlt 0,00 €, Rest 25,00 €, nicht mehr im Mietkonto 25,00 €')
  expect(text).toContain('["01.01.2027","25,00 €","0,00 €","offen"]')
  expect(text).not.toContain('01.02.2027')
})

test('Kaution: Stand laut Buchungen als Sicherheit, nicht als Guthaben; ohne Buchung ein Strich', () => {
  const text = section(input({ deposits: [entry(), entry({ id: 'i', kind: 'interest', amountCents: 500 }), entry({ id: 'a', kind: 'applied', purpose: 'damage', amountCents: 20000 })] }), 'Kaution')
  expect(text).toContain('["Vereinbart","1.500,00 €"]')
  expect(text).toContain('Kautionskonto oder Sparbuch auf den Namen des Vermieters')
  expect(text).toContain('["Eingegangen","1.000,00 €"]')
  expect(text).toContain('["Erträge (Zinsen)","5,00 €"]')
  expect(text).toContain('["Verrechnet","200,00 €"]')
  expect(text).toContain('["Stand laut Buchungen","805,00 €"]')
  expect(text).toContain('Die Kaution ist eine Sicherheit für den Vermieter und kein Guthaben zur Zahlung.')
  const stored = section(input({ tenancy: { ...TENANCY, depositCents: undefined, depositStatus: 'erhalten' } }), 'Kaution')
  expect(stored).toContain('["Vereinbart","-"]')
  expect(stored).toContain('["Stand laut Buchungen","-"]')
  expect(stored).toContain('["Status","erhalten"]')
  // Nie gepflegt ist nicht „offen“: Das hieße, der Mieter schuldet sie noch
  const never = section(input(), 'Kaution')
  expect(never).toContain('["Status","nicht angegeben"]')
  const none = section(input({ tenancy: { ...TENANCY, depositCents: undefined, depositForm: undefined, depositStatus: 'offen' } }), 'Kaution')
  expect(none).toContain('Eine Kaution ist nicht erfasst.')
  expect(none).not.toContain('€')
})

test('Kaution: Sparbuch des Mieters oder Bürgschaft nennt keinen Geldbetrag beim Vermieter', () => {
  const text = section(input({ tenancy: { ...TENANCY, depositForm: 'pledged' } }), 'Kaution')
  expect(text).toContain('Bei dieser Form liegt kein Geld beim Vermieter.')
  expect(text).not.toContain('Stand laut Buchungen')
})

test('Schluss: nichts verrechnet, keine Mahnung, kein Anerkenntnis; keine Rechtsfolgen, kein „ich“ oder „wir“', () => {
  const i = input({ settlements: { claims: [settlement()], unassigned: [], staleDesignations: [] }, claims: { claims: [claim()], stale: [] }, plans: [plan()], deposits: [entry()] })
  const closing = tenancyStanding(i).closing.join(' ')
  expect(closing).toContain('nicht miteinander verrechnet')
  expect(closing).toContain('keine Mahnung und keine Aufforderung zur Zahlung')
  expect(closing).toContain('Ansprüche werden damit weder anerkannt noch aufgegeben')
  expect(all(i)).not.toMatch(/Verzug|§|Kündigung|\b(ich|wir|Ihnen|Ihr|Sie haben)\b|\u2014|Nebenkosten/)
})

test('Schon erfasste Buchungen nach dem Stichtag werden genannt', () => {
  expect(tenancyStanding(input()).closing.join(' ')).not.toContain('nach dem 22.12.2026')
  expect(tenancyStanding(input({ deposits: [entry({ date: '2027-01-05' })] })).closing.join(' ')).toContain('nach dem 22.12.2026')
})

const SECURITY = 'kein Guthaben zur Zahlung'
const SETTLED_APART = 'Über die Kaution wird gesondert abgerechnet.'

test('Kaution: Sicherheit nur im laufenden Mietverhältnis; nach dem Ende gesonderte Abrechnung, solange etwas da ist', () => {
  const gone = { ...TENANCY, end: '2026-12-21' }
  const held = section(input({ tenancy: gone, deposits: [entry()] }), 'Kaution')
  expect(held).toContain(SETTLED_APART)
  expect(held).not.toContain(SECURITY)
  // Am letzten Tag läuft das Mietverhältnis noch
  expect(section(input({ tenancy: { ...TENANCY, end: TODAY }, deposits: [entry()] }), 'Kaution')).toContain(SECURITY)
  expect(section(input({ tenancy: { ...gone, depositStatus: 'erhalten' } }), 'Kaution')).toContain(SETTLED_APART)
  // Nichts mehr da, zurückgezahlt oder eine Form ohne Geld: kein Satz
  const back = entry({ id: 'r', kind: 'refunded', amountCents: 100000 })
  for (const t of [TENANCY, gone]) {
    for (const i of [input({ tenancy: t, deposits: [entry(), back] }), input({ tenancy: { ...t, depositStatus: 'zurückgezahlt' } }), input({ tenancy: { ...t, depositForm: 'guarantee' } }), input({ tenancy: { ...t, depositStatus: 'offen' } })]) {
      const text = section(i, 'Kaution')
      expect(text).not.toContain(SECURITY)
      expect(text).not.toContain(SETTLED_APART)
    }
  }
})

test('Abrechnung ohne Versand: „noch nicht versandt“ statt offen; ein Hinweis nennt sie, auch in Raten vereinbart', () => {
  const unsent = settlement({ sentAt: null, openCents: 30000, payments: [] })
  const of = (c: SettlementClaim) => input({ settlements: { claims: [c], unassigned: [], staleDesignations: [] } })
  const text = section(of(unsent), 'Abrechnungen')
  expect(text).toContain('Nachzahlung 300,00 €')
  expect(text).toContain('"noch nicht versandt"]')
  expect(text).not.toMatch(/offen|zu erstatten/)
  expect(section(of({ ...unsent, dueCents: -30000, openCents: -30000 }), 'Abrechnungen')).not.toContain('zu erstatten')
  expect(section(of({ ...unsent, installmentPlanId: 'r1' }), 'Abrechnungen')).toContain('300,00 € offen')
  expect(unsentLabels(of(unsent))).toEqual(['Abrechnung 2025'])
  expect(unsentLabels(of(settlement()))).toEqual([])
  expect(unsentLabels(of({ ...unsent, tenancyId: 't2' }))).toEqual([])
  // In Raten vereinbart bleibt sie auf dem Blatt offen, der Vermieter erfährt trotzdem, dass das Versanddatum fehlt
  expect(unsentLabels(of({ ...unsent, installmentPlanId: 'r1' }))).toEqual(['Abrechnung 2025'])
})

test('Objekt ohne jede Mietzahlung: ein Satz statt eines Rückstands, auch nicht auf dem Umweg über die Abrechnung', () => {
  const i = input({ view: view({ recording: { rentRecorded: false, rentReceivedCents: 0 } }), settlements: { claims: [settlement({ openCents: -5000, dueCents: -5000, payments: [], rentArrearsOffsetCents: 5000 })], unassigned: [], staleDesignations: [] } })
  const text = section(i, 'Mietkonto')
  expect(text).toContain('Für dieses Objekt sind keine Mietzahlungen erfasst.')
  expect(text).not.toContain('€')
  expect(section(i, 'Abrechnungen')).not.toContain('Rückstand')
})

test('Miete aus der Kaution steht als Teil des Gezahlten da; eine Miete nach dem Stichtag zählt für den Hinweis', () => {
  expect(section(input({ view: view({ deposit: 25000 }) }), 'Mietkonto')).toContain('["Miete eingegangen 2026","6.000,00 €"],["davon aus der Kaution","250,00 €"]')
  expect(section(input(), 'Mietkonto')).not.toContain('Kaution')
  expect(tenancyStanding(input({ view: view({ recording: { afterAsOf: true } }) })).closing.join(' ')).toContain('nach dem 22.12.2026')
})

test('Bestimmte Vorauszahlung bei offenem Vormonat: Beides steht da, der Endsaldo nicht daneben', () => {
  const prepaid = [{ month: '2027-01', cents: 60000 }, { month: '2027-02', cents: 60000 }]
  const account = { notDemandableCents: 0, deferredCents: 0, closingBalanceCents: 60000 }
  const text = section(input({ view: view({ account, recording: { prepaid } }) }), 'Mietkonto')
  expect(text).toContain('["Rückstand aus fälligen Monaten","600,00 €"]')
  expect(text).toContain('["Schon gezahlt für Januar bis Februar 2027","1.200,00 €"]')
  expect(text).not.toContain('Vorausbezahlt')
  // Mit einer Lücke dazwischen einzeln
  expect(section(input({ view: view({ account, recording: { prepaid: [prepaid[0]!, { month: '2027-03', cents: 100 }] } }) }), 'Mietkonto')).toContain('["Schon gezahlt für März 2027","1,00 €"]')
  // Ohne offenen Monat bleibt es beim Vorausbezahlten
  expect(section(input({ view: view({ total: 0, account, recording: { prepaid } }) }), 'Mietkonto')).not.toContain('Schon gezahlt')
})

test('Künftiges Mietverhältnis: Beginn und schon Gezahltes statt „keine Mieten erfasst“', () => {
  const tenancy = { ...TENANCY, start: '2027-02-01' }
  const paid = section(input({ tenancy, view: view({ row: null, account: null, total: 0, recording: { rentReceivedCents: 60000 } }) }), 'Mietkonto')
  expect(paid).toContain('["Miete schon eingegangen","600,00 €"]')
  expect(paid).toContain('Das Mietverhältnis beginnt am 01.02.2027.')
  expect(paid).not.toContain('keine Mieten')
  const none = section(input({ tenancy, view: view({ row: null, account: null, total: 0, recording: { rentReceivedCents: 0 } }) }), 'Mietkonto')
  expect(none).toContain('Das Mietverhältnis beginnt am 01.02.2027.')
  expect(none).not.toContain('€')
})

// Gegenprüfung #1140
test('Kaution nach dem Auszug, Status nie gepflegt: Der Satz gilt, ob gezahlt wurde oder nicht', () => {
  const gone = { ...TENANCY, end: '2025-06-30' }
  expect(section(input({ tenancy: gone }), 'Kaution')).toContain('Über eine geleistete Kaution wird gesondert abgerechnet.')
  expect(section(input({ tenancy: { ...gone, depositStatus: 'offen' } }), 'Kaution')).not.toContain('gesondert')
})

test('Raten über Mietrückstand ohne erfasste Mieten verweisen nicht auf einen Betrag, der fehlt', () => {
  const arrears = plan({ subject: 'arrears', designation: undefined, label: 'Mietrückstand' })
  const bare = section(input({ view: view({ recording: { rentRecorded: false } }), plans: [arrears] }), 'Ratenvereinbarungen')
  expect(bare).not.toContain('oben genannten')
  expect(bare).toContain('keine weiteren Forderungen')
  expect(section(input({ plans: [arrears] }), 'Ratenvereinbarungen')).toContain('oben genannten')
})

// #1161: Wem die Miete nach dem Übergang zu zahlen ist, sagt das Blatt dem Mieter nicht: Der Vermieter wechselt erst mit dem Grundbuch.
test('Verkauftes Objekt: Mieten nach dem Übergang fehlen mit Satz, Geld ohne Monat ist genannt, Rückstand von davor bleibt', () => {
  const part = section(input({ view: view({ row: { ...ROW, rentTransfer: { from: '2026-07', unclaimedCents: 12300 } } }) }), 'Mietkonto')
  expect(part).toContain('Die Mieten ab Juli 2026 führt diese Übersicht nicht auf.')
  expect(part).toContain('123,00 € aus Zahlungen des Jahres 2026 sind keinem Monat zugeordnet.')
  expect(part).toContain('600,00 €')
  expect(part).not.toContain('Erwerber')
  const gone: RentLedgerRow = { ...ROW, sollYearCents: 0, paidYearCents: 0, arrearsCents: 0, closingBalanceCents: 0, rentTransfer: { from: '2025-07', whole: true } }
  const whole = section(input({ view: view({ row: gone, total: 0, account: { notDemandableCents: 0, deferredCents: 0, closingBalanceCents: 0 } }) }), 'Mietkonto')
  expect(whole).toContain('Die Mieten ab Juli 2025 führt diese Übersicht nicht auf.')
  expect(whole).not.toContain('keine Miete hinterlegt')
  expect(whole).not.toContain('€')
})

test('Kaution: dem Erwerber übergeben ist keine Rückzahlung (#1169)', () => {
  const text = section(input({ deposits: [entry(), entry({ id: 'h', kind: 'handedOver', amountCents: 100000 })] }), 'Kaution')
  expect(text).toContain('["An den Erwerber übergeben","1.000,00 €"]')
  expect(text).toContain('["Status","an den Erwerber übergeben"]')
  expect(text).not.toContain('zurückgezahlt')
})
