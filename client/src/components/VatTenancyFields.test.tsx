// @vitest-environment jsdom
// Frage 11 in den Stammdaten (Durchsicht Recht S1-7, R1): Mit einer ausgestellten Rechnung für die Zeit nach dem Ende
// fragt das Formular nach dem Grund und dem Tag der Zustimmung; die Auswahl zeigt den gespeicherten Grund.
import { afterEach, expect, test } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { TenancyVatStep } from '../types'
import { issuedAfterOf, lostTaxOf, vatBody, vatEndReasonLabel, vatFormOf, vatLostReasonLabel, VAT_CONSENT_LABEL } from '../vatForm'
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
  const select = screen.getByLabelText(vatLostReasonLabel('2025-01')) as HTMLSelectElement
  expect(select.value).toBe('misentered')
  expect([...select.options].some((o) => o.value === select.value)).toBe(true)
  expect((screen.getByLabelText(VAT_CONSENT_LABEL) as HTMLInputElement).value).toBe('2027-09-01')
  fireEvent.change(select, { target: { value: '' } })
  expect(changed.lostReason).toBe('')
  const saved = vatBody(changed, '2024-01-01', '2027-10-01')
  const vat = 'body' in saved ? saved.body.vat ?? [] : expect.fail(JSON.stringify(saved))
  expect(vat.some((s) => s.from === '2025-01')).toBe(false)
})
