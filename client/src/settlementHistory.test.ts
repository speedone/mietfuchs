import { describe, expect, test } from 'vitest'
import { deadlineView, historyView } from './settlementHistory'
import { fmtEuro } from './api'
import { dispatchOverview } from '../../shared/sentAt.ts'

describe('Frühere Abschlüsse (#56, Teil 2)', () => {
  test('je früherem Stand: wann abgeschlossen, versandt und wiedergeöffnet, und die Salden', () => {
    const v = historyView([{
      id: 'h1', closedAt: '2026-01-10T09:00:00.000Z', sentAt: '2026-01-12', reopenedAt: '2026-03-01T10:00:00.000Z',
      settlement: { totalCostsCents: 30000, landlord: { totalCents: 0, rows: [] }, statements: [{ tenancyId: 't', tenantName: 'Meier', unitName: 'EG', balanceCents: -5000 }] },
    }])
    expect(v).toEqual([{
      id: 'h1',
      head: 'Abgeschlossen am 10.01.2026, versandt am 12.01.2026, wiedergeöffnet am 01.03.2026',
      lines: [`Gesamtkosten ${fmtEuro(30000)}`, `Meier (EG): Nachzahlung ${fmtEuro(5000)}`],
    }])
  })

  test('ein früherer Stand, den diese Version nicht lesen kann, erscheint trotzdem mit seinen Daten', () => {
    const v = historyView([{ id: 'h2', closedAt: '2024-01-10T09:00:00.000Z', sentAt: null, reopenedAt: '2024-02-01T10:00:00.000Z', settlement: 'alt' }])
    expect(v[0]?.head).toBe('Abgeschlossen am 10.01.2024, nicht versandt, wiedergeöffnet am 01.02.2024')
    expect(v[0]?.lines).toEqual(['Den Inhalt dieses Standes kann diese Version nicht anzeigen.'])
  })
})

describe('Frist nach § 556 Abs. 3 BGB nach dem Wiederöffnen (#142)', () => {
  const heute = new Date('2026-10-01T12:00:00Z')
  const frueher = (sentAt: string | null, id = 'h') => ({ id, closedAt: '2026-01-10T09:00:00.000Z', sentAt, reopenedAt: '2026-03-01T10:00:00.000Z', settlement: {} })

  test('ohne Versand: die verbleibenden Tage wie bisher', () => {
    const v = deadlineView('2025', '2026-12-31', null, [], heute)
    expect(v.level).toBe('ok')
    expect(v.text).toBe('Abrechnungsfrist (§ 556 BGB): Die Abrechnung 2025 muss dem Mieter bis zum 31.12.2026 zugehen - noch 91 Tage.')
  })

  // #1599: „noch 1 Tage“
  test('am vorletzten Tag steht die Einzahl, auch nach einer früheren Fassung', () => {
    const dayBefore = new Date('2026-12-30T12:00:00Z')
    expect(deadlineView('2025', '2026-12-31', null, [], dayBefore).text).toMatch(/ zugehen - noch 1 Tag\.$/)
    expect(deadlineView('2025', '2026-12-31', null, [frueher('2026-01-12')], dayBefore).text).toMatch(/ zugehen - noch 1 Tag\.$/)
  })

  test('am letzten Tag steht „heute ist der letzte Tag“, nicht „noch 0 Tage“', () => {
    const lastDay = new Date('2026-12-31T12:00:00Z')
    expect(deadlineView('2025', '2026-12-31', null, [], lastDay).text).toMatch(/ muss dem Mieter bis zum 31\.12\.2026 zugehen - heute ist der letzte Tag\.$/)
    expect(deadlineView('2025', '2026-12-31', null, [frueher('2026-01-12')], lastDay).text).toMatch(/ zugehen - heute ist der letzte Tag\.$/)
    expect(deadlineView('2025', '2026-12-31', null, [], new Date('2027-01-01T12:00:00Z')).text).toMatch(/abgelaufen/)
  })

  test('versandt: rechtzeitig, aber es zählt der Zugang', () => {
    expect(deadlineView('2025', '2026-12-31', '2026-01-12', [], heute).text).toBe('Abrechnung 2025 am 12.01.2026 rechtzeitig versendet; für die Frist nach § 556 BGB (31.12.2026) zählt der Zugang.')
  })

  test('nach dem Wiederöffnen bleibt der frühere Versand sichtbar, statt dass die Frist neu zu laufen scheint', () => {
    const v = deadlineView('2025', '2026-12-31', null, [frueher('2026-01-12')], heute)
    expect(v.text).toContain('am 12.01.2026')
    expect(v.text).toMatch(/rechtzeitig versendet.*zählt der Zugang/)
    expect(v.text).toContain('bis zum 31.12.2026')
    expect(v.text).toContain('noch 91 Tage')
    expect(v.text).not.toMatch(/^Abrechnungsfrist/)
  })

  test('mehrere frühere Abschlüsse: es zählt der erste Versand', () => {
    const v = deadlineView('2025', '2026-12-31', null, [frueher('2026-05-02', 'h2'), frueher('2026-01-12', 'h1'), frueher(null, 'h0')], heute)
    expect(v.text).toContain('am 12.01.2026')
    expect(v.text).not.toContain('02.05.2026')
  })

  test('Frist abgelaufen, aber rechtzeitig versandt: kein Fehler, sondern der Hinweis auf die Berichtigung', () => {
    const v = deadlineView('2024', '2025-12-31', null, [frueher('2025-06-01')], heute)
    expect(v.level).toBe('notice')
    expect(v.text).toContain('am 01.06.2025')
    expect(v.text).toContain('abgelaufen')
    // § 556 Abs. 3 Satz 3 BGB lässt eine Ausnahme zu, wenn der Vermieter die Verspätung nicht zu vertreten hat.
    expect(v.text).toContain('kann in der Regel keine höhere Nachzahlung mehr fordern')
  })

  test('schon der frühere Versand lag nach Fristende: jede Nachforderung ist in der Regel ausgeschlossen', () => {
    const v = deadlineView('2024', '2025-12-31', null, [frueher('2026-02-01')], heute)
    expect(v.level).toBe('error')
    expect(v.text).toContain('am 01.02.2026')
    expect(v.text).toContain('Nachforderungen sind in der Regel ausgeschlossen')
    expect(v.text).not.toContain('höhere Nachzahlung')
  })

  test('Mai bis April: Bezeichnung und Frist kommen von der Abrechnung (#208)', () => {
    expect(deadlineView('2025/2026', '2027-04-30', null, [], heute).text)
      .toBe('Abrechnungsfrist (§ 556 BGB): Die Abrechnung 2025/2026 muss dem Mieter bis zum 30.04.2027 zugehen - noch 211 Tage.')
  })
})

// #760 (Durchsicht A2): „Gesamtkosten“ früherer Stände wie die Kachel (ohne Gegenbuchung der Überträge); ohne Zeilen des
// Vermieters heißt die Zahl „Rechnungen“.
test('Frühere Abschlüsse: Gesamtkosten wie die Kachel, ohne Zeilen des Vermieters „Rechnungen“ (#760)', () => {
  const plain = (s: string) => s.replace(/[  ]/g, ' ')
  const at = { id: 'h', closedAt: '2026-01-10T10:00:00Z', sentAt: null, reopenedAt: '2026-02-01T10:00:00Z' }
  const mit = historyView([{ ...at, settlement: { totalCostsCents: 342000, landlord: { totalCents: -30000, rows: [{ costItemId: 'stock:hp:2025-01', shareCents: -30000, landlordParts: [{ reason: 'fuelCarry', cents: -30000 }] }] }, statements: [] } }])
  expect(plain(JSON.stringify(mit))).toContain('Gesamtkosten 3.720,00 €')
  const ohne = historyView([{ ...at, settlement: { totalCostsCents: 342000, statements: [] } }])
  expect(plain(JSON.stringify(ohne))).toContain('Rechnungen 3.420,00 €')
})

describe('#316 Durchsicht S2: Frist bei einer Abrechnung nur für Gewerbe', () => {
  const heute = new Date(Date.UTC(2027, 1, 10))
  test('abgelaufen ist nur ein Anhalt, kein Fehler und kein „ausgeschlossen“', () => {
    const v = deadlineView('2025', '2026-12-31', null, [], heute, '2025-12-31', true)
    expect(v.level).toBe('notice')
    expect(v.text).toMatch(/Anhalt/)
    expect(v.text).toMatch(/XII ZR 22\/07/)
    expect(v.text).not.toMatch(/556|ausgeschlossen/)
  })
  test('versendet: kein Urteil über eine Frist nach § 556', () => {
    const v = deadlineView('2025', '2026-12-31', '2027-01-20', [], heute, '2025-12-31', true)
    expect(v.level).toBe('ok')
    expect(v.text).not.toMatch(/556|überschritten/)
  })
  test('ohne Angabe wie heute', () => {
    expect(deadlineView('2025', '2026-12-31', null, [], heute, '2025-12-31').text).toMatch(/ausgeschlossen/)
  })
})

describe('Versand je Mieter (#699)', () => {
  const heute = new Date('2026-12-01T12:00:00Z')
  const tenants = [{ tenancyId: 'a', tenantName: 'Adler', unitName: 'EG', balanceCents: 0 }, { tenancyId: 'b', tenantName: 'Berger', unitName: 'OG', balanceCents: 0 }]
  const sent = (sentAt: string | null, own?: string | null) => ({ sentAt, ...(own === undefined ? {} : { dispatches: [{ tenancyId: 'b', ownDate: true, sentAt: own, delivery: null }] }) })
  const view = (now: ReturnType<typeof sent>, before: ReturnType<typeof sent>[] = [], today = heute) =>
    deadlineView('2025', '2026-12-31', now.sentAt, before.map((b, i) => ({ id: `h${i}`, closedAt: '2026-01-10T09:00:00.000Z', reopenedAt: '2026-03-01T10:00:00.000Z', settlement: { statements: tenants }, ...b })), today, '2025-12-31', false, dispatchOverview(now, tenants))

  test('die Frist bleibt für den fehlenden Mieter offen und wird nach Ablauf zum Fehler', () => {
    const v = view(sent('2026-01-20', null))
    expect(v.level).toBe('notice')
    expect(v.text).toMatch(/^Noch nicht versendet an Berger\. Abrechnungsfrist .*31\.12\.2026/)
    expect(view(sent('2026-01-20', null), [], new Date('2027-01-05T12:00:00Z')).level).toBe('error')
  })
  test('eine frühere Fassung zählt für ihn nur, wenn sie auch an ihn ging', () => {
    expect(view(sent('2026-04-20', null), [sent('2026-01-20', null)]).text).not.toContain('frühere Fassung')
    expect(view(sent('2026-04-20', null), [sent('2026-01-20')]).text).toContain('Eine frühere Fassung der Abrechnung 2025 wurde am 20.01.2026 rechtzeitig versendet')
  })
  test('an verschiedenen Tagen: je Mieter rechtzeitig oder überschritten', () => {
    expect(view(sent('2026-01-20', '2026-02-10')).text).toBe('Abrechnung 2025 rechtzeitig versendet an Adler am 20.01.2026, Berger am 10.02.2026; für die Frist nach § 556 BGB (31.12.2026) zählt der Zugang.')
    expect(view(sent('2026-01-20', '2027-01-04')).text).toContain('ist bei Berger überschritten.')
  })
  test('eine frühere Fassung ohne ihn zählt für ihn nicht als versendet', () => {
    const h = { id: 'h', closedAt: '2026-01-10T09:00:00.000Z', sentAt: '2026-01-20', reopenedAt: '2026-03-01T10:00:00.000Z', settlement: { statements: tenants.slice(0, 1) } }
    const v = deadlineView('2025', '2026-12-31', '2026-03-20', [h], new Date('2027-02-01T12:00:00Z'), '2025-12-31', false, dispatchOverview(sent('2026-03-20', null), tenants))
    expect(v.level).toBe('error')
    expect(v.text).not.toContain('frühere Fassung')
  })
  test('fehlt sie nur dem Gewerbemieter, ist das Datum ein Anhalt; sein später Versand überschreitet nichts', () => {
    const mixed = tenants.map((t) => (t.tenancyId === 'b' ? { ...t, unitKind: 'gewerbe' as const } : t))
    const at = (own: string | null) => deadlineView('2025', '2026-12-31', '2026-01-20', [], new Date('2027-02-01T12:00:00Z'), '2025-12-31', false, dispatchOverview(sent('2026-01-20', own), mixed))
    expect(at(null).level).toBe('notice')
    expect(at(null).text).toMatch(/^Noch nicht versendet an Berger\. Anhalt: 31\.12\.2026\..*XII ZR 22\/07/)
    expect(at('2027-01-20').text).not.toContain('überschritten')
  })
  test('der Verlauf nennt, wer die frühere Fassung bekam', () => {
    const [h] = historyView([{ id: 'h', closedAt: '2026-01-10T09:00:00.000Z', reopenedAt: '2026-03-01T10:00:00.000Z', settlement: { statements: tenants }, ...sent('2026-01-20', null) }])
    expect(h?.head).toBe('Abgeschlossen am 10.01.2026, versandt an Adler am 20.01.2026, nicht versandt an Berger, wiedergeöffnet am 01.03.2026')
  })
})
