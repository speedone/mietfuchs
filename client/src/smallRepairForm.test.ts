// Kleinreparaturklausel im Formular (#982): Rumpf der Klausel und der Zuordnung, Optionen der Auswahl, Vorschau.
import { describe, expect, it } from 'vitest'
import type { Tenancy } from './types'
import {
  smallRepairBasisOptions, SMALL_REPAIR_INCLUSIVE_HINT, smallRepairFormContext, smallRepairFormNotes, smallRepairOverview,
  smallRepairDoubleNote, smallRepairPaidNote, SMALL_REPAIR_PAID_HINT,
  EMPTY_SMALL_REPAIR_ASSIGN, EMPTY_SMALL_REPAIR_CLAUSE, showsSmallRepair, smallRepairAssignBody, smallRepairClauseBody, smallRepairClauseFormOf,
  smallRepairClauseText, smallRepairPreview, smallRepairPreviewText, smallRepairTenancyOptions, savedNotes, smallRepairPlaceNotes,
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
    expect(smallRepairAssignBody('Gartenpflege', { tenancyId: 'a', repairedOn: '2026-03-01' })).toEqual({ assignment: null })
    expect(smallRepairAssignBody('Nicht umlagefähig', { tenancyId: 'a', repairedOn: '' })).toHaveProperty('problem')
    // #1035: ohne Zahlung, die steht im Mietkonto.
    expect(smallRepairAssignBody('Nicht umlagefähig', { tenancyId: 'a', repairedOn: '2026-03-01' })).toEqual({ assignment: { tenancyId: 'a', repairedOn: '2026-03-01' } })
  })
  it('Vorschau: Rest bis zur Jahresgrenze und Begründung über der Grenze je Reparatur', () => {
    const t = tenancy('a', true)
    const row = {
      tenancyId: 'a', year: 2026, yearLimitCents: 15000, yearRentCents: null, chargedCents: 9000, remainingCents: 6000, paidCents: 0, openCents: 9000,
      tenantName: 'Mieter a', unitName: 'EG', clause: t.smallRepair ?? null, notes: [], doubleCount: [], commercial: false,
      lines: [{ costItemId: 'x', description: 'Hahn', repairedOn: '2026-02-01', amountCents: 9000, tenantCents: 9000, reason: 'full' as const, paidOn: null, paidCents: null, paidDiffers: false }],
    }
    const p = smallRepairPreview({ tenancyId: 'a', repairedOn: '2026-05-01' }, null, 8000, 'Spülkasten', t, row)
    expect(p?.line.tenantCents).toBe(6000)
    expect(plain(smallRepairPreviewText(p ?? (() => { throw new Error('keine Vorschau') })(), 2026))).toBe(
      'Anteil des Mieters: 60,00 €. Der Mieter trägt nur den Rest bis zur Jahresgrenze; den Rest tragen Sie. Im Jahr 2026 angerechnet: 150,00 € von 150,00 €, es bleiben 0,00 €.',
    )
    const teuer = smallRepairPreview({ tenancyId: 'a', repairedOn: '2026-05-01' }, null, 12000, 'Therme', t, row)
    expect(teuer?.line.reason).toBe('overPerRepair')
    expect(teuer?.line.tenantCents).toBe(0)
  })
})

describe('Gezahlter Betrag (Durchsicht M1)', () => {
  it('nennt eine Abweichung vom Anteil, ruhig ohne Zahlung oder bei gleichem Betrag', () => {
    expect(plain(smallRepairPaidNote(3000, 6000) ?? '')).toBe(
      'Gezahlt 30,00 €, der Anteil des Mieters ist 60,00 €. Die Steuer nimmt den gezahlten Betrag; prüfen Sie, ob eine Teilzahlung gemeint ist oder der Anteil sich durch eine weitere Reparatur verschoben hat.',
    )
    expect(smallRepairPaidNote(6000, 6000)).toBeNull()
    expect(smallRepairPaidNote(null, 6000)).toBeNull()
    expect(smallRepairPaidNote(3000, null)).toBeNull()
  })
})

describe('Doppelzählung (Durchsicht M2)', () => {
  it('nennt den Verdacht nur an der betroffenen Position; der Hinweis am Feld nennt den Kontoabgleich', () => {
    const row = { doubleCount: [{ costItemId: 'x', paymentId: 'p', date: '2026-03-25', amountCents: 5000 }] }
    expect(smallRepairDoubleNote(row, 'x')).toMatch(/25\.03\.2026.*doppelt/)
    expect(smallRepairDoubleNote(row, 'y')).toBeNull()
    expect(smallRepairDoubleNote(undefined, 'x')).toBeNull()
    expect(smallRepairDoubleNote(row, null)).toBeNull()
    expect(SMALL_REPAIR_PAID_HINT).toMatch(/im Mietkonto als Zahlung der Art „Forderung“.*Kontoauszug.*nicht als Miete/)
  })
})

describe('Inklusivmiete (Durchsicht S3)', () => {
  it('nennt die Bezugsgröße „Inklusivmiete“ und sagt, dass sie höher ist', () => {
    expect(smallRepairBasisOptions(false).map((o) => o.label)).toEqual(['Nettokaltmiete', 'Miete samt Vorauszahlungen'])
    expect(smallRepairBasisOptions(true).map((o) => o.label)).toEqual(['Inklusivmiete', 'Miete samt Vorauszahlungen'])
    expect(SMALL_REPAIR_INCLUSIVE_HINT).toMatch(/höher/)
    expect(plain(smallRepairClauseText({ perRepairCents: 10000, yearPercentTenths: 60, yearBasis: 'cold' }, true))).toContain('6 % der Inklusivmiete')
  })
})

describe('Gewerbe und Umsatzsteuer im Formular (Durchsicht S1, S2)', () => {
  const units = [{ id: 'u1', name: 'Laden', kind: 'gewerbe' as const }, { id: 'u2', name: 'EG', kind: 'wohnung' as const }]
  it('Gewerbeeinheit: nur der Hinweis zu Wohnraum, keine Warnung „unwirksam“', () => {
    const ctx = smallRepairFormContext({ unitId: 'u1', start: '2025-01-01', end: '' }, undefined, units)
    expect(ctx).toEqual({ commercial: true, opted: false })
    const notes = smallRepairFormNotes({ ...EMPTY_SMALL_REPAIR_CLAUSE, enabled: true, perRepair: '150' }, ctx)
    expect(notes).toHaveLength(1)
    expect(notes[0]).toMatch(/Wohnraum/)
    expect(smallRepairFormContext({ unitId: 'u2', start: '2025-01-01', end: '' }, undefined, units)).toEqual({ commercial: false, opted: false })
  })
  it('Option zur Umsatzsteuer am gespeicherten Mietverhältnis: Hinweis auf das steuerpflichtige Entgelt', () => {
    const saved = { ...tenancy('a', true), vat: [{ from: '2025-01', treatment: 'opted' as const, onTop: 'yes' as const, optedAreaM2: null, endReason: null, consentOn: null }] }
    const ctx = smallRepairFormContext({ unitId: 'u2', start: '2025-01-01', end: '' }, saved, units)
    expect(ctx).toEqual({ commercial: true, opted: true })
    expect(smallRepairFormNotes({ ...EMPTY_SMALL_REPAIR_CLAUSE, enabled: true, perRepair: '100', yearAmount: '300' }, ctx).join(' ')).toMatch(/steuerpflichtigen Entgelts/)
  })
})

describe('Übersicht je Jahr (Durchsicht S6)', () => {
  const row = {
    tenancyId: 'a', year: 2026, yearLimitCents: 15000, yearRentCents: null, chargedCents: 15000, remainingCents: 0, paidCents: 5000, openCents: 10000,
    tenantName: 'Mieter a', unitName: 'EG', clause: { perRepairCents: 10000, yearCents: 15000 }, notes: [], commercial: false,
    doubleCount: [{ costItemId: 'y', paymentId: 'p', date: '2026-05-10', amountCents: 5000 }],
    lines: [
      { costItemId: 'x', description: 'Hahn', repairedOn: '2026-02-01', amountCents: 9000, tenantCents: 9000, reason: 'full' as const, paidOn: null, paidCents: null, paidDiffers: false },
      { costItemId: 'y', description: 'Griff', repairedOn: '2026-05-01', amountCents: 8000, tenantCents: 6000, reason: 'yearCapPartial' as const, paidOn: '2026-05-10', paidCents: 5000, paidDiffers: true },
    ],
  }
  it('Summen und je Reparatur Anteil, Grund, Zahlung und Hinweise', () => {
    const v = smallRepairOverview(row)
    expect(plain(v.summary)).toBe('Angerechnet 150,00 €, bezahlt 50,00 €, offen 100,00 €. Bis zur Jahresgrenze von 150,00 € bleiben 0,00 €.')
    expect(v.lines).toHaveLength(2)
    expect(plain(v.lines[1]?.share ?? '')).toBe('60,00 € von 80,00 €')
    expect(v.lines[1]?.reason).toMatch(/Rest bis zur Jahresgrenze/)
    expect(plain(v.lines[1]?.paid ?? '')).toBe('50,00 € am 10.05.2026')
    expect(plain(v.lines[1]?.notes.join(' ') ?? '')).toMatch(/Gezahlt 50,00 €, der Anteil des Mieters ist 60,00 €/)
    expect(v.lines[1]?.notes.join(' ')).toMatch(/doppelt/)
    expect(v.lines[0]?.paid).toBe('offen')
  })
  it('ohne Jahresgrenze ohne Satz zur Grenze', () => {
    expect(plain(smallRepairOverview({ ...row, yearLimitCents: null, remainingCents: null }).summary)).toBe('Angerechnet 150,00 €, bezahlt 50,00 €, offen 100,00 €.')
  })
})

// Gegenprüfung, Muss zu S2: Vorschau und Vorbelegung des gezahlten Betrags rechnen wie der Server, netto nur für ein am
// Tag der Reparatur optiertes Mietverhältnis.
describe('Netto oder brutto in der Vorschau (Gegenprüfung S2)', () => {
  const form = { tenancyId: 'a', repairedOn: '2026-03-10' }
  const clause = { perRepairCents: 10000, yearCents: 30000 }
  const step = { from: '2026-01', treatment: 'opted' as const, onTop: 'yes' as const, optedAreaM2: null, endReason: null, consentOn: null }
  it('Wohnung ohne Option: 110,00 € mit 17,56 € Steuer liegt brutto über 100 €', () => {
    const t = { ...tenancy('a', false), smallRepair: clause }
    const p = smallRepairPreview(form, null, 11000, 'Hahn', t, undefined, { inputVatCents: 1756 })
    expect([p?.line.tenantCents, p?.line.reason]).toEqual([0, 'overPerRepair'])
  })
  it('optiertes Mietverhältnis: netto 92,44 €', () => {
    const t = { ...tenancy('a', false), smallRepair: clause, vat: [step] }
    const p = smallRepairPreview(form, null, 11000, 'Hahn', t, undefined, { inputVatCents: 1756 })
    expect([p?.line.tenantCents, p?.line.reason]).toEqual([9244, 'full'])
  })
  it('Gewerbe am Tag der Reparatur aus der Einheit: ohne Jahresgrenze nach dem Vertrag', () => {
    const t = { ...tenancy('a', false), smallRepair: { perRepairCents: 10000 } }
    const unit = { kind: 'wohnung' as const, kindChanges: [{ from: '2030-01-01', kind: 'gewerbe' as const }] }
    expect(smallRepairPreview(form, null, 8000, 'Hahn', t, undefined, { unit })?.line.reason).toBe('noYearCap')
    expect(smallRepairPreview({ ...form, repairedOn: '2030-03-10' }, null, 8000, 'Hahn', t, undefined, { unit })?.line.reason).toBe('commercial')
  })
})

// Gegenprüfung, Soll 1: Die Antwort nennt eine weggefallene Kleinreparatur; die Seite zeigt den Satz.
describe('Hinweis der Antwort nach dem Speichern', () => {
  it('liest `notes`, sonst nichts', () => {
    expect(savedNotes({ id: 'x', notes: ['Die Zuordnung als Kleinreparatur (Becker) ist entfernt.'] })).toEqual(['Die Zuordnung als Kleinreparatur (Becker) ist entfernt.'])
    expect(savedNotes({ id: 'x' })).toEqual([])
    expect(savedNotes(null)).toEqual([])
    expect(savedNotes({ notes: [1, 'a'] })).toEqual(['a'])
  })
})

describe('#1125: Hinweis, wenn der Mieter nicht in der Wohnung wohnt', () => {
  const units = [{ id: 'u1', name: 'EG' }, { id: 'u2', name: 'OG' }, { id: 'z1', name: 'Zimmer 1', parentUnitId: 'u2' }]
  const t = { ...tenancy('A', true), start: '2025-03-01', end: '2026-06-30' }
  const notes = (repairedOn: string, places: string[], tenancyId = 'A', own = t) => smallRepairPlaceNotes({ tenancyId, repairedOn }, [own], units, places)

  it('andere Wohnung als die der Position', () => {
    expect(notes('2026-02-01', ['u2'])).toEqual(['Mieter A wohnt in „EG“, die Position gehört zu „OG“. Prüfen Sie, ob der richtige Mieter gewählt ist.'])
    expect(notes('2026-02-01', ['u1'])).toEqual([])
    expect(notes('2026-02-01', ['u2', 'u1'])).toEqual([])
  })
  it('Zimmer und seine Wohnung gehören zusammen', () => {
    const room = { ...t, unitId: 'z1' }
    expect(notes('2026-02-01', ['u2'], 'A', room)).toEqual([])
    expect(notes('2026-02-01', ['z1'], 'A', { ...t, unitId: 'u2' })).toEqual([])
  })
  it('am Tag der Reparatur nicht im Mietverhältnis', () => {
    expect(notes('2025-02-28', [])).toEqual(['Mieter A wohnte am 28.02.2025 nicht in „EG“: Das Mietverhältnis beginnt am 01.03.2025. Prüfen Sie den Tag der Reparatur oder den Mieter.'])
    expect(notes('2026-07-01', [])).toEqual(['Mieter A wohnte am 01.07.2026 nicht in „EG“: Das Mietverhältnis endete am 30.06.2026. Prüfen Sie den Tag der Reparatur oder den Mieter.'])
    expect(notes('2025-03-01', [])).toEqual([])
    expect(notes('2026-06-30', [])).toEqual([])
  })
  it('ohne Mieter, ohne lesbaren Tag und ohne bekannte Wohnung kein Hinweis', () => {
    expect(notes('2026-02-01', ['u2'], '')).toEqual([])
    expect(notes('', [])).toEqual([])
    expect(notes('2026-02-01', ['weg'])).toEqual([])
  })
})
