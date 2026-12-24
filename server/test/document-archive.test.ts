// Der Lauf gegen Paperless-ngx (#1246), wo die Routen nicht hinkommen: was zwischen zwei Schritten geschieht.
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { FAKE_TOKEN, startFakePaperless } from '../../scripts/fake-paperless.mjs'

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-'))
process.env.NKA_DATA_DIR = dataDir
after(() => fs.rmSync(dataDir, { recursive: true, force: true }))
const { documentArchive, placeWaiting } = await import('../src/documentArchive.ts')
const { archiveConnection } = await import('../src/secrets.ts')

test('Paperless: Getrennt, während das neue Schlagwort gespeichert wird, bleibt getrennt', async () => {
  const fake = await startFakePaperless()
  try {
    const archive = documentArchive({
      uploadDir: path.join(dataDir, 'uploads'), completeHashes: async () => {}, blocked: () => null,
      read: async () => assert.fail('liest hier nicht'),
      write: async () => {
        archive.disconnect()
        return undefined as never
      },
    })
    await archive.connect(fake.url, FAKE_TOKEN)
    await archive.choose({ tagId: 1 })
    assert.equal(archiveConnection(), null)
  } finally {
    fake.stop()
  }
})

test('Paperless: Eine gesperrte Datei hält die übrigen nicht auf, eine kurz gesperrte kommt beim nächsten Versuch', async () => {
  const uploadDir = path.join(dataDir, 'ablage')
  const waitingDir = path.join(uploadDir, '.paperless-ablage')
  fs.mkdirSync(waitingDir, { recursive: true })
  for (const name of ['a', 'b', 'c', 'ohne Zeile']) fs.writeFileSync(path.join(waitingDir, name), name)
  let tries = 0
  const busy = () => { throw Object.assign(new Error('gesperrt'), { code: 'EBUSY' }) }
  const rename = (from: string, to: string): void => {
    if (path.basename(from) === 'b' && ++tries < 3) busy()
    if (path.basename(from) === 'a') busy()
    fs.renameSync(from, to)
  }
  const known = new Set(['a', 'b', 'c'])
  // Nach der ersten dauerhaft gesperrten Datei wartet er bei den übrigen nicht mehr
  assert.deepEqual(await placeWaiting(waitingDir, uploadDir, known, { rename, pauseMs: 0 }), { placed: 1, stuck: ['a', 'b'] })
  assert.deepEqual(fs.readdirSync(uploadDir).sort(), ['.paperless-ablage', 'c'])
  assert.deepEqual(fs.readdirSync(waitingDir).sort(), ['a', 'b'])
  fs.renameSync(path.join(waitingDir, 'a'), path.join(uploadDir, 'a'))
  assert.deepEqual(await placeWaiting(waitingDir, uploadDir, known, { rename, pauseMs: 0 }), { placed: 1, stuck: [] })
  assert.deepEqual(fs.readdirSync(uploadDir).sort(), ['a', 'b', 'c'])
})
