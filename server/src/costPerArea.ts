// Auswertung „Betriebskosten je m² im Verlauf“ (#1101, Entwurf docs/superpowers/specs/2026-12-21-auswertungen-design.md):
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
import { CATEGORIES, isNotAllocable } from '../../shared/categories.ts'
import { compareName } from '../../shared/compareName.ts'
import { isCarry, settlementTotals } from '../../shared/settlementTotals.ts'
import { parsePeriodKey, periodMonths, periodOfKey, rulesOf, settlementPeriod } from '../../shared/period.ts'
import { settlementKeyOf, type PlantWay } from '../../shared/heatingPeriod.ts'
import type { BillingPeriod, LandlordPart, LandlordReason, PeriodKey, PeriodRules } from '../../shared/types.ts'
import { GROUP_LABEL, RUNNING_STATE, balanceNote, changeOf, perM2ChangeOf, perM2Cents, percentText, periodNotes, type CostPerAreaCategory, type CostPerAreaGroup, type CostPerAreaPeriod, type CostPerAreaReport } from '../../shared/costPerArea.ts'
import { CO2_REFUND_CATEGORY } from './calc.ts'
import { NewerFrozenFormat, openFrozen } from './frozenStand.ts'
import { TenancyStartMissing } from './snapshot.ts'
import { euro, textField } from './taxReceipts.ts'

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

const ORDER = new Map<string, number>(CATEGORIES.map((c, i) => [c, i]))
const GROUP_ORDER: Record<CostPerAreaGroup, number> = { operating: 0, heating: 1, notAllocable: 2, balance: 3 }
const byCategory = (a: CostPerAreaCategory, b: CostPerAreaCategory): number =>
  GROUP_ORDER[a.group] - GROUP_ORDER[b.group] || (ORDER.get(a.category) ?? CATEGORIES.length) - (ORDER.get(b.category) ?? CATEGORIES.length) || compareName(a.category, b.category)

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
  costItems: readonly { period: string; heatingPlantId?: string | null }[]
  plants: readonly (PlantWay & { id: string })[]
  closed: readonly { period: string; settlement: unknown }[]
  // Heute ('JJJJ-MM-TT'): Ein Zeitraum, der erst heute oder später endet, läuft noch.
  today: string
  // Die Abrechnung eines offenen Zeitraums, wie die Seite Abrechnung sie rechnet
  compute: (period: BillingPeriod) => CostPerAreaSource
}

// Je Zeitraum mit Kostenposition oder Abschluss die Kosten, ältester zuerst; Zeiträume ohne Kosten fehlen.
export function costPerAreaReport(input: CostPerAreaInput): CostPerAreaReport {
  const rules = rulesOf(input.property)
  const costPeriods = input.costItems.flatMap((c) => {
    const period = parsePeriodKey(c.period)
    return period ? [settlementKeyOf({ period, heatingPlantId: c.heatingPlantId ?? null }, rules, input.plants).key] : []
  })
  const keys = [...new Set<string>([...costPeriods, ...input.closed.map((c) => c.period)])].flatMap((k): PeriodKey[] => { const key = parsePeriodKey(k); return key ? [key] : [] }).sort()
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
    return [{ ...frame, ...costs }]
  })
  return { propertyName: input.property.name, periods }
}

// ---------- CSV ----------

// BOM, Semikolon, deutsche Zahlen, Formelschutz wie die übrigen Dateien. Je Zeitraum eine Zeile je Kostenart, dann die
// Summen der Teile und die Gesamtkosten; je m² nur bei den Betriebskosten. Die Veränderung ist die des Betrags, bei der Summe
// der Betriebskosten die des Betrags je m² (ohne Fläche in beiden Zeiträumen keine).
export const COST_PER_AREA_HEADER = 'Zeitraum;von;bis;Stand;Teil;Kostenart;Betrag (EUR);Fläche (m²);je m² (EUR);Veränderung zum vorigen Zeitraum (%);Hinweis'
const area = (m2: number | null): string => (m2 === null ? '' : m2.toFixed(2).replace('.', ','))
const percent = (p: number | null): string => percentText(p).replace(/ %$/, '').replace(/^\+/, '')
export function costPerAreaCsv(report: CostPerAreaReport): string {
  const lines = [COST_PER_AREA_HEADER]
  report.periods.forEach((p, i) => {
    const prev = report.periods[i - 1]
    const head = [textField(p.label), p.from, p.to, p.closed ? 'abgeschlossen' : p.running ? RUNNING_STATE : 'offen']
    const note = periodNotes(prev, p).join(' ')
    if (p.problem !== undefined) {
      lines.push([...head, '', '', '', '', '', '', textField(note)].join(';'))
      return
    }
    const line = (group: string, category: string, cents: number, perM2: number | null, change: number | null, hint = '') =>
      lines.push([...head, textField(group), textField(category), euro(cents), area(p.areaM2), perM2 === null ? '' : euro(perM2), percent(change), textField(hint)].join(';'))
    for (const c of p.categories) {
      const pick = (x: CostPerAreaPeriod) => x.categories.find((y) => y.category === c.category)?.cents ?? 0
      if (c.group === 'balance') line(GROUP_LABEL.balance, c.category, c.cents, null, null, balanceNote(c.cents))
      else line(GROUP_LABEL[c.group], c.category, c.cents, c.group === 'operating' ? perM2Cents(c.cents, p.areaM2) : null, changeOf(prev, p, pick))
    }
    line(GROUP_LABEL.operating, 'Summe', p.operatingCents, perM2Cents(p.operatingCents, p.areaM2), perM2ChangeOf(prev, p))
    if (p.heatingCents !== 0) line(GROUP_LABEL.heating, 'Summe', p.heatingCents, null, changeOf(prev, p, (x) => x.heatingCents))
    if (p.notAllocableCents !== 0) line(GROUP_LABEL.notAllocable, 'Summe', p.notAllocableCents, null, changeOf(prev, p, (x) => x.notAllocableCents))
    line('Gesamtkosten', '', p.totalCents, null, changeOf(prev, p, (x) => x.totalCents), note)
  })
  return `\ufeff${lines.join('\r\n')}\r\n`
}
