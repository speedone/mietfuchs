// Die Datei „Betriebskosten je m² im Verlauf“ (#1101). In shared/, weil seit #1144 auch die Seite „Berichte“ sie schreibt, für
// mehrere Objekte, gewählte Jahre und gefiltert; die Route mit `format=csv` ruft dieselbe Funktion.
import { euro, textField } from './csv.ts'
import { GROUP_LABEL, SELECTION_TOTAL, balanceNote, categoryCents, changeOf, hasNoCosts, heatingBlocked, perM2ChangeOf, perM2Cents, percentText, periodNotes, periodState, type CostPerAreaPeriod, type CostPerAreaReport } from './costPerArea.ts'

// BOM, Semikolon, deutsche Zahlen, Formelschutz wie die übrigen Dateien. Je Zeitraum eine Zeile je Kostenart, dann die
// Summen der Teile und die Gesamtkosten; je m² nur bei den Betriebskosten. Die Veränderung ist die des Betrags, bei der Summe
// der Betriebskosten die des Betrags je m² (ohne Fläche in beiden Zeiträumen keine).
export const COST_PER_AREA_HEADER = 'Zeitraum;von;bis;Stand;Teil;Kostenart;Betrag (EUR);Fläche (m²);je m² (EUR);Veränderung zum vorigen Zeitraum (%);Hinweis'
const area = (m2: number | null): string => (m2 === null ? '' : m2.toFixed(2).replace('.', ','))
const percent = (p: number | null): string => percentText(p).replace(/ %$/, '').replace(/^\+/, '')

// Mehrere Objekte (#1144): Die Spalte `Objekt` steht nur dann und am Ende, Summen nur je Objekt. `shown`: welche Zeiträume in die
// Datei kommen; die Veränderung vergleicht weiter mit dem davor. `narrowed`: Es stehen nur einzelne Kostenarten da. Die letzte Zeile
// heißt dann nicht „Gesamtkosten“, und der Hinweis der Summen sagt es.
export type CostPerAreaPart = { property: string; report: CostPerAreaReport; shown?: (p: CostPerAreaPeriod) => boolean }
export function costsPerAreaCsv(parts: readonly CostPerAreaPart[], several: boolean, narrowed = ''): string {
  const lines = parts.flatMap(({ property, report, shown }) => report.periods.flatMap((p, i) => (shown && !shown(p) ? [] : linesOf(report.periods[i - 1], p, narrowed)))
    .map((l) => (several ? `${l};${textField(property)}` : l)))
  return `\ufeff${[`${COST_PER_AREA_HEADER}${several ? ';Objekt' : ''}`, ...lines].join('\r\n')}\r\n`
}
export const costPerAreaCsv = (report: CostPerAreaReport): string => costsPerAreaCsv([{ property: report.propertyName, report }], false)

function linesOf(prev: CostPerAreaPeriod | undefined, p: CostPerAreaPeriod, narrowed: string): string[] {
  const head = [textField(p.label), p.from, p.to, periodState(p)]
  const notes = periodNotes(prev, p)
  if (p.problem !== undefined) return [[...head, '', '', '', '', '', '', textField([narrowed, ...notes].filter(Boolean).join('. '))].join(';')]
  const note = [narrowed, notes.join(' ')].filter(Boolean).join('. ')
  const line = (group: string, category: string, cents: number | null, perM2: number | null, change: number | null, hint = '') =>
    [...head, textField(group), textField(category), cents === null ? '' : euro(cents), area(p.areaM2), perM2 === null ? '' : euro(perM2), percent(change), textField(hint)].join(';')
  const total = narrowed === '' ? 'Gesamtkosten' : SELECTION_TOTAL
  if (narrowed !== '' && hasNoCosts(p)) return [line(total, '', null, null, null, note)]
  // Heizkosten und Gesamtkosten nach einer Umstellung der Heizperiode (#1174)
  const withHeating = (percent: number | null): number | null => (heatingBlocked(prev, p) ? null : percent)
  const changeIn = (group: string, category: string): number | null => {
    const percent = changeOf(prev, p, (x) => categoryCents(x, category))
    return group === 'heating' ? withHeating(percent) : percent
  }
  const has = (group: string): boolean => narrowed === '' || p.categories.some((c) => c.group === group)
  return [
    ...p.categories.map((c) => (c.group === 'balance'
      ? line(GROUP_LABEL.balance, c.category, c.cents, null, null, balanceNote(c.cents))
      : line(GROUP_LABEL[c.group], c.category, c.cents, c.group === 'operating' ? perM2Cents(c.cents, p.areaM2) : null, changeIn(c.group, c.category)))),
    ...(has('operating') ? [line(GROUP_LABEL.operating, 'Summe', p.operatingCents, perM2Cents(p.operatingCents, p.areaM2), perM2ChangeOf(prev, p), narrowed)] : []),
    ...(p.heatingCents !== 0 ? [line(GROUP_LABEL.heating, 'Summe', p.heatingCents, null, withHeating(changeOf(prev, p, (x) => x.heatingCents)), narrowed)] : []),
    ...(p.notAllocableCents !== 0 ? [line(GROUP_LABEL.notAllocable, 'Summe', p.notAllocableCents, null, changeOf(prev, p, (x) => x.notAllocableCents), narrowed)] : []),
    line(total, '', p.totalCents, null, withHeating(changeOf(prev, p, (x) => x.totalCents)), note),
  ]
}
