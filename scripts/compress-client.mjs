// Legt neben jede Datei in client/dist/assets eine vorkomprimierte `.gz` (#1163, server/src/clientGzip.ts). Letzter Schritt von
// `npm run build` im Client, damit sie auf jedem Weg dabei ist: npm, Docker, Programmdatei und Programmfenster.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { compressAssets } from '../server/src/clientGzip.ts'

const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'client', 'dist')
const { files, before, after } = compressAssets(dist)
if (files === 0) throw new Error(`Nichts zu komprimieren in ${path.join(dist, 'assets')}. Hat sich der Aufbau des Builds geändert?`)
const mb = (/** @type {number} */ bytes) => (bytes / 1e6).toFixed(1).replace('.', ',')
console.log(`✓ ${files} Programmteile vorkomprimiert: ${mb(before)} MB → ${mb(after)} MB`)
