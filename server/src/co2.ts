// CO₂-Kostenaufteilung (Heizung PR 6, #97, #209; Entwurf 7, 9.2, 9.4). Reine Funktionen. Die
// Rechtswerte reicht der Aufrufer aus dem Register herein (`law()` protokolliert sie); hier steht
// keine Zahl der Stufentabelle und kein Datum (law-literals.test.ts).
import type { Co2Stage } from '../../shared/law/co2kostaufg.ts'
import type { BillingPeriod, Co2Adjustment, Co2Assessment, Co2StageRange, Co2Statement, Co2TenantLine, Co2TenantRelief, DhwMethod, HeatGeneration, HeatingEnergy, HeatingMethod, HeatingSource } from '../../shared/types.ts'
import { co2StatementGaps, serviceProbe, type ProbeResult } from '../../shared/co2Probe.ts'
import { HEATING_CATEGORY } from '../../shared/heating.ts'
import { dayNumber, yearAfter } from '../../shared/time/day.ts'
import { NO_CO2_FUELS, noCo2Supplier } from '../../shared/heatDelivery.ts'
import type { Snapshot, SnapshotCostItem, SnapshotHeatingPeriodRow, SnapshotUnit } from './snapshot.ts'
import { blendedPermille, termsWeight, type HalfSplitTerm } from './halfSplit.ts'

// Brennstoffe mit Standardwert für den Emissionsfaktor nach der EBeV, die das Gesetz erfasst (§ 2
// Abs. 1 Satz 1 CO2KostAufG, Entwurf 5.3). Die Wärmelieferung erfasst Satz 2 „hinsichtlich der für
// die Wärmeerzeugung eingesetzten Brennstoffe“; ob CO₂-Kosten anfallen, weist erst der Lieferant
// aus (§ 3 Abs. 4), deshalb steht sie nicht hier (R-A28). Holz und Pellets liest die CO₂-Rechnung
// als „nicht erfasst“ (W8).
export const CO2_FUELS: readonly HeatingEnergy[] = ['gas', 'oil', 'lpg', 'coal']

// Brennstoffe ohne CO₂-Aufteilung (Heizung PR 16), in shared/heatDelivery.ts begründet.
export { NO_CO2_FUELS }

// Ob für einen Topf CO₂-Angaben nötig sind (sonst `co2.missing`): ein Brennstoff mit Standardwert oder eine
// Wärmelieferung, außer der Lieferant heizt bekanntermaßen ohne CO₂-Kosten.
// Mit einem weiteren Erzeuger des Lieferanten (`mixed`) bleibt die Pflicht (Nachprüfung von #272, N1, `noCo2Supplier`).
export const co2Required = (pot: { energy: HeatingEnergy; fuelEnergy?: HeatingEnergy; heatGeneration?: HeatGeneration | null }): boolean =>
  CO2_FUELS.includes(pot.energy) || (pot.energy === 'districtHeating' && !noCo2Supplier(pot))

// Warmwasser ohne Wärmezähler (§ 9 Abs. 2 Satz 2 und 4 HeizkostenV).
export const FORMULA_METHODS: readonly DhwMethod[] = ['volumeFormula', 'areaFormula']

// Hälftige Teilung (Heizung PR 18, Abweichung 14 des Plans): Der erwartete Anteil ist eine Mischzahl, die ein
// Messdienst gerundet druckt; die Nachstufung vergleicht dann auf 1 ‰ genau. Nur für den Hinweis, ohne Rechtsfolge.
export const HALF_SPLIT_TOLERANCE_PERMILLE = 1

// Ein Cent und die Rundung von L (ein halber Cent): so weit darf L neben C · ‰ liegen (Entwurf 9.2,
// 7.4 „|G − V − L| ≤ 1 ct + Rundung von L“).
export const L_TOLERANCE_CENTS = 1.5

// Gleitkomma-Rauschen an Grenzen (Entwurf 9.2: „kaufmännisch mit 1e-9 Toleranz“).
const EPS = 1e-9

// Kaufmännisch auf `decimals` Nachkommastellen (§ 5 Abs. 1 Satz 3). Die Werte sind nie negativ.
export function roundSpecific(value: number, decimals: number): number {
  const f = 10 ** decimals
  return Math.round(value * f + EPS) / f
}

// Der Faktor, mit dem die Grenzen der Tabelle bei einem Zeitraum unter einem Jahr gekürzt werden
// (§ 5 Abs. 1 Satz 4): Tage des Zeitraums durch die Tage der zwölf Monate ab seinem Beginn. Ob ein
// einseitig gesetzter Rumpf „vereinbart“ ist, ist offen (Entwurf 15.1 Nr. 11); gekürzt wird wie bei
// den Messdiensten, die auf ihren Zeitraum rechnen.
export function tableFactor(period: { from: string; to: string; short: boolean }): number {
  if (!period.short) return 1
  const start = dayNumber(period.from)
  return (dayNumber(period.to) - start + 1) / (dayNumber(yearAfter(period.from)) - start)
}

// Die Tabelle als Spannen, mit gekürzten Grenzen.
export function stageRanges(table: readonly Co2Stage[], factor: number): Co2StageRange[] {
  return table.map((s, i) => {
    const next = table[i + 1]
    return { from: s.from * factor, to: next ? next.from * factor : null, landlordPercent: s.landlordPercent }
  })
}

// Die Stufe eines schon gerundeten Werts, unten einschließend (Anlage CO2KostAufG: „12 bis < 17“).
export function stageOf(value: number, ranges: readonly Co2StageRange[]): Co2StageRange {
  let found = ranges[0]
  for (const r of ranges) if (value >= r.from - EPS) found = r
  if (!found) throw new Error('Stufentabelle ohne Stufe')
  return found
}

export type Restage = { value: number | null; stage: Co2StageRange | null; percentOk: boolean | null; sumOk: boolean | null }

type ServiceValues = Pick<Co2Statement, 'serviceKgPerM2' | 'serviceEmissionsKg' | 'serviceAreaM2' | 'areaM2' | 'serviceLandlordPermille' | 'serviceTotalCents' | 'serviceLandlordCents'>

// Nachstufung der Angaben laut Messdienst (Entwurf 9.2): Mietfuchs ordnet den gedruckten Wert in
// die Tabelle ein. Ein ganzzahlig gedruckter Wert kann jeder Wert in [w − 0,5; w + 0,5) gewesen
// sein; passt der Anteil laut Messdienst zu einer Stufe darin, ist er stimmig. Dazu muss L zu C · ‰
// passen. `null` heißt: nicht zu prüfen, weil eine Angabe fehlt.
// `adjust`: § 8 und § 9 CO2KostAufG nach den Angaben zum Gebäude (Heizung PR 7, Durchsicht von #233); aus
// dem Anteil der Stufe in Promille der erwartete Anteil. Seit Heizung PR 18 mischt der Aufrufer darin auch die
// hälftige Teilung nach § 5a (`null`: nicht zu erwarten) und gibt eine Toleranz mit, weil ein Messdienst die
// Mischzahl gerundet druckt (Prüfung M4; Abweichung 14 des Plans). Ohne Teilung bleibt der Vergleich genau.
export function restage(st: ServiceValues, ranges: readonly Co2StageRange[], decimals: number, adjust: (permille: number) => number | null = (x) => x, tolerance = 0): Restage {
  const area = st.serviceAreaM2 ?? st.areaM2
  const printed = st.serviceKgPerM2 ?? (st.serviceEmissionsKg !== null && area !== null && area > 0 ? st.serviceEmissionsKg / area : null)
  if (printed === null) return { value: null, stage: null, percentOk: null, sumOk: null }
  const value = roundSpecific(printed, decimals)
  const stage = stageOf(value, ranges)
  const permille = st.serviceLandlordPermille
  if (permille === null) return { value, stage, percentOk: null, sumOk: null }
  const candidates = st.serviceKgPerM2 !== null && Number.isInteger(st.serviceKgPerM2)
    ? ranges.filter((r) => r.from < value + 0.5 && (r.to === null || r.to > value - 0.5))
    : [stage]
  const percentOk = candidates.some((r) => {
    const expected = adjust(r.landlordPercent * 10)
    return expected !== null && Math.abs(expected - permille) <= tolerance
  })
  const sumOk = st.serviceTotalCents === null || st.serviceLandlordCents === null
    ? null
    : Math.abs(st.serviceLandlordCents - (st.serviceTotalCents * permille) / 1000) <= L_TOLERANCE_CENTS
  return { value, stage, percentOk, sumOk }
}

// Was für den Ausweis nach § 7 Abs. 3 fehlt (Einstufung und Berechnungsgrundlagen), als Satzteile.
//
// Laienprobe B21: § 7 Abs. 3 CO2KostAufG verlangt „den auf den Mieter entfallenden Anteil an den
// Kohlendioxidkosten, die Einstufung des Gebäudes … im Sinne von § 5 Absatz 1 Satz 1 oder 2 sowie
// die Berechnungsgrundlagen“. Die Einstufung ist der Ausstoß in kg CO₂ je m² Wohnfläche und Jahr (§ 5
// Abs. 1 S. 1); ihre Berechnungsgrundlagen sind der Ausstoß insgesamt und die Wohnfläche. Der Wert je
// m² allein nennt das Ergebnis, nicht seine Grundlagen. Ob er genügt, hat kein Gericht entschieden;
// Mietfuchs verlangt beide Zahlen, denn ohne sie darf jeder Mieter um 3 % kürzen (Abs. 4).
export function ausweisGaps(st: ServiceValues): string[] {
  // #761: die Regel steht in shared/co2Probe.ts, damit das Formular dieselben Angaben verlangt wie dieser Hinweis.
  return co2StatementGaps(st)
}

// L_self (Entwurf 7.4): der Wert laut Messdienst, sonst die Näherung L · Eigenbeträge / S. Exakt ist
// die Näherung nur bei einem linearen Schlüssel; der Ausweis nennt sie so.
export function selfLandlordRaw(landlordCents: number, usersTotalCents: number, selfNetCents: number, givenCents: number | null): { raw: number; approximated: boolean } {
  if (givenCents !== null) return { raw: givenCents, approximated: false }
  if (selfNetCents <= 0 || usersTotalCents <= 0) return { raw: 0, approximated: false }
  return { raw: (landlordCents * selfNetCents) / usersTotalCents, approximated: true }
}

// Der Anteil eines Mieters an einer Bezugsgröße: beim reinen Ausweis seine Messdienstbeträge im
// Topf, bei der eigenen Aufteilung (PR 7) sein Anteil an den Brennstoffpositionen.
export type ReliefShare = { tenancyId: string; cents: number }

// Abzug je Mieter nach Anteil (Entwurf 9.4, R-A5): r = L · x / F. Gerundet wird beim Aufrufer, als
// eine Verteilung von R = round(Σ r) mit `distributeCents`.
export function reliefsByShare(landlordCents: number, shares: readonly ReliefShare[], totalCents: number): { tenancyId: string; raw: number }[] {
  return shares.map((s) => ({ tenancyId: s.tenancyId, raw: totalCents > 0 ? (landlordCents * s.cents) / totalCents : 0 }))
}

export type ReliefProblem = { kind: 'sum'; givenCents: number } | { kind: 'tenancy'; tenancyId: string; givenCents: number; shareCents: number }

// Abzugsbeträge beim reinen Ausweis (Entwurf 7.5): die Werte laut Messdienst, geprüft auf
// Σ r ≤ L und r ≤ x. Ist das verletzt, rechnet Mietfuchs alle nach Anteil (L · x / S); fehlt nur
// ein Wert, wird nur er so ergänzt. Ein Betrag für ein Mietverhältnis ohne Messdienstbetrag im
// Topf hat den Anteil 0; jeder positive Betrag ist dann zu viel.
export function shownReliefs(
  landlordCents: number,
  usersTotalCents: number,
  shares: readonly ReliefShare[],
  given: readonly Co2TenantRelief[],
): { raws: { tenancyId: string; raw: number; approximated: boolean }[]; problem: ReliefProblem | null; missing: string[] } {
  const proportional = reliefsByShare(landlordCents, shares, usersTotalCents)
  const byId = new Map(given.map((g) => [g.tenancyId, g.cents]))
  const shareOf = new Map(shares.map((s) => [s.tenancyId, s.cents]))
  const givenCents = given.reduce((a, g) => a + g.cents, 0)
  const over = given.find((g) => g.cents > (shareOf.get(g.tenancyId) ?? 0))
  const problem: ReliefProblem | null = givenCents > landlordCents
    ? { kind: 'sum', givenCents }
    : over ? { kind: 'tenancy', tenancyId: over.tenancyId, givenCents: over.cents, shareCents: shareOf.get(over.tenancyId) ?? 0 } : null
  if (problem) return { raws: proportional.map((p) => ({ ...p, approximated: true })), problem, missing: [] }
  const missing: string[] = []
  const raws = proportional.map((p) => {
    const g = byId.get(p.tenancyId)
    if (g !== undefined) return { tenancyId: p.tenancyId, raw: g, approximated: false }
    missing.push(p.tenancyId)
    return { ...p, approximated: true }
  })
  return { raws, problem: null, missing }
}

// ---------- Töpfe (Entwurf 6.1 Nr. 4) ----------

// Ein Topf: die Positionen einer Anlage in einer Heizperiode, mit den Angaben dazu. `serviceItems`
// sind die Messdienstpositionen (Schlüssel `amounts`), über die allein die Probe läuft (W9);
// `foreign` die übrigen. `carrierId` ist die Position, in der L steckt: die gewählte, sonst die
// größte Messdienstposition. Welche es ist, ändert nur, wie sich der Vermieteranteil zerlegt, nicht,
// was die Mieter tragen. `reliefKey` kennzeichnet die Zeilen ohne Position (Abzugszeilen).
export type Co2Pot = {
  plantId: string
  plantName: string
  energy: HeatingEnergy
  // Bei Contracting (Heizung PR 16) der Brennstoff des Lieferanten; `energy` ist dann `districtHeating`.
  fuelEnergy?: HeatingEnergy
  // Bei Contracting: erzeugt der Lieferant die Wärme allein oder mit einem weiteren Erzeuger (Nachprüfung von #272, N1).
  heatGeneration?: HeatGeneration | null
  method: HeatingMethod
  source: HeatingSource
  period: BillingPeriod
  items: SnapshotCostItem[]
  serviceItems: SnapshotCostItem[]
  foreign: SnapshotCostItem[]
  statement: Co2Statement | null
  hotWater: SnapshotHeatingPeriodRow | null
  probe: ProbeResult | null
  carrierId: string | null
  reliefKey: string
}

// Ein Topf je Anlage im Zeitraum dieser Berechnung (Entwurf 6.1 Nr. 4.1). Seit Heizung PR 5 rechnet
// `computeSettlement` jede Heizperiode einer Anlage mit eigener Heizperiode für sich: nach Weg b als
// Teilabrechnung (`scope: 'heatingPart'`), nach Weg d als Heizkostenabrechnung (`heatingSnapshotFor`);
// der Zeitraum der Berechnung ist dann die Heizperiode, und ihre Positionen stehen in `items`. Ohne
// eigene Heizperiode ist die Heizperiode der Zeitraum des Objekts. In jedem Fall ist der Topf: die
// Positionen der Anlage mit dem Schlüssel des Zeitraums. In P ist der Topf einer Anlage mit eigener
// Heizperiode deshalb leer, denn ihre Positionen stehen in `heatingParts` (snapshot.ts).
export function co2PotsOf(snapshot: Snapshot, items: readonly SnapshotCostItem[]): Co2Pot[] {
  const period = snapshot.period
  return (snapshot.heatingPlants ?? []).map((plant): Co2Pot => {
    const pot = items.filter((c) => c.category === HEATING_CATEGORY && c.heatingPlantId === plant.id && c.period === period.key)
    const serviceItems = pot.filter((c) => c.key === 'amounts')
    // Angaben laut Messdienst gelten nur bei einer Anlage, die ein Messdienst oder die Gemeinschaft
    // abrechnet; die Routen sperren den Wechsel (Durchsicht M-3), ein Archiv kann trotzdem eine
    // andere Lage bringen.
    const statement = plant.method !== 'service' ? null : (snapshot.co2Statements ?? []).find((s) => s.plantId === plant.id && s.period === period.key) ?? null
    let probe: ProbeResult | null = null
    if (
      statement && (statement.method === 'serviceDeducted' || statement.method === 'serviceShown') &&
      statement.serviceUsersTotalCents !== null && statement.serviceLandlordCents !== null && statement.serviceUnitsCount !== null
    ) {
      probe = serviceProbe({
        deducted: statement.method === 'serviceDeducted',
        items: serviceItems,
        usersTotalCents: statement.serviceUsersTotalCents,
        landlordCents: statement.serviceLandlordCents,
        unitsCount: statement.serviceUnitsCount,
        approx: statement.serviceUsersTotalApprox,
      })
    }
    const chosen = serviceItems.find((c) => c.id === statement?.serviceCostItemId)
    const largest = serviceItems.reduce<SnapshotCostItem | null>((a, c) => (a === null || c.amountCents > a.amountCents ? c : a), null)
    return {
      plantId: plant.id,
      plantName: plant.name ?? '',
      energy: plant.energy,
      ...(plant.fuelEnergy !== undefined ? { fuelEnergy: plant.fuelEnergy, heatGeneration: plant.heatGeneration ?? null } : {}),
      method: plant.method,
      source: plant.source,
      period,
      items: pot,
      serviceItems,
      foreign: pot.filter((c) => c.key !== 'amounts'),
      statement,
      hotWater: (snapshot.heatingPeriodRows ?? []).find((r) => r.plantId === plant.id && r.period === period.key) ?? null,
      probe,
      carrierId: (chosen ?? largest)?.id ?? null,
      reliefKey: `co2:${plant.id}:${period.key}`,
    }
  })
}

// ---------- Vorwegabzug (Entwurf 7.4) ----------

// `toleranceCents`: der Rundungsspielraum der Probe (NE · 2 ct). Kappt `take()` den co2Share um mehr,
// steckt L vermutlich in einer anderen Position (Durchsicht M-2).
export type Co2Deduction = { landlordCents: number; selfRaw: number; selfApproximated: boolean; toleranceCents: number }

// Beim Vorwegabzug mit bestandener Probe (mit geschätztem S im weiteren Spielraum) die Zerlegung des Vermieterrests
// in der Position, in der L steckt: L_self (laut Messdienst, sonst L · Eigenbeträge / S) und den
// abziehbaren Rest. Die Eigenbeträge sind die der selbstgenutzten Wohnungen in den
// Messdienstpositionen des Topfs. `applicable` fragt das Register (`co2.applicable-from`), und nur
// für Töpfe mit einem solchen Datensatz.
export function co2DeductionsOf(pots: readonly Co2Pot[], units: readonly SnapshotUnit[], applicable: (period: BillingPeriod) => boolean): Map<string, Co2Deduction> {
  const selfUsed = new Set(units.filter((u) => u.selfUsed && !u.participates).map((u) => u.id))
  const out = new Map<string, Co2Deduction>()
  for (const pot of pots) {
    const st = pot.statement
    if (!st || st.method !== 'serviceDeducted' || !pot.probe || pot.carrierId === null) continue
    // Ein geschätztes S weitet nur den Spielraum der Probe (serviceProbe); geht sie nicht auf, wird
    // nichts gebucht (Durchsicht I-2: sonst stand der CO₂-Teil der eigenen Wohnung zweimal privat).
    if (!pot.probe.ok) continue
    if (!applicable(pot.period)) continue
    const L = st.serviceLandlordCents ?? 0
    const S = st.serviceUsersTotalCents ?? 0
    const selfNet = pot.serviceItems.reduce(
      (a, c) => a + Object.entries(c.selfAmounts ?? {}).filter(([id]) => selfUsed.has(id)).reduce((b, [, x]) => b + Math.max(0, x), 0),
      0,
    )
    const self = selfLandlordRaw(L, S, selfNet, st.serviceSelfLandlordCents)
    out.set(pot.carrierId, { landlordCents: L, selfRaw: self.raw, selfApproximated: self.approximated, toleranceCents: pot.probe.toleranceCents })
  }
  return out
}

// ---------- Ausweis (Entwurf 7.4 „Ausweis“, 9.5) ----------

// Die Zeilen je Mieter: „vom Vermieter übernommen“ (beim reinen Ausweis die gebuchte Abzugszeile,
// sonst der Wert laut Messdienst oder L · x / S als Anzeige ohne Buchung) und „in Ihren Heizkosten
// enthalten“ als (C − L) · x / S, ohne C nicht. `shares` sind die Messdienstbeträge des Mieters im
// Topf.
export function tenantLines(st: Co2Statement, shares: readonly ReliefShare[], printed: ReadonlyMap<string, { cents: number; approximated: boolean }>): Co2TenantLine[] {
  const S = st.serviceUsersTotalCents ?? 0
  const L = st.serviceLandlordCents ?? 0
  const given = new Map(st.reliefs.map((r) => [r.tenancyId, r.cents]))
  return shares.map((s) => {
    const booked = printed.get(s.tenancyId)
    const g = given.get(s.tenancyId)
    const landlordCents = booked ? booked.cents : g ?? (S > 0 ? Math.round((L * s.cents) / S) : 0)
    const approximated = booked ? booked.approximated : g === undefined
    // Mit dem Betrag laut Messdienst und dem Anteil in Promille folgt der Anteil des Mieters genau:
    // r · (1000 − ‰) / ‰ (Durchsicht I3). Sonst genähert nach dem Anteil an den Heizkosten.
    const p = st.serviceLandlordPermille
    const exact = !approximated && p !== null && p > 0 && p < 1000
    const tenantCents = exact
      ? Math.round((landlordCents * (1000 - p)) / p)
      : st.serviceTotalCents !== null && S > 0 ? Math.round(((st.serviceTotalCents - L) * s.cents) / S) : null
    return { tenancyId: s.tenancyId, landlordCents, tenantCents, approximated, tenantApproximated: !exact }
  })
}

export function co2Assessment(
  st: Co2Statement,
  re: Restage,
  p: { booked: boolean; ranges: Co2StageRange[]; shortened: boolean; deduction: Co2Deduction | undefined; tenants: Co2TenantLine[] },
): Co2Assessment {
  return {
    method: st.method,
    booked: p.booked,
    deducted: st.method === 'serviceDeducted',
    totalCents: st.serviceTotalCents,
    landlordCents: st.serviceLandlordCents,
    landlordPermille: st.serviceLandlordPermille,
    kgPerM2: re.value,
    emissionsKg: st.serviceEmissionsKg,
    areaM2: st.serviceAreaM2 ?? st.areaM2,
    stage: re.stage,
    table: p.ranges,
    shortened: p.shortened,
    stageMatches: re.percentOk,
    selfLandlordCents: p.deduction ? Math.round(p.deduction.selfRaw) : null,
    selfApproximated: p.deduction?.selfApproximated ?? false,
    tenants: p.tenants,
  }
}

// ---------- Eigene Aufteilung (Heizung PR 7, Entwurf 7.6, 9.2) ----------

// Wie weit die Brennstoffkosten laut Messdienst (V) neben den angesetzten Rechnungen (G) liegen dürfen,
// ohne dass Mietfuchs nachfragt. Eine Festlegung ohne Rechtsfolge (Entwurf 7.6, 15.2 F6).
export const SERVICE_FUEL_TOLERANCE_CENTS = 100

// Ab welchem Anteil der CO₂-Kosten an den gekennzeichneten Brennstoffkosten Mietfuchs vermutet, dass dort eine Rechnung fehlt (#1626).
// Eine Festlegung ohne Rechtsfolge. Hergeleitet aus dem CO₂-Preis und den Standardwerten der EBeV 2030 (`co2Price`, `co2EbevFactors`), mit 19 % Umsatzsteuer:
// 65 €/t (2027) sind bei Heizöl (2,68 t je 1.000 l) 207 € je 1.000 l, bei einem niedrigen Preis von 700 € also 30 %; bei Erdgas (0,181 t/MWh)
// 14 €/MWh, bei 60 €/MWh 23 %. Die Hälfte erreichte Heizöl bei diesem Preis erst ab einem CO₂-Preis von rund 110 €/t.
export const CO2_SHARE_LIMIT = 0.5

// Alle Summen, die sich aus einem Teil der Beträge bilden lassen, aufsteigend; `null`, wenn es zu viele sind.
export function subsetSums(amounts: readonly number[], limit = 20000): number[] | null {
  let sums = new Set([0])
  for (const a of amounts) {
    sums = new Set([...sums, ...[...sums].map((x) => x + a)])
    if (sums.size > limit) return null
  }
  return [...sums].sort((a, b) => a - b)
}

export type SelfSplitInput = {
  emissionsKg: number | null
  co2Cents: number
  areaM2: number | null
  ranges: readonly Co2StageRange[]
  decimals: number
  // § 8 Abs. 1: der Anteil des Vermieters im Nichtwohngebäude aus dem Register, sonst null.
  nonResidentialPermille: number | null
  // § 9: der Faktor aus dem Register; `both`, wenn Vorgaben beidem entgegenstehen.
  restriction: { factor: number; bothSplit: boolean; both: boolean } | null
  // § 5a Abs. 3 Nr. 2 (Heizung PR 18): die Teile der Heizperiode mit hälftiger Teilung; leer oder fehlend:
  // keine. `twoFamily`: § 5d Abs. 3 hat sie verhindert (nur für den Ausweis).
  halfSplit?: readonly HalfSplitTerm[]
  twoFamily?: boolean
}

export type SelfSplit = { value: number | null; stage: Co2StageRange | null; permille: number | null; landlordRaw: number | null; adjustments: Co2Adjustment[] }

// Einstufung und Anteil des Vermieters (Entwurf 9.2): Wert = round(E / Fläche), Stufe aus der
// (gekürzten) Tabelle, danach § 8 und § 9. § 9 Abs. 1 kürzt den Anteil „nach § 5, 6, 7 oder 8“, also
// auch den aus § 8. L = C · ‰ / 1000 exakt; gerundet wird erst bei der Verteilung.
export function selfSplit(i: SelfSplitInput): SelfSplit {
  const value = i.emissionsKg !== null && i.areaM2 !== null && i.areaM2 > 0 ? roundSpecific(i.emissionsKg / i.areaM2, i.decimals) : null
  const stage = value === null ? null : stageOf(value, i.ranges)
  const adjustments: Co2Adjustment[] = []
  let permille = stage ? stage.landlordPercent * 10 : null
  if (i.nonResidentialPermille !== null) {
    permille = i.nonResidentialPermille
    adjustments.push('nonResidential')
  }
  if (permille !== null && i.restriction) {
    if (i.restriction.both) {
      permille = i.restriction.bothSplit ? permille * i.restriction.factor : 0
      adjustments.push('restrictionNone')
    } else {
      permille = permille * i.restriction.factor
      adjustments.push('restrictionHalf')
    }
  }
  // § 5a gilt „in Abweichung von § 5 Absatz 2“; § 9 kürzt nach dieser Auslegung nur den Anteil nach § 5, 6, 7
  // oder 8, also den Teil nach Stufen (Abweichung 5 des Plans, Prüfung M6). Deshalb wird erst hier gemischt. Bei
  // § 9 Abs. 2 („keine Aufteilung“) ist der Teil nach Stufen 0 ‰, auch wenn die Stufe mangels Fläche fehlt;
  // `null` hieße für `blendedPermille` „Einstufung fehlt“, und der Teil nach § 5a ginge verloren.
  const terms = i.halfSplit ?? []
  const split = termsWeight(terms) > 0
  if (permille === null && split && i.restriction?.both === true && !i.restriction.bothSplit) {
    permille = 0
    adjustments.push('restrictionNone')
  }
  const blended = split ? blendedPermille(permille, terms) : permille
  if (split) adjustments.push('halfSplit')
  if (i.twoFamily) adjustments.push('twoFamily')
  return { value, stage, permille: blended, landlordRaw: blended === null ? null : (i.co2Cents * blended) / 1000, adjustments }
}

// ---------- Mehrere Anlagen und Etagenheizung (Heizung PR 9, Entwurf 9.2, 9.3) ----------

// Was `itemBasisUnits` über den Bestand wissen muss: die Wohnungen der Abrechnungseinheit samt
// selbstgenutzten, die Wohnung jedes Mietverhältnisses und die Wohnungen mit Zählern eines Typs.
export type BasisContext = {
  basisUnitIds: readonly string[]
  unitOfTenancy: ReadonlyMap<string, string>
  meterUnitIds: (type: string) => readonly string[]
}

// Die Wohnungen, auf die eine Position verteilt wird (F9): bei Direktzuordnung ihre Wohnung, bei
// vereinbarten Anteilen die mit Anteil, bei Einzelbeträgen die Wohnungen der Mietverhältnisse und die
// eigenen mit Betrag, sonst die Teilnehmer (#94), und ohne Teilnehmer die Basis des Schlüssels: beim
// Verbrauch die Wohnungen mit Zählern des Typs (alle Wohnungszähler bilden die Basis), sonst die
// Wohnungen der Abrechnungseinheit samt selbstgenutzten.
export function itemBasisUnits(
  item: Pick<SnapshotCostItem, 'key' | 'participantUnitIds' | 'directUnitId' | 'customShares' | 'tenancyAmounts' | 'selfAmounts' | 'meterType'>,
  ctx: BasisContext,
): string[] {
  const unique = (ids: readonly string[]): string[] => [...new Set(ids)]
  if (item.key === 'direct') return item.directUnitId ? [item.directUnitId] : []
  if (item.key === 'custom') return unique(Object.entries(item.customShares ?? {}).filter(([, v]) => Number(v) > 0).map(([id]) => id))
  if (item.key === 'amounts') {
    const fromTenancies = Object.keys(item.tenancyAmounts ?? {}).flatMap((t) => {
      const u = ctx.unitOfTenancy.get(t)
      return u ? [u] : []
    })
    return unique([...fromTenancies, ...Object.keys(item.selfAmounts ?? {})])
  }
  if (item.participantUnitIds) return unique(item.participantUnitIds)
  if (item.key === 'meter') return unique(ctx.meterUnitIds(item.meterType ?? ''))
  return unique(ctx.basisUnitIds)
}

// Eine Anlage mit der Frage, ob eine Wohnung an ihr hängt (`servesUnit`, shared/heatingPeriod.ts).
export type PlantServing = { id: string; name: string; serves: (unitId: string) => boolean }

// Die übrigen Anlagen, an denen Wohnungen der Basis hängen, je mit diesen Wohnungen. Leer heißt: Die
// Position bleibt in ihrer Anlage.
export function spanningPlants(unitIds: readonly string[], ownPlantId: string, plants: readonly PlantServing[]): { plantId: string; name: string; unitIds: string[] }[] {
  return plants
    .filter((p) => p.id !== ownPlantId)
    .flatMap((p) => {
      const hit = unitIds.filter((u) => p.serves(u))
      return hit.length > 0 ? [{ plantId: p.id, name: p.name, unitIds: hit }] : []
    })
}

// Eine Wohnung einer Etagenheizung auf Vertrag des Vermieters (§ 5 Abs. 1 Satz 2 CO2KostAufG) in einer
// Heizperiode: Ausstoß und CO₂-Kosten aus ihren Rechnungen (auf die Heizperiode umgerechnet wie bei
// jeder Lieferung, PR 7), A_u (`fuelCents`) die Beträge ihrer Heizpositionen, je Mietverhältnis mit
// Abrechnung x_t sein exakter Anteil daran. `rented`: vermietet (`participates`); `delivered`: eine
// Rechnung berührt die Heizperiode.
export type PerUnitFuel = {
  unitId: string
  rented: boolean
  delivered: boolean
  areaM2: number
  emissionsKg: number
  co2Cents: number
  fuelCents: number
  // Was davon Brennstoff ist oder sein kann: ohne die Positionen, die ausdrücklich Betrieb oder Messung sind (#1623).
  possibleCents: number
  shares: { tenancyId: string; exact: number }[]
}

// Die Einstufung (Entwurf 9.2 Nr. 1): „vermietet er in einem Gebäude mehrere Wohnungen mit gesonderter
// … Versorgung …, ist deren Gesamtwohnfläche maßgeblich“. Gezählt werden die vermieteten Wohnungen mit
// Lieferung, mit ihrem Ausstoß, ihrer Fläche und ihren CO₂-Kosten.
export function perUnitClassification(list: readonly PerUnitFuel[]): { emissionsKg: number; areaM2: number; co2Cents: number } {
  const counted = list.filter((u) => u.rented && u.delivered)
  return {
    emissionsKg: counted.reduce((a, u) => a + u.emissionsKg, 0),
    areaM2: counted.reduce((a, u) => a + u.areaM2, 0),
    co2Cents: counted.reduce((a, u) => a + u.co2Cents, 0),
  }
}

// Wohnungen, deren CO₂-Kosten nicht in ihren Heizkosten aufgehen: C_u über A_u, oder CO₂-Kosten ohne
// Heizposition. Sie bekommen keinen Abzug; der Aufrufer meldet `co2.exceeds-heating`. Betrieb und Messung tragen
// keine CO₂-Kosten (#1623).
export function perUnitExceeding(list: readonly PerUnitFuel[]): string[] {
  return list.filter((u) => u.co2Cents > 0 && u.co2Cents > Math.max(0, Math.min(u.fuelCents, u.possibleCents))).map((u) => u.unitId)
}

// Der Abzug je Mietverhältnis (Entwurf 9.3): r_t = ‰/1000 · C_u · x_t / A_u, **ohne** Normierung auf
// die Mietverhältnisse der Wohnung. Was in A_u auf Leerstand, Eigennutzung oder Pauschale fällt, hat
// kein x_t und bleibt ohne Abzug beim Vermieter, wie bei der zentralen Anlage. Gerundet wird beim
// Aufrufer als eine Verteilung von R = round(Σ r) mit `distributeCents`.
// Seit Heizung PR 18 kann der Anteil je Wohnung verschieden sein: Die hälftige Teilung nach § 5a folgt den
// Rechnungen der Wohnung (§ 5 Abs. 1 Satz 2).
export function perUnitReliefs(permille: number | ((unitId: string) => number), list: readonly PerUnitFuel[]): { tenancyId: string; unitId: string; raw: number }[] {
  const exceeding = new Set(perUnitExceeding(list))
  const p = typeof permille === 'number' ? () => permille : permille
  return list
    .filter((u) => u.rented && u.fuelCents > 0 && !exceeding.has(u.unitId))
    .flatMap((u) => u.shares.map((s) => ({ tenancyId: s.tenancyId, unitId: u.unitId, raw: ((p(u.unitId) / 1000) * u.co2Cents * s.exact) / u.fuelCents })))
}

// Die Kennung der Abzugszeilen nach § 7 Abs. 5 CO2KostAufG (Netzentgelte und Biobrennstoff, Heizung PR 18) zu
// einem Topf: dieselbe Anlage und Heizperiode wie die CO₂-Abzugszeile, `gmodg:` statt `co2:`. Jede Stelle, die
// Abzugszeilen eines Topfs an ihrer Kennung erkennt, fragt beide (`reliefKeysOf`; Prüfung M5).
export const gmodgKeyOf = (reliefKey: string): string => reliefKey.replace(/^co2:/, 'gmodg:')
export const reliefKeysOf = (pot: { reliefKey: string }): string[] => [pot.reliefKey, gmodgKeyOf(pot.reliefKey)]
