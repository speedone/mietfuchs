// Ein Bericht der Seite „Berichte“ mit allem, was er um sich hat (#1144): Zeitraum, Objekt, Meldungen und der gemeinsame Filter.
import type { ComponentType } from 'react'
import { render } from '@testing-library/react'
import { UIProvider } from '../components/feedback'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { ReportFilterProvider, REPORT_FILTER_KEY, useStoredReportFilter } from '../reportFilterState'
import { SheetLandlordProvider } from '../sheetLandlord'
import type { ReportFilter } from '../reportFilter'
import type { ReportViewProps } from '../reportViews'

type Extra = Pick<ReportViewProps, 'settings'>
function Page({ View, onClose, onOpenReport = () => {}, ...extra }: { View: ComponentType<ReportViewProps>; onClose: () => void; onOpenReport?: ReportViewProps['onOpenReport'] } & Extra) {
  const state = useStoredReportFilter()
  return <ReportFilterProvider value={state}><View {...extra} onClose={onClose} onNavigate={() => {}} onOpenReport={onOpenReport} /></ReportFilterProvider>
}
export function renderReport(View: ComponentType<ReportViewProps>, { onClose = () => {}, filter, ...extra }: { onClose?: () => void; filter?: Partial<ReportFilter>; onOpenReport?: ReportViewProps['onOpenReport'] } & Extra = {}) {
  if (filter) sessionStorage.setItem(REPORT_FILTER_KEY, JSON.stringify({ v: 1, properties: { kind: 'current' }, time: { kind: 'default' }, filters: [], ...filter }))
  return render(<PeriodProvider><PropertyProvider><UIProvider><SheetLandlordProvider settings={extra.settings ?? null}><Page View={View} onClose={onClose} {...extra} /></SheetLandlordProvider></UIProvider></PropertyProvider></PeriodProvider>)
}
export const storedFilter = (): ReportFilter => JSON.parse(sessionStorage.getItem(REPORT_FILTER_KEY) ?? 'null') as ReportFilter
