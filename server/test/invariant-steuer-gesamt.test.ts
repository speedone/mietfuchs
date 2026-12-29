// Gesamtsicht über alle Objekte (#96 PR 3, Entwurf docs/superpowers/specs/2026-10-30-steuer-objekt-ruecklage-design.md,
// Teil C; Release-Plan X9 c, Invariante I4) über Zufallsbestände mit festem Startwert: der Generator der Steuer
// (testing/taxStock.ts) mit zwei oder drei Objekten, Zahlungen jeder schiefen Art samt Zehn-Tage-Regel und Angehörigen
// (`withPaymentVariety`), zufälliger Verteilung nach § 82b EStDV samt Ende am Objekt, dazu ein Objekt nur mit Leerstand
// und Werbungskosten und ein leeres Objekt.
//
// I4 Je Objekt und Jahr sind die Zahlen der Gesamtsicht genau die der Steuerseite des Objekts (`taxReportFor`, wie die
//    Route /api/taxreport): Einnahmen = Zeile 32 (`received.totalCents`), die Zeilen dazu, Werbungskosten nach Raten,
//    privat, unentgeltlich, verschoben, Rücklage, Überschuss `surplusReceivedCents`, Soll. Die Summe ist die Summe der
//    Objekte mit Vermietung (Durchsicht S1: ein Objekt ohne zählt nicht, auch nicht mit privatem Teil). Die laufende
//    Nummer zählt nur Objekte mit Vermietung (`hasRental`), lückenlos in der Reihenfolge der Objekte. `hasRental` wird
//    nicht nachgebildet, sondern fachlich geprüft: Zeile 32 ≠ 0, abziehbare Werbungskosten ≠ 0 oder ein Mietverhältnis im
//    Jahr ergeben Vermietung, ohne sie ist beides 0; eine Zahlung, die nach der Zehn-Tage-Regel ins andere Jahr gehört,
//    zählt nicht (Durchsicht S2, Test in api-steuer-gesamt.test.ts).
//
// Startwerte über INV_FROM/INV_TO, Vorgabe 1 bis 12.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { taxReportFor } from '../src/calc.ts'
import { taxOverview } from '../src/taxOverview.ts'
import { surplusYears } from '../src/surplusYears.ts'
import { surplusRows } from '../../shared/surplusYears.ts'
import { allowsSpread } from '../../shared/spread.ts'
import { incomeLines } from '../../shared/taxIncomeLines.ts'
import type { PropertyKind, SpreadYears, TaxOverviewSums, TaxReport } from '../../shared/types.ts'
import { randomTaxStock, TAX_STOCK_PROPERTY, TAX_STOCK_SECOND, TAX_STOCK_YEARS, withExtraProperty, withPaymentVariety, withSecondProperty, type TaxSource } from '../testing/taxStock.ts'
import { makeRng } from '../../shared/testing/random.ts'

const FROM = Number(process.env.INV_FROM ?? 1)
const TO = Number(process.env.INV_TO ?? 12)
const N: readonly SpreadYears[] = [2, 3, 4, 5]
const VACANT = 'objekt-leerstand'
const EMPTY = 'objekt-leer'

type Listed = { id: string; name: string; kind: PropertyKind }
type Stock = { source: TaxSource; properties: Listed[] }

function stock(seed: number): Stock {
  const rnd = makeRng(seed * 65_537 + 11)
  const pick = <T>(xs: readonly T[]): T => xs[Math.min(xs.length - 1, Math.floor(rnd() * xs.length))] as T
  const two = withSecondProperty(randomTaxStock(makeRng(seed)), makeRng(seed * 31 + 3))
  const third = seed % 2 === 0 ? withExtraProperty(two, makeRng(seed * 37 + 5), 'objekt-3', 'c-') : two
  const varied = withPaymentVariety(third.source, seed)
  const restOf = (): { spreadRestYear?: number } => (rnd() < 0.3 ? { spreadRestYear: 2024 + Math.floor(rnd() * 6) } : {})
  // Leerstand mit Vermietungsabsicht: eine Wohnung ohne Mietverhältnis, eine Reparatur, die abziehbar ist (R-C).
  const vacantItems = TAX_STOCK_YEARS.filter(() => rnd() < 0.5).map((y) => ({
    id: `leer-${y}`, propertyId: VACANT, period: `${y}-01`, category: 'Nicht umlagefähig', description: `Malerarbeiten ${y}`,
    amountCents: 50_000 + Math.floor(rnd() * 400_000), key: 'area' as const,
  }))
  const source = {
    ...varied,
    properties: [
      ...(varied.properties ?? []).map((p) => ({ ...p, ...restOf() })),
      { id: VACANT, kind: 'etw', cableBuiltBeforeDec2021: null },
      { id: EMPTY, kind: 'sonstiges', cableBuiltBeforeDec2021: null },
    ],
    // Das Objekt ohne Vermietung: selbst bewohnt, mit Grundsteuer (ganz privat, nichts abziehbar; Durchsicht S1).
    units: [...varied.units, { id: 'leer-u', propertyId: VACANT, name: 'ETW', areaM2: 70, participates: true },
      { id: 'selbst-u', propertyId: EMPTY, name: 'Eigene Wohnung', areaM2: 90, participates: false, selfUsed: true, selfPersons: 2 }],
    costItems: [...varied.costItems, ...vacantItems, ...TAX_STOCK_YEARS.map((y) => ({
      id: `gs-${y}`, propertyId: EMPTY, period: `${y}-01`, category: 'Grundsteuer', description: `Grundsteuer ${y}`, amountCents: 30_000, key: 'area' as const,
    }))].map((c) => (allowsSpread(c) && rnd() < 0.5 ? { ...c, spreadYears: pick(N) } : c)),
  } as TaxSource
  const ids = [TAX_STOCK_PROPERTY, TAX_STOCK_SECOND, ...(seed % 2 === 0 ? ['objekt-3'] : [])]
  // Die Reihenfolge der Objekte wie in der Datenbank (Anlage); das leere Objekt bewusst in der Mitte, damit die Nummer
  // es überspringt.
  const properties: Listed[] = [
    { id: ids[0] ?? assert.fail('erstes Objekt'), name: 'Haus A', kind: 'mfh' },
    { id: EMPTY, name: 'Garagen', kind: 'sonstiges' },
    ...ids.slice(1).map((id, k) => ({ id, name: `Haus ${String.fromCharCode(66 + k)}`, kind: 'mfh' as const })),
    { id: VACANT, name: 'Wohnung leer', kind: 'etw' },
  ]
  return { source, properties }
}

const zero = (): TaxOverviewSums => ({
  incomeCents: 0,
  incomeLines: { homes: 0, inclusive: 0, unallocated: 0, relatives: 0, allocations: 0, flatRate: 0, settlement: 0, relativesAllocations: 0, relativesSettlement: 0, formerYears: 0, formerYearsAllocations: 0, totalCents: 0 },
  sollCents: 0, expensesTotalCents: 0, privateCents: 0, gratuitousCents: 0, deferredCents: 0, deductibleCents: 0, reserveContributionCents: 0, surplusCents: 0, surplusSollCents: 0,
})

const sumsOf = (r: TaxReport): TaxOverviewSums => {
  const lines = incomeLines(r) ?? assert.fail('ohne Zeilen')
  return {
    incomeCents: r.income.received?.totalCents ?? assert.fail('ohne received'),
    incomeLines: lines,
    sollCents: r.income.sollCents,
    expensesTotalCents: r.expenses.totalCents,
    privateCents: r.expenses.privateCents,
    gratuitousCents: r.expenses.gratuitousCents ?? 0,
    deferredCents: r.expenses.deferredCents ?? 0,
    deductibleCents: r.expenses.deductibleCents,
    reserveContributionCents: r.reserveContributionCents,
    surplusCents: r.surplusReceivedCents ?? assert.fail('ohne surplusReceivedCents'),
    surplusSollCents: r.surplusSollCents,
  }
}

// Feld für Feld summiert, die Zeilen ebenso.
const addSums = (a: TaxOverviewSums, b: TaxOverviewSums): TaxOverviewSums => {
  const lines = { ...a.incomeLines }
  // `vat` (#884) nur, wo ein Objekt Umsatzsteuer vereinnahmt hat.
  for (const k of new Set([...Object.keys(lines), ...Object.keys(b.incomeLines)]) as Set<keyof typeof lines>) lines[k] = (lines[k] ?? 0) + (b.incomeLines[k] ?? 0)
  const out: TaxOverviewSums = { ...a, incomeLines: lines }
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof TaxOverviewSums>) {
    if (k === 'incomeLines') continue
    const sum = (a[k] ?? 0) + (b[k] ?? 0)
    // `claimsNotTaxedCents` (#900) steht nur, wo es einen Betrag gibt.
    if (k === 'claimsNotTaxedCents') { if (sum !== 0) out[k] = sum; else delete out[k] } else out[k] = sum
  }
  return out
}

test('I4: Gesamtsicht je Objekt = Steuerseite des Objekts, Summe = Σ Objekte, Nummer nur mit Vermietung', () => {
  const seen = { forward: 0, fromPrevious: 0, relatives: 0, deferredOut: 0, deferredIn: 0, vacantNumbered: 0, emptyNeutral: 0, differsByDate: 0, neutralPrivate: 0 }
  for (let seed = FROM; seed <= TO; seed++) {
    const { source, properties } = stock(seed)
    for (const year of TAX_STOCK_YEARS) {
      const at = `Startwert ${seed}, ${year}`
      const overview = taxOverview(source, properties, year)
      assert.equal(overview.year, year)
      assert.deepEqual(overview.rows.map((r) => r.propertyId), properties.map((p) => p.id), `${at}: Reihenfolge der Objekte`)
      let total: TaxOverviewSums | null = null
      let number = 0
      for (const row of overview.rows) {
        const listed = properties.find((p) => p.id === row.propertyId) ?? assert.fail('Objekt')
        assert.equal(row.name, listed.name)
        assert.equal(row.kind, listed.kind)
        if (!row.ok) assert.fail(`${at} ${row.propertyId}: ${row.error}`)
        const report = taxReportFor(source, row.propertyId, year)
        const expected = sumsOf(report)
        assert.deepEqual(row.sums, expected, `${at} ${row.propertyId}`)
        assert.equal(row.sums.incomeLines.totalCents, row.sums.incomeCents, `${at} ${row.propertyId}: Zeilen = Zeile 32`)
        assert.equal(row.sums.surplusCents, row.sums.incomeCents - row.sums.deductibleCents, `${at} ${row.propertyId}: Überschuss`)
        if (expected.incomeCents !== 0) assert.ok(row.hasRental, `${at} ${row.propertyId}: Einnahmen ohne Vermietung`)
        if (expected.deductibleCents !== 0) assert.ok(row.hasRental, `${at} ${row.propertyId}: Werbungskosten ohne Vermietung`)
        if (report.costModels.tenancies > 0) assert.ok(row.hasRental, `${at} ${row.propertyId}: Mietverhältnis ohne Vermietung`)
        if (!row.hasRental) assert.deepEqual([expected.incomeCents, expected.deductibleCents, report.costModels.tenancies], [0, 0, 0], `${at} ${row.propertyId}: neutral`)
        if (row.propertyId === EMPTY) assert.equal(row.hasRental, false, `${at}: selbst bewohnt`)
        assert.equal(row.number, row.hasRental ? ++number : null, `${at} ${row.propertyId}: laufende Nummer`)
        if (row.hasRental) total = total === null ? row.sums : addSums(total, row.sums)
        if (row.propertyId === EMPTY && row.sums.privateCents !== 0) seen.neutralPrivate++
        const turn = report.income.received?.turnOfYear
        if (turn && turn.forwardCents !== 0) seen.forward++
        if (turn && turn.fromPreviousCents !== 0) seen.fromPrevious++
        if (row.sums.incomeLines.relatives !== 0) seen.relatives++
        if (row.sums.deferredCents > 0) seen.deferredOut++
        if (row.sums.deferredCents < 0) seen.deferredIn++
        if (row.propertyId === VACANT && row.number !== null) seen.vacantNumbered++
        if (row.propertyId === EMPTY && row.number === null) seen.emptyNeutral++
        if (report.surplusPaidCents !== report.surplusReceivedCents) seen.differsByDate++
      }
      assert.deepEqual(overview.totals, total ?? zero(), `${at}: Summe der Objekte mit Vermietung`)
    }
  }
  // Die schiefen Fälle kommen wirklich vor, sonst prüfte die Invariante nur den geraden Weg.
  for (const [k, v] of Object.entries(seen)) assert.ok(v > 0, `nie gesehen: ${k}`)
})

// Durchsicht S3: Die Nummer eines Objekts nach dem Fehler hinge davon ab, ob das Objekt mit Fehler eine bekommt; bis zur
// Behebung trägt deshalb keines danach eine.
test('Ein Objekt mit Fehler: Zeile mit Meldung, nicht in der Summe, ohne Nummer; danach keine Nummer mehr, die Beträge bleiben', () => {
  const { source, properties } = stock(3)
  const year = 2025
  const broken = TAX_STOCK_PROPERTY
  const reportOf: typeof taxReportFor = (src, pid, y, parts, options) => {
    if (pid === broken) throw new Error('Die Position x ist im Jahr 2025 nur mit einem Teilbetrag abgeflossen; das rechnet die Steuerübersicht noch nicht.')
    return taxReportFor(src, pid, y, parts, options)
  }
  const overview = taxOverview(source, properties, year, reportOf)
  const bad = overview.rows.find((r) => r.propertyId === broken) ?? assert.fail('Zeile fehlt')
  assert.equal(bad.ok, false)
  if (!bad.ok) assert.match(bad.error, /Teilbetrag/)
  const good = overview.rows.flatMap((r) => (r.ok ? [r] : []))
  assert.equal(good.length, properties.length - 1)
  const rental = good.filter((r) => r.hasRental)
  const expected = rental.map((r) => sumsOf(taxReportFor(source, r.propertyId, year))).reduce(addSums)
  assert.deepEqual(overview.totals, expected, 'die Objekte mit Vermietung, auch die nach dem Fehler')
  const at = overview.rows.indexOf(bad)
  const before = overview.rows.slice(0, at).flatMap((r) => (r.ok && r.hasRental ? [r.number] : []))
  assert.deepEqual(before, before.map((_, k) => k + 1), 'vor dem Fehler lückenlos')
  const after = overview.rows.slice(at + 1).flatMap((r) => (r.ok && r.hasRental ? [r.number] : []))
  assert.ok(after.length > 0, 'ein Objekt mit Vermietung nach dem Fehler')
  assert.deepEqual(after, after.map(() => null), 'danach keine Nummer')
})

test('Ohne Objekt: leere Liste, Summe 0', () => {
  const overview = taxOverview({ ...stock(1).source }, [], 2025)
  assert.deepEqual(overview.rows, [])
  assert.equal(overview.totals.incomeCents, 0)
  assert.equal(overview.totals.incomeLines.totalCents, 0)
  assert.equal(overview.totals.surplusCents, 0)
})

// Grobe Schranke gegen Rückfälle (Entwurf Teil C): zehn Objekte mit Verteilung, je Objekt ein Bericht samt Rückgriffen
// auf die Jahre des Abflusses (`received: false`).
test('Zehn Objekte mit Verteilung: die Gesamtsicht bleibt unter einer Sekunde', () => {
  let s = randomTaxStock(makeRng(5))
  for (let k = 2; k <= 10; k++) s = withExtraProperty(s, makeRng(5 * 97 + k), `objekt-${k}`, `o${k}-`)
  const source = { ...s.source, costItems: s.source.costItems.map((c) => (allowsSpread(c) ? { ...c, spreadYears: 5 as const } : c)) } as TaxSource
  const properties: Listed[] = Array.from({ length: 10 }, (_, k) => ({ id: `objekt-${k + 1}`, name: `Haus ${k + 1}`, kind: 'mfh' }))
  assert.ok(source.costItems.filter((c) => c.spreadYears !== undefined).length >= 10, 'genug verteilte Positionen')
  // Bis zu fünf Versuche: Ein ausgelasteter Rechner verlangsamt einzelne, eine zu langsame Rechnung alle
  let ms = Infinity
  let overview = taxOverview(source, properties, 2027)
  for (let k = 0; k < 5 && ms >= 1000; k++) {
    const t0 = performance.now()
    overview = taxOverview(source, properties, 2027)
    ms = Math.min(ms, performance.now() - t0)
  }
  assert.equal(overview.rows.filter((r) => r.ok).length, 10)
  assert.ok(ms < 1000, `${Math.round(ms)} ms`)
})

// #1100: Überschuss über die Jahre ist je Jahr genau diese Gesamtsicht. Über Zufallsbestände: jede Zelle die Zeile des
// Objekts, jede Summe `totals`, ein Jahr ohne Vermietung fehlt, ebenso die führenden Jahre ohne Betrag (je Objekt und in
// der Summe); ein Objekt mit Fehler steht als Satz und fehlt in der Summe.
test('Überschuss über die Jahre (#1100): je Jahr die Zeilen und die Summe der Gesamtsicht, Fehler als Satz', () => {
  for (let seed = 1; seed <= 4; seed++) {
    const { source, properties } = stock(seed)
    const broken = seed === 3 ? TAX_STOCK_PROPERTY : null
    const reportOf: typeof taxReportFor = (src, pid, y, parts, options) => {
      if (pid === broken && y === 2025) throw new Error('Teilbetrag')
      return taxReportFor(src, pid, y, parts, options)
    }
    const data = surplusYears(source, properties, 2029, reportOf)
    const from = data.fromYear ?? assert.fail('ohne Jahre')
    assert.ok(from <= 2023, `${seed}: ab ${from}`)
    for (let year = from; year <= 2029; year++) {
      const overview = taxOverview(source, properties, year, reportOf)
      const zero = (s: { incomeCents: number; deductibleCents: number }) => s.incomeCents === 0 && s.deductibleCents === 0
      overview.rows.forEach((row, i) => {
        const cells = data.properties[i]?.cells ?? []
        const cell = cells.find((c) => c.year === year)
        if (!row.ok) return assert.deepEqual(cell, { year, ok: false, error: row.error }, `${seed} ${year} ${row.name}`)
        if (!row.hasRental) return assert.equal(cell, undefined, `${seed} ${year} ${row.name}: ohne Vermietung`)
        if (zero(row.sums) && !cells.some((c) => c.year < year)) return assert.equal(cell, undefined, `${seed} ${year} ${row.name}: führendes Nulljahr`)
        assert.deepEqual(cell, { year, ok: true, sums: { incomeCents: row.sums.incomeCents, deductibleCents: row.sums.deductibleCents, surplusCents: row.sums.surplusCents } }, `${seed} ${year} ${row.name}`)
      })
      const total = data.totals.find((t) => t.year === year)
      const listed = data.properties.some((p) => p.cells.some((c) => c.year === year))
      if (!listed) { assert.equal(total, undefined, `${seed} ${year}`); continue }
      if (zero(overview.totals) && overview.rows.every((r) => r.ok) && !data.totals.some((t) => t.year < year)) {
        assert.equal(total, undefined, `${seed} ${year}: führendes Nulljahr der Summe`); continue
      }
      assert.deepEqual(total, {
        year, sums: { incomeCents: overview.totals.incomeCents, deductibleCents: overview.totals.deductibleCents, surplusCents: overview.totals.surplusCents },
        failed: overview.rows.flatMap((r) => (r.ok ? [] : [r.name])),
      }, `${seed} ${year}: Summe`)
    }
    if (broken) assert.deepEqual(data.totals.find((t) => t.year === 2025)?.failed.length, 1)
    // #1144: Die Seite addiert gewählte Objekte aus ihren Zellen; über alle ergibt das die Summe der Gesamtsicht
    const combined = surplusRows(data.properties)
    for (const t of data.totals) {
      const row = combined.find((r) => r.year === t.year) ?? assert.fail(`${seed} ${t.year}: Zeile fehlt`)
      if (row.ok) assert.deepEqual({ sums: row.sums, failed: row.failed }, { sums: t.sums, failed: t.failed }, `${seed} ${t.year}: addiert`)
      else assert.ok(t.failed.length > 0 && t.sums.surplusCents === 0, `${seed} ${t.year}: kein Objekt gerechnet`)
    }
    assert.deepEqual(combined.map((r) => r.year).filter((y) => y >= (data.totals[0]?.year ?? 0)), data.totals.map((t) => t.year), `${seed}: Jahre`)
  }
})

// Durchsicht S1 zu #1100: Der Beginn eines Mietverhältnisses bestimmt die Jahre nicht mehr. Vor der ersten Zahlung und
// Kostenposition trägt kein Jahr einen Betrag; solche Jahre fielen als führende Nulljahre ohnehin heraus. Mit einem
// Mietverhältnis seit 1985 wird deshalb erst ab dem Jahr vor den ersten Daten gerechnet, und das Ergebnis bleibt gleich.
test('Überschuss über die Jahre (#1100): Beginn 1985, Zahlungen ab 2023, gerechnet nur ab den Daten, Ergebnis gleich', () => {
  const { source: base, properties } = stock(1)
  const [first, ...rest] = base.tenancies
  if (!first) assert.fail('kein Mietverhältnis')
  const source = { ...base, tenancies: [{ ...first, start: '1985-01-01' }, ...rest] } as TaxSource
  const years = new Set<number>()
  const counting: typeof taxReportFor = (src, pid, y, parts, options) => { years.add(y); return taxReportFor(src, pid, y, parts, options) }
  const data = surplusYears(source, properties, 2029, counting)
  const from = data.fromYear ?? assert.fail('ohne Jahre')
  assert.ok(from >= 2020, `ab ${from}`)
  assert.equal(Math.min(...years), from, 'kein Jahr vor den Daten gerechnet')
  assert.ok(years.size <= 2029 - from + 1, `${years.size} Jahre`)
  // Die Jahre davor hätten nur Nullen getragen: als führende Nulljahre weggefallen, das Ergebnis ist dasselbe
  for (let year = 1985; year < from; year++) {
    const overview = taxOverview(source, properties, year, taxReportFor)
    for (const row of overview.rows) {
      if (!row.ok) assert.fail(`${year} ${row.name}: ${row.error}`)
      assert.deepEqual([row.sums.incomeCents, row.sums.deductibleCents], [0, 0], `${year} ${row.name}`)
    }
  }
  const shown = data.properties.flatMap((p) => p.cells.map((c) => c.year))
  assert.ok(shown.length > 0 && Math.min(...shown) >= from)
})

test('Überschuss über die Jahre (#1100): Angaben vor 1950 bestimmen die Jahre nicht (Tippfehler)', () => {
  const { source: base, properties } = stock(2)
  const [first, ...rest] = base.payments
  if (!first) assert.fail('keine Zahlung')
  const source = { ...base, payments: [{ ...first, date: '0024-05-03' }, ...rest] } as TaxSource
  const years = new Set<number>()
  const counting: typeof taxReportFor = (src, pid, y, parts, options) => { years.add(y); return taxReportFor(src, pid, y, parts, options) }
  const data = surplusYears(source, properties, 2029, counting)
  assert.ok((data.fromYear ?? 0) >= 1950, `ab ${data.fromYear}`)
  assert.ok(Math.min(...years) >= 1950)
})

// #1144: verkauft und archiviert, das Mietverhältnis steht noch offen da. Der Geldfluss zählt, wann er fließt (§ 11 EStG).
test('Überschuss über die Jahre (#1144): nach der Archivierung fallen nur Jahre ohne Betrag weg, eine späte Zahlung bleibt', () => {
  const { source: base, properties } = stock(1)
  const own = properties[0] ?? assert.fail('kein Objekt')
  const tenancy = base.tenancies.find((t) => base.units.some((u) => u.id === t.unitId && u.propertyId === own.id)) ?? assert.fail('kein Mietverhältnis')
  const payment = base.payments[0] ?? assert.fail('keine Zahlung')
  const source = { ...base, costItems: [], tenancies: [{ ...tenancy, start: '2022-01-01', end: null }], payments: ['2023-05-03', '2027-02-03'].map((date, i) => ({ ...payment, id: `z${i}`, tenancyId: tenancy.id, date, amountCents: 50000 })) } as TaxSource
  const years = (archivedOn: string | null) => surplusYears(source, [{ ...own, archivedOn }], 2029, taxReportFor).properties[0]?.cells.map((c) => c.year)
  assert.deepEqual(years(null), [2023, 2024, 2025, 2026, 2027, 2028, 2029])
  assert.deepEqual(years('2024-06-30'), [2023, 2024, 2027])
})
