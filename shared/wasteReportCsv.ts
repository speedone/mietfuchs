// Die Datei der Müllmeldung (#964) für eine Tabellenkalkulation, wie die übrigen CSV-Dateien (csv.ts): BOM, Semikolon, CRLF,
// Textfelder gegen Formeln entschärft. Je Einheit eine Zeile mit den Personen als Zahl und dem Vermerk, darunter je Eingang
// seine Summe, am Ende die Summe gesamt. In shared/, weil seit #1144 auch die Seite „Berichte“ sie schreibt.
import { csvField, textField } from './csv.ts'
import { NOT_COUNTED_REASON } from './countWindow.ts'
import { countedMonths, type WasteCell, type WasteGroup, type WasteReport, type WasteRow } from './wasteReport.ts'

const pad = (n: number): string => String(n).padStart(2, '0')

// Durchsicht K5: „keine Bewohner“ statt „ganz leer“, denn ein vermieteter Laden ohne Bewohner ist nicht leer.
// Monate als „MM.JJJJ“, zusammenhängende als Spanne („02.2025 bis 12.2025“), getrennt mit Komma.
export function monthSpans(year: number, months: readonly boolean[]): string {
  const out: string[] = []
  let start = -1
  for (let i = 0; i <= months.length; i++) {
    if (i < months.length && months[i]) { if (start < 0) start = i; continue }
    if (start < 0) continue
    const from = `${pad(start + 1)}.${year}`
    out.push(i - 1 === start ? from : `${from} bis ${pad(i)}.${year}`)
    start = -1
  }
  return out.join(', ')
}

const NOTE_LABELS: Record<Exclude<WasteCell['status'], 'occupied'>, string> = {
  personsMissing: 'Personenzahl fehlt',
  vacant: 'frei',
  self: 'selbst genutzt',
  selfExcluded: 'selbst genutzt, nicht gezählt',
  notDwelling: 'keine Wohnung',
  outside: `nicht gezählt (${NOT_COUNTED_REASON})`,
}

export function rowNote(year: number, row: Pick<WasteRow, 'cells' | 'missingStart'>): string {
  const notes = (Object.keys(NOTE_LABELS) as (keyof typeof NOTE_LABELS)[])
    .map((status) => ({ status, spans: monthSpans(year, row.cells.map((c) => c.status === status)) }))
    .filter((x) => x.spans !== '')
    .map((x) => `${NOTE_LABELS[x.status]}: ${x.spans}`)
  const overlap = monthSpans(year, row.cells.map((c) => c.overlap === true))
  if (overlap !== '') notes.push(`Mietverhältnisse überschneiden sich: ${overlap}`)
  if (row.missingStart) notes.push('Einzugsdatum fehlt')
  return notes.join('; ')
}

// Was eine Summe verfälschen kann, ohne Namen (#1392): `flag` je Monat, sobald es eine Einheit trifft. Auch für das Blatt (wasteReportView.ts)
export function sumIssues(rows: readonly Pick<WasteRow, 'cells' | 'missingStart'>[]): { overlap: boolean[]; personsMissing: boolean[]; missingStart: boolean } {
  const months = (flag: (c: WasteCell) => boolean): boolean[] => Array.from({ length: 12 }, (_, i) => rows.some((row) => { const c = row.cells[i]; return c !== undefined && flag(c) }))
  return { overlap: months((c) => c.overlap === true), personsMissing: months((c) => c.status === 'personsMissing'), missingStart: rows.some((row) => row.missingStart === true) }
}
function sumNotes(year: number, rows: readonly Pick<WasteRow, 'cells' | 'missingStart'>[]): string[] {
  const issues = sumIssues(rows)
  const [overlap, missing] = [monthSpans(year, issues.overlap), monthSpans(year, issues.personsMissing)]
  return [
    ...(overlap !== '' ? [`bei mindestens einer Wohnung überschneiden sich Mietverhältnisse, gezählt sind beide: ${overlap}`] : []),
    ...(missing !== '' ? [`bei mindestens einer vermieteten Wohnung fehlt die Personenzahl, sie zählt 0: ${missing}`] : []),
    ...(issues.missingStart ? ['bei mindestens einem Mietverhältnis fehlt das Einzugsdatum'] : []),
  ]
}

const headOf = (r: WasteReport): string[] => ['Eingang', 'Einheit', ...r.days.map((d) => `${d.slice(5, 7)}.${r.year}`), 'Personenmonate', 'Vermerk']
// `sums` (#1392): nur die Summen, ohne Zeilen der Einheiten; was sie verfälschen kann, steht ohne Namen im Vermerk. Die Spalten bleiben (docs/daten-backup.md). Bei einem
// einzigen Eingang trägt die Summe gesamt seine Anschrift, seine eigene Summe wäre dieselbe Zeile noch einmal.
function linesOf(r: WasteReport, sums: boolean): string[] {
  const lines: string[] = []
  // Ein nicht gezählter Monat bleibt leer, eine 0 läse sich als „niemand“
  const counted = countedMonths(r)
  const cells = (n: readonly number[]): string[] => n.map((x, i) => (counted[i] ? String(x) : ''))
  const outside = monthSpans(r.year, counted.map((c) => !c))
  const only = sums && r.groups.length === 1 ? r.groups[0] : undefined
  const emptyNote = (g: WasteGroup): string[] => { const empty = monthSpans(r.year, g.empty); return empty === '' ? [] : [`keine Bewohner: ${empty}`] }
  for (const g of only ? [] : r.groups) {
    const where = textField(g.address)
    if (!sums) for (const row of g.rows) lines.push([where, textField(row.unitName), ...cells(row.cells.map((c) => c.persons)), String(row.personMonths), csvField(rowNote(r.year, row))].join(';'))
    lines.push([where, 'Summe Eingang', ...cells(g.sums), String(g.personMonths), csvField([...emptyNote(g), ...(sums ? sumNotes(r.year, g.rows) : [])].join('; '))].join(';'))
  }
  const totalNotes = [...(only ? emptyNote(only) : []), ...(sums ? sumNotes(r.year, r.groups.flatMap((g) => g.rows)) : []), ...(outside === '' ? [] : [`${NOTE_LABELS.outside}: ${outside}`])]
  lines.push([only ? textField(only.address) : 'Alle Eingänge', 'Summe gesamt', ...cells(r.sums), r.counted === null ? '' : String(r.personMonths), csvField(totalNotes.join('; '))].join(';'))
  return lines
}

// Mehrere Objekte (#1144) untereinander mit ihren eigenen Summen; jedes ist eine Meldung für sich, deshalb keine Summe über
// alle. Die Spalte `Objekt` steht nur dann und am Ende, damit die Datei eines Objekts bleibt, wie sie war.
export function wasteReportsCsv(parts: readonly { property: string; report: WasteReport }[], several = parts.length > 1, sums = false): string {
  const [first] = parts
  if (!first) return '\ufeff'
  const lines = parts.flatMap((p) => linesOf(p.report, sums).map((l) => (several ? `${l};${textField(p.property)}` : l)))
  return `\ufeff${[[...headOf(first.report), ...(several ? ['Objekt'] : [])].join(';'), ...lines].join('\r\n')}\r\n`
}
export const wasteReportCsv = (r: WasteReport): string => wasteReportsCsv([{ property: '', report: r }], false)
