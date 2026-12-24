// Kurzfassung der Müllmeldung (#1251) gegen die ganze Tabelle, über zufällige Bestände durch die Rechnung des Servers: Aus den gezeigten
// Monaten und „unverändert bis“ ergibt sich jede Zelle des Jahres, kein gezählter Monat fehlt, Hinweise und Summe bleiben gleich.
import { expect, test } from 'vitest'
import { wasteReport } from '../../server/src/wasteReport.ts'
import type { Property, Tenancy, Unit } from './types'
import { MONTH_SHORT } from './monthText'
import { cellText, sumTexts, wasteBlocks, wastePrint } from './wasteReportView'

function random(seed: number) {
  let s = seed
  return (n: number): number => { s = (s * 1103515245 + 12345) % 2147483648; return Math.floor((s / 2147483648) * n) }
}

test('Kurzfassung gegen ganze Tabelle, 400 Zufallsbestände', () => {
  const rnd = random(7)
  const day = () => `${2024 + rnd(3)}-${String(1 + rnd(12)).padStart(2, '0')}-${String(1 + rnd(28)).padStart(2, '0')}`
  let hidden = 0
  let several = 0
  for (let run = 0; run < 400; run++) {
    const units = Array.from({ length: 1 + rnd(5) }, (_, i): Unit => ({
      id: `u${i}`, propertyId: 'p', name: `W${i}`, areaM2: 50, participates: true, ...(rnd(5) ? {} : { selfUsed: true }), selfPersons: rnd(4), ...(rnd(3) ? {} : { address: 'Weg 2, 12345 Ort' }),
    }))
    const tenancies = Array.from({ length: rnd(9) }, (_, i): Tenancy => {
      const [from, to] = [day(), day()].sort() as [string, string]
      return {
        id: `t${i}`, unitId: `u${rnd(units.length)}`, tenantName: `M${i}`, start: from, end: rnd(3) ? to : null, persons: rnd(4),
        personHistory: rnd(3) ? [{ from, persons: rnd(4) }, { from: to, persons: rnd(4) }] : [], prepayments: [], prepaymentOverrides: {}, baseRents: [],
      }
    })
    const property: Property = {
      id: 'p', name: 'H', kind: 'mfh', address: 'Weg 1, 12345 Ort', landlordName: null, iban: null, paymentDeadlineDays: null,
      ...(rnd(4) ? {} : { ownershipTransferOn: day() }), ...(rnd(4) ? {} : { archivedOn: day() }),
    }
    const r = wasteReport({ property, units, tenancies, year: 2025, countDay: 1 + rnd(31), includeSelf: rnd(2) === 1 })
    const parts = [{ id: 'p', name: 'H', report: r }]
    const full = wastePrint(parts, false, 2025, []).sections
    const short = wastePrint(parts, false, 2025, [], 1, true).sections
    if (r.groups.length === 0) { expect(short).toEqual([]); continue }
    if (r.groups.length > 1) several++
    expect(short?.at(-1)?.notes).toEqual(full?.[0]?.notes)
    expect(short?.at(-1)?.groups.at(-1)?.foot?.at(-1)).toBe(full?.[0]?.groups.at(-1)?.foot?.at(-1))
    for (const b of wasteBlocks(r, true)) {
      const rows = [
        ...b.groups.flatMap((g) => [...g.rows.map((row) => row.cells.map(cellText)), sumTexts(r, g.sums)]),
        ...b.entrances.map((g) => sumTexts(r, g.sums)), ...(b.total ? [sumTexts(r, r.sums)] : []),
      ]
      const covered = new Set<number>()
      for (const m of b.months) {
        const to = m.until === null ? m.index : MONTH_SHORT.findIndex((label) => label === m.until)
        for (let i = m.index; i <= to; i++) {
          covered.add(i)
          if (i > m.index) hidden++
          for (const row of rows) expect(row[i]).toBe(row[m.index])
        }
      }
      for (let i = 0; i < 12; i++) if (!covered.has(i)) for (const row of rows) expect(row[i]).toBe('-')
    }
  }
  expect(hidden).toBeGreaterThan(1500)
  expect(several).toBeGreaterThan(40)
})
