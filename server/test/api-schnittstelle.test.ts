// Die Schnittstelle /api/v1 (#1244) gegen den echten Server: Tür, Verwaltung der Zugänge, Objektgrenze, Zahlen gegen die
// interne Route, OpenAPI gegen echte Antworten. Was ohne das Recht auf Namen fehlt, prüft api-schnittstelle-namen.test.ts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import AdmZip from 'adm-zip'
import * as z from 'zod'
import { KEY_PERMISSIONS, type AccessKeyList } from '../../shared/accessKeys.ts'
import type { Settlement } from '../../shared/types.ts'
import { archive, besideServer, errorFrom, jsonOf, rawRequest, restore, serverRoot, signIn, startServer, startServerIn, TEST_PASSWORD, setupCode, sessionOf, withProperties, type Server } from '../testing/api.ts'
import { bearer, call, crawl, createKey, keyBody, newDir, startFixture } from '../testing/apiV1.ts'
import { loadFixtures } from '../testing/fixtures.ts'
import { API_WRITES } from '../src/access.ts'
import { ACTIONS } from '../src/api/actions.ts'
import { KEYS_FILE, newKey } from '../src/api/keys.ts'
import { WRITES } from '../src/api/writes.ts'

const NETWORK = { NKA_HOST: '0.0.0.0' }
const sources = (): Map<string, string> => new Map(fs.globSync('src/**/*.ts', { cwd: serverRoot }).map((f) => [f, fs.readFileSync(path.join(serverRoot, f), 'utf8')]))

// Alle internen Routen aus dem Quelltext, die Parameter mit einem Wert gefüllt
function internalRoutes(): { method: string, path: string }[] {
  const out = new Map<string, { method: string, path: string }>()
  for (const [file, text] of sources()) {
    for (const [, method = '', , route = ''] of text.matchAll(/\bapp\.(get|post|put|patch|delete)\(\s*(['`])([^'`]+)\2/g)) {
      const filled = route.replaceAll('${coll}', 'units').replaceAll(/:\w+/g, 'x').replaceAll(/\/\*\w*/g, '/x')
      assert.ok(!filled.includes('$'), `${file}: ${route} kennt dieser Test nicht`)
      // Die schreibenden Adressen der Schnittstelle prüft api-schnittstelle-schreiben.test.ts
      if (/^\/(api|uploads|healthz)/.test(filled) && !API_WRITES.has(filled)) out.set(`${method} ${filled}`, { method: method.toUpperCase(), path: filled })
    }
  }
  return [...out.values()]
}

test('Schnittstelle: Ein Schlüssel öffnet keine interne Route, auch ohne Passwort am eigenen Rechner', async () => {
  const routes = internalRoutes()
  assert.ok(routes.length > 250, `nur ${routes.length} Routen gefunden`)
  assert.ok(routes.some((r) => r.path === '/api/backup') && routes.some((r) => r.path === '/api/auth/login') && routes.some((r) => r.path === '/api/access-keys'))
  const s = await startServer()
  try {
    const { key } = await createKey(s, { permissions: [...KEY_PERMISSIONS] })
    const sent = [...routes, { method: 'GET', path: '/uploads/x.pdf' }, { method: 'GET', path: '/healthz' }, { method: 'GET', path: '/api/unbekannt' }]
    for (const token of [key, newKey()]) {
      for (const { method, path: urlPath } of sent) {
        const res = await rawRequest(s.base, { method, urlPath, headers: bearer(token) })
        assert.equal(res.status, 403, `${method} ${urlPath}`)
        if (method !== 'HEAD') assert.match(res.body, /nur unter \/api\/v1/, `${method} ${urlPath}`)
      }
    }
    // Ohne Schlüssel geht dieselbe Route wie bisher
    assert.equal((await fetch(`${s.base}/api/units`)).status, 200)
  } finally {
    await s.stop()
  }
})

test('Schnittstelle: Ohne Schlüssel keine Daten, auch nicht mit Sitzung oder am eigenen Rechner', async () => {
  const s = await startServerIn(newDir(), { ...NETWORK, NKA_ALLOWED_HOSTS: 'mietfuchs.example' })
  try {
    // Vor dem Festlegen eines Passworts bleibt die Tür zu
    for (const headers of [{}, bearer(newKey())]) {
      const before = await fetch(`${s.base}/api/v1/properties`, { headers })
      assert.equal(before.status, 401)
      assert.equal((await jsonOf<{ setup?: boolean }>(before)).setup, true)
    }
    const signed = await signIn(s)
    const withSession = await signed.fetch('/api/v1/properties')
    assert.equal(withSession.status, 401)
    assert.match(await errorFrom(withSession), /braucht einen Schlüssel/)
    assert.equal(withSession.headers.get('www-authenticate'), 'Bearer')
    assert.equal(withSession.headers.get('cache-control'), 'no-store')
    // Verwalten nur mit Sitzung
    assert.equal((await fetch(`${s.base}/api/access-keys`)).status, 401)
    const { key, entry } = await createKey(s, {}, { cookie: signed.cookie })
    const ok = await fetch(`${s.base}/api/v1/properties`, { headers: bearer(key) })
    assert.equal(ok.status, 200)
    assert.equal(ok.headers.get('cache-control'), 'no-store')
    assert.equal(ok.headers.get('access-control-allow-origin'), null)
    // Schlüssel und Sitzung zusammen öffnen keine interne Route
    assert.equal((await signed.fetch('/api/units', { headers: bearer(key) })).status, 403)
    // Jede andere Schreibweise des Pfads bleibt zu
    for (const urlPath of ['/API/v1/properties', '/api/V1/properties', '//api/v1/properties', '/api//v1/properties', '/api/v1//properties', '/api/v1/properties/', '/api/%761/properties', '/api/v1/../units', '/api/v1/./properties', '/api/v1/..%2Funits', '/api/v1/%2e%2e/units', '/api/v1x/properties', '/api/v11']) {
      const res = await rawRequest(s.base, { urlPath, headers: bearer(key) })
      assert.equal(res.status, urlPath.startsWith('/api/v1/') ? 404 : 403, urlPath)
      assert.equal((await rawRequest(s.base, { urlPath })).status, 401, urlPath)
    }
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) assert.equal((await rawRequest(s.base, { method, urlPath: '/api/v1/properties', headers: bearer(key), body: '{}' })).status, 405, method)
    // Fremder Host: vor allem anderen abgelehnt
    assert.equal((await rawRequest(s.base, { urlPath: '/api/v1/properties', headers: { ...bearer(key), host: 'boese.example' } })).status, 403)
    // Widerrufen wirkt sofort
    assert.equal((await signed.fetch(`/api/access-keys/${entry.id}`, { method: 'DELETE' })).status, 200)
    assert.equal((await call(s, key, '/properties')).status, 401)
  } finally {
    await s.stop()
  }
})

test('Schnittstelle: Ein angemeldeter Browser schreibt nichts über /api/v1', async () => {
  const s = await startServer()
  try {
    const { key } = await createKey(s)
    for (const headers of [{}, { authorization: 'Basic abc' }] as Record<string, string>[]) {
      const res = await rawRequest(s.base, { method: 'POST', urlPath: '/api/v1/properties', headers, body: '{}' })
      assert.equal(res.status, 405)
      assert.equal(res.headers.allow, 'GET, HEAD')
    }
    assert.equal((await fetch(`${s.base}/api/v1/properties`)).status, 401, 'auch am eigenen Rechner ohne Passwort')
    const head = await fetch(`${s.base}/api/v1/properties`, { method: 'HEAD', headers: bearer(key) })
    assert.equal(head.status, 200)
  } finally {
    await s.stop()
  }
})

test('Schnittstelle: Ungültige Schlüssel werden gebremst, gültige nie, und im Protokoll steht keiner', async () => {
  const s = await startServer()
  try {
    const { key } = await createKey(s)
    const wrong = newKey()
    const statuses: number[] = []
    for (let i = 0; i < 7; i++) statuses.push((await call(s, wrong, '/properties')).status)
    assert.deepEqual(statuses.slice(0, 4), [401, 401, 401, 401])
    assert.ok(statuses.includes(429), statuses.join())
    const waiting = await fetch(`${s.base}/api/v1/properties`, { headers: bearer(wrong) })
    if (waiting.status === 429) assert.ok(Number(waiting.headers.get('retry-after')) >= 1)
    assert.equal((await call(s, key, '/properties')).status, 200)
    const log = String(s.output()) + String(s.errorOutput())
    assert.match(log, /Ein ungültiger Schlüssel von/)
    assert.ok(!log.includes(wrong) && !log.includes(key))
  } finally {
    await s.stop()
  }
})

test('Zugänge: anlegen, auflisten, widerrufen; verwalten nicht aus dem Netz ohne Anmeldung', async () => {
  const s = await startServer()
  try {
    const { key } = await createKey(s, { name: 'Tabelle', kind: 'ai', permissions: ['read', 'bank'] })
    const list = await s.api<AccessKeyList>('/api/access-keys')
    assert.equal(list.createRefusal, null)
    assert.deepEqual(list.keys.map((k) => [k.name, k.kind, k.permissions, k.lastUsedAt]), [['Tabelle', 'ai', ['read', 'bank'], null]])
    await call(s, key, '/properties')
    assert.notEqual((await s.api<AccessKeyList>('/api/access-keys')).keys[0]?.lastUsedAt, null)
    assert.ok(!JSON.stringify(await s.api('/api/access-keys')).includes(key))
    // Über einen Proxy ist niemand „am Rechner selbst“
    const viaProxy = { 'x-forwarded-for': '192.0.2.7' }
    const refused = await fetch(`${s.base}/api/access-keys`, { method: 'POST', headers: { 'content-type': 'application/json', ...viaProxy }, body: JSON.stringify(keyBody({ name: 'fremd' })) })
    assert.equal(refused.status, 403)
    const seen = await jsonOf<AccessKeyList>(await fetch(`${s.base}/api/access-keys`, { headers: viaProxy }))
    assert.deepEqual(seen.keys, [])
    assert.ok(seen.createRefusal)
    const id = list.keys[0]?.id ?? ''
    assert.equal((await fetch(`${s.base}/api/access-keys/${id}`, { method: 'DELETE', headers: viaProxy })).status, 403)
    assert.equal((await fetch(`${s.base}/api/access-keys/${id}`, { method: 'DELETE' })).status, 200)
    assert.equal((await fetch(`${s.base}/api/access-keys/${id}`, { method: 'DELETE' })).status, 404)
  } finally {
    await s.stop()
  }
})

test('Zugänge: Im Programmfenster legt nur an, wer am Rechner sitzt; widerrufen geht auch angemeldet', async () => {
  const windowKey = 'w'.repeat(43)
  const s = await startServerIn(newDir(), { NKA_RUNTIME: 'desktop', NKA_HOST: '0.0.0.0', NKA_WINDOW_KEY: windowKey })
  try {
    const res = await fetch(`${s.base}/api/auth/setup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: setupCode(s.dataDir), password: TEST_PASSWORD }) })
    const cookie = sessionOf(res)
    const { entry } = await createKey(s, {}, { cookie })
    // Mit Proxy-Kopfzeile gilt dieselbe Sitzung als Gerät von außen
    const outside = { cookie, 'x-forwarded-for': '192.0.2.7', 'content-type': 'application/json' }
    const refused = await fetch(`${s.base}/api/access-keys`, { method: 'POST', headers: outside, body: JSON.stringify(keyBody({ name: 'Handy' })) })
    assert.equal(refused.status, 403)
    assert.match(await errorFrom(refused), /nur am Rechner/)
    assert.equal((await fetch(`${s.base}/api/access-keys/${entry.id}`, { method: 'DELETE', headers: outside })).status, 200)
  } finally {
    await s.stop()
  }
})

test('Schnittstelle: Die Objektgrenze gilt für jede Aktion und jeden Verweis, die Antwort verrät das andere Objekt nicht', async () => {
  const s = await startFixture('0.28.0+heizung')
  try {
    const all = await createKey(s, { name: 'alle' })
    const [first, second] = (await call(s, all.key, '/properties')).body.properties
    const { key } = await createKey(s, { name: 'eins', properties: [first.id] })
    assert.deepEqual((await call(s, key, '/properties')).body.properties.map((p: { id: string }) => p.id), [first.id])
    const foreignTenancy = (await call(s, all.key, `/properties/${second.id}/tenancies`)).body.tenancies[0].id
    // Jeder Abruf, der mit allen Objekten etwas liefert, auch der Aktionen, die noch dazukommen
    const outside = (await crawl(s, all.key, [2024])).filter((a) => a.path.startsWith(`/properties/${second.id}/`))
    assert.ok(outside.length >= 4)
    for (const { path: own } of outside) {
      const foreign = await call(s, key, own)
      const missing = await call(s, key, own.replace(second.id, 'gibt-es-nicht'))
      assert.equal(foreign.status, 404, own)
      assert.equal(foreign.text, missing.text, own)
    }
    const across = await call(s, key, `/properties/${first.id}/settlements/2024/statements/${foreignTenancy}`)
    assert.equal(across.status, 404)
    assert.ok(!(await crawl(s, key, [2024, 2025])).some((a) => a.text.includes(second.id) || a.text.includes(foreignTenancy)))
    // Bezeichnungen zählen je Zugang ab A
    const { key: other } = await createKey(s, { name: 'zwei', properties: [second.id] })
    assert.equal((await call(s, other, `/properties/${second.id}/tenancies`)).body.tenancies[0].tenantName, 'Mieter A')
  } finally {
    await s.stop()
  }
})

test('Schnittstelle: Eingabefehler sind deutsche Sätze und wiederholen nie, was geschickt wurde', async () => {
  await withProperties(async (s, b) => {
    const { key } = await createKey(s)
    const cases: [string, number, RegExp][] = [
      [`/properties/${b.id}/settlements/Weber`, 400, /JJJJ-MM/],
      [`/properties/${b.id}/settlements/2025-13`, 400, /JJJJ-MM/],
      [`/properties/${b.id}/settlements/2025-05`, 404, /beginnt/],
      [`/properties/${b.id}/units?name=Weber`, 400, /nicht kennt/],
      [`/properties/${b.id}/settlements/2025/statements/Weber`, 404, /keine Abrechnung/],
      ['/Weber', 404, /openapi\.json/],
    ]
    for (const [urlPath, status, pattern] of cases) {
      const res = await call(s, key, urlPath)
      assert.equal(res.status, status, `${urlPath}: ${res.text}`)
      assert.match(res.body.error, pattern)
      assert.ok(!res.text.includes('Weber'), res.text)
    }
  })
})

// ---------- Zahlen ----------
// Was die Mieter tragen, der Vermieter trägt und noch offen ist, ergibt die Gesamtkosten, auch mit Umsatzsteuer
const assertSumsUp = (b: any, at: string): void => {
  const tenants = b.statements.reduce((a: number, t: any) => a + t.costsCents - t.vatAddedCents + t.inputVatDeductedCents, 0)
  assert.equal(tenants + b.landlord.totalShareCents + b.undistributed.reduce((a: number, u: any) => a + u.amountCents, 0), b.totalCostsCents, at)
}
async function assertSameNumbers(s: Server, key: string, years: readonly number[]): Promise<number> {
  let compared = 0
  for (const a of await crawl(s, key, years)) {
    assert.equal(a.status, 200, `${a.path}: ${a.text}`)
    const [, propertyId, period, tenancyId] = /^\/properties\/([^/]+)\/settlements\/([^/]+)(?:\/statements\/(.+))?$/.exec(a.path) ?? []
    if (!propertyId || !period) continue
    const internal = await jsonOf<Settlement>(await fetch(`${s.base}/api/settlement/${period}?property=${propertyId}`))
    const b = a.body
    if (tenancyId === undefined) {
      assert.equal(b.totalCostsCents, internal.totalCostsCents, a.path)
      assert.equal(b.landlord.totalShareCents, internal.landlord.totalCents, a.path)
      assert.deepEqual(b.landlord.rows.map((r: any) => [r.costItemId, r.totalCents, r.shareCents]), internal.landlord.rows.map((r) => [r.costItemId, r.totalCents, r.shareCents]), a.path)
      assert.deepEqual(b.statements.map((t: any) => [t.tenancyId, t.prepaymentCents, 0 - t.tenantOwesCents]), internal.statements.map((t) => [t.tenancyId, t.prepaymentCents, t.balanceCents]), a.path)
      assert.equal(b.closed, internal.closed !== null)
      assertSumsUp(b, a.path)
      assert.equal(b.deadline, internal.deadline)
    } else {
      const st = internal.statements.find((x) => x.tenancyId === tenancyId) ?? assert.fail(a.path)
      assert.deepEqual([b.totalShareCents, b.prepaymentCents, 0 - b.tenantOwesCents, b.from, b.to], [st.totalShareCents, st.prepaymentCents, st.balanceCents, st.periodStart, st.periodEnd], a.path)
      assert.deepEqual(b.rows.map((r: any) => [r.costItemId, r.totalCents, r.shareCents, r.key]), st.rows.map((r) => [r.costItemId, r.totalCents, r.shareCents, r.key ?? null]), a.path)
      assert.equal(b.costsCents - b.prepaymentCents, b.tenantOwesCents, a.path)
      assert.equal(b.totalShareCents - b.inputVatDeductedCents + b.vatAddedCents, b.costsCents, a.path)
      compared += st.rows.length
    }
  }
  return compared
}

test('Schnittstelle: Die Abrechnung gleicht der internen Route auf den Cent, über den Prüfkatalog', async () => {
  const s = await startServer()
  try {
    let rows = 0
    // Die Bestände, die sich im Rechenweg am meisten unterscheiden; jedes Einspielen kostet Sekunden
    for (const f of loadFixtures().filter((x) => /^F(02|04|05|07|10|11)-/.test(x.name))) {
      const restored = await restore(s, archive({}, f.db()))
      assert.equal(restored.status, 200, `${f.name}: ${JSON.stringify(restored.body)}`)
      const { key, entry } = await createKey(s, { name: f.name })
      rows += await assertSameNumbers(s, key, [f.year])
      await fetch(`${s.base}/api/access-keys/${entry.id}`, { method: 'DELETE' })
    }
    assert.ok(rows > 15, `nur ${rows} Zeilen verglichen`)
  } finally {
    await s.stop()
  }
})

for (const fixture of ['0.13.1', '0.19.0+heizung', '0.28.0', '0.28.0+heizung']) {
  test(`Schnittstelle: Zahlen und OpenAPI am Bestand der Version ${fixture}, offen und abgeschlossen`, async () => {
    const s = await startFixture(fixture)
    try {
      const { key } = await createKey(s)
      assert.ok(await assertSameNumbers(s, key, [2023, 2024, 2025]) > 5)
      const { key: full } = await createKey(s, { name: 'alles', permissions: ['read', 'names', 'bank'] })
      const { body: doc } = await call(s, key, '/openapi.json')
      assert.equal(doc.openapi, '3.1.0')
      assert.deepEqual(Object.keys(doc.paths), [...ACTIONS.map((a) => a.spec), ...WRITES].map((x) => x.path))
      const closed: boolean[] = []
      for (const a of [...await crawl(s, key, [2023, 2024, 2025]), ...await crawl(s, full, [2023, 2024, 2025])]) {
        const schema = doc.paths[a.template].get.responses['200'].content['application/json'].schema
        const local = JSON.parse(JSON.stringify({ ...schema, $defs: doc.components.schemas }).replaceAll('#/components/schemas/', '#/$defs/'))
        const checked = z.safeParse(z.fromJSONSchema(local), a.body)
        assert.ok(checked.success, `${a.path}: ${checked.error?.message}`)
        if (a.body.closed !== undefined) closed.push(a.body.closed)
      }
      assert.ok(closed.includes(true) && closed.includes(false))
    } finally {
      await s.stop()
    }
  })
}

// ---------- Datei und Backup ----------
test('Zugänge: weder im Backup noch in der Datenbank, und ein eingespieltes Backup macht einen widerrufenen nicht wieder gültig', async () => {
  const s = await startServer()
  try {
    const { key, entry } = await createKey(s, { name: 'Widerrufener Zugang' })
    const zip = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
    const { keyHash } = JSON.parse(fs.readFileSync(path.join(s.dataDir, KEYS_FILE), 'utf8')).keys[0]
    const entries = new AdmZip(zip).getEntries()
    assert.ok(entries.length > 0)
    for (const e of entries) {
      assert.ok(!e.entryName.includes('schnittstelle'), e.entryName)
      for (const secret of [key, keyHash, 'Widerrufener Zugang']) assert.ok(!e.getData().includes(secret), e.entryName)
    }
    // Ein Backup, in das jemand die Datei gelegt hat, bringt sie nicht mit
    const forged = new AdmZip(zip)
    forged.addFile(KEYS_FILE, fs.readFileSync(path.join(s.dataDir, KEYS_FILE)))
    assert.equal((await fetch(`${s.base}/api/access-keys/${entry.id}`, { method: 'DELETE' })).status, 200)
    await restore(s, forged.toBuffer())
    assert.equal((await call(s, key, '/properties')).status, 401)
    assert.deepEqual((await s.api<AccessKeyList>('/api/access-keys')).keys, [])
    // Umgekehrt überlebt ein gültiger das Einspielen
    const { key: kept } = await createKey(s, { name: 'bleibt' })
    assert.equal((await restore(s, zip)).status, 200)
    assert.equal((await call(s, kept, '/properties')).status, 200)
  } finally {
    await s.stop()
  }
})

test('Schnittstelle: Ein umgezogener Datenordner gibt nichts mehr heraus und nennt den neuen Ort nicht', async () => {
  const s = await startServer()
  try {
    const { key } = await createKey(s)
    fs.writeFileSync(path.join(s.dataDir, 'umgezogen.json'), JSON.stringify({ version: 1, movedTo: '/home/weber/Mietfuchs', at: new Date().toISOString() }))
    const res = await call(s, key, '/properties')
    assert.equal(res.status, 423)
    assert.ok(!res.text.includes('weber'))
  } finally {
    await s.stop()
  }
})

// ---------- Wächter ----------
// Die beiden schreibenden Routen (#1247) stehen in index.ts, damit die Wächter des Verlaufs sie sehen (journal-routes.test.ts)
test('Wächter: In server/src/api schreibt nichts, und der Router kennt nur GET', () => {
  const files = [...sources()].filter(([f]) => f.startsWith(`src${path.sep}api${path.sep}`))
  assert.ok(files.length >= 8, 'server/src/api fehlt')
  for (const [file, text] of files) {
    const code = text.replaceAll(/^\s*\/\/.*$/gm, '')
    assert.ok(!/\bwriteData\b|\bsaveSettings\b|\b(db|tx|database)\.\w+\(/.test(code), `${file} schreibt oder greift auf die Datenbank zu: Dann braucht die Route einen Satz im Verlauf (journalRoutes.ts)`)
    assert.ok(!/\brouter\.(post|put|patch|delete|all)\(/.test(code), `${file}: nur GET`)
    // Werte aus der Datenbank kommen nur über die gereichte Quelle
    for (const [, from] of code.matchAll(/^import (?!type\b)[^\n]*from '(\.\.\/db\/[^']+|\.\.\/dataAccess\.ts)'/gm)) assert.fail(`${file} liest ${from} an der Quelle vorbei`)
  }
})

// Bedienprüfung M1: Ein laufendes Jahr ohne Kosten las sich als fertige Abrechnung mit einem Guthaben in Höhe aller Vorauszahlungen
test('Schnittstelle: Was noch kein Ergebnis hat, ist ein Entwurf mit Grund, eine abgeschlossene Abrechnung nie', async () => {
  const s = await startFixture('0.28.0')
  try {
    const { key } = await createKey(s)
    const standOf = async (propertyId: string, period: string) => {
      const res = await call(s, key, `/properties/${propertyId}/settlements/${period}`)
      assert.equal(res.status, 200, res.text)
      const first = res.body.statements[0]
      if (first) {
        const one = await call(s, key, `/properties/${propertyId}/settlements/${period}/statements/${first.tenancyId}`)
        assert.deepEqual([one.body.draft, one.body.draftReasons], [res.body.draft, res.body.draftReasons], 'beide Aktionen sagen dasselbe')
      }
      return { ...res.body, closed: res.body.closed } as { draft: boolean, draftReasons: string[], closed: boolean, statements: { tenantOwesCents: number }[] }
    }
    const kinds = new Set<string>()
    for (const p of (await call(s, key, '/properties')).body.properties) {
      const next = `${Number(p.currentPeriod.key.slice(0, 4)) + 1}${p.currentPeriod.key.slice(4)}`
      for (const period of [p.currentPeriod.key, next]) {
        const running = await standOf(p.id, period)
        assert.equal(running.draft, true, period)
        assert.ok(running.draftReasons.includes('running') && running.draftReasons.includes('noCosts'), `${period}: ${running.draftReasons.join()}`)
      }
      for (const year of [2022, 2023, 2024, 2025]) {
        const stand = await standOf(p.id, `${year}${p.currentPeriod.key.slice(4)}`)
        assert.equal(stand.draft, stand.draftReasons.length > 0)
        assert.ok(!stand.draftReasons.includes('running'), String(year))
        if (stand.closed) assert.deepEqual(stand.draftReasons, [])
        kinds.add(stand.closed ? 'closed' : stand.draftReasons.join('+') || 'ready')
      }
    }
    assert.ok(kinds.has('closed') && kinds.has('noCosts') && kinds.has('ready'), [...kinds].join(', '))
  } finally {
    await s.stop()
  }
})

// ---------- Umsatzsteuer ----------
test('Schnittstelle: Mit Umsatzsteuer sagt jeder Betrag, ob er netto oder brutto ist', async () => {
  const s = await startServerIn(newDir(), { NKA_TEST_TODAY: '2027-01-15' })
  try {
    const send = async <T>(method: string, url: string, body: unknown): Promise<T> => {
      const res = await fetch(`${s.base}${url}`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      assert.ok(res.ok, `${url}: ${res.status} ${await res.clone().text()}`)
      return jsonOf<T>(res)
    }
    await send('PUT', '/api/settings', { vatStatus: [{ from: '2025-01-01', status: 'regular' }] })
    const unit = await send<{ id: string, propertyId: string }>('POST', '/api/units', { name: 'Laden', areaM2: 100, participates: true, kind: 'gewerbe' })
    const flat = await send<{ id: string }>('POST', '/api/units', { name: 'EG', areaM2: 100, participates: true, kind: 'wohnung' })
    const base = { persons: 1, start: '2025-01-01', end: null, prepaymentOverrides: {} }
    const shop = await send<{ id: string }>('POST', '/api/tenancies', { ...base, unitId: unit.id, tenantName: 'Korn', prepayments: [{ from: '2025-01', monthlyCents: 35700 }], baseRents: [{ from: '2025-01', monthlyCents: 119000 }],
      vat: [{ from: '2025-01', treatment: 'opted', onTop: 'yes', amountsBasis: 'gross', optedAreaM2: null, endReason: null, consentOn: null }] })
    const home = await send<{ id: string }>('POST', '/api/tenancies', { ...base, unitId: flat.id, tenantName: 'Muster', prepayments: [{ from: '2025-01', monthlyCents: 15000 }], baseRents: [] })
    await send('PUT', `/api/tenancies/${shop.id}/vat-convert`, { from: '2025-01' })
    await send('POST', '/api/costItems', { period: '2025-01', category: 'Hauswart', description: 'Hauswart', amountCents: 952000, key: 'area', inputVatCents: 152000 })

    const { key } = await createKey(s)
    const list = async (): Promise<any[]> => (await call(s, key, `/properties/${unit.propertyId}/tenancies`)).body.tenancies
    const of = (all: any[], id: string) => all.find((t) => t.id === id)
    assert.deepEqual(of(await list(), shop.id).prepayments, [{ from: '2025-01', monthlyCents: 30000, basis: 'net' }])
    assert.deepEqual(of(await list(), shop.id).baseRents, [{ from: '2025-01', monthlyCents: 100000, basis: 'net' }])
    assert.deepEqual(of(await list(), home.id).prepayments, [{ from: '2025-01', monthlyCents: 15000, basis: null }], 'ohne Umsatzsteuer keine Angabe')

    const at = async (id: string) => (await call(s, key, `/properties/${unit.propertyId}/settlements/2025-01/statements/${id}`)).body
    const internal = (await jsonOf<Settlement>(await fetch(`${s.base}/api/settlement/2025-01?property=${unit.propertyId}`))).statements.find((x) => x.tenancyId === shop.id) ?? assert.fail()
    const st = await at(shop.id)
    assert.deepEqual([st.costsCents, st.prepaymentCents], [476000, 428400], 'brutto')
    // Anteil 4.760 € brutto, davon 760 € Vorsteuer ab, 760 € Umsatzsteuer dazu
    assert.deepEqual([st.totalShareCents, st.inputVatDeductedCents, st.vatAddedCents, st.vatCents], [476000, 76000, 76000, 76000])
    assert.deepEqual([(await at(home.id)).inputVatDeductedCents, (await at(home.id)).vatAddedCents, (await at(home.id)).vatCents], [0, 0, 0])
    assertSumsUp((await call(s, key, `/properties/${unit.propertyId}/settlements/2025-01`)).body, 'mit Umsatzsteuer')
    assert.deepEqual([st.suggestedMonthlyCents, st.suggestedMonthlyBasis], [internal.suggestedMonthlyCents, 'net'])
    assert.equal(internal.prepaymentBasis, 'net')
    assert.equal((await at(home.id)).suggestedMonthlyBasis, null)

    // Endet die Option, gilt derselbe Betrag ab dann brutto: eine eigene Stufe, sonst läse man ihn weiter als netto
    const stored = (await jsonOf<any[]>(await fetch(`${s.base}/api/tenancies`))).find((t) => t.id === shop.id)
    await send('PUT', `/api/tenancies/${shop.id}`, { ...stored, vat: [...stored.vat, { from: '2026-07', treatment: 'exempt', onTop: 'no', amountsBasis: 'net', optedAreaM2: null, endReason: 'withdrawn', consentOn: null }] })
    assert.deepEqual(of(await list(), shop.id).prepayments, [{ from: '2025-01', monthlyCents: 30000, basis: 'net' }, { from: '2026-07', monthlyCents: 30000, basis: 'gross' }])
  } finally {
    await s.stop()
  }
})

test('Schnittstelle: Eine Pauschale steht mit Betrag da, ein fehlender Vorschlag ist null und nicht 0', async () => {
  const s = await startFixture('0.28.0')
  try {
    const c = await besideServer(s.dataDir)
    const id = String(c.rows("SELECT id FROM tenancies WHERE \"end\" IS NULL LIMIT 1")[0]?.[0])
    c.exec(`UPDATE tenancies SET cost_model = 'flatRate' WHERE id = '${id}'`)
    c.exec(`INSERT INTO flat_rates (tenancy_id, "from", monthly_cents) VALUES ('${id}', '2025-01', 15000)`)
    c.close()
    const { key } = await createKey(s)
    const answers = await crawl(s, key, [2023, 2024, 2025, 2026])
    const tenancy = answers.flatMap((a) => a.body.tenancies ?? []).find((t: any) => t.id === id)
    assert.deepEqual([tenancy.costModel, tenancy.flatRates], ['flatRate', [{ from: '2025-01', monthlyCents: 15000, basis: null }]])
    const suggestions = answers.filter((a) => a.path.includes('/statements/')).map((a) => a.body.suggestedMonthlyCents)
    assert.ok(suggestions.includes(null) && suggestions.some((x) => x > 0) && !suggestions.includes(0), suggestions.join())
  } finally {
    await s.stop()
  }
})

test('Schnittstelle: Ein festgeschriebener Stand mit unbekannten Werten gibt den Satz dazu, keinen Fehler 500', async () => {
  const s = await startFixture('0.28.0')
  try {
    const c = await besideServer(s.dataDir)
    const [rowid, propertyId, period, stand] = c.rows('SELECT rowid, property_id, period, settlement FROM closed_settlements LIMIT 1')[0] ?? assert.fail()
    const next = JSON.parse(String(stand))
    next.landlord.rows.push({ ...next.statements[0].rows[0], landlordParts: [{ reason: 'spaeter', cents: 1 }] })
    c.exec(`UPDATE closed_settlements SET settlement = '${JSON.stringify(next).replaceAll("'", "''")}' WHERE rowid = ${String(rowid)}`)
    c.close()
    const { key } = await createKey(s)
    const res = await call(s, key, `/properties/${String(propertyId)}/settlements/${String(period)}`)
    assert.equal(res.status, 409, res.text)
    assert.match(res.body.error, /anderen Version/)
  } finally {
    await s.stop()
  }
})

test('Schnittstelle: Ein Stellplatz als eigener Posten steht mit Miete da, seine Bezeichnung nur mit Namensrecht', async () => {
  const s = await startFixture('0.28.0')
  try {
    const c = await besideServer(s.dataDir)
    const [first, second] = c.rows('SELECT id FROM tenancies ORDER BY id LIMIT 2').map(([id]) => String(id))
    c.exec(`INSERT INTO tenancy_parking (tenancy_id, mode, label) VALUES ('${first}', 'separate', 'Garage Weber'), ('${second}', 'included', 'Hof Weber')`)
    c.exec(`INSERT INTO parking_rents (tenancy_id, "from", monthly_cents) VALUES ('${first}', '2025-01', 6000)`)
    c.close()
    const list = async (permissions: ('read' | 'names')[]) => {
      const { key } = await createKey(s, { name: permissions.join(), permissions })
      const all: any[] = []
      for (const p of (await call(s, key, '/properties')).body.properties) all.push(...(await call(s, key, `/properties/${p.id}/tenancies`)).body.tenancies)
      return [first, second].map((id) => all.find((t) => t.id === id)).map((t) => [t.parkingRents, t.parkingLabel])
    }
    const rents = [{ from: '2025-01', monthlyCents: 6000, basis: null }]
    assert.deepEqual(await list(['read']), [[rents, undefined], [[], undefined]])
    assert.deepEqual(await list(['read', 'names']), [[rents, 'Garage Weber'], [[], 'Hof Weber']])
  } finally {
    await s.stop()
  }
})
