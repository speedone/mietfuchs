// Was 0.29.0 richtig rechnete, ändert sich nie (#1361): Zufallszähler mit bekanntem wahrem Verbrauch und mehreren
// Zählerwechseln am selben Tag, in jeder Speicherreihenfolge. Dazu ein Tippfehler in einem Stand zwischen den Wechseln oder
// am Rand (Stand davor, erster Endstand, letzter neuer Stand, Ablesung danach), gewöhnliche Ablesungen am selben Tag (davor,
// dazwischen, danach), das wieder eingebaute alte Gerät, kein Stand davor oder danach, zwei Tarife, zwei solche Tage
// hintereinander. Gerechnet mit dem Kern von 0.29.0 (server/testing/kern029.mjs.gz) und dem von heute: **Jeder Zeitraum, in
// dem 0.29.0 den wahren Verbrauch ergab, ergibt heute dasselbe.** Der Erzeuger stammt aus den Nachprüfungen.
// Dazu: HT und NT gehen in jedem Fall in der Summe auf.
//
// **Zwei benannte Ausnahmen, je mit fester Obergrenze**, beide nur mit Tippfehler oder Zwischenverbrauch:
// 1. Richtig gespeichert, und genau ein Stand am Rand trägt einen Tippfehler, der den Rand zurückspringen lässt (etwa die
//    Ablesung danach unter dem letzten neuen Stand, oft bei sehr kleinen Ständen): Bleibt dann genau eine andere Reihenfolge
//    ohne Rücksprung, sieht sie aus wie die richtige. Beides lässt sich nicht unterscheiden.
// 2. Falsch gespeichert und dazu ein Tippfehler, ein Zwischengerät, das am selben Tag lief, oder das wieder eingebaute alte
//    Gerät: 0.29.0 hatte dort einen Teil der Zeiträume richtig und einen falsch
//    (meist negativ). Umgestellt stimmt der bisher falsche Teil, und der Tippfehler steht jetzt im anderen. In allen
//    Zeiträumen richtig war 0.29.0 an so einem Zähler hier nie (feste Startwerte, siehe unten).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { consumptionInPeriod } from '../src/kernel/readings.ts'
import { KERNELS } from '../testing/kernelRun.ts'
import { tariffReadings } from '../../shared/tariffs.ts'

// Obergrenzen der beiden Ausnahmen über die drei Läufe unten zusammen
const EDGE_TYPO_MAX = 6 // gemessen 4 von 42.013 Fällen
const WRONG_STORED_MAX = 160 // gemessen 148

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
  const seen: Record<string, number> = { cases: 0, oldRight: 0, improved: 0, twoTariffs: 0, typo: 0, trueStored: 0, edgeTypo: 0, plain: 0, edgeTypoChanged: 0, wrongStoredChanged: 0 }
  for (let c = 0; c < count; c++) {
    const two = int(4) === 0
    const noPrev = int(6) === 0, noNext = int(8) === 0
    const typo = pick(['-', '-', '-', 'end', 'new', 'nt', 'interim', 'rein', 'rein+interim', 'rein+end', 'R:prev', 'R:firstEnd', 'R:lastNew', 'R:next', 'R:prev', 'R:firstEnd', 'R:lastNew', 'R:next'])
    const plain = pick(['', '', '', 'vor', 'zwischen', 'nach', 'vor+nach', 'zwischen+nach'])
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
    const jit = () => pick([3, -3, 30, -30, 0.5, -0.5, 100, -100, 1000, -1000])
    const bumpV = (x: R, key: string) => { x[key] = r3(Math.max(0, x[key] + jit())); if (two) { if (key === 'value' && x.lowValue != null) x.lowValue = Math.min(x.lowValue, x.value); if (key === 'oldEndValue' && x.oldEndLowValue != null) x.oldEndLowValue = Math.min(x.oldEndLowValue, x.oldEndValue) } }
    // gewöhnliche Ablesungen am Wechseltag (erster Tag), stimmig zur wahren Reihenfolge
    const d0 = days[0]!
    const pBefore = plain.includes('vor') ? mk(d0[0].date, d0[0].oldEndValue, two ? d0[0].oldEndLowValue : null) : null
    const pBetween = plain.includes('zwischen') ? mk(d0[0].date, d0[0].value, two ? d0[0].lowValue : null) : null
    const pAfter = plain.includes('nach') ? mk(d0[0].date, d0.at(-1).value, two ? d0.at(-1).lowValue : null) : null
    if (typo === 'R:prev' && head.length) bumpV(head.at(-1), 'value')
    if (typo === 'R:firstEnd') bumpV(d0[0], 'oldEndValue')
    if (typo === 'R:lastNew') bumpV(days.at(-1)!.at(-1), 'value')
    if (typo === 'R:next' && tail.length) bumpV(tail[0], 'value')
    const layout = (order: R[][]): R[] => order.flatMap((dd, i) => (i > 0 ? dd : [...(pBefore ? [pBefore] : []), dd[0], ...(pBetween ? [pBetween] : []), ...dd.slice(1), ...(pAfter ? [pAfter] : [])]))
    const trueIn = (fromN: number, toN: number, lowPart = false): number => spans.reduce((a, sp) => { const ov = Math.min(toN, sp.b) - Math.max(fromN - 1, sp.a); return ov <= 0 ? a : a + (lowPart ? sp.lowAmt : sp.amt) * ov / (sp.b - sp.a) }, 0)
    const sd = Math.round((Date.parse(days[0]![0].date) - Date.UTC(2025, 0, 0)) / 86400000)
    const periods = ([[-40, 420], [1, 365], [-40, sd], [sd + 1, 420], [-40, sd - 1], [sd, 420], [-40, sd + 1], [sd + 2, 420], [1, 180], [181, 365]] as [number, number][]).filter(([a, b]) => a <= b)
    const want = periods.map(([a, b]) => trueIn(a, b))
    const calcP = (m: R, rs: R[]) => periods.map(([a, b]) => m.consumptionInPeriod(rs, dayOf(a), dayOf(b)))
    const eq = (x: number[], y: number[]) => x.every((n, i) => Math.abs(n - y[i]!) < 2e-3)
    const allOrders = days.length === 1 ? perms(days[0]!).map((p) => [p]) : [days, [perms(days[0]!).at(-1)!, days[1]!], [days[0]!, perms(days[1]!).at(-1)!], [perms(days[0]!).at(-1)!, perms(days[1]!).at(-1)!], [perms(days[0]!)[1]!, perms(days[1]!)[1]!]]
    for (const order of allOrders) {
      const rs = [...head, ...layout(order), ...tail]
      const [o, n] = [calcP(old, rs.map((r) => ({ ...r }))), calcP({ consumptionInPeriod }, rs)]
      const where = `Startwert ${seed}, Fall ${c} [${typo}${plain ? ', gewöhnlich ' + plain : ''}${noPrev ? ', ohne davor' : ''}${noNext ? ', ohne danach' : ''}${two ? ', zwei Tarife' : ''}]: davor ${head.map((h) => h.value)}, gespeichert ${order.map((dd) => dd.map((x: R) => `${x.oldEndValue}->${x.value}`)).join(' ; ')}, danach ${tail.map((t) => t.value)}`
      seen.cases = (seen.cases ?? 0) + 1
      if (typo !== '-') seen.typo = (seen.typo ?? 0) + 1
      // Je Zeitraum einzeln: Was 0.29.0 dort richtig hatte, bleibt.
      let changed = 0
      o.forEach((x, i) => { if (Math.abs(x - want[i]!) < 2e-3) { seen.oldRight = (seen.oldRight ?? 0) + 1; if (Math.abs(n[i]! - x) >= 2e-3) changed++ } })
      const isTrue = order.every((dd, i) => dd.every((x: R, j: number) => x === days[i]![j]))
      const message = `${where}: ${changed} Zeiträume, die 0.29.0 richtig rechnete (${o.map(r3)}), heute ${n.map(r3)}, wahr ${want.map(r3)}`
      if (changed > 0 && isTrue) {
        // Ausnahme 1: richtig gespeichert, Tippfehler genau am Rand
        assert.ok(typo.startsWith('R:'), message)
        seen.edgeTypoChanged = (seen.edgeTypoChanged ?? 0) + 1
      } else if (changed > 0) {
        // Ausnahme 2: falsch gespeichert und dazu Tippfehler, Zwischenverbrauch oder Wiedereinbau
        assert.ok(typo !== '-', message)
        seen.wrongStoredChanged = (seen.wrongStoredChanged ?? 0) + 1
        // In allen Zeiträumen richtig war 0.29.0 dort an den festen Startwerten nie. Mit anderen kommt es vereinzelt vor
        // (1 von 54.530 in der Durchsicht): der eine Tag harmlos anders gespeichert, am Rand des nächsten ein Tippfehler.
        // Das ist der Sache nach Ausnahme 1; `richtig gespeichert` gilt hier über alle Tage zusammen.
        assert.ok(!eq(o, want), message)
      }
      if (isTrue) seen.trueStored = (seen.trueStored ?? 0) + 1
      if (typo.startsWith('R:')) seen.edgeTypo = (seen.edgeTypo ?? 0) + 1
      if (plain !== '') seen.plain = (seen.plain ?? 0) + 1
      if (eq(n, want) && !eq(o, want)) seen.improved = (seen.improved ?? 0) + 1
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
  // Der Lauf trifft, wofür er gebaut ist, und er heilt auch etwas.
  assert.ok((total.oldRight ?? 0) > 100000 && (total.trueStored ?? 0) > 4000 && (total.typo ?? 0) > 5000 && (total.edgeTypo ?? 0) > 5000 && (total.plain ?? 0) > 5000 && (total.twoTariffs ?? 0) > 2000 && (total.improved ?? 0) > 300, JSON.stringify(total))
  // Die Ausnahmen bleiben selten (die Startwerte stehen fest, die Zahlen also auch; die Grenzen lassen wenig Luft).
  assert.ok((total.edgeTypoChanged ?? 0) <= EDGE_TYPO_MAX && (total.wrongStoredChanged ?? 0) <= WRONG_STORED_MAX, JSON.stringify(total))
})
