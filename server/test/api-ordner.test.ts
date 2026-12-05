// Eigene Ordner der Unterlagen (#802, Entwurf docs/superpowers/specs/2026-12-05-archiv-und-wartung-ui-design.md, 5.1
// und 5.1a): anlegen, umbenennen, Unterordner, löschen (Inhalt eine Ebene hoch), Verschieben mit Rückfrage, wenn sich
// der Bezug ändert, Bindung an Gerät, Arbeit und Schaden, und Löschen von Mietverhältnis und Wohnung, ohne dass
// Unterlagen auseinanderfallen.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { DocumentFolder, StoredDocument, Tenancy, Unit } from '../../shared/types.ts'
import { type Server, startServer, uploadBelegFile } from '../testing/api.ts'
import { journalOf, revert } from '../testing/revert.ts'

const PDF = Buffer.from('%PDF-1.4\n%Unterlage\n')

const send = (s: Server, method: string, url: string, body?: unknown) =>
  fetch(`${s.base}${url}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
async function ok<T>(res: Response | Promise<Response>, status?: number): Promise<T> {
  const r = await res
  if (status === undefined) assert.ok(r.ok, `${r.status}: ${await r.clone().text()}`)
  else assert.equal(r.status, status, await r.clone().text())
  return await r.json() as T
}

async function stock(s: Server): Promise<{ unit: Unit, schulz: Tenancy, meier: Tenancy }> {
  const unit = await ok<Unit>(send(s, 'POST', '/api/units', { name: 'EG links', areaM2: 80, participates: true }))
  const tenancy = (tenantName: string, start: string, end: string | null) => ok<Tenancy>(send(s, 'POST', '/api/tenancies', {
    unitId: unit.id, tenantName, persons: 1, start, end, prepayments: [{ from: start.slice(0, 7), monthlyCents: 15000 }], prepaymentOverrides: {}, baseRents: [],
  }))
  const schulz = await tenancy('Schulz', '2021-03-01', '2023-12-31')
  const meier = await tenancy('Meier', '2024-01-01', null)
  return { unit, schulz, meier }
}

async function documentAt(s: Server, fields: Record<string, string>, name = 'unterlage.pdf'): Promise<StoredDocument> {
  const fd = new FormData()
  for (const [k, v] of Object.entries({ kind: 'sonstiges', date: '2024-05-01', ...fields })) fd.append(k, v)
  fd.append('file', new Blob([PDF], { type: 'application/pdf' }), name)
  return ok<StoredDocument>(fetch(`${s.base}/api/documents`, { method: 'POST', body: fd }), 201)
}
const folders = (s: Server) => ok<DocumentFolder[]>(send(s, 'GET', '/api/document-folders'))
const documentsOf = (s: Server) => ok<StoredDocument[]>(send(s, 'GET', '/api/documents'))
const docById = async (s: Server, id: string) => (await documentsOf(s)).find((d) => d.id === id)
const folderNamed = async (s: Server, name: string) => (await folders(s)).find((f) => f.name === name)

test('Ordner: anlegen, umbenennen, Unterordner erbt den Platz, löschen schiebt den Inhalt eine Ebene hoch', async () => {
  const s = await startServer()
  try {
    const { unit } = await stock(s)
    const top = await ok<DocumentFolder>(send(s, 'POST', '/api/document-folders', { name: 'Fenster', anchor: { unitId: unit.id } }), 201)
    assert.equal(top.unitId, unit.id)
    assert.equal(top.propertyId, unit.propertyId, 'das Objekt ergibt sich aus der Wohnung')
    const sub = await ok<DocumentFolder>(send(s, 'POST', '/api/document-folders', { name: 'Angebote', parentFolderId: top.id }), 201)
    assert.deepEqual([sub.unitId, sub.parentFolderId], [unit.id, top.id], 'der Unterordner liegt, wo sein Ordner liegt')
    assert.equal((await send(s, 'POST', '/api/document-folders', { name: '   ', anchor: { unitId: unit.id } })).status, 400)

    const renamed = await ok<DocumentFolder>(send(s, 'PUT', `/api/document-folders/${top.id}`, { name: 'Fenster 2025' }))
    assert.equal(renamed.name, 'Fenster 2025')

    const doc = await documentAt(s, { unitId: unit.id })
    const placed = await ok<StoredDocument>(send(s, 'PUT', `/api/documents/${doc.id}/place`, { folderId: sub.id }))
    assert.equal(placed.folderId, sub.id)

    assert.equal((await send(s, 'DELETE', `/api/document-folders/${top.id}`)).status, 200)
    const left = await folders(s)
    assert.deepEqual(left.map((f) => [f.name, f.parentFolderId, f.unitId]), [['Angebote', null, unit.id]])
    assert.equal((await docById(s, doc.id))?.folderId, sub.id)
    assert.equal((await send(s, 'DELETE', `/api/document-folders/${sub.id}`)).status, 200)
    assert.equal((await docById(s, doc.id))?.folderId, null, 'liegt danach direkt in der Wohnung')
    assert.equal((await docById(s, doc.id))?.unitId, unit.id)
  } finally {
    s.stop()
  }
})

test('Verschieben: ändert sich das Mietverhältnis, fragt Mietfuchs nach; mit Bestätigung gehört es dann zu Meier', async () => {
  const s = await startServer()
  try {
    const { schulz, meier } = await stock(s)
    const doc = await documentAt(s, { tenancyId: schulz.id })
    const target = await ok<DocumentFolder>(send(s, 'POST', '/api/document-folders', { name: 'Streit Nebenkosten', anchor: { tenancyId: meier.id } }), 201)
    const asked = await send(s, 'PUT', `/api/documents/${doc.id}/place`, { folderId: target.id })
    assert.equal(asked.status, 409)
    const body = await asked.json() as { subjectChange?: { from: string, to: string } }
    assert.deepEqual(body.subjectChange, { from: 'Mietverhältnis Wohnung EG links, ab 01.03.2021 bis 31.12.2023', to: 'Mietverhältnis Wohnung EG links, ab 01.01.2024' })
    assert.equal((await docById(s, doc.id))?.tenancyId, schulz.id, 'ohne Bestätigung nichts geändert')

    const moved = await ok<StoredDocument>(send(s, 'PUT', `/api/documents/${doc.id}/place?confirm=1`, { folderId: target.id }))
    assert.deepEqual([moved.tenancyId, moved.folderId, moved.subjectLabel], [meier.id, target.id, 'Mietverhältnis Wohnung EG links, ab 01.01.2024'])

    // Ein Ordner wandert mit seinem Inhalt; auch das fragt nach.
    const folder = await ok<DocumentFolder>(send(s, 'POST', '/api/document-folders', { name: 'Schulz Schriftverkehr', anchor: { tenancyId: schulz.id } }), 201)
    assert.equal((await send(s, 'PUT', `/api/document-folders/${folder.id}`, { parentFolderId: target.id })).status, 409)
    const nested = await ok<DocumentFolder>(send(s, 'PUT', `/api/document-folders/${folder.id}?confirm=1`, { parentFolderId: target.id }))
    assert.deepEqual([nested.tenancyId, nested.parentFolderId], [meier.id, target.id])
    // In sich selbst geht nicht.
    assert.equal((await send(s, 'PUT', `/api/document-folders/${target.id}?confirm=1`, { parentFolderId: folder.id })).status, 400)
  } finally {
    s.stop()
  }
})

test('Bindung: ein Dokument an einer Arbeit bleibt bei ihr, ein fremder Ordner ist eine 400', async () => {
  const s = await startServer()
  try {
    const { unit, schulz } = await stock(s)
    const work = await ok<{ id: string }>(send(s, 'POST', '/api/works', { kind: 'repair', unitId: unit.id, doneOn: '2024-04-01', description: 'Fenster' }), 201)
    const doc = await documentAt(s, { workId: work.id })
    const elsewhere = await ok<DocumentFolder>(send(s, 'POST', '/api/document-folders', { name: 'Schulz', anchor: { tenancyId: schulz.id } }), 201)
    const refused = await send(s, 'PUT', `/api/documents/${doc.id}/place?confirm=1`, { folderId: elsewhere.id })
    assert.equal(refused.status, 400)
    assert.match((await refused.json() as { error: string }).error, /Arbeit/)
    const own = await ok<DocumentFolder>(send(s, 'POST', '/api/document-folders', { name: 'Rechnungen dazu', anchor: { workId: work.id } }), 201)
    const placed = await ok<StoredDocument>(send(s, 'PUT', `/api/documents/${doc.id}/place`, { folderId: own.id }))
    assert.deepEqual([placed.folderId, placed.workId], [own.id, work.id])
    // Seite Unterlagen, „Verschieben nach …“: zurück an die Arbeit selbst, ohne Ordner
    const back = await ok<StoredDocument>(send(s, 'PUT', `/api/documents/${doc.id}/place`, { folderId: null, workId: work.id }))
    assert.deepEqual([back.folderId, back.workId], [null, work.id])
  } finally {
    s.stop()
  }
})

test('Mietverhältnis löschen: Unterlagen bleiben zusammen in „Mietverhältnis ab … (gelöscht)“ unter der Wohnung; Rückgängig stellt sie her', async () => {
  const s = await startServer()
  try {
    const { unit, schulz } = await stock(s)
    const own = await ok<DocumentFolder>(send(s, 'POST', '/api/document-folders', { name: 'Mängel', anchor: { tenancyId: schulz.id } }), 201)
    const inOwn = await documentAt(s, { tenancyId: schulz.id }, 'maengel.pdf')
    await ok(send(s, 'PUT', `/api/documents/${inOwn.id}/place`, { folderId: own.id }))
    const loose = await documentAt(s, { tenancyId: schulz.id, kind: 'mietvertrag', date: '2021-02-15' }, 'vertrag.pdf')

    const deps = await ok<{ documents: number, documentsKeptAnyway: number }>(send(s, 'GET', `/api/tenancies/${schulz.id}/dependents`))
    assert.deepEqual(deps, { documents: 2, documentsKeptAnyway: 0 })

    assert.equal((await send(s, 'DELETE', `/api/tenancies/${schulz.id}`)).status, 200)
    const kept = await folderNamed(s, 'Mietverhältnis ab 01.03.2021 (gelöscht)') ?? assert.fail('kein Ordner „(gelöscht)“')
    assert.deepEqual([kept.unitId, kept.tenancyId, kept.parentFolderId], [unit.id, null, null])
    const movedOwn = (await folders(s)).find((f) => f.id === own.id)
    assert.deepEqual([movedOwn?.parentFolderId, movedOwn?.unitId, movedOwn?.tenancyId], [kept.id, unit.id, null], 'der eigene Unterordner kommt mit')
    assert.deepEqual([(await docById(s, inOwn.id))?.folderId, (await docById(s, inOwn.id))?.tenancyId], [own.id, null])
    assert.deepEqual([(await docById(s, loose.id))?.folderId, (await docById(s, loose.id))?.unitId], [kept.id, unit.id])

    const [entry] = await journalOf(s, '?limit=1')
    await revert(s, entry?.id ?? assert.fail('kein Eintrag'))
    assert.equal((await docById(s, loose.id))?.tenancyId, schulz.id)
    assert.equal((await docById(s, loose.id))?.folderId, null)
    assert.deepEqual((await folders(s)).map((f) => [f.name, f.tenancyId, f.parentFolderId]), [['Mängel', schulz.id, null]])
  } finally {
    s.stop()
  }
})

test('Mietverhältnis löschen mit „mitlöschen“: Aufzubewahrendes bleibt im Ordner „(gelöscht)“, der Rest geht', async () => {
  const s = await startServer()
  try {
    const { schulz } = await stock(s)
    const gone = await documentAt(s, { tenancyId: schulz.id }, 'foto.pdf')
    const retained = await documentAt(s, { tenancyId: schulz.id, retainUntil: '2099-12-31' }, 'abrechnung.pdf')
    const deps = await ok<{ documents: number, documentsKeptAnyway: number }>(send(s, 'GET', `/api/tenancies/${schulz.id}/dependents`))
    assert.deepEqual(deps, { documents: 2, documentsKeptAnyway: 1 })
    assert.equal((await send(s, 'DELETE', `/api/tenancies/${schulz.id}`, { documents: 'delete' })).status, 200)
    const left = await documentsOf(s)
    assert.deepEqual(left.map((d) => d.id), [retained.id])
    assert.ok(!left.some((d) => d.id === gone.id))
    const kept = await folderNamed(s, 'Mietverhältnis ab 01.03.2021 (gelöscht)') ?? assert.fail('kein Ordner „(gelöscht)“')
    assert.equal(left[0]?.folderId, kept.id)
  } finally {
    s.stop()
  }
})

test('Wohnung löschen: „EG links (gelöscht)“ unter Haus allgemein, darin die Ordner ihrer Mietverhältnisse', async () => {
  const s = await startServer()
  try {
    const { unit, schulz } = await stock(s)
    const ofUnit = await documentAt(s, { unitId: unit.id }, 'grundriss.pdf')
    const ofTenancy = await documentAt(s, { tenancyId: schulz.id }, 'vertrag.pdf')
    assert.equal((await ok<{ documents: number }>(send(s, 'GET', `/api/units/${unit.id}/dependents`))).documents, 2)
    assert.equal((await send(s, 'DELETE', `/api/units/${unit.id}`)).status, 200)
    const unitFolder = await folderNamed(s, 'EG links (gelöscht)') ?? assert.fail('kein Ordner der Wohnung')
    assert.deepEqual([unitFolder.propertyId, unitFolder.unitId, unitFolder.parentFolderId], [unit.propertyId, null, null])
    const tenancyFolder = await folderNamed(s, 'Mietverhältnis ab 01.03.2021 (gelöscht)') ?? assert.fail('kein Ordner des Mietverhältnisses')
    assert.deepEqual([tenancyFolder.parentFolderId, tenancyFolder.unitId], [unitFolder.id, null])
    assert.deepEqual([(await docById(s, ofUnit.id))?.folderId, (await docById(s, ofTenancy.id))?.folderId], [unitFolder.id, tenancyFolder.id])
  } finally {
    s.stop()
  }
})

test('Beleg in einen eigenen Ordner: nur mit Position und nur im Objekt der Position', async () => {
  const s = await startServer()
  try {
    const { unit } = await stock(s)
    const file = await uploadBelegFile(s, '%PDF-1.4\n%Beleg\n', 'wasser.pdf')
    const folder = await ok<DocumentFolder>(send(s, 'POST', '/api/document-folders', { name: 'Wasser', anchor: { propertyId: unit.propertyId } }), 201)
    assert.equal((await send(s, 'PUT', `/api/uploads/${file}/place`, { folderId: folder.id })).status, 400, 'im Posteingang nicht')
    await ok(send(s, 'POST', '/api/costItems', { period: '2025-01', category: 'Wasser/Abwasser', description: 'Wasser', amountCents: 41230, key: 'area', invoiceFile: file }))
    const placed = await ok<{ folderId: string | null }>(send(s, 'PUT', `/api/uploads/${file}/place`, { folderId: folder.id }))
    assert.equal(placed.folderId, folder.id)
    const other = await ok<{ id: string }>(send(s, 'POST', '/api/properties', { name: 'Zweites Haus' }))
    const foreign = await ok<DocumentFolder>(send(s, 'POST', '/api/document-folders', { name: 'Fremd', anchor: { propertyId: other.id } }), 201)
    assert.equal((await send(s, 'PUT', `/api/uploads/${file}/place`, { folderId: foreign.id })).status, 400)
  } finally {
    s.stop()
  }
})

// Durchsicht Daten D2: Fällt der Platz eines Ordners weg (Gerät gelöscht), bleibt der Ordnerbaum an der Wohnung, auch
// wenn die Dokumente nur in einem Unterordner liegen.
test('Gerät löschen: „Melder“ mit Unterordner „Wartung“ bleibt an der Wohnung, das Dokument in seinem Unterordner', async () => {
  const s = await startServer()
  try {
    const { unit } = await stock(s)
    const melder = await ok<{ id: string }>(send(s, 'POST', '/api/equipment', { unitId: unit.id, kind: 'bathroom', label: 'Bad', quantity: 1, installedOn: '2019' }), 201)
    const top = await ok<DocumentFolder>(send(s, 'POST', '/api/document-folders', { name: 'Melder', anchor: { equipmentId: melder.id } }), 201)
    const sub = await ok<DocumentFolder>(send(s, 'POST', '/api/document-folders', { name: 'Wartung', parentFolderId: top.id }), 201)
    const doc = await documentAt(s, { equipmentId: melder.id })
    await ok(send(s, 'PUT', `/api/documents/${doc.id}/place`, { folderId: sub.id }))
    await ok(send(s, 'DELETE', `/api/equipment/${melder.id}`))
    assert.equal((await docById(s, doc.id))?.folderId, sub.id)
    const after = await folders(s)
    assert.deepEqual(after.map((f) => [f.name, f.unitId, f.equipmentId]).sort(), [['Melder', unit.id, null], ['Wartung', unit.id, null]])
  } finally {
    s.stop()
  }
})
