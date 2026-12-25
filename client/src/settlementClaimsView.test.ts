import { expect, test } from 'vitest'
import { claimPaymentForm, claimsForYear, claimView, cockpitClaimText, unassignedText } from './settlementClaimsView'
import { periodKey } from '../../shared/period.ts'
import type { SettlementClaim } from './types'

// fmtEuro setzt ein geschütztes Leerzeichen vor das Eurozeichen.
const plain = <T,>(v: T): T => JSON.parse(JSON.stringify(v).replace(/\u00a0|\u202f/g, ' ')) as T
const P = periodKey('2025-01')
const claim = (over: Partial<SettlementClaim> = {}): SettlementClaim => ({
  key: 'objekt:h|2025-01|t1', designation: 'objekt:h|2025-01', tenancyId: 't1', tenantName: 'Jonas Hartmann', unitName: 'EG rechts', tenancyEnd: null,
  label: 'Abrechnung 2025', source: { kind: 'property', propertyId: 'h', period: P }, periodTo: '2025-12-31',
  sentAt: '2026-02-20', closedOn: '2026-02-18', dueCents: 30000, openCents: 30000, payments: [], ...over,
})

test('#763: das Mietkonto zeigt den Posten im Abrechnungsjahr, im Jahr des Versands, im Jahr einer Zahlung und offen in späteren Jahren', () => {
  const c = claim()
  expect(claimsForYear([c], 2026, 2026)).toHaveLength(1)
  expect(claimsForYear([c], 2025, 2026)).toHaveLength(1)
  expect(claimsForYear([c], 2024, 2026)).toHaveLength(0)
  expect(claimsForYear([c], 2027, 2027)).toHaveLength(1)
  expect(claimsForYear([c], 2027, 2026)).toHaveLength(0)
  const paid = claim({ openCents: 0, payments: [{ paymentId: 'p', date: '2027-01-05', cents: 30000 }] })
  expect(claimsForYear([paid], 2027, 2027)).toHaveLength(1)
  expect(claimsForYear([paid], 2028, 2028)).toHaveLength(0)
  expect(claimsForYear([claim({ sentAt: null, closedOn: '2026-01-10' })], 2026, 2026)).toHaveLength(1)
})

test('#763: Nachzahlung mit Teilzahlung, beglichen, Guthaben und Auszug', () => {
  expect(plain(claimView(claim({ openCents: 20000, payments: [{ paymentId: 'p', date: '2026-03-10', cents: 10000 }] })))).toEqual({
    kind: 'backPayment', result: 'Nachzahlung 300,00 €', paid: 'gezahlt 100,00 € (10.03.2026)',
    badge: { text: '200,00 € offen', tone: 'red' }, meta: 'Abrechnung 2025, versandt am 20.02.2026',
  })
  expect(plain(claimView(claim({ openCents: 0, payments: [{ paymentId: 'p', date: '2026-03-10', cents: 30000 }] })).badge)).toEqual({ text: 'beglichen', tone: 'green' })
  const credit = plain(claimView(claim({ dueCents: -12000, openCents: -12000, tenancyEnd: '2025-06-30' })))
  expect([credit.result, credit.badge.text, credit.meta]).toEqual(['Guthaben 120,00 €', '120,00 € zu erstatten', 'Abrechnung 2025, versandt am 20.02.2026, ausgezogen am 30.06.2025'])
  expect(claimView(claim({ dueCents: -12000, openCents: 0, payments: [{ paymentId: 'p', date: '2026-03-01', cents: -12000 }] })).badge.text).toBe('erstattet')
})

test('#763: Zahlung anlegen ist mit dem offenen Rest vorbelegt, ein Guthaben mit Minus', () => {
  expect(claimPaymentForm(claim({ openCents: 20000 }), '2026-04-01')).toEqual({ tenancyId: 't1', date: '2026-04-01', amount: '200,00', note: 'Abrechnung 2025', kind: 'settlement', designatedMonth: '', designatedSettlement: 'objekt:h|2025-01' })
  expect(claimPaymentForm(claim({ dueCents: -12000, openCents: -12000 }), '2026-04-01')?.amount).toBe('-120,00')
  expect(claimPaymentForm(claim({ openCents: 0 }), '2026-04-01')).toBeNull()
  // Durchgang im Browser: Am letzten Tag des Zeitraums gebucht zählte die Zahlung nicht; der Vorschlag ist frühestens der Tag danach.
  expect(claimPaymentForm(claim({ openCents: 20000 }), '2025-12-31')?.date).toBe('2026-01-01')
})

test('#763: Cockpit nennt den Stand nur für die Abrechnung des Objekts in diesem Zeitraum', () => {
  const claims = { claims: [claim({ openCents: 20000 }), claim({ key: 'h2', tenancyId: 't2', source: { kind: 'heating', plantId: 'p', propertyId: 'h', period: P } })], unassigned: [], staleDesignations: [] }
  expect(plain(cockpitClaimText(claims, P, 't1'))).toBe('200,00 € offen')
  expect(cockpitClaimText(claims, P, 't2')).toBeNull()
  expect(cockpitClaimText(claims, periodKey('2024-01'), 't1')).toBeNull()
  expect(cockpitClaimText(null, P, 't1')).toBeNull()
})

test('#763: ein nicht zugeordneter Betrag sagt, woran es liegen kann', () => {
  expect(plain(unassignedText({ paymentId: 'p', tenancyId: 't1', tenantName: 'Anna Becker', unitName: 'EG links', date: '2026-03-12', cents: 10000 })))
    .toMatch(/^Anna Becker: Gezahlte 100,00 € vom 12\.03\.2026 gehören zu keiner abgeschlossenen Abrechnung\. .*wieder geöffnet/)
})

// Nach dem erneuten Abschluss zählt der Betrag nicht in jedem Fall wieder: ohne Zuordnung nur in Richtung des neuen
// Ergebnisses (ein ausgezahltes Guthaben nicht gegen eine neue Nachzahlung). Der Satz verspricht das nicht mehr, er nennt
// den Weg über „Für Abrechnung“.
test('Wiedereröffnet: der Hinweis verspricht nicht, dass der Betrag nach dem Abschluss von selbst wieder zählt', () => {
  const text = plain(unassignedText({ paymentId: 'p', tenancyId: 't1', tenantName: 'Anna Becker', unitName: 'EG links', date: '2026-04-01', cents: -11900 }))
  expect(text).not.toMatch(/zählt der Betrag wieder\)/)
  expect(text).toContain('„Für Abrechnung“')
  expect(text).not.toMatch(/\u2014/)
})

// Durchsicht des Zweigs, B5/B6: kein negativer Betrag im Satz; eine Auszahlung heißt so.
test('B5/B6: eine nicht zugeordnete Auszahlung steht ohne Minus und als ausgezahlt da', () => {
  const text = plain(unassignedText({ paymentId: 'p', tenancyId: 't1', tenantName: 'Anna Becker', unitName: 'EG links', date: '2026-04-01', cents: -11900 }))
  expect(text).toMatch(/^Anna Becker: An den Mieter ausgezahlte 119,00 € vom 01\.04\.2026 gehören zu keiner abgeschlossenen Abrechnung\./)
  expect(text).not.toMatch(/-\d/)
  expect(text).toContain('dann zählt er dort ganz')
})

// Durchsicht des Zweigs, B1: Eine zugeordnete Zahlung zählt ganz, der Rest kann das Vorzeichen des Ergebnisses wechseln.
test('B1: Rest gegen die Richtung des Ergebnisses: zurückzufordern bzw. zu erstatten, Formular in Richtung des Rests', () => {
  const payout = [{ paymentId: 'a', date: '2026-03-01', cents: -11900 }]
  const credit = claim({ dueCents: -5000, openCents: 6900, payments: payout })
  expect(plain(claimView(credit))).toMatchObject({ kind: 'credit', result: 'Guthaben 50,00 €', paid: 'erstattet oder verrechnet 119,00 € (01.03.2026)', badge: { text: '69,00 € zurückzufordern', tone: 'red' } })
  expect(claimPaymentForm(credit, '2026-05-01')).toMatchObject({ amount: '69,00', designatedSettlement: 'objekt:h|2025-01' })
  const zero = claim({ dueCents: 0, openCents: 11900, payments: payout })
  expect(plain(claimView(zero))).toMatchObject({ result: 'Ergebnis ausgeglichen', badge: { text: '119,00 € zurückzufordern', tone: 'red' } })
  // Ohne Ergebnis nimmt der Server keine Bestimmung an (wie bei nachgezahlten Vorauszahlungen).
  expect(claimPaymentForm(zero, '2026-05-01')).toMatchObject({ amount: '119,00', designatedSettlement: '' })
  const back = claim({ dueCents: 10000, openCents: -20000, payments: [{ paymentId: 'n', date: '2026-03-01', cents: 30000 }] })
  expect(plain(claimView(back))).toMatchObject({ kind: 'backPayment', paid: 'gezahlt 300,00 € (01.03.2026)', badge: { text: '200,00 € zu erstatten', tone: 'neutral' } })
  expect(claimPaymentForm(back, '2026-05-01')).toMatchObject({ amount: '-200,00', designatedSettlement: 'objekt:h|2025-01' })
})

// Zweite Durchsicht 1: Ergebnis 0 und eine zugeordnete Auszahlung: Der Server nimmt die Bestimmung an, das Formular setzt sie.
test('Zweite Durchsicht 1: „Zahlung anlegen“ bestimmt einen Posten mit Ergebnis 0, auf den eine Zahlung zeigt', () => {
  const zero = claim({ dueCents: 0, openCents: 11900, designatedPayment: true, payments: [{ paymentId: 'a', date: '2026-03-01', cents: -11900 }] })
  expect(claimPaymentForm(zero, '2026-05-01')).toMatchObject({ amount: '119,00', designatedSettlement: 'objekt:h|2025-01' })
})

test('B1: Ausgleich zweier Posten nennt einen zurückzufordernden Betrag nicht Nachzahlung', async () => {
  const { offsetHints } = await import('./settlementClaimsView')
  const over = claim({ dueCents: -5000, openCents: 6900, payments: [{ paymentId: 'a', date: '2026-03-01', cents: -11900 }] })
  const credit = claim({ key: 'objekt:h|2024-01|t1', designation: 'objekt:h|2024-01', label: 'Abrechnung 2024', dueCents: -12000, openCents: -12000 })
  expect(offsetHints([over, credit]).map(plain)[0]).toMatch(/^Bei Jonas Hartmann sind ein zurückzufordernder Betrag von 69,00 € \(Abrechnung 2025\) und ein Guthaben von 120,00 € \(Abrechnung 2024\) offen\./)
})

test('#763 K5: Guthaben und Nachzahlung desselben Mieters offen: ein Satz, wie die Differenz zu buchen ist', async () => {
  const { offsetHints } = await import('./settlementClaimsView')
  const back = claim({ key: 'anlage:p|2024-10|t1', label: 'Abrechnung Heizkosten 2024/2025', openCents: 30000 })
  const credit = claim({ dueCents: -12000, openCents: -12000 })
  expect(offsetHints([back, credit]).map(plain)).toEqual(['Bei Jonas Hartmann sind eine Nachzahlung von 300,00 € (Abrechnung Heizkosten 2024/2025) und ein Guthaben von 120,00 € (Abrechnung 2025) offen. Zahlt Jonas Hartmann nur die Differenz von 180,00 €, erfassen Sie zwei Zahlungen der Art „Abrechnung“: 300,00 € für die Abrechnung Heizkosten 2024/2025 und -120,00 € für die Abrechnung 2025.'])
  expect(offsetHints([back])).toEqual([])
})

test('#1021: Nachzahlung 100 € neben gleich hohem Guthaben der Nachberechnung: nichts zu zahlen; Hinweis vor der Erinnerung', async () => {
  const { offsetHints } = await import('./settlementClaimsView')
  const { reminderCreditNote } = await import('./settlementReminder')
  const back = claim({ dueCents: 40000, openCents: 10000 })
  const credit = claim({ key: 'objekt:h|supplement-1|2025-01|t1', label: 'Nachberechnung zur Abrechnung 2025', dueCents: -10000, openCents: -10000 })
  expect(offsetHints([back, credit]).map(plain)[0]).toMatch(/offen\. Beides hebt sich auf; soll es verrechnet werden, erfassen Sie zwei Zahlungen der Art „Abrechnung“: 100,00 € für die Abrechnung 2025 und -100,00 €/)
  expect(plain(reminderCreditNote([back, credit], back) ?? '')).toBe('Jonas Hartmann hat zugleich ein Guthaben von 100,00 € (Nachberechnung zur Abrechnung 2025) bei Ihnen offen. Die Erinnerung nennt es nicht und bittet um 100,00 €. Klären Sie zuerst, ob beides verrechnet wird: Dann ist nichts mehr zu zahlen.')
  const part = { ...credit, openCents: -4000 }
  expect(plain(reminderCreditNote([back, part], back) ?? '')).toContain('Dann sind noch 60,00 € zu zahlen.')
  expect(reminderCreditNote([back, { ...credit, tenancyId: 'x' }], back)).toBeNull()
  // Zwei Nachzahlungen (100 und 150 €), ein Guthaben über 100 €: Es zählt nur einmal, an beiden Erinnerungen dieselbe Summe
  const second = claim({ key: 'objekt:h|2026-01|t1', label: 'Abrechnung 2026', dueCents: 15000, openCents: 15000 })
  for (const c of [back, second]) expect(plain(reminderCreditNote([back, second, credit], c) ?? '')).toContain('Dann sind aus Abrechnung 2025 und Abrechnung 2026 zusammen noch 150,00 € zu zahlen statt 250,00 €.')
  expect(reminderCreditNote([back], back)).toBeNull()
  // 300 € in Raten, fällig sind 50 €: Der Satz sagt, dass der ganze offene Betrag gemeint ist
  const plan = claim({ dueCents: 30000, openCents: 30000, installmentPlanId: 'r', installmentOverdueCents: 5000 })
  expect(plain(reminderCreditNote([plan, credit], plan) ?? '')).toContain('bittet um 50,00 €. Klären Sie zuerst, ob beides verrechnet wird: Dann sind noch 200,00 € zu zahlen, die noch nicht fälligen Raten eingerechnet.')
  expect(plain(reminderCreditNote([plan, second, credit], second) ?? '')).toContain('zusammen noch 350,00 € zu zahlen statt 450,00 €, die noch nicht fälligen Raten eingerechnet.')
})

test('#790: nicht angerechnete gezahlte Vorauszahlungen erhöhen das Guthaben, ohne als Erstattung zu gelten', () => {
  const v = plain(claimView(claim({ dueCents: -10000, laterPrepaymentCents: 10000, openCents: -20000 })))
  expect(v).toEqual({
    kind: 'credit', result: 'Guthaben 100,00 €', paid: null,
    later: 'Gezahlte Vorauszahlungen, die die Abrechnung nicht anrechnet: 100,00 €; sie stehen dem Mieter zu',
    badge: { text: '200,00 € zu erstatten', tone: 'neutral' }, meta: 'Abrechnung 2025, versandt am 20.02.2026',
  })
  // Eine Nachzahlung von 50 € und 100 € nachgezahlte Vorauszahlungen: 50 € zu erstatten.
  const turned = plain(claimView(claim({ dueCents: 5000, laterPrepaymentCents: 10000, openCents: -5000 })))
  expect([turned.kind, turned.result, turned.paid, turned.badge.text]).toEqual(['credit', 'Nachzahlung 50,00 €', null, '50,00 € zu erstatten'])
  expect(claimView(claim({ dueCents: -12000, openCents: -12000 })).later).toBeUndefined()
})

test('#790 dritte Durchsicht: Nachzahlung voll gezahlt, Vorauszahlung nachgezahlt: der Vermieter zahlt 100 € aus', () => {
  const a = claim({ dueCents: 30000, laterPrepaymentCents: 10000, openCents: -10000, payments: [{ paymentId: 'x', date: '2026-03-10', cents: 30000 }] })
  const v = plain(claimView(a))
  expect([v.result, v.paid, v.later, v.badge]).toEqual(['Nachzahlung 300,00 €', 'gezahlt 300,00 € (10.03.2026)',
    'Gezahlte Vorauszahlungen, die die Abrechnung nicht anrechnet: 100,00 €; sie stehen dem Mieter zu', { text: '100,00 € zu erstatten', tone: 'neutral' }])
  expect(claimPaymentForm(a, '2026-12-04')).toMatchObject({ amount: '-100,00', kind: 'settlement', designatedSettlement: 'objekt:h|2025-01' })
  // Teilweise gezahlt: 150 € von 200 €.
  const b = plain(claimView(claim({ dueCents: 30000, laterPrepaymentCents: 10000, openCents: 5000, payments: [{ paymentId: 'x', date: '2026-03-10', cents: 15000 }] })))
  expect([v.kind, b.paid, b.badge.text]).toEqual(['backPayment', 'gezahlt 150,00 € (10.03.2026)', '50,00 € offen'])
  // Gezahlt und ausgezahlt, je mit Richtung.
  const both = plain(claimView(claim({ dueCents: 30000, laterPrepaymentCents: 10000, openCents: 0, payments: [{ paymentId: 'x', date: '2026-03-10', cents: 30000 }, { paymentId: 'y', date: '2026-04-01', cents: -10000 }] })))
  expect([both.paid, both.badge]).toEqual(['gezahlt 300,00 € (10.03.2026), erstattet oder verrechnet 100,00 € (01.04.2026)', { text: 'beglichen', tone: 'green' }])
})

test('#790 dritte Durchsicht S3: Ergebnis 0 und nachgezahlte Vorauszahlungen: die Auszahlung lässt sich buchen, ohne Bestimmung', () => {
  const zero = claim({ dueCents: 0, laterPrepaymentCents: 10000, openCents: -10000 })
  expect(claimPaymentForm(zero, '2026-12-04')).toMatchObject({ amount: '-100,00', kind: 'settlement', designatedSettlement: '' })
})

test('#790 vierte Durchsicht S3: mit Rückstand im Mietkonto ist nichts auszuzahlen, nur der Rest darüber', () => {
  const full = claim({ dueCents: 20000, laterPrepaymentCents: 10000, openCents: -10000, rentArrearsOffsetCents: 10000, payments: [{ paymentId: 'x', date: '2026-02-25', cents: 20000 }] })
  const v = plain(claimView(full))
  expect([v.offset, v.badge]).toEqual(['Der Betrag gleicht sich mit dem Rückstand im Mietkonto aus; nichts auszuzahlen, solange der Rückstand besteht.', { text: 'gleicht Rückstand aus', tone: 'neutral' }])
  expect(claimPaymentForm(full, '2026-12-04')).toBeNull()
  const part = claim({ dueCents: 20000, laterPrepaymentCents: 10000, openCents: -10000, rentArrearsOffsetCents: 4000 })
  const p = plain(claimView(part))
  expect([p.offset, p.badge.text]).toEqual(['40,00 € davon gleichen sich mit dem Rückstand im Mietkonto aus; auszuzahlen bleiben 60,00 €, solange der Rückstand besteht.', '60,00 € zu erstatten'])
  expect(claimPaymentForm(part, '2026-12-04')).toMatchObject({ amount: '-60,00' })
  expect(claimView(claim({ dueCents: -12000, openCents: -12000 })).offset).toBeUndefined()
})

test('#790 vierte Durchsicht KANN: Ergebnis 0 mit nachgezahlten Vorauszahlungen heißt „Ergebnis ausgeglichen“', () => {
  expect(claimView(claim({ dueCents: 0, laterPrepaymentCents: 10000, openCents: -10000 })).result).toBe('Ergebnis ausgeglichen')
})

test('#790 fünfte Durchsicht S2: der Satz zur Differenz nennt nur, was auszuzahlen bleibt', async () => {
  const { offsetHints } = await import('./settlementClaimsView')
  const back = claim({ key: 'anlage:p|2024-10|t1', label: 'Abrechnung Heizkosten 2024/2025', openCents: 30000 })
  // Ganz mit dem Rückstand ausgeglichen: kein Guthaben mehr, also kein Satz zur Differenz.
  const evened = claim({ dueCents: 20000, laterPrepaymentCents: 10000, openCents: -10000, rentArrearsOffsetCents: 10000 })
  expect(offsetHints([back, evened])).toEqual([])
  // Teilweise ausgeglichen: Guthaben und Buchung über den Rest (60 €), wie „Zahlung anlegen“ ihn vorbelegt.
  const part = claim({ dueCents: 20000, laterPrepaymentCents: 10000, openCents: -10000, rentArrearsOffsetCents: 4000 })
  expect(offsetHints([back, part]).map(plain)).toEqual(['Bei Jonas Hartmann sind eine Nachzahlung von 300,00 € (Abrechnung Heizkosten 2024/2025) und ein Guthaben von 60,00 € (Abrechnung 2025) offen. Zahlt Jonas Hartmann nur die Differenz von 240,00 €, erfassen Sie zwei Zahlungen der Art „Abrechnung“: 300,00 € für die Abrechnung Heizkosten 2024/2025 und -60,00 € für die Abrechnung 2025.'])
})

test('#790 achte Durchsicht: Ausgleich mit dem Rückstand ist Anzeige, Hinweis im Mietkonto des laufenden Jahres', async () => {
  const { arrearsOffsetNote } = await import('./settlementClaimsView')
  const evened = claim({ dueCents: 20000, laterPrepaymentCents: 10000, openCents: -10000, rentArrearsOffsetCents: 10000 })
  expect(plain(arrearsOffsetNote([evened], 't1', 2026, 2026) ?? '')).toBe('100,00 € des Rückstands gleichen sich mit nachgezahlten Vorauszahlungen aus der Abrechnung 2025 aus. Mahnen Sie diesen Teil nicht an und zahlen Sie ihn nicht aus.')
  expect(arrearsOffsetNote([evened], 't2', 2026, 2026)).toBeNull()
  // Sechste Durchsicht K3: nur am Rückstand von heute, nicht in der Ansicht eines vergangenen Jahres.
  expect(arrearsOffsetNote([evened], 't1', 2025, 2026)).toBeNull()
  expect(arrearsOffsetNote([claim({ dueCents: -12000, openCents: -12000 })], 't1', 2026, 2026)).toBeNull()
})

// #316, S1-6b (Plan E16): Offene Posten zeigen „davon Umsatzsteuer“ je Zahlung mit deren Datum; ohne Steuer wie bisher.
test('USt: Posten C5 nennt die Steuer im Ergebnis und je Zahlung mit Datum', () => {
  const c = claim({ dueCents: 107100, dueVatCents: 17100, openCents: 57100, openVatCents: 9117, payments: [{ paymentId: 'p', date: '2026-03-05', cents: 50000, vatCents: 7983 }] })
  const v = plain(claimView(c))
  expect(v.result).toBe('Nachzahlung 1.071,00 €, darin 171,00 € Umsatzsteuer')
  expect(v.paid).toBe('gezahlt 500,00 € (05.03.2026, davon 79,83 € Umsatzsteuer)')
  expect(v.badge.text).toBe('571,00 € offen')
})

test('USt: ohne Steuer im Posten Ergebnis und Zahlungen wortgleich wie bisher', () => {
  const v = plain(claimView(claim({ openCents: 20000, payments: [{ paymentId: 'p', date: '2026-03-05', cents: 10000 }] })))
  expect(v.result).toBe('Nachzahlung 300,00 €')
  expect(v.paid).toBe('gezahlt 100,00 € (05.03.2026)')
})

// Durchsicht von S1-6b, S4: Steuer und Ergebnis in verschiedener Richtung (oder Steuer über dem Ergebnis) stehen getrennt.
test('Durchsicht S4: G1 Guthaben 7,50 mit 9,50 Steuer: kein „darin“, beide Teile mit eigenem Wort', () => {
  const v = plain(claimView(claim({ dueCents: -750, dueVatCents: -950, openCents: -750, payments: [] })))
  expect(v.result).toBe('Guthaben 7,50 € (Nachzahlung netto 2,00 €, Erstattung Umsatzsteuer 9,50 €)')
  const back = plain(claimView(claim({ dueCents: 500, dueVatCents: -300, openCents: 500, payments: [] })))
  expect(back.result).toBe('Nachzahlung 5,00 € (Nachzahlung netto 8,00 €, Erstattung Umsatzsteuer 3,00 €)')
  expect(plain(claimView(claim({ dueCents: -11900, dueVatCents: -1900, openCents: -11900, payments: [] }))).result).toBe('Guthaben 119,00 €, darin 19,00 € Umsatzsteuer')
})

// Nachprüfung S1-6b, S4-Rest: auch je Zahlung „davon … Umsatzsteuer“ nur in Richtung des Betrags und nicht größer.
test('Nachprüfung S4: Zahlungszeile G1 und Nachzahlung 5,00 aus netto 10,00 und Steuer −5,00 nennen beide Teile getrennt', () => {
  const g1 = plain(claimView(claim({ dueCents: -750, dueVatCents: -950, openCents: 0, payments: [{ paymentId: 'p', date: '2026-03-05', cents: -750, vatCents: -950 }] })))
  expect(g1.paid).toBe('erstattet oder verrechnet 7,50 € (05.03.2026, Nachzahlung netto 2,00 €, Erstattung Umsatzsteuer 9,50 €)')
  const back = plain(claimView(claim({ dueCents: 500, dueVatCents: -500, openCents: 0, payments: [{ paymentId: 'p', date: '2026-03-05', cents: 500, vatCents: -500 }] })))
  expect(back.result).toBe('Nachzahlung 5,00 € (Nachzahlung netto 10,00 €, Erstattung Umsatzsteuer 5,00 €)')
  expect(back.paid).toBe('gezahlt 5,00 € (05.03.2026, Nachzahlung netto 10,00 €, Erstattung Umsatzsteuer 5,00 €)')
  const c5 = plain(claimView(claim({ dueCents: 107100, dueVatCents: 17100, openCents: 57100, payments: [{ paymentId: 'p', date: '2026-03-05', cents: 50000, vatCents: 7983 }] })))
  expect(c5.paid).toBe('gezahlt 500,00 € (05.03.2026, davon 79,83 € Umsatzsteuer)')
})

test('#988: ein Posten in Raten sagt es, mit dem überfälligen Betrag', () => {
  expect(plain(claimView(claim({ dueCents: 30000, openCents: 30000, installmentPlanId: 'p', installmentOverdueCents: 10000 })).installment ?? '')).toBe('In Raten vereinbart, überfällig: 100,00 €.')
  expect(plain(claimView(claim({ dueCents: 30000, openCents: 30000, installmentPlanId: 'p', installmentOverdueCents: 0 })).installment ?? '')).toBe('In Raten vereinbart, nichts überfällig. Ein Schreiben dazu gibt es erst, wenn eine Rate nicht gezahlt ist.')
  expect(claimView(claim({ dueCents: 30000, openCents: 30000 })).installment).toBeUndefined()
})

test('#988: bei einer Nachzahlung in Raten setzt die Zahlung die fällige Rate ein, nicht den ganzen Rest', () => {
  const c = claim({ openCents: 30000, installmentPlanId: 'r1', installmentOverdueCents: 0, installmentSuggestedCents: 10000 })
  expect(claimPaymentForm(c, '2026-04-01')?.amount).toBe('100,00')
  expect(claimPaymentForm(claim({ openCents: 5000, installmentPlanId: 'r1', installmentSuggestedCents: 10000 }), '2026-04-01')?.amount).toBe('50,00')
  expect(claimPaymentForm(claim({ openCents: 30000, installmentPlanId: 'r1', installmentSuggestedCents: 0 }), '2026-04-01')?.amount).toBe('300,00')
})
