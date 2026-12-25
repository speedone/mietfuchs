// Vergleichslauf alt gegen neu über Bestände mit krumm gespeicherten Tagen und Monaten (#1339, #1363, #1374): 2025-7-1,
// 01.07.2025, ein Datum mit Uhrzeit, ein 30.02., der Monat 2025-7 oder 07.2025, ein leerer Auszug, ein krummer
// Verkaufstag. Gegen kernBasis ist alles gleich. Gegen kern029 gilt eine Abweichung nur als erklärt, wenn der Kern von
// heute dasselbe ausgibt wie am von Hand richtig geschriebenen Bestand (Eintrag `krumme-daten`). Warum eine eigene Datei
// und ein eigener Prozess für 0.29.0: server/testing/kernelRun.ts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { compareCrooked } from '../testing/kernelRun.ts'

test('Krumm geschriebene Bestände: kernBasis rechnet alles gleich, gegen kern029 bleibt nichts unerklärt', () => {
  const result = compareCrooked([1, 2, 3, 4, 5, 6, 7, 8, 9, 12])
  assert.equal(result.stocks, 10)
  // Der Eintrag greift, und nicht nur, weil 0.29.0 nicht lief: An den meisten Beständen rechnet es und weicht ab.
  assert.ok(result.covered > 200, `nur ${result.covered} gedeckte Stellen`)
  assert.ok(result.notRun + result.unfinished <= 3, `0.29.0 lief an ${result.notRun} Beständen nicht und wurde an ${result.unfinished} nicht fertig`)
})
