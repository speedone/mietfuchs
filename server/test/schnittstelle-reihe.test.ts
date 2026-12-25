// Eine lesende Abfrage zugleich über alle Schlüssel (#1244): Reihenfolge, Grenze, Auflegen, und der Weg über den Router
import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import express from 'express'
import type { Source } from '../src/api/action.ts'
import { apiRouter } from '../src/api/routes.ts'
import { createTurns, MAX_WAITING } from '../src/api/turns.ts'

const never = new AbortController().signal
const tick = (): Promise<void> => new Promise((resolve) => void setImmediate(resolve))
type Turns = ReturnType<typeof createTurns>
const take = async (turns: Turns, key: string, signal = never) => {
  const turn = await turns.take(key, signal)
  return turn === null || turn === 'full' ? assert.fail(String(turn)) : turn
}
// Die Pause endet erst, wenn der Test es sagt
function manual(maxWaiting = MAX_WAITING) {
  const pauses: (() => void)[] = []
  const turns = createTurns({ maxWaiting, pause: (next) => void pauses.push(next) })
  const order: string[] = []
  // Läuft durch, sobald sie dran ist
  const queue = (key: string, name: string, signal = never) => turns.take(key, signal).then((turn) => {
    if (turn === null || turn === 'full') return void order.push(`${name}: ${turn}`)
    order.push(name)
    turn.release()
  })
  const resume = async (): Promise<void> => {
    pauses.shift()?.()
    await tick()
  }
  return { turns, pauses, order, queue, resume }
}

test('Reihe: eine zugleich, reihum zwischen den Schlüsseln, je Schlüssel in der Reihenfolge der Ankunft', async () => {
  const { turns, pauses, order, queue, resume } = manual()
  const first = await take(turns, 'a')
  for (const name of ['a1', 'a2', 'a3', 'b1', 'b2', 'c1']) void queue(name.slice(0, 1), name)
  await tick()
  assert.deepEqual([order, pauses.length], [[], 0])
  first.release()
  first.release()
  await tick()
  assert.deepEqual([order, pauses.length], [[], 1], 'zweimal freigeben gibt nur eine Pause')
  for (let i = 1; i <= 6; i++) {
    await resume()
    assert.deepEqual([order.length, pauses.length], [i, 1], 'je Pause eine Abfrage')
  }
  assert.deepEqual(order, ['a1', 'b1', 'c1', 'a2', 'b2', 'a3'])
  assert.equal(turns.waiting(), 0)
})

test('Reihe: Ist nichts los, geht es sofort los; in der Pause wartet auch die Einzige', async () => {
  const { order, queue, resume } = manual()
  await queue('a', 'erste')
  assert.deepEqual(order, ['erste'])
  void queue('a', 'zweite')
  await tick()
  assert.deepEqual(order, ['erste'])
  await resume()
  assert.deepEqual(order, ['erste', 'zweite'])
  await resume()
  await queue('b', 'dritte')
  assert.deepEqual(order, ['erste', 'zweite', 'dritte'])
})

test('Reihe: Die Grenze gilt je Schlüssel; wer auflegt, macht seinen Platz frei und kommt nie dran', async () => {
  const { turns, order, queue, resume } = manual(2)
  const first = await take(turns, 'a')
  const gone = new AbortController()
  void queue('a', 'weg', gone.signal)
  void queue('a', 'bleibt')
  await queue('a', 'zu viel')
  void queue('b', 'anderer')
  assert.equal(turns.waiting(), 3)
  gone.abort()
  void queue('a', 'spät')
  assert.equal(await turns.take('a', AbortSignal.abort()), null)
  await tick()
  assert.deepEqual([order, turns.waiting()], [['zu viel: full', 'weg: null'], 3])
  first.release()
  for (let i = 0; i < 4; i++) await resume()
  assert.deepEqual(order.slice(2), ['bleibt', 'anderer', 'spät'])
})

test('Reihe: Legen alle auf, bleibt nichts belegt', async () => {
  const { turns, order, queue, resume } = manual()
  const gone = new AbortController()
  const first = await take(turns, 'a')
  void queue('a', 'eins', gone.signal)
  void queue('b', 'zwei', gone.signal)
  gone.abort()
  first.release()
  await resume()
  assert.equal(turns.waiting(), 0)
  await queue('b', 'neu')
  assert.deepEqual(order, ['eins: null', 'zwei: null', 'neu'])
})

// Abfragen, die den Server je 30 ms anhalten wie eine Suche auf einem großen Bestand. Jede Anfrage kommt über eine eigene
// Verbindung, denn davon nimmt Node je Durchlauf nur eine an. Gezählt wird, wie viele liefen, nicht wie lange es dauert.
async function blocking(run: (o: { ran: () => number, open: (path: string, key: string) => { done: Promise<number>, req: http.ClientRequest } }) => Promise<void>): Promise<void> {
  let ran = 0
  const stock = async () => {
    ran += 1
    const until = performance.now() + 30
    while (performance.now() < until);
    return { properties: [] }
  }
  const app = express()
  app.get('/frei', (_req, res) => void res.end())
  app.use('/api/v1', apiRouter({
    source: { stock, today: () => '2026-05-01' } as unknown as Source, version: '1', logError: () => {},
    callerOf: (req) => ({ keyId: String(req.headers['x-key']), granted: new Set(['read']), properties: 'all' }),
  }))
  const server = app.listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  const { port } = server.address() as AddressInfo
  const open = (path: string, key: string) => {
    const req = http.get({ host: '127.0.0.1', port, path, agent: false, headers: { 'x-key': key } })
    const done = new Promise<number>((resolve) => {
      req.on('response', (res) => { res.resume(); res.on('end', () => resolve(res.statusCode ?? 0)) })
      req.on('error', () => resolve(0))
    })
    return { done, req }
  }
  try {
    await run({ ran: () => ran, open })
  } finally {
    server.closeAllConnections()
    server.close()
  }
}

test('Router: Die Oberfläche kommt über eine neue Verbindung dran, bevor viele Abfragen mehrerer Zugänge durch sind', async () => {
  await blocking(async ({ ran, open }) => {
    const all = Array.from({ length: 40 }, (_, i) => open('/api/v1/properties', `k${i % 4}`))
    const before = await open('/frei', '').done.then(ran)
    assert.deepEqual([...new Set(await Promise.all(all.map((x) => x.done)))], [200])
    assert.equal(ran(), 40)
    assert.ok(before <= 20, `${before} von 40 Abfragen liefen vorher`)
  })
})

test('Router: Aufgelegte Abfragen laufen nicht mehr und halten niemanden auf', async () => {
  await blocking(async ({ ran, open }) => {
    // Erst auflegen, wenn alles unterwegs ist: Der Server findet Anfrage und Ende zugleich vor
    const all = Array.from({ length: 20 }, () => open('/api/v1/properties', 'a'))
    await Promise.all(all.map(({ req }) => new Promise<void>((resolve) => void req.once('finish', resolve))))
    for (const { req } of all) req.destroy()
    assert.equal(await open('/api/v1/properties', 'a').done, 200)
    assert.ok(ran() <= 10, `${ran()} Abfragen liefen, eine war noch gewollt`)
  })
})

test('Router: 25 Suchen auf einmal laufen nacheinander, vier bekommen 429 mit Retry-After, ein anderer Zugang kommt dazwischen', async () => {
  const revoked = new Set<string>()
  let running = 0
  let most = 0
  let open = (): void => {}
  const gate = new Promise<void>((resolve) => { open = resolve })
  let fail = false
  let revokes = false
  const stock = async () => {
    most = Math.max(most, ++running)
    await gate
    running -= 1
    if (revokes) {
      await new Promise((resolve) => void setTimeout(resolve, 200))
      revoked.add('a')
    }
    if (fail) throw new Error('kaputt')
    return { properties: [] }
  }
  const app = express()
  app.use('/api/v1', apiRouter({
    source: { stock, today: () => '2026-05-01' } as unknown as Source, version: '1', logError: () => {},
    callerOf: (req) => {
      const keyId = String(req.headers['x-key'])
      if (revoked.has(keyId)) throw new Error('widerrufen')
      return { keyId, granted: new Set(['read']), properties: 'all' }
    },
  }))
  const server = app.listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`
  const get = (path: string, key: string) => fetch(`${base}${path}`, { headers: { 'x-key': key } })
  try {
    const all = Array.from({ length: MAX_WAITING + 5 }, () => get('/properties', 'a'))
    const full = await Promise.race(all)
    assert.deepEqual([full.status, full.headers.get('retry-after')], [429, '2'])
    // Beschreibung und unbekannte Adressen stehen nicht in der Reihe
    assert.deepEqual([(await get('/openapi.json', 'a')).status, (await get('/unbekannt', 'a')).status], [200, 404])
    let before = 0
    for (const answer of all) void answer.then((r) => { if (r.status === 200) before += 1 })
    // Der andere Zugang reiht sich ein, während schon 20 warten, und kommt trotzdem fast gleich dran
    const other = get('/properties', 'b').then((r) => [r.status, before <= 10])
    await get('/openapi.json', 'b')
    open()
    const statuses = (await Promise.all(all)).map((r) => r.status)
    assert.deepEqual([statuses.filter((x) => x === 200).length, statuses.filter((x) => x === 429).length, await other, most], [MAX_WAITING + 1, 4, [200, true], 1])
    // Ein Fehler gibt den Platz frei
    fail = true
    assert.equal((await get('/properties', 'a')).status, 500)
    fail = false
    assert.equal((await get('/properties', 'a')).status, 200)
    // Wer wartet und inzwischen widerrufen ist, liest nichts mehr
    revokes = true
    const [now, waiting] = [get('/properties', 'a'), get('/properties', 'a')]
    assert.deepEqual([(await now).status, (await waiting).status].sort(), [200, 500])
  } finally {
    server.close()
  }
})
