// Der Zugang zu Paperless-ngx (#1246) gegen das nachgebaute (scripts/fake-paperless.mjs), nie gegen ein fremdes.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import https from 'node:https'
import { ArchiveProblem, normalizeAddress, paperlessClient } from '../src/paperless.ts'
import { FAKE_TOKEN, fakeDocument, startFakePaperless } from '../../scripts/fake-paperless.mjs'
import { listening, portOf } from '../testing/api.ts'
import { createTestCa } from '../testing/proxy.ts'

type Fake = Awaited<ReturnType<typeof startFakePaperless>>
const withFake = async (options: Parameters<typeof startFakePaperless>[0], fn: (fake: Fake) => Promise<void>): Promise<void> => {
  const fake = await startFakePaperless(options)
  try {
    await fn(fake)
  } finally {
    fake.stop()
  }
}
const problemOf = async (work: Promise<unknown>): Promise<ArchiveProblem> => {
  try {
    await work
  } catch (err) {
    assert.ok(err instanceof ArchiveProblem, String(err))
    assert.ok(!err.message.includes(FAKE_TOKEN), 'kein Satz nennt den Schlüssel')
    return err
  }
  return assert.fail('hätte scheitern müssen')
}

test('Paperless: Die Adresse, wie jemand sie aus dem Browser kopiert', () => {
  for (const [input, expected] of [
    ['192.168.1.20:8000', 'http://192.168.1.20:8000'], [' http://nas:8000/ ', 'http://nas:8000'], ['nas:8000', 'http://nas:8000'],
    ['https://paperless.example.org/dashboard', 'https://paperless.example.org'], ['https://example.org/paperless/documents/12/details?x=1#y', 'https://example.org/paperless'],
    ['https://example.org/paperless/api/', 'https://example.org/paperless'],
  ]) assert.equal(normalizeAddress(input), expected)
  for (const bad of ['', '   ', 'ftp://nas', 'file:///etc/passwd', 'http://', 'http://ich:geheim@nas', undefined, 5]) assert.throws(() => normalizeAddress(bad), { status: 400 })
})

test('Paperless: Eine lange Liste kommt vollständig, ohne der fremden Adresse in next zu folgen', () => withFake({ documents: Array.from({ length: 230 }, (_, i) => fakeDocument(i + 1, `Beleg ${i + 1}`)) }, async (fake) => {
  const docs = await paperlessClient(fake.url, FAKE_TOKEN).documents(1)
  assert.equal(docs.length, 230)
  assert.equal(docs[0].added, '2026-01-02T02:04:01.123Z')
  assert.equal(fake.state.requests.length, 3)
}))

test('Paperless: Dokumente ohne das Schlagwort zählen nicht, auch wenn die Gegenstelle den Filter übergeht', () => withFake({ documents: [fakeDocument(1, 'mit'), fakeDocument(2, 'ohne', { tags: [3] })] }, async (fake) => {
  fake.state.answer = (req) => {
    req.url = (req.url ?? '').replace('tags__id__all=1', 'tags__id__all=x')
    return false
  }
  assert.deepEqual((await paperlessClient(fake.url, FAKE_TOKEN).documents(1)).map((d) => d.id), [1])
}))

test('Paperless: Eine Fassung, die nur Version 9 kennt, geht; eine viel ältere sagt es', async () => {
  await withFake({ versions: [1, 9], documents: [fakeDocument(1, 'a')] }, async (fake) => {
    const client = paperlessClient(fake.url, FAKE_TOKEN)
    await client.check()
    assert.equal((await client.documents(1)).length, 1)
  })
  await withFake({ versions: [1, 5] }, async (fake) => {
    assert.match((await problemOf(paperlessClient(fake.url, FAKE_TOKEN).check())).message, /neuesten Stand/)
  })
})

test('Paperless: Falscher Schlüssel, fehlendes Recht, falsche Seite, eigener Fehler', () => withFake({}, async (fake) => {
  assert.match((await problemOf(paperlessClient(fake.url, 'falsch').check())).message, /nimmt den Schlüssel nicht an/)
  const client = paperlessClient(fake.url, FAKE_TOKEN)
  const answering = (status: number, body = '{}') => {
    fake.state.answer = (_req, res) => {
      res.writeHead(status, { 'Content-Type': 'application/json' }).end(body)
      return true
    }
  }
  answering(403)
  assert.match((await problemOf(client.check())).message, /fehlt in Paperless-ngx das Recht/)
  answering(500)
  assert.match((await problemOf(client.check())).message, /eigenen Fehler/)
  answering(200, '<!doctype html>')
  assert.match((await problemOf(client.check())).message, /kein Paperless-ngx/)
  answering(200, '{"ok":true}')
  assert.match((await problemOf(client.check())).message, /kein Paperless-ngx/)
}))

test('Paperless: Einer Weiterleitung folgt Mietfuchs nicht, der Schlüssel kommt dort nie an', async () => {
  const seen: (string | undefined)[] = []
  const other = http.createServer((req, res) => {
    seen.push(req.headers.authorization)
    res.end('{}')
  })
  other.listen(0, '127.0.0.1')
  await listening(other)
  try {
    await withFake({}, async (fake) => {
      fake.state.answer = (req, res) => {
        res.writeHead(302, { Location: `http://127.0.0.1:${portOf(other)}${req.url}?token=${FAKE_TOKEN}` }).end()
        return true
      }
      const problem = await problemOf(paperlessClient(fake.url, FAKE_TOKEN).check())
      assert.match(problem.message, new RegExp(`leitet auf http://127\\.0\\.0\\.1:${portOf(other)} weiter`))
      await problemOf(paperlessClient(fake.url, FAKE_TOKEN).addTag(2, [1]))
    })
    assert.deepEqual(seen, [])
  } finally {
    other.close()
  }
})

test('Paperless: Nicht erreichbar und zu große Dateien', async () => {
  assert.equal((await problemOf(paperlessClient('http://127.0.0.1:9', FAKE_TOKEN).check())).kind, 'unreachable')
  await withFake({ documents: [fakeDocument(1, 'groß', { content: Buffer.alloc(5000) })] }, async (fake) => {
    const client = paperlessClient(fake.url, FAKE_TOKEN)
    const [doc] = await client.documents(1)
    assert.equal((await problemOf(client.download(doc, 4000))).kind, 'tooLarge')
    // Ohne Längenangabe zählt, was ankommt
    fake.state.answer = (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/pdf' })
      res.write(Buffer.alloc(3000))
      res.end(Buffer.alloc(3000))
      return true
    }
    assert.equal((await problemOf(client.download(doc, 4000))).kind, 'tooLarge')
  })
})

test('Paperless: Ein selbst ausgestelltes Zertifikat und http statt https nennen den Ausweg', async () => {
  const { leaf } = await createTestCa()
  await withFake({ server: (handler) => https.createServer({ key: leaf.key, cert: leaf.cert }, handler) }, async (fake) => {
    assert.match((await problemOf(paperlessClient(fake.url.replace('http:', 'https:'), FAKE_TOKEN).check())).message, /selbst ausgestellt.*http:\/\//)
    assert.equal(fake.state.requests.length, 0)
  })
  await withFake({}, async (fake) => {
    assert.match((await problemOf(paperlessClient(fake.url.replace('http:', 'https:'), FAKE_TOKEN).check())).message, /antwortet kein https/)
  })
})

test('Paperless: Das Original kommt, bei einer Word-Datei die PDF-Fassung', () => withFake({
  documents: [
    fakeDocument(1, 'Scan', { archived_file_name: 'scan.pdf', archive: Buffer.from('%PDF-archiv') }),
    fakeDocument(2, 'Brief', { mime_type: 'application/msword', original_file_name: 'brief.doc', content: Buffer.from('doc'), archived_file_name: 'brief.pdf', archive: Buffer.from('%PDF-brief') }),
  ],
}, async (fake) => {
  const client = paperlessClient(fake.url, FAKE_TOKEN)
  const [scan, letter] = await client.documents(1)
  assert.deepEqual((await client.download(scan, 1e6)).content, fake.state.documents[0].content)
  assert.deepEqual(await client.download(letter, 1e6), { content: Buffer.from('%PDF-brief'), mimeType: 'application/pdf' })
}))

test('Paperless: Ein Schlagwort setzen behält die anderen, auch ein eben hinzugekommenes', () => withFake({ documents: [fakeDocument(1, 'a')] }, async (fake) => {
  const client = paperlessClient(fake.url, FAKE_TOKEN)
  await client.documents(1)
  fake.state.documents[0].tags.push(3)
  await client.addTag(2, [1])
  assert.deepEqual(fake.state.documents[0].tags, [1, 3, 2])
  assert.equal(await client.tagName(2), 'übernommen')
  assert.equal(await client.tagName(99), null)
}))

// Durchsicht K6: eine Gegenstelle, die nie aufhört oder alles auf einmal schickt
test('Paperless: Eine endlose Liste endet mit einem Satz statt im vollen Speicher', () => withFake({}, async (fake) => {
  const client = paperlessClient(fake.url, FAKE_TOKEN)
  let pages = 0
  const list = (size: number) => (_req: unknown, res: { end: (body: string) => void }) => {
    pages++
    res.end(JSON.stringify({ count: 1, next: 'x', results: Array.from({ length: size }, (_, i) => ({ id: pages * size + i, tags: [1] })) }))
    return true
  }
  fake.state.answer = list(200_000)
  assert.match((await problemOf(client.documents(1))).message, /mehr als 50\.000/)
  pages = 0
  fake.state.answer = list(5_000)
  assert.match((await problemOf(client.documents(1))).message, /mehr als 50\.000/)
  assert.equal(pages, 11)
}))

// Der Export von Paperless-ngx kürzt den Zeitpunkt auf Millisekunden; nach dem Import ist es dasselbe Dokument.
test('Paperless: Der Zeitpunkt der Aufnahme zählt auf die Millisekunde', () => withFake({
  documents: ['2026-03-04T05:06:07.123456Z', '2026-03-04T05:06:07.123Z'].map((added, i) => fakeDocument(i + 1, 'a', { added })),
}, async (fake) => {
  const docs = await paperlessClient(fake.url, FAKE_TOKEN).documents(1)
  assert.deepEqual(docs.map((d) => d.added), ['2026-03-04T05:06:07.123Z', '2026-03-04T05:06:07.123Z'])
}))
