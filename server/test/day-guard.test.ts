// Wächter (#1231): „Heute“ und der Tag eines gespeicherten Zeitpunkts kommen aus shared/today.ts (`localDay`, `dayOfStamp`). Der
// Anfang eines Zeitpunkts in UTC ist kurz nach Mitternacht der Vortag.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const CUT = String.raw`\s*\??\.\s*(?:slice|substring|substr)\(0,\s*(?:4|7|10)\)`
// `new Date().toISOString().slice(…)`, auch mit `Date.now()`
const NOW = new RegExp(String.raw`new Date\((?:Date\.now\(\))?\)\s*\.toISOString\(\)\s*\.(?:slice|substring|substr|split)\(`)
// Ein Feld, das auf `At` endet; `sentAt` und `claimedAt` sind reine Tage
const STAMP = new RegExp(String.raw`\b(?!sentAt\b|claimedAt\b)[a-z]\w*At\b!?(?:\s*\?\?\s*''\))?${CUT}`)
// Die Bank nennt den Zeitpunkt ihres Auszugs selbst nach Ortszeit
const ALLOWED = [['server/src/bank/importPlan.ts', 's.createdAt.slice(0, 10)']] as const

const files = (dir: string): string[] => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
  const at = path.posix.join(dir, e.name)
  return e.isDirectory() ? files(at) : /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [at] : []
})
const problem = (line: string): boolean => NOW.test(line) || STAMP.test(line)

test('Kein Tag aus dem Anfang eines Zeitpunkts in UTC', () => {
  const found = ['server/src', 'client/src', 'shared'].flatMap(files).flatMap((file) =>
    fs.readFileSync(path.join(ROOT, file), 'utf8').split('\n').flatMap((line, i) =>
      problem(line.replace(/\/\/ .*$/, '')) && !ALLOWED.some(([f, part]) => f === file && line.includes(part)) ? [`${file}:${i + 1}: ${line.trim().slice(0, 140)}`] : []))
  assert.deepEqual(found, [], `Bitte localDay bzw. dayOfStamp aus shared/today.ts nehmen:\n${found.join('\n')}`)
})

test('Der Wächter erkennt die alten Schreibweisen und lässt reine Tage durch', () => {
  for (const bad of ['new Date().toISOString().slice(0, 10)', "new Date().toISOString().split('T')[0]", 'c.closedAt.slice(0, 10)', 's.closedAt?.slice(0, 10) ?? asOf', 'data.closed!.closedAt.slice(0, 4)', 'uploadedAt.slice(0, 7)']) assert.ok(problem(bad), bad)
  for (const good of ['c.sentAt.slice(0, 10)', 'new Date(ms).toISOString().slice(0, 10)', 't.start.slice(0, 7)', 'dayOfStamp(c.closedAt)']) assert.ok(!problem(good), good)
})
