// Einen gelesenen Kontoauszug gegen den Bestand planen (#188): Was wird gespeichert, was ist schon da, was muss der
// Vermieter beantworten. Rein: Leseergebnis, Bestand und Antworten hinein, Schreibvorgänge und Vorschau heraus. Die
// Route plant beim Ausführen in der Schreibschlange neu und vergleicht die Prüfmarke (`importToken`), wie markPaid.ts.
//
// Die Regeln stehen in docs/superpowers/specs/2026-11-12-kontoauszug-design.md unter „Import“ und tragen hier ihre
// Nummer. Zwei Grundsätze gehen allem vor:
// - **Privates nie einzeln.** Auf einem Mischkonto wird ein Umsatz nur gespeichert, wenn seine Gegenseite Mieter oder
//   Zahler ist oder der Vermieter ihn der Vermietung zuordnet. Alles andere steht nur in der Tagessumme.
// - **Kein Umsatz fällt still weg und keiner zählt still doppelt.** Welche Zeilen eines Tages neu sind, entscheidet overlap.ts,
//   für ein ZIP, eine Datei und den gespeicherten Tag gleich. Ist es nicht zu entscheiden, fragt die Vorschau; nur diese Zeile
//   bleibt bis zur Antwort zurück. Gespeichertes ändert ein Import nie, er trägt höchstens nach, unter eigenem Namen.

import { dayOfStamp } from '../../../shared/today.ts'
import crypto from 'node:crypto'
import { germanDate } from '../../../shared/law/register.ts'
import { compareText } from '../apportion.ts'
import { formatIban } from '../../../shared/iban.ts'
import type { BankImportDecision, BankImportFinding, BankImportQuestion, BankOpenDays } from '../../../shared/types.ts'
import { addIsoDays, foreignDaysOf, openDaysOf, openPeriod, withBalancesOf } from './coverage.ts'
import { addSums, assemble, chainsOf, compareParts, decideDay, hasGap, idsOf, inOrder, inPrivateSum, FORMAT_RANK, isReport, otherSheet, sameSums, segOf, sheetOf, showsWholeDay, withParts, type DaySeg, type Link, type OpenLine, type StatementPart } from './overlap.ts'
import { linesOf, netOf, samePayment, batchStarts, partOf, sumsOf, textOf, type Line, type LineSums } from './lines.ts'
import { createdOn, FINGERPRINT_VERSION, OTHERS_READ, RETURN_PARTY_VERSION, SINGLE_SOURCE_VERSION, type BankEntry, type BankReadResult, type BankStatement } from './statement.ts'
import { namesReturn, RETURN_DAYS, RETURN_FEE_CENTS } from './returns.ts'
import type { BankAccount, BankDay, BankImport, BankOpenLine, BankRefused, BankStock, BankTransaction, SkippedDay, TenancyPayer } from './model.ts'

export type ImportDecision = BankImportDecision

export type ImportQuestion = BankImportQuestion

export type ImportWrite = {
  accounts: BankAccount[]
  imports: BankImport[]
  days: BankDay[] // was der Import zu einem Tag beiträgt; steht von ihm schon etwas da, kommt es dazu
  transactions: BankTransaction[]
  replaced: { removeId: string; parts: BankTransaction[] }[]
  payers: TenancyPayer[]
  openLines: { removeIds: string[]; add: BankOpenLine[] } // offene und beantwortete Fragen, ob zwei Zeilen dieselbe Zahlung sind
  refused?: { removeIds: string[]; add: BankRefused[] } // abgelehnte Auszüge, an die das Konto erinnert (#1409)
}

// `level`: Nur was das Einlesen verhindert, ist ein Fehler
export type ImportFinding = BankImportFinding

export type ImportPlan = {
  writes: ImportWrite
  questions: ImportQuestion[]
  findings: ImportFinding[]
  // `alreadyImportedOn` (JJJJ-MM-TT) nur, wenn der Auszug schon eingelesen war und nichts zu tun bleibt: Die Oberfläche
  // baut ihre Sätze aus diesen Angaben (client/src/bankView.ts), nicht aus `sentence`.
  // `open`: Zeilen, über die der Vermieter noch entscheiden muss; sie bleiben zurück, bis er antwortet. `settled`: Zeilen, die er
  // eben als schon eingelesen bestätigt hat. `openDays`: ausgelassene Tage, mit denen die nächste Datei beginnen muss (#1018).
  // `foreign`: Buchungen in fremder Währung, zu denen dieses Einlesen einen Hinweis am Konto bringt (#1387); `refused`: ebenso
  // abgelehnte Auszüge (#1409). `balances`: Neu sind nur Anfangs- und Endsaldo (#1437).
  summary: { stored: number; knownDays: number; pending: number; open?: number; settled?: number; alreadyImportedOn?: string; openDays?: BankOpenDays; foreign?: number; refused?: number; balances?: true }
  sentence: string
  ready: boolean
  // Die Kennungen, die dieser Plan erzeugt hat; die Prüfmarke sieht von ihnen ab.
  newIds: string[]
}

export const MISSING_DAY_STATEMENT = 'Zu dieser Aufschlüsselung fehlt der Tagesauszug.'
export const DEPOSIT_ACCOUNT_HINT = 'Ein Kautionskonto lesen Sie hier bitte nicht ein.'

const accountKeyOf = (s: Pick<BankStatement, 'accountIban' | 'accountOtherId'>): string | null => s.accountIban ?? s.accountOtherId

export function accountQuestionText(q: { iban: string | null; otherId: string | null }): string {
  return `Das Konto ${q.iban ? formatIban(q.iban) : q.otherId ?? ''} wurde noch nie eingelesen. Ist es Ihr Konto für Mieteingänge? ${DEPOSIT_ACCOUNT_HINT}`
}

function groupedBy<T>(list: readonly T[], keyOf: (v: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>()
  for (const v of list) {
    const known = out.get(keyOf(v))
    if (known) known.push(v)
    else out.set(keyOf(v), [v])
  }
  return out
}
const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`
// #1558: Im Zweck eines Ausgangs: die Kaution oder das Guthaben einer Abrechnung. „Guthaben“ allein steht auch beim Aufladen einer
// Karte; der Beitrag einer Kautionsversicherung und die Kreditkarte gehören nicht dazu. Die Bank bricht den Zweck beliebig um.
const COSTS_PURPOSE = /nebenkosten|betriebskosten|heizkosten/
function namesTenantPayout(purpose: string): boolean {
  const text = purpose.toLowerCase().replace(/\s+/g, ' ')
  return /kaution(?!s?[- ]?versicherung)/.test(text)
    || (text.includes('guthaben') && (COSTS_PURPOSE.test(text) || (text.includes('abrechnung') && !/kredit ?karte/.test(text))))
}
const euro = (cents: number): string => `${(cents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`
const assertNever = (): never => {
  throw new Error('Tag fehlt im Plan')
}

const dayDifference = (a: LineSums, b: LineSums): string => (a.entryCount === b.entryCount
  ? `Eingänge ${euro(a.creditCents)} statt ${euro(b.creditCents)}, Ausgänge ${euro(a.debitCents)} statt ${euro(b.debitCents)}`
  : `${plural(a.entryCount, 'Umsatz', 'Umsätze')} statt ${b.entryCount}`)

// Die Buchungstage eines Auszugs, die abgeschlossen sind (Regel 4). Tagesauszüge (camt.053, MT940): jeder. camt.052:
// nur Tage vor dem Kalendertag der Erstellung; ohne Erstellung keiner. Ebenso eine CSV-Datei (#1018).
function closedBefore(s: BankStatement): string | null {
  if (!isReport(s.format)) return null
  return createdOn(s)
}

const balanceFails = (s: BankStatement): boolean =>
  !isReport(s.format) && s.format !== 'camt.054' && s.openingBalanceCents !== null && s.closingBalanceCents !== null
  && s.openingBalanceCents + s.entries.reduce((a, e) => a + e.amountCents, 0) !== s.closingBalanceCents

function toTransaction(e: BankEntry, id: string, accountId: string, importId: string): BankTransaction {
  return {
    id,
    accountId,
    importId,
    bookingDate: e.bookingDate,
    valueDate: e.valueDate,
    amountCents: e.amountCents,
    counterpartyName: e.counterpartyName,
    counterpartyIban: e.counterpartyIban,
    ultimatePartyName: e.ultimatePartyName,
    purpose: e.purpose,
    bankReference: e.bankReference,
    endToEndId: e.endToEndId,
    reversal: e.reversal,
    fingerprint: e.fingerprint,
    batchReference: e.batch?.reference ?? null,
    batchPart: e.batch?.part ?? null,
    batchParts: e.batch?.parts ?? null,
    batchTotalCents: e.batch?.totalCents ?? null,
    setAside: null,
    answerTenancyId: null,
    answerAs: null,
  }
}

// Der Import, zu dem die Umsätze eines Auszugs dieser Datei gehören; `used`: Er wird geschrieben, `existing`: Er steht schon da
type Taken = { source: StatementPart; importId: string; used: boolean; existing: boolean; opening: number | null; closing: number | null; skipped: Map<string, SkippedDay> }
type KeptOpen = { dk: string; date: string; accountId: string; group: string; amountCents: number | null; count: number; sameAs: string | Taken | null; owner: Taken; storedImport: string | null }

const linePlaceOf = (l: Line): { counterpartyName: string | null; counterpartyIban: string | null; purpose: string; parts: number; place: string; batchCents?: number } =>
  ({ counterpartyName: l.name, counterpartyIban: l.iban, purpose: l.purpose, parts: l.parts.length === 0 ? 0 : l.partCount ?? l.parts.length, place: l.place, ...(l.batchCents === undefined ? {} : { batchCents: l.batchCents }) })

// Offene Zeilen, die dieselbe Zahlung meinen: Zu ihnen gibt es eine Frage. `lookOf`: gleich aussehende vergleicht es nur einmal.
function paymentsOf<T>(open: readonly OpenLine<T>[], lookOf: (l: Line) => string, same: (a: Line, b: Line) => boolean): OpenLine<T>[][] {
  const groups: { looks: Line[]; lines: OpenLine<T>[] }[] = []
  for (const lines of groupedBy(open, (o) => lookOf(o.line)).values()) {
    const [{ line } = assertNever()] = lines
    const mine = groups.filter((g) => g.looks.some((x) => same(x, line)))
    for (const g of mine) groups.splice(groups.indexOf(g), 1)
    groups.push({ looks: [...mine.flatMap((g) => g.looks), line], lines: [...mine.flatMap((g) => g.lines), ...lines] })
  }
  return groups.map((g) => g.lines)
}

export function planBankImport(
  read: BankReadResult,
  stock: BankStock,
  decisions: readonly ImportDecision[],
  file: { sha256: string; name: string },
  newId: () => string,
  now: string,
): ImportPlan {
  const newIds: string[] = []
  const id = (): string => {
    const v = newId()
    newIds.push(v)
    return v
  }
  const writes: ImportWrite = { accounts: [], imports: [], days: [], transactions: [], replaced: [], payers: [], openLines: { removeIds: [], add: [] } }
  const questions: ImportQuestion[] = []
  const findings: ImportFinding[] = read.problems.map(({ of: _, ...p }) => ({ level: 'error' as const, ...p }))
  const warn = (where: string, message: string): void => { findings.push({ where, message, level: 'warning' }) }
  let knownDays = 0
  const daysOfImport = new Map<string, BankDay[]>()
  let pending = 0
  const alreadyImported: string[] = []

  // #1558: was dieser Lauf für die Vermietung behält oder noch erfragt, auch von Tagen, die auf eine Antwort warten
  const met: (Pick<BankTransaction, 'accountId' | 'counterpartyIban' | 'bookingDate' | 'amountCents' | 'purpose' | 'reversal' | 'setAside'> & { asked?: true })[] = []
  const answered = new Map<string, Pick<BankTransaction, 'answerTenancyId' | 'answerAs'>>()
  const accountDecision = new Map<string, { accept: boolean; rental: boolean }>()
  const entryDecision = new Map<string, Extract<ImportDecision, { type: 'entry' }>>()
  const lineDecision = new Map<string, number | 'all'>()
  for (const d of decisions) {
    if (d.type === 'account') accountDecision.set(d.iban, { accept: d.accept, rental: d.accept && d.rental === true })
    else if (d.type === 'line') lineDecision.set(d.key, d.separate ? d.extra ?? 'all' : 0)
    else entryDecision.set(d.key, d)
  }

  const accounts = [...stock.accounts]
  const accountOf = (key: string): BankAccount | undefined => accounts.find((a) => a.iban === key || (a.iban === null && a.otherId === key))
  const storedTransactions = groupedBy(stock.transactions, (t) => `${t.accountId}|${t.bookingDate}`)
  const transactionsByImport = groupedBy(stock.transactions, (t) => t.importId)
  const beside = new Map<string, Set<string>>()
  const importIds = new Map<string, Set<string>>()
  const storedDays = groupedBy(stock.days, (d) => `${d.accountId}|${d.date}`)
  const counterpartIbans = new Set([...stock.tenancyIbans.map((t) => t.iban), ...stock.payers.map((p) => p.iban)])
  const ownIbans = new Set([...stock.ownIbans, ...stock.accounts.flatMap((a) => (a.iban ? [a.iban] : []))])
  // Die Importe, die beim Abgleich der Umsätze mitreden. Einer, der nur seine Salden brachte (#1437), zählt allein für „lückenlos“: Was
  // doppelt ist und was gefragt wird, soll nicht davon abhängen, ob er gemerkt ist.
  const withDays = new Set(stock.days.map((d) => d.importId))
  const bringing = stock.imports.filter((i) => withDays.has(i.id) || i.skippedDays?.some((d) => !d.known))
  const payerKeys = new Set(stock.payers.map((p) => `${p.tenancyId}|${p.iban}`))
  const askedAccounts = new Set<string>()

  // Aufschlüsselungen (camt.054) zuletzt: Sie zerlegen, was die Tagesauszüge derselben Datei gerade angelegt haben.
  const ordered = read.statements.map((s, index) => ({ s, index }))
    .sort((a, b) => Number(a.s.format === 'camt.054') - Number(b.s.format === 'camt.054') || a.index - b.index)

  // Erster Durchgang je Auszug: Konto, Saldenprobe, abgeschlossene Tage. Welche Zeilen eines Tages gelten, entscheidet der zweite.
  const parts: StatementPart[] = []
  // Was aus einer CSV-Datei (#1018) oder einem Tagesbericht (camt.052, #1321) ausbleibt: Es fehlte sonst unbemerkt, wenn die
  // nächste Datei später beginnt
  const skippedOf = new Map<StatementPart, SkippedDay[]>()
  const seen = new Set<string>()
  const breakdowns: { s: BankStatement; key: string; where: string }[] = []
  const refused: { s: BankStatement; key: string }[] = []
  for (const { s, index } of ordered) {
    const where = whereOf(s, index)
    const key = accountKeyOf(s)
    if (key === null) continue // der Leser hat es gemeldet
    if (s.format === 'camt.054') {
      breakdowns.push({ s, key, where })
      continue
    }
    // Dieselbe Seite zweimal in der Datei (etwa doppelt im ZIP) zählt einmal: gleiche Umsätze, Salden und Seitenzahl. Ohne
    // Seitenzahl kann es ebenso die übernächste Seite sein, wenn der Saldo zurückkehrt; das entscheidet overlap.ts (#1324).
    const identity = JSON.stringify([key, s.format, s.statementId, s.page, s.fromDate, s.toDate, s.openingBalanceCents, s.closingBalanceCents, s.heldBalances, s.foreign, s.entries.map((e) => [e.fingerprint, e.amountCents, e.bankReference])])
    if (seen.has(identity) && (s.page !== undefined || s.entries.length === 0)) continue
    seen.add(identity)
    // Regel 1: Saldenprobe. Der Leser meldet sie; übernommen wird der Auszug dann nicht.
    if (balanceFails(s)) {
      if (!s.refused) findings.push({ where, message: 'Dieser Auszug wird nicht übernommen, weil Anfangssaldo, Umsätze und Endsaldo nicht zusammenpassen.', level: 'error' })
      refused.push({ s, key })
      continue
    }
    // Regel 3: Konto.
    let account = accountOf(key)
    if (!account) {
      const answer = accountDecision.get(key)
      if (answer === undefined) {
        if (!askedAccounts.has(key)) questions.push({ type: 'account', iban: s.accountIban, otherId: s.accountIban ? null : s.accountOtherId })
        askedAccounts.add(key)
        continue
      }
      if (!answer.accept) continue
      // „Ja, ein Konto nur für die Vermietung“ (Nachtrag 13.11.) ist dieselbe ausdrückliche Bestätigung wie in der Karte
      // „Konten“: Ab jetzt wird jeder Umsatz einzeln gespeichert, und es gibt keine Rückfrage zu Eingängen.
      account = {
        id: id(),
        iban: s.accountIban,
        otherId: s.accountIban ? null : s.accountOtherId,
        label: `Konto ${key.slice(-4)}`,
        kind: answer.rental ? 'rental' : 'mixed',
        rentalConfirmedAt: answer.rental ? now : null,
      }
      accounts.push(account)
      writes.accounts.push(account)
      if (account.iban) ownIbans.add(account.iban)
    }
    // Regel 4: abgeschlossene Tage. Ein Bericht, der mitten am Tag beginnt, deckt seinen ersten Tag nicht ganz ab
    // (Durchsicht W5); dessen Umsätze kommen mit dem Tagesauszug.
    const before = closedBefore(s)
    const partialFirst = s.format === 'camt.052' && !s.fromWholeDay ? s.fromDate : null
    const closed = s.entries.filter((e) => (before === null || e.bookingDate < before) && (partialFirst === null || e.bookingDate > partialFirst))
    pending += s.entries.length - closed.length
    const entryDates = closed.map((e) => e.bookingDate).sort(compareText)
    const open = !isReport(s.format) ? [] : [...(s.skippedDays ?? []), ...[...new Set(s.entries.map((e) => e.bookingDate))].filter((d) => !entryDates.includes(d)).map((day): SkippedDay => ({ day }))]
    // Buchungen in fremder Währung (#1387): nur Tag und Anzahl, denn Privates steht auf einem Mischkonto nie einzeln da
    const foreignDays = groupedBy((s.foreign ?? []).filter((f) => !open.some((o) => o.day === f.date)), (f) => f.date)
    const held = s.heldBalances ?? { opening: s.openingBalanceCents, closing: s.closingBalanceCents }
    const rest = isReport(s.format) || held.opening === null || held.closing === null ? null : held.closing - held.opening - s.entries.reduce((sum, e) => sum + e.amountCents, 0)
    const skipped = [...open, ...[...foreignDays].map(([day, list]): SkippedDay => ({ day, foreign: list.length, ...(rest ? { rest } : {}) }))].sort((a, b) => compareText(a.day, b.day))
    let fromDate = (before === null ? s.fromDate : null) ?? entryDates[0] ?? skipped[0]?.day
    let toDate = (before === null ? s.toDate : null) ?? entryDates[entryDates.length - 1] ?? skipped.at(-1)?.day
    if (before !== null && before !== '' && entryDates.length > 0) toDate = addIsoDays(before, -1)
    if (!fromDate || !toDate) continue
    // Nachgebuchtes verschiebt den Beginn eines Tagesberichts nicht
    if (before !== null && s.fromDate !== null && s.fromDate > fromDate) fromDate = s.fromDate < toDate ? s.fromDate : toDate
    // Nur Salden, die mit den Umsätzen aufgehen; ein einzelner kann der des ganzen Auszugs sein
    const [opening, closing] = s.openingBalanceCents !== null && s.closingBalanceCents !== null ? [s.openingBalanceCents, s.closingBalanceCents] : [s.partial?.opening ?? null, s.partial?.closing ?? null]
    const balanced = s.format !== 'camt.052' && opening !== null && closing !== null
    const part: StatementPart = { s, index, accountId: account.id, fromDate, toDate, opening: balanced ? opening : null, closing: !balanced ? null : s.format === 'csv' ? opening + closed.reduce((sum, e) => sum + e.amountCents, 0) : closing, closed, pages: [] }
    parts.push(part)
    if (skipped.length > 0) skippedOf.set(part, skipped)
  }

  // Ein Import je Konto und Zeitraum (Integration D1): Der Schlüssel der Tabelle ließe zwei nicht zu. Seiten, die sich nicht zu
  // einem Auszug fügen, teilen ihn sich. `existing`: Die Datei hat ihn schon angelegt (Integration D2).
  // Am Import stehen nur die Salden des Auszugs, keine Zwischensalden einer Seite.
  const { sources, incomplete } = assemble(parts)
  sources.sort(compareParts)
  // Welche Auszüge aneinander schließen, auch über schon Eingelesenes hinweg
  const importChain = new Map<string, Link>()
  for (const [accountId, own] of groupedBy(sources, (p) => p.accountId)) {
    const stored = bringing.filter((i) => i.accountId === accountId && i.format !== 'camt.052').map((i) => ({ i, fromDate: i.fromDate, toDate: i.toDate, opening: i.openingBalanceCents, closing: i.closingBalanceCents }))
    for (const [x, chain] of chainsOf<StatementPart | (typeof stored)[number]>([...own, ...stored])) {
      if ('i' in x) importChain.set(x.i.id, chain)
      else x.chain = chain
    }
  }
  const rowKey = (p: StatementPart): string => `${p.accountId}|${p.fromDate}|${p.toDate}`
  const taken = new Map<string, Taken>()
  for (const [key, all] of groupedBy(sources, rowKey)) {
    // Ein Bericht, der nur ausgelassene Tage bringt, gibt dem Import weder Format noch Salden
    const filled = all.filter((p) => !isReport(p.s.format) || p.closed.length > 0)
    // Zeigen zwei Formate denselben Zeitraum, kommen die Zeilen aus dem mit Vorrang; dessen Format und Salden nennt der Import
    const list = [...(filled.length > 0 ? filled : all)].sort((a, b) => FORMAT_RANK[a.s.format] - FORMAT_RANK[b.s.format])
    const [first = assertNever()] = list
    const known = stock.imports.find((i) => i.accountId === first.accountId && i.fileSha256 === file.sha256 && i.fromDate === first.fromDate && i.toDate === first.toDate)
    const balances = (p: StatementPart) => (p.s.format === 'camt.052' ? { opening: null, closing: null } : p.pages.length > 0 || p.s.format === 'csv' ? { opening: p.opening, closing: p.closing } : p.s.heldBalances ?? { opening: p.s.openingBalanceCents, closing: p.s.closingBalanceCents })
    let row = balances(first)
    const rest = list.slice(1).map(balances)
    const passed = new Set([row.opening, row.closing])
    for (let i = rest.findIndex(joins); i >= 0; i = rest.findIndex(joins)) {
      const [next = row] = rest.splice(i, 1)
      passed.add(next.opening).add(next.closing)
      const [after, before] = [next.opening !== null && next.opening === row.closing, next.closing !== null && next.closing === row.opening]
      // Der Saldo kehrt zurück, und beide Seiten könnten die erste sein: Dann steht am Import lieber kein Saldo als ein falscher
      row = after && before ? { opening: null, closing: null } : after ? { ...row, closing: next.closing } : { ...row, opening: next.opening }
    }
    // Schließt eine Seite nirgends an, fehlt eine dazwischen: Die Salden der übrigen gälten nicht für alle Tage dieses Imports
    if (list.length > 1 && [row, ...rest].some((b) => b.opening !== null && b.closing !== null) && (hasGap(list) || !inOrder(list, row.opening, row.closing) || !rest.every((b) => passed.has(b.opening) && passed.has(b.closing)))) row = { opening: null, closing: null }
    function joins(b: { opening: number | null; closing: number | null }): boolean {
      return b.opening !== b.closing && ((b.opening !== null && b.opening === row.closing) || (b.closing !== null && b.closing === row.opening))
    }
    const skipped = new Map<string, SkippedDay>()
    // Der Rest einer Seite ist nicht der des ganzen Auszugs
    const single = all.filter((p) => !isReport(p.s.format)).length === 1 && all.every((p) => p.pages.length === 0)
    for (const { rest, ...d } of all.flatMap((p) => skippedOf.get(p) ?? [])) {
      const has = skipped.get(d.day)
      // Ein offener Tag geht vor: Mit ihm kommt auch die Buchung in fremder Währung noch einmal
      const more = !d.foreign ? has?.foreign || !d.pendingOnly : has?.foreign && (has.foreign < d.foreign || (has.foreign === d.foreign && rest))
      if (!has || more) skipped.set(d.day, { ...d, ...(rest && single ? { rest } : {}) })
    }
    taken.set(key, { source: first, importId: known ? known.id : id(), used: false, existing: known !== undefined, skipped, ...row })
  }
  const takenOf = (p: StatementPart): Taken => taken.get(rowKey(p)) ?? assertNever()
  // Seiten eines Auszugs, die für sich stehen blieben: Keine zeigt sicher den ganzen Tag
  const siblings = groupedBy(sources, (p) => JSON.stringify([p.accountId, p.s.format, p.s.fromDate, p.s.toDate, createdOn(p.s)]))
  const amongPages = new Set([...siblings.values()].flatMap((list) => (list.length > 1 ? list.filter((p) => p.pages.length === 0 && list.some((o) => o !== p && (p.opening === null || o.opening !== p.opening || o.closing !== p.closing))) : [])))
  // Ebenso eine, neben der schon eine andere Seite desselben Auszugs aus einer anderen Datei eingelesen ist. Teilen beide einen
  // Saldo, ist es eher derselbe Auszug mit einem Nachtrag.
  for (const p of sources) {
    if (p.pages.length === 0 && p.opening !== null && bringing.some((i) => i.fileSha256 !== file.sha256 && i.accountId === p.accountId && i.format === p.s.format && i.fromDate === p.fromDate && i.toDate === p.toDate
      && i.openingBalanceCents !== null && i.closingBalanceCents !== null && i.openingBalanceCents !== p.opening && i.closingBalanceCents !== p.closing)) amongPages.add(p)
  }

  // Zweiter Durchgang je Konto und Tag (Regeln 6 und 7).
  const ofFile = new Set(stock.imports.filter((i) => i.fileSha256 === file.sha256).map((i) => i.id))
  const importById = new Map(stock.imports.map((i) => [i.id, i]))
  const byDay = new Map<string, { accountId: string; date: string; sources: StatementPart[] }>()
  for (const p of sources) {
    for (const date of new Set(p.closed.map((e) => e.bookingDate))) {
      const key = `${p.accountId}|${date}`
      const day = byDay.get(key) ?? { accountId: p.accountId, date, sources: [] }
      day.sources.push(p)
      byDay.set(key, day)
    }
  }
  const unchanged = new Set<string>()
  const storedOpen = groupedBy(stock.openLines ?? [], (o) => `${o.accountId}|${o.bookingDate}`)
  const keptOpen: KeptOpen[] = []
  let [stillOpen, settled] = [0, 0]
  for (const [dk, { accountId, date, sources: list }] of [...byDay].sort(([a], [b]) => compareText(a, b))) {
    const account = accounts.find((a) => a.id === accountId) ?? assertNever()
    const [first = assertNever()] = list
    const rows = storedDays.get(dk) ?? []
    const groupOf = new Map<Line, string>()
    const importOf = new Map<Line, string | Taken>()
    const showing = list.map((p) => ({ p, lines: named(linesOn(p, date), takenOf(p), groupOf, importOf) }))
    const formatIn = new Map(showing.flatMap(({ p, lines }) => withParts(lines).map((l) => [l, p.s.format] as const)))
    const { added: decided, open, differs, proven, inSum } = decideDay<StatementPart | null>(
      storedSegs(account, date, rows, importOf, showing.flatMap((x) => x.lines).filter((l) => l.parts.length > 0)), showing.map(({ p, lines }) => segOf(p, date, lines, amongPages.has(p))), rows.length === 0 ? [] : [rows.map(countedSums).reduce(addSums), rows.map(rawSums).reduce(addSums)],
      (l) => isPrivate(account, l),
      (a, b) => (a && b ? compareParts(a, b) : 0),
      (l) => unknownPayer(account, l),
      (l) => l.iban !== null && ownIbans.has(l.iban))
    // Was zu dieser Datei schon beantwortet ist, je Stelle und Import der anderen Zeile
    const before = storedOpen.get(dk) ?? []
    const known = new Map<string, number>()
    for (const o of before) if (o.fileSha256 === file.sha256 && o.sameAsImportId !== null) known.set(`${o.lineKey}|${o.sameAsImportId}`, (known.get(`${o.lineKey}|${o.sameAsImportId}`) ?? 0) + o.lineCount)
    const keep = (o: OpenLine<StatementPart | null>, count: number, sameAs: string | Taken | null): void => {
      const [line, group] = [o.line, groupOf.get(o.line) ?? '']
      const amountCents = isPrivate(account, line) ? null : line.cents
      const same = keptOpen.find((k) => k.dk === dk && k.group === group && k.sameAs === sameAs)
      if (same) same.count += count
      else keptOpen.push({ dk, date, accountId, group, amountCents, count, sameAs, owner: takenOf(o.source ?? first), storedImport: rows[0]?.importId ?? null })
    }
    // Gleiche Zahlungen sind eine Frage mit Anzahl, auch aus mehreren Auszügen (#1449): Zwei Fragen zur selben Zahlung beantwortet jeder
    // zweimal mit dem, was auf seinem Konto steht, und hätte danach eine zu viel.
    const asked: OpenLine<StatementPart | null>[] = []
    for (const o of open) {
      // Ein Rechnungsabschluss über 0 € ist keine Zahlung: Dazu gibt es nichts zu fragen
      if (o.line.cents === 0) continue
      const other = o.other && importOf.get(o.other)
      const seen = (typeof other === 'string' ? [other] : rows.map((r) => r.importId)).find((i) => (known.get(`${groupOf.get(o.line) ?? ''}|${i}`) ?? 0) > 0)
      if (seen !== undefined) {
        const at = `${groupOf.get(o.line) ?? ''}|${seen}`
        known.set(at, (known.get(at) ?? 0) - 1)
        keep(o, 1, seen)
        continue
      }
      asked.push(o)
    }
    // Hieß es zu einer Zeile dieses Tages in dieser Datei schon „Nein“, war damals über alle entschieden. Soll jetzt eine neu sein,
    // widerspricht der Abgleich den Antworten, oder ein anderer Import ist zurückgenommen: Es fragt, statt still zu buchen (#1578)
    const denied = before.some((o) => o.fileSha256 === file.sha256 && o.sameAsImportId !== null)
    const doubted = denied ? decided.filter(({ line }) => line.cents !== 0) : []
    const added = decided.filter((a) => !doubted.includes(a))
    asked.push(...doubted.map((a) => ({ ...a, other: null })))
    const news = [...added]
    const counting = [...importOf].filter(([, i]) => typeof i === 'string').map(([l]) => l).concat(withParts(added.map((a) => a.line)))
    const formatOf = (l: Line): string | undefined => {
      const owner = importOf.get(l)
      return formatIn.get(l) ?? (typeof owner === 'string' ? importById.get(owner)?.format : undefined)
    }
    const texts = new Set([...importOf.keys()].map((l) => `${formatOf(l)}|${textOf(l)}`))
    // Steht der Text im anderen Format wörtlich so da, ist er dort nicht gekürzt
    const samePaymentOf = (a: Line, b: Line): boolean => samePayment(a, b, formatOf(a) !== formatOf(b)
      && (textOf(a) === textOf(b) || (!texts.has(`${formatOf(b)}|${textOf(a)}`) && !texts.has(`${formatOf(a)}|${textOf(b)}`))))
    const lookOf = (l: Line): string => JSON.stringify([formatOf(l), l.cents, linePlaceOf(l)])
    let asking = 0
    for (const same of paymentsOf(asked, lookOf, samePaymentOf)) {
      const [o = assertNever()] = same
      const key = groupOf.get(o.line) ?? ''
      const given = lineDecision.get(key)
      // Eine Antwort, die nicht zur Anzahl passt, gilt nicht: Die Frage bleibt, statt dass eine Zahlung zu viel oder zu wenig gilt
      const answer = given === 'all' ? (same.length === 1 ? 1 : undefined) : given !== undefined && given > same.length ? undefined : given
      if (answer === undefined) {
        asking += same.length
        const looks = [...new Map(same.map((x) => [lookOf(x.line), x.line])).values()]
        const counted = counting.filter((l) => looks.some((x) => samePaymentOf(x, l)))
        // Steht dort ein anderer Text, weiß niemand, ob der Vermieter es mitzählt: Dann nennt die Frage die Stelle, aber keine Zahl
        const unlike = counted.length > 0 ? null : same.find((x) => x.other && !same.some((y) => y.line === x.other))?.other ?? null
        const other = counted[0] ?? unlike
        const shown = new Set([o.line, other].map((l) => l && JSON.stringify(linePlaceOf(l))))
        const also = [...new Map([...counted, ...same.map((x) => x.line)].map((l) => [JSON.stringify(linePlaceOf(l)), linePlaceOf(l)]))].flatMap(([look, l]) => (shown.has(look) ? [] : [l]))
        questions.push({
          type: 'line', key, bookingDate: date, amountCents: o.line.cents, count: same.length, ...linePlaceOf(o.line), other: other && linePlaceOf(other),
          // Private Umsätze eines Mischkontos stehen nur in der Tagessumme: Wie oft diese Zahlung darin steckt, weiß niemand. Der Eingang
          // eines unbekannten Zahlers kann dagegen als Miete einzeln dastehen und zählt dann mit
          ...((isPrivate(account, o.line) && !unknownPayer(account, o.line)) || unlike ? {} : { counted: counted.length }), ...(also.length > 0 ? { also } : {}),
          ...(o.sums && counted.length === 0 ? { others: o.sums.map((l) => ({ amountCents: l.cents, ...linePlaceOf(l) })) } : {}),
          ...(unlike && inPrivateSum(unlike) && (!isPrivate(account, o.line) || unknownPayer(account, o.line)) ? { privateSum: true as const } : {}),
        })
        keep(o, same.length, null)
        continue
      }
      // Nennt die Bank Kennungen, kommt die Zeile dazu, deren Kennung noch nicht dasteht; sonst brächte die nächste Datei sie noch einmal
      const refs = new Set(counting.flatMap((l) => l.reference ?? []))
      const there = (x: OpenLine<StatementPart | null>): boolean => x.line.reference !== null && refs.has(x.line.reference)
      // Danach zuerst die, deren Gegenstück nicht übernommen ist: Jede bestätigte merkt sich ihr eigenes und ist wieder offen, wenn dessen Import zurückgenommen wird
      const pinned = (x: OpenLine<StatementPart | null>): boolean => x.other !== null && counting.includes(x.other)
      const inOrder = [...same].sort((x, y) => Number(there(x)) - Number(there(y)) || Number(pinned(x)) - Number(pinned(y)))
      news.push(...inOrder.slice(0, answer))
      settled += same.length - answer
      for (const x of inOrder.slice(answer)) keep(x, 1, (x.other && importOf.get(x.other)) ?? rows[0]?.importId ?? (added[0] && importOf.get(added[0].line)) ?? null)
    }
    // Nannte die frühere Datei den Mieter nicht, steht seine Rückgabe nur in der Tagessumme, und die Miete gilt weiter als bezahlt (#1570)
    for (const { e } of new Set(inSum.flatMap((l) => l.items))) {
      if (e.amountCents >= 0 || !(e.reversal || namesReturn(e.purpose))) continue
      if (!(e.counterpartyIban !== null && counterpartIbans.has(e.counterpartyIban)) && returnedCredit(account, e) !== 'stored') continue
      warn(file.name, `Am ${germanDate(e.bookingDate)} ging eine Zahlung über ${euro(-e.amountCents)} zurück${e.counterpartyName === null ? '' : ` (${e.counterpartyName})`}. Auf diesem Konto steht sie nur in der Tagessumme der privaten Umsätze, denn eine frühere Datei nannte den Mieter nicht. War es eine Miete und ist die Rückgabe noch nicht erfasst, tragen Sie sie im Mietkonto als Zahlung der Art „Miete“ mit Minus ein.`)
    }
    // Bleiben Ein- und Ausgänge gleich, fehlt nur eine Zeile über 0 €
    if (differs && (differs.sums.creditCents !== differs.total.creditCents || differs.sums.debitCents !== differs.total.debitCents)) {
      warn(whereOf(differs.source?.s ?? first.s, differs.source?.index ?? first.index), rows.length > 0
        ? `Der ${germanDate(date)} sieht in dieser Datei anders aus (${dayDifference(differs.sums, differs.total)}). ${news.length === 0 ? 'Übernommen ist der frühere Stand' : 'Was schon eingelesen ist, bleibt; dazu kommt nur, was Mietfuchs noch nicht kannte'}; nehmen Sie den früheren Import unter „Konten“ zurück, wenn dieser Auszug gelten soll.`
        : `Der ${germanDate(date)} steht in dieser Datei in zwei Auszügen, die nicht übereinstimmen: Dieser zeigt ${dayDifference(differs.sums, differs.total)}. Übernommen ist der Auszug mit mehr Umsätzen; bitte vergleichen Sie ihn mit Ihrem Konto.`)
    }
    stillOpen += asking
    if (news.length === 0 && asking === 0 && !differs) unchanged.add(dk)
    // Zeigt ein Auszug den ganzen Tag, ist auch entschieden, was andere Dateien offen ließen
    writes.openLines.removeIds.push(...before.filter((o) => o.fileSha256 === file.sha256 || (proven && o.sameAsImportId === null)).map((o) => o.id))
    let waits = false
    // Zuerst die Eingänge: Eine Rückgabe vom selben Tag sucht ihren, und die Bank nennt sie in beliebiger Reihenfolge (#1558)
    const verdicts = new Map<BankEntry, ReturnType<typeof classify>>()
    // Ein Posten, der ohne die übrigen dazukommt (#1570), steht für sich: Mit der Summe der Sammelbuchung ginge der Tag nicht auf
    const whole = new Set(showing.flatMap(({ lines }) => lines))
    const items = news.flatMap(({ line }) => line.items)
    for (const { e, key } of [...items.filter((x) => x.e.amountCents >= 0), ...items.filter((x) => x.e.amountCents < 0)]) {
      const verdict = classify(account, e, key)
      verdicts.set(e, verdict)
      if (verdict !== 'private') met.push({ ...e, accountId: account.id, setAside: verdict === 'transfer' ? 'transfer' : null, ...(verdict === 'question' ? { asked: true as const } : {}) })
    }
    const byImport = new Map<Taken, { lines: Line[]; keep: BankTransaction[] }>()
    for (const { line, source } of news) {
      const owner = takenOf(source ?? first)
      const own = byImport.get(owner) ?? { lines: [], keep: [] }
      own.lines.push(line)
      for (const { e: shown, key } of line.items) {
        const verdict = verdicts.get(shown)
        const e = whole.has(line) ? shown : { ...shown, batch: null }
        if (verdict === 'question') waits = true
        else if (verdict !== 'private') own.keep.push({ ...toTransaction(e, '', account.id, owner.importId), setAside: verdict === 'transfer' ? 'transfer' : null, ...(answered.get(key) ?? {}) })
      }
      byImport.set(owner, own)
    }
    // Ein Tag mit offener Rückfrage zu einem Eingang wird erst geschrieben, wenn sie beantwortet ist: Halb geschrieben wäre er
    // bekannt, und der Rest fehlte für immer.
    if (waits) continue
    for (const [owner, { lines, keep }] of byImport) {
      owner.used = true
      writes.days.push({ accountId: account.id, date, importId: owner.importId, ...sumsOf(lines) })
      for (const t of keep) writes.transactions.push({ ...t, id: id() })
    }
  }
  // Ein Auszug mit Salden zählt für „lückenlos“ (coverage.ts), auch wenn eine CSV-Datei seine Umsätze schon gebracht hat (#1437). Nicht,
  // wenn andere Auszüge mit Salden jeden seiner Tage enthalten: Dann sagt er nichts Neues. Der längste zuerst, sonst käme bei Tages-
  // und Monatsauszug in einer Datei beides.
  let balancesOnly = false
  const spanOf = ({ source }: Taken): number => Date.parse(source.toDate) - Date.parse(source.fromDate)
  for (const t of [...taken.values()].sort((a, b) => spanOf(b) - spanOf(a))) {
    if (t.used || t.existing || !hasBalances(t) || openPeriod(t.source, balancedAt(t.source.accountId)) === null) continue
    t.used = true
    balancesOnly = true
  }
  for (const { date, accountId, group, amountCents, count, sameAs, owner, storedImport } of keptOpen) {
    const importIdOf = (t: Taken): string | null => (t.used || t.existing ? t.importId : null)
    const sameAsImportId = sameAs === null || typeof sameAs === 'string' ? sameAs : importIdOf(sameAs) ?? storedImport
    // Eine Antwort ohne eingelesenes Gegenstück gilt nur für diesen Lauf
    if (sameAs !== null && sameAsImportId === null) continue
    const row = { accountId, importId: importIdOf(owner), sameAsImportId, fileSha256: file.sha256, fileName: file.name, lineKey: group, bookingDate: date, amountCents, lineCount: count }
    // Steht sie schon genau so da, bleibt sie
    const at = writes.openLines.removeIds.findIndex((r) => (storedOpen.get(`${accountId}|${date}`) ?? []).some((o) => o.id === r && Object.entries(row).every(([k, v]) => o[k as keyof BankOpenLine] === v)))
    if (at >= 0) writes.openLines.removeIds.splice(at, 1)
    else writes.openLines.add.push({ id: id(), ...row })
  }
  // Regel 2: schon eingelesen. Ein Auszug, dessen Tage ein anderer derselben Datei hergab (#1324), hat keinen eigenen Import.
  const knownDates = new Set<string>()
  for (const p of sources) {
    const dates = [...new Set(p.closed.map((e) => `${p.accountId}|${e.bookingDate}`))]
    const mine = stock.imports.filter((i) => i.accountId === p.accountId && ofFile.has(i.id))
    const exact = mine.find((i) => i.fromDate === p.fromDate && i.toDate === p.toDate)
    const known = exact ?? (dates.length > 0 && dates.every((d) => (storedDays.get(d) ?? []).some((r) => ofFile.has(r.importId))) ? mine[0] : undefined)
    if (known && dates.every((d) => unchanged.has(d))) {
      alreadyImported.push(known.importedAt)
      warn(whereOf(p.s, p.index), `Dieser Auszug wurde am ${germanDate(dayOfStamp(known.importedAt))} schon eingelesen.`)
    } else for (const d of dates) if (unchanged.has(d)) knownDates.add(d)
  }
  knownDays = knownDates.size
  // Zur Buchung in fremder Währung (#1387) zuerst, dass der Rest kommt; nicht, wenn er schon da ist
  read.problems.forEach(({ of }, k) => {
    const finding = findings[k]
    if (!of || !finding || of.entries.length === 0) return
    const part = parts.find((p) => p.s === of)
    if (part ? part.closed.some((e) => !unchanged.has(`${part.accountId}|${e.bookingDate}`)) : askedAccounts.has(accountKeyOf(of) ?? '')) finding.message = OTHERS_READ + finding.message
  })
  for (const { pages, cents } of incomplete) {
    const [first = assertNever()] = pages
    // Schon eingelesene Seiten hat der erste Lauf gemeldet
    if (pages.every((p) => p.closed.every((e) => unchanged.has(`${p.accountId}|${e.bookingDate}`)))) continue
    const pageDays = [...new Set(pages.flatMap((p) => p.closed.map((e) => e.bookingDate)))].sort(compareText)
    const why = pages.some((p) => p.s.foreign) ? '. Entweder ist das der Betrag der nicht übernommenen Buchungen in fremder Währung, oder eine Seite fehlt oder steht doppelt da.' : '; eine Seite fehlt oder steht doppelt da.'
    warn(`${file.name}, ${placeOf(first.s, first.index)}`, `Die Seiten dieses Auszugs ergeben zusammen nicht seinen Endsaldo (${euro(Math.abs(cents))} zu ${cents > 0 ? 'viel' : 'wenig'})${why} Betroffen sein können: ${pageDays.map(germanDate).join(', ')}. Bitte vergleichen Sie mit Ihrem Konto.`)
  }
  for (const t of taken.values()) {
    if (t.existing) continue
    const { s, accountId, fromDate, toDate } = t.source
    // Tage der Datei, die schon ein anderer Import gebracht hat (#1403)
    const elsewhere = new Set([...stock.days, ...writes.days].flatMap((d) => (d.accountId === accountId && d.importId !== t.importId ? [d.date] : [])))
    for (const d of writes.days) if (d.importId === t.importId) elsewhere.delete(d.date)
    const inFile = new Set(sources.flatMap((p) => (taken.get(rowKey(p)) === t ? p.closed.map((e) => e.bookingDate) : [])))
    const seen = [...inFile].filter((day) => elsewhere.has(day)).sort(compareText).map((day): SkippedDay => ({ day, known: true }))
    const row: BankImport = {
      id: t.importId, accountId, fileSha256: file.sha256, fileName: file.name, format: s.format, statementId: s.statementId,
      fromDate, toDate, openingBalanceCents: t.opening, closingBalanceCents: t.closing, importedAt: now, fingerprintVersion: FINGERPRINT_VERSION,
      skippedDays: t.skipped.size + seen.length > 0 ? [...t.skipped.values(), ...seen] : null,
    }
    // Ohne neuen Umsatz entsteht ein Import nur, wenn er einen offenen Tag bringt oder schließt oder eine Buchung in fremder
    // Währung nennt, die noch nirgends steht oder noch keinen Betrag hat
    const noted = ({ day, foreign = 0, rest }: SkippedDay): boolean => foreign === 0 || [...stock.imports, ...writes.imports].some((i) => i.accountId === accountId && i.skippedDays?.some((d) => d.day === day && (d.foreign ?? 0) >= foreign && (!rest || d.rest)))
    if (t.used || [...t.skipped.values()].some((d) => !noted(d)) || JSON.stringify(openDaysAt(accountId)) !== JSON.stringify(openDaysAt(accountId, row))) writes.imports.push(row)
  }
  for (const b of breakdowns) planBreakdown(b.s, b.key, b.where)
  let refusedCount = 0
  planRefused()

  // Abgelehnte Auszüge (#1409): Jeder wird mit seinem ganzen Zeitraum gemerkt. Was davon Auszüge mit Salden decken, blendet erst das
  // Lesen aus (db/bank.ts), sonst fehlte der Hinweis, wenn der Vermieter einen davon zurücknimmt. Für denselben Zeitraum gilt der
  // letzte Versuch, sonst stünde nach jedem neuen Herunterladen ein weiterer da.
  function planRefused(): void {
    const known = stock.refused ?? []
    const add: BankRefused[] = []
    const removeIds: string[] = []
    for (const { s, key } of refused) {
      const accountId = accountOf(key)?.id
      const dates = s.entries.map((e) => e.bookingDate).sort(compareText)
      // MT940 nennt als Beginn den Tag des Anfangssaldos, also meist den Vortag
      const start = s.format === 'mt940' && s.fromDate !== null && s.toDate !== null && s.fromDate < s.toDate && !dates.includes(s.fromDate) ? addIsoDays(s.fromDate, 1) : s.fromDate
      const [fromDate, toDate] = [start ?? dates[0], s.toDate ?? dates.at(-1)]
      if (accountId === undefined || fromDate === undefined || toDate === undefined || fromDate > toDate) continue
      const same = (r: BankRefused): boolean => r.accountId === accountId && r.fromDate === fromDate && r.toDate === toDate
      if (add.some(same)) continue
      if (openPeriod({ fromDate, toDate }, balancedAt(accountId)) !== null) refusedCount++
      const before = known.filter(same)
      const innerName = s.file ?? null
      if (before.some((r) => r.fileName === file.name && r.innerName === innerName)) continue
      removeIds.push(...before.map((r) => r.id))
      add.push({ id: id(), accountId, fileName: file.name, innerName, fromDate, toDate })
    }
    if (add.length > 0) writes.refused = { removeIds, add }
  }

  function hasBalances(t: Taken): boolean {
    return !isReport(t.source.s.format) && t.opening !== null && t.closing !== null
  }
  // Die Zeiträume der Auszüge mit Salden eines Kontos, wie sie nach diesem Einlesen dastehen
  function balancedAt(accountId: string): { fromDate: string; toDate: string }[] {
    return [
      ...withBalancesOf(stock.imports.filter((i) => i.accountId === accountId)),
      ...[...taken.values()].filter((t) => t.source.accountId === accountId && hasBalances(t) && t.used).map((t) => t.source),
    ]
  }

  // Offene Tage eines Kontos, wie sie nach diesem Einlesen dastehen
  function openDaysAt(accountId: string, more?: BankImport): BankOpenDays | undefined {
    const known = new Set([...stock.days, ...writes.days].flatMap((d) => (d.accountId === accountId ? [d.date] : [])))
    return openDaysOf([...stock.imports, ...writes.imports, ...(more ? [more] : [])].filter((i) => i.accountId === accountId), known)
  }

  function whereOf(s: BankStatement, index: number): string {
    return s.format === 'csv' ? file.name : `${file.name}, ${placeOf(s, index)}`
  }
  // Wo ein Umsatz steht, in Worten des Vermieters: Seiten heißen Seiten, nicht „Auszug M-2“
  function placeOf(s: BankStatement, index: number): string {
    if (s.format === 'csv') return `„${file.name}“`
    const inFile = read.statements.filter((o) => o.file === s.file && o.format === s.format && accountKeyOf(o) === accountKeyOf(s))
    const sheet = sheetOf(s)
    const pages = inFile.filter((o) => (s.statementId !== null && o.statementId === s.statementId) || (s.fromDate !== null && s.toDate !== null && o.fromDate === s.fromDate && o.toDate === s.toDate))
    const paged = sheet !== null && (sheet.page > 1 || inFile.some((o) => o !== s && sheetOf(o)?.statement === sheet.statement && sheetOf(o)?.page !== sheet.page))
    const name = s.page !== undefined ? `Seite ${s.page}` : paged ? `Auszug ${sheet.statement}, Blatt ${sheet.page}` : pages.length > 1 ? `Seite ${pages.indexOf(s) + 1}` : `Auszug ${s.statementId ?? index + 1}`
    if (s.file === undefined) return name
    return inFile.length === 1 && s.page === undefined ? `„${s.file}“` : `${name} in „${s.file}“`
  }

  // Auf dem Mischkonto steht nur einzeln, was Mieter oder Zahler betrifft
  function isPrivate(account: BankAccount, l: Line): boolean {
    return account.kind !== 'rental' && !l.items.some(({ e }) => e.counterpartyIban !== null && counterpartIbans.has(e.counterpartyIban))
  }

  // Ein Eingang von jemandem, den Mietfuchs noch nicht kennt: Das kann auch eine Miete sein (Regel 7 fragt danach)
  function unknownPayer(account: BankAccount, l: Line): boolean {
    return l.cents > 0 && isPrivate(account, l) && !l.items.every(({ e }) => e.counterpartyIban !== null && ownIbans.has(e.counterpartyIban))
  }

  // Gleich aussehende Zeilen einer Seite tragen die Stelle der ersten: So bleibt der Name einer Frage beim nächsten Einlesen gleich
  function named(lines: Line[], owner: Taken, groupOf: Map<Line, string>, importOf: Map<Line, string | Taken>): Line[] {
    const firstOf = new Map<string, string>()
    for (const l of [...lines, ...lines.flatMap((x) => x.parts)]) {
      const look = JSON.stringify([l.cents, linePlaceOf(l)])
      // Eine Sammelbuchung heißt wie ihr erster Posten. Fragt es auch nach ihm, braucht er einen eigenen Namen, sonst gälte eine
      // Antwort für beide (#1570); ihrer bleibt, unter ihm sind Antworten gespeichert
      const key = firstOf.get(look) ?? `${l.items[0]?.key ?? ''}${l.batchCents === undefined ? '' : ':Posten'}`
      firstOf.set(look, key)
      groupOf.set(l, key)
      importOf.set(l, owner)
    }
    return lines
  }

  function linesOn(p: StatementPart, date: string): Line[] {
    return (p.pages.length > 0 ? p.pages : [p]).flatMap((page) => {
      const items = page.closed.filter((e) => e.bookingDate === date).map((e, n) => ({ e, key: `${page.index}:${date}:${n + 1}` }))
      return items.length === 0 ? [] : linesOf(items, placeOf(page.s, page.index), (item) => ({ e: item.e, batch: item.e.batch, item }))
    })
  }

  function rawSums({ entryCount, creditCents, debitCents }: BankDay): LineSums {
    return { entryCount, creditCents, debitCents }
  }
  // Anzahl und Summen eines gespeicherten Tages. Hat der Vermieter alte Doppelte beiseitegelegt (#1324), zählen sie nicht mehr
  // mit; sonst sähe jeder Auszug für immer anders aus.
  function countedSums(day: BankDay): LineSums {
    const owner = importById.get(day.importId)
    const { entryCount, creditCents, debitCents } = day
    if (!owner || owner.fingerprintVersion >= SINGLE_SOURCE_VERSION) return rawSums(day)
    const booked = transactionsOf(day)
    const starts = batchStarts(booked.map(partOf))
    const doubles = booked.filter((t, n) => t.setAside === 'other' && (t.batchPart === null || starts[n]) && booked.some((o) => o.setAside === null && o.fingerprint === t.fingerprint && o.bankReference === t.bankReference))
    const sums = sumsOf(doubles.map((t) => ({ cents: t.batchTotalCents ?? t.amountCents })))
    return { entryCount: entryCount - sums.entryCount, creditCents: creditCents - sums.creditCents, debitCents: debitCents - sums.debitCents }
  }
  function transactionsOf(day: BankDay): BankTransaction[] {
    return (storedTransactions.get(`${day.accountId}|${day.date}`) ?? []).filter((t) => t.importId === day.importId)
  }

  // Der gespeicherte Tag als Quelle für overlap.ts: je Import, was er beitrug, mit dem Saldo davor, wo ihn die gespeicherten Tage
  // belegen. Belegt ein Auszug den ganzen Tag, ist es eine Quelle.
  function storedSegs(account: BankAccount, date: string, rows: readonly BankDay[], importOf: Map<Line, string | Taken>, shown: readonly Line[]): DaySeg<StatementPart | null>[] {
    const segs = rows.flatMap((row): DaySeg<StatementPart | null>[] => {
      const i = importById.get(row.importId)
      if (!i) return []
      const booked = transactionsOf(row)
      const read = (from: readonly Line[]): Line[] => linesOf(booked, `schon eingelesen aus „${i.fileName}“`, (t) => ({ e: t, batch: t.batchTotalCents === null ? null : { reference: t.batchReference, totalCents: t.batchTotalCents, part: t.batchPart, parts: t.batchParts } }), from)
      // Was die Datei zeigt, trennt gespeicherte Posten nur, wenn der gespeicherte Tag für beide Sammelbuchungen reicht (#1573)
      const enough = (list: readonly Line[]): boolean => { const x = sumsOf(list); return x.entryCount <= row.entryCount && x.creditCents <= row.creditCents && x.debitCents <= row.debitCents }
      const split = read(shown)
      const lines = enough(split) ? split : read([])
      for (const l of withParts(lines)) importOf.set(l, i.id)
      if (i.fingerprintVersion < RETURN_PARTY_VERSION) lines.flatMap((l) => (l.parts.length > 0 ? l.parts : [l])).forEach((l, n) => { l.early = { reversal: booked[n]?.reversal === true } })
      const seen = sumsOf(lines)
      const hidden = { entryCount: row.entryCount - seen.entryCount, creditCents: Math.max(0, row.creditCents - seen.creditCents), debitCents: Math.max(0, row.debitCents - seen.debitCents) }
      // Gehen die Salden des Imports mit und ohne die Tage der anderen auf, bleibt offen, welcher Saldo vor dem Tag stand
      const [alone, all] = [balanceBefore(i, date, true), balanceBefore(i, date, false)]
      // Ebenso, wenn ein anderer Import zu diesem Tag beitrug: Der Saldo gilt für den Tag, nicht für diesen Beitrag
      const shared = all !== null && rows.some((r) => r !== row && within(i, r))
      const start = ((all === null || all === alone) && !shared ? alone : null) ?? (rows.length === 1 && all === null ? edgeBalance(i, row) : null)
      return [{
        source: null, format: i.format, early: i.fingerprintVersion < RETURN_PARTY_VERSION, lines, start, end: start === null ? null : start + row.creditCents - row.debitCents, inner: false,
        whole: !i.skippedDays?.some((x) => x.day === date && x.foreign) && (showsWholeDay(i.format, i.fromDate, lastDayOf(i), date) || (i.format !== 'csv' && alone !== null && (sheetOf(i)?.page ?? 1) === 1)), numbered: false,
        extents: [{ fromDate: i.fromDate, toDate: i.toDate, loose: false, sheet: sheetOf(i), page: null, opening: i.openingBalanceCents, closing: i.closingBalanceCents }], stored: true, own: ofFile.has(i.id), hidden: hidden.entryCount > 0 ? hidden : null, ids: idsOfImport(i),
        chain: [importChain.get(i.id) ?? null], foreign: date < i.fromDate || date > i.toDate,
      }]
    })
    const [first] = segs
    // Eine CSV-Datei bleibt für sich: Zusammengefasst sähen ihre Umsätze aus wie die einer Seite des anderen Formats
    if (!first || segs.some((x) => x.own) || (segs.some((x) => x.format === 'csv') && segs.some((x) => x.format !== 'csv'))) return segs
    // Auszüge, deren Salden mit allen gespeicherten Tagen ihres Zeitraums aufgehen: Sie zeigen den ganzen Tag. Nennen sie
    // verschiedene Salden davor (die Umsätze heben sich irgendwo auf), beweist keiner etwas.
    const proofs = bringing.flatMap((i) => {
      // Der Saldo einer CSV-Datei sagt nur etwas über Tage aus CSV-Dateien, und der eines Auszugs nichts über sie
      if ((i.format === 'csv') !== (first.format === 'csv')) return []
      if (i.accountId !== account.id || i.fromDate > date || i.toDate < date) return []
      const start = balanceBefore(i, date, false)
      if (start === null) return []
      // Geht es schon mit den eigenen Tagen auf, heben sich die der anderen Importe auf, und die Salden sagen über sie nichts
      const alone = balanceBefore(i, date, true)
      if (alone !== null && (alone !== start || rows.some((r) => r.importId !== i.id))) return []
      if (rows.some((r) => besideOf(i).has(r.importId))) return []
      const dates = stock.days.filter((d) => (alone === null ? within(i, d) : d.importId === i.id)).map((d) => d.date)
      return [{ format: i.format, start, first: (sheetOf(i)?.page ?? 1) === 1, inner: dates.some((d) => d < date) && dates.some((d) => d > date) }]
    })
    const proof = proofs.find((x) => x.inner) ?? proofs[0]
    if (!proof || (segs.length === 1 && first.start !== null && !proof.inner)) return segs
    const agreed = proofs.every((x) => x.start === proof.start) && (segs.some((x) => x.start === null) || segs.some((x) => x.start === proof.start))
    const { inner, start, format, first: firstSheet } = agreed ? proof : { inner: false, start: null, format: first.format, first: false }
    return [{
      // Zeigten alle Stücke dasselbe Format, stehen ihre Zeilen auch so da, wie es sie nennt, gleich welcher Auszug sie beweist (#1570)
      ...first, early: segs.some((x) => x.early), format: segs.every((x) => x.format === first.format) ? first.format : format, lines: segs.flatMap((x) => x.lines), start, end: start === null ? null : start + rows.reduce((sum, r) => sum + r.creditCents - r.debitCents, 0), inner,
      chain: segs.flatMap((x) => x.chain), foreign: segs.some((x) => x.foreign),
      whole: agreed && (first.whole || inner), balanced: firstSheet, extents: segs.flatMap((x) => x.extents),
      ids: new Set(segs.flatMap((x) => [...x.ids])),
      hidden: segs.flatMap((x) => x.hidden ?? []).reduce<LineSums | null>((a, b) => (a ? addSums(a, b) : b), null),
    }]
  }

  // Beginnt eine CSV-Datei mitten in einem Tag, den schon eine andere brachte, gehen ihre Salden mit den ganzen Tagen nicht auf (#1018).
  // Der Tag am anderen Ende hat seinen Saldo trotzdem, solange dort und weiter außen nur sie beitrug und keine Frage offen ist.
  function edgeBalance(i: BankImport, row: BankDay): number | null {
    if (i.format !== 'csv' || i.openingBalanceCents === null || i.closingBalanceCents === null) return null
    const touched = [...stock.days.filter((d) => d.importId !== i.id && within(i, d)).map((d) => d.date), ...(stock.openLines ?? []).filter((o) => o.accountId === i.accountId).map((o) => o.bookingDate)]
    const own = (at: (date: string) => boolean): number => stock.days.reduce((sum, d) => (d.importId === i.id && at(d.date) ? sum + d.creditCents - d.debitCents : sum), 0)
    if (touched.every((d) => d > row.date)) return i.openingBalanceCents + own((d) => d < row.date)
    if (touched.every((d) => d < row.date)) return i.closingBalanceCents - own((d) => d >= row.date)
    return null
  }

  function lastDayOf(i: BankImport): string {
    return stock.days.reduce((max, d) => (d.importId === i.id && d.date > max ? d.date : max), '')
  }
  // Andere Seiten desselben Auszugs, aus eigenen Dateien eingelesen: Ihre Umsätze liegen nicht zwischen den Salden dieser Seite
  function besideOf(i: BankImport): Set<string> {
    // Eine CSV-Datei hat keine Seiten; ein gleicher Zeitraum heißt nur, dass beide am selben Tag abgerufen sind
    const known = beside.get(i.id) ?? new Set(bringing.filter((o) => i.format !== 'csv' && o.id !== i.id && o.accountId === i.accountId && o.format === i.format
      && ((o.fromDate === i.fromDate && o.toDate === i.toDate) || otherSheet(sheetOf(i), sheetOf(o)))).map((o) => o.id))
    beside.set(i.id, known)
    return known
  }
  // Was andere Importe zu den Tagen dieses Auszugs beitrugen, gehört zu ihm
  function within(i: BankImport, d: BankDay): boolean {
    return d.accountId === i.accountId && d.date >= i.fromDate && d.date <= i.toDate && !besideOf(i).has(d.importId)
  }
  function idsOfImport(i: BankImport): Set<string> {
    const ids = importIds.get(i.id) ?? idsOf((transactionsByImport.get(i.id) ?? []).map((t) => ({ amountCents: t.amountCents, bankReference: t.bankReference, batch: partOf(t) })))
    importIds.set(i.id, ids)
    return ids
  }

  // Der Saldo vor dem Tag laut Import, wenn seine Salden mit den gespeicherten Tagen aufgehen: nur den eigenen oder allen
  function balanceBefore(i: BankImport, date: string, ownOnly: boolean): number | null {
    const [opening, closing] = [i.openingBalanceCents, i.closingBalanceCents]
    if (i.format === 'camt.052' || opening === null || closing === null) return null
    const key = `${i.id}|${ownOnly}`
    const days = daysOfImport.get(key) ?? stock.days.filter((d) => (ownOnly ? d.importId === i.id : within(i, d)))
    daysOfImport.set(key, days)
    // Nachgebuchtes steht später auf dem Konto, als sein Buchungstag sagt: Dann ist der Saldo vor einem Tag unbekannt
    if (days.some((d) => d.date < (importById.get(d.importId)?.fromDate ?? '') && !(ownOnly && d.date === date))) return null
    // MT940 datiert den Anfangssaldo bei manchen Banken auf den Vortag; dann gehört der erste Tag nicht dazu
    for (const counted of ownOnly || i.format !== 'mt940' || date === i.fromDate ? [days] : [days, days.filter((d) => d.date > i.fromDate)]) {
      const net = (list: readonly BankDay[]): number => list.reduce((sum, d) => sum + d.creditCents - d.debitCents, opening)
      if (net(counted) === closing) return net(counted.filter((d) => d.date < date))
    }
    return null
  }

  // #1558: Ging mit dem Ausgang `e` ein Eingang zurück, der von derselben IBAN auf diesem Konto gespeichert ist? Gleich hoch oder
  // um das Entgelt der Banken höher, in der Zeit, in der eine Lastschrift zurückgehen kann (returns.ts), und nicht beiseitegelegt.
  // Ein Eingang geht nur einmal zurück: Frühere Rückgaben behalten ihren, notfalls einen anderen passenden. 'asked': Er steht noch in
  // einer offenen Rückfrage; 'used': Der passende ging schon zurück.
  function returnedCredit(account: BankAccount, e: BankEntry): 'stored' | 'asked' | 'used' | 'none' {
    if (e.counterpartyIban === null) return 'none'
    const here = [...stock.transactions, ...met].filter((t) => t.accountId === account.id && t.counterpartyIban === e.counterpartyIban)
    const dayNumber = (d: string): number => Date.parse(`${d}T00:00:00Z`) / 86_400_000
    type Sum = Pick<BankEntry, 'bookingDate' | 'amountCents'>
    const fits = (credit: Sum, back: Sum): boolean => credit.bookingDate <= back.bookingDate && dayNumber(back.bookingDate) - dayNumber(credit.bookingDate) <= RETURN_DAYS
      && -back.amountCents >= credit.amountCents && -back.amountCents - credit.amountCents <= RETURN_FEE_CENTS
    const search = (credits: readonly Sum[]): boolean => {
      const takenBy = new Map<Sum, Sum>()
      const place = (back: Sum, tried: Set<Sum>): boolean => credits.some((c) => {
        if (tried.has(c) || !fits(c, back)) return false
        tried.add(c)
        const holder = takenBy.get(c)
        if (holder !== undefined && !place(holder, tried)) return false
        takenBy.set(c, back)
        return true
      })
      for (const t of here) if (t.amountCents < 0 && (t.reversal || namesReturn(t.purpose))) place(t, new Set())
      return place(e, new Set())
    }
    const credits = here.filter((t) => t.amountCents > 0 && t.setAside === null)
    if (search(credits.filter((t) => !('asked' in t)))) return 'stored'
    if (search(credits)) return 'asked'
    return credits.some((c) => fits(c, e)) ? 'used' : 'none'
  }

  // Regel 7: einordnen. 'store' speichern, 'transfer' speichern und als Umbuchung beiseitelegen, 'private' nur in der
  // Tagessumme, 'question' fragt den Vermieter.
  function classify(account: BankAccount, e: BankEntry, entryKey: string): 'store' | 'transfer' | 'private' | 'question' {
    // Ein Rechnungsabschluss über 0 € zählt im Tag und ist keine Zahlung (die Tabelle nimmt ihn auch nicht an)
    if (e.amountCents === 0) return 'private'
    const iban = e.counterpartyIban
    const own = iban !== null && ownIbans.has(iban)
    if (account.kind === 'rental') return own ? 'transfer' : 'store'
    if (iban !== null && counterpartIbans.has(iban)) return 'store'
    if (e.amountCents < 0 && !own) {
      const who = e.counterpartyName === null ? '' : e.counterpartyName
      const unknown = iban === null ? 'Die Datei nennt dazu keine IBAN.' : null
      if (e.reversal || namesReturn(e.purpose)) {
        // #1558: Von dieser IBAN ist ein Eingang gespeichert, der zurückgegangen sein kann: Dann gehört die Rückgabe zur Vermietung,
        // auch wenn die IBAN bei keinem Mietverhältnis steht. Gebucht ist damit nichts; sie steht unter „Offene Umsätze“.
        const credit = returnedCredit(account, e)
        if (credit === 'stored') return 'store'
        // Erst die Antwort zum Eingang entscheidet, ob seine Rückgabe zur Vermietung gehört; eingelesen wird vorher nichts
        if (credit === 'asked') return 'private'
        // Auf dem Mischkonto fiele eine zurückgegangene Miete ohne bekannte IBAN sonst still weg (#1512)
        warn(file.name, `Am ${germanDate(e.bookingDate)} ging eine Zahlung über ${euro(-e.amountCents)} zurück${who === '' ? '' : ` (${who})`}. ${unknown ?? `Ihre IBAN steht bei keinem Mietverhältnis, und von ihr ist auf diesem Konto kein ${credit === 'used' ? 'weiterer ' : ''}Eingang in dieser Höhe gespeichert.`} Auf diesem Konto gilt sie deshalb als privat und wird nicht einzeln gespeichert. War es eine Miete, erfassen Sie die Rückgabe im Mietkonto als Zahlung der Art „Miete“ mit Minus.`)
      } else if (namesTenantPayout(e.purpose)) {
        // #1558: Eine Kaution oder ein Guthaben, an eine IBAN zurückgezahlt, die nirgends steht, fiele sonst ebenso still weg
        warn(file.name, `Am ${germanDate(e.bookingDate)} gingen ${euro(-e.amountCents)}${who === '' ? '' : ` an ${who}`} hinaus, im Zweck steht „${e.purpose.trim().replace(/\s+/g, ' ').slice(0, 80)}“. ${unknown ?? 'Die IBAN steht bei keinem Mietverhältnis.'} Auf diesem Konto gilt der Ausgang deshalb als privat und wird nicht einzeln gespeichert. War es eine Auszahlung an einen Mieter, erfassen Sie sie von Hand: eine Kaution im Mietkonto unter „Kautionen“, ein Guthaben als Zahlung der Art „Nachzahlung oder Guthaben aus der Abrechnung“ mit Minus.`)
      }
    }
    if (e.amountCents < 0 || own) return 'private'
    const answer = entryDecision.get(entryKey)
    if (!answer) {
      questions.push({ type: 'entry', key: entryKey, bookingDate: e.bookingDate, amountCents: e.amountCents, counterpartyName: e.counterpartyName, counterpartyIban: iban, purpose: e.purpose })
      return 'question'
    }
    if (answer.as === 'private') return 'private'
    // #763: Die Antwort bleibt am Umsatz, damit „Offene Umsätze“ sie als Vorschlag zeigt (nur mit Mietverhältnis).
    if (answer.tenancyId) answered.set(entryKey, { answerTenancyId: answer.tenancyId, answerAs: answer.as })
    if (answer.rememberPayer && answer.tenancyId && iban !== null && !payerKeys.has(`${answer.tenancyId}|${iban}`)) {
      payerKeys.add(`${answer.tenancyId}|${iban}`)
      writes.payers.push({ id: id(), tenancyId: answer.tenancyId, iban, name: e.counterpartyName })
    }
    return 'store'
  }

  // Regel 5: Eine Aufschlüsselung legt nie einen Tag an. Sie ersetzt eine gespeicherte, nicht zugeordnete
  // Sammelbuchung mit gleicher Referenz, gleichem Betrag und gleichem Buchungstag durch ihre Posten, aber nur, wenn die
  // Posten vollständig sind (Durchsicht W3) und auf einem Mischkonto jeder zur Vermietung gehört (W4): Sonst stünde ein
  // privater Posten einzeln in der Tabelle.
  function planBreakdown(s: BankStatement, key: string, where: string): void {
    const account = accountOf(key)
    const groups = new Map<string, BankEntry[]>()
    for (const e of s.entries) {
      if (!e.batch) continue
      const k = `${e.batch.reference ?? ''}|${e.batch.totalCents}|${e.bookingDate}`
      groups.set(k, [...(groups.get(k) ?? []), e])
    }
    const candidates = account ? [...stock.transactions.filter((t) => t.accountId === account.id), ...writes.transactions.filter((t) => t.accountId === account.id)] : []
    const replacedIds = new Set(writes.replaced.map((r) => r.removeId))
    for (const parts of groups.values()) {
      const first = parts[0]
      if (!first?.batch) continue
      const { reference, totalCents } = first.batch
      const date = first.bookingDate
      if (candidates.some((t) => t.batchReference === reference && t.batchTotalCents === totalCents && t.bookingDate === date)) {
        warn(where, 'Diese Aufschlüsselung ist schon übernommen.')
        continue
      }
      const target = candidates.find((t) => t.batchReference === null && t.bankReference !== null && t.bankReference === reference
        && t.amountCents === totalCents && t.bookingDate === date && !replacedIds.has(t.id))
      if (!target || !account) {
        warn(where, MISSING_DAY_STATEMENT)
        continue
      }
      if (parts.length !== first.batch.parts || parts.reduce((a, p) => a + p.amountCents, 0) !== totalCents) {
        warn(where, `Die Aufschlüsselung der Sammelbuchung vom ${germanDate(date)} ist unvollständig; die Sammelbuchung bleibt ein Umsatz.`)
        continue
      }
      if (stock.links.some((l) => l.transactionId === target.id)) {
        warn(where, `Die Sammelbuchung vom ${germanDate(date)} ist schon zugeordnet und bleibt, wie sie ist.`)
        continue
      }
      if (account.kind === 'mixed' && parts.some((p) => p.counterpartyIban === null || !counterpartIbans.has(p.counterpartyIban))) {
        warn(where, `Die Sammelbuchung vom ${germanDate(date)} enthält Posten, die nicht zur Vermietung gehören; sie bleibt ein Umsatz.`)
        continue
      }
      replacedIds.add(target.id)
      writes.replaced.push({
        removeId: target.id,
        parts: parts.map((p) => ({ ...toTransaction(p, id(), target.accountId, target.importId), setAside: target.setAside })),
      })
    }
  }

  const stored = writes.transactions.length + writes.replaced.reduce((a, r) => a + r.parts.length - 1, 0)
  const open = stillOpen
  const nothingElse = !balancesOnly && refusedCount === 0 && open === 0 && settled === 0 && stored === 0 && knownDays === 0 && pending === 0 && writes.days.length === 0
  const importedOn = nothingElse && alreadyImported.length > 0 ? dayOfStamp(alreadyImported[0] ?? '') : null
  const opens = [...new Set(read.statements.flatMap((s) => accountOf(accountKeyOf(s) ?? '')?.id ?? []))].flatMap((a) => openDaysAt(a) ?? [])
  const [openFrom] = opens.map((o) => o.from).sort(compareText)
  const openDays = openFrom === undefined ? {} : { openDays: { days: [...new Set(opens.flatMap((o) => o.days))].sort(compareText), from: openFrom } }
  const foreign = [...new Set(writes.imports.map((i) => i.accountId))].reduce((sum, a) => sum + foreignDaysOf([...stock.imports, ...writes.imports].filter((i) => i.accountId === a))
    .filter((d) => !d.done && writes.imports.some((i) => i.accountId === a && i.skippedDays?.some((s) => s.foreign && s.day === d.day))).reduce((n, d) => n + d.count, 0), 0)
  const summary = { stored, knownDays, pending, ...(open > 0 ? { open } : {}), ...(settled > 0 ? { settled } : {}), ...(importedOn !== null ? { alreadyImportedOn: importedOn } : {}), ...openDays, ...(foreign > 0 ? { foreign } : {}), ...(refusedCount > 0 ? { refused: refusedCount } : {}), ...(balancesOnly && stored === 0 ? { balances: true as const } : {}) }
  const sentence = importedOn !== null
    ? `Dieser Auszug wurde am ${germanDate(importedOn)} schon eingelesen.`
    : [
        `${plural(stored, 'Umsatz', 'Umsätze')} übernommen`,
        ...(knownDays > 0 ? [`${plural(knownDays, 'Tag', 'Tage')} schon eingelesen`] : []),
        ...(open > 0 ? [`${plural(open, 'Umsatz', 'Umsätze')} mit offener Frage`] : []),
        ...(settled > 0 ? [`${plural(settled, 'Umsatz', 'Umsätze')} als schon eingelesen bestätigt`] : []),
        ...(summary.balances ? ['Anfangs- und Endsaldo gemerkt'] : []),
        ...(pending > 0 ? [`${plural(pending, 'Umsatz kommt', 'Umsätze kommen')} ${read.statements.some((s) => s.format === 'csv') ? 'mit Ihrer nächsten Datei' : 'mit dem Tagesauszug'}`] : []),
      ].join(', ') + '.'
  return { writes, questions, findings, summary, sentence, ready: questions.every((q) => q.type === 'line'), newIds }
}

// Die Prüfmarke eines Plans: SHA-256 über Schreibvorgänge, Rückfragen, Befunde und Antworten. Die erzeugten Kennungen
// und der Zeitpunkt des Einlesens zählen nicht, denn sie sind beim Ausführen andere.
export function importToken(plan: ImportPlan, decisions: readonly ImportDecision[]): string {
  const ordinal = new Map(plan.newIds.map((v, i) => [v, `#${i}`]))
  const json = JSON.stringify({ writes: plan.writes, questions: plan.questions, findings: plan.findings, decisions }, (k, v: unknown) => {
    if (k === 'importedAt' || k === 'rentalConfirmedAt') return v === null ? null : ''
    return typeof v === 'string' ? (ordinal.get(v) ?? v) : v
  })
  return crypto.createHash('sha256').update(json, 'utf8').digest('hex')
}

// Die Antworten des Browsers, als JSON-Text im Feld `decisions` (multipart). Fehlt das Feld, gibt es keine Antworten;
// ist es nicht lesbar, `null`.
export function decisionsOf(raw: unknown): ImportDecision[] | null {
  if (raw === undefined || raw === '') return []
  let value: unknown
  try {
    value = typeof raw === 'string' ? JSON.parse(raw) : raw
  } catch {
    return null
  }
  if (!Array.isArray(value) || value.length > 10000) return null
  const out: ImportDecision[] = []
  for (const d of value as unknown[]) {
    if (typeof d !== 'object' || d === null) return null
    const o = d as Record<string, unknown>
    if (o.type === 'account' && typeof o.iban === 'string' && typeof o.accept === 'boolean') {
      if (o.rental !== undefined && typeof o.rental !== 'boolean') return null
      out.push({ type: 'account', iban: o.iban, accept: o.accept, ...(o.rental === true ? { rental: true } : {}) })
    } else if (o.type === 'entry' && typeof o.key === 'string' && (o.as === 'rent' || o.as === 'deposit' || o.as === 'private')
      && (o.tenancyId === undefined || typeof o.tenancyId === 'string') && (o.rememberPayer === undefined || typeof o.rememberPayer === 'boolean')) {
      out.push({
        type: 'entry', key: o.key, as: o.as,
        ...(typeof o.tenancyId === 'string' ? { tenancyId: o.tenancyId } : {}),
        ...(o.rememberPayer === true ? { rememberPayer: true } : {}),
      })
    } else if (o.type === 'line' && typeof o.key === 'string' && typeof o.separate === 'boolean' && (o.extra === undefined || (Number.isInteger(o.extra) && Number(o.extra) >= 0))) {
      out.push({ type: 'line', key: o.key, separate: o.separate, ...(o.extra === undefined ? {} : { extra: Number(o.extra) }) })
    } else return null
  }
  return out
}
