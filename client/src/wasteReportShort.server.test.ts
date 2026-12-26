// Kurzfassung der Müllmeldung (#1251) gegen die ganze Tabelle, über zufällige Bestände durch die Rechnung des Servers: Aus den gezeigten
// Monaten und „unverändert bis“ ergibt sich jede Zelle des Jahres, kein gezählter Monat fehlt, Hinweise und Summe bleiben gleich.
// Dazu „nur Summen“ (#1392): dieselben Summen in jedem Monat, keine Einheit und kein Mieter auf Blatt und Datei.
import { expect, test } from 'vitest'
import { wasteReport } from '../../server/src/wasteReport.ts'
import { wasteReportsCsv } from '../../shared/wasteReportCsv.ts'
import type { Property, Tenancy, Unit } from './types'
import { MONTH_SHORT } from './monthText'
import { cellText, sumTexts, wasteBlocks, wasteFacts, wasteIssues, wastePrint } from './wasteReportView'

function random(seed: number) {
  let s = seed
  return (n: number): number => { s = (s * 1103515245 + 12345) % 2147483648; return Math.floor((s / 2147483648) * n) }
}

// `bare`: jede vierte Einheit ohne Fläche, damit auch weggelassene Einheiten vorkommen
function stock(rnd: (n: number) => number, bare: boolean) {
  const day = () => `${2024 + rnd(3)}-${String(1 + rnd(12)).padStart(2, '0')}-${String(1 + rnd(28)).padStart(2, '0')}`
  const units = Array.from({ length: 1 + rnd(5) }, (_, i): Unit => ({
    id: `u${i}`, propertyId: 'p', name: `Einheit-${i}`, areaM2: bare && rnd(4) === 0 ? 0 : 50, participates: true, ...(rnd(5) ? {} : { selfUsed: true }), selfPersons: rnd(4), ...(rnd(3) ? {} : { address: 'Weg 2, 12345 Ort' }),
  }))
  const tenancies = Array.from({ length: rnd(9) }, (_, i): Tenancy => {
    const [from, to] = [day(), day()].sort() as [string, string]
    return {
      id: `t${i}`, unitId: `u${rnd(units.length)}`, tenantName: `Mieter-${i}`, start: from, end: rnd(3) ? to : null, persons: rnd(4),
      personHistory: rnd(3) ? [{ from, persons: rnd(4) }, { from: to, persons: rnd(4) }] : [], prepayments: [], prepaymentOverrides: {}, baseRents: [],
    }
  })
  const property: Property = {
    id: 'p', name: 'H', kind: 'mfh', address: 'Weg 1, 12345 Ort', landlordName: null, iban: null, paymentDeadlineDays: null,
    ...(rnd(4) ? {} : { ownershipTransferOn: day() }), ...(rnd(4) ? {} : { archivedOn: day() }),
  }
  const r = wasteReport({ property, units, tenancies, year: 2025, countDay: 1 + rnd(31), includeSelf: rnd(2) === 1 })
  return r
}

test('Kurzfassung gegen ganze Tabelle, 400 Zufallsbestände', () => {
  const rnd = random(7)
  let hidden = 0
  let several = 0
  for (let run = 0; run < 400; run++) {
    const r = stock(rnd, false)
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

test('Nur Summen gegen ganze Tabelle (#1392), 400 Zufallsbestände: jede Summe gleich, kein Name auf Blatt und Datei', () => {
  const rnd = random(11)
  const seen = { single: 0, several: 0, issues: 0, omitted: 0, hidden: 0 }
  for (let run = 0; run < 400; run++) {
    const r = stock(rnd, true)
    const parts = [{ id: 'p', name: 'H', report: r }]
    if ((r.omitted ?? []).length > 0) seen.omitted++
    if (wasteIssues(r).length > 0) seen.issues++
    for (const short of [false, true]) {
      const sheet = wastePrint(parts, false, 2025, wasteFacts({ day: 1, includeSelf: true, short, sums: true }), 1, short, true)
      expect(JSON.stringify(sheet)).not.toMatch(/Einheit-|Mieter-/)
      if (r.groups.length === 0) { expect(sheet.sections).toEqual([]); continue }
      if (r.groups.length > 1) seen.several++
      else seen.single++
      // Was die ganze Tabelle an Summen nennt: je Eingang, ab zwei Eingängen dazu die gesamte
      const full = (wastePrint(parts, false, 2025, []).sections?.[0]?.groups ?? []).map((g) => g.foot?.slice(1))
      const wanted = r.groups.length > 1 ? full : full.slice(0, -1)
      // Was die Zahl verfälschen kann, steht auf dem Blatt, nur ohne Namen
      const notes = (sheet.sections?.[0]?.notes ?? []).join('\n')
      const rowsOf = r.groups.flatMap((g) => g.rows)
      expect(notes.includes('fehlt die Personenzahl')).toBe(rowsOf.some((x) => x.cells.some((c) => c.status === 'personsMissing')))
      expect(notes.includes('überschneiden sich')).toBe(rowsOf.some((x) => x.cells.some((c) => c.overlap)))
      expect(notes.includes('Keine Bewohner')).toBe(r.groups.some((g) => g.empty.some(Boolean)))
      const [group] = sheet.sections?.[0]?.groups ?? []
      const rows = [...(group?.rows ?? []), ...(group?.foot ? [group.foot] : [])].map((row) => row.slice(1))
      expect(sheet.sections).toHaveLength(1)
      expect(rows).toHaveLength(wanted.length)
      const months = wasteBlocks(r, short, true)[0]?.months ?? []
      const covered = new Set<number>()
      months.forEach((m, k) => {
        const to = m.until === null ? m.index : MONTH_SHORT.findIndex((label) => label === m.until)
        for (let i = m.index; i <= to; i++) {
          covered.add(i)
          if (i > m.index) seen.hidden++
          rows.forEach((row, n) => expect(row[k]).toBe(wanted[n]?.[i]))
        }
      })
      for (let i = 0; i < 12; i++) if (!covered.has(i)) for (const row of wanted) expect(row?.[i]).toBe('-')
      rows.forEach((row, n) => expect(row.at(-1)).toBe(wanted[n]?.at(-1)))
    }
    if (r.groups.length === 0) continue
    // Die Datei: dieselben Summenzeilen wie in der ganzen, bis auf den Vermerk
    const numbers = (csv: string) => csv.trimEnd().split('\r\n').slice(1).filter((l) => /;Summe (Eingang|gesamt);/.test(l)).map((l) => l.split(';').slice(2, 15))
    const [all, sums] = [false, true].map((only) => wasteReportsCsv([{ property: 'H', report: r }], false, only)) as [string, string]
    expect(sums).not.toMatch(/Einheit-|Mieter-/)
    expect(sums.split('\r\n')[0]).toBe(all.split('\r\n')[0])
    expect(sums.trimEnd().split('\r\n')).toHaveLength(1 + (r.groups.length > 1 ? r.groups.length + 1 : 1))
    expect(numbers(sums)).toEqual(r.groups.length > 1 ? numbers(all) : numbers(all).slice(-1))
  }
  for (const n of Object.values(seen)) expect(n).toBeGreaterThan(20)
})
