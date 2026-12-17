// Der erste Schritt im leeren Bestand (#346, Schritt 10, N12).
import { expect, test } from 'vitest'
import type { Tenancy, Unit } from './types'
import { costsStep, emptySettlement, emptyTax, ledgerStep, startStep, taxStep } from './emptyStock'

const unit: Unit = { id: 'u1', propertyId: 'o', name: 'EG', areaM2: 80, participates: true }
const tenancy: Tenancy = { id: 't1', unitId: 'u1', tenantName: 'A', persons: 1, personHistory: [], start: '2020-01-01', end: '2020-12-31', prepayments: [], prepaymentOverrides: {}, baseRents: [] }

test('erst die Wohnung, dann das Mietverhältnis, dann die Belege', () => {
  // Ein „Anlegen“ öffnet auf der Zielseite das Formular (#554); die Belege haben keine Stelle außer der Seite.
  expect(startStep([], [], '2025', true)).toMatchObject({ label: 'Wohnung anlegen', tab: 'stammdaten', focus: { kind: 'new', what: 'unit' } })
  expect(startStep([unit], [], '2025', true)).toMatchObject({ label: 'Mietverhältnis anlegen', tab: 'stammdaten', focus: { kind: 'new', what: 'tenancy' } })
  const late = startStep([unit], [tenancy], '05/2025–04/2026', false)
  expect(late).toMatchObject({ label: 'Belege erfassen', tab: 'eingang', focus: null })
  expect(late.text).toMatch(/den Zeitraum 05\/2025–04\/2026/)
  // Erste Schritte (#447): Wer nur Papier hat, fand im Eingang keinen Weg zu den Kosten. Beide Wege stehen da.
  expect(late.text).toMatch(/Laden Sie die Belege .* hoch, oder erfassen Sie die Kosten von Hand/)
  expect(late.secondary).toEqual({ label: 'Kosten von Hand erfassen', tab: 'kosten', focus: { kind: 'new', what: 'costItem' } })
  expect(startStep([], [], '2025', true).secondary).toBeUndefined()
})

// #1001, Bedienwege (#991): Ein frischer Bestand hat ein Objekt ohne Bezeichnung und Adresse; Betreff, Briefkopf,
// Feiertage und Prüfpflichten hängen daran. Vor der ersten Wohnung kommt deshalb das Objekt, aber nur solange beides fehlt.
test('erster Start: zuerst das Objekt benennen, solange Bezeichnung und Adresse fehlen', () => {
  const fresh = startStep([], [], '2025', true, { name: '', address: '' })
  expect(fresh).toMatchObject({ label: 'Objekt benennen', tab: 'stammdaten', focus: { kind: 'property', part: 'name' } })
  expect(fresh.text).toBe('Geben Sie zuerst Bezeichnung, Adresse und Bundesland Ihres Objekts an. Danach folgen Wohnungen, Mietverhältnisse und Belege.')
  // Mit Bezeichnung oder Adresse, ohne Objekt (Seitentests) oder mit Wohnungen: wie bisher
  expect(startStep([], [], '2025', true, { name: 'Lindenweg 12', address: '' }).label).toBe('Wohnung anlegen')
  expect(startStep([], [], '2025', true, { name: '', address: 'Lindenweg 12, 12345 Musterstadt' }).label).toBe('Wohnung anlegen')
  expect(startStep([], [], '2025', true).label).toBe('Wohnung anlegen')
  expect(startStep([unit], [], '2025', true, { name: '', address: '' }).label).toBe('Mietverhältnis anlegen')
})

test('leer ist nur ein Zeitraum ohne Abrechnung, Pauschale und Kosten', () => {
  expect(emptySettlement({ statements: [], totalCostsCents: 0 })).toBe(true)
  expect(emptySettlement({ statements: [], notSettled: [{}], totalCostsCents: 0 })).toBe(false)
  expect(emptySettlement({ statements: [], totalCostsCents: 100 })).toBe(false)
  expect(emptySettlement({ statements: [{}], totalCostsCents: 0 })).toBe(false)
})

// Systemprüfung: Mietkonto und Steuer nannten im leeren Jahr die Stammdaten bzw. nichts, ohne Knopf.
test('Mietkonto ohne Mietverhältnis im Jahr: erst die Wohnung, dann das Mietverhältnis, sonst zur Karte „Mietverhältnisse“', () => {
  expect(ledgerStep([], [], 2025)).toMatchObject({ label: 'Wohnung anlegen', tab: 'stammdaten', focus: { kind: 'new', what: 'unit' } })
  expect(ledgerStep([unit], [], 2025)).toMatchObject({ label: 'Mietverhältnis anlegen', tab: 'stammdaten', focus: { kind: 'new', what: 'tenancy' } })
  // Es gibt Mietverhältnisse, nur keines im Jahr: Beginn und Ende prüft man in der Karte, ein Formular wäre geraten.
  const other = ledgerStep([unit], [tenancy], 2025)
  expect(other).toMatchObject({ label: 'Mietverhältnisse prüfen', tab: 'stammdaten', focus: { kind: 'section', section: 'tenancies' } })
  for (const step of [ledgerStep([], [], 2025), ledgerStep([unit], [], 2025), other]) expect(step.text).toMatch(/^Für 2025 gibt es keine Mietverhältnisse\. /)
})

test('Steuer ohne Kosten: in den Eingang der Belege, ohne Wohnung zuerst die Wohnung (N12)', () => {
  expect(costsStep([unit])).toEqual({ label: 'Belege erfassen', tab: 'eingang', focus: null })
  expect(costsStep([])).toMatchObject({ label: 'Wohnung anlegen', tab: 'stammdaten', focus: { kind: 'new', what: 'unit' } })
})

// #765 Punkt 4: Die Steuer ohne Einnahmen und ohne Kosten im Jahr zeigt einen Leerzustand statt der Übersicht.
test('emptyTax: leer nur ohne Soll, ohne Zahlung und ohne jede Kostenposition oder Verteilung', () => {
  const none = { income: { sollCents: 0, paidCents: 0 }, expenses: { items: [], groups: [], totalCents: 0, deductibleCents: 0 }, movedOut: [] }
  expect(emptyTax(none)).toBe(true)
  expect(emptyTax({ ...none, income: { sollCents: 0, paidCents: 50000 } })).toBe(false)
  expect(emptyTax({ ...none, income: { sollCents: 80000, paidCents: 0 } })).toBe(false)
  expect(emptyTax({ ...none, expenses: { ...none.expenses, totalCents: 0, deductibleCents: 12000 } })).toBe(false)
  expect(emptyTax({ ...none, expenses: { ...none.expenses, items: [{}] } })).toBe(false)
  expect(emptyTax({ ...none, movedOut: [{}] })).toBe(false)
})

test('taxStep: erst die Wohnung, dann das Mietverhältnis, dann Belege oder Kosten von Hand', () => {
  expect(taxStep([], [], 2025)).toMatchObject({ label: 'Wohnung anlegen', tab: 'stammdaten', focus: { kind: 'new', what: 'unit' } })
  expect(taxStep([unit], [], 2025)).toMatchObject({ label: 'Mietverhältnis anlegen', tab: 'stammdaten', focus: { kind: 'new', what: 'tenancy' } })
  const step = taxStep([unit], [tenancy], 2025)
  expect(step).toMatchObject({ label: 'Belege erfassen', tab: 'eingang', secondary: { label: 'Kosten von Hand erfassen', tab: 'kosten' } })
  expect(step.text).toMatch(/^Für 2025 sind weder Einnahmen noch Kosten erfasst\./)
  // Ohne bekannte Mietverhältnisse (Seite ohne App) zählt nur die Wohnung.
  expect(taxStep([unit], null, 2025)).toMatchObject({ label: 'Belege erfassen' })
})

// #765 Nacharbeit A4: Eine einbehaltene Kaution ist eine Einnahme, eine Zuführung zur Rücklage steht in der Übersicht;
// beides macht das Jahr nicht leer.
test('emptyTax: einbehaltene Kaution oder Zuführung zur Rücklage ist nicht leer', () => {
  const none = { income: { sollCents: 0, paidCents: 0 }, expenses: { items: [], groups: [], totalCents: 0, deductibleCents: 0 }, movedOut: [], reserveContributionCents: 0 }
  expect(emptyTax(none)).toBe(true)
  expect(emptyTax({ ...none, reserveContributionCents: 30000 })).toBe(false)
  expect(emptyTax(none, { depositApplied: true })).toBe(false)
})
