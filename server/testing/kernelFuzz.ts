// Der Lauf der abgewandelten Aufrufe (#1340, kernelMutate.ts): jeden abwandeln, auf dem Kern von heute und auf dem
// festgehaltenen Stand `kernBasis` rechnen, Ergebnis und Fehlermeldung vergleichen. Mit `guided` unter der Messung der
// Abdeckung: Eine Abwandlung, die Zeichen erreicht, die bisher keine erreicht hat, wird festgehalten.
//
// Verglichen wird jeder Aufruf, an calc.ts wie an die übrigen Rechenmodule: Der festgehaltene Stand führt sie alle unter
// ihrem Namen nach außen.
//
// **Mit `guided` muss die Messung beginnen, bevor der Kern geladen ist**; diese Datei lädt ihn deshalb erst im Lauf.
import fs from 'node:fs'
import zlib from 'node:zlib'
import { loadKernelBundle } from './kernelBundles.ts'
import { kernelMasks, mergeCovered, openKernelCoverage, type CoveredChars } from './kernelCoverage.ts'
import type { KernelCall } from './coverageDriver.ts'
import { collectDonors, firstDifference, isCrash, mutateArgs, outcomeOf, rngOf, periodKeyRefusal, sameOutcome, stricterOnUnreadableDay, type Donors, type Outcome } from './kernelMutate.ts'

export type FuzzOptions = {
  seed: number
  // Ende des Laufs: nach so vielen Abwandlungen oder so vielen Sekunden (was zuerst kommt).
  count?: number
  seconds?: number
  // Unter der Abdeckung laufen und festhalten, was Neues erreicht (langsamer, etwa ein Zehntel der Geschwindigkeit).
  guided?: boolean
  save?: boolean
  // Statt in die eingecheckte Datei in diese schreiben (nur die neuen): für mehrere Läufe nebeneinander, danach `mergeKept`.
  out?: string
  // Nur Aufrufe abwandeln, deren `modul:funktion` passt (etwa die kleinen Module, die schnell rechnen).
  only?: RegExp
}
// Unter der Messung kostet das Ablesen der Zähler mehr als der Aufruf. Abgelesen wird deshalb je so vielen Abwandlungen
// einmal; nur wenn dabei Neues auftaucht, laufen sie einzeln noch einmal, um die zu finden, die es erreicht.
const BATCH = 24
// `plain`: siehe `mutateArgs`, und der Aufruf davor war ein mitgeschriebener, keine Abwandlung.
export type FuzzFinding = { id: string, fn: string, changes: string[], detail: string, plain?: boolean }
export type FuzzResult = {
  runs: number, compared: number, refusedBoth: number, kept: number
  differences: FuzzFinding[]
  // Der Kern von heute stürzt ab (Laufzeitfehler statt eines Satzes) oder liefert NaN oder unendlich, je Meldung einmal.
  crashes: FuzzFinding[]
  notFinite: FuzzFinding[]
  // Nur unter `node --test`: Hinweise, deren Gliederung die Prüfung aus src/noticeParts.ts ablehnt (#1014), je Meldung
  // einmal. Der festgehaltene Stand prüft das nicht, im Betrieb prüft es niemand; es ist ein Befund am Text, keine Abweichung.
  notices: string[]
  // Die benannten Abweichungen, gezählt und nicht als Abweichung gemeldet: Der Kern von heute lehnt einen fehlenden oder
  // krummen Tag ab, mit dem der Stand noch rechnete (`stricterOnUnreadableDay`), oder nennt zu einem Jahr, das keins
  // ist, den Zeitraumschlüssel anders (`periodKeyRefusal`).
  stricter: number
}
const NOTICE = /^Hinweis (\S+) ist nicht richtig gegliedert \(#1014\)/
const noticeOf = (o: Outcome): string | null => (o.kind === 'error' ? NOTICE.exec(o.message)?.[1] ?? null : null)
type Fn = (...args: never[]) => unknown
// Dieselbe Funktion im festgehaltenen Stand: Modul `heating.ts` steht dort unter `heating`.
const oldFn = (basis: Record<string, unknown>, call: { mod?: string, fn: string }): unknown => Reflect.get(Reflect.get(basis, (call.mod ?? 'calc.ts').replace(/\.ts$/, '')) ?? {}, call.fn)

type Driver = typeof import('./coverageDriver.ts')
// Die Abwandlung Nummer `i` eines Startwerts: derselbe Startwert und dieselbe Nummer ergeben über denselben Aufrufen
// dieselbe Abwandlung (so findet scripts/kern-fangquote.mjs die des kurzen Laufs wieder). `null`, wenn sich am
// gezogenen Aufruf nichts ändern ließ.
export function freshCall(driver: Driver, pool: readonly string[], donors: Donors, seed: number, i: number): { index: number, call: KernelCall, mutated: ReturnType<typeof mutateArgs> } | null {
  const rnd = rngOf(seed * 1_000_003 + i)
  const index = Math.floor(rnd() * pool.length)
  const call = driver.decodeCall(pool[index] ?? '')
  const mutated = mutateArgs(call.args, rnd, donors)
  return mutated.changes.length === 0 ? null : { index, call, mutated }
}
// Die Aufrufe, aus denen der Lauf ohne Messung zieht, und die Werte zum Tauschen daraus.
export function freshPool(driver: Driver): { pool: string[], donors: Donors } {
  const pool = [...driver.readCalls(), ...driver.readCalls(driver.MUTATIONS_FILE)]
  return { pool, donors: collectDonors(pool.map((line) => driver.decodeCall(line).args)) }
}
// Startwert und Zahl der frischen Abwandlungen im kurzen Lauf (kern-abwandeln.test.ts).
export const CI_FRESH = { seed: 1340, count: 1500 }
// Dieselbe Funktion im festgehaltenen Stand, für andere Läufe.
export const basisFn = oldFn

export async function fuzzKernel(options: FuzzOptions): Promise<FuzzResult> {
  const coverage = options.guided ? openKernelCoverage() : null
  const driver: typeof import('./coverageDriver.ts') = await import('./coverageDriver.ts')
  const basis = (await loadKernelBundle('kernBasis')).modules
  const lines = driver.readCalls()
  const saved = driver.readCalls(driver.MUTATIONS_FILE)
  const masks = kernelMasks()
  const reached: CoveredChars = new Map()
  if (coverage) {
    // Der Stand, über den eine Abwandlung hinausreichen muss: Bestände, mitgeschriebene und schon festgehaltene Aufrufe.
    driver.runAllStocks(12)
    mergeCovered(reached, coverage.take(), masks)
    ;[...lines, ...saved].forEach((line, k) => { driver.replay(driver.decodeCall(line)); if (k % 25 === 24) mergeCovered(reached, coverage.take(), masks) })
    mergeCovered(reached, coverage.take(), masks)
  }
  // Abgewandelt werden auch die schon festgehaltenen Abwandlungen und unter der Messung die dieses Laufs: So führt ein
  // Schritt zum nächsten.
  // Die festgehaltenen gehören immer dazu: Eine Abwandlung in ihrer Nähe kommt wieder in den seltenen Zweig, mit anderen Werten.
  const all = [...lines, ...saved]
  const pool = options.only === undefined ? all : all.filter((line) => { const call = driver.decodeCall(line); return options.only?.test(`${call.mod ?? 'calc.ts'}:${call.fn}`) })
  if (pool.length === 0) throw new Error(`Kein Aufruf passt auf ${String(options.only)}.`)
  const donors = collectDonors(pool.map((line) => driver.decodeCall(line).args))
  let batch: string[] = []
  const settle = (): void => {
    if (!coverage || batch.length === 0) return
    const seen = coverage.take()
    if (mergeCovered(new Map([...reached].map(([file, hit]) => [file, hit.slice()])), seen, masks) > 0) {
      for (const line of batch) {
        driver.replay(driver.decodeCall(line))
        if (mergeCovered(reached, coverage.take(), masks) > 0) { keep.push(line); pool.push(line); result.kept++ }
      }
    }
    batch = []
  }
  const result: FuzzResult = { runs: 0, compared: 0, refusedBoth: 0, kept: 0, differences: [], crashes: [], notFinite: [], notices: [], stricter: 0 }
  const seenCrash = new Set<string>()
  const keep: string[] = []
  const until = options.seconds === undefined ? Infinity : Date.now() + options.seconds * 1000
  for (let i = 0; i < (options.count ?? Infinity) && Date.now() < until; i++) {
    const fresh = freshCall(driver, pool, donors, options.seed, i)
    if (fresh === null) continue
    const { index, call, mutated } = fresh
    const fn: unknown = Reflect.get(driver.moduleOf(call), call.fn)
    if (typeof fn !== 'function') continue
    const id = `Startwert ${options.seed}, Abwandlung ${i} (Aufruf ${index})`
    const now = outcomeOf(fn as Fn, mutated.args)
    result.runs++
    const finding = (detail: string): FuzzFinding => ({ id, fn: `${call.mod ?? 'calc.ts'}:${call.fn}`, changes: mutated.changes, detail, plain: mutated.plain && index < lines.length })
    if (coverage) { batch.push(driver.encodeCall({ ...call, args: mutated.args })); if (batch.length >= BATCH) settle() }
    const signature = `${mutated.plain && index < lines.length ? 'schlicht|' : ''}${now.kind === 'error' ? `${call.fn}|${now.name}|${now.message.replace(/\d+/g, '0').slice(0, 80)}` : `${call.fn}|NaN`}`
    if (isCrash(now) && !seenCrash.has(signature)) { seenCrash.add(signature); result.crashes.push(finding(now.kind === 'error' ? `${now.name}: ${now.message}` : '')) }
    if (now.kind === 'value' && now.notFinite && !seenCrash.has(signature)) { seenCrash.add(signature); result.notFinite.push(finding(now.text.slice(Math.max(0, now.text.search(/"#(NaN|Infinity|-Infinity)"/) - 120)).slice(0, 200))) }
    // Unter der Messung wird nur gesucht (sie bremst auch den festgehaltenen Stand); verglichen wird, was dabei
    // festgehalten wird, im Lauf ohne Messung und in der CI.
    if (coverage) continue
    const old: unknown = oldFn(basis, call)
    if (typeof old !== 'function') continue
    const then: Outcome = outcomeOf(old as Fn, mutated.args)
    result.compared++
    if (now.kind === 'error' && then.kind === 'error') result.refusedBoth++
    const notice = noticeOf(now)
    if (notice !== null) { if (!result.notices.includes(notice)) result.notices.push(notice); continue }
    if (stricterOnUnreadableDay(mutated.args, now, then) || (!sameOutcome(now, then) && periodKeyRefusal(now, then))) { result.stricter++; continue }
    if (!sameOutcome(now, then) && result.differences.length < 50) result.differences.push(finding(`heute ${firstDifference(now, then)}`))
  }
  settle()
  coverage?.stop()
  if (options.out !== undefined) fs.writeFileSync(options.out, zlib.gzipSync(`${keep.join('\n')}\n`, { level: 9 }))
  else if (options.save && keep.length > 0) fs.writeFileSync(driver.MUTATIONS_FILE, zlib.gzipSync(`${[...saved, ...keep].join('\n')}\n`, { level: 9 }))
  return result
}

// Die Funde mehrerer Läufe nebeneinander (`out`) in die eingecheckte Datei: Jeder Kandidat läuft noch einmal unter der
// Messung, und nur wer über alle vorigen hinausreicht, bleibt. Die kleinsten zuerst, damit die Datei klein bleibt.
export async function mergeKept(files: string[]): Promise<{ candidates: number, kept: number }> {
  const coverage = openKernelCoverage()
  const driver: typeof import('./coverageDriver.ts') = await import('./coverageDriver.ts')
  const masks = kernelMasks()
  const reached: CoveredChars = new Map()
  const saved = driver.readCalls(driver.MUTATIONS_FILE)
  driver.runAllStocks(12)
  mergeCovered(reached, coverage.take(), masks)
  ;[...driver.readCalls(), ...saved].forEach((line, k) => { driver.replay(driver.decodeCall(line)); if (k % 25 === 24) mergeCovered(reached, coverage.take(), masks) })
  mergeCovered(reached, coverage.take(), masks)
  const candidates = [...new Set(files.flatMap((file) => driver.readCalls(file)))].sort((a, b) => a.length - b.length || (a < b ? -1 : 1))
  const keep: string[] = []
  for (const line of candidates) {
    driver.replay(driver.decodeCall(line))
    if (mergeCovered(reached, coverage.take(), masks) > 0) keep.push(line)
  }
  coverage.stop()
  if (keep.length > 0) fs.writeFileSync(driver.MUTATIONS_FILE, zlib.gzipSync(`${[...saved, ...keep].join('\n')}\n`, { level: 9 }))
  return { candidates: candidates.length, kept: keep.length }
}

// Die festgehaltenen Abwandlungen noch einmal auf beiden Ständen: der kurze Lauf der CI.
export async function compareSaved(): Promise<{ compared: number, differences: FuzzFinding[], stricter: number }> {
  const driver: typeof import('./coverageDriver.ts') = await import('./coverageDriver.ts')
  const basis = (await loadKernelBundle('kernBasis')).modules
  const differences: FuzzFinding[] = []
  let [compared, stricter] = [0, 0]
  driver.readCalls(driver.MUTATIONS_FILE).forEach((line, k) => {
    const call = driver.decodeCall(line)
    const [fn, old]: unknown[] = [Reflect.get(driver.moduleOf(call), call.fn), oldFn(basis, call)]
    if (typeof fn !== 'function' || typeof old !== 'function') return
    const [now, then] = [outcomeOf(fn as Fn, call.args), outcomeOf(old as Fn, call.args)]
    compared++
    if (noticeOf(now) !== null) return
    if (stricterOnUnreadableDay(call.args, now, then) || (!sameOutcome(now, then) && periodKeyRefusal(now, then))) { stricter++; return }
    if (!sameOutcome(now, then)) differences.push({ id: `festgehaltene Abwandlung ${k}`, fn: call.fn, changes: [], detail: `heute ${firstDifference(now, then)}` })
  })
  return { compared, differences, stricter }
}
