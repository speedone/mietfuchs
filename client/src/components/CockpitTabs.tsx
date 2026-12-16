// Die Reiter des Cockpits ab dem zweiten Objekt (#991, Schritt 6; vorher das Feld „Objekt“ mit „Nur gewähltes Objekt /
// Alle Objekte“, #700): zuerst das in der Seitenleiste gewählte Objekt mit seinem Zeitraum, dann „Alle Objekte“. Das
// Objekt selbst wählt weiter nur die Seitenleiste; die Wahl der Ansicht merkt cockpitView.ts wie bisher. Die beiden
// Ansichten sind eigene Seiten (Cockpit des Objekts, Übersicht), deshalb steht hier das Panel der gezeigten und ein leeres
// für die andere, auf das ihr Reiter verweist.
import type { ReactNode } from 'react'
import type { CockpitView } from '../cockpitView'
import Tabs, { type TabDef } from './Tabs'

// `own`: Beschriftung des ersten Reiters, „‹Objekt› · ‹Zeitraum›“ (`cockpitOwnLabel`)
export const cockpitOwnLabel = (propertyName: string | undefined, periodLabel: string): string => `${propertyName || 'Objekt'} · ${periodLabel}`

export default function CockpitTabs({ view, own, onChange, children }: { view: CockpitView; own: string; onChange: (view: CockpitView) => void; children: ReactNode }) {
  const tabs: TabDef<CockpitView>[] = [
    { id: 'own', label: own },
    { id: 'all', label: 'Alle Objekte' },
  ]
  const other: CockpitView = view === 'own' ? 'all' : 'own'
  return (
    <>
      <Tabs label="Ansicht des Cockpits" idPrefix="cockpit" tabs={tabs} value={view} onChange={onChange} />
      <div role="tabpanel" id={`cockpit-${view}`} aria-labelledby={`cockpit-tab-${view}`} tabIndex={0}>{children}</div>
      <div role="tabpanel" id={`cockpit-${other}`} aria-labelledby={`cockpit-tab-${other}`} hidden />
    </>
  )
}
