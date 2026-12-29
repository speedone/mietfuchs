// Durchlaufprobe P1 (#1341): Ein Beleg ist die Summe seiner Positionen über alle Abrechnungszeiträume, und jede Position
// steht über alle Steuerjahre genau einmal mit ihrem Betrag da.
//
// 1. Über Zufallsbestände (Steuer und Vergleich der Rechenkerne): je Position ein bestimmbares Steuerjahr, und über alle
//    Steuerübersichten der ganze Betrag, nie doppelt, nie gar nicht.
// 2. Über die echten Schreibwege in einer Datenbank: Rechnungen über mehrere Zeiträume werden nach Tagen geteilt, danach
//    werden Teile geändert und gelöscht, Rechnungen erneut gespeichert und der Rhythmus liegt schief (Rumpfjahre). Was
//    der Vermieter je Beleg eingegeben hat, führt nur der Test; nach jedem angenommenen Schritt ergeben die Positionen des
//    Belegs genau das, in den Zeiträumen und in den Steuerjahren.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { eq } from 'drizzle-orm'
import type { OpenedDatabase } from '../src/db/open.ts'
import { openFreshDatabase } from '../testing/freshDatabase.ts'
import { createEntity, PeriodConflict, PeriodError, removeEntity, saveCostItemSplit, updateEntity } from '../src/db/repository.ts'
import { readStock } from '../src/db/read.ts'
import { periodChanges, properties } from '../src/db/schema.ts'
import { outflowShares } from '../src/outflow.ts'
import { startYearOf } from '../../shared/period.ts'
import type { CostItem } from '../../shared/types.ts'
import { randomTaxStock, TAX_STOCK_PROPERTY, withPaymentVariety, type TaxSource } from '../testing/taxStock.ts'
import { makeRng } from '../../shared/testing/random.ts'
import { compareCases } from '../testing/kernelStocks.ts'
import { outflowProbe, receiptProbe, taxProbe, type OutflowPart, type Receipt } from '../testing/durchlauf/passThrough.ts'
import { itemsOf, RESERVE_CATEGORY, sharesIn, taxLines } from '../testing/durchlauf/stockFacts.ts'

const FROM = Number(process.env.INV_FROM ?? 1)
const TO = Number(process.env.INV_TO ?? 12)
const TODAY = '2032-12-31'
const P = TAX_STOCK_PROPERTY

// Die Jahre, in denen eine Position des Objekts abfließen kann, mit einem Jahr Rand
function yearsOf(source: TaxSource, propertyId: string): number[] {
  const share = sharesIn(source, propertyId)
  const all = itemsOf(source, propertyId).flatMap((c) => [startYearOf(c.period), ...share(c).map((s) => s.year)]).filter((y) => Number.isInteger(y))
  const [from, to] = [Math.min(...all) - 1, Math.max(...all) + 1]
  return Array.from({ length: to - from + 1 }, (_, i) => from + i)
}
// Die Zuführung zur Rücklage führt die Steuerübersicht eigens (`reserveContributionCents`); die Gesamtprobe P4 zählt sie mit.
const inTax = (source: TaxSource, propertyId: string): CostItem[] => itemsOf(source, propertyId).filter((c) => c.category !== RESERVE_CATEGORY)

test('P1 über Zufallsbestände: jede Position hat ein Steuerjahr und steht über alle Steuerübersichten genau einmal mit ihrem Betrag', () => {
  let positions = 0
  let moved = 0
  for (let seed = FROM; seed <= TO; seed++) {
    const cases = [{ label: `Steuer, Startwert ${seed}`, source: withPaymentVariety(randomTaxStock(makeRng(seed)).source, seed) }, ...(seed % 3 === 1 ? compareCases(seed).map((c) => ({ label: `${c.label}, Startwert ${seed}`, source: c.stock })) : [])]
    for (const { label, source } of cases) {
      for (const propertyId of new Set([P, ...(source.properties ?? []).map((p) => p.id)])) {
        const items = itemsOf(source, propertyId)
        if (items.length === 0) continue
        const share = sharesIn(source, propertyId)
        assert.deepEqual(outflowProbe(items, share), [], `${label}, ${propertyId}`)
        assert.deepEqual(taxProbe(inTax(source, propertyId), taxLines(source, propertyId, yearsOf(source, propertyId), TODAY).lines), [], `${label}, ${propertyId}`)
        positions += items.length
        moved += items.filter((c) => share(c)[0]?.year !== startYearOf(c.period)).length
      }
    }
  }
  assert.ok(positions >= 30 * (TO - FROM + 1) && moved > 0, `${positions} Positionen, ${moved} in einem anderen Steuerjahr als ihr Zeitraum`)
})

// ---------- über die Schreibwege ----------

type World = { opened: OpenedDatabase; entered: Map<string, number> }
async function withWorld(startMonth: number, changes: readonly string[], work: (w: World) => Promise<void>): Promise<void> {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-durchlauf-'))
  const opened = await openFreshDatabase(dataDir)
  try {
    await opened.write(async (db) => {
      await createEntity(db, 'units', 'u1', { propertyId: P, name: 'EG', areaM2: 80, participates: true })
      await createEntity(db, 'units', 'u2', { propertyId: P, name: 'DG', areaM2: 40, participates: false, selfUsed: true })
      await createEntity(db, 'tenancies', 't1', { unitId: 'u1', tenantName: 'Mieter', persons: 2, start: '2023-01-01', end: null, prepayments: [{ from: '2023-01', monthlyCents: 10_000 }], prepaymentOverrides: {}, baseRents: [{ from: '2023-01', monthlyCents: 70_000 }] })
      await db.update(properties).set({ periodStartMonth: startMonth }).where(eq(properties.id, P))
      for (const fromMonth of changes) await db.insert(periodChanges).values({ propertyId: P, fromMonth })
    })
    await work({ opened, entered: new Map() })
  } finally {
    opened.close()
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
}
const refused = (e: unknown): boolean => e instanceof PeriodError || e instanceof PeriodConflict
// Was dasteht, gegen das Eingegebene: je Beleg die Positionen mit seiner Datei, dazu Steuerjahre und Steuerübersichten.
async function probe(w: World, at: string): Promise<CostItem[]> {
  const stock = await w.opened.read(readStock)
  const items = itemsOf(stock, P)
  const receipts: Receipt[] = [...w.entered].map(([file, enteredCents]) => ({ label: file, enteredCents, partIds: items.filter((c) => c.invoiceFile === file).map((c) => c.id) }))
  assert.deepEqual(receiptProbe(receipts, items), [], at)
  assert.equal(items.filter((c) => c.invoiceFile === undefined || !w.entered.has(c.invoiceFile)).length, 0, `${at}: Position ohne Beleg`)
  assert.deepEqual(outflowProbe(items, sharesIn(stock, P)), [], at)
  if (items.length > 0) assert.deepEqual(taxProbe(items, taxLines(stock, P, yearsOf(stock, P), TODAY).lines), [], at)
  return items
}

test('P1 über die Schreibwege: geteilte Rechnungen, danach geänderte, gelöschte und erneut gespeicherte Teile', async () => {
  let split = 0
  let steps = 0
  let rejected = 0
  for (let seed = FROM; seed <= Math.min(TO, FROM + 5); seed++) {
    const rnd = makeRng(seed * 9_973 + 5)
    const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1))
    const month = (): string => String(int(1, 12)).padStart(2, '0')
    const changes = [...new Set(Array.from({ length: int(0, 2) }, () => `${int(2024, 2026)}-${month()}`))].sort()
    let n = 0
    const newId = (): string => `p${seed}-${++n}`
    await withWorld(int(1, 12), changes, async (w) => {
      for (let step = 0; step < 16; step++) {
        const at = `Startwert ${seed}, Schritt ${step}`
        const items = await probe(w, at)
        const kind = items.length === 0 ? 0 : int(0, 4)
        try {
          if (kind <= 1) {
            // Eine neue Rechnung: Leistung ab einem Tag in 2024 bis 2026, zwei Wochen bis gut zwei Jahre lang
            const serviceFrom = `${int(2024, 2026)}-${month()}-${String(int(1, 28)).padStart(2, '0')}`
            const serviceTo = new Date(Date.parse(`${serviceFrom}T00:00:00Z`) + int(14, 800) * 86_400_000).toISOString().slice(0, 10)
            const file = `beleg-${seed}-${step}.pdf`
            const amountCents = (rnd() < 0.15 ? -1 : 1) * int(100, 900_000)
            const body = { category: rnd() < 0.3 ? 'Nicht umlagefähig' : 'Grundsteuer', description: `Rechnung ${step}`, amountCents, key: 'area', serviceFrom, serviceTo, invoiceFile: file, taxYear: Number(serviceTo.slice(0, 4)) + int(0, 1), confirmPaidOn: true, confirmTaxYear: true }
            const parts = await w.opened.write((db) => saveCostItemSplit(db, P, body, null, newId))
            assert.ok(parts.length >= 2, at)
            w.entered.set(file, amountCents)
            split++
          } else if (kind === 2) {
            // Der Betrag eines Teils von Hand geändert: Der Beleg ändert sich um genau den Unterschied
            const c = items[int(0, items.length - 1)] ?? assert.fail()
            const amountCents = c.amountCents + int(-5_000, 5_000)
            await w.opened.write((db) => updateEntity(db, 'costItems', c.id, { amountCents, confirmPaidOn: true, confirmTaxYear: true }))
            w.entered.set(c.invoiceFile ?? assert.fail(), (w.entered.get(c.invoiceFile ?? '') ?? 0) + amountCents - c.amountCents)
          } else if (kind === 3) {
            const c = items[int(0, items.length - 1)] ?? assert.fail()
            assert.equal(await w.opened.write((db) => removeEntity(db, 'costItems', c.id)), true, at)
            const rest = (w.entered.get(c.invoiceFile ?? assert.fail()) ?? 0) - c.amountCents
            if (items.some((x) => x.id !== c.id && x.invoiceFile === c.invoiceFile)) w.entered.set(c.invoiceFile ?? '', rest)
            else { assert.equal(rest, 0, `${at}: der letzte Teil trug nicht den Rest des Belegs`); w.entered.delete(c.invoiceFile ?? '') }
          } else {
            // Das Jahr der Zahlung eines Teils geändert: Der Betrag bleibt, nur das Steuerjahr wandert
            const c = items[int(0, items.length - 1)] ?? assert.fail()
            await w.opened.write((db) => updateEntity(db, 'costItems', c.id, { taxYear: startYearOf(c.period) + int(0, 2), confirmPaidOn: true, confirmTaxYear: true }))
          }
          steps++
        } catch (e) {
          if (!refused(e) && !(e instanceof Error && /^(Diese|Die|Das|Bitte|Ein)/.test(e.message))) throw e
          rejected++
        }
      }
      await probe(w, `Startwert ${seed}, am Ende`)
    })
  }
  assert.ok(split >= 3 * Math.min(6, TO - FROM + 1) && steps > split, `${split} geteilte Rechnungen, ${steps} angenommene und ${rejected} abgelehnte Schritte`)
})

// Früher (Durchsicht zu #255, K1): Die Regel fragte `taxYear !== undefined`. Ein `null`, das an einer Grenze durchrutschte,
// hieß dann ein Jahr „null“, und die Position fiel still aus jeder Steuerübersicht; alle Summen je Jahr gingen weiter auf.
test('P1 schlägt an: ein Steuerjahr „null“, eine Position in zwei Jahren und ein verlorener Teil einer geteilten Rechnung', () => {
  const stock = randomTaxStock(makeRng(5)).source
  const items = itemsOf(stock, P)
  const victim = items.find((c) => c.category !== RESERVE_CATEGORY && c.amountCents > 0 && c.operatingPower === undefined) ?? assert.fail('keine Position')
  const slipped = { ...victim, taxYear: null as unknown as number }
  const before255 = (c: CostItem): OutflowPart[] => [{ year: c.taxYear !== undefined ? c.taxYear : startYearOf(c.period), cents: c.amountCents }]
  assert.deepEqual(outflowProbe([slipped], before255), [`${victim.id}: Steuerjahr „null“ ist kein Jahr`])
  // Die heutige Regel fängt dasselbe `null` ab
  assert.deepEqual(outflowProbe([slipped], (c) => outflowShares(c, { from: `${startYearOf(c.period)}-01-01` })), [])

  const lines = taxLines(stock, P, yearsOf(stock, P), TODAY).lines
  assert.deepEqual(taxProbe(inTax(stock, P), lines), [])
  assert.match(taxProbe(inTax(stock, P), lines.filter((l) => l.costItemId !== victim.id)).join('\n'), new RegExp(`^${victim.id}: fehlt in jeder Steuerübersicht`))
  const twice = lines.find((l) => l.costItemId === victim.id) ?? assert.fail()
  assert.deepEqual(taxProbe(inTax(stock, P), [...lines, { ...twice, year: twice.year + 1 }]).map((v) => v.replace(/ \(.*| zusammen.*/, '')), [`${victim.id}: steht in 2 Steuerübersichten`, `${victim.id}: Steuerübersichten`])

  // Eine Rechnung über 365,00 €, nach Tagen in 181,00 € und 184,00 € geteilt; ein Teil geht verloren, oder er steht doppelt da
  const parts = [{ id: 'a', amountCents: 18_100 }, { id: 'b', amountCents: 18_400 }]
  const receipt: Receipt = { label: 'grundsteuer.pdf', enteredCents: 36_500, partIds: ['a', 'b'] }
  assert.deepEqual(receiptProbe([receipt], parts), [])
  assert.deepEqual(receiptProbe([receipt], parts.slice(0, 1)), ['grundsteuer.pdf: Position b gibt es nicht mehr', 'grundsteuer.pdf: Positionen zusammen 181.00 €, Beleg 365.00 €'])
  assert.deepEqual(receiptProbe([{ ...receipt, partIds: ['a', 'b', 'b'] }], parts), ['grundsteuer.pdf: dieselbe Position zweimal', 'grundsteuer.pdf: Positionen zusammen 549.00 €, Beleg 365.00 €'])
  assert.deepEqual(receiptProbe([receipt, { label: 'zweiter.pdf', enteredCents: 18_400, partIds: ['b'] }], parts), ['Position b gehört zu mehreren Belegen: grundsteuer.pdf, zweiter.pdf'])
})
