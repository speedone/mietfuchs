// Lässt jeden Zufallsbestand der Gegenprobe und der Zweige durch `computeSettlement` laufen, für die Messung der
// Abdeckung (scripts/kern-abdeckung.mjs, #1340). Kein Test: Geprüft wird hier nichts, nur gerechnet.
import { computeSettlement } from '../src/calc.ts'
import { distributionStock, roomStock } from './distributionStocks.ts'
import { BRANCH_STOCKS, BRANCH_STOCK_TODAY, settleAll } from './branchStocks.ts'

export function runAllStocks(seeds: number): { stocks: number, settlements: number } {
  let [stocks, settlements] = [0, 0]
  for (let seed = 1; seed <= seeds; seed++) {
    for (const make of [distributionStock, roomStock]) {
      computeSettlement(make(seed).snapshot, { asOf: BRANCH_STOCK_TODAY })
      stocks++
      settlements++
    }
    for (const make of Object.values(BRANCH_STOCKS)) {
      const { source, year } = make(seed)
      settlements += settleAll(source, year === undefined ? undefined : { from: year, to: year }).length
      stocks++
    }
  }
  return { stocks, settlements }
}
