// Zufallsbestände hinter einem Hauptzähler, in denen Messwerte fehlen (#1469, #1470, #1471), für hauptzaehler-luecken-tage.test.ts:
// Wohnungen mit und ohne Zähler, Zähler, die erst später oder nur bis zu einem Tag abgelesen sind, Zählerwechsel und Tausch als
// zweiter Zähler, Nutzungswechsel, leere Zeiten, überschneidende Mietverhältnisse, Wohnungen außerhalb und ohne Fläche, Zimmer mit dem
// Zähler ihrer Wohnung, Warmwasserzähler, vergessene Jahresstände, ein zu kurz abgelesener Hauptzähler, Rechnungen und Gutschriften, mit und ohne Teilnehmerliste.
import assert from 'node:assert/strict'
import type { snapshotFor } from '../src/snapshot.ts'
import { periodsBetween } from '../../shared/period.ts'
import { usageSpans } from '../../shared/unitUsage.ts'
import { addDays } from '../../shared/time/day.ts'
import { makeRng } from './taxStock.ts'
import { eachDay } from './dayByDay.ts'

type Source = Parameters<typeof snapshotFor>[0]
export const METER_GAP_PROPERTY = 'h'

// Ein weiterer Zähler an derselben Stelle wie `of`, der im Zeitraum nichts misst (#1471). Er ist keine Messstelle, wenn sein erster Stand
// erst am letzten Tag oder danach liegt, er keinen hat, `of` ihn abgelöst hat (Beginn höchstens 14 Tage neben seinem letzten Stand) oder er
// schon einen ganzen Zeitraum ohne Stand ist; sonst ist sein Jahresstand vergessen, auch bei nur einem Stand. Die Lagen liegen beiderseits
// der Grenzen. Bekommt `of` einen früheren ersten Stand, läuft er schon länger.
function silentMeter(source: { meters: Source['meters'], readings: Source['readings'] }, of: Source['meters'][number], span: { before: string, to: string }, pick: (lo: number, hi: number) => number): void {
  const id = `${of.id}-still`
  const read = (date: string, value: number, meterId = id): void => { source.readings.push({ id: `s${source.readings.length}`, meterId, date, value } as Source['readings'][number]) }
  source.meters.push({ ...of, id, name: id })
  const lot = pick(0, 11)
  // Läuft der erste daneben weiter, löst der neue ihn nicht ab.
  if (lot < 2 && pick(0, 1) === 1) { const last = source.readings.findLast((r) => r.meterId === of.id); read(addDays(span.to, 200), (last?.value ?? 0) + 30, of.id) }
  if (lot === 0) read(addDays(span.to, pick(0, 60)), 3)
  else if (lot === 1) { const start = addDays(span.to, pick(0, 60)); read(start, 3); read(addDays(start, 90), 12) }
  else if (lot === 2) {
    read(addDays(span.before, -400), 10)
    read(span.before, 90)
    if (pick(0, 1) === 1) read(addDays(span.before, -pick(1, 14)), 0, of.id)
  } else if (lot === 3 || lot === 4) {
    // Vergessen, abgelöst oder längst ausgebaut; der andere begann um diesen Tag herum, viel früher oder genau vor dem Zeitraum.
    const last = addDays(span.before, -(lot === 3 ? pick(1, 40) : pick(355, 375)))
    read(addDays(last, -400), 10)
    read(last, 90)
    const start = addDays(last, pick(-17, 30))
    // Manchmal hört der andere nicht erst auf: Er beginnt im Zeitraum.
    if (pick(0, 3) === 0) for (const r of source.readings) if (r.meterId === of.id && r.date === span.before) r.date = addDays(span.before, pick(1, 39))
    const way = pick(0, 2)
    if (way > 0 && start < span.before) read(way === 1 ? start : addDays(last, -800), 0, of.id)
  } else if (lot === 5) {
    // Nur ein einziger Stand.
    read(addDays(span.before, -(pick(0, 1) === 1 ? pick(0, 40) : pick(355, 375))), 10)
  } else if (lot === 6 || lot === 7) {
    // Küche und Bad am selben Tag im Dezember abgelesen, das Bad danach nicht mehr.
    const day = addDays(span.before, -pick(1, 20))
    read(addDays(day, -365), 10)
    read(day, 90)
    read(addDays(day, -365), 0, of.id)
    for (const r of source.readings) if (r.meterId === of.id && r.date === span.before) r.date = day
  } else if (lot === 8) {
    // Bis in den Zeitraum hinein abgelesen: ein Tausch mit Tagen, an denen beide liefen, oder zwei Messstellen.
    read(addDays(span.before, -400), 10)
    read(addDays(span.before, pick(1, 20)), 10)
  } else if (lot === 9) {
    // Der erste endet im Zeitraum, und vom neuen gibt es nur den Anfangsstand.
    // Nach einem Zählerwechsel (40 Tage nach dem ersten Stand) bleibt der Stand sonst nicht stimmig.
    const change = addDays(span.before, pick(41, 200))
    for (const r of source.readings) if (r.meterId === of.id && r.date === span.to) r.date = change
    for (let i = source.readings.length - 1; i >= 0; i--) { const r = source.readings[i]; if (r?.meterId === of.id && r.date > change) source.readings.splice(i, 1) }
    read(addDays(change, pick(0, 20)), 0)
  } else if (lot === 11) {
    // Kommt in den letzten Wochen dazu und ist am Ende abgelesen.
    read(addDays(span.to, -pick(1, 25)), 0)
    read(span.to, 1)
  }
}

// `fixed`: Objekt und Kalenderjahr vorgegeben (für `BRANCH_STOCKS`).
export function meterGapStock(seed: number, fixed?: { propertyId: string, year: number }): { source: Source, period: ReturnType<typeof periodsBetween>[number] } {
  const rnd = makeRng(seed * 7919 + 1471)
  const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1))
  const some = <T>(list: readonly T[]): T => list[int(0, list.length - 1)] as T
  const P = fixed?.propertyId ?? METER_GAP_PROPERTY
  const rules = { startMonth: fixed ? 1 : some([1, 1, 5, 10]), changes: [] }
  const from = `${fixed?.year ?? int(2023, 2028)}-${String(rules.startMonth).padStart(2, '0')}-01`
  const period = periodsBetween(rules, from, from)[0] ?? assert.fail('kein Zeitraum')
  const days = eachDay(period.from, period.to)
  const before = addDays(period.from, -1)
  const day = (): string => addDays(period.from, int(1, days.length - 2))
  const units: Source['units'] = []
  const tenancies: Source['tenancies'] = []
  const meters: Source['meters'] = []
  const readings: Source['readings'] = []
  let measured = 0
  const read = (meterId: string, date: string, value: number, over: Partial<Source['readings'][number]> = {}): void => { readings.push({ id: `r${readings.length}`, meterId, date, value, ...over } as Source['readings'][number]) }
  const meter = (id: string, unitId: string | null, type: 'kaltwasser' | 'warmwasser' = 'kaltwasser'): string => { meters.push({ id, propertyId: P, unitId, type, name: id, unit: 'm³' }); return id }
  const measure = (id: string, start: string, end: string): void => {
    const use = int(0, 80)
    measured += use
    read(id, start, 100)
    const middle = addDays(start, 40)
    if (rnd() < 0.2 && middle < end) {
      read(id, middle, 5, { replacement: true, oldEndValue: 100 + use })
      const more = int(0, 30)
      measured += more
      read(id, end, 5 + more)
    } else read(id, end, 100 + use)
  }
  const rooms = rnd() < 0.15
  // Ohne Lücke bei allen Zählern, damit auch der gewöhnliche Fall vorkommt.
  const complete = rnd() < 0.15
  const allMetered = rnd() < 0.55
  const count = int(2, 4)
  for (let i = 0; i < count; i++) {
    const usage = some(['vermietet', 'vermietet', 'eigen', 'eigen', 'ausgenommen'] as const)
    const changes = [...new Set([day(), day()])].sort().slice(0, some([0, 0, 1, 2]))
    const inFlat = rooms && i >= count - 2
    const unit = {
      id: `u${i}`, propertyId: P, name: `u${i}`, areaM2: rnd() < 0.05 ? 0 : int(30, 90), participates: usage === 'vermietet', selfUsed: usage === 'eigen', selfPersons: 1, kind: 'wohnung' as const,
      ...(inFlat ? { parentUnitId: 'flat' } : {}), usageChanges: changes.map((d) => ({ from: d, usage: some(['vermietet', 'eigen', 'ausgenommen'] as const) })),
    } as Source['units'][number]
    units.push(unit)
    const rented = usageSpans(unit, period.from, period.to).filter((s) => s.usage === 'vermietet')
    for (let k = 0; k < some([0, 1, 1, 2]); k++) {
      const start = rnd() < 0.6 ? '2020-01-01' : day()
      const end = rnd() < 0.5 ? null : day()
      if (end !== null && end < start) continue
      if (rented.filter((s) => s.from <= (end ?? '9999-12-31') && start <= s.to).length > 1) continue
      tenancies.push({ id: `t${i}-${k}`, unitId: unit.id, tenantName: `t${i}-${k}`, persons: int(1, 3), personHistory: [], start, end, prepayments: [], prepaymentOverrides: {}, baseRents: [] })
    }
    if (inFlat || (!allMetered && rnd() < 0.4)) continue
    const start = complete || rnd() < 0.6 ? before : addDays(period.from, some([0, 0, int(1, 200)]))
    const end = complete || rnd() < 0.7 ? period.to : addDays(period.to, -some([1, int(1, 120)]))
    if (rnd() < 0.15) {
      // Der neue Zähler schließt an den alten an, mit oder ohne Tage dazwischen.
      const change = addDays(start, 30)
      measure(meter(`z${i}-alt`, unit.id), start, change)
      measure(meter(`z${i}-neu`, unit.id), addDays(change, some([0, 0, int(1, 30)])), end)
    } else measure(meter(`z${i}`, unit.id), start, end)
    if (rnd() < 0.2) {
      // Zentral erwärmt oder von einem Boiler hinter dem Kaltwasserzähler (#1473); manchmal fehlen auch hier Messwerte.
      const boiler = rnd() < 0.4
      const until = measured
      measure(meter(`w${i}`, unit.id, 'warmwasser'), complete || rnd() < 0.7 ? before : day(), period.to)
      if (boiler) { unit.noConnection = ['warmwasser']; measured = until }
    }
  }
  if (rooms) {
    units.push({ id: 'flat', propertyId: P, name: 'flat', areaM2: 80, participates: false, kind: 'wohnung' } as Source['units'][number])
    measure(meter('z-flat', 'flat'), complete || rnd() < 0.5 ? before : day(), period.to)
  }
  const main = meter('haupt', null)
  read(main, before, 0)
  if (rnd() < 0.4) read(main, day(), Math.floor(measured / 2))
  // Meist zeigt der Hauptzähler mehr als die Wohnungszähler, manchmal genau so viel.
  read(main, period.to, measured + (rnd() < 0.08 ? 0 : int(1, 200)))
  // Drei weitere Lagen, mit eigenem Zufall, damit die Bestände darüber bleiben, wie sie sind.
  const more = makeRng(seed * 104729 + 1482)
  const pick = (lo: number, hi: number): number => lo + Math.floor(more() * (hi - lo + 1))
  const unread = (meterId: string, keep: (date: string) => boolean): void => { for (let i = readings.length - 1; i >= 0; i--) if (readings[i]?.meterId === meterId && !keep(readings[i]?.date ?? '')) readings.splice(i, 1) }
  // Der Kaltwasserzähler vor einem Boiler: nie, nur in einem früheren Jahr oder nur bis zu einem Tag abgelesen (#1473).
  for (const u of units.filter((x) => x.noConnection?.includes('warmwasser'))) {
    // Nur bei einem einzigen: Ein nie abgelesener neben einem abgelesenen gilt als weitere Messstelle, das rechnet `dayByDay` nicht nach.
    const colds = meters.filter((m) => m.unitId === u.id && m.type === 'kaltwasser')
    const cold = colds.length === 1 ? colds[0] : undefined
    const lot = more()
    if (!cold || lot > 0.7) continue
    unread(cold.id, (date) => lot > 0.3 && date <= before)
    if (lot > 0.3 && lot < 0.4) read(cold.id, addDays(before, -300), 60)
    if (lot >= 0.4 && readings.some((r) => r.meterId === cold.id)) read(cold.id, addDays(before, pick(1, 300)), 100 + pick(0, 20))
  }
  // Der Jahresstand vergessen: Die letzte Ablesung ist die vom letzten Tag des Vorjahrs (#1474).
  if (more() < 0.2) {
    const list = meters.filter((m) => m.unitId !== null && readings.some((r) => r.meterId === m.id && r.date === before))
    const m = list[pick(0, list.length - 1)]
    if (m) { unread(m.id, (date) => date <= before); if (!readings.some((r) => r.meterId === m.id && r.date < before)) read(m.id, addDays(before, -200), 70) }
  }
  // Dem Hauptzähler fehlen Tage am Anfang oder am Ende (#1483).
  if (more() < 0.35) {
    const [first, last] = [readings.find((r) => r.meterId === main), readings.findLast((r) => r.meterId === main)]
    const by = pick(1, 20)
    const middle = readings.filter((r) => r.meterId === main).map((r) => r.date)[1] ?? ''
    if (first && more() < 0.5 && addDays(first.date, by) < middle) first.date = addDays(first.date, by)
    else if (last && readings.every((r) => r.meterId !== main || r === last || r.date < addDays(last.date, -by))) last.date = addDays(last.date, -by)
  }
  // Ein zweiter Zähler, der im Zeitraum nichts misst (#1471).
  const whole = meters.filter((m) => m.unitId !== null && readings.some((r) => r.meterId === m.id && r.date === before) && readings.some((r) => r.meterId === m.id && r.date === period.to)
    && meters.every((x) => x === m || x.unitId !== m.unitId || x.type !== m.type) && !units.some((u) => u.id === m.unitId && u.noConnection))
  const beside = whole[pick(0, Math.max(0, whole.length - 1))]
  if (more() < 0.35 && beside) silentMeter({ meters, readings }, beside, { before, to: period.to }, pick)
  const costItems = [
    { id: 'wasser', propertyId: P, period: period.key, category: 'Wasser/Abwasser', description: 'wasser', amountCents: some([100000, 36500, -20000]), key: 'meter', meterType: 'kaltwasser' },
    { id: 'auswahl', propertyId: P, period: period.key, category: 'Entwässerung', description: 'auswahl', amountCents: 50000, key: 'meter', meterType: 'kaltwasser', participantUnitIds: units.filter((u) => u.id !== 'flat').slice(0, int(1, 3)).map((u) => u.id) },
  ] as Source['costItems']
  return { period, source: { properties: [{ id: P, kind: 'mfh', cableBuiltBeforeDec2021: null, periodRules: rules }], units, tenancies, costItems, equipment: [], meters, readings, payments: [], closedSettlements: [] } as Source }
}

// Lagen, die der Zufall oben selten trifft, abwechselnd: Nur am Warmwasserzähler der eigenen Wohnung fehlen Messwerte (#1474), und
// eine nach Personen geteilte Wohnung ohne Personen nimmt am Rest des Hauptzählers teil (#1475), oder in einem Zimmer, das
// zeitweise außerhalb der Abrechnung liegt, überschneiden sich zwei Mietverhältnisse (#1495). Im Wechsel damit
// eine ganz abgelesene Wohnung mit einem zweiten Zähler, der im Zeitraum nichts misst (#1471), manchmal neben einer eigenen ohne Zähler. Der
// Hauptzähler misst immer mehr.
export function meterGapEdge(seed: number, propertyId: string, year: number): Source {
  const rnd = makeRng(seed * 7919 + 1474)
  const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1))
  const hot = Math.floor(seed / 8) % 2 === 0
  const [before, end] = [`${year - 1}-12-31`, `${year}-12-31`]
  const unit = (id: string, over: Record<string, unknown> = {}) => ({ id, propertyId, name: id, areaM2: int(20, 90), participates: true, ...over })
  const tenancy = (id: string, unitId: string, persons: number) => ({ id, unitId, tenantName: id, persons, personHistory: [], start: '2020-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [] })
  const own = { participates: false, selfUsed: true }
  const meters: [string, string | null, string][] = hot ? [['za', 'a', 'kaltwasser'], ['ze', 'e', 'kaltwasser'], ['we', 'e', 'warmwasser']] : [['za', 'a', 'kaltwasser'], ['zw', 'w', 'kaltwasser']]
  // Das Zimmer ab dem 1. eines Monats außerhalb; der zweite Mieter zieht vorher ein und niemand aus.
  const overlap = !hot && Math.floor(seed / 16) % 2 === 0
  const [outsideFrom, second] = [`${year}-${String(int(3, 11)).padStart(2, '0')}-01`, `${year}-0${int(1, 2)}-${int(10, 20)}`]
  const silent = hot && Math.floor(seed / 16) % 2 === 0
  if (silent && int(0, 2) === 0) meters.splice(1, 2)
  const uses = meters.map(() => int(20, 80))
  meters.push(['haupt', null, 'kaltwasser'])
  uses.push(uses.reduce((a, x) => a + x, 0) + int(20, 200))
  const source = {
    properties: [{ id: propertyId, kind: 'mfh', cableBuiltBeforeDec2021: null }],
    units: hot ? [unit('a'), unit('e', { ...own, selfPersons: 2 })] : [unit('a'), unit('w', { participates: false }), unit('z1', { parentUnitId: 'w', ...(overlap ? { usageChanges: [{ from: outsideFrom, usage: 'ausgenommen' }] } : {}) }), unit('z2', { parentUnitId: 'w', ...own })],
    tenancies: hot ? [tenancy('ta', 'a', 1)] : [tenancy('ta', 'a', 1), tenancy('tz', 'z1', overlap ? 1 : 0), ...(overlap ? [{ ...tenancy('tz2', 'z1', 1), start: second }] : [])],
    costItems: [{ id: 'wasser', propertyId, period: `${year}-01`, category: 'Wasser/Abwasser', description: 'wasser', amountCents: int(20000, 200000), key: 'meter', meterType: 'kaltwasser',
      ...(hot ? {} : { roomSplit: overlap ? 'area' : 'persons', meterRest: { referenceMeterId: null, behindMeterIds: null, key: 'meter', unitIds: null, subMeters: [] } }) }],
    meters: meters.map(([id, unitId, type]) => ({ id, propertyId, unitId, type, name: id, unit: 'm³' })),
    readings: meters.flatMap(([meterId], i) => [{ id: `r${i}a`, meterId, date: before, value: 0 }, { id: `r${i}b`, meterId, date: meterId === 'we' && !silent ? addDays(before, int(30, 330)) : end, value: uses[i] ?? 0 }]),
    equipment: [], payments: [], closedSettlements: [],
  } as unknown as Source
  const beside = source.meters[int(0, meters.length - 2)]
  if (silent && beside) silentMeter(source, beside, { before, to: end }, int)
  return source
}
