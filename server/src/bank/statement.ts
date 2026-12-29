// Gemeinsame Gestalt eingelesener Kontoauszüge (#188), gleich aus welchem Format: camt (XML,
// camt.ts) oder MT940 (Text, mt940.ts). Was hier steht, ist nur, was auf dem Konto steht; ein
// Umsatz ist keine Zahlung: Zur Zahlung im Mietkonto wird er erst durch eine bestätigte Zuordnung.

import crypto from 'node:crypto'
import { germanDate } from '../../../shared/law/register.ts'
import { andList } from '../../../shared/wording.ts'
import type { SkippedDay } from './model.ts'

export type BankBatch = {
  reference: string | null // Referenz der Sammelbuchung
  totalCents: number // Betrag der Sammelbuchung, mit Vorzeichen
  part: number // 1-basiert
  parts: number
}

export type BankEntry = {
  bookingDate: string // 'YYYY-MM-DD', Buchungstag in Deutschland
  valueDate: string | null // 'YYYY-MM-DD', Wertstellung
  amountCents: number // Eingang positiv, Ausgang negativ
  counterpartyName: string | null // die andere Seite der Zahlung, nie das eigene Konto
  counterpartyIban: string | null
  ultimatePartyName: string | null // abweichender Zahler bzw. Empfänger, etwa das Jobcenter für den Mieter
  purpose: string // Verwendungszweck, Leerraum zusammengezogen
  bankReference: string | null // Kennung der Bank, nicht zwingend eindeutig
  endToEndId: string | null // vom Zahler vergeben, oft „NOTPROVIDED“ oder je Monat gleich
  reversal: boolean // Storno bzw. Rücklastschrift
  // Der Buchungstag fehlte in der Datei (MT940 ohne MMTT in :61:) und ist die Wertstellung. Am
  // Wochenende und bei Gutschriften mit Valuta kann er vom echten Buchungstag abweichen; der Import
  // gleicht solche Umsätze deshalb nur mit Rückfrage ab.
  bookingDateEstimated: boolean
  batch: BankBatch | null // gesetzt, wenn der Umsatz ein Posten einer zerlegten Sammelbuchung ist
  // Nur, wo eine Rückgabe seit #1512 eine andere Gegenseite nennt: die Gegenseite, unter der derselbe Umsatz vorher gelesen und
  // gespeichert wurde. Der Import erkennt ihn daran wieder (`former` in lines.ts), sonst stünde er nach dem Update doppelt da.
  formerParty?: { name: string | null; iban: string | null }
  // Fingerabdruck aus Buchungstag, Betrag, IBAN der Gegenseite und Verwendungszweck. Hängt nur an
  // der Buchung selbst, nicht an der Datei, dem Konto oder anderen Buchungen. Ob ein Umsatz schon
  // bekannt ist, entscheidet der Import gegen den Bestand, nicht der Leser (siehe camt.ts).
  fingerprint: string
}

export type BankStatement = {
  format: 'camt.052' | 'camt.053' | 'camt.054' | 'mt940' | 'csv'
  statementId: string | null
  page?: number // Seite des Auszugs, wo die Datei sie eigens nennt (camt); MT940 schreibt sie in die Auszugsnummer („6/2“)
  accountIban: string | null
  accountOtherId: string | null // Kontokennung ohne IBAN (camt `Othr/Id`, MT940 `BLZ/Konto`)
  createdAt: string | null
  fromDate: string | null
  // Beginnt der Zeitraum mit dem ganzen ersten Tag? Ein Bericht über die Umsätze seit dem letzten Abruf (camt.052) kann
  // mitten am Tag beginnen; sein erster Tag ist dann nicht vollständig. Ohne Uhrzeit gilt der ganze Tag.
  fromWholeDay: boolean
  toDate: string | null
  // Nur bei camt.053 ohne Anfangs- oder ohne Endsaldo: Das ist eine Seite, nicht der ganze Auszug (#1324). Mit den Salden der
  // Seite, wo die Zwischensalden sie belegen; am Import stehen sie nicht, die Salden unten bleiben die des Auszugs.
  partial?: { opening: number | null; closing: number | null }
  // Anfangs- und Endsaldo, soweit der Auszug sie nennt. Anfang + Summe der Umsätze = Ende ist die
  // Probe darauf, dass kein Umsatz fehlt oder falsch gelesen wurde.
  openingBalanceCents: number | null
  closingBalanceCents: number | null
  entries: BankEntry[]
  file?: string // Name im ZIP-Archiv
  again?: boolean // Byte für Byte dieselbe Datei steht weiter vorn im ZIP
  balanceUnsure?: true // CSV (#1018): Der Saldo je Zeile geht in beiden Zeilenfolgen auf, mit verschiedenen Salden davor
  // CSV (#1018): Tage der Datei, die der Leser ausgelassen hat
  skippedDays?: SkippedDay[]
  // Buchungen in fremder Währung ohne sicheren Eurobetrag (#1387): nicht in `entries`. Ihr Anteil steckt in den Salden der Bank;
  // damit niemand sie für die Salden der gelesenen Umsätze hält, stehen diese dann in `heldBalances` und oben `null`.
  foreign?: ForeignBooking[]
  heldBalances?: { opening: number | null; closing: number | null }
  refused?: true // Warum die Saldenprobe scheitert, ist schon gesagt
}

// `amount` ohne Vorzeichen, wie er dasteht; `currency`: 'USD'
export type ForeignBooking = { date: string; outgoing: boolean; amount: string; currency: string }

export type BankProblem = {
  where: string // z. B. „auszug.xml, Auszug 2025-03, Umsatz 4“
  message: string
  level?: 'warning' // hält das Einlesen nicht auf
  of?: BankStatement // Buchung in fremder Währung (#1387): der Auszug, dessen übrige Umsätze gelten
}

export type BankReadResult = {
  statements: BankStatement[]
  problems: BankProblem[]
  pendingSkipped: number // vorgemerkte Umsätze, bewusst nicht gelesen
}

// **Der Fingerabdruck ist nicht eindeutig, und das ist gewollt.** Zwei Überweisungen eines Mieters
// am selben Tag mit gleichem Betrag und Zweck sind zwei Zahlungen und haben denselben
// Fingerabdruck; ebenso zwei Buchungen, die sich erst hinter den ersten PURPOSE_KEY_LENGTH Zeichen
// des Zwecks unterscheiden. Der Import gleicht deshalb **nach Anzahl** ab (ein Fingerabdruck,
// zweimal in der Datei und einmal im Bestand, ist einmal neu), und wo Bankreferenz oder
// Endkennung auf beiden Seiten stehen, trennen sie. Als Menge geprüft, verschwände die zweite
// Zahlung still.
//
// Der Name gehört nicht in den Fingerabdruck, weil Banken ihn zwischen camt.052 und camt.053
// verschieden kürzen; die Endkennung des Zahlers auch nicht, denn viele schicken jeden Monat
// dieselbe; und die Referenz der Bank nicht, weil camt.052 sie oft nicht trägt.
//
// Vom Verwendungszweck zählt nur ein genormter Anfang: Buchstaben und Ziffern, klein, die ersten
// PURPOSE_KEY_LENGTH. camt kürzt den Zweck auf 140 Zeichen (ein Ustrd-Feld), MT940 führt ihn in bis
// zu 14 Unterfeldern zu 27 Zeichen voll, und ob an einer Unterfeldgrenze ein Leerzeichen steht, ist nur eine Annahme
// (mt940.ts, joinSubfields). Der volle Zweck ergäbe für dieselbe Buchung zwei Fingerabdrücke.
const PURPOSE_KEY_LENGTH = 100

// Umlaute werden umgeschrieben (ä → ae, ß → ss) und Akzente entfernt, bevor gefiltert wird: MT940
// im SWIFT-Zeichensatz schreibt „Maerz“ oder lässt die Zeichen weg, camt schreibt „März“.
// Die Normierung gehört zum gespeicherten Fingerabdruck; wer sie ändert, entwertet alle
// gespeicherten. Deshalb trägt sie eine Fassung (FINGERPRINT_VERSION), die der Import mitspeichert.
// Auch die Lesart der Gegenseite geht in den gespeicherten Fingerabdruck ein (Beispiel: MT940 liest „IBAN+“ bei Eingängen, #769).
// 2 (#1324): Die Normierung ist die von 1, aber jeder Tag kommt aus genau einem Auszug der Datei. Nach doppelten Umsätzen sucht
// duplicates.ts nur in Importen davor.
// 3 (#1512): Eine Rückgabe nennt den Mieter, auch wenn die Bank die Seite des Vermieters nicht ganz nennt. Nur Umsätze aus Importen
// davor vergleicht lines.ts auch unter der früheren Gegenseite.
export const FINGERPRINT_VERSION = 3
export const SINGLE_SOURCE_VERSION = 2
export const RETURN_PARTY_VERSION = 3

export function purposeKey(purpose: string): string {
  return purpose.toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '').slice(0, PURPOSE_KEY_LENGTH)
}

export function fingerprintOf(e: Pick<BankEntry, 'bookingDate' | 'amountCents' | 'counterpartyIban' | 'purpose'>): string {
  const source = [e.bookingDate, e.amountCents, e.counterpartyIban ?? '', purposeKey(e.purpose)].join('|')
  return crypto.createHash('sha256').update(source, 'utf8').digest('hex')
}

// '850.00' bzw. '850,00' → 85000, '850' und '850,' → 85000. Mehr als zwei Nachkommastellen nur,
// wenn sie Null sind; gerundet wird nicht.
export function decimalToCents(raw: string, separator: '.' | ','): number | null {
  // Nullen hinter dem Cent im Ausdruck selbst: `/0+$/` lief über „1.000…0001“ quadratisch (#1247)
  const re = separator === '.' ? /^(\d+)(?:\.(\d{0,2})0*)?$/ : /^(\d+)(?:,(\d{0,2})0*)?$/
  const m = re.exec(raw.trim())
  if (!m) return null
  const fraction = m[2] ?? ''
  const cents = Number(m[1]) * 100 + Number(fraction.padEnd(2, '0'))
  return Number.isSafeInteger(cents) ? cents : null
}

export const squash = (s: string) => s.replace(/\s+/g, ' ').trim()

export const normalizeIban = (s: string) => s.replace(/\s+/g, '').toUpperCase()

export const problemOnly = (where: string, message: string): BankReadResult =>
  ({ statements: [], problems: [{ where, message }], pendingSkipped: 0 })

// Anfangssaldo + Umsätze = Endsaldo. Weicht es ab, fehlt ein Umsatz oder ist falsch gelesen; der
// Auszug wird trotzdem geliefert, aber mit Befund, damit der Import ihn nicht still übernimmt.
export function checkBalance(statement: BankStatement, where: string, problems: BankProblem[]): void {
  const { openingBalanceCents: opening, closingBalanceCents: closing } = statement
  if (opening === null || closing === null || statement.refused) return
  const sum = statement.entries.reduce((a, e) => a + e.amountCents, 0)
  if (opening + sum !== closing) {
    problems.push({ where, message: `Anfangssaldo und Umsätze ergeben nicht den Endsaldo (Abweichung ${((opening + sum - closing) / 100).toFixed(2)} €); ein Umsatz fehlt oder ist nicht lesbar.` })
  }
}

// ---------- fremde Währung (#1387) ----------

const plainAmount = (raw: string): string => {
  const m = /^(\d+)(?:[.,](\d*))?$/.exec(raw.trim())
  return m ? `${BigInt(m[1] ?? '0').toLocaleString('de-DE')},${(m[2] ?? '').replace(/0+$/, '').padEnd(2, '0')}` : clip(raw, 40)
}
const foreignText = (f: ForeignBooking): string => `${f.outgoing ? 'Ausgang' : 'Eingang'} über ${plainAmount(f.amount)} ${f.currency} am ${germanDate(f.date)}`

export const BY_HAND = 'Zahlungen, die zur Vermietung gehören, erfassen Sie von Hand mit dem Betrag in Euro: Mieteingänge im Mietkonto mit „+ Zahlung anlegen“, Ausgaben auf der Seite „Kosten“.'
export const foreignAccountText = (currency: string): string => `Das Konto wird in ${currency} geführt. Mietfuchs führt nur Euro und liest es nicht ein. ${BY_HAND}`

// Steht davor, solange von den übrigen Umsätzen noch etwas einzulesen ist
export const OTHERS_READ = 'Die übrigen Umsätze werden eingelesen. '

// `restCents`: was laut Salden auf diese Buchungen entfällt. Nur daran fällt auf, dass außer ihnen noch ein Umsatz fehlt.
export function foreignMessage(list: readonly ForeignBooking[], restCents: number | null = null): string {
  const one = list.length === 1
  const rest = restCents === null ? '' : ` Laut den Salden des Auszugs ${one ? 'ist das' : 'sind das zusammen'} ein ${restCents < 0 ? 'Ausgang' : 'Eingang'} von ${(Math.abs(restCents) / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €. Passt das nicht zu ${one ? 'dieser Buchung' : 'diesen Buchungen'}, fehlt im Auszug noch ein anderer Umsatz.`
  return `Nicht eingelesen ${one ? 'wird eine Buchung' : `werden ${list.length} Buchungen`} in fremder Währung, denn Mietfuchs führt nur Euro: ${andList(list.map(foreignText))}. Welcher Betrag in Euro gebucht ist, geht aus der Datei nicht sicher hervor.${rest || ` Ein Auszug mit Anfangs- und Endsaldo (MT940 oder camt.053) kann ${one ? 'sie' : 'die Buchungen'} noch in Euro bringen.`} Was zu tun ist, steht nach dem Einlesen in der Karte „Konten“.`
}

// Eine gelesene Buchung; `foreign` bei fremder Währung, dann ist `entries` ihre Lesart in Euro oder leer
export type ReadBooking = { entries: BankEntry[]; foreign?: ForeignBooking }

// Trägt die Buchungen in den Auszug ein. Ein Eurobetrag zu einer fremden Währung gilt nur, wenn die Salden ihn bestätigen: Er kann
// vor dem Entgelt der Bank stehen. Sonst bleiben alle fremden draußen und werden genannt; der Auszug gilt trotzdem, wenn die Lücke in
// den Salden von ihnen stammen kann. Stehen Ein- und Ausgänge darunter, passt jede Lücke zu ihnen, und ein fehlender Umsatz fiele
// nicht auf. Dann, bei falscher Richtung und wenn ein weiterer Umsatz unlesbar ist (`dropped`), bleiben die Salden stehen, und die
// Saldenprobe lehnt den Auszug ab wie bisher.
export function addBookings(statement: BankStatement, bookings: readonly ReadBooking[], opts: { dropped: boolean; balanced: boolean }, where: string, problems: BankProblem[]): void {
  const { openingBalanceCents: opening, closingBalanceCents: closing } = statement
  const expected = opts.balanced && opening !== null && closing !== null ? closing - opening : null
  const net = (list: readonly ReadBooking[]): number => list.reduce((sum, b) => sum + b.entries.reduce((a, e) => a + e.amountCents, 0), 0)
  const foreign = bookings.flatMap((b) => b.foreign ?? [])
  if (foreign.length === 0 || (expected !== null && bookings.every((b) => b.entries.length > 0) && net(bookings) === expected)) {
    statement.entries.push(...bookings.flatMap((b) => b.entries))
    return
  }
  const kept = bookings.filter((b) => !b.foreign)
  statement.entries.push(...kept.flatMap((b) => b.entries))
  const rest = expected === null ? null : expected - net(kept)
  if (rest !== null && rest !== 0 && (opts.dropped || !foreign.every((f) => f.outgoing === rest < 0))) {
    const both = new Set(foreign.map((f) => f.outgoing)).size > 1
    const why = both ? 'Er enthält Ein- und Ausgänge in fremder Währung, und die Salden zeigen dann nicht, ob noch ein anderer Umsatz fehlt.'
      : `Außer ${foreign.length === 1 ? 'der Buchung' : 'den Buchungen'} in fremder Währung fehlt nach den Salden noch ein anderer Umsatz.`
    problems.push({ where, message: `Dieser Auszug wird nicht übernommen: ${why} In fremder Währung: ${andList(foreign.map(foreignText))}. Laden Sie den Auszug, wenn möglich, für einen kürzeren Zeitraum oder im Format MT940 herunter; dort stehen alle Beträge in Euro.` })
    statement.refused = true
    return
  }
  problems.push({ where, message: foreignMessage(foreign, rest === 0 ? null : rest), level: 'warning', of: statement })
  statement.foreign = foreign
  if (rest === null || rest === 0) return
  statement.heldBalances = { opening, closing }
  statement.openingBalanceCents = null
  statement.closingBalanceCents = null
}

// Höchstlängen der Textfelder, angelehnt an camt: ein Name hat dort höchstens 140 Zeichen, eine
// Referenz und eine Kontokennung 35 bzw. 34, eine IBAN 34. Der Verwendungszweck darf aus mehreren
// Zeilen zu 140 Zeichen bestehen (MT940: 14 Unterfelder zu 27); 1.000 Zeichen fassen jeden echten.
// Was darüber liegt, steht nicht in einem Kontoauszug, sondern in einer Datei, die Speicher,
// Datenbank und Oberfläche mit Text füllen soll. Gekürzt wird erst nach dem Fingerabdruck, der
// deshalb immer die ungekürzte Buchung beschreibt (er nimmt vom Zweck ohnehin nur den Anfang).
export const TEXT_LIMITS = { purpose: 1000, name: 140, reference: 35, iban: 34 } as const

// Kürzt auf höchstens `max` UTF-16-Einheiten, ohne ein Zeichen außerhalb der BMP zu zerteilen.
export function clip(s: string, max: number): string {
  if (s.length <= max) return s
  const cut = s.slice(0, max)
  return /[\uD800-\uDBFF]$/.test(cut) ? cut.slice(0, -1) : cut
}

export const clipOrNull = (s: string | null, max: number): string | null => (s === null ? null : clip(s, max))

// Eine IBAN wird nie gekürzt: Ihre ersten 34 Zeichen sähen aus wie eine IBAN und wären doch keine.
// Länger als 34 Zeichen ist keine, sie fehlt dann.
export const ibanOrNull = (s: string | null): string | null => (s !== null && s.length > TEXT_LIMITS.iban ? null : s)

// Ein Umsatz mit gekürzten Textfeldern. Der Fingerabdruck bleibt, wie er ist.
export function clipEntry(e: BankEntry): BankEntry {
  return {
    ...e,
    purpose: clip(e.purpose, TEXT_LIMITS.purpose),
    counterpartyName: clipOrNull(e.counterpartyName, TEXT_LIMITS.name),
    counterpartyIban: ibanOrNull(e.counterpartyIban),
    ultimatePartyName: clipOrNull(e.ultimatePartyName, TEXT_LIMITS.name),
    bankReference: clipOrNull(e.bankReference, TEXT_LIMITS.reference),
    endToEndId: clipOrNull(e.endToEndId, TEXT_LIMITS.reference),
    batch: e.batch && { ...e.batch, reference: clipOrNull(e.batch.reference, TEXT_LIMITS.reference) },
    ...(e.formerParty ? { formerParty: { name: clipOrNull(e.formerParty.name, TEXT_LIMITS.name), iban: ibanOrNull(e.formerParty.iban) } } : {}),
  }
}

// Der Tag, an dem die Bank den Auszug erstellt hat, nach ihrer Ortszeit, wie er dasteht; sonst leer
export const createdOn = (s: BankStatement): string => (s.createdAt && /^\d{4}-\d{2}-\d{2}/.test(s.createdAt) ? s.createdAt.slice(0, 10) : '')
