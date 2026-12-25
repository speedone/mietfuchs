// Gegenprobe zum Rechenkern (#1338): Der unabhängige Rechner (server/testing/dayByDay.ts) rechnet jede Position Tag für
// Tag aus dem rohen Bestand nach, und `computeSettlement` muss dasselbe ergeben: die genauen Anteile (`onAllocation`)
// bis auf Gleitkommarauschen, die Cent nach der einen Rundungsregel, die Summe je Position genau, dazu die
// Monatsanteile der Vorauszahlung. Über zufällige Bestände mit festem Startwert; mehr Startwerte mit INV_TO.
//
// Der Test zählt, wie oft jeder Schlüssel mit jeder Besonderheit wirklich vorkommt (der Empfänger trägt etwas) und wie
// oft jedes Ereignis an jedem Rand des Zeitraums liegt, und scheitert, wenn etwas davon fehlt: Ein Erzeuger, der eine
// Lage nie baut, prüft sie auch nicht (#1340).
//
// **Benannte Ausnahmen**: die Aussparungen für bekannte Fehler des Kerns (`OPEN`, je Issue eine Zeile) und überschneidende
// Mietverhältnisse, an der Position begründet.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { computeSettlement, type AllocationTrace } from '../src/calc.ts'
import { snapshotOfPeriod } from '../src/snapshot.ts'
import type { Snapshot, SnapshotCostItem, SnapshotEquipment, SnapshotMeter, SnapshotReading, SnapshotTenancy, SnapshotUnit } from '../src/snapshot.ts'
import { calendarYearPeriod, periodsBetween } from '../../shared/period.ts'
import type { BillingPeriod, CostKey } from '../../shared/types.ts'
import { makeRng } from '../testing/taxStock.ts'
import { randomRentStock } from '../testing/rentStock.ts'
import { dayByDay, eachDay, isLandlord, nextDay, prepaymentDayByDay, roundDayByDay, roundLaborDayByDay, supports, usageOn } from '../testing/dayByDay.ts'

const SEEDS = Number(process.env.INV_TO ?? 200)
const FIRST = Number(process.env.INV_FROM ?? 1)

// ---------- Wächter ----------

test('Der unabhängige Rechner teilt mit dem Kern keine Zeile: kein Laufzeitimport aus server/src oder shared', () => {
  const source = fs.readFileSync(new URL('../testing/dayByDay.ts', import.meta.url), 'utf8')
  // Jede Zeile, die etwas aus einer anderen Datei holt: `import …` und `export … from`.
  const imports = source.split('\n').map((l) => l.trim()).filter((l) => /^import\b/.test(l) || /^export\b.*\bfrom\s*['"]/.test(l))
  assert.ok(imports.length > 0, 'der Wächter findet die Importzeile nicht mehr')
  for (const line of imports) assert.match(line, /^import type /, `nur reine Typimporte sind erlaubt: ${line}`)
  assert.doesNotMatch(source, /\bimport\s*\(|\brequire\s*\(/, 'kein nachgeladener Import')
})

// ---------- Zufallsbestand ----------

const HEATING = 'Heizung und Warmwasser'
const PLANT = 'anlage'
const PLANT_TIME = 'anlage-zeit'

// **Aussparungen für bekannte Fehler des Kerns, je Issue eine Zeile.** Ist die Korrektur in main, fällt die Zeile, und der
// Test prüft die Lage voll. Vorab ausprobieren, ohne die Zeile zu löschen: INV_FIXED=1362,1367.
const OPEN: ReadonlySet<string> = new Set([
  '1351', // Rest des Hauptzählers als Eigenanteil neben Leerstand: ein Cent neben der Rundungsregel
  '1362', // mehrere Personenstufen vor dem Einzug: Tage vor dem Einzug zählen mit (der Bestand wird erst danach erzeugt)
  '1367', // Rest „nach den Zählern“: Auch die ausgenommene Zeit einer Einheit nimmt Rest auf (der Schlüssel wird dort nicht erzeugt)
  '1368', // leere Tage eines Zimmers am Zähler der Wohnung stehen unter „außerhalb“ statt unter Leerstand
].filter((issue) => !(process.env.INV_FIXED ?? '').split(',').includes(issue)))
const STEPS_BEFORE_MOVE_IN = !OPEN.has('1362')

type Stock = { snapshot: Snapshot, marks: string[] }

// Ein Abrechnungszeitraum: irgendein Beginn von 2016 bis 2031 in irgendeinem Monat, zwölf Monate oder ein Rumpf nach
// einem Wechsel des Rhythmus (ein bis elf Monate).
function randomPeriod(int: (lo: number, hi: number) => number, chance: (p: number) => boolean): BillingPeriod {
  const year = int(2016, 2031)
  const startMonth = int(1, 12)
  const month = (m: number): string => String(m).padStart(2, '0')
  if (chance(0.15)) {
    const change = int(1, 12)
    const short = periodsBetween({ startMonth, changes: [`${year + 1}-${month(change)}`] }, `${year}-01-01`, `${year + 2}-12-31`).find((p) => p.short)
    if (short) return short
  }
  return periodsBetween({ startMonth, changes: [] }, `${year}-${month(startMonth)}-01`, `${year}-${month(startMonth)}-01`)[0] ?? assert.fail('kein Zeitraum')
}

function randomStock(seed: number): Stock {
  const rnd = makeRng(seed * 7919 + 1340)
  const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1))
  const chance = (p: number): boolean => rnd() < p
  const some = <T>(list: readonly T[]): T => list[int(0, list.length - 1)] ?? assert.fail('leere Liste')
  const period = randomPeriod(int, chance)
  const days = eachDay(period.from, period.to)
  const last = days.length - 1
  const marks: string[] = []
  if (period.short) marks.push('Rumpfzeitraum')
  if (period.from.slice(0, 4) !== period.to.slice(0, 4)) marks.push('Zeitraum über den Jahreswechsel')
  if (days.some((d) => d.endsWith('-02-29'))) marks.push('29.02. im Zeitraum')
  const EDGES = ['am ersten Tag', 'am zweiten Tag', 'am vorletzten Tag', 'am letzten Tag']
  const edgeDays = [days[0], days[1], days[last - 1], days[last]]
  // Ein Ereignis an einem Tag merken: an einem der vier Ränder und am 29.02.
  const mark = (what: string, day: string): string => {
    edgeDays.forEach((d, k) => { if (d === day) marks.push(`${what} ${EDGES[k] ?? ''}`) })
    if (day.endsWith('-02-29') && day >= period.from && day <= period.to) marks.push(`${what} am 29.02.`)
    return day
  }
  // Ein Tag im Zeitraum: oft ein Rand, ein Monatserster oder -letzter, der 29.02., sonst irgendeiner.
  const cut = (): string => {
    const r = rnd()
    if (r < 0.28) return some(edgeDays) ?? period.from
    const d = days[int(0, last)] ?? period.from
    if (r < 0.4) return `${d.slice(0, 7)}-01`
    if (r < 0.52) return nextDay(`${nextDay(`${d.slice(0, 7)}-28`, 4).slice(0, 7)}-01`, -1)
    if (r < 0.6) return days.find((x) => x.endsWith('-02-29')) ?? d
    return d
  }
  const before = `${Number(period.from.slice(0, 4)) - 3}-03-15`
  const units: SnapshotUnit[] = []
  const tenancies: SnapshotTenancy[] = []
  const steps = makeRng(seed * 31 + 1362)
  const tenancy = (unitId: string, start: string, end: string | null, over: Partial<SnapshotTenancy> = {}): SnapshotTenancy => {
    const persons = over.persons ?? int(1, 5)
    const personHistory = [{ from: start, persons }]
    const first = start > period.from ? start : period.from
    const until = end !== null && end < period.to ? end : period.to
    if (over.persons === undefined && chance(0.5) && first <= until) {
      // Eine Stufe im Zeitraum, auch an seinen Rändern und am Tag des Einzugs oder Auszugs.
      const span = eachDay(first, until)
      const from = chance(0.4) ? some([first, until, ...[...edgeDays, days.find((x) => x.endsWith('-02-29'))].filter((d): d is string => d !== undefined && d >= first && d <= until)]) : span[int(0, span.length - 1)] ?? until
      if (from > start) personHistory.push({ from: mark('Personenstufe', from), persons: int(1, 6) })
    }
    // #1362: zwei Stufen vor dem Einzug, wie nach einem nachträglich verschobenen Einzug.
    if (STEPS_BEFORE_MOVE_IN && steps() < 0.3 && start > period.from) {
      personHistory.splice(0, 1, { from: nextDay(start, -200), persons: 1 + Math.floor(steps() * 5) }, { from: nextDay(start, -100), persons })
      marks.push('Personenstufen vor dem Einzug')
    }
    const model = unitId !== 'u0' && chance(0.12) ? (chance(0.5) ? 'flatRate' as const : 'inclusive' as const) : undefined
    const startMonth = start.slice(0, 7)
    const t: SnapshotTenancy = {
      id: `t${tenancies.length}-${unitId}`, unitId, tenantName: `Mieter ${tenancies.length}`, persons, personHistory, start, end,
      prepayments: [{ from: startMonth, monthlyCents: int(3000, 30000) }, ...(chance(0.4) ? [{ from: cut().slice(0, 7), monthlyCents: int(0, 30000) }] : [])],
      prepaymentOverrides: {}, baseRents: [{ from: startMonth, monthlyCents: int(30000, 90000) }],
      ...(model ? { costModel: model, ...(model === 'flatRate' ? { flatRates: [{ from: startMonth, monthlyCents: 5000 }] } : {}) } : {}),
      ...over,
    }
    if (start >= period.from && start <= period.to) mark('Einzug', start)
    if (end !== null && end >= period.from && end <= period.to) mark('Auszug', end)
    // Jahreskorrektur: die tatsächlich gezahlte Vorauszahlung des Zeitraums, auch 0.
    if (chance(0.15)) { t.prepaymentOverrides = { [period.key]: chance(0.2) ? 0 : int(1000, 300000) }; marks.push('Jahreskorrektur der Vorauszahlung') }
    // Hauswarttätigkeit: ab einem Monat, manchmal bis zu einem.
    if (!model && chance(0.25)) {
      const from = chance(0.5) ? startMonth : cut().slice(0, 7)
      const until = chance(0.4) ? cut().slice(0, 7) : undefined
      t.caretakerTasks = [{ task: chance(0.5) ? 'Gartenpflege' : 'Gebäudereinigung', from, ...(until !== undefined && until >= from ? { until } : {}) }]
    }
    tenancies.push(t)
    return t
  }
  const usageChange = (unit: SnapshotUnit, usage: 'vermietet' | 'eigen' | 'ausgenommen'): string => {
    const leapDay = days.find((x) => x.endsWith('-02-29'))
    const c = mark('Nutzungswechsel', leapDay !== undefined && chance(0.25) ? leapDay : cut())
    unit.usageChanges = [{ from: c, usage }]
    return c
  }
  const count = int(3, 6)
  for (let i = 0; i < count; i++) {
    const id = `u${i}`
    const unit: SnapshotUnit = { id, name: `Wohnung ${i}`, areaM2: int(25, 120) + (chance(0.3) ? 0.5 : 0), participates: true, mea: int(40, 300), selfPersons: int(1, 4) }
    // Die erste Wohnung ist immer in der Abrechnung und hat Fläche, damit kein Tag ohne Verteilbasis ist.
    const kind = i === 0 ? int(0, 3) : int(0, 14)
    if (kind === 0) tenancy(id, before, null)
    else if (kind === 1) {
      // Mieterwechsel: nahtlos, mit Lücke, oder (ein Fehler im Bestand) mit gemeinsamen Tagen.
      const e = cut()
      tenancy(id, before, e)
      const r = rnd()
      if (r < 0.14 && i > 0) { tenancy(id, nextDay(e, -int(0, 9)), null); marks.push('Überschneidung') } else tenancy(id, nextDay(e, r < 0.55 ? 1 : int(2, 50)), null)
    } else if (kind === 2) tenancy(id, cut(), null) // Einzug im Zeitraum
    else if (kind === 3) tenancy(id, before, cut()) // Auszug im Zeitraum
    else if (kind === 4) { /* ganz leer */ }
    else if (kind === 5) { unit.participates = false; unit.selfUsed = true }
    else if (kind === 6) { const c = usageChange(unit, 'eigen'); tenancy(id, before, nextDay(c, -int(1, 30))) } // vermietet, dann selbst
    else if (kind === 7) { unit.participates = false; unit.selfUsed = true; const c = usageChange(unit, 'vermietet'); if (chance(0.8)) tenancy(id, nextDay(c, chance(0.5) ? 0 : int(1, 30)), null) } // selbst, dann vermietet
    else if (kind === 8) { const c = usageChange(unit, 'ausgenommen'); tenancy(id, before, nextDay(c, -1)) } // scheidet aus
    else if (kind === 9) { unit.participates = false; const c = usageChange(unit, 'vermietet'); tenancy(id, c, null) } // kommt dazu
    else if (kind === 10) unit.participates = false // ganz außerhalb
    else {
      // Einheit ohne Fläche: eine leere Garage (keine Wohnung, kein Leerstand nach Personen), eine vermietete Garage ohne
      // Bewohner, oder eine Wohnung, deren Fläche fehlt und die nach dem Auszug leer steht (Wohnung, weil bewohnt).
      unit.areaM2 = 0
      if (kind === 11) marks.push('Einheit ohne Fläche, leer')
      else if (kind === 12) { tenancy(id, before, chance(0.5) ? null : cut(), { persons: 0 }); marks.push('Einheit ohne Fläche, vermietet ohne Bewohner') } else { tenancy(id, before, cut()); marks.push('Einheit ohne Fläche, bewohnt bis zum Auszug') }
    }
    units.push(unit)
  }
  const ids = units.map((u) => u.id)

  // Zähler: je Wohnung ein Kaltwasserzähler, manchmal einer mit zwei Tarifen. Die erste Ablesung meist am Vortag des
  // Zeitraums, manchmal früher (der Verbrauch davor und darin gleichmäßig je Tag) oder erst im Zeitraum (die Tage davor
  // tragen nichts); das Ende ebenso. Dazwischen Ablesungen an den Rändern, zum Auszug und frei, dazu Zählerwechsel, auch
  // als letzte Ablesung. In einem Teil der Bestände fehlt einer bewohnten Wohnung der Zähler: Hauptzähler als Basis.
  const meters: SnapshotMeter[] = []
  const readings: SnapshotReading[] = []
  const dayBefore = nextDay(period.from, -1)
  const occupied = (u: SnapshotUnit): boolean => days.some((d) => usageOn(u, d) === 'eigen' || (usageOn(u, d) === 'vermietet' && tenancies.some((t) => t.unitId === u.id && t.start <= d && (t.end === null || d <= t.end))))
  const bare = chance(0.45) ? some(units.filter(occupied)) : null
  if (bare) marks.push('Hauptzähler als Basis')
  const hasMain = bare !== null || chance(0.4)
  let metered = 0
  for (const u of units) {
    if (u === bare) continue
    const id = `z-${u.id}`
    const twoTariffs = chance(0.25)
    meters.push({ id, unitId: u.id, type: 'kaltwasser', name: id, unit: 'm³', ...(twoTariffs ? { twoTariffs: true } : {}) })
    // Neben einem Hauptzähler decken die Wohnungszähler den Zeitraum ganz: Ein Zähler mit Lücke machte ihn zur Basis, und
    // der Rest enthielte den ungemessenen Verbrauch einer vermieteten Wohnung (das rechnet der Rechner nicht nach).
    const startKind = hasMain ? 0 : rnd()
    const endKind = hasMain ? 0 : rnd()
    const dates = new Set<string>()
    if (endKind < 0.75) dates.add(period.to)
    else if (endKind < 0.88) { dates.add(nextDay(period.to, int(5, 200))); marks.push('letzte Ablesung nach dem Zeitraum') } else marks.push('keine Ablesung am Ende')
    if (chance(0.7)) for (let k = int(1, 3); k > 0; k--) dates.add(mark('Ablesung', cut()))
    for (const t of tenancies) if (t.unitId === u.id && t.end !== null && t.end >= period.from && t.end < period.to && chance(0.6)) dates.add(t.end)
    if (dates.size === 0) dates.add(days[int(0, last)] ?? period.to)
    // Eine Ablesung am 29.02., an der dann oft der Zähler gewechselt wird.
    const leapDay = chance(0.5) ? days.find((x) => x.endsWith('-02-29')) : undefined
    if (leapDay !== undefined) dates.add(mark('Ablesung', leapDay))
    const first = startKind < 0.75 ? dayBefore : startKind < 0.88 ? nextDay(period.from, -int(5, 200)) : null
    if (first === null) marks.push('keine Ablesung am Anfang')
    else if (first !== dayBefore) marks.push('erste Ablesung vor dem Zeitraum')
    const sorted = [...dates].filter((d) => first === null || d > first).sort()
    const mayReplace = sorted.slice(first === null ? 1 : 0)
    const replaceOn = !chance(0.3) || mayReplace.length === 0 ? null : leapDay !== undefined && mayReplace.includes(leapDay) && chance(0.6) ? leapDay : some(mayReplace)
    let value = int(0, 5000) / 10
    const low = (v: number): { lowValue?: number } => (twoTariffs ? { lowValue: Math.round(v * 3) / 10 } : {})
    if (first !== null) readings.push({ meterId: id, date: first, value, ...low(value) })
    sorted.forEach((date, k) => {
      if (first === null && k === 0) { readings.push({ meterId: id, date, value, ...low(value) }); return }
      // Der erste Zähler hat am Ende immer Verbrauch, sonst gäbe es in manchem Bestand nichts zu verteilen.
      const used = chance(0.15) && !(meters.length === 1 && k === sorted.length - 1) ? 0 : int(1, 900) / 10
      value = Math.round((value + used) * 10) / 10
      metered += used
      if (date === replaceOn) {
        const start = int(0, 30) / 10
        readings.push({ meterId: id, date, value: start, replacement: true, oldEndValue: value, ...low(start), ...(twoTariffs ? { oldEndLowValue: Math.round(value * 3) / 10 } : {}) })
        value = start
        mark('Zählerwechsel', date)
        if (k === sorted.length - 1) marks.push('Zählerwechsel als letzte Ablesung')
      } else readings.push({ meterId: id, date, value, ...low(value) })
    })
  }
  if (hasMain) {
    meters.push({ id: 'z-haupt', unitId: null, type: 'kaltwasser', name: 'Hauptzähler', unit: 'm³' })
    const end = Math.ceil(metered) + int(5, 300)
    readings.push({ meterId: 'z-haupt', date: dayBefore, value: 1000 }, ...(chance(0.5) && last > 3 ? [{ meterId: 'z-haupt', date: days[int(1, last - 1)] ?? period.from, value: 1000 + Math.floor(end / 3) }] : []), { meterId: 'z-haupt', date: period.to, value: 1000 + end })
  }

  // Geräte: Rauchwarnmelder je Wohnung, mit Einbau vor und im Zeitraum, Ausbau im Zeitraum, vom Mieter eingebaute.
  const equipment: SnapshotEquipment[] = []
  for (const u of units) {
    for (let k = u.id === 'u0' ? int(1, 2) : int(0, 2); k > 0; k--) {
      const inPeriod = u.id !== 'u0' && chance(0.3)
      const installedOn = inPeriod ? cut() : chance(0.2) ? String(Number(period.from.slice(0, 4)) - 2) : before
      equipment.push({
        id: `g${equipment.length}`, unitId: u.id, kind: 'smokeAlarm', label: 'Rauchwarnmelder', quantity: int(1, 4), installedOn,
        removedOn: u.id !== 'u0' && chance(0.2) ? nextDay(inPeriod ? installedOn : period.from, int(0, 30)) : null,
        ownership: chance(0.1) ? 'tenant' : chance(0.2) ? 'rented' : null, responsible: null,
      })
    }
  }
  // Mindestens ein gezähltes Gerät in der ersten Wohnung, sonst hätte der Schlüssel keine Basis.
  for (const e of equipment) if (e.unitId === 'u0') e.ownership = null

  const amount = (): number => int(1, 400000) * (chance(0.08) ? -1 : 1)
  const costItems: SnapshotCostItem[] = []
  const item = (id: string, key: CostKey, over: Partial<SnapshotCostItem> = {}): void => {
    const amountCents = over.amountCents ?? amount()
    // Leistungszeitraum: im Zeitraum, über ihn hinaus oder ohne; an der Verteilung ändert er nichts.
    const service = over.category === HEATING || !chance(0.2) ? {} : { serviceFrom: nextDay(period.from, int(-40, 60)), serviceTo: nextDay(period.to, int(-60, 40)) }
    // Lohnanteil nach § 35a: ein Teil, alles, oder ein Cent weniger als alles.
    const labor = amountCents > 0 && over.category !== HEATING && chance(0.25) ? { labor35aCents: some([int(1, amountCents), amountCents, Math.max(1, amountCents - 1)]) } : {}
    costItems.push({ id, period: period.key, category: 'Gartenpflege', description: id, amountCents, key, ...service, ...labor, ...over })
  }
  const subset = (): string[] => ['u0', ...ids.slice(1).filter(() => chance(0.5))]
  const shares = (limit: number): Record<string, number> => {
    // Die erste Wohnung hat immer einen Anteil, sonst gäbe es nichts zu verteilen.
    const raw = ids.map((_, k) => int(k === 0 ? 1 : 0, 9))
    const sum = Math.max(1, raw.reduce((a, b) => a + b, 0))
    return Object.fromEntries(ids.map((id, k) => [id, Math.floor(((raw[k] ?? 0) * limit) / sum)]))
  }
  const inPeriod = tenancies.filter((t) => t.start <= period.to && (t.end === null || t.end >= period.from))
  const notAgreed = (): { notAgreedTenancyIds: string[] } => ({ notAgreedTenancyIds: inPeriod.filter(() => chance(0.4)).map((t) => t.id) })
  const heating = { category: HEATING, heatingPlantId: PLANT, heatingTarget: 'heating' as const }
  const byTime = { ...heating, heatingPlantId: PLANT_TIME }
  // Direkt nie an eine Einheit, die den ganzen Zeitraum außerhalb ist: Die Position hätte keine Verteilbasis.
  const reachable = units.filter((u) => days.some((d) => usageOn(u, d) !== 'ausgenommen')).map((u) => u.id)
  item('flaeche', 'area')
  item('flaeche-teil', 'area', { participantUnitIds: subset() })
  item('einheiten', 'units')
  item('einheiten-teil', 'units', { participantUnitIds: subset() })
  item('personen', 'persons', { category: 'Müllbeseitigung' })
  item('personen-teil', 'persons', { category: 'Müllbeseitigung', participantUnitIds: subset() })
  item('verbrauch', 'meter', { category: 'Wasser/Abwasser', meterType: 'kaltwasser' })
  item('anteile', 'custom', { customShares: shares(chance(0.5) ? 100 : int(40, 99)) })
  // Verteilter Rest des Hauptzählers, wo jede bewohnte Wohnung einen Zähler hat: nach den Zählern, Fläche, Personen,
  // Einheiten oder beim Vermieter, auch nur auf bestimmte Wohnungen.
  if (hasMain && bare === null) {
    // #1367: „nach den Zählern“ nicht, wenn eine Einheit nur einen Teil des Zeitraums außerhalb ist.
    const partlyOutside = OPEN.has('1367') && units.some((u) => (u.usageChanges ?? []).length > 0 && days.some((d) => usageOn(u, d) === 'ausgenommen') && days.some((d) => usageOn(u, d) !== 'ausgenommen'))
    const key = some(partlyOutside ? ['area', 'persons', 'units', 'landlord'] as const : ['meter', 'area', 'persons', 'units', 'landlord'] as const)
    item('verbrauch-rest', 'meter', { category: 'Wasser/Abwasser', meterType: 'kaltwasser', meterRest: { referenceMeterId: null, behindMeterIds: null, key, unitIds: key !== 'meter' && key !== 'landlord' && chance(0.4) ? subset() : null, subMeters: [] } })
    marks.push('Verbrauch mit verteiltem Rest')
  }
  // Direkt bevorzugt an eine Wohnung mit Mieterwechsel im Zeitraum, dazu eine zweite Position an irgendeine.
  const changed = reachable.filter((id) => inPeriod.filter((t) => t.unitId === id).length > 1)
  item('direkt', 'direct', { directUnitId: some(changed.length > 0 ? changed : reachable) })
  item('direkt-2', 'direct', { directUnitId: some(reachable) })
  item('geraete', 'devices', { category: 'Sonstige Betriebskosten', deviceKind: 'smokeAlarm', keyAgreedTenancyIds: tenancies.map((t) => t.id) })
  item('mea', 'external', { externalBasis: { measure: 'mea', total: 1000, totalCents: 5000000 } })
  item('grad-flaeche', 'area', heating)
  item('grad-einheiten', 'units', heating)
  item('grad-anteile', 'custom', { ...heating, customShares: shares(100) })
  item('grad-direkt', 'direct', { ...heating, directUnitId: some(reachable) })
  // Personentage bleiben bei „nur Heizung“ nach Tagen; eine Anlage, die beim Wechsel nach Zeit teilt, ebenso.
  item('grad-personen', 'persons', heating)
  item('zeit-flaeche', 'area', byTime)
  item('zeit-direkt', 'direct', { ...byTime, directUnitId: some(reachable) })
  // Nicht vereinbart, bei verschiedenen Schlüsseln.
  item('nv-flaeche', 'area', notAgreed())
  item('nv-personen', 'persons', { category: 'Müllbeseitigung', ...notAgreed() })
  item('nv-verbrauch', 'meter', { category: 'Wasser/Abwasser', meterType: 'kaltwasser', ...notAgreed() })
  item('nv-anteile', 'custom', { customShares: shares(100), ...notAgreed() })
  // Hauswarttätigkeiten: markierte Positionen der beiden Tätigkeiten, eine davon zugleich „nicht vereinbart“.
  item('hw-garten', 'area', { category: 'Gartenpflege', doneByCaretaker: true })
  item('hw-reinigung', 'persons', { category: 'Gebäudereinigung', doneByCaretaker: true, ...(chance(0.3) ? notAgreed() : {}) })
  item('hw-einheiten', 'units', { category: 'Gebäudereinigung', doneByCaretaker: true })
  // Einzelbeträge je Mietverhältnis und für die eigene Wohnung: drei Positionen, zusammen unter dem Betrag, genau der
  // Betrag (kein Rest beim Vermieter) und als Heizkosten eines Messdienstes.
  const amountsItem = (id: string, exactly: boolean, over: Partial<SnapshotCostItem> = {}): void => {
    const whole = int(1000, 400000)
    const givenTo = inPeriod.filter((_, k) => (exactly && k === 0) || chance(0.7))
    const selfUnits = units.filter((u) => u.selfUsed && chance(0.7))
    const part = (): number => Math.floor((rnd() * whole) / (givenTo.length + selfUnits.length + 1))
    const tenancyAmounts = Object.fromEntries(givenTo.map((t) => [t.id, part()]))
    const selfAmounts = Object.fromEntries(selfUnits.map((u) => [u.id, part()]))
    const given = [...Object.values(tenancyAmounts), ...Object.values(selfAmounts)].reduce((a, b) => a + b, 0)
    item(id, 'amounts', { amountCents: exactly && given > 0 ? given : whole, tenancyAmounts, selfAmounts, ...over })
  }
  amountsItem('einzel', false)
  amountsItem('einzel-genau', true)
  amountsItem('einzel-heizung', false, { category: HEATING })

  const previous = periodsBetween({ startMonth: Number(period.from.slice(5, 7)), changes: [] }, dayBefore, dayBefore)[0] ?? assert.fail('kein Vorzeitraum')
  const plant = { name: 'Heizung', energy: 'gas' as const, method: 'manual' as const, source: 'building' as const, devicesRemote: 'unknown' as const, devicesInstalledAfter2021: 'unknown' as const, newDevicesInstall: null, units: null }
  const snapshot: Snapshot = {
    period, previousPeriod: previous, year: Number(period.from.slice(0, 4)), propertyId: null,
    units, tenancies, costItems, meters, readings, payments: [], closedSettlement: null, equipment,
    heatingPlants: [{ ...plant, id: PLANT, changeSplit: 'degreeDays' }, { ...plant, id: PLANT_TIME, changeSplit: 'time' }],
  }
  return { snapshot, marks }
}

// Eine Wohnung mit einzeln vermieteten Zimmern neben gewöhnlichen Wohnungen (#573). Der Schnappschuss entsteht über
// `snapshotOfPeriod` wie im Betrieb; der Rechner liest daraus nur die gespeicherten Flächen und rechnet die Anteile selbst.
function randomRoomStock(seed: number): Stock {
  const rnd = makeRng(seed * 104729 + 573)
  const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1))
  const chance = (p: number): boolean => rnd() < p
  const some = <T>(list: readonly T[]): T => list[int(0, list.length - 1)] ?? assert.fail('leere Liste')
  const period = randomPeriod(int, chance)
  const days = eachDay(period.from, period.to)
  const cut = (): string => days[int(0, days.length - 1)] ?? period.from
  const before = `${Number(period.from.slice(0, 4)) - 2}-06-01`
  const units: SnapshotUnit[] = []
  const tenancies: SnapshotTenancy[] = []
  const tenancy = (unitId: string, start: string, end: string | null): void => {
    const persons = int(1, 3)
    tenancies.push({
      id: `t${tenancies.length}-${unitId}`, unitId, tenantName: `Mieter ${tenancies.length}`, persons, start, end,
      personHistory: [{ from: start, persons }, ...(chance(0.3) ? [{ from: cut(), persons: int(1, 4) }].filter((x) => x.from > start) : [])],
      prepayments: [{ from: start.slice(0, 7), monthlyCents: int(3000, 20000) }], prepaymentOverrides: {}, baseRents: [{ from: start.slice(0, 7), monthlyCents: int(20000, 60000) }],
    })
  }
  // Die Wohnung: mit Fläche (größer als die Zimmer zusammen: Küche, Bad, Flur) oder ohne, mit und ohne Miteigentumsanteile.
  const noFlatArea = chance(0.15)
  units.push({ id: 'w', name: 'Wohngemeinschaft', areaM2: noFlatArea ? 0 : int(70, 140), participates: false, ...(chance(0.7) ? { mea: int(100, 300) } : {}) })
  const roomCount = int(2, 4)
  const zeroRooms = chance(0.08)
  for (let i = 0; i < roomCount; i++) {
    const id = `w-z${i}`
    const unit: SnapshotUnit = { id, name: `Zimmer ${i}`, areaM2: zeroRooms ? 0 : int(9, 25) + (chance(0.3) ? 0.5 : 0), participates: true, parentUnitId: 'w', selfPersons: int(1, 2), mea: int(10, 60) }
    const kind = i === 0 ? int(0, 3) : int(0, 8)
    if (kind === 0) tenancy(id, before, null)
    else if (kind === 1) { const e = cut(); tenancy(id, before, e); tenancy(id, nextDay(e, chance(0.5) ? 1 : int(2, 40)), null) } else if (kind === 2) tenancy(id, cut(), null)
    else if (kind === 3) tenancy(id, before, cut())
    else if (kind === 4) { /* leeres Zimmer */ } else if (kind === 5) { unit.participates = false; unit.selfUsed = true } else if (kind === 6) { const c = cut(); unit.usageChanges = [{ from: c, usage: 'eigen' }]; tenancy(id, before, nextDay(c, -1)) } else if (kind === 7) { const c = cut(); unit.participates = false; unit.selfUsed = true; unit.usageChanges = [{ from: c, usage: 'vermietet' }]; tenancy(id, c, null) } else unit.participates = false // Zimmer außerhalb der Abrechnung
    units.push(unit)
  }
  for (let i = 0, n = int(1, 2); i < n; i++) {
    const id = `u${i}`
    units.push({ id, name: `Wohnung ${i}`, areaM2: int(40, 110), participates: true, mea: int(60, 300), selfPersons: 2 })
    if (i === 0 || chance(0.7)) tenancy(id, before, i > 0 && chance(0.4) ? cut() : null)
  }
  const roomIds = units.filter((u) => u.parentUnitId).map((u) => u.id)
  const basisIds = units.filter((u) => u.id !== 'w').map((u) => u.id)

  const flatMeter = chance(0.6)
  const meters: SnapshotMeter[] = []
  const readings: SnapshotReading[] = []
  for (const unitId of flatMeter ? ['w', ...basisIds.filter((x) => !roomIds.includes(x))] : basisIds) {
    const id = `z-${unitId}`
    meters.push({ id, unitId, type: 'kaltwasser', name: id, unit: 'm³' })
    let value = int(0, 3000) / 10
    for (const date of [nextDay(period.from, -1), ...[...new Set([...(chance(0.6) ? [cut(), cut()] : []), period.to])].sort()]) {
      readings.push({ meterId: id, date, value })
      value = Math.round((value + int(1, 600) / 10) * 10) / 10
    }
  }
  const amount = (): number => int(1, 400000) * (chance(0.08) ? -1 : 1)
  const costItems: SnapshotCostItem[] = []
  const item = (id: string, key: CostKey, over: Partial<SnapshotCostItem> = {}): void => { costItems.push({ id, period: period.key, category: 'Gartenpflege', description: id, amountCents: amount(), key, ...over }) }
  const raw = basisIds.map((_, k) => int(k === 0 ? 1 : 0, 9))
  const sum = raw.reduce((a, b) => a + b, 0)
  item('flaeche', 'area')
  item('flaeche-teil', 'area', { participantUnitIds: basisIds.filter((x, k) => k === 0 || x === 'u0' || chance(0.6)) })
  item('einheiten', 'units')
  item('personen', 'persons', { category: 'Müllbeseitigung' })
  item('mea', 'external', { externalBasis: { measure: chance(0.6) ? 'mea' : chance(0.5) ? 'area' : 'units', total: 1000, totalCents: 5000000 } })
  item('direkt', 'direct', { directUnitId: some(roomIds.filter((x) => { const u = units.find((y) => y.id === x); return u !== undefined && days.some((d) => usageOn(u, d) !== 'ausgenommen') })) })
  item('anteile', 'custom', { customShares: Object.fromEntries(basisIds.map((x, k) => [x, Math.floor(((raw[k] ?? 0) * 100) / sum)])) })
  item('verbrauch', 'meter', { category: 'Wasser/Abwasser', meterType: 'kaltwasser', ...(flatMeter && chance(0.5) ? { roomSplit: chance(0.5) ? 'persons' as const : 'area' as const } : {}) })
  const previous = periodsBetween({ startMonth: Number(period.from.slice(5, 7)), changes: [] }, nextDay(period.from, -1), nextDay(period.from, -1))[0] ?? assert.fail('kein Vorzeitraum')
  const snapshot = snapshotOfPeriod({ units, tenancies, costItems, meters, readings, payments: [], closedSettlements: [] }, period, previous)
  return { snapshot, marks: [flatMeter ? 'Zimmer mit Zähler der Wohnung' : 'Zimmer mit eigenen Zählern', ...(noFlatArea ? ['Wohnung mit Zimmern ohne eigene Fläche'] : []), ...(zeroRooms ? ['Zimmer ohne Flächen'] : [])] }
}

// ---------- Abdeckung ----------

const VARIANTS = ['Fläche', 'Einheiten', 'Personen', 'Verbrauch', 'Verbrauch mit Ablesung im Zeitraum', 'Verbrauch mit Zählerwechsel', 'Verbrauch mit zwei Tarifen',
  'Verbrauch mit Rest des Hauptzählers', 'Verbrauch mit verteiltem Rest', 'Anteile', 'Direkt', 'Geräte', 'Miteigentum', 'Gradtage', 'Gradtage bei Personen', 'Aufteilung nach Zeit',
  'Nicht vereinbart', 'Hauswarttätigkeit', 'Leistungszeitraum', 'Lohnanteil', 'Zimmer', 'Zimmer mit Zähler der Wohnung', 'Zimmer mit eigenen Zählern'] as const
const FEATURES = ['Mieterwechsel', 'Leerstand', 'Eigennutzung', 'Nutzungswechsel', 'Einzug mitten im Monat'] as const
type Variant = typeof VARIANTS[number]
type Feature = typeof FEATURES[number]
// Was jeder Lauf mindestens einmal enthalten muss, neben Schlüssel mal Besonderheit: jedes Ereignis an jedem Rand.
const EVENTS = ['Einzug', 'Auszug', 'Nutzungswechsel', 'Personenstufe', 'Ablesung', 'Zählerwechsel']
const REQUIRED_MARKS = [
  ...EVENTS.flatMap((e) => ['am ersten Tag', 'am zweiten Tag', 'am vorletzten Tag', 'am letzten Tag', 'am 29.02.'].map((d) => `${e} ${d}`)),
  'Zählerwechsel als letzte Ablesung', 'keine Ablesung am Anfang', 'keine Ablesung am Ende', 'erste Ablesung vor dem Zeitraum', 'letzte Ablesung nach dem Zeitraum',
  'Rumpfzeitraum', 'Zeitraum über den Jahreswechsel', '29.02. im Zeitraum', 'Überschneidung', 'Hauptzähler als Basis', 'Jahreskorrektur der Vorauszahlung',
  'Einheit ohne Fläche, leer', 'Einheit ohne Fläche, vermietet ohne Bewohner', 'Einheit ohne Fläche, bewohnt bis zum Auszug',
  'Wohnung mit Zimmern ohne eigene Fläche', 'Zimmer ohne Flächen', 'Verbrauch mit verteiltem Rest',
  ...(STEPS_BEFORE_MOVE_IN ? ['Personenstufen vor dem Einzug'] : []),
]

function variantsOf(stock: Stock, item: SnapshotCostItem): Variant[] {
  const { snapshot } = stock
  if (snapshot.rooms) return [item.key !== 'meter' ? 'Zimmer' : stock.marks.includes('Zimmer mit Zähler der Wohnung') ? 'Zimmer mit Zähler der Wohnung' : 'Zimmer mit eigenen Zählern']
  const found: Variant[] = []
  if (item.category === HEATING) found.push(item.heatingPlantId === PLANT_TIME ? 'Aufteilung nach Zeit' : item.key === 'persons' ? 'Gradtage bei Personen' : 'Gradtage')
  else if (item.key === 'area') found.push('Fläche')
  else if (item.key === 'units') found.push('Einheiten')
  else if (item.key === 'persons') found.push('Personen')
  else if (item.key === 'custom') found.push('Anteile')
  else if (item.key === 'direct') found.push('Direkt')
  else if (item.key === 'devices') found.push('Geräte')
  else if (item.key === 'external') found.push('Miteigentum')
  else if (item.key === 'meter') {
    const inside = snapshot.readings.filter((r) => r.meterId !== 'z-haupt' && r.date >= snapshot.period.from && r.date < snapshot.period.to)
    found.push(item.meterRest ? 'Verbrauch mit verteiltem Rest' : 'Verbrauch')
    if (inside.some((r) => !r.replacement)) found.push('Verbrauch mit Ablesung im Zeitraum')
    if (inside.some((r) => r.replacement)) found.push('Verbrauch mit Zählerwechsel')
    if (snapshot.meters.some((m) => m.twoTariffs)) found.push('Verbrauch mit zwei Tarifen')
    if (stock.marks.includes('Hauptzähler als Basis')) found.push('Verbrauch mit Rest des Hauptzählers')
  }
  if ((item.notAgreedTenancyIds ?? []).length > 0) found.push('Nicht vereinbart')
  if (item.doneByCaretaker) found.push('Hauswarttätigkeit')
  if (item.serviceFrom !== undefined) found.push('Leistungszeitraum')
  if ((item.labor35aCents ?? 0) > 0) found.push('Lohnanteil')
  return found
}

// Welche Besonderheiten an dieser Position wirklich Geld bewegen: gemessen an den Empfängern, die etwas tragen.
function featuresOf(snapshot: Snapshot, item: SnapshotCostItem, exact: ReadonlyMap<string, number>): Feature[] {
  const { period } = snapshot
  const carries = (recipient: string): boolean => Math.abs(exact.get(recipient) ?? 0) > 1e-9
  const relevant = snapshot.units.filter((u) => (item.key === 'direct' ? u.id === item.directUnitId
    : item.key === 'custom' ? (item.customShares?.[u.id] ?? 0) > 0
      : !item.participantUnitIds || item.participantUnitIds.includes(u.id)))
  const paying = snapshot.tenancies.filter((t) => carries(t.id) && relevant.some((u) => u.id === t.unitId))
  const found: Feature[] = []
  if (relevant.some((u) => paying.filter((t) => t.unitId === u.id).length > 1)) found.push('Mieterwechsel')
  if (carries('vacancy')) found.push('Leerstand')
  if (carries('selfUse')) found.push('Eigennutzung')
  if (relevant.some((u) => (u.usageChanges ?? []).some((c) => c.from > period.from && c.from <= period.to)) && (carries('selfUse') || carries('outsideUnit') || item.key !== 'direct')) found.push('Nutzungswechsel')
  if (paying.some((t) => t.start > period.from && t.start <= period.to && t.start.slice(8) !== '01')) found.push('Einzug mitten im Monat')
  return found
}

// ---------- Vergleich ----------

// Gleitkommarauschen: Kern und Rechner zählen dieselbe Summe in verschiedener Reihenfolge zusammen (der Rechner über
// bis zu 366 Tage). Bei Beträgen bis 4.000 € bleibt das weit unter einem Millionstel Cent; die Schranke wächst mit dem Betrag.
const noise = (amountCents: number): number => 1e-6 * Math.max(1, Math.abs(amountCents) / 100)

type Counts = { items: number, lines: number, roundedExactly: number, skipped: number, known1351: number, known1351Cent: number, knownFlatVacancy: number, overlapping: number, labor: number, laborExactly: number, amounts: number, coverage: Map<string, number>, marks: Map<string, number> }
const newCounts = (): Counts => ({ items: 0, lines: 0, roundedExactly: 0, skipped: 0, known1351: 0, known1351Cent: 0, knownFlatVacancy: 0, overlapping: 0, labor: 0, laborExactly: 0, amounts: 0, coverage: new Map(), marks: new Map() })

function compare(stock: Stock, seed: number, counts: Counts): void {
  const { snapshot } = stock
  const traces: AllocationTrace[] = []
  const settlement = computeSettlement(snapshot, { onAllocation: (a) => traces.push(a) })
  for (const m of new Set(stock.marks)) counts.marks.set(m, (counts.marks.get(m) ?? 0) + 1)
  const check = (item: SnapshotCostItem): void => {
    const where = `Startwert ${seed}, Position ${item.id} (${item.amountCents} ct, ${snapshot.period.from} bis ${snapshot.period.to})`
    if (!supports(snapshot, item)) { counts.skipped++; return }
    const trace = traces.find((t) => t.costItemId === item.id) ?? assert.fail(`${where}: ohne Verteilung`)
    const own = dayByDay(snapshot, item)
    if (own.kind === 'noBasis') {
      assert.ok(trace.forced, `${where}: Der Rechner findet keine Verteilbasis, der Kern verteilt trotzdem: ${JSON.stringify(trace.lines)}`)
      counts.skipped++
      return
    }
    assert.ok(!trace.forced, `${where}: Der Kern verteilt nicht, der Rechner schon: ${JSON.stringify([...own.exact])}`)
    counts.items++
    if (item.key === 'amounts') counts.amounts++
    // Summe je Position: genau der Betrag.
    assert.equal(trace.lines.reduce((a, l) => a + l.cents, 0), item.amountCents, `${where}: Die Cent ergeben nicht den Betrag`)
    // **#1351**: Ist der Hauptzähler die Basis und sein Rest (auch) Eigenanteil, zählt die Spur
    // diesen Rest ein zweites Mal als Rest des Hauptzählers und nimmt ihn vom Leerstand; der Kern schiebt die Cent erst
    // nach dem Runden zurück. Gerundet wird dann über eine Zeile mehr, und ein Mieter kann einen Cent neben der Regel
    // liegen (kleinster Fall: 100 ct, Mieter 413, leere Wohnung 971, Hauptzähler 2.000 m³, selbstgenutzte Wohnung ohne
    // Zähler: genau 20,65 ct, nach der Regel 21, im Kern 20). Nur dort gilt für die Spur der beiden Zeilen nichts und für
    // die Cent ein Cent Spielraum; die genauen Anteile aller übrigen Empfänger und die Gründe der Abrechnung gelten voll.
    const known1351 = OPEN.has('1351') && item.key === 'meter' && Math.abs(own.selfRest) > noise(item.amountCents) && Math.abs(own.exact.get('vacancy') ?? 0) > noise(item.amountCents)
    if (known1351) counts.known1351++
    // **Überschneidende Mietverhältnisse** (nur an Positionen, an denen zwei Mietverhältnisse an einem Tag dieselbe Einheit
    // tragen, nicht im ganzen Bestand) sind ein Fehler im Bestand, den der Kern meldet und „wie erfasst“ rechnet: Jeder
    // Mieter trägt seinen Anteil, als wäre er allein. Was die Mieter zusammen zu viel tragen, fehlt beim Vermieter; bei
    // welchem seiner Gründe, sagt keine Regel (der Kern kürzt den ersten, der etwas hat). Dort werden die Reste des
    // Vermieters deshalb zusammen verglichen, Mieter, Eigenanteil, Pauschale, Inklusivmiete und „nicht vereinbart“ einzeln.
    const overlapping = own.overlap
    if (overlapping) counts.overlapping++
    const RESTS = overlapping ? ['outsideUnit', 'customRest', 'mainMeterRest', 'noDevices', 'vacancy'] : []
    const fold = <T>(lines: Map<string, T>, sum: (a: T | undefined, b: T) => T): Map<string, T> => {
      if (RESTS.length === 0) return lines
      const out = new Map<string, T>()
      for (const [recipient, value] of lines) { const key = RESTS.includes(recipient) ? 'Reste des Vermieters' : recipient; out.set(key, sum(out.get(key), value)) }
      return out
    }
    // **#1368: Leere Tage eines Zimmers am Zähler der Wohnung** stehen im Kern unter „außerhalb“ statt
    // unter Leerstand. Beide trägt der Vermieter, nur der Grund ist der falsche. Erwartet wird dort, was der Kern ausweist:
    // Der Leerstand der Zimmer wandert in der Erwartung zu „außerhalb“, alles Übrige gilt voll.
    const expectedExact = new Map(own.exact)
    if (OPEN.has('1368') && Math.abs(own.flatVacancy) > 0) {
      counts.knownFlatVacancy++
      expectedExact.set('vacancy', (expectedExact.get('vacancy') ?? 0) - own.flatVacancy)
      expectedExact.set('outsideUnit', (expectedExact.get('outsideUnit') ?? 0) + own.flatVacancy)
    }
    type Line = { landlord: boolean, exact: number, cents: number, laborExact: number, laborCents: number }
    const kernel = fold<Line>(new Map(trace.lines.map((l) => [l.recipient, l])), (a, b) => (a ? { landlord: true, exact: a.exact + b.exact, cents: a.cents + b.cents, laborExact: a.laborExact + b.laborExact, laborCents: a.laborCents + b.laborCents } : b))
    const expectedOf = fold<number>(expectedExact, (a, b) => (a ?? 0) + b)
    const rounded = roundDayByDay(item.amountCents, expectedOf)
    if (RESTS.length > 0) rounded.ambiguous = true
    const isTenant = (recipient: string): boolean => snapshot.tenancies.some((t) => t.id === recipient)
    for (const recipient of new Set([...expectedOf.keys(), ...kernel.keys()])) {
      const line = kernel.get(recipient)
      const expected = expectedOf.get(recipient) ?? 0
      const cents = line?.cents ?? 0
      if (line) assert.equal(line.landlord, !isTenant(recipient), `${where}: ${recipient} steht auf der falschen Seite`)
      counts.lines++
      if (known1351 && (recipient === 'mainMeterRest' || recipient === 'vacancy')) continue
      // Rohwerte: derselbe genaue Anteil.
      // Ein negativer Rest unter einem halben Cent ist im Kern 0 (nur bei Überschneidung möglich).
      const tinyNegative = recipient === 'Reste des Vermieters' && Math.abs(expected) < 0.5 ? 0.5 : 0
      assert.ok(Math.abs((line?.exact ?? 0) - expected) <= noise(item.amountCents) + tinyNegative, `${where}: ${recipient} trägt im Kern ${line?.exact ?? 0} ct, Tag für Tag gerechnet ${expected} ct`)
      // Cent: nach der einen Rundungsregel derselbe Cent. Liegen zwei Reste gleichauf, entscheidet Rauschen, wer den
      // Restcent bekommt; dann gilt nur, dass die Zeile ihr genauer Wert ab- oder aufgerundet ist.
      if (known1351) {
        assert.ok(Math.abs(cents - (rounded.cents.get(recipient) ?? 0)) <= 1, `${where}: ${recipient} bekommt ${cents} ct, nach der Regel ${rounded.cents.get(recipient) ?? 0} ct (#1351 erklärt nur einen Cent)`)
        if (!rounded.ambiguous && cents !== (rounded.cents.get(recipient) ?? 0)) counts.known1351Cent++
      } else if (rounded.ambiguous) assert.ok(Math.abs(cents - expected) < (recipient === 'Reste des Vermieters' ? RESTS.length : 1) + noise(item.amountCents), `${where}: ${recipient} bekommt ${cents} ct bei genau ${expected} ct`)
      else { assert.equal(cents, rounded.cents.get(recipient) ?? 0, `${where}: ${recipient} bekommt den falschen Cent`); counts.roundedExactly++ }
      // Die Abrechnung des Mieters weist genau diese Zeile aus.
      const row = settlement.statements.find((s) => s.tenancyId === recipient)?.rows.find((r) => r.costItemId === item.id)
      if (isTenant(recipient)) assert.equal(row?.shareCents ?? 0, cents, `${where}: Die Abrechnung von ${recipient} nennt einen anderen Betrag`)
      // Lohnanteil nach § 35a (verteilung.md, „§35a-Lohn wird innerhalb der Kostenanteile verteilt“): genau Lohn × Anteil ÷
      // Betrag, je Zeile nie über dem Kostenanteil, ab- oder aufgerundet, solange der Kostenanteil es zulässt.
      const labor = item.labor35aCents ?? 0
      if (labor > 0 && line) {
        const laborExact = (labor * expected) / item.amountCents
        assert.ok(Math.abs(line.laborExact - laborExact) <= noise(item.amountCents), `${where}: Lohn von ${recipient} im Kern genau ${line.laborExact} ct, gerechnet ${laborExact} ct`)
        assert.ok(line.laborCents >= 0 && line.laborCents <= Math.max(0, cents), `${where}: Lohn von ${recipient} ${line.laborCents} ct liegt über dem Kostenanteil ${cents} ct`)
        assert.ok(Math.abs(line.laborCents - laborExact) < 1 + noise(item.amountCents) || line.laborCents === Math.max(0, cents), `${where}: Lohn von ${recipient} ${line.laborCents} ct bei genau ${laborExact} ct`)
        if (isTenant(recipient)) assert.equal(row?.labor35aCents ?? 0, line.laborCents, `${where}: Die Abrechnung von ${recipient} nennt einen anderen Lohnanteil`)
      }
    }
    const labor = item.labor35aCents ?? 0
    if (labor > 0) {
      // Bei einer Überschneidung tragen die Mieter mehr als den Betrag und damit auch mehr als den Lohn.
      if (!overlapping) assert.equal(trace.lines.reduce((a, l) => a + l.laborCents, 0), labor, `${where}: Die Lohnanteile ergeben nicht den Lohn der Rechnung`)
      // Der einzelne Cent des Lohns nach derselben Regel, wo keine Zeile an ihren Kostenanteil stößt und kein Gleichstand ist.
      const own35a = roundLaborDayByDay(labor, item.amountCents, expectedExact, new Map(trace.lines.map((l) => [l.recipient, l.cents])))
      counts.labor++
      if (!own35a.ambiguous && !known1351 && RESTS.length === 0) {
        for (const l of trace.lines) assert.equal(l.laborCents, own35a.cents.get(l.recipient) ?? 0, `${where}: ${l.recipient} bekommt den falschen Cent des Lohns`)
        counts.laborExactly++
      }
    }
    // Was die Abrechnung beim Vermieter je Grund ausweist: der gerundete Wert des Grundes, zusammen der Rest des Betrags.
    const parts = settlement.landlord.rows.find((r) => r.costItemId === item.id)?.landlordParts ?? []
    for (const reason of new Set([...parts.map((x) => x.reason), ...[...expectedExact.keys()].filter(isLandlord)])) {
      const got = parts.filter((x) => x.reason === reason).reduce((a, x) => a + x.cents, 0)
      // Bei einer Überschneidung verrechnet der Kern den negativen Rest mit den übrigen Gründen; es gilt nur die Summe unten.
      if (overlapping) continue
      if (known1351) assert.ok(Math.abs(got - (expectedExact.get(reason) ?? 0)) < 2, `${where}: Grund ${reason} steht mit ${got} ct in der Abrechnung, Tag für Tag gerechnet ${expectedExact.get(reason) ?? 0} ct`)
      else assert.equal(got, kernel.get(reason)?.cents ?? 0, `${where}: Grund ${reason} steht mit ${got} ct in der Abrechnung, in der Verteilung mit ${kernel.get(reason)?.cents ?? 0} ct`)
    }
    assert.equal(parts.reduce((a, x) => a + x.cents, 0), item.amountCents - trace.lines.filter((l) => !l.landlord).reduce((a, l) => a + l.cents, 0), `${where}: Gründe des Vermieters und Mieter ergeben nicht den Betrag`)
    const features = featuresOf(snapshot, item, own.exact)
    for (const v of variantsOf(stock, item)) for (const f of features) counts.coverage.set(`${v} × ${f}`, (counts.coverage.get(`${v} × ${f}`) ?? 0) + 1)
  }
  for (const item of snapshot.costItems) {
    try {
      check(item)
    } catch (error) {
      // Der Bestand erst im Fehlerfall: Ihn bei jeder Prüfung in die Meldung zu schreiben, kostete das Dreifache der Rechnung.
      if (!(error instanceof assert.AssertionError)) throw error
      const own = dayByDay(snapshot, item)
      const trace = traces.find((t) => t.costItemId === item.id)
      assert.fail(`${error.message}\n  Rechner: ${JSON.stringify(own.kind === 'shares' ? [...own.exact] : own.kind)}\n  Kern:    ${JSON.stringify(trace?.lines.map((l) => [l.recipient, l.exact, l.cents, l.laborCents]))}\n  Bestand: ${JSON.stringify(snapshot)}`)
    }
  }
  // Monatsanteile der Vorauszahlung je Abrechnung, mit Jahreskorrektur.
  for (const statement of settlement.statements) {
    const t = snapshot.tenancies.find((x) => x.id === statement.tenancyId) ?? assert.fail(`Startwert ${seed}: Abrechnung ohne Mietverhältnis`)
    assert.equal(statement.prepaymentCents, prepaymentDayByDay(t, snapshot.period.from, snapshot.period.to, snapshot.period.key).cents, `Startwert ${seed}: Vorauszahlung von ${t.id} (${t.start} bis ${t.end ?? 'offen'}, ${JSON.stringify(t.prepayments)}, ${JSON.stringify(t.prepaymentOverrides)})`)
  }
}

test('Gegenprobe: Jede Position ergibt im Kern, was Tag für Tag aus dem Bestand herauskommt, für jeden Schlüssel mit jeder Besonderheit und an jedem Rand', () => {
  const counts = newCounts()
  // INV_ALL=1 hält beim ersten Fehler nicht an, sondern zählt je Position und nennt je Position den ersten (zum Suchen).
  const failures = new Map<string, { count: number, first: string }>()
  for (let seed = FIRST; seed <= SEEDS; seed++) {
    // Auf jeden Bestand ohne Zimmer kommt einer mit Zimmern (er ist klein und rechnet schnell).
    const run = (): void => { compare(randomStock(seed), seed, counts); compare(randomRoomStock(seed), seed, counts) }
    if (!process.env.INV_ALL) { run(); continue }
    try { run() } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      const key = `${/Position ([\w-]+)/.exec(message)?.[1] ?? 'Vorauszahlung'}${message.includes('"rooms"') ? ' (Zimmer)' : ''}`
      failures.set(key, { count: (failures.get(key)?.count ?? 0) + 1, first: failures.get(key)?.first ?? message })
    }
  }
  if (failures.size > 0) assert.fail([...failures].map(([key, f]) => `${f.count}-mal ${key}: ${f.first.slice(0, Number(process.env.INV_ALL) > 1 ? 20000 : 700)}`).join('\n\n'))
  const table = VARIANTS.map((v) => `${v}: ${FEATURES.map((f) => `${f} ${counts.coverage.get(`${v} × ${f}`) ?? 0}`).join(', ')}`).join('\n')
  const marks = REQUIRED_MARKS.map((m) => `${m} ${counts.marks.get(m) ?? 0}`).join('; ')
  if (process.env.INV_SHOW) console.log(`${counts.items} Positionen, ${counts.lines} Zeilen, davon ${counts.roundedExactly} auf den Cent bestimmt, ${counts.skipped} ausgelassen, #1351: ${counts.known1351} Positionen, ${counts.known1351Cent} Zeilen einen Cent daneben; leere Zimmertage unter „außerhalb“: ${counts.knownFlatVacancy}; Positionen mit Überschneidung ${counts.overlapping}; Lohn ${counts.labor}, davon ${counts.laborExactly} auf den Cent; Einzelbeträge ${counts.amounts}\n${table}\n${marks}`)
  // Jede Kombination kommt wirklich vor; sonst prüfte der Test sie nur dem Namen nach.
  const missing = [...VARIANTS.flatMap((v) => FEATURES.map((f) => `${v} × ${f}`)).filter((k) => (counts.coverage.get(k) ?? 0) === 0), ...REQUIRED_MARKS.filter((m) => (counts.marks.get(m) ?? 0) === 0)]
  assert.deepEqual(missing, [], `Das kommt in ${SEEDS} Beständen nie vor:\n${table}\n${marks}`)
  assert.equal(counts.skipped, 0, 'Der Erzeuger baut nur Positionen, die der Rechner rechnet und die eine Verteilbasis haben')
  assert.ok(counts.roundedExactly >= counts.lines * 0.97, `Der Cent ist nur bei ${counts.roundedExactly} von ${counts.lines} Zeilen bestimmt`)
  assert.ok(counts.amounts > 0 && counts.laborExactly >= counts.labor * 0.9 && counts.overlapping > 0, `Einzelbeträge ${counts.amounts}, Lohn auf den Cent ${counts.laborExactly} von ${counts.labor}`)
})

// ---------- Vorauszahlung ----------

test('Gegenprobe: Die Vorauszahlung der Abrechnung ist die Summe der Monatsanteile, Tag für Tag gezählt (Staffeln, angebrochene Monate, Heizstaffel)', () => {
  const rnd = makeRng(13380)
  let [checked, partial, steps, heating] = [0, 0, 0, 0]
  for (let i = 0; i < SEEDS; i++) {
    const { tenancy } = randomRentStock(rnd)
    const t: SnapshotTenancy = { ...tenancy, id: 't', unitId: 'w' }
    for (let year = 2019; year <= 2028; year++) {
      const period = calendarYearPeriod(year)
      if (t.start > period.to || (t.end !== null && t.end < period.from)) continue
      const snapshot: Snapshot = {
        period, previousPeriod: calendarYearPeriod(year - 1), year, propertyId: null,
        units: [{ id: 'w', name: 'Wohnung', areaM2: 60, participates: true }], tenancies: [t],
        costItems: [{ id: 'k', period: period.key, category: 'Gartenpflege', description: 'Garten', amountCents: 12000, key: 'area' }],
        meters: [], readings: [], payments: [], closedSettlement: null,
      }
      const statement = computeSettlement(snapshot).statements.find((s) => s.tenancyId === 't') ?? assert.fail(`Fall ${i}, ${year}: keine Abrechnung`)
      const own = prepaymentDayByDay(t, period.from, period.to)
      const where = `Fall ${i}, ${year}: ${JSON.stringify(t)}`
      assert.equal(statement.prepaymentCents, own.cents, where)
      assert.equal(statement.heatingPrepaymentCents ?? 0, own.heatingCents, `Heizstaffel, ${where}`)
      checked++
      if ((t.start > period.from && t.start.slice(8) !== '01') || (t.end !== null && t.end < period.to && nextDay(t.end).slice(8) !== '01')) partial++
      if ((t.prepayments ?? []).some((s) => s.from > period.from.slice(0, 7) && s.from <= period.to.slice(0, 7))) steps++
      if (own.heatingCents > 0) heating++
    }
  }
  assert.ok(checked > SEEDS && partial > 0 && steps > 0 && heating > 0, `geprüft ${checked}, angebrochener Monat ${partial}, Stufe im Jahr ${steps}, Heizstaffel ${heating}`)
})
