// Welche Umsätze hat ein Konto an einem Tag, wenn mehrere Auszüge ihn zeigen (#1324)? Dieselbe Regel für ein ZIP, für eine Datei
// mit mehreren Seiten und für den gespeicherten Tag beim nächsten Einlesen. Rein; angewendet in importPlan.ts.
//
// 1. Quelle ist die einzelne Seite. Beweisen die Salden, welche Seiten zusammen ein Auszug sind, zählen sie als einer (`assemble`).
// 2. Beweist ein Saldo, dass zwei Seiten denselben Abschnitt zeigen oder aneinander anschließen, entscheidet er (`relate`).
// 3. Verschiedene Formate zeigen denselben Tag und werden nie addiert.
// 4. Sonst sind verschiedene Zeilen verschiedene Umsätze und gelten alle. Können zwei dieselbe sein, wird gefragt.
// **Nie fällt eine Zeile still weg.** Neue Aufteilungen brauchen deshalb keine neue Regel; im Zweifel fragt es.
import { compareText } from '../apportion.ts'
import { doubtOfEarly, match, netOf, otherReference, samePayment, sameLine, sumsOf, type Compare, type Line, type LineSums } from './lines.ts'
import { createdOn, type BankEntry, type BankStatement } from './statement.ts'

type Format = BankStatement['format']
type Sheet = { statement: string; page: number }
// Der Zeitraum und die Nummer einer Seite; `loose`: Eine Seite ohne eigenen Zeitraum kann zu jedem Auszug gehören
type Extent = { fromDate: string; toDate: string; loose: boolean; sheet: Sheet | null; page: number | null; opening: number | null; closing: number | null; unsure?: boolean }

// Ein Auszug der Datei oder alle Seiten eines Auszugs, mit den abgeschlossenen Umsätzen. `opening` und `closing` nur, wenn beide
// dastehen und mit den Umsätzen aufgehen: Manche Bank wiederholt auf jeder Seite den Anfangssaldo des ganzen Auszugs.
export type StatementPart = {
  s: BankStatement
  index: number
  accountId: string
  fromDate: string
  toDate: string
  opening: number | null
  closing: number | null
  closed: BankEntry[]
  pages: StatementPart[] // die Seiten, aus denen er zusammengesetzt ist; sonst leer
  // Die Seiten gehen zusammen auf, stehen aber nicht in Datumsfolge: Alle Umsätze gelten, die Salden sagen nichts über den Tag
  unordered?: boolean
  chain?: Link
}

// Woran ein Auszug nach seinen Salden anschließt; derselbe Vorgänger kann mehrfach eingelesen sein
export type Link = { fromDate: string; toDate: string; before: Link[] }
export function chainsOf<T extends { fromDate: string; toDate: string; opening: number | null; closing: number | null }>(list: readonly T[]): Map<T, Link> {
  const links = new Map<T, Link>()
  const ends = new Map<number, Link[]>()
  for (const x of [...list].sort((a, b) => compareText(a.fromDate, b.fromDate) || compareText(a.toDate, b.toDate))) {
    if (x.opening === null || x.closing === null || x.fromDate > x.toDate) continue
    const earlier = (ends.get(x.opening) ?? []).filter((o) => o.toDate <= x.fromDate)
    const last = earlier.map((o) => o.toDate).sort(compareText).at(-1)
    const link = { fromDate: x.fromDate, toDate: x.toDate, before: earlier.filter((o) => o.toDate === last) }
    links.set(x, link)
    ends.set(x.closing, [...(ends.get(x.closing) ?? []), link])
  }
  return links
}
// Führen die Salden lückenlos von `a` zu `b`, und sind die Zeiträume getrennt? Dann zeigen beide nie denselben Umsatz, auch wenn
// der spätere einen Buchungstag des früheren nachträgt. Ein gemeinsamer Vorgänger reicht nicht: Dann können es Kopien sein.
function leadsTo(a: Link, b: Link): boolean {
  if (a.toDate >= b.fromDate) return false
  const seen = new Set<Link>()
  const open = [...b.before]
  for (let x = open.pop(); x; x = open.pop()) {
    if (x === a) return true
    if (seen.has(x) || x.toDate < a.fromDate) continue
    seen.add(x)
    open.push(...x.before)
  }
  return false
}
const inSequence = (x: DaySeg, y: DaySeg): boolean => x.chain.every((a) => y.chain.every((b) => a !== null && b !== null && (leadsTo(a, b) || leadsTo(b, a))))

// Tagesbericht und CSV-Datei der Bank (#1018) sind kein Auszug: Sie haben keine Seiten, und der Tag ihrer Entstehung fehlt
export const isReport = (format: string): boolean => format === 'camt.052' || format === 'csv'

// Eine CSV-Datei kann mitten im ersten Tag beginnen („die letzten 500 Umsätze“) oder mitten im letzten enden (eine Seite der Liste);
// sie sagt es nicht. `first`, `last`: ihre Tage mit Umsätzen
export const showsWholeDay = (format: string, first: string, last: string, date: string): boolean => format === 'camt.052' || (format === 'csv' && first < date && date < last)

const complete = (s: BankStatement): boolean => s.openingBalanceCents !== null && s.closingBalanceCents !== null

// Blattnummer: eigens genannt oder als „Auszug/Blatt“ in der Nummer (MT940)
export function sheetOf(s: { statementId: string | null; page?: number }): Sheet | null {
  if (s.page !== undefined) return s.statementId === null ? null : { statement: s.statementId, page: s.page }
  const m = /^0*(\d+)\/0*(\d+)$/.exec(s.statementId ?? '')
  return m?.[1] !== undefined && m[2] !== undefined ? { statement: m[1], page: Number(m[2]) } : null
}

// Zwei Blätter desselben Auszugs: Eines ist dann keine Kopie des anderen
export const otherSheet = (a: Sheet | null, b: Sheet | null): boolean => a !== null && b !== null && a.statement === b.statement && a.page !== b.page
const sameSheet = (a: Sheet | null, b: Sheet | null): boolean => a !== null && b !== null && a.statement === b.statement && a.page === b.page

const extentOf = (p: StatementPart): Extent =>
  ({ fromDate: p.fromDate, toDate: p.toDate, loose: !complete(p.s) && (p.s.fromDate === null || p.s.toDate === null), sheet: sheetOf(p.s), page: p.s.page ?? null, opening: p.s.openingBalanceCents, closing: p.s.closingBalanceCents, unsure: p.s.balanceUnsure === true })

// ---------- Seiten eines Auszugs ----------

// Gezählt ohne die Kennung der Bank: Nicht jeder Abruf nennt sie
function countsOf(entries: readonly BankEntry[]): Map<string, number> {
  const counts = new Map<string, number>()
  // Der Posten einer Sammelbuchung ist kein einzelner Umsatz
  const keyOf = (e: BankEntry): string => (e.batch ? `${e.fingerprint}|${e.batch.parts}|${e.batch.totalCents}` : e.fingerprint)
  for (const e of entries) counts.set(keyOf(e), (counts.get(keyOf(e)) ?? 0) + 1)
  return counts
}
const holds = (all: ReadonlyMap<string, number>, some: ReadonlyMap<string, number>): boolean => [...some].every(([k, n]) => (all.get(k) ?? 0) >= n)
const entriesNet = (entries: readonly BankEntry[]): number => entries.reduce((sum, e) => sum + e.amountCents, 0)

type Ends = { opening: number; closing: number } | { opening: null; closing: null }
// Anfangs- und Endsaldo dieser Seiten zusammen; `null`, wenn sie nicht genau einen Anfang und ein Ende haben. Schließt eine Seite an
// die andere an, heben sich deren Salden auf.
function endsOf(pages: readonly StatementPart[]): Ends | null {
  const opens = new Map<number, number>()
  const closes = new Map<number, number>()
  const count = (m: Map<number, number>, v: number | null) => { if (v !== null) m.set(v, (m.get(v) ?? 0) + 1) }
  for (const p of pages) {
    count(opens, p.s.openingBalanceCents)
    count(closes, p.s.closingBalanceCents)
  }
  const left = (a: Map<number, number>, b: Map<number, number>): number[] => [...a].flatMap(([v, n]) => (n > (b.get(v) ?? 0) ? [v] : []))
  const [opening, ...moreOpenings] = left(opens, closes)
  const [closing, ...moreClosings] = left(closes, opens)
  if (moreOpenings.length > 0 || moreClosings.length > 0) return null
  if (opening !== undefined && closing !== undefined) return { opening, closing }
  if (opening !== undefined || closing !== undefined) return null
  // Der Saldo kehrt zum Anfang zurück: Welche Seite die erste ist, zeigen nur Seitenzahl oder Tage
  const order = (p: StatementPart): string => (sheetOf(p.s) ? String(sheetOf(p.s)?.page).padStart(6, '0') : p.closed.map((e) => e.bookingDate).sort(compareText)[0] ?? '')
  const from = pages.map(order).sort(compareText)[0]
  const starts = new Set(pages.filter((p) => order(p) === from).map((p) => p.s.openingBalanceCents))
  const [start = null] = starts
  return starts.size === 1 && start !== null ? { opening: start, closing: start } : { opening: null, closing: null }
}

// Steht der Anfangssaldo auf einer Seite mit den frühesten Umsätzen und der Endsaldo auf einer mit den spätesten? Fehlt eine Seite,
// können die übrigen in falscher Folge aneinander anschließen.
export function inOrder(pages: readonly StatementPart[], opening: number | null, closing: number | null): boolean {
  const dated = pages.flatMap((p) => {
    const dates = p.closed.map((e) => e.bookingDate).sort(compareText)
    return dates[0] === undefined ? [] : [{ p, first: dates[0], last: dates.at(-1) ?? dates[0] }]
  })
  const [first, last] = [dated.map((d) => d.first).sort(compareText)[0], dated.map((d) => d.last).sort(compareText).at(-1)]
  const starts = pages.filter((p) => (p.s.openingBalanceCents ?? p.s.partial?.opening) === opening)
  const ends = pages.filter((p) => (p.s.closingBalanceCents ?? p.s.partial?.closing) === closing)
  const fits = (list: readonly StatementPart[], at: (d: { first: string; last: string }) => boolean): boolean => list.length === 0 || list.some((p) => {
    const own = dated.find((d) => d.p === p)
    return own === undefined || at(own)
  })
  return fits(starts, (d) => d.first === first) && fits(ends, (d) => d.last === last)
}

// Fehlt zwischen den Seiten sichtbar eine? Dann hängen ihre Salden nicht aneinander, oder eine Nummer ist ausgelassen. Ohne beides
// sieht man eine fehlende Seite nur am Endsaldo.
export function hasGap(pages: readonly StatementPart[]): boolean {
  const numbers = pages.map((p) => sheetOf(p.s)?.page ?? null)
  if (numbers.every((n) => n !== null) && new Set(pages.map((p) => (p.s.page === undefined ? sheetOf(p.s)?.statement : ''))).size === 1) {
    if (Math.max(...numbers) - Math.min(...numbers) >= new Set(numbers).size) return true
  }
  const steps = pages.map((p) => [p.s.openingBalanceCents ?? p.s.partial?.opening ?? null, p.s.closingBalanceCents ?? p.s.partial?.closing ?? null] as const)
  if (steps.some(([a, b]) => a === null || b === null)) return false
  const reached = new Set<number | null>([steps[0]?.[0] ?? null])
  for (let grown = true; grown;) {
    const before = reached.size
    for (const [a, b] of steps) if (reached.has(a) || reached.has(b)) reached.add(a).add(b)
    grown = reached.size > before
  }
  return steps.some(([a]) => !reached.has(a))
}

// Jeder Saldo, den das Konto auf diesen Seiten erreicht, gleich in welcher Reihenfolge die Datei die Umsätze nennt
function reachedOn(pages: readonly StatementPart[]): Set<number> {
  const reached = new Set<number>()
  for (const p of pages) {
    for (const list of [p.closed, [...p.closed].reverse()]) {
      let balance = p.s.openingBalanceCents ?? 0
      reached.add(balance)
      for (const e of list) reached.add(balance += e.amountCents)
    }
  }
  return reached
}

// Nennt eine Seite Kennungen der Bank und die übrigen für gleiche Umsätze nur andere, ist sie keine Kopie
function otherIds(p: StatementPart, entries: readonly BankEntry[]): boolean {
  const [own, others] = [idsOf(p.closed), idsOf(entries)]
  return p.closed.some((e) => {
    const same = entries.filter((o) => o.fingerprint === e.fingerprint && (o.batch === null) === (e.batch === null))
    const idOf = (x: BankEntry): string | null => (x.batch ? x.batch.reference : x.bankReference)
    const id = idOf(e)
    return id !== null && own.has(id) && same.length > 0 && same.every((o) => idOf(o) !== null && idOf(o) !== id && others.has(idOf(o) ?? ''))
  })
}

const MAX_SEARCH = 10
type Whole = { pages: StatementPart[] } & Ends

// Die Seiten, die zusammen vom Anfangs- zum Endsaldo führen. Jede übrige Seite muss darin enthalten sein (eine Kopie). Führen zwei
// verschiedene Auswahlen zum Endsaldo, beweist er nichts.
function wholeOf(pages: readonly StatementPart[]): Whole | null {
  const solutions = new Map<string, Whole>()
  const tryPages = (chosen: StatementPart[]): void => {
    // Nennt eine Seite beide Salden, tut es jede Seite dieses Auszugs; daneben steht keine ohne
    if (chosen.some((p) => complete(p.s) !== complete(chosen[0]?.s ?? p.s))) return
    const ends = endsOf(chosen)
    const entries = chosen.flatMap((p) => p.closed)
    if (!ends || (ends.opening ?? 0) + entriesNet(entries) !== (ends.closing ?? 0)) return
    // In einer Datei fehlt keine Seite; dort kann ein nachgebuchter Umsatz außer der Reihe stehen
    const oneFile = chosen.length === pages.length && new Set(chosen.map((p) => p.s.file)).size === 1
    if (hasGap(chosen) || (!oneFile && !inOrder(chosen, ends.opening, ends.closing))) return
    const counts = countsOf(entries)
    // Eine Seite mit eigener Nummer ist keine Kopie der übrigen
    const ownSheet = (p: StatementPart): boolean => (chosen.some((o) => otherSheet(sheetOf(o.s), sheetOf(p.s))) && !chosen.some((o) => sameSheet(sheetOf(o.s), sheetOf(p.s))))
      || (p.s.page !== undefined && chosen.every((o) => o.s.page !== undefined && o.s.page !== p.s.page))
    // Ebenso wenig eine, deren eigene Salden an anderer Stelle des Kontos liegen
    const reached = chosen.every((p) => complete(p.s)) ? reachedOn(chosen) : null
    const elsewhere = (p: StatementPart): boolean => reached !== null && complete(p.s) && !(reached.has(p.s.openingBalanceCents ?? 0) && reached.has(p.s.closingBalanceCents ?? 0))
    if (!pages.every((p) => chosen.includes(p) || (holds(counts, countsOf(p.closed)) && !ownSheet(p) && !elsewhere(p) && !otherIds(p, entries)))) return
    const key = [...counts].map(([k, n]) => `${k}|${n}`).sort(compareText).join('\n')
    const known = solutions.get(key)
    if (!known || known.pages.length > chosen.length) solutions.set(key, { pages: chosen, ...ends })
  }
  if (pages.length <= MAX_SEARCH) {
    for (let mask = 1; mask < 1 << pages.length; mask++) tryPages(pages.filter((_, i) => (mask & (1 << i)) !== 0))
  } else {
    // Bei vielen Seiten nur alle zusammen; zweifelhaft wäre dann noch eine, deren Umsätze sich aufheben und anderswo stehen
    tryPages([...pages])
    const all = countsOf(pages.flatMap((p) => p.closed))
    const spare = pages.some((p) => !pages.some((o) => otherSheet(sheetOf(o.s), sheetOf(p.s))) && p.closed.length > 0 && entriesNet(p.closed) === 0 && [...countsOf(p.closed)].every(([k, n]) => (all.get(k) ?? 0) >= 2 * n))
    if (spare) return null
  }
  const [only, ...others] = solutions.values()
  // Gehen auch alle zusammen auf, nur nicht in Datumsfolge, ist die übrige Seite vielleicht keine Kopie
  return only && others.length === 0 && (only.pages.length === pages.length || !unorderedWhole(pages)) ? only : null
}

// Alle Seiten zusammen gehen auf, nur nicht in Datumsfolge: nachgebuchte Umsätze, oder es fehlt eine Seite. Ein Auszug sind sie so oder so
function unorderedWhole(pages: readonly StatementPart[]): boolean {
  const ends = endsOf(pages)
  if (!ends || pages.some((p) => complete(p.s) !== complete(pages[0]?.s ?? p.s)) || hasGap(pages)) return false
  if (new Set(pages.map((p) => JSON.stringify([[...countsOf(p.closed)].sort(([a], [b]) => compareText(a, b)), [...idsOf(p.closed)].sort(compareText)]))).size < pages.length) return false
  return (ends.opening ?? 0) + entriesNet(pages.flatMap((p) => p.closed)) === (ends.closing ?? 0) && !inOrder(pages, ends.opening, ends.closing)
}

// Seiten desselben Auszugs tragen denselben Zeitraum oder keinen und sind am selben Tag erstellt
function groupKey(p: StatementPart): string | null {
  if (isReport(p.s.format)) return null
  const range = p.s.fromDate !== null && p.s.toDate !== null ? `${p.s.fromDate}|${p.s.toDate}` : complete(p.s) ? null : 'ohne'
  return range === null ? null : JSON.stringify([p.accountId, p.s.format, createdOn(p.s), range])
}

const spanOf = (pages: readonly StatementPart[], first: StatementPart): { fromDate: string; toDate: string } => ({
  fromDate: pages.map((p) => p.fromDate).sort(compareText)[0] ?? first.fromDate, toDate: pages.map((p) => p.toDate).sort(compareText).at(-1) ?? first.toDate,
})

export type Assembled = {
  sources: StatementPart[]
  // Seiten mit genau einem Anfang und einem Ende, deren Umsätze nicht dazwischenpassen; `cents`: zu viel positiv
  incomplete: { pages: StatementPart[]; cents: number }[]
}
export function assemble(parts: readonly StatementPart[]): Assembled {
  const groups = new Map<string, StatementPart[]>()
  const sources: StatementPart[] = []
  const incomplete: Assembled['incomplete'] = []
  for (const p of parts) {
    const key = groupKey(p)
    const group = key === null ? undefined : groups.get(key)
    if (key === null) sources.push(p)
    else if (group) group.push(p)
    else groups.set(key, [p])
  }
  const solve = (pages: StatementPart[]): boolean => {
    const whole = wholeOf(pages)
    if (!whole) return false
    const [first] = whole.pages
    if (first && whole.pages.length === 1) sources.push(first)
    else if (first) {
      sources.push({
        ...first, opening: whole.opening, closing: whole.closing, closed: whole.pages.flatMap((p) => p.closed), pages: whole.pages, ...spanOf(whole.pages, first),
      })
    }
    return true
  }
  for (const group of groups.values()) {
    // Eine Datei, die genau gleich noch einmal im ZIP liegt, ist eine Kopie, solange der Endsaldo ohne sie aufgeht
    const once = group.filter((p) => !p.s.again)
    if (group.length === 1) sources.push(...group)
    if (group.length === 1 || (once.length < group.length && solve(once)) || solve(group)) continue
    // Zwei Auszüge ohne eigenen Zeitraum in einem ZIP: je Nummer oder je Datei für sich
    const split = [(p: StatementPart) => p.s.statementId ?? '', (p: StatementPart) => p.s.file ?? ''].map((by) => {
      const own = new Map<string, StatementPart[]>()
      for (const p of group) own.set(by(p), [...(own.get(by(p)) ?? []), p])
      return [...own.values()]
    }).find((lists) => lists.length > 1 && lists.every((l) => l.length > 1 && wholeOf(l) !== null))
    if (split) {
      for (const l of split) solve(l)
      continue
    }
    const [first] = group
    if (first && unorderedWhole(group)) {
      sources.push({ ...first, opening: null, closing: null, closed: group.flatMap((p) => p.closed), pages: group, unordered: true, ...spanOf(group, first) })
      continue
    }
    sources.push(...group)
    // Mit den Salden, die dastehen, auch wenn eine Buchung in fremder Währung fehlt (#1387)
    const stated = group.map((p) => (p.s.heldBalances ? { ...p, s: { ...p.s, openingBalanceCents: p.s.heldBalances.opening, closingBalanceCents: p.s.heldBalances.closing } } : p))
    const ends = stated.some((p) => !complete(p.s)) ? endsOf(stated) : null
    const cents = ends ? (ends.opening ?? 0) + group.reduce((sum, p) => sum + entriesNet(p.closed), 0) - (ends.closing ?? 0) : 0
    if (cents !== 0) incomplete.push({ pages: group, cents })
  }
  return { sources, incomplete }
}

// ---------- ein Tag ----------

// Was eine Quelle von einem Tag zeigt. `inner`: Sie hat Umsätze davor und danach, also den ganzen Tag. `whole`: Sie ist nach eigener
// Angabe ein ganzer Auszug. `own`: dieselbe Datei hat es schon gebracht. `hidden`: was ein Mischkonto nur als Summe speichert.
export type DaySeg<T = unknown> = {
  source: T
  format: Format
  start: number | null
  end: number | null
  inner: boolean
  whole: boolean
  numbered: boolean
  extents: Extent[]
  lines: Line[]
  stored: boolean
  own: boolean
  hidden: LineSums | null
  ids: ReadonlySet<string>
  chain: (Link | null)[]
  foreign: boolean // Der Tag liegt außerhalb ihres Zeitraums: nachgebucht
  vague?: boolean // Der Auszug zeigt Nachgebuchtes von früher: Es kann vor oder nach diesem Tag auf dem Konto stehen, `start` ist nicht sicher
  // Ein gespeicherter Auszug, dessen Salden mit allen Tagen seines Zeitraums aufgehen, auch denen aus anderen Dateien
  balanced?: boolean
}

// Kennungen der Bank, die einen Umsatz bezeichnen: in der ganzen Quelle nur einmal, sonst ist es ein fester Text („SEPA“)
export function idsOf(list: readonly { bankReference: string | null; batch: { reference: string | null; part: number } | null }[]): Set<string> {
  const seen = new Map<string, number>()
  for (const { bankReference, batch } of list) {
    const reference = batch ? (batch.part === 1 ? batch.reference : null) : bankReference
    if (reference !== null) seen.set(reference, (seen.get(reference) ?? 0) + 1)
  }
  return new Set([...seen].flatMap(([reference, n]) => (n === 1 && /\d/.test(reference) ? [reference] : [])))
}

// Vorrang: abgeschlossene Tagesauszüge vor Tagesberichten (camt.052) und CSV-Dateien. Dann der frühere Beginn und der längere Zeitraum, so
// bleiben die Salden überlappender Auszüge vollständig. Der Rest macht das Ergebnis unabhängig von der Reihenfolge.
export const FORMAT_RANK: Record<Format, number> = { 'camt.053': 0, mt940: 1, 'camt.052': 2, csv: 3, 'camt.054': 4 }
const contentOf = (p: StatementPart): string => p.closed.map((e) => e.fingerprint).sort(compareText).join()
export const compareParts = (a: StatementPart, b: StatementPart): number =>
  compareText(a.fromDate, b.fromDate) || compareText(b.toDate, a.toDate)
  || compareText(createdOn(b.s), createdOn(a.s)) || b.closed.length - a.closed.length
  || compareText(a.s.statementId ?? '', b.s.statementId ?? '') || compareText(contentOf(a), contentOf(b)) || a.index - b.index

const inDateOrder = (entries: readonly BankEntry[]): boolean => {
  const steps = entries.slice(1).map((e, i) => compareText(entries[i]?.bookingDate ?? '', e.bookingDate))
  return steps.every((n) => n <= 0) || steps.every((n) => n >= 0)
}

// Stehen auch die Seiten in Datumsfolge? Ohne Blattnummer ist ihre Folge unbekannt; dann darf nichts vor dem Zeitraum liegen
function pagesInOrder(p: StatementPart): boolean {
  if (p.pages.length < 2) return true
  const sheets = p.pages.map((q) => sheetOf(q.s)?.page ?? null)
  const ranges = p.pages.flatMap((q, i) => {
    const dates = q.closed.map((e) => e.bookingDate).sort(compareText)
    return dates[0] === undefined ? [] : [{ first: dates[0], last: dates.at(-1) ?? dates[0], sheet: sheets[i] ?? 0 }]
  })
  if (sheets.includes(null)) {
    ranges.sort((a, b) => compareText(a.first, b.first) || compareText(a.last, b.last))
    if (p.closed.some((e) => e.bookingDate < p.fromDate)) return false
  } else ranges.sort((a, b) => a.sheet - b.sheet)
  const each = (test: (a: { first: string; last: string }, b: { first: string; last: string }) => boolean): boolean => ranges.slice(1).every((r, i) => test(ranges[i] ?? r, r))
  return each((a, b) => a.last <= b.first) || each((a, b) => a.first >= b.last)
}

export function segOf(p: StatementPart, date: string, lines: Line[], amongPages: boolean): DaySeg<StatementPart> {
  const foreign = date < p.fromDate || date > p.toDate
  const last = p.closed.reduce((max, e) => (e.bookingDate > max ? e.bookingDate : max), '')
  // Fehlt eine Buchung in fremder Währung (#1387), zeigt die Datei den Tag nie ganz
  const lacking = (p.pages.length > 0 ? p.pages : [p]).some((q) => q.s.foreign?.some((f) => f.date === date))
  const whole = !lacking && !amongPages && !p.unordered && (p.pages.length > 0 || ((showsWholeDay(p.s.format, p.fromDate, last, date) || (complete(p.s) && p.s.fromDate !== null && p.s.toDate !== null)) && (sheetOf(p.s)?.page ?? 1) === 1 && p.s.page === undefined))
  // Steht etwas außer der Datumsfolge, ist der Saldo vor dem Tag unbekannt, und auf einer einzelnen Seite heißt „davor und danach“ nichts
  const ordered = !p.unordered && (p.pages.length > 0 ? p.pages : [p]).every((q) => inDateOrder(q.s.entries)) && pagesInOrder(p)
  const start = !ordered || p.opening === null || p.closing === null ? null : p.opening + entriesNet(p.closed.filter((e) => e.bookingDate < date))
  return {
    source: p, format: p.s.format, lines, start, end: start === null ? null : start + netOf(lines),
    inner: !lacking && (whole || ordered) && p.closed.some((e) => e.bookingDate < date) && p.closed.some((e) => e.bookingDate > date),
    whole,
    numbered: p.s.page !== undefined, extents: (p.pages.length > 0 ? p.pages : [p]).map(extentOf), stored: false, own: false, hidden: null, ids: idsOf(p.closed), chain: [p.chain ?? null], foreign,
    vague: p.closed.some((e) => e.bookingDate < p.fromDate && e.bookingDate < date),
  }
}

const isFull = (x: DaySeg): boolean => x.inner || x.whole

// Kann `b` eine weitere Seite neben `a` sein? Gleicher Zeitraum, aneinander anschließende Zeiträume oder ein anderes Blatt derselben
// Nummer. Zwei Tagesberichte (camt.052) nennen keine Salden; dort zählt derselbe Zeitraum nur mit Seitenzahl.
function mayContinue(a: DaySeg, b: DaySeg): boolean {
  return a.extents.some((x) => b.extents.some((y) => {
    if (otherSheet(x.sheet, y.sheet)) return true
    if (a.format === 'camt.052') return (a.numbered || b.numbered || (!a.whole && !b.whole)) && x.fromDate === y.fromDate && x.toDate === y.toDate
    return x.loose || y.loose || (x.fromDate === y.fromDate && x.toDate === y.toDate) || x.toDate <= y.fromDate || y.toDate <= x.fromDate
  }))
}

// Können es zwei Seiten eines Auszugs sein? Dann heißt „Umsätze davor und danach“ nicht, dass eine den ganzen Tag zeigt: Nachgebuchtes
// steht oft nicht in Datumsfolge.
function siblings(a: DaySeg, b: DaySeg): boolean {
  return mayContinue(a, b) && (adjoins(a, b) || (!a.whole && !b.whole))
}
// Endet der eine Auszug mit dem Saldo, mit dem der andere beginnt?
function adjoins(a: DaySeg, b: DaySeg): boolean {
  return a.extents.some((x) => b.extents.some((y) => (x.closing !== null && x.closing === y.opening) || (y.closing !== null && y.closing === x.opening)))
}
// Zwei Seiten hintereinander; mit denselben Salden an beiden Enden ist es eher derselbe Auszug noch einmal
const consecutive = (a: DaySeg, b: DaySeg): boolean => adjoins(a, b) && !a.extents.some((x) => b.extents.some((y) => x.opening === y.opening && x.closing === y.closing))
// Dann zeigen sie verschiedene Umsätze, auch wenn sich ihre Zeiträume überschneiden: Eine Zeile mit demselben Tag kann nachgebucht sein
const oneAfterOther = (a: DaySeg, b: DaySeg): boolean => (a.start === null || b.start === null) && !mayContinue(a, b) && adjoins(a, b)

// Steht alles aus `small` auch in `large`? Was ein Mischkonto nur als Summe kennt, passt, wenn die Summen es zulassen.
function covers(large: DaySeg, small: DaySeg): boolean {
  if (small.lines.length > large.lines.length + (large.hidden?.entryCount ?? 0)) return false
  const pairs = match(small.lines, large.lines, 'page')
  const found = new Set(pairs.values())
  const left = sumsOf(small.lines.filter((l) => !pairs.has(l)))
  const more = sumsOf(large.lines.filter((l) => !found.has(l)))
  return fits(left, large.hidden ?? sumsOf([])) && (small.hidden === null || fits(small.hidden, addSums(more, large.hidden ?? sumsOf([]))))
}
const eitherCovers = (a: DaySeg, b: DaySeg): boolean => covers(a, b) || covers(b, a)

// Mehrere Umsätze, jeder mit eigener Kennung der Bank, und alle auch dort: Ein fester Text kann das nicht sein
function sameReferences(a: DaySeg, b: DaySeg): boolean {
  const [small, large] = a.lines.length <= b.lines.length ? [a.lines, b.lines] : [b.lines, a.lines]
  const refs = (list: readonly Line[]): string[] => list.flatMap((l) => (l.reference !== null && l.fingerprint !== null ? [`${l.reference}|${l.fingerprint}`] : []))
  const [x, y] = [refs(small), new Set(refs(large))]
  return small.length > 1 && x.length === small.length && new Set(small.map((l) => l.reference)).size === small.length
    && new Set(large.map((l) => l.reference)).size === large.length && y.size === large.length && x.every((r) => y.has(r))
}

// Zeilen aus `list`, die `x` unter derselben Kennung zeigt: Das ist derselbe Umsatz, gleich was die Salden sagen. Kennen beide
// zusammen nur diese eine Kennung, kann es doch ein fester Text sein.
function byReference(list: readonly Line[], y: DaySeg, x: DaySeg): Map<Line, Line> {
  if (new Set([...x.ids, ...y.ids]).size < 2) return new Map()
  const known = (s: DaySeg, l: Line): boolean => l.reference !== null && s.ids.has(l.reference)
  return new Map([...match(list.filter((l) => known(y, l)), x.lines.filter((l) => known(x, l)), 'page')].filter(([a, b]) => a.reference === b.reference))
}

// Der laufende Saldo von `x` trifft Anfang und Ende von `y`, in der Reihenfolge der Datei oder umgekehrt
function passes(x: DaySeg, y: DaySeg): boolean {
  return [x.lines, [...x.lines].reverse()].some((lines) => {
    let balance = x.start ?? 0
    let begun = balance === y.start
    if (begun && balance === y.end) return true
    for (const l of lines) {
      balance += l.cents
      if (begun && balance === y.end) return true
      if (balance === y.start) begun = true
    }
    return false
  })
}

// Beginnt oder endet `y` mitten in `x`? Dann zeigen beide ein Stück desselben Abschnitts
function cuts(x: DaySeg, y: DaySeg): boolean {
  return [x.lines, [...x.lines].reverse()].some((lines) => {
    let balance = x.start ?? 0
    return lines.slice(0, -1).some((l) => (balance += l.cents) === y.start || balance === y.end)
  })
}

// Beim gespeicherten Tag ist die Reihenfolge der Umsätze nicht bekannt, und Privates fehlt: Könnte `y` mitten in `x` stehen?
function mayPass(x: DaySeg, y: DaySeg): boolean {
  if (!x.stored || (x.lines.length < 2 && !x.hidden)) return false
  if (x.hidden) return true
  const inside = new Set(match(y.lines, x.lines, 'page').values())
  let sums = new Set([x.start ?? 0])
  for (const l of x.lines) if (!inside.has(l) && sums.size <= 5000) sums = new Set([...sums, ...[...sums].map((v) => v + l.cents)])
  return sums.size > 5000 || sums.has(y.start ?? 0)
}

// Liegt der eine Zeitraum im anderen?
type Span = { fromDate: string; toDate: string }
const spanOfExtents = (x: DaySeg): Span => ({ fromDate: x.extents.map((e) => e.fromDate).sort(compareText)[0] ?? '', toDate: x.extents.map((e) => e.toDate).sort(compareText).at(-1) ?? '' })
const nested = (a: Span, b: Span): boolean => (a.fromDate <= b.fromDate && a.toDate >= b.toDate) || (b.fromDate <= a.fromDate && b.toDate >= a.toDate)

// Zwei CSV-Dateien mit Saldo je Zeile (#1018): Jede zeigt ein lückenloses Stück des Tages. `y` nennt die Reihenfolge, `x` ist
// gespeichert und nennt sie nicht. Zeigt nur eine Lage das eine Stück ganz im anderen, ist es eine Kopie; schließen sie nur aneinander
// an, sind es verschiedene Umsätze. Ist mehr als eine Lage möglich oder überschneiden sie sich nur zum Teil, wird gefragt.
function runsOf(x: DaySeg, y: DaySeg): Relation {
  const [start, end] = [x.start ?? 0, x.end ?? 0]
  const touches = end === y.start || y.end === start
  let [inside, partly] = [false, false]
  // Könnten diese Zeilen alle in `x` stehen? Privates ist dort nur eine Summe.
  const within = (part: readonly Line[]): boolean => {
    const pairs = match(part, x.lines, 'copy')
    return fits(sumsOf(part.filter((l) => !pairs.has(l))), x.hidden ?? sumsOf([]))
  }
  const size = x.lines.length + (x.hidden?.entryCount ?? 0)
  for (const lines of y.lines.length > 1 ? [y.lines, [...y.lines].reverse()] : [y.lines]) {
    const balances = lines.reduce<number[]>((list, l) => [...list, (list.at(-1) ?? 0) + l.cents], [y.start ?? 0])
    const n = lines.length
    // `x` ganz in `y`
    for (let i = 0; i + size <= n && !inside; i++) inside = balances[i] === start && balances[i + size] === end && within(lines.slice(i, i + size))
    // Anfang oder Ende von `y` ist nur ein Stück von `x`
    for (let k = 1; k < Math.min(n, size) && !partly; k++) partly = (balances[k] === end && within(lines.slice(0, k))) || (balances[n - k] === start && within(lines.slice(n - k)))
  }
  // `y` ganz in `x`: Der Rest von `x` muss davor und danach Platz haben
  if (!inside && within(y.lines)) inside = x.start === y.start || x.end === y.end || mayPass({ ...x, stored: true }, y)
  // Zeigt eine den ganzen Tag, gibt es daneben nichts
  if (inside && (isFull(x) || isFull(y))) return 'copy'
  if (partly || inside === touches) return 'open'
  return inside ? 'copy' : 'next'
}

// `copy`: derselbe Abschnitt, bewiesen. `next`: Eine schließt an die andere an, bewiesen. `apart`: andere Stellen des Kontos.
// `open`: Beides ist möglich.
type Relation = 'copy' | 'next' | 'apart' | 'open'
function relate(x: DaySeg, y: DaySeg): Relation {
  // Kennungen der Bank vor den Salden: Kehrt der Saldo zurück, schließt auch eine Kopie scheinbar an
  if (sameReferences(x, y)) return 'copy'
  if (inSequence(x, y)) return 'next'
  // Zwei CSV-Dateien sind keine Seiten voneinander, und ihr Zeitraum reicht bis zum Abruf
  if (x.format === 'csv' && y.format === 'csv') return compareCsv(x, y)
  const [a, b] = [spanOfExtents(x), spanOfExtents(y)]
  const how = compareSegs(x, y)
  // Bei Nachgebuchtem sagt der Saldo dieses Tages nicht, dass eine an die andere anschließt; ebenso, wenn der eine Zeitraum im
  // anderen liegt (dort kann Nachgebuchtes an einem früheren Tag stehen) oder beide den ganzen Tag zeigen, ohne dass
  // die Auszüge selbst aneinander anschließen
  const inside = nested(a, b) && (a.fromDate !== b.fromDate || a.toDate !== b.toDate)
  if (how === 'next' && (x.foreign || y.foreign || x.vague || y.vague || inside || (isFull(x) && isFull(y) && !consecutive(x, y))) && eitherCovers(x, y)) return 'open'
  // Zeigen beide neben einer gemeinsamen Zeile je noch eine andere, kann die gemeinsame dieselbe sein, solange die Auszüge nicht
  // nachweislich aneinander anschließen
  if (how !== 'copy' && !consecutive(x, y) && match(y.lines, x.lines, 'page').size > 0) return 'open'
  return how === 'copy' && bookedLate(x, y) ? 'open' : how
}

// Trägt eine den Tag nach und liegt ihr Zeitraum nicht in dem der anderen? Dann ist sie nicht sicher eine Kopie
function bookedLate(x: DaySeg, y: DaySeg): boolean {
  return (x.foreign || y.foreign) && !nested(spanOfExtents(x), spanOfExtents(y))
}

function compareCsv(x: DaySeg, y: DaySeg): Relation {
  if (x.start !== null && y.start !== null) return y.stored ? runsOf(y, x) : runsOf(x, y)
  // Nennt die Datei Salden und nur einer am Tag ist nicht zu belegen, wird gefragt. Vom Gespeicherten ist nicht bekannt, ob es welche
  // nannte. Ohne Salden ist dasselbe, was in beiden steht.
  const balances = (s: DaySeg): boolean => s.stored || s.extents.some((e) => e.opening !== null || e.unsure)
  return balances(x) && balances(y) && !isFull(x) && !isFull(y) ? 'open' : 'copy'
}

function compareSegs(x: DaySeg, y: DaySeg): Relation {
  const known = x.start !== null && y.start !== null
  const touches = known && (x.end === y.start || y.end === x.start)
  const overlaps = known && (x.start === y.start || x.end === y.end || passes(x, y) || passes(y, x))
  // Zeigt eine den ganzen Tag und ist die andere nach ihrem Zeitraum keine weitere Seite davon, ist sie eine Kopie. Widersprechen
  // sich dagegen ihre Salden vor dem Tag oder schließen sie aneinander an, kann eine der beiden Nachgebuchtes zeigen, auch bei zwei
  // Formaten: Dann wird gefragt (#1459)
  if ((isFull(x) || isFull(y)) && !mayContinue(x, y)) return oneAfterOther(x, y) || (known && !overlaps && (touches || (!mayPass(x, y) && !mayPass(y, x)))) ? 'open' : 'copy'
  if (touches && !overlaps && !mayPass(x, y) && !mayPass(y, x)) return 'next'
  if ((x.inner || y.inner) && !siblings(x, y)) return 'copy'
  const numbers = x.extents.every((a) => y.extents.every((b) => otherSheet(a.sheet, b.sheet)))
  // Zwei Blätter derselben Datei mit eigener Nummer, die aneinander anschließen. Nur eine gemeinsame Kennung der Bank spräche für
  // eine Kopie. Vom gespeicherten Auszug ist nur das erste Blatt bekannt.
  if (touches && numbers && !x.stored && !y.stored && !x.lines.some((l) => l.reference !== null && y.lines.some((o) => o.reference === l.reference))) return 'next'
  if (touches) {
    // Der Saldo kehrt zurück: Kopie und nächste Seite sähen gleich aus
    if (!eitherCovers(x, y)) return 'next'
    return x.whole && y.whole && x.start === y.start && !mayContinue(x, y) ? 'copy' : 'open'
  }
  const otherPages = x.extents.every((a) => y.extents.every((b) => a.page !== null && b.page !== null && a.page !== b.page))
  if (overlaps) {
    if (numbers || otherPages) return 'open'
    const pages = mayContinue(x, y)
    if (x.whole && y.whole && !pages) return 'copy'
    const full = (z: DaySeg): boolean => z.inner || (z.whole && !pages)
    // Der Saldo kann zurückgekehrt sein: Gleicher Anfang und gleiches Ende beweisen nur etwas, wenn einer der beiden ein ganzer
    // Auszug mit genanntem Zeitraum ist; dem gespeicherten sieht man das nicht an. Sonst muss der größere Teil den ganzen Tag zeigen
    const stated = (z: DaySeg): boolean => z.whole && !z.stored && !z.extents.some((e) => e.loose)
    const same = x.start === y.start && x.end === y.end && (stated(x) || stated(y))
    return (covers(x, y) && (same || full(x))) || (covers(y, x) && (same || full(y))) ? 'copy' : 'open'
  }
  if (known) return eitherCovers(x, y) || cuts(x, y) || cuts(y, x) ? 'open' : 'apart'
  return (isFull(x) || isFull(y)) && !mayContinue(x, y) ? 'copy' : 'open'
}

// Kehrt der Saldo zurück, kann eine Kopie auch die übernächste Seite sein. Dann beweist erst die völlig gleiche Zeile etwas.
const loose = (x: DaySeg, y: DaySeg): boolean => !x.inner && !y.inner && mayContinue(x, y)

function joined<T>(row: readonly DaySeg<T>[]): DaySeg<T> {
  const [first, last] = [row[0], row.at(-1)]
  if (!first || !last) throw new Error('Reihe ohne Glieder')
  const hidden = row.flatMap((x) => x.hidden ?? []).reduce<LineSums | null>((a, b) => (a ? addSums(a, b) : b), null)
  return { ...first, end: last.end, inner: false, whole: false, numbered: row.some((x) => x.numbered), extents: row.flatMap((x) => x.extents), lines: row.flatMap((x) => x.lines), stored: row.some((x) => x.stored), hidden, ids: new Set(row.flatMap((x) => [...x.ids])), chain: row.flatMap((x) => x.chain), foreign: row.some((x) => x.foreign) }
}

// Eine Zeile, über die der Vermieter entscheidet. `other`: der Umsatz, der derselbe sein kann; ohne ihn steht sie nur in einem von
// zwei Auszügen, die denselben Tag zeigen.
export type OpenLine<T> = { line: Line; source: T; other: Line | null }
export type DayResult<T> = {
  added: { line: Line; source: T }[]
  open: OpenLine<T>[]
  // Eine Quelle zeigt den ganzen Tag, aber weniger, als gilt
  differs: { source: T; sums: LineSums; total: LineSums } | null
  // Eine Quelle zeigt den ganzen Tag, und genau das gilt danach
  proven: boolean
}

const PRIVATE_SUM = 'schon eingelesen, in der Tagessumme der privaten Umsätze'
// Das Gegenstück, wenn die Zahlung in der Tagessumme des Privaten stecken kann: Mehr als diese Stelle ist nicht bekannt
export const inPrivateSum = (l: Line): boolean => l.place === PRIVATE_SUM
const privateLine = (cents: number): Line => ({ cents, name: null, iban: null, purpose: '', reference: null, fingerprint: null, parts: [], items: [], place: PRIVATE_SUM })
export const sameSums = (a: LineSums, b: LineSums): boolean => a.entryCount === b.entryCount && a.creditCents === b.creditCents && a.debitCents === b.debitCents
export const addSums = (a: LineSums, b: LineSums): LineSums => ({ entryCount: a.entryCount + b.entryCount, creditCents: a.creditCents + b.creditCents, debitCents: a.debitCents + b.debitCents })
const fits = (a: LineSums, b: LineSums): boolean => a.entryCount <= b.entryCount && a.creditCents <= b.creditCents && a.debitCents <= b.debitCents

// Zeilen, die zusammen genau diese Summen ergeben; leer, wenn es keine gibt oder die Suche zu lang würde
function summingTo(lines: readonly Line[], sums: LineSums): Line[] {
  let steps = 0
  const search = (from: number, chosen: Line[]): Line[] | null => {
    const now = sumsOf(chosen)
    if (sameSums(now, sums)) return chosen
    if (!fits(now, sums)) return null
    for (let i = from; i < lines.length && steps < 5000; i++) {
      steps++
      const line = lines[i]
      const found = line ? search(i + 1, [...chosen, line]) : null
      if (found) return found
    }
    return null
  }
  return search(0, []) ?? []
}

// `stored`: der gespeicherte Tag, `storedSums` seine Summen; mehrere, wenn alte Doppelte beiseitegelegt sind (mit und ohne sie). `isPrivate`: Zeilen, die ein Mischkonto nicht einzeln speichert;
// `unknownPayer`: Eingänge darunter, die auch die Miete eines noch unbekannten Zahlers sein können.
export function decideDay<T>(stored: readonly DaySeg<T>[], file: readonly DaySeg<T>[], storedSums: readonly LineSums[], isPrivate: (l: Line) => boolean, compare: (a: T, b: T) => number, unknownPayer: (l: Line) => boolean = () => false): DayResult<T> {
  // Erst die Datei für sich, dann ihr Ergebnis gegen den Bestand: So zählt eine Seite im ZIP wie einzeln eingelesen
  const alone = fold([], file)
  const result = stored.length === 0 ? alone : fold(stored, alone.segs, alone.open)
  // Eine Reihe aus mehreren Seiten nennt nur eine Quelle; geschrieben wird jede Zeile für die Seite, die sie zeigt
  const sourceOf = new Map(alone.added.map((a) => [a.line, a.source]))
  const open: OpenLine<T>[] = result.open.map((o) => ({ ...o, source: sourceOf.get(o.line) ?? o.source }))
  const added = result.added.flatMap(({ line, source: from }) => {
    const source = sourceOf.get(line) ?? from
    const other = countedTwice(line, file.find((y) => y.lines.includes(line))?.format)
    if (!other) return [{ line, source }]
    open.push({ line, source, other })
    return []
  })
  const news = sumsOf(added.map((a) => a.line))
  const totals = storedSums.length > 0 ? storedSums.map((sums) => addSums(sums, news)) : [news]
  const late = [...stored.filter((o) => o.foreign).flatMap((o) => o.lines), ...added.map((a) => a.line).filter((l) => file.some((y) => y.foreign && y.lines.includes(l)))]
  // Schließt eine andere Seite mitten am Tag an, zeigt keine der beiden den ganzen
  const less = open.length > 0 ? undefined : file.find((y) => isFull(y) && !totals.some((t) => sameSums(sumsOf(y.lines), t))
    && ![...stored, ...file].some((o) => o !== y && o.format === y.format && relate(o, y) === 'next')
    // Ebenso wenig einer, der nur Nachgebuchtes zeigt, oder wenn der Rest ohne das von anderen Nachgebuchte genau aufgeht
    && !y.foreign && !(late.length > 0 && totals.some((t) => sameSums(addSums(sumsOf(y.lines), sumsOf(late)), t))))
  const proven = open.length === 0 && file.some((y) => isFull(y) && totals.some((t) => sameSums(sumsOf(y.lines), t)))
  return { added, open, proven, differs: less ? { source: less.source, sums: sumsOf(less.lines), total: totals[0] ?? news } : null }

  // Zeigen zwei gespeicherte Auszüge vielleicht dieselbe Zahlung und steht sie doch zweimal da, hat der Vermieter „zwei“ geantwortet und
  // dabei womöglich eine mitgezählt, die erst jetzt in einer Datei kommt: Die dritte ist deshalb wieder eine Frage
  function countedTwice(line: Line, format: Format | undefined): Line | undefined {
    const holding = stored.flatMap((x) => { const l = x.lines.find((o) => samePayment(o, line, x.format !== format)); return l ? [{ x, l }] : [] })
    return holding.find(({ x }, i) => holding.some((o, j) => j > i && !['next', 'apart'].includes(relate(x, o.x))))?.l
  }

  function fold(base: readonly DaySeg<T>[], list: readonly DaySeg<T>[], openBefore: readonly OpenLine<T>[] = []) {
    const segs: DaySeg<T>[] = []
    for (const x of base) {
      // Was zwei Importe zu dem Tag beitrugen, gehört zusammen, wo ihre Salden aneinander anschließen. Nachgebuchtes bleibt für sich.
      const at = x.own || x.foreign ? -1 : segs.findIndex((o) => !o.own && !o.foreign && o.format === x.format && o.start !== null && x.start !== null && (o.end === x.start || x.end === o.start))
      const [o] = at < 0 ? [] : segs.splice(at, 1)
      // Heben sich zwei Stücke aus CSV-Dateien auf, passt jedes vor das andere: Ihr gemeinsamer Saldo ist dann nicht bekannt (#1018)
      const either = x.format === 'csv' && o?.end === x.start && x.end === o?.start
      segs.push(o ? { ...joined(o.end === x.start ? [o, x] : [x, o]), ...(either ? { start: null, end: null } : {}) } : x)
    }
    const added: { line: Line; source: T }[] = []
    const open: OpenLine<T>[] = []
    // Eine gespeicherte Zeile steht für höchstens eine der Datei; deren Quellen sind hier schon ohne Kopien
    const used = new Set<Line>()
    const inBase = new Set(base.flatMap((b) => b.lines))
    const shownBy = new Map<Line, DaySeg<T>[]>() // welche Quelle eines anderen Formats die Zeile auch zeigt
    // Was `place` für die laufende Quelle schon über die Kennung gefunden hat
    let matched = new Set<Line>()
    const take = (rest: Line[], pool: readonly Line[], how: Compare): { left: Line[]; pairs: Map<Line, Line> } => {
      const pairs = match(rest, pool.filter((p) => !matched.has(p) && (!used.has(p) || !inBase.has(p))), how)
      return { left: rest.filter((l) => !pairs.has(l)), pairs }
    }
    // Was diese Datei schon brachte, steht wörtlich so in ihr: erst je Auszug mit demselben Zeitraum, auch die offenen
    // Zeilen, dann über alle. So bekommt jede ihre eigene
    const owned = segs.filter((s) => s.own)
    const ownPairs = new Map<Line, Line>()
    const pairOwn = (lines: readonly Line[], pool: readonly Line[]): void => {
      const taken = new Set(ownPairs.values())
      for (const [l, p] of match(lines.filter((l) => !ownPairs.has(l)), pool.filter((p) => !taken.has(p)), 'copy')) ownPairs.set(l, p)
    }
    const sameSpan = (a: DaySeg, b: DaySeg): boolean => a.format === b.format && a.extents.some((x) => b.extents.some((y) => x.fromDate === y.fromDate && x.toDate === y.toDate))
    // Die Tagessumme, die diese Datei brachte, besteht genau aus dem Privaten, das sie dort zeigt: Für die Zahlung eines Mieters ist kein Platz
    const filled = (x: DaySeg<T>): boolean => x.own && x.hidden !== null && sameSums(sumsOf(file.filter((y) => sameSpan(x, y)).flatMap((y) => y.lines).filter(isPrivate)), x.hidden)
    if (owned.length > 0) {
      for (const y of list) pairOwn(y.lines, owned.filter((x) => sameSpan(x, y)).flatMap((x) => x.lines))
      for (const o of openBefore) {
        const from = file.find((y) => y.source === o.source)
        if (from) pairOwn([o.line], owned.filter((x) => sameSpan(x, from)).flatMap((x) => x.lines))
      }
      pairOwn(list.flatMap((y) => y.lines), owned.flatMap((x) => x.lines))
    }
    const place = (y: DaySeg<T>): void => {
      let rest = y.lines
      // Die Zahlung eines Mieters steckt nur dann sicher in der Summe des Privaten, wenn sie genau aufgeht; sonst wird gefragt (#1459)
      const intoSum = (lines: Line[], x: DaySeg<T>, sure = true): Line[] => {
        if (filled(x)) return sameSpan(x, y) ? lines.filter((l) => !isPrivate(l)) : lines
        const without = withoutHidden(lines, x.hidden)
        // Passt von zwei gleich hohen Eingängen nur einer hinein, weiß nur der Vermieter, welcher
        const either = (l: Line): boolean => unknownPayer(l) && lines.some((o) => unknownPayer(o) && o.cents === l.cents && without.includes(o) !== without.includes(l))
        const kept = without.filter((l) => !either(l))
        const proven = sure && x.hidden !== null ? summingTo(lines, x.hidden) : []
        for (const line of lines) if (!kept.includes(line) && (!isPrivate(line) || unknownPayer(line)) && (either(line) || !proven.includes(line))) open.push({ line, source: y.source, other: privateLine(line.cents) })
        return kept
      }
      matched = new Set()
      const settle = (pairs: ReadonlyMap<Line, Line>): void => { for (const p of pairs.values()) used.add(p) }
      for (const x of segs.filter((s) => !s.own && s.format === y.format)) {
        const pairs = byReference(rest.filter((l) => !matched.has(l)), y, { ...x, lines: x.lines.filter((l) => !inBase.has(l) || !used.has(l)) })
        settle(pairs)
        for (const [l, p] of pairs) matched.add(l).add(p)
      }
      rest = rest.filter((l) => !matched.has(l))
      for (const x of segs.filter((s) => s.own)) {
        const pairs = new Map(rest.flatMap((l): [Line, Line][] => { const own = ownPairs.get(l); return own && x.lines.includes(own) ? [[l, own]] : [] }))
        settle(pairs)
        rest = intoSum(rest.filter((l) => !pairs.has(l)), x)
      }
      if (rest.length === 0) return
      const others = segs.filter((s) => !s.own)
      const related = others.filter((s) => s.format === y.format).map((x) => ({ x, how: relate(x, y) }))
      const of = (how: Relation): DaySeg<T>[] => related.filter((r) => r.how === how).map((r) => r.x)
      const cross = others.filter((s) => s.format !== y.format)
      const copies = of('copy')
      // Eine Rückgabe aus 0.29.0 (#1512): Eine neu vergebene Kennung wiegt der Saldo dieses Auszugs auf, einen anderen Zweck nur
      // derselbe Saldo in beiden
      const doubtful = (line: Line, other: Line, among: readonly DaySeg<T>[]): boolean => {
        const doubt = doubtOfEarly(line, other)
        return doubt !== null && (y.start === null || (doubt === 'purpose' && among.some((x) => x.lines.includes(other) && x.start !== y.start)))
      }
      // Zeigt ein anderer Auszug dieser Datei den Umsatz unter derselben Kennung, ist er nicht der mit einer anderen Kennung hier
      const elsewhere = (l: Line): boolean => { const id = l.reference; return id !== null && y.ids.size > 0 && !y.ids.has(id) && inBase.has(l) && list.some((z) => z.format === y.format && z.ids.has(id)) }
      let whole = false // Alles aus den Kopien steht auch hier: `y` zeigt mehr vom selben Abschnitt
      if (copies.length > 0) {
        const pool = copies.flatMap((x) => x.lines).filter((l) => !elsewhere(l))
        const { left, pairs } = take(rest, pool, 'copy')
        settle(pairs)
        whole = pool.every((l) => matched.has(l) || [...pairs.values()].includes(l))
        // Vergibt eine Bank ihre Kennungen je Abruf neu, gehen beide Fassungen trotzdem ganz ineinander auf. Sonst sind zwei
        // Umsätze mit verschiedenen Kennungen eher zwei.
        const renamed = whole && left.length === 0
        for (const [line, other] of pairs) if ((!renamed && otherReference(line, other)) || (!sameLine(line, other) && copies.some((x) => x.lines.includes(other) && loose(x, y))) || doubtful(line, other, copies)) open.push({ line, source: y.source, other })
        whole &&= copies.every((x) => !x.inner && ((x.start !== null && y.start !== null) || !x.whole))
        rest = copies.reduce((lines, x) => intoSum(lines, x), left)
      }
      if (cross.length > 0) {
        // Eine Zeile steht nicht für zwei Auszüge desselben Formats, die nicht sicher Kopien voneinander sind
        const free = (l: Line): boolean => !(shownBy.get(l) ?? []).some((z) => z.format === y.format && relate(z, y) !== 'copy')
        const pool = [...cross.filter((x) => relate(x, y) !== 'next').flatMap((x) => x.lines), ...open.flatMap((o) => (o.other === null ? [o.line] : []))].filter(free)
        const { left, pairs } = take(rest, pool, 'format')
        settle(pairs)
        for (const l of [...pairs.values(), ...left]) shownBy.set(l, [...(shownBy.get(l) ?? []), y])
        // Zeigt keine der beiden den ganzen Tag, können es zwei verschiedene Seiten sein
        const none = !isFull(y) && !cross.some((x) => isFull(x) || (y.format === 'csv' && x.balanced))
        const unclear = (x: DaySeg<T>): boolean => none || bookedLate(x, y) || oneAfterOther(x, y) || (x.start !== null && y.start !== null && relate(x, y) === 'open')
        // Auch ein ganz anderer Text spricht für zwei Zahlungen, solange kein Saldo vor dem Tag dagegen spricht
        const unlike = (line: Line, other: Line, x: DaySeg<T>): boolean => !samePayment(line, other, true) && (x.start === null || x.start !== y.start)
        // Zeigt der andere Auszug dieselbe Zahlung öfter, zeigt dieser den Tag nicht ganz: Seine kann eine nachgebuchte sein
        const fewer = (line: Line, x: DaySeg<T>): boolean => (x.start === null || x.start !== y.start) && x.lines.filter((l) => samePayment(l, line, true)).length > y.lines.filter((l) => l.cents === line.cents).length
        for (const [line, other] of pairs) if (none || doubtful(line, other, cross) || cross.some((x) => x.lines.includes(other) && (unclear(x) || unlike(line, other, x) || fewer(line, x)))) open.push({ line, source: y.source, other })
        rest = left
        for (const x of cross) rest = intoSum(rest, x, !unclear(x))
        for (const line of rest) open.push({ line, source: y.source, other: null })
        return
      }
      const unsure = of('open')
      const { left, pairs } = take(rest, unsure.flatMap((x) => x.lines), 'page')
      const hidden = unsure.find((x) => x.hidden && left.length > withoutHidden(left, x.hidden).length)
      const maybePrivate = hidden ? left.filter((l) => !withoutHidden(left, hidden.hidden).includes(l)) : []
      for (const [line, other] of pairs) open.push({ line, source: y.source, other })
      for (const line of maybePrivate) open.push({ line, source: y.source, other: privateLine(line.cents) })
      const fresh = left.filter((l) => !maybePrivate.includes(l))
      if (copies.length > 0 && !whole) {
        for (const line of fresh) open.push({ line, source: y.source, other: null })
        return
      }
      for (const line of fresh) added.push({ line, source: y.source })
      const asked = fresh.length < rest.length || matched.size > 0
      if (copies.length > 0) {
        const [first] = copies
        if (!first) return
        drop(copies)
        segs.push({ ...y, source: first.source, ids: new Set([...copies, y].flatMap((x) => [...x.ids])), extents: [...copies.flatMap((x) => x.extents), ...y.extents], chain: [...copies.flatMap((x) => x.chain), ...y.chain], lines: [...copies.flatMap((x) => x.lines), ...fresh], stored: first.stored, hidden: first.hidden, ...(fresh.length < rest.length ? { start: null, end: null } : {}) })
        return
      }
      if (fresh.length === 0) return
      const mine: DaySeg<T> = { ...y, lines: fresh, ...(asked ? { start: null, end: null, inner: false, whole: false } : {}) }
      const beside = asked || y.foreign ? [] : of('next').filter((x) => !x.foreign)
      const before = beside.find((x) => x.end === y.start)
      const after = beside.find((x) => x !== before && y.end === x.start)
      const row = [before, mine, after].filter((x) => x !== undefined)
      if (row.length === 1) segs.push(mine)
      else {
        drop(row)
        segs.push(joined(row))
      }
    }
    const drop = (gone: readonly DaySeg<T>[]): void => {
      for (const g of gone) {
        const at = segs.indexOf(g)
        if (at >= 0) segs.splice(at, 1)
      }
    }
    // Zuerst, was die Salden entscheiden; eine offene Seite findet dann schon alles vor
    const rest = [...list].sort((a, b) => FORMAT_RANK[a.format] - FORMAT_RANK[b.format] || Number(b.inner) - Number(a.inner) || Number(b.whole) - Number(a.whole)
      || Number(b.start !== null) - Number(a.start !== null) || compare(a.source, b.source))
    while (rest.length > 0) {
      const format = rest[0]?.format
      const sure = rest.length > 50 ? -1 : rest.findIndex((y) => y.format === format && segs.some((x) => x.format === y.format && ['copy', 'next'].includes(relate(x, y))))
      const [y] = rest.splice(Math.max(0, sure), 1)
      if (y) place(y)
    }
    // Offen aus der Datei allein: Der Bestand kann die Zeile schon haben
    for (const o of openBefore) {
      const from = file.find((y) => y.source === o.source)
      // Hat dieselbe Datei das Private dieses Auszugs schon ganz gebracht, steht die Zeile in seiner Summe
      if (from && isPrivate(o.line) && owned.some((x) => sameSpan(x, from) && filled(x))) continue
      const free = (own: boolean): Line[] => base.filter((x) => x.own === own && (own || (from !== undefined && x.format === from.format && relate(x, from) === 'copy'))).flatMap((x) => x.lines).filter((l) => !used.has(l))
      // Was einer anderen offenen Zeile gehört, bleibt für sie
      const others = new Set([...ownPairs].flatMap(([l, p]) => (l === o.line ? [] : [p])))
      const found = [...match([o.line], free(true).filter((l) => !others.has(l)), 'format').values(), ...match([o.line], free(false), 'copy').values()][0]
      if (found) used.add(found)
      else open.push(o)
    }
    return { segs, added, open }
  }

  // Auf dem Mischkonto steht Privates nur in der Tagessumme: Passt das Fehlende dort hinein, ist es das
  function withoutHidden(lines: Line[], hidden: LineSums | null): Line[] {
    if (hidden === null || lines.length === 0 || hidden.entryCount === 0) return lines
    // Bei gleicher Anzahl müssen es dieselben sein, dann stimmt auch die Summe (#1459)
    const inside = (a: LineSums): boolean => fits(a, hidden) && (a.entryCount < hidden.entryCount || sameSums(a, hidden))
    if (inside(sumsOf(lines))) return []
    const quiet = lines.filter(isPrivate)
    if (quiet.length > 0 && inside(sumsOf(quiet))) return lines.filter((l) => !quiet.includes(l))
    // Steht hier mehr Privates als bisher: genau die Zeilen, die zusammen die gespeicherte Summe ergeben
    const same = summingTo(quiet, hidden)
    return lines.filter((l) => !same.includes(l))
  }
}
