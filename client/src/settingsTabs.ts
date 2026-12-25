// Die Reiter der Seite Einstellungen (#991, Schritt 2) und in welchem Reiter jede Karte liegt, zu der ein Sprung führt.
// Beschriftungen in PAGE_VIEWS (nav.ts), damit ein Sprung `einstellungen:<Reiter>` sie kennt.
import { PAGE_VIEWS } from './nav'
import type { SectionId } from './focus'

export type SettingsTab = keyof typeof PAGE_VIEWS.einstellungen

export const SETTINGS_TABS = ['briefe', 'ki', 'daten', 'verlauf', 'zugang', 'ueber'] as const satisfies readonly SettingsTab[]

const SECTION_TABS: Partial<Record<SectionId, SettingsTab>> = {
  landlord: 'briefe',
  vat: 'briefe',
  letterTemplates: 'briefe',
  ai: 'ki',
  backup: 'daten',
  documentArchive: 'daten',
  access: 'zugang',
  about: 'ueber',
}

// Der Reiter einer Karte der Einstellungen; `null` für eine Karte, die nicht hier liegt.
export const tabOfSection = (section: SectionId): SettingsTab | null => SECTION_TABS[section] ?? null
