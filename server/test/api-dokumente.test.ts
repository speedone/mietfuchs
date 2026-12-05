// Integrationstests gegen den echten Server: die Dokumentenablage (#802, #192, Entwurf 11). Ablegen mit Datei und als
// Notiz, Ausliefern mit Sicherheitskopfzeilen, Ändern, Löschen in den Papierkorb, Löschsperre und weiche Aufbewahrung,
// Bezug nach dem Löschen von Wohnung und Mietverhältnis, Objekt mit Dokumenten, Backup und Wiederherstellen.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import AdmZip from 'adm-zip'
import { sql } from 'drizzle-orm'
import type { StoredDocument, Tenancy, Unit } from '../../shared/types.ts'
import { type Server, archive, errorFrom, inDatabase, restore, startServer, startServerIn, uploadBelegFile } from '../testing/api.ts'
import { journalOf, previewOf, restoreSnapshot, revert } from '../testing/revert.ts'
import { PRIOR_DIR, priorVersionName } from '../src/db/priorVersions.ts'

const PDF = Buffer.from('%PDF-1.4\n%Mietvertrag\n')
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')

const post = <T>(s: Server, url: string, body: unknown) => s.api<T>(url, { method: 'POST', body: JSON.stringify(body) })
const send = (s: Server, method: string, url: string, body?: unknown) =>
  fetch(`${s.base}${url}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })

async function stock(s: Server): Promise<{ unit: Unit, tenancy: Tenancy }> {
  const unit = await post<Unit>(s, '/api/units', { name: '1. OG', areaM2: 80, participates: true })
  const tenancy = await post<Tenancy>(s, '/api/tenancies', {
    unitId: unit.id, tenantName: 'Erika Mustermann', persons: 1, start: '2021-03-01', end: null,
    prepayments: [{ from: '2021-03', monthlyCents: 15000 }], prepaymentOverrides: {}, baseRents: [{ from: '2021-03', monthlyCents: 80000 }],
  })
  return { unit, tenancy }
}

async function upload(s: Server, fields: Record<string, string>, file?: [Buffer, string, string?], query = '') {
  const fd = new FormData()
  for (const [k, v] of Object.entries(fields)) fd.append(k, v)
  if (file) fd.append('file', new Blob([file[0]], file[2] ? { type: file[2] } : {}), file[1])
  return fetch(`${s.base}/api/documents${query}`, { method: 'POST', body: fd })
}
const list = (s: Server, query = '') => s.api<StoredDocument[]>(`/api/documents${query}`)
const docsDir = (s: Server) => path.join(s.dataDir, 'dokumente')
const onDisk = (s: Server): string[] => (fs.existsSync(docsDir(s)) ? fs.readdirSync(docsDir(s)).sort() : [])
const inTrash = (s: Server): string[] => {
  const dir = path.join(s.dataDir, 'papierkorb', 'dokumente')
  return fs.existsSync(dir) ? fs.readdirSync(dir).sort() : []
}
const fileOf = (d: StoredDocument): string => d.file ?? assert.fail('Dokument ohne Datei')

test('Dokumente: ablegen, ausliefern, als Notiz, ändern und in den Papierkorb löschen', async () => {
  const s = await startServer()
  try {
    const { unit, tenancy } = await stock(s)
    const res = await upload(s, { kind: 'mietvertrag', date: '2021-02-15', tenancyId: tenancy.id }, [PDF, 'Mietvertrag Müller.pdf', 'application/pdf'])
    assert.equal(res.status, 201, await res.clone().text())
    const doc = await res.json() as StoredDocument
    assert.equal(doc.kind, 'mietvertrag')
    assert.equal(doc.title, 'Mietvertrag Müller')
    assert.equal(doc.tenancyId, tenancy.id)
    assert.equal(doc.unitId, unit.id)
    assert.equal(doc.subjectLabel, 'Mietverhältnis Wohnung 1. OG, ab 01.03.2021')
    assert.equal(doc.inTaxZip, true, 'ein Mietvertrag kommt ohne eigene Wahl ins Steuer-ZIP')
    assert.equal(doc.originalName, 'Mietvertrag Müller.pdf')
    assert.equal(doc.sizeBytes, PDF.length)
    assert.match(doc.sha256 ?? '', /^[0-9a-f]{64}$/)
    assert.match(fileOf(doc), /^[0-9a-f]{16}-Mietvertrag_Müller\.pdf$/)
    assert.deepEqual(onDisk(s), [fileOf(doc)])
    assert.equal(fs.existsSync(path.join(s.dataDir, 'uploads', fileOf(doc))), false, 'nie im Belegordner')

    const served = await fetch(`${s.base}/api/documents/${doc.id}/file`)
    assert.equal(served.status, 200)
    assert.equal(served.headers.get('content-type'), 'application/pdf')
    assert.equal(served.headers.get('x-content-type-options'), 'nosniff')
    assert.match(served.headers.get('content-security-policy') ?? '', /sandbox/)
    assert.match(served.headers.get('content-disposition') ?? '', /^inline; .*filename\*=UTF-8''Mietvertrag%20M%C3%BCller\.pdf/)
    assert.deepEqual(Buffer.from(await served.arrayBuffer()), PDF)

    const note = await send(s, 'POST', '/api/documents', { kind: 'notiz', date: '2025-06-01', unitId: unit.id, title: 'Absprache Fenster', text: '  Mieter meldet zugiges Fenster.  ' })
    assert.equal(note.status, 201, await note.clone().text())
    const noteDoc = await note.json() as StoredDocument
    assert.equal(noteDoc.text, 'Mieter meldet zugiges Fenster.')
    assert.equal(noteDoc.file, null)
    assert.equal(noteDoc.subjectLabel, 'Wohnung 1. OG')
    assert.equal(noteDoc.inTaxZip, false)
    assert.equal((await fetch(`${s.base}/api/documents/${noteDoc.id}/file`)).status, 404)

    assert.deepEqual((await list(s)).map((d) => d.id), [noteDoc.id, doc.id], 'neueste zuerst nach Datum')
    assert.deepEqual((await list(s, `?tenancy=${tenancy.id}`)).map((d) => d.id), [doc.id])
    assert.deepEqual((await list(s, `?unit=${unit.id}`)).map((d) => d.id).sort(), [doc.id, noteDoc.id].sort(), 'die Wohnung zeigt auch die Dokumente ihrer Mietverhältnisse')

    const changed = await send(s, 'PUT', `/api/documents/${doc.id}`, { title: 'Mietvertrag', inTaxZip: false, retainUntil: '2035-12-31' })
    assert.equal(changed.status, 200, await changed.clone().text())
    const after = await changed.json() as StoredDocument
    assert.equal(after.title, 'Mietvertrag')
    assert.equal(after.inTaxZip, false)
    assert.equal(after.retainUntil, '2035-12-31')
    assert.equal(after.retainRule, 'user')
    assert.equal(after.file, doc.file)

    // Weiche Aufbewahrung: Löschen fragt nach.
    const asked = await send(s, 'DELETE', `/api/documents/${doc.id}`)
    assert.equal(asked.status, 409)
    const askedBody = await asked.json() as { error: string, retained?: boolean }
    assert.equal(askedBody.retained, true)
    assert.match(askedBody.error, /bis 31\.12\.2035 aufbewahren/)
    assert.deepEqual(onDisk(s), [fileOf(doc)])
    assert.equal((await send(s, 'DELETE', `/api/documents/${doc.id}?confirm=1`)).status, 200)
    assert.deepEqual(onDisk(s), [])
    assert.deepEqual(inTrash(s), [fileOf(doc)])
    assert.equal((await send(s, 'DELETE', `/api/documents/${doc.id}`)).status, 404)
    assert.deepEqual((await list(s)).map((d) => d.id), [noteDoc.id])
  } finally {
    s.stop()
  }
})

test('Dokumente: Falsches wird abgelehnt, und nichts bleibt liegen', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await stock(s)
    const refused = async (res: Response, status: number, text: RegExp) => {
      assert.equal(res.status, status, await res.clone().text())
      assert.match(await errorFrom(res), text)
    }
    await refused(await upload(s, { kind: 'foto', date: '2025-01-01', tenancyId: tenancy.id }, [SVG, 'bild.svg', 'image/svg+xml']), 400, /SVG/)
    await refused(await upload(s, { kind: 'sonstiges', date: '2025-01-01', tenancyId: tenancy.id }, [PDF, 'x.html', 'text/html']), 400, /HTML/)
    await refused(await upload(s, { kind: 'rechnung', date: '2025-01-01', tenancyId: tenancy.id }, [PDF, 'r.pdf']), 400, /Art des Dokuments/)
    await refused(await upload(s, { kind: 'quatsch', date: '2025-01-01', tenancyId: tenancy.id }, [PDF, 'r.pdf']), 400, /Art des Dokuments/)
    await refused(await upload(s, { kind: 'notiz', date: '2025-01-01', tenancyId: tenancy.id, text: 'x' }, [PDF, 'r.pdf']), 400, /Notiz hat keine Datei/)
    await refused(await upload(s, { kind: 'mietvertrag', date: '2025-01-01', tenancyId: tenancy.id }), 400, /fehlt die Datei/)
    await refused(await upload(s, { kind: 'mietvertrag', date: '2025-02-30', tenancyId: tenancy.id }, [PDF, 'r.pdf']), 400, /Datum/)
    await refused(await upload(s, { kind: 'mietvertrag', date: '2025-01-01', tenancyId: tenancy.id, title: 'x'.repeat(201) }, [PDF, 'r.pdf']), 400, /Titel ist zu lang/)
    await refused(await upload(s, { kind: 'mietvertrag', date: '2025-01-01', tenancyId: 'gibt-es-nicht' }, [PDF, 'r.pdf']), 404, /Mietverhältnis gibt es nicht/)
    await refused(await send(s, 'POST', '/api/documents', { kind: 'notiz', date: '2025-01-01', tenancyId: tenancy.id, text: '   ' }), 400, /Notiz ist leer/)
    await refused(await send(s, 'POST', '/api/documents', { kind: 'notiz', date: '2025-01-01', tenancyId: tenancy.id, text: 'x'.repeat(4001) }), 400, /Notiz ist zu lang/)
    assert.deepEqual(onDisk(s), [])
    assert.deepEqual(await list(s), [])

    // Eine Notiz bleibt eine Notiz, eine Datei wird keine.
    const note = await post<StoredDocument>(s, '/api/documents', { kind: 'notiz', date: '2025-01-01', tenancyId: tenancy.id, text: 'Absprache' })
    await refused(await send(s, 'PUT', `/api/documents/${note.id}`, { kind: 'mietvertrag' }), 400, /Notiz bleibt eine Notiz/)
    await refused(await send(s, 'PUT', '/api/documents/gibt-es-nicht', { title: 'x' }), 404, /gibt es nicht/)
  } finally {
    s.stop()
  }
})

test('Dokumente: Eine Löschsperre verbietet Löschen und Ändern, nicht das Umhängen (11.3)', async () => {
  const s = await startServer()
  try {
    const { unit, tenancy } = await stock(s)
    const doc = await (await upload(s, { kind: 'sonstiges', date: '2025-01-01', tenancyId: tenancy.id }, [PDF, 'a.pdf'])).json() as StoredDocument
    // In 0.22 setzt nichts eine Sperre; der Test setzt sie an der Datei (wie später die Umsatzsteuer).
    await inDatabase(s, (db) => db.run(sql`UPDATE documents SET locked_until = '2099-12-31', lock_rule = 'ustg.invoice-retention-years' WHERE id = ${doc.id}`))
    const sentence = 'Dieses Dokument ist mindestens bis 31.12.2099 aufzubewahren (§ 14b Abs. 1 UStG). Gelöscht oder geändert wurde nichts.'
    for (const [method, body] of [['DELETE', undefined], ['PUT', { title: 'anders' }], ['PUT', { date: '2025-02-01' }], ['PUT', { kind: 'foto' }]] as const) {
      const res = await send(s, method, `/api/documents/${doc.id}${method === 'DELETE' ? '?confirm=1' : ''}`, body)
      assert.equal(res.status, 409, `${method} ${JSON.stringify(body)}`)
      assert.equal(await errorFrom(res), sentence)
    }
    const moved = await send(s, 'PUT', `/api/documents/${doc.id}`, { unitId: unit.id, tenancyId: null })
    assert.equal(moved.status, 200, await moved.clone().text())
    assert.equal((await moved.json() as StoredDocument).tenancyId, null)
    assert.deepEqual(onDisk(s), [fileOf(doc)])
  } finally {
    s.stop()
  }
})

test('Dokumente: Mit Mietverhältnis und Wohnung geht kein Dokument verloren; ein Objekt mit Dokumenten bleibt', async () => {
  const s = await startServer()
  try {
    const { unit, tenancy } = await stock(s)
    const doc = await (await upload(s, { kind: 'mietvertrag', date: '2021-02-15', tenancyId: tenancy.id }, [PDF, 'v.pdf'])).json() as StoredDocument
    const deps = await s.api<{ documents: number }>(`/api/units/${unit.id}/dependents`)
    assert.equal(deps.documents, 1)
    assert.equal((await send(s, 'DELETE', `/api/tenancies/${tenancy.id}`)).status, 200)
    const [kept] = await list(s)
    assert.equal(kept.tenancyId, null)
    assert.equal(kept.unitId, unit.id)
    assert.equal(kept.subjectLabel, doc.subjectLabel, 'der Bezug in Worten bleibt')
    assert.equal((await send(s, 'DELETE', `/api/units/${unit.id}`)).status, 200)
    const [still] = await list(s)
    assert.equal(still.unitId, null)
    assert.equal(still.propertyId, doc.propertyId)
    assert.deepEqual(onDisk(s), [fileOf(doc)])

    // Ein zweites Objekt, damit das erste nicht das letzte ist; das mit dem Dokument lässt sich nicht löschen.
    await post(s, '/api/properties', { name: 'Zweites Haus' })
    const refused = await send(s, 'DELETE', `/api/properties/${doc.propertyId}`)
    assert.equal(refused.status, 409)
    assert.match(await errorFrom(refused), /1 Dokument/)
  } finally {
    s.stop()
  }
})

test('Dokumente: kommen mit dem Backup und wieder zurück; ein fremder Eintrag wird abgelehnt', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await stock(s)
    const doc = await (await upload(s, { kind: 'mietvertrag', date: '2021-02-15', tenancyId: tenancy.id }, [PDF, 'Vertrag.pdf'])).json() as StoredDocument
    const backup = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
    const names = new AdmZip(backup).getEntries().map((e) => e.entryName)
    assert.ok(names.includes(`dokumente/${fileOf(doc)}`), names.join(', '))

    assert.equal((await send(s, 'DELETE', `/api/documents/${doc.id}`)).status, 200)
    assert.deepEqual(onDisk(s), [])
    const r = await restore(s, backup)
    assert.equal(r.status, 200, JSON.stringify(r.body))
    assert.deepEqual((await list(s)).map((d) => d.id), [doc.id])
    assert.deepEqual(onDisk(s), [fileOf(doc)])
    assert.deepEqual(Buffer.from(await (await fetch(`${s.base}/api/documents/${doc.id}/file`)).arrayBuffer()), PDF)

    for (const entry of ['dokumente/boese.exe', 'dokumente/unter/0123456789abcdef-a.pdf', 'dokumente/0123456789ABCDEF-a.pdf', 'dokumente/0123456789abcdef-a.svg']) {
      const bad = await restore(s, archive({ [entry]: PDF }))
      assert.equal(bad.status, 400, entry)
      assert.match(bad.body.error ?? '', /ungültigen Eintrag/, entry)
    }
    assert.deepEqual(onDisk(s), [fileOf(doc)])
  } finally {
    s.stop()
  }
})

test('Dokumente: kommen ins Steuer-ZIP, außer der Haken ist aus (11.5)', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await stock(s)
    await upload(s, { kind: 'mietvertrag', date: '2021-02-15', tenancyId: tenancy.id, title: 'Mietvertrag' }, [PDF, 'v.pdf'])
    await upload(s, { kind: 'versicherung', date: '2025-01-10', tenancyId: tenancy.id, title: 'Police', inTaxZip: 'true' }, [PDF, 'p.pdf'])
    await upload(s, { kind: 'foto', date: '2025-01-10', tenancyId: tenancy.id, title: 'Foto' }, [PDF, 'f.pdf'])
    const zip = new AdmZip(Buffer.from(await (await fetch(`${s.base}/api/receipts/tax/2025`)).arrayBuffer()))
    const names = zip.getEntries().map((e) => e.entryName)
    assert.ok(names.some((n) => /^00 Dauerunterlagen\/2021-02-15 Mietvertrag - 1\. OG \S+ \[\d{4}\]\.pdf$/.test(n)), names.join(', '))
    assert.ok(names.some((n) => /^00 Dauerunterlagen\/2025-01-10 Versicherung - 1\. OG \S+ - Police \[\d{4}\]\.pdf$/.test(n)), names.join(', '))
    assert.ok(!names.some((n) => n.includes('Foto')), names.join(', '))
    const csv = zip.getEntry('Dokumente.csv')?.getData().toString('utf8') ?? assert.fail('Dokumente.csv fehlt')
    assert.match(csv, /^\uFEFFNummer;Art;Datum;Titel;Bezug;Dauerunterlage;Dateiname\r\n\d{4};Mietvertrag;15\.02\.2021;Mietvertrag;Mietverhältnis Wohnung 1\. OG, ab 01\.03\.2021;ja;/)
    // Der Bezug in Worten bleibt ohne Mieternamen; der Name der Datei nennt ihn (Entwurf 7.2).
    for (const line of csv.split('\r\n')) assert.doesNotMatch(line.split(';')[4] ?? '', /Mustermann/, 'Bezug ohne Mieternamen')
    const without = new AdmZip(Buffer.from(await (await fetch(`${s.base}/api/receipts/tax/2025?documents=0`)).arrayBuffer()))
    assert.ok(!without.getEntries().some((e) => e.entryName.startsWith('00 Dauerunterlagen/') || e.entryName === 'Dokumente.csv'))
  } finally {
    s.stop()
  }
})

const lock = (s: Server, id: string) =>
  inDatabase(s, (db) => db.run(sql`UPDATE documents SET locked_until = '2099-12-31', lock_rule = 'ustg.invoice-retention-years' WHERE id = ${id}`))

test('Dokumente: Der Rücksprung entfernt kein gesperrtes Dokument, auch nicht mit seiner Wohnung (11.3)', async () => {
  const s = await startServer()
  try {
    const unit = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 50, participates: true })
    const [unitEntry] = await journalOf(s, '?limit=1')
    const doc = await (await upload(s, { kind: 'sonstiges', date: '2025-01-01', unitId: unit.id, title: 'Rechnung' }, [PDF, 'r.pdf'])).json() as StoredDocument
    await lock(s, doc.id)
    const preview = await previewOf(s, unitEntry.id)
    assert.ok(preview.notes.includes('Ein Dokument in der Aufbewahrungsfrist bleibt erhalten.'), preview.notes.join(' | '))
    await revert(s, unitEntry.id)
    assert.equal((await s.api<Unit[]>('/api/units')).length, 0, 'die Wohnung ist zurückgenommen')
    const [kept] = await list(s)
    assert.equal(kept?.id, doc.id)
    assert.equal(kept.unitId, null)
    assert.equal(kept.propertyId, doc.propertyId)
    assert.equal(kept.subjectLabel, 'Wohnung EG')
    assert.equal(kept.lockedUntil, '2099-12-31')
    assert.deepEqual(onDisk(s), [fileOf(doc)])
  } finally {
    s.stop()
  }
})

test('Dokumente: Ein eingespieltes Backup nimmt kein gesperrtes Dokument mit (11.3)', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await stock(s)
    const backup = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
    const doc = await (await upload(s, { kind: 'sonstiges', date: '2025-01-01', tenancyId: tenancy.id, title: 'Rechnung' }, [PDF, 'r.pdf'])).json() as StoredDocument
    assert.equal((await upload(s, { kind: 'foto', date: '2025-01-01', tenancyId: tenancy.id, title: 'Foto' }, [PDF, 'f.pdf'])).status, 201)
    await lock(s, doc.id)
    const r = await restore(s, backup)
    assert.equal(r.status, 200, JSON.stringify(r.body))
    assert.ok(JSON.stringify(r.body).includes('Ein Dokument in der Aufbewahrungsfrist bleibt erhalten.'), JSON.stringify(r.body))
    assert.deepEqual((await list(s)).map((d) => d.id), [doc.id], 'das ungesperrte geht mit dem Stand, das gesperrte bleibt')
    assert.ok(onDisk(s).includes(fileOf(doc)))
  } finally {
    s.stop()
  }
})

// Einspielen eines Stands, der dieselbe Zeile ohne Sperre hat (Durchsicht M1): Die Sperre und die geschützten Spalten
// kommen aus dem bisherigen Stand, sonst ließe sich ein gesperrtes Dokument über ein älteres Backup löschen.
test('Dokumente: Ein Backup mit derselben Zeile ohne Sperre hebt die Sperre nicht auf (11.3)', async () => {
  const s = await startServer()
  try {
    const doc = await (await upload(s, { kind: 'sonstiges', date: '2025-01-01', title: 'Rechnung' }, [PDF, 'r.pdf'])).json() as StoredDocument
    const backup = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
    await lock(s, doc.id)
    const r = await restore(s, backup)
    assert.equal(r.status, 200, JSON.stringify(r.body))
    const del = await send(s, 'DELETE', `/api/documents/${doc.id}?confirm=1`)
    assert.equal(del.status, 409, 'die Sperre muss das Einspielen überstehen')
    const [kept] = await list(s)
    assert.equal(kept?.lockedUntil, '2099-12-31')
    assert.deepEqual(onDisk(s), [fileOf(doc)])
  } finally {
    s.stop()
  }
})

test('Dokumente: Eine Vorversion von vor der Sperre hebt sie nicht auf (11.3)', async () => {
  const s = await startServer()
  try {
    const doc = await (await upload(s, { kind: 'sonstiges', date: '2025-01-01', title: 'Rechnung' }, [PDF, 'r.pdf'])).json() as StoredDocument
    const name = priorVersionName(new Date(Date.now() - 24 * 60 * 60 * 1000))
    fs.mkdirSync(path.join(s.dataDir, PRIOR_DIR), { recursive: true })
    const target = path.join(s.dataDir, PRIOR_DIR, name)
    await inDatabase(s, (db) => db.run(sql.raw(`VACUUM INTO '${target.replaceAll("'", "''")}'`)))
    await lock(s, doc.id)
    await restoreSnapshot(s, name)
    const del = await send(s, 'DELETE', `/api/documents/${doc.id}?confirm=1`)
    assert.equal(del.status, 409, 'die Sperre muss die Vorversion überstehen')
    assert.equal((await list(s))[0]?.lockedUntil, '2099-12-31')
  } finally {
    s.stop()
  }
})

// Durchsicht P1: Der Rücksprung über ein Objekt, das erst danach ein gesperrtes Dokument bekam.
test('Dokumente: Der Rücksprung über ein eingefügtes Objekt lässt dessen gesperrtes Dokument stehen (11.3)', async () => {
  const s = await startServer()
  try {
    const p = await post<{ id: string }>(s, '/api/properties', { name: 'Neu' })
    const [entry] = await journalOf(s, '?limit=1')
    const doc = await (await upload(s, { kind: 'sonstiges', date: '2025-01-01', title: 'Rechnung' }, [PDF, 'r.pdf'], `?property=${p.id}`)).json() as StoredDocument
    assert.equal(doc.propertyId, p.id)
    await lock(s, doc.id)
    const preview = await previewOf(s, entry.id)
    assert.deepEqual(preview.refusals, [])
    assert.ok(preview.notes.includes('Ein Dokument in der Aufbewahrungsfrist bleibt erhalten.'), preview.notes.join(' | '))
    await revert(s, entry.id)
    const [kept, ...rest] = await list(s)
    assert.deepEqual(rest, [])
    assert.equal(kept?.id, doc.id)
    assert.equal(kept.lockedUntil, '2099-12-31')
    assert.equal(kept.propertyId, null, 'das Objekt ist zurückgenommen, der Bezug in Worten bleibt')
    assert.deepEqual(onDisk(s), [fileOf(doc)])
  } finally {
    s.stop()
  }
})

// Durchsicht S2: Ins Steuer-ZIP nehmen ändert das Dokument nicht; die Sperre schützt den Haken deshalb nicht, und der
// Rücksprung nimmt ihn zurück, ohne „bleibt erhalten“ zu melden.
test('Dokumente: Der Haken „Steuer-ZIP“ lässt sich auch unter Sperre setzen und zurücknehmen', async () => {
  const s = await startServer()
  try {
    const doc = await (await upload(s, { kind: 'sonstiges', date: '2025-01-01', title: 'Rechnung', inTaxZip: 'false' }, [PDF, 'r.pdf'])).json() as StoredDocument
    await lock(s, doc.id)
    const put = await send(s, 'PUT', `/api/documents/${doc.id}`, { inTaxZip: true })
    assert.equal(put.status, 200, await put.clone().text())
    assert.equal((await list(s))[0]?.inTaxZip, true)
    const [entry] = await journalOf(s, '?limit=1')
    const preview = await previewOf(s, entry.id)
    assert.ok(!preview.notes.some((n) => n.includes('Aufbewahrungsfrist')), preview.notes.join(' | '))
    await revert(s, entry.id)
    const [after] = await list(s)
    assert.equal(after?.inTaxZip, false)
    assert.equal(after.lockedUntil, '2099-12-31')
  } finally {
    s.stop()
  }
})

// Durchsicht P4: Objektgrenzen. Ein Dokument gehört zu genau einem Objekt; eine Anfrage aus einem anderen ändert nichts.
test('Dokumente: Objektgrenzen beim Ablegen, Ändern und Löschen; die Wohnung nimmt ihre Dokumente mit', async () => {
  const s = await startServer()
  try {
    const b = await post<{ id: string }>(s, '/api/properties', { name: 'B' })
    const unitB = await post<Unit>(s, '/api/units', { propertyId: b.id, name: 'B-EG', areaM2: 50, participates: true })
    const cross = await upload(s, { kind: 'foto', date: '2025-01-01', unitId: unitB.id }, [PDF, 'a.pdf'], '?property=objekt-1')
    assert.equal(cross.status, 409)
    assert.equal(await errorFrom(cross), 'Diese Wohnung gehört zu einem anderen Objekt. Geändert wurde nichts.')
    const doc = await (await upload(s, { kind: 'foto', date: '2025-01-01', unitId: unitB.id }, [PDF, 'a.pdf'], `?property=${b.id}`)).json() as StoredDocument
    assert.equal(doc.propertyId, b.id)
    assert.equal((await send(s, 'PUT', `/api/documents/${doc.id}?property=objekt-1`, { title: 'x' })).status, 409)
    assert.equal((await send(s, 'DELETE', `/api/documents/${doc.id}?property=objekt-1&confirm=1`)).status, 409)
    assert.deepEqual(onDisk(s), [fileOf(doc)])
    await lock(s, doc.id)
    const moved = await send(s, 'PUT', `/api/units/${unitB.id}?property=${b.id}`, { propertyId: 'objekt-1' })
    assert.equal(moved.status, 200, await moved.clone().text())
    const [inA, ...rest] = await list(s, '?property=objekt-1')
    assert.deepEqual(rest, [])
    assert.deepEqual([inA?.id, inA?.propertyId, inA?.unitId, inA?.lockedUntil], [doc.id, 'objekt-1', unitB.id, '2099-12-31'])
    assert.deepEqual(await list(s, `?property=${b.id}`), [])
    const note = await send(s, 'POST', '/api/documents', { kind: 'notiz', date: '2025-01-01', text: 'x' })
    assert.equal(note.status, 400, 'ohne Objekt bei zwei Objekten')
    assert.match(await errorFrom(note), /Welches Objekt ist gemeint/)
  } finally {
    s.stop()
  }
})

// Durchsicht S5 (Entwurf 12.2): Ändern mit dem Stand, den das Fenster gesehen hat. Ein inzwischen geändertes Dokument
// lehnt der Server mit `stale` ab; ein Rumpf, der genau den geltenden Stand herstellt, ist Erfolg.
test('Dokumente: Ändern mit dem gesehenen Stand, ein inzwischen geändertes wird nicht überschrieben (12.2)', async () => {
  const s = await startServer()
  try {
    assert.equal((await upload(s, { kind: 'versicherung', date: '2025-01-10', title: 'Police' }, [PDF, 'p.pdf'])).status, 201)
    const [seen] = await list(s)
    if (!seen) assert.fail('kein Dokument')
    const first = await send(s, 'PUT', `/api/documents/${seen.id}`, { title: 'Police 2025', retainUntil: '2030-12-31', ifUnchanged: seen })
    assert.equal(first.status, 200, await first.clone().text())
    const stale = await send(s, 'PUT', `/api/documents/${seen.id}`, { title: 'Anders', ifUnchanged: seen })
    assert.equal(stale.status, 409)
    const body = await stale.json() as { error: string, stale?: boolean, current?: StoredDocument }
    assert.equal(body.stale, true)
    assert.equal(body.current?.title, 'Police 2025')
    assert.match(body.error, /^Das Dokument wurde inzwischen geändert\./)
    assert.equal((await list(s))[0]?.title, 'Police 2025')
    const again = await send(s, 'PUT', `/api/documents/${seen.id}`, { title: 'Police 2025', retainUntil: '2030-12-31', ifUnchanged: seen })
    assert.equal(again.status, 200, 'derselbe Stand noch einmal ist Erfolg')
    const fresh = (await list(s))[0] ?? assert.fail('kein Dokument')
    assert.equal((await send(s, 'PUT', `/api/documents/${seen.id}`, { kind: 'schreiben', ifUnchanged: fresh })).status, 200, 'der Stand aus der Liste gilt als gesehen')
  } finally {
    s.stop()
  }
})

test('Dokumente: Ohne Datei sagt der Server, sie auszuwählen (kein Ziehen)', async () => {
  const s = await startServer()
  try {
    const res = await send(s, 'POST', '/api/documents', { kind: 'mietvertrag', date: '2025-01-01' })
    assert.equal(res.status, 400)
    assert.equal(await errorFrom(res), 'Es fehlt die Datei. Bitte wählen Sie sie über „Datei“ aus.')
  } finally {
    s.stop()
  }
})

// Gegenprüfung S-A: Lässt sich der eingespielte Stand nicht gleich öffnen, öffnet ihn erst der nächste Start. Die
// gesperrten Zeilen des bisherigen Stands liegen bis dahin als Datei im Datenordner und werden dann übernommen.
test('Dokumente: Scheitert das Öffnen nach dem Einspielen, übernimmt der nächste Start die Sperre', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-'))
  const first = await startServerIn(dataDir, { NKA_TEST_FAIL_REOPEN_AFTER_RESTORE: '1' })
  let doc: StoredDocument
  try {
    doc = await (await upload(first, { kind: 'sonstiges', date: '2025-01-01', title: 'Rechnung' }, [PDF, 'r.pdf'])).json() as StoredDocument
    const zip = Buffer.from(await (await fetch(`${first.base}/api/backup`)).arrayBuffer())
    await lock(first, doc.id)
    await restore(first, zip)
  } finally {
    const gone = new Promise((resolve) => first.child.once('exit', resolve))
    first.child.kill()
    await gone
  }
  const second = await startServerIn(dataDir)
  try {
    assert.equal((await list(second))[0]?.lockedUntil, '2099-12-31', 'die Sperre muss den Neustart überstehen')
    assert.equal((await send(second, 'DELETE', `/api/documents/${doc.id}?confirm=1`)).status, 409)
    assert.equal(fs.existsSync(path.join(dataDir, 'gesperrt-vor-restore.json')), false, 'die Datei ist danach weg')
  } finally {
    second.stop()
  }
})

test('Dokumente: Ein Backup ohne das Gerät lässt das gesperrte Dokument ohne Verweis auf Gerät und Arbeit (#801)', async () => {
  const s = await startServer()
  try {
    const unit = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 50, participates: true })
    const backup = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
    const alarm = await post<{ id: string }>(s, '/api/equipment', { unitId: unit.id, kind: 'smokeAlarm', quantity: 1 })
    const work = await post<{ id: string }>(s, '/api/works', { equipmentId: alarm.id, kind: 'repair', doneOn: '2025-01-01' })
    const doc = await (await upload(s, { kind: 'sonstiges', date: '2025-01-01', workId: work.id, title: 'Rechnung' }, [PDF, 'r.pdf'])).json() as StoredDocument
    assert.equal(doc.equipmentId, alarm.id)
    await lock(s, doc.id)
    const r = await restore(s, backup)
    assert.equal(r.status, 200, JSON.stringify(r.body))
    const [kept] = await list(s)
    assert.equal(kept?.id, doc.id)
    assert.equal(kept.equipmentId, null, 'das Gerät gibt es im eingespielten Stand nicht')
    assert.equal(kept.workId, null, 'die Arbeit gibt es im eingespielten Stand nicht')
    assert.equal(kept.unitId, unit.id)
  } finally {
    s.stop()
  }
})

// Belegnummer (#802, Entwurf 7.1, 14.5): fortlaufend je Installation, für Dokumente und Belege gemeinsam; eine gelöschte
// oder zurückgenommene Nummer wird nicht neu vergeben. Ein Beleg bekommt seine Nummer erst mit der ersten Position.
test('Belegnummer: fortlaufend beim Ablegen, nie zweimal vergeben, Belege erst mit der Position', async () => {
  const s = await startServer()
  try {
    const first = await (await upload(s, { kind: 'mietvertrag', date: '2021-02-15', title: 'Vertrag' }, [PDF, 'v.pdf'])).json() as StoredDocument
    const second = await (await upload(s, { kind: 'foto', date: '2025-06-01', title: 'Foto' }, [PDF, 'f.pdf'])).json() as StoredDocument
    assert.deepEqual([first.serial, second.serial], [1, 2])
    assert.deepEqual([first.permanent, second.permanent], [true, false], 'gilt dauerhaft nach der Art (Entwurf 6)')

    assert.equal((await send(s, 'DELETE', `/api/documents/${second.id}`)).status, 200)
    const third = await (await upload(s, { kind: 'sonstiges', date: '2025-06-02', title: 'Drittes' }, [PDF, 'd.pdf'])).json() as StoredDocument
    assert.equal(third.serial, 3, 'die gelöschte Nummer 2 bleibt frei')

    // Rückgängig nimmt das Dokument mit seiner Nummer zurück; der Zähler läuft nicht zurück.
    const [entry] = await journalOf(s, '?limit=1')
    await revert(s, entry?.id ?? assert.fail('kein Eintrag im Verlauf'))
    const fourth = await (await upload(s, { kind: 'sonstiges', date: '2025-06-03', title: 'Viertes' }, [PDF, 'e.pdf'])).json() as StoredDocument
    assert.equal(fourth.serial, 4)

    const file = await uploadBelegFile(s, '%PDF-1.4\n%Beleg\n', 'beleg.pdf')
    const serialOf = async () => (await s.api<{ file: string, serial: number | null }[]>('/api/uploads')).find((u) => u.file === file)?.serial
    assert.equal(await serialOf(), null, 'im Posteingang ohne Nummer')
    await post(s, '/api/costItems', { period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 10000, key: 'area', invoiceFile: file })
    assert.equal(await serialOf(), 5, 'mit der ersten Position')
    await post(s, '/api/costItems', { period: '2025-01', category: 'Versicherung', description: 'Zweite', amountCents: 100, key: 'area', invoiceFile: file })
    assert.equal(await serialOf(), 5, 'die zweite Position ändert die Nummer nicht')
  } finally {
    s.stop()
  }
})

// Unterlagen PR 2 (#802, Entwurf 6): „Gilt dauerhaft“ mit optionalem Ende nimmt die Route an; ohne Angabe nach der Art.
test('Gilt dauerhaft: vorbelegt nach Art, einstellbar beim Ablegen und Ändern, „gilt bis“ nur dauerhaft und nicht vor dem Datum', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await stock(s)
    const plain = await (await upload(s, { kind: 'foto', date: '2025-01-10' }, [PDF, 'foto.pdf'])).json() as StoredDocument
    assert.deepEqual([plain.permanent, plain.validUntil], [false, null], 'ein Foto gilt ohne Angabe nicht dauerhaft')
    const contract = await (await upload(s, { kind: 'mietvertrag', date: '2021-02-15', tenancyId: tenancy.id }, [PDF, 'v.pdf'])).json() as StoredDocument
    assert.equal(contract.permanent, true, 'ein Mietvertrag gilt ohne Angabe dauerhaft')

    const res = await upload(s, { kind: 'sonstiges', date: '2022-05-01', permanent: 'true', validUntil: '2032-05-01' }, [PDF, 'ausweis.pdf'])
    assert.equal(res.status, 201, await res.clone().text())
    const chosen = await res.json() as StoredDocument
    assert.deepEqual([chosen.permanent, chosen.validUntil], [true, '2032-05-01'])
    const off = await (await upload(s, { kind: 'versicherung', date: '2022-05-01', permanent: 'false' }, [PDF, 'police.pdf'])).json() as StoredDocument
    assert.equal(off.permanent, false, 'die eigene Wahl geht der Art vor')

    const refused = async (fields: Record<string, string>, pattern: RegExp) => {
      const r = await upload(s, { kind: 'sonstiges', date: '2022-05-01', ...fields }, [PDF, 'x.pdf'])
      assert.equal(r.status, 400)
      assert.match((await r.json() as { error: string }).error, pattern)
    }
    await refused({ permanent: 'false', validUntil: '2030-01-01' }, /„Gilt bis“ gibt es nur.*dauerhaft/)
    await refused({ permanent: 'true', validUntil: '2021-01-01' }, /vor dem Datum/)
    await refused({ permanent: 'true', validUntil: 'morgen' }, /kein Datum/)
    await refused({ permanent: 'vielleicht' }, /ja oder nein/)

    const changed = await s.api<StoredDocument>(`/api/documents/${chosen.id}`, { method: 'PUT', body: JSON.stringify({ validUntil: null }) })
    assert.deepEqual([changed.permanent, changed.validUntil], [true, null])
    const ended = await s.api<StoredDocument>(`/api/documents/${chosen.id}`, { method: 'PUT', body: JSON.stringify({ permanent: false }) })
    assert.deepEqual([ended.permanent, ended.validUntil], [false, null], 'nicht mehr dauerhaft nimmt das Ende mit')
    const again = await send(s, 'PUT', `/api/documents/${chosen.id}`, { validUntil: '2030-01-01' })
    assert.equal(again.status, 400, 'ein Ende ohne „gilt dauerhaft“ wird abgelehnt')
    const journal = await journalOf(s)
    assert.ok(journal.some((e) => e.description === 'Dokument geändert'), 'das Ändern steht im Verlauf')
  } finally {
    s.stop()
  }
})

// Ablegen in einen eigenen Ordner (Seite Unterlagen, Entwurf 5.3): `folderId` legt in genau diesen Ordner, auch ganz oben.
test('Ablegen in einen Ordner: der Ordner bestimmt den Platz, auch ein Ordner ohne Objekt', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await stock(s)
    const folder = await (await send(s, 'POST', '/api/document-folders', { name: 'Streit 2025', anchor: { tenancyId: tenancy.id } })).json() as { id: string }
    const res = await upload(s, { kind: 'sonstiges', date: '2025-02-01', tenancyId: tenancy.id, folderId: folder.id }, [PDF, 'brief.pdf'])
    assert.equal(res.status, 201, await res.clone().text())
    const doc = await res.json() as StoredDocument
    assert.deepEqual([doc.folderId, doc.tenancyId], [folder.id, tenancy.id])

    const top = await (await send(s, 'POST', '/api/document-folders', { name: 'Finanzierung', anchor: {} })).json() as { id: string }
    assert.equal((await send(s, 'POST', '/api/properties', { name: 'Zweites Haus', kind: 'mehrfamilienhaus', address: '' })).status, 201)
    const loan = await upload(s, { kind: 'darlehen', date: '2020-01-01', folderId: top.id }, [PDF, 'darlehen.pdf'])
    assert.equal(loan.status, 201, await loan.clone().text())
    const placed = await loan.json() as StoredDocument
    assert.deepEqual([placed.folderId, placed.propertyId], [top.id, null], 'ganz oben gehört es zu keinem Objekt')
    assert.equal((await upload(s, { kind: 'sonstiges', date: '2025-02-01', folderId: 'gibtsnicht' }, [PDF, 'x.pdf'])).status, 404)
  } finally {
    s.stop()
  }
})
