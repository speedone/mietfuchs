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

test('#763: Zahlung erfassen ist mit dem offenen Rest vorbelegt, ein Guthaben mit Minus', () => {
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
    .toMatch(/^Anna Becker: 100,00 € vom 12\.03\.2026 gehören zu keiner abgeschlossenen Abrechnung\. .*wieder geöffnet/)
})

test('#763 K5: Guthaben und Nachzahlung desselben Mieters offen: ein Satz, wie die Differenz zu buchen ist', async () => {
  const { offsetHints } = await import('./settlementClaimsView')
  const back = claim({ key: 'anlage:p|2024-10|t1', label: 'Abrechnung Heizkosten 2024/2025', openCents: 30000 })
  const credit = claim({ dueCents: -12000, openCents: -12000 })
  expect(offsetHints([back, credit]).map(plain)).toEqual(['Bei Jonas Hartmann sind eine Nachzahlung von 300,00 € (Abrechnung Heizkosten 2024/2025) und ein Guthaben von 120,00 € (Abrechnung 2025) offen. Zahlt Jonas Hartmann nur die Differenz von 180,00 €, erfassen Sie zwei Zahlungen der Art „Abrechnung“: 300,00 € für die Abrechnung Heizkosten 2024/2025 und -120,00 € für die Abrechnung 2025.'])
  expect(offsetHints([back])).toEqual([])
})
