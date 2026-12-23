// Export der fertigen Abrechnung als Daten (#415, Teil 3): JSON und CSV mit den Zahlen, die auch
// gedruckt werden. Wer ein eigenes Layout will, baut es damit außerhalb; Mietfuchs garantiert weiter
// die Zahlen. Eine Stelle, die aus dem Ergebnis die Exportform baut (reine Funktionen, keine Uhr, kein
// Datenzugriff): Bei einer abgeschlossenen Abrechnung ist das Ergebnis der eingefrorene Stand.
//
// **Keine Personendaten über das hinaus, was auf der Abrechnung steht**: Name des Mieters und der
// Wohnung, keine Anschrift, keine Kontodaten, keine Texte des Anschreibens. **Beträge in JSON sind Cent
// als ganze Zahlen**, nie Euro als Kommazahl; die CSV führt sie wie die Übersicht.csv der Steuer
// deutsch (Komma, ohne Tausenderpunkt), weil Tabellenkalkulationen sie so lesen.
import type { HeatingStatement, Labor35aGroup, Labor35aKind, LetterAdjustmentMode, Notice, Settlement, SettlementPeriod, SettlementRow, StatementCharge, StatementInvoice } from '../../shared/types.ts'
import { chargeOf } from '../../shared/vat.ts'
import { isVatInvoice } from '../../shared/letter.ts'
import { blockingErrors } from '../../shared/notices.ts'
import { categoryLabelOf } from '../../shared/includesWater.ts'
import { csvField, euro, textField } from './taxReceipts.ts'
import { LABOR_35A_LABELS } from '../../shared/labor35a.ts'
import { openFrozen } from './frozenStand.ts'

// Was der Export vom Ergebnis braucht. Ein eingefrorener Stand kennt manches nicht (`closed`, ältere
// Felder von Zeilen sind optional), mehr verlangt der Export nicht.
// `heating`, `notices` und `letters` fehlen in einem Stand von vor den jeweiligen Änderungen.
export type ExportableSettlement = Pick<Settlement, 'period' | 'deadline' | 'totalCostsCents' | 'landlord' | 'closed' | 'statements'> & Partial<Pick<Settlement, 'heating' | 'notices' | 'letters'>>

export const EXPORT_FORMAT = 'mietfuchs-abrechnung'
// **Wann die Fassung steigt** (Kompatibilitätszusage ab 1.0, #447, docs/daten-backup.md „Exporte und ihre Form“):
// Vorhandene Felder behalten Namen, Art und Bedeutung. Ein neues Feld ist keine neue Fassung; wer den Export liest,
// ignoriert unbekannte Felder. Entfernen, Umbenennen oder eine andere Bedeutung verlangen `EXPORT_VERSION` + 1 und einen
// Eintrag im CHANGELOG. Texte in Feldern (`basisText`, `keyLabel`, Sätze der Heizungsblöcke) sind Anzeige und nicht
// Teil der Zusage. export-zusage.test.ts hält die Form gegen eine eingecheckte Fassung und sagt, welcher Fall vorliegt.
//
// **Fassung 2** (#316, Umsatzsteuer, Spezifikation 5.8 Nr. 1): Für einen Mieter mit Umsatzsteuer gilt
// `balanceCents = prepaymentCents − charge.costsCents`, nicht mehr `prepaymentCents − totalShareCents`;
// `totalShareCents` bleibt die Summe der Bruttoanteile der Zeilen. Diese Beziehung bricht, deshalb Fassung 2, auch wenn
// sich für einen Mieter ohne Umsatzsteuer kein Wert ändert. Fassung 1 liegt als fixtures/export/abrechnung-v1.json bei.
export const EXPORT_VERSION = 2

export type ExportRow = {
  costItemId: string
  category: string
  // Sammelbetrag des Messdienstes (#704): Die Position enthält nach Angabe des Vermieters auch Kaltwasser und Abwasser;
  // `category` bleibt „Heizung und Warmwasser“. Nur vorhanden, wenn gesetzt (neues Feld, die Form bleibt Version 1). Die
  // CSV nennt die Kostenart dann mit dem Zusatz der gedruckten Abrechnung (`categoryLabelOf`).
  includesWater?: true
  description: string
  totalCents: number
  // Art einer Zeile ohne Kostenposition (CO₂-Anteil, Übertrag, Netzentgelte, Erstattung), sonst null.
  kind: NonNullable<SettlementRow['kind']> | null
  key: string | null
  keyLabel: string
  basisText: string | null
  shareCents: number
  labor35aCents: number | null
  // Art des Lohnanteils (#698), nur mit Angabe an der Position; additiv, die Fassung bleibt.
  labor35aKind?: Labor35aKind
  // Umsatzsteuer (#316, Fassung 2): die enthaltene Steuer im Anteil dieser Zeile; `null` ohne Angabe (jeder Mieter ohne
  // Umsatzsteuer und die Zeilen des Vermieters).
  inputVatCents: number | null
}

export type ExportStatement = {
  tenancyId: string
  unitId: string
  unitName: string
  tenantName: string
  persons: number
  days: number
  periodStart: string
  periodEnd: string
  rows: ExportRow[]
  totalShareCents: number
  total35aCents: number
  // `total35aCents` nach Art (#698), nur wenn eine Zeile eine Art trägt; Zeilen ohne Angabe unter `ohneAngabe`.
  total35aByKind?: Partial<Record<Labor35aGroup, number>>
  prepaymentCents: number
  // Positiv: Guthaben, negativ: Nachzahlung (wie `Statement.balanceCents`).
  balanceCents: number
  prepaymentOverridden: boolean
  suggestedMonthlyCents: number
  heatingPrepaymentCents: number | null
  prepaymentNote: string | null
  scope: 'all' | 'heating'
  heatingOnly: boolean
  recommendedDeadline: string | null
  // Die Anpassung der Vorauszahlung laut Anschreiben (keine, Vorschlag, eigener Betrag); null ohne Anschreiben.
  // Wie im Anschreiben: `from` der Monat (#317), `heatingCents` der Teil für Heizung und Warmwasser, nur wenn das Schreiben
  // die Anpassung je Teil nennt (#704). Beide kommen nur hinzu, wo es sie gibt; die Form bleibt Version 1.
  // `coversWater` (#712): nur `true` und nur neben `heatingCents`: Der Teil gilt Heizung, Warmwasser und Wasser/Abwasser.
  adjustment: { mode: LetterAdjustmentMode; newCents: number | null; from?: string | null; heatingCents?: number | null; coversWater?: boolean; basis?: 'net' | 'gross' } | null
  // Umsatzsteuer (#316, Fassung 2, Spezifikation 5.5): was der Mieter trägt, immer gesetzt; ohne Umsatzsteuer aus den
  // alten Feldern (`chargeOf`: `costsCents = totalShareCents`, alle Steuerfelder 0). `balanceCents = prepaymentCents −
  // charge.costsCents` gilt für jeden Mieter.
  charge: StatementCharge
  // Die ausgestellte Rechnung (ab S1-7), sonst null.
  invoice: StatementInvoice | null
  // Art der Staffel, in der `suggestedMonthlyCents` steht (`net` bei „zuzüglich Umsatzsteuer“); fehlt ohne Umsatzsteuer.
  prepaymentBasis?: 'net' | 'gross'
  // Mieternummer (#1011): die des Anschreibens, sonst die des Mietverhältnisses; fehlt ohne Nummer (kein neues Feld
  // für Bestände ohne, die Fassung bleibt).
  tenantNumber?: string
}

export type SettlementExport = {
  format: typeof EXPORT_FORMAT
  version: typeof EXPORT_VERSION
  property: { id: string; name: string }
  period: SettlementPeriod
  deadline: string
  closed: { closedAt: string; sentAt: string | null } | null
  // Eine offene Abrechnung mit Fehlern ist ein Entwurf (wie der Vermerk im Druck, #341): nicht versenden.
  draft: boolean
  errors: { code: string; title: string }[]
  totalCostsCents: number
  statements: ExportStatement[]
  landlord: { totalCents: number; rows: ExportRow[] }
  // Die Heizungsblöcke wie die Abrechnung sie liefert (Angaben nach § 6a, CO₂, Vorrat, Lieferungen, eigene
  // Heizkostenabrechnung), eingefroren bei einer abgeschlossenen. Leer ohne Heizanlage.
  heating: HeatingStatement[]
}

const exportRow = (r: SettlementRow): ExportRow => ({
  costItemId: r.costItemId, category: r.category, ...(r.includesWater === true ? { includesWater: true as const } : {}), description: r.description, totalCents: r.totalCents,
  kind: r.kind ?? null, key: r.key ?? null, keyLabel: r.keyLabel, basisText: r.basisText ?? null, shareCents: r.shareCents, labor35aCents: r.labor35aCents ?? null,
  ...(r.labor35aKind === undefined ? {} : { labor35aKind: r.labor35aKind }), inputVatCents: r.inputVatCents ?? null,
})

// Mieternummer (#1011): Ein Anschreiben trägt sie als Wert `Mieternummer`. Offen gilt ohne sie die des Mietverhältnisses
// von heute (`current`, von der Route aus dem Bestand); abgeschlossen nur die eingefrorene, wie im Nachdruck (Durchsicht:
// ein Stand ohne Nummer nennt keine). Leer heißt keine.
export type TenantNumbers = ReadonlyMap<string, string>
const tenantNumberOf = (s: ExportableSettlement, tenancyId: string, current: TenantNumbers | undefined): string =>
  (s.letters?.[tenancyId]?.values?.Mieternummer ?? (s.closed ? '' : current?.get(tenancyId)) ?? '').trim()

const errorsOf = (s: ExportableSettlement): Notice[] => (s.closed ? [] : blockingErrors(s.notices ?? []))

export function settlementExportJson(s: ExportableSettlement, property: { id: string; name: string }, tenantNumbers?: TenantNumbers): SettlementExport {
  return {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    property,
    period: s.period,
    deadline: s.deadline,
    closed: s.closed,
    draft: errorsOf(s).length > 0,
    errors: errorsOf(s).map((n) => ({ code: n.code, title: n.title })),
    totalCostsCents: s.totalCostsCents,
    statements: s.statements.map((st) => ({
      tenancyId: st.tenancyId, unitId: st.unitId, unitName: st.unitName, tenantName: st.tenantName, persons: st.persons, days: st.days,
      periodStart: st.periodStart, periodEnd: st.periodEnd, rows: st.rows.map(exportRow),
      totalShareCents: st.totalShareCents, total35aCents: st.total35aCents, ...(st.total35aByKind ? { total35aByKind: st.total35aByKind } : {}), prepaymentCents: st.prepaymentCents, balanceCents: st.balanceCents,
      prepaymentOverridden: st.prepaymentOverridden, suggestedMonthlyCents: st.suggestedMonthlyCents,
      heatingPrepaymentCents: st.heatingPrepaymentCents ?? null, prepaymentNote: st.prepaymentNote ?? null,
      scope: st.scope ?? 'all', heatingOnly: st.heatingOnly === true, recommendedDeadline: st.recommendedDeadline ?? null,
      adjustment: s.letters?.[st.tenancyId]?.adjustment ?? null,
      charge: chargeOf(st), invoice: st.invoice ?? null, ...(st.prepaymentBasis ? { prepaymentBasis: st.prepaymentBasis } : {}),
      ...((n) => (n === '' ? {} : { tenantNumber: n }))(tenantNumberOf(s, st.tenancyId, tenantNumbers)),
    })),
    landlord: { totalCents: s.landlord.totalCents, rows: s.landlord.rows.map(exportRow) },
    heating: s.heating ?? [],
  }
}

const header = (total: string) => ['Mieter', 'Wohnung', 'Zeitraum von', 'Zeitraum bis', 'Zeile', 'Kostenart', 'Beschreibung', total, 'Schlüssel', 'Basis', 'Anteil', 'davon Lohnanteil § 35a']

// Eine Zeile je Position und Mieter, danach je Mieter die Summen: Kosten, Vorauszahlungen, Ergebnis.
// Die Spalte „Zeile“ sagt, was die Zeile ist, damit sich filtern lässt.
const KIND_LABELS: Record<NonNullable<SettlementRow['kind']>, string> = {
  co2Relief: 'CO₂-Anteil des Vermieters',
  fuelCarry: 'Übertrag Brennstoff',
  gmodgRelief: 'Netzentgelte und Biobrennstoff',
  co2Refund: 'CO₂-Erstattung',
}
// Wie die Seite (totalColumnLabel in client/src/calcSteps.ts): Bei Kosten der Gemeinschaft zwei Bedeutungen.
const totalLabel = (rows: readonly SettlementRow[]): string => (rows.some((r) => r.key === 'external') ? 'Gesamtkosten bzw. Anteil an der Gemeinschaft' : 'Gesamtkosten')

// Mieternummer (#1011): nach allen übrigen Spalten, nur wenn ein Mieter der Abrechnung eine hat; sonst bleibt die Kopfzeile
// wortgleich (Kompatibilitätszusage, docs/daten-backup.md). Ebenso „Art nach § 35a“ (#698), nur wenn eine Zeile eine Art
// trägt, ganz am Ende: Eine neue Spalte verschiebt keine bestehende.
export function settlementExportCsv(s: ExportableSettlement, tenantNumbers?: TenantNumbers): string {
  const rows: string[] = []
  const numbers = new Map(s.statements.map((st) => [st.tenancyId, tenantNumberOf(s, st.tenancyId, tenantNumbers)]))
  const withNumbers = [...numbers.values()].some((n) => n !== '')
  const withKinds = s.statements.some((st) => st.rows.some((r) => r.labor35aKind !== undefined))
  rows.push([...header(totalLabel(s.statements.flatMap((st) => st.rows))), ...(withNumbers ? ['Mieternummer'] : []), ...(withKinds ? ['Art nach § 35a'] : [])].join(';'))
  for (const st of s.statements) {
    const head = [textField(st.tenantName), textField(st.unitName), st.periodStart, st.periodEnd]
    const tail = withNumbers ? [textField(numbers.get(st.tenancyId) ?? '')] : []
    const line = (label: string, rest: string[], labor = '') => rows.push([...head, label, ...rest, ...tail, ...(withKinds ? [labor] : [])].join(';'))
    for (const r of st.rows) {
      line(r.kind ? KIND_LABELS[r.kind] : 'Position', [
        textField(categoryLabelOf(r)), textField(r.description), csvField(euro(r.totalCents)), textField(r.keyLabel), textField(r.basisText ?? ''),
        csvField(euro(r.shareCents)), r.labor35aCents ? csvField(euro(r.labor35aCents)) : '',
      ], withKinds && r.labor35aCents ? textField(LABOR_35A_LABELS[r.labor35aKind ?? 'ohneAngabe']) : '')
    }
    const sum = (kind: string, cents: number) => line(kind, ['', '', '', '', '', csvField(euro(cents)), ''])
    line('Summe Ihrer Kosten', ['', '', '', '', '', csvField(euro(st.totalShareCents)), st.total35aCents ? csvField(euro(st.total35aCents)) : ''])
    // Umsatzsteuer (#316, Spezifikation 5.8 Nr. 2): nur bei einem Mieter, dessen Aufstellung eine Rechnung ist; die Werte
    // der Spalte „Zeile“ sind feste Werte wie die übrigen (docs/daten-backup.md).
    const c = st.charge
    const vat = c !== undefined && isVatInvoice(st)
    if (vat) {
      sum('Summe netto', c.netCents)
      for (const r of c.byRate) sum(`Umsatzsteuer ${String(r.rate).replace('.', ',')} %`, r.vatCents)
      if (c.exemptCents !== 0) sum('steuerfrei nach § 4 Nr. 12 UStG', c.exemptCents)
      sum('Summe brutto', c.costsCents)
    }
    line('Geleistete Vorauszahlungen', ['', '', '', '', '', csvField(euro(st.prepaymentCents)), ''])
    if (vat) {
      // Wie die Übersicht „Ergebnis je Mieter“: die Steuer der ganzen Vorauszahlung (vereinnahmt und offen), damit
      // netto und Steuer zusammen „Geleistete Vorauszahlungen“ ergeben.
      const prepaymentVat = c.prepayment.vatCents + c.prepayment.openVatCents
      sum('Vorauszahlungen netto', st.prepaymentCents - prepaymentVat)
      sum('Umsatzsteuer auf Vorauszahlungen', prepaymentVat)
    }
    line(st.balanceCents < 0 ? 'Nachzahlung' : st.balanceCents > 0 ? 'Guthaben' : 'Ausgeglichen', ['', '', '', '', '', csvField(euro(Math.abs(st.balanceCents))), ''])
  }
  // Hinweise ans Ende, nach einer Leerzeile in der ersten Spalte: Die Kopfzeile bleibt Zeile 1 für jeden Leser.
  const notes: string[] = []
  if (errorsOf(s).length > 0) notes.push('Entwurf, nicht versenden: Diese Abrechnung enthält Angaben, die sich widersprechen.')
  if ((s.heating ?? []).length > 0) notes.push('Angaben der Heizkostenabrechnung (§ 6a, CO₂, Vorrat) nur im JSON-Export')
  if (notes.length > 0) rows.push('', ...notes)
  return `\uFEFF${rows.join('\r\n')}\r\n`
}

// `abrechnung-<Objekt>-<Zeitraum>.<Endung>`: ohne Schrägstriche und Leerzeichen, Umlaute bleiben.
export function exportFilename(propertyName: string, periodLabel: string, ext: 'json' | 'csv'): string {
  const part = (v: string) => v.normalize('NFC').replace(/[^\w\-äöüÄÖÜß]+/g, '-').replace(/^-+|-+$/g, '')
  return `abrechnung-${part(propertyName) || 'objekt'}-${part(periodLabel) || 'zeitraum'}.${ext}`
}

// Der eingefrorene Stand ist `unknown` (eine frühere Version hat ihn geschrieben). Ausgegeben wird er nur, wenn
// die Pflichtfelder da sind; sonst null, und die Route antwortet 409 statt eine halbe Datei zu liefern.
export function frozenExportable(raw: unknown): Omit<ExportableSettlement, 'period' | 'deadline' | 'closed'> | null {
  const stand = openFrozen(raw)
  if (stand === null) return null
  const statements: unknown = Reflect.get(stand, 'statements')
  const landlord: unknown = Reflect.get(stand, 'landlord')
  const total: unknown = Reflect.get(stand, 'totalCostsCents')
  if (!Array.isArray(statements) || landlord === null || typeof landlord !== 'object' || !Array.isArray(Reflect.get(landlord, 'rows')) || typeof Reflect.get(landlord, 'totalCents') !== 'number' || typeof total !== 'number') return null
  const heating: unknown = Reflect.get(stand, 'heating')
  const notices: unknown = Reflect.get(stand, 'notices')
  const letters: unknown = Reflect.get(stand, 'letters')
  return {
    statements, landlord: { totalCents: Reflect.get(landlord, 'totalCents'), rows: Reflect.get(landlord, 'rows') }, totalCostsCents: total,
    ...(Array.isArray(heating) ? { heating } : {}), ...(Array.isArray(notices) ? { notices } : {}),
    ...(letters !== null && typeof letters === 'object' ? { letters: letters as ExportableSettlement['letters'] } : {}),
  }
}
