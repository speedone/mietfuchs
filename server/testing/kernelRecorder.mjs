// Schreibt mit, womit die Tests den Rechenkern aufrufen (#1340): Vorgeladen mit `node --import`, hängt es sich beim Laden
// von server/src/calc.ts vor die Einstiegsfunktionen und legt je Aufruf Name und Argumente als JSON-Zeile ab
// (KERN_ERNTE_DIR). Daraus wählt scripts/kern-abdeckung.mjs die Aufrufe, die zusammen am meisten vom Kern erreichen, und
// legt sie als Bestand ab (server/test/fixtures/kern/aufrufe.json.gz). Kein Test und keine Rechnung: nur Mitschrift.
import { registerHooks } from 'node:module'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export const RECORDED = ['computeSettlement', 'rentLedger', 'rentStatement', 'statementShared', 'baseRentArrears', 'consumptionOverview', 'taxReport', 'taxReportFor']
// Je Prozess und Funktion höchstens so viele verschiedene Aufrufe: Die Invarianten rechnen Tausende Zufallsbestände.
const LIMIT = Number(process.env.KERN_ERNTE_LIMIT ?? 250)

// Maps und Sets als benannte Hülle, Funktionen fallen weg (Rückrufe wie `onAllocation` rechnen nichts).
export const encode = (/** @type {unknown} */ value) => JSON.stringify(value, (_key, v) => (v instanceof Map ? { __map: [...v] } : v instanceof Set ? { __set: [...v] } : typeof v === 'function' ? undefined : v))
export const decode = (/** @type {string} */ text) => JSON.parse(text, (_key, v) => (v && typeof v === 'object' && Array.isArray(v.__map) ? new Map(v.__map) : v && typeof v === 'object' && Array.isArray(v.__set) ? new Set(v.__set) : v))

const dir = process.env.KERN_ERNTE_DIR
if (dir) {
  const seen = new Set()
  /** @type {Map<string, number>} */
  const perFunction = new Map()
  const file = path.join(dir, `${process.pid}.jsonl`)
  Reflect.set(globalThis, '__kernErnte', (/** @type {string} */ fn, /** @type {unknown[]} */ args) => {
    if ((perFunction.get(fn) ?? 0) >= LIMIT) return
    let text
    try { text = encode({ fn, args }) } catch { return }
    const hash = createHash('sha1').update(text).digest('hex')
    if (seen.has(hash)) return
    seen.add(hash)
    perFunction.set(fn, (perFunction.get(fn) ?? 0) + 1)
    fs.appendFileSync(file, `${JSON.stringify({ test: path.basename(process.argv[1] ?? ''), hash })}\t${text}\n`)
  })
  registerHooks({
    load(url, context, nextLoad) {
      const loaded = nextLoad(url, context)
      if (!url.endsWith('/server/src/calc.ts') || loaded.source === undefined || loaded.source === null) return loaded
      let source = loaded.source.toString()
      for (const fn of RECORDED) {
        if (!source.includes(`export function ${fn}(`)) throw new Error(`Die Mitschrift findet ${fn} in calc.ts nicht.`)
        source = source.replace(`export function ${fn}(`, `function ${fn}__kern(`)
        source += `\nexport function ${fn}(...args: any[]): any { (globalThis as any).__kernErnte('${fn}', args); return (${fn}__kern as any)(...args) }\n`
      }
      return { ...loaded, source }
    },
  })
}
