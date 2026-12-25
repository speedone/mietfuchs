// Die eigene Heizperiode einer Heizanlage (#217, Heizung PR 5, Entwurf 3.0, 3.1).
//
// Eine Anlage rechnet im Zeitraum ihres Objekts ab (`periodStartMonth` null) oder in einem eigenen
// Rhythmus, etwa Mai bis April wie ihr Messdienst. Die Heizperioden werden wie die Zeiträume des
// Objekts berechnet (shared/period.ts) und nie gespeichert; ihr Schlüssel ist der Monat des Beginns.
//
// **Wo eine Heizperiode abgerechnet wird.** Ohne getrennte Abrechnung gehört sie in die
// Betriebskostenabrechnung des Objektzeitraums, in dem sie endet (Weg b, BGH VIII ZR 240/07: zulässig,
// wenn über die Heizkosten nicht getrennt abzurechnen ist). Werden die Heizkosten mit eigener
// Vorauszahlung getrennt abgerechnet, bekommt jede Heizperiode ihre eigene Heizkostenabrechnung mit
// eigener Frist (Weg d, Auslegung nach 15.1 Nr. 21), aber nur, wenn sie kein Abrechnungszeitraum des
// Objekts ist: Bei H = P gibt es eine Gesamtabrechnung, die beide Vorauszahlungen getrennt ausweist.
// Ob Weg d gilt, sagen die gespeicherten Spannen (`separateSpans`), nicht die Antwort von heute:
// Ein Ausschalten wirkt erst ab W, und eine Heizperiode davor bleibt getrennt (D1).
//
// **Jeder Monat der Heizstaffel wird genau einmal angerechnet** (6.1 Nr. 5): in der
// Heizkostenabrechnung der getrennten Heizperiode, die ihn enthält, sonst in der Abrechnung P, die
// ihn enthält. Die Regel steht hier und nur hier (`separateOwner`); P und die Heizkostenabrechnung
// fragen beide.

import { periodContaining, periodMonths, periodOfKey, periodsBetween, settlementDeadline, type PeriodMismatch } from './period.ts'
import type { BillingPeriod, CaptureMethod, HeatingPlant, HeatingPlantUnit, HotWater, PeriodKey, PeriodRules, SelfSpanRange, SeparateSpan, Unit } from './types.ts'
import { roomShares, type RoomView } from './rooms.ts'

export type PlantRhythm = { periodStartMonth: number | null; periodChanges: readonly string[] }
export type PlantWay = PlantRhythm & { separateSpans: readonly SeparateSpan[] }

const MONTH_NAMES = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember']
const monthName = (month: string): string => MONTH_NAMES[Number(month.slice(5, 7)) - 1] ?? month.slice(5, 7)

export const hasOwnRhythm = (plant: Pick<PlantRhythm, 'periodStartMonth'>): boolean => plant.periodStartMonth !== null

export const plantRules = (plant: PlantRhythm, objectRules: PeriodRules): PeriodRules =>
  plant.periodStartMonth === null ? objectRules : { startMonth: plant.periodStartMonth, changes: [...plant.periodChanges] }

// Die Anlage, zu der eine Heizleistung gehört (Belegbuchung, #1315): **die eine Stelle** für Karte, Planer und Speichern. Es ist
// die, die in diesen Tagen läuft. Reicht die Leistung über einen Kesseltausch (`swap`), die mit den meisten Tagen, bei Gleichstand
// die spätere; eine stillgelegte bekommt nie etwas für die Zeit danach. `null`, wenn keine läuft oder mehrere Anlagen nebeneinander
// heizen: Dann ordnet `plantForNewItem` (server/src/db/repository.ts) nach den Wohnungen zu. `rules`: ihre eigene Heizperiode, `null`
// im Rhythmus des Objekts; `from`, `to`: die Tage, an denen sie läuft.
export type BookingPlant = PlantRhythm & Succession & { endsOn?: string | null; name?: string }
export type ServingPlant = { plantId: string; name: string; rules: PeriodRules | null; from: string | null; to: string | null; swap: boolean }
export function plantServing(plants: readonly BookingPlant[] | undefined, objectRules: PeriodRules, span: { from: string; to: string }): ServingPlant | null {
  const serving = plantsServing(plants, objectRules, span)
  return serving.length === 1 ? serving[0] ?? null : null
}
// Dieselbe Frage je Linie von Täuschen: Heizen mehrere Anlagen nebeneinander, hat jede ihre Antwort.
export function plantsServing(plants: readonly BookingPlant[] | undefined, objectRules: PeriodRules, span: { from: string; to: string }): ServingPlant[] {
  const all = plants ?? []
  const lines = byLine(all, all.flatMap((plant) => {
    const life = plantSpan(plant, all)
    const from = life.from !== null && life.from > span.from ? life.from : span.from
    const to = life.to !== null && life.to < span.to ? life.to : span.to
    return from <= to ? [{ plant, life, from, days: Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1 }] : []
  }))
  return lines.flatMap((running) => {
    const [best] = running.sort((x, y) => y.days - x.days || (x.from < y.from ? 1 : -1))
    return best ? [servingOf(best.plant, best.life, objectRules, running.length > 1)] : []
  })
}
// Je Linie von Täuschen ihre Einträge
const byLine = <T extends { plant: BookingPlant }>(all: readonly BookingPlant[], entries: readonly T[]): T[][] =>
  [...new Set(entries.map((e) => lineRoot(e.plant, all)))].map((root) => entries.filter((e) => lineRoot(e.plant, all) === root))
const servingOf = (plant: BookingPlant, life: { from: string | null; to: string | null }, objectRules: PeriodRules, swap: boolean): ServingPlant =>
  ({ plantId: plant.id, name: plant.name ?? '', rules: hasOwnRhythm(plant) ? plantRules(plant, objectRules) : null, ...life, swap })
const overlaps = (life: { from: string | null; to: string | null }, p: Pick<BillingPeriod, 'from' | 'to'>): boolean =>
  (life.from === null || life.from <= p.to) && (life.to === null || life.to >= p.from)
// Ohne Leistungszeitraum (Geldprüfung #1315): je Linie die Anlage, die in der Heizperiode zuletzt lief, die in `target` abgerechnet
// wird, sonst käme eine Rechnung an die früher stillgelegte. Eine Anlage erst nach dem Ende dieser Heizperiode zählt nicht. `ending`:
// ihre Heizperioden, die in `target` enden; `swap`: Eine andere derselben Linie lief in dieser Heizperiode auch.
export function lastPlantsIn(plants: readonly BookingPlant[] | undefined, objectRules: PeriodRules, target: BillingPeriod): { plant: ServingPlant; ending: BillingPeriod[] }[] {
  const all = plants ?? []
  const lines = byLine(all, all.flatMap((plant) => {
    const life = plantSpan(plant, all)
    const ending = hasOwnRhythm(plant) ? heatingPeriodsEndingIn(plantRules(plant, objectRules), target).filter((h) => overlaps(life, h)) : []
    return (hasOwnRhythm(plant) ? ending.length > 0 : overlaps(life, target)) ? [{ plant, life, ending }] : []
  }))
  return lines.map((line) => {
    const last = line.reduce((best, r) => ((r.life.from ?? '') > (best.life.from ?? '') ? r : best))
    const within = last.ending.at(-1) ?? target
    const swap = all.some((p) => p.id !== last.plant.id && lineRoot(p, all) === lineRoot(last.plant, all) && overlaps(plantSpan(p, all), within))
    return { plant: servingOf(last.plant, last.life, objectRules, swap), ending: last.ending }
  })
}

export const sameSpan = (a: Pick<BillingPeriod, 'from' | 'to'>, b: Pick<BillingPeriod, 'from' | 'to'>): boolean => a.from === b.from && a.to === b.to

// Ist die Heizperiode zugleich ein Abrechnungszeitraum des Objekts? Verglichen werden die Grenzen,
// nicht der Schlüssel: Der Rumpf 01.01.–30.04.2025 des Objekts und das Kalenderjahr 2025 der Anlage
// tragen beide '2025-01'.
export function isObjectPeriod(objectRules: PeriodRules, h: BillingPeriod): boolean {
  const p = periodOfKey(objectRules, h.key)
  return p !== null && sameSpan(p, h)
}

// Die Heizperioden, deren Ende in P liegt, in ihrer Reihenfolge. Bei zwei Zwölfmonatsrhythmen genau
// eine; nur ein Wechsel kann zwei oder keine ergeben (Entwurf 3.0).
export function heatingPeriodsEndingIn(rules: PeriodRules, p: Pick<BillingPeriod, 'from' | 'to'>): BillingPeriod[] {
  return periodsBetween(rules, p.from, p.to).filter((h) => h.to >= p.from && h.to <= p.to)
}

// Die getrennten Heizkostenabrechnungen (Liste `/api/heating-settlements`), die zum Abrechnungszeitraum P gehören: die,
// deren Heizperiode in P **endet**, auch wenn sie eine eigene Frist hat. **Die eine Regel** für die Seite Abrechnung (Reiter
// und Satz „Heizkosten …“) und für die Übersicht „Ergebnis je Mieter“ (#773), damit beide dieselben Heizperioden nennen.
export function heatingChoices<T extends { period: Pick<BillingPeriod, 'to'> }>(list: readonly T[], p: Pick<BillingPeriod, 'from' | 'to'>): T[] {
  return list.filter((h) => h.period.to >= p.from && h.period.to <= p.to)
}

// Die laufende Heizperiode, wenn sie erst nach dem Abrechnungszeitraum P endet, in dem heute liegt (#690): Objekt im
// Kalenderjahr, Heizung Juli bis Juni, heute im November. Sie endet in keinem Zeitraum, den die Auswahl schon anbietet
// (die endet beim laufenden); ihre Kosten und die monatliche Verbrauchsinformation (§ 6a Abs. 1 HeizkostenV) müssen
// trotzdem erfasst werden können. Abgerechnet wird sie unverändert dort, wo sie endet (`heatingPeriodsEndingIn`);
// das hier ist nur der Zugang für die Erfassung. `null`, wenn heute nicht in P liegt oder sie in P endet.
export function runningHeatingPeriod(rules: PeriodRules, p: Pick<BillingPeriod, 'from' | 'to'>, today: string): BillingPeriod | null {
  if (today < p.from || today > p.to) return null
  const h = periodContaining(rules, today)
  return h.to > p.to ? h : null
}

// Die Spanne, in die eine Heizperiode reicht: Sie endet am oder nach dem Monat X und beginnt vor W.
// Monate als 'JJJJ-MM' werden Zeichen für Zeichen verglichen, wie `compareText` in calc.ts.
export const spanOf = (spans: readonly SeparateSpan[], h: BillingPeriod): SeparateSpan | undefined =>
  spans.find((s) => h.to.slice(0, 7) >= s.from && (s.until === null || h.key < s.until))

export function settledSeparately(plant: PlantWay, objectRules: PeriodRules, h: BillingPeriod): boolean {
  return hasOwnRhythm(plant) && !isObjectPeriod(objectRules, h) && spanOf(plant.separateSpans, h) !== undefined
}

// Die getrennt abgerechnete Heizperiode, der ein Monat der Heizstaffel gehört; `null` heißt: Die
// Abrechnung P, die den Monat enthält, rechnet ihn an. Ein Monat vor X gehört P, auch wenn seine
// Heizperiode getrennt abgerechnet wird: Seine Vorauszahlung stand beim Umstellen ganz in
// `prepayments` und ist dort angerechnet (C3).
export function separateOwner(plant: PlantWay, objectRules: PeriodRules, month: string): BillingPeriod | null {
  if (!hasOwnRhythm(plant)) return null
  const h = periodContaining(plantRules(plant, objectRules), `${month}-01`)
  const span = isObjectPeriod(objectRules, h) ? undefined : spanOf(plant.separateSpans, h)
  return span !== undefined && month >= span.from ? h : null
}

// Der Abrechnungszeitraum P, zu dem eine Kostenposition gehört (Sichtprüfung E48, E32): Eine
// Heizposition einer Anlage mit eigener Heizperiode trägt den Schlüssel ihrer Heizperiode und gehört
// in den Zeitraum, der deren Ende enthält (Entwurf 3.0); `separate`: nach Weg d in einer eigenen
// Heizkostenabrechnung. Jede andere Position gehört zu ihrem Schlüssel. Die Regel steht hier, weil
// Oberfläche (Kostenvergleich, Belegordner, Vorjahr) und Berechnung (Vergleich mit dem Vorjahr)
// dasselbe meinen müssen.
export function settlementKeyOf(
  item: { period: PeriodKey; heatingPlantId?: string | null },
  objectRules: PeriodRules,
  plants: readonly (PlantWay & { id: string })[],
): { key: PeriodKey; separate: boolean } {
  const plant = item.heatingPlantId ? plants.find((p) => p.id === item.heatingPlantId) : undefined
  if (!plant || !hasOwnRhythm(plant)) return { key: item.period, separate: false }
  const h = periodOfKey(plantRules(plant, objectRules), item.period)
  if (h === null) return { key: item.period, separate: false }
  return { key: periodContaining(objectRules, h.to).key, separate: settledSeparately(plant, objectRules, h) }
}

// Eine Position mit dem Zeitraum des Objekts, in dem sie abgerechnet wird, statt mit dem Schlüssel ihrer Heizperiode, der in
// `heatingPeriod` steht (Belegbuchung, #1315): Der Eingang bucht in Zeiträume des Objekts und vergleicht danach. Jede andere
// Position bleibt dieselbe. Nur zum Vergleichen und Zeigen, nie zum Speichern.
export type SettledItem<T> = T & { heatingPeriod?: PeriodKey }
export function inSettlementPeriod<T extends { period: PeriodKey; heatingPlantId?: string | null }>(
  item: T, objectRules: PeriodRules, plants: readonly (PlantWay & { id: string })[],
): SettledItem<T> {
  const { key } = settlementKeyOf(item, objectRules, plants)
  return key === item.period ? item : { ...item, period: key, heatingPeriod: item.period }
}

// ---------- Lässt sich eine Kostenart mit dem Vorzeitraum vergleichen? (#1174) ----------

type ComparedItem = { period: PeriodKey; category: string; heatingPlantId?: string | null }
export type ComparedPlant = PlantWay & { id: string; replacesPlantId: string | null; endsOn: string | null }
// `before`, `now`: die Monate, deren Heizkosten im vorigen und in diesem Zeitraum stehen, als Text
export type HeatingMismatch = { kind: PeriodMismatch; before: string; now: string }

// Nebensatz hinter „weil“, für alle Vergleiche derselbe
export const heatingMismatchText = (m: HeatingMismatch): string =>
  `die Heizperioden ${m.kind === 'length' ? 'verschieden lang sind' : 'nicht im selben Monat beginnen'}: ${m.before} und ${m.now}`

const monthIndex = (month: string): number => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1

// Die Monate, deren Heizkosten eine Linie von Anlagen in einer Abrechnung des Objekts hat: die Heizperioden, die in ihr enden, je
// Anlage nur die Tage, an denen sie lief (`plantSpan`). Ein nahtloser Tausch bei gleichem Rhythmus ergibt so das ganze Jahr, auch
// mitten im Monat.
function heatedMonths(line: readonly ComparedPlant[], period: BillingPeriod, objectRules: PeriodRules, plants: readonly ComparedPlant[]): string[] {
  const months = line.flatMap((plant) => {
    const span = plantSpan(plant, plants)
    return heatingPeriodsEndingIn(plantRules(plant, objectRules), period).flatMap((h) => {
      const from = span.from !== null && span.from > h.from ? span.from : h.from
      const to = span.to !== null && span.to < h.to ? span.to : h.to
      return from <= to ? periodMonths({ from, to }) : []
    })
  })
  return [...new Set(months)].sort()
}

function monthsText(months: readonly string[]): string {
  const runs: string[][] = []
  for (const month of months) {
    const run = runs.at(-1)
    const last = run?.at(-1)
    if (run && last !== undefined && monthIndex(month) === monthIndex(last) + 1) run.push(month)
    else runs.push([month])
  }
  return runs.length === 0 ? 'kein Monat' : runs.map(monthSpanText).join(' mit ')
}

// Warum sich die Heizkosten dieser Linien (`lineRoot`) in zwei aufeinanderfolgenden Abrechnungen nicht vergleichen lassen, sonst
// `null`. Entscheidend sind die Angaben der Anlage, nicht welche Rechnungen schon erfasst sind: Vergleichbar ist eine Linie, wenn sie
// in beiden dieselben Monate hat, ein Jahr versetzt.
export function linesMismatch(roots: ReadonlySet<string>, key: PeriodKey, previous: PeriodKey, objectRules: PeriodRules, plants: readonly ComparedPlant[]): HeatingMismatch | null {
  const [now, before] = [periodOfKey(objectRules, key), periodOfKey(objectRules, previous)]
  if (now === null || before === null) return null
  let found: HeatingMismatch | null = null
  for (const root of roots) {
    const line = plants.filter((p) => lineRoot(p, plants) === root)
    // Im Rhythmus des Objekts zählt dessen Zeitraum (`periodMismatch`)
    if (!line.some(hasOwnRhythm)) continue
    const [a, b] = [heatedMonths(line, before, objectRules, plants), heatedMonths(line, now, objectRules, plants)]
    const same = a.length === b.length && a.every((month, i) => monthIndex(b[i] ?? '') === monthIndex(month) + 12)
    if (same) continue
    const kind = a.length === b.length ? 'startMonth' : 'length'
    if (found === null || (found.kind !== 'length' && kind === 'length')) found = { kind, before: monthsText(a), now: monthsText(b) }
  }
  return found
}

// **Die eine Regel** für alle Vergleiche der Kosten mit dem Vorzeitraum: je Kostenart, warum sich ihre Beträge nicht vergleichen
// lassen; was fehlt, ist vergleichbar. Bei Heizkosten zählt nicht der Zeitraum des Objekts, sondern die Heizperiode der Anlage:
// Nach ihrer Umstellung stehen vier Monate neben zwölf, obwohl das Haus gleich weiterrechnet. Ob die Zeiträume des Objekts selbst
// zusammenpassen, prüft `periodMismatch` vorher.
// Jede Linie, zu der es in einem der beiden Zeiträume Kosten gibt, muss passen, auch wenn die Kosten davor noch ohne Anlage erfasst
// sind. Positionen ohne Anlage folgen dem Objekt und passen immer.
export function heatingMismatches(items: readonly ComparedItem[], key: PeriodKey, previous: PeriodKey, objectRules: PeriodRules, plants: readonly ComparedPlant[]): Map<string, HeatingMismatch> {
  const out = new Map<string, HeatingMismatch>()
  if (!plants.some(hasOwnRhythm)) return out
  const byCategory = new Map<string, { sides: Set<PeriodKey>; roots: Set<string> }>()
  for (const item of items) {
    const at = settlementKeyOf(item, objectRules, plants).key
    if (at !== key && at !== previous) continue
    const seen = byCategory.get(item.category) ?? { sides: new Set(), roots: new Set() }
    byCategory.set(item.category, seen)
    seen.sides.add(at)
    const plant = item.heatingPlantId ? plants.find((p) => p.id === item.heatingPlantId) : undefined
    if (plant) seen.roots.add(lineRoot(plant, plants))
  }
  for (const [category, { sides, roots }] of byCategory) {
    const mismatch = sides.size === 2 ? linesMismatch(roots, key, previous, objectRules, plants) : null
    if (mismatch !== null) out.set(category, mismatch)
  }
  return out
}

// #322: Die Werte einer Wohnung für die Grundkosten der Heizung (beheizte Fläche, umbauter Raum), mit Liste an deren
// Eintrag, ohne Liste in `basisValues`. Alle Werte der Anlage: `plantUnitValues`.
export const plantUnitValues = (plant: Pick<HeatingPlant, 'units' | 'basisValues'>): readonly HeatingPlantUnit[] => plant.units ?? plant.basisValues ?? []
export const unitBasisOf = (plant: Pick<HeatingPlant, 'units' | 'basisValues'>, unitId: string): HeatingPlantUnit | undefined =>
  plantUnitValues(plant).find((u) => u.unitId === unitId)

// Zimmer einer Wohnung (#573): Nennt die Anlage beheizte Fläche oder umbauten Raum nur für die Wohnung, gilt für ein Zimmer
// ohne eigenen Wert der Wert der Wohnung nach dem Verhältnis der eingetragenen Zimmerflächen (`roomShares`, dieselbe
// Teilung wie die wirksame Fläche). Ein eigener Wert des Zimmers geht vor. `rooms` ist die Sicht der Rechnung
// (`roomView`); ohne sie oder ohne Zimmer ist es `unitBasisOf`.
export type RoomBasisView = Pick<RoomView<{ id: string }>, 'flatOf' | 'roomsOf' | 'rawArea'>
export function unitBasisValue(plant: Pick<HeatingPlant, 'units' | 'basisValues'>, unitId: string, field: 'heatedAreaM2' | 'volumeM3', rooms?: RoomBasisView): number | null {
  const own = unitBasisOf(plant, unitId)?.[field] ?? null
  if ((own ?? 0) > 0 || !rooms) return own
  const flat = rooms.flatOf.get(unitId)
  const flatValue = flat ? unitBasisOf(plant, flat.id)?.[field] ?? null : null
  if (!flat || flatValue === null || !(flatValue > 0)) return own
  const shares = roomShares((rooms.roomsOf.get(flat.id) ?? []).map((r) => ({ id: r.id, areaM2: rooms.rawArea.get(r.id) ?? 0 })))
  return flatValue * (shares.get(unitId) ?? 0)
}

// Ohne Liste versorgt eine Anlage alle Wohnungen ohne „kein Anschluss: Wärme“ (#117), mit Liste
// genau diese (PR 4, `units_limited`). Ein Zimmer einer Wohnung (#573) versorgt sie auch, wenn die Liste
// seine Wohnung nennt: Kommen Zimmer später dazu, fielen sie sonst still aus der Heizung.
export function servesUnit(plant: { units: readonly { unitId: string }[] | null }, unit: Pick<Unit, 'id' | 'noConnection'> & { parentUnitId?: string | null }): boolean {
  if (plant.units === null) return !(unit.noConnection ?? []).includes('waerme')
  const flat = unit.parentUnitId ?? null
  return plant.units.some((u) => u.unitId === unit.id || (flat !== null && u.unitId === flat))
}

// Die Anlage, die die Heizkosten der Wohnung getrennt abrechnet (offene Spanne nach Weg d oder H = P mit getrennter
// Vorauszahlung): Dann führt das Mietverhältnis eine eigene Heizvorauszahlung. Für den Satz am Mietverhältnis (Oberfläche)
// und den Hinweis beim Einlesen aus einer Tabelle (server/src/tableImport/tenancyImport.ts).
export function separateHeatingPlant<P extends Pick<HeatingPlant, 'units' | 'separateSpans' | 'separateSettlement' | 'periodStartMonth'> & { endsOn?: string | null }>(
  unit: Pick<Unit, 'id' | 'noConnection'> & { parentUnitId?: string | null }, plants: readonly P[],
): P | null {
  // Nach einem Kesseltausch die laufende Anlage: An ihr steht, was die zweite Vorauszahlung deckt, und die Abrechnung
  // liest es dort (`coversWater` in calc.ts). Die erste der Liste wäre die stillgelegte (Nachprüfung von #712).
  const serving = plants.filter((p) => servesUnit(p, unit))
  const plant = serving.find((p) => (p.endsOn ?? null) === null) ?? serving[0]
  if (!plant) return null
  return plant.separateSpans.some((s) => s.until === null) || (!hasOwnRhythm(plant) && plant.separateSettlement === true) ? plant : null
}

// Kesseltausch (Heizung PR 9): Zwei Anlagen hängen zusammen, wenn die eine die andere ersetzt, auch über
// mehrere Täusche hinweg (A → A2 → A3, Durchsicht von #238, C1). Sie dürfen dieselben Wohnungen versorgen,
// denn sie heizen nacheinander.
type Succession = { id: string; replacesPlantId?: string | null }
export const replaces = (a: Succession, b: Succession): boolean => a.replacesPlantId === b.id || b.replacesPlantId === a.id

// Die Anlage und ihre Vorgängerinnen mit demselben Brennstoff, die nächste zuerst (Kesseltausch Öl → Öl,
// Nachprüfung von #238, K1): Hat die neue Anlage im Jahr des Tauschs noch keine eigene Brennstoffposition,
// folgen die Überträge dem Schlüssel der Vorgängerin. Das gilt auch, wenn sie den Restbestand nicht
// übernimmt: Ihr eigener Anfangsbestand wird ebenso verbraucht und braucht denselben Schlüssel.
export function sameFuelLine<P extends Succession & { energy: string }>(plant: P, plants: readonly P[]): string[] {
  const ids = [plant.id]
  let cur = plant
  while (cur.replacesPlantId) {
    const prev = plants.find((p) => p.id === cur.replacesPlantId)
    if (!prev || prev.energy !== plant.energy || ids.includes(prev.id)) break
    ids.push(prev.id)
    cur = prev
  }
  return ids
}

// Die erste Anlage einer Linie von Täuschen; ein Verweis ins Leere oder ein Kreis endet dort.
export function lineRoot(plant: Succession, plants: readonly Succession[]): string {
  let cur = plant
  const seen = new Set<string>([cur.id])
  while (cur.replacesPlantId) {
    const prev = plants.find((p) => p.id === cur.replacesPlantId)
    if (!prev || seen.has(prev.id)) break
    seen.add(prev.id)
    cur = prev
  }
  return cur.id
}
export const sameLine = (a: Succession, b: Succession, plants: readonly Succession[]): boolean => a.id !== b.id && lineRoot(a, plants) === lineRoot(b, plants)

// Das Gebäude einer Anlage (Heizung PR 9, § 5 Abs. 1 CO2KostAufG): die erste Anlage ihrer Linie und,
// steht diese im selben Gebäude wie eine andere, deren Gebäude. Ohne Angabe ein eigenes.
type Housed = Succession & { buildingWith?: string | null }
// Der Weg über die Angaben zum Gebäude: die Linienanfänge nacheinander und, verweisen sie im Kreis, ab
// welchem Eintrag der Kreis beginnt.
function buildingWalk(plant: Housed, plants: readonly Housed[]): { roots: string[]; cycleFrom: number | null } {
  const roots: string[] = []
  let root = lineRoot(plant, plants)
  for (;;) {
    const at = roots.indexOf(root)
    if (at >= 0) return { roots, cycleFrom: at }
    roots.push(root)
    const head = plants.find((p) => p.id === root)
    const other = head?.buildingWith && head.buildingWith !== 'own' ? plants.find((p) => p.id === head.buildingWith) : undefined
    if (!other) return { roots, cycleFrom: null }
    root = lineRoot(other, plants)
  }
}
// Ein Kreis kommt über die Routen nicht zustande (heating.ts lehnt ihn ab); in einem Archiv kann er
// stehen. Dann ist die Wurzel die kleinste Kennung im Kreis, von jeder Anlage aus dieselbe (Nachprüfung von
// #238, I-C).
export function buildingRoot(plant: Housed, plants: readonly Housed[]): string {
  const { roots, cycleFrom } = buildingWalk(plant, plants)
  if (cycleFrom === null) return roots[roots.length - 1] ?? plant.id
  return roots.slice(cycleFrom).reduce((a, b) => (b < a ? b : a))
}
// Die Linienanfänge eines Kreises aus mindestens zwei Gebäudeangaben, sonst `null`. Verweist eine Anlage
// auf eine ihrer eigenen Linie, ist das kein Kreis zwischen Gebäuden.
export function buildingCycle(plants: readonly Housed[]): string[] | null {
  for (const p of plants) {
    const { roots, cycleFrom } = buildingWalk(p, plants)
    if (cycleFrom !== null && roots.length - cycleFrom >= 2) return roots.slice(cycleFrom)
  }
  return null
}
export const sameBuilding = (a: Housed, b: Housed, plants: readonly Housed[]): boolean => a.id !== b.id && buildingRoot(a, plants) === buildingRoot(b, plants)

// Die Tage, an denen eine Anlage heizt (Heizung PR 9): ab dem Tag nach dem letzten Betriebstag der
// Anlage, die sie ersetzt, bis zu ihrem eigenen letzten Betriebstag. `null` heißt offen.
export function plantSpan(plant: Succession & { endsOn?: string | null }, plants: readonly (Succession & { endsOn?: string | null })[]): { from: string | null; to: string | null } {
  const before = plant.replacesPlantId ? plants.find((p) => p.id === plant.replacesPlantId) : undefined
  const from = before?.endsOn ? new Date(Date.parse(`${before.endsOn}T00:00:00Z`) + 86400000).toISOString().slice(0, 10) : null
  return { from, to: plant.endsOn ?? null }
}

// Eine Abrechnung nur mit Heizkosten für einen Zeitraum, in dem der Mieter nicht mehr gewohnt hat,
// ist nicht entschieden (15.1 Nr. 2). Empfohlen wird die Frist des Zeitraums, in dem das
// Mietverhältnis endete; die zwölf Monate kommen aus dem Rechtsregister (`settlementDeadline`).
export function recommendedDeadline(objectRules: PeriodRules, end: string): string {
  return settlementDeadline(periodContaining(objectRules, end))
}

// Bis wann die Abrechnung des Messdienstes anzufordern ist, damit die empfohlene Frist hält: zwei
// Monate vorher, wie im Beispiel des Entwurfs (3.1, L3: Frist 31.12.2026, Anforderung bis Oktober
// 2026). Eine Festlegung für den Text, keine Rechtsfrist.
export function requestMonth(deadline: string): string {
  const index = Number(deadline.slice(0, 4)) * 12 + Number(deadline.slice(5, 7)) - 1 - 2
  const year = Math.floor(index / 12)
  return `${MONTH_NAMES[index - year * 12] ?? ''} ${year}`
}

// „Mai bis Dezember 2025“, über den Jahreswechsel „Dezember 2025 bis Januar 2026“, ein Monat „Mai 2025“.
export function monthSpanText(months: readonly string[]): string {
  const first = months[0]
  const last = months[months.length - 1]
  if (first === undefined || last === undefined) return ''
  if (first === last) return `${monthName(first)} ${first.slice(0, 4)}`
  return first.slice(0, 4) === last.slice(0, 4)
    ? `${monthName(first)} bis ${monthName(last)} ${first.slice(0, 4)}`
    : `${monthName(first)} ${first.slice(0, 4)} bis ${monthName(last)} ${last.slice(0, 4)}`
}

// ---------- Erfassung und Warmwasser je Zeitraum der eigenen Abrechnung (Heizung PR 12) ----------

// Womit eine Heizperiode erfasst wird (Durchsicht der Vorgänger: keine rückwirkende Umstellung). Jeder
// Zeitraum der eigenen Abrechnung trägt die Erfassung, mit der er eingerichtet wurde; ein Wechsel der
// Ausstattung beginnt einen neuen Zeitraum. Ohne Angabe am Zeitraum (Bestand vor PR 12, damals gab es nur
// Wärmezähler) gilt die der Anlage.
export function captureOf(p: { capture?: CaptureMethod | null; selfSpans?: readonly SelfSpanRange[] }, key: string): CaptureMethod {
  const span = (p.selfSpans ?? []).find((s) => key >= s.from && (s.until === null || key < s.until))
  return span?.capture ?? p.capture ?? 'heatMeter'
}

// Gilt die eigene Heizkostenabrechnung in der Heizperiode `key`? In jedem ihrer Zeiträume, der laufende nur,
// solange die Anlage selbst abrechnet; ohne Zeiträume gilt die Art der Anlage. Eine Stelle für Server (Schnappschuss,
// `guardHeatingSystem`) und Kostenformular (`chimneySweepPlants`, Durchsicht von #724, M2; Schlüssel einer Heizposition
// vor Beginn der eigenen Abrechnung, #690).
export type SelfSpanned = { method: string; selfSpans?: readonly SelfSpanRange[] }
export function selfActive(p: SelfSpanned, key: string): boolean {
  const spans = p.selfSpans ?? []
  if (spans.length === 0) return p.method === 'self'
  return spans.some((s) => key >= s.from && (s.until === null ? p.method === 'self' : key < s.until))
}

// Wie das Warmwasser in einer Heizperiode bereitet wird (Durchsicht von #241, I2), nach demselben Muster.
export function hotWaterOf(p: { hotWater?: HotWater | null; selfSpans?: readonly SelfSpanRange[] }, key: string): HotWater {
  const span = (p.selfSpans ?? []).find((s) => key >= s.from && (s.until === null || key < s.until))
  return span?.hotWater ?? p.hotWater ?? 'combined'
}
