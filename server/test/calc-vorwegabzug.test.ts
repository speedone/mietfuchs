// Vorwegabzug für Gewerbeeinheiten (#1015, Entwurf docs/superpowers/specs/2026-12-18-vorwegabzug-design.md). Je
// Kostenposition entfällt ein fester Betrag oder ein Prozentsatz vorweg auf die Einheiten, die im Zeitraum Gewerbe sind;
// der Rest wird mit dem Schlüssel der Position unter den übrigen Einheiten verteilt. Jede Zahl ist von Hand nachgerechnet.

import { calendarPeriod } from '../../shared/period.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement, type ComputedSettlement } from '../src/calc.ts'
import { snapshotOf, type SnapshotCostItem, type SnapshotSource, type SnapshotTenancy, type SnapshotUnit } from '../src/snapshot.ts'
import type { LandlordPart, Notice, SettlementRow } from '../../shared/types.ts'
import { INFORMATIONAL } from '../../shared/notices.ts'
import { commercialDeductionCents } from '../../shared/commercialShare.ts'

const tenancy = (id: string, unitId: string, over: Partial<SnapshotTenancy> = {}): SnapshotTenancy => ({
  id, unitId, tenantName: `Mieter ${id}`, persons: 1, personHistory: [{ from: '2025-01-01', persons: 1 }], start: '2025-01-01', end: null,
  prepayments: [], prepaymentOverrides: {}, baseRents: [], ...over,
})
const unit = (id: string, over: Partial<SnapshotUnit> = {}): SnapshotUnit => ({ id, name: id, areaM2: 50, participates: true, ...over })
const shop = (id: string, over: Partial<SnapshotUnit> = {}): SnapshotUnit => unit(id, { kind: 'gewerbe', ...over })
const item = (over: Partial<SnapshotCostItem> = {}): SnapshotCostItem => ({
  id: 'k', period: calendarPeriod(2025), category: 'Müllbeseitigung', description: 'Müllabfuhr', amountCents: 100000, key: 'area', ...over,
})
const source = (s: Partial<SnapshotSource>): SnapshotSource => ({
  units: [shop('g1'), unit('w1'), unit('w2')],
  tenancies: [tenancy('tg', 'g1'), tenancy('t1', 'w1'), tenancy('t2', 'w2')],
  costItems: [item()],
  meters: [], readings: [], payments: [], closedSettlements: [], ...s,
})
const settle = (s: Partial<SnapshotSource>): ComputedSettlement => computeSettlement(snapshotOf(source(s), 2025))
const rowOf = (s: ComputedSettlement, tenancyId: string, itemId = 'k'): SettlementRow => {
  const st = s.statements.find((x) => x.tenancyId === tenancyId) ?? assert.fail(`keine Abrechnung für ${tenancyId}`)
  return st.rows.find((r) => r.costItemId === itemId) ?? assert.fail(`keine Zeile ${itemId} bei ${tenancyId}`)
}
const shareOf = (s: ComputedSettlement, tenancyId: string, itemId = 'k'): number => rowOf(s, tenancyId, itemId).shareCents
const partsOf = (s: ComputedSettlement, itemId = 'k'): LandlordPart[] => {
  const row = s.landlord.rows.find((r) => r.costItemId === itemId)
  return row?.landlordParts ?? []
}
const landlordOf = (s: ComputedSettlement, itemId = 'k'): number => partsOf(s, itemId).reduce((a, p) => a + p.cents, 0)
const noticesOf = (s: ComputedSettlement, code: string): Notice[] => s.notices.filter((n) => n.code === code)
const balanced = (s: ComputedSettlement, total: number, itemId = 'k') => {
  const tenants = s.statements.flatMap((st) => st.rows.filter((r) => r.costItemId === itemId)).reduce((a, r) => a + r.shareCents, 0)
  assert.equal(tenants + landlordOf(s, itemId), total, 'Mieteranteile und Vermieteranteil ergeben den Rechnungsbetrag')
}
const stepValue = (row: SettlementRow, label: string): string =>
  (row.steps ?? []).find((x) => x.label === label)?.value ?? assert.fail(`kein Schritt „${label}“ in ${JSON.stringify(row.steps)}`)

test('ohne Vorwegabzug: wie bisher nach Fläche, keine Angabe an der Zeile', () => {
  const s = settle({})
  assert.equal(shareOf(s, 'tg'), 33333)
  assert.equal(shareOf(s, 't1') + shareOf(s, 't2'), 66667)
  assert.equal(rowOf(s, 'tg').commercialShare, undefined)
  assert.equal(noticesOf(s, 'commercial-share.no-unit').length, 0)
})

test('30 % vorweg: 300,00 € trägt das Gewerbe, 700,00 € teilen die Wohnungen nach Fläche', () => {
  const s = settle({ costItems: [item({ commercialShare: { mode: 'percent', basisPoints: 3000 } })] })
  assert.equal(shareOf(s, 'tg'), 30000)
  assert.equal(shareOf(s, 't1'), 35000)
  assert.equal(shareOf(s, 't2'), 35000)
  balanced(s, 100000)
  assert.deepEqual(rowOf(s, 'tg').commercialShare, { side: 'commercial', deductedCents: 30000 })
  assert.deepEqual(rowOf(s, 't1').commercialShare, { side: 'rest', deductedCents: 30000 })
  // Der Rechnungsbetrag bleibt der ganze (BGH VIII ZR 93/15: Gesamtkosten ist der umgelegte Gesamtbetrag).
  assert.equal(rowOf(s, 't1').totalCents, 100000)
  assert.match(stepValue(rowOf(s, 't1'), 'Vorwegabzug Gewerbe'), /300,00 € \(30 % von 1\.000,00 €\)/)
  assert.match(stepValue(rowOf(s, 't1'), 'Verbleibt für die übrigen Einheiten'), /1\.000,00 € - 300,00 € = 700,00 €/)
  assert.match(stepValue(rowOf(s, 't1'), 'Rechnung'), /^700,00 € × 50 % = 350,00 €/)
  assert.match(stepValue(rowOf(s, 'tg'), 'Rechnung'), /^300,00 € × 100 % = 300,00 €/)
  assert.match(rowOf(s, 'tg').keyLabel, /Vorwegabzug Gewerbe/)
})

test('fester Betrag 250,00 €: der Rest von 750,00 € geht nach Fläche an die Wohnungen', () => {
  const s = settle({ costItems: [item({ commercialShare: { mode: 'amount', amountCents: 25000 } })] })
  assert.equal(shareOf(s, 'tg'), 25000)
  assert.equal(shareOf(s, 't1'), 37500)
  assert.equal(shareOf(s, 't2'), 37500)
  balanced(s, 100000)
  assert.match(stepValue(rowOf(s, 'tg'), 'Vorwegabzug Gewerbe'), /250,00 € \(fester Betrag\)/)
})

test('zwei Gewerbeeinheiten teilen den Vorwegabzug nach ihrer Fläche', () => {
  const s = settle({
    units: [shop('g1', { areaM2: 100 }), shop('g2', { areaM2: 50 }), unit('w1')],
    tenancies: [tenancy('tg', 'g1'), tenancy('th', 'g2'), tenancy('t1', 'w1')],
    costItems: [item({ commercialShare: { mode: 'amount', amountCents: 30000 } })],
  })
  assert.equal(shareOf(s, 'tg'), 20000)
  assert.equal(shareOf(s, 'th'), 10000)
  assert.equal(shareOf(s, 't1'), 70000)
  balanced(s, 100000)
})

test('nach Personen: der Rest nach Personentagen der Wohnungen, das Gewerbe nach Fläche, ohne Personenzahl', () => {
  const s = settle({
    tenancies: [tenancy('tg', 'g1', { persons: 0, personHistory: [{ from: '2025-01-01', persons: 0 }] }),
      tenancy('t1', 'w1', { persons: 1, personHistory: [{ from: '2025-01-01', persons: 1 }] }),
      tenancy('t2', 'w2', { persons: 3, personHistory: [{ from: '2025-01-01', persons: 3 }] })],
    costItems: [item({ key: 'persons', commercialShare: { mode: 'percent', basisPoints: 2000 } })],
  })
  assert.equal(shareOf(s, 'tg'), 20000)
  assert.equal(shareOf(s, 't1'), 20000)
  assert.equal(shareOf(s, 't2'), 60000)
  balanced(s, 100000)
})

test('nach Einheiten: auch der Vorwegabzug nach Einheiten', () => {
  const s = settle({
    units: [shop('g1', { areaM2: 100 }), shop('g2', { areaM2: 20 }), unit('w1')],
    tenancies: [tenancy('tg', 'g1'), tenancy('th', 'g2'), tenancy('t1', 'w1')],
    costItems: [item({ key: 'units', commercialShare: { mode: 'percent', basisPoints: 5000 } })],
  })
  assert.equal(shareOf(s, 'tg'), 25000)
  assert.equal(shareOf(s, 'th'), 25000)
  assert.equal(shareOf(s, 't1'), 50000)
})

test('leere Wohnung: ihr Teil des Rests ist Leerstand beim Vermieter, der Vorwegabzug bleibt beim Gewerbe', () => {
  const s = settle({
    tenancies: [tenancy('tg', 'g1'), tenancy('t1', 'w1')],
    costItems: [item({ commercialShare: { mode: 'percent', basisPoints: 3000 } })],
  })
  assert.equal(shareOf(s, 'tg'), 30000)
  assert.equal(shareOf(s, 't1'), 35000)
  assert.deepEqual(partsOf(s).filter((p) => p.cents !== 0), [{ reason: 'vacancy', cents: 35000 }])
  balanced(s, 100000)
})

test('leere Gewerbeeinheit: der Vorwegabzug ist Leerstand beim Vermieter, nie bei den Wohnungen', () => {
  const s = settle({
    tenancies: [tenancy('t1', 'w1'), tenancy('t2', 'w2')],
    costItems: [item({ commercialShare: { mode: 'percent', basisPoints: 3000 } })],
  })
  assert.equal(shareOf(s, 't1'), 35000)
  assert.equal(shareOf(s, 't2'), 35000)
  assert.deepEqual(partsOf(s).filter((p) => p.cents !== 0), [{ reason: 'vacancy', cents: 30000 }])
})

test('nur bestimmte Einheiten: Gewerbe außerhalb der Teilnehmer zählt nicht', () => {
  const s = settle({
    units: [shop('g1'), shop('g2'), unit('w1'), unit('w2')],
    tenancies: [tenancy('tg', 'g1'), tenancy('th', 'g2'), tenancy('t1', 'w1'), tenancy('t2', 'w2')],
    costItems: [item({ participantUnitIds: ['g1', 'w1', 'w2'], commercialShare: { mode: 'percent', basisPoints: 1000 } })],
  })
  assert.equal(shareOf(s, 'tg'), 10000)
  assert.equal(s.statements.find((x) => x.tenancyId === 'th')?.rows.some((r) => r.costItemId === 'k') ?? false, false)
  assert.equal(shareOf(s, 't1'), 45000)
  assert.equal(shareOf(s, 't2'), 45000)
})

test('keine Gewerbeeinheit beteiligt: Fehler, die Position geht an den Vermieter', () => {
  const s = settle({
    units: [unit('g1'), unit('w1'), unit('w2')],
    costItems: [item({ commercialShare: { mode: 'percent', basisPoints: 3000 } })],
  })
  const [n] = noticesOf(s, 'commercial-share.no-unit')
  assert.ok(n, 'Hinweis commercial-share.no-unit')
  assert.equal(n.level, 'error')
  assert.equal(landlordOf(s), 100000)
  balanced(s, 100000)
})

test('nur Gewerbe beteiligt und Rest übrig: Fehler, die Position geht an den Vermieter', () => {
  const s = settle({
    units: [shop('g1'), unit('w1'), unit('w2')],
    costItems: [item({ participantUnitIds: ['g1'], commercialShare: { mode: 'percent', basisPoints: 3000 } })],
  })
  const [n] = noticesOf(s, 'commercial-share.no-rest')
  assert.ok(n, 'Hinweis commercial-share.no-rest')
  assert.equal(n.level, 'error')
  assert.equal(landlordOf(s), 100000)
})

test('100 % vorweg auf das Gewerbe: die Wohnungen tragen nichts, kein Fehler', () => {
  const s = settle({ costItems: [item({ commercialShare: { mode: 'percent', basisPoints: 10000 } })] })
  assert.equal(shareOf(s, 'tg'), 100000)
  assert.equal(s.statements.find((x) => x.tenancyId === 't1')?.rows.find((r) => r.costItemId === 'k')?.shareCents ?? 0, 0)
  assert.equal(noticesOf(s, 'commercial-share.no-rest').length, 0)
  balanced(s, 100000)
})

test('Gutschrift: der Vorwegabzug folgt dem Vorzeichen', () => {
  const s = settle({ costItems: [item({ amountCents: -10000, commercialShare: { mode: 'amount', amountCents: -4000 } })] })
  assert.equal(shareOf(s, 'tg'), -4000)
  assert.equal(shareOf(s, 't1'), -3000)
  assert.equal(shareOf(s, 't2'), -3000)
  balanced(s, -10000)
})

// Durchsicht M1: Wechselt die Art einer Einheit im Zeitraum, gehört sie an ihren Tagen als Gewerbe zur Gewerbegruppe
// (gewogen nach Fläche mal Tagen als Gewerbe) und an den übrigen Tagen zum Rest (nach dem Schlüssel der Position, ebenso
// nach Tagen). Ein Wohnungsmieter trägt nie einen Teil des Vorwegabzugs.
const converted = (): Partial<SnapshotSource> => ({
  units: [shop('g1', { kindChanges: [{ from: '2025-07-01', kind: 'wohnung' }] }), unit('w1'), unit('w2')],
  tenancies: [tenancy('tg', 'g1', { end: '2025-06-30' }), tenancy('tw', 'g1', { start: '2025-07-01' }), tenancy('t1', 'w1'), tenancy('t2', 'w2')],
})

test('Umbau im Zeitraum (Durchsicht M1): das Gewerbe trägt den Vorwegabzug für seine Tage, die Wohnungstage gehören zum Rest', () => {
  const s = settle({ ...converted(), costItems: [item({ commercialShare: { mode: 'percent', basisPoints: 3000 } })] })
  // Gewerbe ist nur g1 vom 01.01. bis 30.06.: tg trägt die 300,00 € ganz. Rest 700,00 € nach Flächentagen: w1 und w2 je
  // 50 m² × 365 = 18.250, g1 als Wohnung 50 m² × 184 = 9.200, zusammen 45.700. tw: 700,00 € × 9.200/45.700 = 140,919 €;
  // t1 und t2 je 700,00 € × 18.250/45.700 = 279,540 €; den Restcent bekommt tw.
  assert.equal(shareOf(s, 'tg'), 30000)
  assert.equal(shareOf(s, 'tw'), 14092)
  assert.equal(shareOf(s, 't1'), 27954)
  assert.equal(shareOf(s, 't2'), 27954)
  assert.equal(rowOf(s, 'tg').commercialShare?.side, 'commercial')
  assert.equal(rowOf(s, 'tw').commercialShare?.side, 'rest')
  assert.match(rowOf(s, 'tw').basisText ?? '', /9\.200 von 45\.700 Flächentagen/)
  balanced(s, 100000)
})

test('Umbau im Zeitraum, 100 % vorweg: der Mieter der Wohnung trägt nichts davon', () => {
  const s = settle({ ...converted(), costItems: [item({ commercialShare: { mode: 'percent', basisPoints: 10000 } })] })
  assert.equal(shareOf(s, 'tg'), 100000)
  assert.equal(s.statements.find((x) => x.tenancyId === 'tw')?.rows.find((r) => r.costItemId === 'k')?.shareCents ?? 0, 0)
  balanced(s, 100000)
})

test('Umbau im Zeitraum, Rest nach Personen: nur die Personentage ohne Gewerbe zählen', () => {
  const s = settle({
    ...converted(),
    tenancies: [tenancy('tg', 'g1', { end: '2025-06-30' }), tenancy('tw', 'g1', { start: '2025-07-01', persons: 2, personHistory: [{ from: '2025-07-01', persons: 2 }] }),
      tenancy('t1', 'w1'), tenancy('t2', 'w2')],
    costItems: [item({ key: 'persons', commercialShare: { mode: 'percent', basisPoints: 4000 } })],
  })
  // Gewerbe nach Fläche: tg 400,00 €. Rest 600,00 € nach Personentagen ohne die Tage als Gewerbe: tw 2 × 184 = 368, t1 und
  // t2 je 365, zusammen 1.098 (die Person von tg zählt nicht). tw 201,093 €, t1 und t2 je 199,454 €.
  assert.equal(shareOf(s, 'tg'), 40000)
  assert.equal(shareOf(s, 'tw'), 20109)
  assert.equal(shareOf(s, 't1') + shareOf(s, 't2'), 39891)
  assert.match(rowOf(s, 'tw').basisText ?? '', /368 von 1\.098 Personentagen/)
  balanced(s, 100000)
})

test('Umbau im Zeitraum, derselbe Mieter bleibt: eine Zeile mit beiden Teilen, eine Auskunft erklärt es', () => {
  const s = settle({
    units: [shop('g1', { kindChanges: [{ from: '2025-07-01', kind: 'wohnung' }] }), unit('w1'), unit('w2')],
    costItems: [item({ commercialShare: { mode: 'percent', basisPoints: 3000 } })],
  })
  // tg: 300,00 € vorweg und aus dem Rest wie oben 140,92 € für die Tage als Wohnung.
  assert.equal(shareOf(s, 'tg'), 44092)
  assert.equal(rowOf(s, 'tg').commercialShare?.side, 'both')
  assert.equal(s.statements.find((x) => x.tenancyId === 'tg')?.rows.filter((r) => r.costItemId === 'k').length, 1)
  const [n] = noticesOf(s, 'commercial-share.kind-changed')
  assert.ok(n, 'Hinweis commercial-share.kind-changed')
  assert.match(n.text, /g1/)
  assert.ok(INFORMATIONAL.has('commercial-share.kind-changed'), 'färbt die Ampel nicht')
  balanced(s, 100000)
})

// Durchsicht S1: Jede Gruppe wird für sich auf Cent gerundet, so tragen die Gewerbeeinheiten genau den Vorwegabzug.
test('Restcent je Gruppe (Durchsicht S1): drei Läden tragen genau den festen Betrag', () => {
  const s = settle({
    units: [shop('g1'), shop('g2'), shop('g3'), unit('w1'), unit('w2'), unit('w3')],
    tenancies: ['g1', 'g2', 'g3', 'w1', 'w2', 'w3'].map((u) => tenancy(`t${u}`, u)),
    costItems: [item({ amountCents: 201, commercialShare: { mode: 'amount', amountCents: 100 } })],
  })
  assert.equal(['tg1', 'tg2', 'tg3'].reduce((a, t) => a + shareOf(s, t), 0), 100)
  assert.equal(['tw1', 'tw2', 'tw3'].reduce((a, t) => a + shareOf(s, t), 0), 101)
})

// Durchsicht M2: Der Abzug des Betriebsstroms folgt dem Vorwegabzug seiner Stromrechnung im selben Verhältnis
// (Regel G-K3: der Abzug wie die Rechnung).
const power = (over: Partial<SnapshotCostItem> = {}): SnapshotCostItem =>
  item({ id: 'strom', category: 'Beleuchtung/Allgemeinstrom', description: 'Allgemeinstrom', amountCents: 100000, ...over })
const deduction = (over: Partial<SnapshotCostItem> = {}): SnapshotCostItem =>
  item({ id: 'abzug', category: 'Beleuchtung/Allgemeinstrom', description: 'Abzug Betriebsstrom', amountCents: -20000, operatingPower: 'deduction', operatingPowerGeneralId: 'strom', ...over })

test('Betriebsstrom (Durchsicht M2): der Abzug aus einem Allgemeinstrom mit 30 % vorweg geht zu 30 % an das Gewerbe', () => {
  const s = settle({ costItems: [power({ commercialShare: { mode: 'percent', basisPoints: 3000 } }), deduction()] })
  // −200,00 €: −60,00 € vorweg auf das Gewerbe, −140,00 € nach Fläche auf die Wohnungen.
  assert.equal(shareOf(s, 'tg', 'abzug'), -6000)
  assert.equal(shareOf(s, 't1', 'abzug'), -7000)
  assert.equal(shareOf(s, 't2', 'abzug'), -7000)
  assert.deepEqual(rowOf(s, 'tg', 'abzug').commercialShare, { side: 'commercial', deductedCents: -6000 })
  assert.match(stepValue(rowOf(s, 't1', 'abzug'), 'Vorwegabzug Gewerbe'), /Allgemeinstrom/)
  assert.equal(noticesOf(s, 'heating.operating-power-key').length, 0)
  balanced(s, -20000, 'abzug')
})

test('Betriebsstrom (Durchsicht M2): bei festem Betrag folgt der Abzug dem Verhältnis Betrag zu Rechnung', () => {
  const s = settle({ costItems: [power({ commercialShare: { mode: 'amount', amountCents: 25000 } }), deduction()] })
  // 250,00 € von 1.000,00 € = 25 %: −50,00 € vorweg, −150,00 € nach Fläche.
  assert.equal(shareOf(s, 'tg', 'abzug'), -5000)
  assert.equal(shareOf(s, 't1', 'abzug'), -7500)
  assert.equal(shareOf(s, 't2', 'abzug'), -7500)
})

test('Betriebsstrom (Durchsicht M2): bei leerem Laden ist sein Teil des Abzugs Leerstand beim Vermieter', () => {
  const s = settle({
    tenancies: [tenancy('t1', 'w1'), tenancy('t2', 'w2')],
    costItems: [power({ commercialShare: { mode: 'percent', basisPoints: 3000 } }), deduction()],
  })
  assert.equal(shareOf(s, 't1', 'abzug'), -7000)
  assert.equal(shareOf(s, 't2', 'abzug'), -7000)
  assert.deepEqual(partsOf(s, 'abzug').filter((p) => p.cents !== 0), [{ reason: 'vacancy', cents: -6000 }])
})

// Durchsicht K1: Ein fester Betrag über Teile einer Rechnung ergibt zusammen genau den Betrag; ein Teil, dem mehr zufiele
// als sein Betrag, wird mit Hinweis begrenzt.
test('Teile einer Rechnung (Durchsicht K1): die Anteile am festen Betrag ergeben zusammen genau den Betrag', () => {
  const part = { amountCents: 10000, category: 'Müllbeseitigung', serviceFrom: '2024-12-01', serviceTo: '2025-01-31', sourceId: 'q' }
  const share = { mode: 'amount' as const, amountCents: 101 }
  // Je 31 von 62 Tagen: 50,5 Cent. Einzeln gerundet wären es 51 + 51 = 102.
  const first = commercialDeductionCents(part, share, { from: '2024-01-01', to: '2024-12-31' })
  const second = commercialDeductionCents(part, share, { from: '2025-01-01', to: '2025-12-31' })
  assert.equal(first + second, 101)
})

test('Teil einer Rechnung (Durchsicht K1): mehr Vorwegabzug als der Teil kostet wird begrenzt und genannt', () => {
  // Leistungszeitraum 01.07.2024 bis 30.06.2025, 181 von 365 Tagen in 2025: 300,00 € × 181/365 = 148,77 €, der Teil kostet 100,00 €.
  const s = settle({
    costItems: [item({ amountCents: 10000, sourceId: 'q', serviceFrom: '2024-07-01', serviceTo: '2025-06-30', commercialShare: { mode: 'amount', amountCents: 30000 } })],
  })
  assert.equal(shareOf(s, 'tg'), 10000)
  const [n] = noticesOf(s, 'commercial-share.capped')
  assert.ok(n, 'Hinweis commercial-share.capped')
  assert.match(n.text, /148,77 €/)
  assert.match(n.text, /100,00 €/)
})

test('Heizkosten: der Vorwegabzug wirkt nicht (HeizkostenV), verteilt wird wie ohne', () => {
  const s = settle({ costItems: [item({ category: 'Heizung und Warmwasser', commercialShare: { mode: 'percent', basisPoints: 3000 } })] })
  assert.equal(rowOf(s, 'tg').commercialShare, undefined)
})

test('Mieterwechsel in der Wohnung: beide teilen den Rest nach Tagen', () => {
  const s = settle({
    tenancies: [tenancy('tg', 'g1'), tenancy('t1', 'w1', { end: '2025-06-30' }), tenancy('t1b', 'w1', { start: '2025-07-01' }), tenancy('t2', 'w2')],
    costItems: [item({ commercialShare: { mode: 'percent', basisPoints: 3000 } })],
  })
  assert.equal(shareOf(s, 'tg'), 30000)
  assert.equal(shareOf(s, 't1') + shareOf(s, 't1b'), 35000)
  balanced(s, 100000)
})

test('Zusammenfassen gleicher Kostenarten (#946) fasst eine Zeile mit Vorwegabzug nicht zusammen', () => {
  const base = snapshotOf(source({
    costItems: [item({ commercialShare: { mode: 'percent', basisPoints: 3000 } }), item({ id: 'k2', description: 'Sperrmüll', commercialShare: { mode: 'percent', basisPoints: 3000 } })],
  }), 2025)
  const s = computeSettlement({ ...base, property: { kind: 'mfh', cableBuiltBeforeDec2021: null, combineSameCategory: true } })
  assert.ok(rowOf(s, 't1', 'k'))
  assert.ok(rowOf(s, 't1', 'k2'))
})

test('Teil einer aufgeteilten Rechnung (#455): ein fester Betrag gilt der ganzen Rechnung, der Teil trägt den Tagesanteil', () => {
  // Leistungszeitraum 01.07.2024 bis 30.06.2025 (365 Tage), davon 181 Tage in 2025: 300,00 € × 181/365 = 148,77 €.
  const s = settle({
    costItems: [item({ amountCents: 50000, sourceId: 'q', serviceFrom: '2024-07-01', serviceTo: '2025-06-30', commercialShare: { mode: 'amount', amountCents: 30000 } })],
  })
  assert.equal(shareOf(s, 'tg'), 14877)
  assert.equal(shareOf(s, 't1') + shareOf(s, 't2'), 35123)
  balanced(s, 50000)
})
