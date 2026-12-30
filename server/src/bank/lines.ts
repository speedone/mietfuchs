// Umsatzzeilen zweier Auszüge vergleichen (#1324): Kann eine Zeile hier derselbe Umsatz sein wie eine dort? Rein; was daraus
// folgt, entscheidet overlap.ts.
import { fingerprintOf, purposeKey, type BankEntry } from './statement.ts'

// Eine Zeile auf dem Konto. Eine Sammelbuchung ist eine, gleich ob als Summe oder in Posten genannt.
export type Line = {
  cents: number
  name: string | null
  iban: string | null
  purpose: string
  reference: string | null
  fingerprint: string | null // null bei einer Sammelbuchung in Posten
  parts: Line[]
  partCount?: number // so viele Posten nennt die Bank; ein Mischkonto speichert davon nur die der Vermietung (#1573)
  items: LineItem[] // was geschrieben wird, wenn die Zeile gilt; leer bei einer gespeicherten Zeile
  former?: Former // eine Rückgabe der Datei: so stand sie bis 0.29.0 im Bestand (#1512)
  early?: { reversal: boolean } // gespeichert mit der früheren Lesart (RETURN_PARTY_VERSION), und ob sie als Rückgabe galt
  place: string // wo sie steht, für die Rückfrage
  batchCents?: number // ein Posten: der Betrag seiner Sammelbuchung
}
export type LineItem = { e: BankEntry; key: string }

// `guessed`: MT940 und CSV wissen nicht, welche Seite camt nahm. Es zählt nur, dass die Zeile keine IBAN hat und nicht als Rückgabe galt
type Former = { name: string | null; iban: string | null; fingerprint: string | null; guessed: boolean }
type Booked = Pick<BankEntry, 'bookingDate' | 'amountCents' | 'counterpartyName' | 'counterpartyIban' | 'purpose' | 'bankReference' | 'fingerprint'> & Partial<Pick<BankEntry, 'reversal' | 'formerParty'>>
type Batch = { reference: string | null; totalCents: number; part: number | null; parts: number | null }

function formerOf(e: Booked): Former | null {
  if (e.formerParty === undefined && (e.reversal !== true || e.counterpartyIban === null)) return null
  const party = e.formerParty ?? { name: null, iban: null }
  return { ...party, fingerprint: fingerprintOf({ ...e, counterpartyIban: party.iban }), guessed: e.formerParty === undefined }
}

// Welche Posten gehören zusammen? Sie stehen hintereinander, nummeriert, und ergeben ihre Summe. Auf einem Mischkonto fehlen im Bestand
// die privaten, auch der mit der Nummer 1 (#1573). Zwei Sammelbuchungen ohne Kennung über dieselbe Summe trennt dann `shown`, was die
// Datei zeigt: Stehen dort beide Posten, aber nirgends zusammen, sind es zwei. Sonst trennt, was in einer nicht sein kann.
export type PartOf = { reference: string | null; part: number | null; parts: number | null; totalCents: number; cents: number; iban: string | null }
export const partOf = (t: { amountCents: number; counterpartyIban: string | null; batchReference: string | null; batchPart: number | null; batchParts: number | null; batchTotalCents: number | null }): PartOf | null =>
  (t.batchTotalCents === null ? null : { reference: t.batchReference, part: t.batchPart, parts: t.batchParts, totalCents: t.batchTotalCents, cents: t.amountCents, iban: t.counterpartyIban })
type Group = { of: PartOf[]; left: number; whole: number }
export function batchStarts(list: readonly (PartOf | null)[], shown: readonly Line[] = []): boolean[] {
  let open: Group | null = null
  return list.map((p, n) => {
    if (p !== null && open !== null && belongs(open, p)) {
      open.of.push(p)
      open.left -= p.cents
      return false
    }
    open = p === null ? null : { of: [p], left: p.totalCents - p.cents, whole: wholeFrom(n) }
    return p !== null
  })
  // Stehen ab hier alle Posten einer Sammelbuchung da? Ihre Anzahl, sonst 0
  function wholeFrom(n: number): number {
    const [first] = list.slice(n, n + 1)
    if (!first || first.parts === null) return 0
    const next = list.slice(n, n + first.parts)
    const all = next.length === first.parts && next.every((p, i) => p !== null && p.part === i + 1 && p.reference === first.reference && p.totalCents === first.totalCents && p.parts === first.parts)
    return all && next.reduce((sum, p) => sum + (p?.cents ?? 0), 0) === first.totalCents ? first.parts : 0
  }
  function belongs({ of, left, whole }: Group, p: PartOf): boolean {
    const last = of.at(-1)
    if (last === undefined || p.reference !== last.reference || p.totalCents !== last.totalCents || p.parts !== last.parts) return false
    if (p.part !== null && last.part !== null && p.part <= last.part) return false
    const both = [...of, p]
    // Nicht jeder Bestand nennt die IBAN einer Rückgabe (#1512)
    const has = (l: Line, x: PartOf): boolean => {
      const q = x.part === null ? undefined : l.parts[x.part - 1]
      return q !== undefined && q.cents === x.cents && (q.iban === null || x.iban === null || q.iban === x.iban)
    }
    const alike = shown.filter((l) => l.parts.length === p.parts && l.cents === p.totalCents && l.reference === p.reference)
    if (alike.some((l) => both.every((x) => has(l, x)))) return true
    if (both.every((x) => alike.some((l) => has(l, x)))) return false
    if (whole > 0) return of.length < whole
    if (left === 0) return false
    // Als letzter muss er den Rest genau füllen; sonst passt er nur hinein, wenn er nicht größer ist
    if (both.length === p.parts) return p.cents === left
    return both.some((x) => Math.sign(x.cents) !== Math.sign(p.totalCents)) || Math.abs(p.cents) <= Math.abs(left)
  }
}

const euro = (cents: number): string => `${(cents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`
export function linesOf<T>(list: readonly T[], place: string, read: (v: T) => { e: Booked; batch: Batch | null; item?: LineItem }, shown: readonly Line[] = []): Line[] {
  const out: Line[] = []
  const all = list.map(read)
  const starts = batchStarts(all.map(({ e, batch }) => (batch === null ? null : { ...batch, cents: e.amountCents, iban: e.counterpartyIban })), shown)
  let open: Line | null = null
  for (const [n, { e, batch, item }] of all.entries()) {
    const items = item ? [item] : []
    const single: Line = { cents: e.amountCents, name: e.counterpartyName, iban: e.counterpartyIban, purpose: e.purpose, reference: e.bankReference, fingerprint: e.fingerprint, parts: [], items, place }
    // Nur eine Zeile der Datei hat zwei Lesarten: Was im Bestand steht, steht dort in einer
    const former = item ? formerOf(e) : null
    if (former) single.former = former
    if (!batch) {
      out.push(single)
      continue
    }
    if (open === null || starts[n]) {
      open = { cents: batch.totalCents, name: null, iban: null, purpose: '', reference: batch.reference, fingerprint: null, parts: [], ...(batch.parts === null ? {} : { partCount: batch.parts }), items: [], place }
      out.push(open)
    }
    single.place = `${place}, Posten der Sammelbuchung über ${euro(batch.totalCents)}`
    single.batchCents = batch.totalCents
    open.parts.push(single)
    open.items.push(...items)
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

// Können es dieselben Posten sein? Von einer gespeicherten Sammelbuchung fehlen auf einem Mischkonto die privaten; dann müssen ihre
// übrigen alle auch in der anderen stehen (#1573). Die Summe vergleicht der Aufrufer
const lacksParts = (l: Line): boolean => l.parts.length > 0 && netOf(l.parts) !== l.cents
function partsOf(a: Line, b: Line): [few: Line[], all: Line[]] | null {
  const [few, all] = a.parts.length <= b.parts.length ? [a, b] : [b, a]
  if (few.parts.length < all.parts.length && !lacksParts(few)) return null
  if (a.partCount !== undefined && b.partCount !== undefined && a.partCount !== b.partCount) return null
  return [few.parts, all.parts]
}

// Eine Rückgabe der Datei hat zwei Lesarten (#1512): die heutige und die, unter der 0.29.0 sie speicherte. Die frühere zählt nur
// gegenüber Zeilen aus dieser Zeit. So vergleicht jede Regel hier beide auf einmal, und es bleibt bei der einen Paarung.
const mayBeEarly = (f: Former, p: Line): boolean => p.early !== undefined && p.fingerprint !== null && (!f.guessed || (p.iban === null && !p.early.reversal))
const asBefore = (l: Line, f: Former): Line => ({ ...l, name: f.name, iban: f.iban, fingerprint: f.fingerprint, former: undefined })
// Wen eine geratene frühere Lesart nannte, sagt nur die gespeicherte Zeile
const readAs = (l: Line, p: Line): Line | null => (l.former && mayBeEarly(l.former, p) ? asBefore(l, l.former.guessed ? { ...l.former, name: p.name } : l.former) : null)
function inEitherReading(a: Line, b: Line, test: (a: Line, b: Line) => boolean): boolean {
  if (test(a, b)) return true
  const [before, other] = [readAs(a, b), readAs(b, a)]
  return (before !== null && test(before, b)) || (other !== null && test(a, other))
}

// Gepaart über die frühere Lesart, ohne dass eine gleiche Kennung es belegt: Spricht der Zweck dagegen oder nur eine andere Kennung?
export function doubtOfEarly(line: Line, stored: Line): 'purpose' | 'reference' | null {
  if (line.reference !== null && line.reference === stored.reference) return null
  if (line.parts.length > 0) {
    const doubts = partsOf(line, stored) ? [...match(line.parts, stored.parts, 'format')].map(([a, b]) => doubtOfEarly(a, b)) : []
    return doubts.find((d) => d === 'purpose') ?? doubts.find((d) => d !== null) ?? null
  }
  const { former } = line
  if (former === undefined || !mayBeEarly(former, stored) || stored.fingerprint === line.fingerprint) return null
  return stored.fingerprint !== former.fingerprint ? 'purpose' : otherReference(line, stored) ? 'reference' : null
}

// Fehlt eine Angabe auf einer Seite oder weicht nur der Text ab, können es dieselben sein. Ob sie es sind, zeigt der Saldo oder
// sagt der Vermieter.
const mayBeSame = (a: Line, b: Line, how: Compare): boolean => a.cents === b.cents && inEitherReading(a, b, (x, y) => mayBe(x, y, how))
function mayBe(a: Line, b: Line, how: Compare): boolean {
  if (how === 'page' && otherReference(a, b)) return false
  if (a.parts.length > 0 && b.parts.length > 0) {
    const both = partsOf(a, b)
    return both !== null && match(...both, how).size === both[0].length
  }
  if (a.parts.length > 0 || b.parts.length > 0) return true
  if (a.iban !== null && b.iban !== null) return a.iban === b.iban
  return a.name === null || b.name === null || startsAlike(purposeKey(a.name), purposeKey(b.name))
}

// Dieselbe Zeile, nicht nur vielleicht dieselbe. Dass ein Abruf die Kennung der Bank weglässt, trennt nicht.
export const sameLine = (a: Line, b: Line): boolean => inEitherReading(a, b, isLine)
function isLine(a: Line, b: Line): boolean {
  if (otherReference(a, b)) return false
  if (a.parts.length > 0 || b.parts.length > 0) {
    const both = a.cents === b.cents && a.parts.length > 0 && b.parts.length > 0 ? partsOf(a, b) : null
    return both !== null && both[0].every((p) => both[1].some((q) => sameLine(p, q)))
  }
  const [x, y] = [purposeKey(a.name ?? ''), purposeKey(b.name ?? '')]
  // Auch die IBAN nennt nicht jeder Abruf; mit gleichem Namen und Zweck ist es derselbe Zahler
  const samePayer = a.fingerprint === b.fingerprint || (a.cents === b.cents && x !== '' && (a.iban === null || b.iban === null) && purposeKey(a.purpose) === purposeKey(b.purpose))
  return samePayer && x === y
}

// Posten der Datei, die der gespeicherten Sammelbuchung fehlen
export function missingParts(line: Line, stored: Line): Line[] {
  if (line.parts.length === 0 || stored.parts.length === 0) return []
  const pairs = match(line.parts, stored.parts, 'format')
  return line.parts.filter((p) => !pairs.has(p))
}

// Eine Sammelbuchung in Posten und eine Zeile über dieselbe Summe, die einen anderen Zahler nennt (#1573): Das kann ihre Summe sein, denn
// manche Bank nennt dazu das eigene Konto oder einen Sammelzahler, oder ein anderer Umsatz. Es trennt sie deshalb nie, es ist eine Frage
export function namesOther(a: Line, b: Line): boolean {
  const [single, batch] = a.parts.length === 0 ? [a, b] : [b, a]
  return single.parts.length === 0 && single.iban !== null && batch.parts.some((p) => p.iban !== null && p.iban !== single.iban)
}

// Nennen beide Zeilen denselben Zahler?
export const samePayer = (a: Line, b: Line): boolean =>
  (a.iban !== null && a.iban === b.iban) || (a.name !== null && b.name !== null && purposeKey(a.name) !== '' && purposeKey(b.name) !== '' && startsAlike(purposeKey(a.name), purposeKey(b.name)))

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
// Danach die frühere Lesart der Datei gegen Zeilen aus dieser Zeit (#1512), wieder erst mit Namen
const isEarly = (l: Line): boolean => l.early !== undefined || (l.parts.length > 0 && l.parts.every((p) => p.early !== undefined))
const beforeOf = (l: Line): Line | null => (l.former ? asBefore(l, l.former) : l.parts.some((p) => p.former) ? { ...l, parts: l.parts.map((p) => (p.former ? asBefore(p, p.former) : p)) } : null)
const EARLY: readonly ((l: Line) => string)[] = [(l) => `${lookOf(l)}|${nameOf(l)}`, lookOf]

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
export const samePayment = (a: Line, b: Line, shortened: boolean): boolean => a.cents === b.cents && inEitherReading(a, b, (x, y) => isPayment(x, y, shortened))
function isPayment(a: Line, b: Line, shortened: boolean): boolean {
  if (!mayBe(a, b, 'format')) return false
  const [x, y] = [purposeKey(a.purpose), purposeKey(b.purpose)]
  if (shortened) return x === y || x === '' || y === '' || alike(x, y)
  return x === y && (a.parts.length === b.parts.length || partsOf(a, b) !== null) && nameOf(a) === nameOf(b) && (a.iban === b.iban || nameOf(a) !== '')
}
// Betrag und Text einer Zeile, um sie in einem anderen Auszug wörtlich wiederzufinden
export const textOf = (l: Line): string => `${l.cents}|${purposeKey(l.purpose)}`

// Jeder Zeile höchstens ein Gegenstück und umgekehrt, so viele wie möglich: erst die gleichen, dann über Tauschwege, damit die
// Reihenfolge nichts ausmacht. Zeilen mit verschiedenen Kennungen kommen zusammen, wenn sonst nichts übrig ist.
export function match(lines: readonly Line[], pool: readonly Line[], how: Compare): Map<Line, Line> {
  const pairs = new Map<Line, Line>()
  const used = new Set<Line>()
  const full = (): boolean => pairs.size === lines.length || pairs.size === pool.length
  const before = pool.some(isEarly) ? new Map(lines.map((l) => [l, beforeOf(l)])) : null
  const passes = [...EXACT.map((keyOf) => ({ keyOf, poolKeyOf: keyOf })), ...(before === null ? [] : EARLY.map((look) => ({
    keyOf: (l: Line) => { const was = before.get(l); return was ? look(was) : null }, poolKeyOf: (p: Line) => (isEarly(p) ? look(p) : null),
  })))]
  for (const { keyOf, poolKeyOf } of passes) {
    if (full()) return pairs
    const exact = new Map<string, Line[]>()
    for (const p of pool) {
      const key = used.has(p) ? null : poolKeyOf(p)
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
          const was = l.former && mayBeEarly(l.former, p) ? traitsOf(asBefore(l, l.former)) : null
          return !takenBy.has(p) && a && b && (hint(a, b) || (was !== null && hint(was, b))) && !otherReference(l, p) && mayBeSame(l, p, how)
        })
        if (!found) continue
        takenBy.set(found, l)
        seated.add(l)
      }
    }
  }
  // Eine Sammelbuchung sucht zuerst eine in Posten: Sonst nähme ihr ein gleich hoher einzelner Umsatz die gespeicherte weg (#1573)
  const kindFirst = (l: Line, list: readonly Line[]): readonly Line[] => (list.some((p) => p.parts.length > 0) ? [true, false].flatMap((same) => list.filter((p) => ((p.parts.length > 0) === (l.parts.length > 0)) === same)) : list)
  const inBatches = lines.some((l) => l.parts.length > 0) ? [...lines.filter((l) => l.parts.length > 0), ...lines.filter((l) => l.parts.length === 0)] : lines
  const place = (l: Line, tried: Set<Line>, strict: boolean): boolean => kindFirst(l, byCents.get(l.cents) ?? []).some((p) => {
    if (tried.has(p) || (strict && otherReference(l, p)) || !mayBeSame(l, p, how)) return false
    tried.add(p)
    const other = takenBy.get(p)
    if (other !== undefined && !place(other, tried, strict)) return false
    takenBy.set(p, l)
    return true
  })
  for (const strict of how === 'page' ? [true] : [true, false]) {
    const placed = new Set(takenBy.values())
    for (const l of inBatches) if (!pairs.has(l) && !placed.has(l)) place(l, new Set(), strict)
  }
  for (const [p, l] of takenBy) pairs.set(l, p)
  return pairs
}
