// Was Mietfuchs zu Schuldzinsen sagt (#1209), gegen das, was es rechnet: Anleitung und Überschuss-Bericht widersprachen sich.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { taxReport } from '../src/calc.ts'
import { snapshotOf } from '../src/snapshot.ts'
import { calendarPeriod } from '../../shared/period.ts'
import { GUIDES } from '../../shared/guides.ts'
import { LOAN_INTEREST_NOTE, LOAN_INTEREST_SPLIT_NOTE, SURPLUS_NOTE } from '../../shared/surplusYears.ts'

const reportWith = (selfUsed: boolean) => taxReport(snapshotOf({
  units: [
    { id: 'w', name: 'EG', areaM2: 60, participates: true },
    ...(selfUsed ? [{ id: 'e', name: 'OG', areaM2: 120, participates: false, selfUsed: true }] : []),
  ],
  tenancies: [], meters: [], readings: [], payments: [], closedSettlements: [],
  costItems: [{ id: 'z', period: calendarPeriod(2025), category: 'Nicht umlagefähig', description: 'Darlehenszinsen', amountCents: 90000, key: 'area' }],
}, 2025))

test('Schuldzinsen: erfasst zählen sie, in der Gruppe, die der Satz nennt (#1209)', () => {
  const r = reportWith(false)
  assert.equal(r.expenses.deductibleCents, 90000)
  assert.deepEqual(r.expenses.groups.map((g) => g.group), ['Verwaltung & Instandhaltung'])
  assert.match(LOAN_INTEREST_NOTE, /„Nicht umlagefähig“.*„Verwaltung & Instandhaltung“/)
})

test('Schuldzinsen: bei Eigennutzung nach Fläche geteilt, wie der Satz sagt (#1209)', () => {
  assert.equal(reportWith(true).expenses.deductibleCents, 30000)
  assert.match(LOAN_INTEREST_SPLIT_NOTE, /nach Fläche/)
})

test('Schuldzinsen: Bericht und Anleitung nennen denselben Satz, keine Anleitung das Gegenteil (#1209)', () => {
  assert.ok(SURPLUS_NOTE.includes(LOAN_INTEREST_NOTE))
  // Durchsicht: Erfasste Tilgung zählt sehr wohl; der Satz sagt, was hineingehört. Und zweimal eintragen darf man nichts.
  assert.doesNotMatch(SURPLUS_NOTE, /Tilgung flie(ß|ss)en nicht ein/)
  assert.match(SURPLUS_NOTE, /Tilgung gehört nicht hinein/)
  assert.match(LOAN_INTEREST_NOTE, /ziehen Sie .* von der Summe dieser Gruppe ab/)
  const gaps = Object.values(GUIDES).flatMap((g) => g.gaps.map((x) => x.text)).filter((t) => /Schuldzinsen/.test(t))
  assert.ok(gaps.length > 0)
  for (const t of gaps) assert.ok(t.includes(LOAN_INTEREST_NOTE), t)
})
