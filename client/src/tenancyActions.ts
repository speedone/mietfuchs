// Seltene Aktionen eines Mietverhältnisses (#765, Punkt 6): Statt bis zu fünf Knöpfen je Zeile der Stammdaten steht
// „Bearbeiten“ (✎) als Knopf und alles Übrige in einem Menü (ActionMenu.tsx). Ein Eintrag, der gerade nicht geht, bleibt
// stehen und nennt seinen Grund, damit niemand ihn sucht; die Regeln sind die der Knöpfe von vorher.
import { fmtDate } from './api'
import type { Tenancy } from './types'
import type { MenuItem } from './components/ActionMenu'

export type TenancyActionId = 'change' | 'documents' | 'deposit' | 'installments' | 'rentIncrease' | 'letter'

// Ob eine Mieterhöhung noch geht (Durchsicht K5): auch bei gekündigtem Mietverhältnis, nur nach dem Auszug nicht mehr.
// Dieselbe Regel für den Eintrag im Menü und den Knopf unter der Kaltmiete (#793).
export const rentIncreaseOpen = (t: Pick<Tenancy, 'end'>, today: string): boolean => !(t.end !== null && t.end < today)

export function tenancyActions(t: Pick<Tenancy, 'end'>, today: string): MenuItem<TenancyActionId>[] {
  return [
    // Nur ein laufendes Mietverhältnis hat einen Mieterwechsel; ein beendetes hat seinen Auszug schon.
    {
      id: 'change',
      label: 'Mieterwechsel',
      reason: t.end ? `Das Mietverhältnis hat schon ein Ende (${fmtDate(t.end)}). Den nächsten Mieter legen Sie mit „+ Mietverhältnis anlegen“ an.` : null,
    },
    // Die Akte des Mietverhältnisses (#802, #1168): alles zum Mieter, auch nach dem Auszug.
    { id: 'documents', label: 'Akte öffnen', reason: null },
    // #1226: ein freier Brief, auch nach dem Auszug
    { id: 'letter', label: 'Brief schreiben …', reason: null },
    // Immer, auch ohne vereinbarte Höhe (Durchsicht G4): sonst ließe sich die erste Buchung nicht anlegen.
    { id: 'deposit', label: 'Kaution führen', reason: null },
    // #988: immer, auch nach dem Auszug (eine Nachzahlung aus der letzten Abrechnung); was es zu vereinbaren gibt, sagt das Fenster.
    { id: 'installments', label: 'Ratenvereinbarung …', reason: null },
    // Durchsicht K5: auch bei gekündigtem Mietverhältnis; nur nach dem Auszug nicht mehr.
    {
      id: 'rentIncrease',
      label: 'Mieterhöhung',
      reason: !rentIncreaseOpen(t, today) ? 'Nach dem Auszug ist keine Mieterhöhung mehr möglich.' : null,
    },
    // Gelöscht wird im Fenster „Mietverhältnis bearbeiten“ (#991), nicht hier
  ]
}
