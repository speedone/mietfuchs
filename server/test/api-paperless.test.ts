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
import { errorFrom, jsonOf, postJson, putJson, restore, startServerIn, uploadBelegFile, waitForExit, type Server } from '../testing/api.ts'
import { bearer, createKey } from '../testing/apiV1.ts'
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

// #1247: Beide Wege teilen sich den Eingang. Was der Scanner schon geschickt hat, holt der Lauf nicht noch einmal, und umgekehrt
test('Paperless: Derselbe Beleg über einen Zugang für andere Programme kommt nur einmal an, in beiden Reihenfolgen', () => withArchive(three(), async (s, fake) => {
  const { key } = await createKey(s, { name: 'Scanner', permissions: ['addReceipts'] })
  const send = async (index: number, sendingId: string): Promise<[number, string | undefined]> => {
    const fd = new FormData()
    fd.append('sendingId', sendingId)
    fd.append('file', new Blob([new Uint8Array(fake.state.documents[index].content)]), 'scan.pdf')
    const res = await fetch(`${s.base}/api/v1/receipts`, { method: 'POST', headers: bearer(key), body: fd })
    return [res.status, (await res.json() as { reason?: string }).reason]
  }
  assert.deepEqual(await send(0, 'a'), [201, undefined])
  await connect(s, fake)
  const result = await fetchNow(s)
  assert.deepEqual([result.taken, result.matched], [1, 1])
  assert.deepEqual(await send(1, 'b'), [409, 'duplicateFile'])
  assert.deepEqual(await send(0, 'a'), [201, undefined], 'die Wiederholung bleibt eine Wiederholung')
  assert.deepEqual((await inbox(s)).map((u) => u.originalName).sort(), ['Müllabfuhr.pdf', 'scan.pdf'])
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
    // Die Karte nennt sie weiter, solange sie das Schlagwort tragen (Durchsicht S2)
    assert.deepEqual((await viewOf(s)).refused, result.refused)
    fake.state.documents = fake.state.documents.filter((d) => d.title === 'Leer' || d.title === 'E-Rechnung')
    fake.state.documents[1].tags = [3]
    await fetchNow(s)
    assert.deepEqual((await viewOf(s)).refused, [])
    // Schlagwort weggenommen und wieder gegeben: ein neuer Versuch
    Object.assign(fake.state.documents[1], { tags: [1], content: fakeDocument(6, 'Jetzt voll').content, original_file_name: 'leer.pdf', mime_type: 'application/pdf' })
    assert.equal((await fetchNow(s)).taken, 1)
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
  assert.match((await fetchNow(s)).error ?? '', /Das Schlagwort „Mietfuchs“ gibt es in Paperless-ngx nicht mehr, oder .* darf es nicht sehen/)
}))

test('Paperless: Fällt die Gegenstelle mitten im Lauf aus, bleibt das Geholte, der Rest kommt beim nächsten Mal', () => withArchive(three(), async (s, fake) => {
  await connect(s, fake)
  let gone = false
  fake.state.answer = (req, res) => {
    if (!gone && !req.url?.includes('/documents/2/')) return false
    gone = true
    res.destroy()
    return true
  }
  const broken = await fetchNow(s)
  assert.equal(broken.taken, 1, 'nur das erste')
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

const fails = (fake: FakePaperless, ids: number[], how: (res: Parameters<NonNullable<FakePaperless['state']['answer']>>[1]) => void = (res) => void res.writeHead(500).end()) => {
  fake.state.answer = (req, res) => {
    const id = Number(/\/documents\/(\d+)\/download/.exec(req.url ?? '')?.[1])
    if (!ids.includes(id)) return false
    how(res)
    return true
  }
}
const many = (n: number) => Array.from({ length: n }, (_, i) => fakeDocument(i + 1, `Beleg ${i + 1}`))

// Durchsicht S1
test('Paperless: Ein Dokument, das sich nicht laden lässt, hält die übrigen nicht auf und wird genannt', () => withArchive(many(5), async (s, fake) => {
  await connect(s, fake)
  for (const how of [undefined, (res: { destroy: () => void }) => { res.destroy() }]) {
    fails(fake, [2], how)
    const result = await fetchNow(s)
    assert.equal(result.error, null)
    assert.match(result.notes.join(), /„Beleg 2“ ließ sich nicht laden.*beim nächsten Holen/)
    assert.equal((await inbox(s)).length, 4)
  }
  fake.state.answer = null
  assert.deepEqual([(await fetchNow(s)).taken, (await inbox(s)).length], [1, 5])
}))

// Nachprüfung, Soll 1: Das löst sich in einem Lauf, ohne Gedächtnis über einen Neustart hinweg
test('Paperless: Dauerhaft kaputte Dokumente am Anfang sperren weder die übrigen noch „übernommen“', () => withArchive(many(6), async (s, fake) => {
  await connect(s, fake, { tagId: 1, doneTagId: 2, autoFetch: false })
  for (const how of [undefined, (res: { destroy: () => void }) => { res.destroy() }]) {
    fails(fake, [1, 2, 3], how)
    const result = await fetchNow(s)
    assert.equal(result.error, null)
    assert.match(result.notes.join(), /„Beleg 1“, „Beleg 2“ und „Beleg 3“ ließen sich nicht laden/)
    assert.equal((await inbox(s)).length, 3)
    assert.deepEqual(fake.state.documents.map((d) => d.tags.includes(2)), [false, false, false, true, true, true])
  }
}))

test('Paperless: Lässt sich gar nichts laden, hört der Lauf bald auf und markiert trotzdem, was schon da ist', () => withArchive([fakeDocument(20, 'Da')], async (s, fake) => {
  await connect(s, fake)
  await fetchNow(s)
  await connect(s, fake, { tagId: 1, doneTagId: 2, autoFetch: false })
  fake.state.documents.push(...many(12))
  fails(fake, [...many(12).map((d) => d.id), 20])
  fake.state.requests.length = 0
  const result = await fetchNow(s)
  assert.match(result.error ?? '', /Drei Dokumente hintereinander/)
  assert.equal(fake.state.requests.filter((r) => r.url.includes('/download/')).length, 4, 'drei und eine Probe')
  assert.ok(fake.state.documents.find((d) => d.id === 20)?.tags.includes(2))
}))

// Nachprüfung, Soll 2
test('Paperless: Fehlt dort die Datei, steht das Dokument da; ist es inzwischen weg, nicht', () => withArchive(many(3), async (s, fake) => {
  await connect(s, fake)
  fails(fake, [2, 3], (res) => {
    fake.state.documents = fake.state.documents.filter((d) => d.id !== 3)
    res.writeHead(404, { 'Content-Type': 'application/json' }).end('{"detail":"Not found."}')
  })
  const result = await fetchNow(s)
  assert.deepEqual([result.taken, result.error], [1, null])
  assert.deepEqual(result.notes, ['Zu „Beleg 2“ fehlt in Paperless-ngx die Datei. Holen lässt sich das erst, wenn sie dort wieder da ist.'])
}))

// Nachprüfung, K1
test('Paperless: Selbst abgebrochen ist ein Hinweis und kein Fehler', () => withArchive(many(2), async (s, fake) => {
  await connect(s, fake)
  const arrived = new Promise<void>((resolve) => { fails(fake, [2], () => { resolve() }) })
  await postJson(s, '/api/document-archive/fetch', {})
  await arrived
  await fetch(`${s.base}/api/document-archive/fetch`, { method: 'DELETE' })
  const result = await finished(s)
  assert.deepEqual([result.error, result.cancelled, result.taken], [null, true, 1])
  assert.deepEqual(result.notes, ['Das Abholen wurde abgebrochen. Schon geholte Belege liegen im Eingang.'])
}))

// Nachprüfung, K3
test('Paperless: Nach dem Wechsel des Schlagworts steht nichts Abgelehntes des alten da', () => withArchive([fakeDocument(1, 'Leer', { content: Buffer.alloc(0) })], async (s, fake) => {
  await connect(s, fake)
  await fetchNow(s)
  assert.equal((await viewOf(s)).refused.length, 1)
  assert.equal((await putJson(s, '/api/document-archive', { tagId: 3, doneTagId: null, autoFetch: false })).status, 200)
  assert.deepEqual((await viewOf(s)).refused, [])
}))

test('Paperless: Eine überlange Dateiendung hält den Lauf nicht auf', () => withArchive([
  fakeDocument(1, 'Seltsam', { mime_type: 'application/x-seltsam', original_file_name: `x.${'e'.repeat(300)}` }), fakeDocument(2, 'Danach'),
], async (s, fake) => {
  await connect(s, fake)
  const result = await fetchNow(s)
  assert.deepEqual([result.error, result.taken], [null, 2])
}))

// Durchsicht S3
test('Paperless: Ein anderes Paperless-ngx verlinkt alte Belege nicht und zählt seine Kennungen für sich', () => withArchive([fakeDocument(1, 'Eins')], async (s, fake) => {
  await connect(s, fake)
  await fetchNow(s)
  // gleiche Kennung, anderes Dokument
  const other = await startFakePaperless({ documents: [fakeDocument(1, 'Ganz anders', { added: '2026-02-03T04:05:06.5Z' })] })
  const moved = await startFakePaperless({ documents: [...fake.state.documents] })
  try {
    await connect(s, other)
    assert.equal((await viewOf(s)).removed, 0)
    const links = async () => (await inbox(s)).map((u) => [u.originalName, u.archive?.url]).sort()
    assert.deepEqual(await links(), [['Eins.pdf', null]])
    assert.equal((await fetchNow(s)).taken, 1)
    assert.deepEqual(await links(), [['Eins.pdf', null], ['Ganz anders.pdf', `${other.url}/documents/1`]])
    // Zurück zum ersten: Der Link stimmt wieder, und nichts kommt doppelt
    await connect(s, fake)
    assert.deepEqual(await links(), [['Eins.pdf', `${fake.url}/documents/1`], ['Ganz anders.pdf', null]])
    assert.equal((await fetchNow(s)).taken, 0)
    // Dasselbe Archiv unter neuer Adresse: Der Beleg bleibt einer, kommt „aus“ dem Archiv und ist wieder verlinkt
    await connect(s, moved)
    assert.equal((await fetchNow(s)).taken, 0)
    assert.deepEqual((await inbox(s)).find((u) => u.originalName === 'Eins.pdf')?.archive, { title: 'Eins', url: `${moved.url}/documents/1`, matched: false })
    // Nirgends in der Datenbank steht die Adresse
    assert.ok(!fs.readFileSync(path.join(s.dataDir, 'mietfuchs.sqlite')).includes(new URL(moved.url).host))
  } finally {
    moved.stop()
    other.stop()
  }
}))

// Durchsicht S4
test('Paperless: Speichern während eines Laufs lässt ihn weiterlaufen, ein anderes Schlagwort beendet ihn mit Grund', () => withArchive(many(4), async (s, fake) => {
  await connect(s, fake)
  const holding = async (): Promise<() => void> => {
    let release = () => {}
    const arrived = new Promise<void>((resolve) => {
      fake.state.answer = (req, res) => {
        if (!/\/documents\/[24]\/download/.test(req.url ?? '')) return false
        release = () => { fake.state.answer = null; res.destroy() }
        resolve()
        return true
      }
    })
    assert.equal((await postJson(s, '/api/document-archive/fetch', {})).status, 202)
    await arrived
    return () => release()
  }
  let release = await holding()
  assert.equal((await putJson(s, '/api/document-archive', { tagId: 1, doneTagId: 2, autoFetch: false })).status, 200)
  assert.equal((await putJson(s, '/api/document-archive/connection', { url: fake.url, token: '' })).status, 200)
  assert.ok((await viewOf(s)).running, 'läuft weiter')
  release()
  const result = await finished(s)
  assert.deepEqual([result.error, result.taken], [null, 3])
  assert.deepEqual(fake.state.documents.map((d) => d.tags.includes(2)), [true, false, true, true], 'die neue Auswahl gilt schon')

  release = await holding()
  assert.equal((await putJson(s, '/api/document-archive', { tagId: 3, doneTagId: null, autoFetch: false })).status, 200)
  release()
  const view = await viewOf(s)
  assert.equal(view.running, null)
  assert.match(view.last?.notes.join() ?? '', /anderes Schlagwort/)
}))

// Durchsicht K1
test('Paperless: Das regelmäßige Holen lässt sich auch ohne Gegenstelle abschalten', () => withArchive(three(), async (s, fake) => {
  await connect(s, fake, { tagId: 1, doneTagId: 2, autoFetch: true })
  fake.stop()
  assert.equal((await putJson(s, '/api/document-archive', { tagId: 1, doneTagId: 2, autoFetch: false })).status, 200)
  assert.deepEqual([(await viewOf(s)).autoFetch, (await viewOf(s)).doneTagName], [false, 'übernommen'])
}))

// Durchsicht K3, K4
test('Paperless: Gelöschtes heißt gelöscht und wird nur gezählt, soweit es sich holen lässt', () => withArchive(many(3), async (s, fake) => {
  await connect(s, fake)
  await fetchNow(s)
  for (const u of await inbox(s)) await fetch(`${s.base}/api/uploads/${encodeURIComponent(u.file)}`, { method: 'DELETE' })
  // 1 dort neu aufgenommen, 3 dort gelöscht
  fake.state.documents = [fake.state.documents[0], fake.state.documents[1], { ...fake.state.documents[0], id: 9 }]
  const result = await fetchNow(s)
  assert.deepEqual([result.taken, result.matched, result.deleted], [0, 0, 1])
  assert.equal((await viewOf(s)).removed, 2)
  assert.equal(await waiting(s, '?again=1'), 2)
  assert.equal((await fetchNow(s, { again: true })).taken, 2)
  assert.equal((await viewOf(s)).removed, 0)
}))

// Echte Instanz, S1
test('Paperless: Fehlende Rechte heißen beim Namen', () => withArchive([fakeDocument(1, 'a')], async (s, fake) => {
  fake.state.missing = ['view_tag']
  const refused = await putJson(s, '/api/document-archive/connection', { url: fake.url, token: FAKE_TOKEN })
  assert.match(await errorFrom(refused), /fehlt in Paperless-ngx das Recht, Tags anzusehen/)
  fake.state.missing = []
  await connect(s, fake, { tagId: 1, doneTagId: 2, autoFetch: false })
  fake.state.missing = ['view_document']
  assert.match((await fetchNow(s)).error ?? '', /das Recht, Dokumente anzusehen/)
  // `user_can_change` sagt trotzdem ja; der ganze Stapel scheitert
  fake.state.missing = ['change_document']
  const result = await fetchNow(s)
  assert.deepEqual([result.taken, result.error], [1, null])
  assert.match(result.notes.join(), /„übernommen“ ließ sich nicht setzen.*das Recht, Dokumente zu bearbeiten/)
  // Das Schlagwort gehört jemand anderem
  fake.state.missing = []
  fake.state.tags[0].hidden = true
  assert.deepEqual((await s.api<{ id: number }[]>('/api/document-archive/tags')).map((t) => t.id), [3, 2])
  assert.match((await fetchNow(s)).error ?? '', /darf es nicht sehen/)
}))

// Echte Instanz, K1
test('Paperless: Die Herkunft bleibt, wenn der Rücksprung den ersten von zwei geholten Belegen zurückbringt', () => withArchive([fakeDocument(1, 'a')], async (s, fake) => {
  await connect(s, fake)
  await fetchNow(s)
  const [first] = await inbox(s)
  await fetch(`${s.base}/api/uploads/${encodeURIComponent(first.file)}`, { method: 'DELETE' })
  await fetchNow(s, { again: true })
  await revert(s, (await journalOf(s))[1].id)
  const list = await inbox(s)
  assert.deepEqual(list.map((u) => [u.file, u.archive]), [[first.file, { title: 'a', url: `${fake.url}/documents/1`, matched: false }]])
}))

// Echte Instanz, K6
test('Paperless: Ein dort umbenanntes Schlagwort heißt danach auch hier so', () => withArchive(three(), async (s, fake) => {
  await connect(s, fake, { tagId: 1, doneTagId: 2, autoFetch: false })
  fake.state.tags[0].name = 'Vermietung'
  fake.state.tags[1].name = 'geholt'
  await fetchNow(s)
  assert.deepEqual([(await viewOf(s)).tagName, (await viewOf(s)).doneTagName], ['Vermietung', 'geholt'])
}))

// Echte Instanz, zweite Runde
test('Paperless: Keine Dokumente zu sehen nennt beide Gründe', () => withArchive([fakeDocument(1, 'a', { hidden: true })], async (s, fake) => {
  await connect(s, fake)
  assert.match((await fetchNow(s)).notes.join(), /kein Dokument mit dem Schlagwort „Mietfuchs“.*freigegeben/)
}))

test('Paperless: Ein Absturz beim Übernehmen hinterlässt weder einen namenlosen noch einen fehlenden Beleg', () => withArchive(three(), async (s, fake) => {
  await connect(s, fake)
  await fetchNow(s)
  const before = await inbox(s)
  s.child.kill('SIGKILL')
  await waitForExit(s.child)
  // Zeile da, Datei noch nicht an ihrem Platz; und eine Datei ohne Zeile
  const waitingDir = path.join(s.dataDir, 'uploads', '.paperless-ablage')
  fs.mkdirSync(waitingDir, { recursive: true })
  fs.renameSync(path.join(s.dataDir, 'uploads', before[0].file), path.join(waitingDir, before[0].file))
  fs.writeFileSync(path.join(waitingDir, '1700000000000_Beleg_18.pdf'), 'x')
  const again = await startServerIn(s.dataDir)
  try {
    const plain = (list: UploadEntry[]) => list.map((u) => [u.file, u.originalName, u.archive?.matched]).sort()
    assert.deepEqual(plain(await inbox(again)), plain(before))
    assert.ok(!fs.existsSync(waitingDir))
  } finally {
    again.stop()
  }
}))

// Dritte Nachprüfung, Muss: Der Belegordner als Verweis auf einen anderen Datenträger (oder ein eigenes Docker-Volume)
const otherDisk = ['/dev/shm'].find((dir) => fs.existsSync(dir) && fs.statSync(dir).dev !== fs.statSync(os.tmpdir()).dev)
test('Paperless: Der Belegordner darf auf einem anderen Datenträger liegen', { skip: !otherDisk }, async () => {
  const uploads = fs.mkdtempSync(path.join(otherDisk ?? '', 'mietfuchs-test-'))
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-'))
  fs.symlinkSync(uploads, path.join(dataDir, 'uploads'))
  const fake = await startFakePaperless({ documents: many(3) })
  const s = await startServerIn(dataDir)
  try {
    await connect(s, fake)
    const result = await fetchNow(s)
    assert.deepEqual([result.taken, result.notes, result.error], [3, [], null])
    assert.equal((await inbox(s)).length, 3)
    fake.state.documents.push(fakeDocument(9, 'Neu'))
    assert.deepEqual([(await fetchNow(s)).taken, (await inbox(s)).length], [1, 4])
    assert.ok(fs.readdirSync(uploads, { withFileTypes: true }).every((e) => e.isFile()))
  } finally {
    s.stop()
    fake.stop()
    fs.rmSync(uploads, { recursive: true, force: true })
  }
})

// Gesperrt wie unter Windows von einem Virenscanner; hier hält das fehlende Schreibrecht am Belegordner die Datei fest.
test('Paperless: Eine festgehaltene Datei bricht keinen Lauf ab, heißt nicht „nicht geladen“ und kommt nach', { skip: process.getuid === undefined || process.getuid() === 0 }, () => withArchive(many(3), async (s, fake) => {
  await connect(s, fake)
  const uploads = path.join(s.dataDir, 'uploads')
  fs.mkdirSync(path.join(uploads, '.paperless-ablage'))
  fs.chmodSync(uploads, 0o555)
  try {
    for (let i = 0; i < 2; i++) {
      const result = await fetchNow(s)
      // Festhängendes liegt noch nicht im Eingang und zählt nicht als „neu im Eingang“
      assert.deepEqual([result.taken, result.stuck, result.error], [0, 3, null])
      assert.match(result.notes.join(), /^„Beleg 1.pdf“, „Beleg 2.pdf“ und „Beleg 3.pdf“ ließen sich noch nicht in den Eingang legen/)
    }
    // Der Eingang übergeht die Ablage, und abrufen lässt sie sich nicht
    assert.deepEqual(await inbox(s), [])
    const [name] = fs.readdirSync(path.join(uploads, '.paperless-ablage'))
    assert.equal((await fetch(`${s.base}/uploads/.paperless-ablage/${encodeURIComponent(name)}`)).status, 404)
    // Eine Datei ohne Zeile gehört zu keinem Beleg und nicht ins Backup
    fs.writeFileSync(path.join(uploads, '.paperless-ablage', '1700000000000_Fremd.pdf'), 'x')
    const backup = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
    const names = new AdmZip(backup).getEntries().map((e) => e.entryName).filter((n) => n.startsWith('uploads/'))
    assert.equal(names.length, 3, names.join())
    const other = await startServerIn(fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-')))
    try {
      const restored = await restore(other, backup)
      assert.equal(restored.status, 200, JSON.stringify(restored.body))
      const list = await inbox(other)
      assert.deepEqual(list.map((u) => u.originalName).sort(), ['Beleg 1.pdf', 'Beleg 2.pdf', 'Beleg 3.pdf'])
      const file = list.find((u) => u.originalName === 'Beleg 2.pdf')?.file ?? ''
      assert.deepEqual(fs.readFileSync(path.join(other.dataDir, 'uploads', file)), fake.state.documents[1].content)
    } finally {
      other.stop()
    }
  } finally {
    fs.chmodSync(uploads, 0o755)
  }
  const last = await fetchNow(s)
  assert.deepEqual([last.taken, last.stuck, last.notes], [3, 0, []])
  assert.equal((await inbox(s)).length, 3)
}))

// Dritte Nachprüfung, Soll
test('Paperless: Während der Prüfung getrennt bleibt getrennt', () => withArchive(three(), async (s, fake) => {
  await connect(s, fake)
  for (const body of [{ url: fake.url, token: '' }, { url: fake.url, token: FAKE_TOKEN }]) {
    let asked = () => {}
    let goOn = () => {}
    const reached = new Promise<void>((resolve) => { asked = resolve })
    const held = new Promise<void>((resolve) => { goOn = resolve })
    fake.state.answer = (_req, res) => {
      asked()
      void held.then(() => res.writeHead(200, { 'Content-Type': 'application/json', 'X-Api-Version': '10' }).end('{"count":0,"results":[]}'))
      return true
    }
    const saving = putJson(s, '/api/document-archive/connection', body)
    await reached
    assert.ok((await fetch(`${s.base}/api/document-archive/connection`, { method: 'DELETE' })).ok)
    goOn()
    assert.equal((await saving).status, 409)
    fake.state.answer = null
    assert.deepEqual(await s.api('/api/document-archive'), { connected: false })
    await connect(s, fake)
  }
}))

test('Paperless: Im Belegordner liegt nie eine Datei ohne ihre Zeile', () => withArchive(many(12), async (s, fake) => {
  await connect(s, fake)
  await postJson(s, '/api/document-archive/fetch', {})
  let running = true
  while (running) {
    running = (await viewOf(s)).running !== null
    assert.ok((await inbox(s)).every((u) => /^Beleg \d+\.pdf$/.test(u.originalName)))
  }
  assert.equal((await inbox(s)).length, 12)
}))

test('Paperless: Neue Adresse und neue Fassung zugleich ergeben keinen zweiten Beleg, der Link stimmt hin und zurück', () => withArchive([fakeDocument(1, 'a')], async (s, fake) => {
  await connect(s, fake)
  await fetchNow(s)
  const moved = await startFakePaperless({ documents: [{ ...fake.state.documents[0], content: fakeDocument(1, 'neue Fassung').content }] })
  try {
    await connect(s, moved)
    assert.equal(await waiting(s), 0)
    assert.equal((await fetchNow(s)).taken, 0)
    const url = async () => (await inbox(s)).map((u) => u.archive?.url)
    assert.deepEqual(await url(), [`${moved.url}/documents/1`])
    assert.ok(!moved.state.requests.some((r) => r.url.includes('/download/')))
    // Unter der neuen Adresse gelöscht und wieder geholt, dann zurück zur alten
    await fetch(`${s.base}/api/uploads/${encodeURIComponent((await inbox(s))[0].file)}`, { method: 'DELETE' })
    assert.equal((await fetchNow(s, { again: true })).taken, 1)
    await connect(s, fake)
    assert.deepEqual(await url(), [`${fake.url}/documents/1`])
  } finally {
    moved.stop()
  }
}))

test('Paperless: Der neue Name eines Schlagworts steht schon nach dem Öffnen der Karte da', () => withArchive([], async (s, fake) => {
  await connect(s, fake, { tagId: 1, doneTagId: 2, autoFetch: false })
  fake.state.tags[1].name = 'geholt'
  await s.api('/api/document-archive/tags')
  assert.equal((await viewOf(s)).doneTagName, 'geholt')
}))
