// ZIP je Ordner der Unterlagen und je Sicht (#802, Entwurf docs/superpowers/specs/2026-12-05-archiv-und-wartung-ui-design.md,
// 5.3, 5.4, 7.2): `GET /api/archive/zip?node=` mit den Ordnern des Baums als echten Ordnern, `?view=` nach Art gegliedert,
// jeweils mit `00 Inhaltsverzeichnis.csv`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import AdmZip from 'adm-zip'
import type { DocumentFolder, StoredDocument, Tenancy, Unit } from '../../shared/types.ts'
import { type Server, startServer } from '../testing/api.ts'

const PDF = Buffer.from('%PDF-1.4\n%Unterlage\n')
const send = (s: Server, method: string, url: string, body?: unknown) =>
  fetch(`${s.base}${url}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
async function ok<T>(res: Response | Promise<Response>): Promise<T> {
  const r = await res
  assert.ok(r.ok, `${r.status}: ${await r.clone().text()}`)
  return await r.json() as T
}
async function documentAt(s: Server, fields: Record<string, string>, name: string): Promise<StoredDocument> {
  const fd = new FormData()
  for (const [k, v] of Object.entries({ kind: 'sonstiges', date: '2024-05-01', ...fields })) fd.append(k, v)
  fd.append('file', new Blob([PDF], { type: 'application/pdf' }), name)
  return ok<StoredDocument>(fetch(`${s.base}/api/documents`, { method: 'POST', body: fd }))
}
const zipOf = async (s: Server, query: string): Promise<AdmZip> => {
  const res = await fetch(`${s.base}/api/archive/zip?${query}`)
  assert.equal(res.status, 200, await res.clone().text())
  assert.match(res.headers.get('content-disposition') ?? '', /attachment/)
  return new AdmZip(Buffer.from(await res.arrayBuffer()))
}

async function stock(s: Server): Promise<{ unit: Unit, tenancy: Tenancy }> {
  const unit = await ok<Unit>(send(s, 'POST', '/api/units', { name: 'EG links', areaM2: 80, participates: true }))
  const tenancy = await ok<Tenancy>(send(s, 'POST', '/api/tenancies', {
    unitId: unit.id, tenantName: 'Erika Schulz', persons: 1, start: '2021-03-01', end: null, prepayments: [{ from: '2021-03', monthlyCents: 15000 }], prepaymentOverrides: {}, baseRents: [],
  }))
  return { unit, tenancy }
}

test('ZIP eines Mietverhältnisses: eigene Unterordner als Ordner, Inhaltsverzeichnis mit Nummer und Originalname', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await stock(s)
    const mv = await documentAt(s, { kind: 'mietvertrag', tenancyId: tenancy.id, date: '2021-02-15', title: 'Mietvertrag' }, 'vertrag-scan.pdf')
    const folder = await ok<DocumentFolder>(send(s, 'POST', '/api/document-folders', { name: 'Streit Nebenkosten 2025', anchor: { tenancyId: tenancy.id } }))
    const letter = await documentAt(s, { kind: 'schreiben', tenancyId: tenancy.id, date: '2025-04-02', title: 'Einwendung' }, 'brief.pdf')
    await ok(send(s, 'PUT', `/api/documents/${letter.id}/place`, { folderId: folder.id }))

    const zip = await zipOf(s, `node=tenancy:${tenancy.id}`)
    const names = zip.getEntries().map((e) => e.entryName).sort()
    const serial = (d: StoredDocument) => String(d.serial).padStart(4, '0')
    assert.deepEqual(names, [
      '00 Inhaltsverzeichnis.csv',
      `2021-02-15 Mietvertrag - EG links Schulz [${serial(mv)}].pdf`,
      `Streit Nebenkosten 2025/2025-04-02 Schreiben - EG links Schulz - Einwendung [${serial(letter)}].pdf`,
    ].sort())
    const csv = zip.getEntry('00 Inhaltsverzeichnis.csv')?.getData().toString('utf8') ?? assert.fail('Inhaltsverzeichnis fehlt')
    assert.match(csv, /^﻿Nummer;Datum;Art;Bezug;Titel;Betrag;Kostenart;Umlagefähig;Dauerunterlage;Originalname;Platz im Baum\r\n/)
    assert.ok(csv.includes(`${serial(mv)};2021-02-15;Mietvertrag;EG links Schulz;Mietvertrag;;;;ja;vertrag-scan.pdf;`), csv)
    assert.ok(csv.includes('brief.pdf;') && csv.includes('Streit Nebenkosten 2025'), csv)
    // Der Bezug in Worten nennt den Mieter weiter nicht.
    assert.doesNotMatch(mv.subjectLabel, /Schulz/)
  } finally {
    s.stop()
  }
})

test('ZIP einer Sicht: nach Jahr mit Dauerunterlagen, nach Art; unbekannter Knoten ist eine 404', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await stock(s)
    await documentAt(s, { kind: 'mietvertrag', tenancyId: tenancy.id, date: '2021-02-15', title: 'Mietvertrag' }, 'mv.pdf')
    await documentAt(s, { kind: 'bescheid', date: '2025-02-01', title: 'Grundsteuer' }, 'gs.pdf')
    await documentAt(s, { kind: 'foto', tenancyId: tenancy.id, date: '2024-06-01', title: 'Bad' }, 'bad.pdf')

    const year = (await zipOf(s, 'view=year:2025')).getEntries().map((e) => e.entryName)
    assert.ok(year.some((n) => n.startsWith('00 Dauerunterlagen/2021-02-15 Mietvertrag')), year.join(', '))
    assert.ok(year.some((n) => n.startsWith('Bescheide/2025-02-01 Bescheid - Haus - Grundsteuer')), year.join(', '))
    assert.ok(!year.some((n) => n.includes('Bad')), 'ein Foto aus 2024 gehört nicht zu 2025')

    const kind = (await zipOf(s, 'view=kind:foto')).getEntries().map((e) => e.entryName)
    assert.deepEqual(kind.filter((n) => n.endsWith('.pdf')).length, 1)
    assert.ok(kind.some((n) => n.startsWith('Fotos und Nachweise/2024-06-01 Foto - EG links Schulz - Bad')), kind.join(', '))

    assert.equal((await fetch(`${s.base}/api/archive/zip?node=folder:gibtsnicht`)).status, 404)
    assert.equal((await fetch(`${s.base}/api/archive/zip?view=quatsch`)).status, 400)
  } finally {
    s.stop()
  }
})

// Die Seite Unterlagen baut den Baum selbst (shared/archiveTree.ts) aus dem, was `GET /api/archive` liefert: alle Objekte,
// Wohnungen, Mietverhältnisse, Geräte, Schäden, Arbeiten, eigenen Ordner, Dokumente, Belege und Positionen.
test('Unterlagen: die Angaben für den Baum über alle Objekte in einem Abruf', async () => {
  const s = await startServer()
  try {
    const { unit, tenancy } = await stock(s)
    const folder = await ok<DocumentFolder>(send(s, 'POST', '/api/document-folders', { name: 'Streit', anchor: { tenancyId: tenancy.id } }))
    const doc = await documentAt(s, { tenancyId: tenancy.id }, 'brief.pdf')
    const input = await ok<{ properties: unknown[], units: Unit[], tenancies: Tenancy[], folders: DocumentFolder[], documents: StoredDocument[], uploads: unknown[], costItems: unknown[], equipment: unknown[], damages: unknown[], works: unknown[], uploadLinks: Record<string, string[]> }>(send(s, 'GET', '/api/archive'))
    assert.equal(input.properties.length, 1)
    assert.deepEqual(input.units.map((u) => u.id), [unit.id])
    assert.deepEqual(input.tenancies.map((t) => t.id), [tenancy.id])
    assert.deepEqual(input.folders.map((f) => f.id), [folder.id])
    assert.deepEqual(input.documents.map((d) => d.id), [doc.id])
    for (const key of ['uploads', 'costItems', 'equipment', 'damages', 'works'] as const) assert.ok(Array.isArray(input[key]), key)
    assert.deepEqual(input.uploadLinks, {})
  } finally {
    s.stop()
  }
})
