// Die Datei „Rendite und Geldfluss“ (#1148), geschrieben von der Seite „Berichte“; die Form wie jede CSV-Datei (csv.ts). Die Kopfzeile
// fällt ab 1.0 unter die Zusage (#447, export-zusage.test.ts), deshalb in shared/: Neue Spalten der weiteren Schritte kommen ans Ende.
import { INCOME_LINES, type CashLine, type CashRow } from './cashFlow.ts'
import { euro, textField } from './csv.ts'
import { ESTIMATE_WORD } from './loanEstimate.ts'
import { yieldNumber, type ReturnRow } from './propertyReturn.ts'

// Eigene Namen statt der Beschriftungen der Ansicht: Die dürfen sich ändern, die Spalten nicht
// Die Kosten in der Reihenfolge der ersten Fassung; neue Zeilen stehen mit den Spalten der Darlehen am Ende
const COST_COLUMNS = ['taxCosts', 'withdrawal', 'costsBeforePurchase', 'financing', 'reserve', 'private'] as const satisfies readonly CashLine[]
const CASH_COLUMNS: Record<(typeof INCOME_LINES)[number] | (typeof COST_COLUMNS)[number], string> = {
  rent: 'Mieten und Vorauszahlungen', backPayments: 'Nachzahlungen', refunds: 'Ausgezahlte Guthaben', offsetBefore: 'Verrechnete Hauswartvergütung', claims: 'Sonstige Forderungen',
  beforePurchase: 'Eingegangen vor Kauf', acquirer: 'Miete des Erwerbers', taxCosts: 'Kosten laut Steuerübersicht', withdrawal: 'Aus der Rücklage bezahlt',
  costsBeforePurchase: 'Bezahlt vor Kauf', financing: 'Vermutlich Finanzierung', reserve: 'Zuführung zur Rücklage', private: 'Privater Teil',
}
const CASH_HEADER = [...INCOME_LINES.map((k) => CASH_COLUMNS[k]), 'Einnahmen', ...COST_COLUMNS.map((k) => CASH_COLUMNS[k]), 'Kosten', 'Geldfluss vor Finanzierung'].map((c) => `${c} (EUR)`)

export const RETURN_CSV_HEADER = 'Jahr;Objekt;Kaltmiete (EUR);Kaufpreis (EUR);Mietrendite vor Kosten (%);Hinweis;' +
  `Kaltmiete nach Kosten (EUR);Kaufpreis mit Kaufnebenkosten (EUR);Mietrendite nach Kosten (%);${CASH_HEADER.join(';')};Hinweis zum Geldfluss;` +
  'Zugeordnete Zinsen (EUR);Zugeordnete andere Finanzierungskosten (EUR);Zinsen (EUR);Tilgung (EUR);Sondertilgung (EUR);Andere Finanzierungskosten (EUR);Geldfluss nach Raten (EUR);Deckung der Raten (%);Privater Teil der Darlehen (EUR);Herkunft'

const cents = (v: number | null | undefined): string => (v == null ? '' : euro(v))
const percent = (v: number | null | undefined): string => (v == null ? '' : yieldNumber(v))

export function propertyReturnCsv(blocks: readonly { name: string; rows: readonly ReturnRow[]; cashRows: readonly CashRow[] }[]): string {
  const lines = blocks.flatMap(({ name, rows, cashRows }) => [...new Set([...rows, ...cashRows].map((r) => r.year))].sort((a, b) => a - b).map((year) => {
    const r = rows.find((x) => x.year === year)
    const c = cashRows.find((x) => x.year === year)
    return [
      String(year), textField(name), cents(r?.rentCents), cents(r?.priceCents), percent(r?.yieldHundredths), textField(r?.notes.join(' ') ?? ''),
      cents(r?.net && r.net.rentCents - r.net.costsCents), cents(r?.net?.baseCents), percent(r?.netHundredths),
      // Ohne eine einzige Zahlung sind die Einnahmen unbekannt, also leer
      ...INCOME_LINES.map((k) => cents(c && c.incomeCents !== null ? c.lines?.[k] : null)), cents(c?.incomeCents), ...COST_COLUMNS.map((k) => cents(c?.lines?.[k])), cents(c?.costsCents), cents(c?.flowCents),
      textField(c?.notes.join(' ') ?? ''),
      // Ohne Darlehen und andere Finanzierungskosten leer
      ...(c?.withLoans && c.after ? [
        cents(c.lines?.loanInterest), cents(c.lines?.loanOther), cents(c.after.interestCents), cents(c.after.principalCents), cents(c.after.extraCents), cents(c.after.otherCents), cents(c.after.leftCents),
        percent(c.after.coverageHundredths), cents(c.after.restCents),
        // Zinsen, Tilgung und alles daraus: „Schätzung“, sobald ein Darlehen geschätzt ist
        c.after.origin === null ? '' : c.after.origin === 'bank' ? 'Bank' : ESTIMATE_WORD,
      ] : Array.from({ length: 10 }, () => '')),
    ].join(';')
  }))
  return `\ufeff${[RETURN_CSV_HEADER, ...lines].join('\r\n')}\r\n`
}
