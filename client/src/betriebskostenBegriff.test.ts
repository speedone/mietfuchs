// Integrationsdurchsicht 0.27.0, K2 (#1081): Auch was der Vermieter am Bildschirm sieht, sagt „Betriebskostenabrechnung“
// wie das Gedruckte: Untertitel der Seite Abrechnung und des Druckfensters, Hinweise zum Einbehalt der Kaution. Die
// Aufstellung zur Kaution prüft depositSettlement.test.ts. Kommentare zählen nicht.
import { expect, test } from 'vitest'
import { DEPOSIT_RELEASE_HOLD_HINT } from './depositRelease'
import { searchHelp } from './helpView'

const sources = import.meta.glob<string>(['./pages/Abrechnung.tsx', './components/PrintDrawer.tsx', './components/DepositDrawer.tsx'], { query: '?raw', import: 'default', eager: true })
const code = (file: string): string => (sources[file] ?? expect.unreachable(file))
  .replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1')

test('Bildschirmtexte zur Abrechnung sagen „Betriebskostenabrechnung“', () => {
  for (const file of ['./pages/Abrechnung.tsx', './components/PrintDrawer.tsx', './components/DepositDrawer.tsx']) {
    expect(code(file).match(/.*Nebenkostenabrechnung.*/)?.[0] ?? null, file).toBeNull()
  }
  expect(DEPOSIT_RELEASE_HOLD_HINT).toContain('ausstehenden Betriebskostenabrechnung')
  expect(DEPOSIT_RELEASE_HOLD_HINT).not.toMatch(/Nebenkosten/)
})

// #1097: Die Oberfläche sagt „Betriebskosten“ (Wächter in server/test/betriebskosten-begriff.test.ts). Wer in der Hilfe oder
// der Suche „Nebenkosten“ eingibt, findet trotzdem die Betriebskosten und die Abrechnung.
test('#1097: Suche nach „Nebenkosten“ findet die Betriebskosten', () => {
  expect(searchHelp('Nebenkosten').terms.map((t) => t.id)).toContain('allocable')
  expect(searchHelp('Nebenkostenabrechnung').terms.length + searchHelp('Nebenkostenabrechnung').guides.length).toBeGreaterThan(0)
})
