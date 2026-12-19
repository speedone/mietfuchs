// Mehrere Kostenpositionen gemeinsam (#1012): was eine Aktion ändert, was außen vor bleibt, und die Rückfrage zum
// Löschen. Was die Seite daraus zeigt, prüft pages/kostenAuswahl.test.tsx.
import { describe, expect, test } from 'vitest'
import type { CostItem } from './types'
import { periodKey } from '../../shared/period.ts'
import { fmtEuro } from './api'
import { costItemMark } from '../../shared/costBulk.ts'
import {
  bulkDoneText, bulkRows, costDeleteQuestion, keyPlan, planSkipText, selectedPositionsText, taxYearPlan,
} from './costSelection'

const KEY = periodKey('2025-07')
const item = (id: string, patch: Partial<CostItem> = {}): CostItem => ({
  id, propertyId: 'p', period: KEY, category: 'Hauswart', description: `Position ${id}`, amountCents: 10000, key: 'area', ...patch,
})

describe('Umlageschlüssel', () => {
  test('nur passende Positionen werden geändert, die übrigen mit Grund genannt', () => {
    const a = item('a')
    const b = item('b', { key: 'direct', directUnitId: 'u', description: 'Wasser EG' })
    const c = item('c', { category: 'Heizung und Warmwasser', description: 'Heizöl' })
    const plan = keyPlan([a, b, c], [a, b, c])
    expect(plan.change.map((i) => i.id)).toEqual(['a'])
    expect(plan.skip.map((s) => s.item.id)).toEqual(['b', 'c'])
    expect(planSkipText(plan.skip)).toBe('2 Positionen bleiben außen vor: „Wasser EG“ (ihr Schlüssel braucht eigene Angaben wie Wohnung, Zähler oder Beträge); „Heizöl“ (Heizkosten verteilt die Heizkostenverordnung).')
    expect(planSkipText([])).toBe('')
  })

  test('eine Stromrechnung mit Abzug bleibt außen vor, auch wenn der Abzug nicht ausgewählt ist', () => {
    const general = item('g', { category: 'Beleuchtung/Allgemeinstrom', description: 'Strom' })
    const deduction = item('d', { category: 'Beleuchtung/Allgemeinstrom', operatingPower: 'deduction', operatingPowerGeneralId: 'g' })
    const plan = keyPlan([general], [general, deduction])
    expect(plan.change).toEqual([])
    expect(planSkipText(plan.skip)).toMatch(/^1 Position bleibt außen vor: „Strom“ \(aus ihr ist ein Abzug/)
  })

  test('mehr als fünf außen vor: die ersten fünf und der Rest als Zahl', () => {
    const list = Array.from({ length: 7 }, (_, n) => item(`x${n}`, { category: 'Nicht umlagefähig', description: `N${n}` }))
    expect(planSkipText(keyPlan(list, list).skip)).toBe('7 Positionen bleiben außen vor: „N0“, „N1“, „N2“, „N3“, „N4“ und 2 weitere (nicht umlagefähige Kosten und Rücklagen verteilt die Abrechnung nicht).')
  })
})

describe('Jahr der Zahlung', () => {
  test('nur Positionen des Zeitraums der Seite ohne Zahlungsdatum', () => {
    const a = item('a')
    const b = item('b', { paidOn: '2025-08-01', description: 'bezahlt' })
    const c = item('c', { period: periodKey('2025-05'), description: 'Heizperiode' })
    const plan = taxYearPlan([a, b, c], KEY, { startYear: 2025, endYear: 2026 }, 2026)
    expect(plan.change.map((i) => i.id)).toEqual(['a'])
    expect(plan.skip.map((s) => s.reason)).toEqual(['paidOn', 'otherPeriod'])
  })
})

describe('Rückfrage und Meldungen', () => {
  test('Löschen: Zahl, Summe, Namen und Folgen', () => {
    const q = costDeleteQuestion([item('a', { amountCents: 12345 }), item('b')], ['Die Anteile 2027 entfallen damit.'])
    expect(q.title).toBe('2 Kostenpositionen löschen?')
    expect(q.message).toBe(`„Position a“, „Position b“ (zusammen ${fmtEuro(22345)}) werden gelöscht. Die Anteile 2027 entfallen damit. Zurückholen können Sie sie im Verlauf mit einem Schritt.`)
    expect(costDeleteQuestion([item('a')], []).title).toBe('Kostenposition löschen?')
    const many = Array.from({ length: 8 }, (_, n) => item(`m${n}`))
    expect(costDeleteQuestion(many, []).message).toContain(`„Position m4“ und 3 weitere (zusammen ${fmtEuro(80000)})`)
  })

  test('Zahl der Auswahl und Meldung danach', () => {
    expect(selectedPositionsText(1)).toBe('1 Position ausgewählt')
    expect(selectedPositionsText(3)).toBe('3 Positionen ausgewählt')
    expect(bulkDoneText({ key: 'persons' }, 3)).toBe('3 Positionen auf „nach Personenzahl“ umgestellt.')
    expect(bulkDoneText({ taxYear: 2026 }, 1)).toBe('1 Position mit Jahr der Zahlung 2026 gespeichert.')
    expect(bulkDoneText('delete', 2)).toBe('2 Kostenpositionen gelöscht. Der Verlauf holt sie mit einem Schritt zurück.')
  })

  test('der Rumpf nennt je Position Kennung und Stand aus der Liste', () => {
    const a = item('a')
    expect(bulkRows([a])).toEqual([{ id: 'a', mark: costItemMark(a) }])
  })
})

describe('Durchsicht vor dem PR', () => {
  test('S4: der Stand ist kurz, auch bei langer Notiz', () => {
    const long = item('a', { note: 'x'.repeat(2000) })
    const [row] = bulkRows([long])
    expect(row?.mark.length).toBeLessThanOrEqual(16)
    expect(row?.mark).not.toBe(bulkRows([{ ...long, note: 'y' }])[0]?.mark)
  })
  test('K10: ohne Beleg verspricht die Rückfrage keinen', () => {
    expect(costDeleteQuestion([item('a'), item('b')], []).message).not.toMatch(/Beleg/)
    expect(costDeleteQuestion([item('a', { invoiceFile: 'r.pdf' }), item('b')], []).message).toMatch(/Der Beleg bleibt erhalten/)
    expect(costDeleteQuestion([item('a', { invoiceFile: 'r.pdf' }), item('b', { invoiceFile: 's.pdf' })], []).message).toMatch(/Die Belege bleiben erhalten/)
  })
})
