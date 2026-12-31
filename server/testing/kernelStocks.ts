// Bestände für den Vergleichslauf alt gegen neu (#1339, kernelCompare.ts).
import * as calc from '../src/calc.ts'
import * as snapshot from '../src/snapshot.ts'
import * as frozenStand from '../src/frozenStand.ts'
import type { BillingPeriod } from '../../shared/types.ts'
import { HEATING_CATEGORY } from '../../shared/heating.ts'
import { CALENDAR_RULES, calendarYearPeriod, periodKey } from '../../shared/period.ts'
import { selfTenancy, selfUnit } from './selfHeating.ts'
import { makeRng, randomTaxStock, TAX_STOCK_PROPERTY, withPaymentVariety, type TaxSource } from './taxStock.ts'
import { caseCOption } from './vatCases.ts'
import { distributionStock, roomStock } from './distributionStocks.ts'
import { BRANCH_STOCKS, BRANCH_STOCK_TODAY } from './branchStocks.ts'

// Der Bestand, wie `snapshotFor` ihn nimmt.
export type CompareStock = TaxSource
type Loose = Record<string, unknown>

// Der Tag, zu dem beide Seiten rechnen: nach dem letzten Zeitraum der Zufallsbestände (bis 2028), damit jede Frist
// abgelaufen und jede Abrechnungsreife eingetreten ist.
export const COMPARE_TODAY = '2029-03-15'

export const EMPTY_STOCK: CompareStock = { units: [], tenancies: [], costItems: [], meters: [], readings: [], payments: [], closedSettlements: [] }

// Ein Zufallsbestand für den Vergleich, aus dem Startwert: der Bestand der Steuer-Invarianten (Zeiträume jeder Art,
// Anlage ohne, mit eigener und mit getrennter Heizperiode, Öl mit Vorrat, Eigennutzung, Gutschriften, Betriebsstrom) mit
// Zahlungen jeder schiefen Art, Stellplatz und Hauswartvergütung. Dazu, je nach Startwert:
//   - Wasserzähler je Wohnung mit Ablesungen zum Jahresende oder einige Tage daneben, einer Lücke und einem Zählerwechsel;
//     das Wasser wird dann nach Verbrauch verteilt (sonst bliebe die Verbrauchsübersicht leer);
//   - die ersten beiden Zeiträume abgeschlossen, mit Versand und einer Zahlung auf die Abrechnung (sonst gäbe es keine
//     offenen Posten und im Mietkonto keine Abrechnungsreife). Eingefroren wird der Stand des Kerns von heute, beide
//     Seiten lesen denselben. Die meisten Abschlüsse tragen einen Vorbehalt für das Wasser, und die Wasserrechnung
//     ändert sich danach: der Stoff der Nachberechnung.
// Weitere Erzeuger (eigene Heizkostenabrechnung, § 5a, Gewerbe, Zimmer) bringt Schritt 3 des Umbaus.
export function baseCompareStock(seed: number): CompareStock {
  const base = randomTaxStock(makeRng(seed * 7919 + 1339))
  let stock = withPaymentVariety(base.source, seed, { extras: true })
  const rnd = makeRng(seed * 31337 + 7)
  if (seed % 3 === 0) stock = withWaterMeters(stock, rnd)
  // Je acht Startwerte abwechselnd mit und ohne Abschlüsse, damit jede der acht Dateien der CI beides bekommt.
  if (Math.floor(seed / 8) % 2 === 0) stock = withClosedPeriods(stock, base.periods.slice(0, 2), rnd)
  return stock
}

// Eine Wohnung im Kalenderjahr, die Heizung mit eigener Heizperiode ab Mai, 1.460 € Heizung und 365 € Grundsteuer im Jahr: der Einzug
// und der Wechsel der Heizperiode sagen, welche Lage beim Vorschlag nach § 560 entsteht (#1465, #1466).
export function heatingPeriodStock(start: string, periodChanges: string[]): CompareStock {
  const item = (id: string, key: string, amountCents: number, over: Loose): Loose =>
    ({ id, propertyId: 'objekt-1', period: periodKey(key), category: HEATING_CATEGORY, description: id, amountCents, key: 'area', heatingPlantId: 'hp', heatingPart: 'fuel', ...over })
  return {
    properties: [{ id: 'objekt-1', kind: 'mfh', cableBuiltBeforeDec2021: null, periodRules: CALENDAR_RULES }],
    units: [selfUnit('a', 60)], tenancies: [{ ...selfTenancy('N', 'a', start, null), prepayments: [{ from: start.slice(0, 7), monthlyCents: 15000 }] }],
    costItems: [
      item('heizung', '2024-05', 146000, { serviceFrom: '2024-05-01', serviceTo: '2025-04-30', taxYear: 2025 }),
      ...(periodChanges.length > 0 ? [item('heizung-rest', '2025-05', 68000, { serviceFrom: '2025-05-01', serviceTo: '2025-12-31' })] : []),
      item('grundsteuer', '2025-01', 36500, { category: 'Grundsteuer', heatingPlantId: undefined, heatingPart: undefined }),
    ],
    meters: [], readings: [], payments: [], closedSettlements: [],
    heatingPlants: [{
      id: 'hp', propertyId: 'objekt-1', name: '', method: 'manual', source: 'building', energy: 'gas', devicesRemote: 'unknown', devicesInstalledAfter2021: 'unknown', newDevicesInstall: null,
      units: null, periodStartMonth: 5, periodChanges, separateSpans: [], separateSettlement: false, changeSplit: 'time', hotWater: 'none',
    }],
  } as unknown as CompareStock
}

// Kesseltausch am 01.07.2025: alte Anlage mit der Heizperiode Mai bis April, die neue im Kalenderjahr (#1481).
export function plantSwapStock(): CompareStock {
  const stock = heatingPeriodStock('2020-01-01', []) as unknown as Loose & { heatingPlants: Loose[]; costItems: Loose[] }
  const [old] = stock.heatingPlants
  const [heating] = stock.costItems
  return { ...stock, heatingPlants: [{ ...old, endsOn: '2025-06-30' }, { ...old, id: 'hp2', periodStartMonth: null, endsOn: null, replacesPlantId: 'hp' }],
    costItems: [...stock.costItems, { ...heating, id: 'heizung-neu', description: 'heizung-neu', period: periodKey('2025-01'), amountCents: 61000, heatingPlantId: 'hp2', serviceFrom: '2025-07-01', serviceTo: '2025-12-31' }] } as unknown as CompareStock
}
// Kesseltausch am 01.07.2025, beide Anlagen im Kalenderjahr, und nur die alte hat Kosten (#1485).
export function plantEndStock(): CompareStock {
  const stock = plantSwapStock() as unknown as Loose & { heatingPlants: Loose[]; costItems: Loose[] }
  return { ...stock, heatingPlants: stock.heatingPlants.map((p) => ({ ...p, periodStartMonth: null })),
    costItems: stock.costItems.filter((c) => c.id !== 'heizung-neu').map((c) => (c.id === 'heizung' ? { ...c, period: periodKey('2025-01'), amountCents: 85100, serviceFrom: '2025-01-01', serviceTo: '2025-06-30' } : c)) } as unknown as CompareStock
}
// Tausch am 01.01.2026 in der Heizperiode Mai bis April, beide Anlagen getrennt abgerechnet: 860 € und 600 € (#1500).
export function separateSwapStock(endsOn = '2025-12-31'): CompareStock {
  const stock = heatingPeriodStock('2020-01-01', []) as unknown as Loose & { heatingPlants: Loose[]; costItems: Loose[] }
  const own = { periodStartMonth: 5, separateSettlement: true, separateSpans: [{ from: '2025-05', until: null }] }
  const heating = { ...stock.costItems.find((c) => c.id === 'heizung'), period: periodKey('2025-05'), serviceFrom: undefined, serviceTo: undefined }
  return { ...stock, heatingPlants: stock.heatingPlants.flatMap((p) => [{ ...p, ...own, endsOn }, { ...p, ...own, id: 'hp2', endsOn: null, replacesPlantId: p.id }]),
    costItems: [...stock.costItems.filter((c) => c.id !== 'heizung'), { ...heating, amountCents: 86000 }, { ...heating, id: 'heizung-neu', description: 'heizung-neu', amountCents: 60000, heatingPlantId: 'hp2' }] } as unknown as CompareStock
}
// Müll nach Personen, die Wohnung stand bis zum Einzug zweier Personen am 01.07.2025 leer (#1511).
export function vacantBeforeStock(): CompareStock {
  const stock = heatingPeriodStock('2020-01-01', []) as unknown as Loose & Record<'units' | 'tenancies' | 'costItems', Loose[]>
  const moved = { ...stock.tenancies[0], id: 'M', unitId: 'b', tenantName: 'M', persons: 2, start: '2025-07-01', personHistory: [{ from: '2025-07-01', persons: 2 }] }
  const waste = { ...stock.costItems.find((c) => c.id !== 'heizung'), id: 'muell', category: 'Müllabfuhr', description: 'muell', amountCents: 60000, key: 'persons' }
  return { ...stock, heatingPlants: [], units: [...stock.units, selfUnit('b', 60)], tenancies: [...stock.tenancies, moved], costItems: [waste] } as unknown as CompareStock
}
// 850 € Miete im Jahr 2025, je am 3. bezahlt, und eine Rückgabe, die ihren Monat nennt (#1532): die Junimiete am selben Tag, die
// Junimiete nach der Julimiete (die Mieten ohne Monat), die Dezembermiete im Januar oder
// 1.400 € ohne Monat für März und April, neben 300 €, die den April nennen, zurück nach der Maimiete.
export const NAMED_RETURN_LABEL = 'Rückgabe einer Miete mit Monat'
export const NAMED_RETURNS = ['sameDay', 'afterJuly', 'overNewYear', 'sameAmount'] as const
export function namedReturnStock(which: (typeof NAMED_RETURNS)[number]): CompareStock {
  const stock = heatingPeriodStock('2025-01-01', []) as unknown as Loose & Record<'tenancies', Loose[]>
  const pay = (id: string, date: string, amountCents: number, designatedMonth?: string): Loose =>
    ({ id, tenancyId: 'N', date, amountCents, kind: 'rent', ...(designatedMonth === undefined ? {} : { designatedMonth }) })
  const rents = (count: number, named: boolean): Loose[] => Array.from({ length: count }, (_, k) => `${2025 + Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, '0')}`)
    .map((month) => pay(`miete-${month}`, `${month}-03`, 85000, named ? month : undefined))
  const payments = which === 'sameDay' ? [...rents(6, true), pay('zurueck', '2025-06-03', -85000, '2025-06')]
    : which === 'afterJuly' ? [...rents(7, false), pay('zurueck', '2025-07-10', -85000, '2025-06')]
      : which === 'sameAmount' ? [...rents(2, true), pay('teil', '2025-04-03', 30000, '2025-04'), pay('beide', '2025-04-20', 140000), pay('mai', '2025-05-03', 85000, '2025-05'), pay('zurueck', '2025-05-10', -140000, '2025-04')]
      : [...rents(13, true), pay('zurueck', '2026-01-10', -85000, '2025-12')]
  return { ...stock, tenancies: stock.tenancies.map((t) => ({ ...t, baseRents: [{ from: '2025-01', monthlyCents: 70000 }] })), payments } as unknown as CompareStock
}
// Derselbe Tausch, und nur eine der beiden rechnet getrennt ab (#1506): die neue oder die alte.
export function halfSeparateSwapStock(separate: 'new' | 'old'): CompareStock {
  const stock = separateSwapStock() as unknown as Loose & { heatingPlants: Loose[] }
  return { ...stock, heatingPlants: stock.heatingPlants.map((p) => ((p.id === 'hp2') === (separate === 'new') ? p : { ...p, separateSettlement: false, separateSpans: [] })) } as unknown as CompareStock
}
// Etagenheizungen im Rumpf Januar bis Juni 2025, gekennzeichnet nur das Gas der einen Wohnung (#1504).
export function shortUnmarkedStock(): CompareStock {
  const stock = heatingPeriodStock('2020-01-01', []) as unknown as Loose & Record<'properties' | 'units' | 'tenancies' | 'heatingPlants' | 'costItems', Loose[]>
  const heating = { ...stock.costItems.find((c) => c.id === 'heizung'), period: periodKey('2025-01'), taxYear: undefined, amountCents: 170000, key: 'direct', serviceFrom: '2025-01-01', serviceTo: '2025-06-30' }
  return { ...stock, properties: stock.properties.map((p) => ({ ...p, periodRules: { startMonth: 1, changes: ['2025-07'] } })), units: [...stock.units, selfUnit('b', 60)],
    tenancies: [...stock.tenancies, { ...stock.tenancies[0], id: 'M', unitId: 'b', tenantName: 'M' }], heatingPlants: stock.heatingPlants.map((p) => ({ ...p, periodStartMonth: null, supply: 'perUnit' })),
    costItems: [...stock.costItems.filter((c) => c.id !== 'heizung'), { ...heating, directUnitId: 'a', heatingPart: undefined }, { ...heating, id: 'heizung-b', directUnitId: 'b', heatingPart: 'fuel' }] } as unknown as CompareStock
}
// Zentrale Heizung im Rumpf Januar bis Juni 2025, zwei Wohnungen: 3.300 € Gas ohne Angabe neben 100 € gekennzeichnetem Brennstoff (#1551).
// `undated`: Der Position fehlt der Leistungszeitraum, ohne Angabe oder als Wartung.
export function partlyMarkedStock(undated?: 'open' | 'operating'): CompareStock {
  const stock = shortUnmarkedStock() as unknown as Loose & Record<'heatingPlants' | 'costItems', Loose[]>
  const heating = { ...stock.costItems.find((c) => c.id === 'heizung-b'), key: 'area', directUnitId: undefined }
  return { ...stock, heatingPlants: stock.heatingPlants.map((p) => ({ ...p, supply: undefined })),
    costItems: [...stock.costItems.filter((c) => c.category !== HEATING_CATEGORY), { ...heating, id: 'gas', description: 'gas', amountCents: 330000, heatingPart: undefined, ...(undated ? { serviceFrom: undefined, serviceTo: undefined } : {}), ...(undated === 'operating' ? { heatingPart: 'operating' } : {}) }, { ...heating, id: 'abschlag', description: 'abschlag', amountCents: 10000 }] } as unknown as CompareStock
}
// Heizung nach § 43 GModG, gekennzeichnet nur eine Gutschrift von 50 € (#1505).
export function creditOnlyStock(): CompareStock {
  const { stock } = branchCase('hälftige Teilung nach § 5a CO2KostAufG', 1)
  return { ...stock, costItems: stock.costItems.flatMap((c) => (c.heatingPart === 'fuel'
    ? [{ ...c, heatingPart: undefined, fuelDeliveryId: null }, { ...c, id: `${c.id}-gut`, description: 'Gutschrift', amountCents: -5000, fuelDeliveryId: null }] : [c])) } as unknown as CompareStock
}
// Dieselbe Heizung, an der die Gasrechnung als Betrieb steht und nichts als Brennstoff (#1623); `open`: dazu eine Position ohne Angabe, in Cent.
export function operatingOnlyStock(open: number | null = null, supply: 'central' | 'perUnit' = 'central'): CompareStock {
  const { stock } = branchCase('hälftige Teilung nach § 5a CO2KostAufG', 1)
  const direct = supply === 'perUnit' ? { key: 'direct', directUnitId: 'a' } : {}
  const gas = stock.costItems.filter((c) => c.heatingPart === 'fuel').map((c) => ({ ...c, ...direct, heatingPart: 'operating', fuelDeliveryId: null }))
  return { ...stock, heatingPlants: stock.heatingPlants?.map((p) => ({ ...p, supply })), fuelDeliveries: stock.fuelDeliveries?.map((d) => ({ ...d, ...(supply === 'perUnit' ? { unitId: 'a' } : {}), gridFeeCents: null, bioCostCents: null })),
    costItems: [...stock.costItems.filter((c) => c.heatingPart !== 'fuel'), ...gas, ...(open === null ? [] : gas.map((c) => ({ ...c, id: `${c.id}-offen`, description: 'Klein', amountCents: open, heatingPart: undefined })))] } as unknown as CompareStock
}
// Dieselbe Heizung ohne Angabe am Gas, daneben Strom nur für Wohnung a; Wohnung b steht leer (#1626). `part`: der Strom als Betrieb gekennzeichnet oder auch ohne Angabe;
// `credit`: mit der Gutschrift als einziger gekennzeichneter Position; ohne `co2` fehlen die CO₂-Angaben, dann bleiben nur die Netzentgelte zu teilen.
export function mixedKeysStock(part: 'operating' | 'open' = 'operating', credit = false, co2 = true): CompareStock {
  const stock = creditOnlyStock()
  return { ...stock, tenancies: stock.tenancies.filter((t) => t.unitId !== 'b'), ...(co2 ? {} : { fuelDeliveries: stock.fuelDeliveries?.map((d) => ({ ...d, emissionsKg: null, co2CostCents: null })) }),
    costItems: stock.costItems.flatMap((c) => (c.description === 'Gutschrift' ? (credit ? [c] : [])
      : c.description === 'Gas' ? [c, { ...c, id: `${c.id}-strom`, description: 'Strom', amountCents: 300000, key: 'direct', directUnitId: 'a', heatingPart: part === 'open' ? undefined : part }] : [c])) } as unknown as CompareStock
}
// Dieselbe Heizung ohne eine Angabe an den Positionen, und die Lieferungen nennen CO₂-Kosten von 0 € (#1626).
export function zeroCostStock(): CompareStock {
  const stock = mixedKeysStock('open')
  return { ...stock, fuelDeliveries: stock.fuelDeliveries?.map((d) => ({ ...d, co2CostCents: 0, gridFeeCents: null, bioCostCents: null })) } as unknown as CompareStock
}
// Messdienst ohne Einzelbeträge (#1626): Seine Rechnung trägt „Messdienst, Ablesung, Geräte“, daneben Gas nur für Wohnung a ohne Angabe; `marked`: das Gas als Brennstoff.
export function servicePartsStock(marked = false): CompareStock {
  const stock = shortServiceStock() as unknown as Draft
  return { ...stock, costItems: stock.costItems.map((c) => (c.id === 'gas' ? { ...c, heatingPart: 'metering', serviceFrom: '2025-01-01', serviceTo: '2025-06-30' } : c.id === 'abschlag' ? { ...c, key: 'direct', directUnitId: stock.tenancies[0]?.unitId, amountCents: 60000, heatingPart: marked ? 'fuel' : undefined } : c)) } as unknown as CompareStock
}
// Dieselbe Heizung, deren Lieferungen 50.000 € Netzentgelte nennen, mehr als die Gasrechnung (#1624); `perUnit`: als Etagenheizung der Wohnung a.
export function gridExceedsStock(supply: 'central' | 'perUnit' = 'central', gridFeeCents = 5000000): CompareStock {
  const { stock } = branchCase('hälftige Teilung nach § 5a CO2KostAufG', 1)
  const flat = supply === 'perUnit'
  return { ...stock, heatingPlants: stock.heatingPlants?.map((p) => ({ ...p, supply })), fuelDeliveries: stock.fuelDeliveries?.map((d) => ({ ...d, ...(flat ? { unitId: 'a' } : {}), gridFeeCents })),
    costItems: stock.costItems.map((c) => (flat && c.heatingPart === 'fuel' ? { ...c, key: 'direct', directUnitId: 'a' } : c)) } as unknown as CompareStock
}
// Dieselbe Heizung, gekennzeichnet nur 1 € und weniger als die CO₂-Kosten (#1540).
export function smallMarkedStock(): CompareStock {
  const stock = creditOnlyStock()
  return { ...stock, costItems: stock.costItems.map((c) => (c.description === 'Gutschrift' ? { ...c, description: 'Nachtrag', amountCents: 100 } : c)) } as unknown as CompareStock
}
// Dieselbe kleine Rechnung mit der Lieferung verknüpft: Der CO₂-Abzug fehlt weiter, der Hinweis nennt die Rechnung ohne Angabe.
export function smallLinkedStock(): CompareStock {
  const stock = smallMarkedStock()
  return { ...stock, costItems: stock.costItems.map((c) => (c.description === 'Nachtrag' ? { ...c, fuelDeliveryId: stock.fuelDeliveries?.[0]?.id } : c)) } as unknown as CompareStock
}
// Gewöhnliche Heizung mit Heizöl und Bestandsrechnung, verknüpft nur eine Lieferung für 1 € (#1550); `row`: Anfangs- und Restbestand.
export function smallLinkedOilStock(row: Loose = {}): CompareStock {
  const stock = withoutGmodg(smallLinkedStock()) as unknown as Loose & Record<'heatingPlants' | 'costItems' | 'fuelDeliveries', Loose[]>
  const [first, small] = [stock.fuelDeliveries[0] ?? {}, stock.costItems.find((c) => c.description === 'Nachtrag') ?? {}]
  const oil = { ...first, invoiceFrom: null, invoiceTo: null, deliveredAt: first.invoiceFrom, quantity: 1000, quantityUnit: 'l' }
  return { ...stock, heatingPlants: stock.heatingPlants.map((p) => ({ ...p, energy: 'oil' })),
    fuelDeliveries: [oil, { ...oil, id: 'klein', label: 'Nachtrag', quantity: 5, emissionsKg: 10, co2CostCents: 50, amountCents: 100 }],
    costItems: stock.costItems.map((c) => (c === small ? { ...c, fuelDeliveryId: 'klein' } : c)),
    heatingPeriodRows: [{ plantId: first.plantId, period: small.period, dhwMethod: null, dhwUnmeasurable: null, stockUnit: 'l', openingQuantity: 0, openingCostCents: 0, openingEmissionsKg: 0, openingCo2Cents: 0,
      openingInvoicedBefore2023: false, openingAlreadySettled: false, closingQuantity: 0, closingMeasuredOn: first.invoiceTo, ...row }] } as unknown as CompareStock
}
// Eine gewöhnliche Heizung statt einer nach § 43 GModG.
export const withoutGmodg = (stock: CompareStock): CompareStock =>
  ({ ...stock, heatingPlants: stock.heatingPlants?.map((p) => ({ ...p, gmodg43InstalledOn: null })) }) as unknown as CompareStock
// Etagenheizung nach § 43 GModG, an deren Rechnung die CO₂-Angaben fehlen (#1505).
export function flatWithoutCo2Stock(seed = 3): CompareStock {
  const { stock } = branchCase('hälftige Teilung nach § 5a CO2KostAufG', seed)
  const directUnitId = stock.units[0]?.id
  return { ...stock, heatingPlants: stock.heatingPlants?.map((p) => ({ ...p, supply: 'perUnit' })), costItems: stock.costItems.map((c) => (c.heatingPart === 'fuel' ? { ...c, key: 'direct', directUnitId } : c)),
    fuelDeliveries: stock.fuelDeliveries?.map((d) => ({ ...d, unitId: directUnitId, emissionsKg: null, co2CostCents: null })) } as unknown as CompareStock
}
// Getrennt abgerechnet bis April 2025, danach mit dem Haus und ab 2026 im Kalenderjahr: Mai bis Dezember 2025 steht in der Abrechnung 2025 (#1506).
// So lässt es sich in der App einstellen; mit `swap` samt Kesseltausch zum 01.05.2025.
export function separateEndedStock(swap: boolean): CompareStock {
  const stock = heatingPeriodStock('2020-01-01', ['2026-01']) as unknown as Loose & Record<'tenancies' | 'heatingPlants' | 'costItems', Loose[]>
  const separateSpans = [{ from: '2024-05', until: '2025-05' }]
  return { ...stock, tenancies: stock.tenancies.map((t) => ({ ...t, heatingPrepayments: [{ from: '2024-05', monthlyCents: 10000 }] })),
    heatingPlants: stock.heatingPlants.flatMap((p): Loose[] => (swap ? [{ ...p, separateSpans, endsOn: '2025-04-30' }, { ...p, id: 'hp2', replacesPlantId: p.id }] : [{ ...p, separateSpans }])),
    costItems: stock.costItems.filter((c) => c.id !== 'heizung-rest').map((c) => (c.id === 'heizung' ? { ...c, period: periodKey('2025-05'), taxYear: 2025, heatingPlantId: swap ? 'hp2' : c.heatingPlantId, serviceFrom: '2025-05-01', serviceTo: '2025-12-31' } : c)) } as unknown as CompareStock
}
// Umgekehrt: Nur die neue hat Kosten (#1491).
export function plantStartStock(): CompareStock {
  const stock = plantSwapStock() as unknown as Loose & { heatingPlants: Loose[]; costItems: Loose[] }
  return { ...stock, heatingPlants: stock.heatingPlants.map((p) => ({ ...p, periodStartMonth: null })), costItems: stock.costItems.filter((c) => c.id !== 'heizung') } as unknown as CompareStock
}
// Zwei gleiche Wohnungen, die Heizung nach Wärmezählern, und Wohnung b hat keinen: Wohnung a trägt alles (#1491).
export function unreadMeterStock(): CompareStock {
  const stock = heatingPeriodStock('2020-01-01', []) as unknown as Loose & Record<'units' | 'tenancies' | 'heatingPlants' | 'costItems', Loose[]>
  return { ...stock, units: [...stock.units, selfUnit('b', 60)], tenancies: [...stock.tenancies, { ...stock.tenancies[0], id: 'M', unitId: 'b', tenantName: 'M' }],
    heatingPlants: stock.heatingPlants.map((p) => ({ ...p, periodStartMonth: null })), meters: [{ id: 'w', propertyId: 'objekt-1', name: 'W', unitId: 'a', type: 'waerme', unit: 'kWh' }],
    readings: [['2024-12-31', 0], ['2025-12-31', 5000]].map(([date, value]) => ({ id: String(date), meterId: 'w', date, value })),
    costItems: stock.costItems.map((c) => (c.id === 'heizung' ? { ...c, period: periodKey('2025-01'), taxYear: undefined, serviceFrom: undefined, serviceTo: undefined, amountCents: 292000, key: 'meter', meterType: 'waerme' } : c)),
  } as unknown as CompareStock
}
// Heizperiode Mai bis Dezember 2025 als Rumpf, Heizöl mit Anfangsbestand 950 € und Endbestand 380 € (#1478).
export function shortStockCase(): CompareStock {
  const stock = heatingPeriodStock('2020-01-01', ['2026-01']) as unknown as Loose & { heatingPlants: Loose[]; costItems: Loose[] }
  return { ...stock, costItems: stock.costItems.filter((c) => c.id !== 'heizung'), heatingPlants: stock.heatingPlants.map((p) => ({ ...p, energy: 'oil' })), heatingPeriodRows: [{
    plantId: 'hp', period: periodKey('2025-05'), dhwMethod: null, dhwUnmeasurable: null, stockUnit: 'l', openingQuantity: 1000, openingCostCents: 95000, openingEmissionsKg: 2676, openingCo2Cents: 0,
    openingInvoicedBefore2023: false, openingAlreadySettled: false, closingQuantity: 400, closingMeasuredOn: '2025-12-31',
  }] } as unknown as CompareStock
}
// Heizöl mit Bestandsrechnung im Kalenderjahr 2025: Anfang 1.000 l zu 950 €, Rechnung 2.400 €, Ende 500 l (#1557). An der Rechnung fehlt
// die Angabe „Brennstoff/Energie“ (`open`), auch mit einer gekennzeichneten im Vorjahr (`previous`), oder sie ist eine Wartung (`operating`);
// `empty`: Am Anfang und am Ende ist der Tank leer.
export function unmarkedOilStock(kind: 'open' | 'previous' | 'operating' | 'empty'): CompareStock {
  const stock = heatingPeriodStock('2020-01-01', []) as unknown as Loose & Record<'heatingPlants' | 'costItems', Loose[]>
  const empty = kind === 'empty' ? { openingQuantity: 0, openingCostCents: 0, openingEmissionsKg: 0, openingCo2Cents: 0, closingQuantity: 0 } : {}
  const oil = { ...stock.costItems.find((c) => c.id === 'heizung'), id: 'oel', description: 'Heizöl 15.03.2025', period: periodKey('2025-01'), taxYear: undefined, serviceFrom: undefined, serviceTo: undefined, amountCents: 240000, key: 'area',
    heatingPart: kind === 'operating' ? 'operating' : undefined }
  return { ...stock, heatingPlants: stock.heatingPlants.map((p) => ({ ...p, energy: 'oil', method: 'manual', periodStartMonth: null })),
    costItems: [...stock.costItems.filter((c) => c.category !== HEATING_CATEGORY), oil, ...(kind === 'previous' ? [{ ...oil, id: 'vorjahr', description: 'Heizöl 2024', period: periodKey('2024-01'), amountCents: 100000, heatingPart: 'fuel' }] : [])],
    heatingPeriodRows: [{ plantId: 'hp', period: periodKey('2025-01'), dhwMethod: null, dhwUnmeasurable: null, stockUnit: 'l', openingQuantity: 1000, openingCostCents: 95000, openingEmissionsKg: 2676, openingCo2Cents: 14000,
      openingInvoicedBefore2023: false, openingAlreadySettled: false, closingQuantity: 500, closingMeasuredOn: '2025-12-31', ...empty }] } as unknown as CompareStock
}
// Kesseltausch im Kalenderjahr. `year`: alte Anlage bis 30.06.2025 mit 851 €, die neue hat erst 2026 Kosten (#1485). `short`: Rumpf Januar bis Juni 2025,
// Tausch am 15.03., je eine Rechnung mit Leistungszeitraum; die eigene Heizkostenabrechnung jeder Anlage enthält nur ihren Teil (#1500).
export function calendarSwapStock(kind: 'year' | 'short'): CompareStock {
  const stock = heatingPeriodStock('2020-01-01', []) as unknown as Loose & Record<'properties' | 'heatingPlants' | 'costItems', Loose[]>
  const short = kind === 'short'
  const gas = { ...stock.costItems.find((c) => c.id === 'heizung'), period: periodKey('2025-01'), taxYear: undefined, heatingPart: 'fuel', amountCents: 85100, serviceFrom: undefined, serviceTo: undefined }
  return { ...stock, properties: stock.properties.map((p) => (short ? { ...p, periodRules: { startMonth: 1, changes: ['2025-07'] } } : p)),
    heatingPlants: stock.heatingPlants.flatMap((p) => [{ ...p, periodStartMonth: null, endsOn: short ? '2025-03-15' : '2025-06-30' }, { ...p, periodStartMonth: null, id: 'hp2', endsOn: null, replacesPlantId: p.id }]),
    costItems: [...stock.costItems.filter((c) => c.category !== HEATING_CATEGORY), { ...gas, ...(short ? { serviceFrom: '2025-01-01', serviceTo: '2025-03-15' } : {}) },
      { ...gas, id: 'heizung-neu', description: 'heizung-neu', heatingPlantId: 'hp2', ...(short ? { amountCents: 30000, serviceFrom: '2025-03-16', serviceTo: '2025-06-30' } : { amountCents: 146000, period: periodKey('2026-01') }) }] } as unknown as CompareStock
}
// Rumpf Mai bis Dezember 2025 im Haus, 470 von 1.000 Gradtagen: 741,66 € Gas sind im Jahr 1.578 €, im Monat genau 131,50 € (#1614).
export const HALF_EURO_LABEL = 'Vorschlag genau auf dem halben Euro'
export function halfEuroStock(): CompareStock {
  const stock = heatingPeriodStock('2020-01-01', []) as unknown as Loose & Record<'properties' | 'heatingPlants' | 'costItems', Loose[]>
  const gas = { ...stock.costItems.find((c) => c.id === 'heizung'), period: periodKey('2025-05'), taxYear: 2025, heatingPart: 'fuel', amountCents: 74166, serviceFrom: '2025-05-01', serviceTo: '2025-12-31' }
  return { ...stock, properties: stock.properties.map((p) => ({ ...p, periodRules: { startMonth: 5, changes: ['2026-01'] } })),
    heatingPlants: stock.heatingPlants.map((p) => ({ ...p, periodStartMonth: null })), costItems: [gas] } as unknown as CompareStock
}
// Öl und Pellets nebeneinander im Rumpf Januar bis Juni 2025, am Öl fehlt der Leistungszeitraum (#1572); `known`: Auch das Öl hat ein Vorjahr.
export function twoLinesStock(known: boolean): CompareStock {
  const stock = calendarSwapStock('short') as unknown as Loose & Record<'heatingPlants' | 'costItems', Loose[]>
  const oil = { ...stock.costItems.find((c) => c.id === 'heizung'), id: 'oel', description: 'oel', amountCents: 116660, serviceFrom: undefined, serviceTo: undefined }
  const pellets = { ...oil, id: 'pellets', description: 'pellets', heatingPlantId: 'hp2', amountCents: 80000, serviceFrom: '2025-01-01', serviceTo: '2025-06-30' }
  const last = { period: periodKey('2024-01'), serviceFrom: undefined, serviceTo: undefined }
  return { ...stock, heatingPlants: stock.heatingPlants.map((p) => ({ ...p, energy: p.id === 'hp2' ? 'pellets' : 'oil', endsOn: null, replacesPlantId: null })),
    costItems: [...stock.costItems.filter((c) => c.category !== HEATING_CATEGORY), oil, pellets, { ...pellets, ...last, id: 'pellets24', amountCents: 120000 }, ...(known ? [{ ...oil, ...last, id: 'oel24', amountCents: 200000 }] : [])] } as unknown as CompareStock
}
// Dasselbe, und die Pellets sind gemessen: 2.000 kg zu 1.000 € am Anfang, 600 kg am Ende, dazu eine Rechnung über 800 €.
export function twoLinesTankStock(): CompareStock {
  const stock = twoLinesStock(true) as unknown as Loose & Record<'costItems', Loose[]>
  return { ...stock, costItems: stock.costItems.map((c) => (c.id === 'pellets' ? { ...c, serviceFrom: undefined, serviceTo: undefined } : c)), heatingPeriodRows: [{ plantId: 'hp2', period: periodKey('2025-01'), dhwMethod: null, dhwUnmeasurable: null, stockUnit: 'kg',
    openingQuantity: 2000, openingCostCents: 100000, openingEmissionsKg: 0, openingCo2Cents: 0, openingInvoicedBefore2023: false, openingAlreadySettled: false, closingQuantity: 600, closingMeasuredOn: '2025-06-30' }] } as unknown as CompareStock
}
// Kesseltausch am 30.06.2024, danach der Rumpf Januar bis Juni 2025: Am Brennstoff fehlt der Leistungszeitraum, und im Vorjahr stehen nur die Kosten der neuen Anlage (#1571).
export function halfLastYearStock(): CompareStock {
  const stock = calendarSwapStock('short') as unknown as Loose & Record<'heatingPlants' | 'costItems', Loose[]>
  const fuel = { ...stock.costItems.find((c) => c.id === 'heizung-neu'), id: 'neu', description: 'neu', amountCents: 100000, serviceFrom: undefined, serviceTo: undefined }
  return { ...stock, heatingPlants: stock.heatingPlants.map((p) => (p.endsOn == null ? p : { ...p, endsOn: '2024-06-30' })),
    costItems: [...stock.costItems.filter((c) => c.category !== HEATING_CATEGORY), fuel, { ...fuel, id: 'neu24', period: periodKey('2024-01'), amountCents: 60000 }] } as unknown as CompareStock
}
// Dasselbe mit eigener Heizperiode über dieselben Tage.
export function halfLastYearOwnStock(): CompareStock {
  const stock = halfLastYearStock() as unknown as Loose & { heatingPlants: Loose[] }
  return { ...stock, heatingPlants: stock.heatingPlants.map((p) => ({ ...p, periodStartMonth: 1, periodChanges: ['2025-07'] })) } as unknown as CompareStock
}
// Eigene Heizperiode über dieselben Tage, zwei Tausche im Vorjahr (30.06. und 31.12.2024), alle Kosten des Vorjahrs sind da (#1571).
export function twoSwapsOwnStock(): CompareStock {
  const stock = halfLastYearOwnStock() as unknown as Loose & Record<'heatingPlants' | 'costItems', Loose[]>
  const [first, last] = [stock.heatingPlants.find((p) => p.endsOn != null), stock.heatingPlants.find((p) => p.endsOn == null)]
  const before = stock.costItems.find((c) => c.id === 'neu24')
  return { ...stock, heatingPlants: [first, { ...last, id: 'mitte', replacesPlantId: first?.id, endsOn: '2024-12-31' }, { ...last, replacesPlantId: 'mitte' }],
    costItems: [...stock.costItems.map((c) => (c === before ? { ...c, heatingPlantId: 'mitte' } : c)), { ...before, id: 'alt24', heatingPlantId: first?.id, amountCents: 30000 }] } as unknown as CompareStock
}
// Getrennte Heizkostenabrechnung im Rumpf Mai bis Dezember 2025 nach einem Tausch am 31.10.2024: Im Vorjahr stehen nur die sechs Monate der neuen Anlage (#1575).
export function halfLastYearApartStock(): CompareStock {
  const stock = separateSwapStock('2024-10-31') as unknown as Loose & Record<'heatingPlants' | 'costItems', Loose[]>
  return { ...stock, heatingPlants: stock.heatingPlants.map((p) => ({ ...p, periodChanges: ['2026-01'] })),
    costItems: [...stock.costItems.filter((c) => c.id !== 'heizung').map((c) => (c.id === 'heizung-neu' ? { ...c, heatingPart: 'fuel', amountCents: 100000 } : c)), { ...stock.costItems.find((c) => c.id === 'heizung-neu'), id: 'neu24', heatingPart: 'fuel', period: periodKey('2024-05') }] } as unknown as CompareStock
}
// Tausch im Rumpf mit eigener Heizperiode, an der neuen Anlage steht nicht, welche sie ersetzt (#1577).
export function looseSwapStock(): CompareStock {
  const stock = calendarSwapStock('short') as unknown as Loose & { heatingPlants: Loose[] }
  return { ...stock, heatingPlants: stock.heatingPlants.map((p) => ({ ...p, periodStartMonth: 1, periodChanges: ['2025-07'], replacesPlantId: null })) } as unknown as CompareStock
}
// Gas im Rumpf Januar bis Juni 2025, mit seiner Rechnung verknüpft und ohne „Teil der Heizkosten“ (#1576).
export function linkedShortStock(): CompareStock {
  const stock = partlyMarkedStock() as unknown as Loose & { costItems: Loose[]; heatingPlants: Loose[] }
  return { ...stock, costItems: stock.costItems.filter((c) => c.category !== HEATING_CATEGORY || c.id === 'gas').map((c) => (c.id === 'gas' ? { ...c, fuelDeliveryId: 'd1' } : c)),
    fuelDeliveries: [{ ...smallLinkedOilStock().fuelDeliveries?.[0], id: 'd1', plantId: stock.heatingPlants[0]?.id, label: 'Gas', invoiceFrom: '2025-01-01', invoiceTo: '2025-06-30', deliveredAt: null, quantity: 30000, quantityUnit: 'kWh', emissionsKg: 0, co2CostCents: 0 }] } as unknown as CompareStock
}
// Heizöl im Rumpf Januar bis Juni 2025: Verbraucht wird nur aus dem Vorrat, 1.000 l zu 950 € am Anfang und 500 l am Ende. Daneben steht eine Wartung, und
// als Brennstoff gekennzeichnet ist nur die Rechnung des Vorjahrs (#1478). Ohne CO₂-Kosten, denn dafür hat der Vergleich kein Maß.
export function shortTankStock(): CompareStock {
  const stock = unmarkedOilStock('previous') as unknown as Loose & Record<'properties' | 'costItems' | 'heatingPeriodRows', Loose[]>
  return { ...stock, properties: stock.properties.map((p) => ({ ...p, periodRules: { startMonth: 1, changes: ['2025-07'] } })),
    costItems: stock.costItems.map((c) => (c.id === 'oel' ? { ...c, description: 'Wartung', heatingPart: 'operating', amountCents: 18100, serviceFrom: '2025-01-01', serviceTo: '2025-06-30' } : c)),
    heatingPeriodRows: stock.heatingPeriodRows.map((r) => ({ ...r, openingEmissionsKg: 0, openingCo2Cents: 0, closingMeasuredOn: '2025-06-30' })) } as unknown as CompareStock
}
// Heizöl ohne Bestandsrechnung im Kalenderjahr 2025, 2.400 € ohne Angabe; mit der Lieferung verknüpft ist nur eine Gutschrift von 50 € (#1505).
export function linkedCreditStock(): CompareStock {
  const stock = unmarkedOilStock('open') as unknown as Loose & Record<'heatingPlants' | 'costItems', Loose[]>
  const oil = stock.costItems.find((c) => c.id === 'oel') ?? {}
  return { ...stock, costItems: [...stock.costItems, { ...oil, id: 'gut', description: 'Gutschrift', amountCents: -5000, fuelDeliveryId: 'd1' }], heatingPeriodRows: [],
    fuelDeliveries: [{ ...smallLinkedOilStock().fuelDeliveries?.[0], id: 'd1', plantId: 'hp', label: 'Heizöl', deliveredAt: '2025-03-15', quantity: 1000, emissionsKg: 2676, co2CostCents: 14000 }] } as unknown as CompareStock
}
// Heizkosten nach Einzelbeträgen, die zusammen über der Rechnung liegen: Sie werden nicht verteilt (#1480).
export function undistributedHeatingStock(): CompareStock {
  const stock = heatingPeriodStock('2020-01-01', []) as unknown as Loose & { costItems: Loose[] }
  return { ...stock, costItems: stock.costItems.map((c) => (c.id === 'heizung' ? { ...c, key: 'amounts', tenancyAmounts: { N: 150000 } } : c)) } as unknown as CompareStock
}

// ---------- Vorschlag nach § 560 in Lagen, die sonst kein Bestand trägt (#1478, #1481); von Hand gerechnet in kernel-compare-funde.test.ts ----------

type Draft = Loose & Record<'units' | 'tenancies' | 'heatingPlants' | 'costItems', Loose[]>
const gasDelivery = (id: string, plantId: string, invoiceFrom: string, invoiceTo: string, over: Loose = {}): Loose => ({
  id, plantId, label: 'Gas', invoiceDate: null, deliveredAt: null, invoiceFrom, invoiceTo, unitId: null, amountCents: null, quantity: null, quantityUnit: null, energyKwh: null, gasBasis: null, heatingValue: null,
  fuelGrade: null, emissionsKg: null, co2CostCents: null, emissionFactor: null, gridFeeCents: null, bioCostCents: null, sharePermille: null, fixedCents: null, estimated: false, usedByService: true, parts: [], creditNoteKind: null, ...over,
})
// Gas von September 2025 bis April 2026 in einer Rechnung: 390 der 920 Gradtage gehören zu 2025. Der Sommer davor steht als Position mit
// Leistungszeitraum da, ohne Lieferung.
function withWinterInvoice(stock: CompareStock, summerId: string, summerCents: number, winterCents: number): CompareStock {
  const { costItems, ...rest } = stock as unknown as Draft
  return { ...rest, costItems: costItems.flatMap((c) => (c.id !== summerId ? [c] : [
    { ...c, amountCents: summerCents, serviceTo: '2025-08-31' },
    { ...c, id: 'winter', description: 'winter', period: periodKey('2026-01'), amountCents: winterCents, serviceFrom: '2025-09-01', serviceTo: '2026-04-30', fuelDeliveryId: 'd-winter', taxYear: 2026 },
  ])), fuelDeliveries: [gasDelivery('d-winter', String(costItems.find((c) => c.id === summerId)?.heatingPlantId), '2025-09-01', '2026-04-30')] } as unknown as CompareStock
}
const withoutItem = (stock: CompareStock, id: string): CompareStock => ({ ...stock, costItems: stock.costItems.filter((c) => c.id !== id) })
// Heizperiode Mai bis Dezember 2025 als Rumpf, der Winter aus der Rechnung der nächsten Heizperiode.
export const shortCarryStock = (start = '2020-01-01', summerCents = 8000, winterCents = 184000): CompareStock =>
  withWinterInvoice(withoutItem(heatingPeriodStock(start, ['2026-01']), 'heizung'), 'heizung-rest', summerCents, winterCents)
// Kesseltausch am 01.07.2025, der Winter der neuen Anlage aus derselben Rechnung. `old`: mit den Kosten der alten Heizperiode.
export function swapCarryStock(old: boolean, start = '2020-01-01', summerCents = 2700, winterCents = 184000): CompareStock {
  const stock = withStart(plantSwapStock(), start)
  return withWinterInvoice(old ? stock : withoutItem(stock, 'heizung'), 'heizung-neu', summerCents, winterCents)
}
// Kesseltausch am 01.07.2025, und an der Position der neuen Anlage steht nicht, wofür sie ist: Sie zählt als Brennstoff.
export function swapUnmarkedStock(old: boolean, start = '2020-01-01', cents = 61000): CompareStock {
  const stock = withStart(plantSwapStock(), start)
  const base = old ? stock : withoutItem(stock, 'heizung')
  return { ...base, costItems: (base as unknown as Draft).costItems.map(({ heatingPart, ...c }) => (c.id === 'heizung-neu' ? { ...c, amountCents: cents } : { ...c, ...(heatingPart === undefined ? {} : { heatingPart }) })) } as unknown as CompareStock
}
const withStart = (stock: CompareStock, start: string): CompareStock => ({ ...stock, tenancies: (stock as unknown as Draft).tenancies.map((t) => ({ ...t, start })) } as unknown as CompareStock)
// Etagenheizung in zwei gleichen Wohnungen, und eine Gutschrift nach Fläche hebt das Gas jeder Wohnung auf: Der CO₂-Abzug bleibt.
export function reliefOfNothingStock(start = '2020-01-01', gasCents = 146000): CompareStock {
  const stock = heatingPeriodStock(start, []) as unknown as Draft
  const [heating] = stock.costItems
  const gas = (id: string, amountCents: number, over: Loose): Loose => ({ ...heating, id, description: id, period: periodKey('2025-01'), taxYear: undefined, serviceFrom: '2025-01-01', serviceTo: '2025-12-31', amountCents, ...over })
  return { ...stock, units: [...stock.units, selfUnit('b', 60)], tenancies: [...stock.tenancies, { ...stock.tenancies[0], id: 'M', unitId: 'b', tenantName: 'M', start: '2020-01-01' }],
    heatingPlants: stock.heatingPlants.map((p) => ({ ...p, periodStartMonth: null, supply: 'perUnit', units: ['a', 'b'].map((unitId) => ({ unitId, heatedAreaM2: null, volumeM3: null })) })),
    costItems: [...['a', 'b'].map((unitId) => gas(`gas-${unitId}`, gasCents, { key: 'direct', directUnitId: unitId, fuelDeliveryId: `d-${unitId}` })), gas('gutschrift', -2 * gasCents, {}), ...stock.costItems.filter((c) => c.id === 'grundsteuer')],
    fuelDeliveries: ['a', 'b'].map((unitId) => gasDelivery(`d-${unitId}`, 'hp', '2025-01-01', '2025-12-31', { unitId, emissionsKg: 3000, co2CostCents: 19500 })) } as unknown as CompareStock
}
// Dieselben Lagen für die Messung der Abdeckung (coverageDriver.ts).
export const SUGGESTION_STOCKS: readonly (() => CompareStock)[] = [shortCarryStock, () => swapCarryStock(false), () => swapCarryStock(true), () => swapUnmarkedStock(false), () => swapUnmarkedStock(true), reliefOfNothingStock]
const listed = (list: unknown): Loose[] => (Array.isArray(list) ? list as Loose[] : [])
// Rumpf Januar bis Juni 2025 mit Messdienst, dazu eine Wartung ohne Leistungszeitraum: Der CO₂-Abzug geht nach allen Heizkosten, die sich verschieden hochrechnen.
function shortServiceStock(): CompareStock {
  const stock = partlyMarkedStock('operating') as unknown as Draft
  const statement = { heatingPeriodId: 'h', plantId: 'hp', period: periodKey('2025-01'), method: 'selfAfterService', areaM2: null, serviceEmissionsKg: null, serviceAreaM2: null, serviceKgPerM2: null, serviceLandlordPermille: null,
    serviceTotalCents: null, serviceLandlordCents: null, serviceUsersTotalCents: null, serviceUsersTotalApprox: false, serviceUnitsCount: null, serviceCostItemId: null, serviceSelfLandlordCents: null, serviceFuelGrossCents: null, serviceFuelNetCents: null, reliefs: [] }
  return { ...stock, heatingPlants: stock.heatingPlants.map((p) => ({ ...p, method: 'service' })), co2Statements: [statement],
    fuelDeliveries: [gasDelivery('d', 'hp', '2025-01-01', '2025-06-30', { emissionsKg: 3000, co2CostCents: 19500 })] } as unknown as CompareStock
}
// Derselbe Messdienst nennt Einzelbeträge je Mieter: Gas 2.000 € von Januar bis Juni, Betrieb 1.000 € fürs ganze Jahr (#1630).
export function serviceAmountsStock(): CompareStock {
  const stock = shortServiceStock() as unknown as Draft
  const split = (cents: number): Loose => ({ key: 'amounts', amountCents: cents, tenancyAmounts: Object.fromEntries(stock.tenancies.map((t) => [String(t.id), cents / stock.tenancies.length])) })
  return { ...stock, costItems: stock.costItems.map((c) => (c.id === 'abschlag' ? { ...c, ...split(200000), heatingPart: 'fuel', serviceFrom: '2025-01-01', serviceTo: '2025-06-30' }
    : c.id === 'gas' ? { ...c, ...split(100000), heatingPart: 'operating', serviceFrom: '2025-01-01', serviceTo: '2025-12-31' } : c)) } as unknown as CompareStock
}
// Derselbe Messdienst, gekennzeichnet ist nur eine Gutschrift: Der Abzug geht mit dem Durchschnitt aller Beträge aufs Jahr (#1630).
export function serviceCreditStock(): CompareStock {
  const stock = shortServiceStock() as unknown as Draft
  const span = (serviceTo: string): Loose => ({ serviceFrom: '2025-01-01', serviceTo })
  return { ...stock, costItems: stock.costItems.map((c) => (c.id === 'gas' ? { ...c, ...span('2025-06-30') } : c.id === 'abschlag' ? { ...c, amountCents: -5000, ...span('2025-12-31') } : c)) } as unknown as CompareStock
}
// Heizung nach § 43 GModG: Gekennzeichnet sind 1.500 €, sie tragen die CO₂-Kosten, aber nicht auch die Netzentgelte; das Gas trägt keine Angabe (#1624).
export function halfSplitWholePotStock(): CompareStock {
  const stock = smallMarkedStock() as unknown as Draft
  return { ...stock, costItems: stock.costItems.map((c) => (c.description === 'Nachtrag' ? { ...c, amountCents: 150000 } : c)), fuelDeliveries: listed(stock.fuelDeliveries).map((d) => ({ ...d, gridFeeCents: 200000 })) } as unknown as CompareStock
}
// Biobrennstoff über den Brennstoffkosten, ohne Netzentgelte und CO₂-Kosten; als Etagenheizung dazu mit Netzentgelten und einer Wartung (#1624).
function bioExceedsStock(supply: 'central' | 'perUnit'): CompareStock {
  const stock = gridExceedsStock(supply, supply === 'perUnit' ? 5000000 : 0) as unknown as Draft
  return { ...stock, fuelDeliveries: listed(stock.fuelDeliveries).map((d) => ({ ...d, bioCostCents: 5000000, ...(supply === 'central' ? { co2CostCents: 0, emissionsKg: 0 } : {}) })),
    costItems: stock.costItems.flatMap((c) => (supply === 'perUnit' && c.heatingPart === 'fuel' ? [{ ...c, fuelDeliveryId: null }, { ...c, id: `${c.id}-w`, amountCents: 10000, heatingPart: 'operating', fuelDeliveryId: null }] : [c])) } as unknown as CompareStock
}
// Lagen, in denen der Abzug für CO₂-Kosten, Netzentgelte und Biobrennstoff entfällt oder nach allen Heizkosten geht, für die Messung der Abdeckung.
export const RELIEF_STOCKS: readonly (() => CompareStock)[] = [shortServiceStock, halfSplitWholePotStock, () => bioExceedsStock('central'), () => bioExceedsStock('perUnit'), () => operatingOnlyStock(), () => operatingOnlyStock(1000, 'perUnit'),
  serviceAmountsStock, serviceCreditStock, zeroCostStock, () => servicePartsStock(), () => servicePartsStock(true), () => mixedKeysStock(), () => mixedKeysStock('open'), () => mixedKeysStock('operating', true), () => mixedKeysStock('open', true, false)]
// Je Startwert mit anderen Beträgen und anderem Einzug.
const SUGGESTION_CASES: Record<string, (seed: number, start: string, cents: number) => CompareStock> = {
  'Vorschlag im Rumpf mit einer Rechnung über die Heizperiode hinaus': (_seed, start, cents) => shortCarryStock(start, 6000 + cents, 150000 + 40 * cents),
  'Vorschlag nach Kesseltausch mit einer Rechnung über das Jahr hinaus': (seed, start, cents) => swapCarryStock(seed % 3 !== 0, start, 2000 + cents, 150000 + 40 * cents),
  'Vorschlag nach Kesseltausch mit einer Heizposition ohne Angabe, wofür': (seed, start, cents) => swapUnmarkedStock(seed % 3 !== 0, start, 50000 + 10 * cents),
  'Vorschlag mit CO₂-Abzug auf Heizkosten, die sich aufheben': (_seed, start, cents) => reliefOfNothingStock(start, 120000 + 30 * cents),
}
function suggestionCases(seed: number): CompareCase[] {
  const start = ['2020-01-01', '2025-02-01', '2025-05-15', '2024-11-01'][Math.floor(seed / 8) % 4] ?? '2020-01-01'
  return Object.entries(SUGGESTION_CASES).filter(([label]) => runsBranch(label, seed)).map(([label, make]) => ({ label, stock: make(seed, start, (seed * 137) % 1900), options: { asOf: COMPARE_TODAY, year: 2025 } }))
}

// Eine Heizanlage, aber zu ihr sind keine Heizkosten erfasst (#1480).
export function unbilledHeatingStock(): CompareStock {
  const stock = heatingPeriodStock('2020-01-01', []) as unknown as Loose & { costItems: Loose[] }
  return { ...stock, costItems: stock.costItems.filter((c) => c.id !== 'heizung') } as unknown as CompareStock
}

// Eigene Heizkostenabrechnung, Wohnung c geschätzt (§ 9a HeizkostenV), Auszug am 30.09., abgelesen erst am 10.11. (#1444).
// `endRead`: auch zum Jahresende abgelesen, dann ersetzt die Schätzung jede Ablesung. `three`: ein dritter Mieter ab Juni dazwischen.
export function estimatedChangeCase(seed: number, endRead: boolean, three: boolean): CompareCase {
  const made = branchCase('eigene Heizkostenabrechnung', seed)
  const stock = structuredClone(made.stock) as unknown as Loose & { units: Loose[]; tenancies: Loose[]; readings: Loose[]; meters: Loose[]; heatingPeriodRows: Loose[]; heatingPlants: Loose[] }
  const year = made.options.year ?? 2025
  const c1 = stock.tenancies.find((t) => t.id === 'C1')
  const c2 = stock.tenancies.find((t) => t.id === 'C2')
  if (!c1 || !c2) throw new Error('Der Ausgangsbestand hat in Wohnung c keinen Mieterwechsel')
  // Wohnung c bleibt unter 25 % der Fläche: Darüber ginge alles nach Fläche, und keine Ablesung zählte (#1484).
  for (const u of stock.units) if (u.id === 'a') u.areaM2 = 400
  Object.assign(c1, { end: `${year}-09-30` })
  Object.assign(c2, { start: `${year}-10-01` })
  if (three) {
    stock.tenancies.push({ ...c1, id: 'C0', tenantName: 'Mieter C0', end: `${year}-05-31` })
    Object.assign(c1, { start: `${year}-06-01` })
  }
  const meters = stock.meters.filter((m) => m.unitId === 'c')
  stock.readings = [...stock.readings.filter((r) => !meters.some((m) => m.id === r.meterId)), ...meters.flatMap((m) => {
    const scale = m.type === 'waerme' ? 1 : 0.005
    return ([[`${year - 1}-12-31`, 0], [`${year}-11-10`, 7000], ...(endRead ? [[`${year}-12-31`, 9000]] : [])] as [string, number][]).map(([date, value]) => ({ id: `${String(m.id)}@${date}`, meterId: m.id, date, value: value * scale }))
  })]
  const plantId = stock.heatingPlants.find((p) => !Array.isArray(p.units) || (p.units as Loose[]).some((u) => u.unitId === 'c'))?.id
  return { ...made, label: 'geschätzte Wohnung mit Mieterwechsel', stock: { ...stock, heatingEstimates: meters.map((m) => ({
    id: `schaetzung-${String(m.id)}`, plantId, period: periodKey(`${year}-01`), unitId: 'c', part: m.type === 'waerme' ? 'heat' : 'water', value: m.type === 'waerme' ? 9000 : 45, method: 'buildingAverage',
    reason: 'defekt', confirmed: true, cause: 'deviceFailure', capture: 'heatMeter', valueUnit: m.type === 'waerme' ? 'kWh' : 'm³',
  })) } as unknown as CompareStock }
}

// Dieselbe Wohnung ohne Schätzung, alles abgelesen: Zum Auszug am 30.09. fehlt der Stand des Warmwassers, die Wärme wurde am
// 10.11. abgelesen (#1479). `status`: die Antwort zur fehlenden Zwischenablesung.
export function otherPotMissingCase(seed: number, status: string | null): CompareCase {
  const made = estimatedChangeCase(seed, true, false)
  const stock = made.stock as unknown as Loose & { meters: Loose[]; readings: Loose[] }
  const year = made.options.year ?? 2025
  const water = new Set(stock.meters.filter((m) => m.unitId === 'c' && m.type === 'warmwasser').map((m) => m.id))
  return { ...made, label: 'ferne Ablesung, der andere Topf ohne Stand', stock: {
    ...stock, heatingEstimates: [], readings: stock.readings.filter((r) => !(water.has(r.meterId) && r.date === `${year}-11-10`)),
    interimGaps: status === null ? [] : [{ unitId: 'c', date: `${year}-09-30`, status, reason: '' }],
  } as unknown as CompareStock }
}

// Zweifamilienhaus, der Vermieter wohnt in Wohnung a, vereinbart ist die Verteilung nach Wohnfläche (§ 2 HeizkostenV); in Wohnung c
// liegt eine Ablesung weit neben dem Mieterwechsel (#1444).
export function agreedAreaCase(seed: number): CompareCase {
  const made = estimatedChangeCase(seed, true, false)
  const stock = made.stock as unknown as Loose & Record<'units' | 'tenancies' | 'meters' | 'heatingPeriodRows', Loose[]>
  return { ...made, label: 'Verteilung nach Wohnfläche vereinbart', stock: {
    ...stock, heatingEstimates: [], tenancies: stock.tenancies.filter((t) => t.unitId === 'c'), meters: stock.meters.filter((m) => m.unitId !== 'b'),
    units: stock.units.filter((u) => u.id !== 'b').map((u) => (u.id === 'a' ? { ...u, participates: false, selfUsed: true, selfPersons: 1 } : u)),
    heatingPeriodRows: stock.heatingPeriodRows.map((r) => ({ ...r, agreedOtherwise: 'area' })),
  } as unknown as CompareStock }
}

// Alles abgelesen, aber Wohnung a hat mehr als 25 % der Fläche und kein Gerät: Verteilt wird nach § 9a Abs. 2 HeizkostenV nur nach
// Fläche. In Wohnung c liegt eine Ablesung weit neben dem Mieterwechsel (#1484). `status`: die Antwort dazu.
export function overThresholdCase(seed: number, status: string | null): CompareCase {
  const made = estimatedChangeCase(seed, true, false)
  const stock = made.stock as unknown as Loose & Record<'units' | 'meters' | 'readings', Loose[]>
  const gone = new Set(stock.meters.filter((m) => m.unitId === 'a' && (m.type === 'waerme' || m.type === 'warmwasser')).map((m) => m.id))
  return { ...made, label: 'nur nach Fläche verteilt, ferne Ablesung', stock: {
    ...stock, heatingEstimates: [],
    meters: stock.meters.filter((m) => !gone.has(m.id)), readings: stock.readings.filter((r) => !gone.has(r.meterId)),
    interimGaps: status === null ? [] : [{ unitId: 'c', date: `${made.options.year ?? 2025}-09-30`, status, reason: '' }],
  } as unknown as CompareStock }
}

// Dieselbe Lage, und in Wohnung b fehlt der Stand der Wärme zum Jahresende (#1492).
export function missingReadingCase(seed: number): CompareCase {
  const made = overThresholdCase(seed, 'imprecise')
  const stock = made.stock as unknown as Loose & Record<'meters' | 'readings', Loose[]>
  const heat = new Set(stock.meters.filter((m) => m.unitId === 'b' && m.type === 'waerme').map((m) => m.id))
  return { ...made, label: 'nur nach Fläche verteilt, ein Stand fehlt', stock: {
    ...stock, readings: stock.readings.filter((r) => !(heat.has(r.meterId) && r.date === `${made.options.year ?? 2025}-12-31`)),
  } as unknown as CompareStock }
}

// Der Bestand des Laufs: der Grundbestand, bei einem Teil der Startwerte mit einer der Lagen, an denen sich seit 0.29.0
// ein Betrag geändert hat (kernelDifferences.ts) und an denen der Umbau am ehesten etwas verschiebt: verbilligte
// Vermietung, Kauf oder Verkauf im Jahr, eine ältere Abrechnung nach der jüngeren abgeschlossen, Mietzeit ohne Kaltmiete.
export function randomCompareStock(seed: number): CompareStock {
  let stock = baseCompareStock(seed)
  if (seed % 7 === 1) stock = withPurchase(withCheapRent(stock), seed)
  else if (seed % 7 === 4) stock = withSale(withCheapRent(stock), seed)
  else if (seed % 7 === 6) stock = withCheapRent(stock)
  if (seed % 10 === 8) stock = withLateClosing(stock)
  if (seed % 9 === 5) stock = withRentGap(stock)
  return stock
}

const mapList = (stock: CompareStock, key: 'properties' | 'units' | 'tenancies' | 'payments' | 'closedSettlements', change: (entry: Loose, index: number) => Loose): CompareStock =>
  ({ ...stock, [key]: ((stock as Loose)[key] as Loose[] | undefined ?? []).map(change) }) as CompareStock

// Jede Wohnung weit unter der ortsüblichen Miete: Die Anlage V kürzt dann die Werbungskosten (§ 21 Abs. 2 EStG).
export const withCheapRent = (stock: CompareStock): CompareStock =>
  mapList(stock, 'units', (u) => ({ ...u, localRents: [{ from: '2020-01', monthlyCents: 5000000, source: 'Mietspiegel', sourceDate: '2024-01-01' }] }))
// Übergang von Nutzen und Lasten im Lauf eines Jahres.
export const withPurchase = (stock: CompareStock, seed: number): CompareStock =>
  mapList(stock, 'properties', (p) => ({ ...p, ownershipTransferOn: `${2025 + (seed % 3)}-0${1 + (seed % 8)}-15` }))
// Verkauf im Lauf eines Jahres.
export const withSale = (stock: CompareStock, seed: number): CompareStock =>
  mapList(stock, 'properties', (p) => ({ ...p, archivedOn: `${2026 + (seed % 2)}-0${1 + (seed % 8)}-20`, archiveReason: 'verkauft' }))
// Die Abrechnung des ersten Zeitraums wird erst lange nach der des zweiten abgeschlossen, und keine Zahlung nennt ihre
// Abrechnung: die Lage von #1336.
export const withLateClosing = (stock: CompareStock): CompareStock =>
  mapList(mapList(stock, 'closedSettlements', (c, i) => (i === 0 ? { ...c, closedAt: '2028-09-01T10:00:00.000Z', sentAt: '2028-09-02' } : c)),
    'payments', (p) => (p.kind === 'settlement' ? { ...p, designatedSettlement: undefined } : p))
// Die Kaltmiete ist erst ab Juli 2025 hinterlegt, die Mietzeit beginnt früher: die Lage von #1295 und #1297.
export const withRentGap = (stock: CompareStock): CompareStock =>
  mapList(stock, 'tenancies', (t) => ({ ...t, baseRents: ((t.baseRents as Loose[] | undefined) ?? []).map((b) => ({ ...b, from: '2025-07' })) }))

function withWaterMeters(stock: CompareStock, rnd: () => number): CompareStock {
  const meters: Loose[] = []
  const readings: Loose[] = []
  for (const u of stock.units) {
    const id = `wz-${u.id}`
    meters.push({ id, propertyId: u.propertyId, unitId: u.id, name: `Wasser ${u.id}`, type: 'kaltwasser', unit: 'm³', heatingPlantId: null, heatingRole: null })
    let value = Math.floor(rnd() * 500)
    const swap = rnd() < 0.3 ? 2025 + Math.floor(rnd() * 3) : null
    const gap = rnd() < 0.2 ? 2024 + Math.floor(rnd() * 4) : null
    const offDay = rnd() < 0.5
    for (let year = 2023; year <= 2028; year++) {
      // Bei einem Teil der Zähler liegt die Ablesung nicht am Stichtag, sondern bis drei Wochen davor oder danach: Nur dann
      // zählt, ob der erste und der letzte Tag des Zeitraums mitgerechnet werden (gefunden mit einem eingebauten Fehler).
      const day = offDay ? new Date(Date.UTC(year, 11, 31 + Math.floor(rnd() * 43) - 21)).toISOString().slice(0, 10) : `${year}-12-31`
      if (year !== gap) readings.push({ id: `${id}@${year}`, meterId: id, date: day, value })
      if (year + 1 === swap) {
        const oldEnd = value + Math.round(rnd() * 30 * 10) / 10
        value = Math.floor(rnd() * 5)
        readings.push({ id: `${id}@w${swap}`, meterId: id, date: `${swap}-06-30`, value, replacement: true, oldEndValue: oldEnd })
      }
      value += Math.round((20 + rnd() * 90) * 10) / 10
    }
  }
  const costItems = stock.costItems.map((c) => (c.id.startsWith('ww') ? { ...c, key: 'meter', meterType: 'kaltwasser' } : c))
  return { ...stock, costItems, meters, readings } as CompareStock
}

function withClosedPeriods(stock: CompareStock, periods: readonly BillingPeriod[], rnd: () => number): CompareStock {
  const closed: Loose[] = []
  const payments: Loose[] = []
  const late = new Map<string, number>()
  let current: CompareStock = stock
  for (const p of periods) {
    const settled = calc.computeSettlement(snapshot.snapshotFor(current, TAX_STOCK_PROPERTY, p), { asOf: COMPARE_TODAY })
    // Vier von fünf Abschlüssen mit Vorbehalt für das Wasser (#1021); die Wasserrechnung kommt danach höher oder
    // niedriger (unten), damit die Nachberechnung etwas zu rechnen hat.
    const reserved = rnd() < 0.8
    const stored: unknown = JSON.parse(JSON.stringify(frozenStand.stampFrozen({ ...settled, letters: {}, ...(reserved ? { reservations: ['Wasser/Abwasser'] } : {}) }, '0.29.0')))
    if (reserved) late.set(`ww${p.key}`, Math.round((rnd() - 0.3) * 40000))
    const year = Number(p.to.slice(0, 4)) + 1
    const sentAt = rnd() < 0.8 ? `${year}-0${3 + Math.floor(rnd() * 6)}-15` : null
    closed.push({ id: `abschluss-${p.key}`, propertyId: TAX_STOCK_PROPERTY, period: p.key, closedAt: `${year}-03-01T10:00:00.000Z`, sentAt, ...snapshot.frozenSettlementOf(stored), settlement: stored })
    for (const st of settled.statements) {
      // Nachzahlung ganz, zum Teil oder gar nicht gezahlt; ein Guthaben manchmal ausgezahlt.
      const r = rnd()
      if (st.balanceCents === 0 || r < 0.3) continue
      const cents = r < 0.7 ? -st.balanceCents : Math.round(-st.balanceCents * 0.4)
      payments.push({ id: `${st.tenancyId}-abr-${p.key}`, tenancyId: st.tenancyId, date: `${year}-07-10`, amountCents: cents, kind: 'settlement', ...(rnd() < 0.5 ? { designatedSettlement: `objekt:${TAX_STOCK_PROPERTY}|${p.key}` } : {}) })
    }
    current = { ...current, closedSettlements: closed.slice() } as CompareStock
  }
  const costItems = current.costItems.map((c) => (late.has(c.id) ? { ...c, amountCents: c.amountCents + (late.get(c.id) ?? 0) } : c))
  return { ...current, costItems, payments: [...current.payments, ...payments] } as CompareStock
}

// Ein Laden mit Option zur Umsatzsteuer und zwei Wohnungen (Fall C der Umsatzsteuer-Goldens, vatCases.ts) als Bestand
// mit Objekt: der eine Bestand des Laufs, an dem eine Rechnung entsteht. Die Zufallsbestände kennen keine Umsatzsteuer;
// dort lehnt die Rechnung auf beiden Seiten mit derselben Meldung ab.
export function vatCompareStock(year = 2025): CompareStock {
  const source = caseCOption({ year, c5: true })
  return {
    ...source,
    properties: [{ id: TAX_STOCK_PROPERTY, kind: 'mfh', cableBuiltBeforeDec2021: null }],
    units: source.units.map((u) => ({ ...u, propertyId: TAX_STOCK_PROPERTY })),
    costItems: source.costItems.map((c) => ({ ...c, propertyId: TAX_STOCK_PROPERTY })),
  } as CompareStock
}

// ---------- Die Bestände eines Startwerts ----------

// Ein Bestand mit dem Ausschnitt, der an ihm gerechnet wird: ein Zeitraum, ein Jahr oder ein Jahr im Umlauf.
export type CompareCase = { label: string; stock: CompareStock; options: { asOf: string; rotate?: number; period?: BillingPeriod; year?: number; distributionOnly?: boolean } }

// Bei welchen Startwerten ein Erzeuger aus `BRANCH_STOCKS` läuft: bei jedem achten, und bei welchen, hängt allein an
// seinem Namen. Ein neuer Eintrag in `BRANCH_STOCKS` läuft so ohne Änderung mit und verschiebt weder die Startwerte der
// übrigen Erzeuger noch ihre festgeschriebenen Zahlen (server/test/fixtures/kern/gedeckt.json). Die acht Dateien der CI
// nehmen jeden achten Startwert; der Umlauf geht über je acht Startwerte hinweg, damit jede Datei jeden Erzeuger sieht.
const BRANCH_EVERY = 8
const slotOf = (name: string): number => [...name].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) % 9973, 7) % BRANCH_EVERY
export const runsBranch = (name: string, seed: number): boolean => (Math.floor(seed / 8) + (seed % 8)) % BRANCH_EVERY === slotOf(name)

// ---------- Krumm gespeicherte Tage und Monate (#1363, #1374) ----------

// Zu einem krumm geschriebenen Bestand der von Hand richtig geschriebene: derselbe Bestand, aus dem er entstanden ist.
// Die Liste gewollter Abweichungen misst daran (kernelDifferences.ts, `krumme-daten`).
const STRAIGHT = new WeakMap<object, CompareStock>()
export const straightOf = (stock: CompareStock): CompareStock | undefined => STRAIGHT.get(stock)
// Für einen Bestand aus einer Datenbank (scripts/kernel-compare-db.mjs): Dort gibt es keinen von Hand richtig
// geschriebenen; als Maß gilt der Bestand, wie der Kern von heute ihn liest.
export const registerStraight = (crooked: CompareStock, straight: CompareStock): void => { STRAIGHT.set(crooked, straight) }

// Derselbe Bestand, aber mit Tagen und Monaten, wie sie in einem alten oder von Hand bearbeiteten Bestand stehen: ohne
// führende Null (2025-7-1), in deutscher Schreibweise (01.07.2025), mit Uhrzeit, ein Monat als 2025-7 oder 07.2025, ein
// leerer Auszug statt keiner Angabe, ein 30.02. für den 02.03. und ein krumm geschriebener Verkaufstag. Jede Schreibweise
// ist eine, die der Kern von heute eindeutig liest (readableDays.ts); der richtig geschriebene Bestand ist der Ausgang.
// 0.29.0 las solche Werte nicht: Ein Monat „2025-7“ zählte still nicht mit, an einem krummen Tag brach die Rechnung ab.
export function crookedStock(straight: CompareStock, seed: number): CompareStock {
  const rnd = makeRng(seed * 4409 + 1363)
  const pick = <T>(list: readonly T[]): T => list[Math.min(list.length - 1, Math.floor(rnd() * list.length))] as T
  // Eine Stufe ab 2024 (die Jahre, die verglichen werden) steht immer krumm da, alles andere jedes zweite Mal. Zahlungen
  // und Ablesungen bleiben beim Würfeln: Stünden auch sie alle krumm da, bliebe 0.29.0 an fast jedem Bestand hängen.
  const keeps = (iso: string, step: boolean): boolean => { const kept = rnd() < 0.5; return step && iso.slice(0, 4) >= '2024' ? false : kept }
  const day = (iso: unknown, step = false): unknown => {
    if (typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(iso) || keeps(iso, step)) return iso
    const [y, m, d] = [iso.slice(0, 4), iso.slice(5, 7), iso.slice(8, 10)]
    // Der 02.03. eines Jahres ohne Schalttag lässt sich als 30.02. schreiben: Der Tag läuft über.
    if (m === '03' && d === '02' && Number(y) % 4 !== 0) return pick([`${y}-02-30`, `30.02.${y}`, `30.2.${y}`])
    return pick([`${y}-${Number(m)}-${Number(d)}`, `${d}.${m}.${y}`, `${Number(d)}.${Number(m)}.${y}`, `${iso}T00:00:00.000Z`])
  }
  const month = (iso: unknown): unknown => {
    if (typeof iso !== 'string' || !/^\d{4}-\d{2}$/.test(iso) || keeps(iso, true)) return iso
    return pick([`${iso.slice(0, 4)}-${Number(iso.slice(5, 7))}`, `${iso.slice(5, 7)}.${iso.slice(0, 4)}`, `${iso}-01`])
  }
  const steps = (list: unknown): unknown => (Array.isArray(list) ? list.map((x: Loose) => ({ ...x, from: month(x.from) })) : list)
  const tenancies = ((straight.tenancies as unknown as Loose[]) ?? []).map((t) => ({
    ...t, start: day(t.start), end: t.end === null ? pick([null, '']) : day(t.end),
    prepayments: steps(t.prepayments), baseRents: steps(t.baseRents), ...(t.flatRates ? { flatRates: steps(t.flatRates) } : {}), ...(t.heatingPrepayments ? { heatingPrepayments: steps(t.heatingPrepayments) } : {}),
    ...(Array.isArray(t.personHistory) ? { personHistory: t.personHistory.map((x: Loose) => ({ ...x, from: day(x.from, true) })) } : {}),
  }))
  const crooked = {
    ...straight, tenancies,
    payments: ((straight.payments as unknown as Loose[]) ?? []).map((x) => ({ ...x, date: day(x.date) })),
    readings: ((straight.readings as unknown as Loose[]) ?? []).map((x) => ({ ...x, date: day(x.date) })),
    properties: ((straight.properties as unknown as Loose[]) ?? []).map((x) => ({ ...x, ...(x.archivedOn ? { archivedOn: day(x.archivedOn) } : {}), ...(x.ownershipTransferOn ? { ownershipTransferOn: day(x.ownershipTransferOn) } : {}) })),
  } as unknown as CompareStock
  STRAIGHT.set(crooked, straight)
  return crooked
}

// **Woran 0.29.0 nicht fertig wird**: Ein Einzug ohne führende Null („2023-7-1“) zusammen mit einem Zahlungstag in
// deutscher Schreibweise („01.07.2023“). Das Mietkonto von 0.29.0 zählt dann Monat für Monat vom Einzug zur Zahlung und
// vergleicht dabei Texte, die nie zusammenkommen: eine Schleife ohne Ende, bis der Speicher voll ist. Jede andere
// Mischung der Schreibweisen endet (mit falschem Ergebnis oder einer Meldung). An einem solchen Bestand rechnet der
// Vergleich 0.29.0 gar nicht erst (kernelRun.ts); der Kern von heute endet dort wie überall (kernel-compare.test.ts).
export function hangs029(stock: CompareStock): boolean {
  const loose = (value: unknown): boolean => typeof value === 'string' && /^\d{4}-\d{1,2}-\d{1,2}$/.test(value) && !/^\d{4}-\d{2}-\d{2}$/.test(value)
  const german = (value: unknown): boolean => typeof value === 'string' && /^\d{1,2}\.\d{1,2}\.\d{4}$/.test(value)
  return ((stock.tenancies as unknown as Loose[]) ?? []).some((t) => loose(t.start)) && ((stock.payments as unknown as Loose[]) ?? []).some((x) => german(x.date))
}

// Stufen mitten in jedem verglichenen Jahr: Vorauszahlung ab Juli, Kaltmiete ab April, Personenzahl ab dem 1. September,
// jedes Jahr ein anderer Betrag. Krumm geschrieben trifft so jede Abrechnung, jedes Mietkonto und jede Anlage V eine
// krumme Stufe; ein Kern, der „2025-7“ als August läse, rechnete ein Zwölftel anders (kernel-compare.test.ts).
export function withYearlySteps(stock: CompareStock, shiftMonths = 0): CompareStock {
  const month = (year: number, m: number): string => { const k = year * 12 + m - 1 + shiftMonths; return `${Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, '0')}` }
  const sorted = <T extends Loose>(list: T[]): T[] => list.slice().sort((a, b) => (String(a.from) < String(b.from) ? -1 : String(a.from) > String(b.from) ? 1 : 0))
  return { ...stock, tenancies: ((stock.tenancies as unknown as Loose[]) ?? []).map((t, i) => {
    const years = [2024, 2025, 2026, 2027, 2028]
    const base = (list: unknown): Loose[] => (Array.isArray(list) ? (list as Loose[]).filter((x) => String(x.from) < '2024') : [])
    const first = (list: unknown, fallback: number): number => { const x = (Array.isArray(list) ? list as Loose[] : [])[0]; return typeof x?.monthlyCents === 'number' ? x.monthlyCents : fallback }
    const persons = typeof t.persons === 'number' ? t.persons : 1
    return {
      ...t,
      prepayments: sorted([...base(t.prepayments), ...years.map((y, k) => ({ from: month(y, 7), monthlyCents: first(t.prepayments, 15000) + 700 * (k + 1) + 100 * i }))]),
      baseRents: sorted([...base(t.baseRents), ...years.map((y, k) => ({ from: month(y, 4), monthlyCents: first(t.baseRents, 60000) + 1300 * (k + 1) + 100 * i }))]),
      personHistory: sorted([...base(t.personHistory).map((x) => ({ ...x })), ...years.map((y, k) => ({ from: `${month(y, 9)}-01`, persons: persons + ((k + i) % 2) }))]),
    }
  }) } as unknown as CompareStock
}

export const CROOKED_LABEL = 'krumme Tage und Monate'
// Der Ausgang: der Grundbestand, bei einem Teil mit Verkauf im Jahr und mit einem Auszug am 02.03. (schreibbar als 30.02.).
export function crookedCase(seed: number): CompareCase {
  let straight = baseCompareStock(seed)
  if (seed % 3 === 0) straight = withSale(withCheapRent(straight), seed)
  const first = (straight.tenancies as unknown as Loose[])[0]
  if (first && seed % 2 === 0) straight = { ...straight, tenancies: (straight.tenancies as unknown as Loose[]).map((t) => (t === first ? { ...t, end: '2026-03-02' } : t)) } as unknown as CompareStock
  straight = withYearlySteps(straight)
  return { label: CROOKED_LABEL, stock: crookedStock(straight, seed), options: { asOf: COMPARE_TODAY, rotate: seed } }
}

// ---------- Zwei Zählerwechsel am selben Tag (#1361) ----------

// Zu einem Bestand, in dem zwei Wechsel eines Tages umgekehrt eingetragen sind, derselbe mit den Wechseln in der
// wirklichen Reihenfolge. Die Liste gewollter Abweichungen misst daran (kernelDifferences.ts, `zaehlerwechsel-selber-tag`).
const ORDERED = new WeakMap<object, CompareStock>()
export const orderedOf = (stock: CompareStock): CompareStock | undefined => ORDERED.get(stock)
export const SAME_DAY_LABEL = 'Zählerwechsel am selben Tag'
// Der Grundbestand mit Wasserzählern; an jedem Zähler mit Ständen davor und danach wird am 15.03.2026 zweimal
// gewechselt: vom laufenden Stand auf 0 und von 0 auf ein Gerät, das mit dem halben früheren Stand beginnt. Eingetragen
// ist der zweite Wechsel vor dem ersten; 0.29.0 rechnete daraus einen negativen Verbrauch und ließ den Rest unverteilt.
export function sameDaySwapCase(seed: number): CompareCase {
  const straight = baseCompareStock(seed * 3)
  const all = (straight.readings as unknown as Loose[]) ?? []
  const [right, reversed]: [Loose[], Loose[]] = [[...all], [...all]]
  for (const m of (straight.meters as unknown as Loose[]) ?? []) {
    const own = all.filter((r) => r.meterId === m.id)
    const before = own.filter((r) => String(r.date) < '2026-03-15').sort((a, b) => (String(a.date) < String(b.date) ? -1 : 1)).at(-1)
    const after = own.filter((r) => String(r.date) > '2026-03-15').sort((a, b) => (String(a.date) < String(b.date) ? -1 : 1))[0]
    if (!before || !after || after.replacement === true || typeof before.value !== 'number' || typeof after.value !== 'number' || after.value <= before.value) continue
    // Der spätere Stand liegt über dem Startstand des zweiten Geräts (der Hälfte des früheren).
    const running = Math.round(((before.value + after.value) / 2) * 10) / 10
    const first = { id: `${String(m.id)}@a`, meterId: m.id, date: '2026-03-15', value: 0, replacement: true, oldEndValue: running }
    const second = { id: `${String(m.id)}@b`, meterId: m.id, date: '2026-03-15', value: Math.round(before.value * 5) / 10, replacement: true, oldEndValue: 0 }
    // Beginnt das Gerät davor bei 0 und steht seither bei 0, springt die umgekehrte Eintragung am Rand nicht zurück (von 0 auf
    // den Endstand 0): Sie bleibt, wie in 0.29.0 (shared/readingOrder.ts, „was deshalb unkorrigiert bleibt“). Der Maßstab
    // führt diesen Zähler deshalb so, wie er gespeichert ist; umgestellt wird nur, was der Kern umstellen darf.
    right.push(...(before.value === 0 ? [second, first] : [first, second]))
    reversed.push(second, first)
  }
  const stock = { ...straight, readings: reversed } as unknown as CompareStock
  ORDERED.set(stock, { ...straight, readings: right } as unknown as CompareStock)
  return { label: SAME_DAY_LABEL, stock, options: { asOf: COMPARE_TODAY, rotate: seed } }
}

// Derselbe Bestand mit den Wechseln in der wirklichen Reihenfolge. Er läuft eigens durch den Vergleich: 0.29.0 rechnete ihn
// richtig, also darf dort nichts abweichen. Sonst deckte der Eintrag der Liste einen Fehler, der an jedem Tag mit zwei
// Wechseln greift, denn er misst den umgekehrten Bestand nur an diesem.
export const SAME_DAY_ORDERED_LABEL = 'Zählerwechsel am selben Tag, richtig eingetragen'
export function sameDayOrderedCase(seed: number): CompareCase {
  const made = sameDaySwapCase(seed)
  return { label: SAME_DAY_ORDERED_LABEL, stock: orderedOf(made.stock) ?? made.stock, options: made.options }
}
// Das alte Gerät wird zur Prüfung ausgebaut und am selben Tag wieder eingebaut; das Ersatzgerät lief dazwischen 0,2. Richtig
// eingetragen (vom laufenden Stand auf 0, dann von 0,2 auf den laufenden Stand). Umgekehrt gelesen schlössen die Stände
// lückenlos aneinander an, und doch ist es falsch: Die gespeicherte Reihenfolge springt nirgends zurück und bleibt.
export const SAME_DAY_BACK_LABEL = 'Zählerwechsel am selben Tag, altes Gerät zurück'
export function sameDayBackCase(seed: number): CompareCase {
  const straight = baseCompareStock(seed * 3)
  const all = (straight.readings as unknown as Loose[]) ?? []
  const readings: Loose[] = [...all]
  for (const m of (straight.meters as unknown as Loose[]) ?? []) {
    const own = all.filter((r) => r.meterId === m.id)
    const before = own.filter((r) => String(r.date) < '2026-03-15').sort((a, b) => (String(a.date) < String(b.date) ? -1 : 1)).at(-1)
    const after = own.filter((r) => String(r.date) > '2026-03-15').sort((a, b) => (String(a.date) < String(b.date) ? -1 : 1))[0]
    if (!before || !after || after.replacement === true || typeof before.value !== 'number' || typeof after.value !== 'number' || after.value <= before.value) continue
    const running = Math.round(((before.value + after.value) / 2) * 10) / 10
    readings.push({ id: `${String(m.id)}@a`, meterId: m.id, date: '2026-03-15', value: 0, replacement: true, oldEndValue: running },
      { id: `${String(m.id)}@b`, meterId: m.id, date: '2026-03-15', value: running, replacement: true, oldEndValue: 0.2 })
  }
  return { label: SAME_DAY_BACK_LABEL, stock: { ...straight, readings } as unknown as CompareStock, options: { asOf: COMPARE_TODAY, rotate: seed } }
}

// Der Bestand der Gegenprobe der Verteilung bzw. die Wohnung mit Zimmern zu einem Startwert, mit ihrem Zeitraum.
export function distributionCase(seed: number, kind: 'Verteilung' | 'Zimmer' = 'Verteilung'): CompareCase {
  const made = (kind === 'Zimmer' ? roomStock : distributionStock)(seed)
  return { label: kind, stock: made.source, options: { asOf: `${Number(made.period.to.slice(0, 4)) + 2}-03-15`, period: made.period, distributionOnly: true } }
}
// Ein Erzeuger aus `BRANCH_STOCKS` zu einem Startwert.
export function branchCase(name: string, seed: number): CompareCase {
  const make = BRANCH_STOCKS[name]
  if (!make) throw new Error(`BRANCH_STOCKS kennt „${name}“ nicht`)
  const made = make(seed)
  return { label: name, stock: made.source, options: { asOf: BRANCH_STOCK_TODAY, ...(made.year === undefined ? { rotate: seed } : { year: made.year }) } }
}

// Gebaute Häuser zu Korrekturen, die die Zufallsbestände nicht mit Beträgen treffen (kernelDifferences.ts). Kalenderjahr 2025.
const builtHouse = (over: Record<string, unknown>): CompareStock => ({
  properties: [{ id: 'h', name: 'Haus', kind: 'mfh', cableBuiltBeforeDec2021: null }], meters: [], readings: [], payments: [], closedSettlements: [], ...over,
}) as unknown as CompareStock
const builtTenancy = (id: string, unitId: string, persons: number) => ({
  id, unitId, tenantName: id, persons, personHistory: [], start: '2024-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2024-01', monthlyCents: 50000 }],
})
// #1422: Wohnung und Laden mit Vorwegabzug; der Laden wird am 01.04. zur Wohnung, beide verlassen am 01.07. die Abrechnung.
export function commercialMoveStock(): CompareStock {
  const away = [{ from: '2025-07-01', usage: 'ausgenommen' }]
  const unit = (id: string, over: Record<string, unknown>) => ({ id, propertyId: 'h', name: id, areaM2: 50, participates: true, usageChanges: away, ...over })
  return builtHouse({
    units: [unit('a', { kind: 'wohnung' }), unit('g', { kind: 'gewerbe', kindChanges: [{ from: '2025-04-01', kind: 'wohnung' }] })],
    tenancies: [builtTenancy('ta', 'a', 1), builtTenancy('tg', 'g', 1)],
    costItems: ['area', 'units', 'persons'].map((key) => ({ id: key, propertyId: 'h', period: '2025-01', category: 'Müllbeseitigung', description: key, amountCents: 36500, key, commercialShare: { mode: 'amount', amountCents: 14600 } })),
  })
}
// #1447: Die eigene Wohnung hat keine Personenzahl, der vermietete Laden wird am 31.12. zur Wohnung; Rest nach Personen.
export function emptySideStock(): CompareStock {
  const unit = (id: string, over: Record<string, unknown>) => ({ id, propertyId: 'h', name: id, areaM2: 50, participates: true, ...over })
  return builtHouse({
    units: [unit('a', { kind: 'wohnung', participates: false, selfUsed: true }), unit('g', { kind: 'gewerbe', kindChanges: [{ from: '2025-12-31', kind: 'wohnung' }] })],
    tenancies: [builtTenancy('tg', 'g', 1)],
    costItems: [{ id: 'persons', propertyId: 'h', period: '2025-01', category: 'Müllbeseitigung', description: 'Müll', amountCents: 36500, key: 'persons', commercialShare: { mode: 'amount', amountCents: 14600 } }],
  })
}
// #1591: Der Laden liegt bis zu seinem Umbau zur Wohnung am 01.07. außerhalb der Abrechnung, eine andere Gewerbeeinheit gibt es nicht.
export function outsideSideStock(): CompareStock {
  const unit = (id: string, over: Record<string, unknown>) => ({ id, propertyId: 'h', name: id, areaM2: 50, participates: true, ...over })
  return builtHouse({
    units: [unit('a', { kind: 'wohnung' }), unit('g', { kind: 'gewerbe', participates: false, kindChanges: [{ from: '2025-07-01', kind: 'wohnung' }], usageChanges: [{ from: '2025-07-01', usage: 'vermietet' }] })],
    tenancies: [builtTenancy('ta', 'a', 1), builtTenancy('tg', 'g', 1)],
    costItems: ['area', 'units'].map((key) => ({ id: key, propertyId: 'h', period: '2025-01', category: 'Müllbeseitigung', description: key, amountCents: 36500, key, commercialShare: { mode: 'amount', amountCents: 14600 } })),
  })
}
// #1493: Einzelbeträge, für die eigene Wohnung ist keiner eingetragen. Offen sind 600 €, sie gehören ganz ihr.
export function openAmountsStock(): CompareStock {
  const unit = (id: string, over: Record<string, unknown>) => ({ id, propertyId: 'h', name: id, areaM2: 50, participates: true, ...over })
  return builtHouse({
    units: [unit('a', {}), unit('eigen', { participates: false, selfUsed: true })],
    tenancies: [builtTenancy('ta', 'a', 1)],
    costItems: [{ id: 'beträge', propertyId: 'h', period: '2025-01', category: 'Müllbeseitigung', description: 'Müll', amountCents: 120000, key: 'amounts', tenancyAmounts: { ta: 60000 } }],
  })
}
// #1429: Wasser hinter einem Hauptzähler. „x“ hat der Vermieter bis Mitte 2023 selbst genutzt, seitdem vermietet, ihr Zähler deckt die
// ganze Mietzeit im Jahr (Einzug am 01.03.2025); „eigen“ nutzt er selbst, ohne Zähler.
export function earlierSelfUseStock(): CompareStock {
  return builtHouse({
    units: [
      { id: 'eigen', propertyId: 'h', name: 'eigen', areaM2: 50, participates: false, selfUsed: true, selfPersons: 2 },
      { id: 'x', propertyId: 'h', name: 'x', areaM2: 50, participates: false, selfUsed: true, selfPersons: 2, usageChanges: [{ from: '2023-07-01', usage: 'vermietet' }] },
    ],
    tenancies: [{ ...builtTenancy('tx', 'x', 1), start: '2025-03-01' }],
    costItems: [{ id: 'wasser', propertyId: 'h', period: '2025-01', category: 'Wasser/Abwasser', description: 'Wasser', amountCents: 100000, key: 'meter', meterType: 'kaltwasser' }],
    meters: [{ id: 'hz', propertyId: 'h', unitId: null, type: 'kaltwasser', name: 'Haupt', unit: 'm³' }, { id: 'zx', propertyId: 'h', unitId: 'x', type: 'kaltwasser', name: 'x', unit: 'm³' }],
    readings: [['hz', '2024-12-31', 0], ['hz', '2025-12-31', 200], ['zx', '2025-02-28', 0], ['zx', '2025-12-31', 60]].map(([meterId, date, value], i) => ({ id: `r${i}`, meterId, date, value })),
  })
}

// #1448: wie eben, aber „x“ nutzt der Vermieter das ganze Jahr selbst, und ihr Zähler ist erst ab dem 28.02.2025 abgelesen.
export function ownGapStock(): CompareStock {
  const stock = earlierSelfUseStock()
  return { ...stock, units: stock.units.map((u) => ({ ...u, usageChanges: [] })), tenancies: [] }
}

// Ein Mieter „m“ (60 m³) und die eigene Wohnung „e“ hinter einem Hauptzähler mit 300 m³, 1.000 € Wasser. `gap`: was fehlt.
//   - `tenant` (#1469): „e“ hat keinen Zähler, und beim Mieter fehlt der 1. Januar;
//   - `shifted` (#1470): der Mieter zieht am 30.06. aus, sein Zähler ist vom 31.03. bis 31.12. abgelesen;
//   - `own` (#1471): „e“ hat 40 m³, abgelesen nur bis 30.06.;
//   - `mainShort` (#1483): wie `own`, der Hauptzähler nur bis 30.12. abgelesen;
//   - `hot` (#1474): „e“ hat 40 m³ kalt und 20 m³ warm, das Warmwasser abgelesen nur bis 30.06.;
//   - `boiler` (#1473): alles abgelesen, der Hauptzähler zeigt 100 m³, „m“ misst dazu 20 m³ warm hinter dem Boiler.
//   - `unread` (#1471): alles abgelesen, „e“ hat einen zweiten Zähler ohne jede Ablesung;
//   - `swapped` (#1496): Zählertausch bei „e“ zum Jahresende;
//   - `dent` (#1510): der Stand bei „m“ steigt bis 30.06. auf 80 m³ und fällt bis zum Jahresende auf 60.
export function meterGapHouse(gap: 'tenant' | 'shifted' | 'own' | 'hot' | 'boiler' | 'mainShort' | 'unread' | 'forgotten' | 'swapped' | 'late' | 'dent'): CompareStock {
  const meter = (id: string, unitId: string | null, type = 'kaltwasser') => ({ id, propertyId: 'h', unitId, type, name: id, unit: 'm³' })
  const [start, end, half] = ['2024-12-31', '2025-12-31', '2025-06-30']
  const own = gap !== 'tenant' && gap !== 'shifted'
  const rows: [string, string, number][] = [['hz', start, 0], ['hz', gap === 'mainShort' ? '2025-12-30' : end, gap === 'boiler' ? 100 : 300],
    ['zm', gap === 'tenant' ? '2025-01-01' : gap === 'shifted' ? '2025-03-31' : start, 0], ['zm', end, 60],
    ...(gap === 'dent' ? [['zm', half, 80]] as [string, string, number][] : []),
    ...(own ? [['ze', start, 0], ['ze', gap === 'own' || gap === 'mainShort' ? half : end, 40]] as [string, string, number][] : []),
    ...(gap === 'hot' ? [['we', start, 0], ['we', half, 20]] as [string, string, number][] : gap === 'boiler' ? [['wm', start, 0], ['wm', end, 20]] as [string, string, number][] : []),
    // Ein Zähler im Bad, beide am 15.12.2024 abgelesen, danach nur der andere.
    // Der alte zuletzt am 31.12.2024 abgelesen, der neue „ze“ schon ab 20.12.
    ...(gap === 'swapped' ? [['zn', '2023-12-31', 0], ['zn', start, 30], ['ze', '2024-12-20', -1]] as [string, string, number][] : []),
    // Der alte zuletzt am 30.06.2024 abgelesen, der neue „ze“ erst ab 31.10.: getauscht oder vergessen (#1496).
    ...(gap === 'late' ? [['zn', '2023-12-31', 0], ['zn', '2024-06-30', 30], ['ze', '2024-10-31', -5]] as [string, string, number][] : []),
    ...(gap === 'forgotten' ? [['zn', '2023-12-15', 0], ['zn', '2024-12-15', 9], ['ze', '2023-12-15', 0]] as [string, string, number][] : [])]
  return builtHouse({
    units: [{ id: 'm', propertyId: 'h', name: 'm', areaM2: 50, participates: true, ...(gap === 'boiler' ? { noConnection: ['warmwasser'] } : {}) }, { id: 'e', propertyId: 'h', name: 'e', areaM2: 50, participates: false, selfUsed: true, selfPersons: 2 }],
    tenancies: [{ ...builtTenancy('tm', 'm', 1), ...(gap === 'shifted' ? { end: half } : {}) }],
    costItems: [{ id: 'wasser', propertyId: 'h', period: '2025-01', category: 'Wasser/Abwasser', description: 'Wasser', amountCents: 100000, key: 'meter', meterType: 'kaltwasser' }],
    meters: [meter('hz', null), meter('zm', 'm'), ...(own ? [meter('ze', 'e')] : []), ...(gap === 'unread' || gap === 'forgotten' || gap === 'swapped' || gap === 'late' ? [meter('zn', 'e')] : []), ...(gap === 'hot' ? [meter('we', 'e', 'warmwasser')] : gap === 'boiler' ? [meter('wm', 'm', 'warmwasser')] : [])],
    readings: rows.map(([meterId, date, value], i) => ({ id: `r${i}`, meterId, date, value })),
  })
}

// #1545: „e“ ohne Zähler, der Hauptzähler (300 m³) bis zum Jahresende abgelesen, ein neuer schon ab 21.11.
export function overlappingMainStock(): CompareStock {
  const stock = meterGapHouse('own')
  const read = (id: string, date: string, value: number) => ({ id, meterId: 'hn', date, value })
  return {
    ...stock, meters: [...stock.meters.filter((m) => m.id !== 'ze'), { id: 'hn', propertyId: 'h', unitId: null, type: 'kaltwasser', name: 'hn', unit: 'm³' }] as CompareStock['meters'],
    readings: [...stock.readings.filter((r) => r.meterId !== 'ze'), read('n1', '2025-11-21', 0), read('n2', '2025-12-31', 33)] as CompareStock['readings'],
  }
}

// #1580: „e“ ohne Zähler, zwei Hausanschlüsse. „hz“ misst seit Juli 2024 durch (100 m³), am älteren zeigt „hb“ bis 15.11. 250 m³ und „hn“ ab 01.10. 50 m³.
// `made`: Beginn des ersten, erster Stand des neuen, letzter des alten, Verbrauch der drei, Betrag.
export function twoConnectionsStock(made: { since: string, from: string, to: string, used: [number, number, number], cents: number } = { since: '2024-07-01', from: '2025-10-01', to: '2025-11-15', used: [100, 250, 50], cents: 100000 }): CompareStock {
  const stock = meterGapHouse('tenant')
  const main = (id: string) => ({ id, propertyId: 'h', unitId: null, type: 'kaltwasser', name: id, unit: 'm³' })
  const [one, old, fresh] = made.used
  const rows: [string, string, number][] = [['zm', '2024-12-31', 0], ['zm', '2025-12-31', 60], ['hz', made.since, 0], ['hz', '2024-12-31', 500], ['hz', '2025-12-31', 500 + one],
    ['hb', '2024-01-01', 0], ['hb', '2024-12-31', 1000], ['hb', made.to, 1000 + old], ['hn', made.from, 0], ['hn', '2025-12-31', fresh]]
  return {
    ...stock, meters: [...stock.meters, main('hb'), main('hn')] as CompareStock['meters'], costItems: stock.costItems.map((x) => ({ ...x, amountCents: made.cents })),
    readings: rows.map(([meterId, date, value], i) => ({ id: `r${i}`, meterId, date, value })) as CompareStock['readings'],
  }
}
export const TWO_CONNECTIONS_LABEL = 'Zwei Hausanschlüsse, an einem getauscht'
export function twoConnectionsCase(seed: number): CompareCase {
  const day = (month: number): string => `2025-${String(month).padStart(2, '0')}-${String(1 + (seed * 11) % 28).padStart(2, '0')}`
  const from = 3 + (seed * 5) % 6
  const stock = twoConnectionsStock({
    since: ['2023-07-01', '2024-01-01', '2024-07-01'][seed % 3] ?? '2024-01-01', from: day(from), to: day(from + 1 + seed % 3), cents: 50000 + (seed * 7919) % 90000,
    used: [50 + (seed * 13) % 200, 50 + (seed * 17) % 200, 20 + (seed * 29) % 100],
  })
  // Nur das Jahr des Tauschs: Der unabhängige Rechner braucht je Zeitraum Sekunden.
  return { label: TWO_CONNECTIONS_LABEL, stock, options: { asOf: COMPARE_TODAY, period: calendarYearPeriod(2025) } }
}

// #1554: zwei Mieter (60 und 40 m³), 200 m³ Garten über einen Zwischenzähler, der am 30.06. ohne Lücke getauscht wurde; das Haus 300 m³.
export function swappedSubMeterStock(): CompareStock {
  const stock = tenantGapStock()
  const garden = (id: string) => ({ id, propertyId: 'h', unitId: null, type: 'kaltwasser', name: id, unit: 'm³', scope: 'common' })
  const rows: [string, string, number][] = [['ze', '2025-12-31', 40], ['g1', '2024-12-31', 5], ['g1', '2025-06-30', 125], ['g2', '2025-06-30', 0], ['g2', '2025-12-31', 80]]
  return {
    ...stock, meters: [...stock.meters, garden('g1'), garden('g2')] as CompareStock['meters'],
    costItems: stock.costItems.map((x) => ({ ...x, meterRest: { referenceMeterId: null, behindMeterIds: null, key: 'area', unitIds: null, subMeters: ['g1', 'g2'].map((meterId) => ({ meterId, target: 'excluded' })) } })) as CompareStock['costItems'],
    readings: [...stock.readings.filter((r) => r.meterId !== 'ze' || r.date !== '2025-06-30'), ...rows.map(([meterId, date, value], i) => ({ id: `s${i}`, meterId, date, value }))] as CompareStock['readings'],
  }
}

// Derselbe Bestand mit Tauschtag, Verbrauch und Betrag nach dem Startwert, bei jedem dritten ein zweites Mal getauscht (#1554).
export const SWAPPED_SUB_LABEL = 'Zwischenzähler ohne Lücke getauscht'
export function swappedSubCase(seed: number): CompareCase {
  const stock = swappedSubMeterStock()
  const month = (n: number): string => `2025-${String(1 + n).padStart(2, '0')}-${String(1 + (seed * 7) % 28).padStart(2, '0')}`
  const days = [month((seed * 5) % 6), ...(seed % 3 === 0 ? [month(6 + (seed % 5))] : [])]
  const rows = days.flatMap((day, i): [string, string, number][] => [[`g${i + 1}`, day, 10 + (seed * 13 + i * 17) % 90], [`g${i + 2}`, day, (seed + i) % 4]])
  const last = days.length + 1
  const names = Array.from({ length: last }, (_, i) => `g${i + 1}`)
  rows.push(['g1', '2024-12-31', 5], [`g${last}`, '2025-12-31', 40 + (seed * 29) % 70])
  const garden = stock.meters.find((m) => m.id === 'g1')
  return {
    label: SWAPPED_SUB_LABEL, options: { asOf: COMPARE_TODAY },
    stock: {
      ...stock, meters: [...stock.meters.filter((m) => m.id !== 'g1' && m.id !== 'g2'), ...names.map((id) => ({ ...garden, id, name: id }))] as CompareStock['meters'],
      costItems: stock.costItems.map((x) => ({ ...x, amountCents: 50000 + (seed * 7919) % 90000, meterRest: { ...x.meterRest, subMeters: names.map((meterId) => ({ meterId, target: 'excluded' })) } })) as CompareStock['costItems'],
      readings: [...stock.readings.filter((r) => r.meterId !== 'g1' && r.meterId !== 'g2'), ...rows.map(([meterId, date, value], i) => ({ id: `t${i}`, meterId, date, value }))] as CompareStock['readings'],
    },
  }
}

// #1547: 100,01 € nach Einheiten auf zwei gleiche Mieter, bei einem nicht vereinbart.
export function notAgreedCentStock(): CompareStock {
  const stock = tenantGapStock()
  return {
    ...stock, meters: [], readings: [],
    costItems: [{ id: 'garten', propertyId: 'h', period: '2025-01', category: 'Gartenpflege', description: 'Garten', amountCents: 10001, key: 'units', notAgreedTenancyIds: ['tm'] }] as unknown as CompareStock['costItems'],
  }
}

// #1539: wie `own`, aber in „e“ wohnt ein Mieter.
export function tenantGapStock(): CompareStock {
  const stock = meterGapHouse('own')
  return {
    ...stock, units: stock.units.map((u) => (u.id === 'e' ? { ...u, participates: true, selfUsed: false, selfPersons: null } : u)) as CompareStock['units'],
    tenancies: [...stock.tenancies, builtTenancy('te', 'e', 1)] as unknown as CompareStock['tenancies'],
  }
}

// #1483: Die Position gilt für beide Wohnungen, „e“ steht außerhalb der Abrechnung, und nur der Hauptzähler ist abgelesen.
export function participantsRestStock(): CompareStock {
  const stock = meterGapHouse('own')
  return {
    ...stock, units: stock.units.map((u) => (u.id === 'e' ? { ...u, selfUsed: false, selfPersons: null } : u)) as CompareStock['units'],
    costItems: stock.costItems.map((x) => ({ ...x, participantUnitIds: ['m', 'e'] })), readings: stock.readings.filter((r) => r.meterId === 'hz'),
  }
}

// #1450: Wohnung mit zwei Zimmern hinter einem Zähler, nach Personen geteilt; „z1“ steht leer, „z2“ nutzt der Vermieter ohne Personenzahl.
export function ownRoomStock(): CompareStock {
  const unit = (id: string, over: Record<string, unknown>) => ({ id, propertyId: 'h', name: id, areaM2: 20, participates: true, ...over })
  return builtHouse({
    units: [unit('a', { areaM2: 50 }), unit('w', { areaM2: 40, participates: false }), unit('z1', { parentUnitId: 'w' }), unit('z2', { parentUnitId: 'w', participates: false, selfUsed: true })],
    tenancies: [builtTenancy('ta', 'a', 1)],
    costItems: [{ id: 'wasser', propertyId: 'h', period: '2025-01', category: 'Wasser/Abwasser', description: 'Wasser', amountCents: 100000, key: 'meter', meterType: 'kaltwasser', roomSplit: 'persons' }],
    meters: [{ id: 'za', propertyId: 'h', unitId: 'a', type: 'kaltwasser', name: 'a', unit: 'm³' }, { id: 'zw', propertyId: 'h', unitId: 'w', type: 'kaltwasser', name: 'w', unit: 'm³' }],
    readings: [['za', '2024-12-31', 0], ['za', '2025-12-31', 8], ['zw', '2024-12-31', 0], ['zw', '2025-12-31', 2]].map(([meterId, date, value], i) => ({ id: `r${i}`, meterId, date, value })),
  })
}

// #1475: wie eben, das leere Zimmer hat einen Mieter mit 0 Personen, der Hauptzähler zeigt 12 m³, und der Allgemeinverbrauch von 2 m³ geht
// im Verhältnis der Zähler: „a“ 8 von 10 Teilen, die Wohnung mit Zimmern 2.
// Kosten, die in der Abrechnung niemand trägt oder die eine Wohnung doppelt zählen, in einem Haus mit eigener Wohnung (#1442, #1502, #1508, #1509, #1514).
export type LooseCase = 'Anteile' | 'Beträge' | 'Zimmer' | 'Hauptzähler' | 'ohne Fläche' | 'ohne Personen' | 'Überschneidung' | 'Vorwegabzug' | 'Einheit außerhalb' | 'Einheit außerhalb, Geräte' | 'Einheit nimmt nicht teil' | 'Zimmer nimmt nicht teil' | 'Zwischenzähler beim Vermieter'
export function looseStock(kind: LooseCase): CompareStock {
  const unit = (id: string, over: Record<string, unknown> = {}) => ({ id, propertyId: 'h', name: id, areaM2: 50, participates: true, ...over })
  const own = { participates: false, selfUsed: true }
  const item = (over: Record<string, unknown>) => [{ id: 'müll', propertyId: 'h', period: '2025-01', category: 'Müllbeseitigung', description: 'Müll', amountCents: 120000, key: 'area', ...over }]
  const water = { category: 'Wasser/Abwasser', description: 'Wasser', key: 'meter', meterType: 'kaltwasser' }
  const metered = (list: [string, string | null, number][]) => ({
    meters: list.map(([id, unitId]) => ({ id, propertyId: 'h', unitId, type: 'kaltwasser', name: id, unit: 'm³' })),
    readings: list.flatMap(([meterId, , value]) => [{ id: `${meterId}0`, meterId, date: '2024-12-31', value: 0 }, { id: `${meterId}1`, meterId, date: '2025-12-31', value }]),
  })
  const two = [unit('a'), unit('eigen', own)]
  if (kind === 'Anteile') return builtHouse({ units: two, tenancies: [builtTenancy('ta', 'a', 1)], costItems: item({ key: 'custom', customShares: { a: 30, eigen: 30 } }) })
  if (kind === 'Beträge') return builtHouse({ units: two, tenancies: [builtTenancy('ta', 'a', 1)], costItems: item({ key: 'amounts', tenancyAmounts: { ta: 30000 }, selfAmounts: { eigen: 30000 } }) })
  if (kind === 'Zimmer') {
    return builtHouse({
      units: [unit('a'), unit('w', { areaM2: 40, participates: false }), unit('z1', { areaM2: 20, parentUnitId: 'w' }), unit('z2', { areaM2: 20, parentUnitId: 'w', ...own, selfPersons: 0 })],
      tenancies: [builtTenancy('ta', 'a', 1), builtTenancy('tz', 'z1', 0)], costItems: item({ ...water, roomSplit: 'persons' }), ...metered([['za', 'a', 60], ['zw', 'w', 40]]),
    })
  }
  if (kind === 'Hauptzähler') {
    return builtHouse({
      units: [unit('a'), unit('eigen', { ...own, selfPersons: 0 })], tenancies: [builtTenancy('ta', 'a', 0)],
      costItems: item({ ...water, meterRest: { referenceMeterId: null, behindMeterIds: null, key: 'persons', unitIds: null, subMeters: [] } }), ...metered([['za', 'a', 40], ['ze', 'eigen', 40], ['haupt', null, 100]]),
    })
  }
  // Der Hauptzähler misst 100, der Mieter 40 und die eigene Wohnung 40; an der Position nimmt nur der Mieter teil (#1488).
  if (kind === 'Einheit nimmt nicht teil') {
    return builtHouse({ units: two, tenancies: [builtTenancy('ta', 'a', 1)], ...metered([['za', 'a', 40], ['ze', 'eigen', 40], ['haupt', null, 100]]),
      costItems: item({ ...water, participantUnitIds: ['a'], meterRest: { referenceMeterId: null, behindMeterIds: null, key: 'area', unitIds: null, subMeters: [] } }) })
  }
  // Ein Zähler für eine Wohnung mit zwei gleich großen Zimmern, das selbst genutzte nimmt nicht teil (#1488)
  if (kind === 'Zimmer nimmt nicht teil') {
    return builtHouse({
      units: [unit('a'), unit('w', { participates: false }), unit('z1', { areaM2: 25, parentUnitId: 'w' }), unit('z2', { areaM2: 25, parentUnitId: 'w', ...own })],
      tenancies: [builtTenancy('ta', 'a', 1), builtTenancy('tz', 'z1', 1)], costItems: item({ ...water, roomSplit: 'area', participantUnitIds: ['a', 'z1'] }), ...metered([['za', 'a', 50], ['zw', 'w', 50]]),
    })
  }
  // Der Hauptzähler misst 100, der Mieter 30, ein Zwischenzähler des Vermieters 20; der Rest ist die eigene Wohnung ohne Zähler (#1509).
  if (kind === 'Zwischenzähler beim Vermieter') {
    const { meters, readings } = metered([['za', 'a', 30], ['garten', null, 20], ['haupt', null, 100]])
    return builtHouse({ units: two, tenancies: [builtTenancy('ta', 'a', 1)], meters: meters.map((m) => (m.id === 'garten' ? { ...m, scope: 'common' } : m)), readings,
      costItems: item({ ...water, meterRest: { referenceMeterId: null, behindMeterIds: null, key: 'landlord', unitIds: null, subMeters: [{ meterId: 'garten', target: 'landlord' }] } }) })
  }
  // Laden mit 40 % vorweg, eine vermietete Wohnung, die das ganze Jahr nicht in der Abrechnung ist, die eigene (#1442)
  if (kind === 'Vorwegabzug') {
    return builtHouse({
      units: [unit('a', { kind: 'gewerbe' }), unit('b', { participates: false }), unit('eigen', own)], tenancies: [builtTenancy('ta', 'a', 1), builtTenancy('tb', 'b', 1)],
      costItems: item({ commercialShare: { mode: 'percent', basisPoints: 4000 } }),
    })
  }
  // Eine Wohnung das ganze Jahr außerhalb, die eigene mit drei Personen und drei Geräten neben einem Mieter mit je einem (#1529)
  if (kind === 'Einheit außerhalb' || kind === 'Einheit außerhalb, Geräte') {
    const equipment = ['a', 'b', 'eigen'].map((unitId) => ({ id: `g${unitId}`, propertyId: 'h', unitId, kind: 'smokeAlarm', label: 'x', quantity: unitId === 'eigen' ? 3 : 1, installedOn: '2015-01-01', removedOn: null, ownership: null, responsible: null }))
    return builtHouse({ units: [unit('a'), unit('b', { participates: false }), unit('eigen', { ...own, selfPersons: 3 })], tenancies: [builtTenancy('ta', 'a', 1), builtTenancy('tb', 'b', 1)],
      ...(kind === 'Einheit außerhalb' ? { costItems: item({ key: 'persons' }) } : { costItems: item({ key: 'devices', deviceKind: 'smokeAlarm' }), equipment }) })
  }
  if (kind === 'ohne Fläche') return builtHouse({ units: [unit('a', { areaM2: 0 }), unit('eigen', { ...own, areaM2: 0 })], tenancies: [builtTenancy('ta', 'a', 1)], costItems: item({}) })
  if (kind === 'ohne Personen') return builtHouse({ units: [unit('a'), unit('eigen', { ...own, selfPersons: 0 })], tenancies: [{ ...builtTenancy('ta', 'a', 1), end: '2025-06-30' }, { ...builtTenancy('tb', 'a', 0), start: '2025-07-01' }], costItems: item({ key: 'persons' }) })
  return builtHouse({ units: two, tenancies: [{ ...builtTenancy('ta', 'a', 1), end: '2025-07-31' }, { ...builtTenancy('tb', 'a', 1), start: '2025-07-01' }], costItems: item({}) })
}
// #1556: Nach Personen, aber niemand hat welche; zwei eigene Einheiten, eine davon ohne Fläche (eingetragen mit 0 Personen). Privat ist der Teil der anderen nach Fläche.
export function ownWithoutAreaStock(): CompareStock {
  const unit = (id: string, over: Record<string, unknown>) => ({ id, propertyId: 'h', name: id, areaM2: 50, participates: true, ...over })
  return builtHouse({ units: [unit('a', {}), unit('e', { participates: false, selfUsed: true, selfPersons: 0 }), unit('garage', { areaM2: 0, participates: false, selfUsed: true, selfPersons: 0 })], tenancies: [builtTenancy('ta', 'a', 0)],
    costItems: [{ id: 'müll', propertyId: 'h', period: '2025-01', category: 'Müllbeseitigung', description: 'Müll', amountCents: 120000, key: 'persons' }] })
}
// Lagen, in denen der private Teil dem Verhältnis der Abrechnung nicht folgte (#1588, #1590, #1592, #1593, #1609), je 1.200 €. `cents`: der private Teil von Hand,
// die Rechnung steht in steuer-privater-teil.test.ts.
export const OWN_PART_CASES = {
  'Unterbrechung, zwei Personen': { issue: 1588, cents: 54502 }, 'Unterbrechung, keine Person': { issue: 1588, cents: 120000 },
  'Umbau neben der eigenen Wohnung': { issue: 1590, cents: 72000 }, 'Umbau und Kauf': { issue: 1590, cents: 120000 }, 'eigener Laden wird Wohnung': { issue: 1590, cents: 84296 }, 'weder Personen noch Fläche': { issue: 1590, cents: 72000 },
  'zeitweise außerhalb': { issue: 1592, cents: 25062 }, 'zeitweise außerhalb, Tage ohne Personen': { issue: 1593, cents: 43873 },
  'nur der Hauptzähler': { issue: 1609, cents: 60000 }, 'nur der Hauptzähler, eigene ohne Fläche': { issue: 1609, cents: 60000 }, 'Zwischenzähler beim Vermieter': { issue: 1609, cents: 63923 }, 'niemand mit Fläche': { issue: 1609, cents: 39000 },
  'Unterbrechung mit Vorwegabzug': { issue: 1588, cents: 32701 }, 'eigener Laden wird Wohnung, 0 Personen': { issue: 1588, cents: 66148 },
  'Laden und Wohnung ohne Personen': { issue: 1590, cents: 72000 }, 'eigener Laden wird Wohnung, abgeschlossen': { issue: 1590, cents: 84296 },
  'zweite eigene Wohnung mit 0 Personen': { issue: 1590, cents: 80329 }, 'zweite eigene neben dem Laden': { issue: 1590, cents: 102148 }, 'Umbau und Stellplatz außerhalb': { issue: 1592, cents: 43912 },
  'Lager wird Wohnung': { issue: 1609, cents: 60000 }, 'leere Wohnung': { issue: 1609, cents: 60000 },
} as const
export type OwnPartCase = keyof typeof OWN_PART_CASES
const OWN_PART_KINDS = Object.keys(OWN_PART_CASES) as OwnPartCase[]
const OWN_PART_LABEL = 'Eigene Wohnung, privater Teil im Verhältnis der Abrechnung'
export function ownPartStock(kind: OwnPartCase): CompareStock {
  const unit = (id: string, over: Record<string, unknown> = {}) => ({ id, propertyId: 'h', name: id, areaM2: 100, participates: true, ...over })
  const own = (id: string, over: Record<string, unknown> = {}) => unit(id, { participates: false, selfUsed: true, ...over })
  const used = (id: string, first: string, changes: [string, string][], over: Record<string, unknown> = {}) =>
    unit(id, { participates: first === 'vermietet', usageChanges: [{ from: '2000-01-01', usage: first }, ...changes.map(([from, usage]) => ({ from, usage }))], ...over })
  const item = (over: Record<string, unknown> = {}) => [{ id: 'müll', propertyId: 'h', period: '2025-01', category: 'Müllbeseitigung', description: 'Müll', amountCents: 120000, key: 'persons', ...over }]
  const rebuilt = { kind: 'gewerbe', kindChanges: [{ from: '2025-07-01', kind: 'wohnung' }] }
  const shops = { commercialShare: { mode: 'percent', basisPoints: 4000 } }
  const metered = (over: Record<string, unknown>, list: [string, string | null, number][]) => ({
    costItems: item({ category: 'Wasser/Abwasser', description: 'Wasser', key: 'meter', meterType: 'kaltwasser', ...over }),
    meters: list.map(([id, unitId]) => ({ id, propertyId: 'h', unitId, type: 'kaltwasser', name: id, unit: 'm³', ...(id === 'garten' ? { scope: 'common' } : {}) })),
    readings: list.flatMap(([meterId, , value]) => [{ id: `${meterId}0`, meterId, date: '2024-12-31', value: 0 }, { id: `${meterId}1`, meterId, date: '2025-12-31', value }]),
  })
  switch (kind) {
    case 'Unterbrechung, zwei Personen': case 'Unterbrechung, keine Person':
      return builtHouse({ units: [own('e', { selfPersons: 1 }), used('c', 'vermietet', [['2025-04-01', 'eigen'], ['2025-07-01', 'vermietet']], { selfPersons: 1 })],
        tenancies: [builtTenancy('tc', 'c', kind === 'Unterbrechung, keine Person' ? 0 : 2)], costItems: item() })
    case 'Umbau neben der eigenen Wohnung': case 'Umbau und Kauf':
      return builtHouse({ ...(kind === 'Umbau und Kauf' ? { properties: [{ id: 'h', name: 'Haus', kind: 'mfh', cableBuiltBeforeDec2021: null, ownershipTransferOn: '2025-07-01' }] } : {}),
        units: [own('e'), unit('l', rebuilt)], tenancies: [builtTenancy('tl', 'l', 0)], costItems: item(shops) })
    case 'eigener Laden wird Wohnung': return builtHouse({ units: [own('e', rebuilt), unit('b')], tenancies: [builtTenancy('tb', 'b', 0)], costItems: item(shops) })
    case 'eigener Laden wird Wohnung, 0 Personen': return builtHouse({ units: [own('e', { ...rebuilt, selfPersons: 0 }), unit('b')], tenancies: [builtTenancy('tb', 'b', 0)], costItems: item(shops) })
    case 'Laden und Wohnung ohne Personen': return builtHouse({ units: [own('e'), unit('s', { kind: 'gewerbe' }), unit('b')], tenancies: [builtTenancy('ts', 's', 1), builtTenancy('tb', 'b', 0)], costItems: item(shops) })
    // Abgeschlossen mit einer Fassung, die das Feld für die fehlende Personenzahl noch nicht kannte
    case 'eigener Laden wird Wohnung, abgeschlossen': {
      const open = ownPartStock('eigener Laden wird Wohnung')
      const settled = calc.computeSettlement(snapshot.snapshotFor(open, 'h', calendarYearPeriod(2025)), { asOf: COMPARE_TODAY })
      const stored: unknown = JSON.parse(JSON.stringify(frozenStand.stampFrozen({ ...settled, letters: {} }, '0.29.0'), (key, value: unknown) => (key === 'selfWithoutBasisCents' ? undefined : value)))
      return { ...open, closedSettlements: [{ id: 'abschluss', propertyId: 'h', period: '2025-01', closedAt: '2026-03-01T10:00:00.000Z', sentAt: null, ...snapshot.frozenSettlementOf(stored), settlement: stored }] } as unknown as CompareStock
    }
    case 'zweite eigene Wohnung mit 0 Personen':
      return builtHouse({ units: [used('e', 'vermietet', [['2025-07-01', 'eigen']]), own('b', { selfPersons: 0 }), unit('c')], tenancies: [builtTenancy('te', 'e', 0), builtTenancy('tc', 'c', 0)], costItems: item() })
    case 'zweite eigene neben dem Laden': return builtHouse({ units: [own('e', rebuilt), own('b', { selfPersons: 0 }), unit('c')], tenancies: [builtTenancy('tc', 'c', 0)], costItems: item(shops) })
    case 'Umbau und Stellplatz außerhalb':
      return builtHouse({ units: [own('e', { ...rebuilt, selfPersons: 1 }), unit('s', { kind: 'gewerbe', areaM2: 50 }), unit('b'), used('g', 'ausgenommen', [['2025-09-10', 'vermietet']], { areaM2: 0.01, kind: 'stellplatz' })],
        tenancies: [builtTenancy('ts', 's', 1), builtTenancy('tb', 'b', 1)], costItems: item(shops) })
    case 'Unterbrechung mit Vorwegabzug':
      return builtHouse({ units: [own('e', { selfPersons: 1 }), used('c', 'vermietet', [['2025-04-01', 'eigen'], ['2025-07-01', 'vermietet']], { selfPersons: 1 }), unit('s', { kind: 'gewerbe' })],
        tenancies: [builtTenancy('tc', 'c', 2), builtTenancy('ts', 's', 1)], costItems: item(shops) })
    case 'Lager wird Wohnung':
      return builtHouse({ units: [own('e', { areaM2: 50, selfPersons: 1 }), unit('b', { areaM2: 0, kind: 'lager', kindChanges: [{ from: '2025-02-01', kind: 'wohnung' }] })], tenancies: [{ ...builtTenancy('tb', 'b', 1), start: '2025-02-01' }], ...metered({}, [['haupt', null, 100]]) })
    case 'leere Wohnung':
      return builtHouse({ units: [own('e', { areaM2: 50, selfPersons: 1 }), unit('b', { areaM2: 0, kind: 'wohnung' })], tenancies: [], ...metered({}, [['haupt', null, 100]]) })
    case 'weder Personen noch Fläche':
      return builtHouse({ units: [own('e', { areaM2: 0 }), unit('b', { areaM2: 60 }), unit('g', { areaM2: 40, participates: false })], tenancies: [builtTenancy('tb', 'b', 0)], costItems: item() })
    case 'zeitweise außerhalb':
      return builtHouse({ units: [own('e', { areaM2: 50, selfPersons: 1 }), unit('a', { areaM2: 50 }), used('c', 'vermietet', [['2025-07-01', 'ausgenommen']], { areaM2: 50 })],
        tenancies: [{ ...builtTenancy('ta', 'a', 4), personHistory: [{ from: '2024-01-01', persons: 4 }, { from: '2025-07-01', persons: 1 }] }, builtTenancy('tc', 'c', 1)], costItems: item() })
    case 'zeitweise außerhalb, Tage ohne Personen':
      return builtHouse({ units: [used('e', 'vermietet', [['2025-03-01', 'eigen']], { selfPersons: 1 }), unit('l', { kind: 'gewerbe', kindChanges: [{ from: '2025-04-09', kind: 'wohnung' }] }), unit('s', { kind: 'gewerbe' }), used('g', 'ausgenommen', [['2025-09-10', 'vermietet']], { areaM2: 1 })],
        tenancies: [builtTenancy('te', 'e', 0), builtTenancy('tl', 'l', 0), builtTenancy('ts', 's', 0)], costItems: item(shops) })
    case 'nur der Hauptzähler': case 'nur der Hauptzähler, eigene ohne Fläche': {
      const bare = kind === 'nur der Hauptzähler'
      return builtHouse({ units: [own('e', { areaM2: bare ? 50 : 0, selfPersons: 1 }), unit('b', { areaM2: bare ? 0 : 50 })], tenancies: [builtTenancy('tb', 'b', 1)], ...metered({}, [['haupt', null, 100]]) })
    }
    case 'Zwischenzähler beim Vermieter':
      return builtHouse({ units: [own('e', { areaM2: 95, selfPersons: 1 }), unit('l', { areaM2: 9 }), unit('b', { areaM2: 0 })], tenancies: [builtTenancy('tb', 'b', 1)],
        ...metered({ meterRest: { referenceMeterId: null, behindMeterIds: null, key: 'landlord', unitIds: null, subMeters: [{ meterId: 'garten', target: 'landlord' }] } }, [['haupt', null, 100], ['garten', null, 30], ['ze', 'e', 35], ['zb', 'b', 35], ['zl', 'l', 0]]) })
    case 'niemand mit Fläche':
      return builtHouse({ units: [own('e', { areaM2: 0, selfPersons: 1 }), unit('b', { areaM2: 0 }), unit('c')], tenancies: [builtTenancy('tb', 'b', 1), builtTenancy('tc', 'c', 1)], ...metered({}, [['haupt', null, 100], ['zc', 'c', 35]]) })
  }
}
// Kauf am 23.02., 40 % vorweg: Der Laden u0 liegt schon ab 27.01. außerhalb, die eigene Wohnung u1 wird am 24.05. zum Laden (#1528).
export function rebuiltAfterPurchaseStock(): CompareStock {
  const unit = (id: string, over: Record<string, unknown>) => ({ id, propertyId: 'h', name: id, participates: true, ...over })
  return builtHouse({
    properties: [{ id: 'h', name: 'Haus', kind: 'mfh', cableBuiltBeforeDec2021: null, ownershipTransferOn: '2025-02-23' }],
    units: [unit('u0', { areaM2: 40, kind: 'gewerbe', usageChanges: [{ from: '2025-01-27', usage: 'ausgenommen' }] }), unit('u1', { areaM2: 70, participates: false, selfUsed: true, kindChanges: [{ from: '2025-05-24', kind: 'gewerbe' }] }),
      unit('u2', { areaM2: 80, kind: 'gewerbe' }), unit('b', { areaM2: 50 })],
    tenancies: [builtTenancy('t2', 'u2', 1), builtTenancy('tb', 'b', 1)],
    costItems: [{ id: 'müll', propertyId: 'h', period: '2025-01', category: 'Müllbeseitigung', description: 'Müll', amountCents: 120000, key: 'area', commercialShare: { mode: 'percent', basisPoints: 4000 } }],
  })
}
export function unsplitRoomsStock(): CompareStock {
  const stock = ownRoomStock()
  return {
    ...stock, tenancies: [...stock.tenancies, builtTenancy('tz', 'z1', 0)] as unknown as CompareStock['tenancies'],
    costItems: stock.costItems.map((x) => ({ ...x, meterRest: { referenceMeterId: null, behindMeterIds: null, key: 'meter' as const, unitIds: null, subMeters: [] } })),
    meters: [...stock.meters, { id: 'hz', propertyId: 'h', unitId: null, type: 'kaltwasser', name: 'Haupt', unit: 'm³' }],
    readings: [...stock.readings, ...[['2024-12-31', 0], ['2025-12-31', 12]].map(([date, value], i) => ({ id: `h${i}`, meterId: 'hz', date, value }))] as CompareStock['readings'],
  }
}

// #1615: Neben einer Wohnung eine mit zwei bis vier Zimmern hinter einem Zähler; das letzte Zimmer hat 0 m² und ist reihum vermietet, selbst genutzt,
// ab einem Monat nicht beteiligt, leer, ganz nicht beteiligt (ohne und mit Mietverhältnis); in der siebten Lage fehlt zwei vermieteten Zimmern die Fläche. Dann mit
// Hauptzähler: der Rest nach Fläche, nach Einheiten und beim Vermieter (Zimmer selbst genutzt), ein Zwischenzähler nach Fläche auf die Zimmer, und die WG und eine eigene
// Wohnung ohne Zähler. Zuletzt neben einem unbeteiligten Raum: mit Fläche, und ohne eine Fläche bei den beteiligten. Jeder dritte Bestand kauft das Haus im Lauf des
// Jahres, jeder zweite der ersten sieben Lagen hat ein Zimmer, das nicht teilnimmt.
export const BARE_ROOM_LABEL = 'Zimmer ohne Fläche am Zähler der Wohnung'
export const BARE_ROOM_WAYS = 14
export function bareRoomStock(seed: number): CompareStock {
  const rng = makeRng(161500 + seed)
  const int = (from: number, to: number): number => from + Math.floor(rng() * (to - from + 1))
  const chance = (p: number): boolean => rng() < p
  const way = seed % BARE_ROOM_WAYS
  const [main, shed] = [way >= 7 && way <= 11, way >= 12]
  const count = int(way === 6 || shed ? 3 : 2, 4)
  const bare = (i: number): boolean => i >= count - (way === 6 ? 2 : 1) || way === 13
  const unit = (id: string, over: Record<string, unknown>) => ({ id, propertyId: 'h', name: id, areaM2: 20, participates: true, ...over })
  const own = { participates: false, selfUsed: true, selfPersons: 1 }
  const last = way === 1 || way === 9 || way === 11 ? own : way === 2 ? { usageChanges: [{ from: `2025-0${int(2, 9)}-01`, usage: 'ausgenommen' }] } : way === 4 || way === 5 ? { participates: false } : {}
  const rooms = Array.from({ length: count }, (_, i) => unit(`z${i + 1}`, { parentUnitId: 'w', areaM2: bare(i) ? 0 : int(9, 25), ...(i === count - 1 ? last : i === 0 && shed ? { participates: false } : {}) }))
  const leaves = way < 7 && seed % 4 < 2 && count > 2
  const rest = (key: string, subMeters: unknown[] = []) => ({ meterRest: { referenceMeterId: null, behindMeterIds: null, key, unitIds: null, subMeters } })
  const byRest = way === 7 ? rest('area') : way === 8 ? rest('units') : way === 9 ? rest('landlord') : way === 10 ? rest('landlord', [{ meterId: 'zg', target: { key: 'area', unitIds: rooms.map((x) => x.id) } }]) : {}
  const meters: [string, string | null, number][] = [...(way === 11 ? [] : [['za', 'a', int(20, 60)], ['zw', 'w', int(40, 160)]] as [string, string, number][]), ...(way === 11 ? [['zb', 'b', int(20, 60)] as [string, string, number]] : []),
    ...(main ? [['zh', null, int(260, 300)] as [string, null, number]] : []), ...(way === 10 ? [['zg', null, int(5, 30)] as [string, null, number]] : [])]
  return builtHouse({
    properties: [{ id: 'h', name: 'Haus', kind: 'mfh', cableBuiltBeforeDec2021: null, ...(seed % 3 === 0 ? { ownershipTransferOn: '2025-05-01' } : {}) }],
    units: [unit('a', { areaM2: 50, ...(way === 11 ? own : {}) }), ...(way === 11 ? [unit('b', { areaM2: 60 })] : []), unit('w', { areaM2: 70, participates: false }), ...rooms],
    tenancies: [way === 11 ? builtTenancy('tb', 'b', 1) : builtTenancy('ta', 'a', 1), ...rooms.filter((r, i) => (i > 0 || !shed) && (i < count - 1 || ![1, 3, 4, 9, 11].includes(way))).map((r) => ({ ...builtTenancy(`t-${r.id}`, r.id, 1), ...(way === 5 && r === rooms.at(-1) ? { end: '2025-09-30' } : {}) }))],
    costItems: [{ id: 'wasser', propertyId: 'h', period: '2025-01', category: 'Wasser/Abwasser', description: 'Wasser', amountCents: int(20000, 150000), key: 'meter', meterType: 'kaltwasser', ...(chance(0.5) ? { roomSplit: 'area' } : {}),
      ...(leaves ? { participantUnitIds: ['a', ...rooms.slice(1).map((r) => r.id)] } : {}), ...byRest }],
    meters: meters.map(([id, unitId]) => ({ id, propertyId: 'h', unitId, type: 'kaltwasser', name: id, unit: 'm³', ...(id === 'zg' ? { scope: 'common' } : {}) })),
    readings: meters.flatMap(([id, , value]) => [[id, '2024-12-31', 0], [id, '2025-12-31', value]] as const).map(([meterId, date, value], i) => ({ id: `r${i}`, meterId, date, value })),
  })
}

// #1495: Zimmer „z1“ liegt ab 01.03. außerhalb der Abrechnung und hat zwei Mietverhältnisse zugleich; der Allgemeinverbrauch geht im Verhältnis der Zähler.
export function overlappingRoomStock(): CompareStock {
  const stock = unsplitRoomsStock()
  return {
    ...stock, units: stock.units.map((u) => (u.id === 'z1' ? { ...u, usageChanges: [{ from: '2025-03-01', usage: 'ausgenommen' }] } : u)) as CompareStock['units'],
    tenancies: [...stock.tenancies.filter((t) => t.id === 'ta'), builtTenancy('t1', 'z1', 1), builtTenancy('t2', 'z1', 1)] as unknown as CompareStock['tenancies'],
    costItems: stock.costItems.map((x) => ({ ...x, roomSplit: 'area' as const })),
  }
}

export const SHORT_SWAP_LABEL = 'Rumpf nach einem Heizungstausch oder mit zwei Heizungen'
export const SHORT_SWAP_STOCKS: readonly (() => CompareStock)[] = [halfLastYearStock, halfLastYearOwnStock, halfLastYearApartStock, twoSwapsOwnStock, () => twoLinesStock(true), () => twoLinesStock(false), linkedShortStock, looseSwapStock]

// Alle Bestände, die ein Startwert durch den Vergleich schickt:
//   - der Zufallsbestand dieses Laufs (Mietkonto, Steuer, Abschlüsse, offene Posten), ein Kalenderjahr im Umlauf;
//   - der Bestand der Gegenprobe der Verteilung (jeder zweite Startwert) und die Wohnung mit Zimmern (#1338, #1340), je ihr eigener Zeitraum
//     zwischen 2016 und 2031 mit eigenem Rhythmus, gerechnet zum Tag gut ein Jahr nach seinem Ende; dort nur, was an der
//     Verteilung hängt (`distributionOnly`), denn sie tragen keine Zahlungen;
//   - jeder Erzeuger aus `BRANCH_STOCKS` bei jedem achten Startwert (`runsBranch`) (eigene Heizkostenabrechnung, § 5a, Gewerbe, Umsatzsteuer und was dort noch
//     dazukommt): Ein neuer Eintrag läuft ohne Änderung hier mit.
export function compareCases(seed: number): CompareCase[] {
  const cases: CompareCase[] = [{ label: 'Zufallsbestand', stock: randomCompareStock(seed), options: { asOf: COMPARE_TODAY, rotate: seed } }]
  // Der große Bestand der Verteilung bei jedem zweiten Startwert (er kostet so viel wie alle übrigen zusammen), und zwar
  // so, dass jede der acht Dateien der CI ihn bei der Hälfte ihrer Startwerte bekommt.
  if ((Math.floor(seed / 8) + seed) % 2 === 1) cases.push(distributionCase(seed))
  cases.push(distributionCase(seed, 'Zimmer'))
  for (const name of Object.keys(BRANCH_STOCKS).sort()) if (runsBranch(name, seed)) cases.push(branchCase(name, seed))
  // Zwei Zählerwechsel am selben Tag, umgekehrt eingetragen (#1361), bei jedem achten Startwert wie ein Erzeuger oben.
  if (runsBranch(SAME_DAY_LABEL, seed)) cases.push(sameDaySwapCase(seed))
  // Dazu derselbe Bestand richtig eingetragen und der Wiedereinbau des alten Geräts: Beide rechnete 0.29.0 richtig.
  if (runsBranch(SAME_DAY_ORDERED_LABEL, seed)) cases.push(sameDayOrderedCase(seed))
  if (runsBranch(SAME_DAY_BACK_LABEL, seed)) cases.push(sameDayBackCase(seed))
  // Kein Zufallsbestand tauscht einen Zwischenzähler (#1554).
  if (runsBranch(SWAPPED_SUB_LABEL, seed)) cases.push(swappedSubCase(seed))
  // Ebenso trägt keiner drei Hauptzähler (#1580).
  if (runsBranch(TWO_CONNECTIONS_LABEL, seed)) cases.push(twoConnectionsCase(seed))
  // Ferne Ablesung, während der andere Topf ohne Stand ist (#1479) oder nur nach Fläche verteilt wird (#1484), im Wechsel ohne und mit
  // Antwort. Ihre Einträge der Liste rechnen nur an einem ganzen Bestand nach, nicht an einem mitgeschriebenen Aufruf.
  for (const make of [otherPotMissingCase, overThresholdCase]) {
    const made = make(seed, Math.floor(seed / 8) % 2 === 0 ? null : 'imprecise')
    if (runsBranch(made.label, seed)) cases.push(made)
  }
  cases.push(...suggestionCases(seed))
  // Vorschlag im Rumpf nach einem Tausch (#1571 bis #1577): feste Bestände der Reihe nach. Auch ihre Einträge brauchen einen ganzen Bestand.
  if (runsBranch(SHORT_SWAP_LABEL, seed)) {
    const make = SHORT_SWAP_STOCKS[Math.floor(seed / 8) % SHORT_SWAP_STOCKS.length]
    if (make) cases.push({ label: SHORT_SWAP_LABEL, stock: make(), options: { asOf: COMPARE_TODAY } })
  }
  if (runsBranch(BARE_ROOM_LABEL, seed)) for (let way = 0; way < BARE_ROOM_WAYS; way++) cases.push({ label: BARE_ROOM_LABEL, stock: bareRoomStock(seed * BARE_ROOM_WAYS + way), options: { asOf: COMPARE_TODAY } })
  if (runsBranch(HALF_EURO_LABEL, seed)) cases.push({ label: HALF_EURO_LABEL, stock: halfEuroStock(), options: { asOf: COMPARE_TODAY } })
  // Privater Teil im Verhältnis der Abrechnung (#1588, #1590, #1592, #1593, #1609): feste Bestände der Reihe nach, im Wechsel mit verbilligter Miete
  if (runsBranch(OWN_PART_LABEL, seed)) {
    const turn = Math.floor(seed / 8)
    const kind = OWN_PART_KINDS[turn % OWN_PART_KINDS.length]
    if (kind) cases.push({ label: OWN_PART_LABEL, stock: Math.floor(turn / OWN_PART_KINDS.length) % 2 === 0 ? ownPartStock(kind) : withCheapRent(ownPartStock(kind)), options: { asOf: COMPARE_TODAY } })
  }
  // Eine Miete ging zurück, und die Rückgabe nennt ihren Monat (#1532): feste Bestände der Reihe nach
  if (runsBranch(NAMED_RETURN_LABEL, seed)) {
    const which = NAMED_RETURNS[Math.floor(seed / 8) % NAMED_RETURNS.length]
    if (which) cases.push({ label: NAMED_RETURN_LABEL, stock: namedReturnStock(which), options: { asOf: COMPARE_TODAY } })
  }
  return cases
}
