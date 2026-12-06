// Enthaltene Umsatzsteuer an der Kostenposition (#316, Plan S1-4.3): Knöpfe nach dem Register, Teilbeträge, wann das
// Feld erscheint, Gebühren und Vorbelegung.
import { describe, expect, it } from 'vitest'
import type { CostItem, Tenancy, Unit } from './types'
import {
  EMPTY_INPUT_VAT_FORM, hasVatTenancyIn, inputVatFormOf, inputVatOf, INPUT_VAT_CHOICE_OPTIONS, municipalAsk, presetNone,
  nachtragenBody, nachtragenRows, rateButtons, showsInputVat, type InputVatForm,
} from './inputVatForm'

const form = (over: Partial<InputVatForm>): InputVatForm => ({ ...EMPTY_INPUT_VAT_FORM, ...over })

describe('inputVatOf', () => {
  it('leer heißt nicht angegeben, keine heißt 0', () => {
    expect(inputVatOf(form({}), 238000)).toEqual({ inputVatCents: null, inputVatByRate: null })
    expect(inputVatOf(form({ choice: 'none' }), 238000)).toEqual({ inputVatCents: 0, inputVatByRate: null })
  })
  it('Hauswart 2.380,00 mit 19 %', () => {
    expect(inputVatOf(form({ choice: 'rate', rate: 19 }), 238000)).toEqual({ inputVatCents: 38000, inputVatByRate: [{ rate: 19, included: true, netCents: 200000, vatCents: 38000 }] })
  })
  it('Wasser 535,00 mit 7 %', () => {
    expect(inputVatOf(form({ choice: 'rate', rate: 7 }), 53500)).toMatchObject({ inputVatCents: 3500 })
  })
  it('E25: 2.380,00 mit 16 % (Rechnungsdatum 2020-08-15)', () => {
    expect(inputVatOf(form({ choice: 'rate', rate: 16 }), 238000)).toMatchObject({ inputVatCents: 32828 })
  })
  it('Betrag von Hand: Euro, zwischen 0 und dem Betrag', () => {
    expect(inputVatOf(form({ choice: 'amount', amount: '380,00' }), 238000)).toEqual({ inputVatCents: 38000, inputVatByRate: null })
    expect(inputVatOf(form({ choice: 'amount', amount: '3000,00' }), 238000)).toHaveProperty('problem')
    expect(inputVatOf(form({ choice: 'amount', amount: 'x' }), 238000)).toHaveProperty('problem')
  })
  it('Stadtwerke aus Teilbeträgen: Wasser 500,00 netto 7 %, Abwasser 300,00 netto 19 %', () => {
    const r = inputVatOf(form({ choice: 'parts', parts: [{ rate: 7, net: '500,00' }, { rate: 19, net: '300,00' }] }), 89200)
    expect(r).toEqual({ inputVatCents: 9200, inputVatByRate: [{ rate: 7, included: false, netCents: 50000, vatCents: 3500 }, { rate: 19, included: false, netCents: 30000, vatCents: 5700 }] })
  })
  it('Teilbeträge treffen den Betrag nicht', () => {
    const r = inputVatOf(form({ choice: 'parts', parts: [{ rate: 7, net: '500,00' }] }), 89200)
    expect(r).toHaveProperty('problem')
    expect('problem' in r && r.problem).toMatch(/535,00\s€.*892,00\s€/)
  })
  it('Gutschrift trägt die Steuer mit Vorzeichen', () => {
    expect(inputVatOf(form({ choice: 'rate', rate: 19 }), -11900)).toMatchObject({ inputVatCents: -1900 })
  })
  it('Gutschrift aus Teilbeträgen rundet kaufmännisch: netto -0,50 € mit 19 % ergibt -0,10 €', () => {
    expect(inputVatOf(form({ choice: 'parts', parts: [{ rate: 19, net: '-0,50' }] }), -60)).toEqual({ inputVatCents: -10, inputVatByRate: [{ rate: 19, included: false, netCents: -50, vatCents: -10 }] })
  })
})

// I8 (Durchsicht S1-4): Die Teile einer aufgeteilten Rechnung tragen ihren Anteil der Steuer (`splitInputVatParts`), der
// nicht immer aus dem Betrag des Teils neu entsteht. Unverändert gespeichert bleibt die Steuer, wie sie steht.
describe('gespeicherte Steuer der Teile bleibt beim Speichern', () => {
  // Werte aus splitInputVatParts (server/src/serviceSplit.ts): 1.000,01 € mit 19 % (159,67 €) auf 500,00 und 500,01 €;
  // 10,00 € aus Teilbeträgen (8,40 € netto, 1,60 € Steuer) auf 3,33 und 6,67 €.
  const parts: Pick<CostItem, 'amountCents' | 'inputVatCents' | 'inputVatByRate'>[] = [
    { amountCents: 50000, inputVatCents: 7983, inputVatByRate: [{ rate: 19, included: true, netCents: 42017, vatCents: 7983 }] },
    { amountCents: 50001, inputVatCents: 7984, inputVatByRate: [{ rate: 19, included: true, netCents: 42017, vatCents: 7984 }] },
    { amountCents: 333, inputVatCents: 53, inputVatByRate: [{ rate: 19, included: false, netCents: 280, vatCents: 53 }] },
    { amountCents: 667, inputVatCents: 107, inputVatByRate: [{ rate: 19, included: false, netCents: 560, vatCents: 107 }] },
  ]
  it.each(parts)('Teil über $amountCents ct behält $inputVatCents ct', (item) => {
    expect(inputVatOf(inputVatFormOf(item), item.amountCents)).toEqual({ inputVatCents: item.inputVatCents, inputVatByRate: item.inputVatByRate })
  })
  it('geänderter Betrag oder geänderte Auswahl rechnen neu', () => {
    const item = parts[1]
    if (item === undefined) return expect.fail('Teil fehlt')
    expect(inputVatOf(inputVatFormOf(item), 50002)).toMatchObject({ inputVatCents: 7984 })
    expect(inputVatOf(inputVatFormOf(item), 60000)).toMatchObject({ inputVatCents: 9580 })
    expect(inputVatOf({ ...inputVatFormOf(item), rate: 7 }, item.amountCents)).toMatchObject({ inputVatCents: 3271 })
    expect(inputVatOf({ ...inputVatFormOf(item), choice: 'none' }, item.amountCents)).toEqual({ inputVatCents: 0, inputVatByRate: null })
  })
})

describe('Knöpfe und Vorbelegung', () => {
  it('E25: Knöpfe heißen nach dem Register, am Rechnungsdatum, sonst am Ende der Leistung', () => {
    expect(rateButtons('Hauswart', { invoiceDate: '2020-08-15', serviceTo: null, periodTo: '2020-12-31' }).map((b) => b.label)).toEqual(['16 % herausrechnen', '5 % herausrechnen'])
    expect(rateButtons('Hauswart', { invoiceDate: '', serviceTo: '2026-06-30', periodTo: '2026-12-31' }).map((b) => b.rate)).toEqual([19, 7])
  })
  it('bei Wasser/Abwasser steht 7 % zuerst, vorausgewählt ist nichts', () => {
    expect(rateButtons('Wasser/Abwasser', { invoiceDate: '2026-03-01', serviceTo: null, periodTo: '2026-12-31' }).map((b) => b.rate)).toEqual([7, 19])
    expect(inputVatFormOf({}).choice).toBe('')
  })
  it('Müll fragt nach dem Bescheid, Grundsteuer nicht', () => {
    expect(municipalAsk('Müllabfuhr')).toBe(true)
    expect(municipalAsk('Straßenreinigung')).toBe(true)
    expect(municipalAsk('Wasser/Abwasser')).toBe(true)
    expect(municipalAsk('Niederschlagswasser')).toBe(true)
    expect(municipalAsk('Grundsteuer')).toBe(false)
  })
  it('Grundsteuer, Versicherung und Gemeinschaftsabrechnung: „keine“ vorbelegt, Gebühren nur laut Gemeinschaftsabrechnung', () => {
    expect(presetNone({ category: 'Grundsteuer', key: 'area' })).toBe(true)
    expect(presetNone({ category: 'Sach- und Haftpflichtversicherung', key: 'area' })).toBe(true)
    expect(presetNone({ category: 'Hausreinigung', key: 'external' })).toBe(true)
    expect(presetNone({ category: 'Müllabfuhr', key: 'external' })).toBe(true)
    expect(presetNone({ category: 'Müllabfuhr', key: 'area' })).toBe(false)
    expect(presetNone({ category: 'Hauswart', key: 'area' })).toBe(false)
  })
  it('jede gespeicherte Angabe steht in den Optionen und wird wieder dieselbe', () => {
    const stored: Pick<CostItem, 'inputVatCents' | 'inputVatByRate' | 'invoiceDate'>[] = [
      { inputVatCents: 0 },
      { inputVatCents: 38000, inputVatByRate: [{ rate: 19, included: true, netCents: 200000, vatCents: 38000 }], invoiceDate: '2026-03-01' },
      { inputVatCents: 9200, inputVatByRate: [{ rate: 7, included: false, netCents: 50000, vatCents: 3500 }, { rate: 19, included: false, netCents: 30000, vatCents: 5700 }] },
      { inputVatCents: 1234 },
    ]
    const amounts = [10000, 238000, 89200, 10000]
    stored.forEach((s, i) => {
      const f = inputVatFormOf(s)
      expect(INPUT_VAT_CHOICE_OPTIONS.map((o) => o.value)).toContain(f.choice)
      expect(inputVatOf(f, amounts[i] ?? 0)).toEqual({ inputVatCents: s.inputVatCents ?? null, inputVatByRate: s.inputVatByRate ?? null })
    })
  })
})

describe('wann das Feld erscheint', () => {
  const units: Unit[] = [{ id: 'u1', propertyId: 'p', name: 'Laden', areaM2: 80, participates: true, kind: 'gewerbe' }, { id: 'u2', propertyId: 'q', name: 'EG', areaM2: 60, participates: true }]
  const base = { persons: 1, personHistory: [], prepayments: [], prepaymentOverrides: {}, baseRents: [], end: null }
  const shop: Tenancy = { ...base, id: 't1', unitId: 'u1', tenantName: 'Bäckerei', start: '2025-01-01', vat: [{ from: '2026-07', treatment: 'opted', onTop: 'yes', amountsBasis: 'net', optedAreaM2: null, endReason: null, consentOn: null }] }
  const flat: Tenancy = { ...base, id: 't2', unitId: 'u2', tenantName: 'Wohnung', start: '2025-01-01' }
  it('nur im Objekt mit einem Mietverhältnis mit Umsatzsteuer im Zeitraum der Position', () => {
    const inP = hasVatTenancyIn([shop, flat], units, 'p')
    expect(inP('2026-01-01', '2026-12-31')).toBe(true)
    expect(inP('2026-01-01', '2026-06-30')).toBe(false)
    expect(hasVatTenancyIn([shop, flat], units, 'q')('2026-01-01', '2026-12-31')).toBe(false)
    // Ein Stellplatz mit Umsatzsteuer (`parking`) zählt wie eine Option: `vatTreatmentAt` rechnet ihn steuerpflichtig.
    const parking: Tenancy = { ...flat, vat: [{ from: '2026-04', treatment: 'parking', onTop: 'yes', amountsBasis: 'gross', optedAreaM2: null, endReason: null, consentOn: null }] }
    expect(hasVatTenancyIn([parking], units, 'q')('2026-05-01', '2026-05-31')).toBe(true)
    expect(hasVatTenancyIn([parking], units, 'q')('2026-01-01', '2026-03-31')).toBe(false)
    expect(showsInputVat(inP, { serviceFrom: '2026-01-01', serviceTo: '2026-03-31' }, { from: '2026-01-01', to: '2026-12-31' })).toBe(false)
    expect(showsInputVat(inP, {}, { from: '2026-01-01', to: '2026-12-31' })).toBe(true)
    // Eine gespeicherte Angabe bleibt sichtbar.
    expect(showsInputVat(() => false, { inputVatCents: 0 }, { from: '2026-01-01', to: '2026-12-31' })).toBe(true)
  })
})

describe('Sammelerfassung (Stelle 68)', () => {
  const at = (category: string, over: Partial<CostItem> = {}): CostItem => ({ id: category, propertyId: 'p', period: '2026' as CostItem['period'], category, description: category, amountCents: 100000, key: 'area', ...over })
  const items = [
    at('Grundsteuer'), at('Sach- und Haftpflichtversicherung'), at('Hauswart', { amountCents: 238000 }), at('Müllabfuhr'), at('Wasser/Abwasser'),
    at('Gartenpflege', { inputVatCents: 1900, invoiceDate: '2026-05-01' }), at('Hausreinigung', { id: 'alt', period: '2025' as CostItem['period'] }),
  ]
  const period = { key: '2026', from: '2026-01-01', to: '2026-12-31' }
  it('alle Positionen des Zeitraums, die einen Mieter mit Umsatzsteuer treffen; Grundsteuer und Versicherung vorbelegt „keine“', () => {
    const rows = nachtragenRows(items, () => true, period)
    expect(rows.map((r) => r.id)).toEqual(['Grundsteuer', 'Sach- und Haftpflichtversicherung', 'Hauswart', 'Müllabfuhr', 'Wasser/Abwasser', 'Gartenpflege'])
    expect(rows.map((r) => r.form.choice)).toEqual(['none', 'none', '', '', '', 'amount'])
    // Ohne Mietverhältnis mit Umsatzsteuer nur, was schon eine Angabe trägt.
    expect(nachtragenRows(items, () => false, period).map((r) => r.id)).toEqual(['Gartenpflege'])
  })
  it('Speichern schickt nur Geändertes, in einem Rumpf', () => {
    const rows = nachtragenRows(items, () => true, period)
    const edited = rows.map((r) => (r.id === 'Hauswart' ? { ...r, form: { ...r.form, choice: 'rate' as const, rate: 19 } } : r))
    expect(nachtragenBody(edited)).toEqual({ body: { items: [
      { id: 'Grundsteuer', inputVatCents: 0, inputVatByRate: null, invoiceDate: null },
      { id: 'Sach- und Haftpflichtversicherung', inputVatCents: 0, inputVatByRate: null, invoiceDate: null },
      { id: 'Hauswart', inputVatCents: 38000, inputVatByRate: [{ rate: 19, included: true, netCents: 200000, vatCents: 38000 }], invoiceDate: null },
    ] } })
    const bad = rows.map((r) => (r.id === 'Hauswart' ? { ...r, form: { ...r.form, choice: 'amount' as const, amount: '9.999,00' } } : r))
    expect(nachtragenBody(bad)).toMatchObject({ problems: [{ id: 'Hauswart' }] })
  })
})
