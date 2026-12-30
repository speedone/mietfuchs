// Vergleichslauf alt gegen neu über die mitgeschriebenen Aufrufe der Tests (#1339, #1340): Jeder Aufruf aus
// server/test/fixtures/kern/aufrufe.jsonl.gz läuft auf beiden festgehaltenen Ständen des Rechenkerns und auf dem Kern von
// heute. Die Aufrufe tragen, was kein erzeugter Bestand trägt: die Sonderlagen, die einzelne Tests von Hand gebaut haben.
// Gegen kernBasis muss alles gleich sein; gegen kern029 darf nur abweichen, was in ALLOWED_DIFFERENCES steht.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ALLOWED_DIFFERENCES } from '../testing/kernelCompare.ts'
import { CALLS_LABEL, checkCovered, compareCalls } from '../testing/kernelRun.ts'

// Funktionen, die es in 0.29.0 nicht gab, mit der Zahl der mitgeschriebenen Aufrufe an sie.
const MISSING_IN_029: Record<string, number> = { 'ownedWindow.distribute': 3, 'ownedWindow.sidesOf': 1 }

test('Mitgeschriebene Aufrufe: kernBasis rechnet jeden wie der Kern von heute, kern029 weicht nur ab, wo es in der Liste steht', () => {
  const result = compareCalls()
  if (process.env.KERNEL_COMPARE_SHOW === '1') console.log(JSON.stringify(result))
  assert.ok(result.calls >= 500, `nur ${result.calls} Aufrufe in server/test/fixtures/kern/aufrufe.jsonl.gz`)
  // Jeder Aufruf läuft wirklich auf kernBasis: Der Stand trägt jedes Modul, aus dem mitgeschrieben wird.
  assert.deepEqual(result.missing.kernBasis, {}, 'kernBasis kennt eine mitgeschriebene Funktion nicht: KERNEL_MODULES in scripts/kernel-bundle.mjs ergänzen und den Stand neu erzeugen')
  assert.equal(result.ran.kernBasis, result.calls)
  // Fast jeder trägt ein Ergebnis; wenige prüfen, dass der Kern einen krummen Bestand ablehnt.
  assert.ok(result.filled >= result.calls * 0.9 && result.refused <= result.calls / 20, `${result.filled} Aufrufe mit Inhalt, ${result.refused} von beiden Seiten abgelehnt`)
  // kern029 kennt nicht jede Funktion von heute. Welche fehlen und wie viele Aufrufe das trifft, steht fest: Ein Aufruf,
  // der dort nicht läuft, ist gegen 0.29.0 nicht verglichen.
  assert.deepEqual(result.missing.kern029, MISSING_IN_029)
  checkCovered('alle', [CALLS_LABEL], { [CALLS_LABEL]: result.covered })
  // Die Einträge, die nur an Aufrufen greifen (`exampleCall`), greifen dort auch.
  for (const a of ALLOWED_DIFFERENCES.filter((x) => x.exampleCall !== undefined)) assert.ok((result.covered[a.id] ?? 0) > 0, `${a.id} deckt an keinem Aufruf etwas (${a.exampleCall}). Ist die Abweichung weg, gehört der Eintrag gestrichen.`)
})
