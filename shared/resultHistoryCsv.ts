// Die Datei „Ergebnisse der Abrechnungen über die Jahre“ (#1109). In shared/, weil seit #1144 auch die Seite „Berichte“ sie
// schreibt, für mehrere Objekte, gewählte Jahre und gefiltert; die Route mit `format=csv` ruft dieselbe Funktion.
import { euro, textField } from './csv.ts'
import { RESULT_HISTORY_CSV_HEADER, coverageText, periodStand, type ResultHistoryCell, type ResultHistoryReport } from './resultHistory.ts'

const day = (iso: string): string => iso.split('-').reverse().join('.')
const money = (cents: number | null): string => (cents === null ? '' : euro(cents))

// Der Hinweis einer Zelle: ohne Abrechnung, ohne Ergebnis, Fehler, Nachzahlung über einer Monatsrate
export function cellNotes(c: ResultHistoryCell): string[] {
  const notes: string[] = []
  if (c.unsettled) notes.push(`ohne Abrechnung: ${c.unsettled.reason}`)
  for (const e of c.entries) {
    const what = e.kind === 'heating' ? `Heizkosten${e.plantName ? ` ${e.plantName}` : ''}` : 'Betriebskosten'
    if (e.caveat === 'running') notes.push(`${what}: ${e.kind === 'heating' ? 'Heizperiode' : 'Zeitraum'} läuft noch`)
    if (e.caveat === 'noCosts') notes.push(`${what}: noch keine Kosten erfasst`)
    if (e.caveat === 'undistributed') notes.push(`${what}: Kosten noch nicht verteilt`)
    if (e.caveat === 'errors') notes.push(`${what}: Abrechnung enthält noch Fehler, Ergebnis vorläufig`)
  }
  if (c.aboveMonthly) notes.push(`Nachzahlung über einer monatlichen Vorauszahlung${c.monthlySource === 'today' ? ' (laut heutiger Staffel)' : ''}`)
  return notes
}

// BOM, Semikolon, CRLF, deutsche Beträge, Textfelder gegen Formeln entschärft. Je Zeitraum eine Zeile je Mietverhältnis der
// Übersicht, dann die Summe des Zeitraums mit der Deckung. Ergebnis mit dem Vorzeichen der Abrechnung (positiv Guthaben).
// Mehrere Objekte (#1144): Die Spalte `Objekt` steht nur dann und am Ende, Summen nur je Objekt. `narrowed`: Der Hinweis der Zeile
// „Summe“ sagt, dass sie nur Gefiltertes enthält. Hat noch keine Abrechnung ein Ergebnis, ist die Summe leer, nicht 0,00.
export function resultHistoriesCsv(parts: readonly { property: string; report: ResultHistoryReport }[], several: boolean, narrowed = ''): string {
  const lines = parts.flatMap(({ property, report }) => linesOf(report, narrowed).map((l) => (several ? `${l};${textField(property)}` : l)))
  return `\ufeff${[`${RESULT_HISTORY_CSV_HEADER}${several ? ';Objekt' : ''}`, ...lines].join('\r\n')}\r\n`
}
export const resultHistoryCsv = (r: ResultHistoryReport): string => resultHistoriesCsv([{ property: r.propertyName, report: r }], false)

function linesOf(r: ResultHistoryReport, narrowed: string): string[] {
  const lines: string[] = []
  r.periods.forEach((p, i) => {
    const head = [textField(p.label), day(p.from), day(p.to), periodStand(p)]
    for (const t of r.tenants) {
      const c = t.cells[i]
      if (!c) continue
      lines.push([
        ...head, textField(t.tenancyId), textField(t.tenantName), textField(t.unitName), money(c.costsCents), money(c.prepaymentCents),
        money(c.operatingCents), money(c.heatingCents), money(c.balanceCents), money(c.unsettled ? null : c.monthlyPrepaymentCents), '', textField(cellNotes(c).join('; ')),
      ].join(';'))
    }
    const { operating, heating, total } = p.sums
    const sum = (s: typeof total, cents: number): string => money(s.count > 0 ? cents : null)
    const notes = [...p.problems, ...(p.deviation ? [p.deviation] : [])].join(' ')
    lines.push([
      ...head, '', 'Summe', '', sum(total, total.costsCents), sum(total, total.prepaymentCents), sum(operating, operating.balanceCents),
      sum(heating, heating.balanceCents), sum(total, total.balanceCents), '', coverageText(p.coverageTenths).replace(/ %$/, ''), textField([narrowed, notes].filter(Boolean).join('. ')),
    ].join(';'))
  })
  return lines
}
