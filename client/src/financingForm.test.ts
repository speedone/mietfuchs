// Zuordnung zur Finanzierung (#1148, Schritt 4): nichts vorgewählt, der Beleg in beide Richtungen, die Frage nach erfassten Zinsen
import { expect, test } from 'vitest'
import { asksForInterest, financingBody, financingToForm, interestCandidates, receiptOffer, showsFinancing, suggestionText } from './financingForm'
import { periodKey } from '../../shared/period.ts'
import type { CostItem, Loan } from '../../shared/types.ts'

const item = (extra: Partial<CostItem> = {}): CostItem => ({ id: 'z', propertyId: 'a', period: periodKey('2025-01'), category: 'Nicht umlagefähig', description: 'Darlehenszinsen', key: 'area', amountCents: 500_000, ...extra })
const loan = { id: 'l1', label: 'Bank', files: [{ file: 'a.pdf', year: 2025, originalName: 'Auszug.pdf', inUse: true }, { file: 'v.pdf', year: null, originalName: 'Vertrag.pdf', inUse: true }] } as Loan
const interest = { ...financingToForm(null), decision: 'interest' as const, loanId: 'l1' }

test('nichts ist vorgewählt; Zinsen brauchen ein Darlehen, „Keine Finanzierung“ verweist auf keines', () => {
  expect(financingBody(financingToForm(null), item(), [loan])).toMatchObject({ problems: [{ field: 'decision' }] })
  expect(financingBody({ ...interest, loanId: '' }, item(), [loan])).toMatchObject({ problems: [{ field: 'loanId' }] })
  expect(financingBody({ ...interest, decision: 'none' }, item(), [loan])).toEqual({ body: { decision: 'none', loanId: null } })
  expect(financingBody({ ...interest, decision: 'other', loanId: '' }, item(), [loan])).toEqual({ body: { decision: 'other', loanId: null } })
  expect(suggestionText(item({ description: 'Vorfälligkeitsentschädigung' }))).toContain('Andere Finanzierungskosten')
  expect(suggestionText(item())).toBeNull()
})
test('Jahresauszug als Beleg: nur ohne vorhandenen Beleg nach unten, sonst nach oben, und nur auf Wunsch', () => {
  expect(receiptOffer(interest, item(), [loan]).statements.map((f) => f.file)).toEqual(['a.pdf'])
  expect(financingBody(interest, item(), [loan])).toEqual({ body: { decision: 'interest', loanId: 'l1' } })
  expect(financingBody({ ...interest, statement: 'a.pdf' }, item(), [loan])).toEqual({ body: { decision: 'interest', loanId: 'l1', statementFile: 'a.pdf' } })
  expect(receiptOffer(interest, item({ invoiceFile: 'b.pdf' }), [loan])).toEqual({ statements: [], upwards: true })
  expect(financingBody({ ...interest, statement: 'a.pdf', receipt: true }, item({ invoiceFile: 'b.pdf' }), [loan])).toEqual({ body: { decision: 'interest', loanId: 'l1', receiptYear: 2025 } })
  expect(receiptOffer(interest, item({ invoiceFile: 'a.pdf' }), [loan])).toEqual({ statements: [], upwards: false })
})
test('gefragt wird nach Positionen desselben Jahres: nach der Beschreibung oder mit genau dem Betrag, nie nach zugeordneten', () => {
  const items = [item(), item({ id: 'alt', period: periodKey('2024-01') }), item({ id: 'gleich', description: 'Bank 4711', amountCents: 480_000 }), item({ id: 'dach', description: 'Dach', amountCents: 1 }),
    item({ id: 'gebuehr', description: 'Vorfälligkeitsentschädigung' }), item({ id: 'fertig' }), item({ id: 'grund', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 480_000 })]
  expect(interestCandidates(items, [{ costItemId: 'fertig', decision: 'other', loanId: null }], 2025, 480_000).map((c) => c.id)).toEqual(['z', 'gleich'])
  expect(interestCandidates([item({ paidOn: '2026-01-02' })], [], 2025, 1)).toEqual([])
  expect([asksForInterest(null, { interestCents: 1 }), asksForInterest({ interestCents: null }, { interestCents: 1 }), asksForInterest({ interestCents: 5 }, { interestCents: 6 }), asksForInterest(null, { interestCents: 0 }), asksForInterest(null, null)]).toEqual([true, true, false, false, false])
})
test('an der Kostenposition steht die Zuordnung nur, wo ein Darlehen im Spiel ist', () => {
  expect(showsFinancing(item({ description: 'Dach' }), null, false)).toBe(false)
  expect(showsFinancing(item({ description: 'Dach' }), null, true)).toBe(true)
  expect(showsFinancing(item({ category: 'Grundsteuer', description: 'Grundsteuer' }), null, true)).toBe(false)
  expect(showsFinancing(item(), null, false)).toBe(true)
})
