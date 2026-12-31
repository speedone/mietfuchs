// Die eigene Heizkostenabrechnung in der Datenbank (Heizung PR 10, Entwurf 5.3, 8.5, 11.2 Schritt 7).
//
// **Einrichtung** (`setUpSelf`): Eine Anlage wird nur hier zur eigenen Heizkostenabrechnung, in einer
// Transaktion mit dem Anteil nach Verbrauch der Heizperiode, an der der Vermieter arbeitet, den
// Zählern, die fehlen, und der Umstellung der Heizpositionen offener Zeiträume (Abweichung 17). Fehlt
// für eine dieser Positionen die Angabe von Teil und Ziel, entsteht nichts, und die Antwort nennt sie
// (409, Review Focus 3).
//
// **Anteil nach Verbrauch** (§ 6 Abs. 4, R-A7): Vorgabe ist der Anteil der Vorperiode. Eine Änderung
// gilt nur für eine Heizperiode, die noch nicht begonnen hat; der erste Anteil darf jederzeit gesetzt
// werden („Mit welchem Anteil haben Sie bisher abgerechnet?“). 50 bis 70 % (§ 7 Abs. 1, § 8 Abs. 1),
// bei Öl und Gas mit gedämmten Leitungen 70 % für die Heizung (§ 7 Abs. 1 Satz 2); mehr als 70 % nur
// nur mit Vereinbarung (§ 10, Heizung PR 14: Häkchen `above70Agreed`), nie über 100 %.
//
// **Fehlende Zwischenablesung** (Abweichung 8): die Antwort je Wohnung und Grenze.
import { isCalendarDay } from '../../../shared/calendarDay.ts'
import { and, eq, ne } from 'drizzle-orm'
import { hkvConsumptionShare, hkvConsumptionShareForced } from '../../../shared/law/heizkostenv.ts'
import { germanDate, valueAt } from '../../../shared/law/register.ts'
import { dayAfter } from '../../../shared/time/day.ts'
import { HEATING_CATEGORY } from '../../../shared/heating.ts'
import { captureOf, lineRoot, plantUnitValues, servesUnit } from '../../../shared/heatingPeriod.ts'
import type {
  BillingPeriod, CostItem, CostKey, HotWater, SelfSpanRange, HeatingDistribution, HeatingEnergy, HeatingPart, HeatingPlant, InterimGap, InsulationRule, Meter,
} from '../../../shared/types.ts'
import { billingEnergy } from '../../../shared/heatDelivery.ts'
import { consumptionSharesOf, OIL_OR_GAS, POT_METER, selfActive, selfFromOf, targetProblem, type ShareRow } from '../heating.ts'
import type { Database, Executor } from './client.ts'
import { closedHeatingKeys, closedText, ensureHeatingPeriod, heatingPeriodClosed, heatingPeriodOf, plantContext, type PlantContext } from './heatingPeriodContext.ts'
import { readCostItems, readHeatingEstimates, readHeatingServiceValues } from './read.ts'
import { readHeatingPlants, readMeters, readReadings, readTenancies, readUnits } from './readable.ts'
import { guardHeatingPlant, pinSelfSpans, placeUnitValues, storedPlantRow, withUnitValues, writePlantUnits, writeSelfSpans } from './heating.ts'
import { CAPTURE_TEXT, estimateFits, hotWaterOf, lineServiceRows } from '../hca.ts'
import { andList } from '../../../shared/wording.ts'
import { has, HeatingError, insertEntityIn, oneOfOrUndefined, patchCostItemIn, raw } from './repository.ts'
import { costItems, heatingPeriods, heatingPlants, INSULATION_RULES, INTERIM_GAP_STATUS, interimReadingGaps, units } from './schema.ts'
import { beforeBeginText, earlierSpanText, lineRowsOf } from './selfLine.ts'
import { unitsAsBilled } from '../kernel/roomAreas.ts'
import { periodContaining, periodLabel } from '../../../shared/period.ts'

export const SELF_VIA_SETUP =
  'Die eigene Heizkostenabrechnung richten Sie in den Stammdaten unter „Heizung“ mit den Fragen der Einrichtung ein; dort entstehen Anteil, Zähler und die Umstellung der Positionen gemeinsam.'

export type SelfConvertItem = Pick<CostItem, 'id' | 'period' | 'description' | 'amountCents' | 'key'> & { heatingPart: HeatingPart | null }

// Ablehnung mit der Liste der Positionen, die umzustellen sind (409).
export class SelfItemsError extends Error {
  status = 409 as const
  items: SelfConvertItem[]
  constructor(message: string, items: SelfConvertItem[]) {
    super(message)
    this.items = items
  }
}

// #690, Durchsicht: Rückfrage vor einem Wechsel der Erfassung, nach dem Erfasstes nicht mehr zählt (409 mit
// `question: 'capture'`, bestätigt mit `confirmCapture`), nach dem Muster von `TaxYearQuestion`.
export class CaptureQuestion extends Error {
  status = 409 as const
}

// Heizpositionen der Anlage in offenen Zeiträumen, mit einem anderen Schlüssel als `keyNot` bzw. genau
// dem Schlüssel `keyIs`. Offen heißt: weder der Zeitraum des Objekts noch die Heizperiode ist
// abgeschlossen; abgeschlossene bleiben, wie sie sind. Mit `from` nur Heizperioden ab dieser
// (Durchsicht von #239, I1: die Einrichtung stellt nichts vor ihrem Beginn um).
export async function selfItemsOf(db: Database, plantId: string, keyNot: CostKey | null, keyIs: CostKey | null, from: string | null = null): Promise<SelfConvertItem[]> {
  const conds = [eq(costItems.heatingPlantId, plantId), eq(costItems.category, HEATING_CATEGORY)]
  if (keyNot !== null) conds.push(ne(costItems.key, keyNot))
  if (keyIs !== null) conds.push(eq(costItems.key, keyIs))
  const rows = await db.select({ id: costItems.id, period: costItems.period, description: costItems.description, amountCents: costItems.amountCents, key: costItems.key, heatingPart: costItems.heatingPart, propertyId: costItems.propertyId })
    .from(costItems).where(and(...conds)).orderBy(costItems.period, costItems.description)
  const ctx = await plantContext(db, plantId)
  const out: SelfConvertItem[] = []
  for (const r of rows) {
    const h = ctx ? heatingPeriodOf(ctx, String(r.period)) : null
    if (from !== null && h && h.key < from) continue
    if (ctx && h && (await heatingPeriodClosed(db, ctx, h))) continue
    out.push({ id: r.id, period: r.period, description: r.description, amountCents: r.amountCents, key: r.key, heatingPart: r.heatingPart ?? null })
  }
  return out
}

// Der Anteil einer Heizperiode für die Seite Heizkosten.
export function distributionOf(rows: readonly ShareRow[], energy: HeatingEnergy, h: Pick<BillingPeriod, 'key' | 'from'>, today: string): HeatingDistribution {
  const own = rows.find((r) => r.period === h.key)
  const shares = consumptionSharesOf(rows, h.key, energy, () => valueAt(hkvConsumptionShareForced, h.from))
  const earlier = rows.some((r) => r.period < h.key && r.heatConsumptionPct !== null)
  return {
    own: { heating: own?.heatConsumptionPct ?? null, water: own?.waterConsumptionPct ?? null, insulationRule: own?.insulationRule ?? null, above70Agreed: own?.above70Agreed === true },
    effective: shares ? { heating: shares.heating, water: shares.water, insulationRule: own?.insulationRule ?? null, above70Agreed: shares.above70Agreed } : null,
    inherited: shares !== null && !shares.own,
    begun: today !== '' && today >= h.from,
    first: shares === null || (!earlier && !shares.own),
    forcedPercent: shares?.forced ? shares.heating : null,
  }
}

// Die Kennungen der Linie einer Anlage (sie selbst eingeschlossen).
function lineIdsOf(plants: readonly { id: string; replacesPlantId: string | null }[], plantId: string): Set<string> {
  const plant = plants.find((p) => p.id === plantId)
  const root = plant ? lineRoot(plant, plants) : plantId
  return new Set([plantId, ...plants.filter((p) => lineRoot(p, plants) === root).map((p) => p.id)])
}

// Die späteste abgeschlossene Heizperiode der Anlage (ihr Schlüssel), oder null (Durchsicht von #239, W2).
async function lastClosedHeatingPeriod(db: Database, ctx: PlantContext): Promise<string | null> {
  return (await closedHeatingKeys(db, ctx)).sort().at(-1) ?? null
}

const pctOf = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

// Prüft einen neuen Anteil (Prozent) und gibt Heizung und Warmwasser zurück.
function checkShares(body: unknown, plant: HeatingPlant, hotWater: HotWater, h: BillingPeriod, rows: readonly ShareRow[], today: string): { heating: number; water: number | null; insulationRule: InsulationRule; toForced: boolean; above70Agreed: boolean } {
  const heating = pctOf(raw(body, 'heatConsumptionPct'))
  // § 8 Abs. 1: eigene Wahl beim Warmwasser (Abweichung 14); ohne zentrales Warmwasser gibt es keinen.
  const withWater = hotWater !== 'none'
  const water = withWater ? pctOf(raw(body, 'waterConsumptionPct')) : null
  if (withWater && water === null) {
    throw new HeatingError(400, 'Bitte geben Sie auch den Anteil nach Verbrauch beim Warmwasser an (§ 8 Abs. 1 HeizkostenV); er darf von dem der Heizung abweichen.')
  }
  const insulationRule = oneOfOrUndefined(INSULATION_RULES, raw(body, 'insulationRule')) ?? 'unknown'
  // § 10 HeizkostenV (Heizung PR 14): Höhere Sätze als 70 % aus einer Vereinbarung bleiben unberührt.
  const above70Agreed = raw(body, 'above70Agreed') === true
  const { min, max } = valueAt(hkvConsumptionShare, h.from)
  for (const v of withWater ? [heating, water] : [heating]) {
    if (v === null) throw new HeatingError(400, 'Bitte geben Sie an, welcher Anteil der Kosten nach Verbrauch verteilt wird.')
    // Durchsicht von #239, M9: höchstens zwei Nachkommastellen.
    if (Math.abs(Math.round(v * 100) - v * 100) > 1e-9) throw new HeatingError(400, 'Bitte geben Sie den Anteil mit höchstens zwei Nachkommastellen an.')
    if (v > 100) throw new HeatingError(400, 'Nach Verbrauch verteilt werden höchstens 100 % der Kosten.')
    if (v > max && !above70Agreed) throw new HeatingError(400, `Mehr als ${max} % nach Verbrauch gehen nur, wenn es mit den Mietern vereinbart ist (§ 10 HeizkostenV). Ist es vereinbart, setzen Sie das Häkchen „vereinbart“.`)
    if (v < min) throw new HeatingError(400, `Die Heizkostenverordnung verlangt mindestens ${min} % nach Verbrauch (§ 7 Abs. 1, § 8 Abs. 1).`)
  }
  if (heating === null) throw new HeatingError(400, 'Bitte geben Sie den Anteil an.')
  // Heizung PR 16: Bei Wärmelieferung gilt der Pflichtanteil nicht (§ 7 Abs. 3 HeizkostenV verweist nur auf Abs. 1
  // Satz 1 und 3 bis 5); `billingEnergy` ist dann Fernwärme.
  if (insulationRule === 'applies' && OIL_OR_GAS.includes(billingEnergy(plant))) {
    const forced = valueAt(hkvConsumptionShareForced, h.from)
    // Mehr als der Pflichtanteil nur mit Vereinbarung (§ 10 nennt § 7 Abs. 1 als Ganzes; Auslegung), nie weniger.
    if (heating < forced || (heating > forced && !above70Agreed)) {
      throw new HeatingError(400, `Bei Öl- oder Gasheizung, Wärmeschutz unter dem Niveau von 1994 und überwiegend gedämmten Leitungen sind von den Heizkosten ${forced} % nach Verbrauch zu verteilen (§ 7 Abs. 1 Satz 2 HeizkostenV); mehr nur, wenn es vereinbart ist (§ 10 HeizkostenV).`)
    }
  }
  // § 6 Abs. 4: nur für künftige Zeiträume; der erste Anteil darf jederzeit gesetzt werden.
  const before = consumptionSharesOf(rows, h.key, billingEnergy(plant), () => valueAt(hkvConsumptionShareForced, h.from))
  // Durchsicht von #239, C1: Den Pflichtwert nach § 7 Abs. 1 Satz 2 nachzutragen ist keine Wahl nach
  // § 6 Abs. 4 (der verweist nur auf § 7 Abs. 1 Satz 1) und geht deshalb auch in einer begonnenen
  // Heizperiode; das Warmwasser bleibt dabei, wie es ist.
  // Durchsicht von #241, Runde 2: Der Anteil beim Warmwasser ändert sich nur, wo es vorher und nachher einen
  // gibt. Bereitet die Anlage ab einer Heizperiode kein Warmwasser mehr (oder erstmals), ist das eine
  // Tatsache der Anlage und keine Wahl eines Maßstabs nach § 6 Abs. 4; der Anteil der Heizung bleibt geschützt.
  const waterChanged = before !== null && water !== null && before.water !== null && before.water !== water
  const toForced = insulationRule === 'applies' && OIL_OR_GAS.includes(billingEnergy(plant)) && !waterChanged
  if (before !== null && today >= h.from && (before.heating !== heating || waterChanged) && !toForced) {
    throw new HeatingError(400,
      `Die Heizperiode hat am ${germanDate(h.from)} begonnen. Den Anteil nach Verbrauch ändern Sie nur für künftige Abrechnungszeiträume, durch Erklärung gegenüber den Mietern und mit Wirkung zum Beginn eines Zeitraums (§ 6 Abs. 4 HeizkostenV). Tragen Sie ihn bei der nächsten Heizperiode ein.`)
  }
  return { heating, water, insulationRule, toForced, above70Agreed }
}

// Weicht ein Anteil von dem der Anlage vor dem Kesseltausch in derselben Heizperiode ab? Hatte jene kein
// Warmwasser, ist der Warmwasser-Anteil eine erste Wahl (§ 8 Abs. 1), wie bei `waterChanged` (Durchsicht von #407).
export const differsFromLine = (other: { heatConsumptionPct: number | null; waterConsumptionPct: number | null }, next: { heating: number; water: number | null }): boolean =>
  other.heatConsumptionPct !== next.heating || (other.waterConsumptionPct !== null && other.waterConsumptionPct !== next.water)

// Die Zeilen über die Linie der Anlage (Durchsicht von #239, I3).
async function shareRows(db: Executor, plantId: string): Promise<ShareRow[]> {
  return (await lineRowsOf(db, plantId)).merged
}

// `null`, wenn es die Anlage nicht gibt; die Route macht daraus ihre 404.
export async function saveDistribution(db: Database, plantId: string, period: string, body: unknown, today: string): Promise<HeatingDistribution | null> {
  const ctx = await plantContext(db, plantId)
  if (!ctx) return null
  if (ctx.plant.method !== 'self') throw new HeatingError(400, 'Den Anteil nach Verbrauch legen Sie nur bei einer eigenen Heizkostenabrechnung fest.')
  const h = heatingPeriodOf(ctx, period)
  if (await heatingPeriodClosed(db, ctx, h)) throw new HeatingError(409, closedText(h))
  const line = await lineRowsOf(db, plantId)
  const rows = line.merged
  // Der Beginn steht an der Anlage (Durchsicht von #239, W1/W2).
  // Durchsicht von #241, Runde 2: Seit PR 12 beginnt ein Wechsel der Erfassung oder der Warmwasserbereitung
  // einen neuen Zeitraum; eine offene Heizperiode eines früheren Zeitraums rechnet weiter selbst ab.
  const begin = selfFromOf(ctx.plant)
  if (begin !== null && h.key < begin && !selfActive(ctx.plant, String(h.key))) throw new HeatingError(400, beforeBeginText(begin))
  const next = checkShares(body, ctx.plant, hotWaterOf(ctx.plant, String(h.key)), h, rows, today)
  // In derselben Heizperiode gilt in der Linie ein Anteil (§ 6 Abs. 4; Durchsicht von #239, I3).
  const ids = lineIdsOf(line.plants, plantId)
  const other = line.all.find((r) => r.plantId !== plantId && ids.has(r.plantId) && r.period === h.key && r.heatConsumptionPct !== null)
  if (other && !next.toForced && differsFromLine(other, next)) {
    throw new HeatingError(400, `In derselben Heizperiode gilt der Anteil der Anlage vor dem Kesseltausch (${other.heatConsumptionPct} %${other.waterConsumptionPct !== null ? `, Warmwasser ${other.waterConsumptionPct} %` : ''}); ändern lässt er sich nur für künftige Abrechnungszeiträume (§ 6 Abs. 4 HeizkostenV).`)
  }
  await db.transaction(async (tx) => {
    const id = await ensureHeatingPeriod(tx, plantId, h.key)
    await tx.update(heatingPeriods).set({ heatConsumptionPct: next.heating, waterConsumptionPct: next.water, insulationRule: next.insulationRule, above70Agreed: next.above70Agreed }).where(eq(heatingPeriods.id, id))
  })
  return distributionOf(await shareRows(db, plantId), billingEnergy(ctx.plant), h, today)
}

type ItemAnswer = { id: string; heatingPart: HeatingPart; heatingTarget: CostItem['heatingTarget'] }
function readItemAnswers(value: unknown): ItemAnswer[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((x) => {
    const id = raw(x, 'id')
    const part = raw(x, 'heatingPart')
    const target = raw(x, 'heatingTarget')
    return typeof id === 'string' && (part === 'fuel' || part === 'operating' || part === 'metering') && (target === 'both' || target === 'heating' || target === 'water')
      ? [{ id, heatingPart: part, heatingTarget: target }]
      : []
  })
}

// `null`, wenn es die Anlage nicht gibt.
export async function setUpSelf(db: Database, plantId: string, body: unknown, today: string, newId: () => string): Promise<{ plant: HeatingPlant; created: Meter[]; converted: number; estimatesNotice: string | null; devicesMissing: boolean } | null> {
  const ctx = await plantContext(db, plantId)
  if (!ctx) return null
  const current = ctx.plant
  const periodText = raw(body, 'period')
  const h = heatingPeriodOf(ctx, typeof periodText === 'string' ? periodText : '')
  if (await heatingPeriodClosed(db, ctx, h)) throw new HeatingError(409, closedText(h))
  const capture = raw(body, 'capture')
  // #690: Nur die Erfassung ändern. Alles Übrige (Warmwasserbereitung, Maßstab, Anteil nach Verbrauch, Wärmeschutz,
  // Verfahren des Warmwasseranteils, Teil und Ziel der Positionen) bleibt, wie es gespeichert ist; die Zeile der
  // Heizperiode wird nicht angefasst. Nur wo die eigene Abrechnung in dieser Heizperiode schon gilt.
  const captureOnly = raw(body, 'captureOnly') === true
  if (captureOnly) {
    if (current.method !== 'self' || !selfActive(current, String(h.key))) {
      // Durchsicht S3: Beginnt die eigene Abrechnung erst später, gibt es sie schon; der Satz nennt ihren Beginn.
      const begin = current.method === 'self' ? selfFromOf(current) : null
      throw new HeatingError(400, begin !== null && String(h.key) < begin
        ? beforeBeginText(begin)
        : 'Die Erfassung allein ändern Sie nur bei einer eigenen Heizkostenabrechnung, die in dieser Heizperiode gilt. Richten Sie die eigene Heizkostenabrechnung zuerst ein.')
    }
    if (capture !== 'heatMeter' && capture !== 'hca' && capture !== 'serviceValues') {
      throw new HeatingError(400, 'Bitte wählen Sie, womit der Verbrauch erfasst wird: Wärmezähler, Heizkostenverteiler oder die Werte eines Ablesedienstes. Diese Erfassung kennt Mietfuchs nicht.')
    }
    // Durchsicht S2: Heizte in dieser Heizperiode noch die Anlage vor dem Kesseltausch, gälten nach dem Wechsel zwei
    // Erfassungen in einer Heizperiode. Das rechnet Mietfuchs nicht; der Wechsel geht ab der nächsten Heizperiode.
    const previous = current.replacesPlantId === null ? undefined : (await readHeatingPlants(db)).find((p) => p.id === current.replacesPlantId)
    if (previous?.endsOn && previous.endsOn >= h.from && captureOf(previous, String(h.key)) !== capture) {
      const next = periodContaining(ctx.plantRules, dayAfter(h.to))
      throw new HeatingError(400,
        `In der Heizperiode ${periodLabel(h)} heizte noch die Anlage vor dem Kesseltausch, bis zum ${germanDate(previous.endsOn)}, und ihr Verbrauch ist ${CAPTURE_TEXT[captureOf(previous, String(h.key))]} erfasst. ` +
        `Zwei Erfassungen in einer Heizperiode rechnet Mietfuchs nicht. Ändern Sie die Erfassung ab der Heizperiode ${periodLabel(next)}. Gespeichert wurde nichts.`)
    }
  }
  const base: HeatingPlant = captureOnly
    ? { ...current, hotWater: hotWaterOf(current, String(h.key)), capture: capture === 'heatMeter' || capture === 'hca' || capture === 'serviceValues' ? capture : null }
    : {
      ...current,
      method: 'self',
      hotWater: raw(body, 'hotWater') === 'separate' ? 'separate' : raw(body, 'hotWater') === 'none' ? 'none' : 'combined',
      capture: capture === 'heatMeter' || capture === 'hca' || capture === 'serviceValues' ? capture : null,
      areaBasisHeat: raw(body, 'areaBasisHeat') === 'heatedArea' ? 'heatedArea' : raw(body, 'areaBasisHeat') === 'volume' ? 'volume' : 'area',
    }
  // #322: Beheizte Fläche und umbauter Raum je Wohnung trägt der Vermieter in der Einrichtung ein (`unitValues`). Die Liste
  // der Wohnungen bleibt, wie sie eingerichtet ist (Durchsicht M1).
  const withValues = !captureOnly && has(body, 'unitValues')
  const after: HeatingPlant = withValues ? placeUnitValues(base, withUnitValues(plantUnitValues(current), raw(body, 'unitValues'))) : base
  await guardHeatingPlant(db, current, after)
  const rows = await shareRows(db, plantId)
  const shares = captureOnly ? null : checkShares(body, after, after.hotWater, h, rows, today)

  // Positionen offener Zeiträume mit anderem Schlüssel: jede braucht Teil und Ziel (Review Focus 3).
  // Nur ab der Heizperiode der Einrichtung (I1) und nur Positionen dieser Anlage (M1). Ein bestehender
  // Beginn bleibt (erneute Einrichtung); davor und vor oder auf einer abgeschlossenen Heizperiode beginnt
  // die eigene Abrechnung nicht (Durchsicht von #239, W2).
  const existingBegin = selfFromOf(current)
  // `existingBegin` ist der Beginn der laufenden Spanne, nicht der eigenen Abrechnung: Liegt die Heizperiode in einer
  // früheren Spanne, sagt die Ablehnung das (#690, Durchsicht), statt einen späteren Beginn zu behaupten.
  if (existingBegin !== null && h.key < existingBegin) {
    throw new HeatingError(400, selfActive(current, String(h.key)) ? earlierSpanText(String(h.key), existingBegin) : beforeBeginText(existingBegin))
  }
  const lastClosed = await lastClosedHeatingPeriod(db, ctx)
  if (lastClosed !== null && h.key <= lastClosed) {
    throw new HeatingError(400, `Die Heizperiode ${lastClosed.slice(0, 4)} dieser Anlage ist abgeschlossen. Die eigene Heizkostenabrechnung kann erst mit einer späteren Heizperiode beginnen; abgeschlossene Abrechnungen bleiben, wie sie zugestellt wurden. Öffnen Sie die Abrechnung wieder, wenn sie schon früher beginnen soll.`)
  }
  const from = existingBegin ?? h.key
  // Runde 3: Ein neuer Zeitraum schließt an einen früheren unmittelbar an (dann geht dieser weiter) oder
  // beginnt danach; die abgeschlossenen Heizperioden früherer Zeiträume rechnen weiter nach der Verordnung.
  // Heizung PR 12: Jeder Zeitraum trägt seine Erfassung. Eine andere Erfassung beginnt mit der Heizperiode der
  // Einrichtung einen neuen Zeitraum; Heizperioden davor rechnen weiter nach ihren Geräten, auch offene (der
  // Wechsel der Ausstattung zum Stichtag). Beginnt der laufende Zeitraum mit dieser Heizperiode, ist es eine
  // Berichtigung, und er bekommt die neue Erfassung.
  // Dasselbe gilt für die Warmwasserbereitung (Durchsicht von #241, I2).
  const newCapture = after.capture ?? 'heatMeter'
  const newHotWater = after.hotWater
  const sameSetting = (s: SelfSpanRange) => s.capture === newCapture && s.hotWater === newHotWater
  const pinned = pinSelfSpans(current)
  const past = pinned.filter((s) => s.until !== null)
  const openSpan = pinned.find((s) => s.until === null)
  let spans: SelfSpanRange[]
  if (existingBegin !== null && openSpan) {
    spans = sameSetting(openSpan)
      ? pinned
      : h.key === openSpan.from
        // Berichtigung. Stellt „Erfassung ändern“ die Einstellung der Spanne unmittelbar davor wieder her, geht diese weiter
        // (#690, Durchsicht: sonst stießen zwei Spannen mit derselben Einstellung aneinander). Die volle Einrichtung lässt
        // die Spannen wie bisher (db-hkv.test.ts, Durchsicht #241 Runde 2).
        ? captureOnly && past.some((s) => s.until === h.key && sameSetting(s))
          ? past.map((s) => (s.until === h.key ? { ...s, until: null } : s))
          : [...past, { ...openSpan, capture: newCapture, hotWater: newHotWater }]
        : [...past, { ...openSpan, until: h.key }, { from: h.key, until: null, capture: newCapture, hotWater: newHotWater }]
  } else {
    spans = past.some((s) => s.until === h.key && sameSetting(s))
      ? past.map((s) => (s.until === h.key ? { ...s, until: null } : s))
      : [...past, { from: h.key, until: null, capture: newCapture, hotWater: newHotWater }]
  }
  after.selfSpans = spans
  // #690: Nur die Erfassung zu ändern stellt keine Position um; Teil und Ziel bleiben, wie sie sind.
  const offen = captureOnly ? [] : await selfItemsOf(db, plantId, 'heatingSystem', null, from)
  const answers = readItemAnswers(raw(body, 'items')).filter((a) => offen.some((c) => c.id === a.id))
  const missing = offen.filter((c) => !answers.some((a) => a.id === c.id))
  if (missing.length > 0) {
    throw new SelfItemsError(
      `Für ${missing.length === 1 ? 'diese Heizposition' : `diese ${missing.length} Heizpositionen`} in offenen Zeiträumen braucht die eigene Abrechnung Teil und Ziel: ${missing.map((c) => `„${c.description}“`).join(', ')}.`,
      missing,
    )
  }
  for (const a of answers) {
    // Die Warmwasserbereitung der Heizperiode der Position (Durchsicht von #241, Runde 2).
    const period = offen.find((c) => c.id === a.id)?.period
    const problem = targetProblem(period !== undefined ? hotWaterOf(after, String(period)) : after.hotWater, a.heatingPart, a.heatingTarget ?? null)
    if (problem !== null) throw new HeatingError(400, `„${offen.find((c) => c.id === a.id)?.description ?? 'gelöschte Position'}“: ${problem}.`)
  }
  const currentItems = await readCostItems(db)

  // Zähler, die fehlen: je angeschlossener Wohnung Wärme, bei Warmwasser auch Warmwasser; an der Anlage
  // der Wärmezähler am Speicher und der Gesamtwärmezähler, wenn gewünscht.
  // Durchsicht S1 zu #322: Einheiten ohne Fläche (Garage) bekommen keine Zähler; die Abrechnung zählt sie ohne Zähler nicht mit.
  // Zimmer einer Wohnung (#573): Nutzer sind die Zimmer; die Wohnung hat in der Sicht der Rechnung keine Fläche und
  // bekommt keinen Zähler (an ihr hängen nur Kaltwasser, Strom und Sonstiges).
  // Ein bewohntes Zimmer mit 0 m² zählt in der Abrechnung mit (#1627) und braucht deshalb Geräte.
  const allUnits = unitsAsBilled((await readUnits(db)).filter((u) => u.propertyId === current.propertyId), await readTenancies(db), h).filter((u) => servesUnit(after, u) && (u.areaM2 || 0) > 0)
  const allMeters = await readMeters(db)
  const lineIds = lineIdsOf((await lineRowsOf(db, plantId)).plants, plantId)
  if (captureOnly && raw(body, 'confirmCapture') !== true) {
    const unused = await unusedAfterCapture(db, current, after, h, allMeters, lineIds)
    if (unused !== null) throw new CaptureQuestion(unused)
  }
  const pots = after.hotWater === 'none' ? (['heating'] as const) : (['heating', 'water'] as const)
  const plans: Record<string, unknown>[] = []
  for (const u of allUnits) {
    for (const pot of pots) {
      // Heizung PR 12 (Abweichung 8): Heizkostenverteiler legt der Vermieter je Heizkörper selbst an, beim
      // Ablesedienst gibt es keine Geräte; ein Wärmezähler daneben wäre eine gemischte Ausstattung (§ 5 Abs. 7).
      if (pot === 'heating' && newCapture !== 'heatMeter') continue
      const type = POT_METER[pot]
      if (allMeters.some((m) => m.unitId === u.id && m.type === type)) continue
      plans.push({ propertyId: current.propertyId, name: `${type === 'waerme' ? 'Wärme' : 'Warmwasser'} ${u.name}`, unitId: u.id, type, unit: type === 'waerme' ? 'kWh' : 'm³' })
    }
  }
  const plantMeter = (role: 'dhwHeat' | 'totalHeat', name: string) => {
    if (allMeters.some((m) => m.heatingPlantId !== null && m.heatingPlantId !== undefined && lineIds.has(m.heatingPlantId) && m.heatingRole === role)) return
    plans.push({ propertyId: current.propertyId, name, unitId: null, type: 'waerme', unit: 'kWh', heatingPlantId: plantId, heatingRole: role })
  }
  if (!captureOnly && raw(body, 'dhwHeatMeter') === true && after.hotWater === 'combined') plantMeter('dhwHeat', 'Wärmezähler Warmwasserspeicher')
  if (!captureOnly && raw(body, 'totalHeatMeter') === true) plantMeter('totalHeat', 'Gesamtwärmezähler')

  const createdIds: string[] = []
  await db.transaction(async (tx) => {
    await tx.update(heatingPlants).set(await storedPlantRow(tx, after)).where(eq(heatingPlants.id, plantId))
    if (withValues) await writePlantUnits(tx, after)
    await writeSelfSpans(tx, plantId, spans)
    for (const a of answers) {
      const item = currentItems.find((c) => c.id === a.id)
      if (!item) continue
      await patchCostItemIn(tx, item, {
        key: 'heatingSystem', heatingPart: a.heatingPart, heatingTarget: a.heatingTarget,
        directUnitId: null, meterType: null, customShares: null, participantUnitIds: null, externalBasis: null, tenancyAmounts: null, selfAmounts: null,
      })
    }
    if (shares !== null) {
      const id = await ensureHeatingPeriod(tx, plantId, h.key)
      await tx.update(heatingPeriods).set({
        heatConsumptionPct: shares.heating, waterConsumptionPct: shares.water, insulationRule: shares.insulationRule, above70Agreed: shares.above70Agreed,
        dhwMethod: after.hotWater === 'combined' ? 'heatMeter' : null,
      }).where(eq(heatingPeriods.id, id))
    }
    for (const p of plans) {
      const meterId = newId()
      await insertEntityIn(tx, 'meters', meterId, p)
      createdIds.push(meterId)
    }
  })
  const plant = (await readHeatingPlants(db)).find((p) => p.id === plantId)
  if (!plant) throw new Error('Die Heizanlage ist nach der Einrichtung nicht auffindbar.')
  const created = (await readMeters(db)).filter((m) => createdIds.includes(m.id))
  // Durchsicht S5: Bei „Erfassung ändern“ nannte die Rückfrage die Schätzungen schon; die Antwort wiederholt sie nicht.
  // K3: Ob Heizkostenverteiler noch anzulegen sind, sagt die Mitteilung danach nur, wenn einer Wohnung eins fehlt.
  const afterMeters = await readMeters(db)
  const devicesMissing = newCapture === 'hca' && allUnits.some((u) => !afterMeters.some((m) => m.unitId === u.id && m.type === 'hkv'))
  return { plant, created, converted: answers.length, estimatesNotice: captureOnly ? null : await staleEstimatesNotice(db, plant, lineIds, String(h.key)), devicesMissing }
}

// Durchsicht von #242, G-I1: Schätzungen nach § 9a ab dieser Heizperiode, die nach der Einrichtung nicht mehr zur
// Erfassung passen. Sie bleiben gespeichert, rechnen aber nicht (calc.ts, `heating.estimate-stale`); die Antwort
// nennt sie, damit der Vermieter sie neu einträgt, bevor er die Abrechnung verschickt.
async function staleEstimatesNotice(db: Executor, plant: HeatingPlant, lineIds: ReadonlySet<string>, fromKey: string): Promise<string | null> {
  const list = (await staleEstimatesOf(db, plant, lineIds, fromKey)).map((e) => e.label)
  if (list.length === 0) return null
  return `${list.length === 1 ? 'Eine Schätzung nach § 9a passt' : `${list.length} Schätzungen nach § 9a passen`} nicht mehr zur Erfassung der Heizperiode: ${andList(list)}. ` +
    'Mietfuchs rechnet sie nicht mehr, die Wohnung gilt als nicht erfasst. Tragen Sie die Schätzung auf der Seite Heizkosten unter „Schätzung (§ 9a)“ neu ein.'
}

// Die Schätzungen ab `fromKey`, die zur Erfassung von `plant` nicht passen, als Liste für einen Satz.
async function staleEstimatesOf(db: Executor, plant: HeatingPlant, lineIds: ReadonlySet<string>, fromKey: string): Promise<{ key: string; label: string }[]> {
  const all = (await readHeatingEstimates(db)).filter((e) => lineIds.has(e.plantId) && String(e.period) >= fromKey)
  if (all.length === 0) return []
  const service = await readHeatingServiceValues(db)
  const plants = await readHeatingPlants(db)
  const names = new Map((await readUnits(db)).map((u) => [u.id, u.name]))
  const stale = all.filter((e) => {
    const key = String(e.period)
    const capture = captureOf(plant, key)
    return !estimateFits(e, capture, capture === 'serviceValues' ? lineServiceRows(service, plants, plant.id, key) : [])
  })
  return stale.map((e) => ({
    key: `${e.plantId}:${e.period}:${e.unitId}:${e.part}`,
    label: `„${names.get(e.unitId) ?? 'gelöschte Wohnung'}“ (${e.part === 'heat' ? 'Heizung' : 'Warmwasser'}, eingetragen ${CAPTURE_TEXT[e.capture]} in ${e.valueUnit})`,
  }))
}

// #690, Durchsicht: Was nach dem Wechsel der Erfassung ab der Heizperiode `h` nicht mehr zählt. Die Erfassung gilt ab
// dem Beginn der Heizperiode, und alle späteren Heizperioden sind offen (abgeschlossene liegen davor, `lastClosed`).
// Nicht mehr gezählt werden die Ablesungen der Geräte der bisherigen Art ab diesem Beginn (Heizkostenverteiler bzw.
// Wärmezähler der Wohnungen; die Zähler an der Anlage hängen nicht an der Erfassung), die Werte eines Ablesedienstes,
// beim Wechsel zum Ablesedienst die Warmwasserzähler, die seine Werte mit Warmwasser ersetzen (K2, wie calc.ts), und
// Schätzungen nach § 9a, die erst durch den Wechsel nicht mehr passen (K1). Gezählt wird an jeder versorgten Einheit, die
// Fläche oder ein solches Gerät hat (K4, wie `served` in calc.ts). `null`, wenn nichts davon besteht.
async function unusedAfterCapture(db: Executor, current: HeatingPlant, after: HeatingPlant, h: BillingPeriod, meters: readonly Meter[], lineIds: ReadonlySet<string>): Promise<string | null> {
  const key = String(h.key)
  const before = captureOf(current, key)
  const next = captureOf(after, key)
  if (before === next) return null
  const rows = (await readHeatingServiceValues(db)).filter((v) => lineIds.has(v.plantId) && String(v.period) >= key)
  const unitMeters = meters.filter((m) => m.unitId !== null && m.unitId !== undefined && (m.heatingPlantId ?? null) === null)
  const units = unitsAsBilled((await readUnits(db)).filter((u) => u.propertyId === current.propertyId), await readTenancies(db), h)
    .filter((u) => servesUnit(after, u) && ((u.areaM2 || 0) > 0 || unitMeters.some((m) => m.unitId === u.id)))
  const served = new Set(units.map((u) => u.id))
  const readings = await readReadings(db)
  const readDevices = (type: Meter['type']): number => {
    const devices = new Set(unitMeters.filter((m) => m.type === type && served.has(m.unitId ?? '')).map((m) => m.id))
    return new Set(readings.filter((r) => devices.has(r.meterId) && r.date >= h.from).map((r) => r.meterId)).size
  }
  const parts: string[] = []
  const deviceParts: [Meter['type'], string, string][] = []
  if (before === 'hca') deviceParts.push(['hkv', 'Heizkostenverteiler', 'Heizkostenverteilern'])
  if (before === 'heatMeter') deviceParts.push(['waerme', 'Wärmezähler', 'Wärmezählern'])
  if (next === 'serviceValues' && hotWaterOf(after, key) !== 'none' && rows.some((v) => v.waterValue !== null)) deviceParts.push(['warmwasser', 'Warmwasserzähler', 'Warmwasserzählern'])
  for (const [type, one, many] of deviceParts) {
    const n = readDevices(type)
    if (n > 0) parts.push(`die Ablesungen von ${n} ${n === 1 ? one : many} ab dem ${germanDate(h.from)}`)
  }
  if (before === 'serviceValues') {
    const flats = new Set(rows.map((v) => v.unitId)).size
    if (flats > 0) parts.push(`die eingetragenen Werte des Ablesedienstes für ${flats} ${flats === 1 ? 'Wohnung' : 'Wohnungen'}`)
  }
  const staleBefore = new Set((await staleEstimatesOf(db, current, lineIds, key)).map((e) => e.key))
  const estimates = (await staleEstimatesOf(db, after, lineIds, key)).filter((e) => !staleBefore.has(e.key)).map((e) => e.label)
  if (estimates.length > 0) parts.push(`${estimates.length === 1 ? 'die Schätzung nach § 9a' : `${estimates.length} Schätzungen nach § 9a`} für ${andList(estimates)}`)
  if (parts.length === 0) return null
  return `Ab der Heizperiode ${periodLabel(h)} rechnet Mietfuchs dann ${CAPTURE_TEXT[next]}. Nicht mehr zählen ${andList(parts)}. ` +
    'Gelöscht wird nichts: Stellen Sie die Erfassung zurück, zählt es wieder. Frühere Heizperioden rechnen weiter mit ihrer Erfassung.' +
    (estimates.length > 0 ? ' Tragen Sie die Schätzung auf der Seite Heizkosten unter „Schätzung (§ 9a)“ neu ein.' : '')
}

// `null`, wenn es die Wohnung nicht gibt.
export async function saveInterimGap(db: Database, unitId: string, date: string, body: unknown): Promise<InterimGap | null> {
  if (!isCalendarDay(date)) throw new HeatingError(400, 'Das Datum der Grenze ist kein Datum.')
  const status = oneOfOrUndefined(INTERIM_GAP_STATUS, raw(body, 'status'))
  if (status === undefined) throw new HeatingError(400, 'Bitte wählen Sie, ob die Zwischenablesung nicht möglich war oder nicht durchgeführt wurde.')
  const [unit] = await db.select({ id: units.id }).from(units).where(eq(units.id, unitId))
  if (!unit) return null
  const reasonRaw = raw(body, 'reason')
  const reason = typeof reasonRaw === 'string' ? reasonRaw.trim() : ''
  // Durchsicht von #239, I3: „nicht möglich“ nur mit Grund; er steht in der Abrechnung.
  if (status === 'impossible' && reason === '') throw new HeatingError(400, 'Bitte nennen Sie den Grund für die Teilung nach § 9b Abs. 3 HeizkostenV, also warum die Zwischenablesung nicht möglich war; er steht in der Abrechnung.')
  await db.transaction(async (tx) => {
    await tx.delete(interimReadingGaps).where(and(eq(interimReadingGaps.unitId, unitId), eq(interimReadingGaps.date, date)))
    await tx.insert(interimReadingGaps).values({ unitId, date, status, reason })
  })
  return { unitId, date, status, reason }
}

export async function removeInterimGap(db: Database, unitId: string, date: string): Promise<boolean> {
  const before = await db.select({ unitId: interimReadingGaps.unitId }).from(interimReadingGaps).where(and(eq(interimReadingGaps.unitId, unitId), eq(interimReadingGaps.date, date)))
  if (before.length === 0) return false
  await db.delete(interimReadingGaps).where(and(eq(interimReadingGaps.unitId, unitId), eq(interimReadingGaps.date, date)))
  return true
}
