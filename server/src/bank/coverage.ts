// Ist ein Konto lückenlos eingelesen (#188)? Die Importe eines Kontos schließen an, wenn der nächste spätestens am
// Folgetag des vorigen beginnt und sein Anfangssaldo gleich dem Endsaldo des vorigen ist. Gesucht ist der längste
// anschließende Zeitraum bis zum jüngsten Auszug. Wortlaut in der Oberfläche: „Konto lückenlos eingelesen vom … bis …“,
// nie „Einnahmen vollständig“.
//
// Überlappen sich zwei Auszüge nur teilweise (#1383), liegt der Anfangssaldo des späteren Tage vor dem Endsaldo des früheren.
// Er schließt dann an, wenn er dem Saldo des früheren am Tag davor gleicht: dessen Anfangssaldo plus die eingelesenen Umsätze
// (`days`, die Tagessummen des Kontos) vor dem Beginn des späteren. Das gilt nur, wenn die Salden des früheren mit diesen
// Umsätzen selbst aufgehen; fehlt einer, steht einer doppelt da oder ist etwas nachgebucht, bleibt es eine Lücke. Gleichen
// sich schon die Salden an den Enden, gilt das weiter wie vor #1383, mit oder ohne Überlappung. Eine solche Lücke nennt die Tage der Überlappung (`overlapping`), denn ein „vor dem“ vor dem „nach dem“
// sagte nichts.
//
// Importe ohne Salden (camt.052, deren Saldo vorgemerkte Umsätze enthalten kann) zählen nicht mit, ebenso eine CSV-Datei: Sie
// nennt Tage ohne Umsatz nicht. Hat keiner Salden,
// ist nichts zu sagen (`null`).

import { compareText } from '../apportion.ts'
import type { BankOpenDays } from '../../../shared/types.ts'
import type { BankDay, BankImport } from './model.ts'

// Ein Kalendertag 'JJJJ-MM-TT' plus `days` Tage, in UTC. Reine Datumsrechnung, ohne Feiertage.
export const addIsoDays = (date: string, days: number): string =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)

export type Coverage = { from: string; to: string } | { gapAfter: string; gapBefore: string; overlapping?: true }

type DaySum = Pick<BankDay, 'date' | 'importId' | 'creditCents' | 'debitCents'>

// Schließt `later` in der Überlappung an `earlier` an? Manche Banken datieren den Anfangssaldo auf den Vortag (MT940 mit
// :60F:, camt.053 mit PRCD statt FrToDt; wie `balanceBefore` in importPlan.ts): Dann gehört der erste Tag des Auszugs nicht zu
// seinen Umsätzen. Dem Import sieht man das nicht an, deshalb gelten beide Lesarten; es muss ja der Saldo auf den Cent passen.
function joinsInOverlap(earlier: BankImport, later: BankImport, days: readonly DaySum[], startOf: ReadonlyMap<string, string>): boolean {
  const [opening, closing] = [earlier.openingBalanceCents, earlier.closingBalanceCents]
  if (opening === null || closing === null || later.openingBalanceCents === null) return false
  const within = days.filter((d) => compareText(earlier.fromDate, d.date) <= 0 && compareText(d.date, earlier.toDate) <= 0)
  // Nachgebuchtes steht später auf dem Konto, als sein Buchungstag sagt: Dann ist der Saldo vor einem Tag unbekannt
  if (within.some((d) => compareText(d.date, startOf.get(d.importId) ?? '') < 0)) return false
  const net = (list: readonly DaySum[]): number => list.reduce((sum, d) => sum + d.creditCents - d.debitCents, opening)
  const own = [within, within.filter((d) => compareText(d.date, earlier.fromDate) > 0)]
  // Der Anfangssaldo des späteren: am Morgen seines ersten Tages oder am Abend (Vortag)
  const until = [later.fromDate, addIsoDays(later.fromDate, 1)]
  return own.some((counted) => net(counted) === closing && until.some((before) => net(counted.filter((d) => compareText(d.date, before) < 0)) === later.openingBalanceCents))
}

// `days`: die Tagessummen aller Importe des Kontos, private Umsätze eingeschlossen; ohne sie gilt jede teilweise Überlappung als Lücke.
export function coverageOf(imports: readonly BankImport[], days: readonly DaySum[] = []): Coverage | null {
  const startOf = new Map(imports.map((i) => [i.id, i.fromDate]))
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
    // Gleiche Salden an den Enden genügen wie bisher, auch wenn der spätere vor dem Ende des früheren beginnt: Das ist meist nur
    // ein auf den Vortag datierter Anfangssaldo, und kein Konto soll deshalb eine Lücke bekommen. Passen sie nicht, können die
    // Umsätze in der Überlappung noch anschließen (#1383).
    const overlaps = compareText(current.fromDate, previous.toDate) < 0
    const touches = compareText(current.fromDate, previous.toDate) <= 0
    if (!joins && !(touches && joinsInOverlap(previous, current, days, startOf))) {
      // Ein Auszug, der ganz im schon gedeckten Zeitraum liegt (etwa ein Monatsauszug neben den Tagesauszügen), bricht
      // die Kette nicht.
      if (compareText(previous.fromDate, from) >= 0) continue
      return overlaps ? { gapAfter: current.fromDate, gapBefore: previous.toDate, overlapping: true } : { gapAfter: previous.toDate, gapBefore: current.fromDate }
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
