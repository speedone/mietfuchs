// Formular „Forderung anlegen“ (#900): Prüfung, Rumpf, Auswahl der Art und Hinweise.
import { describe, expect, it } from 'vitest'
import { ARREARS_ENDS_HINT, ARREARS_HINT, ARREARS_PAYABLE_HINT, CLAIM_TAX_HINT, claimBody, claimFormHints, claimFormOf, claimKindOptions, claimSavedText, emptyClaimForm } from './tenantClaimForm'

const plain = (s: string): string => s.replace(/\u00a0/g, ' ')

describe('Forderung anlegen (#900)', () => {
  it('ohne Angaben nennt jede fehlende Angabe ihr Feld', () => {
    const r = claimBody(emptyClaimForm('', '2026-05-10'))
    if (!('problems' in r)) throw new Error('erwartet: Probleme')
    expect(r.problems.map((p) => p.field)).toEqual(['tenancyId', 'kind', 'amount', 'reason'])
  })
  it('baut den Rumpf in Cent, ohne Schaden mit null und gekürztem Grund', () => {
    const r = claimBody({ ...emptyClaimForm('t1', '2026-05-10'), kind: 'damage', amount: '1.250,50', reason: '  Brandfleck  ', taxable: false })
    if (!('body' in r)) throw new Error('erwartet: Rumpf')
    expect(r.body).toEqual({ tenancyId: 't1', kind: 'damage', date: '2026-05-10', amountCents: 125050, reason: 'Brandfleck', damageId: null, taxable: false, note: null, number: null })
    expect(plain(claimSavedText(r.body, true))).toBe('Forderung (Schaden) über 1.250,50 € angelegt.')
  })
  it('ein Mietrückstand sendet keinen Schaden, auch wenn vorher einer gewählt war (Durchsicht S2)', () => {
    const r = claimBody({ ...emptyClaimForm('t1', '2026-05-10'), kind: 'arrears', amount: '100', reason: 'Stand', damageId: 'd1' })
    if (!('body' in r)) throw new Error('erwartet: Rumpf')
    expect(r.body.damageId).toBeNull()
  })
  it('ein Betrag von 0 oder ein ungültiges Datum wird abgelehnt', () => {
    const r = claimBody({ ...emptyClaimForm('t1', ''), kind: 'key', amount: '0', reason: 'x' })
    if (!('problems' in r)) throw new Error('erwartet: Probleme')
    expect(r.problems.map((p) => p.field)).toEqual(['date', 'amount'])
  })
  it('den Mietrückstand gibt es nur ohne Mietkonto, eine gespeicherte Wahl bleibt sichtbar', () => {
    expect(claimKindOptions(false, '').map((o) => o.value)).toEqual(['', 'damage', 'key', 'other', 'arrears'])
    expect(claimKindOptions(true, '').map((o) => o.value)).toEqual(['', 'damage', 'key', 'other'])
    expect(claimKindOptions(true, 'arrears').map((o) => o.value)).toContain('arrears')
    expect(claimFormHints({ kind: 'arrears' })).toEqual([`${ARREARS_HINT} ${ARREARS_ENDS_HINT}`])
    // #1119: Mit der Angabe am Objekt löst eine erfasste Miete die Forderung nicht ab
    expect(claimFormHints({ kind: 'arrears' }, undefined, true)).toEqual([ARREARS_PAYABLE_HINT])
    expect(ARREARS_PAYABLE_HINT).toMatch(/nur an einer Stelle/)
    expect(ARREARS_PAYABLE_HINT).toMatch(/mit Ratenvereinbarung löschen Sie diese zuerst/)
  })
  it('Schlüssel: die Schließanlage erst nach dem Austausch, kein Kostenvoranschlag', () => {
    const [hint] = claimFormHints({ kind: 'key' })
    expect(hint).toContain('VIII ZR 205/13')
    expect(hint).toContain('tatsächlich ausgetauscht')
    expect(claimFormHints({ kind: 'damage' })[0]).toContain('oder Kostenvoranschlag')
  })
  it('eine gespeicherte Forderung wird zum Formular, Betrag in deutscher Schreibweise', () => {
    const f = claimFormOf({ tenancyId: 't1', kind: 'other', date: '2026-05-10', amountCents: 700050, reason: 'Wertminderung', taxable: false })
    // #1250: die Nummer, in Form gebracht
    expect(claimFormOf({ tenancyId: 't1', kind: 'other', date: '2026-05-10', amountCents: 100, number: 'RE 12' }).number).toBe('RE 12')
    expect(claimBody({ ...f, number: ' RE  12 ' })).toMatchObject({ body: { number: 'RE 12' } })
    // Beim Bearbeiten geht die Nummer nur mit, wenn sie geändert ist, dann mit der, die das Fenster kannte
    const same = claimBody({ ...f, number: ' RE 12' }, 'RE 12')
    expect('body' in same && ['number', 'previousNumber'].some((k) => k in same.body)).toBe(false)
    expect(claimBody({ ...f, number: '' }, 'RE 12')).toMatchObject({ body: { number: null, previousNumber: 'RE 12' } })
    expect(claimBody({ ...f, number: 'F-1' }, '')).toMatchObject({ body: { number: 'F-1', previousNumber: null } })
    expect(claimBody({ ...f, number: 'x'.repeat(41) })).toMatchObject({ problems: [{ field: 'number' }] })
    expect(f).toEqual({ tenancyId: 't1', kind: 'other', date: '2026-05-10', amount: '7.000,50', reason: 'Wertminderung', damageId: '', taxable: false, note: '', number: '' })
  })
})

describe('Hinweis zur Steuer (#900, Integrationsdurchsicht S1)', () => {
  it('nennt die AfaA und dass eine einbehaltene Kaution immer zählt', () => {
    expect(CLAIM_TAX_HINT).toMatch(/AfaA/)
    expect(CLAIM_TAX_HINT).toMatch(/Kaution ein, zählt die Verrechnung immer/)
  })
})

it('Übernommener Mietrückstand neben einem Mietkonto: nur ab dem Monat (#1119, Gegenprüfung M2)', () => {
  expect(claimFormHints({ kind: 'arrears' }, '2026-07').at(-1)).toMatch(/^Tragen Sie hier nur ein, was das Mietkonto nicht führt: Rückstände ab Juli 2026 oder von vor dem Beginn des Mietkontos/)
  expect(claimFormHints({ kind: 'damage' }, '2026-07')).toHaveLength(1)
})
