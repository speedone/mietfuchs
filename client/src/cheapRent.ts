// Die ortsübliche Warmmiete einer Wohnung und die Auskunft zur verbilligten Vermietung (§ 21 Abs. 2 EStG, #257),
// ohne DOM. Gerechnet wird auf dem Server (server/src/cheapRent.ts); hier stehen das Formular des Seitenfensters und
// die Sätze zur Quote. Die Grenzen kommen mit dem Bericht aus dem Rechtsregister und stehen hier nicht als Zahl.
import { fmtDate, fmtEuro, parseEuro } from './api'
import { MONTH_NAMES, monthLabel, parseMonthText } from './monthText'
import type { Problem } from './formProblems'
import type { CheapRentReport, CheapRentTenancy, CheapRentUnit, LocalRentEntry, PrepaymentEntry, Tenancy, Unit } from './types'

export type LocalRentForm = {
  unitId: string
  // Der Monat des Eintrags, den das Fenster bearbeitet; leer beim Anlegen.
  originalFrom: string
  from: string
  amount: string
  source: string
  sourceDate: string
}
export type LocalRentField = 'unitId' | 'from' | 'amount' | 'source' | 'sourceDate'

const centsText = (cents: number): string => (cents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export const emptyLocalRentForm = (unitId: string, year: number): LocalRentForm => ({
  unitId, originalFrom: '', from: `${year}-01`, amount: '', source: '', sourceDate: '',
})
export const localRentToForm = (unitId: string, e: LocalRentEntry): LocalRentForm => ({
  unitId, originalFrom: e.from, from: e.from, amount: centsText(e.monthlyCents), source: e.source, sourceDate: e.sourceDate,
})

// Die Wohnungen, an denen sich eine ortsübliche Miete eintragen lässt: alle, die nicht selbst genutzt werden, auch eine
// vermietete außerhalb der Abrechnungseinheit (Durchsicht von PR #422, K3). Ob sie im Jahr vermietet ist, sagen ihre
// Mietverhältnisse; das rechnet der Server.
export const rentedUnits = (units: readonly Unit[]): Unit[] => units.filter((u) => !(u.selfUsed && !u.participates))

// Ein Anteil (0 bis 1) in Prozent auf zwei Stellen **abgeschnitten** (Durchsicht S3), wie die Quote vom Server.
export const percentText = (share: number): string => `${(Math.floor(share * 10000 + 1e-9) / 100).toLocaleString('de-DE', { maximumFractionDigits: 2 })} %`

// Alle Angaben auf einmal, je mit Feld; danach die ganze neue Staffel der Wohnung. Ein Eintrag zum selben Monat wird
// ersetzt, beim Bearbeiten fällt der bisherige Monat weg, wenn er geändert wurde.
export function buildLocalRents(form: LocalRentForm, units: readonly Unit[]): { problems: Problem<LocalRentField>[] } | { unitId: string; localRents: LocalRentEntry[] } {
  const problems: Problem<LocalRentField>[] = []
  const unit = units.find((u) => u.id === form.unitId)
  if (!unit) problems.push({ field: 'unitId', short: 'Wohnung fehlt', text: 'Ortsübliche Miete: Wählen Sie die Wohnung.' })
  const month = parseMonthText(form.from)
  if (!form.from.trim()) problems.push({ field: 'from', short: 'Monat fehlt', text: 'Ab Monat: Geben Sie den Monat an, ab dem der Wert gilt, etwa 01.2025.' })
  else if (month.kind !== 'month') problems.push({ field: 'from', short: 'Kein Monat', text: 'Ab Monat: Geben Sie den Monat als Monat und Jahr an, etwa 01.2025.' })
  const cents = parseEuro(form.amount)
  if (!form.amount.trim()) problems.push({ field: 'amount', short: 'Betrag fehlt', text: 'Ortsübliche Warmmiete: Geben Sie den Betrag im Monat ein, Kaltmiete laut Mietspiegel und umlagefähige Kosten.' })
  else if (cents === null || cents <= 0) problems.push({ field: 'amount', short: 'Kein Betrag', text: 'Ortsübliche Warmmiete: Geben Sie einen Betrag über 0 € ein, etwa 900,00.' })
  if (!form.source.trim()) problems.push({ field: 'source', short: 'Quelle fehlt', text: 'Quelle: Nennen Sie, woher der Wert stammt, etwa „Mietspiegel Musterstadt 2025, 7,10 bis 8,40 €/m²“.' })
  if (!form.sourceDate) problems.push({ field: 'sourceDate', short: 'Datum fehlt', text: 'Stand der Quelle: Geben Sie das Datum der Quelle an.' })
  if (problems.length > 0 || !unit || month.kind !== 'month' || cents === null) return { problems }
  const entry: LocalRentEntry = { from: month.key, monthlyCents: cents, source: form.source.trim(), sourceDate: form.sourceDate }
  const rest = (unit.localRents ?? []).filter((e) => e.from !== entry.from && e.from !== form.originalFrom)
  return { unitId: unit.id, localRents: [...rest, entry].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0)) }
}

export const withoutLocalRent = (unit: Unit, from: string): LocalRentEntry[] => (unit.localRents ?? []).filter((e) => e.from !== from)

// ---------- Direkt an Dritte gezahlte Kosten (#257, Entscheidung in PR #422) ----------
//
// Am Mietverhältnis als Staffel je Monat (`Tenancy.directCharges`), denn die Quote rechnet je Monat des Mietverhältnisses
// und der Betrag ändert sich mit Abschlägen und Verträgen; eingetragen in derselben Karte wie die ortsübliche Miete,
// gleich neben der Quote, auf die er wirkt. Er geht nur ins Entgelt, nie in Werbungskosten, Mietkonto oder Abrechnung.
export type DirectChargeForm = { tenancyId: string; originalFrom: string; from: string; amount: string }
export type DirectChargeField = 'from' | 'amount'

export const emptyDirectChargeForm = (tenancyId: string, from: string): DirectChargeForm => ({ tenancyId, originalFrom: '', from, amount: '' })
export const directChargeToForm = (tenancyId: string, e: PrepaymentEntry): DirectChargeForm => ({ tenancyId, originalFrom: e.from, from: e.from, amount: centsText(e.monthlyCents) })

export function buildDirectCharges(form: DirectChargeForm, tenancies: readonly Tenancy[]): { problems: Problem<DirectChargeField>[] } | { tenancyId: string; directCharges: PrepaymentEntry[] } {
  const problems: Problem<DirectChargeField>[] = []
  const month = parseMonthText(form.from)
  if (!form.from.trim()) problems.push({ field: 'from', short: 'Monat fehlt', text: 'Ab Monat: Geben Sie den Monat an, ab dem der Betrag gilt, etwa 01.2025.' })
  else if (month.kind !== 'month') problems.push({ field: 'from', short: 'Kein Monat', text: 'Ab Monat: Geben Sie den Monat als Monat und Jahr an, etwa 01.2025.' })
  const cents = parseEuro(form.amount)
  if (!form.amount.trim()) problems.push({ field: 'amount', short: 'Betrag fehlt', text: 'Direkt gezahlt im Monat: Geben Sie den Betrag ein, den der Mieter selbst an Versorger oder Gemeinde zahlt, etwa 150,00.' })
  else if (cents === null || cents < 0) problems.push({ field: 'amount', short: 'Kein Betrag', text: 'Direkt gezahlt im Monat: Geben Sie einen Betrag von 0 € oder mehr ein.' })
  const tenancy = tenancies.find((t) => t.id === form.tenancyId)
  if (!tenancy) problems.push({ text: 'Das Mietverhältnis gibt es nicht mehr. Bitte laden Sie die Seite neu.' })
  if (problems.length > 0 || !tenancy || month.kind !== 'month' || cents === null) return { problems }
  const rest = (tenancy.directCharges ?? []).filter((e) => e.from !== month.key && e.from !== form.originalFrom)
  return { tenancyId: tenancy.id, directCharges: [...rest, { from: month.key, monthlyCents: cents }].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0)) }
}

export const withoutDirectCharge = (t: Tenancy, from: string): PrepaymentEntry[] => (t.directCharges ?? []).filter((e) => e.from !== from)
export const directChargeLine = (e: PrepaymentEntry): string => `ab ${monthLabel(e.from)}: ${fmtEuro(e.monthlyCents)} im Monat direkt an Dritte gezahlt`

export const localRentLine = (e: LocalRentEntry): string =>
  `ab ${monthLabel(e.from)}: ${fmtEuro(e.monthlyCents)} im Monat, ${e.source}, Stand ${fmtDate(e.sourceDate)}`

// Kauf oder Verkauf (#1161, #1167): für welche Zeit Quote und Kürzung gelten; `null` im gewöhnlichen Jahr.
export function ownedText(r: CheapRentReport, year: number): string | null {
  if (r.owned) return `Kauf oder Verkauf im Jahr: Quote und Kürzung gelten für die Zeit Ihres Besitzes, ${fmtDate(r.owned.from)} bis ${fmtDate(r.owned.to)}.`
  if (r.quoteYear === undefined) return null
  if (r.quoteYear === null && r.units.some((u) => u.gratuitousCents !== 0)) {
    return `Das Objekt gehört Ihnen ${year} nicht mehr, und eine Quote aus dem letzten Jahr Ihres Besitzes gibt es nicht. Gekürzt sind nur die Anteile von Mietverhältnissen, für die eine Quote feststeht; klären Sie die übrigen mit Ihrem Steuerberater.`
  }
  return r.quoteYear === null
    ? `Das Objekt gehört Ihnen ${year} nicht mehr, und eine Quote aus dem letzten Jahr Ihres Besitzes gibt es nicht. Mietfuchs kürzt die Kosten ${year} deshalb nicht; war die Wohnung verbilligt vermietet, klären Sie die Kürzung mit Ihrem Steuerberater.`
    : `Das Objekt gehört Ihnen ${year} nicht mehr. Für Kosten, die Sie noch zahlen, gilt die Quote aus ${r.quoteYear}, dem letzten Jahr Ihres Besitzes${r.units.some((u) => u.earlier) ? '; für ein Mietverhältnis, das es dann nicht mehr gab, die seines Jahres' : ''}.`
}

// Welche Wohnungen eine Karte bekommen: auch eine ohne Mietverhältnis im Steuerjahr, wenn von einem früheren etwas gekürzt ist oder ein Hinweis steht (#1604).
export const cheapRentCards = (r: CheapRentReport): CheapRentUnit[] => r.units.filter((u) => (u.tenancies.length > 0 && r.quoteYear !== null) || u.gratuitousCents !== 0 || (u.notes ?? []).length > 0)

// Was gekürzt ist, je Satz: der Teil des Steuerjahrs mit seiner Quote, der Teil früherer oder späterer Mietverhältnisse mit ihrer (#1604). Die Abschreibung
// gehört zum Steuerjahr, die Quote eines anderen Jahres gilt für sie nicht.
export function cutTexts(u: CheapRentUnit, r: CheapRentReport, year: number): string[] {
  if (u.gratuitousCents === 0) return []
  const again = 'die Spalte „abziehbar“ zeigt sie schon gekürzt, bitte nicht ein zweites Mal kürzen.'
  const rest = 'Die Abschreibung der Wohnung und Schuldzinsen, die nicht unter den Kosten stehen,'
  const same = `${rest} kürzen Sie nach derselben Quote.`
  const earlier = u.earlier ?? []
  if (earlier.length === 0) return [`${fmtEuro(u.gratuitousCents)} der Werbungskosten dieser Wohnung sind als unentgeltlicher Teil nicht abziehbar (entgeltlich ${percentText(u.paidFactor)}); ${again} ${same}`]
  const now = u.gratuitousCents - earlier.reduce((a, e) => a + e.gratuitousCents, 0)
  const quoteYear = r.quoteYear ?? year
  return [
    `${fmtEuro(u.gratuitousCents)} der Werbungskosten dieser Wohnung sind als unentgeltlicher Teil nicht abziehbar; ${again}`,
    ...earlier.map((e) => `Davon ${fmtEuro(e.gratuitousCents)} für ${e.tenantName}: Dieser Teil der Kosten entfällt auf ein Mietverhältnis, das es ${quoteYear} nicht gab. Für ihn gilt die Quote aus ${e.year}${e.quotePercent === null ? '' : `, ${e.quotePercent.toLocaleString('de-DE', { maximumFractionDigits: 2 })} %`}.`),
    ...(now !== 0 ? [`Davon ${fmtEuro(now)} für die Mietverhältnisse von ${quoteYear} (entgeltlich ${percentText(u.paidFactor)}).`] : []),
    ...(r.quoteYear !== undefined ? [] : [u.paidFactor < 1
      ? `${rest} kürzen Sie nur nach der Quote von ${year} (entgeltlich ${percentText(u.paidFactor)}).`
      : `${rest} kürzen Sie nicht nach der Quote eines anderen Jahres; für sie zählen nur die Mietverhältnisse von ${year}.`]),
  ]
}

// Zeit, für die die Abrechnung dem Mieter keine Umlagen zuteilt (#1423): außerhalb der Abrechnung, auch die Zeit danach (#1452). Vereinbarte
// Vorauszahlungen zählen dort von selbst; hierher kommt nur, wer keine hat.
type Unbilled = NonNullable<CheapRentTenancy['unbilled']>
const unbilledText = (spans: Unbilled): string =>
  `Vom ${spans.map((r) => `${fmtDate(r.from)} bis ${fmtDate(r.to)}`).join(' und vom ')} fehlen die Umlagen: Die Abrechnung führt die Wohnung dort nicht, und Vorauszahlungen sind nicht vereinbart.`
const ENTER_UNBILLED = (spans: Unbilled): string =>
  `Tragen Sie unter „Direkt gezahlte Kosten“ ab ${spans.map((r) => monthLabel(r.from.slice(0, 7))).join(' und ab ')} ein, was der Mieter dann im Monat an umlagefähigen Kosten gezahlt hat, gleich an wen, oder 0 €`
// Ungekürzt heißt: Die Übersicht zieht womöglich zu viel ab. Das steht vor der Anleitung.
const NOT_CUT = 'Die Quote ist deshalb nur eine Untergrenze. Bis Sie das eintragen, kürzt Mietfuchs nicht, und Sie ziehen womöglich zu viel ab.'
const enterHeating = (from: string): string => `Der Mieter heizt außerdem selbst: Tragen Sie dort auch ab ${monthLabel(from)} ein, was er im Monat unmittelbar an den Versorger zahlt, oder 0 €.`
// Ein Betrag gilt, bis ein neuer beginnt: Endet die Zeit im Jahr, zählte er sonst neben der Abrechnung weiter.
const endUnbilled = (spans: Unbilled): string => {
  const months = spans.flatMap((r) => (r.until ? [monthLabel(r.until)] : []))
  return months.length === 0 ? '' : ` Der Betrag läuft sonst weiter: Tragen Sie ab ${months.join(' und ab ')} ein, was er dann noch direkt an Dritte zahlt, oder 0 €.`
}
// Der Monat, ab dem ein neuer Eintrag im Formular beginnt: der, den der Satz verlangt, sonst Januar.
export const directChargeStart = (t: CheapRentTenancy | undefined, year: number): string => t?.unbilled?.[0]?.from.slice(0, 7) ?? t?.heatingFrom ?? `${year}-01`

// Was die Quote eines Mietverhältnisses bedeutet, in einem Satz.
export function verdictText(t: CheapRentTenancy, law: NonNullable<CheapRentReport['law']>, owned = false): string {
  const after = t.directAfterReturn
  // Vorauszahlung und Eintrag für dieselbe Zeit, oder ein Eintrag für die Zeit außerhalb, der weiterläuft: Mietfuchs kann nicht wissen, ob es
  // dieselbe Zahlung ist, und sagt es.
  return `${quoteText(t, law, owned)}${t.directWithPrepaidCents ? ` Für die Zeit außerhalb der Abrechnung zählen die vereinbarten Vorauszahlungen von selbst und dazu ${fmtEuro(t.directWithPrepaidCents)}, die Sie unter „Direkt gezahlte Kosten“ eingetragen haben. Meinen beide dieselbe Zahlung, löschen Sie den Eintrag; sonst ist die Quote zu hoch, und Sie ziehen womöglich zu viel ab.` : ''}${after ? ` Ein Betrag unter „Direkt gezahlte Kosten“ begann, als die Wohnung nicht zur Abrechnung gehörte, und gilt seither weiter; ab ${monthLabel(after.from)} zählt er mit ${fmtEuro(after.cents)} zusätzlich zu den Umlagen laut Abrechnung. Zahlt der Mieter das nicht mehr direkt, legen Sie ab ${monthLabel(after.from)} einen Eintrag mit 0 € an; sonst ist die Quote zu hoch, und Sie ziehen womöglich zu viel ab.` : ''}`
}
function quoteText(t: CheapRentTenancy, law: NonNullable<CheapRentReport['law']>, owned: boolean): string {
  const charges = t.chargesSource === 'settlement' ? (owned ? 'Umlagen laut Abrechnung, davon in Ihrer Besitzzeit' : 'Umlagen laut Abrechnung des Jahres') : 'Umlagen laut vereinbarten Vorauszahlungen'
  const prepaid = t.prepaidOutsideCents ? ` und vereinbarten Vorauszahlungen von ${fmtEuro(t.prepaidOutsideCents)} für die Zeit außerhalb der Abrechnung, zusammen` : ''
  const direct = t.directChargesCents ? `, direkt an Dritte gezahlt ${fmtEuro(t.directChargesCents)}` : ''
  const base = `${t.tenantName}: Entgelt ${fmtEuro(t.entgeltCents)} (Kaltmiete ${fmtEuro(t.baseRentCents)}${t.parkingRentCents !== undefined ? `, Stellplatz ${fmtEuro(t.parkingRentCents)}` : ''}, ${charges}${prepaid} ${fmtEuro(t.chargesCents)}${direct}) von ortsüblich ${fmtEuro(t.comparisonCents)}`
  const quote = t.quotePercent === null ? '' : ` = ${t.quotePercent.toLocaleString('de-DE', { maximumFractionDigits: 2 })} %`
  // Fehlen Umlagen, die an der Einordnung nichts ändern können, wird gerechnet, und der Satz nennt sie trotzdem.
  const still = t.unbilled && t.unbilled.length > 0
    ? ` ${unbilledText(t.unbilled)} Auch mit den höchsten denkbaren Umlagen bliebe es dabei, die Quote wäre nur etwas höher. ${ENTER_UNBILLED(t.unbilled)}, damit sie genau stimmt.${endUnbilled(t.unbilled)}` : ''
  switch (t.verdict) {
    case 'split':
      return `${base}${quote}. Unter ${law.split} %: Die Werbungskosten der Wohnung sind nur zum entgeltlichen Teil abziehbar; Mietfuchs kürzt sie.${still}`
    case 'forecast':
      return `${base}${quote}. Zwischen ${law.split} und unter ${law.paid} %: Ob die Werbungskosten voll abziehbar sind, entscheidet eine Totalüberschussprognose. Fällt sie negativ aus, sind die Werbungskosten nur zum entgeltlichen Teil abziehbar (BMF-Schreiben vom 08.10.2004, BStBl I S. 933, Rz. 13). Mietfuchs rechnet die Prognose nicht und kürzt nicht.${still}`
    case 'paid':
      return `${base}${quote}. Ab ${law.paid} % gilt die Vermietung als entgeltlich.`
    case 'lowerBound':
      if (t.unbilled && t.unbilled.length > 0) {
        return `${base}${quote}. ${unbilledText(t.unbilled)} ${NOT_CUT} ${ENTER_UNBILLED(t.unbilled)}.${endUnbilled(t.unbilled)}${t.heatingFrom ? ` ${t.unbilled.some((r) => r.from.slice(0, 7) === t.heatingFrom) ? 'Der Mieter heizt selbst: Rechnen Sie mit, was er im Monat unmittelbar an den Versorger zahlt.' : enterHeating(t.heatingFrom)}` : ''}`
      }
      if (t.heatingFrom) return `${base}${quote}. ${NOT_CUT} ${enterHeating(t.heatingFrom)}`
      return `${base}${quote}. Der Mieter heizt selbst; was er unmittelbar an den Versorger zahlt, gehört auch zum Entgelt, und die Quote ist deshalb höher. Mietfuchs kürzt nicht. Tragen Sie ein, was er unmittelbar an den Versorger zahlt; dann rechnet Mietfuchs die Quote.`
    case 'incomplete':
      return `${t.tenantName}: Für ${t.missingMonths.map((m) => MONTH_NAMES[m - 1]).join(', ')} fehlt die ortsübliche Miete; Mietfuchs rechnet die Quote nicht.`
  }
}
