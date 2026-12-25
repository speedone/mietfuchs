// Getrennte Heizkostenabrechnung ein- und ausschalten, mit Vorschau (#217, Heizung PR 5, Entwurf
// 3.1, B1, C1–C4, D1, D2 der siebten und achten Fassung, R-g).
//
// **Einschalten ab X** (B1, C1–C3). Bisher steht die ganze Vorauszahlung in `prepayments`. Ab dem
// Monat X wird jede Stufe geteilt: `prepayments` Y − Z, `heating_prepayments` Z, je Monat bleibt die
// Summe Y. Vorbelegt ist Z mit dem Anteil der Heizkosten an allen Kosten der letzten Abrechnung vor
// X, auf volle Euro. X liegt nie vor dem Monat nach der letzten abgeschlossenen Abrechnung des
// Objekts (409): Deren Vorauszahlungen sind schon angerechnet. Bei eigener Heizperiode, die kein
// Abrechnungszeitraum ist, entsteht eine Spanne ab X (Weg d): Die Heizperiode, die X enthält, wird
// getrennt abgerechnet, ihre Monate vor X rechnet weiter die Abrechnung des Objekts an
// (`separateOwner`). Bei H = P gibt es keine Spanne, nur den getrennten Ausweis (A3).
//
// **Jahreskorrekturen offener Abrechnungen** mit Monaten ab X werden neu erfasst (C2, D2): „davon
// übrige“ für P, die Heizkorrektur einer beendeten Heizperiode, deren Monate ab X ganz in P liegen,
// und für eine Heizperiode, die über P hinausreicht oder noch läuft, der Restbetrag als vorläufige
// Korrektur mit ihren Monaten. Gibt es mehrere solcher Heizperioden, fragt die Vorschau für alle bis
// auf die letzte nach dem Betrag; die letzte bekommt den Rest.
//
// **Ausschalten ab W** (C4, D1): W ist der Beginn der ersten Heizperiode der Spanne, die weder
// abgeschlossen ist noch Monate in einer abgeschlossenen Abrechnung des Objekts hat. Jede
// Heizperiode davor bleibt getrennt; ein früheres W lehnt der Server ab (409). Ab W bietet die
// Vorschau an, beide Staffeln zusammenzuführen (Vorgabe); ohne das rechnet P beide an. Eine
// Jahreskorrektur einer offenen Abrechnung P, die danach Monate der Heizstaffel anrechnet, und eine
// Heizkorrektur einer Heizperiode ab W werden als Jahreskorrektur „insgesamt“ neu erfasst.
//
// Jeder Monat der Heizstaffel bleibt dabei genau einmal angerechnet (6.1 Nr. 5).

import crypto from 'node:crypto'
import { and, eq, gte } from 'drizzle-orm'
import { HEATING_CATEGORY } from '../../../shared/heating.ts'
import { secondPrepaymentLabel, settlesHeating, WATER_CATEGORY } from '../../../shared/heatingModel.ts'
import {
  hasOwnRhythm, heatingPeriodsEndingIn, isObjectPeriod, monthSpanText, plantRules, separateOwner, servesUnit, settledSeparately, type PlantWay,
} from '../../../shared/heatingPeriod.ts'
import { parsePeriodKey, periodContaining, periodLabel, periodMonths, periodOfKey, periodsBetween, previousPeriod, rulesOf, settlementDeadline } from '../../../shared/period.ts'
import type { BillingPeriod, CostItem, HeatingPlant, PeriodEffect, PeriodKey, PeriodRules, PrepaymentEntry, SeparatePreview, Tenancy, Unit } from '../../../shared/types.ts'
import type { Database, Executor, Transaction } from './client.ts'
import { dryRun, lostClaims, outcomeOf, shownEffects, type Outcome } from './dryRun.ts'
import { monthsText, passedDeadlineText } from './periodChange.ts'
import { readCostItems, readStock, readTenancies as readStoredTenancies, type StoredClosedSettlement } from './read.ts'
import { asStored } from '../readableDays.ts'
import { readClosedSettlements, readHeatingPlants, readProperties, readTenancies, readUnits } from './readable.ts'
import { tenancyMonths } from '../calc.ts'
import { PeriodError } from './repository.ts'
import { dropOpenHeatingLetters } from './letters.ts'
import { closedHeatingSettlements, heatingPlants, heatingPrepaymentOverrides, heatingPrepayments, heatingSeparateSpans, prepaymentOverrides, prepayments } from './schema.ts'

type Ctx = {
  plant: HeatingPlant
  objectRules: PeriodRules
  rules: PeriodRules
  tenancies: Tenancy[]
  closedP: BillingPeriod[]
  closedH: Set<string>
  items: CostItem[]
  today: string
}

// Aus dem gemerkten Bestand (#651): Die Liste der Anlagen fragt das je Anlage, und alle Abschlüsse samt eingefrorenem
// Stand und alle Positionen jedes Mal aus der Datenbank zu lesen kostete bei 50 Objekten rund 1,5 s je Aufruf. In einer
// Transaktion liest `readStock` frisch, wie vorher.
async function contextOf(db: Executor, plantId: string, today: string): Promise<Ctx | null> {
  const stock = await readStock(db)
  // Der Bestand trägt die vollständigen Datensätze; sein Typ nennt für die Berechnung nur deren Ausschnitt.
  const units: readonly Unit[] = stock.units
  const closedSettlements: readonly StoredClosedSettlement[] = stock.closedSettlements
  const costItems: readonly CostItem[] = stock.costItems
  const plant = stock.heatingPlants.find((p) => p.id === plantId)
  if (!plant) return null
  const objectRules = rulesOf(stock.properties.find((p) => p.id === plant.propertyId))
  const served = new Set(units.filter((u) => u.propertyId === plant.propertyId && servesUnit(plant, u)).map((u) => u.id))
  const closedP = closedSettlements.filter((c) => c.propertyId === plant.propertyId).flatMap((c) => {
    const p = periodOfKey(objectRules, c.period)
    return p ? [p] : []
  })
  const closedH = new Set(stock.closedHeatingSettlements.filter((c) => c.plantId === plantId).map((c) => String(c.period)))
  return {
    plant, objectRules, rules: plantRules(plant, objectRules),
    tenancies: stock.tenancies.filter((t) => served.has(t.unitId)),
    closedP, closedH,
    items: costItems.filter((c) => c.propertyId === plant.propertyId),
    today,
  }
}

const monthOf = (date: string): string => date.slice(0, 7)
const shiftMonth = (month: string, n: number): string => {
  const index = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + n
  const year = Math.floor(index / 12)
  return `${String(year).padStart(4, '0')}-${String(index - year * 12 + 1).padStart(2, '0')}`
}
const rate = (schedule: readonly PrepaymentEntry[], month: string): number => {
  let r = 0
  for (const e of [...schedule].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0))) if (e.from <= month) r = e.monthlyCents
  return r
}
const euro = (cents: number): string => `${(cents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`
const objectOr = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.entries(value)) : {}
const isCents = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0

function readMonth(raw: unknown, what: string): string | null {
  if (raw === undefined || raw === null || raw === '') return null
  const key = parsePeriodKey(raw)
  if (key === null) throw new PeriodError(`${what}: „${String(raw)}“ ist kein Monat (JJJJ-MM).`)
  return key
}

// #760 (Nachprüfung 2 zu M1): **Die eine Stelle**, die sagt, ob ein Monat der Heizstaffel zum Zusammenführen gehört: nur
// Monate, die keiner getrennt abgerechneten Heizperiode gehören (`separateOwner`). Heizstufen in Monaten einer solchen
// Heizperiode gehören zu Weg d und ihrer Heizkostenabrechnung; Erkennung (`openSplitOf`), Vorschau und Schreiben
// (`mergeRowsOf`) fragen dieselbe Funktion, auch wenn davor und danach zusammengeführt wird.
// `plant`: die Anlage nach dem Schreiben (beim Ausschalten von Weg d mit der beendeten Spanne), sonst die heutige.
const mergeable = (c: Ctx, month: string, plant: PlantWay = c.plant): boolean => separateOwner(plant, c.objectRules, month) === null

// Die Staffeln eines Mietverhältnisses ab `from` nach dem Zusammenführen: in zusammenführbaren Monaten eine Vorauszahlung
// (übrige plus Heizung) und Heizung 0, in Monaten einer getrennt abgerechneten Heizperiode beide Staffeln wie bisher.
// Grenzen sind die Stufen beider Staffeln und jeder Monat, an dem sich `mergeable` ändert, bis drei Jahre nach heute.
function mergeRowsOf(c: Ctx, t: Tenancy, from: string, plant: PlantWay = c.plant): { from: string; prepaymentCents: number; heatingCents: number }[] {
  const heat = t.heatingPrepayments ?? []
  const last = shiftMonth(monthOf(c.today), 36)
  const bounds = new Set([from, ...t.prepayments.map((e) => e.from), ...heat.map((e) => e.from)].filter((b) => b >= from))
  for (let m = shiftMonth(from, 1); m <= last; m = shiftMonth(m, 1)) if (mergeable(c, m, plant) !== mergeable(c, shiftMonth(m, -1), plant)) bounds.add(m)
  return [...bounds].sort().map((b) => mergeable(c, b, plant)
    ? { from: b, prepaymentCents: rate(t.prepayments, b) + rate(heat, b), heatingCents: 0 }
    : { from: b, prepaymentCents: rate(t.prepayments, b), heatingCents: rate(heat, b) })
}

// #760 (Durchsicht A4): Gilt an einem Mietverhältnis der versorgten Wohnungen in einem noch nicht abgeschlossenen
// Zeitraum eine Heizstaffel über 0 (auch bei beendeten Mietverhältnissen mit Monaten darin)? Dann gibt es eine getrennte
// Heizvorauszahlung, gleich ob die Anlage noch „aufgeteilt“ sagt (`separateSettlement`): Nach „Vorauszahlung wieder
// zusammenführen“ ab einem späteren Monat blieben sonst Heizstufen in offenen Zeiträumen ohne Rückweg. `from` ist der
// früheste offene Monat mit Heizstufe; ab ihm führt der Weg zusammen. Abgeschlossenes bleibt, wie es ist.
export type OpenHeatingSplit = { from: string; tenancies: { tenantName: string; unitName: string }[] }
export async function openHeatingSplit(db: Executor, plantId: string, today: string): Promise<OpenHeatingSplit | null> {
  const c = await contextOf(db, plantId, today)
  if (!c) return null
  return openSplitOf(c, new Map((await readStock(db)).units.map((u) => [u.id, u.name])))
}
function openSplitOf(c: Ctx, unitNames: ReadonlyMap<string, string>): OpenHeatingSplit | null {
  const earliest = earliestMonth(c)
  const hits: { t: Tenancy; from: string }[] = []
  for (const t of c.tenancies) {
    const heat = [...(t.heatingPrepayments ?? [])].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0))
    const first = heat[0]
    if (!first) continue
    const open = earliest !== null && earliest > first.from ? earliest : first.from
    if (t.end !== null && monthOf(t.end) < open) continue
    // Der erste offene Monat, in dem die Staffel über 0 liegt und der zu keiner getrennt abgerechneten Heizperiode gehört
    // (Nachprüfung M1): Heizstufen einer Heizperiode nach Weg d gehören zu deren Heizkostenabrechnung; „Vorauszahlung
    // wieder zusammenführen“ fasst sie nie an, und das Entfernen sperrt dort schon `separate`. Gezählt wird Monat für
    // Monat bis drei Jahre nach heute bzw. bis zum Ende des Mietverhältnisses.
    const last = [shiftMonth(monthOf(c.today), 36), ...(t.end !== null ? [monthOf(t.end)] : [])].sort()[0] ?? open
    let from: string | undefined
    for (let m = open; m <= last; m = shiftMonth(m, 1)) {
      if (rate(heat, m) > 0 && mergeable(c, m)) { from = m; break }
    }
    if (from !== undefined) hits.push({ t, from })
  }
  const from = hits.map((h) => h.from).sort()[0]
  if (from === undefined) return null
  return { from, tenancies: hits.map((h) => ({ tenantName: h.t.tenantName, unitName: unitNames.get(h.t.unitId) ?? '' })) }
}

// Die letzte abgeschlossene Abrechnung des Objekts und der erste Monat danach.
function lastClosed(c: Ctx): BillingPeriod | null {
  return c.closedP.reduce<BillingPeriod | null>((a, p) => (a === null || p.to > a.to ? p : a), null)
}
const earliestMonth = (c: Ctx): string | null => {
  const last = lastClosed(c)
  return last === null ? null : shiftMonth(monthOf(last.to), 1)
}

// Der Anteil der Heizkosten an allen Kosten der letzten Abrechnung vor X (B1), in Promille. #712, Durchsicht M2: Deckt die
// zweite Vorauszahlung laut Anlage auch Wasser/Abwasser (`withWater`, nur bei gemeinsamer Abrechnung), zählt diese
// Kostenart mit; `waterPermille` ist dann ihr Anteil allein, für ein Mietverhältnis, das die Heizung nicht abrechnet.
function lastShare(c: Ctx, x: string, withWater: boolean): { permille: number; source: string; coversWater?: true; waterPermille?: number } | null {
  // Erst die drei Zeiträume vor X; findet sich dort nichts, der Zeitraum, der X enthält (Durchsicht vom 27.11.2026: Beginnt
  // die Aufteilung im Vorjahr und sind nur dessen Kosten erfasst, bliebe der Heizanteil sonst ohne Vorbelegung auf 0).
  const own = periodContaining(c.objectRules, `${x}-01`)
  const candidates: BillingPeriod[] = []
  for (let i = 0, q = own; i < 3; i++) { q = previousPeriod(c.objectRules, q); candidates.push(q) }
  candidates.push(own)
  for (const p of candidates) {
    const keys = new Set(hasOwnRhythm(c.plant) ? heatingPeriodsEndingIn(c.rules, p).map((h) => String(h.key)) : [String(p.key)])
    const inP = c.items.filter((it) => (it.heatingPlantId === c.plant.id ? keys.has(String(it.period)) : it.period === p.key))
    const total = inP.reduce((a, it) => a + it.amountCents, 0)
    const heating = inP.filter((it) => it.category === HEATING_CATEGORY).reduce((a, it) => a + it.amountCents, 0)
    if (withWater) {
      const water = inP.filter((it) => it.category === WATER_CATEGORY).reduce((a, it) => a + it.amountCents, 0)
      // Weiter nur aus einem Zeitraum mit Heizkosten: Wasser allein ergäbe bloß den Wasseranteil (Nachprüfung von #712).
      if (total > 0 && heating > 0 && heating + water > 0) {
        return {
          permille: Math.round(((heating + water) * 1000) / total), coversWater: true, waterPermille: Math.max(0, Math.round((water * 1000) / total)),
          source: `Abrechnung ${periodLabel(p)}: ${secondPrepaymentLabel(true)} ${euro(heating + water)} von ${euro(total)}`,
        }
      }
      continue
    }
    if (total > 0 && heating > 0) return { permille: Math.round((heating * 1000) / total), source: `Abrechnung ${periodLabel(p)}: Heizkosten ${euro(heating)} von ${euro(total)}` }
  }
  return null
}

type Ask = { kind: 'total' | 'heating' | 'provisional'; period: BillingPeriod; months: string[] }
type OverrideEntry = { tenancy: Tenancy; period: BillingPeriod; cents: number | null; asks: Ask[]; remainder: { period: BillingPeriod; months: string[] } | null }
type StepEntry = { tenancy: Tenancy; first: string; rows: { from: string; totalCents: number; heatingCents: number }[] }
type MergeEntry = { tenancy: Tenancy; from: string; rows: { from: string; prepaymentCents: number; heatingCents: number }[] }
type Plan = {
  preview: SeparatePreview
  separate: boolean
  way: 'separate' | 'samePeriod'
  x: string
  steps: StepEntry[]
  overrides: OverrideEntry[]
  span: { from: string; keep: boolean } | null
  until: PeriodKey | null
  merges: MergeEntry[]
}

const outOverrides = (list: readonly OverrideEntry[]): SeparatePreview['overrides'] => list.map((e) => ({
  tenancyId: e.tenancy.id, tenantName: e.tenancy.tenantName, period: e.period.key, label: periodLabel(e.period), cents: e.cents,
  asks: e.asks.map((a) => ({ kind: a.kind, period: a.period.key, label: periodLabel(a.period), months: monthsText(a.months) })),
  remainder: e.remainder ? { period: e.remainder.period.key, label: periodLabel(e.remainder.period), months: monthsText(e.remainder.months) } : null,
}))

// Einschalten ab X.
function planOn(c: Ctx, rawMonth: unknown): Plan {
  if (c.plant.separateSpans.some((s) => s.until === null)) throw new PeriodError('Die getrennte Heizkostenabrechnung ist schon eingeschaltet.')
  // Kesseltausch (Heizung PR 9): Alte und neue Anlage versorgen dieselben Wohnungen nacheinander; welche
  // Abrechnung eine Heizvorauszahlung anrechnet, hinge dann am Tag. Das rechnet Mietfuchs noch nicht.
  if (c.plant.endsOn !== null || c.plant.replacesPlantId !== null) {
    throw new PeriodError('Nach einem Kesseltausch rechnet Mietfuchs die Heizkosten noch nicht getrennt ab; das kommt mit einer späteren Version. Die Heizkosten stehen weiter in der Abrechnung des Objekts.')
  }
  const earliest = earliestMonth(c)
  const current = monthOf(periodContaining(c.rules, c.today).from)
  // Der Vorschlag ohne gewählten Monat. Bei gemeinsamer Abrechnung (Anlage rechnet wie das Objekt) wird meist gerade der
  // Zeitraum davor abgerechnet: Ist er nicht abgeschlossen und gab es darin ein Mietverhältnis, beginnt die Aufteilung
  // dort. Sonst hatte die Abrechnung des Vorjahrs nur eine Vorauszahlung, und ein dort ausgezogener Mieter fehlte in der
  // Vorschau (Bedienprüfung vom 27.11.2026). Mit eigener Heizperiode bleibt es beim laufenden Zeitraum.
  const lastUntilOf = c.plant.separateSpans.flatMap((s) => (s.until === null ? [] : [String(s.until)])).sort().pop()
  const proposed = (): string => {
    if (earliest !== null && earliest > current) return earliest
    if (hasOwnRhythm(c.plant)) return current
    // Nur beim ersten Aufteilen: Ist schon aufgeteilt, ergänzt „erneut aufteilen“ meist ein neues Mietverhältnis; ein
    // früherer Beginn teilte dann das Vorjahr der übrigen rückwirkend mit (Durchsicht, S2).
    if (c.plant.separateSettlement === true || c.tenancies.some((t) => (t.heatingPrepayments ?? []).length > 0)) return current
    const before = previousPeriod(c.objectRules, periodContaining(c.objectRules, c.today))
    const beforeStart = monthOf(before.from)
    // Der Vorschlag löst nie selbst eine Sperre aus: nicht vor dem Ende einer früheren getrennten Abrechnung (Durchsicht, M1).
    if (lastUntilOf !== undefined && beforeStart < lastUntilOf) return current
    const open = earliest === null || earliest <= beforeStart
    const lived = c.tenancies.some((t) => t.start <= before.to && (t.end === null || t.end >= before.from))
    return open && lived ? beforeStart : current
  }
  const x = readMonth(rawMonth, 'Beginn') ?? proposed()
  const blocked: string[] = []
  const last = lastClosed(c)
  if (earliest !== null && last !== null && x < earliest) {
    blocked.push(`Die Vorauszahlungen bis ${monthSpanText([shiftMonth(earliest, -1)])} sind in der abgeschlossenen Abrechnung ${periodLabel(last)} angerechnet. Öffnen Sie sie wieder, wenn Sie früher beginnen wollen.`)
  }
  const lastUntil = c.plant.separateSpans.flatMap((s) => (s.until === null ? [] : [String(s.until)])).sort().pop()
  if (lastUntil !== undefined && x < lastUntil) {
    blocked.push(`Bis ${monthSpanText([shiftMonth(lastUntil, -1)])} gilt die frühere getrennte Heizkostenabrechnung. Wählen Sie einen Beginn ab ${monthSpanText([lastUntil])}.`)
  }
  const hX = periodContaining(c.rules, `${x}-01`)
  const way = hasOwnRhythm(c.plant) && !isObjectPeriod(c.objectRules, hX) ? 'separate' : 'samePeriod'
  const next: PlantWay = way === 'separate' ? { ...c.plant, separateSpans: [...c.plant.separateSpans, { from: x, until: null }] } : c.plant
  const share = lastShare(c, x, way === 'samePeriod' && c.plant.secondPrepaymentCoversWater === true)

  const steps: StepEntry[] = c.tenancies.filter((t) => !(t.end !== null && t.end < `${x}-01`)).map((t) => {
    const first = monthOf(t.start) > x ? monthOf(t.start) : x
    const heat = t.heatingPrepayments ?? []
    const bounds = [...new Set([first, ...t.prepayments.map((e) => e.from), ...heat.map((e) => e.from)])].filter((b) => b >= first).sort()
    return {
      tenancy: t, first,
      rows: bounds.map((from) => {
        const total = rate(t.prepayments, from) + rate(heat, from)
        // #704: Eine schon geteilte Stufe behält ihren Heizanteil als Vorschlag (erneutes Aufteilen bei H = P, eine nach dem
        // Ausschalten stehen gelassene Heizstaffel); der Anteil der letzten Abrechnung gilt nur, wo noch nichts geteilt ist.
        // Wer die Heizung als Pauschale oder in der Miete zahlt oder selbst heizt, hat keine Heizvorauszahlung (Durchsicht K2).
        const kept = rate(heat, from)
        // #712: Wer die Heizung nicht abrechnet, zahlt mit der zweiten Vorauszahlung nur das Wasser, wenn sie es deckt.
        const permille = share === null ? 0 : settlesHeating(t.heatingModel) ? share.permille : share.waterPermille ?? 0
        // Auf volle Euro gerundet, aber nie über der Vorauszahlung: Sonst lehnte das Speichern die unveränderte Vorschau ab.
        return { from, totalCents: total, heatingCents: kept > 0 ? kept : Math.min(total, Math.round((total * permille) / 1000 / 100) * 100) }
      }),
    }
  })

  const overrides: OverrideEntry[] = way !== 'separate' ? [] : c.tenancies.flatMap((t) => Object.entries(t.prepaymentOverrides).flatMap(([schluessel, cents]): OverrideEntry[] => {
    const key = parsePeriodKey(schluessel)
    const p = key === null ? null : periodOfKey(c.objectRules, key)
    if (p === null || c.closedP.some((q) => q.key === p.key)) return []
    const after = tenancyMonths(t, p).filter((m) => m >= x)
    const first = after[0]
    if (first === undefined) return []
    const asks: Ask[] = [{ kind: 'total', period: p, months: tenancyMonths(t, p) }]
    const open: { period: BillingPeriod; months: string[] }[] = []
    for (const h of periodsBetween(c.rules, `${first}-01`, p.to)) {
      const months = after.filter((m) => separateOwner(next, c.objectRules, m)?.key === h.key)
      if (months.length === 0) continue
      const inside = periodMonths(h).filter((m) => m >= x).every((m) => m >= monthOf(p.from) && m <= monthOf(p.to))
      if (h.to < c.today && inside) asks.push({ kind: 'heating', period: h, months })
      else open.push({ period: h, months })
    }
    const remainder = open.pop() ?? null
    for (const o of open) asks.push({ kind: 'provisional', ...o })
    return [{ tenancy: t, period: p, cents, asks, remainder }]
  }))

  const reach = c.today > hX.to ? c.today : hX.to
  const deadlines = way !== 'separate' ? [] : periodsBetween(c.rules, hX.from, reach)
    .filter((h) => settledSeparately(next, c.objectRules, h))
    .map((h) => {
      const deadline = settlementDeadline(h)
      return { period: h.key, label: periodLabel(h), deadline, passed: c.today > deadline }
    })

  const preview: SeparatePreview = {
    separate: true, way, month: x, earliestMonth: earliest, until: null, earliestUntil: null, share,
    steps: steps.map((s) => ({ tenancyId: s.tenancy.id, tenantName: s.tenancy.tenantName, rows: s.rows })),
    overrides: outOverrides(overrides), deadlines, effects: [], keep: [], merge: [], blocked, token: '',
  }
  return { preview, separate: true, way, x, steps, overrides, span: null, until: null, merges: [] }
}

// #761: Warum es nichts zusammenzuführen gibt. Liegt der gewählte Monat (ohne Wahl der erste offene Monat mit Heizstufe)
// in einer getrennt abgerechneten Heizperiode, gehören ihre Heizstufen zu deren Heizkostenabrechnung (`mergeable`); der Satz
// nennt sie und den ersten Monat danach. Vorher hieß es in jedem Fall „schon ausgeschaltet“, auch wenn die Heizstaffel
// mitten in einer solchen Heizperiode noch lief.
function nothingToMergeText(c: Ctx, rawMonth: unknown): string {
  const earliest = earliestMonth(c)
  const heatMonths = c.tenancies.flatMap((t) => {
    const heat = t.heatingPrepayments ?? []
    const first = [...heat].map((e) => e.from).sort()[0]
    if (first === undefined) return []
    const last = [shiftMonth(monthOf(c.today), 36), ...(t.end !== null ? [monthOf(t.end)] : [])].sort()[0] ?? first
    const out: string[] = []
    for (let m = earliest !== null && earliest > first ? earliest : first; m <= last; m = shiftMonth(m, 1)) if (rate(heat, m) > 0) out.push(m)
    return out
  }).sort()
  const month = readMonth(rawMonth, 'Zusammenführen ab') ?? heatMonths[0] ?? null
  const owner = month === null ? null : separateOwner(c.plant, c.objectRules, month)
  if (month === null || owner === null) return 'Die getrennte Heizkostenabrechnung ist schon ausgeschaltet.'
  let next = shiftMonth(monthOf(owner.to), 1)
  for (let h = separateOwner(c.plant, c.objectRules, next); h !== null; h = separateOwner(c.plant, c.objectRules, next)) next = shiftMonth(monthOf(h.to), 1)
  return `Ab ${monthSpanText([month])} lässt sich die Vorauszahlung nicht wieder zusammenführen: Der Monat gehört zur Heizperiode ${periodLabel(owner)}, die getrennt abgerechnet wird; ` +
    `ihre Heizvorauszahlungen rechnet deren Heizkostenabrechnung an, sie bleiben, wie sie sind. Zusammenführen ginge erst ab ${monthSpanText([next])}, und ab dann gilt keine getrennte Heizvorauszahlung mehr; es gibt also nichts zusammenzuführen.`
}

// Ausschalten ab W (Weg d) bzw. Ende der getrennten Vorauszahlung (H = P).
function planOff(c: Ctx, rawUntil: unknown, rawMonth: unknown): Plan {
  const span = c.plant.separateSpans.find((s) => s.until === null)
  const blocked: string[] = []
  const mergesFrom = (from: string, plant: PlantWay = c.plant): MergeEntry[] => c.tenancies.flatMap((t) => {
    const heat = t.heatingPrepayments ?? []
    if (heat.length === 0 || (t.end !== null && t.end < `${from}-01`)) return []
    return [{ tenancy: t, from, rows: mergeRowsOf(c, t, from, plant) }]
  })
  const out = (way: 'separate' | 'samePeriod', month: string, until: PeriodKey | null, earliestUntil: PeriodKey | null, keep: SeparatePreview['keep'], overrides: OverrideEntry[], merges: MergeEntry[], spanPlan: Plan['span']): Plan => ({
    preview: {
      separate: false, way, month, earliestMonth: earliestMonth(c), until, earliestUntil, share: null, steps: [],
      overrides: outOverrides(overrides), deadlines: [], effects: [], keep,
      merge: merges.map((m) => ({ tenancyId: m.tenancy.id, tenantName: m.tenancy.tenantName, rows: m.rows.map((r) => ({ from: r.from, prepaymentCents: r.prepaymentCents, ...(r.heatingCents > 0 ? { heatingCents: r.heatingCents } : {}) })) })), blocked, token: '',
    },
    separate: false, way, x: month, steps: [], overrides, span: spanPlan, until, merges,
  })

  if (!span) {
    // #760 (Durchsicht A4): Auch ohne „aufgeteilt“ an der Anlage, solange in offenen Zeiträumen eine Heizstufe über 0 gilt
    // (nach einem Zusammenführen ab einem späteren Monat); dann schlägt der Weg den frühesten offenen Monat vor.
    const rest = openSplitOf(c, new Map())
    if (c.plant.separateSettlement !== true && rest === null) throw new PeriodError(nothingToMergeText(c, rawMonth))
    // H = P: Angerechnet wird wie bisher in P; es endet nur der getrennte Ausweis.
    const earliest = earliestMonth(c)
    const current = monthOf(periodContaining(c.objectRules, c.today).from)
    const proposed = earliest !== null && earliest > current ? earliest : current
    const from = readMonth(rawMonth, 'Zusammenführen ab') ?? (c.plant.separateSettlement === true ? null : rest?.from) ?? proposed
    if (earliest !== null && from < earliest) blocked.push(`Bis ${monthSpanText([shiftMonth(earliest, -1)])} sind die Vorauszahlungen abgeschlossen angerechnet; führen Sie die Staffeln ab ${monthSpanText([earliest])} zusammen.`)
    const plan = out('samePeriod', from, null, null, [], [], mergesFrom(from), null)
    // Nachprüfung K-a: Der Vorschlag bleibt der laufende Zeitraum (wer „ab jetzt“ zusammenführt, lässt das Vorjahr, wie es
    // gezahlt wurde). Gilt aber früher in einem offenen Zeitraum eine Heizstufe, nennt die Vorschau diesen Monat als
    // zweite Möglichkeit: Erst ab ihm zusammengeführt lässt sich die Anlage entfernen.
    if (rest !== null && rest.from < from) plan.preview.openFrom = rest.from
    return plan
  }

  const horizon = `${Number(c.today.slice(0, 4)) + 3}-12-31`
  const candidates = periodsBetween(c.rules, `${span.from}-01`, horizon).filter((h) => monthOf(h.to) >= span.from)
  const reason = (h: BillingPeriod): string | null => {
    if (c.closedH.has(h.key)) return `Die Heizkostenabrechnung ${periodLabel(h)} ist abgeschlossen.`
    const p = c.closedP.find((q) => q.from <= h.to && q.to >= h.from)
    return p ? `Die Heizperiode ${periodLabel(h)} hat Monate in der abgeschlossenen Abrechnung ${periodLabel(p)}.` : null
  }
  const w = candidates.find((h) => reason(h) === null) ?? candidates[candidates.length - 1]
  if (w === undefined) throw new Error('Spanne ohne Heizperiode')
  const untilText = readMonth(rawUntil, 'Ende')
  const until = untilText === null ? w : periodOfKey(c.rules, parsePeriodKey(untilText) ?? w.key)
  if (until === null) throw new PeriodError(`Eine Heizperiode, die im ${monthSpanText([untilText ?? ''])} beginnt, gibt es für die Heizanlage nicht.`)
  if (until.key < w.key) {
    blocked.push(...candidates.filter((h) => h.key >= until.key && h.key < w.key).flatMap((h) => {
      const r = reason(h)
      return r === null ? [] : [r]
    }))
    blocked.push('Sie bleiben eigene Heizkostenabrechnungen; öffnen Sie die Abrechnung wieder, wenn das Ausschalten früher wirken soll.')
  }
  const keep = candidates.filter((h) => h.key < until.key && settledSeparately(c.plant, c.objectRules, h))
  const next: PlantWay = { ...c.plant, separateSpans: c.plant.separateSpans.map((s) => (s === span ? { ...s, until: until.key } : s)) }
  const ownerChanges = (m: string): boolean => separateOwner(c.plant, c.objectRules, m)?.key !== separateOwner(next, c.objectRules, m)?.key
  const overrides: OverrideEntry[] = c.tenancies.flatMap((t) => {
    const deleted = (t.heatingPrepaymentOverrides ?? []).filter((o) => o.plantId === c.plant.id && o.period >= until.key)
    return periodsBetween(c.objectRules, until.from, horizon).flatMap((p): OverrideEntry[] => {
      if (c.closedP.some((q) => q.key === p.key)) return []
      const months = tenancyMonths(t, p)
      if (!months.some(ownerChanges)) return []
      const had = t.prepaymentOverrides[p.key]
      const touched = deleted.some((o) => {
        const h = periodOfKey(c.rules, o.period)
        return h !== null && months.some((m) => periodMonths(h).includes(m))
      })
      if (had === undefined && !touched) return []
      return [{ tenancy: t, period: p, cents: had ?? null, asks: [{ kind: 'total', period: p, months }], remainder: null }]
    })
  })
  return out('separate', until.key, until.key, w.key,
    keep.map((h) => ({ period: h.key, label: periodLabel(h), deadline: settlementDeadline(h) })),
    overrides, mergesFrom(until.key, next), { from: span.from, keep: keep.length > 0 })
}

async function plan(db: Database, plantId: string, body: unknown, today: string): Promise<Plan | null> {
  const c = await contextOf(db, plantId, today)
  if (c === null) return null
  const b = objectOr(body)
  if (typeof b.separate !== 'boolean') throw new PeriodError('Bitte geben Sie an, ob die Heizkosten getrennt abgerechnet werden (ja oder nein).')
  const result = b.separate ? planOn(c, b.month) : planOff(c, b.until, b.month)
  // Die Marke über die ganze Vorschau (wie `tokenOf` in periodChange.ts): Ändert sich der Bestand
  // zwischen Vorschau und Speichern, gibt es 409 mit der neuen statt einer ungesehenen Aufteilung.
  const { token: _ohne, ...inhalt } = result.preview
  result.preview.token = crypto.createHash('sha256').update(JSON.stringify(inhalt)).digest('hex')
  return result
}

export async function previewSeparate(db: Database, plantId: string, body: unknown, today: string): Promise<SeparatePreview | null> {
  const p = await plan(db, plantId, body, today)
  return p === null ? null : withEffects(db, plantId, p, today)
}

// Laienprobe B3a: Das Aufteilen ab einem Monat X in der Vergangenheit ändert Abrechnungen, die schon
// begonnen haben oder vorbei sind: die des Objekts (sie verliert ab X den Heizanteil der
// Vorauszahlung) und die Heizkostenabrechnungen ab X. Liegt eine davon hinter ihrer Frist, ist eine
// Nachforderung daraus ausgeschlossen (§ 556 Abs. 3 S. 3 BGB). Die Vorschau nennt je solcher
// Abrechnung Frist und Ergebnis vorher und nachher, gerechnet im Probelauf mit den vorbelegten
// Heizanteilen. Mit Jahreskorrekturen, deren Beträge erst der Vermieter einträgt, gibt es nur die Frist.
async function withEffects(db: Database, plantId: string, p: Plan, today: string, chosen?: Given): Promise<SeparatePreview> {
  const c = await contextOf(db, plantId, today)
  if (c === null || p.preview.blocked.length > 0) return p.preview
  const propertyId = c.plant.propertyId
  const from = `${p.x}-01`
  if (from > today) return p.preview
  const closedP = new Set(c.closedP.map((q) => q.key))
  const objectPeriods = periodsBetween(c.objectRules, from, today).filter((q) => !closedP.has(q.key))
  const heatPeriods = periodsBetween(c.rules, from, today).filter((h) => !c.closedH.has(h.key))
  const before = await readStock(db)
  const given: Given = chosen ?? {
    stepAnswers: Object.fromEntries(p.steps.map((s) => [s.tenancy.id, Object.fromEntries(s.rows.map((r) => [r.from, r.heatingCents]))])),
    overrideAnswers: {}, totalAnswers: {}, rests: new Map(), merge: true,
  }
  const computable = chosen !== undefined || p.overrides.length === 0
  const after = computable ? await dryRun(db, (tx) => writeSeparateIn(tx, plantId, p, given), (stock) => {
    const plant = stock.heatingPlants?.find((x) => x.id === plantId)
    return {
      object: objectPeriods.map((q) => outcomeOf(stock, propertyId, q)),
      heating: heatPeriods.map((h) => (plant && settledSeparately(plant, c.objectRules, h) ? outcomeOf(stock, propertyId, h, plantId) : null)),
    }
  }) : null
  const separateBefore = (h: BillingPeriod): boolean => settledSeparately(c.plant, c.objectRules, h)
  const effect = (q: BillingPeriod, beforeOutcome: Outcome | null, afterOutcome: Outcome | null): PeriodEffect => {
    const deadline = settlementDeadline(q)
    const passed = deadline < today
    const tenants = (afterOutcome?.tenants ?? []).map((t) => ({
      tenantName: t.tenantName,
      beforeCents: beforeOutcome?.tenants.find((b) => b.tenancyId === t.tenancyId)?.balanceCents ?? null,
      afterCents: t.balanceCents,
    }))
    return {
      label: periodLabel(q), deadline, passed, replaces: [],
      tenants,
      // Weg d: Derselbe Zeitraum vorher und nachher, also mit derselben Frist; es zählt das Mehr.
      lostClaimsCents: passed ? lostClaims(tenants, true) : 0,
    }
  }
  const effects: PeriodEffect[] = [
    ...objectPeriods.map((q, i) => effect(q, outcomeOf(before, propertyId, q), after?.object[i] ?? null)),
    ...heatPeriods.flatMap((h, i) => {
      const now = after?.heating[i] ?? null
      if (now === null && !(computable === false && p.separate)) return []
      return [{ ...effect(h, separateBefore(h) ? outcomeOf(before, propertyId, h, plantId) : null, now), label: `Heizkosten ${periodLabel(h)}` }]
    }),
  ]
  // Nur, was sich wirklich ändert: eine Abrechnung mit gleichem Ergebnis bei jedem Mieter fällt weg.
  return { ...p.preview, effects: shownEffects(effects, after !== null) }
}

// Eine Staffel ab einem Monat ersetzen: Einträge davor bleiben, ab dort gelten die neuen.
// `compact`: Eine neue Stufe, die nur den Betrag wiederholt, der vor ihr gilt, wird nicht geschrieben (Durchsicht von #704,
// K1). Nur bei H = P, wo sich erneut aufteilen lässt und jede Runde sonst eine gleiche Stufe anhängte; bei Weg d bleibt
// die Staffel, wie sie bisher geschrieben wurde. An keinem Monat ändert sich der Betrag.
async function writeSchedule(tx: Executor, field: 'prepayments' | 'heatingPrepayments', t: Tenancy, keep: readonly PrepaymentEntry[], rows: readonly PrepaymentEntry[], compact = false): Promise<void> {
  const table = field === 'prepayments' ? prepayments : heatingPrepayments
  const all = [...keep]
  for (const row of rows) if (!compact || rate(all, row.from) !== row.monthlyCents) all.push(row)
  // Stufen davor bleiben, wie sie gespeichert sind, auch mit krummem oder unlesbarem Monat (#1374)
  const entries = asStored('tenancies', (await readStoredTenancies(tx)).find((x) => x.id === t.id), { ...t, [field]: all })[field] ?? []
  await tx.delete(table).where(eq(table.tenancyId, t.id))
  if (entries.length > 0) await tx.insert(table).values(entries.map((e) => ({ tenancyId: t.id, from: e.from, monthlyCents: e.monthlyCents })))
}

async function setTotal(tx: Executor, tenancyId: string, period: PeriodKey, cents: number | null): Promise<void> {
  await tx.delete(prepaymentOverrides).where(and(eq(prepaymentOverrides.tenancyId, tenancyId), eq(prepaymentOverrides.period, period)))
  if (cents !== null) await tx.insert(prepaymentOverrides).values({ tenancyId, period, amountCents: cents })
}

async function setHeating(tx: Executor, tenancyId: string, plantId: string, period: PeriodKey, cents: number, months: readonly string[] | null): Promise<void> {
  await tx.delete(heatingPrepaymentOverrides)
    .where(and(eq(heatingPrepaymentOverrides.tenancyId, tenancyId), eq(heatingPrepaymentOverrides.plantId, plantId), eq(heatingPrepaymentOverrides.period, period)))
  await tx.insert(heatingPrepaymentOverrides).values({
    tenancyId, plantId, period, cents, provisional: months !== null, fromMonth: months?.[0] ?? null, toMonth: months?.[months.length - 1] ?? null,
  })
}

// `way` und `separate` für den Satz im Verlauf: Ohne Spanne (H = P) wird keine getrennte Abrechnung umgestellt.
export async function applySeparate(db: Database, plantId: string, body: unknown, today: string): Promise<{ plant: HeatingPlant; way: SeparatePreview['way']; separate: boolean } | { error: string; preview: SeparatePreview } | null> {
  const p = await plan(db, plantId, body, today)
  if (p === null) return null
  // Jede Antwort mit Vorschau trägt Fristen und Ergebnisse (Review der Laienprobe, Runde 1).
  if (p.preview.blocked.length > 0) return { error: `${p.preview.blocked.join(' ')} Gespeichert wurde nichts.`, preview: await withEffects(db, plantId, p, today) }
  const answers = objectOr(objectOr(body).answers)
  if (answers.token !== p.preview.token) {
    return { error: 'Die Vorschau ist nicht mehr aktuell: Seit sie erstellt wurde, hat sich am Bestand etwas geändert. Bitte prüfen Sie die neue Vorschau; gespeichert wurde nichts.', preview: await withEffects(db, plantId, p, today) }
  }
  const stepAnswers = objectOr(answers.steps)
  const overrideAnswers = objectOr(answers.overrides)
  const totalAnswers = objectOr(answers.totals)
  const missing: string[] = []
  for (const s of p.steps) {
    const given = objectOr(stepAnswers[s.tenancy.id])
    for (const row of s.rows) {
      const v = given[row.from]
      if (!isCents(v) || v > row.totalCents) missing.push(`${s.tenancy.tenantName}: Heizanteil ab ${monthsText([row.from])} eintragen (0 bis ${euro(row.totalCents)}).`)
    }
  }
  const rests = new Map<OverrideEntry, number>()
  for (const e of p.overrides) {
    const total = objectOr(totalAnswers[e.tenancy.id])[e.period.key]
    const heating = objectOr(overrideAnswers[e.tenancy.id])
    if (p.separate ? !isCents(total) : !(total === null || isCents(total))) {
      missing.push(p.separate
        ? `${e.tenancy.tenantName}: tatsächlich gezahlte übrige Vorauszahlungen ${periodLabel(e.period)} eintragen (ohne Heizvorauszahlung ab ${monthsText([p.x])}).`
        : `${e.tenancy.tenantName}: tatsächlich gezahlte Vorauszahlungen insgesamt ${periodLabel(e.period)} eintragen (oder „keine Korrektur“).`)
      continue
    }
    let used = isCents(total) ? total : 0
    for (const a of e.asks) {
      if (a.kind === 'total') continue
      const v = heating[a.period.key]
      if (!isCents(v)) missing.push(`${e.tenancy.tenantName}: Heizvorauszahlung ${periodLabel(a.period)} (${monthsText(a.months)}) eintragen.`)
      else used += v
    }
    if (e.remainder && e.cents !== null) {
      const rest = e.cents - used
      if (rest < 0) missing.push(`Die Beträge für ${e.tenancy.tenantName} übersteigen die Jahreskorrektur ${periodLabel(e.period)} (${euro(e.cents)}).`)
      else rests.set(e, rest)
    }
  }
  if (missing.length > 0) return { error: `Es fehlen Angaben: ${missing.join(' ')} Gespeichert wurde nichts.`, preview: await withEffects(db, plantId, p, today) }
  // Ohne Spanne (H = P) heißt Ausschalten Zusammenführen: Mit `merge: false` blieben die Staffeln geteilt und die Abrechnung
  // wiese weiter getrennt aus, nur ohne Rückweg (Durchsicht von #704, M4). Bei Weg d bleibt es die Wahl des Vermieters.
  const given: Given = { stepAnswers, overrideAnswers, totalAnswers, rests, merge: p.way === 'samePeriod' || answers.merge !== false }
  // Laienprobe B3a, Review Runde 1: Ändert das Aufteilen eine Abrechnung mit abgelaufener Frist, nur
  // mit ausdrücklicher Bestätigung (`understood`), gerechnet mit den Antworten.
  const checked = await withEffects(db, plantId, p, today, given)
  const passed = checked.effects.filter((e) => e.passed)
  if (passed.length > 0 && answers.understood !== true) {
    return { error: `${passedDeadlineText(passed.map((e) => e.label), 'die Vorauszahlung rückwirkend aufteilen')} Bitte bestätigen Sie das in der Vorschau; gespeichert wurde nichts.`, preview: checked }
  }

  await db.transaction(async (tx) => writeSeparateIn(tx, plantId, p, given))
  const plant = (await readHeatingPlants(db)).find((x) => x.id === plantId)
  return plant ? { plant, way: p.way, separate: p.separate } : null
}

type Given = {
  stepAnswers: Record<string, unknown>
  overrideAnswers: Record<string, unknown>
  totalAnswers: Record<string, unknown>
  rests: Map<OverrideEntry, number>
  merge: boolean
}

async function writeSeparateIn(tx: Transaction, plantId: string, p: Plan, { stepAnswers, overrideAnswers, totalAnswers, rests, merge }: Given): Promise<void> {
  {
    await tx.update(heatingPlants).set({ separateSettlement: p.separate }).where(eq(heatingPlants.id, plantId))
    if (p.separate) {
      if (p.way === 'separate') await tx.insert(heatingSeparateSpans).values({ plantId, from: p.x, until: null })
      for (const s of p.steps) {
        const given = objectOr(stepAnswers[s.tenancy.id])
        const z = (from: string): number => {
          const v = given[from]
          return isCents(v) ? v : 0
        }
        const compact = p.way === 'samePeriod'
        await writeSchedule(tx, 'prepayments', s.tenancy, s.tenancy.prepayments.filter((e) => e.from < s.first), s.rows.map((r) => ({ from: r.from, monthlyCents: r.totalCents - z(r.from) })), compact)
        await writeSchedule(tx, 'heatingPrepayments', s.tenancy, (s.tenancy.heatingPrepayments ?? []).filter((e) => e.from < s.first), s.rows.map((r) => ({ from: r.from, monthlyCents: z(r.from) })), compact)
      }
      for (const e of p.overrides) {
        const total = objectOr(totalAnswers[e.tenancy.id])[e.period.key]
        await setTotal(tx, e.tenancy.id, e.period.key, isCents(total) ? total : null)
        const heating = objectOr(overrideAnswers[e.tenancy.id])
        for (const a of e.asks) {
          const v = heating[a.period.key]
          if (a.kind !== 'total' && isCents(v)) await setHeating(tx, e.tenancy.id, plantId, a.period.key, v, a.kind === 'provisional' ? a.months : null)
        }
        const rest = rests.get(e)
        if (e.remainder && rest !== undefined) await setHeating(tx, e.tenancy.id, plantId, e.remainder.period.key, rest, e.remainder.months)
      }
    } else {
      if (p.span && p.until) {
        if (p.span.keep) await tx.update(heatingSeparateSpans).set({ until: p.until }).where(and(eq(heatingSeparateSpans.plantId, plantId), eq(heatingSeparateSpans.from, p.span.from)))
        else await tx.delete(heatingSeparateSpans).where(and(eq(heatingSeparateSpans.plantId, plantId), eq(heatingSeparateSpans.from, p.span.from)))
        await tx.delete(heatingPrepaymentOverrides).where(and(eq(heatingPrepaymentOverrides.plantId, plantId), gte(heatingPrepaymentOverrides.period, p.until)))
        // Durchsicht zu PR #427, K4: Die eigenen Anschreiben der Heizkostenabrechnungen ab hier gibt es nicht mehr; sie
        // tauchten sonst beim nächsten Einschalten wieder auf.
        await dropOpenHeatingLetters(tx, plantId, p.until)
      }
      for (const e of p.overrides) {
        const total = objectOr(totalAnswers[e.tenancy.id])[e.period.key]
        await setTotal(tx, e.tenancy.id, e.period.key, isCents(total) ? total : null)
      }
      if (merge) {
        for (const m of p.merges) {
          const heat = m.tenancy.heatingPrepayments ?? []
          const before = heat.filter((e) => e.from < m.from)
          await writeSchedule(tx, 'prepayments', m.tenancy, m.tenancy.prepayments.filter((e) => e.from < m.from), m.rows.map((r) => ({ from: r.from, monthlyCents: r.prepaymentCents })), p.way === 'samePeriod')
          // Die Stufe genau im Monat des Zusammenführens fällt weg; ob danach noch ein Heizbetrag gälte, sagen deshalb nur die
          // Stufen davor (Nachprüfung von #704, B: Eine 0-Stufe in diesem Monat ließ sonst den früheren Betrag wieder aufleben).
          // Nachprüfung 2 zu M1: Heizstufen in Monaten einer getrennt abgerechneten Heizperiode bleiben (`mergeRowsOf`); geschrieben
          // wird nur, wo sich der Betrag gegenüber dem davor ändert.
          await writeSchedule(tx, 'heatingPrepayments', m.tenancy, before, m.rows.map((r) => ({ from: r.from, monthlyCents: r.heatingCents })), true)
        }
      }
    }
  }
}
