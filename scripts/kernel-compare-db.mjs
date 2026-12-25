// Den Vergleich alt gegen neu auf einem echten Bestand laufen lassen (#1339): eine SQLite-Datei von Mietfuchs durch
// einen festgehaltenen Stand des Rechenkerns (scripts/kernel-bundle.mjs) und durch den Quelltext von heute.
//
// **Die genannte Datei wird nur gelesen.** Das Skript kopiert sie (samt `-wal` und `-shm`, falls vorhanden) in einen
// Wegwerfordner, öffnet die Kopie (dabei holt sie die Migrationen von heute nach, wie nach einem Update) und löscht
// den Ordner am Ende. Es startet keinen Server und geht nicht ins Netz.
//
// **Der Bericht ist für einen Vermieter geschrieben**, nicht für einen Entwickler: was verglichen wurde, was gleich
// geblieben ist, was sich mit welchem Grund geändert hat (der Satz aus server/testing/kernelDifferences.ts), was sich
// nicht vergleichen lässt und was ohne bekannten Grund abweicht, mit dem, was dann zu tun ist. **Er nennt keine Namen**:
// Objekte heißen „Objekt 1“, „Objekt 2“ in der Reihenfolge des Bestands, Mietverhältnisse gar nicht, Texte nie.
// `--technisch` hängt je Abweichung den Pfad (Kennungen als `*`) und beide Werte an.
//
// Gerechnet wird der alte Stand mit dem Bestand, wie er gespeichert ist (so sah ihn 0.29.0), in einem eigenen Prozess
// mit Frist: An einem krumm geschriebenen Datum kann 0.29.0 hängen bleiben. Der Kern von heute liest den Bestand wie im
// Betrieb (`withReadableDays`).
//
// Aufruf vom Repo-Root:
//   node scripts/kernel-compare-db.mjs <Pfad zur mietfuchs.sqlite>            gegen Version 0.29.0, Tag: heute
//   node scripts/kernel-compare-db.mjs <Datei> --kernel basis --today 2026-12-31 --technisch
// Endet mit 1, wenn eine Abweichung ohne bekannten Grund bleibt.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { openDatabase, DB_FILE_NAME } from '../server/src/db/open.ts'
import { readStoredStock } from '../server/src/db/read.ts'
import { withReadableDays } from '../server/src/readableDays.ts'
import { asKernel, compareStock, currentOutputs, kindOf } from '../server/testing/kernelCompare.ts'
import { ALLOWED_DIFFERENCES } from '../server/testing/kernelDifferences.ts'
import { loadKernelBundle } from '../server/testing/kernelBundles.ts'
import { outputsInChild, unfinished } from '../server/testing/kernelRun.ts'
import { registerStraight } from '../server/testing/kernelStocks.ts'
import { localDay } from '../shared/today.ts'

const args = process.argv.slice(2)
const option = (/** @type {string} */ name) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : undefined
}
const source = args[0]
const which = option('--kernel') ?? '029'
const today = option('--today') ?? localDay(new Date())
const technical = args.includes('--technisch')
if (!source || source.startsWith('--') || (which !== '029' && which !== 'basis') || !/^\d{4}-\d{2}-\d{2}$/.test(today)) {
  console.error('Aufruf: node scripts/kernel-compare-db.mjs <mietfuchs.sqlite> [--kernel 029|basis] [--today JJJJ-MM-TT] [--technisch]')
  process.exit(2)
}
if (!fs.existsSync(source) || !fs.statSync(source).isFile()) {
  console.error(`Keine Datei: ${source}`)
  process.exit(2)
}
const name = which === '029' ? 'kern029' : 'kernBasis'
const oldName = which === '029' ? 'Version 0.29.0' : 'der Stand vor dem Umbau'

// Wie eine Art von Ergebnis für einen Vermieter heißt.
/** @type {Record<string, string>} */
const KIND_NAMES = {
  abrechnung: 'Betriebskostenabrechnung', rohwerte: 'Verteilung vor dem Runden', export: 'Export der Abrechnung', rechnung: 'Rechnung mit Umsatzsteuer', probelauf: 'Probelauf',
  verbrauch: 'Verbrauch je Zähler', 'verbrauch-wohnung': 'Verbrauch je Wohnung', 'co2-blatt': 'CO₂-Blatt', mietkonto: 'Mietkonto', auszug: 'Auszug des Mietkontos', steuer: 'Anlage V',
  'offene-posten': 'Offene Posten aus Abrechnungen', nachberechnung: 'Nachberechnung', 'abschluss-leser': 'abgeschlossene Abrechnung (gelesen)',
}
/** @type {string[]} */
let propertyIds = []
// „Anlage V 2026, Objekt 1“ aus dem Schlüssel einer Ausgabe, ohne Kennung und ohne Namen.
const placeOf = (/** @type {string} */ key) => {
  const parts = key.split('/')
  const object = propertyIds.indexOf(parts[1] ?? '')
  const heating = parts.some((p) => p.startsWith('anlage:'))
  const period = parts.find((p, i) => i > 1 && /^\d{4}(-\d{2})?$/.test(p))
  const kind = heating && parts[0] === 'abrechnung' ? 'Heizkostenabrechnung' : KIND_NAMES[parts[0] ?? ''] ?? parts[0]
  return `${kind}${period ? ` ${period.replace(/-01$/, '')}` : ''}${object >= 0 ? `, Objekt ${object + 1}` : ''}`
}
// Eine Kennung im Pfad (Objekt, Mietverhältnis, Anlage, Position) wird zu `*`; Zeitraum und Jahr bleiben.
const masked = (/** @type {string} */ pathText) => {
  const dot = pathText.search(/[.[{]/)
  const key = dot < 0 ? pathText : pathText.slice(0, dot)
  const inner = (dot < 0 ? '' : pathText.slice(dot)).replace(/@[^}]*\}/g, '@*}')
  return key.split('/').map((part, i) => (i === 0 || /^\d{4}(-\d{2})?$/.test(part) ? part : '*')).join('/') + inner
}
// Ein Wert, wie er ausgegeben wird: Zahlen und Wahrheitswerte selbst, alles andere nur als Art und Größe.
const shown = (/** @type {unknown} */ v) => {
  if (typeof v === 'number' || typeof v === 'boolean' || v === null) return String(v)
  if (v === undefined) return 'fehlt'
  if (typeof v === 'string') return /^\d{4}-\d{2}(-\d{2})?$/.test(v) ? v : `Text mit ${v.length} Zeichen`
  if (Array.isArray(v)) return `Liste mit ${v.length} Einträgen`
  return 'Angabe'
}
const list = (/** @type {Iterable<string>} */ places, max = 8) => {
  const all = [...new Set(places)].sort()
  return all.length <= max ? all.join('; ') : `${all.slice(0, max).join('; ')} und ${all.length - max} weitere`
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
    stock = await opened.read((db) => readStoredStock(db))
  } finally {
    opened.close()
  }
  propertyIds = (stock.properties ?? []).map((/** @type {{ id: string }} */ p) => p.id)
  // Trägt der Bestand krumm geschriebene Tage, ist das Maß für 0.29.0 der Bestand, wie der Kern von heute ihn liest.
  const readable = withReadableDays(structuredClone(stock))
  if (readable.notes.length > 0) registerStraight(stock, readable.source)
  const bundle = asKernel((await loadKernelBundle(name)).modules)
  const options = { asOf: today }
  const nowOutputs = currentOutputs(stock, options)
  const oldOutputs = outputsInChild(name, stock, today, {}, 120_000)
  const c = compareStock(bundle, name, stock, { ...options, nowOutputs, oldOutputs: oldOutputs ?? unfinished(nowOutputs) })

  const count = (/** @type {string} */ key) => (Array.isArray(stock[key]) ? stock[key].length : 0)
  const kinds = new Map()
  for (const key of c.filled) kinds.set(kindOf(key), (kinds.get(kindOf(key)) ?? 0) + 1)
  const changedKeys = new Set(c.differences.map((d) => d.at ?? d.path))
  const same = c.filled.filter((key) => !changedKeys.has(key)).length

  console.log(`Vergleich: ${oldName} gegen die Rechnung von heute, Stichtag ${today.slice(8)}.${today.slice(5, 7)}.${today.slice(0, 4)}`)
  console.log('')
  console.log('Was verglichen wurde')
  console.log(`  Ihr Bestand: ${count('properties')} Objekte, ${count('units')} Einheiten, ${count('tenancies')} Mietverhältnisse, ${count('costItems')} Kostenpositionen, ${count('payments')} Zahlungen, ${count('readings')} Ablesungen, ${count('closedSettlements') + count('closedHeatingSettlements')} abgeschlossene Abrechnungen.`)
  console.log(`  Daraus hat Mietfuchs ${c.filled.length} Ergebnisse zweimal gerechnet, einmal wie ${oldName} und einmal wie heute, und jede Zahl darin verglichen:`)
  console.log(`  ${[...kinds].map(([k, n]) => `${n} × ${KIND_NAMES[k] ?? k}`).join(', ')}.`)
  console.log('  Abgeschlossene Abrechnungen selbst werden nicht neu gerechnet; sie bleiben, wie sie zugestellt wurden.')
  if (oldOutputs === null) console.log(`  Achtung: ${oldName} ist an diesem Bestand nicht fertig geworden (hängen geblieben oder abgebrochen). Verglichen ist deshalb nur, ob die Rechnung von heute zum richtig gelesenen Bestand passt.`)
  if (readable.notes.length > 0) console.log(`  In Ihrem Bestand stehen ${readable.notes.length} Tage oder Monate in einer Schreibweise, die ${oldName} nicht las (etwa 2025-7 statt 2025-07). Die Abrechnung nennt die Stellen.`)
  console.log('')
  console.log(`1. Gleich geblieben: ${same} von ${c.filled.length} Ergebnissen. Dort stimmt jede Zahl überein.`)
  console.log('')
  const explained = ALLOWED_DIFFERENCES.filter((a) => a.kernel === name && (c.used.get(a.id) ?? 0) > 0)
  console.log(`2. Geändert, mit bekanntem Grund: ${c.differences.length - c.unexplained.length} Stellen${explained.length === 0 ? '. Nichts.' : ':'}`)
  for (const a of explained) {
    const places = c.differences.filter((d) => !c.unexplained.includes(d) && a.path.test(d.path) && a.kinds.includes(/** @type {any} */ (kindOf(d.path)))).map((d) => placeOf(d.at ?? d.path))
    console.log(`  - ${a.sentence}`)
    console.log(`    Betrifft ${c.used.get(a.id)} Stellen: ${list(places)}.`)
  }
  console.log('')
  const missing = [...new Set(c.notComparable.map((key) => KIND_NAMES[kindOf(key)] ?? kindOf(key)))]
  const refusedKinds = [...new Set(c.refused.map((key) => KIND_NAMES[kindOf(key)] ?? kindOf(key)))]
  console.log(`3. Nicht vergleichbar: ${c.notComparable.length + c.refused.length} Ergebnisse${c.notComparable.length + c.refused.length === 0 ? '. Nichts.' : ':'}`)
  if (c.notComparable.length > 0) console.log(`  - ${c.notComparable.length} × kannte ${oldName} noch nicht (${missing.join(', ')}). Hier gibt es nichts zu vergleichen.`)
  if (c.refused.length > 0) console.log(`  - ${c.refused.length} × lehnen beide Rechnungen mit derselben Meldung ab (${refusedKinds.join(', ')}). Das ist gleich geblieben, trägt aber keine Zahl; bei „Rechnung mit Umsatzsteuer“ heißt es nur, dass der Mieter keine Umsatzsteuer zahlt.`)
  console.log('')
  console.log(`4. Geändert, ohne bekannten Grund: ${c.unexplained.length} Stellen${c.unexplained.length === 0 ? '. Nichts: Jede Abweichung ist erklärt.' : ':'}`)
  if (c.unexplained.length > 0) {
    console.log(`  Betrifft: ${list(c.unexplained.map((d) => placeOf(d.at ?? d.path)), 12)}.`)
    console.log('  Was jetzt zu tun ist:')
    console.log('  - Schließen Sie die genannten Abrechnungen noch nicht ab und geben Sie die genannte Anlage V noch nicht ab.')
    console.log('  - Vergleichen Sie die genannten Ergebnisse mit dem, was Sie zuletzt gedruckt oder zugestellt haben.')
    console.log('  - Melden Sie die Abweichung an Mietfuchs und fügen Sie diesen Bericht bei. Er enthält keine Namen und keine Texte aus Ihrem Bestand;')
    console.log('    mit der Angabe --technisch nennt er zusätzlich die genaue Stelle und beide Werte.')
  }
  if (technical && c.differences.length > 0) {
    console.log('')
    console.log('Technisch: jede Abweichung mit Stelle, altem und neuem Wert (Kennungen als *)')
    for (const d of c.differences.slice(0, 200)) console.log(`  ${c.unexplained.includes(d) ? 'ohne Grund' : 'erklärt   '} ${masked(d.path)}: ${shown(d.old)} -> ${shown(d.now)}`)
    if (c.differences.length > 200) console.log(`  … und ${c.differences.length - 200} weitere`)
  }
  failed = c.unexplained.length > 0
} finally {
  fs.rmSync(dir, { recursive: true, force: true })
}
process.exit(failed ? 1 : 0)
