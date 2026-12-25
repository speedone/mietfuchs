// Den Vergleich alt gegen neu auf einem echten Bestand laufen lassen (#1339): eine SQLite-Datei von Mietfuchs durch
// einen festgehaltenen Stand des Rechenkerns (scripts/kernel-bundle.mjs) und durch den Quelltext von heute.
//
// **Die genannte Datei wird nur gelesen.** Das Skript kopiert sie (samt `-wal` und `-shm`, falls vorhanden) in einen
// Wegwerfordner, öffnet die Kopie (dabei holt sie die Migrationen von heute nach, wie nach einem Update) und löscht
// den Ordner am Ende. Es startet keinen Server und geht nicht ins Netz.
//
// **Ausgegeben werden nur Zahlen**: wie viel verglichen wurde, je Eintrag der Liste gewollter Abweichungen die Zahl
// der gedeckten Stellen, und jede unerklärte Abweichung mit Pfad und beiden Werten. Kennungen in den Pfaden sind durch
// `*` ersetzt, Texte durch ihre Länge; kein Name eines Mieters, Objekts oder Dienstleisters verlässt das Skript.
//
// Aufruf vom Repo-Root:
//   node scripts/kernel-compare-db.mjs <Pfad zur mietfuchs.sqlite>            gegen kern029, Tag: heute
//   node scripts/kernel-compare-db.mjs <Datei> --kernel basis --today 2026-12-31
// Endet mit 1, wenn eine Abweichung unerklärt bleibt.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { openDatabase, DB_FILE_NAME } from '../server/src/db/open.ts'
import { readStock } from '../server/src/db/read.ts'
import { asKernel, compareStock, kindOf } from '../server/testing/kernelCompare.ts'
import { loadKernelBundle } from '../server/testing/kernelBundles.ts'
import { ALLOWED_DIFFERENCES } from '../server/testing/kernelDifferences.ts'
import { localDay } from '../shared/today.ts'

const args = process.argv.slice(2)
const option = (/** @type {string} */ name) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : undefined
}
const source = args[0]
const which = option('--kernel') ?? '029'
const today = option('--today') ?? localDay(new Date())
if (!source || source.startsWith('--') || (which !== '029' && which !== 'basis') || !/^\d{4}-\d{2}-\d{2}$/.test(today)) {
  console.error('Aufruf: node scripts/kernel-compare-db.mjs <mietfuchs.sqlite> [--kernel 029|basis] [--today JJJJ-MM-TT]')
  process.exit(2)
}
if (!fs.existsSync(source) || !fs.statSync(source).isFile()) {
  console.error(`Keine Datei: ${source}`)
  process.exit(2)
}
const name = which === '029' ? 'kern029' : 'kernBasis'
const bundle = (await loadKernelBundle(name)).modules

// Eine Kennung im Pfad (Objekt, Mietverhältnis, Anlage) wird zu `*`; Zeitraum und Jahr bleiben.
const masked = (/** @type {string} */ pathText) => {
  const dot = pathText.search(/[.[]/)
  const key = dot < 0 ? pathText : pathText.slice(0, dot)
  const inner = dot < 0 ? '' : pathText.slice(dot)
  return key.split('/').map((part, i) => (i === 0 || /^\d{4}(-\d{2})?$/.test(part) ? part : '*')).join('/') + inner
}
// Ein Wert, wie er ausgegeben wird: Zahlen und Wahrheitswerte selbst, alles andere nur als Art und Größe.
const shown = (/** @type {unknown} */ v) => {
  if (typeof v === 'number' || typeof v === 'boolean' || v === null || v === undefined) return String(v)
  if (typeof v === 'string') return /^\d{4}-\d{2}(-\d{2})?$/.test(v) ? v : `Text(${v.length})`
  if (Array.isArray(v)) return `Liste(${v.length})`
  return 'Objekt'
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-kernvergleich-'))
let failed = false
try {
  fs.copyFileSync(source, path.join(dir, DB_FILE_NAME))
  for (const suffix of ['-wal', '-shm']) if (fs.existsSync(source + suffix)) fs.copyFileSync(source + suffix, path.join(dir, DB_FILE_NAME + suffix))
  const opened = await openDatabase({ dataDir: dir })
  /** @type {any} */
  let stock
  try {
    stock = await opened.read((db) => readStock(db))
  } finally {
    opened.close()
  }
  const count = (/** @type {string} */ key) => (Array.isArray(stock[key]) ? stock[key].length : 0)
  console.log(`Bestand: ${count('properties')} Objekte, ${count('units')} Einheiten, ${count('tenancies')} Mietverhältnisse, ${count('costItems')} Kostenpositionen, ${count('payments')} Zahlungen, ${count('readings')} Ablesungen, ${count('closedSettlements')} + ${count('closedHeatingSettlements')} Abschlüsse; ${opened.migrations} Migrationen an der Kopie nachgeholt`)
  const started = Date.now()
  const c = compareStock(asKernel(bundle), name, stock, { asOf: today })
  const kinds = new Map()
  for (const key of c.outputs) kinds.set(kindOf(key), (kinds.get(kindOf(key)) ?? 0) + 1)
  console.log(`Verglichen: ${name} gegen den Kern von heute, Tag ${today}, ${c.outputs.length} Ausgaben in ${((Date.now() - started) / 1000).toFixed(1)} s`)
  console.log(`  je Art: ${[...kinds].map(([k, n]) => `${k} ${n}`).join(', ')}`)
  const kindsMissing = [...new Set(c.notComparable.map(kindOf))]
  console.log(`  nicht vergleichbar (im Stand nicht vorhanden): ${c.notComparable.length}${kindsMissing.length ? ` (${kindsMissing.join(', ')})` : ''}`)
  const kindsRefused = [...new Set(c.refused.map(kindOf))]
  console.log(`  von beiden Seiten mit derselben Meldung abgelehnt (gleich, aber ohne Zahl): ${c.refused.length}${kindsRefused.length ? ` (${kindsRefused.join(', ')})` : ''}; mit Inhalt verglichen: ${c.filled.length}`)
  console.log(`Abweichungen: ${c.differences.length}, davon gewollt ${c.differences.length - c.unexplained.length}, unerklärt ${c.unexplained.length}`)
  for (const a of ALLOWED_DIFFERENCES.filter((x) => x.kernel === name)) console.log(`  #${a.issue} ${a.id}: ${c.used.get(a.id) ?? 0}`)
  for (const d of c.unexplained.slice(0, 60)) console.log(`  unerklärt ${masked(d.path)}: ${shown(d.old)} -> ${shown(d.now)}`)
  if (c.unexplained.length > 60) console.log(`  … und ${c.unexplained.length - 60} weitere`)
  failed = c.unexplained.length > 0
} finally {
  fs.rmSync(dir, { recursive: true, force: true })
}
process.exit(failed ? 1 : 0)
