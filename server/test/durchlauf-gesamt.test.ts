// Durchlaufprobe P4 (#1341), die Gesamtprobe: je Objekt und Jahr eine Zeile, und in ihr meinen vier Zahlen dieselben Kosten.
//   Belege     was die Rechnungen nennen (eine aufgeteilte Rechnung mit allen ihren Teilen)
//   Positionen was als Kostenposition dasteht, im Jahr ihrer Zahlung
//   Einträge   was die Abrechnungen daraus an Mieter und Vermieter verteilen oder als nicht verteilt ausweisen
//   Steuer     was die Steuerübersicht des Jahres zeigt, samt der Zuführung zur Rücklage, die sie eigens führt
// Über Zufallsbestände mit festem Startwert (Steuer, Vergleich der Rechenkerne mit allen Zweigen): Kalenderjahr und eigener
// Rhythmus, Heizanlagen mit eigener Heizperiode und getrennter Abrechnung, Eigennutzung, Gutschriften, Betriebsstrom, Kauf
// und Verkauf, Umsatzsteuer. Startwerte über INV_FROM/INV_TO.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { openFreshDatabase } from '../testing/freshDatabase.ts'
import { createEntity, PeriodConflict, PeriodError, removeEntity, saveCostItemSplit, updateEntity } from '../src/db/repository.ts'
import { readStock } from '../src/db/read.ts'
import { randomTaxStock, TAX_STOCK_PROPERTY, withPaymentVariety, type TaxSource } from '../testing/taxStock.ts'
import { makeRng } from '../../shared/testing/random.ts'
import { compareCases } from '../testing/kernelStocks.ts'
import { taxSplitProbe, totalsProbe, totalsRows, type TotalsRow } from '../testing/durchlauf/passThrough.ts'
import { itemsOf, RESERVE_CATEGORY, totalsInput } from '../testing/durchlauf/stockFacts.ts'
import { allowsSpread } from '../../shared/spread.ts'
import type { SpreadYears } from '../../shared/types.ts'

const FROM = Number(process.env.INV_FROM ?? 1)
const TO = Number(process.env.INV_TO ?? 10)
const TODAY = '2032-12-31'

// Verteilung nach § 82b EStDV auf zwei bis fünf Jahre an jeder zweiten Position, die sie zulässt
function spread(source: TaxSource, seed: number): TaxSource {
  const rnd = makeRng(seed * 811 + 7)
  const N: readonly SpreadYears[] = [2, 3, 4, 5]
  return { ...source, costItems: source.costItems.map((c) => (allowsSpread(c) && rnd() < 0.5 ? { ...c, spreadYears: N[Math.floor(rnd() * N.length)] ?? 2 } : c)) }
}
function* stocks(): Generator<{ label: string; source: TaxSource }> {
  for (let seed = FROM; seed <= TO; seed++) {
    yield { label: `Steuer, Startwert ${seed}`, source: withPaymentVariety(randomTaxStock(makeRng(seed)).source, seed) }
    yield { label: `Steuer mit Verteilung, Startwert ${seed}`, source: spread(randomTaxStock(makeRng(seed + 500)).source, seed) }
    if (seed % 2 === 1) for (const c of compareCases(seed)) yield { label: `${c.label}, Startwert ${seed}`, source: c.stock }
  }
}

test('P4: je Objekt und Jahr Belege = Positionen = Einträge = Steuer', () => {
  let rows = 0
  let cents = 0
  let spreads = 0
  const kinds = new Set<string>()
  for (const { label, source } of stocks()) {
    for (const propertyId of new Set([TAX_STOCK_PROPERTY, ...(source.properties ?? []).map((p) => p.id)])) {
      if (itemsOf(source, propertyId).length === 0) continue
      const input = totalsInput(source, propertyId, TODAY)
      const lines = totalsRows(input)
      assert.deepEqual(totalsProbe(lines), [], `${label}, ${propertyId}`)
      // Die Steuer teilt jeden Betrag restlos auf, und was sie nach § 82b EStDV verschiebt, kommt in den Folgejahren zurück
      assert.deepEqual(taxSplitProbe(itemsOf(source, propertyId).filter((c) => c.category !== RESERVE_CATEGORY), input.tax), [], `${label}, ${propertyId}`)
      spreads += input.tax.filter((t) => t.of !== undefined).length
      rows += lines.filter((r) => r.positionsCents !== 0).length
      cents += lines.reduce((a, r) => a + Math.abs(r.positionsCents), 0)
      kinds.add(label.split(',')[0] ?? '')
    }
  }
  assert.ok(rows >= 5 * (TO - FROM + 1) && cents > 0 && spreads >= TO - FROM + 1 && kinds.size >= Math.min(3, TO - FROM + 1), `${rows} Zeilen mit Kosten, ${spreads} Raten aus Vorjahren, ${kinds.size} Arten von Beständen`)
})

// Eingebaute Fehler der Art, wie sie hier schon durchgingen, weil jede einzelne Summe aufging: eine Position, die nach einem
// Zahlungsdatum in keiner Steuerübersicht mehr stand (Durchsicht zu #255, K1), eine, die in zwei Jahren zählte, und ein
// Anteil, den keine Abrechnung jemandem zuweist. Die Zeile nennt Jahr und alle vier Zahlen.
test('P4 schlägt an: Position fehlt in der Steuer, steht doppelt darin, oder ein Anteil geht bei der Verteilung verloren', () => {
  const source = randomTaxStock(makeRng(3)).source
  const input = totalsInput(source, TAX_STOCK_PROPERTY, TODAY)
  assert.deepEqual(totalsProbe(totalsRows(input)), [])
  const victim = input.positions.find((p) => p.amountCents > 1000 && input.tax.some((t) => t.costItemId === p.id)) ?? assert.fail('keine Position')
  const row = (r: readonly TotalsRow[], year: number): TotalsRow => r.find((x) => x.year === year) ?? assert.fail(`kein Jahr ${year}`)

  const lost = totalsRows({ ...input, tax: input.tax.filter((t) => t.costItemId !== victim.id) })
  assert.equal(row(lost, victim.year).taxCents, row(lost, victim.year).positionsCents - victim.amountCents)
  assert.match(totalsProbe(lost).join('\n'), new RegExp(`^objekt-1 ${victim.year}: Belege .*, Positionen .*, Einträge .*, Steuer `))

  const twice = totalsRows({ ...input, tax: [...input.tax, { year: victim.year + 1, costItemId: victim.id, amountCents: victim.amountCents }] })
  // Im Folgejahr zeigt die Steuer mehr, als an Positionen dasteht
  assert.equal(totalsProbe(twice).length, 1)
  assert.equal(row(twice, victim.year + 1).taxCents - row(twice, victim.year + 1).positionsCents, victim.amountCents)

  const short = totalsRows({ ...input, entries: new Map([...input.entries].map(([id, c]) => [id, id === victim.id ? c - 1 : c])) })
  assert.deepEqual(totalsProbe(short).map((v) => v.slice(0, 13)), [`objekt-1 ${victim.year}`])
  assert.equal(row(short, victim.year).positionsCents - row(short, victim.year).entriesCents, 1)

  // Ein Teil einer aufgeteilten Rechnung fehlt unter den Positionen: Der Beleg nennt mehr
  const part = totalsRows({ ...input, receipts: new Map([...input.receipts, ['rechnung.pdf', [{ year: victim.year, cents: 12_345 }]]]) })
  assert.equal(row(part, victim.year).receiptsCents - row(part, victim.year).positionsCents, 12_345)
  assert.equal(totalsProbe(part).length, 1)
})

// ---------- Belege aus dem, was eingegeben wurde ----------

// In den Zufallsbeständen oben entsteht die Spalte Belege aus den Positionen. Hier entsteht sie aus den Eingaben: Der Test
// legt Belege über die Schreibwege an und merkt sich je Beleg, welcher Betrag in welchem Jahr gezahlt ist. Ein Objekt im
// Kalenderjahr, damit das ohne die Regeln des Servers feststeht: eine Rechnung über ganze Jahre teilt sich zu gleichen Teilen
// (kein Schaltjahr, Betrag durch die Zahl der Jahre teilbar), jede andere zählt im Jahr der Zahlung, das der Vermieter nennt.
type Entered = { year: number; cents: number }
test('P4 über die Schreibwege: Belege aus den Eingaben = Positionen = Einträge = Steuer, auch mit Verteilung nach § 82b EStDV', async () => {
  let rows = 0
  let spreadItems = 0
  let multi = 0
  for (let seed = FROM; seed <= Math.min(TO, FROM + 5); seed++) {
    const rnd = makeRng(seed * 3_331 + 17)
    const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1))
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-durchlauf-gesamt-'))
    const opened = await openFreshDatabase(dataDir)
    let n = 0
    const newId = (): string => `g${seed}-${++n}`
    const entered = new Map<string, Entered[]>()
    try {
      await opened.write(async (db) => {
        await createEntity(db, 'units', 'u1', { propertyId: TAX_STOCK_PROPERTY, name: 'EG', areaM2: 80, participates: true })
        await createEntity(db, 'units', 'u2', { propertyId: TAX_STOCK_PROPERTY, name: 'DG', areaM2: 40, participates: false, selfUsed: true })
        await createEntity(db, 'tenancies', 't1', { unitId: 'u1', tenantName: 'Mieter', persons: 2, start: '2024-01-01', end: null, prepayments: [{ from: '2024-01', monthlyCents: 10_000 }], prepaymentOverrides: {}, baseRents: [{ from: '2024-01', monthlyCents: 70_000 }] })
      })
      const check = async (at: string): Promise<void> => {
        const stock = await opened.read(readStock)
        const input = totalsInput(stock, TAX_STOCK_PROPERTY, TODAY)
        const items = itemsOf(stock, TAX_STOCK_PROPERTY)
        // Jede Position gehört zu einem Beleg des Tests, und die Spalte Belege kommt allein aus dessen Eingaben
        assert.deepEqual(items.filter((c) => !entered.has(c.invoiceFile ?? '')).map((c) => c.id), [], `${at}: Position ohne Beleg`)
        const lines = totalsRows({ ...input, receipts: entered })
        assert.deepEqual(totalsProbe(lines), [], at)
        assert.deepEqual(taxSplitProbe(items, input.tax), [], at)
        rows += lines.filter((r) => r.receiptsCents !== 0).length
        spreadItems = Math.max(spreadItems, input.tax.filter((t) => t.of !== undefined).length)
      }
      for (let step = 0; step < 14; step++) {
        const at = `Startwert ${seed}, Schritt ${step}`
        const files = [...entered.keys()]
        const kind = files.length === 0 ? 0 : int(0, 5)
        const file = `beleg-${seed}-${step}.pdf`
        try {
          if (kind <= 1) {
            // Eine Rechnung in einem Jahr, gezahlt im selben oder im nächsten; Erhaltungsaufwand manchmal auf mehrere Jahre verteilt
            const year = int(2025, 2027)
            const paid = year + (rnd() < 0.3 ? 1 : 0)
            const upkeep = rnd() < 0.5
            const amountCents = (rnd() < 0.1 ? -1 : 1) * int(1_000, 900_000)
            const spreadYears = upkeep && amountCents > 0 && rnd() < 0.7 ? int(2, 5) : undefined
            await opened.write((db) => createEntity(db, 'costItems', newId(), {
              propertyId: TAX_STOCK_PROPERTY, period: `${year}-01`, category: upkeep ? 'Nicht umlagefähig' : 'Grundsteuer', description: `Rechnung ${step}`, amountCents, key: 'area', invoiceFile: file,
              ...(rnd() < 0.5 ? { taxYear: paid } : { paidOn: `${paid}-0${int(2, 9)}-15` }), ...(spreadYears === undefined ? {} : { spreadYears }), confirmPaidOn: true, confirmTaxYear: true,
            }))
            entered.set(file, [{ year: paid, cents: amountCents }])
          } else if (kind === 2) {
            // Eine Rechnung über zwei oder drei ganze Kalenderjahre: je Jahr derselbe Teil
            const first = int(2025, 2026)
            const count = first === 2025 ? int(2, 3) : 2
            const each = int(100, 300_000)
            const parts = await opened.write((db) => saveCostItemSplit(db, TAX_STOCK_PROPERTY, { category: 'Sach- und Haftpflichtversicherung', description: `Versicherung ${step}`, amountCents: each * count, key: 'area', serviceFrom: `${first}-01-01`, serviceTo: `${first + count - 1}-12-31`, invoiceFile: file, confirmPaidOn: true, confirmTaxYear: true }, null, newId))
            assert.equal(parts.length, count, at)
            entered.set(file, Array.from({ length: count }, (_, k) => ({ year: first + k, cents: each })))
            multi++
          } else if (kind === 3) {
            // Betrag eines Belegs mit einer Position berichtigt
            const target = files.find((f) => (entered.get(f) ?? []).length === 1) ?? assert.fail('kein einfacher Beleg')
            const item = itemsOf(await opened.read(readStock), TAX_STOCK_PROPERTY).find((c) => c.invoiceFile === target) ?? assert.fail()
            const amountCents = item.amountCents + int(1, 5_000)
            await opened.write((db) => updateEntity(db, 'costItems', item.id, { amountCents, confirmPaidOn: true, confirmTaxYear: true }))
            entered.set(target, [{ year: entered.get(target)?.[0]?.year ?? assert.fail(), cents: amountCents }])
          } else if (kind === 4) {
            // Ein Beleg samt allen Positionen gelöscht
            const target = files[int(0, files.length - 1)] ?? assert.fail()
            for (const c of itemsOf(await opened.read(readStock), TAX_STOCK_PROPERTY).filter((x) => x.invoiceFile === target)) assert.equal(await opened.write((db) => removeEntity(db, 'costItems', c.id)), true, at)
            entered.delete(target)
          } else {
            // Das Zahlungsjahr eines einfachen Belegs geändert: Er wandert in ein anderes Steuerjahr
            const target = files.find((f) => (entered.get(f) ?? []).length === 1) ?? assert.fail('kein einfacher Beleg')
            const item = itemsOf(await opened.read(readStock), TAX_STOCK_PROPERTY).find((c) => c.invoiceFile === target) ?? assert.fail()
            const year = Number(item.period.slice(0, 4)) + int(0, 1)
            await opened.write((db) => updateEntity(db, 'costItems', item.id, { taxYear: year, paidOn: null, confirmPaidOn: true, confirmTaxYear: true }))
            entered.set(target, [{ year, cents: item.amountCents }])
          }
        } catch (e) {
          if (!(e instanceof PeriodError || e instanceof PeriodConflict) && !(e instanceof Error && /^(Diese|Die|Das|Bitte|Ein|kein einfacher)/.test(e.message))) throw e
        }
        await check(at)
      }
    } finally {
      opened.close()
      fs.rmSync(dataDir, { recursive: true, force: true })
    }
  }
  assert.ok(rows > 50 && spreadItems > 0 && multi > 0, `${rows} Zeilen, ${spreadItems} Raten aus Vorjahren, ${multi} Rechnungen über mehrere Jahre`)
})

test('P4 schlägt an: die Steuer teilt einen Betrag nicht restlos auf, oder eine verschobene Rate kommt nie zurück', () => {
  // Der erste Bestand mit einer Rate aus einem Vorjahr und einem privaten Teil
  const drawn = (seed: number) => { const source = spread(randomTaxStock(makeRng(seed)).source, 2); return { source, input: totalsInput(source, TAX_STOCK_PROPERTY, TODAY) } }
  const fits = ({ input }: ReturnType<typeof drawn>): boolean => input.tax.some((t) => t.of !== undefined && t.split?.deferredCents !== 0) && input.tax.some((t) => t.split && t.split.privateCents > 0)
  let seed = 502
  let stock = drawn(seed)
  while (!fits(stock) && seed < 600) stock = drawn(++seed)
  const { source, input } = stock
  const items = itemsOf(source, TAX_STOCK_PROPERTY).filter((c) => c.category !== RESERVE_CATEGORY)
  assert.deepEqual(taxSplitProbe(items, input.tax), [])
  const rate = input.tax.find((t) => t.of !== undefined && t.split?.deferredCents !== 0) ?? assert.fail('keine Rate aus einem Vorjahr')
  // Die Rate eines Folgejahres fehlt (etwa weil das Objekt in dem Jahr keine andere Position hat und nichts gerechnet wurde)
  assert.deepEqual(taxSplitProbe(items, input.tax.filter((t) => t !== rate)).map((v) => v.replace(/ \d.*?€/g, '')), [`${rate.of}: von der Verteilung bleiben über alle Jahre verschoben`, `${rate.of}: abziehbar, privat und unentgeltlich über alle Jahre, Betrag`])
  // Ein Cent des privaten Teils geht verloren
  const own = input.tax.find((t) => t.split && t.split.privateCents > 0) ?? assert.fail('keine Position mit privatem Teil')
  const less = input.tax.map((t) => (t === own && t.split ? { ...t, split: { ...t.split, privateCents: t.split.privateCents - 1 } } : t))
  assert.match(taxSplitProbe(items, less).join('\n'), new RegExp(`^${own.costItemId} ${own.year}: abziehbar .* ist nicht der Betrag`))
})
