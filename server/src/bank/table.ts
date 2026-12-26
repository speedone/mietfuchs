// Den Kontoauszug als CSV-Datei der Bank lesen (#1018): Jede Bank baut sie anders, deshalb ordnet der Vermieter die Spalten zu, und
// bekannte Namen schlägt Mietfuchs vor. Heraus kommt dieselbe Gestalt wie aus camt und MT940 (statement.ts); dahinter
// (importPlan.ts, Zuordnen, Buchen) gibt es keinen eigenen Weg für CSV. Rein: Datei, Antworten und bekannte Konten hinein.
//
// Der Abgleich zählt abgeschlossene Buchungstage, und ein bekannter Tag wird nie neu geschrieben. Eine CSV-Datei sagt aber weder,
// wann sie entstand, noch ob sie vollständig ist. Daraus folgt, was hier streng ist:
// - Der letzte Tag gilt nur, wenn die Datei sicher später entstand; steht das nicht darin, wird gefragt.
// - Ein Tag mit einem vorgemerkten oder nicht lesbaren Umsatz bleibt ganz aus: Halb gespeichert gälte er als bekannt.
// - Ein unlesbares Datum lehnt die Datei ab, denn dann ist offen, welchem Tag der Umsatz fehlte.
// - Ein Saldo je Zeile gilt nur, wenn er von Zeile zu Zeile aufgeht. Er zeigt, ob zwei Dateien mitten am Tag aneinander anschließen
//   (overlap.ts); ob das Konto lückenlos ist, sagt er nicht (coverage.ts), denn Tage ohne Umsatz nennt die Datei nicht.
import { BANK_TABLE_COLUMNS, type BankTableColumn, type BankTableDecisions, type BankTablePreview, type BankTableQuestion } from '../../../shared/bankTable.ts'
import { checkIban, formatIban } from '../../../shared/iban.ts'
import { germanDate } from '../../../shared/law/register.ts'
import { andList } from '../../../shared/wording.ts'
import { compareText } from '../apportion.ts'
import { amountChoices, amountStyleOf, chosenStyle, dateOrderOf, readAmount, readDay, type DateOrder } from '../tableImport/cellValues.ts'
import { cellText, filledCells, headerKey, unreadNotices, type Line } from '../tableImport/columns.ts'
import { readCsv, type CsvOptions, type CsvTable } from '../tableImport/csv.ts'
import { decisionsOf } from '../tableImport/importPlan.ts'
import { fold, plain } from '../tableImport/tableText.ts'
import { addIsoDays } from './coverage.ts'
import { BY_HAND, clipEntry, fingerprintOf, foreignMessage, OTHERS_READ, squash, type BankEntry, type BankReadResult, type BankStatement, type ForeignBooking } from './statement.ts'
import type { BankStock, SkippedDay } from './model.ts'
import { decodeText } from './text.ts'

// ---------- Spalten ----------

// Spaltennamen gängiger Umsatzexporte, wie `plain` sie schreibt
const COLUMN_NAMES: Record<BankTableColumn, readonly string[]> = {
  bookingDate: ['buchungstag', 'buchungsdatum', 'buchung', 'datumderbuchung', 'bookingdate', 'completeddate', 'transactiondate', 'datum', 'date'],
  valueDate: ['wertstellung', 'wertstellungsdatum', 'wertstellungstag', 'valuta', 'valutadatum', 'wert', 'valuedate'],
  amount: ['betrag', 'betrageur', 'betragineur', 'betragineuro', 'umsatz', 'umsatzeur', 'umsatzineur', 'umsatzineuro', 'zahlungsbetrag', 'amount', 'amounteur', 'paymentamount'],
  debit: ['soll', 'sollbetrag', 'betragsoll', 'solleur', 'belastung', 'belastungen', 'ausgang', 'ausgaenge', 'ausgabe', 'ausgaben', 'debit', 'paidout', 'moneyout'],
  credit: ['haben', 'habenbetrag', 'betraghaben', 'habeneur', 'gutschrift', 'gutschriften', 'eingang', 'eingaenge', 'einnahme', 'einnahmen', 'credit', 'paidin', 'moneyin'],
  direction: ['sollhaben', 'sh', 'sollhabenkennzeichen', 'shkennzeichen', 'kennzeichensollhaben', 'umsatztyp', 'creditdebit', 'debitcredit'],
  currency: ['waehrung', 'kontowaehrung', 'zahlungswaehrung', 'currency', 'paymentcurrency'],
  party: ['beguenstigterzahlungspflichtiger', 'beguenstigterauftraggeber', 'auftraggeberbeguenstigter', 'auftraggeberempfaenger', 'empfaengerauftraggeber', 'auftraggeberzahlungsempfaenger', 'zahlungsempfaengerauftraggeber',
    'zahlungsempfaengerzahlungspflichtiger', 'empfaengerzahlungspflichtiger', 'namezahlungsbeteiligter', 'zahlungsbeteiligter', 'zahlungspartner', 'gegenseite', 'gegenpartei', 'namedergegenseite', 'name', 'counterpartyname', 'counterparty', 'partnername', 'payee'],
  payer: ['zahlungspflichtiger', 'zahlungspflichtigerin', 'auftraggeber', 'auftraggeberin', 'zahler', 'absender'],
  payee: ['zahlungsempfaenger', 'zahlungsempfaengerin', 'empfaenger', 'empfaengerin', 'beguenstigter'],
  partyIban: ['iban', 'kontonummeriban', 'ibankontonummer', 'ibanzahlungsbeteiligter', 'ibanzahlungsbeteiligte', 'ibandergegenseite', 'ibangegenseite', 'ibangegenkonto', 'gegeniban', 'gegenkonto', 'kontonummer', 'kontonr', 'counterpartyiban', 'partneriban'],
  ultimate: ['abweichenderempfaenger', 'abweichenderauftraggeber', 'abweichenderzahler', 'abweichenderzahlungspflichtiger'],
  purpose: ['verwendungszweck', 'verwendungszwecke', 'vorgangverwendungszweck', 'zweck', 'reference', 'paymentreference', 'beschreibung', 'description'],
  bookingText: ['buchungstext', 'umsatzart', 'vorgang', 'buchungsart', 'buchungstyp', 'transaktionsart', 'textschluessel', 'type'],
  status: ['status', 'info', 'buchungsstatus', 'umsatzstatus', 'state'],
  reference: ['kundenreferenz', 'kundenreferenzendtoend', 'endtoendreferenz', 'endtoendref', 'endtoendid'],
  balance: ['saldo', 'saldoeur', 'saldoineur', 'saldoineuro', 'saldonachbuchung', 'kontosaldo', 'kontostand', 'kontostandnachbuchung', 'balance'],
  account: ['auftragskonto', 'ibanauftragskonto', 'ibankontoinhaber', 'ibanauftraggeberkonto', 'eigeneskonto', 'eigeneiban', 'kontoiban', 'walletiban'],
}
// „Verwendungszweck 2“ setzt den ersten fort
const byName = new Map<string, BankTableColumn>(BANK_TABLE_COLUMNS.flatMap(({ id }) => COLUMN_NAMES[id].map((n) => [n, id] as const)))
const columnOf = (cell: string): BankTableColumn | undefined => byName.get(headerKey(cell)) ?? byName.get(plain(cell)) ?? (/^verwendungszweck\d+$/.test(plain(cell)) ? 'purpose' : undefined)
// Kostenlisten und Buchungslisten nennen oft ebenfalls Datum, Betrag und Währung
const COST_LIST = ['kostenart', 'rechnungssteller']
const NOT_FROM_BANK = [...COST_LIST, 'gegenkonto']
const OWN_LIST = ['mieter', 'mietername', 'wohnung', 'whg', 'mietverhaeltnis', 'fuermonat', 'zahlungsart']

const named = (cells: readonly string[]): BankTableColumn[] => cells.flatMap((c) => columnOf(c) ?? [])
const namesMoney = (ids: readonly BankTableColumn[]): boolean => ids.includes('amount') || (ids.includes('debit') && ids.includes('credit'))
const isHeader = (cells: readonly string[]): boolean => {
  const ids = named(cells)
  return ids.length >= 3 && ids.includes('bookingDate') && namesMoney(ids)
}
// Sicher aus einer Bank: ein Buchungstag, ein Betrag und eine Spalte, die in keiner eigenen Zahlungsliste steht
export function isBankHeader(cells: readonly string[]): boolean {
  const ids = named(cells)
  const booking = cells.some((c) => columnOf(c) === 'bookingDate' && !['datum', 'date'].includes(headerKey(c)))
  return namesMoney(ids) && ids.includes('bookingDate') && (booking || ids.includes('valueDate')) && !cells.some((c) => [...OWN_LIST, ...NOT_FROM_BANK].includes(headerKey(c)))
    && (['valueDate', 'partyIban', 'account', 'currency', 'direction', 'debit'] as const).some((id) => ids.includes(id))
}
const HEADER_WITHIN = 40
const OPTIONS: CsvOptions = { isHeader, split: 'zum Beispiel je Quartal', within: HEADER_WITHIN }
export const inBankTable = (table: CsvTable): boolean => [table.header, ...table.rows.slice(0, HEADER_WITHIN).map((r) => r.cells)].some(isBankHeader)

// Eine Tabelle zum Austausch: am Namen oder an zwei Zeilen mit derselben Zahl von Trennzeichen
export function isTable(data: Buffer, name: string): boolean {
  if (/\.csv$/i.test(name)) return true
  const lines = decodeText(data.subarray(0, 8192)).split(/\r?\n/).filter((l) => l.trim() !== '')
  return [';', ',', '\t'].some((sep) => {
    const counts = lines.slice(0, 3).map((l) => l.split(sep).length - 1)
    return counts.length >= 2 && counts.every((n) => n >= 1 && n === counts[0])
  }) || looksLikeBankTable(data)
}
// Für Schnellerfassung, Eingang und Ablage: Eine Umsatzliste der Bank geht nie an eine KI
export function looksLikeBankTable(data: Buffer): boolean {
  // Nur der Anfang, bis zur letzten ganzen Zeile
  const head = data.subarray(0, 16384)
  if (head.subarray(0, 512).toString('latin1').trimStart().startsWith('%PDF')) return false
  const lines = decodeText(head).split(/\r\n|\r|\n/).slice(0, HEADER_WITHIN)
  return lines.some((line) => {
    const read = line.length > 4096 || !/[;,\t]/.test(line) ? null : readCsv(Buffer.from(line), { isHeader: isBankHeader })
    return read !== null && 'table' in read && isBankHeader(read.table.header)
  })
}

// ---------- Zellen ----------

const withoutTime = (c: string): string => c.replace(/[ T]\d{1,2}:\d{2}(?::\d{2}(?:[.,]\d+)?)?(?: ?Z)?$/, '')
const isDay = (c: string): boolean => 'day' in readDay(withoutTime(c), 'dayFirst')
const isMoney = (c: string): boolean => /\d/.test(c) && !isDay(c) && ('cents' in readAmount(c, 'german') || 'cents' in readAmount(c, 'technical'))
const looksLikeMoney = (c: string): boolean => /[.,]\d{1,2}\D*$/.test(c) && isMoney(c)
const IBAN_IN_TEXT = /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,3})?\b/g
const ibanOf = (c: string): string | null => {
  const check = checkIban(c.replace(/^'|'$/g, ''))
  return check.ok ? check.iban : null
}
const DEBIT_WORDS = ['s', 'soll', 'd', 'dr', 'debit', 'dbit', 'ausgang', 'belastung', '-']
const CREDIT_WORDS = ['h', 'haben', 'c', 'cr', 'credit', 'crdt', 'eingang', 'gutschrift', '+']
const signOf = (c: string): 1 | -1 | null => (CREDIT_WORDS.includes(fold(c).trim()) ? 1 : DEBIT_WORDS.includes(fold(c).trim()) ? -1 : null)
const PENDING = /^(?:umsatz )?(?:vorgemerkt(?:er umsatz)?|noch nicht gebucht|nicht gebucht|offen|pending|in bearbeitung)$/
// Manche Bank schreibt es in den Verwendungszweck. Dort gilt nur der ganze Text; steht mehr daneben, sagt es ein Hinweis
const PENDING_PURPOSE = /^(?:umsatz vorgemerkt|vorgemerkter umsatz|vorgemerkt)$/
const NAMES_PENDING = /(?:^|[^a-z])(?:umsatz vorgemerkt|vorgemerkter umsatz)(?:$|[^a-z])/
const FAILED = /^(?:storniert|abgelehnt|abgebrochen|fehlgeschlagen|declined|failed|cancell?ed|reverted)$/
const BALANCE = /^(?:(?:anfangs|end|schluss|start|tages|zwischen)?saldo|(?:alter|neuer|letzter|aktueller)? ?(?:konto)?(?:saldo|stand)|summen?|gesamt(?:summe|betrag)?)(?: (?:am|vom|per|zum) .*)?:?$/
const REVERSAL = /ruecklastschrift|rueckbuchung|rueckgabe|retoure|storno/
const reversalIn = (text: string): boolean => REVERSAL.test(fold(text))
// Manche Datei führt den Zweck mit den Kennungen aus MT940
const purposeOf = (text: string): string => squash(/SVWZ\+(.*?)(?=(?:EREF|KREF|MREF|CRED|DEBT|COAM|OAMT|ABWA|ABWE|IBAN|BIC)\+|$)/s.exec(text)?.[1] ?? text)

const mostly = (cells: readonly string[], test: (c: string) => boolean): boolean => {
  const filled = filledCells(cells)
  return filled.length > 0 && filled.filter(test).length * 2 > filled.length
}
const every = (cells: readonly string[], test: (c: string) => boolean): boolean => {
  const filled = filledCells(cells)
  return filled.length > 0 && filled.every(test)
}

function suggestByHeader(header: readonly string[], contents: readonly string[][]): (BankTableColumn | null)[] {
  const filledIn = (i: number): string[] => filledCells(contents[i] ?? [])
  const differ = (i: number): boolean => new Set(filledIn(i)).size > 1
  // Tragen zwei Spalten denselben Namen, gilt die mit Inhalt: die meisten gültigen IBANs, sonst verschiedene Namen
  const worth = (i: number, id: BankTableColumn): number =>
    (id === 'partyIban' ? filledIn(i).filter((c) => ibanOf(c) !== null).length + (filledIn(i).length > 0 ? 0.5 : 0) : filledIn(i).length === 0 ? 0 : id === 'party' && differ(i) ? 2 : 1)
  const rows = Math.max(0, ...contents.map((c) => c.length))
  const beaten = (i: number, id: BankTableColumn): boolean => header.some((c, k) => k !== i && columnOf(c) === id && (worth(k, id) > worth(i, id)))
  const used = new Set<BankTableColumn>()
  const out = header.map((cell, i): BankTableColumn | null => {
    const cells = contents[i] ?? []
    let id = columnOf(cell)
    // „Umsatztyp“ und „Eingang“ stehen mal über Richtungen, mal über Text oder Beträgen; „S/H“ hat oft gar keinen Namen
    if (id === undefined && every(cells, (c) => /^[SH]$/.test(c))) id = 'direction'
    if (id === 'direction' && !every(cells, (c) => signOf(c) !== null)) id = 'bookingText'
    if ((id === 'debit' || id === 'credit') && filledCells(cells).length > 0 && !mostly(cells, isMoney)) id = undefined
    // Eine leere Spalte verdrängte sonst die gefüllte. Soll oder Haben darf leer sein: Dann gab es nur die andere Richtung
    if (id !== undefined && id !== 'debit' && id !== 'credit' && rows > 0 && filledIn(i).length === 0) return null
    if (id === undefined || (id !== 'purpose' && (used.has(id) || (columnOf(cell) === id && beaten(i, id))))) return null
    used.add(id)
    return id
  })
  const swap = (from: BankTableColumn, to: BankTableColumn | null) => out.forEach((id, i) => { if (id === from) out[i] = to })
  // Steht in einer Namensspalte immer derselbe Name und in einer anderen nicht, ist es der eigene
  const names = out.flatMap((id, i) => (id === 'party' || id === 'payer' || id === 'payee' ? [{ id, i }] : []))
  if (names.some(({ i }) => differ(i))) for (const { id, i } of names) if (!differ(i) && filledIn(i).length > 1) { out[i] = null; used.delete(id) }
  // Zwei Namensspalten gelten je Richtung, eine allein für beide
  if (used.has('party')) { swap('payer', null); swap('payee', null) }
  else if (used.has('payer') !== used.has('payee')) { swap('payer', 'party'); swap('payee', 'party') }
  // Ohne eigenen Zweck steht alles im Buchungstext
  if (!used.has('purpose')) swap('bookingText', 'purpose')
  // Neben „Betrag“ sind Soll und Haben dieselbe Zahl noch einmal, außer „Betrag“ kennt kein Minus
  if (used.has('amount') && used.has('debit') && used.has('credit')) {
    const cellsOf = (id: BankTableColumn): string[] => filledCells(contents[out.indexOf(id)] ?? [])
    if (cellsOf('debit').length > 0 && !cellsOf('amount').some((c) => /-/.test(c))) swap('amount', null)
    else { swap('debit', null); swap('credit', null) }
  }
  return out
}
// Ohne Spaltennamen nur, was der Inhalt eindeutig zeigt
function suggestByContent(contents: readonly string[][]): (BankTableColumn | null)[] {
  const days = contents.flatMap((c, i) => (every(c, isDay) ? [i] : []))
  const money = contents.flatMap((c, i) => (every(c, looksLikeMoney) ? [i] : []))
  const same = (c: readonly string[]): boolean => new Set(filledCells(c)).size === 1
  const ibans = contents.flatMap((c, i) => (every(c, (x) => ibanOf(x) !== null) ? [i] : []))
  const account = ibans.find((i) => same(contents[i] ?? [])) ?? -1
  const party = ibans.find((i) => i !== account) ?? -1
  const lengthOf = (c: readonly string[]): number => c.reduce((a, x) => a + x.length, 0)
  const text = contents.map((c, i) => ({ i, n: [...days, ...money, ...ibans].includes(i) || !mostly(c, (x) => /\p{L}{3}/u.test(x)) ? 0 : lengthOf(c) })).sort((a, b) => b.n - a.n)[0]
  return contents.map((_, i) => (i === days[0] ? 'bookingDate' : i === days[1] ? 'valueDate' : money.length === 1 && i === money[0] ? 'amount' : i === account ? 'account' : i === party ? 'partyIban' : text !== undefined && text.n > 0 && i === text.i ? 'purpose' : null))
}

// ---------- Lesen ----------

export type BankTableContext = {
  // Konten, die Mietfuchs kennt: eingelesene und die der Einstellungen und Objekte; `key` ist die IBAN oder andere Kennung
  accounts: readonly { key: string; label: string }[]
  today: string
}
export function bankAccountChoices(stock: Pick<BankStock, 'accounts' | 'ownIbans'>): BankTableContext['accounts'] {
  const read = stock.accounts.flatMap((a) => { const key = a.iban ?? a.otherId; return key === null ? [] : [{ key, label: `${a.label} (${formatIban(key)})` }] })
  return [...read, ...[...new Set(stock.ownIbans)].filter((i) => checkIban(i).ok && !read.some((a) => a.key === i)).map((i) => ({ key: i, label: formatIban(i) }))]
}
export type BankTableRead = { preview: BankTablePreview; read: BankReadResult | null }

const SAMPLE = 5
const OTHER_ACCOUNT = 'other'
const createdIn = (above: readonly Line[], order: DateOrder | null): string | null => {
  for (const { cells } of above) {
    const m = /(?:erstellt|exportiert|abgerufen|heruntergeladen)\D{0,20}(\d{1,2}\.\d{1,2}\.\d{2,4}|\d{4}-\d{2}-\d{2})/i.exec(filledCells(cells).join(' '))
    const read = m ? readDay(m[1] ?? '', order) : null
    if (read !== null && 'day' in read) return read.day
  }
  return null
}
const linesText = (lines: readonly number[]): string => {
  const shown = lines.slice(0, 5).map((n) => n.toLocaleString('de-DE'))
  return `${lines.length === 1 ? 'Zeile' : 'Zeilen'} ${andList([...shown, ...(lines.length > 5 ? [`${(lines.length - 5).toLocaleString('de-DE')} weitere`] : [])])}`
}

const SOUNDS_LIKE_DEBIT = /rechnung|lastschrift|zurück|zurueck|rückzahlung|rueckzahlung|abbuchung|entgelt|gebühr|gebuehr|kartenzahlung|dauerauftrag|abschlag/i

export function readBankTable(data: Buffer, decisions: BankTableDecisions, ctx: BankTableContext): BankTableRead | { problem: string } {
  const csv = readCsv(data, OPTIONS)
  if ('problem' in csv) return csv
  const all: Line[] = [{ line: csv.table.headerLine ?? 1, cells: csv.table.header }, ...csv.table.rows].map((r) => ({ line: r.line, cells: r.cells.map(cellText) }))

  // Wo die Umsätze anfangen: hinter der Zeile mit bekannten Spaltennamen, sonst bei der ersten mit Tag und Betrag. Steht darüber
  // eine Zeile mit mehreren Texten, sind das die Spaltennamen
  const known = all.slice(0, HEADER_WITHIN).findIndex((r) => isHeader(r.cells))
  const first = all.findIndex((r) => r.cells.some(isDay) && r.cells.some(looksLikeMoney))
  const before = first > 0 && filledCells(all[first - 1]?.cells ?? []).length >= 3 ? first - 1 : -1
  const found = known !== -1 ? known : before
  const at = found !== -1 ? found : Math.max(first - 1, 0)
  const header = decisions.header ?? found !== -1
  const headCells = header ? all[at]?.cells ?? [] : []
  const start = header ? at + 1 : Math.max(first, 0)
  const above = all.slice(0, header ? at : start)
  const rows = all.slice(start)
  const width = header ? headCells.length : Math.max(...rows.map((r) => r.cells.length), 0)
  const contents = Array.from({ length: width }, (_, i) => rows.map((r) => r.cells[i] ?? ''))
  // Fußzeilen und Zwischenzeilen sagen nichts über eine Spalte
  const dated = rows.filter((r) => r.cells.some(isDay) && r.cells.some(isMoney))
  const noBalance = dated.filter((r) => !r.cells.some((c) => BALANCE.test(fold(c))))
  const full = noBalance.length > 0 ? noBalance : dated
  const typical = contents.map((_, i) => full.map((r) => r.cells[i] ?? ''))
  const suggested = header && named(headCells).length > 0 ? suggestByHeader(headCells, typical) : suggestByContent(typical)

  // Eigene IBAN aus dem Vorspann, wenn genau eine dasteht
  const inAbove = new Set(above.flatMap((r) => r.cells.flatMap((c) => [...c.toUpperCase().matchAll(IBAN_IN_TEXT)].flatMap((m) => ibanOf(m[0]) ?? []))))
  const aboveIban = inAbove.size === 1 ? [...inAbove][0] ?? null : null
  // „IBAN“ kann auch das eigene Konto sein: Als Gegenseite gelesen, wäre jeder Eingang eine Umbuchung
  const ibanAt = suggested.indexOf('partyIban')
  const ibanCells = new Set(filledCells(typical[ibanAt] ?? []).map((c) => ibanOf(c) ?? c))
  const [onlyIban] = [...ibanCells]
  if (!suggested.includes('account') && ibanCells.size === 1 && full.length > 1 && onlyIban !== undefined && (onlyIban === aboveIban || ctx.accounts.some((a) => a.key === onlyIban))) suggested[ibanAt] = 'account'

  const targets = contents.map((_, i) => (decisions.columns?.[i] !== undefined ? decisions.columns[i] ?? null : suggested[i] ?? null))
  const columns = targets.map((target, i) => ({ name: headCells[i] || `Spalte ${i + 1}`, sample: (typical[i] ?? []).find((c) => c !== '')?.replace(/\s+/g, ' ').slice(0, 80) ?? null, target }))
  const has = (id: BankTableColumn): boolean => targets.includes(id)
  const cellsOf = (id: BankTableColumn): string[] => typical[targets.indexOf(id)] ?? []
  const cell = (r: Line, id: BankTableColumn): string => (has(id) ? r.cells[targets.indexOf(id)] ?? '' : '')

  const notices: BankTablePreview['notices'] = []
  if (!isBankHeader(headCells) && headCells.some((c) => OWN_LIST.includes(headerKey(c)))) notices.push({ level: 'warning', text: 'Das sieht nach einer eigenen Liste aus, nicht nach der Datei Ihrer Bank. Eine eigene Liste lesen Sie im Reiter „Zahlungen“ mit „Zahlungen einlesen“ ein.' })
  else if (!isBankHeader(headCells) && headCells.some((c) => COST_LIST.includes(headerKey(c)))) notices.push({ level: 'warning', text: 'Das sieht nach einer Liste mit Kosten aus, nicht nach der Datei Ihrer Bank. Kosten lesen Sie auf der Seite „Kosten“ mit „Kosten einlesen“ ein.' })
  notices.push(...unreadNotices(columns.filter((c) => c.target === null && c.sample !== null).map((c) => ({ ...c, minor: true })), true))
  const questions: BankTableQuestion[] = []
  const base = { header, headerLine: at > 0 ? all[at]?.line ?? null : null, notices, columns, questions }
  const stop = (problem: string | null): BankTableRead => ({ preview: { ...base, problem, sample: [], sums: null }, read: null })
  const label = (id: BankTableColumn): string => BANK_TABLE_COLUMNS.find((c) => c.id === id)?.label ?? id

  if (rows.length === 0 || full.length === 0) return stop(known !== -1 ? 'Die Datei enthält keine Umsätze mit Buchungstag und Betrag.' : 'In der Datei steht keine Zeile mit Datum und Betrag. Laden Sie bei Ihrer Bank die Umsätze des Kontos als CSV herunter, noch besser als camt.')
  const twice = targets.find((t, i) => t !== null && t !== 'purpose' && targets.indexOf(t) !== i)
  if (twice) return stop(`„${label(twice)}“ ist zwei Spalten zugeordnet. Bitte wählen Sie eine davon.`)
  if (!has('bookingDate')) return stop('Bitte wählen Sie, in welcher Spalte der Buchungstag steht. Nach ihm erkennt Mietfuchs, was schon eingelesen ist.')
  if (has('amount') && (has('debit') || has('credit'))) return stop('Bitte wählen Sie entweder „Betrag“ oder die beiden Spalten „Ausgang (Soll)“ und „Eingang (Haben)“.')
  if (!has('amount') && !(has('debit') && has('credit'))) return stop('Bitte wählen Sie, in welcher Spalte der Betrag steht, oder in welchen beiden Spalten Ausgang (Soll) und Eingang (Haben) stehen.')

  // ---------- Rückfragen zur ganzen Datei ----------
  const valueOf = (id: string): string => (Object.hasOwn(decisions.values, id) ? decisions.values[id] ?? '' : '')
  const choose = (q: Pick<BankTableQuestion, 'id' | 'label' | 'options'> & { hint?: string }): string | null => {
    const answer = q.options.some((o) => o.value === valueOf(q.id)) ? valueOf(q.id) : ''
    questions.push({ hint: null, ...q, answer, problem: null })
    return answer === '' ? null : answer
  }
  const dates = dateOrderOf([...cellsOf('bookingDate'), ...cellsOf('valueDate')].map(withoutTime))
  const order: DateOrder | null = dates.asks ? choose({
    id: 'dateOrder', label: `Wie ist „${dates.sample}“ zu lesen?`, options: [{ value: 'dayFirst', label: 'Tag zuerst' }, { value: 'monthFirst', label: 'Monat zuerst' }],
  }) as DateOrder | null : dates.order
  if (dates.asks && order === null) return stop(null)

  type Row = { line: number; day: string; valueDate: string | null; cents: number; account: string; r: Line }
  const booked: Row[] = []
  const pending: { line: number; day: string | null }[] = []
  const held = new Map<string, string>()
  // Ausgelassene Tage je Angabe zum Konto; `true`: Dort steht Gebuchtes
  const omitted = new Map<string, Map<string, boolean>>()
  const omit = (account: string, day: string, isBooked: boolean) => {
    const days = omitted.get(account) ?? new Map<string, boolean>()
    omitted.set(account, days.set(day, isBooked || days.get(day) === true))
  }
  const skipped: { balances: { line: number; text: string }[]; failed: number[]; other: number[]; foreign: { line: number; account: string; booking: ForeignBooking }[] } = { balances: [], failed: [], other: [], foreign: [] }
  const amountsAs = amountStyleOf([...cellsOf('amount'), ...cellsOf('debit'), ...cellsOf('credit')])
  const sample = amountsAs.sample ?? ''
  const amountAnswer = amountsAs.asks ? choose({ id: 'amountStyle', label: `Wie sind Beträge wie „${sample}“ zu lesen?`, hint: 'Jeder Betrag der Datei hat drei Stellen nach dem Trennzeichen.', options: amountChoices(sample) }) : null
  if (amountsAs.asks && amountAnswer === null) return stop(null)
  const style = amountAnswer === null ? amountsAs.style : chosenStyle(sample, amountAnswer)
  // Ein leerer Betrag oder die Gründe, warum er nicht lesbar ist
  const amountOf = (r: Line): { cents: number } | { problem: string } => {
    if (has('amount')) {
      const read = readAmount(cell(r, 'amount'), style)
      if ('problem' in read || !has('direction')) return read
      const sign = signOf(cell(r, 'direction'))
      if (sign === null) return { problem: `„${cell(r, 'direction')}“ ist kein Kennzeichen für Soll oder Haben.` }
      if (sign === 1 && read.cents < 0) return { problem: 'Der Betrag trägt ein Minus und ist zugleich als Haben gekennzeichnet.' }
      return { cents: sign * Math.abs(read.cents) }
    }
    const sides = (['debit', 'credit'] as const).map((id) => (cell(r, id) === '' ? { cents: 0 } : readAmount(cell(r, id), style)))
    const [debit, credit] = [sides[0] ?? { cents: 0 }, sides[1] ?? { cents: 0 }]
    if ('problem' in debit) return debit
    if ('problem' in credit) return credit
    if (debit.cents !== 0 && credit.cents !== 0) return { problem: 'Die Zeile trägt einen Ausgang und einen Eingang.' }
    if (cell(r, 'debit') === '' && cell(r, 'credit') === '') return { problem: 'Der Betrag fehlt.' }
    // Ein Eingang mit Minus ist die Rücknahme eines Eingangs
    return { cents: debit.cents !== 0 ? -Math.abs(debit.cents) : credit.cents }
  }
  // Was jemand frei schreibt, sagt nichts über den Umsatz
  const FREE_TEXT: readonly (BankTableColumn | null)[] = ['purpose', 'party', 'payer', 'payee', 'ultimate']
  const moneyIn = (r: Line): string => ['amount', 'debit', 'credit'].map((id) => cell(r, id as BankTableColumn)).join('')
  // Auch eine ausgelassene Zeile mit Minus zeigt, dass die Datei Ausgänge kennzeichnet
  let hasMinus = false
  for (const r of rows) {
    const filled = filledCells(r.cells)
    if (header && r.cells.join('\n') === headCells.join('\n')) continue
    const dayText = withoutTime(cell(r, 'bookingDate'))
    const read = readDay(dayText, order)
    const day = 'day' in read ? read.day : null
    // Anfangs- und Endsaldo stehen als eigene Zeile da, mitunter sogar mit Datum
    if (filled.some((c) => BALANCE.test(fold(c))) && cell(r, 'party') === '' && cell(r, 'partyIban') === '') {
      const [name, amount] = [filled.find((c) => BALANCE.test(fold(c))), moneyIn(r) || filled.find(looksLikeMoney)]
      skipped.balances.push({ line: r.line, text: `Zeile ${r.line.toLocaleString('de-DE')} „${(name ?? '').slice(0, 60)}“${amount ? ` ${amount.slice(0, 30)}` : ''}` })
      continue
    }
    const signed = has('amount') ? readAmount(cell(r, 'amount'), style) : { cents: 0 }
    if ('cents' in signed && signed.cents < 0) hasMinus = true
    if (moneyIn(r) !== '' && (r.cells.some((c, i) => (targets[i] === 'purpose' ? PENDING_PURPOSE.test(fold(c).trim()) : !FREE_TEXT.includes(targets[i] ?? null) && PENDING.test(fold(c)))) || dayText === '' || /^[-–]+$/.test(dayText))) {
      pending.push({ line: r.line, day })
      if (day !== null) omit(cell(r, 'account'), day, false)
      continue
    }
    if (FAILED.test(fold(cell(r, 'status')))) { skipped.failed.push(r.line); continue }
    if (day === null) {
      if (moneyIn(r) === '' || !moneyIn(r).match(/\d/) || filled.length < 3) { skipped.other.push(r.line); continue }
      return stop(`Zeile ${r.line.toLocaleString('de-DE')}: ${'problem' in read ? read.problem : `„${dayText}“ ist kein eindeutiges Datum.`} Solange der Buchungstag fehlt, liest Mietfuchs die Datei nicht ein, denn der Umsatz fehlte an seinem Tag. Prüfen Sie die Spalte „Buchungstag“.`)
    }
    const currency = cell(r, 'currency').toUpperCase()
    if (currency !== '' && currency !== 'EUR' && currency !== 'EURO' && currency !== '€') {
      const foreign = amountOf(r)
      const cents = 'cents' in foreign ? foreign.cents : null
      const amount = cents === null ? moneyIn(r) : `${Math.floor(Math.abs(cents) / 100)}.${String(Math.abs(cents) % 100).padStart(2, '0')}`
      skipped.foreign.push({ line: r.line, account: cell(r, 'account'), booking: { date: day, outgoing: (cents ?? 0) < 0, amount, currency: currency.slice(0, 10) } })
      continue
    }
    const amount = amountOf(r)
    const extra = r.cells.slice(width).some((c) => c !== '')
    if ('problem' in amount || extra) {
      omit(cell(r, 'account'), day, true)
      held.set(day, `Zeile ${r.line.toLocaleString('de-DE')}: ${extra ? 'Die Zeile hat mehr Spalten als die Zeile mit den Spaltennamen.' : 'problem' in amount ? amount.problem : ''}`)
      continue
    }
    const value = readDay(withoutTime(cell(r, 'valueDate')), order)
    booked.push({ line: r.line, day, valueDate: 'day' in value ? value.day : null, cents: amount.cents, account: cell(r, 'account'), r })
  }

  // ---------- Was die Datei selbst nicht einliest ----------
  const say = (level: 'hint' | 'warning', text: string) => notices.push({ level, text })
  if (above.some((r) => filledCells(r.cells).length > 0)) say('hint', `Über den Umsätzen stehen Angaben zur Datei (${linesText(above.map((r) => r.line))}); daraus liest Mietfuchs nur Ihr Konto${createdIn(above, order) === null ? '' : ' und den Tag, an dem die Datei entstand'}.`)
  if (pending.length > 0) say('hint', `${pending.length === 1 ? 'Ein Umsatz ist' : `${pending.length.toLocaleString('de-DE')} Umsätze sind`} erst vorgemerkt (${linesText(pending.map((p) => p.line))}) und ${pending.length === 1 ? 'wird' : 'werden'} nicht eingelesen. Gebucht ${pending.length === 1 ? 'steht er' : 'stehen sie'} in Ihrer nächsten Datei.`)
  if (skipped.balances.length > 0) say('hint', `Salden und Summen sind keine Umsätze und werden nicht eingelesen: ${skipped.balances.slice(0, 5).map((b) => b.text).join('; ')}${skipped.balances.length > 5 ? ` und ${(skipped.balances.length - 5).toLocaleString('de-DE')} weitere` : ''}.`)
  if (skipped.failed.length > 0) say('hint', `Nicht ausgeführte Umsätze (${linesText(skipped.failed)}) werden nicht eingelesen.`)
  if (skipped.other.length > 0) say('hint', `Ohne Buchungstag und Betrag: ${linesText(skipped.other)}. Das wird nicht eingelesen.`)
  if (skipped.foreign.length > 0) say('warning', `${linesText(skipped.foreign.map((f) => f.line))}: ${booked.length > 0 && held.size === 0 && pending.length === 0 ? OTHERS_READ : ''}${foreignMessage(skipped.foreign.map((f) => f.booking))}`)
  for (const [day, why] of held) say('warning', `${why} Der ${germanDate(day)} bleibt deshalb ganz aus.`)
  const dayPending = new Set(pending.flatMap((p) => p.day ?? []))
  const kept = booked.filter((b) => !held.has(b.day))
  const waiting = [...new Set(kept.filter((b) => dayPending.has(b.day)).map((b) => b.day))].sort(compareText)
  if (waiting.length > 0) say('hint', `Am ${andList(waiting.map(germanDate))} fehlt noch ein vorgemerkter Umsatz: ${waiting.length === 1 ? 'Der Tag bleibt' : 'Die Tage bleiben'} aus. Laden Sie die nächste Datei ab dem ${germanDate(waiting[0] ?? '')} herunter.`)
  const entries = kept.filter((b) => !dayPending.has(b.day))
  for (const b of booked) if (held.has(b.day) || dayPending.has(b.day)) omit(b.account, b.day, true)
  const money = entries.map((e) => e.cents)
  if (!has('partyIban')) say('hint', 'Die Datei nennt keine IBAN der Gegenseite. Mietfuchs fragt dann öfter nach, von wem ein Eingang ist. Bietet Ihre Bank camt an, erkennt es Ihre Mieter damit von selbst.')

  const partyOf = (e: Row): string => cell(e.r, 'party') || cell(e.r, e.cents >= 0 ? 'payer' : 'payee')
  const zwecke = (e: Row): string => purposeOf(squash(targets.flatMap((t, i) => (t === 'purpose' ? [e.r.cells[i] ?? ''] : [])).join(' ')))
  const sum = (list: readonly number[]): number => list.reduce((a, c) => a + c, 0)
  const days = entries.map((e) => e.day).sort(compareText)
  const [from, last] = [days[0], days[days.length - 1]]
  if ((from === undefined || last === undefined) && skipped.foreign.length > 0 && booked.length === 0 && pending.length === 0) return stop(`Alle Umsätze der Datei sind in ${andList([...new Set(skipped.foreign.map((f) => f.booking.currency))])}. Mietfuchs führt nur Euro und liest sie nicht ein. ${BY_HAND}`)
  if (from === undefined || last === undefined) return stop('In der Datei bleibt kein Umsatz, der sich einlesen lässt. Laden Sie sie später noch einmal ab demselben Tag herunter.')
  const [credits, debits] = [money.filter((c) => c > 0), money.filter((c) => c < 0)]
  const preview: BankTablePreview = {
    ...base, problem: null,
    sample: entries.slice(0, SAMPLE).map((e) => ({ line: e.line, bookingDate: e.day, amountCents: e.cents, party: partyOf(e) || null, purpose: (zwecke(e) || cell(e.r, 'bookingText')).slice(0, 200) })),
    sums: { count: entries.length, from, to: last, credits: credits.length, creditCents: sum(credits), debits: debits.length, debitCents: -sum(debits) },
  }

  const maybePending = entries.filter((e) => e.r.cells.some((c, i) => targets[i] === 'purpose' && NAMES_PENDING.test(fold(c))))
  if (maybePending.length > 0) say('warning', `${linesText(maybePending.map((e) => e.line))}: Im Verwendungszweck steht, der Umsatz sei vorgemerkt. Eingelesen wird er wie ein gebuchter; sehen Sie auf Ihrem Konto nach, ob er gebucht ist, und lesen Sie die Datei sonst erst danach ein.`)

  // ---------- Alles ohne Minus ----------
  // Eine Rechnung als Eingang gelesen, wäre eine erfundene Miete
  let signsKnown = true
  if (!has('direction') && has('amount') && !hasMinus && money.some((c) => c > 0)) {
    // Ein Beispiel, an dem ein falsches „Ja“ auffällt: was nach einem Ausgang klingt, sonst der höchste Betrag
    const textOf = (e: Row): string => zwecke(e) || cell(e.r, 'bookingText') || partyOf(e) || germanDate(e.day)
    const [top] = [...entries].sort((a, b) => b.cents - a.cents)
    const example = entries.find((e) => e.cents > 0 && SOUNDS_LIKE_DEBIT.test(`${textOf(e)} ${cell(e.r, 'bookingText')}`)) ?? top
    const shown = example ? ` Mit „Ja“ gilt zum Beispiel „${textOf(example).slice(0, 60)}“, ${(example.cents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €, als Eingang.` : ''
    const answer = choose({
      id: 'allCredits', label: 'Sind alle Umsätze der Datei Eingänge?', hint: `Kein Betrag trägt ein Minus, und eine Spalte für Soll und Haben ist nicht zugeordnet.${shown}`,
      options: [{ value: 'yes', label: 'Ja, nur Eingänge' }, { value: 'no', label: 'Nein, auch Abbuchungen' }],
    })
    signsKnown = answer === 'yes'
    if (answer === 'no') say('warning', 'Ordnen Sie oben die Spalte zu, die Soll und Haben unterscheidet. Gibt es keine, laden Sie die Umsätze bei Ihrer Bank als camt oder MT940 herunter. Bietet sie beides nicht an, erfassen Sie die Mieteingänge im Reiter „Zahlungen“, einzeln oder als eigene Liste mit „Zahlungen einlesen“.')
  }

  // ---------- Konto ----------
  // Je Angabe in der Spalte ein Konto. Eine Kontonummer ohne IBAN wird nie zu einem eigenen Konto: Dasselbe stünde aus camt schon da
  const accountOf = new Map<string, string | null>()
  for (const said of new Set(entries.map((e) => e.account))) {
    const iban = ibanOf(said) ?? (said === '' ? aboveIban : null)
    if (iban !== null) { accountOf.set(said, iban); continue }
    const id = `account:${plain(said)}`
    const digits = said.replace(/\D/g, '')
    const likely = digits.length >= 6 ? ctx.accounts.filter((a) => a.key.endsWith(digits)) : []
    const options = [...(likely.length === 1 ? likely : ctx.accounts).map((a) => ({ value: a.key, label: a.label })), { value: OTHER_ACCOUNT, label: 'Ein anderes Konto' }]
    const text = said === '' ? 'Zu welchem Konto gehört die Datei?' : `Welches Ihrer Konten ist „${said}“?`
    const chosen = ctx.accounts.length === 0 ? OTHER_ACCOUNT : choose({ id, label: text, hint: 'Die Datei nennt keine IBAN. So erkennt Mietfuchs, was von diesem Konto schon eingelesen ist.', options })
    if (chosen !== OTHER_ACCOUNT) { accountOf.set(said, chosen); continue }
    const typed = valueOf(`iban:${plain(said)}`)
    const check = checkIban(typed)
    questions.push({ id: `iban:${plain(said)}`, label: ctx.accounts.length === 0 ? `IBAN Ihres Kontos${said === '' ? '' : ` „${said}“`}` : 'IBAN dieses Kontos', hint: 'Die Datei nennt sie nicht. Nehmen Sie die IBAN des Kontos, von dem Sie die Umsätze heruntergeladen haben.', options: [], iban: true, answer: typed, problem: typed === '' || check.ok ? null : check.problem })
    accountOf.set(said, check.ok ? check.iban : null)
  }

  // ---------- Letzter Tag ----------
  const created = createdIn(above, order)
  let createdAt: string | null = last >= ctx.today ? ctx.today : created !== null && created >= last ? created : null
  if (createdAt === null) {
    const later = choose({
      id: `complete:${last}`, label: `Haben Sie die Datei erst nach dem ${germanDate(last)} heruntergeladen?`,
      hint: 'Das ist der letzte Tag in der Datei. Am selben Tag heruntergeladen, kann noch ein Umsatz fehlen.',
      options: [{ value: 'yes', label: 'Ja, an einem späteren Tag' }, { value: 'no', label: `Nein oder weiß nicht: den ${germanDate(last)} noch auslassen` }],
    })
    if (later !== null) createdAt = later === 'yes' ? addIsoDays(last, 1) : last
  }
  if (!signsKnown || createdAt === null || [...accountOf.values()].includes(null)) return { preview, read: null }

  // ---------- Auszüge ----------
  // Anfangs- und Endsaldo aus dem Saldo je Zeile, gleich ob die älteste oder die neueste Zeile oben steht
  const balancesAs = amountStyleOf(cellsOf('balance'))
  const balanceStyle = balancesAs.asks ? style : balancesAs.style
  // Bei einer einzigen Zeile ist es der Saldo nach ihr, wie bei den Dateien, die ihn je Zeile nennen
  const endsOf = (list: readonly Row[]): Pick<BankStatement, 'openingBalanceCents' | 'closingBalanceCents' | 'balanceUnsure'> => {
    const steps = list.map((e) => ({ e, read: readAmount(cell(e.r, 'balance'), balanceStyle) })).flatMap(({ e, read }) => ('cents' in read ? [{ day: e.day, cents: e.cents, balance: read.cents }] : []))
    const ends = steps.length === 0 || steps.length < list.length ? [] : [steps, [...steps].reverse()].flatMap((l) => {
      const [first, end] = [l[0], l.at(-1)]
      const chained = l.every((x, i) => {
        const before = l[i - 1]
        return !before || (before.day <= x.day && before.balance + x.cents === x.balance)
      })
      return chained && first && end ? [{ openingBalanceCents: first.balance - first.cents, closingBalanceCents: end.balance }] : []
    })
    const [only, other] = ends
    if (only && (!other || (other.openingBalanceCents === only.openingBalanceCents && other.closingBalanceCents === only.closingBalanceCents))) return only
    return { openingBalanceCents: null, closingBalanceCents: null, ...(only ? { balanceUnsure: true as const } : {}) }
  }
  const oneAccount = new Set(accountOf.values()).size === 1
  // Zwei Angaben in der Spalte können dasselbe Konto sein: Es bleibt ein Auszug, sonst sähe der zweite aus wie eine Kopie (overlap.ts)
  const statements = [...new Set(accountOf.values())].map((key): BankStatement => {
    const iban = ibanOf(key ?? '')
    // Eine Zeile ohne lesbares Konto gehört zum einzigen der Datei
    const own = [...omitted].filter(([account]) => accountOf.get(account) === key || (oneAccount && !accountOf.has(account))).flatMap(([, days]) => [...days])
    const skippedDays = [...new Set(own.map(([day]) => day))].sort(compareText).map((day): SkippedDay => (own.some(([d, isBooked]) => d === day && isBooked) ? { day } : { day, pendingOnly: true }))
    const foreign = skipped.foreign.filter((f) => accountOf.get(f.account) === key || (oneAccount && !accountOf.has(f.account))).map((f) => f.booking)
    return {
      format: 'csv', statementId: null, accountIban: iban, accountOtherId: iban === null ? key : null, createdAt,
      fromDate: null, fromWholeDay: true, toDate: null, ...endsOf(entries.filter((e) => accountOf.get(e.account) === key)), ...(skippedDays.length > 0 ? { skippedDays } : {}), ...(foreign.length > 0 ? { foreign } : {}),
      entries: entries.filter((e) => accountOf.get(e.account) === key).map((e): BankEntry => {
        const bookingText = cell(e.r, 'bookingText')
        const raw = targets.flatMap((t, i) => (t === 'purpose' ? [e.r.cells[i] ?? ''] : [])).join(' ')
        // Ohne eigene Spalte steht die IBAN des Zahlers mitunter gekennzeichnet im Zweck; nur genau eine und nur bei Eingängen (#769)
        const inPurpose = new Set([...raw.matchAll(/\bIBAN ?[:+] ?(?=([A-Z]{2}\d{2}[A-Z0-9 ]{10,34}))/g)].flatMap((m) => ibanOf(/^(?:DE\d{2}(?: ?\d{4}){4} ?\d{2})/.exec(m[1] ?? '')?.[0] ?? (m[1] ?? '').split(' ')[0] ?? '') ?? []))
        const [single] = [...inPurpose]
        const counterpartyIban = ibanOf(cell(e.r, 'partyIban')) ?? (e.cents > 0 && inPurpose.size === 1 && single !== undefined && single !== iban ? single : null)
        const body = { bookingDate: e.day, amountCents: e.cents, counterpartyIban, purpose: zwecke(e) || bookingText }
        const reference = cell(e.r, 'reference')
        return clipEntry({
          ...body, valueDate: e.valueDate, counterpartyName: squash(partyOf(e)) || null, ultimatePartyName: squash(cell(e.r, 'ultimate')) || null,
          bankReference: null, endToEndId: /^(?:|nonref|notprovided|not provided|none|n\/a)$/i.test(reference) ? null : reference,
          reversal: reversalIn(bookingText), bookingDateEstimated: false, batch: null, fingerprint: fingerprintOf(body),
        })
      }),
    }
  })
  return { preview, read: { statements, problems: [], pendingSkipped: pending.length } }
}

export function bankTableDecisionsOf(raw: unknown): BankTableDecisions | null {
  const read = decisionsOf(raw, BANK_TABLE_COLUMNS)
  return read === null ? null : { ...(read.header === undefined ? {} : { header: read.header }), ...(read.columns === undefined ? {} : { columns: read.columns }), values: read.values }
}
