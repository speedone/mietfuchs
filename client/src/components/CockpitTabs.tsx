// Die Reiter des Cockpits ab dem zweiten Objekt (#991, Schritt 6; vorher das Feld „Objekt“ mit „Nur gewähltes Objekt /
// Alle Objekte“, #700): zuerst „Alle Objekte“ (der Überblick vor dem Einzelnen, Rückmeldung nach Schritt 7), dann das in der
// Seitenleiste gewählte Objekt mit seinem Zeitraum. Ohne gemerkte Wahl öffnet weiter das Cockpit des Objekts. Das
// Objekt selbst wählt weiter nur die Seitenleiste; die Wahl der Ansicht merkt cockpitView.ts wie bisher. Die beiden
// Ansichten sind eigene Seiten (Cockpit des Objekts, Übersicht), deshalb steht hier das Panel der gezeigten und ein leeres
// für die andere, auf das ihr Reiter verweist.
import { useEffect, type ReactNode } from 'react'
import type { CockpitView } from '../cockpitView'
import Tabs, { type TabDef } from './Tabs'

// `own`: Beschriftung des Reiters des Objekts, „‹Objekt› · ‹Zeitraum›“ (`cockpitOwnLabel`)
export const cockpitOwnLabel = (propertyName: string | undefined, periodLabel: string): string => `${propertyName || 'Objekt'} · ${periodLabel}`

// Die beiden Ansichten sind eigene Seiten: Der Wechsel hängt die Reiterleiste neu ein, und der Fokus fiele auf `body`
// (Durchsicht Schritt 6, S2). Wer an der Leiste wechselt, merkt sich das hier; die neue Leiste holt den Fokus auf ihren
// gewählten Reiter.
let focusAfterSwitch: CockpitView | null = null

export default function CockpitTabs({ view, own, onChange, children }: { view: CockpitView; own: string; onChange: (view: CockpitView) => void; children: ReactNode }) {
  useEffect(() => {
    if (focusAfterSwitch !== view) return
    focusAfterSwitch = null
    document.getElementById(`cockpit-tab-${view}`)?.focus()
  }, [view])
  const change = (next: CockpitView) => {
    if (next === view) return
    focusAfterSwitch = next
    onChange(next)
  }
  const tabs: TabDef<CockpitView>[] = [
    { id: 'all', label: 'Alle Objekte' },
    { id: 'own', label: own },
  ]
  const other: CockpitView = view === 'own' ? 'all' : 'own'
  return (
    <>
      <Tabs label="Ansicht des Cockpits" idPrefix="cockpit" tabs={tabs} value={view} onChange={change} />
      <div role="tabpanel" id={`cockpit-${view}`} aria-labelledby={`cockpit-tab-${view}`} tabIndex={0}>{children}</div>
      <div role="tabpanel" id={`cockpit-${other}`} aria-labelledby={`cockpit-tab-${other}`} hidden />
    </>
  )
}
