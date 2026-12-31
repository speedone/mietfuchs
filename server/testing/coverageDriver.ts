// Lässt jeden Zufallsbestand der Gegenprobe und der Zweige und die mitgeschriebenen Aufrufe der Tests durch den
// Rechenkern laufen, für die Messung der Abdeckung (kern-abdeckung.test.ts, scripts/kern-abdeckung.mjs, #1340). Geprüft
// wird hier nichts, nur gerechnet: Abrechnung, Mietkonto, Auszug, Verbrauchsübersicht und Steuer.
//
// **Erst nach Beginn der Messung laden** (kernelCoverage.ts), deshalb importiert diese Datei den Kern und niemand sie statisch.
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'
import * as calc from '../src/calc.ts'
import * as heating from '../src/heating.ts'
import * as dhw from '../src/dhw.ts'
import * as co2 from '../src/co2.ts'
import * as co2Refund from '../src/co2Refund.ts'
import * as halfSplit from '../src/halfSplit.ts'
import * as fuel from '../src/fuel.ts'
import * as ownedWindow from '../src/ownedWindow.ts'
import * as cheapRent from '../src/cheapRent.ts'
import * as outflow from '../src/outflow.ts'
import * as rentAllocation from '../src/rentAllocation.ts'
import * as meterRest from '../src/meterRest.ts'
import * as caretaker from '../src/caretaker.ts'
import { snapshotFor, type Snapshot } from '../src/snapshot.ts'
import { withRoomEstimates } from '../src/kernel/roomAreas.ts'
import { distributionStock, roomStock } from './distributionStocks.ts'
import { BRANCH_STOCKS, BRANCH_STOCK_TODAY, ownershipDistributionStock, settleAll, type BranchStock } from './branchStocks.ts'
import { bareRoomStock, BARE_ROOM_WAYS, bareRoomKeyStock, BARE_KEY_WAYS, SUGGESTION_STOCKS, RELIEF_STOCKS, randomCompareStock, bareRoomOutsideStock } from './kernelStocks.ts'
import { formerTenant, formerTenantNowOwn, rents, lateHouse, lateRaised, lateRaisedTwo, movedInBeforeSale, paidAfterSale } from './heatingWays.ts'
import { calendarYearPeriod } from '../../shared/period.ts'
import { bareGivenRooms, bareHeatedRooms } from './selfHeating.ts'
import { TAX_STOCK_PROPERTY } from './taxStock.ts'

const asOf = BRANCH_STOCK_TODAY
// Was die Oberfläche aus einem Schnappschuss liest, außer der Abrechnung selbst.
function around(snapshot: Snapshot): void {
  calc.rentLedger(snapshot, { asOf })
  calc.consumptionOverview(snapshot, { asOf })
  // Kleine Helfer, die nur die Routen rufen.
  calc.daysInYear(snapshot.year)
  for (const t of snapshot.tenancies.slice(0, 2)) {
    calc.rentStatement(snapshot, t.id, { asOf })
    calc.rentSlicesOf(snapshot, t.id)
    calc.rentOpenByMonth(snapshot, t.id, { asOf })
    calc.baseRentArrears(snapshot, t.id, { asOf })
    calc.rentViaStatementByMonth(snapshot, t.id, { asOf })
  }
  for (const plant of snapshot.heatingPlants ?? []) calc.booksFuel(snapshot, plant.id, snapshot.period)
}
function taxes(source: BranchStock, years: readonly number[]): void {
  for (const year of years) calc.taxReportFor(source, TAX_STOCK_PROPERTY, year)
}

export function runAllStocks(seeds: number): { stocks: number, settlements: number } {
  let [stocks, settlements] = [0, 0]
  // Lagen des Vorschlags nach § 560, die nur der Vergleich mit 0.29.0 trägt; an ihnen zählt allein die Abrechnung.
  for (const make of SUGGESTION_STOCKS) {
    settlements += settleAll(make(), { from: 2025, to: 2025 }).length
    stocks++
  }
  // Kürzung nach der Abrechnung, die die Position verteilt (#1604, #1608): Die Heizperiode reicht in die Zeit eines früheren Mieters; Verkauf im Rumpf,
  // fehlende Personenzahl und eine Heizperiode ab Oktober in der Abrechnung des Hauses.
  for (const source of [formerTenant(rents(200000)), formerTenant(rents(200000, '2027-01')), formerTenant(rents(50000)), formerTenantNowOwn(), ...[1, 6, 8, 578, 6133, 10665].map((seed) => randomCompareStock(seed))]) {
    taxes(source, [2024, 2026, 2027])
    stocks++
  }
  // Spät und nach dem Verkauf bezahlt (#1604), auch für eine Zeit ganz nach dem Verkauf
  for (const source of [lateHouse(2027), lateHouse(2028, true), lateHouse(2027, false, '2027-01'), lateHouse(2028, true, '2028-01'), lateRaised(), lateRaised(80000), lateRaisedTwo(), lateRaisedTwo(-1), movedInBeforeSale(), movedInBeforeSale({ category: 'Nicht umlagefähig' }), paidAfterSale(), paidAfterSale({ period: '2028-01' })]) {
    taxes(source, [2027, 2028])
    stocks++
  }
  // Zimmer ohne Fläche (#1615, #1627), jede Lage einmal, mit der Anlage V.
  for (const source of [...Array.from({ length: BARE_ROOM_WAYS }, (_, way) => bareRoomStock(way)), ...Array.from({ length: BARE_KEY_WAYS }, (_, way) => bareRoomKeyStock(way)), bareRoomOutsideStock(), bareRoomOutsideStock({ key: 'amounts', tenancyAmounts: { ta: 60000, t1: 30000 } })]) {
    calc.computeSettlement(snapshotFor(source, 'h', calendarYearPeriod(2025)), { asOf })
    calc.taxReportFor(source, 'h', 2025)
    stocks++
    settlements++
  }
  calc.computeSettlement(bareGivenRooms(), { asOf })
  for (const flat of [0, 80]) for (const basis of ['area', 'heatedArea', 'volume'] as const) {
    calc.computeSettlement(bareHeatedRooms(flat, basis), { asOf })
    stocks++
    settlements++
  }
  // Abzüge, die die Brennstoffkosten nicht tragen (#1623, #1624): Rumpf 2025 und Heizperioden ab 2027.
  for (const make of RELIEF_STOCKS) {
    settlements += settleAll(make(), { from: 2025, to: 2028 }).length
    stocks++
  }
  for (let seed = 1; seed <= seeds; seed++) {
    for (const make of [distributionStock, roomStock]) {
      const stock = make(seed)
      calc.computeSettlement(stock.snapshot, { asOf })
      around(stock.snapshot)
      taxes(stock.source, [Number(stock.period.from.slice(0, 4))])
      stocks++
      settlements++
    }
    for (const make of [...Object.values(BRANCH_STOCKS), ownershipDistributionStock]) {
      const { source, year } = make(seed)
      const all = settleAll(source, year === undefined ? undefined : { from: year, to: year })
      for (const a of all.slice(0, 3)) around(a.snapshot)
      taxes(source, year === undefined ? [2025, 2026, 2027] : [year])
      settlements += all.length
      stocks++
    }
  }
  return { stocks, settlements }
}

// ---------- Mitgeschriebene Aufrufe der Tests ----------

// `mod` fehlt bei Aufrufen an calc.ts.
export type KernelCall = { mod?: string, fn: string, args: unknown[] }
const MODULES: Record<string, object> = {
  'calc.ts': calc, 'heating.ts': heating, 'dhw.ts': dhw, 'co2.ts': co2, 'co2Refund.ts': co2Refund, 'halfSplit.ts': halfSplit, 'fuel.ts': fuel,
  'ownedWindow.ts': ownedWindow, 'cheapRent.ts': cheapRent, 'outflow.ts': outflow, 'rentAllocation.ts': rentAllocation, 'meterRest.ts': meterRest, 'caretaker.ts': caretaker,
}
export const CALLS_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'test', 'fixtures', 'kern', 'aufrufe.jsonl.gz')
// Maps und Sets stehen als benannte Hülle in der Datei, ein Rückruf als Marke (kernelRecorder.mjs).
const parseCall = (text: string): KernelCall => JSON.parse(text, (_key, v: unknown) => {
  if (v !== null && typeof v === 'object') {
    const map: unknown = Reflect.get(v, '__map')
    if (Array.isArray(map)) return new Map(map)
    const set: unknown = Reflect.get(v, '__set')
    if (Array.isArray(set)) return new Set(set)
    if (Reflect.get(v, '__fn') === true) return () => true
  }
  return v
})
// Ein Schnappschuss, der vor #1627 mitgeschrieben ist, trägt die Schätzung für Zimmer mit 0 m² noch nicht. Im Betrieb ergänzt sie `snapshotOfPeriod`,
// bevor der Kern ihn liest; hier bekommt ihn jeder verglichene Stand genauso.
const asBuilt = (v: unknown): unknown => {
  const s = v as Snapshot | null
  return typeof s === 'object' && s?.rooms?.rawArea instanceof Map && s.rooms.enteredArea === undefined && s.period !== undefined && Array.isArray(s.tenancies) ? withRoomEstimates(s, s.period) : v
}
export const decodeCall = (text: string): KernelCall => { const call = parseCall(text); return { ...call, args: call.args.map(asBuilt) } }
// Abgewandelte Aufrufe, die etwas erreichen, was kein mitgeschriebener erreicht (kernelFuzz.ts, scripts/kern-abwandeln.mjs).
export const MUTATIONS_FILE = path.join(path.dirname(CALLS_FILE), 'abwandlungen.jsonl.gz')
export const encodeCall = (call: KernelCall): string => JSON.stringify(call, (_key, v: unknown) => (v instanceof Map ? { __map: [...v] } : v instanceof Set ? { __set: [...v] } : typeof v === 'function' ? { __fn: true } : v))
export const moduleOf = (call: KernelCall): object => MODULES[call.mod ?? 'calc.ts'] ?? {}
export function readCalls(file = CALLS_FILE): string[] {
  if (!fs.existsSync(file)) return []
  return zlib.gunzipSync(fs.readFileSync(file)).toString('utf8').split('\n').filter((line) => line !== '')
}
export const knows = (call: KernelCall): boolean => typeof Reflect.get(MODULES[call.mod ?? 'calc.ts'] ?? {}, call.fn) === 'function'
// Ruft den Kern wie der Test, der den Aufruf mitgeschrieben hat. Manche Tests prüfen, dass der Kern einen krummen
// Bestand ablehnt; der Fehler gehört dann zum Aufruf.
export function replay(call: KernelCall): void {
  const fn: unknown = Reflect.get(MODULES[call.mod ?? 'calc.ts'] ?? {}, call.fn)
  if (typeof fn !== 'function') throw new Error(`Der Kern kennt ${call.mod ?? 'calc.ts'}:${call.fn} nicht mehr; die Aufrufe sind neu mitzuschreiben (scripts/kern-abdeckung.mjs --ernten).`)
  try { Reflect.apply(fn, undefined, call.args) } catch { /* gehört zum Aufruf */ }
}
export function replayAll(): number {
  const lines = [...readCalls(), ...readCalls(MUTATIONS_FILE)]
  for (const line of lines) replay(decodeCall(line))
  return lines.length
}
