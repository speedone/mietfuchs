import { test } from 'node:test'
import assert from 'node:assert/strict'
import { findings, recheckAll, report } from '../../scripts/virustotal-check.mjs'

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
  assert.equal(c.error, 'Analyse nicht rechtzeitig fertig')
  assert.ok(s.minutes() < 45, `${s.minutes()} Minuten`)
  assert.match(report([a, b, c]), /a\.exe \| sauber \(0 ohne Befund\) \(Stand 2026-12-18\)/)
})

test('VirusTotal: Eine unbekannte Datei hält die übrigen nicht auf, ein abgelehnter Schlüssel bricht ab (#1190)', async () => {
  const [a, b] = await recheckAll('k', targets.slice(0, 2), service({ b: 1 }).io)
  assert.equal(a.error, 'VirusTotal kennt die Datei nicht')
  assert.equal(b.error, undefined)
  const s = service({})
  await assert.rejects(recheckAll('k', targets, { ...s.io, fetch: async () => new Response('{}', { status: 401 }) }), /lehnt den Schlüssel ab/)
})
