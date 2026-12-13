// @vitest-environment jsdom
// Frage 11 in den Stammdaten (Durchsicht Recht S1-7, R1): Mit einer ausgestellten Rechnung für die Zeit nach dem Ende
// fragt das Formular nach dem Grund und dem Tag der Zustimmung; die Auswahl zeigt den gespeicherten Grund.
import { afterEach, expect, test } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { TenancyVatStep } from '../types'
import { issuedAfterOf, lostTaxOf, vatBody, vatEndReasonLabel, vatFormOf, vatLostReasonLabel, vatStoredLostReasonLabel, vatUsageLabel, VAT_CONSENT_LABEL, VAT_PARKING_END_REASON_OPTIONS, VAT_PARKING_LABEL, VAT_PARKING_NO_HINT, VAT_PARKING_OPTIONS, VAT_PARKING_YES_HINT, VAT_PARKING_ELSEWHERE, VAT_ON_TOP_LABEL, VAT_UNTIL_LABEL, type VatForm } from '../vatForm'
import VatTenancyFields from './VatTenancyFields'

afterEach(cleanup)

const step = (from: string, extra: Partial<TenancyVatStep>): TenancyVatStep => ({ from, treatment: 'opted', onTop: 'yes', amountsBasis: 'net', optedAreaM2: null, endReason: null, consentOn: null, ...extra })
const invoice = { number: 'ABCD-B-2025-EFGH-20270101120000', kind: 'B' as const, periodStart: '2025-01-01', periodEnd: '2025-12-31', outputVatCents: 43700 }

test('gespeicherter Grund „zurückgenommen“ und Tag der Zustimmung stehen sichtbar im Formular', () => {
  const form = vatFormOf({ vat: [step('2024-01', {}), step('2025-01', { treatment: 'exempt', onTop: 'no', endReason: 'withdrawn', consentOn: '2027-09-01' })] }, 2025)
  render(<VatTenancyFields form={form} onChange={() => {}} unitKind="gewerbe" issuedAfter={issuedAfterOf([invoice], form.until)} start="2024-01-01" today="2027-10-01" field={(f) => ({ id: f, onFix: () => {} })} />)
  expect((screen.getByLabelText(vatEndReasonLabel(form.until)) as HTMLSelectElement).value).toBe('withdrawn')
  expect((screen.getByLabelText(VAT_CONSENT_LABEL) as HTMLInputElement).value).toBe('2027-09-01')
  for (const s of screen.getAllByRole('combobox') as HTMLSelectElement[]) expect([...s.options].some((o) => o.value === s.value)).toBe(true)
})

test('Ende ohne Grund mit ausgestellter Rechnung: Frage 11 erscheint mit „Bitte wählen“', () => {
  const form = vatFormOf({ vat: [step('2024-01', {}), step('2025-01', { treatment: 'exempt', onTop: 'no' })] }, 2025)
  render(<VatTenancyFields form={form} onChange={() => {}} unitKind="gewerbe" issuedAfter={issuedAfterOf([invoice], form.until)} start="2024-01-01" today="2027-10-01" field={(f) => ({ id: f, onFix: () => {} })} />)
  expect((screen.getByLabelText(vatEndReasonLabel(form.until)) as HTMLSelectElement).value).toBe('')
})

test('N2: Beginn verschoben, Rechnung wies Januar bis Juni Steuer aus: Frage nach dem Grund mit „falsch eingetragen“', () => {
  const months = Array.from({ length: 12 }, (_, i) => `2025-${String(i + 1).padStart(2, '0')}`)
  const form = { ...vatFormOf({ vat: [step('2025-07', {})] }, 2025), lostReason: 'misentered' as const }
  const lost = lostTaxOf([{ ...invoice, taxMonths: months }], form, '2024-01-01')
  render(<VatTenancyFields form={form} onChange={() => {}} unitKind="gewerbe" issuedAfter={null} lost={lost} start="2024-01-01" today="2027-10-01" field={(f) => ({ id: f, onFix: () => {} })} />)
  const select = screen.getByLabelText(vatLostReasonLabel('2025-01')) as HTMLSelectElement
  expect(select.value).toBe('misentered')
  expect([...select.options].map((o) => o.text)).toContain('Falsch eingetragen: Die Option bestand in diesen Monaten nie')
  expect(screen.getByLabelText(VAT_CONSENT_LABEL)).toBeTruthy()
})

// Durchsicht F4: Die gespeicherte Stufe mit Grund geht beim Speichern mit (B2), auch ohne geladenes Archiv oder nach der K.
// Dann muss sie auch sichtbar und änderbar sein: Grund und Tag der Zustimmung stehen da, „Bitte wählen“ entfernt sie.
test('gespeicherte Stufe mit Grund ohne Archiv: Grund und Tag sichtbar, „Bitte wählen“ entfernt die Stufe', () => {
  const stored = step('2025-01', { treatment: 'exempt', onTop: 'no', endReason: 'misentered', consentOn: '2027-09-01' })
  const form = vatFormOf({ vat: [stored, step('2025-07', {})] }, 2025)
  let changed = form
  render(<VatTenancyFields form={form} onChange={(next) => { changed = next }} unitKind="gewerbe" issuedAfter={null} lost={null} start="2024-01-01" today="2027-10-01" field={(f) => ({ id: f, onFix: () => {} })} />)
  // Durchsicht 5: ohne geladene Rechnung ohne den Nebensatz „obwohl eine Rechnung sie ausweist“.
  const select = screen.getByLabelText(vatStoredLostReasonLabel('2025-01')) as HTMLSelectElement
  expect(select.value).toBe('misentered')
  expect([...select.options].some((o) => o.value === select.value)).toBe(true)
  expect((screen.getByLabelText(VAT_CONSENT_LABEL) as HTMLInputElement).value).toBe('2027-09-01')
  fireEvent.change(select, { target: { value: '' } })
  expect(changed.lostReason).toBe('')
  const saved = vatBody(changed, '2024-01-01', '2027-10-01')
  const vat = 'body' in saved ? saved.body.vat ?? [] : expect.fail(JSON.stringify(saved))
  expect(vat.some((s) => s.from === '2025-01')).toBe(false)
})

// Durchsicht 4: Rückt der Beginn auf oder vor den Monat der gespeicherten Stufe, verwirft das Speichern sie (`lostStep`). Dann
// zeigt das Formular die Frage nicht mehr; liegt sie nach dem Beginn, steht sie da und geht mit. Angezeigt wie gespeichert.
test('gespeicherte Stufe und Beginn: Frage nur, solange das Speichern die Stufe behält', () => {
  const stored = step('2025-01', { treatment: 'exempt', onTop: 'no', endReason: 'misentered', consentOn: '2027-09-01' })
  const base = vatFormOf({ vat: [stored, step('2025-07', {})] }, 2025)
  const show = (from: string) => {
    cleanup()
    const form = { ...base, from, entered: 'gross' as const }
    render(<VatTenancyFields form={form} onChange={() => {}} unitKind="gewerbe" issuedAfter={null} lost={null} start="2024-01-01" today="2027-10-01" field={(f) => ({ id: f, onFix: () => {} })} />)
    const saved = vatBody(form, '2024-01-01', '2027-10-01')
    const vat = 'body' in saved ? saved.body.vat ?? [] : expect.fail(JSON.stringify(saved))
    return { shown: screen.queryByLabelText(vatStoredLostReasonLabel('2025-01')) !== null, kept: vat.some((s) => s.from === '2025-01' && s.endReason === 'misentered') }
  }
  expect(show('07.2025')).toEqual({ shown: true, kept: true })
  expect(show('01.2025')).toEqual({ shown: false, kept: false })
  expect(show('12.2024')).toEqual({ shown: false, kept: false })
})

// Durchsicht 6: Eine Stufe „steuerfrei“ mit einem Grund, den die Frage nicht anbietet (Vertragsende, aus Import oder
// Wiederherstellen), ist keine gespeicherte Stufe der Frage: kein „Bitte wählen“, die Stufe bleibt beim Speichern unverändert.
test('Stufe mit Vertragsende vor der Option: keine Frage nach dem Grund, Stufe bleibt', () => {
  const ended = step('2025-01', { treatment: 'exempt', onTop: 'no', endReason: 'contractEnd' })
  const form = vatFormOf({ vat: [ended, step('2025-07', {})] }, 2025)
  expect(form.storedLostFrom ?? '').toBe('')
  render(<VatTenancyFields form={form} onChange={() => {}} unitKind="gewerbe" issuedAfter={null} lost={null} start="2024-01-01" today="2027-10-01" field={(f) => ({ id: f, onFix: () => {} })} />)
  expect(screen.queryByLabelText(vatStoredLostReasonLabel('2025-01'))).toBeNull()
  for (const s of screen.getAllByRole('combobox') as HTMLSelectElement[]) expect([...s.options].some((o) => o.value === s.value)).toBe(true)
  const saved = vatBody(form, '2024-01-01', '2027-10-01')
  const vat = 'body' in saved ? saved.body.vat ?? [] : expect.fail(JSON.stringify(saved))
  expect(vat).toContainEqual(ended)
})

// Praxistest 0.22: Beim ersten Eintragen der Option mit „kommt hinzu“ steht die Frage, wie die Beträge eingetragen sind;
// die Wahl „netto“ kommt im Formular an und zeigt, wie Mietfuchs rechnet.
test('erste Option mit Zuschlag: Frage netto oder brutto, sichtbar wie gespeichert', async () => {
  const { VAT_ENTERED_LABEL, VAT_ENTERED_NET } = await import('../vatForm')
  const form: VatForm = { ...vatFormOf({}, 2026), agreed: 'yes', onTop: 'yes' }
  let changed = form
  const { rerender } = render(<VatTenancyFields form={form} onChange={(next) => { changed = next }} unitKind="gewerbe" issuedAfter={null} start="2026-01-01" today="2026-12-07" field={(f) => ({ id: f, onFix: () => {} })} />)
  const select = screen.getByLabelText(VAT_ENTERED_LABEL, { exact: false }) as HTMLSelectElement
  expect(select.value).toBe('')
  fireEvent.change(select, { target: { value: 'net' } })
  expect(changed.entered).toBe('net')
  rerender(<VatTenancyFields form={changed} onChange={() => {}} unitKind="gewerbe" issuedAfter={null} start="2026-01-01" today="2026-12-07" field={(f) => ({ id: f, onFix: () => {} })} />)
  expect((screen.getByLabelText(VAT_ENTERED_LABEL, { exact: false }) as HTMLSelectElement).value).toBe('net')
  expect(screen.getByText(VAT_ENTERED_NET)).toBeTruthy()
})

// Durchsicht S1: Am Feld stehen die eigenen Beträge in beiden Lesarten und der rückwirkende Zeitraum.
test('netto oder brutto: Vorschau mit den eigenen Beträgen am Feld', () => {
  cleanup()
  const form: VatForm = { ...vatFormOf({}, 2026), agreed: 'yes', onTop: 'yes', from: '01.2020' }
  render(<VatTenancyFields form={form} onChange={() => {}} unitKind="gewerbe" issuedAfter={null} start="2019-03-01" today="2026-12-07"
    amounts={{ baseRents: [{ from: '', amount: '1.450,00' }], prepayments: [] }} field={(f) => ({ id: f, onFix: () => {} })} />)
  expect(screen.getByText(/Kaltmiete netto gelesen: 1\.450,00\s€ \+ 19 % = 1\.725,50\s€/)).toBeTruthy()
  expect(screen.getByText('Die Antwort gilt rückwirkend für 01.2020 bis heute.')).toBeTruthy()
})

// #890: Am Stellplatz fragt das Formular, ob er mit Umsatzsteuer vermietet wird; die Antworten nennen die Nebenleistung.
test('Stellplatz: Frage mit eigenen Antworten, gespeicherter Wert sichtbar, keine Frage nach der Nutzung', () => {
  const field = (f: string) => ({ id: f, onFix: () => {} })
  let changed: VatForm | null = null
  render(<VatTenancyFields form={vatFormOf({}, 2026)} onChange={(next) => { changed = next }} unitKind="stellplatz" issuedAfter={null} start="2026-01-01" today="2026-12-13" field={field} />)
  const select = screen.getByLabelText(VAT_PARKING_LABEL) as HTMLSelectElement
  expect(select.value).toBe('no')
  expect([...select.options].map((o) => o.text)).toEqual(VAT_PARKING_OPTIONS.map((o) => o.label))
  expect(screen.getByText(VAT_PARKING_NO_HINT)).toBeTruthy()
  fireEvent.change(select, { target: { value: 'yes' } })
  expect(changed).toMatchObject({ agreed: 'yes' })
  cleanup()
  const stored = vatFormOf({ vat: [step('2026-01', { treatment: 'parking', onTop: 'no' })] }, 2026)
  render(<VatTenancyFields form={stored} onChange={() => {}} unitKind="stellplatz" issuedAfter={null} start="2026-01-01" today="2026-12-13" field={field} />)
  expect((screen.getByLabelText(VAT_PARKING_LABEL) as HTMLSelectElement).value).toBe('yes')
  expect(screen.getByText(VAT_PARKING_YES_HINT)).toBeTruthy()
  expect(screen.queryByLabelText(vatUsageLabel(2026))).toBeNull()
  for (const s of screen.getAllByRole('combobox') as HTMLSelectElement[]) expect([...s.options].some((o) => o.value === s.value)).toBe(true)
})

test('Stellplatz: Ende mit Grund „gehört zu einer steuerfreien Vermietung“ steht sichtbar', () => {
  const form = vatFormOf({ vat: [step('2024-01', { treatment: 'parking' }), step('2025-01', { treatment: 'exempt', onTop: 'no', endReason: 'usageLeft' })] }, 2025)
  render(<VatTenancyFields form={form} onChange={() => {}} unitKind="stellplatz" issuedAfter={issuedAfterOf([invoice], form.until)} start="2024-01-01" today="2027-10-01" field={(f) => ({ id: f, onFix: () => {} })} />)
  const select = screen.getByLabelText(vatEndReasonLabel(form.until)) as HTMLSelectElement
  expect(select.value).toBe('usageLeft')
  expect([...select.options].map((o) => o.text)).toEqual(VAT_PARKING_END_REASON_OPTIONS.map((o) => o.label))
})

// Durchsicht M1: Stufe parking an einer Wohnung. Das Formular warnt und erlaubt, die Umsatzsteuer zu beenden.
test('Stellplatz mit Umsatzsteuer an einer Wohnung: Warnung, Ende möglich, kein Zuschlag', () => {
  const form = vatFormOf({ vat: [step('2026-01', { treatment: 'parking' })] }, 2026)
  render(<VatTenancyFields form={form} onChange={() => {}} unitKind="wohnung" issuedAfter={null} start="2026-01-01" today="2026-12-13" field={(f) => ({ id: f, onFix: () => {} })} />)
  expect(screen.getByText(VAT_PARKING_ELSEWHERE)).toBeTruthy()
  expect(screen.getAllByLabelText(VAT_UNTIL_LABEL).length).toBeGreaterThan(0)
  expect(screen.queryByLabelText(VAT_ON_TOP_LABEL)).toBeNull()
})

// Durchsicht K2: Ein gespeichertes Ende mit einem Grund, den die Liste des Stellplatzes nicht kennt, steht sichtbar da.
test('Stellplatz: gespeichertes Ende „Option zurückgenommen“ bleibt sichtbar', () => {
  const form = vatFormOf({ vat: [step('2024-01', { treatment: 'parking' }), step('2025-01', { treatment: 'exempt', onTop: 'no', endReason: 'withdrawn', consentOn: '2025-03-01' })] }, 2025)
  render(<VatTenancyFields form={form} onChange={() => {}} unitKind="stellplatz" issuedAfter={null} start="2024-01-01" today="2027-10-01" field={(f) => ({ id: f, onFix: () => {} })} />)
  const select = screen.getByLabelText(vatEndReasonLabel(form.until)) as HTMLSelectElement
  expect(select.value).toBe('withdrawn')
  expect([...select.options].some((o) => o.value === 'withdrawn')).toBe(true)
})

// #890, Nachprüfung 3: Stellplatz am Einzug, später per Staffel eine Wohnung: Warnung, Fragen wie am Stellplatz.
test('Stellplatz mit Umsatzsteuer, Einheit später keine Stellplatz-Einheit: Warnung', () => {
  const form = vatFormOf({ vat: [step('2026-01', { treatment: 'parking' })] }, 2026)
  render(<VatTenancyFields form={form} onChange={() => {}} unitKind="stellplatz" parkingKindLeft issuedAfter={null} start="2026-01-01" today="2026-12-13" field={(f) => ({ id: f, onFix: () => {} })} />)
  expect(screen.getByText(VAT_PARKING_ELSEWHERE)).toBeTruthy()
})
