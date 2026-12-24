// Zählerstände und Belege von anderen Programmen (#1247) gegen den echten Server: Rechte, dieselben Prüfungen wie die
// Oberfläche, Wiederholungen, HTTPS, Verlauf und die feste Grenze.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { AccessKeyInput } from '../../shared/accessKeys.ts'
import type { Meter, Property, Reading, UploadInfo } from '../../shared/types.ts'
import { API_WRITES } from '../src/access.ts'
import { ACTIONS } from '../src/api/actions.ts'
import { WRITES } from '../src/api/writes.ts'
import { apiErrors } from '../src/api/routes.ts'
import { sentFileName } from '../src/sendings.ts'
import { httpsFetch, jsonOf, postJson, putJson, rawRequest, restore, serverCa, startServer, startServerIn, waitForExit, type Server } from '../testing/api.ts'
import { bearer, call, createKey, newDir } from '../testing/apiV1.ts'
import { dumpStock, journalOf, newest, revert } from '../testing/revert.ts'

const TODAY = { NKA_TEST_TODAY: '2026-06-15' }
type Sent = { status: number, body: any, text: string }
const answerOf = async (res: Response): Promise<Sent> => {
  const text = await res.text()
  return { status: res.status, text, body: JSON.parse(text) }
}
const send = async (s: { base: string }, key: string, body: unknown): Promise<Sent> =>
  answerOf(await fetch(`${s.base}/api/v1/readings`, { method: 'POST', headers: { ...bearer(key), 'content-type': 'application/json' }, body: JSON.stringify(body) }))
const file = async (s: { base: string }, key: string, content: string, name: string, fields: Record<string, string>, type = 'application/pdf'): Promise<Sent> => {
  const fd = new FormData()
  for (const [k, v] of Object.entries(fields)) fd.append(k, v)
  fd.append('file', new Blob([content], { type }), name)
  return answerOf(await fetch(`${s.base}/api/v1/receipts`, { method: 'POST', headers: bearer(key), body: fd }))
}
const writer = async (s: Server, over: Partial<AccessKeyInput> = {}): Promise<string> =>
  (await createKey(s, { name: 'Hausautomation', permissions: ['writeReadings', 'addReceipts'], ...over })).key

type Stand = { s: Server, meter: Meter, property: Property }
async function withMeter(run: (x: Stand) => Promise<void>): Promise<void> {
  const s = await startServerIn(newDir(), TODAY)
  try {
    const [property = assert.fail('kein Objekt')] = await s.api<Property[]>('/api/properties')
    const meter = await jsonOf<Meter>(await postJson(s, '/api/meters', { propertyId: property.id, name: 'Geheimer Name', meterNumber: 'NR-4711', unitId: null, type: 'kaltwasser', unit: 'm³' }))
    for (const [date, value] of [['2025-12-31', 100], ['2026-05-01', 150.5]]) assert.equal((await postJson(s, '/api/readings', { meterId: meter.id, date, value })).status, 201)
    await run({ s, meter, property })
  } finally {
    await s.stop()
  }
}
const readingsOf = (s: Server): Promise<Reading[]> => s.api<Reading[]>('/api/readings')
const uploadsOf = (s: Server): Promise<UploadInfo[]> => s.api<UploadInfo[]>('/api/uploads')
const files = (s: Server): string[] => fs.readdirSync(path.join(s.dataDir, 'uploads')).sort()

test('Schreiben: Ein Zählerstand kommt an, der Verlauf nennt den Zugang, Rückgängig geht, und eine Wiederholung legt ihn danach nicht wieder an', () => withMeter(async ({ s, meter }) => {
  const key = await writer(s)
  const body = { meterId: meter.id, date: '2026-06-15', value: 160.25, sendingId: 'wasser-2026-06-15', unit: 'm³' }
  const stock = await dumpStock(s.dataDir)
  const first = await send(s, key, body)
  assert.equal(first.status, 201, first.text)
  assert.deepEqual(Object.keys(first.body).sort(), ['date', 'id', 'meterId', 'sendingId', 'value'])
  assert.deepEqual((await readingsOf(s)).filter((r) => r.date === '2026-06-15').map((r) => [r.id, r.value]), [[first.body.id, 160.25]])
  const entry = await newest(s)
  assert.deepEqual([entry.actor, entry.description, entry.route], [{ kind: 'key', name: 'Hausautomation' }, 'Ablesung angelegt', '/api/v1/readings'])
  const entries = (await journalOf(s)).length

  const again = await send(s, key, body)
  assert.deepEqual([again.status, again.text], [201, first.text])
  assert.equal((await journalOf(s)).length, entries, 'eine Wiederholung steht nicht im Verlauf')

  await revert(s, entry.id)
  assert.deepEqual(await dumpStock(s.dataDir), stock)
  const undone = await send(s, key, body)
  assert.deepEqual([undone.status, undone.body.reason], [409, 'removed'])
  assert.equal((await readingsOf(s)).length, 2)
}))

test('Schreiben: Dieselbe Sendung bucht auch nach einem Neustart und zweimal zugleich nur einmal', async () => {
  const dataDir = newDir()
  let s = await startServerIn(dataDir, TODAY)
  try {
    const [property] = await s.api<Property[]>('/api/properties')
    const meter = await jsonOf<Meter>(await postJson(s, '/api/meters', { propertyId: property?.id, name: 'Wasser', unitId: null, type: 'kaltwasser', unit: 'm³' }))
    const key = await writer(s)
    const body = { meterId: meter.id, date: '2026-06-15', value: 5, sendingId: 'x:1' }
    const both = await Promise.all(Array.from({ length: 6 }, () => send(s, key, body)))
    assert.deepEqual([...new Set(both.map((a) => `${a.status} ${a.text}`))].length, 1, both.map((a) => a.text).join('\n'))
    assert.equal((await readingsOf(s)).length, 1)
    const receipts = await Promise.all(Array.from({ length: 6 }, () => file(s, key, '%PDF-1.4 gleichzeitig', 'scan.pdf', { sendingId: 'b:1' })))
    assert.deepEqual(new Set(receipts.map((a) => `${a.status} ${a.text}`)).size, 1, receipts.map((a) => a.text).join('\n'))
    assert.equal(files(s).length, 1, 'keine zweite Datei')
    // Verschiedene Belege gleichen Namens zur selben Zeit überschreiben einander nicht
    const other = await Promise.all(Array.from({ length: 6 }, (_, i) => file(s, key, `%PDF-1.4 Beleg ${i}`, 'scan.pdf', { sendingId: `c:${i}` })))
    assert.deepEqual(other.map((a) => a.status), Array(6).fill(201))
    assert.equal(files(s).length, 7)
    // Nicht `stop()`: Das löschte den Datenordner
    const ended = waitForExit(s.child)
    s.child.kill()
    await ended
    s = await startServerIn(dataDir, TODAY)
    const later = await send(s, key, body)
    assert.deepEqual([later.status, later.text], [201, both[0]?.text])
    assert.equal((await readingsOf(s)).length, 1)
    assert.deepEqual((await file(s, key, '%PDF-1.4 gleichzeitig', 'scan.pdf', { sendingId: 'b:1' })).text, receipts[0]?.text)
    assert.equal(files(s).length, 7)
  } finally {
    await s.stop()
  }
})

test('Schreiben: Was die Oberfläche nur nach Rückfrage tut, wird mit Grund abgelehnt; nichts wird geändert und kein Stand verraten', () => withMeter(async ({ s, meter, property }) => {
  const key = await writer(s)
  const before = await readingsOf(s)
  const entries = (await journalOf(s)).length
  let n = 0
  const refused = async (over: Record<string, unknown>, status: number, reason?: string): Promise<Sent> => {
    const a = await send(s, key, { meterId: meter.id, date: '2026-06-10', value: 160, sendingId: `s-${++n}`, ...over })
    assert.deepEqual([a.status, a.body.reason], [status, reason], `${JSON.stringify(over)}: ${a.text}`)
    assert.ok(!/150|Geheimer|4711/.test(a.text), a.text)
    return a
  }
  await refused({ value: 20 }, 409, 'belowPrevious')
  await refused({ value: 0 }, 409, 'belowPrevious')
  await refused({ date: '2026-06-16' }, 409, 'future')
  await refused({ date: '2026-01-31', value: 151 }, 409, 'aboveNext')
  await refused({ date: '2026-05-01', value: 150.5 }, 409, 'dayTaken')
  await refused({ date: '2026-05-01', value: 155 }, 409, 'dayTaken')
  await refused({ unit: 'l' }, 409, 'unitMismatch')
  await refused({ meterId: 'unbekannt' }, 404)
  await refused({ value: -1 }, 400)
  // Kein Zählwerk zeigt so etwas; angenommen scheiterte jeder folgende Tag an „belowPrevious“
  assert.match((await refused({ value: 1e300 }, 400)).text, /999\.999\.999/)
  assert.match((await refused({ date: '1026-01-01' }, 400)).text, /1900 bis 2100/)
  await refused({ value: '160' }, 400)
  await refused({ date: '2026-02-30' }, 400)
  await refused({ sendingId: 'mit Leerzeichen' }, 400)
  await refused({ replacement: true }, 400)
  await refused({ note: 'x' }, 400)
  // Kaputtes JSON (ein Sensor ohne Wert) und ein Rumpf ohne Content-Type
  const broken = await rawRequest(s.base, { method: 'POST', urlPath: '/api/v1/readings', headers: bearer(key), body: '{"value": unavailable}' })
  assert.equal(broken.status, 400)
  assert.match(broken.body, /kein gültiges JSON/)
  const plain = await answerOf(await fetch(`${s.base}/api/v1/readings`, { method: 'POST', headers: { ...bearer(key), 'content-type': 'text/plain' }, body: '{}' }))
  assert.equal(plain.status, 400)
  assert.match(plain.text, /Content-Type/)

  // Eine abgelehnte Sendung wird nicht gemerkt: Mit richtigem Stand geht dieselbe Kennung durch
  assert.equal((await send(s, key, { meterId: meter.id, date: '2026-06-10', value: 20, sendingId: 'neu' })).status, 409)
  assert.equal((await send(s, key, { meterId: meter.id, date: '2026-06-10', value: 161, sendingId: 'neu' })).status, 201)
  const reused = await send(s, key, { meterId: meter.id, date: '2026-06-11', value: 161, sendingId: 'neu' })
  assert.deepEqual([reused.status, reused.body.reason], [409, 'sendingIdReused'])

  // Abgeschlossener Zeitraum und archiviertes Objekt
  const closed = await postJson(s, '/api/settlement/2025/close', { despiteErrors: true })
  if (!closed.ok) {
    const { stand } = await closed.json() as { stand?: string }
    assert.equal((await postJson(s, '/api/settlement/2025/close', { despiteErrors: stand })).ok, true)
  }
  await refused({ date: '2025-06-30', value: 50 }, 409, 'periodClosed')
  assert.equal((await putJson(s, `/api/properties/${property.id}/archive`, { archivedOn: '2026-06-01', reason: 'selbstgenutzt' })).status, 200)
  await refused({ date: '2026-06-12', value: 170 }, 409, 'archived')
  const receipt = await file(s, key, '%PDF-1.4 a', 'a.pdf', { sendingId: 'b', propertyId: property.id })
  assert.deepEqual([receipt.status, receipt.body.reason], [409, 'archived'])
  assert.deepEqual(files(s), [])

  const after = await readingsOf(s)
  assert.deepEqual(after.filter((r) => before.some((b) => b.id === r.id)), before)
  assert.equal(after.length, before.length + 1)
  assert.equal((await journalOf(s)).filter((g) => g.actor).length, 1)
  assert.ok((await journalOf(s)).length >= entries + 1)
}))

test('Schreiben: Die Einheit wird in jeder üblichen Schreibweise erkannt, auch „Einheiten“ aus list_meters', () => withMeter(async ({ s, meter, property }) => {
  const key = await writer(s)
  const flat = await jsonOf<{ id: string }>(await postJson(s, '/api/units', { propertyId: property.id, name: 'EG', areaM2: 50, participates: true, selfUsed: false }))
  const created = await postJson(s, '/api/meters', { propertyId: property.id, name: 'Heizkörper Bad', unitId: flat.id, type: 'hkv', unit: 'Striche', hcaScale: 'product' })
  assert.equal(created.status, 201, await created.clone().text())
  const hkv = await jsonOf<Meter>(created)
  for (const [i, [meterId, unit, status]] of ([[meter.id, 'm3', 201], [meter.id, 'l', 409], [hkv.id, 'Einheiten', 201], [hkv.id, 'striche', 201], [hkv.id, 'kWh', 409]] as const).entries()) {
    const a = await send(s, key, { meterId, unit, date: `2026-06-0${i + 1}`, value: 200, sendingId: `e-${i}` })
    assert.equal(a.status, status, `${unit}: ${a.text}`)
  }
}))

test('Schreiben: Jedes Recht für sich, Lesen gehört nicht dazu, und die Objektgrenze gilt', () => withMeter(async ({ s, meter, property }) => {
  const body = { meterId: meter.id, date: '2026-06-15', value: 160, sendingId: 'a' }
  const only = await writer(s, { name: 'nur Ablesungen', permissions: ['writeReadings'] })
  const receiptsOnly = await writer(s, { name: 'nur Belege', permissions: ['addReceipts'] })
  const reader = await writer(s, { name: 'nur lesen', permissions: ['read', 'names', 'bank'] })
  for (const key of [receiptsOnly, reader]) {
    const a = await send(s, key, body)
    assert.equal(a.status, 403)
    assert.match(a.text, /„Ablesungen schreiben“/)
  }
  for (const key of [only, reader]) {
    const a = await file(s, key, '%PDF-1.4 a', 'a.pdf', { sendingId: 'a' })
    assert.equal(a.status, 403)
    assert.match(a.text, /„Belege ablegen“/)
  }
  assert.deepEqual(files(s), [], 'abgelehnt, bevor etwas auf der Platte lag')
  for (const key of [only, receiptsOnly]) assert.equal((await call(s, key, '/properties')).status, 403)

  // Ein Zugang für ein anderes Objekt: dieselbe Antwort wie bei einem Zähler, den es nicht gibt
  const second = await jsonOf<Property>(await postJson(s, '/api/properties', { name: 'Zweites Haus' }))
  const foreign = await writer(s, { name: 'anderes Objekt', properties: [second.id] })
  const [real, unknown] = [await send(s, foreign, body), await send(s, foreign, { ...body, meterId: 'x' })]
  assert.deepEqual([real.status, real.text], [404, unknown.text])
  assert.equal((await file(s, foreign, '%PDF-1.4 b', 'b.pdf', { sendingId: 'b', propertyId: property.id })).status, 404)
  assert.deepEqual(files(s), [])
  // Ohne Angabe gilt das einzige Objekt des Zugangs, bei mehreren keines
  const placed = await file(s, foreign, '%PDF-1.4 b', 'b.pdf', { sendingId: 'b' })
  assert.deepEqual([placed.status, placed.body.propertyId], [201, second.id], placed.text)
  const open = await file(s, receiptsOnly, '%PDF-1.4 c', 'c.pdf', { sendingId: 'b' })
  assert.deepEqual([open.status, open.body.propertyId], [201, null], open.text)
  assert.equal((await send(s, only, body)).status, 201)
}))

test('Belege: dieselben Prüfungen wie beim Hochladen, keine Auswertung, keine Reste', () => withMeter(async ({ s }) => {
  const key = await writer(s)
  const stock = await dumpStock(s.dataDir)
  const name = `../../<img src=x>\u202egpj.Rechnung ${'ü'.repeat(300)}.pdf`
  const ok = await file(s, key, '%PDF-1.4 Rechnung', name, { sendingId: 'r-1' })
  assert.equal(ok.status, 201, ok.text)
  const [stored = assert.fail('nicht abgelegt')] = await uploadsOf(s)
  assert.ok(stored.originalName.endsWith('.pdf') && stored.originalName.length <= 110 && !/[\u202e/\\]/.test(stored.originalName), stored.originalName)
  assert.equal(stored.kind, 'receipt')
  assert.equal(stored.sha256, ok.body.sha256)
  const entry = await newest(s)
  assert.deepEqual([entry.actor?.name, entry.description, entry.route], ['Hausautomation', 'Beleg abgelegt', '/api/v1/receipts'])

  const cases: [string, string, string, number, RegExp, string?][] = [
    ['%PDF-1.4 Rechnung', 'anders.pdf', 'application/pdf', 409, /liegt schon/, 'duplicateFile'],
    ['<svg/>', 'bild.svg', 'image/svg+xml', 400, /PDF oder Bild/],
    ['<html/>', 'seite.pdf', 'text/html', 400, /PDF oder Bild/],
    ['<x/>', 'daten.xml', 'application/xml', 400, /PDF oder Bild/],
    [':20:STARTUMSE\r\n:25:10010010/1234567890\r\n:28C:00001/001\r\n:60F:C251231EUR100,00\r\n:61:2601020102DR10,00N024NONREF\r\n:62F:C260102EUR90,00\r\n-', 'auszug.sta', 'text/plain', 422, /Kontoauszug/],
    ['x'.repeat(25 * 1024 * 1024 + 1), 'gross.pdf', 'application/pdf', 413, /25 MB/],
  ]
  for (const [content, fileName, type, status, pattern, reason] of cases) {
    const a = await file(s, key, content, fileName, { sendingId: `f-${fileName}` }, type)
    assert.deepEqual([a.status, a.body.reason], [status, reason], `${fileName}: ${a.text}`)
    assert.match(a.text, pattern)
  }
  assert.equal((await file(s, key, '%PDF-1.4 y', 'y.pdf', {})).status, 400)
  assert.equal((await file(s, key, '%PDF-1.4 y', 'y.pdf', { sendingId: 'y', year: '2025' })).status, 400)
  // Ein kaputtes Formular ist ein Fehler des Absenders
  assert.equal((await file(s, key, '%PDF-1.4 y', 'a\u0007.pdf', { sendingId: 'y' })).status, 400)
  const fd = new FormData()
  fd.append('sendingId', 'ohne')
  assert.equal((await fetch(`${s.base}/api/v1/receipts`, { method: 'POST', headers: bearer(key), body: fd })).status, 400)
  assert.equal(files(s).length, 1, 'keine Datei einer abgelehnten Sendung bleibt liegen')
  assert.equal((await uploadsOf(s)).length, 1)

  // Rückgängig nimmt den Beleg zurück, die Wiederholung bringt ihn nicht wieder
  await revert(s, entry.id)
  assert.deepEqual(await dumpStock(s.dataDir), stock)
  const undone = await file(s, key, '%PDF-1.4 Rechnung', name, { sendingId: 'r-1' })
  assert.deepEqual([undone.status, undone.body.reason], [409, 'removed'])
  assert.deepEqual(await uploadsOf(s), [])
}))

test('Belege: Angenommen wird nur, was die Anleitung zusagt, geprüft am Inhalt (#1247)', () => withMeter(async ({ s }) => {
  const key = await writer(s)
  const png = '\x89PNG\r\n\x1a\n'
  const bytes = (text: string) => Buffer.from(text, 'latin1') as unknown as string
  const cases: [string, string, number][] = [
    ['a;b\n1;2', 'tabelle.csv', 400], ['MZ', 'programm.exe', 400], ['%PDF-1.4 x', 'ohne-endung', 400], ['', 'leer.pdf', 400],
    ['kein pdf', 'getarnt.pdf', 400], [png, 'bild.pdf', 400], ['%PDF-1.4 x', 'bild.png', 400],
    [png, 'scan.PNG', 201], ['\xff\xd8\xff\xe0', 'foto.jpeg', 201], ['RIFF\0\0\0\0WEBPVP8 ', 'foto.webp', 201], ['GIF89a', 'alt.gif', 201],
    ['II*\0', 'fax.tif', 201], ['\0\0\0\x18ftypheic', 'handy.heic', 201], ['\n%PDF-1.7 vom Scanner', 'scan.pdf', 201],
  ]
  for (const [content, name, status] of cases) {
    const a = await file(s, key, bytes(content), name, { sendingId: name }, 'application/octet-stream')
    assert.equal(a.status, status, `${name}: ${a.text}`)
  }
  const kept = await uploadsOf(s)
  assert.equal(kept.length, 7)
  assert.equal(files(s).length, 7, 'keine Datei einer Ablehnung bleibt liegen')
  // Die Art kommt aus dem geprüften Inhalt und nicht vom Absender
  assert.equal(kept.find((u) => u.originalName === 'scan.pdf')?.mimeType, 'application/pdf')
}))

test('Belege: Als Dokument abgelegt, liegt die Datei noch in Mietfuchs; weder die Wiederholung noch eine neue Kennung legt sie doppelt ab', () => withMeter(async ({ s, property }) => {
  const key = await writer(s)
  const first = await file(s, key, '%PDF-1.4 Vertrag', 'vertrag.pdf', { sendingId: 'v-1', propertyId: property.id })
  assert.equal(first.status, 201, first.text)
  const [stored = assert.fail('nicht abgelegt')] = await uploadsOf(s)
  const moved = await postJson(s, `/api/uploads/${encodeURIComponent(stored.file)}/as-document`, { propertyId: property.id, kind: 'sonstiges', date: '2026-06-15', title: 'Vertrag' })
  assert.ok(moved.ok, await moved.clone().text())
  assert.deepEqual(await uploadsOf(s), [])
  const again = await file(s, key, '%PDF-1.4 Vertrag', 'vertrag.pdf', { sendingId: 'v-1', propertyId: property.id })
  assert.deepEqual([again.status, again.text], [201, first.text])
  const other = await file(s, key, '%PDF-1.4 Vertrag', 'vertrag.pdf', { sendingId: 'v-2', propertyId: property.id })
  assert.deepEqual([other.status, other.body.reason], [409, 'duplicateFile'])
  assert.deepEqual(files(s), [])
}))

test('Schreiben: Dieselbe Kennung mit anderer Einheit ist eine andere Sendung (#1247)', () => withMeter(async ({ s, meter }) => {
  const key = await writer(s)
  const body = { meterId: meter.id, date: '2026-06-15', value: 160, sendingId: 'e-1', unit: 'm³' }
  assert.equal((await send(s, key, body)).status, 201)
  const other = await send(s, key, { ...body, unit: 'kWh' })
  assert.deepEqual([other.status, other.body.reason], [409, 'sendingIdReused'])
}))

test('Belege: Wird der Zugang während der Sendung widerrufen, bleibt nichts liegen (#1247)', () => withMeter(async ({ s }) => {
  const created = await createKey(s, { name: 'Scanner', permissions: ['addReceipts'] })
  const url = new URL(s.base)
  const head = '--g\r\ncontent-disposition: form-data; name="sendingId"\r\n\r\nlang-1\r\n--g\r\ncontent-disposition: form-data; name="file"; filename="a.pdf"\r\ncontent-type: application/pdf\r\n\r\n%PDF-1.4 '
  const status = await new Promise<number>((resolve, reject) => {
    const req = http.request({ host: url.hostname, port: url.port, method: 'POST', path: '/api/v1/receipts', headers: { ...bearer(created.key), 'content-type': 'multipart/form-data; boundary=g' } }, (res) => {
      res.resume()
      resolve(res.statusCode ?? 0)
    })
    req.on('error', reject)
    req.write(head)
    const revoke = async (): Promise<void> => {
      // Erst wenn die Datei entsteht, ist die Tür mit dem gültigen Schlüssel durchschritten
      for (let i = 0; files(s).length === 0 && i < 200; i++) await new Promise((r) => setTimeout(r, 25))
      assert.equal(files(s).length, 1)
      assert.ok((await fetch(`${s.base}/api/access-keys/${created.entry.id}`, { method: 'DELETE' })).ok)
      req.end('Rest\r\n--g--\r\n')
    }
    revoke().catch(reject)
  })
  assert.equal(status, 401)
  assert.deepEqual(await uploadsOf(s), [])
  assert.deepEqual(files(s), [])
}))

test('Belege: Ist der Datenträger fast voll, wird abgelehnt, bevor die Oberfläche nicht mehr speichern kann (#1247)', async () => {
  const s = await startServerIn(newDir(), { ...TODAY, NKA_TEST_FREE_BYTES: String(400 * 1024 * 1024) })
  try {
    const a = await file(s, await writer(s), '%PDF-1.4 x', 'a.pdf', { sendingId: 'voll' })
    assert.deepEqual([a.status, a.body.reason], [507, 'storageFull'])
    assert.match(a.body.error, /zu wenig Platz \(unter 525 MB frei\)/)
    assert.deepEqual(files(s), [])
  } finally {
    await s.stop()
  }
})

test('Eine volle Platte mitten im Schreiben nennt den Grund (#1247)', () => {
  const sent: [number, any][] = []
  const res = { headersSent: false, status: (n: number) => ({ json: (b: unknown) => void sent.push([n, b]) }) }
  apiErrors(() => assert.fail('kein Protokoll'))(Object.assign(new Error('ENOSPC: no space'), { code: 'ENOSPC' }), { method: 'POST' } as any, res as any, () => assert.fail('weitergereicht'))
  assert.deepEqual([sent[0]?.[0], sent[0]?.[1].reason], [507, 'storageFull'])
  assert.match(sent[0]?.[1].error, /nicht genug Platz/)
})

test('Belege: Nach 200 in 24 Stunden oder 1 GB ist für diesen Zugang Schluss, Wiederholungen gehen weiter (#1247)', () => withMeter(async ({ s }) => {
  const { key, entry } = await createKey(s, { name: 'Scanner', permissions: ['addReceipts'] })
  const first = await file(s, key, '%PDF-1.4 0', 'a.pdf', { sendingId: 'm-0' })
  assert.equal(first.status, 201)
  const db = new DatabaseSync(path.join(s.dataDir, 'mietfuchs.sqlite'))
  try {
    db.exec('PRAGMA busy_timeout = 5000')
    const size = (n: number) => db.prepare('UPDATE uploads SET size_bytes = ?').run(n)
    size(1024 ** 3)
    const big = await file(s, key, '%PDF-1.4 1', 'b.pdf', { sendingId: 'm-1' })
    assert.deepEqual([big.status, big.body.reason], [429, 'dailyLimit'])
    size(10)
    // Eine Uhr, die einmal vorging: Was nach jetzt liegt, zählt nicht, sonst wäre der Zugang bis dahin gesperrt
    const early = db.prepare(`INSERT INTO api_sendings (key_id, sending_id, kind, fingerprint, record_id, answer, at) VALUES (?, ?, 'receipt', 'x', 'weg', '{}', ?)`)
    for (let i = 0; i < 250; i++) early.run(entry.id, `frueh-${i}`, new Date(Date.now() + 30 * 24 * 3600_000).toISOString())
    assert.equal((await file(s, key, '%PDF-1.4 9', 'z.pdf', { sendingId: 'm-9' })).status, 201)
    const add = db.prepare(`INSERT INTO api_sendings (key_id, sending_id, kind, fingerprint, record_id, answer, at) VALUES (?, ?, 'receipt', 'x', 'weg', '{}', ?)`)
    const at = new Date().toISOString()
    for (let i = 0; i < 198; i++) add.run(entry.id, `alt-${i}`, at)
    const many = await file(s, key, '%PDF-1.4 1', 'b.pdf', { sendingId: 'm-1' })
    assert.deepEqual([many.status, many.body.reason], [429, 'dailyLimit'])
    assert.equal((await file(s, key, '%PDF-1.4 0', 'a.pdf', { sendingId: 'm-0' })).status, 201)
    assert.equal(files(s).length, 2)
    // Ein anderer Zugang ist davon nicht betroffen, und morgen geht es weiter
    assert.equal((await file(s, await writer(s), '%PDF-1.4 2', 'c.pdf', { sendingId: 'm-2' })).status, 201)
    db.prepare('UPDATE api_sendings SET at = ? WHERE key_id = ?').run(new Date(Date.now() - 25 * 3600_000).toISOString(), entry.id)
    assert.equal((await file(s, key, '%PDF-1.4 1', 'b.pdf', { sendingId: 'm-1' })).status, 201)
  } finally {
    db.close()
  }
}))

test('Falsche Methode oder Schreibweise unter /api/v1 sagt das, statt auf /api/v1 zu verweisen (#1247)', () => withMeter(async ({ s }) => {
  const key = await writer(s)
  for (const [method, route, status] of [['PUT', '/api/v1/readings', 405], ['POST', '/api/v1/properties', 405], ['DELETE', '/api/v1/receipts', 405], ['POST', '/api/v1/readings/', 404], ['POST', '/api/readings', 403]] as const) {
    const res = await fetch(s.base + route, { method, headers: bearer(key) })
    assert.equal(res.status, status, `${method} ${route}`)
    assert.equal(/nur unter \/api\/v1/.test(await res.text()), status === 403, route)
  }
}))

test('Dateiname eines Absenders: ohne Pfad und Steuerzeichen, begrenzt, die Endung bleibt', () => {
  assert.equal(sentFileName('C:\\Scans\\Rechnung  Mai.PDF'), 'Rechnung Mai.PDF')
  assert.equal(sentFileName('/etc/passwd'), 'passwd')
  assert.equal(sentFileName('\u202e..\u0000'), '..')
  assert.equal(sentFileName(''), 'Beleg')
  assert.equal([...sentFileName(`${'😀'.repeat(500)}.jpeg`)].length, 105)
})

test('Schreiben: aus dem Netz nur über HTTPS, vom Rechner selbst auch über HTTP, hinter einem Proxy nur einem vertrauten', async () => {
  const s = await startServerIn(newDir(), { ...TODAY, NKA_AUTH: 'off', NKA_HOST: '0.0.0.0', NKA_TRUST_PROXY: '192.0.2.1' })
  const trusting = await startServerIn(newDir(), { ...TODAY, NKA_AUTH: 'off', NKA_HOST: '0.0.0.0', NKA_TRUST_PROXY: '127.0.0.1' })
  try {
    // Geprüft wird die Tür; der Zähler ist unbekannt, also heißt 404: durchgelassen
    const body = JSON.stringify({ meterId: 'x', date: '2026-06-15', value: 1, sendingId: 'a' })
    const post = async (server: Server, headers: Record<string, string>) =>
      (await rawRequest(server.base, { method: 'POST', urlPath: '/api/v1/readings', headers: { ...bearer(await keyOf(server)), ...headers }, body }))
    const keys = new Map<Server, string>()
    const keyOf = async (server: Server): Promise<string> => {
      const known = keys.get(server) ?? await writer(server)
      keys.set(server, known)
      return known
    }
    const https = { 'x-forwarded-proto': 'https', 'x-forwarded-for': '10.0.0.9' }
    const http = { 'x-forwarded-proto': 'http', 'x-forwarded-for': '10.0.0.9' }
    assert.equal((await post(s, {})).status, 404, 'am Rechner selbst')
    for (const [server, headers] of [[s, https], [s, http], [trusting, http], [trusting, { 'x-forwarded-for': '10.0.0.9' }]] as const) {
      const res = await post(server, headers)
      assert.equal(res.status, 403, res.body)
      assert.equal(JSON.parse(res.body).reason, 'httpsRequired')
    }
    assert.equal((await post(trusting, https)).status, 404, 'vertrauter Proxy mit HTTPS')
    // Lesen bleibt, wie es war
    const { key: reader } = await createKey(s, { name: 'liest' })
    assert.equal((await rawRequest(s.base, { urlPath: '/api/v1/properties', headers: { ...bearer(reader), ...http } })).status, 200)
    // Das eigene Zertifikat genügt
    const res = await httpsFetch(s.base, '/api/v1/readings', { method: 'POST', headers: { ...bearer(await keyOf(s)), 'x-forwarded-for': '10.0.0.9' }, body, ca: serverCa(s.dataDir) })
    assert.equal(res.status, 404, res.body)
  } finally {
    await s.stop()
    await trusting.stop()
  }
})

test('Schreiben: Ein eingespieltes Backup nimmt Ablesung und Vermerk gemeinsam zurück', () => withMeter(async ({ s, meter }) => {
  const key = await writer(s)
  const zip = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
  const body = { meterId: meter.id, date: '2026-06-15', value: 160, sendingId: 'a' }
  assert.equal((await send(s, key, body)).status, 201)
  assert.equal((await restore(s, zip)).status, 200)
  assert.equal((await readingsOf(s)).length, 2)
  assert.equal((await send(s, key, body)).status, 201, 'die Wiederholung holt den Stand nach')
  assert.equal((await readingsOf(s)).length, 3)
}))

// Die feste Grenze: Auch mit jedem Recht ändert ein Schlüssel keine interne Route. api-schnittstelle.test.ts läuft alle ab.
test('Feste Grenze: Schreibbar sind genau die beschriebenen Adressen, und jede ist als schreibend gekennzeichnet', async () => {
  assert.deepEqual([...API_WRITES], WRITES.map((w) => [`/api/v1${w.path}`, w.permission]))
  assert.deepEqual([...API_WRITES.keys()], ['/api/v1/readings', '/api/v1/receipts'])
  for (const a of ACTIONS) assert.equal(a.spec.writes, undefined, a.spec.name)
  const s = await startServer()
  try {
    const key = await writer(s, { permissions: ['read', 'names', 'bank', 'writeReadings', 'addReceipts'] })
    const settings = JSON.stringify(await s.api('/api/settings'))
    for (const [method, urlPath] of [['PUT', '/api/settings'], ['POST', '/api/restore'], ['POST', '/api/auth/password'], ['POST', '/api/access-keys'], ['POST', '/api/readings'], ['POST', '/api/upload'], ['PUT', '/api/v1/readings'], ['DELETE', '/api/v1/readings'],
      ['POST', '/api/v1/readings/'], ['POST', '/API/v1/readings'], ['POST', '/api/v1/settings'], ['POST', '/api/v1/access-keys']] as const) {
      const expected = !urlPath.startsWith('/api/v1/') ? 403 : urlPath.endsWith('/') ? 404 : 405
      assert.equal((await rawRequest(s.base, { method, urlPath, headers: bearer(key), body: '{}' })).status, expected, `${method} ${urlPath}`)
    }
    assert.equal(JSON.stringify(await s.api('/api/settings')), settings)

    const { body: doc } = await call(s, key, '/openapi.json')
    const operations = Object.entries(doc.paths as Record<string, Record<string, any>>).flatMap(([p, item]) => Object.entries(item).map(([method, op]) => ({ p, method, op })))
    const writes = operations.filter((o) => o.method !== 'get')
    assert.deepEqual(writes.map((o) => `${o.method} ${o.p}`), ['post /readings', 'post /receipts'])
    for (const { method, op } of operations) {
      assert.equal(op['x-mietfuchs-writes'] === true, method !== 'get', op.operationId)
      assert.equal(op.description.startsWith('SCHREIBT:'), method !== 'get', op.operationId)
    }
    assert.deepEqual(writes[0]?.op.requestBody.content['application/json'].schema.required, ['meterId', 'date', 'value', 'sendingId'])
    assert.deepEqual(writes[1]?.op.requestBody.content['multipart/form-data'].schema.required, ['sendingId', 'file'])
  } finally {
    await s.stop()
  }
})
