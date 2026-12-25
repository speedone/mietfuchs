// Mietverhältnisse aus einer Tabelle einlesen (#695, zweite Stufe): planen gegen den Bestand eines Objekts. Tabelle,
// Bestand und Antworten hinein, je Mietverhältnis ein Befund und die Rümpfe zum Anlegen heraus; geschrieben wird hier
// nichts. Die Route plant beim Ausführen in der Schreibschlange neu und vergleicht die Prüfmarke, wie bei den
// Zählerständen (readingImport.ts) und beim Kontoauszug.
//
// Grundsätze:
// - **Ein Mietverhältnis, mehrere Zeilen.** Zeilen mit derselben Wohnung, demselben Mieter und demselben Einzug sind ein
//   Mietverhältnis (Namen ohne Groß und Klein und Satzzeichen verglichen). Jede Zeile nennt, was ab „Gilt ab“ gilt (leer:
//   ab Einzug); eine leere Zelle ändert nichts. So steht eine Staffel der Kaltmiete, der Vorauszahlung oder der Personen
//   untereinander, wie sie in einer Tabelle gewachsen ist. Eine Zeile ohne Einzug gehört zum einzigen Mietverhältnis
//   dieses Mieters in dieser Wohnung in der Datei.
// - **Nie raten.** Die Wohnung gilt nur bei genau einem Namen im Objekt als erkannt, sonst wählt der Vermieter. Zwei Zeilen
//   eines Mietverhältnisses, die sich widersprechen (anderer Auszug, anderer Betrag ab demselben Monat), werden abgelehnt.
//   Ein Betrag mit mehr als zwei Nachkommastellen („1,200“) ist keiner.
// - **Dieselben Prüfungen wie das Formular** (client/src/tenancyModel.ts, `tenancyRequired`, `buildPersonHistory`, Staffeln
//   nur ab einem Monatsersten) und derselbe Wächter beim Speichern (`refusal`, db/repository.ts). Die Überschneidung mit
//   einem anderen Mietverhältnis derselben Wohnung (#204, shared/tenancyOverlap.ts) ist wie im Formular eine Rückfrage.
// - **Angelegt wird nur Neues.** Ein Mietverhältnis, das es mit Wohnung, Mieter und Einzug schon gibt, wird nie geändert:
//   genau gleich übersprungen, sonst abgelehnt mit dem Unterschied. Änderungen gehören ins Formular, wo der Vermieter
//   sieht, was er überschreibt.
// - **Abgeschlossene Zeiträume bleiben unberührt**: Bestünde das Mietverhältnis in einem abgeschlossenen Zeitraum, wird
//   es abgelehnt; die Abrechnung dort bliebe sonst nicht, wie sie zugestellt wurde.
// - **Eine abgelehnte Zeile nimmt ihr Mietverhältnis mit**: Ohne sie wäre es ein anderes als in der Tabelle.

import crypto from 'node:crypto'
import { germanDate } from '../../../shared/law/register.ts'
import { parseNumberDe } from '../../../shared/numbers.ts'
import { amountChoices, amountStyleOf } from './cellValues.ts'
import { overlapsOf } from '../../../shared/tenancyOverlap.ts'
import { isNonResidential, kindAt, type KindUnit } from '../../../shared/unitKind.ts'
import type {
  PersonEntry, PrepaymentEntry, TableImportChoice, Tenancy, TenancyImportDecisions, TenancyImportEntry, TenancyImportPreview, TenancyImportSummary,
} from '../../../shared/types.ts'
import type { CsvTable } from './csv.ts'
import { columnsOf as columnsOfNames, loose, parseDay, type ColumnsOf } from './tableText.ts'

export const TENANCY_COLUMNS = ['Wohnung', 'Mieter', 'Einzug', 'Auszug', 'Personen', 'Kaltmiete', 'Vorauszahlung', 'Gilt ab'] as const
// Zwei Zeilen: der Einzug, und ab Januar eine höhere Vorauszahlung. So zeigt die Vorlage, wie eine Staffel aussieht.
export const TENANCY_TEMPLATE: readonly (readonly string[])[] = [
  TENANCY_COLUMNS,
  ['EG links', 'Familie Müller', '01.03.2024', '', '2', '650,00', '180,00', ''],
  ['EG links', 'Familie Müller', '01.03.2024', '', '', '', '200,00', '01.01.2025'],
]
type Column = 'unit' | 'name' | 'start' | 'end' | 'persons' | 'rent' | 'prepayment' | 'from'
const COLUMN_NAMES: Record<Column, readonly string[]> = {
  unit: ['wohnung', 'einheit', 'whg', 'mietobjekt'],
  name: ['mieter', 'mieterin', 'name', 'mietername', 'namedesmieters'],
  start: ['einzug', 'mietbeginn', 'beginn', 'einzugsdatum'],
  end: ['auszug', 'mietende', 'ende', 'auszugsdatum'],
  persons: ['personen', 'personenzahl', 'anzahlpersonen', 'bewohner'],
  rent: ['kaltmiete', 'nettokaltmiete', 'grundmiete'],
  prepayment: ['vorauszahlung', 'nebenkostenvorauszahlung', 'nkvorauszahlung', 'betriebskostenvorauszahlung', 'nebenkosten'],
  from: ['giltab', 'gueltigab', 'ab', 'abdatum'],
}
const COLUMN_WHAT: Record<Column, string> = {
  unit: 'die Wohnung', name: 'den Mieter', start: 'den Einzug', end: 'den Auszug', persons: 'die Personenzahl', rent: 'die Kaltmiete',
  prepayment: 'die Vorauszahlung', from: 'den Tag, ab dem die Angaben gelten',
}
const columnsOf = (header: readonly string[]): ColumnsOf<Column> => columnsOfNames(header, COLUMN_NAMES)
const enough = (c: ColumnsOf<Column>['found']): boolean => c.unit !== undefined && c.name !== undefined && c.start !== undefined

const COLUMN_LIST = TENANCY_COLUMNS.join(', ')
const HEADER_HELP = `Die erste Zeile der Tabelle nennt die Spalten: ${COLUMN_LIST}. Eine Vorlage laden Sie im Fenster „Mietverhältnisse einlesen“ herunter.`

// Was der Tabelle als Ganzes fehlt, als Satz; `null`, wenn die Spalten reichen.
export function tenancyTableProblem(table: CsvTable): string | null {
  const { found, twice } = columnsOf(table.header)
  const [dup] = twice
  if (dup) return `Die Spalten „${dup.first}“ und „${dup.second}“ nennen beide ${COLUMN_WHAT[dup.column]}. Bitte lassen Sie nur eine davon in der Tabelle, sonst wüsste Mietfuchs nicht, welche gilt.`
  if (!enough(found)) {
    const below = table.rows.slice(0, 20).find((r) => enough(columnsOf(r.cells).found))
    if (below) return `Die Spaltennamen stehen in Zeile ${below.line}. Die erste Zeile der Tabelle muss die Spaltennamen tragen; bitte löschen Sie die Zeilen darüber.`
    if (Object.keys(found).length === 0) return `In der ersten Zeile stehen keine Spaltennamen. ${HEADER_HELP}`
  }
  if (found.unit === undefined) return `Der Tabelle fehlt die Spalte „Wohnung“. ${HEADER_HELP}`
  if (found.name === undefined) return `Der Tabelle fehlt die Spalte „Mieter“. ${HEADER_HELP}`
  if (found.start === undefined) return `Der Tabelle fehlt die Spalte „Einzug“. ${HEADER_HELP}`
  if (table.rows.length === 0) return 'Die Tabelle enthält nur die Kopfzeile und keine Mietverhältnisse.'
  return null
}

// Ein Betrag in Euro, deutsch oder technisch geschrieben (derselbe Leser wie die Formulare, `parseNumberDe`), mit oder
// ohne „€“ bzw. „EUR“. Mehr als zwei Stellen nach dem Trennzeichen sind keine Cent: „1,200“ wäre in deutscher
// Schreibweise 1,20 €, in technischer 1.200 €; abgelehnt statt geraten. „1.200“ ist eindeutig 1.200 €.
export function parseEuroCell(raw: string): { cents: number } | { problem: string } {
  const text = raw.trim().replace(/\s*(€|eur|euro)$/i, '').replace(/^(€|eur)\s*/i, '')
  const tail = /[.,](\d+)$/.exec(text)
  const n = parseNumberDe(text)
  if (n === null || !Number.isFinite(n)) return { problem: `„${raw.trim()}“ ist kein Betrag. Bitte schreiben Sie ihn als Zahl, zum Beispiel 650,00.` }
  if (n < 0) return { problem: `„${raw.trim()}“ ist negativ; ein Betrag je Monat ist 0 oder mehr.` }
  const thousands = tail !== null && tail[1]?.length === 3 && /^\d{1,3}(\.\d{3})+$/.test(text)
  if (tail !== null && (tail[1]?.length ?? 0) > 2 && !thousands) {
    return { problem: `„${raw.trim()}“ hat mehr als zwei Stellen nach dem Komma und ist so kein Betrag in Euro. Bitte schreiben Sie ihn mit Cent, zum Beispiel 1.200,00 oder 1,20.` }
  }
  return { cents: Math.round(n * 100) }
}

// „Gilt ab“: ein Tag (wie `parseDay`) oder ein Monat (03.2025, 3/2025, 2025-03), der dann ab seinem Ersten gilt.
export function parseFrom(raw: string): { day: string; monthOnly?: true } | { problem: string } {
  const text = raw.trim()
  const german = /^(\d{1,2})[./](\d{4})$/.exec(text)
  const iso = /^(\d{4})-(\d{2})$/.exec(text)
  const parts = german ? [german[2], german[1]] : iso ? [iso[1], iso[2]] : null
  if (parts) {
    const month = Number(parts[1])
    if (month < 1 || month > 12) return { problem: `„${text}“ ist kein Monat. Bitte schreiben Sie ihn als 03.2025 oder als Tag, etwa 01.03.2025.` }
    const day = parseDay(`${parts[0]}-${String(month).padStart(2, '0')}-01`)
    return 'problem' in day ? day : { day: day.day, monthOnly: true }
  }
  return parseDay(text)
}

const monthOf = (day: string): string => day.slice(0, 7)
const monthText = (month: string): string => `${month.slice(5, 7)}.${month.slice(0, 4)}`

export type TenancyImportStock = {
  // Art und Wohnung eines Zimmers (#880): Ohne Wohnzweck am Einzug ist die Personenzahl keine Pflicht.
  units: readonly ({ id: string; name: string } & KindUnit)[]
  tenancies: readonly Pick<Tenancy, 'id' | 'unitId' | 'tenantName' | 'start' | 'end' | 'personHistory' | 'baseRents' | 'prepayments'>[]
}
export type TenancyImportChecks = {
  // Die Bezeichnung des ersten abgeschlossenen Zeitraums, den das Mietverhältnis berührt, sonst `null`.
  closedAt: (span: { start: string; end: string | null }) => string | null
  // Ebenso die Heizperiode einer abgeschlossenen getrennten Heizkostenabrechnung einer Anlage, die die Wohnung versorgt.
  heatingClosedAt: (unitId: string, span: { start: string; end: string | null }) => string | null
  // Der Name der Anlage, die die Heizkosten der Wohnung mit eigener Heizvorauszahlung abrechnet (`separateHeatingPlant`
  // in shared/heatingPeriod.ts) und deren getrennte Abrechnung die Spanne des Mietverhältnisses berührt, sonst `null`;
  // nur für den Hinweis (Integrationsdurchsicht 0.21 K4, Durchsicht K-b).
  separateHeatingAt: (unitId: string, span: { start: string; end: string | null }) => string | null
  // Was der Wächter beim Speichern ablehnte (db/repository.ts, `tenancyRefusal`), als Satz; sonst `null`.
  refusal: (body: TenancyWrite) => Promise<string | null>
}
// Der Rumpf wie das Formular der Stammdaten ihn schickt (client/src/pages/Stammdaten.tsx).
export type TenancyWrite = {
  unitId: string
  tenantName: string
  start: string
  end: string | null
  persons: number
  personHistory: PersonEntry[]
  baseRents: PrepaymentEntry[]
  prepayments: PrepaymentEntry[]
}
export type TenancyImportPlan = Omit<TenancyImportPreview, 'token'> & { writes: TenancyWrite[] }

export const NO_TENANCY_DECISIONS: TenancyImportDecisions = { units: {}, confirmed: [] }

const linesText = (lines: readonly number[]): string =>
  lines.length === 1 ? `Zeile ${lines[0]}` : `Zeilen ${lines.slice(0, -1).join(', ')} und ${lines[lines.length - 1]}`

type Row = { line: number; problem?: string; unit: string; name: string; start: string; end: string; persons: string; rent: string; prepayment: string; from: string }
type Group = { unit: string; name: string; startText: string; start: string; rows: Row[]; problems: string[] }

// Die Staffel aus den Zeilen: je Monat (bzw. Tag) ein Wert; derselbe Wert zweimal ist kein Widerspruch, ein anderer schon.
function scheduleOf<T>(
  entries: { line: number; at: string; value: T }[], same: (a: T, b: T) => boolean, what: (at: string) => string, problems: string[],
): { at: string; value: T }[] {
  const byAt = new Map<string, { line: number; value: T }>()
  for (const e of entries) {
    const seen = byAt.get(e.at)
    if (!seen) byAt.set(e.at, { line: e.line, value: e.value })
    else if (!same(seen.value, e.value)) problems.push(`Zeilen ${seen.line} und ${e.line} nennen ${what(e.at)}. Bitte berichtigen Sie die Tabelle.`)
  }
  return [...byAt.entries()].map(([at, v]) => ({ at, value: v.value })).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
}

// Könnte die abgelehnte Zeile zu diesem Mietverhältnis gehören? Jede Angabe, die sie nennt (Wohnung, Mieter, lesbarer
// Einzug), muss passen; was fehlt oder unlesbar ist, schließt nichts aus.
function mayBelong(row: Row, group: Group): boolean {
  if (row.unit !== '' && loose(row.unit) !== loose(group.unit)) return false
  if (row.name !== '' && loose(row.name) !== loose(group.name)) return false
  if (row.start === '') return true
  const parsed = parseDay(row.start)
  return 'problem' in parsed || parsed.day === group.start
}

const sameSchedule = (a: readonly PrepaymentEntry[], b: readonly PrepaymentEntry[]): boolean => {
  const sorted = (x: readonly PrepaymentEntry[]) => x.map((e) => `${e.from}=${e.monthlyCents}`).sort().join('|')
  return sorted(a) === sorted(b)
}
const samePersons = (a: readonly PersonEntry[], b: readonly PersonEntry[]): boolean => {
  const sorted = (x: readonly PersonEntry[]) => x.map((e) => `${e.from}=${e.persons}`).sort().join('|')
  return sorted(a) === sorted(b)
}

export async function planTenancyImport(
  table: CsvTable, stock: TenancyImportStock, decisions: TenancyImportDecisions, checks: TenancyImportChecks,
): Promise<TenancyImportPlan> {
  const columns = columnsOf(table.header).found
  const cell = (cells: readonly string[], column: Column): string => {
    const at = columns[column]
    return at === undefined ? '' : cells[at] ?? ''
  }
  // Trägt jeder Betrag drei Stellen, kann „850.000“ auch 850 € heißen (#1018)
  const amounts = amountStyleOf(table.rows.flatMap((r) => [cell(r.cells, 'rent'), cell(r.cells, 'prepayment')]))
  const unsure = amounts.asks || amounts.style === 'cents'
  const unitIds = new Set(stock.units.map((u) => u.id))
  const unitName = new Map(stock.units.map((u) => [u.id, u.name]))
  const confirmed = new Set(decisions.confirmed)
  const entries: TenancyImportEntry[] = []
  // Eine abgelehnte Zeile, die zu einem Mietverhältnis der Datei gehören könnte, nimmt es mit (Durchsicht 2, M2):
  // Fehlte sie still, stünde eine Staffel ohne ihre Stufe da. Welche es sein könnten, entscheidet erst Schritt 2.
  const strays: Row[] = []
  const rejectRow = (r: Row, reason: string) => {
    entries.push({ lines: [r.line], unitText: r.unit, tenantName: r.name, startText: r.start, status: 'rejected', message: `Zeile ${r.line}: ${reason}` })
    strays.push(r)
  }

  // Schritt 1: Zeilen lesen und zu Mietverhältnissen gruppieren. Erst die Zeilen mit Einzug, dann die ohne.
  const groups = new Map<string, Group>()
  const withoutStart: Row[] = []
  for (const { line, cells } of table.rows) {
    const row: Row = {
      line, unit: cell(cells, 'unit'), name: cell(cells, 'name'), start: cell(cells, 'start'), end: cell(cells, 'end'),
      persons: cell(cells, 'persons'), rent: cell(cells, 'rent'), prepayment: cell(cells, 'prepayment'), from: cell(cells, 'from'),
    }
    // Verrutscht: Die Zeile gehört weiter zu ihrem Mietverhältnis und nimmt es mit, statt still zu fehlen.
    if (cells.slice(table.header.length).some((c) => c !== '')) {
      row.problem = 'Die Zeile hat mehr Spalten als die Kopfzeile; steht ein Komma in einem Betrag, setzen Sie den Wert in Anführungszeichen oder speichern Sie die Tabelle mit Semikolon.'
    }
    if (row.unit === '') { rejectRow(row, 'Die Wohnung fehlt.'); continue }
    if (row.name === '') { rejectRow(row, 'Der Name des Mieters fehlt.'); continue }
    if (row.start === '') { withoutStart.push(row); continue }
    const parsed = parseDay(row.start)
    if ('problem' in parsed) { rejectRow(row, `Der Einzug: ${parsed.problem}`); continue }
    const key = `${loose(row.unit)}|${loose(row.name)}|${parsed.day}`
    const group = groups.get(key)
    if (group) group.rows.push(row)
    else groups.set(key, { unit: row.unit, name: row.name, startText: row.start, start: parsed.day, rows: [row], problems: [] })
  }
  for (const row of withoutStart) {
    const same = [...groups.values()].filter((g) => loose(g.unit) === loose(row.unit) && loose(g.name) === loose(row.name))
    const [only, ...more] = same
    if (!only) { rejectRow(row, 'Der Einzug fehlt. Bitte tragen Sie ihn in jede Zeile ein, mindestens in die erste des Mietverhältnisses.'); continue }
    if (more.length > 0) {
      rejectRow(row, `Der Einzug fehlt, und „${row.name}“ hat in „${row.unit}“ mehrere Mietverhältnisse in der Tabelle. Bitte tragen Sie den Einzug ein, damit klar ist, zu welchem die Zeile gehört.`)
      continue
    }
    only.rows.push(row)
  }

  // Schritt 2: je Mietverhältnis die Angaben lesen und prüfen.
  // `personsMissing`: keine Personenzahl zum Einzug. Ob das ein Befund ist, entscheidet die Art der Einheit (#880), also
  // erst Schritt 4, wenn die Einheit feststeht.
  type Read = { group: Group; entry: TenancyImportEntry; write?: TenancyWrite; personsMissing?: boolean }
  const read: Read[] = []
  for (const group of groups.values()) {
    group.rows.sort((a, b) => a.line - b.line)
    const lines = group.rows.map((r) => r.line)
    const entry: TenancyImportEntry = { lines, unitText: group.unit, tenantName: group.name, startText: group.startText, status: 'rejected' }
    const problems: string[] = []
    const at = (line: number, text: string) => problems.push(`Zeile ${line}: ${text}`)
    const start = group.start
    for (const stray of strays) {
      if (mayBelong(stray, group)) problems.push(`Zeile ${stray.line} könnte zu diesem Mietverhältnis gehören und ist abgelehnt; bitte berichtigen Sie sie, dann wird es angelegt.`)
    }
    // Auszug: in irgendeiner Zeile, in jeder gleich.
    let end: string | null = null
    let endLine = 0
    for (const r of group.rows) {
      if (r.end === '') continue
      const parsed = parseDay(r.end)
      if ('problem' in parsed) { at(r.line, `Der Auszug: ${parsed.problem}`); continue }
      if (end === null) { end = parsed.day; endLine = r.line }
      else if (end !== parsed.day) at(r.line, `Zeile ${r.line} nennt den Auszug ${germanDate(parsed.day)}, Zeile ${endLine} den ${germanDate(end)}. Bitte berichtigen Sie die Tabelle.`)
    }
    if (end !== null && end < start) at(endLine, `Der Auszug (${germanDate(end)}) liegt vor dem Einzug (${germanDate(start)}). Bitte prüfen Sie beide Daten.`)
    const persons: { line: number; at: string; value: number }[] = []
    const rents: { line: number; at: string; value: number }[] = []
    const prepayments: { line: number; at: string; value: number }[] = []
    for (const r of group.rows) {
      if (r.problem !== undefined) { at(r.line, r.problem); continue }
      let fromDay = start
      let monthOnly = false
      if (r.from !== '') {
        const parsed = parseFrom(r.from)
        if ('problem' in parsed) { at(r.line, `„Gilt ab“: ${parsed.problem}`); continue }
        fromDay = parsed.day
        monthOnly = parsed.monthOnly === true
        if (monthOf(fromDay) < monthOf(start) || (!monthOnly && fromDay < start)) {
          at(r.line, `„Gilt ab“ (${r.from.trim()}) liegt vor dem Einzug (${germanDate(start)}). Bitte prüfen Sie beide Daten.`)
          continue
        }
        if (end !== null && fromDay > end) {
          at(r.line, `„Gilt ab“ (${r.from.trim()}) liegt nach dem Auszug (${germanDate(end)}). Bitte prüfen Sie beide Daten.`)
          continue
        }
      }
      if (r.persons !== '') {
        if (!/^\d+$/.test(r.persons.trim())) at(r.line, `„${r.persons.trim()}“ ist keine Personenzahl. Personen bitte als ganze Zahl ab 0 angeben; 0 für Garage, Stellplatz oder Lager.`)
        // Nur ein Monat genannt: Die Personen gelten ab dem Ersten, beim Monat des Einzugs ab dem Einzug.
        else persons.push({ line: r.line, at: fromDay < start ? start : fromDay, value: Number(r.persons.trim()) })
      }
      const money = (text: string, label: string, into: typeof rents) => {
        if (text === '') return
        const parsed = parseEuroCell(text)
        if (unsure && 'cents' in parsed) {
          at(r.line, `${label}: „${text.trim()}“ kann ${amountChoices(text).map((c) => c.label).join(' oder ')} heißen. Bitte schreiben Sie den Betrag mit Cent, zum Beispiel 850,00.`)
          return
        }
        if ('problem' in parsed) { at(r.line, `${label}: ${parsed.problem}`); return }
        // Eine Staffel gilt ab einem Monatsersten, wie im Formular; nur der Einzug selbst darf mitten im Monat liegen.
        if (fromDay !== start && !monthOnly && !fromDay.endsWith('-01')) {
          at(r.line, `Kaltmiete und Vorauszahlung gelten ab einem Monatsersten. Bitte schreiben Sie in „Gilt ab“ den Ersten des Monats (${germanDate(`${monthOf(fromDay)}-01`)}) oder nur den Monat (${monthText(monthOf(fromDay))}).`)
          return
        }
        into.push({ line: r.line, at: monthOf(fromDay), value: parsed.cents })
      }
      money(r.rent, 'Kaltmiete', rents)
      money(r.prepayment, 'Vorauszahlung', prepayments)
    }
    const conflicts: string[] = []
    const personHistory = scheduleOf(persons, (a, b) => a === b, (d) => `ab ${germanDate(d)} verschiedene Personenzahlen`, conflicts)
      .map((e) => ({ from: e.at, persons: e.value }))
    const baseRents = scheduleOf(rents, (a, b) => a === b, (m) => `ab ${monthText(m)} verschiedene Kaltmieten`, conflicts)
      .map((e) => ({ from: e.at, monthlyCents: e.value }))
    const prepaymentList = scheduleOf(prepayments, (a, b) => a === b, (m) => `ab ${monthText(m)} verschiedene Vorauszahlungen`, conflicts)
      .map((e) => ({ from: e.at, monthlyCents: e.value }))
    problems.push(...conflicts)
    const personsMissing = problems.length === 0 && personHistory[0]?.from !== start
    Object.assign(entry, { start, end, personHistory, baseRents, prepayments: prepaymentList })
    if (problems.length > 0) {
      entry.message = problems.join(' ')
      read.push({ group, entry })
      continue
    }
    read.push({
      group, entry, personsMissing,
      write: { unitId: '', tenantName: group.name, start, end, persons: personHistory[personHistory.length - 1]?.persons ?? 0, personHistory, baseRents, prepayments: prepaymentList },
    })
  }

  // Schritt 3: die Wohnung. Nur ein Name des Objekts gilt; sonst eine Wahl je Wohnung der Tabelle.
  const choices = new Map<string, TableImportChoice>()
  for (const r of read) {
    if (!r.write) continue
    const text = r.group.unit
    const key = loose(text)
    const matches = stock.units.filter((u) => loose(u.name) === key)
    const [only, ...more] = matches
    if (only && more.length === 0) { r.write.unitId = only.id; continue }
    const known = choices.get(key)
    if (known) known.lines.push(...r.entry.lines)
    else {
      choices.set(key, {
        key, text,
        reason: matches.length > 1 ? `Mehrere Wohnungen heißen „${text}“.` : `Eine Wohnung „${text}“ gibt es in diesem Objekt nicht.`,
        candidates: (matches.length > 0 ? matches : stock.units).map((u) => u.id),
        lines: [...r.entry.lines],
      })
    }
    const answer = decisions.units[key]
    if (answer === '') { r.entry.status = 'skipped'; r.write = undefined; continue }
    if (answer !== undefined && unitIds.has(answer)) { r.write.unitId = answer; continue }
    r.entry.status = 'choose'
    r.entry.choiceKey = key
    r.write = undefined
  }

  // Schritt 4: schon da, abgeschlossen, Wächter. Was bleibt, ist neu (Rückfragen danach).
  for (const r of read) {
    const w = r.write
    if (!w) continue
    r.entry.unitId = w.unitId
    const reject = (reason: string) => {
      r.entry.status = 'rejected'
      r.entry.message = `${linesText(r.entry.lines)}: ${reason}`
      r.write = undefined
    }
    // #880: Fehlt die Personenzahl zum Einzug, gilt bei einer Einheit ohne Wohnzweck (Art am Einzug, wie im Formular,
    // `tenancyRequired`) 0, wie vorher die Eingabe 0; sonst bleibt es ein Befund wie bisher.
    if (r.personsMissing) {
      const unit = stock.units.find((u) => u.id === w.unitId)
      const parent = unit?.parentUnitId ? stock.units.find((u) => u.id === unit.parentUnitId) : undefined
      if (!unit || !isNonResidential(kindAt(unit, w.start, parent))) {
        r.entry.status = 'rejected'
        r.entry.message = `Zeile ${r.entry.lines[0] ?? 0}: Die Personenzahl zum Einzug fehlt. Personen bitte als ganze Zahl ab 0 angeben; 0 für Garage, Stellplatz oder Lager.`
        r.write = undefined
        continue
      }
      w.personHistory = [{ from: w.start, persons: 0 }, ...w.personHistory]
      w.persons = w.personHistory[w.personHistory.length - 1]?.persons ?? 0
      r.entry.personHistory = w.personHistory
    }
    const existing = stock.tenancies.find((t) => t.unitId === w.unitId && loose(t.tenantName) === loose(w.tenantName) && t.start === w.start)
    if (existing) {
      const differs = [
        (existing.end ?? null) !== w.end ? 'Auszug' : '',
        !samePersons(existing.personHistory, w.personHistory) ? 'Personen' : '',
        !sameSchedule(existing.baseRents, w.baseRents) ? 'Kaltmiete' : '',
        !sameSchedule(existing.prepayments, w.prepayments) ? 'Vorauszahlung' : '',
      ].filter((d) => d !== '')
      if (differs.length === 0) {
        r.entry.status = 'duplicate'
        r.entry.message = 'Dieses Mietverhältnis ist schon genau so erfasst.'
        r.write = undefined
        continue
      }
      reject(`Das Mietverhältnis „${existing.tenantName}“ in „${unitName.get(w.unitId) ?? ''}“ ab ${germanDate(w.start)} gibt es schon; die Tabelle weicht ab bei: ${differs.join(', ')}. Eingelesen wird nur Neues. Ändern Sie es in den Stammdaten unter „Mietverhältnisse“.`)
      continue
    }
    const closed = checks.closedAt({ start: w.start, end: w.end })
    if (closed !== null) {
      reject(`Das Mietverhältnis bestünde im abgeschlossenen Zeitraum ${closed}; daran ändert das Einlesen nichts. Öffnen Sie die Abrechnung wieder, wenn es dorthin gehört.`)
      continue
    }
    const heatingClosed = checks.heatingClosedAt(w.unitId, { start: w.start, end: w.end })
    if (heatingClosed !== null) {
      reject(`Das Mietverhältnis bestünde in der abgeschlossenen Heizkostenabrechnung ${heatingClosed}; daran ändert das Einlesen nichts. Öffnen Sie die Heizkostenabrechnung wieder, wenn es dorthin gehört.`)
      continue
    }
    const refused = await checks.refusal(w)
    if (refused !== null) { reject(refused); continue }
    r.entry.status = 'new'
  }

  // Schritt 5: Überschneidung mit einem Mietverhältnis derselben Wohnung, im Bestand oder unter den neuen der Datei.
  const fresh = read.flatMap((r) => (r.write ? [{ id: `zeile-${r.entry.lines[0]}`, unitId: r.write.unitId, tenantName: r.write.tenantName, start: r.write.start, end: r.write.end }] : []))
  for (const r of read) {
    const w = r.write
    if (!w) continue
    const others = [...stock.tenancies.map((t) => ({ id: t.id, unitId: t.unitId, tenantName: t.tenantName, start: t.start, end: t.end })), ...fresh]
    const found = overlapsOf({ id: `zeile-${r.entry.lines[0]}`, unitId: w.unitId, start: w.start, end: w.end }, others)
    if (found.length === 0) continue
    const parts = found.map((o) => `„${o.other.tenantName}“ ${o.to === null ? `ab dem ${germanDate(o.from)}` : `vom ${germanDate(o.from)} bis ${germanDate(o.to)}`}`)
    r.entry.status = 'question'
    r.entry.message = `Dieses Mietverhältnis überschneidet sich in derselben Wohnung mit ${parts.join(' und ')}. Für diese Zeit trügen beide Mieter die Betriebskosten der Wohnung voll, und die Abrechnung meldet es als Fehler. Ist ein Datum vertippt, berichtigen Sie bitte die Tabelle.`
    r.entry.confirmed = confirmed.has(r.entry.lines[0] ?? 0)
  }

  // Hinweis, kein Befund: Die Tabelle kennt nur eine Vorauszahlung. Rechnet die Anlage der Wohnung die Heizkosten mit
  // eigener Heizvorauszahlung ab, steckt sie meist darin; das Formular fragt sie eigens ab, das Einlesen nicht.
  for (const r of read) {
    const w = r.write
    if (!w || !(r.entry.status === 'new' || r.entry.status === 'question') || !w.prepayments.some((p) => p.monthlyCents > 0)) continue
    const plant = checks.separateHeatingAt(w.unitId, { start: w.start, end: w.end })
    if (plant === null) continue
    r.entry.note = `Die Heizkosten dieser Wohnung rechnet die Heizanlage „${plant}“ mit eigener Heizvorauszahlung ab. Die Vorauszahlung der Tabelle wird als NK-Vorauszahlung angelegt. Ist die Heizvorauszahlung darin enthalten, tragen Sie sie nach dem Einlesen in den Stammdaten unter „Mietverhältnisse“ in der Staffel „Heizvorauszahlung je Monat“ ein und senken Sie die NK-Vorauszahlung um denselben Betrag.`
  }

  for (const r of read) entries.push(r.entry)
  entries.sort((a, b) => (a.lines[0] ?? 0) - (b.lines[0] ?? 0))
  const writes = read.flatMap((r) => (r.write && (r.entry.status === 'new' || (r.entry.status === 'question' && r.entry.confirmed === true)) ? [r.write] : []))
  const count = (s: TenancyImportEntry['status']) => entries.filter((e) => e.status === s).length
  const summary: TenancyImportSummary = {
    total: entries.length,
    write: writes.length,
    unconfirmed: entries.filter((e) => e.status === 'question' && e.confirmed !== true).length,
    open: count('choose'),
    skipped: count('skipped'),
    duplicates: count('duplicate'),
    rejected: count('rejected'),
  }
  return {
    entries,
    choices: [...choices.values()],
    units: stock.units.map((u) => ({ id: u.id, label: u.name })),
    rows: table.rows.length,
    summary,
    // Angelegt wird erst, wenn jede Wohnung beantwortet ist und etwas anzulegen bleibt.
    ready: summary.open === 0 && writes.length > 0,
    writes,
  }
}

// Die Prüfmarke eines Plans: SHA-256 über Einträge, Rümpfe und Antworten. Was die Vorschau gezeigt hat, wird angelegt,
// oder nichts.
export function tenancyImportToken(plan: TenancyImportPlan, decisions: TenancyImportDecisions): string {
  const json = JSON.stringify({
    entries: plan.entries, writes: plan.writes,
    units: Object.entries(decisions.units).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    confirmed: [...decisions.confirmed].sort((a, b) => a - b),
  })
  return crypto.createHash('sha256').update(json, 'utf8').digest('hex')
}

// Die Antworten des Browsers, als JSON-Text im Feld `decisions` (multipart). Fehlt das Feld, gibt es keine; ist es
// nicht lesbar, `null`.
export function tenancyDecisionsOf(raw: unknown): TenancyImportDecisions | null {
  if (raw === undefined || raw === '') return NO_TENANCY_DECISIONS
  let value: unknown
  try {
    value = typeof raw === 'string' ? JSON.parse(raw) : raw
  } catch {
    return null
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null
  const units: unknown = Reflect.get(value, 'units') ?? {}
  const confirmed: unknown = Reflect.get(value, 'confirmed') ?? []
  if (units === null || typeof units !== 'object' || Array.isArray(units) || !Array.isArray(confirmed)) return null
  const entries = Object.entries(units)
  if (entries.length > 10000 || confirmed.length > 10000) return null
  const out: TenancyImportDecisions = { units: {}, confirmed: [] }
  for (const [key, id] of entries) {
    if (typeof id !== 'string') return null
    out.units[key] = id
  }
  for (const line of confirmed as unknown[]) {
    if (typeof line !== 'number' || !Number.isInteger(line)) return null
    out.confirmed.push(line)
  }
  return out
}

// Der Satz im Verlauf und in der Mitteilung.
export const tenancyImportTitle = (n: number): string =>
  `${n.toLocaleString('de-DE')} ${n === 1 ? 'Mietverhältnis' : 'Mietverhältnisse'} aus einer Tabelle eingelesen`
