// Kosten aus einer Tabelle einlesen (#1024): planen gegen den Bestand eines Objekts. Tabelle, Bestand und Antworten hinein, je
// Zeile ein Befund und die Rümpfe zum Anlegen heraus; geschrieben wird hier nichts. Die Route plant beim Ausführen in der
// Schreibschlange neu und vergleicht die Prüfmarke, wie bei den Dienstleistern (contractorImport.ts).
//
// Grundsätze:
// - **Sicheres erkennt Mietfuchs, Unsicheres fragt es.** Eine Kostenart gilt nur mit ihrem genauen Namen, alles andere ist eine
//   Rückfrage je Angabe, für alle Zeilen damit auf einmal. Ebenso ein unklarer Zeitraum, Daten wie „03/04/2025“ und eine Tabelle,
//   in der Ausgaben mit Minus stehen. Ein Vorschlag wird genannt, nie genommen.
// - **Zeitraum und Rechnungsdatum sind zweierlei.** Fehlt der Zeitraum, fragt Mietfuchs; das Rechnungsdatum gilt nur auf Wahl.
// - **Dieselben Prüfungen wie das Formular**: Rumpf aus `costItemBody`, Wächter beim Speichern (`previewCostItem` in
//   db/repository.ts), Dubletten aus `sameCostCandidates`, Schlüssel wie bei der Belegbuchung (`aiPositionDefaults`). Eine kalte
//   Rechnung über zwei Zeiträume wird nach Tagen geteilt, eine Heizrechnung nie.
// - **Angelegt wird nur Neues**, nichts in einem abgeschlossenen Zeitraum. Dieselbe Tabelle zweimal ergibt nichts Neues.
import { compareText } from '../../../shared/apportion.ts'
import { aiPositionDefaults } from '../../../shared/assessment.ts'
import { CATEGORIES, matchCategory, unclearCostText } from '../../../shared/categories.ts'
import { costItemBody, euro, type CostItemBody } from '../../../shared/costItem.ts'
import {
  COST_IMPORT_COLUMNS, type CostImportColumn, type CostImportDecisions, type CostImportPreview, type CostImportQuestion, type CostImportRow,
} from '../../../shared/costImport.ts'
import { SKIP_VALUE } from '../../../shared/tableImport.ts'
import { sameCostCandidates, separateService } from '../../../shared/duplicates.ts'
import { HEATING_CATEGORY } from '../../../shared/heating.ts'
import { suggestLabor35aKind } from '../../../shared/labor35a.ts'
import { germanDate } from '../../../shared/law/register.ts'
import { formatDayRange, nextPeriod, parsePeriodKey, paymentYear, periodContaining, periodContext, periodLabel, periodOfKey, periodsBetween, spansTwoYears, isCalendarRules, periodStartingIn, previousPeriod } from '../../../shared/period.ts'
import type { BillingPeriod, CostItem, PeriodKey, PeriodRules, Property, PropertyKind, Unit } from '../../../shared/types.ts'
import { andList } from '../../../shared/wording.ts'
import { lineDraft } from '../assessment.ts'
import { amountChoices, amountStyleOf, chosenStyle, dateOrderOf, readAmount, readDay, readPeriod, type DateOrder } from './cellValues.ts'
import { aboveNotice, cellText, filledCells, headerKey, headerTests, layoutOf, quotedList, unreadNotices } from './columns.ts'
import type { CsvOptions, CsvTable } from './csv.ts'
import { answerOf, askBoard, decisionsOf, importToken, noImport, propertySections, settled, TOTAL } from './importPlan.ts'
import { fold, loose, plain } from './tableText.ts'

export const COST_IMPORT_MAX = 1000
export const COST_SPLIT = 'zum Beispiel je Jahr'
// Zwei Zeilen genügen: eine Rechnung mit Leistungszeitraum und eine Gutschrift mit Minus
export const COST_TEMPLATE: readonly (readonly string[])[] = [
  ['Rechnungsdatum', 'Zeitraum oder Jahr', 'Kostenart', 'Beschreibung', 'Rechnungssteller', 'Betrag (brutto)', 'Lohnanteil § 35a', 'Bezahlt am', 'Notiz'],
  ['15.01.2026', '01.01.2025 - 31.12.2025', 'Gartenpflege', 'Rasen und Hecke', 'Garten Grün', '480,00', '360,00', '20.01.2026', ''],
  ['03.02.2026', '2025', 'Müllabfuhr', 'Gutschrift Restmüll', 'Stadtreinigung', '-24,50', '', '', 'Tonne getauscht'],
]
export const costImportTitle = (n: number): string => `${n === 1 ? 'Eine Kostenposition' : `${n.toLocaleString('de-DE')} Kostenpositionen`} aus einer Tabelle eingelesen`

// Die Seite zeigt einen Zeitraum; wohin alles gekommen ist, sagt der Satz danach
export function costImportSentence(plan: Pick<CostImportPreview, 'rows'>): string {
  const created = plan.rows.filter((r) => r.action === 'create')
  const counts = new Map<string, number>()
  for (const { periods } of created) for (const p of periods) counts.set(p.label, (counts.get(p.label) ?? 0) + 1)
  const where = [...counts].sort(([a], [b]) => compareText(a, b)).map(([label, n]) => (counts.size === 1 ? label : `${n.toLocaleString('de-DE')} in ${label}`))
  return `${costImportTitle(created.length)} (${andList(where)}).`
}

// ---------- Spalten ----------

const COLUMN_NAMES: Record<CostImportColumn, readonly string[]> = {
  invoiceDate: ['rechnungsdatum', 'datum', 'belegdatum', 'datumderrechnung', 'rgdatum', 'redatum'],
  period: ['zeitraum', 'jahr', 'zeitraumoderjahr', 'abrechnungsjahr', 'abrechnungszeitraum', 'leistungszeitraum', 'wirtschaftsjahr'],
  serviceFrom: ['zeitraumvon', 'von', 'beginn', 'leistungvon', 'leistungszeitraumvon'],
  serviceTo: ['zeitraumbis', 'bis', 'ende', 'leistungbis', 'leistungszeitraumbis'],
  category: ['kostenart', 'kategorie', 'betriebskostenart', 'art', 'position', 'konto'],
  description: ['beschreibung', 'bezeichnung', 'text', 'verwendungszweck', 'buchungstext', 'leistung', 'betreff'],
  vendor: ['rechnungssteller', 'lieferant', 'firma', 'kreditor', 'aussteller', 'dienstleister', 'empfaenger', 'zahlungsempfaenger'],
  amount: ['betrag', 'bruttobetrag', 'brutto', 'betragbrutto', 'rechnungsbetrag', 'summe', 'kosten', 'gesamtbetrag', 'betrageur', 'betragineuro'],
  labor35a: ['lohnanteil', 'lohnanteil35a', '35a', 'lohnkosten', 'arbeitskosten', 'lohn', 'lohnanteil35aestg', '35aestg', 'davonlohn', 'arbeitslohn'],
  inputVat: ['enthalteneumsatzsteuer', 'umsatzsteuer', 'mehrwertsteuer', 'mwst', 'ust', 'vorsteuer', 'davonmwst', 'mwstbetrag', 'ustbetrag'],
  paidOn: ['bezahltam', 'zahlungsdatum', 'bezahlt', 'buchungsdatum', 'buchungstag', 'gezahltam', 'valuta', 'wertstellung'],
  property: ['objekt', 'haus', 'gebaeude', 'liegenschaft', 'immobilie'],
  note: ['notiz', 'notizen', 'bemerkung', 'bemerkungen', 'anmerkung', 'kommentar', 'hinweis'],
}
// Kommt in die Notiz, mit dem Spaltennamen davor
const NOTE_WITH_NAME = ['rechnungsnummer', 'rechnungsnr', 'rechnungnr', 'belegnummer', 'belegnr', 'beleg', 'rgnr', 'renr']
// Spaltennamen ohne eigenes Ziel: Sie sprechen für eine Kopfzeile, ihr Inhalt wird genannt
const NO_TARGET = ['netto', 'nettobetrag', 'betragnetto', 'waehrung', 'steuersatz', 'mwstsatz', 'umlageschluessel', 'verteilerschluessel', 'wohnung', 'mieter']
const NEVER_MISSED = ['nr', 'lfdnr', 'id', 'waehrung']
const byHeader = new Map<string, CostImportColumn>(COST_IMPORT_COLUMNS.flatMap(({ id }) => COLUMN_NAMES[id].map((n) => [n, id] as const)))
// „Kosten 2025“ und „Betrag in €“ heißen wie die Spalte ohne Jahr und Währung
const YEAR = /(?:^|\D)((?:19|20)\d{2})(?!\d)/
const bareName = (cell: string): string => plain(cell.replace(/\b(19|20)\d{2}\b/g, '').replace(/\bin\s*(€|eur\b|euro\b)|€/i, ''))
const columnOf = (cell: string): CostImportColumn | undefined => byHeader.get(headerKey(cell)) ?? byHeader.get(plain(cell)) ?? byHeader.get(bareName(cell))
// Je Jahr eine Spalte mit Beträgen („Kostenart;2023;2024;2025“): die Stellen dieser Spalten, sonst keine
function yearColumns(cells: readonly string[]): number[] {
  const at = cells.flatMap((c, i) => (YEAR.test(c) && (/^\s*\d{4}\s*$/.test(c) || byHeader.get(bareName(c)) === 'amount') ? [i] : []))
  const years = at.map((i) => YEAR.exec(cells[i] ?? '')?.[1])
  return at.length >= 2 && new Set(years).size === at.length && !at.includes(cells.findIndex((c) => c !== '')) ? at : []
}
const isKnownName = (cell: string): boolean => columnOf(cell) !== undefined || [...NOTE_WITH_NAME, ...NO_TARGET].includes(headerKey(cell))
const NAMED = headerTests(isKnownName)
const HEADER = { ...NAMED, isHeader: (c: readonly string[]) => NAMED.isHeader(c) || yearColumns(c).length > 0, couldBeHeader: (c: readonly string[]) => NAMED.couldBeHeader(c) || yearColumns(c).length > 0 }
export const COST_TABLE: CsvOptions = { isHeader: HEADER.couldBeHeader, split: COST_SPLIT }
const columnLabel = (id: CostImportColumn): string => COST_IMPORT_COLUMNS.find((c) => c.id === id)?.label ?? id

const mostly = (cells: readonly string[], test: (c: string) => boolean): boolean => {
  const filled = filledCells(cells)
  return filled.length > 0 && filled.filter(test).length * 2 > filled.length
}
const isDate = (c: string): boolean => !('problem' in readDay(c, null))
const isMoney = (c: string): boolean => 'cents' in readAmount(c, 'german') || 'cents' in readAmount(c, 'technical')
const CATEGORY_BY_NAME = new Map(CATEGORIES.map((c) => [plain(c), c]))
// „19“ oder „19 %“ in jeder Zeile ist der Steuersatz und kein Betrag
const isRate = (c: string): boolean => /^(0|7|19|16|5)([.,]0+)?\s*%?$/.test(c) || c.includes('%')

function suggestByHeader(header: readonly string[], contents: readonly string[][], vat: boolean): (CostImportColumn | null)[] {
  const used = new Set<CostImportColumn>()
  const out: (CostImportColumn | null)[] = header.map(() => null)
  const perYear = yearColumns(header)
  const hasContent = (i: number) => filledCells(contents[i] ?? []).length > 0
  // Spalten mit Inhalt wählen zuerst; „Notiz“ darf mehrere haben
  for (const i of header.map((_, k) => k).sort((a, b) => Number(hasContent(b)) - Number(hasContent(a)) || a - b)) {
    const id = columnOf(header[i] ?? '') ?? (NOTE_WITH_NAME.includes(headerKey(header[i] ?? '')) ? 'note' : undefined)
    if (id === undefined || perYear.includes(i) || (used.has(id) && id !== 'note') || (id === 'inputVat' && (!vat || mostly(contents[i] ?? [], isRate)))) continue
    // „Bezahlt: ja“ ist kein Tag
    if (id === 'paidOn' && hasContent(i) && !mostly(contents[i] ?? [], isDate)) continue
    used.add(id)
    out[i] = id
  }
  return out
}
// Ohne Spaltennamen am Inhalt, nur wo die Mehrheit der gefüllten Zellen eindeutig ist
function suggestByContent(columns: readonly string[][]): (CostImportColumn | null)[] {
  const used = new Set<CostImportColumn>()
  const once = (id: CostImportColumn): CostImportColumn | null => (used.has(id) ? null : (used.add(id), id))
  const out = columns.map((cells) => (mostly(cells, (c) => /^(19|20)\d{2}$/.test(c)) ? once('period')
    : mostly(cells, isDate) ? once('invoiceDate')
      : mostly(cells, (c) => readPeriod(c) !== null) ? once('period')
        : mostly(cells, (c) => isMoney(c) && /[.,]\d{1,2}\D*$/.test(c)) ? once('amount')
          : mostly(cells, (c) => CATEGORY_BY_NAME.has(plain(c))) ? once('category') : null))
  const text = out.findIndex((id, i) => id === null && mostly(columns[i] ?? [], (c) => /\p{L}/u.test(c)))
  if (text !== -1) out[text] = 'description'
  return out
}
const typedColumns = (columns: readonly string[][]): boolean[] => suggestByContent(columns).map((id) => id === 'invoiceDate' || id === 'amount' || id === 'period')

// ---------- Der Plan ----------

export type CostImportStock = {
  property: { id: string; name: string; kind: PropertyKind | null }
  // Alle Objekte: Eine Spalte „Objekt“ kann andere nennen
  properties: readonly Pick<Property, 'id' | 'name'>[]
  units: readonly Unit[]
  // Die Kostenpositionen des Objekts
  items: readonly CostItem[]
  rules: PeriodRules
  closed: ReadonlySet<PeriodKey>
  // Gibt es in diesen Tagen Mieter mit Umsatzsteuer? `null`: nie, dann fehlt auch die Spalte
  vatIn: ((from: string, to: string) => boolean) | null
  today: string
}
export type CostWrite = {
  body: CostItemBody & { propertyId: string; note?: string; invoiceDate?: string; inputVatCents?: number; confirmPaidOn?: true; confirmTaxYear?: true; confirmServicePeriod?: true }
  // Eine kalte Rechnung über mehrere Zeiträume: je Zeitraum ein Teil nach Tagen
  split: boolean
}
// Was das Speichern täte, ohne zu schreiben: die Positionen, oder warum nicht. `questions` fragt auch das Formular
export type CostCheck = { items: CostItem[]; closed: string | null; questions: string[] } | { refusal: string }
export type CostImportPlan = Omit<CostImportPreview, 'token'> & { writes: CostWrite[] }

const CREDIT = /gutschrift|erstattung|guthaben|rückzahlung|storno/i
// Was die Tabelle nennt und die erfasste Position anders hat; was sie leer lässt, weicht nicht ab
function differences(item: CostItem, there: CostItem): string[] {
  const of = (label: string, a: string | null, b: string | null) => (a === null || a === b ? [] : [`${label} ${a} (dort ${b ?? 'leer'})`])
  const money = (c: number | null | undefined) => (c ? euro(c) : null)
  const day = (d: string | null | undefined) => (d ? germanDate(d) : null)
  const span = (i: CostItem) => (i.serviceFrom && i.serviceTo ? formatDayRange(i.serviceFrom, i.serviceTo) : null)
  const note = item.note && !sameText(item.note, there.note) ? [`Notiz „${item.note}“ (dort ${there.note ? `„${there.note}“` : 'leer'})`] : []
  return [...of('Lohnanteil § 35a', money(item.labor35aCents), money(there.labor35aCents)), ...of('Enthaltene Umsatzsteuer', money(item.inputVatCents), money(there.inputVatCents)),
    ...of('Bezahlt am', day(item.paidOn), day(there.paidOn)), ...of('Leistungszeitraum', span(item), span(there)), ...note]
}
const EARLY_DAYS = 90
const dayNumber = (d: string): number => Date.parse(`${d}T00:00:00Z`) / 86_400_000
const closedText = (label: string): string => `Die Abrechnung ${label} ist abgeschlossen und bleibt, wie sie verschickt wurde. Öffnen Sie sie wieder, wenn die Rechnung hinein soll.`
const sameText = (a: string | null | undefined, b: string | null | undefined): boolean => fold(a ?? '').replace(/\s+/g, ' ').trim() === fold(b ?? '').replace(/\s+/g, ' ').trim()
const identical = (a: CostItem, b: CostItem): boolean => a.period === b.period && a.category === b.category && a.amountCents === b.amountCents &&
  (a.invoiceDate ?? null) === (b.invoiceDate ?? null) && sameText(a.description, b.description) && sameText(a.vendor, b.vendor)

export async function planCostImport(table: CsvTable, stock: CostImportStock, decisions: CostImportDecisions, check: (w: CostWrite) => Promise<CostCheck>): Promise<CostImportPlan> {
  const { header, asked, at, all, headCells, rows, width, contents, indexes, headerLine } = layoutOf(table, HEADER, typedColumns, decisions.header)
  const vat = stock.vatIn !== null
  const suggested = header && HEADER.knownCount(headCells) > 0 ? suggestByHeader(headCells, contents, vat) : suggestByContent(contents.map((c) => c.slice(asked ? at + 1 : 0, 50 + at)))
  const targets = indexes.map((i) => {
    const target = decisions.columns?.[i] !== undefined ? decisions.columns[i] ?? null : suggested[i] ?? null
    return target === 'inputVat' && !vat ? null : target
  })
  const columns = indexes.map((i) => ({ name: (header ? headCells[i] : '') || `Spalte ${i + 1}`, sample: contents[i]?.find((c) => c !== '')?.slice(0, 80) ?? null, target: targets[i] ?? null }))
  const columnCells = (id: CostImportColumn): string[] => contents[targets.indexOf(id)] ?? []
  const has = (id: CostImportColumn): boolean => targets.includes(id)

  const notices: CostImportPlan['notices'] = []
  if (stock.properties.length > 1 && !has('property')) notices.push({ level: 'hint', text: `Eingelesen wird in das Objekt „${stock.property.name}“. Stehen mehrere Objekte in der Tabelle, ordnen Sie die Spalte mit dem Objekt zu.` })
  notices.push(...aboveNotice(all, at, header))
  if (asked) notices.push({ level: 'warning', text: `Ist ${at === 0 ? 'die erste Zeile' : `Zeile ${all[at]?.line.toLocaleString('de-DE')}`} die Überschrift? Dort steht ${quotedList(filledCells(headCells))}. Dann setzen Sie das Häkchen, sonst zählt sie als Rechnung.` })
  notices.push(...unreadNotices(columns.filter((c) => c.target === null && c.sample !== null).map((c) => ({ ...c, minor: header && NEVER_MISSED.includes(headerKey(c.name)) })), decisions.columns !== undefined))
  const perYear = header ? yearColumns(headCells) : []
  if (perYear.length > 0) notices.push({ level: 'warning', text: 'Die Tabelle hat je Jahr eine Spalte. Wählen Sie die Spalte eines Jahres als „Betrag (brutto)“, lesen Sie ein und wiederholen Sie es für die übrigen Jahre.' })
  if (/netto/i.test(columns[targets.indexOf('amount')]?.name ?? '')) notices.push({ level: 'warning', text: 'Als Betrag ist eine Nettospalte gewählt. Mietfuchs rechnet mit dem Betrag, den Sie bezahlen, also brutto.' })

  const nothing = (problem: string): CostImportPlan => ({ header, headerLine, notices, columns, vat, ...noImport(problem, rows.length), writes: [] })
  if (rows.length === 0) return nothing('Die Tabelle enthält nur die Spaltennamen und keine Kosten.')
  if (rows.length > COST_IMPORT_MAX) return nothing(`Höchstens ${COST_IMPORT_MAX.toLocaleString('de-DE')} Zeilen lassen sich auf einmal einlesen. Bitte teilen Sie die Tabelle auf, ${COST_SPLIT}.`)
  const twice = targets.find((t, i) => t !== null && t !== 'note' && targets.indexOf(t) !== i)
  if (twice) return nothing(`„${columnLabel(twice)}“ ist zwei Spalten zugeordnet. Bitte wählen Sie eine davon, die andere lassen Sie aus oder nehmen sie in die Notiz.`)
  if (!header && rows.length === 1 && !has('amount') && decisions.columns === undefined) return nothing('In der Datei steht nur eine Zeile und kein Betrag. Ist es die richtige Datei? Erwartet wird eine Tabelle mit einer Zeile je Rechnung, wie in der Vorlage.')
  if (!has('amount')) return nothing('Bitte wählen Sie, in welcher Spalte der Betrag steht.')
  if (!has('category') && !has('description')) return nothing('Bitte wählen Sie, in welcher Spalte die Kostenart oder die Beschreibung steht.')

  // ---------- Rückfragen zur ganzen Tabelle ----------
  const { ask, questions } = askBoard<CostImportQuestion['field']>(decisions)
  const skip = { value: SKIP_VALUE, label: 'Nicht einlesen' }

  const amountsAs = amountStyleOf((['amount', 'labor35a', 'inputVat'] as const).flatMap(columnCells))
  const amountAnswer = Object.hasOwn(decisions.values, 'amountStyle') ? decisions.values.amountStyle ?? '' : ''
  const style = amountsAs.asks && ['thousands', 'cents'].includes(amountAnswer) ? chosenStyle(amountsAs.sample ?? '', amountAnswer) : amountsAs.style
  // Offen, bis entschieden ist, ob „850.000“ 850 € sind: Mit dem falschen Betrag gelesen, passte auch keine andere Frage
  const askAmounts = (line: number): boolean => amountsAs.asks && ask('amountStyle', amountsAs.sample ?? '', line, amountChoices(amountsAs.sample ?? ''), { id: 'amountStyle' }) === null
  const dates = dateOrderOf((['invoiceDate', 'serviceFrom', 'serviceTo', 'paidOn'] as const).flatMap(columnCells))
  const givenOrder = Object.hasOwn(decisions.values, 'dateOrder') ? decisions.values.dateOrder : undefined
  const dateOrder: DateOrder | null = givenOrder === 'dayFirst' || givenOrder === 'monthFirst' ? givenOrder : null
  const askOrder = (line: number) => ask('dateOrder', dates.sample ?? '', line, [
    { value: 'dayFirst', label: 'Tag zuerst (Tag/Monat/Jahr)' }, { value: 'monthFirst', label: 'Monat zuerst (Monat/Tag/Jahr)' },
  ], { id: 'dateOrder' })
  // Ein Minus ohne Gutschriftwort kann eine Ausgabe sein (Einnahmen und Ausgaben in einer Liste) oder eine Gutschrift: Das wird
  // gefragt, sobald eine solche Zeile dasteht
  const wordsAt = (i: number): string => (['description', 'category'] as const).map((id) => columnCells(id)[i] ?? '').join(' ').trim()
  const unclear = columnCells('amount').findIndex((c, i) => { const r = readAmount(c, style); return 'cents' in r && r.cents < 0 && !CREDIT.test(wordsAt(i)) })
  const { rules } = stock
  const optionOf = (p: BillingPeriod) => ({ value: p.key as string, label: periodLabel(p) })
  // „2024“ oder „Kosten 2024“ über den Beträgen schlägt den Zeitraum vor
  const amountName = header ? headCells[targets.indexOf('amount')] ?? '' : ''
  const amountYear = YEAR.test(amountName) ? Number(YEAR.exec(amountName)?.[1]) : null
  // Zur Wahl stehen die offenen Zeiträume der letzten zehn Jahre, aus Bestand und Tabelle auch frühere
  const years = [...stock.items.map((i) => Number(i.period.slice(0, 4))), ...contents.flat().flatMap((c) => [...c.matchAll(/(?:^|\D)(20\d{2})(?!\d)/g)].map((m) => Number(m[1])))]
  const thisYear = Number(stock.today.slice(0, 4))
  const first = Math.max(2000, Math.min(thisYear - 10, ...years))
  const periodChoices = periodsBetween(rules, `${first}-01-01`, nextPeriod(rules, periodContaining(rules, stock.today)).from)
    .filter((p) => !stock.closed.has(p.key)).reverse().map(optionOf)

  const sections = propertySections(stock.properties, header ? all.slice(0, at).map((r) => r.cells.map(cellText)) : [], (title) => CATEGORY_BY_NAME.has(plain(title)) || !['', 'Sonstige Betriebskosten'].includes(matchCategory(title)) || TOTAL.test(plain(title)))

  // ---------- Je Zeile ----------
  const left = [...stock.items]
  const made: { line: number; items: CostItem[] }[] = []
  const writes: CostWrite[] = []
  const contextOf = new Map<PeriodKey, ReturnType<typeof periodContext>>()
  const out: CostImportRow[] = []

  for (const { line, cells: rawCells } of rows) {
    const cells = rawCells.map(cellText)
    const text = (id: CostImportColumn): string => (has(id) ? (cells[targets.indexOf(id)] ?? '').replace(/\s*[\r\n]+\s*/g, ' ') : '')
    const row: CostImportRow = { line, kind: 'new', action: null, description: text('description') || text('category'), category: null, amountCents: null, periods: [], key: null, details: [], notes: [] }
    out.push(row)
    const end = (kind: CostImportRow['kind'], ...notes: string[]) => { row.kind = kind; row.notes.unshift(...notes) }
    const filled = filledCells(cells)
    const answer = answerOf(decisions, line)

    if ((header && cells.join('\n') === headCells.map(cellText).join('\n')) || (filled.length > 1 && filled.every(isKnownName) && !filled.some((c) => CATEGORY_BY_NAME.has(plain(c))))) { end('heading', 'Hier stehen Spaltennamen, keine Rechnung.'); continue }
    if (sections.enter(cells)) { end('heading', 'Eine Überschrift; sie sagt, zu welchem Objekt die Zeilen darunter gehören.'); continue }
    const words = filled.filter((c) => !isMoney(c))
    if (words.length > 0 && words.every((c) => TOTAL.test(plain(c)))) { end('heading', 'Das ist eine Summe, keine Rechnung. Sie wird nicht eingelesen.'); continue }
    if (cells.slice(width).some((c) => c !== '')) { end('rejected', 'Die Zeile hat mehr Spalten als die Zeile mit den Spaltennamen. Steht das Trennzeichen in einem Text, gehört er in Anführungszeichen.'); continue }

    // Was gelesen wird, sammelt alle Fehler der Zeile auf einmal
    const problems: string[] = []
    let open = false
    const cents = (id: 'amount' | 'labor35a' | 'inputVat'): number | null => {
      if (text(id) === '') return null
      const read = readAmount(text(id), style)
      if ('cents' in read) return read.cents
      problems.push(`${columnLabel(id)}: ${read.problem}`)
      return null
    }
    let ambiguous = false
    const day = (id: 'invoiceDate' | 'serviceFrom' | 'serviceTo' | 'paidOn'): string | null => {
      if (text(id) === '') return null
      let read = readDay(text(id), dates.order)
      if ('ambiguous' in read) {
        ambiguous = true
        if (dateOrder === null) return null
        read = readDay(text(id), dateOrder)
      }
      if ('day' in read) return read.day
      problems.push(`${columnLabel(id)}: ${'problem' in read ? read.problem : ''}`)
      return null
    }
    const given = cents('amount')
    const laborRead = cents('labor35a')
    const vatRead = cents('inputVat')
    const [invoiceDate, paidOn] = [day('invoiceDate'), day('paidOn')]
    let [from, to] = [day('serviceFrom'), day('serviceTo')]
    if (text('amount') === '') problems.push('Der Betrag fehlt.')

    if (from !== null && to !== null && from > to) problems.push('Der Zeitraum endet vor seinem Beginn.')
    row.amountCents = given
    // Eine unlesbare Zeile fragt nach nichts
    if (problems.length > 0) { end('rejected', ...problems); continue }
    if (askAmounts(line)) { row.amountCents = null; end(answer === 'skip' ? 'left' : 'open'); continue }
    if (ambiguous && askOrder(line) === null) open = true

    // Objekt: aus der Spalte, sonst aus der Überschrift darüber
    const section = sections.current()
    const cellName = text('property')
    if (has('property') || section !== null) {
      const name = cellName !== '' || section === null ? cellName : 'unknown' in section ? section.unknown : section.property.name
      const hits = cellName === '' && section !== null && 'property' in section ? [section.property] : stock.properties.filter((p) => loose(p.name) === loose(name) && name !== '')
      const [only] = hits
      if (hits.length === 1 && only && only.id !== stock.property.id) { end('other', `Gehört zum Objekt „${only.name}“. Wechseln Sie dorthin und lesen Sie die Tabelle noch einmal ein.`); continue }
      if (hits.length !== 1 && !(name === '' && stock.properties.length === 1)) {
        const where = ask('property', name, line, [{ value: 'here', label: `Gehört zu „${stock.property.name}“` }, skip])
        if (where === SKIP_VALUE) { end('left'); continue }
        if (where === null) open = true
      }
    }

    // Kostenart: ohne Angabe fragt die Beschreibung
    const said = text('category') || text('description')
    let category = CATEGORY_BY_NAME.get(plain(said)) ?? null
    if (category === null) {
      const match = said === '' ? '' : matchCategory(said)
      const chosen = ask('category', said, line, [...CATEGORIES.map((c) => ({ value: c, label: c })), skip], {
        suggestion: match === '' || (match === 'Sonstige Betriebskosten' && !/sonstig/i.test(said)) ? null : match, hint: unclearCostText(said),
      })
      if (chosen === SKIP_VALUE) { end('left'); continue }
      category = chosen
    }
    if (category === null) open = true
    row.category = category

    // Zeitraum
    const heating = category === HEATING_CATEGORY
    const spanText = text('period')
    const span = spanText === '' ? null : readPeriod(spanText)
    if (span && 'from' in span && from === null && to === null) [from, to] = [span.from, span.to]
    let period: BillingPeriod | null = null
    let split = false
    const early: { doubt: string | null; note: string | null } = { doubt: null, note: null }
    const choosePeriod = (what: string, options: CostImportQuestion['options'], suggestion: string | null = null): 'left' | 'open' | null => {
      const chosen = ask('period', what, line, [...options, skip], { suggestion, id: `period:${fold(what).replace(/\s+/g, ' ').trim()}${what === '' && amountYear !== null ? `|${amountYear}` : ''}` })
      if (chosen === SKIP_VALUE) return 'left'
      if (chosen === null) return 'open'
      if (chosen !== 'invoiceDate') {
        const key = parsePeriodKey(chosen)
        period = key === null ? null : periodOfKey(rules, key)
      }
      else if (invoiceDate !== null) {
        const own = periodContaining(rules, invoiceDate)
        period = own
        // Am Jahresanfang rechnet mancher noch das alte Jahr ab
        const before = previousPeriod(rules, own)
        const years: string[] = `${text('description')} ${text('category')}`.match(/(?<!\d)20\d{2}(?!\d)/g) ?? []
        if (years.includes(before.from.slice(0, 4)) && !years.includes(own.from.slice(0, 4))) early.doubt = `Im Text steht ${before.from.slice(0, 4)}, die Rechnung ist vom ${germanDate(invoiceDate)} und zählt so zur Abrechnung ${periodLabel(own)}.`
        else if (dayNumber(invoiceDate) - dayNumber(own.from) < EARLY_DAYS) early.note = `Rechnung vom Anfang des Zeitraums (${germanDate(invoiceDate)}). Gehört sie noch zur Abrechnung ${periodLabel(before)}, nennen Sie den Zeitraum in der Tabelle.`
      }
      else if (text('invoiceDate') === '') problems.push('Der Zeitraum fehlt, und ein Rechnungsdatum steht auch nicht da.')
      return null
    }
    let state: 'left' | 'open' | null = null
    const named = span && 'year' in span ? span.year : null
    const touched = from !== null && to !== null && from <= to ? periodsBetween(rules, from, to) : []
    if (named !== null && isCalendarRules(rules)) period = periodStartingIn(rules, named)
    else if (named !== null) state = choosePeriod(spanText, periodsBetween(rules, `${named}-01-01`, `${named}-12-31`).map(optionOf))
    else if (spanText !== '' && span === null) state = choosePeriod(spanText, periodChoices)
    else if (touched.length === 1) period = touched[0] ?? null
    else if (touched.length > 1 && heating) state = category === null ? 'open' : choosePeriod(formatDayRange(from ?? '', to ?? ''), touched.map(optionOf))
    else if (touched.length === 0 && (from === null) === (to === null) && !open) state = from === null ? choosePeriod('', [...(has('invoiceDate') ? [{ value: 'invoiceDate', label: 'Nach dem Rechnungsdatum (Zeilen ohne Datum bleiben aus)' }] : []), ...periodChoices], amountYear === null || !isCalendarRules(rules) ? null : periodChoices.find((o) => o.value === periodStartingIn(rules, amountYear)?.key)?.value ?? null) : null
    else if (touched.length === 0 && from === null && to === null) state = 'open'
    if (state === 'left') { end('left'); continue }
    if (state === 'open') open = true
    // Eine kalte Rechnung über mehrere Zeiträume gehört anteilig in jeden
    if (touched.length > 1 && !heating) {
      split = true
      period ??= touched[0] ?? null
    }
    if ((from === null) !== (to === null) && !open) problems.push(`Für den Zeitraum fehlt ${from === null ? 'der Beginn' : 'das Ende'}.`)

    // Vorzeichen
    let amount = given
    let doubt: string | null = null
    let flipped = false
    if (unclear !== -1) {
      const sign = ask('sign', wordsAt(unclear), line, [{ value: 'cost', label: 'Ausgaben, also Kosten' }, { value: 'credit', label: 'Gutschriften, sie bleiben negativ' }], { id: 'sign', hint: `Zum Beispiel „${wordsAt(unclear)}“ mit ${columnCells('amount')[unclear] ?? ''}.` })
      if (sign === null) open = true
      flipped = sign === 'cost'
      if (flipped && amount !== null) {
        if (amount > 0) doubt = 'Der Betrag steht mit Plus da, die Ausgaben dieser Tabelle mit Minus. Es kann eine Gutschrift sein oder eine Einnahme, die nicht zu den Kosten gehört.'
        else amount = -amount
      }
    }
    if (doubt === null && amount !== null && amount > 0 && CREDIT.test(`${text('description')} ${text('category')}`)) doubt = `Im Text steht „${CREDIT.exec(`${text('description')} ${text('category')}`)?.[0]}“, der Betrag hat aber kein Minus.`
    if (doubt !== null) row.credit = true
    if (row.credit && answer === 'credit' && amount !== null) amount = -amount
    row.amountCents = amount

    const labor = laborRead === null ? 0 : flipped ? Math.abs(laborRead) : laborRead
    const note = targets.flatMap((t, i) => {
      if (t !== 'note' || (cells[i] ?? '') === '') return []
      const name = header ? headCells[i] ?? '' : ''
      return [name === '' || COLUMN_NAMES.note.includes(headerKey(name)) ? cells[i] ?? '' : `${name}: ${cells[i]}`]
    }).join('\n')
    const detail = (label: string, value: string | null) => { if (value) row.details.push({ label, value }) }
    detail('Rechnungsdatum', invoiceDate && germanDate(invoiceDate))
    detail('Rechnungssteller', text('vendor'))
    detail('Leistungszeitraum', from !== null && to !== null && from <= to ? formatDayRange(from, to) : null)
    detail('Lohnanteil § 35a', labor === 0 ? null : euro(labor))
    detail('Bezahlt am', paidOn && germanDate(paidOn))
    detail('Notiz', note)

    if (problems.length > 0) { end('rejected', ...problems); continue }
    if (open || category === null || period === null || amount === null) { end(answer === 'skip' ? 'left' : 'open'); continue }

    // ---------- Der Rumpf, wie das Formular ihn schickt ----------
    const target: BillingPeriod = period
    const at = contextOf.get(target.key) ?? periodContext(rules, target)
    contextOf.set(target.key, at)
    const description = text('description') || text('category') || category
    const { key, allocation } = aiPositionDefaults(category, stock.units, [], { items: stock.items, year: at.year, at, propertyKind: stock.property.kind }, description)
    const laborKind = labor > 0 ? suggestLabor35aKind(category, description) : null
    // Das Jahr der Zahlung wie bei der Belegbuchung aus dem Rechnungsdatum, wenn kein Zahlungstag dasteht
    const taxYear = !split && spansTwoYears(target) && paidOn === null && invoiceDate !== null ? paymentYear(target, invoiceDate) : null
    const draft = lineDraft({ description, category, amountCents: amount, labor35aCents: labor, ...(laborKind === null ? {} : { labor35aKind: laborKind }), key, allocation, externalTotalCents: null },
      { vendor: text('vendor'), invoiceFile: '', taxYear: taxYear?.year ?? null }, stock.units)
    const built = costItemBody({ ...draft, invoiceFile: null, serviceFrom: from, serviceTo: to, paidOn }, stock.units, target.key)
    if ('error' in built) { end('rejected', built.error); continue }
    row.key = key
    const body: CostWrite['body'] = { ...built.body, propertyId: stock.property.id, ...(note === '' ? {} : { note }), ...(invoiceDate === null ? {} : { invoiceDate }) }
    if (paidOn !== null && body.paidOn === null) row.notes.push('Bei dieser Kostenart oder Verteilung gibt es kein Zahlungsdatum; „Bezahlt am“ wird nicht übernommen.')
    if (taxYear !== null) row.notes.push(`Jahr der Zahlung (für die Steuer) nach dem Rechnungsdatum: ${taxYear.year}.`)
    if (vatRead !== null) {
      if (stock.vatIn?.(from ?? target.from, to ?? target.to)) {
        body.inputVatCents = amount < 0 ? -Math.abs(vatRead) : flipped ? Math.abs(vatRead) : vatRead
        detail('Enthaltene Umsatzsteuer', euro(body.inputVatCents))
      } else row.notes.push('In diesem Zeitraum hat kein Mieter Umsatzsteuer; die enthaltene Umsatzsteuer wird nicht übernommen.')
    }
    const write: CostWrite = { body, split }
    const checked = await check(write)
    if ('refusal' in checked) { end('rejected', checked.refusal); continue }
    row.periods = checked.items.map((i) => ({ label: periodLabel(periodOfKey(rules, i.period) ?? target), amountCents: i.amountCents }))
    if (checked.closed !== null) { end('rejected', closedText(checked.closed)); continue }
    if (split) row.notes.push('Der Leistungszeitraum reicht über mehrere Abrechnungszeiträume; Mietfuchs teilt den Betrag nach Tagen.')

    // ---------- Schon erfasst? ----------
    // Je Position der Tabelle zählt eine im Bestand: Zwei gleiche Zeilen sind erst mit zwei gleichen Positionen beide erfasst
    const found: CostItem[] = []
    for (const item of checked.items) {
      const all = left.filter((x) => identical(x, item) && !found.includes(x))
      const hit = all.find((x) => differences(item, x).length === 0) ?? all[0]
      if (hit) found.push(hit)
    }
    const recorded = found.length === checked.items.length
    if (recorded) for (const x of found) left.splice(left.indexOf(x), 1)
    // Was die Tabelle anders nennt, darf nicht untergehen: Vielleicht ist es die Berichtigung
    const differs = recorded ? [...new Set(checked.items.flatMap((i, k) => { const x = found[k]; return x ? differences(i, x) : [] }))] : []
    const known = recorded && differs.length === 0
    const like = (item: CostItem, items: readonly CostItem[]) => sameCostCandidates(items, item).filter((x) => !separateService(x, item))
    const similar = known ? [] : [...new Map(checked.items.flatMap((i) => like(i, stock.items)).map((x) => [x.id, x])).values()]
    // In der Tabelle sind mehrere Rechnungen einer Kostenart gewollt: Gleich ist nur derselbe Betrag am selben Tag
    const earlier = known ? undefined : made.find((m) => checked.items.some((i) => like(i, m.items).some((x) => x.amountCents === i.amountCents && (!x.invoiceDate || !i.invoiceDate || x.invoiceDate === i.invoiceDate))))
    if (known) end('known', 'Genau so schon erfasst.')
    else if (differs.length > 0) end('similar', `Schon erfasst, anders als dort: ${andList(differs)}. Mietfuchs ändert die vorhandene Position nicht; berichtigen Sie sie auf der Seite Kosten.`)
    else if (similar.length > 0) end('similar', `Vielleicht schon erfasst: ${similar.slice(0, 3).map((x) => `„${x.description}“ über ${euro(x.amountCents)}`).join(', ')}${similar.length > 3 ? ` und ${similar.length - 3} weitere` : ''}.`)
    else if (earlier) end('repeated', `Gleicht Zeile ${earlier.line}.`)
    else if (doubt !== null || early.doubt !== null || checked.questions.length > 0) end('doubt')
    row.notes.unshift(...(known ? [] : [doubt, early.doubt, early.note].filter((x) => x !== null)), ...checked.questions)
    const take = answer === 'create' || (answer === 'credit' && row.credit) || (answer !== 'skip' && row.kind === 'new')
    if (!take || known) continue
    row.action = 'create'
    made.push({ line, items: checked.items.map((i, k) => ({ ...i, id: `${line}/${k}` })) })
    writes.push(checked.questions.length === 0 ? write : { ...write, body: { ...body, confirmPaidOn: true, confirmTaxYear: true, confirmServicePeriod: true } })
  }

  return { header, headerLine, notices, columns, vat, problem: null, questions: questions(), rows: out, writes, ...settled(out, decisions, writes.reduce((a, w) => a + w.body.amountCents, 0)) }
}

export const costImportToken = (plan: CostImportPlan): string => importToken(plan, plan.writes)
export const costDecisionsOf = (raw: unknown): CostImportDecisions | null => decisionsOf(raw, COST_IMPORT_COLUMNS)
