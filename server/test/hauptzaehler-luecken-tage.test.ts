// Wasser hinter einem Hauptzähler, wenn Messwerte fehlen (#1469, #1470, #1471): jede Position gegen den unabhängigen Rechner
// (testing/dayByDay.ts), der die Tage ohne Messwert einzeln zählt, über Zufallsbestände (testing/meterGapStock.ts). Mehr Startwerte
// mit INV_TO. Der zweite Test kennt keine Regel: Fehlt ein Tag mehr, darf kein Betrag kippen.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement, type AllocationTrace } from '../src/calc.ts'
import { snapshotFor } from '../src/snapshot.ts'
import { METER_GAP_PROPERTY, meterGapStock } from '../testing/meterGapStock.ts'
import { dayByDay, supports } from '../testing/dayByDay.ts'
import { makeRng } from '../../shared/testing/random.ts'
import { addDays } from '../../shared/time/day.ts'

const SEEDS = Number(process.env.INV_TO ?? 800)

type Stock = ReturnType<typeof meterGapStock>
function run({ source, period }: Stock) {
  const snapshot = snapshotFor(source, METER_GAP_PROPERTY, period)
  const traces: AllocationTrace[] = []
  const settlement = computeSettlement(snapshot, { onAllocation: (t) => traces.push(t) })
  return { snapshot, settlement, of: (id: string) => traces.find((t) => t.costItemId === id) ?? assert.fail('keine Verteilung') }
}

// Derselbe Bestand mit einem zweiten Hauptzähler, der bis zu 130 Tage zugleich läuft (#1545): Der alte endet im Zeitraum, an dessen Ende oder danach.
function withSecondMain(stock: Stock, seed: number): Stock {
  const { source, period } = stock
  const rng = makeRng(seed * 31 + 1545)
  const int = (a: number, b: number): number => a + Math.floor(rng() * (b - a + 1))
  const old = source.readings.filter((r) => r.meterId === 'haupt').sort((a, b) => (a.date < b.date ? -1 : 1))
  const [first, end] = [old[0], old.at(-1)]
  if (!first || !end) return stock
  // Entweder ein Tausch an einem Tag, bei dem End- oder Anfangsstand den falschen Tag trägt: Jeder Zähler zeigt nur, was durch ihn floss. Oder
  // ein zweiter Anschluss, der dazukommt.
  const day = addDays(period.from, int(5, 340))
  const at = (x: string): number => first.value + ((end.value - first.value) * (Date.parse(x) - Date.parse(first.date))) / (Date.parse(end.date) - Date.parse(first.date))
  const add = (id: string, meterId: string, date: string, value: number) => ({ ...first, id, meterId, date, value })
  const [swap, shift] = [rng() < 0.7 && day > first.date && day < end.date, int(0, 200)]
  const [late, early] = rng() < 0.5 ? [addDays(day, shift), day] : [day, addDays(day, -Math.min(shift, 100))]
  const [begin, total] = [swap ? at(day) : 0, swap ? end.value - at(day) : int(20, 400)]
  const stop = swap ? (end.date > early ? end.date : addDays(early, 1)) : rng() < 0.7 ? period.to : addDays(period.to, 200)
  if ((swap ? early : day) >= stop) return stock
  const readings = [...source.readings.filter((r) => !swap || r.meterId !== 'haupt' || r.date < day), ...(swap ? [add('alt-ende', 'haupt', late, begin)] : []),
    ...(swap && rng() < 0.3 ? [add('alt-still', 'haupt', addDays(late, int(1, 60)), begin)] : []), add('neu-1', 'neu', swap ? early : day, 0), add('neu-2', 'neu', stop, total)]
  // Mancher zweite Anschluss maß schon vor dem Zeitraum neben dem ersten; am Ende fehlt ihm nichts, wenige Tage, ein halbes oder das ganze Jahr.
  if (!swap && rng() < 0.5) {
    const [before, stops] = [addDays(period.from, -1), addDays(period.to, -([0, int(1, 20), 180, 400][int(0, 3)] ?? 0))]
    const rows = readings.filter((r) => r.meterId !== 'neu')
    readings.splice(0, readings.length, ...rows, add('alt-0', 'haupt', addDays(before, -900), 0), add('neu-0', 'neu', addDays(before, -800), 0), add('neu-v', 'neu', before, 50), ...(stops > before ? [add('neu-e', 'neu', stops, 50 + total)] : []))
  }
  const main = source.meters.find((m) => m.id === 'haupt')
  return main ? { ...stock, source: { ...source, meters: [...source.meters, { ...main, id: 'neu', name: 'neu' }], readings } } : stock
}

// Dazu ein weiterer Anschluss (#1580), der vor oder nach dem ersten begann; meist misst er bis zum Ende, manchmal fehlen ihm Tage.
function withThirdMain(stock: Stock, seed: number): Stock {
  const made = withSecondMain(stock, seed)
  const { source, period } = made
  const main = source.meters.find((m) => m.id === 'haupt')
  const row = source.readings.find((r) => r.meterId === 'haupt')
  if (!main || !row) return made
  const rng = makeRng(seed * 37 + 1580)
  const int = (a: number, b: number): number => a + Math.floor(rng() * (b - a + 1))
  const before = addDays(period.from, -1)
  const stop = addDays(period.to, rng() < 0.7 ? 0 : -int(1, 60))
  const rows = [[addDays(before, -int(1, 4000)), 0], [before, 500], [stop, 500 + (rng() < 0.2 ? 0 : int(20, 300))]] as const
  return { ...made, source: { ...source, meters: [...source.meters, { ...main, id: 'dritter', name: 'dritter' }], readings: [...source.readings, ...rows.map(([date, value], i) => ({ ...row, id: `dritter-${i}`, meterId: 'dritter', date, value }))] } }
}

for (const [what, change] of [['', (x: Stock) => x], [' mit zweitem Hauptzähler (#1545)', withSecondMain], [' mit drei Hauptzählern (#1580)', withThirdMain]] as const) test(`Hauptzähler und fehlende Messwerte${what}: jede Position wie Tag für Tag gerechnet (#1469, #1470, #1471, #1473, #1474, #1483)`, () => {
  const seen = { compared: 0, split: 0, own: 0, landlord: 0, none: 0, credit: 0 }
  for (let seed = 1; seed <= SEEDS; seed++) {
    const stock = change(meterGapStock(seed), seed)
    const { snapshot, settlement, of } = run(stock)
    const tenants = new Set(snapshot.tenancies.map((t) => t.id))
    for (const item of snapshot.costItems) {
      const trace = of(item.id)
      const own = dayByDay(snapshot, item)
      // Ohne einen einzigen Wohnungszähler verteilt die Abrechnung nichts und sagt es (`meter.no-consumption`).
      if (trace.forced && !snapshot.meters.some((m) => m.unitId !== null)) { seen.none++; continue }
      if (trace.forced || own.kind !== 'shares') {
        assert.ok(trace.forced && own.kind !== 'shares', `Startwert ${seed}, ${item.id}: Nur einer von beiden verteilt`)
        seen.none++
        continue
      }
      seen.compared++
      const has = (r: string): boolean => Math.abs(own.exact.get(r) ?? 0) > 1e-6
      if (has('mainMeterRest') && own.selfRest !== 0) seen.split++
      else if (has('mainMeterRest')) seen.landlord++
      else if (own.selfRest !== 0) seen.own++
      if (item.amountCents < 0) seen.credit++
      for (const recipient of new Set([...own.exact.keys(), ...trace.lines.map((l) => l.recipient)])) {
        // Die Verteilung nennt den Rest des Hauptzählers und den Leerstand zusammen; getrennt stehen sie unten in der Abrechnung.
        if (recipient === 'vacancy' || recipient === 'mainMeterRest' || (own.overlap && !tenants.has(recipient))) continue
        const got = trace.lines.find((l) => l.recipient === recipient)?.exact ?? 0
        assert.ok(Math.abs(got - (own.exact.get(recipient) ?? 0)) < 1e-4, `Startwert ${seed}, ${item.id}: ${recipient} trägt im Kern ${got} ct, Tag für Tag gerechnet ${own.exact.get(recipient) ?? 0} ct\n${JSON.stringify(stock.source.units)}\n${JSON.stringify(stock.source.tenancies.map((t) => [t.id, t.start, t.end]))}\n${JSON.stringify(stock.source.readings.map((r) => [r.meterId, r.date, r.value, r.oldEndValue]))}`)
      }
      const parts = settlement.landlord.rows.find((r) => r.costItemId === item.id)?.landlordParts ?? []
      if (!own.overlap) for (const reason of ['selfUse', 'mainMeterRest', 'vacancy', 'outsideUnit']) {
        const got = parts.find((p) => p.reason === reason)?.cents ?? 0
        assert.ok(Math.abs(got - (own.exact.get(reason) ?? 0)) < 2, `Startwert ${seed}, ${item.id}: ${reason} steht mit ${got} ct in der Abrechnung, Tag für Tag gerechnet ${own.exact.get(reason) ?? 0} ct`)
      }
    }
  }
  for (const [what, n] of Object.entries(seen)) assert.ok(n > (what === 'none' ? 0 : SEEDS / 30), `${what}: ${JSON.stringify(seen)}`)
})

test('Fehlt im Zähler einer Wohnung ein Tag mehr, ändert sich neben einer eigenen Wohnung ohne Zähler kein Betrag um mehr als einige Tage (#1469)', () => {
  let compared = 0
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { source, period } = meterGapStock(seed)
    // Eine eigene Wohnung ohne Zähler ist immer dabei: Der Hauptzähler ist dann mit und ohne den Tag die Basis.
    const base = { ...source, units: [...source.units, { id: 'y', propertyId: METER_GAP_PROPERTY, name: 'y', areaM2: 60, participates: false, selfUsed: true, selfPersons: 1, kind: 'wohnung' } as (typeof source.units)[number]] }
    const before = run({ source: base, period })
    for (const m of source.meters.filter((x) => x.unitId !== null)) {
      const own = source.readings.filter((r) => r.meterId === m.id).sort((a, b) => (a.date < b.date ? -1 : 1))
      const [first, second] = own
      if (!first || !second || second.date <= addDays(first.date, 21)) continue
      // Ob er einen anderen ablöst, entscheidet eine Grenze von 14 Tagen (#1471); daneben kippt der Betrag mit Absicht.
      if (source.meters.some((x) => x.id === `${m.id}-still`)) continue
      const after = run({ source: { ...base, readings: source.readings.map((r) => (r === first ? { ...r, date: addDays(first.date, 1) } : r)) }, period })
      const [a, b] = [before.of('wasser'), after.of('wasser')]
      if (a.forced || b.forced) continue
      // Zeigt der Hauptzähler weniger als die übrigen, widersprechen sich die Ablesungen; ob er gilt, hängt dann an einem Tag.
      if ([before, after].some((x) => x.settlement.notices.some((n) => n.code === 'meter.sub-exceeds-main'))) continue
      const amount = Math.abs(source.costItems[0]?.amountCents ?? 0)
      // Sitzt ein Boiler hinter dem Zähler, zählt an dem Tag der Warmwasserzähler (#1473): Es gilt der kürzeste Abschnitt der Einheit.
      const boiler = source.units.some((u) => u.id === m.unitId && u.noConnection?.includes('warmwasser'))
      const length = Math.min(...source.meters.filter((x) => (boiler ? x.unitId === m.unitId : x === m)).flatMap((x) => {
        const dates = source.readings.filter((r) => r.meterId === x.id).map((r) => Date.parse(r.date)).sort((p, q) => p - q)
        return dates.slice(1).map((d, i) => (d - (dates[i] ?? d)) / 86400000)
      }))
      for (const recipient of new Set([...a.lines, ...b.lines].map((l) => l.recipient))) {
        const [x, y] = [a, b].map((t) => t.lines.find((l) => l.recipient === recipient)?.exact ?? 0) as [number, number]
        assert.ok(Math.abs(x - y) <= (4 * amount) / Math.min(365, length), `Startwert ${seed}, Zähler ${m.id} ab ${first.date} oder einen Tag später: ${recipient} ${x} oder ${y} ct`)
      }
      compared++
    }
  }
  assert.ok(compared > SEEDS, `${compared} Vergleiche`)
})

test('Ein gewählter Empfänger des Rests bekommt ihn auch, wenn dem Hauptzähler Tage fehlen: wie Tag für Tag gerechnet (#1483)', () => {
  const seen = { full: 0, short: 0 }
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { source, period } = meterGapStock(seed)
    const key = (['landlord', 'area', 'units', 'meter'] as const)[seed % 4] ?? 'landlord'
    const s = run({ source: { ...source, costItems: source.costItems.slice(0, 1).map((c) => ({ ...c, meterRest: { referenceMeterId: null, behindMeterIds: null, key, unitIds: null, subMeters: [] } })) }, period })
    const [item, trace] = [s.snapshot.costItems[0] ?? assert.fail(), s.of('wasser')]
    if (!supports(s.snapshot, item) || trace.forced) continue
    const own = dayByDay(s.snapshot, item)
    // Zeigen die Wohnungszähler mehr als der Hauptzähler, gibt es keinen Rest zu verteilen.
    if (own.kind !== 'shares' || s.settlement.notices.some((n) => n.code === 'meter.sub-exceeds-main')) continue
    for (const t of s.snapshot.tenancies) {
      const got = trace.lines.find((l) => l.recipient === t.id)?.exact ?? 0
      assert.ok(Math.abs(got - (own.exact.get(t.id) ?? 0)) < 1e-4, `Startwert ${seed}, Rest ${key}: ${t.id} trägt im Kern ${got} ct, Tag für Tag gerechnet ${own.exact.get(t.id) ?? 0} ct`)
    }
    seen[s.settlement.notices.some((n) => n.code === 'meter.main-partial') ? 'short' : 'full']++
  }
  assert.ok(seen.short > SEEDS / 40 && seen.full > SEEDS / 40, JSON.stringify(seen))
})

test('Ein doppelt erfasstes Mietverhältnis in einem Zimmer ändert den Betrag einer unbeteiligten Wohnung nicht (#1495)', () => {
  const seen = { compared: 0, outside: 0 }
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { source, period } = meterGapStock(seed)
    const rooms = source.units.filter((u) => u.parentUnitId)
    // Nach Personen teilen sich die Zimmer neu, ein weiterer Mieter ändert dann auch den Teil außerhalb.
    if (rooms.length === 0) continue
    const base = { ...source, costItems: source.costItems.slice(0, 1).map((c) => ({ ...c, roomSplit: 'area' as const, meterRest: { referenceMeterId: null, behindMeterIds: null, key: 'meter' as const, unitIds: null, subMeters: [] } })) }
    for (const room of rooms) {
      const twin = source.tenancies.find((t) => t.unitId === room.id)
      if (!twin) continue
      const [a, b] = [run({ source: base, period }), run({ source: { ...base, tenancies: [...source.tenancies, { ...twin, id: 'doppelt' }] }, period })]
      for (const l of a.of('wasser').lines.filter((x) => source.tenancies.some((t) => t.id === x.recipient && t.unitId !== room.id))) {
        const got = b.of('wasser').lines.find((x) => x.recipient === l.recipient)?.exact ?? 0
        assert.ok(Math.abs(got - l.exact) < 1e-4, `Startwert ${seed}, ${room.id} doppelt: ${l.recipient} ${got} statt ${l.exact} ct`)
        seen.compared++
        if (a.snapshot.units.some((u) => u.id === room.id && u.usageChanges?.length)) seen.outside++
      }
    }
  }
  assert.ok(seen.compared > SEEDS / 20 && seen.outside > SEEDS / 80, JSON.stringify(seen))
})

test('Jede Position nach den Zählern, auch mit Überschneidungen in Zimmern: wie Tag für Tag gerechnet (#1495)', () => {
  let overlaps = 0
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { source, period } = meterGapStock(seed)
    if (!source.units.some((u) => u.parentUnitId)) continue
    const s = run({ source: { ...source, costItems: source.costItems.slice(0, 1).map((c) => ({ ...c, meterRest: { referenceMeterId: null, behindMeterIds: null, key: 'meter', unitIds: null, subMeters: [] } })) }, period })
    const [item, trace] = [s.snapshot.costItems[0] ?? assert.fail(), s.of('wasser')]
    if (!supports(s.snapshot, item) || trace.forced) continue
    const own = dayByDay(s.snapshot, item)
    if (own.kind !== 'shares' || s.settlement.notices.some((n) => n.code === 'meter.sub-exceeds-main')) continue
    for (const t of s.snapshot.tenancies) {
      const got = trace.lines.find((l) => l.recipient === t.id)?.exact ?? 0
      assert.ok(Math.abs(got - (own.exact.get(t.id) ?? 0)) < 1e-4, `Startwert ${seed}: ${t.id} trägt im Kern ${got} ct, Tag für Tag gerechnet ${own.exact.get(t.id) ?? 0} ct`)
    }
    if (own.overlap) overlaps++
  }
  assert.ok(overlaps > SEEDS / 200, `${overlaps}`)
})

test('Ablesungen nach dem Zeitraum ändern keinen Betrag, wenn der Stand am letzten Tag da ist (#1471)', () => {
  let compared = 0
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { source, period } = meterGapStock(seed)
    // Bei jedem dritten kommt kurz vor dem Ende ein zweiter Hauptzähler dazu.
    const second = seed % 3 === 0 && source.meters.some((m) => m.id === 'haupt')
    const base = !second ? source : { ...source, meters: [...source.meters, ...source.meters.filter((m) => m.id === 'haupt').map((m) => ({ ...m, id: 'haupt2' }))],
      readings: [...source.readings, ...[addDays(period.to, -(seed % 20) - 1), period.to].map((date, i) => ({ id: `h2${i}`, meterId: 'haupt2', date, value: i } as (typeof source.readings)[number]))] }
    const more = base.readings.filter((r) => r.date === period.to && !base.readings.some((x) => x.meterId === r.meterId && x.date > period.to)).map((r, i) => ({ ...r, id: `n${i}`, date: addDays(period.to, 200), value: r.value + 70, replacement: false }))
    if (more.length === 0) continue
    const [a, b] = [run({ source: base, period }), run({ source: { ...base, readings: [...base.readings, ...more] }, period })]
    for (const item of source.costItems) assert.deepEqual(b.of(item.id).lines, a.of(item.id).lines, `Startwert ${seed}, ${item.id}`)
    compared++
  }
  assert.ok(compared > SEEDS / 2, `${compared}`)
})

test('„Wie bisher“ ausdrücklich gewählt, ergibt auch mit fehlenden Messwerten dieselben Beträge wie ohne Angabe (#1371, #1469, #1471)', () => {
  let compared = 0
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { source, period } = meterGapStock(seed)
    if (!source.meters.some((m) => m.unitId !== null)) continue
    const chosen = { ...source, costItems: source.costItems.map((c) => (c.id === 'wasser' ? { ...c, meterRest: { referenceMeterId: null, behindMeterIds: null, key: 'standard' as const, unitIds: null, subMeters: [] } } : c)) }
    const [a, b] = [run({ source, period }), run({ source: chosen, period })].map((x) => ({ lines: x.of('wasser').lines.map((l) => [l.recipient, l.cents]), self: x.settlement.selfUsedShareCents, parts: x.settlement.landlord.rows.map((r) => r.landlordParts) }))
    // Zeigt kein Wohnungszähler Verbrauch oder wohnt niemand im Haus, bleibt der Betrag beidemal ganz beim Vermieter, nur der Grund heißt
    // anders.
    const nobody = (x: typeof a): boolean => x?.lines.every(([recipient, cents]) => cents === 0 || ['vacancy', 'mainMeterRest'].includes(String(recipient))) === true
    if (nobody(a) && nobody(b)) continue
    assert.deepEqual(b, a, `Startwert ${seed}`)
    compared++
  }
  assert.ok(compared > SEEDS / 2, `${compared} Vergleiche`)
})
