// Zufallstest zum Verbrauch mit Lücken hinter einem Hauptzähler: Ohne Kauf und Verkauf gleicht der private Teil der Anlage V dem
// Eigenanteil der Abrechnung, auch wenn beliebigen Einheiten die Fläche fehlt (#1605, #1613). Beide schätzen dann mit derselben Durchschnittsfläche.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement, taxReportFor } from '../src/calc.ts'
import { snapshotFor } from '../src/snapshot.ts'
import { calendarYearPeriod } from '../../shared/period.ts'
import { branchCase } from '../testing/kernelStocks.ts'

test('Fehlende Messwerte hinter dem Hauptzähler: Der private Teil gleicht dem Eigenanteil der Abrechnung, mit und ohne Flächen', () => {
  let own = 0
  let estimated = 0
  for (let seed = 1; seed <= 200; seed++) {
    const { stock } = branchCase('Fehlende Messwerte hinter dem Hauptzähler', seed)
    const property = stock.properties?.[0]
    if (!property || property.ownershipTransferOn || property.archivedOn) continue
    const rooms = new Set(stock.units.filter((u) => u.parentUnitId).map((u) => u.id))
    for (let bare = 0; bare < 1 << Math.min(stock.units.length, 3); bare++) {
      const source = { ...stock, closedSettlements: [], units: stock.units.map((u, i) => (bare >> i & 1 ? { ...u, areaM2: 0 } : u)) }
      for (const year of new Set(source.costItems.map((x) => Number(String(x.period).slice(0, 4))))) {
        const bill = computeSettlement(snapshotFor(source, property.id, calendarYearPeriod(year)))
        for (const item of taxReportFor(source, property.id, year, undefined, { asOf: '2031-03-15' }).expenses.items) {
          const cost = source.costItems.find((x) => x.id === item.costItemId)
          // Eine Auswahl einzelner Zimmer teilen beide verschieden auf, auch mit allen Flächen: nicht Gegenstand dieses Tests.
          if (cost?.key !== 'meter' || cost.participantUnitIds?.some((id) => rooms.has(id))) continue
          const parts = bill.landlord.rows.find((x) => x.costItemId === cost.id)?.landlordParts ?? []
          if (parts.some((x) => x.reason === 'noBasis')) continue
          const self = parts.reduce((a, x) => a + (x.reason === 'selfUse' ? x.cents : 0), 0)
          assert.ok(Math.abs(self - item.privateCents) <= 1, `Startwert ${seed}, ${year}, ${cost.id}, ohne Fläche ${bare}: privat ${item.privateCents}, Eigenanteil laut Abrechnung ${self}`)
          if (self !== 0) own++
          if (item.steps.some((x) => /fehlt die Fläche/.test(x.value))) estimated++
        }
      }
    }
  }
  assert.ok(own > 300, `nur ${own} Positionen mit Eigenanteil`)
  assert.ok(estimated > 50, `nur ${estimated} Positionen mit geschätzter Fläche`)
})

test('Der eigenen Wohnung fehlen Messwert und Fläche: das Beispiel aus #1613 (Startwert 1867)', () => {
  // 73 von 185 m³ sind für die eigene Wohnung gemessen, 394,59 € von 1.000 €. Vom Rest, 605,41 €, gehören ihr 479 von 610 Tagen ohne Messwert, 475,39 €.
  // Die zweite Position, 500 €, ist die Hälfte.
  const { stock } = branchCase('Fehlende Messwerte hinter dem Hauptzähler', 1867)
  const property = stock.properties?.[0] ?? assert.fail('Objekt fehlt')
  const items = taxReportFor(stock, property.id, 2026, undefined, { asOf: '2031-03-15' }).expenses.items.filter((x) => stock.costItems.find((c) => c.id === x.costItemId)?.key === 'meter')
  assert.deepEqual(items.map((x) => [x.amountCents, x.privateCents]), [[100000, 86999], [50000, 43499]])
})
