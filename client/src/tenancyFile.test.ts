// Die Akte eines Mietverhältnisses (#1168): was offen ist, Eckdaten und Verlauf. Geprüft: nur dieses Mietverhältnis, bezahlte
// Forderungen stehen im Verlauf (der Anlass des Issues), nichts Ungewisses als Rückstand, jede Zeile führt an ihren Ort.
import { expect, test } from 'vitest'
import { periodKey } from '../../shared/period.ts'
import type { Damage, PeriodRules, RentIncrease, WorkEntry } from '../../shared/types.ts'
import { fileDepositText, fileFacts, fileHistory, fileLedgerYear, fileOpenItems, fileRentNote, type TenancyFileInput } from './tenancyFile'
import type { InstallmentPlanView, RentStatementView, SettlementClaim, TenantClaimView, Tenancy } from './types'

const TODAY = '2026-12-23'
const flat = (s: string) => s.replace(/\u00a0|\u202f/g, ' ')
const TENANCY: Tenancy = {
  id: 't1', unitId: 'u1', tenantName: 'Erika Mustermann', persons: 2, personHistory: [], start: '2024-01-01', end: null, prepayments: [{ from: '2024-01', monthlyCents: 15000 }], prepaymentOverrides: {},
  baseRents: [{ from: '2024-01', monthlyCents: 60000 }, { from: '2026-03', monthlyCents: 65000 }], phone: '0123 456',
}
const view = (total = 0, rentRecorded = true): RentStatementView => {
  const open = total > 0 ? [{ month: '2026-11', dueOn: '2026-11-04', openCents: total }] : []
  return {
    statement: {
      year: 2026, asOf: TODAY, tenancyId: 't1', tenantName: 'Erika Mustermann', unitName: 'EG', row: null, months: [], open, openTotalCents: total,
      account: { notDemandableCents: 0, deferredCents: 0, closingBalanceCents: -total },
      recording: { rentRecorded, from: null, rentReceivedCents: 0, afterAsOf: false, prepaid: [] },
    },
    depositRentCents: 0, reminder: { asOf: TODAY, open, totalCents: total },
  }
}
const settlement = (o: Partial<SettlementClaim> = {}): SettlementClaim => ({
  key: 'k', designation: 'objekt:h|2025-01', tenancyId: 't1', tenantName: 'Erika Mustermann', unitName: 'EG', tenancyEnd: null,
  label: 'Abrechnung 2025', source: { kind: 'property', propertyId: 'h', period: periodKey('2025-01') }, periodTo: '2025-12-31',
  sentAt: '2026-02-20', closedOn: '2026-02-18', dueCents: 30000, openCents: 20000, payments: [{ paymentId: 'p', date: '2026-03-10', cents: 10000 }], ...o,
})
const claim = (o: Partial<TenantClaimView> = {}): TenantClaimView => ({
  designation: 'forderung:f1', tenancyId: 't1', tenantName: 'Erika Mustermann', unitName: 'EG', kind: 'key', label: 'Verlorener Schlüssel',
  date: '2025-05-01', amountCents: 9000, paidCents: 9000, openCents: 0, payments: [{ paymentId: 'q', date: '2025-06-01', cents: 9000 }], ...o,
})
const damage = (o: Partial<Damage> = {}): Damage => ({
  id: 's1', propertyId: 'h', unitId: 'u1', equipmentId: null, tenancyId: 't1', noticedOn: '2026-12-01', reportedBy: null, title: 'Fenster klemmt', description: null,
  cause: 'unknown', insurance: null, status: 'open', doneOn: null, kind: 'request', contractor: null, ...o,
})
const increase = (o: Partial<RentIncrease> = {}): RentIncrease => ({
  id: 'm1', tenancyId: 't1', kind: 'comparison', createdOn: '2026-12-10', receivedOn: null, effectiveFrom: '2027-03', fromCents: 65000, toCents: 70000,
  basis: {}, status: 'draft', agreedCents: null, decidedOn: null, ...o,
} as unknown as RentIncrease)
const work = (o: Partial<WorkEntry> = {}): WorkEntry => ({
  id: 'w1', propertyId: 'h', unitId: 'u1', equipmentId: null, dutyKey: null, kind: 'repair', doneOn: '2025-04-02', contractor: 'Firma Muster', byCommunity: false,
  description: 'Fenster eingestellt', note: null, damageId: null, costItemIds: [], dutyEquipmentIds: [], ...o,
})
const input = (o: Partial<TenancyFileInput> = {}): TenancyFileInput => ({
  tenancy: TENANCY, property: { name: 'Haus Birke', address: '' }, view: view(), settlements: { claims: [], unassigned: [], staleDesignations: [] },
  claims: { claims: [], stale: [] }, plans: [], deposits: [], increases: [], objections: [], damages: [], works: [], ...o,
})
const open = (i: TenancyFileInput) => fileOpenItems(i).map((x) => flat(`${x.title}: ${x.text}`))

test('nichts offen: leere Liste; eine bezahlte Forderung ist nicht offen, steht aber mit beiden Tagen im Verlauf', () => {
  const i = input({ claims: { claims: [claim()], stale: [] } })
  expect(open(i)).toEqual([])
  const events = fileHistory(i).filter((e) => e.key.startsWith('claim:'))
  expect(events.map((e) => [e.date, flat(e.text)])).toEqual([['2025-06-01', 'Verlorener Schlüssel: 90,00 € gezahlt'], ['2025-05-01', 'Forderung: Verlorener Schlüssel, 90,00 €']])
  // Das Mietkonto zeigt Beglichenes nur im Jahr seiner Zahlung oder Entstehung
  expect(events.map((e) => e.jump?.year)).toEqual([2025, 2025])
})

test('was offen ist, je mit dem Ort zum Bearbeiten', () => {
  const i = input({
    view: view(60000), settlements: { claims: [settlement()], unassigned: [], staleDesignations: [] },
    claims: { claims: [claim({ paidCents: 2000, openCents: 7000 })], stale: [] }, increases: [increase()], damages: [damage(), damage({ id: 's2', status: 'done', doneOn: '2026-12-05' })],
  })
  expect(open(i)).toEqual([
    'Miete: 600,00 € Rückstand aus einem Monat', 'Abrechnung 2025: 200,00 € offen', 'Verlorener Schlüssel: offen 70,00 €',
    'Mieterhöhung: Entwurf: 700,00 € ab März 2027', 'Meldung: Fenster klemmt: offen, seit 01.12.2026',
  ])
  expect(fileOpenItems(i).map((x) => x.jump.target)).toEqual(['mietkonto:zahlungen', 'mietkonto:zahlungen', 'mietkonto:zahlungen', 'stammdaten', 'wartung'])
})

test('nicht versandte Abrechnung ist kein Rückstand des Mieters', () => {
  const [item] = fileOpenItems(input({ settlements: { claims: [settlement({ sentAt: null, openCents: 30000, payments: [] })], unassigned: [], staleDesignations: [] } }))
  expect(item?.tone).toBe('neutral')
  expect(flat(item?.text ?? '')).toBe('Nachzahlung 300,00 €, noch nicht als versendet markiert')
})

test('ohne erfasste Mieten steht kein Rückstand da, sondern warum', () => {
  const i = input({ view: view(60000, false) })
  expect(open(i)).toEqual([])
  expect(fileRentNote(i)).toContain('keine Mietzahlungen erfasst')
  expect(fileRentNote(input())).toBeNull()
})

test('Kaution: fehlender Rest mit und ohne Buchung, nach dem Ende das noch Vorhandene', () => {
  const deposits = [{ id: 'd', tenancyId: 't1', date: '2024-01-05', kind: 'received' as const, amountCents: 100000 }]
  expect(open(input({ tenancy: { ...TENANCY, depositCents: 150000 } }))).toEqual(['Kaution: 1.500,00 € vereinbart, kein Eingang erfasst'])
  expect(open(input({ tenancy: { ...TENANCY, depositCents: 150000 }, deposits }))).toEqual(['Kaution: 500,00 € von 1.500,00 € noch nicht eingegangen'])
  expect(open(input({ tenancy: { ...TENANCY, depositCents: 100000, end: '2026-10-31' }, deposits }))).toEqual(['Kaution: 1.000,00 € liegen noch bei Ihnen, das Mietverhältnis ist beendet'])
})

test('nur dieses Mietverhältnis', () => {
  const i = input({
    settlements: { claims: [settlement({ tenancyId: 't2' })], unassigned: [{ paymentId: 'u', tenancyId: 't2', tenantName: 'Fremd', unitName: 'OG', date: '2026-01-01', cents: 1 }], staleDesignations: [] },
    claims: { claims: [claim({ tenancyId: 't2', openCents: 5 })], stale: [] }, increases: [increase({ tenancyId: 't2' })], damages: [damage({ tenancyId: 't2' }), damage({ tenancyId: null })],
    deposits: [{ id: 'd', tenancyId: 't2', date: '2024-01-05', kind: 'received', amountCents: 1 }],
  })
  expect(open(i)).toEqual([])
  expect(fileHistory(i).map((e) => e.key)).toEqual(['rent:2026-03', 'start'])
})

test('Verlauf neueste zuerst, Mieterhöhung mit alter und neuer Miete; Eckdaten von heute', () => {
  const i = input({ settlements: { claims: [settlement()], unassigned: [], staleDesignations: [] } })
  expect(fileHistory(i).map((e) => [e.date, flat(e.text)])).toEqual([
    ['2026-03-10', 'Abrechnung 2025: 100,00 € gezahlt'], ['2026-03-01', 'Kaltmiete 650,00 € statt 600,00 €'],
    ['2026-02-20', 'Abrechnung 2025 versandt: Nachzahlung 300,00 €'], ['2024-01-01', 'Mietbeginn'],
  ])
  expect(fileFacts(TENANCY, TODAY).map((f) => flat(`${f.label}: ${f.value}`))).toEqual(
    ['Mietzeit: seit 01.01.2024', 'Kaltmiete im Monat: 650,00 €', 'Vorauszahlung im Monat: 150,00 €', 'Personen: 2', 'Kontakt: 0123 456'])
})

test('Personen: die Staffel am heutigen Tag, nach dem Auszug die letzte, nicht das abgeleitete Feld', () => {
  const persons = (o: Partial<Tenancy>) => fileFacts({ ...TENANCY, persons: 1, ...o }, TODAY).find((f) => f.label === 'Personen')?.value
  const personHistory = [{ from: '2024-01-01', persons: 2 }, { from: '2025-06-01', persons: 3 }]
  expect(persons({ personHistory })).toBe('3')
  expect(persons({ personHistory, end: '2025-03-31' })).toBe('2')
  expect(persons({ personHistory: [...personHistory, { from: '2027-02-01', persons: 4 }] })).toBe('3 → 4 ab 01.02.2027')
  expect(persons({ personHistory: [] })).toBe('1')
})

test('Arbeiten: in der Wohnung während der Mietzeit oder am Schaden dieses Mieters, mit Sprung zur Arbeit', () => {
  const works = [
    work(), work({ id: 'davor', doneOn: '2023-12-31' }), work({ id: 'andere', unitId: 'u2' }), work({ id: 'haus', unitId: null }),
    // Der Schaden sagt, zu wem die Arbeit gehört, auch nach dem Auszug und gegen die Mietzeit
    work({ id: 'eigen', doneOn: '2026-11-02', damageId: 's1', description: null, contractor: null }), work({ id: 'vormieter', damageId: 'alt' }), work({ id: 'offen', damageId: 'ohne' }),
  ]
  const damages = [damage({ status: 'done', doneOn: null }), damage({ id: 'alt', tenancyId: 't0' }), damage({ id: 'ohne', tenancyId: null })]
  const events = fileHistory(input({ tenancy: { ...TENANCY, end: '2026-09-30' }, works, damages })).filter((e) => e.key.startsWith('work:'))
  expect(events.map((e) => [e.key, e.date, e.text])).toEqual([
    ['work:eigen', '2026-11-02', 'Reparatur: Fenster klemmt'], ['work:w1', '2025-04-02', 'Reparatur: Fenster eingestellt (Firma Muster)'], ['work:offen', '2025-04-02', 'Reparatur: Fenster eingestellt (Firma Muster)'],
  ])
  expect(events[0]?.jump).toEqual({ label: 'Arbeit öffnen', target: 'wartung', focus: { kind: 'work', id: 'eigen' } })
})

// ---------- Durchsicht von #1168: „Nichts offen“ nur, wenn wirklich nichts offen ist ----------
const account = (o: Partial<NonNullable<RentStatementView['statement']['account']>>, v = view()): RentStatementView =>
  ({ ...v, statement: { ...v.statement, account: { notDemandableCents: 0, deferredCents: 0, closingBalanceCents: 0, ...o } } })
const plan = (o: Partial<InstallmentPlanView> = {}): InstallmentPlanView => ({
  id: 'r1', tenancyId: 't1', subject: 'arrears', agreedOn: '2026-10-01', rates: [], tenantName: 'Erika Mustermann', unitName: 'EG', label: 'Mietrückstand',
  totalCents: 50000, paidCents: 0, openCents: 50000, overdueCents: 0, ...o,
} as unknown as InstallmentPlanView)

test('M1a Gestundeter Rückstand: einmal genannt, nicht rot; Überfälliges rot; ohne geführtes Konto aus der Vereinbarung', () => {
  const i = input({ view: account({ deferredCents: 50000, closingBalanceCents: -50000 }), plans: [plan()] })
  expect(open(i)).toEqual(['Miete: 500,00 € in Raten vereinbart, nichts überfällig'])
  expect(fileOpenItems(i)[0]?.tone).toBe('neutral')
  expect(fileOpenItems(i)[0]?.jump.focus).toEqual({ kind: 'installments', tenancyId: 't1' })
  const late = input({ view: account({ deferredCents: 40000, closingBalanceCents: -50000 }, view(10000)), plans: [plan({ overdueCents: 10000 })] })
  expect(open(late)).toEqual(['Miete: 100,00 € Rückstand aus einem Monat', 'Miete: weitere 400,00 € in Raten vereinbart, noch nicht fällig', 'Ratenvereinbarung: Mietrückstand, gesamt 500,00 €, gezahlt 0,00 €, Rest 500,00 €, davon überfällig 100,00 €'])
  expect(open(input({ view: view(0, false), plans: [plan()] }))).toEqual(['Miete: 500,00 € in Raten vereinbart, nichts überfällig'])
})

test('M1a Fällige Miete vor dem Rückstand und nicht einzeln Einforderbares stehen neutral da', () => {
  const v = view()
  v.statement.months = [
    { month: '2026-12', status: 'notDue', dueOn: '2026-12-04', openCents: 65000 }, { month: '2027-01', status: 'notDue', dueOn: '2027-01-04', openCents: 65000 },
  ] as unknown as RentStatementView['statement']['months']
  const items = fileOpenItems(input({ view: account({ notDemandableCents: 20000 }, v) }))
  expect(items.map((x) => flat(x.text))).toEqual(['650,00 € fällig, zählt noch nicht als Rückstand', '200,00 € Vorauszahlungen offen, nicht mehr einzeln einforderbar (über die Abrechnung)'])
  expect(items.every((x) => x.tone === 'neutral')).toBe(true)
})

test('M1b Guthaben nur nach dem Auszug; im laufenden Vertrag ist es vorausbezahlte Miete', () => {
  expect(open(input({ tenancy: { ...TENANCY, end: '2026-06-30' }, view: account({ closingBalanceCents: 50000 }) }))).toEqual(['Miete: 500,00 € mehr gezahlt als bis zum Mietende vereinbart'])
  expect(open(input({ view: account({ closingBalanceCents: 50000 }) }))).toEqual([])
})

test('M1c Vorbehalte stehen auch neben einem geführten Konto, ohne Worte vom Druckblatt', () => {
  const v = view()
  expect(fileRentNote(input({ view: { ...v, statement: { ...v.statement, recording: { ...v.statement.recording, from: '2025-01' } } } }))).toContain('sind nicht erfasst')
  expect(fileRentNote(input({ property: { name: 'H', address: '', rentElsewhereFrom: '2026-07' }, tenancy: { ...TENANCY, end: '2026-08-31' } }))).toContain('anderen Programm')
  const elsewhere = input({ property: { name: 'H', address: '', rentElsewhereFrom: '2020-01' }, tenancy: { ...TENANCY, end: '2025-03-31' }, view: { ...v, statement: { ...v.statement, account: null } } })
  for (const i of [input({ view: view(0, false) }), elsewhere]) {
    expect(fileRentNote(i)).toBeTruthy()
    expect(fileRentNote(i)).not.toContain('Blatt')
  }
})

test('M1d, S1 Kaution ohne Buchung: nach dem Auszug laut Stammdaten noch da; die vereinbarte Höhe steht im Stand', () => {
  const ended = { ...TENANCY, end: '2026-06-30', depositCents: 150000 }
  expect(open(input({ tenancy: { ...ended, depositStatus: 'erhalten' } }))).toEqual(['Kaution: laut Stammdaten erhalten (vereinbart 1.500,00 €), Rückgabe oder Abrechnung nicht erfasst'])
  expect(open(input({ tenancy: { ...ended, depositStatus: 'zurückgezahlt' } }))).toEqual([])
  expect(open(input({ tenancy: { ...TENANCY, depositCents: 150000, depositStatus: 'erhalten' } }))).toEqual([])
  expect(flat(fileDepositText(ended, []))).toContain('Vereinbart: 1.500,00 €.')
  expect(flat(fileDepositText(ended, [{ id: 'd', tenancyId: 't1', date: '2024-01-05', kind: 'received', amountCents: 100000 }])).match(/ereinbart/g)).toHaveLength(1)
})

test('M2, S2 Mietkonto: letztes Jahr des Ausgezogenen, bei Beginn im nächsten Jahr keines', () => {
  expect(fileLedgerYear({ start: '2024-01-01', end: '2025-06-30' }, TODAY)).toBe(2025)
  expect(fileLedgerYear({ start: '2024-01-01', end: null }, TODAY)).toBe(2026)
  expect(fileLedgerYear({ start: '2027-01-01', end: null }, TODAY)).toBeNull()
  expect(fileOpenItems(input({ tenancy: { ...TENANCY, end: '2025-06-30' }, view: view(5000) }))[0]?.jump.year).toBe(2025)
})

test('S6 Zahlungen ohne Forderung oder Abrechnung stehen als offen da und im Verlauf', () => {
  const i = input({
    claims: { claims: [], stale: [{ paymentId: 'z', tenancyId: 't1', date: '2026-02-01', cents: 5000, designatedClaim: 'weg' }, { paymentId: 'y', tenancyId: 't2', date: '2026-02-01', cents: 1, designatedClaim: 'weg' }] },
    settlements: { claims: [], unassigned: [{ paymentId: 'u', tenancyId: 't1', tenantName: 'E', unitName: 'EG', date: '2026-01-01', cents: 700 }], staleDesignations: [{ paymentId: 'u', designatedSettlement: 'x' }] },
  })
  expect(open(i)).toEqual(['Zahlung ohne Abrechnung: 7,00 € am 01.01.2026, steht derzeit keiner Abrechnung gegenüber', 'Zahlung ohne Forderung: 50,00 € am 01.02.2026, zu einer Forderung, die es nicht mehr gibt'])
  expect(fileHistory(i).map((e) => e.key)).toEqual(expect.arrayContaining(['stale:z', 'loose:u']))
})

test('S7 Nachzahlung und Forderung in Raten: rot nur, was überfällig ist, und nicht doppelt über die Vereinbarung', () => {
  const inRates = (overdue: number) => input({
    settlements: { claims: [settlement({ installmentPlanId: 'r1', installmentOverdueCents: overdue })], unassigned: [], staleDesignations: [] },
    claims: { claims: [claim({ openCents: 7000, installmentPlanId: 'r2', installmentOverdueCents: overdue })], stale: [] },
    plans: [plan({ subject: 'settlement', overdueCents: overdue } as Partial<InstallmentPlanView>)],
  })
  expect(open(inRates(0))).toEqual(['Abrechnung 2025: 200,00 € in Raten vereinbart, nichts überfällig', 'Verlorener Schlüssel: 70,00 € in Raten vereinbart, nichts überfällig'])
  expect(fileOpenItems(inRates(0)).map((x) => x.tone)).toEqual(['neutral', 'neutral'])
  expect(open(inRates(1000))[0]).toBe('Abrechnung 2025: 200,00 € in Raten vereinbart, davon 10,00 € überfällig')
  expect(fileOpenItems(inRates(1000)).map((x) => x.tone)).toEqual(['red', 'red'])
})

test('K1, K2, K6: keine null Personen, kein doppeltes Wort, abgelöste Forderung gekennzeichnet', () => {
  expect(fileFacts({ ...TENANCY, persons: 0 }, TODAY).map((f) => f.label)).not.toContain('Personen')
  const i = input({
    works: [work({ description: 'Reparatur Fenster', contractor: null })], damages: [damage({ title: 'Meldung vom Mieter' })],
    claims: { claims: [claim({ superseded: true, openCents: 9000, payments: [] })], stale: [] },
  })
  const texts = fileHistory(i).map((e) => flat(e.text))
  expect(texts).toEqual(expect.arrayContaining(['Reparatur Fenster', 'Meldung vom Mieter', 'Forderung: Verlorener Schlüssel, 90,00 € (abgelöst)']))
})

test('N1 Vorauszahlung im Saldo der Abrechnung steht nicht noch einmal da, auch ohne Zeile im Jahr; als gezahlt Angerechnetes und Verfristetes bleibt', () => {
  const via = (...notDemandable: { reason: 'inStatement' | 'creditedAsPaid' | 'deadlinePassed'; label: string; cents: number }[]) => {
    const v = view()
    v.statement.account = { notDemandableCents: notDemandable.reduce((a, n) => a + n.cents, 0), notDemandable, deferredCents: 0, closingBalanceCents: -1 }
    return open(input({ view: v }))
  }
  expect(via({ reason: 'inStatement', label: '2024', cents: 10000 })).toEqual([])
  for (const reason of ['creditedAsPaid', 'deadlinePassed'] as const) {
    expect(via({ reason: 'inStatement', label: '2024', cents: 10000 }, { reason, label: '2025', cents: 2500 })).toEqual(['Miete: 25,00 € Vorauszahlungen offen, nicht mehr einzeln einforderbar (über die Abrechnung)'])
  }
})

test('N2 Bürgschaft und verpfändetes Konto: nie „kein Eingang“; offen nur, wenn der Stand es sagt', () => {
  for (const [depositForm, name] of [['guarantee', 'Bürgschaft oder Kautionsversicherung'], ['pledged', 'verpfändetes Sparbuch des Mieters']] as const) {
    const t = { ...TENANCY, depositCents: 150000, depositForm }
    expect(open(input({ tenancy: t }))).toEqual([])
    expect(open(input({ tenancy: { ...t, depositStatus: 'offen' } }))).toEqual([`Kaution: ${name} über 1.500,00 € vereinbart, noch nicht als erhalten vermerkt`])
    expect(open(input({ tenancy: { ...t, depositStatus: 'erhalten' } }))).toEqual([])
  }
})

test('N3 Zahlung ohne Abrechnung ist nur offen, wenn es eine Abrechnung gibt, der man sie zuordnen kann; sonst nur im Verlauf', () => {
  // Erfasst erst ab 2026: Die Abrechnung 2025 lag vor Mietfuchs
  const started = view()
  started.statement.recording.from = '2026-01'
  const loose = (date: string, claims: SettlementClaim[]) => input({ view: started, settlements: { claims, unassigned: [{ paymentId: 'u', tenancyId: 't1', tenantName: 'E', unitName: 'EG', date, cents: 700 }], staleDesignations: [] } })
  const paid = settlement({ openCents: 0 })
  for (const i of [loose('2026-01-01', []), loose('2025-06-01', [paid]), loose('2026-01-01', [{ ...paid, tenancyId: 't2' }])]) {
    expect(open(i)).toEqual([])
    expect(fileHistory(i).map((e) => e.key)).toContain('loose:u')
  }
  expect(open(loose('2026-01-01', [paid]))).toEqual(['Zahlung ohne Abrechnung: 7,00 € am 01.01.2026, keiner Abrechnung zugeordnet'])
})

test('Zahlung ohne Zuordnung, deren Abrechnung wieder geöffnet ist: steht derzeit keiner Abrechnung gegenüber', () => {
  const loose = (date: string, periodRules?: PeriodRules) => input({
    property: { name: 'H', address: '', ...(periodRules ? { periodRules } : {}) },
    settlements: { claims: [], unassigned: [{ paymentId: 'u', tenancyId: 't1', tenantName: 'E', unitName: 'EG', date, cents: 40000 }], staleDesignations: [] },
  })
  expect(open(loose('2026-04-10'))).toEqual(['Zahlung ohne Abrechnung: 400,00 € am 10.04.2026, steht derzeit keiner Abrechnung gegenüber'])
  // Im ersten Jahr endet noch kein Zeitraum, mit Abrechnung ab Mai schon im April 2024
  expect(open(loose('2024-07-01'))).toEqual([])
  expect(open(loose('2024-07-01', { startMonth: 5, changes: [] }))).toHaveLength(1)
})

test('Noch nicht versandte Abrechnung, auf die schon gezahlt ist: der Rest steht dabei', () => {
  const waiting = (o: Partial<SettlementClaim>) => open(input({ settlements: { claims: [settlement({ sentAt: null, ...o })], unassigned: [], staleDesignations: [] } }))
  expect(waiting({})).toEqual(['Abrechnung 2025: Nachzahlung 300,00 €, davon noch 200,00 € offen, noch nicht als versendet markiert'])
  expect(waiting({ openCents: 30000, payments: [] })).toEqual(['Abrechnung 2025: Nachzahlung 300,00 €, noch nicht als versendet markiert'])
  expect(waiting({ openCents: -5000, laterPrepaymentCents: 25000 })).toEqual(['Abrechnung 2025: Nachzahlung 300,00 €, nach Zahlungen 50,00 € zu erstatten, noch nicht als versendet markiert'])
})

test('Als gezahlt angerechnete Vorauszahlung: offen ist nur der Teil, der in der Abrechnung fehlt', () => {
  // Vereinbart 1.200 €, angepasst auf 1.100 €, gezahlt 1.000 €
  const v = view()
  v.statement.account = { notDemandableCents: 20000, notDemandable: [{ reason: 'creditedAsPaid', label: '2025', cents: 20000, differenceCents: 10000 }], deferredCents: 0, closingBalanceCents: -20000 }
  expect(open(input({ view: v }))).toEqual(['Miete: 100,00 € Vorauszahlungen offen, nicht mehr einzeln einforderbar (über die Abrechnung)'])
})

test('Verkauftes Objekt: die Kaution eines bleibenden Mieters ist noch dem Erwerber zu übergeben', () => {
  const sold = { name: 'H', address: '', archivedOn: '2026-03-31', archiveReason: 'verkauft' as const }
  const t = { ...TENANCY, depositCents: 100000 }
  const received = { id: 'k', tenancyId: 't1', kind: 'received' as const, date: '2024-01-01', amountCents: 100000 }
  expect(open(input({ property: sold, tenancy: t, deposits: [received] }))).toEqual(['Kaution: 1.000,00 € liegen noch bei Ihnen, noch dem Erwerber zu übergeben'])
  expect(open(input({ property: sold, tenancy: { ...t, end: '2026-06-30' }, deposits: [received] }))).toEqual(['Kaution: 1.000,00 € liegen noch bei Ihnen, das Mietverhältnis ist beendet: abrechnen oder dem Erwerber übergeben'])
  expect(open(input({ property: sold, tenancy: { ...t, depositStatus: 'erhalten' } }))).toEqual(['Kaution: laut Stammdaten erhalten (vereinbart 1.000,00 €), noch dem Erwerber zu übergeben'])
  // Der Übergang steht noch bevor, oder die Kaution ist übergeben
  expect(open(input({ property: { ...sold, archivedOn: '2027-03-31' }, tenancy: t, deposits: [received] }))).toEqual([])
  const given = [received, { ...received, id: 'g', kind: 'handedOver' as const, date: '2026-04-02' }]
  expect(open(input({ property: sold, tenancy: t, deposits: given }))).toEqual([])
  // Übergabe gebucht, das Objekt aber nicht als verkauft archiviert
  expect(open(input({ tenancy: t, deposits: given }))).toEqual(['Kaution: Übergabe an den Erwerber gebucht, das Objekt ist aber nicht als verkauft oder übertragen archiviert'])
})

test('S1, K1 Kaution wie im Reiter „Kautionen“: nach der Übergabe fehlt nichts mehr, am letzten Miettag ist sie abzurechnen', () => {
  const sold = { name: 'H', address: '', archivedOn: '2026-03-31', archiveReason: 'verkauft' as const }
  const t = { ...TENANCY, depositCents: 100000 }
  const received = { id: 'k', tenancyId: 't1', kind: 'received' as const, date: '2024-01-01', amountCents: 40000 }
  const given = { ...received, id: 'g', kind: 'handedOver' as const, date: '2026-04-02' }
  expect(open(input({ property: sold, tenancy: t, deposits: [received, given] }))).toEqual([])
  expect(open(input({ tenancy: t, deposits: [received] }))).toEqual(['Kaution: 600,00 € von 1.000,00 € noch nicht eingegangen'])
  const today = input({}).view.statement.asOf ?? ''
  expect(open(input({ tenancy: { ...t, end: today }, deposits: [received] }))).toEqual(['Kaution: 400,00 € liegen noch bei Ihnen, das Mietverhältnis ist beendet'])
})

// ---------- Versand je Mieter und Einwendungen (#699, #1016) ----------

test('Offene Einwendungen des Mieters sind offen und führen zur Karte im Zeitraum der Abrechnung; fremde nicht', () => {
  const o = { status: 'open' as const, id: 'openObjection:1', date: '2026-03-01', period: periodKey('2025-01'), label: '2025', tenancyId: 't1', tenantName: 'A', late: false }
  const list = fileOpenItems(input({ objections: [o, { ...o, id: 'openObjection:2', label: '2024/2025', late: true, heating: 'h|2024-07' }, { ...o, id: 'openObjection:3', tenancyId: 'fremd' }] }))
  expect(list.map((x) => `${x.title}: ${x.text}`)).toEqual([
    'Einwendung: gegen die Abrechnung 2025, eingegangen am 01.03.2026, noch offen',
    'Einwendung: gegen die Heizkostenabrechnung 2024/2025, eingegangen am 01.03.2026, noch offen, vermutlich verspätet',
  ])
  expect(list.map((x) => x.jump)).toEqual([
    { label: 'Einwendung öffnen', target: 'abrechnung', focus: { kind: 'section', section: 'objections' }, period: '2025-01' },
    { label: 'Einwendung öffnen', target: 'abrechnung', focus: { kind: 'heatingObjections', id: 'h|2024-07' }, period: '2025-01' },
  ])
})

test('Verlauf nennt jede Einwendung am Tag ihres Eingangs; eine erledigte ist nicht mehr offen, steht aber da (#1016)', () => {
  const o = { status: 'done' as const, id: 'openObjection:1', date: '2026-03-01', period: periodKey('2025-01'), label: '2025', tenancyId: 't1', tenantName: 'A', late: false }
  const i = input({ objections: [o, { ...o, id: 'openObjection:2', date: '2026-04-01', label: '2024/2025', heating: 'h|2024-07', status: 'open' }, { ...o, id: 'openObjection:3', tenancyId: 'fremd' }] })
  expect(fileOpenItems(i).map((x) => x.key)).toEqual(['openObjection:2'])
  const events = fileHistory(i).filter((e) => e.key.startsWith('openObjection:'))
  expect(events.map((e) => `${e.date} ${e.text}`)).toEqual([
    '2026-04-01 Einwendung gegen die Heizkostenabrechnung 2024/2025 eingegangen (noch offen)',
    '2026-03-01 Einwendung gegen die Abrechnung 2025 eingegangen (erledigt)',
  ])
  expect(events[1]?.jump).toEqual({ label: 'Einwendung öffnen', target: 'abrechnung', focus: { kind: 'section', section: 'objections' }, period: '2025-01' })
})

test('Versand je Mieter (#699): Die Akte nimmt das Datum dieses Mieters; „noch nicht versendet“ ist offen, auch wenn andere sie haben', () => {
  const of = (sentAt: string | null, tenancyId = 't1') => settlement({ key: `k${tenancyId}`, tenancyId, label: 'Abrechnung 2025', sentAt, closedOn: '2026-01-15', dueCents: 5000, openCents: 5000 })
  const i = (sentAt: string | null) => input({ settlements: { claims: [of('2026-01-20', 'fremd'), of(sentAt)], unassigned: [], staleDesignations: [] } })
  const line = (sentAt: string | null) => fileHistory(i(sentAt)).filter((e) => e.key === 'settlement:kt1').map((e) => `${e.date} ${e.text}`)[0]
  expect(line('2026-02-10')).toMatch(/^2026-02-10 Abrechnung 2025 versandt/)
  expect(line(null)).toMatch(/^2026-01-15 Abrechnung 2025 abgeschlossen/)
  expect(open(i(null))[0]).toContain('noch nicht als versendet markiert')
})
