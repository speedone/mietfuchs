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
// ---------- Umbau und Zeit außerhalb der Abrechnung (#1422) ----------

const GONE: Partial<SnapshotUnit> = { usageChanges: [{ from: '2025-07-01', usage: 'ausgenommen' }] }
const flatUntil = (day: string): Partial<SnapshotUnit> => ({ kind: 'wohnung', kindChanges: [{ from: day, kind: 'gewerbe' }] })
const H1: { start: string, end: string | null } = { start: '2020-01-01', end: '2025-06-30' }
const cents = (s: ComputedSettlement, ...ids: string[]): number[] => ids.map((id) => shareOf(s, id))
const reasons = (s: ComputedSettlement): Record<string, number> => Object.fromEntries(partsOf(s).map((p) => [p.reason, p.cents]))
// 365 €, 1 € je Tag, 40 % vorweg: 146 € Gewerbe, 219 € Rest.
const day365 = (over: Partial<SnapshotCostItem> = {}) => item({ amountCents: 36500, commercialShare: { mode: 'percent', basisPoints: 4000 }, ...over })

test('Umbau und Zeit außerhalb: Gehört ab einem Tag keine Einheit zur Abrechnung, bleibt der Teil dieser Tage beim Vermieter (#1422)', () => {
  // Wohnung a und Laden g, beide bis 30.06. vermietet und ab 01.07. ausgenommen (184 Tage, 184 €). Ganzjährig Gewerbe:
  // tg 146 × 181/365 = 72,40 €, ta 219 × 181/365 = 108,60 €. War g bis 31.01. Wohnung: tg trägt die 72,40 € weiter allein (nur g
  // ist Gewerbe); die 108,60 € teilen a (181 Tage) und g (31 Tage): 92,72 € und 15,88 €. Bisher trugen beide zusammen 365 €.
  for (const key of ['area', 'units', 'persons'] as const) {
    const run = (g: Partial<SnapshotUnit>) => settle({ units: [unit('a', GONE), shop('g', { ...GONE, ...g })], tenancies: [tenancy('ta', 'a', H1), tenancy('tg', 'g', H1)], costItems: [day365({ key })] })
    assert.deepEqual([cents(run({}), 'ta', 'tg'), reasons(run({}))], [[10860, 7240], { vacancy: 18400 }], key)
    const s = run(flatUntil('2025-02-01'))
    assert.deepEqual([cents(s, 'ta', 'tg'), reasons(s)], [[9272, 8828], { vacancy: 18400 }], key)
    // Die Auskunft nennt den Teil je Seite; nach Personen nennt ihn der Hinweis `persons.gap`, 110,40 €.
    const text = noticesOf(s, 'commercial-share.kind-changed')[0]?.text ?? ''
    assert.match(text, /Im Zeitraum 01\.07\.–31\.12\.2025 gehört keine Gewerbeeinheit zur Abrechnung; der Teil des Vorwegabzugs für diese Zeit, 73,60 €, bleibt beim Vermieter\./)
    if (key === 'persons') assert.match(noticesOf(s, 'persons.gap')[0]?.text ?? '', /110,40 €/)
    else assert.match(text, /gehört keine der übrigen Einheiten zur Abrechnung; der Teil des Rests für diese Zeit, 110,40 €/)
    assert.match(rowOf(s, 'ta').basisText ?? '', /181 von 365 Tagen$/)
  }
})

test('Umbau und Zeit außerhalb: Leer durch Auszug aus der Abrechnung ist nicht leer durch Umbau (#1422, Entwurf 3.1)', () => {
  const run = (a: Partial<SnapshotUnit>, g: Partial<SnapshotUnit>, more: Partial<SnapshotSource> = {}, tg = H1) => settle({
    units: [unit('a', a), unit('g', g), ...(more.units ?? [])], tenancies: [tenancy('ta', 'a', a === GONE ? H1 : {}), tenancy('tg', 'g', tg), ...(more.tenancies ?? [])], costItems: [day365()],
  })
  // Nur g geht (Wohnung bis 31.01., dann Laden): 184 Tage ohne Gewerbe, 73,60 €; tg 72,40 €. Rest 219 €: a 365, g 31 von 396 Tagen,
  // 201,86 € und 17,14 €. Dass g am Jahresanfang Wohnung war, nimmt dem Vorwegabzug keinen Tag.
  const shopLeaves = run({}, { ...GONE, ...flatUntil('2025-02-01') })
  assert.deepEqual([cents(shopLeaves, 'ta', 'tg'), reasons(shopLeaves)], [[20186, 8954], { vacancy: 7360 }])
  // Nur a geht: Der Vorwegabzug (146 €) ist ganz bei tg, der Januar ohne Gewerbe ist Umbau. Rest: 184 Tage ohne Wohnung,
  // 110,40 €; 108,60 € teilen a 181 und g 31 Tage: 92,72 € und 15,88 €.
  const flatLeaves = run(GONE, flatUntil('2025-02-01'), {}, { start: '2020-01-01', end: null })
  assert.deepEqual([cents(flatLeaves, 'ta', 'tg'), reasons(flatLeaves)], [[9272, 16188], { vacancy: 11040 }])
  // g ist nur im Januar Laden, beide gehen am 30.06.: Februar bis Juni fehlt das Gewerbe durch Umbau (kein Teil beim Vermieter), ab
  // Juli gehört nichts zur Abrechnung: 73,60 € + 110,40 €. tg 72,40 € + 108,60 × 150/331 = 121,61 €, ta 108,60 × 181/331 = 59,39 €.
  const shopInJanuary = { kind: 'gewerbe' as const, kindChanges: [{ from: '2025-02-01', kind: 'wohnung' as const }] }
  const both = run(GONE, { ...GONE, ...shopInJanuary })
  assert.deepEqual([cents(both, 'ta', 'tg'), reasons(both)], [[5939, 12161], { vacancy: 18400 }])
  // Eine dritte Wohnung c geht: Am Vorwegabzug (nur Januar, 146 € bei tg) ändert das nichts. Rest: Jeder Tag zählt mit allen
  // Wohnungen, getragen von den anwesenden: 31 × 2 + 150 × 3 + 184 × 3 = 1.064. a 31 + 150 + 276 = 457, g 150 + 276 = 426, c 181:
  // 94,06 €, 87,68 €, 37,26 €.
  const third = run({}, shopInJanuary, { units: [unit('c', GONE)], tenancies: [tenancy('tc', 'c', H1)] }, { start: '2020-01-01', end: null })
  assert.deepEqual([cents(third, 'ta', 'tg', 'tc'), reasons(third)], [[9406, 23368, 3726], {}])
  // Ohne Zeit außerhalb bleibt es beim einen Topf: tg 146 € + 219 × 31/396, ta 219 × 365/396.
  const inside = run({}, flatUntil('2025-02-01'), {}, { start: '2020-01-01', end: null })
  assert.deepEqual([cents(inside, 'ta', 'tg'), reasons(inside)], [[20186, 16314], {}])
})

test('Umbau an einem einzigen Tag ändert jeden Betrag nur um die Größe eines Tages (#1422)', () => {
  // 1.200 €, fest 600 € vorweg, je 50 m². b ist Gewerbe, bis 30.06. außerhalb, ab 01.07. mit Mieter; c ist Wohnung.
  const late: Partial<SnapshotUnit> = { participates: false, usageChanges: [{ from: '2025-07-01', usage: 'vermietet' }] }
  const run = (b: Partial<SnapshotUnit>, withShop: boolean) => settle({
    units: [shop('b', { ...late, ...b }), unit('c'), ...(withShop ? [shop('l')] : [])],
    tenancies: [tenancy('tb', 'b', { start: '2025-07-01' }), tenancy('tc', 'c'), ...(withShop ? [tenancy('tl', 'l')] : [])],
    costItems: [item({ amountCents: 120000, commercialShare: { mode: 'amount', amountCents: 60000 } })],
  })
  const lastDay: Partial<SnapshotUnit> = { kindChanges: [{ from: '2025-12-31', kind: 'wohnung' }] }
  // Ohne Umbau: 181 Tage ohne Gewerbe, 600 × 181/365 = 297,53 €; tb 302,47 €, tc 600 €.
  assert.deepEqual([cents(run({}, false), 'tb', 'tc'), reasons(run({}, false))], [[30247, 60000], { vacancy: 29753 }])
  // b am 31.12. Wohnung: Der 31.12. fehlt dem Gewerbe durch Umbau, tb trägt die 302,47 € in 183 Tagen, dazu 600 × 1/366 = 1,64 € vom
  // Rest; tc 598,36 €. (Bisher tb 601,64 €, Vermieter 0 €.)
  assert.deepEqual([cents(run(lastDay, false), 'tb', 'tc'), reasons(run(lastDay, false))], [[30411, 59836], { vacancy: 29753 }])
  // Dazu ein Laden l das ganze Jahr. Ohne Umbau: l 600 × (181 + 92)/365 = 448,77 €, tb 151,23 €.
  assert.deepEqual([cents(run({}, true), 'tb', 'tc', 'tl'), reasons(run({}, true))], [[15123, 60000, 44877], {}])
  // Mit Umbau am 31.12.: Jeder Tag zählt mit allen Läden, auch dem ausgenommenen: 364 × 2 + 1 = 729. l 181 × 2 + 183 + 1 = 546:
  // 449,38 €; tb 183: 150,62 € + 1,64 € = 152,26 €. (Bisher l 399,64 €.)
  assert.deepEqual([cents(run(lastDay, true), 'tb', 'tc', 'tl'), reasons(run(lastDay, true))], [[15226, 59836, 44938], {}])
  assert.match(rowOf(run(lastDay, true), 'tl').basisText ?? '', /27\.300 von 36\.450 Flächentagen \(m² × Tage als Gewerbe, samt dem Teil der Einheiten außerhalb der Abrechnung\)/)
})

test('Umbau neben einer Wohnung mit einem Zimmer, das nie zur Abrechnung gehört: Die Wohnung zählt an jedem Tag als eine Einheit (#1468)', () => {
  // 2.000 €, 40 % vorweg, nach Einheiten: a, Laden l, Wohnung f mit z1 (5 m², ab 01.07. dabei) und z2 (20 m², nie dabei). l ist am 31.12.
  // Wohnung. Rest 1.200 €: 365 × 2 + 1 = 731 Einheitentage. Bis 30.06. ist f ganz draußen, a trägt auch ihren Teil: 181 × 2 + 184 = 546,
  // 896,31 €; z1 184 × 5/25 = 36,8, 60,41 €; z2 bleibt mit 147,2 beim Vermieter, 241,64 €; l 1,64 € und 800 €.
  // Bisher a 821,29 €, z1 75,33 €, Vermieter 301,33 €.
  const run = (l: Partial<SnapshotUnit>) => settle({
    units: [unit('a'), shop('l', l), unit('f', { participates: false }), unit('z1', { parentUnitId: 'f', areaM2: 5, participates: false, usageChanges: [{ from: '2025-07-01', usage: 'vermietet' }] }), unit('z2', { parentUnitId: 'f', areaM2: 20, participates: false })],
    tenancies: [tenancy('ta', 'a'), tenancy('tl', 'l'), tenancy('tz', 'z1', { start: '2025-07-01' })],
    costItems: [item({ amountCents: 200000, key: 'units', commercialShare: { mode: 'percent', basisPoints: 4000 } })],
  })
  const s = run({ kindChanges: [{ from: '2025-12-31', kind: 'wohnung' }] })
  assert.deepEqual([cents(s, 'ta', 'tz', 'tl'), Object.values(reasons(s))], [[89631, 6041, 80164], [24164]])
})

test('Umbau: Trägt auf einer Seite an einem Tag niemand etwas, obwohl es dort eine Einheit gibt, bleibt sein Teil beim Vermieter (#1447)', () => {
  const lastDay: Partial<SnapshotUnit> = { kindChanges: [{ from: '2025-12-31', kind: 'wohnung' }] }
  const own: Partial<SnapshotUnit> = { participates: false, selfUsed: true }
  const run = (key: 'area' | 'persons', units: SnapshotUnit[], tenancies: SnapshotTenancy[]) => settle({ units, tenancies, costItems: [day365({ key })] })
  // Eigene Wohnung ohne Personenzahl, Laden g vermietet: tg 146 €, der Rest (219 €) ist Eigenanteil. Mit g am 31.12. als Wohnung trägt
  // tg vom Rest nur diesen Tag, 219/365 = 0,60 €. Bisher 365 €.
  assert.deepEqual((({ s }) => [cents(s, 'tg'), reasons(s)])({ s: run('persons', [unit('a', own), shop('g')], [tenancy('tg', 'g')]) }), [[14600], { selfUse: 21900 }])
  const mine = run('persons', [unit('a', own), shop('g', lastDay)], [tenancy('tg', 'g')])
  assert.deepEqual([cents(mine, 'tg'), reasons(mine)], [[14660], { selfUse: 21840 }])
  assert.match(noticesOf(mine, 'persons.gap')[0]?.text ?? '', /Im Zeitraum 01\.01\.–30\.12\.2025 .*Den Teil dieser Zeit, 218,40 €, tragen Sie als Eigenanteil/)
  // A bis 30.06., danach ein Mieter mit 0 Personen: 183 Tage ohne Personen (01.07. bis 30.12.), 109,80 €. Es bleiben 109,20 € für 181
  // Personentage von A und den 31.12. von tg: 108,60 € und 0,60 €. Bisher A 217,80 €.
  const nobody = run('persons', [unit('a'), shop('g', lastDay)], [tenancy('ta', 'a', H1), tenancy('t0', 'a', { start: '2025-07-01', persons: 0, personHistory: [] }), tenancy('tg', 'g')])
  assert.deepEqual([cents(nobody, 'ta', 't0', 'tg'), reasons(nobody)], [[10860, 0, 14660], { vacancy: 10980 }])
  // g ist im Januar Wohnung und selbst genutzt, danach vermieteter Laden: Der ganze Rest gilt dem Januar und ist Eigenanteil.
  const january = run('persons', [unit('g', { ...own, ...flatUntil('2025-02-01'), usageChanges: [{ from: '2025-02-01', usage: 'vermietet' }] })], [tenancy('tg', 'g', { start: '2025-02-01' })])
  assert.deepEqual([cents(january, 'tg'), reasons(january)], [[14600], { selfUse: 21900 }])
  // g steht im Januar als Wohnung leer und ist ab Februar vermieteter Laden: Auf der Seite des Rests wohnt kein Mieter, 219 € sind
  // Leerstand, tg trägt den Vorwegabzug. Bisher verteilte die Position gar nichts („keine Personen hinterlegt“).
  const empty = run('persons', [unit('g', flatUntil('2025-02-01'))], [tenancy('tg', 'g', { start: '2025-02-01' })])
  assert.deepEqual([cents(empty, 'tg'), reasons(empty)], [[14600], { vacancy: 21900 }])
  // Nach Fläche: a ist im Januar Wohnung, dann Laden; Wohnung x hat keine Fläche. Rest für Februar bis Dezember: 334 × 0,60 = 200,40 €
  // beim Vermieter; ta 146 € und 31 × 0,60 = 18,60 €. Bisher ta 365 €.
  const noArea = run('area', [unit('a', flatUntil('2025-02-01')), unit('x', { areaM2: 0 })], [tenancy('ta', 'a'), tenancy('tx', 'x')])
  assert.deepEqual([cents(noArea, 'ta', 'tx'), reasons(noArea)], [[16460, 0], { vacancy: 20040 }])
  assert.match(noticesOf(noArea, 'commercial-share.kind-changed')[0]?.text ?? '', /Im Zeitraum 01\.02\.–31\.12\.2025 gehört keine der übrigen Einheiten mit eingetragener Fläche zur Abrechnung; der Teil des Rests für diese Zeit, 200,40 €, bleibt beim Vermieter\./)
})

test('Vorwegabzug, Rest nach Personen: Die Hinweise zur fehlenden Personenzahl fragen die Seite, die nach Personen teilt (#1422)', () => {
  const persons = day365({ key: 'persons' })
  const codes = (s: ComputedSettlement): string[] => s.notices.map((n) => n.code)
  // Der Laden hat keine Personen und zahlt nach Fläche: Ihm fehlt nichts. Bisher stand dort, sein Anteil verteile sich auf die übrigen.
  const rented = settle({ units: [unit('a'), shop('g')], tenancies: [tenancy('ta', 'a'), tenancy('tg', 'g', { persons: 0, personHistory: [] })], costItems: [persons] })
  assert.deepEqual([cents(rented, 'ta', 'tg'), codes(rented).filter((c) => c.startsWith('basis.'))], [[21900, 14600], []])
  // Ebenso der selbst genutzte Laden ohne Personenzahl.
  const own: Partial<SnapshotUnit> = { participates: false, selfUsed: true }
  const mine = settle({ units: [unit('a'), shop('g', own)], tenancies: [tenancy('ta', 'a')], costItems: [persons] })
  assert.deepEqual([cents(mine, 'ta'), reasons(mine), codes(mine).filter((c) => c.startsWith('basis.'))], [[21900], { selfUse: 14600 }, []])
  // Der leere Laden steht nicht unter „Leerstand beim Personenschlüssel“, seinen Teil am Vorwegabzug trägt der Vermieter nach Fläche.
  const empty = settle({ units: [unit('a'), shop('g')], tenancies: [tenancy('ta', 'a')], costItems: [persons] })
  assert.deepEqual([cents(empty, 'ta'), reasons(empty), codes(empty).filter((c) => c.startsWith('basis.'))], [[21900], { vacancy: 14600 }, []])
  // An einer zweiten Position ohne Vorwegabzug zählt er nach Personen, dort gehört der Hinweis hin.
  const second = settle({ units: [unit('a'), shop('g', own)], tenancies: [tenancy('ta', 'a')], costItems: [persons, item({ id: 'k2', key: 'persons' })] })
  assert.equal(noticesOf(second, 'basis.self-no-persons').length, 1)
  // Die selbst genutzte Wohnung e ohne Personenzahl neben a (bis 30.06.) und dem Laden mit Mieter (1 Person, das ganze Jahr): Auf der
  // Seite der Wohnungen trägt ab Juli niemand Personen, 219 × 184/365 = 110,40 € sind Eigenanteil, und der Hinweis sagt es. Gefragt
  // nach der Teilnehmerliste, deckte der Mieter des Ladens diese Tage, und der Satz fehlte.
  const e = settle({ units: [unit('a', GONE), unit('e', own), shop('g')], tenancies: [tenancy('ta', 'a', H1), tenancy('tg', 'g')], costItems: [persons] })
  assert.deepEqual([cents(e, 'ta', 'tg'), reasons(e)], [[10860, 14600], { selfUse: 11040 }])
  assert.match(noticesOf(e, 'basis.self-no-persons')[0]?.text ?? '', /an Tagen, an denen sonst niemand Personen trägt, ist der Teil Ihr Eigenanteil/)
})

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
