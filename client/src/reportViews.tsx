// Die Bausteine der neuen Auswertungen (#1099, Verzeichnis in reports.ts): je Kennung aus `ReportViewId` eine Komponente,
// die die Seite „Auswertungen“ aus der Kachel öffnet. Sie zeichnet ihr eigenes Seitenfenster (Drawer) und schließt es mit
// `onClose`; Sprünge in andere Seiten gehen über `onNavigate`. #1100 und #1101 tragen ihre hier ein.
import type { ComponentType } from 'react'
import type { NavTarget } from './nav'
import type { JumpTarget } from './focus'
import type { ReportViewId } from './reports'
import SurplusYearsDrawer from './components/SurplusYearsDrawer'
import CostPerAreaDrawer from './components/CostPerAreaDrawer'
import RentHistoryDrawer from './components/RentHistoryDrawer'
import VacancyDrawer from './components/VacancyDrawer'
import ResultHistoryDrawer from './components/ResultHistoryDrawer'
import MaintenanceHistoryDrawer from './components/MaintenanceHistoryDrawer'

export type ReportViewProps = {
  onClose: () => void
  onNavigate: (target: NavTarget, focus?: JumpTarget) => void
}

export const REPORT_VIEWS: Record<ReportViewId, ComponentType<ReportViewProps>> = {
  surplus: SurplusYearsDrawer,
  costPerM2: CostPerAreaDrawer,
  rentHistory: RentHistoryDrawer,
  vacancy: VacancyDrawer,
  resultHistory: ResultHistoryDrawer,
  maintenance: MaintenanceHistoryDrawer,
}

// Der Baustein einer Auswertung
export function reportView(id: ReportViewId): ComponentType<ReportViewProps> {
  return REPORT_VIEWS[id]
}
