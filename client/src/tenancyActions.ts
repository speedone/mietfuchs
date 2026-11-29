// Seltene Aktionen eines Mietverhältnisses (#765, Punkt 6): Statt bis zu fünf Knöpfen je Zeile der Stammdaten steht
// „Bearbeiten“ (✎) als Knopf und alles Übrige in einem Menü (ActionMenu.tsx). Ein Eintrag, der gerade nicht geht, bleibt
// stehen und nennt seinen Grund, damit niemand ihn sucht; die Regeln sind die der Knöpfe von vorher.
import { fmtDate } from './api'
import type { Tenancy } from './types'
import type { MenuItem } from './components/ActionMenu'

export type TenancyActionId = 'change' | 'deposit' | 'rentIncrease' | 'delete'

export function tenancyActions(t: Pick<Tenancy, 'end'>, today: string): MenuItem<TenancyActionId>[] {
  return [
    // Nur ein laufendes Mietverhältnis hat einen Mieterwechsel; ein beendetes hat seinen Auszug schon.
    {
      id: 'change',
      label: 'Mieterwechsel',
      reason: t.end ? `Das Mietverhältnis hat schon ein Ende (${fmtDate(t.end)}). Den nächsten Mieter legen Sie mit „+ Mietverhältnis anlegen“ an.` : null,
    },
    // Immer, auch ohne vereinbarte Höhe (Durchsicht G4): sonst ließe sich die erste Buchung nicht anlegen.
    { id: 'deposit', label: 'Kaution führen', reason: null },
    // Durchsicht K5: auch bei gekündigtem Mietverhältnis; nur nach dem Auszug nicht mehr.
    {
      id: 'rentIncrease',
      label: 'Mieterhöhung',
      reason: t.end !== null && t.end < today ? 'Nach dem Auszug ist keine Mieterhöhung mehr möglich.' : null,
    },
    { id: 'delete', label: 'Mietverhältnis löschen …', reason: null, danger: true },
  ]
}
