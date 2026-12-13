// Positionen gleicher Kostenart in einer Zeile (#946). Der Schalter am Objekt (`Property.combineSameCategory`) fasst in
// der Aufstellung des Mieters Positionen zusammen, die sich nur im Betrag unterscheiden: gleiche Kostenart, gleicher
// Umlageschlüssel und dieselbe Verteilung (`signature`, in calc.ts aus den genauen Anteilen aller Empfänger der Position:
// Teilnehmer, Gesamtmenge, Anteil des Mieters, Zeitraum, Leerstand und was beim Vermieter bleibt). Dann ist die Zeile
// „Gesamtkosten der Kostenart, Schlüssel, Anteil“ für den Mieter genauso nachzurechnen wie jede einzelne.
//
// Rechtlich (BGH, Urteil vom 20.01.2016, VIII ZR 93/15, Rn. 17): Die Einzelbeträge einer Kostenposition, „etwa die
// Einzelbeträge mehrerer in den Abrechnungszeitraum fallenden Rechnungen“, müssen nicht angegeben werden, „sondern nur der
// jeweilige Gesamtbetrag einer Kostenposition“; Rn. 21: Es genügt, „wenn der Vermieter in der Abrechnung bei der
// jeweiligen Betriebskostenart […] den Gesamtbetrag angibt, den er auf die Wohnungsmieter der gewählten
// Abrechnungseinheit umlegt“.
//
// Geld: Der Anteil der Zeile ist die Summe der einzeln gerundeten Anteile, nie neu gerundet; so bleibt jeder Betrag der
// Abrechnung centgenau wie ohne Schalter. `rows` bleibt unberührt (Rechenweg, Kontrollansicht, Belegmappe, § 35a EStG,
// Steuer und Export lesen weiter je Position); die zusammengefasste Aufstellung steht daneben in `combinedRows`.
import type { CalcStep, SettlementRow } from '../../shared/types.ts'
import { categoryLabelOf } from '../../shared/includesWater.ts'
import { GEWERBE_ONLY_CATEGORY } from '../../shared/categories.ts'
import { HEATING_CATEGORY } from '../../shared/heating.ts'

// Nie zusammengefasst (Durchsicht Recht): „Sonstige Betriebskosten“ und „Sonstige, nur Gewerbe laut Vertrag“ sind
// Sammelbegriffe (§ 2 Nr. 17 BetrKV), der Mieter muss je Position prüfen können, ob sie umlagefähig ist (BGH VIII ZR
// 93/15, Rn. 20; Rn. 21 nur, „soweit eine Zusammenfassung mehrerer Betriebskostenarten zulässig ist“). Heizung und
// Warmwasser: Ohne Anlage steht die Brennstoffmenge nur in der Beschreibung, und die gehört zur Heizkostenabrechnung.
// Ebenso nie eine negative Position (Integrationsdurchsicht 0.23): Ein Abzug, etwa der Betriebsstrom aus dem
// Allgemeinstrom, oder eine Gutschrift verschwände in der Sammelzeile, und der Rechenweg wird nicht gedruckt.
export const NEVER_COMBINED: ReadonlySet<string> = new Set(['Sonstige Betriebskosten', GEWERBE_ONLY_CATEGORY, HEATING_CATEGORY])

// Die Beschreibung der Zeile, die mehrere Positionen trägt.
export const combinedDescription = (count: number): string => `${count} Positionen zusammengefasst`

// Die Zeilen der Aufstellung mit zusammengefassten Positionen, in der Reihenfolge der ersten Position jeder Gruppe; `null`,
// wenn nichts zusammenzufassen ist (dann bleibt die Abrechnung wortgleich). `signature` gibt für eine Zeile die Verteilung
// ihrer Position zurück, `null` heißt „nie zusammenfassen“ (Abzugszeilen, Überträge, Gemeinschaft, Einzelbeträge,
// eigene Heizkostenabrechnung).
export function combineRows(
  rows: readonly SettlementRow[],
  signature: (row: SettlementRow) => string | null,
  fmtCents: (cents: number) => string,
): SettlementRow[] | null {
  const groups = new Map<string, SettlementRow[]>()
  const order: (SettlementRow | string)[] = []
  for (const row of rows) {
    const sig = row.kind === undefined && !NEVER_COMBINED.has(row.category) && row.totalCents >= 0 ? signature(row) : null
    if (sig === null) { order.push(row); continue }
    // Gleich muss auch sein, was die Zeile zeigt: Kostenart (samt Zusatz), Schlüssel und Verteilbasis als Text.
    const key = JSON.stringify([categoryLabelOf(row), row.key ?? null, row.keyLabel, row.basisText ?? null, sig])
    const group = groups.get(key)
    if (group) group.push(row)
    else { groups.set(key, [row]); order.push(key) }
  }
  if (![...groups.values()].some((g) => g.length > 1)) return null
  return order.map((entry) => {
    if (typeof entry !== 'string') return entry
    const parts = groups.get(entry) ?? []
    const [first] = parts
    if (first === undefined) throw new Error('Leere Gruppe beim Zusammenfassen')
    return parts.length === 1 ? first : combinedRow(parts, first, fmtCents)
  })
}

function combinedRow(parts: readonly SettlementRow[], first: SettlementRow, fmtCents: (cents: number) => string): SettlementRow {
  const sum = (f: (r: SettlementRow) => number): number => parts.reduce((a, r) => a + f(r), 0)
  const totalCents = sum((r) => r.totalCents)
  const shareCents = sum((r) => r.shareCents)
  const withVat = parts.some((r) => r.inputVatCents !== undefined)
  // „300,00 € - 50,00 €“ statt „+ -50,00 €“ bei einer Gutschrift.
  const sumText = (values: number[], total: number): string =>
    `${values.map((v, i) => (i === 0 ? fmtCents(v) : v < 0 ? `- ${fmtCents(-v)}` : `+ ${fmtCents(v)}`)).join(' ')} = ${fmtCents(total)}`
  const steps: CalcStep[] = [
    { label: 'Zusammengefasst', value: `${parts.length} Positionen derselben Kostenart mit demselben Umlageschlüssel und derselben Verteilbasis`, term: 'combinedPositions' },
    { label: 'Gesamtkosten', value: sumText(parts.map((r) => r.totalCents), totalCents) },
    { label: 'Umlageschlüssel', value: first.keyLabel, term: 'allocationKey' },
  ]
  if (first.basisText) steps.push({ label: 'Anteil an der Verteilbasis', value: first.basisText, term: 'distributionBasis' })
  steps.push({ label: 'Ihr Anteil, Summe der Anteile je Position', value: sumText(parts.map((r) => r.shareCents), shareCents) })
  return {
    costItemId: first.costItemId,
    category: first.category,
    ...(first.includesWater ? { includesWater: true as const } : {}),
    description: combinedDescription(parts.length),
    totalCents,
    ...(first.key !== undefined ? { key: first.key } : {}),
    keyLabel: first.keyLabel,
    ...(first.basisText !== undefined ? { basisText: first.basisText } : {}),
    shareCents,
    labor35aCents: sum((r) => r.labor35aCents ?? 0),
    ...(withVat ? { inputVatCents: sum((r) => r.inputVatCents ?? 0) } : {}),
    steps,
    combines: parts.map((r) => r.costItemId),
  }
}
