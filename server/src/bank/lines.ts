// Umsatzzeilen zweier Auszüge vergleichen (#1324): Kann eine Zeile hier derselbe Umsatz sein wie eine dort? Rein; was daraus
// folgt, entscheidet overlap.ts.
import { purposeKey, type BankEntry } from './statement.ts'

// Eine Zeile auf dem Konto. Eine Sammelbuchung ist eine, gleich ob als Summe oder in Posten genannt.
export type Line = {
  cents: number
  name: string | null
  iban: string | null
  purpose: string
  reference: string | null
  fingerprint: string | null // null bei einer Sammelbuchung in Posten
  parts: Line[]
  items: LineItem[] // was geschrieben wird, wenn die Zeile gilt; leer bei einer gespeicherten Zeile
  place: string // wo sie steht, für die Rückfrage
}
export type LineItem = { e: BankEntry; key: string }

type Booked = Pick<BankEntry, 'amountCents' | 'counterpartyName' | 'counterpartyIban' | 'purpose' | 'bankReference' | 'fingerprint'>
type Batch = { reference: string | null; totalCents: number }

export function linesOf<T>(list: readonly T[], place: string, read: (v: T) => { e: Booked; batch: Batch | null; item?: LineItem }): Line[] {
  const out: Line[] = []
  let open: { line: Line; left: number } | null = null
  for (const v of list) {
    const { e, batch, item } = read(v)
    const items = item ? [item] : []
    const single: Line = { cents: e.amountCents, name: e.counterpartyName, iban: e.counterpartyIban, purpose: e.purpose, reference: e.bankReference, fingerprint: e.fingerprint, parts: [], items, place }
    if (!batch) {
      out.push(single)
      continue
    }
    // Die Posten einer Sammelbuchung stehen hintereinander und ergeben zusammen ihre Summe
    if (!open || open.left === 0 || open.line.cents !== batch.totalCents || open.line.reference !== batch.reference) {
      open = { line: { cents: batch.totalCents, name: null, iban: null, purpose: '', reference: batch.reference, fingerprint: null, parts: [], items: [], place }, left: batch.totalCents }
      out.push(open.line)
    }
    open.line.parts.push(single)
    open.line.items.push(...items)
    open.left -= e.amountCents
  }
  return out
}

export type LineSums = { entryCount: number; creditCents: number; debitCents: number }
export const sumsOf = (lines: readonly Pick<Line, 'cents'>[]): LineSums => ({
  entryCount: lines.length,
  creditCents: lines.reduce((sum, l) => sum + Math.max(0, l.cents), 0),
  debitCents: lines.reduce((sum, l) => sum + Math.max(0, -l.cents), 0),
})
export const netOf = (lines: readonly Pick<Line, 'cents'>[]): number => lines.reduce((sum, l) => sum + l.cents, 0)

// `page`: zwei Seiten desselben Formats, auch eine andere Kennung der Bank trennt. `copy`: Dass beide denselben Abschnitt zeigen,
// steht fest; die Kennung trennt dann nicht. `format`: zwei Formate, die Banken verschieden kürzen; auch da trennt sie nicht.
export type Compare = 'page' | 'copy' | 'format'

const startsAlike = (a: string, b: string): boolean => a.startsWith(b) || b.startsWith(a)

// Beide nennen eine Kennung der Bank, aber nicht dieselbe
export const otherReference = (a: Line, b: Line): boolean => a.reference !== null && b.reference !== null && a.reference !== b.reference

// Fehlt eine Angabe auf einer Seite oder weicht nur der Text ab, können es dieselben sein. Ob sie es sind, zeigt der Saldo oder
// sagt der Vermieter.
function mayBeSame(a: Line, b: Line, how: Compare): boolean {
  if (a.cents !== b.cents) return false
  if (how === 'page' && otherReference(a, b)) return false
  if (a.parts.length > 0 && b.parts.length > 0) return a.parts.length === b.parts.length && match(a.parts, b.parts, how).size === a.parts.length
  if (a.parts.length > 0 || b.parts.length > 0) return true
  if (a.iban !== null && b.iban !== null) return a.iban === b.iban
  return a.name === null || b.name === null || startsAlike(purposeKey(a.name), purposeKey(b.name))
}

// Dieselbe Zeile, nicht nur vielleicht dieselbe. Dass ein Abruf die Kennung der Bank weglässt, trennt nicht.
export function sameLine(a: Line, b: Line): boolean {
  if (otherReference(a, b)) return false
  if (a.parts.length > 0 || b.parts.length > 0) return a.parts.length === b.parts.length && a.parts.every((p) => b.parts.some((q) => sameLine(p, q)))
  const [x, y] = [purposeKey(a.name ?? ''), purposeKey(b.name ?? '')]
  // Auch die IBAN nennt nicht jeder Abruf; mit gleichem Namen und Zweck ist es derselbe Zahler
  const samePayer = a.fingerprint === b.fingerprint || (a.cents === b.cents && x !== '' && (a.iban === null || b.iban === null) && purposeKey(a.purpose) === purposeKey(b.purpose))
  return samePayer && x === y
}

// Eine Sammelbuchung in Posten hat keinen eigenen Fingerabdruck; gleich ist sie mit denselben Posten
const lookOf = (l: Line): string => (l.fingerprint ?? (l.parts.length > 0 ? `${l.cents}:${l.parts.map((p) => p.fingerprint).sort().join()}` : ''))
const nameOf = (l: Line): string => (l.name === null ? '' : purposeKey(l.name))
// Woran man dieselbe Zeile erkennt, das Sicherste zuerst; `null`: sagt nichts. **Eine Kennung der Bank entscheidet immer zuerst**,
// auch zwischen zwei Abrufen, die den Text verschieden kürzen.
const EXACT: readonly ((l: Line) => string | null)[] = [
  (l) => (l.reference === null ? null : `${l.reference}|${l.cents}|${lookOf(l)}|${nameOf(l)}`),
  (l) => (l.reference === null ? null : `${l.reference}|${l.cents}`),
  (l) => (lookOf(l) === '' ? null : `${lookOf(l)}|${nameOf(l)}`),
  (l) => (lookOf(l) === '' ? null : lookOf(l)),
]

// Was außer `mayBeSame` für ein Paar spricht, das Stärkste zuerst. Nicht jeder Auszug nennt IBAN oder Namen: Sonst bliebe nicht die
// Zeile übrig, die im anderen Auszug fehlt.
type Traits = { iban: string | null; name: string; purpose: string }
const alike = (a: string, b: string): boolean => a !== '' && b !== '' && (a.includes(b) || b.includes(a))
const HINTS: readonly ((a: Traits, b: Traits) => boolean)[] = [
  (a, b) => a.iban !== null && a.iban === b.iban && a.purpose === b.purpose,
  (a, b) => a.name !== '' && a.name === b.name && a.purpose !== '' && a.purpose === b.purpose,
  (a, b) => a.iban !== null && a.iban === b.iban && alike(a.purpose, b.purpose),
  (a, b) => a.name !== '' && a.name === b.name && alike(a.purpose, b.purpose),
  (a, b) => a.iban !== null && a.iban === b.iban,
  (a, b) => a.name !== '' && a.name === b.name,
  (a, b) => a.purpose !== '' && a.purpose === b.purpose,
  (a, b) => alike(a.purpose, b.purpose),
]
const traitsOf = (l: Line): Traits => ({ iban: l.iban, name: nameOf(l), purpose: purposeKey(l.purpose) })

// Meint beides dieselbe Zahlung, so wie der Vermieter sie auf seinem Konto zählt (#1449)? Im selben Format zählen Zahler und Text,
// Schreibung und Satzzeichen ausgenommen; die IBAN nennt nicht jeder Abruf. Zwei Formate kürzen verschieden (`shortened`): Dann genügt
// ein Teil des Textes. Miete und Garage desselben Mieters bleiben getrennt.
export function samePayment(a: Line, b: Line, shortened: boolean): boolean {
  if (!mayBeSame(a, b, 'format')) return false
  const [x, y] = [purposeKey(a.purpose), purposeKey(b.purpose)]
  if (shortened) return x === y || x === '' || y === '' || alike(x, y)
  return x === y && a.parts.length === b.parts.length && nameOf(a) === nameOf(b) && (a.iban === b.iban || nameOf(a) !== '')
}
// Betrag und Text einer Zeile, um sie in einem anderen Auszug wörtlich wiederzufinden
export const textOf = (l: Line): string => `${l.cents}|${purposeKey(l.purpose)}`

// Jeder Zeile höchstens ein Gegenstück und umgekehrt, so viele wie möglich: erst die gleichen, dann über Tauschwege, damit die
// Reihenfolge nichts ausmacht. Zeilen mit verschiedenen Kennungen kommen zusammen, wenn sonst nichts übrig ist.
export function match(lines: readonly Line[], pool: readonly Line[], how: Compare): Map<Line, Line> {
  const pairs = new Map<Line, Line>()
  const used = new Set<Line>()
  const full = (): boolean => pairs.size === lines.length || pairs.size === pool.length
  for (const keyOf of EXACT) {
    if (full()) return pairs
    const exact = new Map<string, Line[]>()
    for (const p of pool) {
      const key = used.has(p) ? null : keyOf(p)
      if (key === null) continue
      const same = exact.get(key)
      if (same) same.push(p)
      else exact.set(key, [p])
    }
    for (const l of lines) {
      const key = pairs.has(l) ? null : keyOf(l)
      const same = key === null ? undefined : exact.get(key)
      const at = same?.findLastIndex((p) => !otherReference(l, p) && mayBeSame(l, p, how)) ?? -1
      const [found] = at < 0 || !same ? [] : same.splice(at, 1)
      if (!found) continue
      pairs.set(l, found)
      used.add(found)
    }
  }
  if (full()) return pairs
  const byCents = new Map<number, Line[]>()
  for (const p of pool) if (!used.has(p)) byCents.set(p.cents, [...(byCents.get(p.cents) ?? []), p])
  const takenBy = new Map<Line, Line>()
  // Zuerst belegt; ein Tauschweg darf es noch ändern, damit so viele wie möglich ein Gegenstück finden
  if (how !== 'page') {
    const traits = new Map([...lines, ...pool].map((l) => [l, traitsOf(l)]))
    const seated = new Set<Line>()
    for (const hint of HINTS) {
      for (const l of lines) {
        if (pairs.has(l) || seated.has(l)) continue
        const found = (byCents.get(l.cents) ?? []).find((p) => {
          const [a, b] = [traits.get(l), traits.get(p)]
          return !takenBy.has(p) && a && b && hint(a, b) && !otherReference(l, p) && mayBeSame(l, p, how)
        })
        if (!found) continue
        takenBy.set(found, l)
        seated.add(l)
      }
    }
  }
  const place = (l: Line, tried: Set<Line>, strict: boolean): boolean => (byCents.get(l.cents) ?? []).some((p) => {
    if (tried.has(p) || (strict && otherReference(l, p)) || !mayBeSame(l, p, how)) return false
    tried.add(p)
    const other = takenBy.get(p)
    if (other !== undefined && !place(other, tried, strict)) return false
    takenBy.set(p, l)
    return true
  })
  for (const strict of how === 'page' ? [true] : [true, false]) {
    const placed = new Set(takenBy.values())
    for (const l of lines) if (!pairs.has(l) && !placed.has(l)) place(l, new Set(), strict)
  }
  for (const [p, l] of takenBy) pairs.set(l, p)
  return pairs
}
