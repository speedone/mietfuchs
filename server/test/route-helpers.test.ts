// Die gemeinsamen Helfer der Routen (#1243): requestContext.ts, dataAccess.ts und requestProperty.ts lassen sich ohne
// index.ts benutzen, das beim Import den Server startet.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Request, Response } from 'express'
import { dataAccess } from '../src/dataAccess.ts'
import { listJournal, type JournalGroupView } from '../src/db/journal.ts'
import { currentActor, inRequest, journalMeta, requestScope, setRequestActor } from '../src/requestContext.ts'
import { serverRoot, startServerIn } from '../testing/api.ts'
import { openFreshDatabase } from '../testing/freshDatabase.ts'

test('Helfer der Routen: Der Import startet keinen Server und legt keine Datei an', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-'))
  const dataDir = path.join(dir, 'daten')
  try {
    // Ein lauschender Server oder eine offene Datenbank hielte den Prozess bzw. hinterließe den Ordner.
    const code = `for (const m of ['requestContext', 'dataAccess', 'requestProperty']) await import('./src/' + m + '.ts')
      console.log(JSON.stringify(process.getActiveResourcesInfo().filter((r) => /Server|Timeout/.test(r))))`
    const run = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
      cwd: serverRoot, encoding: 'utf8', timeout: 60_000,
      env: { ...process.env, NKA_DATA_DIR: dataDir, NKA_HOST: '127.0.0.1', NKA_UPDATE_URL: 'http://127.0.0.1:9', CI: '1' },
    })
    assert.equal(run.status, 0, run.stderr)
    assert.equal(run.stdout.trim(), '[]')
    assert.equal(fs.existsSync(dataDir), false, 'der Datenordner ist entstanden')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

const request = (over: Record<string, unknown> = {}): Request =>
  ({ method: 'PUT', path: '/api/units/u1', route: { path: '/api/units/:id' }, headers: {}, query: {}, body: {}, ...over }) as unknown as Request
const metaIn = (req: Request) => requestScope.run(req, journalMeta)

test('Auslöser: ohne Angabe der Mensch; gesetzt gilt er für jede Gruppe dieser Anfrage und nur für sie', () => {
  const req = request()
  assert.equal(metaIn(req)?.actor, undefined)
  setRequestActor(req, { kind: 'key', name: 'Ablage im Büro' })
  assert.deepEqual(metaIn(req)?.actor, { kind: 'key', name: 'Ablage im Büro' })
  // Hinter multer läuft `inRequest` ein zweites Mal
  inRequest(req, {} as Response, () => assert.deepEqual(journalMeta()?.actor, { kind: 'key', name: 'Ablage im Büro' }))
  assert.equal(metaIn(request())?.actor, undefined)
  assert.equal(currentActor(), undefined, 'ohne Anfrage kein Auslöser')
})

test('Auslöser: Weder Kopfzeile noch Rumpf noch Adresse geben ihn vor', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-'))
  const s = await startServerIn(dir)
  try {
    const forged = { actor: { kind: 'ai', name: 'Fälschung' }, actorKind: 'ai', actorName: 'Fälschung', actor_kind: 'ai', actor_name: 'Fälschung' }
    const res = await fetch(`${s.base}/api/units?actor=ai&actorKind=ai&actorName=F&actor_kind=ai`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', actor: 'ai', 'x-actor': 'ai', 'x-actor-kind': 'ai', 'x-actor-name': 'F' },
      body: JSON.stringify({ name: 'EG', areaM2: 60, participates: true, selfUsed: false, ...forged }),
    })
    assert.equal(res.status, 201, await res.clone().text())
    const [entry] = await s.api<JournalGroupView[]>('/api/journal')
    assert.equal(entry.title, 'Wohnung angelegt: EG')
    assert.ok(!('actor' in entry))
    assert.ok(!('actor' in await s.api<JournalGroupView>(`/api/journal/${entry.id}`)))
  } finally {
    s.child.kill()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('Auslöser: Die Schranke nach dem Einspielen eines Backups trägt den der laufenden Anfrage, beim Start keinen', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-'))
  const opened = await openFreshDatabase(dir)
  try {
    const { writeBarrier } = dataAccess(() => opened, () => assert.fail('Die Schranke fragt den Zustand nicht'))
    const req = request({ method: 'POST', path: '/api/restore', route: { path: '/api/restore' } })
    setRequestActor(req, { kind: 'key', name: 'Sicherung' })
    // Hinter einem anderen Schreibvorgang in der Schlange, wie im Betrieb
    const busy = opened.write(() => new Promise<void>((resolve) => { setTimeout(resolve, 20) }))
    await new Promise<void>((resolve, reject) => { inRequest(req, {} as Response, () => { writeBarrier('restore', new Date()).then(resolve, reject) }) })
    await busy
    await writeBarrier('changeover', new Date())
    const entries = await opened.read((db) => listJournal(db, opened.journalSchema, { propertyId: null, before: null, limit: 10, schemaSteps: opened.schemaSteps }))
    assert.deepEqual(entries.map((e) => [e.barrier, e.actor]), [['changeover', undefined], ['restore', { kind: 'key', name: 'Sicherung' }]])
  } finally {
    opened.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
