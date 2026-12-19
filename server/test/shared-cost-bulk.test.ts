// Mehrere Kostenpositionen gemeinsam ändern (#1012, Entwurf 2026-12-19-kosten-mehrfachauswahl-design.md): welche
// Positionen eine gemeinsame Änderung zulassen. Server und Seite fragen dieselbe Regel (shared/costBulk.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { CostItem } from '../../shared/types.ts'
import { periodKey } from '../../shared/period.ts'
import { deductionSources, keyBlocker, skipReasonText, taxYearBlocker } from '../../shared/costBulk.ts'

const item = (patch: Partial<CostItem> = {}): CostItem => ({
  id: 'c1', propertyId: 'p1', period: periodKey('2025-07'), category: 'Hauswart', description: 'Hauswart', amountCents: 10000, key: 'area', ...patch,
})

test('Umlageschlüssel: nur zwischen Fläche, Personen und Einheiten, nur umlagefähig', () => {
  assert.equal(keyBlocker(item()), null)
  assert.equal(keyBlocker(item({ key: 'persons', participantUnitIds: ['u1'] })), null, 'Teilnehmer bleiben stehen')
  assert.equal(keyBlocker(item({ key: 'units', commercialShare: { mode: 'percent', basisPoints: 2000 } })), null)
  assert.equal(keyBlocker(item({ key: 'direct', directUnitId: 'u1' })), 'ownKey')
  for (const key of ['meter', 'custom', 'external', 'amounts', 'devices', 'heatingSystem'] as const) assert.equal(keyBlocker(item({ key })), 'ownKey', key)
  assert.equal(keyBlocker(item({ category: 'Heizung und Warmwasser' })), 'heating')
  assert.equal(keyBlocker(item({ category: 'Nicht umlagefähig' })), 'notAllocable')
  assert.equal(keyBlocker(item({ category: 'Zuführung Erhaltungsrücklage' })), 'notAllocable')
  assert.equal(keyBlocker(item({ category: 'Entnahme Erhaltungsrücklage' })), 'notAllocable')
  assert.equal(keyBlocker(item({ category: 'Beleuchtung/Allgemeinstrom', operatingPower: 'included' })), 'operatingPower')
  assert.equal(keyBlocker(item({ operatingPower: 'deduction', operatingPowerItemId: 'x' })), 'operatingPower', 'ein Abzug')
  // Gegenprüfung M3: die Stromrechnung, aus der ein Abzug gerechnet ist
  const sources = deductionSources([item({ id: 'abzug', operatingPower: 'deduction', operatingPowerGeneralId: 'c1' })])
  assert.equal(keyBlocker(item({ category: 'Beleuchtung/Allgemeinstrom' }), sources), 'withDeduction')
  assert.equal(keyBlocker(item({ id: 'c2' }), sources), null)
  // Gegenprüfung S1: Teil einer aufgeteilten Rechnung
  assert.equal(keyBlocker(item({ sourceId: 's1' })), 'splitPart')
})

test('Jahr der Zahlung: nur über zwei Kalenderjahre, im Zeitraum, ohne Zahlungsdatum, Verteilung und Abzug', () => {
  const span = { startYear: 2025, endYear: 2026 }
  assert.equal(taxYearBlocker(item(), span, 2025), null)
  assert.equal(taxYearBlocker(item({ taxYear: 2025 }), span, 2026), null)
  assert.equal(taxYearBlocker(item(), null, 2025), 'oneYear')
  assert.equal(taxYearBlocker(item(), span, 2024), 'outsideSpan')
  assert.equal(taxYearBlocker(item({ paidOn: '2025-08-01' }), span, 2025), 'paidOn')
  assert.equal(taxYearBlocker(item({ category: 'Nicht umlagefähig', spreadYears: 3 }), span, 2025), 'spread')
  assert.equal(taxYearBlocker(item({ operatingPower: 'deduction' }), span, 2025), 'deduction')
  assert.equal(taxYearBlocker(item({ category: 'Zuführung Erhaltungsrücklage' }), span, 2025), 'reserve')
})

test('jeder Grund hat einen Satz', () => {
  for (const r of ['heating', 'notAllocable', 'ownKey', 'operatingPower', 'oneYear', 'outsideSpan', 'paidOn', 'spread', 'deduction', 'otherPeriod', 'withDeduction', 'splitPart', 'reserve'] as const) {
    assert.ok(skipReasonText(r).length > 10, r)
  }
})
