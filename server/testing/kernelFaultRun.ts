// Die Eingaben, an denen ein eingebauter Fehler auffallen kann (#1340, scripts/kern-fangquote.mjs), und der Vergleich
// an einer davon. Jede Eingabe hat eine Kennung:
//   a:<k>  mitgeschriebener Aufruf k            m:<k>  festgehaltene Abwandlung k
//   f:<i>  frische Abwandlung i des kurzen Laufs (kern-abwandeln.test.ts)
//   s:<n>  Startwert n des Bestandsvergleichs der CI (kernel-compare-teil1 bis -teil8)
//   F:<i>  frische Abwandlung i eines langen Laufs (Startwert 7)      S:<n>  weiterer Startwert des Bestandsvergleichs
// Klein geschrieben ist, was in der CI läuft; groß, was nur ein langer Lauf sieht.
//
// **Der Kern wird erst in `openInputs` geladen**: Für das Verzeichnis muss vorher die Messung laufen, für den Vergleich
// der Fehler eingesetzt sein (faultHook.mjs).
import { loadKernelBundle } from './kernelBundles.ts'
import { basisFn, CI_FRESH, freshCall, freshPool } from './kernelFuzz.ts'
import { outcomeOf, periodKeyRefusal, sameOutcome, stricterOnUnreadableDay } from './kernelMutate.ts'

export const CI_SEEDS = 300
export const LONG = { seed: 7, fresh: 4000, seeds: 200 }
type Fn = (...args: never[]) => unknown

export const isCiInput = (id: string): boolean => /^[amfs]:/.test(id)

export type Inputs = {
  ids: string[]
  // Nur der Kern von heute, ohne Vergleich: für das Verzeichnis, welche Eingabe welche Zeile erreicht.
  touch: (id: string) => void
  // Der Kern von heute gegen kernBasis: `true`, wenn sie sich unterscheiden.
  differs: (id: string) => boolean
  // Dasselbe an einem beliebigen Aufruf, und der Aufruf hinter einer Kennung (`null` für einen Startwert): für die
  // Suche nach einer Eingabe, an der ein Fehler auffällt (faultSearch.ts).
  callOf: (id: string) => KernelCall | null
  callDiffers: (call: KernelCall) => boolean
  driver: typeof import('./coverageDriver.ts')
}
type KernelCall = import('./coverageDriver.ts').KernelCall

export async function openInputs(): Promise<Inputs> {
  const driver: typeof import('./coverageDriver.ts') = await import('./coverageDriver.ts')
  const basis = (await loadKernelBundle('kernBasis')).modules
  const calls = driver.readCalls()
  const saved = driver.readCalls(driver.MUTATIONS_FILE)
  const { pool, donors } = freshPool(driver)
  const ids = [
    ...calls.map((_, k) => `a:${k}`), ...saved.map((_, k) => `m:${k}`),
    ...Array.from({ length: CI_FRESH.count }, (_, i) => `f:${i}`), ...Array.from({ length: CI_SEEDS }, (_, i) => `s:${i + 1}`),
    ...Array.from({ length: LONG.fresh }, (_, i) => `F:${i}`), ...Array.from({ length: LONG.seeds }, (_, i) => `S:${CI_SEEDS + i + 1}`),
  ]
  const callOf = (id: string): KernelCall | null => {
    const n = Number(id.slice(2))
    if (id[0] === 's' || id[0] === 'S') return null
    if (id[0] === 'a') return driver.decodeCall(calls[n] ?? '')
    if (id[0] === 'm') return driver.decodeCall(saved[n] ?? '')
    const fresh = freshCall(driver, pool, donors, id[0] === 'f' ? CI_FRESH.seed : LONG.seed, n)
    return fresh === null ? null : { ...fresh.call, args: fresh.mutated.args }
  }
  const callDiffers = (call: KernelCall): boolean => {
    const [fn, old]: unknown[] = [Reflect.get(driver.moduleOf(call), call.fn), basisFn(basis, call)]
    if (typeof fn !== 'function' || typeof old !== 'function') return false
    const [now, then] = [outcomeOf(fn as Fn, call.args), outcomeOf(old as Fn, call.args)]
    // Wie im Lauf der CI: Die benannten Abweichungen (unlesbarer Tag, Zeitraumschlüssel) sind keine.
    return !sameOutcome(now, then) && !stricterOnUnreadableDay(call.args, now, then) && !periodKeyRefusal(now, then)
  }
  // Der Bestandsvergleich bringt beide festgehaltenen Stände und die Erzeuger mit; geladen wird er erst, wenn ein
  // Startwert an der Reihe ist.
  type Stocks = { cases: typeof import('./kernelStocks.ts').compareCases, compare: typeof import('./kernelCompare.ts') }
  let stocks: Stocks | null = null
  const stocksNow = (): Stocks => { if (stocks === null) throw new Error('Bestandsvergleich nicht geladen'); return stocks }
  const kernBasis = (await import('./kernelCompare.ts')).asKernel(basis)
  stocks = { cases: (await import('./kernelStocks.ts')).compareCases, compare: await import('./kernelCompare.ts') }
  return {
    ids,
    touch: (id) => {
      if (id[0] === 's' || id[0] === 'S') {
        for (const { stock, options } of stocksNow().cases(Number(id.slice(2)))) { try { stocksNow().compare.currentOutputs(stock, options) } catch { /* zählt nur, was lief */ } }
        return
      }
      const call = callOf(id)
      if (call !== null) driver.replay(call)
    },
    differs: (id) => {
      if (id[0] === 's' || id[0] === 'S') {
        for (const { stock, options } of stocksNow().cases(Number(id.slice(2)))) {
          const nowOutputs = stocksNow().compare.currentOutputs(stock, options)
          if (stocksNow().compare.compareStock(kernBasis, 'kernBasis', stock, { ...options, nowOutputs }).unexplained.length > 0) return true
        }
        return false
      }
      const call = callOf(id)
      return call !== null && callDiffers(call)
    },
    callOf, callDiffers, driver,
  }
}
