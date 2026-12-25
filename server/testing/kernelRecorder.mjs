// Schreibt mit, womit die Tests den Rechenkern aufrufen (#1340): Vorgeladen mit `node --import`, hängt es sich beim Laden
// vor die Einstiegsfunktionen von server/src/calc.ts und vor jede exportierte Funktion der übrigen Rechenmodule (ihre
// Tests rufen sie unmittelbar) und legt je Aufruf Modul, Name und Argumente als JSON-Zeile ab
// (KERN_ERNTE_DIR). Daraus wählt scripts/kern-abdeckung.mjs die Aufrufe, die zusammen am meisten vom Kern erreichen, und
// legt sie als Bestand ab (server/test/fixtures/kern/aufrufe.json.gz). Kein Test und keine Rechnung: nur Mitschrift.
import { registerHooks } from 'node:module'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export const RECORDED = ['computeSettlement', 'rentLedger', 'rentStatement', 'statementShared', 'baseRentArrears', 'consumptionOverview', 'taxReport', 'taxReportFor']
// Je Prozess und Funktion höchstens so viele verschiedene Aufrufe: Die Invarianten rechnen Tausende Zufallsbestände.
const LIMIT = Number(process.env.KERN_ERNTE_LIMIT ?? 250)
// Die Module neben calc.ts, deren exportierte Funktionen alle mitgeschrieben werden.
export const RECORDED_MODULES = ['heating.ts', 'dhw.ts', 'co2.ts', 'co2Refund.ts', 'halfSplit.ts', 'fuel.ts', 'ownedWindow.ts', 'cheapRent.ts', 'outflow.ts', 'rentAllocation.ts', 'meterRest.ts', 'caretaker.ts']

// Maps und Sets als benannte Hülle. Ein Rückruf (`onAllocation`, `holidaysChecked`) lässt sich nicht ablegen; an seiner
// Stelle steht eine Marke, und beim Abspielen eine Funktion, die immer `true` sagt: So läuft der Code, der ihn ruft.
export const encode = (/** @type {unknown} */ value) => JSON.stringify(value, (_key, v) => (v instanceof Map ? { __map: [...v] } : v instanceof Set ? { __set: [...v] } : typeof v === 'function' ? { __fn: true } : v))

const dir = process.env.KERN_ERNTE_DIR
if (dir) {
  const seen = new Set()
  /** @type {Map<string, number>} */
  const perFunction = new Map()
  const file = path.join(dir, `${process.pid}.jsonl`)
  // Nur der äußerste Aufruf zählt: Was der Kern in sich selbst ruft, läuft beim Abspielen ohnehin mit.
  let depth = 0
  Reflect.set(globalThis, '__kernTiefe', (/** @type {number} */ step) => { depth += step })
  Reflect.set(globalThis, '__kernErnte', (/** @type {string} */ mod, /** @type {string} */ fn, /** @type {unknown[]} */ args) => {
    if (depth > 0 || (perFunction.get(`${mod}:${fn}`) ?? 0) >= LIMIT) return
    let text
    try { text = encode({ mod, fn, args }) } catch { return }
    const hash = createHash('sha1').update(text).digest('hex')
    if (seen.has(hash)) return
    seen.add(hash)
    perFunction.set(`${mod}:${fn}`, (perFunction.get(`${mod}:${fn}`) ?? 0) + 1)
    fs.appendFileSync(file, `${JSON.stringify({ test: path.basename(process.argv[1] ?? ''), hash })}\t${text}\n`)
  })
  registerHooks({
    load(url, context, nextLoad) {
      const loaded = nextLoad(url, context)
      const mod = url.slice(url.lastIndexOf('/') + 1)
      const isCalc = url.endsWith('/server/src/calc.ts')
      // Nur die Module unmittelbar unter server/src (server/src/db/heating.ts ist ein anderes).
      if ((!isCalc && !(url.endsWith(`/server/src/${mod}`) && RECORDED_MODULES.includes(mod))) || loaded.source === undefined || loaded.source === null) return loaded
      let source = loaded.source.toString()
      const names = isCalc ? RECORDED : [...source.matchAll(/^export function (\w+)[(<]/gm)].map((m) => m[1] ?? '')
      for (const fn of names) {
        const head = new RegExp(`^export function ${fn}(?=[(<])`, 'm')
        if (!head.test(source)) throw new Error(`Die Mitschrift findet ${fn} in ${mod} nicht.`)
        source = source.replace(head, `function ${fn}__kern`)
        source += `\nexport function ${fn}(...args: any[]): any { const g = globalThis as any; g.__kernErnte('${mod}', '${fn}', args); g.__kernTiefe(1); try { return (${fn}__kern as any)(...args) } finally { g.__kernTiefe(-1) } }\n`
      }
      return { ...loaded, source }
    },
  })
}
