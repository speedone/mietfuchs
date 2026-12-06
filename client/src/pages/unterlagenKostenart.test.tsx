// @vitest-environment jsdom
// Der Ordner der Belege in den Unterlagen (#802, Entwurf 2026-12-05 Abschnitt 4, Plan Task 6b): Die Ansicht „Nach
// Kostenart“ zeigt Register, Summe und Belegabdeckung wie vorher die Ansicht „Ordner“ der Seite Belege (dieselben Zahlen
// wie in Belege.test.tsx), die Mappe ist aus dem Ordner eines Mietverhältnisses erreichbar, und die Seite Belege zeigt nur
// noch den Eingang; ein Beleg mit Position geht von dort in den Ordner der Unterlagen.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { calendarPeriod } from '../../../shared/period.ts'
import type { ArchiveInput } from '../../../shared/archiveTree.ts'
import type { CostItem, Property, Tenancy, Unit, UploadInfo } from '../types'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from '../components/feedback'
import Belege from './Belege'
import Unterlagen from './Unterlagen'
import { EMPTY_UNTERLAGEN_STATE } from '../unterlagenView'

vi.setConfig({ testTimeout: 20000 })
const SLOW = { timeout: 5000 }
const YEAR = new Date().getFullYear() - 1
const PROPS = [{ id: 'p1', name: 'Lindenstraße', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }] as Property[]
const up = (file: string): UploadInfo => ({
  file, size: 2048, mtime: '2026-01-02T10:00:00.000Z', originalName: file.replace(/^\d+_/, ''), mimeType: 'application/pdf',
  uploadedAt: '2026-01-02T10:00:00.000Z', sha256: file, propertyId: null, year: null, invoiceDate: null, kind: 'receipt', folderId: null, serial: null,
})
const ITEMS: CostItem[] = [
  { id: 'gs', propertyId: 'p1', period: calendarPeriod(YEAR), category: 'Grundsteuer', description: 'Grundsteuer B', amountCents: 60000, key: 'area', invoiceFile: '1_gs.pdf', vendor: 'Stadt' },
  { id: 'w1', propertyId: 'p1', period: calendarPeriod(YEAR), category: 'Wasser/Abwasser', description: 'Wasser', amountCents: 98000, key: 'area', invoiceFile: '2_wasser.pdf', vendor: 'Stadtwerke' },
  { id: 'w2', propertyId: 'p1', period: calendarPeriod(YEAR), category: 'Wasser/Abwasser', description: 'Abwasser', amountCents: 26000, key: 'area' },
]
const ARCHIVE = (): ArchiveInput => ({
  properties: PROPS,
  units: [{ id: 'u1', propertyId: 'p1', name: 'EG links', parentUnitId: null }] as unknown as Unit[],
  tenancies: [{ id: 't1', unitId: 'u1', tenantName: 'Schulz', start: '2021-03-01', end: null }] as unknown as Tenancy[],
  equipment: [], damages: [], works: [], folders: [], documents: [], uploads: [up('1_gs.pdf'), up('2_wasser.pdf')], costItems: ITEMS, uploadLinks: {},
})

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('fetch', async (url: string) => {
    const u = new URL(url, 'http://x')
    let body: unknown = []
    if (u.pathname === '/api/archive') body = ARCHIVE()
    else if (u.pathname === '/api/properties') body = PROPS
    else if (u.pathname === '/api/uploads') body = [up('1_gs.pdf'), up('2_wasser.pdf')]
    else if (u.pathname === '/api/costItems') body = ITEMS
    else if (u.pathname.startsWith('/api/settlement/')) body = { year: YEAR, statements: [], landlord: { rows: [], totalCents: 0 } }
    else if (u.pathname === '/api/ai/status') body = { ok: true }
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const thumb = () => Promise.resolve('data:image/gif;base64,R0lGODlhAQABAAAAACw=')
const page = (selected: string | null = null) => {
  if (selected) sessionStorage.setItem('mietfuchs.unterlagen', JSON.stringify({ ...EMPTY_UNTERLAGEN_STATE, selected, expanded: ['property:p1', 'unit:u1'] }))
  return render(
    <PeriodProvider>
      <PropertyProvider>
        <UIProvider>
          <Unterlagen today="2026-12-05" categoryView={<Belege view="ordner" units={[]} settings={null} onNavigate={() => {}} renderThumb={thumb} />} />
        </UIProvider>
      </PropertyProvider>
    </PeriodProvider>,
  )
}

test('Nach Kostenart: Register mit Summe und Belegabdeckung wie im bisherigen Ordner, ohne Reiter und ohne zweiten Seitenkopf', async () => {
  page()
  fireEvent.change(await screen.findByLabelText('Ansicht', undefined, SLOW), { target: { value: 'category' } })
  const region = await screen.findByRole('region', { name: 'Belege nach Kostenart' })
  await within(region).findByText('Wasser/Abwasser', undefined, SLOW)
  const wasser = within(region).getByText('Wasser/Abwasser').closest('details') as HTMLElement
  expect(within(wasser).getByText('1.240,00 €')).toBeTruthy()
  expect(within(wasser).getByText(/1 von 2 Positionen ohne Beleg/)).toBeTruthy()
  expect(screen.queryByRole('tablist')).toBeNull()
  expect(screen.queryByRole('heading', { level: 1, name: 'Eingang' })).toBeNull()
  expect(within(region).getByTestId('belege-context').textContent).toBe(`Lindenstraße · Abrechnungsjahr ${YEAR} · aus der Seitenleiste`)
})

test('Mappe für die Abrechnung: aus dem Ordner des Mietverhältnisses in die Ansicht mit den Mappen', async () => {
  page('tenancy:t1')
  fireEvent.click(await screen.findByRole('button', { name: 'Mappe für die Abrechnung' }, SLOW))
  await waitFor(() => expect((screen.getByLabelText('Ansicht') as HTMLSelectElement).value).toBe('category'))
  expect(await screen.findByText(/Mappen packen/, undefined, SLOW)).toBeTruthy()
})

// Durchsicht S6: Wie vorher (Entwurf 5.5) öffnet der Knopf die Mappe selbst, nicht nur die Ansicht; App.tsx reicht den
// Wunsch als `openPack` an den Ordner der Belege.
test('Ordner der Belege mit `openPack`: die Belegmappe für Mieter ist aufgeklappt und hat den Fokus', async () => {
  const opened = vi.fn()
  render(
    <PeriodProvider>
      <PropertyProvider>
        <UIProvider>
          <Belege view="ordner" units={[]} settings={null} onNavigate={() => {}} renderThumb={thumb} openPack onPackOpened={opened} />
        </UIProvider>
      </PropertyProvider>
    </PeriodProvider>,
  )
  const summary = await screen.findByText(/Belegmappe für Mieter/, undefined, SLOW)
  await waitFor(() => expect((summary.closest('details') as HTMLDetailsElement).open).toBe(true), SLOW)
  expect(document.activeElement).toBe(summary)
  expect(opened).toHaveBeenCalled()
})

test('Seite Belege nur mit Eingang: ein Beleg an einer Position geht in den Ordner der Unterlagen', async () => {
  const elsewhere = vi.fn()
  render(
    <PeriodProvider>
      <PropertyProvider>
        <Belege view="eingang" units={[]} settings={null} onNavigate={() => {}} renderThumb={thumb} focusFile="2_wasser.pdf" onElsewhere={elsewhere} />
      </PropertyProvider>
    </PeriodProvider>,
  )
  await waitFor(() => expect(elsewhere).toHaveBeenCalledWith('ordner', '2_wasser.pdf'), SLOW)
  expect(screen.queryByRole('tablist')).toBeNull()
  expect(document.querySelector('[data-view="ordner"]')).toBeNull()
})
