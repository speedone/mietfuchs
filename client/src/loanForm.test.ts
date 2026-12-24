// Darlehen (#1148, Schritt 3): die Entscheidungen von Karte und Fenstern ohne DOM.
import { describe, expect, test } from 'vitest'
import type { Loan } from '../../shared/types.ts'
import { fmtEuro } from './api'
import { addPart, addSplit, divide, loanBody, loanSummary, loanToForm, newLoanForm, newYearForm, placeGroups, removeLoanQuestion, removePart, repaymentBody, restText, setPart, setSplitFrom, undivide, yearBody, yearRows } from './loanForm'

const TODAY = '2026-12-05'
const loanOf = (over: Partial<Loan> = {}): Loan => ({
  id: 'l', label: 'Kauf', lender: null, iban: null, amountCents: 30_000_000, paidOutOn: null, endsOn: null, note: null,
  splits: [{ validFrom: null, parts: [{ propertyId: 'a', unitId: null, amountCents: null }] }], terms: [], years: [], repayments: [], files: [], ...over,
})
const shared = loanOf({ splits: [{ validFrom: null, parts: [{ propertyId: 'a', unitId: null, amountCents: 16_000_000 }, { propertyId: 'b', unitId: 'b1', amountCents: 7_000_000 }, { propertyId: 'b', unitId: 'b2', amountCents: 5_000_000 }] }] })

describe('Darlehen anlegen und bearbeiten', () => {
  test('ohne „Auf mehrere aufteilen“ gehört das Darlehen ganz zum Objekt, nur die Bezeichnung ist Pflicht', () => {
    expect(loanBody(newLoanForm('a'), null)).toMatchObject({ problems: [{ field: 'label' }] })
    const r = loanBody({ ...newLoanForm('a'), label: ' Kauf ' }, null)
    expect(r).toEqual({ body: { label: 'Kauf', lender: null, iban: null, amountCents: null, paidOutOn: null, endsOn: null, note: null, splits: loanOf().splits, terms: [] } })
  })
  test('Haus A ganz und zwei Wohnungen in Haus B, Rest wird genannt', () => {
    let f = divide({ ...newLoanForm('a'), label: 'Kauf', amount: '300.000' })
    f = addPart(setPart(setPart(f, 0, 0, { amount: '160.000' }), 0, 1, { place: 'b/b1', amount: '70.000' }), 0)
    f = setPart(f, 0, 2, { place: 'b/b2', amount: '50.000' })
    expect(restText(f, 0)).toEqual({ text: `Rest: ${fmtEuro(2_000_000)}, privat oder nicht zugeordnet.`, over: false })
    expect(loanBody(f, null)).toMatchObject({ body: { splits: shared.splits } })
    const over = setPart(f, 0, 2, { amount: '80.000' })
    expect(restText(over, 0)?.over).toBe(true)
    expect(loanBody(over, null)).toMatchObject({ problems: [{ field: 'splits', text: expect.stringContaining('10.000,00') }] })
    expect(loanBody({ ...f, amount: '' }, null)).toMatchObject({ problems: [{ field: 'amount' }] })
    expect(undivide(f, 'a').splits).toEqual(newLoanForm('a').splits)
  })
  test('jede fehlende Angabe eines Teils wird auf einmal gemeldet', () => {
    const f = addSplit(divide({ ...newLoanForm('a'), label: 'Kauf', amount: '100' }))
    const r = loanBody(f, null)
    expect('problems' in r && r.problems.map((p) => p.field)).toEqual(['part-0-0', 'place-0-1', 'part-0-1', 'from-1', 'part-1-0', 'place-1-1', 'part-1-1'])
  })
  test('hin und zurück bleibt alles, auch Konditionen, nach denen das Formular nicht fragt', () => {
    const terms = [{ validFrom: null, rateMilli: 1900, paymentCents: 80_000, repaymentKind: 'annuity' as const, fixedUntil: '2025-01-31' }, { validFrom: '2025-02-01', rateMilli: 3500, paymentCents: 90_000, repaymentKind: 'annuity' as const, fixedUntil: '2030-01-31' }]
    const loan = loanOf({ ...shared, terms, iban: 'DE58123456780123456789', splits: [...shared.splits, { validFrom: '2024-07-01', parts: [{ propertyId: 'a', unitId: null, amountCents: null }] }] })
    const { id: _i, years: _y, repayments: _r, files: _f, ...core } = loan
    expect(loanBody(loanToForm(loan), loan)).toEqual({ body: core })
    const later = loanBody({ ...loanToForm(loan), fixedUntil: '2035-01-31' }, loan)
    expect(later).toMatchObject({ body: { terms: [terms[0], { ...terms[1], fixedUntil: '2035-01-31' }] } })
  })
  test('Verkauf: eine neue Aufteilung übernimmt die Teile und darf ohne Teil bleiben', () => {
    let f = setSplitFrom(addSplit({ ...loanToForm(shared) }), 1, '2026-07-01')
    f = removePart(f, 1, 0)
    expect(loanBody(f, shared)).toMatchObject({ body: { splits: [shared.splits[0], { validFrom: '2026-07-01', parts: shared.splits[0]?.parts.slice(1) }] } })
    f = removePart(removePart(f, 1, 0), 1, 0)
    expect(restText(f, 1)?.text).toBe('Ganz privat oder nicht zugeordnet.')
    expect('body' in loanBody(f, shared)).toBe(true)
  })
  test('die Auswahl enthält immer den gespeicherten Wert', () => {
    const groups = placeGroups([{ id: 'a', name: 'Haus A' }, { id: 'b', name: 'Haus B' }], [], ['b/b1', ''])
    expect(groups.flatMap((g) => g.options.map((o) => [o.value, o.label]))).toEqual([['a/', 'Haus A: ganzes Objekt'], ['b/', 'Haus B: ganzes Objekt'], ['b/b1', 'Haus B: gespeicherte Wohnung']])
  })
})

describe('Karte', () => {
  test('Anteil und letzte Restschuld; ein ganzes Darlehen nennt keinen Anteil', () => {
    const years = [{ year: 2025, interestCents: null, principalCents: null, balanceCents: 24_000_000 }, { year: 2026, interestCents: 5, principalCents: null, balanceCents: null }]
    expect(loanSummary({ ...shared, years }, 'a', TODAY)).toMatchObject({ share: `${fmtEuro(16_000_000)} von ${fmtEuro(30_000_000)}`, balance: `${fmtEuro(12_800_000)} von ${fmtEuro(24_000_000)} am 31.12.2025` })
    expect(loanSummary(loanOf({ years }), 'a', TODAY)).toMatchObject({ share: `${fmtEuro(30_000_000)}, ganz für dieses Objekt`, balance: `${fmtEuro(24_000_000)} am 31.12.2025` })
    expect(loanSummary(loanOf(), 'a', TODAY).balance).toBe('noch keine Restschuld eingetragen')
    expect(loanSummary(loanOf({ years: [{ year: 2025, interestCents: null, principalCents: null, balanceCents: 30_000_001 }] }), 'a', TODAY).overAmount).toBe(true)
  })
})

describe('Jahreswerte und Sondertilgungen', () => {
  const opts = { hasFile: false, isNew: true, loan: { years: [] } }
  test('vorgeschlagen wird das Vorjahr, solange es fehlt', () => {
    expect(newYearForm({ years: [] }, TODAY).year).toBe('2025')
    expect(newYearForm({ years: [{ year: 2025, interestCents: 1, principalCents: null, balanceCents: null }] }, TODAY).year).toBe('')
  })
  test('leer bleibt leer, 0 bleibt 0, ein Auszug allein genügt', () => {
    const f = { ...newYearForm({ years: [] }, TODAY), interest: '0' }
    expect(yearBody(f, TODAY, opts)).toEqual({ body: { year: 2025, values: { interestCents: 0, principalCents: null, balanceCents: null } } })
    expect(yearBody({ ...f, interest: '' }, TODAY, opts)).toMatchObject({ problems: [{ field: 'interest' }] })
    expect(yearBody({ ...f, interest: '' }, TODAY, { ...opts, hasFile: true })).toEqual({ body: { year: 2025, values: null } })
    expect(yearBody({ ...f, year: '2027', balance: 'x' }, TODAY, opts)).toMatchObject({ problems: [{ field: 'year' }, { field: 'balance' }] })
    expect(yearBody(f, TODAY, { ...opts, loan: { years: [{ year: 2025, interestCents: 1, principalCents: null, balanceCents: null }] } })).toMatchObject({ problems: [{ field: 'year' }] })
  })
  test('ein Jahr mit Auszug ohne Werte steht in der Liste, der Anteil nur beim geteilten Darlehen', () => {
    const file = { file: 'x.pdf', year: 2024, originalName: 'Auszug.pdf', inUse: false }
    const years = [{ year: 2025, interestCents: 300, principalCents: null, balanceCents: null }]
    expect(yearRows({ ...shared, years, files: [file] }, 'a').map((r) => [r.year, r.files.length, r.own])).toEqual([[2025, 0, { interestCents: 160, principalCents: null, balanceCents: null }], [2024, 1, null]])
    expect(yearRows(loanOf({ years }), 'a')[0]?.own).toBeNull()
    const changed = { ...shared, years, splits: [...shared.splits, { validFrom: '2025-07-01', parts: [] }] }
    expect(yearRows(changed, 'a')[0]?.approximate).toBe(true)
  })
  test('Sondertilgung braucht Tag und Betrag, nicht in der Zukunft', () => {
    expect(repaymentBody({ kind: 'extra', date: '', amount: '' }, TODAY)).toMatchObject({ problems: [{ field: 'date' }, { field: 'amount' }] })
    expect(repaymentBody({ kind: 'extra', date: '2026-12-06', amount: '1' }, TODAY)).toMatchObject({ problems: [{ field: 'date' }] })
    expect(repaymentBody({ kind: 'grant', date: '2026-12-05', amount: '1.000' }, TODAY)).toEqual({ body: { kind: 'grant', date: '2026-12-05', amountCents: 100_000 } })
  })
})

test('Die Löschfrage nennt, was mitgeht und was bleibt', () => {
  const f = (file: string, inUse: boolean) => ({ file, year: null, originalName: file, inUse })
  const q = removeLoanQuestion({ ...shared, files: [f('a', false), f('b', true)] })
  expect(q.message).toContain('auch bei den anderen beteiligten Objekten')
  expect(q.message).toContain('1 Dokument kommt in den Papierkorb')
  expect(q.message).toContain('1 Dokument hängt noch an einer Kostenposition')
})
