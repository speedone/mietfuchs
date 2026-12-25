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
import type { Snapshot } from '../src/snapshot.ts'
import { distributionStock, roomStock } from './distributionStocks.ts'
import { BRANCH_STOCKS, BRANCH_STOCK_TODAY, ownershipDistributionStock, settleAll, type BranchStock } from './branchStocks.ts'
import { TAX_STOCK_PROPERTY } from './taxStock.ts'

const asOf = BRANCH_STOCK_TODAY
// Was die Oberfläche aus einem Schnappschuss liest, außer der Abrechnung selbst.
function around(snapshot: Snapshot): void {
  calc.rentLedger(snapshot, { asOf })
  calc.consumptionOverview(snapshot, { asOf })
  for (const t of snapshot.tenancies.slice(0, 2)) {
    calc.rentStatement(snapshot, t.id, { asOf })
    calc.rentSlicesOf(snapshot, t.id)
    calc.rentOpenByMonth(snapshot, t.id, { asOf })
    calc.baseRentArrears(snapshot, t.id, { asOf })
  }
  for (const plant of snapshot.heatingPlants ?? []) calc.booksFuel(snapshot, plant.id, snapshot.period)
}
function taxes(source: BranchStock, years: readonly number[]): void {
  for (const year of years) calc.taxReportFor(source, TAX_STOCK_PROPERTY, year)
}

export function runAllStocks(seeds: number): { stocks: number, settlements: number } {
  let [stocks, settlements] = [0, 0]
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

export type KernelCall = { fn: string, args: unknown[] }
export const CALLS_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'test', 'fixtures', 'kern', 'aufrufe.jsonl.gz')
// Maps und Sets stehen als benannte Hülle in der Datei (kernelRecorder.mjs).
export const decodeCall = (text: string): KernelCall => JSON.parse(text, (_key, v: unknown) => {
  if (v !== null && typeof v === 'object') {
    const map: unknown = Reflect.get(v, '__map')
    if (Array.isArray(map)) return new Map(map)
    const set: unknown = Reflect.get(v, '__set')
    if (Array.isArray(set)) return new Set(set)
  }
  return v
})
export function readCalls(file = CALLS_FILE): string[] {
  if (!fs.existsSync(file)) return []
  return zlib.gunzipSync(fs.readFileSync(file)).toString('utf8').split('\n').filter((line) => line !== '')
}
// Ruft den Kern wie der Test, der den Aufruf mitgeschrieben hat. Manche Tests prüfen, dass der Kern einen krummen
// Bestand ablehnt; der Fehler gehört dann zum Aufruf.
export function replay(call: KernelCall): void {
  const fn: unknown = Reflect.get(calc, call.fn)
  if (typeof fn !== 'function') throw new Error(`Der Kern kennt ${call.fn} nicht mehr; die Aufrufe sind neu mitzuschreiben (scripts/kern-abdeckung.mjs --ernten).`)
  try { Reflect.apply(fn, undefined, call.args) } catch { /* gehört zum Aufruf */ }
}
export function replayAll(): number {
  const lines = readCalls()
  for (const line of lines) replay(decodeCall(line))
  return lines.length
}
