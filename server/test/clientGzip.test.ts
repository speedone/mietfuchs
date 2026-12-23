// Vorkomprimierte Programmteile unter /assets/ (#1163, server/src/clientGzip.ts)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import express from 'express'
import { compressAssets, diskAssets, gzipAssets, packedAssets } from '../src/clientGzip.ts'
import { openClientPack, writeClientPack } from '../src/clientPack.ts'
import { spaFallback, SPA_PATHS } from '../src/spaFallback.ts'
import { listening, portOf } from '../testing/api.ts'

const SCRIPT = 'export const satz = "Größe und Fläche"\n'.repeat(400)

type Hooks = { after: (fn: () => void) => void }
type Answer = { status: number, headers: http.IncomingHttpHeaders, body: Buffer }

function fakeDist(t: Hooks): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-gzip-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const dist = path.join(dir, 'dist')
  fs.mkdirSync(path.join(dist, 'assets'), { recursive: true })
  fs.writeFileSync(path.join(dist, 'index.html'), '<!doctype html><title>Probe</title>')
  fs.writeFileSync(path.join(dist, 'geheim.js'), SCRIPT)
  fs.writeFileSync(path.join(dist, 'assets', 'index-abc.js'), SCRIPT)
  fs.writeFileSync(path.join(dist, 'assets', 'index-abc.css'), '.a { color: red }\n'.repeat(200))
  fs.writeFileSync(path.join(dist, 'assets', 'worker-abc.mjs'), SCRIPT)
  fs.writeFileSync(path.join(dist, 'assets', 'klein.js'), 'x')
  return dist
}

// Die beiden Wege aus index.ts: von der Platte (npm, Docker) und aus einem Paket (Programmdatei, Programmfenster)
const WAYS = {
  Platte: (dist: string) => {
    const app = express()
    app.use(gzipAssets(diskAssets(dist)))
    app.use(express.static(dist))
    app.get(SPA_PATHS, spaFallback((res) => res.sendFile('index.html', { root: dist })))
    return app
  },
  Paket: (dist: string) => {
    const file = path.join(path.dirname(dist), 'dist.pack')
    writeClientPack(dist, file)
    const pack = openClientPack(file)
    const app = express()
    app.use(gzipAssets(packedAssets((urlPath) => pack.read(urlPath))))
    const fallback = spaFallback((res) => { res.type('html').send(pack.read('/index.html')) })
    app.get(SPA_PATHS, (req, res) => {
      const hit = pack.read(req.path)
      if (hit) return void res.type(path.extname(req.path)).send(hit)
      fallback(req, res)
    })
    return app
  },
}

async function serve(t: Hooks, app: express.Express) {
  const server = http.createServer(app)
  await listening(server, '127.0.0.1')
  t.after(() => server.close())
  // Roh über node:http: fetch entpackt selbst und schickt immer ein Accept-Encoding mit
  return (urlPath: string, headers: Record<string, string> = {}, method = 'GET'): Promise<Answer> => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: portOf(server), path: urlPath, method, headers, agent: false }, (res) => {
      const chunks: Buffer[] = []
      res.on('data', (c: Buffer) => chunks.push(c))
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }))
    })
    req.on('error', reject)
    req.end()
  })
}

for (const [way, build] of Object.entries(WAYS)) {
  test(`Komprimierte Programmteile (${way}): Inhalt, Typ, Länge und Vary stimmen, HEAD ohne Inhalt`, async (t) => {
    const dist = fakeDist(t)
    compressAssets(dist)
    const get = await serve(t, build(dist))
    for (const [file, type] of [['index-abc.js', /^text\/javascript; charset=utf-8$/i], ['index-abc.css', /^text\/css; charset=utf-8$/i], ['worker-abc.mjs', /^text\/javascript; charset=utf-8$/i]] as const) {
      const original = fs.readFileSync(path.join(dist, 'assets', file))
      const packed = await get(`/assets/${file}`, { 'accept-encoding': 'gzip, deflate, br' })
      assert.equal(packed.status, 200)
      assert.equal(packed.headers['content-encoding'], 'gzip')
      assert.match(packed.headers['content-type'] ?? '', type)
      assert.match(packed.headers.vary ?? '', /accept-encoding/i)
      assert.equal(Number(packed.headers['content-length']), packed.body.length)
      assert.ok(packed.body.length < original.length)
      assert.deepEqual(gunzipSync(packed.body), original)
      const head = await get(`/assets/${file}`, { 'accept-encoding': 'gzip' }, 'HEAD')
      assert.equal(head.body.length, 0)
      for (const name of ['content-encoding', 'content-type', 'content-length', 'etag', 'vary', 'cache-control']) assert.equal(head.headers[name], packed.headers[name], name)
    }
  })

  test(`Komprimierte Programmteile (${way}): ohne passendes Accept-Encoding dieselbe Antwort wie ohne Vorkomprimieren, nur mit Vary`, async (t) => {
    const plainDist = fakeDist(t)
    const plain = await serve(t, build(plainDist))
    const dist = fakeDist(t)
    // Gleiche Zeitstempel, damit sich auch Last-Modified und ETag vergleichen lassen
    const stamp = fs.statSync(path.join(plainDist, 'assets', 'index-abc.js'))
    fs.utimesSync(path.join(dist, 'assets', 'index-abc.js'), stamp.atime, stamp.mtime)
    fs.utimesSync(path.join(plainDist, 'assets', 'index-abc.js'), stamp.atime, stamp.mtime)
    compressAssets(dist)
    const get = await serve(t, build(dist))
    for (const accept of [undefined, '', 'identity', 'br', 'gzip;q=0', '*;q=0', 'gzip;q=0, *', 'gzip;q=0.1, identity;q=0.9']) {
      const headers: Record<string, string> = accept === undefined ? {} : { 'accept-encoding': accept }
      const before = await plain('/assets/index-abc.js', headers)
      const now = await get('/assets/index-abc.js', headers)
      assert.equal(now.headers['content-encoding'], undefined, String(accept))
      assert.deepEqual(now.body, before.body, String(accept))
      assert.match(now.headers.vary ?? '', /accept-encoding/i, String(accept))
      const { vary: _v, date: _d, ...rest } = now.headers
      const { date: _d2, ...restBefore } = before.headers
      assert.deepEqual(rest, restBefore, String(accept))
    }
    for (const accept of ['gzip', 'GZIP', 'br, gzip;q=0.5', '*', 'identity;q=0, gzip']) {
      assert.equal((await get('/assets/index-abc.js', { 'accept-encoding': accept })).headers['content-encoding'], 'gzip', accept)
    }
  })

  test(`Komprimierte Programmteile (${way}): jede Fassung hat ihr eigenes ETag, 304 nur zur eigenen`, async (t) => {
    const dist = fakeDist(t)
    compressAssets(dist)
    const get = await serve(t, build(dist))
    const url = '/assets/index-abc.js'
    const gz = await get(url, { 'accept-encoding': 'gzip' })
    const plain = await get(url)
    assert.ok(gz.headers.etag && plain.headers.etag)
    assert.notEqual(gz.headers.etag, plain.headers.etag)
    assert.equal(gz.headers['cache-control'], plain.headers['cache-control'])
    const again = await get(url, { 'accept-encoding': 'gzip', 'if-none-match': gz.headers.etag })
    assert.equal(again.status, 304)
    assert.equal(again.body.length, 0)
    assert.equal(again.headers.etag, gz.headers.etag)
    assert.match(again.headers.vary ?? '', /accept-encoding/i)
    assert.equal(again.headers['content-encoding'], undefined)
    assert.equal((await get(url, { 'accept-encoding': 'gzip', 'if-none-match': plain.headers.etag })).status, 200)
    assert.equal((await get(url, { 'if-none-match': gz.headers.etag })).status, 200)
    assert.equal((await get(url, { 'if-none-match': plain.headers.etag })).status, 304)
  })

  test(`Komprimierte Programmteile (${way}): eine veraltete oder kaputte .gz wird nie ausgeliefert`, async (t) => {
    const other = gzipSync('console.log("von gestern")')
    for (const [what, content] of [['veraltet', other], ['abgeschnitten', gzipSync(SCRIPT).subarray(0, 40)], ['kein gzip', Buffer.from('hallo')], ['leer', Buffer.alloc(0)]] as const) {
      const dist = fakeDist(t)
      compressAssets(dist)
      fs.writeFileSync(path.join(dist, 'assets', 'index-abc.js.gz'), content)
      const get = await serve(t, build(dist))
      const res = await get('/assets/index-abc.js', { 'accept-encoding': 'gzip' })
      assert.equal(res.status, 200, what)
      assert.equal(res.headers['content-encoding'], undefined, what)
      assert.equal(res.body.toString('utf8'), SCRIPT, what)
    }
  })

  test(`Komprimierte Programmteile (${way}): nur unter /assets/, kein Weg aus dem Ordner, Fehlendes bleibt 404`, async (t) => {
    const dist = fakeDist(t)
    compressAssets(dist)
    // Läge neben einer Datei außerhalb von assets/ eine .gz, käme sie trotzdem nicht als Fassung heraus
    fs.writeFileSync(path.join(dist, 'geheim.js.gz'), gzipSync(SCRIPT))
    const get = await serve(t, build(dist))
    const gzip = { 'accept-encoding': 'gzip' }
    for (const url of ['/assets/../geheim.js', '/assets/%2e%2e/geheim.js', '/assets/..%2fgeheim.js', '/assets/..%5cgeheim.js', '/geheim.js', '/', '/assets/', '/assets/klein.js']) {
      assert.equal((await get(url, gzip)).headers['content-encoding'], undefined, url)
    }
    assert.equal((await get('/assets/index-alt.js', gzip)).status, 404)
    assert.notEqual((await get('/assets/index-abc.js', gzip, 'POST')).headers['content-encoding'], 'gzip')
  })
}

// Von der Platte kennt die Auslieferung Teilabrufe (send); sie gelten der gewählten Fassung und passen zu ihrem ETag
test('Komprimierte Programmteile (Platte): Teilabrufe ergeben zusammengesetzt die gewählte Fassung', async (t) => {
  const dist = fakeDist(t)
  compressAssets(dist)
  const get = await serve(t, WAYS.Platte(dist))
  const url = '/assets/index-abc.js'
  for (const accept of ['gzip', 'identity']) {
    const whole = await get(url, { 'accept-encoding': accept })
    const first = await get(url, { 'accept-encoding': accept, range: 'bytes=0-9' })
    const rest = await get(url, { 'accept-encoding': accept, range: 'bytes=10-' })
    assert.equal(first.status, 206)
    assert.equal(first.headers['content-range'], `bytes 0-9/${whole.body.length}`)
    assert.equal(first.headers['content-encoding'], whole.headers['content-encoding'])
    assert.equal(first.headers.etag, whole.headers.etag)
    assert.deepEqual(Buffer.concat([first.body, rest.body]), whole.body)
  }
})

// Ein neuer Bau, während der Server läuft: Die Prüfung gilt nur für die Dateien, an denen sie gemacht wurde
test('Komprimierte Programmteile (Platte): ändert sich eine Datei im Betrieb, gilt die alte .gz nicht mehr', async (t) => {
  const dist = fakeDist(t)
  compressAssets(dist)
  const get = await serve(t, WAYS.Platte(dist))
  const gzip = { 'accept-encoding': 'gzip' }
  assert.equal((await get('/assets/index-abc.js', gzip)).headers['content-encoding'], 'gzip')
  fs.writeFileSync(path.join(dist, 'assets', 'index-abc.js'), 'console.log("neu")')
  const changed = await get('/assets/index-abc.js', gzip)
  assert.equal(changed.headers['content-encoding'], undefined)
  assert.equal(changed.body.toString('utf8'), 'console.log("neu")')
  fs.writeFileSync(path.join(dist, 'assets', 'index-abc.js'), SCRIPT)
  compressAssets(dist)
  assert.equal((await get('/assets/index-abc.js', gzip)).headers['content-encoding'], 'gzip')
})

// Nur die .gz ausgetauscht, das Original unberührt: Auch dann gilt der alte Vergleich nicht mehr
test('Komprimierte Programmteile (Platte): wird im Betrieb nur die .gz ausgetauscht, vergleicht der Server neu', async (t) => {
  const dist = fakeDist(t)
  compressAssets(dist)
  const get = await serve(t, WAYS.Platte(dist))
  const gzip = { 'accept-encoding': 'gzip' }
  const file = path.join(dist, 'assets', 'index-abc.js.gz')
  const right = fs.readFileSync(file)
  assert.equal((await get('/assets/index-abc.js', gzip)).headers['content-encoding'], 'gzip')
  fs.writeFileSync(file, gzipSync('console.log("von gestern")'))
  const stale = await get('/assets/index-abc.js', gzip)
  assert.equal(stale.headers['content-encoding'], undefined)
  assert.equal(stale.body.toString('utf8'), SCRIPT)
  fs.writeFileSync(file, right)
  assert.equal((await get('/assets/index-abc.js', gzip)).headers['content-encoding'], 'gzip')
})

test('Komprimierte Programmteile: ein Lesefehler geht unkomprimiert hinaus und gilt nur für diese Anfrage', async (t) => {
  const dist = fakeDist(t)
  compressAssets(dist)
  const source = diskAssets(dist)
  let failures = 1
  const app = express()
  app.use(gzipAssets({ ...source, read: (urlPath) => {
    if (failures-- > 0) throw Object.assign(new Error('zu viele offene Dateien'), { code: 'EMFILE' })
    return source.read(urlPath)
  } }))
  app.use(express.static(dist))
  const get = await serve(t, app)
  const first = await get('/assets/index-abc.js', { 'accept-encoding': 'gzip' })
  assert.equal(first.status, 200)
  assert.equal(first.headers['content-encoding'], undefined)
  assert.equal(first.body.toString('utf8'), SCRIPT)
  assert.equal((await get('/assets/index-abc.js', { 'accept-encoding': 'gzip' })).headers['content-encoding'], 'gzip')
})

test('Vorkomprimieren: ein Unterordner in assets/ bleibt unberührt, auch einer mit der Endung .gz', (t) => {
  const dist = fakeDist(t)
  for (const name of ['teile', 'teile.gz']) {
    fs.mkdirSync(path.join(dist, 'assets', name))
    fs.writeFileSync(path.join(dist, 'assets', name, 'a.js'), SCRIPT)
  }
  assert.equal(compressAssets(dist).files, 3)
  for (const name of ['teile', 'teile.gz']) assert.deepEqual(fs.readdirSync(path.join(dist, 'assets', name)), ['a.js'])
})

test('Vorkomprimieren: räumt alte .gz weg, lässt aus, was nicht kleiner wird, und ergibt zweimal dasselbe', (t) => {
  const dist = fakeDist(t)
  const assets = path.join(dist, 'assets')
  fs.writeFileSync(path.join(assets, 'index-alt.js.gz'), gzipSync('alt'))
  const first = compressAssets(dist)
  assert.equal(first.files, 3)
  assert.ok(first.after < first.before)
  assert.deepEqual(fs.readdirSync(assets).filter((n) => n.endsWith('.gz')).sort(), ['index-abc.css.gz', 'index-abc.js.gz', 'worker-abc.mjs.gz'])
  const bytes = fs.readFileSync(path.join(assets, 'index-abc.js.gz'))
  assert.deepEqual(compressAssets(dist), first)
  assert.deepEqual(fs.readFileSync(path.join(assets, 'index-abc.js.gz')), bytes)
})
