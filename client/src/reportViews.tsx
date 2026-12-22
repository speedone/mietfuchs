// Die Bausteine der Berichte (#1099, Verzeichnis in reports.ts): je Kennung aus `ReportViewId` eine Komponente,
// die die Seite „Berichte“ aus der Kachel öffnet. Sie zeichnet ihren Rahmen (ReportFrame, seit #1128 statt eines
// Seitenfensters) und geht mit `onClose` zu den Kacheln zurück; Sprünge in andere Seiten gehen über `onNavigate`. #1100 und #1101 tragen ihre hier ein.
import type { ComponentType } from 'react'
import type { NavTarget } from './nav'
import type { JumpTarget } from './focus'
import type { ReportViewId } from './reports'
import SurplusYearsReport from './components/SurplusYearsReport'
import CostPerAreaReport from './components/CostPerAreaReport'
import RentHistoryReport from './components/RentHistoryReport'
import VacancyReport from './components/VacancyReport'
import ResultHistoryReport from './components/ResultHistoryReport'
import MaintenanceHistoryReport from './components/MaintenanceHistoryReport'

export type ReportViewProps = {
  onClose: () => void
  onNavigate: (target: NavTarget, focus?: JumpTarget) => void
}

export const REPORT_VIEWS: Record<ReportViewId, ComponentType<ReportViewProps>> = {
  surplus: SurplusYearsReport,
  costPerM2: CostPerAreaReport,
  rentHistory: RentHistoryReport,
  vacancy: VacancyReport,
  resultHistory: ResultHistoryReport,
  maintenance: MaintenanceHistoryReport,
}

// Der Baustein eines Berichts
export function reportView(id: ReportViewId): ComponentType<ReportViewProps> {
  return REPORT_VIEWS[id]
}
