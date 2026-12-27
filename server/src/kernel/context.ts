// Die Grundlagen einer Abrechnung (Schritt 7 des Umbaus, #1344): Zeitraum, Einheiten, Mietverhältnisse, Personentage und
// Zähler entstehen hier einmal, `computeSettlement` liest daraus. Bindet calc.ts nicht ein (kernel-richtung.test.ts).
//
// **Was daneben noch ein zweites Mal steht.** Nicht zusammengelegt, weil die Fassungen nicht dasselbe fragen und jede
// Angleichung eine Zahl ändern könnte; wer eine davon ändert, sieht die andere an:
// - Hauptzähler: `isHouseMeter` (readings.ts, jede Sparte, „ohne Einheit“ heißt leer) und `meters.main(type)` (eine
//   Sparte, „ohne Einheit“ heißt `null`).
// - Zimmer und ihre Wohnung: `units.rooms.flatIdOf` hier (aus den Einheiten des Zeitraums), `flatOf` in `keyUsageOf` und
//   `snapshot.rooms.flatOf` (die Wohnung selbst statt ihrer Kennung).
// - „Bewohnt“ in der Zählerübersicht: `firstOccupied` in `consumptionOverview` (calc.ts) fragt die Kennzeichen der Einheit
//   und liest die Mietverhältnisse ohne Prüfung der Tage; die Abrechnung fragt die Belegung (`meters().occupied`,
//   `neededDays`). Die Übersicht antwortet auch bei einem krummen Bestand mit einer Zeile.
// - Gradtagstabelle: `keyUsageOf` fragt sie mit einem eigenen, leeren Rechtsprotokoll. Die Tabelle ist dieselbe, sie
//   steht dann nur nicht in `legalBasis.values` der Abrechnung.
// - Nutzer der eigenen Heizkostenabrechnung: `usersOf` im Heizplan (heating.ts) entscheidet selbst, wer eine Einheit an
//   welchem Tag nutzt (Mieter, Leerstand, Eigennutzung, außerhalb), aus der Nutzung, die ihm die Abrechnung hineinreicht.
//
// Kostentage, Leerstand und Überschneidungen stehen dagegen nur noch in kernel/occupancy.ts: Der Kontext liest die
// Belegung des Abrechnungszeitraums, die Besitzzeit (ownedWindow.ts) die des Kalenderjahrs.
import { clip as clipSpan, cut as cutSpan, days as spanDays, daysIn as daysWithin, minus, timeline, union, where, type Span, type Spans } from '../../../shared/time/span.ts'
import { dayAfter, dayBefore } from '../../../shared/time/day.ts'
import { tenancySpan } from '../../../shared/monthRate.ts'
import { law, type LawLog } from '../../../shared/law/register.ts'
import { practiceVacancyPersons } from '../../../shared/law/practice.ts'
import { CALENDAR_RULES, contextOf, periodDays, periodLabel, type PeriodContext } from '../../../shared/period.ts'
import { kindAt } from '../../../shared/unitKind.ts'
import { baseUsage, usageFlags, type UsageSpan } from '../../../shared/unitUsage.ts'
import type { UnitScale } from '../../../shared/meterUnits.ts'
import type { BillingPeriod, MeterType, PeriodRules, PersonEntry, UnitKind, UnitUsage } from '../../../shared/types.ts'
import { compareText } from '../apportion.ts'
import { planMeterRest, selfRestShare } from '../meterRest.ts'
import type { Snapshot, SnapshotHeatingPlant, SnapshotMeter, SnapshotReading, SnapshotTenancy, SnapshotUnit } from '../snapshot.ts'
import { conflictOf, daysOf, livedSpans, occupancyOf, tenantSpans, usageOf, type Occupancy, type UsageByUnit } from './occupancy.ts'
import { consumptionInPeriod, coveredDays, isHouseMeter, keyScale, measuredUnitIds, measuresType, READING_ROUNDING, readingsByMeter, unitCoveredDays } from './readings.ts'

// ---------- Personen ----------

export function personHistoryOf(tenancy: SnapshotTenancy): PersonEntry[] {
  const h = Array.isArray(tenancy.personHistory) && tenancy.personHistory.length
    ? tenancy.personHistory
    : [{ from: tenancy.start, persons: tenancy.persons ?? 1 }]
  return h.slice().sort((a, b) => compareText(a.from, b.from))
}

// Personentage eines Mietverhältnisses im Zeitraum [from, to] (inklusiv)
export function personDaysInPeriod(tenancy: SnapshotTenancy, from: string, to: string): number {
  const h = personHistoryOf(tenancy)
  const own = clipSpan(tenancySpan(tenancy), { from, to })
  const first = h[0]
  if (own === null || first === undefined) return 0
  // Die erste Stufe gilt ab Einzug, und auch eine spätere zählt nie vor ihm (#1362): Verschiebt sich der Einzug nach
  // hinten, liegen mehrere Stufen davor, und es gilt die letzte. Genau das ist die Zeitleiste über die Tage des
  // Mietverhältnisses im Zeitraum, mit der ersten Stufe als Ausgangswert.
  // Aufeinanderfolgende Stufen mit derselben Zahl sind dabei ein Abschnitt. Mit gebrochenen Personenzahlen kann die letzte
  // Stelle deshalb anders sein als bei der Summe je Stufe (109,5 statt 109,49999999999999); kein Cent hängt daran
  // (personentage-bruch.test.ts, gegen den Kern von 0.29.0).
  let sum = 0
  for (const stage of timeline(own, first.persons, h.slice(1).map((x) => ({ from: x.from, value: x.persons })))) sum += stage.value * spanDays(stage)
  return sum
}

// Personen je Leerstandstag beim Personenschlüssel (#177): Wert und Begründung stehen seit
// Heizung PR 1 im Rechtsregister (`practice.vacancy-persons`, shared/law/practice.ts), verwendet
// über `vacancyPersons` im Kontext (unten).

// Aktuelle Personenzahl zu einem Stichtag
export function personsAt(tenancy: SnapshotTenancy, dateIso: string): number {
  const h = personHistoryOf(tenancy)
  let p = h[0]?.persons ?? 0
  for (const e of h) if (e.from <= dateIso) p = e.persons
  return p
}

// ---------- Grundlagen der Abrechnung ----------

// Was eine Abrechnung über ihren Zeitraum und ihren Bestand weiß, bevor die erste Position verteilt wird. Alles ist
// fest, sobald es gebaut ist: Hinweise, Zeilen und alles andere, was beim Rechnen wächst, gehören nicht hierher.
export type SettlementContext = {
  // Der Abrechnungszeitraum (#208). Grenzen, Tage und Monate kommen von hier.
  readonly period: BillingPeriod
  readonly days: number
  readonly label: string
  // Zeitraum und Vorzeitraum für den Vergleich der Schlüssel und der Doppelungen (#141).
  readonly at: PeriodContext
  // Heizung PR 5: 'heatingPart' ist die Heizperiode, die eine Abrechnung P nach Weg b in sich aufnimmt (ohne
  // Vorauszahlungen, ohne eigene Hinweise zum Mietkonto), 'heating' die Heizkostenabrechnung einer Heizperiode nach Weg d,
  // 'all' die Betriebskostenabrechnung.
  readonly scope: NonNullable<Snapshot['scope']>['kind'] | 'all'
  readonly objectRules: PeriodRules
  readonly plants: SnapshotHeatingPlant[]
  readonly units: ContextUnits
  // Wer jede Einheit an welchem Tag des Zeitraums hält (kernel/occupancy.ts): Kostentage, Leerstand, Eigennutzung,
  // außerhalb. Mietverhältnisse und Leerstand unten sind daraus gelesen.
  readonly occupancy: Occupancy<SnapshotTenancy>
  readonly tenancies: ContextTenancies
  // Wohnung ist, was Fläche hat oder im Zeitraum bewohnt ist (eine Regel für § 2 HeizkostenV und den Leerstand, #177).
  isDwelling(u: SnapshotUnit): boolean
  // Die Vermutung „Garage, Stellplatz, Lager“ für eine Einheit ohne gewählte Art: keine Fläche und ausdrücklich ohne
  // Personen genutzt. Dieselben Bewohner wie bei `isDwelling`, die Gegenfrage dazu.
  presumedGarage(u: SnapshotUnit): boolean
  // Personen je Leerstandstag (`practice.vacancy-persons`). **Jede Frage trägt den Wert ins Rechtsprotokoll ein**, also
  // nur fragen, wo es Leerstand gibt.
  vacancyPersons(u: SnapshotUnit): number
  // Personentage der Verteilbasis. **Erst beim ersten Aufruf gerechnet**: Bei Leerstand fragt die Rechnung das
  // Rechtsregister, und der Wert steht dann in `legalBasis.values`; wer nicht fragt, friert ihn nicht ein.
  persons(): PersonDays
  // Zähler und Verbrauch. **Erst beim ersten Aufruf gebaut**, wie `persons`: Die Abrechnung fragt nach den Personentagen
  // danach. Welche Stelle bei einem krummen Bestand zuerst ablehnt, bleibt so wie vor dem Kontext; das prüft der
  // Vergleich der abgewandelten Aufrufe, kein eigener Test.
  meters(): ContextMeters
}

// Verbrauch und Zähler eines Zählertyps, aufbereitet für die Verteilung. Der Wert ist bewusst
// optional (nicht `Record<string, ConsumptionByTypeEntry>`): zu einer Kostenposition mit einem
// Zählertyp ohne Zähler gibt es keinen Eintrag, und `data` unten ist dann `undefined` statt
// eines für den Übersetzer immer vorhandenen Werts. Nur so bleibt die folgende Prüfung
// `if (!data || data.basis <= 0)` sichtbar nötig statt totem Code.
// Zum Hauptzähler (#116): `unmetered` sind bewohnte Einheiten ohne abgelesenen Zähler dieses
// Typs. `main` ist sein Verbrauch, wenn er die Basis ist, sonst null. Die übrigen Felder sagen,
// warum er es nicht ist, oder dass er weit mehr zeigt als die Wohnungszähler.
export type ConsumptionByTypeEntry = {
  meters: (SnapshotMeter & { unitId: string })[]
  basis: number
  perUnit: Map<string, number>
  selfConsumption: number
  // Was die Zähler von Einheiten der Verteilbasis in ihren Tagen außerhalb der Abrechnungseinheit messen (#259).
  outsidePhased: number
  // Der Rest des Hauptzählers ist nach Tagen teils Eigenanteil (#259, S2).
  mainSelfByDays: boolean
  unmetered: SnapshotUnit[]
  limited: boolean
  hasMain: boolean
  main: number | null
  // Der Rest des Hauptzählers aus `planMeterRest` (Hauptzähler minus Wohnungszähler), gesetzt mit `main`.
  mainRest: number | null
  // Der Teil davon, der Eigenanteil ist und schon in `selfConsumption` steckt (#1331).
  mainRestSelf: number
  mainPartial: { meterId: string, days: number } | null
  mainBelowUnits: { main: number, units: number } | null
  mainGap: { main: number, units: number } | null
  // #761: Alle bewohnten Einheiten gemessen, der Hauptzähler deckt den Zeitraum und zeigt mehr: Die Differenz geht ohne
  // Angabe im Verhältnis der Wohnungszähler an die Wohnungen (`meter.main-rest-shared`).
  mainShared: { main: number, units: number } | null
  // Bewohnte Einheiten, deren Zähler nur einen Teil ihrer Zeit abdecken (Befund der Durchsicht).
  partial: { unit: SnapshotUnit, covered: number, needed: number }[]
  // Die gemeinsame Einheit der Zähler samt Hauptzähler (#342): womit der Verbrauch eines Zählers malzunehmen
  // ist. `unitProblem`: eine unbekannte Einheit (Warnung, Faktor 1) oder verschiedene Größen (nicht verteilt).
  scaleOf: (meterId: string) => number
  unitProblem: UnitScale['problem']
  // Die Einheit, in der `basis` steht (umgerechnet die Grundeinheit), für die Verteilbasis auf der Abrechnung (N4 aus #341);
  // leer bei einer unbekannten Einheit, denn dann ist mit Faktor 1 über verschiedene Größen gezählt
  unit: string
}
export type ConsumptionByType = Record<string, ConsumptionByTypeEntry | undefined>

export type ContextMeters = {
  // Die Ablesungen eines Zählers, eingefroren, in der Reihenfolge des Bestands (`readingsByMeter`).
  readingsOf(meterId: string): SnapshotReading[]
  // Bewohnt im Zeitraum: selbstgenutzt oder mit einem Mietverhältnis. Nur bei ihnen fehlt ein Zähler wirklich (#116).
  readonly occupied: Set<string>
  // Trägt irgendeine Ablesung des Bestands das Kennzeichen „geschätzt“ (#98)?
  readonly anyEstimated: boolean
  // Hauptzähler des Hauses, und die Kennungen derer einer Sparte.
  readonly house: SnapshotMeter[]
  main(type: MeterType): string[]
  neededDays(u: SnapshotUnit): number
  // Verbrauch je Zählertyp. `only`: die Teilnehmer einer Position (#94), ohne sie alle Wohnungszähler; `basisOnes`: die
  // Wohnungen der Verteilbasis.
  consumptionFor(selfOnes: SnapshotUnit[], only: Set<string> | null, basisOnes: SnapshotUnit[]): ConsumptionByType
  // Dasselbe für die ganze Verteilbasis ohne Teilnehmer.
  readonly byType: ConsumptionByType
}

export type Vacancy = { unit: SnapshotUnit, days: number, persons: number, personDays: number }
// `occupant`: Bewohner ohne Leerstand (Mieter in ihrer Kostenzeit und Eigennutzung, darin `self`); `basis`: dazu der Leerstand.
export type PersonDays = { readonly self: number, readonly occupant: number, readonly vacancy: number, readonly basis: number, readonly vacancies: Vacancy[] }

// Je Einheit die Abschnitte gleicher Nutzung im Zeitraum und die Tage je Nutzung. `phased`: Die Nutzung wechselt im Zeitraum.
export type UnitPeriodUsage = { spans: UsageSpan[], phased: boolean, rented: number, self: number, outside: number }

export type ContextUnits = {
  // Alle Einheiten des Schnappschusses mit den Kennzeichen dieses Zeitraums (ohne Wechsel dasselbe Objekt wie im Schnappschuss).
  readonly all: SnapshotUnit[]
  readonly byId: Map<string, SnapshotUnit>
  usageIn(u: { id: string }): UnitPeriodUsage
  // Anteil der Tage des Zeitraums in der Abrechnungseinheit, in Eigennutzung, außerhalb; ohne Wechsel genau 1 oder 0.
  readonly share: { in(u: { id: string }): number, self(u: { id: string }): number, outside(u: { id: string }): number }
  // Verteilbasis (an einem Tag vermietet oder selbstgenutzt) und die an einem Tag selbstgenutzten, mit ihren Flächen
  // nach Tagen gewichtet.
  readonly basis: SnapshotUnit[]
  readonly self: SnapshotUnit[]
  readonly basisArea: number
  readonly selfArea: number
  // Wie `all`, aber `selfUsed` nur bei Eigennutzung an jedem Tag (§ 2 HeizkostenV, § 5d Abs. 3 CO2KostAufG).
  readonly dwellers: SnapshotUnit[]
  selfDays(u: { id: string }): number
  wholeSelf(u: { id: string }): boolean
  daysAllSelf(us: readonly SnapshotUnit[]): number
  // Die gewählte Art einer Einheit an einem Tag (#316); ein Zimmer fragt seine Wohnung.
  kindOn(u: SnapshotUnit, day: string): UnitKind | null
  // Zimmer (#573): je Wohnung ihre Zimmer, je Zimmer die Kennung seiner Wohnung, Gewicht im Einheiten-Schlüssel.
  readonly rooms: { readonly ofFlat: Map<string, SnapshotUnit[]>, readonly flatIdOf: Map<string, string>, weight(u: { id: string }): number }
}

// `lawLog`: das Protokoll der Rechtswerte der Abrechnung; es wächst erst mit `persons()` oder `vacancyPersons`.
export function buildContext(snapshot: Snapshot, lawLog: LawLog): SettlementContext {
  const period = snapshot.period
  const days = periodDays(period)
  const label = periodLabel(period)
  const at = contextOf(period, snapshot.previousPeriod)
  const scope = snapshot.scope?.kind ?? 'all'
  const objectRules = snapshot.objectRules ?? CALENDAR_RULES
  const plants = snapshot.heatingPlants ?? []
  // Erst die Nutzung, dann die Einheiten, dann die Mietverhältnisse: in dieser Reihenfolge wird der Bestand gelesen, und
  // bei einem krummen Tag lehnt die Stelle ab, die zuerst darauf stößt.
  const usage = usageOf(period, snapshot.units)
  const units = buildUnits(snapshot, period, days, usage)
  const occupancy = occupancyOf({ period, units: snapshot.units, tenancies: snapshot.tenancies }, usage)
  const tenancies = buildTenancies(period, units, occupancy)
  const { isDwelling, presumedGarage } = residenceRules(period, units, tenancies)
  const vacancyPersons = vacancyPersonsRule(period, lawLog)
  const persons = once(() => personDaysOf(period, units, tenancies, occupancy, isDwelling, vacancyPersons))
  const meters = once(() => buildMeters(snapshot, period, days, units, tenancies, occupancy))
  return { period, days, label, at, scope, objectRules, plants, units, occupancy, tenancies, isDwelling, presumedGarage, vacancyPersons, persons, meters }
}

// Einmal rechnen, dann merken. Wirft die Rechnung, ist nichts gemerkt.
export function once<T>(build: () => T): () => T {
  let built: { value: T } | null = null
  return () => (built ??= { value: build() }).value
}

// Einheiten nach ihrer Kennung: die eine Stelle dafür, auch für Mietkonto, Steuer und Kontoauszüge.
export const unitsById = <U extends { id: string }>(units: readonly U[]): Map<string, U> => new Map(units.map((u) => [u.id, u]))

// Werte aus der Datei defensiv behandeln: negative oder unsinnige Personenzahlen dürfen die
// Verteilbasis nicht verkleinern - das würde die Mieteranteile über 100 % treiben.
export const selfPersonsOf = (u: SnapshotUnit): number => Math.max(0, Number(u.selfPersons) || 0)

function buildUnits(snapshot: Snapshot, period: BillingPeriod, diy: number, usage: UsageByUnit): ContextUnits {
  const yFrom = period.from
  const yTo = period.to
  // **Nutzungswechsel (#259).** Je Einheit die Abschnitte gleicher Nutzung im Zeitraum (shared/unitUsage.ts,
  // die eine Stelle für „Nutzung am Tag t“) und die Tage je Nutzung. `phased`: Die Nutzung wechselt im
  // Zeitraum. Für jede andere Einheit gilt eine Nutzung über den ganzen Zeitraum, und jede Formel unten ergibt
  // für sie wörtlich dieselben Zahlen wie vor #259 (Faktor genau 1 oder 0). Entwurf:
  // docs/superpowers/specs/2026-10-23-nutzungswechsel-design.md
  const usageById = new Map([...usage].map(([unitId, list]): [string, UnitPeriodUsage] => {
    // Eine eigene Liste: `spans` ist seit jeher veränderlich getypt, die Belegung gibt ihre nicht her.
    const spans = [...list]
    const days = (k: UnitUsage) => spans.filter((x) => x.usage === k).reduce((a, x) => a + x.days, 0)
    return [unitId, { spans, phased: spans.length > 1, rented: days('vermietet'), self: days('eigen'), outside: days('ausgenommen') }]
  }))
  const usageIn = (u: { id: string }): UnitPeriodUsage => usageById.get(u.id) ?? { spans: [], phased: false, rented: 0, self: 0, outside: 0 }
  // Die Einheiten mit den Kennzeichen dieses Zeitraums, für alle Ja/Nein-Fragen (§ 2 HeizkostenV, Garage, Wohnung):
  // Gilt im ganzen Zeitraum die Angabe an der Einheit, dasselbe Objekt. Bei einem Wechsel im Zeitraum heißt
  // `participates` „an einem Tag vermietet“ und `selfUsed` „an einem Tag selbstgenutzt“; selbst bewohnt im Sinne
  // von `selfUsed && !participates` ist sie dann nur, wenn sie an keinem Tag vermietet ist (die vorsichtige
  // Lesart, Entwurf 2). Ohne Wechselliste, damit niemand aus der Ansicht eine Staffel rechnet.
  const periodUnits: SnapshotUnit[] = snapshot.units.map((u) => {
    const x = usageIn(u)
    if (!x.phased) return x.spans[0]?.usage === baseUsage(u) ? u : { ...u, ...usageFlags(x.spans[0]?.usage ?? baseUsage(u)), usageChanges: [] }
    return { ...u, participates: x.rented > 0, selfUsed: x.self > 0, usageChanges: [] }
  })
  // Anteil der Tage, an denen die Einheit zur Abrechnungseinheit gehört bzw. selbstgenutzt ist; ohne Wechsel
  // genau 1 oder 0, damit keine Gleitkommazahl wandert.
  const inShare = (u: { id: string }): number => {
    const x = usageIn(u)
    return x.phased ? (x.rented + x.self) / diy : (x.rented + x.self > 0 ? 1 : 0)
  }
  const selfShare = (u: { id: string }): number => {
    const x = usageIn(u)
    return x.phased ? x.self / diy : (x.self > 0 ? 1 : 0)
  }
  const outsideShare = (u: { id: string }): number => {
    const x = usageIn(u)
    return x.phased ? x.outside / diy : (x.outside > 0 ? 1 : 0)
  }
  // „Selbst bewohnt“ im Sinne von § 2 HeizkostenV und § 5d Abs. 3 CO2KostAufG (Durchsicht S4): nur eine Einheit,
  // die an jedem Tag des Zeitraums selbstgenutzt ist. Eine mit Wechsel im Zeitraum zählt nicht, auch wenn sie an
  // keinem Tag vermietet ist; die Ausnahmen greifen nur, wenn ihre Voraussetzung den ganzen Zeitraum besteht.
  const dwellerUnits: SnapshotUnit[] = periodUnits.map((u) => (usageIn(u).phased && u.selfUsed ? { ...u, selfUsed: false } : u))
  // Die Tage, an denen alle diese Einheiten selbstgenutzt sind (Schnitt ihrer Abschnitte der Eigennutzung).
  const daysAllSelf = (us: readonly SnapshotUnit[]): number => {
    let common: Span[] = [{ from: yFrom, to: yTo }]
    for (const u of us) {
      const own = usageIn(u).spans.filter((x) => x.usage === 'eigen')
      common = common.flatMap((c) => own.flatMap((x) => cutSpan(c, x) ?? []))
    }
    return common.reduce((a, c) => a + spanDays(c), 0)
  }
  // Ganz selbstgenutzt im Zeitraum: Nur dann wird der Rest des Hauptzählers Eigenanteil (#116).
  const wholeSelf = (u: { id: string }): boolean => usageIn(u).self >= diy
  const unitById = unitsById(periodUnits)
  // **Zimmer einer Wohnung (#573).** Je Wohnung mit Zimmern ihre Zimmer (mit den Kennzeichen dieses Zeitraums) und je
  // Zimmer seine Wohnung; ohne `parentUnitId` beide leer, und keine Formel unten ändert eine Zahl.
  const roomsOfFlat = new Map<string, SnapshotUnit[]>()
  for (const [flatId, rooms] of snapshot.rooms?.roomsOf ?? []) roomsOfFlat.set(flatId, rooms.flatMap((r) => unitById.get(r.id) ?? []))
  const flatIdOfRoom = new Map<string, string>([...roomsOfFlat].flatMap(([flatId, rooms]) => rooms.map((r): [string, string] => [r.id, flatId])))
  // Gewicht im Einheiten-Schlüssel: eine Wohnung mit Zimmern zählt als eine Einheit, ein Zimmer mit seinem Anteil an der
  // eingetragenen Fläche der Zimmer seiner Wohnung (alle 0: zu gleichen Teilen); jede andere Einheit mit 1.
  const unitWeight = (u: { id: string }): number => {
    const flatId = flatIdOfRoom.get(u.id)
    const rooms = flatId === undefined ? undefined : roomsOfFlat.get(flatId)
    if (!rooms || rooms.length === 0) return 1
    const raw = (id: string) => Math.max(0, snapshot.rooms?.rawArea.get(id) ?? 0)
    const sum = rooms.reduce((a, r) => a + raw(r.id), 0)
    return sum > 0 ? raw(u.id) / sum : 1 / rooms.length
  }
  // Selbstgenutzte Wohnungen (`selfUsed`) haben kein Mietverhältnis, bilden aber die
  // Verteilbasis mit: Kosten einer Rechnung über das ganze Haus dürfen nur anteilig auf die
  // Mieter umgelegt werden, der auf die selbstgenutzte Wohnung entfallende Teil bleibt beim
  // Vermieter (Eigenanteil) - wie bei Leerstand. Wohnungen ohne beide Kennzeichen gehören
  // nicht zur Abrechnungseinheit und bleiben ganz außen vor.
  // `participates` hat Vorrang: eine vermietete Wohnung ist nie Eigennutzung, auch wenn ein
  // von Hand bearbeiteter Datenbestand beide Kennzeichen trägt (siehe usageOf in types.ts).
  // Mit Nutzungswechsel (#259): selbstgenutzt an mindestens einem Tag bzw. an einem Tag in der Abrechnungseinheit,
  // gewichtet mit dem Anteil dieser Tage.
  const selfUnits = periodUnits.filter((u) => usageIn(u).self > 0)
  const basisUnits = periodUnits.filter((u) => usageIn(u).rented + usageIn(u).self > 0)
  const basisArea = basisUnits.reduce((a, u) => a + (u.areaM2 || 0) * inShare(u), 0)
  const selfArea = selfUnits.reduce((a, u) => a + (u.areaM2 || 0) * selfShare(u), 0)
  // Die Tage der Eigennutzung einer Einheit aus `selfUnits`; ohne Wechsel der ganze Zeitraum.
  const selfDaysOf = (u: { id: string }): number => (usageIn(u).phased ? usageIn(u).self : diy)
  const kindOn = (u: SnapshotUnit, day: string): UnitKind | null => kindAt(u, day, snapshot.rooms?.flatOf.get(u.id))
  return {
    all: periodUnits, byId: unitById, usageIn, share: { in: inShare, self: selfShare, outside: outsideShare },
    basis: basisUnits, self: selfUnits, basisArea, selfArea, dwellers: dwellerUnits, selfDays: selfDaysOf, wholeSelf, daysAllSelf, kindOn,
    rooms: { ofFlat: roomsOfFlat, flatIdOf: flatIdOfRoom, weight: unitWeight },
  }
}

// ---------- Mietverhältnisse im Zeitraum ----------

// Mietverhältnis, ergänzt um die im Jahr belegten Tage und die zugehörige Wohnung: das
// Ergebnis der Vorbereitung unten, sobald Mietverhältnisse ohne (mehr) vorhandene Wohnung
// herausgefiltert sind.
export type TenancyWithUnit = SnapshotTenancy & { days: number, unit: SnapshotUnit }
// `days`: Tage in einer Zeit ohne Vermietung; `later`: Tage in einem späteren vermieteten Abschnitt, den das
// Mietverhältnis über einen Wechsel hinweg erreicht (Durchsicht, Befund 2).
export type UsageConflict = { t: TenancyWithUnit, days: number, later: number }

export type ContextTenancies = {
  // Jedes Mietverhältnis mit einem Tag im Zeitraum, dessen Einheit es gibt.
  readonly inPeriod: TenancyWithUnit[]
  // Für die Kosten: nur in der vermieteten Zeit der Einheit, bei einem Wechsel auf den ersten vermieteten Abschnitt beschnitten.
  readonly cost: TenancyWithUnit[]
  readonly costIds: Set<string>
  // Für Abrechnung und Vorauszahlungen: dieselben Mietverhältnisse wie `cost`, aber ganz (gezahlt hat der Mieter).
  readonly part: TenancyWithUnit[]
  readonly conflicts: UsageConflict[]
  // Überschneidungen zweier Mietverhältnisse derselben Einheit (#204), in der Reihenfolge der Meldung. `from`/`to`: die
  // gemeinsame Zeit, `inYear`: ihr Teil im Zeitraum.
  readonly overlaps: TenancyOverlapIn[]
}
export type TenancyOverlapIn = { from: string, to: string | null, first: TenancyWithUnit, second: TenancyWithUnit, inYear: { from: string, to: string } }

// Die Tage eines Mietverhältnisses in einer Spanne: die eine Frage „besteht es im Zeitraum“, auch für Mietkonto und Steuer.
export const tenancyDaysIn = (t: { start: string, end: string | null }, within: Span): number => daysWithin(tenancySpan(t), within)

// Die Grenzen eines Mietverhältnisses in einem Zeitraum: der spätere Beginn, das frühere Ende; ein offenes Ende reicht bis
// zum Ende des Zeitraums. **Auch ohne gemeinsamen Tag**: Dann liegt das Ende vor dem Beginn, und die Spanne hat keinen
// Tag (Abrechnung nur über Heizkosten nach dem Auszug; `consumptionInPeriod` ergibt dafür 0). Wer wissen muss, ob es
// einen Tag gibt, nimmt `clip` aus shared/time.
export const boundsIn = (t: { start: string, end: string | null }, within: Span): Span =>
  ({ from: t.start > within.from ? t.start : within.from, to: t.end && t.end < within.to ? t.end : within.to })

function buildTenancies(period: BillingPeriod, units: ContextUnits, occupancy: Occupancy<SnapshotTenancy>): ContextTenancies {
  // Je Aufenthalt der Belegung ein Mietverhältnis mit seinen Tagen und seiner Einheit, in der Reihenfolge des Bestands.
  // Bewusst mit flatMap statt map().filter(): Erst so prüft der Übersetzer mit, dass jedes übriggebliebene Mietverhältnis
  // wirklich eine Wohnung hat (`t.unit` unten); eine gelöschte Wohnung hinterlässt keinen Aufenthalt.
  const staying = occupancy.stays.flatMap((stay) => {
    const unit = units.byId.get(stay.tenancy.unitId)
    return unit ? [{ stay, t: { ...stay.tenancy, days: spanDays(stay.own), unit } }] : []
  })
  // **Für die Kosten zählt ein Mietverhältnis nur in der vermieteten Zeit seiner Wohnung (#259).** Das ist die
  // bisherige Regel, verallgemeinert: Ein Mietverhältnis in einer selbstgenutzten oder ausgenommenen Wohnung
  // bekam nie einen Kostenanteil. Bei einem Wechsel im Zeitraum wird es auf seine Kostentage beschnitten (der erste
  // vermietete Abschnitt, `Stay.cost` der Belegung); die übrigen Tage bleiben beim Vermieter, nie bei anderen Mietern, und
  // `usage.tenancy-conflict` nennt sie. Abrechnung und Vorauszahlungen bleiben am ganzen Mietverhältnis
  // (`part`), denn gezahlt hat der Mieter. Ohne Wechsel ist beides dasselbe Objekt.
  const usageConflicts: UsageConflict[] = []
  const costTenancies: TenancyWithUnit[] = staying.flatMap(({ stay, t }) => {
    const { cost } = stay
    if (!units.usageIn(t.unit).phased) return cost ? [t] : []
    const days = cost ? spanDays(cost) : 0
    // Konflikte führt der Kontext nur bei einem Wechsel im Zeitraum; ohne Wechsel meldet die Abrechnung über `unrented`.
    const conflict = conflictOf(stay)
    if (t.days > days) usageConflicts.push({ t, days: conflict.notRented, later: conflict.later })
    if (!cost) return []
    // Einzug und Auszug bleiben, wie sie erfasst sind, wo die Kostentage sie nicht beschneiden. Verglichen wird mit den
    // erfassten Tagen (`boundsIn`), nicht mit den gelesenen: Ein Tag, den es nicht gibt (30.02.), ist erfasst etwas anderes
    // als der Tag, als den die Zeitlogik ihn liest (02.03.), und dann gilt der gelesene.
    const recorded = boundsIn(t, period)
    return [{ ...t, start: cost.from > recorded.from ? cost.from : t.start, end: cost.to < recorded.to ? cost.to : t.end, days }]
  })
  const tenancies = staying.map(({ t }) => t)
  const costIds = new Set(costTenancies.map((t) => t.id))
  // Die Überschneidungen der Belegung, mit den Mietverhältnissen des Kontexts (samt Tagen und Einheit) statt denen des Bestands.
  const inContext = new Map(staying.map(({ stay, t }) => [stay.tenancy, t]))
  const overlaps = occupancy.overlaps.flatMap((o): TenancyOverlapIn[] => {
    const first = inContext.get(o.first)
    const second = inContext.get(o.second)
    return first && second ? [{ from: o.from, to: o.to, first, second, inYear: { from: o.span.from, to: o.span.to } }] : []
  })
  return { inPeriod: tenancies, cost: costTenancies, costIds, part: tenancies.filter((t) => costIds.has(t.id)), conflicts: usageConflicts, overlaps }
}

// ---------- Personentage und Leerstand ----------

// **Bewohnt, Wohnung, Garage: eine Regel, wer in einer Einheit mit wie vielen Personen wohnt.** Gefragt werden die eigenen
// Personen bei Eigennutzung und die Personentage der Mietverhältnisse der Einheit: mit Nutzungswechsel im Zeitraum die mit
// Kostentagen (in ihren Kostentagen), ohne Wechsel alle im Zeitraum.
function residenceRules(period: BillingPeriod, units: ContextUnits, tenancies: ContextTenancies): { isDwelling: (u: SnapshotUnit) => boolean, presumedGarage: (u: SnapshotUnit) => boolean } {
  const yFrom = period.from
  const yTo = period.to
  const tenantsOf = (u: SnapshotUnit): TenancyWithUnit[] => (units.usageIn(u).phased ? tenancies.cost : tenancies.inPeriod).filter((t) => t.unitId === u.id)
  const withPersons = (t: TenancyWithUnit): boolean => personDaysInPeriod(t, yFrom, yTo) > 0
  // Wohnung ist, was Fläche hat oder im Jahr bewohnt ist; eine Einheit ohne Fläche und ohne
  // Bewohner (Garage, Stellplatz) ist keine. Eine Regel für zwei Fragen: ob das Gebäude unter § 2
  // HeizkostenV fällt und ob eine leere Einheit beim Personenschlüssel Leerstand ist (#177).
  const inhabited = (u: SnapshotUnit) => units.usageIn(u).phased
    ? (units.usageIn(u).self > 0 && selfPersonsOf(u) > 0) || tenantsOf(u).some(withPersons)
    : u.selfUsed && !u.participates
    ? selfPersonsOf(u) > 0
    : tenantsOf(u).some(withPersons)
  const isDwelling = (u: SnapshotUnit) => u.areaM2 > 0 || inhabited(u)
  // Garage-artig (#135): keine Fläche, und im Jahr ausdrücklich mit 0 Personen genutzt, also
  // mindestens ein Mietverhältnis und keines mit Personen (bei Eigennutzung ausdrücklich 0 eigene
  // Personen). Dann ist eine 0 eine Angabe (Garage, Stellplatz, Lager) und keine vergessene Zahl.
  // **Leerstand zählt nicht dazu**: Ohne Mietverhältnis lässt sich eine Garage von einer Wohnung mit
  // vergessener Fläche nicht unterscheiden, und im zweiten Fall wanderte der Anteil des Leerstands
  // still zu den Mietern. Eine leere Garage warnt dann eben; das ist der billigere Irrtum.
  // „Ausdrücklich 0“ heißt bei den eigenen Personen die eingetragene 0; keine Angabe ist keine Garage, aber auch nicht bewohnt.
  const presumedGarage = (u: SnapshotUnit): boolean => {
    if (u.areaM2 > 0) return false
    // Mit Wechsel im Zeitraum (#259): eigene Personen ausdrücklich 0 und die vermietete Zeit ohne Personen.
    if (units.usageIn(u).phased) {
      if (units.usageIn(u).self > 0 && u.selfPersons !== 0) return false
      return (units.usageIn(u).self > 0 || tenantsOf(u).length > 0) && !tenantsOf(u).some(withPersons)
    }
    if (u.selfUsed) return u.selfPersons === 0
    return tenantsOf(u).length > 0 && !tenantsOf(u).some(withPersons)
  }
  return { isDwelling, presumedGarage }
}

// **Leerstand beim Personenschlüssel (#177).** Eine leere Wohnung hat keine Personentage und fiel
// deshalb aus der Verteilbasis: Ihr Anteil ging still an die übrigen Mieter, während Fläche und
// Einheiten ihn beim Vermieter ließen. Den Leerstand trägt der Vermieter (BGH, Urteil vom
// 31.05.2006, VIII ZR 159/05, dort am Flächenschlüssel entschieden; zum Personenschlüssel die
// fiktive Person nach BGH VIII ZR 180/12, siehe `practice.vacancy-persons` im Rechtsregister).
// Deshalb zählt jede vermietete Wohnung der Verteilbasis für jeden Tag ohne Mietverhältnis mit
// `vacancyPersons(u)` Personen; kein Mietverhältnis bekommt diese Tage, ihr Anteil bleibt also
// als `vacancy` beim Vermieter. Auch der Leerstand zwischen zwei Mietern zählt.
// Ausgenommen sind die selbstgenutzten Wohnungen (die zählen mit ihren eigenen Personen) und
// alles, was keine Wohnung ist (`isDwelling`, dieselbe Regel wie bei § 2 HeizkostenV): Eine
// Einheit ohne Fläche und ohne Bewohner, leer oder mit 0 Personen vermietet (Garage, Stellplatz,
// #135), bekäme sonst eine fiktive Person, und eine Tiefgarage mit vier leeren Stellplätzen
// verschöbe dem Vermieter einen großen Teil der Müllabfuhr. Eine ganz leere Einheit mit 0 m² meldet
// dafür `basis.vacancy-no-area`, denn sie kann auch eine Wohnung mit vergessener Fläche sein. Eine
// leere Garage **mit** eingetragener Fläche ist nach dieser Regel eine Wohnung und zählt weiter als
// Leerstand; wer das nicht will, nimmt sie aus der Abrechnungseinheit oder aus den Teilnehmern.
// Die Zahl je Wohnung kommt aus dieser einen Funktion: Wer später etwa die durchschnittliche
// Belegung des Hauses ansetzen will, rechnet sie hier aus (ohne die Leerstände selbst). Der Wert
// steht im Rechtsregister (`practice.vacancy-persons`) und wird nur bei Leerstand abgefragt. Auch die Aufteilung des
// Zählers einer Wohnung auf ihre Zimmer nach Personen fragt hier.
const vacancyPersonsRule = (period: BillingPeriod, lawLog: LawLog) => (_u: SnapshotUnit): number => law(practiceVacancyPersons, { period: { from: period.from, to: period.to } }, lawLog)

function personDaysOf(period: BillingPeriod, units: ContextUnits, tenancies: ContextTenancies, occupancy: Occupancy, isDwelling: (u: SnapshotUnit) => boolean, vacancyPersons: (u: SnapshotUnit) => number): PersonDays {
  const yFrom = period.from
  const yTo = period.to
  // Personentage der selbstgenutzten Wohnungen: in der Zeit der Eigennutzung (#259, ohne Wechsel der ganze
  // Zeitraum) mit der hinterlegten Personenzahl
  const selfPersonDays = units.self.reduce((a, u) => a + selfPersonsOf(u) * units.selfDays(u), 0)
  const vacancies: Vacancy[] = units.basis.flatMap((u) => {
    if (!u.participates || !isDwelling(u)) return []
    // Leerstand sind die vermieteten Tage, an denen kein Mietverhältnis hält; Zeiten der Eigennutzung oder außerhalb
    // nicht (#259). Aus der Belegung, wie die leeren Tage der Besitzzeit.
    const held = occupancy.byUnit.get(u.id)
    const days = held ? daysOf(held.vacant) : 0
    if (days <= 0) return []
    const persons = vacancyPersons(u)
    return persons > 0 ? [{ unit: u, days, persons, personDays: days * persons }] : []
  })
  const vacancyPersonDays = vacancies.reduce((a, v) => a + v.personDays, 0)
  // Personentage der Bewohner, ohne Leerstand: Fehlen sie bei vorhandenen Mietverhältnissen ganz,
  // ist das ein Datenmangel und keine Verteilung an den Leerstand (siehe `item.no-basis`).
  const occupantPersonDays =
    tenancies.cost.reduce((a, t) => a + personDaysInPeriod(t, yFrom, yTo), 0) + selfPersonDays
  return { self: selfPersonDays, occupant: occupantPersonDays, vacancy: vacancyPersonDays, basis: occupantPersonDays + vacancyPersonDays, vacancies }
}

// **Die Tage, an denen beim Personenschlüssel jemand Personen trägt (#1421).** Der Schlüssel teilt nach Personentagen über den
// ganzen Zeitraum, ohne Abschnitte (Entwurf zum Nutzungswechsel). An einem Tag, an dem keine Einheit der Position Personen
// trägt, gibt es aber niemanden, dem dieser Tag zuzurechnen wäre: Sein Teil des Betrags bleibt beim Vermieter, wie bei Fläche
// und Einheiten ein Abschnitt, in dem keine Einheit etwas wiegt (#1406). Personen trägt an einem Tag (`carrying`):
//   - ein Mietverhältnis mit Kostentag und mindestens einer Person;
//   - eine leere Wohnung in ihrer vermieteten Zeit (Leerstand mit `vacancyPersons`, #177); eine leere Einheit, die keine
//     Wohnung ist (Garage ohne Fläche), trägt nichts;
//   - eine selbstgenutzte Einheit mit eingetragener Personenzahl.
// `selfOnly`: die Tage, an denen niemand Personen trägt, aber eine selbstgenutzte Einheit ohne Personenzahl in der Basis steht.
// Ihr Teil ist **Eigenanteil**, nicht Leerstand (in der Anlage V wäre er sonst abziehbar), bei mehreren solchen Einheiten am
// selben Tag zu gleichen Teilen (`unitIds`). Trägt an dem Tag sonst jemand Personen, bleibt es bei der bisherigen Rechnung und
// beim Hinweis `basis.self-no-persons`: Die Mieter tragen dann den Anteil der Einheit ohne Personenzahl mit.
// Alle übrigen Tage sind Tage ohne Einheit; ihr Teil steht unter „Leerstand“.
// `only`: die Einheiten der Basis der Position (Teilnehmerliste, Seite beim Vorwegabzug); `null` heißt alle.
// Eine Stelle für die Abrechnung (`keyRaws`) und die Besitzzeit (`keyUsageOf`).
export type PersonDayCover = { carrying: Spans, selfOnly: { span: Span, unitIds: string[] }[] }
// `without`: dasselbe, als bestünde ein Mietverhältnis in einer Spanne nicht (für den Mehrbetrag einer Überschneidung: Die
// Wohnung bleibt dort bewohnt, vom anderen Mietverhältnis).
export function personDaySpans(ctx: SettlementContext, only: ReadonlySet<string> | null, without?: { tenancyId: string, span: Span }): PersonDayCover {
  const takes = (unitId: string): boolean => only === null || only.has(unitId)
  // **Wer eine Einheit an welchem Tag hält, sagt die Belegung** (kernel/occupancy.ts): Kostentage der Mietverhältnisse,
  // Leerstand, Eigennutzung. Hier kommt nur dazu, was der Personenschlüssel braucht: die Personenzahl am Tag und ob eine
  // leere Einheit als Wohnung zählt (`persons().vacancies`).
  const held = (unitId: string) => ctx.occupancy.byUnit.get(unitId)
  const found: Span[] = []
  const selfSpans = (u: SnapshotUnit): readonly Span[] => held(u.id)?.self ?? []
  const silent = ctx.units.self.filter((u) => takes(u.id) && !(selfPersonsOf(u) > 0))
  for (const u of ctx.units.self) if (takes(u.id) && selfPersonsOf(u) > 0) found.push(...selfSpans(u))
  // Nur Mietverhältnisse, die für die Kosten zählen (`tenancies.costIds`): in einer Einheit, die es gibt.
  for (const stay of ctx.occupancy.stays) {
    if (stay.cost === null || !takes(stay.tenancy.unitId) || !ctx.tenancies.costIds.has(stay.tenancy.id)) continue
    const h = personHistoryOf(stay.tenancy)
    const first = h[0]
    if (first === undefined) continue
    const carried = where(timeline(stay.cost, first.persons, h.slice(1).map((x) => ({ from: x.from, value: x.persons }))), (persons) => persons > 0)
    found.push(...(without && without.tenancyId === stay.tenancy.id ? minus(carried, without.span) : carried))
  }
  for (const v of ctx.persons().vacancies) if (takes(v.unit.id)) found.push(...(held(v.unit.id)?.vacant ?? []))
  const carrying = union(found)
  // Die Tage nur mit Eigennutzung ohne Personenzahl, an jeder Grenze einer solchen Eigennutzung geschnitten, damit je Stück
  // feststeht, welche Einheiten es sind.
  const open = minus(union(silent.flatMap(selfSpans)), carrying)
  const starts = [...new Set(silent.flatMap((u) => selfSpans(u).flatMap((x) => [x.from, dayAfter(x.to)])))].sort(compareText)
  const selfOnly = open.flatMap((piece) => {
    const edges = [piece.from, ...starts.filter((d) => d > piece.from && d <= piece.to)]
    return edges.map((from, i): Span => ({ from, to: i + 1 < edges.length ? dayBefore(edges[i + 1] ?? from) : piece.to }))
      .map((span) => ({ span, unitIds: silent.filter((u) => selfSpans(u).some((x) => x.from <= span.from && span.to <= x.to)).map((u) => u.id) }))
  })
  return { carrying, selfOnly }
}

// ---------- Zähler und Verbrauch ----------

function buildMeters(snapshot: Snapshot, period: BillingPeriod, diy: number, units: ContextUnits, tenancies: ContextTenancies, occupancy: Occupancy): ContextMeters {
  const yFrom = period.from
  const yTo = period.to
  const { usageIn, wholeSelf, daysAllSelf } = units
  const { ofFlat: roomsOfFlat, flatIdOf: flatIdOfRoom } = units.rooms
  // Verbrauch je Zählertyp vorbereiten (nur Wohnungszähler bilden die Verteilbasis)
  // Alle Ablesungen, nicht nur die des Jahres: Der Anfangsstand steht im Vorjahr (siehe
  // snapshot.ts). `consumptionInPeriod` schneidet den Zeitraum tagesanteilig heraus.
  const allMeters = snapshot.meters
  const allReadings = snapshot.readings
  // Bewohnt im Jahr: selbstgenutzt oder mit einem Mietverhältnis. Nur bei ihnen fehlt ein
  // Zähler wirklich; eine leere Wohnung oder eine unvermietete Garage verbraucht nichts (#116).
  const occupied = new Set([...units.all.filter((u) => u.selfUsed).map((u) => u.id), ...tenancies.inPeriod.map((t) => t.unitId)])
  const readingsOf = readingsByMeter(allReadings)
  const anyEstimated = allReadings.some((r) => r.estimated === true)
  const mainMeterIds = (type: MeterType): string[] => allMeters.filter((m) => m.type === type && m.unitId === null && m.scope !== 'common' && (m.heatingPlantId ?? null) === null).map((m) => m.id)
  // Wie viele Tage des Zeitraums ein Zähler der Einheit abdecken muss: die Tage, an denen dort jemand wohnt. Das sind die Tage
  // der Eigennutzung und die ihrer Mietverhältnisse, **jeder Tag einmal** (#1408, `livedSpans` der Belegung): Überschneiden sich zwei
  // Mietverhältnisse, ist die Wohnung in dieser Zeit nicht doppelt bewohnt. **Gefragt ist, wer wohnt, nicht wer Kosten trägt:**
  // Der Hauptzähler misst auch eine Wohnung außerhalb der Abrechnungseinheit, und ein Mieter verbraucht dort Wasser, ob sein
  // Mietverhältnis für diese Tage einen Kostenanteil bekommt oder nicht; gleich, ob die Wohnung ganz oder erst ab einem Tag im
  // Zeitraum außerhalb ist.
  // Ohne Wechsel im Zeitraum sagt das Kennzeichen der Einheit selbst, ob sie selbstgenutzt ist (dann jeder Tag), und sonst
  // zählen nur ihre Mietverhältnisse: so auch, wenn zwei Einheiten eines krummen Bestands dieselbe Kennung tragen und die
  // Belegung nur die Nutzung der späteren kennt.
  const neededDays = (u: SnapshotUnit) => {
    if (!usageIn(u).phased && u.selfUsed) return diy
    const held = occupancy.byUnit.get(u.id)
    if (!held) return 0
    return daysOf(usageIn(u).phased ? livedSpans(held) : tenantSpans(held))
  }
  // `only`: die Teilnehmer einer Position (#94); ohne sie alle Wohnungszähler wie bisher.
  // `basisOnes`: die Wohnungen der Verteilbasis.
  // Zähler der Heizanlage selbst (Gaszähler, Wärmezähler am Speicher; Heizung PR 4) haben keine
  // Wohnung, sind aber kein Hauptzähler des Hauses: Sie messen, was die Anlage bezieht oder erzeugt,
  // nicht, was die Wohnungen zusammen verbraucht haben. Als Hauptzähler gelesen, machte ein
  // Wärmezähler am Speicher aus jeder Wohnung ohne Wärmezähler einen Rest nach #116.
  // Ein Zähler für einen Teil des Hauses (`scope: 'common'`, #98: der Zähler der eigenen Wohnung,
  // der Allgemeinstrom) misst nicht das ganze Haus und ist deshalb nie Hauptzähler; als solcher
  // gelesen, machte er aus jeder Wohnung ohne Zähler einen falschen Rest. Er wirkt nur dort, wo eine
  // Position ihn ausdrücklich als Bezugszähler nennt.
  const houseMeters = allMeters.filter(isHouseMeter)
  const consumptionFor = (selfOnes: SnapshotUnit[], only: Set<string> | null, basisOnes: SnapshotUnit[]): ConsumptionByType => {
    const byType: ConsumptionByType = {}
    // Der Zähler einer Wohnung mit Zimmern (#573) gehört zur Position, sobald eines ihrer Zimmer teilnimmt.
    const unitMeters = allMeters.filter((m) => m.unitId && (only === null || only.has(m.unitId) || (roomsOfFlat.get(m.unitId) ?? []).some((r) => only.has(r.id))))
    // Hauptzähler: Zähler ohne Wohnung. Er misst das ganze Haus und taugt deshalb nicht als
    // Basis einer Position, die nur für einen Teil der Wohnungen gilt.
    const mainMeters = only === null ? houseMeters : []
    const selfIds = new Set(selfOnes.map((u) => u.id))
    // Ein Warmwasserzähler bringt auch den Kaltwasser-Schlüssel mit (siehe `measuresType`).
    const meterTypes = [...new Set(unitMeters.flatMap((m): string[] => (m.type === 'warmwasser' ? ['warmwasser', 'kaltwasser'] : [m.type])))]
    for (const type of meterTypes) {
      const meters = unitMeters.filter((m) => measuresType(type, m)) as (SnapshotMeter & { unitId: string })[]
      const mainOfType = mainMeters.filter((m) => m.type === type)
      // **Eine gemeinsame Einheit (#342).** Haben alle Zähler samt Hauptzähler dieselbe, bleibt es bei ihr und
      // keine Zahl ändert sich; sonst wird in die Grundeinheit der Sparte umgerechnet (MWh in kWh, l in m³), wenn
      // jede Einheit bekannt ist. Gefragt werden nur Zähler, die im Jahr Verbrauch beitragen (Durchsicht M1b).
      const scale = keyScale([...meters, ...mainOfType], readingsOf, yFrom, yTo)
      const scaleOf = scale.factorOf
      const use = (m: SnapshotMeter, from: string, to: string): number => consumptionInPeriod(readingsOf(m.id), from, to) * scaleOf(m.id)
      // Verbrauch je Wohnung, für den Eigenanteil; beim Kaltwasser samt Warmwasser.
      const usage = new Map<string, number>()
      // Wohnungen mit einem abgelesenen Zähler genau dieses Typs und ihre Zimmer (`measuredUnitIds`, #116, G-B8, #573), je mit dem
      // Verbrauch ihrer eigenen Zähler; ein Zimmer unter dem Zähler seiner Wohnung steht mit 0 da, geteilt wird erst in der
      // Position (`splitFlat`).
      const perUnit = new Map<string, number>([...measuredUnitIds(meters, type, yFrom, yTo, readingsOf, roomsOfFlat)].map((id) => [id, 0]))
      let basis = 0
      for (const m of meters) {
        const readings = readingsOf(m.id)
        const c = use(m, yFrom, yTo)
        basis += c
        // Ein angelegter, aber im Jahr nie abgelesener Zähler ist kein Zähler: Sonst gälte die
        // Wohnung als gemessen, und der Fehler aus #116 käme ohne Warnung zurück.
        if (coveredDays(readings, yFrom, yTo) > 0) {
          usage.set(m.unitId, (usage.get(m.unitId) || 0) + c)
          if (m.type === type) perUnit.set(m.unitId, (perUnit.get(m.unitId) || 0) + c)
        }
      }
      // Die Zähler, die den Verbrauch einer Einheit messen: ihre eigenen, beim Zimmer ohne eigenen der Zähler der Wohnung.
      const metersOfType = (unitId: string) => {
        const own = meters.filter((m) => m.unitId === unitId && m.type === type)
        const flatId = flatIdOfRoom.get(unitId)
        return own.length === 0 && flatId !== undefined ? meters.filter((m) => m.unitId === flatId && m.type === type) : own
      }
      // Ein Zählerstand belegt Verbrauch innerhalb der abgerechneten Menge und zählt deshalb
      // unabhängig vom Beteiligungs-Kennzeichen in die Basis; der Anteil nicht vermieteter
      // Wohnungen fällt damit ohnehin dem Vermieter zu.
      // Mit Wechsel im Zeitraum (#259) zählt nur, was die Zähler in den Tagen der Eigennutzung messen, und was sie
      // in den Tagen außerhalb messen, geht wie bei einer ausgenommenen Einheit an den Vermieter.
      const spanUse = (u: SnapshotUnit, k: UnitUsage): number => meters
        .filter((m) => m.unitId === u.id && coveredDays(readingsOf(m.id), yFrom, yTo) > 0)
        .reduce((a, m) => a + usageIn(u).spans.filter((x) => x.usage === k).reduce((b, x) => b + use(m, x.from, x.to), 0), 0)
      let selfConsumption = selfOnes.reduce((a, u) => a + (usageIn(u).phased ? spanUse(u, 'eigen') : usage.get(u.id) || 0), 0)
      const outsidePhased = basisOnes.filter((u) => usageIn(u).phased).reduce((a, u) => a + spanUse(u, 'ausgenommen'), 0)
      // **Vorwegabzug über den Hauptzähler (#116).** Hat jede bewohnte Einheit einen Zähler,
      // bleibt es bei ihrem Verhältnis, und die Messdifferenz zum Hauptzähler geht darin auf,
      // wie bisher. Fehlt einer der Zähler, ist ihr Verbrauch der Rest des Hauptzählers, und die
      // Basis ist der Hauptzähler; sonst zahlten die gemessenen Wohnungen ihren Verbrauch mit.
      // Gefragt wird ohne Teilnehmer jede Einheit des Objekts, auch außerhalb der
      // Abrechnungseinheit, denn der Hauptzähler misst sie alle.
      const candidates = only === null ? snapshot.units : basisOnes
      // Ohne Anschluss für diesen Typ (#117) fehlt auch kein Zähler, etwa bei einer Garage ohne Wasser.
      const unmetered = candidates.filter((u) => occupied.has(u.id) && !perUnit.has(u.id) && !(u.noConnection ?? []).includes(type as MeterType))
      // Gemessen, aber lückenhaft: Der Verbrauch der Lücke steckt dann im Rest des Hauptzählers.
      const partial = candidates.flatMap((u) => {
        if (!occupied.has(u.id) || !perUnit.has(u.id)) return []
        const covered = unitCoveredDays(metersOfType(u.id).map((m) => readingsOf(m.id)), yFrom, yTo)
        const needed = neededDays(u)
        return covered < needed ? [{ unit: u, covered, needed }] : []
      })
      const main = mainOfType.reduce((a, m) => a + use(m, yFrom, yTo), 0)
      // Nur ein Hauptzähler über das ganze Jahr taugt als Basis. Der Versorger liest selten zum
      // 31.12. ab, und ein Teiljahr gegen ganzjährige Wohnungszähler verschöbe die Anteile.
      const mainShort = mainOfType
        .map((m) => ({ meterId: m.id, days: coveredDays(readingsOf(m.id), yFrom, yTo) }))
        .find((c) => c.days < diy) ?? null
      let mainBasis: number | null = null
      let mainPartial: ConsumptionByTypeEntry['mainPartial'] = null
      let mainBelowUnits: ConsumptionByTypeEntry['mainBelowUnits'] = null
      let mainGap: ConsumptionByTypeEntry['mainGap'] = null
      let mainShared: ConsumptionByTypeEntry['mainShared'] = null
      let mainSelfByDays = false
      let mainRest: number | null = null
      let mainRestSelf = 0
      if (mainOfType.length > 0 && unmetered.length > 0) {
        // **Über die Restverteilung (#98, Entwurf „Bestehende Logik“)** mit festem Ziel: Rest beim Vermieter bzw.
        // Eigenanteil, Zahl für Zahl wie vorher (`asMainMeterRest`). Hinter dem Hauptzähler hängen alle Wohnungszähler
        // dieser Sparte, in derselben Reihenfolge wie `basis` oben, damit die Summe dieselbe Gleitkommazahl ist; die
        // Gruppe sind die Einheiten ohne Zähler. Einen Fehler gibt es so nicht: Beim Ziel Eigenanteil prüft der Plan
        // keine Gruppe, Zwischenzähler gibt es keine, und der Rückfall gilt auch mit Einheiten ohne Zähler.
        const plan = planMeterRest({
          reference: mainShort ? null : main,
          behind: meters.map((m) => ({ unitId: m.unitId, inGroup: false, inBasis: true, value: use(m, yFrom, yTo) })),
          subs: [],
          group: unmetered.map((u) => ({ unitId: u.id, measured: false, occupied: true })),
          unmeteredOutside: [],
          key: 'selfUse',
          asMainMeterRest: true,
        })
        // Unerreichbar (siehe oben); käme es doch, verteilte #116 sonst still nach den Wohnungszählern ohne Hinweis.
        if (plan.kind === 'error') throw new Error(`Rest des Hauptzählers (#116): unerwarteter Fehler ${plan.code} (${plan.reason}) im Plan`)
        if (plan.kind === 'fallback' && plan.reason === 'main-partial') {
          mainPartial = mainShort
        } else if (plan.kind === 'fallback') {
          mainBelowUnits = { main, units: basis }
        } else if (plan.kind === 'plan' && main > 0) {
          mainBasis = main
          // Der Rest gehört zu den Einheiten ohne Zähler. Sind das nur selbstgenutzte, ist er ihr
          // Eigenanteil. Ist eine andere dabei, lässt er sich nicht aufteilen und bleibt beim
          // Vermieter, ohne Eigenanteil zu sein; das sagt eine Warnung. Die Regel steht in `selfRestShare`,
          // dieselbe wie beim Ziel Eigenanteil eines Bezugszählers.
          // Durchsicht S2 und Nachprüfung S-b (#259): Mit Nutzungswechsel gilt der Rest je Tag: Sind an dem Tag alle
          // Einheiten ohne Zähler selbstgenutzt, ist sein Anteil Eigenanteil, sonst bleibt er beim Vermieter (eine Einheit
          // außerhalb ist dabei nie selbstgenutzt, ihr Verbrauch gehört nicht in den Eigenanteil, #116). Nach Tagen
          // geteilt, also unter der Annahme gleichmäßigen Verbrauchs; das ist eine Auslegung.
          const own = selfRestShare({
            unmeasured: unmetered.map((u) => ({ unitId: u.id, selfUsed: selfIds.has(u.id), wholeSelf: wholeSelf(u) })),
            partial: partial.length,
            daysAllSelf: unmetered.every((u) => selfIds.has(u.id)) ? daysAllSelf(unmetered) : 0,
            days: diy,
          })
          if (own.share > 0) selfConsumption += plan.rest * own.share
          mainSelfByDays = own.notice === 'days'
          mainRest = plan.rest
          mainRestSelf = own.share > 0 ? plan.rest * own.share : 0
          basis = main
        }
      } else if (mainOfType.length > 0 && !mainShort && basis - main > READING_ROUNDING * (meters.length + mainOfType.length)) {
        // Durchsicht K3: Ablesungen sind auf drei Nachkommastellen gerundet; ein Überschuss bis zu dieser Rundung je
        // beteiligtem Zähler ist keine falsche Ablesung.
        // Praxistest vor 0.22: Alle bewohnten Einheiten gemessen, und sie zeigen zusammen mehr als der Hauptzähler, der
        // doch alles misst (beim Kaltwasser auch das Wasser des Warmwassers). Das ist keine Messdifferenz, die sich
        // verteilen ließe, sondern meist eine falsche Ablesung; die Zahl bleibt die der Wohnungszähler, wie mit einer
        // Wohnung ohne Zähler (`planMeterRest`, Rest unter 0), und dieselbe Warnung sagt es.
        mainBelowUnits = { main, units: basis }
      } else if (mainOfType.length > 0 && !mainShort && basis < main * 0.8) {
        // Alle bewohnten Einheiten haben Zähler und erfassen doch weit weniger als der
        // Hauptzähler. Typisch, wenn eine Wohnung gar nicht angelegt ist; von einer gewöhnlichen
        // Messdifferenz lässt sich das nicht unterscheiden, also bleibt die Zahl, und es gibt
        // einen Hinweis. Die Grenze von 20 Prozent ist eine Schwelle zum Hinsehen, keine Regel.
        mainGap = { main, units: basis }
      } else if (mainOfType.length > 0 && !mainShort && main - basis > 1e-7) {
        // #761: darunter die gewöhnliche Messdifferenz; sie geht still an die Wohnungen, gesagt wird es jetzt. Die Grenze
        // schließt nur den Rest der Gleitkommarechnung aus (wie `NEGATIVE_NOISE` weiter unten).
        mainShared = { main, units: basis }
      }
      byType[type] = {
        meters, basis, perUnit, selfConsumption, outsidePhased, mainSelfByDays, unmetered, limited: only !== null,
        hasMain: mainOfType.length > 0, main: mainBasis, mainRest, mainRestSelf, mainPartial, mainBelowUnits, mainGap, mainShared, partial,
        scaleOf, unitProblem: scale.problem, unit: scale.problem ? '' : scale.unit,
      }
    }
    return byType
  }
  return { readingsOf, occupied, anyEstimated, house: houseMeters, main: mainMeterIds, neededDays, consumptionFor, byType: consumptionFor(units.self, null, units.basis) }
}
