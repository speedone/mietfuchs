// Die Art der Arbeitskosten nach § 35a EStG (#698). Der Mieter trägt sie in seiner Steuererklärung getrennt ein, weil je Art
// ein eigener Höchstbetrag gilt; die Bescheinigung weist sie deshalb wie das Muster des BMF gesondert aus. Fundstellen und
// Zuordnung: shared/law/labor35a.ts. Die Art ändert keinen Betrag.
import { LABOR_35A_BY_CATEGORY, LABOR_35A_WORDS } from './law/labor35a.ts'
import type { Labor35aGroup, Labor35aKind, SettlementRow } from './types.ts'

export type { Labor35aGroup } from './types.ts'

// In der Reihenfolge des Musters (Anlage 2, Abschnitte A bis C).
export const LABOR_35A_KINDS: readonly Labor35aKind[] = ['beschaeftigung', 'dienstleistung', 'handwerk']
export const LABOR_35A_GROUPS: readonly Labor35aGroup[] = [...LABOR_35A_KINDS, 'ohneAngabe']

export const LABOR_35A_LABELS: Record<Labor35aGroup, string> = {
  beschaeftigung: 'Sozialversicherungspflichtige Beschäftigung',
  dienstleistung: 'Haushaltsnahe Dienstleistung',
  handwerk: 'Handwerkerleistung',
  ohneAngabe: 'Art nicht angegeben',
}
// Kurz, für schmale Spalten: Die Betragsspalte der Kostenliste bricht nicht um, und die Knöpfe daneben müssen sichtbar bleiben.
export const LABOR_35A_SHORT: Record<Labor35aGroup, string> = { beschaeftigung: 'Beschäftigung', dienstleistung: 'Dienstleistung', handwerk: 'Handwerker', ohneAngabe: 'Art nicht angegeben' }
// Überschriften der Bescheinigung, mit der Stelle im Gesetz.
export const LABOR_35A_HEADINGS: Record<Labor35aGroup, string> = {
  beschaeftigung: 'Haushaltsnahe Beschäftigungen, sozialversicherungspflichtig (§ 35a Abs. 2 Satz 1 Alt. 1 EStG)',
  dienstleistung: 'Haushaltsnahe Dienstleistungen (§ 35a Abs. 2 Satz 1 Alt. 2 EStG)',
  handwerk: 'Handwerkerleistungen (§ 35a Abs. 3 EStG)',
  ohneAngabe: 'Art nicht angegeben',
}

export const readLabor35aKind = (v: unknown): Labor35aKind | undefined => LABOR_35A_KINDS.find((k) => k === v)

// Der Vorschlag nach Beschreibung und Kostenart, oder `null`, wo die Anlage 1 keine eindeutige Antwort gibt: Im Zweifel keiner,
// denn an einer neuen Position ist er vorausgewählt. Eine Anstellung schlägt Mietfuchs nie vor: Ob der Hauswart angestellt
// ist, sieht man weder der Kostenart noch der Rechnung an.
export function suggestLabor35aKind(category: string, description: string): Labor35aKind | null {
  const text = description.toLowerCase()
  const byCategory = LABOR_35A_BY_CATEGORY[category]?.kind ?? null
  if (LABOR_35A_WORDS.none.test(text)) return null
  const clear = LABOR_35A_WORDS.craft.test(text)
  const craft = clear || LABOR_35A_WORDS.craftGeneral.test(text)
  const service = LABOR_35A_WORDS.service.test(text)
  if (craft && service) return null
  if (craft) return clear || byCategory !== 'dienstleistung' ? 'handwerk' : null
  if (service) return byCategory !== 'handwerk' ? 'dienstleistung' : null
  return LABOR_35A_WORDS.open.test(text) ? null : byCategory
}

// Die Summen je Art aus den Zeilen eines Mieters, zusammen genau seine Summe (jede Zeile zählt in genau einer Gruppe).
// `undefined`, wenn keine Zeile eine Art trägt: Dann druckt die Bescheinigung wie vor #698, auch jeder alte Abschluss.
export function labor35aByKind(rows: readonly Pick<SettlementRow, 'labor35aCents' | 'labor35aKind'>[]): Partial<Record<Labor35aGroup, number>> | undefined {
  if (!rows.some((r) => r.labor35aKind !== undefined && (r.labor35aCents ?? 0) > 0)) return undefined
  const sums: Partial<Record<Labor35aGroup, number>> = {}
  for (const group of LABOR_35A_GROUPS) {
    const cents = rows.reduce((a, r) => a + ((r.labor35aKind ?? 'ohneAngabe') === group ? (r.labor35aCents ?? 0) : 0), 0)
    if (cents !== 0) sums[group] = cents
  }
  return sums
}
