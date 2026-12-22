// Was ein Bericht vom gemeinsamen Filter versteht (#1144, Entwurf docs/superpowers/specs/2026-12-22-berichte-filter-design.md).
// Ein Eintrag hier schließt den Bericht an: Er zeigt die Leiste (ReportBar), die Seite „Berichte“ nennt ihn bei den gesetzten
// Filtern, und die Kontextzeile folgt seiner Wahl. Ein Bericht ohne Eintrag zeigt keine Leiste und bleibt beim Objekt und
// Zeitraum der Seitenleiste.
import type { ReportViewId } from './reports'

// `calendar` Kalenderjahr, `period` Abrechnungszeitraum, `day` Stand heute: genau eine Zählweise je Bericht, damit nie zwei
// zusammen addiert werden.
export type ReportCounts = 'calendar' | 'period' | 'day'
export type DimensionId = 'usage' | 'area' | 'cost' | 'alloc' | 'free'
export type GroupingId = 'none' | 'property' | 'category' | 'status'
export type ReportScope = {
  counts: ReportCounts
  // Was er vom Zeitraum versteht: nichts, ein Jahr oder mehrere
  time: 'none' | 'year' | 'years'
  dims: readonly DimensionId[]
  // Außer „Keine Gruppen“
  groupings: readonly Exclude<GroupingId, 'none'>[]
}

export const REPORT_SOURCES: Partial<Record<ReportViewId, ReportScope>> = {
  costsByUnit: { counts: 'calendar', time: 'year', dims: ['usage', 'area', 'cost', 'alloc'], groupings: ['property', 'category'] },
  occupancy: { counts: 'day', time: 'none', dims: ['usage', 'area', 'free'], groupings: ['property', 'status'] },
}
