// Was 0.29.0 richtig rechnete, ändert sich nie (#1361): Zufallszähler mit bekanntem wahrem Verbrauch und mehreren
// Zählerwechseln am selben Tag, in jeder Speicherreihenfolge, auch mit einem Tippfehler in einem Stand, der am selben Tag
// herausfällt, mit wieder eingebautem altem Gerät, ohne Ablesung davor oder danach, mit zwei Tarifen und mit zwei solchen
// Tagen hintereinander. Gerechnet mit dem Kern von 0.29.0 (server/testing/kern029.mjs.gz) und dem von heute: Wo 0.29.0 in
// jedem Zeitraum den wahren Verbrauch ergab, ergibt der Kern von heute dasselbe. Der Erzeuger stammt aus der Nachprüfung.
// Dazu: HT und NT gehen in jedem Fall in der Summe auf.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { consumptionInPeriod } from '../src/calc.ts'
import { KERNELS } from '../testing/kernelRun.ts'
import { tariffReadings } from '../../shared/tariffs.ts'

type R = any
const old = KERNELS.kern029.calc
const r3 = (n: number): number => Math.round(n * 1000) / 1000
const dayOf = (n: number): string => new Date(Date.UTC(2025, 0, n)).toISOString().slice(0, 10)
const perms = <T,>(a: T[]): T[][] => (a.length <= 1 ? [a] : a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map((p) => [x, ...p])))

function run(seed: number, count: number, real: boolean): Record<string, number> {
  let s = seed
  const rnd = (): number => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32 }
  const int = (n: number): number => Math.floor(rnd() * n)
  const pick = <T,>(a: readonly T[]): T => a[int(a.length)]!
  const seen: Record<string, number> = { cases: 0, oldRight: 0, improved: 0, twoTariffs: 0, typo: 0, trueStored: 0 }
  for (let c = 0; c < count; c++) {
    const two = int(4) === 0
    const noPrev = int(6) === 0, noNext = int(8) === 0
    const typo = pick(['-', '-', '-', 'end', 'new', 'nt', 'interim', 'rein', 'rein+interim', 'rein+end'])
    const nDays = pick([1, 1, 1, 2]) // Wechseltage unmittelbar hintereinander (ohne Ablesung dazwischen)
    const swapDay = pick([0, 1, 365, 181, 273, 120 + int(100)])
    let v = r3(pick(real ? [100 + int(900), 2000 + int(9000)] : [0, 5, 100 + int(900)]) + int(1000) / 1000), low: number | null = two ? r3(v * 0.3) : null
    const mk = (date: string, value: number, lowValue: number | null, o: R = {}): R => ({ meterId: 'm', date, value: r3(value), ...(lowValue == null ? {} : { lowValue: r3(lowValue) }), ...o })
    const head: R[] = [], spans: { a: number; b: number; amt: number; lowAmt: number }[] = []
    const firstDay = swapDay <= 1 ? -30 : 0
    let last = firstDay
    const advance = (to: number) => { const amt = r3(1 + int(400) + int(1000) / 1000); const la = two ? r3(amt * (int(80) / 100)) : 0; spans.push({ a: last, b: to, amt, lowAmt: la }); v = r3(v + amt); if (two) low = r3(low! + la); last = to }
    if (!noPrev) { head.push(mk(dayOf(firstDay), v, low, int(5) === 0 ? { estimated: true } : {})); advance(swapDay) } else last = swapDay
    const days: R[][] = []
    for (let d = 0; d < nDays; d++) {
      const k = 2 + int(3); const swaps: R[] = []; const date = dayOf(last)
      const firstEnd = v
      for (let i = 0; i < k; i++) {
        let fresh = real ? pick([0, r3(int(50) + i * 0.013 + 0.0005), r3(1000 + int(5000) + i * 0.017)]) : pick([0, 0, int(3), r3(int(50) + i * 0.013 + 0.0005), v])
        if (typo.startsWith('rein') && i === k - 1) fresh = firstEnd
        const freshLow = two ? r3(fresh * (int(100) / 100)) : null
        swaps.push(mk(date, fresh, freshLow, { replacement: true, oldEndValue: r3(v), ...(two ? { oldEndLowValue: r3(low!) } : {}), ...(int(6) === 0 ? { estimated: true } : {}) }))
        v = fresh; low = freshLow
        if (i < k - 1 && typo.includes('interim')) { const amt = r3(0.001 + int(3000) / 1000); v = r3(v + amt) }
      }
      // Tippfehler: ein Stand eines Wechsels, der in der wahren Reihenfolge am selben Tag herausfällt (innen)
      if (typo === 'end' || typo === 'rein+end') { const x = swaps[1 + int(k - 1)]; x.oldEndValue = r3(Math.max(0, x.oldEndValue + pick([3, -3, 30, -0.5, 100]))); if (two) x.oldEndLowValue = Math.min(x.oldEndLowValue, x.oldEndValue) }
      if (typo === 'new') { const x = swaps[int(k - 1)]; x.value = r3(Math.max(0, x.value + pick([3, 30, 0.5, 100, -1]))); if (two) x.lowValue = Math.min(x.lowValue, x.value) }
      if (typo === 'nt' && two) { const x = swaps[1 + int(k - 1)]; x.oldEndLowValue = r3(Math.min(x.oldEndValue, Math.max(0, x.oldEndLowValue + pick([3, -3, 30])))) }
      days.push(swaps)
      if (d < nDays - 1) advance(last + 1 + int(40))
    }
    const tail: R[] = []
    if (!noNext) { const endDay = last >= 365 ? last + 35 : 365; if (endDay - last > 40 && int(2)) { advance(last + 10 + int(endDay - last - 20)); tail.push(mk(dayOf(last), v, low)) } advance(endDay); tail.push(mk(dayOf(last), v, low, int(6) === 0 ? { estimated: true } : {})) }
    const trueIn = (fromN: number, toN: number, lowPart = false): number => spans.reduce((a, sp) => { const ov = Math.min(toN, sp.b) - Math.max(fromN - 1, sp.a); return ov <= 0 ? a : a + (lowPart ? sp.lowAmt : sp.amt) * ov / (sp.b - sp.a) }, 0)
    const sd = Math.round((Date.parse(days[0]![0].date) - Date.UTC(2025, 0, 0)) / 86400000)
    const periods = ([[-40, 420], [1, 365], [-40, sd], [sd + 1, 420], [-40, sd - 1], [sd, 420], [-40, sd + 1], [sd + 2, 420], [1, 180], [181, 365]] as [number, number][]).filter(([a, b]) => a <= b)
    const want = periods.map(([a, b]) => trueIn(a, b))
    const calcP = (m: R, rs: R[]) => periods.map(([a, b]) => m.consumptionInPeriod(rs, dayOf(a), dayOf(b)))
    const eq = (x: number[], y: number[]) => x.every((n, i) => Math.abs(n - y[i]!) < 2e-3)
    const allOrders = days.length === 1 ? perms(days[0]!).map((p) => [p]) : [days, [perms(days[0]!).at(-1)!, days[1]!], [days[0]!, perms(days[1]!).at(-1)!], [perms(days[0]!).at(-1)!, perms(days[1]!).at(-1)!], [perms(days[0]!)[1]!, perms(days[1]!)[1]!]]
    for (const order of allOrders) {
      const rs = [...head, ...order.flat(), ...tail]
      const [o, n] = [calcP(old, rs.map((r) => ({ ...r }))), calcP({ consumptionInPeriod }, rs)]
      const where = `Startwert ${seed}, Fall ${c} [${typo}${noPrev ? ', ohne davor' : ''}${noNext ? ', ohne danach' : ''}${two ? ', zwei Tarife' : ''}]: davor ${head.map((h) => h.value)}, gespeichert ${order.map((dd) => dd.map((x: R) => `${x.oldEndValue}->${x.value}`)).join(' ; ')}, danach ${tail.map((t) => t.value)}`
      seen.cases = (seen.cases ?? 0) + 1
      if (order.every((dd, i) => dd.every((x: R, j: number) => x === days[i]![j]))) seen.trueStored = (seen.trueStored ?? 0) + 1
      if (typo !== '-') seen.typo = (seen.typo ?? 0) + 1
      if (eq(o, want)) {
        seen.oldRight = (seen.oldRight ?? 0) + 1
        assert.ok(eq(n, o), `${where}: 0.29.0 rechnete richtig (${o.map(r3)}), heute ${n.map(r3)}`)
      } else if (eq(n, want)) seen.improved = (seen.improved ?? 0) + 1
      if (two) {
        seen.twoTariffs = (seen.twoTariffs ?? 0) + 1
        const [lo, hi] = [calcP({ consumptionInPeriod }, tariffReadings(rs, 'low')), calcP({ consumptionInPeriod }, tariffReadings(rs, 'high'))]
        assert.ok(lo.every((x, i) => Math.abs(x + hi[i]! - n[i]!) < 2e-3), `${where}: HT ${hi.map(r3)} und NT ${lo.map(r3)} gehen nicht in der Summe ${n.map(r3)} auf`)
      }
    }
  }
  return seen
}

test('Mehrere Zählerwechsel am selben Tag: Was 0.29.0 richtig rechnete, bleibt, und HT und NT gehen in der Summe auf', () => {
  const total: Record<string, number> = {}
  for (const [seed, real] of [[1, false], [2, false], [3, true]] as const) for (const [k, v] of Object.entries(run(seed, 1500, real))) total[k] = (total[k] ?? 0) + v
  if (process.env.INV_SHOW) console.log(JSON.stringify(total))
  // Der Lauf trifft, wofür er gebaut ist: richtig und falsch gespeichert, mit Tippfehler, zwei Tarife, und er heilt auch etwas.
  assert.ok((total.oldRight ?? 0) > 4000 && (total.trueStored ?? 0) > 4000 && (total.typo ?? 0) > 5000 && (total.twoTariffs ?? 0) > 2000 && (total.improved ?? 0) > 300, JSON.stringify(total))
})
