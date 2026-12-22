// #455: Welche Positionen Teile derselben Rechnung sind, sagt die Quelle (`sourceId`). Der eingefrorene Datenschritt behält
// seine eigene Kopie der früheren Heuristik, denn ein veröffentlichter Schritt ändert sich nie.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

test('#455: der eingefrorene Datenschritt behält seine eigene Kopie der Heuristik', () => {
  const step = fs.readFileSync(path.join(ROOT, 'server/src/db/dataSteps/0077_quellrechnung.ts'), 'utf8')
  assert.match(step, /const familyKey = /)
  assert.doesNotMatch(step, /from '[^']*shared\//, 'eine Kopie, kein Import aus shared/')
})
