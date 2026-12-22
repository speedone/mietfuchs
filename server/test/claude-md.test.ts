// Was Claude Code von selbst lädt, bleibt klein (#866). Eine CLAUDE.md in einem Unterordner und eine Regel mit `paths`
// werden ab 40.000 Zeichen (Kontext von 200.000 Token) abgeschnitten, und zwar still: server/src/CLAUDE.md war auf
// 450.000 Zeichen gewachsen, die Regeln der Berechnung kamen nie an. Die Grenzen hier liegen weit darunter, weil jede
// Zeile bei jeder Arbeit mitgelesen wird. Wer an sie stößt, kürzt oder verschiebt die Begründung nach docs/entwicklung.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const RULES = '.claude/rules'
const read = (file: string): string => fs.readFileSync(path.join(ROOT, file), 'utf8')

const NESTED = ['client/CLAUDE.md', 'server/src/CLAUDE.md', 'server/src/ai/CLAUDE.md', 'server/src/db/CLAUDE.md', 'scripts/CLAUDE.md']
const rules = fs.readdirSync(path.join(ROOT, RULES)).filter((f) => f.endsWith('.md')).map((f) => `${RULES}/${f}`)

test('CLAUDE.md und Regeln bleiben unter ihrer Größe', () => {
  const limits: [string, number][] = [['CLAUDE.md', 12000], ...NESTED.map((f): [string, number] => [f, 13000]), ...rules.map((f): [string, number] => [f, 6500])]
  for (const [file, max] of limits) {
    const size = [...read(file)].length
    assert.ok(size <= max, `${file} hat ${size} Zeichen, erlaubt sind ${max}: kürzen oder die Begründung nach docs/entwicklung verschieben`)
  }
})

test('Jede Regel lädt nur mit passenden Dateien, und jedes Muster trifft eine', () => {
  assert.ok(rules.length > 0)
  for (const file of rules) {
    const head = /^---\npaths:\n((?: {2}- "[^"]+"\n)+)---\n/.exec(read(file))?.[1] ?? assert.fail(`${file}: Kopf mit paths fehlt, die Regel lüde in jeder Sitzung`)
    for (const [, pattern = ''] of head.matchAll(/- "([^"]+)"/g)) {
      assert.ok(fs.globSync(pattern, { cwd: ROOT, exclude: (f) => /node_modules|worktrees/.test(String(f)) }).length > 0, `${file}: ${pattern} trifft keine Datei`)
    }
  }
})

test('Verweise in CLAUDE.md, Regeln und docs/entwicklung führen zu einer Datei', () => {
  const docs = fs.readdirSync(path.join(ROOT, 'docs/entwicklung')).map((f) => `docs/entwicklung/${f}`)
  for (const file of ['CLAUDE.md', ...NESTED, ...rules, ...docs]) {
    for (const [, target = ''] of read(file).matchAll(/\]\(([^)\s#]+)/g)) {
      if (/^[a-z]+:/.test(target)) continue
      assert.ok(fs.existsSync(path.join(ROOT, path.dirname(file), target)), `${file}: ${target} gibt es nicht`)
    }
    for (const [, target = ''] of read(file).matchAll(/`(docs\/[\w./-]+\.md)`/g)) assert.ok(fs.existsSync(path.join(ROOT, target)), `${file}: ${target} gibt es nicht`)
  }
})
