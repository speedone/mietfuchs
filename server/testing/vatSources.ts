// Invariante I9 (Umsatzsteuer je Quelle, Umbau nach S1-6e): Für jede Quelle des Ledgers (server/src/rowVat.ts) ohne Lücke
// und mit bekannter Erwartung ist Σ Steuer ihrer Zeilen plus Σ Erwartung ihrer Teilquellen gleich der Erwartung. Dazu die
// Abdeckung: Jede Zeile der Abrechnung gehört genau einer Spur an (gezählt je Mieter und beim Vermieter).
//
// Liegt in testing/ und nicht in test/, weil `node --test` jede Datei unter test/ ausführt.
import type { ComputedSettlement } from '../src/calc.ts'
import type { VatTrace } from '../src/rowVat.ts'
import type { MonthVat } from '../../shared/types.ts'

export function vatSourceProblems(traces: readonly VatTrace[], s: ComputedSettlement): string[] {
  const problems: string[] = []
  for (const t of traces) {
    if (t.gap || t.expected === null) continue
    const sum = t.rows.reduce((a, r) => a + (r.cents ?? 0), 0) + t.parts.reduce((a, p) => a + (p.expected ?? 0), 0)
    if (sum !== t.expected) problems.push(`${t.source}: Σ ${sum} statt ${t.expected}`)
  }
  const counted = new Map<string, number>()
  for (const t of traces) for (const r of t.rows) {
    const key = r.side === 'landlord' ? 'Vermieter' : r.tenancyId ?? '?'
    counted.set(key, (counted.get(key) ?? 0) + 1)
  }
  // Je Mietverhältnis kann es mehrere Abrechnungen geben (Weg b führt sie zusammen); gezählt wird über alle.
  const rows = new Map<string, number>()
  for (const st of s.statements) rows.set(st.tenancyId, (rows.get(st.tenancyId) ?? 0) + st.rows.length)
  rows.set('Vermieter', s.landlord.rows.length)
  for (const key of new Set([...counted.keys(), ...rows.keys()])) {
    if ((counted.get(key) ?? 0) !== (rows.get(key) ?? 0)) problems.push(`Abdeckung ${key}: ${counted.get(key) ?? 0} Spuren, ${rows.get(key) ?? 0} Zeilen`)
  }
  return problems
}

// Probe der Hinweise (Durchsicht B3, #316): Jede Zeile ohne bestimmbare Steuer (`cents` null, Anteil nicht 0) bei einem
// Mieter mit mindestens einem steuerpflichtigen Monat in *dieser* Abrechnung ergibt einen sperrenden Hinweis
// `vat.input-unknown`, der ihn nennt; ohne eine solche Zeile gibt es keinen. Welche Monate zählen, sagt der Aufrufer
// (`taxableIn`, aus dem Schnappschuss über die Monate dieser Abrechnung), nicht die Teilabrechnung einer Heizperiode.
export function vatNoticeProblems(traces: readonly VatTrace[], s: ComputedSettlement, taxableIn: (tenancyId: string) => boolean): string[] {
  const names = new Map(s.statements.map((st) => [st.tenancyId, st.tenantName]))
  const due = new Set<string>()
  for (const t of traces) for (const r of t.rows) {
    if (r.side !== 'tenant' || r.tenancyId === null || r.cents !== null || r.shareCents === 0) continue
    if (taxableIn(r.tenancyId)) due.add(r.tenancyId)
  }
  const notices = (s.notices ?? []).filter((n) => n.code === 'vat.input-unknown')
  const problems: string[] = []
  for (const id of due) {
    const name = names.get(id) ?? id
    if (!notices.some((n) => n.level === 'error' && n.text.includes(name))) problems.push(`Lücke bei ${name} ohne sperrenden Hinweis`)
  }
  if (due.size === 0 && notices.length > 0) problems.push(`Hinweis ohne Lücke bei einem Mieter mit Umsatzsteuer: ${notices.map((n) => n.text).join(' | ')}`)
  return problems
}

// Mietverhältnisse mit mindestens einem steuerpflichtigen Monat zwischen `from` und `to`, solange sie bestehen; dieselbe
// Frage wie `chargeMonths` in calc.ts (Monate des Mietverhältnisses im Zeitraum, steuerpflichtig mit Satz).
export function taxableTenancies(tenancies: readonly { id: string; start: string; end: string | null; vatMonths?: readonly MonthVat[] }[], from: string, to: string): Set<string> {
  const ids = new Set<string>()
  for (const t of tenancies) {
    const first = (t.start > from ? t.start : from).slice(0, 7)
    const last = (t.end !== null && t.end < to ? t.end : to).slice(0, 7)
    if ((t.vatMonths ?? []).some((m) => m.month >= first && m.month <= last && m.taxable && m.rate !== 0)) ids.add(t.id)
  }
  return ids
}
