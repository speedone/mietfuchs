// Wie eine Einheit zu ihrer Nutzung kam, darf keine Zahl ändern (#1429): Eine Wohnung, die als „selbstgenutzt“ angelegt und vor
// Jahren auf „vermietet“ umgestellt wurde, rechnet im Zeitraum genau wie eine, die immer vermietet war. Geprüft an Zufallsbeständen,
// an der ganzen Abrechnung samt Hinweisen und an der Anlage V: Jede Einheit bekommt eine andere Grundnutzung und dazu einen Wechsel
// lange vor dem ersten Jahr auf ihre bisherige.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { taxReportFor } from '../src/calc.ts'
import { baseUsage, usageFlags } from '../../shared/unitUsage.ts'
import type { UnitUsage } from '../../shared/types.ts'
import { commercialStock, overlapMeterStock, ownershipDistributionStock, personGapStock, selfHeatingStock, settleAll } from '../testing/branchStocks.ts'

const SEEDS = Number(process.env.INV_TO ?? 25)
type Source = ReturnType<typeof personGapStock>['source']
const USAGES: readonly UnitUsage[] = ['vermietet', 'eigen', 'ausgenommen']
const turned = (source: Source, seed: number): Source => ({
  ...source,
  units: source.units.map((u, i) => {
    const now = baseUsage(u)
    const before = USAGES.filter((x) => x !== now)[(seed + i) % 2] ?? now
    return { ...u, ...usageFlags(before), usageChanges: [{ from: '2010-01-01', usage: now }, ...(u.usageChanges ?? [])] }
  }),
})

test('Eine Nutzung aus einem früheren Jahr rechnet wie eine von Anfang an: Abrechnung, Hinweise, Anlage V (#1429)', () => {
  const stocks = { personGapStock, commercialStock, overlapMeterStock, ownershipDistributionStock, selfHeatingStock }
  let compared = 0
  for (const [name, make] of Object.entries(stocks)) for (let seed = 1; seed <= SEEDS; seed++) {
    const { source, year } = make(seed)
    const other = turned(source, seed)
    // Den Tag des Wechsels nennt ein Hinweis („seit dem 01.01.2010“); das ist der einzige gewollte Unterschied.
    const results = (s: Source): unknown => JSON.parse(JSON.stringify([settleAll(s, { from: year, to: year }).map((a) => [a.label, a.settlement, a.traces]), taxReportFor(s, s.properties?.[0]?.id ?? '', year)]).replaceAll(' seit dem 01.01.2010', ''))
    assert.deepEqual(results(other), results(source), `${name}, Startwert ${seed}`)
    compared++
  }
  assert.equal(compared, SEEDS * 5)
})
