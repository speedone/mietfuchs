// Nachberechnung zu einer Abrechnung unter Vorbehalt (#1021), rein. **Keine zweite Verteilregel**: Gerechnet wird mit der
// heutigen Berechnung des Zeitraums (`computeSettlement`), Position für Position gegen das, was dem Mieter schon berechnet
// ist, und nur in den gewählten vorbehaltenen Kostenarten. Der Rest der Abrechnung ist endgültig (BGH VIII ZR 264/12,
// Rn. 10). Deshalb gilt: Saldo der Abrechnung plus Nachberechnung = Saldo einer von Anfang an vollständigen Abrechnung,
// auf den Cent, solange sich nur diese Kostenarten geändert haben und keine Erhöhung an der Frist scheitert
// (supplement-invariant.test.ts).
import { createHash } from 'node:crypto'
import type { CostItem, RowHeatingPlant, SettlementRow, Statement, StatementLetter, SupplementPreview, SupplementReplacement, SupplementRow, SupplementStand, SupplementStatement, UndistributedItem } from '../../shared/types.ts'
import { quotedCategories, supplementLetterOf, supplementLimit } from '../../shared/supplement.ts'
import { euro } from '../../shared/costItem.ts'
import { isNonResidential } from '../../shared/unitKind.ts'
import { HEATING_CATEGORY } from '../../shared/heating.ts'
import { andList } from '../../shared/wording.ts'
import { compareText } from './apportion.ts'
import { agreedItems, onlyRounded, type RoundedPart } from './settlementDiff.ts'
import { openFrozen } from './frozenStand.ts'

type Current = { statements: readonly Statement[]; landlord: { rows: readonly SettlementRow[] }; undistributed?: readonly UndistributedItem[] }
type HeatingItem = Pick<CostItem, 'id' | 'heatingPlantId' | 'heatingPart' | 'fuelDeliveryId'>
type Billed = { cents: number; laborCents: number; row: Pick<SettlementRow, 'category' | 'description' | 'keyLabel' | 'basisText' | 'labor35aKind' | 'totalCents' | 'heatingPlant'> }

export const reservationsIn = (frozen: unknown): string[] => {
  const list: unknown = Reflect.get(openFrozen(frozen) ?? {}, 'reservations')
  return Array.isArray(list) ? list.filter((c): c is string => typeof c === 'string') : []
}
// Vorbehalte gibt es erst seit #1021; ein Stand mit Vorbehalt trägt also die Zeilen in der heutigen Gestalt.
const statementsIn = (frozen: unknown): readonly Statement[] => {
  const list: unknown = Reflect.get(openFrozen(frozen) ?? {}, 'statements')
  return Array.isArray(list) ? (list as Statement[]) : []
}
export const openReservations = (reservations: readonly string[], stands: readonly SupplementStand[]): string[] =>
  reservations.filter((c) => !stands.some((s) => s.categories.includes(c)))

// Was dem Mieter schon berechnet ist, je Position: die Abrechnung, dann jede Nachberechnung darüber. Eine zurückgehaltene
// Erhöhung wurde ihm nie berechnet und zählt nicht. **Alle Kostenarten**: Wechselt eine Position nach dem Abschluss die
// Kostenart, bleibt sie an ihrer Kennung dieselbe; sonst wäre sie doppelt berechnet oder stünde als entfallen da.
function billedRows(st: Statement, earlier: readonly SupplementStand[]): Map<string, Billed> {
  const out = new Map<string, Billed>()
  for (const r of st.rows) out.set(r.costItemId, { cents: r.shareCents, laborCents: r.labor35aCents ?? 0, row: r })
  for (const s of earlier) {
    const own = s.statements.find((x) => x.tenancyId === st.tenancyId)
    for (const r of own?.rows ?? []) out.set(r.costItemId, { cents: r.nowCents, laborCents: r.labor35aCents ?? 0, row: r })
  }
  return out
}

const sum = (list: readonly number[]): number => list.reduce((a, b) => a + b, 0)
const byCategory = (rows: readonly SettlementRow[]): Map<string, number> => {
  const out = new Map<string, number>()
  for (const r of rows) out.set(r.category, (out.get(r.category) ?? 0) + r.shareCents)
  return out
}

type Position = { category: string; description: string; totalCents: number }
type Changed = { fresh: Map<string, Position>; gone: Map<string, Position> }
// Neu: heute da, aber noch keinem Mieter berechnet. Entfallen: berechnet, heute nicht mehr da.
function changedPositions(billedOf: ReadonlyMap<string, ReadonlyMap<string, Billed>>, current: Current, chosen: ReadonlySet<string>): Changed {
  const position = (r: Position): Position => ({ category: r.category, description: r.description, totalCents: r.totalCents })
  const shares = current.statements.flatMap((s) => s.rows)
  const own = (r: SettlementRow | Billed['row'], id: string) => chosen.has(r.category) && !isDeduction(id, r.totalCents)
  const today = new Map([...current.landlord.rows, ...shares].filter((r) => own(r, r.costItemId)).map((r) => [r.costItemId, position(r)]))
  const there = new Set([...today.keys(), ...shares.map((r) => r.costItemId)])
  const billed = new Map([...billedOf.values()].flatMap((m) => [...m].filter(([id, b]) => b.cents !== 0 && own(b.row, id)).map(([id, b]) => [id, position(b.row)] as const)))
  const known = new Set([...billedOf.values()].flatMap((m) => [...m.keys()]))
  return { fresh: new Map([...today].filter(([id]) => !known.has(id))), gone: new Map([...billed].filter(([id]) => !there.has(id))) }
}
// Wie viel der Erhöhungen, die an der Frist scheitern, schon bei einer früheren Nachberechnung zurückblieb. Je Kostenart zählt
// die letzte, die sie enthielt: Hat die nichts zurückgehalten, ist die Erhöhung seitdem neu.
function heldBefore(tenancyId: string, held: readonly { category: string; cents: number }[], earlier: readonly SupplementStand[]): number {
  const lastOf = (c: string) => earlier.findLast((s) => s.categories.includes(c))
  return sum([...new Set(held.map((x) => lastOf(x.category)))].map((stand) => {
    const before = stand?.statements.find((x) => x.tenancyId === tenancyId)?.withheld
    return before === undefined ? 0 : Math.min(before.cents, sum(held.filter((x) => lastOf(x.category) === stand && before.categories.includes(x.category)).map((x) => x.cents)))
  }))
}

// #1373: Ist bei allen Mietern nur gerundet (`onlyRounded`), etwa weil eine neuere Version Leerstand in zwei Zeilen statt in
// einer führt, gibt es dafür keine Nachberechnung. Nur für alle zusammen: Hat sich bei einem etwas verschoben, gehört der Cent
// eines anderen dazu.
const partOf = (r: SettlementRow | SupplementRow, shareCents: number): RoundedPart => ({ totalCents: r.totalCents, shareCents, laborCents: r.labor35aCents ?? 0, ...(r.labor35aKind === undefined ? {} : { laborKind: r.labor35aKind }) })
function roundingOnly(before: readonly Statement[], billedOf: ReadonlyMap<string, ReadonlyMap<string, Billed>>, now: ReadonlyMap<string, Statement>, chosen: ReadonlySet<string>, agreed: ReadonlySet<string>): boolean {
  let differs = false
  for (const st of before) {
    const cur = now.get(st.tenancyId)
    const billed = billedOf.get(st.tenancyId)
    if (st.scope === 'heating' || !cur || !billed) continue
    const is = new Map(cur.rows.filter((r) => chosen.has(r.category) || chosen.has(billed.get(r.costItemId)?.row.category ?? '')).map((r) => [r.costItemId, partOf(r, r.shareCents)]))
    const was = new Map([...billed].filter(([id, b]) => is.has(id) || chosen.has(b.row.category)).map(([id, b]): [string, RoundedPart] =>
      [id, { totalCents: b.row.totalCents, shareCents: b.cents, laborCents: b.laborCents, ...(b.row.labor35aKind === undefined ? {} : { laborKind: b.row.labor35aKind }) }]))
    if (!onlyRounded(was, is, agreed)) return false
    if ([...new Set([...was.keys(), ...is.keys()])].some((id) => (was.get(id)?.shareCents ?? 0) !== (is.get(id)?.shareCents ?? 0) || (was.get(id)?.laborCents ?? 0) !== (is.get(id)?.laborCents ?? 0))) differs = true
  }
  return differs
}

// Zeilen, die keine eigenen Kosten sind, sondern ein Abzug davon (calc.ts, `SettlementRow.kind`): der Anteil des Vermieters an
// CO₂-Kosten und Netzentgelten, der Endbestand im Vorrat, der Teil einer Rechnung für eine andere Heizperiode.
const PLANT_ROW = /^(co2|gmodg|stock):(.+):\d{4}-\d{2}(?::(in|out))?$/
const CARRY_ROW = /^fuel:[^:]+:[^:]+:[^:]+:(.+)$/
const isDeduction = (id: string, totalCents: number): boolean => {
  const m = PLANT_ROW.exec(id)
  return m ? m[3] !== 'in' : CARRY_ROW.test(id) && totalCents < 0
}
const heatingPlantOf = (item: HeatingItem): RowHeatingPlant =>
  ({ id: item.heatingPlantId ?? null, part: item.fuelDeliveryId != null || item.heatingPart === 'fuel' ? 'fuel' : item.heatingPart == null ? 'whole' : 'other' })
// Schreibt beim Abschluss mit Vorbehalt an jede Heizzeile ihre Anlage: Wird die Position danach gelöscht, wüsste die
// Nachberechnung sonst nicht, welcher CO₂-Abzug zu ihr gehört.
export function withHeatingPlants(statements: readonly Statement[], items: readonly HeatingItem[]): Statement[] {
  const byId = new Map(items.map((c) => [c.id, c]))
  return statements.map((st) => ({
    ...st, rows: st.rows.map((r) => {
      const item = r.category === HEATING_CATEGORY && !PLANT_ROW.test(r.costItemId) ? byId.get(CARRY_ROW.exec(r.costItemId)?.[1] ?? r.costItemId) : undefined
      return item === undefined ? r : { ...r, heatingPlant: heatingPlantOf(item) }
    }),
  }))
}
// `plant` null: gelöscht, bei mehreren Anlagen, und der Abschluss hält die Anlage nicht fest (vor diesem Feld abgeschlossen)
type PlantOf = (costItemId: string) => { plant: string | null; fuel: RowHeatingPlant['part'] | 'unknown' } | null
function plantFinder({ heatingItems = [], current, frozen, earlier }: SupplementInput): PlantOf {
  const items = new Map(heatingItems.map((c) => [c.id, heatingPlantOf(c)]))
  const rows = statementsIn(frozen).flatMap((s) => s.rows)
  const noted = new Map([...rows, ...earlier.flatMap((s) => s.statements.flatMap((x) => x.rows))].flatMap((r) => (r.heatingPlant ? [[r.costItemId, r.heatingPlant] as const] : [])))
  const heating = new Set(rows.filter((r) => r.category === HEATING_CATEGORY).map((r) => r.costItemId))
  const plants = new Set([...current.statements.flatMap((s) => s.rows), ...rows].flatMap((r) => PLANT_ROW.exec(r.costItemId)?.[2] ?? []))
  const only = plants.size === 1 ? [...plants][0] : undefined
  // Gehört eine Position heute zu einer anderen Anlage als beim Abschluss, zählen die Abzüge beider zusammen.
  const moved = new Map([...noted].flatMap(([id, was]) => { const now = items.get(id)?.id; return was.id !== null && now != null && now !== was.id ? [[was.id, now] as const] : [] }))
  const same = (plant: string): string => {
    const seen = new Set<string>()
    let at = plant
    for (let next = moved.get(at); next !== undefined && !seen.has(at); next = moved.get(at)) { seen.add(at); at = next }
    return seen.has(at) ? [...seen].sort(compareText)[0] ?? at : at
  }
  return (id) => {
    const row = PLANT_ROW.exec(id)
    if (row) return { plant: same(row[2] ?? ''), fuel: 'fuel' }
    const carried = CARRY_ROW.exec(id)?.[1]
    const item = items.get(carried ?? id) ?? noted.get(id)
    if (item) return item.id === null ? null : { plant: same(item.id), fuel: carried !== undefined ? 'fuel' : item.part }
    if (!heating.has(id) || plants.size === 0) return null
    return { plant: only ?? null, fuel: 'unknown' }
  }
}

// Nach der Frist: was dem Mieter bleibt und was zurückbleibt. Jede Position zählt für sich. **Ein Abzug zählt mit seinen
// Kosten**: Der Teil für eine andere Heizperiode mit seiner Rechnung, der CO₂-Abzug und der Endbestand mit dem Brennstoff der
// Anlage. Sinkt der Abzug, mindert das zuerst ein Guthaben daraus; steigt er, zuerst die zurückbleibende Erhöhung. Zu einer
// entfallenen Position gehört der Teil des alten Abzugs, der auf sie entfiel; sonst bekäme der Mieter mehr zurück, als er zahlt.
function splitLate(rows: readonly SupplementRow[], positionOf: (r: SupplementRow) => string, plantOf: PlantOf): { kept: SupplementRow[]; held: { category: string; cents: number }[]; unclear: SupplementRow[] } {
  type Part = { rows: SupplementRow[]; category: string; before: number; now: number; difference: number }
  const partOf = (list: SupplementRow[]): Part => ({
    rows: list, category: list[0]?.category ?? '', before: sum(list.map((r) => r.beforeCents)), now: sum(list.map((r) => r.nowCents)), difference: sum(list.map((r) => r.differenceCents)),
  })
  const deducted = (r: SupplementRow) => isDeduction(r.costItemId, r.nowCents !== 0 ? r.totalCents : r.beforeCents)
  const byPosition = new Map<string, SupplementRow[]>()
  const deductions = new Map<string, SupplementRow[]>()
  const put = (map: Map<string, SupplementRow[]>, key: string, r: SupplementRow) => map.set(key, [...(map.get(key) ?? []), r])
  for (const r of rows) {
    const invoice = deducted(r) ? CARRY_ROW.exec(r.costItemId)?.[1] : undefined
    const main = invoice === undefined ? undefined : rows.find((x) => x.costItemId === invoice)
    const plant = deducted(r) && main === undefined ? plantOf(r.costItemId)?.plant : undefined
    if (typeof plant === 'string') put(deductions, plant, r)
    else put(byPosition, positionOf(main ?? r), r)
  }
  const kept = new Set<SupplementRow>()
  // Eine gelöschte Position, deren Anlage niemand mehr kennt: Ihr Guthaben ist um einen unbekannten Abzug zu hoch und wird
  // nicht still erstattet, sondern genannt; ein Abzug ohne Kosten daneben gehört dann wohl zu ihr.
  const unclear: SupplementRow[] = []
  const changedRows = new Map<SupplementRow, SupplementRow>()
  const held: { category: string; cents: number }[] = []
  const settle = (p: Part) => { if (p.difference > 0) held.push({ category: p.category, cents: p.difference }); else for (const r of p.rows) kept.add(r) }
  const parts = [...byPosition].map(([id, list]) => ({ ...partOf(list), id }))
  const lostPlant = (p: Part) => p.difference < 0 && p.rows.every((r) => { const x = plantOf(r.costItemId); return x !== null && x.plant === null })
  const taken = new Set<Part>()
  for (const [plant, list] of deductions) {
    // Der Brennstoff der Anlage; ohne so gekennzeichnete Position die Abrechnung des Messdienstes als Ganzes, sonst alles.
    const kinds = parts.flatMap((p) => { const found = p.rows.map((r) => plantOf(r.costItemId)).filter((x) => x?.plant === plant); return found.length === 0 ? [] : [{ p, fuel: found.map((x) => x?.fuel) }] })
    const kind = (['fuel', 'whole', 'other', 'unknown'] as const).find((k) => kinds.some((x) => x.fuel.includes(k)))
    const sure = kinds.filter((x) => x.fuel.includes(kind)).map((x) => x.p)
    // Von einer gelöschten Position ist die Art unbekannt. Wo sonst nichts der Brennstoff von damals sein kann, war sie es.
    const base = sure.some((p) => p.before > 0) ? sure : [...new Set([...sure, ...kinds.filter((x) => x.fuel.includes('unknown')).map((x) => x.p)])]
    const own = partOf(list)
    if (base.length === 0) { if (own.difference <= 0 || !parts.some(lostPlant)) settle(own); continue }
    for (const p of base) taken.add(p)
    const raised = base.filter((p) => p.difference > 0)
    const fallen = base.filter((p) => p.difference <= 0)
    const whole = sum(base.map((p) => Math.max(0, p.before)))
    // Erst multiplizieren, dann teilen: Mit dem schon geteilten Bruch fiele ein halber Cent auf die falsche Seite (#1432).
    const lost = sum(fallen.filter((p) => p.now === 0).map((p) => Math.max(0, p.before)))
    const freed = new Map(list.map((r) => [r, whole === 0 ? 0 : Math.round((0 - r.beforeCents * lost) / whole) + 0]))
    const up = sum(raised.map((p) => p.difference))
    const down = sum(fallen.map((p) => p.difference)) + sum([...freed.values()])
    const rest = own.difference - sum([...freed.values()])
    const more = rest < 0 ? Math.max(0, up + rest) : up + Math.max(0, down + rest)
    const less = rest < 0 ? down + Math.min(0, up + rest) : Math.min(0, down + rest)
    if (more > 0) held.push({ category: own.category, cents: more })
    if (more > 0 && less === 0) continue
    for (const p of more > 0 ? fallen : base) for (const r of p.rows) kept.add(r)
    for (const r of list) {
      const part = freed.get(r) ?? 0
      if (more === 0 || rest >= 0) kept.add(r)
      else if (part !== 0) {
        kept.add(r)
        const nowCents = r.beforeCents + part
        changedRows.set(r, { ...r, nowCents, differenceCents: part, ...(nowCents === 0 ? { totalCents: 0 } : {}) })
      }
    }
  }
  for (const p of parts) if (!taken.has(p)) { if (lostPlant(p)) unclear.push(...p.rows); else settle(p) }
  return { kept: rows.filter((r) => kept.has(r)).map((r) => changedRows.get(r) ?? r), held, unclear }
}
// Wörter, die zur Leistung nichts sagen: Jahreszahlen und was nur Schätzung und Rechnung unterscheidet
const EMPTY_WORD = /^(\p{L}|\d+|gesch(ä|ae)tzt\w*|sch(ä|ae)tz\w*|vorl(ä|ae)ufig\w*|endg(ü|ue)ltig\w*|abschl(a|ä|ae)g\w*|(jahres|schluss)?(rechnung|bescheid)|und|f(ü|ue)r|neu)$/u
const wordsOf = (text: string): Set<string> => new Set(text.normalize('NFC').toLocaleLowerCase('de').split(/[^\p{L}\p{N}]+/u).filter((w) => w !== '' && !EMPTY_WORD.test(w)))
// Ob zwei Positionen einer Kostenart nach ihrer Bezeichnung dieselbe Leistung sein können: alle Wörter der kürzeren stehen in der
// längeren. Wörter der Kostenart selbst sagen allein nichts. Nur für den Vorschlag; den Rechnungssteller kennt die Abrechnung nicht.
export function sameService(a: Pick<Position, 'category' | 'description'>, b: Pick<Position, 'category' | 'description'>): boolean {
  const [short, long] = [wordsOf(a.description), wordsOf(b.description)].sort((x, y) => x.size - y.size)
  if (!short || !long || short.size === 0 || ![...short].every((w) => long.has(w))) return false
  const general = wordsOf(a.category)
  return short.size === long.size || [...short].some((w) => !general.has(w))
}
// Was der Vermieter nach der Frist zuordnen kann. Ein Vorschlag nur, wenn genau eine neue und eine entfallene zusammenpassen;
// gerechnet wird mit ihm erst, wenn er bestätigt ist. `lessOf`: um wie viel die Zuordnung die Guthaben zusammen kürzt.
function replacementsOf({ fresh, gone }: Changed, ids: ReadonlySet<string>, lessOf: (id: string, old: string) => number): SupplementReplacement[] {
  return [...fresh].filter(([id]) => ids.has(id)).flatMap(([costItemId, p]) => {
    const same = [...gone].filter(([, g]) => g.category === p.category)
    if (same.length === 0) return []
    const fitting = same.filter(([, g]) => sameService(p, g))
    const only = fitting.length === 1 ? fitting[0] : undefined
    const suggested = only && [...fresh.values()].filter((x) => x.category === p.category && sameService(x, only[1])).length === 1 ? only[0] : undefined
    return [{
      costItemId, ...p, options: same.map(([id, g]) => ({ costItemId: id, description: g.description, totalCents: g.totalCents, lessCents: lessOf(costItemId, id) })),
      ...(suggested === undefined ? {} : { suggested }),
    }]
  })
}

export type SupplementInput = {
  frozen: unknown
  // frühere Nachberechnungen dieser Abrechnung, die älteste zuerst
  earlier: readonly SupplementStand[]
  current: Current
  letters: Readonly<Record<string, StatementLetter>>
  categories: readonly string[]
  title: string
  period: string
  deadline: string
  today: string
  receivedOn: string | null
  // „Nachzahlungen trotzdem fordern“ nach Ablauf der Frist
  claimLate: boolean
  // Vom Vermieter bestätigt: welche neue Position (Kennung) welche entfallene ersetzt, weil sie dieselbe Leistung betrifft
  replaces?: Readonly<Record<string, string>>
  sentAtOf: (tenancyId: string) => string | null
  // Die Kostenpositionen des Objekts mit ihrer Heizanlage: sagen, zu welcher Position ein Abzug gehört (`chargePositions`)
  heatingItems?: readonly HeatingItem[]
}

// Ein Text: warum sich nichts rechnen lässt.
export function supplementOf(i: SupplementInput): SupplementPreview | string {
  const result = computed(i)
  if (typeof result === 'string') return result
  const { stand, notes, lateCents, lateEarlier, separate, changed, lateFresh } = result
  // Die Folge einer Zuordnung aus derselben Rechnung, einmal ohne und einmal mit ihr; die übrigen bleiben, wie bestätigt
  const credit = (replaces: Record<string, string>): number => {
    const x = computed({ ...i, replaces })
    return typeof x === 'string' ? 0 : sum(x.stand.statements.map((s) => s.balanceCents))
  }
  const replacements = replacementsOf(changed, lateFresh, (id, old) => {
    const { [id]: _own, ...others } = i.replaces ?? {}
    return credit(others) - credit({ ...others, [id]: old })
  })
  return {
    stand, notes, lateCents, ...(lateEarlier.length > 0 ? { lateEarlier } : {}), ...(separate ? { separate } : {}), ...(replacements.length > 0 ? { replacements } : {}),
    token: createHash('sha256').update(JSON.stringify({ stand, notes, lateCents, replacements })).digest('hex').slice(0, 32),
  }
}
type Computed = { stand: SupplementStand; notes: string[]; lateCents: number; lateEarlier: { tenantName: string; cents: number }[]; separate?: { categories: string[]; cents: number }; changed: Changed; lateFresh: ReadonlySet<string> }
function computed(i: SupplementInput): Computed | string {
  const chosen = new Set(i.categories)
  const reserved = reservationsIn(i.frozen)
  const before = statementsIn(i.frozen)
  const now = new Map(i.current.statements.map((s) => [s.tenancyId, s]))
  const categoryOf = new Map(i.current.landlord.rows.map((r) => [r.costItemId, r.category]))
  const limit = supplementLimit(i.deadline, i.receivedOn)
  const late = i.today > limit
  const billedOf = new Map(before.filter((st) => st.scope !== 'heating').map((st) => [st.tenancyId, billedRows(st, i.earlier)]))
  // Eine Position gehört hierher, wenn sie in einer gewählten Kostenart steht oder darin berechnet wurde.
  const billedHere = new Set([...billedOf.values()].flatMap((m) => [...m].filter(([, b]) => chosen.has(b.row.category)).map(([id]) => id)))
  const blocked = (i.current.undistributed ?? []).filter((u) => chosen.has(categoryOf.get(u.costItemId) ?? '') || billedHere.has(u.costItemId))
  if (blocked.length > 0) {
    return `Diese Kosten sind noch nicht verteilt, weil Angaben fehlen oder sich widersprechen: ${andList(blocked.map((u) => `„${u.description}“ (${euro(u.cents)})`))}. Beheben Sie das zuerst; auf der Seite Kosten steht die Position.`
  }
  const changed = changedPositions(billedOf, i.current, chosen)
  // Eine Zuordnung gilt nur von einer neuen zu einer entfallenen Position derselben Kostenart; jede andere zählt nicht, die Erhöhung bleibt dann zurück
  const replacedBy = (id: string): string | undefined => {
    const old = i.replaces?.[id]
    return old !== undefined && changed.gone.get(old)?.category === (changed.fresh.get(id)?.category ?? '') ? old : undefined
  }
  const rounded = roundingOnly(before, billedOf, now, chosen, agreedItems(i.current.landlord))
  const plantOf = plantFinder(i)
  const lateFresh = new Set<string>()
  const notes: string[] = []
  const statements: SupplementStatement[] = []
  const letters: SupplementStand['letters'] = {}
  let lateCents = 0
  const lateEarlier: Computed['lateEarlier'] = []
  const unclear: SupplementRow[] = []
  const vatNames: string[] = []
  const gone: string[] = []
  const elsewhere: string[] = []
  const stillOpen = new Set<string>()
  const covered = new Set(i.earlier.flatMap((s) => s.categories))
  for (const st of before) {
    if (st.scope === 'heating') continue
    const cur = now.get(st.tenancyId)
    if (st.charge !== undefined || cur?.charge !== undefined) { vatNames.push(st.tenantName); continue }
    const letter = i.letters[st.tenancyId]
    if (!cur || !letter) { gone.push(st.tenantName); continue }
    const billed = billedOf.get(st.tenancyId) ?? new Map<string, Billed>()
    const rows: SupplementRow[] = []
    const seen = new Set<string>()
    // Für den Hinweis auf einen anderen Schlüssel: die zugeordnete entfallene Position, sonst jede entfallene der Kostenart
    const gonePositions = [...billed].filter(([id, b]) => b.cents !== 0 && chosen.has(b.row.category) && !cur.rows.some((r) => r.costItemId === id)).map(([id, b]) => ({ id, ...b.row }))
    const beforeKey = (id: string, r: Billed['row'], nowCents: number): { beforeKeyLabel?: string } => {
      const old = billed.get(id)
      const keys = nowCents === 0 ? [] : (old ? [old.row] : gonePositions.filter((g) => (replacedBy(id) === undefined ? g.category === r.category : g.id === replacedBy(id)))).map((x) => x.keyLabel)
      return keys.some((k) => k !== r.keyLabel) ? { beforeKeyLabel: [...new Set(keys)].join(' bzw. ') } : {}
    }
    const row = (id: string, r: Billed['row'], totalCents: number, currentCents: number, currentLabor: number): void => {
      const old = billed.get(id)
      const beforeCents = old?.cents ?? 0
      const laborBefore = old?.laborCents ?? 0
      const [nowCents, laborNow] = rounded ? [beforeCents, laborBefore] : [currentCents, currentLabor]
      if (beforeCents === 0 && nowCents === 0) return
      const today = i.heatingItems?.find((c) => c.id === id)
      const plant = today && r.category === HEATING_CATEGORY ? heatingPlantOf(today) : old?.row.heatingPlant
      rows.push({
        // Hat die Position die gewählten Kostenarten inzwischen verlassen, steht sie unter der, in der sie berechnet wurde.
        costItemId: id, category: chosen.has(r.category) ? r.category : old?.row.category ?? r.category, description: r.description, keyLabel: r.keyLabel, ...beforeKey(id, r, nowCents), ...(r.basisText === undefined ? {} : { basisText: r.basisText }),
        totalCents, beforeCents, nowCents, differenceCents: nowCents - beforeCents,
        ...(laborNow !== 0 || laborBefore !== 0 ? { labor35aCents: laborNow, laborDifferenceCents: laborNow - laborBefore } : {}),
        ...(r.labor35aKind === undefined ? {} : { labor35aKind: r.labor35aKind }),
        ...(plant === undefined ? {} : { heatingPlant: plant }),
      })
    }
    for (const r of cur.rows) if (chosen.has(r.category) || chosen.has(billed.get(r.costItemId)?.row.category ?? '')) { seen.add(r.costItemId); row(r.costItemId, r, r.totalCents, r.shareCents, r.labor35aCents ?? 0) }
    // Eine Position, die es nicht mehr gibt (etwa die geschätzte, durch den Bescheid ersetzt)
    for (const [id, old] of billed) if (chosen.has(old.row.category) && !seen.has(id)) { seen.add(id); row(id, old.row, 0, 0, 0) }
    // Nach Ablauf der Frist darf die Korrektur das Ergebnis „weder in den Einzelpositionen noch insgesamt“ überschreiten (BGH
    // VIII ZR 190/06, Rn. 13): Jede Position zählt für sich, ein niedrigerer Bescheid gleicht keinen höheren aus, und eine neue
    // Position nicht das Guthaben einer entfallenen. Nur wenn der Vermieter bestätigt, dass die neue dieselbe Leistung betrifft
    // (die Rechnung ersetzt die Schätzung), sind beide eine Position; dazu, dass sie es von selbst wären, sagt das Urteil nichts.
    const positionOf = (r: SupplementRow): string => replacedBy(r.costItemId) ?? r.costItemId
    const applies = late && !isNonResidential(st.unitKind ?? null)
    const split = applies ? splitLate(rows, positionOf, plantOf) : { kept: rows, held: [], unclear: [] }
    lateCents += sum(split.held.map((x) => x.cents))
    const again = heldBefore(st.tenancyId, split.held, i.earlier)
    if (again > 0) lateEarlier.push({ tenantName: st.tenantName, cents: again })
    if (applies) for (const r of rows) if (r.differenceCents > 0 && changed.fresh.has(r.costItemId)) lateFresh.add(r.costItemId)
    const held = i.claimLate ? [] : split.held
    const kept = i.claimLate ? rows : split.kept
    if (!i.claimLate) unclear.push(...split.unclear)
    const statement: SupplementStatement = {
      tenancyId: st.tenancyId, unitId: st.unitId, tenantName: st.tenantName, unitName: st.unitName, ...(st.unitKind === undefined ? {} : { unitKind: st.unitKind }),
      rows: kept,
      ...(held.length > 0 ? { withheld: { categories: i.categories.filter((c) => held.some((x) => x.category === c)), cents: sum(held.map((x) => x.cents)) } } : {}),
      balanceCents: 0 - sum(kept.map((r) => r.differenceCents)),
    }
    statements.push(statement)
    letters[st.tenancyId] = supplementLetterOf(letter, statement, {
      earlier: i.earlier.filter((s) => s.statements.some((x) => x.tenancyId === st.tenancyId && x.rows.length > 0)).length,
      title: i.title, period: i.period, categories: i.categories, settledOn: i.sentAtOf(st.tenancyId), receivedOn: i.receivedOn, deadline: i.deadline, today: i.today,
    })
    // Was sich außerhalb der gewählten Kostenarten seit dem Abschluss geändert hat, gehört nicht hierher.
    const a = byCategory(st.rows.filter((r) => !seen.has(r.costItemId)))
    const b = byCategory(cur.rows.filter((r) => !seen.has(r.costItemId)))
    const otherCategories = [...new Set([...a.keys(), ...b.keys()])].filter((c) => !chosen.has(c) && (a.get(c) ?? 0) !== (b.get(c) ?? 0))
    for (const c of otherCategories) if (reserved.includes(c) && !covered.has(c)) stillOpen.add(c)
    if (st.prepaymentCents !== cur.prepaymentCents || otherCategories.some((c) => !reserved.includes(c))) elsewhere.push(st.tenantName)
  }
  const added = i.current.statements.filter((s) => s.scope !== 'heating' && !before.some((b) => b.tenancyId === s.tenancyId)).map((s) => s.tenantName)
  if (!rounded && unclear.length === 0 && statements.length > 0 && statements.every((s) => s.rows.every((r) => r.differenceCents === 0) && !s.withheld)) {
    notes.push(`Bei ${quotedCategories(i.categories)} hat sich seit ${i.earlier.length > 0 ? 'der letzten Nachberechnung' : 'dem Abschluss'} nichts geändert. Erfassen Sie die Rechnung oder den Bescheid zuerst auf der Seite Kosten in diesem Zeitraum.`)
  }
  if (rounded) notes.push('Die Kosten sind dieselben wie in der Abrechnung, der Anteil je Mieter unterscheidet sich an jeder Position und insgesamt höchstens um einen Cent, wie er beim Runden entsteht. Dafür stellt Mietfuchs nichts in Rechnung. Fehlt noch eine Rechnung oder ein Bescheid, erfassen Sie sie zuerst auf der Seite Kosten.')
  if (before.some((s) => i.sentAtOf(s.tenancyId) === null)) notes.push('Die Abrechnung ist nicht an alle Mieter als versendet eingetragen. Ist sie noch nicht verschickt, können Sie sie auch wieder öffnen und vollständig neu abschließen.')
  if (elsewhere.length > 0) notes.push(`Bei ${andList(elsewhere)} weicht die heutige Berechnung auch bei anderen Kosten oder den Vorauszahlungen von der Abrechnung ab. Die Nachberechnung enthält das nicht. Haben sich Flächen, Personen oder der Umlageschlüssel geändert, prüfen Sie die Beträge unten.`)
  if (stillOpen.size > 0) notes.push(`Auch bei ${quotedCategories([...stillOpen])} haben sich Kosten geändert, und die Abrechnung ist dort vorbehalten. Wählen Sie die Kostenart mit aus, wenn die Unterlagen vollständig sind.`)
  const separate = unclear.length > 0 ? { categories: [...new Set(unclear.map((r) => r.category))], cents: 0 - sum(unclear.map((r) => r.differenceCents)) } : undefined
  if (separate) {
    const names = [...new Set(unclear.map((r) => `„${r.description}“`))]
    notes.push(`${andList(names)} ${names.length === 1 ? 'ist' : 'sind'} gelöscht, und die Abrechnung hält nicht fest, zu welcher Heizanlage ${names.length === 1 ? 'die Position' : 'die Positionen'} gehörte${names.length === 1 ? '' : 'n'}. ` +
      `Berechnet waren den Mietern dafür zusammen ${euro(separate.cents)}, vor dem Abzug Ihres Anteils an den CO₂-Kosten. Dieses Guthaben fehlt in der Nachberechnung: Ziehen Sie den Abzug laut Abrechnung ab und erstatten Sie den Rest gesondert.`)
  }
  if (vatNames.length > 0) notes.push(`Für ${andList(vatNames)} (mit Umsatzsteuer) erstellt Mietfuchs keine Nachberechnung, denn die Abrechnung ist dort eine Rechnung, die zu berichtigen ist.`)
  if (gone.length > 0) notes.push(`${andList(gone)} steht heute nicht mehr in der Abrechnung dieses Zeitraums und fehlt deshalb in der Nachberechnung.`)
  if (added.length > 0) notes.push(`${andList(added)} kam nach dem Abschluss hinzu und hat keine Abrechnung bekommen, zu der es eine Nachberechnung geben könnte.`)
  if (statements.length === 0) return `Eine Nachberechnung ist für keinen Mieter möglich. ${notes.join(' ')}`
  const stand: SupplementStand = { title: i.title, categories: [...i.categories], receivedOn: i.receivedOn, limit, statements, letters }
  return { stand, notes, lateCents, lateEarlier, ...(separate ? { separate } : {}), changed, lateFresh }
}

// Je Mietverhältnis die Summe aller Nachberechnungen, wie `balanceCents` (positiv: Guthaben).
export function supplementBalances(stands: readonly SupplementStand[]): Map<string, number> {
  const out = new Map<string, number>()
  for (const s of stands) for (const st of s.statements) out.set(st.tenancyId, (out.get(st.tenancyId) ?? 0) + st.balanceCents)
  return out
}

// Je Mietverhältnis die zuletzt nachberechneten Positionen, für den Vergleich mit der heutigen Rechnung (#1373)
export function supplementParts(stands: readonly SupplementStand[]): Map<string, Map<string, RoundedPart>> {
  const out = new Map<string, Map<string, RoundedPart>>()
  for (const st of stands.flatMap((s) => s.statements)) {
    const own = out.get(st.tenancyId) ?? new Map<string, RoundedPart>()
    for (const r of st.rows) own.set(r.costItemId, partOf(r, r.nowCents))
    out.set(st.tenancyId, own)
  }
  return out
}
