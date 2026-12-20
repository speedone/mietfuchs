// Belegnummern nach jedem Schreiben (#802, serials.ts `numberLinkedUploads`), bei großem Bestand (#651): Die Suche nach
// verknüpften Belegen ohne Nummer prüfte je Beleg alle Kostenpositionen (kein Index auf `invoice_file`); bei 26.000
// Belegen und 13.000 Positionen kostete so jedes Speichern rund 24 Sekunden. Geprüft wird der Plan der Abfrage: keine
// Durchsuchung von Positionen oder Auswertungen je Beleg. Dazu, dass sie dieselben Belege in derselben Reihenfolge nummeriert.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { sql } from 'drizzle-orm'
import { LINKED_UPLOADS_WITHOUT_SERIAL, numberLinkedUploads } from '../src/db/serials.ts'
import { recordUpload } from '../src/db/uploads.ts'
import { createEntity } from '../src/db/repository.ts'
import { openFreshDatabase } from '../testing/freshDatabase.ts'

const row = (file: string, at: string) => ({
  file, originalName: file, mimeType: 'application/pdf', size: 1, sha256: file, uploadedAt: at, propertyId: null, year: 2025,
  invoiceDate: null, kind: 'receipt' as const, folderId: null, serial: null,
})

test('Belegnummern: die Suche nach verknüpften Belegen durchsucht nicht je Beleg alle Positionen', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-belegnummern-'))
  const opened = await openFreshDatabase(dataDir)
  try {
    const plan = await opened.read((db) => db.all<[number, number, number, string]>(sql`EXPLAIN QUERY PLAN ${LINKED_UPLOADS_WITHOUT_SERIAL}`))
    const details = plan.map((r) => String(r[3]))
    const correlated = new Set(plan.filter((r) => /CORRELATED/.test(String(r[3]))).map((r) => Number(r[0])))
    // Was unter einer korrelierten Unterabfrage steht, läuft je Beleg einmal; eine Durchsuchung (SCAN) dort ist quadratisch.
    const scansPerUpload = plan.filter((r) => correlated.has(Number(r[1])) && /^SCAN/.test(String(r[3])))
    assert.deepEqual(scansPerUpload.map((r) => r[3]), [], `Plan:\n${details.join('\n')}`)
  } finally {
    opened.close()
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
})

test('Belegnummern: verknüpfte Belege ohne Nummer bekommen sie in der Reihenfolge des Hochladens, andere nicht', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-belegnummern-'))
  const opened = await openFreshDatabase(dataDir)
  try {
    await opened.write(async (db) => {
      await recordUpload(db, row('b.pdf', '2025-02-01T00:00:00.000Z'))
      await recordUpload(db, row('a.pdf', '2025-03-01T00:00:00.000Z'))
      await recordUpload(db, row('eingang.pdf', '2025-01-01T00:00:00.000Z'))
      await createEntity(db, 'costItems', 'k1', { propertyId: 'objekt-1', period: '2025-01', category: 'Grundsteuer', description: 'A', amountCents: 100, key: 'area', invoiceFile: 'a.pdf' })
      await createEntity(db, 'costItems', 'k2', { propertyId: 'objekt-1', period: '2025-01', category: 'Grundsteuer', description: 'B', amountCents: 100, key: 'area', invoiceFile: 'b.pdf' })
      await numberLinkedUploads(db)
    })
    const serials = await opened.read((db) => db.all<[string, number | null]>(sql`SELECT file, serial FROM uploads ORDER BY file`))
    const of = new Map(serials.map(([f, s]) => [f, s]))
    assert.equal(of.get('eingang.pdf'), null, 'ein Beleg im Posteingang bleibt ohne Nummer')
    const a = of.get('a.pdf') ?? assert.fail('a.pdf ohne Nummer')
    const b = of.get('b.pdf') ?? assert.fail('b.pdf ohne Nummer')
    assert.ok(b < a, 'früher hochgeladen, kleinere Nummer')
  } finally {
    opened.close()
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
})
