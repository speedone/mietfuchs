// Unabhängiger Rechner als Gegenprobe zum Rechenkern (#1338, Schritt 1 des Umbaus).
//
// Er rechnet eine Kostenposition Tag für Tag aus dem rohen Bestand nach: Für jeden Kalendertag des Zeitraums fragt
// er, wer an diesem Tag in welcher Einheit sitzt (Mieter, Leerstand, Eigennutzung, außerhalb) und was dieser Tag nach
// dem Schlüssel der Position trägt. Er kennt keine Abschnitte, keine Tageszahlen je Mietverhältnis und keine
// Überlappung zweier Spannen; genau dort rechnet der Kern, und ein Fehler dort soll hier nicht noch einmal stehen.
//
// **Diese Datei teilt mit dem Kern keine Zeile**: kein Laufzeitimport aus server/src oder shared (auch nicht die
// Zeitlogik), nur Typen des Schnappschusses. Ein Wächter in unabhaengig-verteilung.test.ts hält das fest. Die Regeln
// stehen hier nach Gesetz und Doku, nicht nach calc.ts; die Quelle steht an jeder Regel. Wo eine Regel nur im Code
// des Kerns zu finden war, sagt es der Kommentar mit „nur im Code“.
//
// **Was der Rechner bewusst nicht kann** (dafür stehen Handrechnungen im Prüfkatalog):
// - Heizung nach HeizkostenV (eigene Heizkostenabrechnung, Schlüssel `heatingSystem`, Grund- und Verbrauchskosten)
// - CO₂-Stufen und die Aufteilung der CO₂-Kosten
// - Vorrat und Lieferungen (Brennstoff über Heizperioden)
// - Umsatzsteuer je Mieter
// - Vorwegabzug für Gewerbe
// Dazu, weil sich die Regel nicht unabhängig vom Code begründen ließ (`supports` lehnt die Position ab, oder der
// Erzeuger des Tests baut die Lage nicht):
// - Bezugszähler, der nicht der Hauptzähler ist, und der Rest als Eigenanteil (`meterRest`)
// - Hauptzähler als Basis neben Wohnungszählern, die den Zeitraum nur teilweise decken
// - Wohnung mit Zimmern neben einem Hauptzähler; Zimmer mit eigenem Zähler derselben Art neben dem der Wohnung
// - Mietverhältnisse in einer Zeit ohne Vermietung (`usage.tenancy-conflict`)
// - Jahreskorrektur der Heizvorauszahlung (`heatingPrepaymentOverrides`)
import type { Snapshot, SnapshotCostItem, SnapshotReading, SnapshotTenancy, SnapshotUnit } from '../src/snapshot.ts'

// ---------- Kalender (eigene Fassung, UTC, beide Grenzen zählen) ----------

const DAY_MS = 86_400_000
const msOf = (day: string): number => Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)))
const dayOf = (ms: number): string => new Date(ms).toISOString().slice(0, 10)
export const nextDay = (day: string, n = 1): string => dayOf(msOf(day) + n * DAY_MS)
// Jeder Kalendertag von `from` bis `to`, beide eingeschlossen.
// Gemerkt, weil jede Position denselben Zeitraum abläuft; an der Rechnung ändert das nichts.
const DAYS = new Map<string, readonly string[]>()
export function eachDay(from: string, to: string): readonly string[] {
  const known = DAYS.get(`${from}|${to}`)
  if (known) return known
  const days: string[] = []
  for (let d = from; d <= to; d = nextDay(d)) days.push(d)
  if (DAYS.size > 5000) DAYS.clear()
  DAYS.set(`${from}|${to}`, days)
  return days
}
const daysInMonthOf = (month: string): number => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate()

// ---------- Wer sitzt an einem Tag in einer Einheit ----------

// Nutzung am Tag (docs/entwicklung/verteilung.md, „Beteiligung je Wohnung“ und „Nutzungswechsel“): Die Angabe an der
// Einheit ist die erste Stufe, jeder Wechsel gilt ab seinem Tag.
export type Usage = 'vermietet' | 'eigen' | 'ausgenommen'
export function usageOn(unit: SnapshotUnit, day: string): Usage {
  let usage: Usage = unit.participates ? 'vermietet' : unit.selfUsed ? 'eigen' : 'ausgenommen'
  let since = ''
  for (const change of unit.usageChanges ?? []) {
    if (change.from <= day && change.from >= since) { usage = change.usage; since = change.from }
  }
  return usage
}

// Die Mietverhältnisse der Einheit am Tag; `end: null` ist offen (verteilung.md, „Zeiträume“). Mehr als eines ist ein
// Fehler im Bestand, gerechnet wird trotzdem wie erfasst (verteilung.md, „Überschneidende Mietverhältnisse“).
export function tenanciesOn(snapshot: Snapshot, unitId: string, day: string): SnapshotTenancy[] {
  return snapshot.tenancies.filter((t) => t.unitId === unitId && t.start <= day && (t.end === null || day <= t.end))
}

// Die Empfänger einer Verteilung. Mieter mit Abrechnung stehen unter ihrer Kennung, alles Übrige trägt der Vermieter,
// je Grund eine Zeile (verteilung.md, „Eine Rundungsregel“; die Namen der Gründe sind die des Modells, `LandlordReason`).
export type LandlordRecipient = 'selfUse' | 'vacancy' | 'flatRate' | 'inclusive' | 'notAgreed' | 'outsideUnit' | 'customRest' | 'mainMeterRest' | 'noDevices' | 'amountsRest'
const LANDLORD: ReadonlySet<string> = new Set<LandlordRecipient>(['selfUse', 'vacancy', 'flatRate', 'inclusive', 'notAgreed', 'outsideUnit', 'customRest', 'mainMeterRest', 'noDevices', 'amountsRest'])

const HEATING = 'Heizung und Warmwasser'
const NOT_ALLOCABLE = ['Nicht umlagefähig', 'Zuführung Erhaltungsrücklage', 'Entnahme Erhaltungsrücklage']
// Unter welchem Empfänger der Anteil eines Mietverhältnisses steht. Pauschale und Inklusivmiete bleiben in der
// Verteilbasis, ihr Anteil fällt dem Vermieter zu; für die Kostenart „Heizung und Warmwasser“ gilt das Heizmodell
// (verteilung.md, „Mietmodell“). Wer die Position laut Vertrag nicht trägt, bleibt ebenfalls in der Basis, sein Anteil
// geht als „nicht vereinbart“ an den Vermieter, bei jedem Schlüssel, nicht bei Heizung (verteilung.md, „Nicht
// vereinbart“, #258). Dass „nicht vereinbart“ vor Pauschale und Inklusivmiete geht, steht **nur im Code**.
export function recipientOf(item: SnapshotCostItem, tenancy: SnapshotTenancy): string {
  if (item.category !== HEATING && (item.notAgreedTenancyIds ?? []).includes(tenancy.id)) return 'notAgreed'
  const model = item.category === HEATING ? tenancy.heatingModel : tenancy.costModel
  return model === 'flatRate' || model === 'inclusive' ? model : tenancy.id
}

// Wer den Anteil einer Einheit an einem Tag trägt: meist einer, bei sich überschneidenden Mietverhältnissen jedes.
export type Holder = { recipient: string, tenancy: SnapshotTenancy | null }
export function holdersOn(snapshot: Snapshot, item: SnapshotCostItem, unit: SnapshotUnit, day: string): Holder[] {
  const usage = usageOn(unit, day)
  if (usage === 'ausgenommen') return [{ recipient: 'outsideUnit', tenancy: null }]
  if (usage === 'eigen') return [{ recipient: 'selfUse', tenancy: null }]
  const tenancies = tenanciesOn(snapshot, unit.id, day)
  if (tenancies.length === 0) return [{ recipient: 'vacancy', tenancy: null }]
  return tenancies.map((tenancy) => ({ recipient: recipientOf(item, tenancy), tenancy }))
}

// Personenzahl eines Mietverhältnisses am Tag: Staffel ab Datum, die erste Stufe gilt ab Einzug; ohne Staffel die
// Angabe am Mietverhältnis (verteilung.md, „Staffeln statt Neuanlage“).
export function personsOn(tenancy: SnapshotTenancy, day: string): number {
  const steps = [...(tenancy.personHistory ?? [])].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0))
  const first = steps[0]
  if (!first) return tenancy.persons
  let persons = first.persons
  for (const step of steps) if (step.from <= day) persons = step.persons
  return persons
}

// ---------- Gradtage ----------

// Gradtagszahlen nach VDI 2067 Blatt 1 (12/1983), Tabelle 22, heute DIN 94680, als anerkannte Regel der Technik zu
// § 9b Abs. 2 HeizkostenV: Promille je Monat, Juni bis August zusammen 40. Innerhalb eines Monats zählt jeder Tag
// gleich, im Sommer jeder der 92 Tage (Festlegung, docs/heizung.md und Kopf von shared/degreeDays.ts).
const DEGREE_PERMILLE: Record<string, number> = { '01': 170, '02': 150, '03': 130, '04': 80, '05': 40, '09': 30, '10': 80, '11': 120, '12': 160 }
const SUMMER_PERMILLE = 40
const SUMMER_DAYS = 30 + 31 + 31
export function degreeOn(day: string): number {
  const permille = DEGREE_PERMILLE[day.slice(5, 7)]
  return permille === undefined ? SUMMER_PERMILLE / SUMMER_DAYS : permille / daysInMonthOf(day.slice(0, 7))
}

// „Nur Heizung“ mit freiem Schlüssel teilt beim Wechsel nach Gradtagen statt nach Tagen (docs/heizung.md, „Nur Heizung
// bei freien Schlüsseln“; § 9b Abs. 2 HeizkostenV lässt beides zu, die Anlage wählt). Dass das für Fläche, Einheiten,
// vereinbarte Anteile und Direktzuordnung gilt und Personentage nach Tagen bleiben, steht **nur im Code** (calc.ts,
// Kommentar zu `manualPlant`).
export function byDegreeDays(snapshot: Snapshot, item: SnapshotCostItem): boolean {
  if (item.category !== HEATING || item.heatingTarget !== 'heating') return false
  const plant = (snapshot.heatingPlants ?? []).find((p) => p.id === item.heatingPlantId && p.method === 'manual')
  if (!plant || plant.changeSplit === 'time') return false
  return item.key === 'area' || item.key === 'units' || item.key === 'custom' || item.key === 'direct'
}

// ---------- Zähler ----------

// Verbrauch je Tag aus den Ablesungen eines Zählers (verteilung.md, „Zähler“): Eine Ablesung gilt zum Ende ihres
// Tages; zwischen zwei Ablesungen fällt der Verbrauch gleichmäßig je Tag an, also auf die Tage nach der ersten bis
// einschließlich der zweiten. Beim Zählerwechsel endet das alte Gerät mit `oldEndValue`, das neue beginnt am selben
// Tag mit `value`. Bei zwei Tarifen ist `value` die Summe HT + NT, verteilt wird die Summe. Tage ohne Ablesung davor
// und danach tragen nichts (hochgerechnet wird nichts).
export function consumptionByDay(readings: readonly SnapshotReading[]): Map<string, number> {
  const sorted = [...readings].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
  const perDay = new Map<string, number>()
  for (let k = 1; k < sorted.length; k++) {
    const [a, b] = [sorted[k - 1], sorted[k]]
    if (!a || !b) continue
    if (a.date === b.date) throw new Error(`Zwei Ablesungen am ${a.date}: Das rechnet der unabhängige Rechner nicht.`)
    const end = b.replacement ? b.oldEndValue : b.value
    if (end === undefined || end === null) throw new Error(`Zählerwechsel am ${b.date} ohne Endstand: Das rechnet der unabhängige Rechner nicht.`)
    const days = eachDay(nextDay(a.date), b.date)
    for (const d of days) perDay.set(d, (end - a.value) / days.length)
  }
  return perDay
}

// ---------- Die Verteilung einer Position ----------

export type MeterGapDays = { ofOwner: number, ofTenant: number, outside: boolean, hotOnly: boolean, ownerInWindow: number, tenantInWindow: number, measured: boolean }
export type DayByDayResult =
  // Je Empfänger sein genauer Anteil in Cent, ungerundet.
  // `selfRest`: der Teil des Eigenanteils, der aus dem Rest des Hauptzählers stammt (für die benannte Ausnahme #1351).
  // `flatVacancy`: der Teil des Leerstands, der auf leere Tage von Zimmern am Zähler ihrer Wohnung entfällt (für den
  // dort benannten Befund).
  // `overlap`: An dieser Position tragen an wenigstens einem Tag zwei Mietverhältnisse dieselbe Einheit.
  // `negativeRest`: Der Hauptzähler misst weniger als die Zähler dahinter und die Zwischenzähler; der Rechner zieht das ab.
  // `daysWithoutPersons`: beim Personenschlüssel die Tage des Zeitraums, an denen niemand Personen trägt (#1421).
  // `sideWithoutCarrier`: beim Vorwegabzug ein Tag, an dem es auf einer Seite eine Einheit gibt, aber keine etwas trägt, oder eine
  // Seite nach Personen ganz ohne Mieter (#1447).
  // `gaps`: nach Verbrauch je Einheit die bewohnten Tage ohne Messwert: eigene, die von Mietern, ob welche außerhalb der Abrechnung
  // liegen und ob nur ein Warmwasserzähler fehlt (#1469 bis #1474); dazu die in der Besitzzeit und ob sie überhaupt einen abgelesenen Zähler hat.
  // `ownRooms`: Zähler der Wohnung nach Personen auf Zimmer geteilt: der Leerstand an Tagen, an denen ein selbst genutztes Zimmer der
  // Wohnung keine Personenzahl hat, in Cent; trägt dort niemand Personen, der Teil dieser Tage am ganzen Verbrauch (#1450).
  | { kind: 'shares', exact: Map<string, number>, selfRest: number, flatVacancy: number, overlap: boolean, daysWithoutPersons?: number, sideWithoutCarrier?: boolean, gaps?: ReadonlyMap<string, MeterGapDays>, ownRooms?: number, negativeRest?: boolean }
  // Die Position hat an keinem Tag eine Verteilbasis; der Kern verteilt sie dann nicht.
  | { kind: 'noBasis' }

// Was der Rechner rechnet; alles andere lässt der Test aus und zählt es.
export function supports(snapshot: Snapshot, item: SnapshotCostItem): boolean {
  if (NOT_ALLOCABLE.includes(item.category)) return false
  if (item.key === 'heatingSystem') return false
  if (item.fuelDeliveryId) return false
  // Vorwegabzug für Gewerbe: mit Zimmern nur nach Fläche und Einheiten, nicht mit Teilnehmern, und nur, wenn es an irgendeinem Tag Gewerbe gibt.
  if (item.commercialShare) {
    if ((snapshot.rooms && item.key !== 'area' && item.key !== 'units') || item.participantUnitIds) return false
    const days = eachDay(snapshot.period.from, snapshot.period.to)
    if (!snapshot.units.some((u) => days.some((d) => kindOn(u, d) === 'gewerbe'))) return false
  }
  // Verteilter Rest nur am Hauptzähler, auch mit Zwischenzählern (#1418), und nicht als Eigenanteil (dessen Zulässigkeit hängt an
  // Regeln, die nur im Code stehen).
  const rest = item.meterRest
  if (rest && (rest.referenceMeterId !== null || rest.behindMeterIds !== null || rest.key === 'selfUse' || rest.key === 'standard')) return false
  // Mit Zimmern nur im Verhältnis der Zähler an alle.
  if (rest && snapshot.rooms && !(rest.key === 'meter' && rest.unitIds === null && !item.participantUnitIds)) return false
  return true
}

type Loads = Map<string, number>
const add = (loads: Loads, recipient: string, value: number): void => { if (value !== 0) loads.set(recipient, (loads.get(recipient) ?? 0) + value) }
const total = (loads: Loads): number => [...loads.values()].reduce((a, b) => a + b, 0)

// Ein Topf: ein Teil des Betrags (nach `weight`), der unter den Empfängern nach ihrer Last geteilt wird.
type Pool = { weight: number, loads: Loads }

// Wohnung im Sinne des Personenschlüssels: was Fläche hat oder im Zeitraum bewohnt ist (verteilung.md, „Leerstand beim
// Personenschlüssel“). Eine leere Garage ohne Fläche ist kein Leerstand; eine Einheit ohne eingetragene Fläche, in der
// im Zeitraum jemand wohnt (auch in der Zeit außerhalb der Abrechnung, #1428), ist nach dem Auszug dagegen eine leere Wohnung. Sonst trügen die übrigen Mieter ihren
// Anteil für die leeren Tage mit, und das Leerstandsrisiko liegt beim Vermieter (BGH VIII ZR 159/05).
export function isDwellingIn(snapshot: Snapshot, unit: SnapshotUnit, days: readonly string[], area = unit.areaM2): boolean {
  if (area > 0) return true
  return days.some((d) => (usageOn(unit, d) === 'eigen' ? (unit.selfPersons ?? 0) > 0
    : tenanciesOn(snapshot, unit.id, d).some((t) => personsOn(t, d) > 0)))
}

// Zimmer einer Wohnung (verteilung.md, „Zimmer einer Wohnung“, #573), aus den gespeicherten Angaben gerechnet und nicht
// aus der Sicht des Schnappschusses übernommen: Ein Zimmer zählt mit dem Anteil an der Fläche der Wohnung, den es an
// den Zimmerflächen hat (fehlt die Fläche der Wohnung, mit seiner eigenen; sind alle Zimmerflächen 0, zu gleichen
// Teilen). Beim Schlüssel „Einheiten“ zählt die Wohnung einmal, also jedes Zimmer mit diesem Anteil; ebenso gehen die
// Miteigentumsanteile der Wohnung auf die Zimmer. Die Wohnung selbst steht in keiner Verteilbasis.
//
// `lived` (nur, wo ein Zähler geteilt wird, #1615): Ein Zimmer ohne Fläche, das an einem Tag vermietet oder selbst genutzt ist oder ein Mietverhältnis
// hat, zählt mit dem Durchschnitt der übrigen solchen Zimmer mit Fläche. Hat keines davon eine, teilen sie unter sich zu gleichen Teilen, und ein Raum,
// in dem niemand wohnt, zählt nicht.
function roomsOf(snapshot: Snapshot, lived: ((u: SnapshotUnit) => boolean) | null = null) {
  const flatOf = snapshot.rooms?.flatOf ?? new Map<string, SnapshotUnit>()
  const entered = (u: SnapshotUnit): number => snapshot.rooms?.rawArea.get(u.id) ?? 0
  const guessFor = (u: SnapshotUnit): number[] | null => {
    const living = lived === null || !flatOf.has(u.id) ? [] : siblings(u).filter(lived)
    return living.length === 0 ? null : living.map(entered).filter((x) => x > 0)
  }
  const raw = (u: SnapshotUnit): number => {
    const known = guessFor(u)
    if (known === null || lived === null) return entered(u)
    if (known.length === 0) return lived(u) ? 1 : 0
    return entered(u) > 0 || !lived(u) ? entered(u) : known.reduce((a, x) => a + x, 0) / known.length
  }
  const flatIds = new Set([...flatOf.values()].map((f) => f.id))
  const siblings = (u: SnapshotUnit): SnapshotUnit[] => snapshot.units.filter((x) => flatOf.get(x.id)?.id === flatOf.get(u.id)?.id)
  const share = (u: SnapshotUnit): number => {
    const all = siblings(u)
    const sum = all.reduce((a, x) => a + raw(x), 0)
    return sum > 0 ? raw(u) / sum : 1 / all.length
  }
  return {
    isFlat: (u: SnapshotUnit): boolean => flatIds.has(u.id),
    flatIds,
    roomsIn: (flatId: string): SnapshotUnit[] => snapshot.units.filter((x) => flatOf.get(x.id)?.id === flatId),
    area: (u: SnapshotUnit): number => { const flat = flatOf.get(u.id); return !flat ? u.areaM2 : flat.areaM2 > 0 ? flat.areaM2 * share(u) : guessFor(u)?.length === 0 ? 0 : raw(u) },
    unitWeight: (u: SnapshotUnit): number => (flatOf.has(u.id) ? share(u) : 1),
    mea: (u: SnapshotUnit): number => { const flat = flatOf.get(u.id); return flat && (flat.mea ?? 0) > 0 ? (flat.mea ?? 0) * share(u) : u.mea ?? 0 },
  }
}

// Art der Einheit am Tag: die Angabe an der Einheit, jede Stufe gilt ab ihrem Tag (wie die Nutzung).
export function kindOn(unit: SnapshotUnit, day: string): string | null {
  let kind: string | null = unit.kind ?? null
  let since = ''
  for (const c of unit.kindChanges ?? []) if (c.from <= day && c.from >= since) { kind = c.kind; since = c.from }
  return kind
}

// Der Rest beim Vorwegabzug nach Anzahl der Geräte (ausstattung-dokumente.md, „Schlüssel nach Anzahl der Geräte“; Entwurf zum
// Vorwegabzug 3.1), aus der Sicht der übrigen Einheiten gerechnet (#1468): Eine neue Zeit beginnt nur an einem Tag, an dem eine von
// ihnen in die Abrechnung kommt oder sie verlässt; ein Laden, der kommt oder geht, und ein Umbau beginnen keine. In jeder Zeit zählen
// die Gerätetage. Ein Tag, an dem keine der übrigen Einheiten in dieser Zeit je ein Gerät hat, bleibt beim Vermieter, ebenso
// ein Tag, an dem alle Einheiten dieser Art außerhalb liegen oder gar keine Einheit zur Abrechnung gehört; ohne eine solche
// Einheit (Umbau) trägt er nichts, und die übrigen Tage der Seite tragen entsprechend mehr. `inWindow`: die Tage, die zählen.
function restByDevices(snapshot: Snapshot, item: SnapshotCostItem, amount: number, basis: readonly SnapshotUnit[], days: readonly string[], inWindow: ReadonlySet<string>): { exact: Loads, overlap: boolean } | null {
  const counted = (snapshot.equipment ?? []).filter((e) => e.kind === item.deviceKind && e.ownership !== 'tenant' && e.responsible !== 'tenant' && e.quantity > 0)
  const devicesOn = (u: SnapshotUnit, day: string): number => counted.filter((e) => e.unitId === u.id
    && (!e.installedOn || day.slice(0, e.installedOn.length) >= e.installedOn) && (!e.removedOn || day.slice(0, e.removedOn.length) <= e.removedOn)).reduce((a, e) => a + e.quantity, 0)
  const isIn = (u: SnapshotUnit, d: string): boolean => usageOn(u, d) !== 'ausgenommen'
  const isRest = (u: SnapshotUnit, d: string): boolean => kindOn(u, d) !== 'gewerbe'
  type Stretch = { days: string[], deviceDays: Map<string, number> }
  const stretches: Stretch[] = []
  days.forEach((d, i) => {
    const y = days[i - 1]
    const fresh = y === undefined || basis.some((u) => (isIn(u, y) && !isIn(u, d) && isRest(u, y)) || (!isIn(u, y) && isIn(u, d) && isRest(u, d)))
    if (fresh) stretches.push({ days: [], deviceDays: new Map() })
    const now = stretches[stretches.length - 1] as Stretch
    now.days.push(d)
    for (const u of basis) if (isIn(u, d) && isRest(u, d) && devicesOn(u, d) > 0) now.deviceDays.set(u.id, (now.deviceDays.get(u.id) ?? 0) + devicesOn(u, d))
  })
  // Was ein Tag vom Betrag trägt, wie bei Fläche, Einheiten und Personen (#1591).
  const emptyOn = (d: string): boolean => !basis.some((u) => isIn(u, d))
  const emptyDays = days.filter(emptyOn).length
  const sideDays = days.filter((d) => !emptyOn(d) && basis.some((u) => isRest(u, d))).length
  const shareOn = (d: string): number => (emptyOn(d) || sideDays === 0 ? 1 / days.length : (1 - emptyDays / days.length) / sideDays)
  if (stretches.every((x) => x.deviceDays.size === 0)) {
    const idle = days.filter((d) => emptyOn(d) || basis.some((u) => isRest(u, d)))
    if (idle.length === 0 || days.some((d) => basis.some((u) => isIn(u, d) && isRest(u, d)))) return null
    const all = idle.reduce((a, d) => a + shareOn(d), 0)
    return { exact: new Map([['vacancy', (amount * idle.reduce((a, d) => a + (inWindow.has(d) ? shareOn(d) : 0), 0)) / all]]), overlap: false }
  }
  const exact: Loads = new Map()
  let kept = 0
  const pools = stretches.map((x) => {
    let left = x.days.length
    for (const d of x.days) {
      const here = basis.filter((u) => isIn(u, d) && isRest(u, d))
      if (here.some((u) => x.deviceDays.has(u.id))) continue
      const landlords = here.length > 0 ? 'noDevices' : basis.some((u) => isRest(u, d)) || !basis.some((u) => isIn(u, d)) ? 'vacancy' : null
      // Kein Tag dieser Seite: Der Umbau hat ihr die Einheit genommen, der Tag zählt in keiner Zeit (#1591).
      if (landlords === null) { left--; continue }
      if (inWindow.has(d)) add(exact, landlords, amount * shareOn(d))
      kept += shareOn(d)
      left--
    }
    const deviceDays = [...x.deviceDays.values()].reduce((a, n) => a + n, 0)
    return { run: x.days.map((day) => ({ day, here: basis.filter((u) => isIn(u, day) && isRest(u, day)) })), left: deviceDays > 0 ? left : 0, deviceDays }
  }).filter((p) => p.deviceDays > 0)
  const left = pools.reduce((a, p) => a + p.left, 0)
  const carried = amount * (1 - kept)
  let overlap = false
  for (const p of pools) {
    for (const d of p.run) {
      for (const u of d.here) {
        const n = devicesOn(u, d.day)
        const holders = holdersOn(snapshot, item, u, d.day)
        if (n > 0 && holders.length > 1) overlap = true
        if (inWindow.has(d.day)) for (const h of holders) add(exact, h.recipient, carried * (p.left / left) * (n / p.deviceDays))
      }
    }
  }
  return { exact, overlap }
}

// `window`: nur diese Tage des Zeitraums zählen (für die Besitzzeit bei Kauf oder Verkauf im Jahr, docs/entwicklung/
// steuer.md: Jeder Empfänger zählt mit dem Teil seiner Menge in der Besitzzeit, das Verhältnis dieser Teile ist der Anteil).
export function dayByDay(snapshot: Snapshot, item: SnapshotCostItem, window?: { from: string, to: string }, guessRooms = false): DayByDayResult {
  const days = eachDay(window && window.from > snapshot.period.from ? window.from : snapshot.period.from, window && window.to < snapshot.period.to ? window.to : snapshot.period.to)
  if (days.length === 0) return { kind: 'noBasis' }
  // Was eine Einheit im Zeitraum ist (Wohnung, bewohnt, abgelesen), hängt am ganzen Zeitraum, nicht am Fenster.
  const periodDays = eachDay(snapshot.period.from, snapshot.period.to)
  if (item.commercialShare) {
    // Vorwegabzug für Gewerbe (docs/funktionsweise.md, „Vorwegabzug für Gewerbe“, #1015): Ein fester Betrag oder ein
    // Prozentsatz der Rechnung geht vorweg an die Gewerbeeinheiten (unter mehreren nach Fläche, bei „nach Einheiten“
    // nach Einheiten), den Rest verteilt der Schlüssel unter den übrigen.
    // Ist eine Einheit nur einen Teil des Zeitraums Gewerbe, zählt sie an diesen Tagen zu den Gewerbeeinheiten und an
    // den übrigen zum Rest, gewogen nach Fläche mal Tagen (bei Personen nach Personentagen, bei Einheiten nach Tagen).
    const share = item.commercialShare
    // Der Prozentsatz ergibt einen Betrag in ganzen Cent (dass kaufmännisch gerundet wird, steht **nur im Code**).
    const deducted = share.mode === 'amount' ? share.amountCents : Math.round((item.amountCents * share.basisPoints) / 10000)
    // **Tage, an denen auf einer Seite niemand etwas trägt (#1422, #1447, Entwurf zum Vorwegabzug 3.1):** Gibt es an dem Tag eine
    // Einheit ihrer Art (außerhalb der Abrechnung, oder darin ohne Personen oder Fläche), oder gehört gar keine Einheit dazu, bleibt
    // der Teil dieses Tages beim Vermieter. Gibt es wegen eines Umbaus keine Einheit dieser Art, tragen die übrigen Tage den Betrag. Ist nur ein Teil der Einheiten dieser Art außerhalb,
    // zählt der Tag mit der Fläche aller, getragen von den anwesenden. Nach Personen gilt das Letzte nicht (Personentage über
    // den ganzen Zeitraum).
    const rooms = roomsOf(snapshot)
    const basis = snapshot.units.filter((u) => !rooms.isFlat(u) && periodDays.some((d) => usageOn(u, d) !== 'ausgenommen'))
    // Nach Einheiten zählt eine Wohnung mit Zimmern an jedem Tag als eine, samt den Zimmern, die nie zur Abrechnung gehören: solange ein
    // Zimmer dabei ist, als anwesend (der Teil der übrigen bleibt beim Vermieter), sonst als außerhalb.
    const flatRooms = item.key === 'units' ? [...rooms.flatIds].map((id) => rooms.roomsIn(id)).filter((list) => list.some((r) => basis.includes(r))) : []
    const isShop = (u: SnapshotUnit, d: string): boolean => kindOn(u, d) === 'gewerbe'
    const exact = new Map<string, number>()
    // Mit `window` (Besitzzeit, #1418) wird nicht neu verteilt: Ein Tag mal Gewicht kostet in jeder Gruppe so viel wie in der
    // Abrechnung des ganzen Zeitraums, gezählt werden nur die Tage im Fenster.
    const inWindow = new Set(days)
    let overlap = false
    let sideWithoutCarrier = false
    for (const { shops, amount } of [{ shops: true, amount: deducted }, { shops: false, amount: item.amountCents - deducted }]) {
      if (!shops && item.key === 'devices') {
        const own = restByDevices(snapshot, item, amount, basis, periodDays, inWindow)
        if (own === null) { if (amount !== 0) return { kind: 'noBasis' } } else for (const [recipient, value] of own.exact) add(exact, recipient, value)
        if (own?.overlap) overlap = true
        if ((own?.exact.get('noDevices') ?? 0) !== 0) sideWithoutCarrier = true
        continue
      }
      const persons = !shops && item.key === 'persons'
      const areaOf = (u: SnapshotUnit): number => (item.key === 'units' ? rooms.unitWeight(u) : rooms.area(u))
      const noArea = shops && !persons && basis.filter((u) => periodDays.some((d) => isShop(u, d))).every((u) => areaOf(u) === 0)
      const weightOf = (u: SnapshotUnit): number => (noArea ? 1 : areaOf(u))
      const loads: Loads = new Map()
      const idle = new Map<string, number>()
      // Was die Seite im Ganzen wiegt; überschneiden sich zwei Mietverhältnisse, zählt die Fläche einmal, jedes trägt sie.
      let whole = 0
      // Der Betrag einer Seite liegt gleichmäßig auf den Tagen, an denen es eine Einheit ihrer Art gibt, drinnen oder außerhalb (#1591);
      // ein Tag ganz ohne Einheit in der Abrechnung zählt mit seinem Teil am Zeitraum. `idleShare`: was davon niemand trägt.
      const emptyOn = (day: string): boolean => basis.every((u) => usageOn(u, day) === 'ausgenommen')
      const emptyDays = periodDays.filter(emptyOn).length
      const sideDays = periodDays.filter((day) => !emptyOn(day) && basis.some((u) => isShop(u, day) === shops)).length
      const shareOn = (day: string): number => (emptyOn(day) || sideDays === 0 ? 1 / periodDays.length : (1 - emptyDays / periodDays.length) / sideDays)
      let idleShare = 0
      for (const day of periodDays) {
        const here = basis.filter((u) => usageOn(u, day) !== 'ausgenommen' && isShop(u, day) === shops)
        const inside = (u: SnapshotUnit): boolean => usageOn(u, day) !== 'ausgenommen'
        const beside = flatRooms.filter((list) => list.some(inside)).flat().filter((u) => !inside(u) && isShop(u, day) === shops)
        const never = flatRooms.filter((list) => !list.some(inside)).flat().filter((u) => !basis.includes(u))
        const out = [...basis, ...never].filter((u) => !inside(u) && !beside.includes(u) && isShop(u, day) === shops)
        const nobody = emptyOn(day)
        const today: [string, number][] = []
        for (const unit of here) {
          const holders = holdersOn(snapshot, item, unit, day)
          if (holders.length > 1) overlap = true
          for (const h of holders) {
            today.push([h.recipient, !persons ? weightOf(unit)
              : h.tenancy ? personsOn(h.tenancy, day) : h.recipient === 'selfUse' ? Math.max(0, unit.selfPersons ?? 0) : isDwellingIn(snapshot, unit, periodDays) ? 1 : 0])
          }
        }
        for (const u of beside) today.push(['outsideUnit', weightOf(u)])
        const present = persons ? today.reduce((a, [, w]) => a + w, 0) : [...here, ...beside].reduce((a, u) => a + weightOf(u), 0)
        const absent = persons ? out.filter((u) => isDwellingIn(snapshot, u, periodDays)).length : out.reduce((a, u) => a + weightOf(u), 0)
        if (present > 0) {
          whole += persons ? present : present + absent
          if (inWindow.has(day)) for (const [recipient, w] of today) add(loads, recipient, persons ? w : (w * (present + absent)) / present)
        }
        else if (nobody || here.length > 0 || out.length > 0) {
          if (here.length > 0) sideWithoutCarrier = true
          idleShare += shareOn(day)
          if (inWindow.has(day)) add(idle, persons && here.some((u) => usageOn(u, day) === 'eigen') ? 'selfUse' : 'vacancy', shareOn(day))
        }
      }
      // Trägt auf der Seite nach Personen niemand Personen und wohnt dort auch kein Mieter, bleibt der ganze Betrag beim
      // Vermieter (#1421), nach den Tagen, an denen es die Seite gibt. Mit Mietern ohne Personenzahl fehlt die Verteilbasis.
      const letOnSide = basis.some((u) => periodDays.some((d) => usageOn(u, d) === 'vermietet' && isShop(u, d) === shops && tenanciesOn(snapshot, u.id, d).length > 0))
      // Liegt die Seite an jedem ihrer Tage außerhalb, fehlt keine Angabe, und der Vermieter trägt sie ganz (#1591).
      const allOutside = !basis.some((u) => periodDays.some((d) => usageOn(u, d) !== 'ausgenommen' && isShop(u, d) === shops))
      if (amount !== 0 && whole === 0 && (idleShare === 0 || !(allOutside || (persons && !letOnSide)))) return { kind: 'noBasis' }
      if (persons && amount !== 0 && !letOnSide) sideWithoutCarrier = true
      const of = whole === 0 ? idleShare : 1
      const carried = amount * (1 - idleShare / of)
      for (const [recipient, load] of loads) add(exact, recipient, carried * (load / whole))
      for (const [recipient, n] of idle) add(exact, recipient, (amount * n) / of)
    }
    if (window) {
      const sum = total(exact)
      if (sum === 0) return { kind: 'noBasis' }
      for (const [recipient, v] of exact) exact.set(recipient, (v * item.amountCents) / sum)
    }
    return { kind: 'shares', exact, selfRest: 0, flatVacancy: 0, overlap, ...(sideWithoutCarrier ? { sideWithoutCarrier } : {}) }
  }
  const livedKnown = new Map<string, boolean>()
  const livedIn = (r: SnapshotUnit): boolean => {
    const known = livedKnown.get(r.id) ?? periodDays.some((d) => usageOn(r, d) !== 'ausgenommen' || tenanciesOn(snapshot, r.id, d).length > 0)
    livedKnown.set(r.id, known)
    return known
  }
  const rooms = roomsOf(snapshot, guessRooms ? livedIn : null)
  // Verteilbasis: alle Einheiten, mit Teilnehmern nur diese (verteilung.md, „Verteilbasis je Position“).
  const members = snapshot.units.filter((u) => !rooms.isFlat(u) && (!item.participantUnitIds || item.participantUnitIds.includes(u.id)))
  const degree = byDegreeDays(snapshot, item)
  // Was ein Tag vom Betrag trägt: jeder Tag gleich viel, nach Gradtagen seinen Tageswert.
  const dayWeight = (day: string): number => (degree ? degreeOn(day) : 1)
  const inside = (day: string): SnapshotUnit[] => members.filter((u) => usageOn(u, day) !== 'ausgenommen')
  let overlap = false
  // Die Last einer Einheit an einem Tag geht an den, der sie hält. Überschneiden sich zwei Mietverhältnisse, wird
  // gerechnet wie erfasst (verteilung.md, „Überschneidende Mietverhältnisse“, #204): Jedes trägt die Einheit ganz, die
  // Einheit zählt in der Basis trotzdem einmal, und was die Mieter zusammen zu viel tragen, fehlt beim Leerstand.
  const spread = (loads: Loads, unit: SnapshotUnit, day: string, load: number): void => {
    const holders = holdersOn(snapshot, item, unit, day)
    for (const h of holders) add(loads, h.recipient, load)
    if (holders.length > 1 && load !== 0) { add(loads, 'vacancy', -load * (holders.length - 1)); overlap = true }
  }

  if (item.key === 'amounts') {
    // Einzelbeträge (verteilung.md, „Verteilbasis je Position“): Der Anteil ist genau der eingetragene Betrag, ohne
    // Tagesanteil; der Rest bleibt beim Vermieter, und eine Summe über dem Rechnungsbetrag wird nicht verteilt. Der
    // Betrag der eigenen Wohnung ist Eigenanteil, wenn sie im Zeitraum selbstgenutzt ist. Gezählt werden die
    // Mietverhältnisse, die im Zeitraum bestehen.
    const exact = new Map<string, number>()
    for (const t of snapshot.tenancies) {
      if (t.start > snapshot.period.to || (t.end !== null && t.end < snapshot.period.from)) continue
      add(exact, recipientOf(item, t), item.tenancyAmounts?.[t.id] ?? 0)
    }
    for (const u of snapshot.units) if (days.some((d) => usageOn(u, d) === 'eigen')) add(exact, 'selfUse', item.selfAmounts?.[u.id] ?? 0)
    const given = total(exact)
    if (given > item.amountCents) return { kind: 'noBasis' }
    add(exact, 'amountsRest', item.amountCents - given)
    return { kind: 'shares', exact, selfRest: 0, flatVacancy: 0, overlap: false }
  }

  const pools: Pool[] = []
  let daysWithoutPersons: number | undefined
  let selfRestLoad = 0
  let restIsNegative = false
  let flatVacancyLoad = 0
  let gaps: ReadonlyMap<string, MeterGapDays> | undefined
  let [ownRoomLoad, unassigned] = [0, 0]
  // Schlüssel, bei denen jeder Tag seinen Teil des Betrags unter den an diesem Tag Beteiligten teilt (§ 556a Abs. 1
  // BGB: Fläche; Einheiten und Gemeinschaft ebenso). Wechselt eine Einheit zwischen drinnen und außerhalb, verteilt
  // der Kern diese drei „je Abschnitt“ (verteilung.md, „Nutzungswechsel“); Tag für Tag ist das dasselbe.
  // `wholeFlat`: Die Wohnung mit Zimmern zählt einmal, solange eines ihrer Zimmer in der Basis ist; der Teil eines
  // ausgenommenen Zimmers und eines, das nicht teilnimmt, bleibt dann beim Vermieter und fällt nicht auf die übrigen (Hinweis `rooms.outside-basis`).
  const perDay = (weightOf: (unit: SnapshotUnit) => number, wholeFlat = false): void => {
    for (const day of days) {
      const loads: Loads = new Map()
      const now = inside(day)
      for (const unit of now) spread(loads, unit, day, weightOf(unit))
      if (wholeFlat) {
        for (const flatId of rooms.flatIds) {
          const all = rooms.roomsIn(flatId)
          if (all.some((r) => now.includes(r))) for (const r of all) if (!now.includes(r)) add(loads, 'outsideUnit', weightOf(r))
        }
      }
      pools.push({ weight: dayWeight(day), loads })
    }
  }
  // Schlüssel mit einer Menge über den ganzen Zeitraum (Personentage, Verbrauch, vereinbarte Anteile, Direktzuordnung):
  // Die Mengen aller Tage werden zusammengezählt und der Betrag einmal danach geteilt.
  const wholePeriod = (loadsOn: (day: string, loads: Loads) => void): void => {
    const loads: Loads = new Map()
    for (const day of days) loadsOn(day, loads)
    pools.push({ weight: 1, loads })
  }

  if (item.key === 'area') perDay(rooms.area)
  else if (item.key === 'units') perDay(rooms.unitWeight, true)
  else if (item.key === 'external') {
    // Laut Gemeinschaftsabrechnung: Die Position trägt den eigenen Anteil, verteilt wird nach Miteigentumsanteilen,
    // Fläche oder 1 je Wohnung (verteilung.md, „Verteilbasis je Position“).
    const measure = item.externalBasis?.measure
    perDay((u) => (measure === 'mea' ? rooms.mea(u) : measure === 'area' ? rooms.area(u) : rooms.unitWeight(u)), measure === 'units')
  } else if (item.key === 'persons') {
    // Personentage (docs/funktionsweise.md: „personentagesgenau, inkl. Personen-Staffel“): Mieter mit ihrer Staffel,
    // Eigennutzung mit den eigenen Personen, eine leere Wohnung mit einer Person je Tag (#177, Auslegung an genau
    // einer Stelle, verteilung.md, „Leerstand beim Personenschlüssel“). Außerhalb zählt nicht. Bei einer Überschneidung
    // zählen die Personen beider Mietverhältnisse, „es wird neu geteilt“.
    const dwelling = new Set(members.filter((u) => isDwellingIn(snapshot, u, periodDays, rooms.area(u))).map((u) => u.id))
    // Was an einem Tag wer an Personen trägt, und ob überhaupt jemand: ein Mieter mit mindestens einer Person, eine leere
    // Wohnung, oder eine selbstgenutzte Einheit mit eingetragener Personenzahl. `selfUsed`: An dem Tag steht eine
    // selbstgenutzte Einheit in der Basis (mit oder ohne Personenzahl).
    const personsOf = (day: string): { entries: [string, number][], carried: boolean, selfUsed: boolean } => {
      const entries: [string, number][] = []
      let [carried, selfUsed] = [false, false]
      for (const unit of inside(day)) {
        const holders = holdersOn(snapshot, item, unit, day)
        if (holders.length > 1) overlap = true
        for (const h of holders) {
          const persons = h.tenancy ? personsOn(h.tenancy, day) : h.recipient === 'selfUse' ? Math.max(0, unit.selfPersons ?? 0) : dwelling.has(unit.id) ? 1 : 0
          entries.push([h.recipient, persons])
          if (persons > 0) carried = true
          if (h.tenancy === null && h.recipient === 'selfUse') selfUsed = true
        }
      }
      return { entries, carried, selfUsed }
    }
    // **Ein Tag, an dem niemand Personen trägt (#1421), bleibt beim Vermieter**, mit seinem Teil des Betrags nach Tagen
    // (verteilung.md, „Tage, an denen niemand Personen trägt“): Es gibt niemanden, dem er zuzurechnen wäre, wie bei der
    // Fläche ein Tag, an dem keine Einheit etwas wiegt. Die übrigen Tage teilen ihren Teil wie bisher nach Personentagen
    // über den ganzen Zeitraum. In der einen Menge dieses Schlüssels heißt das: Ein solcher Tag zählt beim Vermieter mit so
    // vielen Personentagen, wie im Zeitraum im Durchschnitt auf einen Tag mit Personen kommen; dann ist sein Anteil genau
    // Tage ohne ÷ alle Tage. Der Durchschnitt hängt am ganzen Zeitraum, auch wenn nur ein Fenster gefragt ist.
    // Steht an einem solchen Tag eine selbstgenutzte Einheit (ohne Personenzahl) in der Basis, ist der Teil Eigenanteil statt
    // Leerstand: Die Wohnung ist bewohnt, vom Vermieter, und was er privat trägt, ist in der Anlage V nicht abziehbar.
    let [carriedDays, personDays, selfDays] = [0, 0, 0]
    daysWithoutPersons = 0
    for (const day of periodDays) {
      const { entries, carried, selfUsed } = personsOf(day)
      if (carried) carriedDays++
      else daysWithoutPersons++
      if (!carried && selfUsed) selfDays++
      for (const [, persons] of entries) personDays += persons
    }
    // Trägt im ganzen Zeitraum niemand Personen, verteilt die Position nichts. Steht dabei an einem Tag eine selbstgenutzte
    // Einheit in der Basis, gilt je Tag dieselbe Regel (jeder Tag zählt dann gleich); ganz ohne Eigennutzung bleibt es bei
    // „keine Verteilbasis“.
    const perDay = carriedDays > 0 ? personDays / carriedDays : selfDays > 0 ? 1 : 0
    wholePeriod((day, loads) => {
      const { entries, carried, selfUsed } = personsOf(day)
      for (const [recipient, persons] of entries) add(loads, recipient, persons)
      if (!carried && perDay > 0) add(loads, selfUsed ? 'selfUse' : 'vacancy', perDay)
    })
  } else if (item.key === 'direct') {
    // Direktzuordnung: Die eine Einheit trägt jeden Tag alles. Ist sie an einem Tag außerhalb, steht der Tag unter
    // „außerhalb“ beim Vermieter und fällt nicht auf die übrigen Tage (**nur im Code**).
    const unit = snapshot.units.find((u) => u.id === item.directUnitId)
    if (unit) wholePeriod((day, loads) => spread(loads, unit, day, dayWeight(day)))
  } else if (item.key === 'custom') {
    // Vereinbarte Anteile: Prozente absolut; was unter 100 % fehlt, trägt der Vermieter (verteilung.md,
    // „Umlageschlüssel“). Der Anteil einer Einheit außerhalb steht unter „außerhalb“ (**nur im Code**).
    const percent = (u: SnapshotUnit): number => item.customShares?.[u.id] ?? 0
    const rest = 100 - members.reduce((a, u) => a + percent(u), 0)
    wholePeriod((day, loads) => {
      for (const unit of members) spread(loads, unit, day, percent(unit) * dayWeight(day))
      if (rest > 0) add(loads, 'customRest', rest * dayWeight(day))
    })
  } else if (item.key === 'meter') {
    const useOf = new Map(snapshot.meters.map((m) => [m.id, consumptionByDay(snapshot.readings.filter((r) => r.meterId === m.id))]))
    const usedOn = (meterId: string, day: string): number => useOf.get(meterId)?.get(day) ?? 0
    // Ein Zähler ohne Ablesung im Zeitraum zählt nicht: Die Einheit gilt dann als ohne Zähler (verteilung.md,
    // „Verbrauchsschlüssel“).
    const read = (meterId: string): boolean => periodDays.some((d) => useOf.get(meterId)?.has(d))
    const unitMeters = (u: SnapshotUnit) => snapshot.meters.filter((m) => m.unitId === u.id && m.type === item.meterType && read(m.id))
    // Warmwasser ist erwärmtes Kaltwasser: Wo das Kaltwasser nach Verbrauch verteilt wird, zählt mit, was die Warmwasserzähler
    // messen (docs/entwicklung/verteilung.md, „Verbrauchsschlüssel“ und „Zimmer einer Wohnung“). Der Warmwasserzähler sitzt in einer
    // eigenen Leitung und läuft nicht durch den Kaltwasserzähler, auch nicht durch den der Wohnung beim Zimmer. Ob einer
    // Einheit der Zähler fehlt, entscheidet nur der Zähler der Sparte selbst.
    // Ausnahme: Eine Einheit ohne Warmwasseranschluss erwärmt ihr Wasser selbst. Es lief schon durch ihren Kaltwasserzähler (oder
    // den ihrer Wohnung) und zählt dort (#1473), aber nur an Tagen, an denen der wirklich misst. Ohne `day`: ob der Warmwasserzähler
    // eine eigene Leitung misst, also keinen Kaltwasserzähler vor sich hat.
    const counts = (type: string, unitId: string | null = null, day?: string): boolean => {
      if (type === item.meterType) return true
      if (item.meterType !== 'kaltwasser' || type !== 'warmwasser') return false
      const homes = snapshot.units.filter((u) => u.id === unitId || u.id === snapshot.units.find((x) => x.id === unitId)?.parentUnitId)
      return !homes.some((u) => u.noConnection?.includes('warmwasser')) || !snapshot.meters.some((m) => m.type === 'kaltwasser' && homes.some((u) => u.id === m.unitId) && (day === undefined || useOf.get(m.id)?.has(day) === true))
    }
    // Hauptzähler: ohne Einheit, derselben Art, kein Zähler der Heizanlage und keiner „für einen Teil des Hauses“.
    const mains = snapshot.meters.filter((m) => m.unitId === null && m.type === item.meterType && !m.heatingPlantId && m.scope !== 'common')
    // Fehlt einer bewohnten Einheit der Zähler, wird der Hauptzähler zur Basis; mit Teilnehmern nie (verteilung.md,
    // „Verbrauchsschlüssel“, #116). Bewohnt: an einem Tag des Zeitraums vermietet oder selbstgenutzt.
    const occupied = (u: SnapshotUnit): boolean => periodDays.some((d) => holdersOn(snapshot, item, u, d).some((h) => h.recipient !== 'vacancy' && h.recipient !== 'outsideUnit'))
    // Der Zähler einer Wohnung mit Zimmern misst alle ihre Zimmer; ihnen fehlt dann kein Zähler.
    const flatMeters = (flatId: string) => snapshot.meters.filter((m) => m.unitId === flatId && m.type === item.meterType && read(m.id))
    const measuredByFlat = (u: SnapshotUnit): boolean => flatMeters(snapshot.rooms?.flatOf.get(u.id)?.id ?? '').length > 0
    const unmetered = snapshot.units.filter((u) => !rooms.isFlat(u) && unitMeters(u).length === 0 && !measuredByFlat(u) && !(u.noConnection ?? []).some((t) => t === item.meterType))
    // **Tage ohne Messwert** (verteilung.md, „Wem der Rest gehört“): Tage, an denen dort jemand wohnt (die Eigennutzung, oder ein
    // Mietverhältnis, auch bei einer Einheit außerhalb), aber nicht alle Messstellen gemessen haben. Die Messstellen einer Einheit, je
    // Wohnung oder Zimmer und Art getrennt (#1471): Jeder Zähler ist eine, bis ein anderer ihn ablöst.
    const at = (day: string): number => Date.parse(day) / 86400000
    const [firstDay, lastDay] = [periodDays[0] ?? '', periodDays.at(-1) ?? '']
    const chainsOf = (list: readonly { id: string }[], main = false): string[][] => {
      const known = list.map((m) => ({ id: m.id, dates: snapshot.readings.filter((r) => r.meterId === m.id).map((r) => at(r.date)).sort((a, b) => a - b) }))
        .map((m) => ({ id: m.id, first: m.dates.at(0) ?? Infinity, last: m.dates.at(-1) ?? Infinity })).filter((m) => m.first < at(lastDay))
        // Ein Hauptzähler, der den letzten Tag misst, gilt als an ihm beendet.
        .map((m) => (main ? { ...m, last: Math.min(m.last, at(lastDay)) } : m))
      // Zwei Hausanschlüsse: Der jüngere hatte an einem Tag vor dem Zeitraum schon gezählt, und der ältere zählte nach diesem Tag noch weiter;
      // ein falsch datierter Stand am Rand (der erste des jüngeren, der letzte des älteren) kann das nicht vortäuschen. Oder beide liefen davor fast so lange zugleich, wie der Zeitraum dauert.
      const sideBySide = (elder: string, younger: string): boolean => {
        const steps = (id: string) => {
          const rows = snapshot.readings.filter((r) => r.meterId === id).map((r) => ({ day: at(r.date), value: r.value })).sort((a, b) => a.day - b.day)
          return rows.flatMap((r, i) => { const prev = rows[i - 1]; return prev && prev.day < at(lastDay) && prev.value !== r.value ? [{ from: prev.day, to: r.day }] : [] })
        }
        const [a, b] = [steps(elder), steps(younger)]
        const [began, ran] = [b.at(0)?.to ?? Infinity, a.at(-1)?.from ?? -Infinity]
        if (began < at(firstDay) && ran >= began) return true
        const shared = a.flatMap((x) => b.map((y) => Math.max(0, Math.min(x.to, y.to, at(firstDay) - 1) - Math.max(x.from, y.from)))).reduce((p, q) => p + q, 0)
        return shared >= periodDays.length - Math.min(14, Math.floor(periodDays.length * 0.04))
      }
      const busy = (a: string, b: string): boolean => periodDays.some((d) => usedOn(a, d) !== 0 && usedOn(b, d) !== 0)
      const next = new Map<string, string>()
      const free = (m: { id: string }): boolean => !next.has(m.id)
      // Jeder sucht sich in der Reihenfolge des Beginns einen Vorgänger, der noch keinen Nachfolger hat; am selben Tag zuletzt, wer nur einen Stand hat.
      const once = (m: { first: number, last: number }): number => (m.last > m.first ? 0 : 1)
      const measuring = [...known].sort((a, b) => a.first - b.first || once(a) - once(b) || a.last - b.last || (a.id < b.id ? -1 : 1))
      for (const [n, m] of measuring.entries()) {
        const older = measuring.slice(0, n).filter(free)
        // Zuerst, wer höchstens 14 Tage daneben aufhört, der nächste zuerst; wer den letzten Tag noch misst, hört im Zeitraum nicht auf.
        const beside = older.filter((o) => o.first < m.first && (main || o.last < at(lastDay)) && Math.abs(o.last - m.first) <= 14)
        const rank = (o: { last: number }): number => Math.abs(o.last - m.first)
        // Sonst, wer vorher, aber erst im Zeitraum aufhörte.
        const earlier = older.filter((o) => o.last <= m.first && o.last >= at(firstDay))
        // Sonst, wer vor dem Zeitraum aufhörte, der nächste zuerst; liegt das einen ganzen Zeitraum zurück, nur wenn auch der neue vorher begann.
        const gone = older.filter((o) => o.last < m.first && o.last < at(firstDay) && (m.first < at(firstDay) || at(firstDay) - o.last < periodDays.length))
        // Hat das Haus mehrere Anschlüsse, gehört der neue Hauptzähler zu dem, der vor dem letzten Tag aufhört (#1580).
        const stops = (o: { last: number }): number => Math.max(0, at(lastDay) - o.last)
        const together = main && read(m.id) ? older.filter((o) => o.first < m.first && o.last > m.first && !sideBySide(o.id, m.id)) : []
        // Mehr als 14 Tage und 4 % ohne Zähler, dann einer, der neben dem neuen stillsteht, dann wenige Tage; bei gleichem Rang mit den meisten Tagen, zuletzt der jüngste.
        const order = (o: { id: string, last: number }): number => (stops(o) > Math.min(14, Math.floor(periodDays.length * 0.04)) ? 0 : !busy(o.id, m.id) ? 1 : stops(o) > 0 ? 2 : 3)
        const paired = together.sort((a, b) => order(a) - order(b) || stops(b) - stops(a) || b.first - a.first)[0]
        beside.sort((a, b) => rank(a) - rank(b))
        const ending = main ? beside.find((o) => stops(o) > 0) ?? earlier[0] ?? (gone.length === 0 && paired && stops(paired) > 0 ? paired : undefined) : undefined
        const old = ending ?? beside[0] ?? earlier[0] ?? gone.sort((a, b) => rank(a) - rank(b))[0]
          // Zwei Hauptzähler gehören auch zusammen, wenn sie länger zugleich laufen (#1545).
          ?? paired
        if (old) { next.set(old.id, m.id); m.last = Math.max(m.last, old.last) }
      }
      const followed = new Set(next.values())
      const chain = (id: string | undefined): string[] => (id === undefined ? [] : [id, ...chain(next.get(id))])
      // Endet die Kette einen ganzen Zeitraum vor dem Beginn oder früher, war es ein früherer Zähler.
      return known.filter((m) => !followed.has(m.id)).map((m) => chain(m.id))
        .filter((ids) => at(firstDay) - (known.find((m) => m.id === ids.at(-1))?.last ?? 0) < periodDays.length)
    }
    const placesOf = (list: readonly { id: string }[], main = false): ReadonlySet<string>[] => chainsOf(list, main).map((ids) => new Set(ids.flatMap((id) => [...useOf.get(id)?.keys() ?? []])))
    const mainOn = (day: string): number => mains.reduce((a, m) => a + usedOn(m.id, day), 0)
    const allGapDays = snapshot.units.filter((u) => !rooms.isFlat(u) && !(u.noConnection ?? []).some((t) => t === item.meterType)).map((unit) => {
      const flatId = snapshot.rooms?.flatOf.get(unit.id)?.id
      const sort = (homeId: string | undefined, hot: boolean) => snapshot.meters.filter((m) => m.unitId !== null && m.unitId === homeId && (hot ? m.type !== item.meterType && counts(m.type, m.unitId) : m.type === item.meterType))
      const own = unitMeters(unit).length > 0
      const cold = own || flatMeters(flatId ?? '').length > 0 ? placesOf(sort(own ? unit.id : flatId, false)) : [new Set<string>()]
      // Beim Kaltwasser zählen auch die Messstellen für Warmwasser (#1474).
      const places = [...cold, ...placesOf(sort(unit.id, true)), ...placesOf(sort(flatId, true))]
      const lived = periodDays.filter((d) => places.some((p) => !p.has(d)) && (usageOn(unit, d) === 'eigen' || tenanciesOn(snapshot, unit.id, d).length > 0))
      const ofOwner = lived.filter((d) => usageOn(unit, d) === 'eigen').length
      // In der Besitzzeit (`window`) teilen nur die fehlenden Tage, die in ihr liegen (#1434).
      const inWindow = lived.filter((d) => days.includes(d))
      const ownerInWindow = inWindow.filter((d) => usageOn(unit, d) === 'eigen').length
      return { unit, lived, ownerInWindow, tenantInWindow: inWindow.length - ownerInWindow, ofOwner, ofTenant: lived.length - ofOwner, outside: lived.some((d) => usageOn(unit, d) === 'ausgenommen'), hotOnly: lived.every((d) => cold.every((p) => p.has(d))), measured: cold.some((p) => p.size > 0) }
    }).filter((g) => g.ofOwner + g.ofTenant > 0)
    // Mit Teilnehmern zählt die Lücke der teilnehmenden; über sie sagt der Hauptzähler nur etwas, wenn sonst niemandem mehr als 14 Tage oder 4 % fehlen.
    const ours = new Set((item.participantUnitIds ? members : snapshot.units).map((u) => u.id))
    const gapDays = allGapDays.filter((g) => ours.has(g.unit.id))
    gaps = new Map(gapDays.map((g) => [g.unit.id, g]))
    // Fehlt keiner bewohnten Einheit der Zähler, aber dem Vermieter ein Teil seiner Messwerte (eigene Zeit oder Zeit außerhalb), steckt
    // sein Verbrauch in der Differenz zum Hauptzähler; sie geht dann nicht auf die Mieter (#1471).
    // Fehlen dem Hauptzähler höchstens 14 Tage und 4 % des Zeitraums, wird an seinen Tagen verglichen und der Unterschied im Verhältnis der
    // Tage ohne Messwert ergänzt, von denen er drei Viertel gesehen haben muss (#1483).
    // Ein getauschter Hauptzähler zählt mit seinem Vorgänger, ein früherer gar nicht.
    const mainPlaces = placesOf(mains, true)
    const mainDays = new Set(mainPlaces.length === 0 ? [] : periodDays.filter((d) => mainPlaces.every((p) => p.has(d))))
    const [lacking, seen] = [gapDays.reduce((a, g) => a + g.lived.length, 0), gapDays.reduce((a, g) => a + g.lived.filter((d) => mainDays.has(d)).length, 0)]
    const short = periodDays.length - mainDays.size
    const slack = Math.min(14, Math.floor(periodDays.length * 0.04))
    const mainKnows = mains.length > 0 && allGapDays.every((g) => ours.has(g.unit.id) || (g.measured && g.lived.length <= slack)) && (short === 0 || (short <= slack && seen >= 0.75 * lacking))
    // Was die übrigen Zähler an einem Tag zeigen: alle an einer Einheit und die Zwischenzähler.
    const subIds = (item.meterRest?.subMeters ?? []).map((x) => x.meterId)
    const othersOn = (d: string): number => snapshot.meters.filter((m) => m.unitId !== null && counts(m.type, m.unitId, d)).reduce((b, m) => b + usedOn(m.id, d), 0) + subIds.reduce((b, id) => b + usedOn(id, d), 0)
    const measuredRest = (list: readonly string[]): number => list.filter((d) => mainDays.has(d)).reduce((a, d) => a + mainOn(d) - othersOn(d), 0)
    // Mehr, als der Hauptzähler an seinen fehlenden Tagen nach seinem Durchschnitt über die übrigen Zähler hinaus gezeigt hätte, kommt nicht dazu.
    const extraOf = (all: number, met: number): number => {
      const base = measuredRest(periodDays)
      if (short === 0 || base === 0) return 0
      const [ownRate, blind] = [[...mainDays].reduce((a, d) => a + mainOn(d), 0) / mainDays.size, periodDays.filter((d) => !mainDays.has(d))]
      const cap = Math.max(0, blind.reduce((a, d) => a + ownRate - othersOn(d), 0))
      const extra = (base * (all - met)) / met
      return extra > 0 ? Math.min(extra, cap) : extra
    }
    // Das Ergänzte gehört zu den Tagen ohne Messwert, die der Hauptzähler nicht sah; in der Besitzzeit zählen davon die, die in ihr liegen.
    const blindPart = (lists: readonly (readonly string[])[]): number => {
      const unseen = lists.flat().filter((d) => !mainDays.has(d))
      return unseen.length === 0 ? 0 : unseen.filter((d) => days.includes(d)).length / unseen.length
    }
    const restIn = (list: readonly string[]): number => measuredRest(list) + extraOf(lacking, seen) * (list === periodDays ? 1 : blindPart(gapDays.map((g) => g.lived)))
    const landlordMisses = gapDays.some((g) => g.ofOwner > 0 || g.outside) && restIn(periodDays) > 0.001 * (mains.length + snapshot.meters.filter((m) => m.unitId !== null && counts(m.type, m.unitId)).length)
    // Ebenso, wenn einem Mieter mehr als 14 Tage oder 4 % fehlen, in denen ein anderer Zähler mit Verbrauch misst (#1539).
    // Der Zähler hinter dem Boiler einer Wohnung misst an den Tagen, an denen ihr Kaltwasserzähler nichts zeigt (#1473).
    const beside = (g: { unit: { id: string }, lived: readonly string[] }): number => Math.max(0, ...snapshot.meters.filter((m) => m.unitId !== null && (m.type === item.meterType || (item.meterType === 'kaltwasser' && m.type === 'warmwasser')) && m.unitId !== g.unit.id && m.unitId !== snapshot.rooms?.flatOf.get(g.unit.id)?.id
      && (!item.participantUnitIds || members.some((u) => u.id === m.unitId || snapshot.rooms?.flatOf.get(u.id)?.id === m.unitId)) && periodDays.reduce((a, d) => a + usedOn(m.id, d), 0) > 0)
      .map((m) => g.lived.filter((d) => counts(m.type, m.unitId, d) && useOf.get(m.id)?.has(d)).length))
    const tenantMisses = gapDays.some((g) => g.ofOwner === 0 && !g.outside && beside(g) > slack) && restIn(periodDays) > 0.001 * (mains.length + snapshot.meters.filter((m) => m.unitId !== null && counts(m.type, m.unitId)).length)
    // Verteilt wird nur, wo wenigstens ein Zähler an einer beteiligten Einheit hängt.  Zeigt der Hauptzähler weniger als die übrigen, gilt er nicht.
    const anyMeter = !item.participantUnitIds || snapshot.meters.some((m) => counts(m.type, m.unitId) && members.some((u) => m.unitId === u.id || m.unitId === snapshot.rooms?.flatOf.get(u.id)?.id))
    // Bewohnt ist sie auch außerhalb der Abrechnungseinheit: Der Hauptzähler misst sie mit.
    const mainIsBasis = !item.meterRest && mainKnows && anyMeter && restIn(periodDays) > -1e-7 && (unmetered.some((u) => gapDays.some((g) => g.unit === u)) || landlordMisses || tenantMisses)
    wholePeriod((day, loads) => {
      // Die Basis bilden alle Wohnungszähler, unabhängig vom Kennzeichen: auch der einer Einheit außerhalb.
      for (const unit of members) for (const m of snapshot.meters) if (m.unitId === unit.id && counts(m.type, m.unitId, day)) spread(loads, unit, day, usedOn(m.id, day))
    })
    // Der Zähler der Wohnung misst die Wohnung, nicht das Zimmer (§ 556a Abs. 1 Satz 2 BGB): Sein Verbrauch im Zeitraum
    // geht auf **alle** Zimmer, nach wirksamer Fläche mal Tagen oder nach Personentagen (leeres Zimmer: eine Person),
    // in Mengen. Der Teil leerer Tage und von Zimmern außerhalb bleibt beim Vermieter und fällt nie auf die übrigen
    // Zimmer (verteilung.md, „Zimmer einer Wohnung“).
    // Ein Zimmer ohne Fläche am geteilten Zähler (#1615)
    const guessed = roomsOf(snapshot, livedIn)
    for (const flatId of rooms.flatIds) {
      // Nimmt an der Position keines ihrer Zimmer teil, geht die Wohnung sie nichts an.
      if (item.participantUnitIds && !rooms.roomsIn(flatId).some((r) => members.includes(r))) continue
      const loads = pools[pools.length - 1]?.loads ?? new Map<string, number>()
      const quantity = days.reduce((a, d) => a + snapshot.meters.filter((m) => m.unitId === flatId && counts(m.type, m.unitId, d)).reduce((b, m) => b + usedOn(m.id, d), 0), 0)
      const parts: Loads = new Map()
      let all = 0
      // Haben weder die Wohnung noch ihre Zimmer eine Fläche, teilen die Zimmer zu gleichen Teilen (**nur im Code**).
      const noArea = rooms.roomsIn(flatId).every((r) => !(guessed.area(r) > 0))
      const sizes = new Map(rooms.roomsIn(flatId).map((r) => [r.id, noArea ? guessed.unitWeight(r) : guessed.area(r)]))
      let [vacantOfOwn, askedDays] = [0, 0]
      for (const day of days) {
        const asked = item.roomSplit === 'persons' && rooms.roomsIn(flatId).some((r) => members.includes(r) && usageOn(r, day) === 'eigen' && r.selfPersons == null && r.kind !== 'gewerbe' && (r.kind === 'wohnung' || isDwellingIn(snapshot, r, periodDays, rooms.area(r))))
        if (asked) askedDays += 1
        for (const room of rooms.roomsIn(flatId)) {
          const inBasis = members.includes(room)
          const holders = holdersOn(snapshot, item, room, day)
          if (holders.length > 1) overlap = true
          for (const h of holders) {
            const weight = item.roomSplit !== 'persons' ? (sizes.get(room.id) ?? 0) : h.tenancy ? personsOn(h.tenancy, day) : h.recipient === 'selfUse' ? Math.max(0, room.selfPersons ?? 0) : isDwellingIn(snapshot, room, periodDays, rooms.area(room)) ? 1 : 0
            add(parts, inBasis ? h.recipient : 'outsideUnit', weight)
            all += weight
            if (asked && inBasis && h.recipient === 'vacancy') vacantOfOwn += weight
          }
          // Überschneiden sich zwei Mietverhältnisse, tragen beide ihren vollen Teil; die Fläche des Zimmers bleibt dieselbe, und der
          // Überschuss steht als negativer Leerstand beim Vermieter. Nach Personen wird neu geteilt.
          if (holders.length > 1 && item.roomSplit !== 'persons') {
            const over = (holders.length - 1) * (sizes.get(room.id) ?? 0)
            add(parts, 'vacancy', -over)
            all -= over
          }
        }
      }
      ownRoomLoad += all > 0 ? (quantity * vacantOfOwn) / all : (quantity * askedDays) / days.length
      // Trägt in der Wohnung niemand Personen, bleibt ihr Verbrauch beim Vermieter, mit ihrem Teil am verteilten Rest (#1475).
      if (all === 0) unassigned += quantity
      if (quantity !== 0 && all > 0) {
        for (const [recipient, part] of parts) add(loads, recipient, (quantity * part) / all)
        flatVacancyLoad += (quantity * (parts.get('vacancy') ?? 0)) / all
      }
    }
    if (item.meterRest) {
      // Bezugszähler und verteilter Rest (verteilung.md, „Bezugszähler und verteilter Rest“, #98; docs/funktionsweise.md,
      // „Allgemeinverbrauch“): Was der Hauptzähler mehr misst als die Zähler dahinter, wird im Verhältnis der Zähler, nach
      // Fläche, Personen oder Einheiten verteilt (auch nur auf bestimmte Wohnungen) oder bleibt beim Vermieter. Im
      // Verhältnis der Zähler nehmen Zähler von Einheiten außerhalb keinen Teil auf. Sind nicht alle bewohnten Einheiten
      // gemessen, wird nicht verteilt.
      if (unmetered.some(occupied)) return { kind: 'noBasis' }
      const loads = pools[pools.length - 1]?.loads ?? new Map<string, number>()
      const measuredLoads = new Map(loads)
      const mainUse = days.reduce((a, d) => a + mainOn(d), 0)
      const behind = days.reduce((a, d) => a + snapshot.meters.filter((m) => m.unitId !== null && counts(m.type, m.unitId, d)).reduce((b, m) => b + usedOn(m.id, d), 0), 0)
      // Zwischenzähler ohne Wohnung: Jeder geht mit seinem Verbrauch an sein Ziel, der Rest ist, was danach noch fehlt.
      let subUse = 0
      for (const sub of item.meterRest.subMeters) {
        const use = days.reduce((a, d) => a + usedOn(sub.meterId, d), 0)
        subUse += use
        if (sub.target === 'landlord') add(loads, 'mainMeterRest', use)
        else if (sub.target === 'selfUse') add(loads, 'selfUse', use)
        else if (sub.target !== 'excluded') {
          const { meterRest: _own, ...plain } = item
          const target = sub.target
          const part = dayByDay(snapshot, { ...plain, key: target.key, amountCents: 1, ...(target.key === 'direct' ? { directUnitId: target.unitIds[0] ?? null, participantUnitIds: null } : { participantUnitIds: target.unitIds }) }, window, target.key === 'area' || target.key === 'units')
          if (part.kind !== 'shares') return { kind: 'noBasis' }
          for (const [recipient, fraction] of part.exact) add(loads, recipient, use * fraction)
        }
      }
      const key = item.meterRest.key
      // Fehlen dem Hauptzähler Tage, gilt dieselbe Hochrechnung wie ohne gewählten Empfänger, ohne Lücke bei den Wohnungen über alle Tage (#1483).
      // Lässt sie sich nicht belegen, bleibt es bei den Zählern; im Verhältnis der Zähler ist das dasselbe.
      const [open, met] = allGapDays.length === 0 ? [periodDays.length, mainDays.size] : [allGapDays.reduce((a, g) => a + g.lived.length, 0), allGapDays.reduce((a, g) => a + g.lived.filter((d) => mainDays.has(d)).length, 0)]
      const rest = short === 0 ? mainUse - behind - subUse : key === 'meter' || short > slack || met < 0.75 * open ? 0
        : measuredRest(days) + extraOf(open, met) * blindPart(allGapDays.length === 0 ? [periodDays] : allGapDays.map((g) => g.lived))
      restIsNegative = rest < -1e-6
      if (key === 'landlord') add(loads, 'mainMeterRest', rest)
      else if (key === 'meter') {
        const inside = [...measuredLoads].filter(([recipient]) => recipient !== 'outsideUnit')
        const sum = inside.reduce((a, [, v]) => a + v, 0) + unassigned
        if (sum === 0) return { kind: 'noBasis' }
        for (const [recipient, v] of inside) add(loads, recipient, (rest * v) / sum)
        ownRoomLoad *= 1 + rest / sum
        unassigned *= 1 + rest / sum
      } else if (key === 'area' || key === 'persons' || key === 'units') {
        // Der Rest geht wie eine eigene Position mit diesem Schlüssel auf seine Empfänger, in Mengen.
        const { meterRest: _rest, ...plain } = item
        const part = dayByDay(snapshot, { ...plain, key, amountCents: 1, ...(item.meterRest.unitIds ? { participantUnitIds: item.meterRest.unitIds } : {}) }, window, key !== 'persons')
        if (part.kind !== 'shares') return { kind: 'noBasis' }
        for (const [recipient, fraction] of part.exact) add(loads, recipient, rest * fraction)
      }
    }
    if (mainIsBasis) {
      // Der Rest des Hauptzählers ist der Verbrauch der Tage ohne Messwert. Geteilt wird er nach Fläche mal Tagen zwischen eigener
      // Zeit (Eigenanteil) und der von Mietern (beim Vermieter). Eine Einheit ohne Fläche zählt mit der Fläche, die ein Tag ohne
      // Messwert bei den übrigen im Durchschnitt hat; hat keine eine Fläche, zählen die Tage (#1469).
      const loads = pools[pools.length - 1]?.loads ?? new Map<string, number>()
      const rest = restIn(days)
      const guess = roomsOf(snapshot, livedIn)
      const sizes = gapDays.filter((g) => guess.area(g.unit) > 0).flatMap((g) => Array.from({ length: g.ownerInWindow + g.tenantInWindow }, () => guess.area(g.unit)))
      const usual = sizes.length === 0 ? 1 : sizes.reduce((a, x) => a + x, 0) / sizes.length
      let [owner, everyone] = [0, 0]
      for (const g of gapDays) {
        const size = guess.area(g.unit) > 0 ? guess.area(g.unit) : usual
        owner += size * g.ownerInWindow
        everyone += size * (g.ownerInWindow + g.tenantInWindow)
      }
      const part = everyone === 0 ? 0 : owner / everyone
      if (part > 0) add(loads, 'selfUse', rest * part)
      if (part < 1) add(loads, 'mainMeterRest', rest * (1 - part))
      selfRestLoad += rest * part
    }
  } else if (item.key === 'devices') {
    // Anzahl der Geräte (docs/funktionsweise.md und ausstattung-dokumente.md, „Schlüssel nach Anzahl der Geräte“):
    // Gerätetage der Art an der Wohnung, nicht vom Mieter eingebaut und nicht in seiner Zuständigkeit. Einbau und
    // Ausbau zählen als Tag mit; steht nur Jahr oder Monat da, ab dessen Erstem bzw. bis zu dessen Letztem. Gehört
    // eine Wohnung nur einen Teil des Zeitraums zur Abrechnung, wird jeder Teil für sich verteilt; ein Teil ganz ohne
    // Geräte geht mit eigenem Grund an den Vermieter.
    const counted = (snapshot.equipment ?? []).filter((e) => e.kind === item.deviceKind && e.ownership !== 'tenant' && e.responsible !== 'tenant' && e.quantity > 0)
    const devicesOn = (u: SnapshotUnit, day: string): number => counted.reduce((a, e) => (e.unitId === u.id
      && (!e.installedOn || day.slice(0, e.installedOn.length) >= e.installedOn) && (!e.removedOn || day.slice(0, e.removedOn.length) <= e.removedOn) ? a + e.quantity : a), 0)
    // Mit `window` (Besitzzeit) wird nicht neu verteilt (steuer.md, „Kauf oder Verkauf im Jahr“): Die Abschnitte und ihre
    // Basis sind die des ganzen Zeitraums, und jeder Empfänger zählt mit seinen Gerätetagen im Fenster. Ein Gerätetag
    // ist im Abschnitt so viel wert wie in der unveränderten Abrechnung (Tage des Abschnitts durch seine Gerätetage);
    // das Verhältnis dieser Teile ist der Anteil. Die Abschnitte nur aus den Tagen des Fensters zu bilden, hieße, den
    // Betrag in der Besitzzeit neu zu verteilen: Geräte, die vor dem Kauf ausgebaut wurden, trügen dann nichts mehr.
    const inWindow = new Set(days)
    const sections: { days: number, full: number, daysInWindow: number, loads: Loads }[] = []
    let basis = ''
    for (const day of periodDays) {
      const now = inside(day)
      const signature = now.map((u) => u.id).join('|')
      if (signature !== basis || sections.length === 0) { sections.push({ days: 0, full: 0, daysInWindow: 0, loads: new Map() }); basis = signature }
      const section = sections[sections.length - 1]
      if (!section) continue
      section.days += 1
      for (const unit of now) section.full += devicesOn(unit, day)
      if (!inWindow.has(day)) continue
      section.daysInWindow += 1
      for (const unit of now) spread(section.loads, unit, day, devicesOn(unit, day))
    }
    if (sections.every((x) => x.full === 0)) return { kind: 'noBasis' }
    for (const x of sections) {
      // Ein Abschnitt ganz ohne Geräte geht mit eigenem Grund an den Vermieter, im Fenster mit seinen Tagen darin.
      if (x.full === 0) { if (x.daysInWindow > 0) pools.push({ weight: x.daysInWindow, loads: new Map([['noDevices', 1]]) }) } else if (total(x.loads) !== 0) pools.push({ weight: x.days * (total(x.loads) / x.full), loads: x.loads })
    }
  }

  if (unassigned !== 0) add(pools[pools.length - 1]?.loads ?? new Map(), 'outsideUnit', unassigned)
  // Fläche und Einheiten: Ein Tag, an dem keine Einheit der Position etwas wiegt (alle ihre Wohnungen gehören nicht zur Abrechnung),
  // bleibt mit seinem Teil beim Vermieter, statt auf die übrigen Tage zu fallen (verteilung.md, „Tage, an denen niemand Personen
  // trägt“, dieselbe Regel). Wiegt an keinem Tag etwas, gibt es keine Verteilbasis.
  if ((item.key === 'area' || item.key === 'units') && pools.some((p) => total(p.loads) !== 0)) for (const p of pools) if (total(p.loads) === 0) add(p.loads, 'vacancy', 1)

  const weights = pools.reduce((a, p) => a + p.weight, 0)
  if (weights === 0 || pools.some((p) => total(p.loads) === 0)) return { kind: 'noBasis' }
  const exact = new Map<string, number>()
  for (const pool of pools) {
    const sum = total(pool.loads)
    for (const [recipient, load] of pool.loads) add(exact, recipient, (item.amountCents * pool.weight / weights) * (load / sum))
  }

  // Hauswarttätigkeiten (docs/entwicklung/mietkonto.md, „Mieter mit Hauswarttätigkeiten“, #830): Erledigt ein Mieter die
  // Arbeit einer so markierten Position selbst, entstehen dafür keine Kosten (§ 1 Abs. 1 BetrKV), und sein Anteil geht
  // für die Tage der Tätigkeit wie „nicht vereinbart“ an den Vermieter: Anteil × Tage der Tätigkeit ÷ seine Tage, beides nur in der
  // Zeit, für die er abgerechnet wird (#1476): vom ersten vermieteten Tag bis zum ersten danach, an dem die Wohnung es nicht ist. Die
  // Tätigkeit gilt ab einem Monat bis einschließlich eines Monats.
  if (item.doneByCaretaker === true && item.category !== HEATING) {
    for (const t of snapshot.tenancies) {
      const share = exact.get(t.id)
      if (share === undefined) continue
      const held = periodDays.filter((d) => t.start <= d && (t.end === null || d <= t.end))
      const unit = snapshot.units.find((u) => u.id === t.unitId)
      const rented = held.map((d) => unit !== undefined && usageOn(unit, d) === 'vermietet')
      const first = rented.indexOf(true)
      const gap = rented.indexOf(false, first)
      const mine = (first < 0 ? [] : held.slice(first, gap < 0 ? undefined : gap)).filter((d) => days.includes(d))
      const working = mine.filter((d) => (t.caretakerTasks ?? []).some((c) => c.task === item.category && c.from <= d.slice(0, 7) && (c.until === undefined || d.slice(0, 7) <= c.until)))
      if (working.length === 0 || mine.length === 0) continue
      const moved = share * (working.length / mine.length)
      add(exact, 'notAgreed', moved)
      exact.set(t.id, share - moved)
    }
  }
  const basis = pools.length === 1 ? total(pools[0]?.loads ?? new Map()) : 0
  return { kind: 'shares', exact, selfRest: basis === 0 ? 0 : item.amountCents * (selfRestLoad / basis), flatVacancy: basis === 0 ? 0 : item.amountCents * (flatVacancyLoad / basis), overlap, ...(daysWithoutPersons === undefined ? {} : { daysWithoutPersons }), ...(gaps ? { gaps } : {}), ...(basis === 0 ? {} : { ownRooms: item.amountCents * (ownRoomLoad / basis) }), ...(restIsNegative ? { negativeRest: true } : {}) }
}

export const isLandlord = (recipient: string): boolean => LANDLORD.has(recipient)

// Reihenfolge der Restcent: der größte Rest zuerst; bei Gleichstand erst der Vermieter, dann die Kennung Zeichen für
// Zeichen. Gleichstand ist, was sich um weniger als `TIE` unterscheidet (zwei gleiche Wohnungen ergeben denselben Rest
// bis auf die letzte Stelle); was zwischen `TIE` und einem Millionstel Cent liegt, gilt als nicht entscheidbar.
const TIE = 1e-9
const byRemainder = (a: { recipient: string, rest: number }, b: { recipient: string, rest: number }): number =>
  (Math.abs(a.rest - b.rest) >= TIE ? b.rest - a.rest : Number(isLandlord(b.recipient)) - Number(isLandlord(a.recipient)) || (a.recipient < b.recipient ? -1 : 1))

// Die eine Rundungsregel (verteilung.md, „Eine Rundungsregel für jede Verteilung“, #202): Hare, größter Rest, über
// alle Empfänger zugleich. Jede Zeile ist ihr genauer Wert ab- oder aufgerundet, bei einer Gutschrift spiegelbildlich;
// bei Gleichstand erst der Vermieter, dann die Kennung Zeichen für Zeichen. `ambiguous`: Zwei Reste liegen so nah
// beieinander, dass Gleitkommarauschen entscheidet, wer den Cent bekommt; dann sagt die Rechnung nichts über den einzelnen Cent.
export function roundDayByDay(amountCents: number, exact: ReadonlyMap<string, number>): { cents: Map<string, number>, ambiguous: boolean } {
  const sign = amountCents < 0 ? -1 : 1
  // Eine Zeile gegen das Vorzeichen der Position gibt es nur bei einem Fehler im Bestand (überschneidende
  // Mietverhältnisse: der Leerstand wird negativ); wie sie zu runden ist, sagt die Regel nicht.
  const against = [...exact.values()].some((v) => v * sign < -1e-7)
  const lines = [...exact].map(([recipient, value]) => {
    const size = Math.abs(value)
    const near = Math.round(size)
    // Ein Wert, der nur durch Rauschen neben einer ganzen Zahl liegt, ist diese Zahl.
    const clean = Math.abs(size - near) < 1e-7 ? near : size
    return { recipient, floor: Math.floor(clean), rest: clean - Math.floor(clean) }
  })
  let open = Math.abs(amountCents) - lines.reduce((a, l) => a + l.floor, 0)
  const order = [...lines].sort(byRemainder)
  let ambiguous = against
  const cents = new Map(lines.map((l) => [l.recipient, l.floor]))
  order.forEach((line, k) => {
    if (open <= 0) return
    if (line.rest === 0) { ambiguous = true; return }
    cents.set(line.recipient, line.floor + 1)
    open--
    const next = order[k + 1]
    if (open === 0 && next && line.rest - next.rest >= TIE && line.rest - next.rest < 1e-6) ambiguous = true
  })
  if (open > 0) ambiguous = true
  for (const [recipient, value] of cents) cents.set(recipient, value === 0 ? 0 : sign * value)
  return { cents, ambiguous }
}

// Der Lohnanteil nach § 35a innerhalb der gerundeten Kostenanteile (verteilung.md, „§35a-Lohn wird innerhalb der
// Kostenanteile verteilt“): je Zeile Lohn × genauer Anteil ÷ Betrag, ab- oder aufgerundet nach dem größten Rest, nie
// über dem Kostenanteil, zusammen genau der Lohn. `ambiguous`: Gleichstand zweier Reste, oder eine Zeile stößt an ihren
// Kostenanteil (was dann mit dem übrigen Cent geschieht, sagt die Doku nicht).
export function roundLaborDayByDay(laborCents: number, amountCents: number, exact: ReadonlyMap<string, number>, shareCents: ReadonlyMap<string, number>): { cents: Map<string, number>, ambiguous: boolean } {
  const lines = [...exact].map(([recipient, value]) => {
    const size = Math.max(0, (laborCents * value) / amountCents)
    const near = Math.round(size)
    const clean = Math.abs(size - near) < 1e-7 ? near : size
    return { recipient, floor: Math.floor(clean), rest: clean - Math.floor(clean), cap: Math.max(0, shareCents.get(recipient) ?? 0) }
  })
  let ambiguous = lines.some((l) => l.floor > l.cap)
  let open = laborCents - lines.reduce((a, l) => a + l.floor, 0)
  const order = [...lines].sort(byRemainder)
  const cents = new Map(lines.map((l) => [l.recipient, l.floor]))
  order.forEach((line, k) => {
    if (open <= 0) return
    if (line.rest === 0 || line.floor + 1 > line.cap) { ambiguous = true; return }
    cents.set(line.recipient, line.floor + 1)
    open--
    const next = order[k + 1]
    if (open === 0 && next && line.rest - next.rest >= TIE && line.rest - next.rest < 1e-6) ambiguous = true
  })
  if (open > 0) ambiguous = true
  return { cents, ambiguous }
}

// ---------- Vorauszahlung ----------

// Die Stufe einer Staffel „ab Monat“, die in einem Monat gilt; vor der ersten Stufe 0.
function rateIn(steps: readonly { from: string, monthlyCents: number }[] | undefined, month: string): number {
  let rate = 0
  let since = ''
  for (const step of steps ?? []) if (step.from <= month && step.from >= since) { rate = step.monthlyCents; since = step.from }
  return rate
}

// Soll der Vorauszahlung eines Mietverhältnisses im Zeitraum (verteilung.md, „Die Monatsregel“, #311): Ein Monat
// zählt, sobald das Mietverhältnis an einem seiner Tage besteht; im angebrochenen Monat Rate × Tage ÷ Tage des Monats,
// je Monat kaufmännisch gerundet, eine getrennte Heizstaffel für sich (Auslegung nach Kalendertagen, docs/funktionsweise.md:
// „17 von 31 Tagen“). Die tatsächlich gezahlte Vorauszahlung des Zeitraums (`prepaymentOverrides`, je Zeitraum) geht
// vor, denn anzusetzen ist das Geleistete (BGH VIII ZR 240/10, Rn. 16; verteilung.md, „Staffeln statt Neuanlage“).
export function prepaymentDayByDay(tenancy: SnapshotTenancy, from: string, to: string, periodKey?: string): { cents: number, heatingCents: number } {
  const daysIn = new Map<string, number>()
  for (const day of eachDay(from, to)) {
    if (day < tenancy.start || (tenancy.end !== null && day > tenancy.end)) continue
    daysIn.set(day.slice(0, 7), (daysIn.get(day.slice(0, 7)) ?? 0) + 1)
  }
  let [cold, heating] = [0, 0]
  for (const [month, n] of daysIn) {
    cold += Math.round((rateIn(tenancy.prepayments, month) * n) / daysInMonthOf(month))
    heating += Math.round((rateIn(tenancy.heatingPrepayments, month) * n) / daysInMonthOf(month))
  }
  const paid = periodKey === undefined ? undefined : tenancy.prepaymentOverrides?.[periodKey]
  if (paid !== undefined) cold = paid
  return { cents: cold + heating, heatingCents: heating }
}
