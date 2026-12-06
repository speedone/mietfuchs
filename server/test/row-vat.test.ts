// Zeilenfabrik und Umsatzsteuer je Quelle (#316, Umbau nach S1-6e): die Bausteine aus server/src/rowVat.ts für sich.
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import {
  adoptLedger, createVatLedger, deriveVat, expectVat, itemVat, linkVat, makeRow, makeSyntheticItem, sourceKey, traceOf,
  type RowDraft, type VatSource,
} from '../src/rowVat.ts'
import type { SnapshotCostItem } from '../src/snapshot.ts'
import { scan } from '../testing/sourceScan.ts'
import { HEATING_CATEGORY } from '../../shared/heating.ts'
import { calendarYearPeriod } from '../../shared/period.ts'

const P = calendarYearPeriod(2025).key

const draft = (over: Partial<RowDraft> = {}): RowDraft => ({
  costItemId: 'p', category: 'Müllabfuhr', description: 'Müll', totalCents: 10000, keyLabel: 'Fläche', shareCents: 5000, labor35aCents: 0, steps: [], ...over,
})
const src: VatSource = { kind: 'costItem', id: 'p' }

test('makeRow: bekannte Steuer als Feld, bei „always“ auch 0, bei „nonZero“ nur ≠ 0', () => {
  const ledger = createVatLedger()
  const at = { ledger, source: src, side: 'tenant' as const, tenancyId: 't', show: 'always' as const }
  assert.equal(makeRow(draft(), { kind: 'known', cents: 0 }, at).inputVatCents, 0)
  assert.equal(makeRow(draft(), { kind: 'known', cents: 0 }, { ...at, show: 'nonZero' }).inputVatCents, undefined)
  assert.equal('inputVatCents' in makeRow(draft(), { kind: 'known', cents: 0 }, { ...at, show: 'nonZero' }), false)
  assert.equal(makeRow(draft(), { kind: 'derived', cents: -12, from: [] }, { ...at, show: 'nonZero' }).inputVatCents, -12)
  assert.deepEqual(ledger.rows.get(sourceKey(src))?.map((r) => r.cents), [0, 0, 0, -12])
})

test('makeRow: das Feld steht vor dem genannten Schlüssel, sonst am Ende (Reihenfolge wie bisher)', () => {
  const ledger = createVatLedger()
  const row = makeRow(draft(), { kind: 'known', cents: 7 }, { ledger, source: src, side: 'tenant', tenancyId: 't', show: 'always', before: 'steps' })
  assert.deepEqual(Object.keys(row).slice(-2), ['inputVatCents', 'steps'])
  const end = makeRow(draft(), { kind: 'known', cents: 7 }, { ledger, source: src, side: 'tenant', tenancyId: 't', show: 'always' })
  assert.equal(Object.keys(end).at(-1), 'inputVatCents')
})

test('makeRow: „keine“ und „unbekannt“ schreiben kein Feld; „unbekannt“ steht als Lücke im Ledger, nie still 0', () => {
  const ledger = createVatLedger()
  const at = { ledger, source: src, side: 'tenant' as const, tenancyId: 't', show: 'always' as const }
  const none = makeRow(draft(), { kind: 'none' }, at)
  const gap = { subject: { kind: 'costItem' as const, id: 'p' }, label: 'Müll', fix: 'item' as const }
  const unknown = makeRow(draft(), { kind: 'unknown', gap }, at)
  assert.equal('inputVatCents' in none, false)
  assert.equal('inputVatCents' in unknown, false)
  assert.equal(ledger.gaps.get(unknown), gap)
  assert.equal(ledger.gaps.has(none), false)
  assert.deepEqual(ledger.rows.get(sourceKey(src))?.map((r) => r.cents), [0, null])
  assert.equal(traceOf(ledger).find((t) => t.source === sourceKey(src))?.gap, true)
})

test('itemVat: die eine Regel „unbekannt“ (Angabe, „keine“ ohne Angabe, synthetisch aus dem Ledger)', () => {
  const ledger = createVatLedger()
  const subject = { kind: 'costItem' as const, id: 'x' }
  const base = { id: 'x', description: 'X', key: 'area' as const }
  assert.deepEqual(itemVat({ ...base, category: 'Müllabfuhr', inputVatCents: 19 }, ledger, subject), { kind: 'known', cents: 19 })
  assert.deepEqual(itemVat({ ...base, category: 'Grundsteuer' }, ledger, subject), { kind: 'none' })
  assert.deepEqual(itemVat({ ...base, category: 'Hauswart', key: 'external' as const }, ledger, subject), { kind: 'none' })
  assert.equal(itemVat({ ...base, category: 'Müllabfuhr' }, ledger, subject).kind, 'unknown')
  // Synthetische Position mit Steuer 0 trägt kein Feld, ist aber bekannt.
  const tpl = { id: 'r', period: '2025', category: HEATING_CATEGORY, description: 'Öl', amountCents: 1000, key: 'area', inputVatCents: 190, labor35aCents: 5 } as unknown as SnapshotCostItem
  const zero = makeSyntheticItem(tpl, { id: 'stock:hp:2025:in', period: P, amountCents: 100, description: 'aus dem Vorrat' }, { kind: 'known', cents: 0 }, ledger)
  assert.equal('inputVatCents' in zero, false)
  assert.equal('labor35aCents' in zero, false)
  assert.deepEqual(itemVat(zero, ledger, subject), { kind: 'known', cents: 0 })
  const gap = { subject: { kind: 'heatingCosts' as const, id: 'hp' }, label: 'im Vorrat', fix: 'stock' as const }
  const lost = makeSyntheticItem(tpl, { id: 'stock:hp:2025:out', period: P, amountCents: -100, description: 'im Vorrat' }, { kind: 'unknown', gap }, ledger)
  assert.equal('inputVatCents' in lost, false)
  assert.deepEqual(itemVat(lost, ledger, subject), { kind: 'unknown', gap })
  const known = makeSyntheticItem(tpl, { id: 'fuel:d:P:Q:r', period: P, amountCents: 400, description: 'Anteil' }, { kind: 'derived', cents: 76, from: [] }, ledger)
  assert.equal(known.inputVatCents, 76)
  assert.equal(ledger.expected.get('synthetic:fuel:d:P:Q:r'), 76)
})

test('deriveVat: unbekannt gewinnt, „keine“ zählt als 0', () => {
  const gap = { subject: undefined, label: 'CO₂', fix: 'plant' as const }
  const from: VatSource[] = [{ kind: 'pot', key: 'co2:hp:2025' }]
  assert.deepEqual(deriveVat([{ kind: 'known', cents: 10 }, { kind: 'unknown', gap }], (c) => -c[0], from), { kind: 'unknown', gap })
  assert.deepEqual(deriveVat([{ kind: 'known', cents: 10 }, { kind: 'none' }], (c) => -(c[0] + c[1]), from), { kind: 'derived', cents: -10, from })
})

test('Spur: Teilquellen zählen mit ihrer Erwartung; Weg b hält die Spuren der Teilabrechnung getrennt', () => {
  const ledger = createVatLedger()
  const carry: VatSource = { kind: 'carry', key: 'fuel:d:P:Q' }
  const child: VatSource = { kind: 'synthetic', id: 'fuel:d:P:Q:r' }
  expectVat(ledger, carry, 0)
  expectVat(ledger, child, -76)
  linkVat(ledger, carry, child)
  makeRow(draft({ costItemId: 'fuel:d:P:Q' }), { kind: 'derived', cents: 76, from: [child] }, { ledger, source: carry, side: 'landlord', tenancyId: null, show: 'nonZero' })
  const t = traceOf(ledger).find((x) => x.source === sourceKey(carry)) ?? assert.fail('keine Spur')
  assert.equal(t.expected, 0)
  assert.equal(t.rows.reduce((a, r) => a + (r.cents ?? 0), 0) + t.parts.reduce((a, p) => a + (p.expected ?? 0), 0), 0)
  assert.equal(t.gap, false)
  const into = createVatLedger()
  const gapRow = makeRow(draft(), { kind: 'unknown', gap: { subject: undefined, label: 'x', fix: 'item' } }, { ledger, source: src, side: 'tenant', tenancyId: 't', show: 'always' })
  adoptLedger(into, ledger)
  assert.equal(into.adopted.has(gapRow), true)
  assert.equal(into.gaps.has(gapRow), true)
  assert.equal(into.expected.get(`${sourceKey(carry)}@part`), 0)
  assert.equal(into.expected.has(sourceKey(carry)), false)
})

// Wächter (Umbau nach S1-6e): Eine Zeile einer Abrechnung entsteht in calc.ts nur über `makeRow`. `landlordRows`,
// `fuelCounterRows` und `fuelSynthetic` sind gebrandet, das prüft der Übersetzer; `Statement.rows` ist Teil des gemeinsamen
// Typs und lässt sich nicht billig branden, deshalb sucht dieser Wächter `….rows.push({` und `: SettlementRow = {`.
// Erlaubt sind nur die Stellen dieser Liste; sie wird kürzer, bis nur bleibt, was keine Zeile einer Abrechnung ist.
const ALLOWED_PUSH: Record<string, number> = {
  'cutOf.rows': 1, //  Kürzung nach § 12 HeizkostenV, keine Zeile einer Abrechnung
  'st.rows': 1, //     CO₂-Erstattung (bis Commit 6)
}
const ALLOWED_LITERAL = 1 // Abzugszeile des CO₂-Topfs (bis Commit 6)

test('Wächter: Zeilen einer Abrechnung entstehen in calc.ts nur über makeRow', () => {
  const { code } = scan(readFileSync(new URL('../src/calc.ts', import.meta.url), 'utf8'))
  const pushes = new Map<string, number>()
  for (const m of code.matchAll(/([\w.]+\.rows)\.push\(\s*\{/gi)) pushes.set(m[1] ?? '', (pushes.get(m[1] ?? '') ?? 0) + 1)
  assert.deepEqual(Object.fromEntries(pushes), ALLOWED_PUSH)
  assert.equal([...code.matchAll(/:\s*SettlementRow\s*=\s*\{/g)].length, ALLOWED_LITERAL)
})
