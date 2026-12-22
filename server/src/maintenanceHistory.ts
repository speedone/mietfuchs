// Instandhaltung je Objekt über die Jahre (#1110, Entwurf docs/superpowers/specs/2026-12-21-auswertungen-design.md):
// `GET /api/maintenance-history`. **Keine zweite Rechnung**: je Kalenderjahr der Bericht der Steuer (`reportOf`, derselbe
// wie `GET /api/taxreport/:year`) und daraus genau `costsByUnit` (wie `GET /api/costs-by-unit`), davon nur die Erhaltung
// (`maintenance`, „Nicht umlagefähig“ und „Entnahme Erhaltungsrücklage“). Beträge stehen nur an Kostenpositionen, nie an der
// Arbeit; die Arbeiten aus „Ausstattung & Wartung“ schlüsseln auf, über die Verknüpfung der Position. Eine Position mit
// mehreren Arbeiten steht einmal, in der Gruppe dieser Arbeiten.
//
// **Abgleich mit der Steuer** je Jahr aus denselben Zeilen des Berichts: Betrag − privat − unentgeltlich − in Folgejahre
// verteilt + Anteile aus Vorjahren (§ 82b EStDV) = Werbungskosten der Erhaltung. Andere Gründe gibt es nicht, denn beide
// zählen das Jahr der Zahlung und den Betrag der Position.
//
// **Welche Jahre**: vom frühesten Jahr einer Erhaltungsposition (Zeitraum, Jahr der Zahlung, Zahlungsdatum) oder einer
// Arbeit des Objekts bis zum laufenden, höchstens `MAINTENANCE_MAX_YEARS`; Angaben vor 1950 zählen nicht (Tippfehler,
// wie #1100). Führende Jahre ohne Betrag und ohne Arbeit fallen weg. Rein, ohne Uhr und Datenzugriff.
import type { CostItem, Property, TaxExpenseItem, Unit, WorkEntry } from '../../shared/types.ts'
import {
  averageOf, MAINTENANCE_MAX_YEARS, type MaintenanceGroup, type MaintenanceHistory, type MaintenanceRow, type MaintenanceTax, type MaintenanceWork, type MaintenanceYear,
} from '../../shared/maintenanceHistory.ts'
import { isMaintenanceCategory } from '../../shared/works.ts'
import { costsByUnit, WHOLE_HOUSE } from './costsByUnit.ts'

// Die Datei schreibt seit #1144 shared/maintenanceHistoryCsv.ts, für Route und Seite „Berichte“ dieselbe Funktion
export { MAINTENANCE_CSV_HEADER, maintenanceHistoryCsv } from '../../shared/maintenanceHistoryCsv.ts'

export const PLAUSIBLE_FROM = 1950
// Arbeiten, die ohne Betrag genannt werden: Prüfungen und Sonstiges nur, wenn sie an Erhaltung hängen
const UNPRICED_KINDS: readonly WorkEntry['kind'][] = ['maintenance', 'repair', 'renewal', 'installation']

type Input<S> = {
  source: S
  property: Pick<Property, 'id' | 'name'> & { archivedOn?: string | null; ownershipTransferOn?: string | null }
  units: readonly Pick<Unit, 'id' | 'name' | 'areaM2' | 'parentUnitId'>[]
  costItems: readonly CostItem[]
  works: readonly WorkEntry[]
  toYear: number
  reportOf: (source: S, propertyId: string, year: number) => YearReport
}
// Was aus dem Bericht der Steuer gelesen wird
type YearReport = { expenses: { items: readonly TaxExpenseItem[] } }

const yearOf = (text: string | null | undefined): number | null => {
  const y = text ? Number(text.slice(0, 4)) : NaN
  return Number.isInteger(y) && y > 0 ? y : null
}

const workOf = (w: WorkEntry): MaintenanceWork => ({ id: w.id, doneOn: w.doneOn, kind: w.kind, contractor: w.contractor, description: w.description })
const byDay = (a: { doneOn: string }, b: { doneOn: string }) => (a.doneOn < b.doneOn ? -1 : a.doneOn > b.doneOn ? 1 : 0)

export function maintenanceHistory<S>(input: Input<S>): MaintenanceHistory {
  const { property, units, costItems, works, toYear } = input
  const years: number[] = []
  const add = (y: number | null | undefined) => { if (typeof y === 'number' && Number.isInteger(y) && y >= PLAUSIBLE_FROM && y <= toYear) years.push(y) }
  for (const c of costItems) {
    if (!isMaintenanceCategory(c.category)) continue
    add(yearOf(c.period))
    add(c.taxYear)
    add(yearOf(c.paidOn))
  }
  for (const w of works) add(yearOf(w.doneOn))
  const earliest = years.length === 0 ? null : Math.min(...years)
  const floor = toYear - MAINTENANCE_MAX_YEARS + 1
  const from = earliest === null ? null : Math.max(earliest, floor)
  const cappedFrom = earliest !== null && earliest < floor ? floor : null

  const workById = new Map(works.map((w) => [w.id, w]))
  const costById = new Map(costItems.map((c) => [c.id, c]))
  const computed: MaintenanceYear[] = []
  let rows: MaintenanceRow[] | null = null
  // Eine Wohnung mit Zimmern ohne deren Fläche (nie unter 0)
  const roomArea = new Map<string, number>()
  for (const u of units) if (u.parentUnitId) roomArea.set(u.parentUnitId, (roomArea.get(u.parentUnitId) ?? 0) + u.areaM2)
  const unitArea = new Map(units.map((u) => [u.id, Math.max(0, Math.round((u.areaM2 - (roomArea.get(u.id) ?? 0)) * 100) / 100)]))
  const houseArea = units.filter((u) => !u.parentUnitId).reduce((a, u) => a + u.areaM2, 0)
  const priced = new Set<string>()

  if (from !== null) {
    for (let year = from; year <= toYear; year++) {
      let report: YearReport
      try {
        report = input.reportOf(input.source, property.id, year)
      } catch (err) {
        computed.push({ year, ok: false, error: err instanceof Error ? err.message : String(err), unpriced: [] })
        continue
      }
      const byUnit = costsByUnit({ year, items: report.expenses.items, costItems, units, works })
      // Jede Wohnung steht in `costsByUnit`; „Ganzes Haus“ kommt immer dazu, zuletzt
      if (rows === null) {
        const listed: MaintenanceRow[] = byUnit.rows.filter((r) => r.unitId !== null).map((r) => ({ unitId: r.unitId, name: r.name, areaM2: unitArea.get(r.unitId ?? '') ?? 0 }))
        rows = [...listed, { unitId: null, name: WHOLE_HOUSE, areaM2: houseArea }]
      }
      const cells = rows.map((row) => byUnit.rows.find((r) => r.unitId === row.unitId)?.maintenanceCents ?? 0)
      const groups: MaintenanceGroup[] = []
      let fromWorksCents = 0
      for (const r of byUnit.rows) {
        const own = new Map<string, MaintenanceGroup>()
        for (const item of r.items) {
          if (!item.maintenance) continue
          const linked = item.works.map((w) => workById.get(w.id)).filter((w): w is WorkEntry => w !== undefined).sort(byDay)
          for (const w of linked) priced.add(w.id)
          const key = linked.map((w) => w.id).join(',')
          let group = own.get(key)
          if (!group) {
            group = { unitId: r.unitId, works: linked.map(workOf), items: [], amountCents: 0 }
            own.set(key, group)
          }
          group.items.push({ costItemId: item.costItemId, description: item.description, category: item.category, vendor: item.vendor, amountCents: item.amountCents })
          group.amountCents += item.amountCents
          if (linked.length > 0) fromWorksCents += item.amountCents
        }
        // Mit Arbeiten nach dem ersten Tag, ohne Arbeit zuletzt
        groups.push(...[...own.values()].sort((a, b) => (a.works.length === 0 ? 1 : b.works.length === 0 ? -1 : byDay(a.works[0] ?? { doneOn: '' }, b.works[0] ?? { doneOn: '' }))))
      }
      computed.push({ year, ok: true, cells, totalCents: cells.reduce((a, c) => a + c, 0), fromWorksCents, groups, unpriced: [], tax: taxOf(report) })
    }
  }
  const shownRows = rows ?? [...units.map((u) => ({ unitId: u.id, name: u.name, areaM2: unitArea.get(u.id) ?? 0 })), { unitId: null, name: WHOLE_HOUSE, areaM2: houseArea }]

  // Arbeiten ohne Betrag, im Jahr ihres Tags
  for (const w of works) {
    if (priced.has(w.id) || !UNPRICED_KINDS.includes(w.kind)) continue
    const year = computed.find((y) => y.year === yearOf(w.doneOn))
    if (!year) continue
    const linked = w.costItemIds.map((id) => costById.get(id)).filter((c): c is CostItem => c !== undefined)
    const reason = linked.length === 0 ? 'noCostItem' : linked.every((c) => !isMaintenanceCategory(c.category)) ? 'running' : 'otherYear'
    year.unpriced.push({ unitId: w.unitId, work: workOf(w), reason })
  }
  for (const y of computed) y.unpriced.sort((a, b) => byDay(a.work, b.work))

  // Ein Jahr zählt ab einem Betrag, einer Arbeit, einem Fehler oder einem Anteil verteilter Erhaltung aus Vorjahren
  const counts = (y: MaintenanceYear): boolean => !y.ok || y.totalCents !== 0 || y.unpriced.length > 0 || !!y.tax && (y.tax.carriedInCents !== 0 || y.tax.deductibleCents !== 0)
  const first = computed.findIndex(counts)
  // Nach dem Jahr der Archivierung (etwa verkauft) stünden sonst leere Jahre bis heute; eine Rechnung danach zählt (§ 11 EStG)
  const endedIn = yearOf(property.archivedOn)
  const shown = first === -1 ? [] : computed.slice(first).filter((y) => endedIn === null || y.year <= endedIn || counts(y))
  const history = {
    propertyId: property.id, propertyName: property.name, toYear, cappedFrom, areaM2: houseArea, ...(property.ownershipTransferOn ? { ownedFrom: property.ownershipTransferOn } : {}), ...(property.archivedOn ? { endedOn: property.archivedOn } : {}),
    rows: shownRows, years: shown,
  }
  return { ...history, average: averageOf(history) }
}

function taxOf(report: YearReport): MaintenanceTax {
  const tax: MaintenanceTax = { amountCents: 0, privateCents: 0, gratuitousCents: 0, deferredOutCents: 0, carriedInCents: 0, deductibleCents: 0 }
  for (const item of report.expenses.items) {
    if (!isMaintenanceCategory(item.category) || item.operatingPowerBalance || item.co2RefundPaidOut) continue
    if (item.spreadFrom) {
      tax.carriedInCents -= item.deferredCents ?? 0
    } else {
      tax.amountCents += item.amountCents
      tax.privateCents += item.privateCents
      tax.deferredOutCents += item.deferredCents ?? 0
    }
    tax.gratuitousCents += item.gratuitousCents ?? 0
    tax.deductibleCents += item.deductibleCents
  }
  return tax
}
