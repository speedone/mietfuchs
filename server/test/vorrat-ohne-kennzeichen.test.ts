// #1557: Heizöl mit Bestandsrechnung, und die Ölrechnung steht bei den Kosten ohne die Angabe „Brennstoff/Energie“ und ohne
// Lieferung. Zwei Wohnungen (60 und 40 m²), freie Schlüssel, Kalenderjahr 2025, alles über die echten Schreibwege.
//
// Von Hand: Anfangsbestand 1.000 l zu 950 €, Rechnung 2.400 € über 2.000 l, Endbestand 500 l. Verbraucht sind 2.500 l:
// 1.000 l zu 950 € und 1.500 l zu 1,20 € = 2.750 €. Solange die Rechnung keine Lieferung ist, kennt die Bestandsrechnung nur
// den Anfangsbestand (500 l verbraucht) und hat keinen Schlüssel für den Übertrag: Verteilt werden die 2.400 € der Rechnung.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { computeSettlement, type ComputedSettlement } from '../src/calc.ts'
import { createDelivery } from '../src/db/fuel.ts'
import { saveStock } from '../src/db/fuelStock.ts'
import { createHeatingPlant, replaceHeatingPlant } from '../src/db/heating.ts'
import { openFreshDatabase } from '../testing/freshDatabase.ts'
import { readStock } from '../src/db/read.ts'
import { createEntity, HeatingError, updateEntity } from '../src/db/repository.ts'
import { snapshotFor } from '../src/snapshot.ts'
import { HEATING_CATEGORY } from '../../shared/heating.ts'
import { HEATING_TODO_CODES } from '../../shared/heatingTodo.ts'
import { calendarYearPeriod } from '../../shared/period.ts'

type Opened = Awaited<ReturnType<typeof openFreshDatabase>>
type Item = { id: string, description: string, amountCents: number, key?: string, heatingPart?: 'fuel' | 'operating' | 'metering' | null, fuelDeliveryId?: string | null, period?: string, heatingPlantId?: string, tenancyAmounts?: Record<string, number> }
async function withHouse(run: (h: ReturnType<typeof house>) => Promise<void>, energy = 'oil'): Promise<void> {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-vorrat-ok-'))
  const opened = await openFreshDatabase(dataDir)
  try {
    await opened.write(async (db) => {
      await createEntity(db, 'units', 'a', { propertyId: 'objekt-1', name: 'A', areaM2: 60, participates: true })
      await createEntity(db, 'units', 'b', { propertyId: 'objekt-1', name: 'B', areaM2: 40, participates: true })
      await createEntity(db, 'tenancies', 'ta', { unitId: 'a', tenantName: 'Mieter A', persons: 1, start: '2020-01-01' })
      await createEntity(db, 'tenancies', 'tb', { unitId: 'b', tenantName: 'Mieter B', persons: 1, start: '2020-01-01' })
      await createHeatingPlant(db, 'hp', 'objekt-1', { energy, method: 'manual' })
    })
    await run(house(opened))
  } finally {
    opened.close()
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
}
function house(opened: Opened) {
  return {
    settle: async (): Promise<ComputedSettlement> => computeSettlement(snapshotFor(await opened.read(readStock), 'objekt-1', calendarYearPeriod(2025)), {}),
    item: ({ id, key = 'area', ...rest }: Item) => opened.write((db) => createEntity(db, 'costItems', id, { propertyId: 'objekt-1', period: '2025-01', category: HEATING_CATEGORY, key, heatingPlantId: 'hp', ...rest })),
    change: (id: string, body: Record<string, unknown>) => opened.write((db) => updateEntity(db, 'costItems', id, body)),
    delivery: (id: string, body: Record<string, unknown>) => opened.write((db) => createDelivery(db, id, 'hp', { label: 'Heizöl 15.03.2025', deliveredAt: '2025-03-15', invoiceDate: '2025-03-15', quantity: 2000, quantityUnit: 'l', emissionsKg: 5352, co2CostCents: 35000, ...body })),
    swap: (date: string) => opened.write((db) => replaceHeatingPlant(db, 'hp', 'neu', { date, energy: 'oil' })),
    stockOf: (plantId: string, body: Record<string, unknown>) => opened.write((db) => saveStock(db, plantId, '2025-01', { stockUnit: 'l', ...body })),
    stock: (body: Record<string, unknown>) => opened.write((db) => saveStock(db, 'hp', '2025-01', { stockUnit: 'l', openingEmissionsKg: 0, openingCo2Cents: 0, openingInvoicedBefore2023: false, ...body })),
  }
}
const OPENING = { openingQuantity: 1000, openingCostCents: 95000, openingEmissionsKg: 2676, openingCo2Cents: 14000, openingAlreadySettled: false, closingQuantity: 500 }
const OIL: Item = { id: 'oel', description: 'Heizöl 15.03.2025', amountCents: 240000 }
// Was jeder Mieter an Heizkosten trägt, ohne die Abzugszeilen der CO₂-Aufteilung.
const heat = (s: ComputedSettlement): number[] => s.statements.map((st) => st.rows.filter((r) => r.category === HEATING_CATEGORY && r.kind !== 'co2Relief').reduce((a, r) => a + r.shareCents, 0))
const codes = (s: ComputedSettlement): string[] => s.notices.map((x) => x.code)
const noticeOf = (s: ComputedSettlement, code: string) => s.notices.find((x) => x.code === code) ?? assert.fail(`kein Hinweis ${code}: ${codes(s).join(', ')}`)

test('#1557: Rechnung ohne Angabe neben dem Vorrat ist ein Fehler, der die Position und den nächsten Schritt nennt; der Betrag bleibt', async () => {
  await withHouse(async (h) => {
    await h.stock(OPENING)
    await h.item(OIL)
    const s = await h.settle()
    // Der Betrag bleibt der der Rechnung, nach Fläche: 1.440 € und 960 €. Geraten wird nichts.
    assert.deepEqual(heat(s), [144000, 96000])
    const n = noticeOf(s, 'fuel.stock-unmarked')
    assert.equal(n.level, 'error')
    assert.deepEqual(n.subject, { kind: 'heatingCosts', id: 'hp' })
    assert.match(n.text, /^Heizanlage, Heizperiode 2025: An „Heizöl 15\.03\.2025“ fehlt die Angabe, ob es Brennstoff ist\./)
    assert.match(n.text, /verteilt Mietfuchs die Rechnung, wie sie ist, und rechnet den Vorrat nicht an/)
    assert.match(n.text, /§ 7 Abs\. 2 HeizkostenV/)
    assert.match(n.text, /„Brennstoff\/Energie“ und verknüpfen Sie sie auf der Seite Heizkosten mit ihrer Lieferung/)
    assert.match(n.text, /bei einer Wartung „Betrieb, Wartung, Strom der Heizung“/)
    // Der alte Hinweis verlangte hier den Bestand, der schon eingetragen ist, und steht nicht mehr daneben.
    assert.ok(!codes(s).includes('fuel.manual-by-delivery'), codes(s).join(', '))
    assert.doesNotMatch(s.notices.map((x) => x.text).join(' | '), /Tragen Sie Anfangs- und Endbestand/)
    assert.ok(HEATING_TODO_CODES['fuel.stock-unmarked'] !== undefined)
    // Das Beispiel, an dem der Client die Gliederung prüft, ist dieser Text.
    const samples: unknown = JSON.parse(fs.readFileSync(new URL('../../client/src/testing/noticeSamples.json', import.meta.url), 'utf8'))
    const sample = Array.isArray(samples) ? samples.find((x: { code?: string }) => x.code === 'fuel.stock-unmarked') : undefined
    assert.equal(sample?.text, n.text)
  })
})

test('#1557: Der Weg aus dem Fehler: gekennzeichnet rechnet der Vorrat mit, verknüpft stimmt der Verbrauch (2.750 €)', async () => {
  await withHouse(async (h) => {
    await h.stock(OPENING)
    await h.item(OIL)
    // Gekennzeichnet: Der Übertrag hat einen Schlüssel. Die Bestandsrechnung kennt die Rechnung noch nicht (500 l aus dem
    // Anfangsbestand verbraucht, Rest 500 l zu 475 €): 2.400 + 950 − 475 = 2.875 €, und `fuel.stock-unlinked` führt weiter.
    await h.change('oel', { heatingPart: 'fuel' })
    const marked = await h.settle()
    assert.deepEqual(heat(marked), [172500, 115000])
    assert.ok(codes(marked).includes('fuel.stock-unlinked') && !codes(marked).includes('fuel.stock-unmarked'), codes(marked).join(', '))
    // Verknüpft: 950 € + 1.500 l zu 1,20 € = 2.750 €, davon 60 % und 40 %.
    await h.delivery('d1', {})
    await h.change('oel', { fuelDeliveryId: 'd1' })
    const linked = await h.settle()
    assert.deepEqual(heat(linked), [165000, 110000])
    assert.ok(!codes(linked).some((c) => c === 'fuel.stock-unmarked' || c === 'fuel.stock-unlinked' || c === 'fuel.manual-by-delivery'), codes(linked).join(', '))
  })
})

test('#1557: Eine Wartung ohne Angabe gilt nie als Öl; als Betrieb gekennzeichnet bleibt die Warnung, mit dem Schritt, der hilft', async () => {
  await withHouse(async (h) => {
    await h.stock(OPENING)
    await h.item({ id: 'wartung', description: 'Wartung Brenner', amountCents: 20000 })
    const open = await h.settle()
    // 200 € nach Fläche, nichts aus dem Vorrat: Ob die Position Brennstoff ist, entscheidet nur der Vermieter.
    assert.deepEqual(heat(open), [12000, 8000])
    assert.match(noticeOf(open, 'fuel.stock-unmarked').text, /An „Wartung Brenner“ fehlt die Angabe/)
    await h.change('wartung', { heatingPart: 'operating' })
    const s = await h.settle()
    assert.deepEqual(heat(s), [12000, 8000])
    assert.ok(!codes(s).includes('fuel.stock-unmarked'), codes(s).join(', '))
    const n = noticeOf(s, 'fuel.manual-by-delivery')
    assert.equal(n.level, 'warning')
    assert.match(n.text, /gibt es keinen Schlüssel/)
    // Der Bestand ist eingetragen: Der Schritt ist die Brennstoffrechnung, nicht der Bestand.
    assert.doesNotMatch(n.text, /Tragen Sie Anfangs- und Endbestand/)
    assert.match(n.text, /Erfassen Sie die Brennstoffrechnung bei den Kosten mit einem Umlageschlüssel, kennzeichnen Sie sie als „Brennstoff\/Energie“ und verknüpfen Sie sie auf der Seite Heizkosten mit ihrer Lieferung\./)
    // Eingestuft wird hier nach dem Verbrauch laut Bestand (1.338 kg auf 100 m² = 13,4), nicht nach Lieferungen.
    assert.doesNotMatch(n.text, /gelieferten statt den verbrauchten kg/)
    assert.equal(s.heating?.[0]?.co2?.kgPerM2, 13.4)
  })
})

test('#1557: Mehrere Positionen ohne Angabe stehen alle im Fehler; Einzelbeträge, Gutschriften und Gekennzeichnetes nicht', async () => {
  await withHouse(async (h) => {
    await h.stock(OPENING)
    await h.item(OIL)
    await h.item({ id: 'wartung', description: 'Wartung Brenner', amountCents: 20000 })
    await h.item({ id: 'ablesung', description: 'Ablesung', amountCents: 9000, heatingPart: 'metering' })
    await h.item({ id: 'gut', description: 'Gutschrift', amountCents: -5000 })
    await h.item({ id: 'einzel', description: 'Aufstellung', amountCents: 10000, key: 'amounts', tenancyAmounts: { ta: 6000, tb: 4000 } })
    const text = noticeOf(await h.settle(), 'fuel.stock-unmarked').text
    assert.match(text, /An „Heizöl 15\.03\.2025“ und „Wartung Brenner“ fehlt die Angabe, ob es Brennstoff ist\./)
    assert.match(text, /verteilt Mietfuchs die Rechnungen, wie sie sind, und rechnet den Vorrat nicht an/)
    // Genannt sind nur diese beiden: nicht die gekennzeichnete Ablesung, die Gutschrift oder die Einzelbeträge.
    assert.doesNotMatch(text, /„Ablesung“|„Gutschrift“|„Aufstellung“/)
  })
})

test('#1557: Nur Einzelbeträge neben dem Vorrat: kein Fehler, den ein Kennzeichen nicht löst', async () => {
  await withHouse(async (h) => {
    await h.stock(OPENING)
    await h.item({ id: 'einzel', description: 'Heizöl laut Aufstellung', amountCents: 240000, key: 'amounts', tenancyAmounts: { ta: 144000, tb: 96000 } })
    const s = await h.settle()
    assert.deepEqual(heat(s), [144000, 96000])
    assert.ok(!codes(s).includes('fuel.stock-unmarked'), codes(s).join(', '))
    assert.equal(noticeOf(s, 'fuel.manual-by-delivery').level, 'warning')
  })
})

test('#1557: Ohne Bestand bleibt der Hinweis, wie er war: Bestand eintragen, Einstufung nach gelieferten kg', async () => {
  await withHouse(async (h) => {
    await h.item(OIL)
    const s = await h.settle()
    assert.deepEqual(heat(s), [144000, 96000])
    assert.ok(!codes(s).includes('fuel.stock-unmarked'), codes(s).join(', '))
    const n = noticeOf(s, 'fuel.manual-by-delivery')
    assert.match(n.text, /Auch die CO₂-Einstufung beruht dann auf den gelieferten statt den verbrauchten kg/)
    assert.match(n.text, /Tragen Sie Anfangs- und Endbestand auf der Seite Heizkosten in der Karte „Vorrat“ ein\.$/)
  })
})

test('#1557: In der App hat eine Lieferung bei freien Schlüsseln keinen eigenen Betrag: Die Rechnung daneben ist schon heute ein Fehler mit dem richtigen Schritt', async () => {
  await withHouse(async (h) => {
    await h.stock({ openingQuantity: 0, openingCostCents: 0, closingQuantity: 1500 })
    await assert.rejects(h.delivery('d0', { amountCents: 240000 }), (err: unknown) => err instanceof HeatingError && /steht der Betrag in der Kostenposition/.test(err.message))
    await h.delivery('d1', {})
    await h.item(OIL)
    const s = await h.settle()
    assert.deepEqual(heat(s), [144000, 96000])
    const n = noticeOf(s, 'fuel.stock-invalid')
    assert.equal(n.level, 'error')
    assert.match(n.text, /die Lieferung „Heizöl 15\.03\.2025“ hat keinen Betrag/)
    assert.match(n.text, /Verknüpfen Sie die Kostenposition der Rechnung mit der Lieferung „Heizöl 15\.03\.2025“\./)
    // Ein Fehler genügt: Der zweite sagte dasselbe mit einem anderen Schritt.
    assert.ok(!codes(s).includes('fuel.stock-unmarked'), codes(s).join(', '))
  })
})

test('#1557: Pellets ohne CO₂-Kosten: derselbe Fehler, kein Satz zur Einstufung', async () => {
  await withHouse(async (h) => {
    await h.stock({ stockUnit: 'kg', openingQuantity: 1000, openingCostCents: 30000, closingQuantity: 500, openingAlreadySettled: false })
    await h.item({ id: 'pellets', description: 'Pellets 03/2025', amountCents: 90000 })
    const s = await h.settle()
    assert.deepEqual(heat(s), [54000, 36000])
    assert.match(noticeOf(s, 'fuel.stock-unmarked').text, /An „Pellets 03\/2025“ fehlt die Angabe/)
  }, 'pellets')
})

// Ab dem zweiten Jahr nimmt der Vorrat den Schlüssel der Vorperiode, und nichts sagte, dass die Rechnung dieses Jahres fehlt.
// Von Hand: 2.400 € wie erfasst + 950 € Anfangsbestand − 475 € (500 l zu 0,95 €) = 2.875 € statt 2.750 €.
test('#1557: Kommt der Schlüssel aus dem Vorjahr, nennt eine Warnung die Rechnung ohne Angabe; gekennzeichnet und verknüpft stimmt der Betrag', async () => {
  await withHouse(async (h) => {
    await h.item({ id: 'vorjahr', description: 'Heizöl 2024', amountCents: 100000, heatingPart: 'fuel', period: '2024-01' })
    await h.stock(OPENING)
    await h.item(OIL)
    const s = await h.settle()
    assert.deepEqual(heat(s), [172500, 115000])
    const n = noticeOf(s, 'fuel.stock-unlinked')
    assert.equal(n.level, 'warning')
    assert.match(n.text, /An „Heizöl 15\.03\.2025“ fehlt die Angabe, ob es Brennstoff ist.+keine Brennstoffrechnung gekennzeichnet.+„Brennstoff\/Energie“.+bei einer Wartung „Betrieb, Wartung, Strom der Heizung“/)
    // Als Wartung gekennzeichnet: Es gab keinen Zukauf, der Betrag stimmt, und die Warnung ist weg.
    await h.change('oel', { heatingPart: 'operating' })
    assert.ok(!codes(await h.settle()).includes('fuel.stock-unlinked'))
    await h.delivery('d1', {})
    await h.change('oel', { heatingPart: 'fuel', fuelDeliveryId: 'd1' })
    const linked = await h.settle()
    assert.deepEqual(heat(linked), [165000, 110000])
    assert.ok(!codes(linked).includes('fuel.stock-unlinked'))
    // Neben der verknüpften Rechnung ist eine Wartung ohne Angabe der gewöhnliche Fall: keine Warnung.
    await h.item({ id: 'wartung', description: 'Wartung Brenner', amountCents: 20000 })
    assert.ok(!codes(await h.settle()).includes('fuel.stock-unlinked'))
  })
})

test('#1557: Ohne Vorrat am Anfang und am Ende stimmt der Betrag: kein Fehler, nur eine Warnung zur fehlenden Angabe', async () => {
  for (const stock of [{ openingQuantity: 0, openingCostCents: 0, closingQuantity: 0 }, { ...OPENING, openingAlreadySettled: true, closingQuantity: 0 }]) {
    await withHouse(async (h) => {
      await h.stock(stock)
      await h.item(OIL)
      const s = await h.settle()
      assert.deepEqual(heat(s), [144000, 96000])
      assert.ok(!codes(s).includes('fuel.stock-unmarked') && !codes(s).includes('fuel.manual-by-delivery'), codes(s).join(', '))
      assert.equal(noticeOf(s, 'fuel.stock-unlinked').level, 'warning')
    })
  }
})

test('#1557: Ohne Zukauf nennt der Hinweis die Rechnung der vorigen Heizperiode; damit rechnet der Vorrat', async () => {
  await withHouse(async (h) => {
    await h.stock(OPENING)
    await h.item({ id: 'wartung', description: 'Wartung Brenner', amountCents: 20000, heatingPart: 'operating' })
    assert.match(noticeOf(await h.settle(), 'fuel.manual-by-delivery').text, /Gab es keinen Zukauf, kennzeichnen Sie die Brennstoffrechnung der vorigen Heizperiode\.$/)
    await h.item({ id: 'vorjahr', description: 'Heizöl 2024', amountCents: 95000, heatingPart: 'fuel', period: '2024-01' })
    const s = await h.settle()
    // 200 € Wartung und 500 l zu 0,95 €.
    assert.equal(heat(s).reduce((a, c) => a + c, 0), 20000 + 47500)
    assert.ok(!codes(s).some((c) => c === 'fuel.manual-by-delivery' || c === 'fuel.stock-unlinked'), codes(s).join(', '))
  })
})

test('#1557: Tausch Öl zu Öl: Ist die Rechnung an der alten Anlage gekennzeichnet, warnt eine Wartung ohne Angabe an der neuen nicht', async () => {
  await withHouse(async (h) => {
    await h.stock({ ...OPENING, closingQuantity: null })
    await h.delivery('d1', {})
    await h.item({ ...OIL, heatingPart: 'fuel', fuelDeliveryId: 'd1' })
    await h.swap('2025-07-01')
    await h.stock({ ...OPENING, closingQuantity: 1200 })
    await h.stockOf('neu', { closingQuantity: 500 })
    await h.item({ id: 'wartung', description: 'Wartung neu', amountCents: 20000, heatingPlantId: 'neu' })
    const s = await h.settle()
    assert.ok(!codes(s).includes('fuel.stock-unlinked') && !codes(s).includes('fuel.stock-unmarked'), codes(s).join(', '))
    assert.equal(heat(s).reduce((a, c) => a + c, 0), 275000 + 20000)
  })
})

// Fester Startwert: jeder Lauf prüft dieselben Bestände.
test('Invariante #1557: Der Fehler steht genau dort, wo ein Kennzeichen fehlt, nennt genau diese Positionen und ändert keinen Betrag', async () => {
  let seed = 1557
  const next = (n: number): number => { seed = (seed * 48271) % 2147483647; return seed % n }
  const seen = { unmarked: 0, warning: 0, keyed: 0 }
  for (let i = 0; i < 30; i++) {
    await withHouse(async (h) => {
      // Ein Bestand, der immer aufgeht: kein Zukauf, der Rest ist kleiner als der Anfang.
      await h.stock({ openingQuantity: 1000 + next(2000), openingCostCents: 50000 + next(200000), openingAlreadySettled: false, closingQuantity: next(1000) })
      const items: Item[] = Array.from({ length: 1 + next(4) }, (_, k) => {
        const key = (['area', 'units', 'amounts'] as const)[next(3)] ?? 'area'
        // Einzelbeträge nennen keine Gutschrift (die Datenbank lehnt negative ab).
        const amountCents = key !== 'amounts' && next(5) === 0 ? -1000 - next(5000) : 10000 + next(200000)
        const heatingPart = ([null, null, 'fuel', 'operating', 'metering'] as const)[next(5)] ?? null
        return { id: `p${k}`, description: `Position ${k}`, amountCents, key, heatingPart, ...(key === 'amounts' ? { tenancyAmounts: { ta: amountCents - Math.trunc(amountCents / 3), tb: Math.trunc(amountCents / 3) } } : {}) }
      })
      for (const c of items) await h.item(c)
      const s = await h.settle()
      const usable = (c: Item): boolean => c.key !== 'amounts'
      const hasKey = items.some((c) => c.heatingPart === 'fuel' && usable(c))
      const open = items.filter((c) => c.heatingPart === null && c.amountCents > 0 && usable(c))
      const expected = hasKey ? [] : open.length > 0 ? ['fuel.stock-unmarked'] : ['fuel.manual-by-delivery']
      const text = `${i}: ${JSON.stringify(items)} → ${codes(s).join(', ')}`
      assert.deepEqual(codes(s).filter((c) => c === 'fuel.stock-unmarked' || c === 'fuel.manual-by-delivery'), expected, text)
      if (hasKey) { seen.keyed++; return }
      // Ohne Schlüssel bewegt der Vorrat nichts: Die Mieter tragen zusammen genau die Positionen, wie sie erfasst sind.
      assert.equal(heat(s).reduce((a, c) => a + c, 0), items.reduce((a, c) => a + c.amountCents, 0), text)
      if (open.length === 0) { seen.warning++; return }
      seen.unmarked++
      const named = [...noticeOf(s, 'fuel.stock-unmarked').text.matchAll(/„(Position \d)“/g)].map((m) => m[1])
      assert.deepEqual(named, open.map((c) => c.description), text)
    })
  }
  assert.ok(seen.unmarked >= 5 && seen.warning >= 3 && seen.keyed >= 5, JSON.stringify(seen))
})
