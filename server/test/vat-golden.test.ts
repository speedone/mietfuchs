// Goldens der Umsatzsteuer (Umsatzsteuer Stufe 1, Plan Task S1-1.3; Spezifikation 17). Bis S1-4 nur ohne Option: Fall D
// (Laden ohne Option) und C5 (Position nur für Gewerbe laut Vertrag). Die Fälle mit Option (C mit `option: true`, G3, G4,
// B) warten auf die Felder der Umsatzsteuer aus S1-4.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement } from '../src/calc.ts'
import { lettersOf } from '../../shared/letter.ts'
import { snapshotOf } from '../src/snapshot.ts'
import { caseC, VAT_CASE_YEAR, type C5Variant } from '../testing/vatCases.ts'
import type { SnapshotUnit } from '../src/snapshot.ts'

const settle = (c5 = false) => computeSettlement(snapshotOf(caseC({ option: false, c5 }), VAT_CASE_YEAR))
const balanceOf = (s: ReturnType<typeof settle>, tenancyId: string): number =>
  s.statements.find((st) => st.tenancyId === tenancyId)?.balanceCents ?? assert.fail(`Statement ${tenancyId} fehlt`)
const shareOf = (s: ReturnType<typeof settle>, tenancyId: string, itemId: string): number =>
  s.statements.find((st) => st.tenancyId === tenancyId)?.rows.filter((r) => r.costItemId === itemId).reduce((a, r) => a + r.shareCents, 0) ?? 0

test('Fall D: Laden ohne Option zahlt 104,00 € nach', () => {
  const s = settle()
  assert.equal(balanceOf(s, 't-laden'), -10400)
  assert.equal(balanceOf(s, 't-w1'), -5280)
  assert.equal(balanceOf(s, 't-w2'), 3380)
  assert.equal(s.statements.reduce((a, st) => a + st.totalShareCents, 0), 600300)
})

test('C5: eine Position „nur Gewerbe laut Vertrag“ landet nur beim Laden', () => {
  const s = settle(true)
  assert.equal(shareOf(s, 't-laden', 'verwaltung'), 119000)
  assert.equal(shareOf(s, 't-w1', 'verwaltung'), 0)
  assert.equal(shareOf(s, 't-w2', 'verwaltung'), 0)
  assert.equal(balanceOf(s, 't-laden'), -129400)
  assert.equal(balanceOf(s, 't-w1'), -5280, 'die Wohnungen merken nichts')
  assert.equal(balanceOf(s, 't-w2'), 3380)
  assert.equal(s.statements.reduce((a, st) => a + st.totalShareCents, 0), 719300)
})

test('C5 ohne gewählte Gewerbeeinheit: Vermieter trägt die Position, mit Warnung', () => {
  const source = caseC({ option: false, c5: true })
  const s = computeSettlement(snapshotOf({ ...source, units: source.units.map((u) => ({ ...u, kind: null })) }, VAT_CASE_YEAR))
  for (const t of ['t-laden', 't-w1', 't-w2']) assert.equal(shareOf(s, t, 'verwaltung'), 0, t)
  assert.ok(s.notices?.some((n) => n.code === 'gewerbe.only-no-unit'), 'Warnung fehlt')
})

// Die Position geht ganz auf: Anteile der Mieter und Zeilen des Vermieters ergeben den Betrag, nichts ist negativ.
const itemAddsUp = (s: ReturnType<typeof settle>, itemId: string, cents: number): void => {
  const tenants = s.statements.flatMap((st) => st.rows.filter((r) => r.costItemId === itemId).map((r) => r.shareCents))
  const landlord = s.landlord.rows.filter((r) => r.costItemId === itemId).map((r) => r.shareCents)
  assert.ok([...tenants, ...landlord].every((c) => c >= 0), 'kein negativer Anteil')
  assert.equal([...tenants, ...landlord].reduce((a, c) => a + c, 0), cents)
}
const withShop = (shop: Partial<SnapshotUnit>, c5Item: C5Variant = {}) => {
  const source = caseC({ option: false, c5: true, c5Item })
  return computeSettlement(snapshotOf({ ...source, units: source.units.map((u) => (u.id === 'laden' ? { ...u, ...shop } : u)) }, VAT_CASE_YEAR))
}

test('M1: „nur Gewerbe“ direkt an eine Wohnung trägt der Vermieter, mit Warnung', () => {
  const s = withShop({}, { key: 'direct', directUnitId: 'w1' })
  assert.equal(shareOf(s, 't-w1', 'verwaltung'), 0)
  assert.equal(balanceOf(s, 't-w1'), -5280)
  assert.ok(s.notices.some((n) => n.code === 'gewerbe.only-no-unit'), 'Warnung fehlt')
  itemAddsUp(s, 'verwaltung', 119000)
  // Direkt an den Laden: der ganze Betrag.
  assert.equal(shareOf(withShop({}, { key: 'direct', directUnitId: 'laden' }), 't-laden', 'verwaltung'), 119000)
})

test('M1: „nur Gewerbe“ mit vereinbarten Anteilen 50/50: nur der Anteil des Ladens', () => {
  const s = withShop({}, { key: 'custom', customShares: { laden: 50, w1: 50 } })
  assert.equal(shareOf(s, 't-laden', 'verwaltung'), 59500)
  assert.equal(shareOf(s, 't-w1', 'verwaltung'), 0)
  assert.equal(balanceOf(s, 't-w1'), -5280)
  itemAddsUp(s, 'verwaltung', 119000)
})

test('M2: Umbau Wohnung → Gewerbe zum 01.07.: der Laden trägt 184 von 365 Tagen, Rest beim Vermieter mit Hinweis', () => {
  const s = withShop({ kind: 'wohnung', kindChanges: [{ from: '2025-07-01', kind: 'gewerbe' }] })
  assert.equal(shareOf(s, 't-laden', 'verwaltung'), 59989)
  assert.equal(shareOf(s, 't-w1', 'verwaltung'), 0)
  assert.ok(s.notices.some((n) => n.code === 'gewerbe.only-kind-changed'), 'Hinweis fehlt')
  itemAddsUp(s, 'verwaltung', 119000)
  assert.equal(s.statements.find((st) => st.tenancyId === 't-laden')?.unitKind, 'gewerbe')
})

test('M2: Umbau Gewerbe → Wohnung zum 01.07.: 181 Tage, die Art am Ende ist Wohnung', () => {
  const s = withShop({ kind: 'gewerbe', kindChanges: [{ from: '2025-07-01', kind: 'wohnung' }] })
  assert.equal(shareOf(s, 't-laden', 'verwaltung'), 59011)
  assert.ok(s.notices.some((n) => n.code === 'gewerbe.only-kind-changed'), 'Hinweis fehlt')
  itemAddsUp(s, 'verwaltung', 119000)
  assert.equal(s.statements.find((st) => st.tenancyId === 't-laden')?.unitKind, 'wohnung')
})

test('M2: Art am letzten eigenen Tag des Mietverhältnisses, nicht am Ende des Zeitraums', () => {
  const source = caseC({ option: false })
  const s = computeSettlement(snapshotOf({
    ...source,
    units: source.units.map((u) => (u.id === 'laden' ? { ...u, kind: 'gewerbe' as const, kindChanges: [{ from: '2025-07-01', kind: 'wohnung' as const }] } : u)),
    tenancies: source.tenancies.map((t) => (t.id === 't-laden' ? { ...t, end: '2025-06-30' } : t)),
  }, VAT_CASE_YEAR))
  assert.equal(s.statements.find((st) => st.tenancyId === 't-laden')?.unitKind, 'gewerbe')
})

test('S1: dieselbe Position „nur Gewerbe“ im Vorjahr ist kein Schlüsselwechsel', () => {
  const now = caseC({ option: false, c5: true })
  const before = caseC({ option: false, c5: true, year: VAT_CASE_YEAR - 1 })
  const s = computeSettlement(snapshotOf({ ...now, costItems: [...now.costItems, ...before.costItems.map((c) => ({ ...c, id: `vorjahr-${c.id}` }))] }, VAT_CASE_YEAR))
  assert.deepEqual(s.notices.filter((n) => n.code === 'key.changed-from-previous-year').map((n) => n.text), [])
})

test('M2: Anschreiben nach der Art am Ende: Umbau zum Gewerbe nach Ihrem Vertrag, zurück zur Wohnung § 560 Abs. 4 BGB', () => {
  const letterOf = (s: ReturnType<typeof settle>) => lettersOf(s, {
    settings: { landlordName: 'Max', iban: '', paymentDeadlineDays: 30 }, property: null,
    tenancies: [{ id: 't-laden', end: null, prepayments: [{ from: '2020-01', monthlyCents: 20000 }], correspondenceAddress: '' }],
    installation: {}, propertyTexts: {}, own: {}, asOf: '2026-11-01',
  })['t-laden']?.texts.adjustSuggestion ?? assert.fail('kein Anschreiben')
  assert.match(letterOf(withShop({ kind: 'wohnung', kindChanges: [{ from: '2025-07-01', kind: 'gewerbe' }] })), /nach Ihrem Vertrag/)
  assert.match(letterOf(withShop({ kind: 'gewerbe', kindChanges: [{ from: '2025-07-01', kind: 'wohnung' }] })), /§ 560 Abs\. 4 BGB/)
})

test('S2: Abrechnung nur für Gewerbe trägt nonResidential, gemischt nicht', () => {
  assert.equal(settle().nonResidential, undefined)
  const source = caseC({ option: false })
  const only = computeSettlement(snapshotOf({ ...source, tenancies: source.tenancies.filter((t) => t.id === 't-laden') }, VAT_CASE_YEAR))
  assert.equal(only.nonResidential, true)
})
