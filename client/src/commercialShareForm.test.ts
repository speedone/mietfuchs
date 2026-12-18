// Vorwegabzug für Gewerbe (#1015) im Kostenformular: Sichtbarkeit, Auswahl, Lesen, Prüfung und Vorschau.
import { describe, expect, it } from 'vitest'
import { COMMERCIAL_MODE_OPTIONS, commercialFormOf, commercialValueHint, commercialModeOf, commercialShareProblems, commercialSharePreview, readCommercialShare, showsCommercialShare } from './commercialShareForm'

const shop = { kind: 'gewerbe' as const }
const flat = { kind: 'wohnung' as const }
const base = { category: 'Müllbeseitigung', key: 'area' as const, operatingPower: '', description: 'Müll', amount: '1.000,00' }

describe('Vorwegabzug für Gewerbe im Kostenformular', () => {
  it('steht nur mit Gewerbeeinheit oder gespeicherter Angabe und nur bei erlaubten Positionen', () => {
    expect(showsCommercialShare({ ...base, commercialMode: '', commercialValue: '' }, [shop, flat])).toBe(true)
    expect(showsCommercialShare({ ...base, commercialMode: '', commercialValue: '' }, [flat])).toBe(false)
    expect(showsCommercialShare({ ...base, commercialMode: 'percent', commercialValue: '30' }, [flat])).toBe(true)
    expect(showsCommercialShare({ ...base, commercialMode: '', commercialValue: '' }, [{ kind: 'wohnung', kindChanges: [{ from: '2025-07-01', kind: 'gewerbe' }] }])).toBe(true)
    expect(showsCommercialShare({ ...base, category: 'Heizung und Warmwasser', commercialMode: '', commercialValue: '' }, [shop])).toBe(false)
    expect(showsCommercialShare({ ...base, key: 'meter', commercialMode: '', commercialValue: '' }, [shop])).toBe(false)
    expect(showsCommercialShare({ ...base, category: 'Nicht umlagefähig', commercialMode: '', commercialValue: '' }, [shop])).toBe(false)
  })

  it('jeder gespeicherte Wert steht in der Auswahl', () => {
    for (const share of [undefined, { mode: 'percent' as const, basisPoints: 1250 }, { mode: 'amount' as const, amountCents: 25000 }]) {
      const f = commercialFormOf(share)
      expect(COMMERCIAL_MODE_OPTIONS.map((o) => o.value)).toContain(f.commercialMode)
      expect(commercialModeOf(f.commercialMode)).toBe(f.commercialMode)
    }
    expect(commercialModeOf('meter')).toBe('')
  })

  it('liest Prozent und Betrag und kommt beim Lesen auf die gespeicherte Angabe zurück', () => {
    expect(commercialFormOf({ mode: 'percent', basisPoints: 1250 })).toEqual({ commercialMode: 'percent', commercialValue: '12,5' })
    expect(readCommercialShare({ commercialMode: 'percent', commercialValue: '12,5' })).toEqual({ mode: 'percent', basisPoints: 1250 })
    expect(readCommercialShare(commercialFormOf({ mode: 'amount', amountCents: 25000 }))).toEqual({ mode: 'amount', amountCents: 25000 })
    expect(readCommercialShare({ commercialMode: '', commercialValue: '30' })).toBeNull()
    expect(readCommercialShare({ commercialMode: 'percent', commercialValue: 'viel' })).toHaveProperty('unreadable')
  })

  it('meldet am Feld, was der Server ablehnen würde', () => {
    expect(commercialShareProblems({ ...base, commercialMode: 'percent', commercialValue: '30' })).toEqual([])
    expect(commercialShareProblems({ ...base, commercialMode: 'percent', commercialValue: '120' })[0]?.text).toMatch(/höchstens bei 100/)
    expect(commercialShareProblems({ ...base, commercialMode: 'amount', commercialValue: '' })[0]?.field).toBe('commercialShare')
    expect(commercialShareProblems({ ...base, commercialMode: 'amount', commercialValue: '1.200,00' })[0]?.text).toMatch(/höher als der Rechnungsbetrag/)
    // Bei einer Gutschrift wird ein positiver Betrag als ihr Betrag gelesen.
    expect(commercialShareProblems({ ...base, amount: '-100,00', commercialMode: 'amount', commercialValue: '40,00' })).toEqual([])
  })

  it('Hinweis am Betrag: brutto wie die Rechnung (Durchsicht S3)', () => {
    const gross = 'brutto wie die Rechnung, also einschließlich Umsatzsteuer, wenn die Rechnung sie enthält'
    expect(commercialValueHint({ amount: '1.000,00', commercialMode: 'amount', commercialValue: '250' })).toContain(gross)
    expect(commercialValueHint({ amount: '', commercialMode: 'amount', commercialValue: '' })).toContain(gross)
    expect(commercialValueHint({ amount: '1.000,00', commercialMode: 'amount', commercialValue: '250' })).toMatch(/^250,00\s€ vorweg/)
    expect(commercialValueHint({ amount: '1.000,00', commercialMode: 'percent', commercialValue: '30' })).not.toContain('brutto')
  })

  it('Vorschau: Abzug und Rest in Euro', () => {
    expect(commercialSharePreview({ amount: '1.000,00', commercialMode: 'percent', commercialValue: '30' })).toMatch(/^300,00\s€ vorweg.*700,00\s€ verteilt/)
    expect(commercialSharePreview({ amount: '1.000,00', commercialMode: 'amount', commercialValue: '250' })).toMatch(/^250,00\s€ vorweg.*750,00\s€/)
    expect(commercialSharePreview({ amount: '', commercialMode: 'percent', commercialValue: '30' })).toBeNull()
    expect(commercialSharePreview({ amount: '1.000,00', commercialMode: '', commercialValue: '' })).toBeNull()
  })
})
