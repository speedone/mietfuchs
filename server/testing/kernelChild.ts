// Ein Stand des Rechenkerns in einem eigenen Prozess (#1339): für Bestände, an denen ein alter Stand hängen bleiben kann.
// 0.29.0 läuft an einem krumm geschriebenen Monat („2025-7“, „07.2025“) in eine Schleife ohne Ende, bis der Speicher voll
// ist; im Prozess des Tests risse das den ganzen Lauf mit. Hier bekommt der Stand eine Frist und eine Grenze für den
// Speicher, und wer ihn ruft (`outputsInChild` in kernelRun.ts), erfährt, ob er fertig wurde.
//
// Als Programm gestartet: liest `{ kernel, stock, asOf, options }` als JSON von der Standardeingabe und schreibt die
// Ausgaben (`outputsOf`) in der Form von v8 auf die Standardausgabe. Funktionen in den Ausgaben fallen weg.
import { serialize } from 'node:v8'
import { fileURLToPath } from 'node:url'
import { asKernel, outputsOf, type CompareStock, type OutputOptions } from './kernelCompare.ts'
import { loadKernelBundle, type BundleName } from './kernelBundles.ts'

// Was die Übertragung trägt (`serialize` von v8): Zahlen bitgleich samt NaN und -0, `undefined`, Map, Set und Datum.
// Nur Funktionen nicht; sie sind keine Ausgabe und fallen vorher weg. Gegenstände kommen als Kopien an: Wer eine Marke
// erkennen will (`$nichtVergleichbar`, `$fehler`), erkennt sie am Schlüssel.
export function withoutFunctions(value: unknown): unknown {
  if (typeof value === 'function') return undefined
  if (value instanceof Date) return value
  if (value instanceof Map) return new Map([...value].map(([k, v]) => [k, withoutFunctions(v)]))
  if (value instanceof Set) return new Set([...value].map(withoutFunctions))
  if (Array.isArray(value)) return value.map(withoutFunctions)
  if (value !== null && typeof value === 'object') return Object.fromEntries(Object.entries(value).flatMap(([k, v]) => (typeof v === 'function' ? [] : [[k, withoutFunctions(v)]])))
  return value
}

if (process.argv[1] && process.argv[1] === fileURLToPath(import.meta.url)) {
  const chunks: Buffer[] = []
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer)
  const input = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { kernel: BundleName; stock: CompareStock; asOf: string; options: OutputOptions }
  const kernel = asKernel((await loadKernelBundle(input.kernel)).modules)
  process.stdout.write(serialize(withoutFunctions(outputsOf(kernel, input.stock, input.asOf, input.options))))
}
