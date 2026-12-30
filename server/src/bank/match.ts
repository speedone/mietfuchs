// Der Vorschlag zu einem offenen Kontoumsatz (#188, Teil 2): welches Mietverhältnis, was daraus wird, und wie sicher.
// Rein. Gebucht wird nichts ohne Entscheidung des Vermieters; der Vorschlag ist nur die Voreinstellung der Seite.
//
// Regeln (docs/superpowers/specs/2026-11-12-kontoauszug-design.md, „Zuordnen und Buchen“):
// 1. Mietverhältnis nur über die IBAN der Gegenseite (Mieter, sonst gemerkter Zahler). Name und Zweck allein reichen nie.
// 2. Eine schon erfasste, nicht verknüpfte Zahlung gleichen Betrags innerhalb von 7 Tagen wird verknüpft statt neu
//    angelegt.
// 3. Art: Rücklastschrift, Kaution (volle Höhe nahe dem Beginn), Ausgang an den Mieter, sonst Miete. Der Monat wird nie
//    still gesetzt (siehe 6).
// 4. Ampel: grün nur, wenn alles eindeutig ist; eine erfasste Zahlung gleichen Betrags bis 15 Tage entfernt macht gelb und
//    geht einer Kautionsrate vor (ein Drittel oder „Kaution“ im Zweck, in den ersten 100 Tagen, solange Kaution offen).
//    Auch bei einem Ausgang, vor allem anderen dort (Integrationsdurchsicht 0.27.0, S1): eine erfasste Erstattung auf eine
//    Forderung wird gelb verknüpft. Danach am Betrag die Erstattung genau einer zu viel gezahlten Forderung, gelb, vor dem
//    Guthaben, außer bei „Kaution“ im Zweck oder der nach dem Auszug liegenden Kaution.
// 5. Nachzahlung und Guthaben aus der abgeschlossenen Abrechnung am Betrag (#308, bank/settlementMatch.ts): gelb, nach
//    allem, was der Zweck („Kaution“) oder eine erfasste Buchung sagt, und nie anstelle der grünen Monatsmiete.
// 1a. Mehrere laufende Mietverhältnisse mit derselben IBAN (#769): passt der Betrag zum Soll oder zu einer erfassten Zahlung
//    von genau einem, ist es dieses; grün nur, wenn es innen grün ist und der Betrag sicher entscheidet (Stufe 1, an
//    `lookupTenancy`), sonst gelb. Sonst kein Vorschlag mit dem Grund `ambiguous`. Ohne Vorschlag nennt `noSuggestion` den
//    Grund (keine IBAN, IBAN unbekannt, mehrdeutig). Stufe 2 (`collectiveSuggestion`): ist der Betrag die Summe der Solls
//    genau einer Auswahl, die Aufteilung, immer gelb. Stufe 3 (`rememberedSuggestion`): gingen alle früheren Eingänge
//    gleicher IBAN und gleichen Betrags als Miete an dasselbe laufende Mietverhältnis, dieses, immer gelb.
// 6. Monat laut Verwendungszweck (#693, bank/purposeMonth.ts): Nennt der Zweck eines Mieteingangs eindeutig einen Monat
//    des Mietverhältnisses, ist der Betrag genau das Soll dieses Monats **und ändert der Monat die Tilgung**
//    (`monthChangesNothing`, bank/monthEffect.ts), trägt der Vorschlag „Miete“ den Monat (`designatedMonth`) und ist gelb,
//    auch wenn er sonst grün wäre: Der Monat ändert, welche Forderung die Zahlung tilgt (§ 366 Abs. 1 BGB), und ob der
//    Zweck eine Bestimmung ist, entscheidet der Vermieter. Träfe die Zahlung ohne Monat ohnehin dieselben Forderungen
//    (nichts sonst offen), bleibt die Zeile, wie sie ohne Erkennung wäre: Wer jeden Monat „Miete 11/2026“ schreibt,
//    steht weiter grün. Nur am letzten Schritt (sonst Miete); alles davor (erfasste Zahlung, Kaution, Nachzahlung)
//    bleibt ohne Monat, nur die Rückgabe nennt den ihrer Miete (Regel 9).
// 7. Teil der Monatsmiete (#890): Hängt ein Stellplatz als eigener Posten am Mietverhältnis, überweisen manche Mieter
//    ihn getrennt. Grün ist dann auch ein Betrag genau wie die Stellplatzmiete oder wie das Soll ohne sie
//    (`sollParts`), sonst keine Teilsumme: Je mehr Teile zählten, desto öfter träfe ein zufälliger Betrag. Gebucht wird
//    eine Miete wie jede andere; die Tilgung (§ 366 BGB) bleibt dieselbe.
// 8. Forderung laut Verwendungszweck (#1220, bank/purposeClaims.ts): Nennt der Zweck eines Eingangs eine Forderung in der Form
//    des Schreibens, geht sie Betrag, Monat und Miete vor, immer gelb, auch wenn der Betrag dem Soll gleicht. Mehrere
//    genannte werden aufgeteilt, wenn ihre Summe passt, ebenso genau die Miete und die genannten. Nie mehr, als offen ist:
//    Sonst bleibt die Art „Forderung“ ohne Auswahl. Wer eine Forderung nennt, bekommt sie vor einem älteren offenen Umsatz,
//    der nur im Betrag passt (db/bank.ts). Steht im Zweck auch die Miete und geht es nicht auf, gilt Regel 3.

// 9. Rückgabe (#1512, bank/returns.ts): Sagt die Bank, dass ein Ausgang eine Rückgabe ist, nimmt er die passende frühere Miete
//    zurück, gelb, als negative Mietzahlung, mit dem Monat der Miete nur, wo er sicher ist (#1532): Der
//    Zweck nennt ihn oder den Tag der Lastschrift, oder er nennt nichts und nur eine Miete kommt infrage; nie bei zwei
//    Zahlungen für denselben Monat. Ein Mehrbetrag (Entgelt der Banken) bleibt offen. Passt keine Miete, gibt es keinen Vorschlag, nur die Rückfrage `returned`, nie ein Guthaben. Steht es nur im Zweck, zählt es ebenso, außer der
//    Betrag oder der Zweck spricht für eine Auszahlung: dann mit passender Miete die Rückfrage, ohne sie die Auszahlung.
//    Ein Eingang als Rückgabe ist die eigene Überweisung, die zurückkam, nie eine Miete.
// 10. Kaution in Höhe der Miete (#1517): Nennt der Zweck die Kaution und ist sie vereinbart und offen, ist der Eingang gelb die
//    Kaution, auch wenn der Betrag dem Soll gleicht. Ohne das Wort sind zwei gleiche Eingänge nahe dem Mietbeginn gelb, solange
//    die Kaution offen ist: Welcher sie ist, weiß nur der Vermieter.

import { depositState } from '../../../shared/deposit.ts'
import { germanDate } from '../../../shared/law/register.ts'
import type { BankLinkTarget, BankNoSuggestion, BankSuggestion, DepositEntry, Payment, Tenancy } from '../../../shared/types.ts'
import { addIsoDays } from './coverage.ts'
import { normalizeIban } from './statement.ts'
import { monthInPurpose, purposeMonthLabel, returnReference } from './purposeMonth.ts'
import { creditNamesReturn, isRecent, namesPayout, namesReturn, returnedPayment, RETURN_FEE_CENTS, type EarlierPayment } from './returns.ts'
import { claimsInPurpose } from './purposeClaims.ts'
import { matchSettlement, type OpenSettlement, type RentAccount } from './settlementMatch.ts'
import { designationOf, type ClosedBalance } from '../settlementClaims.ts'
import type { BankTransaction, TenancyPayer } from './model.ts'

export type MatchTenancy = Pick<Tenancy, 'id' | 'start' | 'end' | 'depositCents' | 'depositStatus' | 'depositForm'> & {
  iban?: string | null
  // #1169: warum für dieses Mietverhältnis keine Übergabe an den Erwerber gebucht werden kann (`handOverProblem`), `null`,
  // wenn sie es kann. Fehlt die Angabe, gibt es keine.
  handOverProblem?: string | null
  // Mietende vor dem Übergang (`handOverQuestion`): buchbar nach Rückfrage, aber nie von selbst vorgeschlagen
  handOverDoubt?: boolean
}

export type MatchContext = {
  tenancies: readonly MatchTenancy[]
  payers: readonly TenancyPayer[]
  payments: readonly Payment[]
  linkedPaymentIds: ReadonlySet<string>
  depositEntries: readonly DepositEntry[]
  // Kautionsbuchungen, die schon an einem Umsatz hängen.
  linkedDepositEntryIds: ReadonlySet<string>
  // Soll des Monats laut Mietkonto ('JJJJ-MM'); null, wenn das Mietkonto für den Monat keines kennt.
  monthlySollCents: (tenancyId: string, month: string) => number | null
  // #890: davon der Stellplatz als eigener Posten (`parking: 'separate'`) im Monat, wie im Soll (mit Umsatzsteuer, wenn
  // das Soll sie trägt); 0 oder `null` ohne ihn. Fehlt die Angabe, zählt nur das ganze Soll.
  monthlyParkingCents?: (tenancyId: string, month: string) => number | null
  // #308: offene Nachzahlungen und Guthaben aus abgeschlossenen Abrechnungen und das Mietkonto zum Buchungsmonat
  // ('JJJJ-MM'); `null` bzw. fehlend heißt: unbekannt, dann kein Vorschlag am Betrag.
  openSettlements?: (tenancyId: string) => readonly OpenSettlement[]
  rentAccount?: (tenancyId: string, month: string) => RentAccount | null
  // #1119: Führt ein anderes Programm die Miete dieses Monats ('JJJJ-MM')? Dann wird keine Miete vorgeschlagen. Das Soll
  // bleibt bekannt, sonst hinderte „unbekannt“ den Vorschlag bei einem anderen Mietverhältnis mit derselben IBAN.
  rentElsewhere?: (tenancyId: string, month: string) => boolean
  // #693: Tilgt ein Mieteingang dieses Tages und Betrags mit dem genannten Monat genau dieselben Forderungen wie ohne
  // (bank/monthEffect.ts)? Fehlt die Auskunft, gilt der Monat als wirksam (Vorschlag gelb). `pending`: andere offene
  // Eingänge desselben Mietverhältnisses bis zu diesem Tag, als würden sie im selben Lauf ohne Monat gebucht (db/bank.ts).
  monthChangesNothing?: (tenancyId: string, tx: { bookingDate: string; amountCents: number }, month: string, pending?: readonly { date: string; amountCents: number }[]) => boolean
  // #769, Stufe 3: die gespeicherten Umsätze mit ihren Zuordnungen (`rent`: eine Zahlung der Art Miete), gelesen aus den
  // Verknüpfungen (db/bank.ts). Fehlt die Angabe, merkt sich der Vorschlag nichts.
  bookedHistory?: readonly BookedTransaction[]
  // Was frühere offene Umsätze schon als Eingang der Kaution vorschlagen (Regel 10), je Mietverhältnis
  proposedDepositCents?: (tenancyId: string) => number
  // #1512: Was frühere offene Umsätze als neue Zahlung vorschlagen (db/bank.ts). Miete und Rückgabe stehen oft im selben Auszug.
  proposedPayments?: readonly (EarlierPayment & { tenancyId: string })[]
  // #1035, #900: sonstige Forderungen des Mietverhältnisses (server/src/tenantClaims.ts) mit dem offenen Rest, für den gelben
  // Vorschlag am Betrag; beglichene stehen mit 0 darin, damit ein Zweck sie noch nennt (#1220). Fehlt die Angabe, gibt es ihn nicht.
  // `proposedCents`: Teil des Offenen, den ein anderer noch nicht gebuchter Umsatz schon vorschlägt (db/bank.ts); in `openCents` fehlt er.
  openTenantClaims?: (tenancyId: string) => readonly { designation: string; label: string; openCents: number; number?: string; proposedCents?: number }[]
}

export type BookedTransaction = {
  id: string
  bookingDate: string
  counterpartyIban: string | null
  amountCents: number
  setAside: boolean
  purpose?: string | null
  links: readonly { tenancyId: string | null; rent: boolean; cents: number }[]
}

export type LinkTarget = BankLinkTarget

export type Suggestion = BankSuggestion

export const SAME_PAYMENT_DAYS = 7
// Eine von Hand erfasste Rückgabe in diesem Abstand nennt der Vorschlag; acht Wochen, wie lange ein Widerspruch möglich ist
const RECORDED_RETURN_DAYS = 56
export const DEPOSIT_WINDOW_DAYS = 31
// Eine erfasste Zahlung in diesem Abstand, die nicht schon „dieselbe“ ist, macht einen sonst grünen Vorschlag gelb
// (Durchsicht I3: Juni-Miete von Hand mit dem 15.06. erfasst, die Bank bucht am 02.06.).
// Nur gleicher Betrag (Praxistest vor 0.18.0): Ein anderer Betrag oder die Miete des Vormonats rund 30 Tage davor ist
// keine mögliche Dublette; der Abstand bleibt deshalb bei 15 Tagen (eine Miete vom 15. liegt 18 Tage vor dem 2. des
// Folgemonats).
export const NEARBY_PAYMENT_DAYS = 15
// Raten der Kaution kommen mit den ersten Mieten (§ 551 Abs. 2 BGB); etwas Spielraum für späte Raten.
export const DEPOSIT_RATE_DAYS = 100

// „Miete“, „Monatsmiete“, „Warmmiete“, nicht „Mietkaution“ oder „Mieter“
const NAMES_RENT = /(?:^|[^a-zäöüß]|monats|kalt|warm)miete(?![a-zäöüß])/i

const euro = (cents: number): string => `${(cents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`
// Was der Mieter aus einer Abrechnung schuldet (positiver Rest): meist die Nachzahlung. Ist das Ergebnis ein Guthaben oder 0,
// wurde mehr ausgezahlt, als zustand (wieder geöffnet und neu abgeschlossen, settlementClaims.ts); dann ist es eine
// Rückzahlung. `form`: nach „wie“, „auf“ oder „und“.
function owedText(s: { label: string; dueCents: number }, form: 'wie' | 'auf' | 'und'): string {
  if (s.dueCents > 0) return `${form === 'und' ? '' : 'die '}offene Nachzahlung aus der ${s.label}`
  const why = s.dueCents < 0 ? 'Guthaben zu viel ausgezahlt' : 'zu viel ausgezahlt'
  const noun = form === 'wie' ? 'der zurückzuzahlende Betrag' : form === 'auf' ? 'den zurückzuzahlenden Betrag' : 'zurückzuzahlender Betrag'
  return `${noun} aus der ${s.label} (${why})`
}
// Bestimmt wird nur eine Abrechnung mit eigenem Ergebnis oder eine, auf die schon eine Zahlung zeigt (Ergebnis 0 nach dem
// Wiederöffnen, zweite Durchsicht 1); `guardPayment` nimmt sonst keine Bestimmung an (wie oben).
const designatedFor = (s: Pick<ClosedBalance, 'key' | 'tenancyId' | 'dueCents' | 'designatedPayment'>): { designatedSettlement?: string } =>
  (s.dueCents !== 0 || s.designatedPayment ? { designatedSettlement: designationOf(s) } : {})
const dayNumber = (d: string): number => Date.parse(`${d}T00:00:00Z`) / 86_400_000
const nextMonth = (d: string): string => {
  const [y, m] = d.slice(0, 7).split('-').map(Number) as [number, number]
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
}
const previousMonth = (d: string): string => {
  const [y, m] = d.slice(0, 7).split('-').map(Number) as [number, number]
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`
}
const runsOn = (t: MatchTenancy, d: string): boolean => t.start <= d && (t.end === null || d <= t.end)

// Der Betrag, den ein Ziel einem Umsatz zuordnet. Der Link trägt keinen eigenen: Bei einer Zahlung ist es ihr Betrag, bei
// einer Kautionsbuchung der Betrag mit dem Vorzeichen der Art.
export function linkedCents(target: Payment | DepositEntry): number {
  if ('kind' in target && (target.kind === 'applied' || target.kind === 'refunded' || target.kind === 'handedOver')) return -target.amountCents
  return target.amountCents
}

// Was von einem Umsatz noch offen ist, mit seinem Vorzeichen. Ein beiseitegelegter ist erledigt.
export function openCents(tx: Pick<BankTransaction, 'amountCents' | 'setAside'>, linked: readonly number[]): number {
  if (tx.setAside !== null) return 0
  return tx.amountCents - linked.reduce((a, c) => a + c, 0)
}

// Die Mietverhältnisse, bei denen die IBAN der Gegenseite steht (Mieter, sonst gemerkter Zahler), und ob sie dort als
// Mieter-IBAN steht (`tenantIban`) oder nur als gemerkter Zahler.
function ibanHitsOf(tx: Pick<BankTransaction, 'counterpartyIban'>, ctx: Pick<MatchContext, 'tenancies' | 'payers'>): { hits: MatchTenancy[]; tenantIban: boolean } {
  if (tx.counterpartyIban === null) return { hits: [], tenantIban: false }
  const iban = normalizeIban(tx.counterpartyIban)
  const byTenant = ctx.tenancies.filter((t) => t.iban && normalizeIban(t.iban) === iban)
  if (byTenant.length > 0) return { hits: byTenant, tenantIban: true }
  const viaPayer = ctx.payers.filter((p) => normalizeIban(p.iban) === iban)
  return { hits: ctx.tenancies.filter((t) => viaPayer.some((p) => p.tenancyId === t.id)), tenantIban: false }
}
export const ibanHits = (tx: Pick<BankTransaction, 'counterpartyIban'>, ctx: Pick<MatchContext, 'tenancies' | 'payers'>): MatchTenancy[] => ibanHitsOf(tx, ctx).hits

// Regel 1: das Mietverhältnis über die IBAN. Mehrere Treffer: das am Buchungstag laufende, sonst keines.
export function tenancyFor(tx: Pick<BankTransaction, 'counterpartyIban' | 'bookingDate'>, ctx: Pick<MatchContext, 'tenancies' | 'payers'>): MatchTenancy | null {
  const hits = ibanHits(tx, ctx)
  if (hits.length === 1) return hits[0] ?? null
  const running = hits.filter((t) => runsOn(t, tx.bookingDate))
  return running.length === 1 ? (running[0] ?? null) : null
}

// Ergebnis der Suche nach dem Mietverhältnis: gefunden oder der Grund, warum keines gilt. `byAmount`: nicht allein die
// IBAN, sondern der Betrag hat bei mehreren laufenden Mietverhältnissen mit derselben IBAN entschieden (#769). `doubt`:
// warum ein innen grüner Vorschlag trotzdem gelb wird; `payer` (die IBAN steht dort nur als gemerkter Zahler) oder
// `other` (der Betrag kann zu einem anderen Mietverhältnis mit dieser IBAN gehören, Durchsicht M1, M2, M2b).
export type TenancyLookup =
  | { tenancy: MatchTenancy; byAmount: boolean; doubt: 'payer' | 'other' | null; others: string[] }
  | { tenancy: null; why: BankNoSuggestion }

type LookupContext = Pick<MatchContext, 'tenancies' | 'payers' | 'payments' | 'linkedPaymentIds' | 'monthlySollCents' | 'monthlyParkingCents' | 'depositEntries' | 'openSettlements' | 'rentAccount'>

// Regel 7 (#890): die beiden Teile des Monats-Solls, die ein Mieter getrennt überweist, Stellplatz als eigener Posten
// und der Rest; leer ohne Stellplatz oder wenn er das ganze Soll ist.
export type SollPart = { cents: number; label: 'Stellplatzmiete' | 'Monatsmiete ohne Stellplatz' }
function sollParts(ctx: Pick<MatchContext, 'monthlySollCents' | 'monthlyParkingCents'>, tenancyId: string, month: string): SollPart[] {
  const soll = ctx.monthlySollCents(tenancyId, month)
  const parking = ctx.monthlyParkingCents?.(tenancyId, month) ?? null
  if (soll === null || parking === null || parking <= 0 || parking >= soll) return []
  return [{ cents: parking, label: 'Stellplatzmiete' }, { cents: soll - parking, label: 'Monatsmiete ohne Stellplatz' }]
}

// Regel 1 mit Grund (#769). Laufen am Buchungstag mehrere Mietverhältnisse mit derselben IBAN, entscheidet der Betrag, aber
// nur, wenn er zu genau einem passt: zum Soll des Buchungsmonats oder zu einer erfassten, unverknüpften Zahlung in der
// Nähe. Passt keines oder mehrere, bleibt es offen (`ambiguous`); die IBAN allein entscheidet dort nie.
// Grün bleiben darf ein innen grüner Vorschlag nur ohne `doubt` (Stufe 1): Die IBAN steht als Mieter-IBAN an den
// Mietverhältnissen (nicht nur als gemerkter Zahler, der etwa als Amt für mehrere Mieter zahlt und oft Teilbeträge), und
// der Betrag kann zu keinem anderen Mietverhältnis mit dieser IBAN gehören (`mayBelongToOther`). Dann ist „IBAN bekannt,
// Betrag wie Monatsmiete“ dieselbe Grundlage wie bei einer eindeutigen IBAN. Dieselbe Prüfung gilt, wenn am Buchungstag
// nur eines läuft, aber die IBAN auch an einem nicht laufenden steht (Durchsicht M1: es beginnt bald oder endete eben).
export function lookupTenancy(tx: Pick<BankTransaction, 'counterpartyIban' | 'bookingDate' | 'amountCents'>, ctx: LookupContext): TenancyLookup {
  if (tx.counterpartyIban === null) return { tenancy: null, why: { reason: 'noIban' } }
  const { hits, tenantIban } = ibanHitsOf(tx, ctx)
  if (hits.length === 0) return { tenancy: null, why: { reason: 'unknownIban' } }
  if (hits.length === 1) return { tenancy: hits[0]!, byAmount: false, doubt: null, others: [] }
  const running = hits.filter((t) => runsOn(t, tx.bookingDate))
  if (running.length === 1) {
    const only = running[0]!
    const others = mayBelongToOther(tx, ctx, only, hits, running)
    return { tenancy: only, byAmount: false, doubt: others.length > 0 ? 'other' : null, others }
  }
  const ambiguous: TenancyLookup = { tenancy: null, why: { reason: 'ambiguous', tenancyIds: hits.map((t) => t.id) } }
  if (running.length === 0) return ambiguous
  const day = dayNumber(tx.bookingDate)
  const month = tx.bookingDate.slice(0, 7)
  const fits = running.filter((t) => ctx.monthlySollCents(t.id, month) === tx.amountCents
    || ctx.payments.some((p) => p.tenancyId === t.id && p.amountCents === tx.amountCents && !ctx.linkedPaymentIds.has(p.id) && Math.abs(dayNumber(p.date) - day) <= NEARBY_PAYMENT_DAYS))
  const [only] = fits
  if (fits.length !== 1 || only === undefined) return ambiguous
  const others = tenantIban ? mayBelongToOther(tx, ctx, only, hits, running) : []
  const doubt = !tenantIban ? 'payer' : others.length > 0 ? 'other' : null
  return { tenancy: only, byAmount: true, doubt, others }
}

// Kann ein Eingang zu einem anderen Mietverhältnis mit dieser IBAN gehören als `chosen` (Durchsicht #769, M1, M2, M2b)?
// Geprüft werden alle mit dieser IBAN, auch nicht laufende (eines beginnt bald, eines endete eben). Ja, wenn ein laufendes
// kein bekanntes Soll im Buchungsmonat hat, oder wenn der Betrag bei einem gleicht:
// - dem Soll im Vor-, Buchungs- oder Folgemonat, dem Zwei- oder Dreifachen davon oder der Summe zweier oder dreier
//   aufeinanderfolgender dieser Monate (Miete im Voraus, verspätet, nachgezahlt; Mieterhöhung, anteiliger Monat),
// - einem Teil des Solls dieser Monate nach Regel 7 (Stellplatz als eigener Posten oder der Rest, #890),
// - der vereinbarten Geldkaution, ihrem offenen Rest oder einem Drittel davon, solange sie nicht ganz eingegangen ist
//   (laut Buchungen; ohne Buchung nicht, wenn die Stammdaten sie als erhalten führen; dieselbe Regel wie `suggestInner`),
// - einer offenen Nachzahlung aus einer abgeschlossenen Abrechnung (`openSettlements`) oder dem Rückstand im Mietkonto
//   (`rentAccount`), soweit sie bekannt sind.
function mayBelongToOther(tx: Pick<BankTransaction, 'bookingDate' | 'amountCents'>, ctx: LookupContext, chosen: MatchTenancy, hits: readonly MatchTenancy[], running: readonly MatchTenancy[]): string[] {
  const month = tx.bookingDate.slice(0, 7)
  const following = nextMonth(tx.bookingDate)
  const months = [previousMonth(tx.bookingDate), month, following]
  const amount = tx.amountCents
  const others = hits.filter((o) => o.id !== chosen.id)
  const single = others.filter((o) => {
    if (running.some((r) => r.id === o.id) && ctx.monthlySollCents(o.id, month) === null) return true
    const [p, c, n] = months.map((m) => ctx.monthlySollCents(o.id, m))
    const known = [p, c, n].filter((x): x is number => x !== null && x > 0)
    const sums = [p !== null && c !== null ? p + c : null, c !== null && n !== null ? c + n : null, p !== null && c !== null && n !== null ? p + c + n : null]
    if (known.some((x) => x === amount || 2 * x === amount || 3 * x === amount) || sums.includes(amount)) return true
    if (months.some((m) => sollParts(ctx, o.id, m).some((x) => x.cents === amount))) return true
    // Die Kaution nur eines laufenden oder bald beginnenden (bis zum Folgemonat, wie beim Soll); ein längst beendetes mit
    // nie gebuchter Kaution hinderte sonst jahrelang (Nachprüfung 2). Nachzahlung und Rückstand zählen auch beendet.
    const entries = ctx.depositEntries.filter((d) => d.tenancyId === o.id)
    const current = runsOn(o, tx.bookingDate) || (o.start > tx.bookingDate && o.start.slice(0, 7) <= following)
    const moneyDeposit = o.depositCents !== undefined && o.depositCents > 0 && o.depositForm !== 'pledged' && o.depositForm !== 'guarantee'
    const settledInStock = entries.length === 0 && (o.depositStatus === 'erhalten' || o.depositStatus === 'zurückgezahlt')
    const depositOpen = (o.depositCents ?? 0) - depositState({ depositCents: o.depositCents }, entries).receivedCents
    if (current && moneyDeposit && !settledInStock && depositOpen > 0
      && (amount === o.depositCents || amount === depositOpen || Math.abs(amount * 3 - (o.depositCents ?? 0)) <= 2)) return true
    if (ctx.openSettlements?.(o.id).some((x) => x.openCents === amount)) return true
    const account = ctx.rentAccount?.(o.id, month)
    return account !== null && account !== undefined && account.arrearsCents > 0 && account.arrearsCents === amount
  }).map((o) => o.id)
  // Die Summe der Solls des Buchungsmonats von mindestens zwei anderen (Nachprüfung 1: Wohnung und Stellplatz in einer
  // Überweisung, gleich der Miete eines dritten); dieselbe Suche und Grenze wie die Sammelüberweisung.
  const withSoll = others.flatMap((o) => {
    const cents = ctx.monthlySollCents(o.id, month)
    return cents !== null && cents > 0 ? [{ id: o.id, cents }] : []
  })
  const summed = new Set<string>()
  if (withSoll.length >= 2 && withSoll.length <= COLLECTIVE_MAX_TENANCIES) {
    for (let mask = 1; mask < 1 << withSoll.length; mask++) {
      const chosenSet = withSoll.filter((_, i) => (mask & (1 << i)) !== 0)
      if (chosenSet.length >= 2 && chosenSet.reduce((sum, x) => sum + x.cents, 0) === amount) for (const x of chosenSet) summed.add(x.id)
    }
  }
  return others.map((o) => o.id).filter((id) => single.includes(id) || summed.has(id))
}

export function suggest(tx: BankTransaction, ctx: MatchContext): Suggestion | null {
  return suggestWithSettlement(tx, ctx).suggestion
}

// #1119: Schlägt `s` eine Miete vor, die ein anderes Programm führt? Der Monat ist der genannte, sonst der Buchungsmonat,
// und ist dieser im Mietkonto schon bezahlt, der folgende. Mit einem Rückstand aus geführten Monaten bleibt der Vorschlag,
// wenn der Betrag nicht die Miete ist. Eine Rücklastschrift nur, wenn die zurückgegebene Zahlung hier erfasst ist: Sonst
// öffnete sie einen Monat, den der Mieter gezahlt hat.
function isRentElsewhere(tx: BankTransaction, ctx: MatchContext, s: Suggestion): boolean {
  const elsewhere = ctx.rentElsewhere
  if (elsewhere === undefined) return false
  const booked = tx.bookingDate.slice(0, 7)
  const targets = s.parts === undefined ? [{ tenancyId: s.tenancyId, target: s.target, cents: tx.amountCents }] : s.parts.map((p) => ({ tenancyId: p.tenancyId ?? s.tenancyId, target: p.target, cents: p.amountCents }))
  return targets.some(({ tenancyId, target, cents }) => {
    if (target.type !== 'newPayment' || target.kind !== 'rent') return false
    if (tx.amountCents < 0) {
      return elsewhere(tenancyId, booked) && !earlierPayments(ctx, tenancyId).some((p) => p.kind === 'rent' && p.amountCents === -cents && p.date <= tx.bookingDate)
    }
    if (target.designatedMonth !== undefined) return elsewhere(tenancyId, target.designatedMonth)
    const account = ctx.rentAccount?.(tenancyId, booked) ?? null
    if ((account?.arrearsCents ?? 0) > 0 && ctx.monthlySollCents(tenancyId, booked) !== tx.amountCents) return false
    const paid = account?.month != null && account.month.sollCents > 0 && account.month.paidCents >= account.month.sollCents
    return elsewhere(tenancyId, paid ? nextMonth(tx.bookingDate) : booked)
  })
}

// Wie `suggest`, dazu die Kennung der Abrechnung, deren offenen Betrag der Vorschlag nimmt (#308). `readBankState` reserviert
// sie damit für diesen Umsatz, wie eine vorgeschlagene erfasste Zahlung (Durchsicht PR #654, 2). Ohne Vorschlag steht
// der Grund in `noSuggestion` (#769).
type Suggested = { suggestion: Suggestion | null; settlementKey: string | null; noSuggestion: BankNoSuggestion | null }
export function suggestWithSettlement(tx: BankTransaction, ctx: MatchContext): Suggested {
  const found = suggestAny(tx, ctx)
  if (found.suggestion === null || !isRentElsewhere(tx, ctx, found.suggestion)) return found
  return { suggestion: null, settlementKey: null, noSuggestion: { reason: 'rentElsewhere', tenancyIds: [found.suggestion.tenancyId] } }
}
// Ein Ausgang, der sich als Rückgabe zu erkennen gibt; eine Auszahlung nur, wenn die Bank ihn kennzeichnet (Regel 9)
const saysReturned = (tx: BankTransaction): boolean => tx.amountCents < 0 && (tx.reversal || (namesReturn(tx.purpose ?? '') && !namesPayout(tx.purpose ?? '')))
// Ohne Zuordnung gleicht die zurückgekommene Zahlung das Guthaben nicht wieder aus (settlementClaims.ts). Im Client steht es ebenso (bankView.ts).
const SETTLEMENT_RETURNED = 'Kam ein Guthaben zurück, wählen Sie danach im Mietkonto bei der Zahlung unter „Für Abrechnung“ die Abrechnung, sonst gilt es weiter als ausgezahlt.'
// Nennt nur der Zweck eines Eingangs die Rückgabe, kann es eine eigene Überweisung sein, die zurückkam, oder eine Miete: nie grün
const doubtReturned = (tx: BankTransaction, s: Suggestion | null): Suggestion | null =>
  s?.light === 'green' && tx.amountCents > 0 && creditNamesReturn(tx.purpose ?? '')
    ? { ...s, light: 'yellow', reason: `${s.reason}. Der Verwendungszweck nennt eine Rückgabe. Kam eine eigene Überweisung an den Mieter zurück, ist es keine Miete: Wählen Sie dann die passende Art. ${SETTLEMENT_RETURNED} Bitte prüfen Sie.` } : s
const markReturned = (tx: BankTransaction, why: BankNoSuggestion): BankNoSuggestion =>
  (why.reason === 'noIban' || why.reason === 'unknownIban' || why.reason === 'ambiguous') && saysReturned(tx) ? { ...why, returned: true } : why
function suggestAny(tx: BankTransaction, ctx: MatchContext): Suggested {
  let answeredKey: string | null = null
  const found = tenancyOfNamedClaim(tx, ctx) ?? lookupTenancy(tx, ctx)
  if (found.tenancy === null) {
    // #763: die Antwort auf die Rückfrage beim Einlesen geht vor, wo die IBAN nichts entscheidet.
    const answered = answeredSuggestion(tx, ctx, (key) => { answeredKey = key })
    if (answered) return { suggestion: answered, settlementKey: answeredKey, noSuggestion: null }
    const fallback = found.why.reason === 'ambiguous' && tx.reversal ? null : found.why.reason === 'ambiguous' ? collectiveSuggestion(tx, ctx) ?? rememberedSuggestion(tx, ctx) : handOverSuggestion(tx, ctx)
    return fallback ? { suggestion: fallback, settlementKey: null, noSuggestion: null }
      : { suggestion: null, settlementKey: null, noSuggestion: markReturned(tx, found.why) }
  }
  let settlementKey: string | null = null
  const inner = doubtReturned(tx, suggestInner(tx, ctx, found.tenancy, (key) => {
    settlementKey = key
  }))
  if (inner === null) {
    const recordedRent = tx.amountCents > 0 ? nearestTo(tx, unlinkedOf(tx, ctx, found.tenancy.id).filter((p) => p.kind === 'rent')) : null
    const elsewhere = tx.amountCents < 0 && ctx.rentElsewhere?.(found.tenancy.id, tx.bookingDate.slice(0, 7)) === true
    return { suggestion: null, settlementKey: null, noSuggestion: elsewhere ? { reason: 'rentElsewhere', tenancyIds: [found.tenancy.id] }
      : { reason: 'returned', tenancyIds: [found.tenancy.id], ...(recordedRent ? { recordedRentOn: recordedRent.date } : {}), ...(isRestOfReturn(tx, ctx) ? { rest: true as const } : {}) } }
  }
  // Die IBAN allein entschied hier nicht (#769). Grün bleibt nur, was innen grün ist, als Monatsmiete ohne Monat oder als
  // erfasste Zahlung, und nur ohne Zweifel (Stufe 1); sonst gelb, denn „alle grünen übernehmen“ bucht ohne Blick. Kann
  // der Betrag einem anderen Mietverhältnis mit dieser IBAN gehören, sagt der Grund es, auch wenn nur eines läuft.
  const suggestion: Suggestion = found.doubt === 'other' && inner.light === 'green'
    ? { ...inner, light: 'yellow', reason: `${inner.reason}. ${OTHER_DOUBT}`, doubt: { reason: inner.reason, tenancyIds: found.others } }
    : !found.byAmount ? inner
    : found.doubt === null && greenByAmount(inner)
      ? { ...inner, reason: `${inner.reason}; die IBAN steht bei mehreren Mietverhältnissen, der Betrag passt nur zu diesem Mietverhältnis` }
      : { ...inner, light: 'yellow', reason: byAmountReason(inner) }
  return { suggestion, settlementKey, noSuggestion: null }
}

// Regel 8: Steht die IBAN bei mehreren Mietverhältnissen, entscheidet die genannte Forderung vor dem Betrag; `payer` hält
// den Vorschlag gelb.
function tenancyOfNamedClaim(tx: BankTransaction, ctx: MatchContext): TenancyLookup | null {
  if (tx.amountCents <= 0) return null
  const hits = ibanHits(tx, ctx)
  if (hits.length < 2) return null
  const named = hits.filter((t) => {
    const found = claimsInPurpose(tx.purpose ?? '', ctx.openTenantClaims?.(t.id) ?? [])
    return found?.pure === true && found.claims.some((c) => c.openCents > 0)
  })
  const [only] = named
  return named.length === 1 && only ? { tenancy: only, byAmount: true, doubt: 'payer', others: [] } : null
}

// Regel 8: `suggestion` geht der Miete vor (nur, wenn der Zweck nichts als Forderungen nennt); `withRent` ist genau die Miete
// und die genannten Forderungen und kommt erst nach einer erfassten Zahlung. `named`: die Bestimmungen der genannten.
type ByPurpose = { suggestion: Suggestion | null; withRent: Suggestion | null; named: ReadonlySet<string> }
function namedClaimSuggestion(tx: BankTransaction, ctx: MatchContext, t: MatchTenancy): ByPurpose {
  const found = tx.amountCents > 0 ? claimsInPurpose(tx.purpose ?? '', ctx.openTenantClaims?.(t.id) ?? []) : null
  if (found === null) return { suggestion: null, withRent: null, named: new Set() }
  const named = new Set(found.claims.map((c) => c.designation))
  const yellow = (target: LinkTarget, reason: string): Suggestion => ({ tenancyId: t.id, target, light: 'yellow', reason })
  const on = (c: { designation: string }): LinkTarget => ({ type: 'newPayment', kind: 'tenantClaim', designatedClaim: c.designation })
  const open = found.claims.filter((c) => c.openCents > 0)
  const openCents = open.reduce((sum, c) => sum + c.openCents, 0)
  const [first, second] = open
  const soll = ctx.monthlySollCents(t.id, tx.bookingDate.slice(0, 7))
  const claimParts = open.map((c) => ({ amountCents: c.openCents, target: on(c) }))
  if (first && soll !== null && soll > 0 && tx.amountCents === soll + openCents) {
    return { suggestion: null, named, withRent: {
      ...yellow(on(first), `Betrag wie Monatsmiete (${euro(soll)}) und ${second ? 'die Forderungen' : `die Forderung „${first.label}“`} (${euro(openCents)}) laut Verwendungszweck. Bitte prüfen Sie.`),
      parts: [{ amountCents: soll, target: { type: 'newPayment', kind: 'rent' } }, ...claimParts],
    } }
  }
  if (!found.pure) return { suggestion: null, withRent: null, named }
  const only = (suggestion: Suggestion): ByPurpose => ({ suggestion, withRent: null, named })
  if (first && !second && tx.amountCents <= first.openCents) {
    return only(yellow(on(first), first.openCents === tx.amountCents
      ? `Der Verwendungszweck nennt die Forderung „${first.label}“, und der Betrag passt. Bitte prüfen Sie.`
      : `Der Verwendungszweck nennt die Forderung „${first.label}“ (offen ${euro(first.openCents)}). Bitte prüfen Sie den Betrag.`))
  }
  if (first && openCents === tx.amountCents) {
    return only({ ...yellow(on(first), 'Der Verwendungszweck nennt diese Forderungen, und der Betrag ist ihre Summe. Bitte prüfen Sie.'), parts: claimParts })
  }
  const choose = 'Bitte wählen Sie, wofür die Zahlung ist.'
  return only(yellow({ type: 'newPayment', kind: 'tenantClaim' },
    first && tx.amountCents > openCents ? `Der Verwendungszweck nennt ${second ? 'Forderungen' : `die Forderung „${first.label}“`}, offen sind aber nur ${found.claims.some((c) => (c.proposedCents ?? 0) > 0) ? `noch ${euro(openCents)}; einen Teil schlägt schon eine andere Zahlung vor` : euro(openCents)}. ${choose}`
      : !first && found.claims.some((c) => (c.proposedCents ?? 0) > 0) ? `Der Verwendungszweck nennt eine Forderung, dafür ist schon eine andere Zahlung vorgeschlagen. ${choose}`
      : !first && named.size > 0 ? `Der Verwendungszweck nennt eine Forderung, auf die nichts mehr offen ist. ${choose}`
        : `Der Verwendungszweck nennt Forderungen. ${choose}`))
}

// #1169: Eine Überweisung der Kaution an den Erwerber geht an eine IBAN, die bei keinem Mietverhältnis steht. Immer gelb und
// nur, wenn genau eines passt: zuerst eine schon gebuchte Übergabe gleichen Betrags in der Nähe, sonst „Kaution“ im
// Zweck und genau der Betrag, der bei einem Mietverhältnis eines verkauften Objekts noch liegt.
function handOverSuggestion(tx: BankTransaction, ctx: MatchContext): Suggestion | null {
  if (tx.amountCents >= 0 || tx.reversal) return null
  const day = dayNumber(tx.bookingDate)
  const booked = ctx.depositEntries.filter((d) => d.kind === 'handedOver' && d.amountCents === -tx.amountCents && !ctx.linkedDepositEntryIds.has(d.id) && Math.abs(dayNumber(d.date) - day) <= SAME_PAYMENT_DAYS)
  const [entry] = booked
  if (entry) {
    return booked.length > 1 ? null
      : { tenancyId: entry.tenancyId, target: { type: 'existingDeposit', depositEntryId: entry.id }, light: 'yellow', reason: `Übergabe der Kaution an den Erwerber vom ${germanDate(entry.date)} schon erfasst. Bitte prüfen Sie.` }
  }
  if (!/kaution/i.test(tx.purpose ?? '')) return null
  const held = ctx.tenancies.filter((t) => t.handOverProblem === null
    && depositState({ depositCents: t.depositCents }, ctx.depositEntries.filter((d) => d.tenancyId === t.id)).balanceCents === -tx.amountCents)
  const [t] = held
  return t && held.length === 1 && !t.handOverDoubt
    ? { tenancyId: t.id, target: { type: 'deposit', kind: 'handedOver' }, light: 'yellow', reason: '„Kaution“ im Verwendungszweck, Betrag wie die Kaution, die nach dem Verkauf oder der Übertragung noch bei Ihnen liegt. Bitte prüfen Sie.' }
    : null
}

// #763: Beim Einlesen hat der Vermieter die Rückfrage zu diesem Umsatz beantwortet (Mischkonto, Herkunft unbekannt) und
// ein Mietverhältnis gewählt; `answerTenancyId`/`answerAs` am Umsatz halten das fest. Daraus der Vorschlag, **immer gelb**:
// „Kaution“ als Eingang der Kaution, „Miete“ über dieselbe Regel wie ein Umsatz mit bekannter IBAN (erfasste Zahlung,
// Nachzahlung, Monat laut Zweck), nur nie grün. Gibt es das Mietverhältnis nicht mehr, kein Vorschlag.
function answeredSuggestion(tx: BankTransaction, ctx: MatchContext, takes: (settlementKey: string) => void): Suggestion | null {
  if (tx.answerTenancyId === null || tx.answerAs === null) return null
  const t = ctx.tenancies.find((x) => x.id === tx.answerTenancyId)
  if (t === undefined) return null
  if (tx.answerAs === 'deposit') {
    return { tenancyId: t.id, target: { type: 'deposit', kind: tx.amountCents > 0 ? 'received' : 'refunded' }, light: 'yellow', reason: ANSWERED_DEPOSIT }
  }
  // #1524: „IBAN bekannt“ nur, wenn sie bei diesem Mietverhältnis steht, selbst oder als gemerkter Zahler
  const known = ibanHits(tx, ctx).some((x) => x.id === t.id)
  // Die Antwort „Mieteingang“ steht: ohne die Regeln zur Kaution
  const { depositCents: _deposit, ...asRent } = t
  const inner = suggestInner({ ...tx, reversal: false }, { ...ctx, depositEntries: [] }, asRent, takes, known)
  if (inner === null) return null
  return { ...inner, light: 'yellow', reason: `${ANSWERED_RENT}. ${inner.reason}${inner.light === 'green' ? '. Bitte prüfen Sie.' : ''}` }
}
// Die Antwort kann ein nur bestätigter Vorschlag von Mietfuchs gewesen sein (#1524)
export const ANSWERED_RENT = 'Aus der Rückfrage beim Einlesen'
export const ANSWERED_DEPOSIT = 'Beim Einlesen als Kaution beantwortet'

// Mehr Mietverhältnisse prüft die Aufteilung nicht (2^n Auswahlen); darüber entscheidet der Vermieter.
export const COLLECTIVE_MAX_TENANCIES = 8

// Stufe 2 (#769), Sammelüberweisung: Laufen am Buchungstag mehrere Mietverhältnisse mit der IBAN, kennt das Mietkonto von
// jedem das Soll des Buchungsmonats, passt der Betrag zu keinem einzelnen, und ist ein Eingang genau die Summe der Solls
// einer Auswahl von mindestens zwei, und zwar genau einer Auswahl, schlägt Mietfuchs die Aufteilung vor: je Mietverhältnis ein Teil in Höhe seines Solls, Art
// Miete, immer gelb (der Betrag einer Summe ist ein schwächerer Beleg als eine einzelne Monatsmiete). Ein unbekanntes
// Soll könnte Teil der Summe sein: dann keine. Ist für einen Teil eine Zahlung gleichen Betrags schon erfasst, bis 7 Tage
// entfernt und genau eine nächste, verknüpft der Teil diese; liegt eine nur bis 15 Tage entfernt oder gibt es zwei gleich
// nahe, entscheidet der Vermieter (keine Aufteilung). Kein Monat laut Verwendungszweck, keine Kaution, keine Nachzahlung.
function collectiveSuggestion(tx: BankTransaction, ctx: MatchContext): Suggestion | null {
  if (tx.amountCents <= 0) return null
  const month = tx.bookingDate.slice(0, 7)
  const running = ibanHits(tx, ctx).filter((t) => runsOn(t, tx.bookingDate))
  if (running.length < 2 || running.length > COLLECTIVE_MAX_TENANCIES) return null
  const sollen = running.map((t) => ({ t, cents: ctx.monthlySollCents(t.id, month) }))
  if (sollen.some((x) => x.cents === null)) return null
  const day = dayNumber(tx.bookingDate)
  // Passt der Betrag schon zu einem einzelnen (Soll oder erfasste Zahlung, wie in `lookupTenancy`), ist er keine Summe:
  // Kamen hier zwei gleiche Solls zusammen, bleibt es offen.
  if (sollen.some((x) => x.cents === tx.amountCents)
    || ctx.payments.some((p) => running.some((t) => t.id === p.tenancyId) && p.amountCents === tx.amountCents && !ctx.linkedPaymentIds.has(p.id) && Math.abs(dayNumber(p.date) - day) <= NEARBY_PAYMENT_DAYS)) return null
  const candidates = sollen.filter((x): x is { t: MatchTenancy; cents: number } => x.cents !== null && x.cents > 0)
  const matches: (typeof candidates)[] = []
  for (let mask = 1; mask < 1 << candidates.length; mask++) {
    const chosen = candidates.filter((_, i) => (mask & (1 << i)) !== 0)
    if (chosen.length >= 2 && chosen.reduce((a, x) => a + x.cents, 0) === tx.amountCents) matches.push(chosen)
  }
  const [only] = matches
  if (matches.length !== 1 || only === undefined) return null
  const parts: NonNullable<Suggestion['parts']> = []
  for (const { t, cents } of only) {
    const near = ctx.payments
      .filter((p) => p.tenancyId === t.id && p.amountCents === cents && !ctx.linkedPaymentIds.has(p.id))
      .map((p) => ({ p, distance: Math.abs(dayNumber(p.date) - day) }))
      .filter((c) => c.distance <= NEARBY_PAYMENT_DAYS)
      .sort((a, b) => a.distance - b.distance)
    const [nearest, second] = near
    if (nearest === undefined) {
      parts.push({ tenancyId: t.id, amountCents: cents, target: { type: 'newPayment', kind: 'rent' } })
      continue
    }
    if (nearest.distance > SAME_PAYMENT_DAYS || (second !== undefined && second.distance === nearest.distance)) return null
    parts.push({ tenancyId: t.id, amountCents: cents, target: { type: 'existingPayment', paymentId: nearest.p.id } })
  }
  const first = parts[0]
  if (first === undefined || first.tenancyId === undefined) return null
  return { tenancyId: first.tenancyId, target: first.target, light: 'yellow', reason: COLLECTIVE_REASON, parts }
}

// Stufe 3 (#769), gemerkt aus dem Gebuchten: Entscheiden weder der Betrag (Stufe 1) noch eine Summe (Stufe 2), sieht
// Mietfuchs nach, wohin frühere Eingänge mit derselben IBAN und genau demselben Betrag (bis zum selben Tag, ohne diesen
// Umsatz) gebucht sind. Gingen alle, mindestens einer, ganz als Miete an dasselbe der heute laufenden Mietverhältnisse,
// ist es dieses, Art Miete, **immer gelb**. Nur Miete zählt als Vorbild: Eine Nachzahlung, ein Guthaben oder eine Kaution
// ist ein Einmalbetrag und kein Muster, und eine solche Buchung desselben Betrags spricht gegen die Wiederholung (kein
// Vorschlag); ebenso ein beiseitegelegter, ein nur zum Teil oder auf mehrere Mietverhältnisse gebuchter Eingang. Ein
// noch offener früherer Eingang sagt nichts. Nur genau derselbe Betrag: Ein ähnlicher kann eine andere Forderung sein.
// Kein Speicherfeld: Löst oder löscht der Vermieter die frühere Buchung, verschwindet der Vorschlag von selbst.
function rememberedSuggestion(tx: BankTransaction, ctx: MatchContext): Suggestion | null {
  if (tx.amountCents <= 0 || tx.counterpartyIban === null || ctx.bookedHistory === undefined) return null
  const iban = normalizeIban(tx.counterpartyIban)
  const running = ibanHits(tx, ctx).filter((t) => runsOn(t, tx.bookingDate))
  if (running.length < 2) return null
  const entry = historyByIbanAndAmount(ctx.bookedHistory).get(`${iban}|${tx.amountCents}`)
  if (entry === undefined) return null
  // Die Einträge bis zum Buchungstag; der Umsatz selbst zählt nie (ein teilweise gebuchter steht mit seinen Links darin).
  const count = upTo(entry.dates, tx.bookingDate)
  const verdict = entry.ids.has(tx.id)
    ? verdictOf(entry.items.slice(0, count).filter((b) => b.id !== tx.id))
    : count > 0 ? entry.verdicts[count - 1] : undefined
  if (verdict === undefined || verdict === null) return null
  const tenancy = running.find((t) => t.id === verdict.tenancyId)
  if (tenancy === undefined) return null
  const last = verdict.last
  return {
    tenancyId: tenancy.id, target: { type: 'newPayment', kind: 'rent' }, light: 'yellow',
    reason: `Die IBAN steht bei mehreren Mietverhältnissen; einen Eingang über diesen Betrag haben Sie zuletzt am ${germanDate(last)} so zugeordnet. Bitte prüfen Sie.`,
  }
}
// Was frühere Umsätze sagen: ein Mietverhältnis und der Tag des jüngsten, oder `null` (nicht alle ganz als Miete an
// dasselbe). Ohne Eintrag `undefined`.
type Verdict = { tenancyId: string; last: string } | null
const verdictStep = (before: Verdict | undefined, b: BookedTransaction): Verdict => {
  if (before === null) return null
  const whole = b.links.reduce((a, l) => a + l.cents, 0) === b.amountCents
  const [first] = b.links
  if (b.setAside || !whole || first === undefined || first.tenancyId === null || b.links.some((l) => !l.rent || l.tenancyId !== first.tenancyId)) return null
  if (before !== undefined && before.tenancyId !== first.tenancyId) return null
  return { tenancyId: first.tenancyId, last: before !== undefined && before.last > b.bookingDate ? before.last : b.bookingDate }
}
const verdictOf = (items: readonly BookedTransaction[]): Verdict | undefined => items.reduce<Verdict | undefined>((v, b) => verdictStep(v, b), undefined)
// Anzahl der Tage in der sortierten Liste, die höchstens `day` sind (binäre Suche).
const upTo = (dates: readonly string[], day: string): number => {
  let lo = 0
  let hi = dates.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if ((dates[mid] ?? '') <= day) lo = mid + 1
    else hi = mid
  }
  return lo
}

// Die früheren Umsätze nach IBAN und Betrag, einmal je Liste gebildet (Durchsicht #769, K4: vorher je offenem Umsatz über
// alle gebuchten gesucht und sortiert, 0,6 s bei 1.000 offenen und 5.000 gebuchten). Je Schlüssel nach Buchungstag
// geordnet, mit dem Urteil über jeden Anfang der Liste; `readBankState` reicht je Lesen eine neue Liste.
type HistoryEntry = { items: BookedTransaction[]; dates: string[]; verdicts: (Verdict | undefined)[]; ids: Set<string> }
const historyIndex = new WeakMap<readonly BookedTransaction[], Map<string, HistoryEntry>>()
function historyByIbanAndAmount(history: readonly BookedTransaction[]): Map<string, HistoryEntry> {
  const known = historyIndex.get(history)
  if (known) return known
  const index = new Map<string, HistoryEntry>()
  for (const b of history) {
    if (b.counterpartyIban === null || !(b.setAside || b.links.length > 0)) continue
    const key = `${normalizeIban(b.counterpartyIban)}|${b.amountCents}`
    const list = index.get(key)
    if (list) list.items.push(b)
    else index.set(key, { items: [b], dates: [], verdicts: [], ids: new Set() })
  }
  for (const entry of index.values()) {
    entry.items.sort((x, y) => compareIso(x.bookingDate, y.bookingDate))
    entry.dates = entry.items.map((b) => b.bookingDate)
    entry.ids = new Set(entry.items.map((b) => b.id))
    let v: Verdict | undefined
    entry.verdicts = entry.items.map((b) => (v = verdictStep(v, b)))
  }
  historyIndex.set(history, index)
  return index
}

// ISO-Daten als Text, Zeichen für Zeichen (nie nach der Locale, #70).
const compareIso = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)

// Der Grund ohne Namen; die Seite setzt die Beschriftungen der Mietverhältnisse ein (client/src/bankView.ts).
export const COLLECTIVE_REASON = 'Betrag wie die Monatsmieten dieser Mietverhältnisse zusammen. Bitte prüfen Sie.'

// Innen grün als Monatsmiete (ohne Monat, ohne Teile) oder als erfasste Zahlung: nur das darf bei mehreren
// Mietverhältnissen grün bleiben (Stufe 1); eine erfasste Kautionsbuchung etwa nicht.
const greenByAmount = (inner: Suggestion): boolean => inner.light === 'green' && inner.parts === undefined
  && (inner.target.type === 'existingPayment' || (inner.target.type === 'newPayment' && inner.target.kind === 'rent' && inner.target.designatedMonth === undefined))

// Halbsatz, wenn der Betrag auch einem anderen Mietverhältnis mit dieser IBAN gehören kann (Durchsicht M1, M2, M2b).
export const OTHER_DOUBT = 'Die IBAN steht auch bei einem anderen Mietverhältnis, und der Betrag könnte zu diesem gehören, etwa als Miete eines anderen Monats, Kaution, Nachzahlung oder Rückstand. Bitte prüfen Sie.'

// Der Grund eines Vorschlags, bei dem der Betrag unter mehreren Mietverhältnissen mit derselben IBAN entschieden hat.
function byAmountReason(inner: Suggestion): string {
  const several = 'Die IBAN steht bei mehreren Mietverhältnissen'
  if (inner.light === 'green' && inner.target.type === 'newPayment') return `${several}; der Betrag passt nur zur Monatsmiete dieses Mietverhältnisses. Bitte prüfen Sie.`
  if (inner.light === 'green') return `${several}; ${inner.reason}. Bitte prüfen Sie.`
  return `${several}. ${inner.reason}`
}

// Die Zahlungen des Mietverhältnisses, gegen die eine Rückgabe geprüft wird (Regel 9): gebuchte und vorgeschlagene. Den Monat
// nennt die Zahlung selbst oder ihr Zweck (die Notiz).
const earlierPayments = (ctx: MatchContext, tenancyId: string): EarlierPayment[] => [
  ...ctx.payments.filter((p) => p.tenancyId === tenancyId).map((p) => ({ date: p.date, amountCents: p.amountCents, kind: p.kind, month: p.designatedMonth ?? monthInPurpose(p.note ?? '', p.date) })),
  ...(ctx.proposedPayments ?? []).filter((p) => p.tenancyId === tenancyId),
]
// Was nach dem Buchen einer Rückgabe offen bleibt: meist das Entgelt der Banken
const isRestOfReturn = (tx: BankTransaction, ctx: MatchContext): boolean =>
  tx.amountCents < 0 && -tx.amountCents <= RETURN_FEE_CENTS && (ctx.bookedHistory ?? []).some((b) => b.id === tx.id && b.links.some((l) => l.rent))

// Regel 9. `payout`: Betrag oder Zweck sprechen für eine Auszahlung. `undefined`: keine Rückgabe, `null`: Rückfrage.
function returnSuggestion(tx: BankTransaction, ctx: MatchContext, t: MatchTenancy, payout: boolean): Suggestion | null | undefined {
  if (tx.amountCents >= 0 || !(tx.reversal || namesReturn(tx.purpose ?? ''))) return undefined
  if (isRestOfReturn(tx, ctx)) return null
  // Schon erfasst ohne das Entgelt, etwa nach dem Zurücknehmen und neuen Einlesen des Auszugs. Den vollen Betrag nimmt Regel 2.
  const day = dayNumber(tx.bookingDate)
  const recorded = ctx.payments.filter((p) => p.tenancyId === t.id && p.kind === 'rent' && p.amountCents < 0 && !ctx.linkedPaymentIds.has(p.id)
    && tx.amountCents < p.amountCents && p.amountCents - tx.amountCents <= RETURN_FEE_CENTS && Math.abs(dayNumber(p.date) - day) <= SAME_PAYMENT_DAYS)
  const [known] = recorded
  if (known && recorded.length === 1) {
    const target: LinkTarget = { type: 'existingPayment', paymentId: known.id }
    return { tenancyId: t.id, target, light: 'yellow', parts: [{ amountCents: known.amountCents, target }],
      reason: `Rückgabe vom ${germanDate(known.date)} über ${euro(-known.amountCents)} schon erfasst. Die übrigen ${euro(known.amountCents - tx.amountCents)} sind vermutlich das Entgelt der Bank und bleiben offen. Bitte prüfen Sie.` }
  }
  const found = returnedPayment(earlierPayments(ctx, t.id), -tx.amountCents, tx.bookingDate, returnReference(tx.purpose ?? '', tx.bookingDate))
  if (payout && !tx.reversal) return found === null ? undefined : null
  if (found === null || /kaution/i.test(tx.purpose ?? '')) return null
  const { payment, feeCents, laterRent, sure, twice } = found
  // #1532: Der Monat der Miete, nur wo er sicher ist (returns.ts). Mit ihm macht das Mietkonto genau diese Zahlung ungeschehen
  // (rentAllocation.ts), auch am selben Tag und nach späteren Mieten. Nur im Mietverhältnis, sonst lehnte das Buchen ihn ab.
  const named = found.month
  const month = named !== null && named >= t.start.slice(0, 7) && (t.end === null || named <= t.end.slice(0, 7)) ? named : null
  const target: LinkTarget = { type: 'newPayment', kind: 'rent', ...(month === null ? {} : { designatedMonth: month }) }
  // Ohne Monat bucht der Rechenkern am selben Tag die Rücknahme zuerst, sie trifft also einen früheren Monat
  const sameDay = payment.date === tx.bookingDate
  const byHand = ctx.payments.find((p) => p.tenancyId === t.id && p.kind === 'rent' && p.amountCents === -payment.amountCents && !ctx.linkedPaymentIds.has(p.id) && Math.abs(dayNumber(p.date) - day) <= RECORDED_RETURN_DAYS)
  const hint = byHand ? ` Am ${germanDate(byHand.date)} ist schon eine Rückgabe über denselben Betrag erfasst; ist es dieselbe, buchen Sie diese nicht noch einmal.` : ''
  // Mit Monat ohne Aussage, welcher danach offen ist: Eine spätere Miete ohne Monat rückt auf ihn nach.
  const reopened = month !== null ? `Diese Zahlung zählt danach im Mietkonto nicht mehr, der Betrag ist wieder offen.${laterRent ? ' Spätere Mieten, die keinen Monat nennen, zählen dann zuerst für ältere Monate.' : ''}`
    : `Der Betrag ist danach im Mietkonto wieder offen${sure && sameDay ? '. Weil Miete und Rückgabe am selben Tag stehen, kann er dort bei einem früheren Monat offen sein; die Summe stimmt' : laterRent || !sure ? ', und zwar bei den zuletzt bezahlten Monaten' : ''}.`
  const which = sure ? `Rückgabe der Miete vom ${germanDate(payment.date)}${named === null ? '' : ` (${purposeMonthLabel(named)})`}:`
    : `Rückgabe einer Miete über ${euro(payment.amountCents)}. Für welchen Monat, ist nicht sicher: Es passen mehrere Mieten, oder der Verwendungszweck ist nicht eindeutig.`
  const why = sure ? (twice ? ' Für denselben Monat ist eine weitere Zahlung erfasst.' : ' Für welchen Monat sie war, ist nicht zu erkennen.') : ''
  const choose = named !== null ? '' : `${why} Wählen Sie den Monat der zurückgegangenen Miete bei „Für Monat (laut Verwendungszweck)“, sonst steht womöglich ein falscher Monat offen.`
  const reason = `${which} ${reopened}${choose}${hint}`
  return {
    tenancyId: t.id, target, light: 'yellow',
    reason: feeCents === 0 ? `${reason} Bitte prüfen Sie.` : `${reason} Die übrigen ${euro(feeCents)} sind vermutlich das Entgelt der Bank und bleiben offen. Bitte prüfen Sie.`,
    ...(feeCents === 0 ? {} : { parts: [{ amountCents: -payment.amountCents, target }] }),
  }
}

// Der nächste von Hand erfasste Eintrag, höchstens 15 Tage entfernt; `null`, wenn keiner oder zwei gleich nahe
function nearestTo<T extends { date: string }>(tx: BankTransaction, list: readonly T[]): T | null {
  const distance = (x: T): number => Math.abs(dayNumber(x.date) - dayNumber(tx.bookingDate))
  const [first, second] = list.filter((x) => distance(x) <= NEARBY_PAYMENT_DAYS).sort((a, b) => distance(a) - distance(b))
  return first === undefined || (second !== undefined && distance(second) === distance(first)) ? null : first
}
const unlinkedOf = (tx: BankTransaction, ctx: MatchContext, tenancyId: string): Payment[] =>
  ctx.payments.filter((p) => p.tenancyId === tenancyId && p.amountCents === tx.amountCents && !ctx.linkedPaymentIds.has(p.id))

// Regel 9: Die zurückgekommene eigene Überweisung ist schon von Hand erfasst (nicht als Miete): gelb verknüpfen, sonst stünde sie
// nach dem Buchen doppelt da. `null`: Rückfrage
function recordedReturnOfPayout(tx: BankTransaction, ctx: MatchContext, t: MatchTenancy): Suggestion | null {
  const linked = (target: LinkTarget, what: string, date: string, more = ''): Suggestion => ({ tenancyId: t.id, target, light: 'yellow',
    reason: `${what} vom ${germanDate(date)} über denselben Betrag schon erfasst. Der Umsatz ist vermutlich eine eigene Überweisung, die zurückkam.${more} Bitte prüfen Sie, ob es dieselbe ist.` })
  const payments = unlinkedOf(tx, ctx, t.id).filter((p) => p.kind !== 'rent').map((p) => ({ date: p.date,
    suggestion: linked({ type: 'existingPayment', paymentId: p.id }, 'Zahlung', p.date, p.kind === 'settlement' && !p.designatedSettlement ? ` ${SETTLEMENT_RETURNED}` : '') }))
  const deposits = ctx.depositEntries.filter((d) => d.tenancyId === t.id && d.kind === 'received' && d.amountCents === tx.amountCents && !ctx.linkedDepositEntryIds.has(d.id))
    .map((d) => ({ date: d.date, suggestion: linked({ type: 'existingDeposit', depositEntryId: d.id }, 'Kautionsbuchung', d.date) }))
  return nearestTo(tx, [...payments, ...deposits])?.suggestion ?? null
}

// `null`: eine Rückgabe ohne eindeutige Miete (Regel 9), der Vermieter entscheidet
function suggestInner(tx: BankTransaction, ctx: MatchContext, t: MatchTenancy, takes: (settlementKey: string) => void, ibanKnown = true): Suggestion | null {
  const amountLike = ibanKnown ? 'IBAN bekannt, Betrag wie' : 'Betrag wie'
  const day = dayNumber(tx.bookingDate)
  const sinceStart = day - dayNumber(t.start)
  const soll = ctx.monthlySollCents(t.id, tx.bookingDate.slice(0, 7))
  const { suggestion: byPurpose, withRent, named: namedClaims } = namedClaimSuggestion(tx, ctx, t)
  // Nennt der Zweck eine Forderung (Regel 8), ist nur eine erfasste Zahlung auf genau diese dieselbe, keine Miete und keine
  // auf eine andere Forderung (Durchsicht zu PR #1229). Nennt er keine einzelne, jede Zahlung auf eine Forderung.
  const mayBeSame = (p: Payment): boolean => byPurpose === null
    || (p.kind === 'tenantClaim' && (namedClaims.size === 0 || (typeof p.designatedClaim === 'string' && namedClaims.has(p.designatedClaim))))
  const entries = ctx.depositEntries.filter((d) => d.tenancyId === t.id)
  // Eine Kaution als Bürgschaft oder verpfändetes Sparbuch kommt nie als Geld aufs Konto (Durchsicht 642/2).
  const moneyDeposit = t.depositCents !== undefined && t.depositCents > 0 && t.depositForm !== 'pledged' && t.depositForm !== 'guarantee'
  const depositMissingCents = (t.depositCents ?? 0) - depositState({ depositCents: t.depositCents }, entries).receivedCents
  const depositOpenCents = Math.max(0, depositMissingCents - (ctx.proposedDepositCents?.(t.id) ?? 0))
  const settledInStock = entries.length === 0 && (t.depositStatus === 'erhalten' || t.depositStatus === 'zurückgezahlt')
  // Regel 10: Der Zweck nennt die Kaution, und sie ist noch offen. In den ersten Monaten jeder Betrag, danach nur die Höhe der Miete.
  const depositDue = byPurpose === null && tx.amountCents > 0 && moneyDeposit && !settledInStock && depositMissingCents > 0
  const depositOpen = depositDue && tx.amountCents <= depositOpenCents
  const saysDeposit = depositDue && /kaution/i.test(tx.purpose ?? '')
  const saysRent = NAMES_RENT.test(tx.purpose ?? '')
  const namedDeposit = depositOpen && saysDeposit && !(saysRent && soll === tx.amountCents) && (soll === tx.amountCents || (sinceStart >= -DEPOSIT_WINDOW_DAYS && sinceStart <= DEPOSIT_RATE_DAYS))
  // Regel 9: Die eigene Überweisung kam zurück, Rückfrage oder gelb verknüpfen. Vor Regel 2, sonst stünde sie grün mit einer erfassten Miete verknüpft da
  if (tx.amountCents > 0 && tx.reversal) return recordedReturnOfPayout(tx, ctx, t)
  // Regel 2: schon erfasst.
  const candidates = ctx.payments
    // Regel 10: eine Miete über denselben Betrag ist nicht dieser Eingang, außer sie nennt selbst die Kaution (als Miete gebucht)
    .filter((p) => mayBeSame(p) && p.tenancyId === t.id && p.amountCents === tx.amountCents && !ctx.linkedPaymentIds.has(p.id) && !(namedDeposit && !/kaution/i.test(p.note ?? '')))
    .map((p) => ({ p, distance: Math.abs(dayNumber(p.date) - day) }))
    .filter((c) => c.distance <= SAME_PAYMENT_DAYS)
    .sort((a, b) => a.distance - b.distance)
  const [nearest, second] = candidates
  const tie = nearest !== undefined && second !== undefined && second.distance === nearest.distance
  if (nearest && !tie && saysDeposit) {
    return { tenancyId: t.id, target: { type: 'existingPayment', paymentId: nearest.p.id }, light: 'yellow', reason: `Zahlung vom ${germanDate(nearest.p.date)} schon erfasst, der Verwendungszweck nennt aber die Kaution. Bitte prüfen Sie.` }
  }
  if (nearest && !tie) {
    return { tenancyId: t.id, target: { type: 'existingPayment', paymentId: nearest.p.id }, light: 'green', reason: `Zahlung vom ${germanDate(nearest.p.date)} schon erfasst` }
  }
  const yellow = (target: LinkTarget, reason: string): Suggestion => ({ tenancyId: t.id, target, light: 'yellow', reason })
  if (tie) return yellow(byPurpose?.target ?? { type: 'newPayment', kind: 'rent' }, 'Zwei erfasste Zahlungen passen. Bitte wählen Sie.')
  // Regel 2 für die Kaution (Durchsicht I2): eine von Hand erfasste Kautionsbuchung gleicher Richtung und gleichen Betrags.
  const depositKind = tx.amountCents > 0 ? 'received' : 'refunded'
  const deposits = ctx.depositEntries
    .filter((d) => d.tenancyId === t.id && d.kind === depositKind && d.amountCents === Math.abs(tx.amountCents) && !ctx.linkedDepositEntryIds.has(d.id))
    .map((d) => ({ d, distance: Math.abs(dayNumber(d.date) - day) }))
    .filter((c) => c.distance <= SAME_PAYMENT_DAYS)
    .sort((a, b) => a.distance - b.distance)
  const [nearestDeposit, secondDeposit] = deposits
  if (byPurpose === null && nearestDeposit && !(secondDeposit && secondDeposit.distance === nearestDeposit.distance)) {
    return { tenancyId: t.id, target: { type: 'existingDeposit', depositEntryId: nearestDeposit.d.id }, light: 'green', reason: `Kautionsbuchung vom ${germanDate(nearestDeposit.d.date)} schon erfasst` }
  }
  // Regel 3: Art.
  if (byPurpose === null && tx.amountCents > 0 && moneyDeposit && tx.amountCents === t.depositCents && soll !== tx.amountCents
    && tx.amountCents <= depositOpenCents && Math.abs(day - dayNumber(t.start)) <= DEPOSIT_WINDOW_DAYS) {
    return yellow({ type: 'deposit', kind: 'received' }, 'Betrag wie die vereinbarte Kaution, nahe dem Mietbeginn')
  }
  const settlementMatch = (account: RentAccount | null) =>
    ctx.openSettlements && !/kaution/i.test(tx.purpose ?? '') ? matchSettlement(tx, ctx.openSettlements(t.id), account, soll) : null
  // Regel 4, zuerst (Durchsicht 642/3): Eine erfasste Zahlung gleichen Betrags in der Nähe geht jedem weiteren Vorschlag vor,
  // auch beim Ausgang (Integrationsdurchsicht 0.27.0, S1): Eine erfasste Erstattung (#1086, „Erstattung anlegen“) bekäme
  // sonst den Vorschlag „Abrechnung“ und stünde nach dem Buchen doppelt im Mietkonto.
  const nearby = ctx.payments
    .filter((p) => p.tenancyId === t.id && p.amountCents === tx.amountCents && !ctx.linkedPaymentIds.has(p.id))
    .map((p) => ({ p, distance: Math.abs(dayNumber(p.date) - day) }))
    .filter((c) => c.distance <= NEARBY_PAYMENT_DAYS)
    .sort((a, b) => Number(mayBeSame(b.p)) - Number(mayBeSame(a.p)) || a.distance - b.distance)[0]
  // Regel 8 geht jeder erfassten Zahlung in der Nähe vor, auch einer auf dieselbe Forderung: Auf sie kommt nie mehr, als offen ist.
  if (byPurpose) {
    if (!nearby) return byPurpose
    const recorded = `Am ${germanDate(nearby.p.date)} ist schon eine ${mayBeSame(nearby.p) ? '' : 'andere '}Zahlung über denselben Betrag erfasst.`
    return { ...byPurpose, reason: `${byPurpose.reason} ${recorded}${mayBeSame(nearby.p) ? ' Bitte prüfen Sie, ob es dieselbe ist.' : ''}` }
  }
  if (saysDeposit && saysRent && !withRent && !nearby && soll !== null && soll > 0 && depositOpenCents > 0 && tx.amountCents === soll + depositOpenCents) {
    return { ...yellow({ type: 'newPayment', kind: 'rent' }, 'Der Verwendungszweck nennt Miete und Kaution, und der Betrag ist beides zusammen. Bitte prüfen Sie die Aufteilung.'),
      parts: [{ amountCents: soll, target: { type: 'newPayment', kind: 'rent' } }, { amountCents: depositOpenCents, target: { type: 'deposit', kind: 'received' } }] }
  }
  if (namedDeposit && !withRent) {
    const why = '„Kaution“ im Verwendungszweck, und die vereinbarte Kaution ist noch nicht ganz eingegangen'
    return yellow({ type: 'deposit', kind: 'received' }, nearby ? `${why}. Am ${germanDate(nearby.p.date)} ist schon eine Zahlung über denselben Betrag erfasst. Bitte prüfen Sie, ob es dieselbe ist.` : why)
  }
  if (nearby) {
    // Durchsicht S-a: Eine erfasste Erstattung auf eine Forderung wird verknüpft (gelb); eine neue Zahlung derselben Art
    // erstattete doppelt, und die Forderung stünde wieder offen.
    if (tx.amountCents < 0 && nearby.p.kind === 'tenantClaim') {
      return yellow({ type: 'existingPayment', paymentId: nearby.p.id }, `Am ${germanDate(nearby.p.date)} ist die Erstattung über denselben Betrag schon erfasst. Bitte prüfen Sie, ob es dieselbe ist.`)
    }
    // #1035 (Durchsicht des Entwurfs S3): Ist die erfasste eine Zahlung auf eine Forderung, schlägt der Umsatz dieselbe Art vor.
    // Ein Ausgang sonst wie bisher als Abrechnung, wenn die erfasste eine ist.
    const target: LinkTarget = nearby.p.kind === 'tenantClaim' && nearby.p.designatedClaim ? { type: 'newPayment', kind: 'tenantClaim', designatedClaim: nearby.p.designatedClaim }
      : tx.amountCents < 0 && nearby.p.kind === 'settlement' ? { type: 'newPayment', kind: 'settlement' } : { type: 'newPayment', kind: 'rent' }
    return yellow(target, `Am ${germanDate(nearby.p.date)} ist schon eine Zahlung über denselben Betrag erfasst. Bitte prüfen Sie, ob es dieselbe ist.`)
  }
  if (withRent) return withRent
  // #1035, #900: genau der offene Betrag genau einer sonstigen Forderung. Beim Ausgang (Integrationsdurchsicht 0.27.0, S1)
  // die Erstattung einer zu viel gezahlten (offen unter 0, #1086), vor dem Guthaben der Abrechnung.
  const claimHits = (ctx.openTenantClaims?.(t.id) ?? []).filter((c) => c.openCents === tx.amountCents)
  const [claimHit] = claimHits
  const oneClaim = claimHits.length === 1 && claimHit !== undefined ? claimHit : null
  // Durchsicht S-b: dieselben Schutzregeln wie beim Guthaben: „Kaution“ im Zweck, oder nach dem Auszug genau die Kaution,
  // die noch beim Vermieter liegt.
  const refundBalance = depositState({ depositCents: t.depositCents }, entries).balanceCents
  const depositFirst = /kaution/i.test(tx.purpose ?? '') || (t.end !== null && tx.bookingDate > t.end && refundBalance === -tx.amountCents)
  // Nennt der Zweck die Kaution, ist der Ausgang kein Guthaben der Abrechnung (Systemprüfung): auch ohne Buchung, wenn nur
  // die Stammdaten die Kaution führen. Der Stand wird beim Buchen geprüft (linkPlan.ts nennt dann den Weg zum Eingang).
  // Wie beim Eingang entscheidet der Zweck nur über die Art, und nur bei einer vereinbarten Geldkaution.
  // Nicht, wenn laut Buchungen nichts mehr beim Vermieter liegt (Durchsicht): Das Buchen lehnte dann nur ab.
  // Geht der Regel 9 vor, solange nicht die Bank die Rückgabe kennzeichnet („Rücküberweisung Kaution“, auch in Miethöhe).
  const refundsDeposit = moneyDeposit && /kaution/i.test(tx.purpose ?? '') && (entries.length === 0 || refundBalance > 0)
  if (tx.amountCents < 0 && (tx.reversal || !refundsDeposit)) {
    const returned = returnSuggestion(tx, ctx, t, namesPayout(tx.purpose ?? '') || depositFirst || oneClaim !== null || settlementMatch(null)?.type === 'settlement')
    if (returned !== undefined) return returned
  }
  if (tx.amountCents < 0 && oneClaim && !depositFirst) {
    return yellow({ type: 'newPayment', kind: 'tenantClaim', designatedClaim: oneClaim.designation }, `Betrag wie die Erstattung zur zu viel gezahlten Forderung „${oneClaim.label}“. Bitte prüfen Sie.`)
  }
  if (tx.amountCents < 0) {
    const balance = depositState({ depositCents: t.depositCents }, entries).balanceCents
    // #308: Ein Ausgang in Höhe des offenen Guthabens ist dessen Auszahlung; gleicht er zugleich der Kaution, die nach dem
    // Auszug noch beim Vermieter liegt, bleibt es bei der Rückzahlung der Kaution.
    const payout = settlementMatch(null)
    if (payout?.type === 'settlement' && !(t.end !== null && tx.bookingDate > t.end && balance === -tx.amountCents)) {
      takes(payout.settlement.key)
      // #790, vierte Durchsicht S2: Ohne eigenes Ergebnis (nur nachgezahlte Vorauszahlungen) nimmt `guardPayment` keine
      // Bestimmung an; die Zahlung tilgt dann ohne sie (wie `claimPaymentForm` im Client).
      const s = payout.settlement
      const later = (s.laterPrepaymentCents ?? 0) > 0
      return yellow({ type: 'newPayment', kind: 'settlement', ...designatedFor(s) },
        later ? `Betrag wie der offene Betrag zugunsten des Mieters aus der ${s.label} (darin nachgezahlte Vorauszahlungen)`
          : s.dueCents > 0 ? `Betrag wie der zu erstattende Betrag aus der ${s.label} (Nachzahlung zu viel gezahlt)`
            : s.dueCents === 0 ? `Betrag wie der zu erstattende Betrag aus der ${s.label} (zu viel gezahlt)` : `Betrag wie das offene Guthaben aus der ${s.label}`)
    }
    if (t.end !== null && tx.bookingDate > t.end && balance > 0) return yellow({ type: 'deposit', kind: 'refunded' }, 'Auszahlung nach dem Auszug, die Kaution liegt noch bei Ihnen')
    if (refundsDeposit) return yellow({ type: 'deposit', kind: 'refunded' }, '„Kaution“ im Verwendungszweck')
    // Nennt weder Bank noch Zweck die Rückgabe (auch Umsätze, die vor #1512 eingelesen sind), bleibt der Betrag als Hinweis
    const likeRent = returnedPayment(earlierPayments(ctx, t.id), -tx.amountCents, tx.bookingDate, { month: null, paidOn: null, debit: false, silent: true })
    const fee = likeRent === null ? 0 : likeRent.feeCents
    // Mit Entgelt passt der Betrag nur ungefähr: Nennt der Zweck ein Guthaben oder ist die Miete länger als acht Wochen her, sagt er nichts
    const unlikely = likeRent === null || (fee > 0 && (namesPayout(tx.purpose ?? '') || !isRecent(likeRent.payment.date, tx.bookingDate)))
    const hint = unlikely ? '' : fee === 0 ? '. Ging eine Miete zurück, wählen Sie die Art „Miete“.'
      : `. Ging eine Miete über ${euro(likeRent.payment.amountCents)} zurück, wählen Sie die Art „Miete“ und buchen Sie nur diesen Betrag; die übrigen ${euro(fee)} sind dann vermutlich das Entgelt der Bank.`
    return yellow({ type: 'newPayment', kind: 'settlement' }, `Auszahlung an den Mieter, etwa ein Guthaben aus der Abrechnung${hint}`)
  }
  // Eine Rate der Kaution (Praxistest vor 0.18.0): Eine Geldkaution darf in drei Raten kommen (§ 551 Abs. 2 BGB). Nur in
  // den ersten Monaten, nur solange die vereinbarte nicht ganz eingegangen ist (laut Buchungen; ohne Buchung nicht, wenn die
  // Stammdaten sie schon als erhalten führen) und nur, wenn der Betrag weder dem Soll dieses noch dem des Folgemonats
  // gleicht (ohne Soll vor dem Beginn, anteilig im ersten Monat; Durchsicht 642/1). Dann ist ein Drittel
  // ein Vorschlag „Kaution erhalten“, gelb. „Kaution“ im Zweck steht oben (Regel 10).
  if (depositOpen
    && sinceStart >= -DEPOSIT_WINDOW_DAYS && sinceStart <= DEPOSIT_RATE_DAYS
    && soll !== tx.amountCents && ctx.monthlySollCents(t.id, nextMonth(tx.bookingDate)) !== tx.amountCents) {
    if (Math.abs(tx.amountCents * 3 - (t.depositCents ?? 0)) <= 2) return yellow({ type: 'deposit', kind: 'received' }, 'Betrag wie eine Rate der vereinbarten Kaution (ein Drittel)')
  }
  // #308: Nachzahlung am Betrag, nur mit bekanntem Mietkonto (sonst lässt sich „sonst ausgeglichen“ nicht sagen).
  const account = ctx.rentAccount?.(t.id, tx.bookingDate.slice(0, 7)) ?? null
  const owed = account ? settlementMatch(account) : null
  // Eine Teilzahlung reserviert nichts: Der Rest bleibt offen, ein weiterer Umsatz kann ihn begleichen.
  if (owed && owed.type !== 'partial') takes(owed.settlement.key)
  if (owed?.type === 'settlement') {
    return yellow({ type: 'newPayment', kind: 'settlement', ...designatedFor(owed.settlement) },
      `Betrag wie ${owed.asLetter ? `die Nachzahlung laut der ${owed.settlement.label}` : owedText(owed.settlement, 'wie')}; ${ctx.rentElsewhere?.(t.id, tx.bookingDate.slice(0, 7)) ? 'die Mieten führt ein anderes Programm' : 'das Mietkonto ist sonst ausgeglichen'}`)
  }
  if (owed?.type === 'partial') {
    const s = owed.settlement
    return yellow({ type: 'newPayment', kind: 'settlement', ...(s ? designatedFor(s) : {}) },
      s ? `Teilzahlung auf ${owedText(s, 'auf')} (${euro(s.openCents)}); die Miete des Monats ist bezahlt` : 'Teilzahlung auf eine offene Nachzahlung aus der Abrechnung; die Miete des Monats ist bezahlt. Bitte prüfen Sie, für welche Abrechnung.')
  }
  if (owed?.type === 'split') {
    const settlementTarget: LinkTarget = { type: 'newPayment', kind: 'settlement', ...designatedFor(owed.settlement) }
    const cents = owed.asLetter ? owed.settlement.dueCents : owed.settlement.openCents
    return {
      ...yellow(settlementTarget, `Betrag wie Monatsmiete (${euro(owed.rentCents)}) und ${owed.asLetter ? `Nachzahlung laut der ${owed.settlement.label}` : owedText(owed.settlement, 'und')} (${euro(cents)}); das Mietkonto ist sonst ausgeglichen`),
      parts: [{ amountCents: owed.rentCents, target: { type: 'newPayment', kind: 'rent' } }, { amountCents: cents, target: settlementTarget }],
    }
  }
  // Regel 6: der Monat laut Verwendungszweck, nur bei genau der Miete dieses Monats, nur im Mietverhältnis und nur, wenn
  // er an der Tilgung etwas ändert.
  const named = monthInPurpose(tx.purpose ?? '', tx.bookingDate)
  if (named !== null && named >= t.start.slice(0, 7) && (t.end === null || named <= t.end.slice(0, 7)) && ctx.monthlySollCents(t.id, named) === tx.amountCents
    && ctx.monthChangesNothing?.(t.id, tx, named) !== true) {
    return yellow({ type: 'newPayment', kind: 'rent', designatedMonth: named }, `Der Verwendungszweck nennt ${purposeMonthLabel(named)}. Bitte prüfen Sie den Monat.`)
  }
  // Beim Eingang (Kleinreparatur), aber nicht das Soll oder ein Teil davon: gelb, denn der Betrag allein ist ein schwacher Beleg.
  if (oneClaim && soll !== tx.amountCents && !sollParts(ctx, t.id, tx.bookingDate.slice(0, 7)).some((x) => x.cents === tx.amountCents)) {
    return yellow({ type: 'newPayment', kind: 'tenantClaim', designatedClaim: oneClaim.designation }, `Betrag wie die offene Forderung „${oneClaim.label}“. Bitte prüfen Sie.`)
  }
  if (soll === null) return yellow({ type: 'newPayment', kind: 'rent' }, 'Für diesen Monat kennt das Mietkonto kein Soll')
  // Regel 10, ohne das Wort. Ein Eingang, der die Kaution nennt oder anders gebucht ist, ist kein Zwilling.
  const twin = soll === tx.amountCents && depositOpen && tx.amountCents === t.depositCents && Math.abs(sinceStart) <= DEPOSIT_WINDOW_DAYS && (ctx.bookedHistory ?? []).some((b) =>
    b.id !== tx.id && b.amountCents === tx.amountCents && !b.setAside && b.counterpartyIban !== null && tx.counterpartyIban !== null && normalizeIban(b.counterpartyIban) === normalizeIban(tx.counterpartyIban)
    && Math.abs(dayNumber(b.bookingDate) - day) <= NEARBY_PAYMENT_DAYS && !/kaution/i.test(b.purpose ?? '') && b.links.every((l) => l.rent && l.tenancyId === t.id))
  if (soll === tx.amountCents && saysDeposit) {
    return yellow({ type: 'newPayment', kind: 'rent' }, 'Der Verwendungszweck nennt eine Kaution, und die vereinbarte ist noch nicht vollständig eingegangen. Bitte prüfen Sie, ob es die Miete oder die Kaution ist.')
  }
  if (twin) return yellow({ type: 'newPayment', kind: 'rent' }, 'Zwei gleiche Eingänge nahe dem Mietbeginn, und die Kaution in dieser Höhe ist noch offen. Bitte prüfen Sie, ob dieser die Kaution ist.')
  if (soll === tx.amountCents) return { tenancyId: t.id, target: { type: 'newPayment', kind: 'rent' }, light: 'green', reason: `${amountLike} Monatsmiete` }
  // Regel 7 (#890): genau ein getrennt überwiesener Teil. Sind beide Teile gleich, sagt der Grund beides.
  const parts = sollParts(ctx, t.id, tx.bookingDate.slice(0, 7)).filter((x) => x.cents === tx.amountCents)
  if (parts.length > 0) return { tenancyId: t.id, target: { type: 'newPayment', kind: 'rent' }, light: 'green', reason: `${amountLike} ${parts.map((x) => x.label).join(' oder ')}` }
  return yellow({ type: 'newPayment', kind: 'rent' }, `Betrag weicht vom Soll ab (${euro(soll)})`)
}

