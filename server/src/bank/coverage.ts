// Ist ein Konto lückenlos eingelesen (#188)? Die Importe eines Kontos schließen an, wenn der nächste spätestens am
// Folgetag des vorigen beginnt und sein Anfangssaldo gleich dem Endsaldo des vorigen ist. Gesucht ist der längste
// anschließende Zeitraum bis zum jüngsten Auszug. Wortlaut in der Oberfläche: „Konto lückenlos eingelesen vom … bis …“,
// nie „Einnahmen vollständig“.
//
// Importe ohne Salden (camt.052, deren Saldo vorgemerkte Umsätze enthalten kann) zählen nicht mit, ebenso eine CSV-Datei: Sie
// nennt Tage ohne Umsatz nicht. Hat keiner Salden,
// ist nichts zu sagen (`null`).

import { compareText } from '../apportion.ts'
import type { BankOpenDays } from '../../../shared/types.ts'
import type { BankImport } from './model.ts'

// Ein Kalendertag 'JJJJ-MM-TT' plus `days` Tage, in UTC. Reine Datumsrechnung, ohne Feiertage.
export const addIsoDays = (date: string, days: number): string =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)

export type Coverage = { from: string; to: string } | { gapAfter: string; gapBefore: string }

export function coverageOf(imports: readonly BankImport[]): Coverage | null {
  const balanced = imports.filter((i) => i.format !== 'csv' && i.openingBalanceCents !== null && i.closingBalanceCents !== null)
  // Ein Auszug, der ganz in einem anderen liegt (etwa März neben Februar bis März), sagt nichts Neues über die Lücken;
  // bei gleichem Zeitraum bleibt der erste. Ohne diese Regel stieße die Kette auf zwei Auszüge mit gleichem Ende.
  const contained = (i: BankImport, k: number): boolean => balanced.some((o, j) => j !== k
    && compareText(o.fromDate, i.fromDate) <= 0 && compareText(i.toDate, o.toDate) <= 0
    && (o.fromDate !== i.fromDate || o.toDate !== i.toDate || j < k))
  const withBalances = balanced.filter((i, k) => !contained(i, k))
    .sort((a, b) => compareText(a.toDate, b.toDate) || compareText(a.fromDate, b.fromDate))
  let current = withBalances[withBalances.length - 1]
  if (!current) return null
  let from = current.fromDate
  const to = current.toDate
  for (let i = withBalances.length - 2; i >= 0; i--) {
    const previous = withBalances[i]
    if (!previous) break
    const joins = compareText(current.fromDate, addIsoDays(previous.toDate, 1)) <= 0 && previous.closingBalanceCents === current.openingBalanceCents
    if (!joins) {
      // Ein Auszug, der ganz im schon gedeckten Zeitraum liegt (etwa ein Monatsauszug neben den Tagesauszügen), bricht
      // die Kette nicht.
      if (compareText(previous.fromDate, from) >= 0) continue
      return { gapAfter: previous.toDate, gapBefore: current.fromDate }
    }
    if (compareText(previous.fromDate, from) < 0) from = previous.fromDate
    current = previous
  }
  return { from, to }
}

// Ausgelassene Tage einer CSV-Datei (#1018) oder eines Tagesberichts (camt.052, #1321): Ohne Salden fiele sonst niemandem auf,
// dass Umsätze fehlen, wenn die nächste Datei erst danach beginnt. Ein Tag mit gebuchten Umsätzen ist da, wenn er eingelesen ist
// oder ein Auszug mit Salden über ihn hinweggeht (die Bank hat den Umsatz dann an einem anderen Tag gebucht). Stand dort nur
// Vorgemerktes, genügt jede Datei über den Tag hinweg; damit die nächste das ist, soll sie beim letzten bekannten Tag davor beginnen.
// `late`: Ein anderer Import beginnt erst nach einem offenen Tag, vorher ist nur die nächste Datei abzuwarten.
type OpenDaysImport = Pick<BankImport, 'id' | 'format' | 'fromDate' | 'toDate' | 'openingBalanceCents' | 'closingBalanceCents' | 'importedAt' | 'skippedDays'>

export function openDaysOf(imports: readonly OpenDaysImport[], known: ReadonlySet<string>): BankOpenDays | undefined {
  const balanced = imports.filter((o) => o.format !== 'csv' && o.openingBalanceCents !== null && o.closingBalanceCents !== null)
  // Der letzte Tag zählt nur bei einem Auszug über genau diesen Tag oder wenn der nächste mit demselben Saldo anschließt: Ein Ende
  // um 00:00 Uhr steht hier als Folgetag, ohne ihn zu enthalten.
  const settled = (day: string): boolean => balanced.some((o) => o.fromDate <= day && day <= o.toDate
    && (day < o.toDate || o.fromDate === o.toDate || balanced.some((n) => n.toDate > day && n.fromDate === addIsoDays(day, 1) && n.openingBalanceCents === o.closingBalanceCents)))
  const passedOver = (i: OpenDaysImport, day: string): boolean => {
    const others = imports.filter((o) => o.id !== i.id && !o.skippedDays?.some((s) => s.day === day))
    if (others.some((o) => o.fromDate <= day && day <= o.toDate)) return true
    // Vorgemerktes als älteste Zeile, davor war nichts eingelesen: Eine Datei ab diesem Tag beginnt mit dem ersten gebuchten danach
    if (i.fromDate < day || imports.some((o) => o.fromDate < day && o.importedAt <= i.importedAt)) return false
    const next = [...known].filter((k) => k > day).sort(compareText)[0]
    return next !== undefined && others.some((o) => o.importedAt > i.importedAt && o.fromDate <= next && day <= o.toDate)
  }
  const open = new Map<string, string>()
  let late = false
  for (const i of imports) {
    for (const { day, pendingOnly } of i.skippedDays ?? []) {
      if (known.has(day) || settled(day) || (pendingOnly && passedOver(i, day))) continue
      if (!pendingOnly) open.set(day, day)
      else if (!open.has(day)) open.set(day, [...known].filter((k) => k < day).sort(compareText).at(-1) ?? day)
      late ||= imports.some((o) => o.id !== i.id && o.fromDate > day)
    }
  }
  const [from] = [...open.values()].sort(compareText)
  return from === undefined ? undefined : { days: [...open.keys()].sort(compareText), from, ...(late ? { late: true } : {}) }
}
