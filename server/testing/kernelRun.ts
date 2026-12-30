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
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { loadKernelBundle } from './kernelBundles.ts'
import { asKernel, callOutputs, compareCall, compareStock, COMPARE_TODAY, CURRENT_KERNEL, currentOutputs, kindOf, moduleOfCall, reportOf, type Kernel, type KernelCall, type KernelName, type OutputKind } from './kernelCompare.ts'
import { decodeCall, readCalls } from './coverageDriver.ts'
import { compareCases, crookedCase, hangs029, straightOf, vatCompareStock, type CompareStock } from './kernelStocks.ts'
import { spawnSync } from 'node:child_process'
import { deserialize } from 'node:v8'
import type { BundleName } from './kernelBundles.ts'
import type { OutputOptions, Outputs } from './kernelCompare.ts'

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

// Die Ausgaben eines Stands zu einem Bestand, in einem eigenen Prozess gerechnet (kernelChild.ts), mit Frist und Grenze
// für den Speicher. `null`, wenn der Stand nicht fertig wurde: hängen geblieben, Speicher voll oder abgestürzt.
export function outputsInChild(kernel: BundleName, stock: CompareStock, asOf: string, options: OutputOptions, timeoutMs = 15_000): Outputs | null {
  const run = spawnSync(process.execPath, ['--max-old-space-size=768', path.join(import.meta.dirname, 'kernelChild.ts')], {
    input: JSON.stringify({ kernel, stock, asOf, options }), timeout: timeoutMs, maxBuffer: 1 << 29, env: { ...process.env, NODE_TEST_CONTEXT: undefined },
  })
  if (run.status !== 0 || run.stdout.length === 0) return null
  return deserialize(run.stdout) as Outputs
}
// Was dasteht, wenn ein Stand an einem Bestand nicht fertig wurde: zu jeder Ausgabe von heute eine Ablehnung.
export const unfinished = (nowOutputs: Outputs): Outputs => Object.fromEntries(Object.keys(nowOutputs).map((key) => [key, { $fehler: 'Der Stand wurde an diesem Bestand nicht fertig (hängen geblieben oder Speicher voll).' }]))

const KINDS: OutputKind[] = ['abrechnung', 'rohwerte', 'export', 'rechnung', 'probelauf', 'verbrauch', 'verbrauch-wohnung', 'co2-blatt', 'mietkonto', 'auszug', 'steuer', 'offene-posten', 'nachberechnung', 'abschluss-leser']

export type PartResult = {
  // Je Art von Bestand (`label` aus `compareCases`) und Eintrag der Liste, wie viele Abweichungen er gedeckt hat (nur
  // kern029; für kernBasis ist die Liste leer). Nur Einträge, die etwas decken.
  covered: Record<string, Record<string, number>>
  // Je Art: Ausgaben mit Inhalt, und Ausgaben, die beide Seiten mit einer Meldung ablehnen (kernBasis gegen heute).
  filled: Record<string, number>
  refused: Record<string, number>
  // Die Arten von Bestand, die gelaufen sind.
  labels: string[]
}

// Die Startwerte eines Teils durch beide Stände. Scheitert an der ersten unerklärten Abweichung, mit Pfad, beiden Werten
// und dem verkleinerten Bestand.
export function compareSeeds(part: number): PartResult {
  const covered: Record<string, Record<string, number>> = {}
  const filled = new Map<string, number>()
  const refused = new Map<string, number>()
  const labels = new Set<string>()
  const seeds = seedsOfPart(part)
  for (const seed of seeds) {
    for (const { label, stock, options: own } of compareCases(seed)) {
      labels.add(label)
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
        const counts = (covered[label] ??= {})
        for (const [id, n] of c.used) counts[id] = (counts[id] ?? 0) + n
        if (name !== 'kernBasis') continue
        for (const key of c.filled) filled.set(kindOf(key), (filled.get(kindOf(key)) ?? 0) + 1)
        for (const key of c.refused) refused.set(kindOf(key), (refused.get(kindOf(key)) ?? 0) + 1)
      }
    }
  }
  const result: PartResult = {
    covered,
    labels: [...labels].sort(),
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

// ---------- Festgeschriebene Zahlen ----------

// Wie viele Abweichungen jeder Eintrag der Liste deckt, je Art von Bestand und je Datei der CI (und für die
// mitgeschriebenen Aufrufe). **Die Zahlen stehen fest** (server/test/fixtures/kern/gedeckt.json), damit ein Eintrag nicht
// still mehr deckt als gedacht: Ändert sich eine, hat sich am Kern etwas geändert, das unter eine vorhandene Ausnahme
// fällt (dann ist es ein Fehler oder gehört als eigener Eintrag mit Issue dazu), oder der Erzeuger dieser Bestände wurde
// geändert. **Je Art von Bestand getrennt**: Ein neuer Erzeuger bringt seinen eigenen Abschnitt mit und lässt die
// übrigen stehen. Neu schreiben: `KERNEL_COMPARE_UPDATE=1 node --test test/kernel-compare-teil*.test.ts
// test/kernel-compare-aufrufe.test.ts`, dann den Unterschied der Datei lesen und im PR sagen, warum.
export const COVERED_FILE = path.join(import.meta.dirname, '..', 'test', 'fixtures', 'kern', 'gedeckt.json')
export type Covered = Record<string, Record<string, Record<string, number>>>
export const readCovered = (): Covered => (fs.existsSync(COVERED_FILE) ? JSON.parse(fs.readFileSync(COVERED_FILE, 'utf8')) as Covered : {})
const UPDATE = process.env.KERNEL_COMPARE_UPDATE === '1'

// Mehrere Dateien schreiben zugleich; eine nach der anderen, über einen Ordner als Sperre.
function updateCovered(change: (all: Covered) => void): void {
  const lock = `${COVERED_FILE}.lock`
  for (let tries = 0; ; tries++) {
    try { fs.mkdirSync(lock); break } catch (e) {
      if (tries > 600) throw e
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50)
    }
  }
  try {
    const all = readCovered()
    change(all)
    const sorted = Object.fromEntries(Object.keys(all).sort().map((label) => [label, Object.fromEntries(Object.keys(all[label] ?? {}).sort().map((part) => [part, all[label]?.[part] ?? {}]))]))
    fs.writeFileSync(COVERED_FILE, `${JSON.stringify(sorted, null, 1)}\n`)
  } finally {
    fs.rmdirSync(lock)
  }
}

// Vergleicht (oder schreibt mit KERNEL_COMPARE_UPDATE=1) die Zahlen eines Abschnitts `part` für die Arten in `covered`.
// `labels`: alle Arten, die in diesem Abschnitt gelaufen sind, auch die ohne gedeckte Abweichung.
export function checkCovered(part: string, labels: readonly string[], covered: Record<string, Record<string, number>>): void {
  if (UPDATE) {
    updateCovered((all) => { for (const label of labels) (all[label] ??= {})[part] = Object.fromEntries(Object.entries(covered[label] ?? {}).sort()) })
    return
  }
  const pinned = readCovered()
  for (const label of labels) {
    assert.deepEqual(Object.fromEntries(Object.entries(covered[label] ?? {}).sort()), pinned[label]?.[part] ?? {},
      `${label}, Abschnitt ${part}: Die Zahl der gedeckten Abweichungen hat sich geändert (server/test/fixtures/kern/gedeckt.json; neu schreiben mit KERNEL_COMPARE_UPDATE=1).`)
  }
}

// Der Test einer der acht Dateien.
export function checkPart(part: number): void {
  const result = compareSeeds(part)
  if (process.env.KERNEL_COMPARE_SHOW === '1') console.log(JSON.stringify({ part, ...result }))
  if (!LONG_RUN) checkCovered(String(part), result.labels, result.covered)
}

// Der Bestand mit Umsatzsteuer durch den Stand `name`: Dort entsteht eine Rechnung, und sie muss gleich sein.
export function compareVatStock(name: KernelName): void {
  const stock = vatCompareStock()
  const c = compareStock(KERNELS[name], name, stock, { asOf: '2026-06-30' })
  if (c.unexplained.length > 0) assert.fail(reportOf(KERNELS[name], name, stock, c, 'Laden mit Option', { asOf: '2026-06-30' }))
  assert.deepEqual(c.notComparable, [])
  assert.ok(c.filled.some((key) => key.startsWith('rechnung/')), 'keine Rechnung am Bestand mit Umsatzsteuer')
}

// ---------- Mitgeschriebene Aufrufe ----------

// Jeder mitgeschriebene Aufruf der Tests (#1340, server/test/fixtures/kern/aufrufe.jsonl.gz) durch beide Stände: gegen
// kernBasis streng, gegen kern029 über die Liste. Die Kennung eines Aufrufs ist die Prüfsumme seiner Zeile; sie steht in
// jeder Meldung und bleibt, wenn die Datei neu geschrieben wird.
// Ein Aufruf nennt die Datei seines Moduls (`mod`, fehlt bei calc.ts); die zwölf Rechenmodule neben calc.ts stehen in
// beiden Bündeln. Kennt der Kern von heute die Funktion nicht mehr, scheitert der Lauf; kennt ein Stand sie nicht, zählt
// der Aufruf dort als „nicht vergleichbar“ und steht unter `missing`.
export const CALLS_LABEL = 'Aufrufe'
export type CallsResult = {
  calls: number
  // Je Funktion (`Modul.Funktion`) die Zahl der Aufrufe.
  byFunction: Record<string, number>
  // Wie viele Aufrufe wirklich auf dem Stand liefen (die Funktion gibt es dort), und wie viele davon ein Ergebnis mit
  // Inhalt haben bzw. von beiden Seiten mit derselben Meldung abgelehnt werden.
  ran: Record<KernelName, number>
  filled: number
  refused: number
  // Funktionen, die ein Stand nicht kennt, mit der Zahl der Aufrufe.
  missing: Record<KernelName, Record<string, number>>
  covered: Record<string, number>
}
export function compareCalls(lines: readonly string[] = readCalls()): CallsResult {
  const result: CallsResult = { calls: lines.length, byFunction: {}, ran: { kernBasis: 0, kern029: 0 }, filled: 0, refused: 0, missing: { kernBasis: {}, kern029: {} }, covered: {} }
  for (const line of lines) {
    const fresh = (): KernelCall => decodeCall(line)
    const call = fresh()
    const id = `aufruf-${createHash('sha1').update(line).digest('hex').slice(0, 8)}`
    const name = `${moduleOfCall(call)}.${call.fn}`
    result.byFunction[name] = (result.byFunction[name] ?? 0) + 1
    const nowOutputs = callOutputs(CURRENT_KERNEL, fresh, id, COMPARE_TODAY, { strict: true })
    for (const kernel of KERNEL_NAMES) {
      const c = compareCall(KERNELS[kernel], kernel, fresh, id, { nowOutputs })
      if (c.unexplained.length > 0) {
        const shown = c.unexplained.slice(0, 8).map((d) => `  ${d.path}\n    ${kernel}: ${JSON.stringify(d.old)?.slice(0, 160)}\n    heute:  ${JSON.stringify(d.now)?.slice(0, 160)}`)
        assert.fail(`Aufruf ${id} (${name}): ${c.unexplained.length} unerklärte Abweichung(en) zwischen ${kernel} und dem Kern von heute.\n${shown.join('\n')}\nNachstellen: die Zeile mit dieser Prüfsumme (sha1, erste 8 Zeichen) aus aufrufe.jsonl.gz mit decodeCall lesen und mit compareCall rechnen.`)
      }
      if (c.notComparable.length > 0) result.missing[kernel][name] = (result.missing[kernel][name] ?? 0) + 1
      else result.ran[kernel]++
      if (kernel === 'kernBasis') {
        result.filled += c.filled.length > 0 ? 1 : 0
        result.refused += c.refused.length > 0 && c.filled.length === 0 ? 1 : 0
      } else for (const [entry, n] of c.used) result.covered[entry] = (result.covered[entry] ?? 0) + n
    }
  }
  return result
}

// ---------- Krumm geschriebene Tage und Monate ----------

// Die krumm geschriebenen Bestände (#1363, #1374, `crookedCase`) durch beide Stände, in einer eigenen Testdatei: Der Kern
// von heute rechnet dort zweimal (krumm und richtig geschrieben), und 0.29.0 läuft in einem eigenen Prozess, weil es an
// solchen Werten hängen bleiben kann. Wo es das bekanntlich tut (`hangs029`), läuft es gar nicht erst; sonst mit kurzer
// Frist als Absicherung. Feste Zahlen gibt es hier nicht: Ob 0.29.0 fertig wird, darf am Rechner hängen. Es gilt, dass
// gegen kernBasis alles gleich ist und gegen kern029 nichts unerklärt bleibt.
export function compareCrooked(seeds: readonly number[]): { stocks: number; covered: number; notRun: number; unfinished: number } {
  const result = { stocks: 0, covered: 0, notRun: 0, unfinished: 0 }
  for (const seed of seeds) {
    const { label, stock, options } = crookedCase(seed)
    result.stocks++
    const nowOutputs = currentOutputs(stock, options)
    const basis = compareStock(KERNELS.kernBasis, 'kernBasis', stock, { ...options, nowOutputs })
    assert.deepEqual(basis.differences.slice(0, 3), [], `Startwert ${seed}, ${label}: kernBasis rechnet anders`)
    const known = hangs029(stock)
    const ran = known ? null : outputsInChild('kern029', stock, options.asOf, options, 10_000)
    if (known) result.notRun++
    else if (ran === null) result.unfinished++
    const c = compareStock(KERNELS.kern029, 'kern029', stock, { ...options, nowOutputs, oldOutputs: ran ?? unfinished(nowOutputs) })
    assert.deepEqual(c.unexplained.slice(0, 3).map((d) => d.path), [], `Startwert ${seed}, ${label}: unerklärt gegen kern029`)
    result.covered += c.used.get('krumme-daten') ?? 0
    // Damit ist nur gezeigt, dass der Kern von heute den krummen Bestand rechnet wie den richtig geschriebenen. Ob **der** stimmt,
    // sagt erst 0.29.0 an ihm: Ein falscher Betrag, der an beiden gleich herauskommt, bliebe sonst gedeckt.
    const straight = straightOf(stock)
    assert.ok(straight, `Startwert ${seed}, ${label}: ohne richtig geschriebenen Bestand`)
    // Alle Zeiträume: Die Anlage V nimmt auch Positionen aus einer früheren Abrechnung, und deren Verteilung muss mitgerechnet sein.
    const s = compareStock(KERNELS.kern029, 'kern029', straight, { asOf: options.asOf })
    assert.deepEqual(s.unexplained.slice(0, 3).map((d) => d.path), [], `Startwert ${seed}, ${label}: richtig geschrieben unerklärt gegen kern029`)
  }
  return result
}
