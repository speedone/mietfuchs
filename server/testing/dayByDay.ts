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
// - § 35a innerhalb der Anteile (Lohnanteil)
// - Vorwegabzug für Gewerbe
// Dazu, weil der Test sie nicht erzeugt: Einzelbeträge (`amounts`, sie haben kein Zeitmaß), Zimmer einer Wohnung,
// ein anders verteilter Rest des Bezugszählers (`meterRest`), nicht vereinbarte Positionen, Hauswarttätigkeiten,
// sich überschneidende Mietverhältnisse und Mietverhältnisse in einer Zeit ohne Vermietung. `supports` sagt, was geht.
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

// Das Mietverhältnis der Einheit am Tag; `end: null` ist offen (verteilung.md, „Zeiträume“).
export function tenancyOn(snapshot: Snapshot, unitId: string, day: string): SnapshotTenancy | null {
  const found = snapshot.tenancies.filter((t) => t.unitId === unitId && t.start <= day && (t.end === null || day <= t.end))
  if (found.length > 1) throw new Error(`Zwei Mietverhältnisse in ${unitId} am ${day}: Das rechnet der unabhängige Rechner nicht.`)
  return found[0] ?? null
}

// Die Empfänger einer Verteilung. Mieter mit Abrechnung stehen unter ihrer Kennung, alles Übrige trägt der Vermieter,
// je Grund eine Zeile (verteilung.md, „Eine Rundungsregel“; die Namen der Gründe sind die des Modells, `LandlordReason`).
export type LandlordRecipient = 'selfUse' | 'vacancy' | 'flatRate' | 'inclusive' | 'outsideUnit' | 'customRest' | 'mainMeterRest' | 'noDevices'
const LANDLORD: ReadonlySet<string> = new Set<LandlordRecipient>(['selfUse', 'vacancy', 'flatRate', 'inclusive', 'outsideUnit', 'customRest', 'mainMeterRest', 'noDevices'])

const HEATING = 'Heizung und Warmwasser'
// Wer den Anteil einer Einheit an einem Tag trägt. Pauschale und Inklusivmiete bleiben in der Verteilbasis, ihr Anteil
// fällt dem Vermieter zu; für die Kostenart „Heizung und Warmwasser“ gilt das Heizmodell (verteilung.md, „Mietmodell“).
export function holderOn(snapshot: Snapshot, item: SnapshotCostItem, unit: SnapshotUnit, day: string): { recipient: string, tenancy: SnapshotTenancy | null } {
  const usage = usageOn(unit, day)
  if (usage === 'ausgenommen') return { recipient: 'outsideUnit', tenancy: null }
  if (usage === 'eigen') return { recipient: 'selfUse', tenancy: null }
  const tenancy = tenancyOn(snapshot, unit.id, day)
  if (tenancy === null) return { recipient: 'vacancy', tenancy: null }
  const model = item.category === HEATING ? tenancy.heatingModel : tenancy.costModel
  if (model === 'flatRate' || model === 'inclusive') return { recipient: model, tenancy }
  return { recipient: tenancy.id, tenancy }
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
  | { kind: 'shares', exact: Map<string, number> }
  // Die Position hat an keinem Tag eine Verteilbasis; der Kern verteilt sie dann nicht.
  | { kind: 'noBasis' }

// Was der Rechner rechnet; alles andere lässt der Test aus und zählt es.
export function supports(snapshot: Snapshot, item: SnapshotCostItem): boolean {
  if (['Nicht umlagefähig', 'Zuführung Erhaltungsrücklage', 'Entnahme Erhaltungsrücklage'].includes(item.category)) return false
  if (item.key === 'amounts' || item.key === 'heatingSystem') return false
  if (item.meterRest || item.commercialShare || item.doneByCaretaker || item.fuelDeliveryId) return false
  if ((item.notAgreedTenancyIds ?? []).length > 0) return false
  if (item.serviceFrom !== undefined || item.serviceTo !== undefined) return false
  if (snapshot.rooms || snapshot.units.some((u) => u.parentUnitId)) return false
  return true
}

type Loads = Map<string, number>
const add = (loads: Loads, recipient: string, value: number): void => { if (value !== 0) loads.set(recipient, (loads.get(recipient) ?? 0) + value) }
const total = (loads: Loads): number => [...loads.values()].reduce((a, b) => a + b, 0)

// Ein Topf: ein Teil des Betrags (nach `weight`), der unter den Empfängern nach ihrer Last geteilt wird.
type Pool = { weight: number, loads: Loads }

export function dayByDay(snapshot: Snapshot, item: SnapshotCostItem): DayByDayResult {
  const days = eachDay(snapshot.period.from, snapshot.period.to)
  // Verteilbasis: alle Einheiten, mit Teilnehmern nur diese (verteilung.md, „Verteilbasis je Position“).
  const members = snapshot.units.filter((u) => !item.participantUnitIds || item.participantUnitIds.includes(u.id))
  const degree = byDegreeDays(snapshot, item)
  // Was ein Tag vom Betrag trägt: jeder Tag gleich viel, nach Gradtagen seinen Tageswert.
  const dayWeight = (day: string): number => (degree ? degreeOn(day) : 1)
  const holder = (unit: SnapshotUnit, day: string) => holderOn(snapshot, item, unit, day)
  const inside = (day: string): SnapshotUnit[] => members.filter((u) => usageOn(u, day) !== 'ausgenommen')

  const pools: Pool[] = []
  // Schlüssel, bei denen jeder Tag seinen Teil des Betrags unter den an diesem Tag Beteiligten teilt (§ 556a Abs. 1
  // BGB: Fläche; Einheiten und Gemeinschaft ebenso). Wechselt eine Einheit zwischen drinnen und außerhalb, verteilt
  // der Kern diese drei „je Abschnitt“ (verteilung.md, „Nutzungswechsel“); Tag für Tag ist das dasselbe.
  const perDay = (weightOf: (unit: SnapshotUnit) => number): void => {
    for (const day of days) {
      const loads: Loads = new Map()
      for (const unit of inside(day)) add(loads, holder(unit, day).recipient, weightOf(unit))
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

  if (item.key === 'area') perDay((u) => u.areaM2)
  else if (item.key === 'units') perDay(() => 1)
  else if (item.key === 'external') {
    // Laut Gemeinschaftsabrechnung: Die Position trägt den eigenen Anteil, verteilt wird nach Miteigentumsanteilen,
    // Fläche oder 1 je Wohnung (verteilung.md, „Verteilbasis je Position“).
    const measure = item.externalBasis?.measure
    perDay((u) => (measure === 'mea' ? u.mea ?? 0 : measure === 'area' ? u.areaM2 : 1))
  } else if (item.key === 'persons') {
    // Personentage (docs/funktionsweise.md: „personentagesgenau, inkl. Personen-Staffel“): Mieter mit ihrer Staffel,
    // Eigennutzung mit den eigenen Personen, eine leere Wohnung mit einer Person je Tag (#177, Auslegung an genau
    // einer Stelle, verteilung.md, „Leerstand beim Personenschlüssel“; Wohnung ist, was Fläche hat). Außerhalb zählt nicht.
    wholePeriod((day, loads) => {
      for (const unit of inside(day)) {
        const h = holder(unit, day)
        const persons = h.tenancy ? personsOn(h.tenancy, day) : h.recipient === 'selfUse' ? Math.max(0, unit.selfPersons ?? 0) : unit.areaM2 > 0 ? 1 : 0
        add(loads, h.recipient, persons)
      }
    })
  } else if (item.key === 'direct') {
    // Direktzuordnung: Die eine Einheit trägt jeden Tag alles. Ist sie an einem Tag außerhalb, steht der Tag unter
    // „außerhalb“ beim Vermieter und fällt nicht auf die übrigen Tage (**nur im Code**).
    const unit = snapshot.units.find((u) => u.id === item.directUnitId)
    if (unit) wholePeriod((day, loads) => add(loads, holder(unit, day).recipient, dayWeight(day)))
  } else if (item.key === 'custom') {
    // Vereinbarte Anteile: Prozente absolut; was unter 100 % fehlt, trägt der Vermieter (verteilung.md,
    // „Umlageschlüssel“). Der Anteil einer Einheit außerhalb steht unter „außerhalb“ (**nur im Code**).
    const percent = (u: SnapshotUnit): number => item.customShares?.[u.id] ?? 0
    const rest = 100 - members.reduce((a, u) => a + percent(u), 0)
    wholePeriod((day, loads) => {
      for (const unit of members) add(loads, holder(unit, day).recipient, percent(unit) * dayWeight(day))
      if (rest > 0) add(loads, 'customRest', rest * dayWeight(day))
    })
  } else if (item.key === 'meter') {
    const unitMeters = (u: SnapshotUnit) => snapshot.meters.filter((m) => m.unitId === u.id && m.type === item.meterType)
    const useOf = new Map(snapshot.meters.map((m) => [m.id, consumptionByDay(snapshot.readings.filter((r) => r.meterId === m.id))]))
    const usedOn = (meterId: string, day: string): number => useOf.get(meterId)?.get(day) ?? 0
    // Hauptzähler: ohne Einheit, derselben Art, kein Zähler der Heizanlage und keiner „für einen Teil des Hauses“.
    const mains = snapshot.meters.filter((m) => m.unitId === null && m.type === item.meterType && !m.heatingPlantId && m.scope !== 'common')
    // Fehlt einer bewohnten Einheit der Zähler, wird der Hauptzähler zur Basis; mit Teilnehmern nie (verteilung.md,
    // „Verbrauchsschlüssel“, #116). Bewohnt: an einem Tag des Zeitraums vermietet oder selbstgenutzt.
    const occupied = (u: SnapshotUnit): boolean => days.some((d) => { const r = holder(u, d).recipient; return r !== 'vacancy' && r !== 'outsideUnit' })
    const unmetered = snapshot.units.filter((u) => unitMeters(u).length === 0 && !(u.noConnection ?? []).some((t) => t === item.meterType))
    const mainIsBasis = !item.participantUnitIds && mains.length > 0 && unmetered.some(occupied)
    wholePeriod((day, loads) => {
      // Die Basis bilden alle Wohnungszähler, unabhängig vom Kennzeichen: auch der einer Einheit außerhalb.
      for (const unit of members) for (const m of unitMeters(unit)) add(loads, holder(unit, day).recipient, usedOn(m.id, day))
    })
    if (mainIsBasis) {
      // Der Rest des Hauptzählers ist der Verbrauch der Einheiten ohne Zähler: bei Eigennutzung Eigenanteil, bei einer
      // vermieteten Wohnung beim Vermieter. Er ist je Tag Eigenanteil, an dem alle Einheiten ohne Zähler selbstgenutzt
      // sind (verteilung.md, „Nutzungswechsel“, als Auslegung benannt): Die Menge gilt als gleichmäßig über den Zeitraum.
      const loads = pools[pools.length - 1]?.loads ?? new Map<string, number>()
      const mainUse = days.reduce((a, d) => a + mains.reduce((b, m) => b + usedOn(m.id, d), 0), 0)
      const rest = mainUse - total(loads)
      for (const day of days) add(loads, unmetered.every((u) => usageOn(u, day) === 'eigen') ? 'selfUse' : 'mainMeterRest', rest / days.length)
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
    let basis = ''
    for (const day of days) {
      const now = inside(day)
      const signature = now.map((u) => u.id).join('|')
      if (signature !== basis || pools.length === 0) { pools.push({ weight: 0, loads: new Map() }); basis = signature }
      const pool = pools[pools.length - 1]
      if (!pool) continue
      pool.weight += 1
      for (const unit of now) add(pool.loads, holder(unit, day).recipient, devicesOn(unit, day))
    }
    if (pools.every((p) => total(p.loads) === 0)) return { kind: 'noBasis' }
    for (const p of pools) if (total(p.loads) === 0) p.loads.set('noDevices', 1)
  }

  const weights = pools.reduce((a, p) => a + p.weight, 0)
  if (weights === 0 || pools.some((p) => total(p.loads) === 0)) return { kind: 'noBasis' }
  const exact = new Map<string, number>()
  for (const pool of pools) {
    const sum = total(pool.loads)
    for (const [recipient, load] of pool.loads) exact.set(recipient, (exact.get(recipient) ?? 0) + (item.amountCents * pool.weight / weights) * (load / sum))
  }
  return { kind: 'shares', exact }
}

export const isLandlord = (recipient: string): boolean => LANDLORD.has(recipient)

// Die eine Rundungsregel (verteilung.md, „Eine Rundungsregel für jede Verteilung“, #202): Hare, größter Rest, über
// alle Empfänger zugleich. Jede Zeile ist ihr genauer Wert ab- oder aufgerundet, bei einer Gutschrift spiegelbildlich;
// bei Gleichstand erst der Vermieter, dann die Kennung Zeichen für Zeichen. `ambiguous`: Zwei Reste liegen so nah
// beieinander, dass Gleitkommarauschen entscheidet, wer den Cent bekommt; dann sagt die Rechnung nichts über den einzelnen Cent.
export function roundDayByDay(amountCents: number, exact: ReadonlyMap<string, number>): { cents: Map<string, number>, ambiguous: boolean } {
  const sign = amountCents < 0 ? -1 : 1
  const lines = [...exact].map(([recipient, value]) => {
    const size = Math.abs(value)
    const near = Math.round(size)
    // Ein Wert, der nur durch Rauschen neben einer ganzen Zahl liegt, ist diese Zahl.
    const clean = Math.abs(size - near) < 1e-7 ? near : size
    return { recipient, floor: Math.floor(clean), rest: clean - Math.floor(clean) }
  })
  let open = Math.abs(amountCents) - lines.reduce((a, l) => a + l.floor, 0)
  const order = [...lines].sort((a, b) => b.rest - a.rest || Number(isLandlord(b.recipient)) - Number(isLandlord(a.recipient)) || (a.recipient < b.recipient ? -1 : 1))
  let ambiguous = false
  const cents = new Map(lines.map((l) => [l.recipient, l.floor]))
  order.forEach((line, k) => {
    if (open <= 0) return
    if (line.rest === 0) { ambiguous = true; return }
    cents.set(line.recipient, line.floor + 1)
    open--
    const next = order[k + 1]
    if (open === 0 && next && line.rest - next.rest < 1e-6) ambiguous = true
  })
  if (open > 0) ambiguous = true
  for (const [recipient, value] of cents) cents.set(recipient, value === 0 ? 0 : sign * value)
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
// „17 von 31 Tagen“). Jahreskorrekturen (`prepaymentOverrides`) rechnet der Rechner nicht.
export function prepaymentDayByDay(tenancy: SnapshotTenancy, from: string, to: string): { cents: number, heatingCents: number } {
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
  return { cents: cold + heating, heatingCents: heating }
}
