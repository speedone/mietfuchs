// Zwei Stände nebeneinander und die Rückfrage vor „Wieder öffnen“ (#762, closedStand.ts).
import { expect, test } from 'vitest'
import { euro } from '../../shared/costItem.ts'
import type { SettlementComparison, SettlementDeviation } from './types'
import { closedStandView, deviationSentence, deviationSum, reopenQuestion } from './closedStand'

const dev = (tenantName: string, frozen: number, current: number): SettlementDeviation => ({
  tenancyId: tenantName, tenantName, unitName: 'EG', frozenBalanceCents: frozen, currentBalanceCents: current, differenceCents: current - frozen,
  direction: current > frozen ? 'tenant' : 'landlord',
})
const cmp = (deviations: SettlementDeviation[], comparable = true): SettlementComparison => ({ comparable, deviations, valueChanges: [], deadline: '2026-12-31', deadlinePassed: false })
const SENT = { closedAt: '2026-03-10T10:00:00.000Z', sentAt: '2026-03-12' }

// Invariante: Der Unterschied der zwei Stände ist die Summe der Unterschiede je Mieter, über zufällige Abweichungen mit
// festem Startwert, auch mit Mietverhältnissen, die nur auf einer Seite stehen (sie tragen keinen Betrag bei).
test('Invariante: Summe der Abweichung = Summe der Unterschiede je Mieter', () => {
  let seed = 762
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 }
  for (let run = 0; run < 200; run++) {
    const list: SettlementDeviation[] = []
    const n = Math.floor(rnd() * 6)
    for (let i = 0; i < n; i++) {
      const frozen = Math.round((rnd() - 0.5) * 200000)
      const current = frozen + Math.round((rnd() - 0.5) * 50000) || frozen + 1
      list.push(dev(`M${i}`, frozen, current))
    }
    if (rnd() < 0.3) list.push({ tenancyId: 'neu', tenantName: 'Neu', unitName: 'DG', frozenBalanceCents: null, currentBalanceCents: 500, differenceCents: 500, direction: 'added' })
    const sum = deviationSum(cmp(list)) ?? expect.fail('kein Vergleich')
    const expected = list.filter((d) => d.direction === 'tenant' || d.direction === 'landlord').reduce((a, d) => a + (d.currentBalanceCents ?? 0) - (d.frozenBalanceCents ?? 0), 0)
    expect(sum.totalCents).toBe(expected)
    expect(sum.totalCents).toBe(sum.lines.reduce((a, l) => a + l.differenceCents, 0))
  }
})

test('der Satz zum Unterschied: je Mieter mit Richtung, Summe ab zwei, ohne Vergleich kein „keine Abweichung“', () => {
  expect(deviationSentence(cmp([]))).toBe('Die heutige Rechnung ergibt dieselben Beträge wie der abgeschlossene Stand.')
  expect(deviationSentence(cmp([dev('Anna Becker', -14054, -19054)]))).toBe(`Heute ergäbe die Rechnung andere Beträge: Anna Becker ${euro(5000)} zugunsten des Vermieters.`)
  expect(deviationSentence(cmp([dev('Anna', -1000, -3000), dev('Jonas', 500, 1500)]))).toBe(`Heute ergäbe die Rechnung andere Beträge: Anna ${euro(2000)} zugunsten des Vermieters und Jonas ${euro(1000)} zugunsten des Mieters, zusammen ${euro(1000)} zugunsten des Vermieters.`)
  expect(deviationSentence(cmp([], false))).toMatch(/lässt sich nicht vergleichen/)
  expect(deviationSentence(undefined)).toBe('')
})

test('Stand je Seite: abgeschlossen und versendet, was die Seite zeigt, Sprung zur Wahrheit; offen nichts', () => {
  expect(closedStandView('zaehler', '2025', { closed: null })).toBeNull()
  const v = closedStandView('zaehler', '2025', { closed: SENT, deviation: cmp([dev('Anna', -1000, -3000)]) }) ?? expect.fail('kein Stand')
  expect(v.title).toBe('Abrechnung 2025 abgeschlossen am 10.03.2026, versendet am 12.03.2026')
  expect(v.text).toMatch(/Zählerstände, wie sie heute erfasst sind/)
  expect(v.differs).toBe(true)
  expect(v.jump).toBe('Zur Abrechnung: was die Mieter bekommen haben')
  const unsent = closedStandView('kosten', '2025', { closed: { closedAt: SENT.closedAt, sentAt: null }, deviation: cmp([]) }) ?? expect.fail('kein Stand')
  expect([unsent.title, unsent.differs, unsent.jump]).toEqual(['Abrechnung 2025 abgeschlossen am 10.03.2026, noch nicht versendet', false, 'Zur abgeschlossenen Abrechnung'])
})

test('Wieder öffnen sagt vorher, was es bedeutet: versendet heißt Berichtigung, Frist nach § 556 Abs. 3 BGB', () => {
  const before = reopenQuestion('Abrechnung 2025', SENT, '2026-12-31', '2026-11-30', cmp([dev('Anna', -1000, -3000)]))
  expect(before.sent).toBe(true)
  expect(before.title).toBe('Versendete Abrechnung 2025 wieder öffnen?')
  expect(before.message).toMatch(/am 12\.03\.2026 bekommen/)
  expect(before.message).toMatch(/„Frühere Abschlüsse“/)
  expect(before.message).toMatch(/berichtigte Abrechnung/)
  expect(before.message).toMatch(/bis zum 31\.12\.2026 zugehen \(Frist nach § 556 Abs\. 3 BGB\)/)
  expect(before.message).toContain(`Anna ${euro(2000)} zugunsten des Vermieters`)
  const after = reopenQuestion('Abrechnung 2025', SENT, '2026-12-31', '2027-01-02', cmp([]))
  expect(after.message).toMatch(/am 31\.12\.2026 abgelaufen.*§ 556 Abs\. 3 Satz 3 BGB/)
  const unsent = reopenQuestion('Abrechnung 2025', { closedAt: SENT.closedAt, sentAt: null }, '2026-12-31', '2026-11-30', undefined)
  expect([unsent.sent, unsent.title]).toEqual([false, 'Abrechnung 2025 wieder öffnen?'])
  expect(unsent.message).not.toMatch(/§ 556/)
})

test('#762 K4: viele Mieter: die drei größten und „n weitere“, Summe immer; gleiche Namen mit Wohnung', () => {
  const many = cmp([dev('A', 0, -100), dev('B', 0, -5000), dev('C', 0, -300), dev('D', 0, -4000), dev('E', 0, -2000)])
  expect(deviationSentence(many)).toBe(`Heute ergäbe die Rechnung andere Beträge: B ${euro(5000)} zugunsten des Vermieters, D ${euro(4000)} zugunsten des Vermieters, E ${euro(2000)} zugunsten des Vermieters und 2 weitere, zusammen ${euro(11400)} zugunsten des Vermieters.`)
  const same = cmp([{ ...dev('Müller', 0, -100), tenancyId: 'a', unitName: 'EG' }, { ...dev('Müller', 0, -200), tenancyId: 'b', unitName: 'OG' }])
  expect(deviationSentence(same)).toContain('Müller (EG)')
  expect(deviationSentence(same)).toContain('Müller (OG)')
})

// Umsatzsteuer S1-6c (#316, Spezifikation 5.6): Weicht die heutige Rechnung bei einem Mieter mit ausgestellter Rechnung ab,
// auch nur in der Steuer, braucht eine neue Fassung eine Berichtigung dieser Rechnung (UStAE 14.11 Abs. 1).
test('Vergleich: geänderte Steuer mit ausgestellter Rechnung nennt Berichtigung', () => {
  const vatOnly: SettlementDeviation = {
    ...dev('Laden Lotte', 11900, 11900), direction: 'landlord', invoiceNumber: 'HC-B-2025-L1-20260301100000',
    vat: { frozenNetCents: 10000, frozenVatCents: 1900, currentNetCents: 9900, currentVatCents: 2000 },
  }
  const text = deviationSentence(cmp([vatOnly]))
  expect(text).toContain(`Im Guthaben von Laden Lotte stecken heute ${euro(2000)} Umsatzsteuer statt ${euro(1900)}; der Betrag bleibt gleich.`)
  expect(text).toContain('Schließen Sie neu ab, ist die Rechnung Nr. HC-B-2025-L1-20260301100000 zu berichtigen.')
  // S4: ohne Vorzeichen, mit dem Wort der Richtung
  const back: SettlementDeviation = {
    ...dev('Laden Lotte', -11900, -11900), direction: 'landlord', invoiceNumber: 'R-7',
    vat: { frozenNetCents: -10000, frozenVatCents: -1900, currentNetCents: -9900, currentVatCents: -2000 },
  }
  expect(deviationSentence(cmp([back]))).toBe(`In der Nachzahlung von Laden Lotte stecken heute ${euro(2000)} Umsatzsteuer statt ${euro(1900)}; der Betrag bleibt gleich. Schließen Sie neu ab, ist die Rechnung Nr. R-7 zu berichtigen.`)
  expect(deviationSentence(cmp([back]))).not.toMatch(/-\d+,\d\d/)
  expect(text).not.toContain('zugunsten')
  // Nur die Steuer geändert ist kein Betrag: Summe und Zeilen bleiben leer, gezeigt wird die Abweichung trotzdem.
  const sum = deviationSum(cmp([vatOnly])) ?? expect.fail('kein Vergleich')
  expect(sum.lines).toEqual([])
  expect(closedStandView('kosten', '2025', { closed: SENT, deviation: cmp([vatOnly]) })?.differs).toBe(true)
  // Mit geändertem Betrag nennt der Satz den Betrag wie bisher und die Rechnung dazu.
  const both: SettlementDeviation = { ...dev('Laden Lotte', 11900, 11000), invoiceNumber: 'R-1' }
  expect(deviationSentence(cmp([both]))).toBe(`Heute ergäbe die Rechnung andere Beträge: Laden Lotte ${euro(900)} zugunsten des Vermieters. Schließen Sie neu ab, ist die Rechnung Nr. R-1 zu berichtigen.`)
})

test('#699: Versand je Mieter im Titel und in der Rückfrage vor dem Wiederöffnen', () => {
  const statements = [{ tenancyId: 'a', tenantName: 'Adler' }, { tenancyId: 'b', tenantName: 'Berger' }]
  const closed = (sentAt: string | null) => ({ ...SENT, dispatches: [{ tenancyId: 'b', ownDate: true, sentAt, delivery: null }] })
  expect(closedStandView('kosten', '2025', { closed: closed(null), statements })?.title).toBe('Abrechnung 2025 abgeschlossen am 10.03.2026, noch nicht versendet an Berger')
  expect(closedStandView('kosten', '2025', { closed: closed('2026-03-20'), statements })?.title).toBe('Abrechnung 2025 abgeschlossen am 10.03.2026, zuletzt versendet am 20.03.2026')
  const q = reopenQuestion('Abrechnung 2025', closed(null), '2026-12-31', '2026-11-30', undefined, statements)
  expect(q.sent).toBe(true)
  expect(q.message).toContain('Versendet ist diese Abrechnung an Adler am 12.03.2026, noch nicht an Berger.')
  expect(q.message).toContain('„Noch nicht versendet“ gilt nur für diese Fassung: Nach dem neuen Abschluss tragen Sie es bei Berger wieder ein.')
})

test('#1373: Ein Cent aus dem Runden ist kein Unterschied; kommt er nur aus der Rechnung von Mietfuchs, steht es dabei', () => {
  const cent: SettlementDeviation = { ...dev('Clemens', -1000, -1001), rounding: true }
  expect(deviationSentence(cmp([cent]))).toBe('Die heutige Rechnung ergibt dieselben Beträge wie der abgeschlossene Stand, bis auf einen Cent durch Runden.')
  expect(deviationSum(cmp([cent]))?.lines).toEqual([])
  const text = deviationSentence({ ...cmp([cent, dev('Anna', -1000, -3000)]), cause: 'calculation' })
  expect(text).toMatch(/nur an der Rechnung von Mietfuchs, nicht an geänderten Angaben/)
  expect(text).not.toMatch(/Clemens/)
  expect(deviationSentence({ ...cmp([dev('Anna', -1000, -3000)]), cause: 'unknown' })).not.toMatch(/Das liegt/)
})
