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
import { percentText, surplusRows } from '../../shared/surplusYears.ts'
import { taxOverview } from './taxOverview.ts'
import { euro, textField } from './taxReceipts.ts'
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

const pick = (s: SurplusSums): SurplusSums => ({ incomeCents: s.incomeCents, deductibleCents: s.deductibleCents, surplusCents: s.surplusCents })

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
  for (const row of rows) row.cells = row.cells.slice(firstAmount(row.cells, (c) => !c.ok || !isZero(c.sums)))
  const listed = new Set(rows.flatMap((r) => r.cells.map((c) => c.year)))
  const kept = totals.filter((t) => listed.has(t.year))
  return { fromYear: from, toYear, properties: rows, totals: kept.slice(firstAmount(kept, (t) => t.failed.length > 0 || !isZero(t.sums))) }
}

function isZero(s: SurplusSums): boolean {
  return s.incomeCents === 0 && s.deductibleCents === 0
}

// Der Index des ersten Eintrags, der zählt; ohne einen die Länge (dann bleibt nichts)
function firstAmount<T>(list: readonly T[], counts: (x: T) => boolean): number {
  const i = list.findIndex(counts)
  return i === -1 ? list.length : i
}

// Die Datei zur Tabelle des Fensters, für den gewählten Umfang: BOM, Semikolon, deutsche Euro, Formelschutz wie
// `Kosten je Wohnung`. Die Kopfzeile fällt ab 1.0 unter die Zusage (#447, export-zusage.test.ts).
export const SURPLUS_CSV_HEADER = 'Jahr;Objekt;Einnahmen (EUR);Werbungskosten (EUR);Überschuss (EUR);Veränderung zum Vorjahr (EUR);Veränderung zum Vorjahr (%);Hinweis'

export function surplusYearsCsv(data: SurplusYears, scope: SurplusScope): string {
  const name = scope.kind === 'all' ? 'Alle Objekte' : data.properties.find((p) => p.propertyId === scope.propertyId)?.name ?? ''
  const lines = surplusRows(data, scope).map((r) => {
    if (!r.ok) return [String(r.year), textField(name), '', '', '', '', '', textField(`Nicht berechnet: ${r.error}`)].join(';')
    const note = r.failed.length > 0 ? `Ohne ${r.failed.join(', ')}: nicht berechnet` : ''
    return [
      String(r.year), textField(name), euro(r.sums.incomeCents), euro(r.sums.deductibleCents), euro(r.sums.surplusCents),
      r.change ? euro(r.change.cents) : '', r.change ? percentText(r.change.percentTenths).replace(/ %$/, '').replace(/^\+/, '') : '', textField(note),
    ].join(';')
  })
  return `\ufeff${[SURPLUS_CSV_HEADER, ...lines].join('\r\n')}\r\n`
}

export const surplusCsvFilename = (data: SurplusYears, scope: SurplusScope): string => {
  const name = scope.kind === 'all' ? 'Alle Objekte' : data.properties.find((p) => p.propertyId === scope.propertyId)?.name ?? 'Objekt'
  return `Überschuss je Jahr ${name.replace(/[\\/:*?"<>|]/g, '-')}.csv`
}
