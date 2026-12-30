// Vorwegabzug für Gewerbe mit Umbau und mit Einheiten, die zeitweise außerhalb der Abrechnung liegen (#1422): jede Position gegen
// den unabhängigen Rechner (testing/dayByDay.ts), der die Tage einzeln zählt und weder Abschnitte noch Töpfe des Kerns kennt.
// Zufallsbestände mit zwei bis vier Einheiten: Wechsel zwischen Wohnen und Gewerbe an beliebigen Tagen, Nutzungswechsel in jede
// Richtung, Einheiten ohne Fläche, Eigennutzung mit und ohne Personenzahl, Mieter mit 0 Personen, Überschneidungen,
// abweichende Zeiträume und Schaltjahre. Mehr Startwerte mit INV_TO.
// Der zweite Test kennt keine Regel: Liegt ein Umbau einen Tag später oder erst am letzten Tag, darf sich kein Betrag sprunghaft ändern (#1468, #1591). Er fände auch
// eine Topfregel, die Kern und Rechner gleich falsch hätten.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement, type AllocationTrace } from '../src/calc.ts'
import { snapshotFor } from '../src/snapshot.ts'
import { CONVERSION_PROPERTY, conversionStock, roomConversionStock } from '../testing/conversionStock.ts'
import { dayByDay, eachDay, holdersOn, isDwellingIn, kindOn, personsOn, usageOn } from '../testing/dayByDay.ts'
import { addDays } from '../../shared/time/day.ts'

const SEEDS = Number(process.env.INV_TO ?? 600)

for (const [what, stockOf] of [['', conversionStock], [', mit Zimmern', roomConversionStock]] as const) test(`Vorwegabzug mit Umbau und Zeit außerhalb${what}: jede Position wie Tag für Tag gerechnet (#1422, #1468)`, () => {
  const seen = { compared: 0, converted: 0, outside: 0, none: 0 }
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { source, period } = stockOf(seed)
    const snapshot = snapshotFor(source, CONVERSION_PROPERTY, period)
    const traces: AllocationTrace[] = []
    computeSettlement(snapshot, { onAllocation: (t) => traces.push(t) })
    const tenants = new Set(snapshot.tenancies.map((t) => t.id))
    for (const item of snapshot.costItems) {
      const trace = traces.find((t) => t.costItemId === item.id) ?? assert.fail('keine Verteilung')
      if (trace.forced) { seen.none++; continue }
      const own = dayByDay(snapshot, item)
      if (own.kind !== 'shares') assert.fail(`Startwert ${seed}, ${item.id}: Der Rechner findet keine Basis, der Kern verteilt`)
      seen.compared++
      if (snapshot.units.some((u) => (u.kindChanges ?? []).length > 0)) seen.converted++
      if (snapshot.units.some((u) => eachDay(period.from, period.to).some((d) => usageOn(u, d) === 'ausgenommen'))) seen.outside++
      for (const recipient of new Set([...own.exact.keys(), ...trace.lines.map((l) => l.recipient)])) {
        if (own.overlap && !tenants.has(recipient)) continue
        const got = trace.lines.find((l) => l.recipient === recipient)?.exact ?? 0
        assert.ok(Math.abs(got - (own.exact.get(recipient) ?? 0)) < 1e-4, `Startwert ${seed}, ${item.id}: ${recipient} trägt im Kern ${got} ct, Tag für Tag gerechnet ${own.exact.get(recipient) ?? 0} ct\n${JSON.stringify(source.units)}\n${JSON.stringify(source.tenancies.map((t) => [t.id, t.start, t.end, t.persons]))}`)
      }
    }
  }
  assert.ok(seen.compared > SEEDS && seen.converted > SEEDS / 2 && seen.outside > SEEDS / 2 && seen.none > 0, JSON.stringify(seen))
})

// Wie viele Tage eine Seite (Läden oder übrige Einheiten) mindestens trägt: Auf so viele Tage verteilt sich ihr Betrag, also ist ein Tag
// höchstens ein solcher Teil. Beim Schlüssel nach Geräten je Zeit zwischen zwei Tagen, an denen eine der übrigen Einheiten kommt oder
// geht. Eine Seite, die es nur an wenigen Tagen gibt oder die nur an wenigen trägt, darf sich an einem Tag entsprechend mehr ändern.
function fewestCarryingDays(snapshot: ReturnType<typeof snapshotFor>, item: ReturnType<typeof snapshotFor>['costItems'][number], days: readonly string[]): number {
  const units = snapshot.units
  type U = (typeof units)[number]
  const counts: number[] = []
  for (const shops of [true, false]) {
    const isIn = (u: U, d: string): boolean => usageOn(u, d) !== 'ausgenommen'
    const on = (u: U, d: string): boolean => isIn(u, d) && (kindOn(u, d) === 'gewerbe') === shops
    const persons = (u: U, d: string): number => holdersOn(snapshot, item, u, d).reduce((a, h) => a + (h.tenancy ? personsOn(h.tenancy, d) : h.recipient === 'selfUse' ? u.selfPersons ?? 0 : isDwellingIn(snapshot, u, days) ? 1 : 0), 0)
    const hasDevice = (u: U, d: string): boolean => (snapshot.equipment ?? []).some((e) => e.unitId === u.id && (e.installedOn ?? '') <= d && (!e.removedOn || d <= e.removedOn))
    const carries = (u: U, d: string): boolean => (item.key === 'units' ? true : shops || item.key === 'area' ? u.areaM2 > 0 : item.key === 'persons' ? persons(u, d) > 0 : hasDevice(u, d))
    counts.push(days.filter((d) => units.some((u) => on(u, d))).length, days.filter((d) => units.some((u) => on(u, d) && u.areaM2 === 0)).length)
    let run = 0
    days.forEach((d, i) => {
      const y = days[i - 1]
      if (!shops && item.key === 'devices' && y !== undefined && units.some((u) => isIn(u, y) !== isIn(u, d) && on(u, y) !== on(u, d))) { counts.push(run); run = 0 }
      if (units.some((u) => on(u, d) && carries(u, d))) run++
    })
    counts.push(run)
  }
  return Math.min(...counts.filter((n) => n > 0))
}

// An wie vielen Tagen es jede Seite mindestens gibt, drinnen oder außerhalb: Darauf verteilt sich ihr Betrag (#1591). Haben alle Einheiten eine
// Fläche, ist ein Tag höchstens so ein Teil, auch wenn auf der Seite nur an einem einzigen Tag jemand etwas trägt. Nach Geräten gilt das,
// wenn jedes Gerät den ganzen Zeitraum eingebaut ist. Die Grenze oben bleibt für eines, das nur wenige Tage da ist: In seiner Zeit zählen nur diese Gerätetage.
function fewestSideDays(snapshot: ReturnType<typeof snapshotFor>, days: readonly string[]): number {
  const units = snapshot.units.filter((u) => days.some((d) => usageOn(u, d) !== 'ausgenommen'))
  const open = days.filter((d) => units.some((u) => usageOn(u, d) !== 'ausgenommen'))
  return Math.min(...[true, false].map((shops) => open.filter((d) => units.some((u) => (kindOn(u, d) === 'gewerbe') === shops)).length).filter((n) => n > 0))
}

// Wie viel mehr ein Tag einer Seite wiegt als ihr mittlerer, aus Fläche, Personen, Geräten oder Zahl der Einheiten dieses Bestands: Die Seite teilt
// nach Gewicht mal Tagen, also verschiebt ein schwerer Tag entsprechend mehr. Ein Tag, den niemand trägt, zählt nicht. Nach Geräten gilt das Mittel
// jeder Zeit zwischen zwei Wechseln der Einheiten, denn jede teilt für sich.
function heaviestDay(snapshot: ReturnType<typeof snapshotFor>, item: ReturnType<typeof snapshotFor>['costItems'][number], days: readonly string[]): number {
  const units = snapshot.units.filter((u) => days.some((d) => usageOn(u, d) !== 'ausgenommen'))
  type U = (typeof units)[number]
  let most = 1
  for (const shops of [true, false]) {
    const weight = (u: U, d: string): number => {
      if (item.key === 'units') return 1
      if (shops || item.key === 'area') return u.areaM2
      if (item.key === 'devices') return (snapshot.equipment ?? []).filter((e) => e.unitId === u.id && (e.installedOn ?? '') <= d && (!e.removedOn || d <= e.removedOn)).reduce((a, e) => a + e.quantity, 0)
      return usageOn(u, d) === 'ausgenommen' ? 1 : holdersOn(snapshot, item, u, d).reduce((a, h) => a + (h.tenancy ? personsOn(h.tenancy, d) : h.recipient === 'selfUse' ? u.selfPersons ?? 0 : 1), 0)
    }
    let run: number[] = []
    let last = ''
    const close = (): void => { if (run.length > 0) most = Math.max(most, Math.max(...run) / (run.reduce((a, n) => a + n, 0) / run.length)); run = [] }
    for (const d of days) {
      const here = units.filter((u) => (kindOn(u, d) === 'gewerbe') === shops)
      const inside = here.filter((u) => usageOn(u, d) !== 'ausgenommen')
      const now = !shops && item.key === 'devices' ? units.filter((u) => usageOn(u, d) !== 'ausgenommen').map((u) => u.id).join() : ''
      if (now !== last) { close(); last = now }
      if (inside.some((u) => weight(u, d) > 0)) run.push((!shops && item.key === 'devices' ? inside : here).reduce((a, u) => a + weight(u, d), 0))
    }
    close()
  }
  return most
}

for (const [what, withArea] of [['einen Tag später', false], ['einen Tag später oder erst am letzten Tag, jede Einheit mit Fläche, jedes Gerät das ganze Jahr (#1591)', true]] as const) test(`Umbau ${what}: Kein Betrag ändert sich um mehr als die Größe eines Tages, bei jedem Schlüssel (#1468)`, () => {
  const seen: Record<string, number> = { area: 0, units: 0, persons: 0, devices: 0 }
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { source: drawn, period } = conversionStock(seed)
    const source = withArea ? { ...drawn, units: drawn.units.map((u) => ({ ...u, areaM2: u.areaM2 || 40 })), equipment: (drawn.equipment ?? []).map((e) => ({ ...e, installedOn: '2015-01-01', removedOn: null })) } : drawn
    const run = (src: typeof source) => {
      const snapshot = snapshotFor(src, CONVERSION_PROPERTY, period)
      const traces: AllocationTrace[] = []
      computeSettlement(snapshot, { onAllocation: (t) => traces.push(t) })
      return { snapshot, traces }
    }
    const days = eachDay(period.from, period.to)
    const before = run(source)
    for (const unit of source.units) {
      const change = unit.kindChanges?.[0]
      if (!change) continue
      const moved = (kindChanges: typeof unit.kindChanges) => run({ ...source, units: source.units.map((u) => (u.id === unit.id ? { ...u, kindChanges } : u)) })
      for (const [first, after] of [[before, moved([{ ...change, from: addDays(change.from, 1) }])], ...(withArea ? [[moved([]), moved([{ ...change, from: period.to }])] as const] : [])] as const) {
        for (const item of before.snapshot.costItems) {
          const [a, b] = [first, after].map((x) => x.traces.find((t) => t.costItemId === item.id) ?? assert.fail('keine Verteilung'))
          if (!a || !b || a.forced || b.forced) continue
          const few = Math.min(...[first, after].map((x) => (withArea ? fewestSideDays(x.snapshot, days) : fewestCarryingDays(x.snapshot, item, days))))
          const heavy = Math.max(...[first, after].map((x) => heaviestDay(x.snapshot, item, days)))
          for (const recipient of new Set([...a.lines, ...b.lines].map((l) => l.recipient))) {
            const [x, y] = [a, b].map((t) => t.lines.find((l) => l.recipient === recipient)?.exact ?? 0) as [number, number]
            // Zwei Tagesteile, weil der Tag auf einer Seite wegfällt und auf der anderen dazukommt, und zwei so schwer wie der schwerste Tag.
            assert.ok(Math.abs(x - y) <= ((2 + 2 * heavy) * Math.abs(item.amountCents)) / few,
              `Startwert ${seed}, ${item.id}, ${unit.id} ab ${change.from} oder verschoben: ${recipient} ${x} oder ${y} ct, bei mindestens ${few} Tagen der Seite`)
          }
          seen[item.key] = (seen[item.key] ?? 0) + 1
        }
      }
    }
  }
  for (const [key, n] of Object.entries(seen)) assert.ok(n > SEEDS / 2, `${key}: nur ${n} Vergleiche`)
})

test('Vorwegabzug mit Umbau: Eine Wohnung in zwei gleiche Zimmer geteilt ändert für niemanden etwas, und der Abzug beim Betriebsstrom folgt seiner Stromrechnung', () => {
  let [rooms, power] = [0, 0]
  for (let seed = 1; seed <= 1500; seed++) {
    const { source, period } = conversionStock(seed)
    const sharesOf = (s: typeof source): Map<string, number> => {
      const result = computeSettlement(snapshotFor(s, CONVERSION_PROPERTY, period))
      const out = new Map<string, number>()
      const put = (key: string, cents: number): void => { out.set(key, (out.get(key) ?? 0) + cents) }
      for (const st of result.statements) for (const row of st.rows) put(`${row.costItemId}|${st.tenancyId.split('#')[0]}`, row.shareCents)
      for (const row of result.landlord.rows) for (const part of row.landlordParts ?? []) put(`${row.costItemId}|${part.reason}`, part.cents)
      return out
    }
    const same = (a: Map<string, number>, b: Map<string, number>, slack: number, what: string): void => {
      for (const key of new Set([...a.keys(), ...b.keys()])) assert.ok(Math.abs((a.get(key) ?? 0) - (b.get(key) ?? 0)) <= slack, `Startwert ${seed}, ${what}, ${key}: ${a.get(key)} und ${b.get(key)}`)
    }
    // Nach Fläche und Einheiten: „u0“ als Wohnung mit zwei gleichen Zimmern, jedes mit demselben Mietverhältnis.
    const flat = source.units[0] ?? assert.fail('keine Einheit')
    const items = source.costItems.filter((x) => x.key === 'area' || x.key === 'units')
    const split = { ...source, costItems: items,
      units: [...source.units.map((u) => (u.id === flat.id ? { ...u, participates: false, selfUsed: false, usageChanges: [] } : u)), ...['a', 'b'].map((r) => ({ ...flat, kind: undefined, kindChanges: undefined, id: `${flat.id}${r}`, name: r, parentUnitId: flat.id, areaM2: flat.areaM2 / 2 }))],
      tenancies: source.tenancies.flatMap((t) => (t.unitId === flat.id ? ['a', 'b'].map((r) => ({ ...t, id: `${t.id}#${r}`, unitId: `${flat.id}${r}` })) : [t])) }
    if (flat.areaM2 > 0) { same(sharesOf({ ...source, costItems: items }), sharesOf(split), 2, 'Zimmer'); rooms++ }
    // Allgemeinstrom 1.000 € mit Vorwegabzug nach Fläche, davon 400 € als Betriebsstrom der Heizung abgezogen: überall 40 % zurück.
    const bill = { ...items[0], id: 'strom', category: 'Beleuchtung/Allgemeinstrom', amountCents: 100000 } as typeof items[number]
    const { commercialShare: _share, ...plain } = bill
    const both = sharesOf({ ...source, costItems: [bill, { ...plain, id: 'abzug', amountCents: -40000, operatingPower: 'deduction', operatingPowerGeneralId: 'strom' } as typeof bill] })
    const part = (id: string, factor: number) => new Map([...both].filter(([k]) => k.startsWith(`${id}|`)).map(([k, c]) => [k.slice(id.length + 1), c * factor]))
    same(part('strom', -0.4), part('abzug', 1), 1.5, 'Betriebsstrom')
    power++
  }
  assert.ok(rooms > 700 && power === 1500, `${rooms}, ${power}`)
})
