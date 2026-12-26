// Feldversuch zu krummen Tagen (#1340, #1343; scripts/kern-datumsfelder.mjs): An jedem Datumsfeld eines Bestands steht
// einmal nichts, einmal ein leerer Text und einmal ein Monat statt eines Tages („2025-03“; in einem Monatsfeld ein
// Jahr). Der Bestand geht den Weg des Betriebs (`outputsOf`: Bestand lesen, `snapshotOfPeriod`, alle Ausgaben), auf dem
// festgehaltenen Stand kernBasis und auf dem Kern von heute. Jede Abweichung wird gemeldet: Rechnet der eine, wo der
// andere ablehnt, oder lehnen beide mit verschiedenen Sätzen ab, hat ein Umbau etwas geändert, das ein Bestand erreicht.
//
// **Welche Felder einen Tag tragen, sagt server/src/readableDays.ts.** Seine Regeln führt es nicht nach außen; gelesen
// werden sie hier am Verhalten: `withReadableDays` bekommt je Sammlung einen Eintrag, der mitschreibt, nach welchen
// Feldern gefragt wird. So bleibt die Liste von selbst vollständig, wenn dort ein Feld dazukommt.
import { loadKernelBundle } from './kernelBundles.ts'
import { asKernel, compareOutputs, CURRENT_KERNEL, outputsOf, type CompareOptions, type Kernel } from './kernelCompare.ts'
import { compareCases } from './kernelStocks.ts'
import { withReadableDays } from '../src/readableDays.ts'

// Die Felder mit Tag oder Monat je Sammlung, verschachtelte als `liste[].feld`. `collections`: wonach gefragt wird.
export function dayFieldPaths(collections: readonly string[]): string[] {
  const found = new Set<string>()
  // Erst mit Texten (jedes gefragte Feld meldet sich), dann mit Listen und Angaben an denselben Stellen (was darunter
  // liegt, meldet sich mit seinem Weg). Drei Ebenen reichen für das Modell.
  let nested = new Set<string>()
  for (let depth = 0; depth < 4; depth++) {
    const asked = new Set<string>()
    const entry = (at: string): object => new Proxy({}, {
      get: (_t, key) => {
        if (typeof key !== 'string') return undefined
        const here = `${at}.${key}`
        asked.add(here)
        return nested.has(here) ? [entry(`${here}[]`)] : 'kein Tag'
      },
      has: () => true,
      ownKeys: () => [],
      getOwnPropertyDescriptor: () => undefined,
    })
    for (const collection of collections) { try { withReadableDays({ [collection]: [entry(`${collection}[]`)] }) } catch { /* eine Sammlung, die so nicht lesbar ist, meldet, was sie bis dahin fragte */ } }
    for (const path of asked) found.add(path)
    nested = new Set([...nested, ...asked])
  }
  // Gefragt wird auch nach Feldern, die nur den Eintrag benennen (Name, Kennung, Betrag). Einen Tag trägt, was nach
  // seinem Namen einen trägt: dieselbe Regel wie `DayName` in readableDays.ts, die der Übersetzer dort erzwingt.
  return [...found].filter((path) => !/\.(toString|valueOf)$/.test(path) && DAY_NAME.test(path.slice(path.lastIndexOf('.') + 1))).sort()
}
const DAY_NAME = /^(date|on|from|to|until|since|start|end|day|month)$|(Date|On|From|To|Until|Since|Start|End|At|Day|Month|Override|Use|For)$/

const DAY = /^\d{4}-\d{2}-\d{2}$/
const MONTH = /^\d{4}-\d{2}$/
// `gerollt`: ein Tag, den es im Monat nicht gibt („2025-02-30“, „2025-04-31“). Er wird gelesen wie der Tag, auf den er
// rollt (02.03., 01.05.; so entschieden in #1374); der Versuch setzt ihn ein und erwartet wie überall nur, dass alt und
// neu dasselbe tun. Nur an Tagesfeldern.
export type Variant = 'fehlt' | 'leer' | 'krumm' | 'gerollt-februar' | 'gerollt-april'
export const VARIANTS: readonly Variant[] = ['fehlt', 'leer', 'krumm', 'gerollt-februar', 'gerollt-april']
type Site = { path: string, set: (value: unknown) => void, remove: () => void, value: string }
// Jede Stelle eines Bestands mit Tag oder Monat, je Weg höchstens `perPath` (der erste und ein weiterer Eintrag).
export function daySites(stock: unknown, perPath = 2): Site[] {
  const out: Site[] = []
  const seen = new Map<string, number>()
  const walk = (v: unknown, at: string): void => {
    if (Array.isArray(v)) { for (const x of v) walk(x, `${at}[]`); return }
    if (v === null || typeof v !== 'object') return
    for (const [key, x] of Object.entries(v)) {
      const path = at === '' ? key : `${at}.${key}`
      if (typeof x === 'string' && (DAY.test(x) || MONTH.test(x))) {
        const n = seen.get(path) ?? 0
        seen.set(path, n + 1)
        if (n < perPath) out.push({ path, set: (value) => { Reflect.set(v, key, value) }, remove: () => { Reflect.deleteProperty(v, key) }, value: x })
      } else walk(x, path)
    }
  }
  walk(stock, '')
  return out
}

export type ProbeCase = { label: string, stock: unknown, options: CompareOptions }
// Je Art von Bestand einer: Zufallsbestand, Verteilung, Zimmer und jeder Erzeuger aus BRANCH_STOCKS.
export function probeCases(): ProbeCase[] {
  const cases = new Map<string, ProbeCase>()
  for (let seed = 1; seed <= 24; seed++) for (const c of compareCases(seed)) if (!cases.has(c.label)) cases.set(c.label, c)
  return [...cases.values()]
}

export type ProbeFinding = { label: string, path: string, value: string, variant: Variant, differences: number, at: string, old: string, now: string }
type Outputs = ReturnType<typeof outputsOf>
const run = (kernel: Kernel, stock: unknown, options: CompareOptions): Outputs => {
  const { asOf, rotate, period, year, distributionOnly } = options
  try {
    return outputsOf(kernel, stock as never, asOf ?? '2029-03-15', { ...(rotate === undefined ? {} : { rotate }), ...(period === undefined ? {} : { period }), ...(year === undefined ? {} : { year }), ...(distributionOnly ? { distributionOnly: true } : {}) })
  } catch (e) {
    return { 'alles/': { $fehler: e instanceof Error ? e.message : String(e) } }
  }
}

// Der Versuch über alle Bestände; `part`/`parts` für mehrere Läufe nebeneinander.
export async function probeDayFields(part = 1, parts = 1, log: (text: string) => void = () => {}): Promise<{ variants: number, findings: ProbeFinding[], paths: string[] }> {
  const basis = asKernel((await loadKernelBundle('kernBasis')).modules)
  const findings: ProbeFinding[] = []
  const paths = new Set<string>()
  let [n, variants] = [0, 0]
  for (const c of probeCases()) {
    const count = daySites(structuredClone(c.stock)).length
    for (let i = 0; i < count; i++) {
      for (const variant of VARIANTS) {
        const stock = structuredClone(c.stock)
        const site = daySites(stock)[i]
        if (site === undefined) continue
        paths.add(site.path)
        if (n++ % parts !== part - 1) continue
        const rolled = variant === 'gerollt-februar' ? '02-30' : variant === 'gerollt-april' ? '04-31' : null
        if (rolled !== null && !DAY.test(site.value)) continue
        if (variant === 'fehlt') site.remove()
        else if (rolled !== null) site.set(`${site.value.slice(0, 4)}-${rolled}`)
        else site.set(variant === 'leer' ? '' : DAY.test(site.value) ? site.value.slice(0, 7) : site.value.slice(0, 4))
        variants++
        const { differences } = compareOutputs(run(basis, stock, c.options), run(CURRENT_KERNEL, stock, c.options))
        const first = differences[0]
        if (first !== undefined) findings.push({ label: c.label, path: site.path, value: site.value, variant, differences: differences.length, at: first.path, old: JSON.stringify(first.old)?.slice(0, 200) ?? '', now: JSON.stringify(first.now)?.slice(0, 200) ?? '' })
      }
    }
    log(`${c.label}: ${count} Stellen`)
  }
  return { variants, findings, paths: [...paths].sort() }
}
