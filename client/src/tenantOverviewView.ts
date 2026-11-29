// Die Übersicht „Ergebnis je Mieter“ (#773) für Seitenfenster und Druck: aus der Antwort des Servers die Zeilen und
// Texte, die beide zeigen. Reine Funktionen ohne DOM und ohne Uhr (das heutige Datum kommt hinein); gerechnet wird
// nichts, Beträge und Zeilen stammen vom Server (shared/tenantOverview.ts). Das Ergebnis steht in Worten über
// `resultText` der Seite Abrechnung, nie als Vorzeichen.
import { fmtDate, fmtEuro } from './api'
import { monthName } from '../../shared/monthlyInfo.ts'
import type { OverviewPart, OverviewRow, OverviewSettledRow, OverviewSums, OverviewState, SettlementOverview } from '../../shared/tenantOverview.ts'
import { resultText } from './settlementOverview'

export const NO_VALUE = '-'

export type RowView =
  | { settled: true; key: string; tenant: string; unit: string; period: string; costs: string; prepayments: string; result: string; before: string; next: string; change: string; from: string; notes: string[] }
  | { settled: false; key: string; tenant: string; unit: string; reason: string }

export type SumsView = { count: number; costs: string; prepayments: string; credit: string; backPayment: string; balance: string }

export type PartView = {
  key: string
  propertyName: string
  // „Zeitraum 01.01.2025 – 31.12.2025“ bzw. der Satz, dass im Jahr kein Zeitraum beginnt
  periodText: string
  stand: string
  rows: RowView[]
  // Satz statt Tabelle, wenn es nichts zu zeigen gibt; sonst `null`
  empty: string | null
  sums: SumsView
}

export function standText(state: OverviewState): string {
  if (state.kind === 'draft') return 'Entwurf, noch nicht abgeschlossen'
  const closed = `abgeschlossen am ${fmtDate(state.closedAt.slice(0, 10))}`
  return state.kind === 'sent' ? `${closed}, versendet am ${fmtDate(state.sentAt)}` : `${closed}, noch nicht versendet`
}

// Die Änderung der Vorauszahlung je Monat in Worten, nie nur mit Vorzeichen.
export function changeText(cents: number | null): string {
  if (cents === null) return NO_VALUE
  if (cents === 0) return 'keine Änderung'
  return cents > 0 ? `Erhöhung um ${fmtEuro(cents)}` : `Senkung um ${fmtEuro(-cents)}`
}

function settledView(r: OverviewSettledRow, key: string): RowView {
  const notes: string[] = []
  if (r.adjustment === 'noLetter') notes.push('kein Anschreiben, keine Anpassung angekündigt')
  else if (r.adjustment === 'none') notes.push('Brief kündigt keine Anpassung an')
  // Bei zwei Staffeln beide Teile, so wie der Brief sie nennt (sein Satz nennt auch die bisherigen Beträge).
  if (r.splitText !== null) notes.push(r.splitText)
  else if (r.heatingNewCents !== null && r.heatingLabel !== null) notes.push(`davon ${r.heatingLabel} ${fmtEuro(r.heatingNewCents)}`)
  return {
    settled: true, key, tenant: r.tenantName, unit: r.unitName, period: `${fmtDate(r.periodFrom)} – ${fmtDate(r.periodTo)}`,
    costs: fmtEuro(r.costsCents), prepayments: fmtEuro(r.prepaymentCents), result: resultText(r.balanceCents),
    before: r.beforeMonthlyCents === null ? NO_VALUE : fmtEuro(r.beforeMonthlyCents), next: r.newMonthlyCents === null ? NO_VALUE : fmtEuro(r.newMonthlyCents),
    change: changeText(r.changeMonthlyCents), from: r.fromMonth === null ? NO_VALUE : monthName(r.fromMonth), notes,
  }
}

export const rowView = (r: OverviewRow, key: string): RowView =>
  r.settled ? settledView(r, key) : { settled: false, key, tenant: r.tenantName, unit: r.unitName, reason: `ohne Abrechnung: ${r.reason}` }

export function sumsView(s: OverviewSums): SumsView {
  return { count: s.count, costs: fmtEuro(s.costsCents), prepayments: fmtEuro(s.prepaymentCents), credit: fmtEuro(s.creditCents), backPayment: fmtEuro(s.backPaymentCents), balance: resultText(s.balanceCents) }
}

export function partView(p: OverviewPart, year: number): PartView {
  const periodText = p.period ? `Zeitraum ${fmtDate(p.period.from)} – ${fmtDate(p.period.to)}` : `kein Abrechnungszeitraum, der ${year} beginnt`
  const empty = p.period === null
    ? `Für „${p.propertyName}“ beginnt im Jahr ${year} kein Abrechnungszeitraum, deshalb gibt es hier keine Abrechnung.`
    : p.rows.length === 0 ? `Für „${p.propertyName}“ gibt es im Zeitraum ${p.period.label} keine Mietverhältnisse und damit keine Abrechnung.` : null
  return {
    key: `${p.propertyId}|${p.period?.key ?? ''}`, propertyName: p.propertyName, periodText, stand: p.period ? standText(p.state) : '', empty, sums: sumsView(p.sums),
    rows: p.rows.map((r, i) => rowView(r, `${r.tenancyId}|${i}`)),
  }
}

export type OverviewView = {
  title: string
  // Die Kopfzeile des Drucks: Vermieter, Umfang, Abrechnungsjahr, Stand
  head: { label: string; value: string }[]
  parts: PartView[]
  sums: SumsView
  // Zwischensummen nur über mehrere Objekte
  grouped: boolean
}

// `landlord`: der Name des Vermieters (leer: die Zeile fehlt); `today`: der heutige Tag aus `localToday`.
export function overviewView(o: SettlementOverview, args: { landlord: string; propertyName: string; today: string }): OverviewView {
  const all = o.scope === 'all'
  const head = [
    ...(args.landlord.trim() === '' ? [] : [{ label: 'Vermieter', value: args.landlord.trim() }]),
    { label: 'Objekt', value: all ? 'alle Objekte' : args.propertyName },
    { label: 'Abrechnungsjahr', value: String(o.year) },
    { label: 'Stand', value: fmtDate(args.today) },
  ]
  return { title: all ? `Ergebnis je Mieter, alle Objekte ${o.year}` : `Ergebnis je Mieter, ${args.propertyName} ${o.year}`, head, parts: o.parts.map((p) => partView(p, o.year)), sums: sumsView(o.sums), grouped: all && o.parts.length > 1 }
}
