// Bericht „Rendite und Geldfluss“ (#1148): was er aus den Antworten von `GET /api/property-return` macht, ohne DOM
// (propertyReturnView.test.ts). Gerechnet und addiert wird in shared/propertyReturn.ts, dieselben Zeilen wie in der Datei; hier nur
// Auswahl der Jahre, Blöcke je Objekt und Texte. Erst zusammenlegen, dann auf die Jahre kürzen.
import { mergeGaps, NET_FORMULA, RETURN_FORMULA, RETURN_NOTE, returnRows, yieldText, type PropertyReturn, type ReturnRow, type ReturnSpan } from '../../shared/propertyReturn.ts'
import { cashPrint, cashView, shortTable, type CashView } from './cashFlowView'
import type { PrintList } from './printList'
import type { CashRow } from '../../shared/cashFlow.ts'
import { nameList } from '../../shared/wording.ts'
import { archiveGapText, inRange, spanText, type YearRange } from './reportFilter'
import { amount, printTable, reportTable, type ReportColumn, type ReportTable } from './reportList'

export const RETURN_TITLE = 'Rendite und Geldfluss'
export const RETURN_EMPTY = 'Noch keine Kaltmiete, Zahlung oder Kostenposition erfasst. Der Bericht füllt sich, sobald eine davon da ist.'
// Was sich unter „Kauf“ eintragen lässt, damit eine Rendite dasteht, zugleich das Sprungziel (focus.ts)
export type MissingPurchase = 'purchase' | 'purchaseRented' | 'purchaseCosts'
const PURCHASE_BUTTONS: Record<MissingPurchase, string> = { purchase: 'Kaufpreis eintragen', purchaseRented: 'Kaufpreis des vermieteten Teils eintragen', purchaseCosts: 'Kaufnebenkosten eintragen' }
export const purchaseButton = (missing: MissingPurchase | null): string => (missing === null ? 'Kaufpreis bearbeiten' : PURCHASE_BUTTONS[missing])

export type ReturnPart = { id: string; name: string; data: PropertyReturn }
export type ReturnBlock = {
  id: string
  name: string
  rows: ReturnRow[]
  // Dieselben Zeilen für die Datei, mit allen Namen in den Hinweisen
  fileRows: ReturnRow[]
  table: ReportTable
  cash: CashView
  // Die Rendite des letzten vollen Jahres, für die zugeklappte Zeile
  sum: string
  gap: string
  missing: MissingPurchase | null
}
export type ReturnView = { rows: ReturnRow[]; fileRows: ReturnRow[]; table: ReportTable; cash: CashView; blocks: ReturnBlock[]; years: string; gap: string; missing: MissingPurchase | null; open: { id: string; name: string; missing: MissingPurchase }[]; several: boolean; silent: string[] }

const COLUMNS: readonly ReportColumn<ReturnSpan>[] = [
  { label: 'Jahr', lines: (r) => [spanText({ from: r.year, to: r.yearTo })] },
  { label: 'Kaltmiete', num: true, lines: (r) => [amount(r.rentCents)] },
  { label: 'Kaufpreis', num: true, lines: (r) => [amount(r.priceCents)] },
  { label: 'Mietrendite vor Kosten', num: true, lines: (r) => [yieldText(r.yieldHundredths)] },
  {
    label: 'Mietrendite nach Kosten', num: true,
    lines: (r) => [yieldText(r.netHundredths), r.net ? `${amount(r.net.rentCents - r.net.costsCents)} ÷ ${amount(r.net.baseCents)}` : ''],
  },
  { label: 'Hinweis', lines: (r) => [r.notes.join(' ')] },
]
const tableOf = (label: string, rows: readonly ReturnRow[]): ReportTable => reportTable(label, COLUMNS, mergeGaps(rows), (r) => String(r.year))

export const returnYears = (parts: readonly ReturnPart[]): number[] => [...new Set(parts.flatMap((p) => [...p.data.years, ...p.data.cash].map((y) => y.year)))].sort((a, b) => a - b)

const cashPart = (p: ReturnPart) => ({ id: p.id, name: p.name, years: p.data.cash, ...(p.data.loanEnds ? { loanEnds: p.data.loanEnds } : {}), ...(p.data.ownedFrom ? { ownedFrom: p.data.ownedFrom } : {}) })
const filled = (b: Pick<ReturnBlock, 'rows' | 'cash'>): boolean => b.rows.length > 0 || b.cash.rows.length > 0

export function returnView(parts: readonly ReturnPart[], range: YearRange | null, grouped: boolean, place: string, estimates = false): ReturnView {
  // Der Name wie in der Seitenleiste, auch bei einem Objekt ohne Namen
  const named = parts.map((p): PropertyReturn => ({ ...p.data, propertyName: p.name }))
  const rowsOf = (list: readonly PropertyReturn[], allNames = false): ReturnRow[] => returnRows(list, allNames).filter((r) => inRange(r.year, range))
  const several = named.length > 1
  const each = parts.map((p, i): ReturnBlock => {
    const data = named[i]
    const rows = data ? rowsOf([data]) : []
    // Voll ist ein Jahr nur mit ganzer Besitzzeit und erfasster Miete; gibt es keines, sagt die Zeile, was dem gezeigten fehlt
    const partial = new Map(p.data.years.filter((y) => y.running || y.from || y.to || y.rentFrom).map((y) => [y.year, y.running ? ' (laufendes Jahr)' : ' (Teiljahr)']))
    const rated = rows.filter((r) => r.yieldHundredths !== null)
    const last = rated.filter((r) => !partial.has(r.year)).at(-1) ?? rated.at(-1)
    // Das jüngste Jahr entscheidet, denn nach ihm richtet sich, was heute einzutragen ist
    const gap = p.data.years.filter((y) => inRange(y.year, range) && (y.gap === 'price' || y.gap === 'rentedPrice')).at(-1)?.gap
    const netGap = p.data.years.filter((y) => inRange(y.year, range) && (y.netGap === 'purchaseCosts' || y.netGap === 'wholePrice')).at(-1)?.netGap
    return {
      id: p.id, name: p.name, rows, fileRows: rows, table: tableOf(`${RETURN_TITLE}: ${p.name}`, rows), cash: cashView([cashPart(p)], range, p.name, estimates),
      sum: last ? `Mietrendite vor Kosten ${last.year}${partial.get(last.year) ?? ''}: ${yieldText(last.yieldHundredths)}` : 'ohne Rendite',
      gap: archiveGapText(p.data.archivedOn, rows.map((r) => r.year), range, 'Kaltmiete'),
      missing: gap === 'price' ? 'purchase' : gap === 'rentedPrice' ? 'purchaseRented' : netGap === 'purchaseCosts' ? 'purchaseCosts' : netGap === 'wholePrice' ? 'purchase' : null,
    }
  })
  const rows = rowsOf(named)
  const cash = cashView(parts.map(cashPart), range, place, estimates)
  const years = [...rows, ...cash.rows].map((r) => r.year)
  const only = several ? undefined : each[0]
  return {
    rows, fileRows: rowsOf(named, true), table: tableOf(`${RETURN_TITLE}: ${place}`, rows), cash, blocks: several && grouped ? each.filter(filled) : [],
    years: years.length > 0 ? spanText({ from: Math.min(...years), to: Math.max(...years) }) : '', gap: only?.gap ?? '', missing: only?.missing ?? null, several,
    // Ohne Abschnitte je Objekt der einzige Weg zum Eintragen
    open: several && !grouped ? each.flatMap((b) => (b.missing ? [{ id: b.id, name: b.name, missing: b.missing }] : [])) : [],
    silent: several ? each.filter((b) => !filled(b)).map((b) => b.name) : [],
  }
}

export const silentReturnText = (v: Pick<ReturnView, 'silent'>): string | null => (v.silent.length > 0 ? `Ohne Kaltmiete, Zahlungen und Kosten in diesen Jahren: ${nameList(v.silent)}.` : null)

export function returnPrint(v: ReturnView, place: string, facts: PrintList['facts']): PrintList {
  const silent = silentReturnText(v)
  return {
    title: RETURN_TITLE, facts, columns: v.table.columns, rows: [], intro: [`${RETURN_FORMULA}.`, `${NET_FORMULA}.`],
    sections: [
      ...(v.rows.length > 0 ? [printTable(v.table, `${place} · ${v.years}`, [...(silent ? [silent] : []), ...(v.gap ? [v.gap] : []), RETURN_NOTE], shortTable(v.table))] : []),
      ...cashPrint(v.cash, place, v.several, true),
      ...v.blocks.flatMap((b) => [...(b.rows.length > 0 ? [printTable(b.table, b.name, b.gap ? [b.gap] : [], shortTable(b.table))] : []), ...cashPrint(b.cash, b.name, false, false)]),
    ],
  }
}

// Nach Objekt gruppiert je Objekt seine Zeilen, ohne Summe über alle: Wer die Spalte summiert, zählte sonst doppelt
export const returnFileBlocks = (v: ReturnView, place: string): { name: string; rows: readonly ReturnRow[]; cashRows: readonly CashRow[] }[] =>
  (v.blocks.length > 0 ? v.blocks : [{ name: place, fileRows: v.fileRows, cash: v.cash }]).map((b) => ({ name: b.name, rows: b.fileRows, cashRows: b.cash.fileRows }))
