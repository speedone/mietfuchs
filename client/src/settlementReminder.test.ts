import { expect, test } from 'vitest'
import { defaultPayBy, payByProblem, remindable, reminderView } from './settlementReminder'
import { periodKey } from '../../shared/period.ts'
import type { SettlementClaim } from './types'

const plain = (s: string) => s.replace(/ | /g, ' ')
const claim = (over: Partial<SettlementClaim> = {}): SettlementClaim => ({
  key: 'k', designation: 'objekt:h|2025-01', tenancyId: 't1', tenantName: 'Jonas Hartmann', unitName: 'EG rechts', tenancyEnd: '2025-06-30',
  label: 'Abrechnung 2025', source: { kind: 'property', propertyId: 'h', period: periodKey('2025-01') }, periodTo: '2025-12-31',
  sentAt: '2026-02-20', closedOn: '2026-02-18', dueCents: 30000, openCents: 20000,
  payments: [{ paymentId: 'p', date: '2026-03-10', cents: 10000 }], ...over,
})
const view = (over: Partial<SettlementClaim> = {}, landlordName = 'Klaus Wegener') => reminderView({
  claim: claim(over),
  tenancy: { tenantName: 'Jonas Hartmann', correspondenceAddress: 'Neue Straße 1\n12345 Musterstadt' },
  property: { name: 'Lindenweg 12', address: 'Lindenweg 12, 12345 Musterstadt' },
  landlord: { landlordName, landlordAddress: '', landlordContact: '', iban: 'DE02120300000000202051' },
  today: '2026-05-15',
  payBy: '2026-05-29',
})

test('#763: Wortlaut der Zahlungserinnerung, nur Tatsachen und eine Bitte', () => {
  const v = view()
  expect(plain(v.subject)).toBe('Zahlungserinnerung: Nachzahlung aus der Abrechnung 2025\nEG rechts, Lindenweg 12, 12345 Musterstadt')
  expect(v.salutation).toBe('Guten Tag Jonas Hartmann,')
  expect(v.paragraphs.map(plain)).toEqual([
    'aus der Abrechnung 2025 für EG rechts, Lindenweg 12, 12345 Musterstadt, versandt am 20.02.2026, ergab sich für Sie eine Nachzahlung von 300,00 €. Bis zum 15.05.2026 sind dazu 100,00 € verbucht. Offen sind damit noch 200,00 €.',
    'Bitte überweisen Sie den offenen Betrag bis zum 29.05.2026 auf das Konto mit der IBAN DE02 1203 0000 0000 2020 51 (Klaus Wegener). Geben Sie als Verwendungszweck bitte „Abrechnung 2025, EG rechts“ an.',
    'Haben Sie den Betrag in den letzten Tagen schon überwiesen, ist dieses Schreiben damit erledigt. Bei Fragen zur Abrechnung melden Sie sich bitte.',
  ])
  expect(v.rows).toEqual([{ label: 'Nachzahlung aus der Abrechnung 2025', cents: 30000 }, { label: 'Zahlung vom 10.03.2026', cents: -10000 }])
  expect(v.head.recipient).toEqual(['Jonas Hartmann', 'Neue Straße 1', '12345 Musterstadt'])
  // Keine Rechtsfolge im Brief (Entscheidung #763): kein Verzug, keine Zinsen, keine Kosten, keine Kündigung, keine Norm.
  const all = [v.subject, ...v.paragraphs].join(' ')
  for (const word of [/verzug/i, /zins/i, /mahn/i, /gebühr/i, /kosten/i, /kündig/i, /§/, /gericht/i, /fällig/i]) expect(all).not.toMatch(word)
})

test('#763: ohne Zahlung, ohne Versanddatum, ohne IBAN', () => {
  const v = reminderView({
    claim: claim({ payments: [], openCents: 30000, sentAt: null }),
    tenancy: { tenantName: 'Jonas Hartmann', letterSalutation: 'Sehr geehrter Herr Hartmann' },
    property: null,
    landlord: { landlordName: '', landlordAddress: '', landlordContact: '', iban: '' },
    today: '2026-05-15', payBy: '2026-05-29',
  })
  expect(v.paragraphs.map(plain)[0]).toBe('aus der Abrechnung 2025 für EG rechts ergab sich für Sie eine Nachzahlung von 300,00 €. Bis zum 15.05.2026 ist dazu keine Zahlung verbucht. Offen sind damit noch 300,00 €.')
  expect(v.paragraphs[1]).toBe('Bitte zahlen Sie den offenen Betrag bis zum 29.05.2026. Geben Sie dabei bitte „Abrechnung 2025, EG rechts“ an.')
  expect(v.salutation).toBe('Sehr geehrter Herr Hartmann,')
})

test('#763: nur eine offene Nachzahlung bekommt eine Erinnerung; Tag nach heute', () => {
  expect(remindable(claim())).toBe(true)
  expect(remindable(claim({ openCents: 0 }))).toBe(false)
  expect(remindable(claim({ dueCents: -12000, openCents: -12000 }))).toBe(false)
  expect(defaultPayBy('2026-12-25')).toBe('2027-01-08')
  expect(payByProblem('2026-05-15', '2026-05-15')).toBe('Der Tag muss nach heute liegen.')
  expect(payByProblem('', '2026-05-15')).toMatch(/Geben Sie den Tag an/)
  expect(payByProblem('2026-05-16', '2026-05-15')).toBeNull()
})

test('#763: nach dem Auszug ohne Anschrift für den Schriftverkehr warnt das Fenster', async () => {
  const { formerAddressText } = await import('./settlementReminder')
  expect(formerAddressText({ tenantName: 'Jonas Hartmann', end: '2025-06-30' }, 'EG rechts', '2026-05-15')).toBe('Jonas Hartmann ist ausgezogen; gedruckt würde die Anschrift der Wohnung EG rechts. Tragen Sie beim Mietverhältnis eine Anschrift für den Schriftverkehr ein.')
  expect(formerAddressText({ tenantName: 'Jonas Hartmann', end: '2025-06-30', correspondenceAddress: 'Neue Straße 1\n12345 Musterstadt' }, 'EG rechts', '2026-05-15')).toBeNull()
  expect(formerAddressText({ tenantName: 'Anna Becker', end: null }, 'EG links', '2026-05-15')).toBeNull()
})

test('#790 dritte Durchsicht S1: nachgezahlte Vorauszahlungen stehen als eigene Zeile, verbucht sind nur die Zahlungen', () => {
  const v = view({ dueCents: 30000, laterPrepaymentCents: 10000, openCents: 5000, payments: [{ paymentId: 'p', date: '2026-03-10', cents: 15000 }] })
  expect(plain(v.paragraphs[0] ?? '')).toBe('aus der Abrechnung 2025 für EG rechts, Lindenweg 12, 12345 Musterstadt, versandt am 20.02.2026, ergab sich für Sie eine Nachzahlung von 300,00 €. ' +
    'Davon sind 100,00 € durch Vorauszahlungen gedeckt, die Sie gezahlt haben und die die Abrechnung nicht anrechnet. Bis zum 15.05.2026 sind dazu 150,00 € verbucht. Offen sind damit noch 50,00 €.')
  expect(v.rows).toEqual([
    { label: 'Nachzahlung aus der Abrechnung 2025', cents: 30000 },
    { label: 'Gezahlte Vorauszahlungen, nicht angerechnet', cents: -10000 },
    { label: 'Zahlung vom 10.03.2026', cents: -15000 },
  ])
  expect(v.openCents).toBe(5000)
})

// Wiedereröffnet mit umgekehrtem Ergebnis: Das ausgezahlte Guthaben (119 €) gehört zur Abrechnung, die neue Nachzahlung
// ist 104 €, offen sind 223 € (Zahl des Servers). Der Brief nennt die Auszahlung als solche, nicht als „-119,00 € verbucht“.
test('Wiedereröffnet: eine Auszahlung an den Mieter steht als Auszahlung im Brief, offen ist die Zahl des Servers', () => {
  const v = view({ dueCents: 10400, openCents: 22300, payments: [{ paymentId: 'a', date: '2026-04-01', cents: -11900 }] })
  expect(plain(v.paragraphs[0] ?? '')).toBe('aus der Abrechnung 2025 für EG rechts, Lindenweg 12, 12345 Musterstadt, versandt am 20.02.2026, ergab sich für Sie eine Nachzahlung von 104,00 €. ' +
    'Bis zum 15.05.2026 sind an Sie 119,00 € ausgezahlt worden, die zu dieser Abrechnung gehören. Offen sind damit noch 223,00 €.')
  expect(v.rows).toEqual([{ label: 'Nachzahlung aus der Abrechnung 2025', cents: 10400 }, { label: 'Auszahlung an Sie vom 01.04.2026', cents: 11900 }])
  expect(v.openCents).toBe(22300)
  // Beides zusammen: gezahlt und ausgezahlt je für sich.
  const both = view({ dueCents: 10400, openCents: 17300, payments: [{ paymentId: 'a', date: '2026-04-01', cents: -11900 }, { paymentId: 'b', date: '2026-05-02', cents: 5000 }] })
  expect(plain(both.paragraphs[0] ?? '')).toContain('Bis zum 15.05.2026 sind dazu 50,00 € verbucht und an Sie 119,00 € ausgezahlt worden, die zu dieser Abrechnung gehören. Offen sind damit noch 173,00 €.')
})

// Durchsicht des Zweigs, B1: Guthaben 119 € ausgezahlt (zugeordnet), nach dem Wiederöffnen Guthaben 50 €. Zurückzuzahlen
// sind 69 €; der Brief nennt kein „Nachzahlung“, sondern das Guthaben, die Auszahlung und den Unterschied.
test('B1: zu viel ausgezahltes Guthaben: eigener Satz statt Nachzahlung, Ergebnis 0 ebenso', () => {
  const v = view({ dueCents: -5000, openCents: 6900, payments: [{ paymentId: 'a', date: '2026-04-01', cents: -11900 }] })
  expect(remindable({ openCents: 6900 })).toBe(true)
  expect(plain(v.subject)).toMatch(/^Zahlungserinnerung: Rückzahlung aus der Abrechnung 2025\n/)
  expect(plain(v.paragraphs[0] ?? '')).toBe('aus der Abrechnung 2025 für EG rechts, Lindenweg 12, 12345 Musterstadt, versandt am 20.02.2026, ergab sich für Sie ein Guthaben von 50,00 €. ' +
    'Bis zum 15.05.2026 sind an Sie 119,00 € ausgezahlt worden, die zu dieser Abrechnung gehören. Zurückzuzahlen sind damit 69,00 €.')
  expect(v.paragraphs.join(' ')).not.toMatch(/Nachzahlung/)
  // Zweite Durchsicht, 7: neutral, ohne zu behaupten, die Abrechnung sei berichtigt worden (das weiß der Posten nicht)
  expect(plain(v.paragraphs[0] ?? '')).not.toMatch(/berichtigt|wieder geöffnet/)
  expect(v.tableLabel).toBe('Guthaben, Auszahlungen und Zahlungen')
  expect(view().tableLabel).toBe('Nachzahlung und Zahlungen')
  expect(v.rows).toEqual([{ label: 'Guthaben aus der Abrechnung 2025', cents: -5000 }, { label: 'Auszahlung an Sie vom 01.04.2026', cents: 11900 }])
  const zero = view({ dueCents: 0, openCents: 11900, payments: [{ paymentId: 'a', date: '2026-04-01', cents: -11900 }] })
  expect(plain(zero.paragraphs[0] ?? '')).toContain('ergab sich für Sie weder eine Nachzahlung noch ein Guthaben. Bis zum 15.05.2026 sind an Sie 119,00 € ausgezahlt worden, die zu dieser Abrechnung gehören. Zurückzuzahlen sind damit 119,00 €.')
  expect(zero.rows[0]).toEqual({ label: 'Ergebnis der Abrechnung 2025', cents: 0 })
  // Seitenfenster und Aufstellung: kein „Nachzahlung -50,00 €“
  expect([plain(v.summary), v.openLabel]).toEqual(['Abrechnung 2025: Guthaben 50,00 €, zurückzuzahlen 69,00 €.', 'Zurückzuzahlen'])
  expect([plain(view().summary), view().openLabel]).toEqual(['Abrechnung 2025: Nachzahlung 300,00 €, offen 200,00 €.', 'Offen'])
})

// #316, S1-6b: Mit Umsatzsteuer nennt die Erinnerung die Steuer der Nachzahlung und, sobald ausgestellt, die Rechnung;
// Zinsen oder Steuer auf Zinsen nennt sie nie.
test('USt: Erinnerung nennt Rechnung Nr. …, die Steuer der Nachzahlung, keine Steuer auf Zinsen', () => {
  const v = view({ dueCents: 107100, dueVatCents: 17100, openCents: 57100, openVatCents: 9117, invoiceNumber: 'LW-2025-B-0001',
    payments: [{ paymentId: 'p', date: '2026-03-05', cents: 50000, vatCents: 7983 }] })
  const first = plain(v.paragraphs[0] ?? '')
  expect(first).toContain('aus der Abrechnung 2025 (Rechnung Nr. LW-2025-B-0001)')
  expect(first).toContain('eine Nachzahlung von 1.071,00 € (darin 171,00 € Umsatzsteuer)')
  expect(plain(v.paragraphs[1] ?? '')).toContain('„Rechnung Nr. LW-2025-B-0001, EG rechts“')
  const all = [v.subject, ...v.paragraphs].join(' ')
  expect(all).not.toMatch(/zins/i)
})

test('USt: ohne Rechnungsnummer und ohne Steuer bleibt die Erinnerung wortgleich', () => {
  expect(view().paragraphs).toEqual(view({ dueVatCents: undefined }).paragraphs)
  expect(plain(view().paragraphs[0] ?? '')).not.toContain('Umsatzsteuer')
})

// Nachprüfung S1-6b, S4-Rest: „darin“ nur in Richtung der Nachzahlung und nicht größer als sie.
test('Nachprüfung S4: Erinnerung zur Nachzahlung 5,00 aus netto 10,00 und Steuer −5,00 nennt beide Teile getrennt', () => {
  const first = plain(view({ dueCents: 500, dueVatCents: -500, openCents: 500, payments: [] }).paragraphs[0] ?? '')
  expect(first).toContain('eine Nachzahlung von 5,00 € (Nachzahlung netto 10,00 €, Erstattung Umsatzsteuer 5,00 €)')
  expect(first).not.toContain('darin')
  const big = plain(view({ dueCents: 500, dueVatCents: 800, openCents: 500, payments: [] }).paragraphs[0] ?? '')
  expect(big).toContain('(Guthaben netto 3,00 €, Nachzahlung Umsatzsteuer 8,00 €)')
})

test('#964: Zahlungserinnerung an die Anschrift der Wohnung, wenn der Mieter keine eigene hat', () => {
  const v = reminderView({
    claim: claim(), tenancy: { tenantName: 'Jonas Hartmann' }, unit: { address: 'Lindenweg 12a' },
    property: { name: 'Lindenweg 12', address: 'Lindenweg 12, 12345 Musterstadt' },
    landlord: { landlordName: 'Klaus Wegener', landlordAddress: '', landlordContact: '', iban: '' }, today: '2026-05-15', payBy: '2026-05-29',
  })
  expect(v.head.recipient).toEqual(['Jonas Hartmann', 'Lindenweg 12a', '12345 Musterstadt'])
  expect(plain(v.subject)).toBe('Zahlungserinnerung: Nachzahlung aus der Abrechnung 2025\nEG rechts, Lindenweg 12a, 12345 Musterstadt')
})

test('#988: mit Ratenvereinbarung nur die überfälligen Raten; ohne überfällige keine Erinnerung', () => {
  expect(remindable(claim({ installmentPlanId: 'p', installmentOverdueCents: 0 }))).toBe(false)
  expect(remindable(claim({ installmentPlanId: 'p', installmentOverdueCents: 5000 }))).toBe(true)
  const v = view({ installmentPlanId: 'p', installmentOverdueCents: 5000 })
  expect(plain(v.paragraphs[0] ?? '')).toBe('aus der Abrechnung 2025 für EG rechts, Lindenweg 12, 12345 Musterstadt, versandt am 20.02.2026, ergab sich für Sie eine Nachzahlung von 300,00 €. Bis zum 15.05.2026 sind dazu 100,00 € verbucht. Offen sind damit noch 200,00 €. Dafür ist eine Ratenzahlung vereinbart; aus Raten, deren Termin vorbei ist, sind 50,00 € noch nicht gezahlt. Der übrige Betrag ist bis zu den vereinbarten Terminen gestundet.')
  expect(plain(v.paragraphs[1] ?? '')).toMatch(/^Bitte überweisen Sie 50,00 € bis zum 29\.05\.2026 auf das Konto/)
  expect(plain(v.summary)).toContain('aus Raten überfällig 50,00 €')
  expect([v.subject, ...v.paragraphs].join(' ')).not.toMatch(/fällig/i)
})
