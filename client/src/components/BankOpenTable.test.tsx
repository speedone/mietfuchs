// @vitest-environment jsdom
// Offene Umsätze im Kontoauszug: Art und „Für Forderung“ nach der Richtung des Umsatzes (Integrationsdurchsicht 0.27.0,
// S1 und K4). Angezeigt wird, was gebucht wird: Der vorgeschlagene Wert steht in den Optionen.
import { afterEach, expect, test } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import BankOpenTable, { type BankClaimOption } from './BankOpenTable'
import { initialRow } from '../bankView'
import type { BankSuggestion, BankTransactionView } from '../types'

afterEach(cleanup)

const tx = (amountCents: number, suggestion: BankSuggestion | null): BankTransactionView => ({
  id: 'x', bookingDate: '2026-03-20', valueDate: null, amountCents, counterpartyName: 'Erika Beispiel', counterpartyIban: 'DE02120300000000202051',
  ultimatePartyName: null, purpose: 'Ueberweisung', reversal: false, setAside: null, openCents: amountCents, links: [], suggestion,
})
const CLAIMS: BankClaimOption[] = [
  { tenancyId: 't1', designation: 'kleinreparatur:offen', label: 'Kleinreparatur: Tür', openCents: 8000 },
  { tenancyId: 't1', designation: 'kleinreparatur:zuviel', label: 'Kleinreparatur: Hahn', openCents: -3000 },
]
const claimTarget = (designatedClaim: string): BankSuggestion => ({ tenancyId: 't1', target: { type: 'newPayment', kind: 'tenantClaim', designatedClaim }, light: 'yellow', reason: 'Betrag wie …' })
const show = (t: BankTransactionView) => render(
  <BankOpenTable rows={[initialRow(t)]} tenancies={[{ id: 't1', label: 'Erika Beispiel, EG' }]} claims={CLAIMS} problems={{}} busy={false} onChange={() => {}} onBook={() => {}} onUnlink={() => {}} />,
)
const select = (name: string): HTMLSelectElement => screen.getByRole('combobox', { name }) as HTMLSelectElement
const optionTexts = (el: HTMLSelectElement): string[] => [...el.options].map((o) => o.text.replace(/\u00a0/g, ' '))

test('Ausgang als Erstattung einer zu viel gezahlten Forderung: Art und Forderung wie vorgeschlagen, nur die zu viel gezahlte', () => {
  show(tx(-3000, claimTarget('kleinreparatur:zuviel')))
  const art = select('Art')
  expect(art.value).toBe('claim')
  expect(art.selectedOptions[0]?.text).toBe('Forderung: Erstattung des zu viel Gezahlten')
  const claim = select('Für Forderung')
  expect(claim.value).toBe('kleinreparatur:zuviel')
  expect(optionTexts(claim)).toEqual(['Bitte wählen', 'Kleinreparatur: Hahn (zu viel gezahlt, zu erstatten 30,00 €)'])
})

test('Eingang auf eine Forderung: nur die offenen zur Wahl, keine zu viel gezahlte', () => {
  show(tx(8000, claimTarget('kleinreparatur:offen')))
  const claim = select('Für Forderung')
  expect(claim.value).toBe('kleinreparatur:offen')
  expect(optionTexts(claim)).toEqual(['Bitte wählen', 'Kleinreparatur: Tür (offen 80,00 €)'])
})

test('Ausgang ohne Vorschlag: „Forderung“ steht zur Wahl, sobald das Mietverhältnis eine zu viel gezahlte hat', () => {
  show(tx(-3000, { tenancyId: 't1', target: { type: 'newPayment', kind: 'settlement' }, light: 'yellow', reason: 'Auszahlung …' }))
  expect([...select('Art').options].map((o) => o.value)).toContain('claim')
})
