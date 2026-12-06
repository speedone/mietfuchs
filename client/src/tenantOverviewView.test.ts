import { describe, expect, test } from 'vitest'
import { euro } from '../../shared/costItem.ts'
import { changeText, overviewView, partView, rowView, standText } from './tenantOverviewView'
import { resultText } from './settlementOverview'
import { announced, DRAFT, overview, part, settledRow } from './testing/tenantOverview'

describe('Ergebnis je Mieter, Ansicht', () => {
  test('Stand in Worten: Entwurf, abgeschlossen, versendet', () => {
    expect(standText(DRAFT)).toBe('Entwurf, noch nicht abgeschlossen')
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
    const v = rowView(announced(), 'k')
    if (!v.settled) return expect.fail('keine Abrechnung')
    expect(v.result).toBe(resultText(-12000))
    expect(v.result).toMatch(/^Nachzahlung /)
    expect([v.before, v.next, v.change, v.from]).toEqual([euro(4000), euro(6500), `Erhöhung um ${euro(2500)}`, 'Mai 2026'])
    expect(v.notes).toEqual([])
    expect(rowView(settledRow({ adjustment: 'noLetter', balanceCents: 8000 }), 'k')).toMatchObject({ result: resultText(8000), next: '-', notes: ['kein Anschreiben, keine Anpassung angekündigt'] })
    expect(rowView(settledRow({ balanceCents: 0 }), 'k')).toMatchObject({ result: 'ausgeglichen', notes: ['Brief kündigt keine Anpassung an'] })
  })

  test('ein beendetes Mietverhältnis nennt den Grund, ein Abschluss ohne „bisher“ den Vermerk', () => {
    expect(rowView(settledRow({ ended: true }), 'k')).toMatchObject({ notes: ['Mieter ausgezogen, der Brief kündigt keine Anpassung an'] })
    expect(rowView(announced({ beforeMonthlyCents: null, beforeMissing: true, changeMonthlyCents: null }), 'k')).toMatchObject({ before: '-', change: '-', next: euro(6500), notes: ['bisherige Vorauszahlung in diesem älteren Abschluss nicht gespeichert'] })
  })

  test('getrennte Vorauszahlung: der Teil der Heizung vorher und neu steht an der Zeile', () => {
    const v = rowView(announced({ heatingNewCents: 12500, heatingBeforeCents: 12000, heatingLabel: 'Heizung' }), 'k')
    expect(v.settled && v.notes).toEqual([`davon Heizung ${euro(12000)} bisher, ${euro(12500)} neu`])
  })

  test('Zeile der Heizkostenabrechnung nennt Anlage, Heizperiode und Stand; die Betriebskostenzeile „ohne Heizung“', () => {
    const heiz = rowView(settledRow({ kind: 'heating', plantName: 'Gas', periodLabel: '2024/2025', prepaymentScope: 'heating', state: { kind: 'sent', closedAt: '2026-02-01T00:00:00.000Z', sentAt: '2026-02-15' } }), 'k')
    expect(heiz).toMatchObject({ kind: 'heating', source: 'Heizkostenabrechnung Gas', periodNote: 'Heizperiode 2024/2025, versendet am 15.02.2026', prepaymentNote: 'nur Heizung' })
    expect(rowView(settledRow({ prepaymentScope: 'withoutHeating' }), 'k')).toMatchObject({ prepaymentNote: 'ohne Heizung', source: null, periodNote: null })
  })

  test('offene Abrechnung ohne Ergebnisreife: kein Betrag, kein Ergebnis, der Grund in Worten', () => {
    const laufend = rowView(settledRow({ caveat: 'running', balanceCents: 192000 }), 'k')
    expect(laufend).toMatchObject({ result: 'Zeitraum läuft noch', costs: '-', prepayments: '-', next: '-', change: '-' })
    expect(rowView(settledRow({ kind: 'heating', caveat: 'running', balanceCents: 108000 }), 'k')).toMatchObject({ result: 'Heizperiode läuft noch' })
    const ohne = rowView(announced({ caveat: 'noCosts', balanceCents: 108000 }), 'k')
    expect(ohne).toMatchObject({ result: 'noch keine Kosten erfasst', costs: '-', before: '-', next: '-' })
    expect(JSON.stringify(ohne)).not.toContain('Guthaben')
  })

  test('Zeile ohne Abrechnung nennt den Grund', () => {
    expect(rowView({ settled: false, tenancyId: 'u', tenantName: 'Pauschal Paula', unitName: 'DG', reasonCode: 'Pauschale', reason: 'Nebenkosten als Pauschale' }, 'k'))
      .toEqual({ settled: false, key: 'k', kind: 'none', tenant: 'Pauschal Paula', unit: 'DG', reason: 'ohne Abrechnung: Nebenkosten als Pauschale' })
  })

  test('Teil ohne Zeitraum im Jahr oder ohne Mietverhältnisse: ein Satz; ein Fehler am Objekt ist ein Satz, kein leerer Teil', () => {
    expect(partView(part('Haus Mai', [], { period: null }), 2030).empty).toBe('Für „Haus Mai“ beginnt im Jahr 2030 kein Abrechnungszeitraum, deshalb gibt es hier keine Abrechnung.')
    expect(partView(part('Haus', []), 2025).empty).toBe('Für „Haus“ gibt es im Zeitraum 2025 keine Mietverhältnisse und damit keine Abrechnung.')
    const kaputt = partView(part('Haus', [], { problems: ['Abrechnung „Haus“ (2025): kaputt'] }), 2025)
    expect(kaputt.empty).toBeNull()
    expect(kaputt.problems).toEqual(['Abrechnung „Haus“ (2025): kaputt'])
    expect(partView(part('Haus', [settledRow()], { deviation: 'Die heutige Rechnung ergäbe andere Beträge.' }), 2025).deviation).toBe('Die heutige Rechnung ergäbe andere Beträge.')
  })

  test('Summen: Betriebskosten und Heizkosten getrennt nur mit Heizkostenabrechnungen', () => {
    const op = settledRow({ balanceCents: -12000 })
    const heiz = settledRow({ kind: 'heating', balanceCents: 5000, plantName: 'Gas' })
    const nur = partView(part('A', [op]), 2025).sums
    expect([nur.operating, nur.heating]).toEqual([null, null])
    const beide = partView(part('A', [op, heiz]), 2025).sums
    expect(beide.balance).toBe(resultText(-7000))
    expect(beide.operating?.balance).toBe(resultText(-12000))
    expect(beide.heating?.balance).toBe(resultText(5000))
  })

  test('Kopf des Drucks: Vermieter, Objekt oder „alle Objekte“, Abrechnungsjahr, „Erstellt am“; Zwischensummen nur über mehrere Objekte', () => {
    const rows = [settledRow({ balanceCents: -12000 }), settledRow({ tenancyId: 't2', balanceCents: 5000 })]
    const one = overviewView(overview('property', [part('Haus Eins', rows)]), { landlord: 'Max Vermieter', propertyName: 'Haus Eins', today: '2026-03-10' })
    expect(one.head).toEqual([{ label: 'Vermieter', value: 'Max Vermieter' }, { label: 'Objekt', value: 'Haus Eins' }, { label: 'Abrechnungsjahr', value: '2025' }, { label: 'Erstellt am', value: '10.03.2026' }])
    expect(one.grouped).toBe(false)
    expect(one.sums).toMatchObject({ count: 2, credit: euro(5000), backPayment: euro(12000), balance: resultText(-7000) })
    const all = overviewView(overview('all', [part('Haus Eins', rows), part('Haus Zwei', rows)]), { landlord: '', propertyName: 'Haus Eins', today: '2026-03-10' })
    expect(all.head.map((h) => h.label)).toEqual(['Objekt', 'Abrechnungsjahr', 'Erstellt am'])
    expect(all.head[0]?.value).toBe('alle Objekte')
    expect(all.grouped).toBe(true)
    expect(all.title).toBe('Ergebnis je Mieter, alle Objekte 2025')
  })
})

// #760: Nimmt ein Fehler Kosten aus der Verteilung, die der Mieter getragen hätte, zeigt die Übersicht kein Ergebnis und keine
// Anpassung, sondern denselben Satz wie die Seite Abrechnung.
test('Nicht verteilte Kosten: „unvollständig“ statt Ergebnis, keine Beträge und keine Anpassung (#760)', () => {
  const v = rowView(settledRow({ caveat: 'undistributed', balanceCents: 240000 }), 'k')
  expect(v).toMatchObject({ result: 'unvollständig: Kosten noch nicht verteilt', costs: '-', prepayments: '-', before: '-', next: '-', change: '-', from: '-' })
})

test('#763: Stand des Postens einer abgeschlossenen Abrechnung in den Hinweisen der Zeile', () => {
  const plain = (s: string) => s.replace(/ | /g, ' ')
  const notesOf = (over: Parameters<typeof settledRow>[0]) => {
    const v = rowView(settledRow(over), 'k')
    return v.settled ? v.notes.map(plain) : []
  }
  expect(notesOf({ balanceCents: -30000, openBalanceCents: -20000 })).toContain('davon offen: 200,00 €')
  expect(notesOf({ balanceCents: -30000, openBalanceCents: 0 })).toContain('Nachzahlung beglichen')
  expect(notesOf({ balanceCents: 12000, openBalanceCents: 12000 })).toContain('davon noch zu erstatten: 120,00 €')
  expect(notesOf({ balanceCents: 12000, openBalanceCents: 0 })).toContain('Guthaben erstattet')
  expect(notesOf({ balanceCents: -30000 }).some((n) => /offen|beglichen/.test(n))).toBe(false)
  // Durchsicht B1: Eine zugeordnete Zahlung zählt ganz; nach dem Wiederöffnen mit kleinerem oder ohne Ergebnis wechselt
  // der Rest das Vorzeichen. Kein „davon“, das sich auf ein Ergebnis bezieht, dem der Rest nicht entstammt.
  expect(notesOf({ balanceCents: 5000, openBalanceCents: -6900 })).toContain('zu viel ausgezahlt, zurückzufordern: 69,00 €')
  expect(notesOf({ balanceCents: 0, openBalanceCents: -11900 })).toContain('zu viel ausgezahlt, zurückzufordern: 119,00 €')
  expect(notesOf({ balanceCents: -10000, openBalanceCents: 20000 })).toContain('noch zu erstatten: 200,00 €')
  expect(notesOf({ balanceCents: 0, openBalanceCents: 0 })).toContain('ausgeglichen')
  // Zweite Durchsicht, 6: Rest größer als das Ergebnis in derselben Richtung ist kein „davon“.
  expect(notesOf({ balanceCents: -10400, openBalanceCents: -22300 })).toContain('offen: 223,00 € (mit einer zugeordneten Auszahlung)')
  expect(notesOf({ balanceCents: 20000, openBalanceCents: 35000 })).toContain('noch zu erstatten: 350,00 €')
  // Abschließende Durchsicht K1: der Ausgleich mit dem Rückstand im Mietkonto, mit denselben Worten wie die offenen Posten.
  expect(notesOf({ balanceCents: 12000, openBalanceCents: 15000, openOffsetCents: 15000 }))
    .toContain('Der Betrag gleicht sich mit dem Rückstand im Mietkonto aus; nichts auszuzahlen, solange der Rückstand besteht.')
  expect(notesOf({ balanceCents: 12000, openBalanceCents: 15000, openOffsetCents: 5000 }))
    .toContain('50,00 € davon gleichen sich mit dem Rückstand im Mietkonto aus; auszuzahlen bleiben 100,00 €, solange der Rückstand besteht.')
})

// #762, Nachtrag Punkt 4: der Grund in der Zeile, wie die Tabelle der Seite Abrechnung (`endsBeforeNote`).
test('#762 Punkt 4: „Brief kündigt keine Anpassung an“ mit Grund bzw. Ende als Tatsache', () => {
  const base = settledRow({ adjustment: 'none' })
  const open = rowView({ ...base, endNote: { end: '2026-04-30', before: '2026-05' } }, 'k')
  expect(open.settled && open.notes).toEqual(['Brief kündigt keine Anpassung an: Mietverhältnis endet am 30.04.2026, vor Mai 2026'])
  const closed = rowView({ ...base, state: { kind: 'sent', closedAt: '2026-03-10T10:00:00.000Z', sentAt: '2026-03-10' }, endNote: { end: '2026-04-30', before: null } }, 'k')
  expect(closed.settled && closed.notes).toEqual(['Brief kündigt keine Anpassung an', 'Mietverhältnis endet laut Stammdaten am 30.04.2026'])
})
