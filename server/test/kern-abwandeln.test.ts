// Abgewandelte Aufrufe des Rechenkerns gegen den festgehaltenen Stand kernBasis (#1340, server/testing/kernelFuzz.ts): Der
// Kern von heute muss bei jeder Eingabe dasselbe tun wie der Stand vor dem Umbau, dasselbe Ergebnis oder dieselbe
// Ablehnung, auch bei Eingaben, die fachlich keinen Sinn ergeben. Das deckt die Zweige, die kein gewöhnlicher Bestand
// erreicht.
//
// Hier der kurze Lauf: die festgehaltenen Abwandlungen (fixtures/kern/abwandlungen.jsonl.gz, jede erreicht etwas, was
// sonst kein Aufruf erreicht) und eine feste Zahl frischer. Der lange Lauf von Hand, nach jedem Schritt des Umbaus:
//   node scripts/kern-abwandeln.mjs --seed 7 --minuten 30
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CI_FRESH, compareSaved, fuzzKernel, type FuzzFinding } from '../testing/kernelFuzz.ts'

// Mehr frische Abwandlungen mit INV_TO, ein anderer Startwert mit INV_SEED.
const COUNT = Number(process.env.INV_TO ?? CI_FRESH.count)
const SEED = Number(process.env.INV_SEED ?? CI_FRESH.seed)
const show = (f: FuzzFinding): string => `${f.id}, ${f.fn}\n  geändert: ${f.changes.join('; ')}\n  ${f.detail}`

test('Die festgehaltenen Abwandlungen ergeben auf dem Kern von heute dasselbe wie auf kernBasis', async () => {
  const { compared, differences, stricter } = await compareSaved()
  assert.ok(compared > 100, `nur ${compared} festgehaltene Abwandlungen verglichen`)
  // Die eine benannte Abweichung (`stricterOnUnreadableDay`): ein fehlender oder krummer Tag wird abgelehnt statt
  // verrechnet. Sie bleibt selten; wird sie häufig, lehnt der Kern etwas ab, das kein krummer Tag ist.
  assert.ok(stricter <= compared / 20, `${stricter} von ${compared} festgehaltenen Abwandlungen lehnt der Kern von heute wegen eines unlesbaren Tags ab`)
  assert.deepEqual(differences.slice(0, 5).map(show), [], `${differences.length} Abweichungen`)
})

test('Frische Abwandlungen mit festem Startwert ergeben auf dem Kern von heute dasselbe wie auf kernBasis', async () => {
  const result = await fuzzKernel({ seed: SEED, count: COUNT })
  // **Offen, bis über Schritt 6 entschieden ist (#1343):** Ein Zeitraum, dessen Jahr keine ganze Zahl von 0 bis 9999 ist
  // (2025,5; 20260; gar keins), wird jetzt mit „„NaN“ ist kein Zeitraumschlüssel“ abgelehnt. Der Stand nannte im selben Satz
  // den krummen Schlüssel („20260-01“), rechnete bei 2025,5 noch oder lehnte mit einem anderen Satz ab. Kein Rechenwert
  // ist betroffen. Die Zahl steht fest, damit nichts Weiteres darunter verschwindet; mit der Entscheidung wird daraus ein
  // benannter Eintrag oder eine Korrektur am Kern.
  const openPeriodKey = result.differences.filter((d) => /Zeitraumschlüssel \(JJJJ-MM\)/.test(d.detail))
  const others = result.differences.filter((d) => !openPeriodKey.includes(d))
  assert.deepEqual(others.slice(0, 5).map(show), [], `${others.length} Abweichungen in ${result.compared} Vergleichen`)
  if (process.env.INV_TO === undefined && process.env.INV_SEED === undefined) assert.equal(openPeriodKey.length, 15, openPeriodKey.map(show).join('\n'))
  // Kein Hinweis, dessen Text die Prüfung der Gliederung ablehnt (#1014, nur unter Test): Die Abwandlungen erreichen
  // Hinweise, die kein gewöhnlicher Test bildet.
  assert.deepEqual(result.notices, [])
  // Der Lauf vergleicht wirklich: die meisten Abwandlungen rechnen durch, ein Teil wird von beiden abgelehnt.
  assert.ok(result.stricter <= result.compared / 20, `${result.stricter} von ${result.compared} frischen Abwandlungen lehnt der Kern von heute wegen eines unlesbaren Tags ab`)
  assert.ok(result.compared > COUNT / 2 && result.refusedBoth < result.compared / 2, `verglichen ${result.compared}, von beiden abgelehnt ${result.refusedBoth}`)
})
