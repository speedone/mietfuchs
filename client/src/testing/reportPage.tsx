// Ein Bericht der Seite „Berichte“ mit allem, was er um sich hat (#1144): Zeitraum, Objekt, Meldungen und der gemeinsame Filter.
import type { ComponentType } from 'react'
import { render } from '@testing-library/react'
import { UIProvider } from '../components/feedback'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { ReportFilterProvider, REPORT_FILTER_KEY, useStoredReportFilter } from '../reportFilterState'
import type { ReportFilter } from '../reportFilter'
import type { ReportViewProps } from '../reportViews'

function Page({ View, onClose }: { View: ComponentType<ReportViewProps>; onClose: () => void }) {
  const state = useStoredReportFilter()
  return <ReportFilterProvider value={state}><View onClose={onClose} onNavigate={() => {}} /></ReportFilterProvider>
}
export function renderReport(View: ComponentType<ReportViewProps>, { onClose = () => {}, filter }: { onClose?: () => void; filter?: Partial<ReportFilter> } = {}) {
  if (filter) sessionStorage.setItem(REPORT_FILTER_KEY, JSON.stringify({ v: 1, properties: { kind: 'current' }, time: { kind: 'default' }, filters: [], ...filter }))
  return render(<PeriodProvider><PropertyProvider><UIProvider><Page View={View} onClose={onClose} /></UIProvider></PropertyProvider></PeriodProvider>)
}
export const storedFilter = (): ReportFilter => JSON.parse(sessionStorage.getItem(REPORT_FILTER_KEY) ?? 'null') as ReportFilter
