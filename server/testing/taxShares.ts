// Der Anteil je Wohnung an einer Position aus dem Rechenweg der Anlage V, für die Tests der verbilligten Vermietung.
//
// Die ortsübliche Miete ist so hoch und das Entgelt 0 €, dass die Quote praktisch 0 ist: Der unentgeltliche Teil einer Wohnung ist dann ihr
// ganzer Anteil. Gelesen wird der Rechenweg, also vor der Begrenzung auf den abziehbaren Betrag.
import assert from 'node:assert/strict'
import { taxReport } from '../src/calc.ts'
import { snapshotOf, type Snapshot, type SnapshotSource, type SnapshotTenancy } from '../src/snapshot.ts'

export type Shares = { cuts: Map<string, number>; privateCents: number; deductible: number }

// Für jeden Monat beantwortet, was der Mieter in einer Zeit ohne Umlagen zahlt: nichts
export const paysNothing = (year: number): NonNullable<SnapshotTenancy['directCharges']> => Array.from({ length: 12 }, (_, m) => ({ from: `${year}-${String(m + 1).padStart(2, '0')}`, monthlyCents: 0 }))

// Je Mietverhältnis; `more` sind Geräte und Besitzzeit.
export function taxSharesOf(source: SnapshotSource, year: number, costItemId: string, more: Partial<Snapshot> = {}): Shares {
  const units = source.units.map((u) => (u.selfUsed ? u : { ...u, localRents: [{ from: '2010-01', monthlyCents: 1e12, source: 'Mietspiegel', sourceDate: '2024-01-01' }] }))
  const report = taxReport({ ...snapshotOf({ ...source, units }, year), ...more })
  const item = report.expenses.items.find((x) => x.costItemId === costItemId) ?? assert.fail('Position fehlt')
  const cuts = new Map(source.tenancies.map((t) => [t.id, 0]))
  // Ein Zimmer nennt der Rechenweg mit seiner Wohnung, eine Direktzuordnung nur mit der Einheit.
  const names = (s: string, t: SnapshotTenancy): boolean => s.includes(`(${t.unitId})`) || s.includes(`(${t.unitId} in der Wohnung`) || s.includes(`direkt ${t.unitId} `) || new RegExp(`\\b${t.tenantName}\\b`).test(s)
  for (const s of item.steps.map((x) => String(x.value))) {
    const m = /= (-?[\d.]+,\d\d) € unentgeltlich/.exec(s)
    if (!m) continue
    const t = source.tenancies.find((x) => names(s, x)) ?? assert.fail(s)
    cuts.set(t.id, (cuts.get(t.id) ?? 0) + Math.round(Number((m[1] ?? '').replaceAll('.', '').replace(',', '.')) * 100))
  }
  return { cuts, privateCents: item.privateCents, deductible: item.amountCents - item.privateCents }
}
