// Bericht „Betriebskosten je m² im Verlauf“ (#1101, Entwurf docs/superpowers/specs/2026-12-21-auswertungen-design.md):
// je Abrechnungszeitraum eines Objekts die Kosten der Abrechnung je Kostenart und die Fläche der Verteilbasis nach
// Wohnfläche. **Keine zweite Rechnung**: Ein offener Zeitraum nimmt die Abrechnung, wie die Seite Abrechnung sie rechnet
// (`settlementOf` in index.ts), ein abgeschlossener seinen eingefrorenen Stand. Die Summe eines Zeitraums ist
// `settlementTotals(s).totalCents`, die Kachel „Gesamtkosten“ der Seite Abrechnung (api-kosten-je-m2.test.ts).
//
// **Je Kostenart** aus den Anteilen derselben Abrechnung: was die Mieter tragen (`statements[].rows[].shareCents`) und was
// beim Vermieter bleibt (`landlord.rows[].shareCents`), ohne die Gegenbuchungen der Überträge (dieselbe Regel `isCarry`
// wie `settlementTotals`). Die Zeilen des Vermieters allein genügen nicht: Sie nennen nur Positionen mit Vermieteranteil.
// Zusammen ergeben die Anteile die Rechnungen des Zeitraums (Mieteranteile + Vermieteranteil = Gesamtkosten, Invariante in
// calc.test.ts), ohne Gegenbuchungen also genau die Gesamtkosten der Abrechnung.
//
// **Fläche**: `areaBasisM2` der Abrechnung (calc.ts). Ein Stand, der sie nicht trägt (abgeschlossen vor #1101), zeigt die
// Beträge ohne €/m² (`areaMissing: 'notFrozen'`); nachgerechnet aus heutigen Stammdaten wird nie.
import { HEATING_CATEGORY } from '../../shared/heating.ts'
import { isNotAllocable } from '../../shared/categories.ts'
import { isCarry, settlementTotals } from '../../shared/settlementTotals.ts'
import { parsePeriodKey, periodMonths, periodOfKey, previousPeriod, rulesOf, settlementPeriod } from '../../shared/period.ts'
import { heatingMismatches, settlementKeyOf, type ComparedPlant } from '../../shared/heatingPeriod.ts'
import { settlementPeriodKeysOf } from './settlementPeriodKeys.ts'
import type { BillingPeriod, LandlordPart, LandlordReason, PeriodKey, PeriodRules } from '../../shared/types.ts'
import { byCategory, type CostPerAreaCategory, type CostPerAreaGroup, type CostPerAreaPeriod, type CostPerAreaReport } from '../../shared/costPerArea.ts'
import { CO2_REFUND_CATEGORY } from './calc.ts'
import { NewerFrozenFormat, openFrozen } from './frozenStand.ts'
import { TenancyStartMissing } from './snapshot.ts'

// Was die Auswertung aus einer Abrechnung liest; eine frisch gerechnete (`ComputedSettlement`) ist so eine.
export type CostPerAreaSource = {
  totalCostsCents: number
  areaBasisM2?: number
  areaBasisMissingUnits?: readonly string[]
  separateHeating?: readonly unknown[]
  landlord: { totalCents: number; rows: readonly { costItemId: string; category: string; shareCents: number; landlordParts?: readonly LandlordPart[] }[] }
  statements: readonly { rows: readonly { category: string; shareCents: number }[] }[]
}

// Die CO₂-Erstattung an einen Mieter, der selbst heizt, gehört zu den Heizkosten (CO2KostAufG), auch wenn sie eine eigene
// Kostenart ist.
export function groupOf(category: string): CostPerAreaGroup {
  if (category === HEATING_CATEGORY || category === CO2_REFUND_CATEGORY) return 'heating'
  return isNotAllocable(category) ? 'notAllocable' : 'operating'
}

const NO_CATEGORY = 'Ohne Kostenart'
// Weicht die Summe der Anteile je Kostenart von den Gesamtkosten der Abrechnung ab (ein Stand, der die Regel verletzt),
// steht der Unterschied in dieser Zeile, damit die Summe der Seite Abrechnung gleich bleibt und nichts still fehlt. Eigener
// Teil `balance`: in den Gesamtkosten, in keiner Summe eines Teils, mit Satz in Ansicht, Druck und CSV (Durchsicht #1101, 1).
export const BALANCE_CATEGORY = 'Ausgleich zur Abrechnung'

// Die Kosten eines Zeitraums aus einer Abrechnung, ohne Rahmen (Zeitraum, Stand)
export function costsOf(s: CostPerAreaSource): Pick<CostPerAreaPeriod, 'areaM2' | 'areaMissing' | 'unitsWithoutArea' | 'categories' | 'operatingCents' | 'heatingCents' | 'notAllocableCents' | 'balanceCents' | 'totalCents' | 'separateHeating'> {
  const sums = new Map<string, number>()
  const add = (category: string, cents: number) => sums.set(category || NO_CATEGORY, (sums.get(category || NO_CATEGORY) ?? 0) + cents)
  for (const st of s.statements) for (const r of st.rows) add(r.category, r.shareCents)
  for (const r of s.landlord.rows) add(r.category, r.shareCents - (r.landlordParts ?? []).filter(isCarry).reduce((a, p) => a + p.cents, 0))
  const totalCents = settlementTotals({ totalCostsCents: s.totalCostsCents, landlord: s.landlord }).totalCents
  const counted = [...sums.values()].reduce((a, c) => a + c, 0)
  if (counted !== totalCents) sums.set(BALANCE_CATEGORY, totalCents - counted)
  const categories = [...sums].filter(([, cents]) => cents !== 0)
    .map(([category, cents]): CostPerAreaCategory => ({ category, group: category === BALANCE_CATEGORY ? 'balance' : groupOf(category), cents }))
    .sort(byCategory)
  const sumOf = (g: CostPerAreaGroup) => categories.filter((c) => c.group === g).reduce((a, c) => a + c.cents, 0)
  const area = s.areaBasisM2
  const areaM2 = typeof area === 'number' && Number.isFinite(area) && area > 0 ? area : null
  return {
    areaM2,
    areaMissing: areaM2 !== null ? null : typeof area === 'number' ? 'noArea' : 'notFrozen',
    unitsWithoutArea: [...(s.areaBasisMissingUnits ?? [])],
    categories,
    operatingCents: sumOf('operating'),
    heatingCents: sumOf('heating'),
    notAllocableCents: sumOf('notAllocable'),
    balanceCents: sumOf('balance'),
    totalCents,
    separateHeating: (s.separateHeating?.length ?? 0) > 0,
  }
}

// ---------- Leser des eingefrorenen Stands ----------

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
const text = (v: unknown): string => (typeof v === 'string' ? v : '')
const parts = (v: unknown): LandlordPart[] | undefined => (Array.isArray(v)
  ? v.flatMap((p) => (isRecord(p) && typeof p.reason === 'string' ? [{ reason: p.reason as LandlordReason, cents: num(p.cents) }] : []))
  : undefined)

// Der eingefrorene Stand als Quelle der Auswertung, gelesen über `openFrozen` (frozenStand.ts). Fehlt ein Feld, gilt 0 bzw.
// nichts; ein Stand ohne Abrechnungen liest sich als ohne Kosten. `areaBasisM2` nur, wenn der Stand sie trägt.
export function frozenCostSourceOf(raw: unknown): CostPerAreaSource {
  const stand = openFrozen(raw)
  const s = isRecord(stand) ? stand : {}
  const landlord = isRecord(s.landlord) ? s.landlord : {}
  return {
    totalCostsCents: num(s.totalCostsCents),
    ...(typeof s.areaBasisM2 === 'number' ? { areaBasisM2: s.areaBasisM2 } : {}),
    ...(Array.isArray(s.areaBasisMissingUnits) ? { areaBasisMissingUnits: s.areaBasisMissingUnits.filter((n): n is string => typeof n === 'string') } : {}),
    separateHeating: list(s.separateHeating),
    landlord: {
      totalCents: num(landlord.totalCents),
      rows: list(landlord.rows).flatMap((r) => {
        if (!isRecord(r)) return []
        const p = parts(r.landlordParts)
        return [{ costItemId: text(r.costItemId), category: text(r.category), shareCents: num(r.shareCents), ...(p ? { landlordParts: p } : {}) }]
      }),
    },
    statements: list(s.statements).flatMap((st) => (isRecord(st)
      ? [{ rows: list(st.rows).flatMap((r) => (isRecord(r) ? [{ category: text(r.category), shareCents: num(r.shareCents) }] : [])) }]
      : [])),
  }
}

// Was frozen-leser.test.ts aus den Ständen veröffentlichter Versionen liest
export const frozenCostPerAreaOf = (raw: unknown) => costsOf(frozenCostSourceOf(raw))

// ---------- Alle Zeiträume eines Objekts ----------

const NO_COSTS: CostPerAreaSource = { totalCostsCents: 0, statements: [], landlord: { totalCents: 0, rows: [] } }

export type CostPerAreaInput = {
  property: { name: string; periodRules?: PeriodRules }
  // Die Kostenpositionen des Objekts (Zeitraum bzw. Heizperiode und Anlage) und die Heizanlagen mit ihrem Rhythmus: Eine
  // Position mit dem Schlüssel ihrer Heizperiode zählt im Zeitraum, in dem die Heizperiode endet (`settlementKeyOf`, wie die
  // Abrechnung sie einsammelt; Durchsicht #1101, 3).
  costItems: readonly { period: string; heatingPlantId?: string | null; category?: string }[]
  plants: readonly ComparedPlant[]
  closed: readonly { period: string; settlement: unknown }[]
  // Heute ('JJJJ-MM-TT'): Ein Zeitraum, der erst heute oder später endet, läuft noch.
  today: string
  // Die Abrechnung eines offenen Zeitraums, wie die Seite Abrechnung sie rechnet
  compute: (period: BillingPeriod) => CostPerAreaSource
}

// Je Zeitraum mit Kostenposition oder Abschluss die Kosten, ältester zuerst; Zeiträume ohne Kosten fehlen.
export function costPerAreaReport(input: CostPerAreaInput): CostPerAreaReport {
  const rules = rulesOf(input.property)
  const keys = settlementPeriodKeysOf(input)
  // Die Heizkosten dieser Abrechnungen, ohne getrennte Heizkostenabrechnungen (Weg d): Sie stehen hier nicht
  const heating = input.costItems.flatMap((c) => {
    const period = parsePeriodKey(c.period)
    const item = period && c.category !== undefined && groupOf(c.category) === 'heating' ? { period, category: HEATING_CATEGORY, heatingPlantId: c.heatingPlantId ?? null } : null
    return item && !settlementKeyOf(item, rules, input.plants).separate ? [item] : []
  })
  const periods = keys.flatMap((key): CostPerAreaPeriod[] => {
    const period = periodOfKey(rules, key)
    if (!period) return []
    const closed = input.closed.find((c) => c.period === key)
    const frame = { key, label: settlementPeriod(period).label, from: period.from, to: period.to, months: periodMonths(period).length, closed: closed !== undefined, running: period.to >= input.today }
    let costs: ReturnType<typeof costsOf>
    try {
      costs = costsOf(closed ? frozenCostSourceOf(closed.settlement) : input.compute(period))
    } catch (err) {
      // Integrationsdurchsicht 0.28 (S3): Ein Zeitraum, der sich nicht rechnen lässt, nennt seinen Grund, statt die ganze
      // Auswertung scheitern zu lassen (wie „Ergebnisse der Abrechnungen über die Jahre“). Nur Fehler, deren Meldung für den
      // Nutzer geschrieben ist; alles andere bleibt ein Fehler der Route.
      if (!(err instanceof NewerFrozenFormat || err instanceof TenancyStartMissing)) throw err
      return [{ ...frame, ...costsOf(NO_COSTS), areaMissing: null, problem: err.message }]
    }
    if (costs.totalCents === 0 && costs.categories.length === 0) return []
    const mismatch = heatingMismatches(heating, period.key, previousPeriod(rules, period).key, rules, input.plants).get(HEATING_CATEGORY)
    return [{ ...frame, ...costs, ...(mismatch !== undefined ? { heatingMismatch: mismatch } : {}) }]
  })
  return { propertyName: input.property.name, periods }
}

// Die Datei schreibt shared/costPerAreaCsv.ts
export { COST_PER_AREA_HEADER, costPerAreaCsv } from '../../shared/costPerAreaCsv.ts'
