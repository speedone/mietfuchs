// Kleinreparaturklausel im Formular (#982): Rumpf der Klausel und der Zuordnung, Optionen der Auswahl, Vorschau.
import { describe, expect, it } from 'vitest'
import type { Tenancy } from './types'
import {
  smallRepairPaidNote, withPaidDefault,
  EMPTY_SMALL_REPAIR_ASSIGN, EMPTY_SMALL_REPAIR_CLAUSE, showsSmallRepair, smallRepairAssignBody, smallRepairClauseBody, smallRepairClauseFormOf,
  smallRepairClauseText, smallRepairPreview, smallRepairPreviewText, smallRepairTenancyOptions,
} from './smallRepairForm'

// fmtEuro setzt ein geschütztes Leerzeichen vor das Eurozeichen.
const plain = (s: string): string => s.replace(/\u00a0/g, ' ')

const tenancy = (id: string, clause: boolean): Tenancy => ({
  id, unitId: 'u1', tenantName: `Mieter ${id}`, persons: 1, personHistory: [], start: '2024-01-01', end: null,
  prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2024-01', monthlyCents: 50000 }],
  ...(clause ? { smallRepair: { perRepairCents: 10000, yearCents: 15000 } } : {}),
})

describe('Klausel am Mietverhältnis', () => {
  it('ohne Haken null, mit Haken geprüft; Hin- und Rückweg', () => {
    expect(smallRepairClauseBody(EMPTY_SMALL_REPAIR_CLAUSE)).toEqual({ clause: null })
    const form = { ...EMPTY_SMALL_REPAIR_CLAUSE, enabled: true, perRepair: '100', yearAmount: '150,00', yearPercent: '6,5' }
    const body = smallRepairClauseBody(form)
    expect(body).toEqual({ clause: { perRepairCents: 10000, yearCents: 15000, yearPercentTenths: 65, yearBasis: 'cold' } })
    if (!('clause' in body) || body.clause === null) throw new Error('Klausel fehlt')
    expect(smallRepairClauseFormOf(body.clause)).toEqual({ ...form, perRepair: '100,00' })
    expect(plain(smallRepairClauseText(body.clause))).toBe('bis 100,00 € je Reparatur, höchstens 150,00 € bzw. 6,5 % der Nettokaltmiete im Jahr (der kleinere Betrag)')
  })
  it('meldet fehlende oder unlesbare Angaben mit Satz', () => {
    expect(smallRepairClauseBody({ ...EMPTY_SMALL_REPAIR_CLAUSE, enabled: true })).toHaveProperty('problem')
    expect(smallRepairClauseBody({ ...EMPTY_SMALL_REPAIR_CLAUSE, enabled: true, perRepair: '100', yearPercent: 'sechs' })).toHaveProperty('problem')
  })
})

describe('Zuordnung an der Kostenposition', () => {
  const units = [{ id: 'u1', name: 'EG' }]
  it('bietet nur Mieter mit Klausel an, das gespeicherte immer', () => {
    const list = [tenancy('a', true), tenancy('b', false)]
    expect(smallRepairTenancyOptions(units, list, '').map((o) => o.value)).toEqual(['', 'a'])
    const withSaved = smallRepairTenancyOptions(units, list, 'b')
    expect(withSaved.map((o) => o.value)).toEqual(['', 'a', 'b'])
    expect(withSaved[2]?.label).toContain('ohne Klausel')
    expect(showsSmallRepair('Nicht umlagefähig', smallRepairTenancyOptions(units, [tenancy('b', false)], ''), EMPTY_SMALL_REPAIR_ASSIGN)).toBe(false)
    expect(showsSmallRepair('Gartenpflege', smallRepairTenancyOptions(units, list, ''), EMPTY_SMALL_REPAIR_ASSIGN)).toBe(false)
  })
  it('Rumpf: ohne Mieter oder andere Kostenart null, sonst mit Tag', () => {
    expect(smallRepairAssignBody('Nicht umlagefähig', EMPTY_SMALL_REPAIR_ASSIGN)).toEqual({ assignment: null })
    expect(smallRepairAssignBody('Gartenpflege', { tenancyId: 'a', repairedOn: '2026-03-01', paidOn: '', paid: '' })).toEqual({ assignment: null })
    expect(smallRepairAssignBody('Nicht umlagefähig', { tenancyId: 'a', repairedOn: '', paidOn: '', paid: '' })).toHaveProperty('problem')
    expect(smallRepairAssignBody('Nicht umlagefähig', { tenancyId: 'a', repairedOn: '2026-03-01', paidOn: '2026-03-20', paid: '45,50' }))
      .toEqual({ assignment: { tenancyId: 'a', repairedOn: '2026-03-01', paidOn: '2026-03-20', paidCents: 4550 } })
    expect(smallRepairAssignBody('Nicht umlagefähig', { tenancyId: 'a', repairedOn: '2026-03-01', paidOn: '2026-03-20', paid: '' })).toHaveProperty('problem')
    expect(smallRepairAssignBody('Nicht umlagefähig', { tenancyId: 'a', repairedOn: '2026-03-01', paidOn: '2026-03-20', paid: 'viel' })).toHaveProperty('problem')
  })
  it('Vorschau: Rest bis zur Jahresgrenze und Begründung über der Grenze je Reparatur', () => {
    const t = tenancy('a', true)
    const row = {
      tenancyId: 'a', year: 2026, yearLimitCents: 15000, yearRentCents: null, chargedCents: 9000, remainingCents: 6000, paidCents: 0, openCents: 9000,
      tenantName: 'Mieter a', unitName: 'EG', clause: t.smallRepair ?? null, notes: [],
      lines: [{ costItemId: 'x', description: 'Hahn', repairedOn: '2026-02-01', amountCents: 9000, tenantCents: 9000, reason: 'full' as const, paidOn: null, paidCents: null, paidDiffers: false }],
    }
    const p = smallRepairPreview({ tenancyId: 'a', repairedOn: '2026-05-01', paidOn: '', paid: '' }, null, 8000, 'Spülkasten', t, row)
    expect(p?.line.tenantCents).toBe(6000)
    expect(plain(smallRepairPreviewText(p ?? (() => { throw new Error('keine Vorschau') })(), 2026))).toBe(
      'Anteil des Mieters: 60,00 €. Der Mieter trägt nur den Rest bis zur Jahresgrenze; den Rest tragen Sie. Im Jahr 2026 angerechnet: 150,00 € von 150,00 €, es bleiben 0,00 €.',
    )
    const teuer = smallRepairPreview({ tenancyId: 'a', repairedOn: '2026-05-01', paidOn: '', paid: '' }, null, 12000, 'Therme', t, row)
    expect(teuer?.line.reason).toBe('overPerRepair')
    expect(teuer?.line.tenantCents).toBe(0)
  })
})

describe('Gezahlter Betrag (Durchsicht M1)', () => {
  it('belegt den Betrag beim ersten Tag der Zahlung mit dem Anteil vor, eine eigene Eingabe bleibt', () => {
    const form = { tenancyId: 'a', repairedOn: '2026-03-01', paidOn: '', paid: '' }
    expect(withPaidDefault(form, { ...form, paidOn: '2026-03-20' }, 6000).paid).toBe('60,00')
    expect(withPaidDefault(form, { ...form, paidOn: '2026-03-20' }, null).paid).toBe('')
    const own = { ...form, paidOn: '2026-03-20', paid: '30,00' }
    expect(withPaidDefault(own, { ...own, paidOn: '2026-03-21' }, 6000).paid).toBe('30,00')
    // Ohne Tag der Zahlung kein Betrag.
    expect(withPaidDefault(own, { ...own, paidOn: '' }, 6000).paid).toBe('')
  })
  it('nennt eine Abweichung vom Anteil, ruhig ohne Zahlung oder bei gleichem Betrag', () => {
    expect(plain(smallRepairPaidNote('30,00', '2026-03-20', 6000) ?? '')).toBe(
      'Gezahlt 30,00 €, der Anteil des Mieters ist 60,00 €. Die Steuer nimmt den gezahlten Betrag; prüfen Sie, ob eine Teilzahlung gemeint ist oder der Anteil sich durch eine weitere Reparatur verschoben hat.',
    )
    expect(smallRepairPaidNote('60,00', '2026-03-20', 6000)).toBeNull()
    expect(smallRepairPaidNote('30,00', '', 6000)).toBeNull()
    expect(smallRepairPaidNote('30,00', '2026-03-20', null)).toBeNull()
  })
})
