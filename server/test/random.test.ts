// Der gemeinsame Zufall der Tests (#1543): wiederholt sich nicht, ist grob gleichverteilt, und der alte Generator kommt
// nicht zurück. Der alte wiederholte sich nach 10.466 Zahlen, und `seed % 2` war in mehr als 99 von 100 Fällen 0.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { makeDice, makeRng } from '../../shared/testing/random.ts'

const ROOT = fileURLToPath(new URL('../../', import.meta.url))

test('Zufall: die ersten 10 Zahlen kehren in einer Million Ziehungen nicht als Folge wieder, gleicher Startwert gibt dieselbe Folge', () => {
  for (const seed of [0, 1, 7, 20261222]) {
    const start = Array.from({ length: 10 }, ((rnd) => () => rnd())(makeRng(seed)))
    const rnd = makeRng(seed)
    assert.deepEqual(Array.from({ length: 10 }, () => rnd()), start, `Startwert ${seed}`)
    let hits = 0
    for (let i = 0; i < 1_000_000; i++) {
      const x = rnd()
      assert.ok(x >= 0 && x < 1)
      hits = x === start[hits] ? hits + 1 : x === start[0] ? 1 : 0
      assert.ok(hits < 2, `Startwert ${seed}: die Folge beginnt nach ${i} Ziehungen von vorn`)
    }
  }
})

test('Zufall: Würfel von 2 bis 12 Seiten treffen jede Seite etwa gleich oft, auch zwei Würfe hintereinander', () => {
  for (const seed of [1, 7, 20261222]) {
    for (let n = 2; n <= 12; n++) {
      const dice = makeDice(seed)
      const pairs = new Array<number>(n * n).fill(0)
      const rounds = n * n * 1000
      for (let i = 0; i < rounds; i++) {
        const k = dice(n) * n + dice(n)
        pairs[k] = (pairs[k] ?? 0) + 1
      }
      for (const [k, count] of pairs.entries()) assert.ok(Math.abs(count - 1000) < 200, `Startwert ${seed}, ${n} Seiten, Paar ${k}: ${count} statt etwa 1000`)
    }
  }
})

test('Zufall: benachbarte Startwerte geben verschiedene erste Zahlen', () => {
  const first = Array.from({ length: 1000 }, (_, seed) => makeRng(seed)())
  assert.equal(new Set(first).size, 1000)
  const mean = first.reduce((a, b) => a + b, 0) / 1000
  assert.ok(Math.abs(mean - 0.5) < 0.05, `Mittel ${mean}`)
})

// Der alte Generator bleibt nur in taxStock.ts: An seiner Folge hängen die Bestände des Kernvergleichs (gedeckt.json,
// abwandlungen, kernBasis) und die Prüfsummen in allocation-golden.test.ts, tax-golden.json,
// tax-received-golden.json und fixtures/vat-neutral.
const OLD_FACTOR = '11035' + '15245'
const KEEPS_OLD = ['server/testing/taxStock.ts']
const READS_OLD = [
  'server/test/allocation-golden.test.ts', 'server/test/invariant-steuer-summe-zahlungsdatum.test.ts', 'server/test/invariant-steuer-zufluss.test.ts',
  'server/test/outflow.test.ts', 'server/testing/branchStocks.ts', 'server/testing/distributionStocks.ts',
  'server/testing/kernelStocks.ts', 'server/testing/meterGapStock.ts', 'server/testing/rentStock.ts', 'server/testing/vatNeutral.ts',
]
function sources(dir: string): string[] {
  return fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
    const rel = `${dir}/${e.name}`
    if (e.isDirectory()) return e.name === 'node_modules' ? [] : sources(rel)
    return /\.(ts|tsx|mjs|js)$/.test(e.name) ? [rel] : []
  })
}

test('Wächter: der Generator mit kurzer Periode steht nur in taxStock.ts und wird nur von Dateien mit gebundener Folge gelesen', () => {
  const files = ['server/src', 'server/test', 'server/testing', 'server/scripts', 'client/src', 'shared', 'scripts'].flatMap(sources).map((f) => ({ f, text: fs.readFileSync(path.join(ROOT, f), 'utf8') }))
  assert.ok(files.length > 500, `nur ${files.length} Dateien gelesen`)
  assert.deepEqual(files.filter((x) => x.text.includes(OLD_FACTOR)).map((x) => x.f), KEEPS_OLD, 'statt des alten Generators `makeRng` oder `makeDice` aus shared/testing/random.ts nehmen')
  const reads = files.filter((x) => /import \{[^}]*\bmakeRng\b[^}]*\} from '[^']*(?:taxStock|rentStock)\.ts'/.test(x.text)).map((x) => x.f)
  assert.deepEqual(reads.sort(), READS_OLD, '`makeRng` aus shared/testing/random.ts importieren, nicht aus taxStock.ts oder rentStock.ts')
})
