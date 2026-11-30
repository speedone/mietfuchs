// @vitest-environment jsdom
// #762, Punkt 1: Der Hinweis zum abgeschlossenen Stand lädt die Abrechnung des Zeitraums, nennt Stand und Unterschied und
// führt mit einem Klick zur Seite Abrechnung; bei einer offenen Abrechnung steht nichts da.
import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { Settlement } from '../types'
import { ClosedStandNote, ClosedStandNotesOfYearView, yearTargets } from './ClosedStandNote'

const SLOW = { timeout: 5000 }
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

function stub(answer: Pick<Settlement, 'closed' | 'deviation'>) {
  const urls: string[] = []
  vi.stubGlobal('fetch', async (url: string) => {
    urls.push(url)
    return new Response(JSON.stringify(answer), { status: 200, headers: { 'content-type': 'application/json' } })
  })
  return urls
}

test('abgeschlossen und versendet: Stand, Unterschied je Mieter, Sprung zur Abrechnung des Zeitraums', async () => {
  const urls = stub({
    closed: { closedAt: '2026-03-10T10:00:00.000Z', sentAt: '2026-03-12' },
    deviation: { comparable: true, valueChanges: [], deadline: '2026-12-31', deadlinePassed: false, deviations: [{ tenancyId: 't1', tenantName: 'Anna Becker', unitName: 'EG', frozenBalanceCents: -14054, currentBalanceCents: -19054, differenceCents: -5000, direction: 'landlord' }] },
  })
  const go = vi.fn()
  render(<ClosedStandNote page="zaehler" propertyId="p1" period={{ param: '2025-01', label: '2025' }} onNavigate={go} />)
  expect(await screen.findByText('Abrechnung 2025 abgeschlossen am 10.03.2026, versendet am 12.03.2026', {}, SLOW)).toBeTruthy()
  expect(document.body.textContent?.replace(/[\u00a0\u202f]/g, ' ')).toContain('Anna Becker 50,00 € zugunsten des Vermieters')
  expect(urls[0]).toBe('/api/settlement/2025-01?property=p1')
  fireEvent.click(screen.getByRole('button', { name: 'Zur Abrechnung: was die Mieter bekommen haben' }))
  expect(go).toHaveBeenCalledTimes(1)
})

test('offen: kein Hinweis', async () => {
  stub({ closed: null })
  const { container } = render(<ClosedStandNote page="kosten" propertyId="p1" period={{ param: '2025', label: '2025' }} />)
  await new Promise((r) => setTimeout(r, 50))
  expect(container.textContent).toBe('')
})

test('getrennte Heizkostenabrechnung: eigener Pfad und Titel', async () => {
  const urls = stub({ closed: { closedAt: '2026-03-10T10:00:00.000Z', sentAt: null } })
  render(<ClosedStandNote page="heizkosten" propertyId="p1" path="/api/heating-settlement/h1/2024-07" period={{ param: '2024-07', label: '2024/2025' }} />)
  expect(await screen.findByText('Heizkostenabrechnung 2024/2025 abgeschlossen am 10.03.2026, noch nicht versendet', {}, SLOW)).toBeTruthy()
  expect(urls[0]).toBe('/api/heating-settlement/h1/2024-07?property=p1')
})

// #762, Nachprüfung K3: Auf Steuer und Mietkonto führt der Knopf zur Abrechnung des genannten Zeitraums (erst wechseln,
// dann springen), nicht zu der des in der Seitenleiste gewählten.
test('Kalenderjahr: je berührtem Zeitraum ein Hinweis, der Knopf wechselt in seinen Zeitraum', async () => {
  stub({ closed: { closedAt: '2026-03-10T10:00:00.000Z', sentAt: '2026-03-12' }, deviation: { comparable: true, valueChanges: [], deadline: '2026-12-31', deadlinePassed: false, deviations: [] } })
  const switched: string[] = []
  const go = vi.fn()
  render(<ClosedStandNotesOfYearView page="steuer" targets={yearTargets({ startMonth: 5, changes: [] }, false, 2025)} propertyId="p1"
    switchTo={async (v) => { switched.push(v); return true }} onNavigate={go} />)
  const buttons = await screen.findAllByRole('button', { name: 'Zur Abrechnung: was die Mieter bekommen haben' }, SLOW)
  expect(buttons).toHaveLength(2)
  fireEvent.click(buttons[0] as HTMLElement)
  await vi.waitFor(() => expect(go).toHaveBeenCalledTimes(1))
  expect(switched).toEqual(['2024-05'])
  expect(screen.getByText(/Abrechnung 2024\/2025 abgeschlossen/)).toBeTruthy()
})
