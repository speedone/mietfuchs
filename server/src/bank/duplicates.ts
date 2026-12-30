// Umsätze, die bis 0.29 beim Einlesen eines ZIP doppelt gespeichert wurden (#1324): Zwei Auszüge der Datei enthielten denselben
// Tag, und beide zählten. Rein und nur lesend; gelöscht wird nichts, den Weg nennt die Karte „Konten“.
//
// Der Fehler verdoppelt immer den ganzen Tag. Sicher ist er, wenn die Salden eines Auszugs es zeigen: Mit den Umsätzen, wie sie
// dastehen, geht er nicht auf, ohne die Doppelten schon. Geht er so auf, wie es dasteht, sind es echte Umsätze. Ohne Salden bleibt
// es eine Frage, denn zwei gleiche Überweisungen an einem Tag gibt es.
import type { BankDuplicates } from '../../../shared/types.ts'
import { compareText } from '../apportion.ts'
import type { BankStock, BankDay, BankImport, BankTransaction } from './model.ts'
import { batchStarts, partOf } from './lines.ts'
import { SINGLE_SOURCE_VERSION } from './statement.ts'

type Group = { transactions: BankTransaction[] }
type Suspect = { day: BankDay; owner: BankImport; times: number; groups: Group[]; exact: boolean }

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b))

// Gleiche Umsätze eines Tages. Eine Sammelbuchung steht in einem Auszug als Summe und im anderen in Posten; sie gilt als eine.
function groupsOf(transactions: readonly BankTransaction[]): Group[] {
  // Nennt die Bank für jeden gleichen Umsatz eine Kennung, trennt sie zwei echte: Die Doppelten tragen dieselbe
  const unreferenced = new Set(transactions.flatMap((t) => (t.bankReference === null ? [t.fingerprint] : [])))
  const totals = new Set(transactions.flatMap((t) => t.batchTotalCents ?? []))
  const groups = new Map<string, Group>()
  const starts = batchStarts(transactions.map(partOf))
  for (const [n, t] of transactions.entries()) {
    if (t.batchPart !== null && !starts[n]) continue
    const cents = t.batchTotalCents ?? t.amountCents
    const key = totals.has(cents) ? `batch|${cents}` : JSON.stringify([t.fingerprint, unreferenced.has(t.fingerprint) ? null : t.bankReference])
    const group = groups.get(key) ?? { transactions: [] }
    group.transactions.push(t)
    groups.set(key, group)
  }
  return [...groups.values()]
}

function suspectOf(day: BankDay, owner: BankImport, transactions: readonly BankTransaction[]): Suspect | null {
  if (transactions.length < 2) return null
  const groups = groupsOf(transactions)
  const fits = (n: number): boolean => n > 1 && day.entryCount % n === 0 && day.creditCents % n === 0 && day.debitCents % n === 0
  const times = groups.reduce((n, g) => gcd(n, g.transactions.length), day.entryCount)
  if (fits(times)) return { day, owner, times, groups, exact: true }
  // Schreiben zwei Formate denselben Umsatz verschieden, können nur noch die Salden es zeigen
  return fits(2) ? { day, owner, times: 2, groups, exact: false } : null
}

// Was die Salden zu einem Tag sagen; `null`, wenn nichts oder wenn es mit und ohne Doppelte aufgeht
function balanceVerdict(suspect: Suspect, suspects: readonly Suspect[], days: readonly BankDay[], imports: readonly BankImport[]): 'double' | 'real' | null {
  const net = (d: BankDay): number => d.creditCents - d.debitCents
  if (net(suspect.day) === 0) return null
  const times = new Map(suspects.map((s) => [s.day, s.times]))
  const verdictOf = (i: BankImport, firstDayCounts: boolean): 'double' | 'real' | null => {
    if (i.openingBalanceCents === null || i.closingBalanceCents === null) return null
    const counted = days.filter((d) => (firstDayCounts ? d.date >= i.fromDate : d.date > i.fromDate) && d.date <= i.toDate)
    if (!counted.includes(suspect.day)) return null
    const expected = i.closingBalanceCents - i.openingBalanceCents
    const real = counted.reduce((sum, d) => sum + net(d), 0) === expected
    const double = counted.reduce((sum, d) => sum + net(d) / (times.get(d) ?? 1), 0) === expected
    return real === double ? null : real ? 'real' : 'double'
  }
  // MT940 datiert den Anfangssaldo bei manchen Banken auf den Vortag; dann gehört der erste Tag nicht dazu. So gerechnet wird
  // nur, wenn die Rechnung mit allen Tagen nichts beweist, sonst ginge sie bei zwei gleichen Mieten zufällig auf (H2).
  for (const [list, firstDayCounts] of [[imports, true], [imports.filter((i) => i.format === 'mt940'), false]] as const) {
    const verdicts = list.map((i) => verdictOf(i, firstDayCounts))
    if (verdicts.includes('real')) return 'real'
    if (verdicts.includes('double')) return 'double'
  }
  return null
}

export function duplicatesOf(accountId: string, stock: Pick<BankStock, 'imports' | 'days' | 'transactions' | 'links'>): BankDuplicates[] {
  const imports = stock.imports.filter((i) => i.accountId === accountId)
  const days = stock.days.filter((d) => d.accountId === accountId)
  const byDay = new Map<string, BankTransaction[]>()
  for (const t of stock.transactions) if (t.accountId === accountId) byDay.set(t.bookingDate, [...(byDay.get(t.bookingDate) ?? []), t])
  const suspects = days.flatMap((day): Suspect[] => {
    const owner = imports.find((i) => i.id === day.importId)
    if (!owner || owner.fingerprintVersion >= SINGLE_SOURCE_VERSION) return []
    // Ein Nachtrag aus einem späteren Import gehört nicht dazu
    const suspect = suspectOf(day, owner, (byDay.get(day.date) ?? []).filter((t) => t.importId === day.importId))
    return suspect ? [suspect] : []
  })
  const linked = new Set(stock.links.map((l) => l.transactionId))
  const out: BankDuplicates[] = []
  for (const owner of imports) {
    // Nur eine Datei mit mehreren Auszügen kann den Fehler haben
    const several = /\.zip$/i.test(owner.fileName) || imports.some((i) => i.id !== owner.id && i.fileSha256 === owner.fileSha256)
    const found = suspects.filter((s) => s.owner.id === owner.id).flatMap((s) => {
      const verdict = balanceVerdict(s, suspects, days, imports)
      // Nennt die Bank für jeden Umsatz eine eigene Kennung, sind es mehrere
      const ownReferences = s.groups.some((g) => new Set(g.transactions.flatMap((t) => t.bankReference ?? [])).size > g.transactions.length / s.times)
      if (verdict === 'real' || (verdict === null && (!several || !s.exact || ownReferences))) return []
      // Beiseitegelegte Doppelte sind erledigt
      const left = (list: readonly BankTransaction[]): boolean => list.filter((t) => t.setAside === null).length > list.length / s.times
      const groups = s.exact ? s.groups.filter((g) => left(g.transactions)) : left(s.groups.flatMap((g) => g.transactions)) ? s.groups : []
      return groups.length > 0 ? [{ certain: verdict === 'double', groups }] : []
    })
    for (const certain of [true, false]) {
      const groups = found.filter((f) => f.certain === certain).flatMap((f) => f.groups)
      if (groups.length === 0) continue
      const booked = stock.transactions.filter((t) => t.importId === owner.id && linked.has(t.id))
      out.push({
        importId: owner.id, fileName: owner.fileName, fromDate: owner.fromDate, toDate: owner.toDate, certain, booked: booked.length,
        transactions: groups.flatMap(({ transactions }) => {
          const [first] = transactions
          return first ? [{
            id: first.id,
            // Bei einer Sammelbuchung auch ihre übrigen Posten
            ids: [...new Set(transactions.flatMap((t) => [t.id, ...(t.batchPart === null ? [] : (byDay.get(t.bookingDate) ?? []).filter((o) => o.batchPart !== null && o.batchReference === t.batchReference && o.batchTotalCents === t.batchTotalCents).map((o) => o.id))]))],
            bookingDate: first.bookingDate, amountCents: first.batchTotalCents ?? first.amountCents, counterpartyName: first.counterpartyName, purpose: first.purpose,
            times: transactions.length,
          }] : []
        }).sort((a, b) => compareText(a.bookingDate, b.bookingDate)),
      })
    }
  }
  return out
}
