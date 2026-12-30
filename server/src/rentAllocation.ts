// Tilgung der Mietzahlungen nach § 366 BGB (#312, Entwurf docs/superpowers/specs/2026-10-30-steuer-zufluss-design.md,
// E2/E3): eine reine Funktion, die jede Mietzahlung eines Mietverhältnisses auf die Bestandteile des Monats-Solls
// verteilt. **Eine Rechnung für Mietkonto und Steuer**: Das Mietkonto (#281) liest Status und Salden nur über
// `monthCoverage` und `openingBalance`, die Steuer (#312 PR 2) ordnet die Teile den Zeilen der Anlage V zu. Die
// Funktion fragt nie nach „heute“, nie nach dem Bundesland und nie nach Frist oder Versand einer Abrechnung; sie
// folgt reproduzierbar aus Zahlungen und Soll.
//
// **Kein Import aus calc.ts** (Wächter in rentAllocation.test.ts): calc.ts importiert diese Datei, ein Import zurück
// ergäbe einen ESM-Zyklus. Das Monats-Soll kommt deshalb aus shared/monthRate.ts, Rest-Cent und Reihenfolge aus
// apportion.ts.
//
// **Rechtsgrundlage.** Bestimmt der Mieter bei der Zahlung, welche Schuld getilgt wird, gilt das (§ 366 Abs. 1 BGB).
// Sonst zuerst die fällige Schuld, unter mehreren fälligen die mit geringerer Sicherheit, dann die ältere, bei
// gleichem Alter verhältnismäßig (§ 366 Abs. 2 BGB). Für die Bestandteile der Bruttomiete: BGH, Urteil vom 21.03.2018,
// VIII ZR 68/17, BGHZ 218, 139, und die Parallelentscheidung VIII ZR 84/17 vom selben Tag, dort
// - Rn. 53: § 366 Abs. 2 BGB analog; die Vorauszahlung ist die unsicherere Forderung, weil sie „nach Eintritt der
//   Abrechnungsreife oder erfolgter Abrechnung grundsätzlich nicht mehr geltend gemacht werden kann“;
// - Rn. 54: Anrechnung stets auf die ältesten Rückstände;
// - Rn. 56: Ist eine Zahlung einem Zeitraum zugeordnet, zuerst dessen Vorauszahlung, dann dessen Nettomiete, ein
//   Überschuss auf die ältesten Vorauszahlungen, dann die ältesten Nettomieten;
// - Rn. 57: Ohne Zuordnung in absteigendem Alter zuerst alle Vorauszahlungen, dann die Nettomieten.
// Volltext über gesetze.co gelesen am 30.10.2026.
//
// **Auslegungen von Mietfuchs** (Entwurf E2):
// - Klasse A (geringere Sicherheit) sind Vorauszahlung und Heizvorauszahlung, Klasse B Kaltmiete, Pauschale und der
//   Stellplatz als eigener Posten (#829). Die Pauschale wird nie abgerechnet und ist wie die Kaltmiete fester Teil der
//   Miete; ebenso der Stellplatz, denn Wohnung und Stellplatz in einem Vertrag sind ein Mietverhältnis, die getrennte
//   Angabe legt nur die Kalkulation offen (BGH, Beschluss vom 22.10.2024, VIII ZR 249/23, Rn. 25, 26).
// - Innerhalb einer Klasse und eines Monats verhältnismäßig nach dem Offenen (§ 366 Abs. 2 letzter Halbsatz), über
//   `largestRemainder` mit dem Namen des Bestandteils als Schlüssel.
// - Fällig ist ein Monat bei einer Zahlung am Tag d, wenn d ≥ der Erste des Monats: § 556b Abs. 1 BGB nennt den
//   Beginn als Leistungszeit, der dritte Werktag ist die Grenze der Pünktlichkeit; so hängt die Tilgung weder am
//   Bundesland noch an Feiertagen.
// - Noch nicht fällige Monate deckt ein Rest Monat für Monat in die Zukunft, je Monat A vor B (§ 366 Abs. 2 ordnet nur
//   fällige Schulden untereinander), bis zum Ende des Mietverhältnisses, nur bei offenem Ende höchstens
//   `FUTURE_MONTHS` Monate nach dem Monat der Zahlung. Was dann bleibt, ist ohne Forderung (`unallocated`).
// - Eine negative Mietzahlung (Rücklastschrift, Rückzahlung einer Überzahlung) nimmt die zuletzt vorgenommenen
//   Zuordnungen zurück (Stapel, zuletzt zuerst; ein Teil ohne Forderung liegt oben). Ein Eintrag des Stapels ist, was
//   eine Zahlung einer Klasse in einem Monat getilgt hat; eine Teilrücknahme nimmt daraus im Verhältnis der Teile
//   zurück (`largestRemainder`), denn verhältnismäßig wurde auch getilgt. Rechtlich wäre die Zuordnung genau der
//   zurückgebuchten Zahlung zurückzunehmen; den Bezug kennt Mietfuchs nicht. Die zurückgenommenen Teile behalten
//   Monat und Bestandteil und stehen mit negativem Betrag am Tag der negativen Zahlung. Bleibt nichts zurückzunehmen,
//   ist es ein negativer Teil ohne Forderung. Am selben Tag kommt eine negative Zahlung vor den positiven: Sie gehört
//   zu einer früheren Zahlung und soll nicht die desselben Tages zurücknehmen.
// - Nennt die negative Zahlung einen Monat (`designatedMonth`, #1532), macht sie eine Zahlung ungeschehen: Ab ihrem Tag ist
//   alles so verteilt, als wäre diese nie gekommen (`returnedPart`: zuerst eine, die denselben Monat nennt, sonst eine, die
//   ihn getilgt hat). Davor bleibt die Verteilung stehen; ihre Teile sind der Unterschied zwischen beiden. Findet sich keine
//   Zahlung, gilt der Rest wie ohne Monat. Offen ist danach also nicht immer der genannte Monat: Eine andere Zahlung ohne
//   Monat rückt auf ihn nach (§ 366 Abs. 2 BGB, ältere Schuld). Am selben Tag kommt sie nach den positiven Zahlungen, denn
//   die zurückgegebene Miete kann vom selben Tag sein (Lastschrift und Rücklastschrift in einem Auszug).
// - Keine stillschweigende Bestimmung: Ein Dauerauftrag über genau die Monatsmiete gilt nicht als Bestimmung des
//   laufenden Monats; wer das will, trägt den Monat an der Zahlung ein (`designatedMonth`, #281).
// - Nach Abrechnungsreife bleiben offene Vorauszahlungen offene Forderungen der Tilgung (keine Abhängigkeit von
//   Frist oder Versand); wie das Mietkonto sie zeigt, entscheidet #281 (E5).
// - Ein negatives Monats-Soll (eine Staffel unter 0) ist keine Forderung; es zählt als 0, in Tilgung, Deckung und
//   Saldo gleich (`claimOf`).
import type { MonthVat, Payment } from '../../shared/types.ts'
import { monthShare, monthSoll, type MonthlySchedule, type MonthSoll, type SollComponent } from '../../shared/monthRate.ts'
import { compareText, largestRemainder } from './apportion.ts'
import { estgShortPeriodDays } from '../../shared/law/estg.ts'
import { createLawLog, law } from '../../shared/law/register.ts'
import { addMonths, daysInMonth, lastDay } from '../../shared/time/month.ts'
import { calendarYearPeriod } from '../../shared/period.ts'
import { effectiveRentDue, type RentDueTerms } from '../../shared/rentDue.ts'

export type { SollComponent }
export type RentComponent = SollComponent | 'unallocated'

// Ein Teil einer Zahlung: welcher Forderung (Monat und Bestandteil) sie wie viel getilgt hat.
export type AllocationSlice = {
  paymentId: string
  paidOn: string // Datum der Zahlung: Jahr des Zuflusses
  month: string | null // 'JJJJ-MM' der getilgten Forderung, null bei unallocated
  component: RentComponent
  cents: number // mit Vorzeichen (Rücknahme negativ)
  // Nur an einer Rücknahme: das Datum der Zahlung, deren Zuordnung sie zurücknimmt (bzw. des Teils ohne Forderung); an einem
  // positiven Teil einer Rückgabe mit Monat (#1532) das der Zahlung, die hierher nachrückt. Die
  // Steuer behandelt die Rücknahme wie diese Zahlung (Zehn-Tage-Regel, #312 PR 2, Nachdurchsicht S1); das Mietkonto liest
  // es nicht.
  reversesPaidOn?: string
  // Nur an einer Rückgabe mit Monat (#1532): die Kennungen der Zahlungen, die sie zurückgibt (`returnedPart`). Ihre Teile sind der
  // Unterschied vorher und nachher und nennen auch Zahlungen, die nur verschoben wurden (#1552).
  returns?: readonly string[]
}

// Eingabe: Zahlungen nur dieses Mietverhältnisses; die Art filtert die Funktion selbst (fehlend heißt Miete, wie
// `isRentPayment` in calc.ts). `designatedMonth` ist die Bestimmung des Mieters (Verwendungszweck); gespeichert
// wird sie erst mit #281, bis dahin fehlt sie.
// `designatedComponent` (#1013): Die Zahlung tilgt im bestimmten Monat nur diesen Bestandteil (die Aufrechnung im
// Anschreiben gegen die Grundmiete); ohne die Angabe zuerst die Vorauszahlung, dann die Grundmiete des Monats.
export type AllocationPayment = Pick<Payment, 'id' | 'date' | 'amountCents'> & Partial<Pick<Payment, 'kind' | 'designatedComponent'>> & { designatedMonth?: string | null; caretakerOffset?: true }

// Was die Tilgung vom Mietverhältnis liest: Zeitraum und Staffeln (SnapshotTenancy erfüllt das).
export type AllocationTenancy = {
  start: string
  end: string | null
  contractDate?: string | null
  // Fälligkeit laut Vertrag (#334); fehlend heißt gesetzlich.
  rentDue?: RentDueTerms['rentDue']
  rentDueDay?: RentDueTerms['rentDueDay']
  baseRents?: readonly MonthlySchedule[]
  prepayments?: readonly MonthlySchedule[]
  flatRates?: readonly MonthlySchedule[]
  heatingPrepayments?: readonly MonthlySchedule[]
  // Stellplatz als eigener Posten (#829); die Staffel zählt nur bei `parking: 'separate'` (`monthSoll`).
  parking?: 'included' | 'separate' | null
  parkingRents?: readonly MonthlySchedule[]
  // #790: offene Vorauszahlungen, die eine abgeschlossene Abrechnung in ihren Saldo genommen hat (`absorbedPrepaymentsOf` in
  // absorbedPrepayments.ts, gesetzt in `snapshotFor`). Fehlt es, tilgt alles wie bisher.
  absorbedPrepayments?: readonly AbsorbedPrepayment[]
  // Umsatzsteuer (#316, S1-5): die Behandlung je Monat aus dem Schnappschuss. Mit ihr ist das Soll brutto samt Steuer
  // (`monthSoll` liest sie über `vatMonthOf`); getilgt wird brutto wie bisher (Spezifikation 5.4).
  vatMonths?: readonly MonthVat[]
  // #988: Ratenvereinbarungen über einen Mietrückstand (`deferredRentOf` in installments.ts, gesetzt in `snapshotFor`).
  // Fehlt es, tilgt alles wie bisher.
  deferredRent?: readonly DeferredRent[]
  // #1119: Ab diesem Monat ('JJJJ-MM', `Property.rentElsewhereFrom`, gesetzt in `snapshotFor`) führt ein anderes Programm
  // die Mieten des Objekts; das Konto endet mit dem Monat davor (`ledgerTenancy`).
  rentElsewhereFrom?: string
  // #1119, nur am geführten Mietverhältnis (`ledgerTenancy`): die Monate ab `from` bis zum Ende laut Vertrag. Sie haben
  // keine offene Forderung; eine eigene Zahlung tilgt sie höchstens bis zum Soll.
  elsewhere?: { from: string; end: string | null }
  // #1161: Ab diesem Monat ('JJJJ-MM') gebührt die Miete dem Erwerber eines verkauften oder übertragenen Objekts
  // (`rentTransferMonth` in shared/archive.ts, gesetzt in `snapshotFor`, nur wenn das Mietverhältnis dann noch läuft).
  rentTransferFrom?: string
  // #1161, nur am geführten Mietverhältnis: Ende und `elsewhere` ohne den Übergang (`asIfKept`).
  kept?: { end: string | null; elsewhere?: { from: string; end: string | null } }
  // #1188, nur am geführten Mietverhältnis und nur, wenn die Erfassung später beginnt: sein Beginn laut Vertrag.
  contractStart?: string
}

// #988, Ratenvereinbarung über einen Mietrückstand: eine Stundung. Ab dem Tag, an dem die Vereinbarung in Mietfuchs
// angelegt wurde (`from`, `createdOn`; nicht der gedruckte Tag, der früher liegen darf), ist jeder Teil (`parts`: Monat,
// Betrag, Fälligkeitstag der Rate) bis zum Fälligkeitstag seiner Rate nicht fällig, nach dem Tag, nicht nach dem Monat
// (Durchsicht M1). Eine Zahlung **ohne Bestimmung** tilgt deshalb zuerst die fällige Miete (§ 366 Abs. 2 BGB, erster
// Halbsatz) und von einem gestundeten Monat nur, was mit einer Rate am Tag der Zahlung oder früher fällig ist. Unter den
// noch nicht fälligen Forderungen kommt ein gestundeter Teil im Monat seiner Rate vor der Miete dieses Monats (er ist
// älter), im Monat der Zahlung vor der Miete des Folgemonats; nach dem Ende des Mietverhältnisses bzw. der Grenze der
// Schleife vor „ohne Forderung“. Eine Zahlung mit Monat bleibt, wie sie ist (§ 366 Abs. 1 BGB), eine Zahlung vor `from`
// tilgt wie bisher.
// `agreedOn`: der gedruckte Tag, nur um Gezahltes zu erkennen (`untrackedArrears` in installments.ts); fehlend wie `from`.
export type DeferredRent = { from: string; agreedOn?: string; parts: readonly { month: string; cents: number; dueOn: string }[] }

// #790, abschließende Durchsicht S1: Rechnet eine abgeschlossene Abrechnung weniger Vorauszahlungen an als vereinbart
// („Gezahlte ansetzen“, die Jahreskorrektur), steckt der offene Rest in ihrem Saldo und wird mit ihr gefordert; einen
// gesonderten Anspruch auf diese Monatsteile gibt es ab dem Abschluss nicht mehr. Eine Zahlung **ohne Bestimmung**, die
// **nach dem Tag des Abschlusses** (`after`) geleistet ist, tilgt die Teile (`parts`) deshalb nur bis zu dem, was die
// Abrechnung angerechnet hat (`creditedCents`, abzüglich dessen, was schon auf die Teile getilgt ist), und darüber hinaus
// die nächste offene Schuld (§ 366 Abs. 2 BGB unter den Forderungen, die es noch gibt); erst was danach ohne Forderung
// bliebe, tilgt sie doch (Schritt 3b) und zählt als nachgezahlt.
// Eine Zahlung bis einschließlich zum Tag des Abschlusses hat getilgt, als die Forderung noch bestand, auch wenn sie erst
// danach erfasst wird (Durchsicht von e91a2ef6, M1): Sie tilgt wie ohne die Angabe, und was sie über die Anrechnung hinaus
// auf die Teile getilgt hat (Korrektur von Hand unter dem Gezahlten), zählt als nachgezahlt. Eine Zahlung mit Monat bleibt,
// wie sie ist (§ 366 Abs. 1 BGB) und zählt ebenso als nachgezahlt (laterPrepayments.ts). Wiederöffnen nimmt die Angabe weg
// (`absorbedPrepaymentsOf`). `sollCents`: das Soll des Teils laut Vertrag; Monate vor dem Beginn des Mietkontos zehren mit
// ihm die Anrechnung zuerst auf (das Konto kennt sie nicht, sie gelten als gezahlt).
export type AbsorbedPrepayment = {
  parts: readonly { month: string; component: 'prepayment' | 'heatingPrepayment'; sollCents: number }[]
  creditedCents: number
  after: string
}

// Nur bei offenem Ende reicht eine Vorauszahlung höchstens so viele Monate über den Monat der Zahlung hinaus (Entwurf E2,
// Schritt 3). Keine Rechtszahl, nur die Grenze einer Schleife; mehr als 60 Monate im Voraus nennt § 11 Abs. 1 Satz 3
// EStG eigens, das prüft der Rechenweg der Steuer.
export const FUTURE_MONTHS = 120

const CLASS_A: readonly SollComponent[] = ['prepayment', 'heatingPrepayment']
const CLASS_B: readonly SollComponent[] = ['baseRent', 'flatRate', 'parkingRent']
const COMPONENTS: readonly SollComponent[] = [...CLASS_A, ...CLASS_B]

const monthIndex = (month: string): number => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1
// Ein Monat laut Verwendungszweck ('JJJJ-MM').
const MONTH_KEY = /^\d{4}-(0[1-9]|1[0-2])$/
const monthAt = (k: number): string => `${Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, '0')}`
const isRent = (p: Pick<AllocationPayment, 'kind'>): boolean => (p.kind ?? 'rent') === 'rent'
// #1532: Eine negative Mietzahlung, die ihren Monat nennt (Rückgabe einer bestimmten Miete). Nicht die gebundene Buchung
// einer Aufrechnung (#1013).
const namesMonth = (p: AllocationPayment): p is AllocationPayment & { designatedMonth: string } =>
  p.amountCents < 0 && p.designatedComponent === undefined && typeof p.designatedMonth === 'string' && MONTH_KEY.test(p.designatedMonth)
// Eine erfasste Mietzahlung: Miete und keine Verrechnung der Vergütung für Hauswarttätigkeiten (#830, caretaker.ts). Nur
// sie beginnt die Erfassung und entscheidet über den Dauerauftrag zum Monatsende; getilgt wird mit beiden.
const isRecordedRent = (p: Pick<AllocationPayment, 'kind' | 'caretakerOffset'>): boolean => isRent(p) && p.caretakerOffset !== true
const zero = (): MonthSoll => ({ prepayment: 0, heatingPrepayment: 0, baseRent: 0, flatRate: 0, parkingRent: 0 })
const total = (r: MonthSoll): number => COMPONENTS.reduce((a, c) => a + r[c], 0)
// Die Forderung eines Monats je Bestandteil: das Monats-Soll, ein negatives als 0. Eine Stelle für Tilgung, Deckung
// und Saldo, damit sie nie zweierlei Soll sehen.
const claimOf = (t: AllocationTenancy, month: string): MonthSoll => {
  const soll = monthSoll(t, month)
  return {
    prepayment: Math.max(0, soll.prepayment), heatingPrepayment: Math.max(0, soll.heatingPrepayment), baseRent: Math.max(0, soll.baseRent),
    flatRate: Math.max(0, soll.flatRate), parkingRent: Math.max(0, soll.parkingRent),
  }
}

// **Geführt ab** (#281, Durchsicht): Fehlende Erfassung ist keine Nichtzahlung. Wer das Mietkonto erst seit einem Monat
// führt, aber ältere Mietverhältnisse eingetragen hat, sähe sonst jeden Monat davor als Rückstand, und die Zahlungen
// tilgten nach § 366 Abs. 2 BGB zuerst diese nie erfassten Monate. Ein Objekt beginnt die Erfassung einmal, und ab dann
// gilt jeder Monat: Das Konto eines Mietverhältnisses beginnt im Monat der frühesten erfassten Mietzahlung des
// **Objekts**, frühestens mit dem Mietbeginn. So hängt die Regel nicht am angezeigten Jahr, und dieselbe Zahlung tilgt in
// jeder Ansicht dieselben Monate; ein Mieter, der im Objekt nie gezahlt hat, steht trotzdem mit seinem Rückstand da.
// Hat das Objekt keine einzige Mietzahlung, zählt das angezeigte Jahr für sich (das bisherige Verhalten). Eine Zahlung
// vor Mietbeginn (28.12. für Januar) ändert nichts: Dann ist der Mietbeginn der Anfang, und sie steht als positiver
// Anfangssaldo da. Der Beginn ist immer ein Monatserster oder der Mietbeginn; ein angebrochener Monat entsteht nur wie
// bisher aus dem Mietbeginn. Eine Stelle für Mietkonto und Steuer (#312 PR 2).
// `recordingStart` ist der Beginn des Objekts. Je Mietverhältnis verschiebt `ledgerStartOf` ihn noch: auf den Folgemonat
// (Dauerauftrag zum Monatsende, auch mit genanntem Folgemonat, #913, unten) oder auf genannte Monate unmittelbar davor
// (#911, `withNamedMonths`).
//
export type RecordingStart = { start: string; fromPayment: boolean }

// Nur positive Mietzahlungen bestimmen den Beginn (#914): Eine Rückzahlung an den Mieter ist keine Mietzahlung und sagt
// nicht, ab wann Mieten erfasst sind; stand sie als erste Buchung vor den Mieten, begann das Konto mit ihrem Monat, und
// alle Monate bis zur ersten Miete standen offen. Sie bleibt im Saldo (`unallocated`), wie `ledgerStartOf` es je
// Mietverhältnis schon hielt.
export function recordingStart(objectPayments: readonly (Pick<AllocationPayment, 'date' | 'kind' | 'caretakerOffset'> & Partial<Pick<AllocationPayment, 'amountCents'>>)[], year: number): RecordingStart {
  const first = paymentIndexOf(objectPayments).first
  return first === null ? { start: `${String(year).padStart(4, '0')}-01-01`, fromPayment: false } : { start: `${first.slice(0, 7)}-01`, fromPayment: true }
}


// **Dauerauftrag zum Monatsende** (Integrationsdurchsicht 0.14, M1; Durchsicht S1 bis S4): Entschieden **je
// Mietverhältnis**. Beginnt sein Konto im Monat M (Beginn der Erfassung im Objekt, siehe oben) und liegt seine erste eigene
// positive Mietzahlung in den letzten `estg.short-period-days` Tagen von M (bei zehn Tagen ab dem 22.12.; die Fassung des
// Jahres des Folgemonats, wie bei der Zehn-Tage-Regel), ist sie üblicherweise die Miete von M + 1, und M war schon vorher
// bezahlt, nur nicht erfasst. Dann beginnt das Konto mit M + 1, wenn zusätzlich
//   - das Mietverhältnis vor M begann und nicht in M endet,
//   - die Miete zu Beginn des Monats fällig ist (§ 556b Abs. 1 BGB; ein Altvertrag nach § 551 a. F. nicht),
//   - keine seiner Zahlungen an jenem Tag einen anderen Monat laut Verwendungszweck trägt als M + 1 (die Bestimmung des
//     Mieters geht vor: nennt sie M oder einen späteren Monat als M + 1, bleibt M geführt). **Genannter Folgemonat**
//     (#913): Nennt sie M + 1, trägt das die Regel, statt sie zu sperren; der Beginn heißt dann `named`. Sonst stand bei
//     der ersten Zahlung am 28.01. „Miete Februar“ der Januar offen, während dieselbe Zahlung ohne Monat ihn „nicht
//     erfasst“ ließ. Alle übrigen Bedingungen gelten auch dann: Eine Zahlung am 02.01. „Februar“ ist eine Vorauszahlung,
//     und ein unbezahlter Januar darf nicht still aus der Erfassung fallen,
//   - es in den ersten ebenso vielen Tagen von M + 1 nicht zahlt (S4: eine verspätete erste Zahlung, danach pünktlich).
//     Auch bei genanntem M + 1: Eine weitere Zahlung Anfang M + 1 ist dann am ehesten die Miete von M, und mit M geführt
//     tilgt sie ihn; „nicht erfasst“ machte sie zum Guthaben.
// Sonst galt M als offen, jede Zahlung tilgte den laufenden statt des folgenden Monats, nach dem Auszug stand ein
// Rückstand, und die Zehn-Tage-Regel griff nie. Gelesen werden nur Datum, Art, Betrag und Verwendungszweck, nie die
// Reihenfolge der Zahlungen (#70). `paidOn`: die verschobene erste Zahlung, für den Satz an der Zeile des Mietkontos.
// Zahlungen ohne `tenancyId` gelten als die des Mietverhältnisses (Tilgung eines einzelnen Mietverhältnisses). Eine
// Einstellung „geführt ab“ von Hand gibt es nicht; käme sie, ginge sie vor.
type StartPayment = Pick<AllocationPayment, 'date' | 'kind'> & Partial<Pick<AllocationPayment, 'amountCents' | 'designatedMonth' | 'caretakerOffset'>> & { tenancyId?: string }
type StartTenancy = Pick<AllocationTenancy, 'start' | 'contractDate'> & Partial<Pick<AllocationTenancy, 'end' | 'rentDue' | 'rentDueDay'>> & { id?: string }

// `named`: Der Beginn ist ein Monat, den eine eigene Mietzahlung laut Verwendungszweck nennt (`withNamedMonths`, #911, oder
// der Folgemonat beim Dauerauftrag, #913), nicht der Monat der ersten erfassten Zahlung; die Anzeige sagt es
// (`RentLedgerRow.ledgerStartNamed`). Beim Folgemonat steht daneben `paidOn`.
export type LedgerStartOf = { start: string; paidOn?: string; named?: true; offset?: true; objectPaidOn?: string }

// **Ganz verrechnete Monate davor** (#915): Steht in den Zahlungen für die Monate unmittelbar vor diesem Beginn (bis zum
// Mietbeginn zurück) je eine Verrechnung der Vergütung für Hauswarttätigkeiten dieses Mietverhältnisses, beginnt das
// Konto mit dem ersten davon. caretaker.ts bildet eine Verrechnung vor dem Beginn nur, wenn sie das ganze Soll des
// Monats tilgt; dann war nichts zu erfassen, und der Monat ist bezahlt, nicht „nicht erfasst“. Sonst hinge die
// zugeflossene Miete davon ab, ob ein anderer Mieter im Objekt schon früher Zahlungen erfasst hat. Ohne Verrechnungen in
// den Zahlungen (so fragt caretaker.ts selbst) derselbe Beginn wie bisher. Verlängert, ist der Beginn kein genannter
// Monat mehr (`named` fällt weg): Ihn trägt die Verrechnung, nicht eine Zahlung.
export function ledgerStartOf(t: StartTenancy, objectPayments: readonly StartPayment[], year: number, objectTenancies: readonly StartTenancy[]): LedgerStartOf {
  const found = recordedLedgerStartOf(t, objectPayments, year, objectTenancies)
  if (t.id === undefined) return found
  const offsetMonths = paymentIndexOf(objectPayments).offsetMonths.get(t.id)
  if (offsetMonths === undefined || offsetMonths.size === 0) return found
  const first = monthIndex(t.start)
  let k = monthIndex(found.start)
  while (k > first && offsetMonths.has(monthAt(k - 1))) k--
  if (k === monthIndex(found.start)) return found
  // Reicht es nicht bis zum Mietbeginn, beginnt das Konto mit einem ganz verrechneten Monat (`offset`, die Zeile nennt den Grund).
  return k === first ? { start: t.start } : { start: `${monthAt(k)}-01`, offset: true }
}

// Die positiven Mietzahlungen des Mietverhältnisses (ohne Mietverhältnis: jede). Aus dem Verzeichnis, also nicht in der
// Reihenfolge der Zahlungen; jeder Leser fragt nur Mengen (früheste, an einem Tag, genannte Monate, #70).
const ownRentPayments = (t: StartTenancy, objectPayments: readonly StartPayment[]): readonly StartPayment[] => {
  const index = paymentIndexOf(objectPayments)
  if (t.id === undefined) return index.rent
  const own = index.rentOf.get(t.id) ?? []
  return index.rentWithoutTenancy.length === 0 ? own : [...own, ...index.rentWithoutTenancy]
}

// Die Zahlungen eines Mietverhältnisses in ihrer Reihenfolge, wie `payments.filter((p) => p.tenancyId === id)`, als
// eigene Liste (#1084). Aus einer eingefrorenen Liste je Mietverhältnis einmal gesammelt: Mietkonto, Steuer und offene
// Posten fragten sie für jedes Mietverhältnis neu über alle Zahlungen des Objekts.
const BY_TENANCY = new WeakMap<object, ReadonlyMap<string, readonly unknown[]>>()
export function paymentsOfTenancy<P extends { tenancyId: string }>(payments: readonly P[], tenancyId: string): P[] {
  if (!Object.isFrozen(payments)) return payments.filter((p) => p.tenancyId === tenancyId)
  let index = BY_TENANCY.get(payments)
  if (index === undefined) {
    const built = new Map<string, P[]>()
    for (const p of payments) {
      const list = built.get(p.tenancyId)
      if (list === undefined) built.set(p.tenancyId, [p])
      else list.push(p)
    }
    BY_TENANCY.set(payments, (index = built))
  }
  // Die Liste stammt aus `payments` und hat dessen Typ; die WeakMap kennt ihn nicht.
  return [...(index.get(tenancyId) ?? [])] as P[]
}

// #1084: Was der Beginn der Erfassung und des Kontos aus den Zahlungen des Objekts liest, einmal je Liste (an einer
// eingefrorenen gemerkt, die des Bestands und der Ausschnitte daraus). Vorher ging jede Frage je Mietverhältnis, Jahr und
// Rechnung durch alle Zahlungen des Objekts; auf dem Messbestand `xl` ein guter Teil der ersten Anfrage nach dem Start.
type PaymentIndex = {
  first: string | null // früheste positive Mietzahlung (`recordingStart`)
  rent: readonly StartPayment[] // alle positiven Mietzahlungen
  rentOf: ReadonlyMap<string, readonly StartPayment[]> // je Mietverhältnis
  rentWithoutTenancy: readonly StartPayment[]
  rentInMonth: ReadonlyMap<string, readonly StartPayment[]> // je Monat des Datums
  offsetMonths: ReadonlyMap<string | undefined, ReadonlySet<string>> // genannte Monate der Verrechnungen je Mietverhältnis (#915)
}
const PAYMENT_INDEXES = new WeakMap<object, PaymentIndex>()
function paymentIndexOf(payments: readonly StartPayment[]): PaymentIndex {
  const known = PAYMENT_INDEXES.get(payments)
  if (known !== undefined) return known
  const rent: StartPayment[] = []
  const rentOf = new Map<string, StartPayment[]>()
  const rentWithoutTenancy: StartPayment[] = []
  const rentInMonth = new Map<string, StartPayment[]>()
  const offsetMonths = new Map<string | undefined, Set<string>>()
  let first: string | null = null
  const push = <K>(map: Map<K, StartPayment[]>, key: K, p: StartPayment): void => {
    const list = map.get(key)
    if (list === undefined) map.set(key, [p])
    else list.push(p)
  }
  for (const p of payments) {
    if (p.caretakerOffset === true && p.designatedMonth) {
      let months = offsetMonths.get(p.tenancyId)
      if (months === undefined) offsetMonths.set(p.tenancyId, (months = new Set()))
      months.add(p.designatedMonth)
    }
    if (!isRecordedRent(p) || (p.amountCents ?? 1) <= 0) continue
    rent.push(p)
    if (p.tenancyId === undefined) rentWithoutTenancy.push(p)
    else push(rentOf, p.tenancyId, p)
    push(rentInMonth, p.date.slice(0, 7), p)
    if (first === null || compareText(p.date, first) < 0) first = p.date
  }
  const index: PaymentIndex = { first, rent, rentOf, rentWithoutTenancy, rentInMonth, offsetMonths }
  if (Object.isFrozen(payments)) PAYMENT_INDEXES.set(payments, index)
  return index
}

function recordedLedgerStartOf(t: StartTenancy, objectPayments: readonly StartPayment[], year: number, objectTenancies: readonly StartTenancy[]): LedgerStartOf {
  const own = ownRentPayments(t, objectPayments)
  return withNamedMonths(t, own, ledgerStartFromDates(t, objectPayments, own, year, objectTenancies))
}

// **Genannte Monate vor dem Beginn** (#911): Ein Monat, den eine eigene positive Mietzahlung laut Verwendungszweck nennt
// (§ 366 Abs. 1 BGB), fällt nicht still aus der Erfassung. Grenzt er unmittelbar an den Beginn des Kontos und liegt im
// Mietverhältnis, beginnt das Konto mit ihm, Monat für Monat zurück, solange der jeweils vorige Monat genannt ist. Fall:
// erste erfasste Zahlung am 10.02. „Miete Januar“; sonst tilgte sie den Februar, und ein später erfasster Februar stand als
// Guthaben da. Nur dieses Mietverhältnis, nie das Objekt: Eine Nachzahlung eines Mieters für den Dezember öffnet den
// Dezember der übrigen nicht. Nur ohne Lücke: Ein nicht genannter Monat dazwischen bliebe sonst offen, obwohl fehlende
// Erfassung keine Nichtzahlung ist; dann wirkt die Bestimmung wie bisher wie keine, und das Mietkonto nennt die Zahlung
// (`designatedOutside`). Ein Monat vor dem Mietbeginn ebenso. Gilt nur, wenn das Konto aus einer Zahlung beginnt; ohne
// Zahlung im Objekt gibt es nichts zu verlängern.
function withNamedMonths(t: StartTenancy, own: readonly StartPayment[], from: LedgerStartOf): LedgerStartOf {
  if (compareText(from.start, t.start) <= 0) return from
  const named = new Set(own.map((p) => p.designatedMonth).filter((m): m is string => typeof m === 'string' && MONTH_KEY.test(m)))
  const contract = { start: t.start, end: t.end ?? null }
  let k = monthIndex(from.start.slice(0, 7))
  while (named.has(monthAt(k - 1)) && monthShare(contract, monthAt(k - 1)).days > 0) k--
  if (k === monthIndex(from.start.slice(0, 7))) return from
  const month = monthAt(k)
  return { start: month === t.start.slice(0, 7) ? t.start : `${month}-01`, named: true }
}

function ledgerStartFromDates(t: StartTenancy, objectPayments: readonly StartPayment[], own: readonly StartPayment[], year: number, objectTenancies: readonly StartTenancy[]): LedgerStartOf {
  const rec = recordingStart(objectPayments, year)
  const base = compareText(rec.start, t.start) > 0 ? rec.start : t.start
  if (!rec.fromPayment) return { start: base }
  return standingOrderStart(t, own, rec.start) ?? objectStartsLater(t, objectPayments, rec.start, objectTenancies) ?? { start: base }
}

// Die Regel zum Dauerauftrag (oben) für ein Mietverhältnis, dessen Konto mit dem Beginn der Erfassung im Objekt
// (`recStart`, Monat M) beginnen würde; `null`, wenn sie nicht greift.
function standingOrderStart(t: StartTenancy, own: readonly StartPayment[], recStart: string): LedgerStartOf | null {
  if (compareText(t.start, recStart) >= 0) return null
  const month = recStart.slice(0, 7)
  const next = `${monthAt(monthIndex(month) + 1)}-01`
  if (t.end != null && compareText(t.end, next) < 0) return null
  const first = own.reduce<string | null>((a, p) => (a === null || compareText(p.date, a) < 0 ? p.date : a), null)
  if (first === null || first.slice(0, 7) !== month) return null
  const days = law(estgShortPeriodDays, { period: calendarYearPeriod(Number(next.slice(0, 4))) }, createLawLog())
  if (Number(first.slice(8, 10)) <= daysInMonth(month) - days) return null
  const namedThatDay = own.filter((p) => p.date === first && p.designatedMonth != null && p.designatedMonth !== '').map((p) => p.designatedMonth)
  if (namedThatDay.some((m) => m !== next.slice(0, 7))) return null
  const nextEarly = `${next.slice(0, 8)}${String(days).padStart(2, '0')}`
  if (own.some((p) => compareText(p.date, next) >= 0 && compareText(p.date, nextEarly) <= 0)) return null
  if (!dueEarlyInMonth(t, days)) return null
  return namedThatDay.length > 0 ? { start: next, paidOn: first, named: true } : { start: next, paidOn: first }
}

// **Erfassung des Objekts erst ab dem Folgemonat** (#925): Ist jede Mietzahlung im ersten erfassten Monat M des Objekts
// nach der Regel zum Dauerauftrag die Miete von M + 1 (jedes zahlende Mietverhältnis beginnt sein Konto mit M + 1), ist
// M im Objekt nicht erfasst, auch bei den übrigen Mietverhältnissen. Sonst stand ein Mieter, der für M nichts gebucht
// hat, mit M im Rückstand, nur weil ein anderer seine Miete für M + 1 früh überwiesen hat. Vorsichtig: Eine Zahlung ohne
// Mietverhältnis oder eines, das nicht in der Liste steht, hält M geführt, ebenso ein Mietverhältnis, das in M endet
// (sein ganzer letzter Monat fiele sonst aus der Erfassung). **Nur, wenn seine Miete für M vor der ersten Zahlung des
// Objekts fällig war** (Durchsicht M1, K4): Es begann vor M, und die Miete ist zu Beginn des Monats fällig (dieselbe
// Bedingung wie die Regel zum Dauerauftrag, `dueEarlyInMonth`). Ein Altvertrag mit Miete nach Ablauf zahlt M erst in
// M + 1, also im erfassten Zeitraum; ohne M stand nach dem Auszug ein Guthaben von einer Monatsmiete. `objectPaidOn`: die
// erste Zahlung des Objekts, für den Satz an der Zeile.
function objectStartsLater(t: StartTenancy, objectPayments: readonly StartPayment[], recStart: string, objectTenancies: readonly StartTenancy[]): LedgerStartOf | null {
  const month = recStart.slice(0, 7)
  const next = `${monthAt(monthIndex(month) + 1)}-01`
  if (compareText(t.start, recStart) >= 0) return null
  if (t.end != null && compareText(t.end, next) < 0) return null
  const days = law(estgShortPeriodDays, { period: calendarYearPeriod(Number(next.slice(0, 4))) }, createLawLog())
  if (!dueEarlyInMonth(t, days)) return null
  const payers = new Set<string>()
  let firstPaid: string | null = null
  for (const p of paymentIndexOf(objectPayments).rentInMonth.get(month) ?? []) {
    if (p.tenancyId === undefined) return null
    payers.add(p.tenancyId)
    if (firstPaid === null || compareText(p.date, firstPaid) < 0) firstPaid = p.date
  }
  if (payers.size === 0 || firstPaid === null) return null
  for (const id of payers) {
    const u = objectTenancies.find((x) => x.id === id)
    if (u === undefined || standingOrderStart(u, ownRentPayments(u, objectPayments), recStart)?.start !== next) return null
  }
  return { start: next, objectPaidOn: firstPaid }
}

// Ist die Miete zu Beginn des Monats fällig, für den Dauerauftrag zum Monatsende: zu Beginn (§ 556b Abs. 1 BGB) oder an
// einem festen Tag in den ersten `days` Tagen (#334). Ein fester Tag später im Monat und „nach Ablauf“ nicht.
function dueEarlyInMonth(t: StartTenancy, days: number): boolean {
  const rule = effectiveRentDue(t)
  return rule === 'startWorkday' || (rule === 'dayOfMonth' && typeof t.rentDueDay === 'number' && t.rentDueDay <= days)
}

// Ist die Miete dieses Mietverhältnisses zu Beginn des Monats, spätestens am dritten Werktag fällig (§ 556b Abs. 1 BGB)?
// Die Regel steht am Mietverhältnis (#334, `rentDue`); fehlt sie, ob es am 01.09.2001 bestand (Art. 229 § 3 Abs. 1 Nr. 7
// EGBGB), gefragt mit dem früheren von Vertragsdatum und Beginn (Auslegung: Ein Mietverhältnis besteht ab dem Vertrag).
// Eine Stelle dafür: `effectiveRentDue` in shared/rentDue.ts.
export function rentDueAtStartOf(t: Pick<AllocationTenancy, 'start' | 'contractDate' | 'rentDue'>): boolean {
  return effectiveRentDue(t) === 'startWorkday'
}

export function ledgerStart(t: StartTenancy, objectPayments: readonly StartPayment[], year: number, objectTenancies: readonly StartTenancy[]): string {
  return ledgerStartOf(t, objectPayments, year, objectTenancies).start
}

// Das Mietverhältnis, wie die Tilgung es sieht: Beginn auf `ledgerStart` gesetzt. Monate davor gibt es weder als Soll
// noch als offen.
export function ledgerTenancy<T extends AllocationTenancy & { id?: string }>(t: T, objectPayments: readonly StartPayment[], year: number, objectTenancies: readonly StartTenancy[]): T {
  const start = ledgerStart(t, objectPayments, year, objectTenancies)
  const late = start === t.start ? {} : { start, contractStart: t.start }
  const own = t.rentElsewhereFrom === undefined ? (start === t.start ? t : { ...t, ...late })
    : { ...t, ...late, end: ledgerEnd(t, t.rentElsewhereFrom, objectPayments, year, objectTenancies), elsewhere: { from: t.rentElsewhereFrom, end: t.end } }
  return t.rentTransferFrom === undefined ? own : untilTransfer(own, t.rentTransferFrom, t.end)
}

// **Verkauft oder übertragen** (#1161): dieselbe Regel wie beim Mieteinzug in einem anderen Programm. Das Konto endet mit
// dem Monat vor dem Übergang; danach ist nie etwas offen, und eine Zahlung, die noch eingeht, tilgt zuerst den Rückstand,
// dann den Monat ihres Datums. Auch die Abrechnung und die Abrechnungsreife nehmen Monate danach wie dort laut Vertrag als
// gezahlt an: Was der Mieter dem Erwerber zahlt, zählt für ihn, und ob er es tat, weiß Mietfuchs nicht. Nur das Nachgezahlte
// (laterPrepayments.ts) prüft daneben das Konto ohne den Übergang (`asIfKept`).
function untilTransfer<T extends AllocationTenancy>(t: T, from: string, contractEnd: string | null): T {
  const last = lastDayBefore(from)
  return {
    ...t, end: t.end !== null && compareText(t.end, last) < 0 ? t.end : last,
    elsewhere: { from: t.elsewhere !== undefined && compareText(t.elsewhere.from, from) < 0 ? t.elsewhere.from : from, end: contractEnd },
    kept: { end: t.end, ...(t.elsewhere !== undefined ? { elsewhere: t.elsewhere } : {}) },
  }
}

// Das geführte Mietverhältnis ohne den Übergang (#1161); ohne Übergang dasselbe.
export function asIfKept<T extends AllocationTenancy>(tracked: T): T {
  if (tracked.kept === undefined) return tracked
  const { kept, elsewhere: _, ...rest } = tracked
  return { ...rest, ...kept } as T
}

// Der letzte Tag vor einem Monat ('JJJJ-MM').
const lastDayBefore = (month: string): string => lastDay(addMonths(month, -1))

// **Mieteinzug in einem anderen Programm** (#1119): Das Konto endet mit dem Monat vor `rentElsewhereFrom`, wie es vor der
// Erfassung nicht beginnt; fehlende Erfassung ist keine Nichtzahlung. Ein Monat ab dort ist nie offen: Er zählt nur, soweit
// eine eigene Zahlung ihn tilgt (`elsewhere`), damit eine Vorauszahlung in ihrem Monat und Steuerjahr bleibt. Ist vor dem
// Monat nichts geführt (`rentElsewhereOf`), liegt das Ende vor dem Mietbeginn, sonst stünden die Monate davor offen.
function ledgerEnd(t: Pick<AllocationTenancy, 'start' | 'end'>, from: string, objectPayments: readonly StartPayment[], year: number, objectTenancies: readonly StartTenancy[]): string {
  const end = lastDayBefore(rentElsewhereOf({ rentElsewhereFrom: from }, objectPayments, year, objectTenancies)?.from ?? t.start.slice(0, 7))
  return t.end !== null && compareText(t.end, end) < 0 ? t.end : end
}

// Was ein anderes Programm führt, aus Sicht eines Mietverhältnisses (#1119): `null` ohne Angabe, sonst der Monat, ab dem
// Monate angenommen sind; `from: null`, wenn davor im Objekt kein Konto beginnt und deshalb gar nichts geführt wird. Gefragt
// ist der früheste Beginn eines Kontos (`ledgerStartOf`), nicht das Datum der ersten Zahlung: Am 03.07. „für Juni“ gezahlt,
// ist der Juni geführt; ein Dauerauftrag vom 28.12. gilt für den Januar.
export function rentElsewhereOf(t: Pick<AllocationTenancy, 'rentElsewhereFrom'>, objectPayments: readonly StartPayment[], year: number, objectTenancies: readonly StartTenancy[]): { from: string | null } | null {
  const from = t.rentElsewhereFrom
  if (from === undefined) return null
  const recorded = recordingStart(objectPayments, year)
  if (!recorded.fromPayment) return { from: null }
  // Ein Konto beginnt höchstens einen Monat nach der ersten Zahlung; nur nahe am Monat zählt jedes Mietverhältnis.
  if (monthIndex(recorded.start) + 1 < monthIndex(from)) return { from }
  const led = objectTenancies.some((x) => {
    const start = ledgerStart(x, objectPayments, year, objectTenancies)
    return compareText(start.slice(0, 7), from) < 0 && (x.end == null || compareText(start, x.end) <= 0)
  })
  return { from: led ? from : null }
}

// Gehört der Monat zu denen eines anderen Programms (`elsewhere`)? `k` als Monatsindex.
const inElsewhere = (t: AllocationTenancy, k: number): boolean =>
  t.elsewhere !== undefined && k >= Math.max(monthIndex(t.elsewhere.from), monthIndex(t.start)) && (t.elsewhere.end === null || k <= monthIndex(t.elsewhere.end))
// Teil ohne Forderung einer Zahlung aus dieser Zeit (#1119): Was der Mieter dort schuldet, weiß Mietfuchs nicht; es ist weder
// Guthaben noch vorausbezahlt und zählt nicht im Saldo, auch nach dem Auszug. Endete das Mietverhältnis vor dem Monat, ist es
// ganz hier geführt, und es bleibt Guthaben wie sonst.
export const isUnclaimedElsewhere = (t: AllocationTenancy, s: AllocationSlice): boolean =>
  s.month === null && t.elsewhere !== undefined && monthIndex(s.reversesPaidOn ?? s.paidOn) >= monthIndex(t.elsewhere.from) &&
  inElsewhere(t, contractMonth(t, monthIndex(s.reversesPaidOn ?? s.paidOn)))
// Der Monat des Mietverhältnisses, für den eine Zahlung dieses Monats ohne Bestimmung gilt: vor dem Einzug der erste, nach
// dem Auszug der letzte.
const contractMonth = (t: AllocationTenancy, k: number): number => {
  const end = t.elsewhere === undefined ? t.end : t.elsewhere.end
  return Math.max(end === null ? k : Math.min(k, monthIndex(end)), monthIndex(t.start))
}

// Führt das Konto (`ledgerTenancy`) diesen Monat ('JJJJ-MM')? Die eine Frage nach „nicht erfasst“, vor dem Beginn und ab
// dem Monat, den ein anderes Programm führt (#1119). Nach dem Auszug ebenfalls nicht; dort gibt es kein Soll.
export function isTrackedMonth(tracked: Pick<AllocationTenancy, 'start' | 'end'>, month: string): boolean {
  return compareText(month, tracked.start.slice(0, 7)) >= 0 && (tracked.end === null || compareText(month, tracked.end.slice(0, 7)) <= 0)
}
export const isTracked = (tracked: Pick<AllocationTenancy, 'start' | 'end'>): boolean => tracked.end === null || compareText(tracked.start, tracked.end) <= 0

// **Zweite Rechnung für die Warnung „Es können etwa … mehr offen sein“** (#1297): Mit `knownFrom` (Monat 'JJJJ-MM', ab dem
// eine Kaltmiete eingetragen ist) tilgt Geld von davor ohne Bestimmung keinen Monat ab dort. Nie für Konto, Erinnerung oder
// Steuer: Wer am 20. für den Folgemonat zahlt, stünde sonst im Rückstand, obwohl er immer gezahlt hat.
export function allocateRentPayments(t: AllocationTenancy, payments: readonly AllocationPayment[], knownFrom: string | null = null): AllocationSlice[] {
  // **Die eine Reihenfolge der Mietzahlungen**; wer sie braucht, liest die Teile, keine zweite Sortierung.
  // Nach Datum, am selben Tag die negativen zuerst (sie gehören zu einer früheren Zahlung), dann nach Kennung (Zeichen
  // für Zeichen, #70): unabhängig von der Eingabereihenfolge.
  // #1532: Eine negative mit Monat kommt am selben Tag nach den positiven (ihre Miete kann vom selben Tag sein).
  // #1013: Eine Buchung, die nur Grundmiete tilgt (Aufrechnung im Anschreiben), kommt am selben Tag nach den übrigen:
  // Gemessen wurde sie nach allen Zahlungen bis zum Versanddatum, diesen Tag eingeschlossen (`stockAsOf`).
  const rankOf = (p: AllocationPayment): number => (p.amountCents < 0 ? (namesMonth(p) ? 2 : 0) : p.designatedComponent === 'baseRent' ? 3 : 1)
  const ordered = payments.filter(isRent).slice().sort((a, b) => compareText(a.date, b.date) || rankOf(a) - rankOf(b) || compareText(a.id, b.id))
  if (!ordered.some(namesMonth)) return allocateInOrder(t, ordered, knownFrom).slices

  // #1532: `current` sind die Zahlungen, wie sie nach den bisherigen Rückgaben mit Monat noch gelten.
  const out: AllocationSlice[] = []
  let current: AllocationPayment[] = []
  let added = new Set<string>()
  const given = new Map(ordered.map((p) => [p.id, p.amountCents]))
  const settle = (): Allocation => {
    const now = allocateInOrder(t, current, knownFrom)
    out.push(...now.slices.filter((s) => added.has(s.paymentId)))
    added = new Set()
    return now
  }
  for (const p of ordered) {
    if (!namesMonth(p)) {
      current.push(p)
      added.add(p.id)
      continue
    }
    const before = settle()
    let after = before
    let rest = -p.amountCents
    const returns: string[] = []
    while (rest > 0) {
      const found = returnedPart(current, after, p.designatedMonth, rest, given)
      const take = Math.min(rest, found?.cents ?? rest)
      current = found === null ? [...current, { ...p, amountCents: -rest }] : current.map((x) => (x.id === found.id ? { ...x, amountCents: x.amountCents - take } : x))
      if (found !== null) returns.push(found.id)
      rest -= take
      after = allocateInOrder(t, current, knownFrom)
    }
    out.push(...changeBy(p, before.slices, after.slices).map((s) => (returns.length > 0 ? { ...s, returns } : s)))
  }
  settle()
  return out
}

// #1532: Welche Zahlung gab eine Rückgabe über `cents` für `month` zurück, und wie viel ist von ihr noch da? In Frage kommen
// Zahlungen, die den Monat selbst nennen, und solche, die ihn getilgt haben. Der genau gleiche Betrag geht vor: 300 € für April, dann
// 350 € ohne Monat für März und April, 350 € zurück sind die zweite. Darunter zuerst eine, von der
// noch nichts zurückging (`given`: die Beträge, wie sie kamen): Der Rest einer angebrochenen ist nur zufällig so hoch. Sonst die, die den Monat nennt; von mehreren die jüngste.
// Nie eine Aufrechnung im Anschreiben (#1013) oder eine Verrechnung der Vergütung (#830): Die gibt keine Bank zurück.
function returnedPart(current: readonly AllocationPayment[], state: Allocation, month: string, cents: number, given: ReadonlyMap<string, number>): { id: string; cents: number } | null {
  const left = new Map<string, number>()
  const covers = new Set<string>()
  for (const e of state.stack) {
    if (e.fixed === true) continue
    left.set(e.paymentId, (left.get(e.paymentId) ?? 0) + e.parts.reduce((a, b) => a + b, 0))
    if (e.month === monthIndex(month)) covers.add(e.paymentId)
  }
  const known = current.filter((p) => p.amountCents > 0 && isRecordedRent(p)).map((p) => ({ id: p.id, cents: left.get(p.id) ?? 0, named: p.designatedMonth === month })).filter((p) => p.cents > 0)
  const naming = known.filter((p) => p.named)
  const covering = known.filter((p) => covers.has(p.id))
  const same = (p: { cents: number }): boolean => p.cents === cents
  const whole = (p: { id: string; cents: number }): boolean => same(p) && p.cents === given.get(p.id)
  return naming.findLast(whole) ?? covering.findLast(whole) ?? naming.findLast(same) ?? covering.findLast(same) ?? naming.at(-1) ?? covering.at(-1) ?? null
}

// #1532: die Teile einer Rückgabe mit Monat: was sich je Monat und Bestandteil durch sie ändert, jüngste zuerst. Rückt in
// einer Forderung nur eine Zahlung an die Stelle der anderen, steht dort nichts.
function changeBy(p: AllocationPayment, before: readonly AllocationSlice[], after: readonly AllocationSlice[]): AllocationSlice[] {
  type Cell = { month: string | null; component: RentComponent; byOrigin: Map<string, number> }
  const cells = new Map<string, Cell>()
  const count = (list: readonly AllocationSlice[], sign: 1 | -1): void => {
    for (const s of list) {
      const key = `${s.month}|${s.component}`
      const cell = cells.get(key) ?? { month: s.month, component: s.component, byOrigin: new Map<string, number>() }
      const origin = s.reversesPaidOn ?? s.paidOn
      cell.byOrigin.set(origin, (cell.byOrigin.get(origin) ?? 0) + sign * s.cents)
      cells.set(key, cell)
    }
  }
  count(before, -1)
  count(after, 1)
  return [...cells.values()].reverse().flatMap(({ month, component, byOrigin }) => {
    let net = [...byOrigin.values()].reduce((a, b) => a + b, 0)
    return [...byOrigin].sort(([a], [b]) => compareText(b, a)).flatMap(([origin, cents]): AllocationSlice[] => {
      if (net === 0 || Math.sign(cents) !== Math.sign(net)) return []
      const part = Math.sign(net) * Math.min(Math.abs(net), Math.abs(cents))
      net -= part
      return [{ paymentId: p.id, paidOn: p.date, month, component, cents: part, reversesPaidOn: origin }]
    })
  })
}

// Der Stapel der Zuordnungen für Rücknahmen (zuletzt zuerst): je Zahlung, Monat und Klasse ein Eintrag mit seinen noch nicht
// zurückgenommenen Teilen. `fixed`: Tilgung einer gebundenen Buchung der Aufrechnung (#1013); eine Rücklastschrift nimmt sie
// nicht zurück.
type StackEntry = { month: number | null; components: RentComponent[]; parts: number[]; paidOn: string; paymentId: string; fixed?: true }
type Allocation = { slices: AllocationSlice[]; stack: StackEntry[] }

// Verteilt Mietzahlungen in genau dieser Reihenfolge; ein Monat an einer negativen zählt hier nicht.
function allocateInOrder(t: AllocationTenancy, ordered: readonly AllocationPayment[], knownFrom: string | null): Allocation {
  const reachOf = (paidMonth: number): number => (knownFrom === null || paidMonth >= monthIndex(knownFrom) ? Infinity : monthIndex(knownFrom) - 1)
  const first = monthIndex(t.start)
  const last = t.end === null ? null : monthIndex(t.end)
  const recorded = (month: string): boolean => isTrackedMonth(t, month)
  // #1119: das Mietverhältnis mit seinem Ende laut Vertrag, für die Monate eines anderen Programms.
  const contract = t.elsewhere === undefined ? t : { ...t, end: t.elsewhere.end }
  const sollCache = new Map<number, MonthSoll>()
  const sollOf = (k: number): MonthSoll => {
    let s = sollCache.get(k)
    if (!s) { s = claimOf(inElsewhere(t, k) ? contract : t, monthAt(k)); sollCache.set(k, s) }
    return s
  }
  const allocated = new Map<number, MonthSoll>()
  const allocatedOf = (k: number): MonthSoll => {
    let a = allocated.get(k)
    if (!a) { a = zero(); allocated.set(k, a) }
    return a
  }
  const openOf = (k: number, c: SollComponent): number => sollOf(k)[c] - allocatedOf(k)[c]
  // Je Monat und Bestandteil die Abrechnung, die ihn in ihren Saldo genommen hat; je Abrechnung, was ohne Bestimmung noch
  // tilgen darf.
  // Monate, die das Konto nicht führt (`ledgerTenancy`), gelten als bezahlt und zehren die Anrechnung zuerst auf, mit ihrem
  // Soll aus dem Vertrag (`sollCents`): `t` beginnt hier schon mit dem Konto und kennt für sie kein Soll.
  const groups = (t.absorbedPrepayments ?? []).map((g) => {
    const keys = g.parts.map((x) => [monthIndex(x.month), x.component] as const)
    const before = g.parts.reduce((sum, x) => (recorded(x.month) ? sum : sum + Math.max(0, x.sollCents)), 0)
    return { keys: keys.filter(([k]) => recorded(monthAt(k))), creditedCents: g.creditedCents - before, after: g.after }
  })
  const groupOf = new Map<string, (typeof groups)[number]>()
  for (const g of groups) for (const [k, c] of g.keys) if (!groupOf.has(`${k}|${c}`)) groupOf.set(`${k}|${c}`, g)
  // Alle diese Teile, ältester Monat zuerst, Vorauszahlung vor Heizvorauszahlung (für Schritt 3b).
  const absorbedKeys = [...new Map(groups.flatMap((g) => g.keys).map(([k, c]) => [`${k}|${c}`, [k, c] as const])).values()]
    .sort((a, b) => a[0] - b[0] || CLASS_A.indexOf(a[1]) - CLASS_A.indexOf(b[1]))
  const budgetOf = (k: number, c: SollComponent): number => {
    const g = groupOf.get(`${k}|${c}`)
    return g === undefined ? Infinity : Math.max(0, g.creditedCents - g.keys.reduce((sum, [m, x]) => sum + allocatedOf(m)[x], 0))
  }

  const out: AllocationSlice[] = []
  const stack: StackEntry[] = []
  const sourceOf = (p: AllocationPayment): Pick<StackEntry, 'paidOn' | 'paymentId' | 'fixed'> =>
    ({ paidOn: p.date, paymentId: p.id, ...(p.designatedComponent === 'baseRent' ? { fixed: true } : {}) })
  // #1084: Je Klasse der erste Monat, vor dem jeder Monat dieser Klasse ganz getilgt ist (`openOf` ≤ 0 für jeden
  // Bestandteil). Schritt 2 beginnt dort statt beim ersten Monat des Kontos: `payClass` gäbe für diese Monate `rest`
  // unverändert zurück, ohne etwas zu buchen. Getilgtes bleibt getilgt, nur eine Rücknahme öffnet einen Monat wieder,
  // dann rückt die Grenze auf ihn zurück. Vorher ging jede Zahlung alle Monate seit dem Beginn des Kontos durch, bei
  // langen Mietverhältnissen der größte Teil der ersten Anfrage nach dem Start.
  const paidBelow = [first, first]
  const emit = (p: AllocationPayment, k: number | null, component: RentComponent, cents: number, reversesPaidOn?: string): void => {
    if (cents === 0) return
    if (k !== null && component !== 'unallocated') allocatedOf(k)[component] += cents
    if (k !== null && cents < 0) for (let i = 0; i < paidBelow.length; i++) paidBelow[i] = Math.min(paidBelow[i] ?? first, k)
    const month = k === null ? null : monthAt(k)
    // Folgen in einer Zahlung zwei Teile derselben Forderung aufeinander (Rücknahme über zwei Einträge derselben
    // zurückgenommenen Zahlung), ein Teil.
    const prev = out.at(-1)
    if (prev && prev.paymentId === p.id && prev.month === month && prev.component === component && Math.sign(prev.cents) === Math.sign(cents) && prev.reversesPaidOn === reversesPaidOn) prev.cents += cents
    else out.push({ paymentId: p.id, paidOn: p.date, month, component, cents, ...(reversesPaidOn !== undefined ? { reversesPaidOn } : {}) })
  }

  // Tilgt aus `rest` die offenen Teile einer Klasse in einem Monat, verhältnismäßig; gibt den Rest zurück. Ohne Bestimmung
  // (`designated` falsch) und nach dem Tag des Abschlusses höchstens, was die Abrechnung noch angerechnet hat (`budgetOf`).
  // `cap` (#988): höchstens so viel tilgt die Zahlung in diesem Monat über alle Bestandteile (der nicht gestundete Teil).
  const payClass = (p: AllocationPayment, k: number, comps: readonly SollComponent[], rest: number, designated = false, cap = Infinity): number => {
    if (rest <= 0 || cap <= 0) return rest
    const opens: number[] = []
    // #651: die Abrechnung je Bestandteil einmal nachgeschlagen; ohne jede Abrechnung (der übliche Fall) gar nicht.
    const groupsHere = groupOf.size === 0 ? null : comps.map((c) => groupOf.get(`${k}|${c}`))
    for (const [j, c] of comps.entries()) {
      // Teilen sich zwei Bestandteile eines Monats eine Abrechnung, mindert der erste das, was dem zweiten bleibt.
      const g = groupsHere?.[j]
      const free = designated || g === undefined || compareText(p.date, g.after) <= 0
      if (free) {
        opens.push(openOf(k, c))
        continue
      }
      const used = opens.reduce((sum, o, i) => (groupsHere?.[i] === g ? sum + o : sum), 0)
      opens.push(Math.max(0, Math.min(openOf(k, c), budgetOf(k, c) - used)))
    }
    const open = opens.reduce((a, b) => a + b, 0)
    if (open <= 0) return rest
    const take = Math.min(rest, open, cap)
    const parts = take === open ? opens : largestRemainder(take, opens.map((o) => (take * o) / open), [...comps])
    for (const [i, c] of comps.entries()) emit(p, k, c, parts[i] ?? 0)
    stack.push({ month: k, components: [...comps], parts: comps.map((_, i) => parts[i] ?? 0), ...sourceOf(p) })
    return rest - take
  }

  // #988: die gestundeten Teile, die für diese Zahlung gelten: Vereinbarung **vor** ihrem Tag angelegt. Eine Zahlung vom
  // Tag des Anlegens steckt schon im vereinbarten Betrag (er ist der beim Anlegen offene) und tilgt wie ohne Vereinbarung
  // (Gegenprüfung nach der Durchsicht).
  type Deferred = { k: number; cents: number; dueOn: string; rateMonth: number }
  const totalOpenOf = (k: number): number => COMPONENTS.reduce((a, c) => a + openOf(k, c), 0)
  const deferralsOf = (p: AllocationPayment): Deferred[] =>
    (t.deferredRent ?? []).filter((d) => compareText(p.date, d.from) > 0)
      .flatMap((d) => d.parts.filter((x) => MONTH_KEY.test(x.month) && x.cents > 0).map((x) => ({ k: monthIndex(x.month), cents: x.cents, dueOn: x.dueOn, rateMonth: monthIndex(x.dueOn) })))
  // Was im Monat k über allen Teilen liegt, deren Rate erst nach dem Tag `until` fällig wird (Durchsicht M1: nach dem Tag;
  // für das Ende eines Monats `until` = 'JJJJ-MM-31', das als Text hinter jedem Tag des Monats steht).
  const capOf = (deferred: readonly Deferred[], k: number, until: string): number => {
    if (deferred.length === 0) return Infinity
    const held = deferred.reduce((a, x) => (x.k === k && compareText(x.dueOn, until) > 0 ? a + x.cents : a), 0)
    return held === 0 ? Infinity : Math.max(0, totalOpenOf(k) - held)
  }
  // Ein gestundeter Monat in einem Zug, A vor B, höchstens bis `cap`.
  const payCapped = (p: AllocationPayment, k: number, rest: number, cap: number): number => {
    const before = rest
    rest = payClass(p, k, CLASS_A, rest, false, cap)
    return payClass(p, k, CLASS_B, rest, false, cap - (before - rest))
  }

  const unclaimed = (p: AllocationPayment, rest: number): void => {
    if (rest <= 0) return
    emit(p, null, 'unallocated', rest)
    stack.push({ month: null, components: ['unallocated'], parts: [rest], ...sourceOf(p) })
  }

  const allocate = (p: AllocationPayment): void => {
    let rest = p.amountCents
    const paidMonth = monthIndex(p.date)
    const deferred = deferralsOf(p)
    // 1. Bestimmung des Mieters (§ 366 Abs. 1 BGB; VIII ZR 84/17 Rn. 56). Ein Monat außerhalb des Mietverhältnisses
    //    wirkt wie keine Bestimmung (krumm, nicht kaputt; #281 nennt ihn).
    const designated = p.designatedMonth
    // #1119: Ab dem Monat des anderen Programms gezahlt, gilt eigene Reihenfolge: Ein genannter Monat von dort bekommt seine
    //    Zahlung und nie ein Rückstand davor; ohne Bestimmung zuerst der Rückstand, dann der Monat des Datums. Was
    //    darüber hinausgeht, bleibt ohne Forderung: Das Soll dort kann inzwischen ein anderes sein. Davor gezahlt, tilgt
    //    eine Zahlung wie ohne die Angabe, auch im Voraus.
    const late = t.elsewhere !== undefined && paidMonth >= monthIndex(t.elsewhere.from)
    if (designated && MONTH_KEY.test(designated) && (monthShare(t, designated).days > 0 || inElsewhere(t, monthIndex(designated)))) {
      const k = monthIndex(designated)
      if (p.designatedComponent === 'baseRent') rest = payClass(p, k, ['baseRent'], rest, true)
      else {
        rest = payClass(p, k, CLASS_A, rest, true)
        rest = payClass(p, k, CLASS_B, rest, true)
      }
      if (late && inElsewhere(t, k)) return unclaimed(p, rest)
    }
    // #1013, Durchsicht S2: Eine Buchung, die nur die Grundmiete tilgt (Aufrechnung im Anschreiben), tilgt auch mit ihrem
    //    Rest nie eine Vorauszahlung: nur die Grundmiete fälliger Monate, älteste zuerst, sonst bleibt sie ohne Forderung.
    if (p.designatedComponent === 'baseRent') {
      const dueUntil = last === null ? paidMonth : Math.min(paidMonth, last)
      for (let k = first; k <= dueUntil && rest > 0; k++) rest = payClass(p, k, ['baseRent'], rest, false, capOf(deferred, k, p.date))
      return unclaimed(p, rest)
    }
    // 2. Fällige Monate: zuerst alle offenen A-Teile, ältester zuerst, dann alle B-Teile (Rn. 57).
    const dueLast = last === null ? paidMonth : Math.min(paidMonth, last)
    //    #988: Von einem gestundeten Monat nur, was mit einer Rate bis zum Tag der Zahlung fällig ist. Der Deckel gilt
    //    für beide Klassen zusammen; was A nimmt, fehlt B.
    for (const [i, comps] of [CLASS_A, CLASS_B].entries()) {
      let k = Math.max(first, paidBelow[i] ?? first)
      while (k <= dueLast && comps.every((c) => openOf(k, c) <= 0)) k++
      paidBelow[i] = k
      for (; k <= dueLast && rest > 0; k++) rest = payClass(p, k, comps, rest, false, capOf(deferred, k, p.date))
    }
    // 3. Noch nicht fällige Monate, je Monat A vor B; die Grenze nur bei offenem Ende. #988: Im Monat einer Rate zuerst
    //    die gestundeten Teile, die mit ihr fällig werden (ältere Forderung), dann die Miete des Monats; Raten später im
    //    Monat der Zahlung kommen vor der Miete des Folgemonats.
    //    #1119: Von einer Zahlung ab dem Monat des anderen Programms nur der Monat ihres Datums (`contractMonth`).
    const own = late ? contractMonth(t, paidMonth) : null
    const reach = reachOf(paidMonth)
    const futureLast = Math.min(reach, own ?? (contract.end === null ? paidMonth + FUTURE_MONTHS : monthIndex(contract.end)))
    const rateMonths = new Set(deferred.map((x) => x.rateMonth))
    for (let k = Math.min(paidMonth, own ?? paidMonth); k <= futureLast && rest > 0; k++) {
      if (rateMonths.has(k)) {
        const monthEnd = `${monthAt(k)}-31`
        for (const j of [...new Set(deferred.filter((x) => x.rateMonth === k).map((x) => x.k))].sort((a, b) => a - b)) {
          rest = payCapped(p, j, rest, capOf(deferred, j, monthEnd))
        }
      }
      if (own === null ? k <= paidMonth || k < first : k !== own || !inElsewhere(t, k)) continue
      rest = payClass(p, k, CLASS_A, rest)
      rest = payClass(p, k, CLASS_B, rest)
    }
    // 3a. #988: Gestundete Teile, deren Rate nach dem Ende des Mietverhältnisses bzw. der Grenze liegt, der Reihe der Raten
    //    nach; ohne Deckel, es gibt danach keine andere Forderung mehr.
    for (const k of [...deferred].sort((a, b) => a.rateMonth - b.rateMonth || a.k - b.k).map((x) => x.k)) {
      if (rest <= 0) break
      rest = payCapped(p, k, rest, Infinity)
    }
    // 3b. Bleibt danach etwas, tilgt es die Vorauszahlungen im Saldo einer Abrechnung doch, älteste zuerst: Sie sind die
    //    einzige Forderung, die es noch gibt (sonst stünde Geld des Mieters ohne Forderung da). Was so gezahlt ist, zählt
    //    als nachgezahlt und steht ihm am Posten der Abrechnung zu (#790, P6: Auszug zum Jahresende, Dezember nachgezahlt).
    //    Nicht mit laufenden Monaten in einem anderen Programm (#1119): Dort gibt es weitere Forderungen.
    if (own === null || !inElsewhere(t, own)) for (const [k, c] of absorbedKeys) {
      if (rest <= 0) break
      if (k <= reach) rest = payClass(p, k, [c], rest, true)
    }
    // 4. Ohne Forderung.
    unclaimed(p, rest)
  }

  // 5. Rücknahme: die zuletzt vorgenommenen Zuordnungen, zuletzt zuerst. #1013 (Gegenprüfung): ohne die Tilgung einer
  //    Aufrechnung im Anschreiben; sie bleibt auf ihrem Monat, und gewöhnliche Zahlungen werden zurückgenommen wie bisher.
  const reverse = (p: AllocationPayment): void => {
    let rest = -p.amountCents
    while (rest > 0) {
      const at = stack.findLastIndex((e) => e.fixed !== true)
      const top = at < 0 ? undefined : stack[at]
      if (!top) break
      const held = top.parts.reduce((a, b) => a + b, 0)
      const take = Math.min(rest, held)
      const back = take === held ? top.parts : largestRemainder(take, top.parts.map((x) => (take * x) / held), top.components)
      for (const [i, c] of top.components.entries()) {
        const cents = back[i] ?? 0
        emit(p, top.month, c, -cents, top.paidOn)
        top.parts[i] = (top.parts[i] ?? 0) - cents
      }
      if (take === held) stack.splice(at, 1)
      rest -= take
    }
    if (rest > 0) emit(p, null, 'unallocated', -rest)
  }

  for (const p of ordered) {
    if (p.amountCents > 0) allocate(p)
    else if (p.amountCents < 0) reverse(p)
  }
  return { slices: out, stack }
}

// Geführte Monate ohne eingetragene Kaltmiete (#1295, #1297), höchstens bis zum Monat `until`; ausdrücklich 0 € ist ein Eintrag.
// `knownFrom`: der erste Monat mit Eintrag, `null` ohne jeden.
export type RentGap = { from: string; to: string; knownFrom: string | null }
export function rentGapOf(tracked: AllocationTenancy, until: string): RentGap | null {
  if (!isTracked(tracked)) return null
  const from = tracked.start.slice(0, 7)
  const knownFrom = (tracked.baseRents ?? []).reduce<string | null>((a, r) => (a === null || compareText(r.from, a) < 0 ? r.from : a), null)
  if (compareText(from, until) > 0 || (knownFrom !== null && compareText(knownFrom, from) <= 0)) return null
  const lasts = [until, ...(tracked.end === null ? [] : [tracked.end.slice(0, 7)]), ...(knownFrom === null ? [] : [monthAt(monthIndex(knownFrom) - 1)])]
  return { from, to: lasts.reduce((a, b) => (compareText(b, a) < 0 ? b : a)), knownFrom }
}

// Ist ein Mehr an Rückstand aus der zweiten Rechnung (`moreCents`) eine Warnung wert (#1297)? Nicht, was sich als echte
// Vorauszahlung erklärt: Aus der Zeit ohne Eintrag bleibt nach der ersten eingetragenen Kaltmiete für diese Monate etwas übrig
// (Zahlung im Vormonat, zwei Monate oder ein Quartal voraus). Was danach unerklärt ist, muss zwei Monatsmieten erreichen: Eine
// einzelne kann am Tag der Zahlung oder an einem angebrochenen ersten Monat liegen. `strict`: die Teile der zweiten Rechnung.
export function rentGapMatters(t: AllocationTenancy, gap: RentGap, strict: readonly AllocationSlice[], moreCents: number): boolean {
  const { knownFrom } = gap
  if (knownFrom === null || moreCents <= 0) return false
  const first = (t.baseRents ?? []).filter((r) => r.monthlyCents > 0).reduce<MonthlySchedule | null>((a, r) => (a === null || compareText(r.from, a.from) < 0 ? r : a), null)
  if (first === null) return false
  const surplus = strict.reduce((a, s) => (s.month === null && compareText((s.reversesPaidOn ?? s.paidOn).slice(0, 7), knownFrom) < 0 ? a + s.cents : a), 0)
  let rent = 0
  for (let k = monthIndex(gap.from); k <= monthIndex(gap.to); k++) {
    const share = monthShare(t, monthAt(k))
    rent += Math.round((first.monthlyCents * share.days) / share.of)
  }
  const monthly = total(claimOf({ ...t, start: `${first.from}-01`, end: null }, first.from))
  return moreCents - Math.max(0, surplus - rent) >= 2 * monthly
}

export type MonthCoverage = {
  month: string
  soll: MonthSoll // die Forderung: das Monats-Soll, ein negatives als 0
  paid: MonthSoll // bis `until` getilgt (einschließlich, nach `paidOn`)
  covered: boolean // die Regel „bezahlt = Σ Teile ≥ Soll“, an dieser einen Stelle; ohne Soll gedeckt
  paidLaterOn: string | null // zum Stichtag nicht gedeckt, später gedeckt worden: der Tag, ab dem er gedeckt ist
  coveredOn: string | null // zum Stichtag gedeckt: der Tag, seit dem er ohne Unterbrechung gedeckt ist (#334); ohne Soll null
}

// Je Monat und Bestandteil: Soll und das bis `until` (einschließlich, nach `paidOn`) Getilgte. Gedeckt ist ein Monat,
// wenn die Summe seiner Teile das Soll erreicht, wie im Mietkonto; ein Monat ohne Soll ist gedeckt. `paidLaterOn`
// nennt für einen zum Stichtag nicht gedeckten Monat den Tag, an dem ihn spätere Zahlungen gedeckt haben (und seither
// gedeckt lassen); „noch nicht fällig“ entscheidet das Mietkonto mit seinem Stichtag (#334, `monthIsArrears` in calc.ts).
export function monthCoverage(t: AllocationTenancy, slices: readonly AllocationSlice[], months: readonly string[], until: string): MonthCoverage[] {
  const byMonth = new Map<string, AllocationSlice[]>()
  for (const s of slices) {
    if (s.month === null || s.component === 'unallocated') continue
    const list = byMonth.get(s.month)
    if (list) list.push(s)
    else byMonth.set(s.month, [s])
  }
  return months.map((month) => {
    const own = byMonth.get(month) ?? []
    const paid = zero()
    for (const s of own) if (s.paidOn <= until && s.component !== 'unallocated') paid[s.component] += s.cents
    // #1119: In einem anderen Programm geführt, ist nur das hier Getilgte Forderung; offen ist nie etwas.
    const soll = inElsewhere(t, monthIndex(month)) ? { ...paid } : claimOf(t, month)
    const sollTotal = total(soll)
    let sum = total(paid)
    const covered = sum >= sollTotal
    let paidLaterOn: string | null = null
    if (!covered) {
      const later = own.filter((s) => s.paidOn > until).sort((a, b) => compareText(a.paidOn, b.paidOn))
      for (let i = 0; i < later.length;) {
        const day = later[i]?.paidOn ?? ''
        for (; i < later.length && later[i]?.paidOn === day; i++) sum += later[i]?.cents ?? 0
        if (sum >= sollTotal) paidLaterOn ??= day
        else paidLaterOn = null
      }
    }
    // Seit wann gedeckt (#334, nur Auskunft): der Tag, ab dem die Summe der Teile bis zum Stichtag das Soll erreicht und
    // nicht wieder darunter fällt (eine Rücknahme danach beginnt neu).
    let coveredOn: string | null = null
    if (covered && sollTotal > 0) {
      const upTo = own.filter((s) => s.paidOn <= until).sort((a, b) => compareText(a.paidOn, b.paidOn))
      let run = 0
      for (let i = 0; i < upTo.length;) {
        const day = upTo[i]?.paidOn ?? ''
        for (; i < upTo.length && upTo[i]?.paidOn === day; i++) run += upTo[i]?.cents ?? 0
        if (run >= sollTotal) coveredOn ??= day
        else coveredOn = null
      }
    }
    return { month, soll, paid, covered, paidLaterOn, coveredOn }
  })
}

// Saldo zu Beginn des Tages `on`: Σ Mietzahlungen mit Datum < on − Σ Forderungen (Soll, negatives als 0) aller Monate des Mietverhältnisses vor dem
// Monat von `on`. Positiv = Guthaben (vorausbezahlt), negativ = Rückstand. Gleich der Summe der vorausbezahlten Teile
// (Monat ab dem von `on`) und der Teile ohne Forderung, abzüglich der offenen Teile früherer Monate (Invariante in
// invariant-tilgung.test.ts). Zahlungen aus der Abrechnung zählen nicht. #1119: In den Monaten eines anderen Programms ist die
// Forderung das vor `on` Getilgte, und was von Zahlungen aus dieser Zeit ohne Forderung blieb, zählt nicht.
export function openingBalance(t: AllocationTenancy, payments: readonly AllocationPayment[], on: string): number {
  const paid = payments.filter((p) => isRent(p) && p.date < on).reduce((a, p) => a + p.amountCents, 0)
  const first = monthIndex(t.start)
  const before = monthIndex(on) - 1
  const lastMonth = t.end === null ? before : Math.min(before, monthIndex(t.end))
  let soll = 0
  for (let k = first; k <= lastMonth; k++) soll += total(claimOf(t, monthAt(k)))
  if (t.elsewhere !== undefined) {
    for (const s of allocateRentPayments(t, payments)) {
      if (compareText(s.paidOn, on) >= 0) continue
      if (s.month === null ? isUnclaimedElsewhere(t, s) : monthIndex(s.month) <= before && inElsewhere(t, monthIndex(s.month))) soll += s.cents
    }
  }
  return paid - soll
}
