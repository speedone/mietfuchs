// Ausdruck „Ratenzahlungsvereinbarung“ (#988): Gegenstand, Raten, Konto, Klausel nur wenn gewählt, keine Zinsen, kein „ich“.
import { expect, test } from 'vitest'
import { ACCELERATION_CLAUSE, installmentLetterView } from './installmentLetter'

const nb = (s: string) => s.replace(/\u00a0/g, ' ')
const base = {
  plan: { subject: 'arrears' as const, agreedOn: '2026-12-18', totalCents: 50000, acceleration: false, rates: [{ dueOn: '2027-01-01', cents: 25000 }, { dueOn: '2027-02-01', cents: 25000 }], months: [{ month: '2026-11', cents: 50000 }] },
  label: 'Mietrückstand 11/2026',
  tenancy: { tenantName: 'Erika Mustermann' },
  unitName: 'EG links',
  property: { name: 'Haus A', address: 'Hauptstr. 1, 12345 Musterstadt' },
  landlord: { landlordName: 'Max Vermieter', landlordAddress: 'Weg 2, 12345 Musterstadt', landlordContact: '', iban: 'DE02120300000000202051' },
  today: '2026-12-18',
}

test('nennt Gegenstand, Betrag, Monate, Stundung, Konto und beide Unterschriften', () => {
  const v = installmentLetterView(base)
  expect(v.subject.split('\n')[0]).toBe('Ratenzahlungsvereinbarung')
  expect(nb(v.intro[0] ?? '')).toBe('Am 18.12.2026 ist vereinbart worden, dass Sie den folgenden Betrag in 2 Raten zahlen: Mietrückstand 11/2026, zusammen 500,00 €. Er setzt sich zusammen aus der offenen Miete für November 2026 (500,00 €).')
  expect(v.intro[1]).toContain('gestundet')
  expect(v.rates).toHaveLength(2)
  expect(v.after[0]).toContain('DE02 1203 0000 0000 2020 51')
  expect(v.after[0]).toContain('„Rate Mietrückstand 11/2026, EG links“')
  expect(v.after).not.toContain(ACCELERATION_CLAUSE)
  expect(v.after.join(' ')).toContain('Für die Stundung werden keine Zinsen berechnet.')
  expect(v.after.join(' ')).not.toContain('Zinsen werden nicht berechnet')
  expect(v.signatures).toEqual({ landlord: 'Max Vermieter', tenant: 'Erika Mustermann' })
  const all = [v.subject, ...v.intro, ...v.after].join(' ')
  expect(all).not.toMatch(/\b(ich|wir|uns)\b/i)
  expect(all).not.toContain('—')
})

test('Verfallklausel nur, wenn gewählt; ohne IBAN ohne Konto', () => {
  const v = installmentLetterView({ ...base, plan: { ...base.plan, acceleration: true }, landlord: { ...base.landlord, iban: '' } })
  expect(v.after).toContain(ACCELERATION_CLAUSE)
  // Durchsicht S3: Verzug (§ 286 BGB) als Schwelle, nicht der bloße Fälligkeitstag.
  expect(ACCELERATION_CLAUSE).toBe('Gerät der Mieter mit einer Rate ganz oder teilweise in Verzug (§ 286 BGB), wird der gesamte noch offene Betrag sofort fällig.')
  expect(v.after[0]).not.toContain('IBAN')
})
