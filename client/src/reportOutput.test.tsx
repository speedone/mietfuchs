// @vitest-environment jsdom
// Meldungen eines Berichts über viele Objekte (#1144): Sie nennen Fehlendes in einem Satz und bleiben im Bild.
import { afterEach, expect, test } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { ReportFailures, missingText } from './components/ReportBar'
import { EMPTY_REPORT_FILTER } from './reportFilter'
import type { ReportSelection } from './reportFilterState'
import { REPORT_SOURCES } from './reportSources'
import { exportedText } from './reportOutput'
import { silentText } from './surplusView'
import { wasteMissing, type WastePart } from './wasteReportView'

afterEach(cleanup)
const names = Array.from({ length: 25 }, (_, i) => `Haus ${i + 1}`)
const failed = names.map((name) => ({ id: name, name, error: 'Der Server antwortet nicht.' }))

test('25 Objekte: jede Aufzählung in der Meldung nennt acht und die Zahl der übrigen', () => {
  const sel = { filter: EMPTY_REPORT_FILTER, scope: REPORT_SOURCES.costPerM2 } as unknown as ReportSelection
  const none = names.map((name): WastePart => ({ name, report: { counted: null, groups: [] } } as unknown as WastePart))
  for (const text of [exportedText('Bericht', sel, failed), missingText(failed) ?? '', silentText({ silent: names }, null, true) ?? '', wasteMissing(none, 2025, true, true).join(' ')]) {
    expect(text).toContain('Haus 8 und 17 weitere')
    expect(text.length).toBeLessThan(260)
  }
  // Das Blatt nennt alle
  expect(silentText({ silent: names }, null)).toContain('Haus 25')
  expect(wasteMissing(none, 2025, true).join(' ')).toContain('Haus 25')
})

test('nicht geladen: derselbe Grund ein Kasten mit allen Namen, ein anderer für sich', () => {
  render(<ReportFailures failed={[...failed, { id: 'x', name: 'Turm', error: 'Der Einzug fehlt.' }]} retry={() => {}} />)
  expect(screen.getAllByRole('button', { name: 'Erneut versuchen' })).toHaveLength(2)
  expect(screen.getByText(/Nicht geladen: Haus 1, .*Haus 25/)).toBeTruthy()
  expect(screen.getByText('Nicht geladen: Turm')).toBeTruthy()
})
