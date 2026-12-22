// 0161_raten_forderung baut `installment_plans` neu (#1036). Raten und Monate hängen mit ON DELETE CASCADE daran: Sie müssen
// das Löschen der alten Tabelle überstehen.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { finishChain, migrateUpTo } from '../testing/migrateUpTo.ts'

test('Ratenvereinbarung aus 0.27 behält beim Umstieg Raten und Monate', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-raten-'))
  try {
    const c = await migrateUpTo(dir, '0161_raten_forderung')
    try {
      c.exec("INSERT INTO properties (id, name, kind, address) VALUES ('p1', 'Haus', 'mfh', '')")
      c.exec("INSERT INTO units (id, property_id, name, area_m2, participates) VALUES ('u1', 'p1', 'EG', 60, '{}')")
      c.exec("INSERT INTO tenancies (id, unit_id, tenant_name, persons, start) VALUES ('t1', 'u1', 'M', 1, '2024-01-01')")
      c.exec("INSERT INTO installment_plans (id, tenancy_id, subject, designation, agreed_on, created_on, total_cents) VALUES ('r1', 't1', 'arrears', NULL, '2026-01-10', '2026-01-10', 300)")
      c.exec("INSERT INTO installment_plan_rates (plan_id, position, due_on, cents) VALUES ('r1', 0, '2026-02-01', 100), ('r1', 1, '2026-03-01', 200)")
      c.exec("INSERT INTO installment_plan_months (plan_id, month, cents) VALUES ('r1', '2025-12', 300)")
      await finishChain(c)
      assert.deepEqual(c.rows('SELECT id, subject, total_cents FROM installment_plans'), [['r1', 'arrears', 300]])
      assert.deepEqual(c.rows('SELECT due_on, cents FROM installment_plan_rates ORDER BY position'), [['2026-02-01', 100], ['2026-03-01', 200]])
      assert.deepEqual(c.rows('SELECT month, cents FROM installment_plan_months'), [['2025-12', 300]])
    } finally {
      c.close()
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
