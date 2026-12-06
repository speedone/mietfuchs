// @vitest-environment jsdom
// Frage 11 in den Stammdaten (Durchsicht Recht S1-7, R1): Mit einer ausgestellten Rechnung für die Zeit nach dem Ende
// fragt das Formular nach dem Grund und dem Tag der Zustimmung; die Auswahl zeigt den gespeicherten Grund.
import { afterEach, expect, test } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import type { TenancyVatStep } from '../types'
import { issuedAfterOf, vatEndReasonLabel, vatFormOf, VAT_CONSENT_LABEL } from '../vatForm'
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
