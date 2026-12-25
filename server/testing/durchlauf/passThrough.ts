// Durchlaufproben (#1341, Entwurf des Rechenkerns 2.11): Was hineingeht, muss auf der anderen Seite ankommen. Rein, ohne
// Datenbank und ohne Server; jede Probe nennt ihre Verstöße als Sätze, eine leere Liste heißt bestanden. Die Tests
// (test/durchlauf-*.test.ts) füttern sie aus Zufallsbeständen und aus den echten Wegen des Servers.
//
// P1 Beleg = Summe seiner Positionen über alle Zeiträume = Summe über alle Steuerjahre
// P2 Eine gelöschte oder geänderte Ablesung ändert nichts an einem abgeschlossenen Zeitraum
// P3 Kontoauszug: Anfangssaldo + Umsätze = Endsaldo, Auszüge schließen aneinander an oder die Lücke ist genannt
// P4 Je Objekt und Jahr: Belege = Positionen = Einträge = Steuer
import type { CostItem } from '../../../shared/types.ts'

export type Violation = string
const sum = (list: readonly number[]): number => list.reduce((a, b) => a + b, 0)
const euro = (cents: number): string => `${(cents / 100).toFixed(2)} €`

// ---------- P1 ----------

export type OutflowPart = { year: number; cents: number }
type Position = Pick<CostItem, 'id' | 'amountCents'>

// Je Position: Die Anteile über alle Steuerjahre ergeben den Betrag, jedes Jahr ist eine ganze Jahreszahl, und kein Jahr
// kommt doppelt vor. `sharesOf` ist die Regel des Servers (`outflowShares`); wirft sie, steht der Satz da.
export function outflowProbe<P extends Position>(items: readonly P[], sharesOf: (item: P) => readonly OutflowPart[]): Violation[] {
  const out: Violation[] = []
  for (const c of items) {
    let shares: readonly OutflowPart[]
    try { shares = sharesOf(c) } catch (e) { out.push(`${c.id}: Steuerjahr nicht bestimmbar (${e instanceof Error ? e.message : String(e)})`); continue }
    if (shares.length === 0) out.push(`${c.id}: steht in keinem Steuerjahr`)
    for (const s of shares) if (!Number.isInteger(s.year) || s.year < 1900 || s.year > 2200) out.push(`${c.id}: Steuerjahr „${String(s.year)}“ ist kein Jahr`)
    if (new Set(shares.map((s) => s.year)).size !== shares.length) out.push(`${c.id}: dasselbe Steuerjahr zweimal`)
    const total = sum(shares.map((s) => s.cents))
    if (shares.length > 0 && total !== c.amountCents) out.push(`${c.id}: über alle Steuerjahre ${euro(total)}, Betrag ${euro(c.amountCents)}`)
  }
  return out
}

// Je Beleg: Was hineinging (`enteredCents`), steht als Summe seiner Positionen über alle Zeiträume da.
export type Receipt = { label: string; enteredCents: number; partIds: readonly string[] }
export function receiptProbe(receipts: readonly Receipt[], items: readonly Position[]): Violation[] {
  const byId = new Map(items.map((c) => [c.id, c]))
  const owners = new Map<string, string[]>()
  const out: Violation[] = []
  for (const r of receipts) {
    const missing = r.partIds.filter((id) => !byId.has(id))
    if (missing.length > 0) out.push(`${r.label}: Position ${missing.join(', ')} gibt es nicht mehr`)
    if (new Set(r.partIds).size !== r.partIds.length) out.push(`${r.label}: dieselbe Position zweimal`)
    const total = sum(r.partIds.map((id) => byId.get(id)?.amountCents ?? 0))
    if (total !== r.enteredCents) out.push(`${r.label}: Positionen zusammen ${euro(total)}, Beleg ${euro(r.enteredCents)}`)
    for (const id of new Set(r.partIds)) owners.set(id, [...(owners.get(id) ?? []), r.label])
  }
  for (const [id, labels] of owners) if (labels.length > 1) out.push(`Position ${id} gehört zu mehreren Belegen: ${labels.join(', ')}`)
  return out
}

// Je Position: Sie steht über alle Steuerübersichten genau einmal mit ihrem ganzen Betrag da (oder, nach § 82b EStDV
// verteilt, mit Raten, die den Betrag ergeben). `expected`: die Positionen, die in den gereichten Jahren abfließen.
// `split`: wie die Steuerübersicht den Betrag aufteilt (privat, abziehbar, unentgeltlich nach § 21 Abs. 2 EStG, in Folgejahre
// verschoben nach § 82b EStDV); `of`: bei der abgeleiteten Zeile eines Folgejahres die verteilte Position.
export type TaxLine = { year: number; costItemId: string; amountCents: number; split?: { privateCents: number; deductibleCents: number; gratuitousCents: number; deferredCents: number }; of?: string }
export function taxProbe(expected: readonly Position[], lines: readonly TaxLine[], options: { spread?: ReadonlySet<string> } = {}): Violation[] {
  const out: Violation[] = []
  const seen = new Map<string, TaxLine[]>()
  for (const l of lines) seen.set(l.costItemId, [...(seen.get(l.costItemId) ?? []), l])
  for (const c of expected) {
    const own = seen.get(c.id) ?? []
    if (own.length === 0) { out.push(`${c.id}: fehlt in jeder Steuerübersicht (${euro(c.amountCents)})`); continue }
    if (own.length > 1 && !options.spread?.has(c.id)) out.push(`${c.id}: steht in ${own.length} Steuerübersichten (${own.map((l) => l.year).join(', ')})`)
    const total = sum(own.map((l) => l.amountCents))
    if (total !== c.amountCents) out.push(`${c.id}: Steuerübersichten zusammen ${euro(total)}, Betrag ${euro(c.amountCents)}`)
  }
  return out
}

// ---------- P2 ----------

// Der Stand eines abgeschlossenen Zeitraums, wie ihn die Mieter bekommen haben und wie ihn Steuer, offene Posten und Kaution
// lesen; als benannte Werte, damit der Verstoß sagt, wo es abweicht.
export type ClosedFacts = Readonly<Record<string, string>>
export function closedProbe(before: ClosedFacts, after: ClosedFacts, what: string): Violation[] {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].sort()
    .filter((k) => before[k] !== after[k])
    .map((k) => `${what}: „${k}“ des abgeschlossenen Zeitraums ist anders (vorher ${before[k] ?? 'nichts'}, jetzt ${after[k] ?? 'nichts'})`)
}

// ---------- P3 ----------

export type StatementFile = { id: string; fromDate: string; toDate: string; openingBalanceCents: number | null; closingBalanceCents: number | null; format: string }
export type Booked = { bookingDate: string; amountCents: number }
export type NamedGap = { gapAfter: string; gapBefore: string; overlapping?: true }
const nextDay = (date: string): string => new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)

// Je Datei mit Salden: Anfangssaldo plus die gespeicherten Umsätze ihrer Tage gleich Endsaldo (ein doppelter oder fehlender
// Umsatz fällt hier auf). Je Konto: Aufeinanderfolgende Dateien schließen an, oder die Lücke ist genannt (`gap`, wie
// `coverageOf` sie meldet); sagt das Konto „lückenlos von bis“ (`covered`), ergeben die Umsätze darin genau den Unterschied
// der Salden an beiden Enden.
export function statementProbe(files: readonly StatementFile[], booked: readonly Booked[], said: { covered?: { from: string; to: string }; gap?: NamedGap } = {}): Violation[] {
  const out: Violation[] = []
  if (said.gap && said.gap.gapBefore < said.gap.gapAfter) out.push(`Lücke „nach dem ${said.gap.gapAfter}, vor dem ${said.gap.gapBefore}“: Das Ende liegt vor dem Anfang`)
  const within = (from: string, to: string): number => sum(booked.filter((b) => b.bookingDate >= from && b.bookingDate <= to).map((b) => b.amountCents))
  const balanced = files.flatMap((f) => (f.format !== 'csv' && f.openingBalanceCents !== null && f.closingBalanceCents !== null ? [{ ...f, opening: f.openingBalanceCents, closing: f.closingBalanceCents }] : []))
    .sort((a, b) => (a.fromDate < b.fromDate ? -1 : a.fromDate > b.fromDate ? 1 : a.toDate < b.toDate ? -1 : a.toDate > b.toDate ? 1 : 0))
  for (const f of balanced) {
    const moved = within(f.fromDate, f.toDate)
    if (f.opening + moved !== f.closing) out.push(`Auszug ${f.fromDate} bis ${f.toDate}: Anfangssaldo ${euro(f.opening)} plus Umsätze ${euro(moved)} ist nicht der Endsaldo ${euro(f.closing)}`)
  }
  // Der Saldo am Morgen jedes Tages, soweit ein Auszug ihn kennt: Zwei Auszüge über denselben Tag dürfen sich nicht widersprechen.
  const morning = new Map<string, { cents: number; file: string }>()
  const claim = (day: string, cents: number, file: string): void => {
    const known = morning.get(day)
    if (known === undefined) morning.set(day, { cents, file })
    else if (known.cents !== cents) out.push(`Saldo am Morgen des ${day}: ${euro(known.cents)} laut Auszug ${known.file}, ${euro(cents)} laut Auszug ${file}`)
  }
  for (const f of balanced) { claim(f.fromDate, f.opening, `${f.fromDate} bis ${f.toDate}`); claim(nextDay(f.toDate), f.closing, `${f.fromDate} bis ${f.toDate}`) }
  // Zwischen zwei Auszügen, die nicht anschließen, liegt eine Lücke; sie muss genannt sein, sonst gilt das Konto fälschlich als vollständig.
  let reach = balanced[0]?.toDate
  for (const f of balanced.slice(1)) {
    if (reach === undefined) break
    if (f.fromDate > nextDay(reach)) {
      const named = said.gap !== undefined && said.gap.gapAfter <= reach && said.gap.gapBefore >= f.fromDate
      const outside = said.covered !== undefined && (said.covered.from >= f.fromDate || said.covered.to <= reach)
      if (!named && !outside) out.push(`Zwischen ${reach} und ${f.fromDate} fehlt ein Auszug, und die Lücke ist nicht genannt`)
    }
    if (f.toDate > reach) reach = f.toDate
  }
  if (said.covered) {
    const first = morning.get(said.covered.from)
    const last = morning.get(nextDay(said.covered.to))
    if (!first || !last) out.push(`„Lückenlos vom ${said.covered.from} bis ${said.covered.to}“, aber kein Auszug nennt den Saldo an beiden Enden`)
    else if (first.cents + within(said.covered.from, said.covered.to) !== last.cents) {
      out.push(`„Lückenlos vom ${said.covered.from} bis ${said.covered.to}“: Anfangssaldo ${euro(first.cents)} plus Umsätze ${euro(within(said.covered.from, said.covered.to))} ist nicht der Endsaldo ${euro(last.cents)}`)
    }
  }
  return out
}

// Jeder Umsatz genau einmal: was die Bank gebucht hat, gegen das Gespeicherte, als Mengen mit Vielfachheit.
export function onceProbe(truth: readonly (Booked & { purpose?: string })[], stored: readonly (Booked & { purpose?: string })[]): Violation[] {
  const keyOf = (b: Booked & { purpose?: string }): string => `${b.bookingDate} ${b.amountCents} ${b.purpose ?? ''}`
  const count = (list: readonly (Booked & { purpose?: string })[]): Map<string, number> => { const m = new Map<string, number>(); for (const b of list) m.set(keyOf(b), (m.get(keyOf(b)) ?? 0) + 1); return m }
  const [want, got] = [count(truth), count(stored)]
  return [...new Set([...want.keys(), ...got.keys()])].sort().flatMap((k) => {
    const [w, g] = [want.get(k) ?? 0, got.get(k) ?? 0]
    return w === g ? [] : [`Umsatz ${k}: ${w}-mal gebucht, ${g}-mal gespeichert`]
  })
}

// ---------- P4 ----------

// Eine Zeile je Objekt und Jahr. Alle vier Zahlen meinen dieselben Kosten: was die Belege nennen, was als Positionen dasteht,
// was die Abrechnungen daraus an Mieter und Vermieter verteilen, und was die Steuerübersicht zeigt (abziehbar, privat,
// unentgeltlich, dazu die Zuführung zur Rücklage, die sie eigens führt).
export type TotalsRow = { propertyId: string; year: number; receiptsCents: number; positionsCents: number; entriesCents: number; taxCents: number }
export function totalsProbe(rows: readonly TotalsRow[]): Violation[] {
  return rows.flatMap((r) => {
    const all = [['Belege', r.receiptsCents], ['Positionen', r.positionsCents], ['Einträge', r.entriesCents], ['Steuer', r.taxCents]] as const
    return all.every(([, c]) => c === r.positionsCents) ? [] : [`${r.propertyId} ${r.year}: ${all.map(([n, c]) => `${n} ${euro(c)}`).join(', ')}`]
  })
}

// Die Zeilen aus den Teilen: je Position ihr Steuerjahr, ihr Beleg (ohne eigenen Beleg sie selbst), ihre Einträge in den
// Abrechnungen und ihre Zeilen in den Steuerübersichten.
export type TotalsInput = {
  propertyId: string
  positions: readonly { id: string; amountCents: number; year: number; receipt: string }[]
  receipts: ReadonlyMap<string, { year: number; cents: number }[]>
  entries: ReadonlyMap<string, number>
  tax: readonly TaxLine[]
  // Was die Steuerübersicht außerhalb ihrer Positionen führt (Zuführung zur Rücklage), je Jahr
  taxBeside?: ReadonlyMap<number, number>
}
export function totalsRows(i: TotalsInput): TotalsRow[] {
  const years = [...new Set([...i.positions.map((p) => p.year), ...i.tax.map((t) => t.year)])].sort((a, b) => a - b)
  const known = new Set(i.positions.map((p) => p.id))
  return years.map((year) => {
    const own = i.positions.filter((p) => p.year === year)
    return {
      propertyId: i.propertyId, year,
      receiptsCents: sum([...i.receipts.values()].flatMap((parts) => parts.filter((p) => p.year === year).map((p) => p.cents))),
      positionsCents: sum(own.map((p) => p.amountCents)),
      entriesCents: sum(own.map((p) => i.entries.get(p.id) ?? 0)),
      taxCents: sum(i.tax.filter((t) => t.year === year && known.has(t.costItemId)).map((t) => t.amountCents)) + (i.taxBeside?.get(year) ?? 0),
    }
  })
}

// Die Steuer teilt jeden Betrag restlos auf: abziehbar plus privat plus unentgeltlich plus verschoben. Was nach § 82b EStDV
// in Folgejahre verschoben ist, kommt dort als Rate zurück: Über alle Jahre hebt sich das Verschobene je Position auf, und
// abziehbar, privat und unentgeltlich ergeben zusammen ihren Betrag. `lines` braucht dafür alle Jahre der Verteilung.
export function taxSplitProbe(positions: readonly Position[], lines: readonly TaxLine[]): Violation[] {
  const out: Violation[] = []
  const byPosition = new Map<string, TaxLine[]>()
  for (const l of lines) {
    if (!l.split) continue
    const s = l.split
    const parts = s.privateCents + s.deductibleCents + s.gratuitousCents + s.deferredCents
    if (parts !== l.amountCents) out.push(`${l.costItemId} ${l.year}: abziehbar ${euro(s.deductibleCents)} + privat ${euro(s.privateCents)} + unentgeltlich ${euro(s.gratuitousCents)} + verschoben ${euro(s.deferredCents)} ist nicht der Betrag ${euro(l.amountCents)}`)
    const id = l.of ?? l.costItemId
    byPosition.set(id, [...(byPosition.get(id) ?? []), l])
  }
  for (const c of positions) {
    const own = byPosition.get(c.id) ?? []
    if (own.length === 0) continue
    const deferred = sum(own.map((l) => l.split?.deferredCents ?? 0))
    if (deferred !== 0) out.push(`${c.id}: von der Verteilung bleiben über alle Jahre ${euro(deferred)} verschoben`)
    const counted = sum(own.map((l) => (l.split?.privateCents ?? 0) + (l.split?.deductibleCents ?? 0) + (l.split?.gratuitousCents ?? 0)))
    if (counted !== c.amountCents) out.push(`${c.id}: abziehbar, privat und unentgeltlich über alle Jahre ${euro(counted)}, Betrag ${euro(c.amountCents)}`)
  }
  return out
}
