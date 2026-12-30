// Auszug des Mietkontos und Zahlungserinnerung als Brief (#696), ohne DOM: Der Text setzt nur ein, was der Server
// gerechnet hat (`RentStatementView`, `SettlementClaim`). Die Summe der Erinnerung ist die des Servers, nie eine eigene;
// der feste Text nennt keine Rechtsfolge.
import { expect, test } from 'vitest'
import { periodKey } from '../../shared/period.ts'
import { reminderQrReason, rentReminderLetter, rentStatementLetter } from './rentLetter'
import type { RentLedgerRow, RentStatement, RentStatementView, SettlementClaim } from './types'

const flat = (s: string) => s.replace(/ | /g, ' ')
const LANDLORD = { landlordName: 'Petra Vermieterin', landlordAddress: 'Gartenweg 3, 54321 Beispielstadt', landlordContact: 'Tel. 0123 456789', iban: 'DE02120300000000202051' }
const PROPERTY = { name: 'Haus Birke', address: 'Lindenweg 12, 12345 Musterstadt' }
const TENANCY = { tenantName: 'Erika Mustermann', correspondenceAddress: 'Neue Straße 5, 99999 Anderswo', letterSalutation: 'Sehr geehrte Frau Mustermann' }

const row = (over: Partial<RentLedgerRow> = {}): RentLedgerRow => ({
  tenancyId: 't', tenantName: 'Erika Mustermann', unitName: 'EG links', months: [],
  sollYearCents: 720000, baseRentYearCents: 600000, prepaymentYearCents: 120000, flatRateYearCents: 0, paidYearCents: 80000, settlementYearCents: 0,
  balanceCents: -640000, dueSollCents: 180000, arrearsCents: 160000, notDemandableCents: 0, notDemandable: [], openMonths: 3,
  openingBalanceCents: -60000, closingBalanceCents: -700000, ...over,
})
const statement = (over: Partial<RentStatement> = {}): RentStatement => ({
  year: 2026, asOf: '2026-03-20', tenancyId: 't', tenantName: 'Erika Mustermann', unitName: 'EG links', row: row(), account: { notDemandableCents: 0, deferredCents: 0, closingBalanceCents: -700000 },
  months: [
    { month: '2026-01', sollCents: 60000, paidCents: 20000, openCents: 40000, status: 'partial', dueOn: '2026-01-05', payments: [{ date: '2026-01-05', cents: 30000, paymentId: 'z1' }, { date: '2026-01-20', cents: -10000, paymentId: 'z2' }], laterPayments: [] },
    { month: '2026-02', sollCents: 60000, paidCents: 60000, openCents: 0, status: 'paid', dueOn: '2026-02-04', payments: [{ date: '2026-02-03', cents: 60000, paymentId: 'z3' }], laterPayments: [] },
    { month: '2026-03', sollCents: 60000, paidCents: 0, openCents: 60000, status: 'open', dueOn: '2026-03-04', payments: [], laterPayments: [] },
    { month: '2026-04', sollCents: 60000, paidCents: 0, openCents: 60000, status: 'notDue', dueOn: '2026-04-07', payments: [], laterPayments: [] },
    { month: '2026-05', sollCents: 0, paidCents: 0, openCents: 0, status: 'paid', payments: [], laterPayments: [] },
  ],
  open: [], openTotalCents: 160000, recording: { rentRecorded: true, from: null, rentReceivedCents: 0, afterAsOf: false, prepaid: [] }, ...over,
})
const VIEW: RentStatementView = {
  statement: statement(), depositRentCents: 0,
  reminder: { asOf: '2026-03-20', totalCents: 160000, open: [{ month: '2025-12', dueOn: '2025-12-03', openCents: 60000 }, { month: '2026-01', dueOn: '2026-01-05', openCents: 40000 }, { month: '2026-03', openCents: 60000 }] },
}
const base = { tenancy: TENANCY, property: PROPERTY, landlord: LANDLORD, today: '2026-03-20' }
const reminder = (over: Partial<Parameters<typeof rentReminderLetter>[0]> = {}) => rentReminderLetter({ ...base, view: VIEW, payBy: '2026-04-03', extra: '', qr: false, ...over })
const claim = (over: Partial<SettlementClaim> = {}): SettlementClaim => ({
  key: 'k', designation: 'objekt:h|2025-01', tenancyId: 't', tenantName: 'Erika Mustermann', unitName: 'EG links', tenancyEnd: null,
  label: 'Abrechnung 2025', source: { kind: 'property', propertyId: 'h', period: periodKey('2025-01') }, periodTo: '2025-12-31',
  sentAt: '2026-02-20', closedOn: '2026-02-18', dueCents: 30000, openCents: 20000,
  payments: [{ paymentId: 'p', date: '2026-03-10', cents: 10000 }], ...over,
})

test('Erinnerung: Kopf wie die übrigen Briefe, Betreff mit Wohnung und Objekt', () => {
  const v = reminder()
  expect(v.head.sender).toBe('Petra Vermieterin')
  expect(v.head.recipient).toEqual(['Erika Mustermann', 'Neue Straße 5', '99999 Anderswo'])
  expect(v.head.info.at(-1)).toEqual({ label: null, value: 'Beispielstadt, 20.03.2026' })
  expect(v.subject).toBe('Zahlungserinnerung: Miete\nEG links, Lindenweg 12, 12345 Musterstadt')
  expect(v.salutation).toBe('Sehr geehrte Frau Mustermann,')
  expect(v.signature).toBe('Petra Vermieterin')
})

test('Erinnerung: offene Monate mit Fälligkeit und Betrag, die Summe ist die des Servers', () => {
  const v = reminder()
  expect(v.rows.map((r) => [r.month, r.due, flat(r.open)])).toEqual([
    ['Dezember 2025', '03.12.2025', '600,00 €'], ['Januar 2026', '05.01.2026', '400,00 €'], ['März 2026', '', '600,00 €'],
  ])
  expect(flat(v.total)).toBe('1.600,00 €')
  // Nie nachgerechnet: Eine Summe des Servers, die nicht zu den Zeilen passte, stünde so da (und fiele dort im Test auf).
  const odd = reminder({ view: { ...VIEW, reminder: { ...VIEW.reminder, totalCents: 123456 } } })
  expect(flat(odd.total)).toBe('1.234,56 €')
  expect(flat(odd.payment)).toContain('1.234,56 €')
  expect(flat(v.intro)).toBe('im Mietkonto für EG links, Lindenweg 12, 12345 Musterstadt sind mit Stand vom 20.03.2026 die folgenden Beträge aus fälligen Monaten noch offen:')
})

test('Erinnerung: Bitte um Zahlung bis zum gewählten Tag auf das Konto mit IBAN und Verwendungszweck; ohne IBAN kein Konto', () => {
  expect(flat(reminder().payment)).toBe('Bitte überweisen Sie den offenen Betrag von 1.600,00 € bis zum 03.04.2026 auf das Konto mit der IBAN DE02 1203 0000 0000 2020 51 (Petra Vermieterin). Geben Sie als Verwendungszweck bitte „Miete, EG links“ an.')
  const none = reminder({ landlord: { ...LANDLORD, iban: '' } })
  expect(flat(none.payment)).toBe('Bitte zahlen Sie den offenen Betrag von 1.600,00 € bis zum 03.04.2026. Geben Sie dabei bitte „Miete, EG links“ an.')
})

test('Erinnerung: keine Rechtsfolge im festen Text', () => {
  // Auch mit freiem Zusatz: Der Text des Nutzers bleibt, wie er ist, und färbt den festen Teil nicht.
  for (const extra of ['', 'Sie sind in Verzug; nach § 286 BGB fallen Zinsen an.']) {
    const v = reminder({ extra, qr: true })
    const fixed = [v.subject, v.salutation, v.intro, ...v.rows.flatMap((r) => [r.month, r.due, r.open]), v.total, v.payment, v.closing, v.greeting].join(' ')
    expect(fixed).not.toMatch(/Verzug|Zins|Kündig|Frist|Mahn|Gebühr|§|spätestens|innerhalb|rechtlich|gerichtlich|Anwalt|Kosten/i)
    expect(v.extra).toEqual(extra === '' ? [] : [extra])
  }
})

test('Erinnerung: der freie Zusatz steht als eigene Absätze, leer entfällt er', () => {
  expect(reminder({ extra: '  ' }).extra).toEqual([])
  expect(reminder({ extra: 'Erster Absatz.\n\n\nZweiter\nAbsatz. ' }).extra).toEqual(['Erster Absatz.', 'Zweiter\nAbsatz.'])
})

test('Erinnerung: QR-Code nur auf Wunsch und mit Vermieter und IBAN aus dem EWR, über den Betrag des Servers und den Zweck aus dem Text', () => {
  expect(reminder().qr).toBeNull()
  const v = reminder({ qr: true })
  expect(v.qr?.amountCents).toBe(160000)
  expect(v.qr?.iban).toBe('DE02120300000000202051')
  expect(v.qr?.payload.split('\n')[7]).toBe('EUR1600.00')
  expect(v.qr?.purpose).toBe('Miete, EG links')
  expect(reminder({ landlord: { ...LANDLORD, iban: '' }, qr: true }).qr).toBeNull()
  expect(reminderQrReason(LANDLORD)).toBeNull()
  expect(reminderQrReason({ ...LANDLORD, iban: 'CH9300762011623852957' })).toContain('IBAN aus dem EWR')
})

// Integrationsdurchsicht 0.21 S1: Ein Teil des Rückstands gleicht sich mit nachgezahlten Vorauszahlungen aus einer
// Abrechnung aus (#790). Das Mietkonto sagt „Mahnen Sie diesen Teil nicht an“; die Erinnerung nennt die offenen Monate
// wie bisher, fordert und kodiert aber nur den Rest, beide Zahlen vom Server.
test('Erinnerung: der Ausgleich mit nachgezahlten Vorauszahlungen wird verrechnet und nicht gefordert, auch nicht im QR-Code', () => {
  const view: RentStatementView = { ...VIEW, reminder: { ...VIEW.reminder, arrearsOffset: { cents: 15000, labels: ['Abrechnung 2025'], remainingCents: 145000, creditCents: 15000 } } }
  const v = reminder({ view, qr: true })
  expect(flat(v.total)).toBe('1.600,00 €')
  expect(v.offset && [flat(v.offset.label), flat(v.offset.value), flat(v.offset.remaining)]).toEqual(['Verrechnet mit nachgezahlten Vorauszahlungen aus der Abrechnung 2025', '-150,00 €', '1.450,00 €'])
  // Durchsicht S-c: Die Erinnerung erklärt die Verrechnung offen (§ 388 BGB), ohne „ich“ oder „wir“ wie die übrigen Briefe.
  expect(flat(v.offset?.note ?? '')).toBe('Ihr Guthaben aus der Abrechnung 2025 von 150,00 € (Vorauszahlungen, die Sie nachgezahlt haben) wird mit diesem Rückstand verrechnet; zu zahlen bleiben 1.450,00 €.')
  expect(flat(v.payment)).toBe('Bitte überweisen Sie den offenen Betrag von 1.450,00 € bis zum 03.04.2026 auf das Konto mit der IBAN DE02 1203 0000 0000 2020 51 (Petra Vermieterin). Geben Sie als Verwendungszweck bitte „Miete, EG links“ an.')
  expect(v.qr?.amountCents).toBe(145000)
  // Keine Rechtsfolge im Satz zur Verrechnung.
  expect([v.offset?.label, v.offset?.note].join(' ')).not.toMatch(/Verzug|Zins|Kündig|Frist|Mahn|Gebühr|§|\bich\b|\bwir\b/i)
  // Durchsicht S-a: Ist das Guthaben größer als der Ausgleich, nennt der Brief das ganze Guthaben und den Rest.
  const more = reminder({ view: { ...view, reminder: { ...view.reminder, arrearsOffset: { cents: 15000, labels: ['Abrechnung 2025'], remainingCents: 145000, creditCents: 35000 } } } })
  expect(flat(more.offset?.note ?? '')).toBe('Ihr Guthaben aus der Abrechnung 2025 beträgt 350,00 €. Davon werden 150,00 € (Vorauszahlungen, die Sie nachgezahlt haben) mit diesem Rückstand verrechnet; zu zahlen bleiben 1.450,00 €. Die übrigen 200,00 € stehen Ihnen außerdem zu.')
  // Zwei Abrechnungen in einem Satz; ohne Ausgleich keine Zeile.
  const two = reminder({ view: { ...view, reminder: { ...view.reminder, arrearsOffset: { cents: 20000, labels: ['Abrechnung 2025', 'Heizkostenabrechnung 2024/2025'], remainingCents: 140000, creditCents: 20000 } } } })
  expect(flat(two.offset?.label ?? '')).toBe('Verrechnet mit nachgezahlten Vorauszahlungen aus der Abrechnung 2025 und der Heizkostenabrechnung 2024/2025')
  expect(reminder().offset).toBeNull()
})

test('Auszug: je Monat Soll, Zahlungen mit Datum und offener Betrag; Monate ohne Soll fehlen; noch nicht fällig mit *', () => {
  const v = rentStatementLetter({ ...base, view: VIEW, claims: [] })
  expect(v.subject).toBe('Mietkonto 2026: Auszug\nEG links, Lindenweg 12, 12345 Musterstadt')
  expect(v.rows.map((r) => [r.month, flat(r.soll), r.payments.map(flat), flat(r.open)])).toEqual([
    ['Januar', '600,00 €', ['05.01.2026: 300,00 €', '20.01.2026: -100,00 €'], '400,00 €'],
    ['Februar', '600,00 €', ['03.02.2026: 600,00 €'], '0,00 €'],
    ['März', '600,00 €', [], '600,00 €'],
    ['April', '600,00 €', [], '600,00 € *'],
  ])
  expect(v.notDueNote).toBe('* zählt am 20.03.2026 noch nicht als Rückstand')
})

test('#988: Auszug nennt gestundete Monate als gestundet, nicht als Rückstand oder nur „noch nicht fällig“', () => {
  const months = statement().months.map((mo) =>
    mo.month === '2026-03' ? { ...mo, status: 'notDue' as const, deferredCents: 60000 }
      : mo.month === '2026-01' ? { ...mo, deferredCents: 10000 } : mo)
  const v = rentStatementLetter({ ...base, view: { ...VIEW, statement: statement({ months }) }, claims: [] })
  expect(v.rows.map((r) => flat(r.open))).toEqual(['400,00 € (davon gestundet 100,00 €)', '0,00 €', '600,00 € (gestundet)', '600,00 € *'])
  expect(v.deferredNote).toBe('gestundet: laut Ratenvereinbarung erst mit den Raten fällig, zählt nicht als Rückstand')
  expect(rentStatementLetter({ ...base, view: VIEW, claims: [] }).deferredNote).toBeNull()
})

test('Auszug im laufenden Jahr: Summen aus der Zeile des Mietkontos, am Ende der Rückstand zum Stand des Drucks', () => {
  const v = rentStatementLetter({ ...base, view: VIEW, claims: [] })
  expect(v.summary.map((l) => [l.label, flat(l.value)])).toEqual([
    ['Übertrag aus 2025', 'Rückstand 600,00 €'],
    ['Soll 2026', '7.200,00 €'],
    ['Miete eingegangen 2026', '800,00 €'],
    ['Rückstand aus fälligen Monaten, Stand 20.03.2026', '1.600,00 €'],
  ])
  expect(flat(v.intro)).toContain('mit dem Stand vom 20.03.2026')
  // Nicht mehr einzeln einforderbare Vorauszahlungen stehen als eigene Zeile, im Wortlaut des Mietkontos.
  const via = rentStatementLetter({ ...base, view: { ...VIEW, statement: statement({ row: row({ notDemandableCents: 30000 }) }) }, claims: [] })
  expect(via.summary.at(-1)).toEqual({ label: 'Vorauszahlungen, nicht mehr einzeln einforderbar (über die Abrechnung)', value: '300,00 €' })
})

test('Auszug eines vergangenen Jahres: Stand 31.12. wie im Mietkonto, ein später bezahlter Monat nennt den Tag', () => {
  const past = rentStatementLetter({ ...base, today: '2026-11-21', claims: [], view: { ...VIEW, statement: statement({
    year: 2025, asOf: '2026-11-21', row: row({ openingBalanceCents: 0, closingBalanceCents: -60000, arrearsCents: 60000,
      months: [{ month: 12, baseRentCents: 50000, prepaymentCents: 10000, flatRateCents: 0, sollCents: 60000, paidCents: 0, status: 'open', openPrepaymentCents: 10000, openRentCents: 50000, paidLaterOn: '2026-01-10' }] }),
    months: [{ month: '2025-12', sollCents: 60000, paidCents: 0, openCents: 60000, status: 'open', dueOn: '2025-12-03', payments: [], laterPayments: [] }],
  }) } })
  expect(past.rows.map((r) => [r.month, r.payments.map(flat), flat(r.open)])).toEqual([['Dezember', ['bezahlt am 10.01.2026'], '600,00 €']])
  expect(past.summary.map((l) => [l.label, flat(l.value)])).toEqual([
    ['Soll 2025', '7.200,00 €'], ['Miete eingegangen 2025', '800,00 €'], ['Stand 31.12.2025', 'Rückstand 600,00 €'], ['davon Rückstand', '600,00 €'],
  ])
  expect(flat(past.intro)).toContain('mit dem Stand zum 31.12.2025')
  expect(flat(past.intro)).toContain('Zahlungen nach dem 31.12. auf Monate des Jahres nennt die Spalte „Zahlungen“ mit ihrem Tag und dem Zusatz „nach dem 31.12.“; am Stand zum Jahresende ändern sie nichts.')
})

// Durchsicht S1: Dezember 2025 offen, 300 € am 10.01.2026. Der Teil nach dem 31.12. steht mit Tag beim Monat, wie ihn
// der Server aus derselben Tilgung liefert; der Stand zum 31.12. bleibt. Eine Verrechnung aus der Kaution sagt es.
test('Auszug eines vergangenen Jahres: Teilzahlung nach dem 31.12. mit Tag und Zusatz, Zahlung aus der Kaution mit Vermerk', () => {
  const past = rentStatementLetter({ ...base, today: '2026-11-21', claims: [], view: { ...VIEW, statement: statement({
    year: 2025, asOf: '2026-11-21', row: row({ months: [{ month: 12, baseRentCents: 50000, prepaymentCents: 10000, flatRateCents: 0, sollCents: 60000, paidCents: 0, status: 'open', openPrepaymentCents: 10000, openRentCents: 50000 }] }),
    months: [
      { month: '2025-11', sollCents: 60000, paidCents: 60000, openCents: 0, status: 'paid', payments: [{ date: '2025-11-03', cents: 60000, paymentId: 'k', fromDeposit: true }], laterPayments: [] },
      { month: '2025-12', sollCents: 60000, paidCents: 0, openCents: 60000, status: 'open', payments: [], laterPayments: [{ date: '2026-01-10', cents: 30000, paymentId: 'spaet' }] },
    ],
  }) } })
  expect(past.rows.map((r) => [r.month, r.payments.map(flat), flat(r.open)])).toEqual([
    ['November', ['03.11.2025: 600,00 € (aus der Kaution)'], '0,00 €'],
    ['Dezember', ['10.01.2026: 300,00 € (nach dem 31.12.)'], '600,00 €'],
  ])
})

// #1532: Nach einer Rückgabe mit Monat zählt eine spätere Miete für andere Monate. An dem Tag ging nichts ein.
test('Auszug: Ein nach einer Rückgabe neu verrechneter Teil sagt es', () => {
  const v = rentStatementLetter({ ...base, claims: [], view: { ...VIEW, statement: statement({
    months: [{ month: '2026-01', sollCents: 60000, paidCents: 15000, openCents: 45000, status: 'partial', payments: [{ date: '2026-02-15', cents: 15000, paymentId: 'r', rebooked: true }], laterPayments: [] }],
  }) } })
  expect(v.rows[0]?.payments.map(flat)).toEqual(['15.02.2026: 150,00 € (nach Rückgabe neu verrechnet)'])
})

// #1013, Durchsicht D-S1: Eine Buchung aus der Aufrechnung im Anschreiben sagt es im Auszug und in der Erinnerung.
test('Auszug: Zahlung aus der Aufrechnung trägt den Vermerk mit dem Zeitraum der Abrechnung', () => {
  const v = rentStatementLetter({ ...base, claims: [], view: { ...VIEW, statement: statement({
    months: [{ month: '2026-01', sollCents: 60000, paidCents: 50000, openCents: 10000, status: 'partial', payments: [{ date: '2026-02-24', cents: 50000, paymentId: 'a', fromOffset: '2025' }], laterPayments: [] }],
  }) } })
  expect(v.rows[0]?.payments.map(flat)).toEqual(['24.02.2026: 500,00 € (aufgerechnet mit dem Guthaben aus der Abrechnung 2025)'])
})

// Kann-Befund der Durchsicht: Ein Monat mit nicht mehr einzeln einforderbarer Vorauszahlung trägt in „Offen“ ein
// Zeichen mit Fußnote, damit die Summe der Monate zum Rückstand passt.
test('Auszug: Monat mit nicht mehr einzeln einforderbarer Vorauszahlung trägt „**“ mit Fußnote', () => {
  const v = rentStatementLetter({ ...base, claims: [], view: { ...VIEW, statement: statement({
    row: row({ notDemandableCents: 10000, months: [{ month: 1, baseRentCents: 50000, prepaymentCents: 10000, flatRateCents: 0, sollCents: 60000, paidCents: 0, status: 'open', openPrepaymentCents: 10000, openRentCents: 50000, notDemandableCents: 10000 }] }),
    months: [{ month: '2026-01', sollCents: 60000, paidCents: 0, openCents: 60000, status: 'open', payments: [], laterPayments: [] }],
  }) } })
  expect(flat(v.rows[0]?.open ?? '')).toBe('600,00 € **')
  expect(v.notDemandableNote).toBe('** darin Vorauszahlung, die nicht mehr einzeln einforderbar ist (über die Abrechnung); sie zählt nicht zum Rückstand')
  expect(rentStatementLetter({ ...base, view: VIEW, claims: [] }).notDemandableNote).toBeNull()
})

test('Auszug: ein nicht erfasster Monat steht als solcher da, ohne Betrag als offen', () => {
  const v = rentStatementLetter({ ...base, claims: [], view: { ...VIEW, statement: statement({ months: [{ month: '2026-01', sollCents: 60000, paidCents: 0, openCents: 0, status: 'notRecorded', payments: [], laterPayments: [] }] }) } })
  expect(v.rows[0]?.open).toBe('nicht erfasst')
  expect(v.notDueNote).toBeNull()
})

test('Auszug: Nachzahlungen und Guthaben aus Abrechnungen des Mieters stehen getrennt, mit den Zahlen des Servers', () => {
  const v = rentStatementLetter({ ...base, view: VIEW, claims: [claim(), claim({ key: 'g', label: 'Abrechnung Heizkosten 2024/2025', dueCents: -5000, openCents: 0, payments: [{ paymentId: 'q', date: '2026-02-01', cents: -5000 }] })] })
  expect(v.claims.map((c) => [c.label, flat(c.result), c.paid === null ? null : flat(c.paid), flat(c.state)])).toEqual([
    ['Abrechnung 2025', 'Nachzahlung 300,00 €', 'gezahlt 100,00 € (10.03.2026)', '200,00 € offen'],
    ['Abrechnung Heizkosten 2024/2025', 'Guthaben 50,00 €', 'erstattet oder verrechnet 50,00 € (01.02.2026)', 'erstattet'],
  ])
  // Integrationsdurchsicht 0.21 K1: nachgezahlte Vorauszahlungen (#790) und ihr Ausgleich mit dem Rückstand stehen beim Posten.
  const later = rentStatementLetter({ ...base, view: VIEW, claims: [claim({ dueCents: 35000, laterPrepaymentCents: 15000, openCents: -15000, rentArrearsOffsetCents: 15000, payments: [{ paymentId: 'p', date: '2026-02-25', cents: 35000 }] })] })
  expect(later.claims.map((c) => c.notes.map(flat))).toEqual([[
    'Gezahlte Vorauszahlungen, die die Abrechnung nicht anrechnet: 150,00 €; sie stehen Ihnen zu',
    'Der Betrag gleicht sich mit dem Rückstand im Mietkonto aus; nichts auszuzahlen, solange der Rückstand besteht.',
  ]])
  expect(v.claims.map((c) => c.notes)).toEqual([[], []])
  // Durchsicht K-a: Ein erstatteter Posten steht dem Mieter nicht mehr zu; ein Vorjahresauszug zum 31.12. nennt den Ausgleich
  // von heute nicht.
  const refunded = claim({ dueCents: 35000, laterPrepaymentCents: 15000, openCents: 0, payments: [{ paymentId: 'p', date: '2026-02-25', cents: 35000 }, { paymentId: 'q', date: '2026-03-01', cents: -15000 }] })
  expect(rentStatementLetter({ ...base, view: VIEW, claims: [refunded] }).claims.map((c) => c.notes.map(flat))).toEqual([['Gezahlte Vorauszahlungen, die die Abrechnung nicht anrechnet: 150,00 €']])
  const pastView: RentStatementView = { ...VIEW, statement: statement({ year: 2025, asOf: '2026-03-20' }) }
  const past = rentStatementLetter({ ...base, view: pastView, claims: [claim({ dueCents: 35000, laterPrepaymentCents: 15000, openCents: -15000, rentArrearsOffsetCents: 15000 })] })
  expect(past.claims.map((c) => c.notes.map(flat))).toEqual([['Gezahlte Vorauszahlungen, die die Abrechnung nicht anrechnet: 150,00 €; sie stehen Ihnen zu']])
  // Fremde Posten stehen nie im Brief an diesen Mieter.
  expect(rentStatementLetter({ ...base, view: VIEW, claims: [claim({ tenancyId: 'andere' })] }).claims).toEqual([])
})

test('#964: Erinnerung an die Anschrift der Wohnung, wenn der Mieter keine eigene hat', () => {
  const v = reminder({ tenancy: { ...TENANCY, correspondenceAddress: undefined }, unit: { address: 'Lindenweg 12a' } })
  expect(v.head.recipient).toEqual(['Erika Mustermann', 'Lindenweg 12a', '12345 Musterstadt'])
  expect(v.subject).toBe('Zahlungserinnerung: Miete\nEG links, Lindenweg 12a, 12345 Musterstadt')
})

test('Auszug eines verkauften Objekts (#1161): sagt, welche Monate fehlen und welches Geld keinem Monat gilt, nicht wem zu zahlen ist', () => {
  const letter = rentStatementLetter({ ...base, view: { ...VIEW, statement: statement({ row: row({ rentTransfer: { from: '2026-07', unclaimedCents: 12300 } }) }) }, claims: [] })
  expect(letter.transferNotes.map((n) => n.replace(/\s/g, ' '))).toEqual(['Die Mieten ab Juli 2026 führt diese Übersicht nicht auf.', '123,00 € aus Zahlungen des Jahres 2026 sind keinem Monat zugeordnet.'])
  const paid = row({ rentTransfer: { from: '2026-07' }, months: [{ month: 8, baseRentCents: 50000, prepaymentCents: 10000, flatRateCents: 0, sollCents: 60000, paidCents: 60000, status: 'paid', openPrepaymentCents: 0, openRentCents: 0 }] })
  expect(rentStatementLetter({ ...base, view: { ...VIEW, statement: statement({ row: paid }) }, claims: [] }).transferNotes).toEqual(['Von den Mieten ab Juli 2026 stehen hier nur die, die eingegangen sind.'])
  expect(letter.transferNotes.join(' ')).not.toMatch(/Erwerber|Verkäufer|zahlen Sie/)
  expect(rentStatementLetter({ ...base, view: VIEW, claims: [] }).transferNotes).toEqual([])
})
