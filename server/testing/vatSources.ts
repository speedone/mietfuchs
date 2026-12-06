// Invariante I9 (Umsatzsteuer je Quelle, Umbau nach S1-6e): Für jede Quelle des Ledgers (server/src/rowVat.ts) ohne Lücke
// und mit bekannter Erwartung ist Σ Steuer ihrer Zeilen plus Σ Erwartung ihrer Teilquellen gleich der Erwartung. Dazu die
// Abdeckung: Jede Zeile der Abrechnung gehört genau einer Spur an (gezählt je Mieter und beim Vermieter).
//
// Liegt in testing/ und nicht in test/, weil `node --test` jede Datei unter test/ ausführt.
import type { ComputedSettlement } from '../src/calc.ts'
import type { VatTrace } from '../src/rowVat.ts'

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
