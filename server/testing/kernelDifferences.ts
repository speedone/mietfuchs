// Die gewollten Abweichungen zwischen einem festgehaltenen Stand des Rechenkerns und dem Kern von heute (#1339).
//
// **Für `kernBasis` steht hier nichts.** Der Umbau ändert keine Zahl. Ändert ein Schritt eine bewusst, weil die alte
// Rechnung nachweislich falsch war, kommt ein Eintrag mit seinem Issue dazu.
//
// **Für `kern029` stehen hier die Geldänderungen seit 0.29.0** (CHANGELOG, „Unveröffentlicht“). Der Prüfbericht des
// Updates zeigt dem Vermieter zu jeder solchen Stelle den alten und den neuen Betrag und den Satz von hier.
//
// Ein Eintrag deckt eine Abweichung nur, wenn alle drei zutreffen: die Ausgabe (`kinds`), der Pfad (`path`) und die
// Bedingung (`when`). **Die Bedingung bindet an Jahr und Betrag**: Sie verlangt die Lage im Bestand (welches Objekt,
// welches Jahr, welches Mietverhältnis) und prüft den neuen Wert gegen etwas, das nicht aus derselben Rechnung kommt,
// nämlich eine Zahl, die der alte Kern schon ausgab, eine Summe, die gleich bleiben muss, oder die Formel, nach der der
// Wert definiert ist. Wo das nicht geht, steht es beim Eintrag unter „Offen“; dort bindet nur eine Schranke.
// kernel-compare.test.ts verlangt, dass jeder Eintrag an seinem Bestand greift, hält fest, wie viele Abweichungen er über
// die Startwerte der CI deckt, und baut zu jedem Eintrag falsche Werte ein, die er nicht decken darf.
import { differencesOf, asKernel, currentOutputs, outputsOf, type AllowedDifference, type Difference, type DifferenceContext, judge } from './kernelCompare.ts'
import { randomCompareStock, baseCompareStock, branchCase, bareRoomStock, halfEuroStock, commercialMoveStock, crookedCase, distributionCase, earlierSelfUseStock, emptySideStock, orderedOf, outsideSideStock, meterGapHouse, participantsRestStock, ownGapStock, unsplitRoomsStock, ownRoomStock, sameDaySwapCase, straightOf, withCheapRent, withLateClosing, withPurchase, withRentGap, agreedAreaCase, missingReadingCase, estimatedChangeCase, heatingPeriodStock, overThresholdCase, plantEndStock, unreadMeterStock, plantSwapStock, creditOnlyStock, flatWithoutCo2Stock, halfSeparateSwapStock, shortUnmarkedStock, shortStockCase, undistributedHeatingStock, unbilledHeatingStock, otherPotMissingCase, sameDayBackCase, separateSwapStock, COMPARE_TODAY, looseStock, openAmountsStock, type CompareStock, tenantGapStock, overlappingMainStock, namedReturnStock, vacantBeforeStock, partlyMarkedStock, unmarkedOilStock, twoLinesStock, halfLastYearStock, twoSwapsOwnStock, linkedShortStock, looseSwapStock, swappedSubMeterStock, twoConnectionsStock, notAgreedCentStock, gridExceedsStock, halfSplitWholePotStock, operatingOnlyStock, zeroCostStock, servicePartsStock, serviceCreditStock, mixedKeysStock, serviceAmountsStock, ownPartStock, ownWithoutAreaStock } from './kernelStocks.ts'
import { heatingSnapshotFor, snapshotFor, type Snapshot, type SnapshotCostItem, type SnapshotUnit, type SnapshotTenancy } from '../src/snapshot.ts'
import { ownAfterHeatingPeriod } from './heatingWays.ts'
import { HEATING_CATEGORY } from '../../shared/heating.ts'
import { stockKeysOf } from '../src/fuelStock.ts'
import { plantRules, type PlantRhythm } from '../../shared/heatingPeriod.ts'
import { parsePeriodKey, periodOfKey, periodsBetween, rulesOf, previousPeriod } from '../../shared/period.ts'
import { dayByDay, eachDay, isDwellingIn, kindOn, personsOn, supports, tenanciesOn, usageOn, consumptionByDay, type MeterGapDays, degreeOn, byDegreeDays } from './dayByDay.ts'
import { rentTransferMonth } from '../../shared/archive.ts'
import { withReadableDays } from '../src/readableDays.ts'
import { lacksPersons, taxByDay, taxByLiving, taxByMeters, taxByRestAside } from './taxByDay.ts'
import { annualFactors } from '../src/prepaymentSuggestion.ts'
import { valueAt } from '../../shared/law/register.ts'
import { hkvDegreeDays } from '../../shared/law/heizkostenv.ts'
import { statementFault } from './statementHolds.ts'
import { orderReadings } from '../../shared/readingOrder.ts'
import { usageSpans } from '../../shared/unitUsage.ts'
import { loadKernelBundle } from './kernelBundles.ts'
import { computeSettlement, taxPartsFor, taxReportFor, type AllocationTrace, type ComputedSettlement } from '../src/calc.ts'
import { verifiedUsers, type VerifiedUsers } from './heatingUsers.ts'

type Loose = Record<string, unknown>
const listOf = (stock: CompareStock, key: string): Loose[] => ((stock as Loose)[key] as Loose[] | undefined) ?? []
const isRecord = (v: unknown): v is Loose => typeof v === 'object' && v !== null && !Array.isArray(v)
const records = (v: unknown): Loose[] => (Array.isArray(v) ? v.filter(isRecord) : [])
const num = (root: unknown, key: string): number => (isRecord(root) && typeof root[key] === 'number' ? root[key] : 0)
const sum = (list: readonly number[]): number => list.reduce((a, x) => a + x, 0)

// Der Wert unter einem Pfad wie `.expenses.items[3]`; `undefined`, wo es ihn nicht gibt.
function at(root: unknown, inner: string): unknown {
  let current: unknown = root
  for (const m of inner.matchAll(/\.([^.[\]]+)|\[(\d+)\]/g)) {
    if (current === null || typeof current !== 'object') return undefined
    current = m[1] !== undefined ? (current as Loose)[m[1]] : (current as unknown[])[Number(m[2])]
  }
  return current
}
const parentOf = (inner: string): string => inner.slice(0, Math.max(inner.lastIndexOf('.'), 0))
// `steuer/objekt-1/2026`, `mietkonto/objekt-1/2026` und `auszug/objekt-1/2026/<Mietverhältnis>` nennen Objekt und Jahr.
const propertyOf = (c: DifferenceContext): string => c.at.split('/')[1] ?? ''
const yearOf = (c: DifferenceContext): string => c.at.split('/')[2] ?? ''
const wasMissing = (d: Difference): boolean => d.old === undefined && d.now !== undefined
const tenancyOf = (stock: CompareStock, id: unknown): Loose | undefined => listOf(stock, 'tenancies').find((t) => t.id === id)
const firstRentMonth = (t: Loose): string => records(t.baseRents).map((b) => String(b.from)).sort()[0] ?? '9999-12'
const monthBefore = (month: string): string => {
  const k = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 2
  return `${Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, '0')}`
}

// ---------- Anlage V im Jahr von Kauf oder Verkauf ----------

// Kauf oder Verkauf des Objekts im Jahr der Ausgabe. Nach einem Verkauf auch jedes spätere Jahr: Dort nennt die Anlage V
// die Quoten des letzten Jahres im Besitz (#1161), also die des Verkaufsjahres.
function ownedPartOfYear(stock: CompareStock, c: DifferenceContext): boolean {
  const p = listOf(stock, 'properties').find((x) => x.id === propertyOf(c))
  if (p === undefined) return false
  const year = yearOf(c)
  const bought = typeof p.ownershipTransferOn === 'string' && p.ownershipTransferOn.slice(0, 4) === year
  const sold = p.archiveReason === 'verkauft' && typeof p.archivedOn === 'string' && p.archivedOn.slice(0, 4) <= year
  return bought || sold
}

// Um wie viel sich die Umlagen der Quote höchstens ändern dürfen: 6 % des Betrags, mindestens 2 Cent. Gemessen über
// 700 Startwerte (200 Bestände mit Kauf oder Verkauf, 1.351 Steuerjahre mit Quote) lag die größte Änderung bei 3,0 %.
// Für die Kürzung einer einzelnen Position gibt es keine solche Schranke: Sie änderte sich dort um bis zu 42 % des
// Betrags der Position (Kosten nach Verbrauch oder Personen, deren Anteil im Besitzzeitraum ein anderer ist).
const SHIFT_LIMIT = 0.06
const within = (before: number, after: number, basis: number): boolean => Math.abs(after - before) <= Math.max(2, Math.abs(basis) * SHIFT_LIMIT)
// Eine Kürzung liegt zwischen 0 und dem Betrag, den sie kürzt, mit dessen Vorzeichen.
const cutInRange = (x: unknown): boolean => {
  const [cut, rest] = [num(x, 'gratuitousCents'), num(x, 'deductibleCents')]
  return cut * rest >= 0 && Math.abs(cut) <= Math.abs(cut + rest)
}

// Die Quote eines Mietverhältnisses nach ihrer Definition (cheapRent.ts): Entgelt = Kaltmiete + Stellplatz + Umlagen +
// Einzelkosten, Quote = Entgelt durch ortsübliche Miete, auf zwei Stellen abgeschnitten, Einordnung nach den Grenzen des
// § 21 Abs. 2 EStG, die das Blatt selbst nennt.
// `partial`: Im Jahr eines Kaufs oder Verkaufs rechnet die Quote seit #1330 mit den ungerundeten Beträgen der angebrochenen
// Monate; das Blatt nennt die auf Cent gerundeten. Die genannte Quote passt dann, wenn sie die abgeschnittene Quote von
// Beträgen ist, die höchstens um diese Rundung neben den Cent des Blatts liegen: beim Entgelt bis zu 2 Cent (je ein halber
// für die Umlagen und für jeden angebrochenen Betrag), bei der ortsüblichen Miete bis zu 1 Cent. Ohne Kauf und Verkauf gibt
// es keinen Spielraum. Beispiele von Hand: kernel-compare-funde.test.ts.
// `outside`: Mit Zeit ohne Umlagen (`unbilled`, #1423) ist die Quote unter der oberen Grenze eine Untergrenze, wenn die höchsten denkbaren
// Umlagen etwas ändern können; ob sie es können, prüft `unbilledHolds`.
function quoteHolds(t: Loose, law: unknown, outside = false, partial = false): boolean {
  const entgelt = num(t, 'baseRentCents') + num(t, 'parkingRentCents') + num(t, 'chargesCents') + num(t, 'directChargesCents')
  if (num(t, 'entgeltCents') !== entgelt) return false
  const comparison = num(t, 'comparisonCents')
  if (comparison <= 0) return true
  const [rent, local] = partial ? [2, 1] : [0, 0]
  const [low, high] = [((entgelt - rent) / (comparison + local)) * 100, comparison > local ? ((entgelt + rent) / (comparison - local)) * 100 : Infinity]
  const quote = num(t, 'quotePercent')
  if (quote > high + 1e-9 || quote + 0.01 <= low - 1e-9) return false
  const [split, paid] = [num(law, 'split'), num(law, 'paid')]
  const lower = outside && records(t.unbilled).length > 0 && t.verdict === 'lowerBound'
  const fits = (percent: number): boolean => {
    if (lower) return percent < paid
    const verdict = percent < split ? 'split' : percent >= paid ? 'paid' : null
    return verdict === null || t.verdict === verdict || (verdict === 'paid' && t.verdict !== 'split')
  }
  return fits(low) || fits(high)
}

// Die Summenproben der Kürzung im Blatt von heute: Abziehbares und Gekürztes ergeben auf jeder Ebene denselben Betrag wie
// in 0.29.0 (die Kürzung verschiebt nur zwischen beiden), die Ebenen gehen ineinander auf, und die Kürzung aller
// Positionen ist die Kürzung aller Wohnungen.
function taxSumsHold(old: unknown, now: unknown): boolean {
  const [eo, en] = [at(old, '.expenses'), at(now, '.expenses')]
  const both = (x: unknown): number => num(x, 'deductibleCents') + num(x, 'gratuitousCents')
  const [io, inow] = [records(at(eo, '.items')), records(at(en, '.items'))]
  const [go, gn] = [records(at(eo, '.groups')), records(at(en, '.groups'))]
  if (both(eo) !== both(en) || io.length !== inow.length || go.length !== gn.length) return false
  if (!inow.every((x, i) => both(x) === both(io[i]) && cutInRange(x) && ['costItemId', 'amountCents', 'privateCents'].every((f) => Object.is(x[f], io[i]?.[f])))) return false
  for (const [i, g] of gn.entries()) {
    const [co, cn] = [records(go[i]?.categories), records(g.categories)]
    if (both(g) !== both(go[i]) || co.length !== cn.length || !cn.every((x, k) => both(x) === both(co[k]))) return false
    if (sum(cn.map((x) => num(x, 'gratuitousCents'))) !== num(g, 'gratuitousCents') || sum(cn.map((x) => num(x, 'deductibleCents'))) !== num(g, 'deductibleCents')) return false
  }
  const cut = num(en, 'gratuitousCents')
  if (sum(inow.map((x) => num(x, 'gratuitousCents'))) !== cut || sum(gn.map((x) => num(x, 'gratuitousCents'))) !== cut) return false
  if (sum(inow.map((x) => num(x, 'deductibleCents'))) !== num(en, 'deductibleCents')) return false
  return sum(records(at(now, '.cheapRent.units')).map((u) => num(u, 'gratuitousCents'))) === cut
}

// `chargesHold`: wie weit sich die Umlagen eines Mietverhältnisses ändern dürfen (Voreinstellung `SHIFT_LIMIT`).
// `mayFlip`: Die Einordnung darf wechseln (aufgeteilt oder nicht), weil sich die Umlagen stark ändern; dann gibt es auf einer
// Seite keinen unentgeltlichen Teil, und es bindet nur, dass der entgeltliche Anteil genau dann unter 1 liegt, wenn heute
// aufgeteilt wird.
function cheapRentHolds(old: unknown, now: unknown, chargesHold: (before: number, after: number, t: Loose) => boolean = (before, after) => within(before, after, after), mayFlip = false, outside = false): boolean {
  const uo = records(at(old, '.cheapRent.units'))
  // Eine Karte nur für ein Mietverhältnis eines anderen Jahres (#1604) nennt keine Quote; ihren Betrag bindet die Summenprobe.
  const un = records(at(now, '.cheapRent.units')).filter((u) => records(u.tenancies).length > 0 || uo.some((x) => x.unitId === u.unitId))
  if (uo.length !== un.length) return false
  const law = at(now, '.cheapRent.law')
  const unrounded = isRecord(at(now, '.cheapRent.owned')) || typeof at(now, '.cheapRent.quoteYear') === 'number'
  return un.every((u, i) => {
    const [to, tn] = [records(uo[i]?.tenancies), records(u.tenancies)]
    if (to.length !== tn.length || !tn.every((t) => quoteHolds(t, law, outside, unrounded))) return false
    // Miete und ortsübliche Miete sind dieselben; nur die Umlagen zählen nach anderem Zeitmaß, und das nur begrenzt.
    if (!tn.every((t, k) => ['tenancyId', 'days', 'baseRentCents', 'parkingRentCents', 'directChargesCents', 'comparisonCents', 'chargesSource'].every((f) => Object.is(t[f], to[k]?.[f])) && chargesHold(num(to[k], 'chargesCents'), num(t, 'chargesCents'), t))) return false
    // Der entgeltliche Anteil der Wohnung: 1 abzüglich des unentgeltlichen Teils jedes aufgeteilten Mietverhältnisses,
    // gewichtet mit seinen Tagen an den Tagen der Wohnung. Die Tage der Wohnung nennt das Blatt nicht; sie sind auf
    // beiden Seiten dieselben und fallen heraus, wenn man den unentgeltlichen Teil von heute durch den von 0.29.0 teilt.
    const lost = (list: Loose[]): number => sum(list.filter((t) => t.verdict === 'split' && num(t, 'comparisonCents') > 0).map((t) => num(t, 'days') * (1 - num(t, 'entgeltCents') / num(t, 'comparisonCents'))))
    const [before, after] = [lost(to), lost(tn)]
    const factor = num(u, 'paidFactor')
    if (factor < 0 || factor > 1) return false
    if (mayFlip && (before <= 0) !== (after <= 0)) return (after > 0) === (factor < 1)
    // Überschneiden sich zwei aufgeteilte Mietverhältnisse, übersteigt der unentgeltliche Teil die Tage des Jahres: Beide Seiten
    // stehen an der Grenze, der entgeltliche Anteil ist 0.
    if (factor === 0 && num(uo[i], 'paidFactor') === 0 && Math.min(before, after) >= 365) return true
    if (before <= 0 || after <= 0) return Object.is(u.paidFactor, uo[i]?.paidFactor) || (before <= 0) === (after <= 0)
    // Im Jahr eines Kaufs oder Verkaufs (nach dem Verkauf mit der Quote dieses Jahres, `quoteYear`) kürzt Mietfuchs seit #1438 mit der ungerundeten Quote; das Blatt nennt Cent. Je Mietverhältnis
    // liegt der unentgeltliche Teil dann höchstens um diese Rundung daneben (2 Cent beim Entgelt, 1 Cent bei der ortsüblichen Miete).
    const cents = unrounded ? sum(tn.filter((t) => t.verdict === 'split').map((t) => (3 * num(t, 'days')) / Math.max(1, num(t, 'comparisonCents')))) : 0
    return Math.abs((1 - factor) * before - (1 - num(uo[i], 'paidFactor')) * after) <= 1e-9 * Math.max(before, after) + (1 - num(uo[i], 'paidFactor')) * cents
  })
}

// Die Tage eines Mietverhältnisses im Jahr (bei Kauf oder Verkauf im Besitz), an denen die Abrechnung ihm keine Umlagen zuteilt, Tag für Tag
// gezählt: außerhalb der Abrechnung, und mit einer Zeile in der Abrechnung alle vermieteten nach dem ersten Abschnitt (#1423, #1452).
function awayDays(stock: CompareStock, c: DifferenceContext, sheet: Loose, period: readonly string[] = eachDay(`${yearOf(c)}-01-01`, `${yearOf(c)}-12-31`)): string[] {
  const t = tenancyOf(stock, String(sheet.tenancyId))
  const u = listOf(stock, 'units').find((x) => x.id === t?.unitId)
  if (t === undefined || u === undefined) return []
  const owned = at(c.now, '.cheapRent.owned')
  const use = (day: string): string => usageOn(u as unknown as Parameters<typeof usageOn>[0], day)
  const days = period.filter((day) => String(t.start) <= day && (typeof t.end !== 'string' || t.end === '' || day <= t.end))
  const first = days.findIndex((day) => use(day) === 'vermietet')
  const stop = days.findIndex((day, i) => i > first && use(day) !== 'vermietet')
  const billed = new Set(sheet.chargesSource !== 'settlement' ? days.filter((day) => use(day) === 'vermietet') : first < 0 ? [] : days.slice(first, stop < 0 ? undefined : stop))
  return days.filter((day) => !billed.has(day) && use(day) !== 'eigen' && (!isRecord(owned) || (String(owned.from) <= day && day <= String(owned.to))))
}
// Ein Betrag je Monat aus einer Staffel, über Tage gezählt: jeder Tag 1 / Tage seines Monats.
const steppedCents = (steps: unknown, days: readonly string[]): number => sum(days.map((day) => {
  const valid = records(steps).filter((e) => String(e.from) <= day.slice(0, 7)).sort((a, b) => (String(a.from) < String(b.from) ? -1 : 1)).at(-1)
  return (valid === undefined ? 0 : num(valid, 'monthlyCents')) / new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)), 0)).getUTCDate()
}))

// Stehen im Blatt von heute Zeiten ohne Umlagen (#1423) oder Vorauszahlungen für solche Zeiten, und jede zu Recht? Jeder genannte Tag gehört
// zu `awayDays`, kein direkt gezahlter Betrag beginnt in der Zeit, und keine Vorauszahlung ist für sie vereinbart. **Eine Untergrenze steht
// nur da, wo die höchsten denkbaren Umlagen (ortsübliche Miete abzüglich dessen, was schon zählt) eine Grenze erreichen, und eine Kürzung nur,
// wo nicht.** `prepaidOutsideCents` ist das Soll der übrigen Tage.
function unbilledHolds(stock: CompareStock, c: DifferenceContext): boolean {
  const law = at(c.now, '.cheapRent.law')
  return hasUnbilled(c.now) && records(at(c.now, '.cheapRent.units')).every((unit) => records(unit.tenancies).every((sheet) => {
    const spans = records(sheet.unbilled).map((x) => ({ from: String(x.from), to: String(x.to) }))
    if (spans.length === 0 && sheet.prepaidOutsideCents === undefined && sheet.directWithPrepaidCents === undefined) return true
    const t = tenancyOf(stock, String(sheet.tenancyId))
    const u = listOf(stock, 'units').find((y) => y.id === t?.unitId)
    if (t === undefined || u === undefined) return false
    const away = awayDays(stock, c, sheet)
    const prepaid = (days: readonly string[]): number => steppedCents(t.prepayments, days) + steppedCents(t.heatingPrepayments, days)
    if (Math.abs(num(sheet, 'prepaidOutsideCents') - (sheet.chargesSource === 'settlement' ? prepaid(away) : 0)) > 24) return false
    // Höchstens, was in diesen Tagen direkt gezahlt ist, und nur neben Vorauszahlungen
    if (sheet.directWithPrepaidCents !== undefined && (prepaid(away) === 0 || num(sheet, 'directWithPrepaidCents') <= 0 || num(sheet, 'directWithPrepaidCents') > steppedCents(t.directCharges, away) + 24)) return false
    if (spans.length === 0) return true
    const open = spans.flatMap((x) => eachDay(x.from, x.to))
    if (!open.every((day) => away.includes(day)) || prepaid(open) !== 0) return false
    if (spans.some((x) => records(t.directCharges).some((e) => String(e.from) >= x.from.slice(0, 7) && String(e.from) <= x.to.slice(0, 7)))) return false
    const most = spans.map((x) => eachDay(x.from, x.to)).map((days) => Math.max(0, steppedCents(u.localRents, days) - steppedCents(t.baseRents, days) - steppedCents(t.parkingRents, days) - steppedCents(t.directCharges, days))).reduce((a, x) => a + x, 0)
    const [percent, top] = [num(sheet, 'entgeltCents'), num(sheet, 'entgeltCents') + most].map((x) => (x / Math.max(1, num(sheet, 'comparisonCents'))) * 100) as [number, number]
    const slack = 3000 / Math.max(1, num(sheet, 'comparisonCents'))
    const crosses = [num(law, 'split'), num(law, 'paid')].some((limit) => percent < limit + slack && top >= limit - slack)
    const stays = [num(law, 'split'), num(law, 'paid')].every((limit) => percent >= limit - slack || top < limit + slack)
    return sheet.verdict === 'lowerBound' ? crosses || t.heatingModel === 'selfSupply' : sheet.verdict === 'split' || sheet.verdict === 'forecast' ? stays : false
  }))
}

// Zwei Hinweise am Mietverhältnis: Ein Eintrag „direkt gezahlt“ aus der Zeit außerhalb läuft nach der Rückkehr neben den Umlagen weiter, und
// der Betrag ist sein Monatssatz über die abgerechneten Tage. Oder der Mieter heizt selbst, und für Tage neben der Zeit außerhalb ist nichts eingetragen.
function returnedHolds(stock: CompareStock, c: DifferenceContext, sheet: unknown, heating: boolean): boolean {
  if (!isRecord(sheet)) return false
  const t = tenancyOf(stock, String(sheet.tenancyId))
  const u = listOf(stock, 'units').find((x) => x.id === t?.unitId)
  if (t === undefined || u === undefined) return false
  if (heating) return t.heatingModel === 'selfSupply' && sheet.verdict === 'lowerBound' && awayDays(stock, c, sheet).length > 0
  const owned = at(c.now, '.cheapRent.owned')
  const from = String(at(sheet, '.directAfterReturn.from'))
  const away = new Set(awayDays(stock, c, sheet))
  const days = eachDay(`${yearOf(c)}-01-01`, `${yearOf(c)}-12-31`).filter((day) => day.slice(0, 7) >= from && String(t.start) <= day && (typeof t.end !== 'string' || day <= t.end)
    && (!isRecord(owned) || (String(owned.from) <= day && day <= String(owned.to))) && !away.has(day) && usageOn(u as unknown as Parameters<typeof usageOn>[0], day) === 'vermietet')
  const wasOutside = Array.isArray(u.usageChanges) && u.usageChanges.some((x) => isRecord(x) && String(x.from).slice(0, 7) <= from)
  return sheet.chargesSource === 'settlement' && wasOutside && days.length > 0 && Math.abs(num(sheet.directAfterReturn, 'cents') - steppedCents(t.directCharges, days)) <= 24
}

const hasUnbilled = (sheet: unknown): boolean => records(at(sheet, '.cheapRent.units')).some((u) => records(u.tenancies).some((t) => t.unbilled !== undefined || t.prepaidOutsideCents !== undefined || t.directWithPrepaidCents !== undefined))

// ---------- Offene Posten aus Abrechnungen ----------

// Eine frühere Abrechnung des Objekts wurde nach einer späteren abgeschlossen.
function closedOutOfOrder(stock: CompareStock, propertyId: string): boolean {
  const closed = listOf(stock, 'closedSettlements').filter((c) => c.propertyId === propertyId)
  return closed.some((a) => closed.some((b) => String(a.period) < String(b.period) && String(a.closedAt) > String(b.closedAt)))
}

// Was an den offenen Posten gleich bleiben muss, wenn nur die Reihenfolge der Tilgung anders ist, und was die Ansicht von
// heute für sich erfüllen muss:
//   - dieselben Posten mit derselben Forderung;
//   - je Posten ist offen, was gefordert ist, abzüglich der nachgezahlten Vorauszahlungen und der angerechneten Teile;
//   - jede Zahlung ist auf beiden Seiten mit demselben Betrag verteilt (auf Posten oder als nicht zugeordnet), keine
//     Zahlung zählt mehr, als im Bestand steht, und eine Zahlung mit Zuordnung liegt genau wie in 0.29.0;
//   - je Mietverhältnis ist zusammen genauso viel offen;
//   - die Regel selbst: Geht ein Teil einer Zahlung ohne Zuordnung an einen Posten, den es bei ihrem Eingang noch nicht
//     gab, ist an keinem Posten desselben Mietverhältnisses, den es schon gab, in derselben Richtung noch etwas offen.
function claimsHold(stock: CompareStock, old: unknown, now: unknown): boolean {
  const [co, cn] = [records(at(old, '.claims')), records(at(now, '.claims'))]
  const facts = (list: Loose[]): string => JSON.stringify(list.map((c) => [c.key, c.dueCents, c.laterPrepaymentCents ?? 0, c.closedOn]).sort())
  if (facts(co) !== facts(cn)) return false
  const parts = (c: Loose): Loose[] => records(c.payments)
  if (!cn.every((c) => num(c, 'openCents') === num(c, 'dueCents') - num(c, 'laterPrepaymentCents') - sum(parts(c).map((p) => num(p, 'cents'))))) return false
  const spread = (view: unknown, claims: Loose[]): Map<string, number> => {
    const by = new Map<string, number>()
    for (const p of [...claims.flatMap(parts), ...records(at(view, '.unassigned'))]) by.set(String(p.paymentId), (by.get(String(p.paymentId)) ?? 0) + num(p, 'cents'))
    return by
  }
  const [so, sn] = [spread(old, co), spread(now, cn)]
  if (JSON.stringify([...so].sort()) !== JSON.stringify([...sn].sort())) return false
  const payments = new Map(listOf(stock, 'payments').map((p) => [String(p.id), p]))
  for (const [id, cents] of sn) {
    const p = payments.get(id)
    if (p === undefined || Math.abs(cents) > Math.abs(num(p, 'amountCents')) || cents * num(p, 'amountCents') < 0) return false
  }
  const placed = (claims: Loose[], id: string): string => JSON.stringify(claims.flatMap((c) => parts(c).filter((p) => p.paymentId === id).map((p) => [c.key, p.cents])).sort())
  for (const [id, p] of payments) if (typeof p.designatedMonth === 'string' && p.designatedMonth.includes('|') && placed(co, id) !== placed(cn, id)) return false
  const open = (claims: Loose[]): string => {
    const by = new Map<string, number>()
    for (const c of claims) by.set(String(c.tenancyId), (by.get(String(c.tenancyId)) ?? 0) + num(c, 'openCents'))
    return JSON.stringify([...by].sort())
  }
  if (open(co) !== open(cn)) return false
  for (const c of cn) {
    for (const part of parts(c)) {
      const p = payments.get(String(part.paymentId))
      if (p === undefined || (typeof p.designatedMonth === 'string' && p.designatedMonth.includes('|')) || String(c.closedOn) <= String(part.date)) continue
      const direction = Math.sign(num(part, 'cents'))
      const left = cn.some((e) => e !== c && e.tenancyId === c.tenancyId && String(e.closedOn) <= String(part.date) && Math.sign(num(e, 'openCents')) === direction && Math.sign(num(e, 'dueCents')) === direction)
      if (left) return false
    }
  }
  return true
}

// ---------- Mietkonto ----------

// Die Zeile des Mietkontos oder der Auszug, an dem ein Kennzeichen steht: Mietverhältnis und die Salden, wie der **alte**
// Kern sie ausgab (er kannte das Kennzeichen nicht, die Salden schon).
function ledgerPlace(c: DifferenceContext): { tenancyId: unknown; row: unknown; account: unknown } {
  if (c.at.startsWith('auszug/')) return { tenancyId: c.at.split('/')[3], row: at(c.old, '.row'), account: at(c.old, '.account') }
  const row = at(c.old, parentOf(c.inner))
  return { tenancyId: isRecord(row) ? row.tenancyId : undefined, row, account: at(c.all.old[`auszug/${propertyOf(c)}/${yearOf(c)}/${String(isRecord(row) ? row.tenancyId : '')}`], '.account') }
}

// Rückgabe mit Monat (#1532). Das Maß ist **0.29.0** mit gestrichener Zahlung: ohne die Rückgabe und ohne die Miete (oder den Teil
// davon), die sie zurückgibt. Nur Bestände, in denen sich diese Miete ohne Weiteres nennen lässt; sonst `null`, und nichts ist gedeckt.
const isNamedReturn = (p: Loose): boolean => (p.kind ?? 'rent') === 'rent' && num(p, 'amountCents') < 0 && /^\d{4}-\d{2}$/.test(String(p.designatedMonth)) && p.designatedComponent == null
function withoutReturned(stock: CompareStock, until = '9999'): Loose[] | null {
  const all = listOf(stock, 'payments').filter((p) => String(p.date) <= until)
  const returns = all.filter(isNamedReturn).sort((a, b) => (String(a.date) < String(b.date) ? -1 : 1))
  let left = all.filter((p) => !isNamedReturn(p))
  for (const back of returns) {
    const earlier = left.filter((p) => p.tenancyId === back.tenancyId && (p.kind ?? 'rent') === 'rent' && String(p.date) <= String(back.date))
    if (earlier.some((p) => num(p, 'amountCents') < 0 || p.designatedComponent != null)) return null
    const naming = earlier.filter((p) => p.designatedMonth === back.designatedMonth && num(p, 'amountCents') > 0)
    const covering = new Set(tableOf(stock, earlier, back.tenancyId).filter((x) => x.month === back.designatedMonth).map((x) => x.paymentId))
    const cents = -num(back, 'amountCents')
    // Der genaue Betrag geht vor, darunter eine noch ganze Zahlung, dann der genannte Monat, dann die jüngste
    const score = (p: Loose): number => (num(p, 'amountCents') !== cents ? 0 : all.includes(p) ? 4 : 2) + (naming.includes(p) ? 1 : 0)
    const [paid] = earlier.filter((p) => naming.includes(p) || covering.has(p.id))
      .sort((a, b) => score(b) - score(a) || (String(a.date) > String(b.date) ? -1 : 1))
    if (paid === undefined || num(paid, 'amountCents') < cents) return null
    left = left.map((p) => (p === paid ? { ...p, amountCents: num(p, 'amountCents') - cents } : p)).filter((p) => num(p, 'amountCents') !== 0)
  }
  return left
}
// Wie 0.29.0 diese Zahlungen eines Mietverhältnisses auf Monate und Bestandteile verteilt
function tableOf(stock: CompareStock, payments: Loose[], tenancyId: unknown): Loose[] {
  const { ledgerTenancy, allocateRentPayments } = modules029.rentAllocation as unknown as Record<'ledgerTenancy' | 'allocateRentPayments', (...args: unknown[]) => unknown>
  const own = payments.filter((p) => p.tenancyId === tenancyId)
  const t = { prepaymentOverrides: {}, ...tenancyOf(stock, tenancyId) }
  return records(allocateRentPayments(ledgerTenancy(t, own, 2029, [t]), own))
}
const returnedCache = new WeakMap<object, Map<string, Loose | null>>()
function returnHolds(d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  if (!listOf(stock, 'payments').some(isNamedReturn)) return false
  if (c.at.startsWith('steuer/')) return returnTaxHolds(d, stock, c)
  const runs = returnedCache.get(stock) ?? new Map<string, Loose | null>()
  returnedCache.set(stock, runs)
  let want = runs.get(c.asOf)
  if (want === undefined) {
    const payments = withoutReturned(stock)
    want = payments === null ? null : outputsOf(asKernel(modules029), { ...stock, payments } as unknown as CompareStock, c.asOf) as unknown as Loose
    runs.set(c.asOf, want)
  }
  if (want === null) return false
  const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)
  const there = want[c.at]
  if (c.at.startsWith('abrechnung/')) {
    const notices = records(at(there, '.notices'))
    return c.inner.startsWith('.notices') ? notices.some((n) => same(n, d.now ?? d.old)) === (d.now !== undefined) : same(at(c.now, '.prepaymentArrears'), at(there, '.prepaymentArrears'))
  }
  // Die Zahlungen eines Monats: Sie nennen auch die Rückgabe und ergeben zusammen, was dort ohne die gestrichene Miete steht
  const month = /^(.*\.months\[\d+\])\.(payments|laterPayments|paymentIds)/.exec(c.inner)
  // Andere Länge: die ganze Liste, der Vergleich nennt den neuen Eintrag nicht einzeln
  const whole = c.inner.replace(/\.length$/, '')
  if (!month) return same(at(c.now, whole), at(there, whole))
  const [, place = '', list] = month
  const cents = (root: unknown): number => sum([...records(at(root, `${place}.payments`)), ...records(at(root, `${place}.laterPayments`))].map((p) => num(p, 'cents')))
  if (list !== 'paymentIds') return cents(c.now) === cents(there)
  const tenancyId = c.at.startsWith('auszug/') ? c.at.split('/')[3] : at(c.now, `${/^\.rows\[\d+\]/.exec(place)?.[0] ?? '.x'}.tenancyId`)
  const shown = at(c.all.now[`auszug/${propertyOf(c)}/${yearOf(c)}/${String(tenancyId)}`], `.months${/\[\d+\]$/.exec(place)?.[0] ?? '.x'}.payments`)
  const ids = at(c.now, `${place}.paymentIds`)
  return Array.isArray(ids) && same([...ids].sort(), records(shown).map((p) => p.paymentId).sort())
}
// Anlage V: Verschoben ist nur, zu welchem Teil der Miete eine Einnahme zählt, genau um den Unterschied der beiden Verteilungen in
// diesem Jahr, je Mietverhältnis und in den Summen; zusammen bleibt die Einnahme des Jahres.
const TAX_PARTS = ['rentCents', 'allocationsCents', 'formerYearsCents', 'unallocatedCents'] as const
function returnTaxHolds(d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  const field = /\.(\w+)$/.exec(c.inner)?.[1] ?? ''
  const year = Number(yearOf(c))
  const row = at(c.now, parentOf(c.inner))
  if (!isRecord(row) || typeof (d.now ?? 0) !== 'number' || typeof (d.old ?? 0) !== 'number') return false
  const tenants = listOf(stock, 'tenancies').filter((t) => (row.tenancyId === undefined || t.id === row.tenancyId) && (row.unitId === undefined || t.unitId === row.unitId))
  const parts = (payments: Loose[]): Record<string, number> => {
    const got: Record<string, number> = {}
    for (const x of tenants.flatMap((t) => tableOf(stock, payments, t.id))) {
      if (Number(String(x.paidOn).slice(0, 4)) > year) continue
      const allocation = ['prepayment', 'heatingPrepayment', 'flatRate'].includes(String(x.component))
      const former = x.month !== null && String(x.month) < `${year}-01`
      const name = x.month === null ? 'unallocatedCents' : former ? 'formerYearsCents' : allocation ? 'allocationsCents' : 'rentCents'
      for (const key of [name, ...(former && allocation ? ['formerYearsAllocationsCents'] : [])]) got[key] = (got[key] ?? 0) + num(x, 'cents')
    }
    return got
  }
  const raw = (until: string): Loose[] => listOf(stock, 'payments').filter((p) => String(p.date) <= until)
  const [now, before] = [withoutReturned(stock, `${year}-12-31`), withoutReturned(stock, `${year - 1}-12-31`)]
  if (now === null || before === null || ![...TAX_PARTS, 'formerYearsAllocationsCents'].includes(field)) return false
  const lists = [parts(now), parts(before), parts(raw(`${year}-12-31`)), parts(raw(`${year - 1}-12-31`))]
  const moved = (name: string): number => { const [a = 0, b = 0, x = 0, y = 0] = lists.map((l) => l[name] ?? 0); return a - b - (x - y) }
  const total = (root: unknown): number => sum(TAX_PARTS.map((name) => num(at(root, parentOf(c.inner)), name)))
  return total(c.old) === total(c.now) && Number(d.now ?? 0) - Number(d.old ?? 0) === moved(field)
}

// ---------- Verteilung, geprüft am unabhängigen Rechner ----------

// Was der unabhängige Rechner (dayByDay.ts, #1338) zu einer Abrechnung sagt, in der sich die Verteilung einzelner
// Positionen gegenüber 0.29.0 geändert hat. Er teilt mit dem Kern keine Zeile und rechnet Tag für Tag aus dem Bestand.
type Trace = { costItemId: string; amountCents: number; lines: { recipient: string; landlord: boolean; exact: number; cents: number }[] }
type Verified = {
  // `<Objekt>/<Zeitraum>`, der Schlüssel der Ausgabe ohne ihre Art, und alle Spuren von heute.
  key: string
  traces: Trace[]
  snapshot: Snapshot
  // Die Positionen, deren Verteilung in 0.29.0 anders war, mit der Spur von damals und von heute.
  // `by`: Steht die Position in der Heizkostenabrechnung einer Anlage mit eigenem Zeitraum und nur übernommen im Haus, gilt deren Prüfung.
  changed: Map<string, { item: SnapshotCostItem; old: Trace | undefined; now: Trace; by?: Verified }>
  // Jede davon verteilt heute an jeden Mieter genau, was der Rechner sagt, und in Summe den Betrag.
  right: boolean
  // Der größte Unterschied in Cent, den ein Mieter an einer dieser Positionen gegenüber 0.29.0 hat.
  tenantShift: number
}
const noise = (amountCents: number): number => 1e-6 * Math.max(1, Math.abs(amountCents) / 100)

// Was an einer Position gilt, die der unabhängige Rechner nicht rechnet: Gegenüber 0.29.0 ist nur zwischen den Gründen
// „außerhalb der Abrechnung“, „Leerstand“ und „Rest des Hauptzählers“ etwas gewandert, jeder andere Grund des Vermieters
// und die Summe aller genauen Anteile sind dieselben, und die Mieter tragen entweder
//   - genau dasselbe (dann wechselt beim Vermieter nur der Grund), oder
//   - zusammen genau das mehr, was in 0.29.0 als Leerstand am Rest hinter den Unterzählern stand, jeder im Verhältnis
//     seines bisherigen Anteils (#1367, #1371: Der Rest verteilt sich nur noch auf die abgerechnete Zeit). Die Höhe
//     folgt damit aus den Zahlen von 0.29.0: Faktor = (Mieter zusammen + Leerstand) durch Mieter zusammen; Leerstand
//     ist danach 0, „außerhalb“ und „Rest des Hauptzählers“ bleiben.
function sameOrScaled(before: Trace | undefined, now: Trace, tenantIds: ReadonlySet<string>): boolean {
  if (before === undefined) return false
  const moving = ['outsideUnit', 'vacancy', 'mainMeterRest']
  const exact = (t: Trace, recipient: string): number => t.lines.filter((l) => l.recipient === recipient).reduce((a, l) => a + l.exact, 0)
  const recipients = [...new Set([...before.lines, ...now.lines].map((l) => l.recipient))]
  const slack = noise(now.amountCents)
  const total = (t: Trace): number => t.lines.reduce((a, l) => a + l.exact, 0)
  if (Math.abs(total(before) - total(now)) > slack) return false
  if (recipients.some((r) => !tenantIds.has(r) && !moving.includes(r) && Math.abs(exact(before, r) - exact(now, r)) > slack)) return false
  const tenants = recipients.filter((r) => tenantIds.has(r))
  if (tenants.every((r) => Math.abs(exact(before, r) - exact(now, r)) <= slack)) return true
  const together = tenants.reduce((a, r) => a + exact(before, r), 0)
  const vacancy = exact(before, 'vacancy')
  if (together <= slack || vacancy <= slack || tenants.some((r) => Math.abs(exact(before, r)) <= slack)) return false
  const factor = (together + vacancy) / together
  return tenants.every((r) => Math.abs(exact(now, r) - exact(before, r) * factor) <= slack * 10)
    && Math.abs(exact(now, 'vacancy')) <= slack && ['outsideUnit', 'mainMeterRest'].every((r) => Math.abs(exact(now, r) - exact(before, r)) <= slack)
}
// Was **0.29.0** an einem berichtigten Bestand verteilt: das Maß für den Kern von heute, wo der unabhängige Rechner nicht rechnet.
const traces029 = new WeakMap<Snapshot, Map<string, Trace | undefined>>()
function trace029(snapshot: Snapshot, key: string, itemId: string, corrected: () => Snapshot): Trace | undefined {
  const known = traces029.get(snapshot) ?? new Map<string, Trace | undefined>()
  traces029.set(snapshot, known)
  if (!known.has(key)) settle029.computeSettlement(structuredClone(corrected()), { onAllocation: (t) => { if (t.costItemId === itemId) known.set(key, t as unknown as Trace) } })
  return known.get(key)
}
// Ohne Lücke getauschte Zwischenzähler einer Position (#1554) als ein durchgehender, in einem Bestand oder Schnappschuss: Der neue beginnt am Tag des
// letzten Stands des alten, seine Stände zählen von dort weiter. `null`, wo nichts getauscht ist.
type WithMeters = { meters?: readonly { id: string; type: string }[]; readings?: readonly { meterId: string; date: string; value: number }[]; costItems: readonly unknown[] }
type SubMeters = NonNullable<SnapshotCostItem['meterRest']>['subMeters']
const subsOf = (item: unknown): SubMeters => (item as SnapshotCostItem).meterRest?.subMeters ?? []
function subMetersThrough<T extends WithMeters>(whole: T, itemId: string): T | null {
  let [now, found] = [whole, false]
  for (;;) {
    const subs = subsOf(now.costItems.find((x) => (x as SnapshotCostItem).id === itemId))
    const typeOf = (id: string): unknown => now.meters?.find((m) => m.id === id)?.type
    const standsOf = (id: string) => (now.readings ?? []).filter((r) => r.meterId === id).sort((a, b) => (a.date < b.date ? -1 : 1))
    const same = (a: SubMeters[number], b: SubMeters[number]): boolean => a !== b && JSON.stringify(a.target) === JSON.stringify(b.target)
    const pair = subs.flatMap((a) => subs.filter((b) => same(a, b) && typeOf(a.meterId) === typeOf(b.meterId) && standsOf(b.meterId).length > 1
      && standsOf(a.meterId).at(-1)?.date === standsOf(b.meterId)[0]?.date).map((b) => ({ old: a.meterId, by: b.meterId })))[0]
    if (!pair) return found ? now : null
    const { old, by } = pair
    const [first, ...later] = standsOf(by)
    const shift = (standsOf(old).at(-1)?.value ?? 0) - (first?.value ?? 0)
    now = {
      ...now, readings: [...(now.readings ?? []).filter((r) => r.meterId !== by), ...later.map((r) => ({ ...r, meterId: old, value: r.value + shift }))],
      costItems: now.costItems.map((x) => (subsOf(x).some((a) => a.meterId === old && subsOf(x).some((b) => b.meterId === by && same(a, b)))
        ? { ...(x as SnapshotCostItem), meterRest: { ...(x as SnapshotCostItem).meterRest, subMeters: subsOf(x).filter((k) => k.meterId !== by) } } : x)),
    }
    found = true
  }
}
const sameLines = (a: Trace | undefined, b: Trace, cents: boolean): boolean => a !== undefined && a.lines.length === b.lines.length
  && b.lines.every((l) => a.lines.some((x) => x.recipient === l.recipient && Math.abs(x.exact - l.exact) <= noise(b.amountCents) && (!cents || x.cents === l.cents)))
const asSwappedThrough = (snapshot: Snapshot, item: SnapshotCostItem, now: Trace): boolean => {
  const through = subMetersThrough(snapshot, item.id)
  return through !== null && sameLines(trace029(snapshot, `tausch ${item.id}`, item.id, () => through), now, true)
}
// „Nicht vereinbart“ (#1547): dieselben genauen Anteile wie in 0.29.0, und jeder übrige Mieter zahlt genau, was 0.29.0 ohne den Eintrag verlangte.
const asAgreed029 = (snapshot: Snapshot, item: SnapshotCostItem, old: Trace | undefined, now: Trace): boolean => {
  const listed = item.notAgreedTenancyIds ?? []
  if (listed.length === 0 || !sameLines(old, now, false) || sameLines(old, now, true)) return false
  const plain = trace029(snapshot, `vereinbart ${item.id}`, item.id, () => ({ ...snapshot, costItems: snapshot.costItems.map((x) => (x.id === item.id ? { ...x, notAgreedTenancyIds: null } : x)) }))
  const of = (t: Trace | undefined, id: string): number => t?.lines.filter((l) => l.recipient === id).reduce((a, l) => a + l.cents, 0) ?? 0
  return plain !== undefined && snapshot.tenancies.every((t) => listed.includes(t.id) || of(plain, t.id) === of(now, t.id))
}
const verifiedCache = new WeakMap<object, Map<string, Verified | null>>()

// „Wie bisher“ ausdrücklich gewählt, rechnet wie ohne Angabe (`standard` ohne Zwischenzähler).
const asWithoutRest = (item: SnapshotCostItem): SnapshotCostItem => {
  if (item.meterRest?.key !== 'standard' || item.meterRest.referenceMeterId !== null || item.meterRest.behindMeterIds !== null || item.meterRest.subMeters.length > 0) return item
  const { meterRest: _rest, ...plain } = item
  return plain
}

// Der Schnappschuss der Abrechnung, zu der eine Ausgabe gehört (`key`: der Schlüssel ohne die Art), auch der einer Heizanlage.
function snapshotAt(stock: CompareStock, c: Pick<DifferenceContext, 'snapshot'>, key: string): Snapshot | null {
  const parts = key.split('/')
  const propertyId = parts[0] ?? ''
  const plantId = parts.length === 3 ? (parts[1] ?? '').replace(/^anlage:/, '') : null
  const periodKeyText = parts[parts.length - 1] ?? ''
  const property = (stock.properties ?? []).find((p) => p.id === propertyId)
  let snapshot: Snapshot | null = null
  if (c.snapshot !== undefined) snapshot = c.snapshot
  else if (plantId === null) {
    const parsed = parsePeriodKey(periodKeyText)
    const period = parsed === null ? null : periodOfKey(rulesOf(property), parsed)
    snapshot = period ? snapshotFor(stock, propertyId, period) : null
  } else {
    const plant = (stock.heatingPlants ?? []).find((p) => p.id === plantId)
    // Ohne eigenen Beginn gelten Beginn und Umstellungen des Objekts, auch wenn an der Anlage eine leere Liste steht.
    const rules = plant?.periodStartMonth ? { startMonth: plant.periodStartMonth, changes: [...(plant.periodChanges ?? [])] } : rulesOf(property)
    const year = Number(periodKeyText.slice(0, 4))
    const h = periodsBetween(rules, `${year - 1}-01-01`, `${year + 1}-12-31`).find((p) => p.key === periodKeyText)
    snapshot = h ? heatingSnapshotFor(stock, propertyId, plantId, h) : null
  }
  return snapshot
}

// `at` ist `abrechnung|rohwerte|export/<Objekt>/<Zeitraum>` oder `…/<Objekt>/anlage:<Anlage>/<Heizperiode>`.
function verifiedAt(stock: CompareStock, c: DifferenceContext): Verified | null {
  const key = c.at.slice(c.at.indexOf('/') + 1)
  const known = verifiedCache.get(c.all.now) ?? new Map<string, Verified | null>()
  verifiedCache.set(c.all.now, known)
  if (known.has(key)) return known.get(key) ?? null
  const compute = (): Verified | null => {
    const parts = key.split('/')
    const propertyId = parts[0] ?? ''
    const plantId = parts.length === 3 ? (parts[1] ?? '').replace(/^anlage:/, '') : null
    const snapshot = snapshotAt(stock, c, key)
    if (snapshot === null) return null
    const traces = (side: unknown): Trace[] => (Array.isArray(side) ? side as Trace[] : [])
    const [old, now] = [traces(c.all.old[`rohwerte/${key}`]), traces(c.all.now[`rohwerte/${key}`])]
    const changed: Verified['changed'] = new Map()
    let right = true
    let tenantShift = 0
    const tenantIds = new Set(snapshot.tenancies.map((t) => t.id))
    for (const trace of now) {
      const before = old.find((t) => t.costItemId === trace.costItemId)
      if (before !== undefined && JSON.stringify(before) === JSON.stringify(trace)) continue
      const booked = snapshot.costItems.find((x) => x.id === trace.costItemId)
      // Ein Abzug für Betriebsstrom wird verteilt wie sein Allgemeinstrom, samt dessen Vorwegabzug.
      const general = booked?.operatingPower === 'deduction' ? snapshot.costItems.find((x) => x.id === booked.operatingPowerGeneralId) : undefined
      const item = booked && general ? { ...booked, key: general.key, participantUnitIds: general.participantUnitIds, customShares: general.customShares, commercialShare: deductedOf(general, booked) } as SnapshotCostItem : booked
      if (!item) {
        const taken = Object.keys(c.all.now).filter((k) => plantId === null && k.startsWith(`rohwerte/${propertyId}/anlage:`))
          .map((k) => verifiedAt(stock, { ...c, at: k, snapshot: undefined }))
          .find((p) => p !== null && JSON.stringify(p.traces.find((t) => t.costItemId === trace.costItemId)?.lines) === JSON.stringify(trace.lines))
        const x = taken?.changed.get(trace.costItemId)
        if (!taken || !x || JSON.stringify(x.old?.lines) !== JSON.stringify(before?.lines)) return null
        changed.set(trace.costItemId, { ...x, by: taken })
        if (!taken.right) right = false
        tenantShift = Math.max(tenantShift, taken.tenantShift)
        continue
      }
      changed.set(item.id, { item, old: before, now: trace })
      if (trace.lines.reduce((a, l) => a + l.cents, 0) !== item.amountCents) { right = false; continue }
      const plain = asWithoutRest(item)
      const own = supports(snapshot, plain) ? dayByDay(snapshot, plain) : null
      if (own === null || own.kind !== 'shares') {
        // Hier rechnet der Rechner nicht (Rest des Hauptzählers hinter Unterzählern oder nach einem eigenen Schlüssel,
        // Position ohne Verteilbasis). Dann bindet, was sich ohne ihn sagen lässt (`sameOrScaled`).
        if (!sameOrScaled(before, trace, tenantIds) && !asSwappedThrough(snapshot, item, trace) && !asAgreed029(snapshot, item, before, trace) && !asFilled029(snapshot, item, trace)) right = false
        tenantShift = Math.max(tenantShift, ...[...tenantIds].map((id) => Math.abs((trace.lines.find((l) => l.recipient === id)?.cents ?? 0) - (before?.lines.find((l) => l.recipient === id)?.cents ?? 0))))
        continue
      }
      for (const id of tenantIds) {
        const line = trace.lines.find((l) => l.recipient === id)
        const expected = own.exact.get(id) ?? 0
        // Beim Vorwegabzug rundet jede Seite für sich: Wer im Zeitraum auf beiden steht (Umbau), kann zwei Rundungen tragen.
        const unit = item.commercialShare ? snapshot.units.find((u) => u.id === snapshot.tenancies.find((t) => t.id === id)?.unitId) : undefined
        const cent = (unit?.kindChanges ?? []).length > 0 ? 2 : 1
        if (Math.abs((line?.exact ?? 0) - expected) > noise(item.amountCents) || Math.abs((line?.cents ?? 0) - expected) >= cent + noise(item.amountCents)) right = false
        tenantShift = Math.max(tenantShift, Math.abs((line?.cents ?? 0) - (before?.lines.find((l) => l.recipient === id)?.cents ?? 0)))
      }
      // Die Gründe des Vermieters einzeln: jeder genau, was der Rechner sagt. Zwei Lagen kennt der Rechner nur zusammen:
      // bei überschneidenden Mietverhältnissen alle Reste des Vermieters, und an einer Position nach Verbrauch „Rest des
      // Hauptzählers“ mit „Leerstand“ (der Kern führt dort einen Teil des Rests in der Spur doppelt, #1351).
      const landlord = trace.lines.filter((l) => !tenantIds.has(l.recipient))
      const folded = own.overlap ? ['outsideUnit', 'customRest', 'mainMeterRest', 'noDevices', 'vacancy'] : item.key === 'meter' ? ['mainMeterRest', 'vacancy'] : []
      const expectedOf = (recipients: readonly string[]): number => recipients.reduce((a, r) => a + (own.exact.get(r) ?? 0), 0)
      const exactOf = (recipients: readonly string[]): number => landlord.filter((l) => recipients.includes(l.recipient)).reduce((a, l) => a + l.exact, 0)
      const single = [...new Set([...landlord.map((l) => l.recipient), ...[...own.exact.keys()].filter((r) => !tenantIds.has(r))])].filter((r) => !folded.includes(r))
      const slack = noise(item.amountCents) + (own.overlap ? 0.5 : 0)
      // „Nicht vereinbart“ (#1547) rundet nur anders. Unter welchem Grund ein zweiter vermieteter Abschnitt beim Vermieter steht, ist dieselbe Angabe wie in 0.29.0.
      if ((single.some((r) => Math.abs(exactOf([r]) - expectedOf([r])) > slack) || Math.abs(exactOf(folded) - expectedOf(folded)) > slack) && !asAgreed029(snapshot, item, before, trace)) right = false
    }
    if (old.some((t) => !now.some((n) => n.costItemId === t.costItemId))) return null
    return { key, traces: now, snapshot, changed, right, tenantShift }
  }
  let result: Verified | null = null
  try {
    result = compute()
  } catch {
    result = null
  }
  known.set(key, result)
  return result
}

// Die Position, zu der eine Abweichung gehört, wenn sie in einer Zeile einer Position steht (Zeile eines Mieters, des
// Vermieters oder der Rohwerte, auch im Export); `null` für eine Summe über Positionen.
function itemOfDifference(c: DifferenceContext): string | null {
  const notice = /^\.notices\{\+item\.no-basis@costItem:([^}]+)\}$/.exec(c.inner)
  if (notice) return notice[1] ?? ''
  const m = /^((?:\.json)?\.(?:statements\[\d+\]|landlord)\.rows\[\d+\]|\[\d+\])/.exec(c.inner)
  if (!m) return null
  const row = at(c.now, m[1] ?? '') ?? at(c.old, m[1] ?? '')
  return isRecord(row) && typeof row.costItemId === 'string' ? row.costItemId : ''
}

// Die Lagen, in denen sich die Verteilung einer Position seit 0.29.0 geändert hat, je Issue: woran man die Position und
// die Abrechnung erkennt. Eine Abrechnung kann mehrere davon zugleich tragen.
const hasRoom = (v: Verified): boolean => v.snapshot.units.some((u) => typeof u.parentUnitId === 'string')
const restKey = (item: SnapshotCostItem): string | null => (item.key === 'meter' && isRecord(item.meterRest) && typeof item.meterRest.key === 'string' ? item.meterRest.key : null)
const stepsBeforeStart = (v: Verified): boolean => v.snapshot.tenancies.some((t) => t.start > v.snapshot.period.from && (t.personHistory ?? []).filter((p) => p.from <= t.start).length > 1)
const carries = (x: { now: Trace }, recipient: string): boolean => x.now.lines.some((l) => l.recipient === recipient && Math.abs(l.exact) > 1e-9)
// Eine Einheit ohne Fläche, die im Zeitraum auch vermietet geführt wird und nur in ihrer Zeit außerhalb der Abrechnung bewohnt ist.
function livedOutsideOnly(v: Verified): boolean {
  const days = eachDay(v.snapshot.period.from, v.snapshot.period.to)
  const lives = (u: Snapshot['units'][number], usage: string): boolean => days.some((d) => usageOn(u, d) === usage && tenanciesOn(v.snapshot, u.id, d).some((t) => personsOn(t, d) > 0))
  return v.snapshot.units.some((u) => !(u.areaM2 > 0) && lives(u, 'ausgenommen') && !lives(u, 'vermietet') && days.some((d) => usageOn(u, d) === 'vermietet'))
}
// Vorwegabzug für Gewerbe, und im Zeitraum wechselt eine Einheit zwischen Wohnen und Gewerbe.
const deductsWithConversion = (item: SnapshotCostItem, v: Verified): boolean => {
  if (!item.commercialShare || !supports(v.snapshot, item)) return false
  const days = eachDay(v.snapshot.period.from, v.snapshot.period.to)
  return v.snapshot.units.some((u) => new Set(days.map((d) => kindOn(u, d) === 'gewerbe')).size > 1)
}
const someUnitLeaves = (v: Verified): boolean => {
  const days = eachDay(v.snapshot.period.from, v.snapshot.period.to)
  return v.snapshot.units.some((u) => days.some((d) => usageOn(u, d) === 'ausgenommen') && days.some((d) => usageOn(u, d) !== 'ausgenommen'))
}
// Zimmer mit 0 m² neben Zimmern, wo ein Zähler nach Fläche oder Einheiten geteilt wird (#1615): am Zähler ihrer Wohnung, am Rest des Hauptzählers oder an
// einem Zwischenzähler. Beteiligt (`lived`) ist eines, das an einem Tag vermietet oder selbst genutzt ist oder ein Mietverhältnis hat. Hat kein beteiligtes eine
// Fläche, ändert sich nur etwas neben einem unbeteiligten Raum.
const takingPart = (snapshot: Snapshot, r: SnapshotUnit): boolean => eachDay(snapshot.period.from, snapshot.period.to).some((d) => usageOn(r, d) !== 'ausgenommen' || tenanciesOn(snapshot, r.id, d).length > 0)
const enteredArea = (snapshot: Snapshot, r: SnapshotUnit): number => snapshot.rooms?.rawArea.get(r.id) ?? r.areaM2
function bareRooms(snapshot: Snapshot, item: SnapshotCostItem, lived: boolean): SnapshotUnit[] {
  if (item.key !== 'meter') return []
  const rooms = snapshot.units.filter((u) => typeof u.parentUnitId === 'string')
  const ofFlat = (r: SnapshotUnit): boolean => item.roomSplit !== 'persons' && snapshot.meters.some((m) => m.unitId === r.parentUnitId && (m.type === item.meterType || (item.meterType === 'kaltwasser' && m.type === 'warmwasser')))
  const main = snapshot.meters.some((m) => m.unitId === null && m.type === item.meterType)
  return rooms.filter((r) => !(enteredArea(snapshot, r) > 0) && (ofFlat(r) || main) && takingPart(snapshot, r) === lived
    && rooms.some((x) => x !== r && x.parentUnitId === r.parentUnitId && (enteredArea(snapshot, x) > 0 || takingPart(snapshot, x) !== lived)))
}
// Derselbe Stand, wie ihn der Vermieter mit eingetragenen Flächen hätte: jedes beteiligte Zimmer ohne Fläche mit der durchschnittlichen der übrigen beteiligten,
// ohne eine einzige Fläche alle beteiligten gleich und ein unbeteiligter Raum mit 0. Eigene Rechnung, nicht die des Kerns.
function filledRooms(snapshot: Snapshot, item: SnapshotCostItem): Snapshot {
  const bare = bareRooms(snapshot, item, true)
  if (bare.length === 0 || !snapshot.rooms) return snapshot
  const { flatOf } = snapshot.rooms
  const rawArea = new Map(snapshot.rooms.rawArea)
  for (const flatId of new Set(bare.map((u) => u.parentUnitId))) {
    const taking = snapshot.units.filter((x) => x.parentUnitId === flatId && takingPart(snapshot, x))
    const known = taking.map((x) => enteredArea(snapshot, x)).filter((x) => x > 0)
    for (const x of taking) if (!(enteredArea(snapshot, x) > 0)) rawArea.set(x.id, known.length > 0 ? sum(known) / known.length : 1)
    if (known.length === 0) for (const x of snapshot.units) if (x.parentUnitId === flatId && !taking.includes(x)) rawArea.set(x.id, 0)
  }
  const filled = (u: SnapshotUnit): SnapshotUnit => {
    if (!bare.some((x) => x.parentUnitId === u.parentUnitId)) return u
    const [flat, all] = [flatOf.get(u.id)?.areaM2 ?? 0, sum(snapshot.units.filter((x) => x.parentUnitId === u.parentUnitId).map((x) => rawArea.get(x.id) ?? 0))]
    return { ...u, areaM2: flat > 0 ? (flat * (rawArea.get(u.id) ?? 0)) / all : rawArea.get(u.id) ?? 0 }
  }
  return { ...snapshot, units: snapshot.units.map(filled), rooms: { ...snapshot.rooms, rawArea, roomsOf: new Map([...snapshot.rooms.roomsOf].map(([id, list]) => [id, list.map(filled)])) } }
}
// Wo der unabhängige Rechner nicht rechnet (Rest des Hauptzählers nach eigenem Schlüssel oder mit Teilnehmern): Heute steht genau da, was Version 0.29.0 mit
// diesen Flächen verteilt (#1615).
function asFilled029(snapshot: Snapshot, item: SnapshotCostItem, now: Trace): boolean {
  const filled = filledRooms(snapshot, item)
  if (filled === snapshot) return false
  let trace: AllocationTrace | undefined
  settle029.computeSettlement(filled, { onAllocation: (t) => { if (t.costItemId === item.id) trace = t } })
  // Der leere Teil eines Zimmers steht heute als Leerstand statt „außerhalb“ (#1368), in der Höhe des Rechners; sonst jeder Empfänger auf den Cent.
  const own = dayByDay(snapshot, item)
  const moved = own.kind === 'shares' ? Math.round(own.flatVacancy ?? 0) : 0
  const of = (t: { lines: readonly { recipient: string; cents: number }[] } | undefined, id: string): number => sum((t?.lines ?? []).filter((l) => l.recipient === id).map((l) => l.cents))
  return trace !== undefined && [...new Set([...trace.lines, ...now.lines].map((l) => l.recipient))]
    .every((id) => { const shift = id === 'vacancy' ? moved : id === 'outsideUnit' ? -moved : 0; return Math.abs(of(now, id) - of(trace, id) - shift) <= (shift === 0 ? 0 : 1) })
}
// Wie `personsChange`: genau die Beträge des unabhängigen Rechners. Ein Hinweis nur an einem solchen Zimmer, der Rechenweg der Anlage V nur mit dem neuen Satz.
function bareRoomChange(d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  // Ein solches Zimmer, das nicht teilnimmt, hat jetzt einen Teil, der beim Vermieter bleibt: Der Hinweis dazu kommt mit genau diesem Betrag.
  const outside = /^\.notices\{\+rooms\.outside-basis@unit:([^}#]+)\}$/.exec(c.inner)?.[1]
  if (outside !== undefined) {
    const by = verifiedAt(stock, c)
    const said = (n: Loose): number => { const m = /Zimmers von (-?[\d.]+,\d\d) €/.exec(String(n.text)); return m ? Math.round(Number(String(m[1]).replaceAll('.', '').replace(',', '.')) * 100) : Number.NaN }
    const all = records(at(c.now, '.notices')).filter((n) => n.code === 'rooms.outside-basis')
    return d.old === undefined && by?.right === true && by.changed.size === 1 && [...by.changed.values()].every((x) => bareRooms(by.snapshot, x.item, true).some((u) => u.id === outside)
      && Math.abs(sum(all.map(said)) - sum(x.now.lines.filter((l) => l.recipient === 'outsideUnit').map((l) => l.cents))) <= all.length)
  }
  // Hat kein beteiligtes Zimmer eine Fläche, teilt ein unbeteiligter Raum nicht mehr mit: Sein Hinweis fällt weg, und mit ihm die Zeile beim Vermieter, wenn sonst
  // nichts in ihr stand. Die Beträge sind die des unabhängigen Rechners.
  const gone = /^\.notices\{-rooms\.outside-basis@unit:([^}#]+)(?:#\d+)?\}$/.exec(c.inner)?.[1]
  if (gone !== undefined || /^(\.json)?\.landlord\.rows(\.length|\[\d+\])$/.test(c.inner)) {
    const v = verifiedAt(stock, c)
    const alone = (x: { item: SnapshotCostItem; now: Trace }): boolean => bareRooms(v?.snapshot as Snapshot, x.item, true).some((u) => u.id !== gone) && Math.abs(sum(x.now.lines.filter((l) => l.recipient === 'outsideUnit').map((l) => l.exact))) < 1e-9
    if (v?.right !== true || d.now !== undefined && !c.inner.endsWith('.length')) return gone === undefined && personsChange(1615, d, stock, c)
    if (gone !== undefined) return !takingPart(v.snapshot, v.snapshot.units.find((u) => u.id === gone) ?? ({} as SnapshotUnit)) && [...v.changed.values()].some(alone)
    const rowsOf = (side: unknown): Loose[] => records(at(c.at.startsWith('export/') ? at(side, '.json') : side, '.landlord.rows'))
    const [before, after] = [rowsOf(c.old), rowsOf(c.now)]
    const lost = before.filter((x) => !after.some((y) => y.costItemId === x.costItemId))
    if (lost.length === 0) return personsChange(1615, d, stock, c)
    return before.length - lost.length === after.length && lost.every((x) => { const y = v.changed.get(String(x.costItemId)); return y !== undefined && alone(y) && y.now.lines.every((l) => v.snapshot.tenancies.some((t) => t.id === l.recipient) || l.cents === 0) })
  }
  const notice = /^\.notices\{\+rooms\.zero-area(-outside)?@unit:([^}#]+)\}$/.exec(c.inner)
  const scaling = /^(\.statements\[\d+\])\.suggestionScaling$/.exec(c.inner)?.[1]
  if (!notice && scaling === undefined) return personsChange(1615, d, stock, c)
  const v = verifiedAt(stock, c)
  // Ohne einen Betrag gab es nichts hochzurechnen; nur beim Mieter eines solchen Zimmers.
  if (scaling !== undefined) {
    const unitId = v?.snapshot.tenancies.find((t) => t.id === at(c.now, `${scaling}.tenancyId`))?.unitId
    return d.old === 'none' && v?.right === true && records(at(c.old, `${scaling}.rows`)).every((x) => num(x, 'shareCents') === 0) && [...v.changed.values()].some((x) => bareRooms(v.snapshot, x.item, true).some((u) => u.id === unitId))
  }
  return notice !== null && d.old === undefined && v?.right === true && v.snapshot.costItems.some((x) => bareRooms(v.snapshot, x, notice[1] === undefined).some((u) => u.id === notice[2]))
}
const ISSUE_ITEMS: Record<number, (x: { item: SnapshotCostItem; old: Trace | undefined; now: Trace }, v: Verified) => boolean> = {
  // #1362: nach Personen verteilt (auch der Rest des Hauptzählers nach Personen), ein Einzug im Zeitraum mit mehreren
  // Personenstufen davor.
  1362: (x, v) => (x.item.key === 'persons' || restKey(x.item) === 'persons') && stepsBeforeStart(v),
  1547: (x, v) => asAgreed029(v.snapshot, x.item, x.old, x.now),
  1554: (x, v) => asSwappedThrough(v.snapshot, x.item, x.now),
  // #1367: Verbrauch mit verteiltem Rest des Hauptzählers, und ein Teil der Position liegt außerhalb der Abrechnung.
  // Überschneiden sich zwei Mietverhältnisse, tragen die Mieter zusammen mehr als die Position; der Kern führt dann alles
  // beim Vermieter in einer Zeile (negativer Leerstand), und „außerhalb“ steht heute nicht mehr eigens da. Dort gilt die
  // Lage, wenn 0.29.0 den Teil außerhalb auswies (der unabhängige Rechner sagt, ob sich an der Position zwei überschneiden).
  1367: (x, v) => restKey(x.item) !== null && (carries(x, 'outsideUnit')
    || (x.old !== undefined && carries({ now: x.old }, 'outsideUnit') && supports(v.snapshot, x.item) && (() => { const own = dayByDay(v.snapshot, x.item); return own.kind === 'shares' && own.overlap })())),
  // #1368: Verbrauch in einem Haus mit einzeln vermieteten Zimmern.
  1368: (x, v) => x.item.key === 'meter' && hasRoom(v) && v.snapshot.tenancies.every((t) => { const of = (y: Trace | undefined): number => y?.lines.find((l) => l.recipient === t.id)?.cents ?? 0; return Math.abs(of(x.now) - of(x.old)) <= 1 }),
  // #1421: nach Personen verteilt, und an mindestens einem Tag des Zeitraums trägt keine Einheit der Position Personen
  // (Tag für Tag vom unabhängigen Rechner gezählt). Dazu die Richtung: Kein Mieter trägt mehr als in 0.29.0, und was beim
  // Vermieter als Leerstand und Eigenanteil steht, wächst zusammen (bei einer Gutschrift umgekehrt). Der Eigenanteil allein
  // kann sinken (sein Teil an den Tagen mit Personen) oder wachsen (Tage nur mit Eigennutzung ohne Personenzahl).
  1421: (x, v) => {
    if (x.item.key !== 'persons' || x.old === undefined || !supports(v.snapshot, x.item)) return false
    const own = dayByDay(v.snapshot, x.item)
    if (own.kind !== 'shares' || !((own.daysWithoutPersons ?? 0) > 0)) return false
    const sign = Math.sign(x.item.amountCents) || 1
    const exact = (t: Trace, recipient: string): number => t.lines.filter((l) => l.recipient === recipient).reduce((a, l) => a + l.exact, 0)
    const recipients = [...new Set([...x.old.lines, ...x.now.lines].map((l) => l.recipient))]
    const slack = noise(x.item.amountCents)
    const landlord = (t: Trace): number => exact(t, 'vacancy') + exact(t, 'selfUse')
    // Trägt im ganzen Zeitraum niemand Personen, ändert sich nur der Grund beim Vermieter: Leerstand wird Eigenanteil, die
    // Summe bleibt, und kein Mieter hat an der Position einen Anteil.
    const relabelled = Math.abs(landlord(x.now) - landlord(x.old)) <= slack && sign * (exact(x.now, 'selfUse') - exact(x.old, 'selfUse')) > slack
      && recipients.every((r) => r === 'vacancy' || r === 'selfUse' || (Math.abs(exact(x.now, r)) <= slack && Math.abs(exact(x.old as Trace, r)) <= slack))
    return relabelled || (sign * (landlord(x.now) - landlord(x.old)) > slack && recipients.every((r) => r === 'vacancy' || r === 'selfUse' || sign * (exact(x.old as Trace, r) - exact(x.now, r)) >= -slack))
  },
  // #1422: Vorwegabzug für Gewerbe, im Zeitraum ein Umbau (Wohnung zu Gewerbe oder umgekehrt) und Tage, an denen eine Einheit
  // außerhalb der Abrechnung liegt. Ohne Richtung: Neben einem Laden, der bleibt, kann ein Anteil auch steigen. Die Höhe
  // bestätigt der unabhängige Rechner.
  1422: (x, v) => x.item.key !== 'devices' && deductsWithConversion(x.item, v) && someUnitLeaves(v),
  // #1447: wie #1422, aber an einem Tag steht auf einer Seite eine Einheit, und keine trägt etwas (oder auf der Seite nach Personen
  // wohnt kein Mieter); nach Geräten dazu jede Zeit außerhalb (#1468: Töpfe der eigenen Seite). Die Höhe bestätigt der unabhängige Rechner.
  1447: (x, v) => {
    if (!deductsWithConversion(x.item, v)) return false
    const own = dayByDay(v.snapshot, x.item)
    return own.kind === 'shares' && (own.sideWithoutCarrier === true || (x.item.key === 'devices' && someUnitLeaves(v)))
  },
  // #1428: nach Personen verteilt, und eine Einheit ohne Fläche ist nur durch ein Mietverhältnis in ihrer Zeit außerhalb der
  // Abrechnung bewohnt. Ihr Leerstand zählt jetzt: Er wächst, und niemand sonst trägt mehr.
  1428: (x, v) => {
    if (!(x.item.key === 'persons' || restKey(x.item) === 'persons' || x.item.roomSplit === 'persons') || x.old === undefined) return false
    if (!livedOutsideOnly(v)) return false
    const sign = Math.sign(x.item.amountCents) || 1
    const exact = (t: Trace, recipient: string): number => t.lines.filter((l) => l.recipient === recipient).reduce((a, l) => a + l.exact, 0)
    const recipients = [...new Set([...x.old.lines, ...x.now.lines].map((l) => l.recipient))]
    const slack = noise(x.item.amountCents)
    return sign * (exact(x.now, 'vacancy') - exact(x.old, 'vacancy')) > slack
      && recipients.every((r) => r === 'vacancy' || sign * (exact(x.old as Trace, r) - exact(x.now, r)) >= -slack)
  },
  // #1615: Ein Zähler wird nach Fläche oder Einheiten geteilt, und einem beteiligten Zimmer fehlt die Fläche.
  1615: (x, v) => bareRooms(v.snapshot, x.item, true).length > 0,
  // #1476: eine als vom Mieter erledigt markierte Position, und die Wohnung eines Mieters mit dieser Arbeit ist an einem seiner Tage im
  // Zeitraum nicht vermietet. Die Arbeit verschiebt nur zwischen ihm und dem Vermieter: Jeder andere Mieter bleibt bis auf den Rest-Cent.
  1476: (x, v) => {
    const doing = new Set(v.snapshot.tenancies.filter((t) => worksWhileAway(v.snapshot, x.item, t)).map((t) => t.id))
    const of = (y: Trace | undefined, id: string): number => y?.lines.find((l) => l.recipient === id)?.cents ?? 0
    return doing.size > 0 && x.old !== undefined && v.snapshot.tenancies.every((t) => doing.has(t.id) || Math.abs(of(x.now, t.id) - of(x.old, t.id)) <= 1)
  },
}
// Trägt ein Mieter oder der Vermieter an einer Position nichts mehr (oder neu etwas), fehlt ihre Zeile, und die übrigen rücken auf. Gedeckt ist
// das nur, wenn jede Zeile einer nicht geänderten Position dieselbe ist wie in 0.29.0, in derselben Reihenfolge, und die
// geänderten zur Lage gehören und die Cent der Rohwerte nennen (`distributionChange`, hier für die ganze Abrechnung).
function rowsMoved(issue: number, stock: CompareStock, c: DifferenceContext): boolean {
  const list = /^(.*\.(?:statements\[\d+\]|landlord)\.rows)(?:\.length$|\[\d+\](?:\.|$))/.exec(c.inner)?.[1]
  const v = list === undefined ? null : verifiedAt(stock, c)
  if (list === undefined || !v?.right || !distributionChange(issue, stock, { ...c, inner: '.landlord.totalCents' }) || ![...v.changed.values()].every((x) => issuesOf(x, v).includes(issue))) return false
  const [before, after] = [records(at(c.old, list)), records(at(c.now, list))]
  const kept = (rows: readonly Loose[]): Loose[] => rows.filter((r) => !v.changed.has(String(r.costItemId)))
  return before.length !== after.length && differencesOf(kept(before), kept(after), { limit: 1 }).length === 0
}
function worksWhileAway(snapshot: Snapshot, item: SnapshotCostItem, t: SnapshotTenancy): boolean {
  const unit = snapshot.units.find((u) => u.id === t.unitId)
  return item.doneByCaretaker === true && unit !== undefined && (t.caretakerTasks ?? []).some((k) => k.task === item.category)
    && eachDay(snapshot.period.from, snapshot.period.to).some((d) => t.start <= d && (t.end === null || d <= t.end) && usageOn(unit, d) !== 'vermietet')
}
// Hinter einem Hauptzähler (#1429, #1448, #1469 bis #1475, #1483, #1539): welche Lage eine geänderte Position nach Verbrauch hat, an den Tagen ohne
// Messwert, die der unabhängige Rechner zählt. **Die Höhe bestätigt er** (`right`), beim Mieter wie beim Eigenanteil. Bewegen sich
// Beträge der Mieter um mehr als den Rest-Cent, dann nur wegen eines Boilers hinter dem Kaltwasserzähler (#1473) oder einer Lücke auf
// der Seite des Vermieters (#1471, nur im Warmwasser #1474) oder bei einem anderen Mieter (#1539).
const METER_ISSUES = [1429, 1448, 1469, 1471, 1473, 1474, 1475, 1483, 1495, 1539, 1545, 1580]
// Beide Lagen zweier Hauptzähler, die zugleich laufen; bei #1580 misst daneben ein dritter.
const sharedMains = (issue: number): boolean => issue === 1545 || issue === 1580
// Je Abweichung einmal gefragt, je Position nur einmal gerechnet.
const gapsCache = new WeakMap<Verified, Map<SnapshotCostItem, ReadonlyMap<string, MeterGapDays> | null>>()
const gapsOf = (v: Verified, item: SnapshotCostItem): ReadonlyMap<string, MeterGapDays> | null => {
  const known = gapsCache.get(v) ?? new Map<SnapshotCostItem, ReadonlyMap<string, MeterGapDays> | null>()
  gapsCache.set(v, known)
  if (!known.has(item)) known.set(item, countGaps(v, item))
  return known.get(item) ?? null
}
const countGaps = (v: Verified, item: SnapshotCostItem): ReadonlyMap<string, MeterGapDays> | null => {
  const plain = asWithoutRest(item)
  // Zwei Ablesungen an einem Tag rechnet er nicht; welche Tage gemessen sind, hängt nicht an der zweiten. Ebenso einen Wechsel ohne Endstand:
  // Die Tage davor sind nicht gemessen, und das neue Gerät steht hier als eigener Zähler, der das alte ablöst.
  const seen = new Set<string>()
  const readings = v.snapshot.readings.filter((r) => { const key = `${r.meterId} ${r.date}`; const fresh = !seen.has(key); seen.add(key); return fresh })
  const openSwaps = readings.filter((r) => r.replacement && r.oldEndValue == null)
  if (openSwaps.length > 0) {
    const idOn = (meterId: string, date: string): string => { const n = openSwaps.filter((r) => r.meterId === meterId && r.date <= date).length; return n === 0 ? meterId : `${meterId}~${n}` }
    const split: Snapshot = {
      ...v.snapshot, readings: readings.map((r) => ({ ...r, meterId: idOn(r.meterId, r.date), ...(openSwaps.includes(r) ? { replacement: false } : {}) })),
      meters: v.snapshot.meters.flatMap((m) => [m, ...openSwaps.filter((r) => r.meterId === m.id).map((_, i) => ({ ...m, id: `${m.id}~${i + 1}` }))]),
    }
    const counted = item.key === 'meter' && supports(split, plain) ? dayByDay(split, plain) : null
    return counted?.kind === 'shares' ? counted.gaps ?? null : null
  }
  const snapshot = readings.length === v.snapshot.readings.length ? v.snapshot : { ...v.snapshot, readings }
  const own = item.key === 'meter' && supports(snapshot, plain) ? dayByDay(snapshot, plain) : null
  return own?.kind === 'shares' ? own.gaps ?? null : null
}
// Fehlen einem Hauptzähler Tage am Rand des Zeitraums (#1483)?
const mainShortOf = (v: Verified, type: unknown): boolean => v.snapshot.meters.filter((m) => !m.unitId && m.scope !== 'common' && m.type === type).map((m) => v.snapshot.readings.filter((r) => r.meterId === m.id).map((r) => r.date).sort())
  .some((dates) => (dates[0] ?? v.snapshot.period.to) >= v.snapshot.period.from || (dates.at(-1) ?? v.snapshot.period.from) < v.snapshot.period.to)
const meterIssue = (x: { item: SnapshotCostItem; old: Trace | undefined; now: Trace }, v: Verified): number | null => {
  const found = gapsOf(v, x.item)
  if (found === null) return null
  // Rest im Verhältnis der Zähler, und in einer nach Personen geteilten Wohnung hat kein Zimmer einen Mieter mit Personen (#1475).
  const { rooms, tenancies, period } = v.snapshot
  const days = eachDay(period.from, period.to)
  if (rooms && x.item.meterRest?.key === 'meter' && x.item.roomSplit === 'persons' && [...rooms.flatOf.values()].some((flat) => !tenancies.some((t) => rooms.flatOf.get(t.unitId)?.id === flat.id && days.some((d) => personsOn(t, d) > 0)))) return 1475
  // Derselbe Rest, und in einem Zimmer, das zeitweise außerhalb liegt, überschneiden sich zwei Mietverhältnisse (#1495).
  const doubled = (u: SnapshotUnit): boolean => days.some((d) => usageOn(u, d) === 'ausgenommen') && days.some((d) => tenancies.filter((t) => t.unitId === u.id && t.start <= d && (!t.end || d <= t.end)).length > 1)
  if (rooms && x.item.meterRest?.key === 'meter' && v.snapshot.units.some((u) => rooms.flatOf.has(u.id) && doubled(u))) return 1495
  const gaps = [...found.values()]
  const of = (t: Trace | undefined, id: string): number => t?.lines.find((l) => l.recipient === id)?.cents ?? 0
  const boiler = x.item.meterType === 'kaltwasser' && v.snapshot.units.some((u) => (u.noConnection ?? []).includes('warmwasser'))
  // Nur ein Teil der Wohnungen nimmt teil, oder dem Hauptzähler fehlen Tage am Rand (#1483).
  // Ein Zähler für einen Teil des Hauses (Zwischenzähler) ist keiner.
  const mains = v.snapshot.meters.filter((m) => !m.unitId && m.scope !== 'common' && m.type === x.item.meterType).map((m) => v.snapshot.readings.filter((r) => r.meterId === m.id).map((r) => r.date).sort())
  const mainShort = mainShortOf(v, x.item.meterType)
  // Hauptzählertausch, bei dem beide einige Tage zugleich abgelesen sind (#1545), mit einem weiteren Anschluss daneben (#1580).
  if (!boiler && mains.some((mine) => mains.some((next) => mine !== next && overlapsMain(mine, next, period.from, period.to)))) return mains.filter((dates) => dates.length > 1 && (dates.at(-1) ?? '') >= period.from && (dates[0] ?? period.to) < period.to).length > 2 ? 1580 : 1545
  // Lücken nur bei Mietern, deren Wohnung einen abgelesenen Zähler hat, und die Beträge der Mieter ändern sich (#1539).
  const tenantsMoved = v.snapshot.tenancies.some((t) => Math.abs(of(x.now, t.id) - of(x.old, t.id)) > 1)
  const isMeasured = (id: string): boolean => v.snapshot.meters.some((m) => m.type === x.item.meterType && (m.unitId === id || (m.unitId !== null && m.unitId === rooms?.flatOf.get(id)?.id)) && days.some((d) => { const dates = v.snapshot.readings.filter((r) => r.meterId === m.id).map((r) => r.date).sort(); return (dates[0] ?? d) < d && d <= (dates.at(-1) ?? '') }))
  if (!boiler && tenantsMoved && mains.length > 0 && gaps.length > 0 && gaps.every((g) => g.ofOwner === 0 && !g.outside) && [...found.keys()].every(isMeasured)) return 1539
  // Nur wo die Mieter wirklich zahlten, was auf der Seite des Vermieters fehlt: Dort ist eine Lücke, und zusammen zahlen sie heute weniger (bei einer
  // Gutschrift: bekommen sie weniger). Zahlen sie dasselbe, teilt sich nur der Anteil des Vermieters anders (unten, #1448, #1469).
  const moved = sum(v.snapshot.tenancies.map((t) => of(x.now, t.id) - of(x.old, t.id)))
  // Einen Rest mit gewähltem Schlüssel tragen auch hinter einem kurzen Hauptzähler die gewählten Empfänger, wie in 0.29.0 hinter einem lückenlosen: Dort zahlen Mieter mehr.
  if (mainShort && moved * Math.sign(x.item.amountCents) > 1 && x.item.meterRest && !['meter', 'standard', 'landlord', 'selfUse'].includes(x.item.meterRest.key)) return 1483
  if (!boiler && tenantsMoved && gaps.some((g) => g.ofOwner > 0 || g.outside) && mains.length > 0 && (x.item.participantUnitIds || mainShort)) return moved * Math.sign(x.item.amountCents) <= 1 ? 1483 : null
  // Ebenso, wenn die Wohnung ohne abgelesenen Zähler vermietet ist: Der Hauptzähler ist jetzt die Basis (#116), auch ein kurzer und auch bei ausgewählten
  // Teilnehmern, und der Rest bleibt beim Vermieter.
  if (!boiler && tenantsMoved && (mainShort || (mains.length > 0 && x.item.participantUnitIds)) && gaps.length > 0 && ![...found.keys()].every(isMeasured)) return moved * Math.sign(x.item.amountCents) <= 1 ? 1483 : null
  // Ein gewählter Empfänger des Rests bekommt ihn auch bei kurzem Hauptzähler, mit und ohne Lücke bei den Wohnungen.
  if (mainShort && x.item.meterRest && !['meter', 'standard'].includes(x.item.meterRest.key)) return 1483
  if (tenantsMoved) {
    const mine = gaps.filter((g) => g.ofOwner > 0 || g.outside)
    return boiler ? 1473 : mine.length === 0 ? null : mine.every((g) => g.hotOnly) ? 1474 : 1471
  }
  if (gaps.length === 0) return boiler ? 1473 : null
  const { from } = v.snapshot.period
  if (v.snapshot.units.some((u) => (u.usageChanges ?? []).some((c) => c.from <= from) && (u.selfUsed === true) !== (usageOn(u, from) === 'eigen'))) return 1429
  return gaps.every((g) => g.ofTenant === 0) ? 1448 : 1469
}
for (const issue of METER_ISSUES) ISSUE_ITEMS[issue] = (x, v) => meterIssue(x, v) === issue

// Gemerkt je geänderter Position: Jede Abweichung einer Abrechnung fragt alle Positionen, und die Tagesrechnung dahinter ist teuer.
const issuesCache = new WeakMap<object, { v: Verified; issues: number[] }>()
function issuesOf(x: { item: SnapshotCostItem; old: Trace | undefined; now: Trace; by?: Verified }, from: Verified): number[] {
  const v = x.by ?? from
  const known = issuesCache.get(x)
  if (known?.v === v) return known.issues
  const issues = Object.keys(ISSUE_ITEMS).map(Number).filter((issue) => ISSUE_ITEMS[issue]?.(x, v))
  issuesCache.set(x, { v, issues })
  return issues
}
// Die Lage, deren Eintrag eine Summe über Positionen deckt: die erste, die vorkommt. #1368 bewegt nur den Grund beim Vermieter und
// höchstens einen Cent; kommt eine andere dazu, deckt deren Eintrag die Summe.
const sumIssue = (issues: readonly number[]): number => { const moving = issues.filter((k) => k !== 1368); return Math.min(...(moving.length > 0 ? moving : issues)) }

// ---------- Eigenanteil statt Leerstand ohne Personenzahl der eigenen Wohnung (#1424) ----------

const partCents = (row: unknown, reason: string): number => sum(records(isRecord(row) ? row.landlordParts : []).filter((p) => p.reason === reason).map((p) => num(p, 'cents')))
// Was an einer Position nach Personen vom Leerstand zum Eigenanteil gehört, Tag für Tag gezählt: der Leerstand an den Tagen, an
// denen eine selbst genutzte Wohnung ohne Personenzahl in der Basis steht (`basis: false`: der Anteil dieser Tage am Betrag, wenn
// niemand Personen trägt und die Position nicht verteilt ist). Beim Vorwegabzug für Gewerbe zählt nur der Rest und nur, wer an dem
// Tag kein Gewerbe ist. `null`, wo diese Zählung nicht gilt (Zwischenzähler, Zimmer am Rest des Hauptzählers); dort binden nur Richtung und Obergrenze.
const missesPersons = (u: Snapshot['units'][number]): boolean => u.selfPersons == null && u.kind !== 'gewerbe'
function ownVacancy(v: Verified, item: SnapshotCostItem, basis: boolean): number | null {
  const plain = asWithoutRest(item)
  if (basis && splitsRooms(v, item) && supports(v.snapshot, plain)) {
    const own = dayByDay(v.snapshot, plain)
    return own.kind === 'shares' ? own.ownRooms ?? null : null
  }
  // Rest des Hauptzählers nach Personen: Wie viel der Rest ist, zeigt dieselbe Position mit „Rest an den Vermieter“; er teilt sich wie
  // eine eigene Position nach Personen.
  if (basis && item.key === 'meter' && item.meterRest?.key === 'persons' && !item.commercialShare && supports(v.snapshot, item)) {
    const own = dayByDay(v.snapshot, { ...item, meterRest: { ...item.meterRest, key: 'landlord' } })
    const { meterRest, ...rest } = item
    return own.kind !== 'shares' ? null : ownVacancy(v, { ...rest, key: 'persons', amountCents: own.exact.get('mainMeterRest') ?? 0, ...(meterRest.unitIds ? { participantUnitIds: meterRest.unitIds } : {}) }, true)
  }
  if (item.key !== 'persons' || !supports(v.snapshot, item)) return null
  const share = item.commercialShare
  const amount = item.amountCents - (!share ? 0 : share.mode === 'amount' ? share.amountCents : Math.round((item.amountCents * share.basisPoints) / 10000))
  const only = item.participantUnitIds
  const side = v.snapshot.units.filter((u) => !only || only.includes(u.id))
  const days = eachDay(v.snapshot.period.from, v.snapshot.period.to)
  const dwelling = new Map(side.map((u) => [u.id, isDwellingIn(v.snapshot, u, days)]))
  const basisUnits = side.filter((u) => days.some((d) => usageOn(u, d) !== 'ausgenommen'))
  const emptyOn = (day: string): boolean => basisUnits.every((u) => usageOn(u, day) === 'ausgenommen')
  const onSide = (day: string): boolean => basisUnits.some((u) => kindOn(u, day) !== 'gewerbe')
  let [own, all, idle, missing] = [0, 0, 0, 0]
  for (const day of days) {
    const members = side.filter((u) => !share || kindOn(u, day) !== 'gewerbe')
    const asked = members.some((u) => missesPersons(u) && (u.kind === 'wohnung' || dwelling.get(u.id)) && usageOn(u, day) === 'eigen')
    let load = 0
    for (const u of members) {
      if (usageOn(u, day) === 'eigen') { load += Math.max(0, u.selfPersons ?? 0); continue }
      if (usageOn(u, day) !== 'vermietet') continue
      const tenants = tenanciesOn(v.snapshot, u.id, day)
      const vacant = tenants.length === 0 && dwelling.get(u.id) ? 1 : 0
      load += vacant + sum(tenants.map((t) => personsOn(t, day)))
      if (asked) own += vacant
    }
    all += load
    // Beim Vorwegabzug trägt ein Tag, an dem es wegen eines Umbaus keine Wohnung gibt, nichts (#1447); jeder andere wiegt mehr (#1591).
    if (!(load > 0) && (!share || emptyOn(day))) idle++
    else if (!(load > 0) && onSide(day)) idle += (days.length - days.filter(emptyOn).length) / days.filter((d) => !emptyOn(d) && onSide(d)).length
    if (asked) missing++
  }
  if (!basis) return (amount * missing) / days.length
  return all > 0 ? (amount * (1 - idle / days.length) * own) / all : 0
}
// Zähler einer Wohnung nach Personen auf ihre Zimmer (#1450): Dort kann der Leerstand eines Zimmers umgebucht sein und, ohne einen
// einzigen Personentag in der Wohnung, der Teil, der als „außerhalb“ steht.
const splitsRooms = (v: Verified, item: SnapshotCostItem): boolean => item.key === 'meter' && item.roomSplit === 'persons' && v.snapshot.units.some((u) => missesPersons(u) && typeof u.parentUnitId === 'string')
// Die Gründe des Vermieters an einer Position: je Grund die Cent der Rohwerte. Nur „Rest des Hauptzählers“ und „Leerstand“ stehen
// zusammen (die Abrechnung nennt den Leerstand beim Namen, die Spur führt ihn dort als Rest, #1331), und von dort ist zum
// Eigenanteil umgebucht, was `ownVacancy` zählt (auf den Cent gerundet).
function partsHold(v: Verified, row: Loose): boolean {
  const trace = v.traces.find((t) => t.costItemId === row.costItemId)
  const item = v.snapshot.costItems.find((x) => x.id === row.costItemId)
  // Eine Zeile ohne eigene Spur oder ohne Position (Brennstoff aus dem Tank) verteilt kein Personenschlüssel.
  if (trace === undefined || item === undefined) return true
  // Nicht umlagefähig oder nicht verteilt: ein einziger Grund. Den privaten Teil dazu nennt `selfWithoutBasisCents` (`ownVacancyChange`).
  if (records(row.landlordParts).some((p) => p.reason === 'notAllocable' || p.reason === 'noBasis')) return records(row.landlordParts).length === 1
  const together = ['mainMeterRest', 'vacancy', ...(splitsRooms(v, item) ? ['outsideUnit'] : [])]
  const tenants = new Set(v.snapshot.tenancies.map((t) => t.id))
  const parts = new Map(records(row.landlordParts).map((p) => [String(p.reason), num(p, 'cents')]))
  const lines = new Map(trace.lines.filter((l) => !tenants.has(l.recipient)).map((l) => [l.recipient, l.cents]))
  const reasons = [...new Set([...parts.keys(), ...lines.keys()])].filter((reason) => !together.includes(reason) && reason !== 'selfUse')
  const both = (m: Map<string, number>): number => sum(together.map((reason) => m.get(reason) ?? 0))
  const moved = (parts.get('selfUse') ?? 0) - (lines.get('selfUse') ?? 0)
  if (!reasons.every((reason) => (parts.get(reason) ?? 0) === (lines.get(reason) ?? 0)) || both(parts) + moved !== both(lines)) return false
  const wanted = ownVacancy(v, item, true)
  if (wanted !== null) return Math.abs(moved - wanted) <= 1 + noise(item.amountCents)
  return moved === 0 || (v.snapshot.units.some(missesPersons) && (item.key === 'persons' || restKey(item) === 'persons' || splitsRooms(v, item)) && moved * item.amountCents > 0 && Math.abs(moved) <= Math.abs(both(lines)))
}

// ---------- Geht die Abrechnung in sich auf? (statementHolds.ts) ----------

// Im Rumpf nach einem Tausch, mit zwei Heizungen oder ohne Leistungszeitraum (#1571 bis #1577) rechnen weder `suggestionOf` noch
// die Grenzen in statementHolds.ts den Vorschlag genau. Dort gilt das Maß jener Einträge: 0.29.0 an einem berichtigten Bestand, für
// Betrag, Teil der Heizung und wie gerechnet wurde zugleich.
const SUGGESTION_FAULT = /^(?:Der|Ein) Vorschlag|^Der Teil für die Heizung/
function suggestionByRun(stock: CompareStock, c: Pick<DifferenceContext, 'at' | 'now' | 'all' | 'snapshot'> & { asOf?: string }, st: Loose, index: number): boolean {
  const base = `.statements[${index}].`
  const exact = [chainYear, pairedSwap, (d: Difference, s: CompareStock, x: DifferenceContext) => otherLine(1571, d, s, x), (d: Difference, s: CompareStock, x: DifferenceContext) => otherLine(1572, d, s, x), lastYearDropped, settledChanged, noFuelBilled, halfExceeds]
  return at(st, '.suggestedMonthlyCents') !== undefined && exact.some((holds) => (['suggestedMonthlyCents', 'suggestedHeatingMonthlyCents', 'suggestionScaling'] as const).every((field) => {
    const key = `abrechnung/${c.at.slice(c.at.indexOf('/') + 1).replace(/\.json$/, '')}`
    // Der Export nennt nur den Betrag; das Übrige steht in seiner Abrechnung.
    const now = field in st ? st[field] : at(c.all.now[key], `${base}${field}`)
    return holds({ path: `${key}${base}${field}`, old: undefined, now }, stock, { ...c, at: key, inner: `${base}${field}`, old: c.all.old[key], now: c.all.now[key], asOf: c.asOf ?? COMPARE_TODAY })
  }))
}

function annualFactorsAt(stock: CompareStock, c: Pick<DifferenceContext, 'at' | 'snapshot'>): ReadonlyMap<string, number> | undefined {
  const s = snapshotAt(stock, c, c.at.slice(c.at.indexOf('/') + 1).replace(/\.json$/, ''))
  if (s === null) return undefined
  const basis = annualFactors(s.period, s.costItems, s.previousCostItems ? { period: s.previousPeriod, items: s.previousCostItems } : null, () => valueAt(hkvDegreeDays, s.period.from))
  return basis.ok ? basis.factors : undefined
}

// Was an der Abrechnung von heute nicht aufgeht, je Mietverhältnis (`null`: es geht auf). `c` steht an einer Ausgabe `abrechnung/…`
// oder `export/…`. Gemerkt je Ausgabe: Eine Gegenprobe mit einem falschen Wert ist eine andere Ausgabe.
const faultsCache = new WeakMap<object, Map<string, string | null>>()
export function statementFaults(stock: CompareStock, c: Pick<DifferenceContext, 'at' | 'now' | 'all' | 'snapshot'> & { asOf?: string }): ReadonlyMap<string, string | null> {
  const known = isRecord(c.now) ? faultsCache.get(c.now) : undefined
  if (known !== undefined) return known
  const settlement = c.at.startsWith('export/') ? at(c.now, '.json') : c.now
  const period = at(settlement, '.period')
  const full = c.at.startsWith('export/') ? c.all.now[`abrechnung/${c.at.slice('export/'.length)}`] : settlement
  const noSuggestion = records(at(full, '.notices')).some((n) => n.code === 'prepayment.no-suggestion')
  const [tenancies, units, items] = c.snapshot === undefined
    ? [listOf(stock, 'tenancies'), listOf(stock, 'units'), listOf(stock, 'costItems')]
    : [records(c.snapshot.tenancies), records(c.snapshot.units), records(c.snapshot.costItems)]
  const factors = at(period, '.short') === true ? annualFactorsAt(stock, c) : undefined
  const faults = new Map<string, string | null>(records(at(settlement, '.statements')).map((st, i) => {
    const tenancy = tenancies.find((t) => t.id === st.tenancyId)
    const place = {
      period: { from: String(at(period, '.from')), to: String(at(period, '.to')), short: at(period, '.short') === true },
      tenancy, unit: units.find((u) => u.id === tenancy?.unitId), noSuggestion, factors, keyOf: (id: string) => items.find((x) => x.id === id)?.key,
    }
    const fault = statementFault(st, { ...place, suggestionHolds: suggestionRecomputed(stock, full, st, settlement !== full) })
    return [String(st.tenancyId), fault !== null && SUGGESTION_FAULT.test(fault) && suggestionByRun(stock, c, st, i) ? null : fault]
  }))
  if (isRecord(c.now)) faultsCache.set(c.now, faults)
  return faults
}
// **Kein Eintrag deckt eine Abrechnung, die in sich nicht aufgeht**, gleich welcher (`judge`): Steht die Abweichung an der
// Abrechnung eines Mieters, muss diese aufgehen, auch und gerade eine, die es in 0.29.0 nicht gab. Wo der Bestand krumme Daten hat,
// vergleicht der Eintrag jede Zahl mit der Rechnung am richtigen Bestand (`reference`); hier gibt es dann nichts zu prüfen.
export function statementHoldsAt(stock: CompareStock, c: DifferenceContext): boolean {
  if (c.at.startsWith('probelauf/')) return dryRunSide(c.now, c.all.now[`abrechnung/${c.at.slice(c.at.indexOf('/') + 1)}`])
  if (c.at.startsWith('steuer/')) return surplusHolds(c.now) && shareHolds(stock, c)
  const m = /^((?:\.json)?\.statements\[\d+\])/.exec(c.inner)
  if (!m || c.reference !== undefined || !/^(abrechnung|export)\//.test(c.at)) return true
  const st = at(c.now, m[1] ?? '')
  return !isRecord(st) || (statementFaults(stock, c).get(String(st.tenancyId)) ?? null) === null
}
// Der Probelauf nennt genau die Salden der Abrechnung desselben Zeitraums, und die Forderungen sind ihre Summe. Ohne diese Abrechnung sagt die Probe nichts.
function dryRunSide(dry: unknown, full: unknown): boolean {
  const [tenants, statements] = [records(at(dry, '.tenants')), records(at(full, '.statements'))]
  if (!isRecord(full) || !Array.isArray(full.statements) || !Array.isArray(at(dry, '.tenants'))) return true
  return tenants.every((t) => { const st = statements.find((x) => x.tenancyId === t.tenancyId); return st !== undefined && Object.is(st.balanceCents, t.balanceCents) })
    && num(dry, 'claimsCents') === sum(tenants.map((t) => Math.max(0, -num(t, 'balanceCents'))))
}
// Jeder Überschuss der Anlage V ist die Einnahme daneben ohne das Abziehbare.
const surplusHolds = (sheet: unknown): boolean => ([['surplusSollCents', '.income.sollCents'], ['surplusPaidCents', '.income.paidCents'], ['surplusReceivedCents', '.income.received.totalCents']] as const)
  .every(([field, income]) => { const [left, whole] = [at(sheet, `.${field}`), at(sheet, income)]; return typeof left !== 'number' || typeof whole !== 'number' || left === whole - num(at(sheet, '.expenses'), 'deductibleCents') })
// Beim Vermieter: Die Summe ist die seiner Zeilen.
const landlordAddsUp = (side: unknown): boolean => sum(records(at(side, '.landlord.rows')).map((r) => num(r, 'shareCents'))) === num(at(side, '.landlord'), 'totalCents')

// Was an einer Abrechnung abweichen darf, wenn sich die Verteilung einzelner Positionen geändert hat: die Zeilen dieser
// Positionen und die Summen darüber. Verlangt wird: Jede geänderte Position liegt in einer der Lagen oben, der
// unabhängige Rechner bestätigt ihre Verteilung von heute, und die Summe jedes Mieters ist die seiner Zeilen. Der Eintrag
// zu `issue` deckt die Zeilen der Positionen seiner Lage; eine Summe deckt der Eintrag der ersten Lage, die vorkommt.
function distributionChange(issue: number, stock: CompareStock, c: DifferenceContext, limit: (v: Verified) => boolean = () => true): boolean {
  const v = verifiedAt(stock, c)
  if (v === null || v.changed.size === 0 || !v.right || !limit(v)) return false
  const issues = [...v.changed.values()].map((x) => issuesOf(x, v))
  if (issues.some((list) => list.length === 0)) return false
  const own = itemOfDifference(c)
  const changed = own === null ? undefined : v.changed.get(own)
  if (own !== null ? changed === undefined || !issuesOf(changed, v).includes(issue) : sumIssue(issues.flat()) !== issue) return false
  // Abrechnung und Export nennen je Mieter genau die Cent der Rohwerte, und seine Summe ist die seiner Zeilen.
  const settlement = c.at.startsWith('export/') ? at(c.now, '.json') : c.at.startsWith('abrechnung/') ? c.now : null
  // Die Summen beim Vermieter sind die ihrer Gründe.
  const sumsHold = (['selfUse', 'vacancy'] as const).every((reason) => {
    const said = at(settlement, reason === 'selfUse' ? '.selfUsedShareCents' : '.vacancyShareCents')
    return !c.at.startsWith('abrechnung/') || typeof said !== 'number' || said === sum(records(at(settlement, '.landlord.rows')).map((r) => partCents(r, reason)))
  })
  // Dazu geht jede Abrechnung in sich auf: Saldo, § 35a, Umsatzsteuer und Vorschlag folgen aus ihren Zeilen (`statementFault`).
  // Die Rohwerte: Lohnanteile zusammen der der Position, jeder bis auf die Rundung sein genauer Wert, und nur Mieter sind Mieter.
  if (settlement === null) {
    const tenants = new Set(v.snapshot.tenancies.map((t) => t.id))
    return [...v.changed.values()].every((x) => {
      const [trace, lines] = [x.now as unknown as Loose, records(x.now.lines)]
      // Bei „nicht vereinbart“ (#1547) sammelt der Vermieter den Rest-Cent aller übrigen Zeilen. Ist die ganze Position Lohn, sind es ihre Cent, sonst höchstens einer je Zeile.
      const agreed = issuesOf(x, v).includes(1547)
      const allLabor = num(trace, 'laborCents') === x.item.amountCents
      // Überschneiden sich zwei Mietverhältnisse, ist der Leerstand negativ und sein Lohn 0; die Lohnanteile gehen dann schon in 0.29.0 nicht auf. Sie sind dieselben geblieben.
      const labor = (t: unknown): string => JSON.stringify(records(at(t, '.lines')).map((l) => [l.recipient, l.laborCents, l.laborExact]))
      if (agreed && lines.some((l) => num(l, 'exact') < 0 !== num(trace, 'amountCents') < 0 && num(l, 'exact') !== 0) && labor(x.old) === labor(x.now)) return true
      return sum(lines.map((l) => num(l, 'laborCents'))) === num(trace, 'laborCents') && lines.every((l) => (agreed && allLabor ? num(l, 'laborCents') === num(l, 'cents') : Math.abs(num(l, 'laborCents') - num(l, 'laborExact')) <= 1 + noise(x.item.amountCents)) && l.landlord === !tenants.has(String(l.recipient)))
    })
  }
  if ([...statementFaults(stock, c).values()].some((fault) => fault !== null)) return false
  if (!sumsHold || !landlordAddsUp(settlement)) return false
  // Die Vorauszahlungen eines Mieters hängen nicht an der Verteilung, und jede Zeile einer geänderten Position nennt ihren Betrag.
  const before = records(at(c.at.startsWith('export/') ? at(c.old, '.json') : c.old, '.statements'))
  if (!records(at(settlement, '.statements')).every((st) => { const was = before.find((x) => x.tenancyId === st.tenancyId); return was === undefined || JSON.stringify(at(was, '.charge.prepayment')) === JSON.stringify(at(st, '.charge.prepayment')) })) return false
  const amountHolds = (r: Loose): boolean => { const x = v.changed.get(String(r.costItemId)); return x === undefined || num(r, 'totalCents') === x.item.amountCents }
  if (![...records(at(settlement, '.statements')).flatMap((st) => records(st.rows)), ...records(at(settlement, '.landlord.rows'))].every(amountHolds)) return false
  return records(at(settlement, '.statements')).every((st) =>
    records(st.rows).every((r) => {
      const line = v.changed.get(String(r.costItemId))?.now.lines.find((l) => l.recipient === st.tenancyId)
      return !v.changed.has(String(r.costItemId)) || (num(r, 'shareCents') === (line?.cents ?? 0) && num(r, 'labor35aCents') === num(line, 'laborCents'))
    }))
    // Und beim Vermieter je Grund die Cent der Rohwerte; nur „Rest des Hauptzählers“ und „Leerstand“ stehen zusammen
    // (die Abrechnung nennt den Leerstand beim Namen, die Spur führt ihn dort als Rest, #1331).
    && records(at(settlement, '.landlord.rows')).every((r) => {
      // Der Export nennt beim Vermieter nur die Summe der Position, keine Gründe.
      return !v.changed.has(String(r.costItemId)) || !Array.isArray(r.landlordParts) || partsHold(v, r)
    })
}
// Der Hinweis auf die Kürzung nach § 12 HeizkostenV nennt jeden Mieter mit einem Anteil an der Position und seinen
// Kürzungsbetrag. Kam der Anteil jedes Genannten allein aus Tagen vor seinem Einzug (#1362), tragen sie heute 0 Cent, und der
// Hinweis entfällt zu Recht. Gedeckt nur an einer Position dieser Lage, und nur wenn **jeder** Mieter, den der Hinweis von
// 0.29.0 nannte, dort damals einen Betrag trug und heute 0 Cent: Trägt einer noch etwas, fehlt der Hinweis zu Unrecht.
const GONE_CUT_NOTICE = /^\.notices\{-heating\.not-by-consumption@costItem:([^}]+)\}$/
function cutNoticeGone(d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  const id = GONE_CUT_NOTICE.exec(c.inner)?.[1] ?? ''
  const v = verifiedAt(stock, c)
  const x = v?.changed.get(id)
  if (!v || !v.right || !x || x.old === undefined || !issuesOf(x, v).includes(1362) || d.now !== undefined || !isRecord(d.old) || typeof d.old.text !== 'string') return false
  const text = d.old.text
  const centsOf = (t: Trace, tenancyId: unknown): number => sum(t.lines.filter((l) => l.recipient === tenancyId).map((l) => l.cents))
  const named = records(at(c.old, '.statements')).filter((st) => text.includes(`${String(st.tenantName)} (${String(st.unitName)}) `))
  return named.length > 0 && named.every((st) => centsOf(x.old as Trace, st.tenancyId) > 0 && centsOf(x.now, st.tenancyId) === 0)
}
// Was mit dem letzten solchen Hinweis geht: Die beiden Rechtswerte, die er nennt (Rahmen von 50 bis 70 %, Kürzung um 15 %), stehen
// nicht mehr da. Gedeckt nur, wenn jeder dieser Hinweise zu Recht entfiel und kein Hinweis von heute den Wert noch nennt.
const GONE_CUT_LAW = /^\.legalBasis\.values\{-hkv\.(consumption-share|cut\.not-by-consumption)\}$/
function cutLawGone(d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  const names = GONE_CUT_LAW.exec(c.inner)?.[1] === 'consumption-share' ? /\b50\b[^.]{0,20}\b70 %/ : /\b15 %/
  const before = records(at(c.old, '.notices')).filter((n) => n.code === 'heating.not-by-consumption')
  const after = records(at(c.now, '.notices'))
  return d.now === undefined && before.length > 0 && !after.some((n) => n.code === 'heating.not-by-consumption' || names.test(String(n.text)))
    && before.every((n) => cutNoticeGone({ path: '', old: n, now: undefined }, stock, { ...c, inner: `.notices{-heating.not-by-consumption@costItem:${String(at(n, '.subject.id'))}}` }))
}
// Wie der Vorschlag hochgerechnet ist: Trägt ein Mieter heute an keiner Position mehr etwas, gibt es nichts hochzurechnen
// („none“). Gedeckt nur, wenn jede Zeile, die in 0.29.0 einen Betrag trug, zu einer Position der Lage gehört.
const SCALING = /^(\.statements\[\d+\])\.suggestionScaling$/
function nothingToScale(d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  const inner = SCALING.exec(c.inner)?.[1] ?? ''
  const [before, after] = [at(c.old, inner), at(c.now, inner)]
  const v = verifiedAt(stock, c)
  if (v === null || !v.right || d.now !== 'none' || !isRecord(before) || !isRecord(after) || before.tenancyId !== after.tenancyId) return false
  const paid = records(before.rows).filter((r) => num(r, 'shareCents') !== 0)
  return paid.length > 0 && records(after.rows).every((r) => r.shareCents === 0)
    && paid.every((r) => { const x = v.changed.get(String(r.costItemId)); return x !== undefined && issuesOf(x, v).includes(1362) })
}
// Zwei Hinweise am Mietverhältnis folgen aus #1362. „Heizvorauszahlung unverändert“ entfällt für eine Stufe außerhalb der Mietzeit:
// Heute steht er genau so oft da wie Stufen der Vorauszahlung in Monaten der Mietzeit, 0.29.0 zählte jede im Zeitraum. Und „Personenzahl
// fehlt“ kommt dazu, wo jemand an keinem Tag der Mietzeit eine Person hat, 0.29.0 aber Tage davor zählte.
const TENANCY_NOTICE = /^\.notices\{(-prepayment\.heating-share-unchanged|\+basis\.tenancy-no-persons)@tenancy:([^}#]+)(#\d+)?\}$/
function tenancyNoticeHolds(stock: CompareStock, c: DifferenceContext): boolean {
  const [, code, , ] = TENANCY_NOTICE.exec(c.inner) ?? []
  const id = TENANCY_NOTICE.exec(c.inner)?.[2]
  const period = at(c.now, '.period')
  const [from, to] = [String(at(period, '.from')), String(at(period, '.to'))]
  const t = (c.snapshot === undefined ? listOf(stock, 'tenancies') : records(c.snapshot.tenancies)).find((x) => x.id === id)
  if (t === undefined) return false
  if (code === '+basis.tenancy-no-persons') {
    const before = records(at(c.old, '.statements')).find((st) => st.tenancyId === id)
    return num(before, 'personDays') > 0 && personDaysBetween(t, from, to) === 0
  }
  const count = (side: unknown): number => records(at(side, '.notices')).filter((n) => n.code === 'prepayment.heating-share-unchanged' && at(n, '.subject.id') === id).length
  const heating = records(t.heatingPrepayments).map((h) => String(h.from)).sort()
  const steps = records(t.prepayments).map((p) => String(p.from)).filter((m) => heating[0] !== undefined && m > heating[0] && !heating.includes(m) && m >= from.slice(0, 7) && m <= to.slice(0, 7))
  const rented = steps.filter((m) => m >= String(t.start).slice(0, 7) && (typeof t.end !== 'string' || t.end === '' || m <= t.end.slice(0, 7)))
  return count(c.old) === steps.length && count(c.now) === rented.length && rented.length < steps.length
}

// Anlage V, Vermietung an Angehörige (#1362): Zu Wohnzwecken heißt, dass im Jahr an einem Tag der Mietzeit jemand dort wohnt. Zählte
// 0.29.0 nur Personen aus der Zeit vor dem Einzug, gilt es heute nicht mehr. Das Kennzeichen jeder Zeile stimmt Tag für Tag, sonst
// ändert sich an den Zeilen nichts, und die Summen der Angehörigen sind die der gekennzeichneten Zeilen. Das Soll nennen die Zeilen
// nicht; gedeckt ist es nur, wo niemand gekennzeichnet bleibt.
const RELATIVE_PATH = String.raw`^steuer/[^/]+/\d{4}\.(costModels\.relativeTenancies|income\.received\.(byTenancy\[\d+\]\.relative|relatives\.\w+Cents))$`
function relativesHold(stock: CompareStock, c: DifferenceContext): boolean {
  const [before, after] = [records(at(c.old, '.income.received.byTenancy')), records(at(c.now, '.income.received.byTenancy'))]
  const [relatives, was] = [at(c.now, '.income.received.relatives'), at(c.old, '.income.received.relatives')]
  if (before.length !== after.length || !isRecord(relatives)) return false
  const year = yearOf(c)
  const right = after.every((row, i) => {
    const t = tenancyOf(stock, row.tenancyId)
    return t !== undefined && row.relative === (t.relative === true && personDaysBetween(t, `${year}-01-01`, `${year}-12-31`) > 0)
      && JSON.stringify({ ...row, relative: null }) === JSON.stringify({ ...before[i], relative: null })
  })
  const marked = after.filter((row) => row.relative === true)
  return right && (num(at(c.now, '.costModels'), 'relativeTenancies') === marked.length)
    && Object.keys(relatives).every((f) => (/^soll/.test(f) ? (marked.length === 0 ? relatives[f] === 0 : Object.is(relatives[f], at(was, `.${f}`))) : num(relatives, f) === sum(marked.map((row) => num(row, f)))))
}
const DISTRIBUTION_PATH = (extra: string): RegExp => new RegExp(`^(abrechnung|export|rohwerte)/[^/]+/(anlage:[^/]+/)?[^/.]+(\\.json)?(\\[\\d+\\]\\.lines(\\.length|\\[\\d+\\](\\.(exact|cents|laborExact|laborCents|recipient|landlord))?)|\\.(statements\\[\\d+\\]|landlord)\\.rows\\[\\d+\\]\\..+|\\.statements\\[\\d+\\]\\.(totalShareCents|total35aCents|balanceCents|suggestedMonthlyCents|charge\\..+${extra})|\\.landlord\\.(totalCents|parts\\[\\d+\\]\\..+)|\\.(selfUsedShareCents|vacancyShareCents)|\\.notices\\{\\+item\\.no-basis@costItem:[^}]+\\})$`)

// Die Kürzung um 15 % (§ 12 Abs. 1 HeizkostenV) steht im Hinweis je Mieter mit Betrag. Er entfällt, wenn jeder dort Genannte an der
// anders verteilten Position heute so wenig trägt, dass die Kürzung keinen Cent mehr ergibt.
function reductionGone(issue: number, d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  const v = verifiedAt(stock, c)
  const id = /^\.notices\{-heating\.not-by-consumption@costItem:([^}]+)\}$/.exec(c.inner)?.[1]
  const x = v?.changed.get(id ?? '')
  if (!v?.right || !x || d.now !== undefined || !isRecord(d.old) || !issuesOf(x, v).includes(issue)) return false
  const named = /, hier: (.*?)\. Verteilen Sie/.exec(String(d.old.text))?.[1] ?? ''
  const cut = (y: Trace | undefined, tenancyId: string): number => Math.round((y?.lines.find((l) => l.recipient === tenancyId)?.cents ?? 0) * 0.15)
  const lost = v.snapshot.tenancies.filter((t) => cut(x.old, t.id) > 0 && cut(x.now, t.id) === 0 && named.includes(`${t.tenantName} (`))
  return lost.length > 0 && lost.length === [...named.matchAll(/ \(/g)].length
}

// Dazu, was am Personenschlüssel und am Vorwegabzug sonst noch folgt: Zeilen des Vermieters, Probelauf, Anlage V; `extra`: die Hinweise.
const PERSON_PATH = (extra: string): RegExp => new RegExp(`${DISTRIBUTION_PATH('').source.slice(0, -1)}|^(abrechnung|export)/[^/]+/(anlage:[^/]+/)?[^/.]+(\\.json)?\\.landlord\\.rows(\\.length|\\[\\d+\\])$|^abrechnung/[^/]+/(anlage:[^/]+/)?[^/.]+\\.(${extra})$|^probelauf/[^/]+/[^/.]+\\.(claimsCents|tenants\\[\\d+\\]\\.balanceCents)$|^steuer/[^/]+/\\d{4}\\.(cheapRent\\.units\\[\\d+\\]\\.(gratuitousCents|paidFactor|tenancies\\[\\d+\\]\\.(chargesCents|entgeltCents|quotePercent|verdict))|expenses\\.((items|groups)\\[\\d+\\]\\.(categories\\[\\d+\\]\\.)?)?(deductibleCents|gratuitousCents|privateCents)|expenses\\.items\\[\\d+\\]\\.(steps(\\.length|\\[\\d+\\](\\.(label|term))?)|deductiblePercent|settlementPrivateCents)|selfUsedShareCents|surplus(Paid|Received|Soll)Cents)$`)

// ---------- Eigene Heizkostenabrechnung: Mietverhältnis neben der Nutzung der Wohnung (#1425) ----------

const modules029 = (await loadKernelBundle('kern029')).modules
const settle029 = modules029.calc as { computeSettlement: (snapshot: Snapshot, options?: { onAllocation?: (t: AllocationTrace) => void }) => ComputedSettlement }

const outflowYearOf = (x: Loose): number => Number(String(x.paidOn ?? x.taxYear ?? x.period).slice(0, 4))
// Die Anlage V aus 0.29.0 an demselben Bestand, das Jahr des Übergangs beim Objekt eingetragen (#1521). `null`, wenn das Objekt
// nicht verkauft ist, nichts verteilt oder ein Jahr trägt, das nicht vor jeder Zahlung liegt (davor wirkt es auf keine Position).
// Was erst nach dem Jahr des Übergangs bezahlt ist, trägt dort keine Verteilung: Heute zählt es ganz im Jahr der Zahlung.
const withSoldYear = (stock: CompareStock, id: string): CompareStock => {
  const sold = Number(String(listOf(stock, 'properties').find((x) => x.id === id)?.archivedOn).slice(0, 4))
  return { ...stock, properties: listOf(stock, 'properties').map((x) => (x.id === id ? { ...x, spreadRestYear: sold } : x)),
    costItems: listOf(stock, 'costItems').map((x) => { const { spreadYears, ...rest } = x; return x.propertyId === id && spreadYears != null && outflowYearOf(x) > sold ? rest : x }) } as unknown as CompareStock
}
const SOLD_SPREAD = new WeakMap<object, Map<string, unknown>>()
function soldSpread029(stock: CompareStock, c: DifferenceContext): unknown {
  const id = propertyOf(c)
  const p = listOf(stock, 'properties').find((x) => x.id === id)
  if (p?.archiveReason !== 'verkauft' || typeof p.archivedOn !== 'string') return null
  const spread = listOf(stock, 'costItems').filter((x) => x.propertyId === id && x.spreadYears != null)
  if (spread.length === 0 || (p.spreadRestYear != null && spread.some((x) => outflowYearOf(x) <= Number(p.spreadRestYear)))) return null
  const runs = SOLD_SPREAD.get(stock) ?? new Map<string, unknown>()
  SOLD_SPREAD.set(stock, runs)
  if (!runs.has(c.at)) {
    const entered = withSoldYear(stock, id)
    const report = (modules029.calc as { taxReportFor: (s: unknown, id: string, year: number, parts: undefined, o: { asOf: string }) => unknown }).taxReportFor(entered, id, Number(yearOf(c)), undefined, { asOf: c.asOf })
    runs.set(c.at, report)
  }
  return runs.get(c.at) ?? null
}

// Derselbe Bestand mit berichtigten Mietverhältnissen: jedes nur in seinem ersten vermieteten Abschnitt des Zeitraums, ohne
// einen vermieteten Tag gar nicht. `null`, wenn es an einer eigenen Heizkostenabrechnung nichts zu berichtigen gibt.
function rentedOnly(snapshot: Snapshot): Snapshot | null {
  if (!(snapshot.heatingPlants ?? []).some((p) => p.method === 'self') || !snapshot.costItems.some((x) => x.key === 'heatingSystem')) return null
  const { from, to } = snapshot.period
  let changed = false
  const tenancies = snapshot.tenancies.flatMap((t) => {
    const unit = snapshot.units.find((u) => u.id === t.unitId)
    const [start, end] = [t.start > from ? t.start : from, t.end && t.end < to ? t.end : to]
    if (unit === undefined || start > end) return [t]
    const spans = usageSpans(unit, start, end)
    if (spans.every((x) => x.usage === 'vermietet')) return [t]
    changed = true
    const rented = spans.find((x) => x.usage === 'vermietet')
    return rented === undefined ? [] : [{ ...t, start: rented.from === start ? t.start : rented.from, end: rented.to === end ? t.end : rented.to }]
  })
  return changed ? { ...snapshot, tenancies } : null
}
const correctedCache = new WeakMap<object, Map<string, { settlement: unknown; traces: Trace[] } | null>>()
// Was **0.29.0** an diesem berichtigten Bestand ausgibt: das Maß für den Kern von heute, aus einer anderen Rechnung als seiner.
function corrected029(stock: CompareStock, c: DifferenceContext): { settlement: unknown; traces: Trace[] } | null {
  const key = c.at.slice(c.at.indexOf('/') + 1)
  const known = correctedCache.get(c.all.now) ?? new Map<string, { settlement: unknown; traces: Trace[] } | null>()
  correctedCache.set(c.all.now, known)
  const cached = known.get(key)
  if (cached !== undefined) return cached
  const snapshot = snapshotAt(stock, c, key)
  const right = snapshot === null ? null : rentedOnly(snapshot)
  const traces: Trace[] = []
  const result = right === null ? null : { settlement: settle029.computeSettlement(structuredClone(right), { onAllocation: (t) => traces.push(t as unknown as Trace) }) as unknown, traces }
  known.set(key, result)
  return result
}

// Eine Abweichung ist gewollt, wenn der Kern von heute dort dasselbe ausgibt wie 0.29.0 am berichtigten Bestand. Drei Angaben
// hängen am eingetragenen Auszug und binden anders: Die Vorauszahlungen eines Mieters (Kosten minus Saldo) sind dieselben wie in
// 0.29.0 am Bestand, wie er ist, und der Vorschlag nach § 560 BGB ist sein Anteil von heute, von seinen Kostentagen auf den
// Zeitraum hochgerechnet, ein Zwölftel, auf volle Euro.
function rentedOnlyHolds(d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  const right = corrected029(stock, c)
  if (right === null) return false
  if (c.at.startsWith('rohwerte/')) return Object.is(at(right.traces, c.inner), d.now)
  const listed = /^\.(notices|legalBasis\.values)\{[+-]([^@}]+)(?:@([^:}]+):([^}]+))?\}$/.exec(c.inner)
  if (listed) {
    const has = (side: unknown): boolean => records(at(side, `.${listed[1]}`)).some((x) => (x.code ?? x.id) === listed[2]
      && (listed[3] === undefined || (isRecord(x.subject) && x.subject.kind === listed[3] && x.subject.id === listed[4])))
    return has(right.settlement) === (d.now !== undefined)
  }
  if (d.now !== undefined && sameEntry(at(right.settlement, c.inner), d.now, c.inner)) return true
  if (Object.is(at(right.settlement, c.inner), d.now)) return true
  const [before, after] = [at(c.old, parentOf(c.inner)), at(c.now, parentOf(c.inner))]
  if (c.inner.endsWith('.balanceCents')) return num(before, 'totalShareCents') - num(before, 'balanceCents') === num(after, 'totalShareCents') - num(after, 'balanceCents')
  const snapshot = snapshotAt(stock, c, c.at.slice(c.at.indexOf('/') + 1))
  const t = isRecord(after) && snapshot ? rentedOnly(snapshot)?.tenancies.find((x) => x.id === after.tenancyId) : undefined
  if (!snapshot || !t || !/^\.statements\[\d+\]\.suggest(edMonthlyCents|ionScaling)$/.test(c.inner)) return false
  const { from, to } = snapshot.period
  const days = eachDay(t.start > from ? t.start : from, t.end && t.end < to ? t.end : to).length
  return num(after, 'suggestedMonthlyCents') === Math.max(0, Math.round((num(after, 'totalShareCents') * eachDay(from, to).length) / days / 1200) * 100)
}

// ---------- Eigene Heizkostenabrechnung: überschneidende Mietverhältnisse (#1426), Zeile über 0 € (#1436) ----------

const usersCache = new WeakMap<object, Map<string, VerifiedUsers | null>>()
// Die Heizpositionen einer Abrechnung, die heute anders und nach heatingUsers.ts richtig verteilt sind.
function usersAt(stock: CompareStock, c: DifferenceContext, key: string): VerifiedUsers | null {
  const known = usersCache.get(c.all.now) ?? new Map<string, VerifiedUsers | null>()
  usersCache.set(c.all.now, known)
  const cached = known.get(key)
  if (cached !== undefined) return cached
  const traces = (side: Loose): Trace[] => { const list = side[`rohwerte/${key}`]; return Array.isArray(list) ? list as Trace[] : [] }
  const snapshot = snapshotAt(stock, c, key)
  const found = snapshot === null ? null : verifiedUsers(snapshot, traces(c.all.old), traces(c.all.now))
  known.set(key, found)
  return found
}
const partsOf = (row: unknown): Loose[] => records(isRecord(row) ? row.landlordParts : [])
// Eine Zeile des Vermieters über 0 €, deren Teile sich aufheben; in 0.29.0 fehlte sie (#1436).
const isZeroRow = (row: unknown): boolean => num(row, 'shareCents') === 0 && partsOf(row).length > 1 && sum(partsOf(row).map((p) => num(p, 'cents'))) === 0
const landlordRowsOf = (settlement: unknown): Loose[] => records(at(settlement, '.landlord.rows'))

// Geht die Abrechnung von heute in sich auf? Je Mieter ist die Summe die seiner Zeilen, und die Vorauszahlungen sind dieselben.
function sumsHold(old: unknown, now: unknown): boolean {
  const before = new Map(records(at(old, '.statements')).map((st) => [st.tenancyId, st]))
  return records(at(now, '.statements')).every((st) => {
    const was = before.get(st.tenancyId)
    return (was === undefined || num(was, 'totalShareCents') + num(was, 'balanceCents') === num(st, 'totalShareCents') + num(st, 'balanceCents'))
      && sum(records(st.rows).map((x) => num(x, 'shareCents'))) === num(st, 'totalShareCents')
  }) && sum(landlordRowsOf(now).map((x) => num(x, 'shareCents'))) === num(at(now, '.landlord'), 'totalCents')
}

// ---------- Vorschlag nach § 560, aus den Zeilen von heute nachgerechnet (#1456, #1464, #1465, #1466) ----------

// Jede Zeile auf den vollen Zeitraum hochgerechnet, zu dem sie gehört: eine Position ihrem Zeitraum, eine Heizposition einer
// Anlage mit eigener Heizperiode dieser. Das Maß sind die Tage, an denen der Mieter darin Kosten trägt, bei Heizkosten, die mit der
// Kälte anfallen, die Gradtage dieser Tage. Ein Zwölftel davon auf volle Euro. Bewusst nicht aus server/src: Hier zählt `eachDay`,
// und die Gradtage stehen als Zahlen da. `null` bei Umsatzsteuer, und im Rumpf, wo einer Zeile ihr
// Faktor aufs Jahr fehlt.
// **Offen:** In der eigenen Heizkostenabrechnung stecken Grundkosten, Verbrauch und Warmwasser in einer Zeile. Ihr Maß liegt zwischen
// Tagen und Gradtagen; dort bindet nur diese Spanne (`low` bis `high`), die Mischung prüft calc-vorschlag-heizmass.test.ts.
const DEGREES = [170, 150, 130, 80, 40, 0, 0, 0, 30, 80, 120, 160]
const degreesOf = (days: readonly string[]): number => sum(days.map((day) => {
  const m = Number(day.slice(5, 7))
  return m >= 6 && m <= 8 ? 40 / 92 : (DEGREES[m - 1] ?? 0) / new Date(Date.UTC(Number(day.slice(0, 4)), m, 0)).getUTCDate()
}))
function shortFactors(stock: CompareStock, propertyId: string, key: unknown): ReadonlyMap<string, number> | undefined {
  const parsed = parsePeriodKey(key)
  const period = parsed === null ? null : periodOfKey(rulesOf((stock.properties ?? []).find((p) => p.id === propertyId)), parsed)
  const s = period === null ? null : snapshotFor(stock, propertyId, period)
  const basis = s === null ? null : annualFactors(s.period, s.costItems, s.previousCostItems ? { period: s.previousPeriod, items: s.previousCostItems } : null, () => valueAt(hkvDegreeDays, s.period.from))
  return basis?.ok ? basis.factors : undefined
}
// `up`: das untere Ende, wenn ein genau halber Euro wie heute immer aufgerundet wird (#1614); `low` lässt auch das Abrunden von 0.29.0 zu.
type Range = { low: number; high: number; up?: number }
// Nach Personen geteilt, und in der Wohnung zählten nicht jeden Tag gleich viele Personen (#1511): Der Anteil gilt, als hätte die Personenzahl
// des letzten Tages das ganze Jahr gegolten; nur wer einen Teil des Jahres da war. `days`: seine Kostentage. Genau aus den Personentagen, die an der Zeile stehen, auch beim Vorwegabzug; wo nur ein Teil nach
// Personen geht (Zimmer, Hauptzähler), eine Spanne. `null`: gleich viele Personen oder nicht nach Personen.
function settledBefore(stock: CompareStock, statement: Loose, row: Loose, from: string, to: string, days: readonly string[]): Range | null {
  const t = listOf(stock, 'tenancies').find((x) => x.id === statement.tenancyId)
  const unit = stock.units.find((u) => u.id === t?.unitId)
  const item = (stock.costItems as readonly unknown[]).filter(isRecord).find((x) => x.id === row.costItemId)
  const last = days.at(-1)
  // Wechselt die Wohnung selbst zu Gewerbe oder zurück, bleibt es beim Vorwegabzug bei den Tagen.
  if (item?.commercialShare != null && records((unit as unknown as Loose | undefined)?.kindChanges).length > 0) return null
  if (!t || !unit || !item || last === undefined || (t.end != null && String(t.end) <= to)) return null
  if (item.key !== 'persons' && !(unit.parentUnitId && item.roomSplit === 'persons') && !JSON.stringify(item.meterRest ?? null).includes('"persons"')) return null
  const held = listOf(stock, 'tenancies').filter((x) => x.unitId === unit.id)
  const personsOf = (x: Loose, day: string): number => {
    const steps = records(x.personHistory).slice().sort((a, b) => (String(a.from) < String(b.from) ? -1 : 1))
    return Number((steps.filter((s) => String(s.from) <= day).at(-1) ?? steps[0] ?? x).persons ?? 0)
  }
  const whole = eachDay(from, to)
  if (days.length >= whole.length) return null
  // Kosten trägt ein Mietverhältnis nur im ersten vermieteten Abschnitt; eine spätere vermietete Zeit zählt wie Leerstand (verteilung.md, „Nutzungswechsel“).
  const lets = usageSpans(unit, from, to).filter((x) => x.usage === 'vermietet')
  const carries = (x: Loose, day: string): boolean => {
    const first = lets.find((r) => String(x.start) <= r.to && (x.end == null || String(x.end) >= r.from))
    return first !== undefined && first.from <= day && day <= first.to && String(x.start) <= day && (x.end == null || String(x.end) >= day)
  }
  const inUnit = sum(usageSpans(unit, from, to).flatMap(({ usage, from: a, to: b }) => eachDay(a, b).map((day) => {
    if (usage === 'eigen') return Number((unit as unknown as Loose).selfPersons ?? 0)
    const there = held.filter((x) => carries(x, day))
    return usage !== 'vermietet' ? 0 : there.length > 0 ? sum(there.map((x) => personsOf(x, day))) : unit.areaM2 > 0 ? 1 : 0
  })))
  const [mine, persons] = [sum(days.map((day) => personsOf(t, day))), personsOf(t, last)]
  if (!(mine > 0) || !(persons > 0)) return null
  const year = persons * whole.length
  const text = /^([\d.]+) von ([\d.]+) Personentagen(?: \([^)]*\))*(?:, für ([\d.]+) von [\d.]+ Tagen)?$/.exec(String(row.basisText ?? ''))
  const [own, total, carried] = [text?.[1], text?.[2], text?.[3]].map((x) => (x === undefined ? null : Number(x.replace(/\./g, ''))))
  if (item.key === 'persons' && own != null && total != null && unit.areaM2 > 0) {
    const exact = (whole.length / (carried ?? whole.length)) * ((persons * days.length) / own) * (total / (total - inUnit + year))
    return Math.abs(exact - 1) < 1e-9 ? null : { low: exact, high: exact }
  }
  const split = partlyByPersons(stock, item, t, persons, from, to, days.length)
  if (split !== null) return Math.abs(split - 1) < 1e-9 ? null : { low: split, high: split }
  // Je mehr Personen in den übrigen Wohnungen, desto näher an `most`; ohne sie an `alone`.
  const most = (persons * days.length) / mine
  const alone = most * (inUnit / year)
  if (Math.abs(most - 1) < 1e-9 && Math.abs(alone - 1) < 1e-9) return null
  return { low: Math.min(1, most, alone), high: Math.max(1, most, alone, whole.length / days.length) }
}
// Geht nur ein Teil der Position nach Personen (Zimmer, Rest des Hauptzählers, Zwischenzähler), sagt der unabhängige Rechner, welcher: Ohne Personen
// dieses Mieters bleibt der übrige Teil. Der wächst nach Tagen, der Teil nach Personen ist der eines Mieters, der mit der letzten Personenzahl das
// ganze Jahr da war. Das Ergebnis ist das Verhältnis zur Hochrechnung allein nach Tagen; `null`, wo er die Position nicht rechnet.
function partlyByPersons(stock: CompareStock, item: Loose, t: Loose, persons: number, from: string, to: string, days: number): number | null {
  const parsed = parsePeriodKey(from.slice(0, 7))
  const period = parsed === null ? null : periodOfKey(rulesOf((stock.properties ?? []).find((p) => p.id === item.propertyId)), parsed)
  if (period === null || period.from !== from || period.to !== to || item.serviceFrom || item.serviceTo) return null
  const base = snapshotFor(stock, String(item.propertyId), period)
  const booked = base.costItems.find((x) => x.id === item.id)
  if (!booked || !supports(base, booked)) return null
  const share = (whole: boolean, count: number | null): number | null => {
    const tenancies = base.tenancies.filter((x) => !whole || x.id === t.id || x.unitId !== t.unitId)
      .map((x) => (x.id !== t.id ? x : { ...x, ...(whole ? { start: from, end: null } : {}), ...(count === null ? {} : { persons: count, personHistory: [] }) }))
    const units = whole ? base.units.map((u) => (u.id === t.unitId ? { ...u, usageChanges: [], selfUsed: false, participates: true } : u)) : base.units
    const own = dayByDay({ ...base, tenancies, units } as Snapshot, booked)
    return own.kind === 'shares' && !own.overlap ? own.exact.get(String(t.id)) ?? 0 : null
  }
  const [now, plain, full, fullPlain] = [share(false, null), share(false, 0), share(true, persons), share(true, 0)]
  if (now === null || plain === null || full === null || fullPlain === null || !(now > 0)) return null
  const scale = eachDay(from, to).length / days
  return (plain * scale + full - fullPlain) / (now * scale)
}
type Suggestion = { cents: Range; heatingCents: Range | null; scaling: string; none: 'must' | 'may' | 'no'; issues: ReadonlySet<number> }
function suggestionOf(stock: CompareStock, settlement: unknown, statement: Loose): Suggestion | null {
  const period = at(settlement, '.period')
  const t = listOf(stock, 'tenancies').find((x) => x.id === statement.tenancyId)
  const unit = stock.units.find((u) => u.id === t?.unitId)
  if (!isRecord(period) || !t || !unit || (isRecord(statement.charge) && records(statement.charge.byRate).length > 0)) return null
  const [from, to] = [String(period.from), String(period.to)]
  const objectRules = rulesOf((stock.properties ?? []).find((p) => p.id === unit.propertyId))
  // Im Rumpf zählt jede Position des Objekts mit ihrem Faktor aufs Jahr (aus prepaymentSuggestion.ts, siehe statementHolds.ts); eine
  // Heizposition mit eigener, voller Heizperiode gilt schon für ein Jahr. Ohne Faktor `null`.
  const short = period.short === true
  const yearly = short && at(settlement, '.scope.kind') !== 'heating' ? shortFactors(stock, unit.propertyId, period.key) : undefined
  const plants = listOf(stock, 'heatingPlants')
  const [start, end] = [String(t.start), t.end == null ? '9999-12-31' : String(t.end)]
  const nothing: Range = { low: 0, high: 0 }
  if (end <= to || statement.heatingOnly === true) return { cents: nothing, heatingCents: null, scaling: '', none: 'no', issues: new Set() }
  const costDays = (a: string, b: string): readonly string[] => {
    const rented = usageSpans(unit, a, b).filter((x) => x.usage === 'vermietet').map((x) => [x.from > start ? x.from : start, x.to < end ? x.to : end] as const).find(([x, y]) => x <= y)
    return rented ? eachDay(rented[0], rented[1]) : []
  }
  const issues = new Set<number>()
  const plain = eachDay(from, to).length / costDays(from, to).length
  // `fuel:<Lieferung>:<Heizperiode>:<andere>:<Position>`: der Teil einer Rechnung, der in diese Heizperiode gehört, verteilt wie die Position.
  const carryOf = (row: Loose): { deliveryId: string; key: string; itemId: string } | null => {
    const m = /^fuel:([^:]+):(\d{4}-\d{2}):\d{4}-\d{2}:(.+)$/.exec(String(row.costItemId))
    return m ? { deliveryId: m[1] ?? '', key: m[2] ?? '', itemId: m[3] ?? '' } : null
  }
  const itemOf = (row: Loose): Loose | undefined => { const id = carryOf(row)?.itemId ?? row.costItemId; return (stock.costItems as readonly unknown[]).filter(isRecord).find((x) => x.id === id) }
  const made = (row: Loose): string[] | null => /^(?:stock|co2|gmodg):([^:]+):(\d{4}-\d{2})/.exec(String(row.costItemId))?.slice(1) ?? null
  const ownPeriod = (plant: Loose, key: unknown): { from: string; to: string; short?: boolean } | null => {
    const parsed = parsePeriodKey(key)
    return parsed === null ? null : periodOfKey(plantRules(plant as unknown as PlantRhythm, objectRules), parsed)
  }
  // Rechnet ein Nachfolger im Monat nach diesem Zeitraum getrennt ab, auch wenn der Tausch erst kurz bevorsteht, steckt auch die alte Anlage nicht in der Vorauszahlung (#1506).
  const next = new Date(Date.parse(`${to}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 7)
  const without = at(settlement, '.suggestionWithoutHeating') === true
  const heirsOf = (plant: Loose): Loose[] => { const heir = plants.find((p) => p.replacesPlantId === plant.id); return heir ? [heir, ...heirsOf(heir)] : [] }
  const goneBy = (plant: Loose): boolean => typeof plant.endsOn === 'string' && plant.endsOn <= to && heirsOf(plant).length > 0
  const leaves = (plant: Loose | undefined): boolean => without && records(plant?.separateSpans).some((x) => String(x.from) <= next && (x.until == null || String(x.until) >= next))
  if (at(settlement, '.suggestionIncludesHeating') === true) issues.add(1506)
  const rows = records(statement.rows).filter((row) => row.kind !== 'co2Refund').filter((row) => {
    const plant = plants.find((p) => p.id === (made(row)?.[0] ?? itemOf(row)?.heatingPlantId))
    if (!plant || !heirsOf(plant).some((p) => !goneBy(p) && leaves(p))) return true
    issues.add(1506)
    return false
  }).map((row) => {
    const item = itemOf(row)
    const plant = plants.find((p) => p.id === (made(row)?.[0] ?? item?.heatingPlantId))
    const own = plant?.periodStartMonth == null ? { from, to, short: false } : ownPeriod(plant, made(row)?.[1] ?? carryOf(row)?.key ?? item?.period)
    const days = own === null ? [] : costDays(own.from, own.to)
    return { row, item, plant, own, days, degrees: degreesOf(days) }
  })
  // Eine Anlage und ihre Nachfolger sind eine Heizung (#1481): dieselbe erste Anlage. `runs`: heizt an diesem Tag eine von ihnen?
  const rootOf = (plant: Loose): Loose => { const prev = plants.find((p) => p.id === plant.replacesPlantId); return prev ? rootOf(prev) : plant }
  const lineOf = (plant: Loose): Loose[] => plants.filter((p) => rootOf(p).id === rootOf(plant).id)
  const runs = (list: readonly Loose[], day: string): boolean => list.some((p) => {
    const before = plants.find((q) => q.id === p.replacesPlantId)
    return !(typeof before?.endsOn === 'string' && day <= before.endsOn) && !(typeof p.endsOn === 'string' && day > p.endsOn)
  })
  // Getrennt abgerechnet ist eine Anlage nur in der Heizperiode, die dort steht; danach zählt sie hier wieder mit.
  const apart = (p: Loose, own: { from: string; to: string }): boolean => records(at(settlement, '.separateHeating'))
    .some((x) => x.plantId === p.id && String(at(x, '.period.from')) <= own.to && String(at(x, '.period.to')) >= own.from)
  // Die Anlagen der Folge, die im Zeitraum einer Zeile abrechnen, und dessen Tage, an denen eine davon heizt.
  const scope = at(settlement, '.scope.kind') === 'heating' ? String(at(settlement, '.scope.plantId')) : null
  const servedDays = (plant: Loose, own: { from: string; to: string }): string[] => {
    // Was in diesem Zeitraum getrennt abgerechnet ist, steht hier nicht (#1506).
    const billed = lineOf(plant).filter((p) => !apart(p, own)).filter((p) => (p.periodStartMonth == null ? own.from === from && own.to === to
      : (stock.costItems as readonly unknown[]).filter(isRecord).some((x) => { const q = x.heatingPlantId === p.id ? ownPeriod(p, x.period) : null; return q?.from === own.from && q.to === own.to })))
    return eachDay(own.from, own.to).filter((day) => runs(billed, day))
  }
  // Die getrennte Heizkostenabrechnung einer Anlage, die nur an einem Teil ihrer Tage heizt, enthält kein ganzes Jahr (#1500).
  const single = at(settlement, '.scope.kind') === 'heating' ? plants.filter((p) => p.id === at(settlement, '.scope.plantId')) : []
  const partOfYear = single.length > 0 && !eachDay(from, to).every((day) => runs(single, day))
  if (partOfYear) issues.add(1500)
  const mixedLine = (plant: Loose | undefined): boolean => plant !== undefined && lineOf(plant).some((p) => p.periodStartMonth != null)
  // Endet eine Anlage mitten im Zeitraum einer Zeile, müssen für die Zeit danach Heizkosten dastehen (#1485): eine Rechnung, die so lange
  // gilt, oder Kosten des Nachfolgers, wenn er im selben Zeitraum abrechnet. `may`: Eine andere Heizung könnte sie tragen.
  const uncovered = (plant: Loose, own: { from: string; to: string }, days: readonly string[]): 'no' | 'may' | 'must' | 'old' | 'mayOld' => {
    const spanOf = (p: Loose, key: unknown): { from: string; to: string } | null => (p.periodStartMonth == null ? { from, to } : ownPeriod(p, key))
    const line = lineOf(plant)
    const all = (stock.costItems as readonly unknown[]).filter(isRecord).filter((x) => x.category === 'Heizung und Warmwasser' && num(x, 'amountCents') !== 0)
    // Auch ohne eigene Heizperiode zählt nur, was in diesem Zeitraum steht: Kosten der neuen Anlage aus dem nächsten Jahr decken hier nichts.
    const booked = all.filter((x) => {
      const p = line.find((q) => q.id === x.heatingPlantId)
      const key = parsePeriodKey(x.period)
      const span = !p || !key ? null : p.periodStartMonth == null ? periodOfKey(objectRules, key) : ownPeriod(p, x.period)
      return span?.from === own.from && span.to === own.to
    })
    // Auch der Brennstoff aus dem Vorrat sind Kosten der Anlage in diesem Zeitraum; seine Zeile steht nicht im Bestand.
    booked.push(...rows.filter((x) => x.row.kind === 'fuelCarry' && x.plant !== undefined && line.includes(x.plant) && x.own?.from === own.from).map((x) => ({ heatingPlantId: x.plant?.id, heatingPart: 'fuel' })))
    // Eine Wartung zählt nicht als Kosten dieser Zeit, wo es Brennstoff gibt (#1491). Bei Lieferungen und übernommenem Bestand rechnet
    // Mietfuchs den Brennstoff selbst aus und trägt ihn als eigene Position ein; sie steht nicht im Bestand, dann ist beides möglich.
    const burnt = booked.filter((x) => (x.heatingPart ?? 'fuel') === 'fuel')
    const uncoveredBy = (here: readonly Loose[]): 'no' | 'may' | 'must' | 'old' => {
      const holes = line.filter((p) => {
        const [end_, next] = [p.endsOn, plants.find((q) => q.replacesPlantId === p.id)]
        if (typeof end_ !== 'string' || end_ < own.from || end_ >= own.to || (days.at(-1) ?? '') <= end_) return false
        if (here.some((x) => (typeof x.serviceTo === 'string' && x.serviceTo > end_) || (next !== undefined && x.heatingPlantId === next.id))) return false
        const nextSpan = next === undefined ? own : spanOf(next, own.from.slice(0, 7))
        return nextSpan?.from === own.from && nextSpan.to === own.to
      })
      // Umgekehrt: Der Nachfolger hat hier Kosten, die alte keine, und keine Rechnung gilt schon für ihre Zeit (#1491).
      const oldBare = line.some((p) => {
        const [end_, next] = [p.endsOn, plants.find((q) => q.replacesPlantId === p.id)]
        const span = spanOf(p, own.from.slice(0, 7))
        return typeof end_ === 'string' && end_ >= own.from && end_ < own.to && (days.at(-1) ?? '') > end_ && span?.from === own.from && span.to === own.to
          && here.some((x) => x.heatingPlantId === next?.id) && !here.some((x) => x.heatingPlantId === p.id || (typeof x.serviceFrom === 'string' && x.serviceFrom <= end_))
      })
      if (oldBare) return 'old'
      const other = all.some((x) => !line.some((p) => p.id === x.heatingPlantId) && (x.heatingPart ?? 'fuel') === 'fuel')
      return here.length === 0 || holes.length === 0 ? 'no' : other && holes.some((p) => !plants.some((q) => q.replacesPlantId === p.id)) ? 'may' : 'must'
    }
    const stored = line.some((p) => p.takesOverStock === true || records(stock.fuelDeliveries).some((x) => x.plantId === p.id))
    const byFuel = uncoveredBy(burnt.length > 0 ? burnt : booked)
    return !stored || byFuel === uncoveredBy(booked) ? byFuel : byFuel === 'old' ? 'mayOld' : 'may'
  }
  // Stehen zwei Zeiträume einer Heizung in dieser Abrechnung, zählt der mit den meisten Gradtagen des Mieters. Nach einem Tausch geht
  // einer vor, aus dem ein einziger Schritt aufs Jahr führt (`clean`): Die Folge heizt ihn ganz, oder der Mieter trug ihn ganz.
  const best = new Map<unknown, { degrees: number; from: string; clean: boolean }>()
  for (const { plant, own, days } of rows) {
    if (!plant || !mixedLine(plant) || own === null) continue
    const root = rootOf(plant).id
    const served = new Set(lineOf(plant).length > 1 ? servedDays(plant, own) : days)
    const degrees = degreesOf(days.filter((day) => served.has(day)))
    const all = eachDay(own.from, own.to).length
    const clean = degrees > 0 && (lineOf(plant).length < 2 || served.size >= all || days.length >= all) && uncovered(plant, own, days) === 'no'
    const b = best.get(root)
    const better = b === undefined || (clean !== b.clean ? clean : degrees > b.degrees + 1e-9 || (Math.abs(degrees - b.degrees) <= 1e-9 && own.from > b.from))
    if (better) best.set(root, { degrees, from: own.from, clean })
  }
  const once = rows.filter(({ plant, own }) => !plant || !mixedLine(plant) || own?.from === best.get(rootOf(plant).id)?.from)
  if (once.length < rows.length) issues.add(rows.some(({ plant }) => plant && mixedLine(plant) && lineOf(plant).length > 1) ? 1481 : 1465)
  if (once.some(({ own }) => own === null)) return null
  // Die Tage, für die der Brennstoff einer Heizung in einem Zeitraum gilt: Gehört ein Teil einer Rechnung hierher, zählen alle zusammen
  // (#1478), jede mit ihrem Teil in der Betriebszeit; sonst jede Position für sich. `null`, wo ein Leistungszeitraum fehlt.
  const spanOfItem = (x: Loose | undefined): readonly [string, string] | null => {
    const d = records(stock.fuelDeliveries).find((y) => y.id === x?.fuelDeliveryId)
    const [a, b] = d ? [d.invoiceFrom, d.invoiceTo] : [x?.serviceFrom, x?.serviceTo]
    return typeof a === 'string' && typeof b === 'string' ? [a, b] : null
  }
  const datedDays = (row: Loose, item: Loose | undefined, plant: Loose, own: { from: string; to: string }): string[] | null => {
    const fuel = item?.heatingPart === 'fuel' || item?.heatingPart === undefined
    const carried = fuel ? once.filter((x) => carryOf(x.row) !== null && x.plant !== undefined && rootOf(x.plant).id === rootOf(plant).id && x.own?.from === own.from) : []
    const together = (stock.costItems as readonly unknown[]).filter(isRecord).filter((x) => { const p = lineOf(plant).find((q) => q.id === x.heatingPlantId); const q = p === undefined || x.heatingPart !== 'fuel' ? null : p.periodStartMonth == null ? (x.period === period.key ? { from, to } : null) : ownPeriod(p, x.period); return q?.from === own.from && q.to === own.to })
    const spans = carried.length > 0 ? [...together, ...carried.map((x) => x.item)].map(spanOfItem) : carryOf(row) === null ? [spanOfItem(item)] : [null]
    if (spans.some((x) => x === null)) return null
    return servedDays(plant, own).filter((day) => spans.some((x) => x !== null && x[0] <= day && day <= x[1]))
  }
  // Teile einer Rechnung und der Vorrat, die im Rumpf der Heizperiode dazukommen (#1478).
  const follows = (row: Loose): boolean => ['co2Relief', 'gmodgRelief'].includes(String(row.kind)) || String(row.costItemId).startsWith('stock:')
  const isFuelCarry = once.some((x) => x.own?.short === true && num(x.row, 'shareCents') !== 0 && (carryOf(x.row) !== null || String(x.row.costItemId).startsWith('stock:')))
  // Der Faktor aufs Jahr in einem Rumpf: Brennstoff nach den Gradtagen seiner Tage, übrige Heizkosten nach Tagen.
  const annualOf = ({ row, item, plant, own }: { row: Loose; item: Loose | undefined; plant: Loose | undefined; own: { from: string; to: string; short?: boolean } | null }): number | undefined => {
    if (plant?.periodStartMonth != null && own !== null) {
      if (own.short !== true) return 1
      const dated = made(row) === null ? datedDays(row, item, plant, own) : null
      return dated === null || dated.length === 0 ? undefined : item?.heatingPart === 'fuel' ? 1000 / degreesOf(dated) : item?.heatingPart === undefined ? undefined : 365 / dated.length
    }
    return short ? yearly?.get(String(row.costItemId)) : 1
  }
  if (once.some((x) => num(x.row, 'shareCents') !== 0 && !follows(x.row) && annualOf(x) === undefined)) return null
  if (isFuelCarry) issues.add(1478)
  // Bleibt nach einem Tausch kein solcher Zeitraum, gibt es keinen Vorschlag (#1481).
  const unclear = [...best.entries()].some(([root, x]) => !x.clean && plants.some((p) => p.id === root && lineOf(p).length > 1))
  if (unclear) issues.add(1481)
  const holes = once.map(({ plant, own, days }) => (plant && own ? uncovered(plant, own, days) : 'no'))
  if (holes.some((x) => x === 'may' || x === 'must')) issues.add(1485)
  if (holes.includes('old') || holes.includes('mayOld')) issues.add(1491)
  const rump = short || once.some(({ own }) => own?.short === true)
  let none: Suggestion['none'] = partOfYear || unclear || holes.includes('must') || holes.includes('old') ? 'must' : holes.includes('may') || holes.includes('mayOld') ? 'may' : 'no'
  const least = (limit: number, degrees: number, exact: boolean): void => { if (degrees < limit && none !== 'must') none = exact ? 'must' : 'may' }
  const perRow = once.map(({ row, item, plant, own, days, degrees }) => {
    const span = own ?? { from, to }
    const whole = eachDay(span.from, span.to)
    const byDays = days.length > 0 ? whole.length / days.length : plain
    const byDegrees = days.length > 0 ? degreesOf(whole) / degrees : byDays
    const exactly = (x: number): Range => ({ low: x, high: x })
    const between = { low: Math.min(byDays, byDegrees), high: Math.max(byDays, byDegrees) }
    if ((span.from !== from || span.to !== to) && Math.abs(byDays - plain) > 1e-9) issues.add(1456)
    let factor = exactly(byDays)
    if (days.length > 0 && days.length < whole.length && (made(row) !== null || item?.category === 'Heizung und Warmwasser')) {
      const target = item?.heatingTarget
      const key = String(item?.key ?? '')
      if (made(row) !== null) factor = between
      else if (key === 'heatingSystem') {
        factor = target === 'water' ? factor : between
        if (target !== 'water' && num(row, 'shareCents') !== 0) { least(100, degrees, false); least(10, degrees, true) }
      } else if (['area', 'units', 'custom', 'direct'].includes(key)) {
        if (plant?.method === 'manual' && target === 'heating' && (plant.changeSplit ?? 'degreeDays') === 'degreeDays') { factor = exactly(byDegrees); if (num(row, 'shareCents') !== 0) least(10, degrees, true) }
      } else if (key === 'meter' || (target !== 'water' && key === 'amounts')) {
        // Warmwasser geht nach Tagen, und nur wo sich zwei Zähler am Tausch überlappen, weicht es von den Tagen des Mieters ab (#1491).
        const water = key === 'meter' && (target === 'water' || (target !== 'heating' && item?.meterType !== 'waerme' && item?.meterType !== 'hkv'))
        const sizeOf = (x: readonly string[]): number => (water ? x.length : degreesOf(x))
        factor = exactly(water ? byDays : byDegrees)
        if (key === 'amounts') { if (num(row, 'shareCents') !== 0) least(100, degrees, true) }
        else {
          // Nach Zähler: Zwischen zwei Ständen zählt jeder Tag gleich viel, also trägt der Mieter deren Durchschnitt der Gradtage.
          const mine = new Set(days)
          const shifted = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
          const perMeter = listOf(stock, 'meters').filter((m) => m.type === item?.meterType && m.unitId === unit.id).flatMap((m) => {
            const dates = [...new Set(listOf(stock, 'readings').filter((r) => r.meterId === m.id).map((r) => String(r.date)))].sort()
            const spans = dates.slice(1).map((day, i) => eachDay(dates[i] ?? day, day).slice(1)).filter((x) => x.some((day) => mine.has(day)))
            const carried = sum(spans.map((x) => (sizeOf(x) * x.filter((day) => mine.has(day)).length) / x.length))
            return dates.length > 0 ? [{ carried, first: dates[0] ?? '', last: dates.at(-1) ?? '', read: sum(spans.map(sizeOf)) }] : []
          })
          // Löst ein Zähler den anderen ab, ergeben sie zusammen ein Jahr und nicht jeder für sich (#1491): ein gemeinsamer Faktor. Eine Spanne bleibt für
          // Stränge nebeneinander, und wo sich zwei am Tausch überlappen: Die gemeinsamen Tage zählen einmal oder zweimal.
          const chains: (typeof perMeter)[] = []
          for (const m of [...perMeter].sort((a, b) => (a.first < b.first || (a.first === b.first && a.last < b.last) ? -1 : 1))) {
            const before = chains.filter((x) => { const y = x.at(-1); return y !== undefined && m.first > y.first && m.last > y.last && m.first <= shifted(y.last, 14) && m.first >= shifted(y.last, -14) })
              .sort((a, b) => ((a.at(-1)?.last ?? '') < (b.at(-1)?.last ?? '') ? -1 : 1))[0]
            if (before) before.push(m); else chains.push([m])
          }
          // Auch ein Zähler, der dem Mieter nichts trägt, nimmt dem neuen am Tausch Tage ab.
          const strands = chains.filter((x) => sum(x.map((y) => y.carried)) > 0).map((x) => {
            const carried = sum(x.map((y) => y.carried))
            const twice = sum(x.slice(1).map((y, n) => { const end = x[n]?.last ?? ''; return end > y.first ? sizeOf(eachDay(y.first, end).slice(1)) : 0 }))
            const factors = [sizeOf(whole) / carried, ...(twice > 0 && carried > twice ? [sizeOf(whole) / (carried - twice)] : [])]
            return { factors, read: sum(x.map((y) => y.read)) }
          })
          // Der Zähler der Wohnung geht nach Personentagen auf die Zimmer oder nach Fläche und dem Maß der Anlage.
          const factors = [...(water ? (strands.some((x) => x.factors.length > 1) ? [byDays, ...strands.flatMap((x) => x.factors)] : []) : strands.flatMap((x) => x.factors)), ...(unit.parentUnitId ? [byDays, ...(item?.roomSplit !== 'persons' && plant?.method === 'manual' && target === 'heating' && (plant.changeSplit ?? 'degreeDays') === 'degreeDays' ? [byDegrees] : [])] : [])]
          factor = factors.length > 0 ? { low: Math.min(...factors), high: Math.max(...factors) } : exactly(byDays)
          if (!water && factors.some((x) => Math.abs(x - byDays) > 1e-9)) least(100, Math.min(...strands.map((x) => x.read), ...(unit.parentUnitId ? [degrees] : [])), factors.length === 1)
        }
      }
    }
    // Nach einem Tausch gelten die Kosten nur für die Tage, an denen in ihrem Zeitraum eine Anlage der Folge heizt (#1481).
    if (plant && own && lineOf(plant).length > 1 && mixedLine(plant)) {
      const served = servedDays(plant, own)
      if (served.length > 0 && served.length < whole.length) {
        const dated = (made(row) === null ? datedDays(row, item, plant, own) : null) ?? served
        const more = item?.heatingPart === 'fuel' || item?.heatingPart === undefined ? 1000 / degreesOf(dated) : 365 / dated.length
        factor = { low: factor.low * more, high: factor.high * more }
        issues.add(1481)
      }
    }
    if (made(row) === null && (factor.low !== byDays || factor.high !== byDays) && !issues.has(1481)) issues.add(1464)
    // Eine Abzugszeile (CO₂, § 5a) folgt den Heizkosten ihrer Anlage: Gilt für alle derselbe Faktor, ist es auch ihrer.
    const relief = row.kind === 'co2Relief' || row.kind === 'gmodgRelief'
      ? once.filter((x) => x.item && x.plant === plant && x.own?.from === own?.from && num(x.row, 'shareCents') !== 0).map((x) => settledBefore(stock, statement, x.row, span.from, span.to, days) ?? exactly(1)) : []
    const settled = num(row, 'shareCents') === 0 ? null
      : relief.length > 0 ? { low: Math.min(...relief.map((x) => x.low)), high: Math.max(...relief.map((x) => x.high)) } : settledBefore(stock, statement, row, span.from, span.to, days)
    if (settled && (Math.abs(settled.low - 1) > 1e-9 || Math.abs(settled.high - 1) > 1e-9)) {
      factor = { low: factor.low * settled.low, high: factor.high * settled.high }
      issues.add(1511)
    }
    return { row, item, plant, own, factor, days, byDays, byDegrees, annual: annualOf({ row, item, plant, own }) ?? 1 }
  })
  // Eine Abzugszeile folgt dem, wovon sie ein Teil ist: beim Messdienst seinen Einzelbeträgen, sonst dem Brennstoff, ohne solchen allen
  // Heizpositionen, im Verhältnis der Anteile des Mieters. Der Vorrat folgt dem Brennstoff.
  const measured = perRow.map((x) => {
    if (made(x.row) === null || x.plant === undefined || x.plant.method === 'self') return x
    const pot = perRow.filter((y) => made(y.row) === null && y.plant === x.plant && y.own?.from === x.own?.from && num(y.row, 'shareCents') !== 0)
    // Bei einer Etagenheizung zählt die Rechnung der Wohnung, eine Gutschrift über das Haus nicht.
    // Beim Messdienst ohne Einzelbeträge zählt der gekennzeichnete Brennstoff, wenn er die Kosten der Lieferungen trägt (#1626).
    const isFuel = (y: Loose | undefined): boolean => y?.heatingPart === 'fuel' || y?.fuelDeliveryId != null
    const mine = (stock.costItems as readonly unknown[]).filter(isRecord).filter((y) => y.heatingPlantId === x.plant?.id && y.period === pot[0]?.item?.period)
    const carries = !mine.some((y) => y.key === 'amounts') && sum(mine.filter(isFuel).map((y) => num(y, 'amountCents'))) >= sum(listOf(stock, 'fuelDeliveries').filter((y) => y.plantId === x.plant?.id).map((y) => num(y, 'co2CostCents')))
    const fuel = pot.filter((y) => x.plant?.method === 'service' ? (carries ? isFuel(y.item) : y.item?.key === 'amounts') : x.plant?.supply === 'perUnit' ? y.item?.key === 'direct' : y.item?.heatingPart === 'fuel' || y.item?.fuelDeliveryId != null)
    const list = fuel.length > 0 ? fuel : pot
    const total = sum(list.map((y) => num(y.row, 'shareCents')))
    if (total === 0 || list.some((y) => y.factor.low !== y.factor.high)) return x
    const yearlyFactor = sum(list.map((y) => num(y.row, 'shareCents') * y.factor.low * y.annual)) / total
    const annual = list.every((y) => y.annual === list[0]?.annual) ? list[0]?.annual ?? 1 : 1
    // Aufs Jahr geht der Abzug beim Messdienst mit dem gekennzeichneten Brennstoff, wenn er Kosten ergibt (#1630); verteilt ist er nach allen Beträgen.
    const marked = x.plant.method === 'service' ? pot.filter((y) => y.item?.heatingPart === 'fuel' || y.item?.fuelDeliveryId != null) : []
    const cents = sum(marked.map((y) => num(y.row, 'shareCents')))
    if (cents > 0) {
      const spread = sum(list.map((y) => num(y.row, 'shareCents') * y.factor.low)) / total
      return { ...x, factor: { low: spread, high: spread }, annual: sum(marked.map((y) => num(y.row, 'shareCents') * y.annual)) / cents }
    }
    return { ...x, factor: { low: yearlyFactor / annual, high: yearlyFactor / annual }, annual }
  })
  if (rump && measured.some((x) => follows(x.row) && num(x.row, 'shareCents') !== 0 && x === perRow.find((y) => y.row === x.row))) return null
  if (measured.some((x) => made(x.row) !== null && (Math.abs(x.factor.low - x.byDays) > 1e-9 || Math.abs(x.factor.high - x.byDays) > 1e-9)) && !issues.has(1481)) issues.add(1464)
  // Rechnet die Anlage nach diesem Zeitraum getrennt ab, steckt ihre Heizung nicht mehr in dieser Vorauszahlung.
  const counted = measured.filter(({ plant }) => !leaves(plant))
  // Nimmt dieser Mieter an einer Heizposition teil? Ein Stellplatz oder Lager ohne Fläche und eine nicht beteiligte Wohnung nicht.
  const own = [unit.id, ...(unit.parentUnitId ? [unit.parentUnitId] : [])]
  const takesPart = (x: Loose): boolean => {
    const has = (map: unknown, id: string): boolean => isRecord(map) && Number(map[id] ?? 0) !== 0
    if (x.key === 'direct') return own.includes(String(x.directUnitId))
    if (x.key === 'custom') return own.some((id) => has(x.customShares, id))
    if (Array.isArray(x.participantUnitIds) && !own.some((id) => (x.participantUnitIds as unknown[]).includes(id))) return false
    return unit.areaM2 > 0 || (x.key === 'units' && unit.kind !== 'stellplatz' && unit.kind !== 'lager')
  }
  const heatingItems = (stock.costItems as readonly unknown[]).filter(isRecord).filter((x) => x.category === 'Heizung und Warmwasser' && num(x, 'amountCents') !== 0 && takesPart(x))
  // Nach Zählern verteilt, und einer beteiligten Wohnung fehlt der Zähler oder ein Stand: Ihren Verbrauch tragen die übrigen mit (#1491).
  // `must`, wo sie gar keinen Zähler hat und kein Hauptzähler da ist; sonst hängt es an den Tagen, die fehlen.
  // Auch in der getrennten Heizkostenabrechnung.
  if (!without && (t.heatingModel ?? 'settlement') === 'settlement') for (const x of heatingItems.filter((item) => item.key === 'meter')) {
    const plant = plants.find((p) => p.id === x.heatingPlantId)
    const span = plant?.periodStartMonth == null ? { from, to } : ownPeriod(plant, x.period)
    if (span === null) continue
    const eve = new Date(Date.parse(`${span.from}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10)
    const all = listOf(stock, 'meters').filter((m) => m.type === x.meterType && m.propertyId === unit.propertyId)
    for (const u of stock.units.filter((y) => y.propertyId === unit.propertyId && ((y.kind !== 'stellplatz' && y.kind !== 'lager') || all.some((m) => m.unitId === y.id)) && !(y.noConnection ?? []).some((k) => k === x.meterType || k === 'waerme'))) {
      const ids = [u.id, ...(u.parentUnitId ? [u.parentUnitId] : [])]
      const inside = (list: unknown): boolean => !Array.isArray(list) || list.some((y) => ids.includes(String(isRecord(y) ? y.unitId : y)))
      if (!inside(x.participantUnitIds) || !inside(plant?.units)) continue
      const lived = listOf(stock, 'tenancies').some((y) => y.unitId === u.id && y.heatingModel !== 'selfSupply' && String(y.start) <= span.to && (y.end == null || String(y.end) >= span.from)) && usageSpans(u, span.from, span.to).some((y) => y.usage === 'vermietet')
      if (!lived && !usageSpans(u, span.from, span.to).some((y) => y.usage === 'eigen')) continue
      const mine = all.filter((m) => ids.includes(String(m.unitId)))
      const datesOf = (m: Loose): string[] => listOf(stock, 'readings').filter((r) => r.meterId === m.id).map((r) => String(r.date))
      if (mine.length > 0 && mine.every((m) => datesOf(m).some((day) => day <= eve) && datesOf(m).some((day) => day >= span.to))) continue
      issues.add(1491)
      const carries = records(statement.rows).some((r) => r.costItemId === x.id && num(r, 'shareCents') > 0)
      if (mine.length === 0 && carries && u.id !== unit.id && u.areaM2 > 0 && !all.some((m) => m.unitId == null) && x.serviceFrom === undefined) none = 'must'
      else if (none === 'no') none = 'may'
    }
  }
  if (!without && at(settlement, '.scope.kind') !== 'heating' && (t.heatingModel ?? 'settlement') === 'settlement') {
    // Heizkosten einer Heizperiode, in der dieser Mieter keinen Tag Kosten trug: Ohne sie gibt es keinen Vorschlag.
    for (const root of plants.filter((p) => rootOf(p) === p && lineOf(p).every((q) => q.periodStartMonth != null) && p.propertyId === unit.propertyId)) {
      const line = lineOf(root).filter((p) => !Array.isArray(p.units) || (p.units as unknown[]).some((u) => own.includes(String(isRecord(u) ? u.unitId : u))))
      const ended = heatingItems.flatMap((x) => { const plant = line.find((p) => p.id === x.heatingPlantId); const q = plant ? ownPeriod(plant, x.period) : null; return q !== null && q.to >= from && q.to <= to ? [q] : [] })
      if (ended.length > 0 && ended.every((q) => costDays(q.from, q.to).length === 0)) { none = 'must'; issues.add(1466) }
    }
  }
  // In der getrennten Heizkostenabrechnung zählen nur die Positionen dieser Anlage.
  if (!without && (t.heatingModel ?? 'settlement') === 'settlement') {
    const ofScope = (x: Loose): boolean => scope === null || (x.heatingPlantId === scope && x.period === period.key)
    // Heizkosten ohne Grundlage stehen beim Vermieter, und der Mieter trägt davon nichts (#1480).
    const lost = records(at(settlement, '.landlord.rows')).filter((r) => partsOf(r).some((p) => p.reason === 'noBasis' && num(p, 'cents') !== 0)).map((r) => r.costItemId)
    if (heatingItems.some((x) => ofScope(x) && lost.includes(x.id) && !records(statement.rows).some((r) => r.costItemId === x.id && num(r, 'shareCents') !== 0))) { if (none === 'no') none = 'may'; issues.add(1480) }
    // Oder die Einrichtung nennt niemanden; beim Messdienst fehlt der Betrag dieses Mieters.
    const nobody = (x: Loose): boolean => (x.key === 'amounts' ? !isRecord(x.tenancyAmounts) || x.tenancyAmounts[String(t.id)] == null
      : x.key === 'custom' ? !isRecord(x.customShares) || Object.values(x.customShares).every((v) => !(Number(v) > 0))
        : x.key === 'direct' ? !stock.units.some((u) => u.id === x.directUnitId) : Array.isArray(x.participantUnitIds) && !stock.units.some((u) => (x.participantUnitIds as unknown[]).includes(u.id) && u.kind !== 'stellplatz' && u.kind !== 'lager'))
    if ((stock.costItems as readonly unknown[]).filter(isRecord).some((x) => x.category === 'Heizung und Warmwasser' && x.propertyId === unit.propertyId && ofScope(x) && num(x, 'amountCents') !== 0 && nobody(x))) { if (none === 'no') none = 'may'; issues.add(1480) }
  }
  // Abgelesen und 0 verbraucht oder 0 € vom Messdienst: Aus wenigen Gradtagen folgt daraus nichts.
  for (const x of heatingItems) {
    if (none !== 'no' || (x.key !== 'meter' && x.key !== 'amounts') || x.heatingTarget === 'water' || records(statement.rows).some((r) => r.costItemId === x.id && num(r, 'shareCents') !== 0)) continue
    const plant = plants.find((p) => p.id === x.heatingPlantId)
    const span = plant?.periodStartMonth == null ? { from, to } : ownPeriod(plant, x.period)
    const days = span === null ? [] : costDays(span.from, span.to)
    if (days.length > 0 && degreesOf(days) < 100) { none = 'may'; issues.add(1464) }
  }
  if (none !== 'no' && !issues.has(1500) && !issues.has(1466) && !issues.has(1480) && !issues.has(1485) && !issues.has(1491)) issues.add(1464)
  // Übertragszeilen (Vorrat, Rechnung eines anderen Zeitraums) einer eigenen Heizperiode: 0.29.0 kannte ihre Kostenart hier nicht. Es
  // zählte sie mit, wo die Heizung herausfällt, und ließ sie im Teil der Heizung aus.
  const splits = !without && at(settlement, '.scope.kind') !== 'heating' && records(t.heatingPrepayments).length > 0
  if (measured.some((x) => x.row.kind === 'fuelCarry' && x.plant?.periodStartMonth != null && num(x.row, 'shareCents') !== 0 && (splits || !counted.includes(x)))) issues.add(1477)
  // Eigene Heizkostenabrechnung, beim Wechsel nach Gradtagen geteilt: Der Ausweis nennt je Mieter den Teil für Heizung und für
  // Warmwasser, und ihre Summen sind die der Zeilen. Dann ist der Jahreswert nachgerechnet statt nur eingegrenzt: Heizung nach
  // Gradtagen, Warmwasser nach Tagen, auf 20 Cent genau (die Zeilen und die beiden Teile sind je für sich gerundet).
  const potsOf = (list: typeof counted): Range | null => {
    const [first] = list
    if (rump || first?.plant === undefined || (first.plant.changeSplit ?? 'degreeDays') !== 'degreeDays' || first.days.length === 0) return null
    const relief = made(first.row) !== null
    const total = sum(list.map(({ row }) => num(row, 'shareCents')))
    const user = records(at(settlement, '.heating')).flatMap((h) => records(at(h, '.self.units'))).flatMap((u) => records(u.users))
      .find((u) => u.tenancyId === t.id && (relief ? -num(u, 'heatingCo2Cents') - num(u, 'waterCo2Cents') : num(u, 'heatingCents') + num(u, 'waterCents')) === total)
    if (user === undefined) return null
    const [heating, water] = relief ? [-num(user, 'heatingCo2Cents'), -num(user, 'waterCo2Cents')] : [num(user, 'heatingCents'), num(user, 'waterCents')]
    const year = heating * first.byDegrees + water * first.byDays
    const slack = 20 * Math.max(first.byDegrees, first.byDays)
    return { low: year - slack, high: year + slack }
  }
  const euros = (all_: typeof counted): Range => {
    const exact: Range[] = []
    const rest = new Set(all_)
    for (const plant of new Set(all_.map((x) => x.plant))) for (const relief of [false, true]) {
      const list = all_.filter((x) => x.plant === plant && plant?.method === 'self' && (relief ? made(x.row) !== null : x.item?.key === 'heatingSystem'))
      const found = potsOf(list)
      if (found !== null) { exact.push(found); for (const x of list) rest.delete(x) }
    }
    const ends = [...[...rest].map((x) => [num(x.row, 'shareCents') * x.factor.low * x.annual, num(x.row, 'shareCents') * x.factor.high * x.annual] as const), ...exact.map((x) => [x.low, x.high] as const)]
    // Genau auf einem halben Euro entschied in 0.29.0 die letzte Stelle der Gleitkommazahl; heute gilt der obere (`up`, #1614).
    const round = (list_: readonly number[], edge: number): number => Math.max(0, Math.round(sum(list_) / 1200 + edge) * 100)
    return { low: round(ends.map((x) => Math.min(...x)), -1e-7), up: round(ends.map((x) => Math.min(...x)), 1e-7), high: round(ends.map((x) => Math.max(...x)), 1e-7) }
  }
  const cents = euros(counted)
  const part = euros(counted.filter(({ row }) => ['co2Relief', 'gmodgRelief'].includes(String(row.kind)) || row.category === 'Heizung und Warmwasser'
    || (statement.secondPrepaymentCoversWater === true && row.category === 'Wasser/Abwasser')))
  const shown = counted.filter((x) => num(x.row, 'shareCents') !== 0).flatMap((x) => [x.factor.low * x.annual, x.factor.high * x.annual])
  const all = (value: number): boolean => shown.every((f) => Math.abs(f - value) < 1e-9)
  // Im Rumpf zählt das Jahr zwölf Monate ab Beginn des Zeitraums oder der Nutzung.
  const yearFrom = (day: string): number => eachDay(day, `${Number(day.slice(0, 4)) + 1}${day.slice(4)}`).length - 1
  const byYear = short ? [from, String(statement.periodStart)].map((day) => yearFrom(day) / num(statement, 'days')) : [plain]
  const scaling = issues.has(1465) || issues.has(1481) ? 'mixed' : all(1) ? 'none' : byYear.some(all) && costDays(from, to).length === num(statement, 'days') ? 'days' : 'mixed'
  return { cents, heatingCents: splits ? part : null, scaling, none: cents.high <= 0 ? 'no' : rump && none === 'no' ? 'may' : none, issues }
}
const REFUSED = /^Für (.+?) schlägt Mietfuchs /
// Wo es keinen Vorschlag gibt, muss ein Hinweis diesen Mieter nennen und einen Grund, der zu seiner Lage passt.
const REASONS: readonly (readonly [issue: number, text: RegExp])[] = [
  [1464, /nur [\d.,]+ von 1\.000 Teilen der Heizkosten eines Jahres/], [1466, /in dieser Zeit trug der Mieter (?:noch )?keine Kosten/],
  [1480, /Heizkosten sind noch nicht verteilt|fehlt der Betrag des Messdienstes|endet keine Heizperiode/],
  [1481, /Heizungsanlage wurde getauscht/], [1500, /(?:wurde getauscht|außer Betrieb)\. (?:Diese Heizkostenabrechnung enthält nur|Sie heizte in dieser Heizperiode nicht\.)|die Anlage heizte darin nicht durchgehend/], [1485, /für die Zeit (?:ab dem [\d.]+|danach) sind keine Heizkosten erfasst/],
  [1504, /ist keine Rechnung als Brennstoff gekennzeichnet/],
  [1491, /fehlt der abgelesene Verbrauch \(.+\)|für die Zeit bis zum [\d.]+ sind keine Heizkosten erfasst/],
]
const refusalTold = (settlement: unknown, statement: Loose, issues: ReadonlySet<number>): boolean => records(at(settlement, '.notices')).some((n) => {
  const text = String(n.text)
  return n.code === 'prepayment.no-suggestion' && tenantsNamed(settlement, REFUSED.exec(text)?.[1] ?? '').includes(statement)
    && REASONS.some(([issue, reason]) => issues.has(issue) && reason.test(text))
})
// Steht der Vorschlag eines Mieters heute richtig da? `field` ist sein Feld in der Abrechnung.
function suggestionHolds(stock: CompareStock, settlement: unknown, statement: unknown, field: string, now: unknown): boolean {
  const want = isRecord(statement) ? suggestionOf(stock, settlement, statement) : null
  if (want === null || !isRecord(statement)) return false
  // Kein Vorschlag: 0 und keine Angabe, wie gerechnet wurde. Nur, wo die Grundlage fehlt, und dort immer.
  const refused = num(statement, 'suggestedMonthlyCents') === 0 && statement.suggestionScaling === undefined
  if (want.none === 'must' ? !refused : refused && want.none !== 'may') return false
  if (refused) return refusalTold(settlement, statement, want.issues) && (field === 'suggestedMonthlyCents' ? now === 0 : now === undefined)
  const inside = (value: unknown, r: Range): boolean => typeof value === 'number' && value >= (r.up ?? r.low) && value <= r.high
  if (field === 'suggestedMonthlyCents') return inside(now, want.cents)
  if (field === 'suggestedHeatingMonthlyCents') {
    if (want.heatingCents === null) return now === undefined
    // Der Teil der Heizung steht nur da, wenn er über 0 und unter dem ganzen Betrag liegt.
    return now === undefined ? want.heatingCents.low <= 0 || want.heatingCents.high >= num(statement, 'suggestedMonthlyCents') : inside(now, want.heatingCents) && Number(now) > 0 && Number(now) < num(statement, 'suggestedMonthlyCents')
  }
  // Wo zu #1511 nur eine Spanne bekannt ist, kann der Teil nach Personen auch 0 sein; dann bleibt es bei den Tagen.
  return field === 'suggestionScaling' && (now === want.scaling || (now === 'days' && want.issues.has(1511) && want.cents.low < want.cents.high))
}
// Der ganze Vorschlag einer Abrechnung, Betrag, Teil der Heizung und wie gerechnet wurde; `null`, wo `suggestionOf` nicht rechnet.
// Jeder Eintrag verlangt das (`statementFaults`), auch einer zur Verteilung: Ändern Verteilung und Heizung den Vorschlag zugleich,
// deckte der Eintrag der einen sonst jeden Betrag der anderen (#1339).
// Der Export (`exported`) nennt nur den Betrag; den Teil der Heizung und wie gerechnet wurde, sagt seine Abrechnung (`settlement`).
function suggestionRecomputed(stock: CompareStock, settlement: unknown, shown: Loose, exported: boolean): boolean | null {
  const statement = exported ? records(at(settlement, '.statements')).find((x) => x.tenancyId === shown.tenancyId) : shown
  const want = statement === undefined ? null : suggestionOf(stock, settlement, statement)
  if (statement === undefined || want === null) return null
  // Lehnt die Abrechnung im Rumpf ab, gilt die Regel dort (`suggestionFault`).
  if (at(settlement, '.period.short') === true && num(statement, 'suggestedMonthlyCents') === 0) return null
  // Ohne künftige Vorauszahlung (Auszug bis zum Ende des Zeitraums): kein Betrag und keine Angabe, wie gerechnet wurde.
  if (want.scaling === '') return num(shown, 'suggestedMonthlyCents') === 0 && shown.suggestedHeatingMonthlyCents === undefined && shown.suggestionScaling === undefined
  return (['suggestedMonthlyCents', 'suggestedHeatingMonthlyCents', 'suggestionScaling'] as const)
    .every((field) => suggestionHolds(stock, settlement, statement, field, exported && !(field in shown) ? statement[field] : shown[field]))
}
// Deckt ein Eintrag zum Vorschlag diese Stelle? Nur, wo die Zeilen des Mieters seine Lage zeigen, mit dem nachgerechneten Betrag,
// Haben sich auch seine Zeilen geändert, deckt sie der Eintrag ihrer eigenen Korrektur; hier zählt, dass der Vorschlag zu den
// Zeilen von heute passt. Der Hinweis dazu nur beim Mieter, der keinen Vorschlag bekommt.
const SUGGESTION_PATH = /^(abrechnung|export)\/[^/]+\/(anlage:[^/]+\/)?[^/.]+(\.json)?\.(statements\[\d+\]\.suggest(edMonthlyCents|edHeatingMonthlyCents|ionScaling)|notices\{\+prepayment\.no-suggestion(@[^}]+)?(#\d+)?\})$/
// Die Mieter einer Aufzählung „A, B und C“; niemand, wenn ein Name darin zu keinem gehört.
function tenantsNamed(settlement: unknown, list: string): Loose[] {
  const all = records(at(settlement, '.statements'))
  const one = all.filter((st) => st.tenantName === list)
  if (one.length > 0) return one
  const names = list.split(/, | und /)
  return names.every((x) => all.some((st) => st.tenantName === x)) ? all.filter((st) => names.includes(String(st.tenantName))) : []
}
// Wen ein neuer Hinweis `code` nennt: Trifft der Grund mehrere Mieter, steht er einmal da („Für A und B …“).
function namedIn(d: Difference, settlement: unknown, code: string, opening: RegExp): Loose[] {
  const where = /@([^:}]+):([^}#]+)(?:#\d+)?\}$/.exec(d.path)
  const texts = records(at(settlement, '.notices')).filter((n) => n.code === code && (where ? isRecord(n.subject) && n.subject.kind === where[1] && n.subject.id === where[2] : n.subject === undefined))
    .map((n) => opening.exec(String(n.text))?.[1] ?? '')
  const named = texts.map((x) => tenantsNamed(settlement, x))
  return named.some((x) => x.length === 0) ? [] : named.flat()
}
// Genau auf dem halben Euro (#1614): Der nachgerechnete Vorschlag liegt höchstens ein Zehnmillionstel Cent neben der Kante zwischen dem alten
// und dem neuen Betrag (`suggestionOf` nennt dann beide Nachbarn), und heute gilt der höhere. Die getrennte Heizkostenabrechnung eines
// Rumpfs rechnet `suggestionOf` nicht nach; trägt der Mieter dort dieselben Zeilen wie in der Abrechnung des Hauses, gilt deren Rechnung.
function halfEuroUp(d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  const key = `abrechnung/${c.at.slice(c.at.indexOf('/') + 1).replace(/\.json$/, '')}`
  const m = /\.statements\[(\d+)\]\.(suggest\w+)$/.exec(d.path)
  const shown = m ? records(at(c.all.now[key], '.statements'))[Number(m[1])] : undefined
  const settlement = c.all.now[at(c.all.now[key], '.period.short') === true ? key.replace(/\/anlage:[^/]+/, '') : key]
  const st = records(at(settlement, '.statements')).find((x) => x.tenancyId === shown?.tenancyId)
  const rows = (x: Loose | undefined): string => JSON.stringify(records(x?.rows).map((r) => [r.costItemId, r.shareCents]))
  const want = st === undefined || rows(st) !== rows(shown) ? null : suggestionOf(stock, settlement, st)
  const edge = m?.[2] === 'suggestedHeatingMonthlyCents' ? want?.heatingCents : want?.cents
  return edge != null && d.old === edge.low && d.now === edge.high && edge.high - edge.low === 100
}
function suggestionChanged(issue: number, d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  const key = `abrechnung/${c.at.slice(c.at.indexOf('/') + 1).replace(/\.json$/, '')}`
  const [now, old] = [records(at(c.all.now[key], '.statements')), records(at(c.all.old[key], '.statements'))]
  const m = /\.statements\[(\d+)\]\.(suggest\w+)$/.exec(d.path)
  if (!m) {
    const named = namedIn(d, c.all.now[key], 'prepayment.no-suggestion', REFUSED)
    return named.some((x) => suggestionOf(stock, c.all.now[key], x)?.issues.has(issue) === true) && named.every((x) => suggestionHolds(stock, c.all.now[key], x, 'suggestedMonthlyCents', 0))
  }
  const st = now[Number(m[1])]
  const was = old.find((x) => x.tenancyId === st?.tenancyId)
  if (st === undefined || was === undefined) return false
  if (suggestionOf(stock, c.all.now[key], st)?.issues.has(issue) !== true) return false
  return suggestionHolds(stock, c.all.now[key], st, m[2] ?? '', d.now)
}

// Leerstand vor dem Einzug beim Personenschlüssel (#1511). Im Rumpf und mit Umsatzsteuer rechnet `suggestionOf` nicht nach. Das Maß ist dort **0.29.0** mit
// vielfachen Beträgen, damit das Runden auf volle Euro nicht zählt: der ganze Vorschlag, und je Position nach Personen ihr Teil daran, einzeln
// abgerechnet. Heute muss jeder dieser Teile mit seinem Faktor dastehen (`settledBefore`) und alles Übrige wie in 0.29.0.
const MANY = 100_000
const settledRuns = new WeakMap<object, Map<string, Loose>>()
function settledChanged(d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  if (suggestionChanged(1511, d, stock, c)) return true
  const key = `abrechnung/${c.at.slice(c.at.indexOf('/') + 1).replace(/\.json$/, '')}`
  const settlement = c.all.now[key]
  const m = /\.statements\[(\d+)\]\.(suggest\w+)$/.exec(d.path)
  const st = m ? records(at(settlement, '.statements'))[Number(m[1])] : undefined
  const [from, to] = [String(at(settlement, '.period.from')), String(at(settlement, '.period.to'))]
  if (!st || (at(settlement, '.period.short') !== true && records(at(st, '.charge.byRate')).length === 0)) return false
  const t = listOf(stock, 'tenancies').find((x) => x.id === st.tenancyId)
  const days = eachDay(from, to).filter((day) => day >= String(t?.start) && (t?.end == null || day <= String(t.end)))
  const itemOf = (row: Loose): Loose | undefined => (stock.costItems as readonly unknown[]).filter(isRecord).find((x) => x.id === row.costItemId)
  const settled = records(st.rows).flatMap((row) => { const by = num(row, 'shareCents') === 0 ? null : settledBefore(stock, st, row, from, to, days); return by === null ? [] : [{ row, by }] })
  if (settled.length === 0) return false
  if (m?.[2] === 'suggestionScaling') return d.now === 'mixed'
  // Ohne Heizkosten in der Abrechnung nennt der Vorschlag keinen Teil dafür.
  if (m?.[2] === 'suggestedHeatingMonthlyCents' && d.now === undefined) return !records(st.rows).some((row) => row.category === 'Heizung und Warmwasser')
  if (typeof d.now !== 'number') return false
  const runs = settledRuns.get(c.all.now) ?? new Map<string, Loose>()
  settledRuns.set(c.all.now, runs)
  // `only`: diese Position allein, ohne CO₂-Kosten und Netzentgelte. `null`: alle zusammen, mit oder ohne diese.
  const cents = (only: string | null, relief: boolean, field = 'suggestedMonthlyCents'): number => {
    const name = `${only ?? ''}|${relief}`
    const times = (x: unknown, by: number): unknown => (typeof x === 'number' ? x * by : x)
    const run = runs.get(name) ?? run029With(stock, c, (x) => {
      const by = only === null ? MANY : x.id !== only ? 0 : num(x, 'amountCents') < 0 ? -MANY : MANY
      return { ...x, amountCents: num(x, 'amountCents') * by, inputVatCents: times(x.inputVatCents, by), ...(isRecord(x.tenancyAmounts) ? { tenancyAmounts: Object.fromEntries(Object.entries(x.tenancyAmounts).map(([k, v]) => [k, times(v, by)])) } : {}),
        ...(isRecord(x.commercialShare) && x.commercialShare.mode === 'amount' ? { commercialShare: { ...x.commercialShare, amountCents: times(x.commercialShare.amountCents, by) } } : {}) }
    }, (x) => { const by = relief ? MANY : 0; return { ...x, amountCents: times(x.amountCents, MANY), co2CostCents: times(x.co2CostCents, by), gridFeeCents: times(x.gridFeeCents, by), bioCostCents: times(x.bioCostCents, by) } })
    runs.set(name, run)
    const there = records(at(run[key], '.statements')).find((x) => x.tenancyId === st.tenancyId)
    return there === undefined ? 0 : num(there, field) / MANY
  }
  const heating = m?.[2] === 'suggestedHeatingMonthlyCents'
  const counts = (row: Loose): boolean => !heating || row.category === 'Heizung und Warmwasser' || (st.secondPrepaymentCoversWater === true && row.category === 'Wasser/Abwasser')
  const field = m?.[2] ?? ''
  const all = cents(null, true, field)
  // Bei 0 kann 0.29.0 einen negativen Vorschlag gekappt haben: Dann sagt der Lauf nichts.
  if (all <= 0) return false
  let [low, high] = [all, all]
  for (const { row, by } of settled.filter((x) => counts(x.row))) {
    const part = cents(String(row.costItemId), false) * (num(itemOf(row) ?? {}, 'amountCents') < 0 ? -1 : 1)
    low += Math.min(part * (by.low - 1), part * (by.high - 1))
    high += Math.max(part * (by.low - 1), part * (by.high - 1))
  }
  // Eine Abzugszeile (CO₂, § 5a) folgt den Heizkosten ihrer Anlage: kein Faktor außerhalb dessen, was für diese gilt.
  const ofHeating = settled.filter(({ row }) => itemOf(row)?.heatingPlantId != null)
  if (ofHeating.length > 0 && records(st.rows).some((r) => (r.kind === 'co2Relief' || r.kind === 'gmodgRelief') && num(r, 'shareCents') !== 0)) {
    const whole = records(st.rows).every((r) => itemOf(r)?.heatingPlantId == null || num(r, 'shareCents') === 0 || ofHeating.some((x) => x.row === r))
    const relief = all - cents(null, false, field)
    const factors = [...ofHeating.flatMap(({ by }) => [by.low, by.high]), ...(whole ? [] : [1])].map((x) => relief * (x - 1))
    low += Math.min(...factors)
    high += Math.max(...factors)
  }
  const round = (x: number, by: number): number => Math.max(0, Math.round(x / 100 + by) * 100)
  return d.now >= round(low, -1e-4) && d.now <= round(high, 1e-4)
}

// Rumpf mit Brennstoff aus dem Vorrat (#1478): Der Verbrauch ist Rechnung plus Übertrag. Das Maß ist **0.29.0** an einem Bestand, in dem
// genau dieser Verbrauch als eine Rechnung über den Rumpf steht, ohne Vorrat. Heute sind es zwei Zeilen, dort eine: Beim Mieter macht das
// Runden höchstens 2 Cent aus. Weicht der Betrag ab, muss er deshalb zwischen denen liegen, die 0.29.0 mit so viel mehr oder weniger ausgibt
// (`extra`, am Rand zweier voller Euro 1 € Unterschied); jeder andere Euro ist ein Fehler. Nur mit einer Übertragszeile beim Mieter.
const onlyShort = new WeakSet<object>()
const mergedStockCache = new WeakMap<object, Map<number, Loose | null>>()
function mergedStock029(stock: CompareStock, c: DifferenceContext, extra = 0): Loose | null {
  const runs = mergedStockCache.get(c.all.now) ?? new Map<number, Loose | null>()
  mergedStockCache.set(c.all.now, runs)
  const known = runs.get(extra)
  if (known !== undefined) return known
  const carried = new Map<string, number>()
  for (const [key, side] of Object.entries(c.all.now)) {
    if (!key.startsWith('abrechnung/')) continue
    for (const row of landlordRowsOf(side)) {
      const m = /^stock:([^:]+:\d{4}-\d{2})/.exec(String(row.costItemId))
      if (m?.[1] !== undefined && num(row, 'shareCents') !== 0) carried.set(m[1], -num(row, 'shareCents'))
    }
  }
  let fits = carried.size > 0
  const items = (stock.costItems as readonly unknown[]).filter(isRecord)
  const changed = new Map<unknown, Loose>()
  const added: Loose[] = []
  let calendar = false
  for (const [at_, cents] of carried) {
    const [plantId, key] = at_.split(':')
    const plant = listOf(stock, 'heatingPlants').find((p) => p.id === plantId)
    const fuel = items.filter((x) => x.heatingPlantId === plantId && x.period === key && x.heatingPart === 'fuel')
    const parsed = parsePeriodKey(key)
    const objectRules = rulesOf((stock.properties ?? []).find((p) => p.id === plant?.propertyId))
    const span = plant && parsed ? periodOfKey(plant.periodStartMonth == null ? objectRules : plantRules(plant as unknown as PlantRhythm, objectRules), parsed) : null
    // Ein voller Zeitraum ohne eigene Heizperiode steht nie in einem Rumpf: Sein Vorrat zählt für das Maß nicht (`shortStockHolds` nimmt es dann nur im Rumpf).
    if (span?.short === false && plant?.periodStartMonth == null) { calendar = true; continue }
    if (span?.short !== true) { fits = false; continue }
    // Endete die Anlage im Rumpf oder ersetzte sie erst in ihm eine andere, gilt der Verbrauch nur für ihre Tage.
    const old = listOf(stock, 'heatingPlants').find((p) => p.id === plant?.replacesPlantId)?.endsOn
    const until = typeof plant?.endsOn === 'string' && plant.endsOn < span.to ? plant.endsOn : span.to
    const since = eachDay(span.from, until).find((day) => typeof old !== 'string' || day > old)
    if (since === undefined) { fits = false; continue }
    const served = { serviceFrom: since, serviceTo: until }
    // Ist hier nichts als Brennstoff gekennzeichnet, folgt der Übertrag dem Schlüssel der letzten Brennstoffrechnung davor; der Verbrauch ist dann eine
    // Rechnung mit ihren Angaben.
    const before = items.filter((x) => x.heatingPlantId === plantId && String(x.period) < String(key) && (x.heatingPart === 'fuel' || x.fuelDeliveryId != null)).sort((a, b) => (String(a.period) < String(b.period) ? 1 : -1))[0]
    const [first] = fuel
    if (first) for (const x of fuel) changed.set(x.id, { ...x, amountCents: num(x, 'amountCents') + (x === first ? cents + extra : 0), ...served })
    else if (before) added.push({ ...before, id: `verbrauch:${at_}`, period: key, heatingPart: 'fuel', fuelDeliveryId: null, amountCents: cents + extra, ...served })
    else fits = false
  }
  const result = !fits || changed.size + added.length === 0 ? null : outputsOf(asKernel(modules029), { ...stock, costItems: [...items.map((x) => changed.get(x.id) ?? x), ...added], heatingPeriodRows: [] } as unknown as CompareStock, c.asOf) as unknown as Loose
  if (result !== null && calendar) onlyShort.add(result)
  runs.set(extra, result)
  return result
}
function shortStockHolds(d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  const key = `abrechnung/${c.at.slice(c.at.indexOf('/') + 1).replace(/\.json$/, '')}`
  const m = /\.statements\[(\d+)\]\.(suggest\w+)$/.exec(d.path)
  const st = m ? records(at(c.all.now[key], '.statements'))[Number(m[1])] : undefined
  // 0.29.0 lehnte ab, weil an der Lieferung kein Leistungszeitraum steht; Rechnung oder Vorrat nennen ihn heute. Der Hinweis entfällt, und
  // wo weiter 0 dasteht, steht daneben, wie gerechnet wurde. Ein Betrag braucht das Maß unten.
  const refusal = (side: unknown): boolean => records(at(side, '.notices')).some((n) => n.code === 'prepayment.no-suggestion' && /ist eine Lieferung ohne Leistungszeitraum/.test(String(n.text)))
  // Einen Zeitraum nennt nur eine verknüpfte Rechnung oder ein am Ende gemessener Vorrat dieser Heizung. Ohne beides muss der Hinweis bleiben.
  const known = (): boolean => records(at(c.all.old[key], '.notices')).filter((n) => n.code === 'prepayment.no-suggestion').every((n) => {
    const item = (stock.costItems as readonly unknown[]).filter(isRecord).find((x) => x.id === at(n, '.subject.id'))
    return item !== undefined && (item.fuelDeliveryId != null || listOf(stock, 'heatingPeriodRows').some((r) => r.plantId === item.heatingPlantId && r.closingQuantity != null))
  })
  if (refusal(c.all.old[key]) && !refusal(c.all.now[key]) && known()) {
    if (/\.notices\{-prepayment\.no-suggestion@costItem:[^}]+\}$/.test(d.path)) return true
    if (m?.[2] === 'suggestionScaling' && st && d.old === undefined && num(st, 'suggestedMonthlyCents') === 0) return true
  }
  const measure = (extra: number): unknown => { const run = mergedStock029(stock, c, extra); return run === null || (onlyShort.has(run) && at(c.all.now[key], '.period.short') !== true) ? undefined : run[key] }
  // War nichts als Brennstoff gekennzeichnet oder die Lieferung ohne Leistungszeitraum, lehnte 0.29.0 ab; der Vorrat nennt den Verbrauch. Heute stehen dieselben Hinweise wie im Maß.
  const told = /\.notices\{([+-])(prepayment\.(?:no-suggestion|annual-assumed))@costItem:([^}#]+)\}$/.exec(d.path)
  if (told) {
    const has = (side: unknown): boolean => records(at(side, '.notices')).some((n) => n.code === told[2] && at(n, '.subject.id') === told[3])
    const declined = records(at(c.all.old[key], '.notices')).some((n) => n.code === 'prepayment.no-suggestion' && /Keine Position der Heizkosten ist als Brennstoff gekennzeichnet|ist eine Lieferung ohne Leistungszeitraum/.test(String(n.text)))
    const run = measure(0)
    return declined && run !== undefined && has(run) === (told[1] === '+') && has(c.all.now[key]) === has(run)
  }
  if (!m || !st || !records(st.rows).some((r) => r.kind === 'fuelCarry' && num(r, 'shareCents') !== 0)) return false
  const wanted = (extra: number): Loose | undefined => records(at(measure(extra), '.statements')).find((x) => x.tenancyId === st.tenancyId)
  const right = wanted(0)
  if (!right) return false
  const want = right[m[2] ?? '']
  if (typeof want !== 'number' || typeof d.now !== 'number' || want === d.now) return want === d.now && want !== 0
  // 2 Cent bei ihm sind an der ganzen Rechnung so viel mehr, wie sein Anteil kleiner ist.
  const heatingOf = (list: unknown): number => sum(records(list).filter((r) => r.category === 'Heizung und Warmwasser').map((r) => num(r, 'shareCents')))
  const all = heatingOf([...records(at(c.all.now[key], '.statements')).flatMap((x) => records(x.rows)), ...landlordRowsOf(c.all.now[key]).filter((r) => r.kind !== 'fuelCarry')])
  const extra = Math.ceil(2 * Math.max(1, all / Math.max(1, heatingOf(st.rows))))
  const [less, more] = [wanted(-extra)?.[m[2] ?? ''], wanted(extra)?.[m[2] ?? '']]
  return want > 0 && typeof less === 'number' && typeof more === 'number' && d.now >= less && d.now <= more
}

// Endete hier eine getrennte Heizperiode, und dieselbe Anlage oder ihre Folge rechnet danach nicht mehr getrennt ab (#1506): Der Vorschlag heißt nicht
// „ohne Heizung“, wo Brennstoff der Folge darin steht oder die getrennte Anlage in der Heizperiode gar nicht mehr heizte.
function includesHeating(d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  const settlement = c.all.now[`abrechnung/${c.at.slice(c.at.indexOf('/') + 1).replace(/\.json$/, '')}`]
  const plants = listOf(stock, 'heatingPlants')
  const apart = records(at(settlement, '.separateHeating'))
  const items = (stock.costItems as readonly unknown[]).filter(isRecord)
  const included = apart.every((x) => {
    const line = new Set([x.plantId])
    for (let more = true; more;) { more = false; for (const p of plants) if (line.has(p.replacesPlantId) && !line.has(p.id)) { line.add(p.id); more = true } }
    const fuel = new Set(items.filter((i) => line.has(i.heatingPlantId) && (i.heatingPart ?? 'fuel') === 'fuel').map((i) => i.id))
    const here = sum(records(at(settlement, '.statements')).flatMap((st) => records(st.rows)).filter((r) => fuel.has(r.costItemId)).map((r) => num(r, 'shareCents')))
    const ended = plants.find((p) => p.id === x.plantId)?.endsOn
    return here > 0 || (typeof ended === 'string' && ended < String(at(x, '.period.from')) && line.size > 1)
  })
  if (apart.length === 0 || !included) return false
  // Der Heizteil des Vorschlags: derselbe, als hätte es die beendete getrennte Abrechnung nie gegeben.
  if (d.path.endsWith('.suggestedHeatingMonthlyCents')) {
    const never = { ...stock, heatingPlants: plants.map((p) => (apart.some((x) => x.plantId === p.id) ? { ...p, separateSettlement: false, separateSpans: [] } : p)) } as unknown as CompareStock
    return typeof d.now === 'number' && at(currentOutputs(never, { asOf: c.asOf })[c.at], c.inner) === d.now
  }
  return d.now === !d.path.endsWith('.suggestionWithoutHeating')
}

// Zwei Heizungen im Rumpf, einer fehlt am Brennstoff der Leistungszeitraum (#1572): Das Vorjahr steht nur für sie. 0.29.0 setzte für den Brennstoff beider das
// Vorjahr aller ein. Hat die ohne Zeitraum darin keinen Brennstoff, gibt es keinen Vorschlag. Sonst ist das Maß **0.29.0** mit ihren
// Rechnungen in der Höhe, die hochgerechnet ihr Vorjahr ergibt, und dem Zeitraum der anderen. Nur ohne Vorrat und eigene Heizperioden.
// Tage des Jahres ab `last`, an denen keine der `priced` heizte.
const idleDays = (plants: readonly Loose[], priced: readonly Loose[], last: string): number => {
  const [y, m] = [Number(last.slice(0, 4)), Number(last.slice(5, 7))]
  return eachDay(`${last}-01`, new Date(Date.UTC(y + 1, m - 1, 0)).toISOString().slice(0, 10)).filter((day) => !priced.some((p) => {
    const prev = plants.find((q) => q.id === p.replacesPlantId)?.endsOn
    return !(typeof prev === 'string' && day <= prev) && !(typeof p.endsOn === 'string' && day > p.endsOn)
  })).length
}
const linesCache = new WeakMap<object, Map<string, Loose>>()
function otherLine(issue: 1571 | 1572, d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  const key = `abrechnung/${c.at.slice(c.at.indexOf('/') + 1).replace(/\.json$/, '')}`
  const [old, now] = [c.all.old[key], c.all.now[key]]
  const plants = listOf(stock, 'heatingPlants')
  const period = String(at(now, '.period.key'))
  // Eigene Heizperioden nur, wenn sie genau dieser Zeitraum sind.
  const heating = records(at(now, '.heatingPeriods'))
  const sameHeating = heating.length > 0 && heating.every((x) => at(x, '.period.from') === at(now, '.period.from') && at(x, '.period.to') === at(now, '.period.to'))
  // Die getrennte Heizkostenabrechnung kennt nur ihre Anlage (#1575).
  const apart = at(now, '.scope.kind') === 'heating' ? at(now, '.scope.plantId') : undefined
  if (at(now, '.period.short') !== true || (apart === undefined ? at(now, '.scope') !== undefined || (plants.some((p) => p.periodStartMonth != null) && (issue !== 1571 || !sameHeating)) : issue !== 1571)) return false
  const rootOf = (id: unknown): unknown => { const prev = plants.find((p) => p.id === id)?.replacesPlantId; return prev == null ? id : rootOf(prev) }
  const fuel = (stock.costItems as readonly unknown[]).filter(isRecord).filter((x) => x.category === 'Heizung und Warmwasser' && x.heatingPart === 'fuel' && plants.some((p) => p.id === x.heatingPlantId) && (apart === undefined || x.heatingPlantId === apart))
  // Was eine Anlage aus ihrem Vorrat verbraucht hat, gilt für den ganzen Zeitraum.
  const carried = new Map<unknown, number>()
  const rows = new Map([...landlordRowsOf(now), ...records(at(now, '.statements')).flatMap((x) => records(x.rows))].map((r) => [r.costItemId, r] as const))
  for (const r of rows.values()) { const x = /^stock:([^:]+):[^:]+:(?:in|out)$/.exec(String(r.costItemId)); if (x) carried.set(x[1], (carried.get(x[1]) ?? 0) + num(r, 'totalCents')) }
  const span = { serviceFrom: at(now, '.period.from'), serviceTo: at(now, '.period.to') }
  const here = fuel.filter((x) => x.period === period).map((x) => (carried.has(x.heatingPlantId) ? { ...x, ...span } : x))
  const last = [...new Set(fuel.map((x) => String(x.period)))].filter((x) => x < period).sort().at(-1)
  const amount = (list: readonly Loose[]): number => sum(list.map((x) => num(x, 'amountCents')))
  const before = (line: unknown): number => amount(fuel.filter((x) => x.period === last && rootOf(x.heatingPlantId) === line))
  const bare = [...new Set(here.filter((x) => x.serviceFrom == null || x.serviceTo == null).map((x) => rootOf(x.heatingPlantId)))]
  const others = new Set(fuel.map((x) => rootOf(x.heatingPlantId)))
  if (bare.length === 0 || (issue === 1572 && others.size < 2)) return false
  const refusal = (x: unknown): Loose | undefined => records(at(x, '.notices')).find((n) => n.code === 'prepayment.no-suggestion' && /ist eine Lieferung ohne Leistungszeitraum/.test(String(n.text)))
  const m = /\.statements\[(\d+)\]\.(suggest\w+)$/.exec(d.path)
  const st = m ? records(at(now, '.statements'))[Number(m[1])] : undefined
  // Nach einem Tausch steht das Vorjahr nur dann für ein Jahr, wenn an jedem Tag bis auf sieben eine Anlage heizte, die darin Brennstoff hat (#1571).
  const gap = (line: unknown): boolean => before(line) !== 0 && last !== undefined && idleDays(plants, plants.filter((p) => rootOf(p.id) === line && fuel.some((x) => x.period === last && x.heatingPlantId === p.id)), last) > 7
  const missing = (line: unknown): boolean => (issue === 1571 ? gap(line) : before(line) === 0)
  if (issue === 1571 && !bare.some(missing)) return false
  if (bare.some(missing)) {
    const named = here.find((x) => x.id === at(refusal(now), '.subject.id'))
    if (refusal(old) !== undefined || !named || named.serviceFrom != null || !missing(rootOf(named.heatingPlantId))) return false
    return m ? st !== undefined && num(st, 'suggestedMonthlyCents') === 0 && st.suggestionScaling === undefined && d.now === (m[2] === 'suggestedMonthlyCents' ? 0 : undefined)
      : /\.notices\{-prepayment\./.test(d.path) || d.path.endsWith(`{+prepayment.no-suggestion@costItem:${String(named.id)}}`)
  }
  const dated = here.filter((x) => !bare.includes(rootOf(x.heatingPlantId)))
  const [from, to] = [dated.map((x) => String(x.serviceFrom)).sort()[0], dated.map((x) => String(x.serviceTo)).sort().at(-1)]
  if (!m || !st || from === undefined || to === undefined || dated.some((x) => x.serviceFrom !== from || x.serviceTo !== to)) return false
  // Misst eine der anderen ihren Vorrat, steht im Maß statt der Bestandsrechnung ihr Betrag an der Rechnung.
  if ([...carried.keys()].some((id) => bare.includes(rootOf(id)) || !dated.some((x) => x.heatingPlantId === id)) || (carried.size > 0 && c.snapshot !== undefined)) return false
  const measured: CompareStock = carried.size === 0 ? stock : { ...stock, heatingPeriodRows: listOf(stock, 'heatingPeriodRows').filter((r) => !carried.has(r.plantId)) } as unknown as CompareStock
  const runs = linesCache.get(c.all.now) ?? new Map<string, Loose>()
  linesCache.set(c.all.now, runs)
  const wanted = (extra: number): unknown => {
    const name = `${key}|${extra}`
    const run = runs.get(name) ?? run029With(measured, c, (x) => {
      const line = rootOf(x.heatingPlantId)
      if (!here.some((y) => y.id === x.id)) return x
      if (!bare.includes(line)) return { ...x, ...(carried.has(x.heatingPlantId) ? span : {}), amountCents: num(x, 'amountCents') + extra + (dated.find((y) => y.heatingPlantId === x.heatingPlantId)?.id === x.id ? carried.get(x.heatingPlantId) ?? 0 : 0) }
      const all = amount(here.filter((y) => rootOf(y.heatingPlantId) === line))
      return { ...x, amountCents: Math.round((num(x, 'amountCents') * before(line) * degreesOf(eachDay(from, to))) / all / 1000), serviceFrom: from, serviceTo: to }
    })
    runs.set(name, run)
    return records(at(run[key], '.statements')).find((x) => x.tenancyId === st.tenancyId)?.[m[2] ?? '']
  }
  const want = wanted(0)
  if (want === d.now) return true
  const [low, high] = [wanted(-5), wanted(5)]
  return typeof d.now === 'number' && typeof low === 'number' && typeof high === 'number' && d.now >= low && d.now <= high
}

// Positionen des Vorjahrs, die nach einem Tausch nicht mehr zählen (#1571, #1575): auch eine Wartung, wenn die Anlagen mit Kosten darin zusammen kein Jahr
// heizten. Das Maß ist **0.29.0** ohne diese Beträge.
const droppedCache = new WeakMap<object, Map<string, Loose | null>>()
function lastYearDropped(d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  const key = `abrechnung/${c.at.slice(c.at.indexOf('/') + 1).replace(/\.json$/, '')}`
  const now = c.all.now[key]
  const m = /\.statements\[(\d+)\]\.(suggest\w+)$/.exec(d.path)
  const st = m ? records(at(now, '.statements'))[Number(m[1])] : undefined
  if (!m || !st || at(now, '.period.short') !== true) return false
  const runs = droppedCache.get(c.all.now) ?? new Map<string, Loose | null>()
  droppedCache.set(c.all.now, runs)
  let run = runs.get(key)
  if (run === undefined) {
    const plants = listOf(stock, 'heatingPlants')
    const apart = at(now, '.scope.kind') === 'heating' ? at(now, '.scope.plantId') : undefined
    const rootOf = (id: unknown): unknown => { const prev = plants.find((p) => p.id === id)?.replacesPlantId; return prev == null ? id : rootOf(prev) }
    const items = (stock.costItems as readonly unknown[]).filter(isRecord).filter((x) => x.category === HEATING_CATEGORY && x.heatingPlantId != null && (apart === undefined || x.heatingPlantId === apart))
    const last = items.map((x) => String(x.period)).filter((x) => x < String(at(now, '.period.key'))).sort().at(-1)
    const dropped = new Set(last === undefined ? [] : [...new Set(items.map((x) => rootOf(x.heatingPlantId)))].flatMap((line) => {
      const mine = items.filter((x) => x.period === last && rootOf(x.heatingPlantId) === line)
      const swapped = plants.some((p) => rootOf(p.id) === line && p.replacesPlantId != null)
      return swapped && mine.length > 0 && idleDays(plants, plants.filter((p) => mine.some((x) => x.heatingPlantId === p.id)), last) > 7 ? mine.map((x) => x.id) : []
    }))
    run = dropped.size === 0 ? null : run029With(stock, c, (x) => (dropped.has(x.id) ? { ...x, amountCents: 0 } : x))
    runs.set(key, run)
  }
  return run !== null && records(at(run[key], '.statements')).find((x) => x.tenancyId === st.tenancyId)?.[m[2] ?? ''] === d.now
}

// Eigene Heizperiode, Tausch vor dem Rumpf, am Brennstoff fehlt der Leistungszeitraum (#1571): 0.29.0 kannte dort nur das Vorjahr der neuen Anlage und
// schlug nichts vor. Das Maß ist **0.29.0** mit dem Vorjahr der ganzen Folge an der Anlage, die im Rumpf heizt.
const chainCache = new WeakMap<object, Map<string, Loose | null>>()
function chainYear(d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  const key = `abrechnung/${c.at.slice(c.at.indexOf('/') + 1).replace(/\.json$/, '')}`
  const now = c.all.now[key]
  const declined = (side: unknown): boolean => records(at(side, '.notices')).some((n) => n.code === 'prepayment.no-suggestion' && /ist eine Lieferung ohne Leistungszeitraum/.test(String(n.text)))
  if (at(now, '.period.short') !== true || at(now, '.scope') !== undefined || !declined(c.all.old[key]) || declined(now)) return false
  const runs = chainCache.get(c.all.now) ?? new Map<string, Loose | null>()
  chainCache.set(c.all.now, runs)
  let run = runs.get(key)
  if (run === undefined) {
    const plants = listOf(stock, 'heatingPlants')
    const start = String(at(now, '.period.from'))
    const after = (id: unknown): unknown => { const next = plants.find((p) => p.id === id && typeof p.endsOn === 'string' && p.endsOn < start) && plants.find((p) => p.replacesPlantId === id); return next ? after(next.id) : id }
    const moved = (x: Loose): boolean => x.category === HEATING_CATEGORY && String(x.period) < String(at(now, '.period.key')) && after(x.heatingPlantId) !== x.heatingPlantId
    const own = plants.length > 0 && plants.every((p) => p.periodStartMonth != null)
    run = !own || !(stock.costItems as readonly unknown[]).filter(isRecord).some(moved) ? null : run029With(stock, c, (x) => (moved(x) ? { ...x, heatingPlantId: after(x.heatingPlantId) } : x))
    runs.set(key, run)
  }
  if (run === null) return false
  const told = /\.notices\{([+-])(prepayment\.[\w-]+)@costItem:([^}#]+)\}$/.exec(d.path)
  if (told) {
    const has = (side: unknown): boolean => records(at(side, '.notices')).some((n) => n.code === told[2] && at(n, '.subject.id') === told[3])
    return has(now) === (told[1] === '+') && has(run[key]) === has(now)
  }
  const m = /\.statements\[(\d+)\]\.(suggest\w+)$/.exec(d.path)
  const st = m ? records(at(now, '.statements'))[Number(m[1])] : undefined
  return st !== undefined && records(at(run[key], '.statements')).find((x) => x.tenancyId === st.tenancyId)?.[m?.[2] ?? ''] === d.now
}

// Verknüpfte Lieferung ohne „Brennstoff/Energie“ im Rumpf (#1576). Das Maß: derselbe Bestand mit dieser Angabe. Dort muss dieselbe Stelle mit 0.29.0
// übereinstimmen oder von einem anderen Eintrag erklärt sein.
const linkedCache = new WeakMap<object, ReadonlySet<string> | null>()
function linkedFuel(d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  if (at(c.all.now[`abrechnung/${c.at.slice(c.at.indexOf('/') + 1).replace(/\.json$/, '')}`], '.period.short') !== true) return false
  let open = linkedCache.get(c.all.now)
  if (open === undefined) {
    const linked = (x: Loose): boolean => x.category === HEATING_CATEGORY && x.fuelDeliveryId != null && x.heatingPart !== 'fuel'
    const mark = (x: Loose): Loose => (linked(x) ? { ...x, heatingPart: 'fuel' } : x)
    const items = (stock.costItems as readonly unknown[]).filter(isRecord)
    if (!items.some(linked)) open = null
    else {
      const before = run029With(stock, c, mark)
      const after = Object.fromEntries(Object.entries(c.all.now).filter(([key]) => key in before))
      open = new Set(judge('kern029', { ...stock, costItems: items.map(mark) } as unknown as CompareStock, before, after, c.asOf, c.snapshot ?? null).unexplained.map((x) => x.path))
    }
    linkedCache.set(c.all.now, open)
  }
  return open !== null && !open.has(d.path)
}

// Tausch im Rumpf mit eigener Heizperiode, ohne eingetragenen Nachfolger oder neben einer Anlage im Kalenderjahr (#1577): 0.29.0 rechnete den Brennstoff
// jeder Anlage für sich aufs Jahr. Das Maß ist **0.29.0** mit dem Zeitraum beider an jeder Rechnung.
const pairedCache = new WeakMap<object, Loose | null>()
function pairedSwap(d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  const key = `abrechnung/${c.at.slice(c.at.indexOf('/') + 1).replace(/\.json$/, '')}`
  const now = c.all.now[key]
  const m = /\.statements\[(\d+)\]\.(suggest\w+)$/.exec(d.path)
  const st = m ? records(at(now, '.statements'))[Number(m[1])] : undefined
  if (!m || !st || at(now, '.scope') !== undefined) return false
  let run = pairedCache.get(c.all.now)
  if (run === undefined) {
    const plants = listOf(stock, 'heatingPlants')
    const fuel = (stock.costItems as readonly unknown[]).filter(isRecord).filter((x) => x.period === at(now, '.period.key') && x.category === HEATING_CATEGORY && (x.heatingPart === 'fuel' || x.fuelDeliveryId != null))
    const [from, to] = [fuel.map((x) => String(x.serviceFrom)).sort()[0] ?? '', fuel.map((x) => String(x.serviceTo)).sort().at(-1) ?? '']
    const swapped = plants.some((p) => p.periodStartMonth != null) && plants.some((p) => typeof p.endsOn === 'string' && p.endsOn >= from && p.endsOn < to
      && (!plants.some((q) => q.replacesPlantId === p.id) || plants.some((q) => q.replacesPlantId === p.id && (q.periodStartMonth == null) !== (p.periodStartMonth == null))))
    const dated = fuel.length > 1 && fuel.every((x) => x.serviceFrom != null && x.serviceTo != null) && listOf(stock, 'heatingPeriodRows').length === 0
      && eachDay(from, to).every((day) => fuel.some((x) => String(x.serviceFrom) <= day && day <= String(x.serviceTo)))
    run = !swapped || !dated ? null : run029With(stock, c, (x) => (fuel.some((y) => y.id === x.id) ? { ...x, serviceFrom: from, serviceTo: to } : x))
    pairedCache.set(c.all.now, run)
  }
  return run !== null && records(at(run[key], '.statements')).find((x) => x.tenancyId === st.tenancyId)?.[m[2] ?? ''] === d.now
}

// Getrennte Heizkostenabrechnung einer Anlage, die im Rumpf nicht an jedem Tag heizt (#1500): kein Vorschlag, und der Hinweis nennt jeden, der keinen bekommt.
function apartShort(d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  const settlement = c.all.now[`abrechnung/${c.at.slice(c.at.indexOf('/') + 1).replace(/\.json$/, '')}`]
  const m = /\.statements\[(\d+)\]\.(suggest\w+)$/.exec(d.path)
  const named = m ? [records(at(settlement, '.statements'))[Number(m[1])]] : namedIn(d, settlement, 'prepayment.no-suggestion', REFUSED)
  const plants = listOf(stock, 'heatingPlants')
  const plant = plants.find((p) => p.id === at(settlement, '.scope.plantId'))
  const before = plants.find((p) => p.id === plant?.replacesPlantId)
  if (at(settlement, '.scope.kind') !== 'heating' || at(settlement, '.period.short') !== true || !plant || named.length === 0) return false
  const heats = (day: string): boolean => !(typeof before?.endsOn === 'string' && day <= before.endsOn) && !(typeof plant.endsOn === 'string' && day > plant.endsOn)
  return !eachDay(String(at(settlement, '.period.from')), String(at(settlement, '.period.to'))).every(heats)
    && named.every((st) => st !== undefined && num(st, 'suggestedMonthlyCents') === 0 && st.suggestionScaling === undefined && refusalTold(settlement, st, new Set([1500])))
    && (!m || d.now === (m[2] === 'suggestedMonthlyCents' ? 0 : undefined))
}

// Etagenheizung im Rumpf (#1504): Der Mieter trägt eine Position seiner Anlage ohne Angabe und keine Rechnung als Brennstoff; dann kein Vorschlag.
function shortUnmarked(d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  const settlement = c.all.now[`abrechnung/${c.at.slice(c.at.indexOf('/') + 1).replace(/\.json$/, '')}`]
  const m = /\.statements\[(\d+)\]\.(suggest\w+)$/.exec(d.path)
  const named = m ? [records(at(settlement, '.statements'))[Number(m[1])]] : namedIn(d, settlement, 'prepayment.no-suggestion', REFUSED)
  const items = (stock.costItems as readonly unknown[]).filter(isRecord)
  return at(settlement, '.period.short') === true && named.length > 0 && named.every((st) => {
    if (!st) return false
    const own = records(st.rows).flatMap((r) => items.filter((x) => x.id === r.costItemId && x.heatingPlantId != null && num(r, 'shareCents') !== 0))
    const plants = listOf(stock, 'heatingPlants')
    const rootOf = (id: unknown): unknown => { const prev = plants.find((p) => p.id === id)?.replacesPlantId; return prev == null ? id : rootOf(prev) }
    // Je Heizung: Eine zweite, zu der sein Brennstoff gekennzeichnet ist, hilft der ersten nicht. Eine verknüpfte Lieferung ist Brennstoff (#1576).
    const fuel = (x: Loose): boolean => x.heatingPart === 'fuel' || x.fuelDeliveryId != null
    return [...new Set(own.map((x) => rootOf(x.heatingPlantId)))].map((line) => own.filter((x) => rootOf(x.heatingPlantId) === line))
      .some((line) => line.some((x) => x.heatingPart == null && !fuel(x)) && sum(line.filter(fuel).map((x) => num(x, 'amountCents'))) <= 0)
      && num(st, 'suggestedMonthlyCents') === 0 && st.suggestionScaling === undefined && refusalTold(settlement, st, new Set([1504]))
  }) && (!m || d.now === (m[2] === 'suggestedMonthlyCents' ? 0 : undefined))
}

// Rumpf mit teils gekennzeichnetem Brennstoff (#1551): Der Hinweis nennt eine Heizposition einer Anlage ohne Angabe und mit Betrag über 0,
// daneben ist Brennstoff mit Betrag über 0 gekennzeichnet, und jeder Genannte trägt die Position und bekommt einen Vorschlag. Kein Betrag ändert sich damit.
const ASSUMED = /^„.+“ \(.+ €\) hat keine Angabe, ob es Brennstoff ist\. Für den Vorschlag der Vorauszahlung von (.+?) rechnet Mietfuchs /
// Dieselbe Lage ohne Leistungszeitraum: Der Betrag steht nicht im Vorschlag oder nur mit dem der vorigen Abrechnung; auch an einer Wartung.
const UNDATED = /^An „.+“ \(.+ €\) (?:fehlen die Angabe, ob es Brennstoff ist, und der|fehlt der) Leistungszeitraum\. Im Vorschlag der Vorauszahlung für (.+?) (?:ist der Betrag|sind die Beträge|steckt) /
function partAssumed(d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  const settlement = c.all.now[`abrechnung/${c.at.slice(c.at.indexOf('/') + 1).replace(/\.json$/, '')}`]
  const id = /@costItem:([^}#]+)(?:#\d+)?\}$/.exec(d.path)?.[1]
  const items = (stock.costItems as readonly unknown[]).filter(isRecord)
  const item = items.find((x) => x.id === id)
  const text = String(records(at(settlement, '.notices')).find((n) => n.code === 'prepayment.heating-part-assumed' && isRecord(n.subject) && n.subject.id === id)?.text)
  const undated = text.startsWith('An ')
  const open = item?.heatingPart == null
  const named = namedIn(d, settlement, 'prepayment.heating-part-assumed', undated ? UNDATED : ASSUMED)
  return d.old === undefined && item !== undefined && item.category === HEATING_CATEGORY && item.heatingPart !== 'fuel' && num(item, 'amountCents') > 0
    && (undated ? item.serviceFrom == null && text.includes('fehlen die Angabe') === (open && item.heatingPlantId != null) : open && item.heatingPlantId != null)
    && (items.some((x) => x.category === HEATING_CATEGORY && (x.heatingPart === 'fuel' || x.fuelDeliveryId != null) && num(x, 'amountCents') > 0) || (undated && listOf(stock, 'heatingPeriodRows').length > 0))
    && named.length > 0 && named.every((st) => num(st, 'suggestedMonthlyCents') > 0 && records(st.rows).some((r) => r.costItemId === id))
}

// Position ohne Angabe neben dem Brennstoffvorrat (#1557): Der Hinweis nennt genau die Positionen einer Anlage und Heizperiode mit Umlageschlüssel,
// Betrag über 0 und ohne Angabe, und daneben ist dort kein Brennstoff gekennzeichnet. `previous`: Dann steht der Schlüssel in einer früheren.
const listed = (names: readonly string[]): string => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} und ${names.at(-1)}`)
function unmarkedNamed(notice: Loose, stock: CompareStock, previous: boolean, keyless = false): boolean {
  const plantId = isRecord(notice.subject) && notice.subject.kind === 'heatingCosts' ? notice.subject.id : undefined
  const plant = listOf(stock, 'heatingPlants').find((p) => p.id === plantId)
  if (plant === undefined || plant.method === 'self' || plant.method === 'service' || notice.level !== (previous ? 'warning' : 'error')) return false
  const items = listOf(stock, 'costItems').filter((x) => x.category === HEATING_CATEGORY && stockKeysOf('manual').includes(String(x.key)))
  const mine = items.filter((x) => x.heatingPlantId === plantId)
  return [...new Set(mine.map((x) => String(x.period)))].some((period) => {
    const here = mine.filter((x) => String(x.period) === period)
    const open = here.filter((x) => x.heatingPart == null && x.fuelDeliveryId == null && num(x, 'amountCents') > 0)
    const earlier = items.some((x) => String(x.period) < period && (x.heatingPart === 'fuel' || x.fuelDeliveryId != null))
    return open.length > 0 && !here.some((x) => x.heatingPart === 'fuel' || x.fuelDeliveryId != null) && (!previous || earlier || keyless)
      && String(notice.text).includes(`: An ${listed(open.map((x) => `„${String(x.description)}“`))} fehlt die Angabe, ob es Brennstoff ist${previous ? ', und in dieser Heizperiode ist keine Brennstoffrechnung gekennzeichnet.' : '.'}`)
  })
}
const settlementsOf = (c: DifferenceContext): { now: Loose[], old: Loose[] } => {
  const key = `abrechnung/${c.at.slice(c.at.indexOf('/') + 1).replace(/\.json$/, '')}`
  return { now: records(at(c.all.now[key], '.notices')), old: records(at(c.all.old[key], '.notices')) }
}
const sameSubject = (a: Loose, b: Loose): boolean => JSON.stringify(a.subject) === JSON.stringify(b.subject)
const STOCK_NOTICE = /^\.(?:json\.)?notices\{([+-])fuel\.[a-z-]+@heatingCosts:([^}#]+)(?:#\d+)?\}$/
// Statt der Warnung von 0.29.0, es gebe keinen Schlüssel, steht an derselben Anlage der Fehler. Er macht das Blatt zum Entwurf; die Zahl der Fehler
// im Export wächst genau um diese. Kein Betrag ist gedeckt.
const keylessBefore = (n: Loose, { now, old }: { now: Loose[], old: Loose[] }): boolean =>
  old.some((o) => o.code === 'fuel.manual-by-delivery' && sameSubject(o, n) && String(o.text).includes('Für den Verbrauch aus dem Vorrat gibt es keinen Schlüssel'))
    && !now.some((x) => x.code === 'fuel.manual-by-delivery' && sameSubject(x, n))
function stockUnmarked(d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  const { now, old } = settlementsOf(c)
  const added = now.filter((n) => n.code === 'fuel.stock-unmarked')
  const replaces = (n: Loose): boolean => unmarkedNamed(n, stock, false) && keylessBefore(n, { now, old })
  if (added.length === 0 || !added.every(replaces)) return false
  const errors = (list: readonly Loose[]): number => list.filter((n) => n.level === 'error').length
  if (c.inner === '.json.draft') return d.old === false && d.now === true && errors(old) === 0
  if (c.inner === '.json.errors.length') return d.old === errors(old) && d.now === errors(now) && errors(now) === errors(old) + added.length
  // Der Export zählt die Fehler auf: dieselben wie vorher und die neuen, nur an anderer Stelle.
  const place = /^\.json\.errors\[(\d+)\](\.code)?$/.exec(c.inner)
  if (place) {
    const codes = (list: readonly Loose[]): string[] => list.filter((n) => n.level === 'error').map((n) => String(n.code))
    // Ein ganzer Fehler (Kennung und Titel) ist der Hinweis an dieser Stelle; er kommt dazu, keiner fällt weg.
    const notice = now.filter((n) => n.level === 'error')[Number(place[1])]
    if (place[2] === undefined && !(d.old === undefined && isRecord(d.now) && Object.keys(d.now).length === 2 && d.now.title === notice?.title)) return false
    return codes(now)[Number(place[1])] === (isRecord(d.now) ? d.now.code : d.now) && JSON.stringify([...codes(old), ...added.map((n) => String(n.code))].sort()) === JSON.stringify(codes(now).sort())
  }
  const m = STOCK_NOTICE.exec(c.inner)
  return m !== null && added.some((n) => isRecord(n.subject) && n.subject.id === m[2]) && (m[1] === '+' ? d.old === undefined : d.now === undefined)
}
// Die Warnung zur Position ohne Angabe: Der Schlüssel steht in einer früheren Heizperiode, oder sie tritt bei leerem Vorrat am Ende an die Stelle
// der Warnung von 0.29.0, es gebe keinen (dann stimmt der Betrag, `keyless`).
function stockUnlinked(d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  const { now, old } = settlementsOf(c)
  const [, sign, plantId] = STOCK_NOTICE.exec(c.inner) ?? []
  const at = (list: readonly Loose[]): Loose[] => list.filter((n) => n.code === 'fuel.stock-unlinked' && isRecord(n.subject) && n.subject.id === plantId)
  const added = at(now)
  const emptied = listOf(stock, 'heatingPeriodRows').some((r) => r.plantId === plantId && r.closingQuantity === 0)
  const keyless = emptied && added.every((n) => keylessBefore(n, { now, old }))
  return at(old).length === 0 && added.length > 0 && added.every((n) => unmarkedNamed(n, stock, true, keyless)) && (sign === '+' ? d.old === undefined : d.now === undefined && keyless)
}

// Ein Lauf von **0.29.0** an einem berichtigten Bestand als Maß.
function run029With(stock: CompareStock, c: DifferenceContext, item: (x: Loose) => Loose | Loose[], more: (x: Loose) => Loose = (x) => x): Loose {
  const refused = halfRefused(stock, c)
  const delivery = (x: Loose): Loose => more(refused.has(String(x.id)) ? { ...x, gridFeeCents: 0, bioCostCents: 0 } : x)
  const snapshot = c.snapshot as unknown as Loose | undefined
  if (snapshot === undefined) return outputsOf(asKernel(modules029), { ...stock, costItems: (stock.costItems as readonly unknown[]).filter(isRecord).flatMap(item), fuelDeliveries: listOf(stock, 'fuelDeliveries').map(delivery) } as unknown as CompareStock, c.asOf) as unknown as Loose
  // Ein mitgeschriebener Aufruf hat nur den Schnappschuss seiner Abrechnung.
  const changed = { ...snapshot, costItems: records(snapshot.costItems).flatMap(item), ...(Array.isArray(snapshot.heatingParts) ? { heatingParts: records(snapshot.heatingParts).map((x) => ({ ...x, items: records(x.items).flatMap(item) })) } : {}),
    ...(isRecord(snapshot.fuel) ? { fuel: { ...snapshot.fuel, deliveries: records(snapshot.fuel.deliveries).map(delivery) } } : {}) }
  return Object.fromEntries(Object.keys(c.all.now).filter((key) => key.startsWith('abrechnung/')).map((key) => [key, settle029.computeSettlement(changed as unknown as Snapshot)]))
}
// Außer den genannten Feldern und den Hinweisen muss die ganze Ausgabe gleich sein und die gemeldete Stelle selbst auch, der Vorschlag eingeschlossen.
function matchesRun(d: Difference, run: Loose, c: DifferenceContext, apart?: RegExp, place = true): boolean {
  // Der Schlüssel der ganzen Ausgabe ist '': Ein Muster, das ihn trifft, ließe von beiden Seiten nichts übrig.
  const amounts = (side: unknown): string => JSON.stringify(side, (key, value: unknown) => (key !== '' && (apart?.test(key) || HALF_FIELDS.test(key) && (halfCache.get(c.all.now)?.size ?? 0) > 0) || /^(?:suggest\w+|notices|warnings|letters|legalBasis)$/.test(key) ? undefined : value))
  if (!(c.at in run)) return false
  const side = withRestCents(run[c.at], c.all.now[c.at])
  return amounts(side) === amounts(c.all.now[c.at]) && (!place || JSON.stringify(at(side, c.inner)) === JSON.stringify(at(c.all.now[c.at], c.inner)))
}
// Netzentgelte und Biobrennstoff einer Lieferung, die in den Brennstoffkosten keinen Platz haben (#1624): Das Maß ist 0.29.0 ohne sie (0 €). Welche das
// sind, sagt der Fehler von heute, und er muss stimmen: Ganz und mit den CO₂-Kosten liegen sie über den Positionen, die 0.29.0 oder heute zählt.
const HALF_FIELDS = /^(?:refused|refusedVacant|landlordGridFeeCents|landlordBioCents|gridFeeCents|bioCostCents)$/
const HALF_FLAT_FIELDS = /^(?:refused|refusedVacant|landlordGridFeeCents|landlordBioCents|gridFeeCents|bioCostCents|tenantCents)$/
const halfCache = new WeakMap<object, ReadonlySet<string>>()
function halfRefused(stock: CompareStock, c: DifferenceContext): ReadonlySet<string> {
  const known = halfCache.get(c.all.now)
  if (known !== undefined) return known
  const items = (c.snapshot === undefined ? (stock.costItems as readonly unknown[]).filter(isRecord) : records(at(c.snapshot, '.costItems'))).filter((x) => x.heatingPlantId != null)
  const deliveries = c.snapshot === undefined ? listOf(stock, 'fuelDeliveries') : records(at(c.snapshot, '.fuel.deliveries'))
  const refused = new Set<string>()
  for (const [key, x] of Object.entries(c.all.now).filter(([k]) => k.startsWith('abrechnung/'))) for (const n of records(at(x, '.notices')).filter((y) => y.code === 'co2.half-split-exceeds')) {
    const plantId = String(at(n, '.subject.id'))
    for (const h of records(at(x, '.heating')).filter((y) => String(y.plantId) === plantId)) {
      const listed = new Set(records(at(h, '.fuel.deliveries')).map((y) => String(y.deliveryId)))
      const unit = stock.units.find((u) => String(n.text).includes(`die Wohnung ${u.name} (`))
      const mine = deliveries.filter((y) => String(y.plantId) === plantId && listed.has(String(y.id)) && (unit === undefined || y.unitId === unit.id))
      const pot = items.filter((y) => String(y.heatingPlantId) === plantId && String(y.period) === String(h.period) && (unit === undefined || y.directUnitId === unit.id))
      const marked = pot.filter((y) => y.heatingPart === 'fuel' || y.fuelDeliveryId != null)
      const base = marked.length > 0 && unit === undefined ? marked : pot.filter((y) => y.heatingPart == null || y.heatingPart === 'fuel' || y.fuelDeliveryId != null)
      const need = sum(mine.map((y) => Number(y.gridFeeCents ?? 0) + Number(y.bioCostCents ?? 0) + Number(y.co2CostCents ?? 0)))
      if (need > Math.max(0, sum(base.map((y) => num(y, 'amountCents'))))) for (const y of mine) refused.add(String(y.id))
    }
  }
  halfCache.set(c.all.now, refused)
  return refused
}
const halfRunCache = new WeakMap<object, Loose>()
function halfExceeds(d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  if (halfRefused(stock, c).size === 0) return false
  if (/\.notices\{/.test(d.path)) return /\{\+co2\.half-split-exceeds(?:@|\}|#)/.test(d.path)
  let run = halfRunCache.get(c.all.now)
  if (run === undefined) halfRunCache.set(c.all.now, run = run029With(stock, c, (x) => x))
  // Der Export von heute ohne den neuen Fehler und, wenn es der einzige ist, ohne die Kennzeichnung als Entwurf; beides muss zu den Hinweisen passen.
  const DRAFT = 'Entwurf, nicht versenden: Diese Abrechnung enthält Angaben, die sich widersprechen.\r\n'
  const settlement = c.all.now[`abrechnung/${c.at.slice(c.at.indexOf('/') + 1).replace(/\.json$/, '')}`]
  const full = c.all.now[c.at]
  const errors = records(at(full, '.json.errors'))
  let now = full
  if (isRecord(full) && isRecord(full.json) && errors.length > 0) {
    const codes = records(at(settlement, '.notices')).filter((n) => n.level === 'error').map((n) => String(n.code))
    if (JSON.stringify(errors.map((e) => String(e.code)).sort()) !== JSON.stringify(codes.sort()) || full.json.draft !== true) return false
    const left = errors.filter((e) => e.code !== 'co2.half-split-exceeds')
    now = { ...full, json: { ...full.json, errors: left, draft: left.length > 0 }, csv: left.length > 0 ? full.csv : String(full.csv).replace(DRAFT, '') }
  }
  // Den Teil des Mieters an den CO₂-Kosten einer Etagenheizung weist Mietfuchs seit #1455 anders aus; dafür steht ein eigener Eintrag.
  const flat = listOf(stock, 'heatingPlants').some((p) => p.supply === 'perUnit')
  if (flat && /\.tenantCents$/.test(d.path)) return false
  if (!matchesRun(d, run, { ...c, all: { ...c.all, now: { ...c.all.now, [c.at]: now } } }, flat ? HALF_FLAT_FIELDS : HALF_FIELDS, false)) return false
  if (/\.halfSplit\.refused$/.test(d.path)) return d.old === undefined && (d.now === 'all' || (d.now === 'some' && flat))
  // Der Ausweis nennt als getragen nur, was abgezogen ist: `null` oder weniger als 0.29.0.
  if (/\.halfSplit\.(?:landlordGridFeeCents|landlordBioCents)$/.test(d.path)) return d.now === null || (typeof d.now === 'number' && typeof d.old === 'number' && d.now >= 0 && d.now < d.old)
  return /\.json\.(?:draft|errors\b.*)$|\.csv$/.test(d.path) || JSON.stringify(at(withRestCents(run[c.at], now), c.inner)) === JSON.stringify(at(now, c.inner))
}

// Gekennzeichnet sind nur eine Gutschrift (#1505) oder weniger Kosten als die CO₂-Kosten (#1540): Heute muss dasselbe herauskommen wie in 0.29.0
// ohne jedes Kennzeichen an dieser Anlage, und der neue Hinweis nennt die Summe der gekennzeichneten.
const creditCache = new WeakMap<object, { run: Loose, sums: ReadonlyMap<string, number> } | null>()
const APPROXIMATED = /: Die Positionen der Heizanlage, die als Brennstoff gekennzeichnet oder mit einer Lieferung verknüpft sind, ergeben zusammen (?:(keine Kosten)|nur ([\d.,]+)\s€, weniger als die CO₂-Kosten der Lieferungen \([\d.,]+\s€\))(?:; an „.+“ fehlt die Angabe, ob es Brennstoff ist)?\. Mietfuchs verteilt den CO₂-Anteil des Vermieters deshalb nach dem Anteil an allen Heizkosten\. Das ist eine Näherung, /
function creditOnly(d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  const plantsWith = (side: unknown, code: string): Loose[] => records(at(side, '.notices')).filter((n) => n.code === code)
  const plantOf = (n: Loose): string => String(at(n, '.subject.id'))
  let known = creditCache.get(c.all.now)
  if (known === undefined) {
    const items = (stock.costItems as readonly unknown[]).filter(isRecord)
    const marked = (x: Loose): boolean => x.heatingPlantId != null && (x.heatingPart === 'fuel' || x.fuelDeliveryId != null)
    const potOf = (x: Loose): string => `${String(x.heatingPlantId)}|${String(x.period)}`
    const freed = new Set(Object.keys(c.all.old).filter((k) => k.startsWith('abrechnung/')).flatMap((k) => plantsWith(c.all.old[k], 'co2.exceeds-heating').map(plantOf)
      .filter((id) => !plantsWith(c.all.now[k], 'co2.exceeds-heating').some((n) => plantOf(n) === id))))
    // Mit Bestandsrechnung (#1550) zählen Übertragszeilen immer als gekennzeichnet, und ohne eine gekennzeichnete Position rechnet 0.29.0 sie gar nicht. Dort ist das Maß
    // 0.29.0 mit **allen** Positionen als Brennstoff (mit einer Lieferung, die es nicht gibt, damit der Vorrat bleibt): auch das ist der ganze Topf.
    const carried = new Map<string, number>()
    for (const row of new Map(Object.entries(c.all.now).filter(([k]) => k.startsWith('abrechnung/')).flatMap(([, x]) => landlordRowsOf(x)).map((r) => [String(r.costItemId), r] as const)).values()) {
      const m = /^stock:([^:]+):(\d{4}-\d{2})/.exec(String(row.costItemId))
      if (m) carried.set(`${m[1]}|${m[2]}`, (carried.get(`${m[1]}|${m[2]}`) ?? 0) - num(row, 'totalCents'))
    }
    // Die fehlende Rechnung muss unter den Positionen ohne Angabe stecken können: Alle als Brennstoff gelesen, tragen sie mit den gekennzeichneten die CO₂-Kosten (#1622).
    const co2Of = new Map<string, number>(Object.values(c.all.old).flatMap((x) => records(at(x, '.heating'))).map((h) => [`${String(h.plantId)}|${String(h.period)}`, Number(at(h, '.co2.totalCents') ?? 0)] as const))
    const canHide = (pot: string): boolean => {
      const open = items.filter((x) => potOf(x) === pot && !marked(x) && x.heatingPart == null)
      const possible = sum([...open, ...items.filter((x) => potOf(x) === pot && marked(x))].map((x) => num(x, 'amountCents'))) + (carried.get(pot) ?? 0)
      return open.some((x) => num(x, 'amountCents') > 0) && possible > 0 && possible >= (co2Of.get(pot) ?? 0)
    }
    // Auch ein Topf, in dem nur die Bestandsrechnung als Brennstoff zählt.
    const sums = new Map([...new Set([...items.filter(marked).map(potOf), ...carried.keys()])].map((pot) => [pot, sum(items.filter((x) => marked(x) && potOf(x) === pot).map((x) => num(x, 'amountCents'))) + (carried.get(pot) ?? 0)] as const)
      .filter(([pot, cents]) => canHide(pot) && (cents <= 0 || freed.has(pot.split('|')[0] ?? ''))))
    const plants = new Set([...sums.keys()].map((pot) => pot.split('|')[0]))
    const stocked = new Set(Object.values(c.all.now).flatMap((x) => records(at(x, '.heating'))).filter((h) => isRecord(h.stock) && plants.has(String(h.plantId))).map((h) => h.plantId))
    const freeing = (x: Loose): Loose => (!sums.has(potOf(x)) ? x : stocked.has(x.heatingPlantId) ? (marked(x) ? x : { ...x, fuelDeliveryId: 'ohne-lieferung' }) : { ...x, heatingPart: undefined, fuelDeliveryId: null })
    const approximated = (run: Loose): Loose => (stocked.size > 0
      ? JSON.parse(JSON.stringify(run).replaceAll('nach Ihrem Anteil an den Brennstoffkosten', 'nach Ihrem Anteil an den Heizkosten').replaceAll('"approximated":false', '"approximated":true')) as Loose : run)
    known = sums.size === 0 ? null : { sums, run: approximated(run029With(stock, c, freeing)) }
    creditCache.set(c.all.now, known)
  }
  if (known === null) return false
  const { run, sums } = known
  const key = `abrechnung/${c.at.slice(c.at.indexOf('/') + 1).replace(/\.json$/, '')}`
  const told = plantsWith(c.all.now[key], 'co2.share-approximated')
  const right = (n: Loose): boolean => {
    const m = APPROXIMATED.exec(String(n.text))
    const cents = m?.[1] !== undefined ? 0 : Math.round(Number(m?.[2]?.replaceAll('.', '').replace(',', '.')) * 100)
    return m !== null && [...sums].some(([pot, x]) => pot.startsWith(`${plantOf(n)}|`) && Math.max(0, x) === cents)
  }
  // Wo 0.29.0 den Fehler meldete und heute nicht, steht der neue Hinweis; jeder zu einer dieser Anlagen hat den richtigen Text.
  const open = plantsWith(c.all.now[key], 'co2.exceeds-heating').map(plantOf)
  if (plantsWith(c.all.old[key], 'co2.exceeds-heating').some((n) => !open.includes(plantOf(n)) && !told.some((x) => plantOf(x) === plantOf(n)))) return false
  if (told.some((n) => [...sums.keys()].some((pot) => pot.startsWith(`${plantOf(n)}|`)) && !right(n))) return false
  // Kein Abzug ohne ein Wort dazu: eine Näherung, auch nur für § 5a, oder die Warnung mit der Spanne (#1624, #1626).
  const hinted = new Set(['co2.share-approximated', 'co2.half-split-approximated', 'co2.fuel-unclear'].flatMap((code) => plantsWith(c.all.now[key], code).map(plantOf)))
  const reliefs = records(at(c.all.now[key], '.statements')).flatMap((st) => records(st.rows)).filter((r) => r.kind === 'co2Relief' || r.kind === 'gmodgRelief').map((r) => String(r.costItemId).split(':'))
  if (reliefs.some(([, plantId = '', period = '']) => sums.has(`${plantId}|${period}`) && !hinted.has(plantId))) return false
  if (/\.notices\{/.test(d.path)) return /\{(?:-co2\.exceeds-heating|\+co2\.share-approximated)(?:@|\}|#)/.test(d.path)
  // Ohne die Verknüpfungen meldet jener Lauf unter `co2Check` eine Lieferung ohne Rechnung. Weicht `co2Check` selbst von 0.29.0 ab, ist das eine eigene Stelle.
  return matchesRun(d, run, c, /^co2Check$/)
}

// Der Abzug nach § 5a geht nach allen Heizkosten, und ein Hinweis sagt es (#1624). Das Maß für seine Zeilen ist 0.29.0 ohne Kennzeichen an den Positionen
// der Anlage; jeder andere Betrag weicht genau um das ab, was diese Zeilen (und der CO₂-Abzug nach einem der beiden Schlüssel) beim Mieter ändern.
const approximatedCache = new WeakMap<object, Loose>()
function halfApproximated(d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  const key = c.at.replace(/^(export|probelauf)/, 'abrechnung').replace(/\.json$/, '')
  const told = records(at(c.all.now[key], '.notices')).filter((n) => n.code === 'co2.half-split-approximated')
  if (told.length === 0) return false
  const plants = new Set(told.map((n) => String(at(n, '.subject.id'))))
  const items = (c.snapshot === undefined ? (stock.costItems as readonly unknown[]).filter(isRecord) : records(at(c.snapshot, '.costItems'))).filter((x) => plants.has(String(x.heatingPlantId)))
  const isMarked = (x: Loose): boolean => x.heatingPart === 'fuel' || x.fuelDeliveryId != null
  const right = (n: Loose): boolean => records(at(c.all.now[key], '.heating')).filter((h) => String(h.plantId) === String(at(n, '.subject.id'))).some((h) => {
    const text = String(n.text)
    if (at(h, '.co2.method') === 'selfAfterService') return text.includes('Der Messdienst weist den Brennstoffanteil je Nutzer nicht aus.')
    const mine = items.filter((x) => String(x.heatingPlantId) === String(h.plantId) && String(x.period) === String(h.period))
    if (!mine.some(isMarked) && h.stock == null) return text.includes('Keine Position der Heizanlage ist als Brennstoff gekennzeichnet')
    if (!mine.some((x) => !isMarked(x) && x.heatingPart == null && num(x, 'amountCents') > 0)) return false
    const m = /ergeben zusammen (?:(keine Kosten);|nur ([\d.]+,\d\d)\s€, weniger als die Kosten laut den Lieferungen \(([^)]*)\))/.exec(text)
    const marked = sum(mine.filter(isMarked).map((x) => num(x, 'amountCents')))
    if (m === null || (h.stock == null && (m[1] !== undefined ? marked > 0 : marked !== Math.round(factorOf(m[2]) * 100)))) return false
    return m[1] !== undefined || factorOf(m[2]) < sum([...(m[3] ?? '').matchAll(/([\d.]+(?:,\d+)?)\s€/g)].map((x) => factorOf(x[1])))
  })
  if (!told.every(right)) return false
  if (/\.notices\{/.test(d.path)) return /\{\+co2\.half-split-approximated(?:@|\}|#)/.test(d.path)
  if (typeof d.old !== 'number' || typeof d.now !== 'number') return false
  let run = approximatedCache.get(c.all.now)
  if (run === undefined) approximatedCache.set(c.all.now, run = run029With(stock, c, (x) => (plants.has(String(x.heatingPlantId)) ? { ...x, heatingPart: undefined, fuelDeliveryId: null } : x)))
  // Je Mieter und Zeile: heute, 0.29.0 und 0.29.0 ohne Kennzeichen.
  const reliefs = (side: unknown): Map<string, number> => new Map(records(at(side, '.statements')).flatMap((st) => records(st.rows).filter((r) => r.kind === 'co2Relief' || r.kind === 'gmodgRelief')
    .map((r) => [`${String(st.tenancyId)}|${String(r.costItemId)}`, num(r, 'shareCents')] as const)))
  const [before, after, free] = [reliefs(c.all.old[key]), reliefs(c.all.now[key]), reliefs(run[key])]
  for (const [id, cents] of after) if (cents !== free.get(id) && (id.includes('|gmodg:') || cents !== before.get(id))) return false
  const change = (part: (id: string) => boolean): number => sum([...new Set([...before.keys(), ...after.keys()])].filter(part).map((id) => (after.get(id) ?? 0) - (before.get(id) ?? 0)))
  const [, root = '', inner = ''] = /^(\.json)?(.*)$/.exec(c.inner) ?? []
  const place = /^\.(?:statements|tenants)\[\d+\]/.exec(inner)?.[0]
  if (place === undefined) return false
  const tenancyId = String(at(c.now, `${root}${place}.tenancyId`))
  const row = /^\.statements\[\d+\]\.rows\[\d+\]/.exec(inner)?.[0]
  const costItemId = row === undefined ? null : String(at(c.now, `${root}${row}.costItemId`))
  const delta = change((id) => (costItemId === null ? id.startsWith(`${tenancyId}|`) : id === `${tenancyId}|${costItemId}`))
  return delta !== 0 && d.now - d.old === (/balance/i.test(inner) ? -delta : delta)
}
// Ergibt der gekennzeichnete Brennstoff eines Messdienstes zusammen keine Kosten (nur eine Gutschrift), geht der Abzug im Rumpf mit dem Durchschnitt aller
// Heizpositionen des Mieters aufs Jahr, nicht mehr mit dem Faktor der Gutschrift (#1630). Beide Beträge aus den Zeilen nachgerechnet, der alte und der neue.
// Ergibt er genau 0 €, gab es keinen Faktor: 0.29.0 ließ den Abzug weg und nannte den Rechenweg „mixed“. Heute zählen dafür nur Zeilen mit einem Betrag:
// Gehen alle mit demselben Faktor aufs Jahr, gilt „days“.
function serviceCredit(d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  const [, place, field] = /^((?:\.json)?\.statements\[\d+\])\.(suggestedMonthlyCents|suggestionScaling)$/.exec(c.inner) ?? []
  const [st, period] = [at(c.now, place ?? '.'), at(c.now, c.at.startsWith('export/') ? '.json.period' : '.period')]
  const factors = annualFactorsAt(stock, c)
  if (place === undefined || !isRecord(st) || factors === undefined || st.prepaymentBasis === 'net') return false
  if (num(st, 'days') !== eachDay(String(at(period, '.from')), String(at(period, '.to'))).length) return false
  const items = new Map((stock.costItems as readonly unknown[]).filter(isRecord).map((x) => [String(x.id), x]))
  const service = new Set(listOf(stock, 'heatingPlants').filter((p) => p.method === 'service').map((p) => p.id))
  const [reliefs, plain] = [records(st.rows).filter((r) => r.kind === 'co2Relief' || r.kind === 'gmodgRelief'), records(st.rows).filter((r) => r.kind !== 'co2Relief' && r.kind !== 'gmodgRelief')]
  const heating = plain.filter((r) => service.has(items.get(String(r.costItemId))?.heatingPlantId))
  const marked = heating.filter((r) => { const x = items.get(String(r.costItemId)); return x?.heatingPart === 'fuel' || x?.fuelDeliveryId != null })
  const cents = (list: readonly Loose[]): number => sum(list.map((r) => num(r, 'shareCents')))
  const yearly = (list: readonly Loose[]): number => sum(list.map((r) => num(r, 'shareCents') * (factors.get(String(r.costItemId)) ?? 0)))
  if (reliefs.length === 0 || marked.length === 0 || cents(marked) > 0 || cents(heating) <= 0) return false
  const suggested = (by: readonly Loose[]): number => Math.max(0, Math.round((yearly(plain) + (cents(by) === 0 ? 0 : (cents(reliefs) * yearly(by)) / cents(by))) / 1200) * 100)
  if (field === 'suggestionScaling') {
    const used = new Set(plain.filter((r) => num(r, 'shareCents') !== 0).map((r) => factors.get(String(r.costItemId))))
    return cents(marked) === 0 && num(st, 'suggestedMonthlyCents') === suggested(heating) && d.old === 'mixed' && d.now === 'days' && used.size === 1
  }
  return d.old === suggested(marked) && d.now === suggested(heating)
}
// Beim Messdienst ohne Einzelbeträge zählt der gekennzeichnete Brennstoff, wenn er die Kosten trägt (#1626). Maß ist 0.29.0 ohne Messdienst: Dort
// zählte er schon so. Nur die Art der Aufteilung im Ausweis und die Angaben nach § 6a sind dann andere.
const servicePartsCache = new WeakMap<object, Loose | null>()
function servicePartsMarked(d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  let run = servicePartsCache.get(c.all.now)
  if (run === undefined) {
    const exact = new Set(Object.entries(c.all.now).filter(([k]) => k.startsWith('abrechnung/')).flatMap(([, x]) => records(at(x, '.heating'))
      .filter((h) => at(h, '.co2.method') === 'selfAfterService' && records(at(h, '.co2.tenants')).some((t) => t.approximated === false)).map((h) => String(h.plantId))))
    const manual = { ...stock, heatingPlants: listOf(stock, 'heatingPlants').map((p) => (exact.has(String(p.id)) ? { ...p, method: 'manual' } : p)),
      co2Statements: listOf(stock, 'co2Statements').filter((x) => !exact.has(String(x.plantId))) } as unknown as CompareStock
    run = c.snapshot !== undefined || exact.size === 0 ? null : run029With(manual, c, (x) => x)
    servicePartsCache.set(c.all.now, run)
  }
  if (run === null) return false
  if (/\.notices\{/.test(d.path)) return /\{-co2\.(?:share|half-split)-approximated(?:@|\}|#)/.test(d.path)
  const same = (x: unknown): Loose => JSON.parse(JSON.stringify(x ?? null).replaceAll('"method":"selfAfterService"', '"method":"self"').replaceAll('"method":"service"', '"method":"manual"')) as Loose
  if (!(c.at in run) || c.all.now[c.at] === undefined) return false
  return matchesRun(d, { [c.at]: same(run[c.at]) }, { ...c, all: { ...c.all, now: { ...c.all.now, [c.at]: same(c.all.now[c.at]) } } }, /^(?:info|inPeriodCents)$/)
}
// Bei CO₂-Kosten von 0 € entfällt der Hinweis auf die Näherung (#1626), an der Anlage, die er nennt.
function zeroCostHint(d: Difference, _stock: CompareStock, c: DifferenceContext): boolean {
  const heating = records(at(c.all.now[c.at.replace(/^(export|probelauf)/, 'abrechnung').replace(/\.json$/, '')], '.heating')).filter((h) => h.plantId === at(d.old, '.subject.id'))
  return heating.length > 0 && heating.every((h) => at(h, '.co2.totalCents') === 0 && at(h, '.co2.booked') === true)
}
// Der Abzug geht nur nach den Positionen, die Brennstoff sein können (ohne Betrieb und Messung), oder eine Warnung sagt, dass verschiedene Beträge möglich
// sind (#1626). Maß ist 0.29.0, in dem alle diese Positionen der Anlage mit einer Lieferung verknüpft sind, die es nicht gibt: Dann zählen auch dort nur sie.
const possibleCache = new WeakMap<object, { run: Loose, plants: ReadonlySet<string> } | null>()
const ONLY_POSSIBLE = 'nach dem Anteil an den Positionen, die Brennstoff sein können (ohne Betrieb und Messung)'
function possibleFuel(d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  const codes = /^co2\.(?:share-approximated|half-split-approximated|fuel-unclear)$/
  const canBeFuel = (x: Loose): boolean => x.heatingPart == null || x.heatingPart === 'fuel' || x.fuelDeliveryId != null
  const items = (c.snapshot === undefined ? (stock.costItems as readonly unknown[]).filter(isRecord) : records(at(c.snapshot, '.costItems'))).filter((x) => x.heatingPlantId != null)
  const toldIn = (side: unknown): Loose[] => records(at(side, '.notices')).filter((n) => codes.test(String(n.code)) && (n.code === 'co2.fuel-unclear' || String(n.text).includes(ONLY_POSSIBLE)))
  let known = possibleCache.get(c.all.now)
  if (known === undefined) {
    const plants = new Set(Object.entries(c.all.now).filter(([k]) => k.startsWith('abrechnung/')).flatMap(([, x]) => toldIn(x).map((n) => String(at(n, '.subject.id')))))
    const link = (x: Loose): Loose => (plants.has(String(x.heatingPlantId)) && canBeFuel(x) ? { ...x, fuelDeliveryId: 'ohne-lieferung' } : x)
    known = plants.size === 0 ? null : { plants, run: run029With(stock, c, link) }
    possibleCache.set(c.all.now, known)
  }
  if (known === null) return false
  const { plants } = known
  const key = `abrechnung/${c.at.slice(c.at.indexOf('/') + 1).replace(/\.json$/, '')}`
  // Die Warnung nennt jede Position ohne Angabe, und der abgezogene Betrag jedes Mieters steht so in seiner Zeile.
  const right = (n: Loose): boolean => {
    if (n.code !== 'co2.fuel-unclear') return items.some((x) => String(x.heatingPlantId) === String(at(n, '.subject.id')) && !canBeFuel(x))
    const text = String(n.text)
    const kind = text.includes('Netzentgelten und Biobrennstoff') ? 'gmodgRelief' : 'co2Relief'
    const heating = records(at(c.all.now[key], '.heating')).filter((h) => String(h.plantId) === String(at(n, '.subject.id')))
    const periods = new Set(heating.map((h) => String(h.period)))
    // Neben gekennzeichnetem Brennstoff, den die CO₂-Kosten zu mehr als der Hälfte ausmachen, reicht eine Position ohne Angabe. Beim Messdienst ohne
    // Einzelbeträge ist jede offen, die nicht als Brennstoff gekennzeichnet ist.
    const beside = /machen mehr als die Hälfte der Positionen aus/.test(text)
    const service = heating.some((h) => at(h, '.co2.method') === 'selfAfterService')
    const open = items.filter((x) => String(x.heatingPlantId) === String(at(n, '.subject.id')) && periods.has(String(x.period)) && (service ? x.heatingPart !== 'fuel' : x.heatingPart == null) && x.fuelDeliveryId == null && num(x, 'amountCents') !== 0)
    const booked = records(at(c.all.now[key], '.statements')).map((st) => [String(st.tenantName), -sum(records(st.rows).filter((r) => r.kind === kind).map((r) => num(r, 'shareCents')))] as const)
    const ranges = [...text.matchAll(/([^;.:]+) \([^()]*\): abgezogen ([\d.]+,\d\d)\s€, möglich (?:etwa )?([\d.]+,\d\d)\s€ bis ([\d.]+,\d\d)\s€/g)]
    const cents = (x: string | undefined): number => Math.round(factorOf(x) * 100)
    return open.length > (beside || service ? 0 : 1) && open.every((x) => text.includes(`„${String(x.description)}“`)) && ranges.length > 0
      && ranges.every((m) => cents(m[3]) <= cents(m[2]) && cents(m[2]) <= cents(m[4]) && cents(m[3]) < cents(m[4]) && booked.some(([name, x]) => (m[1] ?? '').trim() === name && x === cents(m[2])))
  }
  const told = toldIn(c.all.now[key])
  if (c.all.now[key] !== undefined && (told.length === 0 || !told.every(right))) return false
  if (/\.notices\{/.test(d.path)) return /\{[+-]co2\.(?:share-approximated|half-split-approximated|fuel-unclear|exceeds-heating)(?:@|\}|#)/.test(d.path) && [...plants].some((id) => d.path.includes(id))
  // Den Maßstab im Ausweis kannte 0.29.0 nicht; er steht nur da, wenn ein Hinweis zu den CO₂-Kosten ihn auch nennt.
  if (/\.co2\.shareBasis$/.test(d.path)) return d.old === undefined && d.now === 'possibleFuel' && told.some((n) => String(n.text).includes(ONLY_POSSIBLE) && /CO₂-(?:Anteil|Kosten)/.test(String(n.text)))
  // 0.29.0 nennt die verknüpften Positionen Brennstoffkosten ohne Näherung; nur diese Worte und die Angabe `approximated` dürfen abweichen.
  const words = (x: unknown): Loose => JSON.parse(JSON.stringify(x).replaceAll(/nach Ihrem Anteil an den (?:Brennstoffkosten|Heizkosten(?: ohne Betrieb und Messung)?)/g, 'nach Ihrem Anteil').replaceAll(/"approximated":(?:true|false)/g, '"approximated":true').replaceAll(',"shareBasis":"possibleFuel"', '')) as Loose
  if (/\.basis$/.test(d.path)) return /^nach Ihrem Anteil an den Heizkosten(?: ohne Betrieb und Messung)?$/.test(String(d.now)) && String(d.old).startsWith('nach Ihrem Anteil an den ')
  if (!(c.at in known.run) || c.all.now[c.at] === undefined) return false
  return matchesRun(d, { [c.at]: words(known.run[c.at]) }, { ...c, all: { ...c.all, now: { ...c.all.now, [c.at]: words(c.all.now[c.at]) } } }, /^co2Check$/)
}
// Im Rumpf geht der CO₂-Abzug auch dann mit dem gekennzeichneten Brennstoff aufs Jahr, wenn der Messdienst Einzelbeträge je Mieter nennt (#1630). Maß ist
// 0.29.0 mit denselben Beträgen als Direktpositionen der Wohnungen: Neben anderen Schlüsseln als Einzelbeträgen rechnete es schon so.
const serviceCache = new WeakMap<object, Loose | null>()
function serviceShort(d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  let run = serviceCache.get(c.all.now)
  if (run === undefined) {
    const service = new Set(listOf(stock, 'heatingPlants').filter((p) => p.method === 'service').map((p) => p.id))
    const unitOf = new Map(listOf(stock, 'tenancies').map((t) => [String(t.id), t.unitId]))
    const items = (stock.costItems as readonly unknown[]).filter(isRecord).filter((x) => service.has(x.heatingPlantId))
    const direct = (x: Loose): Loose | Loose[] => (x.key !== 'amounts' || !service.has(x.heatingPlantId) || !isRecord(x.tenancyAmounts) ? x
      : Object.entries(x.tenancyAmounts).map(([t, cents]) => ({ ...x, id: `${String(x.id)}|${t}`, key: 'direct', directUnitId: unitOf.get(t), tenancyAmounts: undefined, amountCents: cents })))
    const fits = items.some((x) => x.key === 'amounts' && (x.heatingPart === 'fuel' || x.fuelDeliveryId != null)) && items.some((x) => x.heatingPart !== 'fuel' && x.fuelDeliveryId == null)
    run = c.snapshot === undefined && fits ? run029With(stock, c, direct) : null
    serviceCache.set(c.all.now, run)
  }
  const place = /^(.*\.statements\[\d+\])\.(?:suggestedMonthlyCents|suggestionScaling)$/.exec(c.inner)?.[1]
  if (run === null || place === undefined || !(c.at in run)) return false
  const sums = (side: unknown): string => { const st = at(side, place); return JSON.stringify([at(st, '.tenancyId'), at(st, '.totalShareCents'), at(st, '.balanceCents')]) }
  return sums(run[c.at]) === sums(c.all.now[c.at]) && at(run[c.at], c.inner) === d.now
}
// Nichts ist als Brennstoff gekennzeichnet, und die Positionen ohne Angabe tragen die CO₂-Kosten nicht (#1623). Maß ist 0.29.0, in dem diese Positionen
// oder, ohne sie, eine Position über 0 € mit einer Lieferung verknüpft sind: Dann zählen auch dort nur sie, und es zieht nichts ab. Je Wohnung einer
// Etagenheizung zählte 0.29.0 alle Direktpositionen; dort ist das Maß 0.29.0 mit CO₂-Kosten der Wohnung, die auch darüber liegen.
const NO_FUEL = 'ohne-brennstoff'
const noFuelCache = new WeakMap<object, { run: Loose, plants: ReadonlySet<string> } | null>()
function noFuelBilled(d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  const told = (side: unknown, code: string): Loose[] => records(at(side, '.notices')).filter((n) => n.code === code)
  let known = noFuelCache.get(c.all.now)
  if (known === undefined) {
    const items = (c.snapshot === undefined ? (stock.costItems as readonly unknown[]).filter(isRecord) : records(at(c.snapshot, '.costItems'))).filter((x) => x.heatingPlantId != null)
    const deliveries = c.snapshot === undefined ? listOf(stock, 'fuelDeliveries') : records(at(c.snapshot, '.fuel.deliveries'))
    const perUnit = new Set(listOf(stock, 'heatingPlants').filter((p) => p.supply === 'perUnit').map((p) => String(p.id)))
    const potOf = (x: Loose): string => `${String(x.heatingPlantId)}|${String(x.period)}`
    const canBeFuel = (x: Loose): boolean => x.heatingPart == null || x.heatingPart === 'fuel' || x.fuelDeliveryId != null
    const cents = (list: readonly Loose[]): number => sum(list.map((x) => num(x, 'amountCents')))
    const plants = new Set<string>()
    const [pots, flats] = [new Map<string, string | null>(), new Set<string>()]
    for (const [key, x] of Object.entries(c.all.old).filter(([k]) => k.startsWith('abrechnung/'))) for (const h of records(at(x, '.heating'))) {
      const [plantId, pot] = [String(h.plantId), `${String(h.plantId)}|${String(h.period)}`]
      const mine = items.filter((y) => potOf(y) === pot)
      const possible = mine.filter(canBeFuel)
      if (at(h, '.co2.method') !== 'self' || mine.length === 0) continue
      if (!perUnit.has(plantId)) {
        if (possible.some((y) => y.heatingPart != null || y.fuelDeliveryId != null) || Number(at(h, '.co2.totalCents') ?? 0) <= Math.max(0, cents(possible))) continue
        pots.set(pot, possible.length > 0 ? null : String(mine[0]?.id))
        plants.add(plantId)
      } else for (const u of stock.units) {
        const ofUnit = (list: readonly Loose[]): number => cents(list.filter((y) => y.directUnitId === u.id))
        const co2 = sum(deliveries.filter((y) => y.plantId === plantId && y.unitId === u.id).map((y) => Number(y.co2CostCents ?? 0)))
        const named = told(c.all.now[key], 'co2.exceeds-heating').some((n) => String(n.text).includes(`die Wohnung ${u.name} (`))
        if (!named || ofUnit(possible) >= ofUnit(mine) || co2 <= Math.max(0, ofUnit(possible))) continue
        flats.add(`${plantId}|${u.id}`)
        plants.add(plantId)
      }
    }
    // Mit Bestandsrechnung darf die Position über 0 € kein Schlüssel für den Vorrat sein; sonst verteilte 0.29.0 ihn nach ihr.
    const stocked = new Set(listOf(stock, 'heatingPeriodRows').filter((x) => x.stockUnit != null).map((x) => `${String(x.plantId)}|${String(x.period)}`))
    const linked = (x: Loose): Loose | Loose[] => {
      const first = pots.get(potOf(x))
      if (first === undefined) return x
      if (first === null) return canBeFuel(x) ? { ...x, fuelDeliveryId: NO_FUEL } : x
      return first === x.id ? [x, { ...x, id: NO_FUEL, description: NO_FUEL, amountCents: 0, ...(x.key === 'amounts' || stocked.has(potOf(x)) ? { key: 'amounts', tenancyAmounts: {} } : {}), heatingPart: undefined, fuelDeliveryId: NO_FUEL }] : x
    }
    const dearer = (x: Loose): Loose => (flats.has(`${String(x.plantId)}|${String(x.unitId)}`) ? { ...x, co2CostCents: Number(x.co2CostCents) + 1e9 } : x)
    // Die Zeilen der Position über 0 € heraus, auch aus der Tabelle des Exports.
    const without = (run: Loose): Loose => JSON.parse(JSON.stringify(run, (_, value: unknown) => (
      Array.isArray(value) ? value.filter((x) => !isRecord(x) || (x.costItemId !== NO_FUEL && x.id !== NO_FUEL))
        : typeof value === 'string' && value.includes(`;${NO_FUEL};`) ? value.split('\n').filter((line) => !line.includes(`;${NO_FUEL};`)).join('\n') : value))) as Loose
    // Die Informationen nach § 6a hängen in 0.29.0 an dieser Position; dort gilt mit Bestandsrechnung, was 0.29.0 ohne sie sagt.
    const info = (key: string, side: unknown): unknown => {
      const own = (json: Loose, before: unknown): Loose => ({ ...json, heating: records(json.heating).map((h, i) => {
        const old = at(before, `.heating[${i}].info`)
        return stocked.has(`${String(h.plantId)}|${String(h.period)}`) && old !== undefined ? { ...h, info: old } : h
      }) })
      if (!isRecord(side)) return side
      if (Array.isArray(side.heating)) return own(side, c.all.old[key])
      return isRecord(side.json) && Array.isArray(side.json.heating) ? { ...side, json: own(side.json, at(c.all.old[key], '.json')) } : side
    }
    known = plants.size === 0 ? null : { plants, run: Object.fromEntries(Object.entries(without(run029With(stock, c, linked, dearer))).map(([key, side]) => [key, info(key, side)])) }
    noFuelCache.set(c.all.now, known)
  }
  if (known === null) return false
  const { run, plants } = known
  // Heute steht der Fehler an einer dieser Anlagen und an keiner der Hinweis auf eine Näherung.
  const settlement = c.all.now[`abrechnung/${c.at.slice(c.at.indexOf('/') + 1).replace(/\.json$/, '')}`]
  const has = (code: string): boolean => told(settlement, code).some((n) => plants.has(String(at(n, '.subject.id'))))
  if (settlement !== undefined && (has('co2.share-approximated') || !has('co2.exceeds-heating'))) return false
  if (/\.notices\{/.test(d.path)) return /\{(?:\+co2\.exceeds-heating|-co2\.share-approximated)(?:@|\}|#)/.test(d.path)
  return matchesRun(d, run, c, /^(?:unstatedCount|totalCents|co2CostCents|co2Cents|co2Check)$/)
}

// Etagenheizung ohne CO₂-Angaben an einer Rechnung (#1505): 0.29.0 teilte dort auch die Netzentgelte nicht. Mit Ausstoß und CO₂-Kosten von
// 0 € tat es das; daran hängen nur die Angaben zum CO₂ selbst.
const flatCache = new WeakMap<object, Loose | null>()
function flatWithoutCo2(d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  let run = flatCache.get(c.all.now)
  if (run === undefined) {
    const flats = new Set(listOf(stock, 'heatingPlants').filter((p) => p.supply === 'perUnit').map((p) => p.id))
    const bare = (x: Loose): boolean => flats.has(x.plantId) && (x.emissionsKg == null || x.co2CostCents == null)
    const deliveries = c.snapshot === undefined ? listOf(stock, 'fuelDeliveries') : records(at(c.snapshot, '.fuel.deliveries'))
    run = !deliveries.some(bare) ? null : run029With(stock, c, (x) => x, (x) => (bare(x) ? { ...x, emissionsKg: x.emissionsKg ?? 1, co2CostCents: x.co2CostCents ?? 0 } : x))
    flatCache.set(c.all.now, run)
  }
  return run !== null && !/\.(?:notices|warnings|legalBasis)\b/.test(d.path) && matchesRun(d, run, c, /^(?:booked|emissionsKg|co2Cents|co2CostCents)$/)
}

// Im Rumpf endet keine Heizperiode einer Anlage, an der der Mieter hängt: kein Vorschlag aus den übrigen Kosten (#1480).
function noPeriodEnds(d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  const settlement = c.all.now[`abrechnung/${c.at.slice(c.at.indexOf('/') + 1).replace(/\.json$/, '')}`]
  const period = at(settlement, '.period')
  const list = records(at(settlement, '.statements'))
  const m = /\.statements\[(\d+)\]\.(suggest\w+)$/.exec(d.path)
  const st = m ? list[Number(m[1])] : namedIn(d, settlement, 'prepayment.no-suggestion', REFUSED)[0]
  const t = listOf(stock, 'tenancies').find((x) => x.id === st?.tenancyId)
  const unit = stock.units.find((u) => u.id === t?.unitId)
  if (!st || !t || !unit || !isRecord(period) || period.short !== true || !(unit.areaM2 > 0) || (t.heatingModel ?? 'settlement') !== 'settlement') return false
  const objectRules = rulesOf((stock.properties ?? []).find((p) => p.id === unit.propertyId))
  const ends = (p: Loose): boolean => { for (let y = 2000; y < 2100; y += 1) for (let i = 1; i <= 12; i += 1) {
    const key = parsePeriodKey(`${y}-${String(i).padStart(2, '0')}`)
    const own = key ? periodOfKey(plantRules(p as unknown as PlantRhythm, objectRules), key) : null
    if (own && own.to >= String(period.from) && own.to <= String(period.to)) return true
  } return false }
  const none = listOf(stock, 'heatingPlants').some((p) => p.propertyId === unit.propertyId && p.units == null && p.periodStartMonth != null && !ends(p))
  return none && refusalTold(settlement, st, new Set([1480])) && num(st, 'suggestedMonthlyCents') === 0 && st.suggestionScaling === undefined && (!m || d.now === (m[2] === 'suggestedMonthlyCents' ? 0 : undefined))
}

// Der Hinweis, dass im Vorschlag keine Heizkosten stecken (#1480): Keiner der Genannten trägt eine Heizzeile, seine Wohnung hängt an
// einer Anlage, und für keine davon steht ein Betrag in diesem Zeitraum.
function heatingUnbilled(d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  const settlement = c.all.now[c.at]
  const [from, to] = [String(at(settlement, '.period.from')), String(at(settlement, '.period.to'))]
  const named = namedIn(d, settlement, 'prepayment.without-heating', /^Der Vorschlag für die neue Vorauszahlung von (.+?) enthält keine Heizkosten, denn zur Heizungsanlage von .+ sind in der Abrechnung .+ keine erfasst\. Legen Sie Heizkosten um, erfassen Sie sie zuerst auf der Seite „Kosten“; sonst wäre die neue Vorauszahlung zu niedrig\. Legen Sie keine um, ist nichts zu tun\.$/)
  return named.length > 0 && named.every((st) => {
    const unit = stock.units.find((u) => u.id === listOf(stock, 'tenancies').find((t) => t.id === st.tenancyId)?.unitId)
    const mine = listOf(stock, 'heatingPlants').filter((p) => p.propertyId === unit?.propertyId && (!Array.isArray(p.units) || (p.units as unknown[]).some((u) => [unit?.id, unit?.parentUnitId].includes(String(isRecord(u) ? u.unitId : u)))))
    const objectRules = rulesOf((stock.properties ?? []).find((p) => p.id === unit?.propertyId))
    const billed = (stock.costItems as readonly unknown[]).filter(isRecord).some((x) => {
      const plant = mine.find((p) => p.id === x.heatingPlantId)
      const key = parsePeriodKey(x.period)
      const span = plant && key ? periodOfKey(plant.periodStartMonth == null ? objectRules : plantRules(plant as unknown as PlantRhythm, objectRules), key) : null
      return num(x, 'amountCents') !== 0 && x.category === 'Heizung und Warmwasser' && span !== null && span.to >= from && span.to <= to
    })
    return mine.length > 0 && !billed && num(st, 'suggestedMonthlyCents') > 0 && !records(st.rows).some((x) => x.category === 'Heizung und Warmwasser' && num(x, 'shareCents') !== 0)
  })
}

// Die Gradtagtabelle steht unter den Grundlagen, seit der Vorschlag mit ihr rechnet: wo sie bei einem Mieter das Maß ist oder
// zwischen zwei Heizperioden einer Anlage entscheidet, die in diesem Zeitraum enden (auch wenn keine Kosten erfasst sind).
function degreeDaysCited(stock: CompareStock, c: DifferenceContext): boolean {
  const settlement = c.all.now[c.at]
  // Im Rumpf rechnet der Vorschlag den Verbrauch aus dem Vorrat nach Gradtagen aufs Jahr (#1478).
  if (at(settlement, '.period.short') === true && landlordRowsOf(settlement).some((r) => String(r.costItemId).startsWith('stock:') && num(r, 'totalCents') !== 0)) return true
  // Ebenso datierte Brennstoffrechnungen, auch neben einer Heizung ohne Leistungszeitraum (#1572).
  if (at(settlement, '.period.short') === true && (stock.costItems as readonly unknown[]).filter(isRecord).some((x) => x.period === at(settlement, '.period.key') && x.heatingPart === 'fuel' && x.serviceFrom != null && x.serviceTo != null)) return true
  if (records(at(settlement, '.statements')).some((st) => { const issues = suggestionOf(stock, settlement, st)?.issues; return [1464, 1465, 1481, 1506].some((i) => issues?.has(i) === true) })) return true
  return listOf(stock, 'heatingPlants').some((p) => p.periodStartMonth != null && Array.isArray(p.periodChanges) && p.periodChanges.length > 0)
    || listOf(stock, 'heatingPlants').some((p) => p.periodStartMonth != null && new Set((stock.costItems as readonly unknown[]).filter(isRecord).filter((x) => x.heatingPlantId === p.id).map((x) => x.period)).size > 1)
}

// ---------- Rückfrage zu einer fernen Ablesung in einer geschätzten Wohnung (#1444) ----------

// 0.29.0 fragte dort auch, wenn die Antwort nichts änderte, und verteilte bis dahin nicht; und es verwendete die Ablesung ohne
// Frage, wenn der Messwert über mehr als eine Grenze reicht. Das Maß sind deshalb zwei Läufe am Bestand mit Antworten an jedem Aus- und
// Einzug einer geschätzten Wohnung:
//   - 0.29.0 mit „Nach § 9b Abs. 3“: Was heute ohne Frage verteilt ist, steht dort genauso.
//   - Heute mit „Ablesung verwenden“: Was 0.29.0 ohne Frage verteilte, steht dort genauso; heute ist dort die Frage offen, und jeder
//     Betrag von heute ist der, den 0.29.0 an derselben Anlage ohne die Schätzung ausgibt: Dort war sie ebenso nicht verteilt.
type AnsweredRuns = { split: Loose; use: Loose; locked: Loose; units: ReadonlySet<unknown> }
const answeredCache = new WeakMap<object, AnsweredRuns | null>()
function answeredRuns(stock: CompareStock, c: DifferenceContext): AnsweredRuns | null {
  const cached = answeredCache.get(c.all.now)
  if (cached !== undefined) return cached
  const units = new Set(listOf(stock, 'heatingEstimates').map((e) => e.unitId))
  const gaps = listOf(stock, 'interimGaps')
  const dates = listOf(stock, 'tenancies').filter((t) => units.has(t.unitId)).flatMap((t) => [
    ...(typeof t.end === 'string' ? [[t.unitId, t.end] as const] : []), [t.unitId, new Date(Date.parse(`${String(t.start)}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10)] as const,
  ]).filter(([unitId, date], i, all) => all.findIndex((x) => x[0] === unitId && x[1] === date) === i && !gaps.some((g) => g.unitId === unitId && g.date === date))
  const withAnswer = (status: string): CompareStock => ({ ...stock, interimGaps: [...gaps, ...dates.map(([unitId, date]) => ({ unitId, date, status, reason: '' }))] } as unknown as CompareStock)
  const runs = dates.length === 0 || c.snapshot !== undefined ? null
    : { split: outputsOf(asKernel(modules029), withAnswer('imprecise'), c.asOf), use: currentOutputs(withAnswer('useReading'), { asOf: c.asOf }), locked: outputsOf(asKernel(modules029), { ...stock, heatingEstimates: [] } as unknown as CompareStock, c.asOf), units }
  answeredCache.set(c.all.now, runs)
  return runs
}
function readingQuestionHolds(d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  // Die Ampel an einer Grenze der geschätzten Wohnung selbst: Sie nennt heute auch dort den Abstand der Ablesung.
  const json = c.at.startsWith('export/') ? '.json' : ''
  const boundary = /^(?:\.json)?(\.heating\[\d+\]\.self\.units\[\d+\])(\.boundaries\[\d+\])\.(?:far|status|offDays)$/.exec(c.inner)
  if (boundary) {
    const unit = at(at(c.now, json), boundary[1] ?? '')
    const b = at(unit, boundary[2] ?? '')
    if (!isRecord(unit) || !isRecord(b) || !listOf(stock, 'heatingEstimates').some((e) => e.unitId === unit.unitId)) return false
    const meters = new Set(listOf(stock, 'meters').filter((m) => m.unitId === unit.unitId).map((m) => m.id))
    return b.status !== 'off' || listOf(stock, 'readings').some((r) => meters.has(r.meterId) && Math.abs(Date.parse(String(r.date)) - Date.parse(String(b.date))) === num(b, 'offDays') * 86_400_000)
  }
  const runs = answeredRuns(stock, c)
  return runs !== null && answeredHolds(d, stock, c, runs)
}
// Steht an der Stelle `inner` in einem Lauf dasselbe? Die ganze Abrechnung eines Mieters (`statements[i]`, wo nur eine Seite sie hat)
// zählt nach ihren Zahlen und ohne den Vorschlag: Den rechnet 0.29.0 anders, und der von heute ist nachgerechnet (`statementFaults`).
function sameEntry(there: unknown, value: unknown, inner: string): boolean {
  if (JSON.stringify(there) === JSON.stringify(value)) return true
  if (!/\.statements\[\d+\]$/.test(inner) || !isRecord(there) || !isRecord(value) || there.tenancyId !== value.tenancyId) return false
  const bare = ({ suggestedMonthlyCents: _a, suggestedHeatingMonthlyCents: _b, suggestionScaling: _c, ...rest }: Loose): Loose => rest
  return differencesOf(bare(there), bare(value), { numbersOnly: true, limit: 1 }).length === 0
}
function answeredHolds(d: Difference, stock: CompareStock, c: DifferenceContext, runs: AnsweredRuns): boolean {
  const notice = /^(.*\.(?:notices|legalBasis\.values|rules))\{([+-])([^@}#]+)(?:@([^:}]+):([^}#]+))?(?:#\d+)?\}$/.exec(c.inner)
  const has = (side: Loose): boolean => records(at(side[c.at], notice?.[1] ?? '')).some((x) => (x.code ?? x.id) === notice?.[3] && (notice?.[4] === undefined || (isRecord(x.subject) && x.subject.kind === notice[4] && x.subject.id === notice[5])))
  // Eine Ausgabe, die nur eine Seite hat (Rechnung an einen Mieter), meldet der Vergleich als „fehlt“ und „vorhanden“.
  const oneSided = c.inner === '' && [d.old, d.now].every((x) => x === 'fehlt' || x === 'vorhanden')
  const same = (side: Loose, value: unknown): boolean => oneSided ? (c.at in side) === (value === 'vorhanden')
    : c.at in side && sameEntry(at(side[c.at], c.inner), value, c.inner)
  if (notice ? has(runs.split) === (notice[2] === '+') : same(runs.split, d.now)) return true
  const co2 = CO2_REPORT.test(c.inner)
  if (co2 && c.at in runs.split && sameButRestCent(at(runs.split[c.at], c.inner), d.now)) return true
  // Die Warngrenze der Rückfrage steht unter den Grundlagen, wo die Frage gestellt wird.
  if (notice?.[3] === 'practice.reading-off-warning') return notice[2] === '+' ? askedNow(c, runs) : releasedNow(c, runs)
  // Die Angaben nach § 6a HeizkostenV stehen nur an einer verteilten Anlage; 0.29.0 nennt darin auch, wem nichts abgerechnet wird (#1286).
  if (c.inner.endsWith('.info') && c.at in runs.split && c.at in runs.use) {
    return d.old === undefined ? releasedNow(c, runs) && infoWithout(at(runs.split[c.at], c.inner), d.now) : d.now === undefined && askedNow(c, runs) && infoWithout(d.old, at(runs.use[c.at], c.inner))
  }
  // Der Vorschlag nach § 560 rechnet seit 0.29.0 anders (#1464): Er muss zu den Zeilen von heute passen.
  const suggestion = /^(?:abrechnung|export)\/.*\.statements\[(\d+)\]\.(suggest\w+)$/.exec(d.path)
  if (suggestion) {
    const settlement = c.all.now[`abrechnung/${c.at.slice(c.at.indexOf('/') + 1).replace(/\.json$/, '')}`]
    return (askedNow(c, runs) || releasedNow(c, runs)) && suggestionHolds(stock, settlement, records(at(settlement, '.statements'))[Number(suggestion[1])], suggestion[2] ?? '', d.now)
  }
  const amount = (x: unknown): boolean => typeof x === 'number' || x === undefined
  // Die Zahl der Fehler im Export ist die der Abrechnung von heute.
  if (c.inner === '.json.errors.length') return askedNow(c, runs) && d.now === records(at(c.all.now[`abrechnung/${c.at.slice(c.at.indexOf('/') + 1).replace(/\.json$/, '')}`], '.notices')).filter((x) => x.level === 'error').length
  if (!notice && !oneSided && amount(d.now) && !same(runs.locked, d.now)) return false
  return askedNow(c, runs) && (notice ? has(runs.use) === (notice[2] === '-') : same(runs.use, d.old)
    || (co2 && c.at in runs.use && sameButRestCent(d.old, at(runs.use[c.at], c.inner))))
}
// Der Ausweis der CO₂-Kosten ist derselbe, nur gehen die Teile der Mieter heute genau auf (#1460): je Mieter höchstens ein Cent anders.
// `side` mit dem CO₂-Ausweis von heute, wo sich beide nur im Rest-Cent unterscheiden (#1460); alles andere bleibt, wie es ist.
function withRestCents(side: unknown, now: unknown): unknown {
  const swap = (x: unknown, y: unknown): unknown => isRecord(x) && Array.isArray(x.heating)
    ? { ...x, heating: records(x.heating).map((h, i) => { const co2 = at(y, `.heating[${i}].co2`); return sameButRestCent(h.co2, co2) ? { ...h, co2 } : h }) } : x
  return isRecord(side) && isRecord(side.json) ? { ...side, json: swap(side.json, at(now, '.json')) } : swap(side, now)
}
const CO2_REPORT = /\.heating\[\d+\]\.co2$/
function sameButRestCent(old: unknown, now: unknown): boolean {
  if (!isRecord(old) || !isRecord(now)) return false
  const [before, after] = [records(old.tenants), records(now.tenants)]
  const plain = (x: Loose, list: Loose[]): string => JSON.stringify({ ...x, tenants: list.map((t) => ({ ...t, tenantCents: 0 })) })
  return plain(old, before) === plain(now, after) && after.every((t, i) => {
    const change = Math.abs(num(t, 'tenantCents') - num(before[i], 'tenantCents'))
    return change === 0 || (change === 1 && restCentHolds(now, t))
  })
}
// Mit dem Anteil des Vermieters ergibt der Anteil des Mieters seine CO₂-Kosten auf weniger als einen Cent (dem Satz nach, in Promille),
// und wo alle CO₂-Kosten auf Mieter entfallen, gehen alle Teile zusammen genau auf.
function restCentHolds(co2: unknown, own: unknown): boolean {
  const tenants = records(at(co2, '.tenants'))
  const parts = sum(tenants.map((t) => num(t, 'landlordCents') + num(t, 'tenantCents')))
  const total = num(co2, 'totalCents')
  return Math.abs(((num(own, 'landlordCents') + num(own, 'tenantCents')) * num(co2, 'landlordPermille')) / 1000 - num(own, 'landlordCents')) < 1.5
    && (Math.abs(parts - total) > tenants.length || parts === total)
}
// ---------- Ferne Ablesung, und am selben Wechsel fehlt der Stand des anderen Topfs (#1479) ----------

// 0.29.0 verwendete die Ablesung dort ohne Frage, auch bei „nicht möglich“ und „nicht durchgeführt“. Betroffen ist eine nicht
// geschätzte Wohnung, die an einem Aus- oder Einzug Geräte ohne Stand und daneben eine Ablesung hat; ob sie fern ist, sagt 0.29.0
// selbst: Mit einem Stand auch am anderen Gerät (`locked`) stellt es die Frage und verteilt nicht. Sonst dieselben Läufe wie bei #1444.
const otherPotCache = new WeakMap<object, AnsweredRuns | null>()
function otherPotRuns(stock: CompareStock, c: DifferenceContext): AnsweredRuns | null {
  const cached = otherPotCache.get(c.all.now)
  if (cached !== undefined) return cached
  const estimated = new Set(listOf(stock, 'heatingEstimates').map((e) => e.unitId))
  const units = new Set<unknown>()
  const dates = new Map<string, readonly [unknown, string]>()
  const added: Loose[] = []
  // Aus der Abrechnung von heute nur, wo die Karte beides nennt: einen fehlenden Stand und eine ferne Ablesung.
  for (const [key, settlement] of Object.entries(c.all.now)) {
    if (!key.startsWith('abrechnung/')) continue
    for (const u of records(at(settlement, '.heating')).flatMap((h) => records(at(h, '.self.units')))) for (const b of records(u.boundaries)) {
      if (b.status !== 'missing' || b.far !== true || b.kind !== 'change' || estimated.has(u.unitId)) continue
      units.add(u.unitId)
      dates.set(`${String(u.unitId)}@${String(b.date)}`, [u.unitId, String(b.date)])
      const own = listOf(stock, 'meters').filter((m) => m.unitId === u.unitId && (m.type === 'waerme' || m.type === 'warmwasser'))
      const day = Date.parse(String(b.date))
      const reads = listOf(stock, 'readings').filter((r) => own.some((m) => m.id === r.meterId))
      const far = reads.find((r) => Math.abs(Date.parse(String(r.date)) - day) === num(b, 'offDays') * 86_400_000)
      if (far) for (const m of own) if (!reads.some((r) => r.meterId === m.id && r.date === far.date)) {
        const before = reads.filter((r) => r.meterId === m.id && String(r.date) < String(far.date)).map((r) => num(r, 'value'))
        added.push({ id: `dazu-${String(m.id)}-${String(far.date)}`, meterId: m.id, date: far.date, value: Math.max(0, ...before) })
      }
    }
  }
  const gaps = listOf(stock, 'interimGaps')
  const withAnswer = (status: string): CompareStock => ({ ...stock, interimGaps: [...gaps.filter((g) => !dates.has(`${String(g.unitId)}@${String(g.date)}`)), ...[...dates.values()].map(([unitId, date]) => ({ unitId, date, status, reason: '' }))] } as unknown as CompareStock)
  const runs = dates.size === 0 || c.snapshot !== undefined ? null
    : { split: outputsOf(asKernel(modules029), withAnswer('imprecise'), c.asOf), use: currentOutputs(withAnswer('useReading'), { asOf: c.asOf }), locked: outputsOf(asKernel(modules029), { ...stock, readings: [...listOf(stock, 'readings'), ...added] } as unknown as CompareStock, c.asOf), units }
  otherPotCache.set(c.all.now, runs)
  return runs
}
function otherPotHolds(d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  const runs = otherPotRuns(stock, c)
  if (runs === null) return false
  // Die Karte nennt die ferne Ablesung heute auch neben einem fehlenden Stand.
  const json = c.at.startsWith('export/') ? '.json' : ''
  const boundary = /^(?:\.json)?(\.heating\[\d+\]\.self\.units\[\d+\])(\.boundaries\[\d+\])\.(?:far|offDays)$/.exec(c.inner)
  if (boundary) {
    const [unit, b] = [at(at(c.now, json), boundary[1] ?? ''), at(at(c.now, json), `${boundary[1] ?? ''}${boundary[2] ?? ''}`)]
    return isRecord(unit) && isRecord(b) && runs.units.has(unit.unitId) && b.status === 'missing' && b.far === true
  }
  // Die Warngrenze steht unter den Grundlagen, wo die Frage gestellt oder beantwortet ist. Nach „Ablesung verwenden“ sagt ein Hinweis,
  // dass sie weit daneben liegt, und nach „Nach § 9b Abs. 3“ einer, dass der andere Stand fehlt.
  const there = records(at(at(c.now, json), '.heating')).flatMap((h) => records(at(h, '.self.units'))).flatMap((u) => (runs.units.has(u.unitId) ? records(u.boundaries) : [])).filter((b) => b.status === 'missing' && b.far === true)
  if (/\.legalBasis\.values\{\+practice\.reading-off-warning\}$/.test(c.inner)) return there.length > 0
  if (/\.notices\{\+heating\.interim-reading-far[@}]/.test(c.inner)) return there.some((b) => b.gap === 'useReading')
  if (/\.notices\{\+heating\.no-interim-reading-missed[@}]|\.legalBasis\.values\{\+hkv\.cut\.not-by-consumption\}$/.test(c.inner)) return there.some((b) => b.gap === 'imprecise')
  return answeredHolds(d, stock, c, runs)
}
// `fewer` ist `more` ohne einzelne Nutzer; „unsicher“ und „fehlt“ nennen nichts Neues.
function infoWithout(more: unknown, fewer: unknown): boolean {
  if (!isRecord(more) || !isRecord(fewer)) return false
  const rest = ({ users: _u, uncertain: _c, missing: _m, ...x }: Loose): string => JSON.stringify(x)
  const within = (key: string): boolean => { const have = new Set(((more[key] ?? []) as unknown[]).map((x) => JSON.stringify(x))); return ((fewer[key] ?? []) as unknown[]).every((x) => have.has(JSON.stringify(x))) }
  return rest(more) === rest(fewer) && ['users', 'uncertain', 'missing'].every(within)
}
// Ist an einer geschätzten Wohnung in `side` die Frage offen und die Anlage deshalb nicht verteilt, in `other` aber verteilt?
const lockedOnlyIn = (side: Loose, other: Loose, c: DifferenceContext, runs: AnsweredRuns): boolean => Object.entries(side).filter(([k]) => k.startsWith(`abrechnung/${propertyOf(c)}/`)).some(([k, settlement]) => records(at(settlement, '.heating')).some((h, i) =>
  at(h, '.self.ok') === false && at(other[k], `.heating[${i}].self.ok`) === true
  && records(at(h, '.self.units')).some((u) => runs.units.has(u.unitId) && records(u.boundaries).some((b) => b.kind === 'change' && b.far === true && b.gap !== 'useReading' && b.gap !== 'imprecise'))))
const askedNow = (c: DifferenceContext, runs: AnsweredRuns): boolean => lockedOnlyIn(c.all.now, c.all.old, c, runs)
const releasedNow = (c: DifferenceContext, runs: AnsweredRuns): boolean => lockedOnlyIn(c.all.old, c.all.now, c, runs)

// ---------- Ferne Ablesung eines Topfs, der nach § 9a Abs. 2 nur nach Fläche geht (#1484) ----------

// 0.29.0 fragte auch dort und verteilte bis zur Antwort nicht. Das Maß ist 0.29.0 selbst mit einer Antwort: Was heute ohne Frage
// dasteht, gibt es mit „Ablesung verwenden“ oder mit „Nach § 9b Abs. 3“ genauso aus. Betroffen ist eine Grenze, die dort `far` heißt
// und heute nicht, an einer Anlage mit einem solchen Topf.
type AreaOnlyRuns = { answered: Loose[]; units: ReadonlySet<unknown> }
const areaOnlyCache = new WeakMap<object, AreaOnlyRuns | null>()
function areaOnlyRuns(stock: CompareStock, c: DifferenceContext): AreaOnlyRuns | null {
  const cached = areaOnlyCache.get(c.all.now)
  if (cached !== undefined) return cached
  const dates = new Map<string, readonly [unknown, string]>()
  for (const [key, settlement] of Object.entries(c.all.now)) {
    if (!key.startsWith('abrechnung/')) continue
    records(at(settlement, '.heating')).forEach((h, i) => {
      if (at(h, '.self.agreedArea') === true || !records(at(h, '.self.pots')).some((p) => p.overThreshold === true)) return
      records(at(h, '.self.units')).forEach((u, j) => records(u.boundaries).forEach((b, k) => {
        const before = at(c.all.old[key], `.heating[${i}].self.units[${j}].boundaries[${k}]`)
        if (isRecord(before) && before.date === b.date && before.far === true && b.far === false) dates.set(`${String(u.unitId)}@${String(b.date)}`, [u.unitId, String(b.date)])
      }))
    })
  }
  const gaps = listOf(stock, 'interimGaps')
  const answer = (status: string): Loose => outputsOf(asKernel(modules029), { ...stock, interimGaps: [...gaps, ...[...dates.values()].filter(([unitId, date]) => !gaps.some((g) => g.unitId === unitId && g.date === date)).map(([unitId, date]) => ({ unitId, date, status, reason: '' }))] } as unknown as CompareStock, c.asOf)
  const runs = dates.size === 0 || c.snapshot !== undefined ? null : { answered: [answer('useReading'), answer('imprecise')], units: new Set([...dates.values()].map(([unitId]) => unitId)) }
  areaOnlyCache.set(c.all.now, runs)
  return runs
}
// Steht heute an dieser Stelle dasselbe wie in dem Lauf `side`? Der Vorschlag wird nachgerechnet.
function sameAsRun(d: Difference, stock: CompareStock, c: DifferenceContext, side: Loose): boolean {
  const suggestion = /^(?:abrechnung|export)\/.*\.statements\[(\d+)\]\.(suggest\w+)$/.exec(d.path)
  if (suggestion) {
    const settlement = c.all.now[`abrechnung/${c.at.slice(c.at.indexOf('/') + 1).replace(/\.json$/, '')}`]
    return suggestionHolds(stock, settlement, records(at(settlement, '.statements'))[Number(suggestion[1])], suggestion[2] ?? '', d.now)
  }
  const notice = /^(.*\.(?:notices|legalBasis\.values|rules))\{([+-])([^@}#]+)(?:@([^:}]+):([^}#]+))?(?:#\d+)?\}$/.exec(c.inner)
  if (c.inner === '' && [d.old, d.now].every((x) => x === 'fehlt' || x === 'vorhanden')) return (c.at in side) === (d.now === 'vorhanden')
  if (!(c.at in side)) return false
  if (!notice) return sameEntry(at(side[c.at], c.inner), d.now, c.inner) || (CO2_REPORT.test(c.inner) && sameButRestCent(at(side[c.at], c.inner), d.now))
  const there = records(at(side[c.at], notice[1] ?? '')).some((x) => (x.code ?? x.id) === notice[3] && (notice[4] === undefined || (isRecord(x.subject) && x.subject.kind === notice[4] && x.subject.id === notice[5])))
  return there === (notice[2] === '+')
}
// Die Abzüge aller Mieter einer Anlage ergeben laut ihren Rechenwegen zusammen genau einen halben Cent. 0.29.0 rundete ab, jetzt wird aufgerundet:
// Ein Mieter bekommt einen Cent mehr, der Vermieter trägt ihn; ebenso bei der hälftigen Teilung der Netzentgelte und des Biobrennstoffs nach § 5a. Jede Stelle ändert sich um genau diesen Cent und nur bei diesem Mieter.
function co2HalfCent(d: Difference, c: DifferenceContext): boolean {
  if (typeof d.old !== 'number' || typeof d.now !== 'number' || Math.abs(d.now - d.old) !== 1) return false
  const key = c.at.replace(/^(export|probelauf)/, 'abrechnung').replace(/\.json$/, '')
  const [before, after] = [c.all.old[key], c.all.now[key]].map((x) => records(at(x, '.statements')).flatMap((s) => records(s.rows).filter((r) => r.kind === 'co2Relief' || r.kind === 'gmodgRelief').map((r) => ({ tenancyId: s.tenancyId, id: String(r.costItemId), row: r }))))
  const hits = [...new Set((after ?? []).map((x) => x.id))].flatMap((id) => {
    const [old, now] = [before, after].map((list) => (list ?? []).filter((x) => x.id === id)) as [NonNullable<typeof after>, NonNullable<typeof after>]
    const total = (list: typeof now): number => -sum(list.map((x) => num(x.row, 'shareCents')))
    const exact = sum(now.map((x) => 100 * factorOf(/= (-?[\d.]+(?:,\d+)?) €$/.exec(String(records(x.row.steps)[1]?.value ?? ''))?.[1])))
    const more = now.filter((x, i) => old[i]?.tenancyId === x.tenancyId && num(old[i]?.row, 'shareCents') - num(x.row, 'shareCents') === 1)
    const same = now.filter((x, i) => old[i]?.tenancyId === x.tenancyId && num(old[i]?.row, 'shareCents') === num(x.row, 'shareCents'))
    const half = Math.abs(exact - (Math.floor(exact) + 0.5)) < 0.06 * now.length
    return old.length === now.length && half && total(now) === Math.floor(exact) + 1 && total(old) === Math.floor(exact) && more.length === 1 && same.length === now.length - 1 ? [{ id, tenancyId: more[0]?.tenancyId }] : []
  })
  if (hits.length !== 1) return false
  const [hit] = hits
  const up = d.now > d.old
  const [, root = '', inner = ''] = /^(\.json)?(.*)$/.exec(c.inner) ?? []
  const ownerOf = (prefix: RegExp): unknown => at(c.now, `${root}${prefix.exec(inner)?.[0] ?? '-'}.tenancyId`)
  if (inner === '.claimsCents') return !up
  if (inner.startsWith('.landlord.') || inner.endsWith('.co2.landlordCents')) return up
  if (inner.startsWith('.heating')) return ownerOf(/^\.heating\[\d+\]\.(co2\.tenants|self\.units\[\d+\]\.users)\[\d+\]/) === hit?.tenancyId && up !== inner.endsWith('tenantCents')
  const row = /^\.statements\[\d+\]\.rows\[\d+\]/.exec(inner)?.[0]
  const owner = ownerOf(/^\.(statements|tenants)\[\d+\]/)
  if (row !== undefined) return !up && at(c.now, `${root}${row}.costItemId`) === hit?.id && (inner.endsWith('.totalCents') || owner === hit?.tenancyId)
  return owner === hit?.tenancyId && up === /balance/.test(inner)
}
// Weicht die Abrechnung von heute an dieser Stelle von dem Lauf `side` nur um den Cent aus #1432 oder den Satz zu einem halben Cent ab?
function sameButHalfCent(stock: CompareStock, c: DifferenceContext, side: Loose): boolean {
  const old = side[c.at]
  const all = { ...c.all, old: side }
  const found = c.at in side ? differencesOf(at(old, c.inner), at(c.now, c.inner)) : []
  // Zwei Folgen nennt der Eintrag zu #1432 nicht: Der Anteil der Mieter ist der Rest neben dem des Vermieters, sein Cent kann bei einem anderen fehlen, und der
  // letzte Schritt des Rechenwegs nennt den Betrag der Zeile.
  const follows = (x: Difference): boolean => {
    const inner = `${c.inner}${x.path}`
    const co2 = /^(.*\.co2)\.tenants\[\d+\]\.tenantCents$/.exec(inner)?.[1]
    if (co2 !== undefined) {
      const block = at(c.now, co2)
      return Math.abs(Number(x.now) - Number(x.old)) === 1 && sum(records(at(block, '.tenants')).map((t) => num(t, 'tenantCents') + num(t, 'landlordCents'))) === num(block, 'totalCents')
        && sum(records(at(block, '.tenants')).map((t) => num(t, 'landlordCents'))) === num(block, 'landlordCents')
    }
    if (/\.suggest\w+$/.test(inner)) return sameAsRun({ ...x, path: `${c.at}${inner}` }, stock, c, side)
    // Liegt ein Anteil genau auf einem halben Cent, nennt mal der eine, mal der andere Weg den Rest-Cent; der Betrag ist derselbe.
    const step = /^(.*\.steps\[\d+\])\.(value|term)$/.exec(inner)
    if (step) {
      const [was, is] = [old, c.now].map((y) => String(at(y, `${step[1]}.value`)))
      const [plain, half] = [/ \(Restcent-Verfahren: rechnerisch .*\)$/, /rechnerisch -?[\d.]+,\d\d5 €;/]
      if (was !== is && was?.replace(plain, '') === is?.replace(plain, '') && half.test(`${was}${is}`)) return true
    }
    const row = /^(.*\.rows\[\d+\])\.steps\[\d+\]\.value$/.exec(inner)?.[1]
    return row !== undefined && centsOf(/^(-?[\d.]+,\d\d) €/.exec(String(x.now))?.[1]) === num(at(c.now, row), 'shareCents')
  }
  return found.length > 0 && found.every((x) => co2HalfCent(x, { ...c, old, all, inner: `${c.inner}${x.path}` }) || follows(x))
}
function areaOnlyHolds(d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  const runs = areaOnlyRuns(stock, c)
  if (runs === null) return false
  const json = c.at.startsWith('export/') ? '.json' : ''
  const boundary = /^(?:\.json)?(\.heating\[\d+\]\.self\.units\[\d+\])\.boundaries\[\d+\]\.far$/.exec(c.inner)
  if (boundary) return d.now === false && runs.units.has(at(at(c.now, json), `${boundary[1] ?? ''}.unitId`))
  // Niemand hat mehr eine Ablesung gewählt, und die Warngrenze der Frage steht nicht mehr unter den Grundlagen.
  if (/\.notices\{-heating\.interim-reading-far[@}]|\.legalBasis\.values\{-practice\.reading-off-warning\}$/.test(c.inner)) return true
  return runs.answered.some((side) => sameAsRun(d, stock, c, side) || sameButHalfCent(stock, c, side))
}

// ---------- Fehlende Stände eines Topfs, der nach § 9a Abs. 2 nur nach Fläche geht (#1492) ----------

// 0.29.0 verteilte die Heizkosten dort nicht. Das Maß ist 0.29.0 selbst an dem Bestand mit nachgetragenen Ständen (der Wert des
// nächsten vorhandenen): Der Verbrauch zählt in keinem Topf, also muss jeder Betrag gleich sein. Nachgetragen
// wird nur, was in einem Topf über der Grenze fehlt, an einer Anlage, die 0.29.0 nicht verteilt; fehlt im anderen Topf etwas, bleibt sie
// auch dort gesperrt, nur ohne die Meldungen dieses Topfs.
const filledCache = new WeakMap<object, Loose | null>()
function filledReadings029(stock: CompareStock, c: DifferenceContext): Loose | null {
  const cached = filledCache.get(c.all.now)
  if (cached !== undefined) return cached
  const added = new Map<string, Loose>()
  for (const [key, settlement] of Object.entries(c.all.now)) {
    if (!key.startsWith('abrechnung/')) continue
    records(at(settlement, '.heating')).forEach((h, i) => {
      if (at(c.all.old[key], `.heating[${i}].self.ok`) !== false) return
      const areaOnly = records(at(h, '.self.pots')).filter((p) => p.overThreshold === true).map((p) => p.pot)
      if (areaOnly.length === 0) return
      for (const u of records(at(h, '.self.units'))) for (const b of records(u.boundaries)) for (const missing of records(b.missingMeters)) {
        const meter = listOf(stock, 'meters').find((m) => m.unitId === u.unitId && m.name === missing.name && areaOnly.includes(m.type === 'warmwasser' ? 'water' : 'heating'))
        const near = listOf(stock, 'readings').filter((r) => r.meterId === meter?.id).sort((x, y) => (String(x.date) < String(y.date) ? -1 : 1))
        const value = (near.filter((r) => String(r.date) <= String(b.date)).at(-1) ?? near[0])?.value
        if (meter && value !== undefined) added.set(`${String(meter.id)}@${String(b.date)}`, { id: `nachgetragen-${String(meter.id)}@${String(b.date)}`, meterId: meter.id, date: b.date, value })
      }
    })
  }
  const readings = [...listOf(stock, 'readings'), ...added.values()]
  // Bei einem mitgeschriebenen Aufruf gibt es nur dessen Schnappschuss, also nur die Abrechnung.
  const out = added.size === 0 ? null : c.snapshot !== undefined
    ? Object.fromEntries(Object.keys(c.all.now).filter((key) => key.startsWith('abrechnung/')).map((key) => [key, settle029.computeSettlement({ ...c.snapshot, readings } as unknown as Snapshot)]))
    : outputsOf(asKernel(modules029), { ...stock, readings } as unknown as CompareStock, c.asOf)
  filledCache.set(c.all.now, out)
  return out
}
function filledHolds(d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  const side = filledReadings029(stock, c)
  if (side === null) return false
  // Dieselbe Meldung steht je fehlendem Stand einmal da: Es müssen so viele sein wie dort.
  const notice = /^(.*\.notices)\{[+-](heating\.self-incomplete)@([^:}]+):([^}#]+)(?:#\d+)?\}$/.exec(c.inner)
  const count = (from: Loose): number => records(at(from[c.at], notice?.[1] ?? '')).filter((x) => x.code === notice?.[2] && isRecord(x.subject) && x.subject.kind === notice?.[3] && x.subject.id === notice?.[4]).length
  return notice !== null ? count(side) === count(c.all.now) : sameAsRun(d, stock, c, side)
}

// Daneben kann eine andere Position nur ihren Grund beim Vermieter wechseln: Leerstand, der ohne die Personenzahl der eigenen Wohnung als
// Eigenanteil gilt (#1424). Die Beträge der Position sind dann dieselben, und wie viel es ist, sagt `partsHold`.
function ownVacancyRow(stock: CompareStock, c: DifferenceContext, key: string, row: Loose): boolean {
  const v = verifiedAt(stock, { ...c, at: `abrechnung/${key}` })
  return v !== null && v.traces.some((t) => t.costItemId === row.costItemId) && !v.changed.has(String(row.costItemId)) && partsHold(v, row)
}

// Was an den Zeilen und Summen einer Abrechnung neben den Anteilen steht, gegen seine Quelle: je Zeile Betrag, Kostenart und Text
// der Position, der Lohnanteil nach § 35a aus den Rohwerten, die Gründe beim Vermieter mit ihren Cent, und die Summen. `shown`
// ist die Abrechnung oder ihr Export.
type LaborTrace = Omit<Trace, 'lines'> & { laborCents: number; lines: (Trace['lines'][number] & { laborExact: number; laborCents: number })[] }
function detailsHold(stock: CompareStock, c: DifferenceContext, key: string, old: unknown, shown: unknown): boolean {
  const full = c.all.now[`abrechnung/${key}`]
  const list = c.all.now[`rohwerte/${key}`]
  const traces = new Map((Array.isArray(list) ? list as LaborTrace[] : []).map((t) => [t.costItemId, t]))
  const items = new Map((stock.costItems as readonly unknown[]).filter(isRecord).map((x) => [x.id, x]))
  const allRows = (side: unknown): Loose[] => [...records(at(side, '.statements')).flatMap((st) => records(st.rows)), ...landlordRowsOf(side)]
  const [before, after] = [allRows(old), allRows(shown)]
  const tenantRows = records(at(shown, '.statements')).flatMap((st) => records(st.rows))
  const rowsHold = after.every((row) => {
    const [item, trace] = [items.get(row.costItemId), traces.get(String(row.costItemId))]
    if (item && (row.category !== item.category || row.description !== item.description)) return false
    // Eine Zeile ohne Position (CO₂-Entlastung) nennt als Gesamtbetrag, was alle Mieter zusammen bzw. der Vermieter bekommen.
    const side = landlordRowsOf(shown).includes(row) ? [row] : tenantRows.filter((x) => x.costItemId === row.costItemId)
    if (num(row, 'totalCents') !== (trace ? trace.amountCents : item ? num(item, 'amountCents') : sum(side.map((x) => num(x, 'shareCents'))))) return false
    const same = before.find((x) => x.costItemId === row.costItemId)
    return same === undefined || (same.keyLabel === row.keyLabel && same.description === row.description && same.category === row.category)
  })
  // Der Lohn folgt dem Anteil: exakt sein Teil am Betrag, gerundet auf einen Cent genau.
  const laborHolds = [...traces.values()].every((t) => t.amountCents === 0 || t.lines.every((l) => l.landlord
    || (Math.abs(l.laborExact - (t.laborCents * l.exact) / t.amountCents) <= 1e-6 * Math.max(1, Math.abs(t.laborCents)) && Math.abs(l.laborCents - l.laborExact) <= 1 + 1e-6)))
  if (!rowsHold || !laborHolds) return false
  // Die Gründe beim Vermieter ergeben zusammen die Zeile; Eigennutzung, Pauschale und Inklusivmiete stehen mit den Cent der
  // Rohwerte da, und der Eigenanteil der Abrechnung ist ihre Summe. Der Export nennt keine Gründe.
  const reasons = landlordRowsOf(full).every((row) => {
    const [parts, trace] = [partsOf(row), traces.get(String(row.costItemId))]
    return (parts.length === 0 || sum(parts.map((p) => num(p, 'cents'))) === num(row, 'shareCents'))
      && (!trace || parts.filter((p) => ['selfUse', 'flatRate', 'inclusive'].includes(String(p.reason))).every((p) => trace.lines.some((l) => l.landlord && l.recipient === p.reason && l.cents === p.cents))
        || ownVacancyRow(stock, c, key, row))
  })
  if (!reasons || sum(landlordRowsOf(full).flatMap(partsOf).filter((p) => p.reason === 'selfUse').map((p) => num(p, 'cents'))) !== num(full, 'selfUsedShareCents')) return false
  return records(at(shown, '.statements')).every((st) => {
    const labor = records(st.rows).every((row) => { const t = traces.get(String(row.costItemId)); return !t || num(row, 'labor35aCents') === (t.lines.find((l) => l.recipient === st.tenancyId)?.laborCents ?? 0) })
    if (!labor || num(st, 'total35aCents') !== sum(records(st.rows).map((x) => num(x, 'labor35aCents')))) return false
    // Ohne Umsatzsteuer nennt der Export dieselben Kosten und denselben Saldo als steuerfreien Teil.
    const charge = st.charge
    if (shown === full || !isRecord(charge) || records(charge.byRate).length > 0) return true
    return charge.costsCents === st.totalShareCents && charge.exemptCents === st.totalShareCents && charge.netCents === 0
      && at(charge, '.balance.grossCents') === st.balanceCents && at(charge, '.balance.netCents') === st.balanceCents
  })
}

// Steht eine Position in einer Liste von Zeilen (`path`: eines Mieters oder des Vermieters) heute richtig da? Gefragt wird nach
// der Position, nicht nach dem Platz: Eine Zeile mehr verschiebt die folgenden.
//   - unverändert gegenüber 0.29.0;
//   - eine Heizposition mit den Cent der Rohwerte, die `verifiedUsers` geprüft hat;
//   - eine Zeile ohne eigene Rohwerte (CO₂-Entlastung): die Summe der Stücke, jedes auf den Cent gerundet;
//   - eine Zeile des Vermieters über 0 €, die in 0.29.0 fehlte (#1436).
function rowHolds(id: string, v: VerifiedUsers | null, old: Loose[], now: Loose[], tenancyId: string | null, trace: Trace | undefined, tenants: readonly Loose[]): boolean {
  const [before, after] = [old.find((r) => r.costItemId === id), now.find((r) => r.costItemId === id)]
  if (before !== undefined && after !== undefined && differencesOf(before, after, { numbersOnly: true, limit: 1 }).length === 0) return true
  if (before === undefined && tenancyId === null && isZeroRow(after)) return true
  if (v === null) return false
  const share = num(after, 'shareCents')
  if (v.changed.has(id)) return share === sum((trace?.lines ?? []).filter((l) => (tenancyId === null ? !tenants.some((st) => st.tenancyId === l.recipient) : l.recipient === tenancyId)).map((l) => l.cents))
  if (!id.includes(':')) return false
  // Die Gegenzeile beim Vermieter: was die Mieter von heute zusammen entlastet.
  if (tenancyId === null && share === -sum(tenants.flatMap((st) => records(st.rows)).filter((r) => r.costItemId === id).map((r) => num(r, 'shareCents')))) return true
  const pieces = tenancyId === null ? null : v.pieces.get(tenancyId) ?? [tenancyId]
  const lists = pieces === null ? [landlordRowsOf(v.right)] : v.right.statements.filter((st) => pieces.includes(st.tenancyId)).map((st) => records(st.rows))
  return Math.abs(sum(lists.map((rows) => num(rows.find((r) => r.costItemId === id), 'shareCents'))) - share) <= Math.max(1, v.right.statements.length)
}

// Der Eintrag eines Nutzers im Block der Heizung: jede Zahl die Summe seiner Stücke in 0.29.0 (Cent je Zeile gerundet) oder
// dieselbe wie bisher.
function userEntryHolds(v: VerifiedUsers, listPath: string, entry: Loose, before: readonly Loose[], previous: PreviousHolds): boolean {
  const idOf = (x: Loose): string => String(x.tenancyId ?? x.key)
  const pieces = v.pieces.get(idOf(entry)) ?? [idOf(entry)]
  const parts = records(at(v.right, listPath)).filter((x) => pieces.includes(idOf(x)))
  const was = before.find((x) => idOf(x) === idOf(entry))
  const holds = (value: unknown, path: string): boolean => {
    if (isRecord(value)) return Object.entries(value).every(([k, x]) => holds(x, `${path}.${k}`))
    if (typeof value !== 'number' || Object.is(at(was, path), value) || previous(entry.tenancyId, path, value)) return true
    const rows = path.endsWith('Cents') ? Math.max(1, num(entry, path.slice(1).replace('Cents', 'Rows')), 5) : 0
    const want = parts.map((x) => at(x, path)).filter((x): x is number => typeof x === 'number')
    return want.length > 0 && (Math.abs(sum(want) - value) <= Math.max(parts.length * rows, 1e-6 * Math.max(1, Math.abs(value))) || want.every((x) => x === value))
  }
  return holds(entry, '')
}
// Eine Stelle im Block der Heizung: dieselbe wie in 0.29.0 am zerlegten Bestand, oder in einem richtigen Eintrag eines Nutzers.
function usersBlockHolds(d: Difference, v: VerifiedUsers, old: unknown, now: unknown, inner: string, previous: PreviousHolds): boolean {
  if (Object.is(at(v.right, inner), d.now)) return true
  // Ein ganzer Eintrag, den nur eine Seite hat: Er steht mit denselben Zahlen am zerlegten Bestand, oder fehlt auch dort.
  if (isRecord(d.now) && isRecord(at(v.right, inner)) && differencesOf(at(v.right, inner), d.now, { numbersOnly: true, limit: 1 }).length === 0) return true
  // Grenzen und Ablesungen einer Wohnung: jede steht so auch am zerlegten Bestand (dort mit den Rändern der Überschneidung mehr).
  const marks = /^(.*\.(?:boundaries|readings))(?:\[(\d+)\].*|\.length)$/.exec(inner)
  if (marks) {
    // `overlapEdge` (#1444) kannte 0.29.0 nicht: Ab dem Tag danach kommt ein Mietverhältnis dazu, oder an diesem Tag endet eins.
    const plain = (x: Loose): string => JSON.stringify({ ...x, gap: null, overlapEdge: undefined })
    const edgeHolds = (x: Loose): boolean => {
      if (x.overlapEdge === undefined) return true
      const users = records(at(now, (marks[1] ?? '').replace(/\.boundaries$/, '.users')))
      const next = new Date(Date.parse(`${String(x.date)}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
      return x.overlapEdge === 'start' ? users.some((u) => u.from === next) && !users.some((u) => u.to === x.date) : users.some((u) => u.to === x.date) && !users.some((u) => u.from === next)
    }
    const known = new Set(records(at(v.right, marks[1] ?? '')).map(plain))
    const list = records(at(now, marks[1] ?? ''))
    return (marks[2] === undefined ? list : [list[Number(marks[2])]]).filter(isRecord).every((x) => known.has(plain(x)) && edgeHolds(x))
  }
  // Ein ganzer Block (CO₂, Angaben nach § 6a), den es in 0.29.0 ohne Verteilung nicht gab.
  if (/^\.heating\[\d+\]\.(co2|info)$/.test(inner)) {
    const [list, right] = ['.users', '.tenants'].map((k) => at(d.now, k)).filter(Array.isArray).length > 0 ? [d.now, at(v.right, inner)] : [undefined, undefined]
    return list !== undefined && right !== undefined && ['.users', '.tenants'].every((k) => records(at(list, k)).every((x) => userEntryHolds(v, `${inner}${k}`, x, [], previous)))
  }
  // Der doppelt berechnete Teil einer Überschneidung (#1445): Mit ihm tragen alle Nutzer zusammen wie in 0.29.0 am zerlegten Bestand.
  const over = /^(\.heating\[\d+\]\.self)\.overlapCents$/.exec(inner)?.[1]
  if (over !== undefined) {
    const allUsers = (side: unknown): Loose[] => records(at(side, `${over}.units`)).flatMap((u) => records(u.users))
    const carried = (side: unknown): number => sum(allUsers(side).map((u) => num(u, 'heatingCents') + num(u, 'waterCents')))
    return v.lage.overlap && typeof d.now === 'number' && Math.abs(carried(now) + d.now - carried(v.right)) <= 6 * allUsers(v.right).length
  }
  const m = /^(.*\.(?:users|tenants))(?:\[(\d+)\].*|\.length)$/.exec(inner)
  if (!m) return false
  const [list, before] = [records(at(now, m[1] ?? '')), records(at(old, m[1] ?? ''))]
  const entry = m[2] === undefined ? undefined : list[Number(m[2])]
  return (entry === undefined ? list : [entry]).every((x) => userEntryHolds(v, m[1] ?? '', x, before, previous))
}

// Was eine Abrechnung nicht verteilt (es fehlt eine Angabe): Position, Betrag und Grund, ohne die Kennungen der Mieter.
const undistributedOf = (settlement: unknown): string[] => records(at(settlement, '.undistributed')).map((x) => String(x.costItemId))
const undistributedText = (settlement: unknown): string => JSON.stringify(records(at(settlement, '.undistributed')).map((x) => [x.costItemId, x.cents, x.codes]))

// Der Vergleich mit dem Vorjahr (§ 6a HeizkostenV): Verbrauch und Tage eines Nutzers stehen so in der Abrechnung des Vorjahrs von
// heute, und deren Heizung ist bestätigt.
type PreviousHolds = (tenancyId: unknown, path: string, value: number) => boolean
function previousOf(stock: CompareStock, c: DifferenceContext, key: string, now: unknown, inner: string): PreviousHolds {
  const before = key.replace(/(\d{4})(-\d{2})$/, (_, year: string, month: string) => `${Number(year) - 1}${month}`)
  const plantId = at(now, `${/^\.heating\[\d+\]/.exec(inner)?.[0]}.plantId`)
  return (tenancyId, path, value) => {
    const m = /^\.(?:(heating|water)\.prev|prevDays)$/.exec(path)
    if (!m || typeof tenancyId !== 'string' || usersAt(stock, c, before) === null) return false
    const users = records(at(c.all.now[`abrechnung/${before}`], '.heating')).filter((h) => h.plantId === plantId).flatMap((h) => records(at(h, '.self.units'))).flatMap((u) => records(u.users)).filter((u) => u.tenancyId === tenancyId)
    return users.length > 0 && Math.abs(value - sum(users.map((u) => num(u, m[1] === undefined ? 'days' : `${m[1]}Consumption`)))) <= (m[1] === undefined ? 0 : 1)
  }
}

// Die Abrechnungen, aus denen die Anlage V eines Jahres ihre Eigenanteile nimmt: jede, die das Kalenderjahr berührt.
const settlementsOfYear = (c: DifferenceContext): string[] => {
  const year = yearOf(c)
  return Object.keys(c.all.now).filter((k) => k.startsWith(`abrechnung/${propertyOf(c)}/`)).filter((k) => {
    const [from, to] = [at(c.all.now[k], '.period.from'), at(c.all.now[k], '.period.to')]
    return typeof from === 'string' && typeof to === 'string' && from <= `${year}-12-31` && to >= `${year}-01-01`
  }).map((k) => k.slice(k.indexOf('/') + 1)).filter(ownSettlement(c))
}
// Der Vergleich rechnet jede Anlage auch für sich; eine Abrechnung ist das nur, wo die des Objekts ihre Positionen nicht trägt.
const ownSettlement = (c: DifferenceContext) => (key: string, _i: number, all: readonly string[]): boolean => (!key.includes('/anlage:') || !records(c.all.now[`rohwerte/${key}`]).some((t) => all.some((k) => !k.includes('/anlage:') && records(c.all.now[`rohwerte/${k}`]).some((x) => x.costItemId === t.costItemId))))
// Der Eigenanteil am Übertrag aus dem Brennstoffvorrat eines Jahres (#1446): bei einer abgeschlossenen Abrechnung, wie sie ihn
// festhält, sonst aus der Rechnung von heute. `closed`: ob eine abgeschlossene dabei ist.
function stockCarryOf(stock: CompareStock, c: DifferenceContext, keys: readonly string[] = settlementsOfYear(c)): { cents: number; closed: boolean } {
  let closed = false
  // Eine Anlage ohne getrennte Abrechnung steht in der des Objekts, auch wenn deren Zeitraum in einem anderen Jahr endet.
  const stockIds = (key: string): string[] => records(c.all.now[`rohwerte/${key}`]).map((t) => String(t.costItemId)).filter((id) => id.startsWith('stock:'))
  const holder = (key: string): string => {
    const ids = stockIds(key)
    const found = key.includes('/anlage:') && ids.length > 0 ? Object.keys(c.all.now).find((k) => k.startsWith('rohwerte/') && !k.includes('/anlage:') && stockIds(k.slice('rohwerte/'.length)).includes(String(ids[0]))) : undefined
    return found === undefined ? key : found.slice('rohwerte/'.length)
  }
  const cents = sum([...new Set(keys.map(holder))].map((key) => {
    const plant = /anlage:([^/]+)\//.exec(key)?.[1]
    const own = listOf(stock, plant === undefined ? 'closedSettlements' : 'closedHeatingSettlements')
      .find((x) => x.propertyId === propertyOf(c) && x.period === key.slice(key.lastIndexOf('/') + 1) && (plant === undefined || x.plantId === plant))
    const frozen = own?.selfUseByItem
    if (isRecord(frozen)) {
      closed = true
      return sum(Object.entries(frozen).filter(([id]) => id.startsWith('stock:')).map(([, x]) => num(x, 'selfCents')))
    }
    return sum(landlordRowsOf(c.all.now[`abrechnung/${key}`]).filter((r) => String(r.costItemId).startsWith('stock:')).flatMap((r) => partsOf(r)).filter((p) => p.reason === 'selfUse').map((p) => num(p, 'cents')))
  }))
  return { cents, closed }
}
// Was in der Anlage V und im Probelauf aus richtigen Abrechnungen folgt. Jede Abrechnung des Jahres, in der sich eine Heizposition
// geändert hat, ist von `verifiedUsers` bestätigt; die Anlage V nimmt den Eigenanteil je Position, wie die Abrechnung ihn heute
// nennt, alle Summen bleiben (`taxSumsHoldWithPrivate`), und die Quote stimmt nach ihrer Definition.
// `window`: Auf demselben Blatt folgt eine andere Position der Nutzung Tag für Tag (`privateWindowCase`, etwa Müll neben einer Wohnung, die im
// Lauf des Jahres außerhalb liegt). Deren Beträge und die Summen deckt der Eintrag dieser Lage, die Heizpositionen der hiesige.
function usersFollow(issue: 1425 | 1426 | 1436, d: Difference, stock: CompareStock, c: DifferenceContext, window = false): boolean {
  const numbers = typeof d.old === 'number' && typeof d.now === 'number'
  if (c.at.startsWith('probelauf/')) {
    const key = c.at.slice(c.at.indexOf('/') + 1)
    const v = usersAt(stock, c, key)
    if (issue === 1436 || v === null || (v.lage.overlap || v.lage.backwards ? 1426 : 1425) !== issue) return false
    // Dieselbe Abrechnung wie oben: je Mieter ihr Saldo, die Forderungen ihre Summe.
    const balances = new Map(records(at(c.all.now[`abrechnung/${key}`], '.statements')).map((st) => [st.tenancyId, num(st, 'balanceCents')]))
    const tenants = records(at(c.now, '.tenants'))
    return numbers && tenants.length === balances.size && tenants.every((t) => balances.get(t.tenancyId) === t.balanceCents)
      && num(c.now, 'claimsCents') === sum([...balances.values()].map((b) => Math.max(0, -b)))
  }
  const keys = settlementsOfYear(c)
  const lagen = keys.map((key) => usersAt(stock, c, key))
  const zero = keys.some((key) => landlordRowsOf(c.all.now[`abrechnung/${key}`]).some((r) => isZeroRow(r) && !landlordRowsOf(c.all.old[`abrechnung/${key}`]).some((x) => x.costItemId === r.costItemId)))
  const moved = lagen.filter((v) => v !== null && v.changed.size > 0)
  const found = moved.some((v) => v?.lage.overlap || v?.lage.backwards) ? 1426 : moved.length > 0 ? 1425 : zero ? 1436 : null
  if (found !== issue) return false
  // Der Eigenanteil je Position, heute gegen 0.29.0, wie die Abrechnungen ihn nennen. Ist eine abgeschlossen, bleibt das Blatt bei
  // ihrem Eigenanteil, auch am Restbestand (`stockCarryOf`).
  const closed = new Set(['closedSettlements', 'closedHeatingSettlements'].flatMap((list) => listOf(stock, list)).filter((x) => x.propertyId === propertyOf(c)).map((x) => x.period))
  const selfOf = (side: Loose, alsoClosed = false): Map<string, number> => {
    const by = new Map<string, number>()
    for (const key of keys) for (const r of landlordRowsOf(side[`abrechnung/${key}`]).filter((x) => alsoClosed || !closed.has(key.slice(key.lastIndexOf('/') + 1)))) for (const p of partsOf(r)) if (p.reason === 'selfUse') by.set(String(r.costItemId), (by.get(String(r.costItemId)) ?? 0) + num(p, 'cents'))
    return by
  }
  const [was, is] = [selfOf(c.all.old), selfOf(c.all.now)]
  const shiftOf = new Map([...is.keys(), ...was.keys()].map((id) => [id, (is.get(id) ?? 0) - (was.get(id) ?? 0)]))
  const unsettled = new Set(lagen.filter((v) => v !== null).flatMap((v) => undistributedOf(v.right)))
  const heating = new Set(lagen.flatMap((v) => [...(v?.changed ?? [])]))
  // Nur eine Heizposition, eine Zeile über 0 € oder eine mit eigenem Leerstand ohne Personenzahl darf ihren Eigenanteil ändern.
  const allowed = (id: string): boolean => heating.has(id) || keys.some((key) => landlordRowsOf(c.all.now[`abrechnung/${key}`]).some((r) => r.costItemId === id && isZeroRow(r)))
  const ownVacant = (id: string): boolean => keys.flatMap((key) => landlordRowsOf(c.all.now[`abrechnung/${key}`]).filter((r) => r.costItemId === id).map((r) => ownVacancyRow(stock, c, key, r))).every((x) => x)
  if ([...shiftOf].some(([id, cents]) => cents !== 0 && !allowed(id) && !ownVacant(id))) return false
  // Der abziehbare Teil in Prozent: der Betrag ohne den Eigenanteil, gerundet auf zwei Stellen.
  if (/^\.expenses\.items\[\d+\]\.deductiblePercent$/.test(c.inner)) {
    const x = at(c.now, parentOf(c.inner))
    const amount = num(x, 'amountCents')
    if (amount === 0 || d.now !== Math.round(((amount - num(x, 'privateCents')) * 10000) / amount) / 100) return false
  }
  if (!isRecord(c.now)) return false
  const alone = taxSumsHoldWithPrivate(c.old, c.now, shiftOf, is, unsettled)
  if (alone && window) return false
  if (!alone) {
    const counted = (row: Loose): boolean => !heating.has(String(row.costItemId)) && (sheetByDay(stock, c).has(String(row.costItemId)) || besideOutside(stock, row) !== null) && privateByWindow(stock, c, row)
    if (!taxSumsHoldWithPrivate(c.old, c.now, shiftOf, is, unsettled, new Map(), counted) || !percentHolds(c) || !notesHold(stock, c) || !cutsHold(stock, c, heating)) return false
    const place = /^\.expenses\.items\[\d+\]/.exec(c.inner)
    if (window === (place !== null && heating.has(String(at(c.now, `${place[0]}.costItemId`))))) return false
  }
  const most = sum((stock.costItems as { id: string; amountCents: number }[]).filter((x) => heating.has(x.id)).map((x) => Math.abs(x.amountCents))) + 2
  if (isRecord(c.now.cheapRent) && !cheapRentHolds(c.old, c.now, (before, after) => Math.abs(after - before) <= most, true)) return false
  if (/\.surplus\w+Cents$/.test(c.inner)) return numbers && num(d, 'now') - num(d, 'old') === num(at(c.old, '.expenses'), 'deductibleCents') - num(at(c.now, '.expenses'), 'deductibleCents')
  if (c.inner === '.expenses.stockCarrySelfCents') return Math.abs(num(d, 'now') - stockCarryOf(stock, c).cents) <= 1
  // Eine abgeschlossene Abrechnung nennt an einer Position einen anderen Eigenanteil als die Rechnung von heute: genau dann steht
  // der Hinweis da.
  if (c.inner === '.closedSelfUseDiffers') {
    const live = selfOf(c.all.now, true)
    return (d.now === true) === records(at(c.now, '.expenses.items')).some((x) => x.allocation === 'settlement' && num(x, 'privateCents') !== (live.get(String(x.costItemId)) ?? 0))
  }
  // Der Eigenanteil laut Abrechnung, oder (Kosten mehrerer Zeiträume) die Summe der Positionen, die ihr folgen.
  if (c.inner === '.selfUsedShareCents') return numbers && [sum(keys.map((key) => num(c.all.now[`abrechnung/${key}`], 'selfUsedShareCents'))), sum(records(at(c.now, '.expenses.items')).filter((x) => x.allocation === 'settlement').map((x) => num(x, 'privateCents')))].includes(num(d, 'now'))
  // Daneben die Vorauszahlungen einer Zeit außerhalb der Abrechnung (#1423), Tag für Tag nachgezählt.
  if (/\.tenancies\[\d+\]\.prepaidOutsideCents$/.test(c.inner)) return d.old === undefined && unbilledHolds(stock, c)
  return /^\.(cheapRent\.units\[\d+\]\.(gratuitousCents|paidFactor|tenancies\[\d+\]\.(chargesCents|entgeltCents|quotePercent|verdict))|expenses\.((items|groups)\[\d+\]\.(categories\[\d+\]\.)?)?(deductibleCents|gratuitousCents|privateCents|deductiblePercent)|expenses\.items\[\d+\]\.(allocation|steps(\.length|\[\d+\](\.(label|term))?)))$/.test(c.inner)
}

// Eine Abrechnung, die in 0.29.0 fehlte: Der Mieter hat am zerlegten Bestand eine, mit denselben Vorauszahlungen, und jede Zeile steht
// richtig da. Eine, die heute fehlt: Auch am zerlegten Bestand hat er keine, oder sie steht heute an einem anderen Platz.
function statementEntryHolds(v: VerifiedUsers, d: Difference, old: unknown, now: unknown, traces: readonly Trace[]): boolean {
  const [st, tenants] = [isRecord(d.now) ? d.now : null, records(at(now, '.statements'))]
  const rightOf = (id: string): Loose[] => (v.right.statements as unknown as Loose[]).filter((x) => (v.pieces.get(id) ?? [id]).includes(String(x.tenancyId)))
  if (st === null) return isRecord(d.old) && (rightOf(String(d.old.tenancyId)).length === 0 || tenants.some((x) => x.tenancyId === (d.old as Loose).tenancyId))
  const id = String(st.tenancyId)
  const right = rightOf(id)
  const was = records(at(old, '.statements')).find((x) => x.tenancyId === id)
  if (right.length === 0) return false
  if (num(st, 'prepaymentCents') !== (was ? num(was, 'prepaymentCents') : sum(right.map((x) => num(x, 'prepaymentCents'))))) return false
  return records(st.rows).every((r) => rowHolds(String(r.costItemId), v, records(was?.rows), records(st.rows), id, traces.find((t) => t.costItemId === r.costItemId), tenants))
}

// Eine Abweichung der Abrechnung, des Exports oder der Rohwerte aus einer dieser Lagen.
//   - 1425 und 1426: `verifiedUsers` bestätigt jede geänderte Heizposition; gedeckt ist, was an ihr hängt.
//   - 1436: nur die Zeile des Vermieters über 0 € und die Plätze der Zeilen danach.
function usersHold(issue: 1425 | 1426 | 1436, d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  if (/^(steuer|probelauf)\//.test(c.at)) return usersFollow(issue, d, stock, c)
  const key = c.at.startsWith('rechnung/') ? c.at.slice(c.at.indexOf('/') + 1, c.at.lastIndexOf('/')) : c.at.slice(c.at.indexOf('/') + 1)
  const v = issue === 1436 ? null : usersAt(stock, c, key)
  if (issue !== 1436 && (v === null || (v.lage.overlap || v.lage.backwards ? 1426 : 1425) !== issue)) return false
  if (c.at.startsWith('rohwerte/')) {
    const own = itemOfDifference(c)
    return v !== null && own !== null && v.changed.has(own) && detailsHold(stock, c, key, c.all.old[`abrechnung/${key}`], c.all.now[`abrechnung/${key}`])
  }
  // 0.29.0 rechnete diese Heizkostenabrechnung nicht (am Rand der Überschneidung schien ein Stand zu fehlen), oder heute fragt
  // Mietfuchs am Wechsel zur Eigennutzung erst nach einer fernen Ablesung. Mit der Abrechnung entstehen und fallen die
  // Rechnung je Mieter (hier nur die Auskunft, dass es ohne Umsatzsteuer keine gibt) und die Grundlage im CO₂-Blatt.
  if (c.at.startsWith('rechnung/')) {
    const has = (side: Loose): boolean => records(at(side[`abrechnung/${key}`], '.statements')).some((st) => st.tenancyId === c.at.slice(c.at.lastIndexOf('/') + 1))
    const [side, there, missing] = c.old === undefined ? [c.now, c.all.now, c.all.old] : [c.old, c.all.old, c.all.now]
    return v !== null && (c.old === undefined || c.now === undefined) && isRecord(side) && side.$fehler === 'Rechnung ohne Umsatzsteuer' && has(there) && !has(missing)
  }
  if (c.at.startsWith('co2-blatt/')) {
    // Die Grundlage gilt für alle Anlagen des Gebäudes zusammen und steht so in einer seiner Abrechnungen.
    const co2Of = (side: Loose): Loose[] => Object.keys(side).filter((k) => k.startsWith(`abrechnung/${propertyOf(c)}/`)).flatMap((k) => records(at(side[k], '.heating'))).map((h) => h.co2).filter(isRecord)
    const [basis, there, missing] = d.old === null ? [d.now, c.all.now, c.all.old] : [d.old, c.all.old, c.all.now]
    return v !== null && c.inner === '.billing.basis' && (d.old === null || d.now === null) && !records(at(missing[`abrechnung/${key}`], '.heating')).some((h) => isRecord(h.co2))
      && co2Of(there).some((x) => ['emissionsKg', 'kgPerM2', 'areaM2', 'landlordPermille'].every((f) => Object.is(x[f], at(basis, `.${f}`))) && x.totalCents === at(basis, '.co2Cents'))
  }
  const json = c.at.startsWith('export/') ? '.json' : ''
  const [old, now] = [at(c.old, json), at(c.now, json)]
  const inner = c.inner.slice(json.length)
  if (!sumsHold(old, now) || !detailsHold(stock, c, key, old, now)) return false
  const m = /^\.(statements\[(\d+)\]|landlord)\.rows(?:\.length|\[(\d+)\](?:\..+)?)$/.exec(inner)
  if (m) {
    const place = `.${m[1]}.rows`
    const [rowsOld, rowsNow] = [records(at(old, place)), records(at(now, place))]
    // Der Export nennt keine Gründe; die Zeile über 0 € zeigt dort die Abrechnung.
    const full = m[2] === undefined && json !== '' ? landlordRowsOf(c.all.now[`abrechnung/${key}`]) : rowsNow
    const fullOld = m[2] === undefined && json !== '' ? landlordRowsOf(c.all.old[`abrechnung/${key}`]) : rowsOld
    const tenants = records(at(now, '.statements'))
    const tenancyId = m[2] === undefined ? null : String(tenants[Number(m[2])]?.tenancyId)
    const traces = c.all.now[`rohwerte/${key}`] as Trace[]
    // Eine andere Zahl von Zeilen liegt an denen, die nur eine Seite hat; die übrigen erklärt ihre eigene Stelle.
    const alone = [...rowsOld.filter((r) => !rowsNow.some((x) => x.costItemId === r.costItemId)), ...rowsNow.filter((r) => !rowsOld.some((x) => x.costItemId === r.costItemId))]
    const ids = m[3] === undefined ? alone.length > 0 ? alone : [...rowsOld, ...rowsNow] : [rowsOld[Number(m[3])], rowsNow[Number(m[3])]]
    if (issue === 1436 && (tenancyId !== null || !full.some((r) => isZeroRow(r) && !fullOld.some((x) => x.costItemId === r.costItemId)))) return false
    // Neben der neuen Zeile kann eine andere Position aus einem der übrigen Gründe anders verteilt sein: Ihre Zeile führt genau, was der geprüfte Kern dem Vermieter gibt.
    const other = issue === 1436 ? verifiedAt(stock, c) : null
    const elsewhere = (id: string): boolean => {
      const [x, row] = [other?.changed.get(id), full.find((r) => r.costItemId === id)]
      return other !== null && other.right && x !== undefined && row !== undefined && issuesOf(x, other).length > 0 && partsHold(other, row)
        && num(row, 'shareCents') === sum(x.now.lines.filter((l) => !tenants.some((st) => st.tenancyId === l.recipient)).map((l) => l.cents))
    }
    return ids.filter(isRecord).every((r) => rowHolds(String(r.costItemId), v, fullOld, full, tenancyId, traces.find((t) => t.costItemId === r.costItemId), tenants) || elsewhere(String(r.costItemId)))
  }
  if (v === null) return false
  if (inner.startsWith('.heating[')) return usersBlockHolds(d, v, old, now, inner, previousOf(stock, c, key, now, inner))
  const notice = /^\.(notices|legalBasis\.values)\{([+-])([^@}]+)(?:@([^:}]+):([^}#]+))?(?:#\d+)?\}$/.exec(inner)
  if (notice) {
    // Wie oft die Meldung dasteht: am zerlegten Bestand mindestens so oft wie heute, wenn eine dazukam, höchstens so oft, wenn
    // eine wegfiel (ein Hinweis je Wechsel, und ein Auszug vor dem Einzug ist keiner) oder genau diese dort nicht steht.
    const count = (side: unknown): number => records(at(side, `.${notice[1]}`)).filter((x) => (x.code ?? x.id) === notice[3]
      && (notice[4] === undefined || (isRecord(x.subject) && x.subject.kind === notice[4] && x.subject.id === notice[5]))).length
    if (notice[2] === '+') return count(v.right) >= count(now)
    // Der Kürzungssatz ohne Zwischenablesung steht im Rechtsstand nur, solange ein Hinweis dazu dasteht.
    if (notice[3] === 'hkv.cut.not-by-consumption' && !records(at(now, '.notices')).some((x) => String(x.code).startsWith('heating.no-interim-reading'))) return true
    return count(v.right) <= count(now) || (isRecord(d.old) && !records(at(v.right, `.${notice[1]}`)).some((x) => x.text === (d.old as Loose).text))
  }
  // Verteilte 0.29.0 die Heizung gar nicht (ihr schien am Wechsel ein Stand zu fehlen), kommen mit der Verteilung ganze Teile dazu:
  // die Abrechnung eines Mieters und die Blöcke der Heizung. Es sind die der zerlegten Bestände.
  if (inner === '.undistributed') return undistributedText(v.right) === undistributedText(now)
  if (inner === '.statements.length') {
    const owner = new Map([...v.pieces].flatMap(([id, list]) => list.map((piece) => [piece, id] as const)))
    const want = new Set(v.right.statements.map((st) => owner.get(st.tenancyId) ?? st.tenancyId))
    return records(at(now, '.statements')).every((st) => want.has(String(st.tenancyId)) || records(at(old, '.statements')).some((x) => x.tenancyId === st.tenancyId))
  }
  // Die ganze Abrechnung eines Mieters, die nur eine Seite hat: Jede ihrer Zeilen ist richtig, und Anteil, Saldo und Vorschlag folgen
  // daraus (`statementFaults`). Dazu die Vorauszahlungen wie am zerlegten Bestand.
  const whole = /^\.statements\[(\d+)\]$/.exec(inner)
  if (whole) return statementEntryHolds(v, d, old, now, c.all.now[`rohwerte/${key}`] as Trace[])
  // Der Export nennt die Fehler der Abrechnung von heute.
  if (json !== '' && /^\.(errors(\.length|\[\d+\](\.code)?)|draft)$/.test(inner)) {
    const errors = records(at(c.all.now[`abrechnung/${key}`], '.notices')).filter((n) => n.level === 'error').map((n) => n.code)
    return records(at(now, '.errors')).every((e) => errors.includes(e.code)) && at(now, '.draft') === (records(at(now, '.errors')).length > 0)
  }
  const suggested = /^\.statements\[(\d+)\]\.(suggest\w+)$/.exec(inner)
  if (suggested) {
    const full = c.all.now[`abrechnung/${key}`]
    return suggestionHolds(stock, full, records(at(full, '.statements'))[Number(suggested[1])], suggested[2] ?? '', d.now)
  }
  return /^\.(statements\[\d+\]\.(totalShareCents|total35aCents|balanceCents|charge\..+)|landlord\.totalCents|selfUsedShareCents)$/.test(inner)
}

// ---------- Personenschlüssel: Tage, an denen keine Einheit Personen trägt (#1421) ----------

// Die Abrechnungen, an denen eine Ausgabe hängt: die des Zeitraums, für die Anlage V und den Probelauf des Jahres alle, die
// das Kalenderjahr berühren. Jede muss sich nachrechnen lassen.
function personGapSettlements(stock: CompareStock, c: DifferenceContext): Verified[] | null {
  // Abrechnung, Export und Rohwerte: genau dieser Fall (auch die Heizkostenabrechnung einer Anlage).
  if (/^(abrechnung|export|rohwerte)\//.test(c.at)) { const v = verifiedAt(stock, c); return v === null ? null : [v] }
  const rules = rulesOf((stock.properties ?? []).find((p) => p.id === propertyOf(c)))
  const text = yearOf(c).replace(/\.json$/, '')
  // Dazu die Abrechnung jeder Position, die im Jahr bezahlt ist oder ihm zugeordnet: Die Anlage V nimmt sie dort mit deren
  // Eigenanteil, auch wenn der Zeitraum das Jahr nicht berührt (Wasser 2025/2026, bezahlt 2027).
  // Eine Heizposition steht in der Abrechnung, in der ihre Heizperiode aufgeht, oder in der eigenen Heizkostenabrechnung.
  const near = /^\d{4}$/.test(text) ? periodsBetween(rules, `${Number(text) - 3}-01-01`, `${Number(text) + 3}-12-31`).map((p) => p.key as string) : []
  const paid = listOf(stock, 'costItems').filter((x) => near.length > 0 && x.propertyId === propertyOf(c) && (String(x.taxYear) === text || String(x.paidOn ?? '').startsWith(text))).flatMap((x) => {
    for (const key of near) {
      const s = snapshotAt(stock, c, `${propertyOf(c)}/${key}`)
      if (s?.costItems.some((y) => y.id === x.id)) return [key]
      const part = (s?.heatingParts ?? []).find((h) => h.items.some((y) => y.id === x.id))
      if (part !== undefined) return [part.separate ? `anlage:${part.plantId}/${part.period.key}` : key]
    }
    return []
  })
  const keys = /^\d{4}$/.test(text) ? [...new Set([...periodsBetween(rules, `${text}-01-01`, `${text}-12-31`).map((p) => p.key as string), ...paid])] : [text]
  const list = keys.map((key) => verifiedAt(stock, { ...c, at: `abrechnung/${propertyOf(c)}/${key}`, old: c.all.old[`abrechnung/${propertyOf(c)}/${key}`], now: c.all.now[`abrechnung/${propertyOf(c)}/${key}`] }))
  // Dazu die Heizkostenabrechnungen mit eigenem Zeitraum, an denen sich etwas geändert hat (die Anlage V nennt ihren Eigenanteil).
  const plants = !c.at.startsWith('steuer/') ? [] : Object.keys(c.all.now).filter((k) => k.startsWith(`abrechnung/${propertyOf(c)}/anlage:`) && JSON.stringify(c.all.now[k]) !== JSON.stringify(c.all.old[k]))
    .map((at) => verifiedAt(stock, { ...c, at, old: c.all.old[at], now: c.all.now[at] }))
  const every = [...list, ...plants]
  return every.every((v): v is Verified => v !== null) ? every : null
}
// Die Lagen am Personenschlüssel und am Vorwegabzug, die in einer Abrechnung zusammentreffen können. Jede Abrechnung ist vom
// unabhängigen Rechner bestätigt, jede geänderte Position liegt in einer Lage aus `ISSUE_ITEMS`, und mindestens eine in der gefragten. Was über Positionen summiert
// (Anlage V, Probelauf), deckt der Eintrag der ersten Lage, die vorkommt.
const PERSON_ISSUES = [1421, 1422, 1428, 1447, ...METER_ISSUES, 1547, 1554, 1615]
function personGapOnly(stock: CompareStock, c: DifferenceContext, issue: number): Verified[] | null {
  const list = personGapSettlements(stock, c)
  if (list === null || list.some((v) => !v.right) || list.every((v) => v.changed.size === 0)) return null
  const all = list.flatMap((v) => [...v.changed.values()].map((x) => issuesOf(x, v)))
  const found = all.flat().filter((k) => PERSON_ISSUES.includes(k))
  if (all.some((k) => k.length === 0) || !found.includes(issue)) return null
  return !/^(steuer|probelauf)\//.test(c.at) || Math.min(...found) === issue ? list : null
}
// Um wie viele Cent die Anteile der Mieter an den geänderten Positionen zusammen höchstens anders sind (für Summen und Salden).
const personGapShift = (list: readonly Verified[]): number => sum(list.flatMap((v) => [...v.changed.values()].flatMap((x) => {
  const tenants = new Set(v.snapshot.tenancies.map((t) => t.id))
  return [...tenants].map((id) => Math.abs((x.now.lines.find((l) => l.recipient === id)?.cents ?? 0) - (x.old?.lines.find((l) => l.recipient === id)?.cents ?? 0)))
})))

// Der Probelauf nennt auf beiden Seiten genau die Salden der Abrechnung desselben Zeitraums, und die Forderungen sind ihre Summe.
function dryRunHolds(c: DifferenceContext): boolean {
  const of = `abrechnung/${c.at.slice(c.at.indexOf('/') + 1)}`
  return records(at(c.now, '.tenants')).length > 0 && isRecord(c.all.now[of]) && isRecord(c.all.old[of]) && dryRunSide(c.old, c.all.old[of]) && dryRunSide(c.now, c.all.now[of])
}

// Die Summenproben der Anlage V, wenn sich auch der Eigenanteil einzelner Positionen ändern darf (#1421: Tage nur mit
// Eigennutzung ohne Personenzahl sind Eigenanteil): Privat, abziehbar und gekürzt ergeben je Position, Kostenart, Gruppe und im
// Ganzen denselben Betrag wie in 0.29.0; der private Teil ändert sich nur an den Positionen in `privateShift` und genau um den
// dort genannten Betrag oder folgt der Besitzzeit und den Tagen außerhalb (`byWindow`; `privateNow`: an einer nicht verteilten Position der private Teil selbst, #1424); die Ebenen gehen ineinander auf, und die Kürzung aller Positionen ist die aller Wohnungen.
// **Die Höhe folgt der Zuordnung der Position** (`allocation` im Blatt): „laut Abrechnung“ ändert sich der private Teil genau
// um die Cent des Eigenanteils der Abrechnung, „nach Fläche“ (Einheiten außerhalb der Abrechnungseinheit, das ganze Gebäude
// zählt) gar nicht. Bei jeder anderen Zuordnung bindet der Eintrag nur Ort und Richtung.
// `selfNow`: der Eigenanteil je Position in der Abrechnung von heute; ist er gegeben, bindet bei „laut Abrechnung“ er selbst (0.29.0
// teilte eine Position, die seine Abrechnung nicht verteilte, nach Fläche, dann gibt es keinen Unterschied der Abrechnungen).
// `unsettled`: die Positionen, die die Abrechnung heute nicht verteilt; sie teilt das Blatt nach Fläche, statt nach der Abrechnung.
function taxSumsHoldWithPrivate(old: unknown, now: unknown, privateShift: ReadonlyMap<string, number>, selfNow?: ReadonlyMap<string, number>, unsettled?: ReadonlySet<string>, privateNow: ReadonlyMap<string, number> = new Map(), byWindow: (row: Loose) => boolean = () => false): boolean {
  // Nach der Zuordnung der Position: „laut Abrechnung“ ist der private Teil genau der Eigenanteil der Abrechnung, „nach
  // Fläche“ hängt er nicht an ihr und ändert sich nicht; sonst gilt die Richtung.
  const fits = (got: number, most: number, allocation: unknown): boolean => (allocation === 'settlement' ? got === most : allocation === 'area' ? got === 0 : got === 0 || got * most > 0)
  const [eo, en] = [at(old, '.expenses'), at(now, '.expenses')]
  const three = (x: unknown): number => num(x, 'deductibleCents') + num(x, 'gratuitousCents') + num(x, 'privateCents')
  const [io, inow] = [records(at(eo, '.items')), records(at(en, '.items'))]
  const [go, gn] = [records(at(eo, '.groups')), records(at(en, '.groups'))]
  if (three(eo) !== three(en) || io.length !== inow.length || go.length !== gn.length) return false
  if (!inow.every((x, i) => three(x) === three(io[i]) && ['costItemId', 'amountCents'].every((f) => Object.is(x[f], io[i]?.[f]))
    && (privateNow.has(String(x.costItemId)) && x.allocation === 'settlement' ? x.privateCents === privateNow.get(String(x.costItemId))
      : byWindow(x) ? true
      : selfNow !== undefined && num(x, 'privateCents') === num(io[i], 'privateCents') && (privateShift.get(String(x.costItemId)) ?? 0) === 0 ? true
      : selfNow !== undefined && x.allocation === 'settlement' ? num(x, 'privateCents') === (selfNow.get(String(x.costItemId)) ?? 0)
      : unsettled?.has(String(x.costItemId)) && x.allocation === 'area' && io[i]?.allocation === 'settlement' ? num(x, 'privateCents') >= 0 && num(x, 'privateCents') <= num(x, 'amountCents')
      : fits(num(x, 'privateCents') - num(io[i], 'privateCents'), privateShift.get(String(x.costItemId)) ?? 0, x.allocation)))) return false
  for (const [i, g] of gn.entries()) {
    const [co, cn] = [records(go[i]?.categories), records(g.categories)]
    if (three(g) !== three(go[i]) || co.length !== cn.length || !cn.every((x, k) => three(x) === three(co[k]))) return false
    if (sum(cn.map((x) => num(x, 'gratuitousCents'))) !== num(g, 'gratuitousCents') || sum(cn.map((x) => num(x, 'deductibleCents'))) !== num(g, 'deductibleCents')) return false
  }
  const cut = num(en, 'gratuitousCents')
  if (sum(inow.map((x) => num(x, 'gratuitousCents'))) !== cut || sum(gn.map((x) => num(x, 'gratuitousCents'))) !== cut) return false
  if (sum(inow.map((x) => num(x, 'deductibleCents'))) !== num(en, 'deductibleCents') || sum(inow.map((x) => num(x, 'privateCents'))) !== num(en, 'privateCents')) return false
  return sum(records(at(now, '.cheapRent.units')).map((u) => num(u, 'gratuitousCents'))) === cut
}

// Wo der Zeitraum abgeschlossen ist und die Position so auf dem Papier stand, gilt der Eigenanteil des Papiers: Dort ändert sich in der Anlage V
// nichts, nur `closedSelfUseDiffers` sagt, ob heute ein anderer herauskäme. `null`, wo die Rechnung von heute gilt.
function paperSelf(v: Verified, item: SnapshotCostItem): number | null {
  const paper = v.snapshot.closedSettlement
  if (!paper?.selfUseByItem || (paper.itemTotals && paper.itemTotals[item.id] !== item.amountCents)) return null
  return paper.selfUseByItem[item.id]?.selfCents ?? 0
}
// Eine Heizposition steht auch in der Abrechnung ihrer Anlage: Es genügt, dass eine von beiden abgeschlossen ist.
const onPaper = (list: readonly Verified[], id: string): boolean => list.some((v) => v.snapshot.costItems.some((x) => x.id === id && paperSelf(v, x) !== null))
function paperDiffers(list: readonly Verified[], side: Readonly<Record<string, unknown>>): boolean {
  return list.some((v) => v.snapshot.costItems.some((item) => {
    const paper = paperSelf(v, item)
    const trace = records(side[`rohwerte/${v.key}`]).find((t) => t.costItemId === item.id)
    return paper !== null && paper !== sum(records(trace?.lines).filter((l) => l.recipient === 'selfUse').map((l) => num(l, 'cents')))
  }))
}

// Was der Eigenanteil je Position in der Anlage V bewegt: der Eigenanteil der Abrechnungen, die das Jahr berühren, heute gegen
// 0.29.0. `now`: der private Teil einer Position ohne Verteilung (#1424). `null`, wenn eine Zeile nicht zu ihren Rohwerten passt.
function privateOf(list: readonly Verified[], c: DifferenceContext): { shift: Map<string, number>, now: Map<string, number> } | null {
  const found = { shift: new Map<string, number>(), now: new Map<string, number>() }
  // Eine Position, die das Haus aus der Heizkostenabrechnung übernimmt, steht in beiden: gezählt wird sie einmal.
  const seen = new Set<string>()
  for (const v of list) {
    const rowsOf = (all: Readonly<Record<string, unknown>>): Loose[] => records(at(all[`abrechnung/${v.key}`], '.landlord.rows'))
    const [before, after] = [rowsOf(c.all.old), rowsOf(c.all.now)]
    if (after.some((row) => !partsHold(v, row))) return null
    for (const id of new Set([...before, ...after].map((row) => String(row.costItemId)))) {
      if (seen.has(id)) continue
      seen.add(id)
      if (onPaper(list, id)) continue
      const of = (rows: readonly Loose[]): number => sum(rows.filter((row) => row.costItemId === id).map((row) => partCents(row, 'selfUse')))
      const delta = of(after) - of(before)
      if (delta !== 0) found.shift.set(id, (found.shift.get(id) ?? 0) + delta)
    }
    for (const row of after) if (typeof row.selfWithoutBasisCents === 'number' && !onPaper(list, String(row.costItemId))) found.now.set(String(row.costItemId), row.selfWithoutBasisCents)
  }
  return found
}
// Die Anlage V folgt der Abrechnung (#1421, #1422, #1424, #1428): Privat, abziehbar und gekürzt ergeben überall denselben Betrag,
// der private Teil ändert sich nur um den Eigenanteil der Abrechnung, die Quote stimmt nach ihrer Definition, die Kürzung jeder Position nach `cutsHold`.
// Teilte 0.29.0 nach der Fläche des ganzen Gebäudes und heute die Abrechnung, die denselben Eigenanteil schon damals auswies, bleibt der Betrag bis auf
// das Runden gleich: höchstens ein Cent.
function areaToBill(c: DifferenceContext, row: Loose): boolean {
  const before = records(at(c.old, '.expenses.items')).find((x) => x.costItemId === row.costItemId)
  return before?.allocation === 'area' && row.allocation === 'settlement' && before.settlementPrivateCents === row.privateCents && Math.abs(num(row, 'privateCents') - num(before, 'privateCents')) <= 1
}
// „Laut Abrechnung“ geteilt ist der private Teil ihr Eigenanteil, gleich wonach 0.29.0 ihn teilte.
const asSettled = (stock: CompareStock, c: DifferenceContext, row: Loose): boolean => row.allocation === 'settlement' && !ownedPartOfYear(stock, c) && num(row, 'privateCents') === settledPrivate(c, String(row.costItemId))
// Verteilt die Abrechnung eine Position nicht, teilt die Anlage V sie nach Fläche. Fehlte einer eigenen Wohnung die Fläche, setzte 0.29.0 gar nichts als privat an; jetzt zählen
// die übrigen eigenen mit Fläche und Tagen (#1556). Nur im Kalenderjahr, ohne Zimmer, Kauf und Verkauf.
function sizedPrivate(stock: CompareStock, c: DifferenceContext, row: Loose): boolean {
  const before = records(at(c.old, '.expenses.items')).find((x) => x.costItemId === row.costItemId)
  const item = listOf(stock, 'costItems').find((x) => x.id === row.costItemId)
  if (!item || before?.allocation !== 'unsplittable' || row.allocation !== 'area' || num(before, 'privateCents') !== 0 || item.period !== `${yearOf(c)}-01` || ownedPartOfYear(stock, c)) return false
  const all = listOf(stock, 'units').filter((u) => u.propertyId === item.propertyId)
  if (all.some((u) => typeof u.parentUnitId === 'string')) return false
  const days = eachDay(`${yearOf(c)}-01-01`, `${yearOf(c)}-12-31`)
  const units = all.filter((u) => takesPartIn(item, String(u.id))).map((u) => ({ area: Math.max(0, num(u, 'areaM2')), own: days.filter((d) => usageOn(u as unknown as Parameters<typeof usageOn>[0], d) === 'eigen').length }))
  const whole = sum(units.map((u) => u.area)) * days.length
  return whole > 0 && units.some((u) => u.area === 0 && u.own > 0) && Math.abs(num(row, 'privateCents') - (num(item, 'amountCents') * sum(units.map((u) => u.area * u.own))) / whole) <= 0.5001
}
// Fehlt beim Rest des Hauptzählers einer Einheit die Fläche, nennt der Rechenweg jetzt die Schätzung (#1605). Sonst bleibt die Position, wie sie war, und privat ist
// genau der Eigenanteil der Abrechnung; jede genannte Einheit hat wirklich keine Fläche.
const HINTED = /^Für (.+) fehlt die Fläche, und der Messwert fehlt ganz oder zeitweise\. /
function hintedOnly(stock: CompareStock, c: DifferenceContext, row: Loose): boolean {
  const before = records(at(c.old, '.expenses.items')).find((x) => x.costItemId === row.costItemId)
  const hints = records(row.steps).flatMap((x) => (x.label === 'Hinweis' ? [HINTED.exec(String(x.value))?.[1]] : [])).filter((x) => x !== undefined)
  const units = listOf(stock, 'units').filter((u) => u.propertyId === propertyOf(c))
  const nameOf = (u: Loose): string => { const flat = units.find((x) => x.id === u.parentUnitId); return flat ? `${String(u.name)} in der Wohnung ${String(flat.name)}` : String(u.name) }
  const bare = (x: Loose | undefined): string => JSON.stringify({ ...x, steps: records(x?.steps).filter((y) => !(y.label === 'Hinweis' && HINTED.test(String(y.value)))) })
  // Ohne Fläche ist auch ein Zimmer, dessen Wohnung keine hat.
  const sizeless = units.filter((u) => !(num(u, 'areaM2') > 0) || units.some((x) => x.id === u.parentUnitId && !(num(x, 'areaM2') > 0))).map(nameOf)
  return hints.length === 1 && String(hints[0]).split(/, | und /).every((name) => sizeless.includes(name)) && bare(row) === bare(before) && (ownedPartOfYear(stock, c) || num(row, 'privateCents') === settledPrivate(c, String(row.costItemId)))
}
// Das Blatt eines Jahres, in dem sich nur etwas ändert, weil einer Einheit die Fläche fehlt (#1556, #1605): Jede geänderte Position ist nach `sizedPrivate`, `hintedOnly`
// oder der Abrechnung nachgerechnet, die Summen folgen aus ihnen, und an der verbilligten Vermietung ändert sich nichts.
function sizelessChange(d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  if (!isRecord(c.now) || !isRecord(c.old) || JSON.stringify(c.old.cheapRent) !== JSON.stringify(c.now.cheapRent)) return false
  const before = records(at(c.old, '.expenses.items'))
  const rows = records(at(c.now, '.expenses.items')).map((row, i) => ({ row, same: JSON.stringify(row) === JSON.stringify(before[i]), own: sizedPrivate(stock, c, row) || hintedOnly(stock, c, row) }))
  if (!rows.some((x) => x.own) || rows.some((x) => !x.same && !x.own && !asSettled(stock, c, x.row))) return false
  const changed = new Set(rows.filter((x) => !x.same).map((x) => String(x.row.costItemId)))
  if (!percentHolds(c) || !taxSumsHoldWithPrivate(c.old, c.now, new Map(), undefined, undefined, undefined, (row) => changed.has(String(row.costItemId)))) return false
  const place = /^\.expenses\.items\[(\d+)\]\./.exec(c.inner)
  if (place) return rows[Number(place[1])]?.own === true
  return !/\.surplus\w+Cents$/.test(c.inner) || (typeof d.old === 'number' && typeof d.now === 'number' && d.now - d.old === num(at(c.old, '.expenses'), 'deductibleCents') - num(at(c.now, '.expenses'), 'deductibleCents'))
}
function taxFollowsBill(list: readonly Verified[], d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  const own = privateOf(list, c)
  if (own === null) return false
  const numbers = typeof d.old === 'number' && typeof d.now === 'number'
  const delta = numbers ? (d.now as number) - (d.old as number) : 0
  // Der Eigenanteil laut Abrechnung steht im Blatt neben der Aufteilung, auch im Kaufjahr, das nach der Besitzzeit teilt.
  if (c.inner === '.selfUsedShareCents') return shareHolds(stock, c)
  if (c.inner.endsWith('.settlementPrivateCents') && d.now === null) { const row = at(c.now, parentOf(c.inner)); return isRecord(row) && areaToBill(c, row) }
  if (c.inner.endsWith('.settlementPrivateCents')) return numbers && delta === own.shift.get(String(at(c.now, `${parentOf(c.inner)}.costItemId`)))
  // Die Umlagen der Quote sind der Anteil des Mieters an den Positionen: Sie ändern sich hier um mehr als sonst (`SHIFT_LIMIT`),
  // aber höchstens um die Beträge der geänderten Positionen.
  const ids = new Set([...own.shift.keys(), ...own.now.keys(), ...list.flatMap((v) => [...v.changed.keys()])])
  const most = sum(list.flatMap((v) => v.snapshot.costItems.filter((x) => ids.has(x.id)).map((x) => Math.abs(x.amountCents)))) + 2
  if (!isRecord(c.now) || !percentHolds(c) || !taxSumsHoldWithPrivate(c.old, c.now, own.shift, undefined, undefined, own.now, (row) => areaToBill(c, row) || sizedPrivate(stock, c, row) || asSettled(stock, c, row)) || !cutsHold(stock, c, ids)) return false
  if (isRecord(c.now.cheapRent) && !cheapRentHolds(c.old, c.now, (before, after) => Math.abs(after - before) <= most, true)) return false
  // Ein Schritt mehr oder weniger verschiebt die folgenden: nur an einer Position, deren Verteilung oder Aufteilung sich geändert hat.
  const step = /^(\.expenses\.items\[\d+\])\.steps\[\d+\]\./.exec(c.inner)
  if (step) return ids.has(String(at(c.now, `${step[1]}.costItemId`))) || ['privateCents', 'gratuitousCents'].some((field) => num(at(c.old, step[1] ?? ''), field) !== num(at(c.now, step[1] ?? ''), field))
  if (!/\.surplus\w+Cents$/.test(c.inner)) return true
  return numbers && delta === num(at(c.old, '.expenses'), 'deductibleCents') - num(at(c.now, '.expenses'), 'deductibleCents')
}
// Der Hinweis nannte einem Mieter nur den verschobenen Rest-Cent (#1547): Jede genannte Position hat genau 0,01 €, ist bei ihm nicht vereinbart, verteilt heute
// geprüft an die übrigen, und die Zeile des Vermieters führt dafür einen Cent weniger. `undefined`, wenn es nicht um diesen Hinweis geht.
function agreedCentGone(d: Difference, stock: CompareStock, c: DifferenceContext): boolean | undefined {
  const id = /^\.notices\{-allocation\.not-agreed@tenancy:([^}]+)\}$/.exec(c.inner)?.[1]
  if (id === undefined) return undefined
  const v = verifiedAt(stock, c)
  if (v === null || !v.right || d.now !== undefined) return false
  const named = [...String(at(d.old, '.finding')).matchAll(/„([^“]+)“ \((-?[\d.,]+) €\)/g)].map((m) => ({ name: m[1], euro: m[2] }))
  const partOf = (side: unknown, item: string): number => sum(records(at(side, '.landlord.rows')).filter((r) => r.costItemId === item).map((r) => partCents(r, 'notAgreed')))
  return named.length > 0 && named.every((x) => {
    const hits = [...v.changed.values()].filter((y) => y.item.description === x.name)
    const [hit] = hits
    return x.euro === '0,01' && hits.length === 1 && hit !== undefined && (hit.item.notAgreedTenancyIds ?? []).includes(id) && issuesOf(hit, v).includes(1547) && partOf(c.old, hit.item.id) - partOf(c.now, hit.item.id) === 1
  })
}
// Die Bedingung der Einträge, deren Lage eine Position anders verteilt (#1421, #1422, #1428, #1447); was sie verlangt, steht bei #1421.
function personsChange(issue: number, d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  // „Zeit ohne Personen“ an einer Position, deren Beträge gleich blieben (sie lag schon ganz beim Vermieter): nur wo der unabhängige
  // Rechner solche Tage zählt.
  const said = /^\.notices\{\+persons\.gap@costItem:([^}]+)\}$/.exec(c.inner)
  const settled = said ? verifiedAt(stock, c) : null
  const quiet = settled?.snapshot.costItems.find((x) => x.id === said?.[1] && !settled.changed.has(x.id))
  if (settled && quiet) {
    if (d.old !== undefined || !settled.right || (quiet.commercialShare ? 1422 : 1421) !== issue || !supports(settled.snapshot, quiet)) return false
    const own = dayByDay(settled.snapshot, quiet)
    return own.kind === 'shares' && (own.daysWithoutPersons ?? 0) > 0
  }
  const list = personGapOnly(stock, c, issue)
  if (list === null) return false
  const numbers = typeof d.old === 'number' && typeof d.now === 'number'
  if (c.at.startsWith('steuer/')) return taxFollowsBill(list, d, stock, c)
  if (c.at.startsWith('probelauf/')) return numbers && Math.abs((d.now as number) - (d.old as number)) <= personGapShift(list)
  const [v] = list
  if (v === undefined) return false
  const notice = /^\.notices\{\+(?:persons\.gap|devices\.gap|commercial-share\.kind-changed)@costItem:([^}]+)\}$/.exec(c.inner)
  if (notice) return d.old === undefined && v.changed.has(notice[1] ?? '')
  // Jeder andere Hinweis braucht seine eigene Bedingung; „ohne Verteilbasis“ prüft `distributionChange` an der Position.
  if (c.inner.includes('.notices{') && !c.inner.includes('{+item.no-basis@')) return false
  if (/\.landlord\.rows(\.length|\[\d+\](\.|$))/.test(c.inner)) {
    // Eine neue Zeile verschiebt die folgenden: verglichen wird je Position, nicht je Platz. Die Zeilen der geänderten
    // Positionen prüft `distributionChange` gegen die Rohwerte (hier über die Summe des Vermieters gefragt).
    const rowsOf = (side: unknown): Loose[] => records(at(c.at.startsWith('export/') ? at(side, '.json') : side, '.landlord.rows'))
    const [before, after] = [rowsOf(c.old), rowsOf(c.now)]
    // Eine Position mit derselben Verteilung kann nur den Grund wechseln (#1424).
    const bare = (row: Loose | undefined): string => JSON.stringify({ ...row, landlordParts: null, selfWithoutBasisCents: null })
    const same = (id: unknown): boolean => {
      const [x, y] = [before.find((r) => r.costItemId === id), after.find((r) => r.costItemId === id)]
      return JSON.stringify(x) === JSON.stringify(y) || (y !== undefined && bare(x) === bare(y) && partsHold(v, y))
    }
    const ids = [...new Set([...before, ...after].map((r) => r.costItemId))]
    return ids.every((id) => v.changed.has(String(id)) || same(id)) && before.every((r) => after.some((x) => x.costItemId === r.costItemId))
      && distributionChange(sumIssue([...v.changed.values()].flatMap((x) => issuesOf(x, v))), stock, { ...c, inner: `${c.at.startsWith('export/') ? '.json' : ''}.landlord.totalCents` })
  }
  return distributionChange(issue, stock, c)
}

// Eine Seite des Vorwegabzugs liegt an jedem ihrer Tage außerhalb der Abrechnung (#1591): 0.29.0 verteilte die Position nicht, heute bleibt nur der Betrag
// dieser Seite beim Vermieter. Hier steht, was sich an der Form ändert: der Hinweis fällt weg, und Zeilen kommen dazu. Die Beträge decken #1422 und #1447.
function freshRowHolds(row: Loose, full: Loose, v: Verified): boolean {
  const item = v.changed.get(String(row.costItemId))?.item
  if (!item || row.totalCents !== item.amountCents || row.key !== item.key || row.category !== item.category || row.description !== item.description) return false
  if ((item.labor35aCents ?? 0) === 0 && num(row, 'labor35aCents') !== 0) return false
  // Der Export nennt den Vorwegabzug nicht; er steht an derselben Zeile der Abrechnung (`full`).
  const side = full.commercialShare
  if (full.shareCents !== row.shareCents || full.basisText !== row.basisText || isRecord(side) !== (item.commercialShare != null)) return false
  const quantity = /^([\d.,]+) von ([\d.,]+) \S/.exec(String(row.basisText))
  if (quantity === null) return false
  const [mine, all] = [quantity[1], quantity[2]].map((x) => Number(String(x).replace(/\./g, '').replace(',', '.')))
  const pot = !isRecord(side) ? item.amountCents : side.side === 'rest' ? item.amountCents - num(side, 'deductedCents') : num(side, 'deductedCents')
  // Gibt es diese Seite nur an einem Teil der Tage, trägt sie nur deren Teil („für 59 von 365 Tagen“).
  const time = /, für ([\d.]+) von ([\d.]+) Tagen$/.exec(String(row.basisText))
  const part = time ? Number(String(time[1]).replace(/\./g, '')) / Number(String(time[2]).replace(/\./g, '')) : 1
  // Die Menge steht auf zwei Stellen gerundet da.
  return mine !== undefined && all !== undefined && all > 0 && Math.abs((mine / all) * pot * part - num(row, 'shareCents')) <= 1 + (0.01 / all) * Math.abs(pot)
}
function outsideSideChange(d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  const v = verifiedAt(stock, c)
  if (v === null || !v.right || [...v.changed.values()].some((x) => issuesOf(x, v).length === 0)) return false
  const tenants = new Set(v.snapshot.tenancies.map((t) => t.id))
  const paid = (t: Trace | undefined): boolean => t !== undefined && t.lines.some((l) => tenants.has(l.recipient) && l.cents !== 0)
  // Nicht verteilt war sie in 0.29.0 und ist es heute nicht mehr, und jeder Mieter trägt erst heute etwas.
  const turned = new Set([...v.changed].filter(([, x]) => deductsWithConversion(x.item, v) && someUnitLeaves(v) && at(x.old, '.forced') === true && at(x.now, '.forced') === false && !paid(x.old)).map(([id]) => id))
  const notice = /\.notices\{-item\.no-basis@costItem:([^}]+)\}$/.exec(c.inner)
  if (notice) return d.now === undefined && turned.has(notice[1] ?? '')
  const raw = /^(\[\d+\])\.forced$/.exec(c.inner)
  if (raw) return d.old === true && d.now === false && turned.has(String(at(c.now, `${raw[1]}.costItemId`)))
  const statement = /^(.*\.statements\[\d+\])\.(?:rows(?:\.length|\[\d+\])|suggestionScaling)$/.exec(c.inner)?.[1]
  if (statement === undefined) return false
  const [before, after] = [records(at(c.old, `${statement}.rows`)), records(at(c.now, `${statement}.rows`))]
  const had = new Set(before.map((r) => r.costItemId))
  const added = after.filter((r) => !had.has(r.costItemId))
  const id = String(at(c.now, `${statement}.tenancyId`))
  // Jede neue Zeile gehört zu einer solchen Position und nennt die Cent der Rohwerte, keine frühere fehlt.
  if (added.length === 0 || added.length !== after.length - before.length || !before.every((r) => after.some((x) => x.costItemId === r.costItemId))) return false
  if (!added.every((r) => turned.has(String(r.costItemId)) && num(r, 'shareCents') === (v.changed.get(String(r.costItemId))?.now.lines.find((l) => l.recipient === id)?.cents ?? 0))) return false
  // Eine ganze neue Zeile: Betrag, Schlüssel und Bezeichnung sind die der Position, und Menge mal Betrag dieser Seite ergibt den Anteil.
  if (/\.rows\[\d+\]$/.test(c.inner)) {
    const row = d.now
    if (d.old !== undefined || !isRecord(row)) return false
    // Eine frühere Zeile, die nach hinten gerückt ist, steht unverändert da oder mit den Cent ihrer eigenen, bestätigten Korrektur.
    const line = v.changed.get(String(row.costItemId))?.now.lines.find((l) => l.recipient === id)
    if (!added.includes(row) && num(row, 'shareCents') !== (line?.cents ?? Number.NaN)) return differencesOf(before.find((r) => r.costItemId === row.costItemId), row, { limit: 1 }).length === 0
    const sheet = records(at(c.all.now[`abrechnung/${c.at.slice(c.at.indexOf('/') + 1)}`], '.statements')).find((x) => x.tenancyId === id)
    const full = records(sheet?.rows).find((x) => x.costItemId === row.costItemId)
    return full !== undefined && freshRowHolds(row, full, v)
  }
  // Ohne eine einzige Zeile mit einem Betrag gab es nichts, wonach der Vorschlag der Vorauszahlung hochzurechnen war.
  return !c.inner.endsWith('.suggestionScaling') || (d.old === 'none' && before.every((x) => num(x, 'shareCents') === 0))
}

// Zwischenzähler ohne Lücke getauscht (#1554): Heute kommt überall heraus, was 0.29.0 am Bestand mit durchgehenden Zählern ausgibt, jede Zahl, jede Zeile
// und jeder Hinweis. Trifft eine andere Lage dazu, bindet je Position dasselbe Maß (`asSwappedThrough`).
// Die genauen Beträge der Rohwerte auf ein Millionstel Cent: Zwei Zähler zusammengezählt ergeben an der letzten Stelle eine andere Fließkommazahl als einer.
const rounded = (x: unknown): unknown => (Array.isArray(x) && x.every((l) => isRecord(l) && typeof l.exact === 'number') ? x.map((l) => ({ ...(l as Loose), exact: Math.round(num(l, 'exact') * 1e6) / 1e6 })) : x)
const through029 = new WeakMap<object, Record<string, unknown> | null>()
function swappedSubChange(d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  if (!through029.has(stock)) {
    const through = (stock.costItems as readonly unknown[]).reduce<CompareStock | null>((s, x) => subMetersThrough(s ?? stock, (x as SnapshotCostItem).id) ?? s, null)
    through029.set(stock, through === null ? null : outputsOf(asKernel(modules029), through, c.asOf))
  }
  const right = through029.get(stock)?.[c.at]
  if (right === undefined) return false
  const listed = /^(.*\.(?:notices|values))\{[+-]([^@}]+)/.exec(c.inner)
  const count = (side: unknown): number => records(at(side, listed?.[1] ?? '')).filter((n) => (n.code ?? n.id) === listed?.[2]).length
  if (listed) return count(right) === count(c.now) || personsChange(1554, d, stock, c)
  const bare = (side: unknown): unknown => { const x = rounded(at(side, part)); return Array.isArray(x) && x.every(isRecord) ? x.map((r) => ({ ...r, steps: null })) : isRecord(x) && /\.rows\[\d+\]$/.test(part) ? { ...x, steps: null } : x }
  // Kommen Zeilen dazu, nennt der Vergleich ihre Anzahl und jede ganze Zeile; hier gilt auch jede Zahl darin, bis auf den Rechenweg, der jeden Zähler einzeln nennt.
  const part = c.inner.endsWith('.length') ? c.inner.slice(0, -'.length'.length) : c.inner
  return differencesOf(bare(right), bare(c.now), { numbersOnly: true, limit: 1 }).length === 0 || ((part === c.inner || c.at.startsWith('steuer/')) && personsChange(1554, d, stock, c))
}

// ---------- Hinweise zur Personenzahl an einem Laden mit Vorwegabzug (#1422) ----------

// Den Vorwegabzug teilen die Gewerbeeinheiten nach Fläche oder Einheiten; nach Personen geht nur der Rest. Ein Laden, der den
// ganzen Zeitraum Gewerbe ist, zählt an einer solchen Position also nirgends nach Personen, und zwei Hinweise entfallen: die Frage
// nach seinen Personen und sein Leerstand unter „Leerstand beim Personenschlüssel“. Kein Betrag hängt daran.
function shopHintGone(d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  const v = verifiedAt(stock, c)
  const items = v?.snapshot.costItems.filter((x) => x.key === 'persons') ?? []
  if (v === null || !items.some((x) => x.commercialShare)) return false
  const days = eachDay(v.snapshot.period.from, v.snapshot.period.to)
  const shop = (u: Snapshot['units'][number]): boolean => days.every((day) => kindOn(u, day) === 'gewerbe')
  // Zählt die Einheit an einer Position nach Personen?
  const counts = (u: Snapshot['units'][number]): boolean => items.some((x) => (!x.participantUnitIds || x.participantUnitIds.includes(u.id)) && !(x.commercialShare && shop(u)))
  if (/\.notices\{-basis\.vacancy-persons\}$/.test(c.inner)) {
    return d.now === undefined && !v.snapshot.units.some((u) => counts(u) && isDwellingIn(v.snapshot, u, days)
      && days.some((day) => usageOn(u, day) === 'vermietet' && tenanciesOn(v.snapshot, u.id, day).length === 0))
  }
  const place = /\.notices\{([+-])basis\.tenancy-nonresidential-no-persons@tenancy:([^}#]+)\}$/.exec(c.inner)
  const unit = v.snapshot.units.find((u) => u.id === v.snapshot.tenancies.find((t) => t.id === place?.[2])?.unitId)
  if (!place || unit === undefined) return false
  // Der Hinweis hängt am ersten Mietverhältnis seiner Liste: Fällt ein Laden davor weg, steht er am nächsten.
  const had = records(at(c.old, '.notices')).some((n) => n.code === 'basis.tenancy-nonresidential-no-persons')
  return place[1] === '-' ? d.now === undefined && !counts(unit) : d.old === undefined && had && counts(unit)
}

// ---------- Leerstand ist Eigenanteil, solange die Personenzahl der eigenen Wohnung fehlt (#1424) ----------

// `issue`: 1424 an einer Position nach Personen, 1450 am Zähler einer Wohnung mit Zimmern; was über Positionen summiert, deckt der
// Eintrag der ersten Lage, die vorkommt.
// Dasselbe an einer Position, die niemand trägt, mit Umbau oder ohne Fläche (#1590): der Eigenanteil nach `askedShares`, in der Abrechnung noch mit dem Teil der Einheiten
// außerhalb, und der Hinweis an genau so einer Wohnung.
function askedAtBill(list: readonly Verified[], d: Difference, c: DifferenceContext): boolean {
  const [v] = list
  if (!v || !c.at.startsWith('abrechnung/') || d.old !== undefined) return false
  // In der Abrechnung nimmt eine Einheit außerhalb an keiner Seite teil.
  const inside = { ...v.snapshot, units: v.snapshot.units.filter((u) => !eachDay(v.snapshot.period.from, v.snapshot.period.to).every((x) => usageOn(u, x) === 'ausgenommen')) }
  const wanted = (item: SnapshotCostItem): number | null => { const x = askedShares(inside, item, [], v.snapshot.period, true); return x === null ? null : x.privateShare * item.amountCents }
  const notice = /^\.notices\{\+basis\.self-no-persons@unit:([^}#]+)\}$/.exec(c.inner)
  if (notice) return v.snapshot.units.some((u) => u.id === notice[1] && u.selfPersons == null && eachDay(v.snapshot.period.from, v.snapshot.period.to).some((x) => usageOn(u, x) === 'eigen')) && v.snapshot.costItems.some((x) => (wanted(x) ?? 0) > 0)
  const row = /^(\.landlord\.rows\[\d+\])\.selfWithoutBasisCents$/.exec(c.inner)
  const now = row ? at(c.now, row[1] ?? '') : undefined
  const item = isRecord(now) ? v.snapshot.costItems.find((x) => x.id === now.costItemId) : undefined
  const cents = item ? wanted(item) : null
  return cents !== null && typeof d.now === 'number' && Math.abs(d.now - cents) <= 1
}
function ownVacancyChange(issue: number, d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  const list = personGapSettlements(stock, c)
  // Was sich an der Verteilung sonst geändert hat, muss eine der anderen Lagen erklären, oder es sind allein Heizpositionen, die
  // heatingUsers.ts bestätigt.
  const heated = (v: Verified): boolean => { const users = usersAt(stock, c, v.key); return users !== null && [...v.changed.keys()].every((id) => users.changed.has(id)) }
  if (list === null || list.some((v) => (!v.right || [...v.changed.values()].some((x) => issuesOf(x, v).length === 0)) && !heated(v))) return false
  if (issue === 1424 && askedAtBill(list, d, c)) return true
  const own = privateOf(list, c)
  if (own === null || !list.some((v) => v.snapshot.units.some(missesPersons)) || (own.shift.size === 0 && own.now.size === 0)) return false
  const movedAt = (v: Verified, row: unknown): boolean => {
    if (!isRecord(row)) return false
    const trace = v.traces.find((t) => t.costItemId === row.costItemId)
    return typeof row.selfWithoutBasisCents === 'number' || (trace !== undefined && partCents(row, 'selfUse') !== sum(trace.lines.filter((l) => l.recipient === 'selfUse').map((l) => l.cents)))
  }
  const issueAt = (v: Verified, row: unknown): number => {
    const item = v.snapshot.costItems.find((x) => isRecord(row) && x.id === row.costItemId)
    return item !== undefined && restKey(item) !== 'persons' && splitsRooms(v, item) ? 1450 : 1424
  }
  const issues = list.flatMap((v) => records(at(c.all.now[`abrechnung/${v.key}`], '.landlord.rows')).filter((row) => movedAt(v, row)).map((row) => issueAt(v, row)))
  const rowIssue = /^\.landlord\.rows\[\d+\]/.exec(c.inner)
  const asked = c.at.startsWith('abrechnung/') && rowIssue && list[0] ? issueAt(list[0], at(c.now, rowIssue[0])) : Math.min(...issues)
  if (asked !== issue) return false
  // Solange die Angabe fehlt, wird in der Anlage V nie mehr abziehbar.
  const numbers = typeof d.old === 'number' && typeof d.now === 'number'
  if (c.at.startsWith('steuer/')) {
    // Der Rechenweg nennt andere Zeilen, wo eine nicht verteilte Position nicht mehr nach Fläche geteilt wird.
    const step = /^(\.expenses\.items\[\d+\])\.steps\[/.exec(c.inner)
    return (!step || own.now.has(String(at(c.now, `${step[1]}.costItemId`)))) && taxFollowsBill(list, d, stock, c)
  }
  const [v] = list
  if (v === undefined) return false
  const rows = records(at(c.now, '.landlord.rows'))
  const notice = /^\.notices\{([+-])basis\.self-no-persons@unit:([^}#]+)(#\d+)?\}$/.exec(c.inner)
  if (notice) {
    const unit = v.snapshot.units.find((u) => u.id === notice[2])
    return notice[1] === '+' && d.old === undefined && unit !== undefined && missesPersons(unit) && rows.some((x) => movedAt(v, x))
  }
  if (c.inner === '.selfUsedShareCents') return numbers && (d.now as number) - (d.old as number) === sum([...own.shift.values()])
  const row = /^(\.landlord\.rows\[\d+\])\.(landlordParts(\.length|\[\d+\](\.(cents|reason))?)|selfWithoutBasisCents)$/.exec(c.inner)
  if (!row) return false
  const now = at(c.now, row[1] ?? '')
  if (!isRecord(now) || !movedAt(v, now)) return false
  if (row[2] !== 'selfWithoutBasisCents') return true
  // Der private Teil einer Position, die nicht verteilt ist: der Anteil der Tage mit der eigenen Wohnung am Betrag.
  const item = v.snapshot.costItems.find((x) => x.id === now.costItemId)
  const wanted = item ? ownVacancy(v, item, false) : null
  return item !== undefined && d.old === undefined && typeof d.now === 'number' && (wanted === null ? Math.abs(d.now) <= Math.abs(item.amountCents) : Math.abs(d.now - wanted) <= 1)
}

// Die Abrechnungen des Blatts, wenn der unabhängige Rechner jede bestätigt und jede geänderte Position in einer bekannten Lage liegt
// (`ISSUE_ITEMS`); leer, wenn sich keine Verteilung geändert hat. `null`: nicht nachgerechnet.
// Der Vorwegabzug eines Abzugs für Betriebsstrom: der seiner Stromrechnung im Verhältnis der Beträge, kaufmännisch auf ganze Cent.
function deductedOf(general: SnapshotCostItem, item: SnapshotCostItem): SnapshotCostItem['commercialShare'] {
  const share = general.commercialShare
  if (!share) return undefined
  const cents = share.mode === 'percent' ? (item.amountCents * share.basisPoints) / 10000 : (item.amountCents * share.amountCents) / general.amountCents
  return { mode: 'amount', amountCents: Math.sign(cents) * Math.round(Math.abs(cents) + 1e-9) }
}
function verifiedSettlements(stock: CompareStock, c: DifferenceContext): Verified[] | null {
  const list = personGapSettlements(stock, c)
  return list !== null && list.every((v) => v.right && [...v.changed.values()].every((x) => issuesOf(x, v).length > 0)) ? list : null
}
// Um welchen Faktor sich die Umlagen eines Mietverhältnisses in der Besitzzeit gegenüber 0.29.0 ändern, wenn die Abrechnung nur einen Teil
// seiner Zeit bucht (#1439), Tag für Tag gezählt; `null`, wenn sie alle Tage bucht oder das Jahr keinen Kauf oder Verkauf hat. 0.29.0
// verteilte die Umlagen auf alle Tage, heute zählen nur die des ersten vermieteten Abschnitts. Ein Tag wiegt 1 / Tage seines Monats.
function billedPart(stock: CompareStock, c: DifferenceContext, tenancyId: unknown): number | null {
  const window = at(c.now, '.cheapRent.owned')
  const t = tenancyOf(stock, String(tenancyId))
  const u = listOf(stock, 'units').find((x) => x.id === t?.unitId)
  if (!isRecord(window) || t === undefined || u === undefined) return null
  const days = eachDay(`${yearOf(c)}-01-01`, `${yearOf(c)}-12-31`).filter((day) => String(t.start) <= day && (typeof t.end !== 'string' || day <= t.end))
  const rentedOn = (day: string): boolean => usageOn(u as unknown as Parameters<typeof usageOn>[0], day) === 'vermietet'
  const first = days.findIndex(rentedOn)
  if (first < 0) return null
  const stop = days.findIndex((day, i) => i > first && !rentedOn(day))
  const billed = days.slice(first, stop < 0 ? undefined : stop)
  if (billed.length === days.length) return null
  const weigh = (list: readonly string[]): number => sum(list.map((day) => 1 / new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)), 0)).getUTCDate()))
  const owned = (list: readonly string[]): string[] => list.filter((day) => String(window.from) <= day && day <= String(window.to))
  const before = weigh(owned(days)) / weigh(days)
  return before === 0 ? null : weigh(owned(billed)) / weigh(billed) / before
}
// Bucht die Abrechnung alle Tage eines Mietverhältnisses: seine Umlagen in der Besitzzeit, nachgerechnet. 0.29.0 teilte sie nach Tagen, heute zählt wie bei
// der Miete jeder Tag 1 / Tage seines Monats. Bei wenigen Tagen in der Besitzzeit ist der Unterschied größer als `SHIFT_LIMIT`.
function chargesByMonth(stock: CompareStock, c: DifferenceContext, tenancyId: unknown, before: number): number | null {
  const window = at(c.now, '.cheapRent.owned')
  const t = tenancyOf(stock, String(tenancyId))
  if (!isRecord(window) || t === undefined || billedPart(stock, c, tenancyId) !== null) return null
  const days = eachDay(`${yearOf(c)}-01-01`, `${yearOf(c)}-12-31`).filter((day) => String(t.start) <= day && (typeof t.end !== 'string' || day <= t.end))
  const owned = days.filter((day) => String(window.from) <= day && day <= String(window.to))
  const weigh = (list: readonly string[]): number => sum(list.map((day) => 1 / new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)), 0)).getUTCDate()))
  return owned.length === 0 ? null : (before * days.length * weigh(owned)) / (owned.length * weigh(days))
}
// Die Einheiten des Hauses, die an einem Tag des Blatts außerhalb der Abrechnung liegen; eine Wohnung mit Zimmern zählt nur durch ihre Zimmer.
function outsideUnits(stock: CompareStock, c: DifferenceContext): Set<unknown> {
  const units = listOf(stock, 'units').filter((u) => u.propertyId === propertyOf(c))
  const flats = new Set(units.map((u) => u.parentUnitId))
  const window = at(c.now, '.cheapRent.owned')
  const days = eachDay(`${yearOf(c)}-01-01`, `${yearOf(c)}-12-31`).filter((day) => !isRecord(window) || (String(window.from) <= day && day <= String(window.to)))
  return new Set(units.filter((u) => !flats.has(u.id) && days.some((day) => usageOn(u as unknown as Parameters<typeof usageOn>[0], day) === 'ausgenommen')).map((u) => u.id))
}
// Um wie viel sich der private Teil einer Position ändert, weil eine Wohnung mit Zimmern keine Einheit außerhalb der Abrechnung ist (#1453):
// 0.29.0 teilte nach Fläche auf und nannte den Eigenanteil der Abrechnung daneben; heute gilt genau dieser. Nur in einem Haus mit solcher
// Wohnung, und nur, wo unter den übrigen betroffenen Einheiten keine außerhalb der Abrechnung liegt.
function roomPrivate(stock: CompareStock, c: DifferenceContext): Map<string, number> {
  if (!listOf(stock, 'units').some((u) => u.propertyId === propertyOf(c) && typeof u.parentUnitId === 'string')) return new Map()
  const outside = outsideUnits(stock, c)
  const before = records(at(c.old, '.expenses.items'))
  return new Map(records(at(c.now, '.expenses.items')).flatMap((now, i): [string, number][] => {
    const old = before[i]
    if (old?.allocation !== 'area' || now.allocation !== 'settlement') return []
    const only = listOf(stock, 'costItems').find((x) => x.id === now.costItemId)?.participantUnitIds
    return (Array.isArray(only) ? only.some((id) => outside.has(id)) : outside.size > 0) ? [] : [[String(now.costItemId), num(old, 'settlementPrivateCents') - num(old, 'privateCents')]]
  }))
}
// Ein Betrag wie „1.234,56 €“ in Cent.
const centsOf = (text: string | undefined): number => Math.round(Number((text ?? '').replaceAll('.', '').replace(',', '.')) * 100)
const MONEY = '(-?[\\d.]+,\\d\\d) €'
const CUT_STEP = new RegExp(`^(?:(?<shifted>${MONEY.slice(1, -3)}) € statt )?(?<base>${MONEY.slice(1, -3)}) € (?:Anteil (?<tenant>.*) laut Abrechnung|(?:Anteil (?<carried>.*), (?:den laut Abrechnung Sie tragen|dessen Wohnung oder Zimmer an der Position nicht teilnimmt),|Anteil (?<idle>.*) an der Zeit, in der (?:auf dieser Seite des Vorwegabzugs niemand etwas trägt|der Schlüssel für niemanden etwas misst),|Anteil (?<side>.*) nach dem Vorwegabzug für Gewerbe,|Anteil (?<rest>.*) am nicht umgelegten Rest, nach Wohnfläche und Tagen,|(?:gemessener Verbrauch in der|nach demselben Schlüssel für die) übrigen? Zeit von (?<aside>.*))|(?:nach Fläche und Tagen auf dieser Seite des Vorwegabzugs für Gewerbe|zu gleichen Teilen, ohne eingetragene Fläche) \\((?<placed>.*)\\)|direkt (?<direct>.*)|× (?<area>[\\d.,]+)/(?<all>[\\d.,]+) m² \\((?<unit>.*)\\)|× (?<agreed>[\\d.,]+) % vereinbarter Anteil \\((?<agreedUnit>.*)\\)) × (?<rate>[\\d.,]+) %(?: × (?<left>[\\d.,]+) % \\((?:nur dieser Teil ist übrig|mit dem Teil, den die Abrechnung keiner Wohnung zuordnet)\\))? = (?<result>${MONEY.slice(1, -3)}) € unentgeltlich`)
const factorOf = (text: string | undefined): number => (text === undefined ? 1 : Number(text.replaceAll('.', '').replace(',', '.')))

// Die Kürzung und der private Teil jeder Position nach der unabhängigen Tagesrechnung (taxByDay.ts), mit den Quoten des Blatts; ohne Eintrag,
// was sie nicht rechnet. `slack`: Die Abrechnung bucht volle Cent, die auf die Besitzzeit hochgerechnet mehr wiegen, und das Blatt nennt die
// Quote aus gerundeten Beträgen.
// Dazu, wo die Tagesrechnung der Steuer eine Position nicht kennt (Vorwegabzug, Rest des Hauptzählers mit eigenem Schlüssel, Zimmer): die
// Anteile der Abrechnung in der Besitzzeit nach dem Rechner der Abrechnung (dayByDay.ts). Nur, solange dort jede Einheit an jedem Tag zur
// Abrechnung gehört und kein verbilligter Mieter einen Anteil hat, den der Vermieter trägt. Nach Personen auch nicht mit einer eigenen Wohnung
// ohne Personenzahl: Was die Steuer für sie zählt (#1424), nennt die Abrechnung Leerstand.
const takesPartIn = (item: Loose, unitId: string): boolean => !Array.isArray(item.participantUnitIds) || item.participantUnitIds.includes(unitId)
// Einer Wohnung hinter dem Schlüssel „Zähler“ fehlt der Messwert: Für die Steuer zählt der Rest oder die Fläche (#1451), nicht die 0 der Abrechnung.
// Was die Zähler dieser Wohnung (bei einem Zimmer auch die ihrer Wohnung) an den Tagen messen; `null` ohne einen Verbrauch zwischen zwei Ablesungen.
function measuredOn(stock: CompareStock, item: Loose, u: Loose, days: readonly string[]): number | null {
  const flows = listOf(stock, 'meters').filter((m) => typeof m.unitId === 'string' && (m.unitId === u.id || m.unitId === u.parentUnitId) && m.type === item.meterType)
    .map((m) => consumptionByDay(listOf(stock, 'readings').filter((x) => x.meterId === m.id) as unknown as Parameters<typeof consumptionByDay>[0])).filter((f) => f.size > 0)
  return flows.length === 0 ? null : sum(flows.map((f) => sum(days.map((d) => f.get(d) ?? 0))))
}
const unread = (stock: CompareStock, item: Loose, u: Loose): boolean => item.key === 'meter' && !(Array.isArray(u.noConnection) && u.noConnection.includes(item.meterType ?? 'kaltwasser'))
  && !listOf(stock, 'units').some((x) => x.parentUnitId === u.id) && measuredOn(stock, item, u, []) === null
function settledShares(stock: CompareStock, snapshot: Snapshot, item: SnapshotCostItem, splits: readonly Loose[], owned: { from: string; to: string }): { privateShare: number; shares: Map<string, number> } | null {
  const days = eachDay(owned.from, owned.to)
  // Eine Wohnung mit Zimmern ist keine Einheit außerhalb, nur ihre Zimmer zählen (#1453).
  const flats = new Set([...(snapshot.rooms?.flatOf.values() ?? [])].map((x) => x.id))
  if (!supports(snapshot, item) || snapshot.units.some((u) => !flats.has(u.id) && days.some((d) => usageOn(u, d) === 'ausgenommen')) || splits.some((t) => keptByLandlord(stock, item.id, t.tenancyId))) return null
  if (snapshot.units.some((u) => unread(stock, item as unknown as Loose, u as unknown as Loose) && days.some((d) => usageOn(u, d) === 'vermietet'))) return null
  // Geräte, die an der Wohnung selbst hängen und auf ihre Zimmer gehen, rechnet er nicht.
  if (item.key === 'devices' && (snapshot.equipment ?? []).some((e) => e.kind === item.deviceKind && flats.has(String(e.unitId)))) return null
  const byPersons = item.key === 'persons' || restKey(item) === 'persons' || item.roomSplit === 'persons'
  if (item.operatingPower || (byPersons && snapshot.units.some((u) => u.selfPersons == null && days.some((d) => usageOn(u, d) === 'eigen')))) return null
  // Je Tag eine Wohnung (#1514); dieser Rechner zählte beide Mietverhältnisse.
  if (snapshot.units.some((u) => days.some((d) => tenanciesOn(snapshot, u.id, d).length > 1))) return null
  // Hat das ganze Jahr niemand Personen, teilen die Zimmer ihre Wohnung und die Wohnungen den Rest des Hauptzählers nach Fläche (#1502).
  const present = (u: SnapshotUnit): boolean => days.some((d) => (usageOn(u, d) === 'eigen' ? (u.selfPersons ?? 0) > 0 : tenanciesOn(snapshot, u.id, d).length === 0 || tenanciesOn(snapshot, u.id, d).some((t) => personsOn(t, d) > 0)))
  const rooms = snapshot.units.filter((u) => snapshot.rooms?.flatOf.has(u.id))
  const nobodyIn = (list: readonly SnapshotUnit[]): boolean => list.length > 0 && !list.some(present)
  const split: SnapshotCostItem = { ...item, ...(item.roomSplit === 'persons' && nobodyIn(rooms) ? { roomSplit: 'area' as const } : {}),
    ...(item.meterRest?.key === 'persons' && item.meterRest.unitIds === null && nobodyIn(snapshot.units) ? { meterRest: { ...item.meterRest, key: 'area' as const } } : {}) }
  const own = dayByDay(snapshot, split, owned)
  if (own.kind !== 'shares') return null
  // Beim Vorwegabzug gehört eine Zeit ohne Menge den Einheiten ihrer Seite (#1494); wem, sagt dieser Rechner nicht.
  if (item.commercialShare && (own.exact.get('noDevices') || snapshot.units.some((u) => !(u.areaM2 > 0)) || (byPersons && snapshot.tenancies.some((t) => days.some((d) => personsOn(t, d) === 0))))) return null
  // Was mangels Gerät niemand trägt, teilen in der Steuer sonst alle im Verhältnis ihrer Anteile; in der Abrechnung bleibt es beim Vermieter.
  own.exact.delete('noDevices')
  // Was vereinbarte Anteile oder lückenlose Zähler offen lassen, gehört nach Fläche und Tagen allen (#1509), gerechnet wie eine Position nach Fläche.
  // Fehlt einer Wohnung zeitweise der Messwert, gehört ein Teil davon ihr; wie viel, sagt dieser Rechner nicht.
  const loose = (own.exact.get('customRest') ?? 0) + (own.exact.get('mainMeterRest') ?? 0)
  if (loose !== 0) {
    const byArea = (own.gaps?.size ?? 0) > 0 ? null : dayByDay(snapshot, { ...item, key: 'area', meterRest: null }, owned, item.key === 'meter')
    if (byArea?.kind !== 'shares') return null
    own.exact.delete('customRest')
    own.exact.delete('mainMeterRest')
    const whole = sum([...byArea.exact.values()])
    for (const [recipient, x] of byArea.exact) own.exact.set(recipient, (own.exact.get(recipient) ?? 0) + (loose * x) / whole)
  }
  const all = sum([...own.exact.values()])
  return all === 0 ? null : { privateShare: (own.exact.get('selfUse') ?? 0) / all, shares: new Map([...own.exact].map(([recipient, x]) => [recipient, x / all])) }
}
// Was eine Seite des Vorwegabzugs an einem ihrer Tage in der Besitzzeit trägt, als Teil der Position (#1528): Ihr Betrag liegt auf ihren Tagen im Jahr,
// gemessen an höchstens so vielen, wie die Besitzzeit hat, und beide Seiten zusammen sind die ganze Position.
function sidePerDay(snapshot: Snapshot, units: readonly SnapshotUnit[], deducted: number, days: readonly string[]): (shop: boolean) => number {
  const daysWith = (list: readonly string[], shop: boolean): number => list.filter((d) => units.some((u) => (kindOn(u, d) === 'gewerbe') === shop)).length
  const pots = [true, false].map((shop) => {
    const mine = daysWith(days, shop)
    return { mine, pot: mine === 0 ? 0 : ((shop ? deducted : 1 - deducted) * mine) / Math.min(days.length, daysWith(eachDay(snapshot.period.from, snapshot.period.to), shop)) }
  })
  const all = sum(pots.map((x) => x.pot))
  return (shop) => { const x = pots[shop ? 0 : 1]; return x === undefined || x.mine === 0 ? 0 : (all === 0 ? 1 : x.pot / all) / x.mine }
}
// Vorwegabzug, und an jedem Tag liegt eine Einheit außerhalb: erst die Seiten, dann in jeder Tag für Tag der Teil der Einheiten außerhalb nach Fläche; den Rest
// teilen die übrigen im Verhältnis ihrer Tage, solange dieselben Einheiten außerhalb sind (#1442, #1528). `null`, wo auf einer Seite mehrere Einheiten der Abrechnung, auch eigene, nach etwas anderem als der Fläche teilen, bei Zimmern und ohne Fläche.
function sidedShares(snapshot: Snapshot, item: SnapshotCostItem, splits: readonly Loose[], owned: { from: string; to: string }): { privateShare: number; shares: Map<string, number> } | null {
  const share = item.commercialShare
  const units = snapshot.units.filter((u) => !item.participantUnitIds || item.participantUnitIds.includes(u.id))
  const days = eachDay(owned.from, owned.to)
  if (!share || item.category === 'Nicht umlagefähig' || item.category === 'Heizung und Warmwasser' || snapshot.rooms || units.some((u) => !(u.areaM2 > 0)) || days.some((d) => !units.some((u) => usageOn(u, d) === 'ausgenommen'))) return null
  const deducted = (share.mode === 'percent' ? Math.round((item.amountCents * share.basisPoints) / 10000) : share.amountCents) / item.amountCents
  const shares = new Map(splits.map((t) => [String(t.tenancyId), 0]))
  let own = 0
  const perDay = sidePerDay(snapshot, units, deducted, days)
  if (units.some((u) => days.some((d) => tenanciesOn(snapshot, u.id, d).length > 1))) return null
  const give = (u: SnapshotUnit, d: string, part: number): void => {
    const [t] = tenanciesOn(snapshot, u.id, d)
    if (usageOn(u, d) === 'eigen') own += part
    else if (t && shares.has(t.id)) shares.set(t.id, (shares.get(t.id) ?? 0) + part)
  }
  const awayOn = (d: string): string => units.flatMap((u) => (usageOn(u, d) === 'ausgenommen' ? [u.id] : [])).join('|')
  const runs: string[][] = []
  for (const d of days) { const last = runs.at(-1); if (last?.[0] !== undefined && awayOn(last[0]) === awayOn(d)) last.push(d); else runs.push([d]) }
  // Wechselt daneben im Jahr, auch vor dem Kauf, wer außerhalb ist, wiegen die Tage in der Abrechnung verschieden; das rechnet dieser Weg nicht.
  if (new Set(eachDay(snapshot.period.from, snapshot.period.to).map(awayOn)).size > 1 && units.some((u) => days.some((d) => kindOn(u, d) !== kindOn(u, days[0] ?? d)))) return null
  for (const run of runs) for (const shop of [true, false]) {
    const inside: { u: SnapshotUnit; d: string }[] = []
    let left = 0
    for (const d of run) {
      const side = units.filter((u) => (kindOn(u, d) === 'gewerbe') === shop)
      if (side.length === 0) continue
      left += perDay(shop)
      for (const u of side) {
        if (usageOn(u, d) !== 'ausgenommen') { inside.push({ u, d }); continue }
        const part = (perDay(shop) * u.areaM2) / sum(side.map((x) => x.areaM2))
        left -= part
        give(u, d, part)
      }
    }
    if (item.key !== 'area' && new Set(inside.map((x) => x.u.id)).size > 1) return null
    for (const { u, d } of inside) give(u, d, (left * u.areaM2) / sum(inside.map((x) => x.u.areaM2)))
  }
  return { privateShare: own, shares }
}
// Vorwegabzug im Jahr des Kaufs oder Verkaufs, auch wenn eine Einheit zwischen Wohnung und Laden wechselt: Der Betrag jeder Seite liegt wie in der Abrechnung
// auf ihren Tagen im Jahr, davon zählen die der Besitzzeit (#1528); in der Seite teilen die Mengen dieser Tage. `undefined`, wo die Lage nicht vorliegt oder
// ohne Umbau ein anderer Rechner fragt, `null`, wo er sie nicht rechnet (Geräte, Zimmer, eine Einheit außerhalb, eine Seite ohne Personen, eine eigene Wohnung ohne Personenzahl).
function rebuiltShares(snapshot: Snapshot, item: SnapshotCostItem, splits: readonly Loose[], owned: { from: string; to: string }, asks = false): { privateShare: number; shares: Map<string, number>; byArea: Map<string, number> } | null | undefined {
  const share = item.commercialShare
  const units = snapshot.units.filter((u) => !item.participantUnitIds || item.participantUnitIds.includes(u.id))
  const [days, year] = [eachDay(owned.from, owned.to), eachDay(snapshot.period.from, snapshot.period.to)]
  // Das ganze Jahr rechnet sonst `settledShares`; eine fehlende Personenzahl (#1617) kennt nur dieser Weg.
  if (!share || (!asks && days.length === year.length)) return undefined
  // Ohne Umbau gilt dasselbe: Jede Seite trägt auch in der Besitzzeit genau ihren Betrag, und in ihr teilen deren Mengen. Der Rechner der Abrechnung
  // (`settledShares`) ließe eine Zeit mit weniger Personen auch den Betrag der anderen Seite verschieben (#1418).
  const none = units.some((u) => new Set(year.map((d) => kindOn(u, d) === 'gewerbe')).size > 1) ? null : undefined
  if (!['area', 'units', 'persons'].includes(item.key) || item.category === 'Nicht umlagefähig' || item.category === 'Heizung und Warmwasser' || item.operatingPower || snapshot.rooms || units.some((u) => !(u.areaM2 > 0) || days.some((d) => usageOn(u, d) === 'ausgenommen' || tenanciesOn(snapshot, u.id, d).length > 1 || (item.key === 'persons' && u.selfPersons == null && usageOn(u, d) === 'eigen')))) return none
  const deducted = (share.mode === 'percent' ? Math.round((item.amountCents * share.basisPoints) / 10000) : share.amountCents) / item.amountCents
  const shares = new Map(splits.map((t) => [String(t.tenancyId), 0]))
  // Was davon einem Mietverhältnis ohne Personenzahl nach Fläche zusteht; seine Zeit im Gewerbe steht nicht darin.
  const byArea = new Map<string, number>()
  let own = 0
  const perDay = sidePerDay(snapshot, units, deducted, days)
  const sides = [true, false].map((shop) => {
    const on = (d: string): SnapshotUnit[] => units.filter((u) => (kindOn(u, d) === 'gewerbe') === shop)
    const mine = days.filter((d) => on(d).length > 0)
    return { shop, on, mine, pot: perDay(shop) * mine.length }
  })
  for (const { shop, on, mine, pot } of sides) {
    if (pot === 0) continue
    const weight = (u: SnapshotUnit, d: string): number => {
      // Nach Personen teilt nur die Wohnseite, die Gewerbeseite immer nach Fläche.
      if (item.key !== 'persons' || shop) return item.key === 'units' ? 1 : u.areaM2
      const t = tenanciesOn(snapshot, u.id, d)[0]
      return usageOn(u, d) === 'eigen' ? u.selfPersons ?? 0 : t ? personsOn(t, d) : 1
    }
    if (item.key === 'persons' && !shop && !mine.some((d) => on(d).some((u) => (usageOn(u, d) === 'eigen' || tenanciesOn(snapshot, u.id, d).length > 0) && weight(u, d) > 0))) return none
    const per = pot / sum(mine.flatMap((d) => on(d).map((u) => weight(u, d))))
    // Fehlt einem gekürzten Mietverhältnis die Personenzahl, nimmt es zuerst seinen Teil nach Fläche seiner Seite, den Rest teilen die übrigen (#1617).
    const cells = mine.flatMap((d) => on(d).map((u) => {
      const t = tenanciesOn(snapshot, u.id, d)[0]
      return { t, own: usageOn(u, d) === 'eigen', carries: per * weight(u, d), area: asks && !shop && (kindOn(u, d) ?? 'wohnung') === 'wohnung' && t && shares.has(t.id) && lacksPersons(snapshot, item, t) && usageOn(u, d) === 'vermietet' ? (pot * u.areaM2) / sum(on(d).map((x) => x.areaM2)) / mine.length : 0 }
    }))
    const [free, wanted] = [sum(cells.filter((x) => !x.own).map((x) => x.carries)), sum(cells.map((x) => x.area))]
    const placed = Math.min(free, wanted)
    for (const x of cells) {
      if (x.area > 0 && x.t) byArea.set(x.t.id, (byArea.get(x.t.id) ?? 0) + (x.area * placed) / wanted)
      if (x.own) own += x.carries
      else if (x.t && shares.has(x.t.id)) shares.set(x.t.id, (shares.get(x.t.id) ?? 0) + (x.area > 0 ? (x.area * placed) / wanted : free > 0 ? (x.carries * (free - placed)) / free : 0))
    }
  }
  return { privateShare: own, shares, byArea }
}
// `unasked`: was die Kürzung einer Wohnung nimmt, deren Mietverhältnis keine Personenzahl hat (#1617)
type ByDay = Map<string, { cut: number | null; privateCents: number; slack: number; unasked?: Map<string, number> }>
const byDayCache = new WeakMap<object, ByDay>()
const splitsOf = (sheet: unknown): Loose[] => records(at(sheet, '.cheapRent.units')).flatMap((u) => records(u.tenancies)).filter((t) => t.verdict === 'split' && num(t, 'comparisonCents') > 0)
const rateOf = (t: Loose): number => Math.min(1, 1 - num(t, 'entgeltCents') / num(t, 'comparisonCents'))
// Was vereinbarte Anteile oder Einzelbeträge offen lassen, in einem Abrechnungszeitraum, der nicht das Kalenderjahr ist (#1493, #1509): privat ist der
// Eigenanteil der Abrechnung und vom offenen Rest der Teil der selbst genutzten Tage nach Wohnfläche. Bei Einzelbeträgen zählen nur Wohnungen und
// Zeiten ohne Betrag. „Nur Heizung“ wiegt die Tage nach Gradtagen. Ohne Eintrag bei Zimmern, Vorwegabzug, Kauf oder Verkauf und einer Einheit außerhalb.
function openRestAcrossYears(stock: CompareStock, c: DifferenceContext, result: ByDay): void {
  const property = propertyRead(stock, c)
  if (property?.ownershipTransferOn || property?.archivedOn) return
  for (const row of records(at(c.now, '.expenses.items'))) {
    if (row.allocation !== 'settlement' || row.spread !== undefined || row.spreadFrom !== undefined || result.has(String(row.costItemId))) continue
    const key = Object.keys(c.all.now).filter((k) => k.startsWith(`abrechnung/${propertyOf(c)}/`)).find((k) => landlordRowsOf(c.all.now[k]).some((x) => x.costItemId === row.costItemId))
    const snapshot = key === undefined ? null : snapshotAt(stock, c, key.slice(key.indexOf('/') + 1))
    const item = snapshot?.costItems.find((x) => x.id === row.costItemId)
    if (!key || !snapshot || !item || !['custom', 'amounts'].includes(item.key) || item.commercialShare || item.amountCents !== num(row, 'amountCents') || snapshot.units.some((u) => u.parentUnitId)) continue
    if (snapshot.period.from.endsWith('-01-01') && snapshot.period.to.endsWith('-12-31')) continue
    const parts = landlordRowsOf(c.all.now[key]).filter((x) => x.costItemId === item.id)
    const rest = sum(parts.map((x) => partCents(x, 'customRest') + partCents(x, 'amountsRest')))
    const degree = byDegreeDays(snapshot, item)
    const cells = snapshot.units.flatMap((u) => eachDay(snapshot.period.from, snapshot.period.to).map((d) => ({ size: u.areaM2 * (degree ? degreeOn(d) : 1), u, use: usageOn(u, d), t: tenanciesOn(snapshot, u.id, d)[0] })))
    if (rest === 0 || cells.some((x) => x.use === 'ausgenommen')) continue
    const open = cells.filter(({ u, use, t }) => item.key === 'custom' || (use === 'eigen' ? !Object.hasOwn(item.selfAmounts ?? {}, u.id) : !(t && Object.hasOwn(item.tenancyAmounts ?? {}, t.id))))
    const all = sum(open.map((x) => x.size))
    if (all > 0) result.set(item.id, { privateCents: sum(parts.map((x) => partCents(x, 'selfUse'))) + (rest * sum(open.filter((x) => x.use === 'eigen').map((x) => x.size))) / all, cut: null, slack: 2 })
  }
}
// Kauf oder Verkauf in einem Rumpfzeitraum (#1434): der Anteil der selbst genutzten Tage der Besitzzeit an ihr, nach Personen, Einheiten oder Fläche; eine
// leere Wohnung zählt mit einer Person. Nur der private Teil. Ohne Eintrag bei Zimmern, einer Einheit außerhalb, Auswahl und Vorwegabzug.
function ownedInShort(stock: CompareStock, c: DifferenceContext, period: Parameters<typeof snapshotFor>[2], result: ByDay): void {
  const snapshot = snapshotFor(stock, propertyOf(c), period)
  const { from, transferMonth } = snapshot.ownership ?? {}
  const days = eachDay(period.from, period.to).filter((d) => (from === undefined || d >= from) && (transferMonth === undefined || d.slice(0, 7) < transferMonth))
  if (days.length === 0 || days.length === eachDay(period.from, period.to).length || snapshot.units.some((u) => u.parentUnitId || !(u.areaM2 > 0) || days.some((d) => usageOn(u, d) === 'ausgenommen' || tenanciesOn(snapshot, u.id, d).length > 1))) return
  for (const row of records(at(c.now, '.expenses.items'))) {
    const item = snapshot.costItems.find((x) => x.id === row.costItemId)
    if (!item || row.allocation !== 'settlement' || row.spread !== undefined || row.spreadFrom !== undefined || num(row, 'amountCents') !== item.amountCents || !['persons', 'units', 'area'].includes(item.key)
      || item.participantUnitIds || item.commercialShare || item.operatingPower || item.serviceFrom || item.serviceTo || item.heatingPlantId || item.category === HEATING_CATEGORY || item.category === 'Nicht umlagefähig') continue
    const cells = days.flatMap((d) => snapshot.units.map((u) => { const [use, t] = [usageOn(u, d), tenanciesOn(snapshot, u.id, d)[0]]
      return { own: use === 'eigen', x: item.key === 'area' ? u.areaM2 : item.key === 'units' ? 1 : use === 'eigen' ? u.selfPersons ?? 0 : t ? personsOn(t, d) : 1 } }))
    const all = sum(cells.map((x) => x.x))
    if (all > 0) result.set(item.id, { privateCents: (item.amountCents * sum(cells.filter((x) => x.own).map((x) => x.x))) / all, cut: null, slack: 1.5 })
  }
}
function sheetByDay(stock: CompareStock, c: DifferenceContext): ByDay {
  const known = isRecord(c.now) ? byDayCache.get(c.now) : undefined
  if (known) return known
  const result: ByDay = new Map()
  if (!isRecord(c.now)) return result
  byDayCache.set(c.now, result)
  openRestAcrossYears(stock, c, result)
  const parsed = parsePeriodKey(`${yearOf(c)}-01`)
  const period = parsed === null ? null : periodOfKey(rulesOf((stock.properties ?? []).find((p) => p.id === propertyOf(c))), parsed)
  if (period && period.from === `${yearOf(c)}-01-01` && period.to < `${yearOf(c)}-12-31`) ownedInShort(stock, c, period, result)
  if (!period || period.from !== `${yearOf(c)}-01-01` || period.to !== `${yearOf(c)}-12-31` || at(c.now, '.cheapRent.quoteYear') !== undefined) return result
  const entered = snapshotFor(stock, propertyOf(c), period)
  // Die Besitzzeit im Jahr aus dem Bestand; ganz ohne Besitz rechnet sie nichts.
  const { from, transferMonth } = entered.ownership ?? {}
  const owned = { from: from !== undefined && from > period.from ? from : period.from, to: transferMonth !== undefined && `${transferMonth}-01` <= period.to ? eachDay(period.from, `${transferMonth}-01`).at(-2) ?? '' : period.to }
  if (owned.to < owned.from) return result
  const splits = splitsOf(c.now)
  const doubled = entered.meters.some((m) => { const dates = entered.readings.filter((r) => r.meterId === m.id).map((r) => r.date); return new Set(dates).size < dates.length })
  const days = eachDay(owned.from, owned.to).length
  for (const row of records(at(c.now, '.expenses.items'))) {
    const booked = entered.costItems.find((x) => x.id === row.costItemId)
    // Ein Zimmer ohne Fläche zählt am Zähler mit der geschätzten (#1615).
    const roomed = booked ? filledRooms(entered, booked) : entered
    // Hat niemand Personen, verteilt die Abrechnung nichts, und es geht nach Fläche und Tagen (#1441). Fehlt die Zahl nur für die eigene Wohnung, ist der
    // Betrag stattdessen ganz privat (#1424); das rechnet ein anderer Eintrag.
    const parts = records(at(c.all.now[`abrechnung/${propertyOf(c)}/${yearOf(c)}-01`], '.landlord.rows')).filter((r) => r.costItemId === row.costItemId).flatMap((r) => records(r.landlordParts)).filter((x) => num(x, 'cents') !== 0)
    // Nach Verbrauch verteilt, ohne dass ein Zähler einer Wohnung abgelesen ist: nach Fläche, und eine Wohnung ohne Fläche zählt mit der durchschnittlichen (#1609). Was dann noch keine hat, wiegt nichts.
    const filled = booked ? filledFlats(roomed, booked) : roomed
    const undistributed = parts.length === 1 && parts[0]?.reason === 'noBasis' && parts[0].cents === booked?.amountCents
    const flatAreas = booked && filled !== roomed && undistributed ? { booked } : null
    const landlordSub = booked?.meterRest?.key === 'landlord' && (booked.meterRest.subMeters ?? []).some((x) => x.target === 'landlord')
    const snapshot = flatAreas ? { ...filled, units: filled.units.filter((u) => u.areaM2 > 0) } : landlordSub ? filled : roomed
    const item = booked?.key === 'persons' && !booked.commercialShare && !snapshot.units.some((u) => u.selfPersons == null && eachDay(owned.from, owned.to).some((d) => usageOn(u, d) === 'eigen')) && parts.length === 1 && parts[0]?.reason === 'noBasis' && parts[0].cents === booked.amountCents ? { ...booked, key: 'area' as const } : flatAreas ? { ...flatAreas.booked, key: 'area' as const, meterRest: null } : booked
    // Zwei Ablesungen eines Zählers am selben Tag rechnet der unabhängige Rechner nicht.
    if (item?.key === 'meter' && doubled) continue
    if (!item || row.spread !== undefined || row.spreadFrom !== undefined || num(row, 'amountCents') !== item.amountCents) continue
    const metered = taxByMeters(snapshot, item, new Set(splits.map((t) => String(t.tenancyId))), owned)
    // Die übrigen Rechner kennen den Teil einer eigenen Einheit nicht, die an der Position nicht teilnimmt.
    if (splits.length === 0 && (roomBeside(stock, c, item as unknown as Loose) !== null || (metered === null && besidePrivate(stock, c, item as unknown as Loose) !== null))) continue
    const sharesWith = (asks: boolean): ReturnType<typeof taxByDay> => { const rebuilt = rebuiltShares(snapshot, item, splits, owned, asks); return rebuilt !== undefined && rebuilt !== null ? rebuilt : metered ?? taxByLiving(snapshot, item, new Set(splits.map((t) => String(t.tenancyId))), owned) ?? taxByDay(snapshot, item, new Set(splits.map((t) => String(t.tenancyId))), owned, asks) ?? sidedShares(snapshot, item, splits, owned) ?? (rebuilt === null ? null : settledShares(stock, snapshot, item, splits, owned)) ?? taxByRestAside(snapshot, item, new Set(splits.map((t) => String(t.tenancyId))), owned) }
    const cutOf = (x: { shares: Map<string, number> } | null): number => sum(splits.map((t) => (x?.shares.get(String(t.tenancyId)) ?? 0) * rateOf(t)))
    // Was nach Fläche an die eine Wohnung geht, fehlt einer anderen; zusammen sinkt die Kürzung nie (#1617).
    const [plain, asked] = [sharesWith(false), sharesWith(true)]
    // Fehlt nur der eigenen Wohnung die Personenzahl und hat sonst niemand Personen, gilt `askedShares`. Bleibt dabei etwas für ein gekürztes Mietverhältnis ohne Personen, zählt
    // für die Kürzung seine Fläche (#1617): Die binden dann die übrigen Schranken.
    // Beim Vorwegabzug geht das immer vor (#1590): Was dort privat ist, ist nicht auch unentgeltlich.
    const askedOnly = (plain === null && asked === null) || item.commercialShare ? askedShares(snapshot, item, splits, owned) : null
    const lacking = askedOnly !== null && snapshot.tenancies.some((t) => (askedOnly.shares.get(t.id) ?? 0) > 0)
    const own = askedOnly ?? (cutOf(asked) > cutOf(plain) ? asked : plain)
    if (own === null) continue
    const rest = item.amountCents * (1 - own.privateShare)
    const raw = sum(splits.map((t) => (own.shares.get(String(t.tenancyId)) ?? 0) * item.amountCents * rateOf(t)))
    const unasked = new Map<string, number>()
    for (const [id, share] of own === asked ? rebuiltShares(snapshot, item, splits, owned, true)?.byArea ?? [] : []) {
      const [t, unitId] = [splits.find((x) => x.tenancyId === id), snapshot.tenancies.find((x) => x.id === id)?.unitId]
      if (t && unitId) unasked.set(unitId, (unasked.get(unitId) ?? 0) + share * item.amountCents * rateOf(t))
    }
    result.set(item.id, { unasked, privateCents: item.amountCents * own.privateShare, cut: otherBills(stock, c).has(item.id) || lacking ? null : rest >= 0 ? Math.min(Math.max(raw, 0), rest) : Math.max(Math.min(raw, 0), rest),
      slack: 2 + splits.length * (days < 365 ? 1 + 365 / days : 1) + sum(splits.map((t) => (3 * Math.abs(item.amountCents)) / num(t, 'comparisonCents'))) })
  }
  return result
}

// ---------- Privater Teil im Jahr von Kauf oder Verkauf (#1434) und an Tagen mit einer Einheit außerhalb (#1467) ----------

const settledPrivate = (c: DifferenceContext, id: string): number => sum(records(at(c.all.now[`abrechnung/${propertyOf(c)}/${yearOf(c)}-01`], '.landlord.rows')).filter((r) => r.costItemId === id).map((r) => partCents(r, 'selfUse')))
// Das Objekt des Blatts mit den Tagen, wie der Kern sie liest: krumm geschriebene bringt `withReadableDays` vorher in Form.
const READABLE = new WeakMap<object, Loose[]>()
function propertyRead(stock: CompareStock, c: DifferenceContext): Loose | undefined {
  const list = READABLE.get(stock) ?? listOf(withReadableDays(structuredClone(stock)).source, 'properties')
  READABLE.set(stock, list)
  return list.find((p) => p.id === propertyOf(c))
}
// Welche der beiden Lagen das Blatt hat: Kauf oder Verkauf im Jahr (auch nach einem Verkauf), oder eine Einheit zeitweise außerhalb (mit
// vereinbarten Anteilen, auch 0 %, auch das ganze Jahr (#1497)). Ohne
// Eigennutzung ändert sich dort nur der Rechenweg.
// Läuft ein Mietverhältnis nach einer Eigennutzung seiner Wohnung weiter, führt die Abrechnung diese Tage mit einer Person; in der Anlage V zählen seine wirklichen
// Bewohner (#1588). Liegt das an einer Position nach Personen vor, und sind es nicht ohnehin eine?
function interruptedStay(stock: CompareStock, c: DifferenceContext, item: Loose): boolean {
  const days = eachDay(`${yearOf(c)}-01-01`, `${yearOf(c)}-12-31`)
  return item.key === 'persons' && listOf(stock, 'units').some((u) => u.propertyId === item.propertyId && takesPartIn(item, String(u.id)) && listOf(stock, 'tenancies').some((t) => {
    if (t.unitId !== u.id) return false
    const held = days.filter((d) => String(t.start) <= d && (typeof t.end !== 'string' || d <= t.end))
    const uses = held.map((d) => usageOn(u as unknown as Parameters<typeof usageOn>[0], d))
    const [rented, own] = [uses.indexOf('vermietet'), uses.indexOf('eigen')]
    return rented >= 0 && own > rented && uses.some((use, i) => i > own && use === 'vermietet' && personsOn(t as unknown as Parameters<typeof personsOn>[0], held[i] ?? '') !== 1)
  }))
}
// Nach Verbrauch, und die Abrechnung verteilt nichts oder ein Zwischenzähler bleibt beim Vermieter (#1609): derselbe Stand, wie ihn der Vermieter mit eingetragenen Flächen hätte.
// Jede bewohnte Wohnung ohne Fläche zählt mit der durchschnittlichen der übrigen. Eigene Rechnung, nicht die des Kerns; unverändert bei Zimmern, ohne eine einzige Fläche,
// und wo die Einheit ohne Fläche das ganze Jahr ein Stellplatz oder Lager, ohne Anschluss oder, solange sie nie als Wohnung geführt ist, ohne Bewohner oder neben einer eigenen mit Fläche die eigene ist.
function filledFlats(snapshot: Snapshot, item: SnapshotCostItem): Snapshot {
  if (item.key !== 'meter' || snapshot.units.some((u) => u.parentUnitId)) return snapshot
  const days = eachDay(snapshot.period.from, snapshot.period.to)
  const taking = snapshot.units.filter((u) => !item.participantUnitIds || item.participantUnitIds.includes(u.id))
  const known = taking.filter((u) => u.areaM2 > 0)
  const isOwn = (u: SnapshotUnit): boolean => days.some((d) => usageOn(u, d) === 'eigen')
  const lived = (u: SnapshotUnit): boolean => days.some((d) => tenanciesOn(snapshot, u.id, d).some((t) => personsOn(t, d) > 0)) || (isOwn(u) && ((u.selfPersons ?? 0) > 0 || !known.some(isOwn)))
  const bare = new Set(known.length === 0 ? [] : taking.filter((u) => !(u.areaM2 > 0) && !(u.noConnection ?? []).includes(item.meterType ?? 'kaltwasser') && !days.every((d) => ['stellplatz', 'lager'].includes(String(kindOn(u, d)))) && (days.some((d) => kindOn(u, d) === 'wohnung') || lived(u))).map((u) => u.id))
  return bare.size === 0 ? snapshot : { ...snapshot, units: snapshot.units.map((u) => (bare.has(u.id) ? { ...u, areaM2: sum(known.map((x) => x.areaM2)) / known.length } : u)) }
}
// Fehlt die Personenzahl der eigenen Wohnung und hat auch sonst niemand Personen, verteilt die Abrechnung nichts (#1424, #1590). Tag für Tag: erst die Seiten des Vorwegabzugs,
// dann der Teil der Einheiten außerhalb nach Fläche. Was auf der Wohnseite bleibt, gehört an einem Tag mit so einer eigenen Wohnung ihr, an jedem anderen und auf der Ladenseite allen
// Einheiten der Seite nach Fläche; davon führt die Abrechnung den Teil einer eigenen Wohnung mit 0 Personen nicht als Eigenanteil (`billed`). `null`, wo die Lage nicht vorliegt, bei Zimmern, und wenn eine Einheit nur zeitweise außerhalb ist.
function calendarSnapshot(stock: CompareStock, c: DifferenceContext): Snapshot | null {
  const parsed = parsePeriodKey(`${yearOf(c)}-01`)
  const period = parsed === null ? null : periodOfKey(rulesOf((stock.properties ?? []).find((p) => p.id === propertyOf(c))), parsed)
  return period === null ? null : snapshotFor(stock, propertyOf(c), period)
}
// Die Fläche einer Einheit, mit der eine Position nach Verbrauch rechnet (#1609)
function sizesOf(stock: CompareStock, c: DifferenceContext, source: Loose | undefined): (u: Loose) => number {
  const snapshot = source?.key === 'meter' ? calendarSnapshot(stock, c) : null
  const item = snapshot?.costItems.find((x) => x.id === source?.id)
  const filled = snapshot && item ? filledFlats(snapshot, item) : null
  return filled === null || filled === snapshot ? (u) => num(u, 'areaM2') : (u) => filled.units.find((x) => x.id === u.id)?.areaM2 ?? num(u, 'areaM2')
}
function askedShares(snapshot: Snapshot, item: SnapshotCostItem, splits: readonly Loose[], owned: { from: string; to: string }, billed = false): { privateShare: number; shares: Map<string, number> } | null {
  const units = snapshot.units.filter((u) => !item.participantUnitIds || item.participantUnitIds.includes(u.id))
  const [days, year] = [eachDay(owned.from, owned.to), eachDay(snapshot.period.from, snapshot.period.to)]
  if (item.key !== 'persons' || item.operatingPower || item.serviceFrom || item.serviceTo || [HEATING_CATEGORY, 'Nicht umlagefähig'].includes(item.category) || snapshot.units.some((u) => u.parentUnitId)) return null
  const shop = (u: SnapshotUnit, d: string): boolean => item.commercialShare != null && kindOn(u, d) === 'gewerbe'
  const asks = (u: SnapshotUnit, d: string): boolean => u.selfPersons == null && !shop(u, d) && !['gewerbe', 'stellplatz', 'lager'].includes(String(kindOn(u, d))) && usageOn(u, d) === 'eigen'
  const peopled = units.some((u) => year.some((d) => !shop(u, d) && (usageOn(u, d) === 'eigen' ? (u.selfPersons ?? 0) > 0 : usageOn(u, d) === 'vermietet' && tenanciesOn(snapshot, u.id, d).some((t) => personsOn(t, d) > 0))))
  if (peopled || !units.some((u) => days.some((d) => asks(u, d))) || units.some((u) => new Set(year.map((d) => usageOn(u, d) === 'ausgenommen')).size > 1 || year.some((d) => tenanciesOn(snapshot, u.id, d).length > 1))) return null
  const share = item.commercialShare
  const deducted = !share ? 0 : (share.mode === 'percent' ? Math.round((item.amountCents * share.basisPoints) / 10000) : share.amountCents) / item.amountCents
  const perDay = share ? sidePerDay(snapshot, units, deducted, days) : (isShop: boolean) => (isShop ? 0 : 1 / days.length)
  const shares = new Map(splits.map((t) => [String(t.tenancyId), 0]))
  let own = 0
  for (const d of days) for (const side of [true, false]) {
    const mine = units.filter((u) => shop(u, d) === side)
    const whole = sum(mine.map((u) => u.areaM2))
    if (mine.length === 0) continue
    if (!(whole > 0)) return null
    const asked = !side && mine.some((u) => asks(u, d))
    for (const u of mine) {
      const [part, [t]] = [(perDay(side) * u.areaM2) / whole, tenanciesOn(snapshot, u.id, d)]
      if ((usageOn(u, d) === 'eigen' && (side || asked || !billed)) || (asked && usageOn(u, d) !== 'ausgenommen')) own += part
      else if (t && shares.has(t.id)) shares.set(t.id, (shares.get(t.id) ?? 0) + part)
    }
  }
  return { privateShare: own, shares }
}
type PrivateIssue = 1588 | 1590 | 1609 | 1434 | 1442 | 1467 | 1488 | 1493 | 1494 | 1502 | 1509 | 1514 | 1529
// Welche Lage hinter einer Position steht, deren privater oder unentgeltlicher Teil sich ohne eine der übrigen Lagen ändert. Gedeckt ist sie nur,
// wo eine der unabhängigen Tagesrechnungen denselben Betrag ergibt (`privateByWindow`).
const heldTwice = (stock: CompareStock, unitId: string, days: readonly string[]): boolean => {
  const list = listOf(stock, 'tenancies').filter((t) => t.unitId === unitId)
  return list.length > 1 && days.some((d) => list.filter((t) => String(t.start) <= d && (typeof t.end !== 'string' || d <= t.end)).length > 1)
}
function looseIssue(stock: CompareStock, c: DifferenceContext): 1502 | 1509 | 1514 | null {
  const before = records(at(c.old, '.expenses.items'))
  const moved = records(at(c.now, '.expenses.items')).filter((x, i) => num(x, 'privateCents') !== num(before[i], 'privateCents') || num(x, 'gratuitousCents') !== num(before[i], 'gratuitousCents'))
    .flatMap((x) => { const item = listOf(stock, 'costItems').find((y) => y.id === x.costItemId); return item && sheetByDay(stock, c).has(String(item.id)) ? [item] : [] })
  if (moved.length === 0) return null
  if (moved.some((x) => ['custom', 'amounts'].includes(String(x.key)) || (x.key === 'meter' && x.roomSplit !== 'persons' && at(x, '.meterRest.key') !== 'persons'))) return 1509
  if (moved.some((x) => x.key === 'persons' || x.key === 'meter')) return 1502
  // Zwei Mietverhältnisse einer Wohnung zur selben Zeit: Sie zählt je Tag einmal, für das früher begonnene.
  return listOf(stock, 'units').some((u) => u.propertyId === propertyOf(c) && heldTwice(stock, String(u.id), eachDay(`${yearOf(c)}-01-01`, `${yearOf(c)}-12-31`))) ? 1514 : null
}
// Die genauen Anteile einer Position in der Abrechnung des Kalenderjahres laut unabhängigem Rechner
function exactShares(stock: CompareStock, c: DifferenceContext, item: Loose): ReadonlyMap<string, number> | null {
  const parsed = parsePeriodKey(`${yearOf(c)}-01`)
  const period = parsed === null ? null : periodOfKey(rulesOf((stock.properties ?? []).find((p) => p.id === propertyOf(c))), parsed)
  const snapshot = period === null ? null : snapshotFor(stock, propertyOf(c), period)
  const booked = snapshot?.costItems.find((x) => x.id === item.id)
  const found = snapshot && booked && supports(snapshot, booked) ? dayByDay(snapshot, booked) : null
  return found?.kind === 'shares' ? found.exact : null
}
// Der private Teil einer Position für ausgewählte Einheiten, wo die Tagesrechnung nicht rechnet (Lücken in den Ablesungen, überschneidende
// Mietverhältnisse): der Eigenanteil der Abrechnung und von dem, was sie als „außerhalb“ führt, der Teil der selbst genutzten Tage nach Fläche (#1488).
// `null`, wo sie nichts als „außerhalb“ führt, dazu einen Rest des Hauptzählers ohne Aufteilung nennt oder Kauf, Verkauf oder eine Einheit außerhalb dazukommt.
function besidePrivate(stock: CompareStock, c: DifferenceContext, item: Loose): number | null {
  const room = roomBeside(stock, c, item)
  if (room !== null) return room
  if (item.key !== 'meter' || !Array.isArray(item.participantUnitIds) || ownedPartOfYear(stock, c)) return null
  const parts = records(at(c.all.now[`abrechnung/${propertyOf(c)}/${yearOf(c)}-01`], '.landlord.rows')).filter((r) => r.costItemId === item.id)
  const booked = sum(parts.map((r) => partCents(r, 'outsideUnit')))
  if (booked === 0) return null
  // Zahlen zwei Mietverhältnisse dieselben Tage, steht dort nur der Saldo mit dem negativen Leerstand; den Teil „außerhalb“ selbst nennt der unabhängige Rechner.
  const exact = exactShares(stock, c, item)
  const outside = (exact?.get('vacancy') ?? 0) < 0 ? exact?.get('outsideUnit') ?? booked : booked
  const days = eachDay(`${yearOf(c)}-01-01`, `${yearOf(c)}-12-31`)
  const all = listOf(stock, 'units').filter((u) => u.propertyId === item.propertyId)
  const beside = all.filter((u) => !all.some((x) => x.parentUnitId === u.id) && !takesPartIn(item, String(u.id)) && (measuredOn(stock, item, u, days) ?? 0) > 0)
  const uses = beside.map((u) => ({ area: num(u, 'areaM2'), uses: days.map((d) => usageOn(u as unknown as Parameters<typeof usageOn>[0], d)) }))
  if (uses.length === 0 || uses.some((x) => !(x.area > 0) || x.uses.includes('ausgenommen'))) return null
  return sum(parts.map((r) => partCents(r, 'selfUse'))) + (outside * sum(uses.map((x) => x.area * x.uses.filter((use) => use === 'eigen').length))) / (sum(uses.map((x) => x.area)) * days.length)
}
// Hängt das eigene Zimmer am Zähler seiner Wohnung und nimmt nicht an der Position teil, das Zimmer daneben aber schon (#1488): Der Verbrauch der Wohnung steckt
// in der Rechnung, und der Teil des eigenen Zimmers daran geht nach Fläche und selbst genutzten Tagen. Nur wo die Abrechnung einen Teil „außerhalb“ führt, kein Zimmer einen
// eigenen Zähler hat und es nur eine solche Wohnung gibt.
function roomBeside(stock: CompareStock, c: DifferenceContext, item: Loose): number | null {
  if (item.key !== 'meter' || !Array.isArray(item.participantUnitIds) || item.meterRest || item.roomSplit || ownedPartOfYear(stock, c)) return null
  const parts = records(at(c.all.now[`abrechnung/${propertyOf(c)}/${yearOf(c)}-01`], '.landlord.rows')).filter((r) => r.costItemId === item.id)
  if (sum(parts.map((r) => partCents(r, 'outsideUnit'))) === 0) return null
  const self = sum(parts.map((r) => partCents(r, 'selfUse')))
  const days = eachDay(`${yearOf(c)}-01-01`, `${yearOf(c)}-12-31`)
  const all = listOf(stock, 'units').filter((u) => u.propertyId === item.propertyId)
  const usesOf = (u: Loose): string[] => days.map((d) => usageOn(u as unknown as Parameters<typeof usageOn>[0], d))
  const flats = all.filter((u) => all.some((x) => x.parentUnitId === u.id))
  const [flat] = flats
  const rooms = all.filter((x) => x.parentUnitId === flat?.id)
  const own = rooms.filter((x) => !takesPartIn(item, String(x.id)) && usesOf(x).includes('eigen'))
  if (!flat || flats.length !== 1 || own.length === 0 || !rooms.some((x) => takesPartIn(item, String(x.id))) || own.some((x) => usesOf(x).includes('ausgenommen'))) return null
  // Am Zähler der Wohnung zählt ein bewohntes Zimmer ohne Fläche mit der durchschnittlichen der übrigen (#1615); gerechnet wird das hier nur, wenn alle Zimmer das
  // ganze Jahr eigene sind.
  const sized = rooms.map((x) => num(x, 'areaM2')).filter((x) => x > 0)
  const sizeOf = (x: Loose): number => (num(x, 'areaM2') > 0 ? num(x, 'areaM2') : sum(sized) / sized.length)
  if (rooms.some((x) => !(num(x, 'areaM2') > 0)) && !(sum(own.map((x) => num(x, 'areaM2'))) > 0 && rooms.every((x) => usesOf(x).every((use) => use === 'eigen')))) return null
  // Kaltwasser ist auch das warme, außer in einer Wohnung ohne Warmwasseranschluss, deren Boiler hinter dem Kaltwasserzähler hängt.
  const countsFor = (m: Loose): boolean => m.type === item.meterType || (item.meterType === 'kaltwasser' && m.type === 'warmwasser' && !(all.find((u) => u.id === m.unitId)?.noConnection as string[] | undefined)?.includes('warmwasser'))
  const flowOf = (id: unknown): number => sum(listOf(stock, 'meters').filter((m) => m.unitId === id && countsFor(m) && !m.heatingPlantId)
    .map((m) => { const f = consumptionByDay(listOf(stock, 'readings').filter((x) => x.meterId === m.id) as unknown as Parameters<typeof consumptionByDay>[0]); return sum(days.map((d) => f.get(d) ?? 0)) }))
  if (rooms.some((x) => listOf(stock, 'meters').some((m) => m.unitId === x.id && countsFor(m)))) return null
  const others = sum(all.filter((u) => u.id !== flat.id && !u.parentUnitId && takesPartIn(item, String(u.id))).map((u) => flowOf(u.id)))
  const mine = flowOf(flat.id)
  if (!(mine > 0)) return null
  const portion = sum(own.map((x) => sizeOf(x) * usesOf(x).filter((use) => use === 'eigen').length)) / (sum(rooms.map(sizeOf)) * days.length)
  // Führt die Abrechnung daneben einen Eigenanteil, zählt der dazu. Liegt nur diese Wohnung außerhalb, ist ihr Teil genau, was dort steht; steckt auch eine andere
  // Einheit darin, die an der Position teilnimmt, zählt der Verbrauch der Wohnung. Sonst teilt `besidePrivate`.
  if (self !== 0) {
    const away = all.filter((u) => u.id !== flat.id && takesPartIn(item, String(u.id)) && usesOf(u).includes('ausgenommen'))
    if (away.length === 0) return null
    if (away.every((u) => u.parentUnitId === flat.id) && rooms.every((x) => own.includes(x) || usesOf(x).every((use) => use === 'ausgenommen'))) return self + sum(parts.map((r) => partCents(r, 'outsideUnit'))) * portion
  }
  // Was der Hauptzähler darüber hinaus misst, geht vorher ab; wie viel das ist, sagt der unabhängige Rechner (bei zwei Mietverhältnissen nebeneinander steht in der
  // Abrechnung nur der Saldo mit dem negativen Leerstand).
  const rest = exactShares(stock, c, item)?.get('mainMeterRest') ?? 0
  return self + (num(item, 'amountCents') - rest) * (mine / (mine + others)) * portion
}
// Nimmt an einer Position nach Verbrauch eine eigene oder verbilligt vermietete Einheit nicht teil, deren Verbrauch die Rechnung enthält, und
// bestätigt die Tagesrechnung den Betrag, in dem sich ihr Teil zeigt (#1488)?
function besideChosen(stock: CompareStock, c: DifferenceContext): boolean {
  const before = records(at(c.old, '.expenses.items'))
  const cheap = new Set(splitsOf(c.now).map((t) => tenancyOf(stock, String(t.tenancyId))?.unitId))
  const days = eachDay(`${yearOf(c)}-01-01`, `${yearOf(c)}-12-31`)
  return records(at(c.now, '.expenses.items')).some((row, i) => {
    const item = listOf(stock, 'costItems').find((x) => x.id === row.costItemId)
    if (item?.key !== 'meter' || !Array.isArray(item.participantUnitIds) || (!sheetByDay(stock, c).has(String(item.id)) && besidePrivate(stock, c, item) === null)) return false
    if (num(row, 'privateCents') === num(before[i], 'privateCents') && num(row, 'gratuitousCents') === num(before[i], 'gratuitousCents')) return false
    return listOf(stock, 'units').some((u) => u.propertyId === item.propertyId && !takesPartIn(item, String(u.id)) && (measuredOn(stock, item, u, days) ?? 0) > 0
      && (cheap.has(u.id) || days.some((d) => usageOn(u as unknown as Parameters<typeof usageOn>[0], d) === 'eigen')))
  })
}
const caseCache = new WeakMap<object, { stock: CompareStock; old: unknown; issue: PrivateIssue | null }>()
function privateWindowCase(stock: CompareStock, c: DifferenceContext): PrivateIssue | null {
  const known = isRecord(c.now) ? caseCache.get(c.now) : undefined
  if (known && known.stock === stock && known.old === c.old) return known.issue
  const issue = privateCaseOf(stock, c)
  if (isRecord(c.now)) caseCache.set(c.now, { stock, old: c.old, issue })
  return issue
}
function privateCaseOf(stock: CompareStock, c: DifferenceContext): PrivateIssue | null {
  const units = listOf(stock, 'units').filter((u) => u.propertyId === propertyOf(c)) as unknown as Parameters<typeof usageOn>[0][]
  const days = eachDay(`${yearOf(c)}-01-01`, `${yearOf(c)}-12-31`)
  if (ownedPartOfYear(stock, c)) return 1434
  // Auch in einem anderen Jahr kann eine Position bezahlt sein, in deren Abrechnungszeitraum Kauf oder Verkauf liegen.
  // Der Rechenweg nennt dann die Tage der Besitzzeit, und eine Grenze davon ist der Kauf oder der Tag vor dem Monat, dessen Miete dem Erwerber gebührt.
  const property = propertyRead(stock, c)
  const german = (day: unknown): string => String(day).slice(0, 10).split('-').reverse().join('.')
  const transfer = property === undefined ? null : rentTransferMonth(property as Parameters<typeof rentTransferMonth>[0])
  const end = transfer === null ? undefined : eachDay(`${Number(transfer.slice(0, 4)) - 1}-12-01`, `${transfer}-01`).at(-2)
  const inPeriod = records(at(c.now, '.expenses.items')).some((row) => records(row.steps).some((x) => {
    const span = x.label === 'Besitzzeit' ? /im Zeitraum: Ihre Eigennutzung zählt nur in der Zeit vom ([\d.]+) bis ([\d.]+) /.exec(String(x.value)) : null
    return span !== null && (span[1] === german(property?.ownershipTransferOn) || (end !== undefined && span[2] === german(end)))
  }))
  if (inPeriod) return 1434
  const uses = units.map((u) => days.map((d) => usageOn(u, d)))
  // Mit vereinbarten Anteilen gilt dasselbe für eine Einheit, die das ganze Jahr außerhalb liegt: Ihr Teil ist der vereinbarte, auch 0 %, nicht die Fläche.
  const agreedAway = listOf(stock, 'costItems').some((x) => x.key === 'custom' && records(at(c.now, '.expenses.items')).some((row) => row.costItemId === x.id)
    && units.some((u) => num(x.customShares, u.id) > 0) && uses.some((list) => list.includes('ausgenommen')))
  if (agreedAway || uses.some((list) => list.includes('ausgenommen') && list.some((x) => x !== 'ausgenommen'))) return 1467
  const before = records(at(c.old, '.expenses.items'))
  const moved = records(at(c.now, '.expenses.items')).filter((x, i) => num(x, 'privateCents') !== num(before[i], 'privateCents') || num(x, 'gratuitousCents') !== num(before[i], 'gratuitousCents'))
    .flatMap((x) => { const item = listOf(stock, 'costItems').find((y) => y.id === x.costItemId); return item && sheetByDay(stock, c).has(String(item.id)) ? [item] : [] })
  const whole = moved.length === 0 ? null : calendarSnapshot(stock, c)
  const itemOf = (x: Loose): SnapshotCostItem | undefined => whole?.costItems.find((y) => y.id === x.id)
  if (whole && moved.some((x) => { const item = itemOf(x); return item !== undefined && filledFlats(whole, item) !== whole })) return 1609
  if (whole && moved.some((x) => { const item = itemOf(x)
    // Sonst galt die Wohnseite schon als Eigenanteil (#1424). Neu ist sie es, wenn die eigene Einheit an einem Teil der Tage ein Laden war oder keine Fläche hat.
    return item !== undefined && askedShares(whole, item, [], whole.period) !== null && whole.units.some((u) => u.selfPersons == null && days.some((d) => usageOn(u, d) === 'eigen') && (!(u.areaM2 > 0) || (item.commercialShare != null && days.some((d) => usageOn(u, d) === 'eigen' && kindOn(u, d) === 'gewerbe') && days.some((d) => usageOn(u, d) === 'eigen' && kindOn(u, d) !== 'gewerbe')))) })) return 1590
  if (moved.some((x) => interruptedStay(stock, c, x))) return 1588
  const loose = ([1493, 1494] as const).find((issue) => records(at(c.now, '.expenses.items')).some((row) => ownLoose(issue, stock, c, String(row.costItemId)) > 0))
  // Ohne Eigennutzung ändert der Vorwegabzug nur, was der Rechenweg nennt; der private Teil bleibt der der Abrechnung (`ownLoose` ist 0).
  const sided = records(at(c.now, '.expenses.items')).some((row) => listOf(stock, 'costItems').some((x) => x.id === row.costItemId && isRecord(x.commercialShare))
    && records(row.steps).some((x) => x.label === 'Zuordnung' && String(x.value).startsWith('nach dem Vorwegabzug für Gewerbe, ')))
  const away = uses.some((list) => list.includes('ausgenommen')) && records(at(c.now, '.expenses.items')).some((row) => listOf(stock, 'costItems').some((x) => x.id === row.costItemId && isRecord(x.commercialShare) && x.category !== 'Nicht umlagefähig'))
  // Eine Einheit das ganze Jahr außerhalb: Der Eigenanteil folgt dem Schlüssel statt der Fläche (#1529).
  const beside = uses.some((list) => list.includes('ausgenommen')) && records(at(c.now, '.expenses.items')).some((row) => listOf(stock, 'costItems').some((x) => x.id === row.costItemId && x.key !== 'area' && x.category !== 'Nicht umlagefähig')
    && records(row.steps).some((x) => x.label === 'Zuordnung' && String(x.value).startsWith('Einheiten außerhalb nach ')))
  return (besideChosen(stock, c) ? 1488 : null) ?? (away ? 1442 : null) ?? (beside ? 1529 : null) ?? loose ?? (sided ? 1494 : null) ?? looseIssue(stock, c)
}
// Vorwegabzug nach Geräten, Tag für Tag gezählt: An Tagen, an denen auf einer Seite kein Gerät hängt, gehört ihr Teil nach Fläche ihren Einheiten;
// hier der Teil der selbst genutzten. `null`, wo diese Zählung nicht gilt (anderer Schlüssel, Zeit außerhalb, Kauf oder Verkauf).
function idleDevicesPrivate(stock: CompareStock, c: DifferenceContext, id: string): number | null {
  const item = listOf(stock, 'costItems').find((x) => x.id === id)
  const share = item?.commercialShare
  const property = listOf(stock, 'properties').find((p) => p.id === propertyOf(c))
  if (!item || !isRecord(share) || item.key !== 'devices' || property?.ownershipTransferOn || property?.archivedOn) return null
  const units = listOf(stock, 'units').filter((u) => u.propertyId === propertyOf(c) && takesPartIn(item, String(u.id)))
  const days = eachDay(`${yearOf(c)}-01-01`, `${yearOf(c)}-12-31`)
  const useOf = (u: Loose, d: string): string => usageOn(u as unknown as Parameters<typeof usageOn>[0], d)
  if (units.some((u) => u.parentUnitId || !(num(u, 'areaM2') > 0) || days.some((d) => useOf(u, d) === 'ausgenommen'))) return null
  const isShop = (u: Loose, d: string): boolean => (records(u.kindChanges).filter((k) => String(k.from) <= d).sort((a, b) => (String(a.from) < String(b.from) ? -1 : 1)).at(-1)?.kind ?? u.kind) === 'gewerbe'
  const equipped = (u: Loose, d: string): boolean => listOf(stock, 'equipment').some((e) => e.unitId === u.id && e.kind === item.deviceKind && num(e, 'quantity') > 0 && String(e.installedOn ?? '') <= d && (!e.removedOn || d <= String(e.removedOn)))
  const total = num(item, 'amountCents')
  const deducted = share.mode === 'percent' ? Math.round((total * num(share, 'basisPoints')) / 10000) : num(share, 'amountCents')
  return sum(days.map((d) => sum([true, false].map((shop) => {
    const [side, other] = [units.filter((u) => isShop(u, d) === shop), units.filter((u) => isShop(u, d) !== shop)]
    if (side.length === 0 || side.some((u) => equipped(u, d))) return 0
    const pot = other.length === 0 ? total : shop ? deducted : total - deducted
    return (pot * sum(side.filter((u) => useOf(u, d) === 'eigen').map((u) => num(u, 'areaM2')))) / sum(side.map((u) => num(u, 'areaM2'))) / days.length
  }))))
}
// Eine eigene Wohnung ohne Einzelbetrag (#1493) oder beim Vorwegabzug neben einer Zeit, in der auf einer Seite niemand eine Menge hat (#1494):
// was die Abrechnung an dieser Position offen lässt. Mehr kann zum Eigenanteil nicht dazukommen. 0, wo die Lage nicht vorliegt.
function ownLoose(issue: 1493 | 1494, stock: CompareStock, c: DifferenceContext, id: string): number {
  const item = listOf(stock, 'costItems').find((x) => x.id === id)
  if (!item || (issue === 1493 ? item.key !== 'amounts' : !isRecord(item.commercialShare))) return 0
  const days = eachDay(`${yearOf(c)}-01-01`, `${yearOf(c)}-12-31`)
  const own = listOf(stock, 'units').some((u) => u.propertyId === propertyOf(c) && takesPartIn(item, String(u.id)) && !(issue === 1493 && isRecord(item.selfAmounts) && String(u.id) in item.selfAmounts)
    && days.some((d) => usageOn(u as unknown as Parameters<typeof usageOn>[0], d) === 'eigen'))
  const rows = records(at(c.all.now[`abrechnung/${propertyOf(c)}/${yearOf(c)}-01`], '.landlord.rows')).filter((r) => r.costItemId === id)
  return own ? sum(rows.map((r) => (issue === 1493 ? partCents(r, 'amountsRest') : partCents(r, 'noDevices') + partCents(r, 'vacancy') + partCents(r, 'noBasis')))) : 0
}
const LOOSE_CASES: Partial<Record<PrivateIssue, Parameters<typeof looseStock>[0]>> = { 1442: 'Vorwegabzug', 1488: 'Einheit nimmt nicht teil', 1502: 'Zimmer', 1509: 'Anteile', 1529: 'Einheit außerhalb' }
const looseExample = (issue: PrivateIssue): { stock: CompareStock; options: ReturnType<typeof branchCase>['options'] } | null => { const kind = LOOSE_CASES[issue]; return kind === undefined ? null : { stock: looseStock(kind), options: { asOf: COMPARE_TODAY } } }
const OWN_PART_EXAMPLES: Partial<Record<PrivateIssue, Parameters<typeof ownPartStock>[0]>> = { 1588: 'Unterbrechung, zwei Personen', 1590: 'eigener Laden wird Wohnung', 1609: 'nur der Hauptzähler' }
const ownPartExample = (issue: PrivateIssue): ReturnType<typeof looseExample> => { const kind = OWN_PART_EXAMPLES[issue]; return kind === undefined ? null : { stock: ownPartStock(kind), options: { asOf: COMPARE_TODAY } } }
const privateExample = (issue: PrivateIssue): Pick<ReturnType<typeof branchCase>, 'stock' | 'options'> => ownPartExample(issue) ?? looseExample(issue) ?? (issue === 1493 ? { stock: openAmountsStock(), options: { asOf: COMPARE_TODAY } } : issue === 1514 ? branchCase(HEATING_USERS, 90) : issue === 1494 ? branchCase('Fehlende Angaben bei der eigenen Wohnung', 3) : issue === 1434
  ? branchCase('Kauf und Verkauf mit verteiltem Rest des Hauptzählers', 3) : branchCase('Personenschlüssel mit Tagen ohne Einheit und Zimmer ohne Personenzahl', 2))
// Der private Teil einer Position ist der nach der Tagesrechnung. Offen, wo sie nicht rechnet: Dort bindet nur, dass er zwischen 0 und dem
// Betrag liegt, ohne Kauf und ohne Zeit außerhalb zwischen dem Eigenanteil der Abrechnung und dem, was sie dazu offen lässt.
// Wo die Tagesrechnung nicht rechnet (andere Abrechnungszeiträume, Ausgleichszeilen, Heizkosten) und keine Einheit ihre Nutzung je wechselt:
// der Eigenanteil der Abrechnung ohne den Teil der Einheiten außerhalb nach Fläche (#1529). `null`, wo auch das nicht gilt.
function besideOutside(stock: CompareStock, row: Loose): number | null {
  const item = listOf(stock, 'costItems').find((x) => x.id === row.costItemId)
  if (!item || item.key === 'custom' || typeof row.settlementPrivateCents !== 'number' || isRecord(item.commercialShare)) return null
  const units = listOf(stock, 'units').filter((u) => u.propertyId === item.propertyId && takesPartIn(item, String(u.id)))
  if (units.some((u) => u.parentUnitId || !(num(u, 'areaM2') > 0) || records(u.usageChanges).length > 0)) return null
  const out = units.filter((u) => usageOn(u as unknown as Parameters<typeof usageOn>[0], '2000-01-01') === 'ausgenommen')
  return num(row, 'settlementPrivateCents') * (1 - sum(out.map((u) => num(u, 'areaM2'))) / sum(units.map((u) => num(u, 'areaM2'))))
}
// Die Ausgleichszeile zum Betriebsstrom: Abzüge ohne Verweis kommen mit der eigenen Fläche des Gebäudes zurück, der Betriebsstrom in den Heizkosten geht mit
// dem Eigenanteil an den Heizkosten seiner Anlage ab (docs/entwicklung/steuer.md, „Betriebsstrom“). `null` beim Messdienst.
function balancePrivate(stock: CompareStock, c: DifferenceContext, row: Loose): number | null {
  if (!String(row.costItemId).startsWith('operating-power-balance:')) return null
  const rows = records(at(c.now, '.expenses.items'))
  const units = listOf(stock, 'units').filter((u) => u.propertyId === propertyOf(c))
  const power = listOf(stock, 'costItems').filter((x) => x.operatingPower && rows.some((r) => r.costItemId === x.id))
  if (power.some((x) => x.operatingPowerReported !== undefined) || listOf(stock, 'heatingPlants').some((x) => x.propertyId === propertyOf(c) && x.method === 'service')) return null
  const deductions = power.filter((x) => x.operatingPower === 'deduction')
  const included = power.filter((x) => x.operatingPower === 'included')
  if (-sum(deductions.map((x) => num(x, 'amountCents'))) - sum(included.map((x) => num(x, 'amountCents'))) !== num(row, 'amountCents')) return null
  const own = units.filter((u) => usageOn(u as unknown as Parameters<typeof usageOn>[0], `${yearOf(c)}-01-01`) === 'eigen')
  const area = sum(own.map((u) => num(u, 'areaM2'))) / sum(units.map((u) => num(u, 'areaM2')))
  // Der Betriebsstrom folgt den Heizkosten seines Abrechnungszeitraums, nicht denen eines früheren, die erst in diesem Jahr bezahlt sind.
  const plantRate = (plant: unknown, period: unknown): number => {
    const mine = rows.filter((r) => listOf(stock, 'costItems').some((x) => x.id === r.costItemId && x.heatingPlantId === plant && x.period === period))
    return sum(mine.map((r) => num(r, 'privateCents'))) / sum(mine.map((r) => num(r, 'amountCents')))
  }
  // Verweist ein Abzug auf eine Heizposition desselben Blatts, geht er mit ihr; bei einem anderen Jahr gilt der Eigenanteil an den Heizkosten jenes Zeitraums, Tag für Tag gerechnet.
  const linkedRate = (id: unknown): number | null => {
    const target = listOf(stock, 'costItems').find((x) => x.id === id)
    const key = target === undefined ? null : parsePeriodKey(target.period)
    const period = key === null ? null : periodOfKey(rulesOf((stock.properties ?? []).find((p) => p.id === propertyOf(c))), key)
    if (!target || !period) return null
    if (rows.some((r) => r.costItemId === id)) return plantRate(target.heatingPlantId, target.period)
    const snapshot = snapshotFor(stock, propertyOf(c), period)
    // Die Heizkosten jenes Zeitraums, jede Position Tag für Tag nach ihrem Schlüssel; nach Fläche zählt die eigene Fläche des Gebäudes.
    const heating = snapshot.costItems.filter((x) => x.heatingPlantId === target.heatingPlantId)
    const places = snapshot.units.filter((u) => !snapshot.units.some((x) => x.parentUnitId === u.id))
    const cells = eachDay(period.from, period.to).flatMap((d) => places.map((u) => ({ own: usageOn(u, d) === 'eigen', area: u.areaM2 })))
    const byArea = sum(cells.filter((x) => x.own).map((x) => x.area)) / sum(cells.map((x) => x.area))
    const shares = heating.map((x) => (x.participantUnitIds || x.commercialShare ? null : x.key === 'area' ? byArea : (taxByDay(snapshot, x, new Set(), period)?.privateShare ?? null)))
    if (heating.length === 0 || shares.includes(null)) return null
    return sum(heating.map((x, k) => x.amountCents * (shares[k] ?? 0))) / sum(heating.map((x) => x.amountCents))
  }
  const linked = deductions.map((x) => (x.operatingPowerItemId ? linkedRate(x.operatingPowerItemId) : undefined))
  // Ohne Verweis zählt die eigene Fläche des Gebäudes; die steht nur ohne Zimmer, Nutzungswechsel und fehlende Fläche fest.
  if (linked.some((x) => x === null) || (linked.includes(undefined) && units.some((u) => u.parentUnitId || !(num(u, 'areaM2') > 0) || records(u.usageChanges).length > 0))) return null
  return -sum(deductions.map((x, i) => num(x, 'amountCents') * (linked[i] ?? area))) - sum(included.map((x) => num(x, 'amountCents') * plantRate(x.heatingPlantId, x.period)))
}
function privateByWindow(stock: CompareStock, c: DifferenceContext, row: Loose): boolean {
  const issue = privateWindowCase(stock, c)
  if (issue === null) return false
  const own = sheetByDay(stock, c).get(String(row.costItemId))
  const [cents, amount] = [num(row, 'privateCents'), num(row, 'amountCents')]
  const balance = own ? null : balancePrivate(stock, c, row)
  if (balance !== null) return Math.abs(cents - balance) <= 1
  if (!own && issue === 1488) {
    const item = listOf(stock, 'costItems').find((x) => x.id === row.costItemId)
    const beside = item ? besidePrivate(stock, c, item) : null
    // Eine andere Position desselben Blatts ohne Tagesrechnung behält genau den Eigenanteil der Abrechnung.
    return Math.abs(cents - (beside ?? settledPrivate(c, String(row.costItemId)))) <= (beside === null ? 0 : 2)
  }
  if (!own && issue === 1529) { const beside = besideOutside(stock, row); if (beside !== null) return Math.abs(cents - beside) <= 2 }
  if (!own && (issue === 1442 || issue === 1502 || issue === 1509 || issue === 1588 || issue === 1590 || issue === 1609)) return cents === num(records(at(c.old, '.expenses.items')).find((x) => x.costItemId === row.costItemId), 'privateCents')
  if (!own && (issue === 1493 || issue === 1494)) {
    const idle = issue === 1494 ? idleDevicesPrivate(stock, c, String(row.costItemId)) : null
    if (idle !== null) return Math.abs(cents - settledPrivate(c, String(row.costItemId)) - idle) <= 2
    const more = cents - settledPrivate(c, String(row.costItemId))
    return more >= 0 && more <= ownLoose(issue, stock, c, String(row.costItemId))
  }
  return own ? Math.abs(own.privateCents - cents) <= own.slack : cents * amount >= 0 && Math.abs(cents) <= Math.abs(amount)
}
const PRIVATE_PATH = /\.(expenses\.items\[\d+\]\.(allocation|areaPrivateCents|noPrivateBasis)|usageChangedUnits.*|usageLeftRentalUnits.*|selfUseChangedInYear|selfOccupiedExists|excludedExists|selfUsedAreaM2)$/
function privateWindowChange(issue: PrivateIssue, d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  if (privateWindowCase(stock, c) !== issue) return false
  const units = listOf(stock, 'units').filter((u) => u.propertyId === propertyOf(c))
  const p = propertyRead(stock, c)
  const transfer = p === undefined ? null : rentTransferMonth(p as Parameters<typeof rentTransferMonth>[0])
  // Nach dem Verkauf zählt das letzte Jahr des Besitzes.
  const last = transfer !== null && transfer <= `${yearOf(c)}-01` ? eachDay(`${Number(transfer.slice(0, 4)) - 1}-12-01`, `${transfer}-01`).at(-2)?.slice(0, 4) ?? yearOf(c) : yearOf(c)
  const days = eachDay(`${last}-01-01`, `${last}-12-31`).filter((day) => day >= String(p?.ownershipTransferOn ?? '') && (transfer === null || day.slice(0, 7) < transfer))
  const usesOf = (u: Loose): string[] => days.map((day) => usageOn(u as unknown as Parameters<typeof usageOn>[0], day))
  // Hinweise zum Nutzungswechsel nennen nur Einheiten, deren Nutzung in der Besitzzeit wechselt; der zu einem Mietverhältnis auf einer selbst
  // genutzten Einheit gilt nur, wenn es in der Besitzzeit eines gibt.
  if (/\.(usageChangedUnits|usageLeftRentalUnits)/.test(c.inner)) {
    // Beide Listen vollständig und in der Reihenfolge des Bestands; ein Zimmer steht mit seiner Wohnung da.
    const nameOf = (u: Loose): string => { const flat = units.find((x) => x.id === u.parentUnitId); return flat ? `${String(u.name)} in der Wohnung ${String(flat.name)}` : String(u.name) }
    const single = units.filter((u) => !units.some((x) => x.parentUnitId === u.id))
    // Steht eine Heizperiode auf dem Blatt, die ganz vor dem Kauf liegt, zählen für sie die Tage der Heizperiode.
    const heated = Object.entries(c.all.now).filter(([key, x]) => key.startsWith('abrechnung/') && records(at(c.now, '.expenses.items')).some((row) => landlordRowsOf(x).some((y) => y.costItemId === row.costItemId)))
      .map(([, x]) => eachDay(String(at(x, '.period.from')), String(at(x, '.period.to')))).filter((list) => (list.at(-1) ?? '') < String(p?.ownershipTransferOn ?? ''))
    const switches = (u: Loose, test: (list: string[]) => boolean): boolean => test(usesOf(u)) || heated.some((list) => test(list.map((day) => usageOn(u as unknown as Parameters<typeof usageOn>[0], day))))
    const changed = single.filter((u) => switches(u, (uses) => new Set(uses).size > 1))
    const left = changed.filter((u) => switches(u, (uses) => uses.some((use, i, all) => i > 0 && all[i - 1] === 'vermietet' && use !== 'vermietet')))
    const same = (list: unknown, wanted: readonly Loose[]): boolean => JSON.stringify(Array.isArray(list) ? list : []) === JSON.stringify(wanted.map(nameOf))
    return same(at(c.now, '.usageChangedUnits'), changed) && same(at(c.now, '.usageLeftRentalUnits'), left)
  }
  if (c.inner === '.selfUseChangedInYear') {
    return d.now === listOf(stock, 'tenancies').some((t) => units.some((u) => u.id === t.unitId && usesOf(u).some((use, i) => use === 'eigen' && String(t.start) <= String(days[i]) && (typeof t.end !== 'string' || String(days[i]) <= t.end))))
  }
  // Die selbst genutzte Fläche: Fläche mal Tage der Eigennutzung durch die Tage der Besitzzeit (bis vor den Monat, dessen Miete dem Erwerber gebührt). Ein Zimmer
  // zählt mit seinem Teil der Wohnung.
  if (c.inner === '.selfUsedAreaM2') {
    const areaOf = (u: Loose): number => {
      const flat = units.find((x) => x.id === u.parentUnitId)
      return flat ? (num(flat, 'areaM2') * num(u, 'areaM2')) / sum(units.filter((x) => x.parentUnitId === flat.id).map((x) => num(x, 'areaM2'))) : num(u, 'areaM2')
    }
    const area = sum(units.filter((u) => !units.some((x) => x.parentUnitId === u.id)).map((u) => areaOf(u) * days.filter((day) => usageOn(u as unknown as Parameters<typeof usageOn>[0], day) === 'eigen').length)) / days.length
    return typeof d.now === 'number' && Math.abs(d.now - area) < 0.0051
  }
  if (c.inner === '.selfUsedShareCents') return shareHolds(stock, c)
  const list = verifiedSettlements(stock, c)
  if (list === null) return ([1425, 1426] as const).some((users) => usersFollow(users, d, stock, c, true))
  if (!notesHold(stock, c) || (hasUnbilled(c.now) && !unbilledHolds(stock, c))) return false
  // Ohne geänderten privaten Teil gehört das Blatt zu einem der Einträge oben.
  const before = records(at(c.old, '.expenses.items'))
  const moved = records(at(c.now, '.expenses.items')).some((x, i) => num(x, 'privateCents') !== num(before[i], 'privateCents') || JSON.stringify(x.steps) !== JSON.stringify(before[i]?.steps))
  return moved && taxFollows(PRIVATE_PATH.test(c.inner) ? { ...d, old: 0, now: 0 } : d, stock, PRIVATE_PATH.test(c.inner) ? { ...c, inner: '.expenses.deductibleCents' } : c, list)
}

type CutSplit = { u: Loose; t: Loose; rate: number; slack: number }
// Der Maßstab einer Kürzung: die Abrechnung, die die Position verteilt. `year`: die Tage ihres Zeitraums, `days`: die davon im Besitz, `partly`: nur ein Teil,
// `cut`: die Kürzung nach der Tagesrechnung, `null`, wo sie nicht rechnet; nur bei `otherBills` gesetzt.
type CutBill = { splits: CutSplit[]; partly: boolean; year: readonly string[]; days: readonly string[]; owned: boolean; settlement: unknown; heating: boolean; cut?: number | null; slack?: number; unasked?: Map<string, number> }
const otherBillCache = new WeakMap<object, Map<string, OtherBill>>()
// Was nur am Bestand hängt, einmal je Bestand: Die Gegenproben setzen viele falsche Werte nacheinander in dasselbe Blatt.
const perStock = new WeakMap<object, Map<string, unknown>>()
function ofStock<T>(stock: CompareStock, key: string, make: () => T): T {
  const known = perStock.get(stock) ?? new Map<string, unknown>()
  perStock.set(stock, known)
  if (!known.has(key)) known.set(key, make())
  return known.get(key) as T
}
// **Positionen, die nicht die Abrechnung des Hauses über das Kalenderjahr verteilt (#1604, #1608)**: die getrennte Heizkostenabrechnung, eine eigene Heizperiode darin, eine
// Abrechnung des Hauses über andere Monate. Welche Abrechnung es ist, sagt `taxPartsFor`, an dem auch der private Teil hängt; die Anteile rechnet der Tagesrechner an deren
// Zeitraum. Bestand ein Mietverhältnis nur dort, gilt die Quote des nächstgelegenen Jahres vom Blatt dieses Jahres, das der Lauf in jenem Jahr prüft.
// Nach dem Verkauf zählt die Zeit im Besitz mit den Quoten des letzten Jahres im Besitz, die das Blatt nennt; liegt der Zeitraum ganz danach, sagt die Abrechnung nichts, und es
// geht nach Fläche und Tagen des letzten Jahres im Besitz (`later`). `per`: der Teil je Mietverhältnis eines anderen Jahres, ungekappt.
// `stays`: Mietverhältnisse des Blatts, für die im Zeitraum ein anderes Jahr mit anderer Quote zählt, `others`: die Kürzung damit (je Lesart fehlender Personenzahlen).
// `flats`: dasselbe je Wohnung mit einem solchen Mietverhältnis, gebucht und mit der anderen Quote, für den Satz auf der Karte.
type OtherBill = CutBill & { cut: number | null; slack: number; later: boolean; per: Map<string, { year: number; cents: number }> | null; stays: { unitId: unknown; text: string }[]; others: number[]; flats: Map<unknown, { booked: number; other: number }[]> }
// Der Anteil je Mietverhältnis nach Fläche und Tagen, direkt oder nach vereinbartem Anteil, wenn die Abrechnung über die Besitzzeit nichts sagt
function areaByDays(snapshot: Snapshot, item: SnapshotCostItem, splits: readonly CutSplit[], days: readonly string[]): Map<string, number> {
  const area = (id: unknown): number => snapshot.units.find((u) => u.id === id)?.areaM2 || 0
  const only = ['custom', 'direct'].includes(item.key) || !item.participantUnitIds?.length ? snapshot.units.map((u) => u.id) : item.participantUnitIds
  const all = sum(only.map(area))
  const agreed = Math.max(100, sum(Object.values(item.customShares ?? {}).map((x) => Math.max(0, Number(x) || 0))))
  const weight = (id: string): number => item.key === 'direct' && item.directUnitId ? Number(item.directUnitId === id) : !only.includes(id) ? 0
    : item.key === 'custom' && sum(Object.values(item.customShares ?? {}).map((x) => Number(x) || 0)) > 0 ? Math.max(0, Number(item.customShares?.[id]) || 0) / agreed : all > 0 ? area(id) / all : 1 / only.length
  return new Map(splits.map((x) => {
    const t = snapshot.tenancies.find((y) => y.id === x.t.tenancyId)
    return [String(x.t.tenancyId), t === undefined ? 0 : (weight(t.unitId) * days.filter((d) => t.start <= d && (t.end === null || d <= t.end)).length) / days.length]
  }))
}
function otherBills(stock: CompareStock, c: DifferenceContext): Map<string, OtherBill> {
  const known = isRecord(c.now) ? otherBillCache.get(c.now) : undefined
  if (known) return known
  const result = new Map<string, OtherBill>()
  if (!isRecord(c.now)) return result
  otherBillCache.set(c.now, result)
  if (!isRecord(at(c.now, '.cheapRent')) || c.snapshot !== undefined) return result
  const sold = at(c.now, '.cheapRent.quoteYear') !== undefined
  const [year, propertyId] = [Number(yearOf(c)), propertyOf(c)]
  const own = quotesOn(records(at(c.now, '.cheapRent.units')), sold || isRecord(at(c.now, '.cheapRent.owned')))
  const source = (): CompareStock => ofStock(stock, 'source', () => withReadableDays(structuredClone(stock)).source)
  const rated = new Set(records(at(c.now, '.cheapRent.units')).flatMap((u) => records(u.tenancies)).map((t) => t.tenancyId))
  const sheetOf = (y: number): Loose[] => ofStock(stock, `sheet|${propertyId}|${y}`, () => records(at(taxReportFor(source(), propertyId, y, undefined, { carried: false }), '.cheapRent.units')))
  for (const [index, { snapshot: whole, items }] of ofStock(stock, `parts|${propertyId}|${year}`, () => taxPartsFor(source(), propertyId, year)).entries()) for (const booked of items) {
    const row = records(at(c.now, '.expenses.items')).find((x) => x.costItemId === booked.id)
    if (!row || row.spread !== undefined || row.spreadFrom !== undefined || num(row, 'amountCents') !== booked.amountCents || booked.category === 'Nicht umlagefähig') continue
    const heatingPart = (whole.heatingParts ?? []).find((x) => !x.separate && x.items.some((y) => y.id === booked.id) && (x.period.from !== whole.period.from || x.period.to !== whole.period.to))
    // Ein Zimmer ohne Fläche zählt am Zähler mit der geschätzten (#1615), wie in der Abrechnung.
    const snapshot: Snapshot = filledRooms(heatingPart ? { ...whole, period: heatingPart.period, costItems: heatingPart.items } : whole, booked)
    const { from, to } = snapshot.period
    if (!sold && !heatingPart && whole.scope === undefined && from === `${year}-01-01` && to === `${year}-12-31`) continue
    const { from: bought, transferMonth } = snapshot.ownership ?? {}
    const lastOwned = transferMonth === undefined ? to : eachDay(`${Number(transferMonth.slice(0, 4)) - 1}-12-01`, `${transferMonth}-01`).at(-2) ?? ''
    const later = lastOwned < from
    const period = later ? eachDay([`${lastOwned.slice(0, 4)}-01-01`, bought ?? ''].sort().at(-1) ?? '', lastOwned) : eachDay(from, to)
    // Liegt der ganze Zeitraum vor dem Kauf, zählt er ganz.
    const early = bought !== undefined && to < bought
    const days = early ? period : period.filter((d) => (bought === undefined || d >= bought) && (transferMonth === undefined || d.slice(0, 7) < transferMonth))
    if (days.length === 0) continue
    const near = Array.from({ length: Number(to.slice(0, 4)) - Number(from.slice(0, 4)) + 1 }, (_, i) => Number(from.slice(0, 4)) + i).sort((a, b) => Math.abs(a - year) - Math.abs(b - year) || a - b)
    const lives = (t: SnapshotTenancy, d: string): boolean => t.start <= d && (t.end === null || d <= t.end)
    const earlier = snapshot.tenancies.filter((t) => !rated.has(t.id) && period.some((d) => lives(t, d))).flatMap((t) => {
      // Das nächstgelegene Jahr, in dem eine Quote feststeht
      const sheetRow = (x: number): Loose | undefined => sheetOf(x).flatMap((u) => records(u.tenancies)).find((z) => z.tenancyId === t.id)
      const y = near.find((x) => x !== year && period.some((d) => d.startsWith(String(x)) && lives(t, d)) && ![undefined, 'incomplete', 'lowerBound'].includes(sheetRow(x)?.verdict as string | undefined))
      return y === undefined ? [] : quotesOn(sheetOf(y).flatMap((u) => [{ ...u, tenancies: records(u.tenancies).filter((x) => x.tenancyId === t.id) }]), true).map((x) => ({ ...x, year: y }))
    })
    const splits = [...own.filter((x) => snapshot.tenancies.some((t) => t.id === x.t.tenancyId)), ...earlier]
    const [ids, list, owned] = [new Set(splits.map((x) => String(x.t.tenancyId))), splits.map((x) => x.t), { from: days[0] ?? '', to: days.at(-1) ?? '' }]
    const settlement = ofStock(stock, `settlement|${propertyId}|${year}|${index}`, () => computeSettlement(whole))
    const parts = records((settlement as unknown as Loose).landlord && at(settlement, '.landlord.rows')).filter((r) => r.costItemId === booked.id).flatMap((r) => records(r.landlordParts)).filter((x) => num(x, 'cents') !== 0)
    const nobody = parts.length === 1 && parts[0]?.reason === 'noBasis' && parts[0].cents === booked.amountCents && !snapshot.units.some((u) => u.selfPersons == null && days.some((d) => usageOn(u, d) === 'eigen'))
    const item = booked.key === 'persons' && !booked.commercialShare && nobody ? { ...booked, key: 'area' as const } : booked
    const doubled = snapshot.meters.some((m) => { const dates = snapshot.readings.filter((r) => r.meterId === m.id).map((r) => r.date); return new Set(dates).size < dates.length })
    const sharesWith = (asks: boolean, ids: Set<string>, list: Loose[]) => { const rebuilt = rebuiltShares(snapshot, item, list, owned, asks); return rebuilt !== undefined && rebuilt !== null ? rebuilt : taxByMeters(snapshot, item, ids, owned) ?? taxByLiving(snapshot, item, ids, owned) ?? taxByDay(snapshot, item, ids, owned, asks, true) ?? sidedShares(snapshot, item, list, owned) ?? (rebuilt === null ? null : settledShares(stock, snapshot, item, list, owned)) ?? taxByRestAside(snapshot, item, ids, owned) }
    const cutOf = (x: { shares: Map<string, number> } | null): number => sum(splits.map((t) => (x?.shares.get(String(t.t.tenancyId)) ?? 0) * t.rate))
    const [plain, asked] = item.key === 'meter' && doubled ? [null, null] : [false, true].map((asks) => ofStock(stock, `shares|${propertyId}|${year}|${booked.id}|${asks}|${[...ids].join()}`, () => sharesWith(asks, ids, list))) as [ReturnType<typeof sharesWith>, ReturnType<typeof sharesWith>]
    const best = later && booked.operatingPower ? null : later ? { shares: areaByDays(snapshot, item, splits, days) } : cutOf(asked) > cutOf(plain) ? asked : plain
    // Gekappt wird am abziehbaren Teil des Blatts; dass der stimmt, prüfen die Einträge zum privaten Teil.
    const rest = num(row, 'deductibleCents') + num(row, 'gratuitousCents')
    const raw = item.amountCents * cutOf(best)
    // Der Hinweis auf eine andere Quote: gewichtet mit den Tagen jedes Jahres, in dem für dasselbe Mietverhältnis eine feststeht
    const quoteYear = sold ? Number(at(c.now, '.cheapRent.quoteYear')) : year
    const fixed = (t: Loose | undefined): t is Loose => t !== undefined && num(t, 'comparisonCents') > 0 && !['incomplete', 'lowerBound'].includes(String(t.verdict))
    const lost = (t: Loose): number => (t.verdict === 'split' ? rateOf(t) : 0)
    const quoteText = (t: Loose): string => `${num(t, 'quotePercent').toLocaleString('de-DE', { maximumFractionDigits: 2 })} %`
    const stays = records(at(c.now, '.cheapRent.units')).flatMap((u) => records(u.tenancies).filter(fixed).flatMap((t) => {
      const lease = snapshot.tenancies.find((x) => x.id === t.tenancyId)
      const held = lease === undefined ? [] : days.filter((d) => lives(lease, d))
      const found = [...new Set(held.map((d) => Number(d.slice(0, 4))))].filter((y) => y !== quoteYear).flatMap((y) => {
        const sheet = sheetOf(y).flatMap((x) => records(x.tenancies)).find((x) => x.tenancyId === t.tenancyId)
        return fixed(sheet) && Math.abs(lost(sheet) - lost(t)) > 1e-12 ? [{ text: `${y} ${quoteText(sheet)}`, delta: ((lost(sheet) - lost(t)) * held.filter((d) => d.startsWith(String(y))).length) / held.length }] : []
      })
      return found.length === 0 ? [] : [{ unitId: u.unitId, t, delta: sum(found.map((x) => x.delta)), text: `${String(t.tenantName)} ${found.map((x) => x.text).join(' und ')} statt ${quoteText(t)} im Jahr ${quoteYear}` }]
    }))
    const wideList = [...list, ...stays.filter((x) => !ids.has(String(x.t.tenancyId))).map((x) => x.t)]
    const wideIds = new Set(wideList.map((t) => String(t.tenancyId)))
    const flats = new Map<unknown, { booked: number; other: number }[]>()
    const capped = (x: number): number => (rest >= 0 ? Math.min(Math.max(x, 0), rest) : Math.max(Math.min(x, 0), rest))
    const others = stays.length === 0 || best === null || (item.key === 'meter' && doubled) ? [] : [false, true].flatMap((asks) => {
      const wide = later ? null : ofStock(stock, `shares|${propertyId}|${year}|${booked.id}|${asks}|${[...wideIds].join()}`, () => sharesWith(asks, wideIds, wideList))
      if (wide === null) return []
      const all = raw + item.amountCents * sum(stays.map((x) => (wide.shares.get(String(x.t.tenancyId)) ?? 0) * x.delta))
      for (const unitId of new Set(stays.map((x) => x.unitId))) {
        const own = item.amountCents * sum(splits.filter((x) => x.u.unitId === unitId).map((x) => (best.shares.get(String(x.t.tenancyId)) ?? 0) * x.rate))
        const moved = own + item.amountCents * sum(stays.filter((x) => x.unitId === unitId).map((x) => (wide.shares.get(String(x.t.tenancyId)) ?? 0) * x.delta))
        flats.set(unitId, [...flats.get(unitId) ?? [], { booked: raw === 0 ? 0 : (own * capped(raw)) / raw, other: all === 0 ? 0 : (moved * capped(all)) / all }])
      }
      return [capped(all)]
    })
    result.set(booked.id, {
      stays: stays.map(({ unitId, text }) => ({ unitId, text })), others, flats,
      later, per: best === null ? null : new Map(earlier.map((x) => [String(x.t.tenancyId), { year: x.year, cents: item.amountCents * (best.shares.get(String(x.t.tenancyId)) ?? 0) * x.rate }])),
      splits, partly: days.length < period.length, year: period, days, owned: days.length < period.length, settlement, heating: whole.scope !== undefined,
      cut: best === null ? null : rest >= 0 ? Math.min(Math.max(raw, 0), rest) : Math.max(Math.min(raw, 0), rest),
      slack: 2 + splits.length * (days.length < 365 ? 1 + 365 / days.length : 1) + sum(splits.map((x) => (3 * Math.abs(item.amountCents)) / num(x.t, 'comparisonCents'))),
    })
  }
  return result
}

// **Die Kürzung jeder Position** ist, was ihr Rechenweg nennt, und stimmt mit der Tagesrechnung überein (`sheetByDay`): So fehlt kein Schritt,
// und kein Betrag, keine Tageszahl und keine Fläche darin ist verfälscht, auch nicht im Jahr eines Kaufs oder Verkaufs. Jeder Schritt stimmt
// dazu für sich: der Anteil laut Abrechnung, so wie er dort steht, mal (1 − Quote des genannten Mietverhältnisses), oder der Betrag mal Fläche
// der Wohnung durch die Fläche der betroffenen Einheiten mal (1 − Quote) für die Tage, die nach Fläche gehen.
// **Offen, wo keine der beiden Rechnungen etwas sagt** (Listen in taxByDay.ts und bei `settledShares`, etwa Vorwegabzug, Rest des Hauptzählers mit
// eigenem Schlüssel und Zimmer, wenn zugleich eine Einheit außerhalb liegt oder der Vermieter den Anteil trägt): Dort bindet nur, dass jedes gekürzte Mietverhältnis mit einem Anteil laut Abrechnung im Rechenweg vorkommt, dass die Anteile
// zusammen nicht mehr als die Position sind und dass jeder Schritt für sich aufgeht. Ein dort verschobener Betrag („X statt Y“), eine andere der
// möglichen Tageszahlen und im Kauf- oder Verkaufsjahr der Anteil selbst fallen hier nicht auf.
function cutsHold(stock: CompareStock, c: DifferenceContext, changed: ReadonlySet<string> = new Set()): boolean {
  if (!isRecord(at(c.now, '.cheapRent'))) return true
  const ctx = calendarBill(stock, c)
  const others = otherBills(stock, c)
  const before = records(at(c.old, '.expenses.items'))
  return records(at(c.now, '.expenses.items')).every((item, i) => rowCutHolds(stock, c, item, before[i], others.get(String(item.costItemId)) ?? ctx, changed))
}
// Die Abrechnung des Hauses über das Kalenderjahr als Maßstab einer Kürzung
function calendarBill(stock: CompareStock, c: DifferenceContext): CutBill {
  const units = records(at(c.now, '.cheapRent.units'))
  const partly = isRecord(at(c.now, '.cheapRent.owned')) || at(c.now, '.cheapRent.quoteYear') !== undefined
  const owned = at(c.now, '.cheapRent.owned')
  const year = eachDay(`${yearOf(c)}-01-01`, `${yearOf(c)}-12-31`)
  return { splits: quotesOn(units, partly), partly, year, days: isRecord(owned) ? eachDay(String(owned.from), String(owned.to)) : year, owned: isRecord(owned), settlement: c.all.now[`abrechnung/${propertyOf(c)}/${yearOf(c)}-01`], heating: false }
}
const quotesOn = (units: readonly Loose[], partly: boolean): CutSplit[] => units.flatMap((u) => records(u.tenancies).filter((t) => t.verdict === 'split' && num(t, 'comparisonCents') > 0)
  .map((t) => ({ u, t, rate: rateOf(t), slack: partly ? 3 / num(t, 'comparisonCents') : 1e-9 })))

function rowCutHolds(stock: CompareStock, c: DifferenceContext, item: Loose, oldItem: Loose | undefined, bill: CutBill, changed: ReadonlySet<string>): boolean {
  const { splits, partly, settlement, days: window, year } = bill
  const units = [...new Map([...records(at(c.now, '.cheapRent.units')), ...splits.map((x) => x.u)].map((u) => [u.unitId, u])).values()]
  const law = at(c.now, '.cheapRent.law')
  const stockUnits = listOf(stock, 'units').filter((u) => u.propertyId === propertyOf(c))
  const flats = new Set(stockUnits.map((u) => u.parentUnitId))
  const steps = (item: unknown): Record<string, string | undefined>[] | null => {
    const list = records(at(item, '.steps')).filter((x) => x.label === 'Verbilligte Vermietung').map((x) => CUT_STEP.exec(String(x.value))?.groups)
    return list.some((x) => x === undefined) ? null : list.flatMap((x) => (x === undefined ? [] : [x]))
  }
  const statements = records(at(settlement, '.statements'))
  const billed = (tenancyId: string, id: string): number => sum(statements.filter((x) => x.tenancyId === tenancyId && (bill.heating || x.scope !== 'heating')).flatMap((x) => records(x.rows)).filter((r) => r.costItemId === id).map((r) => num(r, 'shareCents')))
  const kept = (id: string): number => sum(records(at(settlement, '.landlord.rows')).filter((r) => r.costItemId === id).flatMap((r) => records(r.landlordParts)).filter((x) => x.reason !== 'selfUse').map((x) => Math.abs(num(x, 'cents'))))
  const spreadOut = (id: string): boolean => statements.some((x) => records(x.rows).some((row) => row.costItemId === id && num(row, 'shareCents') !== 0)) || records(at(settlement, '.landlord.rows')).some((row) => row.costItemId === id && records(row.landlordParts).some((x) => x.reason !== 'noBasis' && num(x, 'cents') !== 0))
  // Der unentgeltliche Anteil einer Wohnung für Tage nach Fläche: je Mietverhältnis alle Tage (die Abrechnung sagt nichts über die Wohnung), die
  // außerhalb der Abrechnung, die neben einer Einheit außerhalb oder keine.
  const outsideDays = (sheet: Loose): number => {
    const unit = listOf(stock, 'units').find((u) => u.id === tenancyOf(stock, String(sheet.tenancyId))?.unitId)
    return unit === undefined ? 0 : awayDays(stock, c, sheet, bill === undefined || bill.cut === undefined ? undefined : window).filter((day) => usageOn(unit as unknown as Parameters<typeof usageOn>[0], day) === 'ausgenommen').length
  }
  // Verteilt die Abrechnung an Tagen mit einer Einheit außerhalb an niemanden sonst, zählt an ihnen jede Wohnung nach Fläche.
  const besideDays = (sheet: Loose): number => {
    const t = tenancyOf(stock, String(sheet.tenancyId))
    return window.filter((day) => String(t?.start) <= day && (typeof t?.end !== 'string' || day <= t.end) && stockUnits.some((u) => usageOn(u as unknown as Parameters<typeof usageOn>[0], day) === 'ausgenommen')).length
  }
  const livedDays = (sheet: Loose): number => { const t = tenancyOf(stock, String(sheet.tenancyId)); return window.filter((day) => String(t?.start) <= day && (typeof t?.end !== 'string' || day <= t.end)).length }
  const areaRates = (unitName: string): { rate: number; slack: number }[] => units.filter((u) => u.unitName === unitName).flatMap((u) => {
    if (bill.cut === undefined && typeof at(c.now, '.cheapRent.quoteYear') === 'number') return [{ rate: 1 - num(u, 'paidFactor'), slack: 1e-9 }]
    return splits.filter((x) => x.u.unitId === u.unitId).reduce<{ rate: number; slack: number }[]>((list, x) => [...new Set([bill.cut === undefined ? num(x.t, 'days') : livedDays(x.t), outsideDays(x.t), besideDays(x.t), 0])]
      .flatMap((days) => list.map((y) => ({ rate: y.rate + (x.rate * days) / window.length, slack: y.slack + x.slack }))), [{ rate: 0, slack: 0 }])
  })
    const [now, old] = [steps(item), steps(oldItem)]
    if (now === null) return false
    const id = String(item.costItemId)
    const free = partly || bill.cut !== undefined || changed.has(id)
    const cut = num(item, 'gratuitousCents')
    const byDay = bill.cut === undefined ? sheetByDay(stock, c).get(id) : bill
    const own = byDay?.cut == null ? undefined : { cut: byDay.cut, slack: byDay.slack ?? 0 }
    if (own && Math.abs(own.cut - cut) > own.slack) return false
    // Nannte die Kürzung nur Wohnungen, die heute nicht gekürzt werden (Quote ist Untergrenze), entfällt sie zu Recht.
    const gone = old !== null && old.every((m) => !splits.some((x) => [m.tenant, m.carried, m.aside, m.idle, m.side, m.rest].includes(String(x.t.tenantName)) || [m.direct, m.unit, m.agreedUnit, m.placed].includes(String(x.u.unitName))))
    // Ohne Tagesrechnung fehlt der Schritt nur zu Recht, wenn kein verbilligter Mieter einen Teil hat. Im Jahr eines Kaufs sagt das der Anteil des ganzen Jahres
    // nicht, wenn eine Menge zählt: Der Verbrauch kann vor dem Kauf liegen. Eine Gutschrift (Abzug beim Betriebsstrom, CO₂-Erstattung) kürzt Mietfuchs nie,
    // ebenso den Betriebsstrom der Heizung, der auch in der Stromrechnung steckt (#268): Gekürzt wird die Stromrechnung selbst.
    const source = listOf(stock, 'costItems').find((x) => x.id === id)
    const hasPart = ({ t, u, rate }: (typeof splits)[number]): boolean => {
      const unit = stockUnits.find((x) => x.id === u.unitId)
      if (unit && source && takesPartIn(source, String(u.unitId)) && unread(stock, source, unit)) return Math.abs(num(item, 'deductibleCents')) > 100
      // Eine Position, die die Abrechnung nicht verteilt, wird nach Fläche gekürzt (#1441).
      if (settlement !== undefined && !spreadOut(id) && unit && source && num(unit, 'areaM2') > 0 && takesPartIn(source, String(u.unitId))) return Math.abs(num(item, 'deductibleCents')) > 100
      if (Math.abs(billed(String(t.tenancyId), id) * rate) < 1) return false
      if (!partly || !['meter', 'devices', 'amounts', 'direct'].includes(String(source?.key))) return true
      if (source?.key !== 'meter' || !unit || !bill.owned) return false
      const lived = tenancyOf(stock, String(t.tenancyId))
      const days = window.filter((d) => String(lived?.start) <= d && (typeof lived?.end !== 'string' || d <= lived.end) && usageOn(unit as unknown as Parameters<typeof usageOn>[0], d) !== 'eigen')
      return Math.abs((measuredOn(stock, source, unit, days) ?? 0) * rate) > 0.5
    }
    if (source?.operatingPower === 'included') return cut === 0 && now.length === 0
    const claims = !own && law !== null && !(num(item, 'amountCents') < 0 && num(oldItem, 'gratuitousCents') === 0) && splits.some(hasPart)
    if (now.length === 0) return cut === 0 && !claims && (own !== undefined || old === null || gone || free || splits.length === 0 || num(oldItem, 'gratuitousCents') === 0 || law === null)
    // Fehlt einem gekürzten Mietverhältnis die Personenzahl und reicht der Rest nicht für seinen Teil nach Fläche, nimmt es ihn ganz (#1617): Rechnungsbetrag
    // ohne Eigenanteil und ohne die Einheiten außerhalb. Für die übrigen bleibt nichts, ihre Zeile fehlt zu Recht.
    const exhausted = source?.key === 'persons' && !partly && now.length === 1 && now.every((m) => {
      const part = (list: Loose[]): number => sum(list.map((u) => num(u, 'areaM2')))
      const [whole, mine] = [part(stockUnits), stockUnits.filter((u) => u.name === m.unit)]
      const outside = sum(stockUnits.map((u) => (num(u, 'areaM2') * year.filter((d) => usageOn(u as unknown as Parameters<typeof usageOn>[0], d) === 'ausgenommen').length) / year.length))
      const nobody = splits.some((x) => { const t = tenancyOf(stock, String(x.t.tenancyId)); return x.u.unitName === m.unit && t !== undefined && year.every((d) => !(personsOn(t as unknown as Parameters<typeof personsOn>[0], d) > 0)) })
      const amount = num(item, 'amountCents')
      return m.left !== undefined && nobody && flats.size === 1 && whole > 0 && Math.abs((amount * part(mine) * factorOf(m.left)) / 100 / whole - (num(item, 'deductibleCents') + cut - (amount * outside) / whole)) <= 1.5 + Math.abs(amount) * 0.00006
    })
    // Ohne Tagesrechnung: Wer einen Anteil laut Abrechnung hat, steht im Rechenweg.
    if (!own && !partly && !exhausted && splits.some((x) => Math.abs(billed(String(x.t.tenancyId), id) * x.rate) >= 1 && !now.some((m) => m.tenant === x.t.tenantName || [m.direct, m.unit, m.agreedUnit, m.placed].includes(String(x.u.unitName))))) return false
    const rest = num(item, 'deductibleCents') + cut
    const raw = sum(now.map((m) => centsOf(m.result)))
    const clipped = rest >= 0 ? Math.min(Math.max(raw, 0), rest) : Math.max(Math.min(raw, 0), rest)
    if (Math.abs(clipped - cut) > now.length / 2 + 0.5) return false
    const shares = now.flatMap((m) => (m.tenant === undefined && m.carried === undefined && m.aside === undefined && m.idle === undefined && m.side === undefined && m.rest === undefined ? [] : [centsOf(m.shifted ?? m.base)]))
    if (Math.abs(sum(shares)) > Math.abs(num(item, 'amountCents')) + shares.length) return false
    // Geht der Rest des Hauptzählers im Verhältnis der Zähler, trägt auch eine Einheit außerhalb einen Teil davon, die Abrechnung nennt nur ihren
    // Verbrauch: Ihr Betrag ist genau der Rechnungsbetrag mal ihr Verbrauch durch den aller Wohnungszähler.
    const joined = (m: Record<string, string | undefined>): boolean => {
      const t = splits.find((x) => x.t.tenantName === m.aside)
      const unit = t && stockUnits.find((u) => u.id === t.u.unitId)
      if (m.aside === undefined || partly || !source || !unit || restKey(source as unknown as SnapshotCostItem) !== 'meter') return false
      const all = sum(stockUnits.map((u) => measuredOn(stock, source, u, year) ?? 0))
      const out = measuredOn(stock, source, unit, year.filter((d) => usageOn(unit as unknown as Parameters<typeof usageOn>[0], d) === 'ausgenommen')) ?? 0
      return all > 0 && Math.abs(Math.abs(centsOf(m.base)) - (Math.abs(num(item, 'amountCents')) * out) / all) <= 1
    }
    const beside = now.filter((m) => !joined(m)).flatMap((m) => (m.carried === undefined && m.aside === undefined && m.idle === undefined && m.side === undefined && m.rest === undefined ? [] : [Math.abs(centsOf(m.base))]))
    // Beim Vermieter steht nie weniger. Nach Personen schon: Die Abrechnung bucht dort eine Person, die Steuer zählt die des Mieters.
    if (!own && !partly && source?.key !== 'persons' && sum(beside) > kept(id) + beside.length) return false
    return now.every((m) => {
      const [base, result, left] = [centsOf(m.shifted ?? m.base), centsOf(m.result), m.left === undefined ? 1 : factorOf(m.left) / 100]
      const near = (rate: number, slack: number, of = base): boolean => Math.abs(result - of * rate * left) <= 1.5 + Math.abs(of) * (slack + (m.left === undefined ? 0 : 0.00006))
      const name = m.tenant ?? m.carried ?? m.aside ?? m.idle ?? m.side ?? m.rest
      if (name !== undefined) {
        if (!splits.some((x) => x.t.tenantName === name && near(x.rate, x.slack))) return false
        // Der Anteil steht so in der Abrechnung des Jahres; mit einem Teil nach Fläche daneben zählt ein anderer Betrag. Geht auch der nicht umgelegte Rest
        // auf die Mietverhältnisse, rundet der Rechenweg beide Teile für sich, höchstens einen Cent anders.
        return m.tenant === undefined || partly || splits.some((x) => x.t.tenantName === name && Math.abs(billed(String(x.t.tenancyId), id) - centsOf(m.base)) <= (m.rest === undefined && now.some((y) => y.rest !== undefined) ? 1 : 0))
      }
      // Der Teil dieser Wohnung mit ihren Tagen steht schon im Betrag; die Kürzung liegt zwischen denen ihrer Mietverhältnisse.
      if (m.placed !== undefined) {
        const list = splits.filter((x) => x.u.unitName === m.placed)
        const cuts = list.map((x) => base * x.rate)
        const slack = 1.5 + Math.abs(base) * Math.max(0, ...list.map((x) => x.slack))
        return list.length > 0 && Math.abs(base) <= Math.abs(num(item, 'amountCents')) && result >= Math.min(...cuts) - slack && result <= Math.max(...cuts) + slack
      }
      if (Math.abs(base - num(item, 'amountCents')) > 0 && source !== undefined && !partly) return false
      if (m.direct !== undefined) return areaRates(m.direct).some((x) => near(x.rate, x.slack))
      if (m.agreedUnit !== undefined) {
        // Der vereinbarte Anteil dieser Wohnung aus dem Bestand; über 100 % zusammen zählt er nur im Verhältnis.
        const agreed = isRecord(source?.customShares) ? source.customShares : {}
        const all = Math.max(100, sum(Object.values(agreed).map((x) => Math.max(0, Number(x) || 0))))
        return source?.key === 'custom' && stockUnits.some((u) => u.name === m.agreedUnit && Math.abs((num(agreed, String(u.id)) / all) * 100 - factorOf(m.agreed)) < 0.006 && num(agreed, String(u.id)) > 0
          && areaRates(String(m.agreedUnit)).some((x) => near(x.rate, x.slack, (base * num(agreed, String(u.id))) / all)))
      }
      const only = source && ['custom', 'direct'].includes(String(source.key)) ? null : source?.participantUnitIds
      const affected = stockUnits.filter((u) => (Array.isArray(only) ? only.includes(u.id) : true))
      const sizeOf = sizesOf(stock, c, source)
      const area = (list: Loose[]): number => sum(list.map(sizeOf))
      const sizes = affected.filter((u) => u.name === m.unit).map(sizeOf)
      // Beim Vorwegabzug zählt die Fläche nur auf der eigenen Seite; der Betrag dieser Wohnung ist der des unabhängigen Rechners (#1617).
      if (own && isRecord(source?.commercialShare) && affected.some((u) => u.name === m.unit && Math.abs((byDay?.unasked?.get(String(u.id)) ?? NaN) - result) <= own.slack)) return true
      return sizes.some((a) => [affected, affected.filter((u) => !flats.has(u.id)), affected.filter((u) => typeof u.parentUnitId !== 'string')].map(area).some((all) => all > 0 && Math.abs(factorOf(m.all) - all) < 0.006 && areaRates(String(m.unit)).some((x) => near(x.rate, x.slack, (base * a) / all))))
    })
}

// Um wie viel sich der Anteil eines Mieters an den geänderten Positionen geändert hat
const movedOf = (list: readonly Verified[], id: string): number => sum([...new Map(list.flatMap((v) => [...v.changed])).values()].map((x) => {
  const cents = (y: Trace | undefined): number => y?.lines.find((l) => l.recipient === id)?.cents ?? 0
  return cents(x.now) - cents(x.old)
}))

// Die Anlage V im Ganzen, wenn sich Umlagen, Eigenanteil oder Kürzung aus einem der Gründe unten geändert haben: Privat, abziehbar und
// gekürzt ergeben überall denselben Betrag, der private Teil folgt den Cent des Eigenanteils in den Rohwerten, die Quote stimmt nach ihrer
// Definition und trägt die Kürzung, und der Überschuss ändert sich genau um das anders Abziehbare. `most`: um wie viel die Umlagen eines
// Mietverhältnisses anders sein dürfen, zusätzlich zu den Beträgen der geänderten Positionen. Galt für ein Mietverhältnis nur ein Teil
// seiner Zeit als gebucht (#1439), ist der Maßstab der umgerechnete Betrag (`billedPart`).
// Nach dem Verkauf wählte 0.29.0 die Wohnungen nach der Nutzung im Steuerjahr und ließ die zuletzt selbst genutzte weg (#1604). Maßstab ihrer Karte ist das Blatt
// für das letzte Jahr im Besitz, das in seinem Jahr selbst gegen 0.29.0 verglichen ist; sonst das alte Blatt, wie es ist.
function soldCards(stock: CompareStock, c: DifferenceContext): unknown {
  const year = at(c.now, '.cheapRent.quoteYear')
  if (typeof year !== 'number' || !isRecord(c.old) || c.snapshot !== undefined) return c.old
  const last = ofStock(stock, `last|${propertyOf(c)}|${year}`, () => taxReportFor(withReadableDays(structuredClone(stock)).source, propertyOf(c), year, undefined, { carried: false }))
  if (!isRecord(at(last, '.cheapRent'))) return c.old
  const [own, before] = [records(at(c.old, '.cheapRent.units')), records(at(last, '.cheapRent.units'))]
  const units = records(at(c.now, '.cheapRent.units')).flatMap((u) => own.find((x) => x.unitId === u.unitId) ?? before.find((x) => x.unitId === u.unitId) ?? [])
  return { ...c.old, cheapRent: { ...(at(last, '.cheapRent') as Loose), units } }
}
// Kam so eine Karte dazu, mit demselben Gesetzesstand wie auf jenem Blatt?
const cardAdded = (stock: CompareStock, c: DifferenceContext): boolean => typeof at(c.now, '.cheapRent.quoteYear') === 'number'
  && records(at(c.now, '.cheapRent.units')).length > records(at(c.old, '.cheapRent.units')).length
  && JSON.stringify(at(soldCards(stock, c), '.cheapRent.law')) === JSON.stringify(at(c.now, '.cheapRent.law'))
function taxFollows(d: Difference, stock: CompareStock, c: DifferenceContext, list: readonly Verified[], most = 0): boolean {
  const selfOf = (t: Trace | undefined): number => (t?.lines ?? []).filter((l) => l.recipient === 'selfUse').reduce((a, l) => a + l.cents, 0)
  const shift = new Map<string, number>()
  // Eine Heizposition steht in der Abrechnung der Anlage und in der des Hauses: gezählt wird sie einmal.
  for (const v of list) for (const [id, x] of v.changed) if (!shift.has(id) && !onPaper(list, id)) shift.set(id, selfOf(x.now) - selfOf(x.old))
  const items = sum(list.flatMap((v) => [...v.changed.values()].map((x) => Math.abs(x.item.amountCents))))
  // Dazu, was beim Vermieter nur den Grund wechselt (Leerstand wird Eigenanteil, #1424): keine geänderte Verteilung, aber ein anderer privater Teil.
  for (const [id, cents] of privateOf(list, c)?.shift ?? []) if (!shift.has(id)) shift.set(id, cents)
  const booked = new Map(shift)
  for (const [id, cents] of roomPrivate(stock, c)) shift.set(id, cents + (booked.get(id) ?? 0))
  if (!isRecord(c.now) || !percentHolds(c) || !taxSumsHoldWithPrivate(c.old, c.now, shift, undefined, undefined, new Map(), (row) => privateByWindow(stock, c, row)) || !cutsHold(stock, c, new Set(list.flatMap((v) => [...v.changed.keys()])))) return false
  if (isRecord(c.now.cheapRent) && !cheapRentHolds(soldCards(stock, c), c.now, (before, after, t) => { const part = billedPart(stock, c, t.tenancyId); const charged = after - num(t, 'prepaidOutsideCents')
    // Im Jahr ohne Kauf und Verkauf ändern sich die Umlagen genau um den Anteil des Mieters an den geänderten Positionen.
    if (part === null && !ownedPartOfYear(stock, c) && most === 0) return Math.abs(charged - before - movedOf(list, String(t.tenancyId))) <= 0.5
    const want = part === null ? before : before * part
    const exact = most === 0 ? chargesByMonth(stock, c, t.tenancyId, before) : null
    if (exact !== null && Math.abs(charged - exact) <= 2) return true
    return Math.abs(charged - want) <= items + most + Math.max(2, Math.max(Math.abs(after), Math.abs(want)) * SHIFT_LIMIT) }, true, true)) return false
  const numbers = typeof d.old === 'number' && typeof d.now === 'number'
  const delta = numbers ? (d.now as number) - (d.old as number) : 0
  if (c.inner === '.closedSelfUseDiffers') return d.old === paperDiffers(list, c.all.old) && d.now === paperDiffers(list, c.all.now)
  const place = /^(\.expenses\.items\[\d+\])\.(steps|settlementPrivateCents)/.exec(c.inner)
  if (place?.[2] === 'steps') {
    const [before, after] = [at(c.old, place[1] ?? ''), at(c.now, place[1] ?? '')]
    // Ein Satz zur Kürzung nach Fläche steht auch da, wo der Betrag derselbe bleibt; ob er zu Recht steht, prüft `notesHold`.
    const noted = records(at(c.now, '.cheapRent.units')).some((u) => Array.isArray(u.notes) && u.notes.some((note) => (notedItems(String(note), records(at(c.now, '.expenses.items'))) ?? []).flat().includes(Number(/\d+/.exec(place[1] ?? '')?.[0]))))
    // Der Rechenweg nennt den Zeitraum der Abrechnung, wenn er nicht das Steuerjahr ist (#1604).
    const other = isRecord(after) && otherBills(stock, c).has(String(after.costItemId))
    return noted || other || (isRecord(after) && isRecord(before) && onlyHinted(before, after)) || privateWindowCase(stock, c) !== null || num(before, 'gratuitousCents') !== num(after, 'gratuitousCents') || num(before, 'privateCents') !== num(after, 'privateCents')
  }
  if (place && privateWindowCase(stock, c)) { const after = at(c.now, place[1] ?? ''); return d.now === null || (isRecord(after) && d.now === settledPrivate(c, String(after.costItemId))) }
  if (place) { const after = at(c.now, place[1] ?? ''); return numbers && isRecord(after) && delta === (booked.get(String(after.costItemId)) ?? 0) }
  if (c.inner === '.selfUsedShareCents') return shareHolds(stock, c)
  if (!/\.surplus\w+Cents$/.test(c.inner)) return true
  return numbers && delta === num(at(c.old, '.expenses'), 'deductibleCents') - num(at(c.now, '.expenses'), 'deductibleCents')
}
const TAX_PATH = '^steuer/[^/]+/\\d{4}\\.(cheapRent\\.units\\[\\d+\\]\\.(gratuitousCents|paidFactor|tenancies\\[\\d+\\]\\.(chargesCents|entgeltCents|quotePercent|verdict|unbilled|prepaidOutsideCents|directWithPrepaidCents))|expenses\\.((items|groups)\\[\\d+\\]\\.(categories\\[\\d+\\]\\.)?)?(deductibleCents|gratuitousCents|privateCents)|expenses\\.items\\[\\d+\\]\\.(steps(\\.length|\\[\\d+\\](\\.(label|term|value))?)|deductiblePercent|settlementPrivateCents)|selfUsedShareCents|closedSelfUseDiffers|surplus(Paid|Received|Soll)Cents)$'

// ---------- Was aus einer geänderten Verteilung folgt: Probelauf, Rechnung und Anlage V (#1362, #1367, #1368) ----------

const FOLLOW_UP_PATH = String.raw`^probelauf/[^/]+/(anlage:[^/]+/)?[^/.]+\.(claimsCents|tenants\[\d+\]\.balanceCents)$|^rechnung/[^/]+/(anlage:[^/]+/)?[^/.]+/[^/.]+\.(charge\..+|lines(\.length|\[\d+\](\.(costItemId|label|grossCents|vatInCents|netCents))?))$|${TAX_PATH}`
// Jede Abrechnung, an der die Ausgabe hängt, ist vom unabhängigen Rechner bestätigt, jede geänderte Position liegt in einer
// der Lagen von `ISSUE_ITEMS`, und `issue` ist die erste davon (sonst deckt der Eintrag jener Lage).
//   - Probelauf: Salden und Forderungen sind auf beiden Seiten **genau** die der Abrechnung desselben Zeitraums, und deren
//     Zeilen und Summen halten `distributionChange`.
//   - Rechnung mit Umsatzsteuer: ihre Beträge sind auf beiden Seiten die der Abrechnung (`charge`), ihre Zeilen die Zeilen
//     dieses Mieters mit einem Betrag, und zusammen ergeben sie die Kosten.
//   - Anlage V: `taxFollows`.
function followsDistribution(issue: number, d: Difference, stock: CompareStock, c: DifferenceContext, limit: (v: Verified) => boolean = () => true): boolean {
  const key = c.at.slice(c.at.indexOf('/') + 1)
  if (/^(probelauf|rechnung)\//.test(c.at)) {
    const tenant = c.at.startsWith('rechnung/') ? key.slice(key.lastIndexOf('/') + 1) : null
    const of = tenant === null ? key : key.slice(0, key.lastIndexOf('/'))
    const settlement = { at: `abrechnung/${of}`, inner: '.landlord.totalCents', old: c.all.old[`abrechnung/${of}`], now: c.all.now[`abrechnung/${of}`] }
    if (!distributionChange(issue, stock, { ...c, ...settlement }, limit)) return false
    const sides = [[c.old, settlement.old], [c.now, settlement.now]] as const
    if (tenant !== null) {
      return sides.every(([invoice, full]) => {
        const st = records(at(full, '.statements')).find((x) => x.tenancyId === tenant)
        const [rows, lines] = [records(st?.rows).filter((r) => num(r, 'shareCents') !== 0), records(at(invoice, '.lines'))]
        return st !== undefined && isRecord(st.charge) && JSON.stringify(st.charge) === JSON.stringify(at(invoice, '.charge')) && rows.length === lines.length
          && rows.every((r, i) => r.costItemId === lines[i]?.costItemId && num(r, 'shareCents') === num(lines[i], 'grossCents') && num(lines[i], 'grossCents') - num(lines[i], 'vatInCents') === num(lines[i], 'netCents'))
          && sum(lines.map((l) => num(l, 'grossCents'))) === num(st.charge, 'costsCents')
      })
    }
    return dryRunHolds(c)
  }
  const list = verifiedSettlements(stock, c)
  if (list === null || list.some((v) => !limit(v))) return false
  const issues = list.flatMap((v) => [...v.changed.values()].map((x) => issuesOf(x, v)))
  return issues.length > 0 && sumIssue(issues.flat()) === issue && taxFollows(d, stock, c, list) && notesHold(stock, c) && (!hasUnbilled(c.now) || unbilledHolds(stock, c))
}


// Die Sätze zur Kürzung nach Fläche und Tagen (#1441, #1442) stehen nur an Positionen, die es betrifft: Jeder nennt eine Position des Blatts,
// die heute gekürzt ist und denselben Satz im Rechenweg trägt. Hat die Abrechnung sie nicht verteilt oder misst der Schlüssel in der Besitzzeit
// nichts, war sie in 0.29.0 für diese Wohnung ungekürzt. Einen Teil nach Fläche neben den Anteilen laut Abrechnung gibt es nur für eine Wohnung,
// deren Mietverhältnis die Abrechnung nicht oder nicht ganz bucht; „ein anderer Betrag als der Anteil laut Abrechnung“ nur an einer Position, deren
// Rechenweg beide Beträge nennt. `true` auch ohne Sätze.
// Nur ein Satz kam dazu, kein Betrag und kein Schritt änderte sich: dass ein Teil mangels Quote ungekürzt bleibt (#1604) oder dass im Jahr der Kosten eine andere Quote galt, oder dass die Quote ein Mittel des Jahres ist. Ob er stimmt,
// prüft `notesHold`.
function onlyHinted(before: Loose | undefined, after: Loose): boolean {
  const hint = (x: Loose): boolean => x.label === 'Hinweis' && (OPEN_QUOTE.test(String(x.value)) || OTHER_QUOTE.test(String(x.value)) || String(x.value).startsWith('Die Miete oder die ortsübliche Miete hat sich im Jahr geändert ('))
  const bare = (x: Loose | undefined): string => JSON.stringify(records(x?.steps).filter((y) => !hint(y)))
  return before !== undefined && records(after.steps).some(hint) && bare(before) === bare(after) && ['deductibleCents', 'gratuitousCents', 'privateCents'].every((f) => num(before, f) === num(after, f))
}
const OPEN_QUOTE = /^Für (.*) steht in der Anlage V (\d{4}) keine Quote fest, /
// Dasselbe Mietverhältnis hatte im Jahr der Kosten eine andere Quote (#1604): nennt Position, Quoten, anderen und gebuchten Betrag.
const OTHER_QUOTE = /^„(.*)“: Diese Kosten entfallen ganz oder teilweise auf ein anderes Jahr, und dort galt eine andere Quote: (.*)\. Mietfuchs rechnet mit der Quote aus (\d{4}), .* wären (\S+) € statt (\S+) € unentgeltlich\. /
// Auf der Karte ein Satz je Wohnung mit den Summen aller betroffenen Positionen, ab 10 € Unterschied.
const OTHER_QUOTE_CARD = /^(„.*“): Diese Kosten entfallen ganz oder teilweise auf ein anderes Jahr, und dort galt eine andere Quote: (.*)\. Mietfuchs rechnet mit der Quote aus (\d{4}), .* wären für diese Wohnung (\S+) € statt (\S+) € unentgeltlich\. /
function otherCardsHold(stock: CompareStock, c: DifferenceContext): boolean {
  const bills = [...otherBills(stock, c)].map(([id, b]) => ({ ...b, row: records(at(c.now, '.expenses.items')).find((x) => x.costItemId === id) }))
  return records(at(c.now, '.cheapRent.units')).every((u) => {
    const hints = (Array.isArray(u.notes) ? u.notes : []).flatMap((x) => { const m = OTHER_QUOTE_CARD.exec(String(x)); return m ? [m] : [] })
    const mine = bills.filter((b) => b.stays.some((x) => x.unitId === u.unitId))
    // Nur Positionen, an denen der Rechenweg den Hinweis trägt; ihn prüft `otherQuotesHold`.
    const named = mine.filter((b) => records(b.row?.steps).some((x) => x.label === 'Hinweis' && OTHER_QUOTE.test(String(x.value))))
    const known = named.every((b) => (b.flats.get(u.unitId) ?? []).length > 0)
    const slack = 2 * named.length + sum(named.map((b) => 2 * b.slack + Math.abs(num(b.row, 'amountCents')) * 0.0002))
    // Je Position gibt es bis zu zwei Lesarten; die Summe liegt zwischen der kleinsten und der größten.
    const span = (pick: (x: { booked: number; other: number }) => number): [number, number] => [sum(named.map((b) => Math.min(...(b.flats.get(u.unitId) ?? []).map(pick)))) - slack, sum(named.map((b) => Math.max(...(b.flats.get(u.unitId) ?? []).map(pick)))) + slack]
    const inside = (x: number, [low, high]: [number, number]): boolean => !known || (low <= x && x <= high)
    const [hint] = hints
    if (hint === undefined) return named.length === 0 || !known || (([low, high]) => low < 1000 && high > -1000)(span((x) => x.other - x.booked))
    const [, items, quotes, , otherText, bookedText] = hint
    const [other, booked] = [centsOf(otherText), centsOf(bookedText)]
    return hints.length === 1 && Math.abs(other - booked) >= 1000 && inside(other, span((x) => x.other)) && inside(booked, span((x) => x.booked)) && inside(other - booked, span((x) => x.other - x.booked))
      && String(items).split('“, „').map((x) => x.replace(/^„|“$/g, '')).every((x) => named.some((b) => b.row?.description === x))
      && String(quotes).split('; ').every((x) => mine.some((b) => b.stays.some((y) => y.unitId === u.unitId && y.text === x)))
      && String(hint.input).includes('womöglich zu viel ab') === other > booked
  })
}
// Der Hinweis steht genau an den Positionen, deren Kürzung mit der anderen Quote anders wäre, und nennt nachgerechnete Beträge und die Quoten der Blätter.
function otherQuotesHold(stock: CompareStock, c: DifferenceContext): boolean {
  const bills = otherBills(stock, c)
  return records(at(c.now, '.expenses.items')).every((item) => {
    const hints = records(item.steps).flatMap((x) => { const m = x.label === 'Hinweis' ? OTHER_QUOTE.exec(String(x.value)) : null; return m ? [m] : [] })
    const bill = bills.get(String(item.costItemId))
    const cut = num(item, 'gratuitousCents')
    const slack = 2 * (bill?.slack ?? 0) + Math.abs(num(item, 'amountCents')) * 0.0002
    const [hint] = hints
    if (hint === undefined) return bill === undefined || bill.others.length === 0 || bill.others.some((x) => Math.abs(x - cut) <= slack)
    const [, name, quotes, , other, booked] = hint
    return hints.length === 1 && bill !== undefined && name === item.description && centsOf(booked) === cut && centsOf(other) !== cut && String(hint.input).includes('womöglich zu viel ab') === centsOf(other) > cut
      && String(quotes).split('; ').every((x) => bill.stays.some((y) => y.text === x))
      && (bill.others.length === 0 || bill.others.some((x) => Math.abs(x - centsOf(other)) <= slack))
  })
}
function notesHold(stock: CompareStock, c: DifferenceContext): boolean {
  if (!earlierHolds(stock, c) || !otherQuotesHold(stock, c) || !otherCardsHold(stock, c)) return false
  const onCards = new Set(records(at(c.now, '.cheapRent.units')).flatMap((u) => (Array.isArray(u.notes) ? u.notes.map(String) : [])))
  const inSteps = new Set(records(at(c.now, '.expenses.items')).flatMap((x) => records(x.steps)).filter((x) => x.label === 'Hinweis').map((x) => String(x.value)).filter((x) => OPEN_QUOTE.test(x)))
  if ([...inSteps].some((x) => !onCards.has(x)) || [...onCards].some((x) => OPEN_QUOTE.test(x) && !inSteps.has(x))) return false
  const [before, after] = [records(at(c.old, '.expenses.items')), records(at(c.now, '.expenses.items'))]
  // Die Mietverhältnisse der Karte, dazu die, die nur im Zeitraum einer Abrechnung bestanden (#1604), und deren Tage
  const bills = [...otherBills(stock, c).values()]
  const heldBy = (u: Loose): Loose[] => [...new Map([...records(u.tenancies), ...bills.flatMap((b) => b.splits.filter((x) => x.u.unitId === u.unitId).map((x) => x.t))].map((t) => [t.tenancyId, t])).values()]
  const away = (t: Loose): boolean => awayDays(stock, c, t).length > 0 || bills.some((b) => awayDays(stock, c, t, b.days).length > 0)
  return records(at(c.now, '.cheapRent.units')).every((u) => u.notes === undefined || (Array.isArray(u.notes) && u.notes.length > 0 && u.notes.every((note) => {
    // Der Satz zur Quote als Mittel des Jahres steht nur, wo sich Miete oder ortsübliche Miete in diesem Jahr ändern.
    if (String(note).startsWith('Die Miete oder die ortsübliche Miete hat sich im Jahr geändert (')) {
      const changes = (list: unknown): boolean => records(list).some((x) => String(x.from) > `${yearOf(c)}-01` && String(x.from) <= `${yearOf(c)}-12`)
      return changes(listOf(stock, 'units').find((x) => x.id === u.unitId)?.localRents) || records(u.tenancies).some((t) => changes(tenancyOf(stock, String(t.tenancyId))?.baseRents))
    }
    // Steht für ein solches Mietverhältnis auch dort keine Quote fest, sagt es die Karte.
    const open = OPEN_QUOTE.exec(String(note))
    if (open) return Number(open[2]) !== Number(yearOf(c)) && otherBills(stock, c).size > 0 && listOf(stock, 'tenancies').some((t) => t.unitId === u.unitId && t.tenantName === open[1] && !records(u.tenancies).some((x) => x.tenancyId === t.id))
    if (OTHER_QUOTE_CARD.test(String(note))) return true // geprüft in `otherCardsHold`
    const named = notedItems(String(note), after)
    return named !== null && named.every((same) => same.some((i) => {
      const [old, now] = [before[i], after[i]]
      if (!old || !now || num(now, 'gratuitousCents') === 0) return false
      const text = String(note)
      if (text.includes('den Rest nach den Anteilen laut Abrechnung')) return true
      // Ein Mietverhältnis dieser Wohnung, das nur im Zeitraum der Abrechnung bestand, mit der Quote eines anderen Jahres (#1604)
      if (text.includes('ein Teil gehört zu einem früheren oder späteren Mietverhältnis')) return (otherBills(stock, c).get(String(now.costItemId))?.splits ?? []).some((x) => x.u.unitId === u.unitId && !records(u.tenancies).some((t) => t.tenancyId === x.t.tenancyId))
      if (text.includes('Betriebskostenabrechnung für die Zeit nach dem Verkauf')) return otherBills(stock, c).get(String(now.costItemId))?.later === true
      if (text.includes('nach dem vereinbarten Anteil und nach Tagen')) return records(now.steps).some((step) => / vereinbarter Anteil \(/.test(String(step.value)))
      if (text.includes('ein anderer Betrag als der Anteil laut Abrechnung')) return records(now.steps).some((step) => / statt .* Anteil .* laut Abrechnung/.test(String(step.value)))
      // Den Anteil führt die Abrechnung beim Vermieter: Pauschale, Inklusivmiete, nicht vereinbart oder selbst erledigt (#1458).
      if (text.includes('trägt der Mieter diese Kosten nicht nach der Abrechnung')) return heldBy(u).some((t) => keptByLandlord(stock, now.costItemId, t.tenancyId))
      if (text.includes('misst der Schlüssel für keine beteiligte Einheit')) return records(now.steps).some((step) => String(step.value).includes('der Schlüssel für niemanden etwas misst'))
      if (text.includes('keiner Wohnung zugeordnet')) return records(now.steps).some((step) => String(step.value).includes(' am nicht umgelegten Rest, '))
      if (text.includes('überschneiden sich')) return listOf(stock, 'units').some((x) => x.propertyId === propertyOf(c) && heldTwice(stock, String(x.id), eachDay(`${yearOf(c)}-01-01`, `${yearOf(c)}-12-31`)))
      // Misst der Schlüssel in der Besitzzeit nichts, ersetzt die Fläche den Anteil der Abrechnung; der Betrag kann derselbe sein.
      if (text.includes('Für Ihre Besitzzeit gibt es nichts') && Math.abs(num(now, 'gratuitousCents')) <= Math.abs(num(old, 'gratuitousCents'))) return nothingMeasured(stock, c, String(now.costItemId))
      // Ein kleinerer Betrag als in 0.29.0 folgt aus einer anderen Quote oder Fläche; der Satz stimmt, wenn die Position ganz beim Vermieter steht.
      if (text.includes('hat diese Kosten nicht verteilt') && landlordRowsOf(otherBills(stock, c).get(String(now.costItemId))?.settlement ?? c.all.now[`abrechnung/${propertyOf(c)}/${yearOf(c)}-01`]).some((r) => r.costItemId === now.costItemId && partCents(r, 'noBasis') === num(now, 'amountCents'))) return true
      return text.includes('fehlt eine Angabe') || Math.abs(num(now, 'gratuitousCents')) > Math.abs(num(old, 'gratuitousCents'))
    })) && (!/den Rest nach den Anteilen laut Abrechnung|nach dem vereinbarten Anteil und nach Tagen/.test(String(note)) || heldBy(u).some((t) => away(t)
      || ['costModel', 'heatingModel'].some((f) => (tenancyOf(stock, String(t.tenancyId))?.[f] ?? 'settlement') !== 'settlement') || named.flat().some((i) => notAgreed(stock, after[i]?.costItemId, t.tenancyId)))
      // Verteilt die Abrechnung an Tagen mit einer Einheit außerhalb an niemanden sonst, steht die Wohnung in dieser Zeit mit ihrer Fläche im Rechenweg.
      || named.flat().some((i) => records(after[i]?.steps).some((step) => String(step.value).includes(` m² (${String(u.unitName)})`))))
  })))
}
// Was die Karte für Mietverhältnisse eines anderen Jahres nennt (#1604): Jahr und Quote sind die vom Blatt jenes Jahres, der Betrag die Summe ihrer Teile an den
// Positionen, nie mehr, wo die Kürzung am abziehbaren Teil endet, und jedes mit einem Teil ist genannt.
function earlierHolds(stock: CompareStock, c: DifferenceContext): boolean {
  const bills = [...otherBills(stock, c)].map(([id, b]) => ({ ...b, row: records(at(c.now, '.expenses.items')).find((x) => x.costItemId === id) }))
  return records(at(c.now, '.cheapRent.units')).every((u) => {
    const named = records(u.earlier)
    const known = bills.filter((b) => b.per !== null)
    const partsOf = (id: string): number => sum(known.map((b) => b.per?.get(id)?.cents ?? 0))
    const slack = 2 + sum(bills.map((b) => b.slack))
    const exact = known.length === bills.length && bills.every((b) => b.row !== undefined && num(b.row, 'gratuitousCents') !== 0 && num(b.row, 'deductibleCents') !== 0)
    const due = new Set(bills.flatMap((b) => [...(b.per ?? [])].filter(([id]) => tenancyOf(stock, id)?.unitId === u.unitId).map(([id]) => id)))
    return (u.earlier === undefined || named.length > 0) && (!exact || [...due].every((id) => Math.abs(partsOf(id)) <= slack || named.some((x) => x.tenancyId === id)))
      && named.every((x) => {
        const [id, t] = [String(x.tenancyId), tenancyOf(stock, String(x.tenancyId))]
        const quote = bills.flatMap((b) => b.splits.filter((y) => y.t.tenancyId === id && b.per?.get(id)?.year === x.year))[0]
        const positive = bills.every((b) => num(b.row, 'amountCents') >= 0)
        return t !== undefined && t.unitId === u.unitId && t.tenantName === x.tenantName && !records(u.tenancies).some((y) => y.tenancyId === id)
          && (known.length < bills.length || (quote !== undefined && x.quotePercent === quote.t.quotePercent))
          && (!exact ? !positive || known.length < bills.length || num(x, 'gratuitousCents') <= partsOf(id) + slack : Math.abs(num(x, 'gratuitousCents') - partsOf(id)) <= slack)
      })
  })
}
// Messen alle Zähler dieser Position in der Besitzzeit nichts, im ganzen Jahr aber etwas?
function nothingMeasured(stock: CompareStock, c: DifferenceContext, id: string): boolean {
  const item = listOf(stock, 'costItems').find((x) => x.id === id)
  const owned = at(c.now, '.cheapRent.owned')
  if (item?.key !== 'meter' || !isRecord(owned)) return false
  const flows = listOf(stock, 'meters').filter((m) => m.propertyId === item.propertyId && m.type === item.meterType)
    .map((m) => consumptionByDay(listOf(stock, 'readings').filter((x) => x.meterId === m.id) as unknown as Parameters<typeof consumptionByDay>[0]))
  const within = (from: string, to: string): number => sum(flows.flatMap((f) => [...f].filter(([day]) => from <= day && day <= to).map(([, x]) => Math.abs(x))))
  return within(String(owned.from), String(owned.to)) === 0 && within(`${yearOf(c)}-01-01`, `${yearOf(c)}-12-31`) > 0
}
// Ist die Position mit diesem Mieter nicht vereinbart, oder erledigt er die Arbeit selbst (#1458)?
function notAgreed(stock: CompareStock, costItemId: unknown, tenancyId: unknown): boolean {
  const item = listOf(stock, 'costItems').find((x) => x.id === costItemId)
  return (Array.isArray(item?.notAgreedTenancyIds) && item.notAgreedTenancyIds.includes(tenancyId))
    || (item?.doneByCaretaker === true && records(tenancyOf(stock, tenancyId)?.caretakerTasks).some((t) => t.task === item.category))
}
// Führt die Abrechnung den Anteil dieses Mieters beim Vermieter: Pauschale, Inklusivmiete, nicht vereinbart oder selbst erledigt?
const keptByLandlord = (stock: CompareStock, costItemId: unknown, tenancyId: unknown): boolean => notAgreed(stock, costItemId, tenancyId)
  || ['costModel', 'heatingModel'].some((f) => (tenancyOf(stock, String(tenancyId))?.[f] ?? 'settlement') !== 'settlement')
// Der private Anteil am Blatt ist genau der Eigenanteil der Abrechnung des Jahres oder die Summe der Positionen „laut Abrechnung“, und der
// abziehbare Teil jeder Position genau das, was ihr Rechenweg nennt: der Betrag ohne den privaten Teil, in Prozent des Betrags.
// Die Summe der Positionen gilt nur, wo eine Position ein Zahlungsdatum hat oder in einem anderen Jahr steht oder das Jahr keine eigene Abrechnung hat.
function shareHolds(stock: CompareStock, c: DifferenceContext): boolean {
  // Ist das Jahr abgeschlossen, gilt der Eigenanteil des Papiers.
  const paper = listOf(stock, 'closedSettlements').find((x) => x.propertyId === propertyOf(c) && x.period === `${yearOf(c)}-01`)
  const own = paper?.selfUsedShareCents ?? at(c.all.now[`abrechnung/${propertyOf(c)}/${yearOf(c)}-01`], '.selfUsedShareCents')
  const shown = new Set(records(at(c.now, '.expenses.items')).map((x) => x.costItemId))
  // Nur eine Abrechnung über genau das Kalenderjahr nennt den Eigenanteil des Blatts; neben einem Rumpf gilt die Summe der Positionen.
  const period = at(c.all.now[`abrechnung/${propertyOf(c)}/${yearOf(c)}-01`], '.period')
  const whole = !isRecord(period) || (String(period.from).endsWith('-01-01') && String(period.to).endsWith('-12-31'))
  // Steht eine Position aus einem anderen Zeitraum (Heizperiode, Zuordnung zum Jahr) auf dem Blatt oder eine dieses Jahres nicht, gilt die Summe.
  const other = (x: Loose): boolean => x.propertyId === propertyOf(c) && (x.paidOn != null || (x.period === `${yearOf(c)}-01`) !== shown.has(x.id))
  if (whole && typeof own === 'number' && !listOf(stock, 'costItems').some(other)) return at(c.now, '.selfUsedShareCents') === own
  const settled = records(at(c.now, '.expenses.items')).filter((x) => x.allocation === 'settlement' && !String(x.costItemId).startsWith('operating-power-balance'))
  return [...(whole ? [own] : []), sum(settled.map((x) => num(x, 'privateCents')))].includes(at(c.now, '.selfUsedShareCents'))
}
const percentHolds = (c: DifferenceContext): boolean => records(at(c.now, '.expenses.items')).every((x) => x.deductiblePercent === null || x.spread !== undefined || x.spreadFrom !== undefined
  || Math.abs(num(x, 'deductiblePercent') - (1 - num(x, 'privateCents') / num(x, 'amountCents')) * 100) <= 0.0101)
// Die Positionen, die ein Satz der Karte aufzählt („Hecke“, „Rasen“: …), je Bezeichnung alle mit demselben Satz im Rechenweg; `null`, wenn eine fehlt.
function notedItems(note: string, items: readonly Loose[]): number[][] | null {
  const own = items.flatMap((x, i) => records(x.steps).flatMap((step) => { const [head, value] = [`„${String(x.description)}“`, String(step.value)]
    return step.label === 'Hinweis' && value.startsWith(`${head}: `) && note.endsWith(value.slice(head.length)) ? [{ i, head, tail: value.slice(head.length) }] : [] }))
  const found = new Map<string, number[]>()
  for (let left = note; ;) {
    const x = own.find((y) => !found.has(y.head) && (left === y.head + y.tail || left.startsWith(`${y.head}, „`)))
    if (x === undefined) return null
    found.set(x.head, own.filter((y) => y.head === x.head).map((y) => y.i))
    if (left === x.head + x.tail) return [...found.values()]
    left = left.slice(x.head.length + 2)
  }
}
// Ein Satz an der Karte, oder im Rechenweg ein Teil nach Fläche, der nicht ganz in den abziehbaren Betrag passt (#1442), oder gemessener
// Verbrauch außerhalb der Abrechnung (#1454)
const hasNotes = (sheet: unknown): boolean => records(at(sheet, '.cheapRent.units')).some((u) => u.notes !== undefined)
  || records(at(sheet, '.expenses.items')).some((i) => records(i.steps).some((step) => /nur dieser Teil ist übrig|gemessener Verbrauch in der übrigen Zeit/.test(String(step.value))))

// Die Personentage eines Mietverhältnisses im Zeitraum, Tag für Tag gezählt.
const personDaysBetween = (t: Loose, from: string, to: string): number =>
  sum(eachDay(from, to).filter((day) => day >= String(t.start) && (typeof t.end !== 'string' || t.end === '' || day <= t.end)).map((day) => personsOn(t as unknown as Snapshot['tenancies'][number], day)))
function personDaysOf(snapshot: Snapshot, tenancyId: unknown): number | null {
  const t = snapshot.tenancies.find((x) => x.id === tenancyId)
  if (!t) return null
  return sum(eachDay(snapshot.period.from, snapshot.period.to).filter((day) => day >= t.start && (t.end === null || day <= t.end)).map((day) => personsOn(t, day)))
}

// Die Einträge zu Hinweisen greifen an mitgeschriebenen Aufrufen der Tests (server/test/fixtures/kern/aufrufe.jsonl.gz),
// nicht an einem erzeugten Bestand; `exampleCall` sagt es, und kernel-compare-aufrufe.test.ts verlangt, dass jeder dort
// etwas deckt.
const EMPTY_NOTICE_STOCK: CompareStock = { units: [], tenancies: [], costItems: [], meters: [], readings: [], payments: [], closedSettlements: [] }

const sameAsReference = new WeakMap<object, { reference: object; same: boolean }>()
// Liest der Kern an einem Zähler mehrere Wechsel eines Tages in anderer Reihenfolge, als sie gespeichert sind (#1361)? Das tut
// er nur, wo die gespeicherte Reihenfolge einen Rücksprung ergibt und genau ein anderes Ergebnis ohne Rücksprung bleibt
// (shared/readingOrder.ts). Ein Tag mit zwei Wechseln allein genügt nicht: Richtig eingetragen deckt der Eintrag nichts.
function swapsOutOfOrder(stock: CompareStock): boolean {
  const byMeter = new Map<string, { date: string; value: number; replacement?: boolean; oldEndValue?: number | null }[]>()
  for (const r of stock.readings) byMeter.set(r.meterId, [...(byMeter.get(r.meterId) ?? []), r])
  return [...byMeter.values()].some((own) => {
    const stored = own.slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    return orderReadings(own).some((r, i) => r !== stored[i])
  })
}

// ---------- Hauptzähler mit überschneidenden Mietverhältnissen (#1408) ----------

// Das Objekt hat einen Hauptzähler (Zähler ohne Wohnung und ohne Anlage) und eine Position nach Verbrauch, und im Zeitraum der
// Ausgabe zählen die bewohnten Tage einer Wohnung anders als in 0.29.0. Zwei Lagen, je mit ihrer Richtung:
//   - `overlap`: Zwei Mietverhältnisse einer Wohnung überschneiden sich im Zeitraum. 0.29.0 zählte die gemeinsamen Tage doppelt
//     und sah eine Lücke, die es nicht gibt: Der Hinweis entfällt, der Rest wird Eigenanteil.
//   - `change`: Eine Wohnung mit Mietverhältnis wechselt im Lauf des Zeitraums ihre Nutzung, gleich in welche Richtung (nach
//     außerhalb der Abrechnungseinheit, von dort herein, zeitweise selbstgenutzt). 0.29.0 zählte dort nur die Kostentage der
//     Mietverhältnisse; wohnt ein Mieter länger dort, sind es jetzt mehr Tage: Der Hinweis kommt dazu, der Eigenanteil sinkt.
//     Ein Wechsel am ersten Tag des Zeitraums ist keiner (die Nutzung ist dann den ganzen Zeitraum dieselbe).
// **Gemessen am Zeitraum des verglichenen Falls**, nicht am Kalenderjahr seines Schlüssels: Bei Mai bis April liegt der Februar
// des Folgejahres darin. Für die Anlage V zählen alle Zeiträume, die das Steuerjahr berühren (aus ihnen kommen ihre Teile).
// Fremd ist der Eintrag an jedem Bestand ohne eine dieser Lagen, und in einer Lage an allem, was in die andere Richtung geht.
type OccupiedCase = { overlap: boolean, change: boolean, own?: boolean }
// Die Zeiträume, aus denen eine Ausgabe entsteht: der des Falls, für die Anlage V alle, die das Steuerjahr berühren.
function periodsOfOutput(stock: CompareStock, c: DifferenceContext): { from: string, to: string }[] {
  const rules = rulesOf((stock.properties ?? []).find((p) => p.id === propertyOf(c)))
  const text = yearOf(c).replace(/\.json$/, '')
  if (c.at.startsWith('steuer/')) return /^\d{4}$/.test(text) ? periodsBetween(rules, `${text}-01-01`, `${text}-12-31`) : []
  const parsed = parsePeriodKey(text)
  const period = parsed === null ? null : periodOfKey(rules, parsed)
  return period ? [period] : []
}
function occupiedDaysCase(stock: CompareStock, c: DifferenceContext): OccupiedCase | null {
  if (!listOf(stock, 'meters').some((m) => (m.unitId ?? null) === null && (m.heatingPlantId ?? null) === null)) return null
  if (!listOf(stock, 'costItems').some((x) => x.key === 'meter')) return null
  const periods = periodsOfOutput(stock, c)
  const open = '9999-12-31'
  const endOf = (t: Record<string, unknown>): string => (t.end === null || t.end === undefined || t.end === '' ? open : String(t.end))
  const found = { overlap: false, change: false }
  for (const { from, to } of periods) {
    const inPeriod = listOf(stock, 'tenancies').filter((t) => String(t.start) <= to && endOf(t) >= from)
    // Die gemeinsamen Tage selbst liegen im Zeitraum.
    if (inPeriod.some((a) => inPeriod.some((b) => a !== b && a.unitId === b.unitId
      && (String(a.start) > String(b.start) ? String(a.start) : String(b.start)) <= (endOf(a) < endOf(b) ? endOf(a) : endOf(b))
      && (String(a.start) > String(b.start) ? String(a.start) : String(b.start)) <= to && (endOf(a) < endOf(b) ? endOf(a) : endOf(b)) >= from))) found.overlap = true
    if (listOf(stock, 'units').some((u) => records(u.usageChanges).some((x) => String(x.from) > from && String(x.from) <= to) && inPeriod.some((t) => t.unitId === u.id))) found.change = true
  }
  return found.overlap || found.change ? found : null
}
// Die Richtung einer Abweichung des Eigenanteils (oder des privaten Teils): gesunken gehört zum Nutzungswechsel, gestiegen zur
// Überschneidung. Gleich geblieben ist keine Richtung.
const directionFits = (lage: OccupiedCase, delta: number): boolean => (delta < 0 ? lage.change : delta > 0 ? lage.overlap : true)

// Die Bedingung der Einträge zum Rest des Hauptzählers (#1408, #1429); was sie verlangt, steht bei #1408.
function meterRestChange(lage: OccupiedCase | null, d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  if (lage === null) return false
  const numbers = typeof d.old === 'number' && typeof d.now === 'number'
  const delta = numbers ? (d.now as number) - (d.old as number) : 0
  const cent = numbers && Math.abs((d.now as number) - (d.old as number)) <= 1
  const meterItem = (id: unknown): boolean => (stock.costItems as { id: string; key?: string }[]).some((x) => x.id === id && x.key === 'meter')
  // Ist die einzige Wohnung ohne Zähler jetzt als selbst genutzt erkannt, entfällt der Satz, der Rest sei kein Eigenanteil (#1429).
  if (c.inner.includes('.notices{-meter.unit-without-meter@')) return d.now === undefined && lage.own === true
  if (c.inner.includes('.notices{')) {
    // Der Hinweis hängt an der ersten Wohnung seiner Liste: Kommt eine davor dazu oder fällt sie weg, erscheint er als
    // „entfallen“ und „neu“ zugleich. Das ist derselbe Hinweis mit längerer oder kürzerer Liste.
    const has = (side: unknown): boolean => records(isRecord(side) ? side.notices : []).some((n) => n.code === 'meter.unit-partial')
    // Dazu kommt er nur, wo der unabhängige Rechner an der genannten Einheit eine Lücke findet.
    const unit = /\{\+meter\.unit-partial@unit:([^}#]+)/.exec(c.inner)?.[1]
    const v = unit === undefined ? null : verifiedAt(stock, c)
    if (v?.right && !v.snapshot.costItems.some((x) => x.key === 'meter' && gapsOf(v, x)?.has(unit ?? ''))) return false
    return c.inner.includes('.notices{-') ? d.now === undefined && (lage.overlap || has(c.now)) : d.old === undefined && (lage.change || has(c.old))
  }
  if (c.at.startsWith('steuer/')) {
    // Laut Abrechnung geteilt ist der private Teil ihr Eigenanteil, nicht nur die Richtung stimmt.
    if (!ownedPartOfYear(stock, c) && records(at(c.now, '.expenses.items')).some((row) => row.allocation === 'settlement' && meterItem(row.costItemId) && Math.abs(num(row, 'privateCents') - settledPrivate(c, String(row.costItemId))) > 1)) return false
    if (c.inner === '.selfUsedShareCents') return numbers && directionFits(lage, delta)
    // Mehr Überschuss heißt weniger abziehbar, also mehr privat.
    if (/\.surplus\w+Cents$/.test(c.inner)) return numbers && delta === num(at(c.old, '.expenses'), 'deductibleCents') - num(at(c.now, '.expenses'), 'deductibleCents') && directionFits(lage, delta)
    const [before, after] = [at(c.old, parentOf(c.inner)), at(c.now, parentOf(c.inner))]
    const both = (x: unknown): number => num(x, 'deductibleCents') + num(x, 'privateCents')
    return both(before) === both(after) && directionFits(lage, num(after, 'privateCents') - num(before, 'privateCents'))
  }
  if (c.at.startsWith('rohwerte/')) {
    const trace = at(c.now, c.inner.slice(0, c.inner.indexOf('.lines')))
    const line = at(c.now, parentOf(c.inner))
    return isRecord(trace) && meterItem(trace.costItemId) && isRecord(line) && (line.landlord === true || (c.inner.endsWith('.cents') && cent))
  }
  if (c.inner.endsWith('.selfUsedShareCents')) return numbers && directionFits(lage, delta)
  if (c.inner.includes('.landlordParts')) {
    const rowPath = c.inner.slice(0, c.inner.indexOf('.landlordParts'))
    const [before, after] = [at(c.old, rowPath), at(c.now, rowPath)]
    const total = (row: unknown): number => sum(records(isRecord(row) ? row.landlordParts : []).map((x) => num(x, 'cents')))
    const self = (row: unknown): number => sum(records(isRecord(row) ? row.landlordParts : []).filter((x) => x.reason === 'selfUse').map((x) => num(x, 'cents')))
    return isRecord(before) && isRecord(after) && before.costItemId === after.costItemId && meterItem(after.costItemId) && Math.abs(total(before) - total(after)) <= 1
      // Ein Cent mehr oder weniger im Eigenanteil ist die Rundung, keine Richtung.
      && (Math.abs(self(after) - self(before)) <= 1 || directionFits(lage, self(after) - self(before)))
  }
  if (c.inner.endsWith('.term')) { const row = at(c.now, c.inner.slice(0, c.inner.indexOf('.steps'))); return isRecord(row) && meterItem(row.costItemId) }
  return cent
}

// Zeigen die Wohnungszähler an den Tagen des Hauptzählers zusammen mehr als er, und nennt der Text genau diese beiden Zahlen (#1483)?
function exceeds(v: Verified, item: SnapshotCostItem, text: string): boolean {
  const mains = v.snapshot.meters.filter((m) => !m.unitId && m.scope !== 'common' && m.type === item.meterType)
  const flow = (id: string): Map<string, number> => consumptionByDay(v.snapshot.readings.filter((r) => r.meterId === id))
  const main = mains.length === 1 ? flow(mains[0]?.id ?? '') : new Map<string, number>()
  const days = eachDay(v.snapshot.period.from, v.snapshot.period.to).filter((d) => main.has(d))
  const types: readonly string[] = item.meterType === 'kaltwasser' ? ['kaltwasser', 'warmwasser'] : [String(item.meterType)]
  // Ein Warmwasserzähler hinter dem Boiler einer Wohnung ohne Warmwasseranschluss zählt nicht noch einmal, wo ihr Kaltwasserzähler misst (#1473).
  const onUnit = v.snapshot.meters.filter((m) => m.unitId && types.includes(m.type)).map((m) => ({ m, flow: flow(m.id) }))
  const behindBoiler = (m: { unitId: string | null, type: string }, d: string): boolean => {
    if (item.meterType !== 'kaltwasser' || m.type !== 'warmwasser') return false
    const flat = v.snapshot.rooms?.flatOf.get(m.unitId ?? '')?.id
    const homes = v.snapshot.units.filter((u) => u.id === m.unitId || u.id === flat)
    return homes.some((u) => u.noConnection?.includes('warmwasser')) && onUnit.some((x) => x.m.type === 'kaltwasser' && homes.some((u) => u.id === x.m.unitId) && x.flow.has(d))
  }
  const units = sum(onUnit.map((x) => sum(days.map((d) => (behindBoiler(x.m, d) ? 0 : x.flow.get(d) ?? 0)))))
  const all = sum(days.map((d) => main.get(d) ?? 0))
  const said = / zusammen ([\d.,]+), mehr als der Hauptzähler \(([\d.,]+)\)/.exec(text)
  const read = (x: string | undefined): number => Number((x ?? 'x').replaceAll('.', '').replace(',', '.'))
  return units > all && Math.abs(read(said?.[1]) - units) < 0.0011 && Math.abs(read(said?.[2]) - all) < 0.0011
}
// Ändert sich kein Betrag (etwa bewohnt der Vermieter jede Wohnung), wechselt bei einem Warmwasserzähler hinter dem Boiler nur der
// Hinweis (#1473): Mit ihm liegen die Wohnungszähler über dem Hauptzähler, ohne ihn darunter, und heute stehen genau diese Zahlen da.
function boilerNotice(d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  const place = /^\.notices\{([+-])meter\.(main-gap|sub-exceeds-main)@costItem:([^}#]+)\}$/.exec(c.inner)
  const key = parsePeriodKey(c.at.split('/').at(-1) ?? '')
  const item = listOf(stock, 'costItems').find((x) => x.id === place?.[3])
  if (!place || key === null || item?.meterType !== 'kaltwasser' || (place[1] === '+') !== (place[2] === 'main-gap') || (place[1] === '+' ? d.old : d.now) !== undefined) return false
  const span = periodOfKey(rulesOf((stock.properties ?? []).find((p) => p.id === propertyOf(c))), key)
  if (span === null) return false
  const units = listOf(stock, 'units').filter((u) => u.propertyId === propertyOf(c))
  const boiler = new Set(units.filter((u) => Array.isArray(u.noConnection) && u.noConnection.includes('warmwasser')).map((u) => u.id))
  const all = listOf(stock, 'meters').filter((m) => m.propertyId === propertyOf(c))
  const mains = all.filter((m) => m.unitId == null && m.scope !== 'common' && m.type === 'kaltwasser')
  const flow = (m: Loose | undefined): Map<string, number> => consumptionByDay(listOf(stock, 'readings').filter((r) => r.meterId === m?.id) as unknown as Parameters<typeof consumptionByDay>[0])
  const main = flow(mains[0])
  const days = eachDay(span.from, span.to).filter((day) => main.has(day))
  const measured = (list: readonly Loose[]): number => sum(list.map((m) => { const f = flow(m); return sum(days.map((day) => f.get(day) ?? 0)) }))
  const mine = all.filter((m) => m.unitId != null && ['kaltwasser', 'warmwasser'].includes(String(m.type)))
  const [before, after, whole] = [measured(mine), measured(mine.filter((m) => !(m.type === 'warmwasser' && boiler.has(m.unitId)))), sum(days.map((day) => main.get(day) ?? 0))]
  const read = (x: string | undefined): number => Number((x ?? 'x').replaceAll('.', '').replace(',', '.'))
  const said = place[1] === '+' ? / zusammen nur ([\d.,]+) von ([\d.,]+) des Hauptzählers/.exec(String(at(d.now, '.text'))) : / zusammen ([\d.,]+), mehr als der Hauptzähler \(([\d.,]+)\)/.exec(String(at(d.old, '.text')))
  return mains.length === 1 && before > whole && whole > after && Math.abs(read(said?.[1]) - (place[1] === '+' ? after : before)) < 0.0011 && Math.abs(read(said?.[2]) - whole) < 0.0011
}
// Die Bedingung der Einträge zu fehlenden Messwerten hinter einem Hauptzähler (#1429, #1448, #1469 bis #1475, #1483): Beträge wie bei #1421
// (`personsChange`), also genau die des unabhängigen Rechners, gleich in Rohwerten, Abrechnung und Anlage V. Hinweise nur, wo die
// Tage ohne Messwert sie verlangen: `meter.unit-partial` kommt an einer Einheit mit solchen Tagen dazu und entfällt an einer ohne (oder
// rückt an die nächste); was die Differenz zum Hauptzähler als verteilt oder ungeklärt nannte, entfällt mit einer Lage aus `METER_ISSUES`.
function meterChange(issue: number, d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  // Die Rechtsquelle steht genau dort, wo der Hinweis steht; ob er stimmt, prüft sein eigener Pfad.
  const source = /^\.legalBasis\.values\{([+-])practice\.meter-rest-high\}$/.exec(c.inner)
  if (source) {
    const high = (side: unknown): boolean => records(isRecord(side) ? side.notices : []).some((n) => n.code === 'meter.rest-high')
    const by = verifiedAt(stock, c)
    return by?.right === true && high(c.now) === (source[1] === '+') && [...by.changed.values()].some((x) => x.item.meterRest != null && issuesOf(x, by).includes(issue)
      // 0.29.0 nennt die Warngrenze auch, wo der Rest darunter blieb; heute wird er wegen der Lücke nicht mehr auf die Mieter verteilt (#1539).
      && (high(c.old) === (source[1] === '-') || (issue === 1539 && source[1] === '-' && x.item.meterRest.key === 'standard')))
  }
  if (!c.inner.includes('.notices{')) return personsChange(issue, d, stock, c)
  if (issue === 1473 && boilerNotice(d, stock, c)) return true
  const v = verifiedAt(stock, c)
  if (v === null || !v.right) return false
  const items = v.snapshot.costItems.filter((x) => x.key === 'meter')
  const place = /^\.notices\{([+-])meter\.(unit-partial|unit-without-meter|unit-not-read|main-partial|main-gap|main-rest-shared|main-below-units|sub-exceeds-main|rest-high|reading-future)(?:@(?:unit|costItem|meter):([^}#]+))?(?:#\d+)?\}$/.exec(c.inner)
  if (!place) return false
  const [, sign, code, id = ''] = place
  if ((sign === '+' ? d.old : d.now) !== undefined) return false
  if (code === 'unit-not-read') {
    // Ein Zähler ohne gemessenen Tag, an einer Einheit der Teilnehmerliste, für die der Rechner eine Lücke zählt (#1483).
    const meter = v.snapshot.meters.find((m) => m.id === id)
    const dates = v.snapshot.readings.filter((r) => r.meterId === id).map((r) => r.date).sort()
    const measures = eachDay(v.snapshot.period.from, v.snapshot.period.to).some((day) => (dates[0] ?? day) < day && day <= (dates.at(-1) ?? ''))
    // Hängt er an einer Wohnung mit Zimmern, zählt jedes teilnehmende Zimmer. Hat die Position gar keinen Verbrauch, zählt der Rechner keine Lücken;
    // dann genügt, dass auch sonst kein Zähler der Teilnehmer etwas misst und der Text genau das sagt.
    const served = v.snapshot.units.filter((u) => u.id === meter?.unitId || v.snapshot.rooms?.flatOf.get(u.id)?.id === meter?.unitId).map((u) => u.id)
    return sign === '+' && issue === 1483 && !measures && meter?.unitId != null && items.some((x) => x.meterType === meter.type && served.some((unitId) => x.participantUnitIds?.includes(unitId)
      && (gapsOf(v, x)?.has(unitId) || (String(at(d.now, '.text')).includes(' - ohne Verbrauch wird die Position nicht verteilt.') && records(isRecord(c.now) ? c.now.notices : []).some((n) => n.code === 'meter.no-consumption' && at(n, '.subject.id') === x.id)))))
  }
  // „Hoher Allgemeinverbrauch“ sagt, was von der Verteilung heute gilt: Er kommt dazu, wo der kurze Hauptzähler jetzt einen Rest ergibt, und
  // entfällt, wo ihn der Vermieter trägt. Ebenso eine Ablesung in der Zukunft an einem Hauptzähler, nach dem jetzt verteilt wird.
  if (code === 'rest-high') return [...v.changed.values()].some((x) => x.item.id === id && (sign === '-' ? x.item.meterRest?.key === 'standard' : !['landlord', 'selfUse', 'standard'].includes(x.item.meterRest?.key ?? 'standard')) && issuesOf(x, v).includes(issue))
  if (code === 'reading-future') {
    const main = v.snapshot.meters.find((m) => m.id === id && !m.unitId)
    return sign === '+' && main !== undefined && v.snapshot.readings.some((r) => r.meterId === id && r.date > c.asOf) && [...v.changed.values()].some((x) => x.item.meterType === main.type && issuesOf(x, v).includes(issue))
  }
  if (code === 'unit-partial' || code === 'unit-without-meter') {
    // Eine Einheit der Teilnehmerliste ohne Zähler, auch außerhalb der Abrechnung (#1483).
    if (sign === '+' && code === 'unit-without-meter') return issue === 1483 && items.some((x) => (x.participantUnitIds?.includes(id) ?? mainShortOf(v, x.meterType)) && gapsOf(v, x)?.has(id)) && !v.snapshot.meters.some((m) => m.unitId === id && items.some((x) => x.meterType === m.type) && v.snapshot.readings.some((r) => r.meterId === m.id))
    // Was dazukommt, gehört zu #1470: der Hinweis nennt jede Einheit, deren Lücke der Rechner Tag für Tag findet.
    if (sign === '+') return issue === 1470 && code === 'unit-partial' && items.some((x) => gapsOf(v, x)?.has(id))
    const found = items.map((x) => gapsOf(v, x)?.get(id)).filter((g) => g !== undefined)
    // Eine Lücke allein des Vermieters, wo der ganze Rest sein Eigenanteil ist (#1448): Der Satz „gilt nicht als Eigenanteil“ stimmt nicht mehr.
    const ownOnly = found.every((g) => g.ofTenant === 0 && !g.outside) && issue === 1448
    const still = (side: unknown): boolean => records(isRecord(side) ? side.notices : []).some((n) => n.code === `meter.${code}`)
    // Ein getauschter Hauptzähler zählt mit seinem Vorgänger zusammen und taugt wieder (#1483): „bis er verwendbar ist“ entfällt.
    if (code === 'unit-without-meter' && (issue === 1483 || sharedMains(issue)) && items.some((x) => gapsOf(v, x)?.has(id) && mainsTogether(v, x.meterType))) return true
    // „Ohne Zähler“ kann nur entfallen, wo die Einheit keinen abgelesenen hat.
    if (code === 'unit-without-meter' && v.snapshot.meters.some((m) => m.unitId === id && items.some((x) => x.meterType === m.type) && v.snapshot.readings.some((r) => r.meterId === m.id))) return false
    return found.length === 0 || ownOnly || still(c.now)
  }
  // Ein Hauptzähler mit fehlenden Tagen, auf den Zeitraum hochgerechnet: Der Hinweis hängt an ihm (#1483).
  if (code === 'main-partial') {
    // Statt „deckt nicht das ganze Jahr ab“ steht jetzt der Vergleich an seinen Tagen da (`exceeds`).
    if (sign === '-' && issue === 1483) { const main = v.snapshot.meters.find((m) => m.id === id && !m.unitId); if (mainShortOf(v, main?.type) && items.some((x) => x.meterType === main?.type && records(isRecord(c.now) ? c.now.notices : []).some((n) => n.code === 'meter.sub-exceeds-main' && at(n, '.subject.id') === x.id && exceeds(v, x, String(n.text))))) return true }
    // Getauschte Hauptzähler zählen zusammen: Es muss Tage geben, die keiner misst.
    const main = v.snapshot.meters.find((m) => m.id === id && !m.unitId)
    const dates = v.snapshot.meters.filter((m) => !m.unitId && m.type === main?.type).map((m) => v.snapshot.readings.filter((r) => r.meterId === m.id).map((r) => r.date).sort())
    const blind = eachDay(v.snapshot.period.from, v.snapshot.period.to).some((day) => !dates.some((list) => (list[0] ?? day) < day && day <= (list.at(-1) ?? '')))
    if (sign === '-' && (issue === 1483 || sharedMains(issue)) && mainsTogether(v, main?.type)) return true
    // Fehlen beiden zusammen Tage, steht der Hinweis jetzt beim jüngeren (#1545).
    if (sign === '-') return sharedMains(issue) && blind && dates.some((mine) => dates.some((next) => mine !== next && overlapsMain(mine, next, v.snapshot.period.from, v.snapshot.period.to)))
      && records(isRecord(c.now) ? c.now.notices : []).some((n) => n.code === 'meter.main-partial' && isRecord(n.subject) && n.subject.id !== id && v.snapshot.meters.some((m) => m.id === (n.subject as Loose).id && !m.unitId && m.type === main?.type))
    return sign === '+' && issue === 1483 && main !== undefined && blind && items.some((x) => [...gapsOf(v, x)?.values() ?? []].length > 0)
  }
  // „Wohnungszähler erfassen wenig vom Hauptzähler“ und „Differenz auf die Wohnungen verteilt“ entfallen, wo heute dasteht, welcher Einheit an dieser Position Tage fehlen (#1470): Der Rest ist deren Verbrauch.
  if (sign === '-' && (code === 'main-gap' || code === 'main-rest-shared') && issue === 1470) {
    const item = items.find((x) => x.id === id)
    const named = records(isRecord(c.now) ? c.now.notices : []).filter((n) => n.code === 'meter.unit-partial' || n.code === 'meter.unit-without-meter')
    if (item && (gapsOf(v, item)?.size ?? 0) > 0 && named.some((n) => String(n.text).startsWith(`„${item.description ?? ''}“: `))) return true
  }
  // „Wohnungszähler über dem Hauptzähler“ steht jetzt auch bei wenigen fehlenden Tagen des Hauptzählers und bei einer Teilnehmerliste (#1483).
  if (sign === '+' && code === 'sub-exceeds-main' && issue === 1483) { const item = items.find((x) => x.id === id); return item !== undefined && (item.participantUnitIds != null || mainShortOf(v, item.meterType)) && exceeds(v, item, String(at(d.now, '.text'))) }
  // Zählt der Warmwasserzähler hinter dem Boiler nicht mehr mit, kann der Hauptzähler mehr zeigen als die Wohnungszähler (#1473).
  if (sign === '+' && (issue !== 1473 || !['main-gap', 'main-rest-shared'].includes(code ?? ''))) return false
  return [...v.changed.values()].some((x) => x.item.id === id && issuesOf(x, v).includes(issue))
}

// Mehrere Hauptzähler dieser Art, die zusammen jeden Tag des Zeitraums messen.
function mainsTogether(v: Verified, type: unknown): boolean {
  const mains = v.snapshot.meters.filter((m) => !m.unitId && m.type === type).map((m) => v.snapshot.readings.filter((r) => r.meterId === m.id).map((r) => r.date).sort())
  return mains.length > 1 && eachDay(v.snapshot.period.from, v.snapshot.period.to).every((day) => mains.some((list) => (list[0] ?? day) < day && day <= (list.at(-1) ?? '')))
}

// Laufen zwei Hauptzähler einige Tage zugleich, von denen nicht jeder den ganzen Zeitraum misst (#1545)?
function overlapsMain(mine: readonly string[], next: readonly string[], from: string, to: string): boolean {
  const [begin, last, start] = [mine[0], mine.at(-1), next[0]]
  if (begin === undefined || last === undefined || start === undefined || start <= begin || start >= to) return false
  const both = (Date.parse(last < to ? last : to) - Date.parse(start)) / 86400000
  return both > 0 && !(start < from && last >= to && (next.at(-1) ?? '') >= to)
}
// Löst `next` den Zähler `mine` ab (Tage der Ablesungen, sortiert)? Später begonnen, höchstens 14 Tage neben dessen letzter Ablesung oder
// irgendwann danach, wenn er vor dem Zeitraum endete; nie, wenn er bis zu dessen Ende abgelesen ist.
function replacesMeter(mine: readonly string[], next: readonly string[], from: string, to: string, main = false): boolean {
  if (main && overlapsMain(mine, next, from, to)) return true
  const [begin, last, start] = [mine[0], mine.at(-1), next[0]]
  if (begin === undefined || last === undefined || start === undefined || start <= begin || last >= to) return false
  return (start > last && last < from) || Math.abs(Date.parse(start) - Date.parse(last)) <= 14 * 86400000
}
// Ein weiterer Zähler neben einem abgelesenen, der nicht mitzählt (#1471): nur der Hinweis. Ohne jede Ablesung, seit einem ganzen
// Zeitraum ohne Stand, oder von einem später begonnenen abgelöst (`replacesMeter`). Hier gezählt, nicht
// vom Kern: Gemessen ist ein Tag nach der ersten bis zur letzten Ablesung.
function silentMeterChange(d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  const notice = /^\.notices\{\+meter\.(unit-not-read|former|replaced-assumed|replaced-late)@meter:([^}#]+)(?:#\d+)?\}$/.exec(c.inner.replace(/^\[\d+\]/, ''))
  const key = parsePeriodKey(c.at.split('/').at(-1) ?? '')
  const rules = rulesOf((stock.properties ?? []).find((p) => p.id === propertyOf(c)))
  const span = key === null ? null : periodOfKey(rules, key)
  const meter = listOf(stock, 'meters').find((m) => m.id === notice?.[2])
  if (span === null || !meter || d.old !== undefined) return false
  const dates = (id: unknown): string[] => listOf(stock, 'readings').filter((r) => r.meterId === id).map((r) => String(r.date)).sort()
  // Auch am Zimmer: Dann misst der Zähler der Wohnung.
  const flat = listOf(stock, 'units').find((u) => u.id === meter.unitId)?.parentUnitId
  const beside = listOf(stock, 'meters').filter((m) => m.id !== meter.id && m.type === meter.type && (m.unitId === meter.unitId || (flat && m.unitId === flat))).map((m) => dates(m.id))
  const mine = dates(meter.id)
  const apart = (a: string, b: string): number => (Date.parse(b) - Date.parse(a)) / 86400000
  const last = mine.at(-1)
  if (notice?.[1] === 'former') return last !== undefined && apart(last, span.from) >= eachDay(span.from, span.to).length
  // Mit mehr als 14 Tagen Abstand vor dem Zeitraum (#1496): Warnung, wenn der neue erst im vorigen Zeitraum oder danach beginnt; sonst nennt ihn
  // nur die Übersicht als Hinweis.
  const shown = c.at.startsWith('verbrauch/')
  const isHouse = !meter.unitId && !meter.heatingPlantId && meter.scope !== 'common'
  if (shown || notice?.[1] === 'replaced-late') {
    const recent = notice?.[1] === 'replaced-late'
    // Zwei Hauptzähler, die mehr als die wenigen Tage am Rand zugleich abgelesen sind (#1545): in der Abrechnung eine Warnung.
    // Ebenso, wenn sie es davor waren oder der jüngere vor dem Ende aufhört, das der ältere erreicht.
    const slack = Math.min(14, Math.floor(eachDay(span.from, span.to).length * 0.04))
    if (isHouse && recent && last !== undefined && beside.some((list) => overlapsMain(mine, list, span.from, span.to) && (apart(list[0] ?? '', last < span.to ? last : span.to) > slack
      || (last >= span.to && (list.at(-1) ?? '') < span.to && (shown || apart(list.at(-1) ?? '', span.to) > slack))))) return true
    if (!shown && isHouse && last !== undefined && last >= span.from) return false
    // Überschneiden sich die Ablesungen im Zeitraum (#1510), fragt die Übersicht ebenso.
    if (shown && recent && last !== undefined && last >= span.from) return beside.some((list) => (list[0] ?? last) < last && replacesMeter(mine, list, span.from, span.to, isHouse))
    return (recent || notice?.[1] === 'replaced-assumed') && last !== undefined && last < span.from
      && beside.some((list) => list[0] !== undefined && apart(last, list[0]) > 14 && list[0] < span.to && (list[0] >= previousPeriod(rules, span).from) === recent)
  }
  if (notice?.[1] === 'replaced-assumed') return last !== undefined && beside.some((list) => list.length > 1 && replacesMeter(mine, list, span.from, span.to, isHouse))
  return mine.length === 0 && eachDay(span.from, span.to).some((day) => beside.some((list) => (list[0] ?? day) < day && day <= (list.at(-1) ?? '')))
}

// Hinweise der Abrechnung zu Angaben, die an der Verteilung nach Verbrauch hängen (#1510), jede Bedingung aus dem Bestand gelesen: ein Zähler
// ohne gemessenen Tag an einer Einheit ohne Mietverhältnis hinter einem Hauptzähler, ein im Zeitraum fallender Stand, eine eigene Wohnung ohne
// Personenzahl am Allgemeinverbrauch nach Personen.
function readingNoticeChange(d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  const notice = /^\.notices\{\+(meter\.unit-not-read|meter\.negative|basis\.self-no-persons)@(?:meter|unit):([^}#]+)(?:#\d+)?\}$/.exec(c.inner.replace(/^\[\d+\]/, ''))
  const key = parsePeriodKey(c.at.split('/').at(-1) ?? '')
  const span = key === null ? null : periodOfKey(rulesOf((stock.properties ?? []).find((p) => p.id === propertyOf(c))), key)
  if (!notice || span === null || d.old !== undefined) return false
  const items = listOf(stock, 'costItems').filter((x) => x.key === 'meter' && x.propertyId === propertyOf(c))
  if (notice[1] === 'basis.self-no-persons') {
    const unit = listOf(stock, 'units').find((u) => u.id === notice[2])
    return unit !== undefined && !(Number(unit.selfPersons ?? 0) > 0) && items.some((x) => isRecord(x.meterRest) && x.meterRest.key === 'persons')
  }
  const meter = listOf(stock, 'meters').find((m) => m.id === notice[2])
  if (!meter || !items.some((x) => x.meterType === meter.type || meter.type === 'warmwasser')) return false
  const rows = (id: unknown): Loose[] => listOf(stock, 'readings').filter((r) => r.meterId === id).sort((a, b) => (String(a.date) < String(b.date) ? -1 : 1))
  const mine = rows(meter.id)
  if (notice[1] === 'meter.negative') {
    return mine.some((r, i) => i > 0 && String(r.date) >= span.from && String(mine[i - 1]?.date) < span.to && Number(r.replacement ? r.oldEndValue : r.value) < Number(mine[i - 1]?.value))
  }
  const measures = (list: readonly Loose[]): boolean => eachDay(span.from, span.to).some((day) => String(list[0]?.date ?? day) < day && day <= String(list.at(-1)?.date ?? ''))
  // Ein Mietverhältnis an einer Einheit, die in seiner Zeit nicht vermietet geführt wird (selbst genutzt oder außerhalb), bekommt keine Abrechnung und zählt nicht.
  const rooms = listOf(stock, 'units').filter((u) => u.id === meter.unitId || u.parentUnitId === meter.unitId)
  const rented = rooms.some((u) => listOf(stock, 'tenancies').some((t) => t.unitId === u.id && eachDay(span.from, span.to).some((day) => String(t.start) <= day && day <= String(t.end ?? day) && usageOn(u as unknown as Parameters<typeof usageOn>[0], day) === 'vermietet')))
  return meter.unitId != null && !rented && !measures(mine) && listOf(stock, 'meters').some((m) => !m.unitId && m.type === meter.type && measures(rows(m.id)))
}

// Die Übersicht der Zähler und der Bericht „Verbrauch je Wohnung“ nach einem Tausch (#1496): Der alte endet mit dem ersten Stand des neuen
// (frühestens mit seinem letzten), der neue beginnt mit seinem ersten. Welche Tage dann fehlen, wird hier gezählt.
function swapShownChange(d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  const place = /^\[(\d+)\]\.(?:period(?:Covered|Gap|Slack)|longUnread$)/.exec(c.inner)
  const inReport = /^\.rows\[(\d+)\]\.(current|previous)\.(full|unread|gaps|slack)/.exec(c.inner)
  const all = listOf(stock, 'meters')
  const dates = (id: unknown): string[] => listOf(stock, 'readings').filter((r) => r.meterId === id).map((r) => String(r.date)).sort()
  const needed = (unitId: unknown, day: string): boolean => unitId == null || listOf(stock, 'units').some((u) => (u.id === unitId || u.parentUnitId === unitId) && (usageOn(u as unknown as Parameters<typeof usageOn>[0], day) === 'eigen'
    || listOf(stock, 'tenancies').some((t) => t.unitId === u.id && String(t.start) <= day && day <= String(t.end ?? day))))
  // Die Spannen, die beim Zähler fehlen dürfen: je Partner eine, und nur, wenn einer den anderen ablöst.
  const missing = (m: Loose, from: string, to: string): string[][] => {
    const mine = dates(m.id)
    const [first, last] = [mine[0], mine.at(-1)]
    if (first === undefined || last === undefined) return []
    const swaps = (a: readonly string[], b: readonly string[]): boolean => {
      const [end, start] = [a.at(-1) ?? '', b[0] ?? '']
      return replacesMeter(a, b, from, to, !m.unitId) || (end >= from && end < to && start >= end && start < to)
    }
    return all.filter((o) => o.id !== m.id && o.type === m.type && (o.unitId ?? null) === (m.unitId ?? null)).flatMap((o) => {
      const other = dates(o.id)
      const until = swaps(mine, other) ? [last, other[0] ?? last].sort().at(-1) ?? to : null
      const since = swaps(other, mine) ? first : null
      const spans = until === null && since === null ? [] : [[until, since], [until, null], [null, since]].map(([end, begin]) => eachDay(from, to).filter((day) => (!end || day <= end) && (!begin || day > begin) && !(first < day && day <= last)))
      // Leere Tage braucht niemand, und ein Stand vom ersten Tag des Zeitraums gilt als Anfang.
      return spans.flatMap((days) => [days, days.filter((day) => needed(m.unitId, day) && !(first === from && day === from))])
    })
  }
  const fits = (days: readonly string[], spans: readonly Loose[]): boolean => (days.length === 0 ? spans.length === 0 : spans.length > 0 && spans[0]?.from === days[0] && spans.at(-1)?.to === days.at(-1))
  if (place) {
    const row = at(c.now, `[${place[1]}]`)
    const m = isRecord(row) ? all.find((x) => x.id === row.meterId) : undefined
    const key = parsePeriodKey(c.at.split('/').at(-1) ?? '')
    const span = key === null ? null : periodOfKey(rulesOf((stock.properties ?? []).find((p) => p.id === propertyOf(c))), key)
    if (!isRecord(row) || !m || span === null) return false
    const shown = isRecord(row.periodGap) ? [row.periodGap] : records(row.periodSlack)
    // „Lange nicht abgelesen“ sagt die Übersicht nur zu einer Lücke.
    return row.periodCovered === !isRecord(row.periodGap) && (row.longUnread !== true || !row.periodCovered) && missing(m, span.from, span.to).some((days) => fits(days, shown))
  }
  const row = isRecord(c.now) ? records(c.now.rows)[Number(inReport?.[1] ?? -1)] : undefined
  const [value, span] = [row?.[inReport?.[2] ?? ''], isRecord(c.now) ? c.now[inReport?.[2] === 'previous' ? 'previous' : 'period'] : undefined]
  if (!row || !isRecord(value) || !isRecord(span) || d.now === d.old) return false
  const lists = records(row.meters).flatMap((x) => all.filter((m) => m.id === x.id)).flatMap((m) => missing(m, String(span.from), String(span.to)))
  const [gaps, slack] = [records(value.gaps), records(value.slack)]
  // Fällt der abgelöste aus der Liste, rücken die übrigen auf: Was an der Stelle steht, muss zu den Ablesungen eines Zählers der Zeile passen.
  const moved = /\.unread\[(\d+)\]\.(meter|last|readings)$/.exec(c.inner)
  if (moved) {
    const [shown, before] = [records(value.unread), isRecord(c.old) ? at(c.old, c.inner.replace(/\[\d+\]\.\w+$/, '')) : undefined]
    const entry = shown[Number(moved[1])]
    return entry !== undefined && Array.isArray(before) && shown.length < before.length && lists.some((days) => days.length === 0)
      && records(row.meters).some((m) => { const list = dates(m.id); return entry.last === (list.at(-1) ?? null) && entry.readings === list.length && (moved[2] !== 'meter' || entry.meter === m.name) })
  }
  // Jede genannte Spanne beginnt und endet an einem Tag, der auch hier fehlt; „vollständig“ nur ohne Lücke und ohne Zähler ohne Stand.
  // Bis zu 14 fehlende Tage nennt der Bericht nicht mehr als Zähler ohne Stand.
  return lists.length > 0 && (inReport?.[3] === 'full' ? value.full === (gaps.length === 0 && records(value.unread).length === 0) : inReport?.[3] === 'unread'
    ? (d.now === undefined || Number(d.now) < Number(d.old)) && lists.some((days) => days.length <= 14) : [...gaps, ...slack].every((x) => lists.some((days) => days.includes(String(x.from)) && days.includes(String(x.to)))))
}

// Der Bericht „Verbrauch je Wohnung“ zählt die Tage der schlechtesten Messstelle, nach derselben Regel (#1471): keinen, wenn neben einem
// abgelesenen Zähler der Stand eines anderen vergessen ist (letzter Stand im Zeitraum davor, von keinem anderen abgelöst),
// und die Tage beider zusammen, wenn der eine den anderen ablöst.
function forgottenMeterChange(d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  const place = /\.rows\[(\d+)\]\.(current|previous)\.coveredDays$/.exec(c.inner)
  const row = records(isRecord(c.now) ? c.now.rows : [])[Number(place?.[1] ?? -1)]
  const span = isRecord(c.now) ? c.now[place?.[2] === 'previous' ? 'previous' : 'period'] : undefined
  if (!row || !isRecord(span) || typeof d.old !== 'number') return false
  const [from, to] = [String(span.from), String(span.to)]
  const days = (a: string, b: string): number => (Date.parse(b) - Date.parse(a)) / 86400000
  const lists = records(row.meters).map((m) => listOf(stock, 'readings').filter((r) => r.meterId === m.id).map((r) => String(r.date)).sort())
  const replaced = (mine: string[]): boolean => lists.some((x) => replacesMeter(mine, x, from, to, !row.unitId))
  const measured = eachDay(from, to).filter((day) => lists.some((x) => (x[0] ?? day) < day && day <= (x.at(-1) ?? ''))).length
  if (d.now !== 0) return d.now === measured && d.old < measured && lists.some(replaced)
  return lists.some((mine) => { const last = mine.at(-1); return last !== undefined && last < from && days(last, from) < days(from, to) + 1 && !replaced(mine) })
}

// Gemessene Tage des Hauses im Bericht nach einem Hauptzählertausch mit gemeinsamen Tagen (#1545): die Tage, die einer von beiden misst.
function houseDaysChange(d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  const place = /\.rows\[(\d+)\]\.(current|previous)\.coveredDays$/.exec(c.inner)
  const row = records(isRecord(c.now) ? c.now.rows : [])[Number(place?.[1] ?? -1)]
  const span = isRecord(c.now) ? c.now[place?.[2] === 'previous' ? 'previous' : 'period'] : undefined
  if (!row || row.place !== 'house' || !isRecord(span) || typeof d.old !== 'number' || typeof d.now !== 'number') return false
  const [from, to] = [String(span.from), String(span.to)]
  const dates = records(row.meters).map((m) => listOf(stock, 'readings').filter((r) => r.meterId === m.id).map((r) => String(r.date)).sort())
  return d.old < d.now && dates.some((mine) => dates.some((next) => mine !== next && overlapsMain(mine, next, from, to)))
    && d.now === eachDay(from, to).filter((day) => dates.some((x) => (x[0] ?? day) < day && day <= (x.at(-1) ?? ''))).length
}

// Nur die Teilnehmer einer Position haben keinen Verbrauch, der Hauptzähler misst aber einen (#1483): 0.29.0 verteilte sie nicht („Kein Verbrauch
// erfasst“), jetzt geht sie als Rest an den Vermieter. Kein Betrag; bei jedem Mieter steht die Position mit 0 €.
function participantsRestChange(d: Difference, stock: CompareStock, c: DifferenceContext): boolean {
  const list = (side: Record<string, unknown>): Loose[] => Object.entries(side).filter(([k]) => k.startsWith(`rohwerte/${propertyOf(c)}/`)).flatMap(([, x]) => records(x))
  const [before, after] = [list(c.all.old), list(c.all.now)]
  const cents = (t: Loose | undefined, landlord: boolean): number => sum(records(t?.lines).filter((l) => (l.landlord === true) === landlord).map((l) => num(l, 'cents')))
  const samePrivate = (id: unknown): boolean => {
    const [old, now] = [c.old, c.now].map((side) => records(at(side, '.expenses.items')).find((r) => r.costItemId === id))
    if (old === undefined || now === undefined || num(now, 'privateCents') !== settledPrivate(c, String(id))) return false
    // Die Zuordnung „laut Abrechnung“ stimmt auch neben einem geänderten Betrag; den prüft sein eigener Eintrag.
    return (c.inner.endsWith('.allocation') && d.now === 'settlement') || (num(old, 'privateCents') === num(now, 'privateCents') && num(old, 'gratuitousCents') === num(now, 'gratuitousCents'))
  }
  const items = listOf(stock, 'costItems').filter((x) => {
    const [old, now] = [before.find((t) => t.costItemId === x.id), after.find((t) => t.costItemId === x.id)]
    // Ohne Teilnehmerliste ebenso, wenn dem Hauptzähler wenige Tage fehlen; die Anlage V prüft dort der Eintrag zu seinem Rest, wenn sich ihr privater Teil ändert.
    return x.key === 'meter' && (Array.isArray(x.participantUnitIds) || !c.at.startsWith('steuer/') || samePrivate(x.id)) && old?.forced === true && now?.forced === false && cents(now, false) === 0 && cents(old, true) === cents(now, true)
  }).map((x) => x.id)
  if (c.at.startsWith('steuer/')) return items.includes(itemIdOf(at(c.now, c.inner.slice(0, c.inner.indexOf(']') + 1))))
  if (c.at.startsWith('rohwerte/')) return items.includes(itemIdOf(at(c.now, parentOf(c.inner))))
  if (c.inner.includes('.notices{')) return d.now === undefined && items.some((id) => c.inner.includes(`@costItem:${String(id)}}`))
  const place = c.inner.replace(/(?:\.length|\[\d+\])$/, '')
  const [old, now] = [records(at(c.old, place)), records(at(c.now, place))]
  const more = now.filter((r) => !old.some((x) => x.costItemId === r.costItemId))
  return more.length === now.length - old.length && more.every((r) => items.includes(r.costItemId) && r.shareCents === 0)
}
const itemIdOf = (x: unknown): unknown => (isRecord(x) ? x.costItemId : undefined)

const METER_GAP_PATH = PERSON_PATH('notices\\{[-+]meter\\.(unit-partial|unit-without-meter|unit-not-read|main-partial|main-gap|main-rest-shared|main-below-units|sub-exceeds-main|rest-high|reading-future)@[^}]+\\}|legalBasis\\.values\\{[+-]practice\\.meter-rest-high\\}')

const HEATING_USERS = 'eigene Heizkostenabrechnung mit Mietverhältnissen neben der Nutzung'
// Hat sich an dieser Position (ohne Nummer: an irgendeiner) die Kürzung geändert, weil sie jetzt der Abrechnung folgt, die sie verteilt (#1604, #1608)? Betroffen sind die
// Positionen aus `otherBills` und jede umlagefähige neben einer getrennten Heizkostenabrechnung. Bei gleichem Betrag zählen der Schritt, der den
// Zeitraum nennt, und der Rest-Cent zwischen den Karten zweier Wohnungen.
function cutMoved(stock: CompareStock, c: DifferenceContext, index?: string): boolean {
  const bills = otherBills(stock, c)
  if (bills.size === 0) return false
  const beside = [...bills.values()].some((b) => b.heating)
  const [before, after] = [records(at(c.old, '.expenses.items')), records(at(c.now, '.expenses.items'))]
  return after.some((x, i) => (index === undefined || i === Number(index)) && (bills.has(String(x.costItemId)) || (beside && x.category !== 'Nicht umlagefähig'))
    && (num(x, 'gratuitousCents') !== num(before[i], 'gratuitousCents') || ((index !== undefined || c.inner.startsWith('.cheapRent')) && num(x, 'gratuitousCents') !== 0) || ((index !== undefined || c.inner.startsWith('.cheapRent')) && onlyHinted(before[i], x))))
}

// Ein anderer privater Teil im Jahr eines Kaufs oder Verkaufs auf einem Blatt, dessen Kürzung zu `kuerzung-je-abrechnung` gehört: Den Satz dazu hat der Eintrag zu
// #1434, nicht einer der Einträge zur Kürzung.
const privateElsewhere = (stock: CompareStock, c: DifferenceContext): boolean => /private/i.test(c.inner) && cutMoved(stock, c) && privateWindowCase(stock, c) === 1434

// Der private Teil nach Fläche an einer Heizposition, deren Heizperiode nicht der Zeitraum des Hauses ist: Fläche mal Tage der Eigennutzung in der Heizperiode,
// Tag für Tag gezählt (#1603). `null` ohne solche Position, mit Zimmern und wo Kauf oder Verkauf in die Heizperiode fallen.
function areaInHeatingPeriod(stock: CompareStock, c: DifferenceContext): number | null {
  const id = at(c.now, `${parentOf(c.inner)}.costItemId`)
  const [year, propertyId] = [Number(yearOf(c)), propertyOf(c)]
  if (typeof id !== 'string' || c.snapshot !== undefined || !listOf(stock, 'costItems').some((x) => x.id === id)) return null
  for (const { snapshot } of ofStock(stock, `parts|${propertyId}|${year}`, () => taxPartsFor(withReadableDays(structuredClone(stock)).source, propertyId, year))) {
    const part = (snapshot.heatingParts ?? []).find((x) => !x.separate && x.items.some((y) => y.id === id) && (x.period.from !== snapshot.period.from || x.period.to !== snapshot.period.to))
    const item = part?.items.find((x) => x.id === id)
    if (!part || !item) continue
    const { from: bought, transferMonth } = snapshot.ownership ?? {}
    if (snapshot.units.some((u) => u.parentUnitId) || (bought !== undefined && bought > part.period.from) || (transferMonth !== undefined && `${transferMonth}-01` <= part.period.to)) return null
    const days = eachDay(part.period.from, part.period.to)
    const units = snapshot.units.filter((u) => !item.participantUnitIds?.length || item.participantUnitIds.includes(u.id))
    const own = sum(units.map((u) => (u.areaM2 || 0) * days.filter((x) => usageOn(u, x) === 'eigen').length))
    const cents = (item.amountCents * own) / (sum(units.map((u) => u.areaM2 || 0)) * days.length)
    return Math.sign(cents) * Math.round(Math.abs(cents)) + 0
  }
  return null
}

// Was sich an einer Karte ändert, die es schon in 0.29.0 gab; eine ganz neue gehört nur nach dem Verkauf dazu (`cardAdded`).
const CARD_PATH = new RegExp(`${TAX_PATH}|${String.raw`^steuer/[^/]+/\d{4}\.cheapRent\.units(\.length|\[\d+\](\.notes(\.length|\[\d+\])?|\.earlier(\.length|\[\d+\].*|\..*)?)?)$`}`)
export const ALLOWED_DIFFERENCES: readonly AllowedDifference[] = [
  // ---------- Kürzung nach der Abrechnung, die die Position verteilt ----------
  {
    id: 'kuerzung-je-abrechnung',
    issue: 1604,
    kernel: 'kern029',
    kinds: ['steuer'],
    path: new RegExp(`${CARD_PATH.source}|${String.raw`^steuer/[^/]+/\d{4}\.cheapRent(\.units\[\d+\]\..*)?$`}`),
    // Nur ein Blatt mit einer Position, die nicht die Abrechnung des Hauses über das Kalenderjahr verteilt (`otherBills`: getrennte
    // Heizkostenabrechnung, eigene Heizperiode, andere Monate, ein anderes Jahr, nach dem Verkauf, #1604, #1608) oder die neben einer getrennten Heizkostenabrechnung steht, und nur,
    // wenn sich ihre Kürzung geändert hat (`cutMoved`). Steht am Anfang der Liste, damit der Satz den Grund nennt. Die Kürzung jeder Position ist
    // die der Tagesrechnung an ihrer Abrechnung (`cutsHold`), auf ±2 Cent und die Rundung der Quote; die Quoten sind dieselben wie in 0.29.0, und alles Übrige am Blatt folgt daraus (`taxFollows`).
    when: (d, stock, c) => {
      // Krumm geschriebene Tage liest keine der Nachrechnungen; dort vergleicht `krumme-daten` mit dem gerade geschriebenen Bestand.
      if (straightOf(stock) !== undefined) return false
      if (!CARD_PATH.test(d.path) && !cardAdded(stock, c)) return false
      // Der private Teil gehört zu den Einträgen dafür, ebenso ein Blatt, auf dem sich keine dieser Kürzungen geändert hat.
      if (/private|deductiblePercent|selfUsed|closedSelfUse/i.test(c.inner) || !(cutMoved(stock, c, /^\.expenses\.items\[(\d+)\]/.exec(c.inner)?.[1]) || (c.inner.startsWith('.cheapRent') && cardAdded(stock, c)))) return false
      const list = verifiedSettlements(stock, c)
      return list !== null && notesHold(stock, c) && (!hasUnbilled(c.now) || unbilledHolds(stock, c)) && taxFollows(d, stock, c, list)
    },
    sentence: 'Anlage V bei verbilligter Vermietung: Rechnen Sie die Heizkosten getrennt oder nicht nach dem Kalenderjahr ab, oder haben Sie Kosten erst in einem späteren Jahr oder nach dem Verkauf bezahlt, kürzte Version 0.29.0 nach Wohnfläche und mit den Tagen des Kalenderjahrs. Jetzt folgt jede Position der Abrechnung, die sie verteilt, mit deren Zeitraum, und wer damals wohnte, zählt mit der Quote jener Zeit. Der abziehbare Betrag kann dadurch höher oder niedriger sein, der private Teil bleibt (#1604, #1608). Bitte sehen Sie die Anlage V dieses Jahres neu an.',
    example: () => randomCompareStock(6133),
  },
  {
    id: 'eigene-einheit-ohne-flaeche',
    issue: 1556,
    kernel: 'kern029',
    kinds: ['steuer'],
    path: /^steuer\/[^/]+\/\d{4}\.(expenses\.((items|groups)\[\d+\]\.(categories\[\d+\]\.)?)?(deductibleCents|privateCents|deductiblePercent)|expenses\.items\[\d+\]\.(allocation|areaPrivateCents|noPrivateBasis|settlementPrivateCents|steps(\.length|\[\d+\](\.(label|term|value))?))|surplus(Paid|Received|Soll)Cents)$/,
    when: (d, stock, c) => sizelessChange(d, stock, c),
    sentence: 'Anlage V: Fehlte einer Einheit, die Sie selbst nutzen, die Fläche, setzte Version 0.29.0 bei Kosten ohne Verteilung in der Abrechnung gar keinen privaten Teil an, auch nicht für Ihre übrigen Wohnungen, und zog damit zu viel ab. Jetzt zählen die Einheiten mit Fläche, und der Rechenweg nennt die ohne (#1556).',
    example: () => ownWithoutAreaStock(),
  },
  {
    id: 'anlage-v-besitzzeit',
    issue: 1317,
    kernel: 'kern029',
    kinds: ['steuer'],
    // Die Kürzung bei verbilligter Vermietung und alles, was aus ihr folgt: je Position, Kostenart und Gruppe der
    // abziehbare und der gekürzte Teil, die Summe der Werbungskosten, der Überschuss.
    path: /^steuer\/[^/]+\/\d{4}\.(cheapRent\.units\[\d+\]\.(gratuitousCents|paidFactor|tenancies\[\d+\]\.(chargesCents|entgeltCents|quotePercent|verdict))|expenses\.((items|groups)\[\d+\]\.(categories\[\d+\]\.)?)?(deductibleCents|gratuitousCents)|expenses\.items\[\d+\]\.steps(\.length|\[\d+\](\.(label|term|value))?)|surplus(Paid|Received|Soll)Cents)$/,
    // Dazu gehören die späteren Korrekturen an derselben Aufteilung: #1405 (Zimmer hinter dem Hauptzähler), #1406 (Zeit ohne
    // Einheit in der Basis), #1410 (Wohnung mit Zimmern zeitweise außerhalb) und #1411 (Wohnung beim Personenschlüssel).
    // Nur im Jahr eines Kaufs oder Verkaufs (nach dem Verkauf auch später, siehe `ownedPartOfYear`) und nur mit
    // verbilligter Vermietung. In der Sache, am ganzen Blatt des Jahres: die Summenproben der Kürzung (`taxSumsHold`), die
    // Quote nach ihrer Definition (`cheapRentHolds`), und der Überschuss ändert sich genau um das, was an Werbungskosten
    // anders abziehbar ist.
    // Die Kürzung je Position ist Anteil × (1 − Quote) wie im Rechenweg genannt (`cutsHold`).
    // Offen: Wie viel die Umlagen der Quote und der Anteil eines Mieters im Besitzzeitraum richtig betragen, rechnet hier nichts nach.
    // Die Umlagen bindet `SHIFT_LIMIT`, die Anteile nur, dass sie zusammen nicht mehr als die Position sind. Die Nachrechnung je Tag
    // gehört zum unabhängigen Rechner (#1338).
    when: (d, stock, c) => {
      if (!ownedPartOfYear(stock, c) || !isRecord(c.now) || !isRecord(c.now.cheapRent) || !taxSumsHold(c.old, c.now) || !cheapRentHolds(c.old, c.now) || !cutsHold(stock, c)) return false
      // Der Rechenweg ist nur an einer Position anders, deren Kürzung sich geändert hat (etwa ein Mieter weniger mit Anteil in der Besitzzeit, #1418).
      const step = /^(\.expenses\.items\[\d+\])\.steps/.exec(c.inner)
      if (step) return num(at(c.old, step[1] ?? ''), 'gratuitousCents') !== num(at(c.now, step[1] ?? ''), 'gratuitousCents')
      if (!/\.surplus\w+Cents$/.test(c.inner)) return true
      return typeof d.old === 'number' && typeof d.now === 'number' && d.now - d.old === num(at(c.old, '.expenses'), 'deductibleCents') - num(at(c.now, '.expenses'), 'deductibleCents')
    },
    sentence: 'Anlage V im Jahr des Kaufs oder Verkaufs bei verbilligter Vermietung: Der abziehbare Betrag war in Version 0.29.0 zu hoch oder zu niedrig. Jetzt zählt jeder Tag Ihres Besitzes so, wie ihn die Abrechnung verteilt, und Miete und Umlagen zählen für die Quote nach demselben Zeitmaß; eine Position, die einer Wohnung direkt zugeordnet ist, zählt nur für diese Wohnung (#1317, #1319, #1323, #1326, #1327, #1330, #1331, #1380). Bitte sehen Sie die Anlage V dieses Jahres neu an.',
    example: () => withPurchase(withCheapRent(baseCompareStock(7)), 7),
  },
  {
    id: 'quote-ohne-umlagen-ausserhalb',
    issue: 1423,
    kernel: 'kern029',
    kinds: ['steuer'],
    path: /^steuer\/[^/]+\/\d{4}\.(cheapRent\.units\[\d+\]\.(gratuitousCents|paidFactor|unallocated(?:\.length|\[\d+\])|tenancies\[\d+\]\.(chargesCents|entgeltCents|quotePercent|verdict|unbilled|prepaidOutsideCents|directWithPrepaidCents|directAfterReturn|heatingFrom))|expenses\.((items|groups)\[\d+\]\.(categories\[\d+\]\.)?)?(deductibleCents|gratuitousCents|privateCents|deductiblePercent)|expenses\.items\[\d+\]\.(settlementPrivateCents|steps(\.length|\[\d+\](\.(label|term|value))?))|selfUsedShareCents|surplus(Paid|Received|Soll)Cents)$/,
    // Nur ein Blatt, das eine Zeit außerhalb der Abrechnung nennt, und jede genannte stimmt Tag für Tag (`unbilledHolds`). Die
    // Einordnung „Untergrenze“ steht nur dort und nur unter der oberen Grenze; sonst gilt die Quote nach ihrer Definition, und ohne
    // aufgeteiltes Mietverhältnis ist der entgeltliche Anteil 1 (`cheapRentHolds`). Die Umlagen sind dieselben wie in 0.29.0;
    // anders dürfen sie nur sein, wo auf demselben Blatt auch die Besitzzeit oder die Tage ohne Personen (#1421) greifen, in deren
    // Schranken. Alle Summenproben gelten, und der Überschuss ändert sich genau um das anders Abziehbare. Der Rechenweg darf nur an
    // einer Position anders sein, deren Kürzung sich geändert hat, der Eigenanteil laut Abrechnung nur um seine Cent dort.
    when: (d, stock, c) => {
      const field = /^(\.cheapRent\.units\[\d+\]\.tenancies\[\d+\])\.(directAfterReturn|heatingFrom)$/.exec(c.inner)
      if (field) return d.old === undefined && returnedHolds(stock, c, at(c.now, field[1] ?? ''), field[2] === 'heatingFrom')
      // Ohne Fläche ließ sich eine Position nicht aufteilen; wird die Wohnung gar nicht mehr gekürzt, bleibt nichts offen.
      const open = /^(\.cheapRent\.units\[\d+\])\.unallocated(?:\.length|\[\d+\])$/.exec(c.inner)
      // Neu offen ist nur, was die Abrechnung mangels Ablesung nicht kennt (#1451).
      if (open) {
        const row = at(c.now, open[1] ?? '')
        const unit = listOf(stock, 'units').find((u) => isRecord(row) && u.id === row.unitId)
        const named = records(at(row, '.unallocated')).map((x) => listOf(stock, 'costItems').find((y) => y.id === x.costItemId))
        const split = records(at(row, '.tenancies')).some((t) => t.verdict === 'split')
        if (named.length === 0 ? split : !split || unit === undefined || num(unit, 'areaM2') > 0 || !named.every((x) => x !== undefined && unread(stock, x, unit))) return false
      }
      if (!isRecord(c.now) || !unbilledHolds(stock, c) || !percentHolds(c)) return false
      // Zusammen mit einem anderen Grund (Verteilung der Abrechnung, gebuchte Tage, Kürzung nach Fläche) gelten dessen Schranken.
      const verified = verifiedSettlements(stock, c)
      if (verified !== null && notesHold(stock, c) && taxFollows(d, stock, c, verified)) return true
      const gaps = PERSON_ISSUES.map((issue) => personGapOnly(stock, c, issue)).find((x) => x !== null) ?? null
      const selfOf = (t: Trace | undefined): number => (t?.lines ?? []).filter((l) => l.recipient === 'selfUse').reduce((a, l) => a + l.cents, 0)
      const shift = new Map((gaps ?? []).flatMap((v) => [...v.changed].map(([id, x]): [string, number] => [id, selfOf(x.now) - selfOf(x.old)])))
      const most = sum((gaps ?? []).flatMap((v) => [...v.changed.values()].map((x) => Math.abs(x.item.amountCents)))) + 2
      const chargesHold = (before: number, charged: number, t: Loose): boolean => { const after = charged - num(t, 'prepaidOutsideCents'); return (gaps !== null ? Math.abs(after - before) <= most : ownedPartOfYear(stock, c) ? within(before, after, after) : after === before) }
      if (!(gaps !== null ? taxSumsHoldWithPrivate(c.old, c.now, shift) : taxSumsHold(c.old, c.now)) || !cheapRentHolds(c.old, c.now, chargesHold, true, true) || !cutsHold(stock, c, new Set(shift.keys()))) return false
      const place = /^(\.expenses\.items\[\d+\])\.(steps|settlementPrivateCents)/.exec(c.inner)
      if (place) {
        const [before, after] = [at(c.old, place[1] ?? ''), at(c.now, place[1] ?? '')]
        if (place[2] === 'steps') return num(before, 'gratuitousCents') !== num(after, 'gratuitousCents')
        return typeof d.old === 'number' && typeof d.now === 'number' && isRecord(after) && d.now - d.old === (shift.get(String(after.costItemId)) ?? 0)
      }
      if (c.inner === '.selfUsedShareCents') return shareHolds(stock, c)
      if (c.inner.endsWith('.privateCents') || c.inner.endsWith('.deductiblePercent')) return gaps !== null
      if (!/\.surplus\w+Cents$/.test(c.inner)) return true
      return typeof d.old === 'number' && typeof d.now === 'number' && d.now - d.old === num(at(c.old, '.expenses'), 'deductibleCents') - num(at(c.now, '.expenses'), 'deductibleCents')
    },
    sentence: 'Anlage V bei verbilligter Vermietung: Gehörte die Wohnung zeitweise nicht zur Abrechnung, fehlten in Version 0.29.0 die Umlagen dieser Zeit in der Quote, und Mietfuchs konnte zu Unrecht kürzen. Jetzt zählen für diese Zeit die vereinbarten Vorauszahlungen. Gibt es keine, nennt Mietfuchs die Zeit und kürzt nur, wenn auch die höchsten denkbaren Umlagen nichts ändern könnten; sonst wird nicht gekürzt, bis Sie auf der Seite Steuer unter „Direkt gezahlte Kosten“ eintragen, was der Mieter in dieser Zeit gezahlt hat, oder 0 € (#1423).',
    example: () => branchCase('Verbilligte Wohnung zeitweise außerhalb der Abrechnung', 10).stock,
    exampleOptions: () => branchCase('Verbilligte Wohnung zeitweise außerhalb der Abrechnung', 10).options,
  },
  {
    id: 'umlagen-der-gebuchten-tage',
    issue: 1439,
    kernel: 'kern029',
    kinds: ['steuer'],
    path: new RegExp(TAX_PATH),
    // Nur im Jahr eines Kaufs oder Verkaufs und nur, wenn die Abrechnung bei einem Mietverhältnis der Karte nicht alle Tage bucht
    // (`billedPart`, Tag für Tag gezählt). Seine Umlagen sind die von 0.29.0 mal dem Verhältnis der gezählten Tage; alles Übrige am Blatt
    // folgt daraus (`taxFollows`).
    when: (d, stock, c) => {
      const list = verifiedSettlements(stock, c)
      return list !== null && notesHold(stock, c) && (!hasUnbilled(c.now) || unbilledHolds(stock, c))
        && records(at(c.now, '.cheapRent.units')).some((u) => records(u.tenancies).some((t) => billedPart(stock, c, t.tenancyId) !== null)) && taxFollows(d, stock, c, list)
    },
    sentence: 'Anlage V im Jahr des Kaufs oder Verkaufs bei verbilligter Vermietung: In Version 0.29.0 zählten die Umlagen auch in Monaten, in denen die Wohnung nicht zur Abrechnung gehörte oder selbst genutzt war. Jetzt zählen nur die Monate, für die die Abrechnung sie bucht; Quote und abziehbarer Betrag können sich dadurch ändern (#1439).',
    example: () => branchCase('Kauf und Verkauf mit verteiltem Rest des Hauptzählers', 2).stock,
    exampleOptions: () => branchCase('Kauf und Verkauf mit verteiltem Rest des Hauptzählers', 2).options,
  },
  {
    id: 'nicht-vereinbart-trotzdem-gekuerzt',
    issue: 1458,
    kernel: 'kern029',
    kinds: ['steuer'],
    path: new RegExp(TAX_PATH),
    // Nur ein Blatt mit einer Position, deren Anteil die Abrechnung für einen verbilligten Mieter beim Vermieter führt (`keptByLandlord`), und die
    // heute anders kürzt als damals. Die Kürzung jeder Position und das Blatt im Ganzen bindet `taxFollows`; die Umlagen bleiben gleich.
    when: (d, stock, c) => {
      if (privateElsewhere(stock, c)) return false
      const list = verifiedSettlements(stock, c)
      const before = records(at(c.old, '.expenses.items'))
      const cheap = records(at(c.now, '.cheapRent.units')).flatMap((u) => records(u.tenancies)).filter((t) => t.verdict === 'split').map((t) => t.tenancyId)
      const own = records(at(c.now, '.expenses.items')).some((x, i) => {
        return num(x, 'gratuitousCents') !== num(before[i], 'gratuitousCents') && cheap.some((id) => keptByLandlord(stock, x.costItemId, id))
      })
      return list !== null && own && notesHold(stock, c) && (!hasUnbilled(c.now) || unbilledHolds(stock, c)) && taxFollows(d, stock, c, list)
    },
    sentence: 'Anlage V bei verbilligter Vermietung: Eine Kostenart, die mit dem Mieter nicht vereinbart ist, oder eine Arbeit, die er selbst erledigt, blieb in Version 0.29.0 ungekürzt; bei Pauschale oder Inklusivmiete kürzte sie nach Wohnfläche. Jetzt kürzt Mietfuchs in allen diesen Fällen den Anteil, den die Abrechnung für die Wohnung bei Ihnen führt (#1458).',
    example: () => branchCase('Verbilligte Wohnung mit nicht vereinbarten Kosten', 4).stock,
    exampleOptions: () => branchCase('Verbilligte Wohnung mit nicht vereinbarten Kosten', 4).options,
  },
  {
    id: 'kuerzung-nach-flaeche-und-tagen',
    issue: 1441,
    kernel: 'kern029',
    kinds: ['steuer'],
    path: new RegExp(TAX_PATH),
    // Nur ein Blatt mit einem Satz zur Kürzung nach Fläche und Tagen, und jeder Satz steht zu Recht (`notesHold`): eine Position, die die
    // Abrechnung nicht verteilt hat (#1441), oder ein Teil nach Fläche neben Anteilen laut Abrechnung (#1442). Das Blatt im Ganzen
    // bindet `taxFollows`.
    when: (d, stock, c) => {
      if (privateElsewhere(stock, c)) return false
      const list = verifiedSettlements(stock, c)
      return list !== null && hasNotes(c.now) && notesHold(stock, c) && (!hasUnbilled(c.now) || unbilledHolds(stock, c)) && taxFollows(d, stock, c, list)
    },
    sentence: 'Anlage V bei verbilligter Vermietung: Hatte die Abrechnung eine Position nicht verteilt, etwa ohne Zählerstände, blieb sie in Version 0.29.0 ungekürzt. Jetzt kürzt Mietfuchs sie nach Wohnfläche und Tagen (#1441). Gehört eine Wohnung nicht zur Abrechnung, zählt zuerst ihr Teil nach Fläche und Tagen, oder nach ihrem Zähler, wenn er abgelesen ist (#1454); den Rest teilen sich die übrigen wie in der Abrechnung. In Version 0.29.0 konnten alle Anteile zusammen mehr als der abziehbare Betrag sein (#1442). Dasselbe gilt, wenn nur für eine verbilligte Wohnung die Ablesung oder die Personenzahl fehlt; sie blieb bisher ungekürzt (#1451, #1617).',
    example: () => withCheapRent(baseCompareStock(69)),
  },
  {
    id: 'zimmer-nicht-ausserhalb',
    issue: 1453,
    kernel: 'kern029',
    kinds: ['steuer'],
    path: new RegExp(`${TAX_PATH}|^steuer/[^/]+/\\d{4}\\.expenses\\.items\\[\\d+\\]\\.(allocation|areaPrivateCents)$|^steuer/[^/]+/\\d{4}\\.excludedExists$`),
    // Nur ein Blatt mit einer Position, die 0.29.0 allein wegen einer Wohnung mit Zimmern nach Fläche aufteilte (`roomPrivate`): Ihr privater
    // Teil ist genau der Eigenanteil der Abrechnung, den 0.29.0 daneben nannte, und die Fläche steht jetzt zum Vergleich. Alles Übrige bindet
    // `taxFollows`.
    when: (d, stock, c) => {
      const units = listOf(stock, 'units').filter((u) => u.propertyId === propertyOf(c))
      // Der Hinweis „Wohnungen außerhalb der Abrechnungseinheit“ entfällt, wenn nur Wohnungen mit Zimmern ihn auslösten.
      if (c.inner === '.excludedExists') return d.old === true && d.now === false && units.some((u) => typeof u.parentUnitId === 'string') && outsideUnits(stock, c).size === 0
      const list = verifiedSettlements(stock, c)
      const moved = roomPrivate(stock, c)
      if (list === null || moved.size === 0 || !notesHold(stock, c) || (hasUnbilled(c.now) && !unbilledHolds(stock, c))) return false
      const place = /^(\.expenses\.items\[\d+\])\.(allocation|areaPrivateCents|settlementPrivateCents|steps)/.exec(c.inner)
      const [old, now] = [at(c.old, place?.[1] ?? '-'), at(c.now, place?.[1] ?? '-')]
      if (place && isRecord(old) && isRecord(now) && moved.has(String(now.costItemId))) {
        if (!taxFollows(d, stock, { ...c, inner: '.expenses.deductibleCents' }, list)) return false
        return place[2] === 'areaPrivateCents' ? d.now === old.privateCents : place[2] === 'settlementPrivateCents' ? d.now === null : true
      }
      return !place?.[2]?.startsWith('a') && taxFollows(d, stock, c, list)
    },
    sentence: 'Anlage V bei Eigennutzung: Eine Wohnung, die zimmerweise vermietet ist, galt in Version 0.29.0 als Einheit außerhalb der Abrechnung. Deshalb wurden umlagefähige Kosten nach Wohnfläche aufgeteilt statt nach dem Schlüssel der Abrechnung. Jetzt zählen nur ihre Zimmer; der private Teil kann dadurch höher oder niedriger sein (#1453).',
    example: () => branchCase('Personenschlüssel mit Tagen ohne Einheit und Zimmer ohne Personenzahl', 7).stock,
    exampleOptions: () => branchCase('Personenschlüssel mit Tagen ohne Einheit und Zimmer ohne Personenzahl', 7).options,
  },
  ...([1588, 1590, 1609, 1434, 1442, 1467, 1488, 1493, 1494, 1502, 1509, 1514, 1529] as const).map((issue): AllowedDifference => ({
    id: { 1588: 'mieter-nach-eigennutzung-mit-bewohnern', 1590: 'eigene-wohnung-ohne-personenzahl-umbau', 1609: 'wohnung-ohne-flaeche-am-zaehler', 1434: 'privater-teil-der-besitzzeit', 1467: 'privater-teil-tage-ausserhalb', 1488: 'einheit-nimmt-nicht-teil', 1493: 'privater-teil-ohne-einzelbetrag', 1494: 'privater-teil-vorwegabzug-ohne-menge', 1442: 'vorwegabzug-neben-einheit-ausserhalb', 1502: 'tage-ohne-personen-nach-flaeche', 1509: 'rest-nach-flaeche-an-alle', 1514: 'ueberschneidung-einmal-gekuerzt', 1529: 'eigennutzung-neben-einheit-ausserhalb' }[issue],
    issue,
    kernel: 'kern029',
    kinds: ['steuer'],
    path: new RegExp(`${TAX_PATH}|^steuer/[^/]+/\\d{4}${PRIVATE_PATH.source}`),
    // Nur ein Blatt in dieser Lage (`privateWindowCase`). Der private Teil jeder Position ist der nach der Tagesrechnung
    // (`privateByWindow`), alles Übrige am Blatt folgt daraus (`taxFollows`).
    when: (d, stock, c) => privateWindowChange(issue, d, stock, c),
    sentence: issue === 1588
      ? 'Anlage V nach Personen: Haben Sie eine Wohnung zwischendurch selbst genutzt und lief das Mietverhältnis danach weiter, zählte Version 0.29.0 die Zeit danach mit einer Person. Jetzt zählen die wirklichen Bewohner; der private Teil kann dadurch höher oder niedriger sein (#1588). Die Abrechnung der Mieter ändert sich nicht.'
      : issue === 1590
      ? 'Anlage V nach Personen: Fehlte die Personenzahl Ihrer eigenen Wohnung und wurde ein Laden im Jahr zur Wohnung oder fehlte auch die Fläche, setzte Version 0.29.0 zu wenig als privat an. Jetzt gilt die Wohnseite für die Zeit Ihrer Eigennutzung ganz als privat, bis Sie die Personenzahl eintragen (#1590). Die Abrechnung der Mieter ändert sich nicht.'
      : issue === 1609
      ? 'Anlage V nach Verbrauch: Fehlte einer Wohnung die Fläche, zählte sie in Version 0.29.0 mit 0 m², wo Kosten mangels Messwerten nach Wohnfläche geteilt werden, und die übrigen trugen ihren Teil mit. Jetzt zählt sie mit der durchschnittlichen Fläche der übrigen; der Rechenweg nennt sie (#1609). Bitte tragen Sie die Fläche ein.'
      : issue === 1529
      ? 'Anlage V bei Eigennutzung: Gehörte eine Einheit nicht zur Abrechnung, teilte Version 0.29.0 den Anteil Ihrer eigenen Wohnung nach Wohnfläche auf, auch bei Kosten nach Personen, Einheiten, Geräten oder Miteigentumsanteilen. Jetzt geht nur der Teil der Einheit außerhalb nach Fläche, den Rest teilen alle übrigen im Verhältnis der Abrechnung (#1529). Die Abrechnung der Mieter ändert sich nicht.'
      : issue === 1488
      ? 'Anlage V nach Verbrauch: Der Teil einer Wohnung oder eines Zimmers, das an der Kostenposition nicht teilnimmt, dessen Verbrauch die Rechnung aber enthält, blieb in Version 0.29.0 immer abziehbar. Jetzt folgt er der Nutzung: selbst genutzt ist er privat, verbilligt vermietet wird er gekürzt (#1488). Die Abrechnung der Mieter ändert sich nicht.'
      : issue === 1442
      ? 'Anlage V mit Vorwegabzug für Gewerbe: Lag eine Einheit außerhalb der Abrechnung, teilte Version 0.29.0 die Kosten nach Wohnfläche über das ganze Haus und ließ den Vorwegabzug weg. Jetzt gilt erst der Vorwegabzug, dann in jeder Seite die Fläche (#1442). Die Abrechnung der Mieter ändert sich nicht.'
      : issue === 1502
      ? 'Anlage V: Kosten für Zeiten und Zimmer, in denen niemand mit Personen eingetragen ist, blieben in Version 0.29.0 ganz abziehbar. Jetzt gehen sie nach Wohnfläche an die beteiligten Wohnungen oder Zimmer; Ihr eigener Teil ist privat, der einer verbilligt vermieteten wird gekürzt (#1502, #1508). Die Abrechnung der Mieter ändert sich nicht.'
      : issue === 1509
      ? 'Anlage V: Was vereinbarte Anteile, Einzelbeträge oder die Wohnungszähler keiner Wohnung zuordnen, blieb in Version 0.29.0 ganz abziehbar. Jetzt geht es nach Wohnfläche und Tagen an alle beteiligten Wohnungen; Ihr eigener Teil ist privat, der einer verbilligt vermieteten wird gekürzt (#1509). Die Abrechnung der Mieter ändert sich nicht.'
      : issue === 1514
      ? 'Anlage V: Überschnitten sich zwei Mietverhältnisse einer Wohnung, zählte die Wohnung in Version 0.29.0 für diese Tage doppelt, und die Kürzung bei verbilligter Vermietung war falsch. Jetzt zählt sie je Tag einmal, für das früher begonnene Mietverhältnis; nach Personen zählen weiter beide Haushalte (#1514). Die Abrechnungen der Mieter ändern sich nicht. Bitte prüfen Sie Einzug und Auszug.'
      : issue === 1493
      ? 'Anlage V bei Eigennutzung: Bei Einzelbeträgen je Mieter ohne Betrag für Ihre eigene Wohnung setzte Version 0.29.0 für sie 0 € privat an. Jetzt geht, was die Beträge offen lassen, nach Wohnfläche und Tagen an alle Wohnungen und Zeiten ohne Betrag; der Teil Ihrer Wohnung ist privat (#1493). Die Abrechnung der Mieter ändert sich nicht.'
      : issue === 1494
      ? 'Anlage V bei Eigennutzung und Vorwegabzug für Gewerbe: War zeitweise nur Ihre eigene Wohnung neben dem Gewerbe da und hatte sie nichts, wonach sich die Kosten verteilen, etwa kein Gerät, setzte Version 0.29.0 für sie 0 € privat an, und blieb das Gewerbe das ganze Jahr, nur den Teil nach Fläche. Jetzt ist der ganze Teil dieser Seite privat (#1494). Die Abrechnung der Mieter ändert sich nicht.'
      : issue === 1434
      ? 'Anlage V bei Eigennutzung im Jahr des Kaufs oder Verkaufs: In Version 0.29.0 zählte der private Teil der Kosten über das ganze Kalenderjahr, auch die Zeit vor dem Kauf und nach dem Verkauf. Jetzt zählt nur die Eigennutzung in der Zeit, in der Ihnen das Haus gehört (#1434). Bitte sehen Sie die Anlage V dieses Jahres neu an.'
      : 'Anlage V bei Eigennutzung: Lag eine Einheit nur an einzelnen Tagen außerhalb der Abrechnung, teilte Version 0.29.0 die Kosten für das ganze Jahr nach Wohnfläche auf. Jetzt geht nur der Teil dieser Einheit und nur an diesen Tagen nach Fläche, alles Übrige folgt der Abrechnung (#1529). Haben Sie Anteile vereinbart, gelten an diesen Tagen die vereinbarten Anteile, auch 0 %, sofern jede Wohnung einen hat (#1467, #1497).',
    example: () => privateExample(issue).stock,
    exampleOptions: () => privateExample(issue).options,
  })),
  {
    id: 'vergleich-nach-flaeche-heizperiode',
    issue: 1603,
    kernel: 'kern029',
    kinds: ['steuer'],
    path: /^steuer\/[^/]+\/\d{4}\.expenses\.items\[\d+\]\.areaPrivateCents$/,
    // Nur das Vergleichsfeld einer Heizposition mit eigener Heizperiode in der Abrechnung des Hauses, auch wenn ihr privater Teil derselbe bleibt.
    when: (d, stock, c) => typeof d.old === 'number' && typeof d.now === 'number' && areaInHeatingPeriod(stock, c) === d.now,
    sentence: 'Anlage V bei einer eigenen Heizperiode: Zum Vergleich nennt Mietfuchs auch den privaten Teil nach Wohnfläche. Version 0.29.0 zählte dafür die Tage der Eigennutzung im Abrechnungszeitraum des Hauses, jetzt zählen die in der Heizperiode (#1603).',
    example: () => ownAfterHeatingPeriod(),
    exampleOptions: () => ({ year: 2027 }),
  },
  {
    id: 'restcent-genau-halber-cent',
    issue: 1432,
    kernel: 'kern029',
    kinds: ['abrechnung'],
    path: /^abrechnung\/[^/]+\/(anlage:[^/]+\/)?[^/.]+\.statements\[\d+\]\.rows\[\d+\]\.steps\[\d+\]\.term$/,
    // Kein Betrag ändert sich, nur das Kennzeichen „Restcent“ am Rechenweg fällt weg: Der Anteil liegt genau auf einem halben
    // Cent, und aufgerundet ist er die gewöhnliche Rundung. Geprüft an der Zeile: gleicher Anteil wie in 0.29.0, und der
    // Schritt davor nennt ein Ergebnis auf den halben Cent, das aufgerundet dieser Anteil ist. Umgekehrt kommt es dazu, wo der Anteil abgerundet ist und 0.29.0 das nicht nannte.
    when: (d, _stock, c) => {
      const place = /^(\.statements\[\d+\]\.rows\[\d+\])\.steps\[(\d+)\]\.term$/.exec(c.inner)
      const added = d.old === undefined && d.now === 'largestRemainder'
      if (!(added || (d.old === 'largestRemainder' && d.now === undefined)) || !place) return false
      const [before, after] = [at(c.old, place[1] ?? ''), at(c.now, place[1] ?? '')]
      const step = records(at(after, '.steps'))[Number(place[2]) - 1]
      const exact = /= (-?[\d.]+),(\d\d)5 €$/.exec(String(step?.value ?? ''))
      const down = Number(`${(exact?.[1] ?? '').replaceAll('.', '')}${exact?.[2] ?? ''}`)
      return exact !== null && num(before, 'shareCents') === num(after, 'shareCents') && num(after, 'shareCents') === down + (added ? 0 : Math.sign(down || 1))
    },
    sentence: 'Rechenweg: Liegt ein Anteil genau auf einem halben Cent, nannte Version 0.29.0 das Aufrunden manchmal eine Abweichung von der gewöhnlichen Rundung. Der Hinweis ist dort weg, und er steht jetzt da, wo der halbe Cent abgerundet ist; die Beträge sind dieselben (#1432).',
    example: () => distributionCase(270).stock,
    exampleOptions: () => distributionCase(270).options,
  },
  {
    id: 'co2-abzug-halber-cent',
    issue: 1432,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export', 'probelauf'],
    path: /^(abrechnung|export|probelauf)\/[^/]+\/(anlage:[^/]+\/)?[^/.]+(\.json)?\.(heating\[\d+\]\.(co2\.(landlordCents|tenants\[\d+\]\.(landlord|tenant)Cents)|self\.units\[\d+\]\.users\[\d+\]\.(heating|water)Co2Cents)|landlord\.(totalCents|rows\[\d+\]\.(shareCents|totalCents|landlordParts\[\d+\]\.cents))|statements\[\d+\]\.(balanceCents|totalShareCents|rows\[\d+\]\.(shareCents|totalCents)|charge\.(costsCents|exemptCents|balance\.(grossCents|netCents)))|claimsCents|tenants\[\d+\]\.balanceCents)$/,
    when: (d, _stock, c) => co2HalfCent(d, c),
    sentence: 'CO₂-Abzug: Liegt der Anteil des Vermieters an den CO₂-Kosten oder bei hälftiger Teilung nach § 5a an Netzentgelten und Biobrennstoff genau auf einem halben Cent, rundete Version 0.29.0 ihn manchmal ab. Jetzt bekommt ein Mieter einen Cent mehr abgezogen (#1432).',
    example: () => branchCase('hälftige Teilung nach § 5a CO2KostAufG', 41).stock,
    exampleOptions: () => branchCase('hälftige Teilung nach § 5a CO2KostAufG', 41).options,
  },
  {
    id: 'etagenheizung-co2-summe',
    issue: 1432,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export'],
    path: /^(abrechnung|export)\/[^/]+\/(anlage:[^/]+\/)?[^/.]+(\.json)?\.heating\[\d+\]\.co2\.tenants\[\d+\]\.tenantCents$/,
    // Der Ausweis bei der Etagenheizung: Der Anteil des Vermieters ist gebucht und derselbe wie in 0.29.0, der des Mieters ist jetzt der Rest.
    // Entweder waren beide Teile in dieselbe Richtung gerundet, dann ist es genau ein Cent weniger oder mehr, oder es gilt die hälftige Teilung nach § 5a (#1455), dann
    // darf der Unterschied größer sein. Alle Anteile zusammen sind nie mehr als die CO₂-Kosten.
    when: (d, stock, c) => {
      const place = /^(.*\.co2)(\.tenants\[\d+\])\.tenantCents$/.exec(c.inner)
      const [old, now] = [at(c.old, `${place?.[1] ?? ''}`), at(c.now, `${place?.[1] ?? ''}`)]
      const landlord = (x: unknown): string => JSON.stringify(records(at(x, '.tenants')).map((t) => [t.tenancyId, t.landlordCents]))
      const plants = listOf(stock, 'heatingPlants').filter((p) => p.supply === 'perUnit')
      if (plants.length === 0 || typeof d.old !== 'number' || typeof d.now !== 'number' || landlord(old) !== landlord(now)) return false
      if (sum(records(at(now, '.tenants')).map((t) => num(t, 'landlordCents') + num(t, 'tenantCents'))) > num(now, 'totalCents')) return false
      // Die CO₂-Kosten eines Mieters laut dem Abzug auf seinem Blatt: die der Wohnung mal seinem Anteil an ihren Heizkosten. Alle Mieter einer
      // Wohnung zusammen ergeben sie auf den Cent; bei wem der Restcent liegt, entscheidet ihr größter Rest.
      const statements = records(at(c.all.now[c.at.replace(/^export/, 'abrechnung').replace(/\.json$/, '')], '.statements'))
      const exactOf = (tenancyId: unknown): number => {
        const [flat, share] = statements.filter((x) => x.tenancyId === tenancyId).flatMap((x) => records(x.rows)).filter((r) => r.kind === 'co2Relief').flatMap((r) => records(r.steps).slice(0, 2))
          .map((x) => [...String(x.value).matchAll(/-?[\d.]+,\d+(?= €)/g)].map((m) => factorOf(m[0])))
        return flat?.[0] !== undefined && share?.[1] !== undefined && share[2] ? (flat[0] * share[1] * 100) / share[2] : NaN
      }
      const own = at(now, place?.[2] ?? '-')
      const flatOf = (x: unknown): unknown => (isRecord(x) ? tenancyOf(stock, x.tenancyId)?.unitId : undefined)
      const flatmates = records(at(now, '.tenants')).filter((x) => flatOf(x) === flatOf(own))
      const off = (list: readonly unknown[]): number => Math.abs(sum(list.map((x) => num(x, 'landlordCents') + num(x, 'tenantCents') - (isRecord(x) ? exactOf(x.tenancyId) : NaN))))
      return off([own]) < 1 && off(flatmates) <= 0.51 && (Math.abs(d.now - d.old) === 1 || plants.some((p) => typeof p.gmodg43InstalledOn === 'string'))
    },
    sentence: 'Etagenheizung: Im Ausweis der CO₂-Kosten ergaben der Anteil des Vermieters und die Anteile der Mieter zusammen manchmal einen Cent mehr oder weniger als die Kosten. Bei hälftiger Teilung nach § 5a war der Anteil des Mieters mit der falschen Aufteilung genannt (#1455). Jetzt geht die Summe auf; was die Mieter zahlen, ändert sich nicht (#1432).',
    example: () => branchCase('Etagenheizungen auf Vertrag des Vermieters', 40).stock,
    exampleOptions: () => branchCase('Etagenheizungen auf Vertrag des Vermieters', 40).options,
  },
  {
    id: 'zentrale-heizung-co2-summe',
    issue: 1460,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export'],
    path: /^(abrechnung|export)\/[^/]+\/(anlage:[^/]+\/)?[^/.]+(\.json)?\.heating\[\d+\]\.co2\.tenants\[\d+\]\.tenantCents$/,
    // Wie bei der Etagenheizung: Der gebuchte Anteil des Vermieters bleibt, der genannte des Mieters genau ein Cent anders (`restCentHolds`).
    when: (d, stock, c) => {
      const place = /^(.*\.co2)(\.tenants\[\d+\])\.tenantCents$/.exec(c.inner)
      const [old, now] = [at(c.old, place?.[1] ?? '-'), at(c.now, place?.[1] ?? '-')]
      // Den Anteil des Vermieters ändert höchstens der Restcent von #1432, und den deckt nur jener Eintrag.
      const [before, after] = [records(at(old, '.tenants')), records(at(now, '.tenants'))]
      const landlordHolds = before.length === after.length && after.every((t, i) => t.tenancyId === before[i]?.tenancyId && Math.abs(num(t, 'landlordCents') - num(before[i], 'landlordCents')) <= 1)
      if (listOf(stock, 'heatingPlants').every((p) => p.supply === 'perUnit') || typeof d.old !== 'number' || typeof d.now !== 'number' || Math.abs(d.now - d.old) !== 1 || !landlordHolds) return false
      return restCentHolds(now, at(now, place?.[2] ?? '-'))
    },
    sentence: 'Zentrale Heizung: Im Ausweis der CO₂-Kosten ergaben der Anteil des Vermieters und die Anteile der Mieter zusammen manchmal einen Cent mehr oder weniger als die Kosten. Jetzt geht die Summe auf; was die Mieter zahlen, ändert sich nicht (#1460).',
    example: () => branchCase('eigene Heizkostenabrechnung', 1).stock,
    exampleOptions: () => branchCase('eigene Heizkostenabrechnung', 1).options,
  },
  {
    id: 'abrechnung-bleibt-bezahlt',
    issue: 1336,
    kernel: 'kern029',
    kinds: ['offene-posten'],
    path: /^offene-posten\/[^/]+\.claims\[\d+\]\.(openCents|payments(\.length|\[\d+\](\.(cents|date|paymentId|vatCents))?)?)$/,
    // Nur wo eine frühere Abrechnung nach einer späteren abgeschlossen wurde, und nur wenn die Ansicht von heute alles
    // einhält, was die neue Reihenfolge der Tilgung nicht ändern darf (`claimsHold`).
    // Offen: Unter mehreren Posten, die es beim Eingang der Zahlung schon gab, prüft die Bedingung nicht, dass der zuerst
    // entstandene zuerst getilgt wird.
    when: (_d, stock, c) => closedOutOfOrder(stock, c.at.split('/')[1] ?? '') && claimsHold(stock, c.old, c.now),
    sentence: 'Nachzahlungen und Guthaben aus Abrechnungen: Eine Zahlung ohne Zuordnung gleicht jetzt zuerst aus, was es bei ihrem Eingang schon gab. Weil Sie eine ältere Abrechnung nach einer jüngeren abgeschlossen haben, verteilt sich auf beide anders, was offen ist; insgesamt bleibt es gleich (#1336).',
    example: () => withLateClosing(baseCompareStock(6)),
  },
  {
    id: 'guthaben-nach-auszug',
    issue: 1288,
    kernel: 'kern029',
    kinds: ['mietkonto'],
    path: /^mietkonto\/[^/]+\/\d{4}\.creditOnly$/,
    // Das Feld gab es in 0.29.0 nicht. Jeder Eintrag nennt ein Mietverhältnis, das vor dem Jahr geendet hat, mit seinem
    // Ende, und als Guthaben genau den Endsaldo, den der **Auszug von 0.29.0** für dieses Mietverhältnis und Jahr ausgab;
    // die Jahre der Herkunft liegen zwischen Beginn der Mietzeit und dem Jahr der Ausgabe.
    when: (d, stock, c) => wasMissing(d) && Array.isArray(d.now) && d.now.length > 0 && records(d.now).length === d.now.length && records(d.now).every((entry) => {
      const t = tenancyOf(stock, entry.tenancyId)
      const account = at(c.all.old[`auszug/${propertyOf(c)}/${yearOf(c)}/${String(entry.tenancyId)}`], '.account')
      const years = Array.isArray(entry.years) ? entry.years : []
      return t !== undefined && typeof t.end === 'string' && t.end < `${yearOf(c)}-01-01` && entry.end === t.end
        && num(entry, 'creditCents') > 0 && isRecord(account) && entry.creditCents === account.closingBalanceCents
        && years.length > 0 && years.every((y) => typeof y === 'number' && y >= Number(String(t.start).slice(0, 4)) - 1 && y <= Number(yearOf(c)))
    }),
    sentence: 'Mietkonto: Ein Guthaben aus zu viel gezahlter Miete nach dem Auszug steht jetzt auch in späteren Jahren da, mit dem Jahr, aus dem es stammt. Version 0.29.0 zeigte es nur in der Akte des Mieters (#1288).',
    example: () => baseCompareStock(5),
  },
  {
    id: 'rueckgabe-mit-monat',
    issue: 1532,
    kernel: 'kern029',
    kinds: ['mietkonto', 'auszug', 'steuer', 'abrechnung'],
    // Nur die Aufteilung auf Monate und was daraus offen ist; kein Saldo, keine Summe des Gezahlten, kein Betrag der Abrechnung.
    path: /^(mietkonto\/[^/]+\/\d{4}\.(rows\[\d+\]\.(months\[\d+\]|notDemandable|openMonths|arrearsCents)|totals\.(openCents|notDemandableCents)).*|auszug\/[^/]+\/\d{4}\/[^/.]+(\.row|\.account)?\.(months\[\d+\]|open\b|openTotalCents|openMonths|arrearsCents|notDemandable).*|steuer\/[^/]+\/\d{4}\.income\.received\..+|abrechnung\/[^/]+\/[^/.]+\.(prepaymentArrears.*|notices\{[+-]prepayment\.arrears@.*))$/,
    when: returnHolds,
    sentence: 'Mietkonto: Ging eine Miete zurück und steht an der Rückgabe ein Monat, nahm Version 0.29.0 trotzdem die zuletzt bezahlten Monate zurück. Jetzt rechnet das Mietkonto, als wäre die Zahlung für diesen Monat nie gekommen; offen kann deshalb ein anderer Monat sein, und die Einnahme kann in der Steuer zu einem anderen Jahr gehören. Die Summe der Zahlungen ändert sich nicht (#1532).',
    example: () => namedReturnStock('sameDay'),
  },
  {
    id: 'kaltmiete-fehlt',
    issue: 1295,
    kernel: 'kern029',
    kinds: ['mietkonto', 'auszug'],
    path: /^(mietkonto\/[^/]+\/\d{4}\.rows\[\d+\]|auszug\/[^/]+\/\d{4}\/[^/.]+\.(row|account))\.(rentUnknown|zeroRent)$/,
    // Zwei neue Kennzeichen, vorher nicht vorhanden, je nach ihrer Definition (calc.ts, `rentUnknownOf`) am
    // Mietverhältnis der Zeile und an den Salden, die 0.29.0 für sie ausgab:
    //   - „Kaltmiete fehlt“: Die Mietzeit beginnt vor der ersten hinterlegten Kaltmiete und spätestens im Jahr, und das
    //     Konto steht am Anfang oder Ende des Jahres im Guthaben.
    //   - „keine Miete vereinbart“: Das Soll des Jahres ist 0, und bis zum Jahr ist eine Kaltmiete hinterlegt.
    when: (d, stock, c) => {
      if (!wasMissing(d) || d.now !== true) return false
      const place = ledgerPlace(c)
      const t = tenancyOf(stock, place.tenancyId)
      if (t === undefined) return false
      if (c.inner.endsWith('.zeroRent')) return isRecord(place.row) && place.row.sollYearCents === 0 && firstRentMonth(t) <= `${yearOf(c)}-12`
      const credit = num(place.row, 'openingBalanceCents') > 0 || num(place.row, 'closingBalanceCents') > 0 || num(place.account, 'closingBalanceCents') > 0
      return credit && String(t.start).slice(0, 7) < firstRentMonth(t) && String(t.start).slice(0, 4) <= yearOf(c)
    },
    sentence: 'Mietkonto: Wo für einen Teil der Mietzeit keine Kaltmiete hinterlegt ist, steht jetzt, dass sie fehlt, statt „vorausbezahlt“. Rückstand und Summen sind dieselben (#1295).',
    example: () => withRentGap(baseCompareStock(1)),
  },
  {
    id: 'rueckstand-evtl-mehr',
    issue: 1297,
    kernel: 'kern029',
    kinds: ['mietkonto', 'auszug'],
    path: /^(mietkonto\/[^/]+\/\d{4}\.rentGaps|auszug\/[^/]+\/\d{4}\/[^/.]+\.rentGap)$/,
    // Ein neues Feld, vorher nicht vorhanden. Am Auszug: Der Zeitraum endet im Monat vor der ersten hinterlegten
    // Kaltmiete (höchstens am Tag der Rechnung, am Jahresende oder mit dem Auszug) und beginnt nicht vor der Mietzeit. In der Liste des
    // Mietkontos: jeder Eintrag ist der Auszug desselben Mietverhältnisses und Jahres, und nur mit einem Betrag über 0.
    // Offen: „etwa mehr offen“ ist der Unterschied zu einer zweiten Tilgung ab der ersten bekannten Kaltmiete; die rechnet
    // hier nichts nach. Gebunden ist der Betrag nur nach oben, durch die Mietzahlungen des Mietverhältnisses bis zum Tag.
    when: (d, stock, c) => {
      if (!wasMissing(d)) return false
      const gapHolds = (gap: unknown, tenancyId: unknown): boolean => {
        const t = tenancyOf(stock, tenancyId)
        if (t === undefined || !isRecord(gap) || typeof gap.from !== 'string' || typeof gap.to !== 'string') return false
        const first = firstRentMonth(t)
        const until = [monthBefore(first), c.asOf.slice(0, 7), `${yearOf(c)}-12`, ...(typeof t.end === 'string' ? [t.end.slice(0, 7)] : [])].sort()[0]
        const paid = sum(listOf(stock, 'payments').filter((p) => p.tenancyId === t.id && (p.kind ?? 'rent') === 'rent' && String(p.date) <= c.asOf).map((p) => Math.max(0, num(p, 'amountCents'))))
        return String(t.start).slice(0, 7) < first && gap.from <= gap.to && gap.to === until && gap.from >= String(t.start).slice(0, 7)
          && Number.isInteger(gap.possiblyMoreCents) && num(gap, 'possiblyMoreCents') >= 0 && num(gap, 'possiblyMoreCents') <= paid
      }
      if (c.at.startsWith('auszug/')) return gapHolds(d.now, c.at.split('/')[3])
      return Array.isArray(d.now) && d.now.length > 0 && records(d.now).length === d.now.length && records(d.now).every((entry) => {
        const own = at(c.all.now[`auszug/${propertyOf(c)}/${yearOf(c)}/${String(entry.tenancyId)}`], '.rentGap')
        return num(entry, 'possiblyMoreCents') > 0 && gapHolds(entry, entry.tenancyId) && isRecord(own) && own.from === entry.from && own.to === entry.to && own.possiblyMoreCents === entry.possiblyMoreCents
      })
    },
    sentence: 'Mietkonto: Ist für den Anfang der Mietzeit keine Kaltmiete eingetragen, nennt Mietfuchs jetzt, wie viel etwa mehr offen sein kann. Rückstand, Summen und Steuer ändern sich dadurch nicht (#1297).',
    example: () => withRentGap(baseCompareStock(1)),
  },
  {
    id: 'personentage-vor-einzug',
    issue: 1362,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export', 'rohwerte', 'rechnung', 'probelauf', 'steuer'],
    path: new RegExp(`${DISTRIBUTION_PATH('|personDays').source.slice(0, -1)}|^abrechnung/[^/]+/(anlage:[^/]+/)?[^/.]+\\.notices\\{-heating\\.not-by-consumption@costItem:[^}]+\\}$|^abrechnung/[^/]+/(anlage:[^/]+/)?[^/.]+\\.(legalBasis\\.values\\{-hkv\\.(consumption-share|cut\\.not-by-consumption)\\}|statements\\[\\d+\\]\\.suggestionScaling)$|^abrechnung/[^/]+/(anlage:[^/]+/)?[^/.]+\\.notices\\{(-prepayment\\.heating-share-unchanged|\\+basis\\.tenancy-no-persons)@tenancy:[^}]+\\}$|${RELATIVE_PATH}|${FOLLOW_UP_PATH}`),
    // Nur Positionen nach Personen (auch der Rest des Hauptzählers nach Personen), und nur in einer Abrechnung mit einem
    // Mietverhältnis, vor dessen Einzug im Zeitraum mehr als eine Stufe der Personenzahl liegt (`ISSUE_ITEMS`). Die Verteilung jeder geänderten Position bestätigt der unabhängige
    // Rechner Tag für Tag; die Personentage eines Mieters sind die Tag für Tag gezählten. Dazu, was daraus folgt: ein Hinweis auf
    // eine Kürzung, die es nicht mehr gibt (`cutNoticeGone`, `cutLawGone`), ein Mieter ganz ohne Kosten (`nothingToScale`), Probelauf,
    // Rechnung und Anlage V (`followsDistribution`).
    when: (d, stock, c) => {
      if (GONE_CUT_NOTICE.test(c.inner)) return cutNoticeGone(d, stock, c)
      if (GONE_CUT_LAW.test(c.inner)) return cutLawGone(d, stock, c)
      if (SCALING.test(c.inner)) return nothingToScale(d, stock, c)
      if (TENANCY_NOTICE.test(c.inner)) return tenancyNoticeHolds(stock, c)
      if (/^\.(costModels|income)\./.test(c.inner)) return relativesHold(stock, c)
      if (/^(probelauf|rechnung|steuer)\//.test(c.at)) return followsDistribution(1362, d, stock, c)
      // Die Personentage stehen auch an einer Abrechnung, in der keine Position nach Personen verteilt wird (etwa der
      // getrennten Heizkostenabrechnung); dort bindet allein die Zählung Tag für Tag.
      if (c.inner.endsWith('.personDays')) {
        const v = verifiedAt(stock, c)
        const statement = at(c.now, parentOf(c.inner))
        return v !== null && stepsBeforeStart(v) && isRecord(statement) && d.now === personDaysOf(v.snapshot, statement.tenancyId)
      }
      return c.inner.startsWith('.notices{') ? reductionGone(1362, d, stock, c) : distributionChange(1362, stock, c)
    },
    sentence: 'Kosten nach Personen: Standen für einen Mieter mehrere Personenzahlen aus der Zeit vor seinem Einzug im Zeitraum, zählte Version 0.29.0 Tage vor dem Einzug mit. Sein Anteil war dadurch zu hoch, der der übrigen Mieter zu niedrig (#1362). Bitte sehen Sie die Abrechnung dieses Zeitraums neu an.',
    example: () => distributionCase(3).stock,
    exampleOptions: () => distributionCase(3).options,
  },
  {
    id: 'rest-nach-den-zaehlern',
    issue: 1367,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export', 'rohwerte', 'rechnung', 'probelauf', 'steuer'],
    path: new RegExp(`${DISTRIBUTION_PATH('').source}|${FOLLOW_UP_PATH}`),
    // Nur Positionen nach Verbrauch, deren Rest des Hauptzählers verteilt wird, und nur wo ein Teil außerhalb der Abrechnung
    // liegt (`ISSUE_ITEMS`). Die Verteilung jeder geänderten Position bestätigt der unabhängige Rechner Tag für Tag.
    // Was daraus im Probelauf und in der Anlage V folgt, bindet wie bei #1421: Salden höchstens um die Cent, die bei den Mietern anders
    // sind, und die Anlage V im Ganzen (`taxFollows`), hier auch im Jahr eines Kaufs oder Verkaufs.
    when: (d, stock, c) => {
      if (c.at.startsWith('rechnung/')) return followsDistribution(1367, d, stock, c)
      if (!/^(steuer|probelauf)\//.test(c.at)) return distributionChange(1367, stock, c)
      const list = verifiedSettlements(stock, c)
      if (list === null || !list.some((v) => [...v.changed.values()].some((x) => issuesOf(x, v).includes(1367)))) return false
      if (c.at.startsWith('probelauf/')) return typeof d.old === 'number' && typeof d.now === 'number' && Math.abs(d.now - d.old) <= personGapShift(list) && !list.some((v) => [...v.changed.values()].some((x) => issuesOf(x, v).includes(1475)))
      return taxFollows(d, stock, c, list) && notesHold(stock, c) && (!hasUnbilled(c.now) || unbilledHolds(stock, c))
    },
    sentence: 'Verbrauchskosten mit verteiltem Rest des Hauptzählers: Gehörte eine Wohnung zeitweise nicht zur Abrechnung, bekam diese Zeit in Version 0.29.0 einen Teil des Rests, den die Zähler der Wohnungen nicht erfassen. Jetzt verteilt sich der Rest nur auf die abgerechnete Zeit; die Anteile der Mieter sind dadurch höher, Ihr Anteil niedriger (#1367). Bitte sehen Sie die Abrechnung dieses Zeitraums neu an.',
    example: () => distributionCase(75).stock,
    exampleOptions: () => distributionCase(75).options,
  },
  {
    id: 'leeres-zimmer-leerstand',
    issue: 1368,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export', 'rohwerte', 'rechnung', 'probelauf', 'steuer'],
    path: new RegExp(`${DISTRIBUTION_PATH('').source}|${FOLLOW_UP_PATH}`),
    // Nur Positionen nach Verbrauch in einem Bestand mit einzeln vermieteten Zimmern. Die leeren Tage eines Zimmers am
    // Zähler seiner Wohnung stehen jetzt unter Leerstand statt unter „außerhalb“; beides trägt der Vermieter. Der Anteil
    // jedes Mieters ist der des unabhängigen Rechners und weicht von 0.29.0 um höchstens einen Cent ab (der Restcent kann
    // wandern, weil über andere Zeilen gerundet wird).
    when: (d, stock, c) => (/^(probelauf|rechnung|steuer)\//.test(c.at) ? followsDistribution(1368, d, stock, c) : distributionChange(1368, stock, c)),
    sentence: 'Verbrauchskosten bei einzeln vermieteten Zimmern: Stand ein Zimmer leer, das am Zähler seiner Wohnung hängt, nannte Version 0.29.0 seinen Anteil „außerhalb der Abrechnung“. Jetzt steht er unter Leerstand. Beides tragen Sie; für einen Mieter kann sich dadurch höchstens ein Cent verschieben (#1368).',
    example: () => distributionCase(1, 'Zimmer').stock,
    exampleOptions: () => distributionCase(1, 'Zimmer').options,
  },
  {
    id: 'leerstand-statt-rest-des-hauptzaehlers',
    issue: 1331,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export'],
    path: /^(abrechnung|export)\/[^/]+\/(anlage:[^/]+\/)?[^/.]+(\.json)?\.landlord\.rows\[\d+\]\.landlordParts(\.length|\[\d+\](\.(cents|reason))?)$/,
    // Nur die Gründe des Vermieteranteils einer Position nach Verbrauch, und nur zwischen „Rest des Hauptzählers“ und
    // „Leerstand“: Der Anteil des Vermieters an der Position, jeder andere Grund und die Verteilung selbst (Rohwerte) sind
    // dieselben wie in 0.29.0; der Rest ist höchstens so groß wie damals, und was er abgibt, steht beim Leerstand.
    when: (_d, stock, c) => {
      const rowPath = c.inner.slice(0, c.inner.indexOf('.landlordParts'))
      const [before, after] = [at(c.old, rowPath), at(c.now, rowPath)]
      if (!isRecord(before) || !isRecord(after) || before.costItemId !== after.costItemId || before.shareCents !== after.shareCents) return false
      if (!(stock.costItems as { id: string; key?: string }[]).some((x) => x.id === after.costItemId && x.key === 'meter')) return false
      const by = (row: Loose): Map<string, number> => new Map(records(row.landlordParts).map((p) => [String(p.reason), num(p, 'cents')]))
      const [o, n] = [by(before), by(after)]
      const moved = ['mainMeterRest', 'vacancy']
      const rest = (m: Map<string, number>): string => JSON.stringify([...m].filter(([reason]) => !moved.includes(reason)).sort())
      const total = (m: Map<string, number>): number => sum(moved.map((reason) => m.get(reason) ?? 0))
      const key = c.at.slice(c.at.indexOf('/') + 1)
      const trace = (side: unknown): string => JSON.stringify((Array.isArray(side) ? side as Loose[] : []).find((t) => t.costItemId === after.costItemId))
      return rest(o) === rest(n) && total(o) === total(n) && Math.abs(n.get('mainMeterRest') ?? 0) < Math.abs(o.get('mainMeterRest') ?? 0)
        && trace(c.all.old[`rohwerte/${key}`]) === trace(c.all.now[`rohwerte/${key}`])
    },
    sentence: 'Vermieteranteil bei Kosten nach Verbrauch: Steht eine Wohnung leer und wird eine andere ohne eigenen Zähler hinter dem Hauptzähler selbst genutzt, heißt der Leerstand jetzt auch so und nicht mehr „Rest des Hauptzählers“. Die Beträge für Mieter und Vermieter bleiben gleich (#1331).',
    example: () => distributionCase(6).stock,
    exampleOptions: () => distributionCase(6).options,
  },
  {
    id: 'heizinfo-nur-abgerechnete',
    issue: 1286,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export'],
    path: /^(abrechnung|export)\/[^/]+\/(anlage:[^/]+\/)?[^/.]+(\.json)?\.heating\[\d+\]\.info\.(users(\.length|\[\d+\](\..+)?)|(uncertain|missing)(\.length|\[\d+\]))$/,
    // Die Angaben nach § 6a HeizkostenV nennen nur noch Mieter, denen Heizkosten abgerechnet werden. Die Liste von heute
    // ist die von 0.29.0 ohne einzelne Nutzer, jeder verbliebene Eintrag unverändert und in derselben Reihenfolge; und
    // jeder weggefallene Nutzer hat in der Abrechnung von 0.29.0 keine Zeile mit einem Betrag der Heizkosten.
    when: (_d, _stock, c) => {
      // Die Listen der unsicheren und fehlenden Angaben nennen nur noch, was einem Abgerechneten fehlt: Die von heute
      // ist die von 0.29.0 ohne einzelne Einträge, in derselben Reihenfolge.
      const list = /^(.*\.info\.(?:uncertain|missing))(\.length|\[\d+\])$/.exec(c.inner)
      if (list) {
        const [before, after] = [at(c.old, list[1] ?? ''), at(c.now, list[1] ?? '')]
        if (!Array.isArray(before) || !Array.isArray(after) || after.length >= before.length) return false
        let from = 0
        return after.every((x) => { const found = before.indexOf(x, from); from = found + 1; return found >= 0 })
      }
      const usersPath = c.inner.slice(0, c.inner.indexOf('.users') + '.users'.length)
      const [before, after] = [records(at(c.old, usersPath)), records(at(c.now, usersPath))]
      const kept = new Set(after.map((u) => u.tenancyId))
      if (after.length >= before.length || JSON.stringify(before.filter((u) => kept.has(u.tenancyId))) !== JSON.stringify(after)) return false
      const settlement = c.at.startsWith('export/') ? at(c.old, '.json') : c.old
      const heated = new Set(records(at(settlement, '.statements')).filter((st) => records(st.rows).some((r) => r.key === 'heatingSystem' && num(r, 'shareCents') !== 0)).map((st) => st.tenancyId))
      return before.filter((u) => !kept.has(u.tenancyId)).every((u) => !heated.has(u.tenancyId))
    },
    sentence: 'Heizkostenabrechnung: Der Hinweis zu den Angaben nach § 6a HeizkostenV nennt nur noch Mieter, denen Heizkosten abgerechnet werden. Mieter mit Pauschale oder Warmmiete stehen dort nicht mehr; kein Betrag ändert sich (#1286).',
    example: () => branchCase('eigene Heizkostenabrechnung', 4).stock,
    exampleOptions: () => branchCase('eigene Heizkostenabrechnung', 4).options,
  },
  {
    id: 'zwei-tarife-verbrauch',
    issue: 1023,
    kernel: 'kern029',
    kinds: ['verbrauch'],
    path: /^verbrauch\/[^/]+\/[^/.]+\[\d+\]\.tariffs$/,
    // Ein neues Feld an einem Zähler mit zwei Zählwerken: HT und NT. Zusammen sind sie der Verbrauch, den 0.29.0 für
    // diesen Zähler nannte (dort stand nur die Summe, auf zwei Stellen gerundet).
    when: (d, stock, c) => {
      const row = at(c.old, parentOf(c.inner))
      const meter = isRecord(row) ? (stock.meters as unknown as Loose[]).find((m) => m.id === row.meterId) : undefined
      return wasMissing(d) && isRecord(d.now) && isRecord(row) && meter?.twoTariffs === true && typeof row.consumption === 'number'
        && Math.abs(num(d.now, 'high') + num(d.now, 'low') - row.consumption) <= 0.0051
    },
    sentence: 'Verbrauch: Bei einem Stromzähler mit zwei Tarifen nennt die Übersicht jetzt HT und NT einzeln. Verteilt wird wie bisher die Summe (#1023).',
    example: () => distributionCase(1).stock,
    exampleOptions: () => distributionCase(1).options,
  },
  // ---------- Was 0.29.0 nicht kennt: Hinweise, die es dort nicht gab ----------
  // Je Issue ein Eintrag, und nur für genau die Codes: ein Hinweis, den nur der Kern von heute nennt. Ein Hinweis, der
  // wegfällt, oder ein anderer neuer Code ist eine Abweichung.
  {
    id: 'hinweis-heizposition-ohne-anlage',
    issue: 1315,
    kernel: 'kern029',
    kinds: ['abrechnung'],
    path: /^abrechnung\/[^/]+\/(anlage:[^/]+\/)?[^/.]+\.notices\{\+heating\.item-without-plant@costItem:[^}]+\}$/,
    // Nur an einer Heizposition ohne Heizanlage, in einem Objekt mit mehr als einer Anlage.
    when: (d, stock, c) => {
      const item = (c.snapshot?.costItems ?? stock.costItems).find((x) => c.inner.endsWith(`@costItem:${x.id}}`))
      const plants = c.snapshot?.heatingPlants ?? stock.heatingPlants ?? []
      return wasMissing(d) && item !== undefined && !item.heatingPlantId && plants.length > 1
    },
    sentence: 'Abrechnung: Heizen in einem Objekt mehrere Heizanlagen, warnt die Abrechnung jetzt bei jeder Heizposition ohne Heizanlage. An der Verteilung ändert sich nichts (#1315).',
    example: () => EMPTY_NOTICE_STOCK,
    exampleCall: 'computeSettlement mit Heizposition ohne Anlage',
  },
  {
    id: 'hinweis-monatliche-information',
    issue: 1291,
    kernel: 'kern029',
    kinds: ['abrechnung'],
    path: /^abrechnung\/[^/]+\/(anlage:[^/]+\/)?[^/.]+\.(notices\{\+heating\.monthly-info@[^}]+\}|legalBasis\.values\{\+hkv\.(monthly-info|cut\.information|dhw\.volume-formula)\})$/,
    // Der Hinweis auf die monatliche Verbrauchsinformation und die Rechtswerte, die er nennt; die Rechtswerte nur in einer
    // Abrechnung, in der auch der Hinweis neu ist.
    when: (d, _stock, c) => wasMissing(d) && records(at(c.now, '.notices')).some((n) => n.code === 'heating.monthly-info') && !records(at(c.old, '.notices')).some((n) => n.code === 'heating.monthly-info'),
    sentence: 'Heizkosten bei Pauschale und Warmmiete: Sind Zähler oder Heizkostenverteiler fernablesbar und bekommt niemand im Haus die Heizkosten abgerechnet, steht jetzt der Hinweis auf die monatliche Verbrauchsinformation da. Kein Betrag ändert sich (#1291).',
    example: () => EMPTY_NOTICE_STOCK,
    exampleCall: 'computeSettlement mit fernablesbaren Geräten und Pauschale',
  },
  {
    id: 'mietverhaeltnis-ohne-abrechnung',
    issue: 1287,
    kernel: 'kern029',
    kinds: ['abrechnung'],
    path: /^abrechnung\/[^/]+\/(anlage:[^/]+\/)?[^/.]+\.(notices\{\+usage\.tenancy-(self-use|outside|conflict)@[^}]+\}|notSettled(\.length|\[\d+\](\..+)?))$/,
    // Ein Mietverhältnis in einer Wohnung, die als selbstgenutzt oder nicht beteiligt geführt wird, bekam in 0.29.0 ohne
    // ein Wort keine Abrechnung. Jetzt steht es unter den nicht Abgerechneten und im Hinweis. Kein Betrag ändert sich:
    // Wer heute neu unter „nicht abgerechnet“ steht, hat auf keiner Seite eine Abrechnung.
    when: (d, _stock, c) => {
      const settled = (side: unknown): Set<unknown> => new Set(records(at(side, '.statements')).map((st) => st.tenancyId))
      const [was, is] = [records(at(c.old, '.notSettled')), records(at(c.now, '.notSettled'))]
      const fresh = is.filter((x) => !was.some((y) => y.tenancyId === x.tenancyId))
      if (was.some((x) => !is.some((y) => y.tenancyId === x.tenancyId)) || fresh.some((x) => settled(c.old).has(x.tenancyId) || settled(c.now).has(x.tenancyId))) return false
      return c.inner.includes('.notices{') ? wasMissing(d) : fresh.length > 0 && fresh.every((x) => isRecord(x.usageConflict))
    },
    sentence: 'Abrechnung: Zieht jemand in eine Wohnung ein, die als selbstgenutzt oder nicht beteiligt geführt wird, sagt die Abrechnung jetzt, dass für das Mietverhältnis keine Abrechnung entsteht und wie Sie die Nutzung umstellen. Bisher fehlte der Mieter ohne ein Wort; kein Betrag ändert sich (#1287).',
    example: () => EMPTY_NOTICE_STOCK,
    exampleCall: 'computeSettlement mit Mieter in selbstgenutzter Wohnung',
  },
  {
    id: 'hinweis-datum-im-bestand',
    issue: 1363,
    kernel: 'kern029',
    kinds: ['abrechnung'],
    path: /^abrechnung\/[^/]+\/(anlage:[^/]+\/)?[^/.]+\.notices\{\+stock\.day-(dropped|read)@[^}]+\}$/,
    // Nur wo der Schnappschuss selbst sagt, dass beim Lesen ein Datum aufgefallen ist (`dayNotes`, seit #1363; 0.29.0
    // liest das Feld nicht).
    when: (d, stock, c) => {
      const notes: unknown = Reflect.get(c.snapshot ?? stock, 'dayNotes')
      return wasMissing(d) && Array.isArray(notes) && notes.length > 0
    },
    sentence: 'Abrechnung: Steht im Bestand ein Datum, das es nicht gibt, sagt die Abrechnung das jetzt und nennt die Stelle (#1363).',
    example: () => EMPTY_NOTICE_STOCK,
    exampleCall: 'computeSettlement mit krummem Datum',
  },
  {
    id: 'hinweis-tarife-gemischt',
    issue: 1023,
    kernel: 'kern029',
    kinds: ['abrechnung'],
    path: /^abrechnung\/[^/]+\/(anlage:[^/]+\/)?[^/.]+\.notices\{\+meter\.tariffs-mixed@meter:[^}]+\}$/,
    // Nur an einem Zähler, dessen Ablesungen zum Teil einen Stand NT tragen und zum Teil nicht (0.29.0 liest das Feld nicht).
    when: (d, stock, c) => {
      const readings = ((c.snapshot?.readings ?? stock.readings) as unknown as Loose[]).filter((r) => c.inner.endsWith(`@meter:${String(r.meterId)}}`))
      return wasMissing(d) && readings.some((r) => typeof r.lowValue === 'number') && readings.some((r) => typeof r.lowValue !== 'number')
    },
    sentence: 'Abrechnung: Steht bei einem Stromzähler mit zwei Tarifen der Stand NT erst ab einer späteren Ablesung, sagt die Abrechnung das jetzt. Verteilt wird wie bisher die Summe (#1023).',
    example: () => EMPTY_NOTICE_STOCK,
    exampleCall: 'computeSettlement mit Zähler, dessen Stand NT erst später beginnt',
  },
  // ---------- Eigene Heizkostenabrechnung: Nutzer nur in der vermieteten Zeit (#1425), Auszug vor dem Einzug (#1426) ----------
  // Vor den übrigen Einträgen zur Heizung: Wo die Anlage nur einen Teil der Heizperiode heizt, ist das der Grund.
  {
    id: 'vorschlag-tausch-getrennt',
    issue: 1500,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export'],
    path: SUGGESTION_PATH,
    when: (d, stock, c) => suggestionChanged(1500, d, stock, c) || apartShort(d, stock, c),
    sentence: 'Vorschlag für die Vorauszahlung: Heizte eine getrennt abgerechnete Anlage nur einen Teil der Heizperiode, etwa vor oder nach einem Tausch, schlug Version 0.29.0 ein Zwölftel nur dieses Teils vor, und das war zu niedrig. Jetzt gibt es dann keinen Vorschlag, und ein Hinweis sagt warum (#1500). Die Abrechnung selbst ändert sich nicht; haben Sie den Vorschlag übernommen, prüfen Sie die Vorauszahlung.',
    example: () => separateSwapStock(),
  },
  {
    id: 'vorschlag-tausch-neue-getrennt',
    issue: 1506,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export'],
    path: SUGGESTION_PATH,
    when: (d, stock, c) => suggestionChanged(1506, d, stock, c),
    sentence: 'Vorschlag für die Vorauszahlung: Rechnet nach einem Tausch der Heizanlage nur die neue getrennt ab, hieß der Vorschlag in Version 0.29.0 „ohne Heizung“ und enthielt trotzdem die Heizkosten der alten Anlage. Jetzt fehlen sie darin; rechnet nur die alte getrennt ab, heißt er nicht mehr so (#1506). Die Abrechnung selbst ändert sich nicht; haben Sie den Vorschlag übernommen, prüfen Sie die Vorauszahlung.',
    example: () => halfSeparateSwapStock('new'),
  },
  {
    id: 'vorschlag-tausch-alte-getrennt',
    issue: 1506,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export'],
    path: /^(abrechnung|export)\/[^/]+\/[^/.]+(\.json)?\.(?:suggestion(?:WithoutHeating|IncludesHeating)|statements\[\d+\]\.suggestedHeatingMonthlyCents)$/,
    when: includesHeating,
    sentence: 'Vorschlag für die Vorauszahlung: War die getrennte Heizkostenabrechnung beendet, etwa vor einem Tausch der Heizanlage, hieß der Vorschlag in Version 0.29.0 „ohne Heizung“, obwohl spätere Heizkosten darin stecken. Jetzt gilt er als ganze Vorauszahlung (#1506). Haben Sie den Vorschlag neben einer eigenen Heizvorauszahlung übernommen, prüfen Sie beide.',
    example: () => halfSeparateSwapStock('old'),
  },
  {
    id: 'vorschlag-rumpf-ohne-kennzeichen',
    issue: 1504,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export'],
    path: SUGGESTION_PATH,
    when: shortUnmarked,
    sentence: 'Vorschlag für die Vorauszahlung: War nach einem verkürzten Zeitraum an den Heizkosten eines Mieters kein Brennstoff gekennzeichnet, wohl aber an denen eines anderen, rechnete Version 0.29.0 sein Gas nach Tagen aufs Jahr, meist zu hoch. Jetzt gibt es für ihn keinen Vorschlag, und ein Hinweis sagt, was fehlt (#1504). Die Abrechnung selbst ändert sich nicht.',
    example: () => shortUnmarkedStock(),
  },
  {
    id: 'vorschlag-rumpf-teils-gekennzeichnet',
    issue: 1551,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export'],
    path: /^(abrechnung|export)\/[^/]+\/(anlage:[^/]+\/)?[^/.]+(\.json)?\.notices\{\+prepayment\.heating-part-assumed@costItem:[^}]+\}$/,
    when: partAssumed,
    sentence: 'Vorschlag für die Vorauszahlung: Steht nach einem verkürzten Zeitraum neben gekennzeichnetem Brennstoff eine Heizposition ohne Angabe, rechnet Mietfuchs sie wie eine Wartung nach Tagen auf ein Jahr hoch. Fehlt an einer Heizposition der Leistungszeitraum, ist sie im Vorschlag womöglich gar nicht enthalten. Der Betrag bleibt; neu ist ein Hinweis, der die Position und den Weg nennt (#1551). Wählen Sie an der Position den Teil der Heizkosten, dann stimmt der Vorschlag.',
    example: () => partlyMarkedStock(),
  },
  {
    id: 'vorschlag-rumpf-messdienst',
    issue: 1630,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export'],
    path: /^(abrechnung|export)\/[^/]+\/(anlage:[^/]+\/)?[^/.]+(\.json)?\.statements\[\d+\]\.(suggestedMonthlyCents|suggestionScaling)$/,
    when: serviceShort,
    sentence: 'Vorschlag für die Vorauszahlung: Teilt Mietfuchs die CO₂-Kosten nach der Abrechnung eines Messdienstes mit Einzelbeträgen je Mieter auf oder zieht es den dort ausgewiesenen Anteil ab, rechnet es den Abzug nach einem verkürzten Zeitraum jetzt mit dem Brennstoff auf ein Jahr hoch, nicht mehr auch mit Betrieb und Messung. Der Vorschlag ändert sich um wenige Euro, die Abrechnung nicht (#1630).',
    example: () => serviceAmountsStock(),
  },
  {
    id: 'vorschlag-rumpf-messdienst-gutschrift',
    issue: 1630,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export'],
    path: /^(abrechnung|export)\/[^/]+\/(anlage:[^/]+\/)?[^/.]+(\.json)?\.statements\[\d+\]\.(suggestedMonthlyCents|suggestionScaling)$/,
    when: serviceCredit,
    sentence: 'Vorschlag für die Vorauszahlung: War bei der Abrechnung eines Messdienstes nur eine Gutschrift oder eine Position über 0 € als Brennstoff gekennzeichnet, rechnete Version 0.29.0 den CO₂-Abzug nach einem verkürzten Zeitraum mit dem Leistungszeitraum der Gutschrift auf ein Jahr hoch oder ließ ihn im Vorschlag weg. Jetzt zählt der Durchschnitt aller Heizkosten. Der Vorschlag ändert sich um wenige Euro, die Abrechnung nicht (#1630).',
    example: () => serviceCreditStock(),
  },
  {
    id: 'vorrat-position-ohne-angabe',
    issue: 1557,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export'],
    path: /^(abrechnung|export)\/[^/]+\/(anlage:[^/]+\/)?[^/.]+(\.json)?\.(?:notices\{(?:\+fuel\.stock-unmarked|-fuel\.manual-by-delivery)@heatingCosts:[^}]+\}|draft|errors(?:\.length|\[\d+\](?:\.code)?))$/,
    when: stockUnmarked,
    sentence: 'Heizöl, Flüssiggas oder Pellets mit Vorrat: Fehlt an der Rechnung die Angabe „Brennstoff/Energie“, verteilt Mietfuchs die Rechnung statt des Verbrauchs. Version 0.29.0 verlangte dort nur in einer Warnung, den Bestand einzutragen; jetzt nennt ein Fehler die Position und was zu wählen ist (#1557). Der Betrag ändert sich erst mit Ihrer Angabe.',
    example: () => unmarkedOilStock('open'),
  },
  {
    id: 'vorrat-schluessel-aus-vorjahr',
    issue: 1557,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export'],
    path: /^(abrechnung|export)\/[^/]+\/(anlage:[^/]+\/)?[^/.]+(\.json)?\.notices\{(?:\+fuel\.stock-unlinked|-fuel\.manual-by-delivery)@heatingCosts:[^}]+\}$/,
    when: stockUnlinked,
    sentence: 'Heizöl, Flüssiggas oder Pellets mit Vorrat: Ist nur im Vorjahr eine Rechnung als Brennstoff gekennzeichnet, rechnet der Vorrat ohne die Rechnung dieses Jahres, und Version 0.29.0 sagte es nicht. Jetzt nennt eine Warnung die Position, ebenso bei leerem Tank am Anfang und am Ende; dort verlangte 0.29.0, den Bestand einzutragen (#1557). Der Betrag ändert sich erst mit Ihrer Angabe.',
    example: () => unmarkedOilStock('previous'),
  },
  {
    id: 'co2-nur-gutschrift-gekennzeichnet',
    issue: 1505,
    kernel: 'kern029',
    kinds: ['abrechnung', 'co2-blatt', 'export', 'probelauf', 'rechnung', 'rohwerte', 'steuer'],
    path: /^(abrechnung|co2-blatt|export|probelauf|rechnung|rohwerte|steuer)\/.+$/,
    when: creditOnly,
    sentence: 'Heizkosten: War von den Positionen einer Heizung nur eine Gutschrift oder nur eine kleine Rechnung als Brennstoff gekennzeichnet und fehlte die Angabe an der eigentlichen Rechnung, zog Version 0.29.0 den Anteil des Vermieters an den CO₂-Kosten oder Netzentgelten nicht ab. Jetzt wird er abgezogen, verteilt nach den Positionen, die Brennstoff sein können, ohne Betrieb und Messung (#1505, #1540, #1550, #1626). Haben Sie so abgerechnet, bekommt der Mieter den Abzug noch.',
    example: () => creditOnlyStock(),
  },
  {
    id: 'messdienst-brennstoff-gekennzeichnet',
    issue: 1626,
    kernel: 'kern029',
    kinds: ['abrechnung', 'co2-blatt', 'export', 'probelauf', 'rechnung', 'rohwerte', 'steuer'],
    path: /^(abrechnung|co2-blatt|export|probelauf|rechnung|rohwerte|steuer)\/.+$/,
    when: servicePartsMarked,
    sentence: 'Heizkosten: Teilt Mietfuchs die CO₂-Kosten nach der Abrechnung eines Messdienstes auf und sind keine Einzelbeträge je Mieter eingetragen, verteilte Version 0.29.0 den Anteil des Vermieters nach allen Heizkosten, auch wenn der Brennstoff gekennzeichnet war. Jetzt zählt der gekennzeichnete Brennstoff, wenn er die CO₂-Kosten trägt (#1626). Bei verschiedenen Schlüsseln oder Leerstand ändert sich der Abzug der Mieter.',
    example: () => servicePartsStock(true),
  },
  {
    id: 'co2-naeherung-ohne-kosten',
    issue: 1626,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export', 'probelauf'],
    path: /^(abrechnung|export|probelauf)\/.+\.notices\{-co2\.share-approximated@[^{}]*\}$/,
    when: zeroCostHint,
    sentence: 'Heizkosten: Nannten die Lieferungen CO₂-Kosten von 0 €, meldete Version 0.29.0 trotzdem, dass ihr Abzug nur eine Näherung ist. Abzuziehen war nichts; der Hinweis entfällt, die Beträge bleiben (#1626).',
    example: () => zeroCostStock(),
  },
  {
    id: 'co2-moeglicher-brennstoff',
    issue: 1626,
    kernel: 'kern029',
    kinds: ['abrechnung', 'co2-blatt', 'export', 'probelauf', 'rechnung', 'rohwerte', 'steuer'],
    path: /^(abrechnung|co2-blatt|export|probelauf|rechnung|rohwerte|steuer)\/.+$/,
    when: possibleFuel,
    sentence: 'Heizkosten: War die Brennstoffrechnung nicht gekennzeichnet, verteilte Version 0.29.0 den Anteil des Vermieters an CO₂-Kosten und Netzentgelten auch nach Betrieb und Messung. Stand eine Wohnung leer oder waren die Schlüssel verschieden, war der Abzug eines Mieters dadurch zu hoch oder zu niedrig. Jetzt zählen nur die Positionen, die Brennstoff sein können, und wo mehrere Beträge möglich sind, nennt eine Warnung sie (#1626). Kennzeichnen Sie die Brennstoffrechnung als „Brennstoff/Energie“.',
    example: () => mixedKeysStock(),
  },
  {
    id: 'co2-ohne-brennstoff',
    issue: 1623,
    kernel: 'kern029',
    kinds: ['abrechnung', 'co2-blatt', 'export', 'probelauf', 'rechnung', 'rohwerte', 'steuer'],
    path: /^(abrechnung|co2-blatt|export|probelauf|rechnung|rohwerte|steuer)\/.+$/,
    when: noFuelBilled,
    sentence: 'Heizkosten: War an einer Heizung nichts als Brennstoff gekennzeichnet und alles übrige Betrieb oder Messung, zog Version 0.29.0 den Anteil des Vermieters an den CO₂-Kosten trotzdem ab, obwohl die Mieter keinen Brennstoff bezahlt hatten. Jetzt wird nichts abgezogen, und ein Fehler nennt den Grund (#1623). Kennzeichnen Sie die Brennstoffrechnung als „Brennstoff/Energie“ oder erfassen Sie sie, dann stimmt der Abzug.',
    example: () => operatingOnlyStock(),
  },
  {
    id: 'netzentgelte-ueber-brennstoff',
    issue: 1624,
    kernel: 'kern029',
    kinds: ['abrechnung', 'co2-blatt', 'export', 'probelauf', 'rechnung', 'rohwerte', 'steuer'],
    path: /^(abrechnung|co2-blatt|export|probelauf|rechnung|rohwerte|steuer)\/.+$/,
    when: halfExceeds,
    sentence: 'Heizkosten: Waren bei einer Heizung nach § 43 GModG Netzentgelte, Biobrennstoff und CO₂-Kosten der Lieferungen zusammen höher als die Brennstoffkosten, zog Version 0.29.0 die Hälfte von Netzentgelten und Biobrennstoff trotzdem ab. Jetzt wird sie nicht abgezogen, und ein Fehler nennt die Beträge (#1624). Prüfen Sie die Angaben der Lieferung und ob die Brennstoffrechnung erfasst und gekennzeichnet ist.',
    example: () => gridExceedsStock(),
  },
  {
    id: 'netzentgelte-naeherung',
    issue: 1624,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export', 'probelauf'],
    path: /^(abrechnung|export|probelauf)\/[^/]+\/(anlage:[^/]+\/)?[^/.]+(\.json)?\.(notices\{.+|statements\[\d+\]\.(balanceCents|totalShareCents|rows\[\d+\]\.shareCents|charge\.(costsCents|exemptCents|balance\.(grossCents|netCents)))|tenants\[\d+\]\.balanceCents)$/,
    when: halfApproximated,
    sentence: 'Heizkosten: Verteilt Mietfuchs bei einer Heizung nach § 43 GModG den Anteil des Vermieters an Netzentgelten und Biobrennstoff nach allen Heizkosten, weil die Brennstoffrechnung nicht gekennzeichnet ist, sagt es jetzt ein Hinweis. Reichen die gekennzeichneten Positionen für die Kosten der Lieferungen nicht aus, gilt dieser Schlüssel nun auch dann, und der Abzug eines Mieters kann sich ändern (#1624).',
    example: () => halfSplitWholePotStock(),
  },
  {
    id: 'co2-etage-ohne-angaben',
    issue: 1505,
    kernel: 'kern029',
    kinds: ['abrechnung', 'co2-blatt', 'export', 'probelauf', 'rechnung', 'rohwerte', 'steuer'],
    path: /^(abrechnung|co2-blatt|export|probelauf|rechnung|rohwerte|steuer)\/.+$/,
    when: flatWithoutCo2,
    sentence: 'Heizkosten: Fehlten bei einer Etagenheizung an einer Rechnung die CO₂-Angaben, zog Version 0.29.0 auch den Anteil des Vermieters an den Netzentgelten nicht ab. Jetzt wird er abgezogen, und der Hinweis auf die fehlenden CO₂-Angaben bleibt (#1505). Haben Sie so abgerechnet, bekommt der Mieter den Abzug noch.',
    example: () => flatWithoutCo2Stock(),
    exampleOptions: () => ({ asOf: '2029-03-15' }),
  },
  {
    id: 'heizung-nur-vermietete-zeit',
    issue: 1425,
    kernel: 'kern029',
    kinds: ['abrechnung', 'co2-blatt', 'export', 'probelauf', 'rechnung', 'rohwerte', 'steuer'],
    path: /^(abrechnung|co2-blatt|export|probelauf|rechnung|rohwerte|steuer)\/.+$/,
    // Nur an einer eigenen Heizkostenabrechnung, in deren Zeitraum ein Mietverhältnis an einem Tag ohne Vermietung läuft, und
    // nur, wo heute dasselbe herauskommt wie in 0.29.0 mit berichtigtem Aus- oder Einzug (`rentedOnlyHolds`) oder jeder Mieter die
    // Summe seiner vermieteten Stücke trägt und Export, Probelauf und Anlage V daraus folgen (`usersHold`).
    when: (d, stock, c) => rentedOnlyHolds(d, stock, c) || usersHold(1425, d, stock, c),
    sentence: 'Eigene Heizkostenabrechnung: Lief ein Mietverhältnis laut Ihren Angaben weiter, während Sie die Wohnung schon selbst nutzten oder sie außerhalb der Abrechnungseinheit war, trug der Mieter in Version 0.29.0 auch für diese Tage Heizkosten. Jetzt trägt er sie nur für die vermietete Zeit, wie alle übrigen Kosten; der Rest ist Ihr Eigenanteil oder steht außerhalb der Abrechnung (#1425). Bitte prüfen Sie Auszug und Nutzungswechsel, und sehen Sie Abrechnung und Anlage V dieses Zeitraums neu an. Liegt am Tag des Wechsels keine Ablesung vor, fragt Mietfuchs jetzt danach, wie bei jedem Auszug.',
    example: () => EMPTY_NOTICE_STOCK,
    exampleCall: 'computeSettlement mit Mietverhältnis, das in eine Eigennutzung läuft',
  },
  {
    id: 'hinweis-auszug-vor-einzug',
    issue: 1426,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export'],
    path: /^(?:abrechnung|export)\/[^/]+\/(anlage:[^/]+\/)?[^/.]+\.(?:notices\{\+tenancy\.end-before-start@tenancy:[^}]+\}|json\.(?:draft|errors\.length|errors\[\d+\](?:\..+)?))$/,
    // Nur der Hinweis, an einem Mietverhältnis, dessen Auszug vor dem Einzug liegt, und im Export der Fehler dazu: Alle übrigen sind die von 0.29.0.
    when: (d, stock, c) => {
      if (c.at.startsWith('export/')) {
        const [old, now] = [c.all.old[c.at], c.all.now[c.at]].map((x) => records(at(x, '.json.errors')))
        const added = (now ?? []).filter((e) => e.code === 'tenancy.end-before-start')
        return added.length > 0 && at(c.all.now[c.at], '.json.draft') === true && JSON.stringify((now ?? []).filter((e) => !added.includes(e))) === JSON.stringify(old ?? [])
          && added.length === records(at(c.all.now[`abrechnung/${c.at.slice('export/'.length).replace(/\.json$/, '')}`], '.notices')).filter((n) => n.code === 'tenancy.end-before-start').length
      }
      const id = /@tenancy:([^}]+)\}$/.exec(c.inner)?.[1]
      const t = ((c.snapshot?.tenancies ?? stock.tenancies ?? []) as unknown as Loose[]).find((x) => x.id === id)
      return wasMissing(d) && t !== undefined && typeof t.end === 'string' && t.end !== '' && t.end < String(t.start)
    },
    sentence: 'Abrechnung: Liegt bei einem Mietverhältnis der Auszug vor dem Einzug, sagt die Abrechnung das jetzt. Das Mietverhältnis zählt wie bisher für keinen Tag; bitte berichtigen Sie Einzug oder Auszug (#1426).',
    example: () => EMPTY_NOTICE_STOCK,
    exampleCall: 'computeSettlement mit Auszug vor dem Einzug',
  },
  {
    id: 'rueckgabe-nennt-zahlung',
    issue: 1552,
    kernel: 'kern029',
    kinds: ['aufruf'],
    path: /^aufruf\/[^/]+\/rentAllocation\.allocateRentPayments\[\d+\]\.returns$/,
    // Nur das neue Feld, kein Betrag: an einem Teil einer Rückgabe, mit Zahlungen, die davor etwas getilgt hatten und heute wie in 0.29.0
    // dieselben Teile haben.
    when: (d, _stock, c) => {
      const [now, old] = [records(c.now), records(c.old)]
      const back = now[Number(/^\[(\d+)\]/.exec(c.inner)?.[1])]
      const partsOf = (list: readonly Loose[], id: unknown): string => JSON.stringify(list.filter((x) => x.paymentId === id))
      return wasMissing(d) && back !== undefined && Array.isArray(d.now) && d.now.length > 0 && new Set(d.now).size === d.now.length
        && now.filter((x) => x.paymentId === back.paymentId).reduce((a, x) => a + num(x, 'cents'), 0) < 0
        && d.now.every((id) => now.some((x) => x.paymentId === id && num(x, 'cents') > 0 && String(x.paidOn) <= String(back.paidOn)) && partsOf(now, id) === partsOf(old, id))
    },
    sentence: 'Mietkonto: Geht eine Miete zurück und steht an der Rückgabe ein Monat, merkt sich Mietfuchs beim Rechnen, welche Zahlung zurückging. Daran erkennt es, ob eine Rate zurückkam; kein Betrag im Mietkonto ändert sich (#1552).',
    example: () => EMPTY_NOTICE_STOCK,
    exampleCall: 'allocateRentPayments mit einer Rückgabe, an der ein Monat steht',
  },
  {
    id: 'heizung-ueberschneidung',
    issue: 1426,
    kernel: 'kern029',
    kinds: ['abrechnung', 'co2-blatt', 'export', 'probelauf', 'rechnung', 'rohwerte', 'steuer'],
    path: /^(abrechnung|co2-blatt|export|probelauf|rechnung|rohwerte|steuer)\/.+$/,
    when: (d, stock, c) => usersHold(1426, d, stock, c),
    sentence: 'Eigene Heizkostenabrechnung: Waren in einer Wohnung zwei Mietverhältnisse zur selben Zeit eingetragen oder lag ein Auszug vor dem Einzug, zählte Version 0.29.0 den Verbrauch dieser Wohnung mehrfach oder ordnete ihn dem falschen Mieter zu; dadurch zahlten auch die übrigen Mieter im Haus falsche Heizkosten. Jetzt zählt der Verbrauch der Wohnung einmal, und jeder der beiden Mieter trägt ihn für seine Zeit (#1426). Liegt eine Zwischenablesung weit neben dem Beginn oder Ende der gemeinsamen Zeit, fragt Mietfuchs nach und verteilt bis dahin nicht (#1444). Bitte prüfen Sie Einzug und Auszug, und sehen Sie Abrechnung und Anlage V dieses Zeitraums neu an.',
    example: () => branchCase(HEATING_USERS, 1).stock,
    exampleOptions: () => branchCase(HEATING_USERS, 1).options,
  },
  {
    id: 'ablesungsfrage-schaetzung',
    issue: 1444,
    kernel: 'kern029',
    kinds: ['abrechnung', 'co2-blatt', 'export', 'probelauf', 'rechnung', 'rohwerte', 'steuer'],
    path: /^(abrechnung|co2-blatt|export|probelauf|rechnung|rohwerte|steuer)\/.+$/,
    // Nur mit einer geschätzten Wohnung, und nur, was 0.29.0 oder die Rechnung von heute mit gegebener Antwort genauso ausgibt.
    when: readingQuestionHolds,
    sentence: 'Eigene Heizkostenabrechnung: Ist der Verbrauch einer Wohnung geschätzt und weit neben einem Mieterwechsel abgelesen, fragt Mietfuchs jetzt genau dann nach, wenn Ihre Antwort etwas ändert. Version 0.29.0 verteilte die Heizkosten sonst nicht oder verwendete die Ablesung ohne Frage. Beantworten Sie eine offene Frage auf der Seite Heizkosten (#1444).',
    example: () => estimatedChangeCase(1, true, false).stock,
    exampleOptions: () => estimatedChangeCase(1, true, false).options,
  },
  {
    id: 'ablesungsfrage-flaeche',
    issue: 1444,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export'],
    // Nur die Ampel, der Hinweis „Sie haben gewählt“ und die Warngrenze dazu; kein Betrag.
    path: /^(abrechnung|export)\/.+\.(heating\[\d+\]\.self\.units\[\d+\]\.boundaries\[\d+\]\.far|notices\{-heating\.interim-reading-far@[^}]+\}|legalBasis\.values\{-practice\.reading-off-warning\})$/,
    // Nur, wo eine Anlage nach einer Vereinbarung nach § 2 HeizkostenV ganz nach Wohnfläche verteilt.
    when: (_d, _stock, c) => records(at(c.now, c.at.startsWith('export/') ? '.json.heating' : '.heating')).some((h) => at(h, '.self.agreedArea') === true),
    sentence: 'Eigene Heizkostenabrechnung: Haben Sie mit den Mietern eine Verteilung nach Wohnfläche vereinbart, zählt keine Ablesung. Trotzdem stand bei einer weit neben dem Mieterwechsel liegenden Ablesung „bitte wählen“ und in der Abrechnung, Sie hätten sie verwendet. Beides entfällt; die Beträge ändern sich nicht (#1444).',
    example: () => agreedAreaCase(1).stock,
    exampleOptions: () => agreedAreaCase(1).options,
  },
  {
    id: 'ablesungsfrage-nur-flaeche',
    issue: 1484,
    kernel: 'kern029',
    kinds: ['abrechnung', 'co2-blatt', 'export', 'probelauf', 'rechnung', 'rohwerte', 'steuer'],
    path: /^(abrechnung|co2-blatt|export|probelauf|rechnung|rohwerte|steuer)\/.+$/,
    // Nur mit einem Topf über der Grenze des § 9a Abs. 2, und nur, was 0.29.0 nach einer Antwort genauso ausgibt.
    when: areaOnlyHolds,
    sentence: 'Eigene Heizkostenabrechnung: Ist der Verbrauch für mehr als 25 % der Fläche nicht erfasst, wird nur nach Fläche verteilt (§ 9a Abs. 2 HeizkostenV), und keine Ablesung zählt. Version 0.29.0 fragte trotzdem nach einer weit neben dem Mieterwechsel liegenden Ablesung und verteilte die Heizkosten bis zur Antwort nicht. Jetzt verteilt Mietfuchs sie ohne diese Frage (#1484).',
    example: () => overThresholdCase(1, null).stock,
    exampleOptions: () => overThresholdCase(1, null).options,
  },
  {
    id: 'fehlende-staende-nur-flaeche',
    issue: 1492,
    kernel: 'kern029',
    kinds: ['abrechnung', 'co2-blatt', 'export', 'probelauf', 'rechnung', 'rohwerte', 'steuer'],
    path: /^(abrechnung|co2-blatt|export|probelauf|rechnung|rohwerte|steuer)\/.+$/,
    // Nur mit einem Topf über der Grenze des § 9a Abs. 2, und nur, was 0.29.0 mit nachgetragenen Ständen genauso ausgibt.
    when: filledHolds,
    sentence: 'Eigene Heizkostenabrechnung: Ist der Verbrauch für mehr als 25 % der Fläche nicht erfasst, wird nur nach Fläche verteilt (§ 9a Abs. 2 HeizkostenV), und kein Stand zählt. Version 0.29.0 verteilte die Heizkosten trotzdem nicht, solange in einer anderen Wohnung ein Stand fehlte. Jetzt verteilt Mietfuchs sie (#1492).',
    example: () => missingReadingCase(1).stock,
    exampleOptions: () => missingReadingCase(1).options,
  },
  {
    id: 'ablesungsfrage-anderer-topf',
    issue: 1479,
    kernel: 'kern029',
    kinds: ['abrechnung', 'co2-blatt', 'export', 'probelauf', 'rechnung', 'rohwerte', 'steuer'],
    path: /^(abrechnung|co2-blatt|export|probelauf|rechnung|rohwerte|steuer)\/.+$/,
    // Nur mit einer fernen Ablesung neben einem fehlenden Stand, und nur, was 0.29.0 oder die Rechnung von heute mit gegebener
    // Antwort genauso ausgibt.
    when: otherPotHolds,
    sentence: 'Eigene Heizkostenabrechnung: Fehlt bei einem Mieterwechsel nur der Stand des Warmwassers (oder nur der der Heizung) und wurde der andere Zähler weit neben dem Wechsel abgelesen, verwendete Version 0.29.0 diese Ablesung ohne Frage. Jetzt fragt Mietfuchs nach und verteilt die Heizkosten dieser Anlage erst nach Ihrer Antwort auf der Seite Heizkosten; mit „Nicht möglich“ oder „Nicht durchgeführt“ teilt es nach § 9b Abs. 3 HeizkostenV (#1479).',
    example: () => otherPotMissingCase(1, null).stock,
    exampleOptions: () => otherPotMissingCase(1, null).options,
  },
  {
    id: 'vorrat-hinweis-abgeschlossen',
    issue: 1446,
    kernel: 'kern029',
    kinds: ['steuer'],
    path: /^steuer\/[^/]+\/\d{4}\.expenses\.stockCarrySelfCents$/,
    // Nur mit einer abgeschlossenen Abrechnung, und nur, wenn der Betrag heute genau der ihres Stands ist.
    when: (d, stock, c) => {
      const carry = stockCarryOf(stock, c)
      if (!carry.closed) return false
      if ((typeof d.now === 'number' ? d.now : 0) === carry.cents) return true
      // Der Betrag folgt dem Jahr, in dem der Brennstoff bezahlt ist (`carryShareCents`), das kann ein anderes als das der
      // Abrechnung sein oder sich auf zwei verteilen: Dann stimmt die Summe über alle Jahre.
      const years = Object.keys(c.all.now).filter((k) => k.startsWith(`steuer/${propertyOf(c)}/`))
      const everyKey = [...new Set(years.flatMap((at_) => settlementsOfYear({ ...c, at: at_ })))].filter(ownSettlement(c))
      return sum(years.map((k) => Number(at(c.all.now[k], '.expenses.stockCarrySelfCents') ?? 0))) === stockCarryOf(stock, c, everyKey).cents
    },
    sentence: 'Anlage V, Hinweis zum Brennstoffvorrat: Bei einer abgeschlossenen Abrechnung nannte Version 0.29.0 Ihren Eigenanteil am Vorrat aus der Rechnung von heute statt aus der abgeschlossenen Abrechnung. Jetzt passt der Hinweis zum privaten Teil daneben (#1446). Kein Betrag der Anlage V ändert sich.',
    example: () => branchCase('abgeschlossene Abrechnung mit Brennstoffvorrat', 1).stock,
    exampleOptions: () => branchCase('abgeschlossene Abrechnung mit Brennstoffvorrat', 1).options,
  },
  {
    id: 'vorschlag-eigene-heizperiode',
    issue: 1456,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export'],
    path: SUGGESTION_PATH,
    when: (d, stock, c) => suggestionChanged(1456, d, stock, c),
    sentence: 'Vorschlag für die Vorauszahlung: Hat die Heizung einen eigenen Zeitraum und ist der Mieter im Lauf des Jahres eingezogen, rechnete Version 0.29.0 seine Heizkosten nach den falschen Tagen auf ein Jahr hoch. Jetzt zählen seine Tage in der Heizperiode (#1456). Die Abrechnung selbst ändert sich nicht; haben Sie den Vorschlag übernommen, prüfen Sie die Vorauszahlung.',
    example: () => baseCompareStock(17),
  },
  {
    id: 'vorschlag-leerstand-vor-einzug',
    issue: 1511,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export'],
    path: SUGGESTION_PATH,
    when: settledChanged,
    sentence: 'Vorschlag für die Vorauszahlung: Werden Kosten nach Personen verteilt und zog ein Mieter im Lauf des Jahres ein, rechnete Version 0.29.0 seinen Anteil auch dann nur nach Tagen auf ein Jahr hoch, wenn die Wohnung vorher leer stand, der Vormieter eine andere Personenzahl hatte oder sich seine eigene änderte; das war zu hoch oder zu niedrig. Jetzt zählt die Personenzahl am Ende des Zeitraums für das ganze Jahr (#1511). Die Abrechnung selbst ändert sich nicht; haben Sie den Vorschlag übernommen, prüfen Sie die Vorauszahlung.',
    example: () => vacantBeforeStock(),
  },
  {
    id: 'vorschlag-gradtage',
    issue: 1464,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export'],
    path: SUGGESTION_PATH,
    // Grenze: Wo `suggestionOf` für Heizkosten nur eine Spanne kennt, bleibt ein um 1 € falscher Vorschlag gedeckt; das gilt auch für
    // `heizung-ueberschneidung` und `ablesungsfrage-nur-flaeche` (Gegenprobe über die Startwerte 1 bis 24: 4 von 273).
    when: (d, stock, c) => suggestionChanged(1464, d, stock, c),
    sentence: 'Vorschlag für die Vorauszahlung: Ist ein Mieter im Lauf des Jahres eingezogen, rechnete Version 0.29.0 seine Heizkosten nach Tagen auf ein Jahr hoch, auch wenn sie nach Gradtagen geteilt sind. Nach einem Einzug im Winter war der Vorschlag zu hoch, nach einem im Sommer zu niedrig. Jetzt zählen die Gradtage; reichen sie nicht für ein Jahr, gibt es keinen Vorschlag und einen Hinweis (#1464). Die Abrechnung selbst ändert sich nicht; haben Sie den Vorschlag übernommen, prüfen Sie die Vorauszahlung.',
    example: () => branchCase('eigene Heizkostenabrechnung', 1).stock,
    exampleOptions: () => branchCase('eigene Heizkostenabrechnung', 1).options,
  },
  {
    id: 'vorschlag-gradtage-grundlage',
    issue: 1464,
    kernel: 'kern029',
    kinds: ['abrechnung'],
    path: /^abrechnung\/[^/]+\/(anlage:[^/]+\/)?[^/.]+\.legalBasis\.values\{\+hkv\.degree-days\}$/,
    when: (_d, stock, c) => degreeDaysCited(stock, c),
    sentence: 'Unter den Grundlagen der Abrechnung stehen die Gradtagzahlen jetzt auch, wenn nur der Vorschlag für die Vorauszahlung mit ihnen rechnet (#1464). Beträge ändern sich dadurch nicht.',
    example: () => plantSwapStock(),
  },
  {
    id: 'vorschlag-brennstoffvorrat',
    issue: 1477,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export'],
    path: SUGGESTION_PATH,
    when: (d, stock, c) => suggestionChanged(1477, d, stock, c),
    sentence: 'Vorschlag für die Vorauszahlung: Wird die Heizung künftig getrennt abgerechnet, zählte Version 0.29.0 den Brennstoff aus dem Vorrat trotzdem mit, und bei einer eigenen Heizvorauszahlung fehlte er in deren Teil. Jetzt gehört er zur Heizung (#1477). Die Abrechnung selbst ändert sich nicht. Haben Sie den Vorschlag übernommen, sehen Sie sich den neuen an.',
    example: () => sameDayBackCase(2).stock,
    exampleOptions: () => sameDayBackCase(2).options,
  },
  {
    id: 'vorschlag-zwei-heizperioden',
    issue: 1465,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export'],
    path: SUGGESTION_PATH,
    when: (d, stock, c) => suggestionChanged(1465, d, stock, c),
    sentence: 'Vorschlag für die Vorauszahlung: Enden nach einer Umstellung zwei Heizperioden im selben Jahr, zählte Version 0.29.0 die Heizkosten beider, also rund zwei Jahre. Jetzt zählt nur die, in der der Mieter mehr Heizkosten trug (#1465). Die Abrechnung selbst ändert sich nicht; haben Sie den Vorschlag übernommen, prüfen Sie die Vorauszahlung.',
    example: () => heatingPeriodStock('2020-01-01', ['2026-01']),
  },
  {
    id: 'vorschlag-ohne-heizung',
    issue: 1466,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export'],
    path: SUGGESTION_PATH,
    when: (d, stock, c) => suggestionChanged(1466, d, stock, c),
    sentence: 'Vorschlag für die Vorauszahlung: Zog ein Mieter erst nach dem Ende der Heizperiode ein, enthielt der Vorschlag in Version 0.29.0 keine Heizkosten und war zu niedrig. Jetzt gibt es in diesem Jahr keinen Vorschlag, und ein Hinweis sagt warum (#1466). Haben Sie den Vorschlag übernommen, prüfen Sie die Vorauszahlung.',
    example: () => heatingPeriodStock('2025-08-01', []),
  },
  {
    id: 'vorschlag-rumpf-vorrat',
    issue: 1478,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export'],
    path: /^(abrechnung|export)\/[^/]+\/(anlage:[^/]+\/)?[^/.]+(\.json)?\.(statements\[\d+\]\.suggest(edMonthlyCents|edHeatingMonthlyCents|ionScaling)|notices\{(?:-prepayment\.no-suggestion|\+prepayment\.annual-assumed)@costItem:[^}]+\})$/,
    when: (d, stock, c) => shortStockHolds(d, stock, c) || suggestionChanged(1478, d, stock, c),
    sentence: 'Vorschlag für die Vorauszahlung: Nach einem verkürzten Zeitraum ließ Version 0.29.0 den Brennstoff aus dem Vorrat weg. Jetzt zählt er zum Verbrauch (#1478). Die Abrechnung selbst ändert sich nicht; haben Sie den Vorschlag übernommen, prüfen Sie die Vorauszahlung.',
    example: () => shortStockCase(),
  },
  {
    id: 'vorschlag-rumpf-vorjahr-nach-tausch',
    issue: 1571,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export'],
    path: /^(abrechnung|export)\/[^/]+\/(anlage:[^/]+\/)?[^/.]+(\.json)?\.(statements\[\d+\]\.suggest(edMonthlyCents|edHeatingMonthlyCents|ionScaling)|notices\{(?:\+prepayment\.no-suggestion|-prepayment\.annual-assumed)@costItem:[^}]+\})$/,
    when: (d, stock, c) => otherLine(1571, d, stock, c) || lastYearDropped(d, stock, c),
    sentence: 'Vorschlag für die Vorauszahlung: Fehlte nach einem verkürzten Zeitraum am Brennstoff der Leistungszeitraum, nahm Version 0.29.0 das Vorjahr als ganzes Heizjahr, auch wenn darin nach einem Tausch der Heizanlage nur die Kosten einer der beiden stehen. Jetzt gibt es dann keinen Vorschlag, und ein Hinweis sagt es (#1571). Die Abrechnung selbst ändert sich nicht; haben Sie den Vorschlag übernommen, prüfen Sie die Vorauszahlung.',
    example: () => halfLastYearStock(),
  },
  {
    id: 'vorschlag-rumpf-vorjahr-eigene-heizperiode',
    issue: 1571,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export'],
    path: /^(abrechnung|export)\/[^/]+\/[^/.]+(\.json)?\.(statements\[\d+\]\.suggest(edMonthlyCents|edHeatingMonthlyCents|ionScaling)|notices\{(?:-prepayment\.no-suggestion|\+prepayment\.annual-assumed)@costItem:[^}]+\})$/,
    when: chainYear,
    sentence: 'Vorschlag für die Vorauszahlung: Wurde vor einem verkürzten Zeitraum mit eigener Heizperiode die Heizung getauscht und fehlte am Brennstoff der Leistungszeitraum, schlug Version 0.29.0 nichts vor. Jetzt gilt das Vorjahr, wenn darin die Kosten aller Heizungen stehen, die sich abgelöst haben (#1571). Die Abrechnung selbst ändert sich nicht.',
    example: () => twoSwapsOwnStock(),
  },
  {
    id: 'vorschlag-rumpf-zwei-heizungen',
    issue: 1572,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export'],
    path: /^(abrechnung|export)\/[^/]+\/[^/.]+(\.json)?\.(statements\[\d+\]\.suggest(edMonthlyCents|edHeatingMonthlyCents|ionScaling)|notices\{(?:\+prepayment\.no-suggestion|-prepayment\.annual-assumed)@costItem:[^}]+\})$/,
    when: (d, stock, c) => otherLine(1572, d, stock, c),
    sentence: 'Vorschlag für die Vorauszahlung: Fehlte nach einem verkürzten Zeitraum bei einer von zwei Heizungen der Leistungszeitraum am Brennstoff, setzte Version 0.29.0 für beide das Vorjahr ein, auch wenn nur die andere eines hatte. Jetzt steht das Vorjahr nur für die Heizung, der der Zeitraum fehlt; hat sie keines, gibt es keinen Vorschlag (#1572). Die Abrechnung selbst ändert sich nicht; haben Sie den Vorschlag übernommen, prüfen Sie die Vorauszahlung.',
    example: () => twoLinesStock(false),
  },
  {
    id: 'vorschlag-rumpf-tausch-eigene-heizperiode',
    issue: 1577,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export'],
    path: /^(abrechnung|export)\/[^/]+\/[^/.]+(\.json)?\.statements\[\d+\]\.suggest(edMonthlyCents|edHeatingMonthlyCents|ionScaling)$/,
    when: pairedSwap,
    sentence: 'Vorschlag für die Vorauszahlung: Wurde in einem verkürzten Zeitraum mit eigener Heizperiode die Heizung getauscht und war an der neuen nicht eingetragen, welche sie ersetzt, oder hatte nur eine der beiden eine eigene Heizperiode, rechnete Version 0.29.0 den Brennstoff jeder Heizung für sich auf ein ganzes Jahr hoch; der Vorschlag war etwa doppelt so hoch wie richtig (#1577). Die Abrechnung selbst ändert sich nicht; haben Sie den Vorschlag übernommen, prüfen Sie die Vorauszahlung.',
    example: () => looseSwapStock(),
  },
  {
    id: 'vorschlag-rumpf-lieferung-verknuepft',
    issue: 1576,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export'],
    path: /^(abrechnung|export)\/[^/]+\/(anlage:[^/]+\/)?[^/.]+(\.json)?\.(statements\[\d+\]\.suggest(edMonthlyCents|edHeatingMonthlyCents|ionScaling)|notices\{[+-]prepayment\.(?:no-suggestion|annual-assumed|heating-part-assumed)(?:@[^}]+)?\}|legalBasis\.values\{[+-]hkv\.degree-days\})$/,
    when: linkedFuel,
    sentence: 'Vorschlag für die Vorauszahlung: War in einem verkürzten Zeitraum eine Lieferung mit ihrer Rechnung verknüpft, an der Position aber nicht „Brennstoff/Energie“ gewählt, erkannte Version 0.29.0 den Brennstoff im Vorschlag nicht, anders als in der Abrechnung. Jetzt zählt er auch dort (#1576). Die Abrechnung selbst ändert sich nicht; haben Sie einen Vorschlag übernommen, prüfen Sie die Vorauszahlung.',
    example: () => linkedShortStock(),
  },
  {
    id: 'vorschlag-genau-halber-euro',
    issue: 1614,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export'],
    path: /^(abrechnung|export)\/[^/]+\/(anlage:[^/]+\/)?[^/.]+(\.json)?\.statements\[\d+\]\.suggested(Heating)?MonthlyCents$/,
    when: halfEuroUp,
    sentence: 'Vorschlag für die Vorauszahlung: Lag ein Zwölftel der Kosten eines Jahres genau auf einem halben Euro, schlug Version 0.29.0 manchmal 1 € weniger vor, zum Beispiel 131 € statt 132 € bei 131,50 €. Jetzt wird dort immer aufgerundet (#1614). Die Abrechnung selbst ändert sich nicht.',
    example: () => halfEuroStock(),
  },
  {
    id: 'vorschlag-kesseltausch',
    issue: 1481,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export'],
    path: SUGGESTION_PATH,
    when: (d, stock, c) => suggestionChanged(1481, d, stock, c),
    sentence: 'Vorschlag für die Vorauszahlung: Nach einem Tausch der Heizanlage zählte Version 0.29.0 die Heizkosten der alten und der neuen Anlage, obwohl beide nacheinander heizen. Jetzt sind sie eine Heizung, und wo daraus kein verlässlicher Jahresbetrag folgt, gibt es keinen Vorschlag (#1481). Die Abrechnung selbst ändert sich nicht; haben Sie den Vorschlag übernommen, prüfen Sie die Vorauszahlung.',
    example: () => plantSwapStock(),
  },
  {
    id: 'vorschlag-anlage-endet',
    issue: 1485,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export'],
    path: SUGGESTION_PATH,
    when: (d, stock, c) => suggestionChanged(1485, d, stock, c),
    sentence: 'Vorschlag für die Vorauszahlung: Endete eine Heizanlage im Abrechnungsjahr und waren für die Zeit danach keine Heizkosten erfasst, enthielt der Vorschlag in Version 0.29.0 nur die Kosten der alten Anlage und war zu niedrig. Jetzt gibt es dann keinen Vorschlag, und ein Hinweis sagt warum (#1485). Haben Sie den Vorschlag übernommen, prüfen Sie die Vorauszahlung.',
    example: () => plantEndStock(),
  },
  {
    id: 'vorschlag-heizkosten-unvollstaendig',
    issue: 1491,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export'],
    path: SUGGESTION_PATH,
    when: (d, stock, c) => suggestionChanged(1491, d, stock, c),
    sentence: 'Vorschlag für die Vorauszahlung: Fehlte bei einer Verteilung nach Zählern einer Wohnung der Zähler oder ein Stand, trugen die übrigen ihren Verbrauch mit, und die Vorschläge in Version 0.29.0 waren zu hoch oder zu niedrig; ebenso, wenn nach einem Tausch der Heizanlage für die alte keine Kosten erfasst waren. Jetzt gibt es dann keinen Vorschlag, und ein Hinweis sagt, was fehlt (#1491). Haben Sie einen solchen Vorschlag übernommen, prüfen Sie die Vorauszahlung.',
    example: () => unreadMeterStock(),
  },
  {
    id: 'vorschlag-nicht-verteilt',
    issue: 1480,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export'],
    path: SUGGESTION_PATH,
    when: (d, stock, c) => suggestionChanged(1480, d, stock, c) || noPeriodEnds(d, stock, c),
    sentence: 'Vorschlag für die Vorauszahlung: Waren die Heizkosten noch nicht verteilt oder endete im Zeitraum keine Heizperiode, bestand der Vorschlag in Version 0.29.0 nur aus den übrigen Kosten und war zu niedrig. Jetzt gibt es dann keinen Vorschlag, und ein Hinweis sagt warum (#1480). Haben Sie den Vorschlag übernommen, prüfen Sie die Vorauszahlung.',
    example: () => undistributedHeatingStock(),
  },
  {
    id: 'vorschlag-keine-heizkosten-erfasst',
    issue: 1480,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export'],
    path: /^(abrechnung|export)\/[^/]+\/(anlage:[^/]+\/)?[^/.]+(\.json)?\.notices\{\+prepayment\.without-heating\}$/,
    when: (d, stock, c) => heatingUnbilled(d, stock, { ...c, at: `abrechnung/${c.at.slice(c.at.indexOf('/') + 1).replace(/\.json$/, '')}` }),
    sentence: 'Neuer Hinweis: Sind zu einer Heizanlage im Zeitraum keine Heizkosten erfasst, steht dabei, dass der Vorschlag für die Vorauszahlung keine enthält (#1480). Beträge ändern sich dadurch nicht.',
    example: () => unbilledHeatingStock(),
  },
  {
    id: 'vermieterzeile-ueber-null',
    issue: 1436,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export', 'steuer'],
    path: /^((abrechnung|export)\/[^/]+\/(anlage:[^/]+\/)?[^/.]+(\.json)?\.landlord\.rows(\.length|\[\d+\](\..+)?)|steuer\/[^/]+\/\d{4}\..+)$/,
    when: (d, stock, c) => usersHold(1436, d, stock, c),
    sentence: 'Ihr Anteil als Vermieter: Hob sich bei einer Kostenposition Ihr Eigenanteil mit dem doppelt umgelegten Teil zweier gleichzeitig eingetragener Mietverhältnisse genau auf, fehlte die Zeile in Version 0.29.0, und die Anlage V zog die Position ohne Ihren Eigenanteil voll ab. Jetzt steht die Zeile mit 0,00 € da, und die Anlage V kürzt den Eigenanteil (#1436). Bitte sehen Sie die Anlage V dieses Jahres neu an.',
    // An den einfachen Beständen greifen die Einträge zu #1436 und #1514 davor; hier steht daneben eine nicht vereinbarte Position (#1547).
    example: () => distributionCase(7749).stock,
    exampleOptions: () => distributionCase(7749).options,
  },
  // ---------- Personenschlüssel: Tage ohne Personen (#1421), Zimmer ohne Personenzahl (#1416) ----------
  {
    id: 'personen-tage-ohne-einheit',
    issue: 1421,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export', 'rohwerte', 'probelauf', 'steuer'],
    path: PERSON_PATH('notices\\{\\+persons\\.gap@costItem:[^}]+\\}'),
    // Nur wo eine Position nach Personen an mindestens einem Tag des Zeitraums niemanden hat, der Personen trägt
    // (`ISSUE_ITEMS[1421]`, Tag für Tag gezählt), und nur in ihrer Richtung: Die Mieter tragen weniger, Leerstand und
    // Eigenanteil beim Vermieter zusammen mehr. Jede geänderte Position der Abrechnung liegt in dieser Lage, und der unabhängige Rechner
    // bestätigt ihre Verteilung von heute (`personGapOnly`). Was daraus folgt:
    //   - die Zeilen der Position bei Mietern, Vermieter und in den Rohwerten, und die Summen darüber (`distributionChange`);
    //   - beim Vermieter eine Zeile mehr, wenn die Position dort bisher nichts hatte; jede Zeile einer anderen Position
    //     steht unverändert da;
    //   - der Hinweis `persons.gap` an einer solchen Position kommt dazu;
    //   - im Probelauf Salden und Forderungen, höchstens um die Cent, die an diesen Positionen bei den Mietern anders sind;
    //   - in der Anlage V, was aus dem kleineren Anteil des Mieters und einem anderen Eigenanteil folgt: Privat, abziehbar und
    //     gekürzt ergeben überall denselben Betrag, der private Teil ändert sich nur an den geänderten Positionen und genau um
    //     die Cent ihres Eigenanteils in der Abrechnung, die Quote stimmt nach ihrer Definition, und der Überschuss ändert
    //     sich genau um das anders Abziehbare.
    when: (d, stock, c) => personsChange(1421, d, stock, c),
    sentence: 'Kosten nach Personen: Gehörte an einzelnen Tagen des Zeitraums keine Wohnung zur Abrechnung, für die Personen zählen (etwa weil die einzige Wohnung der Position ab einem Tag außerhalb der Abrechnungseinheit war), trugen die Mieter in Version 0.29.0 auch die Kosten dieser Tage. Jetzt bleibt deren Teil bei Ihnen, wie bei der Verteilung nach Wohnfläche; die Anteile der Mieter sind dadurch niedriger. Dasselbe gilt für Tage, an denen der einzige Mieter mit 0 Personen eingetragen war. Stand an solchen Tagen nur Ihre selbst genutzte Wohnung ohne eingetragene Personenzahl in der Abrechnung, ist der Teil jetzt Ihr Eigenanteil und in der Anlage V privat (#1421). Bitte sehen Sie Abrechnung und Anlage V dieses Zeitraums neu an.',
    example: () => branchCase('Personenschlüssel mit Tagen ohne Einheit und Zimmer ohne Personenzahl', 1).stock,
    exampleOptions: () => branchCase('Personenschlüssel mit Tagen ohne Einheit und Zimmer ohne Personenzahl', 1).options,
  },
  {
    id: 'hinweis-zimmer-ohne-personenzahl',
    issue: 1416,
    kernel: 'kern029',
    kinds: ['abrechnung'],
    path: /^abrechnung\/[^/]+\/[^/.]+\.notices\{\+basis\.self-no-persons@unit:[^}]+\}$/,
    // Nur der Hinweis, an einem selbst genutzten Zimmer ohne Personenzahl (auch mit ausdrücklicher 0) in einem Bestand, in dem
    // eine Position nach Verbrauch den Zähler der Wohnung nach Personen auf die Zimmer teilt. Kein Betrag hängt daran.
    when: (d, stock, c) => {
      const id = /@unit:([^}]+)\}$/.exec(c.inner)?.[1]
      const room = listOf(stock, 'units').find((u) => u.id === id)
      return d.old === undefined && room !== undefined && typeof room.parentUnitId === 'string' && !(Number(room.selfPersons) > 0)
        && listOf(stock, 'costItems').some((x) => x.key === 'meter' && x.roomSplit === 'persons')
    },
    sentence: 'Zähler nach Personen auf Zimmer geteilt: Fehlt beim selbst genutzten Zimmer die Personenzahl, sagt die Abrechnung das jetzt. Verteilt wird wie bisher; die Mieter der übrigen Zimmer tragen den Verbrauch dieses Zimmers mit, bis Sie die Personenzahl eintragen (#1416).',
    example: () => branchCase('Personenschlüssel mit Tagen ohne Einheit und Zimmer ohne Personenzahl', 10).stock,
    exampleOptions: () => branchCase('Personenschlüssel mit Tagen ohne Einheit und Zimmer ohne Personenzahl', 10).options,
  },
  // ---------- Hauptzähler mit überschneidenden Mietverhältnissen ----------
  {
    id: 'zaehler-lueckenlos-bei-ueberschneidung',
    issue: 1408,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export', 'probelauf', 'rohwerte', 'steuer'],
    path: /^(abrechnung|export|probelauf|rohwerte|steuer)\/[^/]+\/[^/.[{]+(\.json)?(\[\d+\]\.lines\[\d+\]\.(cents|exact)|\.notices\{[-+]meter\.unit-partial@[^}]+\}|\.selfUsedShareCents|\.landlord\.(totalCents|rows\[\d+\]\.(shareCents|landlordParts(\.length|\[\d+\](\.(cents|reason))?)))|\.statements\[\d+\]\.(balanceCents|totalShareCents|rows\[\d+\]\.(shareCents|steps\[\d+\]\.term)|charge\.(costsCents|exemptCents|balance\.(grossCents|netCents)))|\.claimsCents|\.tenants\[\d+\]\.balanceCents|\.expenses\.((items|groups)\[\d+\]\.(categories\[\d+\]\.)?)?(deductibleCents|privateCents|deductiblePercent)|\.surplus(Paid|Received|Soll)Cents)$/,
    // Nur an einem Bestand mit Hauptzähler und einer Position nach Verbrauch, in dem sich im Zeitraum der Ausgabe zwei
    // Mietverhältnisse einer Wohnung überschneiden oder eine Wohnung mit Mietverhältnis im Lauf des Zeitraums ihre Nutzung wechselt
    // (`occupiedDaysCase`). **Jede Lage deckt nur ihre Richtung:** Bei der Überschneidung entfällt der Hinweis, und der Eigenanteil
    // steigt; beim Nutzungswechsel kommt der Hinweis dazu, und der Eigenanteil sinkt; nur wo beides im Zeitraum liegt, beides. Ein
    // Fehler, der bei einem Nutzungswechsel den Eigenanteil erhöht, bleibt so unerklärt. Und nur, was daraus folgt:
    //   - der Hinweis `meter.unit-partial` entfällt (Überschneidung) oder kommt dazu (Nutzungswechsel);
    //   - beim Vermieter wechselt der Grund einer Position nach Verbrauch (Rest des Hauptzählers, Eigenanteil, Leerstand), die
    //     Summe seiner Gründe bleibt bis auf einen Cent, der Eigenanteil darin geht in die Richtung der Lage;
    //   - die Rohwerte ändern sich nur in Zeilen des Vermieters, die eines Mieters höchstens um den Rest-Cent;
    //   - Anteile, Summen und Salden der Mieter weichen höchstens um einen Cent ab;
    //   - in der Anlage V wandert nur zwischen abziehbar und privat (ihre Summe bleibt je Position, Kostenart, Gruppe und im
    //     Ganzen), und der Überschuss ändert sich genau um das, was anders abziehbar ist.
    // In der Höhe bindet der unabhängige Rechner.
    when: (d, stock, c) => meterRestChange(occupiedDaysCase(stock, c), d, stock, c) && (personGapSettlements(stock, c)?.every((v) => v.right) ?? false),
    sentence: 'Kosten nach Verbrauch hinter einem Hauptzähler: Überschnitten sich zwei Mietverhältnisse einer Wohnung, hielt Version 0.29.0 ihren Zähler für lückenhaft und ließ den Rest des Hauptzählers als abziehbaren Anteil beim Vermieter. Jetzt zählt jeder Tag je Wohnung einmal: Der Rest ist Eigenanteil der selbstgenutzten Wohnung ohne Zähler, der private Anteil in der Anlage V steigt, und der Anteil eines Mieters an der Position kann sich um einen Cent verschieben. Umgekehrt bei einer Wohnung, deren Nutzung im Lauf des Zeitraums wechselte (zeitweise außerhalb der Abrechnungseinheit oder selbstgenutzt), während dort ein Mieter wohnte: Version 0.29.0 verlangte vom Zähler nur die Tage, für die der Mieter Kosten trägt. Jetzt muss er die ganze bewohnte Zeit decken; fehlt ein Teil, erscheint der Hinweis dazu, und der Rest geht nach Wohnfläche und Tagen an die Zeiten ohne Messwert: Ihr Eigenanteil ist nur noch der Teil Ihrer selbstgenutzten Wohnung, und der private Anteil in der Anlage V sinkt (#1408, #1469). Bitte sehen Sie Abrechnung und Anlage V dieses Zeitraums neu an.',
    example: () => branchCase('Hauptzähler mit überschneidenden Mietverhältnissen', 1).stock,
    exampleOptions: () => branchCase('Hauptzähler mit überschneidenden Mietverhältnissen', 1).options,
  },
  // ---------- Bewohnt durch ein Mietverhältnis außerhalb der Abrechnung (#1428) ----------
  {
    id: 'leerstand-ohne-flaeche-mit-wechsel',
    issue: 1428,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export', 'rohwerte', 'probelauf', 'steuer'],
    path: PERSON_PATH('notices\\{\\+basis\\.vacancy-persons(#\\d+)?\\}|legalBasis\\.values\\{\\+practice\\.vacancy-persons\\}'),
    // Nur wo eine Einheit ohne Fläche allein durch ein Mietverhältnis in ihrer Zeit außerhalb der Abrechnung bewohnt ist und im
    // selben Zeitraum vermietet geführt wird (`ISSUE_ITEMS[1428]`), und nur in dieser Richtung: Der Leerstand wächst, kein anderer
    // trägt mehr. Die Höhe bestätigt der unabhängige Rechner; was daraus folgt, ist dasselbe wie bei #1421 (`personsChange`).
    when: (d, stock, c) => {
      // Der Rechtswert steht da, sobald ein solcher Leerstand gezählt wird, auch in einer Heizkostenabrechnung ohne Position nach Personen.
      if (c.inner.includes('{+practice.')) { const v = verifiedAt(stock, c); return d.old === undefined && v !== null && v.right && livedOutsideOnly(v) }
      if (c.inner.includes('{+basis.')) return d.old === undefined && personGapOnly(stock, c, 1428) !== null
      return personsChange(1428, d, stock, c)
    },
    sentence: 'Kosten nach Personen: Wohnte in einer Wohnung ohne eingetragene Fläche jemand nur in der Zeit, in der sie außerhalb der Abrechnungseinheit war, zählte Version 0.29.0 ihren Leerstand im selben Zeitraum nicht, und die übrigen Mieter trugen ihn mit. Jetzt zählt er wie bei jeder leeren Wohnung mit einer Person und bleibt bei Ihnen; die Anteile der Mieter sind dadurch niedriger (#1428). Bitte sehen Sie Abrechnung und Anlage V dieses Zeitraums neu an.',
    example: () => branchCase('Kauf und Verkauf mit Zimmern hinter dem Hauptzähler und Zeit ohne Basis', 62).stock,
    exampleOptions: () => branchCase('Kauf und Verkauf mit Zimmern hinter dem Hauptzähler und Zeit ohne Basis', 62).options,
  },
  // ---------- Vorwegabzug für Gewerbe mit Umbau (#1422) ----------
  {
    id: 'vorwegabzug-umbau-und-laden',
    issue: 1422,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export', 'rohwerte', 'probelauf', 'steuer'],
    path: PERSON_PATH('notices\\{\\+(persons\\.gap|commercial-share\\.kind-changed)@costItem:[^}]+\\}|notices\\{-basis\\.vacancy-persons\\}|notices\\{[-+]basis\\.tenancy-nonresidential-no-persons@tenancy:[^}]+\\}'),
    // Zwei Folgen derselben Korrektur. Beträge: nur an einer Position mit Vorwegabzug, wenn im Zeitraum eine Einheit umgebaut wird
    // und eine Einheit zeitweise außerhalb liegt (`ISSUE_ITEMS[1422]`), in der Höhe des unabhängigen Rechners. Hinweise: Ein Laden,
    // der den ganzen Zeitraum Gewerbe ist, wird an einer Position mit Vorwegabzug nicht mehr nach Personen gefragt (`shopHintGone`).
    when: (d, stock, c) => personsChange(1422, d, stock, c) || shopHintGone(d, stock, c),
    sentence: 'Vorwegabzug für Gewerbe: Wurde im Zeitraum eine Wohnung zu Gewerbe oder umgekehrt und lag eine Einheit zeitweise außerhalb der Abrechnungseinheit, trugen die Mieter in Version 0.29.0 auch die Kosten der Tage mit, an denen es auf ihrer Seite (Gewerbe oder Wohnungen) keine Einheit in der Abrechnung gab. Jetzt bleibt deren Teil bei Ihnen. Außerdem fragt die Abrechnung bei einem Laden, der nur am Vorwegabzug teilnimmt, nicht mehr nach Personen; das ändert keinen Betrag (#1422). Bitte sehen Sie Abrechnungen mit einem solchen Umbau neu an.',
    example: () => commercialMoveStock(),
  },
  // ---------- Vorwegabzug mit Umbau: Tage, an denen auf einer Seite niemand etwas trägt (#1447) ----------
  {
    id: 'vorwegabzug-umbau-niemand-traegt',
    issue: 1447,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export', 'rohwerte', 'probelauf', 'steuer'],
    path: PERSON_PATH('notices\\{\\+(persons\\.gap|devices\\.gap|commercial-share\\.kind-changed)@costItem:[^}]+\\}'),
    // Nur an einer Position mit Vorwegabzug und Umbau, an der `ISSUE_ITEMS[1447]` gilt, in der Höhe des unabhängigen Rechners.
    when: (d, stock, c) => personsChange(1447, d, stock, c),
    sentence: 'Vorwegabzug für Gewerbe: Wurde im Zeitraum eine Wohnung zu Gewerbe oder umgekehrt, trugen die Mieter in Version 0.29.0 auch die Tage mit, an denen auf ihrer Seite niemand etwas trug, zum Beispiel weil die Personenzahl Ihrer eigenen Wohnung, eine Fläche oder ein Gerät fehlt. Jetzt bleibt deren Teil bei Ihnen, wie ohne Umbau (#1447). Beim Schlüssel nach Anzahl der Geräte trug außerdem ein einziger Tag nach dem Umbau zu viel; der Betrag einer Wohnung kann dadurch auch steigen (#1468). Bitte tragen Sie fehlende Angaben ein und sehen Sie Abrechnungen mit einem solchen Umbau neu an.',
    example: () => emptySideStock(),
  },
  // ---------- Vorwegabzug mit Umbau: eine Seite liegt ganz außerhalb der Abrechnung (#1591) ----------
  {
    id: 'vorwegabzug-seite-ganz-ausserhalb',
    issue: 1591,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export', 'rohwerte'],
    path: /^(abrechnung|export|rohwerte)\/[^/]+\/(anlage:[^/]+\/)?[^/.[]+(\.notices\{-item\.no-basis@costItem:[^}]+\}|(\.json)?\.statements\[\d+\]\.(rows(\.length|\[\d+\])|suggestionScaling)|\[\d+\]\.forced)$/,
    when: (d, stock, c) => outsideSideChange(d, stock, c),
    sentence: 'Vorwegabzug für Gewerbe: Wurde im Zeitraum eine Wohnung zu Gewerbe oder umgekehrt und lagen alle Gewerbeeinheiten oder alle Wohnungen nur außerhalb der Abrechnung, verteilte Version 0.29.0 die ganze Position nicht und nannte eine fehlende Angabe als Grund. Jetzt bleibt nur der Betrag dieser Seite bei Ihnen, den übrigen tragen die anderen Mieter (#1591).',
    example: () => outsideSideStock(),
  },
  // ---------- Fehlende Personenzahl der eigenen Wohnung (#1424) ----------
  {
    id: 'leerstand-ist-eigenanteil-ohne-personenzahl',
    issue: 1424,
    kernel: 'kern029',
    kinds: ['abrechnung', 'steuer'],
    path: /^(abrechnung\/[^/]+\/(anlage:[^/]+\/)?[^/.]+\.(landlord\.rows\[\d+\]\.(landlordParts(\.length|\[\d+\](\.(cents|reason))?)|selfWithoutBasisCents)|selfUsedShareCents|notices\{\+basis\.self-no-persons@unit:[^}]+\})|steuer\/[^/]+\/\d{4}\.(cheapRent\.units\[\d+\]\.(gratuitousCents|paidFactor|tenancies\[\d+\]\.(chargesCents|entgeltCents|quotePercent|verdict))|expenses\.((items|groups)\[\d+\]\.(categories\[\d+\]\.)?)?(deductibleCents|gratuitousCents|privateCents)|expenses\.items\[\d+\]\.(steps(\.length|\[\d+\](\.(label|term))?)|deductiblePercent|settlementPrivateCents|allocation)|selfUsedShareCents|surplus(Paid|Received|Soll)Cents))$/,
    // Nur wo eine selbst genutzte Wohnung keine Personenzahl hat und an einer Position nach Personen Leerstand oder nicht
    // verteilte Kosten beim Vermieter liegen. Bei den Gründen des Vermieters wandert genau der Leerstand der Tage mit der eigenen
    // Wohnung zum Eigenanteil (`ownVacancy`, Tag für Tag gezählt), seine Summe bleibt. **Kein Pfad eines Mieters steht hier**: Ihre
    // Beträge ändern sich nicht. In der Anlage V folgt der private Teil dem Eigenanteil der Abrechnung (`taxFollowsBill`).
    // Offen: Am Rest des Hauptzählers nach Personen und bei sich überschneidenden Mietverhältnissen binden nur
    // Richtung und Obergrenze.
    when: (d, stock, c) => ownVacancyChange(1424, d, stock, c),
    sentence: 'Anlage V: Fehlt bei Ihrer selbst genutzten Wohnung die Zahl der Personen im eigenen Haushalt, standen Kosten nach Personen in Version 0.29.0 als Leerstand oder nicht verteilt da und waren abziehbar, auch soweit sie auf Ihren Haushalt entfielen. Jetzt gilt dieser Teil für die Zeit Ihrer Eigennutzung als Ihr Eigenanteil und ist privat, bis Sie die Personenzahl eintragen; ein Hinweis nennt den Betrag. Die Anteile der Mieter ändern sich nicht (#1424). Bitte tragen Sie die Personenzahl ein und sehen Sie die Anlage V dieses Jahres neu an.',
    example: () => branchCase('Personenschlüssel mit Tagen ohne Einheit und Zimmer ohne Personenzahl', 227).stock,
    exampleOptions: () => branchCase('Personenschlüssel mit Tagen ohne Einheit und Zimmer ohne Personenzahl', 227).options,
  },
  // ---------- Hauptzähler: Nutzung im Zeitraum statt der gespeicherten (#1429) ----------
  {
    id: 'zaehler-nach-frueherem-nutzungswechsel',
    issue: 1429,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export', 'probelauf', 'rohwerte', 'steuer'],
    path: METER_GAP_PATH,
    // Nur wo eine Wohnung vor dem Zeitraum (oder an seinem ersten Tag) von oder zur Eigennutzung gewechselt hat
    // (`meterIssue`), in der Höhe des unabhängigen Rechners (`meterChange`); die Mieter höchstens um den Rest-Cent.
    when: (d, stock, c) => meterChange(1429, d, stock, c),
    sentence: 'Kosten nach Verbrauch hinter einem Hauptzähler: Hatten Sie eine Wohnung früher selbst genutzt und vermieten sie längst (oder umgekehrt), prüfte Version 0.29.0 ihren Zähler noch nach der früheren Nutzung. Dadurch stand der Rest des Hauptzählers beim falschen Grund: Bei einer früher selbst genutzten Wohnung galt er als abziehbar, obwohl er Ihr Eigenanteil ist, und umgekehrt. Jetzt zählt die Nutzung im Zeitraum; der private Anteil in der Anlage V kann dadurch steigen oder sinken, die Anteile der Mieter ändern sich höchstens um einen Cent (#1429). Bitte sehen Sie die Anlage V dieses Jahres neu an.',
    example: () => earlierSelfUseStock(),
  },
  // ---------- Leeres Zimmer neben dem eigenen Zimmer ohne Personenzahl (#1450) ----------
  {
    id: 'leeres-zimmer-ist-eigenanteil-ohne-personenzahl',
    issue: 1450,
    kernel: 'kern029',
    kinds: ['abrechnung', 'steuer'],
    path: /^(abrechnung\/[^/]+\/(anlage:[^/]+\/)?[^/.]+\.(landlord\.rows\[\d+\]\.(landlordParts(\.length|\[\d+\](\.(cents|reason))?)|selfWithoutBasisCents)|selfUsedShareCents|notices\{\+basis\.self-no-persons@unit:[^}]+\})|steuer\/[^/]+\/\d{4}\.(cheapRent\.units\[\d+\]\.(gratuitousCents|paidFactor|tenancies\[\d+\]\.(chargesCents|entgeltCents|quotePercent|verdict))|expenses\.((items|groups)\[\d+\]\.(categories\[\d+\]\.)?)?(deductibleCents|gratuitousCents|privateCents)|expenses\.items\[\d+\]\.(steps(\.length|\[\d+\](\.(label|term))?)|deductiblePercent|settlementPrivateCents|allocation)|selfUsedShareCents|surplus(Paid|Received|Soll)Cents))$/,
    // Wie der Eintrag zu #1424, aber nur am Zähler einer Wohnung, der nach Personen auf ihre Zimmer geht. Offen: Hier binden Richtung
    // und Obergrenze, die Höhe rechnet calc-zimmer.test.ts Tag für Tag nach.
    when: (d, stock, c) => ownVacancyChange(1450, d, stock, c),
    sentence: 'Anlage V: Wird der Zähler einer Wohnung nach Personen auf ihre Zimmer geteilt und fehlt bei Ihrem selbst genutzten Zimmer die Personenzahl, standen die Kosten eines leeren Zimmers in Version 0.29.0 als abziehbarer Leerstand da. Jetzt gilt dieser Teil als Ihr Eigenanteil und ist privat, bis Sie die Personenzahl eintragen (#1450). Die Anteile der Mieter ändern sich nicht. Bitte tragen Sie die Personenzahl ein und sehen Sie die Anlage V der noch offenen Jahre neu an.',
    example: () => ownRoomStock(),
  },
  // ---------- Hauptzähler: Lücke im Zähler einer eigenen Wohnung (#1448) ----------
  {
    id: 'zaehler-luecke-eigene-wohnung',
    issue: 1448,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export', 'probelauf', 'rohwerte', 'steuer'],
    path: METER_GAP_PATH,
    // Nur wo hinter dem Hauptzähler allein eigene Tage ohne Messwert sind (`meterIssue`), in der Höhe des unabhängigen Rechners
    // (`meterChange`); die Mieter höchstens um den Rest-Cent.
    when: (d, stock, c) => meterChange(1448, d, stock, c),
    sentence: 'Kosten nach Verbrauch hinter einem Hauptzähler: Hatte in Version 0.29.0 der Zähler einer von Ihnen selbst genutzten Wohnung eine Lücke, galt der Rest des Hauptzählers als abziehbar, auch wenn nur Verbrauch Ihrer eigenen Wohnungen darin steckte. Jetzt ist er Ihr Eigenanteil und in der Anlage V privat (#1448). Die Anteile der Mieter ändern sich höchstens um einen Cent durch das Runden. Bitte sehen Sie die Anlage V der noch offenen Jahre neu an.',
    example: () => ownGapStock(),
  },
  // ---------- Hauptzähler: fehlende Messwerte und Boiler (#1469 bis #1474) ----------
  {
    id: 'rest-nach-flaeche-und-tagen',
    issue: 1469,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export', 'probelauf', 'rohwerte', 'steuer'],
    path: METER_GAP_PATH,
    // Nur wo Tage von Mietern ohne Messwert sind und die Mieter dasselbe zahlen (`meterIssue`); der Eigenanteil in der Höhe des Rechners.
    when: (d, stock, c) => meterChange(1469, d, stock, c),
    sentence: 'Kosten nach Verbrauch hinter einem Hauptzähler: Fehlten Messwerte Ihrer eigenen und zugleich einer vermieteten Wohnung, galt der ganze Rest des Hauptzählers in Version 0.29.0 als abziehbar, schon bei einem einzigen Tag. Jetzt wird er für die Anlage V nach Fläche und Tagen ohne Messwert geteilt, und Ihr Teil ist privat (#1469). Die Anteile der Mieter ändern sich höchstens um einen Cent. Bitte sehen Sie die Anlage V der noch offenen Jahre neu an.',
    example: () => meterGapHouse('tenant'),
  },
  {
    id: 'zaehlerluecke-nach-lage',
    issue: 1470,
    kernel: 'kern029',
    kinds: ['abrechnung'],
    // Auch in der getrennten Heizkostenabrechnung einer Anlage.
    path: /^abrechnung\/[^/]+\/(?:anlage:[^/]+\/)?[^/.]+\.notices\{(?:\+meter\.unit-partial@unit|-meter\.(?:main-gap|main-rest-shared)@costItem):[^}]+\}$/,
    // Nur der Hinweis, und nur an einer Einheit mit bewohnten Tagen ohne Messwert, vom unabhängigen Rechner Tag für Tag gezählt. Nennt er sie,
    // entfällt „Wohnungszähler erfassen wenig vom Hauptzähler“ an dieser Position.
    when: (d, stock, c) => meterChange(1470, d, stock, c),
    sentence: 'Kosten nach Verbrauch: Fehlt im Zähler einer Wohnung ein Messwert für einen Teil der bewohnten Zeit, nennt die Abrechnung das jetzt auch, wenn der Zähler dafür in leeren Monaten abgelesen war oder die Lücke bei Ihnen liegt (#1470). Der Hinweis, dass die Wohnungszähler wenig vom Hauptzähler erfassen, entfällt dann. Bitte tragen Sie die fehlende Ablesung nach.',
    example: () => meterGapHouse('shifted'),
  },
  {
    id: 'eigene-zaehlerluecke-nicht-an-mieter',
    issue: 1471,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export', 'probelauf', 'rohwerte', 'steuer'],
    path: METER_GAP_PATH,
    // Nur wo Tage der Eigennutzung oder außerhalb der Abrechnung ohne Messwert sind (`meterIssue`); jeder Mieter genau in der Höhe des Rechners.
    when: (d, stock, c) => meterChange(1471, d, stock, c),
    sentence: 'Kosten nach Verbrauch hinter einem Hauptzähler: Fehlte im Zähler Ihrer eigenen Wohnung oder einer Wohnung außerhalb der Abrechnung eine Ablesung, zahlten die Mieter in Version 0.29.0 deren Verbrauch mit. Jetzt zahlen sie nur, was ihre Zähler messen, den Rest tragen Sie (#1471). Bitte sehen Sie Abrechnungen mit dieser Lage neu an.',
    example: () => meterGapHouse('own'),
  },
  {
    id: 'zaehlerluecke-eines-mieters-nicht-an-andere',
    issue: 1539,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export', 'probelauf', 'rohwerte', 'steuer'],
    path: METER_GAP_PATH,
    // Nur wo allein Mietern mit abgelesenem Zähler Messwerte fehlen (`meterIssue`); jeder Mieter genau in der Höhe des Rechners.
    when: (d, stock, c) => meterChange(1539, d, stock, c),
    sentence: 'Kosten nach Verbrauch hinter einem Hauptzähler: Fehlte im Zähler eines Mieters eine Ablesung, zahlten die übrigen Mieter in Version 0.29.0 dessen nicht gemessenen Verbrauch mit. Jetzt zahlt jeder nur, was sein Zähler misst, den Rest tragen Sie, bis die Ablesung nachgetragen ist (#1539). Bitte sehen Sie offene Abrechnungen mit dieser Lage neu an.',
    example: () => tenantGapStock(),
  },
  {
    id: 'hauptzaehlertausch-mit-gemeinsamen-tagen',
    issue: 1545,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export', 'probelauf', 'rohwerte', 'steuer'],
    path: METER_GAP_PATH,
    // Nur wo zwei Hauptzähler einige Tage zugleich abgelesen sind (`overlapsMain`); jeder Mieter genau in der Höhe des Rechners.
    when: (d, stock, c) => meterChange(1545, d, stock, c),
    sentence: 'Kosten nach Verbrauch hinter einem Hauptzähler: Wurde der Hauptzähler getauscht und waren alter und neuer einige Tage zugleich abgelesen, galt in Version 0.29.0 keiner von beiden, und die Mieter zahlten den Verbrauch Ihrer Wohnung ohne Zähler mit. Jetzt zählen beide zusammen (#1545). Bitte sehen Sie Abrechnungen mit dieser Lage neu an.',
    example: () => overlappingMainStock(),
  },
  {
    id: 'zwei-anschluesse-einer-getauscht',
    issue: 1580,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export', 'probelauf', 'rohwerte', 'steuer'],
    path: METER_GAP_PATH,
    // Nur wo neben zwei Hauptzählern mit gemeinsamen Tagen ein dritter misst; jeder Mieter genau in der Höhe des Rechners.
    when: (d, stock, c) => meterChange(1580, d, stock, c),
    sentence: 'Kosten nach Verbrauch in einem Haus mit zwei Hausanschlüssen: Wurde an einem der Hauptzähler getauscht und waren alter und neuer einige Tage zugleich abgelesen, galt in Version 0.29.0 keiner von allen, und die Mieter zahlten den Verbrauch Ihrer Wohnung ohne Zähler mit. Jetzt zählen alle zusammen (#1580). Bitte sehen Sie offene Abrechnungen mit dieser Lage neu an.',
    example: () => twoConnectionsStock(),
  },
  {
    id: 'zwischenzaehler-ohne-luecke-getauscht',
    issue: 1554,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export', 'probelauf', 'rohwerte', 'steuer'],
    path: /^(abrechnung|export|probelauf|rohwerte|steuer)\/.+$/,
    // Nur wo ein Zwischenzähler ohne Lücke getauscht ist; jede Stelle genau so, wie 0.29.0 sie mit einem durchgehenden Zähler ausgibt.
    when: (d, stock, c) => swappedSubChange(d, stock, c),
    sentence: 'Kosten nach Verbrauch mit Zwischenzähler: Wurde der Zwischenzähler im Lauf des Jahres getauscht, verteilte Version 0.29.0 die Position gar nicht, und Sie trugen alles. Jetzt zählen alter und neuer zusammen wie ein durchgehender, wenn der neue am Tag des letzten Stands des alten beginnt (#1554). Bitte sehen Sie offene Abrechnungen mit dieser Lage neu an.',
    example: () => swappedSubMeterStock(),
  },
  {
    id: 'nicht-vereinbart-ohne-restcent',
    issue: 1547,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export', 'probelauf', 'rohwerte', 'steuer'],
    path: new RegExp(`${PERSON_PATH('undistributed').source}|^abrechnung/[^{]*\\.notices\\{-allocation\\.not-agreed@tenancy:[^}]+\\}$`),
    // Nur wo eine Position bei einem Mieter nicht vereinbart ist; jeder übrige Mieter zahlt genau, was 0.29.0 ohne den Eintrag verlangte.
    when: (d, stock, c) => agreedCentGone(d, stock, c) ?? personsChange(1547, d, stock, c),
    sentence: 'Kostenart bei einem Mieter nicht vereinbart: In Version 0.29.0 konnte der Eintrag den Anteil eines anderen Mieters um einen Cent verschieben. Jetzt zahlt jeder andere Mieter genau dasselbe wie ohne den Eintrag, den Rest tragen Sie (#1547).',
    example: () => notAgreedCentStock(),
  },
  {
    id: 'hausverbrauch-nach-hauptzaehlertausch',
    issue: 1545,
    kernel: 'kern029',
    kinds: ['verbrauch-wohnung'],
    path: /^verbrauch-wohnung\/.+\.rows\[\d+\]\.(?:current|previous)\.coveredDays$/,
    when: (d, stock, c) => houseDaysChange(d, stock, c),
    sentence: 'Verbrauch je Wohnung: Waren nach einem Tausch des Hauptzählers alter und neuer einige Tage zugleich abgelesen, nannte der Bericht in Version 0.29.0 zu wenige gemessene Tage für das Haus. Jetzt zählt jeder Tag, den einer von beiden misst (#1545).',
    example: () => overlappingMainStock(),
  },
  {
    id: 'weiterer-zaehler-misst-noch-nicht',
    issue: 1471,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export', 'probelauf'],
    path: /^(?:abrechnung|export|probelauf)\/.+\.notices\{\+meter\.(?:unit-not-read|former|replaced-assumed|replaced-late)@meter:[^}]+\}$/,
    // Kein Betrag, nur der Hinweis.
    when: (d, stock, c) => silentMeterChange(d, stock, c),
    sentence: 'Kosten nach Verbrauch: Hat eine Wohnung neben einem abgelesenen Zähler einen weiteren, der nicht mitzählt (noch ohne Ablesung, seit langem ohne neuen Stand oder ausgetauscht), nennt ihn jetzt ein Hinweis; an den Beträgen ändert der Hinweis nichts (#1471).',
    example: () => meterGapHouse('unread'),
  },
  {
    id: 'verbrauch-vergessener-zaehler',
    issue: 1471,
    kernel: 'kern029',
    kinds: ['verbrauch-wohnung'],
    path: /^verbrauch-wohnung\/.+\.rows\[\d+\]\.(?:current|previous)\.coveredDays$/,
    when: (d, stock, c) => forgottenMeterChange(d, stock, c),
    sentence: 'Verbrauch je Wohnung: Ist von zwei Zählern einer Wohnung einer im Zeitraum nicht mehr abgelesen, stand der Zeitraum in Version 0.29.0 als vollständig gemessen da. Jetzt zählt der fehlende Stand; ein ausgetauschter Zähler und sein Nachfolger zählen zusammen (#1471).',
    example: () => meterGapHouse('forgotten'),
  },
  {
    id: 'zaehlertausch-in-der-uebersicht',
    issue: 1496,
    kernel: 'kern029',
    kinds: ['verbrauch', 'verbrauch-wohnung'],
    path: /^(?:verbrauch\/[^[]+\[\d+\]\.(?:period(?:Covered|Gap|Slack).*|longUnread|notices\{\+meter\.replaced-(?:late|assumed)@meter:[^}]+\})|verbrauch-wohnung\/.+\.rows\[\d+\]\.(?:current|previous)\.(?:full|unread|gaps|slack).*)$/,
    // Nur Anzeige, und nur an einem Zähler, der einen anderen am selben Platz ablöst oder von ihm abgelöst wird.
    when: (d, stock, c) => (c.inner.includes('.notices{') ? silentMeterChange(d, stock, c) : swapShownChange(d, stock, c)),
    sentence: 'Zähler: Nach einem Zählertausch nannte Version 0.29.0 beim alten Zähler eine Lücke, wenn der neue schon vor dessen letzter Ablesung eingetragen war oder der Tausch vor dem Zeitraum lag. Jetzt gilt dieselbe Regel wie in der Abrechnung; genannt werden nur Tage, die keiner der beiden misst. Beginnt der neue mehr als 14 Tage nach dem letzten Stand des alten, fragt ein Hinweis, ob der alte noch hängt (#1496); ebenso, wenn sich die Ablesungen beider überschneiden (#1510).',
    example: () => meterGapHouse('swapped'),
  },
  {
    id: 'hinweise-zu-zaehlerstaenden',
    issue: 1510,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export', 'probelauf'],
    path: /^(?:abrechnung|export|probelauf)\/.+\.notices\{\+(?:meter\.(?:unit-not-read|negative)@meter|basis\.self-no-persons@unit):[^}]+\}$/,
    // Kein Betrag, nur der Hinweis.
    when: (d, stock, c) => readingNoticeChange(d, stock, c),
    sentence: 'Kosten nach Verbrauch: Die Abrechnung nennt jetzt auch einen Zählerstand, der im Zeitraum fällt, einen Zähler Ihrer eigenen Wohnung ohne Ablesung und eine fehlende Personenzahl, wenn der Allgemeinverbrauch nach Personen geht. An den Beträgen ändert das nichts (#1510).',
    example: () => meterGapHouse('dent'),
  },
  {
    id: 'boiler-nicht-doppelt',
    issue: 1473,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export', 'probelauf', 'rohwerte', 'steuer'],
    path: METER_GAP_PATH,
    // Nur wo eine Einheit keinen Warmwasseranschluss hat und nach Kaltwasser verteilt wird; jeder Mieter genau in der Höhe des Rechners.
    when: (d, stock, c) => meterChange(1473, d, stock, c),
    sentence: 'Wasser nach Verbrauch: Der Warmwasserzähler hinter einem Boiler zählte in Version 0.29.0 zusätzlich zum Kaltwasserzähler, durch den dasselbe Wasser schon gelaufen war. Hat die Wohnung laut Stammdaten keinen Warmwasseranschluss, zählt er jetzt nicht mehr mit (#1473). Bitte sehen Sie Abrechnungen mit solchen Wohnungen neu an.',
    example: () => meterGapHouse('boiler'),
  },
  {
    id: 'eigene-warmwasserluecke-nicht-an-mieter',
    issue: 1474,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export', 'probelauf', 'rohwerte', 'steuer'],
    path: METER_GAP_PATH,
    // Wie #1471, wenn auf der Seite des Vermieters nur Messwerte von Warmwasserzählern fehlen.
    when: (d, stock, c) => meterChange(1474, d, stock, c),
    sentence: 'Kosten nach Verbrauch hinter einem Hauptzähler: Fehlte am Warmwasserzähler Ihrer eigenen Wohnung eine Ablesung, zahlten die Mieter in Version 0.29.0 deren Verbrauch mit, und kein Hinweis nannte sie. Jetzt zahlen sie nur, was ihre Zähler messen (#1474). Bitte sehen Sie Abrechnungen mit dieser Lage neu an.',
    example: () => meterGapHouse('hot'),
  },
  {
    id: 'eigene-zaehlerluecke-hauptzaehler-kurz-oder-teilnehmer',
    issue: 1483,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export', 'probelauf', 'rohwerte', 'steuer'],
    path: METER_GAP_PATH,
    // Nur wo Messwerte fehlen und die Position nur für einen Teil der Wohnungen gilt oder dem Hauptzähler Tage am Rand fehlen
    // (`meterIssue`); jeder Mieter genau in der Höhe des Rechners.
    when: (d, stock, c) => meterChange(1483, d, stock, c),
    sentence: 'Kosten nach Verbrauch hinter einem Hauptzähler: Fehlten dem Hauptzähler selbst einige Tage oder galt die Kostenposition nur für einen Teil der Wohnungen, zahlten die Mieter in Version 0.29.0 den nicht gemessenen Verbrauch einer Wohnung ohne Messwert mit, etwa Ihrer eigenen. Jetzt tragen Sie ihn, soweit der Hauptzähler ihn belegt, sonst weist ein Hinweis darauf hin (#1483). Haben Sie für den Rest des Hauptzählers einen eigenen Schlüssel gewählt, gilt er jetzt auch dann, wenn dem Hauptzähler Tage fehlen. Bitte sehen Sie Abrechnungen mit dieser Lage neu an.',
    example: () => meterGapHouse('mainShort'),
  },
  {
    id: 'teilnehmer-ohne-messwert-hinter-dem-hauptzaehler',
    issue: 1483,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export', 'rohwerte', 'steuer'],
    path: /^(?:abrechnung\/.+\.notices\{-meter\.no-consumption@costItem:[^}]+\}|(?:abrechnung|export)\/.+\.statements\[\d+\]\.rows(?:\.length|\[\d+\])|rohwerte\/[^[]+\[\d+\]\.forced|steuer\/[^/]+\/\d{4}\.expenses\.items\[\d+\]\.(?:allocation|steps(?:\.length|\[\d+\](?:\.(?:label|term|value))?)))$/,
    // Kein Betrag: Die Position trägt vorher wie nachher ganz der Vermieter; nur der Weg dahin ist ein anderer.
    when: (d, stock, c) => participantsRestChange(d, stock, c),
    sentence: 'Kosten nach Verbrauch für ausgewählte Wohnungen: Ist nur der Hauptzähler abgelesen und keiner der Wohnungszähler, hieß es in Version 0.29.0 „Kein Verbrauch erfasst“. Jetzt nennt die Abrechnung die Zähler, denen ein Stand fehlt, und der Rest des Hauptzählers bleibt bei Ihnen (#1483). Für die Mieter ändert sich nichts.',
    example: () => participantsRestStock(),
  },
  {
    id: 'wohnung-ohne-personen-am-allgemeinverbrauch',
    issue: 1475,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export', 'probelauf', 'rohwerte', 'steuer'],
    path: METER_GAP_PATH,
    // Nur bei „Allgemeinverbrauch im Verhältnis der Zähler“ und einer nach Personen geteilten Wohnung ohne Mieter mit Personen; jeder
    // Mieter genau in der Höhe des Rechners.
    when: (d, stock, c) => meterChange(1475, d, stock, c),
    sentence: 'Allgemeinverbrauch im Verhältnis der Zähler: Hatte in einer Wohnung mit Zimmern niemand eine Personenzahl, zahlten die übrigen Mieter in Version 0.29.0 deren Teil am Allgemeinverbrauch mit. Jetzt tragen Sie ihn (#1475). Bitte sehen Sie Abrechnungen mit dieser Lage neu an.',
    example: () => unsplitRoomsStock(),
  },
  // ---------- Arbeit selbst erledigt und Wohnung zeitweise außerhalb (#1476) ----------
  {
    id: 'selbst-erledigt-nur-abgerechnete-tage',
    issue: 1476,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export', 'rohwerte', 'probelauf', 'steuer'],
    path: new RegExp(`${DISTRIBUTION_PATH('').source.slice(0, -1)}|^(abrechnung|export)/[^/]+/[^/.]+(\\.json)?\\.(statements\\[\\d+\\]|landlord)\\.rows(\\.length|\\[\\d+\\])$|^abrechnung/[^/]+/[^/.]+\\.notices\\{-caretaker\\.exempt@tenancy:[^}]+\\}$|^probelauf/[^/]+/[^/.]+\\.(claimsCents|tenants\\[\\d+\\]\\.balanceCents)$|${TAX_PATH}`),
    // Nur Positionen aus `ISSUE_ITEMS[1476]`; die Höhe bestätigt der unabhängige Rechner, der die selbst erledigten Tage in der abgerechneten
    // Zeit zählt. Der Hinweis entfällt nur bei einem Mieter, dem der Rechner keinen solchen Tag gibt. Probelauf und Anlage V binden wie bei #1367.
    // Offen: Kommt die Wohnung im selben Zeitraum zurück, rechnet der Rechner nicht; diese Lage prüft calc-hauswart.test.ts von Hand.
    when: (d, stock, c) => {
      const gone = /^\.notices\{-caretaker\.exempt@tenancy:([^}#]+)\}$/.exec(c.inner)
      if (gone) {
        const v = verifiedAt(stock, c)
        const t = v?.snapshot.tenancies.find((x) => x.id === gone[1])
        if (!v?.right || !t || d.now !== undefined) return false
        const own = v.snapshot.costItems.filter((x) => worksWhileAway(v.snapshot, x, t) && !(x.notAgreedTenancyIds ?? []).includes(t.id))
        const share = (item: SnapshotCostItem): number => { const r = dayByDay(v.snapshot, item); return r.kind === 'shares' ? r.exact.get(t.id) ?? 0 : 0 }
        return own.length > 0 && own.every((x) => { const { doneByCaretaker: _done, ...plain } = x; return supports(v.snapshot, x) && Math.abs(share(x) - share(plain)) <= noise(x.amountCents) })
      }
      if (!/^(steuer|probelauf)\//.test(c.at)) return distributionChange(1476, stock, c) || rowsMoved(1476, stock, c)
      const list = verifiedSettlements(stock, c)
      if (list === null || !list.some((v) => [...v.changed.values()].some((x) => issuesOf(x, v).includes(1476)))) return false
      if (c.at.startsWith('probelauf/')) return typeof d.old === 'number' && typeof d.now === 'number' && Math.abs(d.now - d.old) <= personGapShift(list)
      return taxFollows(d, stock, c, list) && notesHold(stock, c) && (!hasUnbilled(c.now) || unbilledHolds(stock, c))
    },
    sentence: 'Arbeit selbst erledigt: Gehörte die Wohnung eines Mieters, der eine Arbeit als Hauswarttätigkeit selbst erledigt, zeitweise nicht zur Abrechnung, zählte Version 0.29.0 auch die Tage dieser Zeit. Jetzt zählen nur die abgerechneten Tage: Erledigte er die Arbeit erst außerhalb dieser Zeit, zahlt er mehr, erledigte er sie vor allem in ihr, zahlt er weniger; der Unterschied geht zu Ihren Gunsten oder Lasten, nicht an die übrigen Mieter (#1476). Bitte sehen Sie Abrechnung und Anlage V dieses Zeitraums neu an.',
    example: () => branchCase('Arbeit selbst erledigt und Wohnung zeitweise außerhalb der Abrechnung', 2).stock,
    exampleOptions: () => branchCase('Arbeit selbst erledigt und Wohnung zeitweise außerhalb der Abrechnung', 2).options,
  },
  {
    id: 'ueberschneidung-im-zimmer-am-allgemeinverbrauch',
    issue: 1495,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export', 'probelauf', 'rohwerte', 'steuer'],
    path: METER_GAP_PATH,
    // Nur bei „Allgemeinverbrauch im Verhältnis der Zähler“ und zwei Mietverhältnissen zugleich in einem Zimmer, das zeitweise außerhalb der
    // Abrechnung liegt; jeder Mieter genau in der Höhe des Rechners.
    when: (d, stock, c) => meterChange(1495, d, stock, c),
    sentence: 'Allgemeinverbrauch im Verhältnis der Zähler: Lag ein Zimmer zeitweise außerhalb der Abrechnung und überschnitten sich dort zwei Mietverhältnisse, verteilte Version 0.29.0 zu wenig vom Allgemeinverbrauch auf die übrigen Mieter; jetzt ist deren Anteil unabhängig davon (#1495). Bitte sehen Sie Abrechnungen mit dieser Lage neu an.',
    example: () => branchCase('Lücke am Warmwasserzähler und Wohnung ohne Personen', 11).stock,
    exampleOptions: () => branchCase('Lücke am Warmwasserzähler und Wohnung ohne Personen', 11).options,
  },
  {
    id: 'zimmer-ohne-flaeche-am-zaehler-der-wohnung',
    issue: 1615,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export', 'probelauf', 'rohwerte', 'steuer'],
    path: PERSON_PATH('notices\\{(\\+rooms\\.(zero-area(-outside)?|outside-basis)|-rooms\\.outside-basis)@unit:[^}]+\\}|statements\\[\\d+\\]\\.suggestionScaling'),
    when: bareRoomChange,
    sentence: 'Zimmer mit 0 m² hinter dem Zähler ihrer Wohnung: In Version 0.29.0 zahlten die übrigen Zimmer den ganzen Verbrauch, ohne Hinweis. Jetzt zählt ein beteiligtes Zimmer ohne Fläche dort und beim Rest des Hauptzählers mit der durchschnittlichen Fläche der übrigen beteiligten Zimmer, und ein Hinweis nennt es (#1615). Bitte tragen Sie die Zimmerfläche in den Stammdaten ein und sehen Sie Abrechnungen mit dieser Lage neu an.',
    example: () => bareRoomStock(1),
  },
  // ---------- Verkauf mit verteiltem Erhaltungsaufwand (§ 82b Abs. 2 EStDV) ----------
  {
    id: 'verkauf-verteilter-erhaltungsaufwand',
    issue: 1521,
    kernel: 'kern029',
    kinds: ['steuer'],
    path: /^steuer\/[^/]+\/\d{4}\..+$/,
    // Beim Verkauf ohne eingetragenes Jahr: Der Wert ist der, den **0.29.0** an demselben Bestand mit dem Jahr des Übergangs
    // im Feld `spreadRestYear` ausgibt. Dazu die Auskunft `spreadEndedBySale`, die es dort nicht gab: nur Positionen, die nach
    // dem Jahr des Übergangs noch einen Anteil hätten.
    when: (d, stock, c) => {
      const reference = soldSpread029(stock, c)
      if (reference !== null && c.inner.startsWith('.spreadEndedBySale')) {
        const sold = Number(String(listOf(stock, 'properties').find((x) => x.id === propertyOf(c))?.archivedOn).slice(0, 4))
        const year = Number(yearOf(c))
        const want = listOf(stock, 'costItems').filter((x) => x.propertyId === propertyOf(c) && x.spreadYears != null && outflowYearOf(x) <= sold && outflowYearOf(x) + Number(x.spreadYears) > year)
          .map((x) => ({ costItemId: x.id, description: x.description, outflowYear: outflowYearOf(x), restYear: sold }))
        return d.old === undefined && sold < year && JSON.stringify(at(c.now, '.spreadEndedBySale')) === JSON.stringify(want)
      }
      if (reference === null) return false
      // Nach dem Jahr des Übergangs bezahlt: der Hinweis, dass nicht verteilt wird, mit dem Jahr der Zahlung
      if (c.inner.startsWith('.spreadRestBeforeStart')) {
        const sold = Number(String(listOf(stock, 'properties').find((x) => x.id === propertyOf(c))?.archivedOn).slice(0, 4))
        const year = Number(yearOf(c))
        const want = listOf(stock, 'costItems').filter((x) => x.propertyId === propertyOf(c) && x.spreadYears != null && outflowYearOf(x) === year).map((x) => ({ costItemId: x.id, description: x.description, restYear: year }))
        if (sold < year) return d.old === undefined && JSON.stringify(at(c.now, '.spreadRestBeforeStart')) === JSON.stringify(want)
      }
      if (JSON.stringify(at(reference, c.inner)) === JSON.stringify(d.now)) return true
      // Kommt eine andere Korrektur an demselben Blatt dazu (verbilligte Vermietung, Kauf und Verkauf), muss ihr Eintrag den
      // Unterschied zu 0.29.0 **mit dem Jahr des Übergangs** erklären; für den Verkauf bleibt dann nichts übrig.
      const entered = withSoldYear(stock, propertyOf(c))
      const rest: DifferenceContext = { ...c, old: reference, all: { ...c.all, old: { ...c.all.old, [c.at]: reference } } }
      const left = { ...d, old: at(reference, c.inner) }
      return ALLOWED_DIFFERENCES.some((a) => a.issue !== 1521 && a.kernel === 'kern029' && a.kinds.includes('steuer') && a.path.test(d.path) && a.when(left, entered, rest))
    },
    sentence: 'Anlage V: Ist ein Objekt als verkauft archiviert und war Erhaltungsaufwand auf mehrere Jahre verteilt, zog Version 0.29.0 auch nach dem Verkauf weiter Jahresraten ab. Jetzt zählt der ganze Rest im Jahr des Übergangs, danach nichts mehr (#1521, § 82b Abs. 2 Satz 1 EStDV). Was Sie erst in einem späteren Jahr bezahlt haben, zählt ganz im Jahr der Zahlung. Haben Sie die Anlage V für ein solches Jahr schon abgegeben, fragen Sie Ihren Steuerberater.',
    example: () => branchCase('Verkauf mit verteiltem Erhaltungsaufwand', 1).stock,
    exampleOptions: () => branchCase('Verkauf mit verteiltem Erhaltungsaufwand', 1).options,
  },
  {
    id: 'verteilung-ohne-vermietung',
    issue: 1521,
    kernel: 'kern029',
    kinds: ['steuer'],
    path: /^steuer\/[^/]+\/\d{4}\.spreadWithoutRental$/,
    // Nur eine Auskunft, die es in 0.29.0 nicht gab: in einem Jahr mit Anteil, in dem keine Wohnung einen Tag vermietet ist.
    when: (d, stock, c) => d.old === undefined && d.now === true
      && records(at(c.now, '.expenses.items')).some((x) => x.spread !== undefined || x.spreadFrom !== undefined)
      && listOf(stock, 'units').some((u) => u.propertyId === propertyOf(c))
      && listOf(stock, 'units').filter((u) => u.propertyId === propertyOf(c)).every((u) => usageSpans(u as unknown as Parameters<typeof usageSpans>[0], `${yearOf(c)}-01-01`, `${yearOf(c)}-12-31`).every((s) => s.usage !== 'vermietet')),
    sentence: 'Anlage V, Hinweis: Läuft verteilter Erhaltungsaufwand weiter, obwohl in dem Jahr keine Wohnung mehr vermietet ist, weist die Steuerseite jetzt darauf hin (#1521). Kein Betrag ändert sich.',
    example: () => branchCase('Verkauf mit verteiltem Erhaltungsaufwand', 5).stock,
    exampleOptions: () => branchCase('Verkauf mit verteiltem Erhaltungsaufwand', 5).options,
  },
  // ---------- Zwei Zählerwechsel am selben Tag ----------
  {
    id: 'zaehlerwechsel-selber-tag',
    issue: 1361,
    kernel: 'kern029',
    kinds: ['abrechnung', 'rohwerte', 'export', 'rechnung', 'probelauf', 'verbrauch', 'verbrauch-wohnung', 'co2-blatt', 'steuer', 'nachberechnung', 'abschluss-leser'],
    path: /^(abrechnung|rohwerte|export|rechnung|probelauf|verbrauch|verbrauch-wohnung|co2-blatt|steuer|nachberechnung|abschluss-leser)\/.+$/,
    // Nur an einem Bestand, in dem ein Zähler an einem Tag mehrfach gewechselt wurde und die gespeicherte Reihenfolge der
    // Wechsel einen Rücksprung ergibt, den genau eine andere behebt (der Fall, den 0.29.0 falsch las). Derselbe Bestand
    // richtig eingetragen und der Wiedereinbau des alten Geräts laufen eigens gegen 0.29.0 und brauchen keinen Eintrag
    // (kernelStocks.ts, `sameDayOrderedCase`, `sameDayBackCase`).
    // Gedeckt ist eine Abweichung nur, wenn der Kern von heute dort **dasselbe ausgibt wie an demselben Bestand mit den
    // Wechseln in der wirklichen Reihenfolge** (`reference`): jede Zahl, jede Kennung, jeder Hinweis.
    when: (_d, stock, c) => {
      if (c.reference === undefined || orderedOf(stock) === undefined || !swapsOutOfOrder(stock)) return false
      const key = typeof c.now === 'object' && c.now !== null ? c.now : null
      const cached = key === null ? undefined : sameAsReference.get(key)
      if (cached !== undefined && cached.reference === c.reference) return cached.same
      const same = c.at in c.reference && differencesOf(c.reference[c.at], c.now, { limit: 1 }).length === 0
      if (key !== null) sameAsReference.set(key, { reference: c.reference, same })
      return same
    },
    sentence: 'Verbrauch: Wurde ein Zähler an einem Tag zweimal gewechselt und der zweite Wechsel zuerst eingetragen, rechnete Version 0.29.0 einen negativen Verbrauch und ließ eine weitere Menge unverteilt. Jetzt gilt in diesem Fall die Reihenfolge, in der kein Stand zurückspringt; Verbrauch und Anteile in offenen Abrechnungen ändern sich entsprechend (#1361).',
    example: () => sameDaySwapCase(1).stock,
    exampleOptions: () => sameDaySwapCase(1).options,
  },
  // ---------- Krumm gespeicherte Tage und Monate ----------
  {
    id: 'krumme-daten',
    issue: 1363,
    kernel: 'kern029',
    kinds: ['abrechnung', 'rohwerte', 'export', 'rechnung', 'probelauf', 'verbrauch', 'verbrauch-wohnung', 'co2-blatt', 'mietkonto', 'auszug', 'steuer', 'offene-posten', 'nachberechnung', 'abschluss-leser'],
    path: /^(abrechnung|rohwerte|export|rechnung|probelauf|verbrauch|verbrauch-wohnung|co2-blatt|mietkonto|auszug|steuer|offene-posten|nachberechnung|abschluss-leser)\/.+$/,
    // Steht im Bestand ein Tag oder Monat in einer Schreibweise, die 0.29.0 nicht las (2025-7-1, 01.07.2025, ein 30.02.,
    // der Monat 2025-7, ein leerer Auszug), rechnete 0.29.0 falsch oder brach ab; was es dort ausgab, ist kein Maß.
    // Gedeckt ist eine Abweichung in einer Ausgabe deshalb nur, wenn der Kern von heute dort **dasselbe ausgibt wie am
    // von Hand richtig geschriebenen Bestand** (`reference`): jede Zahl und jede Kennung, nur die Hinweise auf die
    // krummen Werte kommen dazu. Der Eintrag steht am Ende der Liste; was ein anderer Eintrag erklärt, erklärt der.
    when: (_d, stock, c) => {
      if (c.reference === undefined || straightOf(stock) === undefined) return false
      // Gemerkt je Ausgabe von heute (derselbe Gegenstand wird für jede seiner Abweichungen gefragt).
      const key = typeof c.now === 'object' && c.now !== null ? c.now : null
      const cached = key === null ? undefined : sameAsReference.get(key)
      if (cached !== undefined && cached.reference === c.reference) return cached.same
      const same = c.at in c.reference && differencesOf(c.reference[c.at], c.now, { numbersOnly: true }).every((x) => /\.notices\{\+stock\.day-(read|dropped|ignored)[^}]*\}$/.test(x.path))
      if (key !== null) sameAsReference.set(key, { reference: c.reference, same })
      return same
    },
    sentence: 'In Ihrem Bestand steht ein Datum oder ein Monat in einer Schreibweise, die Version 0.29.0 nicht gelesen hat (etwa 2025-7 statt 2025-07, oder ein 30.02.). Damit rechnete 0.29.0 falsch oder gar nicht: Eine Vorauszahlung ab „2025-7“ zählte still nicht mit. Mietfuchs liest den Wert jetzt und nennt ihn in der Abrechnung; die Beträge sind dieselben, als stünde das Datum richtig geschrieben da (#1363, #1374). Bitte berichtigen Sie die genannten Stellen.',
    example: () => crookedCase(2).stock,
    exampleOptions: () => crookedCase(2).options,
  },
]
