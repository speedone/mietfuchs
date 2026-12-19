// Speichern einer Mieterhöhung (#191, PR 3): Entwurf, Versand, Antwort des Mieters, Rücknahme und die Übernahme in die
// Kaltmiete-Staffel. Rein bis auf die Marken (Prüfsumme); die Routen in index.ts lesen den Bestand, rechnen mit
// `planRentIncrease` (rentIncrease.ts) und schreiben in einer Transaktion. Vorbild ist die Übernahme der Vorauszahlung
// (#317, prepaymentSteps.ts): Marke des gesehenen Stands, 409 mit dem neuen, eine Transaktion, `patchTenancyIn`.
//
// - **Die Staffel bleibt die einzige Quelle des Solls.** Eine Stufe schreibt erst die Zustimmung (Vergleichsmiete, auch
//   teilweise) bzw. der Versand (Indexmiete, wirkt ohne Zustimmung, § 557b Abs. 3 BGB). **Schweigen ist keine Zustimmung**
//   (§ 558b Abs. 2 BGB, Gegenprüfung S8): Nach Ablauf der Frist geschieht nichts von selbst.
// - **Höchstens ein offenes Verlangen je Mietverhältnis**: ein Entwurf, oder ein versandtes Verlangen nach § 558 ohne Antwort.
// - **Zurücknehmen** entfernt eine so geschriebene Stufe nur, wenn sie unverändert ist; sonst 409 mit Satz.
// - **Versand rechnet neu** mit dem tatsächlichen Zugang und friert diese Rechnung getrennt ein (`basis.sentPlan`); die
//   Grundlage des gedruckten Schreibens (`basis.plan`) bleibt, damit ein Nachdruck das verschickte Schreiben ergibt
//   (Durchsicht M1). Nennt das gedruckte Schreiben zum tatsächlichen Zugang andere Zahlen (bisherige Miete,
//   Kappungsgrenze, Monat, verlangte Miete, Ende der Zustimmungsfrist), wird nicht gespeichert, sondern neu angelegt.
import { createHash } from 'node:crypto'
import type {
  AnnouncedPrepayment, FlatRateCovers, PrepaymentTakeover, Property, RentEntry, RentIncrease, RentIncreaseBasis, RentIncreaseDecision, RentIncreaseLetterInput, RentIncreasePlan, RentLetterBlock,
  RentIncreaseRequest, RentIncreaseView, Settings, Tenancy, Unit,
} from '../../shared/types.ts'
import { effectiveLandlord, entranceOf, footerLine, premisesOf, recipientLines, returnLine, unitAddress } from '../../shared/landlord.ts'
import { salutationOf } from '../../shared/letter.ts'
import { mergeRentLetterTexts } from '../../shared/rentLetterTexts.ts'
import { rateAtMonth } from '../../shared/monthRate.ts'
import { germanDate } from '../../shared/law/register.ts'
import { addMonths, monthName } from '../../shared/monthlyInfo.ts'
import { compareText } from './apportion.ts'
import { otherPlantOnly, planPrepaymentSteps, stepWrites, type StepInput, type StepLetter } from './prepaymentSteps.ts'

// Eine Ablehnung, deren Satz schon für den Nutzer geschrieben ist; die Fehlerbehandlung in index.ts gibt Status und Satz
// weiter.
export class RentIncreaseError extends Error {
  status: 400 | 404 | 409
  constructor(status: 400 | 404 | 409, message: string) {
    super(message)
    this.status = status
  }
}

const euro = (cents: number): string => `${(cents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`
const hash = (x: unknown): string => createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 32)

// Offen ist ein Entwurf und ein versandtes Verlangen nach § 558 ohne Antwort. Eine versandte Indexerklärung wirkt schon.
export const isOpen = (x: Pick<RentIncrease, 'kind' | 'status'>): boolean => x.status === 'draft' || (x.kind === 'comparison' && x.status === 'sent')

// Die Marke eines Plans: Sie ändert sich mit dem Plan und mit jedem Verlangen des Mietverhältnisses, damit ein zweiter
// Klick auf „Entwurf anlegen“ nicht zwei Entwürfe anlegt.
export function planToken(plan: RentIncreasePlan, increases: readonly Pick<RentIncrease, 'id' | 'status'>[]): string {
  return hash([plan, increases.map((x) => [x.id, x.status])])
}

// Die Marke eines Verlangens: die Zeile und die Kaltmiete-Staffel, aus der eine Rücknahme eine Stufe entfernen würde.
export function increaseToken(x: RentIncrease, t: { baseRents: readonly RentEntry[] }): string {
  return hash([x, [...t.baseRents].sort((a, b) => compareText(a.from, b.from))])
}
export const viewOf = (x: RentIncrease, t: { baseRents: readonly RentEntry[] }): RentIncreaseView => ({ ...x, token: increaseToken(x, t) })

// ---------- Entwurf ----------

export type BasisInput = {
  today: string
  request: RentIncreaseRequest
  plan: RentIncreasePlan
  letter: RentIncreaseLetterInput
  tenancy: Tenancy
  unit: Pick<Unit, 'name' | 'areaM2'> & Partial<Pick<Unit, 'id' | 'address' | 'parentUnitId'>>
  // #964: die Wohnung eines Zimmers, für die Anschrift des Eingangs (`entranceOf`)
  parent?: Pick<Unit, 'id'> & Partial<Pick<Unit, 'address'>>
  property: Property | null
  settings: Pick<Settings, 'landlordName' | 'iban' | 'paymentDeadlineDays' | 'landlordAddress' | 'landlordContact'>
  // #793: die freien Texte, Vorgabe, Vorlagen und eigene übereinander (`mergeRentLetterTexts`); ohne Angabe die Vorgaben
  // mit den eigenen Texten des Schreibens.
  texts?: Record<RentLetterBlock, string>
  // Praxistest 0.22: die angekündigte Anpassung der Vorauszahlung (`announcedPrepayment`), sonst keine.
  announced?: AnnouncedPrepayment | null
  // Durchsicht 3 zu #1041: die mit der getrennten Heizkostenabrechnung angekündigte Heizvorauszahlung
  // (`announcedHeatingPrepayment`), sonst keine.
  announcedHeating?: AnnouncedPrepayment | null
  // Durchsicht 5 zu #1041: die Vorauszahlungen nach Übernahme aller Ankündigungen (`prepaymentAnnouncements`)
  takeover?: PrepaymentTakeover | null
}

// Die mit der Abrechnung angekündigte Anpassung der Vorauszahlung, die das Schreiben nennen muss (Praxistest 0.22,
// Durchsicht S2). Es zählt nur die jüngste versendete Abrechnung (`sentAt`) mit einem Anschreiben an diesen Mieter; nennt
// sie keine Anpassung, gilt keine. Wann die Staffel die Ankündigung übernommen hat, lässt sich nicht sicher feststellen
// (Stufen tragen keinen Tag ihres Anlegens); als übernommen gilt deshalb jede Stufe der Vorauszahlung oder der
// Heizvorauszahlung im Abstand von höchstens zwei Monaten zum angekündigten Monat, gleich welcher Betrag. Übernommen und
// bis zum Wirksamwerden begonnen: nichts zu nennen (die Staffel nennt den Betrag). Übernommen, aber später: der Satz neutral
// ohne Betrag. Nicht übernommen: Betrag und Monat, mit dem Teil für die Heizung, wenn die Ankündigung ihn nannte.
// `withoutHeating` (Durchsicht 2 zu #1041): Der Vorschlag der Abrechnung galt nur der übrigen Vorauszahlung
// (`suggestionWithoutHeating`, sonst getrennte Heizung, `separateHeating`), wie in `stepInputOf` (index.ts).
// `periodTo` und `heatingSeparateAt` (Durchsicht 3 zu #1041): Ende des Zeitraums und ob eine Anlage im Monat getrennt
// abrechnet (für ein Mietverhältnis: eine, die seine Wohnung versorgt), damit „ohne Heizung“ nur gilt, wo die eigene
// Anlage getrennt abrechnet (`otherPlantOnly`, wie bei der Übernahme in die Staffel).
export type SentStepLetters = {
  sentAt: string | null; letters: readonly StepLetter[]; withoutHeating?: boolean
  periodTo?: string; heatingSeparateAt?: (month: string, tenancyId?: string) => boolean
}
export function announcedPrepayment(
  settlements: readonly SentStepLetters[], t: Pick<Tenancy, 'id' | 'prepayments' | 'heatingPrepayments'>, month: string,
): AnnouncedPrepayment | null {
  const found = latestLetterOf(settlements, t.id)
  if (found === undefined || found.letter.from === null) return null
  const { source: latest, letter: last } = found
  const announcedFrom = found.letter.from
  const near = (from: string): boolean => from >= addMonths(announcedFrom, -2) && from <= addMonths(announcedFrom, 2)
  const ownIncluded = ownHeatingIncluded(latest, announcedFrom, t.id)
  // Durchsicht 4 zu #1041, M1: Gilt der Vorschlag nur der übrigen Vorauszahlung (Weg d), übernimmt ihn nur eine Stufe der
  // übrigen Vorauszahlung; eine Stufe der Heizstaffel gehört zur Heizkostenabrechnung.
  const withoutOwnHeating = latest.withoutHeating === true && !ownIncluded && last.heatingCents == null
  const steps = withoutOwnHeating ? t.prepayments : [...t.prepayments, ...(t.heatingPrepayments ?? [])]
  const step = steps.map((p) => p.from).filter(near).sort()[0]
  if (step !== undefined) return step <= month ? null : { neutral: true }
  const covers = latest.withoutHeating === undefined ? {} : { coversHeating: last.heatingCents != null || !latest.withoutHeating || ownIncluded }
  // Durchsicht 4 zu #1041, K1: deckt der Teil auch Wasser/Abwasser, wie im Anschreiben (#712)
  const water = last.heatingCents != null && last.coversWater === true ? { coversWater: true as const } : {}
  return { cents: last.cents, from: announcedFrom, ...(last.heatingCents != null ? { heatingCents: last.heatingCents } : {}), ...water, ...covers }
}

// Die jüngste versendete Abrechnung (`sentAt`) mit einem Anschreiben an diesen Mieter und ihr Schreiben an ihn.
function latestLetterOf<S extends SentStepLetters>(settlements: readonly S[], tenancyId: string): { source: S & { sentAt: string }; letter: StepLetter } | undefined {
  const latest = settlements
    .filter((c): c is S & { sentAt: string } => !!c.sentAt && c.letters.some((l) => l.tenancyId === tenancyId))
    .sort((a, b) => compareText(a.sentAt, b.sentAt)).at(-1)
  const letter = latest?.letters.find((l) => l.tenancyId === tenancyId)
  return latest === undefined || letter === undefined ? undefined : { source: latest, letter }
}

// Durchsicht 3 zu #1041: Der Vorschlag galt nur deshalb „ohne Heizung“, weil eine andere Anlage getrennt abrechnet.
function ownHeatingIncluded(s: SentStepLetters, from: string, tenancyId: string): boolean {
  return s.periodTo !== undefined && s.heatingSeparateAt !== undefined && otherPlantOnly(s.heatingSeparateAt, s.periodTo, from, tenancyId)
}

// Ob das Schreiben der Betriebskostenabrechnung die Heizung einschließt (mit Teil, ganze Vorauszahlung, oder die eigene
// Anlage rechnet nicht getrennt ab). Ohne Merkmal `withoutHeating` (vor Durchsicht 2) gilt der Betrag der ganzen.
function coversHeatingOf(s: SentStepLetters, l: StepLetter, tenancyId: string): boolean {
  return l.heatingCents != null || s.withoutHeating !== true || (l.from !== null && ownHeatingIncluded(s, l.from, tenancyId))
}

// Durchsicht 3 zu #1041, S: Was die getrennte Heizkostenabrechnung (Weg d) für die Heizvorauszahlung ankündigt. Dieselbe
// Regel wie `announcedPrepayment`, nur gemessen an der Heizstaffel: Eine Stufe der übrigen Vorauszahlung übernimmt sie nicht.
// Durchsicht 5 zu #1041: Es zählt die jüngste Heizkostenabrechnung (erst gewählt, dann geprüft; eine ältere rückt nie nach).
// Ohne Monat (vor #317) ist sie keine Ankündigung. Sie zählt nur, wenn eine Anlage der Wohnung im angekündigten Monat
// getrennt abrechnet (`separateAt`), und nicht, wenn danach eine Betriebskostenabrechnung angekündigt hat, die die Heizung
// einschließt (`coveringSentAt`, ihr Versanddatum): Für den Heizteil gilt die jüngste Erklärung.
export function announcedHeatingPrepayment(
  settlements: readonly SentStepLetters[], t: Pick<Tenancy, 'id' | 'prepayments' | 'heatingPrepayments'>, month: string,
  o: { separateAt?: (month: string, tenancyId?: string) => boolean; coveringSentAt?: string | null } = {},
): AnnouncedPrepayment | null {
  const found = latestLetterOf(settlements, t.id)
  if (found === undefined || found.letter.from === null) return null
  if (o.separateAt !== undefined && !o.separateAt(found.letter.from, t.id)) return null
  if (o.coveringSentAt != null && compareText(o.coveringSentAt, found.source.sentAt) > 0) return null
  const plain = [{ sentAt: found.source.sentAt, letters: [found.letter] }]
  return announcedPrepayment(plain, { id: t.id, prepayments: t.heatingPrepayments ?? [], heatingPrepayments: [] }, month)
}

// Durchsicht 5 zu #1041: eine versandte Abrechnung als Quelle einer Ankündigung, für die Übernahme in die Staffel wie
// `stepInputOf` (index.ts): Betriebskostenabrechnung (`all`) oder getrennte Heizkostenabrechnung (`heating`).
export type AnnouncementSource = SentStepLetters & { scope: 'all' | 'heating'; closedAt: string; periodTo: string }
export type AnnouncementInput = {
  operating: readonly AnnouncementSource[]
  heating: readonly AnnouncementSource[]
  tenancy: Pick<Tenancy, 'id' | 'end' | 'prepayments' | 'heatingPrepayments'> & Partial<Pick<Tenancy, 'vat'>>
  month: string
  today: string
  separateAt?: (month: string, tenancyId?: string) => boolean
  vatAt?: StepInput['vatAt']
}

// Was das Schreiben zur Mieterhöhung über die Vorauszahlungen einfriert (Durchsicht 5 zu #1041): die Ankündigung der
// jüngsten Betriebskostenabrechnung, die der jüngsten Heizkostenabrechnung (wenn sie die jüngste Erklärung zum Heizteil
// ist) und, für die Aufschlüsselung, die Vorauszahlungen im Monat des Wirksamwerdens nach Übernahme aller versandten
// Ankündigungen in der Reihenfolge ihres Versands (`planPrepaymentSteps`, `stepWrites`, dieselben Regeln wie der Knopf
// „In die Staffel übernehmen“). Damit ist die Summe der Aufschlüsselung das Soll, das das Mietkonto nach der Übernahme
// führt. Sperrt die Übernahme einer Ankündigung, die im Monat noch gilt (keine spätere Stufe ihrer Staffel), steht der
// Betrag dieser Ankündigung für die Vorauszahlungen insgesamt.
export function prepaymentAnnouncements(i: AnnouncementInput): { announced: AnnouncedPrepayment | null; announcedHeating: AnnouncedPrepayment | null; takeover: PrepaymentTakeover | null } {
  const t = i.tenancy
  const withSeparate = (c: AnnouncementSource): AnnouncementSource => i.separateAt ? { ...c, heatingSeparateAt: i.separateAt } : c
  const operating = i.operating.map(withSeparate)
  const announced = announcedPrepayment(operating, t, i.month)
  const bk = latestLetterOf(operating, t.id)
  const coveringSentAt = bk !== undefined && bk.letter.from !== null && coversHeatingOf(bk.source, bk.letter, t.id) ? bk.source.sentAt : null
  const announcedHeating = announcedHeatingPrepayment(i.heating, t, i.month, { ...(i.separateAt ? { separateAt: i.separateAt } : {}), coveringSentAt })
  const sources = [...operating, ...i.heating]
    .flatMap((c) => {
      const letter = c.letters.find((l) => l.tenancyId === t.id)
      return c.sentAt && letter && letter.from !== null ? [{ c, letter, sentAt: c.sentAt }] : []
    })
    .sort((a, b) => compareText(a.sentAt, b.sentAt))
  if (sources.length === 0) return { announced, announcedHeating, takeover: null }
  let cur: AnnouncementInput['tenancy'] = { ...t, prepayments: [...t.prepayments], heatingPrepayments: [...(t.heatingPrepayments ?? [])] }
  const blocked: { from: string; cents: number; schedule: 'prepayments' | 'heatingPrepayments'; heatingOpen: boolean }[] = []
  for (const { c, letter, sentAt } of sources) {
    const plan = planPrepaymentSteps({
      scope: c.scope, separate: c.scope === 'all' && c.withoutHeating === true, periodTo: c.periodTo, closedAt: c.closedAt, sentAt,
      today: i.today, errors: [], letters: [letter], tenancies: [cur], months: {}, vatAt: i.vatAt ?? (() => null),
      ...(i.separateAt ? { heatingSeparateAt: i.separateAt } : {}),
    })
    const item = plan.items[0]
    if (item === undefined) continue
    if (item.state === 'blocked') {
      // Dieselbe Bedingung wie die Sperre nach #435 in `planPrepaymentSteps`: Weg d endet vor dem Monat, keine Heizstaffel.
      const separate = i.separateAt ?? (() => c.withoutHeating === true)
      const heatingOpen = c.scope === 'all' && c.withoutHeating === true && !separate(item.from) && rateAtMonth(cur.heatingPrepayments ?? [], item.from) === 0
      blocked.push({ from: item.from, cents: letter.cents, schedule: item.schedule, heatingOpen })
      continue
    }
    for (const w of stepWrites(plan, [cur], [t.id])) cur = { ...cur, [w.schedule]: w.entries }
  }
  const relevant = blocked.filter((b) => b.from <= i.month && !(cur[b.schedule] ?? []).some((e) => e.from > b.from && e.from <= i.month)).at(-1)
  const takeover: PrepaymentTakeover = relevant
    ? { blocked: true, cents: relevant.cents, ...(relevant.heatingOpen ? { heatingOpen: true as const } : {}) }
    : { operatingCents: rateAtMonth(cur.prepayments, i.month), heatingCents: rateAtMonth(cur.heatingPrepayments ?? [], i.month) }
  return { announced, announcedHeating, takeover }
}

// Ein Plan, aus dem sich ein Schreiben machen lässt: möglich oder zu früh (der Zugang kommt beim Versand), nie gesperrt
// und nie mit fehlenden Angaben (#793; als Liste der erlaubten Zustände, damit ein neuer Zustand nicht still durchgeht),
// mit bisheriger und neuer Miete und Monat. Sonst der Satz der Ablehnung.
const DRAFTABLE: readonly RentIncreasePlan['state'][] = ['possible', 'notYet']
export function draftProblem(plan: RentIncreasePlan): string | null {
  if (!DRAFTABLE.includes(plan.state) || plan.newCents === null || plan.currentCents === null || plan.effectiveFrom === null) {
    return `Aus dieser Rechnung lässt sich kein Schreiben machen. ${plan.refusals[0] ?? 'Bitte ergänzen Sie die Angaben der Rechnung.'}`
  }
  return null
}

// Durchsicht #1041 M1: wofür die Pauschale im Monat gilt, nur wenn es eine gibt. Ohne Angabe des Modells gilt sie wie
// bisher als Betriebskostenpauschale.
function flatRateCoversOf(t: Tenancy, month: string): FlatRateCovers | undefined {
  if (rateAtMonth(t.flatRates ?? [], month) <= 0) return undefined
  const cold = t.costModel === 'flatRate'
  const warm = t.heatingModel === 'flatRate'
  return cold && warm ? 'both' : warm ? 'heating' : 'operating'
}

// Was das Schreiben braucht, eingefroren: Eingaben, Rechnung samt Registerstand, Absender und Empfänger zum Zeitpunkt,
// Kappungsgrenzen-Verordnung mit Datum (S2), Vorauszahlungen im Monat des Wirksamwerdens.
export function buildBasis(i: BasisInput): RentIncreaseBasis {
  const { plan, tenancy: t, property } = i
  const landlord = effectiveLandlord(property, i.settings)
  const month = plan.effectiveFrom ?? i.today.slice(0, 7)
  const capAnswer = i.request.rentCap ?? (property?.rentCapReduced === true ? 'yes' : property?.rentCapReduced === false ? 'no' : 'unknown')
  return {
    version: 1,
    letterDate: i.today,
    request: i.request,
    plan,
    letter: i.letter,
    rentCap: plan.kind === 'comparison' ? { answer: capAnswer, answeredOn: i.today } : null,
    sender: { name: landlord.landlordName.trim(), address: landlord.landlordAddress, contact: landlord.landlordContact, returnLine: returnLine(landlord, property), footer: footerLine(landlord) },
    // #964: abweichende Anschrift am Mietverhältnis, sonst die der Wohnung, sonst die des Objekts
    recipient: recipientLines(i.letter.recipientName, t, premisesOf(entranceOf(i.unit, i.parent ? [i.parent] : []), property)),
    salutation: salutationOf(i.letter.recipientName, t.letterSalutation),
    premises: { propertyName: property?.name ?? '', address: unitAddress(entranceOf(i.unit, i.parent ? [i.parent] : []), property), unitName: i.unit.name, areaM2: i.unit.areaM2 },
    inclusive: t.costModel === 'inclusive' || t.heatingModel === 'inclusive',
    prepayments: {
      operatingCents: rateAtMonth(t.prepayments, month), heatingCents: rateAtMonth(t.heatingPrepayments ?? [], month), flatRateCents: rateAtMonth(t.flatRates ?? [], month),
      ...(flatRateCoversOf(t, month) ? { flatRateCovers: flatRateCoversOf(t, month) } : {}),
      ...(t.parking === 'separate' ? { parkingCents: rateAtMonth(t.parkingRents ?? [], month), ...(t.parkingLabel ? { parkingLabel: t.parkingLabel } : {}) } : {}),
      ...(i.announced ? { announced: i.announced } : {}),
      ...(i.announcedHeating ? { announcedHeating: i.announcedHeating } : {}),
      ...(i.takeover ? { takeover: i.takeover } : {}),
      // #1041: die Vergütung als Hauswart für die Aufschlüsselung, nur wenn es eine gibt (sonst bleibt die Grundlage wie vorher)
      ...(rateAtMonth(t.caretakerFees ?? [], month) > 0 ? { caretakerCents: rateAtMonth(t.caretakerFees ?? [], month) } : {}),
    },
    sentPlan: null,
    texts: i.texts ?? mergeRentLetterTexts(i.letter.texts),
  }
}

export function draftOf(i: { id: string; tenancyId: string; today: string; basis: RentIncreaseBasis }): RentIncrease {
  const { plan } = i.basis
  return {
    id: i.id,
    tenancyId: i.tenancyId,
    kind: plan.kind,
    createdOn: i.today,
    receivedOn: null,
    effectiveFrom: plan.effectiveFrom ?? '',
    fromCents: plan.currentCents ?? 0,
    toCents: plan.newCents ?? 0,
    basis: i.basis,
    status: 'draft',
    agreedCents: null,
    decidedOn: null,
  }
}

// ---------- Versand ----------

// Die Eingaben der Rechnung beim Versand: wie im Entwurf, mit dem tatsächlichen Zugang; Monat und (Vergleichsmiete)
// verlangte Miete bleiben die des Schreibens.
export function sendRequest(x: RentIncrease, receivedOn: string): RentIncreaseRequest {
  return { ...x.basis.request, receivedOn, effectiveFrom: x.effectiveFrom, ...(x.kind === 'comparison' ? { requestedCents: x.toCents } : {}) }
}

// Was das gedruckte Schreiben aus der Rechnung nennt (client/src/rentIncreaseLetter.ts) und beim Versand gleich bleiben
// muss, je mit dem Wort für den Satz der Ablehnung. Der Zugang selbst gehört nicht dazu: Das Schreiben nennt ihn als
// Annahme („bei Zugang am …“), maßgeblich ist das Ende der Zustimmungsfrist.
const PRINTED: readonly { label: string; of: (p: RentIncreasePlan) => unknown; show: (p: RentIncreasePlan) => string }[] = [
  { label: 'bisherige Miete', of: (p) => p.currentCents, show: (p) => (p.currentCents === null ? 'keine' : euro(p.currentCents)) },
  { label: 'verlangte Miete', of: (p) => p.newCents, show: (p) => (p.newCents === null ? 'keine' : euro(p.newCents)) },
  { label: 'Wirksamwerden', of: (p) => p.effectiveFrom, show: (p) => (p.effectiveFrom === null ? 'keines' : `ab ${monthName(p.effectiveFrom)}`) },
  {
    label: 'Kappungsgrenze',
    of: (p) => (p.cap ? [p.cap.percent, p.cap.baseDay, p.cap.baseCents, p.cap.modernizationCents, p.cap.limitCents] : null),
    show: (p) => (p.cap ? `${euro(p.cap.limitCents)} (Ausgangsmiete ${euro(p.cap.baseCents)} am ${germanDate(p.cap.baseDay)}, ${p.cap.percent} %)` : 'keine'),
  },
  { label: 'Ende der Zustimmungsfrist', of: (p) => p.consent?.consentEndOnWorkday ?? null, show: (p) => (p.consent ? germanDate(p.consent.consentEndOnWorkday) : 'keines') },
  { label: 'Vergleichsrechnung', of: (p) => p.comparison, show: (p) => (p.comparison ? `${euro(p.comparison.limitCents)}` : 'keine') },
  { label: 'Indexwerte', of: (p) => p.index, show: (p) => (p.index ? `${p.index.from.value.toLocaleString('de-DE')} und ${p.index.to.value.toLocaleString('de-DE')}` : 'keine') },
]

// Darf mit diesem Zugang als versendet gespeichert werden? Nur wenn die Rechnung dazu `possible` ist (sonst 400) und das
// gedruckte Schreiben dieselben Zahlen und Fristen nennt (sonst 409); `null`, wenn ja.
export function sendProblem(x: RentIncrease, plan: RentIncreasePlan, receivedOn: string, today: string): RentIncreaseError | null {
  const no = (message: string) => new RentIncreaseError(400, message)
  if (x.status !== 'draft') return no('Das Schreiben ist schon als versendet markiert. Bitte laden Sie die Seite neu.')
  if (compareText(receivedOn, today) > 0) return no(`Der Zugang am ${germanDate(receivedOn)} liegt in der Zukunft. Markieren Sie das Schreiben als versendet, sobald es beim Mieter angekommen ist.`)
  if (compareText(receivedOn, x.createdOn) < 0) return no(`Der Zugang am ${germanDate(receivedOn)} liegt vor dem Tag des Schreibens (${germanDate(x.createdOn)}).`)
  if (plan.state !== 'possible') {
    return no(`Bei Zugang am ${germanDate(receivedOn)} ist die Erhöhung so nicht möglich. ${plan.refusals.join(' ')}`.trim())
  }
  const printed = x.basis.plan
  const changed = PRINTED.filter((f) => JSON.stringify(f.of(printed)) !== JSON.stringify(f.of(plan)))
  if (changed.length > 0) {
    const what = changed.map((f) => `${f.label} ${f.show(plan)} statt ${f.show(printed)}`).join(', ')
    return new RentIncreaseError(409, `Bei Zugang am ${germanDate(receivedOn)} und nach dem heutigen Stand nennt die Rechnung andere Angaben als das gedruckte Schreiben: ${what}. Bitte legen Sie das Schreiben neu an und drucken Sie es neu.`)
  }
  return null
}

// Das versandte Verlangen: Zugang und Stand neu, die Rechnung zum Zugang daneben; die Grundlage des Schreibens bleibt.
export function sentOf(x: RentIncrease, plan: RentIncreasePlan, receivedOn: string): RentIncrease {
  return { ...x, receivedOn, status: 'sent', basis: { ...x.basis, sentPlan: plan } }
}

// ---------- Staffel ----------

// Die Stufe, die ein Verlangen schreibt: Vergleichsmiete mit der zugestimmten Miete (Art `comparison`), Indexmiete mit der
// neuen Miete und dem neuen Indexwert (Art `index`).
export function stepOf(x: RentIncrease): RentEntry {
  if (x.kind === 'index') {
    const to = x.basis.plan.index?.to
    return { from: x.effectiveFrom, monthlyCents: x.toCents, reason: 'index', ...(to ? { index: to } : {}) }
  }
  return { from: x.effectiveFrom, monthlyCents: x.status === 'partial' && x.agreedCents !== null ? x.agreedCents : x.toCents, reason: 'comparison' }
}

const sameStep = (a: RentEntry, b: RentEntry): boolean =>
  a.from === b.from && a.monthlyCents === b.monthlyCents && (a.reason ?? 'agreement') === (b.reason ?? 'agreement') &&
  JSON.stringify(a.index ?? null) === JSON.stringify(b.index ?? null)

// Die Staffel mit der neuen Stufe. Steht schon eine Stufe ab dem Monat oder später, wird nichts geschrieben: Die
// Erhöhung läge vor einer schon vereinbarten Änderung.
export function withStep(rents: readonly RentEntry[], step: RentEntry): RentEntry[] {
  const later = [...rents].sort((a, b) => compareText(a.from, b.from)).find((r) => compareText(r.from, step.from) >= 0)
  if (later) throw new RentIncreaseError(409, `In der Kaltmiete-Staffel steht schon eine Stufe ab ${monthName(later.from)}. Die neue Miete ab ${monthName(step.from)} trägt Mietfuchs deshalb nicht ein; prüfen Sie die Staffel.`)
  return [...rents, step]
}

// Die Staffel ohne die geschriebene Stufe, wenn sie unverändert dasteht. Fehlt sie, bleibt die Staffel, wie sie ist.
// Steht danach noch eine Stufe, baut die auf der Erhöhung auf (etwa eine spätere Erhöhung mit ihr als bisheriger Miete
// und Kappungsgrenze); dann wird nichts herausgenommen (Integrationsdurchsicht S-Geld).
export function withoutStep(rents: readonly RentEntry[], step: RentEntry): RentEntry[] | null {
  const at = rents.find((r) => r.from === step.from)
  if (!at) return null
  const next = [...rents].sort((a, b) => compareText(a.from, b.from)).find((r) => compareText(r.from, step.from) > 0)
  if (next) throw new RentIncreaseError(409, `In der Kaltmiete-Staffel steht nach der Stufe ab ${monthName(step.from)} noch eine Stufe ab ${monthName(next.from)}, die auf dieser Erhöhung aufbaut. Mietfuchs nimmt die Stufe deshalb nicht heraus und ändert nichts. Nehmen Sie zuerst die spätere Änderung zurück oder ändern Sie die Staffel selbst; danach lässt sich der Schritt wiederholen.`)
  if (!sameStep(at, step)) {
    const what = at.monthlyCents !== step.monthlyCents ? `${euro(at.monthlyCents)} statt ${euro(step.monthlyCents)}` : 'Art oder Indexwert'
    throw new RentIncreaseError(409, `Die Stufe ab ${monthName(step.from)} wurde nach der Übernahme geändert (${what}). Mietfuchs nimmt sie deshalb nicht heraus und ändert nichts. Prüfen Sie die Kaltmiete-Staffel und ändern Sie sie bei Bedarf selbst; danach lässt sich der Schritt wiederholen.`)
  }
  return rents.filter((r) => r !== at)
}

// ---------- Antwort und Rücknahme ----------

// Welche Antworten auf welchen Stand folgen dürfen. Zustimmung, teilweise Zustimmung und Ablehnung gibt es nur beim
// Verlangen nach § 558 (eine Indexerklärung braucht keine); eine Ablehnung kann noch einer Zustimmung weichen (etwa im
// Rechtsstreit). Zurücknehmen geht nach dem Versand immer.
const ALLOWED: Readonly<Record<RentIncreaseDecision, readonly RentIncrease['status'][]>> = {
  agreed: ['sent', 'refused'],
  partial: ['sent', 'refused'],
  refused: ['sent'],
  withdrawn: ['sent', 'agreed', 'partial', 'refused'],
}
const STATUS_WORDS: Readonly<Record<RentIncrease['status'], string>> = {
  draft: 'ein Entwurf', sent: 'versandt', agreed: 'zugestimmt', partial: 'teilweise zugestimmt', refused: 'abgelehnt', withdrawn: 'zurückgezogen',
}
export const DECISION_TITLES: Readonly<Record<RentIncreaseDecision, string>> = {
  agreed: 'Zustimmung zur Mieterhöhung eingetragen',
  partial: 'Teilweise Zustimmung zur Mieterhöhung eingetragen',
  refused: 'Ablehnung der Mieterhöhung eingetragen',
  withdrawn: 'Mieterhöhung zurückgezogen',
}

export const isDecision = (x: unknown): x is RentIncreaseDecision => x === 'agreed' || x === 'partial' || x === 'refused' || x === 'withdrawn'

// Der Satz, warum diese Antwort nicht gespeichert wird, oder `null`.
export function decisionProblem(x: RentIncrease, decision: RentIncreaseDecision, agreedCents: number | null, decidedOn: string, today: string, tenancyEnd: string | null): string | null {
  if (x.kind === 'index' && decision !== 'withdrawn') return 'Eine Anpassung der Indexmiete braucht keine Zustimmung des Mieters; sie wirkt mit dem Zugang (§ 557b Abs. 3 BGB). Sie lässt sich nur zurückziehen.'
  if (!ALLOWED[decision].includes(x.status)) return `Das Verlangen ist ${STATUS_WORDS[x.status]}; „${DECISION_TITLES[decision]}“ passt dazu nicht. Bitte laden Sie die Seite neu.`
  if (x.receivedOn !== null && compareText(decidedOn, x.receivedOn) < 0) return `Der Tag der Antwort liegt vor dem Zugang am ${germanDate(x.receivedOn)}.`
  if (compareText(decidedOn, today) > 0) return 'Der Tag der Antwort liegt in der Zukunft.'
  // Integrationsdurchsicht K-Geld-1: Endet das Mietverhältnis vor dem Wirksamwerden, gäbe es keine Miete, die steigt.
  const effectiveDay = `${x.effectiveFrom}-01`
  if ((decision === 'agreed' || decision === 'partial') && tenancyEnd !== null && compareText(tenancyEnd, effectiveDay) < 0) {
    return `Das Mietverhältnis endet am ${germanDate(tenancyEnd)}, vor dem Wirksamwerden am ${germanDate(effectiveDay)}. Eine Zustimmung trägt Mietfuchs deshalb nicht ein; prüfen Sie das Ende des Mietverhältnisses, oder tragen Sie die Ablehnung ein bzw. nehmen Sie das Verlangen zurück.`
  }
  if (decision === 'partial') {
    if (agreedCents === null) return 'Bitte geben Sie die Miete an, der der Mieter zugestimmt hat.'
    if (agreedCents <= x.fromCents) return `Bei einer teilweisen Zustimmung liegt die Miete über der bisherigen von ${euro(x.fromCents)}; sonst hat der Mieter abgelehnt.`
    if (agreedCents > x.toCents) return `Der Mieter kann höchstens der verlangten Miete von ${euro(x.toCents)} zustimmen.`
  }
  return null
}

// Der neue Stand nach der Antwort.
export function decided(x: RentIncrease, decision: RentIncreaseDecision, agreedCents: number | null, decidedOn: string): RentIncrease {
  return { ...x, status: decision, agreedCents: decision === 'partial' ? agreedCents : null, decidedOn }
}
// Schreibt der Übergang eine Stufe, oder nimmt er eine heraus? Vergleichsmiete: Zustimmung (auch teilweise) schreibt;
// Indexmiete: der Versand. Zurücknehmen nimmt heraus, was vorher geschrieben war.
export const writesStep = (before: RentIncrease['status'], after: RentIncrease['status'], kind: RentIncrease['kind']): boolean =>
  kind === 'index' ? before === 'draft' && after === 'sent' : (after === 'agreed' || after === 'partial') && before !== 'agreed' && before !== 'partial'
export const stepWritten = (x: Pick<RentIncrease, 'kind' | 'status'>): boolean => (x.kind === 'index' ? x.status === 'sent' : x.status === 'agreed' || x.status === 'partial')

// ---------- Einen Schritt zurück (#764) ----------

// Versand und Entscheidung lassen sich zurücknehmen, wenn sie falsch eingetragen wurden (falsches Versanddatum, falsche
// Antwort): versendet zurück auf den Entwurf, Zustimmung, teilweise Zustimmung und Ablehnung zurück auf versendet. Das
// nimmt zurück, was der Schritt bewirkt hat, und nicht mehr: die Stufe der Kaltmiete-Staffel (bei der Indexmiete schrieb
// sie der Versand, bei der Vergleichsmiete die Zustimmung), nur wenn sie unverändert dasteht (`withoutStep`). Erfasste
// Zahlungen und abgeschlossene Abrechnungen fasst es nicht an. „Zurückgezogen“ (Rechtsakt, Verlangen zurückziehen) und der
// Entwurf haben keinen Schritt davor.
export const UNDO_TITLES = { sent: 'Versand der Mieterhöhung ungeschehen gemacht', decision: 'Eingetragene Antwort zur Mieterhöhung gelöscht' } as const

export function undoOf(x: RentIncrease, others: readonly RentIncrease[]): { next: RentIncrease; title: string } {
  if (x.status === 'draft') throw new RentIncreaseError(400, 'Das Schreiben ist ein Entwurf und noch nicht versendet; vor dem Entwurf gibt es keinen Schritt zurück. Sie können den Entwurf löschen.')
  if (x.status === 'withdrawn') throw new RentIncreaseError(400, 'Das Verlangen ist zurückgezogen. Legen Sie bei Bedarf ein neues Schreiben an.')
  const next: RentIncrease = x.status === 'sent'
    ? { ...x, status: 'draft', receivedOn: null, basis: { ...x.basis, sentPlan: null } }
    : { ...x, status: 'sent', agreedCents: null, decidedOn: null }
  // Danach ist es offen (Entwurf bzw. versandtes Verlangen nach § 558): Gibt es inzwischen ein anderes offenes Verlangen,
  // wären zwei offen.
  if (isOpen(next) && others.some((o) => o.id !== x.id && isOpen(o))) {
    throw new RentIncreaseError(409, 'Für dieses Mietverhältnis gibt es inzwischen ein anderes offenes Verlangen (Entwurf oder versandt ohne Antwort). Löschen Sie den Entwurf oder tragen Sie die Antwort ein, bevor Sie diesen Schritt rückgängig machen.')
  }
  return { next, title: x.status === 'sent' ? UNDO_TITLES.sent : UNDO_TITLES.decision }
}
