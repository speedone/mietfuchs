// Umsatzsteuer am Mietverhältnis im Formular (#316, Plan S1-4.2): Fragen in der Reihenfolge, Rumpf beim Speichern.
import { euro } from '../../shared/costItem.ts'
import { describe, expect, it } from 'vitest'
import type { Tenancy, TenancyVatStep } from './types'
import { issuedAfterOf, lostTaxOf, vatBody, vatFormOf, vatModeOf, vatQuestions, VAT_PARKING_END_REASON_HINTS, VAT_PARKING_END_REASON_OPTIONS, VAT_PARKING_LOST_REASON_OPTIONS, parkingEndReasonOptions, VAT_PARKING_LABEL, VAT_PARKING_NO_HINT, VAT_PARKING_OPTIONS, VAT_PARKING_YES_HINT, VAT_LOST_REASON_OPTIONS, VAT_INVOICED_HINT, VAT_AGREED_OPTIONS, VAT_END_REASON_OPTIONS, VAT_INVOICED_OPTIONS, VAT_ON_TOP_OPTIONS, VAT_USAGE_OPTIONS, onTopHint, VAT_ON_TOP_GROSS, VAT_ON_TOP_UNKNOWN, VAT_ENTERED_OPTIONS, VAT_ENTERED_LABEL } from './vatForm'

type VatPart = Pick<Tenancy, 'vat' | 'vatConfirmations' | 'prepaymentInvoiced'>
const none: VatPart = {}
const opted = (from: string, extra: Partial<TenancyVatStep> = {}): TenancyVatStep => ({ from, treatment: 'opted', onTop: 'yes', amountsBasis: 'net', optedAreaM2: null, endReason: null, consentOn: null, ...extra })

describe('vatQuestions', () => {
  it('fragt an einer Wohnung nichts, wer eine Wohnung vermietet, merkt nichts', () => {
    expect(vatQuestions(vatFormOf(none, 2026), { unitKind: 'wohnung', issuedAfter: null })).toEqual([])
    expect(vatQuestions(vatFormOf(none, 2026), { unitKind: null, issuedAfter: null })).toEqual([])
  })
  it('fragt an Gewerbe zuerst nur nach der Vereinbarung', () => {
    expect(vatQuestions(vatFormOf(none, 2026), { unitKind: 'gewerbe', issuedAfter: null })).toEqual(['agreed'])
  })
  it('mit Option: Nutzung, Zuschlag, Ende; Frage 11 erst mit Rechnungen nach dem Ende', () => {
    const f = { ...vatFormOf({ vat: [opted('2026-01')] }, 2026), until: '7.2026' }
    expect(vatQuestions(f, { unitKind: 'gewerbe', issuedAfter: null })).toEqual(['agreed', 'usage', 'onTop', 'until', 'prepaymentInvoiced'])
    expect(vatQuestions(f, { unitKind: 'gewerbe', issuedAfter: { count: 2, vatCents: 7600 } })).toEqual(['agreed', 'usage', 'onTop', 'until', 'endReason', 'prepaymentInvoiced'])
    expect(vatQuestions({ ...f, endReason: 'withdrawn' }, { unitKind: 'gewerbe', issuedAfter: { count: 1, vatCents: 100 } })).toContain('consentOn')
  })
  it('eine gespeicherte Option zeigt die Fragen auch, wenn die Einheit keine Art hat', () => {
    expect(vatQuestions(vatFormOf({ vat: [opted('2026-01')] }, 2026), { unitKind: null, issuedAfter: null })[0]).toBe('agreed')
  })
})

describe('vatFormOf und Auswahlfelder', () => {
  it('jeder gespeicherte Wert steht in den Optionen seines Felds', () => {
    const f = vatFormOf({
      vat: [opted('2026-01', { onTop: 'unknown' }), { ...opted('2027-01'), treatment: 'exempt', onTop: 'no', endReason: 'withdrawn', consentOn: '2027-02-01' }],
      vatConfirmations: [{ year: 2026, answer: 'yes', areaM2: null, confirmedOn: '2026-01-05' }],
      prepaymentInvoiced: [{ from: '2026-01', answer: 'unknown' }],
    }, 2026)
    expect(VAT_AGREED_OPTIONS.map((o) => o.value)).toContain(f.agreed)
    expect(VAT_ON_TOP_OPTIONS.map((o) => o.value)).toContain(f.onTop)
    expect(VAT_USAGE_OPTIONS.map((o) => o.value)).toContain(f.usage)
    expect(VAT_END_REASON_OPTIONS.map((o) => o.value)).toContain(f.endReason)
    expect(VAT_INVOICED_OPTIONS.map((o) => o.value)).toContain(f.prepaymentInvoiced)
    expect(f).toMatchObject({ from: '01.2026', until: '01.2027', usage: 'yes', confirmedOn: '2026-01-05', consentOn: '2027-02-01' })
  })
})

describe('vatBody', () => {
  it('ohne Option und ohne Gespeichertes geht kein Schlüssel mit', () => {
    expect(vatBody(vatFormOf(none, 2026), '2026-01-01', '2026-12-06')).toEqual({ body: {} })
  })
  it('verlangt die Antwort zum Zuschlag und das Datum der Bestätigung', () => {
    const f = { ...vatFormOf(none, 2026), agreed: 'yes' as const, usage: 'yes' as const }
    const r = vatBody(f, '2026-01-01', '2026-12-06')
    expect('problems' in r && r.problems.map((p) => p.field)).toEqual(['vatOnTop', 'vatConfirmedOn'])
  })
  it('baut Option, Ende mit Grund und Bestätigung; leerer Monat heißt ab Mietbeginn', () => {
    const f = { ...vatFormOf(none, 2026), agreed: 'yes' as const, onTop: 'yes' as const, entered: 'gross' as const, usage: 'no' as const, until: '07.2026', endReason: 'usageLeft' as const }
    const r = vatBody(f, '2026-03-15', '2026-12-06')
    if (!('body' in r)) throw new Error('Rumpf fehlt')
    expect(r.body.vat?.map((s) => [s.from, s.treatment, s.endReason])).toEqual([['2026-03', 'opted', null], ['2026-07', 'exempt', 'usageLeft']])
    expect(r.body.vatConfirmations).toEqual([{ year: 2026, answer: 'no', areaM2: null, confirmedOn: '2026-12-06' }])
  })
  it('Stufen, die das Formular nicht zeigt, gehen unverändert wieder mit', () => {
    const other = opted('2028-01', { onTop: 'no' })
    const f = vatFormOf({ vat: [opted('2026-01'), other], vatConfirmations: [{ year: 2025, answer: 'yes', areaM2: null, confirmedOn: '2025-01-02' }] }, 2026)
    const r = vatBody({ ...f, onTop: 'no' }, '2026-01-01', '2026-12-06')
    if (!('body' in r)) throw new Error('Rumpf fehlt')
    expect(r.body.vat).toContainEqual(other)
    expect(r.body.vatConfirmations).toEqual([{ year: 2025, answer: 'yes', areaM2: null, confirmedOn: '2025-01-02' }])
  })
  it('Option entfernt: die Listen werden geleert (null), damit der Server sie löscht', () => {
    const f = { ...vatFormOf({ vat: [opted('2026-01')] }, 2026), agreed: 'no' as const }
    expect(vatBody(f, '2026-01-01', '2026-12-06')).toEqual({ body: { vat: null, vatConfirmations: null, prepaymentInvoiced: null } })
  })
  it('Bearbeiten behält die Grundlage der Beträge: ein nicht bestätigter Umstieg bleibt brutto (15.11, Review Focus 1)', () => {
    const f = vatFormOf({ vat: [opted('2026-01', { amountsBasis: 'gross' })] }, 2026)
    const r = vatBody({ ...f, onTop: 'no', until: '07.2026', endReason: 'contractEnd' }, '2026-01-01', '2026-12-06')
    if (!('body' in r)) throw new Error('Rumpf fehlt')
    expect(r.body.vat?.map((s) => s.amountsBasis)).toEqual(['gross', 'gross'])
  })
  it('Rücknahme: das Datum der Zustimmung geht mit, bei anderem Grund nicht', () => {
    const f = { ...vatFormOf({ vat: [opted('2026-01')] }, 2026), until: '07.2026', endReason: 'withdrawn' as const, consentOn: '2026-09-01' }
    const r = vatBody(f, '2026-01-01', '2026-12-06')
    if (!('body' in r)) throw new Error('Rumpf fehlt')
    expect(r.body.vat?.[1]).toMatchObject({ treatment: 'exempt', endReason: 'withdrawn', consentOn: '2026-09-01' })
    const other = vatBody({ ...f, endReason: 'usageLeft' }, '2026-01-01', '2026-12-06')
    if (!('body' in other)) throw new Error('Rumpf fehlt')
    expect(other.body.vat?.[1]).toMatchObject({ endReason: 'usageLeft', consentOn: null })
  })
  it('netto nur für die umgestellten Monate: die Option auf 2026-01 vorgezogen trägt bis Juni brutto (Durchsicht S1-4)', () => {
    const f = vatFormOf({ vat: [opted('2026-07')] }, 2026)
    // Seit Durchsicht M1 fragt das Vorziehen nach den neuen Monaten; „brutto“ ergibt das Verhalten von S1-4.
    const r = vatBody({ ...f, from: '01.2026', entered: 'gross' }, '2026-01-01', '2026-12-06')
    if (!('body' in r)) throw new Error('Rumpf fehlt')
    expect(r.body.vat?.map((s) => [s.from, s.treatment, s.amountsBasis])).toEqual([['2026-01', 'opted', 'gross'], ['2026-07', 'opted', 'net']])
    // Ein neues Mietverhältnis: netto nur mit der Antwort „netto“ (Praxistest 0.22), nie aus `amountsBasis` des Formulars.
    const fresh = vatBody({ ...vatFormOf(none, 2026), agreed: 'yes', onTop: 'yes', amountsBasis: 'net', entered: 'gross' }, '2026-01-01', '2026-12-06')
    if (!('body' in fresh)) throw new Error('Rumpf fehlt')
    expect(fresh.body.vat?.map((s) => s.amountsBasis)).toEqual(['gross'])
  })
  it('„Nein oder weiß nicht“: ein gespeicherter Tag bleibt, nur eine neue Antwort bekommt den heutigen (Durchsicht S1-4)', () => {
    const f = vatFormOf({ vat: [opted('2026-01')], vatConfirmations: [{ year: 2026, answer: 'no', areaM2: null, confirmedOn: '2026-02-03' }] }, 2026)
    const r = vatBody(f, '2026-01-01', '2026-12-06')
    if (!('body' in r)) throw new Error('Rumpf fehlt')
    expect(r.body.vatConfirmations).toEqual([{ year: 2026, answer: 'no', areaM2: null, confirmedOn: '2026-02-03' }])
    const changed = vatBody({ ...vatFormOf({ vat: [opted('2026-01')], vatConfirmations: [{ year: 2026, answer: 'yes', areaM2: null, confirmedOn: '2026-02-03' }] }, 2026), usage: 'no' }, '2026-01-01', '2026-12-06')
    if (!('body' in changed)) throw new Error('Rumpf fehlt')
    expect(changed.body.vatConfirmations).toEqual([{ year: 2026, answer: 'no', areaM2: null, confirmedOn: '2026-12-06' }])
  })
  it('ein Ende vor dem Beginn ist eine Meldung am Feld', () => {
    const f = { ...vatFormOf(none, 2026), agreed: 'yes' as const, from: '05.2026', onTop: 'no' as const, until: '03.2026' }
    const r = vatBody(f, '2026-01-01', '2026-12-06')
    expect('problems' in r && r.problems[0]?.field).toBe('vatUntil')
  })
})

// Praxistest 0.22: „kommt hinzu: Ja“ nahm die eingegebenen 1.450,00 € still als brutto. Wer die Option zum ersten Mal
// einträgt, sagt jetzt, wie die Beträge oben stehen; netto geht mit `amountsBasis 'net'` und der Erklärung `vatEnteredNet`.
describe('Wie stehen die Beträge? (Praxistest 0.22)', () => {
  const first = { ...vatFormOf(none, 2026), agreed: 'yes' as const, onTop: 'yes' as const, usage: 'yes' as const, confirmedOn: '2026-01-05' }
  it('fragt bei „kommt hinzu“ ohne gespeicherte Option, sonst nicht', () => {
    expect(vatQuestions(first, { unitKind: 'gewerbe', issuedAfter: null })).toEqual(['agreed', 'usage', 'onTop', 'entered', 'until', 'prepaymentInvoiced'])
    expect(vatQuestions({ ...first, onTop: 'no' }, { unitKind: 'gewerbe', issuedAfter: null })).not.toContain('entered')
    expect(vatQuestions(vatFormOf({ vat: [opted('2026-01', { amountsBasis: 'gross' })] }, 2026), { unitKind: 'gewerbe', issuedAfter: null })).not.toContain('entered')
    expect(VAT_ENTERED_LABEL).toMatch(/Kaltmiete/)
    expect(VAT_ENTERED_OPTIONS.map((o) => o.value)).toEqual(['', 'net', 'gross'])
  })
  it('ohne Antwort eine Meldung am Feld', () => {
    const r = vatBody(first, '2026-01-01', '2026-12-06')
    expect('problems' in r && r.problems.map((p) => p.field)).toEqual(['vatEntered'])
  })
  it('netto: die Option trägt netto, der Rumpf erklärt es; brutto wie bisher', () => {
    const net = vatBody({ ...first, entered: 'net', until: '01.2028', endReason: 'contractEnd' }, '2026-01-01', '2026-12-06')
    if (!('body' in net)) throw new Error('Rumpf fehlt')
    expect(net.body.vat?.map((s) => [s.from, s.treatment, s.amountsBasis])).toEqual([['2026-01', 'opted', 'net'], ['2028-01', 'exempt', 'gross']])
    expect(net.body.vatEnteredNet).toBe(true)
    const gross = vatBody({ ...first, entered: 'gross' }, '2026-01-01', '2026-12-06')
    if (!('body' in gross)) throw new Error('Rumpf fehlt')
    expect(gross.body.vat?.map((s) => s.amountsBasis)).toEqual(['gross'])
    expect(gross.body.vatEnteredNet).toBeUndefined()
  })
  it('der Hinweis zum Umstellen steht nur bei brutto', () => {
    expect(onTopHint({ ...first, entered: '' })).toBeUndefined()
    expect(onTopHint({ ...first, entered: 'net' })).toBeUndefined()
    expect(onTopHint({ ...first, entered: 'gross' })).toBe(VAT_ON_TOP_GROSS)
  })
})

describe('onTopHint (#316, S1-4.4)', () => {
  it('nennt bei „kommt hinzu“ mit brutto erfassten Beträgen den Weg zum Umstellen, sonst nur „Weiß ich nicht“', () => {
    const stored = (amountsBasis: 'gross' | 'net', onTop: TenancyVatStep['onTop'] = 'yes') => vatFormOf({ vat: [opted('2026-01', { amountsBasis, onTop })] }, 2026)
    expect(onTopHint(stored('gross'))).toBe(VAT_ON_TOP_GROSS)
    expect(VAT_ON_TOP_GROSS).toContain('„Beträge auf netto umstellen …“')
    expect(onTopHint(stored('net'))).toBeUndefined()
    expect(onTopHint(stored('gross', 'no'))).toBeUndefined()
    expect(onTopHint(stored('gross', 'unknown'))).toBe(VAT_ON_TOP_UNKNOWN)
  })
})

// #316 (S1-7.1, Spezifikation 15.14, 15.9, Plan E18): Frage 10 steht mit jeder Option vor der ersten Rechnung, ihr Hilfetext
// sagt, dass nur ein unbedingter Ausweis zählt.
it('Hilfetext Frage 10: fester Betrag, bedingte Klausel kein Ausweis, Fundstellen', () => {
  expect(VAT_INVOICED_HINT).toContain('festen Betrag')
  expect(VAT_INVOICED_HINT).toContain('sofern der Vermieter optiert')
  expect(VAT_INVOICED_HINT).toContain('UStAE 14.1 Abs. 18 Satz 3')
  expect(VAT_INVOICED_HINT).toContain('§ 27 Abs. 38 Nr. 2')
})

// Durchsicht Recht S1-7, R1: Frage 11 (Grund, Tag der Zustimmung) erscheint, sobald eine ausgestellte Rechnung mit Steuer
// Monate ab dem Ende umfasst; die Stammdaten speisen `issuedAfter` aus dem Archiv (`GET /api/tenancies/:id/invoices`).
describe('issuedAfterOf (R1)', () => {
  const b2025 = { number: 'ABCD-B-2025-EFGH-20270101120000', kind: 'B' as const, periodStart: '2025-01-01', periodEnd: '2025-12-31', outputVatCents: 43700 }
  it('zählt Rechnungen mit Steuer, deren Zeitraum bis in den Monat des Endes oder danach reicht', () => {
    expect(issuedAfterOf([b2025], '01/2025')).toEqual({ count: 1, vatCents: 43700 })
    expect(issuedAfterOf([b2025], '12/2025')).toEqual({ count: 1, vatCents: 43700 })
    expect(issuedAfterOf([b2025], '01/2026')).toBeNull()
    expect(issuedAfterOf([{ ...b2025, outputVatCents: 0 }], '01/2025')).toBeNull()
    expect(issuedAfterOf([b2025], '')).toBeNull()
    expect(issuedAfterOf([], '01/2025')).toBeNull()
  })
  it('mit Rechnung fragt das Formular nach dem Grund und bei Rücknahme nach dem Tag der Zustimmung; gespeichert wird beides', () => {
    const f = { ...vatFormOf({ vat: [opted('2024-01'), { ...opted('2025-01'), treatment: 'exempt', onTop: 'no' }] }, 2025) }
    expect(f.until).not.toBe('')
    const issuedAfter = issuedAfterOf([b2025], f.until)
    expect(vatQuestions(f, { unitKind: 'gewerbe', issuedAfter })).toContain('endReason')
    const w = { ...f, endReason: 'withdrawn' as const, consentOn: '2027-09-01' }
    expect(vatQuestions(w, { unitKind: 'gewerbe', issuedAfter })).toContain('consentOn')
    const r = vatBody(w, '2024-01-01', '2027-10-01')
    if (!('body' in r)) throw new Error('Rumpf erwartet')
    expect(r.body.vat?.find((s) => s.treatment === 'exempt')).toMatchObject({ from: '2025-01', endReason: 'withdrawn', consentOn: '2027-09-01' })
  })
})

// Durchsicht nach R1-D6, N2: Verliert ein Monat, für den eine geltende Rechnung Steuer auswies, die Steuer ohne Ende der
// Option (Beginn später, Option entfernt, „Nein“), fragt das Formular trotzdem nach dem Grund. Der Grund steht an einer
// Stufe „steuerfrei“ ab dem ersten solchen Monat; „falsch eingetragen“ braucht wie die Rücknahme die Zustimmung.
describe('lostTaxOf und Frage 11 ohne Ende (N2)', () => {
  const months = Array.from({ length: 12 }, (_, i) => `2025-${String(i + 1).padStart(2, '0')}`)
  const b2025 = { number: 'ABCD-B-2025-EFGH-20270101120000', kind: 'B' as const, periodStart: '2025-01-01', periodEnd: '2025-12-31', outputVatCents: 43700, taxMonths: months }
  it('Beginn auf 07.2025 verschoben: Januar bis Juni verloren, Frage nach dem Grund, mit „falsch eingetragen“', () => {
    const f = { ...vatFormOf({ vat: [opted('2024-01')] }, 2025), from: '07.2025' }
    const lost = lostTaxOf([b2025], f, '2024-01-01')
    expect(lost).toEqual({ from: '2025-01', count: 1, vatCents: 43700 })
    expect(vatQuestions(f, { unitKind: 'gewerbe', issuedAfter: null, lost })).toContain('lostReason')
    expect(VAT_LOST_REASON_OPTIONS.map((o) => o.value)).toEqual(['', 'misentered', 'usageLeft', 'withdrawn'])
    expect(vatQuestions({ ...f, lostReason: 'misentered' }, { unitKind: 'gewerbe', issuedAfter: null, lost })).toContain('lostConsentOn')
    const r = vatBody({ ...f, lostReason: 'misentered', lostConsentOn: '2027-09-15' }, '2024-01-01', '2027-10-01', lost?.from ?? null)
    if (!('body' in r)) throw new Error('Rumpf erwartet')
    expect(r.body.vat?.map((s) => [s.from, s.treatment, s.endReason, s.consentOn])).toEqual([['2025-01', 'exempt', 'misentered', '2027-09-15'], ['2025-07', 'opted', null, null]])
  })
  it('Option entfernt („Nein“): Frage nach dem Grund bleibt, gespeichert wird nur die Stufe mit dem Grund', () => {
    const f = { ...vatFormOf({ vat: [opted('2024-01')] }, 2025), agreed: 'no' as const }
    const lost = lostTaxOf([b2025], f, '2024-01-01')
    expect(lost?.from).toBe('2025-01')
    expect(vatQuestions(f, { unitKind: 'gewerbe', issuedAfter: null, lost })).toEqual(['agreed', 'lostReason'])
    const r = vatBody({ ...f, lostReason: 'usageLeft' }, '2024-01-01', '2027-10-01', '2025-01')
    if (!('body' in r)) throw new Error('Rumpf erwartet')
    expect(r.body.vat?.map((s) => [s.from, s.treatment, s.endReason, s.consentOn])).toEqual([['2025-01', 'exempt', 'usageLeft', null]])
  })
  it('liest den gespeicherten Grund zurück; ohne verlorene Monate keine Frage und keine Stufe', () => {
    const stored = [{ ...opted('2025-01'), treatment: 'exempt' as const, onTop: 'no' as const, endReason: 'misentered' as const, consentOn: '2027-09-15' }, opted('2025-07')]
    const f = vatFormOf({ vat: stored }, 2025)
    expect(f).toMatchObject({ agreed: 'yes', from: '07.2025', lostReason: 'misentered', lostConsentOn: '2027-09-15', until: '' })
    expect(f.keep.vat).toEqual([])
    expect(lostTaxOf([{ ...b2025, taxMonths: months.slice(6) }], f, '2024-01-01')).toBeNull()
    expect(lostTaxOf([{ ...b2025, taxMonths: undefined }], f, '2024-01-01')).toBeNull()
    const r = vatBody({ ...f, from: '01.2025', entered: 'gross' }, '2024-01-01', '2027-10-01', null)
    if (!('body' in r)) throw new Error('Rumpf erwartet')
    expect(r.body.vat?.map((s) => [s.from, s.treatment])).toEqual([['2025-01', 'opted']])
  })
  // Durchsicht B4: Ein korrigierter Einzug (Januar auf März, Steuerbeginn mitgezogen) ist kein Ende der Option: Monate vor dem
  // Beginn oder nach dem Ende des Mietverhältnisses fragen nicht nach dem Grund (der Server berichtigt sie mit `reopen`).
  it('fragt nicht nach Monaten außerhalb des Mietverhältnisses', () => {
    const f = { ...vatFormOf({ vat: [opted('2025-01')] }, 2025), from: '03.2025' }
    expect(lostTaxOf([b2025], f, '2025-03-01')).toBeNull()
    expect(lostTaxOf([b2025], f, '2025-02-01')).toEqual({ from: '2025-02', count: 1, vatCents: 43700 })
    const no = { ...vatFormOf({ vat: [opted('2025-01')] }, 2025), agreed: 'no' as const }
    expect(lostTaxOf([{ ...b2025, taxMonths: months.slice(0, 10) }], no, '2025-01-01', '2024-12-31')).toBeNull()
    expect(lostTaxOf([b2025], no, '2025-01-01', '2025-10-31')).toEqual({ from: '2025-01', count: 1, vatCents: 43700 })
  })
  // Durchsicht B2: Ohne geladenes Archiv (noch nicht da, Fehler) oder nach der Berichtigung ist `lostFrom` null; die
  // gespeicherte Stufe mit Grund und Tag der Zustimmung ging beim Speichern verloren.
  it('behält die gespeicherte Stufe mit Grund, auch wenn das Archiv nicht geladen ist', () => {
    const stored = [{ ...opted('2025-01'), treatment: 'exempt' as const, onTop: 'no' as const, endReason: 'misentered' as const, consentOn: '2027-09-15' }, opted('2025-07')]
    const r = vatBody(vatFormOf({ vat: stored }, 2025), '2024-01-01', '2027-10-01', null)
    if (!('body' in r)) throw new Error('Rumpf erwartet')
    expect(r.body.vat?.map((s) => [s.from, s.treatment, s.endReason, s.consentOn])).toEqual([['2025-01', 'exempt', 'misentered', '2027-09-15'], ['2025-07', 'opted', null, null]])
    const onlyLost = [{ ...opted('2025-01'), treatment: 'exempt' as const, onTop: 'no' as const, endReason: 'usageLeft' as const }]
    const n = vatBody(vatFormOf({ vat: onlyLost }, 2025), '2024-01-01', '2027-10-01', null)
    if (!('body' in n)) throw new Error('Rumpf erwartet')
    expect(n.body.vat?.map((s) => [s.from, s.treatment, s.endReason])).toEqual([['2025-01', 'exempt', 'usageLeft']])
    // Entfernt nur, wer den Grund selbst zurücksetzt.
    const gone = vatBody({ ...vatFormOf({ vat: stored }, 2025), lostReason: '' }, '2024-01-01', '2027-10-01', null)
    if (!('body' in gone)) throw new Error('Rumpf erwartet')
    expect(gone.body.vat?.map((s) => [s.from, s.treatment])).toEqual([['2025-07', 'opted']])
  })
})

// Durchsicht fix/praxis-ui M1: Laden mit Option ab 2025-01 netto; der Beginn wird auf 07.2024 vorgezogen. Die neuen Monate
// wurden still brutto. Liegt der neue Beginn vor der frühesten gespeicherten Option, fragt das Formular erneut (Pflicht),
// und „netto“ gilt nur für die neuen Monate.
describe('vorgezogener Beginn der Option (Durchsicht M1)', () => {
  const stored = vatFormOf({ vat: [opted('2025-01', { amountsBasis: 'net' })], vatConfirmations: [{ year: 2026, answer: 'yes', areaM2: null, confirmedOn: '2026-01-05' }] }, 2026)
  const earlier = { ...stored, from: '07.2024' }
  it('fragt erneut, nur wenn der Beginn vor der gespeicherten Option liegt', () => {
    expect(vatQuestions(earlier, { unitKind: 'gewerbe', issuedAfter: null, start: '2024-01-01' })).toContain('entered')
    expect(vatQuestions(stored, { unitKind: 'gewerbe', issuedAfter: null, start: '2024-01-01' })).not.toContain('entered')
    expect(vatQuestions({ ...stored, from: '03.2025' }, { unitKind: 'gewerbe', issuedAfter: null, start: '2024-01-01' })).not.toContain('entered')
    const r = vatBody(earlier, '2024-01-01', '2026-12-06')
    expect('problems' in r && r.problems.map((p) => p.field)).toEqual(['vatEntered'])
  })
  it('„netto“ gilt für die neuen Monate, die gespeicherten bleiben', () => {
    const net = vatBody({ ...earlier, entered: 'net' }, '2024-01-01', '2026-12-06')
    if (!('body' in net)) throw new Error('Rumpf fehlt')
    expect(net.body.vat?.map((s) => [s.from, s.amountsBasis])).toEqual([['2024-07', 'net'], ['2025-01', 'net']])
    expect(net.body.vatEnteredNet).toBe(true)
    const gross = vatBody({ ...earlier, entered: 'gross' }, '2024-01-01', '2026-12-06')
    if (!('body' in gross)) throw new Error('Rumpf fehlt')
    expect(gross.body.vat?.map((s) => [s.from, s.amountsBasis])).toEqual([['2024-07', 'gross'], ['2025-01', 'net']])
    // Gespeichert brutto, vorgezogen mit „netto“: nur die neuen Monate netto.
    const g = { ...vatFormOf({ vat: [opted('2025-01', { amountsBasis: 'gross' })], vatConfirmations: [{ year: 2026, answer: 'yes', areaM2: null, confirmedOn: '2026-01-05' }] }, 2026), from: '07.2024', entered: 'net' as const }
    const r = vatBody(g, '2024-01-01', '2026-12-06')
    if (!('body' in r)) throw new Error('Rumpf fehlt')
    expect(r.body.vat?.map((s) => [s.from, s.amountsBasis])).toEqual([['2024-07', 'net'], ['2025-01', 'gross']])
  })
})

// Durchsicht S1: Die Frage nach netto oder brutto stand ohne Vorschau, mit einem Hinweis, der „meist netto“ nahelegte. Am
// Feld stehen jetzt die eigenen Beträge in beiden Lesarten (Satz des Beginnmonats) und, wenn der Beginn vergangen ist,
// der Zeitraum, für den die Antwort rückwirkend gilt.
describe('Vorschau zu netto oder brutto (Durchsicht S1)', () => {
  const f = { ...vatFormOf(none, 2026), agreed: 'yes' as const, onTop: 'yes' as const, from: '01.2020' }
  const amounts = { baseRents: [{ from: '', amount: '1.450,00' }], prepayments: [{ from: '', amount: '380,00' }] }
  it('nennt beide Lesarten und den rückwirkenden Zeitraum', async () => {
    const { enteredReadings, VAT_ENTERED_HINT } = await import('./vatForm')
    expect(VAT_ENTERED_HINT).not.toMatch(/[Mm]eist/)
    const lines = enteredReadings(f, { start: '2019-03-01', today: '2026-12-07', ...amounts })
    expect(lines).toEqual([
      `Kaltmiete netto gelesen: ${euro(145000)} + 19 % = ${euro(172550)} im Monat; brutto gelesen: ${euro(145000)}, darin ${euro(23151)} Umsatzsteuer.`,
      `Vorauszahlung netto gelesen: ${euro(38000)} + 19 % = ${euro(45220)} im Monat; brutto gelesen: ${euro(38000)}, darin ${euro(6067)} Umsatzsteuer.`,
      'Die Antwort gilt rückwirkend für 01.2020 bis heute.',
    ])
    // Beginn in der Zukunft: kein Zeitraum; ohne Vorauszahlung keine Zeile dazu.
    expect(enteredReadings({ ...f, from: '03.2027' }, { start: '2019-03-01', today: '2026-12-07', baseRents: amounts.baseRents, prepayments: [] })).toHaveLength(1)
  })
})

// #890: Stellplatz mit Umsatzsteuer. Die Vermietung von Stellplätzen ist steuerpflichtig (§ 4 Nr. 12 Satz 2 UStG), außer
// als Nebenleistung zu einer steuerfreien Vermietung an denselben Mieter in der Nähe (Abschnitt 4.12.2 Abs. 3 UStAE).
// Gefragt wird an einer Einheit der Art Stellplatz; „Ja“ schreibt eine Stufe `parking`, ohne Frage nach der Nutzung.
describe('Stellplatz mit Umsatzsteuer (#890)', () => {
  const parking = (from: string, extra: Partial<TenancyVatStep> = {}): TenancyVatStep => opted(from, { treatment: 'parking', ...extra })
  it('fragt an einem Stellplatz nach der Umsatzsteuer, ohne Antwort geht nichts mit', () => {
    expect(vatQuestions(vatFormOf(none, 2026), { unitKind: 'stellplatz', issuedAfter: null })).toEqual(['agreed'])
    expect(vatBody(vatFormOf(none, 2026), '2026-01-01', '2026-12-06', null, 'stellplatz')).toEqual({ body: {} })
    expect(vatModeOf(vatFormOf(none, 2026), 'stellplatz')).toBe('parking')
    expect(vatModeOf(vatFormOf(none, 2026), 'gewerbe')).toBe('opted')
    expect(vatQuestions(vatFormOf(none, 2026), { unitKind: 'lager', issuedAfter: null })).toEqual([])
  })
  it('„Ja“ fragt Zuschlag, netto oder brutto, Ende und Rechnung, nicht die Nutzung nach § 9 Abs. 2 UStG', () => {
    const f = { ...vatFormOf(none, 2026), agreed: 'yes' as const, onTop: 'yes' as const }
    expect(vatQuestions(f, { unitKind: 'stellplatz', issuedAfter: null })).toEqual(['agreed', 'onTop', 'entered', 'until', 'prepaymentInvoiced'])
  })
  it('„Ja“ schreibt eine Stufe parking ab Monat, netto eingetragen erklärt der Rumpf', () => {
    const f = { ...vatFormOf(none, 2026), agreed: 'yes' as const, from: '03.2026', onTop: 'yes' as const, entered: 'net' as const }
    const r = vatBody(f, '2026-01-01', '2026-12-06', null, 'stellplatz')
    if (!('body' in r)) throw new Error(JSON.stringify(r))
    expect(r.body.vat?.map((s) => [s.from, s.treatment, s.amountsBasis])).toEqual([['2026-03', 'parking', 'net']])
    expect(r.body.vatEnteredNet).toBe(true)
    expect(r.body.vatConfirmations).toBeNull()
  })
  it('liest die gespeicherte Stufe zurück, auch an einer Einheit ohne Art; Auswahlfelder zeigen den gespeicherten Wert', () => {
    const f = vatFormOf({ vat: [parking('2026-01', { onTop: 'no' }), parking('2027-01', { treatment: 'exempt', onTop: 'no', endReason: 'contractEnd' })] }, 2026)
    expect(f).toMatchObject({ agreed: 'yes', from: '01.2026', onTop: 'no', until: '01.2027', endReason: 'contractEnd' })
    // Durchsicht M1: Gespeichert, die Einheit ist aber (noch) kein Stellplatz: eigener Zustand mit Hinweis und Ende.
    expect(vatModeOf(f, null)).toBe('parkingElsewhere')
    expect(vatModeOf(f, 'gewerbe')).toBe('parkingElsewhere')
    expect(vatModeOf(f, 'stellplatz')).toBe('parking')
    expect(vatQuestions(f, { unitKind: null, issuedAfter: null })).not.toContain('usage')
    expect(VAT_PARKING_OPTIONS.map((o) => o.value)).toContain(f.agreed)
    expect(VAT_PARKING_END_REASON_OPTIONS.map((o) => o.value)).toContain(f.endReason)
    // Gespeichert wird wieder parking, auch ohne übergebene Art.
    const r = vatBody(f, '2026-01-01', '2026-12-06')
    if (!('body' in r)) throw new Error(JSON.stringify(r))
    expect(r.body.vat?.map((s) => [s.from, s.treatment])).toEqual([['2026-01', 'parking'], ['2027-01', 'exempt']])
  })
  it('Bestätigungen der Nutzung eines früheren Stands bleiben unverändert', () => {
    const confirmation = { year: 2026, answer: 'yes' as const, areaM2: null, confirmedOn: '2026-01-05' }
    const f = vatFormOf({ vat: [parking('2026-01')], vatConfirmations: [confirmation] }, 2026)
    const r = vatBody(f, '2026-01-01', '2026-12-06')
    if (!('body' in r)) throw new Error(JSON.stringify(r))
    expect(r.body.vatConfirmations).toEqual([confirmation])
  })
  it('gespeicherter Stellplatz: keine erneute Frage nach netto oder brutto', () => {
    const f = vatFormOf({ vat: [parking('2026-01', { amountsBasis: 'gross' })] }, 2026)
    expect(vatQuestions(f, { unitKind: 'stellplatz', issuedAfter: null })).not.toContain('entered')
  })
  it('Texte: Nebenleistung und § 4 Nr. 12 Satz 2 UStG, keine Option nötig, Kleinunternehmer ohne Steuer', () => {
    expect(VAT_PARKING_LABEL).toMatch(/Stellplatz/)
    const [no, yes] = VAT_PARKING_OPTIONS
    expect(no?.label).toMatch(/Wohnung/)
    expect(yes?.label).toMatch(/^Ja, ab Monat/)
    // Durchsicht K3: kurze Antworten, die Erklärung steht im Hinweis.
    for (const o of [...VAT_PARKING_OPTIONS, ...VAT_PARKING_END_REASON_OPTIONS, ...VAT_PARKING_LOST_REASON_OPTIONS]) expect(o.label.length, o.label).toBeLessThanOrEqual(60)
    expect(VAT_PARKING_NO_HINT).toMatch(/unmittelbarer Nähe/)
    // Nachprüfung 2: derselbe Satz nicht zweimal.
    expect(VAT_PARKING_NO_HINT.match(/derselbe Mieter/g)?.length).toBe(1)
    expect(VAT_PARKING_NO_HINT).toMatch(/4\.12\.2 Abs\. 3 UStAE/)
    // Durchsicht S1: Das Ende nennt § 15a wie bei der Option.
    expect(VAT_PARKING_END_REASON_HINTS.usageLeft).toMatch(/§ 15a UStG/)
    expect(VAT_PARKING_YES_HINT).toMatch(/§ 4 Nr\. 12 Satz 2 UStG/)
    expect(VAT_PARKING_YES_HINT).toMatch(/Option/)
    expect(VAT_PARKING_YES_HINT).toMatch(/§ 19 UStG/)
  })
})

// Durchsicht M1 und K2: gespeicherte Stufe parking an einer Einheit, die kein Stellplatz ist, und ein gespeichertes Ende mit
// einem Grund, den die Liste des Stellplatzes nicht anbietet.
describe('Stellplatz mit Umsatzsteuer an anderer Art (#890, Durchsicht)', () => {
  const parking = (from: string, extra: Partial<TenancyVatStep> = {}): TenancyVatStep => opted(from, { treatment: 'parking', ...extra })
  it('fragt Vereinbarung und Ende, nicht Zuschlag; „Nein“ lässt die Frage stehen', () => {
    const f = vatFormOf({ vat: [parking('2026-01')] }, 2026)
    expect(vatQuestions(f, { unitKind: 'wohnung', issuedAfter: null })).toEqual(['agreed', 'until'])
    expect(vatQuestions({ ...f, agreed: 'no' }, { unitKind: 'wohnung', issuedAfter: null })).toEqual(['agreed'])
  })
  it('das Ende geht als Stufe steuerfrei mit, die Stufe bleibt parking', () => {
    const f = { ...vatFormOf({ vat: [parking('2026-01')] }, 2026), until: '07.2026', endReason: 'usageLeft' as const }
    const r = vatBody(f, '2026-01-01', '2026-12-13', null, 'wohnung')
    if (!('body' in r)) throw new Error(JSON.stringify(r))
    expect(r.body.vat?.map((s) => [s.from, s.treatment, s.endReason])).toEqual([['2026-01', 'parking', null], ['2026-07', 'exempt', 'usageLeft']])
  })
  it('ein gespeichertes Ende mit fremdem Grund bleibt sichtbar und steht in den Optionen', () => {
    const f = vatFormOf({ vat: [parking('2026-01'), parking('2027-01', { treatment: 'exempt', onTop: 'no', endReason: 'withdrawn', consentOn: '2027-02-01' })] }, 2026)
    expect(f).toMatchObject({ until: '01.2027', endReason: 'withdrawn' })
    expect(parkingEndReasonOptions('withdrawn').map((o) => o.value)).toContain('withdrawn')
    expect(parkingEndReasonOptions('usageLeft')).toEqual(VAT_PARKING_END_REASON_OPTIONS)
  })
})
