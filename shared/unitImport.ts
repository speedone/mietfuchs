// Wohnungen aus einer CSV-Datei einlesen (#1019): was Server (tableImport/unitImport.ts) und Fenster (UnitImportDrawer.tsx) teilen.
import type { ImportDecisions, ImportPreview, ImportQuestion, ImportRow } from './tableImport.ts'
import type { UnitKind, UnitUsage } from './types.ts'

export const UNIT_IMPORT_COLUMNS = [
  { id: 'name', label: 'Name der Wohnung' }, { id: 'floor', label: 'Etage' }, { id: 'area', label: 'Fläche (m²)' }, { id: 'kind', label: 'Art der Einheit' }, { id: 'usage', label: 'Nutzung' },
  { id: 'rooms', label: 'Zimmerzahl' }, { id: 'mea', label: 'Miteigentumsanteile' }, { id: 'property', label: 'Objekt' }, { id: 'note', label: 'Notiz' },
] as const
export type UnitImportColumn = (typeof UNIT_IMPORT_COLUMNS)[number]['id']

export type UnitImportDecisions = ImportDecisions<UnitImportColumn>
export type UnitImportQuestion = ImportQuestion<'kind' | 'usage' | 'property' | 'parkingArea'>
export type UnitImportRow = ImportRow & { areaM2: number | null; unitKind: UnitKind | null; usage: UnitUsage | null }
// `remark`: was die Tabelle für die Verteilung im ganzen Objekt bedeutet
export type UnitImportPreview = ImportPreview<UnitImportColumn, UnitImportQuestion['field'], UnitImportRow> & { remark: string | null }

// So zeigen Vorschau und Hinweise eine Fläche
export const areaText = (m2: number): string => `${m2.toLocaleString('de-DE', { maximumFractionDigits: 3 })} m²`
export const UNIT_USAGE_WORDS: Readonly<Record<UnitUsage, string>> = { vermietet: 'vermietet', eigen: 'Eigennutzung', ausgenommen: 'nicht beteiligt' }
