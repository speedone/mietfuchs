// Die Reiter von Mietkonto und Kosten (#991, Schritt 4) und in welchem Reiter das Ziel eines Sprungs liegt.
// Beschriftungen in PAGE_VIEWS (nav.ts), damit ein Sprung `mietkonto:<Reiter>` bzw. `kosten:<Reiter>` sie kennt.
import { PAGE_VIEWS } from './nav'
import type { JumpTarget } from './focus'
import type { PageContextKind } from './propertyView'

export type MietkontoTab = keyof typeof PAGE_VIEWS.mietkonto
export const MIETKONTO_TABS = ['zahlungen', 'kontoauszug', 'kautionen'] as const satisfies readonly MietkontoTab[]

export type KostenTab = keyof typeof PAGE_VIEWS.kosten
export const KOSTEN_TABS = ['positionen', 'vergleich', 'wohnungen'] as const satisfies readonly KostenTab[]

// „Kosten je Wohnung“ hat einen eigenen Reiter (#1010, Sprung aus der Wartung); jedes andere Ziel der Seite Kosten
// (eine Position, eine neue) liegt in den Positionen.
export function kostenTabOf(focus: JumpTarget | null | undefined): KostenTab | null {
  if (!focus) return null
  return focus.kind === 'section' && focus.section === 'costsByUnit' ? 'wohnungen' : 'positionen'
}

// Die Kontextzeile gehört dem offenen Reiter (Konzept #991, Regel 6): „Kosten je Wohnung“ zählt das Jahr der Zahlung wie
// die Steuer, also das Kalenderjahr; Positionen und Überblick stehen im Abrechnungszeitraum.
export function kostenTabContext(tab: KostenTab): PageContextKind {
  return tab === 'wohnungen' ? 'calendar' : 'period'
}
