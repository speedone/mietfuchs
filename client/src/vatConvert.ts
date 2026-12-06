// Umstieg brutto erfasster Staffeln (#316, Plan S1-4.4, Spezifikation 15.11): Vorschau im Seitenfenster „Beträge auf
// netto umstellen“ und der Hinweis `vat.staffel-convert` im Cockpit. Gerechnet wird in shared/vatConvert.ts, dieselbe
// Rechnung wie die Route `PUT /api/tenancies/:id/vat-convert`.
import type { Tenancy } from './types'
import { fmtEuro } from './api'
import { monthLabel } from './monthText'
import { andList } from '../../shared/wording.ts'
import { type ConvertComponent, type ConvertTenancy, convertSteps, pendingConversion, planConversion } from '../../shared/vatConvert.ts'
import { todayIso } from './readingSheet'

export { convertSteps }

export const CONVERT_LABELS: Record<ConvertComponent, string> = {
  baseRents: 'Kaltmiete',
  prepayments: 'Vorauszahlung',
  heatingPrepayments: 'Heizkostenvorauszahlung',
  flatRates: 'Pauschale',
  parkingRents: 'Stellplatz',
}

export type PreviewRow = { label: string; from: string; grossCents: number; netCents: number; vatCents: number; offCents: number }
export type ConvertPreview = { from: string; until: string | null; rows: PreviewRow[]; offCents: number; offText: string | null }

// Die Vorschau zur ersten Stufe der Steuerstaffel, deren Beträge noch brutto erfasst sind; `null`: nichts umzustellen.
export function convertPreview(t: ConvertTenancy): ConvertPreview | null {
  const pending = pendingConversion(t)
  if (pending === null) return null
  const plan = planConversion(t, pending.from)
  if (plan === null) return null
  const rows = plan.rows.map(({ component, ...r }) => ({ ...r, label: CONVERT_LABELS[component] }))
  const offCents = rows.reduce((s, r) => s + r.offCents, 0)
  return { from: plan.from, until: plan.until, rows, offCents, offText: offTextOf(rows) }
}

// Geht die Rundung nicht auf, ändert sich der Betrag, den der Mieter zahlt; das nennt die Vorschau mit Betrag.
function offTextOf(rows: readonly PreviewRow[]): string | null {
  const off = rows.filter((r) => r.offCents !== 0)
  if (off.length === 0) return null
  const parts = off.map((r) => `${r.label} ab ${monthLabel(r.from)}: ${fmtEuro(Math.abs(r.offCents))} ${r.offCents > 0 ? 'mehr' : 'weniger'}`)
  return `Netto und Umsatzsteuer ergeben gerundet nicht genau den bisherigen Betrag (${parts.join('; ')}). Prüfen Sie den Nettobetrag im Mietvertrag und tragen Sie ihn nach dem Umstellen von Hand ein, wenn er abweicht.`
}

export const STAFFEL_CONVERT_NOTE = 'Bis zum Umstellen rechnet Mietfuchs mit den erfassten Beträgen als Beträgen einschließlich Umsatzsteuer.'
export const STAFFEL_CONVERT_CHECK = 'Umsatzsteuer: Beträge netto erfasst'

// Cockpit (`vat.staffel-convert`): „Umsatzsteuer kommt hinzu“ ist gesetzt, die Beträge stehen aber noch brutto in den
// Staffeln. Eine Hilfe, die nie zum Fortschritt zählt, wie `vatOptionUnconfirmed`.
export function staffelConvertCheck(
  tenancies: readonly Pick<Tenancy, 'id' | 'tenantName' | 'end' | 'vat'>[], today: string = todayIso(),
): { level: 'gelb'; hint: true; cta: string; detail: string; tenancyIds: string[] } | null {
  const open = tenancies.filter((t) => !(t.end != null && t.end < today) && pendingConversion(t) !== null)
  if (open.length === 0) return null
  const names = andList(open.map((t) => `„${t.tenantName}“`))
  return {
    level: 'gelb', hint: true, cta: 'Beträge umstellen', tenancyIds: open.map((t) => t.id),
    detail: `Bei ${names} kommt die Umsatzsteuer laut Ihren Angaben zur Miete hinzu, die Beträge sind aber noch brutto erfasst. ${STAFFEL_CONVERT_NOTE} Stellen Sie sie in der Liste der Mietverhältnisse mit „Beträge auf netto umstellen …“ um.`,
  }
}
