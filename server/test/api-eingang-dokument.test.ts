// Integrationstests gegen den echten Server: Der Eingang nimmt jede Datei (#802, Entwurf
// docs/superpowers/specs/2026-12-05-archiv-und-wartung-ui-design.md, Abschnitte 8 und 14.5). Jede Datei liegt nach dem
// Hochladen als Beleg im Posteingang; „Passt“ als Dokument zieht sie mit `POST /api/uploads/:file/as-document` in die
// Unterlagen. Review Focus 4 des Bauplans: Die Datei liegt danach genau einmal, die Nummer kommt erst mit der
// Bestätigung, und ein Wechsel der Art verbraucht keine.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import type { CostItem, DocumentFolder, StoredDocument, Tenancy, Unit, UploadInfo } from '../../shared/types.ts'
import { type Server, errorFrom, jsonOf, startServer, uploadBelegFile } from '../testing/api.ts'
import { calendarPeriod } from '../../shared/period.ts'

const PDF = '%PDF-1.4\n%Mietvertrag Schulz\n'

const post = <T>(s: Server, url: string, body: unknown) => s.api<T>(url, { method: 'POST', body: JSON.stringify(body) })
const send = (s: Server, method: string, url: string, body?: unknown) =>
  fetch(`${s.base}${url}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
const filesIn = (s: Server, dir: string): string[] => {
  const full = path.join(s.dataDir, dir)
  return fs.existsSync(full) ? fs.readdirSync(full).filter((f) => fs.statSync(path.join(full, f)).isFile()).sort() : []
}

async function stock(s: Server): Promise<{ unit: Unit, tenancy: Tenancy }> {
  const unit = await post<Unit>(s, '/api/units', { name: 'EG links', areaM2: 70, participates: true })
  const tenancy = await post<Tenancy>(s, '/api/tenancies', {
    unitId: unit.id, tenantName: 'Schulz', persons: 2, start: '2021-03-01', end: null,
    prepayments: [{ from: '2021-03', monthlyCents: 15000 }], prepaymentOverrides: {}, baseRents: [{ from: '2021-03', monthlyCents: 70000 }],
  })
  return { unit, tenancy }
}

test('Eingang: ein Beleg im Posteingang wird als Dokument abgelegt, die Datei liegt genau einmal, die Nummer kommt mit der Bestätigung', async () => {
  const s = await startServer()
  try {
    const { unit, tenancy } = await stock(s)
    const file = await uploadBelegFile(s, PDF, 'Mietvertrag_Schulz_2021.pdf')
    assert.deepEqual(filesIn(s, 'uploads'), [file])
    const before = (await s.api<UploadInfo[]>('/api/uploads')).find((u) => u.file === file) ?? assert.fail('Beleg fehlt')
    assert.equal(before.serial, null, 'im Posteingang noch ohne Nummer')

    const res = await send(s, 'POST', `/api/uploads/${encodeURIComponent(file)}/as-document`, { kind: 'mietvertrag', date: '2021-02-15', title: 'Mietvertrag Schulz', tenancyId: tenancy.id })
    assert.equal(res.status, 201, await res.clone().text())
    const doc = await jsonOf<StoredDocument>(res)
    assert.equal(doc.kind, 'mietvertrag')
    assert.equal(doc.tenancyId, tenancy.id)
    assert.equal(doc.unitId, unit.id)
    assert.equal(doc.title, 'Mietvertrag Schulz')
    assert.equal(doc.originalName, 'Mietvertrag_Schulz_2021.pdf')
    assert.equal(doc.serial, 1, 'die erste Nummer, vergeben beim Bestätigen')
    // Die Datei genau einmal: in den Unterlagen, nicht mehr unter den Belegen; die alte liegt im Papierkorb
    assert.deepEqual(filesIn(s, 'dokumente'), [doc.file])
    assert.deepEqual(filesIn(s, 'uploads'), [])
    assert.deepEqual(filesIn(s, path.join('papierkorb', 'uploads')), [file])
    assert.equal(fs.readFileSync(path.join(s.dataDir, 'dokumente', doc.file ?? assert.fail('ohne Datei')), 'utf8'), PDF)
    assert.equal((await s.api<UploadInfo[]>('/api/uploads')).some((u) => u.file === file), false, 'die Zeile des Belegs ist weg')
    assert.deepEqual((await s.api<StoredDocument[]>(`/api/documents?tenancy=${tenancy.id}`)).map((d) => d.id), [doc.id])

    // Ein zweiter Aufruf findet den Beleg nicht mehr
    const again = await send(s, 'POST', `/api/uploads/${encodeURIComponent(file)}/as-document`, { kind: 'mietvertrag', date: '2021-02-15', tenancyId: tenancy.id })
    assert.equal(again.status, 404)
    assert.deepEqual(filesIn(s, 'dokumente'), [doc.file])
  } finally {
    await s.stop()
  }
})

test('Eingang: ein Beleg an einer Position bleibt Rechnung (409), ein Wechsel der Art verbraucht keine Nummer', async () => {
  const s = await startServer()
  try {
    await stock(s)
    const linked = await uploadBelegFile(s, '%PDF-1.4\n%Rechnung\n', 'Rechnung_4711.pdf')
    const item = await post<CostItem>(s, '/api/costItems', { period: calendarPeriod(2025), category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 50000, key: 'area', invoiceFile: linked })
    assert.equal(item.invoiceFile, linked)
    const numbered = (await s.api<UploadInfo[]>('/api/uploads')).find((u) => u.file === linked)?.serial
    assert.equal(numbered, 1, 'als Rechnung bestätigt: die Nummer kommt mit der Position')
    const refused = await send(s, 'POST', `/api/uploads/${encodeURIComponent(linked)}/as-document`, { kind: 'sonstiges', date: '2025-01-01' })
    assert.equal(refused.status, 409)
    assert.match(await errorFrom(refused), /an einer Kostenposition/)
    assert.deepEqual(filesIn(s, 'dokumente'), [])
    assert.deepEqual(filesIn(s, 'uploads'), [linked])

    // Hin und her (Rechnung → Dokument) im Eingang ist nur Anzeige; erst „Passt“ vergibt. Die nächste Nummer ist 2.
    const loose = await uploadBelegFile(s, '%PDF-1.4\n%Protokoll\n', 'Übergabe.pdf')
    const doc = await jsonOf<StoredDocument>(await send(s, 'POST', `/api/uploads/${encodeURIComponent(loose)}/as-document`, { kind: 'uebergabeprotokoll', date: '2025-03-01' }))
    assert.equal(doc.serial, 2)
  } finally {
    await s.stop()
  }
})

test('Eingang: Fehler lassen den Beleg, wo er ist; ein eigener Ordner bestimmt den Platz', async () => {
  const s = await startServer()
  try {
    const { unit } = await stock(s)
    const file = await uploadBelegFile(s, PDF, 'Übergabe.pdf')
    // Ohne Art: 400, nichts verschoben, keine Nummer verbraucht
    const bad = await send(s, 'POST', `/api/uploads/${encodeURIComponent(file)}/as-document`, { date: '2025-03-01' })
    assert.equal(bad.status, 400)
    assert.deepEqual(filesIn(s, 'uploads'), [file])
    assert.deepEqual(filesIn(s, 'dokumente'), [])
    // Eine Notiz hat keine Datei
    assert.equal((await send(s, 'POST', `/api/uploads/${encodeURIComponent(file)}/as-document`, { kind: 'notiz', date: '2025-03-01' })).status, 400)
    // Pfad-Ausbruch
    assert.equal((await send(s, 'POST', `/api/uploads/${encodeURIComponent('../db.json')}/as-document`, { kind: 'uebergabeprotokoll', date: '2025-03-01' })).status, 404)

    const folder = await post<DocumentFolder>(s, '/api/document-folders', { name: 'Übergaben', anchor: { unitId: unit.id } })
    const res = await send(s, 'POST', `/api/uploads/${encodeURIComponent(file)}/as-document`, { kind: 'uebergabeprotokoll', date: '2025-03-01', folderId: folder.id })
    assert.equal(res.status, 201, await res.clone().text())
    const doc = await jsonOf<StoredDocument>(res)
    assert.equal(doc.folderId, folder.id)
    assert.equal(doc.unitId, unit.id)
    assert.equal(doc.serial, 1, 'die abgelehnten Versuche haben keine Nummer verbraucht')
  } finally {
    await s.stop()
  }
})
