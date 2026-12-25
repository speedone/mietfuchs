// Zufallsbestände für die Gegenprobe der Verteilung (#1338, #1340), aus dem Startwert: ein Haus mit jeder Art von
// Belegung (Mieterwechsel mit und ohne Lücke, auch überschneidend, Leerstand, Eigennutzung, Nutzungswechsel, Einheiten
// außerhalb und ohne Fläche) und je einer Position für jeden Schlüssel (Fläche, Einheiten, Personen, Verbrauch mit und
// ohne Rest des Hauptzählers, Anteile, Direkt, Geräte, Miteigentum, Einzelbeträge), dazu Gradtage, nicht vereinbart,
// Hauswarttätigkeit, Leistungszeitraum und Lohnanteil; daneben eine Wohnung mit einzeln vermieteten Zimmern.
// Ereignisse liegen gehäuft an den Rändern des Zeitraums und am 29.02.
//
// Liegt in testing/ und nicht in der Testdatei, damit auch der Vergleich alt gegen neu (#1339) dieselben Bestände nimmt:
// `distributionStock(seed).source` und `roomStock(seed).source` sind Bestände, wie `snapshotFor` sie nimmt.
import assert from 'node:assert/strict'
import { snapshotFor, type Snapshot, type SnapshotCostItem, type SnapshotEquipment, type SnapshotMeter, type SnapshotReading, type SnapshotTenancy, type SnapshotUnit } from '../src/snapshot.ts'
import { periodKey, periodsBetween } from '../../shared/period.ts'
import type { BillingPeriod, CostKey, PeriodRules } from '../../shared/types.ts'
import { makeRng, TAX_STOCK_PROPERTY, type TaxSource } from './taxStock.ts'
import { eachDay, nextDay, usageOn } from './dayByDay.ts'

const HEATING = 'Heizung und Warmwasser'
export const PLANT = 'anlage'
export const PLANT_TIME = 'anlage-zeit'

// Ein Bestand mit dem Zeitraum, für den er gebaut ist: `source` in der Form, die `snapshotFor` nimmt (ein Objekt
// `DISTRIBUTION_PROPERTY`, dessen Rhythmus den Zeitraum ergibt), `snapshot` daraus, `marks` nennt, was der Bestand enthält.
export type DistributionStock = { source: TaxSource, period: BillingPeriod, snapshot: Snapshot, marks: string[] }
// `avoid`: Nummern bekannter Fehler des Kerns, deren Lage nicht erzeugt werden soll (#1362: Personenstufen vor dem Einzug,
// #1367: Rest „nach den Zählern“ neben einer zeitweise ausgenommenen Einheit). Ohne Angabe entsteht alles.
// `calendarYear`: statt eines beliebigen Zeitraums dieses Kalenderjahr (die Steuer rechnet im Kalenderjahr).
export type DistributionOptions = { avoid?: ReadonlySet<string>, calendarYear?: number }
export const DISTRIBUTION_PROPERTY = TAX_STOCK_PROPERTY
const P = DISTRIBUTION_PROPERTY
const scoped = <T extends object>(list: readonly T[]): (T & { propertyId: string })[] => list.map((x) => ({ ...x, propertyId: P }))

// Ein Abrechnungszeitraum: irgendein Beginn von 2016 bis 2031 in irgendeinem Monat, zwölf Monate oder ein Rumpf nach
// einem Wechsel des Rhythmus (ein bis elf Monate).
function randomPeriod(int: (lo: number, hi: number) => number, chance: (p: number) => boolean, calendarYear?: number): { period: BillingPeriod, rules: PeriodRules } {
  if (calendarYear !== undefined) {
    const rules = { startMonth: 1, changes: [] }
    return { period: periodsBetween(rules, `${calendarYear}-01-01`, `${calendarYear}-01-01`)[0] ?? assert.fail('kein Zeitraum'), rules }
  }
  const year = int(2016, 2031)
  const startMonth = int(1, 12)
  const month = (m: number): string => String(m).padStart(2, '0')
  if (chance(0.15)) {
    const change = int(1, 12)
    const rules = { startMonth, changes: [periodKey(`${year + 1}-${month(change)}`)] }
    const short = periodsBetween(rules, `${year}-01-01`, `${year + 2}-12-31`).find((p) => p.short)
    if (short) return { period: short, rules }
  }
  const rules = { startMonth, changes: [] }
  return { period: periodsBetween(rules, `${year}-${month(startMonth)}-01`, `${year}-${month(startMonth)}-01`)[0] ?? assert.fail('kein Zeitraum'), rules }
}

// Ein gewöhnliches Haus mit drei bis sechs Einheiten und je einer Position für jeden Schlüssel und jede Besonderheit.
export function distributionStock(seed: number, options: DistributionOptions = {}): DistributionStock {
  const avoid = options.avoid ?? new Set<string>()
  const rnd = makeRng(seed * 7919 + 1340)
  const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1))
  const chance = (p: number): boolean => rnd() < p
  const some = <T>(list: readonly T[]): T => list[int(0, list.length - 1)] ?? assert.fail('leere Liste')
  const { period, rules } = randomPeriod(int, chance, options.calendarYear)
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
    if (!avoid.has('1362') && steps() < 0.3 && start > period.from) {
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
    const partlyOutside = avoid.has('1367') && units.some((u) => (u.usageChanges ?? []).length > 0 && days.some((d) => usageOn(u, d) === 'ausgenommen') && days.some((d) => usageOn(u, d) !== 'ausgenommen'))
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

  const plant = { name: 'Heizung', energy: 'gas' as const, method: 'manual' as const, source: 'building' as const, devicesRemote: 'unknown' as const, devicesInstalledAfter2021: 'unknown' as const, newDevicesInstall: null, units: null }
  const source: TaxSource = {
    properties: [{ id: P, kind: 'mfh', cableBuiltBeforeDec2021: null, periodRules: rules }],
    units: scoped(units), tenancies, costItems: scoped(costItems), meters: scoped(meters), readings, payments: [], closedSettlements: [], equipment: scoped(equipment),
    heatingPlants: scoped([{ ...plant, id: PLANT, changeSplit: 'degreeDays' as const }, { ...plant, id: PLANT_TIME, changeSplit: 'time' as const }]),
  }
  return { source, period, snapshot: snapshotFor(source, P, period), marks }
}

// Eine Wohnung mit einzeln vermieteten Zimmern neben gewöhnlichen Wohnungen (#573). Der Schnappschuss entsteht über
// `snapshotOfPeriod` wie im Betrieb; der Rechner liest daraus nur die gespeicherten Flächen und rechnet die Anteile selbst.
export function roomStock(seed: number): DistributionStock {
  const rnd = makeRng(seed * 104729 + 573)
  const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1))
  const chance = (p: number): boolean => rnd() < p
  const some = <T>(list: readonly T[]): T => list[int(0, list.length - 1)] ?? assert.fail('leere Liste')
  const { period, rules } = randomPeriod(int, chance)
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
  const source: TaxSource = { properties: [{ id: P, kind: 'mfh', cableBuiltBeforeDec2021: null, periodRules: rules }], units: scoped(units), tenancies, costItems: scoped(costItems), meters: scoped(meters), readings, payments: [], closedSettlements: [] }
  const snapshot = snapshotFor(source, P, period)
  return { source, period, snapshot, marks: [flatMeter ? 'Zimmer mit Zähler der Wohnung' : 'Zimmer mit eigenen Zählern', ...(noFlatArea ? ['Wohnung mit Zimmern ohne eigene Fläche'] : []), ...(zeroRooms ? ['Zimmer ohne Flächen'] : [])] }
}

