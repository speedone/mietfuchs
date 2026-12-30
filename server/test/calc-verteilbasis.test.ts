// Verteilbasis erweitern (#94): Teilnehmer, Schlüssel „laut Gemeinschaftsabrechnung“ und
// Einzelbeträge je Mietverhältnis, mit Handrechnung.
//
// Gebaut wird unmittelbar ein Schnappschuss und keine db.json: Die alte Datei kennt diese Angaben
// nicht (LegacyCostItem in store.ts).

import { calendarPeriod } from '../../shared/period.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement, taxReport, type ComputedSettlement } from '../src/calc.ts'
import { snapshotOf, type SnapshotCostItem, type SnapshotEquipment, type SnapshotSource, type SnapshotTenancy, type SnapshotUnit } from '../src/snapshot.ts'
import { assertLandlordParts } from '../testing/landlordParts.ts'
import { makeRng } from '../../shared/testing/random.ts'

const tenancy = (id: string, unitId: string, start = '2025-01-01', end: string | null = null): SnapshotTenancy => ({
  id, unitId, tenantName: id, persons: 1, personHistory: [{ from: start, persons: 1 }], start, end,
  prepayments: [], prepaymentOverrides: {}, baseRents: [],
})
const unit = (id: string, over: Partial<SnapshotUnit> = {}): SnapshotUnit => ({ id, name: id, areaM2: 50, participates: true, ...over })
// Gartenpflege statt „Sonstige Betriebskosten“: Dort fragt seit #258 ein Hinweis, ob der Mietvertrag die Position nennt,
// und die Tests hier zählen die Meldungen der Verteilbasis.
const item = (over: Partial<SnapshotCostItem> & Pick<SnapshotCostItem, 'key'>): SnapshotCostItem => ({
  id: 'k', period: calendarPeriod(2025), category: 'Gartenpflege', description: 'Probe', amountCents: 100000, ...over,
})
const source = (over: Partial<SnapshotSource>): SnapshotSource => ({
  units: [], tenancies: [], costItems: [], meters: [], readings: [], payments: [], closedSettlements: [], ...over,
})
// Die Ausstattung für den Schlüssel nach Geräten (#801) trägt der Schnappschuss, nicht der Bestand ohne Objekt.
type WithDevices = SnapshotSource & { equipment?: SnapshotEquipment[] }
const settle = (s: WithDevices): ComputedSettlement => computeSettlement({ ...snapshotOf(s, 2025), ...(s.equipment ? { equipment: s.equipment } : {}) })
const shareOf = (s: ComputedSettlement, tenancyId: string): number =>
  s.statements.find((st) => st.tenancyId === tenancyId)?.totalShareCents ?? 0
const rowOf = (s: ComputedSettlement, tenancyId: string) => s.statements.find((st) => st.tenancyId === tenancyId)?.rows[0]

// ---------- Teilnehmer ----------

test('Teilnehmer: der Aufzug von Haus A verteilt nur auf Haus A', () => {
  const s = settle(source({
    units: [unit('a1'), unit('a2'), unit('b1', { areaM2: 100 })],
    tenancies: [tenancy('t-a1', 'a1'), tenancy('t-a2', 'a2'), tenancy('t-b1', 'b1')],
    costItems: [item({ key: 'area', participantUnitIds: ['a1', 'a2'] })],
  }))
  assert.deepEqual([shareOf(s, 't-a1'), shareOf(s, 't-a2'), shareOf(s, 't-b1')], [50000, 50000, 0])
  assert.equal(s.landlord.totalCents, 0)
  assert.equal(rowOf(s, 't-a1')?.basisText, '50 von 100 m²')
  assert.deepEqual(s.warnings, [])
})

test('Teilnehmer: eine selbstgenutzte Wohnung, die nicht teilnimmt, trägt keinen Eigenanteil', () => {
  const s = settle(source({
    units: [unit('eigen', { participates: false, selfUsed: true }), unit('m')],
    tenancies: [tenancy('t-m', 'm')],
    costItems: [item({ key: 'area', participantUnitIds: ['m'] })],
  }))
  assert.equal(shareOf(s, 't-m'), 100000)
  assert.equal(s.selfUsedShareCents, 0)
})

test('Teilnehmer: beim Verbrauch zählen nur die Zähler der Teilnehmer', () => {
  const s = settle(source({
    units: [unit('x'), unit('y')],
    tenancies: [tenancy('t-x', 'x'), tenancy('t-y', 'y')],
    meters: [{ id: 'mx', unitId: 'x', type: 'kaltwasser' }, { id: 'my', unitId: 'y', type: 'kaltwasser' }],
    readings: [
      { meterId: 'mx', date: '2024-12-31', value: 0 }, { meterId: 'mx', date: '2025-12-31', value: 30 },
      { meterId: 'my', date: '2024-12-31', value: 0 }, { meterId: 'my', date: '2025-12-31', value: 70 },
    ],
    costItems: [item({ key: 'meter', meterType: 'kaltwasser', participantUnitIds: ['x'] })],
  }))
  assert.deepEqual([shareOf(s, 't-x'), shareOf(s, 't-y')], [100000, 0])
})

test('Teilnehmer: eine leere Liste verteilt nichts und sagt es', () => {
  const s = settle(source({
    units: [unit('a')],
    tenancies: [tenancy('t-a', 'a')],
    costItems: [item({ key: 'units', participantUnitIds: [] })],
  }))
  assert.equal(shareOf(s, 't-a'), 0)
  assert.equal(s.landlord.totalCents, 100000)
  assert.equal(s.warnings.length, 1)
  assert.match(s.warnings[0] ?? '', /Probe.*keine Wohnung nimmt teil/)
})

// ---------- Laut Gemeinschaftsabrechnung ----------

const weg = { measure: 'mea' as const, total: 10000, totalCents: 5000000 }

test('Gemeinschaft: eine Eigentumswohnung, ganzjährig vermietet, bekommt ihren Anteil ganz', () => {
  const s = settle(source({
    units: [unit('w', { mea: 124 })],
    tenancies: [tenancy('t', 'w')],
    costItems: [item({ key: 'external', amountCents: 62000, externalBasis: weg })],
  }))
  assert.equal(shareOf(s, 't'), 62000)
  assert.equal(rowOf(s, 't')?.basisText, '124 von 10.000 MEA · Kosten der Gemeinschaft 50.000,00 €')
  assert.deepEqual(s.warnings, [])
})

test('Gemeinschaft: Mieterwechsel zur Jahresmitte teilt tagesanteilig, centgenau', () => {
  const s = settle(source({
    units: [unit('w', { mea: 124 })],
    tenancies: [tenancy('t1', 'w', '2025-01-01', '2025-06-30'), tenancy('t2', 'w', '2025-07-01')],
    costItems: [item({ key: 'external', amountCents: 62000, externalBasis: weg })],
  }))
  // 62.000 × 181/365 = 30.745,2 und × 184/365 = 31.254,8
  assert.deepEqual([shareOf(s, 't1'), shareOf(s, 't2')], [30745, 31255])
  assert.equal(s.landlord.totalCents, 0)
  assert.match(rowOf(s, 't1')?.basisText ?? '', /· 181\/365 Tage$/)
})

test('Gemeinschaft: Leerstand trägt der Vermieter', () => {
  const s = settle(source({
    units: [unit('w', { mea: 124 })],
    tenancies: [tenancy('t2', 'w', '2025-07-01')],
    costItems: [item({ key: 'external', amountCents: 62000, externalBasis: weg })],
  }))
  assert.equal(shareOf(s, 't2'), 31255)
  assert.equal(s.landlord.totalCents, 30745)
})

test('Gemeinschaft: zwei Wohnungen derselben Anlage teilen nach ihren MEA', () => {
  const s = settle(source({
    units: [unit('w1', { mea: 100 }), unit('w2', { mea: 300 })],
    tenancies: [tenancy('t1', 'w1'), tenancy('t2', 'w2')],
    costItems: [item({ key: 'external', amountCents: 40000, externalBasis: { measure: 'mea', total: 10000, totalCents: 1000000 } })],
  }))
  assert.deepEqual([shareOf(s, 't1'), shareOf(s, 't2')], [10000, 30000])
  assert.deepEqual(s.warnings, [])
})

test('Gemeinschaft: passt der Betrag nicht zur Gesamtsumme, gibt es eine Warnung, gezahlt ist trotzdem der Betrag', () => {
  const s = settle(source({
    units: [unit('w', { mea: 124 })],
    tenancies: [tenancy('t', 'w')],
    costItems: [item({ key: 'external', amountCents: 70000, externalBasis: weg })],
  }))
  assert.equal(shareOf(s, 't'), 70000)
  assert.equal(s.warnings.length, 1)
  assert.match(s.warnings[0] ?? '', /700,00 €/)
  assert.match(s.warnings[0] ?? '', /620,00 €/)
})

test('Gemeinschaft: nach Fläche und nach Einheiten', () => {
  const nachFlaeche = settle(source({
    units: [unit('w', { areaM2: 62 })],
    tenancies: [tenancy('t', 'w')],
    costItems: [item({ key: 'external', amountCents: 5000, externalBasis: { measure: 'area', total: 1240, totalCents: 100000 } })],
  }))
  assert.equal(rowOf(nachFlaeche, 't')?.basisText, '62 von 1.240 m² · Kosten der Gemeinschaft 1.000,00 €')
  assert.deepEqual(nachFlaeche.warnings, [])
  const nachEinheiten = settle(source({
    units: [unit('w')],
    tenancies: [tenancy('t', 'w')],
    costItems: [item({ key: 'external', amountCents: 2500, externalBasis: { measure: 'units', total: 40, totalCents: 100000 } })],
  }))
  assert.equal(rowOf(nachEinheiten, 't')?.basisText, '1 von 40 Einheiten · Kosten der Gemeinschaft 1.000,00 €')
})

test('Gemeinschaft: ohne Miteigentumsanteile oder ohne Angaben geht der Betrag an den Vermieter', () => {
  const ohneMea = settle(source({
    units: [unit('w')],
    tenancies: [tenancy('t', 'w')],
    costItems: [item({ key: 'external', amountCents: 62000, externalBasis: weg })],
  }))
  assert.equal(ohneMea.landlord.totalCents, 62000)
  assert.match(ohneMea.warnings[0] ?? '', /Miteigentumsanteile/)
  const ohneAngaben = settle(source({
    units: [unit('w', { mea: 124 })],
    tenancies: [tenancy('t', 'w')],
    costItems: [item({ key: 'external', amountCents: 62000 })],
  }))
  assert.equal(ohneAngaben.landlord.totalCents, 62000)
  assert.match(ohneAngaben.warnings[0] ?? '', /Gemeinschaft/)
})

// ---------- Einzelbeträge je Mietverhältnis ----------

test('Einzelbeträge: der Messdienst teilt beim Nutzerwechsel selbst, der Rest bleibt beim Vermieter', () => {
  const s = settle(source({
    units: [unit('w'), unit('leer', { participates: true })],
    tenancies: [tenancy('t1', 'w', '2025-01-01', '2025-06-30'), tenancy('t2', 'w', '2025-07-01')],
    costItems: [item({ key: 'amounts', amountCents: 80000, tenancyAmounts: { t1: 30000, t2: 40000 } })],
  }))
  assert.deepEqual([shareOf(s, 't1'), shareOf(s, 't2')], [30000, 40000])
  assert.equal(s.landlord.totalCents, 10000)
  assert.equal(rowOf(s, 't1')?.basisText, 'laut Einzelabrechnung')
  assert.deepEqual(s.warnings, [])
})

test('Einzelbeträge: mehr als die Rechnung wird nicht verteilt', () => {
  const s = settle(source({
    units: [unit('w')],
    tenancies: [tenancy('t', 'w')],
    costItems: [item({ key: 'amounts', amountCents: 10000, tenancyAmounts: { t: 12000 } })],
  }))
  assert.equal(shareOf(s, 't'), 0)
  assert.equal(s.landlord.totalCents, 10000)
  assert.match(s.warnings[0] ?? '', /120,00 €.*100,00 €|übersteig/)
})

test('Einzelbeträge: wer im Jahr wohnte und keinen Betrag hat, wird genannt', () => {
  const s = settle(source({
    units: [unit('w'), unit('v')],
    tenancies: [tenancy('t', 'w'), tenancy('vergessen', 'v')],
    costItems: [item({ key: 'amounts', amountCents: 10000, tenancyAmounts: { t: 6000 } })],
  }))
  assert.equal(shareOf(s, 't'), 6000)
  assert.equal(s.warnings.length, 1)
  assert.match(s.warnings[0] ?? '', /vergessen/)
})

test('Einzelbeträge: ein Betrag für ein Mietverhältnis, das nicht im Jahr lag, entfällt mit Warnung', () => {
  const s = settle(source({
    units: [unit('w')],
    tenancies: [tenancy('t', 'w', '2025-01-01'), tenancy('alt', 'w', '2020-01-01', '2024-12-31')],
    costItems: [item({ key: 'amounts', amountCents: 10000, tenancyAmounts: { t: 6000, alt: 1000, 'gibt-es-nicht': 500 } })],
  }))
  assert.equal(shareOf(s, 't'), 6000)
  assert.equal(s.landlord.totalCents, 4000)
  assert.equal(s.warnings.length, 1)
  assert.match(s.warnings[0] ?? '', /2 Einzelbeträge über 15,00 € .* entfallen/)
})

test('Einzelbeträge: der §35a-Lohnanteil folgt den Beträgen', () => {
  const s = settle(source({
    units: [unit('w')],
    tenancies: [tenancy('t1', 'w', '2025-01-01', '2025-06-30'), tenancy('t2', 'w', '2025-07-01')],
    costItems: [item({ key: 'amounts', amountCents: 80000, labor35aCents: 8000, tenancyAmounts: { t1: 30000, t2: 40000 } })],
  }))
  assert.deepEqual([rowOf(s, 't1')?.labor35aCents, rowOf(s, 't2')?.labor35aCents], [3000, 4000])
})

// ---------- Invarianten über zufällige Bestände mit den neuen Angaben ----------
// Dieselben Zusagen wie in calc.test.ts, jetzt mit Teilnehmern (auch leeren), Angaben einer
// Gemeinschaft (auch unpassenden) und Einzelbeträgen (auch zu großen, verwaisten, fehlenden).

type Rng = () => number

function randomSource(rnd: Rng): WithDevices {
  const pick = <T>(arr: readonly T[]): T => {
    const x = arr[Math.floor(rnd() * arr.length)]
    if (x === undefined) throw new Error('leere Auswahl')
    return x
  }
  const units: SnapshotUnit[] = []
  for (let i = 0; i < 1 + Math.floor(rnd() * 4); i++) {
    const usage = pick(['vermietet', 'vermietet', 'eigen', 'ausgenommen'] as const)
    units.push({
      id: `u${i}`, name: `W${i}`, areaM2: rnd() < 0.15 ? 0 : Math.round(rnd() * 120),
      participates: usage === 'vermietet', selfUsed: usage === 'eigen',
      selfPersons: usage === 'eigen' ? Math.floor(rnd() * 3) : undefined,
      mea: rnd() < 0.2 ? undefined : Math.round(rnd() * 300),
    })
  }
  const tenancies: SnapshotTenancy[] = []
  for (const u of units) {
    if (rnd() < 0.25) continue
    const start = rnd() < 0.3 ? `2025-0${1 + Math.floor(rnd() * 9)}-01` : '2020-01-01'
    const end = rnd() < 0.3 ? `2025-${String(1 + Math.floor(rnd() * 12)).padStart(2, '0')}-28` : null
    tenancies.push(tenancy(`t${tenancies.length}`, u.id, start, end))
  }
  const costItems: SnapshotCostItem[] = []
  for (let i = 0; i < 1 + Math.floor(rnd() * 5); i++) {
    const key = pick(['area', 'units', 'persons', 'external', 'amounts'] as const)
    const base = 1 + Math.floor(rnd() * 300000)
    // Gutschriften außer bei Einzelbeträgen, und auch Heizung (Integrationsdurchsicht Geld)
    const amountCents = key !== 'amounts' && rnd() < 0.15 ? -base : base
    const category = rnd() < 0.3 ? 'Heizung und Warmwasser' : 'Sonstige Betriebskosten'
    const c: SnapshotCostItem = { id: `c${i}`, period: calendarPeriod(2025), category, description: `P${i}`, amountCents, key }
    const r = rnd()
    if (r < 0.2) c.participantUnitIds = []
    else if (r < 0.6) c.participantUnitIds = units.filter(() => rnd() < 0.5).map((u) => u.id)
    if (key === 'external' && rnd() < 0.9) {
      c.externalBasis = { measure: pick(['mea', 'area', 'units'] as const), total: 1 + Math.floor(rnd() * 10000), totalCents: Math.floor(rnd() * 5000000) }
    }
    if (key === 'amounts') {
      const given: Record<string, number> = {}
      for (const t of [...tenancies, tenancy('verwaist', 'weg')]) if (rnd() < 0.7) given[t.id] = Math.floor(rnd() * base * 0.8)
      c.tenancyAmounts = given
    }
    if (rnd() < 0.3) c.labor35aCents = Math.floor(rnd() * amountCents)
    costItems.push(c)
  }
  // #801: Positionen nach Anzahl der Geräte mit eigenem Zufallsstrom, damit alle übrigen Fälle dieselben bleiben. Geräte
  // auch nur zeitweise eingebaut, gemietet, vom Mieter eingebaut, am Haus; auch eine Position ohne Geräte (Fehler).
  const dev = makeRng(costItems.reduce((a, c) => a + Math.abs(c.amountCents), 801))
  const equipment: SnapshotEquipment[] = []
  for (const u of [...units.map((x) => x.id), null]) {
    for (let k = 0; k < Math.floor(dev() * 3); k++) {
      const month = String(1 + Math.floor(dev() * 12)).padStart(2, '0')
      equipment.push({
        id: `g${equipment.length}`, unitId: u, kind: 'smokeAlarm', label: 'Rauchwarnmelder', quantity: 1 + Math.floor(dev() * 4),
        installedOn: dev() < 0.3 ? `2025-${month}-15` : dev() < 0.5 ? '2025' : '2019', removedOn: dev() < 0.2 ? `2025-${month}` : null,
        ownership: dev() < 0.1 ? 'tenant' : dev() < 0.2 ? 'rented' : null, responsible: null,
      })
    }
  }
  // Zusätzliche Positionen statt umgeschriebener (Durchsicht K4): Die übrigen Schlüssel behalten ihre Fälle.
  const extra = Math.floor(dev() * 3)
  for (let k = 0; k < extra; k++) {
    const c = item({ id: `geraete${k}`, category: 'Sonstige Betriebskosten', amountCents: (1 + Math.floor(dev() * 200000)) * (dev() < 0.1 ? -1 : 1), key: 'devices', deviceKind: 'smokeAlarm' })
    if (dev() < 0.3) c.participantUnitIds = units.filter(() => dev() < 0.6).map((u) => u.id)
    if (dev() < 0.5) c.keyAgreedTenancyIds = tenancies.filter(() => dev() < 0.5).map((t) => t.id)
    costItems.push(c)
  }
  return { ...source({ units, tenancies, costItems }), ...(equipment.length > 0 ? { equipment } : {}) }
}

// Vorher „kein Anteil ist negativ“ und „Eigenanteil ≤ Vermieteranteil“ über die Summe. Mit
// Gutschriften im Generator gilt: Ein Anteil hat das Vorzeichen seiner Position (oder ist 0), und
// der Eigenanteil steckt je Position im Vermieteranteil, mit gleichem Vorzeichen
// (Integrationsdurchsicht Geld).
test('Invariante (#94): Mieteranteile + Vermieteranteil ergeben die Gesamtkosten, Vorzeichen wie die Position', () => {
  const rnd = makeRng(94)
  for (let i = 0; i < 500; i++) {
    const src = randomSource(rnd)
    const s = settle(src)
    const mieter = s.statements.reduce((a, st) => a + st.totalShareCents, 0)
    assert.equal(mieter + s.landlord.totalCents, s.totalCostsCents, `Fall ${i}\n${JSON.stringify(src)}`)
    const sign = new Map(src.costItems.map((c) => [c.id, Math.sign(c.amountCents)]))
    const ok = (id: string, cents: number) => cents === 0 || Math.sign(cents) === sign.get(id)
    for (const st of s.statements) {
      for (const row of st.rows) {
        assert.ok(ok(row.costItemId, row.shareCents), `Fall ${i}: Anteil ${row.shareCents} gegen das Vorzeichen der Position`)
        assert.ok((row.labor35aCents ?? 0) <= Math.max(0, row.shareCents), `Fall ${i}: §35a über dem Anteil`)
      }
    }
    for (const row of s.landlord.rows) assert.ok(ok(row.costItemId, row.shareCents), `Fall ${i}: Vermieteranteil ${row.shareCents} gegen das Vorzeichen\n${JSON.stringify(src)}`)
    // Die Zerlegung des Vermieteranteils in seine Gründe (#142) geht auf.
    assertLandlordParts(s, src.tenancies.length, `Fall ${i}`)
    let sum = 0
    for (const c of src.costItems) {
      const one = settle({ ...src, costItems: [c] })
      const landlord = one.landlord.rows.reduce((a, r) => a + r.shareCents, 0)
      sum += one.selfUsedShareCents
      assert.ok(one.selfUsedShareCents === 0 || Math.sign(one.selfUsedShareCents) === Math.sign(landlord), `Fall ${i}, ${c.id}: Eigenanteil gegen das Vorzeichen`)
      assert.ok(Math.abs(one.selfUsedShareCents) <= Math.abs(landlord), `Fall ${i}, ${c.id}: Eigenanteil über dem Vermieteranteil\n${JSON.stringify(src)}`)
    }
    assert.equal(s.selfUsedShareCents, sum, `Fall ${i}: Eigenanteil ≠ Summe je Position`)
  }
})

// Teilweise Eigennutzung (#163) mit Teilnehmern: Eine Gebäudeposition „Nicht umlagefähig“ teilt nach
// der Fläche der Teilnehmer auf, eine umlagefähige übernimmt den Eigenanteil der Abrechnung.
test('Invariante (#163): Steuer mit Teilnehmern - privat + abziehbar = Betrag, privat aus Abrechnung oder Fläche der Teilnehmer', () => {
  const rnd = makeRng(163094)
  let mitRest = 0
  let nebenAussen = 0
  for (let i = 0; i < 400; i++) {
    const src = randomSource(rnd)
    for (const c of src.costItems) if (rnd() < 0.4) c.category = 'Nicht umlagefähig'
    const snapshot = { ...snapshotOf(src, 2025), ...(src.equipment ? { equipment: src.equipment } : {}) }
    const r = taxReport(snapshot)
    const s = computeSettlement(snapshot)
    const fall = `Fall ${i}\n${JSON.stringify(src)}`
    for (const x of r.expenses.items) {
      assert.equal(x.privateCents + x.deductibleCents, x.amountCents, fall)
      assert.ok(Math.abs(x.privateCents) <= Math.abs(x.amountCents), fall)
      const c = src.costItems.find((k) => k.id === x.costItemId)
      if (!c) return assert.fail(`${fall}: Position ${x.costItemId} fehlt`)
      if (x.allocation === 'area') {
        const betroffen = src.units.filter((u) => !c.participantUnitIds || c.participantUnitIds.includes(u.id))
        // Ohne jede eingetragene Fläche zählen beim Schlüssel alle Einheiten gleich (#1502).
        const ohneFlaeche = x.settlementPrivateCents !== null && c.key !== 'area' && c.key !== 'custom' && !betroffen.some((u) => u.areaM2 > 0)
        const gross = (u: { areaM2: number }): number => (ohneFlaeche ? 1 : u.areaM2 || 0)
        const flaeche = betroffen.reduce((a, u) => a + gross(u), 0)
        const eigene = betroffen.filter((u) => u.selfUsed && !u.participates)
        const eigen = eigene.reduce((a, u) => a + gross(u), 0)
        // Neben einer Einheit außerhalb geht erst deren Teil nach Fläche, der Rest im Verhältnis der Abrechnung; fehlt ein vereinbarter Anteil oder den eigenen Wohnungen der Miteigentumsanteil, zählen sie nach Fläche.
        const aussen = betroffen.filter((u) => !u.selfUsed && !u.participates).reduce((a, u) => a + gross(u), 0)
        const ohneAnteil = (c.key === 'custom' && !betroffen.every((u) => Object.hasOwn(c.customShares ?? {}, u.id))) || (c.externalBasis?.measure === 'mea' && !eigene.some((u) => (u.mea ?? 0) > 0))
        // Fehlt der Miteigentumsanteil nur manchen Einheiten: Beispiele in steuer-verteilung-kern.test.ts, Summe in invariant-steuer-vergabe.test.ts
        if (c.externalBasis?.measure === 'mea' && !ohneAnteil && !betroffen.every((u) => (u.mea ?? 0) > 0)) continue
        const nachSchluessel = x.settlementPrivateCents !== null && !ohneAnteil
        // Tage, an denen niemand ein Gerät hat, gehen neben der Einheit außerhalb nach Fläche an die übrigen (Beispiele in steuer-verteilung-kern.test.ts)
        const ohneGeraet = (s.landlord.rows.find((row) => row.costItemId === x.costItemId)?.landlordParts ?? []).some((p) => p.reason === 'noDevices' && p.cents !== 0)
        if (nachSchluessel && (ohneGeraet || (c.key === 'devices' && x.settlementPrivateCents === 0))) continue
        if (nachSchluessel && c.key !== 'area') nebenAussen += 1
        const roh = flaeche === 0 ? 0 : nachSchluessel ? ((x.settlementPrivateCents ?? 0) * (flaeche - aussen)) / flaeche : (c.amountCents * eigen) / flaeche
        assert.ok(Math.abs(x.privateCents - roh) <= (nachSchluessel ? 1.5 : 0.5), `${fall}: ${x.privateCents} gegen ${roh}`)
      }
    }
    const ausAbrechnung = r.expenses.items.filter((x) => x.category !== 'Nicht umlagefähig' && x.allocation !== 'area' && x.allocation !== 'unsplittable')
    const verglichen = r.expenses.items.reduce((a, x) => a + (x.settlementPrivateCents ?? 0), 0)
    // Bei Einzelbeträgen kommt für eine eigene Wohnung ohne Betrag hinzu, was die Beträge offen lassen (#1493): nie mehr als der Rest in der Abrechnung.
    const offen = ausAbrechnung.reduce((a, x) => {
      const zeile = s.landlord.rows.find((row) => row.costItemId === x.costItemId)
      const teil = (reason: string): number => (zeile?.landlordParts ?? []).filter((p) => p.reason === reason).reduce((b, p) => b + p.cents, 0)
      const mehr = x.privateCents - teil('selfUse')
      if (src.costItems.find((k) => k.id === x.costItemId)?.key !== 'amounts') return a
      assert.ok(mehr >= 0 && mehr <= teil('amountsRest'), `${fall}: ${x.costItemId} ${mehr} von ${teil('amountsRest')}`)
      mitRest += mehr > 0 ? 1 : 0
      return a + mehr
    }, 0)
    assert.equal(ausAbrechnung.reduce((a, x) => a + x.privateCents, 0) + verglichen - offen, s.selfUsedShareCents, fall)
  }
  assert.ok(nebenAussen >= 50, `nur ${nebenAussen} Positionen nach Schlüssel neben einer Einheit außerhalb`)
  assert.ok(mitRest >= 10, `nur ${mitRest} Positionen mit offenem Rest`)
})

test('Einzelbeträge: mit einer selbstgenutzten Wohnung sagt die Abrechnung, dass ihr Anteil nicht ausgewiesen ist', () => {
  // Der Betrag des Messdienstes für die eigene Wohnung lässt sich nicht eintragen, er steckt im
  // Rest beim Vermieter. Der private Anteil der Steuerübersicht wäre sonst still zu niedrig.
  const s = settle(source({
    units: [unit('w'), unit('eigen', { participates: false, selfUsed: true })],
    tenancies: [tenancy('t', 'w')],
    costItems: [item({ key: 'amounts', amountCents: 10000, tenancyAmounts: { t: 6000 } })],
  }))
  assert.equal(s.warnings.length, 1)
  assert.match(s.warnings[0] ?? '', /eigen.*selbstgenutzt|selbstgenutzt.*eigen/)
})

test('Teilnehmer: nach dem Löschen der letzten Teilnehmerwohnung verteilt die Berechnung nichts und sagt es', () => {
  // Die leere Liste, wie sie nach der Kaskade aus der Datenbank kommt (participants_limited).
  const s = settle(source({
    units: [unit('b')],
    tenancies: [tenancy('t-b', 'b')],
    costItems: [item({ key: 'area', participantUnitIds: [] })],
  }))
  assert.equal(shareOf(s, 't-b'), 0)
  assert.match(s.warnings[0] ?? '', /keine Wohnung nimmt teil/)
})

test('Fehlende Wohnfläche: gewarnt wird nur für Wohnungen, die an einer Flächenposition teilnehmen (#105)', () => {
  // Die Garage ohne Fläche nimmt an keiner Flächenposition teil; die Warnung über sie wäre falsch.
  const s = computeSettlement(snapshotOf({
    units: [{ id: 'a', name: 'A', areaM2: 50, participates: true }, { id: 'g', name: 'Garage', areaM2: 0, participates: true }],
    tenancies: [], meters: [], readings: [], payments: [], closedSettlements: [],
    costItems: [{ id: 'k', period: calendarPeriod(2025), category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 10000, key: 'area', participantUnitIds: ['a'] }],
  }, 2025))
  assert.ok(!s.notices.some((n) => n.code === 'basis.unit-no-area'), s.warnings.join(' | '))
})
