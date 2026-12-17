// Status zur Umsatzsteuer in den Einstellungen und am Objekt (#316, Plan S1-4.2).
import { describe, expect, it } from 'vitest'
import type { Property } from './types'
import { isValidVatSettings, propertyVatBody, propertyVatFormOf, PROPERTY_VAT_OWN_OPTIONS, showsPropertyVat, showsVatSettings, statusTouchQuestion, vatSettingsBody, vatSettingsFormOf, VAT_STATUS_OPTIONS } from './vatSettingsForm'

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
    expect(statusTouchQuestion('Satz', { vatStatusTouches: [{ tenancyId: 't', tenantName: 'A' }] })?.confirmLabel).toBe('Speichern')
    expect(statusTouchQuestion('Satz', { error: 'x' })).toBeNull()
  })
})

// Am Objekt (#316, Plan S1-4.2): „gehört zu Ihnen wie in den Einstellungen“ oder „eigene Angaben“ (Spezifikation
// Abschnitt 4, „Beim Vermieter“).
describe('Umsatzsteuer am Objekt', () => {
  const plain: Pick<Property, 'ownVatEntity' | 'vatStatus' | 'taxNumber' | 'vatId'> = {}
  const own: Pick<Property, 'ownVatEntity' | 'vatStatus' | 'taxNumber' | 'vatId'> = { ownVatEntity: true, vatStatus: [{ from: '2026-01-01', status: 'regular' }], taxNumber: '21/815/08150', vatId: null }
  it('zeigt den Abschnitt erst, wenn Einstellungen oder Objekt Angaben zur Umsatzsteuer haben', () => {
    expect(showsPropertyVat(plain, null)).toBe(false)
    expect(showsPropertyVat(plain, { vatStatus: [], taxNumber: null, vatId: null })).toBe(false)
    expect(showsPropertyVat(plain, { vatStatus: [{ from: '2026-01-01', status: 'regular' }] })).toBe(true)
    expect(showsPropertyVat(own, null)).toBe(true)
  })
  it('jede Auswahl zeigt das Gespeicherte', () => {
    const f = propertyVatFormOf(own)
    expect(PROPERTY_VAT_OWN_OPTIONS.map((o) => o.value)).toContain(f.own)
    expect(f).toMatchObject({ own: 'own', taxNumber: '21/815/08150', vatId: '' })
    expect(propertyVatFormOf(plain).own).toBe('settings')
  })
  it('ohne Änderung geht kein Schlüssel mit', () => {
    expect(propertyVatBody(propertyVatFormOf(plain), plain)).toEqual({ body: {} })
    expect(propertyVatBody(propertyVatFormOf(own), own)).toEqual({ body: {} })
  })
  it('eigene Angaben: Haken, Status und Nummer; zurück zu den Einstellungen leert alles', () => {
    const f = { ...propertyVatFormOf(plain), own: 'own' as const, steps: [{ from: '2026-07-01', status: 'regular' as const }], taxNumber: ' 1 ' }
    expect(propertyVatBody(f, plain)).toEqual({ body: { ownVatEntity: true, vatStatus: [{ from: '2026-07-01', status: 'regular' }], taxNumber: '1' } })
    expect(propertyVatBody({ ...propertyVatFormOf(own), own: 'settings' }, own)).toEqual({ body: { ownVatEntity: false, vatStatus: [], taxNumber: null } })
  })
  it('meldet einen fehlenden Tag nur mit eigenen Angaben', () => {
    const f = { ...propertyVatFormOf(plain), own: 'own' as const, steps: [{ from: '', status: 'regular' as const }] }
    const r = propertyVatBody(f, plain)
    expect('problems' in r && r.problems.map((p) => p.field)).toEqual(['vatStatus.0.from'])
    expect(propertyVatBody({ ...f, own: 'settings' }, plain)).toEqual({ body: {} })
  })
})
