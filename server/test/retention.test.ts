// Die harte Aufbewahrung (#802, Entwurf 11.3): Ende der Sperre einer Rechnung nach § 14b Abs. 1 UStG. Seit dem
// 01.01.2025 acht statt zehn Jahre, für jede Rechnung, deren Frist am 31.12.2024 noch lief (§ 27 Abs. 40 UStG).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { retentionLock } from '../src/retention.ts'
import { ustgInvoiceRetentionYears } from '../../shared/law/ustg.ts'

test('Aufbewahrung: acht Jahre ab dem Schluss des Jahres der Ausstellung, die Regel ist ein Parameter des Registers', () => {
  assert.deepEqual(retentionLock('2025-03-01'), { lockedUntil: '2033-12-31', lockRule: ustgInvoiceRetentionYears.id })
  assert.equal(retentionLock('2026-12-31').lockedUntil, '2034-12-31')
  // Ausgestellt 2015: nach altem Recht bis Ende 2025, am 31.12.2024 also noch nicht abgelaufen; es gelten acht Jahre.
  assert.equal(retentionLock('2015-06-30').lockedUntil, '2023-12-31')
  // Gegenprüfung K-B: Ausgestellt 2014 endete die alte Frist mit Ablauf des 31.12.2024, an diesem Tag lief sie also noch
  // (§ 27 Abs. 40 Satz 1 UStG); es gelten acht Jahre. Erst 2013 war sie am 31.12.2024 abgelaufen.
  assert.equal(retentionLock('2014-06-30').lockedUntil, '2022-12-31')
  assert.equal(retentionLock('2013-06-30').lockedUntil, '2023-12-31')
})
