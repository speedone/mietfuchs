// Überschuss je Objekt über die Jahre (#1100, Entwurf docs/superpowers/specs/2026-12-21-auswertungen-design.md):
// `GET /api/tax/overview/years`. **Keine zweite Rechnung**: je Kalenderjahr genau `taxOverview` (dieselbe Gesamtsicht
// wie `GET /api/tax/overview?year=`, je Objekt derselbe Bericht wie die Seite Steuer), daraus nur die drei Zahlen der
// Anlage V. Ein Jahr ohne Vermietung (`hasRental` falsch) fehlt in der Zeile des Objekts; ein Jahr, in dem kein Objekt
// vermietet, fehlt in der Summe. Ein Bericht mit Fehler steht als Satz und zählt nicht in die Summe, wie in `taxOverview`.
//
// **Welche Jahre** (`firstYearOf`): vom frühesten Jahr, in dem der Bestand Geld trägt (Zahlung, Zahlung auf eine
// Forderung, Kostenposition mit Zeitraum, Jahr der Zahlung oder Zahlungsdatum), bis zum laufenden; ermittelt aus den
// Daten, nicht durch Probieren. Ein Jahr davor kommt dazu: Eine Heizposition kann aus einer Heizperiode stammen, die vor
// dem Zeitraum ihrer Position beginnt. **Nicht der Beginn eines Mietverhältnisses** (Durchsicht S1): Ohne Zahlung und
// Kosten trägt ein Jahr nur Nullen und fiele als führendes Nulljahr ohnehin weg, ein Mietverhältnis seit 1985 kostete
// aber 40 Jahre Gesamtsicht. Angaben vor `PLAUSIBLE_FROM` zählen nicht: Das ist ein Tippfehler im Datum („0024“), und
// jedes Jahr dazwischen wäre eine volle Rechnung.
import type { Property, TaxReport } from '../../shared/types.ts'
import type { SurplusCell, SurplusProperty, SurplusScope, SurplusSums, SurplusTotal, SurplusYears } from '../../shared/surplusYears.ts'
import { surplusRows } from '../../shared/surplusYears.ts'
import { SURPLUS_CSV_HEADER, surplusCsv } from '../../shared/surplusCsv.ts'
import { taxOverview } from './taxOverview.ts'
import type { taxReportFor } from './calc.ts'

type Source = Parameters<typeof taxReportFor>[0]

export const PLAUSIBLE_FROM = 1950

const yearOf = (text: string | null | undefined): number | null => {
  const y = text ? Number(text.slice(0, 4)) : NaN
  return Number.isInteger(y) && y > 0 ? y : null
}

// Das früheste Jahr mit Daten, ein Jahr Luft davor; `null` ohne jede Angabe.
export function firstYearOf(source: Pick<Source, 'costItems' | 'payments'> & { claimPayments?: readonly { date: string }[] }): number | null {
  const years: number[] = []
  const add = (y: number | null | undefined) => { if (typeof y === 'number' && Number.isInteger(y) && y >= PLAUSIBLE_FROM) years.push(y) }
  for (const p of source.payments) add(yearOf(p.date))
  for (const p of source.claimPayments ?? []) add(yearOf(p.date))
  for (const c of source.costItems) {
    add(yearOf(c.period))
    add(c.taxYear)
    add(yearOf(c.paidOn))
  }
  return years.length === 0 ? null : Math.min(...years) - 1
}

const pick = (s: SurplusSums): SurplusSums => ({ incomeCents: s.incomeCents, deductibleCents: s.deductibleCents, surplusCents: s.surplusCents, ...(s.rentElsewhereCents ? { rentElsewhereCents: s.rentElsewhereCents } : {}) })

export function surplusYears<S extends Source>(
  source: S, properties: readonly Pick<Property, 'id' | 'name' | 'kind' | 'archivedOn'>[], toYear: number,
  reportOf: (source: S, propertyId: string, year: number) => TaxReport,
): SurplusYears {
  const from = firstYearOf(source)
  const rows: SurplusProperty[] = properties.map((p) => ({ propertyId: p.id, name: p.name, ...(p.archivedOn ? { archivedOn: p.archivedOn } : {}), cells: [] }))
  const totals: SurplusTotal[] = []
  if (from !== null) {
    for (let year = from; year <= toYear; year++) {
      const overview = taxOverview(source, properties, year, reportOf)
      let shown = false
      const failed: string[] = []
      overview.rows.forEach((r, i) => {
        const row = rows[i]
        if (row === undefined) return
        let cell: SurplusCell | null = null
        if (!r.ok) {
          cell = { year, ok: false, error: r.error }
          failed.push(r.name)
        } else if (r.hasRental) {
          cell = { year, ok: true, sums: pick(r.sums) }
        }
        if (cell === null) return
        shown = true
        row.cells.push(cell)
      })
      if (shown) totals.push({ year, sums: pick(overview.totals), failed })
    }
  }
  // Führende Jahre ohne Betrag (nur ein Mietverhältnis, 0 € Einnahmen und 0 € Werbungskosten) fehlen, je Objekt und in
  // der Summe: Die Tabelle beginnt mit dem ersten Jahr mit einem Betrag. Ein Nulljahr danach bleibt, ein Fehler auch.
  // Ein führendes Jahr, in dem nur ein anderes Programm Mieten führt, fällt ebenso weg, solange ein späteres den Hinweis darauf trägt.
  for (const row of rows) {
    const from = firstAmount(row.cells, (c) => !c.ok || hasAmount(c.sums))
    const told = row.cells.slice(from).some((c) => c.ok && c.sums.rentElsewhereCents)
    row.cells = row.cells.slice(told ? from : firstAmount(row.cells, (c) => !c.ok || !isZero(c.sums)))
  }
  // Nach dem Jahr der Archivierung (etwa verkauft) fallen nur Jahre ohne jeden Betrag weg. Eine Zahlung danach zählt, wann sie
  // zufließt, eine Kostenposition, wann sie abfließt (§ 11 EStG): Hier wird nichts am Tag des Übergangs abgeschnitten.
  for (const row of rows) {
    const gone = yearOf(row.archivedOn)
    if (gone !== null) row.cells = row.cells.filter((c) => c.year <= gone || !c.ok || !isZero(c.sums))
  }
  const listed = new Set(rows.flatMap((r) => r.cells.map((c) => c.year)))
  const kept = totals.filter((t) => listed.has(t.year))
  return { fromYear: from, toYear, properties: rows, totals: kept.slice(firstAmount(kept, (t) => t.failed.length > 0 || !isZero(t.sums))) }
}

const hasAmount = (s: SurplusSums): boolean => !isZero({ ...s, rentElsewhereCents: 0 })

function isZero(s: SurplusSums): boolean {
  return Object.values(s).every((cents) => !cents)
}

// Der Index des ersten Eintrags, der zählt; ohne einen die Länge (dann bleibt nichts)
function firstAmount<T>(list: readonly T[], counts: (x: T) => boolean): number {
  const i = list.findIndex(counts)
  return i === -1 ? list.length : i
}

// Die Datei der Route, für ein Objekt oder die Summe aller; die Zeilen schreibt shared/surplusCsv.ts (#1144).
export { SURPLUS_CSV_HEADER }
export function surplusYearsCsv(data: SurplusYears, scope: SurplusScope): string {
  const properties = scope.kind === 'all' ? data.properties : data.properties.filter((p) => p.propertyId === scope.propertyId)
  return surplusCsv([{ name: scope.kind === 'all' ? 'Alle Objekte' : properties[0]?.name ?? '', rows: surplusRows(properties) }])
}
