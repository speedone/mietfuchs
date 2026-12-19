// „Kostenposition anlegen“ aus einer Arbeit (Praxisrunde B zu #801): Vorbelegung des bestehenden Kostenformulars, Satz zum
// gewechselten Abrechnungsjahr und die Verknüpfung danach über die bestehende Route der Arbeit. Ohne DOM.
import { describe, expect, it } from 'vitest'
import type { Unit, WorkEntry } from '../../shared/types.ts'
import { backToWorkLabel, COMMUNITY_INVOICE_NOTE, invoiceLinkBody, invoicePeriod, invoiceTargetDay, invoicePeriodNote, workInvoiceForm, workInvoiceIntro, workInvoiceStart } from './workInvoice'

const units = [{ id: 'u1', propertyId: 'p1', name: '1. OG links', areaM2: 60, participates: true }] as Unit[]
const work = (patch: Partial<WorkEntry> = {}): WorkEntry => ({
  id: 'w1', propertyId: 'p1', unitId: 'u1', equipmentId: null, dutyKey: null, kind: 'repair', doneOn: '2026-06-18',
  contractor: 'Sanitär Klein', byCommunity: false, description: 'Leitung im Bad', note: null, damageId: 's1', costItemIds: [], dutyEquipmentIds: [], ...patch,
})
const damage = { id: 's1', title: 'Wasserfleck an der Decke Bad' }

describe('Vorbelegung', () => {
  it('Reparatur an einer Wohnung: nicht umlagefähig, für die Steuer der Wohnung zugeordnet, Handwerker und Beschreibung', () => {
    const form = workInvoiceForm(workInvoiceStart(work(), damage, false), units, [])
    expect(form).toMatchObject({ category: 'Nicht umlagefähig', key: 'direct', directUnitId: 'u1', vendor: 'Sanitär Klein', description: 'Reparatur: Leitung im Bad' })
  })

  it('Wartung: Kostenart zu wählen, nicht still die erste der Liste', () => {
    const form = workInvoiceForm(workInvoiceStart(work({ kind: 'maintenance', description: null, damageId: null }), null, false), units, [])
    expect(form.category).toBe('')
    expect(form.description).toBe('Wartung vom 18.06.2026')
  })

  it('Erstattung der Versicherung: nicht umlagefähig, Beschreibung nennt den Schaden', () => {
    const start = workInvoiceStart(work(), damage, true)
    const form = workInvoiceForm(start, units, [])
    expect(form).toMatchObject({ category: 'Nicht umlagefähig', vendor: '', description: 'Erstattung der Versicherung: Wasserfleck an der Decke Bad' })
    expect(workInvoiceIntro(start)).toMatch(/^Erstattung der Versicherung zum Schaden „Wasserfleck an der Decke Bad“: Tragen Sie den Betrag mit Minus ein \(Gutschrift\)\./)
    expect(workInvoiceIntro(workInvoiceStart(work(), damage, false))).toBe('Rechnung zur Arbeit „Reparatur vom 18.06.2026“. Nach dem Anlegen verknüpft Mietfuchs die Position mit der Arbeit.')
  })
})

describe('Durchsicht S3: Arbeit der Gemeinschaft', () => {
  it('keine Kostenart und kein Handwerker vorbelegt, der Satz nennt den eigenen Anteil', () => {
    const start = workInvoiceStart(work({ byCommunity: true }), damage, false)
    const form = workInvoiceForm(start, units, [])
    expect(form.category).toBe('')
    expect(form.vendor).toBe('')
    expect(form.key).not.toBe('direct')
    expect(workInvoiceIntro(start)).toContain(COMMUNITY_INVOICE_NOTE)
    expect(COMMUNITY_INVOICE_NOTE).toBe('Die Rechnung hat die Gemeinschaft bezahlt. Erfassen Sie hier nur Ihren Anteil aus der Abrechnung der Gemeinschaft (Hausgeld oder Entnahme aus der Erhaltungsrücklage).')
  })
})

describe('Abrechnungsjahr', () => {
  it('ein Satz nur, wenn der Zeitraum gewechselt wurde', () => {
    expect(invoicePeriodNote('2025', '2026')).toBe('Das Abrechnungsjahr ist jetzt 2026, das Jahr der Arbeit; vorher war 2025 gewählt.')
    expect(invoicePeriodNote('2026', '2026')).toBeNull()
  })

  it('Durchsicht S4: Ziel ist bei der Rechnung der Tag der Arbeit, bei der Erstattung heute (Jahr des Eingangs)', () => {
    expect(invoiceTargetDay(workInvoiceStart(work(), damage, false), '2027-02-03')).toBe('2026-06-18')
    expect(invoiceTargetDay(workInvoiceStart(work(), damage, true), '2027-02-03')).toBe('2027-02-03')
    expect(workInvoiceIntro(workInvoiceStart(work(), damage, true))).toContain('Tragen Sie unter „Bezahlt am“ den Tag ein, an dem die Erstattung eingegangen ist')
  })

  it('der Zeitraum ist der, in dem der Tag der Arbeit liegt, auch bei abweichendem Abrechnungszeitraum', () => {
    expect(invoicePeriod({ startMonth: 1, changes: [] }, '2026-06-18')).toMatchObject({ key: '2026-01', label: '2026' })
    const shifted = invoicePeriod({ startMonth: 7, changes: [] }, '2026-06-18')
    expect(shifted?.from).toBe('2025-07-01')
    expect(invoicePeriod({ startMonth: 7, changes: [] }, '')).toBeNull()
  })
})

describe('Verknüpfen', () => {
  it('hängt die neue Position an, mit dem gesehenen Stand der Arbeit; doppelt nie', () => {
    const w = work({ costItemIds: ['alt'] })
    expect(invoiceLinkBody(w, ['neu'])).toEqual({ costItemIds: ['alt', 'neu'], ifUnchanged: w })
    expect(invoiceLinkBody(w, ['alt'])).toBeNull()
    // Durchsicht S1: die Teile einer aufgeteilten Rechnung in einem Rumpf
    expect(invoiceLinkBody(w, ['alt', 'teil-1', 'teil-2', 'teil-1'])).toEqual({ costItemIds: ['alt', 'teil-1', 'teil-2'], ifUnchanged: w })
  })
})

// Nachgang #893: Aus einer Arbeit zur Meldung heißt der Rückweg „Zurück zur Meldung“.
describe('Rückweg aus der Rechnung', () => {
  const work = { id: 'w1', propertyId: 'p1', unitId: null, equipmentId: null, dutyKey: null, kind: 'repair', doneOn: '2026-11-05', contractor: null,
    byCommunity: false, description: null, note: null, damageId: 'm1', costItemIds: [], dutyEquipmentIds: [] } satisfies WorkEntry
  it('nennt Meldung, Schaden oder Arbeit', () => {
    expect(backToWorkLabel(workInvoiceStart(work, { title: 'Abfluss', kind: 'request' }, false))).toBe('Zurück zur Meldung')
    expect(backToWorkLabel(workInvoiceStart(work, { title: 'Riss', kind: null }, false))).toBe('Zurück zum Schaden')
    expect(backToWorkLabel(workInvoiceStart({ ...work, damageId: null }, null, false))).toBe('Zurück zur Arbeit')
  })
})
