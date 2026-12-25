// Wächter (#1139, #1140): Jede Liste wird gleich bedient (Suchen, Filter, Gruppieren, Drucken, CSV). Eine neue Tabelle oder
// Kartenliste hängt an der Werkzeugzeile (TableTools mit `list`), oder sie steht hier mit Zahl und Grund. Gezählt werden nur
// Elemente, kein Wortlaut: `groupedRows` oder `groupedCards` darin heißt „hängt an einer Ansicht“.
import { expect, test } from 'vitest'

const sources = import.meta.glob<string>(['./pages/*.tsx', './components/*.tsx', '!./**/*.test.tsx'], { query: '?raw', import: 'default', eager: true })

const FORM = 'Formular oder Vorschau in einem Fenster: Zeilen zum Ausfüllen oder Bestätigen, danach gibt es sie nicht mehr'
const PAPER = 'Teil eines Schreibens oder einer Abrechnung, wird mit ihr gedruckt'
const CALC = 'Rechenweg oder feste Zeilen einer Aufstellung, keine Liste von Einträgen'
const FEW = 'eine Handvoll Zeilen, die zu einem Eintrag oder einer Karte gehören'

// Datei: Zahl der Tabellen und Kartenlisten ohne Werkzeugzeile, Grund
const EXCEPTIONS: Record<string, [count: number, reason: string]> = {
  'Abrechnung.tsx': [5, PAPER],
  'AssessmentReview.tsx': [1, FORM],
  'BankOpenTable.tsx': [1, FORM],
  'BankTableReview.tsx': [1, FORM],
  'BelegeEingang.tsx': [1, 'ein einzelner Beleg als Karte neben seiner Auswertung'],
  'BelegeOrdner.tsx': [3, 'die Belege nach Kostenart sind nach Register geordnet, mit eigener Suche und Mappe; dieselben Belege stehen mit Werkzeugzeile unter „Unterlagen“ und „Kosten“'],
  'Chart.tsx': [1, CALC],
  'Co2Block.tsx': [2, PAPER],
  'Co2SheetView.tsx': [1, CALC],
  'CockpitOverview.tsx': [1, 'Startseite: je Objekt eine Zeile als Sprung in das Objekt'],
  'ContractorImportDrawer.tsx': [1, FORM],
  'TableImportDrawer.tsx': [1, FORM],
  'ContractorTakeDrawer.tsx': [1, FORM],
  'ControlView.tsx': [2, CALC],
  'DepositDrawer.tsx': [2, FORM],
  'DepositLetter.tsx': [1, PAPER],
  'DepositOverview.tsx': [1, FEW],
  'DocumentList.tsx': [1, 'Akte eines Mieters; dieselben Dokumente stehen mit Werkzeugzeile in seinem Ordner unter „Unterlagen“'],
  'EInvoiceView.tsx': [4, FORM],
  'FuelBlock.tsx': [1, PAPER],
  'InstallmentDrawer.tsx': [1, FORM],
  'InstallmentLetter.tsx': [1, PAPER],
  'IntakeDocuments.tsx': [1, FORM],
  'Kosten.tsx': [1, FORM],
  'ListPrint.tsx': [1, PAPER],
  'LoanYearsDrawer.tsx': [2, FEW],
  'Mietkonto.tsx': [3, 'Vorschau „als bezahlt erfassen“, Jahresaufstellung eines Mieters und seine Abrechnungen von früher (stehen in der Übersicht je Mieter)'],
  'MonthlyInfoCard.tsx': [1, CALC],
  'Muster.tsx': [1, 'Musterseite für das Tabellenkleid'],
  'ObjectionsCard.tsx': [1, FEW],
  'OtherPropertiesCard.tsx': [1, 'Startseite: je Objekt eine Zeile als Sprung in das Objekt'],
  'OverviewExtraCards.tsx': [1, 'Startseite: je Objekt der Rückstand als Sprung in das Mietkonto'],
  'ReadingImportDrawer.tsx': [1, FORM],
  'ReadingSheet.tsx': [1, PAPER],
  'RentIncreaseGroupDrawer.tsx': [2, FORM],
  'RentIncreaseLetter.tsx': [2, PAPER],
  'RentLetter.tsx': [6, PAPER],
  'ReportTable.tsx': [1, 'Baustein der Berichte (#1145); Filter, Gruppen, Drucken und CSV hat die Leiste des Berichts'],
  'ServiceImportReview.tsx': [1, FORM],
  'SettlementReminder.tsx': [1, PAPER],
  'SupplementCard.tsx': [3, FEW],
  'SmallRepairYearView.tsx': [1, CALC],
  'Steuer.tsx': [8, CALC],
  'StockBlock.tsx': [1, PAPER],
  'TenantOverviewTable.tsx': [2, 'Tabelle in zwei Berichten; Filter, Drucken und CSV hat deren Leiste (ReportBar)'],
  'TenancyImportDrawer.tsx': [1, FORM],
  'Uebersicht.tsx': [2, CALC],
  'UnitsTable.tsx': [1, 'hängt an der Ansicht, `groupedRows` steht wegen der vielen Zeilen in einem `useMemo` darüber'],
  'Unterlagen.tsx': [2, 'Forderungen eines Mieters (Werkzeugzeile im Mietkonto) und „Kann weg“ (Arbeitsliste zum Löschen)'],
  'VatConvertDrawer.tsx': [1, FORM],
  'WartungPruefungen.tsx': [1, 'hängt an der Ansicht und zeichnet die Gruppen selbst: je Dringlichkeit oder Wohnung eine Karte (`shownDutyGroups`)'],
  'YearPlan.tsx': [1, CALC],
  'Zaehler.tsx': [1, FEW],
}
type Found = { connected: number; open: number }
// Bis zum Ende des öffnenden Elements; das `>` eines Pfeils (`() => x`) beendet es nicht.
const openTag = (block: string): string => /^[\s\S]*?[^=]>/.exec(block)?.[0] ?? block
function listsIn(source: string): Found {
  const until = (start: number, end: string) => source.slice(start, source.indexOf(end, start))
  const blocks = [
    ...[...source.matchAll(/<Table\b/g)].map((m) => until(m.index, '</Table>')),
    ...[...source.matchAll(/<ul\b/g)].map((m) => until(m.index, '</ul>')).filter((b) => /\breceipt-list(?![\w-])/.test(openTag(b))),
  ]
  // `SortHeader` allein genügt nicht: Ohne `groupedRows` bliebe „Gruppieren nach“ ohne Wirkung.
  const connected = blocks.filter((b) => /\bgroupedRows\(|\bgroupedCards\(/.test(b)).length
  return { connected, open: blocks.length - connected }
}
const fileName = (path: string): string => path.replace(/^.*\//, '')
const found = Object.entries(sources).map(([path, source]) => ({ file: fileName(path), source, ...listsIn(source) }))

const isReport = (f: { source: string }): boolean => f.source.includes('<ReportFrame')

test('jede Tabelle und Kartenliste hat die Werkzeugzeile oder steht mit Grund in den Ausnahmen', () => {
  const open = Object.fromEntries(found.filter((f) => f.open > 0 && !isReport(f)).map((f) => [f.file, f.open]))
  // Schlägt das an: neue Liste mit `useTableView`, `TableTools list={…}` und `SortHeader`/`groupedRows` anschließen (Muster:
  // OpenRequestsCard.tsx), oder hier mit Grund eintragen. Eine Ausnahme, die es nicht mehr gibt, fliegt heraus.
  expect(open).toEqual(Object.fromEntries(Object.entries(EXCEPTIONS).map(([file, [count]]) => [file, count])))
})

// Die Tabellen eines Berichts hängen an seiner Leiste (#1144): Filter, Gruppen, Drucken und CSV gelten dort für alle zusammen.
test('jeder Bericht hat die Leiste mit Drucken und CSV, und keinen eigenen Druckweg', () => {
  const reports = found.filter(isReport)
  expect(reports.length).toBeGreaterThanOrEqual(10)
  const barOf = (source: string): string => /<ReportBar\b[\s\S]*?\/>/.exec(source)?.[0] ?? ''
  expect(reports.filter((f) => !/\bprint=\{/.test(barOf(f.source)) || !/\bcsv=\{/.test(barOf(f.source))).map((f) => f.file)).toEqual([])
  expect(reports.filter((f) => /\bstartPrint\(|\bcreatePortal\(|format=csv/.test(f.source)).map((f) => f.file)).toEqual([])
})

test('wer eine Ansicht zeichnet, bietet auch Drucken und CSV an', () => {
  // `<TableTools …>` ohne `list` hätte Filter, aber nichts zum Mitnehmen; das Element endet vor dem nächsten `<`.
  const without = found.flatMap((f) => [...f.source.matchAll(/<TableTools\b[^<]*/g)].filter((m) => !/\blist=/.test(m[0])).map(() => f.file))
  expect(without).toEqual([])
  expect(found.filter((f) => f.connected > 0 && !f.source.includes('<TableTools')).map((f) => f.file)).toEqual([])
})

test('jede Ansicht merkt sich ihren Filter unter einer eigenen Kennung', () => {
  const ids = found.flatMap((f) => [...f.source.matchAll(/useTableView\(\{ id: '([^']+)'/g)].map((m) => m[1]))
  expect(ids.length).toBeGreaterThan(10)
  expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([])
})

test('der Wächter erkennt Listen mit weiteren Klassen, mit Pfeilfunktion im Element und Tabellen ohne Gruppen', () => {
  expect(listsIn('<ul className="receipt-list mt-2">{a.map(x)}</ul>')).toEqual({ connected: 0, open: 1 })
  expect(listsIn('<ul onClick={() => x()} className={`receipt-list ${y}`}>{groupedCards(v, x)}</ul>')).toEqual({ connected: 1, open: 0 })
  expect(listsIn('<ul className="plain"><li className="receipt-list" /></ul>')).toEqual({ connected: 0, open: 0 })
  expect(listsIn('<Table><SortHeader />{rows.map(f)}</Table>')).toEqual({ connected: 0, open: 1 })
})
