// Misst, welche Zeichen der Rechenmodule ein Lauf ausführt (#1340), mit der genauen Abdeckung von V8 im selben Prozess.
// Gezählt werden ausführbare Zeichen: der Quelltext ohne Typen (wie Node ihn ausführt), ohne Kommentare und Leerraum.
// Eine Lücke ist eine zusammenhängende Folge nicht ausgeführter Zeichen, auch mitten in einer Zeile.
//
// **Die Messung muss laufen, bevor die Module geladen sind**, sonst gilt ihr Code auf oberster Ebene als nie ausgeführt:
// erst `startKernelCoverage()`, dann die Module mit `await import(…)` laden.
import inspector from 'node:inspector'
import v8 from 'node:v8'
import fs from 'node:fs'
import path from 'node:path'
import { stripTypeScriptTypes } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src')
// Die Module, die der Umbau des Rechenkerns anfasst: Abrechnung, Mietkonto und Steuer (calc.ts), Heizung, Warmwasser,
// CO₂, Brennstoff, Besitzzeit, Zahlungszuordnung und ihre Helfer. `kernel/`: was der Umbau aus calc.ts herauslöst.
export const KERNEL_FILES = ['calc.ts', 'kernel/context.ts', 'kernel/occupancy.ts', 'kernel/reasons.ts', 'kernel/readings.ts', 'kernel/strands.ts', 'kernel/notices.ts', 'heating.ts', 'dhw.ts', 'co2.ts', 'co2Refund.ts', 'halfSplit.ts', 'fuel.ts', 'ownedWindow.ts', 'cheapRent.ts', 'outflow.ts', 'rentAllocation.ts', 'meterRest.ts', 'caretaker.ts'] as const

// `fn`: die innerste benannte Funktion, in der die Lücke beginnt; `context`: die Quelltextzeile, in der sie beginnt.
export type Gap = { file: string, line: number, chars: number, text: string, fn: string, context: string }
export type FileCoverage = { file: string, executable: number, covered: number, gaps: Gap[] }
type Range = { startOffset: number, endOffset: number, count: number }
type ScriptCoverage = { url: string, functions: { functionName: string, ranges: Range[] }[] }
type NamedRange = { name: string, start: number, end: number }
const FUNCTIONS = new Map<string, NamedRange[]>()

// Welche Zeichen ausführbar sind: nach dem Abstreifen der Typen alles außer Leerraum und Kommentaren. Zeichenketten
// zählen mit (ein Hinweistext ist Code, der läuft oder nicht).
export function executableMask(source: string): Uint8Array {
  const js = stripTypeScriptTypes(source)
  const mask = new Uint8Array(js.length)
  // Zustand: Code, Zeichenkette mit ' oder ", Schablone (mit Schachtelung über ${ }), Zeilen- und Blockkommentar.
  const stack: ('template' | 'brace')[] = []
  let mode: 'code' | 'single' | 'double' | 'template' | 'line' | 'block' = 'code'
  for (let i = 0; i < js.length; i++) {
    const c = js[i] ?? ''
    const next = js[i + 1] ?? ''
    if (mode === 'line') { if (c === '\n') mode = 'code'; continue }
    if (mode === 'block') { if (c === '*' && next === '/') { mode = 'code'; i++ } continue }
    if (c !== ' ' && c !== '\n' && c !== '\t' && c !== '\r') mask[i] = 1
    if (mode === 'single' || mode === 'double') {
      if (c === '\\') { if (next !== '\n') mask[i + 1] = 1; i++ } else if (c === (mode === 'single' ? "'" : '"') || c === '\n') mode = 'code'
      continue
    }
    if (mode === 'template') {
      if (c === '\\') { mask[i + 1] = 1; i++ } else if (c === '`') mode = 'code'
      else if (c === '$' && next === '{') { stack.push('template'); mask[i + 1] = 1; i++; mode = 'code' }
      continue
    }
    if (c === '/' && next === '/') { mask[i] = 0; mode = 'line' } else if (c === '/' && next === '*') { mask[i] = 0; mode = 'block'; i++ }
    else if (c === "'") mode = 'single'
    else if (c === '"') mode = 'double'
    else if (c === '`') mode = 'template'
    else if (c === '{') stack.push('brace')
    else if (c === '}' && stack.pop() === 'template') mode = 'template'
  }
  return mask
}

// Die laufende Messung: `take` liefert je Modul, welche Zeichen seit dem letzten `take` liefen (als 0/1 je Zeichen des
// Quelltexts) und setzt die Zähler zurück; `stop` beendet sie.
export type CoveredChars = Map<string, Uint8Array>
// Welche Zeichen eines Skripts liefen, aus den Bereichen, die V8 je Funktion meldet (innere Bereiche überschreiben äußere).
export function charsHit(script: ScriptCoverage, size: number): Uint8Array {
  const counts = new Int32Array(size)
  const functions = [...script.functions].sort((a, b) => (a.ranges[0]?.startOffset ?? 0) - (b.ranges[0]?.startOffset ?? 0) || (b.ranges[0]?.endOffset ?? 0) - (a.ranges[0]?.endOffset ?? 0))
  for (const f of functions) for (const r of f.ranges) counts.fill(r.count, r.startOffset, r.endOffset)
  return Uint8Array.from(counts, (c) => (c > 0 ? 1 : 0))
}
export type { ScriptCoverage }
// `files`: Namen unter server/src (auch `../../shared/…`); Voreinstellung sind die Rechenmodule.
export function openKernelCoverage(files: readonly string[] = KERNEL_FILES): { take: () => CoveredChars, stop: () => void } {
  // V8 räumt den Bytecode lange nicht gerufener Funktionen weg und mit ihm ihre Zähler; wann, hängt am Speicher. Für
  // die Messung bleibt er liegen, sonst fehlten je nach Rechner einzelne Funktionen.
  v8.setFlagsFromString('--no-flush-bytecode')
  const session = new inspector.Session()
  session.connect()
  session.post('Profiler.enable')
  session.post('Profiler.startPreciseCoverage', { callCount: true, detailed: true })
  const urls = new Map(files.map((file) => [pathToFileURL(path.join(SRC, file)).href, file]))
  const sizes = new Map(files.map((file) => [file, fs.readFileSync(path.join(SRC, file), 'utf8').length]))
  return {
    take: () => {
      let result: ScriptCoverage[] = []
      session.post('Profiler.takePreciseCoverage', (error, data) => { if (error) throw error; result = data.result })
      const out: CoveredChars = new Map()
      for (const script of result) {
        const file = urls.get(script.url)
        if (file === undefined) continue
        if (!FUNCTIONS.has(file)) FUNCTIONS.set(file, script.functions.filter((f) => f.functionName !== '').map((f) => ({ name: f.functionName, start: f.ranges[0]?.startOffset ?? 0, end: f.ranges[0]?.endOffset ?? 0 })))
        out.set(file, charsHit(script, sizes.get(file) ?? 0))
      }
      return out
    },
    stop: () => { session.post('Profiler.stopPreciseCoverage'); session.disconnect() },
  }
}

// Aus den gelaufenen Zeichen je Modul: ausführbare und erreichte Zeichen und die Lücken.
export function coverageOf(covered: CoveredChars): FileCoverage[] {
  return KERNEL_FILES.map((file) => {
    const source = fs.readFileSync(path.join(SRC, file), 'utf8')
    const mask = executableMask(source)
    const hit = covered.get(file) ?? new Uint8Array(source.length)
    const gaps: Gap[] = []
    let [executable, reached, line] = [0, 0, 1]
    let open: { start: number, line: number, chars: number } | null = null
    const named = FUNCTIONS.get(file) ?? []
    const close = (end: number): void => {
      if (!open) return
      const at = open.start
      // Die innerste benannte Funktion: die kürzeste, die den Anfang der Lücke enthält.
      const fn = named.filter((f) => f.start <= at && at < f.end).sort((a, b) => (a.end - a.start) - (b.end - b.start))[0]?.name ?? ''
      const context = source.slice(source.lastIndexOf('\n', at) + 1, source.indexOf('\n', at) < 0 ? source.length : source.indexOf('\n', at)).trim().slice(0, 160)
      // Der Text der Lücke: nur ihre ausführbaren Zeichen (ohne Kommentare dazwischen), Leerraum auf ein Zeichen gekürzt.
      let text = ''
      for (let i = at; i < end && text.length < 140; i++) text += mask[i] ? source[i] : /\s/.test(source[i] ?? '') ? ' ' : ''
      gaps.push({ file, line: open.line, chars: open.chars, text: text.replace(/\s+/g, ' ').trim().slice(0, 100), fn, context })
      open = null
    }
    for (let i = 0; i < source.length; i++) {
      if (source[i] === '\n') line++
      if (!mask[i]) continue
      executable++
      if (hit[i]) { reached++; close(i); continue }
      if (open) open.chars++
      else open = { start: i, line, chars: 1 }
    }
    close(source.length)
    return { file, executable, covered: reached, gaps }
  })
}

// Vereinigt gelaufene Zeichen in `into`; gibt zurück, wie viele ausführbare Zeichen neu dazukamen.
export function mergeCovered(into: CoveredChars, more: CoveredChars, masks: ReadonlyMap<string, Uint8Array>): number {
  let added = 0
  for (const [file, hit] of more) {
    const mask = masks.get(file)
    const have = into.get(file) ?? new Uint8Array(hit.length)
    for (let i = 0; i < hit.length; i++) if (hit[i] && !have[i]) { have[i] = 1; if (mask?.[i]) added++ }
    into.set(file, have)
  }
  return added
}
export const kernelMasks = (): Map<string, Uint8Array> => new Map(KERNEL_FILES.map((file) => [file, executableMask(fs.readFileSync(path.join(SRC, file), 'utf8'))]))

// Die ganze Messung, wie Test und Skript sie brauchen: alle Zufallsbestände und alle mitgeschriebenen Aufrufe. Der Stand
// wird in festen Schritten abgeholt (nach den Beständen, dann je 25 Aufrufen): V8 vergisst die Zähler einer Funktion, die
// zwischen zwei Abfragen weggeräumt wird, und mit festen Schritten kommt bei jedem Lauf dasselbe heraus.
export async function measureKernel(seeds: number): Promise<{ reached: CoveredChars, calls: number }> {
  const coverage = openKernelCoverage()
  const driver: typeof import('./coverageDriver.ts') = await import('./coverageDriver.ts')
  const masks = kernelMasks()
  const reached: CoveredChars = new Map()
  driver.runAllStocks(seeds)
  mergeCovered(reached, coverage.take(), masks)
  const lines = [...driver.readCalls(), ...driver.readCalls(driver.MUTATIONS_FILE)]
  lines.forEach((line, k) => {
    driver.replay(driver.decodeCall(line))
    if (k % 25 === 24 || k === lines.length - 1) mergeCovered(reached, coverage.take(), masks)
  })
  coverage.stop()
  return { reached, calls: lines.length }
}
