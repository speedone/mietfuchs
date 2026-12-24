// Belege aus Paperless-ngx in den Eingang holen (#1246), über die Routen und gegen das nachgebaute
// (scripts/fake-paperless.mjs), nie gegen ein fremdes.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import AdmZip from 'adm-zip'
import type { DocumentArchiveResult, DocumentArchiveView, UploadEntry } from '../../shared/types.ts'
import { FAKE_TOKEN, fakeDocument, startFakePaperless, type FakeDocument, type FakePaperless } from '../../scripts/fake-paperless.mjs'
import { errorFrom, jsonOf, postJson, putJson, startServerIn, uploadBelegFile, waitForExit, type Server } from '../testing/api.ts'
import { journalOf, revert } from '../testing/revert.ts'

type Connected = Extract<DocumentArchiveView, { connected: true }>
const viewOf = async (s: Server): Promise<Connected> => {
  const view = await s.api<DocumentArchiveView>('/api/document-archive')
  return view.connected ? view : assert.fail('nicht verbunden')
}
const finished = async (s: Server): Promise<DocumentArchiveResult> => {
  for (let i = 0; i < 200; i++) {
    const view = await viewOf(s)
    if (!view.running) return view.last ?? assert.fail('kein Ergebnis')
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  return assert.fail('der Lauf endet nicht')
}
const fetchNow = async (s: Server, body: object = {}): Promise<DocumentArchiveResult> => {
  const res = await postJson(s, '/api/document-archive/fetch', body)
  assert.equal(res.status, 202, await res.clone().text())
  return finished(s)
}
const inbox = (s: Server) => s.api<UploadEntry[]>('/api/uploads')
const waiting = async (s: Server, query = ''): Promise<number> => (await s.api<{ count: number }>(`/api/document-archive/waiting${query}`)).count
const connect = async (s: Server, fake: FakePaperless, choice: object = { tagId: 1, doneTagId: null, autoFetch: false }): Promise<void> => {
  assert.equal((await putJson(s, '/api/document-archive/connection', { url: fake.url, token: FAKE_TOKEN })).status, 200)
  const res = await putJson(s, '/api/document-archive', choice)
  assert.equal(res.status, 200, await res.clone().text())
}
async function withArchive(documents: FakeDocument[], fn: (s: Server, fake: FakePaperless) => Promise<void>, env: NodeJS.ProcessEnv = {}): Promise<void> {
  const fake = await startFakePaperless({ documents })
  const s = await startServerIn(fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-')), env)
  try {
    await fn(s, fake)
  } finally {
    s.stop()
    fake.stop()
  }
}
const three = () => [fakeDocument(1, 'Stadtwerke: Wasser/Abwasser'), fakeDocument(2, 'Müllabfuhr'), fakeDocument(3, 'Privat', { tags: [3] })]

test('Paperless: Zweimal abgeholt ergibt jeden Beleg einmal, mit Herkunft und im einzigen Objekt', () => withArchive(three(), async (s, fake) => {
  assert.deepEqual(await s.api('/api/document-archive'), { connected: false })
  await connect(s, fake)
  assert.equal(await waiting(s), 2)
  const first = await fetchNow(s)
  assert.deepEqual([first.taken, first.matched, first.refused, first.error, first.auto], [2, 0, [], null, false])
  const [property] = await s.api<{ id: string }[]>('/api/properties')
  const list = (await inbox(s)).sort((a, b) => a.originalName.localeCompare(b.originalName, 'de'))
  assert.deepEqual(list.map((u) => [u.originalName, u.mimeType, u.propertyId, u.year, u.assessment]), [
    ['Müllabfuhr.pdf', 'application/pdf', property.id, null, null], ['Stadtwerke: Wasser/Abwasser.pdf', 'application/pdf', property.id, null, null],
  ])
  assert.match(list[1].file, /^\d{13}_Stadtwerke__Wasser_Abwasser\.pdf$/)
  assert.deepEqual(list[0].archive, { title: 'Müllabfuhr', url: `${fake.url}/documents/2`, matched: false })
  assert.deepEqual(Buffer.from(await (await fetch(`${s.base}/uploads/${encodeURIComponent(list[0].file)}`)).arrayBuffer()), fake.state.documents[1].content)
  assert.equal(await waiting(s), 0)
  const second = await fetchNow(s)
  assert.deepEqual([second.taken, second.matched], [0, 0])
  assert.equal((await inbox(s)).length, 2)
  // Ein Eintrag im Verlauf, kein zweiter für den leeren Lauf
  assert.deepEqual((await journalOf(s)).map((g) => g.description), ['Belege aus Paperless-ngx geholt'])
}))

test('Paperless: Von Hand hochgeladen und dort markiert ergibt keinen zweiten Beleg', () => withArchive(three(), async (s, fake) => {
  const file = await uploadBelegFile(s, fake.state.documents[1].content, 'scan.pdf')
  await connect(s, fake)
  const result = await fetchNow(s)
  assert.deepEqual([result.taken, result.matched], [1, 1])
  const list = await inbox(s)
  assert.equal(list.length, 2)
  assert.deepEqual(list.find((u) => u.file === file)?.archive, { title: 'Müllabfuhr', url: `${fake.url}/documents/2`, matched: true })
  assert.equal(fs.readdirSync(path.join(s.dataDir, 'uploads')).length, 2, 'keine Datei ohne Zeile')
}))

test('Paperless: Gelöscht, zum Dokument gemacht oder zurückgenommen kommt nichts von selbst wieder; auf Wunsch schon', () => withArchive([...three(), fakeDocument(4, 'Mietvertrag')], async (s, fake) => {
  await connect(s, fake)
  await fetchNow(s)
  const fileOf = async (name: string) => (await inbox(s)).find((u) => u.originalName === name)?.file ?? assert.fail(name)
  const [property] = await s.api<{ id: string }[]>('/api/properties')
  const filed = await postJson(s, `/api/uploads/${encodeURIComponent(await fileOf('Mietvertrag.pdf'))}/as-document`, { propertyId: property.id, kind: 'mietvertrag', title: 'Mietvertrag', date: '2026-01-02' })
  assert.ok(filed.ok, await filed.text())
  assert.equal((await fetch(`${s.base}/api/uploads/${encodeURIComponent(await fileOf('Müllabfuhr.pdf'))}`, { method: 'DELETE' })).status, 200)
  assert.equal((await fetchNow(s)).taken, 0)
  assert.deepEqual((await inbox(s)).map((u) => u.originalName), ['Stadtwerke: Wasser/Abwasser.pdf'])
  // Paperless-ngx neu aufgesetzt: dieselbe Datei unter neuer Kennung ist dieselbe
  fake.state.documents.push({ ...fake.state.documents[1], id: 9, added: '2026-05-05T00:00:00Z' })
  assert.deepEqual([(await fetchNow(s)).taken, (await inbox(s)).length], [0, 1])
  // Der Rücksprung nimmt den Beleg zurück und wird nicht vom nächsten Lauf aufgehoben
  const group = (await journalOf(s)).find((g) => g.description.startsWith('Belege aus')) ?? assert.fail('kein Eintrag')
  await revert(s, group.id)
  assert.deepEqual([(await fetchNow(s)).taken, (await inbox(s)).length], [0, 0])
  // Ausdrücklich gewünscht kommen die gelöschten zurück
  assert.ok((await viewOf(s)).removed >= 3)
  assert.ok(await waiting(s, '?again=1') >= 3)
  await fetchNow(s, { again: true })
  assert.deepEqual((await inbox(s)).map((u) => u.originalName).sort(), ['Mietvertrag.pdf', 'Müllabfuhr.pdf', 'Stadtwerke: Wasser/Abwasser.pdf'])
  assert.equal((await viewOf(s)).removed, 0)
}))

test('Paperless: Es gelten die Prüfungen des Hochladens, Abgelehntes kommt nicht bei jedem Lauf wieder', () => {
  const camt = fs.readFileSync(new URL('./fixtures/camt/camt053-001.02.xml', import.meta.url))
  const xml = { mime_type: 'application/xml', original_file_name: 'x.xml' }
  return withArchive([
    fakeDocument(1, 'Kontoauszug', { ...xml, content: camt }),
    fakeDocument(2, 'Bild', { mime_type: 'image/svg+xml', original_file_name: 'b.svg', content: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>') }),
    fakeDocument(3, 'Fremdes XML', { ...xml, content: Buffer.from('<a/>') }),
    fakeDocument(4, 'E-Rechnung', { ...xml, content: fs.readFileSync(new URL('./fixtures/e-invoice/03.01a-INVOICE_ubl.xml', import.meta.url)) }),
    fakeDocument(5, 'Groß', { content: Buffer.alloc(25 * 1024 * 1024 + 1) }),
    fakeDocument(6, 'Leer', { content: Buffer.alloc(0) }),
  ], async (s, fake) => {
    await connect(s, fake)
    const result = await fetchNow(s)
    assert.equal(result.error, null)
    assert.deepEqual((await inbox(s)).map((u) => [u.originalName, u.mimeType]), [['E-Rechnung.xml', 'application/xml']])
    assert.deepEqual(result.refused.map((r) => r.title), ['Kontoauszug', 'Bild', 'Fremdes XML', 'Groß', 'Leer'])
    assert.match(result.refused[0].reason, /Das ist ein Kontoauszug/)
    assert.match(result.refused[3].reason, /größer als 25 MB/)
    assert.deepEqual(fs.readdirSync(path.join(s.dataDir, 'uploads')).length, 1)
    assert.deepEqual((await fetchNow(s)).refused, [])
  })
})

test('Paperless: „übernommen“ kommt an Geholtes und schon Vorhandenes, die anderen Schlagworte bleiben', () => withArchive([fakeDocument(1, 'a', { tags: [1, 3] }), fakeDocument(2, 'b', { user_can_change: false }), fakeDocument(3, 'c')], async (s, fake) => {
  await uploadBelegFile(s, fake.state.documents[2].content, 'c.pdf')
  await connect(s, fake)
  await fetchNow(s)
  assert.deepEqual(fake.state.documents.map((d) => d.tags), [[1, 3], [1], [1]], 'ohne Auswahl ändert Mietfuchs dort nichts')
  await connect(s, fake, { tagId: 1, doneTagId: 2, autoFetch: false })
  const result = await fetchNow(s)
  assert.deepEqual(fake.state.documents.map((d) => d.tags), [[1, 3, 2], [1], [1, 2]])
  assert.match(result.notes.join(), /An einem Dokument fehlt .* „übernommen“ zu setzen/)
  assert.equal(result.error, null)
}))

test('Paperless: Der Schlüssel steht nur in secrets.json und geht an keine andere Adresse', () => withArchive(three(), async (s, fake) => {
  await connect(s, fake)
  await fetchNow(s)
  const answers = await Promise.all(['/api/document-archive', '/api/document-archive/tags', '/api/settings', '/api/uploads', '/api/journal'].map(async (p) => (await fetch(`${s.base}${p}`)).text()))
  assert.ok(answers.every((a) => !a.includes(FAKE_TOKEN)))
  assert.equal((await viewOf(s)).keyHint, `…${FAKE_TOKEN.slice(-4)}`)
  const zip = new AdmZip(Buffer.from(await (await fetch(`${s.base}/api/backup?journal=1`)).arrayBuffer()))
  assert.ok(zip.getEntries().length > 1)
  for (const e of zip.getEntries()) assert.ok(!e.getData().includes(FAKE_TOKEN), e.entryName)
  assert.ok(fs.readFileSync(path.join(s.dataDir, 'secrets.json'), 'utf8').includes(FAKE_TOKEN))
  assert.ok(!s.output().includes(FAKE_TOKEN))

  const other = await startFakePaperless()
  try {
    const res = await putJson(s, '/api/document-archive/connection', { url: other.url })
    assert.equal(res.status, 400)
    assert.match(await errorFrom(res), /eigener Schlüssel/)
    assert.deepEqual(other.state.requests, [])
  } finally {
    other.stop()
  }
  // Dieselbe Adresse ohne neuen Schlüssel prüft nur, die Auswahl bleibt
  assert.equal((await putJson(s, '/api/document-archive/connection', { url: `${fake.url}/dashboard`, token: '' })).status, 200)
  assert.equal((await viewOf(s)).tagName, 'Mietfuchs')
  // Ein falscher Schlüssel ändert nichts
  const wrong = await putJson(s, '/api/document-archive/connection', { url: fake.url, token: 'falsch' })
  assert.equal(wrong.status, 502)
  assert.match(await errorFrom(wrong), /nimmt den Schlüssel nicht an/)
  assert.equal((await fetchNow(s)).error, null)
  assert.equal((await fetch(`${s.base}/api/document-archive/connection`, { method: 'DELETE' })).status, 200)
  assert.ok(!fs.readFileSync(path.join(s.dataDir, 'secrets.json'), 'utf8').includes(FAKE_TOKEN))
  assert.equal((await inbox(s))[0].archive?.url, null, 'die Herkunft bleibt, der Link nicht')
  assert.equal((await postJson(s, '/api/document-archive/fetch', {})).status, 409)
}))

test('Paperless: Ungültige Auswahl und ein verschwundenes Schlagwort sagen es', () => withArchive(three(), async (s, fake) => {
  assert.equal((await putJson(s, '/api/document-archive', { tagId: 1 })).status, 409)
  await connect(s, fake)
  for (const body of [{}, { tagId: '1 or 1' }, { tagId: 1, doneTagId: 1 }, { tagId: 1, doneTagId: 'x' }, { tagId: 77 }]) assert.equal((await putJson(s, '/api/document-archive', body)).status, 400, JSON.stringify(body))
  fake.state.tags = fake.state.tags.filter((t) => t.id !== 1)
  assert.match((await fetchNow(s)).error ?? '', /Das Schlagwort „Mietfuchs“ gibt es in Paperless-ngx nicht mehr/)
}))

test('Paperless: Fällt die Gegenstelle mitten im Lauf aus, bleibt das Geholte, der Rest kommt beim nächsten Mal', () => withArchive(three(), async (s, fake) => {
  await connect(s, fake)
  fake.state.answer = (req, res) => {
    if (!req.url?.includes('/documents/2/')) return false
    res.destroy()
    return true
  }
  const broken = await fetchNow(s)
  assert.equal(broken.taken, 1)
  assert.match(broken.error ?? '', /nicht erreichbar/)
  assert.equal((await inbox(s)).length, 1, 'Mietfuchs arbeitet weiter')
  fake.state.answer = null
  assert.deepEqual([(await fetchNow(s)).taken, (await inbox(s)).length], [1, 2])
}))

test('Paperless: Regelmäßig nur, wenn eingeschaltet, und auch nach einem Neustart ohne Gegenstelle', async () => {
  const env = { NKA_TEST_ARCHIVE_INTERVAL_MS: '100' }
  await withArchive(three(), async (s, fake) => {
    await connect(s, fake)
    await new Promise((resolve) => setTimeout(resolve, 400))
    assert.equal((await inbox(s)).length, 0)
    await connect(s, fake, { tagId: 1, doneTagId: null, autoFetch: true })
    for (let i = 0; i < 100 && (await inbox(s)).length < 2; i++) await new Promise((resolve) => setTimeout(resolve, 50))
    assert.equal((await inbox(s)).length, 2)
    assert.deepEqual((await journalOf(s)).map((g) => g.description), ['Belege aus Paperless-ngx geholt (automatisch)'])
    fake.stop()
    for (let i = 0; i < 100 && !(await viewOf(s)).last?.error; i++) await new Promise((resolve) => setTimeout(resolve, 50))
    assert.match((await viewOf(s)).last?.error ?? '', /nicht erreichbar/)
    assert.equal((await fetch(`${s.base}/api/settings`)).status, 200)
  }, env)
})

test('Paperless: Eine Vorversion vergisst nicht, was seither geholt und gelöscht wurde', () => withArchive(three(), async (s, fake) => {
  assert.ok((await postJson(s, '/api/units', { name: 'EG', areaM2: 50, participates: true })).ok)
  // Ein Neustart legt die Vorversion an; `stop()` räumte den Ordner weg
  s.child.kill()
  await waitForExit(s.child)
  const again = await startServerIn(s.dataDir)
  try {
    const name = fs.readdirSync(path.join(s.dataDir, 'vorversionen')).find((n) => n.endsWith('.sqlite')) ?? assert.fail('keine Vorversion')
    await connect(again, fake)
    assert.equal((await fetchNow(again)).taken, 2)
    for (const u of await inbox(again)) await fetch(`${again.base}/api/uploads/${encodeURIComponent(u.file)}`, { method: 'DELETE' })
    const route = `/api/prior-versions/${encodeURIComponent(name)}/restore`
    const { token } = await jsonOf<{ token: string }>(await postJson(again, `${route}/preview`, {}))
    const res = await postJson(again, route, { token })
    assert.equal(res.status, 200, await res.clone().text())
    assert.deepEqual([(await fetchNow(again)).taken, (await inbox(again)).length], [0, 0])
  } finally {
    again.stop()
  }
}))

test('Paperless: Mit mehreren Objekten liegt der Beleg ohne Zuordnung im Eingang', () => withArchive(three(), async (s, fake) => {
  assert.ok((await postJson(s, '/api/properties', { name: 'Zweites Haus', address: '' })).ok)
  await connect(s, fake)
  await fetchNow(s)
  assert.deepEqual((await jsonOf<UploadEntry[]>(await fetch(`${s.base}/api/uploads`))).map((u) => u.propertyId), [null, null])
}))
