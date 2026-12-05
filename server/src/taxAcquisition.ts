// Die Summe zur 15-%-Grenze der anschaffungsnahen Herstellungskosten (#261, #801 PR 7, Entwurf 8.3). Rein: Bestand
// hinein, Summe heraus; die Route `/api/taxreport/:year` setzt sie als `acquisitionSum` an den Bericht. Die Berechnung
// der Steuer liest nichts davon, ein Bericht ohne Anschaffungskosten am Objekt bleibt, wie er war.
//
// Rechtsgrundlage (Register `estg.acquisition-related`, § 6 Abs. 1 Nr. 1a Satz 1 EStG: 15 % der Anschaffungskosten des
// Gebäudes, ohne Umsatzsteuer, drei Jahre nach der Anschaffung) und BMF-Schreiben vom 26.01.2026, IV C 1 - S 2253/00082/
// 001/064, gelesen am 05.12.2026:
// - Rn. 62, 63: Frist taggenau ab dem Übergang; es zählen die bis zum Fristende erbrachten Leistungen, auch wenn sie dann
//   weder abgeschlossen noch abgerechnet noch bezahlt sind. Deshalb **nach Leistung**: Tag der Arbeit, sonst der
//   Leistungszeitraum, sonst das Zahlungsdatum, sonst der Abrechnungszeitraum der Position.
// - Rn. 60: nicht dazu gehören Erhaltungsarbeiten, die jährlich üblicherweise anfallen (laufende Wartung). Positionen, die
//   nur an Arbeiten der Art Prüfung oder Wartung hängen, zählen nicht.
// - Rn. 61: ausgenommen ist die Beseitigung eines Substanzschadens, der nachweislich erst nach der Anschaffung durch das
//   schuldhafte Handeln eines Dritten verursacht wurde oder zufällig entstanden ist. Mietfuchs kennt den Nachweis nicht:
//   Der Teil steht in `exemptCents` und mindert die Summe nie. Der Mieter als Dritter ist Auslegung (shared/damages.ts).
// - Rn. 67: Erstattungen Dritter mindern die Summe. Eine Erstattung der Versicherung steht als Gutschrift (negativer
//   Betrag) bei den Kosten; mit Vorzeichen summiert, mindert sie von selbst. Ein eigenes Feld am Schaden gibt es nicht.
//   Ist die Gutschrift mit der Arbeit verknüpft, gehört sie zu deren Maßnahme und zählt mit deren Tag, auch wenn sie
//   nach dem Fristende kommt (Rn. 67, 68, Durchsicht S5); ohne Verknüpfung nach ihrem eigenen Datum, wie jede Position.
// Gezählt werden die Kostenarten „Nicht umlagefähig“ und „Entnahme Erhaltungsrücklage“ (`MAINTENANCE_CATEGORIES`), mit
// dem vollen erfassten Betrag (brutto, vor Eigennutzung). Eine eigene Kostenart für Verwaltung gibt es nicht; der Hinweis
// sagt, dass sie mitgezählt würde.
import type { AcquisitionSum, CostItem, Damage, Property, WorkEntry } from '../../shared/types.ts'
import { acquisitionWindow, ACQUISITION_WARN_PERCENT_DEFAULT, yearTouchesWindow } from '../../shared/acquisition.ts'
import { DAMAGE_CAUSES_EXEMPT_IF_PROVEN } from '../../shared/damages.ts'
import { estgAcquisitionRelated } from '../../shared/law/estg.ts'
import { LAW_AS_OF, valueAt } from '../../shared/law/register.ts'
import { periodOfKey, rulesOf } from '../../shared/period.ts'
import { MAINTENANCE_CATEGORIES } from '../../shared/works.ts'

export type AcquisitionInput = {
  year: number
  property: Pick<Property, 'ownershipTransferOn' | 'purchaseContractOn' | 'buildingAcquisitionCostCents' | 'acquisitionWarnPercent' | 'periodRules'>
  costItems: readonly Pick<CostItem, 'id' | 'category' | 'amountCents' | 'period' | 'serviceFrom' | 'serviceTo' | 'paidOn'>[]
  works: readonly Pick<WorkEntry, 'kind' | 'doneOn' | 'damageId' | 'costItemIds'>[]
  damages: readonly Pick<Damage, 'id' | 'cause'>[]
}

// Die Spanne der Leistung einer Position: Tage ihrer Arbeiten, sonst Leistungszeitraum, sonst Zahlungsdatum, sonst ihr
// Abrechnungszeitraum.
function performedSpan(item: AcquisitionInput['costItems'][number], workDays: string[], rules: ReturnType<typeof rulesOf>): [string, string] | null {
  if (workDays.length > 0) {
    const sorted = [...workDays].sort()
    return [sorted[0] as string, sorted[sorted.length - 1] as string]
  }
  const a = item.serviceFrom ?? item.serviceTo
  const b = item.serviceTo ?? item.serviceFrom
  if (a && b) return [a, b]
  if (item.paidOn) return [item.paidOn, item.paidOn]
  const p = periodOfKey(rules, item.period)
  return p ? [p.from, p.to] : null
}

export function acquisitionRelatedSum(input: AcquisitionInput): AcquisitionSum | null {
  const cost = input.property.buildingAcquisitionCostCents ?? null
  const w = acquisitionWindow(input.property)
  if (cost === null || cost <= 0 || w === null || !yearTouchesWindow(input.year, w)) return null
  // Rechtsstand von heute wie die Frist (shared/acquisition.ts): vor 2004 kennt das Register keinen Wert.
  const percent = valueAt(estgAcquisitionRelated, LAW_AS_OF).percent
  const warnPercent = input.property.acquisitionWarnPercent ?? ACQUISITION_WARN_PERCENT_DEFAULT
  const rules = rulesOf(input.property)
  const exemptDamages = new Set(input.damages.filter((d) => DAMAGE_CAUSES_EXEMPT_IF_PROVEN.includes(d.cause)).map((d) => d.id))
  const worksOf = new Map<string, AcquisitionInput['works'][number][]>()
  for (const wk of input.works) for (const id of wk.costItemIds) worksOf.set(id, [...(worksOf.get(id) ?? []), wk])

  let totalCents = 0
  let exemptCents = 0
  let installationCents = 0
  let items = 0
  for (const item of input.costItems) {
    if (!MAINTENANCE_CATEGORIES.includes(item.category)) continue
    const linked = worksOf.get(item.id) ?? []
    // Rn. 60: nur an Prüfung oder Wartung, jährlich üblich.
    if (linked.length > 0 && linked.every((wk) => wk.kind === 'inspection' || wk.kind === 'maintenance')) continue
    const span = performedSpan(item, linked.map((wk) => wk.doneOn), rules)
    if (span === null || span[0] > w.until || span[1] < w.from) continue
    totalCents += item.amountCents
    items += 1
    if (linked.length > 0 && linked.every((wk) => wk.damageId !== null && exemptDamages.has(wk.damageId))) exemptCents += item.amountCents
    if (linked.some((wk) => wk.kind === 'installation')) installationCents += item.amountCents
  }
  // „mehr als 15 %“: über der Grenze erst, wenn die Summe sie übersteigt; exakt in ganzen Zahlen verglichen.
  const over = totalCents * 100 > cost * percent
  const warn = !over && totalCents * 10_000 >= cost * percent * warnPercent && totalCents > 0
  return {
    from: w.from,
    until: w.until,
    basis: w.basis,
    buildingCostCents: cost,
    limitCents: Math.floor((cost * percent) / 100),
    warnPercent,
    totalCents,
    exemptCents,
    installationCents,
    items,
    level: over ? 'over' : warn ? 'warn' : 'below',
  }
}
