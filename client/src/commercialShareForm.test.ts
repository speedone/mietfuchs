// Vorwegabzug für Gewerbe (#1015) im Kostenformular: Sichtbarkeit, Auswahl, Lesen, Prüfung und Vorschau.
import { describe, expect, it } from 'vitest'
import { COMMERCIAL_MODE_OPTIONS, commercialClosedNotice, commercialFormOf, commercialValueHint, commercialModeOf, commercialShareProblems, commercialSharePreview, readCommercialShare, showsCommercialShare } from './commercialShareForm'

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

  // Integrationsdurchsicht vor 0.26.0: Am Teil einer geteilten Rechnung rechnet die Vorschau wie die Abrechnung mit dem
  // Tagesanteil (`commercialDeductionCents`) und nennt den Betrag dieses Teils und den der ganzen Rechnung.
  it('Vorschau am Teil einer geteilten Rechnung: Tagesanteil dieses Teils und Betrag der ganzen Rechnung', () => {
    const item = { category: 'Straßenreinigung', serviceFrom: '2025-07-01', serviceTo: '2026-06-30', sourceId: 'q1' }
    const first = { item, period: { from: '2025-01-01', to: '2025-12-31' } }
    const form = { amount: '604,93', commercialMode: 'amount' as const, commercialValue: '300' }
    const text = commercialSharePreview(form, first) ?? ''
    expect(text).toMatch(/^151,23\s€ dieses Teils, 300,00\s€ der ganzen Rechnung vorweg auf die Gewerbeeinheiten/)
    expect(text).toMatch(/453,70\s€ dieses Teils verteilt der Schlüssel/)
    const second = { item, period: { from: '2026-01-01', to: '2026-12-31' } }
    expect(commercialSharePreview({ ...form, amount: '595,07' }, second)).toMatch(/^148,77\s€ dieses Teils, 300,00\s€ der ganzen Rechnung/)
    expect(commercialValueHint(form, first)).toMatch(/^151,23\s€ dieses Teils/)
    // Ein Prozentsatz gilt je Teil; ohne Quelle bleibt es bei der Vorschau der ganzen Rechnung.
    expect(commercialSharePreview({ amount: '604,93', commercialMode: 'percent', commercialValue: '30' }, first)).toMatch(/^181,48\s€ vorweg/)
    expect(commercialSharePreview({ amount: '1.200,00', commercialMode: 'amount', commercialValue: '300' }, { item: { ...item, sourceId: undefined }, period: first.period })).toMatch(/^300,00\s€ vorweg/)
  })

  // Am Teil einer geteilten Rechnung prüft das Formular gegen den Betrag der ganzen Rechnung (Teil plus die übrigen Teile
  // derselben Quelle), wie der Server; vorher wurde ein Betrag über dem Teil, aber unter der Rechnung abgelehnt.
  it('Prüfung am Teil einer geteilten Rechnung: gegen den Betrag der ganzen Rechnung', () => {
    const part = { ...base, category: 'Straßenreinigung', amount: '604,93', commercialMode: 'amount' as const }
    const source = { othersCents: 59507 }
    expect(commercialShareProblems({ ...part, commercialValue: '700,00' }, source)).toEqual([])
    expect(commercialShareProblems({ ...part, commercialValue: '1.200,00' }, source)).toEqual([])
    expect(commercialShareProblems({ ...part, commercialValue: '1.200,01' }, source)[0]?.text).toMatch(/höher als der Betrag der ganzen Rechnung/)
    expect(commercialShareProblems({ ...part, commercialValue: '700,00' })[0]?.text).toMatch(/höher als der Rechnungsbetrag/)
  })

  // Durchsicht von fix/vorwegabzug-teile, S2: Nach dem Löschen eines Teils ist die Summe der Teile kleiner als ein
  // gespeicherter fester Betrag. Wie der Server prüft das Formular die Grenze nur, wenn sich die Angabe ändert.
  it('Prüfung am Teil: ein unveränderter Vorwegabzug wird nicht gegen die Summe der Teile geprüft', () => {
    const part = { ...base, category: 'Straßenreinigung', amount: '604,93', commercialMode: 'amount' as const, commercialValue: '700,00' }
    const stored = { mode: 'amount' as const, amountCents: 70000 }
    expect(commercialShareProblems(part, { othersCents: 0, stored })).toEqual([])
    expect(commercialShareProblems({ ...part, commercialValue: '690,00' }, { othersCents: 0, stored })[0]?.text).toMatch(/höher als der Betrag der ganzen Rechnung/)
  })

  // S1: Liegt ein anderer Teil in einer abgeschlossenen Abrechnung, sagt das Formular vorher, was der Server ablehnt.
  it('Hinweis am Teil: ein anderer Teil liegt in einer abgeschlossenen Abrechnung', () => {
    const form = { amount: '595,07', commercialMode: 'amount' as const, commercialValue: '300,00' }
    expect(commercialClosedNotice(form, null, ['2025'])).toMatch(/Die Abrechnung 2025 ist abgeschlossen/)
    expect(commercialClosedNotice(form, { mode: 'amount', amountCents: 30000 }, ['2025'])).toBeNull()
    expect(commercialClosedNotice({ ...form, commercialMode: '', commercialValue: '' }, { mode: 'amount', amountCents: 30000 }, ['2025'])).toMatch(/2025/)
    expect(commercialClosedNotice(form, null, [])).toBeNull()
  })

  // K1: Fiele einem Teil nach Tagen mehr zu, als er kostet, nennt die Vorschau die Kappung wie `commercial-share.capped`.
  it('Vorschau am Teil: Kappung auf den Betrag des Teils', () => {
    const item = { category: 'Straßenreinigung', serviceFrom: '2025-07-01', serviceTo: '2026-06-30', sourceId: 'q1' }
    const first = { item, period: { from: '2025-01-01', to: '2025-12-31' } }
    const text = commercialSharePreview({ amount: '100,00', commercialMode: 'amount', commercialValue: '1.000,00' }, first) ?? ''
    expect(text).toMatch(/^100,00\s€ dieses Teils/)
    expect(text).toMatch(/nach Tagen 504,11\s€, begrenzt auf den Betrag des Teils/)
  })
})
