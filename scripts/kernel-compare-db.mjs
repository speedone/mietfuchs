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
// Endet mit 1, wenn eine Abweichung ohne bekannten Grund bleibt, und mit 2, wenn die Datei kein Bestand von Mietfuchs ist.
import fs from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import os from 'node:os'
import path from 'node:path'
import { openDatabase, DB_FILE_NAME } from '../server/src/db/open.ts'
import { readStoredStock } from '../server/src/db/read.ts'
import { withReadableDays } from '../server/src/readableDays.ts'
import { asKernel, compareStock, currentOutputs, kindOf } from '../server/testing/kernelCompare.ts'
import { ALLOWED_DIFFERENCES } from '../server/testing/kernelDifferences.ts'
import { loadKernelBundle } from '../server/testing/kernelBundles.ts'
import { outputsInChild, unfinished } from '../server/testing/kernelRun.ts'
import { hangs029, registerStraight } from '../server/testing/kernelStocks.ts'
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
// Was keine Datenbank von Mietfuchs ist, bekommt einen Satz und keinen Programmfehler.
const refuse = (/** @type {string} */ sentence) => {
  console.error(sentence)
  process.exit(2)
}
if (!fs.existsSync(source)) refuse('Diese Datei gibt es nicht. Geben Sie den Pfad zu Ihrer Datei mietfuchs.sqlite an (sie liegt im Datenordner von Mietfuchs).')
if (!fs.statSync(source).isFile()) refuse('Das ist ein Ordner und keine Datei. Geben Sie die Datei mietfuchs.sqlite darin an.')
if (fs.statSync(source).size === 0) refuse('Diese Datei ist leer. Geben Sie Ihre Datei mietfuchs.sqlite aus dem Datenordner von Mietfuchs an.')
{
  const head = Buffer.alloc(16)
  const handle = fs.openSync(source, 'r')
  try { fs.readSync(handle, head, 0, 16, 0) } finally { fs.closeSync(handle) }
  if (head.toString('latin1') !== 'SQLite format 3\u0000') refuse('Diese Datei ist keine Datenbank von Mietfuchs. Geben Sie Ihre Datei mietfuchs.sqlite aus dem Datenordner von Mietfuchs an.')
}
const name = which === '029' ? 'kern029' : 'kernBasis'
const oldName = which === '029' ? 'Version 0.29.0' : 'der Stand vor dem Umbau'

// Wie eine Art von Ergebnis für einen Vermieter heißt.
/** @type {Record<string, string>} */
const KIND_NAMES = {
  abrechnung: 'Betriebskostenabrechnung', rohwerte: 'Anteile der Mieter, auf Bruchteile eines Cents genau', export: 'Export der Abrechnung', rechnung: 'Rechnung mit Umsatzsteuer',
  probelauf: 'Nachzahlungen und Guthaben in der Vorschau', verbrauch: 'Verbrauch je Zähler', 'verbrauch-wohnung': 'Verbrauch je Wohnung', 'co2-blatt': 'CO₂-Blatt', mietkonto: 'Mietkonto',
  auszug: 'Auszug des Mietkontos', steuer: 'Anlage V', 'offene-posten': 'Offene Posten aus Abrechnungen', nachberechnung: 'Nachberechnung',
  'abschluss-leser': 'Angaben aus einer abgeschlossenen Abrechnung',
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

// Nur für den Test dieses Skripts (server/test/kernel-compare-db.test.ts): MIETFUCHS_VERGLEICH_PROBE=1 zählt zu jedem
// Cent-Betrag der Rechnung von heute einen Cent dazu, ändert jeden Text (auch Namen, Anschriften, Kontodaten) und kürzt
// Listen. So entsteht an sehr vielen Stellen eine Abweichung ohne Grund, und der Test sieht, was der Bericht dann nennt.
const PROBE = process.env.MIETFUCHS_VERGLEICH_PROBE === '1'
const shifted = (/** @type {any} */ value) => {
  let lists = 0
  const walk = (/** @type {any} */ v) => {
    if (Array.isArray(v)) {
      v.forEach((x, i) => { if (typeof x === 'string') v[i] = `${x} ~`; else walk(x) })
      // Jede zweite Liste verliert ihren letzten Eintrag: So entstehen auch Stellen, an denen etwas fehlt oder dazukommt.
      if (v.length > 1 && lists++ % 2 === 0) v.pop()
    } else if (v !== null && typeof v === 'object' && !(v instanceof Map) && !(v instanceof Set)) {
      for (const [key, x] of Object.entries(v)) {
        if (typeof x === 'number' && /Cents$/.test(key)) v[key] = x + 1
        else if (typeof x === 'string') v[key] = `${x} ~`
        else walk(x)
      }
    }
  }
  walk(value)
  return value
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-kernvergleich-'))
let failed = false
try {
  fs.copyFileSync(source, path.join(dir, DB_FILE_NAME))
  for (const suffix of ['-wal', '-shm']) if (fs.existsSync(source + suffix)) fs.copyFileSync(source + suffix, path.join(dir, DB_FILE_NAME + suffix))
  // Eine SQLite-Datei, die kein Bestand von Mietfuchs ist, würde beim Öffnen zu einem leeren Bestand gemacht.
  {
    const probe = new DatabaseSync(path.join(dir, DB_FILE_NAME), { readOnly: true })
    let tables = 0
    try {
      tables = probe.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type = 'table' AND name IN ('properties', 'tenancies', 'cost_items')").get()?.n === 3 ? 3 : 0
    } catch {
      tables = 0
    } finally {
      probe.close()
    }
    if (tables !== 3) {
      fs.rmSync(dir, { recursive: true, force: true })
      refuse('Diese Datei ist keine Datenbank von Mietfuchs. Geben Sie Ihre Datei mietfuchs.sqlite aus dem Datenordner von Mietfuchs an.')
    }
  }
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
  const nowOutputs = PROBE ? shifted(currentOutputs(stock, options)) : currentOutputs(stock, options)
  // Wo 0.29.0 bekanntlich nicht fertig wird (`hangs029`), läuft es gar nicht erst; sonst mit Frist.
  const oldOutputs = name === 'kern029' && hangs029(stock) ? null : outputsInChild(name, stock, today, {}, 60_000)
  const c = compareStock(bundle, name, stock, { ...options, nowOutputs, oldOutputs: oldOutputs ?? unfinished(nowOutputs) })
  // Bei krumm geschriebenen Tagen ist oben jede Abweichung erklärt, wenn heute dasselbe herauskommt wie am richtig gelesenen
  // Bestand. Ob dessen Beträge stimmen, zeigt erst Version 0.29.0 an ihm; was dort abweicht, zählt mit.
  if (name === 'kern029' && readable.notes.length > 0) {
    const straight = outputsInChild(name, readable.source, today, {}, 60_000)
    const straightNow = PROBE ? shifted(currentOutputs(readable.source, options)) : currentOutputs(readable.source, options)
    const s = compareStock(bundle, name, readable.source, { ...options, nowOutputs: straightNow, oldOutputs: straight ?? unfinished(straightNow) })
    const known = new Set(c.unexplained.map((d) => d.path))
    const more = s.unexplained.filter((d) => !known.has(d.path))
    const paths = new Set(more.map((d) => d.path))
    c.differences = [...c.differences.filter((d) => !paths.has(d.path)), ...more]
    c.unexplained.push(...more)
  }
  const unexplained = new Set(c.unexplained)

  const count = (/** @type {string} */ key) => (Array.isArray(stock[key]) ? stock[key].length : 0)
  // Gezählt wird in Ergebnissen, und jedes steht in genau einer Zeile des Berichts: nicht vergleichbar, ohne bekannten
  // Grund geändert, mit bekanntem Grund geändert oder gleich geblieben.
  const apart = new Set([...c.notComparable, ...c.refused])
  const compared = c.outputs.filter((key) => !apart.has(key))
  const withoutReason = new Set(c.unexplained.map((d) => d.at ?? d.path))
  const withReason = new Set(c.differences.filter((d) => !unexplained.has(d)).map((d) => d.at ?? d.path).filter((key) => !withoutReason.has(key)))
  const same = compared.filter((key) => !withoutReason.has(key) && !withReason.has(key)).length
  const kinds = new Map()
  for (const key of compared) kinds.set(kindOf(key), (kinds.get(kindOf(key)) ?? 0) + 1)

  console.log(`Vergleich: ${oldName} gegen die Rechnung von heute, Stichtag ${today.slice(8)}.${today.slice(5, 7)}.${today.slice(0, 4)}`)
  if (PROBE) console.log('Achtung, Probe aktiv (MIETFUCHS_VERGLEICH_PROBE): Die Abweichungen unten sind absichtlich erzeugt und sagen nichts über Ihren Bestand.')
  console.log('')
  console.log('Was verglichen wurde')
  console.log(`  Ihr Bestand: ${count('properties')} Objekte, ${count('units')} Einheiten, ${count('tenancies')} Mietverhältnisse, ${count('costItems')} Kostenpositionen, ${count('payments')} Zahlungen, ${count('readings')} Ablesungen, ${count('closedSettlements') + count('closedHeatingSettlements')} abgeschlossene Abrechnungen.`)
  console.log(`  Daraus hat Mietfuchs ${compared.length} Ergebnisse zweimal gerechnet, einmal wie ${oldName} und einmal wie heute, und jede Zahl darin verglichen:`)
  console.log(`  ${[...kinds].map(([k, n]) => `${n} × ${KIND_NAMES[k] ?? 'Sonstiges'}`).join(', ')}.`)
  console.log('  Abgeschlossene Abrechnungen selbst werden nicht neu gerechnet; sie bleiben, wie sie zugestellt wurden. Verglichen wird nur, was Mietfuchs für spätere Jahre, die Steuer und das Mietkonto aus ihnen liest.')
  if (oldOutputs === null) console.log(`  Achtung: ${oldName} ist an diesem Bestand nicht fertig geworden (hängen geblieben oder abgebrochen). ${readable.notes.length > 0 ? 'Verglichen ist deshalb, ob die Rechnung von heute zum richtig gelesenen Bestand passt und ob sie dort zu dieser Version passt.' : 'Verglichen ist deshalb nichts von ihr.'}`)
  if (readable.notes.length > 0) console.log(`  In Ihrem Bestand stehen ${readable.notes.length} Tage oder Monate in einer Schreibweise, die ${oldName} nicht las (etwa 2025-7 statt 2025-07). Die Abrechnung nennt die Stellen.`)
  console.log('')
  console.log(`1. Gleich geblieben: ${same} von ${compared.length} Ergebnissen. Dort stimmt jede Zahl überein.`)
  console.log('')
  const explained = ALLOWED_DIFFERENCES.filter((a) => a.kernel === name && (c.used.get(a.id) ?? 0) > 0)
  console.log(`2. Geändert, mit bekanntem Grund: ${c.differences.length - c.unexplained.length} Stellen in ${withReason.size} Ergebnissen${explained.length === 0 ? '. Nichts.' : ':'}`)
  for (const a of explained) {
    const places = c.differences.filter((d) => !unexplained.has(d) && a.path.test(d.path) && a.kinds.includes(/** @type {any} */ (kindOf(d.path)))).map((d) => placeOf(d.at ?? d.path))
    console.log(`  - ${a.sentence}`)
    console.log(`    Betrifft ${c.used.get(a.id)} Stellen: ${list(places)}.`)
  }
  console.log('')
  console.log(`3. Geändert, ohne bekannten Grund: ${c.unexplained.length} Stellen in ${withoutReason.size} Ergebnissen${c.unexplained.length === 0 ? '. Nichts: Jede Abweichung ist erklärt.' : ':'}`)
  if (c.unexplained.length > 0) {
    console.log(`  Betrifft: ${list(c.unexplained.map((d) => placeOf(d.at ?? d.path)), 12)}.`)
    console.log('  Was jetzt zu tun ist:')
    console.log('  - Schließen Sie die genannten Abrechnungen noch nicht ab und geben Sie die genannte Anlage V noch nicht ab.')
    console.log('  - Vergleichen Sie die genannten Ergebnisse mit dem, was Sie zuletzt gedruckt oder zugestellt haben.')
    console.log('  - Melden Sie die Abweichung an Mietfuchs und fügen Sie diesen Bericht bei. Er enthält keine Namen und keine Texte aus Ihrem Bestand;')
    console.log('    mit der Angabe --technisch nennt er zusätzlich die genaue Stelle und beide Werte.')
  }
  console.log('')
  const missing = [...new Set(c.notComparable.map((key) => KIND_NAMES[kindOf(key)] ?? 'Sonstiges'))]
  const refusedKinds = [...new Set(c.refused.map((key) => KIND_NAMES[kindOf(key)] ?? 'Sonstiges'))]
  console.log(`Nicht verglichen: ${apart.size} weitere Ergebnisse${apart.size === 0 ? '. Nichts.' : ':'}`)
  if (c.notComparable.length > 0) console.log(`  - ${c.notComparable.length} × kannte ${oldName} noch nicht (${missing.join(', ')}). Hier gibt es nichts zu vergleichen.`)
  if (c.refused.length > 0) console.log(`  - ${c.refused.length} × lehnen beide Rechnungen mit derselben Meldung ab (${refusedKinds.join(', ')}). Das ist gleich geblieben, trägt aber keine Zahl; bei „Rechnung mit Umsatzsteuer“ heißt es nur, dass der Mieter keine Umsatzsteuer zahlt.`)
  if (technical && c.differences.length > 0) {
    console.log('')
    console.log('Technisch: jede Abweichung mit Stelle, altem und neuem Wert (Kennungen als *)')
    // Gekürzt wird nur die Anzeige, und was ohne Grund ist, steht vorn.
    for (const d of [...c.unexplained, ...c.differences.filter((x) => !unexplained.has(x))].slice(0, 200)) console.log(`  ${unexplained.has(d) ? 'ohne Grund' : 'erklärt   '} ${masked(d.path)}: ${shown(d.old)} -> ${shown(d.now)}`)
    if (c.differences.length > 200) console.log(`  … und ${c.differences.length - 200} weitere`)
  }
  failed = c.unexplained.length > 0
} catch (e) {
  // Kein Programmfehler mit Stapel und Wegwerfordner, und keine Meldung, die etwas aus dem Bestand zitieren könnte: nur,
  // welche Art von Fehler es war. Mit --technisch dazu die Meldung ohne alles in Anführungszeichen und ohne Pfade.
  const kind = e instanceof Error ? e.constructor.name : 'Fehler'
  const text = (e instanceof Error ? e.message : String(e)).replace(/„[^“]*“|"[^"]*"|'[^']*'/g, '…').replace(/(?:[A-Za-z]:)?[\\/][^\s:]+/g, '…').split('\n')[0]?.slice(0, 200) ?? ''
  console.error(`Der Vergleich ließ sich an dieser Datei nicht rechnen (${kind}). Ist es Ihre Datei mietfuchs.sqlite, und lässt sie sich mit Mietfuchs öffnen?${technical ? ` Meldung: ${text}` : ' Mit --technisch nennt das Skript die Meldung.'}`)
  fs.rmSync(dir, { recursive: true, force: true })
  process.exit(2)
} finally {
  fs.rmSync(dir, { recursive: true, force: true })
}
process.exit(failed ? 1 : 0)
