// Verbilligte Vermietung nach § 21 Abs. 2 EStG (#257). Nur für die Steuerübersicht (`taxReport` in calc.ts); die
// Abrechnung an die Mieter liest nichts davon.
//
// **Die Quote** je Mietverhältnis und Kalenderjahr: Entgelt durch ortsübliche Warmmiete derselben Monate.
// - Ortsüblich ist die Kaltmiete laut Mietspiegel (jeder Wert innerhalb der Spanne) zuzüglich der nach der BetrKV
//   umlagefähigen Kosten, auch der, die der Mieter unmittelbar an Dritte zahlt (BFH, Urteil vom 22.02.2021, IX R 7/20,
//   Rz. 12 bis 14 und 21). Diesen Wert trägt der Vermieter an der Wohnung ein (`Unit.localRents`), mit Quelle und Datum.
// - **Entgelt ist die vereinbarte Kaltmiete** (BFH, IX R 7/20, Rz. 11: „Entgelt ist die vereinbarte Miete“; BFH,
//   Urteil vom 28.01.1997, IX R 88/94), also das Soll der Staffel und nicht das Gezahlte, **zuzüglich der gezahlten
//   Umlagen** (BMF-Schreiben vom 08.10.2004, BStBl I S. 933, Rz. 11: „Kaltmiete und gezahlte Umlagen“; OFD Frankfurt am
//   Main, Rundverfügung vom 17.06.2025, S 2253 A - 00115 - 0357 - St 24, Tz. 3: „Bezogen auf die vereinbarte Miete,
//   sind alle umlagefähigen Kosten in die Vergleichsberechnung einzubeziehen, die tatsächlich gezahlt worden sind“).
//   Die Umlagen nimmt Mietfuchs deshalb aus der Abrechnung des Kalenderjahres (der Anteil des Mieters an den Kosten,
//   also Vorauszahlung plus Nachzahlung oder minus Guthaben); gibt es keine Abrechnung über genau das Kalenderjahr
//   (eigener Rhythmus) oder keine für das Mietverhältnis, das Soll der Vorauszahlungen. Die Pauschale zählt immer mit
//   ihrem Soll. Welche Quelle gilt, steht an der Zeile (`chargesSource`).
// - Zahlt der Mieter umlagefähige Kosten unmittelbar an Dritte, gehören sie nach IX R 7/20, Rz. 21 und der OFD Frankfurt
//   (Tz. 3) auf beide Seiten: in die ortsübliche Warmmiete (Eintrag an der Wohnung) und ins Entgelt
//   (`Tenancy.directCharges`, Staffel je Monat, gerechnet mit derselben Monatsregel). Sie gehen nie in die
//   Werbungskosten oder die Abrechnung. Heizt der Mieter selbst und ist dort nichts eingetragen, ist die Quote nur eine
//   Untergrenze; unter der Grenze von Satz 2 kürzt Mietfuchs dann nicht, sondern sagt es (`lowerBound`).
//
// **Die Folge** (Grenzen aus dem Rechtsregister, `estg.cheap-rent`): unter der Grenze von Satz 1 werden die
// Werbungskosten der Wohnung auf den entgeltlichen Teil gekürzt; zwischen den Grenzen entscheidet nach
// Verwaltungsauffassung eine Totalüberschussprognose, die Mietfuchs nicht rechnet, also nur ein Hinweis; ab der Grenze
// von Satz 2 entgeltlich.
//
// **Welche Werbungskosten zur Wohnung gehören** (Auslegung): eine Position, die ihr direkt zugeordnet ist, ganz;
// Gebäudekosten nach dem Verhältnis der Wohnfläche über die betroffenen Einheiten (Teilnehmer, sonst das ganze Objekt),
// derselbe Maßstab wie bei teilweiser Eigennutzung (BFH, Urteil vom 24.06.2008, IX R 26/06). Gilt die Verbilligung nur
// einen Teil des Jahres (Mieterwechsel, Leerstand), wird nach Tagen gekürzt: entgeltlicher Anteil = 1 − Σ (1 − Quote) ×
// Tage / Tage des Jahres; Leerstand zählt als entgeltlich (Vermietungsabsicht). Abgeleitete Zeilen (Ausgleich beim
// Betriebsstrom, ausgezahlte CO₂-Erstattung) kürzt Mietfuchs nicht, ebenso wenig einen Abzug des Betriebsstroms beim
// Allgemeinstrom und eine Heizposition, die auch in der Stromrechnung steckt: Beide sind Ausschnitte derselben bezahlten
// Stromrechnung (#268), die mit ihrem Gewicht gekürzt wird; sonst wäre sie um den Ausschnitt zu wenig oder doppelt gekürzt
// (Durchsicht).
//
// **Kauf oder Verkauf im Jahr** (#1161, #1167): Quote und Zeitanteile zählen nur die Besitzzeit, aus dem Objekt und ohne
// neue Verteilung (ownedWindow.ts). **Der Zeitmaßstab der Quote ist eine Auslegung**: Miete, ortsübliche
// Miete und Umlagen zählen alle je Monat, ein angebrochener nach Tagen, auch wo der Anteil an der Position dem Verbrauch oder den
// Gradtagen folgt; sonst hinge die Quote bei unverändertem Mietverhältnis am Tag des Kaufs oder Verkaufs (#1330). Deshalb entscheidet
// dort der ungerundete Wert: Ein Rundungscent im Monat des Kaufs hebt oder senkt keine Quote über die Grenze. Eine Fundstelle zu
// diesem Jahr wurde nicht gefunden. Kosten nach einem Verkauf in einem früheren Jahr folgen der Quote des letzten Jahres im Besitz
// (`afterSale`).
//
// **Keine Doppelkürzung**: Die Wohnung ist vermietet und nicht selbstgenutzt, ihr Anteil am Betrag ist also nicht im
// privaten Teil. Die Kürzung wird trotzdem auf den abziehbaren Rest geklemmt, damit privat + unentgeltlich + abziehbar
// immer genau den Betrag ergeben (Invariante in invariant-steuer-verbilligt.test.ts).
//
// Rechtszahlen stehen hier nicht (law-literals.test.ts), sie kommen aus shared/law/estg.ts.
import type { CalcStep, CheapRentReport, CheapRentTenancy, CheapRentUnit, CheapRentVerdict, CostKey, LocalRentEntry, RentLedgerRow, Statement, Unit } from '../../shared/types.ts'
import { estgCheapRent } from '../../shared/law/estg.ts'
import { isEmptyWindow } from './ownedWindow.ts'
import { coversDate, createLawLog, germanDate, law, yearStart } from '../../shared/law/register.ts'
import { monthShare, rateInMonth, tenancySpan } from '../../shared/monthRate.ts'
import { days as spanDays, daysIn, type Span } from '../../shared/time/span.ts'
import { selfUsedThroughout, usageDays } from '../../shared/unitUsage.ts'

type CheapUnit = { id: string; name: string; areaM2: number; participates: boolean; selfUsed?: boolean; localRents?: LocalRentEntry[]; usageChanges?: Unit['usageChanges'] }
type CheapTenancy = { id: string; unitId: string; tenantName: string; start: string; end: string | null; heatingModel?: string; directCharges?: readonly { from: string; monthlyCents: number }[] }
type CheapItem = { id: string; description: string; key: CostKey; directUnitId?: string | null; participantUnitIds?: string[] | null; amountCents: number }

// Die Quoten des letzten Jahres im Besitz, für Kosten nach dem Verkauf.
export type LastOwned = { year: number; units: readonly CheapRentUnit[] }

export type CheapRentInput = {
  year: number
  units: readonly CheapUnit[]
  tenancies: readonly CheapTenancy[]
  ledgerRows: readonly RentLedgerRow[]
  // Bei Kauf oder Verkauf im Jahr (#1161, #1167): die Besitzzeit (ownedWindow.ts). Quote und Zeitanteile zählen nur ihre Tage,
  // die übrigen sind kein Leerstand. `to` vor `from`: kein Tag im Besitz, dann gilt `lastOwned`.
  owned?: Span
  lastOwned?: LastOwned
  // Die Mieterzeilen der Abrechnung über genau das Kalenderjahr, sonst `null`.
  statements: readonly Statement[] | null
  items: readonly CheapItem[]
  // Der abziehbare Teil einer Position nach der Aufteilung bei Eigennutzung.
  deductible: (costItemId: string) => number | undefined
  // Der Anteil eines Mietverhältnisses an einer umlagefähigen Position laut Abrechnung des Kalenderjahres, oder `null`,
  // wenn die Abrechnung ihn nicht zubucht (nicht umlagefähig, Pauschale, Inklusivmiete, keine Abrechnung über genau das
  // Kalenderjahr, Position aus einem anderen Teil). Dann gilt die Fläche (Durchsicht von PR #422, S1).
  settledShare?: (tenancyId: string, costItemId: string) => number | null
  // Die Umlagen einer Mieterzeile ohne verrechnete CO₂-Erstattung (`recurringShareCents` in calc.ts, K4); mit `owned` der
  // Teil, der auf die Besitzzeit entfällt.
  chargesOf?: (statement: Statement) => number
}
type WorkUnit = CheapRentUnit & { unpaid: number; splits: { tenancyId: string; tenantName: string; rate: number; days: number }[] }
export type CheapRentCut = { cents: number; steps: CalcStep[] }

const pad = (n: number): string => String(n).padStart(2, '0')
const fmtCents = (cents: number): string => `${(cents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`
const fmtNum = (n: number): string => n.toLocaleString('de-DE', { maximumFractionDigits: 2 })
const fmtPct = (x: number): string => `${(x * 100).toLocaleString('de-DE', { maximumFractionDigits: 2 })} %`
const roundHalfAway = (x: number): number => (Math.sign(x) * Math.round(Math.abs(x))) || 0
// Die Quote in Prozent auf zwei Stellen **abgeschnitten** (Durchsicht S3): 49,999 % ist unter 50 % und soll nicht als
// „50 %“ dastehen. Die kleine Zugabe fängt Gleitkommareste wie 0,66 × 10.000 = 6.600,000…1 ab, nach unten wie oben.
const floor2 = (q: number): number => Math.floor(q * 10000 + 1e-9) / 100

// Das Soll der Zeile in der Besitzzeit: ihre Monate, ein angebrochener nach Tagen. `exactCents` ist die Summe ohne Runden.
type SollFields = Pick<RentLedgerRow, 'baseRentYearCents' | 'parkingRentYearCents' | 'prepaymentYearCents' | 'heatingPrepaymentYearCents' | 'flatRateYearCents'>
type LedgerMonth = RentLedgerRow['months'][number]
function sollWithin(row: RentLedgerRow, t: CheapTenancy, own: { start: string; end: string | null }, year: number, prepayments: boolean): SollFields & { exactCents: number } {
  const parts = row.months.map((m) => {
    const month = `${year}-${pad(m.month)}`
    const [all, inside] = [monthShare(t, month).days, monthShare(own, month).days]
    return { m, part: all === 0 ? 0 : inside / all }
  })
  const sum = (of: (m: LedgerMonth) => number): number => parts.reduce((a, { m, part }) => a + roundHalfAway(of(m) * part), 0)
  return {
    baseRentYearCents: sum((m) => m.baseRentCents), prepaymentYearCents: sum((m) => m.prepaymentCents), flatRateYearCents: sum((m) => m.flatRateCents),
    ...(row.parkingRentYearCents !== undefined ? { parkingRentYearCents: sum((m) => m.parkingRentCents ?? 0) } : {}),
    ...(row.heatingPrepaymentYearCents !== undefined ? { heatingPrepaymentYearCents: sum((m) => m.heatingPrepaymentCents ?? 0) } : {}),
    exactCents: parts.reduce((a, { m, part }) => a + part * (m.baseRentCents + (m.parkingRentCents ?? 0) + m.flatRateCents
      + (prepayments ? m.prepaymentCents + (m.heatingPrepaymentCents ?? 0) : 0)), 0),
  }
}

export function cheapRentOf(input: CheapRentInput): { report: CheapRentReport; cuts: Map<string, CheapRentCut> } | null {
  const { year } = input
  // Jede Wohnung, die nicht selbst genutzt wird, auch eine vermietete außerhalb der Abrechnungseinheit (Durchsicht K3):
  // Ob sie vermietet ist, sagen ihre Mietverhältnisse im Jahr, nicht das Kennzeichen der Abrechnung.
  // Mit Nutzungswechsel (#259): ausgenommen ist nur eine Wohnung, die an jedem Tag des Jahres selbstgenutzt ist.
  const from = yearStart(year)
  const to = `${year}-12-31`
  const checked = input.units.filter((u) => !selfUsedThroughout(u, from, to) && (u.localRents ?? []).length > 0)
  if (checked.length === 0) return null
  const cuts = new Map<string, CheapRentCut>()
  if (!coversDate(estgCheapRent, yearStart(year))) return { report: { law: null, units: [] }, cuts }
  const version = estgCheapRent.versions.find((v) => (v.validFrom ?? '') <= from && (v.validTo ?? '9999') >= from)
  const limits = law(estgCheapRent, { period: { from, to } }, createLawLog())
  // Die Tage des Jahres, bei Kauf oder Verkauf nur die der Besitzzeit
  const owned = input.owned ?? { from, to }
  if (isEmptyWindow(owned)) return afterSale(input, checked, { split: limits.split, paid: limits.paid, cite: version?.source.cite ?? estgCheapRent.norm, text: estgCheapRent.describe(limits) })
  const ownedDays = spanDays(owned)
  const rowOf = new Map(input.ledgerRows.map((r) => [r.tenancyId, r]))

  // Je Wohnung die Mietverhältnisse des Jahres und daraus der entgeltliche Anteil.
  const units: WorkUnit[] = checked.map((u) => {
    const schedule = u.localRents ?? []
    const tenancies: CheapRentTenancy[] = []
    const splits: { tenancyId: string; tenantName: string; rate: number; days: number }[] = []
    let unpaid = 0
    for (const t of input.tenancies.filter((x) => x.unitId === u.id)) {
      const row = rowOf.get(t.id)
      if (!row) continue
      // Das Mietverhältnis in der Besitzzeit: Ein Beginn am Kauftag und einer davor ergeben dasselbe.
      // Ein leerer Auszug ('') ist offen, dieselbe Lesart wie in der Abrechnung (`tenancySpan`). Im Betrieb kommt '' nicht bis
      // hierher, readableDays.ts macht daraus beim Lesen „läuft“.
      const end = t.end === '' ? null : t.end
      const own = input.owned ? { start: t.start > owned.from ? t.start : owned.from, end: end !== null && end < owned.to ? end : owned.to } : { start: t.start, end }
      if (own.end !== null && own.end < own.start) continue
      const statement = input.statements?.find((s) => s.tenancyId === t.id && s.scope !== 'heating')
      const exact = input.owned ? sollWithin(row, t, own, year, statement === undefined) : null
      const soll = exact ?? row
      const missingMonths: number[] = []
      let comparisonCents = 0
      // Vom Mieter unmittelbar an Dritte gezahlte Kosten (#257): dieselbe Monatsregel wie die Staffeln.
      let directChargesCents = 0
      // Ortsüblich und unmittelbar Gezahltes ohne Runden im angebrochenen Monat, nur bei Kauf oder Verkauf
      let [comparisonExact, directExact] = [0, 0]
      for (let m = 1; m <= 12; m++) {
        const mm = `${year}-${pad(m)}`
        if (monthShare(own, mm).days === 0) continue
        if (!schedule.some((e) => e.from <= mm)) missingMonths.push(m)
        comparisonCents += rateInMonth(schedule, own, mm)
        directChargesCents += rateInMonth(t.directCharges ?? [], own, mm)
        const part = monthShare(own, mm).days / monthShare(t, mm).days
        comparisonExact += rateInMonth(schedule, t, mm) * part
        directExact += rateInMonth(t.directCharges ?? [], t, mm) * part
      }
      const chargesSource = statement ? 'settlement' as const : 'soll' as const
      const settledCharges = statement ? (input.chargesOf ? input.chargesOf(statement) : statement.totalShareCents) : 0
      const chargesCents = (statement ? Math.round(settledCharges) : soll.prepaymentYearCents + (soll.heatingPrepaymentYearCents ?? 0)) + soll.flatRateYearCents
      // Der Stellplatz als eigener Posten (#829) gehört zum Entgelt wie in einer Kaltmiete, die ihn einschließt; die
      // ortsübliche Miete ist dann die einer Wohnung mit Stellplatz (Auslegung, im Lexikon genannt).
      const entgeltCents = soll.baseRentYearCents + (soll.parkingRentYearCents ?? 0) + chargesCents + directChargesCents
      // Tage in einer Zeit der Eigennutzung zählen nicht (#259): Dort ist die Wohnung privat und nicht vermietet.
      const tFrom = own.start > from ? own.start : from
      const tTo = own.end !== null && own.end < to ? own.end : to
      const days = daysIn(tenancySpan(own), { from, to }) - (tFrom <= tTo ? usageDays(u, tFrom, tTo).eigen : 0)
      const complete = missingMonths.length === 0 && comparisonCents > 0
      const quote = complete ? entgeltCents / comparisonCents : null
      // In ganzen Cent verglichen, nicht über die Gleitkommaquote: 594 € von 900 € sind genau die Grenze. Bei Kauf oder Verkauf im
      // Jahr ohne Runden (#1330), dort fängt der kleine Abzug die Gleitkommareste.
      const entgeltExact = (exact?.exactCents ?? 0) + settledCharges + directExact
      const below = (percent: number): boolean => (exact ? entgeltExact * 100 < percent * comparisonExact - 1e-3 : entgeltCents * 100 < percent * comparisonCents)
      let verdict: CheapRentVerdict
      if (quote === null) verdict = 'incomplete'
      // Heizt der Mieter selbst und ist nichts eingetragen, fehlt der Teil, den er dem Versorger zahlt; mit Eintrag wird
      // normal gerechnet (Entscheidung in PR #422).
      else if (t.heatingModel === 'selfSupply' && (t.directCharges ?? []).length === 0 && below(limits.paid)) verdict = 'lowerBound'
      else if (below(limits.split)) verdict = 'split'
      else if (below(limits.paid)) verdict = 'forecast'
      else verdict = 'paid'
      if (verdict === 'split' && quote !== null) {
        const rate = 1 - Math.max(0, quote)
        unpaid += rate * days / ownedDays
        splits.push({ tenancyId: t.id, tenantName: t.tenantName, rate, days })
      }
      tenancies.push({
        tenancyId: t.id, tenantName: t.tenantName, days, baseRentCents: soll.baseRentYearCents,
        ...(soll.parkingRentYearCents !== undefined ? { parkingRentCents: soll.parkingRentYearCents } : {}), chargesCents, chargesSource,
        directChargesCents, entgeltCents, comparisonCents, quotePercent: quote === null ? null : floor2(exact ? entgeltExact / comparisonExact : quote), verdict, missingMonths,
      })
    }
    const sources = schedule.filter((e) => e.from <= `${year}-12` && !schedule.some((o) => o.from > e.from && o.from <= `${year}-01`))
    // Überschneiden sich zwei Mietverhältnisse (#204, ein Fehler der Erfassung), könnten die Tage zusammen mehr als das
    // Jahr ergeben; mehr als alles ist nicht unentgeltlich.
    unpaid = Math.min(1, unpaid)
    return { unitId: u.id, unitName: u.name, paidFactor: 1 - unpaid, gratuitousCents: 0, unallocated: [], tenancies, sources, unpaid, splits }
  })

  cutItems(input, units, ownedDays, cuts, (item) => (input.owned
    ? [{ label: 'Besitzzeit', value: `Kauf oder Verkauf im Jahr: Gerechnet ist mit der Zeit vom ${germanDate(owned.from)} bis ${germanDate(owned.to)}.${item.key === 'amounts' ? ' Die Einzelbeträge gelten dabei für den Leistungszeitraum der Position, ohne Angabe für das ganze Jahr.' : ''}`, term: 'cheapRent' }]
    : []))

  return {
    report: {
      law: { split: limits.split, paid: limits.paid, cite: version?.source.cite ?? estgCheapRent.norm, text: estgCheapRent.describe(limits) },
      units: units.map(({ unpaid: _, splits: __, ...u }) => u),
      ...(input.owned ? { owned } : {}),
    },
    cuts,
  }
}

function cutItems(input: CheapRentInput, units: readonly WorkUnit[], ownedDays: number, cuts: Map<string, CheapRentCut>, notes: (item: CheapItem) => CalcStep[]): void {
  // Die Kürzung je Position. Umlagefähiges, das die Abrechnung dem Mietverhältnis zubucht: sein Anteil laut Abrechnung ×
  // (1 − Quote); der Anteil deckt schon nur seine Tage (Durchsicht S1: Einzelbeträge, Verbrauch, Personen folgen so ihrem
  // Schlüssel). Sonst: Betrag × Gewicht der Wohnung (direkt 1, sonst Fläche) × (1 − Quote) × Tage / Tage des Jahres.
  const reduced = units.filter((u) => u.unpaid > 0)
  for (const item of input.items) {
    const raws: { unit: WorkUnit; raw: number; why: string; leer: boolean }[] = []
    for (const u of reduced) {
      const unit = input.units.find((x) => x.id === u.unitId)
      if (!unit) continue
      const settled = u.splits.map((t) => ({ t, share: input.settledShare ? input.settledShare(t.tenancyId, item.id) : null }))
      const unsettled = settled.filter((x) => x.share === null)
      for (const { t, share } of settled) {
        if (share !== null && share !== 0) raws.push({ unit: u, raw: share * t.rate, why: `${fmtCents(share)} Anteil ${t.tenantName} laut Abrechnung × ${fmtPct(t.rate)}`, leer: false })
      }
      if (unsettled.length === 0) continue
      const rate = Math.min(1, unsettled.reduce((a, x) => a + x.t.rate * x.t.days / ownedDays, 0))
      const leer = unsettled.reduce((a, x) => a + x.t.days, 0) < ownedDays
      if (item.key === 'direct' && item.directUnitId) {
        if (item.directUnitId === unit.id) raws.push({ unit: u, raw: item.amountCents * rate, why: `${fmtCents(item.amountCents)} direkt ${unit.name} × ${fmtPct(rate)}`, leer })
        continue
      }
      const affected = item.participantUnitIds ? input.units.filter((x) => item.participantUnitIds?.includes(x.id)) : input.units
      if (!affected.some((x) => x.id === unit.id)) continue
      const area = affected.reduce((a, x) => a + (x.areaM2 || 0), 0)
      if (!(unit.areaM2 > 0) || !(area > 0)) {
        u.unallocated.push({ costItemId: item.id, description: item.description })
        continue
      }
      raws.push({ unit: u, raw: (item.amountCents * unit.areaM2 / area) * rate, why: `${fmtCents(item.amountCents)} × ${fmtNum(unit.areaM2)}/${fmtNum(area)} m² (${unit.name}) × ${fmtPct(rate)}`, leer })
    }
    if (raws.length === 0) continue
    const deductible = input.deductible(item.id) ?? item.amountCents
    let cents = roundHalfAway(raws.reduce((a, r) => a + r.raw, 0))
    cents = deductible >= 0 ? Math.min(Math.max(cents, 0), deductible) : Math.max(Math.min(cents, 0), deductible)
    if (cents === 0) continue
    // Auf die Wohnungen nach ihrem Anteil, der Rest an die letzte; nur für die Summe je Wohnung.
    const total = raws.reduce((a, r) => a + r.raw, 0)
    let left = cents
    raws.forEach((r, i) => {
      const part = i === raws.length - 1 ? left : roundHalfAway(cents * r.raw / total)
      r.unit.gratuitousCents += part
      left -= part
    })
    cuts.set(item.id, {
      cents,
      steps: [
        ...raws.map((r) => ({ label: 'Verbilligte Vermietung', value: `${r.why} = ${fmtCents(roundHalfAway(r.raw))} unentgeltlich (§ 21 Abs. 2 EStG)`, term: 'cheapRent' as const })),
        ...(raws.some((r) => r.leer) ? [{ label: 'Hinweis', value: 'Tage ohne verbilligtes Mietverhältnis, auch Leerstand, zählen als entgeltlich; das ist eine Auslegung von Mietfuchs.', term: 'cheapRent' as const }] : []),
        ...notes(item),
        { label: 'unentgeltlicher Teil, nicht abziehbar', value: fmtCents(cents), term: 'cheapRent' as const },
      ],
    })
  }
}

// Kein Tag im Besitz (verkauft am 01.01. oder früher, #1161): Die Kosten gehören zur Vermietung davor und werden mit dem
// entgeltlichen Anteil jenes Jahres gekürzt. Fehlt er, bleibt es ungekürzt, und der Bericht sagt es (`quoteYear: null`).
function afterSale(input: CheapRentInput, checked: readonly CheapUnit[], law: NonNullable<CheapRentReport['law']>): { report: CheapRentReport; cuts: Map<string, CheapRentCut> } {
  const cuts = new Map<string, CheapRentCut>()
  const last = input.lastOwned
  const units = checked.map((u): WorkUnit => {
    const before = last?.units.find((x) => x.unitId === u.id)
    const unpaid = before ? 1 - before.paidFactor : 0
    return {
      unitId: u.id, unitName: u.name, paidFactor: 1 - unpaid, gratuitousCents: 0, unallocated: [], tenancies: before?.tenancies ?? [], sources: before?.sources ?? [],
      unpaid, splits: unpaid > 0 ? [{ tenancyId: '', tenantName: '', rate: unpaid, days: 1 }] : [],
    }
  })
  cutItems(input, units, 1, cuts, () => [{ label: 'Besitzzeit', value: `Das Objekt war schon verkauft oder übertragen: Gekürzt ist mit der Quote aus ${last?.year}, dem letzten Jahr Ihres Besitzes. Das ist eine Auslegung von Mietfuchs.`, term: 'cheapRent' }])
  return { report: { law, units: units.map(({ unpaid: _, splits: __, ...u }) => u), quoteYear: last?.year ?? null }, cuts }
}
