// Die Ampel einer ausgewerteten Rechnungsposition und der Vorschlag, mit dem sie in die Prüfung
// geht (Belegbuchung, #170). Bis hierher stand beides im Browser (client/src/triage.ts und
// client/src/costForm.ts); seit der Server die Auswertung speichert und ihre Vorschläge
// mitliefert, braucht er dieselbe Antwort. Reine Logik ohne Netz und DOM.
import type { BillingPeriod, CostItem, ExternalMeasure, Meter, PeriodKey, PeriodRules, PropertyKind, StoredAssessment, TrafficLight, Unit } from './types.ts'
import { calendarContext, calendarPeriod, calendarYearPeriod, formatDayRange, isCalendarRules, periodContaining, periodLabel, periodOfKey, periodOfService, periodsBetween, periodsOfService, parsePeriodKey, periodStartingIn, spansTwoYears, startYearOf, type PeriodContext, paymentYear } from './period.ts'
import { HEATING_CATEGORY } from './heating.ts'
import { heatingMismatches, heatingPeriodsEndingIn, plantRules, plantSpan, sameLine, type ComparedPlant } from './heatingPeriod.ts'
import { allocationOf, previousAllocation, type Allocation } from './allocation.ts'
import { defaultKeyFor, isNotAllocable } from './categories.ts'
import { sameCostCandidates } from './duplicates.ts'
import { euro } from './costItem.ts'

const RANK: Record<TrafficLight, number> = { gruen: 0, gelb: 1, rot: 2 }

// Kleiner Sammler: hebt das Niveau nur an, nie ab, und merkt sich die Begründungen. Auch die
// Ampel der Zählerstände (client/src/triage.ts) benutzt ihn.
export function createScorer() {
  let level: TrafficLight = 'gruen'
  const reasons: string[] = []
  return {
    bump(l: TrafficLight, reason: string) {
      reasons.push(reason)
      if (RANK[l] > RANK[level]) level = l
    },
    result() {
      return { level, reasons }
    },
  }
}

export type PositionCtx = {
  category: string // bereits über matchCategory zugeordnete Kategorie
  amountCents: number // Betrag (0 = ungültig/fehlt, negativ = Gutschrift)
  labor35aCents: number
  matchedByDesc: boolean // Kategorie kam nur über den Beschreibungs-Fallback
  vendor: string
  detectedYear: number | null
  targetYear: number
  existingItems: readonly CostItem[]
  priorYearDeviationPct?: number | null // Abweichung der Kategorie-Summe ggü. Vorjahr in %
  description?: string // für die Frage, ob dieselbe Rechnung schon erfasst ist
  // Der Zeitraum, in den gebucht wird (#208). Fehlt er, der Kalenderzeitraum des Jahres.
  targetPeriod?: PeriodKey
  // Wird die Zeile nach Tagen geteilt (#1027, Durchsicht S3): alle Zeiträume ihrer Teile, statt nur `targetPeriod`.
  // Verknüpfen lässt sie sich dann mit keiner vorhandenen Position, der Rat lautet anders.
  splitPeriods?: readonly PeriodKey[]
}

export const candidateText = (i: CostItem): string => `„${i.description}“ (${euro(i.amountCents)}${i.invoiceFile ? '' : ', ohne Beleg'})`

export function scorePosition(ctx: PositionCtx): { level: TrafficLight; reasons: string[] } {
  const s = createScorer()

  if (ctx.amountCents === 0) s.bump('rot', 'Betrag fehlt oder ist 0')
  // Eine Gutschrift (#139) wird übernommen, aber nie ungesehen: Sie senkt die Kosten des Jahres.
  if (ctx.amountCents < 0) s.bump('gelb', 'Gutschrift - senkt die Kosten des Jahres')
  if (isNotAllocable(ctx.category)) s.bump('rot', 'nicht umlagefähig - trägt der Vermieter')
  if (ctx.category === 'Sonstige Betriebskosten') s.bump('rot', 'Kategorie unklar - bitte zuordnen')
  if (ctx.detectedYear == null) s.bump('rot', 'Rechnungsjahr nicht erkannt')

  const vendor = ctx.vendor.trim().toLowerCase()
  const year = ctx.detectedYear ?? ctx.targetYear
  const period = ctx.targetPeriod ?? calendarPeriod(year)
  const periods = ctx.splitPeriods ?? [period]
  if (vendor && ctx.amountCents !== 0) {
    const dupe = ctx.existingItems.some(
      (it) => periods.includes(it.period) && it.amountCents === ctx.amountCents && (it.vendor ?? '').trim().toLowerCase() === vendor,
    )
    if (dupe) s.bump('rot', 'mögliche Dublette - gleicher Betrag, Steller und Jahr existiert bereits')
  }

  // Schon eine Position, die dieselbe Rechnung sein könnte, etwa aus dem Vorjahr übernommen
  // (shared/duplicates.ts)? Nie grün: verknüpfen oder bewusst als neue Position anlegen.
  const candidates = periods.flatMap((p) => sameCostCandidates(ctx.existingItems, { category: ctx.category, description: ctx.description ?? '', vendor: ctx.vendor, period: p, amountCents: ctx.amountCents }))
  // Eine Gutschrift wird nie verknüpft (Belegbuchung, #170), der Rat lautet für sie anders. Gefragt
  // wird mit dem Betrag: Eine Gutschrift ist nie dieselbe wie eine Rechnung (rc.1).
  if (candidates.length > 0) {
    s.bump('gelb', ctx.amountCents < 0
      ? `schon erfasst: ${candidates.map(candidateText).join(', ')} - ist es dieselbe Gutschrift, nicht noch einmal anlegen`
      : ctx.splitPeriods
        ? `schon erfasst: ${candidates.map(candidateText).join(', ')} - ist es dieselbe Rechnung (etwa eine Schätzung), die vorhandene nach dem Buchen löschen oder die Zeile verwerfen; verknüpfen lässt sich eine geteilte Rechnung damit nicht`
        : `schon erfasst: ${candidates.map(candidateText).join(', ')} - verknüpfen oder bewusst als neue Position anlegen`)
  }

  if (ctx.matchedByDesc) s.bump('gelb', 'Kategorie nur über die Beschreibung erraten')
  if (ctx.amountCents > 0 && ctx.labor35aCents > ctx.amountCents) s.bump('gelb', '§35a-Lohnanteil größer als der Betrag')
  if (ctx.detectedYear != null && ctx.detectedYear !== ctx.targetYear) {
    s.bump('gelb', `Rechnungsjahr ${ctx.detectedYear} ≠ Zieljahr ${ctx.targetYear}`)
  }
  if (ctx.priorYearDeviationPct != null && Math.abs(ctx.priorYearDeviationPct) > 25) {
    const sign = ctx.priorYearDeviationPct > 0 ? '+' : ''
    s.bump('gelb', `${sign}${Math.round(ctx.priorYearDeviationPct)} % gegenüber Vorjahr`)
  }

  return s.result()
}

// Vorab angehakt ist eine KI-Zeile nur, wenn nichts dagegen spricht: umlagefähig, mit Schlüssel für
// alle (aiPositionPreselect), übernehmbar, nicht rot und ohne eine Position, die dieselbe Rechnung
// sein könnte.
export function aiRowPreselected(r: { category: string; preselect: boolean; problem: string | null; level: TrafficLight; candidates: readonly unknown[] }): boolean {
  return !isNotAllocable(r.category) && r.preselect && r.problem === null && r.level !== 'rot' && r.candidates.length === 0
}

// Die Heizanlagen des Objekts: Nach einer Umstellung ihrer Heizperiode vergleicht die Ampel die Heizkosten nicht (#1174). Die neue
// Rechnung hat noch keine Anlage; es zählen deshalb auch die Heizperioden, die im Zeitraum enden, von jeder Anlage, zu der es
// Kosten gibt, und von der, die sie ersetzt.
export type HeatingContext = { rules: PeriodRules; plants: readonly (ComparedPlant & { endsOn?: string | null })[] }
function heatingDiffers(items: readonly CostItem[], category: string, at: PeriodContext, { rules, plants }: HeatingContext): boolean {
  const period = periodOfKey(rules, at.key)
  const own = items.filter((i) => i.category === category)
  if (period === null) return false
  const used = plants.filter((p) => own.some((i) => i.heatingPlantId === p.id))
  const expected = plants.filter((p) => {
    const span = plantSpan(p, plants)
    return (span.from === null || span.from <= period.to) && (span.to === null || span.to >= period.from) && used.some((u) => u.id === p.id || sameLine(u, p, plants))
  }).flatMap((p) => heatingPeriodsEndingIn(plantRules(p, rules), period).map((h) => ({ period: h.key, category, heatingPlantId: p.id })))
  return heatingMismatches([...own, ...expected], at.key, at.previous, rules, plants).size > 0
}

// Weicht die Summe der Kostenart im Zeitraum, mit diesem Betrag, um wie viel Prozent vom Vorzeitraum
// ab? `null` ohne Vorzeitraum oder wenn er sich nicht vergleichen lässt (`at.mismatch`, #1173). `replacedCents` ist der Betrag, den die Zeile beim Verknüpfen
// ersetzt (eine übernommene Schätzung, server/src/assessment.ts `replacedByLinking`): Er fällt aus
// der Summe, sonst stünde die Rechnung neben der Schätzung, die sie ablöst, und der Vergleich
// meldete rund das Doppelte des Vorjahres.
export function categoryDeviationPct(items: readonly CostItem[], category: string, at: PeriodContext, amountCents: number, replacedCents = 0, heating?: HeatingContext): number | null {
  const sum = (key: PeriodKey) => items.filter((i) => i.period === key && i.category === category).reduce((a, i) => a + i.amountCents, 0)
  if (at.mismatch !== null || (heating && heatingDiffers(items, category, at, heating))) return null
  const prior = sum(at.previous)
  return prior > 0 ? ((sum(at.key) - replacedCents + amountCents - prior) / prior) * 100 : null
}

// Weicht die Summe der erkannten Positionen von der Rechnungs-Gesamtsumme ab, ist meist eine
// Position übersehen oder doppelt. Toleranz: 2 % bzw. 50 ct (Rundung).
export function invoiceSumCheck(positionsSumCents: number, totalGrossCents: number | null): string | null {
  if (totalGrossCents == null || totalGrossCents <= 0) return null
  const diff = Math.abs(positionsSumCents - totalGrossCents)
  if (diff > Math.max(50, totalGrossCents * 0.02)) {
    const eur = (diff / 100).toLocaleString('de-DE', { minimumFractionDigits: 2 })
    return `Positionssumme weicht von der Rechnungssumme ab (Δ ${eur} €)`
  }
  return null
}

// ---------- Der gemerkte Schlüssel einer KI-Zeile (#141) ----------

// Woraus der Vorschlag für eine neue Position entsteht: die Positionen des Objekts (alle Jahre),
// das Abrechnungsjahr und die Art des Objekts. `at` ist der Zeitraum, in dem gebucht wird, mit
// seinem Vorzeitraum (#208); fehlt er, ist es das Kalenderjahr `year` (Tests, Kalenderobjekt).
// `serviceHeating`: Im Objekt rechnet ein Messdienst die Heizung ab (laufende Heizanlage mit `method: 'service'`); eine neue
// Position „Heizung und Warmwasser“ bekommt dann „Einzelbeträge“ vorgeschlagen.
export type KeyContext = { items: readonly CostItem[]; year: number; at?: PeriodContext; propertyKind?: PropertyKind | null; serviceHeating?: boolean }

// Maßstab und Summe der Anteile der zuletzt erfassten Position „laut Gemeinschaftsabrechnung“ im
// Objekt, jüngstes Jahr zuerst, sonst die zuletzt angelegte.
export function lastExternalBasis(items: readonly CostItem[]): { measure: ExternalMeasure, total: number } | null {
  let found: CostItem | null = null
  // Zeitraumschlüssel 'JJJJ-MM' ordnen sich als Text wie die Zeit (#208).
  for (const i of items) if (i.key === 'external' && i.externalBasis && (!found || i.period >= found.period)) found = i
  return found?.externalBasis ? { measure: found.externalBasis.measure, total: found.externalBasis.total } : null
}

// Bei einer Eigentumswohnung verteilt die Gemeinschaft (#102); die Grundsteuer setzt dagegen die
// Gemeinde dem Eigentümer unmittelbar fest, sie steht nicht in der Hausgeldabrechnung.
export const etwByStatement = (category: string, ctx?: KeyContext): boolean =>
  ctx?.propertyKind === 'etw' && !isNotAllocable(category) && category !== 'Grundsteuer'

export type AiPositionKey = { key: CostItem['key']; allocation: Allocation | null }

// Ein gemerkter Schlüssel, dem inzwischen etwas fehlt (alle Teilnehmer gelöscht, die Wohnung der
// Direktzuordnung weg), gilt in der KI-Zeile nicht: Sie hat kein Feld, das ihn ergänzen ließe.
function stillComplete(a: Allocation, units: readonly Unit[]): boolean {
  const known = new Set(units.map((u) => u.id))
  if (a.participantUnitIds && !a.participantUnitIds.some((id) => known.has(id))) return false
  if (a.key === 'direct' && !(a.directUnitId && known.has(a.directUnitId))) return false
  return true
}

// KI-Übernahme (#141): der Schlüssel einer ausgewerteten Position. Einen gemerkten Schlüssel mit
// Einzelbeträgen übernimmt die Zeile nicht, denn die Beträge je Mieter sind Zahlen des Jahres.
// `meters` bleibt in der Unterschrift, damit die Aufrufer unverändert bleiben.
export function aiPositionDefaults(category: string, units: readonly Unit[], meters: readonly Meter[], ctx?: KeyContext, description?: string): AiPositionKey {
  void meters
  const remembered = ctx && !isNotAllocable(category) ? previousAllocation(ctx.items, category, ctx.at ?? calendarContext(ctx.year), description) : null
  if (remembered && remembered.key !== 'amounts' && stillComplete(remembered, units)) return { key: remembered.key, allocation: remembered }
  // Bei einer Eigentumswohnung nur, wenn die Summe der Anteile schon einmal erfasst ist: Ein Feld
  // dafür hat die Zeile nicht, sie bliebe sonst unübernehmbar.
  const last = ctx && etwByStatement(category, ctx) ? lastExternalBasis(ctx.items) : null
  if (last) return { key: 'external', allocation: allocationOf({ category, description: '', key: 'external', externalBasis: { ...last, totalCents: 0 } }) }
  return { key: defaultKeyFor(category), allocation: null }
}

// Eine KI-Zeile, deren gemerkter Schlüssel nur bestimmte Wohnungen trifft (Teilnehmer oder
// Direktzuordnung), ist nie vorab angehakt.
export function aiPositionPreselect(d: AiPositionKey): boolean {
  return !(d.allocation && (d.allocation.participantUnitIds || d.allocation.key === 'direct'))
}

// ---------- Der Zielzeitraum einer Belegbuchung (#208) ----------

const MS_DAY = 86400000
const overlap = (a: Pick<BillingPeriod, 'from' | 'to'>, b: Pick<BillingPeriod, 'from' | 'to'>): number => {
  const from = a.from > b.from ? a.from : b.from
  const to = a.to < b.to ? a.to : b.to
  return from > to ? 0 : Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / MS_DAY) + 1
}

// Der Abrechnungszeitraum, in den ein Beleg eines Kalenderjahres gehört, wenn niemand etwas anderes
// gewählt hat: der mit der größten Überschneidung, bei Gleichstand der frühere (Teilentwurf 10). Beim
// Kalenderobjekt ist es das Kalenderjahr selbst.
export function periodForYear(rules: PeriodRules, year: number): BillingPeriod {
  const jahr = calendarYearPeriod(year)
  if (isCalendarRules(rules)) return jahr
  let best: BillingPeriod | null = null
  for (const p of periodsBetween(rules, jahr.from, jahr.to)) if (best === null || overlap(p, jahr) > overlap(best, jahr)) best = p
  return best ?? jahr
}

// Der Zeitraum, in den der Leistungszeitraum einer Auswertung gehört (#983), oder null (siehe `bookingPeriod`).
export function serviceHomeOfAssessment(rules: PeriodRules, a: Pick<StoredAssessment, 'year'> & Partial<Pick<StoredAssessment, 'serviceFrom' | 'serviceTo'>>): BillingPeriod | null {
  return a.serviceFrom && Number(a.serviceFrom.slice(0, 4)) === a.year ? periodOfService(rules, a.serviceFrom, a.serviceTo) : null
}

// Der Tag, aus dem das Jahr einer Auswertung stammt, wenn sie keinen Leistungszeitraum hat (#985): das Rechnungsdatum,
// solange sein Jahr das der Auswertung ist. Ein von Hand geändertes Jahr hat dem Beleg widersprochen, dann zählt nur das
// Jahr (wie bei `serviceHomeOfAssessment`). Mit Leistungszeitraum entscheidet er; reicht er über mehrere Zeiträume, bleibt
// es für den Zielzeitraum bei der Regel nach dem Jahr; die Zeile selbst wird dann nach Tagen geteilt (#1027,
// `serviceSplitOf`), und der Zielzeitraum bestimmt nur, an welchem Teil sie hängt.
export function invoiceDayOfAssessment(a: Pick<StoredAssessment, 'year' | 'invoiceDate'> & Partial<Pick<StoredAssessment, 'serviceFrom'>>): string | null {
  if (a.serviceFrom || a.invoiceDate == null || !/^\d{4}-\d{2}-\d{2}$/.test(a.invoiceDate)) return null
  return Number(a.invoiceDate.slice(0, 4)) === a.year ? a.invoiceDate : null
}

// Der Tag, nach dem eine Auswertung ohne ganzen Leistungszeitraum bucht (#1028), oder null: der Leistungsbeginn, wenn die
// Auswertung nur ihn gelesen hat, sonst das Rechnungsdatum (`invoiceDayOfAssessment`), je nur, solange sein Jahr das der
// Auswertung ist (ein von Hand geändertes Jahr gewinnt). **Regel**: Wie weit die Leistung reicht, ist ohne Ende
// unbekannt; sicher ist nur, dass sie an diesem Tag beginnt. Kosten gehören in den Zeitraum der Leistung (#983), und der
// Beginn sagt darüber mehr als das Rechnungsdatum, das meist nach der Leistung liegt. Er entscheidet deshalb wie das
// Rechnungsdatum: im gewählten Zeitraum, wenn er darin liegt, sonst im Zeitraum, in dem er liegt, dann gelb
// (`otherPeriodReason`), denn ungesehen wird nie in einen anderen Zeitraum gebucht. Liegt das Rechnungsdatum in einem
// anderen Zeitraum als der Beginn (Durchsicht #1028, S1/S2, `startAgainstInvoice`), ist der Beginn nur eine Untergrenze:
// Die Leistung kann bis in den Zeitraum der Rechnung reichen (Jahresrechnung März bis Februar bei Mai bis April). Dann
// zählt auch das Rechnungsdatum für den gewählten Zeitraum, und die Ampel ist immer gelb.
export type AssessmentDay = { day: string; kind: 'start' | 'invoice' }
type DaySource = Pick<StoredAssessment, 'year'> & Partial<Pick<StoredAssessment, 'serviceFrom' | 'serviceStart' | 'invoiceDate'>>
export function dayOfAssessment(a: DaySource): AssessmentDay | null {
  if (a.serviceFrom) return null
  const start = a.serviceStart
  if (start != null && /^\d{4}-\d{2}-\d{2}$/.test(start) && Number(start.slice(0, 4)) === a.year) return { day: start, kind: 'start' }
  const day = invoiceDayOfAssessment({ year: a.year, invoiceDate: a.invoiceDate ?? null, serviceFrom: a.serviceFrom ?? null })
  return day === null ? null : { day, kind: 'invoice' }
}

// Beginn und Rechnungsdatum in verschiedenen Zeiträumen (Durchsicht #1028, S1/S2), sonst null; nicht beim Kalenderobjekt,
// dort gilt wie bisher das Jahr des Belegs. Das Rechnungsdatum zählt hier auch in einem anderen Jahr als dem der
// Auswertung: Das Jahr stammt vom Beginn, die Rechnung folgt oft im nächsten.
type StartConflict = { start: string; startPeriod: BillingPeriod; invoice: string; invoicePeriod: BillingPeriod }
function startAgainstInvoice(rules: PeriodRules, a: DaySource): StartConflict | null {
  const anchor = dayOfAssessment(a)
  if (anchor === null || anchor.kind !== 'start' || isCalendarRules(rules)) return null
  const invoice = a.invoiceDate
  if (invoice == null || !/^\d{4}-\d{2}-\d{2}$/.test(invoice)) return null
  const startPeriod = periodContaining(rules, anchor.day)
  const invoicePeriod = periodContaining(rules, invoice)
  return startPeriod.key === invoicePeriod.key ? null : { start: anchor.day, startPeriod, invoice, invoicePeriod }
}

// `bookedPeriod`: der Zeitraum der Positionen, an denen schon Zeilen dieser Auswertung gebucht sind (#985, Durchsicht S3;
// `bookedPeriodOf` im Server). Er bindet das Ziel der übrigen Zeilen: Ein später geändertes Rechnungsdatum (am Beleg oder
// durch eine erneute Auswertung) setzte sonst einen Beleg in zwei Zeiträume, wie es `placeAssessment` beim Jahr verhindert.
type BookingSource = Pick<StoredAssessment, 'year' | 'requestedPeriod'> & Partial<Pick<StoredAssessment, 'serviceFrom' | 'serviceTo' | 'serviceStart' | 'invoiceDate'>> & { bookedPeriod?: PeriodKey | null }

// Wohin eine Auswertung bucht (#983, #985): in den Zeitraum, in dem der Leistungszeitraum des Belegs ganz liegt
// (`periodOfService`), gleich was gewählt ist; die Leistung gehört dorthin (Leistungsprinzip, serviceSplit.ts). Das gilt,
// solange das Jahr der Auswertung das Jahr seines Beginns ist: Wer das Jahr von Hand ändert, hat der KI widersprochen.
// Ohne Leistungszeitraum mit Leistungsbeginn (#1028) oder Rechnungsdatum (`dayOfAssessment`): in den gewählten Zeitraum, wenn das Datum darin
// liegt, sonst in den Zeitraum mit dem Datum (`periodContaining`), wie beim Kalenderobjekt das Jahr des Belegs vor dem
// gewählten gilt; die Ampel ist dann gelb (`otherPeriodReason`). Vorher wurde das Datum nur als Jahr gelesen, und ein
// gewählter Zeitraum, der das Jahr bloß berührte, nahm grün eine Rechnung nach seinem Ende auf. Sonst wie vor #983: in den
// gewählten Zeitraum, wenn er das Jahr des Belegs berührt, sonst in den mit der größten Überschneidung. Beim
// Kalenderobjekt ergibt das wie bisher das Jahr des Belegs.
export function bookingPeriod(rules: PeriodRules, a: BookingSource): BillingPeriod {
  const bound = a.bookedPeriod == null ? null : periodOfKey(rules, a.bookedPeriod)
  if (bound !== null) return bound
  const home = serviceHomeOfAssessment(rules, a)
  if (home !== null) return home
  const requested = a.requestedPeriod === null ? null : periodOfKey(rules, a.requestedPeriod)
  // Ein Leistungsbeginn ohne Ende (#1028), sonst das Rechnungsdatum (`dayOfAssessment`)
  const day = dayOfAssessment(a)?.day ?? null
  const inRequested = (d: string) => requested !== null && requested.from <= d && d <= requested.to
  // Weichen Beginn und Rechnungsdatum ab, nimmt der gewählte Zeitraum auch das Rechnungsdatum auf (Durchsicht #1028, S2)
  const conflict = startAgainstInvoice(rules, a)
  if (requested !== null && conflict !== null && inRequested(conflict.invoice)) return requested
  if (day !== null) return requested !== null && inRequested(day) ? requested : periodContaining(rules, day)
  if (requested !== null && overlap(requested, calendarYearPeriod(a.year)) > 0) return requested
  return periodForYear(rules, a.year)
}

// Der gewählte Zeitraum einer Auswertung aus Jahr und mitgeschicktem Schlüssel (#208, #985): der mitgeschickte, wenn es
// ihn nach den Regeln gibt und er im Jahr beginnt, sonst der, der im Jahr beginnt; ohne Jahr keiner.
export function requestedPeriodFor(rules: PeriodRules, requestedYear: number | null, sent: unknown): PeriodKey | null {
  const key = parsePeriodKey(sent)
  if (key !== null && periodOfKey(rules, key) !== null && (requestedYear === null || startYearOf(key) === requestedYear)) return key
  return requestedYear === null ? null : periodStartingIn(rules, requestedYear).key
}

// Was eine nicht gebuchte Auswertung zum Umziehen braucht (`UploadLinks.assessment.placement`).
export type PlacementSource = Pick<StoredAssessment, 'propertyId' | 'year' | 'requestedYear' | 'requestedPeriod' | 'invoiceDate' | 'serviceFrom' | 'serviceTo'> & Partial<Pick<StoredAssessment, 'serviceStart'>>
export type PlacementChange = { year?: number; propertyId?: string | null; period?: PeriodKey; invoiceDate?: string | null }

// Wohin eine nicht gebuchte Auswertung bucht, nachdem Objekt, Jahr und Zeitraum am Beleg geändert sind (#1029,
// Nachprüfung S1): dieselben Schritte wie `placeAssessment` (server/src/db/assessments.ts), dann `bookingPeriod`. Ohne Objekt
// null. Server (409 vor dem Schreiben) und Oberfläche (gesperrte Zeiträume am Beleg) fragen diese eine Stelle; stimmt die
// Antwort nicht mit dem gewählten Zeitraum überein, stünden Beleg und Auswertung in zwei Zeiträumen.
export function periodAfterPlacing(rulesFor: (propertyId: string) => PeriodRules, a: PlacementSource, change: PlacementChange): PeriodKey | null {
  const propertyId = change.propertyId !== undefined ? change.propertyId : a.propertyId
  if (propertyId === null) return null
  const rules = rulesFor(propertyId)
  const moves = change.year !== undefined || change.propertyId !== undefined
  const requestedYear = change.year !== undefined ? change.year : a.requestedYear
  const kept = change.period ?? (propertyId === a.propertyId ? a.requestedPeriod : null)
  const requestedPeriod = moves ? requestedPeriodFor(rules, requestedYear, kept) : a.requestedPeriod
  const invoiceDate = change.invoiceDate !== undefined ? change.invoiceDate : a.invoiceDate
  return bookingPeriod(rules, { ...a, year: change.year ?? a.year, requestedPeriod, invoiceDate, bookedPeriod: null }).key
}

// Der gewählte Zeitraum als zweites Ziel (#985, Durchsicht S1), sonst null: Bucht die Auswertung nur wegen ihres
// Rechnungsdatums in einen anderen Zeitraum als den gewählten (ohne Leistungszeitraum, ohne gebuchte Zeile, nicht beim
// Kalenderobjekt), darf der Nutzer eine Zeile ausdrücklich mit einer Position im gewählten verknüpfen. Ein Nachtrag zu
// einem Rumpf (gewählt 01.01.–30.06.2025, Rechnung vom 10.08.2025) hätte sonst keinen Weg dorthin, denn das Jahr ist
// schon das richtige. Die Zeile bleibt gelb (`otherPeriodReason`); der Planer macht den Zeitraum zum Ziel des ganzen
// Plans, und danach hält ihn die Bindung an gebuchte Zeilen (`bookedPeriod`).
export function chosenOtherPeriod(rules: PeriodRules, a: BookingSource, target: BillingPeriod): BillingPeriod | null {
  if (a.bookedPeriod != null || isCalendarRules(rules) || serviceHomeOfAssessment(rules, a) !== null) return null
  const requested = a.requestedPeriod === null ? null : periodOfKey(rules, a.requestedPeriod)
  if (requested === null || requested.key === target.key) return null
  return dayOfAssessment(a) === null ? null : requested
}

// Der Grund für Gelb, wenn eine Auswertung nicht in den gewählten Zeitraum bucht (Schlussdurchsicht I1, #208, #985), sonst
// null. Gebucht wird nie ungesehen in einen anderen Zeitraum: Eine Jahresrechnung vom Februar, deren Leistungszeitraum die
// KI nicht gelesen hat, landete sonst mit „Alle grünen übernehmen“ in der Abrechnung des Folgejahres. Ohne Objekt gibt es
// keinen Zeitraum, dann das gewählte Kalenderjahr. Folgt der Zeitraum dem Leistungszeitraum (#983) und ist das Jahr des
// Belegs das gewählte, ist es keine Abweichung: Im Rumpf 01.08.–31.12.2026 gewählt, wäre sonst jeder richtige Beleg dort
// gelb. Entschied das Rechnungsdatum (#985, nicht beim Kalenderobjekt, dort sagt das Jahr dasselbe), nennt der Satz es und
// den Weg zurück: Das Jahr der Buchung auf das Jahr setzen, in dem der gewählte Zeitraum beginnt, führt dorthin
// (`placeAssessment` wählt den Zeitraum, der in ihm beginnt, und das Datum zählt dann nicht mehr), solange es nicht das
// Jahr der Rechnung ist; sonst bleibt nur das Erfassen von Hand.
export function otherPeriodReason(rules: PeriodRules, a: BookingSource & Pick<StoredAssessment, 'requestedYear'>, target: BillingPeriod): string | null {
  const requested = a.requestedPeriod === null ? null : periodOfKey(rules, a.requestedPeriod)
  const byService = serviceHomeOfAssessment(rules, a) !== null && a.requestedYear === a.year
  const other = requested !== null ? requested.key !== target.key && !byService : a.requestedYear !== null && a.requestedYear !== a.year
  // Beginn und Rechnungsdatum in verschiedenen Zeiträumen: immer gelb, auch im gewählten (Durchsicht #1028, S1)
  const conflict = a.bookedPeriod == null ? startAgainstInvoice(rules, a) : null
  if (conflict !== null) {
    return `Leistungsbeginn ${formatDayRange(conflict.start, conflict.start)} liegt in ${periodLabel(conflict.startPeriod)}, Rechnungsdatum ${formatDayRange(conflict.invoice, conflict.invoice)} in ${periodLabel(conflict.invoicePeriod)} - gebucht wird in ${periodLabel(target)}; sonst verwerfen und unter Kosten im Zeitraum der Leistung erfassen`
  }
  if (!other) return null
  if (a.bookedPeriod != null && requested !== null && target.key === a.bookedPeriod) {
    return `Zeilen dieses Belegs sind schon in ${periodLabel(target)} gebucht, gewählt war ${periodLabel(requested)} - gebucht wird in ${periodLabel(target)}; sonst verwerfen und unter Kosten in ${periodLabel(requested)} erfassen`
  }
  const anchor = dayOfAssessment(a)
  const day = anchor?.day ?? null
  if (day !== null && requested !== null && !isCalendarRules(rules)) {
    // Der Weg wird nur genannt, wenn er nachweislich zum gewählten Zeitraum führt (Durchsicht M1): mit dem Jahr, in dem
    // er beginnt, und dem gewählten Zeitraum, den `placeAssessment` dann behält.
    const back = startYearOf(requested.key)
    const leads = back !== a.year && bookingPeriod(rules, { ...a, year: back, requestedPeriod: requested.key }).key === requested.key
    const way = leads ? `sonst das Jahr der Buchung auf ${back} ändern` : `sonst verwerfen und unter Kosten in ${periodLabel(requested)} erfassen`
    // Der Weg über das Verknüpfen (Durchsicht S1, `chosenOtherPeriod`): Er zieht den ganzen Beleg in den gewählten Zeitraum.
    const viaLink = chosenOtherPeriod(rules, a, target) === null ? '' : `; mit einer Position in ${periodLabel(requested)} verknüpft, wird der ganze Beleg dort gebucht`
    return `${anchor?.kind === 'start' ? 'Leistungsbeginn' : 'Rechnungsdatum'} ${formatDayRange(day, day)} liegt in ${periodLabel(target)}, gewählt war ${periodLabel(requested)} - gebucht wird in ${periodLabel(target)}; ${way}${viaLink}`
  }
  return `Beleg aus ${a.year}, gewählt war ${requested ? periodLabel(requested) : a.requestedYear} - gebucht wird in ${periodLabel(target)}; sonst das Jahr der Buchung ändern`
}

// Das Jahr der Zahlung einer gebuchten Position (Entwurf 3.10): nur bei einem Zeitraum über zwei
// Kalenderjahre, aus dem Rechnungsdatum, wenn es in der erlaubten Spanne liegt (Beginn bis ein Jahr
// nach dem Ende, wie in server/src/db/repository.ts), sonst das Jahr des Belegs, sonst der Beginn.
export function bookingTaxYear(period: BillingPeriod, a: Pick<StoredAssessment, 'year' | 'invoiceDate'>): number | null {
  if (!spansTwoYears(period)) return null
  // Dieselbe Regel wie bei Heizpositionen (`paymentYear`, Durchsicht von #231); ohne Rechnungsdatum
  // gilt hier das Jahr des Belegs.
  return paymentYear(period, a.invoiceDate, a.year).year
}

// ---------- Ein Leistungszeitraum über mehrere Abrechnungszeiträume (#1027) ----------

// Die Zeiträume, auf die das Buchen eine Zeile dieser Auswertung nach Tagen teilt, oder null. Dieselbe Regel wie das
// Formular (`needsSplitCheck` in client/src/costForm.ts, serviceSplit.ts): ein gültiger Leistungszeitraum, der mehr als
// einen Zeitraum berührt, nie Heizkosten (BGH VIII ZR 156/11). Wie bei `serviceHomeOfAssessment` nur, solange das Jahr
// der Auswertung das Jahr seines Beginns ist: Wer das Jahr von Hand ändert, hat dem Beleg widersprochen, dann bucht die
// Zeile wie vorher ganz in den Zielzeitraum. Nicht umlagefähige Kosten auch nicht (Zusammenspiel mit #982): Eine
// Kleinreparatur ordnet `guardSmallRepair` nur einer ganzen Rechnung zu, und die Abrechnung verteilt sie ohnehin nicht
// (wie die Rückfrage zum Leistungszeitraum beim Speichern, `ServicePeriodQuestion` in server/src/db/repository.ts).
export function serviceSplitOf(rules: PeriodRules, a: Pick<StoredAssessment, 'year'> & Partial<Pick<StoredAssessment, 'serviceFrom' | 'serviceTo'>>, category: string): BillingPeriod[] | null {
  if (category === HEATING_CATEGORY || isNotAllocable(category) || !a.serviceFrom || Number(a.serviceFrom.slice(0, 4)) !== a.year) return null
  const periods = periodsOfService(rules, a.serviceFrom, a.serviceTo)
  return periods.length > 1 ? periods : null
}

// Würde die Zeile nach Tagen geteilt, wenn das Jahr nicht von Hand geändert wäre (#1027, Durchsicht S5)? Dann sagt die
// Vorschau, warum nicht geteilt wird. Die Regel bleibt: Wer nach Zahlung abrechnet (Abflussprinzip, BGH VIII ZR 49/07),
// ändert das Jahr der Buchung.
export function unsplitByYear(rules: PeriodRules, a: Pick<StoredAssessment, 'year'> & Partial<Pick<StoredAssessment, 'serviceFrom' | 'serviceTo'>>, category: string): boolean {
  if (category === HEATING_CATEGORY || isNotAllocable(category) || !a.serviceFrom || Number(a.serviceFrom.slice(0, 4)) === a.year) return false
  return periodsOfService(rules, a.serviceFrom, a.serviceTo).length > 1
}

// Wechselt eine Zeile beim Verknüpfen zwischen Heizung und kalten Kosten (#1027, Durchsicht N2), in beiden Richtungen?
// Dann der Satz dazu, sonst null. Die Zeile nimmt die Kostenart der Position an; als Heizkosten verteilt die
// Heizkostenverordnung, als kalte Kosten nicht. Ein Wechsel innerhalb der kalten Kosten bleibt ohne Satz wie bisher.
export function heatingSwitchText(lineCategory: string, targetCategory: string): string | null {
  const fromHeating = lineCategory === HEATING_CATEGORY
  if (fromHeating === (targetCategory === HEATING_CATEGORY)) return null
  return fromHeating
    ? `Die Kostenart der Zeile (${lineCategory}) wird zu ${targetCategory}; sie wird dann nicht nach Verbrauch verteilt.`
    : `Die Kostenart der Zeile (${lineCategory}) wird zu ${targetCategory}; sie wird dann mit den Heizkosten nach der Heizkostenverordnung verteilt.`
}

// ---------- Notizen einer E-Rechnung (#189) ----------

// Eine Notiz, die nur informiert: Sie stellt keinen Betrag der Zeilen in Frage. Heute genau eine, die zu bereits
// bezahlten Abschlägen (BT-113, server/src/eInvoice/check.ts): Kosten sind der Gesamtbetrag, und die Zeilen ergeben ihn.
// Fast jede Jahresrechnung eines Versorgers trägt sie; färbte sie rot, stünde jede davon ganz in Rot. Sie macht eine
// Zeile deshalb nur gelb und nie vorab angehakt (`suggestLine`): Hat der Vermieter die Abschläge schon einzeln als
// Kosten gebucht, zählten sie sonst doppelt, und das sieht nur er. Erkannt wird sie am Satz, denn gespeichert sind nur
// die Sätze (`assessments.e_invoice_notes`); e-invoice.test.ts hält Satz und Erkennung zusammen. **Im Zweifel ist eine
// Notiz keine Information**: Jede andere, auch eine künftige und der Grund einer Ablehnung, macht die Zeilen weiter rot.
const PREPAID_NOTE = /^Abschläge über \S+\s€ sind bereits bezahlt; als Kosten zählt der Gesamtbetrag von \S+\s€\.$/
export const informsOnly = (note: string): boolean => PREPAID_NOTE.test(note)
