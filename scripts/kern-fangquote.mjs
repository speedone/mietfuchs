// Fangquote des Vergleichs alt gegen neu (#1340): baut planmäßig kleine Fehler in den Rechenkern ein, einen je Lauf, und
// zählt, welche der Vergleich gegen den festgehaltenen Stand kernBasis findet. „Erreicht“ heißt nicht „geprüft“: Ein
// Zweig kann laufen, ohne dass sein Ergebnis in einer Ausgabe steht. Die Fehler (Rechenzeichen, Vergleich, ±1, Faktor,
// Bedingung, Rückfallwert, vertauschte Seiten, weggelassener Summand) erzeugt server/testing/kernelFaults.ts; eingesetzt
// werden sie beim Laden (server/testing/faultHook.mjs), die Dateien auf der Platte bleiben unverändert.
//
// Je Fehler laufen nur die Eingaben, die seine Zeile erreichen (server/testing/kernelFaultIndex.ts), in dieser Folge:
// mitgeschriebene Aufrufe, festgehaltene Abwandlungen, die frischen Abwandlungen und die Startwerte des
// Bestandsvergleichs der CI; findet davon keine den Fehler, die eines langen Laufs (4.000 weitere Abwandlungen, weitere
// Startwerte). Ergebnis je Fehler: `ci` (findet die CI), `lang` (findet nur der lange Lauf), `nichts`, `unerreicht`
// (keine Eingabe erreicht die Zeile), `ungueltig` (der Fehler ergibt keinen gültigen Quelltext, zählt nicht).
//
//   1. Verzeichnis bauen, einmal je Stand des Quelltexts (rund 15 Minuten, drei Teile nebeneinander):
//        for i in 1 2 3; do node scripts/kern-fangquote.mjs --verzeichnis --teil $i/3 & done; wait
//   2. Fehler laufen lassen, höchstens drei Prozesse zugleich; Ergebnisse je Zeile als JSON nach --nach (angehängt, ein
//      zweiter Start macht dort weiter):
//        node scripts/kern-fangquote.mjs --seed 1 --je 12 --teil 1/3 --nach /tmp/fang-1.jsonl
//        node scripts/kern-fangquote.mjs --alle --dateien fuel.ts,dhw.ts --nach /tmp/fang.jsonl   nach einem Umbauschritt
//      --je N        Stichprobe: N Fehler je Bereich (Modul, in calc.ts der Abschnitt), sonst --alle
//      --dateien     nur Fehler in diesen Modulen         --fehler <kennung>   nur dieser eine
//      --muster <regex>   nur Fehler in Zeilen, auf deren Quelltext das Muster passt (etwa die Datumshelfer)
//      --ohne-lang   nach der CI aufhören                 --alles   nicht nur die Eingaben laut Verzeichnis, sondern jede
//   2b. Zu den übersehenen Fehlern eine Eingabe suchen, an der sie auffallen (je Fehler höchstens so viele Sekunden):
//        node scripts/kern-fangquote.mjs --suchen 60 --aus /tmp/fang-1.jsonl,/tmp/fang-2.jsonl --funde /tmp/funde.jsonl --nach /tmp/suche.jsonl
//        node scripts/kern-fangquote.mjs --aufnehmen /tmp/funde.jsonl     nimmt sie zu den festgehaltenen Abwandlungen
//      Danach das Verzeichnis neu bauen. Was auch so niemand findet, ist gleichwertig (mit Grund) oder braucht einen
//      gebauten Fall.
//   3. Auswerten:  node scripts/kern-fangquote.mjs --bericht /tmp/fang-*.jsonl [--offen]
//
// Das Verzeichnis liegt in --ordner (Voreinstellung: mietfuchs-fangquote im Temp-Ordner des Systems, rund 20 MB).
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

process.removeAllListeners('warning')
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const testing = path.join(root, 'server', 'testing')
const load = (/** @type {string} */ name) => import(pathToFileURL(path.join(testing, name)).href)
const has = (/** @type {string} */ name) => process.argv.includes(name)
const arg = (/** @type {string} */ name) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : undefined }
const dir = path.resolve(arg('--ordner') ?? path.join(os.tmpdir(), 'mietfuchs-fangquote'))
const [part, parts] = (arg('--teil') ?? '1/1').split('/').map(Number)
if (!(part >= 1 && part <= parts)) throw new Error(`--teil „${arg('--teil')}“: erwartet ist etwa 2/3.`)

const CLASSES = ['ci', 'lang', 'nichts', 'unerreicht']

if (has('--bericht')) {
  const files = process.argv.slice(process.argv.indexOf('--bericht') + 1).filter((a) => !a.startsWith('--'))
  /** @type {Map<string, any>} */
  const byId = new Map()
  for (const file of files) for (const line of fs.readFileSync(file, 'utf8').split('\n')) if (line.trim() !== '') { const r = JSON.parse(line); byId.set(r.id, r) }
  const rows = [...byId.values()]
  const table = (/** @type {(r: any) => string} */ keyOf) => {
    /** @type {Map<string, Record<string, number>>} */
    const groups = new Map()
    for (const r of rows) { const g = groups.get(keyOf(r)) ?? {}; g[r.outcome] = (g[r.outcome] ?? 0) + 1; groups.set(keyOf(r), g) }
    const line = (/** @type {string} */ name, /** @type {Record<string, number>} */ g) => {
      const n = CLASSES.reduce((a, c) => a + (g[c] ?? 0), 0)
      return `${name.slice(0, 58).padEnd(58)} ${String(n).padStart(4)} ${CLASSES.map((c) => String(g[c] ?? 0).padStart(6)).join('')}  ${n > 0 ? (((g.ci ?? 0) / n) * 100).toFixed(0).padStart(3) : '  -'} %`
    }
    /** @type {Record<string, number>} */
    const sum = {}
    for (const g of groups.values()) for (const c of CLASSES) sum[c] = (sum[c] ?? 0) + (g[c] ?? 0)
    return [`${'Bereich'.padEnd(58)} Zahl     ci  lang nichts unerr.  CI findet`, ...[...groups].map(([name, g]) => line(name, g)), line('zusammen', sum)].join('\n')
  }
  console.log(table((r) => r.area))
  console.log(`\n${table((r) => r.kind)}`)
  console.log(`\n${rows.filter((r) => r.outcome === 'ungueltig').length} Fehler ohne gültigen Quelltext nicht gezählt.`)
  if (has('--offen')) {
    for (const r of rows.filter((x) => x.outcome !== 'ci' && x.outcome !== 'ungueltig')) {
      const source = fs.readFileSync(path.join(root, 'server', 'src', r.file), 'utf8').split('\n')[r.line - 1] ?? ''
      console.log(`${r.outcome.padEnd(10)} ${r.id}\n    ${r.area}: „${r.was}“ → „${r.text}“${r.by ? `, gefunden von ${r.by}` : ''} (${r.reach.ci} + ${r.reach.lang} Eingaben)\n    ${source.trim().slice(0, 200)}`)
    }
  }
  process.exit(0)
}

if (has('--verzeichnis')) {
  const { buildIndexPart } = await load('kernelFaultIndex.ts')
  const started = Date.now()
  const result = await buildIndexPart(dir, part, parts, (/** @type {string} */ text) => console.log(`Teil ${part}/${parts}: ${text}`))
  console.log(`Teil ${part}/${parts}: ${result.ids.length} Eingaben in ${Math.round((Date.now() - started) / 1000)} s nach ${dir}${result.differing.length > 0 ? `; ohne Fehler weichen schon ab und zählen nicht: ${result.differing.join(', ')}` : ''}`)
  process.exit(0)
}

if (has('--aufnehmen')) {
  const zlib = await import('node:zlib')
  const target = path.join(root, 'server', 'test', 'fixtures', 'kern', 'abwandlungen.jsonl.gz')
  const lines = (/** @type {string} */ text) => text.split('\n').filter((l) => l.trim() !== '')
  const saved = lines(zlib.gunzipSync(fs.readFileSync(target)).toString('utf8'))
  const fresh = [...new Set(lines(fs.readFileSync(arg('--aufnehmen') ?? '', 'utf8')))].filter((l) => !saved.includes(l))
  fs.writeFileSync(target, zlib.gzipSync(`${[...saved, ...fresh].join('\n')}\n`, { level: 9 }))
  console.log(`${fresh.length} Aufrufe aufgenommen, zusammen ${saved.length + fresh.length}`)
  process.exit(0)
}

const { allFaults, sampleFaults } = await load('kernelFaults.ts')
const { readIndex } = await load('kernelFaultIndex.ts')
const { isCiInput } = await load('kernelFaultRun.ts')
const index = readIndex(dir)
const files = arg('--dateien')?.split(',')
/** @type {any[]} */
let faults = allFaults().filter((/** @type {any} */ f) => files === undefined || files.includes(f.file))
if (arg('--muster') !== undefined) {
  const pattern = new RegExp(arg('--muster') ?? '')
  /** @type {Map<string, string[]>} */
  const sources = new Map()
  const lineOf = (/** @type {any} */ f) => { if (!sources.has(f.file)) sources.set(f.file, fs.readFileSync(path.join(root, 'server', 'src', f.file), 'utf8').split('\n')); return sources.get(f.file)?.[f.line - 1] ?? '' }
  faults = faults.filter((f) => pattern.test(lineOf(f)))
}
if (has('--zaehlen')) { console.log(`${faults.length} Fehler`); process.exit(0) }
if (arg('--fehler') !== undefined) faults = faults.filter((f) => f.id === arg('--fehler'))
else if (!has('--alle')) faults = sampleFaults(faults, Number(arg('--je') ?? '12'), Number(arg('--seed') ?? '1'))
faults = faults.filter((_, k) => k % parts === part - 1)
const out = arg('--nach')
const done = new Set(out !== undefined && fs.existsSync(out) ? fs.readFileSync(out, 'utf8').split('\n').filter((l) => l.trim() !== '').map((l) => JSON.parse(l).id) : [])
// Ohne Lebenszeichen so lange, dann gilt der Lauf als hängend: Der Fehler hat eine Schleife ohne Ende ergeben, und eine
// Prüfung, die daran hängen bleibt, hat ihn gefunden.
const STALL_MS = 120_000

/** @returns {Promise<{ by: string | null, how?: string, ran: number, invalid?: string }>} */
function runChild(/** @type {any} */ fault, /** @type {string[]} */ ids) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ['--import', pathToFileURL(path.join(testing, 'faultHook.mjs')).href, path.join(testing, 'faultChild.ts')], {
      cwd: path.join(root, 'server'), stdio: ['pipe', 'pipe', 'ignore'],
      env: { ...process.env, KERN_FEHLER: JSON.stringify({ file: fault.file, start: fault.start, end: fault.end, was: fault.was, text: fault.text }) },
    })
    let [buffer, last, ran, settled] = ['', '', 0, false]
    /** @type {NodeJS.Timeout | undefined} */
    let timer
    const finish = (/** @type {any} */ result) => { if (settled) return; settled = true; clearTimeout(timer); child.kill('SIGKILL'); resolve(result) }
    const arm = () => { clearTimeout(timer); timer = setTimeout(() => finish({ by: last || 'laden', how: 'hängt', ran }), STALL_MS) }
    arm()
    child.stdout.on('data', (chunk) => {
      buffer += String(chunk)
      for (let i = buffer.indexOf('\n'); i >= 0; i = buffer.indexOf('\n')) {
        const line = buffer.slice(0, i)
        buffer = buffer.slice(i + 1)
        if (line.startsWith('@')) { last = line.slice(1); ran++; arm() } else if (line.startsWith('=')) finish(JSON.parse(line.slice(1)))
      }
    })
    // Endet der Lauf ohne Ergebnis (Absturz des Prozesses, Speicher), hat ihn die letzte Eingabe umgeworfen.
    child.on('close', () => finish({ by: last || 'laden', how: 'Prozess beendet', ran }))
    child.stdin.end(JSON.stringify(ids))
  })
}

const started = Date.now()
/** @type {Record<string, number>} */
const counts = {}

if (arg('--suchen') !== undefined) {
  const seconds = Number(arg('--suchen'))
  const finds = arg('--funde')
  if (finds === undefined || out === undefined) throw new Error('--suchen braucht --aus, --funde und --nach.')
  /** @type {Map<string, any>} */
  const missed = new Map()
  for (const file of (arg('--aus') ?? '').split(',')) for (const line of fs.readFileSync(file, 'utf8').split('\n')) if (line.trim() !== '') { const r = JSON.parse(line); if (r.outcome !== 'ci' && r.outcome !== 'ungueltig') missed.set(r.id, r) }
  const byId = new Map(allFaults().map((/** @type {any} */ f) => [f.id, f]))
  const todo = [...missed.keys()].filter((id) => byId.has(id) && !done.has(id)).filter((_, k) => k % parts === part - 1)
  for (const id of todo) {
    const fault = byId.get(id)
    const ids = index.reaching(fault.file, fault.line, fault.start).filter((/** @type {string} */ x) => !/^[sS]:/.test(x))
    const known = fs.existsSync(finds) ? fs.readFileSync(finds, 'utf8').split('\n').filter((l) => l.trim() !== '') : []
    /** @type {any} */
    const result = await new Promise((resolve) => {
      const child = spawn(process.execPath, ['--import', pathToFileURL(path.join(testing, 'faultHook.mjs')).href, path.join(testing, 'faultSearch.ts')], {
        cwd: path.join(root, 'server'), stdio: ['pipe', 'pipe', 'ignore'],
        env: { ...process.env, KERN_FEHLER: JSON.stringify({ file: fault.file, start: fault.start, end: fault.end, was: fault.was, text: fault.text }) },
      })
      let buffer = ''
      const timer = setTimeout(() => { child.kill('SIGKILL'); resolve({ hang: true }) }, (seconds + 90) * 1000)
      child.stdout.on('data', (chunk) => { buffer += String(chunk) })
      child.on('close', () => { clearTimeout(timer); const line = buffer.split('\n').find((l) => l.startsWith('=')); resolve(line ? JSON.parse(line.slice(1)) : { hang: true }) })
      child.stdin.end(JSON.stringify({ ids, known, seconds, seed: Number(arg('--seed') ?? '1') }))
    })
    const found = result.line !== undefined ? 'neu' : result.known !== undefined ? 'bekannt' : result.hang ? 'hängt' : 'nichts'
    if (result.line !== undefined) fs.appendFileSync(finds, `${result.line}\n`)
    counts[found] = (counts[found] ?? 0) + 1
    fs.appendFileSync(out, `${JSON.stringify({ id, found, tries: result.tries, plain: result.plain, changes: result.changes, bases: ids.length, failed: result.failed })}\n`)
  }
  console.log(`Teil ${part}/${parts}: ${todo.length} Fehler in ${Math.round((Date.now() - started) / 1000)} s: ${Object.entries(counts).map(([k, n]) => `${k} ${n}`).join(', ')}`)
  process.exit(0)
}

for (const fault of faults) {
  if (done.has(fault.id)) continue
  const t0 = Date.now()
  const ids = has('--alles') ? index.everything() : index.reaching(fault.file, fault.line, fault.start)
  const ci = ids.filter((/** @type {string} */ id) => isCiInput(id))
  const long = has('--ohne-lang') ? [] : ids.filter((/** @type {string} */ id) => !isCiInput(id))
  // Auch ohne Eingabe einmal laden: So fällt ungültiger Quelltext auf, und ein Fehler, an dem schon das Laden scheitert.
  const result = await runChild(fault, [...ci, ...long])
  const outcome = result.invalid !== undefined ? 'ungueltig' : result.by === null ? (ci.length + long.length === 0 ? 'unerreicht' : 'nichts') : result.by === 'laden' || isCiInput(result.by) ? 'ci' : 'lang'
  counts[outcome] = (counts[outcome] ?? 0) + 1
  const record = { id: fault.id, file: fault.file, line: fault.line, kind: fault.kind, area: fault.area, was: fault.was, text: fault.text, outcome, by: result.by, how: result.how ?? result.invalid, ran: result.ran, reach: { ci: ci.length, lang: long.length }, ms: Date.now() - t0 }
  if (out !== undefined) fs.appendFileSync(out, `${JSON.stringify(record)}\n`)
  else console.log(JSON.stringify(record))
}
console.log(`Teil ${part}/${parts}: ${faults.length} Fehler in ${Math.round((Date.now() - started) / 1000)} s: ${Object.entries(counts).map(([k, n]) => `${k} ${n}`).join(', ')}`)
