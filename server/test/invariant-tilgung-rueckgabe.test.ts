// Invarianten zur Rückgabe mit genanntem Monat (#1532, rentAllocation.ts) über zufällige Mietverhältnisse mit festem
// Startwert. Die Beispiele mit Sollwerten von Hand stehen in rentAllocation.test.ts. Mehr Startwerte mit INV_FROM/INV_TO.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { monthSoll, type SollComponent } from '../../shared/monthRate.ts'
import { allocateRentPayments, type AllocationPayment, type AllocationSlice } from '../src/rentAllocation.ts'
import type { SnapshotTenancy } from '../src/snapshot.ts'
import { allocateRentPayments as allocateBefore } from '../testing/rentAllocationMain.ts'
import { addMonths, monthsBetween, randomRentStock, rentPayment } from '../testing/rentStock.ts'
import { makeRng } from '../../shared/testing/random.ts'

const FROM = Number(process.env.INV_FROM ?? 1)
const TO = Number(process.env.INV_TO ?? 400)
const seeds = (): number[] => Array.from({ length: TO - FROM + 1 }, (_, k) => FROM + k)
const COMPONENTS: readonly SollComponent[] = ['prepayment', 'heatingPrepayment', 'baseRent', 'flatRate', 'parkingRent']
// Die Forderung eines Monats: das Soll, ein negatives als 0
const claim = (t: SnapshotTenancy, m: string, c: SollComponent): number => Math.max(0, monthSoll(t, m)[c])
const claimTotal = (t: SnapshotTenancy, m: string): number => COMPONENTS.reduce((a, c) => a + claim(t, m, c), 0)
const isRent = (p: AllocationPayment): boolean => (p.kind ?? 'rent') === 'rent'
const pad = (n: number): string => String(n).padStart(2, '0')
const daysIn = (m: string): number => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).getUTCDate()
const addDays = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
const shuffled = <T>(list: readonly T[], rnd: () => number): T[] => {
  const out = [...list]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1))
    const a = out[i], b = out[j]
    if (a !== undefined && b !== undefined) { out[i] = b; out[j] = a }
  }
  return out
}
const monthsOf = (t: SnapshotTenancy): string[] => monthsBetween(t.start.slice(0, 7), t.end?.slice(0, 7) ?? addMonths(t.start.slice(0, 7), 30))

// Ohne genannten Monat an einer Rückgabe bleibt jede Tilgung, wie sie vor #1532 war, auch mit Rückgaben am Tag einer Miete.
// Verglichen wird mit dem festen Stand von `main` vor der Änderung, nicht mit derselben Funktion.
test('#1532: ohne Monat an einer Rückgabe tilgt jedes Mietkonto wie zuvor, auch mit Miete und Rückgabe am selben Tag', () => {
  let sameDay = 0
  for (const seed of seeds()) {
    const stock = randomRentStock(makeRng(seed))
    const rnd = makeRng(seed + 50_000)
    const extra: AllocationPayment[] = []
    for (const [k, p] of stock.payments.entries()) {
      if (!isRent(p) || p.amountCents <= 0 || rnd() > 0.15) continue
      // Rückgabe des ganzen Betrags oder eines Teils, am Tag der Miete; Kennung mal davor, mal danach
      extra.push(rentPayment(`${rnd() < 0.5 ? '0' : 'z'}r${k}`, p.date, -(rnd() < 0.7 ? p.amountCents : 1 + Math.floor(rnd() * p.amountCents))))
      sameDay++
    }
    const payments = [...stock.payments, ...extra]
    assert.ok(payments.every((p) => p.amountCents >= 0 || p.designatedMonth === undefined), `Startwert ${seed}: eine Rückgabe nennt einen Monat`)
    assert.deepEqual(allocateRentPayments(stock.tenancy, payments), allocateBefore(stock.tenancy, payments), `Startwert ${seed}`)
  }
  assert.ok(sameDay > 300, `nur ${sameDay} Rückgaben am selben Tag`)
})

// Eigene, einfache Rechnung: Jede Miete nennt ihren Monat und beträgt genau dessen Soll, jede Rückgabe nennt ihren Monat
// und beträgt genau ihre Miete. Dann ist ein Monat bezahlt, wenn seine Miete nicht zurückging oder neu gezahlt wurde, sonst
// offen; mehr braucht es nicht. Krumm sind die Bestände selbst: Staffeln (auch auf 0), angebrochene Monate, Ende mitten im
// Monat, Stellplatz, Heizvorauszahlung, Schaltjahr, Rückgabe am selben Tag, nach späteren Mieten und über den Jahreswechsel.
test('#1532: je Miete ein Monat, je Rückgabe ein Monat: offen sind genau die zurückgegangenen und nicht neu gezahlten Monate', () => {
  const seen = { returned: 0, sameDay: 0, afterLater: 0, repaid: 0, twice: 0, acrossYears: 0 }
  for (const seed of seeds()) {
    const rnd = makeRng(seed)
    const { tenancy } = randomRentStock(rnd)
    const payments: AllocationPayment[] = []
    const expected = new Map<string, boolean>() // Monat -> bezahlt
    const paidOn = new Map<string, string>()
    let n = 0
    const id = (): string => `p${pad(Math.floor(rnd() * 100))}-${n++}`
    const months = monthsOf(tenancy).filter((m) => claimTotal(tenancy, m) > 0)
    for (const m of months) {
      // Am 29. Februar eines Schaltjahrs, am Monatsende, oder irgendwann im Monat
      const day = `${m}-${pad(rnd() < 0.2 ? daysIn(m) : 1 + Math.floor(rnd() * daysIn(m)))}`
      payments.push(rentPayment(id(), day, claimTotal(tenancy, m), { designatedMonth: m }))
      expected.set(m, true)
      paidOn.set(m, day)
    }
    const lastPaid = [...paidOn.values()].reduce((a, b) => (a > b ? a : b), '')
    for (const m of months) {
      if (rnd() > 0.25) continue
      const paid = paidOn.get(m) ?? assert.fail(`Startwert ${seed}: ${m} ohne Zahlung`)
      const roll = rnd()
      // Am selben Tag, ein paar Tage später, oder erst nach späteren Mieten (bis 70 Tage)
      const back = roll < 0.35 ? paid : addDays(paid, roll < 0.6 ? 1 + Math.floor(rnd() * 5) : 6 + Math.floor(rnd() * 65))
      payments.push(rentPayment(id(), back, -claimTotal(tenancy, m), { designatedMonth: m }))
      expected.set(m, false)
      seen.returned++
      if (back === paid) seen.sameDay++
      if (payments.some((p) => p.amountCents > 0 && p.date > paid && p.date <= back)) seen.afterLater++
      if (back.slice(0, 4) !== paid.slice(0, 4)) seen.acrossYears++
      if (rnd() < 0.4) {
        // Neu gezahlt, frühestens am Folgetag, mit Monat
        const again = addDays(back, 1 + Math.floor(rnd() * 40))
        payments.push(rentPayment(id(), again, claimTotal(tenancy, m), { designatedMonth: m }))
        expected.set(m, true)
        seen.repaid++
        if (rnd() < 0.3) {
          // und noch einmal zurück, auch am selben Tag
          payments.push(rentPayment(id(), rnd() < 0.5 ? again : addDays(again, 1 + Math.floor(rnd() * 20)), -claimTotal(tenancy, m), { designatedMonth: m }))
          expected.set(m, false)
          seen.twice++
        }
      }
    }
    for (const input of [payments, shuffled(payments, rnd)]) {
      const slices = allocateRentPayments(tenancy, input)
      for (const m of months) for (const c of COMPONENTS) {
        const got = slices.filter((s) => s.month === m && s.component === c).reduce((a, s) => a + s.cents, 0)
        assert.equal(got, expected.get(m) ? claim(tenancy, m, c) : 0, `Startwert ${seed}, ${m} ${c} (letzte Miete am ${lastPaid})`)
      }
      // Kein Teil ohne Forderung und keiner in einem fremden Monat: Jede Rückgabe traf genau ihre Miete
      for (const s of slices) {
        const p = input.find((x) => x.id === s.paymentId) ?? assert.fail(`Startwert ${seed}: Teil ohne Zahlung`)
        assert.equal(s.month, p.designatedMonth, `Startwert ${seed}: ${JSON.stringify(s)}`)
      }
    }
  }
  for (const [name, count] of Object.entries(seen)) assert.ok(count >= 40, `${name}: nur ${count} Fälle`)
})

// Beliebige Bestände (Teilzahlungen, Überzahlungen, Zahlungen vor Beginn und nach Auszug, Monat außerhalb), ein Teil der
// Rückgaben nennt einen Monat. Geprüft wird, was unabhängig von der Tilgung der Mieten gilt.
test('#1532: Rückgabe mit Monat in beliebigen Beständen: Summe je Zahlung, nie unter 0 und nie über dem Soll, Eingabefolge gleich', () => {
  let named = 0
  for (const seed of seeds()) {
    const stock = randomRentStock(makeRng(seed))
    const rnd = makeRng(seed + 90_000)
    const months = monthsOf(stock.tenancy)
    const pick = (): string => months[Math.floor(rnd() * months.length)] ?? assert.fail('kein Monat')
    const payments = stock.payments.map((p) => {
      if (!isRent(p) || p.amountCents >= 0 || rnd() > 0.7) return p
      named++
      // Meist der Monat der Rückgabe oder der davor, sonst irgendeiner des Mietverhältnisses, selten einer davor
      const roll = rnd()
      return { ...p, designatedMonth: roll < 0.45 ? p.date.slice(0, 7) : roll < 0.75 ? addMonths(p.date.slice(0, 7), -1) : roll < 0.95 ? pick() : addMonths(stock.tenancy.start.slice(0, 7), -2) }
    })
    const slices = allocateRentPayments(stock.tenancy, payments)
    assert.deepEqual(allocateRentPayments(stock.tenancy, shuffled(payments, rnd)), slices, `Startwert ${seed}: Eingabefolge`)
    const byPayment = new Map<string, AllocationSlice[]>()
    for (const s of slices) byPayment.set(s.paymentId, [...(byPayment.get(s.paymentId) ?? []), s])
    for (const p of payments) {
      const own = byPayment.get(p.id) ?? []
      assert.equal(own.reduce((a, s) => a + s.cents, 0), isRent(p) ? p.amountCents : 0, `Startwert ${seed}, Zahlung ${p.id}`)
      for (const s of own) assert.ok(s.cents !== 0 && Math.sign(s.cents) === Math.sign(p.amountCents), `Startwert ${seed}: ${JSON.stringify(s)}`)
    }
    // Stand je Monat und Bestandteil nach jedem Tag: zwischen 0 und dem Soll
    const state = new Map<string, number>()
    const days = [...new Set(slices.map((s) => s.paidOn))].sort()
    for (const day of days) {
      for (const s of slices) if (s.paidOn === day && s.month !== null) state.set(`${s.month}|${s.component}`, (state.get(`${s.month}|${s.component}`) ?? 0) + s.cents)
      for (const [key, cents] of state) {
        const [m = '', c = ''] = key.split('|')
        const soll = COMPONENTS.includes(c as SollComponent) ? claim(stock.tenancy, m, c as SollComponent) : 0
        assert.ok(cents >= 0 && cents <= soll, `Startwert ${seed}, ${day}: ${key} steht bei ${cents}, Soll ${soll}`)
      }
    }
  }
  assert.ok(named > 150, `nur ${named} Rückgaben mit Monat`)
})

// Eigener Rechner: Jede Rückgabe mit Monat streicht eine Zahlung (oder den Teil davon), dann verteilt der feste Stand von
// `main` vor #1532 die übrigen neu. Verglichen wird nach jedem Tag: Vor ihrem Tag wirkt eine Rückgabe nicht. Bestände mit
// Überzahlung und Erstattung, doppelter Miete, einer Zahlung über zwei Monate, Teilzahlungen, mit und ohne Monat.
test('#1532: Rückgabe mit Monat: nach jedem Tag verteilt wie mit gestrichener Zahlung', () => {
  const seen = { over: 0, refund: 0, twice: 0, twoMonths: 0, part: 0, unnamedRent: 0, unnamedBack: 0, afterLater: 0, rest: 0, exactUnnamed: 0, brokenSame: 0 }
  for (const seed of seeds()) {
    const rnd = makeRng(seed + 130_000)
    const { tenancy } = randomRentStock(rnd)
    const months = monthsOf(tenancy).filter((m) => claimTotal(tenancy, m) > 0).slice(0, 14)
    const payments: AllocationPayment[] = []
    const used = new Set<string>() // Tage der Zahlungen: je Tag eine, damit `reversesPaidOn` sie eindeutig nennt
    let n = 0
    const add = (day: string, cents: number, month: string | undefined): AllocationPayment | null => {
      if (cents === 0 || (cents > 0 && used.has(day))) return null
      if (cents > 0) used.add(day)
      const p = rentPayment(`p${pad(Math.floor(rnd() * 100))}-${n++}`, day, cents, month === undefined ? {} : { designatedMonth: month })
      payments.push(p)
      return p
    }
    for (const m of months) {
      const soll = claimTotal(tenancy, m)
      const named = rnd() < 0.6
      if (!named) seen.unnamedRent++
      const roll = rnd()
      const surplus = 100 + Math.floor(rnd() * 10_000)
      const next = claimTotal(tenancy, addMonths(m, 1))
      const cents = roll < 0.5 ? soll : roll < 0.65 ? soll + surplus : roll < 0.75 ? soll + next : roll < 0.85 ? Math.max(1, Math.floor(soll * rnd())) : soll
      const day = `${m}-${pad(1 + Math.floor(rnd() * daysIn(m)))}`
      // Vor einer Miete ohne Monat manchmal ein Teil, der den Monat nennt: Die Rückgabe gehört trotzdem zum genauen Betrag
      if (!named && rnd() < 0.4) add(`${m}-01`, Math.max(1, Math.floor(soll * rnd() * 0.8)), m)
      const paid = add(day, cents, named ? m : undefined)
      if (paid === null) continue
      const second = roll >= 0.85 ? add(addDays(day, 1 + Math.floor(rnd() * 9)), soll, named ? m : undefined) : null
      if (roll >= 0.5 && roll < 0.65) seen.over++
      else if (roll >= 0.65 && roll < 0.75) seen.twoMonths++
      else if (roll >= 0.75 && roll < 0.85) seen.part++
      else if (second) seen.twice++
      if (rnd() > 0.4) continue
      const refund = roll >= 0.5 && roll < 0.65 && rnd() < 0.6
      if (refund) seen.refund++
      const later = rnd() < 0.5 ? Math.floor(rnd() * 8) : 20 + Math.floor(rnd() * 60)
      if (later >= 20) seen.afterLater++
      const month = rnd() < 0.85 ? m : undefined
      if (month === undefined) seen.unnamedBack++
      // Manchmal ging von der Zahlung vorher schon ein Teil zurück, und eine weitere ohne Monat ist genau so hoch wie ihr Rest
      if (cents > 500 && rnd() < 0.3) {
        const part = 1 + Math.floor(rnd() * (cents - 1) * 0.3)
        const from = second?.date ?? day
        if (add(addDays(from, 1), cents - part, undefined)) {
          add(addDays(from, 2), -part, m)
          add(addDays(from, 3 + Math.floor(rnd() * 20)), -(cents - part), m)
          continue
        }
      }
      add(addDays(second?.date ?? day, later), -(refund ? surplus : rnd() < 0.1 ? cents + 300 : cents), month)
    }
    const rank = (p: AllocationPayment): number => (p.amountCents > 0 ? 1 : p.designatedMonth === undefined ? 0 : 2)
    const ordered = [...payments].sort((a, b) => (a.date !== b.date ? (a.date < b.date ? -1 : 1) : rank(a) - rank(b) || (a.id < b.id ? -1 : 1)))
    const slices = allocateRentPayments(tenancy, shuffled(payments, rnd))
    for (const p of payments) assert.equal(slices.filter((s) => s.paymentId === p.id).reduce((a, s) => a + s.cents, 0), p.amountCents, `Startwert ${seed}, Zahlung ${p.id}`)
    const table = (list: readonly AllocationSlice[]): Record<string, number> => {
      const sums = new Map<string, number>()
      for (const s of list) sums.set(`${s.month} ${s.component}`, (sums.get(`${s.month} ${s.component}`) ?? 0) + s.cents)
      return Object.fromEntries([...sums].filter(([, cents]) => cents !== 0).sort(([a], [b]) => (a < b ? -1 : 1)))
    }
    let current: AllocationPayment[] = []
    for (const [i, p] of ordered.entries()) {
      const month = p.designatedMonth
      if (p.amountCents > 0 || typeof month !== 'string') current.push(p)
      else {
        let rest = -p.amountCents
        while (rest > 0) {
          const now = allocateBefore(tenancy, current)
          const choices = current.filter((x) => x.amountCents > 0).map((x) => {
            const own = now.filter((s) => (s.reversesPaidOn ?? s.paidOn) === x.date)
            return { x, left: own.reduce((a, s) => a + s.cents, 0), covers: own.filter((s) => s.month === month).reduce((a, s) => a + s.cents, 0) > 0 }
          }).filter((c) => c.left > 0)
          const first = choices.filter((c) => c.x.designatedMonth === month)
          // Der genaue Betrag geht vor, darunter eine Zahlung, von der noch nichts zurückging, dann der genannte Monat; ohne beides zählt nur, wer den Monat getilgt hat
          const score = (c: (typeof choices)[number]): number => (c.left !== rest ? 0 : c.left === payments.find((p) => p.id === c.x.id)?.amountCents ? 4 : 2) + (first.includes(c) ? 1 : 0)
          const [best] = choices.filter((c) => first.includes(c) || c.covers).sort((a, b) => score(b) - score(a) || (a.x.date > b.x.date ? -1 : 1))
          if (best?.left === rest && choices.some((c) => c.left === rest && (first.includes(c) || c.covers) && c.left !== payments.find((p) => p.id === c.x.id)?.amountCents && score(c) < score(best))) seen.brokenSame++
          if (best && first.length > 0 && !first.includes(best)) seen.exactUnnamed++
          if (best === undefined) {
            // Als Rückgabe ohne Monat, hinter allem, was bis dahin gilt: mit dem Folgetag, sonst käme sie dort vor die Zahlungen des Tages
            current.push(rentPayment(p.id, addDays(p.date, 1), -rest))
            seen.rest++
            break
          }
          const take = Math.min(rest, best.left)
          current = current.map((x) => (x === best.x ? { ...x, amountCents: x.amountCents - take } : x))
          rest -= take
        }
      }
      if (ordered[i + 1]?.date === p.date) continue
      assert.deepEqual(table(slices.filter((s) => s.paidOn <= p.date)), table(allocateBefore(tenancy, current)), `Startwert ${seed}, Stand ${p.date}`)
    }
  }
  for (const [name, count] of Object.entries(seen)) assert.ok(count >= 40, `${name}: nur ${count} Fälle`)
})

// Eine Zahlung ohne Monat und ihre Rückgabe über genau ihren Betrag, die einen von ihr getilgten Monat nennt: Danach steht jeder Monat,
// als hätte es beide nie gegeben, auch wenn andere Zahlungen denselben Monat nennen.
test('#1532: Eine Zahlung ohne Monat und ihre Rückgabe mit Monat: wie nie gewesen', () => {
  const seen = { cases: 0, otherNames: 0, twoMonths: 0 }
  for (const seed of seeds()) {
    const stock = randomRentStock(makeRng(seed))
    const rnd = makeRng(seed + 170_000)
    const months = monthsOf(stock.tenancy).filter((m) => claimTotal(stock.tenancy, m) > 0).slice(0, 14)
    const month = months[Math.floor(rnd() * months.length)]
    if (month === undefined) continue
    const day = `${month}-${pad(1 + Math.floor(rnd() * daysIn(month)))}`
    // Eine Rückgabe ohne Monat nach der Zahlung träfe sie selbst; davor darf sie stehen
    const base = stock.payments.filter((p) => isRent(p) && (p.amountCents > 0 || p.date < day)).map((p) => (rnd() < 0.5 && p.amountCents > 0 ? { ...p, designatedMonth: p.date.slice(0, 7) } : p))
    if (rnd() < 0.6) base.push(rentPayment('teil', `${month}-01`, 1 + Math.floor(rnd() * claimTotal(stock.tenancy, month)), { designatedMonth: month }))
    const cents = Math.max(1, Math.floor(claimTotal(stock.tenancy, month) * (0.3 + rnd() * 1.5)))
    if (base.some((p) => Math.abs(p.amountCents) === cents)) continue
    const paid = rentPayment('ohne', day, cents)
    const until = addDays(day, Math.floor(rnd() * 60))
    const covered = [...new Set(allocateBefore(stock.tenancy, [...base, paid].filter((p) => p.date <= until)).filter((s) => s.paymentId === 'ohne' && s.month !== null).map((s) => String(s.month)))]
    const named = covered[Math.floor(rnd() * covered.length)]
    if (named === undefined) continue
    seen.cases++
    if (covered.length > 1) seen.twoMonths++
    if (base.some((p) => p.designatedMonth === named && p.date <= until)) seen.otherNames++
    const table = (list: readonly AllocationSlice[]): Record<string, number> => {
      const sums = new Map<string, number>()
      for (const s of list) sums.set(`${s.month} ${s.component}`, (sums.get(`${s.month} ${s.component}`) ?? 0) + s.cents)
      return Object.fromEntries([...sums].filter(([, c]) => c !== 0).sort(([a], [b]) => (a < b ? -1 : 1)))
    }
    const slices = allocateRentPayments(stock.tenancy, shuffled([...base, paid, rentPayment('zurueck', until, -cents, { designatedMonth: named })], rnd))
    assert.deepEqual(table(slices), table(allocateBefore(stock.tenancy, base)), `Startwert ${seed}, ${named}`)
  }
  for (const [name, count] of Object.entries(seen)) assert.ok(count >= 40, `${name}: nur ${count} Fälle`)
})
