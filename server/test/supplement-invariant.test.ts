// Nachberechnung (#1021) über Zufallsbestände mit festem Startwert: Fehlen beim Abschluss Rechnungen vorbehaltener
// Kostenarten (Position fehlt oder hat noch einen anderen Betrag), gilt nach einer oder zwei Nachberechnungen je Mieter
//
//   Saldo der Abrechnung + Nachberechnungen = Saldo der Abrechnung, die von Anfang an vollständig gewesen wäre,
//
// auf den Cent. **Bewusst nicht** gilt das
// - nach Ablauf der Frist: Eine Erhöhung wird dann nicht gefordert (§ 556 Abs. 3 Satz 3 BGB); geprüft als Ungleichung,
//   der Mieter steht nie schlechter als vollständig abgerechnet, und kein Betrag steigt über die Abrechnung;
// - für Änderungen außerhalb der vorbehaltenen Kostenarten (Vorauszahlungen, andere Kosten, ein anderer Mieterwechsel): Der Rest
//   der Abrechnung ist endgültig. Geprüft mit geänderter Vorauszahlung: Die Nachberechnung bleibt dieselbe. Ein Mieter, der
//   erst nach dem Abschluss dazukommt oder wegfällt, hat keine Abrechnung, die sich fortschreiben ließe.
// Startwerte über INV_FROM/INV_TO.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement } from '../src/calc.ts'
import { snapshotFor } from '../src/snapshot.ts'
import { sameService, supplementBalances, supplementOf } from '../src/supplement.ts'
import { lettersOf } from '../../shared/letter.ts'
import { RESERVABLE_CATEGORIES } from '../../shared/reservation.ts'
import type { BillingPeriod, CostItem, SupplementPreview, SupplementStand } from '../../shared/types.ts'
import { randomTaxStock, TAX_STOCK_PROPERTY, type TaxSource } from '../testing/taxStock.ts'
import { makeRng } from '../../shared/testing/random.ts'
import { INTEGRATION_PROPERTY, integrationStock } from '../testing/integration013.ts'
import { CALENDAR_RULES, calendarYearPeriod } from '../../shared/period.ts'
import { notAgreedCentStock } from '../testing/kernelStocks.ts'

const FROM = Number(process.env.INV_FROM ?? 1)
const TO = Number(process.env.INV_TO ?? 60)
type Computed = ReturnType<typeof computeSettlement>
const DEADLINE = '2030-12-31'

function supplement(frozen: unknown, earlier: SupplementStand[], current: Computed, categories: string[], over: Partial<Parameters<typeof supplementOf>[0]> = {}): SupplementPreview {
  const letters = lettersOf(current, { settings: { landlordName: 'V', iban: '', paymentDeadlineDays: 30 }, property: null, tenancies: [], installation: {}, propertyTexts: {}, own: {}, asOf: '2030-01-01' })
  const r = supplementOf({ frozen, earlier, current, letters, categories, title: 'T', period: 'P', deadline: DEADLINE, today: '2030-01-01', receivedOn: null, claimLate: false, heatingItems: [], sentAtOf: () => '2029-01-01', ...over })
  return typeof r === 'string' ? assert.fail(r) : r
}

function* cases(): Generator<{ where: string; source: TaxSource; property: string; period: BillingPeriod; categories: string[]; rnd: () => number }> {
  for (let seed = FROM; seed <= TO; seed++) {
    // Startwert so gewählt, dass die seltene Lage „geänderter Abzug“ oft genug vorkommt (unten, `mixed`)
    const rnd = makeRng(seed * 6151 + 3)
    const a = randomTaxStock(makeRng(seed * 7919))
    const b = integrationStock(seed, CALENDAR_RULES)
    for (const [name, source, periods, property] of [['Steuer', a.source, a.periods, TAX_STOCK_PROPERTY], ['Integration', b.source as TaxSource, b.periods, INTEGRATION_PROPERTY]] as const) {
      for (const period of periods) {
        const present = [...new Set(source.costItems.filter((c) => c.propertyId === property && c.period === period.key && RESERVABLE_CATEGORIES.includes(c.category)).map((c) => c.category))]
        if (present.length === 0) continue
        if (computeSettlement(snapshotFor(source, property, period)).statements.length === 0) continue
        const first = present[Math.floor(rnd() * present.length)] ?? assert.fail()
        const categories = present.filter((c) => c === first || rnd() < 0.3)
        yield { where: `${name}, Startwert ${seed}, ${period.key}, ${categories.join('+')}`, source, property, period, categories, rnd }
      }
    }
  }
}
// Der Bestand vor dem Eingang der Rechnungen: Positionen der Kostenarten fehlen, sind niedriger oder höher geschätzt.
const incomplete = (source: TaxSource, property: string, period: BillingPeriod, categories: string[], rnd: () => number): TaxSource => ({
  ...source,
  costItems: source.costItems.flatMap((c: CostItem) => {
    if (c.propertyId !== property || c.period !== period.key || !categories.includes(c.category)) return [c]
    const r = rnd()
    return r < 0.4 ? [] : r < 0.9 ? [{ ...c, amountCents: Math.round(c.amountCents * (0.5 + r)) }] : [c]
  }),
})
const balances = (s: Computed) => new Map(s.statements.map((x) => [x.tenancyId, x.balanceCents]))

test('Abrechnung + Nachberechnungen = vollständige Abrechnung, auf den Cent', () => {
  let changed = 0
  let two = 0
  let skipped = 0
  for (const { where, source, property, period, categories, rnd } of cases()) {
    const full = computeSettlement(snapshotFor(source, property, period))
    const early = incomplete(source, property, period, categories, rnd)
    const original = computeSettlement(snapshotFor(early, property, period))
    const frozen = { ...original, reservations: categories }
    // Eine Kostenart kann in andere hineinwirken (Betriebsstrom der Heizung aus dem Allgemeinstrom); dann ist auch die
    // andere vorzubehalten, und die Vorschau warnt.
    const others = (s: Computed) => JSON.stringify(s.statements.map((x) => [x.tenancyId, x.prepaymentCents, x.rows.filter((r) => !categories.includes(r.category)).map((r) => [r.costItemId, r.shareCents])]))
    if (others(full) !== others(original)) { skipped++; continue }
    const stands: SupplementStand[] = []
    if (rnd() < 0.5) {
      two++
      const half = computeSettlement(snapshotFor(incomplete(source, property, period, categories, rnd), property, period))
      if (others(half) === others(original)) stands.push(supplement(frozen, stands, half, categories).stand)
    }
    const last = supplement(frozen, stands, full, categories)
    assert.ok(!last.notes.some((n) => n.includes('andere')), where)
    stands.push(last.stand)
    const sums = supplementBalances(stands)
    for (const [id, cents] of balances(original)) {
      assert.equal(cents + (sums.get(id) ?? 0), balances(full).get(id), `${where}, ${id}`)
      if ((sums.get(id) ?? 0) !== 0) changed++
    }
  }
  assert.ok(changed > 150 && two > 20, `zu wenige Fälle: ${changed} mit Unterschied, ${two} mit zwei Nachberechnungen, ${skipped} übergangen`)
})

test('Mehrere Positionen mit „nicht vereinbart“, abgeschlossen vor #1547: Ein Cent je Position ergibt keine Nachberechnung', () => {
  const stock = notAgreedCentStock()
  const [item] = stock.costItems
  const period = calendarYearPeriod(2025)
  for (const count of [1, 2, 4]) {
    const source = { ...stock, costItems: Array.from({ length: count }, (_, i) => ({ ...item, id: `p${i}` })) } as unknown as TaxSource
    const current = computeSettlement(snapshotFor(source, 'h', period))
    const category = item?.category ?? ''
    // Der Stand davor: dieselben Kosten, der Anteil an `off` Positionen um `by` Cent anders.
    const frozen = (off: number, by: number) => ({
      reservations: [category], statements: current.statements.map((s) => ({
        ...s, rows: s.rows.map((r, i) => (i < off ? { ...r, shareCents: r.shareCents + by } : r)), totalShareCents: s.totalShareCents + Math.min(off, s.rows.length) * by, balanceCents: s.balanceCents - Math.min(off, s.rows.length) * by,
      })),
    })
    const due = (off: number, by: number) => supplement(frozen(off, by), [], current, [category]).stand.statements.map((s) => s.balanceCents).filter((c) => c !== 0)
    assert.ok(current.statements.some((s) => s.rows.length === count))
    assert.deepEqual([due(count, -1), due(count, 1)], [[], []], `${count} Positionen`)
    assert.equal(due(1, -2).length, 1, 'zwei Cent an einer Position sind kein Runden')
  }
})

test('Nach Ablauf der Frist: keine Position der Abrechnung steigt, der Mieter steht nie schlechter; trotzdem gefordert gilt die Gleichung', () => {
  let held = 0
  let mixed = 0
  for (const { where, source, property, period, categories, rnd } of cases()) {
    // Manche Position ist gelöscht und neu erfasst: dieselben Kosten unter einer neuen Kennung
    const renewed = { ...source, costItems: source.costItems.map((c) => (c.propertyId === property && c.period === period.key && categories.includes(c.category) && c.heatingPlantId === undefined && rnd() < 0.4 ? { ...c, id: `${c.id}-neu` } : c)) }
    const full = computeSettlement(snapshotFor(renewed, property, period))
    const original = computeSettlement(snapshotFor(incomplete(source, property, period, categories, rnd), property, period))
    const frozen = { ...original, reservations: categories }
    const late = supplement(frozen, [], full, categories, { today: '2031-01-01', heatingItems: renewed.costItems })
    const claimed = supplement(frozen, [], full, categories, { today: '2031-01-01', claimLate: true })
    const timely = supplement(frozen, [], full, categories)
    assert.deepEqual(claimed.stand.statements, timely.stand.statements, where)
    assert.equal(late.lateCents, claimed.lateCents, where)
    for (const st of late.stand.statements) {
      assert.ok(st.balanceCents >= 0, `${where}: Nachzahlung nach der Frist`)
      const free = timely.stand.statements.find((x) => x.tenancyId === st.tenancyId) ?? assert.fail()
      assert.equal(st.balanceCents - (st.withheld?.cents ?? 0), free.balanceCents, where)
      // BGH VIII ZR 190/06, Rn. 13: Ohne Zuordnung zahlt der Mieter in keiner Einzelposition mehr als abgerechnet, auch in keiner
      // neuen, und jede gesunkene steht ihm ganz zu.
      const was = new Map(original.statements.find((x) => x.tenancyId === st.tenancyId)?.rows.map((r) => [r.costItemId, r.shareCents]))
      for (const r of st.rows) assert.ok(r.nowCents <= Math.max(0, was.get(r.costItemId) ?? 0) || r.differenceCents <= 0, `${where}: ${r.costItemId} steigt nach der Frist`)
      // Ein Abzug (Endbestand im Vorrat) zählt mit dem Brennstoff: Er macht aus dessen Erhöhung kein Guthaben und senkt keins
      // unter den Unterschied beider zusammen (Beispiele von Hand in supplement-heizung.test.ts).
      const deducted = (r: { costItemId: string }) => /^(co2|gmodg):|^stock:.*:out$/.test(r.costItemId)
      const fall = (rows: typeof free.rows) => 0 - rows.reduce((a, r) => a + Math.min(0, r.differenceCents), 0)
      if (free.rows.every((r) => !deducted(r) || r.differenceCents === 0)) assert.equal(st.balanceCents, fall(free.rows), `${where}: Guthaben gekürzt`)
      else {
        mixed++
        const costs = free.rows.filter((r) => !deducted(r))
        const off = free.rows.filter(deducted)
        const least = Math.max(free.balanceCents, fall(costs) - off.reduce((a, r) => a + Math.max(0, r.differenceCents) + Math.abs(r.beforeCents), 0))
        assert.ok(st.balanceCents >= least && st.balanceCents <= Math.max(free.balanceCents, fall(costs)), `${where}: Guthaben ${st.balanceCents} aus ${JSON.stringify(free.rows.map((r) => [r.costItemId, r.differenceCents]))}`)
      }
      if (st.withheld) held++
    }
  }
  assert.ok(held > 60, `zu wenige zurückgehaltene Erhöhungen (${held})`)
  assert.ok(mixed > 5, `zu wenige Fälle mit geändertem Abzug (${mixed})`)
})

test('Eine geänderte Vorauszahlung ändert die Nachberechnung nicht, die Vorschau weist darauf hin', () => {
  let warned = 0
  for (const { where, source, property, period, categories, rnd } of cases()) {
    const original = computeSettlement(snapshotFor(incomplete(source, property, period, categories, rnd), property, period))
    const frozen = { ...original, reservations: categories }
    const full = computeSettlement(snapshotFor(source, property, period))
    const other = { ...full, statements: full.statements.map((s) => ({ ...s, prepaymentCents: s.prepaymentCents + 1200, balanceCents: s.balanceCents + 1200 })) }
    const a = supplement(frozen, [], full, categories)
    const b = supplement(frozen, [], other, categories)
    assert.deepEqual(b.stand.statements, a.stand.statements, where)
    if (b.notes.some((n) => n.includes('Vorauszahlungen'))) warned++
    else assert.equal(b.stand.statements.length, 0, where)
  }
  assert.ok(warned > 50)
})

test('Nach der Frist (BGH VIII ZR 190/06, Rn. 13): kein Verrechnen zweier Bescheide derselben Kostenart, Schätzung gegen Rechnung nur mit Zuordnung', () => {
  const source = integrationStock(1, CALENDAR_RULES).source as TaxSource
  const period = integrationStock(1, CALENDAR_RULES).periods[0] ?? assert.fail()
  const base = source.costItems.find((c) => c.propertyId === INTEGRATION_PROPERTY && c.period === period.key && RESERVABLE_CATEGORIES.includes(c.category)) ?? assert.fail()
  const rest = source.costItems.filter((c) => c.category !== base.category)
  const at = (items: [string, number][]) => computeSettlement(snapshotFor({ ...source, costItems: [...rest, ...items.map(([id, amountCents]) => ({ ...base, id, amountCents }))] }, INTEGRATION_PROPERTY, period))
  const run = (before: [string, number][], now: [string, number][], replaces: Record<string, string> = {}) => supplement({ ...at(before), reservations: [base.category] }, [], at(now), [base.category], { today: '2031-01-01', replaces })
  const total = (p: SupplementPreview, f: (s: SupplementStand['statements'][number]) => number) => p.stand.statements.reduce((a, s) => a + f(s), 0)
  const share = (cents: number) => total(run([['x', cents]], [['x', 0]]), (s) => s.balanceCents)
  // Eine steigt, die andere sinkt: Nur die Senkung zählt
  const two = run([['x', 50000], ['y', 50000]], [['x', 60000], ['y', 40000]])
  assert.equal(total(two, (s) => s.balanceCents), share(50000) - share(40000))
  assert.ok(total(two, (s) => s.withheld?.cents ?? 0) > 0)
  // Die geschätzte Position ist durch die Rechnung ersetzt, vom Vermieter so zugeordnet: Unterschied der beiden
  const same = { neu: 'x' }
  assert.equal(total(run([['x', 50000]], [['neu', 60000]], same), (s) => s.balanceCents), 0)
  assert.equal(total(run([['x', 50000]], [['neu', 40000]], same), (s) => s.balanceCents), share(50000) - share(40000))
  // Ohne Zuordnung volles Guthaben, die neue Position bleibt zurück
  assert.equal(total(run([['x', 50000]], [['neu', 40000]]), (s) => s.balanceCents), share(50000))
})

test('Vorschlag nur bei passender Bezeichnung, nie allein wegen der Kostenart', () => {
  const cases: [string, string, string, boolean][] = [
    ['Gebäudeversicherung geschätzt', 'Gebäudeversicherung 2025', 'Sach- und Haftpflichtversicherung', true],
    ['Gebäudeversicherung', 'Gebäudeversicherung Musterversicherer', 'Sach- und Haftpflichtversicherung', true],
    ['Gebäudeversicherung (doppelt)', 'Haftpflicht', 'Sach- und Haftpflichtversicherung', false],
    ['Haftpflichtversicherung', 'Haftpflichtversicherung Öltank', 'Sach- und Haftpflichtversicherung', false],
    ['Grundsteuer (Schätzung)', 'Grundsteuer B 2025', 'Grundsteuer', true],
    ['Schätzung', 'Bescheid', 'Müllabfuhr', false],
    ['', '', 'Müllabfuhr', false],
  ]
  for (const [old, now, category, fits] of cases) assert.equal(sameService({ category, description: old }, { category, description: now }), fits, `${old} / ${now}`)
})
