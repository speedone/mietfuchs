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
  o: { kind?: UnitKind | null; status?: LandlordVatStatus; confirmations?: readonly VatConfirmation[]; kindFrom?: { month: string; kind: UnitKind } } = {},
): MonthVat[] {
  const out: MonthVat[] = []
  for (let m = from; m <= to; m = addMonths(m, 1)) {
    const kind = o.kindFrom !== undefined && m >= o.kindFrom.month ? o.kindFrom.kind : o.kind === undefined ? 'gewerbe' : o.kind
    out.push(vatTreatmentAt({ vat, vatConfirmations: o.confirmations ?? [] }, kind, o.status ?? 'regular', m))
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

// Fall C mit Option (S1-6a, Spezifikation 3): der Laden zur Umsatzsteuer optiert, die Vorauszahlung 200,00 zuzüglich
// 38,00 je Monat, jeder Monat gezahlt (außer `unpaid`), die enthaltene Steuer an Hauswart (380,00), Wasser (35,00, 7 %)
// und Fettabscheider (38,00); die Müllabfuhr ohne Steuer (Bescheid der Gemeinde, „keine“). `vat` ersetzt die Staffel der
// Umsatzsteuer, `items` kommen hinzu. `status`, `kind`, `kindFrom` und `confirmations` gehen in die Auflösung je Monat
// (Rückfälle, S1-6a.2).
export type OptionVariant = {
  year?: number; vat?: TenancyVatStep[]; c5?: boolean; invoiced?: boolean; unpaid?: string[]; prepaymentCents?: number
  override?: number; items?: SnapshotCostItem[]
  status?: LandlordVatStatus; kind?: UnitKind | null; kindFrom?: { month: string; kind: UnitKind }; confirmations?: VatConfirmation[]
}
export function caseCOption(o: OptionVariant = {}): SnapshotSource {
  const year = o.year ?? VAT_CASE_YEAR
  const base = caseC({ option: false, c5: o.c5 ?? false, year })
  const vat = o.vat ?? [{ from: '2020-01', treatment: 'opted', onTop: 'yes', amountsBasis: 'net', optedAreaM2: null, endReason: null, consentOn: null }]
  const inputVat: Record<string, number> = { hauswart: 38000, wasser: 3500, muell: 0, fettabscheider: 3800, verwaltung: 19000 }
  const monthly = o.prepaymentCents ?? 20000
  const periodKey = calendarPeriod(year)
  const laden: SnapshotTenancy = {
    ...(base.tenancies.find((t) => t.id === 't-laden') ?? base.tenancies[0] as SnapshotTenancy),
    prepayments: [{ from: '2020-01', monthlyCents: monthly }],
    vat, vatMonths: vatMonthsFor(vat, '2020-01', `${year + 1}-12`, {
      ...(o.status !== undefined ? { status: o.status } : {}), ...(o.kind !== undefined ? { kind: o.kind } : {}),
      ...(o.kindFrom !== undefined ? { kindFrom: o.kindFrom } : {}), ...(o.confirmations !== undefined ? { confirmations: o.confirmations } : {}),
    }),
    ...(o.invoiced === false ? {} : { prepaymentInvoiced: [{ from: '2020-01', answer: 'yes' as const }] }),
    ...(o.override !== undefined ? { prepaymentOverrides: { [periodKey]: o.override } } : {}),
  }
  const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`)
  const sollOf = (m: string): number => {
    const v = laden.vatMonths?.find((x) => x.month === m)
    return v && v.taxable && v.onTop === 'yes' ? monthly + Math.round((monthly * v.rate) / 100) : monthly
  }
  return {
    ...base,
    tenancies: base.tenancies.map((t) => (t.id === 't-laden' ? laden : t)),
    costItems: [...base.costItems.map((c) => (inputVat[c.id] !== undefined ? { ...c, inputVatCents: inputVat[c.id] } : c)), ...(o.items ?? [])],
    payments: months.filter((m) => !(o.unpaid ?? []).includes(m)).map((m) => ({
      id: `p-${m}`, tenancyId: 't-laden', date: `${m}-03`, amountCents: sollOf(m), kind: 'rent' as const, designatedMonth: m,
    })),
  }
}
