// Fälle der Umsatzsteuer-Goldens (Umsatzsteuer Stufe 1, Plan Task S1-1.3; Spezifikation 17). Gebaut über die Typen des
// Schnappschusses, damit der Übersetzer sie mit dem Modell vergleicht. Hier steht bis S1-4 nur Fall C/D ohne Option: Die
// Felder der Option (Umsatzsteuer am Mietverhältnis, Vorsteuer an der Position) kommen erst mit S1-4.
import { calendarPeriod } from '../../shared/period.ts'
import { GEWERBE_ONLY_CATEGORY } from '../../shared/categories.ts'
import type { SnapshotCostItem, SnapshotSource, SnapshotTenancy, SnapshotUnit } from '../src/snapshot.ts'
import type { LandlordVatStatus, MonthVat, TenancyVatStep, UnitKind, VatConfirmation } from '../../shared/types.ts'
import { vatTreatmentAt } from '../../shared/vat.ts'
import { addMonths } from './rentStock.ts'

// Die Behandlung je Monat von `from` bis `to` (JJJJ-MM), wie `snapshotFor` sie auflöst, für Bestände, die über
// `snapshotOf` rechnen (der Eingang im Kalenderjahr kennt weder Einstellungen noch Status).
export function vatMonthsFor(
  vat: readonly TenancyVatStep[], from: string, to: string,
  o: { kind?: UnitKind | null; status?: LandlordVatStatus; confirmations?: readonly VatConfirmation[] } = {},
): MonthVat[] {
  const out: MonthVat[] = []
  for (let m = from; m <= to; m = addMonths(m, 1)) {
    out.push(vatTreatmentAt({ vat, vatConfirmations: o.confirmations ?? [] }, o.kind === undefined ? 'gewerbe' : o.kind, o.status ?? 'regular', m))
  }
  return out
}

export const VAT_CASE_YEAR = 2025

const unit = (id: string, areaM2: number, over: Partial<SnapshotUnit> = {}): SnapshotUnit => ({ id, name: id, areaM2, participates: true, ...over })
const tenancy = (id: string, unitId: string, persons: number, monthlyCents: number): SnapshotTenancy => ({
  id, unitId, tenantName: id, persons, personHistory: [{ from: '2020-01-01', persons }], start: '2020-01-01', end: null,
  prepayments: [{ from: '2020-01', monthlyCents }], prepaymentOverrides: {}, baseRents: [],
})
// Fall C: Laden (Gewerbe, 100 m²) und zwei Wohnungen (80 und 70 m²). `option: false` ist Fall D (Laden ohne Option zur
// Umsatzsteuer); `c5` legt eine Position „nur Gewerbe laut Vertrag“ dazu (Verwaltung, 1.190 €).
export type C5Variant = { key?: SnapshotCostItem['key']; directUnitId?: string; customShares?: Record<string, number> }
export function caseC({ option, c5 = false, c5Item = {}, year = VAT_CASE_YEAR }: { option: false; c5?: boolean; c5Item?: C5Variant; year?: number }): SnapshotSource {
  void option
  const periodKey = calendarPeriod(year)
  const item = (id: string, category: string, euros: number, key: SnapshotCostItem['key'], over: Partial<SnapshotCostItem> = {}): SnapshotCostItem =>
    ({ id, period: periodKey, category, description: id, amountCents: euros * 100, key, ...over })
  return {
    units: [unit('laden', 100, { kind: 'gewerbe' }), unit('w1', 80, { kind: 'wohnung' }), unit('w2', 70, { kind: 'wohnung' })],
    tenancies: [tenancy('t-laden', 'laden', 0, 20000), tenancy('t-w1', 'w1', 2, 15000), tenancy('t-w2', 'w2', 1, 14000)],
    costItems: [
      item('grundsteuer', 'Grundsteuer', 1250, 'area'),
      item('versicherung', 'Sach- und Haftpflichtversicherung', 1000, 'area'),
      item('hauswart', 'Hauswart', 2380, 'area'),
      item('wasser', 'Wasser/Abwasser', 535, 'area'),
      item('muell', 'Müllabfuhr', 600, 'units'),
      item('fettabscheider', 'Sonstige Betriebskosten', 238, 'direct', { directUnitId: 'laden' }),
      ...(c5 ? [item('verwaltung', GEWERBE_ONLY_CATEGORY, 1190, c5Item.key ?? 'area', { ...(c5Item.directUnitId ? { directUnitId: c5Item.directUnitId } : {}), ...(c5Item.customShares ? { customShares: c5Item.customShares } : {}) })] : []),
    ],
    meters: [], readings: [], payments: [], closedSettlements: [],
  }
}
