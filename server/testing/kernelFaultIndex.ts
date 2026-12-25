// Das Verzeichnis für scripts/kern-fangquote.mjs (#1340): welche Eingabe (kernelFaultRun.ts) welche Zeile der
// Rechenmodule erreicht. Ein eingebauter Fehler kann nur dort auffallen, wo seine Zeile läuft; mit dem Verzeichnis
// rechnet der Lauf je Fehler nur diese Eingaben und nicht alle rund 7.000.
//
// Gemessen wird am unveränderten Kern. Das genügt: Bis eine Eingabe die Zeile des Fehlers zum ersten Mal erreicht, läuft
// sie mit Fehler genauso wie ohne. Ausnahme ist Code auf oberster Ebene eines Moduls (eine Konstante), der beim Laden
// läuft und danach in jede Eingabe hineinwirkt; diese Stellen stehen in `load`, und für sie zählt jede Eingabe.
//
// Je Teil zwei Dateien im Ordner des Verzeichnisses: `teil-k-n.json` (Kennungen, Prüfsumme, Stellen beim Laden,
// Eingaben, die schon ohne Fehler abweichen) und `teil-k-n.bin` (je Eingabe ein Bit je Zeile).
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { charsHit, openKernelCoverage, type ScriptCoverage } from './kernelCoverage.ts'
import { FAULT_FILES } from './kernelFaults.ts'
import { spawnSync } from 'node:child_process'
import os from 'node:os'
import { pathToFileURL } from 'node:url'

const ROOT = path.join(import.meta.dirname, '..')
// Was das Verzeichnis ungültig macht: der Quelltext des Kerns, die Aufrufe, das Abwandeln und die Erzeuger der Bestände.
// Wer in kernelFaultRun.ts oder kernelFuzz.ts ändert, welche Eingaben es gibt (Zahl, Startwert, Auswahl), baut es von
// Hand neu; diese Dateien zählen nicht mit, sonst kostete jede Änderung an einem Helfer dort zwanzig Minuten.
const HASHED = [
  ...FAULT_FILES.map((file) => `src/${file}`), 'test/fixtures/kern/aufrufe.jsonl.gz', 'test/fixtures/kern/abwandlungen.jsonl.gz',
  'testing/kernelMutate.ts', 'testing/kernelStocks.ts', 'testing/branchStocks.ts', 'testing/distributionStocks.ts', 'testing/taxStock.ts',
]
export function indexHash(): string {
  const hash = createHash('sha256')
  for (const file of HASHED) hash.update(file).update(fs.readFileSync(path.join(ROOT, file)))
  return hash.digest('hex').slice(0, 16)
}

export type LineTable = { offsets: Map<string, number>, total: number, lineOf: Map<string, Uint32Array> }
// Die Zeilen aller Module hintereinander durchgezählt; `lineOf` sagt je Zeichen eines Moduls seine Zeile (ab 0).
export function lineTable(): LineTable {
  const offsets = new Map<string, number>()
  const lineOf = new Map<string, Uint32Array>()
  let total = 0
  for (const file of FAULT_FILES) {
    const source = fs.readFileSync(path.join(ROOT, 'src', file), 'utf8')
    const lines = new Uint32Array(source.length)
    let line = 0
    for (let i = 0; i < source.length; i++) { lines[i] = line; if (source[i] === '\n') line++ }
    offsets.set(file, total)
    lineOf.set(file, lines)
    total += line + 1
  }
  return { offsets, total, lineOf }
}

export type IndexPart = { hash: string, ids: string[], bytes: number, load: Record<string, number[]>, differing: string[] }

export async function buildIndexPart(dir: string, part: number, parts: number, log: (text: string) => void = () => {}): Promise<IndexPart> {
  const coverage = openKernelCoverage(FAULT_FILES)
  const { openInputs } = await import('./kernelFaultRun.ts')
  const inputs = await openInputs()
  const table = lineTable()
  // Was beim Laden lief, je Modul als Liste von Bereichen [von, bis) in Zeichen.
  const load: Record<string, number[]> = {}
  for (const [file, hit] of coverage.take()) {
    const ranges: number[] = []
    for (let i = 0; i < hit.length; i++) if (hit[i] && !hit[i - 1]) { let j = i; while (hit[j]) j++; ranges.push(i, j) }
    load[file] = ranges
  }
  const ids = inputs.ids.filter((_, k) => k % parts === part - 1)
  const bytes = Math.ceil(table.total / 8)
  const rows = Buffer.alloc(ids.length * bytes)
  const differing: string[] = []
  ids.forEach((id, k) => {
    inputs.touch(id)
    for (const [file, hit] of coverage.take()) {
      const [offset, lineOf] = [table.offsets.get(file) ?? 0, table.lineOf.get(file)]
      if (!lineOf) continue
      for (let i = 0; i < hit.length; i++) if (hit[i]) { const g = offset + (lineOf[i] ?? 0); rows[k * bytes + (g >> 3)] = (rows[k * bytes + (g >> 3)] ?? 0) | (1 << (g & 7)) }
    }
    // Was schon ohne Fehler abweicht oder wirft, taugt nicht als Zeuge.
    try { if (inputs.differs(id)) differing.push(id) } catch { differing.push(id) }
    coverage.take()
    if (k % 200 === 199) log(`${k + 1} von ${ids.length}`)
  })
  coverage.stop()
  const result: IndexPart = { hash: indexHash(), ids, bytes, load, differing }
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, `teil-${part}-${parts}.bin`), rows)
  fs.writeFileSync(path.join(dir, `teil-${part}-${parts}.json`), JSON.stringify(result))
  return result
}

export type FaultIndex = { reaching: (file: string, line: number, start: number) => string[], everything: () => string[], inputs: number, differing: string[] }
// Alle Teile im Ordner zusammen. Wirft, wenn Teile fehlen oder zu einem anderen Stand des Quelltexts gehören.
export function readIndex(dir: string): FaultIndex {
  const names = fs.existsSync(dir) ? fs.readdirSync(dir).filter((name) => /^teil-\d+-\d+\.json$/.test(name)) : []
  const hash = indexHash()
  const parts = names.map((name) => ({ name, part: JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')) as IndexPart })).filter((p) => p.part.hash === hash)
  const wanted = Number(/-(\d+)\.json$/.exec(parts[0]?.name ?? '')?.[1] ?? 0)
  if (parts.length === 0 || parts.length !== wanted) throw new Error(`Das Verzeichnis in ${dir} fehlt, ist unvollständig oder gehört zu einem anderen Stand des Kerns (${parts.length} von ${wanted || '?'} Teilen passen). Neu bauen: node scripts/kern-fangquote.mjs --verzeichnis --teil k/n`)
  const table = lineTable()
  const rows = parts.map((p) => ({ ...p.part, data: fs.readFileSync(path.join(dir, p.name.replace(/json$/, 'bin'))) }))
  // Die Reihenfolge der Kennungen wie in `openInputs`: erst was in der CI läuft, dann der lange Lauf.
  const order = 'amfsFS'
  const all = rows.flatMap((r) => r.ids.map((id, k) => ({ id, row: r, k }))).sort((x, y) => order.indexOf(x.id[0] ?? '') - order.indexOf(y.id[0] ?? '') || Number(x.id.slice(2)) - Number(y.id.slice(2)))
  const differing = new Set(rows.flatMap((r) => r.differing))
  const load = rows[0]?.load ?? {}
  return {
    inputs: all.length,
    differing: [...differing],
    everything: () => all.filter((x) => !differing.has(x.id)).map((x) => x.id),
    reaching: (file, line, start) => {
      const ranges = load[file] ?? []
      let atLoad = false
      for (let i = 0; i < ranges.length; i += 2) if (start >= (ranges[i] ?? 0) && start < (ranges[i + 1] ?? 0)) atLoad = true
      const g = (table.offsets.get(file) ?? 0) + line - 1
      return all.filter((x) => !differing.has(x.id) && (atLoad || ((x.row.data[x.k * x.row.bytes + (g >> 3)] ?? 0) & (1 << (g & 7))) !== 0)).map((x) => x.id)
    },
  }
}

// ---------- Die übrigen Tests ----------

// Welche Testdatei welche Zeile erreicht, und wie lange sie läuft: Ein Fehler, den der Vergleich übersieht, läuft danach
// gegen die Tests, die seine Zeile ausführen, die schnellsten zuerst. Je Datei ein eigener Prozess mit `NODE_V8_COVERAGE`.
export type TestIndexPart = { hash: string, tests: { file: string, ms: number, ok: boolean }[], bytes: number }
export function buildTestIndexPart(dir: string, tests: readonly string[], part: number, parts: number, log: (text: string) => void = () => {}): TestIndexPart {
  const table = lineTable()
  const urls = new Map(FAULT_FILES.map((file) => [pathToFileURL(path.join(ROOT, 'src', file)).href, file]))
  const mine = tests.filter((_, k) => k % parts === part - 1)
  const bytes = Math.ceil(table.total / 8)
  const rows = Buffer.alloc(mine.length * bytes)
  const result: TestIndexPart = { hash: indexHash(), tests: [], bytes }
  mine.forEach((file, k) => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-fang-'))
    const started = Date.now()
    const run = spawnSync(process.execPath, [file], { cwd: ROOT, env: { ...process.env, NODE_V8_COVERAGE: tmp, CI: '1' }, stdio: 'ignore', timeout: 600_000 })
    result.tests.push({ file, ms: Date.now() - started, ok: run.status === 0 })
    for (const name of fs.readdirSync(tmp)) {
      const data = JSON.parse(fs.readFileSync(path.join(tmp, name), 'utf8')) as { result: ScriptCoverage[] }
      for (const script of data.result) {
        const known = urls.get(script.url)
        const lineOf = known === undefined ? undefined : table.lineOf.get(known)
        if (known === undefined || lineOf === undefined) continue
        const hit = charsHit(script, lineOf.length)
        const offset = table.offsets.get(known) ?? 0
        for (let i = 0; i < hit.length; i++) if (hit[i]) { const g = offset + (lineOf[i] ?? 0); rows[k * bytes + (g >> 3)] = (rows[k * bytes + (g >> 3)] ?? 0) | (1 << (g & 7)) }
      }
    }
    fs.rmSync(tmp, { recursive: true, force: true })
    if (k % 20 === 19) log(`${k + 1} von ${mine.length}`)
  })
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, `tests-${part}-${parts}.bin`), rows)
  fs.writeFileSync(path.join(dir, `tests-${part}-${parts}.json`), JSON.stringify(result))
  return result
}

// Die Tests, die eine Zeile erreichen, die schnellsten zuerst; ohne die, die schon ohne Fehler rot sind.
export function readTestIndex(dir: string): (file: string, line: number) => { file: string, ms: number }[] {
  const names = fs.existsSync(dir) ? fs.readdirSync(dir).filter((name) => /^tests-\d+-\d+\.json$/.test(name)) : []
  const hash = indexHash()
  const parts = names.map((name) => ({ name, part: JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')) as TestIndexPart })).filter((p) => p.part.hash === hash)
  const wanted = Number(/-(\d+)\.json$/.exec(parts[0]?.name ?? '')?.[1] ?? 0)
  if (parts.length === 0 || parts.length !== wanted) throw new Error(`Das Verzeichnis der Tests in ${dir} fehlt, ist unvollständig oder gehört zu einem anderen Stand (${parts.length} von ${wanted || '?'} Teilen passen). Neu bauen: node scripts/kern-fangquote.mjs --testverzeichnis --teil k/n`)
  const table = lineTable()
  const all = parts.flatMap((p) => { const data = fs.readFileSync(path.join(dir, p.name.replace(/json$/, 'bin'))); return p.part.tests.map((t, k) => ({ ...t, data, k, bytes: p.part.bytes })) }).filter((t) => t.ok).sort((a, b) => a.ms - b.ms)
  return (file, line) => {
    const g = (table.offsets.get(file) ?? 0) + line - 1
    return all.filter((t) => ((t.data[t.k * t.bytes + (g >> 3)] ?? 0) & (1 << (g & 7))) !== 0).map((t) => ({ file: t.file, ms: t.ms }))
  }
}
