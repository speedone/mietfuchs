// Kleinreparaturklausel in der Steuer (#982): Was der Mieter für eine Kleinreparatur erstattet, ist Einnahme aus
// Vermietung und Verpachtung im Jahr des Zuflusses (§ 8 Abs. 1 Satz 2 EStG „nachträgliche Kostenerstattungen“, § 11
// Abs. 1 EStG); die Reparatur bleibt in voller Höhe Werbungskosten (Erhaltungsaufwand). Maßgeblich ist der gezahlte Betrag zum Tag der Zahlung (Durchsicht M1); ohne Zahlung nichts.
// Seit #1035 steht die Zahlung im Mietkonto (Art „Forderung“, `claimPayments`), nicht mehr an der Zuordnung.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { taxReportFor } from '../src/calc.ts'
import { snapshotFor } from '../src/snapshot.ts'
import { incomeLines } from '../../shared/taxIncomeLines.ts'
import { CALENDAR_RULES, calendarPeriod } from '../../shared/period.ts'
import type { SmallRepairAssignment } from '../../shared/types.ts'

type Source = Parameters<typeof snapshotFor>[0]
type Item = Source['costItems'][number]

const repair = (id: string, amountCents: number, smallRepair?: SmallRepairAssignment, year = 2026): Item => ({
  id, propertyId: 'objekt-1', period: calendarPeriod(year), category: 'Nicht umlagefähig', description: `Reparatur ${id}`,
  amountCents, key: 'direct', directUnitId: 'u1', meterType: null, paidOn: `${year}-03-10`, ...(smallRepair ? { smallRepair } : {}),
} as Item)
const pay = (costItemId: string, date: string, amountCents: number, tenancyId = 't1') => ({ id: `p-${costItemId}-${date}`, tenancyId, date, amountCents, designatedClaim: `kleinreparatur:${costItemId}` })
const haus = (costItems: Item[], clause = true, claimPayments: ReturnType<typeof pay>[] = []): Source => ({
  properties: [{ id: 'objekt-1', kind: 'mfh', cableBuiltBeforeDec2021: null, periodRules: CALENDAR_RULES }],
  units: [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 60, participates: true }],
  tenancies: [{
    id: 't1', unitId: 'u1', tenantName: 'Becker', persons: 1, personHistory: [{ from: '2024-01-01', persons: 1 }], start: '2024-01-01', end: null,
    prepayments: [{ from: '2024-01', monthlyCents: 20000 }], prepaymentOverrides: {}, baseRents: [{ from: '2024-01', monthlyCents: 60000 }],
    ...(clause ? { smallRepair: { perRepairCents: 10000, yearCents: 30000 } } : {}),
  }],
  costItems, meters: [], readings: [], payments: [], closedSettlements: [], claimPayments,
} as Source)

test('Kleinreparatur: die Erstattung des Mieters ist Einnahme im Jahr des Zuflusses, die Reparatur bleibt Werbungskosten', () => {
  const ohne = taxReportFor(haus([repair('r1', 8000)]), 'objekt-1', 2026)
  const mit = taxReportFor(haus([repair('r1', 8000, { tenancyId: 't1', repairedOn: '2026-03-01' })], true, [pay('r1', '2026-04-02', 8000)]), 'objekt-1', 2026)
  assert.equal(mit.expenses.deductibleCents, ohne.expenses.deductibleCents, 'Werbungskosten unverändert')
  const received = mit.income.received ?? assert.fail('Einnahmen nach Zufluss fehlen')
  assert.equal(received.smallRepairCents, 8000)
  assert.equal(received.totalCents, (ohne.income.received?.totalCents ?? assert.fail('ohne')) + 8000)
  assert.equal(mit.surplusReceivedCents, (ohne.surplusReceivedCents ?? assert.fail('ohne')) + 8000)
  const lines = incomeLines(mit) ?? assert.fail('Zeilen fehlen')
  assert.equal(lines.smallRepair, 8000)
  assert.equal(lines.totalCents, received.totalCents, 'Summe der Zeilen ist Zeile 32')
  assert.equal(ohne.income.received?.smallRepairCents, undefined, 'ohne Erstattung kein Feld')
})

test('Kleinreparatur: gezahlt im Folgejahr zählt im Folgejahr; ohne Zahlung nichts, gezahlt zählt auch über der Grenze', () => {
  const spät = haus([repair('r1', 8000, { tenancyId: 't1', repairedOn: '2026-12-01' })], true, [pay('r1', '2027-01-15', 8000)])
  assert.equal(taxReportFor(spät, 'objekt-1', 2026).income.received?.smallRepairCents, undefined)
  assert.equal(taxReportFor(spät, 'objekt-1', 2027).income.received?.smallRepairCents, 8000)
  const offen = haus([repair('r1', 8000, { tenancyId: 't1', repairedOn: '2026-03-01' })])
  assert.equal(taxReportFor(offen, 'objekt-1', 2026).income.received?.smallRepairCents, undefined)
  // Gezahlt ist gezahlt (Durchsicht M1): Auch wenn die Rechnung über der Grenze liegt oder die Klausel fehlt, ist der
  // gezahlte Betrag zugeflossen; die Position weist auf die Abweichung hin (`paidDiffers`).
  const teuer = haus([repair('r1', 12000, { tenancyId: 't1', repairedOn: '2026-03-01' })], true, [pay('r1', '2026-04-02', 8000)])
  assert.equal(taxReportFor(teuer, 'objekt-1', 2026).income.received?.smallRepairCents, 8000)
  // #1035 (Durchsicht des Entwurfs M3): Auch eine Zahlung, deren Reparatur gelöscht ist, bleibt zugeflossen.
  assert.equal(taxReportFor(haus([], true, [pay('weg', '2026-04-02', 5000)]), 'objekt-1', 2026).income.received?.smallRepairCents, 5000)
  // Nur Mietverhältnisse des Objekts zählen.
  assert.equal(taxReportFor(haus([], true, [pay('r1', '2026-04-02', 5000, 'fremd')]), 'objekt-1', 2026).income.received?.smallRepairCents, undefined)
})
