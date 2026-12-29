// Was einen dauerhaften Zugang oder ein Geheimnis herausgibt, geht nur von der eigenen Seite aus (#1513), gleich wie Mietfuchs
// läuft und ob ein Passwort gilt: Zugang für andere Programme, Abo-Adresse des Kalenders, Code zum Koppeln.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { AccessKeyList } from '../../shared/accessKeys.ts'
import { hashPassword } from '../src/access.ts'
import { KEYS_FILE } from '../src/api/keys.ts'
import { rawRequest, signIn, startServerIn, type Server } from '../testing/api.ts'
import { keyBody, newDir } from '../testing/apiV1.ts'

type Headers = Record<string, string>
const PROXY = { 'x-forwarded-for': '192.0.2.7' }
// Eine private Adresse (RFC 1918) dieses Rechners. Nie auf allen lauschen: Ein Rechner mit öffentlicher Adresse stünde sonst
// während des Tests ohne Anmeldung im Internet. In der CI gibt es immer eine, dort wird der Fall nie übersprungen.
const lan = Object.values(os.networkInterfaces()).flat()
  .find((i) => i && i.family === 'IPv4' && !i.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(i.address))?.address ?? null
let counter = 0
const createKey = (s: Server, headers: Headers) =>
  rawRequest(s.base, { method: 'POST', urlPath: '/api/access-keys', headers, body: JSON.stringify(keyBody({ name: `Prüfung ${++counter}` })) })
const renewFeed = (s: Server, headers: Headers) => rawRequest(s.base, { method: 'POST', urlPath: '/api/calendar-feed', headers })
const newPairing = (s: Server, headers: Headers) => rawRequest(s.base, { method: 'POST', urlPath: '/api/auth/pairing', headers, body: '{}' })
const keyFile = (s: Server) => path.join(s.dataDir, KEYS_FILE)
const secretsOf = (s: Server) => { try { return fs.readFileSync(path.join(s.dataDir, 'secrets.json'), 'utf8') } catch { return '' } }

// Lokal lauschend mit festgelegtem Passwort: Am Rechner selbst gilt keine Anmeldung, das Koppeln geht über den vertrauten Proxy
async function localWithPassword(env: NodeJS.ProcessEnv = {}): Promise<Server> {
  const dir = newDir()
  const hash = await hashPassword('ein langes Passwort zum Prüfen', { logN: 14 })
  fs.writeFileSync(path.join(dir, 'zugang.json'), JSON.stringify({ version: 1, mode: 'password', instance: 'abc123', hash, changedAt: '2026-12-01T00:00:00.000Z' }))
  return startServerIn(dir, { NKA_TRUST_PROXY: '127.0.0.1', ...env })
}

const FOREIGN: [string, Headers][] = [
  ['fremde Seite', { origin: 'https://fremd.example', 'sec-fetch-site': 'cross-site' }],
  ['anderer Port desselben Rechners', { origin: 'http://localhost:9999', 'sec-fetch-site': 'same-site' }],
  ['fremde Seite, älterer Browser', { origin: 'https://fremd.example' }],
  ['Seite ohne Herkunft', { origin: 'null' }],
  ['fremder Name', { host: 'fremd.example:3001', origin: 'http://fremd.example:3001', 'sec-fetch-site': 'same-origin' }],
  ['fremder Name mit Proxy-Kopfzeilen', { ...PROXY, 'x-forwarded-host': 'fremd.example:3001', host: 'fremd.example:3001', origin: 'http://fremd.example:3001', 'sec-fetch-site': 'same-origin' }],
  ['fremder Name, älterer Browser', { host: 'fremd.example:3001', origin: 'http://fremd.example:3001' }],
]

for (const [label, start] of [
  ['ohne Passwort', () => startServerIn(newDir())],
  ['mit Passwort', () => localWithPassword()],
  ['Docker', () => localWithPassword({ NKA_RUNTIME: 'docker' })],
  ['NKA_AUTH=off', () => startServerIn(newDir(), { NKA_AUTH: 'off' })],
] as const) {
  test(`Eigene Seite: Zugang, Abo-Adresse und Kopplungscode gibt es nur von dort (${label})`, async () => {
    const s = await start()
    const pairs = label === 'mit Passwort' || label === 'Docker'
    try {
      const before = secretsOf(s)
      for (const [what, headers] of FOREIGN) {
        for (const [route, send] of [['Zugang', createKey], ['Abo', renewFeed], ...(pairs ? [['Code', newPairing] as const] : [])] as const) {
          const res = await send(s, headers)
          // Mit Proxy-Kopfzeilen verlangt ein festgelegtes Passwort schon vorher die Anmeldung
          if (pairs && 'x-forwarded-for' in headers) { assert.equal(res.status, 401, `${route}: ${what}`); continue }
          assert.equal(res.status, 403, `${route}: ${what}`)
          if (label === 'ohne Passwort' && route === 'Zugang' && 'x-forwarded-for' in headers) continue
          assert.match(JSON.parse(res.body).error, /NKA_ALLOWED_HOSTS/, `${route}: ${what}`)
        }
      }
      assert.ok(!fs.existsSync(keyFile(s)) || JSON.parse(fs.readFileSync(keyFile(s), 'utf8')).keys.length === 0, 'kein Zugang angelegt')
      assert.equal(secretsOf(s), before, 'die Abo-Adresse ist unverändert')
      // Die Karte sagt es schon vor dem Ausfüllen
      const list = await rawRequest(s.base, { urlPath: '/api/access-keys', headers: { host: 'fremd.example:3001' } })
      assert.match((JSON.parse(list.body) as AccessKeyList).createRefusal ?? '', /fremd\.example/)
      // Die eigene Seite, mit und ohne Sec-Fetch-Site (über HTTP im Heimnetz schickt es kein Browser), und Skripte ohne beides
      const port = new URL(s.base).port
      for (const host of [`127.0.0.1:${port}`, `localhost:${port}`, '192.168.178.20:3001', '[fd00::5]:3001', 'raspberrypi:3001', 'pi.local:3001', 'pi.fritz.box:3001']) {
        for (const headers of [{ host, origin: `http://${host}`, 'sec-fetch-site': 'same-origin' }, { host, origin: `http://${host}` }, { host }] as Headers[]) {
          assert.equal((await createKey(s, headers)).status, 201, JSON.stringify(headers))
          assert.equal((await renewFeed(s, headers)).status, 200, JSON.stringify(headers))
          if (pairs) assert.equal((await newPairing(s, headers)).status, 200, JSON.stringify(headers))
        }
      }
    } finally {
      await s.stop()
    }
  })
}

// Im Container kommt jeder Browser über die Portfreigabe, also nie von Loopback
test('Eigene Seite: Von einer anderen Adresse als Loopback gilt dieselbe Regel (Docker, Heimnetz)', { skip: lan === null && !process.env.CI && 'keine private Adresse außer Loopback' }, async () => {
  assert.ok(lan, 'die CI hat eine private Adresse')
  const s = await startServerIn(newDir(), { NKA_RUNTIME: 'docker', NKA_HOST: lan, NKA_AUTH: 'off' })
  try {
    const port = new URL(s.base).port
    const outside = { ...s, base: `http://${lan}:${port}` } as Server
    for (const extra of [{}, PROXY]) {
      const foreign = { ...extra, host: `fremd.example:${port}`, origin: `http://fremd.example:${port}` }
      for (const send of [createKey, renewFeed]) {
        const res = await send(outside, foreign)
        assert.equal(res.status, 403)
        assert.match(JSON.parse(res.body).error, /fremd\.example.*NKA_ALLOWED_HOSTS/)
      }
      const feed = JSON.parse((await rawRequest(outside.base, { urlPath: '/api/calendar-feed', headers: foreign })).body)
      assert.equal(feed.enabled, false)
      assert.match(feed.createRefusal, /fremd\.example/)
    }
    for (const host of [`${lan}:${port}`, `nas:${port}`, `nas.local:${port}`]) {
      assert.equal((await createKey(outside, { host, origin: `http://${host}` })).status, 201, host)
      assert.equal((await renewFeed(outside, { host, origin: `http://${host}` })).status, 200, host)
    }
  } finally {
    await s.stop()
  }
})

test('Eigene Seite: NKA_ALLOWED_HOSTS gilt weiter, genau, als Endung und mit „*“', async () => {
  for (const [allowed, name, status] of [
    ['mietfuchs.example', 'mietfuchs.example', 201],
    ['.haus.example', 'mietfuchs.haus.example', 201],
    ['*', 'mietfuchs.example', 201],
    ['mietfuchs.example', 'fremd.example', 403],
  ] as const) {
    const s = await startServerIn(newDir(), { NKA_ALLOWED_HOSTS: allowed })
    try {
      assert.equal((await createKey(s, { host: name, origin: `http://${name}` })).status, status, `${allowed}: ${name}`)
      // Der Proxy schreibt den Host um, der Browser nennt den eigenen Namen
      if (status === 201 && allowed !== '*') assert.equal((await createKey(s, { origin: `https://${name}` })).status, 201, `${allowed}: umgeschrieben`)
      // Eine fremde Seite bleibt es auch mit „*“
      assert.equal((await createKey(s, { origin: 'https://fremd.example', 'sec-fetch-site': 'cross-site' })).status, 403)
    } finally {
      await s.stop()
    }
  }
})

test('Eigene Seite: Hinter einem Proxy mit eigenem Namen geht es angemeldet wie bisher, ohne Anmeldung mit eingetragenem Namen', async () => {
  const own = 'mietfuchs.example'
  const shapes: Headers[] = [
    // Name durchgereicht (Caddy), mit und ohne Sec-Fetch-Site
    { ...PROXY, host: own, origin: `https://${own}`, 'sec-fetch-site': 'same-origin' },
    { ...PROXY, host: own, origin: `https://${own}` },
    // Name umgeschrieben (nginx)
    { ...PROXY, 'x-forwarded-host': own, origin: `https://${own}` },
    { ...PROXY, origin: `https://${own}`, 'sec-fetch-site': 'same-origin' },
  ]
  for (const env of [{ NKA_HOST: '0.0.0.0', NKA_RUNTIME: 'docker' }, { NKA_HOST: '0.0.0.0' }, { NKA_AUTH: 'off' }, { NKA_AUTH: 'off', NKA_ALLOWED_HOSTS: own }] as NodeJS.ProcessEnv[]) {
    const s = await startServerIn(newDir(), env)
    try {
      const cookie: Headers = env.NKA_AUTH === 'off' ? {} : { cookie: (await signIn(s)).cookie }
      for (const headers of shapes) {
        // Ohne Sitzung zeigt nur der eingetragene Name, dass der durchgereichte der eigene ist
        const unknown = env.NKA_AUTH === 'off' && !env.NKA_ALLOWED_HOSTS && headers.host === own
        assert.equal((await createKey(s, { ...headers, ...cookie })).status, unknown ? 403 : 201, JSON.stringify([env, headers]))
        assert.equal((await renewFeed(s, { ...headers, ...cookie })).status, unknown ? 403 : 200, JSON.stringify([env, headers]))
      }
      // Ein Proxy auf demselben Rechner ohne Proxy-Kopfzeilen: Die Sitzung zeigt, dass es die eigene Seite ist
      if (cookie.cookie) assert.equal((await createKey(s, { ...cookie, host: own, origin: `https://${own}`, 'sec-fetch-site': 'same-origin' })).status, 201)
      assert.equal((await createKey(s, { ...PROXY, ...cookie, host: own, origin: 'https://fremd.example', 'sec-fetch-site': 'cross-site' })).status, 403)
    } finally {
      await s.stop()
    }
  }
})

test('Eigene Seite: Im Programmfenster bleibt das Anlegen, wie es ist', async () => {
  const windowKey = 'w'.repeat(43)
  const s = await startServerIn(newDir(), { NKA_RUNTIME: 'desktop', NKA_WINDOW_KEY: windowKey })
  try {
    const window = { origin: s.base, 'sec-fetch-site': 'same-origin', 'x-mietfuchs-window': windowKey }
    assert.equal((await createKey(s, window)).status, 201)
    assert.equal((await renewFeed(s, window)).status, 200)
    assert.equal((await createKey(s, { ...window, origin: 'https://fremd.example', 'sec-fetch-site': 'cross-site' })).status, 403)
  } finally {
    await s.stop()
  }
})
