// „Kostenposition anlegen“ aus einer Arbeit (Praxisrunde B zu #801), ohne React (workInvoice.test.ts). Kein neuer Geldweg:
// Die Arbeit führt in das bestehende Formular „Kostenposition anlegen“ der Seite Kosten (Beleg hochladen oder aus dem
// Eingang wählen wie sonst), und nach dem Anlegen hängt die Seite die neue Position über `PUT /api/works/:id` an die
// Arbeit (`costItemIds`, mit dem gesehenen Stand). Geld steht weiter nie an der Arbeit (E4).
//
// - Der Zeitraum folgt dem Tag der Arbeit (App.tsx wechselt vorher), nicht still dem gewählten; ein Satz sagt den Wechsel.
// - Reparatur, Erneuerung und Einbau sind nicht umlagefähig (Entwurf 6.3); an einer Wohnung für die Steuer ihr zugeordnet.
//   Prüfung und Wartung lassen die Kostenart wählen (umlagefähig nur, wenn der Mietvertrag es vorsieht).
// - Die Erstattung der Versicherung ist eine Gutschrift „Nicht umlagefähig“, verknüpft mit derselben Arbeit (E30).
import { fmtDate } from './api'
import { newItemForm, withCategory, type ItemForm, type KeyContext } from './costForm'
import { REPAIR_WORK_KINDS, workKindLabel } from './workForm'
import { isFullDay } from '../../shared/equipment.ts'
import { periodLabel, periodsBetween } from '../../shared/period.ts'
import type { Damage, Meter, PeriodRules, Unit, WorkEntry, WorkKind } from '../../shared/types.ts'

export type WorkInvoiceStart = {
  workId: string
  propertyId: string
  kind: WorkKind
  doneOn: string
  unitId: string | null
  contractor: string | null
  description: string | null
  damageId: string | null
  damageTitle: string | null
  // Die Arbeit gehört zu einer Meldung (#893), nicht zu einem Schaden
  damageRequest?: true
  // Durch die Gemeinschaft der Eigentümer veranlasst: bezahlt hat sie, nicht der Vermieter (Durchsicht S3)
  byCommunity: boolean
  // Erstattung der Versicherung statt Rechnung
  refund: boolean
  // Gesetzt von App.tsx, wenn der Zeitraum für die Arbeit gewechselt wurde
  periodNote?: string | null
}

export function workInvoiceStart(work: WorkEntry, damage: { title: string; kind?: Damage['kind'] } | null, refund: boolean): WorkInvoiceStart {
  return {
    workId: work.id, propertyId: work.propertyId, kind: work.kind, doneOn: work.doneOn, unitId: work.unitId, contractor: work.contractor,
    description: work.description, damageId: work.damageId, damageTitle: damage?.title ?? null, byCommunity: work.byCommunity, refund,
    ...(damage?.kind === 'request' ? { damageRequest: true as const } : {}),
  }
}
// Knopf nach dem Speichern der Rechnung: zurück dorthin, woher sie kam.
export const backToWorkLabel = (start: Pick<WorkInvoiceStart, 'damageId' | 'damageRequest'>): string =>
  start.damageId ? (start.damageRequest ? 'Zurück zur Meldung' : 'Zurück zum Schaden') : 'Zurück zur Arbeit'

const NOT_ALLOCABLE = 'Nicht umlagefähig'
// Eine Arbeit der Gemeinschaft ist keine eigene Rechnung des Vermieters; vorbelegt wird dann nichts (Durchsicht S3).
export const COMMUNITY_INVOICE_NOTE = 'Die Rechnung hat die Gemeinschaft bezahlt. Erfassen Sie hier nur Ihren Anteil aus der Abrechnung der Gemeinschaft (Hausgeld oder Entnahme aus der Erhaltungsrücklage).'
const workName = (s: Pick<WorkInvoiceStart, 'kind' | 'doneOn'>): string => `${workKindLabel(s.kind)} vom ${fmtDate(s.doneOn)}`

export function workInvoiceForm(start: WorkInvoiceStart, units: Unit[], meters: Meter[], ctx?: KeyContext): ItemForm {
  const base = newItemForm(units, meters, ctx)
  const repair = start.refund || REPAIR_WORK_KINDS.includes(start.kind)
  const description = start.refund
    ? `Erstattung der Versicherung${start.damageTitle ? `: ${start.damageTitle}` : ''}`
    : start.description ? `${workKindLabel(start.kind)}: ${start.description}` : workName(start)
  const vendor = start.refund || start.byCommunity ? '' : start.contractor ?? ''
  if (!repair || (start.byCommunity && !start.refund)) return { ...base, category: '', description, vendor, proposed: null }
  const form = withCategory(base, NOT_ALLOCABLE, units, meters, ctx)
  const unit = start.unitId !== null && units.some((u) => u.id === start.unitId) ? start.unitId : null
  return { ...form, description, vendor, ...(unit ? { key: 'direct' as const, directUnitId: unit } : {}), proposed: null }
}

// Der Satz über dem Formular: woher es kommt und was nach dem Anlegen geschieht.
export function workInvoiceIntro(start: WorkInvoiceStart): string {
  if (start.refund) {
    return `Erstattung der Versicherung${start.damageTitle ? ` zum Schaden „${start.damageTitle}“` : ''}: Tragen Sie den Betrag mit Minus ein (Gutschrift). Tragen Sie unter „Bezahlt am“ den Tag ein, an dem die Erstattung eingegangen ist; sie zählt im Jahr des Eingangs, nicht im Jahr der Arbeit. Nach dem Anlegen verknüpft Mietfuchs die Position mit der Arbeit „${workName(start)}“.`
  }
  const intro = `Rechnung zur Arbeit „${workName(start)}“. Nach dem Anlegen verknüpft Mietfuchs die Position mit der Arbeit.`
  return start.byCommunity ? `${intro} ${COMMUNITY_INVOICE_NOTE}` : intro
}

// Der Tag, dessen Zeitraum das Formular öffnet: die Rechnung im Jahr der Arbeit, die Erstattung im Jahr des Eingangs
// (heute; § 11 EStG, Durchsicht S4).
export const invoiceTargetDay = (start: Pick<WorkInvoiceStart, 'refund' | 'doneOn'>, today: string): string => (start.refund ? today : start.doneOn)

// Der Abrechnungszeitraum, in dem der Tag der Arbeit liegt (Schlüssel und Beschriftung); ohne Tag keiner.
export function invoicePeriod(rules: PeriodRules, doneOn: string): { key: string; label: string; from: string } | null {
  if (!isFullDay(doneOn)) return null
  const period = periodsBetween(rules, doneOn, doneOn)[0]
  return period ? { key: period.key, label: periodLabel(period), from: period.from } : null
}

// Hat App.tsx den Zeitraum gewechselt, sagt es ein Satz; sonst keiner.
export const invoicePeriodNote = (fromLabel: string, toLabel: string, refund = false): string | null =>
  fromLabel === toLabel ? null : `Das Abrechnungsjahr ist jetzt ${toLabel}, ${refund ? 'das Jahr des Eingangs' : 'das Jahr der Arbeit'}; vorher war ${fromLabel} gewählt.`

// Teilrumpf für `PUT /api/works/:id`: die Positionen der Arbeit samt den neuen (eine aufgeteilte Rechnung bringt mehrere
// Teile, Durchsicht S1), mit dem frisch gelesenen Stand; nichts Neues, kein Rumpf.
export function invoiceLinkBody(work: WorkEntry, costItemIds: readonly string[]): { costItemIds: string[]; ifUnchanged: WorkEntry } | null {
  const added = [...new Set(costItemIds)].filter((id) => !work.costItemIds.includes(id))
  if (added.length === 0) return null
  return { costItemIds: [...work.costItemIds, ...added], ifUnchanged: work }
}
