import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { connect } from '../src/mietfuchs.ts'

// Ein Mietfuchs, das die ersten `busy` Abfragen mit 429 ablehnt
async function serve(busy: number, retryAfter: string) {
  const asked: number[] = []
  const server = http.createServer((req, res) => {
    res.setHeader('content-type', 'application/json')
    if (req.url === '/healthz') return void res.end('{"app":"mietfuchs"}')
    asked.push(Date.now())
    if (asked.length <= busy) return void res.writeHead(429, { 'retry-after': retryAfter }).end('{"error":"Zu viele Abfragen auf einmal."}')
    res.end('{"properties":[]}')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const get = (cancel?: AbortSignal) => connect({ address: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, key: 'mietfuchs_abc' }).get('/properties', { cancel })
  return { asked, get, stop: () => server.close() }
}

test('Reihe voll: wartet so lange, wie Mietfuchs sagt, und fragt genau einmal nach', async () => {
  const [once, always] = [await serve(1, '1'), await serve(9, '1')]
  try {
    assert.deepEqual(await once.get(), { properties: [] })
    const [first = 0, second = 0] = once.asked
    assert.ok(second - first >= 950, String(second - first))
    await assert.rejects(always.get(), /Zu viele Abfragen auf einmal/)
    assert.equal(always.asked.length, 2)
  } finally {
    once.stop()
    always.stop()
  }
})

test('Reihe voll: Eine lange Sperre wartet er nicht ab, ein Abbruch beendet das Warten', async () => {
  const [long, short] = [await serve(1, '60'), await serve(1, '5')]
  try {
    await assert.rejects(long.get(), /Zu viele Abfragen/)
    const cancel = new AbortController()
    const started = Date.now()
    setTimeout(() => cancel.abort(), 300)
    await assert.rejects(short.get(cancel.signal), /abgebrochen/)
    assert.ok(Date.now() - started < 4000)
    assert.deepEqual([long.asked.length, short.asked.length], [1, 1])
  } finally {
    long.stop()
    short.stop()
  }
})
