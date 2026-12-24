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
// In einer Summe mit den Objekten, um die es geht
export const elsewhereText = (names: readonly string[]): string => `${SURPLUS_ELSEWHERE}${names.length > 0 ? ` (${names.join(', ')})` : ''}`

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
  // `elsewhere`: in einer Summe die Objekte, deren Mieten ein anderes Programm führt
  | { ok: true; sums: SurplusSums; change: SurplusChange | null; failed: string[]; elsewhere?: string[] }
  | { ok: false; error: string }
)

// Der Umfang der Datei an der Route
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

// Summen generisch über jeden Schlüssel: Kommt an `SurplusSums` eine wahlfreie Zahl dazu, geht sie in jeder Summe auf. Eine
// wahlfreie Zahl steht nur da, wenn sie nicht 0 ist, wie in der Antwort des Servers.
export function addSurplus(list: readonly SurplusSums[]): SurplusSums {
  const sums: SurplusSums = { incomeCents: 0, deductibleCents: 0, surplusCents: 0 }
  for (const s of list) for (const key of Object.keys(s) as (keyof SurplusSums)[]) {
    const cents = s[key] ?? 0
    if (cents !== 0) sums[key] = (sums[key] ?? 0) + cents
  }
  return sums
}

// Mehrere Objekte je Jahr zusammen (#1144), aus ihren Zellen addiert; über alle Objekte gleich `totals` (Invariante). Ein Jahr,
// in dem sich kein Objekt rechnen ließ, hat keine Beträge statt 0,00.
type YearCell = SurplusCell & { failed?: string[]; elsewhere?: string[] }
function combined(properties: readonly SurplusProperty[]): YearCell[] {
  const years = [...new Set(properties.flatMap((p) => p.cells.map((c) => c.year)))].sort((a, b) => a - b)
  return years.map((year): YearCell => {
    const cells = properties.flatMap((p) => p.cells.filter((c) => c.year === year).map((cell) => ({ name: p.name, cell })))
    const sums = cells.flatMap(({ cell }) => (cell.ok ? [cell.sums] : []))
    if (sums.length === 0) return { year, ok: false, error: cells.flatMap(({ name, cell }) => (cell.ok ? [] : [`${name}: ${cell.error}`])).join(' ') }
    return { year, ok: true, sums: addSurplus(sums), failed: cells.flatMap(({ name, cell }) => (cell.ok ? [] : [name])), elsewhere: cells.flatMap(({ name, cell }) => (cell.ok && cell.sums.rentElsewhereCents ? [name] : [])) }
  })
}

// Die Zeilen in der Reihenfolge der Jahre, für ein Objekt oder die Summe mehrerer. Die Veränderung nur gegen das unmittelbar
// vorige Kalenderjahr, wenn beide mit Zahlen dastehen und keinem ein Objekt fehlt: Sonst wäre das fehlende Objekt die
// Veränderung. Erst danach wird auf Jahre gekürzt, damit das erste gezeigte seine Veränderung behält.
export function surplusRows(properties: readonly SurplusProperty[]): SurplusRow[] {
  const cells: YearCell[] = properties.length > 1 ? combined(properties) : properties[0]?.cells ?? []
  const byYear = new Map(cells.map((c) => [c.year, c]))
  return cells.map((c): SurplusRow => {
    if (!c.ok) return { year: c.year, ok: false, error: c.error }
    const before = byYear.get(c.year - 1)
    const failed = c.failed ?? []
    return { year: c.year, ok: true, sums: c.sums, failed, ...(c.elsewhere?.length ? { elsewhere: c.elsewhere } : {}), change: before?.ok && failed.length === 0 && !before.failed?.length ? changeOf(c.sums.surplusCents, before.sums.surplusCents) : null }
  })
}

// „+12,3 %“ bzw. „-4,0 %“; ohne Wert leer.
export function percentText(tenths: number | null): string {
  if (tenths === null) return ''
  const sign = tenths > 0 ? '+' : tenths < 0 ? '-' : ''
  const abs = Math.abs(tenths)
  return `${sign}${Math.floor(abs / 10)},${abs % 10} %`
}

// Was Mietfuchs mit Schuldzinsen tut (#1209), überall mit denselben Sätzen: Bericht, Seite Steuer und Anleitung.
// Eine eigene Kostenart gibt es nicht; „Nicht umlagefähig“ steht in der Gruppe „Verwaltung & Instandhaltung“ (ANLAGE_V_GROUP
// in server/src/calc.ts). Der Vordruck 2025 hat dafür die Zeile „Schuldzinsen (ohne Tilgungsbeträge)“.
export const LOAN_INTEREST_NOTE = 'Für Schuldzinsen gibt es keine eigene Kostenart: Sie zählen nur mit, wenn Sie sie als „Nicht umlagefähig“ erfassen, ohne die Tilgung. ' +
  'Sie stehen dann in der Gruppe „Verwaltung & Instandhaltung“; in der Anlage V gehören sie in die eigene Zeile für Schuldzinsen. Tragen Sie sie dort ein, ziehen Sie sie von der Summe dieser Gruppe ab, sonst zählen sie doppelt. ' +
  'Ein in den Stammdaten eingetragenes Darlehen zählt hier nicht mit, es ist nur für den Bericht „Rendite und Geldfluss“.'
export const LOAN_INTEREST_SPLIT_NOTE = 'Bewohnen Sie einen Teil selbst, teilt die Steuerübersicht erfasste Zinsen wie andere Kosten: nach Fläche oder nach der Wohnung, die Sie an der Position wählen. ' +
  'Maßgeblich ist aber, wofür Sie das Darlehen verwendet haben.'

// Der Satz der Ansicht und des Blatts: was die Zahlen sind und was nicht.
export const SURPLUS_NOTE = 'Der Überschuss nach Anlage V, wie ihn die Seite Steuer je Kalenderjahr zeigt: Einnahmen nach Zeile 32 abzüglich der abziehbaren Werbungskosten. ' +
  `Das ist keine Rendite: Kaufpreis und Abschreibung fließen nicht ein, und Tilgung gehört nicht hinein. Die Miete im Verhältnis zum Kaufpreis und den Geldfluss zeigt der Bericht „Rendite und Geldfluss“. ${LOAN_INTEREST_NOTE}`
