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
import { purposeKey } from './statement.ts'
import type { BankForeignDay, BankOpenDays } from '../../../shared/types.ts'
import type { BankDay, BankImport, BankTransaction } from './model.ts'

// Ein Kalendertag 'JJJJ-MM-TT' plus `days` Tage, in UTC. Reine Datumsrechnung, ohne Feiertage.
export const addIsoDays = (date: string, days: number): string =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)

// `unbalanced` (#1384): Die Auszüge schließen aneinander an (`chain`), aber in einem ergeben Anfangssaldo plus eingelesene Umsätze
// nicht den Endsaldo; `differenceCents` ist das Eingelesene minus das laut Salden Erwartete. **Das Vorzeichen sagt nicht, ob etwas
// fehlt oder doppelt dasteht**: Ein fehlender Ausgang macht es positiv wie ein doppelter Eingang. `candidate`: siehe `candidateOf`.
// Mit `fileName` am `candidate` (#1404) kam mindestens eine der gleichen Zeilen aus dieser CSV-Datei oder diesem Tagesbericht (`repeatedIn`).
export type Unbalanced = { fromDate: string; toDate: string; fileName: string; differenceCents: number; candidate?: { bookingDate: string; count: number; fileName?: string } }
export type Coverage = { from: string; to: string } | { gapAfter: string; gapBefore: string; overlapping?: true } | { unbalanced: Unbalanced; chain: { from: string; to: string } } | { lost: Lost }
// Tage, die nur ein inzwischen zurückgenommener Import gebracht hatte (#1403); `fileName`: ein vorhandener Import, dessen Datei sie enthält
export type Lost = { days: string[]; fileName: string }

type DaySum = Pick<BankDay, 'date' | 'importId' | 'entryCount' | 'creditCents' | 'debitCents'>

// Ein Anhaltspunkt zur Differenz: Steht im Zeitraum des Auszugs derselbe Umsatz über ihren Betrag samt Richtung mindestens
// zweimal da (gleicher Tag, gleicher Text, gleiche Gegenseite), kann einer davon der doppelte sein. Ein einzeln gespeicherter
// kann es nie sein: Fehlt ein Umsatz, zeigte er sonst auf einen richtigen, oft in Gegenrichtung. Passen verschiedene Umsätze,
// bleibt es ungesagt. Auch zwei gleiche können beide echt sein (zwei Mieten am selben Tag); der Satz fragt deshalb nur.
export function candidateOf(u: Unbalanced, transactions: readonly Pick<BankTransaction, 'bookingDate' | 'amountCents' | 'purpose' | 'counterpartyName'>[]): Unbalanced['candidate'] {
  const fitting = transactions.filter((t) => t.amountCents === u.differenceCents && compareText(u.fromDate, t.bookingDate) <= 0 && compareText(t.bookingDate, u.toDate) <= 0)
  const [first] = fitting
  if (!first || fitting.some((t) => t.bookingDate !== first.bookingDate || t.purpose !== first.purpose || t.counterpartyName !== first.counterpartyName)) return undefined
  return fitting.length < 2 ? undefined : { bookingDate: first.bookingDate, count: fitting.length }
}

// Die Tagessummen eines Kontos, einmal nach Datum geordnet: Jede Prüfung liest nur den Ausschnitt ihres Zeitraums, sonst wüchse
// die Laufzeit bei Tagesauszügen über Jahre mit dem Quadrat. `late`: Importe mit einer Zeile außerhalb ihres Zeitraums (Nachgebuchtes).
type DayIndex = {
  strays: readonly DaySum[] // Tagessummen außerhalb des Zeitraums ihres Imports: sicher nachgebucht
  between: (from: string, to: string) => readonly DaySum[]
  byId: ReadonlyMap<string, BankImport>
  late: readonly BankImport[]
  skipping: readonly BankImport[]
  byClosing: ReadonlyMap<number, readonly BankImport[]>
  repeated: readonly Repeated[]
  rowsOf: (d: DaySum) => number[] | null // die einzelnen Beträge eines Beitrags; `null`, wenn Privates darin nur als Summe steht
  onlyKnown: (i: BankImport) => boolean // seine Umsätze waren alle schon da (#1437), er brachte nur seine Salden
}
type Row = Pick<BankTransaction, 'bookingDate' | 'amountCents' | 'purpose' | 'counterpartyName' | 'counterpartyIban' | 'importId'>
// Derselbe Umsatz mehrfach (Tag, Betrag, Gegenseite), mindestens einmal aus einem Import ohne Salden. Den Text vergleicht es nur, wo die
// Gegenseite fehlt: Eine CSV-Datei schreibt ihn oft anders als der Auszug.
type Repeated = { date: string; cents: number; count: number; fileName: string; importIds: readonly string[] }
const withoutBalances = (i: BankImport): boolean => i.format === 'csv' || i.format === 'camt.052' || i.openingBalanceCents === null || i.closingBalanceCents === null
function sameParty(a: Row, b: Row): boolean {
  if (a.counterpartyIban !== null && b.counterpartyIban !== null) return a.counterpartyIban === b.counterpartyIban
  const [x, y] = [purposeKey(a.counterpartyName ?? ''), purposeKey(b.counterpartyName ?? '')]
  return x !== '' && y !== '' ? x.startsWith(y) || y.startsWith(x) : purposeKey(a.purpose) === purposeKey(b.purpose)
}
function repeatedOf(rows: readonly Row[], byId: ReadonlyMap<string, BankImport>): Repeated[] {
  const groups = new Map<string, Row[][]>()
  for (const r of rows) {
    const key = `${r.bookingDate}|${r.amountCents}`
    const parties = groups.get(key) ?? []
    const same = parties.find((list) => list.some((o) => sameParty(o, r)))
    if (same) same.push(r)
    else parties.push([r])
    groups.set(key, parties)
  }
  return [...groups.values()].flat().flatMap((same) => {
    const [first] = same
    // Der zuletzt gespeicherte Umsatz ist der, der dazukam
    const source = same.map((r) => byId.get(r.importId)).findLast((o) => o !== undefined && (o.format === 'csv' || o.format === 'camt.052'))
    return first && same.length > 1 && source ? [{ date: first.bookingDate, cents: first.amountCents, count: same.length, fileName: source.fileName, importIds: same.map((r) => r.importId) }] : []
  })
}
function indexDays(imports: readonly BankImport[], days: readonly DaySum[], rows: readonly Row[]): DayIndex {
  const sorted = [...days].sort((a, b) => compareText(a.date, b.date))
  // Die erste Stelle, deren Tag nicht vor `date` liegt (`after`: nicht bei oder vor `date`)
  const position = (date: string, after: boolean): number => {
    let [lo, hi] = [0, sorted.length]
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      const order = compareText(sorted[mid]?.date ?? '', date)
      if (order < 0 || (after && order === 0)) lo = mid + 1
      else hi = mid
    }
    return lo
  }
  const byId = new Map(imports.map((i) => [i.id, i]))
  const owners = new Set(sorted.map((d) => d.importId))
  const strays = sorted.filter((d) => {
    const owner = byId.get(d.importId)
    return owner !== undefined && (compareText(d.date, owner.fromDate) < 0 || compareText(d.date, owner.toDate) > 0)
  })
  const lateIds = new Set(strays.map((d) => d.importId))
  // Ebenso, wenn die Zeile schon über einen anderen Import da war und dieser sie nur bestätigt (#1437)
  for (const i of imports) if (i.skippedDays?.some((s) => s.known && (compareText(s.day, i.fromDate) < 0 || compareText(s.day, i.toDate) > 0))) lateIds.add(i.id)
  const byClosing = new Map<number, BankImport[]>()
  for (const i of imports) {
    if (i.closingBalanceCents === null) continue
    const list = byClosing.get(i.closingBalanceCents)
    if (list) list.push(i)
    else byClosing.set(i.closingBalanceCents, [i])
  }
  return {
    strays,
    between: (from, to) => sorted.slice(position(from, false), position(to, true)),
    byId,
    late: imports.filter((i) => lateIds.has(i.id)),
    skipping: imports.filter((i) => i.skippedDays?.some((x) => !x.known)),
    byClosing,
    repeated: repeatedOf(rows, byId),
    rowsOf: (d) => {
      const own = rows.filter((r) => r.importId === d.importId && r.bookingDate === d.date).map((r) => r.amountCents)
      return own.reduce((sum, cents) => sum + cents, 0) === d.creditCents - d.debitCents && own.length >= d.entryCount ? own : null
    },
    onlyKnown: (i) => !owners.has(i.id) && i.skippedDays?.some((s) => s.known) === true,
  }
}

// Geht ein Auszug mit den eingelesenen Umsätzen auf (#1384)? Die Differenz, wenn sicher nicht; `null`, wenn er aufgeht oder es
// sich nicht sicher sagen lässt. **Kein Fehlalarm geht vor**: Der erste Tag darf fehlen (Anfangssaldo auf dem Vortag), der
// letzte ebenso (Ende um 00:00 Uhr steht als Folgetag da). Unsicher ist es, sobald im Zeitraum etwas steht, das nicht aus einem
// Auszug mit Salden stammt (CSV, Tagesbericht: dort kann Vorgemerktes stehen), etwas nachgebucht ist, ein Import einen Tag
// ausgelassen hat oder ein Import ohne Buchungstage dasteht (Fassung vor den Tagessummen). Steht nur etwas aus einer CSV-Datei oder
// einem Tagesbericht dort, kann `repeatedIn` trotzdem eine doppelte Zahlung nennen (#1404).
// Eine nicht übernommene Buchung in fremder Währung, deren Tag außerhalb des Auszugs liegt (#1387), fehlt mit genau ihrem Rest.
type Off = Pick<Unbalanced, 'differenceCents' | 'candidate'>
function unbalancedOf(i: BankImport, index: DayIndex): Off | null {
  if (i.openingBalanceCents === null || i.closingBalanceCents === null) return null
  const inRange = (date: string): boolean => compareText(i.fromDate, date) <= 0 && compareText(date, i.toDate) <= 0
  const skipping = index.skipping.filter((o) => (o.skippedDays ?? []).some((x) => !x.known && inRange(x.day)))
  // Was eine CSV-Datei oder ein Tagesbericht an diesen Tagen ausließ, bringt der Auszug selbst
  if (skipping.some((o) => o.format !== 'csv' && o.format !== 'camt.052')) return null
  // Nachgebuchtes steht mit seinem Buchungstag da, die Bank hat es aber an einem Tag im Zeitraum seines Imports gebucht. Jeder
  // Auszug, der diesen Zeitraum berührt, kann den Umsatz in seinen Salden haben, ohne dass er an einem seiner Tage steht: der
  // Import selbst und jeder überlappende, über den der Umsatz zuerst eingelesen wurde oder der ihn nur bestätigt hat.
  // **Bekannter Rest**: Liegt der Buchungstag im Zeitraum des Imports, über den die Zeile gespeichert ist (ein längerer Auszug,
  // zuerst eingelesen), sieht ihr niemand an, dass sie nachgebucht ist. Ein kürzerer überlappender Auszug, der erst nach dem
  // Buchungstag beginnt, den Tag der Bank aber enthält, meldet dann ihren Betrag als Abweichung. Zeilen vor dem Beginn als
  // „darf dazugehören“ mitzunehmen, behöbe es, verschwiege aber jeden fehlenden Umsatz, dessen Betrag dort vorkommt (dieselbe
  // Miete eine Woche früher); deshalb bleibt es dabei.
  // Dann zählt nur, was sich durch Nachbuchen nicht erklären lässt.
  const within = index.between(i.fromDate, i.toDate)
  if (index.late.some((o) => compareText(o.fromDate, i.toDate) <= 0 && compareText(i.fromDate, o.toDate) <= 0)) return beyondLate(i, within, index)
  let unsure = skipping.length > 0
  for (const d of within) {
    const owner = index.byId.get(d.importId)
    if (!owner || compareText(d.date, owner.fromDate) < 0 || compareText(d.date, owner.toDate) > 0) return null
    unsure ||= withoutBalances(owner)
  }
  if (unsure) return repeatedIn(i, within, index)
  // Waren alle seine Umsätze schon da (#1437), kommt eine Differenz eher von Nachgebuchtem, dem es niemand ansieht
  if (index.onlyKnown(i)) return beyondLate(i, within, index)
  const expected = i.closingBalanceCents - i.openingBalanceCents
  const rest = foreignRestOf(i)
  const net = (list: readonly DaySum[]): number => list.reduce((sum, d) => sum + d.creditCents - d.debitCents, 0)
  // Sicher zum Auszug gehört nur, was er selbst zu seinen inneren Tagen gebracht hat, oder ein zweiter Auszug desselben Zeitraums mit
  // denselben Salden (#1570): Beide zeigen dieselben Umsätze, und was beide brachten, steht doppelt da. Am ersten und am letzten Tag kann jede Zeile
  // dazugehören oder nicht (Anfangssaldo auf dem Vortag, Ende um 00:00 Uhr als Folgetag), und was ein anderer Auszug zu einem Tag
  // gebracht hat, ist entweder dasselbe (er wurde zuerst eingelesen) oder dort nachgebucht. Nur wenn keine Auswahl dieser Zeilen
  // aufgeht, fehlt sicher etwas oder steht doppelt da; bei zu vielen solchen Zeilen bleibt es ungesagt.
  const same = (o: BankImport | undefined): boolean => o !== undefined && o.fromDate === i.fromDate && o.toDate === i.toDate && o.openingBalanceCents === i.openingBalanceCents && o.closingBalanceCents === i.closingBalanceCents
  const sure = (d: DaySum): boolean => same(index.byId.get(d.importId)) && d.date !== i.fromDate && d.date !== i.toDate
  const inner = net(within.filter(sure))
  const open = within.filter((d) => !sure(d)).map((d) => d.creditCents - d.debitCents).filter((cents) => cents !== 0)
  if (open.length > 12) return null
  for (let pick = 0; pick < 1 << open.length; pick++) {
    const missing = expected - open.reduce((sum, cents, k) => (pick & (1 << k) ? sum + cents : sum), inner)
    if (missing === 0 || missing === rest) return null
  }
  // Ein Auszug, der seinen Beginn zurückdatiert (camt.053 mit PRCD: der Tag des vorigen Endsaldos, über ein Wochenende auch Tage
  // davor): Schließt er mit seinem Anfangssaldo an den Endsaldo eines früheren an, zählen nur die Tage danach.
  for (const o of index.byClosing.get(i.openingBalanceCents) ?? []) {
    if (o.id === i.id || compareText(o.toDate, i.fromDate) < 0 || compareText(o.toDate, i.toDate) >= 0) continue
    const after = within.filter((d) => compareText(d.date, o.toDate) > 0)
    if (net(after) === expected || net(after.filter((d) => d.date !== i.toDate)) === expected) return null
  }
  return { differenceCents: net(within) - expected }
}

// Eine Differenz neben Nachgebuchtem: nur, wenn keine Verteilung der unsicheren Umsätze sie erklärt. Sicher im Auszug ist, was nach
// seinem ersten Tag und mindestens zwei Wochen vor seinem Ende steht; später Datiertes kann nach seinem Ende gebucht sein, ebenso alles
// aus einem Import, der später endet, und bis zwei Wochen vor seinem Beginn Datiertes kann er enthalten. Liegt die Zeile außerhalb des Zeitraums ihres Imports, zählt statt des Datums
// dieser Zeitraum, denn darin hat die Bank sie gebucht, wie lange es auch gedauert hat: Liegt er ganz im Inneren des Auszugs, gehört sie
// sicher dazu, berührt er ihn nur (oder ist es der Auszug selbst), vielleicht. Bei mehr als zwölf unsicheren Umsätzen, einer unbekannten
// Tagessumme darunter oder einem Import ohne Salden bleibt es ungesagt.
function beyondLate(i: BankImport, within: readonly DaySum[], index: DayIndex): Off | null {
  const known = new Set((i.skippedDays ?? []).filter((s) => s.known).map((s) => s.day))
  const since = addIsoDays(i.fromDate, -LATE_DAYS)
  const stray = new Set(index.strays)
  const placed = (d: DaySum): 'in' | 'maybe' | 'out' => {
    const owner = index.byId.get(d.importId)
    if (owner && stray.has(d)) {
      if (compareText(i.fromDate, owner.fromDate) < 0 && compareText(owner.toDate, i.toDate) < 0) return 'in'
      return compareText(owner.fromDate, i.toDate) <= 0 && compareText(i.fromDate, owner.toDate) <= 0 ? 'maybe' : 'out'
    }
    const later = owner !== undefined && compareText(owner.toDate, i.toDate) > 0
    if (!later && compareText(i.fromDate, d.date) < 0 && compareText(addIsoDays(d.date, LATE_DAYS), i.toDate) <= 0) return 'in'
    return known.has(d.date) || (compareText(since, d.date) <= 0 && compareText(d.date, i.toDate) <= 0) ? 'maybe' : 'out'
  }
  const [first = since] = [since, ...known].sort(compareText)
  const days = [...index.between(first, i.toDate).filter((d) => !stray.has(d)), ...index.strays].filter((d) => placed(d) !== 'out')
  if (days.some((d) => { const owner = index.byId.get(d.importId); return !owner || withoutBalances(owner) })) return null
  const certain = (d: DaySum): boolean => placed(d) === 'in'
  const net = (list: readonly DaySum[]): number => list.reduce((sum, d) => sum + d.creditCents - d.debitCents, 0)
  const open: number[] = []
  for (const d of days.filter((x) => !certain(x))) {
    const single = d.entryCount === 1 ? [net([d])] : index.rowsOf(d)
    if (single === null) return null
    open.push(...single.filter((cents) => cents !== 0))
  }
  if (open.length > 12) return null
  const missing = (i.closingBalanceCents ?? 0) - (i.openingBalanceCents ?? 0) - net(days.filter(certain))
  let sums = new Set([0])
  for (const cents of open) sums = new Set([...sums].flatMap((sum) => [sum, sum + cents]))
  return sums.has(missing) ? null : { differenceCents: net(within) - (i.closingBalanceCents ?? 0) + (i.openingBalanceCents ?? 0) }
}

// Die Differenz eines Auszugs in jeder Lesart seiner Salden: ohne den ersten Tag (Anfangssaldo auf dem Vortag), ohne den letzten (Ende
// um 00:00 Uhr) und zurückdatiert an einen früheren Endsaldo. `from`, `to`: die Tage, die dabei zählen.
// Was der Auszug selbst gebracht hat, stand in seiner Datei und zählt immer: Sonst verdeckte die Miete vom Ersten eine gleich hohe doppelte.
function balancesOf(i: BankImport, within: readonly DaySum[], index: DayIndex): { from: string; to: string; off: number }[] {
  const expected = (i.closingBalanceCents ?? 0) - (i.openingBalanceCents ?? 0)
  const back = (index.byClosing.get(i.openingBalanceCents ?? NaN) ?? []).filter((o) => o.id !== i.id && compareText(o.toDate, i.fromDate) >= 0 && compareText(o.toDate, i.toDate) < 0)
  // Bringt der Auszug an seinem ersten oder letzten Tag selbst etwas, gehört der ganze Tag zu ihm
  const brought = (date: string): boolean => within.some((d) => d.importId === i.id && d.date === date)
  const starts = [i.fromDate, ...new Set([...(brought(i.fromDate) ? [] : [i.fromDate]), ...back.map((o) => o.toDate)].map((d) => addIsoDays(d, 1)))]
  const ends = [i.toDate, ...(brought(i.toDate) ? [] : [addIsoDays(i.toDate, -1)])]
  return starts.flatMap((from) => ends.map((to) => ({
    from, to, off: within.reduce((sum, d) => (d.importId === i.id || (compareText(from, d.date) <= 0 && compareText(d.date, to) <= 0) ? sum + d.creditCents - d.debitCents : sum), -expected),
  })))
}

// Stehen im Zeitraum Zeilen aus einer CSV-Datei oder einem Tagesbericht (#1404), sagt eine Differenz allein nichts: Dort steht
// Nachgebuchtes an seinem Buchungstag, in den Salden erst im nächsten Auszug. Gemeldet wird nur, was sich genau erklärt: Der Auszug geht
// in keiner Lesart auf, und die Differenz ist der Betrag eines Umsatzes, der mehrfach gleich dasteht. Zwei echte gleiche, von denen die
// Bank einen erst später gebucht hat, verrät der spätere Auszug: Er geht ohne sie nicht auf. In den letzten zwei Wochen eines Auszugs
// wartet die Aussage deshalb, bis ein späterer da ist. **Bekannte Grenzen**: Zwei verschiedene doppelte Zahlungen im selben Auszug
// (außer allen doppelten eines Tages aus einer Datei) und private eines Mischkontos (nur in der Tagessumme) bleiben ungesagt.
const LATE_DAYS = 14 // länger bucht eine Bank kaum nach
function repeatedIn(i: BankImport, within: readonly DaySum[], index: DayIndex): Off | null {
  if (!index.repeated.some((r) => compareText(i.fromDate, r.date) <= 0 && compareText(r.date, i.toDate) <= 0)) return null
  const balances = balancesOf(i, within, index)
  const rest = foreignRestOf(i)
  if (balances.some((r) => r.off === 0 || r.off === -rest)) return null
  const others = [...index.byId.values()].filter((o) => o.id !== i.id && !withoutBalances(o))
  const inside = (o: BankImport): boolean => compareText(i.fromDate, o.fromDate) <= 0 && compareText(o.toDate, i.toDate) <= 0
  for (const { from, to, off } of balances) {
    const near = index.repeated.filter((r) => compareText(from, r.date) <= 0 && compareText(r.date, to) <= 0)
    const [single, ...more] = near.filter((r) => r.cents === off)
    if (more.length > 0) continue
    // Oder alle doppelten eines Tages aus einer Datei zusammen: die Posten einer Sammelbuchung, einzeln noch einmal übernommen (#1570)
    const [group, ...moreDays] = single ? [] : [...new Set(near.map((r) => `${r.date}|${r.fileName}`))].map((key) => near.filter((r) => `${r.date}|${r.fileName}` === key))
      .filter((list) => list.length > 1 && list.reduce((sum, r) => sum + r.cents * (r.count - 1), 0) === off)
    const [first] = group ?? []
    const found = single ?? (first && moreDays.length === 0 ? { ...first, importIds: (group ?? []).flatMap((r) => r.importIds) } : undefined)
    if (!found) continue
    const settledBy = addIsoDays(found.date, LATE_DAYS)
    if (compareText(i.toDate, settledBy) < 0 && !others.some((o) => compareText(settledBy, o.toDate) <= 0)) continue
    // Der nächste Auszug geht selbst nicht auf (ihm fehlt dann oft genau dieser Betrag), oder ein anderer mit dieser Zahlung geht auf:
    // Dann können es zwei echte sein
    if (others.some((o) => {
      if (compareText(o.toDate, found.date) < 0) return false
      const all = balancesOf(o, index.between(o.fromDate, o.toDate), index)
      const even = all.filter((r) => r.off === 0)
      // Deckt er den Tag selbst (nicht nur als Vortag), steht der doppelte auch in ihm; ebenso in einem Tagesauszug innerhalb dieses Auszugs
      if (even.length === 0) return (compareText(o.fromDate, settledBy) <= 0 || all.some((r) => r.off === -off)) && !(((compareText(o.fromDate, found.date) < 0 && found.date !== i.fromDate) || inside(o)) && all.some((r) => r.off === off))
      return found.importIds.includes(o.id) || even.some((r) => compareText(r.from, found.date) <= 0 && compareText(found.date, r.to) <= 0)
    })) continue
    return single === undefined ? { differenceCents: off } : { differenceCents: off, candidate: { bookingDate: found.date, count: found.count, fileName: found.fileName } }
  }
  return null
}

// Was laut den Salden auf die nicht übernommenen Buchungen in fremder Währung entfällt (#1387); 0, wenn keine oder unbekannt
const foreignRestOf = (i: BankImport): number => i.skippedDays?.find((s) => s.foreign && s.rest)?.rest ?? 0

// Schließt `later` in der Überlappung an `earlier` an? Manche Banken datieren den Anfangssaldo auf den Vortag (MT940 mit
// :60F:, camt.053 mit PRCD statt FrToDt; wie `balanceBefore` in importPlan.ts): Dann gehört der erste Tag des Auszugs nicht zu
// seinen Umsätzen. Dem Import sieht man das nicht an, deshalb gelten beide Lesarten; es muss ja der Saldo auf den Cent passen.
// Fehlt genau der Rest der fremden Buchungen (#1387), geht `earlier` ebenso auf. Vor dem Beginn des späteren fehlt dann nichts, alles
// oder, wenn sie davor und danach liegen, ein Teil davon; sie haben alle dieselbe Richtung (`addBookings`). Ob ihr Hinweis noch offen
// ist, sagt `coverageText`.
function joinsInOverlap(earlier: BankImport, later: BankImport, index: DayIndex): boolean {
  const [opening, closing, start] = [earlier.openingBalanceCents, earlier.closingBalanceCents, later.openingBalanceCents]
  if (opening === null || closing === null || start === null) return false
  const within = index.between(earlier.fromDate, earlier.toDate)
  // Nachgebuchtes steht später auf dem Konto, als sein Buchungstag sagt: Dann ist der Saldo vor einem Tag unbekannt
  if (within.some((d) => compareText(d.date, index.byId.get(d.importId)?.fromDate ?? '') < 0)) return false
  const net = (list: readonly DaySum[]): number => list.reduce((sum, d) => sum + d.creditCents - d.debitCents, opening)
  const own = [within, within.filter((d) => compareText(d.date, earlier.fromDate) > 0)]
  // Der Anfangssaldo des späteren: am Morgen seines ersten Tages oder am Abend (Vortag)
  const until = [later.fromDate, addIsoDays(later.fromDate, 1)]
  const rest = foreignRestOf(earlier)
  const foreign = (earlier.skippedDays ?? []).filter((s) => s.foreign)
  return own.some((counted) => {
    const missing = closing - net(counted)
    if (missing !== 0 && missing !== rest) return false
    return until.some((before) => {
      const share = start - net(counted.filter((d) => compareText(d.date, before) < 0))
      const earlierOnes = missing === 0 ? 0 : foreign.filter((s) => compareText(s.day, before) < 0).length
      if (earlierOnes === 0) return share === 0
      return earlierOnes === foreign.length ? share === rest : share * rest > 0 && Math.abs(share) < Math.abs(rest)
    })
  })
}

// `days`: die Tagessummen aller Importe des Kontos, private Umsätze eingeschlossen; ohne sie gilt jede teilweise Überlappung als
// Lücke, und ob die Auszüge mit ihren Umsätzen aufgehen, bleibt ungeprüft. `explained`: Importe, zu denen schon die Meldung über
// doppelte Umsätze (#1324) sagt, was los ist; ein Sachverhalt, eine Meldung. `rows`: die einzeln gespeicherten Umsätze des Kontos (#1404).
// Ein Auszug, der nichts brachte, zählt mit allen Tagen, auch wenn nur er seinen ersten enthält (#1546). An diesem steht aber oft nur der
// Anfangssaldo des Vortags. Passt er so nicht zu den anderen, gilt sein erster Tag nicht: Er soll keine Lücke aufreißen (#1437).
export function coverageOf(imports: readonly BankImport[], given?: readonly DaySum[], explained: ReadonlySet<string> = new Set(), rows: readonly Row[] = []): Coverage | null {
  const said = chainOf(imports, given, explained, rows, false)
  if (said === null || !('gapAfter' in said)) return said
  const without = chainOf(imports, given, explained, rows, true)
  return without === null || 'gapAfter' in without ? said : without
}

// `dayBefore`: Der erste Tag eines Auszugs, der nichts brachte, gilt als Vortag. `skipped`: Importe, die beim Aneinanderreihen nicht mitreden.
function chainOf(imports: readonly BankImport[], given: readonly DaySum[] | undefined, explained: ReadonlySet<string>, rows: readonly Row[], dayBefore: boolean, skipped: ReadonlySet<string> = new Set()): Coverage | null {
  const index = indexDays(imports, given ?? [], rows)
  const balanced = imports.filter((i) => i.format !== 'csv' && i.openingBalanceCents !== null && i.closingBalanceCents !== null)
  // Ein Auszug, der ganz in einem anderen liegt (etwa März neben Februar bis März), sagt nichts Neues über die Lücken;
  // bei gleichem Zeitraum bleibt der erste. Ohne diese Regel stieße die Kette auf zwei Auszüge mit gleichem Ende.
  const contained = (i: BankImport, k: number, all: readonly BankImport[]): boolean => all.some((o, j) => j !== k
    && (compareText(o.fromDate, i.fromDate) <= 0 || (dayBefore && index.onlyKnown(i) && o.fromDate === addIsoDays(i.fromDate, 1) && i.toDate !== o.toDate))
    && compareText(i.toDate, o.toDate) <= 0 && (o.fromDate !== i.fromDate || o.toDate !== i.toDate || j < k))
  const chained = balanced.filter((i) => !skipped.has(i.id))
  const withBalances = chained.filter((i, k) => !contained(i, k, chained))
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
    if (!joins && !(touches && joinsInOverlap(previous, current, index))) {
      // Ein Auszug, der ganz im schon gedeckten Zeitraum liegt (etwa ein Monatsauszug neben den Tagesauszügen), bricht
      // die Kette nicht.
      if (compareText(previous.fromDate, from) >= 0) continue
      // #1555: Fehlen dem früheren Tage, die nur ein zurückgenommener Import gebracht hatte, lässt sich sein Saldo in der
      // Überlappung nicht nachrechnen. Das ist keine Lücke zwischen den Auszügen: Die Kette geht weiter, und gemeldet werden am
      // Ende die fehlenden Tage (`lost`), außer davor liegt eine wirkliche Lücke.
      if (touches && given !== undefined && lostDaysOf(imports, given, previous.fromDate, previous.toDate)) {
        from = previous.fromDate
        current = previous
        continue
      }
      // Auch in der Überlappung reißt ein Auszug, der nichts brachte, keine Lücke auf: Dann geht es ohne ihn weiter (#1437)
      const silent = touches ? [current, previous].find((x) => index.onlyKnown(x)) : undefined
      if (silent) return chainOf(imports, given, explained, rows, dayBefore, new Set([...skipped, silent.id]))
      return overlaps ? { gapAfter: current.fromDate, gapBefore: previous.toDate, overlapping: true } : { gapAfter: previous.toDate, gapBefore: current.fromDate }
    }
    if (compareText(previous.fromDate, from) < 0) from = previous.fromDate
    current = previous
  }
  if (given !== undefined) {
    const lost = lostDaysOf(imports, given, from, to)
    if (lost) return { lost }
    // Der früheste Auszug der Kette, in dem es nicht aufgeht
    for (const i of [...balanced].sort((a, b) => compareText(a.fromDate, b.fromDate) || compareText(a.toDate, b.toDate))) {
      if (compareText(i.fromDate, from) < 0 || compareText(i.toDate, to) > 0 || explained.has(i.id)) continue
      const off = unbalancedOf(i, index)
      if (off) return { unbalanced: { fromDate: i.fromDate, toDate: i.toDate, fileName: i.fileName, ...off }, chain: { from, to } }
    }
  }
  return { from, to }
}

// Fehlen Tage, weil der Import zurückgenommen ist, der sie brachte (#1403)? Die übrigen Auszüge schließen dann noch aneinander an.
// Gefragt wird nur, ob zu dem Tag noch irgendein Import etwas gebracht hat, nie nach Beträgen: Das stimmt auch auf dem Mischkonto,
// neben Nachgebuchtem und neben fremder Währung. Bekannte Grenze: Brachten zwei Importe je einen Teil des Tages, fällt einer nicht auf.
function lostDaysOf(imports: readonly BankImport[], days: readonly DaySum[], from: string, to: string): Lost | undefined {
  const present = new Set(days.map((d) => d.date))
  const inside = (first: string, last: string): boolean => compareText(from, first) <= 0 && compareText(last, to) <= 0
  for (const i of imports) {
    // Nachgebuchtes liegt vor dem Auszug, der es enthält, und gehört trotzdem zu ihm
    const lost = (i.skippedDays ?? []).filter((s) => s.known && !present.has(s.day) && (inside(s.day, s.day) || inside(i.fromDate, i.toDate))).map((s) => s.day)
    if (lost.length > 0) return { days: lost, fileName: i.fileName }
  }
  return undefined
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
    const others = imports.filter((o) => o.id !== i.id && !o.skippedDays?.some((s) => s.day === day && !s.foreign && !s.known))
    if (others.some((o) => o.fromDate <= day && day <= o.toDate)) return true
    // Vorgemerktes als älteste Zeile, davor war nichts eingelesen: Eine Datei ab diesem Tag beginnt mit dem ersten gebuchten danach
    if (i.fromDate < day || imports.some((o) => o.fromDate < day && o.importedAt <= i.importedAt)) return false
    const next = [...known].filter((k) => k > day).sort(compareText)[0]
    return next !== undefined && others.some((o) => o.importedAt > i.importedAt && o.fromDate <= next && day <= o.toDate)
  }
  const open = new Map<string, string>()
  let late = false
  for (const i of imports) {
    for (const { day, pendingOnly, foreign, known: elsewhere } of i.skippedDays ?? []) {
      if (foreign || elsewhere || known.has(day) || settled(day) || (pendingOnly && passedOver(i, day))) continue
      if (!pendingOnly) open.set(day, day)
      else if (!open.has(day)) open.set(day, [...known].filter((k) => k < day).sort(compareText).at(-1) ?? day)
      late ||= imports.some((o) => o.id !== i.id && o.fromDate > day)
    }
  }
  const [from] = [...open.values()].sort(compareText)
  return from === undefined ? undefined : { days: [...open.keys()].sort(compareText), from, ...(late ? { late: true } : {}) }
}

// Die Auszüge mit Anfangs- und Endsaldo: Nur sie belegen, dass an ihren Tagen nichts fehlt
export const withBalancesOf = (imports: readonly BankImport[]): BankImport[] => imports.filter((i) => !withoutBalances(i))

// Was von einem abgelehnten Auszug (#1409) noch offen ist: sein Zeitraum ohne die Tage am Anfang und Ende, die Auszüge mit Anfangs- und
// Endsaldo enthalten; `null`, wenn sie jeden Tag enthalten. Nur deren Salden belegen, dass aus dem abgelehnten nichts fehlt; eine
// CSV-Datei oder ein Tagesbericht belegt es nicht.
type Period = { fromDate: string; toDate: string }
export function openPeriod(period: Period, balanced: readonly Period[]): Period | null {
  let { fromDate, toDate } = period
  for (const b of [...balanced].sort((a, c) => compareText(a.fromDate, c.fromDate))) {
    if (compareText(b.fromDate, fromDate) <= 0 && compareText(b.toDate, fromDate) >= 0) fromDate = addIsoDays(b.toDate, 1)
  }
  for (const b of [...balanced].sort((a, c) => compareText(c.toDate, a.toDate))) {
    if (compareText(b.toDate, toDate) >= 0 && compareText(b.fromDate, toDate) <= 0) toDate = addIsoDays(b.fromDate, -1)
  }
  return compareText(fromDate, toDate) > 0 ? null : { fromDate, toDate }
}

// Tage mit Buchungen in fremder Währung, die nicht übernommen sind (#1387): ein Eintrag je Tag, auch wenn mehrere Dateien ihn zeigen.
// Ob die Buchung inzwischen in Euro dasteht, rechnet Mietfuchs nicht aus; das sieht der Vermieter nach und erledigt den Hinweis
// (`setForeignDayDone`). Danach zählt nur eine Datei wieder, die an dem Tag mehr fremde Buchungen zeigt. Den Betrag nennt der Auszug
// über den kürzesten Zeitraum, denn auf ihn entfallen die wenigsten Buchungen.
export function foreignDaysOf(imports: readonly BankImport[]): BankForeignDay[] {
  const span = (i: BankImport): number => Date.parse(i.toDate) - Date.parse(i.fromDate)
  const notes = [...imports].sort((a, b) => span(a) - span(b) || compareText(a.id, b.id)).flatMap((i) => (i.skippedDays ?? []).filter((s) => s.foreign).map((s, _, all) => ({ i, s, all })))
  return [...new Set(notes.map((n) => n.s.day))].sort(compareText).map((day): BankForeignDay => {
    const own = notes.filter((n) => n.s.day === day)
    const most = (list: typeof own): number => Math.max(0, ...list.map((n) => n.s.foreign ?? 0))
    const count = most(own)
    const priced = own.find((n) => n.s.rest && n.s.foreign === count)
    return {
      day, count,
      ...(priced?.s.rest ? { rest: { fromDate: priced.i.fromDate, toDate: priced.i.toDate, cents: priced.s.rest, ...(priced.all.length > 1 ? { shared: true as const } : {}) } } : {}),
      ...(most(own.filter((n) => n.s.done)) === count ? { done: true as const } : {}),
    }
  })
}
