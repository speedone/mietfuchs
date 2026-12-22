// Bericht „Betriebskosten je m²“ (#1101), ohne Server: Kosten je Kostenart aus einer Abrechnung, Leser des Stands,
// Zeiträume und Veränderung. Die Gleichheit mit der Seite Abrechnung über die API prüft api-kosten-je-m2.test.ts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { settlementTotals } from '../../shared/settlementTotals.ts'
import { balanceNote, changeOf, comparisonOf, percentChange, percentText, periodNotes, perM2ChangeOf, perM2Cents, unitsWithoutAreaNote, type CostPerAreaPeriod } from '../../shared/costPerArea.ts'
import { TenancyStartMissing } from '../src/snapshot.ts'
import { BALANCE_CATEGORY, costPerAreaCsv, costPerAreaReport, costsOf, frozenCostSourceOf, groupOf, type CostPerAreaSource } from '../src/costPerArea.ts'
import { neutralProjection, neutralStocks } from '../testing/vatNeutral.ts'

const asSource = (v: unknown): CostPerAreaSource => v as CostPerAreaSource
// Die Gesamtkosten der Seite Abrechnung
const totalOf = (s: CostPerAreaSource): number => settlementTotals({ totalCostsCents: s.totalCostsCents, landlord: s.landlord }).totalCents

test('Kosten je Kostenart: in jedem Golden-Bestand gleich den Gesamtkosten der Abrechnung, offen wie aus dem Stand gelesen', () => {
  let n = 0
  for (const stock of neutralStocks()) {
    const p = neutralProjection(stock)
    if (!p.settlement) continue
    const open = costsOf(asSource(p.settlement))
    const frozen = costsOf(frozenCostSourceOf(p.stand))
    assert.equal(open.totalCents, totalOf(asSource(p.settlement)), stock)
    assert.equal(open.categories.reduce((a, c) => a + c.cents, 0), open.totalCents, stock)
    assert.ok(!open.categories.some((c) => c.category === BALANCE_CATEGORY), `${stock}: ohne Ausgleichszeile`)
    assert.deepEqual(frozen, open, `${stock}: der Stand liest sich wie die Abrechnung, aus der er entstand`)
    assert.ok((open.areaM2 ?? 0) > 0, `${stock}: Fläche`)
    n++
  }
  assert.ok(n > 10, 'zu wenige Bestände')
})

test('Kosten je Kostenart: Gegenbuchung eines Übertrags zählt nicht, Teile nach Kostenart, Ausgleich bei Abweichung', () => {
  const source: CostPerAreaSource = {
    totalCostsCents: 100000,
    areaBasisM2: 200,
    statements: [{ rows: [{ category: 'Grundsteuer', shareCents: 30000 }, { category: 'Heizung und Warmwasser', shareCents: 50000 }, { category: 'Heizung und Warmwasser', shareCents: 5000 }] }],
    landlord: {
      totalCents: 15000,
      rows: [
        { costItemId: 'g', category: 'Grundsteuer', shareCents: 10000, landlordParts: [{ reason: 'vacancy', cents: 10000 }] },
        // Gegenbuchung des Übertrags aus dem Vorrat: Die Mieter tragen 5.000 aus dem Vorrat, der Vermieter -5.000 ⇒ zählt nicht
        { costItemId: 'stock:a:2025-01', category: 'Heizung und Warmwasser', shareCents: -5000, landlordParts: [{ reason: 'fuelCarry', cents: -5000 }] },
        { costItemId: 'r', category: 'Zuführung Erhaltungsrücklage', shareCents: 10000, landlordParts: [{ reason: 'notAllocable', cents: 10000 }] },
      ],
    },
  }
  const c = costsOf(source)
  assert.equal(c.totalCents, totalOf(source))
  assert.equal(c.totalCents, 105000)
  assert.deepEqual(c.categories.map((x) => [x.category, x.group, x.cents]), [['Grundsteuer', 'operating', 40000], ['Heizung und Warmwasser', 'heating', 55000], ['Zuführung Erhaltungsrücklage', 'notAllocable', 10000]])
  assert.deepEqual([c.operatingCents, c.heatingCents, c.notAllocableCents, c.areaM2, c.areaMissing], [40000, 55000, 10000, 200, null])
  // Ein Stand, der die Regel verletzt: Der Unterschied steht als eigene Zeile da, die Summe bleibt die der Abrechnung.
  const broken = costsOf({ ...source, statements: [{ rows: [{ category: 'Grundsteuer', shareCents: 29000 }] }] })
  assert.equal(broken.totalCents, 105000)
  assert.equal(broken.categories.find((x) => x.category === BALANCE_CATEGORY)?.cents, 56000)
  // Durchsicht #1101 (1): Der Ausgleich ist ein eigener Teil, zählt in keine Summe eines Teils, wohl aber in die Gesamtkosten.
  assert.equal(broken.categories.find((x) => x.category === BALANCE_CATEGORY)?.group, 'balance')
  assert.deepEqual([broken.operatingCents, broken.heatingCents, broken.notAllocableCents, broken.balanceCents], [39000, 0, 10000, 56000])
  assert.equal(broken.operatingCents + broken.heatingCents + broken.notAllocableCents + broken.balanceCents, broken.totalCents)
  assert.equal(c.balanceCents, 0)
  assert.match(balanceNote(56000), /^Die Kostenarten ergeben 560,00 € weniger als die Gesamtkosten der Abrechnung/)
  assert.match(balanceNote(-1234), /^Die Kostenarten ergeben 12,34 € mehr als die Gesamtkosten der Abrechnung/)
  // Durchsicht #1101 (5): Einheiten ohne Wohnfläche in der Verteilbasis stehen am Zeitraum, aus dem Stand wie offen.
  assert.deepEqual(c.unitsWithoutArea, [])
  assert.deepEqual(costsOf({ ...source, areaBasisMissingUnits: ['EG links'] }).unitsWithoutArea, ['EG links'])
  assert.deepEqual(costsOf(frozenCostSourceOf({ ...source, areaBasisMissingUnits: ['EG links', 7] })).unitsWithoutArea, ['EG links'])
  assert.match(unitsWithoutAreaNote(['EG links', 'OG']), /EG links und OG/)
  assert.match(unitsWithoutAreaNote(['EG links']), /zu hoch/)
  assert.equal(groupOf('CO₂-Erstattung'), 'heating')
  assert.equal(groupOf('Nicht umlagefähig'), 'notAllocable')
  // Ohne Wohnfläche bzw. ohne Angabe im Stand
  assert.equal(costsOf({ ...source, areaBasisM2: 0 }).areaMissing, 'noArea')
  const { areaBasisM2: _a, ...old } = source
  assert.equal(costsOf(old).areaMissing, 'notFrozen')
})

test('Leser des Stands: unvollständig oder kein Objekt liest sich als ohne Kosten, ein neueres Format wirft', () => {
  assert.deepEqual(costsOf(frozenCostSourceOf({})).totalCents, 0)
  assert.deepEqual(costsOf(frozenCostSourceOf(null)).categories, [])
  assert.throws(() => frozenCostSourceOf({ mietfuchsFormat: 99 }), /neueren Version/)
})

test('Zeiträume: aus Positionen und Abschlüssen, ohne Kosten weggelassen, abgeschlossene aus dem Stand', () => {
  const computed: string[] = []
  const zero: CostPerAreaSource = { totalCostsCents: 0, areaBasisM2: 100, statements: [], landlord: { totalCents: 0, rows: [] } }
  const some = (cents: number): CostPerAreaSource => ({ ...zero, totalCostsCents: cents, statements: [{ rows: [{ category: 'Grundsteuer', shareCents: cents }] }] })
  const report = costPerAreaReport({
    property: { name: 'Haus' },
    costItems: [{ period: '2025-01' }, { period: '2023-01' }, { period: '2023-01' }, { period: 'kaputt' }],
    plants: [],
    today: '2030-01-01',
    closed: [{ period: '2024-01', settlement: some(500) }],
    compute: (p) => {
      computed.push(p.key)
      return p.key === '2023-01' ? zero : some(700)
    },
  })
  assert.deepEqual(computed, ['2023-01', '2025-01'], 'der abgeschlossene Zeitraum rechnet nicht')
  assert.deepEqual(report.periods.map((p) => [p.key, p.label, p.months, p.closed, p.totalCents]), [['2024-01', '2024', 12, true, 500], ['2025-01', '2025', 12, false, 700]])
})

test('Zeiträume (Durchsicht #1101, 3): Positionen mit dem Schlüssel ihrer Heizperiode zählen im Zeitraum, in dem sie endet', () => {
  const some = (cents: number): CostPerAreaSource => ({ totalCostsCents: cents, areaBasisM2: 100, statements: [{ rows: [{ category: 'Heizung und Warmwasser', shareCents: cents }] }], landlord: { totalCents: 0, rows: [] } })
  const computed: string[] = []
  const report = costPerAreaReport({
    property: { name: 'Haus' },
    // Heizung Juli bis Juni: die Heizperiode 2024-07 endet im Kalenderjahr 2025
    costItems: [{ period: '2024-07', heatingPlantId: 'h' }, { period: '2023-07', heatingPlantId: 'h' }],
    plants: [{ id: 'h', periodStartMonth: 7, periodChanges: [], separateSpans: [], replacesPlantId: null, endsOn: null }],
    closed: [],
    today: '2026-03-01',
    compute: (p) => {
      computed.push(p.key)
      return some(1000)
    },
  })
  assert.deepEqual(computed, ['2024-01', '2025-01'])
  assert.deepEqual(report.periods.map((p) => p.key), ['2024-01', '2025-01'])
})

test('Zeiträume (Durchsicht #1101, 2): der laufende Zeitraum ist markiert und hat keine Veränderung in Prozent', () => {
  const some = (cents: number): CostPerAreaSource => ({ totalCostsCents: cents, areaBasisM2: 100, statements: [{ rows: [{ category: 'Grundsteuer', shareCents: cents }] }], landlord: { totalCents: 0, rows: [] } })
  const report = costPerAreaReport({
    property: { name: 'Haus' },
    costItems: [{ period: '2025-01' }, { period: '2026-01' }],
    plants: [],
    closed: [],
    today: '2026-03-01',
    compute: (p) => some(p.key === '2025-01' ? 1000 : 200),
  })
  assert.deepEqual(report.periods.map((p) => [p.key, p.running]), [['2025-01', false], ['2026-01', true]])
  const [prev, cur] = report.periods
  assert.ok(prev && cur)
  assert.match((comparisonOf(prev, cur) as { reason: string }).reason, /läuft noch/)
  assert.equal(changeOf(prev, cur, (p) => p.totalCents), null)
  assert.equal(perM2ChangeOf(prev, cur), null)
  const csv = costPerAreaCsv(report)
  assert.match(csv, /2026;2026-01-01;2026-12-31;läuft noch;/)
  assert.doesNotMatch(csv.split('\r\n').filter((l) => l.startsWith('2026;')).join('\n'), /-80/)
})

test('CSV (Durchsicht #1101, 1, 5): Ausgleich als eigener Teil mit Satz, Einheiten ohne Fläche als Hinweis', () => {
  const broken: CostPerAreaSource = {
    totalCostsCents: 10000, areaBasisM2: 100, areaBasisMissingUnits: ['EG'],
    statements: [{ rows: [{ category: 'Grundsteuer', shareCents: 9000 }] }], landlord: { totalCents: 0, rows: [] },
  }
  const csv = costPerAreaCsv(costPerAreaReport({ property: { name: 'Haus' }, costItems: [{ period: '2025-01' }], plants: [], closed: [], today: '2027-01-01', compute: () => broken }))
  const lines = csv.split('\r\n')
  const balance = lines.find((l) => l.includes(';Ausgleich zur Abrechnung;'))
  assert.ok(balance, csv)
  assert.match(balance, /^2025;2025-01-01;2025-12-31;offen;Ausgleich zur Abrechnung;Ausgleich zur Abrechnung;10,00;100,00;;;"Die Kostenarten ergeben 10,00 € weniger/)
  assert.ok(!lines.some((l) => l.includes(';Nicht umlagefähig;')), 'nicht als nicht umlagefähig')
  assert.match(lines.find((l) => l.includes(';Gesamtkosten;')) ?? '', /EG/)
})

test('Zeiträume (Integrationsdurchsicht 0.28, S3): ein Zeitraum, der nicht zu rechnen ist, nennt den Grund, die übrigen bleiben', () => {
  const some = (cents: number): CostPerAreaSource => ({ totalCostsCents: cents, areaBasisM2: 100, statements: [{ rows: [{ category: 'Grundsteuer', shareCents: cents }] }], landlord: { totalCents: 0, rows: [] } })
  const missing = 'Beim Mietverhältnis „Berger“ (Wohnung „EG“) fehlt der Einzug oder er ist kein Datum.'
  const report = costPerAreaReport({
    property: { name: 'Haus' },
    costItems: [{ period: '2024-01' }, { period: '2025-01' }, { period: '2026-01' }],
    plants: [],
    // 2023 aus einer neueren Version: Mietfuchs liest ihn nicht und sagt es
    closed: [{ period: '2023-01', settlement: { mietfuchsFormat: 99 } }],
    today: '2027-03-01',
    compute: (p) => {
      if (p.key === '2025-01') throw new TenancyStartMissing(missing)
      return some(p.key === '2024-01' ? 1000 : 1100)
    },
  })
  assert.deepEqual(report.periods.map((p) => [p.key, p.problem ?? null, p.totalCents]), [
    ['2023-01', report.periods[0]?.problem ?? 'fehlt', 0], ['2024-01', null, 1000], ['2025-01', missing, 0], ['2026-01', null, 1100],
  ])
  const [p23, p24, p25, p26] = report.periods
  assert.ok(p23 && p24 && p25 && p26)
  assert.match(p23.problem ?? '', /neueren Version/)
  assert.equal(p25.areaM2, null)
  assert.equal(p25.areaMissing, null, 'kein Satz zur Fläche, der Grund ist ein anderer')
  assert.deepEqual(periodNotes(p24, p25), [`Nicht berechnet: ${missing}`])
  // Kein Vergleich über den Zeitraum hinweg, der fehlt
  assert.equal(changeOf(p25, p26, (p) => p.totalCents), null)
  assert.match((comparisonOf(p25, p26) as { reason: string }).reason, /davor ist nicht berechnet/)
  const lines = costPerAreaCsv(report).split('\r\n')
  const line25 = lines.filter((l) => l.startsWith('2025;'))
  assert.equal(line25.length, 1, 'eine Zeile mit dem Grund')
  assert.equal(line25[0], `2025;2025-01-01;2025-12-31;offen;;;;;;;Nicht berechnet: ${missing}`)
  // Was kein Satz für den Nutzer ist, bleibt ein Fehler der Route
  assert.throws(() => costPerAreaReport({ property: { name: 'Haus' }, costItems: [{ period: '2025-01' }], plants: [], closed: [], today: '2027-01-01', compute: () => { throw new Error('kaputt') } }), /kaputt/)
})

const row = (over: Partial<CostPerAreaPeriod>): CostPerAreaPeriod => ({
  key: '2024-01', label: '2024', from: '2024-01-01', to: '2024-12-31', months: 12, closed: false, running: false, areaM2: 100, areaMissing: null,
  unitsWithoutArea: [], categories: [], operatingCents: 0, heatingCents: 0, notAllocableCents: 0, balanceCents: 0, totalCents: 0, separateHeating: false, ...over,
})

test('Veränderung: nur zum unmittelbar vorigen, gleich langen Zeitraum, je m² nur mit Fläche in beiden', () => {
  const a = row({ operatingCents: 100000, totalCents: 100000 })
  const b = row({ key: '2025-01', label: '2025', from: '2025-01-01', to: '2025-12-31', operatingCents: 110000, totalCents: 110000, areaM2: 110 })
  assert.deepEqual(comparisonOf(undefined, a), { ok: false, reason: null })
  assert.deepEqual(comparisonOf(a, b), { ok: true })
  assert.equal(changeOf(a, b, (p) => p.totalCents), 10)
  assert.equal(perM2ChangeOf(a, b), 0, 'mehr Fläche, gleiche Kosten je m²')
  assert.equal(perM2ChangeOf(a, { ...b, areaM2: null }), null)
  const gap = { ...b, from: '2026-01-01', to: '2026-12-31' }
  assert.match((comparisonOf(a, gap) as { reason: string }).reason, /keine Kosten/)
  assert.equal(changeOf(a, gap, (p) => p.totalCents), null)
  const short = { ...b, to: '2025-06-30', months: 6 }
  assert.match((comparisonOf(a, short) as { reason: string }).reason, /6 statt 12 Monate/)
  // Zwei halbe Jahre sind gleich lang, stellten aber Winter neben Sommer
  const [first, second] = [row({ to: '2024-06-30', months: 6, totalCents: 700 }), row({ key: '2024-07', from: '2024-07-01', months: 6, totalCents: 300 })]
  assert.match((comparisonOf(first, second) as { reason: string }).reason, /anderen Monat/)
  assert.equal(changeOf(first, second, (p) => p.totalCents), null)
  assert.equal(percentChange(0, 5), null)
  assert.equal(percentChange(300, 299), -0.3)
  assert.deepEqual([percentText(4.5), percentText(-2), percentText(0), percentText(null)], ['+4,5 %', '-2,0 %', '0,0 %', ''])
  assert.deepEqual([perM2Cents(96000, 160), perM2Cents(100, null), perM2Cents(100, 0)], [600, null, null])
})

// #1174: Haus im Kalenderjahr, Heizanlage seit Mai 2025 von Mai bis April; 2025 endet nur die Heizperiode Januar bis April
test('Heizperiode umgestellt: keine Veränderung bei Heizung und Gesamtkosten, die Betriebskosten vergleichen wie bisher', () => {
  const HEATING = 'Heizung und Warmwasser'
  const reportOf = (periodChanges: string[]) => costPerAreaReport({
    property: { name: 'Haus' },
    costItems: ['2024-01', '2025-01'].flatMap((period) => [{ period, category: 'Grundsteuer' }, { period, category: HEATING, heatingPlantId: 'h' }]),
    plants: [{ id: 'h', periodStartMonth: periodChanges.length > 0 ? 1 : null, periodChanges, separateSpans: [], replacesPlantId: null, endsOn: null }],
    closed: [], today: '2030-01-01',
    compute: (p) => ({ totalCostsCents: p.key === '2024-01' ? 4000 : 2100, areaBasisM2: 100, landlord: { totalCents: 0, rows: [] },
      statements: [{ rows: [{ category: 'Grundsteuer', shareCents: p.key === '2024-01' ? 1000 : 1100 }, { category: HEATING, shareCents: p.key === '2024-01' ? 3000 : 1000 }] }] }),
  })
  const changes = (periodChanges: string[]) => Object.fromEntries(costPerAreaCsv(reportOf(periodChanges)).split('\r\n').filter((l) => l.startsWith('2025')).map((l) => l.split(';')).map((c) => [`${c[4] ?? ''}|${c[5] ?? ''}`, c[9]]))
  assert.deepEqual(changes(['2025-05']), { 'Betriebskosten|Grundsteuer': '10,0', [`${HEATING}|${HEATING}`]: '', 'Betriebskosten|Summe': '10,0', [`${HEATING}|Summe`]: '', 'Gesamtkosten|': '' })
  assert.match(costPerAreaCsv(reportOf(['2025-05'])), /weil die Heizperioden verschieden lang sind: Januar bis Dezember 2024 und Januar bis April 2025\./)
  assert.equal(changes([])['Gesamtkosten|'], '-47,5')
  assert.doesNotMatch(costPerAreaCsv(reportOf([])), /Heizperioden/)
})
