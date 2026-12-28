// Eigene Heizkostenabrechnung: **Der Verbrauch einer Wohnung bleibt erhalten, und was die Nachbarn zahlen, hängt nicht davon
// ab, wer in der Wohnung wohnt** (#1425, #1426). Über Zufallsbestände, gegen eine eigene Rechnung Tag für Tag: Sie kennt weder
// den Heizplan noch die Belegung noch die Ablesungen, sondern den wahren Verbrauch je Gerät und Tag.
//
// Fünf Wohnungen, vier mit je einem Mieter das ganze Jahr. In Wohnung C wechselt alles: keine bis drei Mietverhältnisse, auch
// überschneidend, von einem Tag oder mit Auszug vor dem Einzug, jede Nutzung und ihr Wechsel. Dazu die Erfassung: Wärmezähler,
// Heizkostenverteiler mit Faktor, Ablesedienst, mehrere Geräte, Zählerwechsel, Schätzung nach § 9a, Warmwasser, Teilung nach
// Gradtagen oder Tagen, Kalenderjahr, Schaltjahr und eine Heizperiode ab Mai.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement, type ComputedSettlement } from '../src/calc.ts'
import { HEATING_CATEGORY } from '../../shared/heating.ts'
import { periodKey } from '../../shared/period.ts'
import { dayNumber, dayOf } from '../../shared/time/day.ts'
import type { CostItem, HeatingEstimate, HeatingServiceValue, Meter, Reading, Tenancy, Unit, UnitUsage } from '../../shared/types.ts'
import { selfMeter, selfSnapshot, selfTenancy, selfUnit } from '../testing/selfHeating.ts'
import { rngOf } from '../testing/revertFlows.ts'

type Pot = 'heating' | 'water'
const COST: Record<Pot, number> = { heating: 400000, water: 100000 }
const AREA: Record<string, number> = { a: 60, b: 80, c: 60, d: 60, e: 60 }
const TOTAL_AREA = 320
const NEIGHBOURS = ['a', 'b', 'd', 'e'] as const
const USE: Record<Pot, Record<(typeof NEIGHBOURS)[number], number>> = { heating: { a: 9000, b: 12000, d: 7000, e: 10000 }, water: { a: 30, b: 41, d: 22, e: 36 } }
// Gradtagszahlen je Monat in Promille; Juni bis August zusammen 40.
const DEGREES = [170, 150, 130, 80, 40, 0, 0, 0, 30, 80, 120, 160]
function degreeOfDay(n: number): number {
  const [year, month] = dayOf(n).split('-').map(Number)
  if (year === undefined || month === undefined) return assert.fail('kein Tag')
  if (month >= 6 && month <= 8) return 40 / 92
  return (DEGREES[month - 1] ?? 0) / new Date(Date.UTC(year, month, 0)).getUTCDate()
}

type Case = { snapshot: Parameters<typeof selfSnapshot>[0]; label: string; exact: boolean; estimated: boolean; overlap: boolean; inverted: boolean; conflict: boolean; expected: Record<Pot, Map<string, number>>; pots: Pot[]; fixed: Record<Pot, number>; lagen: string[] }

function build(seed: number, loose: boolean): Case {
  const rnd = rngOf(seed)
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(rnd() * list.length)] ?? assert.fail('leere Liste')
  const chance = (p: number): boolean => rnd() < p
  const startMonth = chance(0.3) ? 5 : 1
  const year = pick([2024, 2025])
  const key = periodKey(`${year}-${startMonth === 5 ? '05' : '01'}`)
  const from = dayNumber(startMonth === 5 ? `${year}-05-01` : `${year}-01-01`)
  const to = dayNumber(startMonth === 5 ? `${year + 1}-04-30` : `${year}-12-31`)
  const pots: Pot[] = chance(0.5) ? ['heating', 'water'] : ['heating']
  const split = pick(['degreeDays', 'time'] as const)
  const capture = pick(['heatMeter', 'heatMeter', 'hca', 'serviceValues'] as const)
  const someDay = (): number => pick([from, from + 1, to - 1, to, from + Math.floor(rnd() * (to - from + 1)), from + Math.floor(rnd() * (to - from + 1)), from + Math.floor(rnd() * (to - from + 1))])

  // Wohnung C: Nutzung und Mietverhältnisse.
  const base = pick<Partial<Unit>>([{}, {}, {}, { participates: false, selfUsed: true }, { participates: false }])
  const baseUsage: UnitUsage = base.selfUsed ? 'eigen' : base.participates === false ? 'ausgenommen' : 'vermietet'
  const changes = (chance(0.4) ? Array.from({ length: pick([1, 1, 2]) }, () => someDay()) : []).filter((d, i, all) => all.indexOf(d) === i).sort((x, y) => x - y)
    .map((d) => ({ day: d, usage: pick<UnitUsage>(['eigen', 'ausgenommen', 'vermietet']) }))
  const usageOn = (n: number): UnitUsage => changes.filter((c) => c.day <= n).at(-1)?.usage ?? baseUsage
  const tenancies = Array.from({ length: pick([0, 1, 1, 2, 2, 2, 3]) }, (_, i) => ({ id: `C${pick([1, 2, 3, 4, 5])}${i}`, start: chance(0.4) ? from - 400 : someDay(), end: chance(0.4) ? null : someDay() }))
  // Wer an welchem Tag trägt: das Mietverhältnis im ersten vermieteten Abschnitt seiner Zeit, sonst die Nutzung.
  const costDays = new Map(tenancies.map((t): [string, Set<number>] => {
    const days = new Set<number>()
    for (let n = Math.max(from, t.start); n <= Math.min(to, t.end ?? to); n++) {
      if (usageOn(n) === 'vermietet') days.add(n)
      else if (days.size > 0) break
    }
    return [t.id, days]
  }))
  const holders = (n: number): string[] => {
    const own = tenancies.filter((t) => costDays.get(t.id)?.has(n)).map((t) => t.id)
    return own.length > 0 ? own : [usageOn(n) === 'eigen' ? 'selfUse' : usageOn(n) === 'ausgenommen' ? 'outsideUnit' : 'vacancy']
  }
  const all = Array.from({ length: to - from + 1 }, (_, i) => from + i)
  const changeDays = all.slice(0, -1).filter((n) => [...holders(n)].sort().join() !== [...holders(n + 1)].sort().join())

  // Der wahre Verbrauch je Gerät von C: je Tag eine feste Menge, im Winter mehr.
  type Device = { id: string; pot: Pot; factor: number; used: (a: number, b: number) => number; readAt: Set<number>; swap: number | null }
  const deviceOf = (id: string, pot: Pot, factor: number): Device => {
    const scale = 5 + Math.floor(rnd() * 40)
    const daily = all.map((n) => 1 + Math.floor(scale * (0.2 + degreeOfDay(n) / 6) * rnd()))
    // Verbrauch vom Ende des Tages `a` bis zum Ende des Tages `b`.
    return { id, pot, factor, used: (a, b) => daily.slice(Math.max(0, a + 1 - from), b + 1 - from).reduce((x, y) => x + y, 0), readAt: new Set(), swap: null }
  }
  const heatType = capture === 'hca' ? 'hkv' as const : 'waerme' as const
  const devices = pots.flatMap((pot) => Array.from({ length: capture === 'serviceValues' ? 1 : pick([1, 1, 2]) }, (_, i) => deviceOf(`${pot}-c${i}`, pot, pot === 'heating' && capture === 'hca' ? pick([1, 1.25, 0.8]) : 1)))
  const readable = loose ? all.filter(() => rnd() < 0.015) : changeDays.filter(() => rnd() < 0.55)
  for (const d of devices) {
    for (const n of readable) if (n < to && (capture === 'serviceValues' || chance(0.85))) d.readAt.add(n)
    // Zählerwechsel: Ein Wechsel ist selbst eine Ablesung. Ohne Spielraum deshalb nur an einem Tag, an dem auch der Nutzer wechselt.
    const swapDays = loose ? [someDay()].filter((n) => n < to) : changeDays
    if (capture !== 'serviceValues' && swapDays.length > 0 && chance(0.3)) { d.swap = pick(swapDays); d.readAt.add(d.swap) }
  }
  // Schätzung nach § 9a: Einem Gerät eines Topfs fehlt der Stand am Ende.
  const estimatedPot = capture !== 'serviceValues' && chance(0.25) ? pick(pots) : null
  const broken = estimatedPot === null ? null : devices.find((d) => d.pot === estimatedPot) ?? assert.fail('kein Gerät')
  const estimate = estimatedPot === 'heating' ? 8000 : 25

  const meters: Meter[] = []
  const readings: Reading[] = []
  const services: HeatingServiceValue[] = []
  const typeOf = (pot: Pot) => (pot === 'heating' ? heatType : 'warmwasser' as const)
  const read = (meterId: string, n: number, value: number, over: Partial<Reading> = {}): void => { readings.push({ id: `${meterId}@${n}`, meterId, date: dayOf(n), value, ...over }) }
  if (capture !== 'serviceValues') {
    for (const pot of pots) for (const u of NEIGHBOURS) {
      meters.push(selfMeter(`${pot}-${u}`, u, `${pot} ${u}`, typeOf(pot), typeOf(pot) === 'hkv' ? { hcaScale: 'unit', ratingFactor: 1 } : {}))
      read(`${pot}-${u}`, from - 1, 100)
      read(`${pot}-${u}`, to, 100 + USE[pot][u])
    }
    for (const d of devices) {
      meters.push(selfMeter(d.id, 'c', d.id, typeOf(d.pot), typeOf(d.pot) === 'hkv' ? { hcaScale: 'unit', ratingFactor: d.factor } : {}))
      let shown = 700
      let last = from - 1
      read(d.id, last, shown)
      for (const n of [...d.readAt].sort((x, y) => x - y).concat(d === broken ? [] : [to])) {
        shown += d.used(last, n)
        last = n
        if (n === d.swap) { read(d.id, n, 3, { replacement: true, oldEndValue: shown }); shown = 3 } else read(d.id, n, shown)
      }
    }
  } else {
    const row = (unitId: string, a: number, b: number, heat: number, water: number): HeatingServiceValue =>
      ({ plantId: 'hp', period: key, unitId, from: dayOf(a), to: dayOf(b), heatValue: heat, waterValue: pots.includes('water') ? water : null, heatUnit: 'kWh' })
    for (const u of NEIGHBOURS) services.push(row(u, from, to, USE.heating[u], USE.water[u]))
    let last = from - 1
    for (const n of [...readable.filter((x) => x < to), to]) {
      const amount = (pot: Pot): number => devices.filter((d) => d.pot === pot).reduce((x, d) => x + d.used(last, n), 0)
      services.push(row('c', last + 1, n, amount('heating'), amount('water')))
      last = n
    }
  }

  // Das Soll je Topf und Empfänger, in Cent und ungerundet.
  const expected = { heating: new Map<string, number>(), water: new Map<string, number>() }
  const fixed = { heating: 0, water: 0 }
  for (const pot of pots) {
    const weight = (n: number): number => (pot === 'heating' && split === 'degreeDays' ? degreeOfDay(n) : 1)
    const sumOf = (days: readonly number[]): number => days.reduce((x, n) => x + weight(n), 0)
    const year_ = sumOf(all)
    const mine = devices.filter((d) => d.pot === pot)
    const usedBy = new Map<string, number>()
    let measured = 0
    // Abschnitte zwischen den Tagen, an denen der Nutzer wechselt und alle Geräte abgelesen sind (§ 9b Abs. 1 und 2); fehlt
    // eine Ablesung, reicht der Abschnitt weiter, und die gemeinsamen Kosten teilt der Maßstab der übrigen (Abs. 3).
    const cuts = [from - 1, ...changeDays.filter((n) => mine.every((d) => d.readAt.has(n))), to]
    const sections = cuts.slice(1).map((b, i) => ({ days: all.filter((n) => n > (cuts[i] ?? 0) && n <= b), a: cuts[i] ?? 0, b }))
    const book = (days: readonly number[], amount: number): void => {
      measured += amount
      const whole = sumOf(days)
      for (const n of days) for (const h of holders(n)) usedBy.set(h, (usedBy.get(h) ?? 0) + (amount * weight(n)) / whole)
    }
    for (const s of sections) {
      if (estimatedPot === pot && s.b === to) book(s.days, (estimate * sumOf(s.days)) / year_)
      else book(s.days, mine.reduce((x, d) => x + d.used(s.a, s.b) * d.factor, 0))
    }
    fixed[pot] = mine.reduce((x, d) => x + d.used(from - 1, to) * d.factor, 0)
    const total = measured + NEIGHBOURS.reduce((x, u) => x + USE[pot][u], 0)
    for (const u of NEIGHBOURS) expected[pot].set(u.toUpperCase(), COST[pot] * (0.3 * ((AREA[u] ?? 0) / TOTAL_AREA) + 0.7 * (USE[pot][u] / total)))
    const held = new Map<string, number>()
    for (const n of all) for (const h of holders(n)) held.set(h, (held.get(h) ?? 0) + weight(n))
    for (const [h, w] of held) expected[pot].set(h, COST[pot] * (0.3 * ((AREA.c ?? 0) / TOTAL_AREA) * (w / year_) + 0.7 * ((usedBy.get(h) ?? 0) / total)))
  }

  const estimates: HeatingEstimate[] = estimatedPot === null ? [] : [{
    plantId: 'hp', period: key, unitId: 'c', part: estimatedPot === 'heating' ? 'heat' : 'water', value: estimate, method: 'buildingAverage', reason: 'Gerät defekt', confirmed: true,
    cause: 'deviceFailure', capture, valueUnit: estimatedPot === 'water' ? 'm³' : capture === 'hca' ? 'Einheiten' : 'kWh',
  }]
  const item = (pot: Pot): CostItem => ({ id: pot, propertyId: 'objekt-1', period: key, category: HEATING_CATEGORY, description: pot, amountCents: COST[pot], key: 'heatingSystem', heatingPlantId: 'hp', heatingPart: 'operating', heatingTarget: pot })
  const overlap = all.some((n) => tenancies.filter((t) => costDays.get(t.id)?.has(n)).length > 1)
  const inverted = tenancies.some((t) => t.end !== null && t.end < t.start)
  const conflict = tenancies.some((t) => (costDays.get(t.id)?.size ?? 0) < Math.min(to, t.end ?? to) - Math.max(from, t.start) + 1)
  return {
    label: `Startwert ${seed}: ${JSON.stringify({ year, startMonth, split, capture, base, changes: changes.map((c) => [dayOf(c.day), c.usage]), tenancies: tenancies.map((t) => [t.id, dayOf(t.start), t.end === null ? null : dayOf(t.end)]), abgelesen: devices.map((d) => [d.id, [...d.readAt].map(dayOf), d.swap === null ? null : dayOf(d.swap)]), estimatedPot })}`,
    exact: !loose, estimated: estimatedPot !== null, overlap, inverted, conflict, expected, pots, fixed,
    lagen: [capture, split, ...(pots.length > 1 ? ['Warmwasser'] : []), ...(devices.length > pots.length ? ['mehrere Geräte'] : []), ...(devices.some((d) => d.swap !== null) ? ['Zählerwechsel'] : []), ...(estimatedPot ? ['Schätzung'] : []),
      ...(startMonth === 5 ? ['Heizperiode ab Mai'] : []), ...(year === 2024 ? ['Schaltjahr'] : []), ...(overlap ? ['Überschneidung'] : []), ...(inverted ? ['Auszug vor Einzug'] : []), ...(conflict ? ['Tage ohne Vermietung'] : []), ...(changes.length > 0 ? ['Nutzungswechsel'] : [])],
    snapshot: {
      year, startMonth,
      plant: { changeSplit: split, hotWater: pots.length > 1 ? 'separate' : 'none', capture, selfSpans: [{ from: key, until: null }] },
      row: { waterConsumptionPct: pots.length > 1 ? 70 : null, dhwMethod: null },
      units: Object.entries(AREA).map(([id, m2]) => selfUnit(id, m2, id === 'c' ? { ...base, ...(changes.length > 0 ? { usageChanges: changes.map((c) => ({ from: dayOf(c.day), usage: c.usage })) } : {}) } : {})),
      tenancies: [...NEIGHBOURS.map((u): Tenancy => selfTenancy(u.toUpperCase(), u, '2020-01-01', null)), ...tenancies.map((t) => selfTenancy(t.id, 'c', dayOf(t.start), t.end === null ? null : dayOf(t.end)))],
      meters, readings, deliveries: [], serviceValues: services, estimates, costItems: pots.map(item),
    },
  }
}

const shareOf = (s: ComputedSettlement, id: string, pot: Pot): number => s.statements.find((x) => x.tenancyId === id)?.rows.find((r) => r.costItemId === pot)?.shareCents ?? 0
const potsOf = (s: ComputedSettlement) => s.heating?.find((h) => h.plantId === 'hp')?.self?.pots ?? assert.fail('kein Ausweis')
const LAGEN = ['heatMeter', 'hca', 'serviceValues', 'degreeDays', 'time', 'Warmwasser', 'mehrere Geräte', 'Zählerwechsel', 'Schätzung', 'Heizperiode ab Mai', 'Schaltjahr', 'Überschneidung', 'Auszug vor Einzug', 'Tage ohne Vermietung', 'Nutzungswechsel']

test('Jeder Empfänger trägt genau seine Tage: Rechnung Tag für Tag aus dem wahren Verbrauch (#1425, #1426)', () => {
  const seen = new Map<string, number>()
  for (let seed = 1; seed <= Number(process.env.NKA_TEST_RUNS ?? 400); seed++) {
    const c = build(seed, false)
    for (const l of c.lagen) seen.set(l, (seen.get(l) ?? 0) + 1)
    const s = computeSettlement(selfSnapshot(c.snapshot))
    const codes = s.notices.map((n) => n.code)
    assert.ok(!codes.includes('heating.self-incomplete'), `${c.label}: ${s.notices.find((n) => n.code === 'heating.self-incomplete')?.text}`)
    if (c.inverted) assert.ok(codes.includes('tenancy.end-before-start'), c.label)
    // #1435: Der Hinweis nennt den Überhang dieser Rechnung (nur bei einem Paar; bei mehreren rechnet jedes für sich).
    const pairs = s.notices.filter((n) => n.code === 'tenancy.overlap')
    if (pairs.length === 1) {
      const over = c.pots.reduce((a, pot) => a + [...c.expected[pot].values()].reduce((x, y) => x + y, 0) - COST[pot], 0)
      const named = /zusammen ([\d.]+),(\d\d) € mehr/.exec(pairs[0]?.text ?? '')
      const cents = named ? Number(`${named[1]?.replaceAll('.', '')}${named[2]}`) : 0
      assert.ok(Math.abs(cents - over) <= 0.51, `${c.label}: Hinweis ${cents}, Überhang ${over.toFixed(2)}`)
    }
    for (const pot of c.pots) {
      const row = s.landlord.rows.find((r) => r.costItemId === pot)
      const landlord = Object.fromEntries((row?.landlordParts ?? []).map((p) => [p.reason, p.cents]))
      const near = (is: number, want: number, who: string, within = 1): void => assert.ok(Math.abs(is - want) <= within, `${c.label}\n${pot}, ${who}: ist ${is}, soll ${want.toFixed(2)}`)
      const tenants = c.snapshot?.tenancies?.map((t) => t.id) ?? []
      for (const id of tenants) near(shareOf(s, id, pot), c.expected[pot].get(id) ?? 0, id)
      const over = COST[pot] - [...c.expected[pot].values()].reduce((x, y) => x + y, 0)
      near(landlord.selfUse ?? 0, c.expected[pot].get('selfUse') ?? 0, 'Eigennutzung')
      // Der Überhang einer Überschneidung steht negativ beim Vermieter (#204), zuerst gegen seine übrigen Gründe.
      const [outside, vacant] = [c.expected[pot].get('outsideUnit') ?? 0, c.expected[pot].get('vacancy') ?? 0]
      if (!c.overlap) { near(over, 0, 'Summe'); near(landlord.outsideUnit ?? 0, outside, 'außerhalb') }
      near((landlord.outsideUnit ?? 0) + (landlord.vacancy ?? 0), outside + vacant + over, 'übriger Vermieteranteil', 2)
    }
  }
  for (const l of LAGEN) assert.ok((seen.get(l) ?? 0) >= 15, `${l}: nur ${seen.get(l) ?? 0} Bestände`)
})

test('Was die Nachbarn zahlen, hängt nicht davon ab, wer in Wohnung C wohnt, und ihr Verbrauch zählt genau einmal, auch bei Ablesungen neben den Wechseln', () => {
  let checked = 0
  let blocked = 0
  for (let seed = 1; seed <= Number(process.env.NKA_TEST_RUNS ?? 400); seed++) {
    const c = build(seed, true)
    // Eine Schätzung ersetzt nur nicht Erfasstes: Der Verbrauch hängt dann an den Wechseln (Test oben).
    if (c.estimated) continue
    const s = computeSettlement(selfSnapshot(c.snapshot))
    // Eine ferne Ablesung an einem Mieterwechsel: Mietfuchs fragt erst (§ 9b Abs. 3) und verteilt bis dahin nichts.
    if (s.notices.some((n) => n.code === 'heating.self-incomplete')) {
      blocked++
      for (const u of NEIGHBOURS) for (const pot of c.pots) assert.equal(shareOf(s, u.toUpperCase(), pot), 0, c.label)
      continue
    }
    checked++
    for (const pot of c.pots) {
      const total = c.fixed[pot] + NEIGHBOURS.reduce((x, u) => x + USE[pot][u], 0)
      const shown = potsOf(s).find((p) => p.pot === pot)?.consumption ?? 0
      assert.ok(Math.abs(shown - total) < 1e-6, `${c.label}\n${pot}: Verbrauch ${shown}, an den Geräten ${total}`)
      for (const u of NEIGHBOURS) {
        const want = COST[pot] * (0.3 * ((AREA[u] ?? 0) / TOTAL_AREA) + 0.7 * (USE[pot][u] / total))
        const is = shareOf(s, u.toUpperCase(), pot)
        assert.ok(Math.abs(is - want) <= 1, `${c.label}\n${pot}, ${u}: ist ${is}, soll ${want.toFixed(2)}`)
      }
    }
  }
  assert.ok(checked > 150 && blocked > 0, `geprüft ${checked}, gesperrt ${blocked}`)
})
