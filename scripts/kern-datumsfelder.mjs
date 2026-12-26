// Feldversuch zu krummen Tagen (#1340, #1343, server/testing/dayFieldProbe.ts): setzt an jedem Datumsfeld der Bestände
// einen fehlenden, einen leeren und einen krummen Wert ein („2025-03“ statt eines Tages), dazu den 30.02. und den 31.04. und rechnet den Bestand auf
// dem festgehaltenen Stand kernBasis und auf dem Kern von heute, über den Weg des Betriebs. Vor jedem Umbauschritt und
// danach laufen lassen: Jede Abweichung heißt, dass der Umbau etwas ändert, das ein Bestand erreichen kann (der eine
// rechnet, wo der andere ablehnt, oder der Satz der Ablehnung ist ein anderer).
//
//   node scripts/kern-datumsfelder.mjs                 alles, rund fünfzehn Minuten
//   for i in 1 2 3; do node scripts/kern-datumsfelder.mjs --teil $i/3 & done; wait
//   node scripts/kern-datumsfelder.mjs --felder         nur die Liste: welche Datumsfelder des Modells (laut
//                                                       server/src/readableDays.ts) in keinem Bestand vorkommen
// Beendet sich mit 1, wenn es eine Abweichung gibt.
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

process.removeAllListeners('warning')
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const { dayFieldPaths, daySites, probeCases, probeDayFields } = await import(pathToFileURL(path.join(root, 'server', 'testing', 'dayFieldProbe.ts')).href)
const arg = (/** @type {string} */ name) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : undefined }
const [part, parts] = (arg('--teil') ?? '1/1').split('/').map(Number)

// Die Sammlungen, die irgendein Bestand trägt, dazu die des Modells, die readableDays.ts kennt.
const cases = probeCases()
const collections = [...new Set([...cases.flatMap((/** @type {any} */ c) => Object.keys(c.stock)), 'properties', 'units', 'tenancies', 'costItems', 'meters', 'readings', 'payments', 'claimPayments', 'closedSettlements', 'heatingPlants', 'fuelDeliveries', 'fuelStocks', 'co2Refunds', 'equipment', 'maintenanceRecords', 'deposits', 'loans', 'rentIncreases', 'documents'])]
const known = dayFieldPaths(collections)
const present = new Set(cases.flatMap((/** @type {any} */ c) => daySites(c.stock, Infinity).map((/** @type {any} */ s) => s.path)))
const absent = known.filter((/** @type {string} */ p) => !present.has(p))
console.log(`${known.length} Datumsfelder laut readableDays.ts, davon in keinem der ${cases.length} Bestände: ${absent.length}${absent.length > 0 ? `\n  ${absent.join('\n  ')}` : ''}`)
if (process.argv.includes('--felder')) process.exit(0)

const result = await probeDayFields(part, parts, (/** @type {string} */ text) => console.log(`Teil ${part}/${parts}: ${text}`))
for (const f of result.findings) console.log(`ABWEICHUNG ${f.label}: ${f.path} (${f.value}) ${f.variant}, ${f.differences} Stellen, erste ${f.at}\n    alt ${f.old}\n    neu ${f.now}`)
console.log(`Teil ${part}/${parts}: ${result.variants} Varianten an ${result.paths.length} Feldern, ${result.findings.length} Abweichungen`)
process.exit(result.findings.length > 0 ? 1 : 0)
