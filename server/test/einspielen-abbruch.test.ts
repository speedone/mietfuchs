// Ein hartes Ende beim Einspielen (#1533): Zwischen „die bisherige Datenbank liegt beiseite“ und „die neue liegt da“ gibt es
// keine mietfuchs.sqlite. Der nächste Start darf dann nie eine leere anlegen, sondern führt das Einspielen zu Ende oder sagt,
// wo beide Stände liegen.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { connect } from '../src/db/client.ts'
import { DB_BEFORE_RESTORE } from '../src/db/backup.ts'
import { UPDATE_START_NAME } from '../src/db/migrationNotice.ts'
import { databaseFile } from '../src/db/open.ts'
import { readDecision, writePending } from '../src/relocation.ts'
import { beginExchange, exchangeDatabase, markPreparation, PREPARATION_NAME, readRestoreNote, RESTORE_NOTE_NAME, takeUnfinishedPreparation } from '../src/restoreExchange.ts'
import { type ClientSettings, archive, errorFrom, type HealthReport, jsonOf, restore, type Server, serverRoot, startServerIn, waitForExit } from '../testing/api.ts'

const tempDir = (): string => fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-'))
const STAGED = 'mietfuchs.sqlite.restore-0123456789abcdef'

async function rowsOf(file: string, sql: string): Promise<unknown[][]> {
  const c = await connect(file)
  try {
    return c.rows(sql)
  } finally {
    c.close()
  }
}
const unitsIn = async (file: string): Promise<string> => (await rowsOf(file, 'SELECT name FROM units ORDER BY name')).map(String).join()
const addUnit = async (s: Server, name: string): Promise<void> => {
  await s.api('/api/units', { method: 'POST', body: JSON.stringify({ name, areaM2: 50, participates: true }) })
}
async function stop(s: Server): Promise<void> {
  s.child.kill()
  await waitForExit(s.child)
}

// `old`: der bisherige Datenordner (Wohnung „alt“, Update-Suche aus, Belegnummern bis 41 vergeben, dazu eine Sicherung von
// einem früheren Einspielen). `backup`: ein Backup mit Wohnung „neu“ und eingeschalteter Update-Suche.
let old: string
let backup: Buffer
const dirs: string[] = []
before(async () => {
  const source = await startServerIn(tempDir())
  await addUnit(source, 'neu')
  await source.api('/api/settings', { method: 'PUT', body: JSON.stringify({ updateCheck: 'on' }) })
  backup = Buffer.from(await (await fetch(`${source.base}/api/backup`)).arrayBuffer())
  source.stop()

  old = tempDir()
  dirs.push(old)
  const s = await startServerIn(old)
  await addUnit(s, 'alt')
  await s.api('/api/settings', { method: 'PUT', body: JSON.stringify({ updateCheck: 'off' }) })
  await stop(s)
  const c = await connect(databaseFile(old))
  c.exec('INSERT INTO serial_counter (id, next) VALUES (1, 42) ON CONFLICT(id) DO UPDATE SET next = 42')
  c.close()
  fs.copyFileSync(databaseFile(old), path.join(old, DB_BEFORE_RESTORE))
  await rowsOf(path.join(old, DB_BEFORE_RESTORE), "UPDATE units SET name = 'uralt'")
})
after(() => { for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true }) })

function copyOfOld(): string {
  const dir = tempDir()
  dirs.push(dir)
  fs.cpSync(old, dir, { recursive: true, preserveTimestamps: true })
  return dir
}

// Der Zustand nach dem nächsten Start: „alt“ oder „neu“, und beim neuen ist alles angeglichen
async function verdict(dir: string, where: string): Promise<string> {
  const s = await startServerIn(dir)
  let units: string
  try {
    units = (await s.api<{ name: string }[]>('/api/units')).map((u) => u.name).join()
    assert.equal((await s.api<ClientSettings>('/api/settings')).updateCheck, 'off', `${where}: Ein Widerruf darf nicht zurückkommen`)
    // Der Satz über ein nicht erfolgtes Einspielen (#1562) nie neben dem neuen Stand
    if (units !== 'alt') assert.doesNotMatch(s.output(), NOT_DONE, where)
  } finally {
    await stop(s)
  }
  assert.ok(units === 'alt' || units === 'neu', `${where}: Bestand ist „${units}“`)
  assert.equal(fs.existsSync(path.join(dir, RESTORE_NOTE_NAME)), false, `${where}: Der Vermerk ist erledigt`)
  assert.equal(String(await rowsOf(databaseFile(dir), 'PRAGMA integrity_check')), 'ok', where)
  const asides = fs.readdirSync(dir).filter((n) => n.startsWith(DB_BEFORE_RESTORE) && !n.endsWith('-journal')).sort()
  if (units === 'alt') return units
  assert.equal(Number((await rowsOf(databaseFile(dir), 'SELECT next FROM serial_counter'))[0]?.[0]) >= 42, true, `${where}: Belegnummern`)
  assert.equal(await barriersIn(dir), 1, `${where}: genau eine Schranke im Verlauf`)
  assert.equal(await unitsIn(path.join(dir, DB_BEFORE_RESTORE)), 'alt', `${where}: Der bisherige Stand liegt beiseite`)
  assert.ok(Date.now() - fs.statSync(path.join(dir, DB_BEFORE_RESTORE)).mtimeMs < 10 * 60_000, `${where}: mit dem Zeitpunkt des Einspielens`)
  assert.equal(asides.length, 2, `${where}: ${asides.join()}`)
  assert.equal(await unitsIn(path.join(dir, asides[1] ?? '')), 'uralt', `${where}: Die frühere Sicherung bleibt`)
  return units
}
const barriersIn = async (dir: string): Promise<number> => (await rowsOf(databaseFile(dir), "SELECT 1 FROM change_groups WHERE barrier = 'restore'")).length

const hook = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv => ({ NODE_OPTIONS: `--import=${pathToFileURL(path.join(serverRoot, 'testing/killAt.mjs')).href}`, NKA_KILL_LOG: 'aus', ...env })
const scratch = (): string => {
  const dir = tempDir()
  dirs.push(dir)
  return dir
}

type Snapshot = { step: string, dir: string }
// Was der Server vor jeder Handlung im Datenordner hatte, also was ein Absturz dort hinterließe (killAt.mjs). `work` spielt
// ein; ohne `work` zählt der Start selbst.
async function snapshots(dir: string, work?: (s: Server) => Promise<unknown>): Promise<Snapshot[]> {
  const snap = scratch()
  const log = path.join(scratch(), 'handlungen.txt')
  if (!work) fs.writeFileSync(log, '')
  const s = await startServerIn(dir, hook({ NKA_KILL_LOG: log, NKA_KILL_SNAP: snap }))
  try {
    if (work) fs.writeFileSync(log, '')
    await work?.(s)
    const steps = fs.readFileSync(log, 'utf8').trim().split('\n')
    return steps.flatMap((step, i) => { const at = path.join(snap, String(i + 1)); return fs.existsSync(at) ? [{ step, dir: at }] : [] })
  } finally {
    await stop(s)
  }
}
const restoring = (zip: Buffer) => async (s: Server): Promise<void> => {
  const answer = await restore(s, zip)
  assert.equal(answer.status, 200, JSON.stringify(answer.body))
}

// Gleiche Dateien sind derselbe Zustand; einmal starten genügt. Die Zeit zählt nur an der beiseitegelegten Datenbank.
function fingerprint(dir: string): string {
  const hash = createHash('sha256')
  for (const name of fs.readdirSync(dir).sort()) {
    const file = path.join(dir, name)
    if (!fs.statSync(file).isFile() || name === 'mietfuchs.laeuft.json') continue
    hash.update(`${name}\0`).update(fs.readFileSync(file)).update(name === DB_BEFORE_RESTORE ? String(fs.statSync(file).mtimeMs) : '')
  }
  return hash.digest('hex')
}

// Startet auf jedem Zustand und gibt je Handlung das Ergebnis; zu zweit nebeneinander.
async function judge(list: Snapshot[], check: (dir: string, where: string) => Promise<string>, known = new Map<string, string>()): Promise<string[]> {
  const keys = list.map((x) => fingerprint(x.dir))
  const queue = list.map((x, i) => ({ ...x, key: keys[i] ?? '' })).filter((x, i) => !known.has(x.key) && keys.indexOf(x.key) === i)
  const worker = async () => {
    for (let x = queue.shift(); x; x = queue.shift()) {
      try {
        known.set(x.key, await check(x.dir, `vor ${x.step}`))
      } catch (err) {
        queue.length = 0
        throw err
      }
    }
  }
  // Scheitert eine Stelle, läuft die andere noch zu Ende, sonst bliebe ihr Server übrig
  const failed = (await Promise.allSettled([worker(), worker()])).find((x) => x.status === 'rejected')
  if (failed) throw failed.reason
  return keys.map((key) => known.get(key) ?? '')
}

// Weit zurück, damit der Zeitpunkt der Sicherung wirklich gesetzt sein muss
function agedCopy(): string {
  const dir = copyOfOld()
  fs.utimesSync(databaseFile(dir), new Date('2020-01-01'), new Date('2020-01-01'))
  return dir
}

const jsonBackup = (): Buffer => archive({}, { units: [{ id: 'u1', name: 'neu', areaM2: 80, participates: true }], tenancies: [], costItems: [], meters: [], readings: [], payments: [], settings: {} })
for (const [name, zipOf] of [['Backup mit Datenbank', () => backup], ['Backup von vor der Datenbank (db.json)', jsonBackup]] as const) {
  test(`Hartes Ende an jeder Stelle, ${name}: Der nächste Start zeigt den bisherigen oder den eingespielten Stand, nie einen leeren`, async (t) => {
    const whole = agedCopy()
    const list = await snapshots(whole, restoring(zipOf()))
    assert.equal(await verdict(whole, 'ohne Abbruch'), 'neu')
    const rename = list.findIndex((x) => x.step === `renameSync mietfuchs.sqlite ${DB_BEFORE_RESTORE}`)
    assert.ok(rename > 0 && list.length > rename + 3, list.map((x) => x.step).join('\n'))

    // Zuerst ein zweites Ende, während der nächste Start weitermacht: an allen Stellen bis der Vermerk weg ist, einmal vom
    // Beginn und einmal aus der Lücke ohne Datenbank. `judge` startet auf den Ordnern selbst, deshalb vorher.
    // Der Aufbau aus der db.json ist langsam: dort nur aus der Lücke und nur die Handlungen an Dateien.
    const second: Snapshot[] = []
    for (const from of zipOf === jsonBackup ? [rename + 1] : [rename, rename + 1]) {
      const dir = scratch()
      fs.cpSync(list[from]?.dir ?? '', dir, { recursive: true, preserveTimestamps: true })
      const resumed = await snapshots(dir)
      const done = resumed.findIndex((x) => x.step.startsWith(`rmSync ${RESTORE_NOTE_NAME}`))
      assert.ok(done > 0, resumed.map((x) => x.step).join('\n'))
      second.push(...resumed.slice(0, done + 1).filter((x) => zipOf !== jsonBackup || /^\w+Sync /.test(x.step)).map((x) => ({ ...x, step: `${x.step} (beim Weitermachen)` })))
    }

    const known = new Map<string, string>()
    const results = await judge(list, verdict, known)
    t.diagnostic(results.map((r, i) => `${r} ${list[i]?.step}`).join(' | '))
    // Einmal begonnen, wird es zu Ende geführt; einen Wechsel zurück gibt es nicht
    const firstNew = results.indexOf('neu')
    assert.equal(results.lastIndexOf('alt') < firstNew, true, results.join())
    assert.ok(firstNew <= rename, 'spätestens wenn die bisherige beiseite liegt, gilt der neue Stand')
    const again = await judge(second, verdict, known)
    t.diagnostic(`beim Weitermachen ${again.length} Stellen, zusammen ${known.size} Zustände`)
    assert.deepEqual([...new Set(again)], ['neu'])
  })
}

test('Hartes Ende, wirklich mit SIGKILL: in der Lücke ohne Datenbank und beim Angleichen', async () => {
  const count = path.join(scratch(), 'handlungen.txt')
  const run = async (dir: string, log: string, k: number) => {
    const s = await startServerIn(dir, hook({ NKA_KILL_LOG: log, NKA_KILL_AT: String(k) }))
    try {
      fs.writeFileSync(log, '')
      return await restore(s, backup).catch(() => null)
    } finally {
      await stop(s)
    }
  }
  assert.equal((await run(agedCopy(), count, 0))?.status, 200)
  const steps = fs.readFileSync(count, 'utf8').trim().split('\n')
  for (const wanted of [/^renameSync mietfuchs\.sqlite\.restore-\w+ mietfuchs\.sqlite$/, /^UPDATE "settings"/]) {
    const k = steps.findIndex((x) => wanted.test(x)) + 1
    assert.ok(k > 0, steps.join('\n'))
    const dir = agedCopy()
    assert.equal(await run(dir, path.join(scratch(), 'handlungen.txt'), k), null, 'der Server ist mitten im Einspielen gestorben')
    assert.equal(await verdict(dir, String(wanted)), 'neu')
  }
})

// Der bisherige Bestand steht noch in der db.json, weil ihr Umstieg scheiterte; die Datenbank daneben ist leer.
test('Hartes Ende nach einem gescheiterten Umstieg: Die db.json geht erst, wenn die neue Datenbank liegt', async () => {
  const dir = scratch()
  fs.writeFileSync(path.join(dir, 'db.json'), '{"units":[{"id":"u1","name":"altjson"')
  const list = await snapshots(dir, restoring(backup))
  assert.equal(fs.existsSync(path.join(dir, 'db.json')), false, 'nach dem Einspielen ist sie weg')
  const results = await judge(list, async (at, where) => {
    const s = await startServerIn(at)
    try {
      const res = await fetch(`${s.base}/api/units`)
      if (res.status === 503) return 'gesperrt'
      const units = (await jsonOf<{ name: string }[]>(res)).map((u) => u.name).join()
      assert.equal(units, 'neu', `${where}: Bestand ist „${units}“`)
      assert.equal(fs.existsSync(path.join(at, 'db.json')), false, where)
      return units
    } finally {
      await stop(s)
    }
  })
  assert.equal(results[0], 'gesperrt')
  assert.equal(results.at(-1), 'neu')
  assert.ok(results.lastIndexOf('gesperrt') < results.indexOf('neu'), results.join())
})

test('Ein liegen gebliebener Vermerk nach fertigem Einspielen tut nichts mehr: Zustimmungen bleiben, keine zweite Schranke', async () => {
  const dir = agedCopy()
  const snaps = await snapshots(dir, restoring(backup))
  const note = fs.readFileSync(path.join(snaps.at(-1)?.dir ?? '', RESTORE_NOTE_NAME))
  const change = async (updateCheck: 'on' | 'off') => {
    const s = await startServerIn(dir)
    try {
      await s.api('/api/settings', { method: 'PUT', body: JSON.stringify({ updateCheck }) })
    } finally {
      await stop(s)
    }
  }
  await change('on')
  fs.writeFileSync(path.join(dir, RESTORE_NOTE_NAME), note)
  const s = await startServerIn(dir)
  try {
    assert.equal((await s.api<ClientSettings>('/api/settings')).updateCheck, 'on')
  } finally {
    await stop(s)
  }
  assert.equal(await barriersIn(dir), 1)
  assert.equal(fs.existsSync(path.join(dir, RESTORE_NOTE_NAME)), false)
})

test('Lässt sich der Vermerk nach dem Einspielen nicht löschen, gilt er als erledigt', async () => {
  const dir = agedCopy()
  const s = await startServerIn(dir, hook({ NKA_KILL_HOLD: '^rmSync einspielen-angefangen\\.json$' }))
  try {
    await restoring(backup)(s)
  } finally {
    await stop(s)
  }
  assert.ok(fs.existsSync(path.join(dir, RESTORE_NOTE_NAME)), 'sonst prüft der Test nichts')
  assert.equal(readRestoreNote(dir), null)
  assert.equal(await verdict(dir, 'danach'), 'neu')
})

// ---------- Ohne Server: was der Vermerk nennt und was nicht ----------

// Ein Datenordner mitten im Austausch: Die bisherige Datenbank liegt beiseite, die neue noch unter ihrem Zwischennamen.
async function interrupted({ note = true } = {}): Promise<string> {
  const dir = copyOfOld()
  const staged = path.join(dir, STAGED)
  fs.copyFileSync(databaseFile(dir), staged)
  await rowsOf(staged, "UPDATE units SET name = 'neu'")
  const written = beginExchange(dir, staged, { at: new Date().toISOString(), barrier: 'restore', barrierText: null, consent: null, serials: 1, fetched: [] })
  fs.renameSync(databaseFile(dir), path.join(dir, DB_BEFORE_RESTORE))
  assert.equal(written.phase, 'begun')
  if (!note) fs.rmSync(path.join(dir, RESTORE_NOTE_NAME))
  return dir
}

async function expectBlocked(dir: string, env: NodeJS.ProcessEnv = {}): Promise<string> {
  const s = await startServerIn(dir, env)
  try {
    const res = await fetch(`${s.base}/healthz`)
    assert.equal(res.status, 503)
    const { database } = await jsonOf<HealthReport>(res)
    assert.equal(database?.open, false)
    assert.equal(database?.restoreUnfinished, true)
    const answer = await errorFrom(await fetch(`${s.base}/api/units`))
    assert.ok(answer.includes(database?.detail ?? '?'), answer)
    assert.ok(!answer.includes(dir), 'kein Pfad in der Meldung')
    // Ohne Datenbank sind die Einstellungen nicht erreichbar, der Knopf steht im Hinweis selbst (Database.tsx)
    assert.match(answer, /Klicken Sie unten auf „Backup einspielen …“/)
    assert.doesNotMatch(answer, /Reiter/)
    assert.ok(answer.includes(`„${DB_BEFORE_RESTORE}“`), answer)
    assert.equal(fs.existsSync(databaseFile(dir)), false, 'keine leere Datenbank')
    assert.equal(await unitsIn(path.join(dir, DB_BEFORE_RESTORE)), 'alt')
    return answer
  } finally {
    await stop(s)
  }
}

for (const [name, harm, reason] of [
  ['unvollständig', (file: string) => fs.truncateSync(file, 8192), /nicht brauchbar.*unvollständig/],
  ['leer', (file: string) => fs.truncateSync(file), /nicht brauchbar.*unvollständig/],
  ['beschädigt', (file: string) => { const size = fs.statSync(file).size; fs.writeFileSync(file, Buffer.alloc(size, 7)) }, /nicht brauchbar/],
  ['weg', (file: string) => fs.rmSync(file), /Die Datei fehlt/],
] as const) {
  test(`Ist die neue Datenbank ${name}, wird sie nicht eingesetzt, und die Meldung nennt den bisherigen Stand`, async () => {
    const dir = await interrupted()
    harm(path.join(dir, STAGED))
    assert.match(await expectBlocked(dir), reason)
  })
}

test('Hält ein anderes Programm die neue Datenbank fest, rät die Meldung zum Neustart, und der bringt sie an ihren Platz', async () => {
  const dir = await interrupted()
  for (const hold of ['^renameSync mietfuchs\\.sqlite\\.restore-', '^openSync mietfuchs\\.sqlite\\.restore-']) {
    const answer = await expectBlocked(dir, hook({ NKA_KILL_HOLD: hold }))
    assert.match(answer, /Starten Sie Mietfuchs noch einmal/)
    assert.match(answer, /EBUSY/)
    assert.doesNotMatch(answer, /nicht brauchbar/)
  }
  const s = await startServerIn(dir)
  try {
    assert.deepEqual((await s.api<{ name: string }[]>('/api/units')).map((u) => u.name), ['neu'])
  } finally {
    await stop(s)
  }
})

test('Scheitert der Austausch im Betrieb, rät die Meldung zum Neustart, und der führt ihn zu Ende', async () => {
  const dir = agedCopy()
  const s = await startServerIn(dir, hook({ NKA_KILL_HOLD: '^renameSync mietfuchs\\.sqlite\\.restore-' }))
  try {
    const answer = await restore(s, backup)
    assert.match(JSON.stringify(answer.body), /Starten Sie Mietfuchs neu/)
    const reason = await errorFrom(await fetch(`${s.base}/api/units`))
    assert.match(reason, /Starten Sie Mietfuchs neu/)
    assert.ok(!reason.includes(dir), 'kein Pfad an den Datenrouten')
  } finally {
    await stop(s)
  }
  assert.equal(await verdict(dir, 'nach dem Neustart'), 'neu')
})

// Der Rat der Meldung, wörtlich ausgeführt: Verschoben wird genau, was sie nennt.
test('Ganz neu anfangen: Was die Meldung zu verschieben nennt, genügt', async () => {
  for (const [json, note] of [[false, true], [true, true], [false, false]] as const) {
    const dir = await interrupted({ note })
    if (json) fs.writeFileSync(path.join(dir, 'db.json'), '{"units":[{"id":"u1","name":"altjson"')
    if (note) fs.truncateSync(path.join(dir, STAGED), 8192)
    const advice = /Wollen Sie ganz neu anfangen, (.*?) in einen anderen Ordner/.exec(await expectBlocked(dir))?.[1] ?? assert.fail('der Rat fehlt')
    const named = [...advice.matchAll(/„([^“]+)“/g)].map((m) => m[1] ?? '')
    assert.ok(named.length > 0, advice)
    const away = scratch()
    for (const name of named) fs.renameSync(path.join(dir, name), path.join(away, name))
    const s = await startServerIn(dir, {}, { realFirstStart: true })
    try {
      assert.deepEqual(await s.api('/api/units'), [], advice)
    } finally {
      await stop(s)
    }
  }
})

test('Ohne Vermerk (frühere Fassung) nennt die Meldung beide Stände, und ein Backup einspielen hilft heraus', async () => {
  const dir = await interrupted({ note: false })
  assert.ok((await expectBlocked(dir)).includes(`„${STAGED}“`))
  const s = await startServerIn(dir)
  try {
    assert.equal((await restore(s, backup)).status, 200)
    assert.equal((await s.api<HealthReport>('/healthz')).database?.restoreUnfinished, undefined)
    assert.deepEqual((await s.api<{ name: string }[]>('/api/units')).map((u) => u.name), ['neu'])
  } finally {
    await stop(s)
  }
})

test('Ein liegengebliebenes restore-<id> ersetzt nie einen vorhandenen Stand, auch nicht mit altem Vermerk', async () => {
  for (const note of [true, false]) {
    const dir = await interrupted({ note })
    // Jemand hat den bisherigen Stand zurückgelegt und damit gearbeitet
    fs.copyFileSync(path.join(dir, DB_BEFORE_RESTORE), databaseFile(dir))
    await rowsOf(databaseFile(dir), "UPDATE units SET name = 'weitergearbeitet'")
    const s = await startServerIn(dir)
    try {
      assert.deepEqual((await s.api<{ name: string }[]>('/api/units')).map((u) => u.name), ['weitergearbeitet'])
    } finally {
      await stop(s)
    }
    assert.equal(fs.existsSync(path.join(dir, RESTORE_NOTE_NAME)), false)
    assert.equal(await unitsIn(path.join(dir, STAGED)), 'neu', 'die Datei bleibt liegen')
  }
})

test('Übernahme aus einem bisherigen Mietfuchs: Nach dem Beenden steht auch fest, woher die Daten kommen', async () => {
  const dir = await interrupted()
  const from = tempDir()
  dirs.push(from)
  writePending(dir, { version: 1, at: new Date().toISOString(), from, staged: STAGED.replace('.restore-', '.kopie-') })
  const s = await startServerIn(dir, { NKA_RUNTIME: 'desktop', NKA_TEST_HOME: from, NKA_TEST_OLD_PORT: '9' })
  try {
    assert.deepEqual((await s.api<{ name: string }[]>('/api/units')).map((u) => u.name), ['neu'])
    assert.equal(readDecision(dir)?.from, from)
  } finally {
    await stop(s)
  }
})

// ---------- Ein Ende vor dem Austausch (#1562) ----------
// Der Start sagt, dass nichts eingespielt wurde, aber nur, wenn das feststeht: Reste allein beweisen es nicht, sie bleiben auch
// nach einem gelungenen oder abgelehnten Einspielen liegen, wenn ein anderes Programm sie festhält.
const NOT_DONE = /Einspielen .* hat nicht stattgefunden.* gilt weiter der bisherige Bestand/s
const LEFTOVERS = ['restore-upload-0123456789abcdef.zip', 'mietfuchs.sqlite.kopie-0123456789abcdef']
function addLeftovers(dir: string): void {
  for (const name of LEFTOVERS) fs.writeFileSync(path.join(dir, name), 'halb')
  fs.mkdirSync(path.join(dir, 'restore-0123456789abcdef'))
}
// Die Zeile steht vor der Bereitschaft des Servers in der Ausgabe; danach noch einen Augenblick für die Pipe
async function printedBy(dir: string): Promise<string> {
  const s = await startServerIn(dir)
  try {
    await new Promise((r) => setTimeout(r, 300))
    return s.output()
  } finally {
    await stop(s)
  }
}
const restoringSnapshot = async (s: Server): Promise<void> => {
  const route = `/api/prior-versions/${DB_BEFORE_RESTORE}/restore`
  const { token } = await s.api<{ token: string }>(`${route}/preview`, { method: 'POST', body: '{}' })
  await s.api(route, { method: 'POST', body: JSON.stringify({ token }) })
}

for (const [name, work, after] of [
  ['Backup', restoring, 'neu'], ['Sicherung', () => restoringSnapshot, 'uralt'], ['Backup von vor der Datenbank', () => restoring(jsonBackup()), 'neu'],
] as const) {
  test(`Ende vor dem Austausch, ${name}: Der Start sagt es einmal, und nach einem fertigen Einspielen nie`, async () => {
    const dir = agedCopy()
    const list = await snapshots(dir, work(backup))
    const last = list.find((x) => x.step === `rmSync ${PREPARATION_NAME}`)
    assert.ok(last, list.map((x) => x.step).join('\n'))
    addLeftovers(last.dir)
    const printed = await printedBy(last.dir)
    assert.match(printed, NOT_DONE)
    assert.ok(!printed.includes('0123456789abcdef'), 'keine Namen der Reste')
    assert.equal(await unitsIn(databaseFile(last.dir)), 'alt')
    assert.deepEqual(fs.readdirSync(last.dir).filter((n) => n.startsWith('restore-') || n.includes('.kopie-') || n === PREPARATION_NAME), [])
    assert.doesNotMatch(await printedBy(last.dir), NOT_DONE)

    // Fertig eingespielt, aber die Reste ließen sich nicht löschen
    assert.equal(fs.existsSync(path.join(dir, PREPARATION_NAME)), false)
    addLeftovers(dir)
    assert.doesNotMatch(await printedBy(dir), NOT_DONE)
    assert.equal(await unitsIn(databaseFile(dir)), after)
  })
}

const relocating = (home: string): NodeJS.ProcessEnv => ({ NKA_RUNTIME: 'desktop', NKA_TEST_HOME: home, NKA_TEST_LOCATIONS_FILE: path.join(home, 'orte.json'), NKA_TEST_OLD_PORT: '9' })

test('Übernahme bisheriger Daten, vor dem Umschalten beendet: Der Start sagt es', async () => {
  const [home, source, dir] = [scratch(), copyOfOld(), agedCopy()]
  const s = await startServerIn(dir, { ...relocating(home), NKA_TEST_EXIT_BEFORE_SWITCH: '1' })
  try {
    const { candidate } = await s.api<{ candidate: { id: string } }>('/api/relocation/inspect', { method: 'POST', body: JSON.stringify({ folder: source }) })
    await s.api('/api/relocation/adopt', { method: 'POST', body: JSON.stringify({ id: candidate.id, replace: true }) }).catch(() => null)
    await waitForExit(s.child)
  } finally {
    await stop(s)
  }
  assert.ok(fs.existsSync(path.join(dir, PREPARATION_NAME)))
  assert.match(await printedBy(dir), NOT_DONE)
})

test('Abgelehntes Backup: Der Fehler ist gezeigt, liegen gebliebene Reste lösen beim Start keinen Satz aus', async () => {
  const dir = copyOfOld()
  const s = await startServerIn(dir)
  try {
    assert.equal((await restore(s, Buffer.from('kein Archiv'))).status, 400)
  } finally {
    await stop(s)
  }
  assert.equal(fs.existsSync(path.join(dir, PREPARATION_NAME)), false)
  addLeftovers(dir)
  assert.doesNotMatch(await printedBy(dir), NOT_DONE)
})

// Sobald die Antwort hinausgeht, kennt der Nutzer das Ergebnis; endet Mietfuchs dann, darf der nächste Start nichts mehr
// behaupten. Der Server stirbt hier im selben Atemzug, in dem er antwortet (killAt.mjs).
const inspect = async (s: Server, folder: string): Promise<{ candidate?: { id: string }, backup?: { id: string } }> =>
  s.api('/api/relocation/inspect', { method: 'POST', body: JSON.stringify({ folder }) })
const zipFile = (content: Buffer): string => {
  const file = path.join(scratch(), 'mietfuchs-backup.zip')
  fs.writeFileSync(file, content)
  return file
}
const sendJson = async (s: Server, route: string, body: unknown): Promise<number> =>
  (await fetch(`${s.base}${route}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).status
const relocateBackup = (content: () => Buffer) => async (s: Server): Promise<number> =>
  sendJson(s, '/api/relocation/restore-backup', { id: (await inspect(s, zipFile(content()))).backup?.id, replace: true })
const adoptFrom = (spoil: (folder: string) => void) => async (s: Server): Promise<number> => {
  const folder = copyOfOld()
  const id = (await inspect(s, folder)).candidate?.id
  spoil(folder)
  return sendJson(s, '/api/relocation/adopt', { id, replace: true })
}
const restoreSnapshot = (spoil: boolean) => async (s: Server, dir: string): Promise<number> => {
  if (spoil) fs.writeFileSync(path.join(dir, DB_BEFORE_RESTORE), 'keine Datenbank')
  const route = `/api/prior-versions/${DB_BEFORE_RESTORE}/restore`
  const { token } = await s.api<{ token: string }>(`${route}/preview`, { method: 'POST', body: '{}' })
  return sendJson(s, route, { token })
}
const damaged = (): Buffer => archive({ 'mietfuchs.sqlite': 'keine Datenbank' }, null)
for (const [name, status, work] of [
  ['Backup, kein Archiv', 400, async (s) => (await restore(s, Buffer.from('kein Archiv'))).status],
  ['Backup mit beschädigter Datenbank', 400, async (s) => (await restore(s, damaged())).status],
  ['Backup eingespielt', 200, async (s) => (await restore(s, backup)).status],
  ['Backup beim Umzug, beschädigte Datenbank', 400, relocateBackup(damaged)],
  ['Backup beim Umzug eingespielt', 200, relocateBackup(() => backup)],
  ['Übernahme abgelehnt', 400, adoptFrom((folder) => fs.writeFileSync(databaseFile(folder), 'keine Datenbank'))],
  ['Übernahme fertig', 200, adoptFrom(() => undefined)],
  ['Sicherung abgelehnt', 400, restoreSnapshot(true)],
  ['Sicherung eingespielt', 200, restoreSnapshot(false)],
] as [string, number, (s: Server, dir: string) => Promise<number>][]) {
  test(`Ende gleich nach der Antwort, ${name}: Der Vermerk über die Vorbereitung ist schon weg`, async () => {
    const dir = agedCopy()
    const s = await startServerIn(dir, { ...hook({ NKA_KILL_ANSWER: '^POST /api/(restore|relocation/(adopt|restore-backup)|prior-versions/[^/]+/restore)$' }), ...relocating(scratch()) })
    try {
      assert.equal(await work(s, dir), status)
      await waitForExit(s.child)
    } finally {
      await stop(s)
    }
    assert.equal(s.child.signalCode, 'SIGKILL', 'sonst prüft der Test nichts')
    assert.equal(fs.existsSync(path.join(dir, PREPARATION_NAME)), false)
  })
}

test('Lässt sich der Vermerk über die Vorbereitung nicht löschen, behauptet der Start nach dem Einspielen trotzdem nichts', async () => {
  const dir = agedCopy()
  const s = await startServerIn(dir, hook({ NKA_KILL_HOLD: `^rmSync ${PREPARATION_NAME}$` }))
  try {
    await restoring(backup)(s)
  } finally {
    await stop(s)
  }
  assert.ok(fs.existsSync(path.join(dir, PREPARATION_NAME)), 'sonst prüft der Test nichts')
  assert.doesNotMatch(await printedBy(dir), NOT_DONE)
})

test('Vermerk über die Vorbereitung: Er gilt nur lesbar und nur ohne Sicherung von einem späteren Austausch', async () => {
  const dir = scratch()
  const before = path.join(dir, DB_BEFORE_RESTORE)
  const setBefore = (offsetMs: number): void => {
    fs.writeFileSync(before, 'x')
    const at = new Date(Date.now() + offsetMs)
    fs.utimesSync(before, at, at)
  }
  assert.equal(await takeUnfinishedPreparation(dir), false, 'kein Vermerk')
  markPreparation(dir)
  assert.equal(await takeUnfinishedPreparation(dir), true)
  assert.equal(await takeUnfinishedPreparation(dir), false, 'nur einmal')
  setBefore(-60_000)
  markPreparation(dir)
  assert.equal(await takeUnfinishedPreparation(dir), true, 'eine frühere Sicherung stört nicht')
  markPreparation(dir)
  setBefore(1000)
  assert.equal(await takeUnfinishedPreparation(dir), false, 'seither wurde ausgetauscht')
  fs.writeFileSync(path.join(dir, PREPARATION_NAME), '{"at":')
  assert.equal(await takeUnfinishedPreparation(dir), false, 'halb geschrieben')
})

test('Abbruch im Austausch: Der Start führt das Einspielen zu Ende und sagt nicht, es habe nicht stattgefunden', async () => {
  const dir = await interrupted()
  addLeftovers(dir)
  assert.doesNotMatch(await printedBy(dir), NOT_DONE)
  assert.equal(await unitsIn(databaseFile(dir)), 'neu')
})

test('Ein wirklich leerer Datenordner startet wie bisher, auch neben einer alten Sicherung', async () => {
  for (const withBackup of [false, true]) {
    const dir = tempDir()
    dirs.push(dir)
    if (withBackup) fs.copyFileSync(databaseFile(old), path.join(dir, DB_BEFORE_RESTORE))
    const s = await startServerIn(dir, {}, { realFirstStart: true })
    try {
      assert.deepEqual(await s.api('/api/units'), [])
    } finally {
      await stop(s)
    }
  }
})

test('Der Vermerk über ein angefangenes Update gehört zum bisherigen Stand und geht mit dem Einspielen', async () => {
  const dir = copyOfOld()
  fs.writeFileSync(path.join(dir, UPDATE_START_NAME), '{}')
  const staged = path.join(dir, STAGED)
  fs.copyFileSync(databaseFile(dir), staged)
  await exchangeDatabase(dir, beginExchange(dir, staged, { at: new Date().toISOString(), barrier: 'restore', barrierText: null, consent: null, serials: 1, fetched: [] }))
  assert.equal(fs.existsSync(path.join(dir, UPDATE_START_NAME)), false)
})
