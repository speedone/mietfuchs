// Die Tilgung (rentAllocation.ts) ergibt über zufällige Mietverhältnisse mit festem Startwert (server/testing/rentStock.ts)
// centgenau dieselben Teile wie vor #1084. Damals wurde sie schneller (je Klasse beginnt Schritt 2 erst am ersten nicht
// ganz getilgten Monat); verglichen wird mit einer Prüfsumme über alle Teile, erzeugt mit dem Stand von `main` davor.
// Ändert sich die Tilgung mit Absicht, wird die Prüfsumme neu erzeugt (`ALLOCATION_GOLDEN_PRINT=1`) und die Änderung im
// PR begründet.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { allocateRentPayments } from '../src/rentAllocation.ts'
import { makeRng, randomRentStock } from '../testing/rentStock.ts'

const EXPECTED = '505185cbbf4c44018702d92fddb734253162f046f24f98ce05ba700195fcd5ef'

test('Tilgung: dieselben Teile wie vor #1084 über 3.000 zufällige Mietverhältnisse', () => {
  const hash = createHash('sha256')
  let slices = 0
  for (let seed = 1; seed <= 3000; seed++) {
    const { tenancy, payments } = randomRentStock(makeRng(seed))
    const out = allocateRentPayments(tenancy, payments)
    slices += out.length
    hash.update(`${seed}:${JSON.stringify(out)}\n`)
  }
  const digest = hash.digest('hex')
  if (process.env.ALLOCATION_GOLDEN_PRINT) console.log(`Prüfsumme ${digest}, ${slices} Teile`)
  assert.equal(digest, EXPECTED)
})
