// Wächter (#1361): Ablesungen ordnet nur shared/readingOrder.ts. Am selben Tag zählt, in welcher Reihenfolge gerechnet wird
// (mehrere Zählerwechsel eines Tages); wer Ablesungen selbst nach dem Datum sortiert oder die jüngste per Vergleich sucht,
// nimmt an so einem Tag den falschen Stand. Gesucht wird in jeder Quelldatei, die Ablesungen kennt, nach einem Vergleich
// zweier Datumsfelder im Aufruf von `sort` oder `reduce`. Was bleibt, steht unten mit Grund und Anzahl.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
// Datei → wie viele solche Zeilen, und warum sie keine Ablesungen ordnen (oder es dürfen)
const ALLOWED: Record<string, { count: number; why: string }> = {
  'shared/readingOrder.ts': { count: 2, why: 'die eine Stelle: nach dem Tag, und für Listen je Tarif nach der entschiedenen Folge' },
  'shared/tariffs.ts': { count: 1, why: 'früheste Umstellung auf zwei Tarife: gesucht ist der Tag, nicht die Folge am Tag' },
  'server/src/monthlyInfo.ts': { count: 1, why: 'exactConsumption lehnt zwei Ablesungen am selben Tag ab' },
  'server/src/calc.ts': { count: 1, why: 'Zahlungen der Tilgung, keine Ablesungen' },
  'server/src/upcomingDeadlines.ts': { count: 1, why: 'Termine, keine Ablesungen' },
}
const ORDERS = /\.sort\(|\.reduce(<[^>]*>)?\(/
// Der Vergleich muss im Aufruf selbst stehen: Ein Filter nach dem Datum davor ordnet nichts.
// Dazu die Schleife, die sich die jüngste merkt: `if (… r.date >= last.date) last = r`
const KEEPS_LATEST = /\b\w+\.date\s*[<>]=?\s*\w+\.date\s*\)\)?\s*\w+\s*=\s*\w+\s*$/
const ordersByDate = (line: string): boolean => { const at = line.search(ORDERS); return (at >= 0 && BY_DATE.test(line.slice(at))) || KEEPS_LATEST.test(line) }
const BY_DATE = /\b\w+\.date\s*(<=?|>=?|===?)\s*\w+(\.\w+)?\.date\b|\b(compareText|byText)\(\s*\w+(\.\w+)?\.date\s*,\s*\w+(\.\w+)?\.date\s*\)|\.date\.localeCompare\(|\.sort\(byDate\)/

function sources(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name)
    if (e.isDirectory()) { if (!['node_modules', 'testing', 'legacy', 'dist'].includes(e.name)) sources(full, out) }
    else if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) && !e.name.endsWith('.d.ts')) out.push(full)
  }
  return out
}

test('Ablesungen ordnet nur shared/readingOrder.ts: keine eigene Sortierung nach dem Datum', () => {
  const found = new Map<string, string[]>()
  for (const file of ['server/src', 'shared', 'client/src'].flatMap((d) => sources(path.join(root, d)))) {
    const text = fs.readFileSync(file, 'utf8')
    if (!/[Rr]eading/.test(text)) continue
    const lines = text.split('\n').filter((line) => !/^\s*(\/\/|\*)/.test(line) && ordersByDate(line))
    if (lines.length > 0) found.set(path.relative(root, file).split(path.sep).join('/'), lines.map((l) => l.trim().slice(0, 140)))
  }
  for (const [file, lines] of found) {
    assert.equal(lines.length, ALLOWED[file]?.count ?? 0, `${file}: Ablesungen ordnet orderReadings oder latestOf aus shared/readingOrder.ts. Ist es keine Ablesung, trag die Datei hier mit Grund ein.\n${lines.join('\n')}`)
  }
  for (const file of Object.keys(ALLOWED)) assert.ok(found.has(file), `${file}: Der Eintrag bindet nichts mehr, streich ihn`)
})

test('Der Wächter erkennt die Formen, in denen bisher sortiert wurde', () => {
  for (const line of [
    'const sorted = [...others].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))',
    'readings.reduce<R | null>((a, r) => (a === null || r.date >= a.date ? r : a), null)',
    'const rs = [...readingsOf(m.id)].sort((x, y) => compareText(x.date, y.date))',
    'own.filter((r) => r.replacement === true).sort((a, b) => byText(a.date, b.date))',
    'list.sort((a, b) => b.date.localeCompare(a.date))',
    'const sorted = readings.map((r, i) => ({ r, i })).sort((a, b) => (a.r.date < b.r.date ? -1 : 1))',
    'inside.sort(byDate)',
    '  for (const r of readings) if (r.meterId === meterId && (last === null || r.date >= last.date)) last = r',
  ]) assert.ok(ordersByDate(line), line)
  // Nur die Tage zu sortieren ordnet keine Ablesungen.
  assert.ok(!ordersByDate('const dates = own.filter((o) => o.date > r.date).map((r) => r.date).sort()'))
})
