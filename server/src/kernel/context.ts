// Die Grundlagen einer Abrechnung (Schritt 7 des Umbaus, #1344): Zeitraum, Einheiten, Mietverhältnisse, Personentage und
// Zähler entstehen hier einmal, `computeSettlement` liest daraus. Bindet calc.ts nicht ein.
import { clip as clipSpan, cut as cutSpan, days as spanDays, daysIn as daysWithin, timeline, union, type Span } from '../../../shared/time/span.ts'
import { measure } from '../../../shared/time/measure.ts'
import { tenancySpan } from '../../../shared/monthRate.ts'
import { CALENDAR_RULES, contextOf, periodDays, periodLabel, type PeriodContext } from '../../../shared/period.ts'
import { kindAt } from '../../../shared/unitKind.ts'
import { baseUsage, usageFlags, usageSpans, type UsageSpan } from '../../../shared/unitUsage.ts'
import type { BillingPeriod, PeriodRules, PersonEntry, UnitKind, UnitUsage } from '../../../shared/types.ts'
import { compareText } from '../apportion.ts'
import { costSpan } from '../ownedWindow.ts'
import type { Snapshot, SnapshotHeatingPlant, SnapshotTenancy, SnapshotUnit } from '../snapshot.ts'

// ---------- Belegung und Personen ----------


// Tage im Zeitraum [from, to], an denen mindestens eines der Mietverhältnisse besteht. Überlappen
// sie sich (ein Auszug nach dem nächsten Einzug), zählt jeder Tag nur einmal; die Lücke dazwischen
// ist der Leerstand (#177).
export function occupiedDays(tenancies: { start: string, end: string | null }[], from: string, to: string): number {
  const within = { from, to }
  return measure('days', union(tenancies.flatMap((t) => clipSpan(tenancySpan(t), within) ?? [])))
}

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
// über `vacancyPersons` in computeSettlement.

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
  readonly tenancies: ContextTenancies
}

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

export function buildContext(snapshot: Snapshot): SettlementContext {
  const period = snapshot.period
  const days = periodDays(period)
  const label = periodLabel(period)
  const at = contextOf(period, snapshot.previousPeriod)
  const scope = snapshot.scope?.kind ?? 'all'
  const objectRules = snapshot.objectRules ?? CALENDAR_RULES
  const plants = snapshot.heatingPlants ?? []
  const units = buildUnits(snapshot, period, days)
  const tenancies = buildTenancies(snapshot, period, units)
  return { period, days, label, at, scope, objectRules, plants, units, tenancies }
}

// Einheiten nach ihrer Kennung: die eine Stelle dafür, auch für Mietkonto, Steuer und Kontoauszüge.
export const unitsById = <U extends { id: string }>(units: readonly U[]): Map<string, U> => new Map(units.map((u) => [u.id, u]))

// Werte aus der Datei defensiv behandeln: negative oder unsinnige Personenzahlen dürfen die
// Verteilbasis nicht verkleinern - das würde die Mieteranteile über 100 % treiben.
export const selfPersonsOf = (u: SnapshotUnit): number => Math.max(0, Number(u.selfPersons) || 0)

function buildUnits(snapshot: Snapshot, period: BillingPeriod, diy: number): ContextUnits {
  const yFrom = period.from
  const yTo = period.to
  // **Nutzungswechsel (#259).** Je Einheit die Abschnitte gleicher Nutzung im Zeitraum (shared/unitUsage.ts,
  // die eine Stelle für „Nutzung am Tag t“) und die Tage je Nutzung. `phased`: Die Nutzung wechselt im
  // Zeitraum. Für jede andere Einheit gilt eine Nutzung über den ganzen Zeitraum, und jede Formel unten ergibt
  // für sie wörtlich dieselben Zahlen wie vor #259 (Faktor genau 1 oder 0). Entwurf:
  // docs/superpowers/specs/2026-10-23-nutzungswechsel-design.md
  const usageById = new Map(snapshot.units.map((u): [string, UnitPeriodUsage] => {
    const spans = usageSpans(u, yFrom, yTo)
    const days = (k: UnitUsage) => spans.filter((x) => x.usage === k).reduce((a, x) => a + x.days, 0)
    return [u.id, { spans, phased: spans.length > 1, rented: days('vermietet'), self: days('eigen'), outside: days('ausgenommen') }]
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
}

// Die Tage eines Mietverhältnisses in einer Spanne: die eine Frage „besteht es im Zeitraum“, auch für Mietkonto und Steuer.
export const tenancyDaysIn = (t: { start: string, end: string | null }, within: Span): number => daysWithin(tenancySpan(t), within)

// Die Grenzen eines Mietverhältnisses in einem Zeitraum: der spätere Beginn, das frühere Ende; ein offenes Ende reicht bis
// zum Ende des Zeitraums. **Auch ohne gemeinsamen Tag**: Dann liegt das Ende vor dem Beginn, und die Spanne hat keinen
// Tag (Abrechnung nur über Heizkosten nach dem Auszug; `consumptionInPeriod` ergibt dafür 0). Wer wissen muss, ob es
// einen Tag gibt, nimmt `clip` aus shared/time.
export const boundsIn = (t: { start: string, end: string | null }, within: Span): Span =>
  ({ from: t.start > within.from ? t.start : within.from, to: t.end && t.end < within.to ? t.end : within.to })

function buildTenancies(snapshot: Snapshot, period: BillingPeriod, units: ContextUnits): ContextTenancies {
  const within: Span = { from: period.from, to: period.to }
  // Mietverhältnisse mit Überlappung im Jahr, bewusst mit flatMap statt map().filter(): Erst so
  // prüft der Übersetzer mit, dass jedes übriggebliebene Mietverhältnis wirklich eine Wohnung
  // hat. Weder eine Zusicherung `as TenancyWithUnit[]` noch ein Prädikat
  // `(t): t is TenancyWithUnit` täte das - beide sind bloße Behauptungen über die Bedingung.
  // Fiele das `unit` später aus ihr heraus, übersetzte das weiterhin, und die Engine stürzte
  // ab, sobald eine gelöschte Wohnung ein Mietverhältnis hinterlässt (`t.unit` unten).
  const tenancies: TenancyWithUnit[] = snapshot.tenancies.flatMap((t) => {
    const days = tenancyDaysIn(t, within)
    const unit = units.byId.get(t.unitId)
    return days > 0 && unit ? [{ ...t, days, unit }] : []
  })
  // **Für die Kosten zählt ein Mietverhältnis nur in der vermieteten Zeit seiner Wohnung (#259).** Das ist die
  // bisherige Regel, verallgemeinert: Ein Mietverhältnis in einer selbstgenutzten oder ausgenommenen Wohnung
  // bekam nie einen Kostenanteil. Bei einem Wechsel im Zeitraum wird es auf seinen ersten vermieteten Abschnitt
  // beschnitten (`costTenancies`); die übrigen Tage bleiben beim Vermieter, nie bei anderen Mietern, und
  // `usage.tenancy-conflict` nennt sie. Abrechnung und Vorauszahlungen bleiben am ganzen Mietverhältnis
  // (`partTenancies`), denn gezahlt hat der Mieter. Ohne Wechsel ist beides dasselbe Objekt.
  const usageConflicts: UsageConflict[] = []
  const costTenancies: TenancyWithUnit[] = tenancies.flatMap((t) => {
    const x = units.usageIn(t.unit)
    if (!x.phased) return t.unit.participates ? [t] : []
    const { from, to } = boundsIn(t, period)
    const rented = x.spans.filter((sp) => sp.usage === 'vermietet')
    const pieces = rented.flatMap((sp) => cutSpan(sp, { from, to }) ?? [])
    // Die eine Regel für die Kostentage, auch für die Besitzzeit (ownedWindow.ts, #1390): der erste vermietete Abschnitt.
    const first = costSpan(rented, { from, to })
    const days = first ? daysWithin({ from: first.from, to: first.to }, within) : 0
    const rentedDays = pieces.reduce((a, p) => a + daysWithin({ from: p.from, to: p.to }, within), 0)
    if (t.days > days) usageConflicts.push({ t, days: t.days - rentedDays, later: rentedDays - days })
    if (!first) return []
    return [{ ...t, start: first.from > from ? first.from : t.start, end: first.to < to ? first.to : t.end, days }]
  })
  const costIds = new Set(costTenancies.map((t) => t.id))
  return { inPeriod: tenancies, cost: costTenancies, costIds, part: tenancies.filter((t) => costIds.has(t.id)), conflicts: usageConflicts }
}
