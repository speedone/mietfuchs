// Was das Mietkonto über Stand, Übertrag und offene Teile sagt (#70, #133, #281).
//
// Die Entscheidungslogik steht hier ohne DOM, damit sie prüfbar bleibt (ledgerView.test.ts).
// Sie stand zuerst als Bedingung in der Seite, und die Durchsicht hat genau dort zwei Aussagen
// gefunden, die nicht stimmten. Eine ungeprüfte Bedingung in einer Komponente ist keine
// Formalie, sondern die Stelle, an der so etwas sitzt.

import { localDay } from '../../shared/today.ts'
import { monthSpanText } from '../../shared/heatingPeriod.ts'
import type { FederalState, NotDemandable, RentDueInfo, RentGapInfo, RentLedger, RentLedgerCarried, RentLedgerCredit, RentLedgerRow, RentMonth } from './types'
import { stateName, weekdayOf } from '../../shared/holidays.ts'
import { germanDate } from '../../shared/law/register.ts'
import { dayAfter } from '../../shared/time/day.ts'
import { bgbRentDueAtStart } from '../../shared/law/bgb-betrkv.ts'
import { rentPaidOn } from '../../shared/rentDue.ts'
import { rentMissingIn, rentRecorded, type RecordedPayment } from '../../shared/rentRecorded.ts'
import { MONTH_NAMES } from './monthText'
import { andList } from '../../shared/wording.ts'
import { fmtDate, fmtEuro } from './api'

// **Übertrag und Stand zum Jahresende (#281).** Das Mietkonto rechnet ab Beginn des Mietverhältnisses und verteilt
// Zahlungen nach § 366 BGB (server/src/rentAllocation.ts): der Monat laut Verwendungszweck, sonst zuerst die offenen
// Vorauszahlungen, dann Kaltmiete und Pauschale, je die ältesten zuerst (BGH VIII ZR 84/17 Rn. 56/57). Ein Rückstand
// aus dem Vorjahr steht deshalb im Januar noch da, und eine im Januar eingegangene Dezembermiete deckt den Dezember
// („bezahlt am …“). Der frühere Hinweis zum offenen Dezember (#70) beschrieb die Verteilung je Jahr und ist entfallen.
//
// Der Stand einer Zeile (#133, zweite Browserabnahme): Ein Rückstand ist nur, was fällig und einforderbar ist
// (`arrearsCents`, über alle Jahre ab Beginn). Nicht mehr einzeln einforderbare Vorauszahlungen (Abrechnungsreife,
// E5) sind kein Rückstand, sondern „über die Abrechnung“. Sonst entscheidet der Endsaldo zum 31.12.: positiv
// vorausbezahlt, negativ sind es die künftigen Monate („bisher bezahlt“), sonst ausgeglichen.
//
// Mit der Fälligkeit am Mietverhältnis (#334) zwei weitere: `dueAwaiting` „fällig seit {Datum}“, wenn ein Monat fällig,
// sein Eingang aber noch erwartet ist (neutral, kein Rückstand); `nothingDue` „noch nichts fällig“, wenn im Jahr bisher
// kein Monat fällig war. „bisher bezahlt“ nur, wenn mindestens ein Monat fällig war und gedeckt ist. `asOf` ist der
// Stichtag des Servers (`RentLedger.asOf`).
// `elsewhere` (#1119): nichts offen, aber Monate des Jahres führt ein anderes Programm; „vollständig bezahlt“ wäre geraten.
// `transferred` (#1161): Das Objekt ist verkauft oder übertragen, und im ganzen Jahr steht hier keine Miete mehr.
// `deferred` (#1599): Ein fälliger Monat ist, soweit er offen ist, ganz gestundet (Ratenvereinbarung). Fällig ist dann erst die
// Rate, nicht seit dem ursprünglichen Tag; „bisher bezahlt“ wäre ebenso falsch. Ein Monat aus einem Vorjahr zählt mit.
// `rentUnknown` (#1288, #1295): Für Monate fehlt die Miete; was darüber gezahlt ist, ist kein Guthaben.
export type RowStanding = { kind: 'elsewhere' | 'rentUnknown' | 'transferred' | 'arrears' | 'credit' | 'paidSoFar' | 'paid' | 'viaSettlement' | 'dueAwaiting' | 'deferred' | 'nothingDue', cents: number, since?: string }

// Ob ein Monat zum Stichtag fällig war: mit Auskunft des Servers ab dem Fälligkeitstag, sonst nach dem Status.
const wasDue = (mo: RentMonth, asOf: string | undefined): boolean =>
  mo.sollCents > 0 && mo.status !== 'notRecorded' && (mo.dueOn !== undefined && asOf !== undefined ? mo.dueOn <= asOf : mo.status !== 'notDue')

const deferredWholly = (mo: RentMonth): boolean => (mo.deferredCents ?? 0) > 0 && (mo.deferredCents ?? 0) >= mo.sollCents - mo.paidCents

export function rowStanding(row: RentLedgerRow, asOf?: string): RowStanding {
  if (row.arrearsCents > 0) return { kind: 'arrears', cents: row.arrearsCents }
  if (row.notDemandableCents > 0) return { kind: 'viaSettlement', cents: row.notDemandableCents }
  const awaiting = asOf === undefined ? undefined : row.months.find((mo) => mo.status === 'notDue' && mo.sollCents > 0 && mo.dueOn !== undefined && mo.dueOn <= asOf && !deferredWholly(mo))
  if (awaiting?.dueOn) return { kind: 'dueAwaiting', cents: awaiting.sollCents - awaiting.paidCents - (awaiting.deferredCents ?? 0), since: awaiting.dueOn }
  const deferred = row.months.filter((mo) => mo.status === 'notDue' && deferredWholly(mo) && wasDue(mo, asOf)).reduce((a, mo) => a + (mo.deferredCents ?? 0), row.deferredEarlierCents ?? 0)
  if (deferred > 0) return { kind: 'deferred', cents: deferred }
  if (row.rentElsewhere && row.closingBalanceCents === 0) return { kind: 'elsewhere', cents: 0 }
  if (withoutRentAfterTransfer(row) && row.closingBalanceCents === 0) return { kind: 'transferred', cents: 0 }
  if (row.rentUnknown) return { kind: 'rentUnknown', cents: 0 }
  if (row.closingBalanceCents > 0) return { kind: 'credit', cents: row.closingBalanceCents }
  if (row.closingBalanceCents < 0) {
    if (!row.months.some((mo) => wasDue(mo, asOf)) && row.openingBalanceCents >= 0) return { kind: 'nothingDue', cents: 0 }
    return { kind: 'paidSoFar', cents: -row.closingBalanceCents }
  }
  return { kind: 'paid', cents: 0 }
}

// ---------- Mieteinzug in einem anderen Programm (#1119) ----------
// Das Soll der Monate, die das Mietkonto führt oder führen könnte: ohne die des anderen Programms. Sonst stünde „Soll
// 12.000, eingegangen 6.000, Stand 0“ nebeneinander.
export const ownSollCents = (row: Pick<RentLedgerRow, 'sollYearCents' | 'rentElsewhere'>): number => row.sollYearCents - (row.rentElsewhere?.sollCents ?? 0)
// Ob das andere Programm alles führt, was dieses Jahr betrifft. Nicht, solange hier noch etwas steht: Eine im Dezember
// gezahlte Januarmiete ist Übertrag und Soll des Jahres, auch wenn das andere Programm ab Januar gilt.
export const fullyElsewhere = (row: RentLedgerRow): boolean => row.rentElsewhere !== undefined && row.sollYearCents > 0 && ownSollCents(row) === 0
  && row.paidYearCents === 0 && row.arrearsCents === 0 && row.openingBalanceCents === 0 && row.closingBalanceCents === 0
// Ob ein Monat des Jahres im anderen Programm steht
export const isElsewhereMonth = (row: Pick<RentLedgerRow, 'rentElsewhere'>, year: number, month: number): boolean =>
  row.rentElsewhere !== undefined && (row.rentElsewhere.from === null || `${year}-${String(month).padStart(2, '0')}` >= row.rentElsewhere.from)
export function rentElsewhereText(row: Pick<RentLedgerRow, 'rentElsewhere'> & Partial<Pick<RentLedgerRow, 'sollYearCents'>>, year: number): string | null {
  const from = row.rentElsewhere?.from
  if (from === undefined) return null
  if (from === null || from <= `${year}-01`) {
    const own = row.sollYearCents === undefined ? 0 : ownSollCents({ sollYearCents: row.sollYearCents, rentElsewhere: row.rentElsewhere })
    return `Die Mieten führen Sie in einem anderen Programm.${own > 0 ? ` Hier stehen nur die ${fmtEuro(own)} Soll der Monate, die in diesem Mietkonto schon gezahlt sind.` : ''}`
  }
  return `Die Mieten ab ${monthSpanText([from])} führen Sie in einem anderen Programm. Bis dahin gilt dieses Mietkonto.`
}
// ---------- Verkauftes oder übertragenes Objekt (#1161) ----------
// Ab `rentTransfer.from` gebührt die Miete dem Erwerber; das Soll dieser Monate ist nur, was trotzdem hier einging.
// Ein Jahr ganz danach ohne Eingang hat deshalb kein Soll; das ist keine fehlende Kaltmiete.
export const withoutRentAfterTransfer = (row: Pick<RentLedgerRow, 'rentTransfer' | 'sollYearCents'>): boolean => row.rentTransfer?.whole === true && row.sollYearCents === 0
export const isAfterTransfer = (row: Pick<RentLedgerRow, 'rentTransfer'>, year: number, month: number): boolean =>
  row.rentTransfer !== undefined && `${year}-${String(month).padStart(2, '0')}` >= row.rentTransfer.from
// Der Satz je Objekt für die Berichte (#1145); `names` leer bei nur einem Objekt. Den Tag nennt der Satz zum Archiv.
export const rentTransferNote = (names: readonly string[]): string =>
  `Verkauft oder übertragen${names.length > 0 ? `: ${andList(names)}` : ''}. Miete nach dem Übergang gebührt dem Erwerber und steht nicht als offen da.`
export function rentTransferText(row: Pick<RentLedgerRow, 'rentTransfer'>): string | null {
  const t = row.rentTransfer
  if (t === undefined) return null
  const older = t.olderCents ?? 0
  return `Ab ${monthSpanText([t.from])} gebührt die Miete dem Erwerber des Objekts. Für diese Monate steht hier nichts offen, nur Miete, die noch bei Ihnen eingegangen ist.${older > 0
    ? ` ${fmtEuro(older)} aus Zahlungen ab ${monthSpanText([t.from])} haben ältere offene Monate getilgt. War das Geld für einen Monat nach dem Übergang, tragen Sie ihn bei der Zahlung unter „Für Monat“ ein, dann bleibt der Rückstand offen.` : ''}`
}

// Im Jahr gezahlt, aber keinem Monat zugeordnet: Was der Mieter dort schuldet, führt das andere Programm.
export function rentUnclaimedText(row: Pick<RentLedgerRow, 'rentElsewhere' | 'rentTransfer'>): string | null {
  const late = row.rentTransfer?.unclaimedCents ?? 0
  if (late > 0) return `${fmtEuro(late)} aus Zahlungen dieses Jahres sind keinem Monat zugeordnet, denn die Mieten nach dem Übergang gebühren dem Erwerber. Sie zählen hier nicht als Guthaben; klären Sie, wem das Geld zusteht.`
  const cents = row.rentElsewhere?.unclaimedCents ?? 0
  return cents > 0 ? `${fmtEuro(cents)} aus Zahlungen dieses Jahres sind keinem Monat zugeordnet, denn das Soll dieser Zeit führt das andere Programm. Sie zählen hier nicht als Guthaben.` : null
}

// Für den Mieter (Stand je Mieter, gedruckter Auszug): neutral, denn wem er zahlt, sagt Mietfuchs ihm nicht.
// `null` ohne Übergang. Eine Miete, die danach noch einging, steht in der Übersicht; dann fehlen nur die übrigen.
export function transferredText(row: Pick<RentLedgerRow, 'rentTransfer' | 'months'>, year: number): string | null {
  if (row.rentTransfer === undefined) return null
  const from = monthSpanText([row.rentTransfer.from])
  return row.months.some((m) => isAfterTransfer(row, year, m.month) && m.sollCents > 0)
    ? `Von den Mieten ab ${from} stehen hier nur die, die eingegangen sind.`
    : `Die Mieten ab ${from} führt diese Übersicht nicht auf.`
}
export const unclaimedText = (cents: number, year: number): string => `${fmtEuro(cents)} aus Zahlungen des Jahres ${year} sind keinem Monat zugeordnet.`

// `told`: Dass keine Miete erfasst ist, steht schon davor (`rentMissingText`); dann bleibt die Frage.
// Der Weg zum Häkchen am Objekt: nur, wenn etwas offen steht und entweder noch nie eine Miete erfasst ist oder seit drei
// Monaten bei keinem laufenden Mietverhältnis. Zahlt einer von mehreren nicht, ist es ein gewöhnlicher Rückstand, und
// es kommt kein Satz; bei nur einem Mieter lässt sich das nicht unterscheiden, deshalb fragt er.
const OFFER_MONTHS = 3
export function rentElsewhereOffer(
  elsewhere: boolean, openCents: number, payments: readonly { tenancyId: string; date: string; kind: string; amountCents: number; fromDeposit?: boolean }[],
  tenancies: readonly { id: string; start: string; end: string | null }[], today: string, told = false,
): string | null {
  if (elsewhere || openCents <= 0) return null
  const rent = payments.filter((p) => p.kind === 'rent' && p.amountCents > 0 && p.fromDeposit !== true)
  if (rent.length === 0) return `${told ? '' : 'In diesem Objekt ist noch keine Miete erfasst. '}Ziehen Sie die Mieten in einem anderen Programm ein?`
  const day = new Date(`${today}T00:00:00Z`)
  const since = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth() - OFFER_MONTHS, day.getUTCDate())).toISOString().slice(0, 10)
  const running = new Set(tenancies.filter((t) => t.end === null || t.end >= today).filter((t) => t.start <= today).map((t) => t.id))
  if (!tenancies.some((t) => running.has(t.id) && t.start <= since) || rent.some((p) => running.has(p.tenancyId) && p.date > since)) return null
  return `${told ? '' : 'Seit mindestens drei Monaten ist in diesem Objekt keine Miete erfasst. '}Ziehen Sie die Mieten jetzt in einem anderen Programm ein?`
}

// #1293: vor den Zahlen des Mietkontos, wenn für das gezeigte Jahr Miete im Rückstand, aber keine Zahlung erfasst ist
export function rentMissingText(ledger: Pick<RentLedger, 'year' | 'rows'>, payments: readonly RecordedPayment[], today: string): string | null {
  if (!rentMissingIn(ledger, payments)) return null
  const head = rentRecorded(payments) ? `Im Jahr ${ledger.year} ist in diesem Objekt ${ledger.year >= Number(today.slice(0, 4)) ? 'noch ' : ''}keine Mietzahlung erfasst` : 'In diesem Objekt ist noch keine Miete erfasst'
  return `${head}. Als Rückstand stehen hier deshalb auch alle fälligen Mieten dieses Jahres.`
}

// „Übertrag aus {Y−1}“ oben in der Karte, oder `null` bei 0.
export function carryText(row: Pick<RentLedgerRow, 'openingBalanceCents' | 'rentUnknown'>, year: number): string | null {
  const c = row.openingBalanceCents
  if (c === 0 || (c > 0 && row.rentUnknown)) return null
  return `Übertrag aus ${year - 1}: ${c < 0 ? `Rückstand ${fmtEuro(-c)}` : `vorausbezahlt ${fmtEuro(c)}`}`
}

// Geführt ab (#281): Liegt der Beginn des Kontos nach dem Mietbeginn (erste erfasste Mietzahlung), sagt eine gedämpfte
// Zeile, dass frühere Monate nicht erfasst und deshalb weder Soll noch offen sind.
// Lag die erste erfasste Zahlung in den letzten Tagen des Vormonats (`ledgerStartPaidOn`), nennt die Zeile sie als Miete des
// ersten geführten Monats (Dauerauftrag zum Monatsende). Ist der Beginn ein Monat laut Verwendungszweck (`ledgerStartNamed`:
// ein Monat davor, #911, oder der genannte Folgemonat beim Dauerauftrag, #913), sagt sie das statt „erste erfasste
// Mietzahlung“ und nennt das Datum der Zahlung, wenn es bekannt ist (#913).
export function ledgerStartText(row: Pick<RentLedgerRow, 'ledgerStart' | 'ledgerStartPaidOn' | 'ledgerStartNamed' | 'ledgerStartOffset' | 'ledgerStartObjectPaidOn'>): string | null {
  if (!row.ledgerStart) return null
  const month = MONTH_NAMES[Number(row.ledgerStart.slice(5, 7)) - 1] ?? row.ledgerStart.slice(5, 7)
  const paidOn = row.ledgerStartPaidOn
  const head = `Mietkonto geführt ab ${month} ${row.ledgerStart.slice(0, 4)}`
  // #915: ein Monat ohne Zahlung, dessen Miete ganz mit der Vergütung für Hauswarttätigkeiten verrechnet ist.
  if (row.ledgerStartOffset) return `${head}: Ab diesem Monat ist die Miete ganz mit der Vergütung für Hauswarttätigkeiten verrechnet; frühere Monate sind nicht erfasst.`
  // #925: Die erste Zahlung im Objekt kam von einem anderen Mieter per Dauerauftrag zum Monatsende für diesen Monat.
  if (row.ledgerStartObjectPaidOn) return `${head}: Die erste erfasste Mietzahlung im Objekt vom ${row.ledgerStartObjectPaidOn.split('-').reverse().join('.')} gilt als Miete für ${month}; frühere Monate sind nicht erfasst.`
  if (row.ledgerStartNamed) {
    const payment = paidOn ? `Die erste erfasste Mietzahlung vom ${paidOn.split('-').reverse().join('.')}` : 'Eine erfasste Mietzahlung'
    return `${head}: ${payment} nennt diesen Monat im Verwendungszweck; frühere Monate sind nicht erfasst.`
  }
  if (paidOn) {
    return `${head}: Die erste erfasste Mietzahlung vom ${paidOn.split('-').reverse().join('.')} gilt als Miete für ${month}; frühere Monate sind nicht erfasst. Ist sie die Miete ihres eigenen Monats, tragen Sie diesen Monat an der Zahlung als Monat laut Verwendungszweck ein.`
  }
  return `${head} (erste erfasste Mietzahlung); frühere Monate sind nicht erfasst.`
}

// #1288, #1295: warum kein Stand dasteht; „nicht durchgehend“ auch, wenn nur ein Teil der Zeit fehlt
export const RENT_UNKNOWN_STATUS = 'Kaltmiete nicht durchgehend hinterlegt'
export const RENT_UNKNOWN_TEXT = 'Die Kaltmiete ist nicht für die ganze Mietzeit hinterlegt. Ob mehr Miete gezahlt ist als vereinbart, lässt sich deshalb nicht sagen.'
// Neben einem Rückstand (#1297) geht es nicht um zu viel Gezahltes, sondern darum, ob der Rückstand stimmt
export const rentUnknownText = (arrearsCents: number): string =>
  arrearsCents > 0 ? 'Die Kaltmiete ist nicht für die ganze Mietzeit hinterlegt. Der Rückstand ist deshalb unsicher.' : RENT_UNKNOWN_TEXT

// ---------- Möglicher Mehrbetrag, weil Kaltmiete fehlt (#1297) ----------
// „2024“, „2023 bis 2024“ oder „Januar 2024 bis März 2025“
export function gapSpanText({ from, to }: Pick<RentGapInfo, 'from' | 'to'>): string {
  const [a, b] = [from.slice(0, 4), to.slice(0, 4)]
  return from.endsWith('-01') && to.endsWith('-12') ? (a === b ? a : `${a} bis ${b}`) : monthSpanText([from, to])
}
const RENT_WAY = 'Stammdaten → Mietverhältnis bearbeiten, ohne vereinbarte Kaltmiete mit 0 €.'
// „können“ und „etwa“: Es kann auch alles gezahlt sein, und es kann mehr sein, denn die fehlende Kaltmiete selbst fehlt in der Rechnung. Der Betrag steht deshalb in keiner Summe und nie im Brief an den Mieter.
export const possiblyMoreText = (g: RentGapInfo): string =>
  `Es können etwa ${fmtEuro(g.possiblyMoreCents)} mehr offen sein, weil für ${gapSpanText(g)} keine Kaltmiete eingetragen ist. Genau lässt es sich erst sagen, wenn Sie sie nachtragen: ${RENT_WAY}`
// Vor dem Druck einer Zahlungserinnerung oder des Blatts „Stand heute“, auch ohne bezifferten Mehrbetrag
export const reminderGapText = (g: RentGapInfo, sheet: 'letter' | 'standing' = 'letter'): string =>
  g.possiblyMoreCents > 0 ? `${possiblyMoreText(g)} ${sheet === 'letter' ? 'Der Brief fordert' : 'Das Blatt nennt'} nur den Rückstand laut Mietkonto.`
    : `Für ${gapSpanText(g)} ist keine Kaltmiete eingetragen. ${sheet === 'letter' ? 'Der Betrag im Brief' : 'Der Rückstand auf dem Blatt'} ist deshalb unsicher. Tragen Sie sie nach: ${RENT_WAY}`

// Ein Jahr ganz ohne Soll: Kaltmiete fehlt (`missing`) oder ist ausdrücklich mit 0 € hinterlegt (`zero`); sonst null
export const noRentOf = (row: RentLedgerRow): 'missing' | 'zero' | null =>
  row.sollYearCents !== 0 || withoutRentAfterTransfer(row) ? null : row.zeroRent && !row.rentUnknown ? 'zero' : 'missing'
// Nur für den Vermieter, nicht auf dem Blatt des Mieters
export const RENT_UNKNOWN_FIX = 'Sie ergänzen sie unter Stammdaten → Mietverhältnis bearbeiten. Ist keine Kaltmiete vereinbart, tragen Sie dort ab Mietbeginn 0 € ein.'

// Das Zeilenende: „Stand 31.12.{Y}“ (Endsaldo), darunter getrennt der Rückstand und der nicht mehr einzeln
// einforderbare Teil, jeweils nur, wenn nicht 0. `tone` wählt die Farbe (rot nur für einen Rückstand).
export type ClosingLine = { label: string, cents: number, tone: 'red' | 'green' | 'muted' }

export function closingLines(row: Pick<RentLedgerRow, 'rentUnknown' | 'closingBalanceCents' | 'arrearsCents' | 'notDemandableCents'>, year: number): ClosingLine[] {
  const c = row.closingBalanceCents
  const lines: ClosingLine[] = row.rentUnknown ? [] : [{ label: `Stand 31.12.${year}`, cents: c, tone: c < 0 ? (row.arrearsCents > 0 ? 'red' : 'muted') : 'green' }]
  if (row.arrearsCents !== 0) lines.push({ label: row.rentUnknown ? 'Rückstand' : 'davon Rückstand', cents: row.arrearsCents, tone: 'red' })
  if (row.notDemandableCents !== 0) lines.push({ label: row.rentUnknown ? 'Nicht mehr einzeln einforderbar' : 'davon nicht mehr einzeln einforderbar', cents: row.notDemandableCents, tone: 'muted' })
  return lines
}

// Was an einem teilweise bezahlten Monat offen ist, damit die Reihenfolge der Tilgung sichtbar wird
// („offen: Vorauszahlung 0,00 €, Kaltmiete 200,00 €“). Kaltmiete, Pauschale und Stellplatz sind eine Klasse.
export function openPartsText(mo: RentMonth): string | null {
  if (mo.status !== 'partial') return null
  // Der Stellplatz als eigener Posten (#829) gehört zur selben Klasse.
  const parts = [mo.baseRentCents > 0 && 'Kaltmiete', mo.flatRateCents > 0 && 'Pauschale', (mo.parkingRentCents ?? 0) > 0 && 'Stellplatz'].filter((x): x is string => typeof x === 'string')
  const rentLabel = parts.length === 0 ? 'Kaltmiete' : andList(parts)
  return `offen: Vorauszahlung ${fmtEuro(mo.openPrepaymentCents)}, ${rentLabel} ${fmtEuro(mo.openRentCents)}`
}

// #988: der Teil des Monats, den eine Ratenvereinbarung stundet; er zählt bis zur Rate nicht als Rückstand.
export const deferredText = (mo: Pick<RentMonth, 'deferredCents'>): string | null =>
  (mo.deferredCents ?? 0) > 0 ? `gestundet (Ratenvereinbarung) ${fmtEuro(mo.deferredCents ?? 0)}` : null

// #1093: Was die Kachel eines Monats unter dem Soll sichtbar nennt, in Worten und nicht nur als Farbe: gezahlt, offen
// (ohne den gestundeten Teil) und gestundet; zusammen ergeben sie das Soll. Nur Anzeige aus den Zahlen des Servers
// (`paidCents`, offene Teile, `deferredCents`), keine eigene Rechnung. Ohne Teilzahlung und ohne Stundung nichts, wie
// bisher; ebenso bei „bezahlt am“ (zum 31.12. offen, später gedeckt), dort sagt die Kachel das.
// Durchsicht C1: Die nicht mehr einzeln einforderbare Vorauszahlung (`notDemandableCents`) steht als „über die
// Abrechnung“ für sich; „offen“ nennt nur, was sich einzeln einfordern lässt. Gestundet geht vor (Stundung betrifft die
// Raten), über die Abrechnung höchstens der Rest.
export type TileAmount = { label: 'gezahlt' | 'offen' | 'über die Abrechnung' | 'gestundet', cents: number }

export function tileAmounts(mo: RentMonth): TileAmount[] {
  // #1119: ein Teil eines Monats, den sonst ein anderes Programm führt
  if (mo.status === 'notRecorded' && mo.paidCents > 0) return [{ label: 'gezahlt', cents: mo.paidCents }]
  if (mo.sollCents <= 0 || mo.status === 'paid' || mo.status === 'notRecorded' || mo.paidLaterOn) return []
  const open = mo.openPrepaymentCents + mo.openRentCents
  const deferred = Math.min(mo.deferredCents ?? 0, Math.max(open, 0))
  if (deferred <= 0 && (mo.paidCents <= 0 || open <= 0)) return []
  const viaSettlement = Math.min(mo.notDemandableCents ?? 0, Math.max(open - deferred, 0))
  const list: TileAmount[] = []
  if (mo.paidCents > 0) list.push({ label: 'gezahlt', cents: mo.paidCents })
  if (open - deferred - viaSettlement > 0) list.push({ label: 'offen', cents: open - deferred - viaSettlement })
  if (viaSettlement > 0) list.push({ label: 'über die Abrechnung', cents: viaSettlement })
  if (deferred > 0) list.push({ label: 'gestundet', cents: deferred })
  return list
}

export const tileAmountsText = (list: readonly TileAmount[]): string => list.map((x) => `${x.label} ${fmtEuro(x.cents)}`).join(', ')

// Ein noch nicht als Rückstand zählender Monat (gestrichelt), auf den schon etwas gezahlt ist: gelb gestrichelt, damit er
// sich von einem ganz offenen gestundeten Monat unterscheidet (Gelb heißt im Mietkonto „teilweise bezahlt“).
export const tilePaidPart = (mo: RentMonth): boolean =>
  mo.status === 'notDue' && mo.paidCents > 0 && tileAmounts(mo).length > 0

// Zum 31.12. offen, später gedeckt: ein kleiner Zusatz (nur Auskunft).
export function paidLaterText(mo: Pick<RentMonth, 'paidLaterOn'>): string | null {
  return mo.paidLaterOn ? `bezahlt am ${fmtDate(mo.paidLaterOn)}` : null
}

// Je Grund ein Satz (Entwurf E5). Nur der erste sagt „enthalten“: Rechnet die Abrechnung mehr an als gezahlt, steckt
// der Betrag nicht in ihrem Saldo, sondern ist womöglich verloren; deshalb dort die Stufe Warnung.
export type NotDemandableNote = { level: 'hint' | 'warning', text: string }

export function notDemandableNotes(list: readonly NotDemandable[]): NotDemandableNote[] {
  return list.map((n): NotDemandableNote => {
    switch (n.reason) {
      case 'inStatement':
        return { level: 'hint', text: `In der Abrechnung ${n.label} enthalten (${fmtEuro(n.cents)}): Die nicht gezahlte Vorauszahlung steckt im Saldo der Abrechnung; fordern Sie diesen, nicht die Vorauszahlung.` }
      case 'creditedAsPaid':
        return {
          level: 'warning',
          text: `Die Abrechnung ${n.label} rechnet ${fmtEuro(n.differenceCents ?? n.cents)} Vorauszahlung als gezahlt an, die nicht eingegangen sind. Einzeln verlangen lässt sich die Vorauszahlung nicht mehr. ` +
            'Ob eine berichtigte Abrechnung den Betrag noch einfordern kann, hängt an der Abrechnungsfrist (§ 556 Abs. 3 Satz 3 BGB); besprechen Sie das im Zweifel mit einer Beratung.',
        }
      case 'deadlinePassed':
        return { level: 'hint', text: `Die Abrechnungsfrist für ${n.label} ist abgelaufen. Die Vorauszahlung (${fmtEuro(n.cents)}) lässt sich nicht mehr einzeln verlangen, nur noch über die Abrechnung.` }
    }
  })
}

// Ein Ausgezogener ohne Tag im Jahr, der zum 31.12. noch schuldet (`carriedOnly`): Sein Rückstand verschwindet nicht.
export function carriedText(r: RentLedgerCarried): string {
  return `${r.tenantName}, ${carriedRest(r)}`
}
// Ohne den Namen, der auf der Seite die Akte öffnet (#1168)
export function carriedRest(r: RentLedgerCarried): string {
  const rest = r.notDemandableCents > 0 ? `, dazu ${fmtEuro(r.notDemandableCents)} nicht mehr einzeln einforderbar` : ''
  return `ausgezogen am ${fmtDate(r.end)}: offen ${fmtEuro(r.openCents)}${rest}`
}

// Ebenso ein Guthaben aus zu viel gezahlter Miete (`creditOnly`, #1288)
export const creditYearsText = (r: Pick<RentLedgerCredit, 'years'>): string => (r.years.length === 1 ? `aus dem Jahr ${r.years[0]}` : `aus den Jahren ${andList(r.years.map(String))}`)
export const creditRest = (r: RentLedgerCredit): string => `ausgezogen am ${fmtDate(r.end)}: ${fmtEuro(r.creditCents)} mehr gezahlt als bis zum Mietende vereinbart, ${creditYearsText(r)}`

// Das Datum, mit dem ein Klick auf einen Monat die Zahlung vorbelegt (#608): der Fälligkeitstag, den der Server nennt
// (`RentMonth.dueOn`), höchstens der Monatsletzte und nie nach heute (`rentPaidOn`, dieselbe Regel wie „Offene Monate als
// bezahlt erfassen“). Ohne Fälligkeitstag (vor 1995) wie bisher: ein fälliger Monat am Ersten, ein noch nicht fälliger
// (#133) heute, denn wer ihn jetzt bucht, hat heute gezahlt, und für die Steuer zählt der Tag des Zuflusses. Örtlich.
export function bookingDate(year: number, mo: RentMonth, today: Date): string {
  const now = localDay(today)
  const month = `${year}-${String(mo.month).padStart(2, '0')}`
  if (mo.dueOn) return rentPaidOn(month, mo.dueOn, now)
  return mo.status !== 'notDue' ? `${month}-01` : now
}

// Das Datum, mit dem „+ Zahlung anlegen“ vorbelegt (#142). Im laufenden Jahr heute. Ist ein
// früheres Jahr gewählt, der 31.12. dieses Jahres: Wer dort nachträgt, meint eine Zahlung dieses
// Jahres, und mit dem heutigen Datum stünde sie unbemerkt im falschen (für die Steuer zählt das
// Jahr des Zuflusses). Ein späteres Jahr beginnt mit dem 1. Januar. Örtlich, wie bookingDate.
export function newPaymentDate(year: number, today: Date): string {
  const y = today.getFullYear()
  if (year < y) return `${year}-12-31`
  if (year > y) return `${year}-01-01`
  return localDay(today)
}

// Der Zusatz im angebrochenen Ein- oder Auszugsmonat (#311): Das Soll ist dort nach Kalendertagen
// angesetzt, dieselbe Regel wie in der Abrechnung. Ein voller Monat hat keinen Zusatz.
export function shareText(mo: Pick<RentMonth, 'share'>): string | null {
  return mo.share ? `anteilig ${mo.share.days}/${mo.share.of} Tage` : null
}

// ---------- Fälligkeit je Karte (#334) ----------
// Die Daten kommen vom Server (`RentMonth.dueOn`, `creditExpectedBy`, `arrearsFrom`); der Client rechnet die Fälligkeit
// nicht selbst. Eine Zeile je Karte: der älteste offene Monat rot „offen seit“, sonst der nächste noch nicht als
// Rückstand zählende Monat „fällig am“ bzw. „fällig seit …, Eingang erwartet bis …“. Die Einzelheiten zum Aufklappen.
const WEEKDAYS = ['So.', 'Mo.', 'Di.', 'Mi.', 'Do.', 'Fr.', 'Sa.']
const dayMonth = (iso: string): string => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`
const fullDate = (iso: string): string => `${dayMonth(iso)}${iso.slice(0, 4)}`

export type DueLine = { text: string, tone: 'red' | 'muted' }

export function dueLine(row: Pick<RentLedgerRow, 'months'>, asOf: string | undefined): DueLine | null {
  if (asOf === undefined) return null
  const name = (mo: RentMonth): string => MONTH_NAMES[mo.month - 1] ?? String(mo.month)
  // Rot nur, was heute Rückstand ist: nicht ein später bezahlter Monat (S3) und nicht, was nur noch über die Abrechnung
  // offen ist (S2).
  const open = row.months.find((mo) => (mo.status === 'open' || mo.status === 'partial') && mo.dueOn !== undefined && !mo.paidLaterOn && (mo.notDemandableCents ?? 0) < mo.sollCents - mo.paidCents)
  if (open?.dueOn) return { text: `Miete ${name(open)} offen seit ${fullDate(open.dueOn)}`, tone: 'red' }
  const next = row.months.find((mo) => mo.status === 'notDue' && mo.sollCents > 0 && mo.dueOn !== undefined && !deferredWholly(mo))
  if (!next?.dueOn) return null
  if (asOf < next.dueOn) return { text: `Miete ${name(next)} fällig am ${WEEKDAYS[weekdayOf(next.dueOn)]}, ${fullDate(next.dueOn)}`, tone: 'muted' }
  // Ohne geprüfte Feiertage zählt der Rückstand erst ab der sicheren Grenze; dann sagt die Zeile diesen Tag.
  const expected = next.creditExpectedBy
  if (expected && next.arrearsFrom === dayAfter(expected)) return { text: `Miete ${name(next)} fällig seit ${dayMonth(next.dueOn)}, Eingang erwartet bis ${dayMonth(expected)}`, tone: 'muted' }
  return { text: `Miete ${name(next)} fällig seit ${dayMonth(next.dueOn)}, zählt als Rückstand ab ${fullDate(next.arrearsFrom ?? next.dueOn)}`, tone: 'muted' }
}

// Die Einzelheiten zur Fälligkeit (aufklappbar unter der Zeile), nach der Regel des Mietverhältnisses (`dueRule` vom
// Server; fehlt sie, ein älterer Server, die Regel für neue Verträge). `checked`: ob die Feiertage am Stichtag gelesen oder
// abgeglichen sind (`holidaysCheckedOn`, seit 07.02.2019); sonst nennt der Text die sichere Grenze.
// Der Stichtag der alten Fälligkeit aus dem Register (Art. 229 § 3 Abs. 1 Nr. 7 EGBGB), nicht als Text.
const OLD_LEASE_UNTIL = germanDate(bgbRentDueAtStart.versions.find((v) => v.value === false)?.validTo ?? '')

function ruleText(r: RentDueInfo): string {
  if (r.rule === 'inArrears') {
    return r.agreed
      ? 'Die Miete ist laut Mietvertrag nach Ablauf des Monats fällig, am Ersten des Folgemonats bzw. am Tag nach dem Auszug, auf den nächsten Werktag verschoben (§ 193 BGB; der Erste des Folgemonats ist eine Auslegung von Mietfuchs)'
      : `Die Miete ist nach Ablauf des Monats fällig, weil das Mietverhältnis schon am ${OLD_LEASE_UNTIL} bestand (Art. 229 § 3 Abs. 1 Nr. 7 EGBGB); Mietfuchs nimmt den Ersten des Folgemonats, auf den nächsten Werktag verschoben (Auslegung). Steht im Vertrag, dass im Voraus zu zahlen ist, stellen Sie das am Mietverhältnis ein`
  }
  if (r.rule === 'dayOfMonth') {
    return `Die Miete ist laut Mietvertrag am ${r.day ?? '?'}. des Monats fällig, in kürzeren Monaten am letzten Tag (Auslegung), auf den nächsten Werktag verschoben (§ 193 BGB); im Einzugsmonat gilt der spätere von diesem Tag und dem dritten Werktag ab dem Einzug (Auslegung)`
  }
  return `Die Miete ist ${r.agreed ? 'laut Mietvertrag' : 'ohne andere Vereinbarung'} zu Beginn des Monats, spätestens am dritten Werktag fällig, der Samstag zählt nicht (§ 556b Abs. 1 BGB); im Einzugsmonat zählen die drei Werktage ab dem Einzug (Auslegung)`
}

export function dueDetails(state: FederalState | null | undefined, checked: boolean, rule: RentDueInfo = { rule: 'startWorkday', agreed: false }): string {
  const where = state
    ? `Feiertage zählen nach ${stateName(state)}, auch die einzelner Gemeinden; wo sie nicht gelten, kann die Miete einen Werktag früher fällig sein.`
    : 'Ohne Bundesland am Objekt nimmt Mietfuchs den spätesten Tag aller Länder; am Ort kann die Miete früher fällig sein.'
  const first = rule.firstRentAtStart ? ' Die erste Miete ist laut Mietvertrag schon bei Mietbeginn fällig; ob diese Klausel wirksam ist, ist nicht höchstrichterlich geklärt.' : ''
  return `${ruleText(rule)}.${first} ${where} ` +
    'Rechtzeitig ist eine Überweisung, die bis zum Fälligkeitstag bei gedecktem Konto in Auftrag gegeben ist (BGH VIII ZR 222/15). Als Rückstand zählt ein Monat deshalb erst ab dem Tag nach dem spätesten erwarteten Eingang, vier Bankgeschäftstage nach dem Fälligkeitstag (Auslegung von Mietfuchs). ' +
    (checked ? '' : 'Für den Rückstand zählen Feiertage erst, wenn Mietfuchs die Feiertagsgesetze aller Länder für diese Tage kennt; sonst zählt Mietfuchs einen Monat vorsichtig erst ab dem Ersten des Folgemonats als Rückstand, im Einzugsmonat, bei einer ersten Miete, die schon bei Mietbeginn fällig ist, bei einem festen Tag nach dem 14. und nach Ablauf des Monats ab dem Ersten des übernächsten. ') +
    'Bei einer Lastschrift holen Sie die Miete selbst ein; rechtzeitig ist der Mieter, wenn sein Konto gedeckt ist (BGH XI ZR 236/07; zur Miete nicht eigens entschieden).'
}

// Was das Monatskästchen zusätzlich sagt (Tooltip und Vorleser): der Fälligkeitstag und, nur zur Prüfung, ein Eingang
// nach dem erwarteten Tag. Ohne Farbe; ob rechtzeitig überwiesen wurde, zeigt nur der Auftrag des Mieters.
export function monthDueText(mo: Pick<RentMonth, 'dueOn' | 'paidAfterExpected' | 'status'>): string | null {
  const parts: string[] = []
  if (mo.dueOn && mo.status !== 'paid') parts.push(`fällig am ${fullDate(mo.dueOn)}`)
  if (mo.paidAfterExpected) parts.push(`eingegangen am ${fullDate(mo.paidAfterExpected)}, nach dem erwarteten Eingang; ob rechtzeitig überwiesen wurde, zeigt nur der Auftrag des Mieters`)
  return parts.length > 0 ? parts.join(' · ') : null
}

// #890, Durchsicht M1: Stellplatz mit Umsatzsteuer an einer Einheit, die kein Stellplatz ist (`vatParkingNotParking`). Das
// Soll steht ohne Steuer; der Satz nennt Monate, die Steuer mit der Angabe und den Weg zur Korrektur. `null` ohne.
function monthRunsText(months: readonly number[]): string {
  const runs: [number, number][] = []
  for (const m of [...months].sort((a, b) => a - b)) {
    const last = runs.at(-1)
    if (last && m === last[1] + 1) last[1] = m
    else runs.push([m, m])
  }
  return runs.map(([a, b]) => (a === b ? MONTH_NAMES[a - 1] : `${MONTH_NAMES[a - 1]} bis ${MONTH_NAMES[b - 1]}`)).join(', ')
}
export function parkingNotParkingNote(row: Pick<RentLedgerRow, 'vatParkingNotParking'>): string | null {
  const p = row.vatParkingNotParking
  if (!p || p.months.length === 0) return null
  return `Für dieses Mietverhältnis ist ein Stellplatz mit Umsatzsteuer eingetragen, die Einheit ist aber keine Stellplatz-Einheit. Mietfuchs rechnet ${monthRunsText(p.months)} deshalb ohne Umsatzsteuer; mit der Angabe stünden ${fmtEuro(p.vatCents)} Umsatzsteuer im Soll. Ist die Einheit ein Stellplatz, wählen Sie das an der Einheit bei „Was ist diese Einheit?“; sonst beenden Sie die Umsatzsteuer am Mietverhältnis mit „Keine Umsatzsteuer mehr ab (optional)“.`
}
