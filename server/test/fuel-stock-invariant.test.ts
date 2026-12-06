// Jede Lieferung genau einmal verbraucht, auch mit Vorrat (Heizung PR 8, Entwurf 8.2, 12.3 Nr. 1 und 5;
// Erweiterung der Invariante aus fuel-invariant.test.ts um Anfangs- und Endbestand, mit den Generatoren
// der Durchsicht von #237 und ihrer Nachprüfung).
//
// Der Generator geht über die **echten Schreibwege** (db/fuel.ts, db/fuelStock.ts, repository.ts,
// Abschluss wie in index.ts) und bildet keine Sperre nach: Was die Anwendung mit 400 oder 409 ablehnt,
// wird übersprungen. Vorgänge: Lieferung samt Rechnung, Lieferung mit Position „laut
// Gemeinschaftsabrechnung“ (ohne Schlüssel), Betrag ändern, Verknüpfung lösen, Menge ändern, Endbestand
// und Peildatum eintragen, die Kette unterbrechen und neu eintragen („schon umgelegt“ zufällig),
// abschließen, wieder öffnen. Vor einem Abschluss und am Ende werden gelöste Positionen meist wieder
// verknüpft und fehlende Bestände nachgetragen, damit die Mehrzahl der Heizperioden gültig ist.
// INV_WAY=b rechnet mit eigener Heizperiode Mai–April (Weg b).
//
// Geprüft wird über alle Heizperioden, abgeschlossene mit ihrem eingefrorenen Stand:
//   (i)   je Abrechnung Σ Mieterzeilen + Σ Vermieterzeilen = Σ Positionen (durch den Aufbau);
//   (ii)  je Abrechnung mit Bestandsrechnung und Übertrag: Heizkosten = Positionen + Anfangs- − Endbestand;
//   (iii) je Paar, dessen zweite Heizperiode den Anfangsbestand übernommen hat: er ist, was die erste
//         weitergibt (`handover`), in Menge, Betrag, kg und CO₂-Kosten;
//   (iv′) Abweichung = Ausgang „im Vorrat“ der ersten − Eingang „aus dem Vorrat“ der zweiten (bei einem
//         eigenen Anfangsbestand der zweiten zählt ihr Eingang nicht, die Kette beginnt dort neu). Sie ist
//         0, oder sie ist positiv und genau dieser Betrag steht im passenden Hinweis
//         `fuel.stock-not-taken-over`: in der zweiten mit Bezug auf die erste, oder in der ersten mit
//         „Folgeperiode ist ohne Vorrat“.
// Heizung PR 9: Mit INV_PLANTS=2 (und in einem festen Teil der Startwerte, `TWO_SEEDS`) stehen zwei
// Anlagen im Objekt, Haus A (Wohnungen A, B) und Haus B (Wohnung C), je mit eigenem Vorrat; der Generator
// wählt je Vorgang eine Anlage. Geprüft wird alles je Anlage, dazu: Jede Lieferung steht in der
// Bestandsrechnung genau einer Anlage, nämlich ihrer eigenen (je Anlage und Lieferung genau einmal).
// Kesseltausch (Durchsicht von #238, I3): In den Startwerten 1–8 (mit INV_TAUSCH=alle in allen) ersetzt der
// Vorgang „replace“ die Anlage an einem Zufallstag durch eine neue mit Heizöl (derselbe Brennstoff, der
// Restbestand geht über) oder Flüssiggas (er bleibt beim Vermieter); Lieferungen danach gehen an die neue.
// Geprüft wird je Anlage nur in ihrer Betriebszeit und am Tausch: Was die alte als Restbestand hinausbucht,
// bucht die neue herein, steht als Restbestand beim Vermieter oder ist als nicht übernommen gemeldet.
// Nachprüfung von #238: Mit eigener Zufallsfolge versucht der Generator, die Rechnung einer Lieferung erst im
// Folgejahr zu buchen; (v) verlangt, dass jede Position einer Lieferung in der Heizperiode ihres Lieferdatums
// steht, denn nur dort verteilt die Bestandskette den Betrag im Jahr des Verbrauchs.
// Heizung PR 10: In den Startwerten 1–8 (mit INV_SELF=alle in allen) rechnet die Anlage selbst nach der
// Heizkostenverordnung ab (Wärmezähler je Wohnung, an jeder Grenze abgelesen, Positionen nach
// Heizkostenverordnung); die Überträge des Vorrats gehen dann mit den Gewichten durch die Verordnung. Es
// gelten dieselben Prüfungen; die Abdeckung verlangt dort zusätzlich Heizperioden, die nach der Verordnung
// verteilt sind.
// Heizung PR 11: In den Startwerten 1–8 (mit INV_SELF=alle in allen) rechnet ein weiterer Lauf die eigene
// Abrechnung mit verbundenem Warmwasser: Wärmezähler am Speicher, Heizöl mit dem Heizwert laut Rechnung oder
// (ohne ihn) der Zeile „Leichtes Heizöl extra leichtflüssig“ der Tabelle, Positionen „Heizung und
// Warmwasser“. Dazu (w) je Heizperiode, die nach der Verordnung verteilt ist: Der Topf Warmwasser trägt α
// der Kosten, und α mal verbrauchter Menge mal Heizwert ergibt die gemessene Wärme am Speicher (B = Q / Hᵢ,
// § 9 Abs. 3 HeizkostenV); der Heizwert ist der mengengewichtete der Lieferungen der Heizperiode, ohne sie
// der der jüngsten früheren. Das Vorratsgeld geht dabei durch dieselben Prüfungen (i) bis (v).
// Umsatzsteuer (#316, Umbau nach S1-6e): Jede Position außer „laut Gemeinschaftsabrechnung“ und jeder eingetragene
// Anfangsbestand tragen 19 % Steuer im Betrag, aus dem Betrag abgeleitet und ohne weiteren Zufallszug, damit die Vorgänge
// jedes Startwerts dieselben bleiben. Wo alle Steuer bekannt ist, gilt zusätzlich:
//   (vi)  je Paar wie in (iii): Steuer des Endbestands (`stockVatOf`, den übergebenen Bestand) = Steuer des Anfangsbestands
//         der Folgeperiode, lebend und eingefroren (eine Schicht ohne Steuer bekommt sie über `withLayerVat`);
//   (vii) je Lieferung in ihrer Heizperiode: Ihre Schicht trägt die Steuer ihrer Positionen, und Steuer des Teils im
//         Endbestand (`layerVat`) + Steuer des verbrauchten Teils = Steuer der Lieferung, mit demselben Vorzeichen;
//   (viii) wie (ii) mit Steuer: Steuer der Heizzeilen = Steuer der Positionen + Steuer Anfangs- − Endbestand.
// Ein letzter Test sichert die Abdeckung: gültige Heizperioden und geprüfte Paare nicht unter einer
// Untergrenze. Auf dem Stand vor der Durchsicht war die Invariante bei 1, 15, 19, 21, 28, 30, 31, 33
// rot; die Mutationsproben stehen im PR #237. Bereich mit INV_FROM/INV_TO.
import { test } from 'node:test'
import { assertControlSums } from '../testing/landlordParts.ts'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { eq } from 'drizzle-orm'
import { computeSettlement } from '../src/calc.ts'
import { settlementTotals } from '../../shared/settlementTotals.ts'
import { heatingPeriodViews } from '../src/db/co2.ts'
import { createDelivery, unfreezeFuelCarries, updateDelivery } from '../src/db/fuel.ts'
import { saveHeatingRules } from '../src/db/heatingInfo.ts'
import { saveStock } from '../src/db/fuelStock.ts'
import { createHeatingPlant, replaceHeatingPlant } from '../src/db/heating.ts'
import { setUpSelf } from '../src/db/heatingSelf.ts'
import { openFreshDatabase } from '../testing/freshDatabase.ts'
import { readClosedSettlements, readCostItems, readFuelDeliveries, readHeatingPlants, readStock } from '../src/db/read.ts'
import { closeSettlement, createEntity, findClosedSettlement, reopenSettlement, updateEntity } from '../src/db/repository.ts'
import { heatingPlants } from '../src/db/schema.ts'
import { snapshotFor } from '../src/snapshot.ts'
import { HEATING_CATEGORY } from '../../shared/heating.ts'
import { CALENDAR_RULES, periodKey, periodLabel, periodOfKey } from '../../shared/period.ts'
import type { HeatingStockStatement } from '../../shared/types.ts'
import { formatZeroStand } from '../testing/frozenStands.ts'
import { layerVat, stockVatOf, valueOf, withLayerVat, type LayerVatSource } from '../src/fuelStock.ts'
import type { StockLayer } from '../../shared/types.ts'

function zufall(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 2 ** 32
  }
}
const rejected = (err: unknown): boolean => {
  const status: unknown = err !== null && typeof err === 'object' ? Reflect.get(err, 'status') : undefined
  return status === 400 || status === 409
}
const g = (o: unknown, k: string): unknown => (o !== null && typeof o === 'object' ? Reflect.get(o, k) : undefined)
const list = (o: unknown, k: string): unknown[] => { const v = g(o, k); return Array.isArray(v) ? v : [] }
const num = (o: unknown, k: string): number => { const v = g(o, k); return typeof v === 'number' ? v : 0 }
const str = (o: unknown, k: string): string => { const v = g(o, k); return typeof v === 'string' ? v : '' }
const germanDay = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`
const euro = (c: number) => `${(c / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`

// Die Zeilen einer Anlage (Heizung PR 9): Überträge und CO₂-Zeilen tragen ihre Kennung, die übrigen gehören
// der Position. Mit einer Anlage sind es alle Zeilen.
function readSettlement(s: unknown, hkey: string, plantId = 'hp', itemPlant: ReadonlyMap<string, string> = new Map()) {
  const mine = (r: unknown): boolean => {
    const id = str(r, 'costItemId')
    const [kind, ref] = id.split(':')
    if (kind === 'stock' || kind === 'co2') return ref === plantId
    return (itemPlant.get(id) ?? 'hp') === plantId
  }
  const tenantRows = list(s, 'statements').flatMap((st) => list(st, 'rows')).filter(mine)
  const landlordRows = list(g(s, 'landlord'), 'rows').filter(mine)
  const rows = [...tenantRows, ...landlordRows]
  // Gegenbuchung und Restbestand beim Kesseltausch stehen beim Vermieter neben den Heizkosten.
  const counter = (r: unknown) => /^stock:[^:]+:[^:]+(:remaining)?$/.test(str(r, 'costItemId'))
  const heating = rows.filter((r) => str(r, 'category') === HEATING_CATEGORY && !counter(r)).reduce<number>((a, r) => a + num(r, 'shareCents'), 0)
  const heatingVat = rows.filter((r) => str(r, 'category') === HEATING_CATEGORY && !counter(r)).reduce<number>((a, r) => a + num(r, 'inputVatCents'), 0)
  const all = rows.reduce<number>((a, r) => a + num(r, 'shareCents'), 0)
  const h = list(s, 'heating').find((x) => str(x, 'period') === hkey && str(x, 'plantId') === plantId)
  const stock = g(h, 'stock')
  const notices = list(s, 'notices').filter((x) => { const subject = g(x, 'subject'); return subject === undefined || subject === null || str(subject, 'id') === plantId || str(subject, 'kind') !== 'heatingCosts' }).map((x) => ({ code: str(x, 'code'), text: str(x, 'text') }))
  const carry = (suffix: string) => rows.filter((r) => new RegExp(`^stock:${plantId}:${hkey}:${suffix}$`).test(str(r, 'costItemId'))).reduce<number>((a, r) => a + num(r, 'shareCents'), 0)
  const remaining = landlordRows.filter((r) => str(r, 'costItemId') === `stock:${plantId}:${hkey}:remaining`).reduce<number>((a, r) => a + num(r, 'shareCents'), 0)
  return { all, heating, heatingVat, remaining, carryIn: carry('in'), carryOut: carry('out'), stock: stock !== null && typeof stock === 'object' ? (stock as HeatingStockStatement) : null, notices, codes: notices.map((n) => n.code) }
}

const SEEDS = Array.from({ length: Number(process.env.INV_TO ?? 40) - Number(process.env.INV_FROM ?? 1) + 1 }, (_, k) => Number(process.env.INV_FROM ?? 1) + k)
const STEPS = Number(process.env.INV_STEPS ?? 40)
const WAY = process.env.INV_WAY ?? 'a'
const YEARS = [2023, 2024, 2025, 2026]
// Zwei Anlagen (Heizung PR 9): mit INV_PLANTS=2 alle Startwerte, sonst die ersten acht zusätzlich.
const TWO_SEEDS = process.env.INV_PLANTS === '2' ? SEEDS : SEEDS.filter((s) => s <= 8)
const STATS = { vatChain: 0, vatLayers: 0, vatPeriods: 0, late: 0, periods: 0, validStock: 0, iiChecked: 0, iiDerivedValue: 0, iiiChecked: 0, mbd: 0, pairs: 0, nonzero: 0, flagged: 0, settledOpenings: 0, reown: 0, external: 0, swaps: 0, carried: 0, remaining: 0, boundary: 0 }

const TWO_STATS = { ...STATS }
const TAUSCH_STATS = { ...STATS }
const TAUSCH_SEEDS = process.env.INV_TAUSCH === 'alle' ? SEEDS : SEEDS.filter((s) => s <= 8)
// Heizung PR 10: eigene Heizkostenabrechnung.
const SELF_SEEDS = process.env.INV_SELF === 'alle' ? SEEDS : SEEDS.filter((s) => s <= 8)
const SELF_STATS = { ...STATS, distributed: 0 }
// Heizung PR 11: eigene Abrechnung mit verbundenem Warmwasser.
const DHW_SEEDS = SELF_SEEDS
const DHW_STATS = { ...STATS, distributed: 0, alpha: 0, table: 0 }
// Heizung PR 14: eigene Abrechnung, dazu Antworten zu § 11 und zur monatlichen Information je Heizperiode, auch in
// abgeschlossenen (dort 409). Die Ausnahme ändert nur Hinweise und die CO₂-Aufteilung; (i) und (ii) gelten weiter.
const RULE_SEEDS = SELF_SEEDS
const RULE_STATS = { ...STATS, distributed: 0, rules: 0 }
const RUNS = [
  ...(process.env.INV_PLANTS === '2' ? [] : SEEDS.map((seed) => ({ seed, two: false, tausch: false, self: false, dhw: false }))),
  ...TWO_SEEDS.map((seed) => ({ seed, two: true, tausch: false, self: false, dhw: false })),
  ...TAUSCH_SEEDS.map((seed) => ({ seed, two: false, tausch: true, self: false, dhw: false })),
  ...SELF_SEEDS.map((seed) => ({ seed, two: false, tausch: false, self: true, dhw: false })),
  ...DHW_SEEDS.map((seed) => ({ seed, two: false, tausch: false, self: true, dhw: true })),
  ...RULE_SEEDS.map((seed) => ({ seed, two: false, tausch: false, self: true, dhw: false, rules: true })),
]
for (const { seed, two, tausch, self, dhw, ...rest } of RUNS) {
  const rules = 'rules' in rest && rest.rules === true
  test(`Invariante Vorrat (Weg ${WAY}, Startwert ${seed}${two ? ', zwei Anlagen' : ''}${tausch ? ', Kesseltausch' : ''}${self ? ', eigene Heizkostenabrechnung' : ''}${dhw ? ' mit Warmwasser' : ''}${rules ? ', Ausnahme je Heizperiode' : ''}): jede Lieferung über alle Heizperioden genau einmal verbraucht`, async () => {
    const PLANTS = two || tausch ? ['hp', 'hp2'] : ['hp']
    // Kesseltausch: Tag und Brennstoff der neuen Anlage, sobald getauscht ist.
    let swap = null as { date: string; energy: 'oil' | 'lpg' } | null
    const itemPlant = new Map<string, string>()
    const deliveryPlant = new Map<string, string>()
    // Die Läufe mit zwei Anlagen zählen getrennt, damit die Grenzen der Abdeckung bleiben.
    const stats = rules ? RULE_STATS : dhw ? DHW_STATS : self ? SELF_STATS : tausch ? TAUSCH_STATS : two ? TWO_STATS : STATS
    // Heizung PR 11: die Stände des Wärmezählers am Speicher je Ende einer Heizperiode.
    const dhwAt = new Map<string, number>()
    const rnd = zufall(seed * 31 + 5 + (tausch ? 1000 : 0))
    // „Rechnung erst im Folgejahr buchen“ (Nachprüfung von #238) mit eigener Zufallsfolge, damit die übrigen
    // Vorgänge jedes Startwerts dieselben bleiben.
    const lateRnd = zufall(seed * 97 + 11 + (tausch ? 1000 : 0))
    const int = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1))
    const pick = <T,>(xs: readonly T[]): T | undefined => xs[Math.floor(rnd() * xs.length)]
    const hkeyOf = (y: number) => (WAY === 'b' ? `${y}-05` : `${y}-01`)
    // Weg b: H y-05..(y+1)-04 gehört in P y+1
    const pkeyOf = (y: number) => (WAY === 'b' ? `${y + 1}-01` : `${y}-01`)
    const dateIn = (y: number) => {
      if (WAY !== 'b') return `${y}-${String(int(1, 12)).padStart(2, '0')}-15`
      const m = int(5, 16)
      return m <= 12 ? `${y}-${String(m).padStart(2, '0')}-15` : `${y + 1}-${String(m - 12).padStart(2, '0')}-15`
    }
    // #316: 19 % Steuer im Betrag, ohne Zufallszug.
    const vatIn = (cents: number): number => Math.round((cents * 19) / 119)
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-stock-inv-'))
    const opened = await openFreshDatabase(dataDir)
    try {
      await opened.write(async (db) => {
        await createEntity(db, 'units', 'a', { propertyId: 'objekt-1', name: 'A', areaM2: 60, participates: true })
        await createEntity(db, 'units', 'b', { propertyId: 'objekt-1', name: 'B', areaM2: 40, participates: true })
        await createEntity(db, 'tenancies', 'ta', { unitId: 'a', tenantName: 'Mieter A', persons: 1, start: '2020-01-01' })
        await createEntity(db, 'tenancies', 'tb', { unitId: 'b', tenantName: 'Mieter B', persons: 1, start: '2020-01-01' })
        if (two) {
          await createEntity(db, 'units', 'c', { propertyId: 'objekt-1', name: 'C', areaM2: 50, participates: true })
          await createEntity(db, 'tenancies', 'tc', { unitId: 'c', tenantName: 'Mieter C', persons: 1, start: '2020-01-01' })
          await createHeatingPlant(db, 'hp', 'objekt-1', { name: 'Haus A', energy: 'oil', method: 'manual', units: [{ unitId: 'a', heatedAreaM2: null }, { unitId: 'b', heatedAreaM2: null }] })
          await createHeatingPlant(db, 'hp2', 'objekt-1', { buildingWith: 'own', name: 'Haus B', energy: 'oil', method: 'manual', units: [{ unitId: 'c', heatedAreaM2: null }] })
        } else {
          await createHeatingPlant(db, 'hp', 'objekt-1', { energy: 'oil', method: 'manual' })
        }
        for (const p of PLANTS) if (WAY === 'b') await db.update(heatingPlants).set({ periodStartMonth: 5 }).where(eq(heatingPlants.id, p))
        // Heizung PR 10: Die Anlage rechnet selbst ab, Wärmezähler je Wohnung, an jeder Grenze abgelesen.
        if (self) {
          let m = 0
          await setUpSelf(db, 'hp', {
            period: hkeyOf(2023), heatConsumptionPct: 70, insulationRule: 'notApplies', capture: 'heatMeter',
            ...(dhw ? { hotWater: 'combined', waterConsumptionPct: 70, dhwHeatMeter: true } : { hotWater: 'none' }),
          }, '2022-01-01', () => `wz${m++}`)
          const meters = (await readStock(db)).meters.filter((x) => (x.type === 'waerme' && x.unitId !== null) || (dhw && (x.type === 'warmwasser' || x.heatingRole === 'dhwHeat')))
          const ends = [WAY === 'b' ? '2023-04-30' : '2022-12-31', ...YEARS.map((y) => (WAY === 'b' ? `${y + 1}-04-30` : `${y}-12-31`))]
          for (const meter of meters) {
            let value = 0
            for (const date of ends) {
              await createEntity(db, 'readings', `${meter.id}@${date}`, { meterId: meter.id, date, value })
              if (meter.heatingRole === 'dhwHeat') dhwAt.set(date, value)
              value += meter.type === 'warmwasser' ? int(5, 50) : meter.heatingRole === 'dhwHeat' ? int(500, 3000) : int(1000, 9000)
            }
          }
        }
      })
      const openingBody = () => {
        const q = int(0, 3000)
        const r0 = rnd()
        const settled = r0 < 0.25 ? true : null
        if (settled) stats.settledOpenings++
        const openingCostCents = int(0, 300000)
        return { stockUnit: 'l', openingQuantity: q, openingCostCents, openingEmissionsKg: Math.round(q * 267.6) / 100, openingCo2Cents: int(0, 20000), openingInvoicedBefore2023: rnd() < 0.3, openingAlreadySettled: settled, openingVatCents: vatIn(openingCostCents) }
      }
      const opening = openingBody()
      for (const p of tausch ? ['hp'] : PLANTS) await opened.write((db) => saveStock(db, p, hkeyOf(2023), p === 'hp' ? opening : openingBody()))
      const log: string[] = []
      const attempt = async (what: string, run: () => Promise<unknown>) => {
        try { await run(); log.push(what); return true } catch (err) { if (!rejected(err)) throw err; return false }
      }
      const atClose = new Map<string, number>()
      const positionsIn = async (key: string, plantId: string) => (await opened.read((db) => readCostItems(db))).filter((c) => c.category === HEATING_CATEGORY && c.period === key && (c.heatingPlantId ?? 'hp') === plantId).reduce((a, c) => a + c.amountCents, 0)
      const periodOf = (key: string) => periodOfKey(CALENDAR_RULES, periodKey(key)) ?? assert.fail(`kein Zeitraum ${key}`)
      const rulesOfWay = WAY === 'b' ? { startMonth: 5, changes: [] } : CALENDAR_RULES
      const complete = async (y: number, plant: string) => {
        const hkey = hkeyOf(y)
        for (const c of (await opened.read((db) => readCostItems(db))).filter((x) => x.period === hkey && x.heatingPart === 'fuel' && !x.fuelDeliveryId && /^d[0-9]+$/.test(x.description) && (x.heatingPlantId ?? 'hp') === plant)) {
          await attempt(`relink ${c.id}`, () => opened.write((db) => updateEntity(db, 'costItems', c.id, { fuelDeliveryId: c.description })))
        }
        const views = await opened.read((db) => heatingPeriodViews(db, plant, pkeyOf(y).slice(0, 4))) ?? []
        const view = views.find((v) => v.period === hkey)
        if (!view?.stock || view.closed) return
        if (!view.stock.derived && view.stock.row.openingQuantity === null) {
          const body = openingBody()
          await attempt(`fillopen ${plant} ${hkey} ${JSON.stringify(body)}`, () => opened.write((db) => saveStock(db, plant, hkey, body)))
        }
        const v2 = (await opened.read((db) => heatingPeriodViews(db, plant, pkeyOf(y).slice(0, 4))) ?? []).find((v) => v.period === hkey)
        if (!v2?.stock || v2.stock.row.closingQuantity !== null) return
        const before = v2.stock.derived?.value.quantity ?? v2.stock.row.openingQuantity ?? 0
        const delivered = (await opened.read((db) => readFuelDeliveries(db))).filter((d) => d.plantId === plant && d.deliveredAt !== null && periodOfDate(d.deliveredAt) === y).reduce((a, d) => a + (d.quantity ?? 0), 0)
        const body = { stockUnit: 'l', closingQuantity: int(0, Math.floor(before + delivered)) }
        await attempt(`fill ${plant} ${hkey} ${JSON.stringify(body)}`, () => opened.write((db) => saveStock(db, plant, hkey, body)))
      }
      let n = 0
      // Der Tausch an einem Zufallstag (mitten in einem Jahr der Prüfung); er kann abgelehnt werden.
      const replace = async (year: number) => {
        if (swap) return
        const month = WAY === 'b' ? int(5, 16) : int(2, 12)
        const date = month <= 12 ? `${year}-${String(month).padStart(2, '0')}-01` : `${year + 1}-${String(month - 12).padStart(2, '0')}-01`
        const energy = rnd() < 0.6 ? 'oil' as const : 'lpg' as const
        if (await attempt(`replace ${date} ${energy}`, () => opened.write((db) => replaceHeatingPlant(db, 'hp', 'hp2', { date, energy, name: 'Neu', previousName: 'Alt' })))) {
          swap = { date, energy }
          stats.swaps++
        }
      }
      // Getauscht wird gleich zu Beginn, an einem Zufallstag 2024 bis 2026: Danach laufen alle Vorgänge über
      // beide Anlagen, und Lieferungen nach dem Tag gehören der neuen.
      if (tausch) await replace(pick([2024, 2025, 2026]) ?? 2025)
      for (let step = 0; step < STEPS; step++) {
        const op = pick(['deliver', 'deliver', 'amount', 'amount', 'closing', 'closing', 'measured', 'close', 'close', 'reopen', 'unlink', 'quantity', 'reown', 'external', ...(tausch ? ['replace' as const] : []), ...(rules ? ['rules' as const, 'rules' as const] : [])] as const)
        const year = pick(YEARS) ?? 2023
        if (op === 'rules') {
          const body = { exemption: pick(['none', 'lowDemand', 'chp', 'authority', null] as const) ?? null, exemptionScope: pick(['heat', 'both', null] as const) ?? null, exemptionBillingAgreed: rnd() < 0.3 ? true : null, monthlyInfoElsewhere: rnd() < 0.5 }
          if (await attempt(`regeln ${hkeyOf(year)} ${JSON.stringify(body)}`, () => opened.write((db) => saveHeatingRules(db, 'hp', hkeyOf(year), body)))) RULE_STATS.rules++
          continue
        }
        if (op === 'replace') {
          await replace(year)
          continue
        }
        // Nur beim Tausch vorab gezogen; sonst bliebe die Zufallsfolge der übrigen Läufe nicht dieselbe.
        const swapDay = tausch ? dateIn(year) : ''
        // Beim Tausch gehört eine Lieferung nach dem Tag an die neue Anlage; die übrigen Vorgänge wählen eine.
        const plant = tausch
          ? (swap && (op === 'deliver' || op === 'external') ? (swapDay >= swap.date ? 'hp2' : 'hp') : swap ? (pick(PLANTS) ?? 'hp') : 'hp')
          : two ? (pick(PLANTS) ?? 'hp') : 'hp'
        const hkey = hkeyOf(year)
        const pkey = pkeyOf(year)
        if (op === 'deliver' || op === 'external') {
          const id = `d${n++}`
          const q = int(500, 3000)
          const date = tausch ? swapDay : dateIn(year)
          const amountCents = q * int(80, 130)
          const ok = await attempt(`${op} ${plant} ${id} ${date} ${q}`, async () => {
            // Heizung PR 11: Heizwert laut Rechnung oder, ohne ihn, die Zeile der Tabelle; mit eigener Zufallsfolge.
            const hi = dhw ? (lateRnd() < 0.3 ? { heatingValue: null, fuelGrade: 'heatingOilEL' } : { heatingValue: 9.6 + Math.round(lateRnd() * 10) / 10 }) : {}
            await opened.write((db) => createDelivery(db, id, plant, { label: id, deliveredAt: date, invoiceDate: date, quantity: q, quantityUnit: 'l', emissionsKg: Math.round(q * 267.6) / 100, co2CostCents: int(1000, 60000), ...hi }))
            deliveryPlant.set(id, plant)
            const fields = {
              category: HEATING_CATEGORY, description: id, amountCents,
              ...(op === 'external' ? { key: 'external', externalBasis: { measure: 'area', total: 100, totalCents: amountCents } } : { key: rnd() < 0.5 ? 'area' : 'units' }),
              // Heizung PR 10: nach Heizkostenverordnung; „laut Gemeinschaftsabrechnung“ lehnt der Schreibweg dort ab.
              ...(self && op !== 'external' ? { key: 'heatingSystem', heatingTarget: dhw ? 'both' : 'heating' } : {}),
              heatingPlantId: plant, heatingPart: 'fuel', fuelDeliveryId: id, taxYear: year,
              ...(two ? { participantUnitIds: plant === 'hp' ? ['a', 'b'] : ['c'] } : {}),
              ...(op === 'external' ? {} : { inputVatCents: vatIn(amountCents) }),
            }
            // Die Rechnung erst im Folgejahr buchen: Die Lieferung gehört in die Heizperiode ihres Lieferdatums,
            // nur dort verteilt die Bestandskette sie genau einmal; der Schreibweg lehnt das ab.
            if (YEARS.includes(year + 1) && lateRnd() < 0.3) {
              try {
                await opened.write((db) => createEntity(db, 'costItems', `c${id}`, { propertyId: 'objekt-1', period: hkeyOf(year + 1), ...fields, taxYear: year + 1 }))
                itemPlant.set(`c${id}`, plant)
                return
              } catch (err) {
                if (!rejected(err)) throw err
                stats.late++
              }
            }
            await opened.write((db) => createEntity(db, 'costItems', `c${id}`, { propertyId: 'objekt-1', period: hkey, ...fields }))
            itemPlant.set(`c${id}`, plant)
          })
          if (ok && op === 'external') stats.external++
        } else if (op === 'amount') {
          const c = pick((await opened.read((db) => readCostItems(db))).filter((x) => x.fuelDeliveryId))
          if (!c) continue
          const amountCents = int(50000, 400000)
          await attempt(`amount ${c.id}=${amountCents}`, () => opened.write((db) => updateEntity(db, 'costItems', c.id, { amountCents, ...(c.inputVatCents != null ? { inputVatCents: vatIn(amountCents) } : {}) })))
        } else if (op === 'unlink') {
          const c = pick((await opened.read((db) => readCostItems(db))).filter((x) => x.fuelDeliveryId))
          if (!c) continue
          await attempt(`unlink ${c.id}`, () => opened.write((db) => updateEntity(db, 'costItems', c.id, { fuelDeliveryId: null })))
        } else if (op === 'quantity') {
          const d = pick(await opened.read((db) => readFuelDeliveries(db)))
          if (!d) continue
          const quantity = int(100, 3000)
          await attempt(`quantity ${d.id}=${quantity}`, () => opened.write((db) => updateDelivery(db, d.id, { quantity })))
        } else if (op === 'reown') {
          // Kette vor `year` unterbrechen und neu eintragen
          if (year === 2023) continue
          const prevKey = hkeyOf(year - 1)
          const body = openingBody()
          const ok = await attempt(`reown ${plant} ${hkey} ${JSON.stringify(body)}`, async () => {
            await opened.write((db) => saveStock(db, plant, prevKey, { closingQuantity: null }))
            await opened.write((db) => saveStock(db, plant, hkey, body))
          })
          if (ok) stats.reown++
        } else if (op === 'closing' || op === 'measured') {
          const views = await opened.read((db) => heatingPeriodViews(db, plant, pkey.slice(0, 4))) ?? []
          const view = views.find((v) => v.period === hkey)
          const before = view?.stock?.derived?.value.quantity ?? view?.stock?.row.openingQuantity ?? 0
          const delivered = (await opened.read((db) => readFuelDeliveries(db))).filter((d) => d.plantId === plant && d.deliveredAt !== null && periodOfDate(d.deliveredAt) === year).reduce((a, d) => a + (d.quantity ?? 0), 0)
          const end = WAY === 'b' ? `${year + 1}-04` : `${year}-12`
          const body = op === 'closing'
            ? { stockUnit: 'l', closingQuantity: int(0, Math.floor(before + delivered)) }
            : { closingMeasuredOn: `${end}-${String(int(20, 30)).padStart(2, '0')}` }
          await attempt(`${op} ${plant} ${hkey} ${JSON.stringify(body)}`, () => opened.write((db) => saveStock(db, plant, hkey, body)))
        } else if (op === 'close') {
          if (process.env.INV_FILL !== '0' && rnd() < 0.8) for (const p of PLANTS) await complete(year, p)
          const here = new Map<string, number>()
          for (const p of PLANTS) here.set(p, await positionsIn(hkey, p))
          await attempt(`close ${pkey}`, () => opened.write(async (db) => {
            if (await findClosedSettlement(db, 'objekt-1', periodKey(pkey))) return
            await db.transaction(async (tx) => {
              const settlement = computeSettlement(snapshotFor(await readStock(tx), 'objekt-1', periodOf(pkey)), {})
              assertControlSums(settlement, `Kontrollansicht ${pkey}`)
              await closeSettlement(tx, { id: `s${n++}`, propertyId: 'objekt-1', period: periodKey(pkey), closedAt: '2027-01-01', sentAt: null, settlement: formatZeroStand(settlement) })
            })
            for (const [p, v] of here) atClose.set(`${p}|${hkey}`, v)
          }))
        } else {
          await attempt(`reopen ${pkey}`, async () => {
            if (await opened.write((db) => reopenSettlement(db, 'objekt-1', periodKey(pkey), `h${n++}`, unfreezeFuelCarries))) for (const p of PLANTS) atClose.delete(`${p}|${hkey}`)
          })
        }
      }
      if (tausch && !swap) await replace(2025)
      if (process.env.INV_FILL !== '0') for (const y of YEARS) for (const p of PLANTS) await complete(y, p)
      function periodOfDate(d: string): number {
        const y = Number(d.slice(0, 4))
        if (WAY !== 'b') return y
        return Number(d.slice(5, 7)) >= 5 ? y : y - 1
      }
      const fall = `${WAY} Startwert ${seed}: ${JSON.stringify(opening)} ${log.join(', ')}`
      const stock = await opened.read((db) => readStock(db))
      const closed = await opened.read((db) => readClosedSettlements(db))
      const items = (await opened.read((db) => readCostItems(db))).filter((c) => c.category === HEATING_CATEGORY)
      const span = (key: string) => periodOfKey(rulesOfWay, periodKey(key)) ?? assert.fail(`kein Zeitraum ${key}`)
      // (v) Jede Position einer Lieferung steht in der Heizperiode des Lieferdatums (Nachprüfung von #238);
      // sonst trügen die Mieter einer Heizperiode den Brennstoff, den die einer anderen verbraucht haben.
      const deliveredOn = new Map((await opened.read((db) => readFuelDeliveries(db))).map((d) => [d.id, d.deliveredAt]))
      for (const c of items.filter((x) => x.fuelDeliveryId)) {
        const date = deliveredOn.get(c.fuelDeliveryId ?? '') ?? null
        if (date !== null) assert.equal(c.period, hkeyOf(periodOfDate(date)), `${fall}; (v) Position ${c.id} der Lieferung vom ${date} steht in ${c.period}`)
      }
      const reads = new Map<string, ReturnType<typeof readSettlement> extends infer R ? (R & { key: string; positions: number })[] : never>()
      // (w) Heizung PR 11: Warmwasseranteil mit Vorrat, nur an der lebenden Rechnung (eine abgeschlossene
      // rechnete mit dem Stand beim Abschluss).
      const allDeliveries = await opened.read((db) => readFuelDeliveries(db))
      const dhwStockChecks = (s: unknown, hkey: string, y: number) => {
        const h = list(s, 'heating').find((x) => str(x, 'plantId') === 'hp' && str(x, 'period') === hkey)
        const selfSt = g(h, 'self')
        const alpha = g(selfSt, 'alpha')
        // Durchsicht von #240 (Geld-I3): „kein Heizwert bekannt“ ist nur richtig, wenn es bis zum Ende der
        // Heizperiode wirklich keine Lieferung gibt; sonst wäre der Lauf still übersprungen.
        const noValue = list(s, 'notices').some((x) => str(x, 'code') === 'heating.dhw-share-invalid' && str(x, 'text').includes('kein Heizwert bekannt'))
        if (noValue) assert.ok(!allDeliveries.some((d) => d.plantId === 'hp' && d.deliveredAt !== null && periodOfDate(d.deliveredAt) <= y), `${WAY} Startwert ${seed}; (w) ${hkey}: kein Heizwert bekannt, obwohl es Lieferungen gibt`)
        if (g(selfSt, 'ok') !== true || alpha === undefined || alpha === null) return
        DHW_STATS.alpha++
        const where = `${WAY} Startwert ${seed}; (w) ${hkey}`
        // Topf Warmwasser = α der Kosten (alle Positionen „Heizung und Warmwasser“).
        const pots = list(selfSt, 'pots')
        const cost = (pot: string) => num(pots.find((x) => str(x, 'pot') === pot), 'costCents')
        const a = num(alpha, 'percent') / 100
        assert.ok(Math.abs(cost('water') - a * (cost('water') + cost('heating'))) <= 1, `${where}: Warmwasser ${cost('water')} statt α ${a} der Kosten`)
        // α · Menge · Hᵢ = Q am Speicher.
        const end = WAY === 'b' ? `${y + 1}-04-30` : `${y}-12-31`
        const start = WAY === 'b' ? `${y}-04-30` : `${y - 1}-12-31`
        const q = (dhwAt.get(end) ?? Number.NaN) - (dhwAt.get(start) ?? Number.NaN)
        const consumed = num(g(g(h, 'stock'), 'consumed'), 'quantity')
        const hiOf = (d: { heatingValue: number | null }) => d.heatingValue ?? 10
        const own = allDeliveries.filter((d) => d.plantId === 'hp' && d.deliveredAt !== null && periodOfDate(d.deliveredAt) === y && (d.quantity ?? 0) > 0)
        const earlier = allDeliveries.filter((d) => d.plantId === 'hp' && d.deliveredAt !== null && periodOfDate(d.deliveredAt) < y).sort((x, z) => ((x.deliveredAt ?? '') < (z.deliveredAt ?? '') ? -1 : (x.deliveredAt ?? '') > (z.deliveredAt ?? '') ? 1 : 0)).at(-1)
        const hi = own.length > 0 ? own.reduce((acc, d) => acc + (d.quantity ?? 0) * hiOf(d), 0) / own.reduce((acc, d) => acc + (d.quantity ?? 0), 0) : earlier ? hiOf(earlier) : Number.NaN
        assert.ok(Math.abs(a * consumed * hi - q) <= 1e-6 * Math.max(1, q), `${where}: α ${a} · ${consumed} l · ${hi} kWh/l ≠ Q ${q} kWh`)
        const usedTable = (own.length > 0 ? own : earlier ? [earlier] : []).some((d) => d.heatingValue === null)
        const codes = list(s, 'notices').map((x) => str(x, 'code'))
        assert.equal(codes.includes('heating.heating-value-from-table'), usedTable, `${where}: Hinweis auf die Tabelle`)
        if (usedTable) DHW_STATS.table++
      }
      for (const plant of PLANTS) {
      const read = YEARS.map((y) => {
        const hkey = hkeyOf(y)
        const pkey = pkeyOf(y)
        const stored = closed.find((c) => c.period === pkey)
        const live = stored ? null : computeSettlement(snapshotFor(stock, 'objekt-1', periodOf(pkey)), {})
        const s = stored ? stored.settlement : live
        // #760 Punkt 2: Die Kacheln „Gesamtkosten“, „auf Mieter umgelegt“ und „Vermieteranteil“ gehen auf, und der
        // Vermieteranteil entsteht nie als Differenz von Rechnungen und Kosten des Zeitraums.
        if (live) {
          const kpi = settlementTotals(live)
          assert.equal(live.statements.reduce((a, st) => a + st.totalShareCents, 0) + kpi.landlordCents, kpi.totalCents, `${fall}; (#760) Kacheln ${pkey}`)
          assert.ok(kpi.landlordCents >= 0, `${fall}; (#760) Vermieteranteil ${kpi.landlordCents} in ${pkey}`)
        }
        const positions = stored ? (atClose.get(`${plant}|${hkey}`) ?? assert.fail(`${fall}; ${hkey} ohne Stand beim Abschluss`)) : items.filter((c) => c.period === hkey && (c.heatingPlantId ?? 'hp') === plant).reduce((a, c) => a + c.amountCents, 0)
        // Heizung PR 9: Jede Lieferung steht in der Bestandsrechnung nur ihrer eigenen Anlage.
        if (two || tausch) {
          for (const h of list(s, 'heating')) {
            for (const layer of list(g(h, 'stock'), 'deliveries')) {
              const owner = deliveryPlant.get(str(layer, 'label'))
              assert.equal(owner, str(h, 'plantId'), `${fall}; Lieferung ${str(layer, 'label')} in der Bestandsrechnung von ${str(h, 'plantId')} (${hkey})`)
            }
          }
        }
        // Heizung PR 10: nach der Verordnung verteilt (Abdeckung).
        if (self && list(s, 'heating').some((x) => str(x, 'plantId') === plant && str(x, 'period') === hkey && g(g(x, 'self'), 'ok') === true)) (rules ? RULE_STATS : dhw ? DHW_STATS : SELF_STATS).distributed++
        if (dhw && !stored) dhwStockChecks(s, hkey, y)
        return { key: hkey, positions, stored: stored !== undefined, ...readSettlement(s, hkey, plant, itemPlant) }
      })
      // #316: Woher eine eingefrorene Schicht ohne Steuer sie bekommt (wie `vatSources` in snapshot.ts): Lieferungen dieser
      // Anlage mit der Steuer ihrer Positionen, eingetragene Anfangsbestände.
      const linkedOf = (id: string) => items.filter((c) => c.fuelDeliveryId === id)
      const vatSources: LayerVatSource[] = [
        ...allDeliveries.filter((d) => d.plantId === plant && d.deliveredAt !== null).flatMap((d) => {
          const linked = linkedOf(d.id)
          if (linked.length === 0 || linked.some((c) => c.inputVatCents == null)) return []
          return [{ label: d.label ?? d.id, date: d.deliveredAt, costCents: linked.reduce((a, c) => a + c.amountCents, 0), vatCents: linked.reduce((a, c) => a + (c.inputVatCents ?? 0), 0) }]
        }),
        ...stock.heatingPeriodRows.filter((x) => x.plantId === plant && x.openingVatCents != null && x.openingCostCents != null)
          .map((x) => ({ label: 'Anfangsbestand', date: null, costCents: x.openingCostCents ?? 0, vatCents: x.openingVatCents ?? 0 })),
      ]
      const vatOfValue = (layers: readonly StockLayer[], stored: boolean): number | null => stockVatOf(stored ? withLayerVat(valueOf(layers), vatSources).layers : layers)
      for (const r of read) {
        if (process.env.INV_DEBUG) console.log('DBG', seed, r.key, JSON.stringify(r.stock && [r.stock.openingSource, r.stock.opening.quantity, r.stock.opening.costCents, r.stock.closing.costCents, r.stock.handover?.costCents, r.stock.openingSettledCents]), r.carryIn, r.carryOut, JSON.stringify(r.notices.filter((x) => x.code.startsWith('fuel')).map((x) => x.code)))
        stats.periods++; if (r.stock) stats.validStock++; if (r.codes.includes('fuel.manual-by-delivery')) stats.mbd++
        // Heizung PR 10: Ist die eigene Heizkostenabrechnung nicht verteilbar (etwa ohne Brennstoffposition), stehen
        // die Positionen beim Vermieter und es gibt keinen Übertrag; das sagt `heating.self-incomplete`.
        const unsplit = r.codes.includes('fuel.manual-by-delivery') || r.codes.includes('heating.self-incomplete')
        if (r.stock && !unsplit) { stats.iiChecked++; if (r.stock.openingSource !== 'own' && (r.stock.opening.costCents ?? 0) > 0) stats.iiDerivedValue++ }
        assert.equal(r.all, r.positions, `${fall}; (i) ${plant} ${r.key}`)
        if (r.stock && !unsplit) assert.equal(r.heating, r.positions + (r.stock.opening.costCents ?? 0) - (r.stock.closing.costCents ?? 0), `${fall}; (ii) ${plant} ${r.key}`)
        if (!r.stock || r.stored) continue
        // (vii) Je Lieferung dieser Heizperiode: Ihre Schicht trägt die Steuer ihrer Positionen; der Teil im Endbestand trägt
        // `layerVat`, der verbrauchte den Rest, beide mit dem Vorzeichen der Lieferung.
        for (const d of r.stock.deliveries) {
          if (d.vatCents === undefined || d.costCents === null) continue
          const linked = linkedOf(d.label)
          if (linked.length > 0 && linked.every((c) => c.inputVatCents != null)) {
            assert.equal(d.vatCents, linked.reduce((a, c) => a + (c.inputVatCents ?? 0), 0), `${fall}; (vii) Steuer der Lieferung ${d.label} in ${plant} ${r.key}`)
          }
          // Ein eingefrorener Endbestand (`closingFrozen`) ist der Anfangsbestand der abgeschlossenen Folgeperiode, bewertet
          // mit dem Stand beim Abschluss; ihn prüft (vi).
          if (r.stock.closingFrozen === true) continue
          for (const c of r.stock.closing.layers.filter((l) => l.label === d.label && l.date === d.date)) {
            const kept = c.vatCents ?? assert.fail(`${fall}; (vii) Endbestand ${d.label} ohne Steuer, die Lieferung hat sie`)
            assert.equal(kept, layerVat(c, { amountCents: d.costCents, inputVatCents: d.vatCents }), `${fall}; (vii) Steuer im Endbestand ${d.label} in ${plant} ${r.key}`)
            const used = d.vatCents - kept
            assert.ok(kept * d.vatCents >= 0 && used * d.vatCents >= 0, `${fall}; (vii) ${d.label}: im Endbestand ${kept} + verbraucht ${used} ≠ Steuer der Lieferung ${d.vatCents} mit gleichem Vorzeichen`)
            stats.vatLayers++
          }
        }
        // (viii) wie (ii) mit Steuer, wo alle Steuer bekannt ist.
        const itemVats = items.filter((c) => c.period === r.key && (c.heatingPlantId ?? 'hp') === plant).map((c) => c.inputVatCents ?? null)
        const openingVat = stockVatOf(r.stock.opening.layers)
        const closingVat = stockVatOf(r.stock.closing.layers)
        if (!unsplit && openingVat !== null && closingVat !== null && itemVats.every((v) => v !== null)) {
          stats.vatPeriods++
          assert.equal(r.heatingVat, itemVats.reduce<number>((a, v) => a + (v ?? 0), 0) + openingVat - closingVat, `${fall}; (viii) ${plant} ${r.key}`)
        }
      }
      const plantRow = (await opened.read((db) => readHeatingPlants(db))).find((p) => p.id === plant)
      const ends = plantRow?.endsOn ?? null
      const starts = plant === 'hp2' && swap ? swap.date : null
      for (let i = 1; i < read.length; i++) {
        const a = read[i - 1]
        const b = read[i]
        if (!a || !b) continue
        // Kesseltausch: Paare über das Ende der alten oder den Beginn der neuen Anlage prüft der Tausch unten.
        if ((ends !== null && span(b.key).from > ends) || (starts !== null && span(a.key).to < starts)) continue
        stats.pairs++
        const own = b.stock?.openingSource === 'own'
        const diff = -a.carryOut - (own ? 0 : b.carryIn)
        if (diff !== 0) stats.nonzero++
        const aLabel = periodLabel(periodOfKey(rulesOfWay, periodKey(a.key)) ?? assert.fail(`kein Zeitraum ${a.key}`))
        const inB = b.notices.some((x) => x.code === 'fuel.stock-not-taken-over' && x.text.includes(`Heizperiode ${aLabel} im Wert von ${euro(diff)}`))
        const inA = a.notices.some((x) => x.code === 'fuel.stock-not-taken-over' && x.text.includes('Folgeperiode ist ohne Vorrat') && x.text.includes(euro(diff)))
        if (diff !== 0) stats.flagged++
        assert.ok(diff === 0 || (diff > 0 && (inA || inB)), `${fall}; (iv′) ${plant} ${a.key} gibt ${-a.carryOut} weiter, ${b.key} übernimmt ${own ? 'nichts (eigener Anfangsbestand)' : b.carryIn}, ohne passenden Hinweis`)
      }
      for (let i = 1; i < read.length; i++) {
        const a = read[i - 1]
        const b = read[i]
        if (!a?.stock || !b?.stock || b.stock.openingSource === 'own') continue
        stats.iiiChecked++
        const h = a.stock.handover ?? a.stock.closing
        assert.deepEqual([b.stock.opening.quantity, b.stock.opening.costCents, b.stock.opening.emissionsKg, b.stock.opening.co2Cents], [h.quantity, h.costCents, h.emissionsKg, h.co2Cents], `${fall}; (iii) ${plant} ${a.key} → ${b.key}`)
        // (vi) Die Steuer geht mit dem Bestand über, lebend und eingefroren.
        const handed = vatOfValue(h.layers, a.stored)
        const taken = vatOfValue(b.stock.opening.layers, b.stored)
        if (handed !== null && taken !== null) {
          stats.vatChain++
          assert.equal(taken, handed, `${fall}; (vi) Steuer ${plant} ${a.key} → ${b.key}`)
        }
      }
      reads.set(plant, read)
      }
      // Der Tausch (Durchsicht von #238, I3): Was die alte Anlage am letzten Betriebstag im Vorrat hat, bucht die
      // neue mit demselben Brennstoff herein, oder es steht als Restbestand beim Vermieter, oder ein Hinweis nennt
      // den Betrag, den keine Heizperiode übernimmt.
      const alt = (await opened.read((db) => readHeatingPlants(db))).find((p) => p.id === 'hp')
      const getauscht = swap
      if (tausch && getauscht && alt?.endsOn) {
        const year = periodOfDate(alt.endsOn)
        const oa = reads.get('hp')?.find((r) => r.key === hkeyOf(year))
        // Die erste Heizperiode der neuen Anlage: dieselbe oder, bei einem Tausch zum Ersten, die folgende.
        const nb = reads.get('hp2')?.find((r) => r.key === hkeyOf(periodOfDate(getauscht.date)))
        if (oa?.stock && nb) {
          const carried = getauscht.energy === 'oil' && nb.stock?.openingSource !== 'own'
          if (carried) {
            stats.carried++
            const diff = -oa.carryOut - nb.carryIn
            const label = periodLabel(span(oa.key))
            if (nb.key !== oa.key) stats.boundary++
            // Im selben Zeitraum nennt der Hinweis den Restbestand der alten Anlage (Nachprüfung von #238).
            const flagged = nb.notices.some((x) => x.code === 'fuel.stock-not-taken-over' && (x.text.includes(`Heizperiode ${label} im Wert von ${euro(diff)}`) || x.text.includes(`Restbestand von „Alt“ zum ${germanDay(alt.endsOn ?? '')} im Wert von ${euro(diff)}`))) ||
              oa.notices.some((x) => x.code === 'fuel.stock-not-taken-over' && x.text.includes('Folgeperiode ist ohne Vorrat') && x.text.includes(euro(diff)))
            assert.ok(diff === 0 || (diff > 0 && flagged), `${fall}; Tausch: die alte Anlage gibt ${-oa.carryOut} weiter, die neue übernimmt ${nb.carryIn}`)
            assert.equal(oa.remaining, 0, `${fall}; Tausch mit demselben Brennstoff: kein Restbestand beim Vermieter`)
          } else {
            stats.remaining++
            assert.equal(oa.remaining, -oa.carryOut || 0, `${fall}; Tausch: Restbestand ${oa.remaining} beim Vermieter, hinausgebucht ${-oa.carryOut}`)
            if (oa.remaining !== 0) assert.ok(oa.codes.includes('fuel.stock-remaining'), `${fall}; Tausch: Hinweis auf den Restbestand fehlt`)
          }
        }
      }
    } finally {
      opened.close()
      fs.rmSync(dataDir, { recursive: true, force: true })
    }
  })
}

// Abdeckung (Nachprüfung von #237): Ohne gültige Heizperioden prüfte die Invariante nichts. Die Grenzen
// liegen unter dem, was die Startwerte 1–40 heute ergeben (Weg a: 101 von 160 Heizperioden gültig, (ii)
// 57-mal, (iii) 43-mal, 108 von 120 Paaren ohne Abweichung), und gelten nur für einen vollen Lauf.
test('Invariante Vorrat: Abdeckung', () => {
  // Zwei Anlagen (Heizung PR 9): auch dort gültige Bestandsrechnungen und geprüfte Übernahmen.
  // Kesseltausch: getauscht wurde, und beide Ausgänge kamen vor.
  if (TAUSCH_SEEDS.length >= 8) {
    if (process.env.INV_LOG) console.log('Tausch', JSON.stringify(TAUSCH_STATS))
    assert.ok(TAUSCH_STATS.swaps >= 6 && TAUSCH_STATS.carried > 0 && TAUSCH_STATS.remaining > 0, `Kesseltausch: ${JSON.stringify(TAUSCH_STATS)}`)
  }
  // Heizung PR 10: auch mit eigener Heizkostenabrechnung gültige Bestandsrechnungen, geprüfte Übernahmen und
  // Heizperioden, die nach der Verordnung verteilt sind.
  if (SELF_SEEDS.length >= 8) {
    if (process.env.INV_LOG) console.log('Eigene Abrechnung', JSON.stringify(SELF_STATS))
    assert.ok(SELF_STATS.validStock * 3 > SELF_STATS.periods, `eigene Abrechnung: nur ${SELF_STATS.validStock} von ${SELF_STATS.periods} Heizperioden mit gültiger Bestandsrechnung`)
    assert.ok(SELF_STATS.iiChecked > 0 && SELF_STATS.iiiChecked > 0, `eigene Abrechnung: (ii) ${SELF_STATS.iiChecked}-mal, (iii) ${SELF_STATS.iiiChecked}-mal geprüft`)
    // Heute 7 von 32 (Startwerte 1–8): Ohne Brennstoffposition oder ohne gültigen Bestand verteilt die Anlage nicht.
    assert.ok(SELF_STATS.distributed * 5 > SELF_STATS.periods, `eigene Abrechnung: nur ${SELF_STATS.distributed} von ${SELF_STATS.periods} Heizperioden nach der Verordnung verteilt`)
  }
  // Heizung PR 11: mit verbundenem Warmwasser auch Heizperioden mit geprüftem Anteil, darunter mit der Tabelle.
  if (DHW_SEEDS.length >= 8) {
    if (process.env.INV_LOG) console.log('Warmwasser', JSON.stringify(DHW_STATS))
    assert.ok(DHW_STATS.alpha > 0 && DHW_STATS.table > 0, `Warmwasser mit Vorrat: (w) ${DHW_STATS.alpha}-mal geprüft, ${DHW_STATS.table}-mal mit der Tabelle`)
  }
  if (TWO_SEEDS.length >= 8) {
    assert.ok(TWO_STATS.validStock * 3 > TWO_STATS.periods, `zwei Anlagen: nur ${TWO_STATS.validStock} von ${TWO_STATS.periods} Heizperioden mit gültiger Bestandsrechnung`)
    assert.ok(TWO_STATS.iiChecked > 0 && TWO_STATS.iiiChecked > 0, `zwei Anlagen: (ii) ${TWO_STATS.iiChecked}-mal, (iii) ${TWO_STATS.iiiChecked}-mal geprüft`)
  }
  if (SEEDS.length < 40 || process.env.INV_PLANTS === '2') return
  if (process.env.INV_LOG) console.log('Abdeckung', WAY, JSON.stringify(STATS))
  assert.ok(STATS.validStock * 2 > STATS.periods, `nur ${STATS.validStock} von ${STATS.periods} Heizperioden mit gültiger Bestandsrechnung`)
  assert.ok(STATS.iiChecked * 10 >= STATS.periods * 3, `(ii) nur ${STATS.iiChecked}-mal geprüft`)
  assert.ok(STATS.iiiChecked * 5 >= STATS.periods, `(iii) nur ${STATS.iiiChecked}-mal geprüft`)
  assert.ok((STATS.pairs - STATS.nonzero) * 5 >= STATS.pairs * 4, `(iv′) nur ${STATS.pairs - STATS.nonzero} Paare ohne Abweichung`)
  assert.ok(STATS.reown > 0 && STATS.external > 0 && STATS.settledOpenings > 0 && STATS.late > 0, 'ein Vorgang des Generators kommt nicht vor')
  assert.ok(STATS.vatChain > 0 && STATS.vatLayers > 0 && STATS.vatPeriods > 0, `Umsatzsteuer: (vi) ${STATS.vatChain}-mal, (vii) ${STATS.vatLayers}-mal, (viii) ${STATS.vatPeriods}-mal geprüft`)
})

test('Invariante Vorrat, Ausnahme je Heizperiode: Abdeckung', () => {
  if (RULE_STATS.periods < 10) return
  assert.ok(RULE_STATS.rules > 0, 'keine Antwort zu § 11 gespeichert')
  // Ein Teil der Vorgänge sind hier Antworten statt Lieferungen; deshalb eine niedrigere Schranke als bei SELF_STATS.
  assert.ok(RULE_STATS.distributed * 8 > RULE_STATS.periods, `nur ${RULE_STATS.distributed} von ${RULE_STATS.periods} Heizperioden nach der Verordnung verteilt`)
})
