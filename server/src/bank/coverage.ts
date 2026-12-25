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

// `unbalanced` (#1384): Die Auszüge schließen aneinander an (`chain`), aber in einem ergeben Anfangssaldo plus eingelesene Umsätze
// nicht den Endsaldo; `differenceCents` ist das Eingelesene minus das laut Salden Erwartete (negativ: es fehlt etwas).
export type Unbalanced = { fromDate: string; toDate: string; fileName: string; differenceCents: number }
export type Coverage = { from: string; to: string } | { gapAfter: string; gapBefore: string; overlapping?: true } | { unbalanced: Unbalanced; chain: { from: string; to: string } }

type DaySum = Pick<BankDay, 'date' | 'importId' | 'creditCents' | 'debitCents'>

// Geht ein Auszug mit den eingelesenen Umsätzen auf (#1384)? Die Differenz, wenn sicher nicht; `null`, wenn er aufgeht oder es
// sich nicht sicher sagen lässt. **Kein Fehlalarm geht vor**: Der erste Tag darf fehlen (Anfangssaldo auf dem Vortag), der
// letzte ebenso (Ende um 00:00 Uhr steht als Folgetag da). Unsicher ist es, sobald im Zeitraum etwas steht, das nicht aus einem
// Auszug mit Salden stammt (CSV, Tagesbericht: dort kann Vorgemerktes stehen), etwas nachgebucht ist (ein Tag vor dem Beginn
// seines Imports), ein Import einen Tag ausgelassen hat oder ein Import ohne Buchungstage dasteht (Fassung vor den Tagessummen).
function unbalancedOf(i: BankImport, days: readonly DaySum[], imports: ReadonlyMap<string, BankImport>): number | null {
  if (i.openingBalanceCents === null || i.closingBalanceCents === null) return null
  const within = days.filter((d) => compareText(i.fromDate, d.date) <= 0 && compareText(d.date, i.toDate) <= 0)
  const skipped = (o: BankImport): boolean => (o.skippedDays ?? []).some((x) => compareText(i.fromDate, x.day) <= 0 && compareText(x.day, i.toDate) <= 0)
  if ([...imports.values()].some(skipped)) return null
  for (const d of within) {
    const owner = imports.get(d.importId)
    if (!owner || owner.format === 'csv' || owner.format === 'camt.052' || owner.openingBalanceCents === null || owner.closingBalanceCents === null) return null
    if (compareText(d.date, owner.fromDate) < 0 || compareText(d.date, owner.toDate) > 0) return null
  }
  // Was dieser Import selbst außerhalb seines Zeitraums gebracht hat, fehlt in der Rechnung über seine Tage
  if (days.some((d) => d.importId === i.id && (compareText(d.date, i.fromDate) < 0 || compareText(d.date, i.toDate) > 0))) return null
  const expected = i.closingBalanceCents - i.openingBalanceCents
  const net = (list: readonly DaySum[]): number => list.reduce((sum, d) => sum + d.creditCents - d.debitCents, 0)
  // Sicher zum Auszug gehört nur, was er selbst zu seinen inneren Tagen gebracht hat. Am ersten und am letzten Tag kann jede Zeile
  // dazugehören oder nicht (Anfangssaldo auf dem Vortag, Ende um 00:00 Uhr als Folgetag), und was ein anderer Auszug zu einem Tag
  // gebracht hat, ist entweder dasselbe (er wurde zuerst eingelesen) oder dort nachgebucht. Nur wenn keine Auswahl dieser Zeilen
  // aufgeht, fehlt sicher etwas oder steht doppelt da; bei zu vielen solchen Zeilen bleibt es ungesagt.
  const sure = (d: DaySum): boolean => d.importId === i.id && d.date !== i.fromDate && d.date !== i.toDate
  const inner = net(within.filter(sure))
  const open = within.filter((d) => !sure(d)).map((d) => d.creditCents - d.debitCents).filter((cents) => cents !== 0)
  if (open.length > 12) return null
  for (let pick = 0; pick < 1 << open.length; pick++) {
    if (open.reduce((sum, cents, k) => (pick & (1 << k) ? sum + cents : sum), inner) === expected) return null
  }
  // Ein Auszug, der seinen Beginn zurückdatiert (camt.053 mit PRCD: der Tag des vorigen Endsaldos, über ein Wochenende auch Tage
  // davor): Schließt er mit seinem Anfangssaldo an den Endsaldo eines früheren an, zählen nur die Tage danach.
  for (const o of imports.values()) {
    if (o.id === i.id || o.closingBalanceCents !== i.openingBalanceCents || compareText(o.toDate, i.fromDate) < 0 || compareText(o.toDate, i.toDate) >= 0) continue
    const after = within.filter((d) => compareText(d.date, o.toDate) > 0)
    if (net(after) === expected || net(after.filter((d) => d.date !== i.toDate)) === expected) return null
  }
  return net(within) - expected
}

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

// `days`: die Tagessummen aller Importe des Kontos, private Umsätze eingeschlossen; ohne sie gilt jede teilweise Überlappung als
// Lücke, und ob die Auszüge mit ihren Umsätzen aufgehen, bleibt ungeprüft. `explained`: Importe, zu denen schon die Meldung über
// doppelte Umsätze (#1324) sagt, was los ist; ein Sachverhalt, eine Meldung.
export function coverageOf(imports: readonly BankImport[], given?: readonly DaySum[], explained: ReadonlySet<string> = new Set()): Coverage | null {
  const days = given ?? []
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
  if (given !== undefined) {
    const byId = new Map(imports.map((i) => [i.id, i]))
    // Der früheste Auszug der Kette, in dem es nicht aufgeht
    for (const i of [...balanced].sort((a, b) => compareText(a.fromDate, b.fromDate) || compareText(a.toDate, b.toDate))) {
      if (compareText(i.fromDate, from) < 0 || compareText(i.toDate, to) > 0 || explained.has(i.id)) continue
      const differenceCents = unbalancedOf(i, days, byId)
      if (differenceCents !== null) return { unbalanced: { fromDate: i.fromDate, toDate: i.toDate, fileName: i.fileName, differenceCents }, chain: { from, to } }
    }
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
