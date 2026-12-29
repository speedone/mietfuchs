// Zahlungen aus einer Tabelle einlesen (#1024): planen gegen ein Objekt, derselbe Ablauf wie bei den Kosten (costImport.ts).
//
// Grundsätze:
// - **Der Mieter wird nie geraten.** Sicher ist nur ein voller Name, der im Objekt zu genau einem Mietverhältnis passt und dem die
//   Wohnung nicht widerspricht. Gleicher Name, frühere Mieter derselben Wohnung, ein Teil des Namens oder einer von mehreren
//   Mietern im Vertrag ist eine Rückfrage je Angabe.
// - **Kaution ist keine Zahlung**: Sie wird Kautionsbuchung, mit Minus Rückzahlung, und der Stand fällt nie unter 0.
// - **Der Monat ist eine Bestimmung** (§ 366 Abs. 1 BGB): aus der Spalte „Für Monat“ gilt er, aus dem Verwendungszweck nur auf Wahl.
// - **Dubletten** auch gegen den Kontoauszug, mit dem Abstand, den er selbst für dieselbe Zahlung nimmt (bank/match.ts).
import { inBankTable } from '../bank/table.ts'
import { compareText } from '../../../shared/apportion.ts'
import { compareName } from '../../../shared/compareName.ts'
import { euro } from '../../../shared/costItem.ts'
import { depositProblem, formWithoutMoney } from '../../../shared/deposit.ts'
import { monthSpanText } from '../../../shared/heatingPeriod.ts'
import { germanDate } from '../../../shared/law/register.ts'
import {
  PAYMENT_IMPORT_COLUMNS, PAYMENT_IMPORT_LABELS, type PaymentImportColumn, type PaymentImportDecisions, type PaymentImportPreview, type PaymentImportQuestion, type PaymentImportRow, type PaymentImportType,
} from '../../../shared/paymentImport.ts'
import { SKIP_VALUE } from '../../../shared/tableImport.ts'
import type { DepositEntry, Payment, Property, Tenancy, Unit } from '../../../shared/types.ts'
import { andList } from '../../../shared/wording.ts'
import { NEARBY_PAYMENT_DAYS } from '../bank/match.ts'
import { monthInPurpose } from '../bank/purposeMonth.ts'
import { amountChoices, amountStyleOf, chosenStyle, dateOrderOf, isMonthName, readAmount, readDay, readMonth, type DateOrder } from './cellValues.ts'
import { aboveNotice, cellText, filledCells, headerKey, headerTests, layoutOf, quotedList, unreadNotices } from './columns.ts'
import type { CsvOptions, CsvTable } from './csv.ts'
import { answerOf, askBoard, decisionsOf, importToken, noImport, propertySections, settled, TOTAL } from './importPlan.ts'
import { fold, loose, plain } from './tableText.ts'

export const PAYMENT_IMPORT_MAX = 2000
const PAYMENT_SPLIT = 'zum Beispiel je Jahr'
export const PAYMENT_TEMPLATE: readonly (readonly string[])[] = [
  ['Datum der Zahlung', 'Mieter', 'Wohnung', 'Betrag', 'Zahlungsart', 'Für Monat', 'Verwendungszweck'],
  ['03.01.2026', 'Erika Muster', 'EG links', '850,00', 'Miete', '01/2026', 'Miete Januar'],
  ['15.01.2026', 'Erika Muster', 'EG links', '-42,30', 'Abrechnung', '', 'Guthaben 2024 ausgezahlt'],
  ['20.01.2026', 'Erika Muster', 'EG links', '1.500,00', 'Kaution', '', ''],
]
const count = (n: number, one: string, many: string): string => (n === 1 ? `eine ${one}` : `${n.toLocaleString('de-DE')} ${many}`)
export const paymentImportTitle = (n: number): string => `${n === 1 ? 'Eine Zahlung' : `${n.toLocaleString('de-DE')} Zahlungen`} aus einer Tabelle eingelesen`
export function paymentImportSentence(plan: Pick<PaymentImportPreview, 'rows'>): string {
  const created = plan.rows.filter((r) => r.action === 'create')
  const of = (type: PaymentImportType) => created.filter((r) => r.type === type).length
  const parts = [[of('rent'), 'Miete', 'Mieten'], [of('deposit'), 'Kautionsbuchung', 'Kautionsbuchungen'], [of('settlement'), 'Zahlung aus einer Abrechnung', 'Zahlungen aus Abrechnungen']] as const
  return `${paymentImportTitle(created.length)}: ${andList(parts.filter(([n]) => n > 0).map(([n, one, many]) => count(n, one, many)))}, zusammen ${euro(created.reduce((a, r) => a + (r.amountCents ?? 0), 0))}.`
}

// ---------- Spalten ----------

const COLUMN_NAMES: Record<PaymentImportColumn, readonly string[]> = {
  date: ['datum', 'datumderzahlung', 'zahlungsdatum', 'buchungsdatum', 'buchungstag', 'eingangam', 'zahlungseingang', 'eingangsdatum', 'gezahltam', 'bezahltam', 'valuta', 'wertstellung', 'valutadatum'],
  tenant: ['mieter', 'mietername', 'name', 'namedesmieters', 'mietverhaeltnis', 'zahler', 'einzahler', 'auftraggeber', 'auftraggeberempfaenger', 'beguenstigterzahlungspflichtiger', 'namezahlungsbeteiligter', 'zahlungsbeteiligter'],
  unit: ['wohnung', 'einheit', 'mieteinheit', 'whg', 'wohneinheit', 'mietobjekt', 'lage'],
  amount: ['betrag', 'summe', 'zahlung', 'eingang', 'zahlbetrag', 'betrageur', 'betragin', 'betragineuro', 'umsatz', 'gezahlt', 'gezahlterbetrag', 'istbetrag'],
  kind: ['zahlungsart', 'art', 'artderzahlung', 'typ', 'kategorie'],
  month: ['fuermonat', 'monat', 'mietmonat', 'zahlungsmonat', 'abrechnungsmonat', 'sollmonat', 'fuer'],
  purpose: ['verwendungszweck', 'zweck', 'buchungstext', 'text', 'beschreibung', 'betreff'],
  property: ['objekt', 'haus', 'gebaeude', 'liegenschaft', 'immobilie'],
  note: ['notiz', 'notizen', 'bemerkung', 'bemerkungen', 'anmerkung', 'kommentar', 'hinweis'],
}
const BANK_NAMES = ['iban', 'bic', 'auftragskonto', 'kontonummer', 'ibanauftragskonto', 'kontonummeriban', 'bankleitzahl', 'blz']
const NO_TARGET = [...BANK_NAMES, 'waehrung', 'soll', 'haben', 'saldo', 'mieternummer', 'miete', 'kaltmiete', 'nebenkosten', 'nk', 'offen', 'rueckstand', 'jahr']
const NEVER_MISSED = ['nr', 'lfdnr', 'id', 'waehrung', 'saldo']
const byHeader = new Map<string, PaymentImportColumn>(PAYMENT_IMPORT_COLUMNS.flatMap(({ id }) => COLUMN_NAMES[id].map((n) => [n, id] as const)))
const columnOf = (cell: string): PaymentImportColumn | undefined => byHeader.get(headerKey(cell)) ?? byHeader.get(plain(cell))
const isKnownName = (cell: string): boolean => columnOf(cell) !== undefined || NO_TARGET.includes(headerKey(cell))
// Eine Mietliste mit einer Spalte je Monat
const perMonth = (cells: readonly string[]): boolean => cells.filter((c) => c !== '' && !isMoney(c) && isMonthName(c)).length >= 3
const NAMED = headerTests(isKnownName)
const HEADER = { ...NAMED, isHeader: (c: readonly string[]) => NAMED.isHeader(c) || perMonth(c), couldBeHeader: (c: readonly string[]) => NAMED.couldBeHeader(c) || perMonth(c) }
export const PAYMENT_TABLE: CsvOptions = { isHeader: HEADER.couldBeHeader, split: PAYMENT_SPLIT }
const columnLabel = (id: PaymentImportColumn): string => PAYMENT_IMPORT_COLUMNS.find((c) => c.id === id)?.label ?? id

const mostly = (cells: readonly string[], test: (c: string) => boolean): boolean => {
  const filled = filledCells(cells)
  return filled.length > 0 && filled.filter(test).length * 2 > filled.length
}
const isDate = (c: string): boolean => !('problem' in readDay(c, null))
function isMoney(c: string): boolean { return 'cents' in readAmount(c, 'german') || 'cents' in readAmount(c, 'technical') }
function suggestByHeader(header: readonly string[], contents: readonly string[][]): (PaymentImportColumn | null)[] {
  const used = new Set<PaymentImportColumn>()
  const out: (PaymentImportColumn | null)[] = header.map(() => null)
  const hasContent = (i: number) => filledCells(contents[i] ?? []).length > 0
  for (const i of header.map((_, k) => k).sort((a, b) => Number(hasContent(b)) - Number(hasContent(a)) || a - b)) {
    let id = columnOf(header[i] ?? '')
    // „Zahlungseingang“ und „Eingang“ stehen mal über dem Tag, mal über dem Betrag
    if ((id === 'date' || id === 'amount') && hasContent(i) && !mostly(contents[i] ?? [], id === 'date' ? isDate : isMoney)) id = mostly(contents[i] ?? [], isDate) ? 'date' : mostly(contents[i] ?? [], isMoney) ? 'amount' : id
    if (id === undefined || (used.has(id) && id !== 'note')) continue
    used.add(id)
    out[i] = id
  }
  return out
}

// ---------- Zahlungsart ----------

const TYPE_NAMES: Record<PaymentImportType, readonly string[]> = {
  rent: ['miete', 'mietzahlung', 'mieteingang', 'kaltmiete', 'warmmiete', 'gesamtmiete', 'bruttomiete', 'mieteundnebenkosten', 'vorauszahlung', 'nebenkostenvorauszahlung', 'betriebskostenvorauszahlung'],
  deposit: ['kaution', 'mietkaution', 'barkaution', 'kautionszahlung', 'kautionsrate', 'kautionseingang', 'kautionsrueckzahlung', 'rueckzahlungkaution', 'mietsicherheit'],
  settlement: ['abrechnung', 'nebenkostenabrechnung', 'betriebskostenabrechnung', 'heizkostenabrechnung', 'nachzahlung', 'nebenkostennachzahlung', 'betriebskostennachzahlung', 'nachzahlungnebenkosten', 'guthaben', 'nebenkostenguthaben', 'guthabennebenkosten', plain(PAYMENT_IMPORT_LABELS.settlement)],
}
const TYPE_BY_NAME = new Map((Object.keys(TYPE_NAMES) as PaymentImportType[]).flatMap((t) => TYPE_NAMES[t].map((n) => [n, t] as const)))
// „NK Vorauszahlung“ ist „Nebenkosten Vorauszahlung“
const spelledOut = (text: string): string => text.replace(/\bNK\b/gi, 'Nebenkosten')
// „bar bezahlt“, „per Überweisung“ allein in einer Zeile nennt keinen Mieter
const REMARK_WORDS = ['bar', 'barzahlung', 'bezahlt', 'gezahlt', 'erhalten', 'per', 'ueberweisung', 'ueberwiesen', 'lastschrift', 'dauerauftrag', 'scheck', 'einzug', 'eingezogen', 'offen', 'ok', 'erledigt', 'in', 'mit', 'alles', 'nicht', 'puenktlich', 'verspaetet', 'teilzahlung', 'quittung', 'siehe', 'kontoauszug', 'beleg']
const CLAIM_HINT = 'Eine Zahlung auf eine Forderung (Schaden, Schlüssel, Mahnkosten) lesen Sie hier nicht ein; erfassen Sie sie im Mietkonto mit „+ Zahlung anlegen“.'
const CLAIM_WORD = /mahn\p{L}*|säumnis\p{L}*|\p{L}*schaden\p{L}*|\p{L}*schäden|schadens?ersatz|schlüssel\p{L}*|\p{L}*reparatur\p{L}*|\p{L}*gebühr(?:en)?/iu
const PAID_OUT = /rücklastschrift|rückbuchung|rückzahlung|zurück\p{L}*|auszahlung|ausgezahlt|erstattung|guthaben/iu

// ---------- Der Plan ----------

type StockTenancy = Pick<Tenancy, 'id' | 'unitId' | 'tenantName' | 'start' | 'end' | 'depositForm'>
export type RecordedMoney = { tenancyId: string; date: string; amountCents: number; type: PaymentImportType | 'tenantClaim'; month: string | null; note: string; fromBank: boolean }
export type PaymentImportStock = {
  property: { id: string; name: string }
  properties: readonly Pick<Property, 'id' | 'name'>[]
  units: readonly Pick<Unit, 'id' | 'name'>[]
  tenancies: readonly StockTenancy[]
  // Mieter anderer Objekte: Steht derselbe Name auch dort, ist er hier nicht sicher
  elsewhere: readonly { tenantName: string; property: string }[]
  // Schon erfasst, ohne Buchungen ohne Geldfluss (Verrechnung der Kaution, Aufrechnung im Anschreiben); Ausgezahltes mit Minus
  recorded: readonly RecordedMoney[]
  deposits: readonly DepositEntry[]
  // Noch nicht gebuchte Umsätze im Kontoauszug; `tenancyId` null, wenn der Auszug kein Mietverhältnis vorschlägt
  openBank: readonly { tenancyId: string | null; date: string; amountCents: number }[]
  // Der Monat, mit dem das Mietkonto des Objekts beginnt; `null` ohne erfasste Miete
  ledgerStart: string | null
  // Ab diesem Monat ziehen andere die Mieten ein: ein anderes Programm oder der Erwerber
  rentEnds: { from: string; why: 'elsewhere' | 'transfer' } | null
  today: string
}
export type PaymentBody = Pick<Payment, 'tenancyId' | 'date' | 'amountCents'> & { kind: 'rent' | 'settlement'; note?: string; designatedMonth?: string }
export type DepositBody = Pick<DepositEntry, 'tenancyId' | 'date' | 'amountCents'> & { kind: 'received' | 'refunded'; note?: string }
export type PaymentImportPlan = Omit<PaymentImportPreview, 'token'> & { payments: PaymentBody[]; deposits: DepositBody[] }

const NOTE_MAX = 500
// Miete und Kaution kommen vor dem Einzug, aber nicht Monate vorher; ein Saldo der Abrechnung nie
const EARLY_DAYS: Readonly<Record<PaymentImportType, number>> = { rent: 31, deposit: 100, settlement: 0 }
const CHANGE_DAYS = 10
const dayNumber = (d: string): number => Date.parse(`${d}T00:00:00Z`) / 86_400_000
const NO_NAME = ['herr', 'frau', 'familie', 'fam', 'und', 'u']
const wordsOf = (name: string): string[] => [...new Set(loose(name).split(' ').filter((w) => w !== '' && !NO_NAME.includes(w)))].sort(compareText)
const within = (small: readonly string[], big: readonly string[]): boolean => small.length > 0 && small.every((w) => big.includes(w))
const covers = (t: StockTenancy, day: string): boolean => compareText(t.start, day) <= 0 && (t.end === null || compareText(day, t.end) <= 0)
const overlap = (a: StockTenancy, b: StockTenancy): boolean => (a.end === null || compareText(b.start, a.end) <= 0) && (b.end === null || compareText(a.start, b.end) <= 0)
const sameNote = (a: string, b: string): boolean => fold(a).replace(/\s+/g, ' ').trim() === fold(b).replace(/\s+/g, ' ').trim()
const RECORDED_WORD: Readonly<Record<RecordedMoney['type'], string>> = { rent: 'Miete', deposit: 'Kaution', settlement: 'Abrechnung', tenantClaim: 'auf eine Forderung' }
const cents = (list: readonly { amountCents: number }[]): number => list.reduce((s, x) => s + x.amountCents, 0)
function groupBy<T>(list: readonly T[], key: (x: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>()
  for (const x of list) out.set(key(x), [...(out.get(key(x)) ?? []), x])
  return out
}
// Jede Auswahl aus den Zahlungen eines Tages; bei ungewöhnlich vielen nur jede einzeln und alle zusammen
function subsets<T>(list: readonly T[]): T[][] {
  if (list.length > 6) return [...list.map((x) => [x]), [...list]]
  return Array.from({ length: 2 ** list.length - 1 }, (_, i) => list.filter((_x, k) => ((i + 1) >> k) % 2 === 1))
}
const TYPE_OPTIONS = (Object.keys(PAYMENT_IMPORT_LABELS) as PaymentImportType[]).map((value) => ({ value: value as string, label: PAYMENT_IMPORT_LABELS[value] }))
const BY_DATE = 'byDate'
const ABOVE = 'above'
// Was ein Minus bedeutet, wenn die Zeile es nicht selbst sagt
const MINUS_TEXT: Readonly<Record<PaymentImportType, string>> = {
  rent: 'Eine Miete mit Minus ist eine Rücklastschrift oder Rückzahlung; sie macht zuletzt bezahlte Monate wieder offen.',
  deposit: 'Eine Kaution mit Minus ist eine Rückzahlung an den Mieter.',
  settlement: 'Eine Abrechnung mit Minus ist ein Guthaben, das Sie ausgezahlt haben.',
}

export async function planPaymentImport(table: CsvTable, stock: PaymentImportStock, decisions: PaymentImportDecisions, check: (body: PaymentBody) => Promise<string | null>): Promise<PaymentImportPlan> {
  const unitNames = new Map(stock.units.map((u) => [u.id, u.name]))
  const unitOf = (t: StockTenancy): string => unitNames.get(t.unitId) ?? ''
  const tenancies = [...stock.tenancies].sort((a, b) => compareName(unitOf(a), unitOf(b)) || compareText(a.start, b.start) || compareText(a.id, b.id))
  const known = new Map(tenancies.map((t) => [t.id, t]))
  const labelOf = (t: StockTenancy): string => `${t.tenantName}, ${unitOf(t)} (${t.end === null ? `seit ${germanDate(t.start)}` : `${germanDate(t.start)} bis ${germanDate(t.end)}`})`
  const words = new Map(tenancies.map((t) => [t.id, wordsOf(t.tenantName)]))
  const isTenant = (c: string): boolean => tenancies.some((t) => within(words.get(t.id) ?? [], wordsOf(c)) || within(wordsOf(c), words.get(t.id) ?? []))
  const isUnit = (c: string): boolean => stock.units.some((u) => loose(u.name) === loose(c))
  const suggestByContent = (columns: readonly string[][]): (PaymentImportColumn | null)[] => {
    const used = new Set<PaymentImportColumn>()
    const once = (id: PaymentImportColumn): PaymentImportColumn | null => (used.has(id) ? null : (used.add(id), id))
    return columns.map((cells) => (mostly(cells, isDate) ? once('date') : mostly(cells, (c) => isMoney(c) && /[.,]\d{1,2}\D*$/.test(c)) ? once('amount')
      : mostly(cells, (c) => TYPE_BY_NAME.has(plain(c))) ? once('kind') : mostly(cells, isUnit) ? once('unit') : mostly(cells, isTenant) ? once('tenant') : null))
  }

  const { header, asked, at, all, headCells, rows, width, contents, indexes, headerLine } = layoutOf(table, HEADER, (c) => suggestByContent(c).map((id) => id === 'date' || id === 'amount'), decisions.header)
  const suggested = header && HEADER.knownCount(headCells) > 0 ? suggestByHeader(headCells, contents) : suggestByContent(contents.map((c) => c.slice(asked ? at + 1 : 0, 50 + at)))
  const targets = indexes.map((i) => (decisions.columns?.[i] !== undefined ? decisions.columns[i] ?? null : suggested[i] ?? null))
  const columns = indexes.map((i) => ({ name: (header ? headCells[i] : '') || `Spalte ${i + 1}`, sample: contents[i]?.find((c) => c !== '')?.slice(0, 80) ?? null, target: targets[i] ?? null }))
  const columnCells = (id: PaymentImportColumn): string[] => contents[targets.indexOf(id)] ?? []
  const has = (id: PaymentImportColumn): boolean => targets.includes(id)

  const notices: PaymentImportPlan['notices'] = []
  // Je Monat eine Spalte und nirgends ein Datum: Zuordnen hilft hier nicht
  const grid = header && perMonth(headCells) && !has('date') && !contents.some((c) => mostly(c, isDate))
  if (stock.properties.length > 1 && !has('property')) notices.push({ level: 'hint', text: `Eingelesen wird in das Objekt „${stock.property.name}“. Stehen mehrere Objekte in der Tabelle, ordnen Sie die Spalte mit dem Objekt zu.` })
  if (inBankTable(table)) notices.push({ level: 'warning', text: 'Das ist die Umsatzliste Ihrer Bank. Lesen Sie sie im Reiter „Kontoauszug“ mit „Kontoauszug einlesen“ ein: Dort erkennt Mietfuchs, was schon eingelesen ist, und fragt bei Privatem nach. Hier würde aus jeder Zeile eine Zahlung, auch aus einer privaten.' })
  else if (header && headCells.some((c) => BANK_NAMES.includes(headerKey(c)))) notices.push({ level: 'hint', text: 'Stammt die Tabelle aus Ihrem Onlinebanking? Der Reiter „Kontoauszug“ liest die Datei Ihrer Bank ein, auch als CSV, und ordnet sie über die IBAN zu.' })
  if (!grid && header && perMonth(headCells)) notices.push({ level: 'warning', text: 'Die Tabelle hat je Monat eine Spalte. Eingelesen wird je Zeile eine Zahlung mit ihrem Datum. Sind die Mieten einfach bezahlt, geht es schneller im Mietkonto mit „Monate als bezahlt erfassen …“.' })
  notices.push(...aboveNotice(all, at, header))
  if (asked) notices.push({ level: 'warning', text: `Ist ${at === 0 ? 'die erste Zeile' : `Zeile ${all[at]?.line.toLocaleString('de-DE')}`} die Überschrift? Dort steht ${quotedList(filledCells(headCells))}. Dann setzen Sie das Häkchen, sonst zählt sie als Zahlung.` })
  if (!grid) notices.push(...unreadNotices(columns.filter((c) => c.target === null && c.sample !== null).map((c) => ({ ...c, minor: header && NEVER_MISSED.includes(headerKey(c.name)) })), decisions.columns !== undefined))

  const nothing = (problem: string): PaymentImportPlan => ({ header, headerLine, notices, columns, remark: null, ...noImport(problem, rows.length), payments: [], deposits: [] })
  if (tenancies.length === 0) return nothing(`Das Objekt „${stock.property.name}“ hat noch kein Mietverhältnis. Legen Sie es zuerst in den Stammdaten an oder lesen Sie dort Ihre Mietverhältnisse ein.`)
  if (rows.length === 0) return nothing('Die Tabelle enthält nur die Spaltennamen und keine Zahlungen.')
  if (rows.length > PAYMENT_IMPORT_MAX) return nothing(`Höchstens ${PAYMENT_IMPORT_MAX.toLocaleString('de-DE')} Zeilen lassen sich auf einmal einlesen. Bitte teilen Sie die Tabelle auf, ${PAYMENT_SPLIT}.`)
  const twice = targets.find((t, i) => t !== null && t !== 'note' && targets.indexOf(t) !== i)
  if (twice) return nothing(`„${columnLabel(twice)}“ ist zwei Spalten zugeordnet. Bitte wählen Sie eine davon, die andere lassen Sie aus oder nehmen sie in die Notiz.`)
  if (grid) return nothing('Diese Tabelle hat je Monat eine Spalte und kein Datum der Zahlung; so lässt sie sich nicht einlesen. Schreiben Sie je Zahlung eine Zeile mit Datum, Mieter und Betrag. Sind die Mieten einfach bezahlt, geht es schneller im Mietkonto mit „Monate als bezahlt erfassen …“.')
  if (!has('date')) return nothing('Bitte wählen Sie, in welcher Spalte das Datum der Zahlung steht.')
  if (!has('amount')) return nothing('Bitte wählen Sie, in welcher Spalte der Betrag steht.')

  const { ask, questions } = askBoard<PaymentImportQuestion['field']>(decisions)
  const skip = { value: SKIP_VALUE, label: 'Nicht einlesen' }
  const amountsAs = amountStyleOf(columnCells('amount'))
  const amountAnswer = Object.hasOwn(decisions.values, 'amountStyle') ? decisions.values.amountStyle ?? '' : ''
  const style = amountsAs.asks && ['thousands', 'cents'].includes(amountAnswer) ? chosenStyle(amountsAs.sample ?? '', amountAnswer) : amountsAs.style
  // Offen, bis entschieden ist, ob „850.000“ 850 € sind: Mit dem falschen Betrag gelesen, passte auch keine andere Frage
  const askAmounts = (line: number): boolean => amountsAs.asks && ask('amountStyle', amountsAs.sample ?? '', line, amountChoices(amountsAs.sample ?? ''), { id: 'amountStyle' }) === null
  const dates = dateOrderOf(columnCells('date'))
  const amounts = columnCells('amount').map((c) => readAmount(c, style)).flatMap((r) => ('cents' in r && r.cents !== 0 ? [r.cents] : []))
  const minusTable = amounts.filter((c) => c < 0).length * 2 > amounts.length

  // Zugeordnet nach dem Datum, aber der Nachmieter zahlt oft schon vor dem Einzug
  const changeover: { text: string | null } = { text: null }
  // Das Mietverhältnis, oder worauf die Zeile wartet
  const tenancyOptions = tenancies.map((t) => ({ value: t.id, label: labelOf(t) }))
  const findTenancy = (name: string, unit: string, day: string | null, line: number, ownProperty: boolean): StockTenancy | 'open' | 'left' => {
    const cell = wordsOf(name)
    const wide = name === '' ? tenancies : tenancies.filter((t) => within(cell, words.get(t.id) ?? []))
    const exact = name === '' ? tenancies : wide.filter((t) => words.get(t.id)?.length === cell.length)
    const inUnit = (list: readonly StockTenancy[]) => (unit === '' ? [...list] : list.filter((t) => loose(unitOf(t)) === loose(unit)))
    const other = ownProperty || name === '' ? undefined : stock.elsewhere.find((e) => within(cell, wordsOf(e.tenantName)))
    const [only] = inUnit(exact)
    // Ein Teil des Namens genügt nie, auch wenn er nur einmal vorkommt
    if (only && inUnit(wide).length === 1 && (name !== '' || unit !== '') && (other === undefined || unit !== '')) return only
    const partly = name === '' ? [] : tenancies.filter((t) => within(words.get(t.id) ?? [], cell))
    const pool = [inUnit(wide), inUnit(partly), wide, partly, name === '' || unit === '' ? [] : inUnit(tenancies)].find((list) => list.length > 0) ?? []
    const conflict = name !== '' && unit !== '' && inUnit(wide).length === 0 && inUnit(partly).length === 0 && inUnit(tenancies).length > 0
    const successive = pool.length > 1 && pool.every((a, i) => pool.slice(i + 1).every((b) => !overlap(a, b)))
    const [first] = pool
    const text = [name, unit].filter((x) => x !== '').join(', ')
    const id = `tenancy:${loose(name)}|${loose(unit)}`
    const chosen = ask('tenancy', text, line, [...(successive ? [{ value: BY_DATE, label: 'Nach dem Datum: wer an dem Tag gemietet hat' }] : []), ...tenancyOptions, skip], {
      id, suggestion: pool.length === 1 && first && !conflict && other === undefined ? first.id : null,
      hint: other ? `Ein Mieter dieses Namens steht auch im Objekt „${other.property}“.`
        : conflict ? 'Name und Wohnung passen nicht zusammen.'
          : successive ? 'Hier passen mehrere Mietverhältnisse nacheinander. Achten Sie rund um den Wechsel darauf, wer gezahlt hat.'
            : pool.length > 1 ? 'Dazu passen mehrere Mietverhältnisse.' : null,
    })
    if (chosen === null) return 'open'
    if (chosen === SKIP_VALUE) return 'left'
    if (chosen !== BY_DATE) return known.get(chosen) ?? 'open'
    if (day === null) return 'open'
    const then = pool.find((t) => covers(t, day))
    if (then) {
      const next = pool.find((t) => dayNumber(t.start) > dayNumber(day) && dayNumber(t.start) - dayNumber(day) <= CHANGE_DAYS)
      if (next) changeover.text = `Kurz vor dem Mieterwechsel: ${next.tenantName} ist ab ${germanDate(next.start)} Mieter. Kam die Zahlung wirklich noch von ${then.tenantName}?`
      return then
    }
    const one = ask('tenancy', `${text === '' ? 'Zahlung' : text} am ${germanDate(day)}`, line, [...tenancyOptions, skip], { id: `${id}@${day}`, hint: 'An diesem Tag bestand keines der Mietverhältnisse.' })
    return one === null ? 'open' : one === SKIP_VALUE ? 'left' : known.get(one) ?? 'open'
  }

  const left = [...stock.recorded]
  const made: { line: number; tenancyId: string; date: string; amountCents: number; type: PaymentImportType; month: string | null }[] = []
  const planned: { row: PaymentImportRow; payment?: PaymentBody; deposit?: DepositBody }[] = []
  const out: PaymentImportRow[] = []
  // Zeilen ohne genaue Entsprechung im Bestand, für den Vergleich der Summen; `waiting`: derselbe Betrag ist im Kontoauszug noch offen
  const parts: { row: PaymentImportRow; tenancyId: string; date: string; amountCents: number }[] = []
  const waiting = new Set<PaymentImportRow>()
  const sections = propertySections(stock.properties, header ? all.slice(0, at).map((r) => r.cells.map(cellText)) : [], (title) => isTenant(title) || isUnit(title) || isMonthName(title) || TOTAL.test(plain(title)))
  // Steht der Mieter als Überschrift über seinen Zahlungen, gilt er für die Zeilen darunter, die selbst keinen nennen
  let group = ''
  let last: [string, string] | null = null

  for (const { line, cells: rawCells } of rows) {
    const cells = rawCells.map(cellText)
    const text = (id: PaymentImportColumn): string => (has(id) ? (cells[targets.indexOf(id)] ?? '').replace(/\s*[\r\n]+\s*/g, ' ') : '')
    const purpose = text('purpose')
    const [tenantText, unitText] = text('tenant') === '' && text('unit') === '' ? [group, ''] : [text('tenant'), text('unit')]
    const row: PaymentImportRow = { line, kind: 'new', action: null, description: [tenantText, unitText].filter((x) => x !== '').join(', ') || purpose, date: null, tenancy: null, type: null, month: null, amountCents: null, details: [], notes: [] }
    out.push(row)
    const end = (kind: PaymentImportRow['kind'], ...notes: string[]) => { row.kind = kind; row.notes.unshift(...notes) }
    const filled = filledCells(cells)
    const answer = answerOf(decisions, line)

    if ((header && cells.join('\n') === headCells.map(cellText).join('\n')) || (filled.length > 2 && filled.every(isKnownName))) { end('heading', 'Hier stehen Spaltennamen, keine Zahlung.'); continue }
    const said = filled.filter((c) => !isMoney(c))
    if (said.length > 0 && said.every((c) => TOTAL.test(plain(c)))) { end('heading', 'Das ist eine Summe, keine Zahlung. Sie wird nicht eingelesen.'); continue }
    if (sections.enter(cells)) { [group, last] = ['', null]; end('heading', 'Eine Überschrift; sie sagt, zu welchem Objekt die Zeilen darunter gehören.'); continue }
    const [title] = filled
    if (filled.length === 1 && title !== undefined && /\p{L}/u.test(title)) {
      if (isMonthName(title)) { end('heading', 'Eine Überschrift, keine Zahlung. Soll der Monat gelten, nennen Sie ihn in einer Spalte „Für Monat“.'); continue }
      const at = targets[cells.indexOf(title)]
      if (!isTenant(title) && !isUnit(title) && (at === 'kind' || at === 'purpose' || at === 'note' || loose(title).split(' ').every((w) => REMARK_WORDS.includes(w)))) {
        end('heading', 'Ein Vermerk ohne Datum und Betrag, keine Zahlung. Er wird nicht eingelesen.')
        continue
      }
      group = title
      last = null
      end('heading', 'Eine Überschrift; sie gilt als Mieter der Zeilen darunter, die selbst keinen nennen.')
      continue
    }
    if (cells.slice(width).some((c) => c !== '')) { end('rejected', 'Die Zeile hat mehr Spalten als die Zeile mit den Spaltennamen. Steht das Trennzeichen in einem Text, gehört er in Anführungszeichen.'); continue }

    // Erst lesen, dann fragen: Eine unlesbare Zeile fragt nach nichts
    const problems: string[] = []
    let amount: number | null = null
    const money = text('amount') === '' ? { problem: 'fehlt.' } : readAmount(text('amount'), style)
    if ('problem' in money) problems.push(text('amount') === '' ? 'Der Betrag fehlt.' : `Betrag: ${money.problem}`)
    else if (money.cents === 0) problems.push('Der Betrag ist 0.')
    else amount = money.cents
    let read = readDay(text('date'), dates.order)
    if (text('date') === '') problems.push('Das Datum der Zahlung fehlt.')
    else if ('problem' in read) problems.push(read.problem)
    const note = [...(purpose === '' ? [] : [purpose]), ...targets.flatMap((t, i) => {
      if (t !== 'note' || (cells[i] ?? '') === '') return []
      const name = header ? headCells[i] ?? '' : ''
      return [name === '' || COLUMN_NAMES.note.includes(headerKey(name)) ? cells[i] ?? '' : `${name}: ${cells[i]}`]
    })].join('\n')
    if (note !== '') row.details.push({ label: 'Notiz', value: note })
    row.amountCents = amount
    if (problems.length > 0) { end('rejected', ...problems); continue }

    if (askAmounts(line)) { row.amountCents = null; end(answer === 'skip' ? 'left' : 'open'); continue }
    let open = false
    if ('ambiguous' in read) {
      const order = ask('dateOrder', dates.sample ?? '', line, [{ value: 'dayFirst', label: 'Tag zuerst (Tag/Monat/Jahr)' }, { value: 'monthFirst', label: 'Monat zuerst (Monat/Tag/Jahr)' }], { id: 'dateOrder' }) as DateOrder | null
      if (order === null) open = true
      else read = readDay(text('date'), order)
    }
    const day = 'day' in read ? read.day : null
    row.date = day

    // Objekt: aus der Spalte, sonst aus der Überschrift darüber, wie bei den Kosten
    let ownProperty = stock.properties.length === 1
    const section = sections.current()
    const cellName = text('property')
    if (has('property') || section !== null) {
      const name = cellName !== '' || section === null ? cellName : 'unknown' in section ? section.unknown : section.property.name
      const hits = cellName === '' && section !== null && 'property' in section ? [section.property] : name === '' ? [] : stock.properties.filter((p) => loose(p.name) === loose(name))
      const [hit] = hits
      if (hits.length === 1 && hit && hit.id !== stock.property.id) { end('other', `Gehört zum Objekt „${hit.name}“. Wechseln Sie dorthin und lesen Sie die Tabelle noch einmal ein.`); continue }
      if (hits.length === 1) ownProperty = true
      else if (!(name === '' && stock.properties.length === 1)) {
        const where = ask('property', name, line, [{ value: 'here', label: `Gehört zu „${stock.property.name}“` }, skip])
        if (where === SKIP_VALUE) { end('left'); continue }
        if (where === null) open = true
        else ownProperty = true
      }
    }

    // Eine leere Zelle unter einem Namen heißt oft „wie darüber“; ob, sagt der Vermieter einmal für alle
    let names: [string, string] = [tenantText, unitText]
    if (tenantText !== '' || unitText !== '') last = names
    else if (last !== null) {
      const same = ask('tenancy', '', line, [{ value: ABOVE, label: 'Wie in der Zeile darüber' }, skip], { id: 'tenancy:above' })
      if (same === SKIP_VALUE) { end('left'); continue }
      if (same === null) { end(answer === 'skip' ? 'left' : 'open'); continue }
      names = last
      row.description = names.filter((x) => x !== '').join(', ')
    }
    changeover.text = null
    const found = findTenancy(...names, day, line, ownProperty)
    if (found === 'left') { end('left'); continue }
    const tenancy = found === 'open' ? null : found
    if (tenancy === null) open = true
    else row.tenancy = labelOf(tenancy)

    // Zahlungsart: aus der Spalte nur mit bekanntem Namen, sonst gefragt; der Verwendungszweck fragt eigens
    const kindText = text('kind')
    const doubts: string[] = changeover.text === null ? [] : [changeover.text]
    const claim = CLAIM_WORD.exec(purpose)?.[0] ?? null
    const settled = /nachzahlung|abrechnung|guthaben/i.exec(purpose)?.[0] ?? null
    // „Nebenkosten 2023“ ist eher die Abrechnung, „Nebenkosten März 2025“ die Vorauszahlung mit der Miete
    const costs = /(?:neben|betriebs|heiz)kosten/i.exec(spelledOut(purpose))?.[0] ?? null
    const inPurpose = /kaution|mietsicherheit/i.test(purpose) ? 'Kaution' : claim ?? settled ?? (costs !== null && /\d{2}/.test(purpose) && !/vorauszahlung/i.test(purpose) && !purpose.split(/\s+/).some(isMonthName) ? costs : null)
    let type = kindText === '' ? null : TYPE_BY_NAME.get(plain(spelledOut(kindText))) ?? null
    if (type === null) {
      const mixed = inPurpose !== null && /miet/i.test(purpose.replace(/mietkaution|mietsicherheit|mieter\p{L}*/giu, ''))
      const chosen = kindText !== '' ? ask('kind', kindText, line, [...TYPE_OPTIONS, skip], { hint: CLAIM_HINT })
        // Ein Text, der nicht von Miete spricht, bekommt keine vorgeschlagen; ein Klick träfe sonst alles auf einmal
        : inPurpose === null ? (purpose === '' || costs !== null || /miet/i.test(purpose) || isMonthName(purpose) ? ask('kind', '', line, [...TYPE_OPTIONS, skip], { suggestion: 'rent' })
          : ask('purposeKind', '', line, [...TYPE_OPTIONS, skip], { hint: `Hier „${purpose.slice(0, 60)}“. ${CLAIM_HINT}` }))
          : ask('purposeKind', `${mixed ? 'Miete und ' : ''}${inPurpose}`, line, [...TYPE_OPTIONS, skip], mixed
            ? { hint: 'Umfasst ein Betrag beides, teilen Sie ihn in Ihrer Tabelle auf zwei Zeilen auf.' } : inPurpose === claim ? { hint: CLAIM_HINT } : { suggestion: inPurpose === 'Kaution' ? 'deposit' : 'settlement' })
      if (chosen === SKIP_VALUE) { end('left'); continue }
      type = chosen as PaymentImportType | null
    } else if (inPurpose === 'Kaution' && type !== 'deposit') doubts.push(`Im Verwendungszweck steht „Kaution“, als Zahlungsart aber „${kindText}“.`)
    if (type === null) open = true
    row.type = type

    // Vorzeichen: Ein Minus ohne Wort dazu und ein Wort ohne Minus bestätigt der Vermieter
    if (minusTable) {
      const sign = ask('sign', '', line, [{ value: 'in', label: 'Zahlungen der Mieter an Sie' }, { value: 'out', label: 'Auszahlungen an die Mieter' }], { id: 'sign' })
      if (sign === null) open = true
      if (sign === 'in' && amount !== null) amount = -amount
    }
    const outWord = PAID_OUT.exec(`${kindText} ${purpose}`)?.[0]
    if (amount !== null && amount > 0 && outWord !== undefined) {
      row.credit = true
      if (answer === 'credit') amount = -amount
      doubts.push(`Im Text steht „${outWord}“, der Betrag hat aber kein Minus. Haben Sie das Geld ausgezahlt?`)
    } else if (amount !== null && amount < 0 && type !== null) (outWord === undefined ? doubts : row.notes).push(MINUS_TEXT[type])
    row.amountCents = amount

    // Monat, für den die Miete bestimmt ist
    let month: string | null = null
    if (type !== null && day !== null && text('month') !== '') {
      if (type !== 'rent') row.notes.push('Ein Monat gilt nur für Mieten; er wird hier nicht übernommen.')
      else {
        const named = readMonth(text('month'), day)
        if ('problem' in named) { end('rejected', `Für Monat: ${named.problem}`); continue }
        month = named.month
        if (named.guessed) row.notes.push(`„${text('month')}“ ohne Jahr ist gelesen als ${monthSpanText([month])}.`)
      }
    } else if (type === 'rent' && day !== null && tenancy !== null && amount !== null && amount > 0) {
      const named = monthInPurpose(purpose, day)
      if (named !== null && compareText(named, tenancy.start.slice(0, 7)) >= 0 && (tenancy.end === null || compareText(named, tenancy.end.slice(0, 7)) <= 0)) {
        const use = ask('purposeMonth', purpose, line, [{ value: 'named', label: 'Für den genannten Monat' }, { value: 'none', label: 'Ohne festen Monat: Offenes der Reihe nach' }], { id: 'purposeMonth', suggestion: 'named', hint: `Hier ${monthSpanText([named])}, gezahlt am ${germanDate(day)}.` })
        if (use === null) open = true
        if (use === 'named') month = named
      }
    }
    row.month = month === null ? null : monthSpanText([month])

    if (open || tenancy === null || type === null || day === null || amount === null) { end(answer === 'skip' ? 'left' : 'open'); continue }

    // ---------- Passt sie zum Mietverhältnis? ----------
    if (compareText(day, stock.today) > 0) doubts.push(`Das Datum ${germanDate(day)} liegt in der Zukunft.`)
    if (type === 'rent' && month === null && tenancy.end !== null && compareText(day, tenancy.end) > 0) doubts.push(`Gezahlt nach dem Auszug am ${germanDate(tenancy.end)}. Ist es dieser Mieter, und ist es Miete?`)
    if (dayNumber(tenancy.start) - dayNumber(day) > EARLY_DAYS[type]) doubts.push(`Gezahlt ${type === 'settlement' ? '' : 'lange '}vor dem Einzug am ${germanDate(tenancy.start)}. Ist es dieser Mieter?`)
    if (type === 'rent' && stock.rentEnds && compareText(month ?? day.slice(0, 7), stock.rentEnds.from) >= 0) {
      doubts.push(stock.rentEnds.why === 'elsewhere' ? `Die Mieten ab ${monthSpanText([stock.rentEnds.from])} ziehen Sie in einem anderen Programm ein. Ist die Zahlung dort schon erfasst?`
        : `Die Mieten ab ${monthSpanText([stock.rentEnds.from])} gehören nach dem Übergang des Objekts dem Erwerber.`)
    }
    if (type === 'deposit' && formWithoutMoney(tenancy)) doubts.push('Für dieses Mietverhältnis ist die Kaution als Sparbuch oder Bürgschaft hinterlegt, nicht als Geld.')

    let kept = note
    if (type === 'deposit' && note.length > NOTE_MAX) {
      kept = note.slice(0, NOTE_MAX).trim()
      row.notes.push(`Die Notiz einer Kautionsbuchung fasst ${NOTE_MAX} Zeichen; der Rest entfällt.`)
    }
    const base = { tenancyId: tenancy.id, date: day, ...(kept === '' ? {} : { note: kept }) }
    const payment: PaymentBody | undefined = type === 'deposit' ? undefined : { ...base, amountCents: amount, kind: type, ...(month === null ? {} : { designatedMonth: month }) }
    const deposit: DepositBody | undefined = type === 'deposit' ? { ...base, amountCents: Math.abs(amount), kind: amount < 0 ? 'refunded' : 'received' } : undefined
    const refusal = payment ? await check(payment) : null
    if (refusal !== null) { end('rejected', refusal); continue }

    // ---------- Schon erfasst? ----------
    const [t, a, d] = [tenancy.id, amount, day]
    // Was die Tabelle nennt und die erfasste Zahlung anders hat; was sie leer lässt, weicht nicht ab
    const differences = (x: RecordedMoney): string[] => [
      ...(month === null || month === x.month ? [] : [`für ${monthSpanText([month])} (dort ${x.month === null ? 'ohne Monat' : monthSpanText([x.month])})`]),
      ...(kept === '' || sameNote(kept, x.note) ? [] : [`Notiz „${kept}“ (dort ${x.note === '' ? 'leer' : `„${x.note}“`})`]),
    ]
    const same = left.filter((x) => x.tenancyId === t && x.amountCents === a && x.date === d && x.type === type)
    const hit = same.find((x) => differences(x).length === 0) ?? same[0]
    if (hit) left.splice(left.indexOf(hit), 1)
    const differs = hit ? differences(hit) : []
    const recorded = hit !== undefined && differs.length === 0
    const near = (x: { tenancyId: string; date: string; amountCents: number }) => x.tenancyId === t && x.amountCents === a && Math.abs(dayNumber(x.date) - dayNumber(d)) <= NEARBY_PAYMENT_DAYS
    // Mit „Monate als bezahlt erfassen“ steht die Miete am Fälligkeitstag, aber mit ihrem Monat
    const similar = stock.recorded.filter((x) => near(x) || (month !== null && x.type === 'rent' && x.tenancyId === t && x.amountCents === a && x.month === month))
    const earlier = made.find((m) => m.tenancyId === t && m.amountCents === a && m.type === type && (m.date === d || (month !== null && m.month === month)))
    if (!recorded && !hit) parts.push({ row, tenancyId: t, date: d, amountCents: a })
    if (recorded) end('known', 'Genau so schon erfasst.')
    else if (hit) end('similar', `Schon erfasst${hit.fromBank ? ' (aus dem Kontoauszug)' : ''}, anders als dort: ${andList(differs)}. Mietfuchs ändert die vorhandene Buchung nicht; berichtigen Sie sie dort.`)
    else if (similar.length > 0) end('similar', `Vielleicht schon erfasst: ${andList(similar.slice(0, 3).map((x) => `${euro(x.amountCents)} vom ${germanDate(x.date)}${x.type === 'deposit' ? ' als Kaution' : ''}${x.fromBank ? ' aus dem Kontoauszug' : ''}`))}.`)
    else if (earlier) end('repeated', `Gleicht Zeile ${earlier.line}.`)
    else if (doubts.length > 0) end('doubt')
    if (!recorded) row.notes.push(...doubts)
    if (!hit && similar.length === 0 && stock.openBank.some((x) => (x.tenancyId === null ? x.amountCents === a && x.date === d : near({ ...x, tenancyId: x.tenancyId })))) waiting.add(row)
    if (!(answer === 'create' || (answer === 'credit' && row.credit) || (answer !== 'skip' && row.kind === 'new')) || recorded) continue
    row.action = 'create'
    made.push({ line, tenancyId: t, date: d, amountCents: a, type, month })
    planned.push({ row, ...(payment ? { payment } : {}), ...(deposit ? { deposit } : {}) })
  }

  // ---------- Geteilt gebucht? ----------
  // Ein Umsatz über 850 € steht oft als 700 € Miete und 150 € Kaution im Bestand oder umgekehrt in der Tabelle. Verglichen werden
  // deshalb auch Summen je Mieter und Tag über alle Arten; was schon einzeln übereinstimmt, zählt nicht mit.
  const recordedDays = groupBy(left, (x) => `${x.tenancyId}|${x.date}`)
  const tableDays = groupBy(parts, (x) => `${x.tenancyId}|${x.date}`)
  const daysOf = groupBy([...recordedDays.values()], (list) => list[0]?.tenancyId ?? '')
  for (const part of parts) {
    const { row } = part
    const mine = subsets(tableDays.get(`${part.tenancyId}|${part.date}`) ?? []).filter((s) => s.includes(part))
    const days = (daysOf.get(part.tenancyId) ?? []).filter((list) => Math.abs(dayNumber(list[0]?.date ?? part.date) - dayNumber(part.date)) <= NEARBY_PAYMENT_DAYS)
    const found = days.flatMap((list) => subsets(list)).flatMap((r) => mine.filter((m) => m.length + r.length > 2 && cents(m) === cents(r)).map((m) => ({ r, m }))).sort((x, y) => x.r.length + x.m.length - y.r.length - y.m.length)[0]
    if (found) {
      const { r, m } = found
      const others = m.filter((x) => x !== part).map((x) => String(x.row.line))
      const text = `${andList(r.map((x) => `${euro(x.amountCents)} ${RECORDED_WORD[x.type]}`))} vom ${germanDate(r[0]?.date ?? part.date)}${r.every((x) => x.fromBank) ? ' aus dem Kontoauszug' : ''}`
      row.notes.unshift(`Vielleicht schon erfasst: ${text}${others.length === 0 ? '' : `; das ist dieser Betrag zusammen mit ${others.length === 1 ? 'Zeile' : 'den Zeilen'} ${andList(others)}`}.`)
      if (row.kind === 'new') {
        row.kind = 'similar'
        const answer = answerOf(decisions, row.line)
        if (answer !== 'create') row.action = null
      }
    } else if (waiting.has(row)) row.notes.push('Derselbe Betrag wartet im Kontoauszug noch auf die Buchung. Ordnen Sie ihn dort danach dieser Zahlung zu, statt ihn noch einmal zu buchen.')
  }

  // Eine Rückzahlung braucht ihren Eingang, auch wenn er weiter unten steht: Der Stand zählt über alle Zeilen
  const deposits = () => planned.flatMap((p) => (p.row.action === 'create' && p.deposit ? [p.deposit] : [])).sort((x, y) => Number(x.kind === 'refunded') - Number(y.kind === 'refunded') || compareText(x.date, y.date))
  for (const { row, deposit } of [...planned].sort((x, y) => compareText(y.deposit?.date ?? '', x.deposit?.date ?? ''))) {
    if (deposit?.kind !== 'refunded' || row.action === null) continue
    const short = depositProblem([...stock.deposits, ...deposits().map((x, i) => ({ ...x, id: `neu-${i}` }))].filter((x) => x.tenancyId === deposit.tenancyId))
    if (!short) continue
    row.action = null
    row.kind = 'rejected'
    row.notes = [`So viel Kaution ist nicht eingegangen: Am ${germanDate(short.date)} fehlten ${euro(-short.balanceCents)}. Erfassen Sie zuerst den Eingang der Kaution oder nehmen Sie ihn in die Tabelle auf.`]
  }
  const payments = planned.flatMap((p) => (p.row.action === 'create' && p.payment ? [p.payment] : []))
  const [first] = payments.filter((p) => p.kind === 'rent' && p.amountCents > 0).map((p) => p.date.slice(0, 7)).sort(compareText)
  const remark = first === undefined || (stock.ledgerStart !== null && compareText(stock.ledgerStart, first) <= 0) ? null
    : `Das Mietkonto des Objekts beginnt mit der ersten erfassten Miete, mit dieser Tabelle also im ${monthSpanText([first])}${stock.ledgerStart === null ? '' : ` statt im ${monthSpanText([stock.ledgerStart])}`}. Monate ab dann ohne Zahlung stehen als offen da, bei jedem Mieter. Lesen Sie deshalb die Zahlungen aller Mieter ein.`
  const sum = out.reduce((s, r) => s + (r.action === 'create' ? r.amountCents ?? 0 : 0), 0)
  return { header, headerLine, notices, columns, remark, problem: null, questions: questions(), rows: out, payments, deposits: deposits(), ...settled(out, decisions, sum) }
}

export const paymentImportToken = (plan: PaymentImportPlan): string => importToken(plan, [plan.payments, plan.deposits])
export const paymentDecisionsOf = (raw: unknown): PaymentImportDecisions | null => decisionsOf(raw, PAYMENT_IMPORT_COLUMNS)
