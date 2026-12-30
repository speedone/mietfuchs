// Zufallsbestände für die Zweige der Abrechnung, die der unabhängige Rechner (dayByDay.ts) nicht deckt (#1340): eigene
// Heizkostenabrechnung nach der Heizkostenverordnung (zentrale Gasheizung und Wärmepumpe, Warmwasser nach jeder der
// drei Arten und ohne, zwei Anlagen, Kesseltausch), hälftige Teilung nach § 5a CO2KostAufG, Vorwegabzug für Gewerbe,
// abweichende Heizperiode mit Auszug zwischen Heizperiode und Abrechnungszeitraum, Kauf und Verkauf mit verbilligter
// Vermietung.
//
// **Form**: Jeder Erzeuger gibt den Bestand zurück, wie `snapshotFor` ihn nimmt (`TaxSource`), mit dem einen Objekt
// `TAX_STOCK_PROPERTY` und Zeiträumen von 2024 bis 2028. So gehen dieselben Bestände durch den Vergleich alt gegen neu
// (#1339), der Bestände dieser Form aus einem Startwert baut. `BRANCH_STOCKS` zählt die Erzeuger auf, `settleAll`
// rechnet jede Abrechnung eines Bestands (Objekt und getrennte Heizkostenabrechnung).
//
// Die eigene Heizkostenabrechnung geht von Beispiel A aus (selfHeating.ts), dessen Zahlen von Hand hergeleitet sind,
// und würfelt Flächen, Verbrauch, Beträge, Mieterwechsel und Leerstand darum herum.
import { computeSettlement, type AllocationTrace, type ComputedSettlement } from '../src/calc.ts'
import { frozenSettlementOf, heatingSnapshotFor, snapshotFor, type Snapshot } from '../src/snapshot.ts'
import { stampFrozen } from '../src/frozenStand.ts'
import { HEATING_CATEGORY } from '../../shared/heating.ts'
import { plantRules, settledSeparately } from '../../shared/heatingPeriod.ts'
import { CALENDAR_RULES, periodKey, periodsBetween } from '../../shared/period.ts'
import type { BillingPeriod, CostItem, FuelDelivery, HeatingPeriodData, HeatingPlant, Meter, PeriodRules, Reading, Tenancy, Unit } from '../../shared/types.ts'
import { makeRng, randomTaxStock, TAX_STOCK_PROPERTY, type TaxSource } from './taxStock.ts'
import { distributionStock } from './distributionStocks.ts'
import { meterGapEdge, meterGapStock } from './meterGapStock.ts'
import { selfDelivery, selfMeter, selfReading, selfRow, selfTenancy, selfUnit } from './selfHeating.ts'

export type BranchStock = TaxSource
const P = TAX_STOCK_PROPERTY

const iso = (ms: number): string => new Date(ms).toISOString().slice(0, 10)
const addDays = (day: string, n: number): string => iso(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000)
const dice = (seed: number, salt: number) => {
  const rnd = makeRng(seed * 7919 + salt)
  const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1))
  return { rnd, int, chance: (p: number): boolean => rnd() < p, some: <T>(list: readonly T[]): T => list[int(0, list.length - 1)] as T }
}
const property = (over: Record<string, unknown> = {}) => ({ id: P, kind: 'mfh' as const, cableBuiltBeforeDec2021: null, ...over })

// ---------- Eigene Heizkostenabrechnung ----------

// Die Anlage nach der Einrichtung (wie `setUpSelf`): eigene Abrechnung, verbundenes Warmwasser, Wärmezähler, Grundkosten
// nach Wohnfläche, Wechsel nach Gradtagen. `over` macht daraus Wärmepumpe, Anlage ohne Warmwasser, zweite Anlage.
export const selfPlant = (id: string, year: number, over: Partial<HeatingPlant> = {}): HeatingPlant => ({
  id, propertyId: P, name: id, energy: 'gas', supply: 'central', method: 'self', separateSettlement: null,
  devicesRemote: 'unknown', devicesInstalledAfter2021: 'unknown', newDevicesInstall: null, source: 'building', captureInstalledOn: null, capturedOnOct2024: null,
  warmRentAverageCents: null, changeSplit: 'degreeDays', periodStartMonth: null, periodChanges: [], separateSpans: [], units: null,
  nonResidential: false, restriction: 'none', districtEtsNew: false, secondPrepaymentCoversWater: false, endsOn: null, replacesPlantId: null, buildingWith: null, takesOverStock: null,
  hotWater: 'combined', capture: 'heatMeter', areaBasisHeat: 'area', heatPumpInstalledOn: null, heatGeneration: null, heatPumpMajority: null, operatingPowerHandling: null,
  contracting: false, heatDeliverySince: null, previousSupply: null, switchAnnouncedOn: null,
  gmodg43InstalledOn: null, emergencyInstall: null, emergencyPriorDuty: null, newBuildingFirstUse: null, buildingApplicationBefore20260513: null,
  selfSpans: [{ from: periodKey(`${year}-01`), until: null }],
  ...over,
})

export const SELF_HEATING_KINDS = ['Gas, Warmwasser gemessen', 'Gas, Warmwasser nach Menge', 'Gas, Warmwasser nach Fläche', 'Wärmepumpe ohne Warmwasser', 'zwei Anlagen', 'Kesseltausch'] as const
export type SelfHeatingKind = typeof SELF_HEATING_KINDS[number]

// Eine eigene Heizkostenabrechnung im Kalenderjahr: drei bis vier Wohnungen mit Wärme- und Warmwasserzählern, ein
// Mieterwechsel (mit Zwischenablesung oder ohne, dann § 9b Abs. 3 HeizkostenV), dazu Leerstand oder Eigennutzung.
export function selfHeatingStock(seed: number): { source: BranchStock, kind: SelfHeatingKind, year: number } {
  const { int, chance, some } = dice(seed, 1340)
  const kind = SELF_HEATING_KINDS[seed % SELF_HEATING_KINDS.length] as SelfHeatingKind
  const year = 2024 + (Math.floor(seed / SELF_HEATING_KINDS.length) % 5)
  const key = periodKey(`${year}-01`)
  const [start, end] = [`${year - 1}-12-31`, `${year}-12-31`]
  const water = kind !== 'Wärmepumpe ohne Warmwasser'
  const second = kind === 'zwei Anlagen'
  const swap = kind === 'Kesseltausch'
  const swapOn = `${year}-06-30`
  const ids = ['a', 'b', 'c', ...(chance(0.5) || second ? ['d'] : [])]
  const units: Unit[] = ids.map((id) => selfUnit(id, int(40, 120)))
  const change = iso(Date.UTC(year, int(1, 10), int(1, 28)))
  const gap = kind !== 'Kesseltausch' && chance(0.3) ? int(1, 40) : 0
  const tenancies: Tenancy[] = [
    selfTenancy('A', 'a', '2020-01-01', null),
    selfTenancy('C1', 'c', '2020-01-01', change),
    selfTenancy('C2', 'c', addDays(change, 1 + gap), null),
  ]
  // Wohnung b: vermietet, selbstgenutzt oder mit Pauschale; Wohnung d: vermietet oder leer.
  const b = units[1]
  const bKind = int(0, 3)
  if (b && bKind === 0) { b.participates = false; b.selfUsed = true; b.selfPersons = 2 } else tenancies.push({ ...selfTenancy('B', 'b', '2020-01-01', null), ...(bKind === 1 ? { heatingModel: 'flatRate' as const } : {}) })
  if (ids.includes('d') && chance(0.7)) tenancies.push(selfTenancy('D', 'd', chance(0.5) || swap ? '2020-01-01' : iso(Date.UTC(year, int(0, 10), 1)), null))
  for (const t of tenancies) { t.prepayments = [{ from: '2020-01', monthlyCents: int(5000, 20000) }]; t.baseRents = [{ from: '2020-01', monthlyCents: int(30000, 90000) }]; if (chance(0.3)) t.heatingPrepayments = [{ from: '2020-01', monthlyCents: int(3000, 12000) }] }

  // Welche Anlage welche Wohnung versorgt: bei zwei Anlagen a und b die erste, c und d die zweite.
  const plantOfUnit = (unitId: string): string => (second && (unitId === 'c' || unitId === 'd') ? 'hp2' : 'hp')
  const plantIds = second ? ['hp', 'hp2'] : ['hp']
  const meters: Meter[] = []
  const readings: Reading[] = []
  // Beim Kesseltausch immer mit Zwischenablesung: Sonst läge die Ablesung zum Tausch als einzige nahe am Wechsel, und
  // der Kern fragt, ob sie gelten soll.
  const interim = swap || chance(0.6)
  const heatOf = new Map<string, number>()
  const waterOf = new Map<string, number>()
  for (const id of ids) {
    const marks = [start, ...(id === 'c' && interim ? [change] : []), ...(swap ? [swapOn] : []), end].filter((d, k, all) => all.indexOf(d) === k).sort()
    const add = (meterId: string, perStep: () => number, sum: Map<string, number>): void => {
      let value = int(0, 2000)
      for (const d of marks) { readings.push(selfReading(meterId, d, value)); if (d !== end) { const used = perStep(); value += used; sum.set(plantOfUnit(id), (sum.get(plantOfUnit(id)) ?? 0) + used) } }
    }
    meters.push(selfMeter(`wz-${id}`, id, `Wärme ${id.toUpperCase()}`, 'waerme'))
    add(`wz-${id}`, () => int(1500, 9000), heatOf)
    if (water) { meters.push(selfMeter(`xw-${id}`, id, `Warmwasser ${id.toUpperCase()}`, 'warmwasser')); add(`xw-${id}`, () => int(5, 40), waterOf) }
  }
  const plants: HeatingPlant[] = []
  const rows: HeatingPeriodData[] = []
  const deliveries: FuelDelivery[] = []
  const costItems: CostItem[] = []
  const item = (id: string, plantId: string, description: string, amountCents: number, over: Partial<CostItem>): void => {
    costItems.push({ id, propertyId: P, period: key, category: HEATING_CATEGORY, description, amountCents, key: 'heatingSystem', heatingPlantId: plantId, ...over })
  }
  for (const plantId of plantIds) {
    const heatPump = kind === 'Wärmepumpe ohne Warmwasser'
    plants.push(selfPlant(plantId, year, {
      name: plantId === 'hp' ? 'Heizung Vorderhaus' : 'Heizung Hinterhaus',
      ...(second ? { units: ids.filter((id) => plantOfUnit(id) === plantId).map((unitId) => ({ unitId, heatedAreaM2: null, volumeM3: null })) } : {}),
      // Eine Formel für den Warmwasseranteil ist nur zulässig, wenn die Anlage die Wärme allein erzeugt und die Wärme am
      // Speicher nicht messbar ist (§ 9 Abs. 2 HeizkostenV).
      ...(kind === 'Gas, Warmwasser nach Menge' || kind === 'Gas, Warmwasser nach Fläche' ? { heatGeneration: 'single' as const } : {}),
      ...(heatPump ? { energy: 'heatPump' as const, hotWater: 'none' as const, capturedOnOct2024: true, selfSpans: [{ from: key, until: null, hotWater: 'none' as const }] } : {}),
    }))
    const dhwMethod = kind === 'Gas, Warmwasser nach Menge' ? 'volumeFormula' as const : kind === 'Gas, Warmwasser nach Fläche' ? 'areaFormula' as const : 'heatMeter' as const
    const dhwKwh = int(3000, 9000)
    rows.push(selfRow({
      id: `${plantId}-${year}`, heatConsumptionPct: some([50, 60, 70]), waterConsumptionPct: some([50, 60, 70]),
      ...(water ? { dhwMethod, ...(dhwMethod !== 'heatMeter' ? { dhwUnmeasurable: true } : {}), ...(dhwMethod === 'volumeFormula' ? { dhwVolumeM3: waterOf.get(plantId) ?? 0, dhwTempC: 60 } : {}) } : { dhwMethod: null }),
    }, year, plantId))
    if (water && dhwMethod === 'heatMeter') {
      meters.push(selfMeter(`ww-${plantId}`, null, 'Wärmezähler Warmwasserspeicher', 'waerme', { heatingPlantId: plantId, heatingRole: 'dhwHeat' }))
      readings.push(selfReading(`ww-${plantId}`, start, 0), ...(swap ? [selfReading(`ww-${plantId}`, swapOn, Math.round(dhwKwh / 2))] : []), selfReading(`ww-${plantId}`, end, swap ? Math.round(dhwKwh / 2) : dhwKwh))
    }
    const target = water ? 'both' as const : 'heating' as const
    const energyKwh = Math.round(((heatOf.get(plantId) ?? 0) + (water ? dhwKwh : 0)) * 1.2)
    if (heatPump) item(`strom-wp-${plantId}`, plantId, 'Strom der Wärmepumpe', int(100000, 400000), { heatingPart: 'operating', heatingTarget: target })
    else {
      deliveries.push(selfDelivery({ id: `d-${plantId}`, plantId, energyKwh, gasBasis: chance(0.5) ? 'hs' : 'hi', emissionsKg: Math.round(energyKwh * 0.1814 * 10) / 10, co2CostCents: Math.round(energyKwh * 0.9977) }, year))
      item(`gas-${plantId}`, plantId, 'Erdgas', int(200000, 800000), { heatingPart: 'fuel', heatingTarget: target, fuelDeliveryId: `d-${plantId}` })
    }
    item(`strom-${plantId}`, plantId, 'Betriebsstrom', int(5000, 30000), { heatingPart: 'operating', heatingTarget: target })
    item(`wartung-${plantId}`, plantId, 'Wartung', int(8000, 40000), { heatingPart: 'operating', heatingTarget: target, ...(chance(0.4) ? { labor35aCents: 5000 } : {}) })
    item(`wz-${plantId}`, plantId, 'Miete Wärmezähler', int(5000, 20000), { heatingPart: 'metering', heatingTarget: 'heating' })
    if (water) item(`wwz-${plantId}`, plantId, 'Miete Warmwasserzähler', int(3000, 12000), { heatingPart: 'metering', heatingTarget: 'water' })
  }
  if (swap) {
    // Kesseltausch zum 30.06.: Die alte Anlage endet, die neue löst sie ab und rechnet in derselben Linie weiter.
    const old = plants[0]
    if (old) { old.endsOn = swapOn; old.name = 'Alter Kessel' }
    plants.push(selfPlant('hp-neu', year, { name: 'Neuer Kessel', replacesPlantId: 'hp', selfSpans: [{ from: key, until: null }] }))
    deliveries.push(selfDelivery({ id: 'd-neu', plantId: 'hp-neu', invoiceFrom: `${year}-07-01`, energyKwh: 20000, emissionsKg: 3628, co2CostCents: 19954 }, year))
    const first = deliveries[0]
    if (first) first.invoiceTo = swapOn
    rows.push(selfRow({ id: `hp-neu-${year}`, heatConsumptionPct: rows[0]?.heatConsumptionPct ?? 70, waterConsumptionPct: rows[0]?.waterConsumptionPct ?? 70 }, year, 'hp-neu'))
    meters.push(selfMeter('ww-hp-neu', null, 'Wärmezähler Warmwasserspeicher neu', 'waerme', { heatingPlantId: 'hp-neu', heatingRole: 'dhwHeat' }))
    readings.push(selfReading('ww-hp-neu', swapOn, 0), selfReading('ww-hp-neu', end, int(1500, 4500)))
    item('gas-neu', 'hp-neu', 'Erdgas neuer Kessel', int(100000, 400000), { heatingPart: 'fuel', heatingTarget: 'both', fuelDeliveryId: 'd-neu' })
  }
  // Kalte Positionen daneben, damit die Abrechnung des Objekts nicht nur aus der Heizung besteht.
  costItems.push({ id: 'grundsteuer', propertyId: P, period: key, category: 'Grundsteuer', description: 'Grundsteuer', amountCents: int(30000, 90000), key: 'area' })
  costItems.push({ id: 'muell', propertyId: P, period: key, category: 'Müllbeseitigung', description: 'Müll', amountCents: int(20000, 60000), key: 'persons' })
  const source: BranchStock = {
    properties: [property()], units, tenancies, costItems, meters, readings, payments: [], closedSettlements: [],
    heatingPlants: plants, heatingPeriodRows: rows, fuelDeliveries: deliveries, heatingServiceValues: [],
  }
  return { source, kind, year }
}

// ---------- Hälftige Teilung nach § 5a CO2KostAufG ----------

// Drei Wohnungen an einer Gasheizung, die nach § 43 Abs. 1 GModG eingebaut wurde, im Rhythmus Mai bis April: Die Kosten
// der Mehrbelastung werden hälftig geteilt (docs/heizung.md, „Hälftige Teilung nach § 5a CO2KostAufG“, #215). Ausgang
// ist der Bestand der Tests dazu (halfSplitSnapshot.ts, Beispiel B1 des Entwurfs), mit gewürfelten Flächen, Beträgen,
// Einbautag und einem Mieterwechsel.
export function halfSplitStock(seed: number): { source: BranchStock } {
  const { int, chance } = dice(seed, 215)
  const MAY: PeriodRules = { startMonth: 5, changes: [] }
  const tenant = (id: string, unitId: string, start: string, end: string | null): Tenancy => ({
    ...selfTenancy(id, unitId, start, end), prepayments: [{ from: '2020-01', monthlyCents: int(8000, 30000) }], baseRents: [{ from: '2020-01', monthlyCents: int(40000, 120000) }],
  })
  const change = iso(Date.UTC(2027, int(5, 14), int(1, 28)))
  const tenancies = [tenant('ta', 'a', '2020-01-01', null), tenant('tb', 'b', '2020-01-01', null), ...(chance(0.5) ? [tenant('tc', 'c', '2020-01-01', null)] : [tenant('tc1', 'c', '2020-01-01', change), tenant('tc2', 'c', addDays(change, 1 + (chance(0.5) ? int(1, 30) : 0)), null)])]
  const costItems: CostItem[] = []
  const deliveries: FuelDelivery[] = []
  for (const year of [2026, 2027, 2028]) {
    const key = periodKey(`${year}-05`)
    const kg = int(15000, 40000)
    deliveries.push({
      ...selfDelivery({ id: `d${year}`, plantId: 'hp', label: `Gas ${year}/${year + 1}`, invoiceDate: null, invoiceFrom: `${year}-05-01`, invoiceTo: `${year + 1}-04-30`, energyKwh: null, emissionsKg: kg, co2CostCents: Math.round(kg * (year === 2026 ? 7.4 : 3.21)), fixedCents: null,
        // Netzentgelte und Pflichtanteil an Biobrennstoff: Ohne sie lässt sich die Hälfte des Vermieters nicht abziehen.
        gridFeeCents: int(20000, 60000), bioCostCents: int(5000, 20000) }, year),
    })
    costItems.push({ id: `gas${year}`, propertyId: P, period: key, category: HEATING_CATEGORY, description: 'Gas', amountCents: int(500000, 1200000), key: chance(0.7) ? 'area' : 'units', heatingPlantId: 'hp', heatingPart: 'fuel', fuelDeliveryId: `d${year}` })
    costItems.push({ id: `gs${year}`, propertyId: P, period: key, category: 'Grundsteuer', description: 'Grundsteuer', amountCents: int(30000, 90000), key: 'area' })
  }
  const plant = { ...selfPlant('hp', 2026, { name: 'Gas', method: 'manual', selfSpans: [], gmodg43InstalledOn: `${chance(0.7) ? 2027 : 2026}-0${int(1, 9)}-01` }) }
  return {
    source: {
      properties: [property({ tightMarket: null, periodRules: MAY })],
      units: [selfUnit('a', int(150, 300)), selfUnit('b', int(100, 200)), selfUnit('c', int(60, 140))],
      tenancies, costItems, meters: [], readings: [], payments: [], closedSettlements: [], heatingPlants: [plant], fuelDeliveries: deliveries,
    },
  }
}

// ---------- Vorwegabzug für Gewerbe ----------

// Ein Haus mit ein bis zwei Gewerbeeinheiten und zwei bis drei Wohnungen im Kalenderjahr (#1015): Positionen nach
// Fläche, Einheiten und Personen mit einem Vorwegabzug als fester Betrag oder Prozentsatz, daneben dieselben Schlüssel
// ohne. Dazu ein Mieterwechsel im Gewerbe, Leerstand, eine Eigennutzung und eine Einheit, die erst im Jahr Gewerbe wird.
export function commercialStock(seed: number): { source: BranchStock, year: number } {
  const { int, chance, some } = dice(seed, 1015)
  const year = 2024 + (seed % 5)
  const key = periodKey(`${year}-01`)
  const day = (): string => iso(Date.UTC(year, int(0, 11), int(1, 28)))
  const units: Unit[] = []
  const tenancies: Tenancy[] = []
  const tenant = (unitId: string, start: string, end: string | null, persons: number): void => {
    tenancies.push({ ...selfTenancy(`t${tenancies.length}`, unitId, start, end), persons, personHistory: [{ from: start, persons }], prepayments: [{ from: '2020-01', monthlyCents: int(5000, 30000) }], baseRents: [{ from: '2020-01', monthlyCents: int(40000, 200000) }] })
  }
  const shops = int(1, 2)
  for (let i = 0; i < shops; i++) {
    const id = `g${i}`
    // Die zweite Gewerbeeinheit wird manchmal erst im Jahr zum Gewerbe (Umbau einer Wohnung).
    const converted = i === 1 && chance(0.4)
    units.push(selfUnit(id, int(40, 200), converted ? { kind: 'wohnung', kindChanges: [{ from: day(), kind: 'gewerbe' }] } : { kind: 'gewerbe' }))
    const r = int(0, 3)
    if (r === 0) tenant(id, '2020-01-01', null, 0)
    else if (r === 1) { const e = day(); tenant(id, '2020-01-01', e, 0); tenant(id, addDays(e, int(1, 60)), null, 0) } else if (r === 2) tenant(id, day(), null, 0)
  }
  const flats = int(2, 3)
  for (let i = 0; i < flats; i++) {
    const id = `w${i}`
    const self = i === 2 && chance(0.5)
    units.push(selfUnit(id, int(40, 110), { kind: 'wohnung', ...(self ? { participates: false, selfUsed: true, selfPersons: 2 } : {}) }))
    if (!self) { const moves = i > 0 && chance(0.4); tenant(id, '2020-01-01', moves ? day() : null, int(1, 4)) }
  }
  const costItems: CostItem[] = []
  const share = (amountCents: number) => (chance(0.5) ? { mode: 'percent' as const, basisPoints: some([1000, 2500, 3333, 5000]) } : { mode: 'amount' as const, amountCents: int(1, Math.max(1, Math.floor(amountCents * 0.8))) })
  for (const [id, category, costKey] of [['muell', 'Müllbeseitigung', 'persons'], ['wasser', 'Wasser/Abwasser', 'persons'], ['grundsteuer', 'Grundsteuer', 'area'], ['versicherung', 'Sach- und Haftpflichtversicherung', 'area'], ['hauswart', 'Hauswart', 'units'], ['strassenreinigung', 'Straßenreinigung', 'units']] as const) {
    const amountCents = int(20000, 400000)
    costItems.push({ id, propertyId: P, period: key, category, description: id, amountCents, key: costKey, ...(chance(0.75) ? { commercialShare: share(amountCents) } : {}), ...(chance(0.2) ? { labor35aCents: Math.floor(amountCents / 3) } : {}) })
  }
  // Ein Abzug des Betriebsstroms beim Allgemeinstrom ohne eigene Angabe: Er folgt dem Vorwegabzug seiner Stromrechnung
  // im selben Verhältnis (docs/funktionsweise.md, „Vorwegabzug für Gewerbe“).
  const power = int(30000, 200000)
  costItems.push({ id: 'strom', propertyId: P, period: key, category: 'Beleuchtung/Allgemeinstrom', description: 'Hausstrom', amountCents: power, key: 'area', commercialShare: share(power) })
  costItems.push({ id: 'strom-abzug', propertyId: P, period: key, category: 'Beleuchtung/Allgemeinstrom', description: 'Abzug Betriebsstrom', amountCents: -int(1000, Math.floor(power / 4)), key: 'area', operatingPower: 'deduction', operatingPowerGeneralId: 'strom' })
  return { source: { properties: [property()], units, tenancies, costItems, meters: [], readings: [], payments: [], closedSettlements: [] }, year }
}

// Vorwegabzug mit Umbau und Zeit außerhalb (#1422), mit und ohne eigene Wohnung, deren Personenzahl fehlen kann (#1424). „umbau“ wird im
// Jahr zum Laden oder zur Wohnung; „umbau“, die Wohnung „a“ oder beide verlassen im Jahr die Abrechnung; „bleibt“ (Wohnung oder Laden,
// vermietet oder leer) und „eigen“ kommen dazu. Je eine Position nach Fläche, Einheiten und Personen mit Vorwegabzug, eine nach
// Personen ohne. Bei jedem dritten Startwert hat jeder Mieter 0 Personen: Dann ist nach Personen nichts verteilt. Die Gegenprobe
// mit wilderen Beständen (Überschneidungen, mehrere Wechsel je Einheit) steht in vorwegabzug-umbau-tage.test.ts.
export function conversionBranch(seed: number): { source: BranchStock, year: number } {
  const { int, chance, some } = dice(seed, 1422)
  const year = 2024 + (seed % 5)
  const month = (from: number, to: number): string => `${year}-${String(int(from, to)).padStart(2, '0')}-01`
  const kinds = some([['wohnung', 'gewerbe'], ['gewerbe', 'wohnung']] as const)
  // Jeder vierte Startwert: nur ein Umbau, daneben eine leere Wohnung und die eigene ohne Personenzahl (zum Teil erst im Lauf des
  // Jahres selbst genutzt), im Kaufjahr mit verbilligter Vermietung (Besitzzeit, `keyUsageOf`).
  const own = seed % 4 === 1
  const drawn = some(['umbau', 'a', 'beide'] as const)
  const leaves = own ? 'niemand' : drawn
  const away = month(3, 11)
  const gone = (id: 'umbau' | 'a') => (leaves === id || leaves === 'beide' ? { usageChanges: [{ from: away, usage: 'ausgenommen' as const }] } : {})
  const units = [selfUnit('a', int(40, 90), { kind: 'wohnung', ...gone('a'), ...(own ? { localRents: [{ from: `${year - 4}-01`, monthlyCents: 200000, source: 'Mietspiegel', sourceDate: `${year - 1}-01-01` }] } : {}) }), selfUnit('umbau', int(40, 90), { kind: kinds[0], kindChanges: [{ from: month(2, 10), kind: kinds[1] }], ...gone('umbau') })]
  const persons = (): number => (seed % 3 === 0 ? 0 : int(1, 3))
  const tenant = (unitId: string): Tenancy => ({ ...selfTenancy(`t-${unitId}`, unitId, '2020-01-01', null), persons: persons(), personHistory: [], baseRents: [{ from: '2020-01', monthlyCents: int(400, 900) * 100 }] })
  const tenancies = [tenant('a'), tenant('umbau')]
  if (own) {
    units.push(selfUnit('bleibt', int(40, 90), { kind: 'wohnung' }))
    units.push(selfUnit('eigen', int(40, 90), { kind: 'wohnung', ...(seed % 8 === 1 ? { usageChanges: [{ from: month(2, 11), usage: 'eigen' as const }] } : { participates: false, selfUsed: true }) }))
  } else {
    if (chance(0.6)) { units.push(selfUnit('bleibt', int(40, 90), { kind: some(['wohnung', 'gewerbe']) })); if (chance(0.6)) tenancies.push(tenant('bleibt')) }
    if (chance(0.6)) units.push(selfUnit('eigen', int(40, 90), { kind: 'wohnung', participates: false, selfUsed: true, ...(chance(0.5) ? {} : { selfPersons: int(1, 3) }) }))
  }
  const item = (id: string, key: CostItem['key'], share: boolean): CostItem => {
    const amountCents = int(300, 2000) * 100
    return { id, propertyId: P, period: periodKey(`${year}-01`), category: 'Müllbeseitigung', description: id, amountCents, key, ...(share ? { commercialShare: { mode: 'percent' as const, basisPoints: some([2500, 4000, 5000]) } } : {}) }
  }
  const costItems = [item('flaeche', 'area', true), item('einheiten', 'units', true), item('personen', 'persons', true), item('personen-ohne-abzug', 'persons', false)]
  return { source: { properties: [property(own && chance(0.7) ? { ownershipTransferOn: month(2, 10) } : {})], units, tenancies, costItems, meters: [], readings: [], payments: [], closedSettlements: [] }, year }
}

// Fehlende Angaben des Vermieters zu seiner eigenen Wohnung, ohne Zeit außerhalb der Abrechnung. Je Startwert eine Lage:
//   - Vorwegabzug mit Umbau nach Personen und Geräten; an den Tagen vor dem Umbau trägt auf der Wohnseite niemand etwas (#1447);
//   - Rest des Hauptzählers, im Zähler der zweiten eigenen Wohnung fehlt der Anfang des Jahres (#1448);
//   - Zähler nach Personen auf Zimmer geteilt, das eigene Zimmer ohne Personenzahl neben einem leeren (#1450), zum Teil im Kaufjahr
//     mit verbilligter Vermietung (`keyUsageOf`) oder ganz ohne Mieter mit Personen.
export function ownDetailsStock(seed: number): { source: BranchStock, year: number } {
  const { int, chance, some } = dice(seed, 1450)
  const year = 2024 + (seed % 5)
  const kind = (['umbau', 'hauptzaehler', 'zimmer'] as const)[seed % 3]
  const date = (m: number, d = 1): string => `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  const tenant = (unitId: string, persons: number): Tenancy => ({ ...selfTenancy(`t-${unitId}`, unitId, '2020-01-01', null), persons, personHistory: [], baseRents: [{ from: '2020-01', monthlyCents: int(400, 900) * 100 }] })
  const item = (id: string, key: CostItem['key'], over: Partial<CostItem>): CostItem => ({ id, propertyId: P, period: periodKey(`${year}-01`), category: 'Wasser/Abwasser', description: id, amountCents: int(300, 2000) * 100, key, ...over })
  const meter = (id: string, unitId: string | null) => ({ id, propertyId: P, unitId, type: 'kaltwasser' as const, name: id, unit: 'm³' })
  const read = (meterId: string, from: string, value: number) => [{ id: `${meterId}-a`, meterId, date: from, value: 0 }, { id: `${meterId}-b`, meterId, date: date(12, 31), value }]
  const own = { participates: false, selfUsed: true }
  const base = { meters: [], readings: [], payments: [], closedSettlements: [] }
  if (kind === 'umbau') {
    const units = [selfUnit('eigen', int(40, 90), { kind: 'wohnung', ...own }), selfUnit('laden', int(40, 90), { kind: 'gewerbe', kindChanges: [{ from: some([date(int(2, 11)), date(12, 31)]), kind: 'wohnung' }] })]
    const share = { category: 'Müllbeseitigung', commercialShare: { mode: 'percent' as const, basisPoints: some([2500, 4000, 5000]) } }
    const equipment = [{ id: 'g-laden', propertyId: P, unitId: 'laden', kind: 'smokeAlarm', label: 'Rauchwarnmelder', quantity: int(1, 3), ownership: 'owned', responsible: 'landlord', tenantReimbursed: false, installedOn: '2015-01-01', removedOn: null }]
    return { source: { ...base, properties: [property()], units, tenancies: [tenant('laden', int(1, 3))], costItems: [item('personen', 'persons', share), item('geraete', 'devices', { ...share, deviceKind: 'smokeAlarm' })], equipment } as BranchStock, year }
  }
  if (kind === 'hauptzaehler') {
    const units = [selfUnit('m', int(40, 90)), selfUnit('eigen', int(40, 90), { ...own, selfPersons: 2 }), selfUnit('eigen2', int(40, 90), { ...own, selfPersons: 1 })]
    return { source: { ...base, properties: [property()], units, tenancies: [tenant('m', int(1, 3))],
      // Bei jedem zweiten dazu Einzelbeträge, für die eigenen Wohnungen ohne Betrag (#1493)
      costItems: [item('wasser', 'meter', { meterType: 'kaltwasser' }), ...(seed % 2 === 0 ? [{ ...item('betraege', 'amounts', { tenancyAmounts: { 't-m': 10000 } }), amountCents: 60000 }] : [])],
      meters: [meter('haupt', null), meter('z-m', 'm'), meter('z-eigen2', 'eigen2')],
      readings: [...read('haupt', `${year - 1}-12-31`, int(200, 400)), ...read('z-m', `${year - 1}-12-31`, int(20, 80)), ...read('z-eigen2', date(int(2, 9)), int(10, 60))] } as BranchStock, year }
  }
  const rents = { localRents: [{ from: `${year - 4}-01`, monthlyCents: 200000, source: 'Mietspiegel', sourceDate: `${year - 1}-01-01` }] }
  const third = chance(0.5)
  const units = [selfUnit('m', int(40, 90), rents), selfUnit('w', 60, { participates: false }), selfUnit('z-leer', 20, { parentUnitId: 'w' }), selfUnit('z-eigen', 20, { parentUnitId: 'w', ...(chance(0.7) ? own : { usageChanges: [{ from: date(int(2, 11)), usage: 'eigen' as const }] }) }),
    ...(third ? [selfUnit('z-m', 20, { parentUnitId: 'w' })] : [])]
  return { source: { ...base, properties: [property(chance(0.5) ? { ownershipTransferOn: date(int(2, 10)) } : {})], units, tenancies: [tenant('m', int(1, 3)), ...(third ? [tenant('z-m', int(0, 2))] : [])],
    costItems: [item('wasser', 'meter', { meterType: 'kaltwasser', roomSplit: 'persons' })], meters: [meter('z1', 'm'), meter('z2', 'w')],
    readings: [...read('z1', `${year - 1}-12-31`, int(20, 80)), ...read('z2', `${year - 1}-12-31`, int(20, 80))] } as BranchStock, year }
}

// Derselbe Bestand im Kauf- oder Verkaufsjahr mit verbilligter Vermietung (#1418): Die Besitzzeit misst jede Gruppe mit ihren Tagen.
// Bei jedem zweiten wird eine weitere Einheit im Jahr umgebaut, und bei jedem dritten davon liegt eine Wohnung zeitweise außerhalb
// (ohne Umbau verteilt die Abrechnung dann je Abschnitt; das rechnet dayByDay.ts beim Vorwegabzug nicht).
export function ownershipCommercialStock(seed: number): { source: BranchStock, year: number, bought: string | null, sold: string | null } {
  const { source, year } = commercialStock(seed)
  const { int, chance } = dice(seed, 1418)
  const day = (lo: number, hi: number): string => `${year}-${String(int(lo, hi)).padStart(2, '0')}-${chance(0.4) ? '01' : String(int(8, 28)).padStart(2, '0')}`
  const bought = seed % 3 !== 1 ? day(1, 6) : null
  const sold = seed % 3 !== 0 ? day(7, 12) : null
  const units = source.units.map((u) => ({ ...u, localRents: [{ from: '2000-01', monthlyCents: int(300000, 900000), source: 'Mietspiegel', sourceDate: '2024-01-01' }],
    ...(u.id === 'w1' && seed % 2 === 0 ? { kindChanges: [{ from: day(2, 11), kind: 'gewerbe' as const }] } : {}),
    ...(u.id === 'w0' && seed % 2 === 0 && int(0, 2) === 0 ? { usageChanges: [{ from: day(2, 11), usage: 'ausgenommen' as const }] } : {}) }))
  const properties = (source.properties ?? []).map((p) => ({ ...p, ...(bought ? { ownershipTransferOn: bought } : {}), ...(sold ? { archivedOn: sold, archiveReason: 'verkauft' as const } : {}) }))
  return { source: { ...source, properties, units }, year, bought, sold }
}

// Rest des Hauptzählers mit gewähltem Schlüssel und Zwischenzählern im Kauf- oder Verkaufsjahr (#1418): jede Einheit mit Zähler,
// Ablesungen an ein bis drei Tagen im Jahr, zwischen denen der Rest stark schwankt. Mieterwechsel, Leerstand, Eigennutzung und
// Zeit außerhalb; jede Position mit einem anderen Schlüssel für den Rest.
export function ownershipRestStock(seed: number): { source: BranchStock, year: number, bought: string | null, sold: string | null } {
  const { int, chance, some, rnd } = dice(seed, 14180)
  rnd(); rnd()
  const year = 2024 + (seed % 5)
  const day = (lo: number, hi: number): string => `${year}-${String(int(lo, hi)).padStart(2, '0')}-${chance(0.4) ? '01' : String(int(8, 28)).padStart(2, '0')}`
  const bought = seed % 3 !== 1 ? day(1, 6) : null
  const sold = seed % 3 !== 0 ? day(7, 12) : null
  const units: Unit[] = []
  const tenancies: Tenancy[] = []
  const tenant = (unitId: string, start: string, end: string | null): void => {
    tenancies.push({ ...selfTenancy(`t${tenancies.length}`, unitId, start, end), personHistory: [{ from: start, persons: int(1, 4) }], prepayments: [{ from: '2020-01', monthlyCents: int(5000, 30000) }], baseRents: [{ from: '2020-01', monthlyCents: int(5000, 60000) }] })
  }
  const count = int(2, 4)
  for (let i = 0; i < count; i++) {
    const id = `w${i}`
    const change = i > 0 && chance(0.4) ? [{ from: day(2, 11), usage: some(['ausgenommen', 'eigen'] as const) }] : []
    units.push(selfUnit(id, int(30, 120), { selfPersons: 2, usageChanges: change, localRents: [{ from: '2000-01', monthlyCents: int(150000, 600000), source: 'Mietspiegel', sourceDate: '2024-01-01' }] }))
    const out = i > 0 && chance(0.4) ? day(2, 10) : null
    tenant(id, '2020-01-01', out)
    // Nicht bei einem Nutzungswechsel: Wer nur außerhalb der Abrechnung wohnt, hat keinen Anteil, und die Steuer kürzt nach Fläche.
    if (out !== null && change.length === 0 && chance(0.5)) tenant(id, addDays(out, int(1, 60)), null)
  }
  const ids = units.map((u) => u.id)
  const dates = [...new Set(Array.from({ length: int(1, 3) }, () => day(2, 11)))].sort()
  const stops = [`${year - 1}-12-31`, ...dates, `${year}-12-31`]
  const meters: BranchStock['meters'][number][] = []
  const readings: BranchStock['readings'][number][] = []
  const all = stops.slice(1).map(() => 0)
  const measure = (id: string, unitId: string | null, uses: number[], over: Record<string, unknown> = {}): void => {
    meters.push({ id, propertyId: P, unitId, type: 'kaltwasser', name: id, unit: 'm³', ...over } as BranchStock['meters'][number])
    stops.forEach((date, i) => readings.push({ id: `${id}-${date}`, meterId: id, date, value: uses.slice(0, i).reduce((a, x) => a + x, 0) } as BranchStock['readings'][number]))
  }
  const random = (max: number): number[] => all.map(() => (chance(0.2) ? 0 : int(1, max)))
  const counted = (id: string, unitId: string | null, max: number, over: Record<string, unknown> = {}): void => { const uses = random(max); uses.forEach((x, i) => { all[i] = (all[i] ?? 0) + x }); measure(id, unitId, uses, over) }
  for (const id of ids) counted(`z-${id}`, id, 60)
  for (const id of ['s0', 's1']) counted(id, null, 40, { scope: 'common' })
  measure('z-haupt', null, all.map((x) => x + (chance(0.3) ? 0 : int(1, 80))))
  const subset = (): string[] => { const own = ids.filter(() => chance(0.6)); return own.length > 0 ? own : [ids[0] ?? ''] }
  const target = () => some(['landlord', 'selfUse', 'excluded', { key: 'direct', unitIds: ['w0'] }, { key: 'area', unitIds: subset() }, { key: 'persons', unitIds: ['w0', ...ids.slice(1).filter(() => chance(0.5))] }, { key: 'units', unitIds: subset() }] as const)
  const costItems = (['meter', 'area', 'persons', 'units', 'landlord'] as const).map((key) => ({
    id: `rest-${key}`, propertyId: P, period: periodKey(`${year}-01`), category: 'Wasser/Abwasser', description: `Wasser, Rest ${key}`, amountCents: int(20000, 400000), key: 'meter', meterType: 'kaltwasser',
    meterRest: { referenceMeterId: null, behindMeterIds: null, key, unitIds: key !== 'meter' && key !== 'landlord' && chance(0.3) ? ids.slice(0, int(1, ids.length)) : null, subMeters: ['s0', 's1'].map((meterId) => ({ meterId, target: target() })) },
  })) as unknown as CostItem[]
  const properties = [property({ ...(bought ? { ownershipTransferOn: bought } : {}), ...(sold ? { archivedOn: sold, archiveReason: 'verkauft' as const } : {}) })]
  return { source: { properties, units, tenancies, costItems, meters, readings, payments: [], closedSettlements: [] }, year, bought, sold }
}

// Verbilligte Wohnungen, die nur einen Teil des Jahres oder gar nicht zur Abrechnung gehören (#1423, #1442, #1452, #1454): austretend, eintretend
// oder zwischendurch außerhalb, mit und ohne Vorauszahlung und direkt gezahlte Beträge, manchmal ohne Ablesung (#1451) und manchmal mit
// einer ortsüblichen Miete, bei der auch die höchsten Umlagen die Grenze nicht erreichen.
export function cheapOutsideStock(seed: number): { source: BranchStock, year: number } {
  const { int, chance, some, rnd } = dice(seed, 14230)
  rnd(); rnd()
  const year = 2024 + (seed % 4)
  const day = (lo: number, hi: number): string => `${year}-${String(int(lo, hi)).padStart(2, '0')}-${chance(0.4) ? '01' : String(int(2, 28)).padStart(2, '0')}`
  const units: Unit[] = []
  const tenancies: Tenancy[] = []
  const meters: BranchStock['meters'][number][] = []
  const readings: BranchStock['readings'][number][] = []
  const count = int(2, 4)
  for (let i = 0; i < count; i++) {
    const id = `w${i}`
    const change = chance(0.3) ? day(12, 12) : day(2, 11)
    // Die letzte Wohnung gehört das ganze Jahr zur Abrechnung; ein Haus ohne jede Wohnung darin ist eine andere Lage (#1421).
    const [participates, usageChanges] = i === count - 1 || (i > 0 && chance(0.6)) ? [true, []] as const
      : some([[true, [{ from: change, usage: 'ausgenommen' as const }]], [false, [{ from: change, usage: 'vermietet' as const }]], [false, []],
        [true, [{ from: `${year}-04-01`, usage: 'ausgenommen' as const }, { from: day(6, 11), usage: 'vermietet' as const }]]] as const)
    const local = int(60000, 200000)
    units.push(selfUnit(id, int(30, 120), { participates, usageChanges: [...usageChanges], localRents: [{ from: '2000-01', monthlyCents: local, source: 'Mietspiegel', sourceDate: '2024-01-01' }] }))
    const charge = some([0, 0, int(2000, 12000)])
    tenancies.push({ ...selfTenancy(`t${i}`, id, '2020-01-01', null), personHistory: [{ from: '2020-01-01', persons: int(1, 4) }], heatingPrepayments: [],
      prepayments: [{ from: '2020-01', monthlyCents: charge }], baseRents: [{ from: '2020-01', monthlyCents: Math.round(local * (int(5, 60) / 100)) }],
      ...(chance(0.2) ? { directCharges: [{ from: `${year}-01`, monthlyCents: int(0, 5000) }] } : {}) } as Tenancy)
    if (i === 0 && chance(0.3)) continue
    meters.push({ id: `z-${id}`, propertyId: P, unitId: id, type: 'kaltwasser', name: `z-${id}`, unit: 'm³' } as BranchStock['meters'][number])
    const stops = [`${year - 1}-12-31`, ...(chance(0.5) ? [addDays(change, -1)] : []), `${year}-12-31`]
    let value = 0
    for (const date of stops) { readings.push({ id: `z-${id}-${date}`, meterId: `z-${id}`, date, value } as BranchStock['readings'][number]); value += int(5, 60) }
  }
  const costItems = ([['grundsteuer', 'Grundsteuer', 'area'], ['muell', 'Müllbeseitigung', 'persons'], ['garten', 'Gartenpflege', 'units'], ['wasser', 'Wasser/Abwasser', 'meter'], ['reparatur', 'Nicht umlagefähig', 'area']] as const).map(([id, category, key]) => ({
    id, propertyId: P, period: periodKey(`${year}-01`), category, description: id, amountCents: int(20000, 300000), key, ...(key === 'meter' ? { meterType: 'kaltwasser' } : {}),
  })) as unknown as CostItem[]
  // Manchmal dazu vereinbarte Anteile: Der einer Wohnung außerhalb gilt für sie, ohne eingetragenen Anteil gilt die Fläche.
  if (seed % 3 === 0) {
    const agreed = dice(seed, 14420)
    costItems.push({ id: 'vereinbart', propertyId: P, period: periodKey(`${year}-01`), category: 'Straßenreinigung', description: 'vereinbart', amountCents: agreed.int(20000, 300000), key: 'custom',
      customShares: Object.fromEntries(units.map((u) => [u.id, agreed.chance(0.2) ? 0 : agreed.int(5, Math.floor(100 / count))])) } as unknown as CostItem)
  }
  return { source: { properties: [property()], units, tenancies, costItems, meters, readings, payments: [], closedSettlements: [] }, year }
}

// Dieselben Wohnungen, alle das ganze Jahr in der Abrechnung, und die Gartenpflege ist mit einem Teil der Mieter nicht vereinbart, oder einer
// erledigt sie selbst, das ganze Jahr oder einen Teil davon (#1458).
export function cheapNotAgreedStock(seed: number): { source: BranchStock, year: number } {
  const { source, year } = cheapOutsideStock(seed)
  const { int, chance } = dice(seed, 14580)
  const caretaker = chance(0.5)
  return { year, source: { ...source, units: source.units.map((u) => ({ ...u, participates: true, usageChanges: [] })),
    tenancies: source.tenancies.map((t, i) => (caretaker && i === 0 ? { ...t, caretakerTasks: [{ task: 'Gartenpflege' as const, from: chance(0.5) ? '2020-01' : `${year}-${String(int(2, 11)).padStart(2, '0')}` }] } : t)),
    costItems: source.costItems.map((c) => (c.id !== 'garten' ? c : caretaker ? { ...c, doneByCaretaker: true } : { ...c, notAgreedTenancyIds: source.tenancies.filter((_, i) => i === 0 || chance(0.4)).map((t) => t.id) })) } }
}

// Wohnungen, die zeitweise außerhalb sind, deren Mieter die Gartenpflege in einem oder mehreren Zeiträumen selbst erledigt (#1476): davor,
// danach oder über den Wechsel hinweg, manchmal mit Einzug oder Auszug im Jahr, nach Einheiten, Fläche und Personen.
// Höchstens ein Wechsel je Wohnung: Kommt sie zurück, zählt der unabhängige Rechner auch den zweiten Abschnitt zum Mieter (#1452); diese Lage
// rechnet calc-hauswart.test.ts von Hand.
export function caretakerOutsideStock(seed: number): { source: BranchStock, year: number } {
  const { source, year } = cheapOutsideStock(seed)
  const { int, chance } = dice(seed, 14760)
  const month = (m: number): string => `${year}-${String(m).padStart(2, '0')}`
  const tasksAround = (change: number) => {
    const [first, last] = chance(0.4) ? [int(1, change), 0] : chance(0.5) ? [1, int(1, 11)] : [int(2, 9), int(9, 12)]
    const early = { task: 'Gartenpflege' as const, from: month(first), ...(last > 0 ? { until: month(Math.max(first, last)) } : {}) }
    return last > 0 && last < 11 && chance(0.4) ? [early, { task: 'Gartenpflege' as const, from: month(last + 2) }] : [early]
  }
  const garden = source.costItems.find((c) => c.id === 'garten')
  return { year, source: { ...source, units: source.units.map((u) => ({ ...u, usageChanges: (u.usageChanges ?? []).slice(0, 1) })),
    tenancies: source.tenancies.map((t, i) => {
      const change = source.units.find((u) => u.id === t.unitId)?.usageChanges?.[0]?.from
      if (change === undefined ? !chance(0.2) : !chance(0.85)) return t
      const moved = i > 0 && chance(0.25) ? (chance(0.5) ? { start: `${month(int(2, 5))}-${chance(0.5) ? '01' : '16'}` } : { end: `${month(int(8, 11))}-${chance(0.5) ? '15' : '28'}` }) : {}
      return { ...t, ...moved, caretakerTasks: tasksAround(change === undefined ? 6 : Number(change.slice(5, 7))) }
    }),
    costItems: source.costItems.flatMap((c) => (c !== garden ? [c] : (['units', 'area', 'persons'] as const).map((key) => ({ ...c, id: key === 'units' ? c.id : `${c.id}-${key}`, description: `Garten ${key}`, key, amountCents: c.amountCents + int(0, 999), doneByCaretaker: true as const })))) } }
}

// ---------- Abweichende Heizperiode mit Auszug vor dem Abrechnungszeitraum ----------

// Eine Anlage mit eigener Heizperiode (Mai bis April oder Oktober bis September), in der Abrechnung des Objekts
// (Weg b) oder getrennt abgerechnet (Weg d), aus dem Bestand der Steuer-Invarianten (taxStock.ts). Ein Mieter zieht aus,
// nachdem eine Heizperiode begonnen hat und bevor der Abrechnungszeitraum beginnt, in dem sie endet: Er bekommt eine
// Abrechnung nur über seine Heizkosten. Danach zieht meist ein neuer Mieter ein.
export function heatingPeriodStock(seed: number): { source: BranchStock, way: 'own' | 'separate' } {
  const { int, chance } = dice(seed, 208)
  // Der Zufallsstrom der Steuerbestände wählt die Art der Anlage; gesucht wird der nächste Startwert mit eigener Heizperiode.
  let base = randomTaxStock(makeRng(seed * 7919 + 1339))
  for (let k = 1; base.plantMode !== 'own' && base.plantMode !== 'separate'; k++) base = randomTaxStock(makeRng((seed + k * 1009) * 7919 + 1339))
  const way = base.plantMode === 'separate' ? 'separate' as const : 'own' as const
  const start = (base.source.heatingPlants ?? [])[0]?.periodStartMonth ?? 10
  const year = int(2025, 2027)
  // Auszug im zweiten bis vierten Monat der Heizperiode, die im Vorjahr von `year` beginnt.
  const end = iso(Date.UTC(year - 1, start - 1 + int(1, 3), int(1, 28)))
  const tenancies = base.source.tenancies.flatMap((t, i) => {
    if (i !== 0) return [t]
    const heating = { heatingPrepayments: [{ from: '2020-01', monthlyCents: int(3000, 12000) }] }
    return [{ ...t, ...heating, end }, ...(chance(0.7) ? [{ ...t, ...heating, id: `${t.id}-neu`, tenantName: `${t.tenantName} neu`, start: addDays(end, int(1, 60)), personHistory: [{ from: addDays(end, 1), persons: t.persons }] }] : [])]
  })
  return { source: { ...base.source, tenancies, payments: [] } as BranchStock, way }
}

// ---------- Kauf und Verkauf mit verbilligter Vermietung ----------

// Der Bestand der Steuer-Invarianten mit einer ortsüblichen Miete weit über der vereinbarten (§ 21 Abs. 2 EStG: unter 50 %
// oder zwischen 50 % und 66 %) und einem Übergang von Nutzen und Lasten oder einem Verkauf im Lauf eines Jahres, an einem
// Monatsersten oder mitten im Monat (#1161, #1167).
export const OWNERSHIP_KINDS = ['Kauf', 'Verkauf', 'Kauf und Verkauf', 'nur verbilligt'] as const
export function ownershipStock(seed: number): { source: BranchStock, kind: typeof OWNERSHIP_KINDS[number] } {
  const { int, chance } = dice(seed, 1161)
  const base = randomTaxStock(makeRng(seed * 7919 + 1339))
  const kind = OWNERSHIP_KINDS[seed % OWNERSHIP_KINDS.length] ?? 'Kauf'
  const day = (year: number): string => `${year}-${String(int(1, 12)).padStart(2, '0')}-${chance(0.5) ? '01' : String(int(2, 28)).padStart(2, '0')}`
  const bought = kind === 'Kauf' || kind === 'Kauf und Verkauf' ? day(int(2024, 2026)) : null
  const sold = kind === 'Verkauf' || kind === 'Kauf und Verkauf' ? day(int(2027, 2028)) : null
  // Vereinbart sind 300 bis 900 €; die ortsübliche Miete liegt beim Anderthalb- bis Vierfachen.
  const units = base.source.units.map((u) => ({ ...u, localRents: [{ from: '2020-01', monthlyCents: int(120000, 300000), source: 'Mietspiegel', sourceDate: '2024-01-01' }] }))
  const properties = (base.source.properties ?? []).map((p) => ({ ...p, ...(bought ? { ownershipTransferOn: bought } : {}), ...(sold ? { archivedOn: sold, archiveReason: 'verkauft' as const } : {}) }))
  return { source: { ...base.source, units, properties } as BranchStock, kind }
}

// Derselbe Bestand mit den Lagen im Jahr des Kaufs oder Verkaufs, an denen die Besitzzeit falsch war (#1405, #1406, #1410, #1411), wo das
// Objekt im Kalenderjahr abrechnet, je mit eigenen Würfeln: eine Position nur für eine Wohnung, die zeitweise außerhalb ist (auch
// neben einer Einheit, die beim Schlüssel nichts wiegt); und
// hinter dem Hauptzähler eine Wohnung mit Zimmern, deren abgelesener Zähler 0 zeigt, mit einem selbstgenutzten Zimmer, das nur
// sein Warmwasser misst. Gerechnet wird dann das Jahr des Kaufs oder Verkaufs.
export function ownershipEdgeStock(seed: number): { source: BranchStock, year?: number } {
  const { source } = ownershipStock(seed)
  const property = source.properties?.find((p) => p.id === P) as { ownershipTransferOn?: string, archivedOn?: string, periodRules?: PeriodRules } | undefined
  const year = Number((property?.ownershipTransferOn ?? property?.archivedOn ?? '').slice(0, 4))
  const rules = property?.periodRules ?? CALENDAR_RULES
  const pattern = source.tenancies[0]
  const like = source.units[0]
  const period = year ? periodsBetween(rules, `${year}-01-01`, `${year}-12-31`)[0]?.key : undefined
  if (!year || rules !== CALENDAR_RULES || !pattern || !like || period === undefined) return { source }
  const [before, last] = [`${year - 1}-12-31`, `${year}-12-31`]
  const units = [...source.units]
  let { tenancies, meters, readings, costItems } = source
  let equipment: unknown[] = [...((source as { equipment?: unknown[] }).equipment ?? [])]
  const item = (id: string, over: Record<string, unknown>) => ({ id, propertyId: P, period, category: 'Gartenpflege', description: id, amountCents: 120000, key: 'area' as const, ...over }) as BranchStock['costItems'][number]
  const tenant = (id: string, unitId: string, start: string, end: string | null): BranchStock['tenancies'][number] =>
    ({ ...pattern, id, unitId, tenantName: id, start, end, persons: 1, personHistory: [{ from: start, persons: 1 }], prepaymentOverrides: {} })
  const meter = (id: string, unitId: string | null, type: 'kaltwasser' | 'warmwasser' = 'kaltwasser') => ({ id, propertyId: P, unitId, type, name: id, unit: 'm³' }) as BranchStock['meters'][number]
  // Die erste Zahl dieses Zufallsgenerators hängt fast linear am Startwert: je zwei Züge vorweg, sonst fielen die Würfe zusammen.
  const warmed = (salt: number) => { const d = dice(seed, salt); d.rnd(); d.rnd(); return d }
  // #1406
  const part = warmed(5140600)
  if (part.chance(0.6)) {
    const from = `${year}-${String(part.int(2, 9)).padStart(2, '0')}-01`
    units.push({ ...like, id: 'zeitweise', name: 'Zeitweise außerhalb', participates: false, selfUsed: false, usageChanges: [{ from, usage: 'vermietet' }] })
    tenancies = [...tenancies, tenant('t-zeitweise', 'zeitweise', from, null)]
    costItems = [...costItems, item('nur-zeitweise', { participantUnitIds: ['zeitweise'] }), item('nur-zeitweise-einheiten', { key: 'units', participantUnitIds: ['zeitweise'] })]
    // Dasselbe mit einer zweiten Einheit, die das ganze Jahr in der Basis ist, aber beim Schlüssel nichts wiegt (0 m², keine
    // Geräte): Bis die Wohnung dazukommt, ist die Summe der Gewichte 0, und die Abrechnung verteilt nichts. Eigene Würfel.
    const zero = warmed(6140600)
    if (zero.chance(0.5)) {
      units.push({ ...like, id: 'ohne-gewicht', name: 'Stellplatz ohne Fläche', areaM2: 0, participates: true, selfUsed: false, localRents: [], usageChanges: [] })
      equipment = [...equipment, { id: 'rwm-zeitweise', propertyId: P, unitId: 'zeitweise', kind: 'smokeAlarm', label: 'Rauchwarnmelder', quantity: zero.int(1, 4), installedOn: `${year - 3}-01-01`, removedOn: null,
        ownership: 'owned', responsible: 'landlord', tenantReimbursed: false }]
      costItems = [...costItems, item('ohne-gewicht-flaeche', { participantUnitIds: ['zeitweise', 'ohne-gewicht'] }),
        item('ohne-gewicht-geraete', { key: 'devices', deviceKind: 'smokeAlarm', category: 'Sonstige Betriebskosten', participantUnitIds: ['zeitweise', 'ohne-gewicht'] })]
    }
  }
  // #1405
  const flat = warmed(9140500)
  if (flat.chance(0.6)) {
    // Die übrigen Wohnungen haben keinen Wasseranschluss: Sonst gälten sie als Wohnungen ohne Zähler.
    for (let i = 0; i < units.length; i++) { const u = units[i]; if (u) units[i] = { ...u, noConnection: ['kaltwasser'] } }
    const warm = flat.int(3, 8)
    units.push({ ...like, id: 'gemessen', name: 'Wohnung mit Zähler' }, { ...like, id: 'wg', name: 'Wohnung mit Zimmern', areaM2: 45, localRents: [] },
      { ...like, id: 'wg-a', name: 'Zimmer A', areaM2: 20, parentUnitId: 'wg', participates: false, selfUsed: true, selfPersons: 1, localRents: [] },
      { ...like, id: 'wg-b', name: 'Zimmer B', areaM2: 25, parentUnitId: 'wg', localRents: [] })
    tenancies = [...tenancies, tenant('t-gemessen', 'gemessen', `${year - 2}-01-01`, null), tenant('t-zimmer', 'wg-b', `${year - 2}-01-01`, null)]
    meters = [...meters, meter('z-haupt', null), meter('z-gemessen', 'gemessen'), meter('z-wg', 'wg'), meter('z-wg-a-warm', 'wg-a', 'warmwasser')]
    readings = [...readings, { meterId: 'z-haupt', date: before, value: 1000 }, { meterId: 'z-haupt', date: `${year}-06-30`, value: 1000 + flat.int(100, 200) }, { meterId: 'z-haupt', date: last, value: 1400 },
      { meterId: 'z-gemessen', date: before, value: 0 }, { meterId: 'z-gemessen', date: `${year}-06-30`, value: flat.int(10, 30) }, { meterId: 'z-gemessen', date: last, value: 60 },
      { meterId: 'z-wg', date: before, value: 500 }, { meterId: 'z-wg', date: last, value: 500 + flat.some([0, 0, 0.003]) },
      { meterId: 'z-wg-a-warm', date: before, value: 10 }, { meterId: 'z-wg-a-warm', date: `${year}-0${flat.int(3, 8)}-15`, value: 10 + warm / 3 }, { meterId: 'z-wg-a-warm', date: last, value: 10 + warm }]
    costItems = [...costItems, item('wasser', { category: 'Wasser/Abwasser', key: 'meter', meterType: 'kaltwasser' })]
    // #1410: Bei jedem zweiten dieser Bestände sind beide Zimmer ab einem Monatsersten außerhalb der Abrechnungseinheit; die Wohnung
    // zählt danach nicht mehr als Einheit. Dazu Positionen nach Einheiten und laut Gemeinschaft nach Wohneinheiten.
    if (flat.chance(0.5)) {
      const month = flat.int(4, 9)
      const out = [{ from: `${year}-${String(month).padStart(2, '0')}-01`, usage: 'ausgenommen' as const }]
      for (let i = 0; i < units.length; i++) { const u = units[i]; if (u && (u.id === 'wg-a' || u.id === 'wg-b')) units[i] = { ...u, usageChanges: out } }
      tenancies = tenancies.map((t) => (t.id === 't-zimmer' ? { ...t, end: `${year}-${String(month - 1).padStart(2, '0')}-28` } : t))
      costItems = [...costItems, item('einheiten-zimmer', { key: 'units' }), item('gemeinschaft-zimmer', { key: 'external', externalBasis: { measure: 'units', total: 6, totalCents: 240000 } })]
    }
  }
  // #1411: eine Einheit ohne Fläche, im Januar vermietbar und leer, ab 01.02. außerhalb, mit einem Mietverhältnis ab 01.02., das
  // keine Kosten trägt; daneben eine Wohnung, die im Dezember leer steht, und eine Position nach Personen.
  const room = warmed(3141100)
  if (room.chance(0.6)) {
    units.push({ ...like, id: 'kammer', name: 'Kammer ohne Fläche', areaM2: 0, localRents: [], usageChanges: [{ from: `${year}-02-01`, usage: 'ausgenommen' }] },
      { ...like, id: 'leer-im-dezember', name: 'Im Dezember leer', localRents: [] })
    tenancies = [...tenancies, tenant('t-kammer', 'kammer', `${year}-02-01`, null), tenant('t-bis-november', 'leer-im-dezember', `${year - 2}-01-01`, `${year}-11-${room.int(10, 30)}`)]
    costItems = [...costItems, item('personen-kammer', { key: 'persons', category: 'Müllbeseitigung' })]
  }
  if (units.length === source.units.length) return { source }
  return { source: { ...source, units, tenancies, meters, readings, costItems, ...(equipment.length > 0 ? { equipment } : {}) } as BranchStock, year }
}

// ---------- Hauptzähler mit überschneidenden Mietverhältnissen ----------

// Wasser nach Verbrauch hinter einem Hauptzähler (#1408): eine Wohnung mit Zähler, in der der Nachmieter einzieht, bevor der
// Vormieter auszieht; ihr Zähler ist bis zum Auszug des Nachmieters abgelesen und deckt damit jeden bewohnten Tag, nicht das
// ganze Jahr. Daneben eine selbstgenutzte Wohnung ohne Zähler, der der Rest gehört, und bei jedem dritten Bestand eine
// vermietete ohne Zähler (dann bleibt der Rest beim Vermieter, und nur der Hinweis zur Lücke entfällt). Bei jedem dritten
// Bestand dazu eine Wohnung, die ab dem 02.01. außerhalb der Abrechnungseinheit ist, deren Mieter bis Ende Juli bleibt und
// deren Zähler nur bis zum 10.04. abgelesen ist: Er hat eine Lücke, auch wenn das Mietverhältnis nur einen Tag Kosten trägt.
export function overlapMeterStock(seed: number): { source: BranchStock, year: number } {
  const { int, chance, some } = dice(seed, 7140800)
  const year = 2024 + (seed % 5)
  const [before, last] = [`${year - 1}-12-31`, `${year}-12-31`]
  const month = String(int(4, 9)).padStart(2, '0')
  const left = `${year}-${String(int(10, 11)).padStart(2, '0')}-30`
  const unit = (id: string, over: Record<string, unknown> = {}) => ({ id, propertyId: P, name: id, areaM2: int(40, 90), participates: true, ...over }) as BranchStock['units'][number]
  const tenant = (id: string, unitId: string, start: string, end: string | null): BranchStock['tenancies'][number] => ({
    id, unitId, tenantName: id, persons: int(1, 3), personHistory: [], start, end, prepayments: [{ from: start.slice(0, 7), monthlyCents: int(50, 200) * 100 }], prepaymentOverrides: {},
    baseRents: [{ from: start.slice(0, 7), monthlyCents: int(400, 900) * 100 }],
  })
  const meter = (id: string, unitId: string | null) => ({ id, propertyId: P, unitId, type: 'kaltwasser', name: id, unit: 'm³' }) as BranchStock['meters'][number]
  const item = (id: string, over: Record<string, unknown>) => ({ id, propertyId: P, period: `${year}-01`, category: 'Wasser/Abwasser', description: id, amountCents: int(500, 3000) * 100, key: 'meter', meterType: 'kaltwasser', ...over }) as BranchStock['costItems'][number]
  const rented = chance(1 / 3)
  const leaves = chance(1 / 3)
  const [first, second, other] = [int(20, 80), int(10, 60), int(20, 90)]
  // Die Gegenrichtung zu #1408, mit eigenen Würfeln (die übrigen Bestände bleiben, wie sie sind): eine Wohnung, in der das ganze
  // Jahr ein Mieter wohnt, die aber erst ab einem Monatsersten mitrechnet oder zwischendurch als selbstgenutzt eingetragen ist,
  // und deren Zähler nur die Zeit deckt, für die der Mieter Kosten trägt. 0.29.0 hielt ihn für lückenlos. In diesen Beständen
  // überschneiden sich die zwei Mietverhältnisse nicht (der Vormieter zieht im Monat davor aus): Sonst hätte 0.29.0 schon wegen
  // der Überschneidung eine Lücke gesehen, und die Gegenrichtung zeigte sich nie.
  const mirror = dice(seed, 7140801)
  const joins = mirror.chance(1 / 3)
  const joinMonth = String(mirror.int(3, 6)).padStart(2, '0')
  const between = !joins && mirror.chance(1 / 4)
  return {
    year,
    source: {
      properties: [property()],
      units: [unit('a'), unit('doppelt'), unit('eigen', { participates: false, selfUsed: true, selfPersons: int(1, 3) }), ...(rented ? [unit('ohne')] : []),
        ...(leaves ? [unit('spaeter', { usageChanges: [{ from: `${year}-01-02`, usage: 'ausgenommen' }] })] : []),
        ...(joins ? [unit('frueher', { participates: false, usageChanges: [{ from: `${year}-${joinMonth}-01`, usage: 'vermietet' }] })] : []),
        ...(between ? [unit('zwischen', { usageChanges: [{ from: `${year}-03-01`, usage: 'eigen' }, { from: `${year}-04-01`, usage: 'vermietet' }] })] : [])],
      tenancies: [tenant('t-a', 'a', `${year - 2}-01-01`, null), tenant('t-vor', 'doppelt', `${year - 2}-01-01`, `${year}-${joins || between ? String(Number(month) - 1).padStart(2, '0') : month}-${some(['15', '28'])}`), tenant('t-nach', 'doppelt', `${year}-${month}-01`, left),
        ...(rented ? [tenant('t-ohne', 'ohne', `${year - 1}-01-01`, null)] : []), ...(leaves ? [tenant('t-spaeter', 'spaeter', `${year - 2}-01-01`, `${year}-07-31`)] : []),
        ...(joins ? [tenant('t-frueher', 'frueher', `${year - 2}-01-01`, null)] : []), ...(between ? [tenant('t-zwischen', 'zwischen', `${year - 2}-01-01`, null)] : [])],
      costItems: [item('wasser', {}), item('garten', { category: 'Gartenpflege', key: 'area' })],
      meters: [meter('z-haupt', null), meter('z-a', 'a'), meter('z-doppelt', 'doppelt'), ...(leaves ? [meter('z-spaeter', 'spaeter')] : []),
        ...(joins ? [meter('z-frueher', 'frueher')] : []), ...(between ? [meter('z-zwischen', 'zwischen')] : [])],
      readings: [{ meterId: 'z-haupt', date: before, value: 1000 }, { meterId: 'z-haupt', date: last, value: 1000 + first + second + other + int(20, 200) },
        { meterId: 'z-a', date: before, value: 0 }, { meterId: 'z-a', date: last, value: other },
        { meterId: 'z-doppelt', date: before, value: 100 }, { meterId: 'z-doppelt', date: `${year}-${month}-01`, value: 100 + first }, { meterId: 'z-doppelt', date: left, value: 100 + first + second },
        ...(leaves ? [{ meterId: 'z-spaeter', date: before, value: 0 }, { meterId: 'z-spaeter', date: `${year}-04-10`, value: 12 }] : []),
        ...(joins ? [{ meterId: 'z-frueher', date: `${year}-${joinMonth}-01`, value: 0 }, { meterId: 'z-frueher', date: last, value: mirror.int(5, 40) }] : []),
        ...(between ? [{ meterId: 'z-zwischen', date: before, value: 0 }, { meterId: 'z-zwischen', date: `${year}-02-28`, value: mirror.int(5, 20) }] : [])],
      payments: [], closedSettlements: [],
    } as BranchStock,
  }
}

// ---------- Eigene Heizkostenabrechnung: Mietverhältnisse neben der Nutzung der Wohnung (#1425), überschneidend (#1426, #1436) ----------

export const USER_CASE_KINDS = ['Überschneidung', 'läuft in die Eigennutzung', 'läuft nach außerhalb', 'Überschneidung und Eigennutzung', 'Auszug vor dem Einzug', 'Vermieteranteil hebt sich auf'] as const
export type UserCaseKind = typeof USER_CASE_KINDS[number]

// Der Bestand von `selfHeatingStock`, in dessen Wohnung c die Mietverhältnisse nicht zur Zeitachse passen. Die Zähler, die
// Ablesungen und die Beträge bleiben: Ob am Wechsel abgelesen ist, würfelt der Ausgangsbestand. Bei jedem dritten Bestand ist
// verbilligt vermietet (Quote und Kürzung in der Anlage V hängen dann an den Umlagen).
export function heatingUserStock(seed: number): { source: BranchStock, kind: UserCaseKind, year: number } {
  const { source, year } = selfHeatingStock(seed)
  const { int, chance } = dice(seed, 1425)
  const kind = USER_CASE_KINDS[Math.floor(seed / 8) % USER_CASE_KINDS.length] as UserCaseKind
  const [c1, c2] = ['C1', 'C2'].map((id) => source.tenancies.find((t) => t.id === id))
  const unit = source.units.find((u) => u.id === 'c')
  if (!c1 || !c2 || !unit || c1.end === null) throw new Error('Der Ausgangsbestand hat in Wohnung c keinen Mieterwechsel')
  const moved = c1.end
  const last = `${year}-12-31`
  if (kind === 'Überschneidung' || kind === 'Überschneidung und Eigennutzung') {
    // Ein Tag, einige Wochen, oder der Nachmieter liegt ganz in der Zeit des Vormieters.
    const until = addDays(c2.start, chance(1 / 3) ? 0 : int(1, 60))
    c1.end = until < last ? until : last
    if (chance(1 / 5)) { c1.end = null; c2.end = addDays(c2.start, 20) < last ? addDays(c2.start, 20) : last }
    if (chance(1 / 5)) c2.heatingModel = 'flatRate'
  }
  if (kind === 'Überschneidung und Eigennutzung') unit.usageChanges = [{ from: addDays(c2.start, 5) < last ? addDays(c2.start, 5) : last, usage: 'eigen' }]
  if (kind === 'läuft in die Eigennutzung' || kind === 'läuft nach außerhalb') {
    // Der Vormieter ist bis zum Ende eingetragen, die Wohnung aber ab dem Wechsel nicht mehr vermietet; bei jedem vierten Bestand
    // die ganze Zeit nicht.
    source.tenancies = source.tenancies.filter((t) => t !== c2)
    const usage = kind === 'läuft nach außerhalb' ? 'ausgenommen' as const : 'eigen' as const
    if (chance(1 / 4)) Object.assign(unit, usage === 'eigen' ? { participates: false, selfUsed: true, selfPersons: 1 } : { participates: false })
    else { unit.usageChanges = [{ from: addDays(moved, 1), usage }]; if (usage === 'eigen') unit.selfPersons = 1 }
    c1.end = chance(0.5) ? null : last
  }
  if (kind === 'Auszug vor dem Einzug') c2.end = addDays(c2.start, -int(1, 30))
  if (kind === 'Vermieteranteil hebt sich auf') {
    // Zwei Mieter stehen das ganze Jahr in Wohnung a, daneben eine gleich große selbst genutzte: Der Überhang ist genau so hoch
    // wie der Eigenanteil, an der Grundsteuer nach Fläche bleiben beim Vermieter 0,00 €.
    const [a, b] = ['a', 'b'].map((id) => source.units.find((u) => u.id === id))
    if (!a || !b) throw new Error('Der Ausgangsbestand hat keine Wohnungen a und b')
    source.tenancies = [...source.tenancies.filter((t) => t.unitId !== 'b'), selfTenancy('A2', 'a', '2020-01-01', null)]
    c2.start = addDays(moved, 1)
    Object.assign(b, { areaM2: a.areaM2, participates: false, selfUsed: true, selfPersons: 1 })
    // Die Zeile hängt nicht an der Heizung (#1436): bei jedem zweiten Bestand ohne ihre Positionen.
    if (seed % 2 === 0) source.costItems = source.costItems.filter((x) => x.key !== 'heatingSystem')
  }
  if (seed % 3 === 0) for (const u of source.units) u.localRents = [{ from: '2020-01', monthlyCents: 5_000_000, source: 'Mietspiegel', sourceDate: '2024-01-01' }]
  return { source, kind, year }
}

// ---------- Personenschlüssel: Tage, an denen keine Einheit Personen trägt (#1421), Zimmer ohne Personenzahl (#1416) ----------

// Eine Wohnung, die im Lauf des Jahres aus der Abrechnungseinheit geht, mit Positionen nach Personen (auch nur für sie, auch
// als Heizkosten einer Anlage ohne eigene Abrechnung) und nach Fläche zum Vergleich. Was daneben steht, würfelt der Erzeuger:
// nichts (ab dann trägt niemand Personen), eine leere Garage ohne Fläche (ebenso), eine zweite Wohnung, die später selbst
// geht, leer steht oder bewohnt ist, oder eine selbstgenutzte Wohnung mit und ohne Personenzahl. Dazu Wiedereintritt, später
// Eintritt, Einzug des Vermieters ohne Personenzahl, eine Stufe mit 0 Personen und ein Mieter mit 0 Personen (siehe unten).
// Bei jedem dritten Bestand ist das Jahr ein Kaufjahr mit verbilligter Vermietung (Besitzzeit, `keyUsageOf`). Bei jedem
// dritten dazu eine Wohnung mit zwei Zimmern, deren Zähler nach Personen geteilt wird, eines davon selbst genutzt mit oder
// ohne Personenzahl (#1416).
export function personGapStock(seed: number): { source: BranchStock, year: number } {
  const { int, chance, some } = dice(seed, 9142100)
  const year = 2024 + (seed % 5)
  const [before, last] = [`${year - 1}-12-31`, `${year}-12-31`]
  const month = (m: number): string => String(m).padStart(2, '0')
  const full = seed % 12 === 1
  const leavesDrawn = int(2, 11)
  const leaves = full ? 7 : leavesDrawn
  const unit = (id: string, over: Record<string, unknown> = {}) => ({ id, propertyId: P, name: id, areaM2: int(40, 90), participates: true, ...over }) as BranchStock['units'][number]
  const tenant = (id: string, unitId: string, start: string, end: string | null, persons = int(1, 4)): BranchStock['tenancies'][number] => ({
    id, unitId, tenantName: id, persons, personHistory: [{ from: start, persons }], start, end, prepayments: [{ from: start.slice(0, 7), monthlyCents: int(50, 200) * 100 }], prepaymentOverrides: {},
    baseRents: [{ from: start.slice(0, 7), monthlyCents: int(300, 500) * 100 }],
  })
  const item = (id: string, over: Record<string, unknown>) => ({ id, propertyId: P, period: `${year}-01`, category: 'Müllbeseitigung', description: id, amountCents: int(300, 2000) * 100, key: 'persons', ...over }) as BranchStock['costItems'][number]
  const gone = { usageChanges: [{ from: `${year}-${month(leaves)}-01`, usage: 'ausgenommen' }] }
  // Jeder zwölfte Startwert (1, 13, …) trägt die Lage ganz: Kaufjahr mit verbilligter Vermietung, daneben nichts, der Vermieter
  // zieht ohne Personenzahl ein, und einen Monat später kommt eine zweite selbstgenutzte Einheit dazu. So erreicht auch die
  // Messung der Abdeckung (12 Startwerte) die Tage nur mit Eigennutzung in der Besitzzeit. Gekauft am 01.02., der Mieter wohnt
  // bis Ende Juni.
  const cheapDrawn = chance(1 / 3)
  const cheap = full || cheapDrawn
  const units = [unit('geht', { ...gone, ...(cheap ? { localRents: [{ from: `${year - 4}-01`, monthlyCents: 500000, source: 'Mietspiegel', sourceDate: `${year - 1}-01-01` }] } : {}) })]
  const tenancies = [tenant('t-geht', 'geht', `${year - 2}-01-01`, chance(0.5) ? null : `${year}-${month(leaves - 1)}-${some(['15', '28'])}`)]
  const besideDrawn = some(['nichts', 'nichts', 'garage', 'garage-vermietet', 'geht-spaeter', 'leer', 'bewohnt', 'eigen', 'eigen-ohne-personen'] as const)
  const beside = full ? 'nichts' : besideDrawn
  if (beside === 'garage') units.push(unit('garage', { areaM2: 0 }))
  if (beside === 'garage-vermietet') { units.push(unit('garage', { areaM2: 0 })); tenancies.push(tenant('t-garage', 'garage', `${year - 1}-01-01`, null, 0)) }
  if (beside === 'geht-spaeter') { units.push(unit('zweite', { usageChanges: [{ from: `${year}-${month(Math.min(12, leaves + int(0, 2)))}-01`, usage: 'ausgenommen' }] })); tenancies.push(tenant('t-zweite', 'zweite', `${year - 1}-01-01`, null)) }
  if (beside === 'leer') units.push(unit('zweite'))
  if (beside === 'bewohnt') { units.push(unit('zweite')); tenancies.push(tenant('t-zweite', 'zweite', `${year - 1}-01-01`, null)) }
  if (beside === 'eigen') units.push(unit('eigen', { participates: false, selfUsed: true, selfPersons: int(1, 3) }))
  if (beside === 'eigen-ohne-personen') units.push(unit('eigen', { participates: false, selfUsed: true }))
  // Dann auch eine Position nur für diese Wohnung: Im ganzen Jahr trägt dort niemand Personen, alles ist Eigenanteil.
  const onlySelf = beside === 'eigen-ohne-personen'
  // Weitere Lagen der Wohnung „geht“, mit eigenen Würfeln (die Bestände ohne sie bleiben, wie sie sind):
  //   - Wiedereintritt: zwei Monate nach dem Gehen wieder vermietet, erst leer, dann mit Nachmieter (Leerstand in der zweiten
  //     vermieteten Spanne; der erste Mieter trägt nur seinen ersten Abschnitt);
  //   - später Eintritt: bis zum Monat außerhalb, ab dann vermietet;
  //   - der Vermieter zieht ein, ohne Personenzahl (Tage nur mit Eigennutzung ohne Personenzahl sind Eigenanteil);
  //   - eine Stufe mit 0 Personen in der Staffel des Mieters;
  //   - daneben eine Wohnung mit Fläche, deren Mieter 0 Personen hat.
  const more = dice(seed, 9142102)
  more.rnd(); more.rnd()
  const shapeDrawn = more.some(['wie-bisher', 'wie-bisher', 'wieder', 'spaet', 'zieht-ein', 'stufe-null', 'mieter-null'] as const)
  const shape = full ? 'zieht-ein' : shapeDrawn
  const first = units[0]
  const firstTenant = tenancies[0]
  if (first && firstTenant) {
    if (shape === 'wieder' && leaves <= 9) {
      units[0] = { ...first, usageChanges: [{ from: `${year}-${month(leaves)}-01`, usage: 'ausgenommen' }, { from: `${year}-${month(leaves + 2)}-01`, usage: 'vermietet' }] } as BranchStock['units'][number]
      // Der Mieter zieht vor dem Gehen aus: Ein Mietverhältnis, das über die Zeit außerhalb läuft, trägt nur seinen ersten
      // Abschnitt (`usage.tenancy-conflict`); das rechnet der unabhängige Rechner nicht, dafür steht ein gebauter Fall.
      if (firstTenant.end === null) tenancies[0] = { ...firstTenant, end: `${year}-${month(leaves - 1)}-28` }
      if (more.chance(0.5)) tenancies.push(tenant('t-geht-wieder', 'geht', `${year}-${month(leaves + 3)}-01`, null))
    }
    if (shape === 'spaet') {
      units[0] = { ...first, participates: false, usageChanges: [{ from: `${year}-${month(leaves)}-01`, usage: 'vermietet' }] } as BranchStock['units'][number]
      tenancies[0] = { ...firstTenant, start: `${year}-${month(leaves)}-01`, end: null, personHistory: [{ from: `${year}-${month(leaves)}-01`, persons: firstTenant.persons ?? 1 }], prepayments: [{ from: `${year}-${month(leaves)}`, monthlyCents: 10000 }], baseRents: [{ from: `${year}-${month(leaves)}`, monthlyCents: 40000 }] }
    }
    if (shape === 'zieht-ein') {
      units[0] = { ...first, usageChanges: [{ from: `${year}-${month(leaves)}-01`, usage: 'eigen' }], ...(full ? {} : more.some([{}, { selfPersons: 0 }, { selfPersons: 2 }])) } as BranchStock['units'][number]
      tenancies[0] = { ...firstTenant, end: `${year}-${month(leaves - 1)}-28` }
      // Bei jedem zweiten kommt einen Monat später eine zweite selbstgenutzte Einheit ohne Personenzahl dazu: Die Tage nur
      // mit Eigennutzung teilen sich dann in ein Stück mit einer und eines mit zwei Einheiten.
      if (full || more.chance(0.5)) units.push(unit('eigen-spaeter', { participates: false, usageChanges: [{ from: `${year}-${month(leaves + 1)}-01`, usage: 'eigen' }] }))
    }
    if (shape === 'stufe-null') tenancies[0] = { ...firstTenant, personHistory: [{ from: firstTenant.start, persons: firstTenant.persons ?? 1 }, { from: `${year}-01-15`, persons: 0 }, { from: `${year}-${month(Math.max(2, leaves - 1))}-10`, persons: 2 }] }
    if (shape === 'mieter-null' && !units.some((u) => u.id === 'zweite')) { units.push(unit('zweite')); tenancies.push(tenant('t-zweite', 'zweite', `${year - 1}-01-01`, null, 0)) }
  }
  // Bei jedem dritten Startwert ohne eine dieser Lagen zieht ein Nachmieter ein, bevor der Mieter auszieht: Der Mehrbetrag der
  // Überschneidung rechnet dann mit dem Teil des Betrags, der verteilt wird.
  const again = dice(seed, 9142101)
  if (leaves > 2 && shape === 'wie-bisher' && seed % 3 === 0) {
    const first = tenancies[0]
    if (first) tenancies[0] = { ...first, end: `${year}-${month(leaves - 1)}-20` }
    tenancies.push(tenant('t-geht-nach', 'geht', `${year}-${month(leaves - 1)}-10`, null, again.int(1, 3)))
  }
  const costItems = [item('muell', {}), item('muell-nur-geht', { participantUnitIds: ['geht'] }), ...(onlySelf ? [item('muell-nur-eigen', { participantUnitIds: ['eigen'] })] : []), item('garten', { category: 'Gartenpflege', key: 'area' }),
    item('gas', { category: 'Heizung und Warmwasser', heatingPlantId: 'anlage', heatingTarget: 'heating' })]
  const meters: BranchStock['meters'] = []
  const readings: BranchStock['readings'] = []
  // #1416: Wohnung mit zwei Zimmern, Zähler nach Personen geteilt, ein Zimmer selbst genutzt.
  if (chance(1 / 3)) {
    units.push(unit('wg', { participates: false }), unit('zimmer-1', { parentUnitId: 'wg', areaM2: 18 }),
      unit('zimmer-2', { parentUnitId: 'wg', areaM2: 14, participates: false, selfUsed: true, ...some([{}, { selfPersons: 0 }, { selfPersons: 1 }]) }))
    tenancies.push(tenant('t-zimmer', 'zimmer-1', `${year - 1}-01-01`, null, int(1, 2)))
    meters.push({ id: 'z-wg', propertyId: P, unitId: 'wg', type: 'kaltwasser', name: 'z-wg', unit: 'm³' } as BranchStock['meters'][number],
      { id: 'z-geht', propertyId: P, unitId: 'geht', type: 'kaltwasser', name: 'z-geht', unit: 'm³' } as BranchStock['meters'][number])
    readings.push({ meterId: 'z-wg', date: before, value: 10 }, { meterId: 'z-wg', date: last, value: 10 + int(5, 60) }, { meterId: 'z-geht', date: before, value: 0 }, { meterId: 'z-geht', date: last, value: int(5, 60) })
    costItems.push(item('wasser', { category: 'Wasser/Abwasser', key: 'meter', meterType: 'kaltwasser', roomSplit: some(['persons', 'persons', 'area']) }))
    // Bei jedem zweiten dieser Bestände nehmen die Zimmer an den Positionen nach Personen nicht teil: Dann meldet nur das Teilen
    // des Zählers die fehlende Personenzahl, sonst (auch) der Personenschlüssel.
    if (chance(0.5)) {
      const others = units.filter((u) => !['wg', 'zimmer-1', 'zimmer-2'].includes(u.id)).map((u) => u.id)
      for (let i = 0; i < costItems.length; i++) { const c = costItems[i]; if (c && c.key === 'persons' && !c.participantUnitIds) costItems[i] = { ...c, participantUnitIds: others } }
    }
  }
  return {
    year,
    source: {
      properties: [property(cheap ? { ownershipTransferOn: `${year}-${month(full ? 2 : int(2, 10))}-01` } : {})],
      units, tenancies, costItems, meters, readings, payments: [], closedSettlements: [],
      heatingPlants: [{ id: 'anlage', propertyId: P, name: 'Heizung', energy: 'gas', method: 'manual', changeSplit: 'degreeDays', units: [] }],
    } as unknown as BranchStock,
  }
}

// ---------- Alle Abrechnungen eines Bestands ----------

export type Settled = { label: string, snapshot: Snapshot, settlement: ComputedSettlement, traces: AllocationTrace[] }

// Jede Abrechnung, die der Bestand von 2024 bis 2028 ergibt: je Abrechnungszeitraum des Objekts eine, dazu je getrennt
// abgerechneter Heizperiode einer Anlage die Heizkostenabrechnung. Der Stichtag liegt nach allem.
export const BRANCH_STOCK_TODAY = '2029-03-15'
export function settleAll(source: BranchStock, years: { from: number, to: number } = { from: 2024, to: 2028 }): Settled[] {
  const rules: PeriodRules = source.properties?.find((p) => p.id === P)?.periodRules ?? CALENDAR_RULES
  const out: Settled[] = []
  const run = (label: string, snapshot: Snapshot): void => {
    const traces: AllocationTrace[] = []
    out.push({ label, snapshot, settlement: computeSettlement(snapshot, { asOf: BRANCH_STOCK_TODAY, onAllocation: (t) => traces.push(t) }), traces })
  }
  for (const period of periodsBetween(rules, `${years.from}-01-01`, `${years.to}-12-31`)) run(`Objekt ${period.key}`, snapshotFor(source, P, period))
  for (const plant of source.heatingPlants ?? []) {
    const way = { periodStartMonth: plant.periodStartMonth ?? null, periodChanges: plant.periodChanges ?? [], separateSpans: plant.separateSpans ?? [] }
    if (plant.propertyId !== P || way.periodStartMonth === null || way.separateSpans.length === 0) continue
    for (const h of periodsBetween(plantRules(way, rules), `${years.from}-01-01`, `${years.to}-12-31`)) {
      if (!settledSeparately(way, rules, h)) continue
      const snapshot = heatingSnapshotFor(source, P, plant.id, h)
      if (snapshot) run(`Heizung ${plant.id} ${h.key}`, snapshot)
    }
  }
  return out
}

// Dasselbe mit dem Bestand der Gegenprobe (distributionStocks.ts) im Kalenderjahr: jeder Schlüssel, Mieterwechsel,
// Leerstand, Nutzungswechsel. Kauf und Verkauf liegen am Monatsersten oder ab dem 8. (dann ist die Miete des Monats schon
// fällig gewesen, und die Besitzzeit endet mit dem Monat; in der ersten Woche hinge es an Werktagen und Feiertagen).
export function ownershipDistributionStock(seed: number): { source: BranchStock, year: number, bought: string | null, sold: string | null } {
  const { int, chance } = dice(seed, 1167)
  const year = 2024 + (seed % 5)
  const base = distributionStock(seed, { calendarYear: year })
  const day = (lo: number, hi: number): string => `${year}-${String(int(lo, hi)).padStart(2, '0')}-${chance(0.4) ? '01' : String(int(8, 28)).padStart(2, '0')}`
  const kind = seed % 3
  const bought = kind !== 1 ? day(1, 6) : null
  const sold = kind !== 0 ? day(7, 12) : null
  const units = base.source.units.map((u) => ({ ...u, localRents: [{ from: '2000-01', monthlyCents: int(150000, 400000), source: 'Mietspiegel', sourceDate: '2024-01-01' }] }))
  const properties = (base.source.properties ?? []).map((p) => ({ ...p, ...(bought ? { ownershipTransferOn: bought } : {}), ...(sold ? { archivedOn: sold, archiveReason: 'verkauft' as const } : {}) }))
  // #1390: bei jedem zweiten Bestand eine selbstgenutzte Wohnung, in der ein Mietverhältnis eingetragen ist (es bekommt
  // keinen Kostenanteil, seine Tage sind Eigennutzung), über einen Teil des Jahres oder das ganze; dazu trägt ein anderer
  // Mieter die Kosten über eine Pauschale. Eigene Würfel, damit der übrige Bestand bleibt, wie er war.
  const extra = dice(seed, 1390)
  const pattern = base.source.tenancies[0]
  const like = base.source.units[0]
  let tenancies = base.source.tenancies
  if (pattern && like && extra.chance(0.5)) {
    const month = (lo: number, hi: number): string => String(extra.int(lo, hi)).padStart(2, '0')
    const [start, end] = extra.some([[`${year - 2}-01-01`, `${year}-${month(2, 11)}-${extra.some(['15', '28'])}`], [`${year}-${month(2, 11)}-${extra.some(['01', '16'])}`, null], [`${year - 2}-01-01`, null]] as const)
    units.push({ ...like, id: 'eigen-mv', name: 'Eigene Wohnung mit Mietverhältnis', participates: false, selfUsed: true, selfPersons: 1, usageChanges: [], localRents: [] })
    const { costModel: _model, flatRates: _rates, ...plain } = pattern as typeof pattern & { costModel?: unknown, flatRates?: unknown }
    tenancies = [...tenancies, { ...plain, id: 't-eigen-mv', unitId: 'eigen-mv', tenantName: 'Mieter in der eigenen Wohnung', start, end, personHistory: [{ from: start, persons: 1 }], persons: 1, prepaymentOverrides: {} }]
    const flat = tenancies.find((t) => t.id !== pattern.id && t.id !== 't-eigen-mv' && t.costModel === undefined && t.start < `${year}-01-01` && t.end === null)
    if (flat) tenancies = tenancies.map((t) => (t === flat ? { ...t, costModel: 'flatRate' as const, flatRates: [{ from: t.start.slice(0, 7), monthlyCents: 5000 }] } : t))
    // Seine ortsübliche Miete liegt niedrig, damit er nicht selbst verbilligt wohnt: Die Gegenprobe lässt Bestände aus, in
    // denen ein verbilligter Mieter eine Pauschale hat.
    if (flat) for (const u of units) if (u.id === flat.unitId) u.localRents = [{ from: '2000-01', monthlyCents: 5000, source: 'Mietspiegel', sourceDate: '2024-01-01' }]
  }
  // #1406, #1408: zwei Lagen, an denen die Besitzzeit oder der Rest des Hauptzählers falsch war, je mit eigenen Würfeln.
  let { meters, readings, costItems } = base.source
  // Die erste Zahl dieses Zufallsgenerators hängt fast linear am Startwert: je zwei Züge vorweg, sonst fielen die Würfe zusammen.
  const warmed = (salt: number) => { const d = dice(seed, salt); d.rnd(); d.rnd(); return d }
  const [before, last] = [`${year - 1}-12-31`, `${year}-12-31`]
  const meterLike = meters.find((m) => m.unitId && m.type === 'kaltwasser')
  const areaItem = costItems.find((c) => c.id === 'flaeche')
  const hasMain = meters.some((m) => m.id === 'z-haupt')
  const tenantOf = (id: string, unitId: string, name: string, start: string, end: string | null): typeof tenancies[number] | null => {
    if (!pattern) return null
    const { costModel: _model, flatRates: _rates, ...plain } = pattern as typeof pattern & { costModel?: unknown, flatRates?: unknown }
    return { ...plain, id, unitId, tenantName: name, start, end, personHistory: [{ from: start, persons: 1 }], persons: 1, prepaymentOverrides: {} }
  }
  // #1406: zwei Positionen nur für eine Wohnung, die bis zu einem Monatsersten außerhalb der Abrechnungseinheit ist: Davor
  // rechnet für sie keine Einheit mit, der Teil bleibt als Rest beim Vermieter.
  const part = warmed(5140600)
  const partTenant = tenantOf('t-zeitweise', 'zeitweise', 'Mieter der zeitweise ausgenommenen Wohnung', `${year}-${String(part.int(2, 9)).padStart(2, '0')}-01`, null)
  if (like && areaItem && partTenant && part.chance(0.5)) {
    units.push({ ...like, id: 'zeitweise', name: 'Zeitweise außerhalb', participates: false, selfUsed: false, usageChanges: [{ from: partTenant.start, usage: 'vermietet' }], localRents: units[0]?.localRents ?? [] })
    tenancies = [...tenancies, partTenant]
    costItems = [...costItems, { ...areaItem, id: 'nur-zeitweise', description: 'Nur die zeitweise ausgenommene Wohnung', participantUnitIds: ['zeitweise'] },
      { ...areaItem, id: 'nur-zeitweise-einheiten', description: 'Nur die zeitweise ausgenommene Wohnung, nach Einheiten', key: 'units', participantUnitIds: ['zeitweise'] }]
  }
  // #1405 (Wohnung mit Zimmern hinter dem Hauptzähler) steht nicht hier, sondern in `ownershipEdgeStock`.
  // #1408: hinter dem Hauptzähler eine selbstgenutzte Wohnung ohne Zähler und eine vermietete mit Zähler, in der der Nachmieter
  // einzieht, bevor der Vormieter auszieht.
  const twice = warmed(2140800)
  const month = String(twice.int(4, 9)).padStart(2, '0')
  const [leaving, coming] = [tenantOf('t-doppelt-1', 'doppelt', 'Vormieter', `${year - 2}-01-01`, `${year}-${month}-${twice.some(['15', '28'])}`), tenantOf('t-doppelt-2', 'doppelt', 'Nachmieter', `${year}-${month}-01`, `${year}-11-30`)]
  if (like && meterLike && leaving && coming && hasMain && twice.chance(0.5)) {
    units.push({ ...like, id: 'doppelt', name: 'Wohnung mit Überschneidung', localRents: [], usageChanges: [] },
      { ...like, id: 'eigen-ohne', name: 'Eigene Wohnung ohne Zähler', participates: false, selfUsed: true, selfPersons: 2, localRents: [], usageChanges: [] })
    tenancies = [...tenancies, leaving, coming]
    meters = [...meters, { ...meterLike, id: 'z-doppelt', unitId: 'doppelt', name: 'Wohnung mit Überschneidung' }]
    // Abgelesen bis zum Auszug des Nachmieters am 30.11.: Der Zähler deckt jeden bewohnten Tag, aber nicht das ganze Jahr.
    readings = [...readings, { meterId: 'z-doppelt', date: before, value: 100 }, { meterId: 'z-doppelt', date: `${year}-11-30`, value: 100 + twice.int(10, 40) }]
  }
  return { source: { ...base.source, units, tenancies, properties, meters, readings, costItems } as BranchStock, year, bought, sold }
}

// ---------- Umsatzsteuer auf die Miete ----------

// Ein Haus mit ein bis zwei Gewerbeeinheiten, deren Mieter zur Umsatzsteuer optiert haben (§ 9 UStG), und einer Wohnung
// ohne Steuer; der Vermieter ist regelbesteuert. Die Steuer kommt zur Miete hinzu oder steckt in ihr, die Beträge sind
// krumm (damit Runden und Abschneiden sich unterscheiden), die Staffeln haben eine Stufe im Jahr, und ein Mietverhältnis
// beginnt oder endet mitten im Monat.
export function vatStock(seed: number): { source: BranchStock, year: number } {
  const { int, chance } = dice(seed, 316)
  const year = 2024 + (seed % 5)
  const key = periodKey(`${year}-01`)
  const units: Unit[] = []
  const tenancies: Tenancy[] = []
  for (let i = 0, n = int(1, 2); i < n; i++) {
    units.push(selfUnit(`g${i}`, int(40, 200), { kind: 'gewerbe' }))
    const partial = chance(0.5)
    const start = partial && chance(0.5) ? iso(Date.UTC(year, int(0, 10), int(2, 27))) : '2020-01-01'
    const end = partial && start === '2020-01-01' ? iso(Date.UTC(year, int(1, 11), int(2, 27))) : null
    const from = start.slice(0, 7)
    const step = `${year}-${String(int(2, 12)).padStart(2, '0')}`
    tenancies.push({
      ...selfTenancy(`t-g${i}`, `g${i}`, start, end), persons: 0, personHistory: [{ from: start, persons: 0 }],
      baseRents: [{ from, monthlyCents: int(50001, 299999) }, ...(chance(0.5) && step > from ? [{ from: step, monthlyCents: int(50001, 299999) }] : [])],
      prepayments: [{ from, monthlyCents: int(5001, 39999) }],
      // Weitere Bestandteile der Miete: Heizvorauszahlung, Pauschale, Stellplatz als eigener Posten.
      ...(chance(0.5) ? { heatingPrepayments: [{ from, monthlyCents: int(3001, 14999) }] } : {}),
      ...(chance(0.3) ? { flatRates: [{ from, monthlyCents: int(1001, 8999) }] } : {}),
      ...(chance(0.4) ? { parking: 'separate' as const, parkingRents: [{ from, monthlyCents: int(3001, 8999) }] } : {}),
      // Die Staffel der Steuer: Option von Beginn an, bei einem Teil mit einer späteren Stufe im Jahr (die Option endet,
      // oder die Steuer steckt ab dann im Betrag statt hinzuzukommen).
      vat: [
        { from, treatment: 'opted', onTop: chance(0.6) ? 'yes' : 'no', amountsBasis: 'net', optedAreaM2: null, endReason: null, consentOn: null },
        ...(chance(0.4) && step > from ? [chance(0.5)
          ? { from: step, treatment: 'exempt' as const, onTop: 'no' as const, amountsBasis: 'net' as const, optedAreaM2: null, endReason: 'withdrawn' as const, consentOn: null }
          : { from: step, treatment: 'opted' as const, onTop: chance(0.5) ? 'yes' as const : 'no' as const, amountsBasis: 'net' as const, optedAreaM2: null, endReason: null, consentOn: null }] : []),
      ],
    })
  }
  units.push(selfUnit('w0', int(40, 110), { kind: 'wohnung' }))
  tenancies.push({ ...selfTenancy('t-w0', 'w0', '2020-01-01', null), baseRents: [{ from: '2020-01', monthlyCents: int(40000, 90000) }], prepayments: [{ from: '2020-01', monthlyCents: int(5000, 20000) }] })
  const costItems: CostItem[] = [
    { id: 'grundsteuer', propertyId: P, period: key, category: 'Grundsteuer', description: 'Grundsteuer', amountCents: int(30000, 90000), key: 'area' },
    { id: 'hauswart', propertyId: P, period: key, category: 'Hauswart', description: 'Hauswart', amountCents: 119000, key: 'area', inputVatCents: 19000 },
  ]
  return { source: { properties: [property()], units, tenancies, costItems, meters: [], readings: [], payments: [], closedSettlements: [], landlordVatStatus: [{ from: '2015-01-01', status: 'regular' }] }, year }
}

// ---------- Etagenheizungen auf Vertrag des Vermieters ----------

// Je Wohnung eine Gastherme, der Gasvertrag läuft auf den Vermieter (§ 5 Abs. 1 Satz 2 CO2KostAufG): je Wohnung eine
// Gasrechnung mit Ausstoß und CO₂-Kosten und eine Position als Direktzuordnung. Eingestuft wird über die vermieteten
// Wohnungen mit Rechnung zusammen. Dazu Mieterwechsel mit Leerstand, eine selbstgenutzte und eine Wohnung ohne Rechnung.
export function perUnitStock(seed: number): { source: BranchStock, year: number } {
  const { int, chance } = dice(seed, 238)
  const year = 2024 + (seed % 5)
  const key = periodKey(`${year}-01`)
  const units: Unit[] = []
  const tenancies: Tenancy[] = []
  const costItems: CostItem[] = []
  const deliveries: FuelDelivery[] = []
  for (let i = 0, n = int(2, 4); i < n; i++) {
    const id = `w${i}`
    const kind = i === 0 ? 0 : int(0, 4)
    units.push(selfUnit(id, int(40, 110), kind === 3 ? { participates: false, selfUsed: true, selfPersons: 2 } : {}))
    const tenant = (start: string, end: string | null): void => { tenancies.push({ ...selfTenancy(`t${tenancies.length}`, id, start, end), prepayments: [{ from: '2020-01', monthlyCents: int(8000, 25000) }], baseRents: [{ from: '2020-01', monthlyCents: int(40000, 90000) }] }) }
    if (kind === 0) tenant('2020-01-01', null)
    else if (kind === 1) { const e = iso(Date.UTC(year, int(1, 9), int(1, 28))); tenant('2020-01-01', e); tenant(addDays(e, int(1, 70)), null) } else if (kind === 2) tenant(iso(Date.UTC(year, int(1, 9), int(2, 28))), null)
    // Eine Wohnung ohne Gasrechnung im Jahr (kind 4) zählt bei der Einstufung nicht.
    if (kind === 4) { tenant('2020-01-01', null); continue }
    const kg = int(800, 4000)
    deliveries.push(selfDelivery({ id: `d-${id}`, plantId: 'hp', unitId: id, label: `Gas ${id}`, energyKwh: null, emissionsKg: kg, co2CostCents: Math.round(kg * 7.4) + int(0, 99), fixedCents: null }, year))
    costItems.push({ id: `gas-${id}`, propertyId: P, period: key, category: HEATING_CATEGORY, description: `Gas ${id}`, amountCents: int(60000, 250000), key: 'direct', directUnitId: id, heatingPlantId: 'hp', heatingPart: 'fuel', fuelDeliveryId: `d-${id}` })
  }
  costItems.push({ id: 'grundsteuer', propertyId: P, period: key, category: 'Grundsteuer', description: 'Grundsteuer', amountCents: int(30000, 90000), key: 'area' })
  const plant = selfPlant('hp', year, { name: 'Gasthermen', method: 'manual', supply: 'perUnit', selfSpans: [], units: units.map((u) => ({ unitId: u.id, heatedAreaM2: null, volumeM3: null })), ...(chance(0.3) ? { gmodg43InstalledOn: `${year - 1}-03-01` } : {}) })
  return { source: { properties: [property()], units, tenancies, costItems, meters: [], readings: [], payments: [], closedSettlements: [], heatingPlants: [plant], fuelDeliveries: deliveries }, year }
}

// ---------- Ratenvereinbarung über einen Mietrückstand ----------

// Ein Mieter zahlt einige Monate nicht; danach wird der Rückstand in Raten vereinbart (docs/entwicklung/kaution-raten.md,
// „Stundung in der Tilgung“). Die Zahlungen danach kommen ohne Bestimmung an beliebigen Tagen, vor und nach den
// Fälligkeitstagen der Raten, mal die Miete, mal Miete und Rate, mal nur ein Teil: Jede tilgt anders als ohne Vereinbarung.
export function installmentStock(seed: number): { source: BranchStock, year: number } {
  const { int, chance } = dice(seed, 988)
  const year = 2024 + (seed % 5)
  const key = periodKey(`${year}-01`)
  const month = (m: number): string => `${year}-${String(m).padStart(2, '0')}`
  const rent = int(40000, 90000)
  const prepayment = int(8000, 20000)
  const soll = rent + prepayment
  const tenancies: Tenancy[] = [
    { ...selfTenancy('t0', 'w0', '2020-01-01', chance(0.2) ? `${month(int(9, 12))}-15` : null), baseRents: [{ from: '2020-01', monthlyCents: rent }], prepayments: [{ from: '2020-01', monthlyCents: prepayment }] },
    { ...selfTenancy('t1', 'w1', '2020-01-01', null), baseRents: [{ from: '2020-01', monthlyCents: int(40000, 90000) }], prepayments: [{ from: '2020-01', monthlyCents: int(8000, 20000) }] },
  ]
  // Rückstand: zwei bis drei Monate von Februar bis April bleiben offen oder nur zum Teil gezahlt.
  const missed = [2, 3, 4].filter(() => chance(0.75)).slice(0, 3)
  if (missed.length === 0) missed.push(3)
  const partly = new Map(missed.map((m) => [m, chance(0.3) ? int(1, soll - 1) : 0]))
  const payments: BranchStock['payments'] = []
  const pay = (date: string, amountCents: number): void => { payments.push({ id: `p${String(payments.length).padStart(3, '0')}`, tenancyId: 't0', date, amountCents, kind: 'rent' }) }
  for (let m = 1; m <= 4; m++) { const part = partly.get(m); if (part === undefined) pay(`${month(m)}-0${int(1, 5)}`, soll); else if (part > 0) pay(`${month(m)}-0${int(1, 5)}`, part) }
  const created = `${month(5)}-${String(int(1, 20)).padStart(2, '0')}`
  const months = missed.map((m) => ({ month: month(m), cents: soll - (partly.get(m) ?? 0) }))
  const totalCents = months.reduce((a, m) => a + m.cents, 0)
  // Zwei bis acht Raten ab Juli; bei vielen reichen sie ins Folgejahr, und am Jahresende ist noch ein Teil gestundet.
  const count = int(2, 8)
  const due = (k: number): string => (7 + k <= 12 ? month(7 + k) : `${year + 1}-${String(7 + k - 12).padStart(2, '0')}`)
  const rates = Array.from({ length: count }, (_, k) => ({ dueOn: `${due(k)}-${String(int(1, 28)).padStart(2, '0')}`, cents: k === count - 1 ? totalCents - Math.floor(totalCents / count) * (count - 1) : Math.floor(totalCents / count) }))
  // Ab Mai: jede Zahlung an einem beliebigen Tag, mit oder ohne Rate, manchmal ein Monat ganz aus. Im Juni kommt immer
  // eine: Sie liegt nach der Vereinbarung und vor der ersten Rate und tilgt deshalb die laufende Miete.
  for (let m = 5; m <= 12; m++) {
    const r = m === 6 ? int(1, 9) : int(0, 9)
    if (r === 0) continue
    const rate = rates.find((x) => x.dueOn.startsWith(month(m)))
    pay(`${month(m)}-${String(int(1, 28)).padStart(2, '0')}`, r <= 2 ? soll : r <= 7 ? soll + (rate?.cents ?? 0) : int(1, soll))
    if (rate && r === 3) pay(`${month(m)}-${String(int(1, 28)).padStart(2, '0')}`, rate.cents)
  }
  const costItems: CostItem[] = [{ id: 'grundsteuer', propertyId: P, period: key, category: 'Grundsteuer', description: 'Grundsteuer', amountCents: int(30000, 90000), key: 'area' }]
  return {
    source: {
      properties: [property()], units: [selfUnit('w0', int(40, 110)), selfUnit('w1', int(40, 110))], tenancies, costItems, meters: [], readings: [], payments, closedSettlements: [],
      installmentPlans: [{ id: 'raten', tenancyId: 't0', subject: 'arrears', agreedOn: created, createdOn: created, totalCents, rates, months, acceleration: false }],
    },
    year,
  }
}

// ---------- Vorauszahlungen im Saldo einer abgeschlossenen Abrechnung ----------

// Ein Mieter, der mietfrei wohnt und nur die Nebenkosten trägt (Vorauszahlung und Heizvorauszahlung, keine Kaltmiete:
// sonst tilgte jede Zahlung erst die Vorauszahlungen und ließe die Miete offen), zahlt im Jahr weniger als vereinbart; die Abrechnung setzt das
// Gezahlte an (Jahreskorrektur) und wird abgeschlossen, der Rest steckt damit in ihrer Nachzahlung (#790). Der Mieter
// zieht zum Jahresende aus. Im Folgejahr kommt eine Zahlung ohne Bestimmung: Sie findet keine fällige und keine künftige
// Miete und tilgt deshalb die Vorauszahlungen im Saldo der Abrechnung, älteste zuerst, je Monat die Vorauszahlung vor der
// Heizvorauszahlung, höchstens bis zur Anrechnung.
export function absorbedStock(seed: number): { source: BranchStock, year: number } {
  const { int, chance } = dice(seed, 790)
  const year = 2024 + (seed % 4)
  const key = periodKey(`${year}-01`)
  const [prepayment, heating] = [int(8000, 20000), int(4000, 12000)]
  const paidShare = int(3, 9) / 12
  const tenancies: Tenancy[] = [
    {
      ...selfTenancy('t0', 'w0', '2020-01-01', `${year}-12-31`), baseRents: [], prepayments: [{ from: '2020-01', monthlyCents: prepayment }],
      heatingPrepayments: [{ from: '2020-01', monthlyCents: heating }],
      // Angesetzt wird, was gezahlt ist: ein Teil der vereinbarten Vorauszahlungen.
      prepaymentOverrides: { [key]: Math.round(12 * prepayment * paidShare) },
    },
    { ...selfTenancy('t1', 'w1', '2020-01-01', null), baseRents: [{ from: '2020-01', monthlyCents: int(40000, 90000) }], prepayments: [{ from: '2020-01', monthlyCents: int(8000, 20000) }] },
  ]
  const costItems: CostItem[] = [
    { id: 'grundsteuer', propertyId: P, period: key, category: 'Grundsteuer', description: 'Grundsteuer', amountCents: int(60000, 200000), key: 'area' },
    { id: 'gas', propertyId: P, period: key, category: HEATING_CATEGORY, description: 'Gas', amountCents: int(100000, 300000), key: 'area' },
  ]
  const payments: BranchStock['payments'] = []
  // Im Jahr: jeden Monat nur ein Teil der Vorauszahlungen.
  for (let m = 1; m <= 12; m++) payments.push({ id: `p${String(m).padStart(2, '0')}`, tenancyId: 't0', date: `${year}-${String(m).padStart(2, '0')}-03`, amountCents: Math.round((prepayment + heating) * paidShare), kind: 'rent' })
  const open: BranchStock = { properties: [property()], units: [selfUnit('w0', int(40, 110)), selfUnit('w1', int(40, 110))], tenancies, costItems, meters: [], readings: [], payments, closedSettlements: [] }
  const period = periodsBetween(CALENDAR_RULES, `${year}-01-01`, `${year}-01-01`)[0]
  if (!period) throw new Error('kein Zeitraum')
  const settled = computeSettlement(snapshotFor(open, P, period), { asOf: BRANCH_STOCK_TODAY })
  const stored: unknown = JSON.parse(JSON.stringify(stampFrozen({ ...settled, letters: {} }, '0.29.0')))
  const closedSettlements = [{ id: `abschluss-${key}`, propertyId: P, period: key, closedAt: `${year + 1}-03-01T10:00:00.000Z`, sentAt: `${year + 1}-03-05`, ...frozenSettlementOf(stored), settlement: stored }]
  // Nach dem Abschluss: eine Zahlung ohne Bestimmung bis zur Höhe des Offenen, manchmal zwei.
  const late = [{ id: 'p-spaet', tenancyId: 't0', date: `${year + 1}-0${int(4, 9)}-1${int(0, 9)}`, amountCents: int(1, Math.round(12 * (prepayment + heating) * (1 - paidShare))), kind: 'rent' as const },
    ...(chance(0.4) ? [{ id: 'p-spaet2', tenancyId: 't0', date: `${year + 1}-10-2${int(0, 8)}`, amountCents: int(1, 3 * (prepayment + heating)), kind: 'rent' as const }] : [])]
  return { source: { ...open, payments: [...payments, ...late], closedSettlements } as BranchStock, year }
}

// Hauptzähler mit fehlenden Messwerten in eigenen und vermieteten Wohnungen, Boilern und Warmwasser (#1469 bis #1474, meterGapStock.ts).
export function meterGapBranch(seed: number): { source: BranchStock, year: number } {
  const year = 2024 + (seed % 5)
  return { source: meterGapStock(seed, { propertyId: P, year }).source as BranchStock, year }
}

// Lücke nur am eigenen Warmwasserzähler (#1474), Wohnung ohne Personen am Allgemeinverbrauch (#1475).
export function meterGapEdgeBranch(seed: number): { source: BranchStock, year: number } {
  const year = 2024 + (seed % 5)
  return { source: meterGapEdge(seed, P, year) as BranchStock, year }
}

// Frühere und abgelöste Zähler, an denen Geld hängt (#1471): beim Kaltwasser an der eigenen Wohnung, beim Warmwasser am Hauptzähler (dort
// hat die eigene Wohnung keinen Zähler). `x1` ist seit Jahren nicht abgelesen, `x2` endet am Vortag des Zeitraums, `x3` beginnt kurz davor,
// bei jedem zweiten Bestand erst Wochen nach dem letzten Stand von `x2` (#1496).
export function formerMeterBranch(seed: number): { source: BranchStock, year: number } {
  const { int } = dice(seed, 1471)
  const year = 2024 + (seed % 5)
  const [before, last] = [`${year - 1}-12-31`, `${year}-12-31`]
  const meter = (id: string, unitId: string | null, type: string) => ({ id, propertyId: P, unitId, type, name: id, unit: 'm³' }) as BranchStock['meters'][number]
  const item = (id: string, over: Record<string, unknown>) => ({ id, propertyId: P, period: `${year}-01`, category: 'Wasser/Abwasser', description: id, amountCents: int(500, 3000) * 100, key: 'meter', meterType: 'kaltwasser', ...over })
  const early = Math.floor(seed / 8) % 2 === 1 ? 60 : 0
  const line = (prefix: string, use: number): [string, string, number][] => [
    [`${prefix}1`, '2018-12-31', 0], [`${prefix}1`, `${year - 3}-06-30`, 90], [`${prefix}2`, '2018-06-30', 0], [`${prefix}2`, addDays(before, -early), 300], [`${prefix}3`, addDays(before, -int(1, 14)), 0], [`${prefix}3`, last, use]]
  const rows: [string, string, number][] = [['h', before, 0], ['h', last, int(250, 400)], ['za', before, 0], ['za', last, int(20, 60)], ['wa', before, 0], ['wa', last, int(10, 30)], ...line('x', int(20, 60)), ...line('w', int(60, 120))]
  return {
    source: {
      properties: [property()], units: [selfUnit('a', int(40, 90)), { ...selfUnit('e', int(40, 90)), participates: false, selfUsed: true, selfPersons: 1 }], tenancies: [selfTenancy('ta', 'a', '2020-01-01', null)],
      costItems: [item('wasser', {}), item('gewaehlt', { meterRest: { referenceMeterId: null, behindMeterIds: null, key: 'standard', unitIds: null, subMeters: [] } }), item('warm', { meterType: 'warmwasser' })],
      meters: [meter('h', null, 'kaltwasser'), meter('za', 'a', 'kaltwasser'), meter('wa', 'a', 'warmwasser'), ...[1, 2, 3].flatMap((n) => [meter(`x${n}`, 'e', 'kaltwasser'), meter(`w${n}`, null, 'warmwasser')])],
      readings: rows.map(([meterId, date, value], i) => ({ id: `r${i}`, meterId, date, value })), payments: [], closedSettlements: [],
    } as unknown as BranchStock,
    year,
  }
}

// Vorwegabzug mit Umbau eines Ladens neben einer Wohnung mit Zimmern: eins kommt im Lauf des Jahres dazu, eins gehört nie zur
// Abrechnung, manchmal ist ein drittes immer dabei (#1468). Nach Einheiten und nach Fläche.
export function roomConversionBranch(seed: number): { source: BranchStock, year: number } {
  const { int, chance, some } = dice(seed, 1468)
  const year = 2024 + (seed % 5)
  const month = (from: number, to: number): string => `${year}-${String(int(from, to)).padStart(2, '0')}-01`
  const away = { participates: false }
  const later = month(3, 11)
  const units = [
    selfUnit('a', int(40, 90), { kind: 'wohnung' }), selfUnit('laden', int(40, 90), { kind: 'gewerbe', kindChanges: [{ from: some([`${year}-12-31`, month(2, 12)]), kind: 'wohnung' }] }), selfUnit('f', 50, away),
    selfUnit('z1', int(5, 25), { ...away, parentUnitId: 'f', usageChanges: [{ from: later, usage: 'vermietet' }] }), selfUnit('z2', int(5, 25), { ...away, parentUnitId: 'f' }), ...(chance(0.25) ? [selfUnit('z3', int(5, 25), { parentUnitId: 'f' })] : []),
  ]
  const tenant = (unitId: string, start: string): Tenancy => ({ ...selfTenancy(`t-${unitId}`, unitId, start, null), persons: 1, personHistory: [], baseRents: [{ from: start.slice(0, 7), monthlyCents: int(200, 900) * 100 }] })
  const item = (id: string, key: CostItem['key']): CostItem => ({ id, propertyId: P, period: periodKey(`${year}-01`), category: 'Müllbeseitigung', description: id, amountCents: int(300, 2000) * 100, key, commercialShare: { mode: 'percent', basisPoints: some([2500, 4000, 5000]) } } as CostItem)
  return { source: { properties: [property()], units, tenancies: [tenant('a', '2020-01-01'), tenant('laden', '2020-01-01'), tenant('z1', later)], costItems: [item('einheiten', 'units'), item('flaeche', 'area')], meters: [], readings: [], payments: [], closedSettlements: [] }, year }
}

// ---------- Abgeschlossene Abrechnung mit Brennstoffvorrat, danach geändert ----------

// Heizöl mit Anfangs- und Endbestand in einem Haus mit einer vermieteten und einer selbst genutzten Wohnung. Die Abrechnung wird
// abgeschlossen, danach ändert sich die Fläche der eigenen Wohnung: Die Anlage V bleibt beim abgeschlossenen Eigenanteil, auch im
// Hinweis zum Übertrag aus dem Vorrat (#1446).
export function closedFuelStock(seed: number): { source: BranchStock, year: number } {
  const { int, chance } = dice(seed, 1446)
  const year = 2024 + (seed % 4)
  const key = periodKey(`${year}-01`)
  const opening = int(500, 2000)
  const liters = int(1000, 3000)
  const own = { ...selfUnit('s', int(40, 90)), participates: false, selfUsed: true, selfPersons: 1 }
  const open: BranchStock = {
    properties: [property()], units: [selfUnit('w0', int(40, 110)), own], tenancies: [selfTenancy('t0', 'w0', '2020-01-01', null)], meters: [], readings: [], payments: [], closedSettlements: [],
    heatingPlants: [selfPlant('oel', year, { energy: 'oil', method: 'manual', capture: null, selfSpans: [] })],
    heatingPeriodRows: [selfRow({
      heatConsumptionPct: null, waterConsumptionPct: null, dhwMethod: null, stockUnit: 'l', openingQuantity: opening, openingCostCents: opening * int(80, 110), openingEmissionsKg: opening * 2.676, openingCo2Cents: 0,
      openingInvoicedBefore2023: true, openingAlreadySettled: false, closingQuantity: int(200, 1800), closingMeasuredOn: `${year}-12-31`,
    }, year, 'oel')],
    fuelDeliveries: [selfDelivery({ id: 'd', plantId: 'oel', label: 'Heizöl', invoiceDate: `${year}-10-05`, deliveredAt: `${year}-10-01`, invoiceFrom: null, invoiceTo: null, quantity: liters, quantityUnit: 'l', energyKwh: null, emissionsKg: liters * 2.676, co2CostCents: 0 }, year)],
    costItems: [
      { id: 'oel-r', propertyId: P, period: key, category: HEATING_CATEGORY, description: 'Heizöl', amountCents: liters * int(90, 120), key: 'area', heatingPlantId: 'oel', heatingPart: 'fuel', fuelDeliveryId: 'd' },
      { id: 'grundsteuer', propertyId: P, period: key, category: 'Grundsteuer', description: 'Grundsteuer', amountCents: int(30000, 90000), key: 'area' },
    ],
  }
  const period = periodsBetween(CALENDAR_RULES, `${year}-01-01`, `${year}-01-01`)[0]
  if (!period) throw new Error('kein Zeitraum')
  const settled = computeSettlement(snapshotFor(open, P, period), { asOf: BRANCH_STOCK_TODAY })
  const stored: unknown = JSON.parse(JSON.stringify(stampFrozen({ ...settled, letters: {} }, '0.29.0')))
  const closedSettlements = [{ id: `abschluss-${key}`, propertyId: P, period: key, closedAt: `${year + 1}-03-01T10:00:00.000Z`, sentAt: chance(0.5) ? `${year + 1}-03-05` : null, ...frozenSettlementOf(stored), settlement: stored }]
  // Manchmal ändert sich nach dem Abschluss nichts.
  const units = chance(0.2) ? open.units : open.units.map((u) => (u.id === 's' ? { ...u, areaM2: u.areaM2 + int(5, 60) } : u))
  return { source: { ...open, units, closedSettlements } as BranchStock, year }
}

// Verkauft, während Erhaltungsaufwand nach § 82b EStDV verteilt ist, ohne eingetragenes Jahr des Endes (#1521): ein bis drei
// Positionen aus zwei Jahren, manche ganz einer Wohnung zugeordnet, manchmal eine eigene Wohnung. Jeder fünfte Bestand ist
// nicht verkauft, sondern ab dem Folgejahr ganz selbst genutzt; dort ändert sich keine Zahl. Verglichen wird das Jahr des
// Verkaufs oder eines davor oder danach.
export function soldSpreadStock(seed: number): { source: BranchStock, year: number } {
  const { int, chance, some } = dice(seed, 1521)
  const first = 2024 + int(0, 1)
  const end = first + int(0, 3)
  const moved = seed % 5 === 0
  const own = !moved && chance(0.3)
  const usageChanges = moved ? [{ from: `${first + 1}-01-01`, usage: 'eigen' as const }] : []
  const units: Unit[] = ['w1', 'w2'].map((id, i) => ({ id, propertyId: P, name: id, areaM2: int(40, 90), participates: !(own && i === 0), ...(own && i === 0 ? { selfUsed: true, selfPersons: 1 } : {}), usageChanges }))
  const tenancies: Tenancy[] = units.filter((u) => u.participates).map((u) => ({ ...selfTenancy(`t-${u.id}`, u.id, '2020-01-01', moved ? `${first}-12-31` : null), baseRents: [{ from: '2020-01', monthlyCents: int(400, 900) * 100 }] }))
  const costItems: CostItem[] = Array.from({ length: int(1, 3) }, (_, i) => ({
    id: `dach${i}`, propertyId: P, period: periodKey(`${first + (i % 2)}-01`), category: 'Nicht umlagefähig', description: `Dach ${i}`, amountCents: int(100_000, 3_000_000), spreadYears: some([2, 3, 4, 5] as const),
    ...(chance(0.3) ? { key: 'direct' as const, directUnitId: 'w2' } : { key: 'area' as const }),
  }))
  const day = `${end}-${String(int(1, 12)).padStart(2, '0')}-${String(int(1, 28)).padStart(2, '0')}`
  const year = moved ? first + 1 : end + int(-1, 2)
  // Manchmal steht am Objekt noch ein Ende aus der Zeit vor jeder Zahlung; es darf den Verkauf nicht verdecken.
  const older = !moved && chance(0.25) ? { spreadRestYear: first - 1 } : {}
  return {
    source: { properties: [property(moved ? {} : { archivedOn: day, archiveReason: 'verkauft', ...older })], units, tenancies, costItems, meters: [], readings: [], payments: [], closedSettlements: [] },
    year,
  }
}

// Jeder Erzeuger dieser Datei unter einem Namen, für den Vergleich alt gegen neu und die Messung der Abdeckung.
export const BRANCH_STOCKS: Record<string, (seed: number) => { source: BranchStock, year?: number }> = {
  'eigene Heizkostenabrechnung': selfHeatingStock,
  'hälftige Teilung nach § 5a CO2KostAufG': halfSplitStock,
  'Vorwegabzug Gewerbe': commercialStock,
  'abweichende Heizperiode': heatingPeriodStock,
  'Kauf und Verkauf': ownershipStock,
  'Kauf und Verkauf mit Zimmern hinter dem Hauptzähler und Zeit ohne Basis': ownershipEdgeStock,
  'Kauf und Verkauf mit Vorwegabzug Gewerbe': ownershipCommercialStock,
  'Kauf und Verkauf mit verteiltem Rest des Hauptzählers': ownershipRestStock,
  'Hauptzähler mit überschneidenden Mietverhältnissen': overlapMeterStock,
  'Personenschlüssel mit Tagen ohne Einheit und Zimmer ohne Personenzahl': personGapStock,
  'eigene Heizkostenabrechnung mit Mietverhältnissen neben der Nutzung': heatingUserStock,
  'Umbau zwischen Wohnen und Gewerbe mit Zeit außerhalb': conversionBranch,
  'Umbau neben einer Wohnung mit Zimmern außerhalb': roomConversionBranch,
  'Fehlende Angaben bei der eigenen Wohnung': ownDetailsStock,
  'Fehlende Messwerte hinter dem Hauptzähler': meterGapBranch,
  'Lücke am Warmwasserzähler und Wohnung ohne Personen': meterGapEdgeBranch,
  'Frühere und abgelöste Zähler': formerMeterBranch,
  'Umsatzsteuer auf die Miete': vatStock,
  'Etagenheizungen auf Vertrag des Vermieters': perUnitStock,
  'Ratenvereinbarung über einen Mietrückstand': installmentStock,
  'Vorauszahlungen im Saldo einer abgeschlossenen Abrechnung': absorbedStock,
  'Verbilligte Wohnung zeitweise außerhalb der Abrechnung': cheapOutsideStock,
  'Verbilligte Wohnung mit nicht vereinbarten Kosten': cheapNotAgreedStock,
  'Arbeit selbst erledigt und Wohnung zeitweise außerhalb der Abrechnung': caretakerOutsideStock,
  'abgeschlossene Abrechnung mit Brennstoffvorrat': closedFuelStock,
  'Verkauf mit verteiltem Erhaltungsaufwand': soldSpreadStock,
}
