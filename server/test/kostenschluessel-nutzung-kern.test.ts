// Die Menge je Kostenschlüssel für einen Teil des Jahres (calc.ts `keyUsageOf`, #1340, #1344): Personentage, Gerätetage,
// Verbrauch, Gewicht je Tag. Gelesen wird sie nur von der Besitzzeit bei Kauf oder Verkauf (ownedWindow.ts), also über die
// Anlage V: der Anteil des verbilligten Mieters an einer Position in der Besitzzeit, wie ihn der Rechenweg nennt.
//
// Wenige dichte Bestände, jeder Sollwert von Hand hergeleitet. **Die Regel** (ownedWindow.ts): Jeder Empfänger der Abrechnung
// des Jahres (Mieter, Leerstand, Eigennutzung, außerhalb) zählt mit dem Teil seiner Menge, der in die Besitzzeit fällt; der
// Anteil eines Mieters an der ganzen Position ist sein Teil durch die Summe aller Teile.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement, taxReportFor } from '../src/calc.ts'
import { frozenSettlementOf, snapshotFor } from '../src/snapshot.ts'
import { calendarPeriod, calendarYearPeriod } from '../../shared/period.ts'
import type { TaxReport } from '../../shared/types.ts'

type TaxSource = Parameters<typeof snapshotFor>[0]
type Tenancy = TaxSource['tenancies'][number]
type Unit = TaxSource['units'][number]
type Item = TaxSource['costItems'][number]

const H = 'h'
const YEAR = 2026
// 2026 hat 365 Tage. Gekauft wird am 01.07.: 181 Tage davor, 184 in der Besitzzeit.
const BOUGHT = '2026-07-01'

const tenancy = (id: string, over: Partial<Tenancy> = {}): Tenancy => ({
  id, unitId: `u${id}`, tenantName: id, persons: 1, personHistory: [], start: '2024-01-01', end: null, prepayments: [], prepaymentOverrides: {},
  baseRents: [{ from: '2024-01', monthlyCents: 20000 }], ...over,
})
const unit = (id: string, over: Partial<Unit> = {}): Unit => ({ id, propertyId: H, name: id, areaM2: 50, participates: true, localRents: [], ...over })
const item = (id: string, over: Partial<Item>): Item => ({ id, propertyId: H, period: calendarPeriod(YEAR), category: 'Gartenpflege', description: id, amountCents: 120000, key: 'area', ...over })
// Die ortsübliche Miete der Wohnung von A ist so hoch, dass A weit unter der Grenze liegt: A ist der verbilligte Mieter.
const LOCAL_RENT = { from: '2020-01', monthlyCents: 1000000000, source: 'Mietspiegel', sourceDate: '2024-01-01' }
const CHEAP = { localRents: [LOCAL_RENT] }
const stock = (units: Unit[], tenancies: Tenancy[], costItems: Item[], over: Partial<TaxSource> = {}): TaxSource => ({
  properties: [{ id: H, kind: 'mfh', cableBuiltBeforeDec2021: null, ownershipTransferOn: BOUGHT }],
  units, tenancies, costItems, meters: [], readings: [], payments: [], closedSettlements: [], ...over,
})
const report = (s: TaxSource): TaxReport => taxReportFor(s, H, YEAR)
// Der Anteil von A (oder eines anderen Mieters, `name`) an einer Position in der Besitzzeit laut Rechenweg der Steuer, in ganzen Cent.
// Steht der Teil einer Wohnung außerhalb nach Fläche voran, nennt der Rechenweg zuerst, was danach zählt (#1442); hier geht es um den Anteil laut Abrechnung.
function shareOf(r: TaxReport, costItemId: string, name = 'A'): number {
  const entry = r.expenses.items.find((i) => i.costItemId === costItemId) ?? assert.fail(`Position ${costItemId} fehlt`)
  const found = entry.steps.flatMap((x) => [...x.value.matchAll(/^(?:-?[\d.]+,\d\d € statt )?(-?[\d.]+,\d\d) € Anteil (\S+) laut Abrechnung/g)].filter((m) => m[2] === name))
  const text = found[0]?.[1] ?? assert.fail(`Position ${costItemId}: kein Anteil laut Abrechnung in ${JSON.stringify(entry.steps.map((x) => x.value))}`)
  return Math.round(Number(text.replace(/\./g, '').replace(',', '.')) * 100)
}
// Was die Abrechnung des Jahres bucht: je Mietverhältnis und je Grund beim Vermieter, in Cent.
function settled(s: TaxSource, costItemId: string): Record<string, number> {
  const result = computeSettlement(snapshotFor({ ...s, properties: [{ id: H, kind: 'mfh', cableBuiltBeforeDec2021: null }] }, H, calendarYearPeriod(YEAR)))
  const out: Record<string, number> = {}
  for (const st of result.statements) for (const row of st.rows) if (row.costItemId === costItemId && row.shareCents !== 0) out[st.tenancyId] = (out[st.tenancyId] ?? 0) + row.shareCents
  for (const row of result.landlord.rows) if (row.costItemId === costItemId) for (const p of row.landlordParts ?? []) if (p.cents !== 0) out[p.reason] = (out[p.reason] ?? 0) + p.cents
  return out
}

// Der Anteil des ersten Empfängers in der Besitzzeit: Jeder zählt mit seinem Betrag laut Abrechnung (ganze Cent) mal dem Teil
// seiner Menge in der Besitzzeit; der Anteil ist sein Teil durch die Summe, bezogen auf die ganze Position.
type Part = { cents: number; owned: number; year: number }
const ownedShare = (mine: Part, ...others: Part[]): number => {
  const partOf = (p: Part): number => (p.year === 0 ? 0 : p.cents * p.owned / p.year)
  const all = [mine, ...others]
  return Math.round(all.reduce((a, p) => a + p.cents, 0) * partOf(mine) / all.reduce((a, p) => a + partOf(p), 0))
}

const near = (a: number, b: number, slack: number, where: string): void => assert.ok(Math.abs(a - b) <= slack, `${where}: ${a} statt ${b} (± ${slack})`)

// ---------- Personentage ----------

test('Personenschlüssel: Personentage der Mieter, eine Person je Leerstandstag nur in Wohnungen, die Personen der Eigennutzung', () => {
  // Müll nach Personen, 3.377 €, ein Euro je Personentag. Was eine Wohnung ist (und im Leerstand mit einer Person zählt):
  // Fläche über 0, oder im Jahr selbstgenutzt mit eigenen Personen, oder ein Mietverhältnis mit Personentagen im Jahr.
  //   uA  A mit 2 Personen, ab 01.10. mit 3: 273 × 2 + 92 × 3 = 822 Personentage, in der Besitzzeit 92 × 2 + 92 × 3 = 460
  //   uS  ganzjährig selbstgenutzt mit 3 Personen: 1.095, in der Besitzzeit 552
  //   uB  1 m², leer: 365 Leerstandstage, in der Besitzzeit 184
  //   uN1 0 m², bis 31.03. selbstgenutzt mit 1 Person (90 Tage, 0 in der Besitzzeit), danach leer: 275, in der Besitzzeit 184
  //   uN2 0 m², 2 eigene Personen eingetragen, aber nie selbstgenutzt; bis 30.09. außerhalb, danach leer: keine Wohnung, 0
  //   uN3 0 m², bis 31.03. selbstgenutzt mit 0 Personen, bis 30.09. außerhalb, danach leer: keine Wohnung, 0
  //   uN4 0 m², X (1 Person) nur am 01.01.: 1 Personentag, 0 in der Besitzzeit; danach leer: 364, in der Besitzzeit 184
  //   uN5 0 m², Z mit 0 Personen bis 31.03., danach leer: keine Wohnung, 0
  //   uN6 0 m², Y (1 Person) nur am 31.12.: 1 Personentag, 1 in der Besitzzeit; davor leer: 364, in der Besitzzeit 183
  // Jahr: A 822, X 1, Y 1, Eigennutzung 1.095 + 90 = 1.185, Leerstand 365 + 275 + 364 + 364 = 1.368, zusammen 3.377.
  // Besitzzeit: A 460, X 0, Y 1, Eigennutzung 552, Leerstand 184 + 184 + 184 + 183 = 735, zusammen 1.748.
  // Anteil A = 3.377 € × 460 / 1.748 = 888,68 €.
  const units = [
    unit('uA', CHEAP), unit('uS', { participates: false, selfUsed: true, selfPersons: 3 }), unit('uB', { areaM2: 1 }),
    unit('uN1', { areaM2: 0, participates: false, selfUsed: true, selfPersons: 1, usageChanges: [{ from: '2026-04-01', usage: 'vermietet' }] }),
    unit('uN2', { areaM2: 0, participates: false, selfUsed: false, selfPersons: 2, usageChanges: [{ from: '2026-10-01', usage: 'vermietet' }] }),
    unit('uN3', { areaM2: 0, participates: false, selfUsed: true, selfPersons: 0, usageChanges: [{ from: '2026-04-01', usage: 'ausgenommen' }, { from: '2026-10-01', usage: 'vermietet' }] }),
    unit('uN4', { areaM2: 0 }), unit('uN5', { areaM2: 0 }), unit('uN6', { areaM2: 0 }),
  ]
  const tenancies = [
    tenancy('A', { persons: 2, personHistory: [{ from: '2024-01-01', persons: 2 }, { from: '2026-10-01', persons: 3 }] }),
    tenancy('X', { unitId: 'uN4', end: '2026-01-01' }), tenancy('Z', { unitId: 'uN5', persons: 0, end: '2026-03-31' }), tenancy('Y', { unitId: 'uN6', start: '2026-12-31' }),
  ]
  const s = stock(units, tenancies, [item('p', { key: 'persons', amountCents: 337700 })])
  assert.deepEqual(settled(s, 'p'), { A: 82200, X: 100, Y: 100, selfUse: 118500, vacancy: 136800 })
  assert.equal(shareOf(report(s), 'p'), 88868)
})

test('Personenschlüssel: Was eine Wohnung ist, entscheidet die Besitzzeit wie die Abrechnung, mit allen Mietverhältnissen des Zeitraums (#1411, #1428)', () => {
  // Müll nach Personen, 1.095 €, gekauft am 01.08. (153 Tage Besitz). A: 2 Personen, 730 Personentage, in der Besitzzeit 306. B: 1
  // Person bis 10.12. (344 Tage, davon 132 ab 01.08.), danach steht die Wohnung 21 Tage leer, alle in der Besitzzeit. uK hat keine
  // Fläche, ist im Januar vermietbar und leer und ab 01.02. außerhalb und bewohnt: eine Wohnung (#1428), ihr leerer Januar sind
  // 31 Tage Leerstand, keiner davon in der Besitzzeit. Zusammen 730 + 344 + 52 = 1.126 Personentage: A 709,90 €, B 334,53 €,
  // Leerstand 50,57 €. In der Besitzzeit: A 709,90 × 306/730 = 297,57; B 334,53 × 132/344 = 128,37; Leerstand 50,57 × 21/52 =
  // 20,42; zusammen 446,36. Anteil A = 1.095 € × 297,57 / 446,36 = 730,00 €. Hielte die Besitzzeit uK für keine Wohnung, zählte
  // der Leerstand ganz (50,57), und es wären 683,81 €.
  const units = [unit('uA', CHEAP), unit('uB'), unit('uK', { areaM2: 0, usageChanges: [{ from: '2026-02-01', usage: 'ausgenommen' }] })]
  const tenancies = [tenancy('A', { persons: 2 }), tenancy('B', { end: '2026-12-10' }), tenancy('K', { unitId: 'uK', start: '2026-02-01' })]
  const s = stock(units, tenancies, [item('p', { key: 'persons', amountCents: 109500 })], { properties: [{ id: H, kind: 'mfh', cableBuiltBeforeDec2021: null, ownershipTransferOn: '2026-08-01' }] })
  assert.deepEqual(settled(s, 'p'), { A: 70990, B: 33453, vacancy: 5057 })
  assert.equal(shareOf(report(s), 'p'), 73000)
})

test('Personenschlüssel: Tage, an denen keine Einheit Personen trägt, zählen in der Besitzzeit mit ihrer eigenen Zeit (#1421)', () => {
  // Müll 365 € nach Personen, 1 € je Tag. Die Wohnung von A ist ab 01.07. außerhalb der Abrechnung, A wohnt bis 30.06.: A trägt
  // die 181 Tage (181 €), die 184 Tage danach bleiben beim Vermieter (die Abrechnung führt sie unter „Leerstand“).
  // Gekauft am 01.04. (275 Tage Besitz): von A liegen April bis Juni darin, 91 € von 181 €; der Teil beim Vermieter liegt ganz
  // darin, 184 €. Anteil A = 365 € × 91 / (91 + 184) = 120,78 €. Zählte der Teil beim Vermieter wie der Durchschnitt der Mieter
  // (91/181), wären es 181,00 €.
  const flat = unit('uA', { ...CHEAP, usageChanges: [{ from: '2026-07-01', usage: 'ausgenommen' }] })
  const s = stock([flat], [tenancy('A', { end: '2026-06-30' })], [item('p', { key: 'persons', category: 'Müllbeseitigung', amountCents: 36500 })],
    { properties: [{ id: H, kind: 'mfh', cableBuiltBeforeDec2021: null, ownershipTransferOn: '2026-04-01' }] })
  assert.deepEqual(settled(s, 'p'), { A: 18100, vacancy: 18400 })
  assert.equal(shareOf(report(s), 'p'), 12078)
  // Mit echtem Leerstand daneben (Wohnung B leer, eine Person je Tag): Bis 30.06. teilen sich A und B die Tage, danach trägt B
  // allein. Kein Tag ohne Personen: A 365 € × 181/546 = 121,00 €, Leerstand 244,00 €. In der Besitzzeit A 91/181 davon
  // (60,83 €), der Leerstand 275/365 (183,84 €): Anteil A = 365 € × 60,83 / 244,67 = 90,75 €.
  const two = stock([flat, unit('uB')], [tenancy('A', { end: '2026-06-30' })], [item('p', { key: 'persons', category: 'Müllbeseitigung', amountCents: 36500 })],
    { properties: [{ id: H, kind: 'mfh', cableBuiltBeforeDec2021: null, ownershipTransferOn: '2026-04-01' }] })
  assert.deepEqual(settled(two, 'p'), { A: 12100, vacancy: 24400 })
  assert.equal(shareOf(report(two), 'p'), ownedShare({ cents: 12100, owned: 91, year: 181 }, { cents: 24400, owned: 275, year: 365 }))
})

test('Personenschlüssel: Tage ohne Personen neben Leerstand und Eigennutzung, und Tage nur mit Eigennutzung ohne Personenzahl, in der Besitzzeit (#1421)', () => {
  const muell = item('p', { key: 'persons', category: 'Müllbeseitigung', amountCents: 36500 })
  const bought = { properties: [{ id: H, kind: 'mfh' as const, cableBuiltBeforeDec2021: null, ownershipTransferOn: '2026-04-01' }] }
  const gone = { usageChanges: [{ from: '2026-07-01', usage: 'ausgenommen' as const }] }
  // uA: A (1 Person) bis 30.06., dann außerhalb. uB: leer, ab 01.10. außerhalb. uS: selbstgenutzt mit 2 Personen bis 30.06., dann
  // außerhalb. Personen trägt jemand von Januar bis September (273 Tage), danach niemand (92 Tage, 92 €). Personentage: A 181,
  // Leerstand 273, Eigennutzung 362, zusammen 816. Verteilt 273 €: A 60,555 €, Leerstand 91,335 €, Eigenanteil 121,110 €.
  // Besitzzeit ab 01.04.: A 91/181 von 60,555 € = 30,445 €; Eigenanteil 91/181 = 60,890 €; Leerstand 183/273 von 91,335 € =
  // 61,225 €, dazu die 92 € der Tage ohne Personen: 153,225 €. Anteil A = 365 € × 30,445 / 244,560 = 45,44 €.
  // (Zählten die Personentage der Eigennutzung beim Durchschnitt je Tag nicht mit, wöge ein Tag ohne Personen zu wenig.)
  const three = stock([unit('uA', { ...CHEAP, ...gone }), unit('uB', { usageChanges: [{ from: '2026-10-01', usage: 'ausgenommen' }] }), unit('uS', { participates: false, selfUsed: true, selfPersons: 2, ...gone })],
    [tenancy('A', { end: '2026-06-30' })], [muell], bought)
  assert.deepEqual(settled(three, 'p'), { A: 6056, selfUse: 12111, vacancy: 18333 })
  assert.equal(shareOf(report(three), 'p'), 4544)
  // Der Mieter wohnt bis 30.06., ab 01.07. zieht der Vermieter ein, die Personenzahl fehlt: A 181,00 €, Eigenanteil 184,00 €.
  // Besitzzeit ab 01.04.: A 91 von seinen 181 Tagen (91,00 €), der Eigenanteil liegt ganz darin (184,00 €).
  // Anteil A = 365 € × 91 / 275 = 120,78 €. Zählte der Eigenanteil ohne eigene Menge wie der Durchschnitt, wären es 181,00 €.
  const movesIn = stock([unit('uA', { ...CHEAP, usageChanges: [{ from: '2026-07-01', usage: 'eigen' }] })], [tenancy('A', { end: '2026-06-30' })], [muell], bought)
  assert.deepEqual(settled(movesIn, 'p'), { A: 18100, selfUse: 18400 })
  assert.equal(shareOf(report(movesIn), 'p'), 12078)
})

test('Personenschlüssel: Nur Eigennutzung ohne Personenzahl im ganzen Jahr ist in der Anlage V privat, mit und ohne Kauf im Jahr (#1421)', () => {
  // Müll 365 € nach Personen, im Haus nur die selbstgenutzte Wohnung, die Personenzahl fehlt. An jedem Tag steht sie in der
  // Basis: 365,00 € Eigenanteil, in der Anlage V privat und nicht abziehbar. Genau so, wie wenn zwei Personen eingetragen wären.
  // Bisher standen die 365,00 € unter „Leerstand“ und waren abziehbar.
  const row = (selfPersons: number | undefined, bought: string | undefined) => {
    const s = stock([unit('uS', { participates: false, selfUsed: true, ...(selfPersons === undefined ? {} : { selfPersons }) })], [], [item('p', { key: 'persons', category: 'Müllbeseitigung', amountCents: 36500 })],
      { properties: [{ id: H, kind: 'mfh', cableBuiltBeforeDec2021: null, ...(bought ? { ownershipTransferOn: bought } : {}) }] })
    const e = report(s).expenses.items.find((i) => i.costItemId === 'p') ?? assert.fail('Position fehlt')
    return [settled(s, 'p'), e.privateCents, e.deductibleCents]
  }
  for (const bought of [undefined, '2026-04-01']) {
    assert.deepEqual(row(undefined, bought), [{ selfUse: 36500 }, 36500, 0], String(bought))
    assert.deepEqual(row(undefined, bought), row(2, bought), String(bought))
  }
})

// ---------- Eigene Wohnung ohne Personenzahl neben Leerstand oder Mietern mit 0 Personen (#1424) ----------

const OWN: Partial<Unit> = { participates: false, selfUsed: true }
const WASTE = item('p', { key: 'persons', category: 'Müllbeseitigung', amountCents: 36500 })
const boughtOn = (day?: string): Partial<TaxSource> => ({ properties: [{ id: H, kind: 'mfh', cableBuiltBeforeDec2021: null, ...(day ? { ownershipTransferOn: day } : {}) }] })
// Abrechnung des Jahres und Anlage V: [gebucht, privat, abziehbar]
const booked = (s: TaxSource): [Record<string, number>, number, number] => {
  const e = report(s).expenses.items.find((i) => i.costItemId === 'p') ?? assert.fail('Position fehlt')
  return [settled(s, 'p'), e.privateCents, e.deductibleCents]
}
const yearOf = (s: TaxSource) => computeSettlement(snapshotFor(s, H, calendarYearPeriod(YEAR)))

test('Eigene Wohnung ohne Personenzahl: Was nach Personen beim Vermieter bliebe, ist in der Anlage V ganz privat (#1424)', () => {
  // Müll 365 € nach Personen, 1 € je Tag, zwei Wohnungen je 50 m². uS ist selbstgenutzt, die Personenzahl fehlt.
  for (const day of [undefined, '2026-04-01']) {
    // Im Kaufjahr zählt der private Teil nur ab dem 01.04. (275 Tage, #1434); die Abrechnung bleibt.
    const taxOf = (year: number, bought: number): [number, number] => (day === undefined ? [year, 36500 - year] : [bought, 36500 - bought])
    const run = (own: Partial<Unit>, other: Partial<Unit>, tenancies: Tenancy[], costItem = WASTE) => booked(stock([unit('uS', { ...OWN, ...own }), unit('uB', other)], tenancies, [costItem], boughtOn(day)))
    // uB leer: bisher 365 € Leerstand, abziehbar.
    assert.deepEqual(run({}, {}, []), [{ selfUse: 36500 }, 36500, 0], String(day))
    // uB an einen Mieter mit 0 Personen: Die Abrechnung verteilt nichts, bisher 182,50 € nach Fläche privat.
    const nobody = tenancy('B', { persons: 0 })
    assert.deepEqual(run({}, {}, [nobody]), [{ noBasis: 36500 }, 36500, 0], String(day))
    // Teiljährig: B mit 2 Personen bis 30.06. (362 Personentage), dann leer (184): 242,00 €, der Rest von 123,00 € privat.
    const half = tenancy('B', { persons: 2, end: '2026-06-30' })
    // Ab 01.04.: B 91 von 181 Tagen (121,67 €), der Rest ganz (123,00 €): 365 × 123 / 244,67 = 183,49 €.
    assert.deepEqual(run({}, {}, [half]), [{ B: 24200, selfUse: 12300 }, ...taxOf(12300, 18349)], String(day))
    // Eigennutzung nur bis 30.06., dann leer (184 Tage), daneben B mit 0 Personen: 181 Tage privat, 184,00 € abziehbar.
    const leaves: Partial<Unit> = { usageChanges: [{ from: '2026-07-01', usage: 'vermietet' }] }
    assert.deepEqual(run(leaves, {}, [nobody]), [{ noBasis: 36500 }, ...taxOf(18100, 12078)], String(day)) // ab 01.04.: 365 × 91/275
    // Dasselbe mit leerer uB: bis 30.06. ist deren Leerstand (181 Personentage) privat, danach stehen beide leer (368). 365 × 181/549.
    assert.deepEqual(run(leaves, {}, []), [{ selfUse: 12034, vacancy: 24466 }, ...taxOf(12034, 7237)], String(day)) // ab 01.04.: 365 × 91/459, mit den vollen Cent der Abrechnung
    // Mit eingetragener Zahl ändert sich nichts: neben der leeren Wohnung nach Personen geteilt, neben 0 Personen alles eigen.
    assert.deepEqual(run({ selfPersons: 1 }, {}, []), [{ selfUse: 18250, vacancy: 18250 }, 18250, 18250], String(day))
    assert.deepEqual(run({ selfPersons: 2 }, {}, [half]), [{ B: 10355, selfUse: 20882, vacancy: 5263 }, ...taxOf(20882, 21916)], String(day)) // ab 01.04.: 365 × 550/916
    assert.deepEqual(run({ selfPersons: 1 }, {}, [nobody]), [{ selfUse: 36500 }, 36500, 0], String(day))
    // Eine eingetragene 0 ist eine Angabe, und der eigene Laden hat keinen Haushalt: Der Leerstand bleibt abziehbar.
    assert.deepEqual(run({ selfPersons: 0 }, {}, []), [{ vacancy: 36500 }, 0, 36500], String(day))
    assert.deepEqual(run({ kind: 'gewerbe' }, {}, []), [{ vacancy: 36500 }, 0, 36500], String(day))
  }
})

test('Eigene Wohnung ohne Personenzahl: Vorwegabzug, Besitzzeit, abgeschlossene Abrechnung und Hinweis (#1424)', () => {
  // 40 % vorweg an den Laden uG (146 €, vermietet). Der Rest, 219 €, findet neben B mit 0 Personen keine Basis, und die ganze
  // Position bleibt beim Vermieter: 219 € privat, die 146 € des Ladens abziehbar.
  const split = { ...WASTE, commercialShare: { mode: 'percent' as const, basisPoints: 4000 } }
  const nobody = tenancy('B', { persons: 0 })
  const shop = stock([unit('uS', OWN), unit('uB'), unit('uG', { kind: 'gewerbe' })], [nobody, tenancy('G')], [split], boughtOn())
  assert.deepEqual(booked(shop), [{ noBasis: 36500 }, 21900, 14600])
  // Besitzzeit ab 01.04. bei verbilligter Vermietung: A 2 Personen bis 30.06. (242,00 €, davon 91 von 181 Tagen), der Leerstand
  // danach (123,00 €, jetzt Eigenanteil) liegt ganz darin.
  const half = stock([unit('uS', OWN), unit('uA', CHEAP)], [tenancy('A', { persons: 2, end: '2026-06-30' })], [WASTE], boughtOn('2026-04-01'))
  assert.deepEqual(settled(half, 'p'), { A: 24200, selfUse: 12300 })
  assert.equal(shareOf(report(half), 'p'), ownedShare({ cents: 24200, owned: 91, year: 181 }, { cents: 12300, owned: 184, year: 184 }))
  // Der private Teil steht an der Zeile des Vermieters und wird mit eingefroren.
  const s = yearOf(stock([unit('uS', OWN), unit('uB')], [nobody], [WASTE], boughtOn()))
  assert.equal(s.landlord.rows[0]?.selfWithoutBasisCents, 36500)
  assert.deepEqual(frozenSettlementOf(JSON.parse(JSON.stringify(s))).selfUseByItem?.p, { selfCents: 0, noBasis: true, selfWithoutBasisCents: 36500 })
  assert.equal(s.statements[0]?.totalShareCents, 0)
  assert.ok(s.notices.some((n) => n.code === 'item.no-basis'))
  // Der Hinweis nennt die fehlende Angabe, den Betrag und was sie ändert; mit Personenzahl fehlt er.
  const textOf = (x: ReturnType<typeof yearOf>) => x.notices.filter((n) => n.code === 'basis.self-no-persons').map((n) => n.text).join(' ')
  assert.match(textOf(s), /^Für uS \(selbst genutzt\) fehlt die Personenzahl Ihres Haushalts\..*365,00 € .*in der Anlage V privat.*„Personen im eigenen Haushalt“/s)
  assert.match(textOf(yearOf(stock([unit('uS', OWN), unit('uB')], [], [WASTE], boughtOn()))), /365,00 € .*in der Anlage V privat/s)
  assert.equal(textOf(yearOf(stock([unit('uS', { ...OWN, selfPersons: 1 }), unit('uB')], [], [WASTE], boughtOn()))), '')
  // Wasser 365 € für 365 m³ am Hauptzähler, gemessen uS 100 und uB 165; den Rest von 100 m³ teilen Personen. B hat 0 Personen, also
  // trägt den Rest niemand: 100,00 € Eigenanteil statt abziehbarem Rest, dazu die gemessenen 100,00 €. B zahlt unverändert 165,00 €.
  const meter = (id: string, unitId: string | null) => ({ id, propertyId: H, unitId, type: 'kaltwasser' as const, name: id, unit: 'm³' })
  const reads = (meterId: string, value: number) => [{ id: `${meterId}0`, meterId, date: '2025-12-31', value: 0 }, { id: `${meterId}1`, meterId, date: '2026-12-31', value }]
  const water = item('p', { key: 'meter', meterType: 'kaltwasser', category: 'Wasser/Abwasser', amountCents: 36500, meterRest: { referenceMeterId: null, behindMeterIds: null, key: 'persons', unitIds: null, subMeters: [] } })
  const rest = (own: Partial<Unit>) => booked(stock([unit('uS', { ...OWN, ...own }), unit('uB')], [nobody], [water],
    { ...boughtOn(), meters: [meter('hz', null), meter('zS', 'uS'), meter('zB', 'uB')], readings: [...reads('hz', 365), ...reads('zS', 100), ...reads('zB', 165)] }))
  assert.deepEqual(rest({}), [{ B: 16500, selfUse: 20000 }, 20000, 16500])
  assert.deepEqual(rest({ selfPersons: 1 }), [{ B: 16500, selfUse: 20000 }, 20000, 16500])
})

test('Leeres Zimmer neben dem eigenen Zimmer ohne Personenzahl: in der Anlage V privat, auch im Jahr des Kaufs (#1450)', () => {
  // Wasser 1.000 €: A 8 m³ (800 €), Wohnung W 2 m³ (200 €), nach Personen auf Zimmer 1 (leer) und Zimmer 2 (selbst genutzt).
  const reads = (meterId: string, value: number) => [{ id: `${meterId}0`, meterId, date: '2025-12-31', value: 0 }, { id: `${meterId}1`, meterId, date: '2026-12-31', value }]
  const gauge = (id: string, unitId: string) => ({ id, propertyId: H, unitId, type: 'kaltwasser' as const, name: id, unit: 'm³' })
  const water = item('p', { key: 'meter', meterType: 'kaltwasser', category: 'Wasser/Abwasser', amountCents: 100000, roomSplit: 'persons' })
  for (const day of [undefined, '2026-04-01']) {
    const run = (own: Partial<Unit>, tenants: Tenancy[] = []) => booked(stock([unit('uA'), unit('w', { areaM2: 40, participates: false }), unit('uZ1', { areaM2: 20, parentUnitId: 'w' }), unit('uZ2', { ...OWN, areaM2: 20, parentUnitId: 'w', ...own })],
      [tenancy('A'), ...tenants], [water], { ...boughtOn(day), meters: [gauge('za', 'uA'), gauge('zw', 'w')], readings: [...reads('za', 8), ...reads('zw', 2)] }))
    assert.deepEqual(run({}), [{ A: 80000, selfUse: 20000 }, 20000, 80000], String(day))
    assert.deepEqual(run({ selfPersons: 1 }), [{ A: 80000, selfUse: 10000, vacancy: 10000 }, 10000, 90000], String(day))
    assert.deepEqual(run({ selfPersons: 0 }), [{ A: 80000, vacancy: 20000 }, 0, 100000], String(day))
    assert.deepEqual(run({}, [tenancy('Z1', { persons: 0 })]), [{ A: 80000, selfUse: 20000 }, 20000, 80000], String(day))
  }
})

test('Eigene Wohnung ohne Personenzahl im Jahr des Kaufs: Leerstand und Eigennutzung zählen jeder mit seinen eigenen Tagen (#1424, #1450)', () => {
  // Müll 365 € nach Personen. uS bis 30.06. selbst genutzt, dann T. In uA B bis 31.03., leer vom 01.04. bis 30.09., A ab 01.10. Von 549
  // Personentagen B 90, leer neben der Eigennutzung 91 (privat), danach leer 92, A 92, T 184. Gekauft am 01.08.: Der private Teil liegt
  // ganz davor, vom übrigen Leerstand 61 von 92 Tagen danach.
  const flat = stock([unit('uS', { ...OWN, usageChanges: [{ from: '2026-07-01', usage: 'vermietet' }] }), unit('uA', CHEAP)],
    [tenancy('T', { unitId: 'uS', start: '2026-07-01' }), tenancy('B', { unitId: 'uA', end: '2026-03-31' }), tenancy('A', { start: '2026-10-01' })], [WASTE], boughtOn('2026-08-01'))
  const parts = settled(flat, 'p')
  for (const [who, days] of [['T', 184], ['B', 90], ['A', 92], ['selfUse', 91], ['vacancy', 92]] as const) near(parts[who] ?? 0, (36500 * days) / 549, 1, who)
  assert.equal(shareOf(report(flat), 'p'), ownedShare({ cents: parts.A ?? 0, owned: 92, year: 92 }, { cents: parts.T ?? 0, owned: 153, year: 184 },
    { cents: parts.vacancy ?? 0, owned: 61, year: 92 }, { cents: parts.selfUse ?? 0, owned: 0, year: 91 }, { cents: parts.B ?? 0, owned: 0, year: 90 }))
  // Wasser 1.000 €: N 8 m³, Wohnung W 2 m³ nach Personen auf Zimmer uA (A bis 30.09., 273 Tage, dann 92 Tage leer) und das eigene uZ ohne
  // Personenzahl: A 149,59 €, 50,41 € privat. Gekauft am 01.04.: von A 183 Tage, vom privaten Teil alle, von N 275 von 365.
  const reads = (meterId: string, value: number) => [{ id: `${meterId}0`, meterId, date: '2025-12-31', value: 0 }, { id: `${meterId}1`, meterId, date: '2026-12-31', value }]
  const gauge = (id: string, unitId: string) => ({ id, propertyId: H, unitId, type: 'kaltwasser' as const, name: id, unit: 'm³' })
  const water = item('p', { key: 'meter', meterType: 'kaltwasser', category: 'Wasser/Abwasser', amountCents: 100000, roomSplit: 'persons' })
  const rooms = stock([unit('uN'), unit('w', { areaM2: 40, participates: false }), unit('uA', { ...CHEAP, areaM2: 20, parentUnitId: 'w' }), unit('uZ', { ...OWN, areaM2: 20, parentUnitId: 'w' })],
    [tenancy('N'), tenancy('A', { end: '2026-09-30' })], [water], { ...boughtOn('2026-04-01'), meters: [gauge('zn', 'uN'), gauge('zw', 'w')], readings: [...reads('zn', 8), ...reads('zw', 2)] })
  assert.deepEqual(settled(rooms, 'p'), { N: 80000, A: 14959, selfUse: 5041 })
  assert.equal(shareOf(report(rooms), 'p'), ownedShare({ cents: 14959, owned: 183, year: 273 }, { cents: 80000, owned: 275, year: 365 }, { cents: 5041, owned: 92, year: 92 }))
})

test('Kaufjahr: Der Rest des Hauptzählers folgt den Tagen ohne Messwert in der Besitzzeit (#1434, #1469, #1475)', () => {
  const read = (meterId: string, ...points: [string, number][]) => points.map(([date, value]) => ({ id: `${meterId}${date}`, meterId, date, value }))
  const gauge = (id: string, unitId: string | null) => ({ id, propertyId: H, unitId, type: 'kaltwasser' as const, name: id, unit: 'm³' })
  const [FROM, MID, TO] = ['2025-12-31', '2026-06-30', '2026-12-31']
  const water = item('p', { key: 'meter', meterType: 'kaltwasser', category: 'Wasser/Abwasser', amountCents: 100000, roomSplit: 'persons' })
  // Wasser 1.000 €, Hauptzähler 100 m³ (ab Juli 40), A 40 (10), R 9 m³ bis 30.09. abgelesen, danach fehlt die Ablesung, das eigene uS hat
  // keinen Zähler. Rest 51 m³, alle Wohnungen gleich groß: 365 eigene Tage ohne Messwert, 92 von R. Eigenanteil 51 × 365/457 = 40,73 m³.
  // Gekauft am 01.07.: R misst 9 × 92/273 = 3,03 m³, Rest 26,97 m³, davon eigen 184 von 276 Tagen = 17,98 m³.
  const gap = stock([unit('uA', CHEAP), unit('uR'), unit('uS', OWN)], [tenancy('A'), tenancy('R')], [water], { ...boughtOn('2026-07-01'), meters: [gauge('hz', null), gauge('za', 'uA'), gauge('zr', 'uR')],
    readings: [...read('hz', [FROM, 0], [MID, 60], [TO, 100]), ...read('za', [FROM, 0], [MID, 30], [TO, 40]), ...read('zr', [FROM, 0], ['2026-09-30', 9])] })
  assert.deepEqual(settled(gap, 'p'), { A: 40000, R: 9000, selfUse: 40733, mainMeterRest: 10267 })
  const [ofR, own] = [(9 * 92) / 273, (51 * 365) / 457]
  assert.equal(shareOf(report(gap), 'p'), ownedShare({ cents: 40000, owned: 10, year: 40 }, { cents: 9000, owned: ofR, year: 9 },
    { cents: 40733, owned: ((30 - ofR) * 2) / 3, year: own }, { cents: 10267, owned: (30 - ofR) / 3, year: 51 - own }))
  // Privat ist in der Besitzzeit derselbe Teil: 17,98 von 40 m³.
  assert.equal(booked(gap)[1], Math.round((100000 * ((30 - ofR) * 2)) / 3 / 40))
  // 1.200 €, Hauptzähler 12 m³ (ab Juli 4), A 8 (2), Wohnung W 2 m³, in deren Zimmern niemand Personen trägt; Rest im Verhältnis der
  // Zähler: A 960 €, W 240 €. Gekauft am 01.07.: W 2 × 184/365 = 1,01 m³, A also 2 von 3,01 Teilen.
  const rooms = stock([unit('uA', CHEAP), unit('w', { areaM2: 40, participates: false }), unit('uZ1', { areaM2: 20, parentUnitId: 'w' }), unit('uZ2', { ...OWN, selfPersons: 0, areaM2: 20, parentUnitId: 'w' })],
    [tenancy('A'), tenancy('Z1', { persons: 0 })], [{ ...water, amountCents: 120000, meterRest: { referenceMeterId: null, behindMeterIds: null, key: 'meter', unitIds: null, subMeters: [] } }], { ...boughtOn('2026-07-01'),
      meters: [gauge('hz', null), gauge('za', 'uA'), gauge('zw', 'w')], readings: [...read('hz', [FROM, 0], [MID, 8], [TO, 12]), ...read('za', [FROM, 0], [MID, 6], [TO, 8]), ...read('zw', [FROM, 0], [TO, 2])] })
  assert.deepEqual(settled(rooms, 'p'), { A: 96000, outsideUnit: 24000 })
  const [ofW, ofA] = [(2 * 184) / 365, 2]
  assert.equal(shareOf(report(rooms), 'p'), Math.round((120000 * ofA) / (ofA + ofW)))
  // Dazu ein Zwischenzähler mit 1 m³ (ab Juli 0,5), den der Vermieter trägt: Rest 1 m³, ab Juli 4 − 3,01 − 0,5 = 0,49 m³ auf 3,01 m³.
  const tap = { ...rooms, costItems: rooms.costItems.map((i) => ({ ...i, meterRest: { referenceMeterId: null, behindMeterIds: null, key: 'meter' as const, unitIds: null, subMeters: [{ meterId: 'garten', target: 'landlord' as const }] } })),
    meters: [...rooms.meters, { ...gauge('garten', null), scope: 'common' as const }], readings: [...rooms.readings, ...read('garten', [FROM, 0], [MID, 0.5], [TO, 1])] }
  assert.deepEqual(settled(tap, 'p'), { A: 88000, outsideUnit: 22000, mainMeterRest: 10000 })
  assert.equal(shareOf(report(tap), 'p'), Math.round((120000 * ofA * (1 + (3.5 - ofA - ofW) / (ofA + ofW))) / 4))
})

test('Eigene Einheit ohne Personenzahl: Garage, nur ein Teil des Jahres, Vorwegabzug und Rest-Cent (#1424)', () => {
  const shares = (units: Unit[], tenancies: Tenancy[], costItem = WASTE) => settled(stock(units, tenancies, [costItem]), 'p')
  const half = tenancy('B', { end: '2026-06-30' })
  // B bis 30.06., dann leer: 181 und 184 Tage. Die eigene Garage hat keinen Haushalt, der Leerstand bleibt Leerstand.
  assert.deepEqual(shares([unit('uS', { ...OWN, areaM2: 0 }), unit('uB')], [half]), { B: 18100, vacancy: 18400 })
  // Eigennutzung im Januar und ab 01.07.; dazwischen T in uS. uB steht bis 30.06. leer und gehört dann nicht mehr zur Abrechnung. Vom
  // 01.07. an trägt niemand Personen: 184,00 € privat. Bis dahin 181,00 € auf 181 leere und 150 Tage von T; neben der Eigennutzung
  // leer sind 31 Tage: 181 × 31/331 = 16,95 €.
  const some = shares([unit('uS', { ...OWN, usageChanges: [{ from: '2026-02-01', usage: 'vermietet' }, { from: '2026-07-01', usage: 'eigen' }] }), unit('uB', { usageChanges: [{ from: '2026-07-01', usage: 'ausgenommen' }] })],
    [tenancy('T', { unitId: 'uS', start: '2026-02-01', end: '2026-06-30' })])
  assert.equal(some.T, 8202)
  near(some.selfUse ?? 0, 18400 + (18100 * 31) / 331, 1, 'privat')
  near(some.vacancy ?? 0, (18100 * 150) / 331, 1, 'Leerstand')
  // 40 % vorweg an den Laden (146,00 €), vom Rest (219,00 €) B 181/365 = 108,60 €, neben der Eigennutzung leer 110,40 €.
  assert.deepEqual(shares([unit('uS', OWN), unit('uB', { kind: 'wohnung' }), unit('uG', { kind: 'gewerbe' })], [half, tenancy('G')], { ...WASTE, commercialShare: { mode: 'percent', basisPoints: 4000 } }), { B: 10860, G: 14600, selfUse: 11040 })
  // Dasselbe, der Laden wird am 31.12. zur Wohnung: G zählt einen Tag mit, B 181, leer 184 von 366 Personentagen.
  const converted = shares([unit('uS', OWN), unit('uB', { kind: 'wohnung' }), unit('uG', { kind: 'gewerbe', kindChanges: [{ from: '2026-12-31', kind: 'wohnung' }] })], [half, tenancy('G')], { ...WASTE, commercialShare: { mode: 'percent', basisPoints: 4000 } })
  assert.equal(converted.vacancy ?? 0, 0)
  near(converted.selfUse ?? 0, (21900 * 184) / 366, 1, 'privat nach Umbau')
  // 1 € auf A, B und eine leere Wohnung: Der übrige Cent liegt beim Vermieter und geht ganz mit, kein Rest als Leerstand.
  assert.deepEqual(shares([unit('uS', OWN), unit('uA'), unit('uB'), unit('uC')], [tenancy('A'), tenancy('B')], { ...WASTE, amountCents: 100 }), { A: 33, B: 33, selfUse: 34 })
  // Eine Einheit ohne Fläche, in der nur während Ihrer Eigennutzung jemand mit Personen eingetragen war, ist danach keine leere Wohnung.
  const shed = unit('uX', { ...OWN, areaM2: 0, selfPersons: 0, usageChanges: [{ from: '2026-07-01', usage: 'vermietet' }] })
  for (const x of [tenancy('X', { end: '2026-03-31' }), tenancy('X', { end: '2026-09-30', personHistory: [{ from: '2024-01-01', persons: 1 }, { from: '2026-07-01', persons: 0 }] })]) {
    assert.equal(shares([unit('uA'), shed], [tenancy('A'), x]).vacancy ?? 0, 0)
  }
})

test('Wohnung mit Zimmern ohne Personen: Ihren Teil am Allgemeinverbrauch zahlt kein anderer Mieter (#1475)', () => {
  // Wasser 1.200 €, Hauptzähler 12 m³, A 8 m³, Wohnung W 2 m³ mit einem Mieter ohne Personen und dem eigenen Zimmer; der Rest von 2 m³ im
  // Verhältnis der Zähler: A 8 von 10 = 960 €, W 240 €. Bisher zahlte A den ganzen Rest (1.000 €).
  const reads = (meterId: string, value: number) => [{ id: `${meterId}0`, meterId, date: '2025-12-31', value: 0 }, { id: `${meterId}1`, meterId, date: '2026-12-31', value }]
  const gauge = (id: string, unitId: string | null) => ({ id, propertyId: H, unitId, type: 'kaltwasser' as const, name: id, unit: 'm³' })
  const water = item('p', { key: 'meter', meterType: 'kaltwasser', category: 'Wasser/Abwasser', amountCents: 120000, roomSplit: 'persons', meterRest: { referenceMeterId: null, behindMeterIds: null, key: 'meter', unitIds: null, subMeters: [] } })
  const run = (own: Partial<Unit>, persons: number) => settled(stock([unit('uA'), unit('w', { areaM2: 40, participates: false }), unit('uZ1', { areaM2: 20, parentUnitId: 'w' }), unit('uZ2', { ...OWN, areaM2: 20, parentUnitId: 'w', ...own })],
    [tenancy('A'), tenancy('Z1', { persons })], [water], { meters: [gauge('hz', null), gauge('za', 'uA'), gauge('zw', 'w')], readings: [...reads('hz', 12), ...reads('za', 8), ...reads('zw', 2)] }), 'p')
  // Fehlt die eigene Personenzahl, sind die 240 € ganz privat (#1450); mit eingetragener 0 bleiben sie abziehbar beim Vermieter.
  assert.deepEqual(run({}, 0), { A: 96000, selfUse: 24000 })
  assert.deepEqual(run({ selfPersons: 0 }, 0), { A: 96000, outsideUnit: 24000 })
  assert.deepEqual(run({ selfPersons: 1 }, 1), { A: 96000, Z1: 12000, selfUse: 12000 })
})

// ---------- Gerätetage ----------

type Device = NonNullable<TaxSource['equipment']>[number]
const device = (id: string, unitId: string, quantity: number, over: Partial<Device> = {}): Device =>
  ({ id, propertyId: H, unitId, kind: 'smokeAlarm', label: 'RWM', quantity, installedOn: '2020-01-01', removedOn: null, ownership: 'owned', responsible: 'landlord', tenantReimbursed: false, ...over })
const ALARMS = item('d', { key: 'devices', deviceKind: 'smokeAlarm', category: 'Sonstige Betriebskosten' })

test('Nach Geräten: Ein Gerät zählt mit seinen Tagen im Jahr, sobald es im Jahr dazukommt oder wegfällt; andere Arten und Geräte des Mieters zählen nicht', () => {
  // Rauchwarnmelder, 1.200 €. A hat 2 Melder das ganze Jahr: 730 Gerätetage, 368 in der Besitzzeit. B wohnt auch das ganze Jahr;
  // seine Melder wechseln im Jahr. Anteil A = 1.200 € × 368 / (368 + Gerätetage von B in der Besitzzeit), bis auf den Cent, um den
  // die Abrechnung rundet (im ersten Fall 799,99 € statt 800,00 €). Nach Tagen der Mieter gezählt bliebe es beim Anteil des
  // Jahres, 1.200 € × 730 / (730 + Gerätetage von B im Jahr).
  const cases: { what: string; ofB: Device; year: number; owned: number; ofA?: Partial<Device> }[] = [
    { what: '2 Melder, eingebaut am 01.10.', ofB: device('b', 'uB', 2, { installedOn: '2026-10-01' }), year: 184, owned: 184 },
    { what: '2 Melder, eingebaut am 01.10., Ausbau erst 2027', ofB: device('b', 'uB', 2, { installedOn: '2026-10-01', removedOn: '2027-06-30' }), year: 184, owned: 184 },
    { what: '100 Melder, eingebaut am 31.12.', ofB: device('b', 'uB', 100, { installedOn: '2026-12-31' }), year: 100, owned: 100 },
    { what: '2 Melder, ausgebaut am 31.03.', ofB: device('b', 'uB', 2, { removedOn: '2026-03-31' }), year: 180, owned: 0 },
    { what: '2 Melder, ausgebaut am 31.03., die von A erst 2027', ofB: device('b', 'uB', 2, { removedOn: '2026-03-31' }), year: 180, owned: 0, ofA: { removedOn: '2027-06-30' } },
    { what: '2 Melder ohne Einbaudatum, ausgebaut am 31.03.', ofB: device('b', 'uB', 2, { installedOn: null, removedOn: '2026-03-31' }), year: 180, owned: 0 },
    { what: 'kein Melder mit Einbaudatum, die von B ausgebaut am 31.03.', ofB: device('b', 'uB', 2, { installedOn: null, removedOn: '2026-03-31' }), year: 180, owned: 0, ofA: { installedOn: null } },
    { what: '100 Melder, ausgebaut am 01.01.', ofB: device('b', 'uB', 100, { removedOn: '2026-01-01' }), year: 100, owned: 0 },
  ]
  for (const c of cases) {
    // Dazu bei B seit dem 01.10. fünf Herde und fünf eigene Melder des Mieters: Beide zählen nicht.
    const others = [device('herd', 'uB', 5, { kind: 'stove', installedOn: '2026-10-01' }), device('eigen', 'uB', 5, { ownership: 'tenant', installedOn: '2026-10-01' })]
    const s = stock([unit('uA', CHEAP), unit('uB')], [tenancy('A'), tenancy('B')], [ALARMS], { equipment: [device('a', 'uA', 2, c.ofA), c.ofB, ...others] })
    const ofA = Math.round(120000 * 730 / (730 + c.year))
    assert.deepEqual(settled(s, 'd'), { A: ofA, B: 120000 - ofA }, `${c.what}: Abrechnung des Jahres`)
    assert.equal(shareOf(report(s), 'd'), ownedShare({ cents: ofA, owned: 368, year: 730 }, { cents: 120000 - ofA, owned: c.owned, year: c.year }), c.what)
  }
})

test('Nach Geräten in einer Wohnung mit Zimmern: Geräte der Wohnung gehen nach Fläche auf die Zimmer, eigene Geräte eines Zimmers kommen dazu', () => {
  // A 2 Melder (730 Gerätetage, 368 in der Besitzzeit). Die Wohnung hat 2 Melder, je Zimmer (gleich groß) einer. Zimmer 1 hat seit
  // dem 01.10. einen eigenen dazu: 365 + 92 = 457, in der Besitzzeit 184 + 92 = 276. Zimmer 2: 365, in der Besitzzeit 184.
  // Anteil A = 1.200 € × 368 / (368 + 276 + 184) = 533,33 €.
  const units = [unit('uA', CHEAP), unit('wg', { areaM2: 40 }), unit('uZ1', { areaM2: 20, parentUnitId: 'wg' }), unit('uZ2', { areaM2: 20, parentUnitId: 'wg' })]
  const s = stock(units, [tenancy('A'), tenancy('Z1'), tenancy('Z2')], [ALARMS], { equipment: [device('a', 'uA', 2), device('w', 'wg', 2), device('z', 'uZ1', 1, { installedOn: '2026-10-01' })] })
  assert.deepEqual(settled(s, 'd'), { A: Math.round(120000 * 730 / 1552), Z1: Math.round(120000 * 457 / 1552), Z2: Math.round(120000 * 365 / 1552) })
  assert.equal(shareOf(report(s), 'd'), 53333)
})

// ---------- Verbrauch: Wohnungszähler, Hauptzähler und sein Rest ----------

type Meter = TaxSource['meters'][number]
const D0 = '2025-12-31'
const MID = '2026-06-30'
const D1 = '2026-12-31'
const meter = (id: string, unitId: string | null, type: Meter['type'] = 'kaltwasser', unitOf = 'm³'): Meter => ({ id, propertyId: H, name: id, unitId, type, unit: unitOf })
const read = (meterId: string, ...steps: [string, number][]): TaxSource['readings'] => steps.map(([date, value]) => ({ id: `${meterId}@${date}`, meterId, date, value }))
// Stand 0 am 31.12.2025, `half` am 30.06., `half + rest` am 31.12.2026: Verbrauch vor und in der Besitzzeit.
const halves = (meterId: string, half: number, rest: number): TaxSource['readings'] => read(meterId, [D0, 0], [MID, half], [D1, half + rest])
const WATER = item('w', { key: 'meter', meterType: 'kaltwasser', category: 'Wasser/Abwasser', amountCents: 12000000 })
const SELF = { participates: false, selfUsed: true, selfPersons: 1 }

test('Nach Verbrauch mit Hauptzähler: Der Rest gehört der selbstgenutzten Wohnung ohne Zähler und zählt mit dem, was der Hauptzähler in der Besitzzeit über die Wohnungszähler hinaus misst', () => {
  // Wasser 120.000 €. Hauptzähler: 60 m³ bis 30.06., 13,5 m³ danach, zusammen 73,5 m³. A (Zähler in Litern): 30 und 10 m³, in der
  // Besitzzeit also 10 von 40. Am Haus und bei A hängt je ein Stromzähler, der mit Wasser nichts zu tun hat.
  const base = { meters: [meter('hz', null), meter('hs', null, 'strom', 'kWh'), meter('za', 'uA', 'kaltwasser', 'l'), meter('sa', 'uA', 'strom', 'kWh')],
    readings: [...halves('hz', 60, 13.5), ...halves('hs', 8000, 1000), ...halves('za', 30000, 10000), ...read('sa', [D0, 0], [D1, 5000])] }
  const ofA = (cents: number): Part => ({ cents, owned: 10, year: 40 })
  const warm = { meters: [meter('ws', 'uS', 'warmwasser')], readings: halves('ws', 2, 3) }
  const cold = (...steps: [string, number][]) => ({ meters: [meter('ks', 'uS')], readings: read('ks', ...steps) })
  const cases: { what: string; more?: Unit[]; tenants?: Tenancy[]; main?: TaxSource['readings']; ofS: { meters: Meter[]; readings: TaxSource['readings'] }; settled: Record<string, number>; others: Part[] }[] = [
    // S misst nur Warmwasser (2 und 3 m³) und hat sonst keinen Zähler: Ihr gehört der Rest, 73,5 − 40 − 5 = 28,5 m³, davon 13,5 − 10 − 3
    // = 0,5 m³ in der Besitzzeit. Eigenanteil 33,5 m³, in der Besitzzeit 3 + 0,5 = 3,5.
    { what: 'Warmwasserzähler, Rest ganz Eigenanteil', ofS: warm, settled: { A: 6530612, selfUse: 5469388 }, others: [{ cents: 5469388, owned: 3.5, year: 33.5 }] },
    // Dazu eine vermietete Wohnung ohne Zähler, gleich groß: Der Rest (28,5 m³, in der Besitzzeit 0,5) wird hälftig geschätzt (#1469).
    // Eigenanteil sind das Warmwasser (5 m³, in der Besitzzeit 3) und 14,25 m³ (0,25): 19,25 von 73,5 m³ = 31.428,57 €.
    { what: 'Rest geschätzt geteilt', more: [unit('uR')], tenants: [tenancy('R')], ofS: warm, settled: { A: 6530612, selfUse: 3142857, mainMeterRest: 2326531 },
      others: [{ cents: 3142857, owned: 3.25, year: 19.25 }, { cents: 2326531, owned: 0.25, year: 14.25 }] },
    // S hat einen Kaltwasserzähler, der nie abgelesen wurde: kein Zähler. Rest 33,5 m³, in der Besitzzeit 13,5 − 10 = 3,5.
    { what: 'Zähler ohne Ablesung', ofS: cold(), settled: { A: 6530612, selfUse: 5469388 }, others: [{ cents: 5469388, owned: 3.5, year: 33.5 }] },
    // S hat einen Kaltwasserzähler mit 20 m³, der nur einen Teil des Jahres abgelesen ist: Der Verbrauch der übrigen Zeit steckt im
    // Rest von 73,5 − 60 = 13,5 m³ und ist wie ohne Zähler Eigenanteil (#1471), zusammen 33,5 m³. In der Besitzzeit: bis 30.09.
    // abgelesen 20 × 92/273 = 6,74 m³, mehr als der Hauptzähler über A hinaus misst (3,5), also kein Rest; ab 31.03. abgelesen
    // 20 × 184/275 = 13,38 m³, nur am 31.12. abgelesen 20 m³, ebenso.
    { what: 'abgelesen bis 30.09.', ofS: cold([D0, 0], ['2026-09-30', 20]), settled: { A: 6530612, selfUse: 5469388 }, others: [{ cents: 5469388, owned: 20 * 92 / 273, year: 33.5 }] },
    { what: 'abgelesen ab 31.03.', ofS: cold(['2026-03-31', 0], [D1, 20]), settled: { A: 6530612, selfUse: 5469388 }, others: [{ cents: 5469388, owned: 20 * 184 / 275, year: 33.5 }] },
    // Der Hauptzähler ist erst ab dem 15.01. abgelesen und taugt nicht als Basis: Verteilt wird über die Zähler der Wohnungen
    // (40 + 5 m³), einen Rest gibt es nicht, Eigenanteil ist das Warmwasser (5 m³, in der Besitzzeit 3).
    { what: 'Hauptzähler deckt das Jahr nicht', main: read('hz', ['2026-01-15', 0], [MID, 56.5], [D1, 70]), ofS: warm, settled: { A: 10666667, selfUse: 1333333 }, others: [{ cents: 1333333, owned: 3, year: 5 }] },
    { what: 'abgelesen nur am 31.12.', ofS: cold(['2026-12-30', 0], [D1, 20]), settled: { A: 6530612, selfUse: 5469388 }, others: [{ cents: 5469388, owned: 20, year: 33.5 }] },
  ]
  for (const c of cases) {
    const s = stock([unit('uA', CHEAP), unit('uS', SELF), ...(c.more ?? [])], [tenancy('A'), ...(c.tenants ?? [])], [WATER], { meters: [...base.meters, ...c.ofS.meters], readings: [...base.readings.filter((r) => c.main === undefined || r.meterId !== 'hz'), ...(c.main ?? []), ...c.ofS.readings] })
    assert.deepEqual(settled(s, 'w'), c.settled, `${c.what}: Abrechnung des Jahres`)
    // Ein Cent Spielraum: Im zweiten Fall liegt der Wert genau auf einem halben Cent.
    near(shareOf(report(s), 'w'), ownedShare(ofA(c.settled.A ?? NaN), ...c.others), 1, c.what)
  }
  // Die ersten drei ergeben 88.888,89 €.
  assert.equal(ownedShare(ofA(6530612), { cents: 5469388, owned: 3.5, year: 33.5 }), 8888889)
})

test('Nach Verbrauch mit Hauptzähler in MWh: Ohne selbstgenutzte Wohnung ohne Zähler zählt die Eigennutzung nur mit ihrem eigenen Verbrauch', () => {
  // Allgemeinstrom nach Zählern, 1.200 €. Hauptzähler 0,6 und 0,3 MWh; A 0,2 und 0,1 MWh; die selbstgenutzte Wohnung gleichmäßig
  // 0,3 MWh. Beide Wohnungen sind gemessen, verteilt wird über ihre Zähler (0,6 MWh): je 600 €. In der Besitzzeit A 0,1 von 0,3,
  // die Eigennutzung 184 von 365 Tagen.
  const power = item('s', { key: 'meter', meterType: 'strom', category: 'Beleuchtung/Allgemeinstrom' })
  const s = stock([unit('uA', CHEAP), unit('uS', SELF)], [tenancy('A')], [power], {
    meters: [meter('hm', null, 'strom', 'MWh'), meter('ma', 'uA', 'strom', 'MWh'), meter('ms', 'uS', 'strom', 'MWh')],
    readings: [...halves('hm', 0.6, 0.3), ...halves('ma', 0.2, 0.1), ...read('ms', [D0, 0], [D1, 0.3])],
  })
  assert.deepEqual(settled(s, 's'), { A: 60000, selfUse: 60000 })
  assert.equal(shareOf(report(s), 's'), ownedShare({ cents: 60000, owned: 0.1, year: 0.3 }, { cents: 60000, owned: 184, year: 365 }))
})

test('Nach Verbrauch, Zähler einer Wohnung mit Zimmern: Der Teil eines Zimmers hat neben gemessenem Verbrauch anderer Wohnungen sein richtiges Gewicht', () => {
  // Wasser 120.000 €. A misst 30 und 10 m³ (in der Besitzzeit 10 von 40). B misst 12 und 8 m³, die Wohnung ist bis 30.09. leer:
  // Leerstand 12 + 8 × 92/184 = 16 m³, davon 4 in der Besitzzeit; Mieter B (ab 01.10.) 4 m³, alle in der Besitzzeit. Die Wohnung mit
  // zwei gleich großen Zimmern misst `flat` m³ für das Jahr, geteilt wird nach Tagen des Jahres, nicht nach Messung. Zimmer 1:
  // 2 Personen, ganzjährig (184 von 365 Tagen in der Besitzzeit). Zimmer 2: bis 31.03. leer (90 Tage, keiner in der Besitzzeit), dann
  // 1 Person (275 Tage, davon 184).
  const cases: { what: string; split: 'area' | 'persons'; flat: [number, number]; settled: Record<string, number>; emptyRoom: number }[] = [
    // Nach Fläche: je Zimmer 30 m³; der Leerstand von Zimmer 2 ist 30 × 90/365 = 7,3973 m³. 100.000 Cent je m³.
    { what: 'nach Fläche', split: 'area', flat: [20, 40], emptyRoom: 30 * 90 / 365, settled: { A: 4000000, B: 400000, Z1: 3000000, Z2: 2260274, vacancy: 2339726 } },
    // Nach Personen: 730 + 90 (eine Person je Leerstandstag) + 275 = 1.095 Personentage; Zimmer 1 40 m³, Leerstand 60 × 90/1.095 = 4,9315 m³.
    { what: 'nach Personen', split: 'persons', flat: [20, 40], emptyRoom: 60 * 90 / 1095, settled: { A: 4000000, B: 400000, Z1: 4000000, Z2: 1506849, vacancy: 2093151 } },
    // Die Wohnung misst nur 0,9 m³: Leerstand von Zimmer 2 0,9 × 90/1.095 = 0,074 m³; 12.000.000 / 60,9 Cent je m³.
    { what: 'nach Personen, 0,9 m³', split: 'persons', flat: [0.3, 0.6], emptyRoom: 0.9 * 90 / 1095, settled: { A: 7881773, B: 788177, Z1: 118227, Z2: 44538, vacancy: 3167285 } },
  ]
  for (const c of cases) {
    const units = [unit('uA', CHEAP), unit('uB'), unit('wg', { areaM2: 40 }), unit('uZ1', { areaM2: 20, parentUnitId: 'wg' }), unit('uZ2', { areaM2: 20, parentUnitId: 'wg' })]
    const tenancies = [tenancy('A'), tenancy('B', { start: '2026-10-01' }), tenancy('Z1', { persons: 2 }), tenancy('Z2', { start: '2026-04-01' })]
    const s = stock(units, tenancies, [{ ...WATER, roomSplit: c.split }], { meters: [meter('ma', 'uA'), meter('mb', 'uB'), meter('mw', 'wg')], readings: [...halves('ma', 30, 10), ...halves('mb', 12, 8), ...halves('mw', ...c.flat)] })
    assert.deepEqual(settled(s, 'w'), c.settled, `${c.what}: Abrechnung des Jahres`)
    const of = (id: string): number => c.settled[id] ?? assert.fail(id)
    const want = ownedShare({ cents: of('A'), owned: 10, year: 40 }, { cents: of('B'), owned: 4, year: 4 }, { cents: of('Z1'), owned: 184, year: 365 }, { cents: of('Z2'), owned: 184, year: 275 },
      { cents: of('vacancy'), owned: 4, year: 16 + c.emptyRoom })
    assert.equal(shareOf(report(s), 'w'), want, c.what)
  }
})

test('Nach Verbrauch, Zähler in Litern neben Zählern in m³: umgerechnet wird auch der Zähler, der das Jahr nur zum Teil deckt', () => {
  // Wasser 120.000 €. A hat einen Kaltwasserzähler in Litern mit 30.000 l über einen Teil des Jahres und einen Warmwasserzähler
  // (1 und 5 m³), zusammen 36 m³; B misst gleichmäßig 24 m³ (184 von 365 Tagen in der Besitzzeit). A 72.000 €, B 48.000 €.
  const cases: { what: string; steps: [string, number][]; owned: number }[] = [
    // Abgelesen vom 31.12. bis 30.09. (273 Tage): in der Besitzzeit 30 × 92/273 m³ kalt und 5 m³ warm.
    { what: 'bis 30.09.', steps: [[D0, 0], ['2026-09-30', 30000]], owned: 30 * 92 / 273 + 5 },
    // Abgelesen vom 31.03. bis 31.12. (275 Tage): 30 × 184/275 m³ kalt und 5 m³ warm.
    { what: 'ab 31.03.', steps: [['2026-03-31', 0], [D1, 30000]], owned: 30 * 184 / 275 + 5 },
  ]
  for (const c of cases) {
    const s = stock([unit('uA', CHEAP), unit('uB')], [tenancy('A'), tenancy('B')], [WATER], {
      meters: [meter('ka', 'uA', 'kaltwasser', 'l'), meter('wa', 'uA', 'warmwasser'), meter('mb', 'uB')], readings: [...read('ka', ...c.steps), ...halves('wa', 1, 5), ...read('mb', [D0, 0], [D1, 24])],
    })
    assert.deepEqual(settled(s, 'w'), { A: 7200000, B: 4800000 }, `${c.what}: Abrechnung des Jahres`)
    assert.equal(shareOf(report(s), 'w'), ownedShare({ cents: 7200000, owned: c.owned, year: 36 }, { cents: 4800000, owned: 184, year: 365 }), c.what)
  }
})

// ---------- Gewicht je Tag: Fläche, freier Schlüssel, Einheiten ----------

test('Fläche, freier Schlüssel und Einheiten: Der Leerstand mehrerer Wohnungen zählt mit dem Gewicht jeder einzelnen', () => {
  // A wohnt das ganze Jahr. uV1 (30 m²) ist bis 30.09. leer (273 Tage, davon 92 in der Besitzzeit), dann Mieter V1 (92 Tage, alle
  // in der Besitzzeit). uV2 (0 m²) ist bis 30.06. vermietet und danach leer (184 Tage, alle in der Besitzzeit). Die Wohnung mit
  // zwei Zimmern (je 20 m² wirksam, je eine halbe Einheit): Zimmer 1 ganzjährig vermietet, Zimmer 2 bis 31.03. leer (90 Tage,
  // keiner in der Besitzzeit), dann vermietet (275 Tage, davon 184). Jeder Empfänger zählt hier mit Gewicht mal Tagen, und weil A
  // das ganze Jahr wohnt, bleibt sein Anteil der des Jahres, solange jedes Gewicht stimmt:
  //   Fläche (120 m², 43.800 €, 1 € je m² und Tag): A 50 × 365 = 18.250 €, in der Besitzzeit 9.200 €; V1 2.760 €; Zimmer je 3.680 €;
  //     Leerstand (30 × 273 + 20 × 90 = 9.990 €, uV2 hat keine Fläche) 30 × 92 = 2.760 €; zusammen 22.080 € = 120 × 184.
  //   Frei (A 10 %, uV1 30 %, 36.500 €): A 3.650 €, in der Besitzzeit 1.840 €; V1 2.760 €; Leerstand uV1 8.190 € × 92/273
  //     = 2.760 €; der nicht verteilte Rest von 60 % (21.900 €) nach Tagen 11.040 €; zusammen 18.400 €.
  //   Einheiten (4 Einheiten, 14.600 €, 10 € je Einheit und Tag): A 3.650 €, in der Besitzzeit 1.840 €; V1 920 €; V2 0 €; Zimmer je
  //     920 €; Leerstand (2.730 + 1.840 + 450 = 5.020 €) 920 + 1.840 + 0 = 2.760 €; zusammen 7.360 € = 4 × 184 × 10.
  const units = [unit('uA', CHEAP), unit('uV1', { areaM2: 30 }), unit('uV2', { areaM2: 0 }), unit('wg', { areaM2: 40 }), unit('uZ1', { areaM2: 20, parentUnitId: 'wg' }), unit('uZ2', { areaM2: 20, parentUnitId: 'wg' })]
  const tenancies = [tenancy('A'), tenancy('V1', { start: '2026-10-01' }), tenancy('V2', { end: '2026-06-30' }), tenancy('Z1'), tenancy('Z2', { start: '2026-04-01' })]
  const s = stock(units, tenancies, [item('fl', { amountCents: 4380000 }), item('fr', { key: 'custom', customShares: { uA: 10, uV1: 30 }, amountCents: 3650000 }), item('ei', { key: 'units', amountCents: 1460000 })])
  assert.deepEqual(settled(s, 'fl'), { A: 1825000, V1: 276000, Z1: 730000, Z2: 550000, vacancy: 999000 })
  assert.deepEqual(settled(s, 'fr'), { A: 365000, V1: 276000, customRest: 2190000, vacancy: 819000 })
  assert.deepEqual(settled(s, 'ei'), { A: 365000, V1: 92000, V2: 181000, Z1: 182500, Z2: 137500, vacancy: 502000 })
  const r = report(s)
  assert.deepEqual([shareOf(r, 'fl'), shareOf(r, 'fr'), shareOf(r, 'ei')], [1825000, 365000, 365000])
})

// ---------- Einheiten, die im Jahr zeitweise außerhalb der Abrechnungseinheit sind ----------

const outFrom = (from: string, backOn?: string): NonNullable<Unit['usageChanges']> => [{ from, usage: 'ausgenommen' }, ...(backOn ? [{ from: backOn, usage: 'vermietet' as const }] : [])]
// Bis 31.03. außerhalb, ab 01.04. vermietet.
const LATE = { participates: false, usageChanges: [{ from: '2026-04-01', usage: 'vermietet' as const }] }

test('Zeitweise außerhalb: Die Abrechnung teilt erst nach Tagen auf die Abschnitte gleicher Basis, dann nach Gewicht; die Besitzzeit zählt ebenso', () => {
  // Vier Wohnungen je 50 m², 438.000 € (1.200 € je Tag), nur für diese vier. uX ist vom 01.04. bis 30.09. außerhalb, uY am 31.12.,
  // uW bis zum 31.03. Abschnitte: Januar bis März (90 Tage, A, X, Y), April bis September (183 Tage, A, Y, W), 01.10. bis 30.12.
  // (91 Tage, alle vier), der 31.12. (A, X, W). Je Tag trägt eine Wohnung ein Drittel bzw. ein Viertel:
  //   A 30 + 61 + 22,75 + 1/3 = 114,0833 Tage, in der Besitzzeit (ab 01.07.) 92/3 + 22,75 + 1/3 = 53,75
  //   X (Mieter bis 31.03.) 30, in der Besitzzeit 0; uX danach leer: 22,75 + 1/3 = 23,0833, alle in der Besitzzeit
  //   Y 30 + 61 + 22,75 = 113,75, in der Besitzzeit 53,4167; W (ab 01.04.) 61 + 22,75 + 1/3 = 84,0833, in der Besitzzeit 53,75
  // Zusammen 365 Tage, in der Besitzzeit 184. Anteil A = 438.000 € × 53,75 / 184 = 127.948,37 €.
  const flat = [unit('wg', { areaM2: 40 }), unit('uZ1', { areaM2: 20, parentUnitId: 'wg' }), unit('uZ2', { areaM2: 20, parentUnitId: 'wg' })]
  const units = [unit('uA', CHEAP), unit('uX', { usageChanges: outFrom('2026-04-01', '2026-10-01') }), unit('uY', { usageChanges: outFrom('2026-12-31') }), unit('uW', LATE), ...flat]
  const tenancies = [tenancy('A'), tenancy('X', { end: '2026-03-31' }), tenancy('Y'), tenancy('W', { start: '2026-04-01' }), tenancy('Z1'), tenancy('Z2')]
  // Dazu nach Einheiten nur für A und Y (die Wohnung mit Zimmern nimmt nicht teil): bis 30.12. je die Hälfte, am 31.12. A allein.
  // A 182 + 1 = 183 Tage, in der Besitzzeit 91,5 + 1 = 92,5; Y 182, in der Besitzzeit 91,5. Anteil A = 438.000 € × 92,5 / 184 = 220.190,22 €.
  const s = stock(units, tenancies, [item('pa', { amountCents: 43800000, participantUnitIds: ['uA', 'uX', 'uY', 'uW'] }), item('pu', { key: 'units', amountCents: 43800000, participantUnitIds: ['uA', 'uY'] })])
  assert.deepEqual(settled(s, 'pa'), { A: 13690000, X: 3600000, Y: 13650000, W: 10090000, vacancy: 2770000 })
  assert.deepEqual(settled(s, 'pu'), { A: 21960000, Y: 21840000 })
  const r = report(s)
  assert.deepEqual([shareOf(r, 'pa'), shareOf(r, 'pu')], [Math.round(43800000 * 53.75 / 184), Math.round(43800000 * 92.5 / 184)])
  // Ein einziger Wechsel: uX ab 01.10. außerhalb, zwei Wohnungen. A 273/2 + 92 = 228,5 Tage, in der Besitzzeit 46 + 92 = 138; X 136,5,
  // in der Besitzzeit 46. Anteil A = 438.000 € × 138 / 184 = 328.500,00 €.
  const one = stock([unit('uA', CHEAP), unit('uX', { usageChanges: outFrom('2026-10-01') })], [tenancy('A'), tenancy('X')], [item('pa', { amountCents: 43800000 })])
  assert.deepEqual(settled(one, 'pa'), { A: 27420000, X: 16380000 })
  assert.equal(shareOf(report(one), 'pa'), 32850000)
})

test('Zeitweise außerhalb bei Direktzuordnung und freiem Schlüssel: Der Teil der ausgenommenen Tage zählt mit diesen Tagen', () => {
  // A zieht am 01.04. ein, bis 31.03. ist seine Wohnung außerhalb (90 Tage, keiner in der Besitzzeit). uX ist ab 01.10. außerhalb
  // (92 Tage, alle in der Besitzzeit), ihr Mieter X trägt bis 30.09. (273 Tage, davon 92).
  //   Direkt für die Wohnung von A, 36.500 €: A 275 Tage (27.500 €), außerhalb 90 Tage (9.000 €). In der Besitzzeit A 184 Tage,
  //     außerhalb 0: A trägt die ganze Position. Die ausgenommenen Tage von uX gehen die Position nichts an.
  //   Frei, je 50 %, 36.500 €: A 13.750 €, X 13.650 €, außerhalb (90 + 92) × 50 € = 9.100 €. In der Besitzzeit A 9.200 €, X 4.600 €,
  //     außerhalb 92 von 182 Tagen = 4.600 €. Anteil A = 36.500 € × 9.200 / 18.400 = 18.250,00 €.
  // Beides gilt auch für eine Wohnung ohne Fläche.
  for (const areaM2 of [50, 0]) {
    const units = [unit('uA', { ...CHEAP, ...LATE, areaM2 }), unit('uX', { usageChanges: outFrom('2026-10-01') })]
    const s = stock(units, [tenancy('A', { start: '2026-04-01' }), tenancy('X')], [item('dir', { key: 'direct', directUnitId: 'uA', amountCents: 3650000 }), item('cus', { key: 'custom', customShares: { uA: 50, uX: 50 }, amountCents: 3650000 })])
    assert.deepEqual(settled(s, 'dir'), { A: 2750000, outsideUnit: 900000 })
    assert.deepEqual(settled(s, 'cus'), { A: 1375000, X: 1365000, outsideUnit: 910000 })
    const r = report(s)
    assert.deepEqual([shareOf(r, 'dir'), shareOf(r, 'cus')], [3650000, 1825000], `${areaM2} m²`)
  }
})

test('Zeitweise außerhalb, ein Abschnitt ganz ohne Basis: Sein Teil bleibt beim Vermieter und zählt mit seinen eigenen Tagen (#1406)', () => {
  // 36.500 € nach Fläche nur für die Wohnung von A, die bis 31.03. außerhalb ist; A mietet ab 01.04. Von Januar bis März rechnet
  // keine Einheit mit: Die 9.000 € dieser 90 Tage bleiben beim Vermieter (die Abrechnung führt den Rest unter „Leerstand“), A
  // trägt 275 Tage, 27.500 €. Gekauft am 01.07.: Die 90 Tage liegen ganz davor, in der Besitzzeit trägt A allein, 36.500 €.
  const single = stock([unit('uA', { ...CHEAP, ...LATE })], [tenancy('A', { start: '2026-04-01' })], [item('zb', { amountCents: 3650000, participantUnitIds: ['uA'] })])
  assert.deepEqual(settled(single, 'zb'), { A: 2750000, vacancy: 900000 })
  assert.equal(shareOf(report(single), 'zb'), 3650000)
  // 438.000 € (1.200 € je Tag) für zwei Wohnungen je 50 m², beide bis 31.03. außerhalb, uX auch ab 01.10. X mietet ab 01.04.
  // Januar bis März (90 Tage) ohne Basis: 108.000 € beim Vermieter. April bis September (183 Tage) je die Hälfte, danach A allein:
  // A 91,5 + 92 = 183,5 Tage (220.200 €), in der Besitzzeit 46 + 92 = 138; X 91,5 Tage (109.800 €), in der Besitzzeit 46.
  // Anteil A = 438.000 € × 138 / 184 = 328.500,00 €.
  const units = [unit('uA', { ...CHEAP, ...LATE }), unit('uX', { participates: false, usageChanges: [{ from: '2026-04-01', usage: 'vermietet' }, { from: '2026-10-01', usage: 'ausgenommen' }] })]
  const two = stock(units, [tenancy('A', { start: '2026-04-01' }), tenancy('X', { start: '2026-04-01' })], [item('zb', { amountCents: 43800000 })])
  assert.deepEqual(settled(two, 'zb'), { A: 22020000, X: 10980000, vacancy: 10800000 })
  assert.equal(shareOf(report(two), 'zb'), 32850000)
  // Dasselbe nach Einheiten, und mit echtem Leerstand daneben: Zieht X erst am 01.07. ein, ist uX von April bis Juni leer (91 Tage
  // zur Hälfte, 54.600 €, keiner in der Besitzzeit). Beim Vermieter stehen dann 108.000 + 54.600 = 162.600 €, in der Besitzzeit 0.
  // A 138 Tage, X 46 Tage (alle seine): Anteil A wieder 328.500,00 €.
  const empty = stock(units, [tenancy('A', { start: '2026-04-01' }), tenancy('X', { start: '2026-07-01' })], [item('zb', { key: 'units', amountCents: 43800000 })])
  assert.deepEqual(settled(empty, 'zb'), { A: 22020000, X: 5520000, vacancy: 16260000 })
  assert.equal(shareOf(report(empty), 'zb'), 32850000)
})

test('Zeitweise außerhalb, ein Abschnitt nur mit Einheiten ohne Gewicht: Auch sein Teil zählt mit seinen eigenen Tagen (#1406)', () => {
  // Das erste Beispiel von oben, dazu eine teilnehmende Einheit, die beim Schlüssel nichts wiegt. Von Januar bis März ist dann
  // zwar eine Einheit in der Basis, aber die Summe der Gewichte ist 0: Die Abrechnung verteilt in diesem Abschnitt nichts, die
  // 9.000 € der 90 Tage bleiben beim Vermieter, A trägt 27.500 €. Gekauft am 01.07.: Die 90 Tage liegen ganz davor, in der
  // Besitzzeit trägt A allein, 36.500 €, wie ohne die zweite Einheit. Zählte der Rest wie der Durchschnitt der Mieter, wären es
  // 27.500 €.
  const flat = unit('uA', { ...CHEAP, ...LATE })
  const a = [tenancy('A', { start: '2026-04-01' })]
  const cases: [string, Unit[], Item, Partial<TaxSource>, string][] = [
    // Fläche: eine Garage mit 0 m²
    ['Fläche', [flat, unit('uG', { areaM2: 0 })], item('zb', { amountCents: 3650000 }), {}, 'vacancy'],
    // Gemeinschaft nach Miteigentumsanteilen: die zweite Einheit hat keinen
    ['Miteigentumsanteile', [{ ...flat, mea: 100 }, unit('uG', { mea: 0 })], item('zb', { amountCents: 3650000, key: 'external', externalBasis: { measure: 'mea', total: 100, totalCents: 3650000 } }), {}, 'vacancy'],
    // Geräte: Die zweite Wohnung hat keine. Die Abrechnung nennt den Teil „ohne Geräte“ statt Leerstand.
    ['Geräte', [flat, unit('uG')], item('zb', { amountCents: 3650000, key: 'devices', deviceKind: 'smokeAlarm', category: 'Sonstige Betriebskosten' }), { equipment: [device('a', 'uA', 2)] }, 'noDevices'],
  ]
  for (const [name, units, costItem, over, reason] of cases) {
    const s = stock(units, a, [costItem], over)
    assert.deepEqual(settled(s, 'zb'), { A: 2750000, [reason]: 900000 }, name)
    assert.equal(shareOf(report(s), 'zb'), 3650000, name)
  }
})

// ---------- Gradtage ----------

test('Nur Heizung mit freiem Schlüssel: Mieter und Leerstand zählen in der Besitzzeit nach Gradtagen, nicht nach Tagen', () => {
  // Zwei Wohnungen je 50 m², Heizkosten 24.000 € nach Fläche, beim Wechsel nach Gradtagen geteilt. A ganzjährig (1.000 Promille,
  // 12.000 €). B zieht am 01.10. ein: Oktober bis Dezember 80 + 120 + 160 = 360 Promille (4.320 €), der Leerstand davor 640 (7.680 €).
  // Juli bis Dezember sind 40/3 + 40/3 + 30 + 360 = 416,67 Promille: A 5.000 €, B 4.320 €, Leerstand (Juli bis September 56,67
  // von 640 Promille) 680 €, zusammen 10.000 €. Anteil A = 24.000 € × 5.000 / 10.000 = 12.000,00 €. Nach Tagen (184/365) wären es
  // mehr als 13.000 €.
  const plant = { heatingPlants: [{ id: 'p', propertyId: H, name: 'Heizung', energy: 'gas', method: 'manual', changeSplit: 'degreeDays', units: [] }] as unknown as NonNullable<TaxSource['heatingPlants']> }
  const s = stock([unit('uA', CHEAP), unit('uB')], [tenancy('A'), tenancy('B', { start: '2026-10-01' })], [item('deg', { category: 'Heizung und Warmwasser', heatingPlantId: 'p', heatingTarget: 'heating', amountCents: 2400000 })], plant)
  assert.deepEqual(settled(s, 'deg'), { A: 1200000, B: 432000, vacancy: 768000 })
  assert.equal(shareOf(report(s), 'deg'), 1200000)
})

test('Nur Heizung nach Geräten oder am Zähler einer Wohnung mit Zimmern: Die Zeit zählt nach Gradtagen wie in der Abrechnung (#1430)', () => {
  const plant = { heatingPlants: [{ id: 'p', propertyId: H, name: 'Heizung', energy: 'gas', method: 'manual', changeSplit: 'degreeDays', units: [] }] as unknown as NonNullable<TaxSource['heatingPlants']> }
  const heating = { category: 'Heizung und Warmwasser', heatingPlantId: 'p', heatingTarget: 'heating' as const }
  // Je ein Gerät in zwei Wohnungen, 24.000 €: dieselbe Rechnung wie nach Fläche oben. A 12.000 € (1.000 Promille), B ab 01.10.
  // 4.320 € (360), leer davor 7.680 € (640). Ab 01.07. zählt A 416,96 Promille, B 360, leer 56,96: Anteil A = 24.000 € × 416,96 / 833,91 =
  // 12.000,00 €. Nach Tagen gezählt waren es 11.204,64 €.
  const alarms = item('deg', { ...heating, key: 'devices', deviceKind: 'smokeAlarm', amountCents: 2400000 })
  const flats = stock([unit('uA', CHEAP), unit('uB')], [tenancy('A'), tenancy('B', { start: '2026-10-01' })], [alarms], { ...plant, equipment: [device('a', 'uA', 1), device('b', 'uB', 1)] })
  assert.deepEqual(settled(flats, 'deg'), { A: 1200000, B: 432000, vacancy: 768000 })
  assert.equal(shareOf(report(flats), 'deg'), 1200000)
  // Wird das Gerät von B am 01.10. eingebaut, zählen A 1.000 und B 360 Gerätepromille: A 24.000 € × 1.000 / 1.360 = 17.647,06 €,
  // B 6.352,94 €. Ab 01.07. A 416,96 Promille (Juli und August 62 von 92 Sommertagen, 26,96; dazu 30 + 80 + 120 + 160), B 360:
  // Anteil A = 24.000 € × 416,96 / 776,96 = 12.879,69 €.
  const later = stock([unit('uA', CHEAP), unit('uB')], [tenancy('A'), tenancy('B')], [alarms], { ...plant, equipment: [device('a', 'uA', 1), device('b', 'uB', 1, { installedOn: '2026-10-01' })] })
  assert.deepEqual(settled(later, 'deg'), { A: 1764706, B: 635294 })
  assert.equal(shareOf(report(later), 'deg'), 1287969)
  // Nach Verbrauch, 30.000 €: A misst 5 und 5, die Wohnung mit zwei gleich großen Zimmern 10 und 10. Zimmer 2 ist das ganze Jahr
  // vermietet (10.000 €), Zimmer 1 ab 01.10. (3.600 €), davor leer (6.400 €). Ab 01.07.: A 5 von 10 (5.000 €), Zimmer 2 416,96
  // Promille (4.169,57 €), Zimmer 1 ganz (3.600 €), leer 56,96 von 640 Promille (569,57 €), zusammen 13.339,13 €. Anteil A =
  // 30.000 € × 5.000 / 13.339,13 = 11.245,11 €. Nach Tagen waren es 9.494,95 €.
  const rooms = stock([unit('uA', CHEAP), unit('wg', { areaM2: 40 }), unit('uZ1', { areaM2: 20, parentUnitId: 'wg' }), unit('uZ2', { areaM2: 20, parentUnitId: 'wg' })],
    [tenancy('A'), tenancy('Z1', { start: '2026-10-01' }), tenancy('Z2')], [item('deg', { ...heating, key: 'meter', meterType: 'waerme', amountCents: 3000000 })],
    { ...plant, meters: [meter('ma', 'uA', 'waerme', 'kWh'), meter('mw', 'wg', 'waerme', 'kWh')], readings: [...halves('ma', 5, 5), ...halves('mw', 10, 10)] })
  assert.deepEqual(settled(rooms, 'deg'), { A: 1000000, Z1: 360000, Z2: 1000000, vacancy: 640000 })
  assert.equal(shareOf(report(rooms), 'deg'), 1124511)
})

test('Nach Verbrauch: Ein Zimmer, das nicht teilnimmt, zählt am Zähler seiner Wohnung mit seinen wirklichen Bewohnern (#1412)', () => {
  // Wasser 1.600 € für A und Zimmer 1. A 100 m³, die Wohnung mit Zimmern 60 m³, gleichmäßig über das Jahr, nach Personen auf die
  // Zimmer. Zimmer 1: 365 Personentage. Zimmer 2 nimmt nicht teil: bis 30.06. leer (181), ab 01.07. drei Personen (552), zusammen
  // 733. Von 1.098 Personentagen: Zimmer 1 19,95 m³ (199,45 €), Zimmer 2 40,05 m³ (400,55 €, außerhalb), A 1.000 €. Ab 01.07.:
  // A 184/365 (504,11 €), Zimmer 1 ebenso (100,55 €), Zimmer 2 552 von 733 (301,64 €), zusammen 906,30 €. Anteil A = 1.600 € ×
  // 504,11 / 906,30 = 889,97 €. Als Leerstand mit einer Person gezählt waren es 1.000,00 €.
  const units = [unit('uA', CHEAP), unit('wg', { areaM2: 40 }), unit('uZ1', { areaM2: 20, parentUnitId: 'wg' }), unit('uZ2', { areaM2: 20, parentUnitId: 'wg' })]
  const water = { ...WATER, amountCents: 160000, roomSplit: 'persons' as const, participantUnitIds: ['uA', 'uZ1'] }
  const s = stock(units, [tenancy('A'), tenancy('Z1'), tenancy('Z2', { start: BOUGHT, persons: 3, personHistory: [{ from: BOUGHT, persons: 3 }] })], [water],
    { meters: [meter('ma', 'uA'), meter('mw', 'wg')], readings: [...read('ma', [D0, 0], [D1, 100]), ...read('mw', [D0, 0], [D1, 60])] })
  assert.deepEqual(settled(s, 'w'), { A: 100000, Z1: 19945, outsideUnit: 40055 })
  assert.equal(shareOf(report(s), 'w'), 88997)
})

test('Direktzuordnung und vereinbarte Anteile: Gespeicherte Teilnehmer gehen sie nichts an, wie in der Abrechnung (#1415)', () => {
  // 36.500 € nur für die Wohnung von A, die ab 01.07. außerhalb ist: A trägt 181 Tage (18.100 €), außerhalb 184 (18.400 €). Gekauft am
  // 01.04.: von A liegen 91 Tage in der Besitzzeit (9.100 €), der Teil außerhalb ganz (18.400 €). Anteil A = 36.500 € × 9.100 /
  // 27.500 = 12.078,18 €. Mit Wohnung B als Teilnehmer waren es 18.100,00 €.
  const units = [unit('uA', { ...CHEAP, usageChanges: outFrom('2026-07-01') }), unit('uB')]
  for (const key of [{ key: 'direct' as const, directUnitId: 'uA' }, { key: 'custom' as const, customShares: { uA: 100 } }]) for (const participantUnitIds of [null, ['uB']]) {
    // 0 € direkt gezahlt ab Juli: Damit ist beantwortet, was A außerhalb der Abrechnung an Umlagen zahlt, und die Quote gilt (#1423).
    const s = stock(units, [tenancy('A', { directCharges: [{ from: '2026-07', monthlyCents: 0 }] }), tenancy('B')], [item('dir', { ...key, amountCents: 3650000, participantUnitIds })],
      { properties: [{ id: H, kind: 'mfh', cableBuiltBeforeDec2021: null, ownershipTransferOn: '2026-04-01' }] })
    assert.deepEqual(settled(s, 'dir'), { A: 1810000, outsideUnit: 1840000 })
    assert.equal(shareOf(report(s), 'dir'), 1207818, `${key.key}, Teilnehmer ${participantUnitIds}`)
  }
})

test('Einzelbeträge: Der Betrag gilt für die Kostentage, ein Leistungszeitraum geht vor (#1413)', () => {
  // 900 €: A 600 €, B 300 €. Beide Mietverhältnisse laufen das ganze Jahr, die Wohnung von B ist ab 01.09. selbstgenutzt. B trägt
  // Kosten vom 01.01. bis 31.08. (243 Tage), davon 62 in der Besitzzeit: 76,54 €. A 184 von 365 Tagen: 302,47 €. Zusammen 379,01 €:
  // Anteil A = 900 € × 302,47 / 379,01 = 718,24 €, B 181,76 €. Mit 184/365 auch bei B wären es 600 € und 300 €.
  const units = [unit('uA', CHEAP), unit('uB', { usageChanges: [{ from: '2026-09-01', usage: 'eigen' }] })]
  const of = (over: Partial<Item>): number => shareOf(report(stock(units, [tenancy('A'), tenancy('B')], [item('e', { key: 'amounts', amountCents: 90000, tenancyAmounts: { A: 60000, B: 30000 }, ...over })])), 'e')
  assert.equal(of({}), 71824)
  // Leistungszeitraum 01.06. bis 30.09. (122 Tage): A 92 davon in der Besitzzeit (452,46 €), B Kostentage 01.06. bis 31.08., 92, davon
  // 62 (202,17 €). Anteil A = 900 € × 452,46 / 654,63 = 622,05 €.
  assert.equal(of({ serviceFrom: '2026-06-01', serviceTo: '2026-09-30' }), 62205)
})

test('Nach Verbrauch mit Hauptzähler: Ein Zimmer hat einen Zähler, sobald der Kaltwasserzähler seiner Wohnung abgelesen ist, auch wenn er 0 zeigt (#1405)', () => {
  // Wasser 120.000 €. Hauptzähler 60 und 13,5 m³; A 30 und 10 m³ (in der Besitzzeit 10 von 40). Eine Wohnung mit zwei gleich großen
  // Zimmern: Zimmer 1 selbstgenutzt mit eigenem Warmwasserzähler (2 und 3 m³), Zimmer 2 vermietet. Der Kaltwasserzähler der Wohnung
  // ist abgelesen: Beide Zimmer gelten als gemessen, einen Rest am Hauptzähler bekommt keines. Der Eigenanteil ist das Warmwasser
  // und der Teil des Zimmers am Zähler der Wohnung, und nur damit zählt er in der Besitzzeit.
  type Flat = { type: Meter['type']; use: [number, number]; main?: [number, number]; secondRoom?: Partial<Unit> }
  const flatWater = (f: Flat): TaxSource => stock(
    [unit('uA', CHEAP), unit('wg', { areaM2: 40 }), unit('uZ1', { areaM2: 20, parentUnitId: 'wg', ...SELF }), unit('uZ2', { areaM2: 20, parentUnitId: 'wg', ...f.secondRoom })],
    [tenancy('A'), ...(f.secondRoom?.selfUsed ? [] : [tenancy('Z2')])], [WATER],
    { meters: [meter('hz', null), meter('ma', 'uA'), meter('ws', 'uZ1', 'warmwasser'), meter('mw', 'wg', f.type)],
      readings: [...halves('hz', ...(f.main ?? [60, 13.5])), ...halves('ma', 30, 10), ...halves('ws', 2, 3), ...halves('mw', ...f.use)] })
  // Der Zähler der Wohnung zeigt 0: verteilt werden 40 + 5 m³. Eigenanteil 5 m³, in der Besitzzeit 3.
  const zero = flatWater({ type: 'kaltwasser', use: [0, 0] })
  assert.deepEqual(settled(zero, 'w'), { A: 10666667, selfUse: 1333333 })
  assert.equal(shareOf(report(zero), 'w'), ownedShare({ cents: 10666667, owned: 10, year: 40 }, { cents: 1333333, owned: 3, year: 5 }))
  // Er zeigt 0,003 m³, je Zimmer 0,0015 m³ über das Jahr nach Tagen: verteilt werden 45,003 m³. Mieter von Zimmer 2 4,00 €.
  const little = flatWater({ type: 'kaltwasser', use: [0.001, 0.002] })
  assert.deepEqual(settled(little, 'w'), { A: 10665956, Z2: 400, selfUse: 1333644 })
  assert.equal(shareOf(report(little), 'w'), ownedShare({ cents: 10665956, owned: 10, year: 40 }, { cents: 400, owned: 184, year: 365 }, { cents: 1333644, owned: 3 + 0.0015 * 184 / 365, year: 5.0015 }))
  // Beide Ergebnisse liegen beieinander: 92.307,70 € und 92.296,96 €.
  assert.deepEqual([shareOf(report(zero), 'w'), shareOf(report(little), 'w')], [9230770, 9229696])
  // Die Wohnung hat nur einen Warmwasserzähler (1 und 1 m³), beide Zimmer sind selbstgenutzt, Hauptzähler 60 und 15 m³: Ein
  // Warmwasserzähler ist kein Zähler für das Kaltwasser, den Zimmern gehört der Rest, 75 − 40 − 5 − 2 = 28 m³, davon 15 − 10 − 3 − 1
  // = 1 m³ in der Besitzzeit. A 64.000 €, Eigenanteil 35 m³ (56.000 €), in der Besitzzeit 3 + 2 × 184/365 (der Zähler der Wohnung
  // geht nach Tagen auf die Zimmer) + 1.
  const warm = flatWater({ type: 'warmwasser', use: [1, 1], main: [60, 15], secondRoom: SELF })
  assert.deepEqual(settled(warm, 'w'), { A: 6400000, selfUse: 5600000 })
  assert.equal(shareOf(report(warm), 'w'), ownedShare({ cents: 6400000, owned: 10, year: 40 }, { cents: 5600000, owned: 3 + 2 * 184 / 365 + 1, year: 35 }))
})

test('Wohnung mit Zimmern zeitweise außerhalb: In der Zeit ohne Zimmer in der Basis zählt sie nicht als Einheit (#1410)', () => {
  // 1.200 € über das Jahr, verkauft zum 31.10. (Besitzzeit 304 Tage). A wohnt das ganze Jahr. Die Wohnung mit zwei Zimmern ist bis
  // 30.06. vermietet und ab 01.07. außerhalb der Abrechnungseinheit. Bis 30.06. (181 Tage) teilen sich A und die Wohnung die
  // Kosten je zur Hälfte: 1.200 € × 181/365 / 2 = 297,53 €, je Zimmer 148,77 €. Ab 01.07. (184 Tage) trägt A allein, 604,93 €.
  // In der Besitzzeit: A 297,53 € + 1.200 € × 123/365 (Juli bis Oktober) = 701,91 €, die Zimmer 297,53 €, zusammen 999,44 €
  // = 1.200 € × 304/365. Anteil A = 1.200 € × 701,91 / 999,44 = 842,77 €.
  // So nach Einheiten, nach Geräten (A 2 Melder, die Wohnung 2) und laut Gemeinschaftsabrechnung nach Wohneinheiten.
  const sold = { properties: [{ id: H, kind: 'mfh' as const, cableBuiltBeforeDec2021: null, archivedOn: '2026-10-15', archiveReason: 'verkauft' as const }] }
  const out = [{ from: '2026-07-01', usage: 'ausgenommen' as const }]
  const units = [unit('uA', CHEAP), unit('wg', { areaM2: 40 }), unit('uZ1', { areaM2: 20, parentUnitId: 'wg', usageChanges: out }), unit('uZ2', { areaM2: 20, parentUnitId: 'wg', usageChanges: out })]
  const tenancies = [tenancy('A'), tenancy('Z1', { end: '2026-06-30' }), tenancy('Z2', { end: '2026-06-30' })]
  const items = [item('e', { key: 'units' }), item('d', { key: 'devices', deviceKind: 'smokeAlarm', category: 'Sonstige Betriebskosten' }), item('g', { key: 'external', externalBasis: { measure: 'units', total: 2, totalCents: 120000 } })]
  const s = stock(units, tenancies, items, { ...sold, equipment: [device('a', 'uA', 2), device('w', 'wg', 2)] })
  const r = report(s)
  for (const id of ['e', 'd', 'g']) {
    assert.deepEqual(settled(s, id), { A: 90246, Z1: 14877, Z2: 14877 }, id)
    assert.equal(shareOf(r, id), ownedShare({ cents: 90246, owned: 181 / 2 + 123, year: 181 / 2 + 184 }, { cents: 14877, owned: 1, year: 1 }, { cents: 14877, owned: 1, year: 1 }), id)
  }
  // Mit den auf ganze Cent gerundeten Anteilen der Abrechnung sind es 842,76 €.
  assert.equal(shareOf(r, 'e'), 84276)
})

// ---------- Positionen aus mehreren Teilen: Vorwegabzug für Gewerbe, Rest des Hauptzählers (#1418) ----------

test('Vorwegabzug mit Umbau: Jeder Teil zählt in der Besitzzeit mit den Tagen seiner Gruppe (#1418)', () => {
  // 1.000 € nach Fläche, je 50 m², 30 % vorweg. G ist Gewerbe, U erst ab 01.07., A Wohnung. Gewerbe 300 €: G 365, U 184 von 549
  // Tagen; Rest 700 €: U 181, A 365 von 546. In der Besitzzeit (184 Tage) ist U Gewerbe und A allein auf der Wohnungsseite. Jede Seite
  // behält dort ihren Betrag (#1528), A trägt also die ganzen 700 €, und verglichen wird je Seite (#1601).
  const units = [unit('uA', CHEAP), unit('uG', { kind: 'gewerbe' }), unit('uU', { kind: 'wohnung', kindChanges: [{ from: BOUGHT, kind: 'gewerbe' }] })]
  const s = stock(units, [tenancy('A'), tenancy('G'), tenancy('U')], [item('k', { amountCents: 100000, commercialShare: { mode: 'percent', basisPoints: 3000 } })])
  assert.deepEqual(settled(s, 'k'), { A: 46795, G: 19945, U: 33260 })
  assert.equal(shareOf(report(s), 'k'), 70000)
  // Auf der Gewerbeseite teilen G und U in der Besitzzeit je 184 Tage: je 150 €. Mit den Tagen des Jahres (365 und 184) bekäme G 199,45 €.
  for (const [id, name] of [['uG', 'G'], ['uU', 'U']] as const) {
    const cheap = units.map((u) => { const { localRents: _, ...rest } = u; return u.id === id ? { ...rest, ...CHEAP } : rest })
    assert.equal(shareOf(report(stock(cheap, [tenancy('A'), tenancy('G'), tenancy('U')], [item('k', { amountCents: 100000, commercialShare: { mode: 'percent', basisPoints: 3000 } })])), 'k', name), 15000, name)
  }
  // Wechselt niemand die Nutzung, kürzt sich die Zeit heraus: A trägt die ganzen 700 €.
  const steady = stock(units.slice(0, 2), [tenancy('A'), tenancy('G')], [item('k', { amountCents: 100000, commercialShare: { mode: 'percent', basisPoints: 3000 } })])
  assert.equal(shareOf(report(steady), 'k'), 70000)
})

const restItem = (key: 'area' | 'persons' | 'meter' | 'landlord' | 'selfUse', over: Partial<Item> = {}): Item =>
  item('w', { category: 'Wasser/Abwasser', amountCents: 100000, key: 'meter', meterType: 'kaltwasser', meterRest: { referenceMeterId: null, behindMeterIds: null, key, unitIds: null, subMeters: [] }, ...over })
const water3 = (id: string, unitId: string | null) => ({ ...meter(id, unitId ?? ''), unitId })

test('Rest des Hauptzählers: In der Besitzzeit zählt der Rest, den er dort misst, mit dem gewählten Schlüssel (#1418)', () => {
  // Stände 31.12., 30.06., 31.12.: B 0, 0, 400; A 0, 400, 500; Hauptzähler 0, 450, 1.000. In der Besitzzeit Hauptzähler 550,
  // B 400, A 100, Rest 50 je zur Hälfte: Anteil A = 1.000 € × 125 / 550 = 227,27 €.
  const units = [unit('uA', CHEAP), unit('uB')]
  const over = { meters: [water3('zb', 'uB'), water3('za', 'uA'), water3('zm', null)],
    readings: [...read('zb', [D0, 0], ['2026-06-30', 0], [D1, 400]), ...read('za', [D0, 0], ['2026-06-30', 400], [D1, 500]), ...read('zm', [D0, 0], ['2026-06-30', 450], [D1, 1000])] }
  const share = (over2: Partial<Item>, key: 'area' | 'persons' | 'meter' | 'landlord' = 'area'): number => shareOf(report(stock(units, [tenancy('A'), tenancy('B')], [restItem(key, over2)], over)), 'w')
  assert.equal(share({}), 22727)
  assert.equal(share({}, 'persons'), 22727)
  // Im Verhältnis der Zähler: 100 von 500. Beim Vermieter: 100 von 550.
  assert.equal(share({}, 'meter'), 20000)
  assert.equal(share({}, 'landlord'), 18182)
})

test('Rest des Hauptzählers nach Personen, wenn zeitweise keine Einheit zur Abrechnung gehört (#1418)', () => {
  // Strom 400 €, Hauptzähler 1.000 kWh über das Jahr, A 100 und B 300 kWh bis 30.06., beide ab 01.07. außerhalb, Kauf am 01.04.
  // In der Besitzzeit (275 Tage) misst der Hauptzähler 753,42, A 50,28, B 150,83 (91 von 181 Tagen), Rest 552,32. Auf die 91 Tage
  // mit Personen entfallen 182,77, je 91,38; auf die 184 Tage ohne Einheit 369,55. Anteil A = 400 € × 141,66 / 753,42 = 75,21 €.
  const GONE = { usageChanges: outFrom(BOUGHT) }
  const units = [unit('uA', { ...CHEAP, ...GONE }), unit('uB', GONE)]
  const power = (m: ReturnType<typeof water3>) => ({ ...m, type: 'strom' as const, unit: 'kWh' })
  const s = stock(units, [tenancy('A', { end: '2026-06-30' }), tenancy('B', { end: '2026-06-30' })], [restItem('persons', { category: 'Beleuchtung/Allgemeinstrom', amountCents: 40000, meterType: 'strom' })],
    { properties: [{ id: H, kind: 'mfh', cableBuiltBeforeDec2021: null, ownershipTransferOn: '2026-04-01' }],
      meters: [power(water3('za', 'uA')), power(water3('zb', 'uB')), power(water3('zm', null))],
      readings: [...read('za', [D0, 0], ['2026-06-30', 100], [D1, 100]), ...read('zb', [D0, 0], ['2026-06-30', 300], [D1, 300]), ...read('zm', [D0, 0], [D1, 1000])] })
  assert.deepEqual(settled(s, 'w'), { A: 9951, B: 17951, vacancy: 12098 })
  assert.equal(shareOf(report(s), 'w'), 7521)
})

test('Zwischenzähler: Jeder zählt in der Besitzzeit mit seinem Verbrauch dort und mit seinem Ziel (#1418)', () => {
  // 1.000 €, Hauptzähler 500 und 500. A 50, 50; B 100, 200. Zwischenzähler: Garten G 200, 50 nach Einheiten an A und B; Waschküche W
  // 50, 100 direkt an B; Baustelle V 50, 0 beim Vermieter. Rest 50, 100 nach Fläche (je 50 m²). In der Besitzzeit: A 50 + 25 + 50 =
  // 125; Summe 500. Anteil A = 1.000 € × 125 / 500 = 250,00 €. In der Abrechnung A 100 + 125 + 75 = 300 von 1.000.
  const units = [unit('uA', CHEAP), unit('uB')]
  const half = (id: string, a: number, b: number) => read(id, [D0, 0], ['2026-06-30', a], [D1, a + b])
  const rest = { referenceMeterId: null, behindMeterIds: null, key: 'area' as const, unitIds: null, subMeters: [
    { meterId: 'g', target: { key: 'units' as const, unitIds: ['uA', 'uB'] } }, { meterId: 'w', target: { key: 'direct' as const, unitIds: ['uB'] } }, { meterId: 'v', target: 'landlord' as const }] }
  const s = stock(units, [tenancy('A'), tenancy('B')], [restItem('area', { meterRest: rest })], {
    meters: [water3('za', 'uA'), water3('zb', 'uB'), water3('zm', null), ...['g', 'w', 'v'].map((id) => ({ ...water3(id, null), scope: 'common' as const }))],
    readings: [...half('za', 50, 50), ...half('zb', 100, 200), ...half('zm', 500, 500), ...half('g', 200, 50), ...half('w', 50, 100), ...half('v', 50, 0)] })
  assert.deepEqual(settled(s, 'w'), { A: 30000, B: 65000, mainMeterRest: 5000 })
  assert.equal(shareOf(report(s), 'w'), 25000)
})

test('Rest als Eigenanteil: In der Besitzzeit zählt er mit dem, was dort gemessen ist, auch mit Zwischenzähler (#1418)', () => {
  // A 50 und 50 m³, die selbstgenutzte Wohnung S ohne Zähler, Zwischenzähler Garten 20 und 30 als Eigenanteil, Hauptzähler 120 und
  // 230. Rest 50 und 150, Eigenanteil. In der Besitzzeit A 50 von 230: 1.000 € × 50 / 230 = 217,39 €. „Wie bisher“ ergibt dasselbe.
  const units = [unit('uA', CHEAP), unit('uS', { participates: false, selfUsed: true, selfPersons: 1 })]
  const half = (id: string, a: number, b: number) => read(id, [D0, 0], ['2026-06-30', a], [D1, a + b])
  for (const key of ['selfUse', 'standard'] as const) {
    const s = stock(units, [tenancy('A')], [restItem('selfUse', { meterRest: { referenceMeterId: null, behindMeterIds: null, key, unitIds: null, subMeters: [{ meterId: 'g', target: 'selfUse' }] } })], {
      meters: [water3('za', 'uA'), water3('zm', null), { ...water3('g', null), scope: 'common' as const }], readings: [...half('za', 50, 50), ...half('zm', 120, 230), ...half('g', 20, 30)] })
    assert.deepEqual(settled(s, 'w'), { A: 28571, selfUse: 71429 })
    assert.equal(shareOf(report(s), 'w'), 21739, key)
  }
})
