// Wie viel vom Rechenkern die Bestände erreichen (#1340). Der Umbau des Kerns soll bitgleich bleiben; das beweist der
// Vergleich alt gegen neu (#1339) nur für Code, den ein Bestand ausführt. Hier laufen alle Bestände, die dafür da sind
// (die Zufallsbestände der Gegenprobe und der Zweige und die Aufrufe, die die vorhandenen Tests am Kern machen), unter der
// genauen Abdeckung von V8, gemessen in ausführbaren Zeichen über alle Rechenmodule (server/testing/kernelCoverage.ts).
//
// Drei Zusagen: Die Abdeckung sinkt nicht unter die Schwelle; jede Lücke steht mit Art und Grund in
// fixtures/kern/luecken.json (eine neue macht den Test rot: Entweder erreicht sie ein Bestand, oder sie bekommt einen
// Grund); und die Zahl der Lücken, die rechnen und noch keinen Grund haben („offen“), wächst nicht.
// Nachsehen mit `node scripts/kern-abdeckung.mjs --luecken`, die Liste neu schreiben mit `--liste`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { coverageOf, measureKernel } from '../testing/kernelCoverage.ts'
import fs from 'node:fs'
import { keyOf, OPEN_REASON, type ListedGap } from '../testing/kernelGaps.ts'

const SEEDS = Number(process.env.INV_TO ?? 12)
// Erreichte ausführbare Zeichen in Prozent, über alle Module zusammen. Verlangt sind 90; gemessen sind 97,5 (Bestände,
// mitgeschriebene und abgewandelte Aufrufe), die Schwelle
// liegt mit Luft dazwischen, damit eine kleine Verschiebung den Test nicht kippt.
const THRESHOLD = 96
// Keine Lücke der Art „Rechnung“ ohne Grund.
const MAX_OPEN = 0

test('Die Bestände erreichen den Rechenkern: mindestens 96 % der ausführbaren Zeichen, und jede Lücke hat einen Grund', async () => {
  // Die Messung beginnt, bevor der Kern geladen ist (measureKernel lädt ihn selbst), sonst gälte sein Code auf oberster
  // Ebene als nie gelaufen. Diese Datei importiert deshalb nichts aus server/src.
  const { reached, calls } = await measureKernel(SEEDS)
  assert.ok(calls > 0, 'Die mitgeschriebenen Aufrufe fehlen (server/test/fixtures/kern/aufrufe.jsonl.gz).')

  const files = coverageOf(reached)
  const executable = files.reduce((a, f) => a + f.executable, 0)
  const covered = files.reduce((a, f) => a + f.covered, 0)
  const percent = (100 * covered) / executable
  const table = files.map((f) => `${f.file}: ${((100 * f.covered) / f.executable).toFixed(1)} % von ${f.executable} Zeichen, ${f.gaps.length} Lücken`).join('\n')
  if (process.env.INV_SHOW) console.log(`${percent.toFixed(2)} % von ${executable} ausführbaren Zeichen, ${calls} Aufrufe\n${table}`)
  assert.ok(percent >= THRESHOLD, `Erreicht sind ${percent.toFixed(2)} % der ausführbaren Zeichen, verlangt ${THRESHOLD} %:\n${table}`)

  const listed: ListedGap[] = JSON.parse(fs.readFileSync(new URL('./fixtures/kern/luecken.json', import.meta.url), 'utf8'))
  const known = new Set(listed.map(keyOf))
  const gaps = files.flatMap((f) => f.gaps)
  const found = new Set(gaps.map(keyOf))
  const fresh = gaps.filter((g) => !known.has(keyOf(g)))
  assert.deepEqual(fresh.slice(0, 20).map((g) => `${g.file}:${g.line} [${g.fn}] (${g.chars} Zeichen): ${g.text}`), [],
    `${fresh.length} neue Lücken, die nicht in fixtures/kern/luecken.json stehen: einen Bestand ergänzen oder die Liste mit Grund neu schreiben`)
  // Ein Eintrag, dessen Stelle inzwischen erreicht wird, ist erledigt und fällt (Liste neu schreiben).
  const closed = listed.filter((g) => !found.has(keyOf(g)))
  assert.deepEqual(closed.slice(0, 20).map((g) => `${g.file} [${g.fn}]: ${g.text}`), [], `${closed.length} Einträge der Liste sind keine Lücke mehr`)
  assert.ok(listed.every((g) => g.grund !== ''), 'Jede Lücke hat einen Grund')
  const open = listed.filter((g) => g.art === 'Rechnung' && g.grund === OPEN_REASON).length
  assert.ok(open <= MAX_OPEN, `${open} Lücken rechnen und haben keinen Grund, erlaubt sind ${MAX_OPEN}`)
})
