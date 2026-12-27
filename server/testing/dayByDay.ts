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
// - Bezugszähler, der nicht der Hauptzähler ist, Zwischenzähler und der Rest als Eigenanteil (`meterRest`)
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

export type DayByDayResult =
  // Je Empfänger sein genauer Anteil in Cent, ungerundet.
  // `selfRest`: der Teil des Eigenanteils, der aus dem Rest des Hauptzählers stammt (für die benannte Ausnahme #1351).
  // `flatVacancy`: der Teil des Leerstands, der auf leere Tage von Zimmern am Zähler ihrer Wohnung entfällt (für den
  // dort benannten Befund).
  // `overlap`: An dieser Position tragen an wenigstens einem Tag zwei Mietverhältnisse dieselbe Einheit.
  // `daysWithoutPersons`: beim Personenschlüssel die Tage des Zeitraums, an denen niemand Personen trägt (#1421).
  | { kind: 'shares', exact: Map<string, number>, selfRest: number, flatVacancy: number, overlap: boolean, daysWithoutPersons?: number }
  // Die Position hat an keinem Tag eine Verteilbasis; der Kern verteilt sie dann nicht.
  | { kind: 'noBasis' }

// Was der Rechner rechnet; alles andere lässt der Test aus und zählt es.
export function supports(snapshot: Snapshot, item: SnapshotCostItem): boolean {
  if (NOT_ALLOCABLE.includes(item.category)) return false
  if (item.key === 'heatingSystem') return false
  if (item.fuelDeliveryId) return false
  // Vorwegabzug für Gewerbe: nicht mit Zimmern, nicht nach Geräten, und nur, wenn es an irgendeinem Tag Gewerbe gibt.
  if (item.commercialShare) {
    if (snapshot.rooms || item.key === 'devices' || item.participantUnitIds) return false
    const days = eachDay(snapshot.period.from, snapshot.period.to)
    if (!snapshot.units.some((u) => days.some((d) => kindOn(u, d) === 'gewerbe'))) return false
  }
  // Verteilter Rest nur am Hauptzähler, ohne Zwischenzähler, und nicht als Eigenanteil (dessen Zulässigkeit hängt an
  // Regeln, die nur im Code stehen).
  const rest = item.meterRest
  if (rest && (rest.referenceMeterId !== null || rest.behindMeterIds !== null || rest.subMeters.length > 0 || rest.key === 'selfUse' || rest.key === 'standard')) return false
  if (rest && snapshot.rooms) return false
  return true
}

type Loads = Map<string, number>
const add = (loads: Loads, recipient: string, value: number): void => { if (value !== 0) loads.set(recipient, (loads.get(recipient) ?? 0) + value) }
const total = (loads: Loads): number => [...loads.values()].reduce((a, b) => a + b, 0)

// Ein Topf: ein Teil des Betrags (nach `weight`), der unter den Empfängern nach ihrer Last geteilt wird.
type Pool = { weight: number, loads: Loads }

// Wohnung im Sinne des Personenschlüssels: was Fläche hat oder im Zeitraum bewohnt ist (verteilung.md, „Leerstand beim
// Personenschlüssel“). Eine leere Garage ohne Fläche ist kein Leerstand; eine Einheit ohne eingetragene Fläche, in der
// im Zeitraum jemand wohnt, ist nach dem Auszug dagegen eine leere Wohnung. Sonst trügen die übrigen Mieter ihren
// Anteil für die leeren Tage mit, und das Leerstandsrisiko liegt beim Vermieter (BGH VIII ZR 159/05).
export function isDwellingIn(snapshot: Snapshot, unit: SnapshotUnit, days: readonly string[], area = unit.areaM2): boolean {
  if (area > 0) return true
  return days.some((d) => (usageOn(unit, d) === 'eigen' ? (unit.selfPersons ?? 0) > 0
    : usageOn(unit, d) === 'vermietet' && tenanciesOn(snapshot, unit.id, d).some((t) => personsOn(t, d) > 0)))
}

// Zimmer einer Wohnung (verteilung.md, „Zimmer einer Wohnung“, #573), aus den gespeicherten Angaben gerechnet und nicht
// aus der Sicht des Schnappschusses übernommen: Ein Zimmer zählt mit dem Anteil an der Fläche der Wohnung, den es an
// den Zimmerflächen hat (fehlt die Fläche der Wohnung, mit seiner eigenen; sind alle Zimmerflächen 0, zu gleichen
// Teilen). Beim Schlüssel „Einheiten“ zählt die Wohnung einmal, also jedes Zimmer mit diesem Anteil; ebenso gehen die
// Miteigentumsanteile der Wohnung auf die Zimmer. Die Wohnung selbst steht in keiner Verteilbasis.
function roomsOf(snapshot: Snapshot) {
  const flatOf = snapshot.rooms?.flatOf ?? new Map<string, SnapshotUnit>()
  const raw = (u: SnapshotUnit): number => snapshot.rooms?.rawArea.get(u.id) ?? 0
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
    area: (u: SnapshotUnit): number => { const flat = flatOf.get(u.id); return !flat ? u.areaM2 : flat.areaM2 > 0 ? flat.areaM2 * share(u) : raw(u) },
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

// `window`: nur diese Tage des Zeitraums zählen (für die Besitzzeit bei Kauf oder Verkauf im Jahr, docs/entwicklung/
// steuer.md: Jeder Empfänger zählt mit dem Teil seiner Menge in der Besitzzeit, das Verhältnis dieser Teile ist der Anteil).
export function dayByDay(snapshot: Snapshot, item: SnapshotCostItem, window?: { from: string, to: string }): DayByDayResult {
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
    const sides: { amount: number, loads: Loads }[] = [{ amount: deducted, loads: new Map() }, { amount: item.amountCents - deducted, loads: new Map() }]
    let overlap = false
    for (const day of days) {
      for (const unit of snapshot.units) {
        if (usageOn(unit, day) === 'ausgenommen') continue
        const shop = kindOn(unit, day) === 'gewerbe'
        const side = sides[shop ? 0 : 1]
        if (!side) continue
        const holders = holdersOn(snapshot, item, unit, day)
        if (holders.length > 1) overlap = true
        for (const h of holders) {
          const weight = item.key === 'units' ? 1 : shop || item.key === 'area' ? unit.areaM2
            : h.tenancy ? personsOn(h.tenancy, day) : h.recipient === 'selfUse' ? Math.max(0, unit.selfPersons ?? 0) : isDwellingIn(snapshot, unit, periodDays) ? 1 : 0
          add(side.loads, h.recipient, weight)
        }
      }
    }
    if (sides.some((x) => x.amount !== 0 && total(x.loads) === 0)) return { kind: 'noBasis' }
    const exact = new Map<string, number>()
    for (const x of sides) for (const [recipient, load] of x.loads) add(exact, recipient, x.amount * (load / total(x.loads)))
    return { kind: 'shares', exact, selfRest: 0, flatVacancy: 0, overlap }
  }
  const rooms = roomsOf(snapshot)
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
  let flatVacancyLoad = 0
  // Schlüssel, bei denen jeder Tag seinen Teil des Betrags unter den an diesem Tag Beteiligten teilt (§ 556a Abs. 1
  // BGB: Fläche; Einheiten und Gemeinschaft ebenso). Wechselt eine Einheit zwischen drinnen und außerhalb, verteilt
  // der Kern diese drei „je Abschnitt“ (verteilung.md, „Nutzungswechsel“); Tag für Tag ist das dasselbe.
  // `wholeFlat`: Die Wohnung mit Zimmern zählt einmal, solange eines ihrer Zimmer in der Basis ist; der Teil eines
  // ausgenommenen Zimmers bleibt dann beim Vermieter und fällt nicht auf die übrigen (Hinweis `rooms.outside-basis`).
  const perDay = (weightOf: (unit: SnapshotUnit) => number, wholeFlat = false): void => {
    for (const day of days) {
      const loads: Loads = new Map()
      const now = inside(day)
      for (const unit of now) spread(loads, unit, day, weightOf(unit))
      if (wholeFlat) {
        for (const flatId of rooms.flatIds) {
          const all = rooms.roomsIn(flatId)
          if (all.some((r) => now.includes(r))) for (const r of all) if (members.includes(r) && !now.includes(r)) add(loads, 'outsideUnit', weightOf(r))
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
    // Hauptzähler: ohne Einheit, derselben Art, kein Zähler der Heizanlage und keiner „für einen Teil des Hauses“.
    const mains = snapshot.meters.filter((m) => m.unitId === null && m.type === item.meterType && !m.heatingPlantId && m.scope !== 'common')
    // Fehlt einer bewohnten Einheit der Zähler, wird der Hauptzähler zur Basis; mit Teilnehmern nie (verteilung.md,
    // „Verbrauchsschlüssel“, #116). Bewohnt: an einem Tag des Zeitraums vermietet oder selbstgenutzt.
    const occupied = (u: SnapshotUnit): boolean => periodDays.some((d) => holdersOn(snapshot, item, u, d).some((h) => h.recipient !== 'vacancy' && h.recipient !== 'outsideUnit'))
    // Der Zähler einer Wohnung mit Zimmern misst alle ihre Zimmer; ihnen fehlt dann kein Zähler.
    const flatMeters = (flatId: string) => snapshot.meters.filter((m) => m.unitId === flatId && m.type === item.meterType && read(m.id))
    const measuredByFlat = (u: SnapshotUnit): boolean => flatMeters(snapshot.rooms?.flatOf.get(u.id)?.id ?? '').length > 0
    const unmetered = snapshot.units.filter((u) => !rooms.isFlat(u) && unitMeters(u).length === 0 && !measuredByFlat(u) && !(u.noConnection ?? []).some((t) => t === item.meterType))
    const mainIsBasis = !item.meterRest && !item.participantUnitIds && mains.length > 0 && unmetered.some(occupied)
    wholePeriod((day, loads) => {
      // Die Basis bilden alle Wohnungszähler, unabhängig vom Kennzeichen: auch der einer Einheit außerhalb.
      for (const unit of members) for (const m of unitMeters(unit)) spread(loads, unit, day, usedOn(m.id, day))
    })
    // Der Zähler der Wohnung misst die Wohnung, nicht das Zimmer (§ 556a Abs. 1 Satz 2 BGB): Sein Verbrauch im Zeitraum
    // geht auf **alle** Zimmer, nach wirksamer Fläche mal Tagen oder nach Personentagen (leeres Zimmer: eine Person),
    // in Mengen. Der Teil leerer Tage und von Zimmern außerhalb bleibt beim Vermieter und fällt nie auf die übrigen
    // Zimmer (verteilung.md, „Zimmer einer Wohnung“).
    for (const flatId of rooms.flatIds) {
      const loads = pools[pools.length - 1]?.loads ?? new Map<string, number>()
      const quantity = days.reduce((a, d) => a + flatMeters(flatId).reduce((b, m) => b + usedOn(m.id, d), 0), 0)
      const parts: Loads = new Map()
      // Haben weder die Wohnung noch ihre Zimmer eine Fläche, teilen die Zimmer zu gleichen Teilen (**nur im Code**).
      const noArea = rooms.roomsIn(flatId).every((r) => !(rooms.area(r) > 0))
      for (const day of days) {
        for (const room of rooms.roomsIn(flatId)) {
          const inBasis = members.includes(room)
          for (const h of holdersOn(snapshot, item, room, day)) {
            const weight = item.roomSplit !== 'persons' ? (noArea ? rooms.unitWeight(room) : rooms.area(room)) : h.tenancy ? personsOn(h.tenancy, day) : h.recipient === 'selfUse' ? Math.max(0, room.selfPersons ?? 0) : isDwellingIn(snapshot, room, periodDays, rooms.area(room)) ? 1 : 0
            add(parts, inBasis ? h.recipient : 'outsideUnit', weight)
          }
        }
      }
      const all = total(parts)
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
      const mainUse = days.reduce((a, d) => a + mains.reduce((b, m) => b + usedOn(m.id, d), 0), 0)
      const behind = days.reduce((a, d) => a + snapshot.meters.filter((m) => m.unitId !== null && m.type === item.meterType).reduce((b, m) => b + usedOn(m.id, d), 0), 0)
      const rest = mainUse - behind
      const key = item.meterRest.key
      if (key === 'landlord') add(loads, 'mainMeterRest', rest)
      else if (key === 'meter') {
        const inside = [...loads].filter(([recipient]) => recipient !== 'outsideUnit')
        const sum = inside.reduce((a, [, v]) => a + v, 0)
        if (sum === 0) return { kind: 'noBasis' }
        for (const [recipient, v] of inside) add(loads, recipient, (rest * v) / sum)
      } else if (key === 'area' || key === 'persons' || key === 'units') {
        // Der Rest geht wie eine eigene Position mit diesem Schlüssel auf seine Empfänger, in Mengen.
        const { meterRest: _rest, ...plain } = item
        const part = dayByDay(snapshot, { ...plain, key, amountCents: 1, ...(item.meterRest.unitIds ? { participantUnitIds: item.meterRest.unitIds } : {}) }, window)
        if (part.kind !== 'shares') return { kind: 'noBasis' }
        for (const [recipient, fraction] of part.exact) add(loads, recipient, rest * fraction)
      }
    }
    if (mainIsBasis) {
      // Der Rest des Hauptzählers ist der Verbrauch der Einheiten ohne Zähler: bei Eigennutzung Eigenanteil, bei einer
      // vermieteten Wohnung beim Vermieter. Er ist je Tag Eigenanteil, an dem alle Einheiten ohne Zähler selbstgenutzt
      // sind (verteilung.md, „Nutzungswechsel“, als Auslegung benannt): Die Menge gilt als gleichmäßig über den Zeitraum.
      const loads = pools[pools.length - 1]?.loads ?? new Map<string, number>()
      const mainUse = days.reduce((a, d) => a + mains.reduce((b, m) => b + usedOn(m.id, d), 0), 0)
      const rest = mainUse - total(loads)
      for (const day of days) {
        const self = unmetered.every((u) => usageOn(u, day) === 'eigen')
        add(loads, self ? 'selfUse' : 'mainMeterRest', rest / days.length)
        if (self) selfRestLoad += rest / days.length
      }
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

  const weights = pools.reduce((a, p) => a + p.weight, 0)
  if (weights === 0 || pools.some((p) => total(p.loads) === 0)) return { kind: 'noBasis' }
  const exact = new Map<string, number>()
  for (const pool of pools) {
    const sum = total(pool.loads)
    for (const [recipient, load] of pool.loads) add(exact, recipient, (item.amountCents * pool.weight / weights) * (load / sum))
  }

  // Hauswarttätigkeiten (docs/entwicklung/mietkonto.md, „Mieter mit Hauswarttätigkeiten“, #830): Erledigt ein Mieter die
  // Arbeit einer so markierten Position selbst, entstehen dafür keine Kosten (§ 1 Abs. 1 BetrKV), und sein Anteil geht
  // für die Tage der Tätigkeit wie „nicht vereinbart“ an den Vermieter: Anteil × Tage der Tätigkeit ÷ seine Tage im
  // Zeitraum. Die Tätigkeit gilt ab einem Monat bis einschließlich eines Monats.
  if (item.doneByCaretaker === true && item.category !== HEATING) {
    for (const t of snapshot.tenancies) {
      const share = exact.get(t.id)
      if (share === undefined) continue
      const mine = days.filter((d) => t.start <= d && (t.end === null || d <= t.end))
      const working = mine.filter((d) => (t.caretakerTasks ?? []).some((c) => c.task === item.category && c.from <= d.slice(0, 7) && (c.until === undefined || d.slice(0, 7) <= c.until)))
      if (working.length === 0 || mine.length === 0) continue
      const moved = share * (working.length / mine.length)
      add(exact, 'notAgreed', moved)
      exact.set(t.id, share - moved)
    }
  }
  const basis = pools.length === 1 ? total(pools[0]?.loads ?? new Map()) : 0
  return { kind: 'shares', exact, selfRest: basis === 0 ? 0 : item.amountCents * (selfRestLoad / basis), flatVacancy: basis === 0 ? 0 : item.amountCents * (flatVacancyLoad / basis), overlap, ...(daysWithoutPersons === undefined ? {} : { daysWithoutPersons }) }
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
