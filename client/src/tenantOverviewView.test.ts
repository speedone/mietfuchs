import { describe, expect, test } from 'vitest'
import { overviewOf, overviewPart, settledRow, type OverviewRow } from '../../shared/tenantOverview.ts'
import type { StatementLetter } from './types'
import { DEFAULT_LETTER_TEXTS, SAMPLE_LETTER_VALUES } from '../../shared/letter.ts'
import { euro } from '../../shared/costItem.ts'
import { changeText, overviewView, partView, rowView, standText } from './tenantOverviewView'
import { resultText } from './settlementOverview'

const st = (balanceCents: number, id = 't1') => ({ tenancyId: id, tenantName: 'Erika Mustermann', unitName: 'EG', periodStart: '2025-01-01', periodEnd: '2025-12-31', totalShareCents: 60000, prepaymentCents: 60000 + balanceCents, balanceCents })
const letter = (adjustment: StatementLetter['adjustment'], bisher: string, aufteilung = ''): StatementLetter => ({ texts: DEFAULT_LETTER_TEXTS, adjustment, values: { ...SAMPLE_LETTER_VALUES, Datum: '', AnzahlBelege: '', VorauszahlungBisher: bisher, Aufteilung: aufteilung } })
const period = { key: '2025-01', from: '2025-01-01', to: '2025-12-31', label: '2025' }

describe('Ergebnis je Mieter, Ansicht', () => {
  test('Stand in Worten: Entwurf, abgeschlossen, versendet', () => {
    expect(standText({ kind: 'draft' })).toBe('Entwurf, noch nicht abgeschlossen')
    expect(standText({ kind: 'closed', closedAt: '2026-02-01T10:00:00.000Z' })).toBe('abgeschlossen am 01.02.2026, noch nicht versendet')
    expect(standText({ kind: 'sent', closedAt: '2026-02-01T10:00:00.000Z', sentAt: '2026-02-15' })).toBe('abgeschlossen am 01.02.2026, versendet am 15.02.2026')
  })

  test('Änderung der Vorauszahlung nie nur mit Vorzeichen', () => {
    expect(changeText(2500)).toBe(`Erhöhung um ${euro(2500)}`)
    expect(changeText(-1000)).toBe(`Senkung um ${euro(1000)}`)
    expect(changeText(0)).toBe('keine Änderung')
    expect(changeText(null)).toBe('-')
  })

  test('Zeile mit Abrechnung: Ergebnis über resultText der Seite, bisher, neu, Änderung und Monat', () => {
    const row = settledRow(st(-12000), letter({ mode: 'custom', newCents: 6500, from: '2026-05' }, euro(4000)))
    const v = rowView(row, 'k')
    if (!v.settled) return expect.fail('keine Abrechnung')
    expect(v.result).toBe(resultText(-12000))
    expect(v.result).toMatch(/^Nachzahlung /)
    expect([v.before, v.next, v.change, v.from]).toEqual([euro(4000), euro(6500), `Erhöhung um ${euro(2500)}`, 'Mai 2026'])
    expect(v.notes).toEqual([])
    expect(rowView(settledRow(st(8000), undefined), 'k')).toMatchObject({ result: resultText(8000), next: '-', notes: ['kein Anschreiben, keine Anpassung angekündigt'] })
    expect(rowView(settledRow(st(0), letter({ mode: 'none', newCents: null }, euro(4000))), 'k')).toMatchObject({ result: 'ausgeglichen', before: euro(4000), notes: ['Brief kündigt keine Anpassung an'] })
  })

  test('getrennte Vorauszahlung: der Satz des Briefs mit beiden Teilen steht an der Zeile', () => {
    const satz = 'Davon entfallen 125,00 € auf Heizung und Warmwasser (bisher 120,00 €) und 217,00 € auf die übrigen Nebenkosten (bisher 180,00 €).'
    const v = rowView(settledRow(st(-5000), letter({ mode: 'suggestion', newCents: 34200, from: '2026-05', heatingCents: 12500 }, euro(30000), satz)), 'k')
    expect(v.settled && v.notes).toEqual([satz])
  })

  test('Zeile ohne Abrechnung nennt den Grund', () => {
    const v = rowView({ settled: false, tenancyId: 'u', tenantName: 'Pauschal Paula', unitName: 'DG', reason: 'Nebenkosten als Pauschale' }, 'k')
    expect(v).toEqual({ settled: false, key: 'k', tenant: 'Pauschal Paula', unit: 'DG', reason: 'ohne Abrechnung: Nebenkosten als Pauschale' })
  })

  test('Teil ohne Zeitraum im Jahr oder ohne Mietverhältnisse: ein Satz, kein Fehler', () => {
    const none = partView(overviewPart({ id: 'p', name: 'Haus Mai' }, null, { kind: 'draft' }, []), 2030)
    expect(none.empty).toBe('Für „Haus Mai“ beginnt im Jahr 2030 kein Abrechnungszeitraum, deshalb gibt es hier keine Abrechnung.')
    const leer = partView(overviewPart({ id: 'p', name: 'Haus' }, period, { kind: 'draft' }, []), 2025)
    expect(leer.empty).toBe('Für „Haus“ gibt es im Zeitraum 2025 keine Mietverhältnisse und damit keine Abrechnung.')
    expect(partView(overviewPart({ id: 'p', name: 'Haus' }, period, { kind: 'draft' }, [settledRow(st(100), undefined)]), 2025).empty).toBeNull()
  })

  test('Kopf des Drucks: Vermieter, Objekt oder „alle Objekte“, Abrechnungsjahr, Stand; Zwischensummen nur über mehrere Objekte', () => {
    const rows: OverviewRow[] = [settledRow(st(-12000), undefined), settledRow(st(5000, 't2'), undefined)]
    const one = overviewOf('property', 2025, [overviewPart({ id: 'p1', name: 'Haus Eins' }, period, { kind: 'draft' }, rows)])
    const v = overviewView(one, { landlord: 'Max Vermieter', propertyName: 'Haus Eins', today: '2026-03-10' })
    expect(v.head).toEqual([{ label: 'Vermieter', value: 'Max Vermieter' }, { label: 'Objekt', value: 'Haus Eins' }, { label: 'Abrechnungsjahr', value: '2025' }, { label: 'Stand', value: '10.03.2026' }])
    expect(v.grouped).toBe(false)
    expect(v.sums).toMatchObject({ count: 2, credit: euro(5000), backPayment: euro(12000), balance: resultText(-7000) })
    const all = overviewOf('all', 2025, [overviewPart({ id: 'p1', name: 'Haus Eins' }, period, { kind: 'draft' }, rows), overviewPart({ id: 'p2', name: 'Haus Zwei' }, period, { kind: 'draft' }, rows)])
    const va = overviewView(all, { landlord: '', propertyName: 'Haus Eins', today: '2026-03-10' })
    expect(va.head.map((h) => h.label)).toEqual(['Objekt', 'Abrechnungsjahr', 'Stand'])
    expect(va.head[0]?.value).toBe('alle Objekte')
    expect(va.grouped).toBe(true)
    expect(va.title).toBe('Ergebnis je Mieter, alle Objekte 2025')
  })
})
