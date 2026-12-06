// Schritt 0136 (#316, N2): Der Tag der Zustimmung des Finanzamts (`approved_on`) gehört nur zu einer Rücknahme oder zu
// falsch eingetragenen Monaten. Durchsicht B3: `"approved_on" IS NULL OR "end_reason" IN (…)` ergab bei `end_reason` NULL
// selbst NULL, und SQLite lässt eine Bedingung mit NULL durch; ein Tag ohne Grund kam so in die Tabelle.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { applyMigrations, connect, loadMigrations } from '../src/db/client.ts'

test('0136: Tag der Zustimmung nur mit Grund Rücknahme oder falsch eingetragen, nie ohne Grund', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-ust-grund-'))
  try {
    const c = await connect(path.join(dir, 'db.sqlite'))
    applyMigrations(c, await loadMigrations())
    c.exec(`INSERT INTO units (id, property_id, name, area_m2, participates) VALUES ('u', 'objekt-1', 'Laden', 100, 1)`)
    c.exec(`INSERT INTO tenancies (id, unit_id, tenant_name, persons, start) VALUES ('t', 'u', 'Bäckerei', 0, '2024-01-01')`)
    const row = (from: string, treatment: string, reason: string | null, approved: string | null) =>
      `INSERT INTO tenancy_vat (tenancy_id, "from", treatment, on_top, amounts_basis, end_reason, approved_on) VALUES ('t', '${from}', '${treatment}', 'no', 'net', ${reason === null ? 'NULL' : `'${reason}'`}, ${approved === null ? 'NULL' : `'${approved}'`})`
    c.exec(row('2024-01', 'exempt', 'withdrawn', '2027-09-01'))
    c.exec(row('2024-02', 'exempt', 'misentered', '2027-09-01'))
    c.exec(row('2024-03', 'exempt', null, null))
    assert.throws(() => c.exec(row('2024-04', 'exempt', 'usageLeft', '2027-09-01')), /tenancy_vat_approval_valid/)
    assert.throws(() => c.exec(row('2024-05', 'exempt', null, '2027-09-01')), /tenancy_vat_approval_valid/, 'Tag ohne Grund')
    assert.throws(() => c.exec(row('2024-06', 'opted', null, '2027-09-01')), /tenancy_vat_approval_valid/, 'Tag an der Option')
    c.close()
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})
