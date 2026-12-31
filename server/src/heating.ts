// Die eigene Heizkostenabrechnung nach der Heizkostenverordnung (Heizung PR 10, Entwurf 8), als
// reine Funktionen. Kein Geld, keine Uhr, keine Locale: Die Gewichte sind Bruchteile der Töpfe
// Heizung und Warmwasser, und eine Position mit Betrag A bekommt in calc.ts die Rohwerte A · g_r(Ziel),
// verteilt mit `distributeCents` (#202).
//
// **Nutzer.** Je Wohnung die Halter der Belegung (kernel/occupancy.ts): die Mieter in den Tagen, für die sie Kosten
// tragen, sonst nach der Nutzung der Wohnung Leerstand, Eigennutzung oder „außerhalb“ der Abrechnungseinheit. Der Vermieter ist Nutzer der leeren Räume, sein Eintritt ist ein
// Nutzerwechsel (§ 9b Abs. 1, §§ 6, 7 Abs. 1 Satz 5 HeizkostenV; Entwurf 3.5).
//
// **Ablesung an einer Grenze** (Entwurf 3.5, Abweichung 9 des Plans). Grenzen sind das Ende des Tages
// vor der Heizperiode, ihr letzter Tag und der letzte Tag jedes Nutzers. Eine Ablesung aus dem
// Mieterwechsel gehört fest zu ihrer Grenze. Sonst, als Festlegung nach der Praxis der Messdienste
// ohne Quelle, die Ablesung, die der Grenze am nächsten liegt, aus denen, die ihr näher liegen als
// jeder anderen Grenze der Wohnung über H−1, H und H+1 (genau in der Mitte: zur früheren Grenze; zwei
// gleich weit: die frühere). Zwei verschiedene Werte am selben Tag sind ein Befund. Ist die Vorperiode
// abgeschlossen, ist ihr eingefrorener Endstand der Anfangsstand. Gerechnet wird mit dem Wert, wie er
// abgelesen ist: ohne Rückrechnung (LG Osnabrück, NZM 2004, 95) und **ohne lineare Interpolation**
// (Entwurf 8.4). Ab der Warngrenze neben einem Wechsel wählt der Vermieter (§ 9b Abs. 3 Alt. 2).
//
// **§ 9b.** Verbrauch nach der Zwischenablesung; übrige Wärmekosten nach Gradtagen oder Tagen
// (`change_split`), übrige Warmwasserkosten nach Tagen (Abs. 2). Fehlt die Ablesung an einer Grenze
// zwischen zwei Nutzern, bilden sie eine Gruppe, deren gesamte Kosten so geteilt werden (Abs. 3).
// Der Verbrauch einer Wohnung zählt gegenüber den anderen genau einmal, auch wenn sich zwei Mietverhältnisse
// überschneiden (#1426); in der Wohnung trägt dann jedes seine Tage voll (#204).
// Fehlt sie zu Beginn oder Ende der Heizperiode, ist das ein Fall des § 9a (PR 13); bis dahin ein
// Fehler, und die Anlage wird nicht verteilt (Abweichung 5).
//
// Die Gradtagstabelle und die Warngrenze kommen als Argument herein (Register, `law()` in calc.ts).
import { orderReadings } from '../../shared/readingOrder.ts'
import { degreeDayPermille } from '../../shared/degreeDays.ts'
import { hkvHeatPumpCapture, hkvRenewableExemption, type DegreeDayTable, type HeatPumpCapture } from '../../shared/law/heizkostenv.ts'
import { generatorEnergy } from '../../shared/heatDelivery.ts'
import type { ReadingOffWarning } from '../../shared/law/practice.ts'
import { law, type LawLog } from '../../shared/law/register.ts'
import type { Span } from '../../shared/time/span.ts'
import type { UsageSpan } from '../../shared/unitUsage.ts'
import { compareText } from './apportion.ts'
import { occupancyOf } from './kernel/occupancy.ts'
import { shiftMonths } from '../../shared/time/month.ts'
import { dayAfter, dayBefore, dayNumber, dayOf } from '../../shared/time/day.ts'
import { dhwInputOf, dhwShareOf, type DhwContext, type DhwProblem } from './dhw.ts'
import { lineRoot, type SelfSpanned } from '../../shared/heatingPeriod.ts'
import type { PeriodMismatch } from '../../shared/period.ts'
import type {
  SelfSpanRange, UnitUsage,
  AreaBasisHeat, CaptureMethod, ChangeSplit, ComparableUnit, EstimatePart, EstimateProposal, DhwMethod, DhwStatement, HeatingEnergy, HeatingPart, HeatPumpMajority, HeatingTarget, HotWater, InsulationRule, InterimGap, InterimGapStatus, MeterType, SelfPot, SelfReadingView, SelfRole,
} from '../../shared/types.ts'

export type SelfUnit = {
  id: string; name: string; areaM2: number; heatedAreaM2: number | null; role: 'rented' | 'self' | 'outside'
  // #322: der umbaute Raum in m³ aus der Zuordnung zur Anlage; nur gelesen, wenn die Grundkosten der Heizung danach gehen.
  volumeM3?: number | null
  // Nutzungswechsel (#259): die Abschnitte gleicher Nutzung (shared/unitUsage.ts). Fehlt es, gilt `role` immer.
  usageSpans?: (from: string, to: string) => readonly UsageSpan[]
  // Kein Anschluss an das Warmwasser (`Unit.noConnection` mit 'warmwasser', etwa ein Durchlauferhitzer; Integrations-
  // durchsicht zu #690): Die Wohnung nimmt am Topf Warmwasser nicht teil, weder mit Fläche noch mit Geräten. Ohne Anschluss
  // an die Wärme hängt sie gar nicht an der Anlage (`servesUnit`).
  noWater?: boolean
  // #1627: Der Wert für die Grundkosten fehlt einem Zimmer, dessen Fläche geschätzt ist (`heatBasisOf` in kernel/roomAreas.ts): geschätzt, oder ohne Schätzung 0.
  basisGuess?: 'average' | 'none'
}
export type SelfTenancy = { id: string; unitId: string; tenantName: string; start: string; end: string | null }
// `factor` (Heizung PR 12): Die Differenz zweier Ablesungen zählt mal diesem Faktor; beim
// Heizkostenverteiler mit Einheitsskala der Bewertungsfaktor, sonst 1 (hca.ts `meterFactor`). Fehlt: 1.
// `unit`: die Einheit des Zählers, nur für das Ableseergebnis (UI-Durchsicht H5). `scale` (#342): Umrechnung
// der Einheit des Zählers in die gemeinsame Einheit des Topfs (shared/meterUnits.ts). Fehlt: 1.
// `number`: die Zählernummer, nur für den Ausweis (Befund M7 aus #341).
export type SelfMeter = { id: string; name: string; unitId: string; type: MeterType; factor?: number; scale?: number; unit?: string; number?: string }
// `boundFor`: Grenze einer Ablesung aus dem Mieterwechsel (`readings.interim_for`, Abweichung 9, 23).
export type SelfReading = { meterId: string; date: string; value: number; replacement?: boolean; oldEndValue?: number | null; boundFor?: string | null }
export type SelfInput = {
  h: { from: string; to: string }
  // Beginn der vorigen und Ende der folgenden Heizperiode als äußerste Grenzen der Zellen.
  neighbors: { before: string; after: string }
  // Je Wohnung die Wechselgrenzen in H−1 und H+1, damit H−1, H und H+1 einer Ablesung dieselbe Grenze
  // geben (Abweichung 9). Fehlt der Eintrag, gibt es dort keinen Wechsel.
  outerChanges?: ReadonlyMap<string, readonly string[]>
  // Je Zähler der eingefrorene Endstand der abgeschlossenen Vorperiode; er ist der Anfangsstand.
  opening?: ReadonlyMap<string, SelfReading>
  changeSplit: ChangeSplit
  hotWater: HotWater
  areaBasisHeat: AreaBasisHeat
  units: readonly SelfUnit[]
  tenancies: readonly SelfTenancy[]
  meters: readonly SelfMeter[]
  readings: readonly SelfReading[]
  gaps: readonly InterimGap[]
  table: DegreeDayTable
  // Nur gefragt, wenn eine Ablesung neben ihrer Grenze liegt; so steht die Warngrenze nur dann im
  // Rechtsstand der Abrechnung.
  offRule: () => ReadingOffWarning
  // Womit die Heizung erfasst wird (Heizung PR 12): bei `hca` die Zähler vom Typ `hkv`; Werte eines
  // Ablesedienstes kommen als gedachte Zähler vom Typ `waerme`/`warmwasser` (hca.ts `serviceMeters`).
  // Fehlt: Wärmezähler wie in PR 10.
  capture?: CaptureMethod
  // Geschätzte Verbräuche nach § 9a (Heizung PR 13) je `estimateKey(unitId, pot)`: der Verbrauch der
  // Wohnung in diesem Topf für die ganze Heizperiode, in der Einheit der Erfassung (beim Heizkostenverteiler
  // bewertete Einheiten, ohne Faktor). Er tritt nur an die Stelle des nicht erfassten Verbrauchs (§ 9a Abs. 1
  // Satz 1, Durchsicht von #242 R-I4): Nutzer mit gültigen Ablesungen behalten ihren Messwert, die übrigen bekommen zusammen ihren
  // Anteil nach Gradtagen bzw. Tagen und teilen ihn unter sich wie nach § 9b Abs. 3.
  estimates?: ReadonlyMap<string, number>
  // Die Grenze des § 9a Abs. 2 in Prozent; nur gefragt, wenn es eine Schätzung gibt, damit sie nur dann
  // im Rechtsstand der Abrechnung steht.
  estimateThreshold?: () => number
}

export type SelfUser = {
  key: string
  role: SelfRole
  tenancyId: string | null
  unitId: string
  label: string
  from: string
  to: string
  days: number
  degreeDayPermille: number
}
// Je Topf: der Bruchteil an den Grundkosten und an den Verbrauchskosten des Topfs (ohne den Anteil
// nach Verbrauch), der gemessene Verbrauch (bei einer Gruppe der rechnerische Teil) und ob der Nutzer
// in einer Gruppe nach § 9b Abs. 3 steht. `estimated` (Heizung PR 13): Der Verbrauch dieses Nutzers in
// diesem Topf kommt aus einer Schätzung nach § 9a; fehlt, wenn er abgelesen ist.
// `substituted` (#690): Die Wohnung hat kein Gerät; `value` ist der Durchschnitt je m² der abgelesenen Wohnungen.
export type SelfUserPot = { base: number; consumption: number; value: number | null; group: boolean; estimated?: boolean; substituted?: boolean }
export type SelfUserPlan = SelfUser & { pots: Record<SelfPot, SelfUserPot> }
// `missingMeters`: die Zähler aus `readingDates` ohne Stand an der Grenze (Befund M7 aus #341).
export type SelfBoundary = { date: string; kind: 'start' | 'end' | 'change'; readingDates: (string | null)[]; missingMeters: { name: string; number?: string }[]; gap: InterimGapStatus | null; far: boolean; estimatedOffDays?: number; overlapEdge?: OverlapEdge }
// `estimatedOffDays`: Tage daneben, wenn die Ablesung von einem Gerät einer geschätzten Wohnung stammt; `readingDates` kennt nur
// Geräte ohne Schätzung (#1444).
// Ob an einer Grenze eine Überschneidung zweier Mietverhältnisse beginnt (am Tag danach) oder endet (an ihr).
export type OverlapEdge = 'start' | 'end'
export type SelfUnitPlan = {
  unit: SelfUnit
  heatArea: number
  users: SelfUserPlan[]
  boundaries: SelfBoundary[]
  readings: SelfReadingView[]
  consumption: Record<SelfPot, number>
  // Je Zähler und Nutzer (bei einer Gruppe nach § 9b Abs. 3 je Gruppe) die abgelesene Menge vor dem Faktor
  // (Heizung PR 12, Durchsicht von #241, Recht-I1), aus denselben Differenzen, mit denen verteilt wird; für
  // den Ausweis je Heizkostenverteiler und Nutzungszeitraum.
  measured: { meterId: string; pot: SelfPot; raw: number; userKeys: string[]; from: string; to: string }[]
  // Schätzung (Heizung PR 13): je Topf, ob geschätzt ist, ob der Verbrauch ohne Schätzung und ohne Fehler
  // erfasst ist (für die Vorschläge der Schätzung anderer Wohnungen) und ob eine Schätzung neben
  // vollständigen Ablesungen steht (`heating.estimate-complete`, Prüfbericht A9).
  estimated: Record<SelfPot, boolean>
  captured: Record<SelfPot, boolean>
  estimateComplete: Record<SelfPot, boolean>
  // Grenzen mit zwei verschiedenen Ständen am selben Tag, die eine Schätzung deckt (Durchsicht von #242, G-M7).
  sameDayCovered: Record<SelfPot, string[]>
  // Die Schätzung ersetzt ein gemessenes Teilstück eines Nutzers (Durchsicht von #242 Runde 2, N-I2).
  replacesMeasured: Record<SelfPot, boolean>
  // Nur bei einer Überschneidung (#1435): die Stücke der Heizperiode, die mehr als ein Nutzer trägt, mit dem, was jeder
  // von ihnen dafür trägt.
  shared?: SelfShared[]
  // Ebenso nur dann: der geschätzte oder nach dem Durchschnitt ersetzte Verbrauch der Wohnung, einmal gezählt (die Summe über
  // die Nutzer zählte die gemeinsamen Tage doppelt).
  filled?: Record<SelfPot, number>
}
export type SelfShared = { from: string; to: string; userKeys: string[]; pots: Record<SelfPot, SelfUserPot> }
export type SelfProblem =
  | { kind: 'noArea'; pot: SelfPot }
  // #322: Grundkosten nach umbautem Raum bzw. beheizter Fläche, aber an diesen Wohnungen mit Fläche steht kein Wert (eine
  // später angelegte Wohnung, ein Archiv; das Speichern lehnt es ab).
  | { kind: 'noBasisValue'; basis: 'volume' | 'heatedArea'; unitNames: string[] }
  | { kind: 'missing'; pot: SelfPot; unitId: string; unitName: string; boundary: string | null; reason: 'noMeter' | 'noReading' | 'replacement' | 'negative' | 'sameDay'; meterName: string | null }
  // Zwischenablesung ab der Warngrenze ohne Wahl des Vermieters (§ 9b Abs. 3 Alt. 2, Abweichung 22). `without` (#1479): Töpfe
  // derselben Wohnung, in denen an diesem Wechsel ein Stand fehlt.
  | { kind: 'farInterim'; unitId: string; unitName: string; boundary: string; readingDate: string; days: number; without?: SelfPot[]; overlap?: OverlapEdge }
// `readElsewhere` (#1479): Nur in `pots` fehlt der Stand, und über die ferne Ablesung des anderen Topfs ist entschieden.
export type SelfFinding =
  | { kind: 'datesDiffer'; boundary: string; readingDate: string; unitName: string; days: number; permille: number; far: boolean }
  | { kind: 'interimOff'; unitId: string; unitName: string; boundary: string; readingDate: string; days: number; permille: number; far: boolean; overlap?: OverlapEdge }
  | { kind: 'noInterim'; unitId: string; unitName: string; boundary: string; pots: SelfPot[]; status: InterimGapStatus | null; reason: string; tenancyIds: string[]; readElsewhere?: true; overlap?: OverlapEdge }
export type SelfPlan = {
  pots: SelfPot[]
  units: SelfUnitPlan[]
  // `estimatedArea`: Fläche des Topfs mit geschätztem Verbrauch; `overThreshold`: sie überschreitet die
  // Grenze des § 9a Abs. 2, der Topf wird ausschließlich nach Fläche verteilt (Heizung PR 13).
  // `devices`: Für den Topf ist an mindestens einer Wohnung ein Gerät angelegt (bzw. ein Wert des Ablesedienstes
  // eingetragen). Ohne ist nichts abzulesen, und der Topf geht nur nach Fläche (Systemprüfung).
  // `unequipped` (#690): die Wohnungen mit Fläche ohne Gerät des Topfs (und ohne Schätzung), während andere eins haben.
  // Ihr Verbrauch ist der Durchschnitt je m² der abgelesenen Wohnungen (`substitutePerM2`, wie der Vorschlag
  // „Durchschnitt des Gebäudes“ des § 9a Abs. 1); ihre Fläche zählt mit der geschätzten für die Grenze des § 9a Abs. 2
  // (`unequippedArea`). Ohne abgelesene Wohnung ist `substitutePerM2` null, und der Topf geht nur nach Fläche.
  // `unconnected`: Keine Wohnung mit Fläche hat einen Anschluss an diesen Topf (nur Warmwasser); er geht an niemanden.
  totals: Record<SelfPot, { area: number; consumption: number; measured: boolean; devices: boolean; unequipped: string[]; unequippedArea: number; substitutePerM2: number | null; estimatedArea: number; overThreshold: boolean; unconnected?: boolean }>
  problems: SelfProblem[]
  findings: SelfFinding[]
}
export type SelfWeights = { heating: number; water: number; both: number }

export const POT_METER: Record<SelfPot, MeterType> = { heating: 'waerme', water: 'warmwasser' }

// Tage von `from` bis `to`, beide eingeschlossen.
const spanDays = (from: string, to: string): number => dayNumber(to) - dayNumber(from) + 1
const maxText = (a: string, b: string): string => (a > b ? a : b)
const minText = (a: string, b: string): string => (a < b ? a : b)
const degreeDays = (from: string, to: string, table: DegreeDayTable): number => (from <= to ? degreeDayPermille([{ from, to }], table) : 0)

// ---------- Nutzer ----------

const GAP_LABEL: Record<Exclude<SelfRole, 'tenancy'>, string> = { vacancy: 'Leerstand', self: 'Eigennutzung', outside: 'außerhalb der Abrechnungseinheit' }

const ROLE_OF: Record<UnitUsage, Exclude<SelfRole, 'tenancy'>> = { vermietet: 'vacancy', eigen: 'self', ausgenommen: 'outside' }

// Die Nutzer einer Wohnung in der Heizperiode, nach Beginn: **die Halter der Belegung** (kernel/occupancy.ts, #1425), dieselbe
// Regel wie bei den übrigen Kosten. Ein Mietverhältnis ist Nutzer nur in seinen Kostentagen; jeder andere Tag gehört nach
// der Nutzung der Wohnung dem Leerstand, der Eigennutzung oder steht außerhalb, auch wenn ein Mietverhältnis daneben
// eingetragen ist. Wechselt die Nutzung (#259), ist jeder Abschnitt ein eigener Nutzer (§ 9b HeizkostenV: der Eintritt des
// Vermieters als Nutzer ist ein Nutzerwechsel). Ein Mietverhältnis mit Ende vor dem Beginn hat keinen Tag und ist kein
// Nutzer (#1426). Überschneiden sich zwei Mietverhältnisse (#204), behält jedes seine Tage; die Zeile des Vermieters wird
// in calc.ts negativ, wie bei jeder Überschneidung.
export function usersOf(unit: SelfUnit, tenancies: readonly SelfTenancy[], h: { from: string; to: string }): SelfUser[] {
  const usage: readonly UsageSpan[] = unit.usageSpans?.(h.from, h.to) ?? [{ ...h, days: spanDays(h.from, h.to), usage: unit.role === 'self' ? 'eigen' : unit.role === 'outside' ? 'ausgenommen' : 'vermietet' }]
  const held = occupancyOf({ period: h, units: [], tenancies: tenancies.filter((t) => t.unitId === unit.id) }, new Map([[unit.id, usage]])).byUnit.get(unit.id)
  if (!held) return []
  const tenants = held.stays
    .flatMap((s) => (s.cost ? [{ t: s.tenancy, span: s.cost }] : []))
    .sort((a, b) => compareText(a.span.from, b.span.from) || compareText(a.t.start, b.t.start) || compareText(a.t.id, b.t.id))
    .map(({ t, span }): SelfUser => ({ key: t.id, role: 'tenancy', tenancyId: t.id, unitId: unit.id, label: t.tenantName, from: span.from, to: span.to, days: spanDays(span.from, span.to), degreeDayPermille: 0 }))
  const others = ([['vermietet', held.vacant], ['eigen', held.self], ['ausgenommen', held.outside]] as const).flatMap(([kind, spans]) => spans.map(({ from, to }): SelfUser => {
    const role = ROLE_OF[kind]
    return { key: `${role}:${unit.id}:${from}`, role, tenancyId: null, unitId: unit.id, label: GAP_LABEL[role], from, to, days: spanDays(from, to), degreeDayPermille: 0 }
  }))
  // Zwei Nutzer mit demselben Beginn gibt es nur bei einer Überschneidung; die Sortierung ist stabil und behält deren Folge.
  return [...tenants, ...others].sort((a, b) => compareText(a.from, b.from))
}

// Die Heizperiode einer Wohnung, geteilt an jedem Beginn und Ende eines Nutzers. Ohne Überschneidung ist jedes Stück genau
// ein Nutzer; die gemeinsamen Tage zweier Mietverhältnisse sind ein Stück mit beiden. **Der Verbrauch der Wohnung wird je
// Stück gezählt, nie je Nutzer** (#1426): Sonst zählte die gemeinsame Zeit doppelt oder, ohne Ablesung an ihren Grenzen,
// gar nicht, und die Nachbarn trügen zu wenig oder den Verbrauch dieser Wohnung mit.
type Slice<U extends SelfUser> = { from: string; to: string; days: number; degreeDayPermille: number; users: U[] }
function slicesOf<U extends SelfUser>(users: readonly U[], table: DegreeDayTable): Slice<U>[] {
  const starts = [...new Set(users.flatMap((u) => [u.from, dayAfter(u.to)]))].sort(compareText)
  return starts.slice(0, -1).map((from, i) => {
    const to = dayBefore(starts[i + 1] ?? from)
    return { from, to, days: spanDays(from, to), degreeDayPermille: degreeDays(from, to, table), users: users.filter((u) => u.from <= from && u.to >= to) }
  })
}

// ---------- Ablesungen ----------

// Nach Datum; am selben Tag in der Reihenfolge der Erfassung, mehrere Zählerwechsel eines Tages verkettet (#1361,
// shared/readingOrder.ts): Sonst begänne eine Heizperiode, deren Grenze auf so einen Tag fällt, mit dem falschen Stand.
export const sortReadings = (readings: readonly SelfReading[]): SelfReading[] => orderReadings(readings)

// Je Grenze die Ablesung eines Zählers (`null`, wenn keine passt; Abweichung 9). `cells` ist die
// aufsteigende Liste aller Grenzen der Wohnung über H−1, H und H+1 samt den äußeren Nachbarn und
// enthält `boundaries`.
// 1. Gebunden vor nah: eine Ablesung aus dem Mieterwechsel gehört zu ihrer Grenze (bei mehreren die
//    nächste, bei gleichem Abstand die frühere).
// 2. Rückfall, Festlegung nach der Praxis der Messdienste ohne Quelle: die nächste ungebundene in der
//    Zelle der Grenze; genau in der Mitte gehört sie zur früheren Grenze, von zwei gleich weit
//    entfernten gilt die frühere. Eine an eine andere Grenze der Zellen gebundene zählt nicht mit.
// Zwei verschiedene Werte am selben Tag wählt diese Funktion nicht aus; das meldet `sameDayConflict`.
export function boundaryReadingsOf(sorted: readonly SelfReading[], boundaries: readonly string[], cells: readonly string[]): Map<string, SelfReading | null> {
  const nums = cells.map(dayNumber)
  const cellSet = new Set(cells)
  const nearest = (candidates: readonly SelfReading[], bn: number): SelfReading | null => {
    let best: SelfReading | null = null
    let bestDist = Number.POSITIVE_INFINITY
    let bestDay = 0
    for (const r of candidates) {
      const d = dayNumber(r.date)
      const dist = Math.abs(d - bn)
      if (dist < bestDist || (dist === bestDist && d < bestDay)) {
        best = r
        bestDist = dist
        bestDay = d
      }
    }
    return best
  }
  const out = new Map<string, SelfReading | null>()
  for (const b of boundaries) {
    const k = cells.indexOf(b)
    const bn = nums[k] ?? dayNumber(b)
    const tied = sorted.filter((r) => r.boundFor === b)
    if (tied.length > 0) {
      out.set(b, nearest(tied, bn))
      continue
    }
    const lo = nums[k - 1] ?? Number.NEGATIVE_INFINITY
    const hi = nums[k + 1] ?? Number.POSITIVE_INFINITY
    // Näher an dieser Grenze als an der früheren (strikt) und nicht ferner als an der späteren.
    out.set(b, nearest(sorted.filter((r) => {
      if (r.boundFor && cellSet.has(r.boundFor)) return false
      const d = dayNumber(r.date)
      return d - lo > bn - d && hi - d >= d - bn
    }), bn))
  }
  return out
}

// Ein anderer Wert desselben Zählers am selben Tag (ohne Zählerwechsel): ein Befund, keine Wahl (#69).
export function sameDayConflict(sorted: readonly SelfReading[], chosen: SelfReading): boolean {
  return !chosen.replacement && sorted.some((x) => x !== chosen && x.date === chosen.date && !x.replacement && x.value !== chosen.value)
}

// Verbrauch zwischen zwei Ablesungen desselben Zählers: Differenz der Stände, über Zählerwechsel
// hinweg mit dem Endstand des alten Geräts. Ein Wechsel ohne Endstand oder ein negativer Verbrauch
// ist ein Fall des § 9a (PR 13).
export function measuredBetween(sorted: readonly SelfReading[], a: SelfReading, b: SelfReading): { value: number } | { problem: 'replacement' | 'negative' } {
  const ia = sorted.indexOf(a)
  const ib = sorted.indexOf(b)
  if (ia < 0 || ib < 0 || ib <= ia) return { value: 0 }
  let sum = 0
  for (let k = ia + 1; k <= ib; k++) {
    const prev = sorted[k - 1]
    const cur = sorted[k]
    if (!prev || !cur) continue
    if (cur.replacement) {
      if (cur.oldEndValue === null || cur.oldEndValue === undefined) return { problem: 'replacement' }
      sum += cur.oldEndValue - prev.value
    } else {
      sum += cur.value - prev.value
    }
  }
  return sum < 0 ? { problem: 'negative' } : { value: sum }
}


// Wie weit eine Ablesung neben ihrer Grenze liegt: Tage, Gradtagsanteil der Tage dazwischen (ohne
// den früheren der beiden Tage, denn eine Ablesung gilt zum Tagesende) und ob die Warngrenze erreicht
// ist (`practice.reading-off-warning`: mindestens die Monate der Regel und ein Wintermonat
// dazwischen).
export function readingOff(boundary: string, date: string, table: DegreeDayTable, rule: ReadingOffWarning): { days: number; permille: number; far: boolean } {
  const early = minText(boundary, date)
  const late = maxText(boundary, date)
  const days = dayNumber(late) - dayNumber(early)
  if (days === 0) return { days: 0, permille: 0, far: false }
  const permille = degreeDays(dayAfter(early), late, table)
  const monthAway = date > boundary ? date >= shiftMonths(boundary, rule.months) : date <= shiftMonths(boundary, -rule.months)
  let winter = false
  for (let t = dayNumber(dayAfter(early)); t <= dayNumber(late) && !winter; t++) {
    winter = rule.winterMonths.includes(dayOf(t).slice(5, 7))
  }
  return { days, permille, far: monthAway && winter }
}

// ---------- Plan ----------

const POTS_OF: Record<HotWater, SelfPot[]> = { combined: ['heating', 'water'], separate: ['heating', 'water'], none: ['heating'] }
const emptyPot = (): SelfUserPot => ({ base: 0, consumption: 0, value: null, group: false })

// Schlüssel einer Schätzung in `SelfInput.estimates` (Heizung PR 13).
export const estimateKey = (unitId: string, pot: SelfPot): string => `${unitId}:${pot}`

export function planSelf(input: SelfInput): SelfPlan {
  const { h, table } = input
  const pots = POTS_OF[input.hotWater]
  const problems: SelfProblem[] = []
  const findings: SelfFinding[] = []
  const hDays = spanDays(h.from, h.to)
  const hDegree = degreeDays(h.from, h.to, table)
  const heatSplit = (u: { days: number; degreeDayPermille: number }): number => (input.changeSplit === 'degreeDays' ? u.degreeDayPermille : u.days)
  const heatSplitTotal = input.changeSplit === 'degreeDays' ? hDegree : hDays
  const splitOf = (pot: SelfPot, u: { days: number; degreeDayPermille: number }): number => (pot === 'heating' ? heatSplit(u) : u.days)
  const splitTotal = (pot: SelfPot): number => (pot === 'heating' ? heatSplitTotal : hDays)
  // Der Maßstab der Grundkosten der Heizung (§ 7 Abs. 1 Satz 5): Wohnfläche, beheizte Fläche oder umbauter Raum (#322).
  // Fehlt einer Wohnung mit Fläche der Wert, wird nicht verteilt (`noBasisValue`); ersetzt wird er nicht, auch nicht durch
  // die Wohnfläche (Durchsicht M1: sonst trüge eine später angelegte Wohnung still einen anderen Maßstab).
  const basisValueOf = (u: SelfUnit): number | null => (input.areaBasisHeat === 'volume' ? (u.volumeM3 ?? null) : input.areaBasisHeat === 'heatedArea' ? u.heatedAreaM2 : u.areaM2)
  const heatAreaOf = (u: SelfUnit): number => basisValueOf(u) || 0
  const areaOf = (pot: SelfPot, u: SelfUnit): number => (pot === 'heating' ? heatAreaOf(u) : u.noWater ? 0 : u.areaM2 || 0)
  // Heizung PR 12: Der Gerätetyp der Heizung folgt der Erfassung.
  const meterTypeOf = (pot: SelfPot): MeterType => (pot === 'heating' && input.capture === 'hca' ? 'hkv' : POT_METER[pot])
  // Eine Wohnung ohne Anschluss an das Warmwasser hat für diesen Topf keine Geräte, auch wenn welche angelegt sind.
  const noWaterIds = new Set(input.units.filter((u) => u.noWater).map((u) => u.id))
  const metersOf = (unitId: string, pot: SelfPot) => (pot === 'water' && noWaterIds.has(unitId) ? [] : input.meters.filter((m) => m.unitId === unitId && m.type === meterTypeOf(pot)))
  // Schätzung (Heizung PR 13): der geschätzte Verbrauch einer Wohnung in einem Topf für die ganze
  // Heizperiode. Er tritt nur an die Stelle des nicht erfassten Verbrauchs (§ 9a Abs. 1 Satz 1); die
  // Ablesungen der Wohnung bleiben deshalb in der Rechnung. Für Hinweise neben einem Wechsel und fehlende
  // Zwischenablesungen zählen die Geräte einer geschätzten Wohnung nicht mit (`liveMetersOf`): Ein Hinweis
  // auf eine Ablesung an einem ausgefallenen Gerät sagte nichts.
  const estimateOf = (unitId: string, p: SelfPot): number | undefined => (p === 'water' && noWaterIds.has(unitId) ? undefined : input.estimates?.get(estimateKey(unitId, p)))
  const liveMetersOf = (unitId: string, p: SelfPot) => (estimateOf(unitId, p) === undefined ? metersOf(unitId, p) : [])
  const startBoundary = dayBefore(h.from)
  // Der eingefrorene Endstand der abgeschlossenen Vorperiode steht in der Liste, auch wenn die
  // Ablesung seither geändert wurde; er gilt (er steht in der zugestellten Abrechnung).
  const openingOf = (meterId: string): SelfReading | null => input.opening?.get(meterId) ?? null
  const sortedOf = new Map(input.meters.map((m) => {
    const own = input.readings.filter((r) => r.meterId === m.id)
    const o = openingOf(m.id)
    const same = o ? own.find((x) => x.date === o.date && x.value === o.value) : undefined
    return [m.id, sortReadings(o && !same ? [...own, { ...o, boundFor: null }] : own)]
  }))

  const totals = Object.fromEntries(pots.map((p) => [p, {
    area: input.units.reduce((a, u) => a + areaOf(p, u), 0), consumption: 0, measured: false, devices: false, unequipped: [] as string[], unequippedArea: 0, substitutePerM2: null, estimatedArea: 0, overThreshold: false,
  }])) as SelfPlan['totals']
  // Ein Topf ohne einen einzigen Zähler ist nicht erfasst (nur nach Fläche, `heating.no-consumption`).
  // Fehlt in einem Topf mit Zählern einer Wohnung mit Fläche das Gerät, steht sie in `unequipped` (#690) und trägt den
  // Durchschnitt je m² der abgelesenen Wohnungen (unten); beim Ablesedienst bleibt es ein Fehler, denn dort fehlen Werte,
  // die sich nach § 9a schätzen lassen.
  const potHasMeters = Object.fromEntries(pots.map((p) => [p, input.units.some((u) => metersOf(u.id, p).length > 0)])) as Record<SelfPot, boolean>
  // Eine Einheit ohne Fläche (Garage) braucht keinen Wert (Durchsicht S1), ebenso ein Zimmer ohne eingetragene Fläche, für das sich keiner schätzen lässt (#1627).
  const noValue = input.areaBasisHeat === 'area' ? [] : input.units.filter((u) => (u.areaM2 || 0) > 0 && u.basisGuess !== 'none' && !((basisValueOf(u) ?? 0) > 0))
  if (input.areaBasisHeat !== 'area' && noValue.length > 0) problems.push({ kind: 'noBasisValue', basis: input.areaBasisHeat, unitNames: noValue.map((u) => u.name) })
  // Nachtrag der Integrationsdurchsicht zu #690: Hat keine Wohnung mit Fläche einen Anschluss an das Warmwasser, fehlt keine
  // Fläche, sondern der Topf hat keine Teilnehmer (`unconnected`); die Heizung wird trotzdem verteilt, der Topf Warmwasser
  // bleibt beim Vermieter (`heating.water-unconnected` in calc.ts).
  const withArea = input.units.filter((u) => (u.areaM2 || 0) > 0)
  const waterUnconnected = pots.includes('water') && withArea.length > 0 && withArea.every((u) => u.noWater)
  for (const p of pots) {
    if (p === 'water' && waterUnconnected) totals[p].unconnected = true
    else if (!(totals[p].area > 0) && !(p === 'heating' && noValue.length > 0)) problems.push({ kind: 'noArea', pot: p })
  }

  // § 9a Abs. 2 (Heizung PR 13): Überschreitet die geschätzte Fläche die Grenze der für die Verteilung
  // maßgeblichen Fläche dieses Topfs, wird er ausschließlich nach Fläche verteilt. „Überschreitet“:
  // streng größer, verglichen über Produkte, nie über einen gerundeten Anteil. Betroffen ist die Fläche
  // der Wohnung, auch wenn nur ein Teil der Heizperiode geschätzt ist (Festlegung, Abweichung 2 des Plans).
  // Steht vor den Wohnungen fest, denn sie fragen nach keiner Ablesung eines solchen Topfs (#1484).
  const unequippedIn = (p: SelfPot, u: SelfUnit): boolean => metersOf(u.id, p).length === 0 && estimateOf(u.id, p) === undefined && potHasMeters[p] && areaOf(p, u) > 0
  for (const p of pots) {
    totals[p].estimatedArea = input.units.filter((u) => estimateOf(u.id, p) !== undefined).reduce((a, u) => a + areaOf(p, u), 0)
    // #690: die Fläche der Wohnungen ohne Gerät zählt mit (ihr Verbrauch ist ebenso nicht erfasst); beim Ablesedienst
    // bleibt ein fehlender Wert ein Fehler.
    totals[p].unequippedArea = input.capture === 'serviceValues' ? 0 : input.units.filter((u) => unequippedIn(p, u)).reduce((a, u) => a + areaOf(p, u), 0)
    const affected = totals[p].estimatedArea + totals[p].unequippedArea
    if (affected > 0) {
      const limit = input.estimateThreshold?.()
      totals[p].overThreshold = limit !== undefined && affected * 100 > totals[p].area * limit
    }
  }

  const units: SelfUnitPlan[] = input.units.map((unit) => {
    const users: SelfUserPlan[] = usersOf(unit, input.tenancies, h).map((u) => ({
      ...u,
      degreeDayPermille: degreeDays(u.from, u.to, table),
      pots: { heating: emptyPot(), water: emptyPot() },
    }))
    const slices = slicesOf(users, table)
    const shared = slices.filter((x) => x.users.length > 1).map((slice) => ({
      slice, from: slice.from, to: slice.to, days: slice.days, degreeDayPermille: slice.degreeDayPermille, userKeys: slice.users.map((u) => u.key), pots: { heating: emptyPot(), water: emptyPot() },
    }))
    const boundarySet = new Set<string>([startBoundary, h.to])
    for (const u of users) {
      boundarySet.add(dayBefore(u.from))
      boundarySet.add(u.to)
    }
    const boundaries = [...boundarySet].sort()
    const cells = [...new Set([input.neighbors.before, ...(input.outerChanges?.get(unit.id) ?? []), ...boundaries, input.neighbors.after])].sort()
    const readingAt = new Map<string, Map<string, SelfReading | null>>()
    const sameDayCovered: Record<SelfPot, string[]> = { heating: [], water: [] }
    for (const p of pots) {
      for (const m of metersOf(unit.id, p)) {
        const sorted = sortedOf.get(m.id) ?? []
        const at = boundaryReadingsOf(sorted, boundaries, cells)
        const o = openingOf(m.id)
        if (o) at.set(startBoundary, sorted.find((x) => x.date === o.date && x.value === o.value) ?? null)
        readingAt.set(m.id, at)
        // Zwei verschiedene Werte am selben Tag (Abweichung 9); der eingefrorene Anfangsstand gilt.
        for (const b of boundaries) {
          const chosen = at.get(b) ?? null
          if (chosen && !(o && b === startBoundary) && sameDayConflict(sorted, chosen)) {
            // Bei einer geschätzten Wohnung ist diese Grenze dann nicht erfasst, und die Schätzung deckt sie
            // (Heizung PR 13); sonst ein Befund (PR 10 Abweichung 9).
            if (estimateOf(unit.id, p) !== undefined) {
              at.set(b, null)
              // Durchsicht von #242, G-M7: die Grenze merken; der Hinweis spricht dann nicht von widerspruchsfreien Ablesungen.
              if (!sameDayCovered[p].includes(b)) sameDayCovered[p].push(b)
            } else problems.push({ kind: 'missing', pot: p, unitId: unit.id, unitName: unit.name, boundary: b, reason: 'sameDay', meterName: m.name })
          }
        }
      }
    }
    const consumption: Record<SelfPot, number> = { heating: 0, water: 0 }
    const measured: SelfUnitPlan['measured'] = []
    const answerAt = (b: string): InterimGapStatus | null => input.gaps.find((x) => x.unitId === unit.id && x.date === b)?.status ?? null
    // Ein Wechsel ist, wo ein Nutzer auszieht und am nächsten Tag einer beginnt. Ein weiteres Mietverhältnis daneben ändert
    // daran nichts (#1426): Vorher zählte nur der nächste in der Liste, und ein kurzes innerhalb des Vormieters verdeckte den
    // Wechsel danach samt der Rückfrage zu einer fernen Ablesung.
    const isChange = (b: string): boolean => users.some((u) => u.to === b) && users.some((u) => u.from === dayAfter(b))
    // Integrationsdurchsicht 0.13.0, S2: Ein Wechsel nur zwischen Rollen des Vermieters (Leerstand, Eigennutzung,
    // außerhalb) betrifft keinen Mieter; § 9b Abs. 1 verlangt dort keine Zwischenablesung, und es gibt weder Befund noch
    // Frage. Ohne Ablesung wird dort wie bisher nach § 9b Abs. 3 geteilt, mit einer nahen Ablesung nach ihr, und eine
    // ferne gilt von selbst als nicht hinreichend genau (S-2 unten, `landlordFar`); das alles verschiebt nur Geld
    // zwischen den Zeilen des Vermieters.
    const tenantChange = (b: string): boolean => isChange(b) && users.some((u) => (u.to === b || u.from === dayAfter(b)) && u.tenancyId !== null)
    // Beginn oder Ende einer Überschneidung zweier Mietverhältnisse, an dem niemand zugleich aus- und einzieht (#1444). Ohne
    // oder mit naher Ablesung gibt es dort keinen Befund: Welches Datum falsch ist, sagt erst der Vermieter
    // (`tenancy.overlap`). Eine ferne Ablesung verwendet der Plan aber nicht still, sondern fragt wie an jedem Wechsel.
    const overlapEdge = (b: string): OverlapEdge | null => {
      const now = slices.find((x) => x.to === b)?.users.length ?? 0
      const next = slices.find((x) => x.from === dayAfter(b))?.users.length ?? 0
      return isChange(b) || now === 0 || next === 0 || Math.max(now, next) < 2 ? null : next > now ? 'start' : 'end'
    }
    const farEdge = (b: string): boolean => overlapEdge(b) !== null && (offAt.get(b)?.far ?? false)
    // Wie weit die Ablesungen einer Grenze daneben liegen (die fernste über alle Zähler).
    const offAt = new Map<string, { date: string; days: number; permille: number; far: boolean }>()
    // Durchsicht von #242, G-I2: Die Geräte einer geschätzten Wohnung zählen hier mit, wenn ihre Ablesung an der
    // Grenze einen behaltenen Messwert begrenzt: Behält der Vormieter
    // seinen Wert bis zu einer Ablesung Wochen nach dem Wechsel, entscheidet der Vermieter wie ohne Schätzung, ob sie
    // gilt oder nach § 9b Abs. 3 geteilt wird. Ohne solchen Stand sagte ein Hinweis zum ausgefallenen Gerät nichts.
    // #1444: Der Messwert reicht bis zur nächsten Grenze mit Stand, nicht nur bis zur Nachbargrenze; sonst gälte die ferne
    // Ablesung still, sobald ein dritter Nutzer dazwischen steht. Und ist alles abgelesen, ersetzt die Schätzung jeden
    // Messwert: Beide Antworten ergäben dasselbe, also keine Frage. Gerechnet wird, als gälte die Ablesung an `b`.
    const allAt = (p: SelfPot, b: string): boolean => metersOf(unit.id, p).every((m) => (readingAt.get(m.id)?.get(b) ?? null) !== null)
    const ownFar = (p: SelfPot, b: string): boolean => metersOf(unit.id, p).some((m) => {
      const d = readingAt.get(m.id)?.get(b)?.date ?? b
      return d !== b && readingOff(b, d, table, input.offRule()).far
    })
    // Fehlt am Wechsel der Stand eines anderen Topfs, heißt „nicht möglich“ oder „nicht durchgeführt“: keine Zwischenablesung an
    // diesem Wechsel. Eine Ablesung weit daneben gilt dann nicht (§ 9b Abs. 3), nur mit „Ablesung verwenden“ (#1479).
    const lacking = (b: string): SelfPot[] => pots.filter((p) => liveMetersOf(unit.id, p).some((m) => (readingAt.get(m.id)?.get(b) ?? null) === null))
    const declined = (p: SelfPot, b: string): boolean => {
      const answer = answerAt(b)
      return (answer === 'missed' || answer === 'impossible') && tenantChange(b) && lacking(b).length > 0 && ownFar(p, b)
    }
    const usableAt = (p: SelfPot, b: string): boolean => {
      if (estimateOf(unit.id, p) === undefined) return true
      const meters = metersOf(unit.id, p)
      if (meters.length === 0 || !allAt(p, b)) return false
      const counts = (x: string): boolean => x === b || x === startBoundary || x === h.to ||
        (allAt(p, x) && answerAt(x) !== 'imprecise' && !declined(p, x) && !(isChange(x) && !tenantChange(x) && ownFar(p, x)))
      const cuts = boundaries.filter(counts)
      const kept = cuts.slice(1).map((to, i) => {
        const from = cuts[i] ?? to
        return { from, to, measured: meters.every((m) => {
          const start = readingAt.get(m.id)?.get(from) ?? null
          const end = readingAt.get(m.id)?.get(to) ?? null
          return start !== null && end !== null && !('problem' in measuredBetween(sortedOf.get(m.id) ?? [], start, end))
        }) }
      })
      return kept.some((x) => !x.measured) && kept.some((x) => x.measured && (x.from === b || x.to === b))
    }
    for (const b of boundaries) {
      // Je Topf, dessen Geräte alle abgelesen sind: Fehlt nur der Stand des Warmwassers, begrenzt die Ablesung der Heizung
      // ihren Verbrauch trotzdem (#1479). Fehlt ein Stand im Topf, teilt § 9b Abs. 3 ihn ohnehin.
      // Geht ein Topf nach § 9a Abs. 2 nur nach Fläche, zählt seine ferne Ablesung nicht: keine Frage und kein Hinweis (#1484).
      const dates = pots.flatMap((p) => (usableAt(p, b) && allAt(p, b) && !(totals[p].overThreshold && ownFar(p, b)) ? metersOf(unit.id, p) : [])).flatMap((m) => readingAt.get(m.id)?.get(b)?.date ?? [])
      const farthest = dates.filter((d) => d !== b).reduce<string | null>((a, d) => (a === null || Math.abs(dayNumber(d) - dayNumber(b)) > Math.abs(dayNumber(a) - dayNumber(b)) ? d : a), null)
      if (farthest !== null) offAt.set(b, { date: farthest, ...readingOff(b, farthest, table, input.offRule()) })
    }
    const overlapOf = (b: string): { overlap?: OverlapEdge } => {
      const edge = overlapEdge(b)
      return edge === null ? {} : { overlap: edge }
    }
    // Ab der Warngrenze neben einem Wechsel wählt der Vermieter (§ 9b Abs. 3 Alt. 2, Abweichung 22).
    for (const b of boundaries.filter((x) => tenantChange(x) || farEdge(x))) {
      const off = offAt.get(b)
      const answer = answerAt(b)
      const without = lacking(b)
      const settled = answer === 'imprecise' || answer === 'useReading' || (without.length > 0 && tenantChange(b) && (answer === 'missed' || answer === 'impossible'))
      if (off?.far && !settled) {
        problems.push({ kind: 'farInterim', unitId: unit.id, unitName: unit.name, boundary: b, readingDate: off.date, days: off.days, ...(without.length > 0 ? { without } : {}), ...overlapOf(b) })
      }
    }

    // Grundkosten: Fläche der Wohnung im Topf mal Anteil an Gradtagen bzw. Tagen der Heizperiode.
    for (const p of pots) {
      for (const u of [...users, ...shared]) u.pots[p].base = (totals[p].area > 0 ? areaOf(p, unit) / totals[p].area : 0) * (splitOf(p, u) / splitTotal(p))
    }

    const filled: Record<SelfPot, number> = { heating: 0, water: 0 }
    const estimateComplete: Record<SelfPot, boolean> = { heating: false, water: false }
    const replacesMeasured: Record<SelfPot, boolean> = { heating: false, water: false }
    // Was zum Verbrauch der Wohnung fehlt, sperrt die Verteilung, außer der Topf geht nach § 9a Abs. 2 nur nach Fläche (#1492).
    // Erfasst ist der Verbrauch auch dann nicht: Er taugt nicht als Maß für eine Schätzung.
    const uncaptured = new Set<SelfPot>()
    const lacks = (p: SelfPot, what: Pick<Extract<SelfProblem, { kind: 'missing' }>, 'boundary' | 'reason' | 'meterName'>): void => {
      uncaptured.add(p)
      if (!totals[p].overThreshold) problems.push({ kind: 'missing', pot: p, unitId: unit.id, unitName: unit.name, ...what })
    }
    for (const p of pots) {
      const meters = metersOf(unit.id, p)
      const estimated = estimateOf(unit.id, p)
      if (meters.length === 0 && estimated === undefined) {
        if (unequippedIn(p, unit)) {
          if (input.capture === 'serviceValues') lacks(p, { boundary: null, reason: 'noMeter', meterName: null })
          else totals[p].unequipped.push(unit.id)
        }
        continue
      }
      // „Nach § 9b Abs. 3“ gewählt: die Ablesung gilt als nicht hinreichend genau (Abweichung 22). An einer Grenze nur
      // zwischen Rollen des Vermieters gilt eine ferne Ablesung von selbst so (Durchsicht von PR #426, S-2; Festlegung):
      // Kein Mieter ist betroffen, es gibt keine Frage, und eine dort gespeicherte Antwort wird nicht mehr gebraucht.
      const landlordFar = (b: string): boolean => isChange(b) && !tenantChange(b) && (offAt.get(b)?.far ?? false)
      const has = (b: string): boolean => answerAt(b) !== 'imprecise' && !declined(p, b) && !landlordFar(b) && meters.every((m) => (readingAt.get(m.id)?.get(b) ?? null) !== null)
      // Ohne Schätzung fehlt ein Stand zu Beginn oder Ende (ein Fall des § 9a); mit Schätzung deckt sie ihn.
      if (estimated === undefined) {
        for (const b of [startBoundary, h.to]) {
          for (const m of meters) {
            if ((readingAt.get(m.id)?.get(b) ?? null) === null) lacks(p, { boundary: b, reason: 'noReading', meterName: m.name })
          }
        }
      }
      // Gruppen: aufeinander folgende Stücke, zwischen denen die Ablesung fehlt (§ 9b Abs. 3).
      const groups: Slice<SelfUserPlan>[][] = []
      slices.forEach((x, i) => {
        const prev = slices[i - 1]
        const last = groups[groups.length - 1]
        if (prev && !has(prev.to) && last) last.push(x)
        else groups.push([x])
      })
      const usersIn = (g: readonly Slice<SelfUserPlan>[]): SelfUserPlan[] => users.filter((u) => g.some((x) => x.users.includes(u)))
      // Verbrauch einer Gruppe zwischen ihren äußeren Grenzen, mit den Differenzen je Gerät vor dem Faktor;
      // `null`, wenn er nicht erfasst ist. Zwischen zwei Gruppen haben alle Geräte einen Stand; fehlt einer, dann zu Beginn
      // oder Ende der Heizperiode, und das ist oben gemeldet.
      const measuredOf = (g: readonly Slice<SelfUserPlan>[]): { v: number; raws: [string, number][] } | null => {
        const first = g[0]
        const lastSlice = g[g.length - 1]
        if (!first || !lastSlice || meters.length === 0) return null
        const from = dayBefore(first.from)
        const to = lastSlice.to
        let v = 0
        let ok = true
        const raws: [string, number][] = []
        for (const m of meters) {
          const a = readingAt.get(m.id)?.get(from) ?? null
          const b = readingAt.get(m.id)?.get(to) ?? null
          if (a === null || b === null) {
            ok = false
            continue
          }
          const result = measuredBetween(sortedOf.get(m.id) ?? [], a, b)
          if ('problem' in result) {
            ok = false
            if (estimated === undefined) lacks(p, { boundary: to, reason: result.problem, meterName: m.name })
            continue
          }
          // Heizung PR 12: jede Differenz mit dem Faktor ihres Geräts.
          // #342: und mit der Umrechnung seiner Einheit, damit alle Zähler eines Topfs in derselben stehen.
          v += result.value * (m.factor ?? 1) * (m.scale ?? 1)
          raws.push([m.id, result.value])
        }
        return ok ? { v, raws } : null
      }
      // Ein Verbrauch für eine Gruppe: ein Stück ganz, sonst nach Gradtagen bzw. Tagen geteilt (§ 9b Abs. 3). Jeder Nutzer
      // bekommt den Teil für seine Tage voll, auch wenn ein zweiter sie ebenso trägt (#204): Zusammen haben sie dann mehr
      // als `v`, gezählt wird in `consumption` aber nur `v`.
      const assign = (g: readonly Slice<SelfUserPlan>[], v: number, fromEstimate: boolean): void => {
        const splitSum = g.reduce((a, x) => a + splitOf(p, x), 0)
        for (const u of usersIn(g)) {
          const own = g.filter((x) => x.users.includes(u))
          const part = own.length === g.length ? v : splitSum > 0 ? (v * own.reduce((a, x) => a + splitOf(p, x), 0)) / splitSum : 0
          const pot = u.pots[p]
          pot.value = pot.value === null ? part : pot.value + part
          if (own.length < g.length) pot.group = true
          if (fromEstimate) pot.estimated = true
        }
        for (const x of shared) if (g.includes(x.slice)) x.pots[p].value = splitSum > 0 ? (v * splitOf(p, x)) / splitSum : 0
      }
      // Ein abgelesener Verbrauch: zugeteilt und je Gerät für den Ausweis festgehalten.
      const keep = (g: readonly Slice<SelfUserPlan>[], m: { v: number; raws: [string, number][] }): void => {
        const first = g[0]
        const lastSlice = g[g.length - 1]
        if (!first || !lastSlice) return
        for (const [id, raw] of m.raws) measured.push({ meterId: id, pot: p, raw, userKeys: usersIn(g).map((u) => u.key), from: first.from, to: lastSlice.to })
        consumption[p] += m.v
        assign(g, m.v, false)
      }
      const results = groups.map((g) => ({ g, m: measuredOf(g) }))
      if (estimated === undefined) {
        for (const { g, m } of results) if (m !== null) keep(g, m)
        continue
      }
      // § 9a Abs. 1 Satz 1 (Heizung PR 13, Prüfbericht A5; Durchsicht von #242, R-I4): Der geschätzte Verbrauch tritt nur an die Stelle
      // des nicht erfassten. Er gilt für die ganze Heizperiode der Wohnung; Nutzer ohne erfassten Verbrauch
      // bekommen zusammen ihren Anteil daran nach Gradtagen bzw. Tagen (wie § 9b Abs. 3), Nutzer mit gültigen
      // Ablesungen (etwa der Vormieter bis zur Zwischenablesung) behalten ihren Messwert, und kein Geld
      // wandert zwischen ihnen. Ist alles vollständig abgelesen, ersetzt die Schätzung alles (sie ist dann die
      // Markierung „unbrauchbar“, Abweichung 3 des Plans) und wird gemeldet (Prüfbericht A9).
      const complete = results.length > 0 && results.every((x) => x.m !== null)
      estimateComplete[p] = complete
      if (!complete) for (const { g, m } of results) if (m !== null) keep(g, m)
      const open = complete ? slices : results.filter((x) => x.m === null).flatMap((x) => x.g)
      // Durchsicht von #242 Runde 2, N-I2: Ersetzt die Schätzung bei einem Nutzer ein gemessenes Teilstück (zwei Stände
      // desselben Geräts mit Abstand in seinem Zeitraum)? Ein bloßer Anfangsstand ist kein abgelesener Zeitraum.
      replacesMeasured[p] = !complete && open.some((x) => meters.some((m) => new Set((sortedOf.get(m.id) ?? [])
        .map((r) => r.date).filter((d) => d >= dayBefore(x.from) && d <= x.to)).size >= 2))
      const splitAll = slices.reduce((a, x) => a + splitOf(p, x), 0)
      const part = splitAll > 0 ? (estimated * open.reduce((a, x) => a + splitOf(p, x), 0)) / splitAll : 0
      consumption[p] += part
      filled[p] = part
      assign(open, part, true)
    }

    // Die Grenzen der Wohnung mit ihren Ablesungen (Ausweis, Ampel, Hinweise).
    const bounds: SelfBoundary[] = boundaries
      .filter((b) => b === startBoundary || b === h.to || tenantChange(b) || farEdge(b))
      .map((b) => {
        const live = pots.flatMap((p) => liveMetersOf(unit.id, p))
        const all = live.map((m) => readingAt.get(m.id)?.get(b)?.date ?? null)
        const missingMeters = live.filter((_, i) => all[i] === null).map((m) => (m.number ? { name: m.name, number: m.number } : { name: m.name }))
        const kind = b === startBoundary ? 'start' : b === h.to ? 'end' : 'change'
        const gap = kind === 'change' ? answerAt(b) : null
        const edge = kind === 'change' ? overlapEdge(b) : null
        const off = offAt.get(b)
        return { date: b, kind, readingDates: all, missingMeters, gap, far: off?.far ?? false, ...(kind === 'change' && off && !all.includes(off.date) ? { estimatedOffDays: off.days } : {}), ...(edge !== null ? { overlapEdge: edge } : {}) }
      })
    // Hinweise an den Wechseln: Ablesung daneben, oder keine (dann mit der Antwort des Vermieters).
    for (const bd of bounds.filter((x) => x.kind === 'change')) {
      const answer = input.gaps.find((x) => x.unitId === unit.id && x.date === bd.date)
      const imprecise = answer?.status === 'imprecise'
      const lack = lacking(bd.date)
      const off = offAt.get(bd.date)
      const offFinding = (): void => {
        if (off) findings.push({ kind: 'interimOff', unitId: unit.id, unitName: unit.name, boundary: bd.date, readingDate: off.date, days: off.days, permille: off.permille, far: off.far, ...overlapOf(bd.date) })
      }
      const missingPots = imprecise ? pots.filter((p) => liveMetersOf(unit.id, p).length > 0 || usableAt(p, bd.date)) : pots.filter((p) => lack.includes(p) || declined(p, bd.date))
      const around = users.filter((u) => u.to === bd.date || u.from === dayAfter(bd.date))
      const noInterim = (missing: SelfPot[], status: InterimGapStatus | null, readElsewhere: boolean): void => {
        findings.push({
          kind: 'noInterim', unitId: unit.id, unitName: unit.name, boundary: bd.date, pots: missing,
          status, reason: answer?.reason ?? '', tenancyIds: around.flatMap((u) => (u.tenancyId ? [u.tenancyId] : [])), ...(readElsewhere ? { readElsewhere: true as const } : {}), ...overlapOf(bd.date),
        })
      }
      // #1479: Die eine Antwort gilt der fernen Ablesung; der Stand des anderen Topfs fehlt trotzdem. Am Rand einer Überschneidung
      // war keine Ablesung Pflicht.
      const farBeside = off?.far === true && lack.length > 0
      if (farBeside && (answer?.status === 'useReading' || imprecise) && tenantChange(bd.date)) noInterim(lack, null, true)
      if (farBeside && answer?.status === 'useReading') {
        offFinding()
        continue
      }
      if (missingPots.length > 0) {
        // „Ablesung verwenden“ passt nicht zu einer fehlenden Ablesung und zählt dann nicht als Antwort.
        if (tenantChange(bd.date) || imprecise) noInterim(missingPots, answer && answer.status !== 'useReading' ? answer.status : null, false)
        continue
      }
      offFinding()
    }

    const readings: SelfReadingView[] = pots.flatMap((p) => metersOf(unit.id, p).flatMap((m) => bounds.map((bd) => {
      const r = readingAt.get(m.id)?.get(bd.date) ?? null
      const oldEnd = r?.replacement && r.oldEndValue !== null && r.oldEndValue !== undefined ? { oldEndValue: r.oldEndValue } : {}
      return { meterId: m.id, meterName: m.name, ...(m.unit ? { meterUnit: m.unit } : {}), pot: p, boundary: bd.date, date: r?.date ?? null, value: r?.value ?? null, ...oldEnd }
    })))
    const estimatedPots = { heating: estimateOf(unit.id, 'heating') !== undefined, water: estimateOf(unit.id, 'water') !== undefined }
    const captured = Object.fromEntries((['heating', 'water'] as const).map((p) => [p,
      pots.includes(p) && !estimatedPots[p] && metersOf(unit.id, p).length > 0 &&
      !uncaptured.has(p) && !problems.some((x) => x.kind === 'missing' && x.unitId === unit.id && x.pot === p),
    ])) as Record<SelfPot, boolean>
    return { unit, heatArea: heatAreaOf(unit), users, boundaries: bounds, readings, consumption, measured, estimated: estimatedPots, captured, estimateComplete, sameDayCovered, replacesMeasured, ...(shared.length > 0 ? { shared: shared.map(({ from, to, userKeys, pots: sharedPots }) => ({ from, to, userKeys, pots: sharedPots })), filled } : {}) }
  })

  // #690: Der Verbrauch einer Wohnung ohne Gerät ist der Durchschnitt je m² der Wohnungen, deren Verbrauch ohne
  // Schätzung und ohne Fehler erfasst ist (dieselbe Rechnung wie `estimateProposals`, „Durchschnitt des Gebäudes“), über
  // die Heizperiode auf ihre Nutzer nach Gradtagen bzw. Tagen geteilt wie eine Schätzung. **Festlegung von Mietfuchs**, nicht
  // entschieden: Die Verordnung kennt für eine nie ausgestattete Wohnung keinen eigenen Weg. Dafür: „grundsätzlich“ geht
  // jede den Verbrauch einbeziehende Abrechnung der reinen Flächenabrechnung vor (VIII ZR 329/14, Rn. 17); VIII ZR 261/06,
  // Rn. 15, lehnte § 9a bei fehlender Ausstattung nur mangels Schätzungsgrundlage ab; die 25-%-Grenze ist die Grenze der
  // Ersatzkriterien (VIII ZR 264/19, Rn. 28). Dagegen: rein nach Fläche, wenn ein verbrauchsbezogener Anteil nicht ermittelt
  // werden kann (VIII ZR 329/14, Rn. 18, mit Verweis auf VIII ZR 261/06); für eine einzelne Wohnung ohne Gerät neben
  // ausgestatteten ist das nicht entschieden. Sind alle übrigen Wohnungen geschätzt, gibt es keinen Durchschnitt
  // (`substitutePerM2` null), und der Topf geht nur nach Fläche.
  for (const p of pots) {
    if (totals[p].unequipped.length === 0) continue
    const others = units.filter((u) => u.captured[p] && areaOf(p, u.unit) > 0)
    const sumArea = others.reduce((a, u) => a + areaOf(p, u.unit), 0)
    const sumUse = others.reduce((a, u) => a + u.consumption[p], 0)
    totals[p].substitutePerM2 = sumArea > 0 && sumUse > 0 ? sumUse / sumArea : null
    const perM2 = totals[p].substitutePerM2
    for (const u of units.filter((x) => totals[p].unequipped.includes(x.unit.id))) {
      if (perM2 === null) continue
      const v = perM2 * areaOf(p, u.unit)
      // Über die Stücke, nicht die Nutzer: Bei einer Überschneidung trägt jeder seine Tage voll (#1426).
      const slices = slicesOf(u.users, table)
      const splitSum = slices.reduce((a, x) => a + splitOf(p, x), 0)
      for (const x of u.shared ?? []) {
        const slice = slices.find((y) => y.from === x.from)
        x.pots[p].value = slice && splitSum > 0 ? (v * splitOf(p, slice)) / splitSum : 0
      }
      for (const user of u.users) {
        user.pots[p].value = splitSum > 0 ? (v * splitOf(p, user)) / splitSum : 0
        user.pots[p].substituted = true
      }
      if (u.filled) u.filled[p] = v
      u.consumption[p] += v
    }
  }

  // Summe des Verbrauchs je Topf, dann die Bruchteile.
  for (const p of pots) {
    totals[p].consumption = units.reduce((a, u) => a + u.consumption[p], 0)
    totals[p].devices = potHasMeters[p]
    totals[p].measured = potHasMeters[p] && totals[p].consumption > 0 && (totals[p].unequipped.length === 0 || totals[p].substitutePerM2 !== null)
    for (const u of units) {
      for (const user of [...u.users, ...(u.shared ?? [])]) {
        const v = user.pots[p].value
        user.pots[p].consumption = totals[p].measured && v !== null ? v / totals[p].consumption : 0
      }
    }
  }

  // Ablesung neben dem Stichtag (Facette 5): je äußerer Grenze die größte Abweichung über alle Zähler.
  for (const b of [startBoundary, h.to]) {
    let worst: { date: string; unitName: string } | null = null
    for (const u of units) {
      for (const d of u.boundaries.find((x) => x.date === b)?.readingDates ?? []) {
        if (d === null || d === b) continue
        if (worst === null || Math.abs(dayNumber(d) - dayNumber(b)) > Math.abs(dayNumber(worst.date) - dayNumber(b))) worst = { date: d, unitName: u.unit.name }
      }
    }
    if (worst) {
      const off = readingOff(b, worst.date, table, input.offRule())
      findings.push({ kind: 'datesDiffer', boundary: b, readingDate: worst.date, unitName: worst.unitName, days: off.days, permille: off.permille, far: off.far })
    }
  }

  return { pots, units, totals, problems, findings }
}

// ---------- Gewichte (Entwurf 8.5, 8.6) ----------

// g_r(T) = (1 − p_T) · Grundanteil + p_T · Verbrauchsanteil; ohne erfassten Verbrauch nur der
// Grundanteil (`heating.no-consumption`); bei `overThreshold` ebenso nur der Grundanteil (§ 9a Abs. 2,
// Heizung PR 13). g_r(both) = (1 − α) · g_r(heating) + α · g_r(water).
// `shares` in Prozent, `alpha` als Bruchteil (`null`: keine verbundene Warmwasserbereitung).
function weightOf(plan: SelfPlan, shares: { heating: number; water: number }, alpha: number | null, user: { pots: Record<SelfPot, SelfUserPot> }): SelfWeights {
  const g = (p: SelfPot): number => {
    if (!plan.pots.includes(p)) return 0
    // Nicht erfasst oder nach § 9a Abs. 2 nur nach Fläche (Heizung PR 13): kein Anteil nach Verbrauch.
    const share = plan.totals[p].measured && !plan.totals[p].overThreshold ? shares[p] / 100 : 0
    return (1 - share) * user.pots[p].base + share * user.pots[p].consumption
  }
  const heating = g('heating')
  const water = g('water')
  return { heating, water, both: alpha === null ? heating : (1 - alpha) * heating + alpha * water }
}
// Wie oft das Gewicht eines Nutzers in die ganze Heizperiode passt, für den Vorschlag nach § 560 (#1456 ff.): je Topf der Teil nach
// Grundkosten und der nach Verbrauch mit dem Kehrwert seines Maßes. Grundkosten teilen nach Gradtagen oder Tagen (`changeSplit`),
// Warmwasser nach Tagen; ein für den Nutzer abgelesener Verbrauch der Heizung fällt mit der Kälte an, also nach Gradtagen, und
// ein geteilter, geschätzter oder ersetzter folgt der Teilung. `measured`: Es zählt ein abgelesener Heizverbrauch mit.
export function yearScaleOf(plan: SelfPlan, shares: { heating: number; water: number }, alpha: number | null, target: keyof SelfWeights, user: SelfUserPlan, by: { days: number; degrees: number; changeSplit: 'degreeDays' | 'time' }): { scale: number; degrees: boolean; measured: boolean } {
  const own = weightOf(plan, shares, alpha, user)[target]
  const { heating, water } = user.pots
  const read = !heating.group && heating.estimated !== true && heating.substituted !== true
  const split = by.changeSplit === 'degreeDays' ? by.degrees : by.days
  const year = weightOf(plan, shares, alpha, { pots: {
    heating: { ...heating, base: heating.base * split, consumption: heating.consumption * (read ? by.degrees : split) },
    water: { ...water, base: water.base * by.days, consumption: water.consumption * by.days },
  } })[target]
  const measured = target !== 'water' && read && plan.totals.heating.measured && !plan.totals.heating.overThreshold && shares.heating > 0
  return { scale: own > 0 ? year / own : target === 'water' ? by.days : split, degrees: target !== 'water' && (by.changeSplit === 'degreeDays' || measured), measured }
}
export function weightsOf(plan: SelfPlan, shares: { heating: number; water: number }, alpha: number | null): Map<string, SelfWeights> {
  return new Map(plan.units.flatMap((u) => u.users.map((user): [string, SelfWeights] => [user.key, weightOf(plan, shares, alpha, user)])))
}
// Was zwei Nutzer derselben Wohnung für ihre gemeinsamen Tage je tragen (#1435): Genau so viel tragen die Mieter bei einer
// Überschneidung zusammen zu viel, denn der Verbrauch der Wohnung zählt gegenüber den anderen nur einmal (#1426).
export function sharedWeightsOf(plan: SelfPlan, shares: { heating: number; water: number }, alpha: number | null, first: string, second: string): SelfWeights {
  return plan.units.flatMap((u) => u.shared ?? []).filter((x) => x.userKeys.includes(first) && x.userKeys.includes(second))
    .map((x) => weightOf(plan, shares, alpha, x))
    .reduce((a, w) => ({ heating: a.heating + w.heating, water: a.water + w.water, both: a.both + w.both }), { heating: 0, water: 0, both: 0 })
}

// ---------- Schätzung nach § 9a: Vorschläge (Heizung PR 13, Entwurf 8.7) ----------

// Die Fläche einer Wohnung im Topf: beheizte Fläche nur beim Topf Heizung, wenn eingestellt (§ 7 Abs. 1
// Satz 5), sonst Wohnfläche (§ 8 Abs. 1).
const potAreaOf = (u: SelfUnitPlan, p: SelfPot): number => (p === 'heating' ? u.heatArea : u.unit.noWater ? 0 : u.unit.areaM2 || 0)

// Die drei Wege des § 9a Abs. 1 als Vorschläge für eine Wohnung und einen Topf.
// - Durchschnitt des Gebäudes (Vorgabe): Summe des erfassten Verbrauchs der übrigen Wohnungen ohne
//   Schätzung und ohne Fehler durch ihre Fläche, mal der Fläche der Wohnung (Abweichung 7 des Plans).
// - Vergleichbare andere Räume: dieselbe Rechnung für eine einzelne Wohnung; welche vergleichbar ist,
//   wählt der Vermieter, deshalb ohne eigenen Wert und mit der Liste `comparable` (Abweichung 6).
// - Vergleichbare Zeiträume: derselbe Topf derselben Wohnung in der vorigen Heizperiode, nur bei
//   gleicher Länge (Abweichung 5) und gleichem Beginnmonat: Januar bis Juni sagt nichts über Juli bis Dezember (#1173).
export function estimateProposals(plan: SelfPlan, prev: SelfPlan | null, mismatch: PeriodMismatch | null, unitId: string, pot: SelfPot): { proposals: EstimateProposal[]; comparable: ComparableUnit[] } {
  const target = plan.units.find((u) => u.unit.id === unitId)
  const area = target ? potAreaOf(target, pot) : 0
  const others = plan.units.filter((u) => u.unit.id !== unitId && u.captured[pot] && potAreaOf(u, pot) > 0)
  const comparable: ComparableUnit[] = others.map((u) => {
    const perM2 = u.consumption[pot] / potAreaOf(u, pot)
    return { unitId: u.unit.id, unitName: u.unit.name, perM2, value: perM2 * area }
  })
  const sumArea = others.reduce((a, u) => a + potAreaOf(u, pot), 0)
  const sumUse = others.reduce((a, u) => a + u.consumption[pot], 0)
  const average: EstimateProposal = sumArea > 0
    ? { method: 'buildingAverage', value: (sumUse / sumArea) * area, perM2: sumUse / sumArea, why: 'ok' }
    : { method: 'buildingAverage', value: null, perM2: null, why: 'noMeasured' }
  const before = prev?.units.find((u) => u.unit.id === unitId)
  const previous: EstimateProposal = !before || !before.captured[pot]
    ? { method: 'previousPeriod', value: null, perM2: null, why: 'noPrevious' }
    : mismatch !== null
      ? { method: 'previousPeriod', value: null, perM2: null, why: mismatch === 'length' ? 'lengthDiffers' : 'startMonthDiffers' }
      : { method: 'previousPeriod', value: before.consumption[pot], perM2: null, why: 'ok' }
  const byUnit: EstimateProposal = { method: 'comparableUnit', value: null, perM2: null, why: comparable.length > 0 ? 'ok' : 'noMeasured' }
  return { proposals: [average, previous, byUnit], comparable }
}

// Welches Gerät eine Wohnung für eine Schätzung haben muss (Abweichung 4 des Plans): § 9a setzt ein
// Gerät voraus, das ausfällt. `null`: Mietfuchs kennt die Geräte nicht (Werte eines Ablesedienstes,
// PR 12) und prüft nicht.
export function estimateDeviceType(capture: CaptureMethod | null, part: EstimatePart): Extract<MeterType, 'waerme' | 'hkv' | 'warmwasser'> | null {
  if (part === 'water') return capture === 'serviceValues' ? null : 'warmwasser'
  if (capture === 'hca') return 'hkv'
  if (capture === 'serviceValues') return null
  return 'waerme'
}

// ---------- Ziel einer Position ----------

// Passt das Ziel zur Warmwasserbereitung der Anlage? `null` heißt ja, sonst der Satz für den Hinweis
// `heating.target-invalid` (Abweichung 18 des Plans).
export function targetProblem(hotWater: HotWater, part: HeatingPart | null, target: HeatingTarget | null): string | null {
  if (part === null) return 'Bei der eigenen Heizkostenabrechnung braucht jede Position einen Teil (Brennstoff, Betrieb oder Messung)'
  if (target === null) return 'Bei der eigenen Heizkostenabrechnung braucht jede Position ein Ziel (Heizung und Warmwasser, nur Heizung oder nur Warmwasser)'
  if (hotWater === 'none' && target !== 'heating') return 'Die Heizanlage bereitet kein Warmwasser; die Position gehört zur Heizung'
  if (hotWater === 'separate' && target === 'both') return 'Das Warmwasser wird getrennt bereitet; ordnen Sie die Position der Heizung oder dem Warmwasser zu'
  if (hotWater === 'combined' && part === 'fuel' && target !== 'both') {
    return 'Bereitet die Anlage auch das Warmwasser, gehört der Brennstoff zu beidem und wird nach dem Warmwasseranteil aufgeteilt (§ 9 Abs. 1 HeizkostenV)'
  }
  return null
}

// ---------- Warmwasseranteil (Entwurf 8.3; ab Heizung PR 11 aus dhw.ts) ----------

// Was die eigene Heizkostenabrechnung zum Warmwasseranteil hineinreicht (dhw.ts `DhwContext`), dazu die
// Warmwasserbereitung der Anlage und das Protokoll der Rechtswerte, denn die Formeln fragen das Register.
// Die Sperren `formulaLater` und `heatingValueLater` aus PR 10 (Abweichung 10 dort) fallen: dhw.ts rechnet
// alle drei Verfahren des § 9 Abs. 2 und Brennstoff als Menge mit dem Heizwert (Abs. 3).
export type AlphaInput = DhwContext & { hotWater: HotWater; log: LawLog }
export type AlphaProblem = DhwProblem
// α mit dem Rechenweg aus dhw.ts. `referenceKwh` ist die Energie des Nenners in kWh, auch bei Brennstoff
// als Menge: B / Menge = Q / (Menge · Hᵢ).
export type Alpha = { value: number; dhwHeatKwh: number; referenceKwh: number; reference: 'fuel' | 'totalHeat'; estimated: boolean; statement: DhwStatement }

// α nach § 9 Abs. 1 Satz 2, Abs. 2 und 3 HeizkostenV. Ohne verbundene Warmwasserbereitung gibt es kein α.
export function hotWaterShareOf(i: AlphaInput): { ok: true; alpha: Alpha | null } | { ok: false; problem: AlphaProblem; reasons: string[] } {
  if (i.hotWater !== 'combined') return { ok: true, alpha: null }
  const o = dhwShareOf(dhwInputOf(i), i.log)
  if (!o.ok) return { ok: false, problem: o.problem, reasons: o.reasons }
  const st = o.statement
  return {
    ok: true,
    alpha: {
      value: st.alpha, dhwHeatKwh: st.heatKwh, referenceKwh: st.energyKwh,
      reference: st.denominator.kind === 'measuredTotalHeat' ? 'totalHeat' : 'fuel',
      estimated: st.estimated, statement: st,
    },
  }
}

// ---------- Zeitraum der eigenen Abrechnung (Durchsicht von #239, Runde 3) ----------

// `selfActive` steht in shared/heatingPeriod.ts, denn das Kostenformular fragt dieselbe Bedingung (Durchsicht von #724, M2).
export { selfActive, type SelfSpanned } from '../../shared/heatingPeriod.ts'
// Der laufende Zeitraum und sein Beginn.
export const openSelfSpan = (p: SelfSpanned): SelfSpanRange | null => (p.method === 'self' ? (p.selfSpans ?? []).find((s) => s.until === null) ?? null : null)
export const selfFromOf = (p: SelfSpanned): string | null => openSelfSpan(p)?.from ?? null

// ---------- Anteil nach Verbrauch (Entwurf 8.5, R-A7) ----------

// „Öl- oder Gasheizung“ im Sinne des § 7 Abs. 1 Satz 2. Flüssiggas zählt als Gas (Abweichung 13 des
// Plans); Wärmelieferung nicht (§ 7 Abs. 3), Wärmepumpe und Strom nicht.
export const OIL_OR_GAS: readonly HeatingEnergy[] = ['gas', 'oil', 'lpg']

// `above70Agreed` (Heizung PR 14): mehr als 70 % nach Verbrauch sind mit den Mietern vereinbart (§ 10).
export type ShareRow = { period: string; heatConsumptionPct: number | null; waterConsumptionPct: number | null; insulationRule: InsulationRule | null; above70Agreed?: boolean | null }
export type ConsumptionShares = {
  heating: number
  // null: kein eigener Wert für das Warmwasser (§ 8 Abs. 1); bei verbundener oder getrennter
  // Warmwasserbereitung ist das `heating.self-incomplete` (Abweichung 14).
  water: number | null
  forced: boolean
  previous: { heating: number; water: number | null } | null
  own: boolean
  changed: boolean
  // Die Antwort zum Wärmeschutz (§ 7 Abs. 1 Satz 2), aus der eigenen Zeile oder der letzten davor.
  insulation: InsulationRule | null
  // Heizung PR 14: Mehr als 70 % sind vereinbart (§ 10); die Vereinbarung gehört zum Anteil und wird mit ihm
  // geerbt.
  above70Agreed: boolean
}

// Der Anteil nach Verbrauch gehört zur **Linie** einer Anlage (Durchsicht von #239, I3): Beim
// Kesseltausch übernimmt die neue Anlage den Anteil der alten, denn § 6 Abs. 4 HeizkostenV lässt ihn
// nur für künftige Abrechnungszeiträume ändern, und ein Tausch ist kein neuer Zeitraum. Die Zeilen der
// Linie werden je Heizperiode zusammengelegt; die eigene Zeile geht vor, eine ohne Anteil tritt hinter
// eine mit Anteil zurück.
type LinePlant = { id: string; replacesPlantId?: string | null }
export type PlantShareRow = ShareRow & { plantId: string }
export function lineShareRows(rows: readonly PlantShareRow[], plants: readonly LinePlant[], plantId: string): ShareRow[] {
  const plant = plants.find((p) => p.id === plantId)
  const root = plant ? lineRoot(plant, plants) : plantId
  const inLine = new Set(plants.filter((p) => lineRoot(p, plants) === root).map((p) => p.id))
  const ordered = [...rows.filter((r) => r.plantId === plantId), ...rows.filter((r) => r.plantId !== plantId && inLine.has(r.plantId))]
  const byPeriod = new Map<string, ShareRow>()
  for (const r of ordered) {
    const cur = byPeriod.get(r.period)
    const row: ShareRow = { period: r.period, heatConsumptionPct: r.heatConsumptionPct, waterConsumptionPct: r.waterConsumptionPct, insulationRule: r.insulationRule, above70Agreed: r.above70Agreed ?? null }
    if (!cur || (cur.heatConsumptionPct === null && r.heatConsumptionPct !== null)) byPeriod.set(r.period, row)
  }
  return [...byPeriod.values()]
}


// Der Anteil nach Verbrauch einer Heizperiode, in Prozent. **Vorgabe ist der Anteil der vorigen
// Heizperiode** (§ 6 Abs. 4: der Gebäudeeigentümer wählt, ändern nur für künftige Zeiträume durch
// Erklärung); die eigene Zeile gilt, wenn sie einen Wert hat. Ohne beides `null` (Abweichung 14). Das
// Warmwasser hat seinen eigenen Wert aus der eigenen Zeile oder der Vorperiode und bekommt nie still den
// der Heizung (§ 8 Abs. 1 verlangt eine eigene Wahl); fehlt er, ist `water` null. Bei Öl und Gas
// mit `insulationRule = 'applies'` zwingend `forced()` für die Heizung (§ 7 Abs. 1 Satz 2); das
// Warmwasser regelt § 8 und bleibt, wie es ist.
export function consumptionSharesOf(rows: readonly ShareRow[], key: string, energy: HeatingEnergy, forced: () => number): ConsumptionShares | null {
  const own = rows.find((r) => r.period === key)
  const earlier = rows.filter((r) => r.period < key).slice().sort((a, b) => (a.period < b.period ? 1 : -1))
  const prevShare = earlier.find((r) => r.heatConsumptionPct !== null)
  const previous = prevShare && prevShare.heatConsumptionPct !== null
    ? { heating: prevShare.heatConsumptionPct, water: prevShare.waterConsumptionPct }
    : null
  const ownHeat = own?.heatConsumptionPct ?? null
  const heat = ownHeat ?? previous?.heating ?? null
  if (heat === null) return null
  const water = ownHeat !== null ? (own?.waterConsumptionPct ?? null) : (previous?.water ?? null)
  const insulation = own?.insulationRule ?? earlier.find((r) => r.insulationRule !== null)?.insulationRule ?? null
  const isForced = insulation === 'applies' && OIL_OR_GAS.includes(energy)
  // § 10 (Heizung PR 14): Die Vereinbarung über mehr als 70 % gehört zum Anteil und wird mit ihm geerbt. Beim
  // Pflichtanteil des § 7 Abs. 1 Satz 2 bleibt ein vereinbarter höherer Anteil (§ 10 nennt § 7 Abs. 1 als
  // Ganzes; Auslegung von Mietfuchs), nie ein niedrigerer.
  const agreed = ownHeat !== null ? own?.above70Agreed === true : prevShare?.above70Agreed === true
  const pflicht = isForced ? forced() : null
  return {
    heating: pflicht !== null && !(agreed && heat > pflicht) ? pflicht : heat,
    water,
    forced: isForced,
    previous,
    own: ownHeat !== null,
    // Ein Warmwasser-Anteil, den es vorher nicht gab, ist eine erste Wahl, kein Wechsel (Durchsicht von #407).
    changed: ownHeat !== null && previous !== null && (ownHeat !== previous.heating || (previous.water !== null && water !== previous.water)),
    insulation,
    above70Agreed: agreed,
  }
}

// ---------- Wärmepumpen (§ 12 Abs. 3 HeizkostenV, Entwurf 4.3, 4.7) ----------

export type HeatPumpVerdict = { kind: 'applies' } | { kind: 'notYet'; captureInstalledOn: string | null } | { kind: 'missing' }

// Gilt die Verordnung im Zeitraum, der am `hFrom` beginnt? `null` bei einer anderen Energie.
// - Am 01.10.2024 schon erfasst: ja.
// - Nach dem 01.10.2024 eingebaut: ja, Abs. 3 betrifft nur Wärmepumpen, deren Verbrauch an diesem Tag
//   „noch nicht erfasst“ wird (F5, Abweichung 1).
// - Am 01.10.2024 nicht erfasst und die Erfassung später eingebaut: ab dem Zeitraum, der danach
//   beginnt (Satz 2).
// - Ohne Erfassung: bis zur Frist noch nicht; danach ist die Pflicht aus Satz 1 verletzt, und Mietfuchs
//   rechnet mit 15 % nach § 12 Abs. 1 Satz 1, als Auslegung (15.1 Nr. 22).
// - Unbekannt: nach der Verordnung; die Einrichtung fragt (Schritt 6).
export function heatPumpVerdict(
  plant: { energy: HeatingEnergy; capturedOnOct2024: boolean | null; captureInstalledOn: string | null; heatPumpInstalledOn: string | null },
  hFrom: string,
  rule: HeatPumpCapture,
): HeatPumpVerdict | null {
  if (plant.energy !== 'heatPump') return null
  if (plant.capturedOnOct2024 === true) return { kind: 'applies' }
  if (plant.heatPumpInstalledOn !== null && plant.heatPumpInstalledOn > rule.capturedBy) return { kind: 'applies' }
  if (plant.capturedOnOct2024 === false) {
    if (plant.captureInstalledOn !== null) return hFrom > plant.captureInstalledOn ? { kind: 'applies' } : { kind: 'notYet', captureInstalledOn: plant.captureInstalledOn }
    return hFrom > rule.installBy ? { kind: 'missing' } : { kind: 'notYet', captureInstalledOn: null }
  }
  return { kind: 'applies' }
}

// Die Lage einer Wärmepumpe in einer Heizperiode, für Abrechnung und Ansicht dieselbe (Prüfung K2 zu Heizung PR 22).
// `verdict`: § 12 Abs. 3 HeizkostenV (siehe `heatPumpVerdict`). `oldExemption`: § 11 Abs. 1 Nr. 3 Buchst. a a. F.
// (überwiegend Wärme aus Wärmepumpen), außer die Anlage verneint es; `majorityOpen`: ohne Antwort oder „weiß nicht“.
// Beides hängt am Wärmeerzeuger (`generatorEnergy`, Durchsicht von #272, M1). Die Rechtswerte werden in dieser
// Reihenfolge ins Protokoll eingetragen: erst die Ausnahme, dann die Erfassung.
export type HeatPumpStatus = { verdict: HeatPumpVerdict | null; renewable: { readonly heatPump: boolean } | null; oldExemption: boolean; majorityOpen: boolean }
export function heatPumpStatus(
  plant: {
    energy: HeatingEnergy; fuelEnergy?: HeatingEnergy; capturedOnOct2024?: boolean | null; captureInstalledOn?: string | null
    heatPumpInstalledOn?: string | null; heatPumpMajority?: HeatPumpMajority | null
  },
  period: Span,
  log: LawLog,
): HeatPumpStatus {
  const generator = generatorEnergy(plant)
  const renewable = generator === 'heatPump' ? law(hkvRenewableExemption, { period }, log) : null
  const majority = plant.heatPumpMajority ?? null
  const oldExemption = renewable?.heatPump === true && majority !== 'no'
  const majorityOpen = oldExemption && majority !== 'yes'
  const verdict = generator === 'heatPump'
    ? heatPumpVerdict(
      { energy: generator, capturedOnOct2024: plant.capturedOnOct2024 ?? null, captureInstalledOn: plant.captureInstalledOn ?? null, heatPumpInstalledOn: plant.heatPumpInstalledOn ?? null },
      period.from, law(hkvHeatPumpCapture, { date: period.from }, log),
    )
    : null
  return { verdict, renewable, oldExemption, majorityOpen }
}

// Gibt es nach dieser Lage keine Informationen nach § 6a? Gilt die Verordnung für die Wärmepumpe noch nicht (§ 12
// Abs. 3) oder galt die Ausnahme des § 11 Abs. 1 Nr. 3 Buchst. a a. F. (mit „Ja“ beantwortet), nicht. Bei offener
// Antwort rechnet Mietfuchs mit der Information. Abrechnung (`heating.monthly-info`) und Karte der monatlichen
// Verbrauchsinformation fragen dieselbe Funktion.
export const heatPumpWithoutMonthlyInfo = (s: Pick<HeatPumpStatus, 'verdict' | 'oldExemption' | 'majorityOpen'>): boolean =>
  s.verdict?.kind === 'notYet' || (s.oldExemption && !s.majorityOpen)
