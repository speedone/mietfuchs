// Woher weicht eine abgeschlossene Abrechnung von der heutigen Rechnung ab (#1373)? Rein; `db/closingReplay.ts` liefert dazu,
// was die heutige Berechnung aus den Angaben von damals macht. Damals abgeschlossen → heute mit den Angaben von damals: die
// Rechnung von Mietfuchs. Von dort → heute: geänderte Angaben. Beide Teile ergeben zusammen genau die Abweichung.
//
// Was eine Nachberechnung (#1021) schon berechnet hat, misst sich an den Angaben von deren Anlegen, nicht an denen des
// Abschlusses. Geht die Rechnung nicht auf, ist der Grund `unknown` und nie eine Vermutung.
import type { DeviationCause, SettlementComparison, SettlementRow, Statement, SupplementPreview, SupplementStand } from '../../shared/types.ts'
import { HEATING_CATEGORY } from '../../shared/heating.ts'
import { FROZEN_VERSION_FIELD, openFrozen } from './frozenStand.ts'

type Row = Pick<SettlementRow, 'costItemId' | 'category' | 'shareCents'>
type Computed = { statements: readonly (Pick<Statement, 'tenancyId' | 'balanceCents' | 'prepaymentCents' | 'charge'> & { rows: readonly Row[] })[] }
export type ReplayedTenant = { balanceCents: number; vatCents: number; prepaymentCents: number; shares: ReadonlyMap<string, number> }
export type Replayed = ReadonlyMap<string, ReplayedTenant>

const sharesOf = (rows: readonly Row[]): Map<string, number> => {
  const out = new Map<string, number>()
  for (const r of rows) out.set(r.costItemId, (out.get(r.costItemId) ?? 0) + r.shareCents)
  return out
}
export const replayedOf = (s: Computed): Replayed => new Map(s.statements.map((st) => [st.tenancyId, {
  balanceCents: st.balanceCents, vatCents: st.charge?.balance.vatCents ?? 0, prepaymentCents: st.prepaymentCents, shares: sharesOf(st.rows),
}]))
// Der eingefrorene Stand; null, wenn er sich nicht so lesen lässt.
export function frozenReplayed(frozen: unknown): Replayed | null {
  const statements: unknown = Reflect.get(openFrozen(frozen) ?? {}, 'statements')
  const readable = Array.isArray(statements) && statements.every((s: unknown) => s !== null && typeof s === 'object' && typeof Reflect.get(s, 'prepaymentCents') === 'number' && Array.isArray(Reflect.get(s, 'rows')))
  return readable ? replayedOf({ statements: statements as Computed['statements'] }) : null
}

export const closedVersionOf = (frozen: unknown): string | null => {
  const version: unknown = Reflect.get(openFrozen(frozen) ?? {}, FROZEN_VERSION_FIELD)
  return typeof version === 'string' ? version : null
}

const kindOf = (calculation: boolean, inputs: boolean): 'calculation' | 'inputs' | 'both' => (calculation ? inputs ? 'both' : 'calculation' : 'inputs')
const kindOfAll = (kinds: readonly (DeviationCause | undefined)[]): DeviationCause => {
  if (kinds.length === 0 || kinds.some((k) => k === undefined || k === 'unknown')) return 'unknown'
  return kinds.every((k) => k === kinds[0]) ? kinds[0] ?? 'unknown' : 'both'
}

// Zurückgehaltene Erhöhungen an Heizzeilen stehen verrechnet in der Nachberechnung (`splitLate`); daran lässt sich nichts messen.
const mixedHeating = (stand: SupplementStand, tenancyId: string): boolean =>
  stand.statements.some((x) => x.tenancyId === tenancyId && x.withheld !== undefined && x.rows.some((r) => r.category === HEATING_CATEGORY))

// Der Teil der Abweichung aus der Rechnung von Mietfuchs, Zeile für Zeile; null, wenn er sich nicht bestimmen lässt.
function calculationShare(tenancyId: string, frozen: ReplayedTenant, replays: readonly (Replayed | null)[], supplements: readonly SupplementStand[]): number | null {
  const billed = new Map([...frozen.shares].map(([id, cents]) => [id, { cents, at: 0 }]))
  for (const [k, s] of supplements.entries()) {
    if (mixedHeating(s, tenancyId)) return null
    for (const r of s.statements.find((x) => x.tenancyId === tenancyId)?.rows ?? []) billed.set(r.costItemId, { cents: r.nowCents, at: k + 1 })
  }
  const first = replays[0]?.get(tenancyId)
  if (!first) return null
  for (const id of first.shares.keys()) if (!billed.has(id)) billed.set(id, { cents: 0, at: 0 })
  let part = first.prepaymentCents - frozen.prepaymentCents
  for (const [id, b] of billed) {
    const then = replays[b.at]?.get(tenancyId)
    if (!then) return null
    part -= (then.shares.get(id) ?? 0) - b.cents
  }
  return part
}

// `replays`: je Ereignis (Abschluss, dann jede Nachberechnung) die heutige Berechnung mit den Angaben von damals; null, wenn der
// Verlauf das nicht hergibt.
export function withCause(cmp: SettlementComparison, frozen: Replayed | null, now: Replayed, replays: readonly (Replayed | null)[], supplements: readonly SupplementStand[]): SettlementComparison {
  if (cmp.deviations.length === 0) return cmp
  const deviations = cmp.deviations.map((d) => {
    const before = frozen?.get(d.tenancyId)
    const then = replays[0]?.get(d.tenancyId)
    const today = now.get(d.tenancyId)
    if (!frozen || replays[0] == null) return d
    // Nur auf einer Seite: ob das Mietverhältnis mit den Angaben von damals heute auch dabei wäre
    if (!before || !today) return { ...d, cause: kindOf(!before !== !then, !then !== !today) }
    if (!then) return d
    const calculation = supplements.length === 0 ? then.balanceCents - before.balanceCents : calculationShare(d.tenancyId, before, replays, supplements)
    if (calculation === null) return d
    const vatCalculated = then.vatCents !== before.vatCents
    const vatEntered = today.vatCents !== then.vatCents
    const cause = kindOf(calculation !== 0 || vatCalculated, d.differenceCents !== calculation || vatEntered)
    const { rounding, ...rest } = d
    return { ...rest, ...(rounding && cause === 'calculation' ? { rounding } : {}), cause, calculationCents: calculation }
  })
  const real = deviations.filter((d) => !d.rounding)
  return { ...cmp, deviations, cause: kindOfAll((real.length > 0 ? real : deviations).map((d) => d.cause)) }
}

// Dasselbe für die Vorschau einer Nachberechnung: nur die Zeilen, die sie in Rechnung stellt.
export function supplementCause(stand: SupplementStand, replays: readonly (Replayed | null)[], supplements: readonly SupplementStand[]): SupplementPreview['cause'] {
  let calculation = 0
  let calculated = false
  let entered = false
  for (const st of stand.statements) {
    for (const r of st.rows) {
      if (r.differenceCents === 0) continue
      const at = supplements.findLastIndex((s) => s.statements.some((x) => x.tenancyId === st.tenancyId && x.rows.some((y) => y.costItemId === r.costItemId))) + 1
      const then = replays[at]?.get(st.tenancyId)
      if (!then || [stand, ...supplements].some((s) => mixedHeating(s, st.tenancyId))) return { kind: 'unknown' }
      const part = (then.shares.get(r.costItemId) ?? 0) - r.beforeCents
      calculation -= part
      if (part !== 0) calculated = true
      if (part !== r.differenceCents) entered = true
    }
  }
  return calculated || entered ? { kind: kindOf(calculated, entered), calculationCents: calculation } : undefined
}
