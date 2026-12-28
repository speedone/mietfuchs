// Eigene Heizkostenabrechnung, in der ein Mietverhältnis nicht zur Zeitachse seiner Wohnung passt: Es läuft neben Eigennutzung
// oder außerhalb weiter (#1425), es überschneidet sich mit einem anderen, oder sein Auszug liegt vor dem Einzug (#1426).
//
// **Das Maß kommt aus Version 0.29.0**, die solche Bestände falsch rechnete, einen Bestand ohne diese Lage aber richtig:
// `splitUsers` zerlegt die Zeit jeder betroffenen Wohnung an jedem Ein- und Auszug und Nutzungswechsel in Stücke und macht aus
// jedem vermieteten Stück ein eigenes Mietverhältnis. Darin überschneidet sich nichts. Was ein Mieter richtig trägt, ist die Summe
// seiner Stücke (ein gemeinsames zählt bei jedem voll, #204); der Verbrauch der Wohnung zählt dabei genau einmal.
import type { AllocationTrace, ComputedSettlement } from '../src/calc.ts'
import type { Snapshot } from '../src/snapshot.ts'
import { usageSpans } from '../../shared/unitUsage.ts'
import { loadKernelBundle } from './kernelBundles.ts'

const settle029 = (await loadKernelBundle('kern029')).modules.calc as { computeSettlement: (snapshot: Snapshot, options?: { onAllocation?: (t: AllocationTrace) => void }) => ComputedSettlement }

type Trace = { costItemId: string; amountCents: number; lines: { recipient: string; landlord: boolean; exact: number; cents: number }[] }
type Tenancy = Snapshot['tenancies'][number]
export type UserLage = { unrented: boolean; overlap: boolean; backwards: boolean }
export type SplitUsers = { snapshot: Snapshot; lage: UserLage; pieces: ReadonlyMap<string, readonly string[]> }

const shift = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
const OPEN = '9999-12-31'
const endOf = (t: Tenancy): string => (t.end === null || t.end === undefined ? OPEN : t.end)

// `null`, wenn der Bestand keine dieser Lagen hat oder eine Wohnung mit eigener Heizung des Mieters betroffen ist (die rechnet
// ein Mietverhältnis eigens, dafür gibt es hier kein Maß).
export function splitUsers(snapshot: Snapshot): SplitUsers | null {
  if (!(snapshot.heatingPlants ?? []).some((p) => p.method === 'self')) return null
  // Die Heizperiode einer Anlage kann vor oder nach dem Zeitraum der Abrechnung liegen.
  const [from, to] = [shift(snapshot.period.from, -400), shift(snapshot.period.to, 400)]
  const lage: UserLage = { unrented: false, overlap: false, backwards: false }
  const pieces = new Map<string, string[]>()
  const tenancies = snapshot.units.flatMap((unit): Tenancy[] => {
    const all = snapshot.tenancies.filter((t) => t.unitId === unit.id)
    const own = all.filter((t) => endOf(t) >= t.start && t.start <= to && endOf(t) >= from)
    const spans = usageSpans(unit, from, to)
    const cuts = [...new Set([from, ...spans.map((s) => s.from), ...own.flatMap((t) => [t.start, ...(endOf(t) < to ? [shift(endOf(t), 1)] : [])])])].filter((d) => d >= from && d <= to).sort()
    const parts = cuts.map((start, i) => {
      const end = i + 1 < cuts.length ? shift(cuts[i + 1] as string, -1) : to
      return { start, end, last: i + 1 === cuts.length, rented: spans.some((s) => s.usage === 'vermietet' && s.from <= start && s.to >= end), by: own.filter((t) => t.start <= start && endOf(t) >= end) }
    })
    // Läuft ein Mietverhältnis über eine Unterbrechung hinweg in eine zweite vermietete Zeit desselben Zeitraums, zählt für die
    // Kosten nur die erste (`usage.tenancy-conflict` sagt es); die spätere ist dann leer.
    for (const t of own) {
      let [seen, over] = [false, false]
      for (const p of parts) {
        if (p.end < snapshot.period.from || p.start > snapshot.period.to) continue
        const counts = p.rented && p.by.includes(t)
        if (counts && over) p.by = p.by.filter((x) => x !== t)
        else if (counts) seen = true
        else if (seen) over = true
      }
    }
    const here = { backwards: all.some((t) => endOf(t) < t.start), unrented: parts.some((p) => !p.rented && p.by.length > 0), overlap: parts.some((p) => p.rented && p.by.length > 1) }
    if (!here.backwards && !here.unrented && !here.overlap) return all
    for (const key of ['backwards', 'unrented', 'overlap'] as const) if (here[key]) lage[key] = true
    for (const t of all) pieces.set(t.id, [])
    return parts.flatMap((p, i) => {
      const [first] = p.by
      if (!p.rented || !first) return []
      const id = `stück:${unit.id}:${i}`
      for (const t of p.by) pieces.get(t.id)?.push(id)
      // Jedes Stück trägt seinen Anteil als Mieter, auch das einer Pauschale: gefragt ist hier nur, wie viel es ist.
      const { heatingModel: _model, costModel: _cost, ...plain } = first
      return [{ ...plain, id, tenantName: id, start: p.start === from ? first.start : p.start, end: p.last ? first.end : p.end }]
    })
  })
  if (!lage.unrented && !lage.overlap && !lage.backwards) return null
  if (snapshot.tenancies.some((t) => pieces.has(t.id) && (t.heatingModel === 'selfSupply'))) return null
  return { snapshot: { ...snapshot, tenancies }, lage, pieces }
}

export type VerifiedUsers = {
  lage: UserLage
  pieces: ReadonlyMap<string, readonly string[]>
  // Die Abrechnung, die 0.29.0 für den zerlegten Bestand ausgibt.
  right: ComputedSettlement
  // Die Heizpositionen, deren Verteilung gegenüber 0.29.0 anders und heute richtig ist.
  changed: ReadonlySet<string>
  // Die Mietverhältnisse, die darin eine eigene Zeile haben; die übrigen (Pauschale) trägt der Vermieter.
  booked: ReadonlySet<string>
}
const noise = (amountCents: number): number => 1e-6 * Math.max(1, Math.abs(amountCents) / 100)
const UNBOOKED = ['flatRate', 'inclusive', 'notAgreed']

// Prüft jede Heizposition von heute gegen die Stücke von 0.29.0: jeder Mieter exakt die Summe seiner Stücke (auf den Cent
// gerundet), die Eigennutzung exakt, Pauschalen samt ihren Stücken, und alles zusammen der Betrag. `null`, wenn eine nicht stimmt.
// Ohne geänderte Position ist `changed` leer: Dann hat sich höchstens die Darstellung geändert (ein Wechsel weniger im Block).
export function verifiedUsers(snapshot: Snapshot, old: readonly Trace[], now: readonly Trace[]): VerifiedUsers | null {
  const split = splitUsers(snapshot)
  if (split === null) return null
  const traces: Trace[] = []
  const right = settle029.computeSettlement(structuredClone(split.snapshot), { onAllocation: (t) => traces.push(t as unknown as Trace) })
  const heating = new Set(snapshot.costItems.filter((x) => x.key === 'heatingSystem').map((x) => x.id))
  const plants = new Set((snapshot.heatingPlants ?? []).map((p) => p.id))
  const changed = new Set<string>()
  const booked = new Set<string>()
  for (const t of now) {
    // Eine Heizposition, ihr Übertrag (`…:<Position>`) oder der Restbestand einer Anlage (`stock:<Anlage>:<Heizperiode>:in|out`).
    if (!t.costItemId.split(':').some((part) => heating.has(part) || plants.has(part))) continue
    if (JSON.stringify(old.find((x) => x.costItemId === t.costItemId)) === JSON.stringify(t)) continue
    const want = traces.find((x) => x.costItemId === t.costItemId)
    if (!want || want.amountCents !== t.amountCents) return null
    const slack = noise(t.amountCents)
    const exact = (x: Trace, who: readonly string[]): number => x.lines.filter((l) => who.includes(l.recipient)).reduce((a, l) => a + l.exact, 0)
    let unbooked = exact(want, UNBOOKED)
    for (const tenancy of snapshot.tenancies) {
      const line = t.lines.find((l) => l.recipient === tenancy.id)
      const share = exact(want, split.pieces.get(tenancy.id) ?? [tenancy.id])
      if (!line) { if (split.pieces.has(tenancy.id)) unbooked += share; continue }
      booked.add(tenancy.id)
      if (Math.abs(line.exact - share) > slack || Math.abs(line.cents - share) >= 1 + slack) return null
    }
    if (Math.abs(exact(t, UNBOOKED) - unbooked) > slack || Math.abs(exact(t, ['selfUse']) - exact(want, ['selfUse'])) > slack) return null
    if (t.lines.reduce((a, l) => a + l.cents, 0) !== t.amountCents || Math.abs(t.lines.reduce((a, l) => a + l.exact, 0) - t.amountCents) > slack) return null
    changed.add(t.costItemId)
  }
  return { lage: split.lage, pieces: split.pieces, right, changed, booked }
}
