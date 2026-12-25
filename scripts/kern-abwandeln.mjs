// Der lange Lauf der abgewandelten Aufrufe (#1340, server/testing/kernelFuzz.ts): nach jedem Schritt des Umbaus von Hand.
// Jeder mitgeschriebene Aufruf des Rechenkerns wird mit festem Startwert abgewandelt und auf dem Kern von heute und auf
// dem festgehaltenen Stand kernBasis gerechnet; gemeldet wird jede Abweichung in Ergebnis oder Fehlermeldung.
//
//   node scripts/kern-abwandeln.mjs --seed 1 --minuten 10            vergleichen, so lange wie angegeben
//   node scripts/kern-abwandeln.mjs --seed 1 --anzahl 5000           vergleichen, so viele Abwandlungen
//   node scripts/kern-abwandeln.mjs --seed 1 --minuten 10 --abdeckung --festhalten
//        unter der Messung der Abdeckung (rund zehnmal langsamer); was Neues erreicht, kommt nach
//        server/test/fixtures/kern/abwandlungen.jsonl.gz und läuft danach in der CI mit
//   … --teil 2/4    für mehrere Läufe nebeneinander: derselbe Startwert, ein anderer Abschnitt
//   … --nur '^(fuel|heating)\.ts:'   nur Aufrufe abwandeln, deren modul:funktion passt
//   … --abdeckung --nach <datei>    die Funde in diese Datei statt in die eingecheckte (für Läufe nebeneinander), danach
//   node scripts/kern-abwandeln.mjs --zusammen <datei> <datei> …    nimmt aus ihnen auf, was über alles Bisherige hinausreicht
//
// Beendet sich mit 1, wenn eine Abweichung auftritt. Dieselben Angaben ergeben denselben Lauf.
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

process.removeAllListeners('warning')
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const arg = (/** @type {string} */ name) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : undefined }
const [part, parts] = (arg('--teil') ?? '1/1').split('/').map(Number)
const seed = Number(arg('--seed') ?? '1') * (parts ?? 1) + ((part ?? 1) - 1)
const minutes = arg('--minuten')
const count = arg('--anzahl')
const { fuzzKernel, mergeKept } = await import(pathToFileURL(path.join(root, 'server', 'testing', 'kernelFuzz.ts')).href)
if (process.argv.includes('--zusammen')) {
  const merged = await mergeKept(process.argv.slice(process.argv.indexOf('--zusammen') + 1).map((file) => path.resolve(file)))
  console.log(`${merged.candidates} Kandidaten, ${merged.kept} aufgenommen`)
  process.exit(0)
}
const out = arg('--nach')
const only = arg('--nur')
const started = Date.now()
const result = await fuzzKernel({
  seed, ...(count !== undefined ? { count: Number(count) } : {}), ...(minutes !== undefined ? { seconds: Number(minutes) * 60 } : count === undefined ? { seconds: 60 } : {}),
  guided: process.argv.includes('--abdeckung'), save: process.argv.includes('--festhalten'), ...(out !== undefined ? { out: path.resolve(out) } : {}), ...(only !== undefined ? { only: new RegExp(only) } : {}),
})
const show = (/** @type {any} */ f) => `  ${f.plain ? '[nur Werte geändert] ' : ''}${f.id}, ${f.fn}\n    geändert: ${f.changes.join('; ')}\n    ${f.detail}`
console.log(`${result.runs} Abwandlungen in ${Math.round((Date.now() - started) / 1000)} s, ${result.compared} mit kernBasis verglichen (${result.refusedBoth} von beiden abgelehnt)${process.argv.includes('--abdeckung') ? `, ${result.kept} erreichen Neues` : ''}`)
if (result.crashes.length > 0) console.log(`Abstürze des heutigen Kerns (Laufzeitfehler statt eines Satzes), je Meldung einmal: ${result.crashes.length}\n${result.crashes.map(show).join('\n')}`)
if (result.notFinite.length > 0) console.log(`Ergebnisse mit NaN oder unendlich: ${result.notFinite.length}\n${result.notFinite.map(show).join('\n')}`)
if (result.differences.length > 0) { console.log(`ABWEICHUNGEN gegen kernBasis: ${result.differences.length}\n${result.differences.map(show).join('\n')}`); process.exit(1) }
console.log('Keine Abweichung gegen kernBasis.')
