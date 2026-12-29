// Ein KI-Schlüssel gehört zu der Adresse, für die er eingegeben wurde (#1527): Gleich auf welchem Weg eine andere Adresse in
// die Einstellungen kommt, an sie geht er nicht.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import type { AiSlotName, AiStatus } from '../../shared/types.ts'
import { addressId } from '../../shared/aiAddress.ts'
import { openRequest } from '../src/ai/http.ts'
import { type ClientSettings, LONG_TEXT, type Ollama, errorFrom, fakeOllama, ollamaSlot, putAi, putKey, restore, startServerIn, uploadPdf, waitForExit, type Server } from '../testing/api.ts'

const KEY = 'sk-test-geheim-1234567890abcd'
const newDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-'))
const secretsFile = (s: Server) => path.join(s.dataDir, 'secrets.json')
const status = (s: Server, slot: AiSlotName = 'text') => s.api<AiStatus>(`/api/ai/status?slot=${slot}`)
const keyInfo = async (s: Server) => (await s.api<ClientSettings>('/api/settings')).aiKeys
const sawKey = (o: Ollama) => o.requests.some((r) => JSON.stringify(r).includes(KEY))

// Beenden, ohne dass der Ordner verschwindet
async function ended(s: Server): Promise<void> {
  s.child.kill()
  await waitForExit(s.child)
}

async function withTwo(fn: (own: Ollama, other: Ollama, start: (dir?: string, env?: NodeJS.ProcessEnv) => Promise<Server>) => Promise<void>) {
  const own = await fakeOllama({ key: KEY })
  const other = await fakeOllama({ key: KEY })
  const servers: Server[] = []
  try {
    await fn(own, other, async (dir = newDir(), env = {}) => {
      const s = await startServerIn(dir, env)
      servers.push(s)
      return s
    })
  } finally {
    for (const s of servers) await s.stop()
    own.stop()
    other.stop()
  }
}

test('Schlüssel: eine andere Adresse bekommt ihn nicht, weder beim Status noch beim Auslesen, je Platz', async () => {
  await withTwo(async (own, other, start) => {
    const s = await start()
    for (const slot of ['text', 'images'] as const) {
      await putAi(s, { [slot]: ollamaSlot(own.url) })
      assert.equal((await putKey(s, { slot, key: KEY })).status, 200)
      assert.equal((await status(s, slot)).ok, true)
      await putAi(s, { [slot]: ollamaSlot(other.url) })
      const refused = await status(s, slot)
      assert.equal(refused.ok, false)
      assert.match(refused.error ?? '', /verlangt einen Schlüssel/)
      assert.equal((await keyInfo(s))[slot].url, addressId(own.url), 'die Oberfläche erfährt, wozu er gehört')
    }
    assert.equal((await uploadPdf(s, '/api/extract', { text: LONG_TEXT })).status, 502)
    assert.ok(other.requests.length > 0)
    assert.equal(sawKey(other), false)
    // Neu eingegeben gilt er dort
    assert.equal((await putKey(s, { slot: 'text', key: KEY })).status, 200)
    assert.equal((await status(s)).ok, true)
  })
})

test('Schlüssel: anders geschrieben ist es dieselbe Adresse', async () => {
  await withTwo(async (own, _other, start) => {
    const s = await start()
    const port = new URL(own.url).port
    await putAi(s, { text: ollamaSlot(`http://localhost:${port}`) })
    await putKey(s, { slot: 'text', key: KEY })
    await putAi(s, { text: ollamaSlot(`HTTP://LocalHost:${port}/`) })
    assert.equal((await status(s)).ok, true)
  })
  assert.equal(addressId('https://API.Example.com:443/v1//'), addressId(' https://api.example.com/v1'))
  for (const other of ['http://api.example.com/v1', 'https://api.example.com:8443/v1', 'https://api.example.com/v2', 'https://api.example.com.fremd.example/v1', 'https://api.example.com@fremd.example/v1', 'kaputt', '']) {
    assert.notEqual(addressId(other), addressId('https://api.example.com/v1'), other)
  }
})

test('Schlüssel: vor dem Speichern der neuen Adresse eingegeben, gehört er schon zu ihr', async () => {
  await withTwo(async (own, other, start) => {
    const s = await start()
    await putAi(s, { text: ollamaSlot(other.url) })
    assert.equal((await putKey(s, { slot: 'text', key: KEY, url: own.url })).status, 200)
    assert.equal((await status(s)).ok, false)
    assert.equal(sawKey(other), false)
    await putAi(s, { text: ollamaSlot(own.url) })
    assert.equal((await status(s)).ok, true)
    const bad = await putKey(s, { slot: 'text', key: KEY, url: 'ftp://x' })
    assert.equal(bad.status, 400)
    assert.match(await errorFrom(bad), /Adresse/)
  })
})

test('Schlüssel: ein Backup mit anderer Adresse, die alten Felder und die Schnittstelle lenken ihn nicht um', async () => {
  await withTwo(async (own, other, start) => {
    const foreign = await start()
    await putAi(foreign, { text: ollamaSlot(other.url) })
    const zip = Buffer.from(await (await fetch(`${foreign.base}/api/backup`)).arrayBuffer())

    const s = await start()
    await putAi(s, { text: ollamaSlot(own.url) })
    await putKey(s, { slot: 'text', key: KEY })
    assert.equal((await restore(s, zip)).status, 200)
    assert.equal((await s.api<ClientSettings>('/api/settings')).ai?.text.url, other.url)
    assert.equal((await status(s)).ok, false)
    await putAi(s, { text: ollamaSlot(own.url) })
    assert.equal((await status(s)).ok, true, 'an der eigenen Adresse gilt er weiter')
    // Ein Tab von vor #18 schickt nur die alten Felder
    await s.api('/api/settings', { method: 'PUT', body: JSON.stringify({ ollamaUrl: other.url }) })
    assert.equal((await status(s)).ok, false)
    assert.equal(sawKey(other), false)
    // Ein Zugang der Schnittstelle ändert keine Einstellungen
    const access = await s.api<{ key: string }>('/api/access-keys', { method: 'POST', body: JSON.stringify({ name: 'Prüfung', kind: 'program', permissions: ['read'], properties: 'all', expiresOn: null }) })
    for (const urlPath of ['/api/settings', '/api/v1/settings', '/api/ai/key']) {
      const res = await fetch(`${s.base}${urlPath}`, { method: 'PUT', headers: { authorization: `Bearer ${access.key}`, 'content-type': 'application/json' }, body: '{}' })
      assert.ok([403, 404, 405].includes(res.status), `${urlPath}: ${res.status}`)
    }
  })
})

test('Schlüssel von vor dem Update: er gilt weiter für die Adresse, die beim Start eingestellt ist, danach für keine andere', async () => {
  await withTwo(async (own, other, start) => {
    const first = await start()
    await putAi(first, { text: ollamaSlot(own.url) })
    await ended(first)
    fs.writeFileSync(secretsFile(first), JSON.stringify({ text: KEY }))
    const s = await start(first.dataDir)
    assert.equal((await status(s)).ok, true)
    // `text` bleibt der bloße Schlüssel, eine ältere Version liest ihn weiter
    assert.equal(JSON.parse(fs.readFileSync(secretsFile(s), 'utf8')).text, KEY)
    await putAi(s, { text: ollamaSlot(other.url) })
    await ended(s)
    const again = await start(first.dataDir)
    assert.equal((await status(again)).ok, false, 'ein Neustart bindet ihn nicht neu')
    assert.equal(sawKey(other), false)
  })
})

test('Weiterleitung: Mietfuchs folgt ihr nicht, weder unter Node noch mit fetch', async () => {
  const target = await fakeOllama({})
  const forward = http.createServer((_req, res) => { res.writeHead(307, { location: `${target.url}/api/tags` }); res.end() })
  await new Promise<void>((resolve) => forward.listen(0, '127.0.0.1', resolve))
  const url = `http://127.0.0.1:${(forward.address() as AddressInfo).port}`
  const s = await startServerIn(newDir())
  try {
    for (const slot of [ollamaSlot(url), { provider: 'openai', preset: 'openai-compatible', url: `${url}/v1`, model: 'x', vision: null } as const]) {
      await putAi(s, { text: slot })
      await putKey(s, { slot: 'text', key: KEY })
      const refused = await status(s)
      assert.equal(refused.ok, false)
      assert.match(refused.error ?? '', /leitet .*weiter/)
    }
    // Die Programmdatei läuft unter Bun und nimmt fetch
    Reflect.set(globalThis, 'Bun', {})
    try {
      assert.equal((await openRequest(url, { headers: { Authorization: `Bearer ${KEY}` } })).status, 307)
    } finally {
      Reflect.deleteProperty(globalThis, 'Bun')
    }
    assert.equal(target.requests.length, 0)
  } finally {
    await s.stop()
    forward.close()
    target.stop()
  }
})
