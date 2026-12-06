// Invariante I8 (#316, Plan S1-4.3, Review Focus 5): Aufteilen einer Rechnung nach Tagen und der Wechsel des Rhythmus
// teilen die enthaltene Umsatzsteuer mit, ohne Restcent zu verlieren. Über einen Zufallsbestand mit festem Startwert:
// Rechnungen mit Leistungszeitraum über zwei Zeiträume, mit enthaltener Steuer (ein Satz oder aus Teilbeträgen), beim
// Speichern aufgeteilt; danach Rhythmus 12 → ab 07/2026 → 12. Nach jedem Schritt ergibt die Steuer aller Teile je Satz
// die Steuer der Rechnungen, und kein Teil trägt mehr Steuer als Betrag.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { applyPeriodChange, previewPeriodChange } from '../src/db/periodChange.ts'
import { createEntity, PeriodConflict, PeriodError, saveCostItemSplit } from '../src/db/repository.ts'
import { readCostItems, readStock } from '../src/db/read.ts'
import { periodContaining, rulesOf } from '../../shared/period.ts'
import type { CostItem, PeriodRules, VatByRate } from '../../shared/types.ts'
import { openFreshDatabase } from '../testing/freshDatabase.ts'
import { splitInputVat, splitInputVatParts } from '../src/serviceSplit.ts'

const P = 'objekt-1'
const TODAY = '2026-12-06'

function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

test('splitInputVat: nach Beträgen, Summe bleibt, kein Teil über seinem Betrag, Gutschrift mit Vorzeichen', () => {
  assert.deepEqual(splitInputVat(19, [50, 50]), [10, 9])
  assert.deepEqual(splitInputVat(-19, [-50, -50]), [-10, -9])
  assert.deepEqual(splitInputVat(0, [1, 2]), [0, 0])
  const r = rng(7)
  for (let k = 0; k < 500; k++) {
    const parts = Array.from({ length: 1 + Math.floor(r() * 4) }, () => Math.floor(r() * 5000))
    const total = parts.reduce((a, b) => a + b, 0)
    const vat = Math.floor(r() * (total + 1))
    const got = splitInputVat(vat, parts)
    assert.equal(got.reduce((a, b) => a + b, 0), vat, JSON.stringify({ vat, parts, got }))
    got.forEach((g, i) => assert.ok(g >= 0 && g <= (parts[i] ?? 0), JSON.stringify({ vat, parts, got })))
  }
})

test('splitInputVatParts: je Satz genau, je Teil die Summe von splitInputVat', () => {
  const byRate: VatByRate[] = [{ rate: 7, included: false, netCents: 50000, vatCents: 3500 }, { rate: 19, included: false, netCents: 30000, vatCents: 5700 }]
  const parts = splitInputVatParts({ inputVatCents: 9200, inputVatByRate: byRate }, [44600, 44600])
  assert.deepEqual(parts.map((p) => p.inputVatCents), splitInputVat(9200, [44600, 44600]))
  for (const rate of [7, 19]) {
    const want = byRate.find((b) => b.rate === rate)
    assert.equal(parts.reduce((s, p) => s + (p.inputVatByRate?.find((b) => b.rate === rate)?.vatCents ?? 0), 0), want?.vatCents)
    assert.equal(parts.reduce((s, p) => s + (p.inputVatByRate?.find((b) => b.rate === rate)?.netCents ?? 0), 0), want?.netCents)
  }
  for (const p of parts) assert.equal(p.inputVatByRate?.reduce((s, b) => s + b.vatCents, 0), p.inputVatCents)
  assert.deepEqual(splitInputVatParts({ inputVatCents: null, inputVatByRate: null }, [1, 2]), [{ inputVatCents: null, inputVatByRate: null }, { inputVatCents: null, inputVatByRate: null }])
})

const SPANS: readonly (readonly [string, string])[] = [
  ['2025-07-01', '2026-06-30'], ['2026-01-01', '2026-12-31'], ['2026-03-01', '2027-02-28'], ['2026-04-01', '2026-09-30'], ['2025-10-01', '2026-03-31'],
]
const COLD = ['Gartenpflege', 'Hausreinigung', 'Hauswart', 'Wasser/Abwasser'] as const
type Sums = { total: number; byRate: Record<number, { net: number; vat: number }>; items: number }

function sumsOf(items: readonly CostItem[]): Sums {
  const out: Sums = { total: 0, byRate: {}, items: 0 }
  for (const c of items) {
    if (c.inputVatCents == null) continue
    out.items++
    out.total += c.inputVatCents
    const inRange = c.amountCents >= 0 ? c.inputVatCents >= 0 && c.inputVatCents <= c.amountCents : c.inputVatCents <= 0 && c.inputVatCents >= c.amountCents
    assert.ok(inRange, `${c.description} ${c.period}: Steuer ${c.inputVatCents} bei Betrag ${c.amountCents}`)
    if (c.inputVatByRate) {
      assert.equal(c.inputVatByRate.reduce((s, b) => s + b.vatCents, 0), c.inputVatCents, `${c.description}: Sätze ergeben die Steuer`)
      for (const b of c.inputVatByRate) {
        const row = out.byRate[b.rate] ?? { net: 0, vat: 0 }
        row.net += b.netCents
        row.vat += b.vatCents
        out.byRate[b.rate] = row
      }
    }
  }
  return out
}

for (const seed of [1, 2, 3, 4, 5, 6]) {
  test(`I8: Aufteilen und zurück, die Steuer der Teile ergibt die Steuer der Rechnungen (Startwert ${seed})`, async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-ust-teilen-'))
    const r = rng(seed)
    const pick = <X>(xs: readonly X[]): X => xs[Math.floor(r() * xs.length)] ?? assert.fail('leere Auswahl')
    let n = 0
    const ids = (): string => `id-${String(++n).padStart(4, '0')}`
    const opened = await openFreshDatabase(dir)
    try {
      let expected: Sums = { total: 0, byRate: {}, items: 0 }
      const invoices: { total: number; byRate: Record<number, { net: number; vat: number }> } = { total: 0, byRate: {} }
      await opened.write(async (db) => {
        for (const u of [1, 2]) await createEntity(db, 'units', `u${u}`, { propertyId: P, name: `u${u}`, areaM2: 40 + u * 10, participates: true })
        for (let k = 0; k < 10; k++) {
          const span = pick(SPANS)
          const amountCents = 1000 + Math.floor(r() * 200000)
          const parts = r() < 0.4
          let vat: { inputVatCents: number; inputVatByRate: VatByRate[] | null } | null = null
          if (parts) {
            const net7 = Math.floor(amountCents * 0.5 / 1.07)
            const vat7 = Math.round(net7 * 7 / 100)
            const rest = amountCents - net7 - vat7
            const net19 = Math.round(rest * 100 / 119)
            const vat19 = rest - net19
            vat = { inputVatCents: vat7 + vat19, inputVatByRate: [{ rate: 7, included: false, netCents: net7, vatCents: vat7 }, { rate: 19, included: false, netCents: net19, vatCents: vat19 }] }
          } else if (r() < 0.8) {
            vat = { inputVatCents: Math.round(amountCents * 19 / 119), inputVatByRate: null }
          }
          const body = {
            category: pick(COLD), description: `Rechnung ${k}`, amountCents, key: 'area', serviceFrom: span[0], serviceTo: span[1], taxYear: Number(span[1].slice(0, 4)),
            ...(vat ?? {}), invoiceDate: span[1],
          }
          try {
            try {
              await saveCostItemSplit(db, P, body, null, ids)
            } catch (err) {
              if (!(err instanceof PeriodError)) throw err
              const rules = rulesOf((await readStock(db)).properties.find((p) => p.id === P) ?? assert.fail('Objekt fehlt'))
              await createEntity(db, 'costItems', ids(), { ...body, propertyId: P, period: periodContaining(rules, span[0]).key })
            }
          } catch (err) {
            if (!(err instanceof PeriodError || err instanceof PeriodConflict)) throw err
            continue
          }
          if (vat === null) continue
          invoices.total += vat.inputVatCents
          for (const b of vat.inputVatByRate ?? []) {
            const row = invoices.byRate[b.rate] ?? { net: 0, vat: 0 }
            row.net += b.netCents
            row.vat += b.vatCents
            invoices.byRate[b.rate] = row
          }
        }
        expected = sumsOf(await readCostItems(db))
      })
      assert.equal(expected.total, invoices.total, 'Aufteilen beim Speichern verliert keinen Cent')
      assert.deepEqual(expected.byRate, invoices.byRate, 'je Satz ebenso')
      assert.ok(expected.items > 10, 'es wurde wirklich aufgeteilt')
      const rhythms: PeriodRules[] = [{ startMonth: 1, changes: ['2026-07'] }, { startMonth: 1, changes: [] }]
      for (const rules of rhythms) {
        await opened.write(async (db) => {
          const v = (await previewPeriodChange(db, P, rules, TODAY)) ?? assert.fail('keine Vorschau')
          assert.deepEqual(v.blocked, [])
          await applyPeriodChange(db, P, rules, {
            understood: true, token: v.token,
            groups: Object.fromEntries(v.groups.map((g) => [g.id, g.suggested || (g.options[0]?.key ?? '')])),
            taxYears: Object.fromEntries(v.taxYears.map((t) => [t.key, t.suggested])),
          }, ids, TODAY)
          const now = sumsOf(await readCostItems(db))
          assert.equal(now.total, invoices.total, `Wechsel auf ${JSON.stringify(rules)}: Summe der Steuer`)
          assert.deepEqual(now.byRate, invoices.byRate, `Wechsel auf ${JSON.stringify(rules)}: je Satz`)
        })
      }
    } finally {
      opened.close()
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
}
