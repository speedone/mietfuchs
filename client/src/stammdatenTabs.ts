// Die Reiter der Stammdaten (#991, Schritt 3) und in welchem Reiter das Ziel eines Sprungs liegt. Beschriftungen in
// PAGE_VIEWS (nav.ts), damit ein Sprung `stammdaten:<Reiter>` sie kennt.
import { PAGE_VIEWS } from './nav'
import type { JumpTarget } from './focus'

export type StammdatenTab = keyof typeof PAGE_VIEWS.stammdaten

export const STAMMDATEN_TABS = ['objekt', 'wohnungen', 'mietverhaeltnisse', 'heizung'] as const satisfies readonly StammdatenTab[]

// Der Reiter, in dem das Ziel eines Sprungs steht; `null`, wenn es nicht in den Stammdaten liegt.
export function stammdatenTabOf(focus: JumpTarget | null | undefined): StammdatenTab | null {
  if (!focus) return null
  switch (focus.kind) {
    case 'property': return 'objekt'
    case 'unit': return 'wohnungen'
    case 'tenancy': case 'deposit': case 'rentIncrease': return 'mietverhaeltnisse'
    case 'heatingPlant': return 'heizung'
    case 'new': return focus.what === 'unit' ? 'wohnungen' : focus.what === 'tenancy' ? 'mietverhaeltnisse' : null
    // #1099: „Belegung“ und „Müllmeldung“ stehen im Kopf des Reiters „Wohnungen“, die Übersicht der Mieterhöhungen in dem
    // der Mietverhältnisse; die übrigen Fenster gehören anderen Seiten.
    case 'drawer': return focus.drawer === 'occupancy' || focus.drawer === 'wasteReport' ? 'wohnungen' : focus.drawer === 'rentIncreaseOverview' ? 'mietverhaeltnisse' : null
    case 'section': return focus.section === 'units' ? 'wohnungen' : focus.section === 'tenancies' ? 'mietverhaeltnisse' : null
    default: return null
  }
}
