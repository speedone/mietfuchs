// Unterlagen (#802, Entwurf docs/superpowers/specs/2026-12-05-archiv-und-wartung-ui-design.md, 7.1 und 6): Der
// Datenschritt zu 0124_unterlagen gibt dem Bestand Belegnummern und setzt „gilt dauerhaft“ nach der Art.
//
// Wie bei data-step-quellrechnung.test.ts: die echte Kette bis vor den Schritt, dann rohe Zeilen so, wie 0.22 sie
// schreibt, dann der Rest der Kette mit dem echten Datenschritt.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Connection } from '../src/db/client.ts'
import { finishChain, migrateUpTo } from '../testing/migrateUpTo.ts'

const STEP = '0124_unterlagen'
const tempDir = (): string => fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-unterlagen-'))

const q = (v: string | number | null): string => (v === null ? 'NULL' : typeof v === 'number' ? String(v) : `'${v.split("'").join("''")}'`)

function property(c: Connection, id = 'p1'): void {
  c.exec(`INSERT INTO properties (id, name, kind, address) VALUES (${q(id)}, 'Haus', 'mfh', '')`)
}
function documentRow(c: Connection, id: string, kind: string, createdAt: string): void {
  c.exec(`INSERT INTO documents (id, property_id, subject_label, kind, date, title, file, original_name, mime_type, size_bytes, sha256, in_tax_zip, created_at)
    VALUES (${q(id)}, 'p1', 'Objekt Haus', ${q(kind)}, '2025-01-01', ${q(`Titel ${id}`)}, ${q(`${id}.pdf`)}, 'a.pdf', 'application/pdf', 1, 'x', 0, ${q(createdAt)})`)
}
function uploadRow(c: Connection, file: string, uploadedAt: string, kind: 'receipt' | 'meterPhoto' = 'receipt'): void {
  c.exec(`INSERT INTO uploads (file, original_name, mime_type, size_bytes, sha256, uploaded_at, kind) VALUES (${q(file)}, 'r.pdf', 'application/pdf', 1, 'x', ${q(uploadedAt)}, ${q(kind)})`)
}
function costItem(c: Connection, id: string, invoiceFile: string | null): void {
  c.exec(`INSERT INTO cost_items (id, period, category, description, amount_cents, key, property_id, invoice_file, participants_limited)
    VALUES (${q(id)}, '2025-01', 'Grundsteuer', 'Grundsteuer', 10000, 'area', 'p1', ${q(invoiceFile)}, 0)`)
}

async function afterStep(build: (c: Connection) => void, check: (c: Connection) => void): Promise<void> {
  const dir = tempDir()
  try {
    const c = await migrateUpTo(dir, STEP)
    try {
      build(c)
      await finishChain(c)
      check(c)
    } finally {
      c.close()
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

const serials = (c: Connection, sql: string): Record<string, number | null> =>
  Object.fromEntries(c.rows(sql).map((r) => [String(r[0]), r[1] === null ? null : Number(r[1])]))

test('Datenschritt Unterlagen: vergibt Nummern nach Anlage, Belege im Posteingang ohne Nummer', async () => {
  await afterStep((c) => {
    property(c)
    documentRow(c, 'd1', 'mietvertrag', '2025-01-02T10:00:00.000Z')
    uploadRow(c, 'beleg-position.pdf', '2025-01-01T10:00:00.000Z')
    costItem(c, 'k1', 'beleg-position.pdf')
    uploadRow(c, 'beleg-eingang.pdf', '2024-12-01T10:00:00.000Z')
    // Ein Zählerfoto bekommt keine Nummer (Entwurf 14.7).
    uploadRow(c, 'zaehler.jpg', '2024-11-01T10:00:00.000Z', 'meterPhoto')
  }, (c) => {
    assert.deepEqual(serials(c, 'SELECT file, serial FROM uploads'), { 'beleg-position.pdf': 1, 'beleg-eingang.pdf': null, 'zaehler.jpg': null })
    assert.deepEqual(serials(c, 'SELECT id, serial FROM documents'), { d1: 2 })
    assert.equal(Number(c.rows('SELECT next FROM serial_counter')[0]?.[0]), 3)
  })
})

test('Datenschritt Unterlagen: gleicher Zeitpunkt entscheidet nach Kennung, gebuchte Belege zählen als verknüpft', async () => {
  await afterStep((c) => {
    property(c)
    documentRow(c, 'b', 'foto', '2025-03-01T00:00:00.000Z')
    documentRow(c, 'a', 'foto', '2025-03-01T00:00:00.000Z')
    uploadRow(c, 'gebucht.pdf', '2025-02-01T00:00:00.000Z')
    costItem(c, 'k1', null)
    c.exec(`INSERT INTO assessments (id, file, property_id, year, created_at) VALUES ('as1', 'gebucht.pdf', 'p1', 2025, '2025-02-01T00:00:00.000Z')`)
    c.exec(`INSERT INTO assessment_lines (assessment_id, idx, description, category, amount_cents, booking, cost_item_id) VALUES ('as1', 0, 'x', 'Grundsteuer', 100, 'linked', 'k1')`)
  }, (c) => {
    assert.deepEqual(serials(c, 'SELECT file, serial FROM uploads'), { 'gebucht.pdf': 1 })
    assert.deepEqual(serials(c, 'SELECT id, serial FROM documents'), { a: 2, b: 3 })
    assert.equal(Number(c.rows('SELECT next FROM serial_counter')[0]?.[0]), 4)
  })
})

test('Datenschritt Unterlagen: Mietvertrag gilt dauerhaft, ein Foto nicht', async () => {
  await afterStep((c) => {
    property(c)
    documentRow(c, 'mv', 'mietvertrag', '2025-01-01T00:00:00.000Z')
    documentRow(c, 'ku', 'kuendigung', '2025-01-01T00:00:00.000Z')
    documentRow(c, 'vs', 'versicherung', '2025-01-01T00:00:00.000Z')
    documentRow(c, 'fo', 'foto', '2025-01-01T00:00:00.000Z')
  }, (c) => {
    assert.deepEqual(serials(c, 'SELECT id, permanent FROM documents'), { mv: 1, ku: 1, vs: 1, fo: 0 })
  })
})

test('Datenschritt Unterlagen: ohne Bestand beginnt der Zähler bei 1', async () => {
  await afterStep(() => {}, (c) => {
    assert.deepEqual(c.rows('SELECT id, next FROM serial_counter').map((r) => r.map(Number)), [[1, 1]])
  })
})
