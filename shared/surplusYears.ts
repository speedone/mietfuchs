// Überschuss je Objekt über die Jahre (#1100, Entwurf docs/superpowers/specs/2026-12-21-auswertungen-design.md):
// die Antwort von `GET /api/tax/overview/years` und daraus die Zeilen der Ansicht und der CSV-Datei. Beide Seiten
// brauchen dieselben Zeilen (Fenster und Datei zeigen dieselbe Veränderung zum Vorjahr), deshalb hier.
//
// **Keine zweite Rechnung**: Jede Zelle ist die Zeile des Objekts in `taxOverview` für das Jahr (server/src/taxOverview.ts),
// die Summe deren `totals`. Hier wird nur ausgewählt und die Differenz zweier gezeigter Zahlen gebildet.
import { fileNamePart } from './exportNames.ts'

// Die drei Zahlen der Anlage V eines Jahres: Einnahmen nach Zeile 32, abziehbare Werbungskosten, Überschuss
// (`surplusReceivedCents`), genau die Felder `incomeCents`, `deductibleCents`, `surplusCents` von `TaxOverviewSums`.
// `rentElsewhereCents` (#1119): Soll der Mieten, die ein anderes Programm führt und die in den Einnahmen fehlen.
export type SurplusSums = { incomeCents: number; deductibleCents: number; surplusCents: number; rentElsewhereCents?: number }
export const SURPLUS_ELSEWHERE = 'Einnahmen unvollständig: Mieten in einem anderen Programm'

// Ein Jahr eines Objekts. Nur Jahre mit Vermietung (`hasRental` der Gesamtsicht) oder mit Fehler stehen da.
export type SurplusCell = { year: number } & ({ ok: true; sums: SurplusSums } | { ok: false; error: string })

export type SurplusProperty = { propertyId: string; name: string; archivedOn?: string; cells: SurplusCell[] }

// Die Summe aller Objekte eines Jahres (`totals` der Gesamtsicht, nur Objekte mit Vermietung); `failed` nennt die
// Objekte, deren Bericht in diesem Jahr scheiterte und die deshalb nicht in der Summe stehen.
export type SurplusTotal = { year: number; sums: SurplusSums; failed: string[] }

// `fromYear` null: kein Mietverhältnis, keine Kostenposition, keine Zahlung im Bestand.
export type SurplusYears = { fromYear: number | null; toYear: number; properties: SurplusProperty[]; totals: SurplusTotal[] }

// Veränderung zum gezeigten Vorjahr: Betrag, und in Zehntelprozent nur, wenn das Vorjahr nicht 0 ist (bezogen auf den
// Betrag des Vorjahres, damit das Vorzeichen die Richtung nennt, auch bei einem Verlust im Vorjahr).
export type SurplusChange = { cents: number; percentTenths: number | null }

export type SurplusRow = { year: number } & (
  | { ok: true; sums: SurplusSums; change: SurplusChange | null; failed: string[] }
  | { ok: false; error: string }
)

export type SurplusScope = { kind: 'property'; propertyId: string } | { kind: 'all' }

// Der Name der CSV-Datei (Integrationsdurchsicht 0.28): wie die übrigen klein mit Bindestrichen,
// `ueberschuss-je-jahr-<Objekt oder alle-Objekte>.csv`. Hier, weil Route und Fenster denselben nennen.
export function surplusCsvFilename(data: SurplusYears, scope: SurplusScope): string {
  const name = scope.kind === 'all' ? 'alle Objekte' : data.properties.find((p) => p.propertyId === scope.propertyId)?.name ?? ''
  return `ueberschuss-je-jahr-${fileNamePart(name, 'objekt')}.csv`
}

export function changeOf(current: number, previous: number): SurplusChange {
  const cents = current - previous
  // Halbe Zehntel vom Nullpunkt weg, in beide Richtungen gleich (`Math.round` allein runde -0,5 zu 0)
  const tenths = (cents * 1000) / Math.abs(previous)
  return { cents, percentTenths: previous === 0 ? null : Math.sign(tenths) * Math.round(Math.abs(tenths)) || 0 }
}

// Die Zeilen in der Reihenfolge der Jahre. Die Veränderung nur gegen das unmittelbar vorige Kalenderjahr, wenn es mit
// Zahlen dasteht; fehlt es (keine Vermietung) oder scheiterte es, bleibt sie leer.
export function surplusRows(data: SurplusYears, scope: SurplusScope): SurplusRow[] {
  const cells: (SurplusCell & { failed?: string[] })[] = scope.kind === 'all'
    ? data.totals.map((t) => ({ year: t.year, ok: true as const, sums: t.sums, failed: t.failed }))
    : data.properties.find((p) => p.propertyId === scope.propertyId)?.cells ?? []
  const byYear = new Map(cells.map((c) => [c.year, c]))
  return cells.map((c): SurplusRow => {
    if (!c.ok) return { year: c.year, ok: false, error: c.error }
    const before = byYear.get(c.year - 1)
    return {
      year: c.year, ok: true, sums: c.sums, failed: c.failed ?? [],
      change: before?.ok ? changeOf(c.sums.surplusCents, before.sums.surplusCents) : null,
    }
  })
}

// „+12,3 %“ bzw. „-4,0 %“; ohne Wert leer.
export function percentText(tenths: number | null): string {
  if (tenths === null) return ''
  const sign = tenths > 0 ? '+' : tenths < 0 ? '-' : ''
  const abs = Math.abs(tenths)
  return `${sign}${Math.floor(abs / 10)},${abs % 10} %`
}

// Der Satz der Ansicht und des Blatts: was die Zahlen sind und was nicht.
export const SURPLUS_NOTE = 'Der Überschuss nach Anlage V, wie ihn die Seite Steuer je Kalenderjahr zeigt: Einnahmen nach Zeile 32 abzüglich der abziehbaren Werbungskosten. ' +
  'Das ist keine Rendite. Kaufpreis und Finanzierung stehen nicht in Mietfuchs und fließen nicht ein; Schuldzinsen nur, soweit Sie sie als Werbungskosten erfasst haben.'
