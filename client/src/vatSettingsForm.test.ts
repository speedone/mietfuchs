// Status zur Umsatzsteuer in den Einstellungen und am Objekt (#316, Plan S1-4.2).
import { describe, expect, it } from 'vitest'
import { isValidVatSettings, showsVatSettings, statusTouchQuestion, vatSettingsBody, vatSettingsFormOf, VAT_STATUS_OPTIONS } from './vatSettingsForm'

describe('vatSettingsForm', () => {
  it('zeigt nichts ohne Status und ohne Nummer', () => {
    expect(showsVatSettings({})).toBe(false)
    expect(showsVatSettings({ vatStatus: [], taxNumber: null })).toBe(false)
    expect(showsVatSettings({ vatStatus: [{ from: '2026-07-01', status: 'regular' }] })).toBe(true)
    expect(showsVatSettings({ taxNumber: '21/815/08150' })).toBe(true)
  })
  it('jeder gespeicherte Status steht in den Optionen', () => {
    const f = vatSettingsFormOf({ vatStatus: [{ from: '2026-07-01', status: 'regular' }, { from: '2025-01-01', status: 'smallBusiness' }] })
    expect(f.steps.map((s) => s.from)).toEqual(['2025-01-01', '2026-07-01'])
    expect(f.steps.every((s) => VAT_STATUS_OPTIONS.some((o) => o.value === s.status))).toBe(true)
    expect(isValidVatSettings(f)).toBe(true)
  })
  it('schickt nur Geändertes, Nummern getrimmt, leer als null', () => {
    const saved = { vatStatus: [{ from: '2026-07-01', status: 'regular' as const }], taxNumber: '1' }
    expect(vatSettingsBody(vatSettingsFormOf(saved), saved)).toEqual({ body: {} })
    expect(vatSettingsBody({ ...vatSettingsFormOf(saved), taxNumber: ' ', vatId: ' DE123 ' }, saved)).toEqual({ body: { taxNumber: null, vatId: 'DE123' } })
    const r = vatSettingsBody({ ...vatSettingsFormOf(saved), steps: [{ from: '2026-07-01', status: 'smallBusiness' }] }, saved)
    expect(r).toEqual({ body: { vatStatus: [{ from: '2026-07-01', status: 'smallBusiness' }] } })
  })
  it('meldet einen fehlenden Tag und eine zu lange Nummer am Feld', () => {
    const r = vatSettingsBody({ steps: [{ from: '1.7.2026', status: 'regular' }], taxNumber: 'x'.repeat(41), vatId: '' }, {})
    expect('problems' in r && r.problems.map((p) => p.field)).toEqual(['vatStatus.0.from', 'taxNumber'])
  })
  it('fragt nur bei berührten Mietverhältnissen nach', () => {
    expect(statusTouchQuestion('Satz', { vatStatusTouches: [{ tenancyId: 't', tenantName: 'A' }] })?.confirmLabel).toBe('Ändern')
    expect(statusTouchQuestion('Satz', { error: 'x' })).toBeNull()
  })
})
