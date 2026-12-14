// Anschrift des Eingangs (#964, Durchsicht M1 und K1): Ein Zimmer einer Wohnung (#573) liegt im Eingang seiner Wohnung,
// ohne eigene Angabe gilt deren Anschrift, im Brief wie in der Rechnung. Postleitzahl und Ort kommen aus dem Objekt nur,
// wenn die eigene Angabe keinen Ort trägt.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Property, Settings, Tenancy, Unit } from '../../shared/types.ts'
import { entranceOf, unitAddress } from '../../shared/landlord.ts'
import { lettersOf } from '../../shared/letter.ts'
import { calendarYearPeriod, settlementPeriod } from '../../shared/period.ts'
import { invoiceContextOf } from '../src/invoice.ts'

const PROPERTY: Property = { id: 'p', name: 'Haus', kind: 'mfh', address: 'Lindenweg 10, 12345 Musterstadt', landlordName: null, iban: null, paymentDeadlineDays: null }
const SETTINGS: Settings = { houseName: '', address: '', landlordName: 'Max', iban: '', paymentDeadlineDays: 30, ollamaUrl: '', ollamaModel: '' }
const FLAT: Unit = { id: 'f', propertyId: 'p', name: 'WG', areaM2: 80, participates: true, address: 'Lindenweg 12a' }
const ROOM: Unit = { id: 'r', propertyId: 'p', name: 'Zimmer 1', areaM2: 12, participates: true, parentUnitId: 'f' }
const TENANCY: Tenancy = {
  id: 't1', unitId: 'r', tenantName: 'Erika', persons: 1, personHistory: [{ from: '2024-01-01', persons: 1 }], start: '2024-01-01', end: null,
  prepayments: [], prepaymentOverrides: {}, baseRents: [],
}

test('M1: ein Zimmer ohne eigene Angabe nimmt die Anschrift seiner Wohnung, eine eigene geht vor', () => {
  assert.equal(entranceOf(ROOM, [FLAT, ROOM])?.address, 'Lindenweg 12a')
  assert.equal(unitAddress(entranceOf(ROOM, [FLAT, ROOM]), PROPERTY), 'Lindenweg 12a, 12345 Musterstadt')
  const own = { ...ROOM, address: 'Lindenweg 12b' }
  assert.equal(entranceOf(own, [FLAT, own])?.address, 'Lindenweg 12b')
  assert.equal(entranceOf(FLAT, [FLAT, ROOM])?.address, 'Lindenweg 12a')
  assert.equal(unitAddress(entranceOf(ROOM, [ROOM]), PROPERTY), 'Lindenweg 10, 12345 Musterstadt', 'ohne die Wohnung im Bestand die des Objekts')
  assert.equal(entranceOf(undefined, [FLAT]), null)
})

test('M1: das Anschreiben an den Mieter eines Zimmers geht an die Anschrift der Wohnung', () => {
  const out = lettersOf({
    statements: [{ tenancyId: 't1', unitId: 'r', tenantName: 'Erika', unitName: 'Zimmer 1 in der Wohnung WG', persons: 1, days: 365, personDays: 365, periodStart: '2025-01-01', periodEnd: '2025-12-31', rows: [], totalShareCents: 1, total35aCents: 0, prepaymentCents: 0, prepaymentOverridden: false, suggestedMonthlyCents: 0, balanceCents: -1 }],
    period: settlementPeriod(calendarYearPeriod(2025)),
    daysInYear: 365,
  }, {
    settings: { landlordName: 'Max', iban: '', paymentDeadlineDays: 30 },
    property: PROPERTY,
    tenancies: [{ id: 't1', end: null, prepayments: [], correspondenceAddress: '' }],
    installation: {}, propertyTexts: {}, own: {}, asOf: '2026-03-15',
    units: [FLAT, ROOM],
  })
  const l = out.t1 ?? assert.fail('kein Anschreiben')
  assert.deepEqual(l.recipient, ['Erika', 'Lindenweg 12a', '12345 Musterstadt'])
  assert.equal(l.premises?.address, 'Lindenweg 12a, 12345 Musterstadt')
})

test('M1: die Rechnung an den Mieter eines Zimmers nennt die Anschrift der Wohnung', () => {
  const ctx = invoiceContextOf({ settings: SETTINGS, properties: [PROPERTY], tenancies: [TENANCY], units: [FLAT, ROOM] }, 'p', calendarYearPeriod(2025),
    { tenancyId: 't1', tenantName: 'Erika', unitName: 'Zimmer 1' }, '2026-03-15')
  assert.equal(ctx.buyer.address, 'Lindenweg 12a, 12345 Musterstadt')
  assert.equal(ctx.premises, 'Zimmer 1, Lindenweg 12a, 12345 Musterstadt')
})

test('K1: Postleitzahl und Ort aus dem Objekt nur, wenn die eigene Angabe keinen Ort trägt', () => {
  const own = { address: 'Lindenweg 12a' }
  assert.equal(unitAddress(own, { address: '12345 Musterstadt, Lindenweg 10' }), 'Lindenweg 12a, 12345 Musterstadt')
  assert.equal(unitAddress(own, { address: 'Lindenweg 10\n12345 Musterstadt' }), 'Lindenweg 12a, 12345 Musterstadt')
  assert.equal(unitAddress(own, { address: 'Lindenweg 10 12345 Musterstadt' }), 'Lindenweg 12a, 12345 Musterstadt')
  assert.equal(unitAddress(own, { address: 'Lindenweg 10, D-12345 Musterstadt' }), 'Lindenweg 12a, 12345 Musterstadt')
  assert.equal(unitAddress({ address: 'Lindenweg 12a, Musterstadt' }, PROPERTY), 'Lindenweg 12a, Musterstadt, 12345 Musterstadt', 'ohne Postleitzahl wird ergänzt')
  assert.equal(unitAddress({ address: 'Lindenweg 12a, D-12345 Musterstadt' }, PROPERTY), 'Lindenweg 12a, D-12345 Musterstadt')
  assert.equal(unitAddress({ address: 'Birkenweg 3, 54321 Anderswo' }, PROPERTY), 'Birkenweg 3, 54321 Anderswo')
  assert.equal(unitAddress(own, { address: 'Lindenweg 10' }), 'Lindenweg 12a')
})

test('Nachprüfung: ein Zusatz nach Komma ist kein Ort, Postleitzahl und Ort kommen dazu, Brief und Rechnung bleiben vollständig', () => {
  assert.equal(unitAddress({ address: 'Lindenweg 12a, Hinterhaus' }, PROPERTY), 'Lindenweg 12a, Hinterhaus, 12345 Musterstadt')
  assert.equal(unitAddress({ address: 'Lindenweg 12\nAufgang B' }, PROPERTY), 'Lindenweg 12\nAufgang B, 12345 Musterstadt')
  assert.equal(unitAddress({ address: '' }, PROPERTY), 'Lindenweg 10, 12345 Musterstadt', 'ohne Angabe wie vorher')
  const flat: Unit = { ...FLAT, address: 'Lindenweg 12a, Hinterhaus' }
  const out = lettersOf({
    statements: [{ tenancyId: 't1', unitId: 'r', tenantName: 'Erika', unitName: 'Zimmer 1 in der Wohnung WG', persons: 1, days: 365, personDays: 365, periodStart: '2025-01-01', periodEnd: '2025-12-31', rows: [], totalShareCents: 1, total35aCents: 0, prepaymentCents: 0, prepaymentOverridden: false, suggestedMonthlyCents: 0, balanceCents: -1 }],
    period: settlementPeriod(calendarYearPeriod(2025)),
    daysInYear: 365,
  }, {
    settings: { landlordName: 'Max', iban: '', paymentDeadlineDays: 30 },
    property: PROPERTY,
    tenancies: [{ id: 't1', end: null, prepayments: [], correspondenceAddress: '' }],
    installation: {}, propertyTexts: {}, own: {}, asOf: '2026-03-15',
    units: [flat, ROOM],
  })
  assert.deepEqual(out.t1?.recipient, ['Erika', 'Lindenweg 12a, Hinterhaus', '12345 Musterstadt'], 'wie die Anschrift des Objekts: getrennt vor der Postleitzahl')
  const ctx = invoiceContextOf({ settings: SETTINGS, properties: [PROPERTY], tenancies: [TENANCY], units: [{ ...FLAT, address: 'Lindenweg 12, Aufgang B' }, ROOM] }, 'p', calendarYearPeriod(2025),
    { tenancyId: 't1', tenantName: 'Erika', unitName: 'Zimmer 1' }, '2026-03-15')
  assert.equal(ctx.buyer.address, 'Lindenweg 12, Aufgang B, 12345 Musterstadt')
})
