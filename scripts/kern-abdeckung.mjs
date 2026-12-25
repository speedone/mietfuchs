// Welche Zeichen der Rechenmodule die Bestände erreichen (#1340): die Zufallsbestände (server/testing/distributionStocks.ts,
// branchStocks.ts) und die Aufrufe, die die vorhandenen Tests am Kern machen (server/test/fixtures/kern/aufrufe.jsonl.gz).
//
//   node scripts/kern-abdeckung.mjs [--seeds 12] [--luecken]   Abdeckung je Modul; --luecken nennt jede Lücke
//   node scripts/kern-abdeckung.mjs --liste                   schreibt die Liste der Lücken neu (luecken.json)
//   node scripts/kern-abdeckung.mjs --ernten <Ordner>          schreibt mit, womit die Tests den Kern aufrufen (dauert)
//   node scripts/kern-abdeckung.mjs --waehlen <Ordner>         wählt daraus die Aufrufe, die etwas Neues erreichen, und
//                                                              legt sie als Bestand ab
//   node scripts/kern-abdeckung.mjs --ergaenzen <Ordner>       nimmt aus weiteren Mitschriften dazu, was über den Bestand
//                                                              hinaus etwas erreicht (der Bestand bleibt, wie er ist)
//   … --waehlen <Ordner> --teil 0/4 --nach <Ordner2>           nur eine Vorauswahl über jede vierte Datei (nebeneinander
//                                                              für 0 bis 3 starten, danach --waehlen <Ordner2>)
//
// Gemessen wird mit der genauen Abdeckung von V8 im selben Prozess, in ausführbaren Zeichen (server/testing/kernelCoverage.ts).
// Nach einem Umbau, der die Aufrufe ungültig macht (anderer Schnappschuss): erst --ernten, dann --waehlen.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import readline from 'node:readline'
import zlib from 'node:zlib'
import { fileURLToPath, pathToFileURL } from 'node:url'

process.removeAllListeners('warning')
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const server = path.join(root, 'server')
const arg = (/** @type {string} */ name, /** @type {string} */ fallback) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] ?? fallback : fallback }
const load = (/** @type {string} */ file) => import(pathToFileURL(path.join(server, 'testing', file)).href)

if (process.argv.includes('--ernten')) {
  // Jede Testdatei, die den Kern unmittelbar ruft; die API-Tests rufen ihn im Serverprozess und zählen nicht.
  const dir = path.resolve(arg('--ernten', ''))
  fs.mkdirSync(dir, { recursive: true })
  const tests = fs.readdirSync(path.join(server, 'test')).filter((f) => f.endsWith('.test.ts') && !f.startsWith('api-') && !f.startsWith('kern')
    && /computeSettlement|rentLedger|taxReport|consumptionOverview|rentStatement|selfSnapshot|baseRentArrears|from '\.\.\/src\/(heating|dhw|co2|co2Refund|halfSplit|fuel|ownedWindow|cheapRent|outflow|rentAllocation|meterRest|caretaker)\.ts'/.test(fs.readFileSync(path.join(server, 'test', f), 'utf8'))
    && (!process.argv.includes('--nur') || arg('--nur', '').split(',').some((part) => f.includes(part))))
  console.log(`${tests.length} Testdateien`)
  const run = spawnSync(process.execPath, ['--import', './testing/kernelRecorder.mjs', '--test', '--test-concurrency=3', ...tests.map((f) => `test/${f}`)],
    { cwd: server, env: { ...process.env, KERN_ERNTE_DIR: dir }, encoding: 'utf8', maxBuffer: 1 << 28 })
  console.log(run.stdout.split('\n').filter((l) => /^ℹ (pass|fail)/.test(l)).join('\n'))
  process.exit(run.status ?? 1)
}

const { openKernelCoverage, coverageOf, mergeCovered, kernelMasks, measureKernel } = await load('kernelCoverage.ts')
const seeds = Number(arg('--seeds', '12'))
/** @type {Map<string, Uint8Array>} */
let reached = new Map()

if (process.argv.includes('--ergaenzen')) {
  const dir = path.resolve(arg('--ergaenzen', ''))
  const coverage = openKernelCoverage()
  const driver = await load('coverageDriver.ts')
  const masks = kernelMasks()
  driver.runAllStocks(seeds)
  mergeCovered(reached, coverage.take(), masks)
  const have = driver.readCalls()
  have.forEach((/** @type {string} */ line, /** @type {number} */ k) => { driver.replay(driver.decodeCall(line)); if (k % 25 === 24) mergeCovered(reached, coverage.take(), masks) })
  mergeCovered(reached, coverage.take(), masks)
  const seen = new Set()
  /** @type {string[]} */
  const more = []
  let total = 0
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl')).sort()) {
    for await (const row of readline.createInterface({ input: fs.createReadStream(path.join(dir, file)) })) {
      const tab = row.indexOf('\t')
      /** @type {any} */
      const head = JSON.parse(row.slice(0, tab))
      if (seen.has(head.hash)) continue
      seen.add(head.hash)
      total++
      const line = row.slice(tab + 1)
      const call = driver.decodeCall(line)
      if (!driver.knows(call)) continue
      driver.replay(call)
      if (mergeCovered(reached, coverage.take(), masks) > 0) more.push(line)
    }
  }
  coverage.stop()
  fs.writeFileSync(driver.CALLS_FILE, zlib.gzipSync(`${[...have, ...more].join('\n')}\n`, { level: 9 }))
  console.log(`${total} weitere Aufrufe, ${more.length} dazugenommen, jetzt ${have.length + more.length}, ${(fs.statSync(driver.CALLS_FILE).size / 1024).toFixed(0)} KiB`)
} else if (process.argv.includes('--waehlen')) {
  const coverage = openKernelCoverage()
  const driver = await load('coverageDriver.ts')
  const masks = kernelMasks()
  console.log(JSON.stringify(driver.runAllStocks(seeds)))
  mergeCovered(reached, coverage.take(), masks)
  // Jeder mitgeschriebene Aufruf läuft einmal; behalten wird, was Zeichen erreicht, die bis dahin keiner erreichte.
  const dir = path.resolve(arg('--waehlen', ''))
  const seen = new Set()
  /** @type {{ line: string, hit: Map<string, Uint8Array> }[]} */
  const kept = []
  let total = 0
  const [part, parts] = arg('--teil', '0/1').split('/').map(Number)
  /** @type {{ head: string, line: string }[]} */
  const preselected = []
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl')).sort().filter((_, k) => k % (parts ?? 1) === (part ?? 0))) {
    for await (const row of readline.createInterface({ input: fs.createReadStream(path.join(dir, file)) })) {
      const tab = row.indexOf('\t')
      /** @type {any} */
      const head = JSON.parse(row.slice(0, tab))
      if (seen.has(head.hash)) continue
      seen.add(head.hash)
      total++
      const line = row.slice(tab + 1)
      driver.replay(driver.decodeCall(line))
      const hit = coverage.take()
      if (mergeCovered(reached, hit, masks) > 0) { kept.push({ line, hit }); preselected.push({ head: row.slice(0, tab), line }) }
      if (total % 1000 === 0) console.log(`${total} Aufrufe, behalten ${kept.length}`)
    }
  }
  if (process.argv.includes('--teil')) {
    const out = path.resolve(arg('--nach', ''))
    fs.mkdirSync(out, { recursive: true })
    fs.writeFileSync(path.join(out, `teil-${part}.jsonl`), preselected.map((x) => `${x.head}\t${x.line}\n`).join(''))
    console.log(`${total} Aufrufe, ${kept.length} vorgewählt`)
    process.exit(0)
  }
  // Zweiter Gang: gierig von vorn, ohne die früheren Aufrufe. Was ein späterer Aufruf ganz mit abdeckt, fällt weg.
  // Dafür je Aufruf ein Bitfeld über die ausführbaren Zeichen aller Module.
  const order = [...masks.keys()]
  const pack = (/** @type {Map<string, Uint8Array>} */ hit) => {
    /** @type {number[]} */
    const words = []
    let [word, bit] = [0, 0]
    for (const file of order) {
      const m = masks.get(file)
      const h = hit.get(file)
      if (!m) continue
      for (let i = 0; i < m.length; i++) {
        if (!m[i]) continue
        if (h?.[i]) word |= 1 << bit
        if (++bit === 32) { words.push(word); word = 0; bit = 0 }
      }
    }
    words.push(word)
    return Int32Array.from(words)
  }
  const popcount = (/** @type {number} */ v) => { v -= (v >>> 1) & 0x55555555; v = (v & 0x33333333) + ((v >>> 2) & 0x33333333); return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24 }
  const rest = kept.map((c) => ({ line: c.line, bits: pack(c.hit) }))
  const base = new Int32Array(rest[0]?.bits.length ?? 0)
  const gainOf = (/** @type {Int32Array} */ bits) => { let n = 0; for (let i = 0; i < bits.length; i++) n += popcount((bits[i] ?? 0) & ~(base[i] ?? 0)); return n }
  /** @type {string[]} */
  const chosen = []
  while (rest.length > 0) {
    let [best, gain] = [-1, 0]
    for (let k = rest.length - 1; k >= 0; k--) {
      const n = gainOf(rest[k]?.bits ?? base)
      // Aufrufe ohne Gewinn kommen nie wieder in Frage.
      if (n === 0) { rest.splice(k, 1); if (best > k) best--; continue }
      if (n > gain) { best = k; gain = n }
    }
    const pick = rest[best]
    if (best < 0 || !pick) break
    chosen.push(pick.line)
    for (let i = 0; i < base.length; i++) base[i] = (base[i] ?? 0) | (pick.bits[i] ?? 0)
    rest.splice(best, 1)
  }
  fs.mkdirSync(path.dirname(driver.CALLS_FILE), { recursive: true })
  fs.writeFileSync(driver.CALLS_FILE, zlib.gzipSync(`${chosen.join('\n')}\n`, { level: 9 }))
  console.log(`${total} verschiedene Aufrufe, ${kept.length} mit Neuem, ${chosen.length} gewählt, ${(fs.statSync(driver.CALLS_FILE).size / 1024).toFixed(0)} KiB`)
  coverage.stop()
} else {
  // Dieselbe Messung wie der Test kern-abdeckung.test.ts.
  const measured = await measureKernel(seeds)
  reached = measured.reached
  console.log(`${measured.calls} mitgeschriebene Aufrufe`)
}

let [executable, covered] = [0, 0]
for (const f of coverageOf(reached)) {
  executable += f.executable
  covered += f.covered
  console.log(`${f.file.padEnd(20)} ${String(f.executable).padStart(8)} Zeichen, erreicht ${((100 * f.covered) / f.executable).toFixed(1).padStart(5)} %, ${String(f.gaps.length).padStart(5)} Lücken`)
  if (process.argv.includes('--luecken')) for (const g of f.gaps) console.log(`    ${g.file}:${g.line} (${g.chars}) [${g.fn}]: ${g.text}`)
}
console.log(`zusammen ${executable} ausführbare Zeichen, erreicht ${((100 * covered) / executable).toFixed(1)} %`)

if (process.argv.includes('--liste')) {
  // Die Liste der Lücken: jede mit Art und Grund. Ein Grund, der schon von Hand eingetragen ist, bleibt.
  const gaps = await load('kernelGaps.ts')
  const file = path.join(server, 'test', 'fixtures', 'kern', 'luecken.json')
  /** @type {any[]} */
  const before = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : []
  const kept = new Map(before.map((/** @type {any} */ g) => [gaps.keyOf(g), g.grund]))
  const seen = new Set()
  /** @type {any[]} */
  const list = []
  for (const f of coverageOf(reached)) for (const g of f.gaps) {
    const key = gaps.keyOf(g)
    if (seen.has(key)) continue
    seen.add(key)
    const art = gaps.artOf(g)
    const auto = gaps.reasonOf(g, art)
    const old = kept.get(key)
    list.push({ file: g.file, fn: g.fn, text: g.text, zeichen: g.chars, art, grund: typeof old === 'string' && art === 'Rechnung' && auto === gaps.OPEN_REASON ? old : auto })
  }
  fs.writeFileSync(file, `[\n${list.map((g) => `  ${JSON.stringify(g)}`).join(',\n')}\n]\n`)
  const count = (/** @type {string} */ art) => list.filter((g) => g.art === art).length
  console.log(`${list.length} Lücken: Hinweis ${count('Hinweis')}, Abwehr ${count('Abwehr')}, Rechnung ${count('Rechnung')}, davon offen ${list.filter((g) => g.grund === gaps.OPEN_REASON).length}`)
}
