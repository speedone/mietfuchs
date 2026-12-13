// Betriebsstrom und Abzug gemeinsam anlegen (Heizung PR 15, #212): die Schätzhilfe der Seite Heizkosten.
// Beide Positionen entstehen in **einer** Transaktion über denselben Weg wie jede andere Position
// (`insertCostItemIn`), damit kein Abzug ohne Betriebsstrom stehenbleibt und dieselben Prüfungen gelten.
//
// Der Betriebsstrom geht wie der Brennstoff (bei eigener Abrechnung nach der Heizkostenverordnung, Ziel
// `both`), der Abzug wie der Allgemeinstrom. Beim Messdienst gibt es nur den Abzug, denn der Messdienst
// verteilt den Betriebsstrom in seinen Beträgen.
//
// Die Grundlage der Schätzung (P-W1) steht an beiden Positionen: Bestreitet ein Mieter den Betrag, muss
// der Vermieter sie darlegen (BGH, Versäumnisurteil vom 20.02.2008, VIII ZR 27/07, Leitsatz c).
import { HEATING_CATEGORY } from '../../../shared/heating.ts'
import { basisOf, euro, GENERAL_POWER_CATEGORY, operatingPowerRefusal, operatingPowerShare, ownEstimateShare, touchesHeatingPeriod } from '../../../shared/operatingPower.ts'
import type { BillingPeriod, CostItem, HeatingPlant, OperatingPowerDevice, OperatingPowerEstimate, OperatingPowerEstimateView, OperatingPowerMethod, PeriodRules } from '../../../shared/types.ts'
import { parsePeriodKey, periodContaining, periodLabel, periodOfKey, periodsBetween, spansTwoYears } from '../../../shared/period.ts'
import { and, asc, eq, inArray } from 'drizzle-orm'
import { storedOutflowYear } from '../outflow.ts'
import type { Database, Executor } from './client.ts'
import { operatingPowerDevices, operatingPowerEstimates } from './schema.ts'
import { billingEnergy } from '../../../shared/heatDelivery.ts'
import { heatingPeriodClosed, heatingPeriodOf, plantContext } from './heatingPeriodContext.ts'
import { heatingPeriodsEndingIn, hotWaterOf, selfActive } from '../../../shared/heatingPeriod.ts'
import { readCostItems } from './read.ts'
import { scaleInputVat } from '../serviceSplit.ts'
import { has, HeatingError, insertCostItemIn, itemPeriodClosed, patchCostItemIn, raw } from './repository.ts'

export type { OperatingPowerMethod }

// Nachprüfung von #252, G2-H1: die Rückfrage wegen vorhandener Buchung, eigens erkennbar, damit die Oberfläche
// nur hier „Trotzdem anlegen“ anbietet und jede andere 409 als Meldung zeigt. #891: `replaceable` ist der Abzug einer
// einzigen, eindeutigen Buchung von Anlage und Heizperiode, die sich stattdessen ändern ließe (etwa eine von vor #891,
// zu der keine Schätzung gespeichert ist); `null`, wenn es keine solche gibt.
export class OperatingPowerQuestion extends HeatingError {
  readonly replaceable: string | null
  constructor(message: string, replaceable: string | null = null) {
    super(409, message)
    this.replaceable = replaceable
  }
}
// `replaced`: Die Buchung hat vorhandene Positionen geändert (#891), statt neue anzulegen.
export type OperatingPowerBooking = { method: OperatingPowerMethod; share: { cents: number; steps: string[] }; heatingItem: CostItem | null; deduction: CostItem; replaced: boolean }

// #891: Die Positionen, die die Karte für Anlage und Heizperiode gebucht hat, zu einem Abzug: beim Messdienst der Abzug
// allein (ohne Verweis, im Zeitraum einer Stromrechnung, die die Heizperiode berührt), sonst der Abzug und der
// Betriebsstrom der Anlage in dieser Heizperiode, auf den er zeigt. `null`, wenn der Abzug keine solche Buchung ist.
// Ein Teil einer aufgeteilten Rechnung (`sourceId`) zählt nicht: Ihn allein zu ändern, brächte die Teile auseinander.
// Durchsicht M1: Beim Messdienst nennt der Abzug weder Anlage noch Heizperiode; eine Stromrechnung kann zwei Anlagen
// (Vorder- und Hinterhaus) oder zwei Heizperioden (Mai bis April) dienen. Er gehört deshalb nur dann zu dieser Buchung,
// wenn die gespeicherte Schätzung genau dieser Anlage und Heizperiode auf ihn zeigt (`stored`); einen Messdienst-Abzug
// ohne Schätzung ändert die Karte nie, sonst überschriebe sie womöglich den einer anderen Anlage.
type Booked = { deduction: CostItem; heating: CostItem | null }
function bookedBy(items: readonly CostItem[], plant: Pick<HeatingPlant, 'id' | 'propertyId' | 'method'>, h: BillingPeriod, objectRules: PeriodRules, deductionId: string, stored: string | null): Booked | null {
  const d = items.find((c) => c.id === deductionId)
  if (!d || d.operatingPower !== 'deduction' || d.propertyId !== plant.propertyId || d.sourceId !== undefined) return null
  if (plant.method === 'service') {
    if (d.operatingPowerItemId !== undefined || d.id !== stored) return null
    const p = periodOfKey(objectRules, d.period)
    return p && touchesHeatingPeriod(p, h) ? { deduction: d, heating: null } : null
  }
  const i = items.find((c) => c.id === d.operatingPowerItemId)
  if (!i || i.operatingPower !== 'included' || i.heatingPlantId !== plant.id || i.period !== h.key || i.sourceId !== undefined) return null
  return { deduction: d, heating: i }
}

// #891: die gespeicherten Schätzungen einer Anlage je Heizperiode, mit ihren Geräten in der Reihenfolge der Karte.
type StoredEstimate = { id: string; period: string; estimate: OperatingPowerEstimate }
async function readEstimates(db: Executor, plantId: string): Promise<StoredEstimate[]> {
  const rows = await db.select().from(operatingPowerEstimates).where(eq(operatingPowerEstimates.plantId, plantId))
  const devices = rows.length === 0 ? [] : await db.select().from(operatingPowerDevices)
    .where(inArray(operatingPowerDevices.estimateId, rows.map((r) => r.id)))
    .orderBy(asc(operatingPowerDevices.position))
  return rows.map((r) => ({
    id: r.id,
    period: r.period,
    estimate: {
      method: r.method, generalItemId: r.generalItemId, billKwh: r.billKwh, heatingDays: r.heatingDays, measuredKwh: r.measuredKwh,
      ownCents: r.ownCents, basis: r.basis, deductionId: r.deductionId,
      devices: devices.filter((d) => d.estimateId === r.id).map((d) => ({ label: d.label, watts: d.watts, hoursPerDay: d.hoursPerDay, days: d.days })),
    },
  }))
}

// #891: Was die Karte „Betriebsstrom“ einer Heizperiode zum Vorbelegen bekommt. Der gebuchte Abzug nur, solange er noch
// die Buchung dieser Anlage und Heizperiode ist (sonst böte die Karte ein Ändern an, das der Server ablehnt). Die
// Geräte sind die dieser Heizperiode, sonst die der zuletzt nach Geräten geschätzten: Die Heizung ändert sich selten,
// neu kommen nur die Heiztage.
// Durchsicht S2: `locked` ist der Satz, mit dem das Ändern abgelehnt würde, weil eine Position der Buchung in einer
// abgeschlossenen Abrechnung steht (dieselbe Prüfung wie beim Buchen, `closedPartText`); die Karte sperrt dann vorher.
export async function operatingPowerViewsOf(db: Executor, plant: Pick<HeatingPlant, 'id' | 'propertyId' | 'method'>, objectRules: PeriodRules, items: readonly CostItem[]): Promise<(h: BillingPeriod) => Promise<OperatingPowerEstimateView>> {
  const stored = await readEstimates(db, plant.id)
  const latest = stored.filter((s) => s.estimate.devices.length > 0).sort((a, b) => (a.period < b.period ? 1 : a.period > b.period ? -1 : 0))[0]
  return async (h) => {
    const own = stored.find((s) => s.period === h.key)?.estimate ?? null
    const booked = own?.deductionId != null ? bookedBy(items, plant, h, objectRules, own.deductionId, own.deductionId) : null
    const estimate = own ? { ...own, deductionId: booked ? own.deductionId : null } : null
    const locked = booked ? await closedPartText(db, booked) : null
    return { estimate, devices: own && own.devices.length > 0 ? own.devices : (latest?.estimate.devices ?? []), ...(locked !== null ? { locked } : {}) }
  }
}

// Der Satz, wenn eine Position der Buchung in einer abgeschlossenen Abrechnung steht; `null` sonst.
async function closedPartText(db: Executor, booked: Booked): Promise<string | null> {
  for (const c of [booked.deduction, booked.heating]) {
    if (c && await itemPeriodClosed(db, c)) {
      return `„${c.description}“ steht in einer abgeschlossenen Abrechnung und wird dort nicht geändert. Öffnen Sie diese Abrechnung wieder, bevor Sie den Betriebsstrom neu buchen.`
    }
  }
  return null
}

// #891: Die Schätzung von Anlage und Heizperiode schreiben, in der Transaktion der Buchung. Eine vorhandene Zeile
// wird geändert (ihre Kennung bleibt), die Geräte werden ganz ersetzt.
async function saveEstimate(tx: Executor, plantId: string, period: string, estimate: OperatingPowerEstimate, newId: () => string): Promise<void> {
  const values = {
    method: estimate.method, generalItemId: estimate.generalItemId, deductionId: estimate.deductionId, billKwh: estimate.billKwh,
    heatingDays: estimate.heatingDays, measuredKwh: estimate.measuredKwh, ownCents: estimate.ownCents, basis: estimate.basis,
  }
  const [current] = await tx.select({ id: operatingPowerEstimates.id }).from(operatingPowerEstimates)
    .where(and(eq(operatingPowerEstimates.plantId, plantId), eq(operatingPowerEstimates.period, period)))
  const id = current?.id ?? newId()
  if (current) {
    await tx.update(operatingPowerEstimates).set(values).where(eq(operatingPowerEstimates.id, id))
    await tx.delete(operatingPowerDevices).where(eq(operatingPowerDevices.estimateId, id))
  } else {
    await tx.insert(operatingPowerEstimates).values({ id, plantId, period, ...values })
  }
  if (estimate.devices.length > 0) {
    await tx.insert(operatingPowerDevices).values(estimate.devices.map((d, position) => ({ estimateId: id, position, label: d.label, watts: d.watts, hoursPerDay: d.hoursPerDay, days: d.days ?? null })))
  }
}

// Integrationsdurchsicht S1 (#891): Ändert sich die Heizperiode einer Anlage (eigene Heizperiode oder, ohne eigene, der
// Abrechnungszeitraum des Objekts), wandert die gespeicherte Schätzung mit ihrer Buchung. Aufgerufen in der Transaktion des
// Wechsels, nachdem die Positionen geschrieben sind. Eine Heizperiode, die gleich bleibt oder nur wächst, behält ihre
// Positionen und damit auch ihre Schätzung. Sonst:
// - mit Betriebsstrom (eigene Abrechnung, ohne Abrechnung): dorthin, wo dessen Position jetzt steht;
// - beim Messdienst (nur der Abzug): in die Heizperiode, die im bisherigen Zeitraum endet, wie die Heizpositionen
//   (heatingPeriodChange.ts), aber nur unter denen, die der Zeitraum des Abzugs berührt (`bookedBy`); sonst unter diesen
//   die mit den meisten gemeinsamen Tagen;
// - ohne Buchung dieselbe Regel ohne Abzug.
// Fallen zwei Schätzungen in eine Heizperiode (je Anlage und Heizperiode gibt es eine), bleibt die jüngere, wie beim
// Vorbelegen der Geräte (`latest`). Die ältere ist nur eine Vorlage, keine Rechnung liest sie; ihre Positionen bleiben.
// Sperren hülfe nicht: Eine Schätzung lässt sich auf der Seite Heizkosten nicht entfernen.
export type EstimateRekey = { plant: Pick<HeatingPlant, 'id' | 'method'>; before: PeriodRules; next: PeriodRules }
export async function rekeyOperatingPowerEstimates(tx: Executor, plants: readonly EstimateRekey[], objectNext: PeriodRules): Promise<void> {
  if (plants.length === 0) return
  const rows = await tx.select({ id: operatingPowerEstimates.id, plantId: operatingPowerEstimates.plantId, period: operatingPowerEstimates.period, deductionId: operatingPowerEstimates.deductionId })
    .from(operatingPowerEstimates).where(inArray(operatingPowerEstimates.plantId, plants.map((p) => p.plant.id)))
  if (rows.length === 0) return
  const items = await readCostItems(tx)
  const days = (a: Pick<BillingPeriod, 'from' | 'to'>, b: Pick<BillingPeriod, 'from' | 'to'>): number => {
    const from = a.from > b.from ? a.from : b.from
    const to = a.to < b.to ? a.to : b.to
    return from > to ? 0 : Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`) + 1
  }
  for (const { plant, before, next } of plants) {
    const targetOf = (r: (typeof rows)[number]): string => {
      const key = parsePeriodKey(r.period)
      if (key === null) return r.period
      const old = periodOfKey(before, key)
      const now = periodOfKey(next, key)
      if (old === null || (now !== null && now.from <= old.from && now.to >= old.to)) return r.period
      const d = r.deductionId === null ? undefined : items.find((c) => c.id === r.deductionId)
      if (plant.method !== 'service') {
        const heating = d?.operatingPowerItemId === undefined ? undefined : items.find((c) => c.id === d.operatingPowerItemId)
        if (heating && heating.heatingPlantId === plant.id && periodOfKey(next, heating.period) !== null) return heating.period
      }
      const touched = d === undefined ? null : periodOfKey(objectNext, d.period)
      const all = periodsBetween(next, old.from, old.to)
      const fitting = all.filter((h) => touched === null || touchesHeatingPeriod(touched, h))
      const options = fitting.length > 0 ? fitting : all
      const ending = heatingPeriodsEndingIn(next, periodContaining(objectNext, old.to)).filter((h) => options.some((o) => o.key === h.key))
      const only = ending.length === 1 ? ending[0] : undefined
      if (only) return only.key
      let best = options[0] ?? now
      for (const o of options) if (best && days(o, old) > days(best, old)) best = o
      return best?.key ?? r.period
    }
    const own = rows.filter((r) => r.plantId === plant.id).map((r) => ({ ...r, to: targetOf(r) }))
    const moving = own.filter((r) => r.to !== r.period)
    if (moving.length === 0) continue
    // Je neuer Heizperiode die jüngere (nach dem bisherigen Schlüssel); die übrigen entfallen samt Geräten.
    const keep = new Map<string, (typeof own)[number]>()
    for (const r of own) {
      const k = keep.get(r.to)
      if (!k || r.period > k.period) keep.set(r.to, r)
    }
    const dropped = own.filter((r) => keep.get(r.to)?.id !== r.id).map((r) => r.id)
    if (dropped.length > 0) await tx.delete(operatingPowerEstimates).where(inArray(operatingPowerEstimates.id, dropped))
    // Erst auf einen freien Platzhalter, dann ans Ziel: Zwei Schätzungen können die Schlüssel tauschen (eindeutig je Anlage).
    const winners = moving.filter((r) => !dropped.includes(r.id))
    for (const [i, r] of winners.entries()) await tx.update(operatingPowerEstimates).set({ period: `${String(i + 1).padStart(4, '0')}-01` }).where(eq(operatingPowerEstimates.id, r.id))
    for (const r of winners) await tx.update(operatingPowerEstimates).set({ period: r.to }).where(eq(operatingPowerEstimates.id, r.id))
  }
}

const numberOrNull = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const textOf = (v: unknown): string => (typeof v === 'string' ? v : '')

function devicesOf(value: unknown): OperatingPowerDevice[] | null {
  if (!Array.isArray(value)) return null
  return value.map((d, i) => ({
    label: textOf(raw(d, 'label')).trim() || `Gerät ${i + 1}`,
    watts: numberOrNull(raw(d, 'watts')) ?? 0,
    hoursPerDay: numberOrNull(raw(d, 'hoursPerDay')) ?? 0,
    // P-K8: eigene Tage des Geräts, sonst die Heiztage.
    days: numberOrNull(raw(d, 'days')),
  }))
}

const HOW: Record<OperatingPowerMethod, string> = { estimate: 'geschätzt', measured: 'gemessen', own: 'selbst geschätzt' }

// P-W4, R2-K2: Bei einer Gemeinschaftsabrechnung muss die Gemeinschaft den Betriebsstrom mit den
// Heizkosten verteilen, tut es aber nicht immer (V ZR 166/15 war genau dieser Fall). Mietfuchs hat keinen
// Weg, dort abzuziehen; der Satz verspricht deshalb keinen.
const COMMUNITY_DUTY = 'Den Betriebsstrom mit den Heizkosten zu verteilen, dazu ist die Gemeinschaft verpflichtet (BGH, Urteil vom 03.06.2016, V ZR 166/15). ' +
  'Prüfen Sie in der Hausgeldabrechnung, ob der Betriebsstrom bei den Heizkosten steht; steht er im Allgemeinstrom, wenden Sie sich an die Verwaltung. ' +
  'Für Ihre Abrechnung an die Mieter gilt dasselbe (§ 7 Abs. 2 HeizkostenV).'

// Die Verteilung, die der Abzug vom Allgemeinstrom übernimmt und der Betriebsstrom von der
// Brennstoffposition. Einzelbeträge und Gemeinschaftsabrechnung lassen sich nicht übertragen; beide
// Fälle lehnt die Hilfe vorher mit eigenem Satz ab.
const distributionOf = (c: CostItem) => ({
  key: c.key,
  ...(c.meterType ? { meterType: c.meterType } : {}),
  ...(c.directUnitId ? { directUnitId: c.directUnitId } : {}),
  ...(c.customShares ? { customShares: c.customShares } : {}),
  ...(c.participantUnitIds ? { participantUnitIds: c.participantUnitIds } : {}),
  // Bezugszähler und Rest (#98, Abschlussdurchsicht I1): ohne sie rechnete der Abzug nach den Wohnungszählern.
  ...(c.meterRest ? { meterRest: c.meterRest } : {}),
})

export async function bookOperatingPower(db: Database, plantId: string, body: unknown, newId: () => string): Promise<OperatingPowerBooking | null> {
  const ctx = await plantContext(db, plantId)
  if (!ctx) return null
  const plant = ctx.plant
  // P-W5, R2-W1, R-W2: Bei Wärmepumpe und Stromheizung gehört der Strom zur Wärmeerzeugung zu den Heizkosten,
  // aber nicht als Betriebsstrom (§ 7 Abs. 2 HeizkostenV); keine Schätzhilfe.
  // Pumpen und Regelung lassen sich im Kostenformular kennzeichnen und verknüpfen (repository.ts).
  // Heizung PR 16 (Prüfung C-M3): Bei Contracting bezahlt in der Regel der Lieferant den Strom zur Wärmeerzeugung; Pumpen und
  // Regelung der Hausanlage über den Stromzähler des Hauses gehören zu den Kosten der Hausanlage.
  const refusal = operatingPowerRefusal(billingEnergy(plant))
  if (refusal) throw new HeatingError(400, refusal)
  // heatingPeriodOf wirft selbst HeatingError(400), wenn es die Heizperiode nicht gibt.
  const h = heatingPeriodOf(ctx, textOf(raw(body, 'period')))
  if (await heatingPeriodClosed(db, ctx, h)) {
    throw new HeatingError(409, 'Die Abrechnung dieser Heizperiode ist abgeschlossen. Öffnen Sie sie wieder, bevor Sie den Betriebsstrom erfassen.')
  }
  const items = await readCostItems(db)
  // #891: Mit `replace` ändert die Buchung die Positionen, die sie früher angelegt hat (der Abzug nennt sie), statt
  // zweite anzulegen. Nur eine Buchung derselben Anlage und Heizperiode, und nicht in einer abgeschlossenen Abrechnung.
  const replaceId = textOf(raw(body, 'replace'))
  // Durchsicht M1: der Abzug, auf den die gespeicherte Schätzung dieser Anlage und Heizperiode zeigt.
  const stored = (await readEstimates(db, plant.id)).find((s) => s.period === h.key)?.estimate.deductionId ?? null
  const target = replaceId === '' ? null : bookedBy(items, plant, h, ctx.objectRules, replaceId, stored)
  if (replaceId !== '' && !target) {
    throw new HeatingError(400, 'Die Buchung, die Sie ändern wollen, gehört nicht (mehr) zum Betriebsstrom dieser Anlage und Heizperiode. Bitte laden Sie die Seite neu.')
  }
  const closedText = target ? await closedPartText(db, target) : null
  // Durchsicht S2: vor den Prüfungen der Stromrechnung, damit die Ablehnung den Satz der gesperrten Karte trägt.
  if (closedText !== null) throw new HeatingError(409, closedText)
  const generalId = textOf(raw(body, 'generalItemId'))
  const general = items.find((c) => c.id === generalId && c.propertyId === plant.propertyId)
  if (!general || general.category !== GENERAL_POWER_CATEGORY || !(general.amountCents > 0) || general.operatingPower !== undefined) {
    throw new HeatingError(400, `Bitte wählen Sie die Stromrechnung des Hauses: eine Position der Kostenart „${GENERAL_POWER_CATEGORY}“ mit positivem Betrag.`)
  }
  // P-W3: Steht der Allgemeinstrom in einer abgeschlossenen Abrechnung, erreichte ein Abzug dort die
  // Mieter nicht mehr, und sie zahlten den Betriebsstrom zweimal (V ZR 166/15 Rn. 13).
  if (await itemPeriodClosed(db, general)) {
    throw new HeatingError(409, `Der Allgemeinstrom „${general.description}“ steht in einer abgeschlossenen Abrechnung; ein Abzug dort käme bei den Mietern nicht mehr an. Öffnen Sie diese Abrechnung wieder, bevor Sie den Betriebsstrom erfassen, oder wählen Sie die Stromrechnung eines offenen Zeitraums.`)
  }
  // Durchsicht von #252, G-K1 und N1: Der Betriebsstrom einer Heizperiode steckt nur in einer
  // Stromrechnung, deren Zeitraum sich mit ihr überschneidet; ein Abzug aus einer anderen käme bei den
  // Mietern eines anderen Zeitraums an.
  const generalPeriod = periodOfKey(ctx.objectRules, general.period)
  if (!generalPeriod || !touchesHeatingPeriod(generalPeriod, h)) {
    throw new HeatingError(400, `Die Stromrechnung „${general.description}“${generalPeriod ? ` (${periodLabel(generalPeriod)})` : ''} liegt nicht in der Heizperiode ${periodLabel(h)}; den Betriebsstrom dieser Heizperiode enthält sie nicht. Wählen Sie die Stromrechnung, deren Zeitraum sich mit der Heizperiode überschneidet.`)
  }
  // G-K1, G-K2, #267: Betriebsstrom und Abzug sind eine Umbuchung aus der Stromrechnung. Der Abzug steht in der
  // Steuer immer im Jahr der Stromrechnung, abgeleitet und ohne eigenes Jahr (outflow.ts). Der Betriebsstrom bekommt es
  // ebenfalls, wo seine Heizperiode zwei Kalenderjahre berührt und ein Jahr deshalb anzugeben ist; sonst hat er das
  // Jahr seiner Heizperiode (repository.ts). Steht er dann in einem anderen Jahr als die Rechnung, heben er und sein
  // Beitrag zum Ausgleich (#268) sich dort auf.
  const taxYear = storedOutflowYear(general, items)
  if (general.key === 'amounts') {
    throw new HeatingError(400, 'Der Allgemeinstrom ist nach Einzelbeträgen verteilt; einen Abzug in derselben Verteilung gibt es nicht. Ziehen Sie den Betriebsstrom bitte in den Beträgen selbst ab.')
  }
  if (general.key === 'external') {
    throw new HeatingError(400, `Der Allgemeinstrom ist laut Gemeinschaftsabrechnung verteilt; einen Abzug in derselben Verteilung gibt es nicht. ${COMMUNITY_DUTY}`)
  }
  // Drei Wege: selbst geschätzt (P-W2), gemessen, nach Leistung und Tagen.
  const ownCents = numberOrNull(raw(body, 'ownCents'))
  const measuredKwh = numberOrNull(raw(body, 'measuredKwh'))
  const method: OperatingPowerMethod = ownCents !== null || has(body, 'basis') ? 'own' : measuredKwh !== null || has(body, 'measuredKwh') ? 'measured' : 'estimate'
  const share = method === 'own'
    ? ownEstimateShare({ cents: ownCents, basis: textOf(raw(body, 'basis')), billCents: general.amountCents })
    : operatingPowerShare({
      devices: method === 'estimate' ? devicesOf(raw(body, 'devices')) : null,
      heatingDays: method === 'estimate' ? numberOrNull(raw(body, 'heatingDays')) : null,
      measuredKwh: method === 'measured' ? (measuredKwh ?? 0) : null,
      billKwh: numberOrNull(raw(body, 'billKwh')) ?? 0,
      billCents: general.amountCents,
    })
  if ('error' in share) throw new HeatingError(400, share.error)
  const replaced = new Set(target ? [target.deduction.id, ...(target.heating ? [target.heating.id] : [])] : [])
  // Durchsicht von #252, G-W1: Aus einer Stromrechnung lässt sich nicht mehr abziehen, als sie beträgt;
  // sonst wäre der Allgemeinstrom netto negativ und der Betriebsstrom doppelt verteilt. Ein Abzug, den diese Buchung
  // ändert, zählt nicht mit (#891).
  const fromGeneral = items.filter((c) => c.operatingPowerGeneralId === general.id && !replaced.has(c.id))
  const deducted = -fromGeneral.reduce((a, c) => a + c.amountCents, 0)
  if (deducted + share.cents > general.amountCents) {
    throw new HeatingError(400, `Aus der Stromrechnung „${general.description}“ (${euro(general.amountCents)}) sind schon ${euro(deducted)} abgezogen (${fromGeneral.map((c) => `„${c.description}“`).join(', ')}); mit ${euro(share.cents)} wären es ${euro(deducted + share.cents)}, mehr als die Rechnung. Prüfen Sie die vorhandenen Abzüge.`)
  }
  // Ein zweiter Betriebsstrom derselben Anlage und Heizperiode oder ein zweiter Abzug aus derselben
  // Rechnung ist meist eine doppelte Buchung; nach einem Kesseltausch im Jahr ist er richtig. Deshalb eine
  // Rückfrage und keine Sperre (wie `despiteCandidates` bei der Belegbuchung).
  const booked = [...items.filter((c) => c.operatingPower === 'included' && c.heatingPlantId === plant.id && c.period === h.key && !replaced.has(c.id)), ...fromGeneral]
  // #891: Wer eine eigene Buchung ändert, hat die Rückfrage beim Anlegen schon beantwortet; eine weitere Buchung derselben
  // Heizperiode (etwa nach einem Kesseltausch) bleibt stehen und zählt bei der Summe oben mit.
  if (booked.length > 0 && !target && raw(body, 'despiteExisting') !== true) {
    // #891: Ersetzen bietet die Rückfrage nur an, wenn eine einzige Buchung alles Gebuchte umfasst.
    const covering = items.flatMap((c) => {
      const b = c.operatingPower === 'deduction' && !replaced.has(c.id) ? bookedBy(items, plant, h, ctx.objectRules, c.id, stored) : null
      return b && booked.every((x) => x.id === b.deduction.id || x.id === b.heating?.id) ? [b.deduction.id] : []
    })
    throw new OperatingPowerQuestion(`Für diese Heizperiode oder diese Stromrechnung ist schon gebucht: ${booked.map((c) => `„${c.description}“ (${euro(Math.abs(c.amountCents))})`).join(', ')}. Eine zweite Buchung verteilt den Betriebsstrom doppelt. Legen Sie nur dann noch einmal an, wenn es ein weiterer Betriebsstrom ist, etwa nach einem Kesseltausch im Jahr.`,
      covering.length === 1 ? (covering[0] ?? null) : null)
  }
  const how = HOW[method]
  const operatingPowerBasis = basisOf(share.steps)

  let heatingBody: Record<string, unknown> | null = null
  if (plant.method !== 'service') {
    const base = {
      propertyId: plant.propertyId, period: h.key, category: HEATING_CATEGORY, description: `Betriebsstrom Heizung (${how})`,
      amountCents: share.cents, heatingPlantId: plant.id, heatingPart: 'operating', operatingPower: 'included', operatingPowerBasis,
      ...(spansTwoYears(h) ? { taxYear } : {}),
    }
    // #761: Das Ziel richtet sich nach der Warmwasserbereitung der Heizperiode (`targetProblem` in heating.ts). Vorher stand
    // immer „beides“, und an einer Anlage ohne Warmwasser lehnte das Speichern die eigene Buchung mit einem Satz zum Ziel
    // ab, den der Vermieter hier nicht wählen kann. Vor dem Beginn der eigenen Abrechnung gelten die freien Schlüssel.
    if (plant.method === 'self' && selfActive(plant, h.key)) {
      const hotWater = hotWaterOf(plant, h.key)
      if (hotWater === 'separate') {
        throw new HeatingError(400, 'Das Warmwasser wird an dieser Anlage getrennt bereitet; ob der Betriebsstrom der Heizung oder dem Warmwasser gilt, weiß Mietfuchs nicht. Erfassen Sie ihn bitte im Kostenformular als Heizposition mit dem Teil „Betrieb“ und dem passenden Ziel und den Abzug beim Allgemeinstrom ebenfalls dort.')
      }
      heatingBody = { ...base, key: 'heatingSystem', heatingTarget: hotWater === 'none' ? 'heating' : 'both' }
    } else {
      const fuel = items
        .filter((c) => c.heatingPlantId === plant.id && c.period === h.key && (c.heatingPart === 'fuel' || (c.fuelDeliveryId ?? null) !== null))
        .sort((a, b) => b.amountCents - a.amountCents)[0]
      if (!fuel) {
        // P-K2: Verteilt wird nach § 7 Abs. 1 (beim Warmwasser § 8 Abs. 1); Abs. 2 zählt die Kosten auf.
        throw new HeatingError(400, 'Erfassen Sie zuerst die Brennstoffposition der Heizperiode; der Betriebsstrom wird nach ihrem Schlüssel verteilt (§ 7 Abs. 1 und 2 HeizkostenV).')
      }
      // R2-K1: je ein eigener Satz; bei der Gemeinschaftsabrechnung derselbe Verweis wie beim Allgemeinstrom.
      if (fuel.key === 'amounts') {
        throw new HeatingError(400, `„${fuel.description}“ ist nach Einzelbeträgen verteilt; einen Betriebsstrom in derselben Verteilung legt Mietfuchs nicht an. Nehmen Sie den Betriebsstrom bitte in die Einzelbeträge auf und erfassen Sie den Abzug beim Allgemeinstrom im Kostenformular.`)
      }
      if (fuel.key === 'external') {
        throw new HeatingError(400, `„${fuel.description}“ ist laut Gemeinschaftsabrechnung verteilt; einen Betriebsstrom in derselben Verteilung legt Mietfuchs nicht an. ${COMMUNITY_DUTY}`)
      }
      heatingBody = { ...base, ...distributionOf(fuel), ...(fuel.heatingTarget ? { heatingTarget: fuel.heatingTarget } : {}) }
    }
  }
  const heatingId = target ? (target.heating?.id ?? null) : heatingBody ? newId() : null
  const deductionId = target ? target.deduction.id : newId()
  // Durchsicht S1: Beim Messdienst sagt der Abzug, ob er dem Messdienst gemeldet ist (#270; die Steuer rechnet einen nicht
  // gemeldeten hinzu). Neu angelegt: gemeldet. Geändert: die Wahl des Vermieters bleibt, nur eine fehlende wird gesetzt;
  // die Beschreibung folgt ihr.
  const reported = !heatingId && plant.method === 'service' ? (target?.deduction.operatingPowerReported ?? true) : null
  const deductionBody = {
    propertyId: plant.propertyId, period: general.period, category: GENERAL_POWER_CATEGORY,
    // P-K9: Beim Messdienst hat der Abzug kein Gegenstück in Mietfuchs; die Beschreibung sagt, wohin der
    // Betrag gehört. Meldet der Vermieter ihn nicht, trägt er ihn selbst (zulässig, V ZR 166/15 Rn. 15).
    description: `Abzug Betriebsstrom Heizung (${how})${reported === true ? ', an Messdienst gemeldet' : ''}`,
    amountCents: -share.cents, ...distributionOf(general),
    operatingPower: 'deduction', operatingPowerBasis, operatingPowerGeneralId: general.id, ...(heatingId ? { operatingPowerItemId: heatingId } : {}),
    // #270, Durchsicht K1: Die Beschreibung sagt „an Messdienst gemeldet“, die Angabe am Abzug ebenso.
    ...(reported !== null ? { operatingPowerReported: reported } : {}),
  }
  // #891: Was die Karte beim nächsten Öffnen vorbelegt; die Geräte nur beim Weg nach Leistung und Tagen.
  const estimate: OperatingPowerEstimate = {
    method, generalItemId: general.id, deductionId,
    billKwh: method === 'own' ? null : numberOrNull(raw(body, 'billKwh')),
    heatingDays: method === 'estimate' ? numberOrNull(raw(body, 'heatingDays')) : null,
    measuredKwh: method === 'measured' ? measuredKwh : null,
    ownCents: method === 'own' ? ownCents : null,
    basis: method === 'own' ? textOf(raw(body, 'basis')).trim() : null,
    devices: method === 'estimate' ? (devicesOf(raw(body, 'devices')) ?? []).map((d) => ({ ...d, days: d.days ?? null })) : [],
  }
  await db.transaction(async (tx) => {
    if (target) {
      // #891: Geändert werden Betrag, Beschreibung und Grundlage; der Abzug folgt dazu der gewählten Stromrechnung
      // (Zeitraum, Verweis, Verteilung, fehlende Angaben ausdrücklich geleert). Was der Vermieter sonst an den Positionen
      // ergänzt hat (Notiz, Beleg), bleibt.
      // Integrationsdurchsicht Geld: Eine eingetragene enthaltene Steuer rechnet im Verhältnis neuer zu alter Betrag mit
      // (`scaleInputVat`); sonst wanderte für den Mieter mit Umsatzsteuer Netto zwischen Allgemeinstrom und Heizung, und
      // ein kleinerer Betrag als die alte Steuer würde abgelehnt. Ohne Angabe bleibt sie leer.
      // Hängt das Ändern den Abzug an eine andere Stromrechnung, sagt das Verhältnis der alten nichts über die Steuer der
      // neuen: Dann wird sie an beiden Positionen geleert, und der Hinweis fragt sie neu ab.
      const otherBill = target.deduction.operatingPowerGeneralId != null && target.deduction.operatingPowerGeneralId !== general.id
      const vatFor = (c: CostItem, cents: number) => (c.inputVatCents == null ? {} : otherBill ? { inputVatCents: null, inputVatByRate: null } : scaleInputVat({ inputVatCents: c.inputVatCents, inputVatByRate: c.inputVatByRate ?? null }, c.amountCents, cents))
      if (heatingBody && target.heating) {
        await patchCostItemIn(tx, target.heating, {
          amountCents: share.cents, description: heatingBody.description, operatingPowerBasis, ...(spansTwoYears(h) ? { taxYear } : {}),
          ...vatFor(target.heating, share.cents),
        })
      }
      await patchCostItemIn(tx, target.deduction, {
        ...vatFor(target.deduction, -share.cents),
        period: general.period, amountCents: -share.cents, description: deductionBody.description, operatingPowerBasis, operatingPowerGeneralId: general.id,
        key: general.key, meterType: general.meterType ?? null, directUnitId: general.directUnitId ?? null, customShares: general.customShares ?? null,
        participantUnitIds: general.participantUnitIds ?? null, meterRest: general.meterRest ?? null,
        ...(reported !== null && target.deduction.operatingPowerReported === undefined ? { operatingPowerReported: reported } : {}),
      })
    } else {
      if (heatingBody && heatingId) await insertCostItemIn(tx, heatingId, heatingBody)
      await insertCostItemIn(tx, deductionId, deductionBody)
    }
    await saveEstimate(tx, plant.id, h.key, estimate, newId)
  })
  const after = await readCostItems(db)
  const deduction = after.find((c) => c.id === deductionId)
  if (!deduction) throw new Error('Der Abzug ist nach dem Anlegen nicht auffindbar.')
  return { method, share: { cents: share.cents, steps: share.steps }, heatingItem: heatingId ? (after.find((c) => c.id === heatingId) ?? null) : null, deduction, replaced: target !== null }
}
