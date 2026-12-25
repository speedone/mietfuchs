// Gegenprobe zum Rechenkern (#1338): Der unabhängige Rechner (server/testing/dayByDay.ts) rechnet jede Position Tag für
// Tag aus dem rohen Bestand nach, und `computeSettlement` muss dasselbe ergeben: die genauen Anteile (`onAllocation`)
// bis auf Gleitkommarauschen, die Cent nach der einen Rundungsregel, die Summe je Position genau, dazu die
// Monatsanteile der Vorauszahlung. Über zufällige Bestände mit festem Startwert; mehr Startwerte mit INV_TO.
//
// Der Test zählt, wie oft jeder Schlüssel mit jeder Besonderheit wirklich vorkommt (der Empfänger trägt etwas), und
// scheitert, wenn eine Kombination fehlt: Ein Erzeuger, der eine Lage nie baut, prüft sie auch nicht.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { computeSettlement, type AllocationTrace } from '../src/calc.ts'
import type { Snapshot, SnapshotCostItem, SnapshotEquipment, SnapshotMeter, SnapshotReading, SnapshotTenancy, SnapshotUnit } from '../src/snapshot.ts'
import { calendarYearPeriod, periodsBetween } from '../../shared/period.ts'
import type { BillingPeriod, CostKey } from '../../shared/types.ts'
import { makeRng } from '../testing/taxStock.ts'
import { randomRentStock } from '../testing/rentStock.ts'
import { dayByDay, eachDay, isLandlord, nextDay, prepaymentDayByDay, roundDayByDay, supports, usageOn } from '../testing/dayByDay.ts'

const SEEDS = Number(process.env.INV_TO ?? 300)
const FIRST = Number(process.env.INV_FROM ?? 1)

// ---------- Wächter ----------

test('Der unabhängige Rechner teilt mit dem Kern keine Zeile: kein Laufzeitimport aus server/src oder shared', () => {
  const source = fs.readFileSync(new URL('../testing/dayByDay.ts', import.meta.url), 'utf8')
  // Jede Zeile, die etwas aus einer anderen Datei holt: `import …` und `export … from`.
  const imports = source.split('\n').map((l) => l.trim()).filter((l) => /^import\b/.test(l) || /^export\b.*\bfrom\s*['"]/.test(l))
  assert.ok(imports.length > 0, 'der Wächter findet die Importzeile nicht mehr')
  for (const line of imports) assert.match(line, /^import type /, `nur reine Typimporte sind erlaubt: ${line}`)
  assert.doesNotMatch(source, /\bimport\s*\(|\brequire\s*\(/, 'kein nachgeladener Import')
})

// ---------- Zufallsbestand ----------

const HEATING = 'Heizung und Warmwasser'
const PLANT = 'anlage'
const PERIODS: BillingPeriod[] = [
  calendarYearPeriod(2024), calendarYearPeriod(2025), calendarYearPeriod(2026),
  periodsBetween({ startMonth: 5, changes: [] }, '2025-05-01', '2025-05-01')[0] ?? assert.fail('kein Zeitraum Mai bis April'),
]

type Stock = { snapshot: Snapshot, mainBasis: boolean }

function randomStock(seed: number): Stock {
  const rnd = makeRng(seed * 7919 + 1338)
  const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1))
  const chance = (p: number): boolean => rnd() < p
  const period = PERIODS[seed % PERIODS.length] ?? assert.fail('kein Zeitraum')
  const days = eachDay(period.from, period.to)
  const dayIn = (lo: number, hi: number): string => days[int(lo, hi)] ?? assert.fail('Tag außerhalb')
  // Ein Tag im Zeitraum: oft ein Monatserster oder -letzter, sonst mitten im Monat.
  const cut = (): string => {
    const d = dayIn(20, days.length - 20)
    const r = rnd()
    return r < 0.25 ? `${d.slice(0, 7)}-01` : r < 0.4 ? nextDay(`${nextDay(`${d.slice(0, 7)}-28`, 4).slice(0, 7)}-01`, -1) : d
  }
  const before = `${Number(period.from.slice(0, 4)) - 3}-03-15`
  const units: SnapshotUnit[] = []
  const tenancies: SnapshotTenancy[] = []
  const tenancy = (unitId: string, start: string, end: string | null): void => {
    const persons = int(1, 5)
    const personHistory = [{ from: start, persons }]
    const last = end ?? period.to
    const first = start > period.from ? start : period.from
    if (chance(0.5) && first < last) {
      const span = eachDay(first, last)
      personHistory.push({ from: span[int(1, span.length - 1)] ?? last, persons: int(1, 6) })
    }
    const model = unitId !== 'u0' && chance(0.12) ? (chance(0.5) ? 'flatRate' as const : 'inclusive' as const) : undefined
    tenancies.push({
      id: `t${tenancies.length}-${unitId}`, unitId, tenantName: `Mieter ${tenancies.length}`, persons, personHistory, start, end,
      prepayments: [{ from: start.slice(0, 7), monthlyCents: int(3000, 30000) }, ...(chance(0.4) ? [{ from: cut().slice(0, 7), monthlyCents: int(0, 30000) }] : [])],
      prepaymentOverrides: {}, baseRents: [{ from: start.slice(0, 7), monthlyCents: int(30000, 90000) }],
      ...(model ? { costModel: model, ...(model === 'flatRate' ? { flatRates: [{ from: start.slice(0, 7), monthlyCents: 5000 }] } : {}) } : {}),
    })
  }
  const count = int(3, 5)
  for (let i = 0; i < count; i++) {
    const id = `u${i}`
    const unit: SnapshotUnit = { id, name: `Wohnung ${i}`, areaM2: int(25, 120) + (chance(0.3) ? 0.5 : 0), participates: true, mea: int(40, 300), selfPersons: int(1, 4) }
    // Die erste Wohnung ist immer in der Abrechnung, damit kein Tag ohne Verteilbasis ist.
    const kind = i === 0 ? int(0, 3) : int(0, 10)
    if (kind === 0) tenancy(id, before, null)
    else if (kind === 1) { const e = cut(); tenancy(id, before, e); if (e < period.to) tenancy(id, nextDay(e, chance(0.5) ? 1 : int(2, 50)), null) } // Mieterwechsel, mit und ohne Lücke
    else if (kind === 2) tenancy(id, cut(), null) // Einzug im Zeitraum
    else if (kind === 3) tenancy(id, before, cut()) // Auszug im Zeitraum
    else if (kind === 4) { /* ganz leer */ }
    else if (kind === 5) { unit.participates = false; unit.selfUsed = true }
    else if (kind === 6) { const c = cut(); unit.usageChanges = [{ from: c, usage: 'eigen' }]; tenancy(id, before, nextDay(c, -int(1, 30))) } // vermietet, dann selbst
    else if (kind === 7) { const c = cut(); unit.participates = false; unit.selfUsed = true; unit.usageChanges = [{ from: c, usage: 'vermietet' }]; if (chance(0.8)) tenancy(id, nextDay(c, chance(0.5) ? 0 : int(1, 30)), null) } // selbst, dann vermietet
    else if (kind === 8) { const c = cut(); unit.usageChanges = [{ from: c, usage: 'ausgenommen' }]; tenancy(id, before, nextDay(c, -1)) } // scheidet aus
    else if (kind === 9) { const c = cut(); unit.participates = false; unit.usageChanges = [{ from: c, usage: 'vermietet' }]; tenancy(id, c, null) } // kommt dazu
    else unit.participates = false // ganz außerhalb
    units.push(unit)
  }
  // Mietverhältnisse, die nach dem Zeitraum beginnen oder vorher enden, gibt es im Bestand ebenfalls.
  for (const t of tenancies) if (t.start > period.to) t.start = period.to
  const ids = units.map((u) => u.id)
  const some = <T>(list: readonly T[]): T => list[int(0, list.length - 1)] ?? assert.fail('leere Liste')

  // Zähler: je Wohnung ein Kaltwasserzähler, manchmal einer mit zwei Tarifen; Ablesung am Vortag des Zeitraums und an
  // seinem letzten Tag, dazu Ablesungen im Zeitraum (frei und zum Auszug) und Zählerwechsel. In einem Teil der Bestände
  // fehlt einer bewohnten Wohnung der Zähler, und der Hauptzähler wird zur Basis.
  const meters: SnapshotMeter[] = []
  const readings: SnapshotReading[] = []
  const dayBefore = nextDay(period.from, -1)
  const occupied = (u: SnapshotUnit): boolean => days.some((d) => usageOn(u, d) === 'eigen' || (usageOn(u, d) === 'vermietet' && tenancies.some((t) => t.unitId === u.id && t.start <= d && (t.end === null || d <= t.end))))
  const bare = chance(0.45) ? some(units.filter(occupied)) : null
  let metered = 0
  for (const u of units) {
    if (u === bare) continue
    const id = `z-${u.id}`
    const twoTariffs = chance(0.25)
    meters.push({ id, unitId: u.id, type: 'kaltwasser', name: id, unit: 'm³', ...(twoTariffs ? { twoTariffs: true } : {}) })
    const dates = new Set<string>([period.to])
    if (chance(0.6)) for (let k = int(1, 3); k > 0; k--) dates.add(dayIn(3, days.length - 3))
    for (const t of tenancies) if (t.unitId === u.id && t.end !== null && t.end >= period.from && t.end < period.to && chance(0.6)) dates.add(t.end)
    const sorted = [...dates].sort()
    const replaceOn = chance(0.25) && sorted.length > 1 ? sorted[int(0, sorted.length - 2)] : null
    let value = int(0, 5000) / 10
    const low = (v: number): { lowValue?: number } => (twoTariffs ? { lowValue: Math.round(v * 3) / 10 } : {})
    readings.push({ meterId: id, date: dayBefore, value, ...low(value) })
    for (const date of sorted) {
      // Der erste Zähler hat am Ende immer Verbrauch, sonst gäbe es in manchem Bestand nichts zu verteilen.
      const used = chance(0.15) && !(meters.length === 1 && date === period.to) ? 0 : int(1, 900) / 10
      value = Math.round((value + used) * 10) / 10
      metered += used
      if (date === replaceOn) {
        const start = int(0, 30) / 10
        readings.push({ meterId: id, date, value: start, replacement: true, oldEndValue: value, ...low(start), ...(twoTariffs ? { oldEndLowValue: Math.round(value * 3) / 10 } : {}) })
        value = start
      } else readings.push({ meterId: id, date, value, ...low(value) })
    }
  }
  const main = bare !== null || chance(0.4)
  if (main) {
    meters.push({ id: 'z-haupt', unitId: null, type: 'kaltwasser', name: 'Hauptzähler', unit: 'm³' })
    const end = Math.ceil(metered) + int(5, 300)
    readings.push({ meterId: 'z-haupt', date: dayBefore, value: 1000 }, ...(chance(0.5) ? [{ meterId: 'z-haupt', date: dayIn(30, days.length - 30), value: 1000 + Math.floor(end / 3) }] : []), { meterId: 'z-haupt', date: period.to, value: 1000 + end })
  }

  // Geräte: Rauchwarnmelder je Wohnung, mit Einbau vor und im Zeitraum, Ausbau im Zeitraum, vom Mieter eingebaute.
  const equipment: SnapshotEquipment[] = []
  for (const u of units) {
    for (let k = u.id === 'u0' ? int(1, 2) : int(0, 2); k > 0; k--) {
      const inPeriod = u.id !== 'u0' && chance(0.3)
      const installedOn = inPeriod ? dayIn(5, days.length - 40) : chance(0.2) ? String(Number(period.from.slice(0, 4)) - 2) : before
      equipment.push({
        id: `g${equipment.length}`, unitId: u.id, kind: 'smokeAlarm', label: 'Rauchwarnmelder', quantity: int(1, 4), installedOn,
        removedOn: u.id !== 'u0' && chance(0.2) ? nextDay(inPeriod ? installedOn : period.from, int(1, 30)) : null,
        ownership: chance(0.1) ? 'tenant' : chance(0.2) ? 'rented' : null, responsible: null,
      })
    }
  }
  // Mindestens ein gezähltes Gerät in der ersten Wohnung, sonst hätte der Schlüssel keine Basis.
  for (const e of equipment) if (e.unitId === 'u0') e.ownership = null

  const amount = (): number => int(1, 400000) * (chance(0.08) ? -1 : 1)
  const costItems: SnapshotCostItem[] = []
  const item = (id: string, key: CostKey, over: Partial<SnapshotCostItem> = {}): void => {
    costItems.push({ id, period: period.key, category: 'Gartenpflege', description: id, amountCents: amount(), key, ...over })
  }
  const subset = (): string[] => ['u0', ...ids.slice(1).filter(() => chance(0.5))]
  const shares = (limit: number): Record<string, number> => {
    // Die erste Wohnung hat immer einen Anteil, sonst gäbe es nichts zu verteilen.
    const raw = ids.map((_, k) => int(k === 0 ? 1 : 0, 9))
    const sum = Math.max(1, raw.reduce((a, b) => a + b, 0))
    return Object.fromEntries(ids.map((id, k) => [id, Math.floor(((raw[k] ?? 0) * limit) / sum)]))
  }
  const heating = { category: HEATING, heatingPlantId: PLANT, heatingTarget: 'heating' as const }
  item('flaeche', 'area')
  item('flaeche-teil', 'area', { participantUnitIds: subset() })
  item('einheiten', 'units')
  item('einheiten-teil', 'units', { participantUnitIds: subset() })
  item('personen', 'persons', { category: 'Müllbeseitigung' })
  item('personen-teil', 'persons', { category: 'Müllbeseitigung', participantUnitIds: subset() })
  item('verbrauch', 'meter', { category: 'Wasser/Abwasser', meterType: 'kaltwasser' })
  item('anteile', 'custom', { customShares: shares(chance(0.5) ? 100 : int(40, 99)) })
  // Direkt nie an eine Einheit, die den ganzen Zeitraum außerhalb ist: Die Position hätte keine Verteilbasis.
  const reachable = units.filter((u) => days.some((d) => usageOn(u, d) !== 'ausgenommen')).map((u) => u.id)
  item('direkt', 'direct', { directUnitId: some(reachable) })
  item('direkt-2', 'direct', { directUnitId: some(reachable) })
  item('geraete', 'devices', { category: 'Sonstige Betriebskosten', deviceKind: 'smokeAlarm', keyAgreedTenancyIds: tenancies.map((t) => t.id) })
  item('mea', 'external', { externalBasis: { measure: 'mea', total: 1000, totalCents: 5000000 } })
  item('grad-flaeche', 'area', heating)
  item('grad-einheiten', 'units', heating)
  item('grad-anteile', 'custom', { ...heating, customShares: shares(100) })
  item('grad-direkt', 'direct', { ...heating, directUnitId: some(reachable) })

  const previous = periodsBetween({ startMonth: Number(period.from.slice(5, 7)), changes: [] }, nextDay(period.from, -1), nextDay(period.from, -1))[0] ?? assert.fail('kein Vorzeitraum')
  const snapshot: Snapshot = {
    period, previousPeriod: previous, year: Number(period.from.slice(0, 4)), propertyId: null,
    units, tenancies, costItems, meters, readings, payments: [], closedSettlement: null, equipment,
    heatingPlants: [{ id: PLANT, name: 'Heizung', energy: 'gas', method: 'manual', source: 'building', devicesRemote: 'unknown', devicesInstalledAfter2021: 'unknown', newDevicesInstall: null, units: null, changeSplit: 'degreeDays' }],
  }
  return { snapshot, mainBasis: bare !== null }
}

// ---------- Abdeckung ----------

const VARIANTS = ['Fläche', 'Einheiten', 'Personen', 'Verbrauch', 'Verbrauch mit Ablesung im Zeitraum', 'Verbrauch mit Zählerwechsel', 'Verbrauch mit zwei Tarifen',
  'Verbrauch mit Rest des Hauptzählers', 'Anteile', 'Direkt', 'Geräte', 'Miteigentum', 'Gradtage'] as const
const FEATURES = ['Mieterwechsel', 'Leerstand', 'Eigennutzung', 'Nutzungswechsel', 'Einzug mitten im Monat'] as const
type Variant = typeof VARIANTS[number]
type Feature = typeof FEATURES[number]

function variantsOf(stock: Stock, item: SnapshotCostItem): Variant[] {
  const { snapshot } = stock
  if (item.category === HEATING) return ['Gradtage']
  if (item.key === 'area') return ['Fläche']
  if (item.key === 'units') return ['Einheiten']
  if (item.key === 'persons') return ['Personen']
  if (item.key === 'custom') return ['Anteile']
  if (item.key === 'direct') return ['Direkt']
  if (item.key === 'devices') return ['Geräte']
  if (item.key === 'external') return ['Miteigentum']
  const inside = snapshot.readings.filter((r) => r.meterId !== 'z-haupt' && r.date >= snapshot.period.from && r.date < snapshot.period.to)
  return [
    'Verbrauch',
    ...(inside.some((r) => !r.replacement) ? ['Verbrauch mit Ablesung im Zeitraum' as const] : []),
    ...(inside.some((r) => r.replacement) ? ['Verbrauch mit Zählerwechsel' as const] : []),
    ...(snapshot.meters.some((m) => m.twoTariffs) ? ['Verbrauch mit zwei Tarifen' as const] : []),
    ...(stock.mainBasis ? ['Verbrauch mit Rest des Hauptzählers' as const] : []),
  ]
}

// Welche Besonderheiten an dieser Position wirklich Geld bewegen: gemessen an den Empfängern, die etwas tragen.
function featuresOf(snapshot: Snapshot, item: SnapshotCostItem, exact: ReadonlyMap<string, number>): Feature[] {
  const { period } = snapshot
  const carries = (recipient: string): boolean => Math.abs(exact.get(recipient) ?? 0) > 1e-9
  const relevant = snapshot.units.filter((u) => (item.key === 'direct' ? u.id === item.directUnitId
    : item.key === 'custom' ? (item.customShares?.[u.id] ?? 0) > 0
      : !item.participantUnitIds || item.participantUnitIds.includes(u.id)))
  const paying = snapshot.tenancies.filter((t) => carries(t.id) && relevant.some((u) => u.id === t.unitId))
  const found: Feature[] = []
  if (relevant.some((u) => paying.filter((t) => t.unitId === u.id).length > 1)) found.push('Mieterwechsel')
  if (carries('vacancy')) found.push('Leerstand')
  if (carries('selfUse')) found.push('Eigennutzung')
  if (relevant.some((u) => (u.usageChanges ?? []).some((c) => c.from > period.from && c.from <= period.to)) && (carries('selfUse') || carries('outsideUnit') || item.key !== 'direct')) found.push('Nutzungswechsel')
  if (paying.some((t) => t.start > period.from && t.start.slice(8) !== '01')) found.push('Einzug mitten im Monat')
  return found
}

// ---------- Vergleich ----------

// Gleitkommarauschen: Kern und Rechner zählen dieselbe Summe in verschiedener Reihenfolge zusammen (der Rechner über
// bis zu 366 Tage). Bei Beträgen bis 4.000 € bleibt das weit unter einem Millionstel Cent; die Schranke wächst mit dem Betrag.
const noise = (amountCents: number): number => 1e-6 * Math.max(1, Math.abs(amountCents) / 100)

type Counts = { items: number, lines: number, roundedExactly: number, skipped: number, restFolded: number, coverage: Map<string, number> }

function compare(stock: Stock, seed: number, counts: Counts): void {
  const { snapshot } = stock
  const traces: AllocationTrace[] = []
  const settlement = computeSettlement(snapshot, { onAllocation: (a) => traces.push(a) })
  const check = (item: SnapshotCostItem): void => {
    const where = `Startwert ${seed}, Position ${item.id} (${item.amountCents} ct, ${snapshot.period.from} bis ${snapshot.period.to})`
    if (!supports(snapshot, item)) { counts.skipped++; return }
    const trace = traces.find((t) => t.costItemId === item.id) ?? assert.fail(`${where}: ohne Verteilung`)
    const own = dayByDay(snapshot, item)
    if (own.kind === 'noBasis') {
      assert.ok(trace.forced, `${where}: Der Rechner findet keine Verteilbasis, der Kern verteilt trotzdem: ${JSON.stringify(trace.lines)}`)
      counts.skipped++
      return
    }
    assert.ok(!trace.forced, `${where}: Der Kern verteilt nicht, der Rechner schon: ${JSON.stringify([...own.exact])}`)
    counts.items++
    // Summe je Position: genau der Betrag.
    assert.equal(trace.lines.reduce((a, l) => a + l.cents, 0), item.amountCents, `${where}: Die Cent ergeben nicht den Betrag`)
    // Rohwerte: jeder Empfänger des Kerns und jeder des Rechners, mit demselben genauen Anteil.
    // **Bekannte Abweichung der Spur, nicht der Abrechnung** (#1331, Entwurf des Umbaus: „Leerstand ist, was übrig
    // bleibt“): Ist der Hauptzähler die Basis, nimmt sich sein Rest in der Spur noch einmal seinen Teil vom Leerstand, und
    // der Kern schiebt die Cent erst nach dem Runden zurück (`landlordReasonCents`). Dort werden die beiden Zeilen des
    // Vermieters zusammen verglichen; was die Abrechnung je Grund ausweist, prüft der Block darunter einzeln.
    const REST = 'mainMeterRest'
    const kernel = new Map(trace.lines.map((l) => [l.recipient, { exact: l.exact, cents: l.cents, landlord: l.landlord }]))
    const expectedOf = new Map(own.exact)
    const sameSplit = Math.abs((kernel.get(REST)?.exact ?? 0) - (expectedOf.get(REST) ?? 0)) <= noise(item.amountCents)
    if (!sameSplit) {
      assert.ok(item.key === 'meter' && stock.mainBasis, `${where}: Rest des Hauptzählers ohne Hauptzähler als Basis`)
      counts.restFolded++
      const [r, v] = [kernel.get(REST), kernel.get('vacancy')]
      kernel.set(REST, { exact: (r?.exact ?? 0) + (v?.exact ?? 0), cents: (r?.cents ?? 0) + (v?.cents ?? 0), landlord: true })
      kernel.delete('vacancy')
      expectedOf.set(REST, (expectedOf.get(REST) ?? 0) + (expectedOf.get('vacancy') ?? 0))
      expectedOf.delete('vacancy')
    }
    const rounded = roundDayByDay(item.amountCents, expectedOf)
    for (const recipient of new Set([...expectedOf.keys(), ...kernel.keys()])) {
      const line = kernel.get(recipient)
      const expected = expectedOf.get(recipient) ?? 0
      assert.ok(Math.abs((line?.exact ?? 0) - expected) <= noise(item.amountCents), `${where}: ${recipient} trägt im Kern ${line?.exact ?? 0} ct, Tag für Tag gerechnet ${expected} ct`)
      if (line) assert.equal(line.landlord, !snapshot.tenancies.some((t) => t.id === recipient), `${where}: ${recipient} steht auf der falschen Seite`)
      counts.lines++
      // Cent: nach der einen Rundungsregel derselbe Cent. Liegen zwei Reste gleichauf, entscheidet Rauschen, wer den
      // Restcent bekommt; dann gilt nur, dass die Zeile ihr genauer Wert ab- oder aufgerundet ist.
      const cents = line?.cents ?? 0
      // Dasselbe, wo die Spur Rest und Leerstand anders trennt: Der Kern rundet dann über eine Zeile mehr, und ein Mieter
      // kann einen Cent weniger tragen als nach der Regel (Befund aus #1338: 100 ct, Mieter 413, leere Wohnung 971, Hauptzähler 2.000 m³,
      // selbstgenutzte Wohnung ohne Zähler; genau 20,65 ct, nach der Regel 21, im Kern 20).
      if (rounded.ambiguous || !sameSplit) assert.ok(Math.abs(cents - expected) < 1 + noise(item.amountCents), `${where}: ${recipient} bekommt ${cents} ct bei genau ${expected} ct`)
      else { assert.equal(cents, rounded.cents.get(recipient) ?? 0, `${where}: ${recipient} bekommt den falschen Cent`); counts.roundedExactly++ }
      // Die Abrechnung des Mieters weist genau diese Zeile aus.
      const statement = settlement.statements.find((s) => s.tenancyId === recipient)
      if (!isLandlord(recipient)) assert.equal(statement?.rows.find((r) => r.costItemId === item.id)?.shareCents ?? 0, cents, `${where}: Die Abrechnung von ${recipient} nennt einen anderen Betrag`)
    }
    // Was die Abrechnung beim Vermieter je Grund ausweist: jeder Grund sein genauer Wert, ab- oder aufgerundet (nach dem
    // Zurückschieben oben höchstens einen Cent daneben), zusammen der Rest des Betrags.
    const parts = settlement.landlord.rows.find((r) => r.costItemId === item.id)?.landlordParts ?? []
    for (const reason of new Set([...parts.map((x) => x.reason), ...[...own.exact.keys()].filter(isLandlord)])) {
      const got = parts.filter((x) => x.reason === reason).reduce((a, x) => a + x.cents, 0)
      const slack = sameSplit ? 1 : 2
      assert.ok(Math.abs(got - (own.exact.get(reason) ?? 0)) < slack + noise(item.amountCents), `${where}: Grund ${reason} steht mit ${got} ct in der Abrechnung, Tag für Tag gerechnet ${own.exact.get(reason) ?? 0} ct`)
    }
    assert.equal(parts.reduce((a, x) => a + x.cents, 0), item.amountCents - trace.lines.filter((l) => !l.landlord).reduce((a, l) => a + l.cents, 0), `${where}: Gründe des Vermieters und Mieter ergeben nicht den Betrag`)
    const features = featuresOf(snapshot, item, own.exact)
    for (const v of variantsOf(stock, item)) for (const f of features) counts.coverage.set(`${v} × ${f}`, (counts.coverage.get(`${v} × ${f}`) ?? 0) + 1)
  }
  for (const item of snapshot.costItems) {
    try {
      check(item)
    } catch (error) {
      // Der Bestand erst im Fehlerfall: Ihn bei jeder Prüfung in die Meldung zu schreiben, kostete das Dreifache der Rechnung.
      if (!(error instanceof assert.AssertionError)) throw error
      const own = dayByDay(snapshot, item)
      const trace = traces.find((t) => t.costItemId === item.id)
      assert.fail(`${error.message}\n  Rechner: ${JSON.stringify(own.kind === 'shares' ? [...own.exact] : own.kind)}\n  Kern:    ${JSON.stringify(trace?.lines.map((l) => [l.recipient, l.exact, l.cents]))}\n  Bestand: ${JSON.stringify(snapshot)}`)
    }
  }
  // Monatsanteile der Vorauszahlung je Abrechnung.
  for (const statement of settlement.statements) {
    const t = snapshot.tenancies.find((x) => x.id === statement.tenancyId) ?? assert.fail(`Startwert ${seed}: Abrechnung ohne Mietverhältnis`)
    assert.equal(statement.prepaymentCents, prepaymentDayByDay(t, snapshot.period.from, snapshot.period.to).cents, `Startwert ${seed}: Vorauszahlung von ${t.id} (${t.start} bis ${t.end ?? 'offen'}, ${JSON.stringify(t.prepayments)})`)
  }
}

test('Gegenprobe: Jede Position ergibt im Kern, was Tag für Tag aus dem Bestand herauskommt, für jeden Schlüssel mit jeder Besonderheit', () => {
  const counts: Counts = { items: 0, lines: 0, roundedExactly: 0, skipped: 0, restFolded: 0, coverage: new Map() }
  for (let seed = FIRST; seed <= SEEDS; seed++) compare(randomStock(seed), seed, counts)
  const table = VARIANTS.map((v) => `${v}: ${FEATURES.map((f) => `${f} ${counts.coverage.get(`${v} × ${f}`) ?? 0}`).join(', ')}`).join('\n')
  if (process.env.INV_SHOW) console.log(`${counts.items} Positionen, ${counts.lines} Zeilen, davon ${counts.roundedExactly} auf den Cent bestimmt, ${counts.skipped} ausgelassen, ${counts.restFolded} mit Rest und Leerstand zusammen\n${table}`)
  // Jede Kombination kommt wirklich vor; sonst prüfte der Test sie nur dem Namen nach.
  const missing = VARIANTS.flatMap((v) => FEATURES.map((f) => `${v} × ${f}`)).filter((k) => (counts.coverage.get(k) ?? 0) === 0)
  assert.deepEqual(missing, [], `Diese Kombinationen kommen in ${SEEDS} Beständen nie vor:\n${table}`)
  assert.equal(counts.skipped, 0, 'Der Erzeuger baut nur Positionen, die der Rechner rechnet und die eine Verteilbasis haben')
  assert.ok(counts.roundedExactly > counts.lines * 0.9, `Der Cent ist nur bei ${counts.roundedExactly} von ${counts.lines} Zeilen bestimmt`)
})

// ---------- Vorauszahlung ----------

test('Gegenprobe: Die Vorauszahlung der Abrechnung ist die Summe der Monatsanteile, Tag für Tag gezählt (Staffeln, angebrochene Monate, Heizstaffel)', () => {
  const rnd = makeRng(13380)
  let [checked, partial, steps, heating] = [0, 0, 0, 0]
  for (let i = 0; i < SEEDS; i++) {
    const { tenancy } = randomRentStock(rnd)
    const t: SnapshotTenancy = { ...tenancy, id: 't', unitId: 'w' }
    for (let year = 2019; year <= 2028; year++) {
      const period = calendarYearPeriod(year)
      if (t.start > period.to || (t.end !== null && t.end < period.from)) continue
      const snapshot: Snapshot = {
        period, previousPeriod: calendarYearPeriod(year - 1), year, propertyId: null,
        units: [{ id: 'w', name: 'Wohnung', areaM2: 60, participates: true }], tenancies: [t],
        costItems: [{ id: 'k', period: period.key, category: 'Gartenpflege', description: 'Garten', amountCents: 12000, key: 'area' }],
        meters: [], readings: [], payments: [], closedSettlement: null,
      }
      const statement = computeSettlement(snapshot).statements.find((s) => s.tenancyId === 't') ?? assert.fail(`Fall ${i}, ${year}: keine Abrechnung`)
      const own = prepaymentDayByDay(t, period.from, period.to)
      const where = `Fall ${i}, ${year}: ${JSON.stringify(t)}`
      assert.equal(statement.prepaymentCents, own.cents, where)
      assert.equal(statement.heatingPrepaymentCents ?? 0, own.heatingCents, `Heizstaffel, ${where}`)
      checked++
      if ((t.start > period.from && t.start.slice(8) !== '01') || (t.end !== null && t.end < period.to && nextDay(t.end).slice(8) !== '01')) partial++
      if ((t.prepayments ?? []).some((s) => s.from > period.from.slice(0, 7) && s.from <= period.to.slice(0, 7))) steps++
      if (own.heatingCents > 0) heating++
    }
  }
  assert.ok(checked > SEEDS && partial > 0 && steps > 0 && heating > 0, `geprüft ${checked}, angebrochener Monat ${partial}, Stufe im Jahr ${steps}, Heizstaffel ${heating}`)
})
