// Schnittstelle, Thema Zähler und Ablesungen (#1244): die Rümpfe; beschrieben in metersSpecs.ts. Anleitung in actions.ts.
//
// **Keine eigene Rechnung**: Verbrauch, Lücken und Schätzungen kommen aus den Funktionen der Seite „Zähler“
// (`consumptionOverview`) und des Berichts „Verbrauch je Wohnung“ (`unitConsumption`). Dessen Angaben nennen Zähler nur
// beim Namen; hinaus gehen Kennungen, die Lücken je Zähler deshalb aus `consumptionOverview`.
import { orderReadings } from '../../../shared/readingOrder.ts'
import { isTariffSwitch } from '../../../shared/tariffs.ts'
import { isNotAllocable } from '../../../shared/categories.ts'
import { dayBefore } from '../../../shared/time/day.ts'
import { isRetired, lastReadingOf, meterTypesInUse } from '../../../shared/meterState.ts'
import { unitKey, unitLabel } from '../../../shared/meterUnits.ts'
import { periodContaining, previousPeriod, resolvePeriodParam, rulesOf, settlementPeriod } from '../../../shared/period.ts'
import type { BillingPeriod, ConsumptionValue, Meter, MeterType, Reading, UnitConsumptionReport } from '../../../shared/types.ts'
import type { ConsumptionOverviewRow } from '../calc.ts'
import { coveredDays } from '../kernel/readings.ts'
import { NOTICE_KINDS } from '../kernel/notices.ts'
import { withReadableDays } from '../readableDays.ts'
import { readDay } from '../../../shared/readDay.ts'
import { action, ApiProblem, BAD_READING, byText, propertyFor, unitsOf, type Action, type ApiStock } from './action.ts'
import { isDay } from './keys.ts'
import { getConsumption, listMeters, listReadings, READINGS_PER_ANSWER } from './metersSpecs.ts'

// Was dieses Thema außer dem Bestand braucht, gefüllt in index.ts (`source.meters`)
export type MeterSource = {
  // Die Antworten der internen Routen GET /api/consumption/:period und /api/unit-consumption/:period, aus einem Bestand
  consumption: (propertyId: string, period: BillingPeriod) => Promise<{ meters: readonly ConsumptionOverviewRow[], report: UnitConsumptionReport }>
}

const NO_METER = 'Diesen Zähler gibt es in diesem Objekt nicht.'
const WRONG_ORDER = 'Der Tag from liegt nach dem Tag to.'

// Die Einheit ist in der Datenbank freier Text; bekannte bekommen ihre übliche Schreibweise
const KNOWN_UNITS = ['kWh', 'MWh', 'GJ', 'm³', 'l']
function unitOf(type: MeterType, stored: string): string | null {
  if (type === 'hkv') return 'Einheiten'
  const key = unitKey(type, stored)
  return KNOWN_UNITS.find((u) => u.toLowerCase() === key.toLowerCase()) ?? (unitLabel(type, stored) || null)
}
// Ein krummer Tag aus einem alten Bestand gilt wie keiner (`consumptionOverview` liest ihn ebenso)
const dayOf = (v: string | null | undefined): string | null => (isDay(v) ? v : null)
const placeOf = (m: Meter): 'unit' | 'house' | 'common' | 'plant' => (m.unitId ? 'unit' : m.heatingPlantId ? 'plant' : m.scope === 'common' ? 'common' : 'house')
const metersOf = (stock: ApiStock, propertyId: string): Meter[] => stock.meters.filter((m) => m.propertyId === propertyId)
function readingsOf(stock: ApiStock, meters: readonly Meter[]): Map<string, Reading[]> {
  const out = new Map<string, Reading[]>(meters.map((m) => [m.id, []]))
  for (const r of stock.readings) if (isDay(r.date)) out.get(r.meterId)?.push(r)
  return out
}
function unitNaming(stock: ApiStock, propertyId: string) {
  const units = new Map(unitsOf(stock, propertyId).map((u) => [u.id, u.name]))
  return (id: string | null): { unitId: string | null, unitName: string | null } => {
    const name = id === null ? undefined : units.get(id)
    return id === null || name === undefined ? { unitId: null, unitName: null } : { unitId: id, unitName: name }
  }
}

const meters = action(listMeters, async ({ propertyId }, caller, source) => {
  const stock = await source.stock()
  const list = metersOf(stock, propertyFor(stock, caller, propertyId).id)
  const readings = readingsOf(stock, list)
  const unit = unitNaming(stock, propertyId)
  const today = source.today()
  // Stände nach heute sind kein letzter Stand und kein Zeichen für einen Ausbau, wie im Bericht „Zähler“
  const known = [...readings.values()].flat().filter((r) => r.date <= today)
  return {
    meters: list.map((m) => {
      const own = readings.get(m.id) ?? []
      const last = lastReadingOf(m.id, own.filter((r) => r.date <= today))
      return {
        id: m.id, type: m.type, unit: unitOf(m.type, m.unit), place: placeOf(m), ...unit(m.unitId),
        heatingPlantId: m.heatingPlantId ?? null, heatingRole: m.heatingRole ?? null, installedOn: dayOf(m.installedOn),
        retired: isRetired(m, list, known, stock.heatingPlants, today),
        calibratedUntil: m.type === 'hkv' ? null : m.calibratedUntil ?? null, remoteReadable: m.remoteReadable ?? null,
        hcaScale: m.hcaScale ?? null, ratingFactor: m.ratingFactor ?? null,
        replacements: orderReadings(own).filter((r) => r.replacement === true).map((r) => ({ on: r.date, oldEndValue: r.oldEndValue ?? null, newStartValue: r.value, oldEndLowValue: r.oldEndLowValue ?? null, newStartLowValue: r.lowValue ?? null, tariffSwitch: isTariffSwitch(r) })),
        lastReading: last && { date: last.date, value: last.value, estimated: last.estimated === true, lowValue: last.lowValue ?? null },
        twoTariffs: m.twoTariffs === true,
        name: m.name, meterNumber: m.meterNumber, marketLocation: m.marketLocation ?? undefined,
      }
    }),
  }
})

const readings = action(listReadings, async ({ propertyId, meterId, from, to, offset }, caller, source) => {
  const stock = await source.stock()
  const property = propertyFor(stock, caller, propertyId)
  const list = metersOf(stock, property.id)
  if (meterId !== undefined && !list.some((m) => m.id === meterId)) throw new ApiProblem(404, NO_METER)
  const rules = rulesOf(property)
  // Der Stand vom Tag vor dem Beginn ist der Anfangsstand des Zeitraums
  const start = from ?? dayBefore(previousPeriod(rules, periodContaining(rules, source.today())).from)
  if (to !== undefined && from !== undefined && from > to) throw new ApiProblem(400, WRONG_ORDER)
  const wanted = meterId === undefined ? list : list.filter((m) => m.id === meterId)
  const byId = new Map(wanted.map((m) => [m.id, m]))
  // In der Reihenfolge, in der gerechnet wird (shared/readingOrder.ts): am selben Tag die der Eingabe, der spätere Stand gilt;
  // mehrere Zählerwechsel eines Tages in ihrer Folge (#1361)
  const own = stock.readings.filter((r) => byId.has(r.meterId))
  const dated = own.filter((r) => isDay(r.date))
  const all = orderReadings(dated).filter((r) => r.date >= start && (to === undefined || r.date <= to))
  const skip = Number(offset ?? 0)
  const end = skip + READINGS_PER_ANSWER
  return {
    from: start, to: to ?? null, total: all.length, withoutDate: own.length - dated.length, limit: READINGS_PER_ANSWER, nextOffset: end < all.length ? end : null,
    readings: all.slice(skip, end).map((r) => {
      const m = byId.get(r.meterId)
      return {
        id: r.id, meterId: r.meterId, date: r.date, value: r.value, unit: m ? unitOf(m.type, m.unit) : null,
        estimated: r.estimated === true, replacement: r.replacement === true, tariffSwitch: isTariffSwitch(r), oldEndValue: r.oldEndValue ?? null, lowValue: r.lowValue ?? null, oldEndLowValue: r.oldEndLowValue ?? null, interimFor: dayOf(r.interimFor), estimateReason: r.estimateReason,
      }
    }),
  }
})

// Gerundet wie im Bericht „Verbrauch je Wohnung“: zwei Stellen, mit Bewertungsfaktor drei
const rounded = (n: number | null, rated: boolean): number | null => (n === null ? null : Math.round(n * (rated ? 1000 : 100)) / (rated ? 1000 : 100) + 0)
const valueOf = (v: ConsumptionValue, rated: boolean) => ({
  value: rounded(v.value, rated),
  quality: v.value === null ? 'none' as const : v.estimated.length > 0 ? 'estimated' as const : v.interpolated.length > 0 ? 'interpolated' as const : 'read' as const,
  complete: v.full, coveredDays: v.coveredDays, periodDays: v.periodDays, estimatedOn: v.estimated,
  interpolated: v.interpolated.map(({ day, before, after }) => ({ day, before, after })), problems: [...new Set(v.problems.map((p) => p.kind))],
})

const consumption = action(getConsumption, async (input, caller, source) => {
  const stock = await source.stock()
  const property = propertyFor(stock, caller, input.propertyId)
  const resolved = resolvePeriodParam(rulesOf(property), input.period)
  if ('error' in resolved) throw new ApiProblem(resolved.status, resolved.error)
  // Der gespeicherte Stand (`source.stock`): Eine Ablesung, deren Tag sich nicht lesen lässt, fiele in der Rechnung still
  // weg, und der Verbrauch stimmte nicht. Die Anfrage scheitert mit Satz; lesbar Krummes (31.12.2025) zählt weiter.
  const ownMeters = new Set(metersOf(stock, property.id).map((m) => m.id))
  if (stock.readings.some((r) => ownMeters.has(r.meterId) && readDay(r.date) === null)) throw new ApiProblem(409, BAD_READING)
  const { meters: checks, report } = await source.meters.consumption(property.id, resolved.period)
  const unit = unitNaming(stock, property.id)
  const items = stock.costItems.filter((c) => c.propertyId === property.id && c.period === resolved.period.key)
  const used = meterTypesInUse(items)
  const byId = new Map(metersOf(stock, property.id).map((m) => [m.id, m]))
  // Die Tagesabdeckung fragt mit dem gelesenen Bestand, wie die Übersicht daneben (`source.meters.consumption`): Ein krumm
  // gespeicherter, lesbarer Tag zählt als dieser Tag, ein unlesbarer fällt weg (readableDays.ts, #1343).
  const readings = readingsOf({ ...stock, readings: withReadableDays({ readings: stock.readings }).source.readings }, [...byId.values()])
  const own = (id: string): boolean => byId.has(id)
  return {
    period: settlementPeriod(report.period), previousPeriod: settlementPeriod(report.previous), running: report.period.to >= source.today(),
    rows: report.rows.map((r) => ({
      place: r.place, ...unit(r.unitId), type: r.type, meterIds: r.meters.map((m) => m.id), unit: unitOf(r.type, r.unit), rated: r.rated,
      replacedOn: r.replacedOn, replacesSince: r.replacesSince, current: valueOf(r.current, r.rated), previous: valueOf(r.previous, r.rated),
      tenants: r.tenants.map((t) => ({ tenancyId: t.tenancyId, tenantName: t.tenantName, from: t.from, to: t.to, value: rounded(t.value, r.rated), measured: t.value === null ? null : t.measured })),
    })),
    meters: checks.flatMap((c) => {
      const m = byId.get(c.meterId)
      if (!m) return []
      // Die Übersicht nennt 0, wo nichts gemessen ist
      const measured = coveredDays(readings.get(m.id) ?? [], report.period.from, report.period.to) > 0
      return [{
        meterId: m.id, consumption: measured ? c.consumption : null, unit: unitOf(m.type, m.unit), missing: c.periodGap, tolerated: c.periodSlack, lastReadingOn: dayOf(c.lastReadingOn),
        usedByCosts: used.has(m.type), notices: c.notices.map((n) => ({ code: n.code, level: n.level, title: NOTICE_KINDS[n.code]?.title ?? null, text: n.text })),
      }]
    }),
    subMeters: items.flatMap((c) => (c.key !== 'meter' || !c.meterRest || !c.meterType || isNotAllocable(c.category) || (c.meterRest.referenceMeterId !== null && !own(c.meterRest.referenceMeterId)) ? [] : [{
      costItemId: c.id, mainMeterId: c.meterRest.referenceMeterId, type: c.meterType,
      unitMeterIds: c.meterRest.behindMeterIds?.filter(own) ?? null, commonMeterIds: c.meterRest.subMeters.map((s) => s.meterId).filter(own),
    }])),
  }
})

export const METER_ACTIONS: readonly Action[] = [meters, readings, consumption]
