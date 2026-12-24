// Wann eine Forderung fällig ist (shared/claimDue.ts, #1244): die Tage an der Grenze
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { claimDueCents, settlementDue, tenantClaimDue } from '../../shared/claimDue.ts'

test('Abrechnung: ohne Versand nichts fällig, am letzten Tag der Frist noch pünktlich, am Tag danach fällig', () => {
  assert.deepEqual(settlementDue(null, 30, '2026-06-01'), { dueOn: null, due: false })
  // 30 Tage nach dem 03.02.2026 ist Donnerstag, der 05.03.2026
  assert.deepEqual(settlementDue('2026-02-03', 30, '2026-03-05'), { dueOn: '2026-03-05', due: false })
  assert.deepEqual(settlementDue('2026-02-03', 30, '2026-03-06'), { dueOn: '2026-03-05', due: true })
  // Endet die Frist an einem Samstag (07.03.2026), ist der Montag noch pünktlich (§ 193 BGB)
  assert.equal(settlementDue('2026-02-05', 30, '2026-03-09').due, false)
  assert.equal(settlementDue('2026-02-05', 30, '2026-03-10').due, true)
})

test('Andere Forderung: ab ihrem Tag fällig; in Raten zählt höchstens das Überfällige, ein Guthaben nie', () => {
  assert.deepEqual([tenantClaimDue('2026-02-03', '2026-02-02').due, tenantClaimDue('2026-02-03', '2026-02-03').due], [false, true])
  assert.deepEqual([claimDueCents(500, true, null), claimDueCents(500, false, null), claimDueCents(500, true, 200), claimDueCents(500, false, 800), claimDueCents(-500, true, null)], [500, 0, 200, 500, 0])
})
