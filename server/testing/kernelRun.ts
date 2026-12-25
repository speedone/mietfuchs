// Der Lauf über die Startwerte (#1339) für die acht Dateien server/test/kernel-compare-teil1 bis -teil8.test.ts.
//
// **Acht Dateien, weil `node --test` nur Dateien nebeneinander laufen lässt** und die CI die Servertests in vier Teilen
// fährt (`--test-shard`, nach der Reihenfolge der Dateien): Die acht stehen hintereinander, in jeden Teil fallen zwei,
// und dort laufen sie neben den übrigen Dateien. Je Datei 37 oder 38 Startwerte, zusammen 300. Ein Startwert schickt mehrere Bestände durch den Vergleich
// (`compareCases` in kernelStocks.ts); je Bestand rechnet der Kern von heute einmal, verglichen wird damit gegen beide
// Stände.
//
// In der CI je Startwert ein Kalenderjahr des Bestands (umlaufend). Der lange Lauf geht über die erste Datei:
//   KERNEL_COMPARE_SEEDS=20000   so viele Startwerte (die Dateien 2 bis 8 tun dann nichts)
//   KERNEL_COMPARE_FULL=1        je Startwert alle Jahre (rund fünfmal so lang)
//   KERNEL_COMPARE_PART=3/8      nur der dritte von acht Teilen, für mehrere Läufe nebeneinander
//   KERNEL_COMPARE_FROM=5001     erster Startwert (Voreinstellung 1)
// Beispiel, vier Teile nebeneinander:
//   for i in 1 2 3 4; do KERNEL_COMPARE_SEEDS=20000 KERNEL_COMPARE_PART=$i/4 node --test test/kernel-compare-teil1.test.ts & done; wait
import assert from 'node:assert/strict'
import { loadKernelBundle } from './kernelBundles.ts'
import { ALLOWED_DIFFERENCES, asKernel, compareStock, currentOutputs, kindOf, reportOf, type Kernel, type KernelName, type OutputKind } from './kernelCompare.ts'
import { compareCases, vatCompareStock } from './kernelStocks.ts'

export const KERNELS: Record<KernelName, Kernel> = { kernBasis: asKernel((await loadKernelBundle('kernBasis')).modules), kern029: asKernel((await loadKernelBundle('kern029')).modules) }
export const KERNEL_NAMES: readonly KernelName[] = ['kernBasis', 'kern029']

const numberOf = (name: string, fallback: number): number => {
  const raw = process.env[name]
  if (raw === undefined || raw === '') return fallback
  const n = Number(raw)
  if (!Number.isInteger(n) || n < 1) throw new Error(`${name} „${raw}“ ist keine ganze Zahl ab 1.`)
  return n
}
export const CI_SEEDS = 300
export const CI_PARTS = 8
// Mit einer dieser Angaben läuft der lange Lauf (Datei 1), nicht der der CI.
export const LONG_RUN = ['KERNEL_COMPARE_SEEDS', 'KERNEL_COMPARE_FROM', 'KERNEL_COMPARE_FULL', 'KERNEL_COMPARE_PART'].some((name) => (process.env[name] ?? '') !== '')
const FULL = process.env.KERNEL_COMPARE_FULL === '1'

function longRunSeeds(): number[] {
  const count = numberOf('KERNEL_COMPARE_SEEDS', CI_SEEDS)
  const from = numberOf('KERNEL_COMPARE_FROM', 1)
  const part = /^(\d+)\/(\d+)$/.exec(process.env.KERNEL_COMPARE_PART ?? '1/1')
  if (!part || Number(part[1]) < 1 || Number(part[1]) > Number(part[2])) throw new Error(`KERNEL_COMPARE_PART „${process.env.KERNEL_COMPARE_PART}“: erwartet ist etwa 3/8.`)
  return Array.from({ length: count }, (_, i) => from + i).filter((seed) => (seed - from) % Number(part[2]) === Number(part[1]) - 1)
}
// Die Startwerte einer der acht Dateien: in der CI jeder achte der 300, im langen Lauf alles in Datei 1.
export const seedsOfPart = (part: number): number[] =>
  LONG_RUN ? (part === 1 ? longRunSeeds() : []) : Array.from({ length: CI_SEEDS }, (_, i) => i + 1).filter((seed) => (seed - 1) % CI_PARTS === part - 1)
export const labelOfPart = (part: number): string => {
  const seeds = seedsOfPart(part)
  return LONG_RUN ? `langer Lauf, ${seeds.length} Startwerte${seeds.length > 0 ? ` ab ${seeds[0]}` : ''}${FULL ? ', alle Jahre' : ''}` : `${seeds.length} Startwerte, Teil ${part} von ${CI_PARTS}`
}

const KINDS: OutputKind[] = ['abrechnung', 'rohwerte', 'export', 'rechnung', 'probelauf', 'verbrauch', 'verbrauch-wohnung', 'co2-blatt', 'mietkonto', 'auszug', 'steuer', 'offene-posten', 'nachberechnung', 'abschluss-leser']

export type PartResult = {
  // Je Eintrag der Liste, wie viele Abweichungen er gedeckt hat (nur kern029; für kernBasis ist die Liste leer).
  covered: Record<string, number>
  // Je Art: Ausgaben mit Inhalt, und Ausgaben, die beide Seiten mit einer Meldung ablehnen (kernBasis gegen heute).
  filled: Record<string, number>
  refused: Record<string, number>
}

// Die Startwerte eines Teils durch beide Stände. Scheitert an der ersten unerklärten Abweichung, mit Pfad, beiden Werten
// und dem verkleinerten Bestand.
export function compareSeeds(part: number): PartResult {
  const covered = new Map<string, number>()
  const filled = new Map<string, number>()
  const refused = new Map<string, number>()
  const seeds = seedsOfPart(part)
  for (const seed of seeds) {
    for (const { label, stock, options: own } of compareCases(seed)) {
      // Im langen Lauf mit allen Jahren rechnet der Zufallsbestand jedes Jahr; die übrigen Bestände sind für einen
      // Zeitraum gebaut und bleiben dabei.
      const options = FULL && own.rotate !== undefined ? { asOf: own.asOf } : own
      const nowOutputs = currentOutputs(stock, options)
      for (const name of KERNEL_NAMES) {
        const c = compareStock(KERNELS[name], name, stock, { ...options, nowOutputs })
        if (c.unexplained.length > 0) assert.fail(reportOf(KERNELS[name], name, stock, c, `Startwert ${seed}, ${label}`, options))
        // kernBasis kennt jede Ausgabe. kern029 fehlt nur die Nachberechnung (#1021, nach 0.29.0).
        const unknown = c.notComparable.filter((key) => name === 'kernBasis' || !(kindOf(key) === 'nachberechnung' || /^abschluss-leser\/.*\/vorbehalte$/.test(key)))
        assert.deepEqual(unknown, [], `Startwert ${seed}, ${label}: ${name} kennt eine Ausgabe nicht`)
        for (const [id, n] of c.used) covered.set(id, (covered.get(id) ?? 0) + n)
        if (name !== 'kernBasis') continue
        for (const key of c.filled) filled.set(kindOf(key), (filled.get(kindOf(key)) ?? 0) + 1)
        for (const key of c.refused) refused.set(kindOf(key), (refused.get(kindOf(key)) ?? 0) + 1)
      }
    }
  }
  const result: PartResult = {
    covered: Object.fromEntries(ALLOWED_DIFFERENCES.map((a) => [a.id, covered.get(a.id) ?? 0])),
    filled: Object.fromEntries(KINDS.map((k) => [k, filled.get(k) ?? 0])),
    refused: Object.fromEntries([...refused].sort()),
  }
  if (seeds.length >= 30) {
    // Jede Art von Ausgabe kam mit Inhalt vor; sonst vergliche der Lauf an einer Stelle zwei leere Listen.
    // Die Nachberechnung ist ausgenommen: Sie entsteht nur an einem Abschluss mit Vorbehalt im Jahr des Umlaufs, in 38
    // Startwerten nicht sicher; kernel-compare.test.ts rechnet sie an festen Beständen.
    for (const kind of KINDS) if (kind !== 'nachberechnung') assert.ok((result.filled[kind] ?? 0) > 0, `keine Ausgabe der Art ${kind} mit Inhalt in ${seeds.length} Startwerten`)
    // Rechnungen (die meisten Bestände kennen keine Umsatzsteuer) und manche Nachberechnung lehnen beide Seiten mit
    // derselben Meldung ab; oben steht, dass es daneben welche mit Inhalt gibt. Jede andere Art nicht.
    assert.deepEqual(Object.keys(result.refused).filter((kind) => kind !== 'rechnung' && kind !== 'nachberechnung'), [], 'Eine Ausgabe wird von beiden Seiten abgelehnt: Dort vergleicht der Lauf nichts.')
  }
  return result
}

// Wie viele Abweichungen jeder Eintrag der Liste in jedem der acht Teile der CI deckt. **Die Zahlen stehen fest**, damit
// ein Eintrag nicht still mehr deckt als gedacht: Ändert sich eine, hat sich am Kern etwas geändert, das unter eine
// vorhandene Ausnahme fällt (dann ist es ein Fehler oder gehört als eigener Eintrag mit Issue dazu), oder die
// Zufallsbestände wurden erweitert (dann die neue Zahl eintragen und im PR sagen, warum).
export const COVERED_IN_CI: Record<number, Record<string, number>> = {
  1: { 'anlage-v-besitzzeit': 70, 'abrechnung-bleibt-bezahlt': 0, 'guthaben-nach-auszug': 3, 'kaltmiete-fehlt': 34, 'rueckstand-evtl-mehr': 8, 'personentage-vor-einzug': 1315, 'rest-nach-den-zaehlern': 0, 'leeres-zimmer-leerstand': 98, 'leerstand-statt-rest-des-hauptzaehlers': 12, 'heizinfo-nur-abgerechnete': 0, 'zwei-tarife-verbrauch': 17, 'rechtswert-leerstandspersonen-genannt': 0 },
  2: { 'anlage-v-besitzzeit': 0, 'abrechnung-bleibt-bezahlt': 7, 'guthaben-nach-auszug': 2, 'kaltmiete-fehlt': 38, 'rueckstand-evtl-mehr': 10, 'personentage-vor-einzug': 1604, 'rest-nach-den-zaehlern': 0, 'leeres-zimmer-leerstand': 126, 'leerstand-statt-rest-des-hauptzaehlers': 4, 'heizinfo-nur-abgerechnete': 72, 'zwei-tarife-verbrauch': 19, 'rechtswert-leerstandspersonen-genannt': 0 },
  3: { 'anlage-v-besitzzeit': 81, 'abrechnung-bleibt-bezahlt': 0, 'guthaben-nach-auszug': 2, 'kaltmiete-fehlt': 16, 'rueckstand-evtl-mehr': 7, 'personentage-vor-einzug': 1508, 'rest-nach-den-zaehlern': 0, 'leeres-zimmer-leerstand': 116, 'leerstand-statt-rest-des-hauptzaehlers': 4, 'heizinfo-nur-abgerechnete': 108, 'zwei-tarife-verbrauch': 17, 'rechtswert-leerstandspersonen-genannt': 0 },
  4: { 'anlage-v-besitzzeit': 0, 'abrechnung-bleibt-bezahlt': 0, 'guthaben-nach-auszug': 2, 'kaltmiete-fehlt': 21, 'rueckstand-evtl-mehr': 9, 'personentage-vor-einzug': 1575, 'rest-nach-den-zaehlern': 0, 'leeres-zimmer-leerstand': 113, 'leerstand-statt-rest-des-hauptzaehlers': 4, 'heizinfo-nur-abgerechnete': 8, 'zwei-tarife-verbrauch': 19, 'rechtswert-leerstandspersonen-genannt': 0 },
  5: { 'anlage-v-besitzzeit': 32, 'abrechnung-bleibt-bezahlt': 0, 'guthaben-nach-auszug': 2, 'kaltmiete-fehlt': 28, 'rueckstand-evtl-mehr': 6, 'personentage-vor-einzug': 1349, 'rest-nach-den-zaehlern': 0, 'leeres-zimmer-leerstand': 118, 'leerstand-statt-rest-des-hauptzaehlers': 0, 'heizinfo-nur-abgerechnete': 56, 'zwei-tarife-verbrauch': 19, 'rechtswert-leerstandspersonen-genannt': 2 },
  6: { 'anlage-v-besitzzeit': 36, 'abrechnung-bleibt-bezahlt': 20, 'guthaben-nach-auszug': 2, 'kaltmiete-fehlt': 29, 'rueckstand-evtl-mehr': 7, 'personentage-vor-einzug': 719, 'rest-nach-den-zaehlern': 0, 'leeres-zimmer-leerstand': 145, 'leerstand-statt-rest-des-hauptzaehlers': 12, 'heizinfo-nur-abgerechnete': 36, 'zwei-tarife-verbrauch': 23, 'rechtswert-leerstandspersonen-genannt': 2 },
  7: { 'anlage-v-besitzzeit': 9, 'abrechnung-bleibt-bezahlt': 0, 'guthaben-nach-auszug': 3, 'kaltmiete-fehlt': 20, 'rueckstand-evtl-mehr': 8, 'personentage-vor-einzug': 816, 'rest-nach-den-zaehlern': 0, 'leeres-zimmer-leerstand': 114, 'leerstand-statt-rest-des-hauptzaehlers': 4, 'heizinfo-nur-abgerechnete': 36, 'zwei-tarife-verbrauch': 12, 'rechtswert-leerstandspersonen-genannt': 2 },
  8: { 'anlage-v-besitzzeit': 0, 'abrechnung-bleibt-bezahlt': 14, 'guthaben-nach-auszug': 1, 'kaltmiete-fehlt': 18, 'rueckstand-evtl-mehr': 9, 'personentage-vor-einzug': 1179, 'rest-nach-den-zaehlern': 108, 'leeres-zimmer-leerstand': 97, 'leerstand-statt-rest-des-hauptzaehlers': 0, 'heizinfo-nur-abgerechnete': 104, 'zwei-tarife-verbrauch': 17, 'rechtswert-leerstandspersonen-genannt': 0 },
}

// Der Test einer der acht Dateien.
export function checkPart(part: number): void {
  const result = compareSeeds(part)
  if (process.env.KERNEL_COMPARE_SHOW === '1') console.log(JSON.stringify({ part, ...result }))
  if (!LONG_RUN) assert.deepEqual(result.covered, COVERED_IN_CI[part], `Teil ${part}: Die Zahl der gedeckten Abweichungen hat sich geändert (COVERED_IN_CI in server/testing/kernelRun.ts).`)
}

// Der Bestand mit Umsatzsteuer durch den Stand `name`: Dort entsteht eine Rechnung, und sie muss gleich sein.
export function compareVatStock(name: KernelName): void {
  const stock = vatCompareStock()
  const c = compareStock(KERNELS[name], name, stock, { asOf: '2026-06-30' })
  if (c.unexplained.length > 0) assert.fail(reportOf(KERNELS[name], name, stock, c, 'Laden mit Option', { asOf: '2026-06-30' }))
  assert.deepEqual(c.notComparable, [])
  assert.ok(c.filled.some((key) => key.startsWith('rechnung/')), 'keine Rechnung am Bestand mit Umsatzsteuer')
}
