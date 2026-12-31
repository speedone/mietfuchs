// Wächter (#1344, Umbau des Rechenkerns Schritt 7): **Die Bausteine unter server/src/kernel/ binden calc.ts nicht ein**,
// weder unmittelbar noch über ein anderes Modul, auch nicht für einen Typ. calc.ts liest aus ihnen, nie umgekehrt; sonst
// entstünde ein Importkreis, und ein Baustein ließe sich nicht mehr ohne die ganze Abrechnung laden und prüfen.
// Jeder Baustein hängt zugleich an calc.ts, damit der Wächter der Zeitlogik (zeitlogik-waechter.test.ts) ihn mitliest.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { findingsIn, runtimeImports } from '../testing/timeGuard.ts'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const CALC = 'server/src/calc.ts'
const read = (file: string): string => fs.readFileSync(path.join(ROOT, file), 'utf8')
const resolveFrom = (file: string, target: string): string => path.relative(ROOT, path.resolve(ROOT, path.dirname(file), target)).split(path.sep).join('/')

// Alles, was eine Datei zur Laufzeit erreicht, mit dem Weg dorthin.
function reached(start: string, readFile: (file: string) => string = read): Map<string, string[]> {
  const ways = new Map<string, string[]>([[start, [start]]])
  const todo = [start]
  while (todo.length > 0) {
    const file = todo.pop() as string
    for (const target of runtimeImports(readFile(file))) {
      if (!target.startsWith('.')) continue
      const next = resolveFrom(file, target)
      if (ways.has(next)) continue
      ways.set(next, [...(ways.get(file) ?? []), next])
      todo.push(next)
    }
  }
  return ways
}
// Jeder Import von calc.ts in einer Datei, auch `import type`.
const namesCalc = (file: string, source: string): boolean => [...source.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)].some(([, target = '']) => target.startsWith('.') && resolveFrom(file, target) === CALC)

// Bausteine, die noch niemand liest (ein Schritt des Umbaus baut sie erst neben das Bestehende, so die Belegung in Schritt 8
// und die Messfunktion in Schritt 9). Bis calc.ts sie einbindet, prüft dieser Test ihre Zeitlogik selbst; mit dem ersten
// Leser fällt der Eintrag. Zurzeit leer.
const NOT_YET_READ: Record<string, string> = {}

const kernelFiles = fs.readdirSync(path.join(ROOT, 'server/src/kernel')).filter((f) => f.endsWith('.ts')).map((f) => `server/src/kernel/${f}`).sort()

test('Kein Baustein unter server/src/kernel/ bindet calc.ts ein, und calc.ts bindet jeden ein', () => {
  assert.ok(kernelFiles.includes('server/src/kernel/context.ts') && kernelFiles.includes('server/src/kernel/readings.ts'), kernelFiles.join(', '))
  const fromCalc = reached(CALC)
  for (const file of kernelFiles) {
    const way = reached(file).get(CALC)
    assert.equal(way, undefined, `${file} erreicht calc.ts: ${way?.join(' -> ')}`)
    assert.ok(!namesCalc(file, read(file)), `${file} importiert aus calc.ts (auch ein Typ gehört in den Baustein oder nach shared/)`)
    if (file in NOT_YET_READ) {
      assert.ok(!fromCalc.has(file), `${file} hängt inzwischen an calc.ts: Eintrag in NOT_YET_READ streichen`)
      assert.deepEqual(findingsIn(read(file)).map((f) => `${f.line}: ${f.why}`), [], `${file} rechnet selbst mit dem Datum`)
    } else assert.ok(fromCalc.has(file), `${file} hängt nicht an calc.ts: Der Wächter der Zeitlogik läse die Datei nicht`)
  }
  for (const file of Object.keys(NOT_YET_READ)) assert.ok(kernelFiles.includes(file), `${file} gibt es nicht (mehr): Eintrag streichen`)
})

test('Der Wächter erkennt den Rückweg, unmittelbar, über ein Modul dazwischen und als Typimport', () => {
  const files: Record<string, string> = {
    'server/src/kernel/a.ts': "import { b } from '../b.ts'\nexport const a = b",
    'server/src/b.ts': "import { computeSettlement } from './calc.ts'\nexport const b = computeSettlement",
    'server/src/kernel/c.ts': "import type { ComputedSettlement } from '../calc.ts'\nexport type C = ComputedSettlement",
    [CALC]: 'export const computeSettlement = 1',
  }
  const fake = (file: string): string => files[file] ?? assert.fail(`${file} gibt es in der Probe nicht`)
  assert.deepEqual(reached('server/src/kernel/a.ts', fake).get(CALC), ['server/src/kernel/a.ts', 'server/src/b.ts', CALC])
  // Ein reiner Typimport läuft nicht, der Weg ist deshalb leer; die zweite Prüfung fängt ihn.
  assert.equal(reached('server/src/kernel/c.ts', fake).get(CALC), undefined)
  assert.ok(namesCalc('server/src/kernel/c.ts', fake('server/src/kernel/c.ts')))
  assert.ok(!namesCalc('server/src/kernel/a.ts', fake('server/src/kernel/a.ts')))
})

// **Wer eine Einheit an welchem Tag hält, entscheidet nur kernel/occupancy.ts** (#1345): Kostentage (`costSpan`),
// Überschneidungen (`tenancyOverlaps`), die Nutzung im Bereich und am Tag (`usageSpans`, `usageDays`, `usageAt`) und die
// Tage eines Mietverhältnisses in einer Spanne (`tenancyDaysIn`) ruft im Rechenkern sonst niemand unmittelbar, sonst steht
// bald wieder eine zweite Regel daneben. Was bleibt, steht mit Zahl und Grund hier.
const OCCUPANCY_RULES = /\b(costSpan|tenancyOverlaps|usageSpans|usageDays|usageAt|tenancyDaysIn)\(/g
const OCCUPANCY_CALLS: Record<string, { count: number, why: string }> = {
  'server/src/kernel/occupancy.ts': { count: 3, why: 'die eine Stelle: Nutzung, Kostentage und Überschneidungen des Bereichs' },
  'server/src/kernel/roomAreas.ts': { count: 1, why: 'die Schätzung für Zimmer ohne Fläche fragt vor dem Kontext, ob ein Zimmer im Zeitraum beteiligt ist (`usageSpans`); der Kontext rechnet selbst mit ihr' },
  'server/src/ownedWindow.ts': { count: 2, why: '`costDays` fragt `costSpan` für ein einzelnes Mietverhältnis, auch ohne seine Einheit; `usageRanges` fragt die Nutzung in einer beliebigen Spanne der Besitzzeit' },
  'server/src/calc.ts': {
    count: 8,
    why: 'Mietkonto und Steuer rechnen im Kalenderjahr ohne Belegung: ob ein Mietverhältnis im Jahr besteht (`tenancyDaysIn` in ledgerRows, receivedIncome, splitForTax) und die Tage je Nutzung für die Aufteilung bei Eigennutzung (`usageDays`, zweimal in einer Funktion); '
      + 'der Vorwegabzug für Gewerbe zählt die Tage eines Mietverhältnisses je Abschnitt gleicher Art (`tenancyDaysIn`); die Eigenleistung des Mieters vergleicht die abgerechneten Tage mit denen des Mietverhältnisses, nur für den Text (`tenancyDaysIn` in caretakerParts); die eigene Heizkostenabrechnung reicht dem Heizplan die Nutzung einer Einheit für seine eigenen Spannen (`usageSpans`)',
  },
  'server/src/cheapRent.ts': { count: 1, why: 'die verbilligte Vermietung zieht von den Tagen eines Mietverhältnisses die der Eigennutzung ab (`usageDays`); ob dort die Kostentage gelten sollen, ist nicht entschieden' },
  'shared/unitUsage.ts': { count: 12, why: 'dort stehen `usageSpans`, `usageDays` und `usageAt`, und die Fragen nach der Nutzung im Zeitraum bauen darauf' },
}

test('Die Regeln der Belegung ruft im Rechenkern nur kernel/occupancy.ts unmittelbar; Ausnahmen namentlich und gezählt', () => {
  const found = new Map<string, number>()
  for (const file of reached(CALC).keys()) {
    const code = read(file).split('\n').filter((line) => !/^\s*(\/\/|\*)/.test(line)).join('\n')
    const count = [...code.matchAll(OCCUPANCY_RULES)].length
    if (count > 0) found.set(file, count)
  }
  assert.deepEqual(Object.fromEntries([...found].sort()), Object.fromEntries(Object.entries(OCCUPANCY_CALLS).map(([file, x]): [string, number] => [file, x.count]).sort()))
})
