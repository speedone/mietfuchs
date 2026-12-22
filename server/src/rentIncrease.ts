// Rechnung einer Mieterhöhung (#191, PR 2): Vergleichsmiete (§ 558 BGB), Indexmiete (§ 557b BGB), Übersicht einer
// Staffelmiete (§ 557a BGB) und die nächsten Ereignisse für das Cockpit. Entwurf
// docs/superpowers/specs/2026-11-20-mieterhoehung-design.md, Regeln R1 bis R14 mit den Befunden der Gegenprüfung (M1 bis
// M5, S1, S3, G1 bis G5, K1); die Abschnitte „Umsetzung PR 1“ und „Umsetzung PR 2“ halten die Abweichungen fest.
//
// Rein und ohne Datenbank, wie prepaymentSteps.ts: Die Route (index.ts) liest den Bestand und reicht Mietverhältnis,
// Wohnung, Objekt, den Tag und die Eingaben herein. Geschrieben wird nichts; das Schreiben und die Übernahme in die
// Staffel kommen mit PR 3.
//
// - **Jede Rechtszahl aus dem Register**, abgefragt mit `law()` und Protokoll (`legalValues`, für PR 3 zum Einfrieren).
//   Wächter: law-literals.test.ts führt die Datei unter den Dateien der Berechnung.
// - **Geld in Cent, exakt gerechnet** (BigInt), die neue Miete auf den Cent abgerundet (`practice.rent-increase-rounding`,
//   Entwurf R11). Keine Fließkomma-Zwischenrundung: Fläche und Indexwerte gehen als Dezimalbruch hinein.
// - **Daten in UTC, Grenzen eingeschlossen**, als Zeichenketten 'JJJJ-MM-TT' bzw. 'JJJJ-MM'.
// - **Bezugstag** (Gegenprüfung M1): der Tag, an dem die letzte für die Fristen zählende Änderung wirksam wurde, bei einer
//   Stufe der Erste ihres Monats, frühestens der Mietbeginn (tagesgenau). Stufen der Art `modernization` zählen nicht
//   (§ 558 Abs. 1 Satz 3, § 557b Abs. 2 Satz 1 BGB), die erste Stufe der Staffel zählt immer: Beginnt die Staffel nach dem
//   Mietbeginn, ist unbekannt, was davor galt, und der spätere Tag ist die sichere Seite. Fehlt die Art, gilt
//   `agreement` (zählt).
import type {
  FederalState, Property, RentCapAnswer, RentCapDerivation, RentChangeReason, RentComparisonDerivation, RentEntry,
  RentEvents, RentFeature, RentFeatureEffect, RentIncrease, RentIncreaseConsent, RentIncreaseNeed, RentIncreasePlan, RentIncreaseRequest, RentIndexValue,
  RentStaggeredOverview, Tenancy, Unit,
} from '../../shared/types.ts'
import { createLawLog, dayAfter, eventPeriodEnd, germanDate, law, shiftMonths, valueAt, type LawLog } from '../../shared/law/register.ts'
import { bgbIndexRent, bgbRentCap, bgbRentIncreaseConsent, bgbRentIncreaseLockMonths, bgbRentIncreaseWaitMonths, bgbStaggeredRent, bgbTenantFixturesExcluded } from '../../shared/law/bgb-betrkv.ts'
import { practiceRentIncreaseRounding, practiceVpiSeries } from '../../shared/law/practice.ts'
import { consentMissing } from '../../shared/rentConsent.ts'
import { deadlineOnWorkday } from '../../shared/deadlines.ts'
import { FIRST_YEAR } from '../../shared/holidays.ts'
import { addMonths, monthBounds, monthName } from '../../shared/monthlyInfo.ts'
import { isNonResidential, kindAt, type KindUnit } from '../../shared/unitKind.ts'
import { compareText } from './apportion.ts'
import { AMOUNT_MAX_CENTS } from '../../shared/epcQr.ts'

export type RentIncreaseTenancy = Pick<Tenancy, 'id' | 'start' | 'end' | 'baseRents' | 'rentKind' | 'rentIncreaseExcluded' | 'costModel' | 'heatingModel' | 'parking' | 'parkingRents'>
export type RentIncreaseInput = {
  today: string
  tenancy: RentIncreaseTenancy
  // Art der Einheit (#316, shared/unitKind.ts); ein Zimmer fragt die Wohnung (`parent`). Ohne gewählte Art wie bisher.
  unit: Pick<Unit, 'areaM2'> & KindUnit
  parent?: Pick<KindUnit, 'kind' | 'kindChanges'>
  property: Pick<Property, 'rentCapReduced' | 'state' | 'tightMarket'> | null
  request: RentIncreaseRequest
}

// ---------- Datum ----------

const monthOf = (day: string): string => day.slice(0, 7)
const firstOf = (month: string): string => `${month}-01`
const later = (a: string, b: string): string => (compareText(a, b) >= 0 ? a : b)

// Der erste Tag nach einem Zeitraum von `months` Monaten, der mit dem Beginn von `day` anfängt (§§ 187 Abs. 2, 188 Abs. 2
// BGB): der Tag gleicher Zahl; fehlt er im Zielmonat, endet der Zeitraum mit dem Monatsletzten (§ 188 Abs. 3 BGB), und der
// erste Tag danach ist der Erste des Folgemonats.
function dayAfterMonths(day: string, months: number): string {
  const shifted = shiftMonths(day, months)
  return shifted.slice(8) === day.slice(8) ? shifted : firstOf(addMonths(monthOf(shifted), 1))
}
// Der erste Monatserste an oder nach einem Tag, als Monat.
const monthStartingOnOrAfter = (day: string): string => (day.endsWith('-01') ? monthOf(day) : addMonths(monthOf(day), 1))
// Nie ein Zugang am Monatsersten (Entwurf G3, Gegenprüfung K1): Ob die Sperrfrist nach § 187 Abs. 1 oder Abs. 2 BGB
// beginnt, ist nicht belegt; der Zweite ändert weder Zustimmungsfrist noch Wirksamwerden.
const notOnFirst = (day: string): string => (day.endsWith('-01') ? `${monthOf(day)}-02` : day)
// Frühester Zugang nach einer Sperrfrist von `months` Monaten ab dem Bezugstag (Durchsicht S1): einheitlich einen Tag nach
// dem Tag, den § 187 Abs. 2 BGB ergäbe, also das Ende nach § 187 Abs. 1 BGB, und das bei jedem Bezugstag, nicht nur am
// Ersten. So gilt der Zugang in beiden Lesarten als nach Ablauf der Frist; nie am Monatsersten.
const receiptAfterLock = (ref: string, months: number): string => notOnFirst(dayAfter(dayAfterMonths(ref, months)))

// ---------- Geld ----------

// Ein Formatierer je Schreibweise statt `toLocaleString` je Aufruf (#1067): derselbe Text, aber die Übersicht rechnet
// Hunderte Pläne, und jedes `toLocaleString` baute seinen Formatierer neu (gemessen: der größte Teil der Rechenzeit).
const EURO_FORMAT = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const AREA_FORMAT = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 })
const euro = (cents: number): string => `${EURO_FORMAT.format(cents / 100)} €`
const areaText = (m2: number): string => `${AREA_FORMAT.format(m2)} m²`
const indexText = (v: RentIndexValue): string => `${v.value.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} (${monthName(v.month)}, Basis ${v.base} = 100)`

// Eine Dezimalzahl als genauer Bruch aus ihrer kürzesten Schreibweise: 61.5 → 615/10. So rechnet die Fläche nicht mit dem
// Fehler der Gleitkommazahl.
function fraction(n: number): { num: bigint; den: bigint } {
  const text = /e/i.test(String(n)) ? n.toFixed(6) : String(n)
  const [whole = '0', frac = ''] = text.split('.')
  return { num: BigInt(whole + frac), den: 10n ** BigInt(frac.length) }
}
// Abgerundet auf den Cent (`floor-cent`); andere Regeln kennt das Register nicht.
function rounded(num: bigint, den: bigint, rule: 'floor-cent'): number {
  if (rule !== 'floor-cent') throw new Error(`Unbekannte Rundung „${String(rule)}“`)
  const q = num / den
  return Number(num % den !== 0n && (num < 0n) !== (den < 0n) ? q - 1n : q)
}

// ---------- Staffel ----------

const reasonOf = (r: Pick<RentEntry, 'reason'>): RentChangeReason => r.reason ?? 'agreement'
const sortedRents = (t: RentIncreaseTenancy): RentEntry[] => [...t.baseRents].sort((a, b) => compareText(a.from, b.from))
// Die Stufe, die in einem Monat gilt.
const rentAt = (sorted: readonly RentEntry[], month: string): RentEntry | undefined => sorted.filter((r) => compareText(r.from, month) <= 0).at(-1)

// Der Bezugstag (siehe Kopf): letzte zählende Änderung, frühestens der Mietbeginn.
export function referenceDay(t: Pick<Tenancy, 'start'>, sorted: readonly RentEntry[]): string {
  let ref = t.start
  sorted.forEach((r, i) => {
    if (i === 0 || reasonOf(r) !== 'modernization') ref = later(ref, later(firstOf(r.from), t.start))
  })
  return ref
}

// ---------- Stellplatz am Mietverhältnis (#829) ----------
// Wohnung und Stellplatz in einem Vertrag sind ein Mietverhältnis über Wohnraum; eine getrennt ausgewiesene
// Stellplatzmiete legt nur die Kalkulation offen, und die §§ 558 ff. BGB gelten auch für sie (BGH, Beschluss vom
// 22.10.2024, VIII ZR 249/23, Rn. 24 bis 26). Mietfuchs rechnet die Erhöhung der Kaltmiete der Wohnung und lässt den
// eigenen Posten unverändert. Damit das Ganze die Grenzen hält, gleich wie das Gericht die Vergleichsmiete bestimmt (Rn.
// 43 lässt nur offen, wie die Vergleichsmiete zu bestimmen ist), zählt eine Änderung der Stellplatzmiete wie eine der
// Kaltmiete: Sie ist Bezugstag der Fristen, und die Kappungsgrenze rechnet auf beide zusammen (Rn. 42, 44).
const PARKING_BGH = 'BGH, Beschluss vom 22.10.2024, VIII ZR 249/23'
const parkingSchedule = (t: RentIncreaseTenancy): { from: string; monthlyCents: number }[] =>
  t.parking === 'separate' ? [...(t.parkingRents ?? [])].sort((a, b) => compareText(a.from, b.from)) : []
const parkingAt = (sorted: readonly { from: string; monthlyCents: number }[], month: string): number =>
  sorted.filter((r) => compareText(r.from, month) <= 0).at(-1)?.monthlyCents ?? 0
// Der Bezugstag samt Stellplatz: jede spätere Stufe seiner Staffel, deren Betrag sich ändert, zählt wie eine Stufe der
// Kaltmiete (die erste ist der Anfang).
function countingReferenceDay(t: RentIncreaseTenancy, sorted: readonly RentEntry[]): string {
  let ref = referenceDay(t, sorted)
  const parking = parkingSchedule(t)
  parking.forEach((r, i) => {
    const before = parking[i - 1]
    if (before && before.monthlyCents !== r.monthlyCents) ref = later(ref, later(firstOf(r.from), t.start))
  })
  return ref
}
function parkingNote(d: Draft, t: RentIncreaseTenancy, effective: string): void {
  if (t.parking === 'included') {
    if (d.plan.kind === 'comparison') d.plan.reasons.push(`Die Kaltmiete schließt den Stellplatz ein. Vergleichen Sie deshalb mit der Miete einer Wohnung mit Stellplatz; ob die Vergleichsmiete für den Stellplatz getrennt zu bestimmen ist, hat der BGH offengelassen (${PARKING_BGH}, Rn. 43).`)
  } else if (t.parking === 'separate') {
    const schedule = parkingSchedule(t)
    const month = addMonths(effective, -1)
    const first = schedule[0]
    // Beginnt die Staffel erst später (K3), nennt der Satz ihren ersten Betrag mit Beginn statt 0,00 €.
    const amount = first !== undefined && compareText(first.from, month) > 0
      ? `von ${euro(first.monthlyCents)} im Monat ab dem ${germanDate(firstOf(first.from))}`
      : `von ${euro(parkingAt(schedule, month))} im Monat`
    const counts = d.plan.kind === 'comparison' ? 'bei den Fristen und der Kappungsgrenze' : 'bei der Frist'
    d.plan.reasons.push(`Der Stellplatz ist ein eigener Posten ${amount}. Er ist nicht in der Kaltmiete und bleibt unverändert. Wohnung und Stellplatz sind ein Mietverhältnis, auch für die Mieterhöhung (${PARKING_BGH}, Rn. 24 bis 26); deshalb zählt eine Änderung der Stellplatzmiete ${counts} mit.`)
  }
}

// Frühester Zugang und frühestes Wirksamwerden nach § 558 Abs. 1 BGB (R1, R2), getrennt gerechnet: Wirksamwerden am ersten
// Monatsersten, an dem die Miete seit `wait` Monaten unverändert ist; Zugang frühestens `lock` Monate nach dem Bezugstag
// und so, dass die erhöhte Miete nach § 558b Abs. 1 BGB nicht vor diesem Monat geschuldet ist (Gegenprüfung M1).
function comparisonTiming(ref: string, wait: number, lock: number, effectiveMonth: number): { earliestEffective: string; earliestReceipt: string } {
  const earliestEffective = monthStartingOnOrAfter(dayAfterMonths(ref, wait))
  const receipt = later(receiptAfterLock(ref, lock), firstOf(addMonths(earliestEffective, -effectiveMonth)))
  return { earliestEffective, earliestReceipt: notOnFirst(receipt) }
}
// Indexmiete (R9, Gegenprüfung M4): Zugang frühestens ein Jahr nach dem Bezugstag, die geänderte Miete ab dem übernächsten
// Monat nach Zugang.
function indexTiming(ref: string, v: { minMonths: number; effectiveMonthOffset: number }): { earliestEffective: string; earliestReceipt: string } {
  const earliestReceipt = receiptAfterLock(ref, v.minMonths)
  return { earliestReceipt, earliestEffective: addMonths(monthOf(earliestReceipt), v.effectiveMonthOffset) }
}

// Fristen nach § 558b BGB (R6) mit der Lösung O2 der Recherche: Zustimmungsfrist bis zum Ablauf des zweiten
// Kalendermonats nach dem Zugangsmonat, nach § 193 BGB auf den nächsten Werktag am Ort verschoben; Klage frühestens am Tag
// danach, Klagefrist aus dem nicht verschobenen Ende (früher ist sicher). Feiertage des Landes des Objekts.
export function consentDates(receivedOn: string, v: { consentMonths: number; suitMonths: number }, state: FederalState | null): RentIncreaseConsent {
  const consentEnd = monthBounds(addMonths(monthOf(receivedOn), v.consentMonths)).to
  const consentEndOnWorkday = deadlineOnWorkday(consentEnd, state)
  return { consentEnd, consentEndOnWorkday, suitFrom: dayAfter(consentEndOnWorkday), suitEnd: eventPeriodEnd(consentEnd, v.suitMonths) }
}

// Die Übersicht einer Staffelmiete (R10): Stufen, nächste und letzte (ohne Modernisierung), Abstand unter einem Jahr,
// Mietpreisbremse nur bei angespanntem Wohnungsmarkt (Gegenprüfung K5).
export function staggeredOverview(t: RentIncreaseTenancy, today: string, tightMarket: boolean | null | undefined): RentStaggeredOverview {
  const sorted = sortedRents(t)
  const counting = sorted.filter((r, i) => i === 0 || reasonOf(r) !== 'modernization')
  const notes: string[] = []
  for (let i = 1; i < counting.length; i++) {
    const before = counting[i - 1]
    const step = counting[i]
    if (!before || !step) continue
    const min = valueAt(bgbStaggeredRent, firstOf(step.from)).minMonths
    if (compareText(step.from, addMonths(before.from, min)) < 0) {
      notes.push(`Zwischen der Stufe ab ${monthName(before.from)} und der ab ${monthName(step.from)} liegen weniger als ${min} Monate. Die Miete muss jeweils mindestens ein Jahr unverändert bleiben (${bgbStaggeredRent.norm}); prüfen Sie die Vereinbarung.`)
    }
  }
  if (tightMarket === true) notes.push('Das Objekt liegt in einem Gebiet mit Mietpreisbremse. Jede Stufe muss bei ihrer Fälligkeit die zulässige Miete einhalten (§ 557a Abs. 4 BGB); Mietfuchs prüft das nicht.')
  return {
    steps: sorted.map((r) => ({ from: r.from, cents: r.monthlyCents, reason: reasonOf(r) })),
    nextFrom: sorted.find((r) => compareText(r.from, monthOf(today)) > 0)?.from ?? null,
    lastFrom: counting.at(-1)?.from ?? null,
    notes,
  }
}

// ---------- Plan ----------

type Draft = {
  plan: RentIncreasePlan
  needs: Set<RentIncreaseNeed>
  blocked: boolean
  notYet: boolean
  // #1067: die Sätze der Sperren für sich, damit die Übersicht den Grund nennt (`blockReasonsOf`); nicht im Plan
  blocks: string[]
}
// Sätze, die `blocked`, `incomplete` oder `notYet` begründen, stehen zusätzlich in `refusals` (PR 3: die Ablehnung beim Versand nennt sie).
const need = (d: Draft, what: RentIncreaseNeed, sentence: string): void => {
  d.needs.add(what)
  d.plan.reasons.push(sentence)
  d.plan.refusals.push(sentence)
}
const block = (d: Draft, sentence: string): void => {
  d.blocked = true
  d.blocks.push(sentence)
  d.plan.reasons.push(sentence)
  d.plan.refusals.push(sentence)
}
// Integrationsdurchsicht K-Geld-2: Ein errechneter Betrag über der Obergrenze (oder außerhalb der sicheren Ganzzahlen)
// sperrt, statt ungenau weiterzurechnen.
const tooLarge = (d: Draft, ...cents: number[]): boolean => {
  if (cents.every((c) => Number.isSafeInteger(c) && c <= AMOUNT_MAX_CENTS)) return false
  block(d, `Der errechnete Betrag ist zu groß; Mietfuchs rechnet mit Beträgen bis ${euro(AMOUNT_MAX_CENTS)}. Bitte prüfen Sie die Eingaben.`)
  return true
}
const wait = (d: Draft, sentence: string): void => {
  d.notYet = true
  d.plan.reasons.push(sentence)
  d.plan.refusals.push(sentence)
}

// Was für beide Arten gilt: Angaben zum Vertrag (R14, M2), Bestätigungen (R13, R14), Wohnraum (S6), Staffel vorhanden.
function commonChecks(d: Draft, input: RentIncreaseInput): void {
  const { tenancy: t, request: q, unit } = input
  if (t.rentKind == null) need(d, 'rentKind', 'Bitte geben Sie beim Mietverhältnis die Art der Miete an (nach Vertrag, Staffelmiete oder Indexmiete). Ohne die Angabe rechnet Mietfuchs nicht, denn eine Staffel- oder Indexmiete schließt eine Erhöhung nach § 558 BGB aus.')
  if (t.rentIncreaseExcluded == null) need(d, 'exclusion', 'Bitte geben Sie beim Mietverhältnis an, ob der Vertrag Mieterhöhungen ausschließt (§ 557 Abs. 3 BGB), etwa ein Zeitmietvertrag mit fester Miete.')
  else if (t.rentIncreaseExcluded) block(d, 'Der Vertrag schließt Mieterhöhungen aus (§ 557 Abs. 3 BGB). Eine Erhöhung ist nicht möglich.')
  if (q.allStepsEntered !== true) need(d, 'allStepsEntered', 'Bitte bestätigen Sie, dass alle Änderungen der Kaltmiete seit Mietbeginn mit ihrer Art in der Staffel eingetragen sind, bei einer Staffelmiete auch die künftigen Stufen. Fristen und Kappungsgrenze hängen daran.')
  if (q.residential !== true) need(d, 'residential', 'Bitte bestätigen Sie, dass die Wohnung Wohnraum ist, nicht preisgebunden und nicht nach § 549 Abs. 2 oder 3 BGB ausgenommen (etwa zum vorübergehenden Gebrauch vermietet). Nur dafür gelten die §§ 557 bis 561 BGB.')
  if (!(unit.areaM2 > 0)) block(d, 'Die Wohnung hat keine Wohnfläche. Eine Garage, ein Stellplatz oder eine gewerbliche Einheit ist kein Wohnraum; die Vorschriften über die Mieterhöhung gelten dafür nicht.')
  if (t.baseRents.length === 0) need(d, 'baseRents', 'Bitte tragen Sie beim Mietverhältnis die Kaltmiete-Staffel ein, mindestens die Miete bei Mietbeginn. Ohne sie lässt sich nichts rechnen.')
}

function emptyPlan(input: RentIncreaseInput, receivedOn: string): RentIncreasePlan {
  return {
    kind: input.request.kind, state: 'blocked', reasons: [], refusals: [], warnings: [], needs: [], currentCents: null, currentSince: null, receivedOn, today: input.today, capBaseDay: null,
    earliestReceivedOn: null, effectiveFrom: null, earliestEffectiveFrom: null, consent: null, cap: null, comparison: null, index: null,
    maxCents: null, newCents: null, steps: [], staggered: null, legalValues: [],
  }
}

// Eine Sperre geht vor; fehlt nur eine Angabe, heißt es „Angaben fehlen“ statt „Nicht möglich“ (#793).
function finish(d: Draft, log: LawLog): RentIncreasePlan {
  const state = d.blocked ? 'blocked' : d.needs.size > 0 ? 'incomplete' : d.notYet ? 'notYet' : 'possible'
  const plan: RentIncreasePlan = { ...d.plan, needs: [...d.needs], state, legalValues: [...log.values] }
  blockSentences.set(plan, d.blocks)
  return plan
}
// Die Sätze, mit denen die Rechnung sperrt, je Plan (#1067); der Plan selbst bleibt, wie er war (JSON, Marke, Grundlage).
const blockSentences = new WeakMap<RentIncreasePlan, readonly string[]>()
export const blockReasonsOf = (plan: RentIncreasePlan): readonly string[] => blockSentences.get(plan) ?? []

// Eine Stufe ab dem Monat des Wirksamwerdens oder danach: Die Erhöhung läge vor einer schon vereinbarten Änderung.
// Dieselbe Regel nutzt das Cockpit (`monthAfterSteps`), damit das genannte Wirksamwerden sich so planen lässt.
const stepFromOrAfter = (sorted: readonly RentEntry[], month: string): RentEntry | undefined => sorted.find((r) => compareText(r.from, month) >= 0)
// Der früheste Monat ab `month`, den `laterStep` nicht sperrt: nach der letzten Stufe ab diesem Monat.
const monthAfterSteps = (sorted: readonly RentEntry[], month: string): string =>
  stepFromOrAfter(sorted, month) ? addMonths(sorted.at(-1)?.from ?? month, 1) : month
function laterStep(d: Draft, sorted: readonly RentEntry[], effective: string): void {
  const step = stepFromOrAfter(sorted, effective)
  if (step) block(d, `In der Kaltmiete-Staffel steht schon eine Stufe ab ${monthName(step.from)}. Eine Erhöhung ab ${monthName(effective)} ist so nicht möglich; wählen Sie einen späteren Monat oder prüfen Sie die Staffel.`)
}
function endsBefore(d: Draft, t: RentIncreaseTenancy, effective: string): void {
  if (t.end !== null && compareText(t.end, firstOf(effective)) < 0) block(d, `Das Mietverhältnis endet am ${germanDate(t.end)}, vor dem Wirksamwerden am ${germanDate(firstOf(effective))}.`)
}

export const NOT_RESIDENTIAL = 'Für diese Einheit gilt das Mietrecht für Wohnraum nicht (§ 578 BGB); eine Erhöhung richtet sich nach Ihrem Vertrag. Tragen Sie die neue Miete als Stufe der Kaltmiete ein.'
export function planRentIncrease(input: RentIncreaseInput): RentIncreasePlan {
  const receivedOn = input.request.receivedOn ?? notOnFirst(input.today)
  const d: Draft = { plan: emptyPlan(input, receivedOn), needs: new Set(), blocked: false, notYet: false, blocks: [] }
  const log = createLawLog()
  if (input.request.receivedOn && input.request.receivedOn.endsWith('-01')) {
    d.plan.warnings.push('Der Zugang ist an einem Monatsersten geplant. Ob die Jahressperrfrist an diesem Tag schon abgelaufen ist, ist nicht geklärt; Mietfuchs schlägt deshalb immer den Zweiten vor.')
  }
  // E26: Für Gewerbe, Stellplatz und Lager gelten die §§ 557 bis 561 BGB nicht; § 578 BGB verweist auf sie nicht. Nur mit
  // gewählter Art, gefragt am Tag der Rechnung; ohne Wahl bleibt die Prüfung der Wohnfläche wie bisher.
  if (isNonResidential(kindAt(input.unit, input.today, input.parent))) {
    d.plan.warnings = []
    return { ...d.plan, state: 'notApplicable', reasons: [NOT_RESIDENTIAL], legalValues: [] }
  }
  commonChecks(d, input)
  if (input.request.kind === 'index') planIndex(d, input, log)
  else planComparison(d, input, log)
  return finish(d, log)
}

// Der Plan zum frühesten Zugang (#1067, Übersicht der Mieterhöhungen; #1044 rechnet damit je Mietverhältnis einer Gruppe):
// ohne geplanten Zugang erst zum heutigen, und liegt der früheste danach, noch einmal zu ihm. Das ist genau der Plan, den
// das Fenster „Mieterhöhung“ mit diesem Zugang zeigt; keine zweite Rechnung.
export function planEarliestRentIncrease(input: RentIncreaseInput): RentIncreasePlan {
  const first = planRentIncrease(input)
  const earliest = first.earliestReceivedOn
  if (input.request.receivedOn != null || earliest === null || compareText(earliest, first.receivedOn) <= 0) return first
  return planRentIncrease({ ...input, request: { ...input.request, receivedOn: earliest } })
}

// ---------- Vergleichsmiete (§ 558 BGB) ----------

function planComparison(d: Draft, input: RentIncreaseInput, log: LawLog): void {
  const { tenancy: t, request: q, property } = input
  const p = d.plan
  if (t.rentKind === 'index') block(d, 'Für das Mietverhältnis ist eine Indexmiete vereinbart. Solange sie gilt, ist eine Erhöhung bis zur Vergleichsmiete ausgeschlossen (§ 557b Abs. 2 Satz 3 BGB).')
  if (q.noThirdPartyFunds !== true) need(d, 'thirdPartyFunds', 'Bitte bestätigen Sie, dass für die Wohnung keine Fördermittel oder Zuschüsse Dritter geflossen sind (§ 558 Abs. 5, § 559a BGB). Einen Abzug dafür rechnet Mietfuchs nicht.')
  const sorted = sortedRents(t)
  if (sorted.length === 0) return

  const receipt = p.receivedOn
  const consent = law(bgbRentIncreaseConsent, { date: receipt }, log)
  const natural = addMonths(monthOf(receipt), consent.effectiveMonth)
  const waitMonths = law(bgbRentIncreaseWaitMonths, { date: firstOf(natural) }, log)
  const lockMonths = law(bgbRentIncreaseLockMonths, { date: receipt }, log)
  const ref = countingReferenceDay(t, sorted)
  const timing = comparisonTiming(ref, waitMonths, lockMonths, consent.effectiveMonth)
  // Frühestmöglich heißt auch: nach einer schon eingetragenen Stufe ab diesem Monat (#1067, Durchsicht S2), etwa einer
  // künftigen Modernisierung, die für die Fristen nicht zählt; wie das Cockpit (`monthAfterSteps`). Ein gewählter Monat
  // bleibt, und `laterStep` sperrt ihn wie bisher.
  const effective = q.effectiveFrom ?? monthAfterSteps(sorted, compareText(natural, timing.earliestEffective) >= 0 ? natural : timing.earliestEffective)
  p.currentSince = ref
  p.earliestReceivedOn = timing.earliestReceipt
  p.earliestEffectiveFrom = timing.earliestEffective
  p.effectiveFrom = effective
  p.consent = consentDates(receipt, consent, property?.state ?? null)

  p.reasons.push(`Die Miete muss am Tag des Wirksamwerdens seit ${waitMonths} Monaten unverändert sein (${bgbRentIncreaseWaitMonths.norm}), und das Verlangen darf frühestens ${lockMonths} Monate nach der letzten Erhöhung zugehen (${bgbRentIncreaseLockMonths.norm}). Zuletzt geändert hat sie sich am ${germanDate(ref)}; frühestens wirksam wird eine Erhöhung deshalb am ${germanDate(firstOf(timing.earliestEffective))}, das Verlangen sollte frühestens am ${germanDate(timing.earliestReceipt)} zugehen.`)
  if (sorted.some((r, i) => i > 0 && reasonOf(r) === 'modernization')) p.reasons.push('Erhöhungen wegen Modernisierung bleiben bei diesen Fristen außer Betracht (§ 558 Abs. 1 Satz 3 BGB).')
  if (t.rentKind === 'staggered') {
    p.staggered = staggeredOverview(t, input.today, property?.tightMarket)
    const last = p.staggered.lastFrom
    if (last !== null && compareText(monthOf(receipt), last) <= 0) p.reasons.push(`Während der Laufzeit der Staffelmiete ist eine Erhöhung bis zur Vergleichsmiete ausgeschlossen (§ 557a Abs. 2 Satz 2 BGB). Die letzte Stufe gilt ab ${monthName(last)}; die Fristen oben rechnen ab ihr.`)
  }
  p.reasons.push(`Geht das Verlangen am ${germanDate(receipt)} zu, kann der Mieter bis zum ${germanDate(p.consent.consentEnd)} zustimmen und schuldet die erhöhte Miete ab ${monthName(natural)}. Stimmt er nicht zu, können Sie ab dem ${germanDate(p.consent.suitFrom)} und bis zum ${germanDate(p.consent.suitEnd)} auf Zustimmung klagen (${bgbRentIncreaseConsent.norm}).${p.consent.consentEndOnWorkday !== p.consent.consentEnd ? ` Das Fristende fällt auf einen Sonnabend, Sonntag oder Feiertag; ob sich die Zustimmungsfrist deshalb nach § 193 BGB bis zum ${germanDate(p.consent.consentEndOnWorkday)} verlängert, ist nicht geklärt. Mietfuchs rechnet die Klage erst danach und das Ende der Klagefrist vom Monatsende.` : ''}`)

  if (compareText(receipt, timing.earliestReceipt) < 0) wait(d, `Am ${germanDate(receipt)} ist es noch zu früh: Das Verlangen darf frühestens am ${germanDate(timing.earliestReceipt)} zugehen.`)
  if (compareText(effective, natural) < 0) wait(d, `Bei Zugang am ${germanDate(receipt)} ist die erhöhte Miete frühestens ab ${monthName(natural)} geschuldet (§ 558b Abs. 1 BGB). Ein späterer Monat ist möglich, ein früherer nicht.`)
  else if (compareText(effective, timing.earliestEffective) < 0) wait(d, `Ab ${monthName(effective)} ist die Miete noch keine ${waitMonths} Monate unverändert; frühestens wirksam wird eine Erhöhung ab ${monthName(timing.earliestEffective)}.`)
  laterStep(d, sorted, effective)
  endsBefore(d, t, effective)
  parkingNote(d, t, effective)

  const current = rentAt(sorted, addMonths(effective, -1)) ?? sorted[0]
  if (!current) return
  p.currentCents = current.monthlyCents
  p.steps.push({ label: 'Bisherige Miete', value: `${euro(current.monthlyCents)} (ab ${monthName(current.from)})` })

  const rounding = law(practiceRentIncreaseRounding, { date: firstOf(effective) }, log)
  const cap = capOf(d, input, sorted, effective, log, rounding)
  // #1067: Die Kappungsgrenze steht im Plan, sobald sie feststeht, auch ohne Vergleichsmiete (Übersicht der
  // Mieterhöhungen); ein Schreiben entsteht weiter nur mit beiden.
  if (cap) p.cap = cap
  const cmp = comparisonOf(d, input, rounding, log)
  if (!cap || !cmp) return
  p.comparison = cmp
  const max = Math.min(cap.limitCents, cmp.limitCents)
  p.maxCents = max
  p.steps.push({ label: 'Höchstbetrag', value: `${euro(max)}, das Kleinere aus Kappungsgrenze und Vergleichsmiete` })
  if (max <= current.monthlyCents) {
    block(d, `Der Höchstbetrag von ${euro(max)} liegt nicht über der bisherigen Miete von ${euro(current.monthlyCents)}. Eine Erhöhung bis zur Vergleichsmiete ist nicht möglich.`)
    return
  }
  const requested = q.requestedCents ?? max
  if (requested > max) {
    block(d, `Die gewünschte Miete von ${euro(requested)} liegt über dem Höchstbetrag. Verlangen können Sie höchstens ${euro(max)}.`)
    return
  }
  if (requested <= current.monthlyCents) {
    block(d, `Die gewünschte Miete von ${euro(requested)} liegt nicht über der bisherigen Miete von ${euro(current.monthlyCents)}.`)
    return
  }
  p.newCents = requested
  p.steps.push({ label: 'Verlangte Miete', value: `${euro(requested)}, ${euro(requested - current.monthlyCents)} mehr als bisher` })
  // Über dem Oberwert der Spanne (R7, Gegenprüfung K6): gerechnet ohne den enthaltenen Betriebskostenanteil.
  if (q.rangeHighCentsPerM2 != null) {
    const area = fraction(cmp.areaM2)
    const net = BigInt(requested - (cmp.operatingCostsCents ?? 0))
    if (net * area.den > BigInt(q.rangeHighCentsPerM2) * area.num) {
      p.warnings.push(`Die verlangte Miete liegt über dem Oberwert der Spanne von ${euro(q.rangeHighCentsPerM2)} je m². Der Oberwert trägt nur bei Merkmalen, die über dem Durchschnitt liegen; begründen Sie das im Schreiben (§ 558a Abs. 4 Satz 1 BGB).`)
    }
  }
}

// Kappungsgrenze (R4, R12, Gegenprüfung M3, S1, S3, G1).
function capOf(d: Draft, input: RentIncreaseInput, sorted: readonly RentEntry[], effective: string, log: LawLog, rounding: 'floor-cent'): RentCapDerivation | null {
  const { tenancy: t, request: q, property } = input
  const v = law(bgbRentCap, { date: firstOf(effective) }, log)
  const capDate = shiftMonths(firstOf(effective), -v.years * 12)
  // Begann das Mietverhältnis nach dem Stichtag, ist die Anfangsmiete die Ausgangsmiete (G1).
  const baseDay = later(t.start, capDate)
  const baseMonth = monthOf(baseDay)
  d.plan.capBaseDay = baseDay
  const first = sorted[0]
  let baseCents: number
  let baseSource: RentCapDerivation['baseSource'] = 'schedule'
  if (first && compareText(first.from, baseMonth) <= 0) baseCents = (rentAt(sorted, baseMonth) ?? first).monthlyCents
  else if (q.rentAtCapDateCents != null && q.rentAtCapDateOn != null && q.rentAtCapDateOn !== baseDay) {
    // Durchsicht K1: Die Eingabe gehört zu einem anderen Tag, etwa weil sich das Wirksamwerden und damit der Stichtag
    // geändert hat. Gerechnet wird nicht mit ihr.
    need(d, 'rentAtCapDate', `Die eingegebene Miete am Stichtag gehört zum ${germanDate(q.rentAtCapDateOn)}, der Stichtag der Kappungsgrenze ist jetzt der ${germanDate(baseDay)}. Bitte geben Sie die Miete ein, die an diesem Tag vereinbart war.`)
    return null
  } else if (q.rentAtCapDateCents != null) {
    baseCents = q.rentAtCapDateCents
    baseSource = 'entered'
  } else {
    need(d, 'rentAtCapDate', baseDay === capDate
      ? `Die Kaltmiete-Staffel beginnt erst nach dem Stichtag der Kappungsgrenze, dem ${germanDate(capDate)} (drei Jahre vor dem Wirksamwerden, § 558 Abs. 3 BGB). Bitte geben Sie die Miete ein, die an diesem Tag vereinbart war; Mietfuchs nimmt sie nicht aus einer späteren Stufe an.`
      : `Die Kaltmiete-Staffel beginnt erst nach dem Mietbeginn am ${germanDate(t.start)}. Für die Kappungsgrenze zählt die Miete bei Mietbeginn (§ 558 Abs. 3 BGB); bitte geben Sie sie ein.`)
    return null
  }
  const answer: RentCapAnswer = q.rentCap ?? (property?.rentCapReduced === true ? 'yes' : property?.rentCapReduced === false ? 'no' : 'unknown')
  const reduced = answer !== 'no'
  const percent = reduced ? v.reducedPercent : v.percent
  // Erhöhungen wegen Modernisierung nach dem Tag der Ausgangsmiete kommen hinzu (S3: eine Stufe im Stichtagsmonat steckt
  // schon in der Ausgangsmiete), je ihr Betrag gegenüber der Stufe davor.
  let modernizationCents = 0
  sorted.forEach((r, i) => {
    const before = sorted[i - 1]
    if (i > 0 && before && reasonOf(r) === 'modernization' && compareText(r.from, baseMonth) > 0 && compareText(r.from, effective) < 0) modernizationCents += Math.max(0, r.monthlyCents - before.monthlyCents)
  })
  // Stellplatz als eigener Posten (#829): Die Kappungsgrenze gilt für die Nettokaltmiete von Wohnung und Stellplatz
  // zusammen (BGH, Beschluss vom 22.10.2024, VIII ZR 249/23, Rn. 42, 44). Gerechnet wird deshalb auf die Summe am
  // Stichtag; was der Stellplatz jetzt kostet, geht ab, denn Mietfuchs erhöht nur die Kaltmiete. Beginnt seine Staffel
  // erst nach dem Stichtag, zählt ihr erster Betrag als Ausgang.
  const parking = parkingSchedule(t)
  const firstParking = parking[0]
  const parkingBase = firstParking === undefined ? 0 : compareText(firstParking.from, baseMonth) <= 0 ? parkingAt(parking, baseMonth) : firstParking.monthlyCents
  const parkingNowCents = parkingAt(parking, addMonths(effective, -1))
  const cappedCents = rounded(BigInt(baseCents + parkingBase) * BigInt(100 + percent), 100n, rounding)
  const limitCents = cappedCents + modernizationCents - parkingNowCents
  if (tooLarge(d, limitCents)) return null
  const p = d.plan
  p.reasons.push(`Kappungsgrenze (${bgbRentCap.norm}): Innerhalb von ${v.years} Jahren darf die Miete höchstens ${percent} % steigen, Erhöhungen wegen Modernisierung ausgenommen. Ausgangsmiete ist die am ${germanDate(baseDay)} vereinbarte Miete von ${euro(baseCents)}${baseDay === capDate ? ', drei Jahre vor dem Wirksamwerden' : ', die Miete bei Mietbeginn'}${baseSource === 'entered' ? ' (von Ihnen eingegeben)' : ''}.`)
  if (!reduced) p.reasons.push(`Sie haben angegeben, dass in der Gemeinde keine Verordnung die Kappungsgrenze senkt; gerechnet wird mit ${percent} %. Prüfen Sie das vor jedem Verlangen, denn Verordnungen kommen hinzu und laufen aus.`)
  else if (answer === 'unknown') p.reasons.push(`Ob in der Gemeinde eine Verordnung die Kappungsgrenze senkt, ist nicht angegeben; Mietfuchs rechnet sicher mit ${percent} %.`)
  p.steps.push({ label: `Ausgangsmiete am ${germanDate(baseDay)}`, value: `${euro(baseCents)}${baseSource === 'entered' ? ' (eingegeben)' : ''}` })
  if (firstParking !== undefined) p.steps.push({ label: 'Stellplatz am selben Tag', value: `+ ${euro(parkingBase)}` })
  p.steps.push({ label: `Zuzüglich ${percent} %`, value: euro(cappedCents) })
  if (modernizationCents > 0) p.steps.push({ label: 'Modernisierung danach', value: `+ ${euro(modernizationCents)}` })
  if (firstParking !== undefined) p.steps.push({ label: 'Abzüglich Stellplatz, wie er bleibt', value: `- ${euro(parkingNowCents)}` })
  p.steps.push({ label: 'Kappungsgrenze', value: euro(limitCents) })
  return { capDate, baseDay, baseCents, baseSource, percent, reduced, modernizationCents, limitCents }
}

// Vergleichsmiete × tatsächliche Fläche (R5), bei Inklusivmiete zuzüglich des enthaltenen Betriebskostenanteils (S1, R8).
function comparisonOf(d: Draft, input: RentIncreaseInput, rounding: 'floor-cent', log: LawLog): RentComparisonDerivation | null {
  const { tenancy: t, request: q, unit } = input
  const p = d.plan
  const inclusive = t.costModel === 'inclusive' || t.heatingModel === 'inclusive'
  const areaM2 = q.areaM2 ?? unit.areaM2
  if (q.areaM2 != null && q.areaM2 !== unit.areaM2) {
    p.warnings.push(`Die eingegebene Fläche von ${areaText(q.areaM2)} weicht von der Wohnfläche der Wohnung (${areaText(unit.areaM2)}) ab. Maßgeblich ist allein die tatsächliche Größe (BGH, Urteil vom 18.11.2015, VIII ZR 266/14); prüfen Sie auch die Angabe an der Wohnung.`)
  }
  let missing = false
  if (q.comparisonCentsPerM2 == null) {
    need(d, 'comparisonRent', 'Bitte geben Sie die ortsübliche Vergleichsmiete je m² ein, wie sie Ihr Begründungsmittel nennt (Mietspiegel, Gutachten oder Vergleichswohnungen).')
    missing = true
  }
  if (inclusive && q.operatingCostsCents == null) {
    need(d, 'operatingCosts', 'Die Miete enthält Betriebskosten (Inklusivmiete). Bitte geben Sie den Betrag ein, der tatsächlich auf die Wohnung entfällt; das Schreiben muss ihn nennen und die Miete mit der Vergleichsmiete vergleichbar machen (BGH, Urteil vom 16.12.2020, VIII ZR 108/20, Rn. 16 f.). Mietfuchs schlägt ihn noch nicht aus einer Abrechnung vor.')
    missing = true
  }
  if (missing || q.comparisonCentsPerM2 == null || !(areaM2 > 0)) return null
  const adjusted = featuresOf(d, input, q.comparisonCentsPerM2, rounding, log)
  if (adjusted === null) return null
  const centsPerM2 = adjusted.centsPerM2
  const area = fraction(areaM2)
  const rentCents = rounded(BigInt(centsPerM2) * area.num, area.den, rounding)
  const operatingCostsCents = inclusive ? (q.operatingCostsCents ?? 0) : null
  const limitCents = rentCents + (operatingCostsCents ?? 0)
  if (tooLarge(d, rentCents, limitCents)) return null
  p.steps.push({ label: 'Vergleichsmiete × Fläche', value: `${euro(centsPerM2)} je m² × ${areaText(areaM2)} = ${euro(rentCents)}` })
  if (operatingCostsCents !== null) {
    p.steps.push({ label: 'Enthaltene Betriebskosten', value: `+ ${euro(operatingCostsCents)}` })
    p.warnings.push('Bei einer Inklusivmiete muss das Schreiben den enthaltenen Betriebskostenanteil nennen und die Miete der um ihn erhöhten Vergleichsmiete gegenüberstellen (BGH, Urteil vom 16.12.2020, VIII ZR 108/20, Rn. 16 f.).')
  }
  p.reasons.push(`Höchstens verlangen können Sie die ortsübliche Vergleichsmiete für die tatsächliche Fläche (§ 558 Abs. 1 BGB): ${euro(centsPerM2)} je m² × ${areaText(areaM2)} = ${euro(rentCents)}${operatingCostsCents !== null ? `, bei Inklusivmiete zuzüglich ${euro(operatingCostsCents)} Betriebskosten` : ''}, und nicht mehr als die Kappungsgrenze.`)
  return { centsPerM2, areaM2, rentCents, operatingCostsCents, limitCents, ...adjusted.derivation }
}

// Zu- und Abschläge für Merkmale der Wohnung (#831) auf den eingegebenen Ausgangswert je m²: Prozent vom Ausgangswert,
// je Merkmal auf den Cent abgerundet (ein Zuschlag also ab, ein Abschlag auf, beides zugunsten des Mieters, wie die neue Miete
// nach `practice.rent-increase-rounding`), oder Cent je m². Ein Merkmal, das der Mieter auf eigene Kosten geschaffen hat,
// bleibt außer Betracht (`bgb.tenant-fixtures-excluded`). Ohne Merkmale bleibt alles wie vorher: kein Schritt, kein Satz,
// kein Registerwert, keine Felder an der Herleitung.
function featuresOf(d: Draft, input: RentIncreaseInput, base: number, rounding: 'floor-cent', log: LawLog): { centsPerM2: number; derivation: { baseCentsPerM2?: number; features?: RentFeatureEffect[] } } | null {
  const list = input.request.features ?? []
  if (list.length === 0) return { centsPerM2: base, derivation: {} }
  const p = d.plan
  const effects: RentFeatureEffect[] = list.map((f) => ({
    ...f,
    centsPerM2: f.byTenant ? null : f.kind === 'percent' ? rounded(BigInt(base) * BigInt(f.amount), 10000n, rounding) : f.amount,
  }))
  const centsPerM2 = base + effects.reduce((sum, f) => sum + (f.centsPerM2 ?? 0), 0)
  p.steps.push({ label: 'Ausgangswert je m²', value: euro(base) })
  for (const f of effects) {
    if (f.centsPerM2 === null) p.steps.push({ label: `„${f.label}“`, value: 'vom Mieter geschaffen, bleibt außer Betracht' })
    else p.steps.push({ label: `${f.amount > 0 ? 'Zuschlag' : 'Abschlag'} „${f.label}“`, value: `${f.kind === 'percent' ? `${featurePercent(f.amount)} = ` : ''}${signedEuro(f.centsPerM2)} je m²` })
  }
  p.steps.push({ label: 'Vergleichsmiete je m²', value: euro(centsPerM2) })
  if (effects.some((f) => f.centsPerM2 !== null)) {
    p.reasons.push(`Die Vergleichsmiete je m² ergibt sich aus dem Ausgangswert von ${euro(base)} und den Zu- und Abschlägen für die Merkmale der Wohnung (Art, Größe, Ausstattung, Beschaffenheit und Lage einschließlich der energetischen Ausstattung und Beschaffenheit, § 558 Abs. 2 Satz 1 BGB): ${euro(centsPerM2)} je m². Prozentangaben beziehen sich auf den Ausgangswert und sind zugunsten des Mieters auf den Cent gerundet.`)
  }
  const own = effects.filter((f) => f.centsPerM2 === null)
  if (own.length > 0 && law(bgbTenantFixturesExcluded, { date: p.receivedOn }, log)) {
    p.reasons.push(`Was der Mieter auf eigene Kosten geschaffen hat, bleibt bei der Vergleichsmiete außer Betracht, außer der Vermieter hat ihm die Kosten erstattet; eine Vereinbarung, die sie dem Vermieter zurechnet, ist dafür ohne Bedeutung (${bgbTenantFixturesExcluded.norm}): ${own.map((f) => `„${f.label}“`).join(', ')}.`)
  }
  if (centsPerM2 <= 0) {
    need(d, 'comparisonRent', `Mit den Zu- und Abschlägen ergibt sich keine Vergleichsmiete über 0 € je m² (${euro(centsPerM2)}). Bitte prüfen Sie den Ausgangswert und die Merkmale.`)
    return null
  }
  return { centsPerM2, derivation: { baseCentsPerM2: base, features: effects } }
}
const featurePercent = (hundredths: number): string => `${hundredths > 0 ? '+' : '−'} ${(Math.abs(hundredths) / 100).toLocaleString('de-DE', { maximumFractionDigits: 2 })} %`
const signedEuro = (cents: number): string => `${cents >= 0 ? '+' : '−'} ${euro(Math.abs(cents))}`

// ---------- Indexmiete (§ 557b BGB) ----------

function planIndex(d: Draft, input: RentIncreaseInput, log: LawLog): void {
  const { tenancy: t, request: q } = input
  const p = d.plan
  if (t.rentKind != null && t.rentKind !== 'index') block(d, 'Für das Mietverhältnis ist keine Indexmiete angegeben. Eine Anpassung an den Verbraucherpreisindex setzt eine Vereinbarung nach § 557b Abs. 1 BGB voraus.')
  const sorted = sortedRents(t)
  if (sorted.length === 0) return

  const receipt = p.receivedOn
  const v = law(bgbIndexRent, { date: receipt }, log)
  const ref = countingReferenceDay(t, sorted)
  const timing = indexTiming(ref, v)
  const natural = addMonths(monthOf(receipt), v.effectiveMonthOffset)
  // Ohne gewählten Monat hinter eine eingetragene künftige Stufe, wie das Cockpit und die Vergleichsmiete
  // (`monthAfterSteps`, Integrationsdurchsicht #1067 S1); ein gewählter Monat davor sperrt weiter.
  const effective = q.effectiveFrom ?? monthAfterSteps(sorted, compareText(natural, timing.earliestEffective) >= 0 ? natural : timing.earliestEffective)
  p.currentSince = ref
  p.earliestReceivedOn = timing.earliestReceipt
  p.earliestEffectiveFrom = timing.earliestEffective
  p.effectiveFrom = effective
  p.reasons.push(`Bei einer Indexmiete muss die Miete jeweils mindestens ${v.minMonths} Monate unverändert bleiben, Erhöhungen wegen Modernisierung ausgenommen (${bgbIndexRent.norm}). Zuletzt geändert hat sie sich am ${germanDate(ref)}; Mietfuchs lässt die Erklärung deshalb frühestens am ${germanDate(timing.earliestReceipt)} zugehen. Die geänderte Miete ist ab Beginn des übernächsten Monats nach dem Zugang zu zahlen, bei Zugang am ${germanDate(receipt)} ab ${monthName(natural)}.`)
  if (compareText(receipt, timing.earliestReceipt) < 0) wait(d, `Am ${germanDate(receipt)} ist es noch zu früh: Die Erklärung darf frühestens am ${germanDate(timing.earliestReceipt)} zugehen.`)
  if (compareText(effective, natural) < 0) wait(d, `Bei Zugang am ${germanDate(receipt)} ist die geänderte Miete frühestens ab ${monthName(natural)} zu zahlen (§ 557b Abs. 3 Satz 3 BGB).`)
  laterStep(d, sorted, effective)
  endsBefore(d, t, effective)
  parkingNote(d, t, effective)

  const current = rentAt(sorted, addMonths(effective, -1)) ?? sorted[0]
  if (!current) return
  p.currentCents = current.monthlyCents
  if (reasonOf(current) === 'modernization') {
    block(d, 'Die bisherige Miete beruht auf einer Erhöhung wegen Modernisierung. Wie eine Indexanpassung danach zu rechnen ist, prüft Mietfuchs nicht; bitte lassen Sie das prüfen.')
    return
  }
  const from = q.fromIndex ?? current.index ?? null
  const to = q.toIndex ?? null
  // Durchsicht K2: Monat, Wert und Basis; eine andere Basis ist richtig, wenn der Wert in der aktuellen Reihe nachgelesen ist.
  if (q.fromIndex && current.index && (q.fromIndex.month !== current.index.month || q.fromIndex.value !== current.index.value || q.fromIndex.base !== current.index.base)) {
    p.warnings.push(`Der eingegebene Ausgangsindex ${indexText(q.fromIndex)} weicht von dem der Stufe ab ${monthName(current.from)} ab, ${indexText(current.index)}. Prüfen Sie, welcher Wert laut Vertrag bzw. letzter Anpassung maßgeblich ist; nach einer Umstellung der Reihe ist der Wert des Monats in der aktuellen Reihe richtig.`)
  }
  if (!from) need(d, 'fromIndex', `Die Stufe ab ${monthName(current.from)} trägt keinen Indexwert. Bitte geben Sie den Ausgangsindex ein: den Wert des Monats, mit dem die bisherige Miete berechnet ist (bei Vertragsbeginn der Monat laut Vertrag).`)
  if (!to) need(d, 'toIndex', 'Bitte geben Sie den neuen Indexwert ein: Monat und Wert des Verbraucherpreisindex aus der beim Zugang aktuellen Reihe.')
  if (!from || !to) return
  // Beide Werte aus derselben, beim Zugang aktuellen Reihe (Gegenprüfung M5, BGH VIII ZR 42/20 Rn. 28, 34).
  const series = law(practiceVpiSeries, { date: receipt }, log)
  let stop = false
  for (const value of [from, to]) {
    if (value.base !== series.base) {
      need(d, value === from ? 'fromIndex' : 'toIndex', `Der Wert für ${monthName(value.month)} hat die Basis ${value.base}. Bitte lesen Sie den Wert für ${monthName(value.month)} in der aktuellen Reihe (Basis ${series.base}, Tabelle ${series.table}) nach; Werte verschiedener Basisjahre lassen sich nicht ins Verhältnis setzen (BGH, Urteil vom 26.05.2021, VIII ZR 42/20, Rn. 28, 34).`)
      stop = true
    }
  }
  if (compareText(to.month, from.month) <= 0) {
    block(d, `Der neue Indexwert (${monthName(to.month)}) muss nach dem Ausgangsindex (${monthName(from.month)}) liegen.`)
    stop = true
  }
  if (compareText(to.month, monthOf(receipt)) >= 0) {
    block(d, `Der Indexwert für ${monthName(to.month)} ist beim Zugang am ${germanDate(receipt)} noch nicht veröffentlicht. Nehmen Sie den jüngsten Monat, der beim Zugang veröffentlicht ist.`)
    stop = true
  }
  if (stop) return
  const tenths = (x: RentIndexValue): bigint => BigInt(Math.round(x.value * 10))
  const rounding = law(practiceRentIncreaseRounding, { date: firstOf(effective) }, log)
  const newCents = rounded(BigInt(current.monthlyCents) * tenths(to), tenths(from), rounding)
  if (tooLarge(d, newCents)) return
  p.index = { from, to }
  p.steps.push({ label: 'Bisherige Miete', value: `${euro(current.monthlyCents)} (ab ${monthName(current.from)})` })
  p.steps.push({ label: 'Ausgangsindex', value: indexText(from) })
  p.steps.push({ label: 'Neuer Index', value: indexText(to) })
  p.steps.push({ label: 'Neue Miete', value: `${euro(current.monthlyCents)} × ${indexText(to).split(' ')[0]} / ${indexText(from).split(' ')[0]} = ${euro(newCents)} (abgerundet auf den Cent)` })
  p.reasons.push(`Die Miete ändert sich im selben Verhältnis wie der Index (§ 557b Abs. 1 BGB; BGH, Urteil vom 22.11.2017, VIII ZR 291/16, Rn. 11), gerechnet ohne gerundeten Prozentsatz und auf den Cent abgerundet.`)
  if (newCents === current.monthlyCents) {
    block(d, 'Der Index hat sich nicht so geändert, dass sich die Miete ändert.')
    return
  }
  p.maxCents = newCents
  p.newCents = newCents
  if (newCents < current.monthlyCents) {
    p.warnings.push(`Der Index ist gesunken: Die Miete sinkt auf ${euro(newCents)}, ${euro(current.monthlyCents - newCents)} weniger. Eine Senkung gilt wie eine Erhöhung erst, wenn sie in Textform geltend gemacht wird (§ 557b Abs. 3 BGB), in der Regel vom Mieter; ein Schreiben von Ihnen ist möglich, aber nicht Pflicht.`)
  } else {
    p.steps.push({ label: 'Erhöhung', value: `${euro(newCents - current.monthlyCents)} je Monat` })
  }
}

// ---------- Cockpit (PR 4) ----------

// Die nächsten Ereignisse eines Mietverhältnisses: nächste Stufe der Staffel ohne Modernisierung (mit der Miete davor und
// ob danach noch eine zählende Stufe folgt), frühester Zugang einer Erhöhung (nur mit beantworteter Art der Miete und ohne Ausschluss; ist
// die Frage zum Ausschluss offen, wird gerechnet, die Antwort lässt sich nachtragen) und die Fristen versandter Verlangen
// nach § 558 BGB. `earliest.effectiveFrom` ist der früheste Monat bei Zugang frühestens heute (am Monatsersten wie die
// Vorgabe der Rechnung am Zweiten), nach jeder schon eingetragenen Stufe ab diesem Monat wie `laterStep` (Durchsicht S3):
// Ist der früheste Zugang schon vorbei, zählt, was ein Verlangen heute bewirkt. Werte
// aus dem Register zum Tag (Texte außerhalb einer Abrechnung, `valueAt`).
export function nextRentEvents(input: { today: string; tenancy: RentIncreaseTenancy; state: FederalState | null; increases: readonly (Pick<RentIncrease, 'id' | 'kind' | 'status' | 'receivedOn'> & Partial<Pick<RentIncrease, 'toCents' | 'agreedCents'>>)[] }): RentEvents {
  const { today, tenancy: t } = input
  const sorted = sortedRents(t)
  // Die nächste zählende Stufe (Durchsicht M1): Eine Modernisierung ist keine Stufe der Staffel und kein Bezugstag.
  const at = sorted.findIndex((r) => compareText(r.from, monthOf(today)) > 0 && reasonOf(r) !== 'modernization')
  const next = at < 0 ? undefined : sorted[at]
  const nextStep: RentEvents['nextStep'] = next
    ? {
        from: next.from, cents: next.monthlyCents, previousCents: sorted[at - 1]?.monthlyCents ?? null, reason: reasonOf(next),
        last: !sorted.slice(at + 1).some((r) => reasonOf(r) !== 'modernization'),
      }
    : null
  let earliest: RentEvents['earliest'] = null
  if (t.rentKind != null && t.rentIncreaseExcluded !== true && sorted.length > 0) {
    const ref = countingReferenceDay(t, sorted)
    const fromToday = notOnFirst(today)
    if (t.rentKind === 'index') {
      const v = valueAt(bgbIndexRent, today)
      const timing = indexTiming(ref, v)
      const effectiveFrom = monthAfterSteps(sorted, addMonths(monthOf(later(timing.earliestReceipt, fromToday)), v.effectiveMonthOffset))
      // Beruht die Miete dann auf einer Modernisierung, rechnet das Fenster keine Indexanpassung (`planIndex`); das
      // Cockpit nennt dann auch keinen Termin (Integrationsdurchsicht #1067 S1).
      const base = rentAt(sorted, addMonths(effectiveFrom, -1))
      earliest = base && reasonOf(base) === 'modernization' ? null : { kind: 'index', receivedOn: timing.earliestReceipt, effectiveFrom }
    } else {
      const consent = valueAt(bgbRentIncreaseConsent, today)
      const timing = comparisonTiming(ref, valueAt(bgbRentIncreaseWaitMonths, today), valueAt(bgbRentIncreaseLockMonths, today), consent.effectiveMonth)
      const natural = addMonths(monthOf(later(timing.earliestReceipt, fromToday)), consent.effectiveMonth)
      earliest = { kind: 'comparison', receivedOn: timing.earliestReceipt, effectiveFrom: monthAfterSteps(sorted, compareText(natural, timing.earliestEffective) >= 0 ? natural : timing.earliestEffective) }
    }
  }
  const open = input.increases
    .filter((r) => consentMissing(r) !== null)
    .map((r) => {
      const received = r.receivedOn ?? ''
      return { id: r.id, ...consentDates(received, valueAt(bgbRentIncreaseConsent, received), input.state) }
    })
  return { nextStep, earliest, open }
}

// ---------- Eingaben der Route ----------

const isDay = (x: unknown): x is string => {
  if (typeof x !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(x)) return false
  const t = Date.parse(`${x}T00:00:00Z`)
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === x
}
const isMonth = (x: unknown): x is string => typeof x === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(x)
const isCents = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x >= 0 && x <= AMOUNT_MAX_CENTS
const AREA_MAX = 10000
const BASE_YEARS = { min: 1950, max: 2100 }

// Merkmale mit Zu- oder Abschlag (#831), geprüft; ein Satz für die 400 oder die Liste (Bezeichnung ohne Leerraum am Rand).
export const FEATURES_MAX = 20
export const FEATURE_LABEL_MAX = 120
export const FEATURE_PERCENT_MAX = 10000 // Hundertstel Prozent, also 100 %
function featureListOf(v: unknown, kind: RentIncreaseRequest['kind']): RentFeature[] | string {
  if (v === null) return []
  if (!Array.isArray(v)) return 'Die Merkmale der Wohnung sind eine Liste.'
  if (v.length === 0) return []
  if (kind !== 'comparison') return 'Zu- und Abschläge für Merkmale gibt es nur bei der Erhöhung bis zur Vergleichsmiete.'
  if (v.length > FEATURES_MAX) return `Höchstens ${FEATURES_MAX} Merkmale.`
  const out: RentFeature[] = []
  for (const x of v as unknown[]) {
    const f = (typeof x === 'object' && x !== null ? x : {}) as Partial<Record<keyof RentFeature, unknown>>
    const label = typeof f.label === 'string' ? f.label.trim() : ''
    if (label === '' || label.length > FEATURE_LABEL_MAX) return `Jedes Merkmal braucht eine Bezeichnung mit höchstens ${FEATURE_LABEL_MAX} Zeichen.`
    // Die Bezeichnung steht im Schreiben in einer Zeile: keine Steuerzeichen, Zeilen- oder Absatztrenner (Durchsicht K4).
    if (/[\p{Cc}\u2028\u2029]/u.test(label)) return `Die Bezeichnung „${label.replace(/[\p{Cc}\u2028\u2029]/gu, ' ')}“ enthält einen Zeilenumbruch oder ein Steuerzeichen.`
    if (f.kind !== 'percent' && f.kind !== 'perM2') return `Der Zu- oder Abschlag für „${label}“ ist in Prozent oder in Euro je m² anzugeben.`
    const max = f.kind === 'percent' ? FEATURE_PERCENT_MAX : AMOUNT_MAX_CENTS
    // Was der Mieter selbst geschaffen hat, zählt nicht; sein Betrag darf fehlen (0, Durchsicht S3).
    if (typeof f.amount !== 'number' || !Number.isSafeInteger(f.amount) || (f.amount === 0 && f.byTenant !== true) || Math.abs(f.amount) > max) return `Der Zu- oder Abschlag für „${label}“ ist ein Betrag ungleich 0${f.kind === 'percent' ? ' bis 100 %' : ''}.`
    if (typeof f.byTenant !== 'boolean') return `Ob der Mieter „${label}“ selbst geschaffen hat, ist ja oder nein.`
    out.push({ label, kind: f.kind, amount: f.amount, byTenant: f.byTenant })
  }
  return out
}

// Der Rumpf von POST /api/tenancies/:id/rent-increase/plan, geprüft: entweder die Eingaben oder ein Satz für die 400.
// Fehlende Angaben sind erlaubt (die Rechnung sagt, was fehlt); falsche Arten nicht.
export function rentIncreaseRequestOf(body: Record<string, unknown>): RentIncreaseRequest | { error: string } {
  const kind = body.kind
  if (kind !== 'comparison' && kind !== 'index') return { error: 'Die Art der Erhöhung ist unbekannt (Vergleichsmiete oder Indexmiete).' }
  const out: RentIncreaseRequest = { kind }
  const optional = (key: string): unknown => (body[key] === undefined ? null : body[key])
  const receivedOn = optional('receivedOn')
  if (receivedOn !== null && !isDay(receivedOn)) return { error: 'Der Zugang ist kein gültiges Datum.' }
  // Durchsicht K3: Fristen nach § 193 BGB brauchen die Feiertage (ab FIRST_YEAR); nach oben wie die Basisjahre.
  if (receivedOn !== null && (Number(receivedOn.slice(0, 4)) < FIRST_YEAR || Number(receivedOn.slice(0, 4)) > BASE_YEARS.max)) return { error: `Der Zugang liegt außerhalb der Jahre ${FIRST_YEAR} bis ${BASE_YEARS.max}, für die Mietfuchs Fristen und Feiertage rechnet.` }
  if (receivedOn !== null) out.receivedOn = receivedOn
  const effectiveFrom = optional('effectiveFrom')
  if (effectiveFrom !== null && !isMonth(effectiveFrom)) return { error: 'Der Monat des Wirksamwerdens ist ungültig (erwartet JJJJ-MM).' }
  if (effectiveFrom !== null) out.effectiveFrom = effectiveFrom
  const capOn = optional('rentAtCapDateOn')
  if (capOn !== null && !isDay(capOn)) return { error: 'Der Tag der Miete am Stichtag ist kein gültiges Datum.' }
  if (capOn !== null) out.rentAtCapDateOn = capOn
  for (const key of ['allStepsEntered', 'residential', 'noThirdPartyFunds'] as const) {
    const v = optional(key)
    if (v !== null && typeof v !== 'boolean') return { error: 'Eine Bestätigung ist ja oder nein.' }
    if (v !== null) out[key] = v
  }
  const rentCap = optional('rentCap')
  if (rentCap !== null && rentCap !== 'yes' && rentCap !== 'no' && rentCap !== 'unknown') return { error: 'Ob eine Kappungsgrenzen-Verordnung gilt, ist ja, nein oder „weiß nicht“.' }
  if (rentCap !== null) out.rentCap = rentCap
  for (const key of ['rentAtCapDateCents', 'comparisonCentsPerM2', 'rangeLowCentsPerM2', 'rangeHighCentsPerM2', 'operatingCostsCents', 'requestedCents'] as const) {
    const v = optional(key)
    if (v !== null && !isCents(v)) return { error: `Ein Betrag ist eine ganze Zahl von Cent, nicht negativ und höchstens ${euro(AMOUNT_MAX_CENTS)}.` }
    if (v !== null) out[key] = v
  }
  if (out.rangeLowCentsPerM2 != null && out.rangeHighCentsPerM2 != null && out.rangeLowCentsPerM2 > out.rangeHighCentsPerM2) return { error: 'Der Unterwert der Spanne liegt über dem Oberwert.' }
  const features = featureListOf(optional('features'), kind)
  if (typeof features === 'string') return { error: features }
  if (features.length > 0) out.features = features
  const area = optional('areaM2')
  if (area !== null && !(typeof area === 'number' && Number.isFinite(area) && area > 0 && area <= AREA_MAX)) return { error: 'Die Fläche ist eine Zahl über 0.' }
  if (area !== null) out.areaM2 = area
  for (const key of ['fromIndex', 'toIndex'] as const) {
    const v = optional(key)
    if (v === null) continue
    const x = v as Partial<RentIndexValue>
    if (typeof v !== 'object' || !isMonth(x.month)) return { error: 'Ein Indexwert braucht einen Monat (JJJJ-MM).' }
    // Wie rentIndexOf in db/repository.ts: höchstens eine Nachkommastelle, nicht gerundet (Entwurf, Umsetzung PR 1).
    const tenths = typeof x.value === 'number' && Number.isFinite(x.value) ? Math.round(x.value * 10) : 0
    if (typeof x.value !== 'number' || tenths <= 0 || Math.abs(x.value * 10 - tenths) > 1e-6) return { error: 'Ein Indexwert ist eine Zahl über 0 mit höchstens einer Nachkommastelle.' }
    if (typeof x.base !== 'number' || !Number.isInteger(x.base) || x.base < BASE_YEARS.min || x.base > BASE_YEARS.max) return { error: `Das Basisjahr eines Indexwerts ist eine Jahreszahl von ${BASE_YEARS.min} bis ${BASE_YEARS.max}.` }
    out[key] = { month: x.month, value: tenths / 10, base: x.base }
  }
  return out
}
