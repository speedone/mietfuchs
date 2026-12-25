// Welche Zweige von `computeSettlement` die Zufallsbestände erreichen (#1340), je Phase der Funktion. Lässt die Bestände
// der Gegenprobe (server/testing/distributionStocks.ts) und der Zweige (branchStocks.ts) mit der Abdeckung von V8 laufen
// und zählt die Zeilen, die kein Bestand ausführt.
//
//   node scripts/kern-abdeckung.mjs [--seeds 60] [--zweige]     (--zweige nennt je Phase die nicht erreichten Stellen)
//
// Die Phasen sind an Zeilen von calc.ts verankert (ANCHORS); fehlt ein Anker nach einem Umbau, bricht das Skript ab.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const calc = path.join(root, 'server', 'src', 'calc.ts')
const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : fallback }
const seeds = Number(arg('--seeds', '60'))

// Das Kind: rechnet alle Bestände; V8 schreibt die Abdeckung beim Beenden nach NODE_V8_COVERAGE.
if (process.env.KERN_ABDECKUNG_KIND === '1') {
  const { runAllStocks } = await import(pathToFileURL(path.join(root, 'server', 'testing', 'coverageDriver.ts')).href)
  const done = runAllStocks(seeds)
  console.log(`${done.stocks} Bestände, ${done.settlements} Abrechnungen`)
  process.exit(0)
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kern-abdeckung-'))
try {
  const child = spawnSync(process.execPath, [fileURLToPath(import.meta.url), '--seeds', String(seeds)], { env: { ...process.env, NODE_V8_COVERAGE: dir, KERN_ABDECKUNG_KIND: '1' }, encoding: 'utf8' })
  if (child.status !== 0) { console.error(child.stdout, child.stderr); process.exit(1) }
  process.stdout.write(child.stdout)

  const source = fs.readFileSync(calc, 'utf8')
  /** @type {any} */
  let entry = null
  for (const file of fs.readdirSync(dir)) {
    /** @type {any} */
    const report = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'))
    entry = report.result.find((/** @type {any} */ r) => r.url === pathToFileURL(calc).href) ?? entry
  }
  if (!entry) throw new Error('Die Abdeckung enthält calc.ts nicht.')
  const main = entry.functions.find((/** @type {any} */ f) => f.functionName === 'computeSettlement')
  if (!main) throw new Error('computeSettlement fehlt in der Abdeckung.')
  const [from, to] = [main.ranges[0].startOffset, main.ranges[0].endOffset]

  // Zähler je Zeichen: Jede Funktion in computeSettlement trägt ihre Bereiche, innere überschreiben äußere.
  const counts = new Int32Array(to - from).fill(-1)
  const inside = entry.functions.filter((/** @type {any} */ f) => f.ranges[0].startOffset >= from && f.ranges[0].endOffset <= to)
    .sort((/** @type {any} */ a, /** @type {any} */ b) => a.ranges[0].startOffset - b.ranges[0].startOffset || b.ranges[0].endOffset - a.ranges[0].endOffset)
  for (const f of inside) for (const r of f.ranges) counts.fill(r.count, r.startOffset - from, r.endOffset - from)

  // Zeilen: eine Zeile mit Code gilt als nicht erreicht, wenn keines ihrer Zeichen ausgeführt wurde.
  const lineOf = (/** @type {number} */ offset) => source.slice(0, offset).split('\n').length
  const firstLine = lineOf(from)
  const lines = source.slice(from, to).split('\n')
  /** @type {{ line: number, text: string, code: boolean, hit: boolean }[]} */
  const rows = []
  let offset = 0
  for (const [k, text] of lines.entries()) {
    const trimmed = text.trim()
    const code = trimmed !== '' && !trimmed.startsWith('//') && !/^[)\]}.,;]+$/.test(trimmed)
    let hit = false
    for (let i = 0; i < text.length; i++) if (text[i] !== ' ' && (counts[offset + i] ?? 0) > 0) { hit = true; break }
    rows.push({ line: firstLine + k, text: trimmed, code, hit })
    offset += text.length + 1
  }

  /** @type {[string, RegExp][]} */
  const ANCHORS = [
    ['Zeitraum, Rechtsprotokoll', /^(export )?function computeSettlement\(/],
    ['Nutzung, Zimmer, Verteilbasis', /^const usageById = /],
    ['Mietverhältnisse, Leerstand, Personentage', /^const tenancies: /],
    ['Zähler', /^const readingsByMeter = /],
    ['Hinweise, negative Stände im Schlüssel', /^const warn = /],
    ['Vorauszahlungen, Heizmonate, Überschneidungen', /^const statements = new Map/],
    ['Positionen, Brennstoff, Vorrat', /^const items = /],
    ['Heizung: Regeln, eigene Heizkostenabrechnung', /^\/\/ ---------- Angaben je Heizperiode/],
    ['Prüfungen der Basis', /^const fullBasis = /],
    ['Positionsschleife', /^for \(const item of \[\.\.\.items, \.\.\.fuelSynthetic\]\)/],
    ['Hinweise nach der Schleife, Lieferungen', /^\/\/ ---------- Einheit des Gaszählers/],
    ['Heizung: CO₂, Kürzungen, hälftige Teilung', /^\/\/ ---------- CO₂ und Warmwasser je Heizanlage/],
    ['Hinweise der Heizung, Schätzung, Pflichtangaben', /^\/\/ ---------- Hinweise der eigenen Heizkostenabrechnung/],
    ['Zeitraum, eigene Heizperiode', /^\/\/ ---------- Zeitraum \(#208/],
    ['Nicht Abgerechnete, Mietkonto, Ergebnis', /^const notSettled/],
  ]
  const starts = ANCHORS.map(([name, pattern]) => {
    const row = rows.find((r) => pattern.test(r.text))
    if (!row) throw new Error(`Der Anker der Phase „${name}“ fehlt in calc.ts.`)
    return row.line
  })
  let [allCode, allMissed] = [0, 0]
  for (const [k, [name]] of ANCHORS.entries()) {
    const part = rows.filter((r) => r.line >= (starts[k] ?? 0) && r.line < (starts[k + 1] ?? Infinity))
    const code = part.filter((r) => r.code)
    const missed = code.filter((r) => !r.hit)
    allCode += code.length
    allMissed += missed.length
    console.log(`${String(starts[k]).padStart(6)}  ${name.padEnd(48)} ${String(code.length).padStart(5)} Zeilen, nicht erreicht ${String(missed.length).padStart(5)} (${((100 * missed.length) / Math.max(1, code.length)).toFixed(1)} %)`)
    if (!process.argv.includes('--zweige')) continue
    // Zusammenhängende nicht erreichte Stellen, die längsten zuerst.
    /** @type {{ line: number, text: string, size: number }[]} */
    const spans = []
    for (const r of part) {
      if (!r.code) continue
      const last = spans[spans.length - 1]
      if (r.hit) { spans.push({ line: -1, text: '', size: 0 }); continue }
      if (last && last.line >= 0) last.size++
      else spans.push({ line: r.line, text: r.text, size: 1 })
    }
    for (const s of spans.filter((x) => x.line >= 0).sort((a, b) => b.size - a.size).slice(0, 12)) console.log(`          ${s.line} (${s.size} Zeilen): ${s.text.slice(0, 110)}`)
  }
  console.log(`computeSettlement: ${allCode} Zeilen mit Code, nicht erreicht ${allMissed} (${((100 * allMissed) / allCode).toFixed(1)} %)`)
} finally {
  fs.rmSync(dir, { recursive: true, force: true })
}
