import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { findings, recheckAll, report, run } from '../../scripts/virustotal-check.mjs'

// Ergebnis von v0.15.1 (gekürzt): Nur malicious und suspicious zählen, sortiert nach Scanner
test('VirusTotal: Befunde sind die Scanner mit malicious oder suspicious', () => {
  const found = findings({
    BitDefender: { category: 'malicious', result: 'GT:JS.PolinRider.2.D8C08B1B' },
    Kaspersky: { category: 'undetected', result: null },
    Avast: { category: 'type-unsupported', result: null },
    Arcabit: { category: 'malicious', result: 'GT:JS.PolinRider.2.D8C08B1B' },
    Zillya: { category: 'suspicious', result: 'Heur' },
  })
  assert.deepEqual(found.map((f) => `${f.engine}:${f.category}`), ['Arcabit:malicious', 'BitDefender:malicious', 'Zillya:suspicious'])
  assert.deepEqual(findings({}), [])
})

test('VirusTotal: Bericht nennt je Datei Befunde, sauber oder den Grund, warum nicht geprüft', () => {
  const md = report([
    { file: 'a/server.mjs', sha256: 'aa', stats: { undetected: 62 }, found: [] },
    { file: 'b/Mietfuchs-Setup-0.15.2.exe', sha256: 'bb', stats: null, found: [{ engine: 'BitDefender', category: 'malicious', result: 'GT:JS.X' }] },
    { file: 'c/Mietfuchs-0.15.2-intel.dmg', sha256: 'cc', stats: null, found: [], error: 'Analyse HTTP 500' },
  ])
  assert.match(md, /\| server\.mjs \| sauber \(62 ohne Befund\) \| \[Analyse\]\(https:\/\/www\.virustotal\.com\/gui\/file\/aa\) \|/)
  assert.match(md, /Mietfuchs-Setup-0\.15\.2\.exe \| BitDefender: malicious GT:JS\.X/)
  assert.match(md, /intel\.dmg \| nicht geprüft: Analyse HTTP 500/)
})

// #1190: VirusTotal und die Uhr nachgestellt; `ready` sagt, nach wie vielen Minuten die Analyse einer Datei fertig ist
function service(ready: Record<string, number>, known: Record<string, { daysAgo: number; results: Record<string, { category: string; result: string | null }> }> = {}) {
  const start = Date.UTC(2026, 11, 21, 6)
  let now = start
  const calls: string[] = []
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
  return {
    calls,
    minutes: () => (now - start) / 60_000,
    io: {
      now: () => now,
      sleep: async (ms: number) => { now += ms },
      fetch: async (url: string, init?: RequestInit) => {
        const [kind, id, action] = url.split('/api/v3/')[1].split('/')
        calls.push(`${init?.method ?? 'GET'} ${kind} ${id}`)
        if (action === 'analyse') return id in ready ? json({ data: { id } }) : json({}, 404)
        if (kind === 'analyses') {
          return json({ data: { attributes: now - start >= ready[id] * 60_000 ? { status: 'completed', stats: { undetected: 60 }, results: {} } : { status: 'queued' } } })
        }
        const k = known[id]
        return k ? json({ data: { attributes: { last_analysis_date: start / 1000 - k.daysAgo * 86_400, last_analysis_stats: {}, last_analysis_results: k.results } } }) : json({}, 404)
      },
    },
  }
}
const targets = ['a', 'b', 'c'].map((sha256) => ({ sha256, name: `${sha256}.exe` }))

test('VirusTotal: Nachscan fordert erst alle Analysen an und wartet gemeinsam (#1190)', async () => {
  const s = service({ a: 25, b: 25, c: 20 })
  const checked = await recheckAll('k', targets, s.io)
  assert.deepEqual(s.calls.slice(0, 3), ['POST files a', 'POST files b', 'POST files c'])
  assert.deepEqual(checked.map((c) => [c.file, c.error, c.found.length]), [['a.exe', undefined, 0], ['b.exe', undefined, 0], ['c.exe', undefined, 0]])
  assert.ok(s.minutes() < 30, `${s.minutes()} Minuten`)
})

test('VirusTotal: Wird eine Analyse nicht fertig, zählt der letzte Stand mit Datum, und der Lauf bleibt unter einer Stunde (#1190)', async () => {
  const hit = { BitDefender: { category: 'malicious', result: 'GT:JS.X' } }
  const s = service({ a: 999, b: 999, c: 999 }, { a: { daysAgo: 3, results: {} }, b: { daysAgo: 40, results: hit }, c: { daysAgo: 40, results: {} } })
  const [a, b, c] = await recheckAll('k', targets, s.io)
  assert.equal(a.analysedOn, '2026-12-18')
  assert.equal(b.found[0].engine, 'BitDefender', 'ein alter Treffer geht nicht als „nicht geprüft“ durch')
  assert.equal(c.error, 'neue Analyse nicht rechtzeitig fertig')
  assert.ok(s.minutes() < 47, `${s.minutes()} Minuten`)
  assert.match(report([a, b, c]), /a\.exe \| sauber \(0 ohne Befund\) \(Stand 2026-12-18\)/)
})

test('VirusTotal: Eine unbekannte Datei hält die übrigen nicht auf, ein abgelehnter Schlüssel bricht ab (#1190)', async () => {
  const [a, b] = await recheckAll('k', targets.slice(0, 2), service({ b: 1 }).io)
  assert.equal(a.error, 'VirusTotal kennt die Datei nicht')
  assert.equal(b.error, undefined)
  const s = service({})
  await assert.rejects(recheckAll('k', targets, { ...s.io, fetch: async () => new Response('{}', { status: 401 }) }), /lehnt den Schlüssel ab/)
})

const HIT = { BitDefender: { category: 'malicious', result: 'GT:JS.X' } }
const HASH = 'a'.repeat(64)
// Was der Lauf ausgibt, ohne es in die Ausgabe der Tests zu schreiben
async function outcome(args: string[], env: Record<string, string | undefined>, io: Parameters<typeof run>[2]) {
  const lines: string[] = []
  const log = console.log
  console.log = (...a: unknown[]) => { lines.push(a.join(' ')) }
  try {
    return { code: await run(args, { VT_API_KEY: 'k', ...env }, io), out: lines.join('\n') }
  } finally {
    console.log = log
  }
}

test('VirusTotal: Exit-Codes des Nachscans: sauber 0, Treffer 1, gar kein Ergebnis 1, ohne Schlüssel 1 (#1190)', async () => {
  const args = ['--hash', `${HASH}:a.exe`]
  assert.equal((await outcome(args, {}, service({ [HASH]: 1 }).io)).code, 0)
  const hit = service({ [HASH]: 999 }, { [HASH]: { daysAgo: 40, results: HIT } })
  assert.equal((await outcome(args, {}, hit.io)).code, 1)
  assert.equal((await outcome(args, { VT_PRUEFUNG: 'warnen' }, service({}, { [HASH]: { daysAgo: 1, results: HIT } }).io)).code, 0)
  const none = await outcome(args, {}, service({}).io)
  assert.equal(none.code, 1)
  assert.match(none.out, /::error::Keine Datei wurde/)
  assert.equal((await outcome(args, { VT_API_KEY: '' }, service({}).io)).code, 1)
})

test('VirusTotal beim Release: Ein bekannter Treffer bleibt einer, wenn der Dienst danach ausfällt; ein bloßer Ausfall hält nichts auf (#1190)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nka-vt-'))
  try {
    const file = path.join(dir, 'server.mjs')
    fs.writeFileSync(file, 'x')
    const sha = crypto.createHash('sha256').update('x').digest('hex')
    const failures: [string, () => Response][] = [['500', () => new Response('', { status: 500 })], ['429', () => new Response('', { status: 429 })], ['Netz', () => { throw new TypeError('fetch failed') }]]
    for (const [what, fail] of failures) {
      const s = service({}, { [sha]: { daysAgo: 1, results: HIT } })
      let first = true
      const io = { ...s.io, fetch: async (url: string, init?: RequestInit) => { if (first) { first = false; return s.io.fetch(url, init) } return fail() } }
      const r = await outcome([file], {}, io)
      assert.equal(r.code, 1, what)
      assert.match(r.out, /server\.mjs: BitDefender malicious GT:JS\.X \(Stand /, what)
      assert.equal((await outcome([file], {}, { ...service({}).io, fetch: async () => fail() })).code, 0, `${what}: nur Ausfall`)
    }
    // Der Fehlalarm ist behoben: Die neue Analyse gilt
    assert.equal((await outcome([file], {}, service({ [sha]: 1 }, { [sha]: { daysAgo: 1, results: HIT } }).io)).code, 0)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('VirusTotal: Aussetzer werden überbrückt, und auch mit lauter 429 oder hängenden Anfragen bleibt der Lauf unter der Stunde (#1190)', async () => {
  // Von den ersten zehn Anfragen scheitert jede zweite, am Netz, mit 500, 429 oder kaputter Antwort: Am Ende stehen trotzdem alle Ergebnisse da
  const s = service({ a: 5, b: 5, c: 5 }, Object.fromEntries(['a', 'b', 'c'].map((k) => [k, { daysAgo: 1, results: {} }])))
  let n = 0
  const flaky = { ...s.io, fetch: async (url: string, init?: RequestInit) => {
    n++
    if (n > 10) return s.io.fetch(url, init)
    if (n % 8 === 2) throw new TypeError('fetch failed')
    if (n % 8 === 4) return new Response('', { status: 500 })
    if (n % 8 === 6) return new Response('', { status: 429 })
    if (n % 8 === 0) return new Response('kaputt')
    return s.io.fetch(url, init)
  } }
  assert.deepEqual((await recheckAll('k', targets, flaky)).map((c) => c.error), [undefined, undefined, undefined])

  const busy = service({ a: 999, b: 999, c: 999 })
  await recheckAll('k', targets, { ...busy.io, fetch: async () => new Response('', { status: 429 }) })
  assert.ok(busy.minutes() < 50, `429: ${busy.minutes()} Minuten`)
  const slow = service({ a: 999, b: 999, c: 999 })
  await recheckAll('k', targets, { ...slow.io, fetch: async (url: string, init?: RequestInit) => { await slow.io.sleep(60_000); if (init?.method === 'POST') return slow.io.fetch(url, init); throw new TypeError('timeout') } })
  assert.ok(slow.minutes() < 50, `hängt: ${slow.minutes()} Minuten`)
})

test('VirusTotal: Jedes Ergebnis kommt sofort, und eine Analyse ohne Ergebnisse ist nicht sauber (#1190)', async () => {
  const s = service({ a: 5, b: 999, c: 999 })
  const at: [string, number][] = []
  await recheckAll('k', targets, s.io, (c) => { at.push([c.file, s.minutes()]) })
  assert.equal(at[0][0], 'a.exe')
  assert.ok(at[0][1] < 8, `${at[0][1]} Minuten`)
  const empty = service({ a: 1 })
  const io = { ...empty.io, fetch: async (url: string, init?: RequestInit) => (url.includes('/analyses/') ? new Response(JSON.stringify({ data: { attributes: { status: 'completed' } } })) : empty.io.fetch(url, init)) }
  assert.notEqual((await recheckAll('k', targets.slice(0, 1), io))[0].error, undefined)
})
