// Zeilenfabrik und Umsatzsteuer je Quelle (#316, Umbau nach S1-6e). Jede Zeile einer Abrechnung, die einen Betrag trägt,
// entsteht über `makeRow`; dabei muss sie sagen, welche Steuer sie trägt (`RowVat`) und aus welcher Quelle sie stammt
// (`VatSource`). Das Ledger hält je Quelle die erwartete Steuer und die Steuer ihrer Zeilen fest. So kann eine Zeile ihre
// Steuer nicht mehr still verlieren: Wer `vat` vergisst, bekommt einen Fehler vom Übersetzer, und eine unbekannte Steuer
// steht als Lücke im Ledger statt als 0 an der Zeile.
//
// Rein und ohne Abhängigkeit auf calc.ts. `SettlementRow` bleibt unverändert: Die Art der Steuer steht nur im Ledger, an
// der Zeile steht wie bisher `inputVatCents` oder nichts.
import type { NoticeSubject, SettlementRow } from '../../shared/types.ts'
import type { SnapshotCostItem } from './snapshot.ts'
import { inputVatAssumedNone } from '../../shared/vat.ts'

// Woraus Zeilen entstehen; für jede Quelle gilt: Σ Steuer ihrer Zeilen (und ihrer Teilquellen) = erwartete Steuer.
export type VatSource =
  | { kind: 'costItem'; id: string } //                     Position (Mieter- und Vermieterzeilen)
  | { kind: 'synthetic'; id: string } //                    fuel:…:<Pos>, stock:…:in|out (verteilte Übertragsposition)
  | { kind: 'carry'; key: string } //                       fuel:<d>:<P>:<Q>: Übertragspositionen + Gegenbuchung, Erwartung 0
  | { kind: 'stock'; plantId: string; period: string } //   stock:<Anlage>:<P>: Zu- und Abgang + Gegenbuchung + Restbestand, Erwartung 0
  | { kind: 'pot'; key: string } //                         co2:…/gmodg:…: Abzüge + Vermieterzeile, Erwartung 0
  | { kind: 'refund'; id: string } //                       co2refund:<id>: Erstattung + Gegenzeile, Erwartung 0

// Wo eine unbekannte Steuer zu beheben ist: an der Position (`item`), am Vorrat (`stock`) oder an den Heizpositionen der
// Anlage (`plant`). `label` ist die Bezeichnung der Zeile, wie sie der Hinweis nennt.
export type VatGap = { subject: NoticeSubject | undefined; label: string; fix: 'item' | 'stock' | 'plant' }

export type RowVat =
  | { kind: 'known'; cents: number } //                                aus einer Angabe verteilt
  | { kind: 'none' } //                                                ausdrücklich keine (`inputVatAssumedNone`)
  | { kind: 'unknown'; gap: VatGap } //                                nie still 0
  | { kind: 'derived'; cents: number; from: readonly VatSource[] } //  aus anderen Quellen abgeleitet

// Ob eine bekannte Steuer von 0 als Feld erscheint; bildet die bisherige Ausgabe genau nach (Golden, vat-neutral).
export type VatShow = 'always' | 'nonZero'

export type RowDraft = Omit<SettlementRow, 'inputVatCents'>
declare const BUILT: unique symbol
export type BuiltRow = SettlementRow & { readonly [BUILT]: true }
export type BuiltItem = SnapshotCostItem & { readonly [BUILT]: true }

export type VatSide = 'tenant' | 'landlord'
export type VatEntry = { side: VatSide; tenancyId: string | null; cents: number | null }

export type VatLedger = {
  readonly gaps: Map<SettlementRow, VatGap> //              Zeilen mit unbekannter Steuer
  readonly itemGaps: Map<string, VatGap> //                 synthetische Positionen ohne bestimmbare Steuer
  readonly expected: Map<string, number | null> //          sourceKey → erwartete Steuer (null = unbekannt)
  readonly rows: Map<string, VatEntry[]> //                 sourceKey → Steuer der Zeilen dieser Quelle
  readonly parts: Map<string, string[]> //                  sourceKey → Teilquellen, deren Erwartung mitzählt
  readonly gapSources: Set<string> //                       Quellen, deren Summe nicht aufgehen kann (Lücke, Rest)
  readonly adopted: Set<SettlementRow> //                   aus einer Teilabrechnung (Weg b) übernommen
}
export type VatTrace = { source: string; expected: number | null; rows: VatEntry[]; parts: { source: string; expected: number | null }[]; gap: boolean }

export function createVatLedger(): VatLedger {
  return { gaps: new Map(), itemGaps: new Map(), expected: new Map(), rows: new Map(), parts: new Map(), gapSources: new Set(), adopted: new Set() }
}

export function sourceKey(s: VatSource): string {
  switch (s.kind) {
    case 'costItem': return `item:${s.id}`
    case 'synthetic': return `synthetic:${s.id}`
    case 'carry': return `carry:${s.key}`
    case 'stock': return `stock:${s.plantId}:${s.period}`
    case 'pot': return `pot:${s.key}`
    case 'refund': return `refund:${s.id}`
  }
}

// Die erwartete Steuer einer Quelle. Einmal gesetzt, bleibt sie (eine Position kann mehrmals verteilt werden, etwa je
// Teilabrechnung; die Erwartung ist dieselbe).
export function expectVat(ledger: VatLedger, source: VatSource, vat: number | null): void {
  const key = sourceKey(source)
  if (!ledger.expected.has(key)) ledger.expected.set(key, vat)
  if (vat === null) ledger.gapSources.add(key)
}

// Eine Teilquelle zählt mit ihrer Erwartung zur Summe der übergeordneten (Übertragspositionen einer Lieferung, Zu- und
// Abgang des Vorrats).
export function linkVat(ledger: VatLedger, parent: VatSource, child: VatSource): void {
  const key = sourceKey(parent)
  const list = ledger.parts.get(key) ?? []
  const c = sourceKey(child)
  if (!list.includes(c)) list.push(c)
  ledger.parts.set(key, list)
}

// Die Summe einer Quelle kann nicht aufgehen (etwa ein Rest, den niemand tragen kann); die Invariante überspringt sie.
export function markVatGap(ledger: VatLedger, source: VatSource): void {
  ledger.gapSources.add(sourceKey(source))
}

const centsOf = (vat: RowVat): number | null =>
  vat.kind === 'known' || vat.kind === 'derived' ? vat.cents : vat.kind === 'none' ? 0 : null

// Baut eine Zeile samt Steuer. `before` setzt das Feld vor diesen Schlüssel (die Reihenfolge der Felder bleibt wie
// bisher); ohne steht es am Ende.
export function makeRow(
  draft: RowDraft,
  vat: RowVat,
  at: { ledger: VatLedger; source: VatSource; side: VatSide; tenancyId: string | null; show: VatShow; before?: keyof SettlementRow },
): BuiltRow {
  const cents = centsOf(vat)
  const field = (vat.kind === 'known' || vat.kind === 'derived') && (at.show === 'always' || vat.cents !== 0)
  const row: Record<string, unknown> = {}
  let placed = !field
  for (const [k, v] of Object.entries(draft)) {
    if (!placed && k === at.before) { row.inputVatCents = cents; placed = true }
    row[k] = v
  }
  if (!placed) row.inputVatCents = cents
  const built = row as BuiltRow
  if (vat.kind === 'unknown') {
    at.ledger.gaps.set(built, vat.gap)
    at.ledger.gapSources.add(sourceKey(at.source))
  }
  const key = sourceKey(at.source)
  const list = at.ledger.rows.get(key) ?? []
  list.push({ side: at.side, tenancyId: at.tenancyId, cents })
  at.ledger.rows.set(key, list)
  return built
}

// Eine synthetische Position (Übertrag aus einer anderen Heizperiode, Zu- und Abgang des Vorrats) aus ihrer Vorlage. Die
// Steuerfelder der Vorlage (`inputVatCents`, `inputVatByRate`, `tenancyAmountsVat`) fallen weg und werden aus `vat`
// gesetzt; ohne Steuer (0) steht kein Feld. Die Erwartung der Quelle `synthetic` ist die Steuer der Position.
export function makeSyntheticItem(
  template: SnapshotCostItem,
  fields: Pick<SnapshotCostItem, 'id' | 'period' | 'amountCents' | 'description'> & Partial<Pick<SnapshotCostItem, 'heatingPlantId' | 'heatingPart' | 'fuelDeliveryId'>>,
  vat: RowVat,
  ledger: VatLedger,
): BuiltItem {
  const { labor35aCents: _labor, serviceFrom: _from, serviceTo: _to, inputVatCents: _vat, tenancyAmountsVat: _amountsVat, ...rest } = template
  const cents = centsOf(vat)
  const { description, ...head } = fields
  const item = { ...rest, ...head, ...(cents !== null && cents !== 0 ? { inputVatCents: cents } : {}), description } as BuiltItem
  const source: VatSource = { kind: 'synthetic', id: fields.id }
  expectVat(ledger, source, cents)
  if (vat.kind === 'unknown') ledger.itemGaps.set(fields.id, vat.gap)
  return item
}

// Die eine Regel „unbekannt“: Eine synthetische Position trägt, was das Ledger für sie festhält; eine Position der Liste
// ihre Angabe, ohne Angabe „keine“, wo das Gesetz keine Steuer kennt (`inputVatAssumedNone`), sonst ist sie unbekannt.
export function itemVat(item: Pick<SnapshotCostItem, 'id' | 'description' | 'category' | 'key' | 'inputVatCents'>, ledger: VatLedger, subject: NoticeSubject): RowVat {
  const gap = ledger.itemGaps.get(item.id)
  if (gap) return { kind: 'unknown', gap }
  const synthetic = ledger.expected.get(sourceKey({ kind: 'synthetic', id: item.id }))
  if (synthetic !== undefined && synthetic !== null) return { kind: 'known', cents: synthetic }
  if (item.inputVatCents != null) return { kind: 'known', cents: item.inputVatCents }
  if (inputVatAssumedNone(item)) return { kind: 'none' }
  return { kind: 'unknown', gap: { subject, label: item.description, fix: 'item' } }
}

// Leitet eine Steuer aus anderen ab: Ist eine davon unbekannt, ist es auch das Ergebnis (die erste Lücke); sonst rechnet
// `f` aus den bekannten Beträgen („keine“ zählt als 0).
export function deriveVat(parts: readonly RowVat[], f: (cents: readonly number[]) => number, from: readonly VatSource[]): RowVat {
  const unknown = parts.find((p) => p.kind === 'unknown')
  if (unknown) return unknown
  return { kind: 'derived', cents: f(parts.map((p) => centsOf(p) ?? 0)), from }
}

// Weg b: Die Zeilen einer Teilabrechnung werden übernommen, ihre Lücken und Spuren mit. Ihre Hinweise kommen aus der
// Teilabrechnung selbst; `adopted` hält fest, dass sie nicht noch einmal gemeldet werden.
export function adoptLedger(into: VatLedger, from: VatLedger): void {
  for (const [row, gap] of from.gaps) { into.gaps.set(row, gap); into.adopted.add(row) }
  for (const [id, gap] of from.itemGaps) if (!into.itemGaps.has(id)) into.itemGaps.set(id, gap)
  for (const row of from.adopted) into.adopted.add(row)
  // Spuren getrennt halten: Eine Position kann in der Teilabrechnung und hier verteilt sein.
  for (const [key, vat] of from.expected) into.expected.set(`${key}@part`, vat)
  for (const [key, list] of from.rows) into.rows.set(`${key}@part`, [...(into.rows.get(`${key}@part`) ?? []), ...list])
  for (const [key, list] of from.parts) into.parts.set(`${key}@part`, list.map((c) => `${c}@part`))
  for (const s of from.gapSources) into.gapSources.add(`${s}@part`)
}

// Zeilen einer Teilabrechnung (Weg b) sind dort über `makeRow` entstanden; übernommen tragen sie die Marke weiter und
// gelten als übernommen (keine zweiten Hinweise).
export function adoptRows(into: VatLedger, rows: readonly SettlementRow[]): BuiltRow[] {
  for (const r of rows) into.adopted.add(r)
  return rows as BuiltRow[]
}

export function traceOf(ledger: VatLedger): VatTrace[] {
  const keys = [...new Set([...ledger.expected.keys(), ...ledger.rows.keys()])]
  return keys.map((source) => ({
    source,
    expected: ledger.expected.get(source) ?? null,
    rows: ledger.rows.get(source) ?? [],
    parts: (ledger.parts.get(source) ?? []).map((c) => ({ source: c, expected: ledger.expected.get(c) ?? null })),
    gap: ledger.gapSources.has(source) || (ledger.rows.get(source) ?? []).some((r) => r.cents === null) ||
      (ledger.parts.get(source) ?? []).some((c) => ledger.gapSources.has(c) || (ledger.expected.get(c) ?? null) === null),
  }))
}
