// Vorschlag nach § 560 Abs. 4 BGB im Rumpfzeitraum (#208, Entwurf 3.7).
//
// Angemessen ist eine Vorauszahlung in Höhe der voraussichtlichen Kosten, auf Grundlage der letzten
// Abrechnung; ein abstrakter Zuschlag ist unzulässig (BGH VIII ZR 294/10). Nach einem vollen
// Zeitraum sind das dessen Kosten. Nach einem Rumpf muss hochgerechnet werden, und zwar je Position
// verschieden: Vier Wintermonate Heizung auf zwölf Monate nach Tagen ergäben fast das Dreifache.
// Diese Datei rechnet je Position den Faktor vom Betrag im Rumpf zum Jahresbetrag; calc.ts
// multipliziert ihn mit dem Anteil des Mieters.
//
// - Kalte Kosten (nach 3.4 auf den Rumpf geteilt): nach Tagen.
// - Brennstoff (`heating_part = 'fuel'`) mit Leistungszeitraum, eine Verbrauchsrechnung: Σ der
//   Beträge geteilt durch den Gradtagsanteil der Vereinigung ihrer Leistungszeiträume (C5, D3).
//   Genau zwölf Monate ergeben 1.000 ‰ und damit den Jahresbetrag. Mehrere Rechnungen werden nicht
//   einzeln hochgerechnet und addiert.
// - Brennstoff ohne Leistungszeitraum ist eine Lieferung (Öl, Flüssiggas, Pellets) und kein
//   Verbrauch: dann gilt die letzte volle Periode, sonst gibt es keinen Vorschlag (B4). Das gilt je Heizung, einer Anlage samt ihren
//   Nachfolgern: Das Vorjahr ersetzt nur den Brennstoff der Heizung, der der Zeitraum fehlt; die andere bleibt bei ihrer Hochrechnung (#1572).
// - Feste Heizpositionen (Wartung, Messdienst, Grundpreis) nach den Tagen ihres Leistungszeitraums
//   auf zwölf Monate; Positionen derselben Art über die Vereinigung ihrer Leistungszeiträume (A11,
//   D3). Ohne Leistungszeitraum die letzte volle Periode, sonst kein Vorschlag für diese Position.
//
// - Ist der Verbrauch gemessen (Bestandsrechnung des Vorrats) oder gehört ein Teil einer Rechnung in eine andere Heizperiode,
//   ergeben Rechnungen und Übertragszeilen zusammen den Brennstoff der Heizperiode. Er wird durch den Gradtagsanteil der Tage
//   geteilt, für die er in ihr gilt (`Carried`, #1478); der Leistungszeitraum einer Öllieferung zählt dann nicht.
// - Aus höchstens so viel Heizzeit, wie Juni bis August haben, folgt kein Jahr (`LEAST_FUEL_PERMILLE`): Der Verbrauch ist dann
//   vor allem Warmwasser, und aus 30 € im Juli würden 2.200 € im Jahr.
//
// Fehlt für den Brennstoff ein Faktor, gibt es keinen Vorschlag (R11): Der Rest ohne Brennstoff wäre
// zu niedrig. Ist keine Heizposition als Brennstoff gekennzeichnet, ebenso (D-R5): Welche Position
// Verbrauch ist, weiß Mietfuchs dann nicht.

import { degreeDayPermille, yearDaysFrom } from '../../shared/degreeDays.ts'
import { measure } from '../../shared/time/measure.ts'
import { union as unionSpans, type Span } from '../../shared/time/span.ts'
import { HEATING_CATEGORY } from '../../shared/heating.ts'
import type { DegreeDayTable } from '../../shared/law/heizkostenv.ts'
import type { BillingPeriod } from '../../shared/types.ts'
import { isFuelMarked } from './fuelStock.ts'
import type { SnapshotCostItem } from './snapshot.ts'

export type Undated = { ids: string[]; missing: string[]; counted: boolean }
export type AnnualBasis =
  // `annualAssumed`: kalte Positionen ohne Leistungszeitraum, als Jahresbetrag genommen (M3).
  // `scarce`: Brennstoff aus zu wenig Heizzeit, je Position die Promille. Wer ihn trägt, bekommt keinen Vorschlag.
  // `undated`: feste Heizpositionen derselben Art, von denen `missing` keinen Leistungszeitraum hat. Alle zählen mit dem Betrag der
  // letzten vollen Periode, ohne sie (`counted: false`) gar nicht (#1551).
  | { ok: true; factors: Map<string, number>; annualAssumed: string[]; scarce: Map<string, number>; undated: Undated[] }
  // `partialYear`: Ein Vorjahr gibt es, aber nach einem Tausch nur für einen Teil des Jahres.
  | { ok: false; reason: 'unmarked' | 'delivery'; costItemId: string; partialYear?: boolean }

// Die Übertragszeilen einer Heizanlage: `plantIds` ihre Folge (nach einem Kesseltausch heizen sie nacheinander), `spans` die Tage
// der Heizperiode, für die Rechnungen und Übertrag zusammen gelten.
export type Carried = { plantIds: ReadonlySet<string>; ids: readonly string[]; spans: readonly Span[] }

// Festlegung, kein Recht: Juni bis August haben zusammen 40 von 1.000 Promille der Gradtage.
const LEAST_FUEL_PERMILLE = 40

// `partial`: Anlagen, deren Brennstoff daraus nicht zählt, weil er nach einem Tausch nur für einen Teil des Jahres steht (#1571).
export type Previous = { period: BillingPeriod; items: readonly SnapshotCostItem[]; partial?: ReadonlySet<string> }

// Ein Zwölftel eines Jahresbetrags in Cent, kaufmännisch auf volle Euro. Der Jahresbetrag ist mit Brüchen gerechnet (Tage, Gradtage)
// und liegt als Gleitkommazahl um ein Milliardstel Cent neben dem genauen: 741,66 € × 1000/470 ist statt 157800 Cent etwas weniger, und
// der halbe Euro fiele auf 131 € statt auf 132 € (#1614). Deshalb zuerst auf ganze Millionstel Cent, dann in ganzen Zahlen.
const PARTS = 1_000_000
export const monthlyFullEuros = (yearlyCents: number): number =>
  Math.floor((Math.round(yearlyCents * PARTS) + 600 * PARTS) / (1200 * PARTS)) * 100

const rangeOf = (c: SnapshotCostItem): Span | null =>
  c.serviceFrom !== undefined && c.serviceTo !== undefined ? { from: c.serviceFrom, to: c.serviceTo } : null
const sum = (items: readonly SnapshotCostItem[]): number => items.reduce((a, c) => a + c.amountCents, 0)

// Positionen derselben Art (D3): gleicher Teil der Heizkosten, sonst gleiche Kostenart und
// Beschreibung, ohne Jahreszahl und ohne Groß- und Kleinschreibung („Wartung 2024“ ist im Folgejahr
// „Wartung 2025“).
const kindOf = (c: SnapshotCostItem): string =>
  c.heatingPart !== undefined ? `part:${c.heatingPart}` : `${c.category}|${c.description.replace(/\b(19|20)\d{2}\b/g, '').replace(/\s+/g, ' ').trim().toLowerCase()}`

// Faktor aus der letzten vollen Periode: deren Summe derselben Positionen, geteilt durch die jetzige.
function fromPrevious(now: readonly SnapshotCostItem[], previous: Previous | null, same: (c: SnapshotCostItem) => boolean): number | null {
  if (previous === null || previous.period.short) return null
  const before = previous.items.filter(same)
  const current = sum(now)
  if (before.length === 0 || current === 0) return null
  return sum(before) / current
}

export function annualFactors(
  period: BillingPeriod,
  items: readonly SnapshotCostItem[],
  previous: Previous | null,
  degreeDays: () => DegreeDayTable,
  carried: readonly Carried[] = [],
  // Die Heizung einer Anlage (sie und ihre Nachfolger). Ohne Angabe zählt aller Brennstoff als eine.
  lineOfPlant: (plantId: string) => string = () => '',
): AnnualBasis {
  // Brennstoff wie in der Abrechnung: gekennzeichnet oder mit einer Lieferung verknüpft (#1576).
  const isFuel = (c: SnapshotCostItem): boolean => c.category === HEATING_CATEGORY && isFuelMarked(c)
  const factors = new Map<string, number>()
  const scarce = new Map<string, number>()
  const heating = items.filter((c) => c.category === HEATING_CATEGORY)
  // Kalte Kosten (Durchsicht von #226, M3): nach den Tagen ihres Leistungszeitraums, die im Rumpf
  // liegen, gleichartige über die Vereinigung (wie D3). Eine Aprilrechnung steht für 30 Tage und
  // nicht für die 120 des Rumpfs; zwei Rechnungen derselben Art für Januar/Februar und März/April
  // zusammen für 120 Tage und nicht je für ein Jahr. Ohne Leistungszeitraum weiß Mietfuchs nicht,
  // welchen Teil des Jahres die Rechnung abdeckt, und nimmt sie als Jahresbetrag (Hinweis in calc.ts).
  const annualAssumed: string[] = []
  const undated: Undated[] = []
  const coldGroups = new Map<string, { item: SnapshotCostItem; range: Span }[]>()
  for (const c of items) {
    if (c.category === HEATING_CATEGORY) continue
    const r = rangeOf(c)
    const own = r === null ? null : { from: r.from > period.from ? r.from : period.from, to: r.to < period.to ? r.to : period.to }
    if (own === null || own.from > own.to) {
      // Ein Leistungszeitraum ganz außerhalb ist ein Fehler der Zuordnung (`period.item-outside`);
      // auch dann gilt der Betrag als Jahresbetrag.
      factors.set(c.id, 1)
      if (r === null) annualAssumed.push(c.id)
      continue
    }
    coldGroups.set(kindOf(c), [...(coldGroups.get(kindOf(c)) ?? []), { item: c, range: own }])
  }
  for (const group of coldGroups.values()) {
    const union = unionSpans(group.map((g) => g.range))
    const factor = yearDaysFrom(union[0]?.from ?? period.from) / measure('days', union)
    for (const g of group) factors.set(g.item.id, factor)
  }
  const byDegreeDays = (ids: readonly string[], permille: number): void => {
    for (const id of ids) {
      factors.set(id, permille > 0 ? 1000 / permille : 0)
      if (permille <= LEAST_FUEL_PERMILLE + 1e-9) scarce.set(id, permille)
    }
  }
  const settled = new Set<string>()
  for (const group of carried) {
    const mine = heating.filter((c) => isFuel(c) && c.heatingPlantId != null && group.plantIds.has(c.heatingPlantId)).map((c) => c.id)
    byDegreeDays([...mine, ...group.ids], degreeDayPermille(group.spans, degreeDays()))
    for (const id of mine) settled.add(id)
  }
  if (heating.length === 0) return { ok: true, factors, annualAssumed, scarce, undated }

  const fuel = heating.filter((c) => isFuel(c) && !settled.has(c.id))
  const first = heating[0]
  if (fuel.length === 0 && carried.length === 0) return { ok: false, reason: 'unmarked', costItemId: first?.id ?? '' }
  // Steht im Vorjahr oder an einer Lieferung ohne Zeitraum keine Anlage (abgeschlossene Zeiträume bekommen keine), lässt sich das Vorjahr nicht auf
  // die Heizungen teilen: Dann steht seine Summe für allen Brennstoff. Hat eine Heizung darin nichts und ist alles andere zugeordnet, fehlte sie.
  const before = (previous?.items ?? []).filter(isFuel)
  const bare = before.some((c) => c.heatingPlantId == null)
  const together = bare || (fuel.some((c) => c.heatingPlantId == null && rangeOf(c) === null)
    && fuel.every((c) => c.heatingPlantId == null || before.some((b) => lineOfPlant(b.heatingPlantId ?? '') === lineOfPlant(c.heatingPlantId ?? ''))))
  const lineOf = (c: SnapshotCostItem): string => (together ? '' : lineOfPlant(c.heatingPlantId ?? ''))
  const byLine = new Map<string, SnapshotCostItem[]>()
  for (const c of fuel) byLine.set(lineOf(c), [...(byLine.get(lineOf(c)) ?? []), c])
  const dated: { item: SnapshotCostItem; range: Span }[] = []
  for (const [line, list] of byLine) {
    const ranges = list.flatMap((item) => { const range = rangeOf(item); return range === null ? [] : [{ item, range }] })
    if (ranges.length === list.length) { dated.push(...ranges); continue }
    // Steckt von dieser Heizung schon ein gemessener Verbrauch in der Hochrechnung, zählte das Vorjahr ihn ein zweites Mal.
    const twice = carried.some((x) => together || [...x.plantIds].some((id) => lineOfPlant(id) === line))
    const factor = twice ? null : fromPrevious(list, previous, (c) => isFuel(c) && lineOf(c) === line)
    if (factor === null) {
      const partialYear = list.some((c) => previous?.partial?.has(c.heatingPlantId ?? '') === true)
      return { ok: false, reason: 'delivery', costItemId: list.find((c) => rangeOf(c) === null)?.id ?? '', ...(partialYear ? { partialYear } : {}) }
    }
    for (const c of list) factors.set(c.id, factor)
  }
  // Datierte Rechnungen aller Heizungen gelten zusammen für ihre Zeit: Zwei Anlagen können einander auch ablösen, ohne dass es dasteht.
  if (dated.length > 0) byDegreeDays(dated.map((x) => x.item.id), degreeDayPermille(dated.map((x) => x.range), degreeDays()))

  const groups = new Map<string, SnapshotCostItem[]>()
  for (const c of heating) {
    if (isFuel(c)) continue
    groups.set(kindOf(c), [...(groups.get(kindOf(c)) ?? []), c])
  }
  for (const [kind, group] of groups) {
    const groupRanges = group.map(rangeOf)
    let factor: number
    if (groupRanges.every((r): r is Span => r !== null)) {
      const union = unionSpans(groupRanges)
      factor = yearDaysFrom(union[0]?.from ?? period.from) / measure('days', union)
    } else {
      const last = fromPrevious(group, previous, (c) => c.category === HEATING_CATEGORY && !isFuel(c) && kindOf(c) === kind)
      factor = last ?? 0
      undated.push({ ids: group.map((c) => c.id), missing: group.filter((c) => rangeOf(c) === null).map((c) => c.id), counted: last !== null })
    }
    for (const c of group) factors.set(c.id, factor)
  }
  return { ok: true, factors, annualAssumed, scarce, undated }
}
