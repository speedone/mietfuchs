import { describe, expect, it } from 'vitest'
import type { Tenancy, TenancyVatStep } from './types'
import { fmtEuro } from './api'
import { convertPreview, convertSteps, staffelConvertCheck, STAFFEL_CONVERT_NOTE } from './vatConvert'

const at19 = () => 19
const step = (from: string, patch: Partial<TenancyVatStep> = {}): TenancyVatStep =>
  ({ from, treatment: 'opted', onTop: 'yes', amountsBasis: 'gross', optedAreaM2: null, endReason: null, consentOn: null, ...patch })
const shop = (vat: TenancyVatStep[]): Pick<Tenancy, 'id' | 'tenantName' | 'end' | 'baseRents' | 'prepayments' | 'vat'> => ({
  id: 't1', tenantName: 'Bäckerei Korn', end: null, baseRents: [{ from: '2026-01', monthlyCents: 238000 }], prepayments: [{ from: '2026-01', monthlyCents: 35700 }], vat,
})

describe('convertSteps (Spezifikation 15.11)', () => {
  it('238,00 brutto wird 200,00 + 38,00', () => {
    expect(convertSteps([{ from: '2026-01', monthlyCents: 23800 * 10 }], '2026-01', at19)).toEqual([{ from: '2026-01', grossCents: 238000, netCents: 200000, vatCents: 38000, offCents: 0 }])
  })
  it('100,00 brutto wird 84,03 + 15,97, 0,05 geht auf', () => {
    expect(convertSteps([{ from: '2026-01', monthlyCents: 10000 }], '2026-01', at19)[0]).toMatchObject({ netCents: 8403, vatCents: 1597, offCents: 0 })
    expect(convertSteps([{ from: '2026-01', monthlyCents: 5 }], '2026-01', at19)[0]).toMatchObject({ netCents: 4, vatCents: 1, offCents: 0 })
  })
  it('Rundung meldet Abweichung an einem gesuchten Fall', () => {
    const off = Array.from({ length: 5000 }, (_, i) => i + 1).map((cents) => convertSteps([{ from: '2026-01', monthlyCents: cents }], '2026-01', at19)[0])
      .find((r) => r !== undefined && r.offCents !== 0)
    expect(off).toBeDefined()
    if (off) expect(off.netCents + off.vatCents - off.grossCents).toBe(off.offCents)
  })
  it('eine Stufe vor dem Monat gilt ab dem Monat netto, spätere Stufen bis zum Ende der Option ebenso', () => {
    const rows = convertSteps([{ from: '2025-01', monthlyCents: 119000 }, { from: '2026-10', monthlyCents: 238000 }, { from: '2027-03', monthlyCents: 357000 }], '2026-07', at19, '2027-01')
    expect(rows.map((r) => [r.from, r.netCents])).toEqual([['2026-07', 100000], ['2026-10', 200000]])
  })
})

describe('convertPreview und Hinweis vat.staffel-convert', () => {
  it('nennt je Staffel brutto, netto und Steuer', () => {
    const p = convertPreview(shop([step('2026-01')]))
    expect(p?.from).toBe('2026-01')
    expect(p?.rows.map((r) => [r.label, r.grossCents, r.netCents, r.vatCents])).toEqual([['Kaltmiete', 238000, 200000, 38000], ['Vorauszahlung', 35700, 30000, 5700]])
    expect(p?.offCents).toBe(0)
  })
  it('nichts umzustellen: netto erfasst oder ohne Zuschlag', () => {
    expect(convertPreview(shop([step('2026-01', { amountsBasis: 'net' })]))).toBeNull()
    expect(convertPreview(shop([step('2026-01', { onTop: 'no' })]))).toBeNull()
  })
  it('Cockpit: Hinweis, solange zuzüglich gesetzt und nicht umgestellt ist', () => {
    const check = staffelConvertCheck([shop([step('2026-01')])])
    expect(check?.hint).toBe(true)
    expect(check?.tenancyIds).toEqual(['t1'])
    expect(check?.detail).toContain('„Bäckerei Korn“')
    expect(check?.detail).toContain(STAFFEL_CONVERT_NOTE)
    expect(staffelConvertCheck([shop([step('2026-01', { amountsBasis: 'net' })])])).toBeNull()
    expect(staffelConvertCheck([{ ...shop([step('2026-01')]), end: '2025-12-31' }], '2026-03-01')).toBeNull()
  })
  it('Abweichung der Rundung wird beziffert', () => {
    const gross = Array.from({ length: 5000 }, (_, i) => i + 1).find((c) => convertSteps([{ from: '2026-01', monthlyCents: c }], '2026-01', at19)[0]?.offCents !== 0)
    if (gross === undefined) throw new Error('kein Fall mit Abweichung')
    const p = convertPreview({ ...shop([step('2026-01')]), baseRents: [{ from: '2026-01', monthlyCents: gross }], prepayments: [] })
    if (p === null) throw new Error('Vorschau fehlt')
    expect(p.offCents).not.toBe(0)
    expect(p.offText).toContain(fmtEuro(Math.abs(p.offCents)))
    expect(p.offText).toContain('Kaltmiete ab Januar 2026')
    expect(convertPreview(shop([step('2026-01')]))?.offText).toBeNull()
  })
})
