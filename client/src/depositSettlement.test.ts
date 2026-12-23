// Die Aufstellung zum Auszug (#228, Teil 2): was eingegangen, verrechnet und ausgezahlt ist, der Einbehalt und was
// auszuzahlen bleibt; dazu die letzte Abrechnung und ausstehende Zeiträume als Orientierung.
import { expect, test } from 'vitest'
import type { DepositEntry, DepositStatementInfo, Tenancy } from './types'
import { depositAppliedText, depositSettlement, depositsAfterMoveOut } from './depositSettlement'

const TENANCY: Tenancy = {
  id: 't', unitId: 'u', tenantName: 'Erika Mustermann', persons: 1, personHistory: [], start: '2022-01-01', end: '2025-12-31',
  prepayments: [], prepaymentOverrides: {}, baseRents: [], depositCents: 240000,
}
const ENTRIES: DepositEntry[] = [
  { id: 'a', tenancyId: 't', date: '2022-01-05', kind: 'received', amountCents: 240000 },
  { id: 'b', tenancyId: 't', date: '2025-12-31', kind: 'interest', amountCents: 1234, note: 'Zinsen 2022 bis 2025' },
]
const INFO: DepositStatementInfo = { tenancyId: 't', last: { label: '2024', balanceCents: -18000, openCents: -18000 }, lastHeating: null, pending: ['2025'], openRentCents: 0 }
const TODAY = '2026-01-15'

test('bleibt auszuzahlen ist Stand minus Einbehalt', () => {
  const s = depositSettlement({ ...TENANCY, depositHoldCents: 30000, depositHoldNote: 'Nebenkosten 2025' }, ENTRIES, INFO, TODAY)
  expect(s?.balanceCents).toBe(241234)
  expect(s?.hold).toEqual({ cents: 30000, note: 'Nebenkosten 2025' })
  expect(s?.payoutCents).toBe(211234)
})

test('ein Einbehalt über dem Stand wird auf den Stand begrenzt', () => {
  const s = depositSettlement({ ...TENANCY, depositHoldCents: 999900, depositHoldNote: 'Schaden' }, ENTRIES, INFO, TODAY)
  expect(s?.hold).toEqual({ cents: 241234, note: 'Schaden' })
  expect(s?.payoutCents).toBe(0)
})

test('Zeilen in der Reihenfolge Eingänge, Erträge, Verrechnungen, Rückzahlungen', () => {
  const entries: DepositEntry[] = [
    { id: 'r', tenancyId: 't', date: '2026-01-10', kind: 'refunded', amountCents: 100000 },
    { id: 'x', tenancyId: 't', date: '2026-01-05', kind: 'applied', purpose: 'rent', amountCents: 95000, paymentId: 'p' },
    ...ENTRIES,
  ]
  const s = depositSettlement(TENANCY, entries, INFO, TODAY)
  expect(s?.rows.map((r) => [r.label, r.cents])).toEqual([
    ['Eingang', 240000], ['Ertrag (Zinsen)', 1234], ['Verrechnung (Mietrückstand)', -95000], ['Rückzahlung an den Mieter', -100000],
  ])
  expect(s?.balanceCents).toBe(46234)
})

test('letzte Abrechnung und ausstehende Zeiträume als Orientierung', () => {
  const s = depositSettlement(TENANCY, ENTRIES, INFO, TODAY)
  expect(s?.lastStatement?.replace(/ /g, ' ')).toBe('Betriebskostenabrechnung 2024: Nachzahlung 180,00 €, noch offen')
  expect(s?.pending).toEqual(['Abrechnung für 2025 ist noch nicht abgeschlossen'])
  const credit = depositSettlement(TENANCY, ENTRIES, { ...INFO, last: { label: '2024', balanceCents: 9500, openCents: 9500 }, pending: [] }, TODAY)
  expect(credit?.lastStatement?.replace(/ /g, ' ')).toBe('Betriebskostenabrechnung 2024: Guthaben 95,00 €, noch offen')
  expect(credit?.pending).toEqual([])
  expect(depositSettlement(TENANCY, ENTRIES, undefined, TODAY)?.lastStatement).toBeNull()
})

// #791: Die Zeile nannte das volle Ergebnis, auch wenn ein Teil schon bezahlt war; jetzt mit dem offenen Rest (#763).
test('letzte Abrechnung: offener Rest, erledigt oder ausgeglichen', () => {
  const line = (last: DepositStatementInfo['last'], lastHeating: DepositStatementInfo['lastHeating'] = null) => {
    const s = depositSettlement(TENANCY, ENTRIES, { ...INFO, last, lastHeating }, TODAY)
    return [s?.lastStatement, s?.lastHeatingStatement].map((x) => x?.replace(/\u00a0/g, ' ') ?? null)
  }
  expect(line({ label: '2024', balanceCents: -18000, openCents: -8000 })[0]).toBe('Betriebskostenabrechnung 2024: Nachzahlung 180,00 €, davon offen 80,00 €')
  expect(line({ label: '2024', balanceCents: -18000, openCents: 0 })[0]).toBe('Betriebskostenabrechnung 2024: Nachzahlung 180,00 €, erledigt')
  expect(line({ label: '2024', balanceCents: 9500, openCents: 0 })[0]).toBe('Betriebskostenabrechnung 2024: Guthaben 95,00 €, erledigt')
  expect(line({ label: '2024', balanceCents: 0, openCents: 0 })[0]).toBe('Betriebskostenabrechnung 2024: ausgeglichen')
  expect(line(null, { label: '2024/2025', balanceCents: 4000, openCents: 1500 })[1]).toBe('Heizkostenabrechnung 2024/2025: Guthaben 40,00 €, davon offen 15,00 €')
})

// Integrationsdurchsicht 0.21 S2: Nach dem Abschluss gezahlte Vorauszahlungen (#790) stehen dem Mieter zu. Hat er die
// Nachzahlung bezahlt, schuldet der Vermieter den Rest; die Zeile sagt, wer wem schuldet, statt „davon offen“.
test('letzte Abrechnung: der offene Rest wechselt das Vorzeichen', () => {
  const line = (last: DepositStatementInfo['last']) => depositSettlement(TENANCY, ENTRIES, { ...INFO, last }, TODAY)?.lastStatement?.replace(/\u00a0/g, ' ') ?? null
  expect(line({ label: '2025', balanceCents: -35000, openCents: 15000 })).toBe('Betriebskostenabrechnung 2025: Nachzahlung 350,00 €, bezahlt; jetzt schulden Sie dem Mieter 150,00 €')
  expect(line({ label: '2025', balanceCents: 9500, openCents: -2000 })).toBe('Betriebskostenabrechnung 2025: Guthaben 95,00 €, ausgezahlt; jetzt schuldet der Mieter Ihnen 20,00 €')
  expect(line({ label: '2025', balanceCents: 0, openCents: 15000 })).toBe('Betriebskostenabrechnung 2025: ausgeglichen; jetzt schulden Sie dem Mieter 150,00 €')
})

// Durchsicht S-b: Mit nachgezahlten Vorauszahlungen ist der offene Rest kein Teil des Ergebnisses; „davon offen“ läse
// sich wie eine Zahlung. K-d: Was sich mit dem Rückstand im Mietkonto ausgleicht, sagt die Zeile wie Mietkonto und Cockpit.
test('letzte Abrechnung: nachgezahlte Vorauszahlungen und Ausgleich mit dem Rückstand', () => {
  const line = (last: DepositStatementInfo['last']) => depositSettlement(TENANCY, ENTRIES, { ...INFO, last }, TODAY)?.lastStatement?.replace(/\u00a0/g, ' ') ?? null
  expect(line({ label: '2025', balanceCents: 20000, openCents: 35000, laterCents: 15000 })).toBe('Betriebskostenabrechnung 2025: Guthaben 200,00 €, offen 350,00 € (mit nachgezahlten Vorauszahlungen)')
  // Zweite Durchsicht, 3: ohne nachgezahlte Vorauszahlungen kommt ein größerer Rest aus einer zugeordneten Zahlung.
  expect(line({ label: '2025', balanceCents: 20000, openCents: 35000 })).toBe('Betriebskostenabrechnung 2025: Guthaben 200,00 €, offen 350,00 € (mit einer Zahlung des Mieters, die dieser Abrechnung zugeordnet ist)')
  expect(line({ label: '2025', balanceCents: -10000, openCents: -22000 })).toBe('Betriebskostenabrechnung 2025: Nachzahlung 100,00 €, offen 220,00 € (mit einer Auszahlung an den Mieter, die dieser Abrechnung zugeordnet ist)')
  // umgekehrt nach dem Wiederöffnen (kleineres Ergebnis, zugeordnete Zahlung ganz gezählt)
  expect(line({ label: '2025', balanceCents: 5000, openCents: -6900 })).toBe('Betriebskostenabrechnung 2025: Guthaben 50,00 €, ausgezahlt; jetzt schuldet der Mieter Ihnen 69,00 €')
  expect(line({ label: '2025', balanceCents: -10000, openCents: 20000 })).toBe('Betriebskostenabrechnung 2025: Nachzahlung 100,00 €, bezahlt; jetzt schulden Sie dem Mieter 200,00 €')
  expect(line({ label: '2025', balanceCents: -35000, openCents: -20000, laterCents: 15000 })).toBe('Betriebskostenabrechnung 2025: Nachzahlung 350,00 €, offen 200,00 € (mit nachgezahlten Vorauszahlungen)')
  expect(line({ label: '2025', balanceCents: -35000, openCents: 15000, laterCents: 15000, offsetCents: 15000 })).toBe('Betriebskostenabrechnung 2025: Nachzahlung 350,00 €, bezahlt; jetzt schulden Sie dem Mieter 150,00 €; das gleicht sich mit dem Rückstand im Mietkonto aus')
  expect(line({ label: '2025', balanceCents: 20000, openCents: 35000, laterCents: 15000, offsetCents: 10000 })).toBe('Betriebskostenabrechnung 2025: Guthaben 200,00 €, offen 350,00 € (mit nachgezahlten Vorauszahlungen); davon gleichen sich 100,00 € mit dem Rückstand im Mietkonto aus')
})

test('keine Aufstellung vor dem Auszug, ohne Mietende oder ohne Buchung', () => {
  expect(depositSettlement({ ...TENANCY, end: '2026-01-16' }, ENTRIES, INFO, TODAY)).toBeNull()
  expect(depositSettlement({ ...TENANCY, end: null }, ENTRIES, INFO, TODAY)).toBeNull()
  expect(depositSettlement(TENANCY, [], INFO, TODAY)).toBeNull()
  // Am Tag des Auszugs gibt es sie.
  expect(depositSettlement({ ...TENANCY, end: TODAY }, ENTRIES, INFO, TODAY)).not.toBeNull()
})

test('Stand 0: nichts auszuzahlen, kein Einbehalt', () => {
  const entries: DepositEntry[] = [...ENTRIES, { id: 'r', tenancyId: 't', date: '2026-01-10', kind: 'refunded', amountCents: 241234 }]
  const s = depositSettlement({ ...TENANCY, depositHoldCents: 30000, depositHoldNote: 'x' }, entries, INFO, TODAY)
  expect(s?.payoutCents).toBe(0)
  expect(s?.hold).toBeNull()
})

test('Kaution nach Auszug: ausgezogen, Stand über 0, mit Buchungen', () => {
  const moved = { ...TENANCY, id: 't', end: '2026-01-14' }
  const running = { ...TENANCY, id: 'r', tenantName: 'Laufend', end: null }
  const tomorrow = { ...TENANCY, id: 'm', tenantName: 'Morgen', end: '2026-01-16' }
  const empty = { ...TENANCY, id: 'e', tenantName: 'Ohne Buchung', end: '2025-06-30' }
  const paid = { ...TENANCY, id: 'p', tenantName: 'Ausgezahlt', end: '2025-06-30' }
  const entries: DepositEntry[] = [
    { id: '1', tenancyId: 't', date: '2022-01-05', kind: 'received', amountCents: 160000 },
    { id: '2', tenancyId: 'r', date: '2022-01-05', kind: 'received', amountCents: 160000 },
    { id: '3', tenancyId: 'm', date: '2022-01-05', kind: 'received', amountCents: 160000 },
    { id: '4', tenancyId: 'p', date: '2022-01-05', kind: 'received', amountCents: 160000 },
    { id: '5', tenancyId: 'p', date: '2025-07-10', kind: 'refunded', amountCents: 160000 },
  ]
  expect(depositsAfterMoveOut([moved, running, tomorrow, empty, paid], entries, TODAY)).toEqual([
    { tenancyId: 't', tenantName: 'Erika Mustermann', end: '2026-01-14', balanceCents: 160000 },
  ])
})

test('Hinweis der Steuer: einbehalten für Schaden oder Sonstiges im Jahr, nicht in den Einnahmen', () => {
  const entries: DepositEntry[] = [
    { id: '1', tenancyId: 't', date: '2026-02-01', kind: 'applied', purpose: 'damage', amountCents: 30000 },
    { id: '2', tenancyId: 't', date: '2026-03-01', kind: 'applied', purpose: 'other', amountCents: 5000 },
    { id: '3', tenancyId: 't', date: '2026-03-01', kind: 'applied', purpose: 'rent', amountCents: 95000, paymentId: 'p' },
    { id: '4', tenancyId: 't', date: '2025-12-31', kind: 'applied', purpose: 'damage', amountCents: 1000 },
  ]
  expect(depositAppliedText(entries, 2026)?.replace(/\u00a0/g, ' ')).toBe('Aus Kautionen einbehalten: 350,00 €. Nach dem Bundesfinanzhof ist das eine Einnahme aus Vermietung (Urteil vom 11.07.2000, IX R 48/96); Mietfuchs zählt sie hier nicht mit. Tragen Sie sie selbst ein; was Sie davon reparieren lassen, sind Werbungskosten.')
  expect(depositAppliedText(entries.slice(2, 3), 2026)).toBeNull()
  expect(depositAppliedText(entries, 2024)).toBeNull()
  // #900: mit einer Forderung verrechnet zählt die Steuer sie schon über die Zahlung.
  expect(depositAppliedText([{ ...entries[0] ?? expect.unreachable(), designatedClaim: 'forderung:f1' }], 2026)).toBeNull()
})

test('Aufstellung zum Auszug: offene Forderungen und der Rest über der Kaution (#900)', () => {
  const claims = [
    { label: 'Schaden: Tür vom 10.01.2026', openCents: 200000 },
    { label: 'Schlüssel: Haustür vom 10.01.2026', openCents: 60000 },
    { label: 'Mietrückstand aus einem anderen Programm: Stand vom 31.12.2025', openCents: 0, superseded: true as const },
    { label: 'Sonstiges: beglichen vom 01.01.2026', openCents: 0 },
  ]
  const s = depositSettlement(TENANCY, ENTRIES, INFO, TODAY, claims) ?? expect.unreachable()
  expect(s.claims.map((l) => l.replace(/\u00a0/g, ' '))).toEqual(['Schaden: Tür vom 10.01.2026: offen 2.000,00 €', 'Schlüssel: Haustür vom 10.01.2026: offen 600,00 €'])
  expect(s.beyondDeposit?.replace(/\u00a0/g, ' ')).toBe('Die offenen Forderungen (2.600,00 €) übersteigen, was von der Kaution bleibt (2.412,34 €). Verrechnen Sie, dann bleiben 187,66 € als Forderung gegen den Mieter offen.')
  expect(s.payoutCents, 'die Auszahlung bleibt, wie der Vermieter einbehält').toBe(241234)
  expect((depositSettlement(TENANCY, ENTRIES, INFO, TODAY, claims.slice(1)) ?? expect.unreachable()).beyondDeposit).toBeNull()
})

// Integrationsdurchsicht 0.27: Eine zu viel gezahlte Forderung (etwa eine Kleinreparatur, deren Anteil durch eine früher
// erledigte, später erfasste Reparatur sank) schuldet der Vermieter dem Mieter. Die Aufstellung nennt sie und rechnet sie
// gegen die offenen Forderungen; Geld bewegt sie nicht, die Auszahlung bleibt, wie der Vermieter einbehält.
test('Aufstellung zum Auszug: zu viel gezahlte Forderung steht dem Mieter zu', () => {
  const plain = (t: string | null | undefined): string => (t ?? '').replace(/\u00a0/g, ' ')
  const over = { label: 'Kleinreparatur: Hahn vom 01.06.2025', openCents: -3000 }
  const alone = depositSettlement(TENANCY, ENTRIES, INFO, TODAY, [over]) ?? expect.unreachable()
  expect(alone.claims).toEqual([])
  expect(alone.credits.map(plain)).toEqual(['Kleinreparatur: Hahn vom 01.06.2025: zu viel gezahlt, zu erstatten 30,00 €'])
  expect(alone.creditCents).toBe(3000)
  expect(plain(alone.creditText)).toBe('Auf Forderungen hat der Mieter 30,00 € zu viel gezahlt; das schulden Sie ihm zusätzlich zur Kaution. Erstatten Sie es mit der Auszahlung; die Erstattung erfassen Sie entweder im Mietkonto unter „Sonstige Forderungen“ mit „Erstattung anlegen“ oder beim Kontoauszug mit der Art „Forderung: Erstattung des zu viel Gezahlten“ (in einer Überweisung mit der Kaution als eigenen Teil), nicht beides.')
  expect(alone.payoutCents, 'kein Geld bewegt ohne Buchung').toBe(241234)
  expect(alone.beyondDeposit).toBeNull()

  // Mit offenen Forderungen über der Kaution mindert die Überzahlung den Rest gegen den Mieter.
  const both = depositSettlement(TENANCY, ENTRIES, INFO, TODAY, [{ label: 'Schaden: Tür vom 10.01.2026', openCents: 260000 }, over]) ?? expect.unreachable()
  expect(plain(both.beyondDeposit)).toBe('Die offenen Forderungen (2.600,00 €) abzüglich der zu viel gezahlten Beträge (30,00 €) übersteigen, was von der Kaution bleibt (2.412,34 €). Verrechnen Sie, dann bleiben 157,66 € als Forderung gegen den Mieter offen.')
  expect(plain(both.creditText)).toBe('Auf Forderungen hat der Mieter 30,00 € zu viel gezahlt; das schulden Sie ihm. Ziehen Sie es von den offenen Forderungen ab oder erstatten Sie es mit der Auszahlung; die Erstattung erfassen Sie entweder im Mietkonto unter „Sonstige Forderungen“ mit „Erstattung anlegen“ oder beim Kontoauszug mit der Art „Forderung: Erstattung des zu viel Gezahlten“ (in einer Überweisung mit der Kaution als eigenen Teil), nicht beides.')
  // Deckt die Überzahlung die offenen Forderungen über der Kaution, bleibt nichts gegen den Mieter.
  expect((depositSettlement(TENANCY, ENTRIES, INFO, TODAY, [{ label: 'Schaden', openCents: 243000 }, over]) ?? expect.unreachable()).beyondDeposit).toBeNull()
  // Ein abgelöster Mietrückstand zählt nie, auch nicht als Überzahlung.
  expect((depositSettlement(TENANCY, ENTRIES, INFO, TODAY, [{ ...over, superseded: true as const }]) ?? expect.unreachable()).creditCents).toBe(0)
})

// Nachzügler: Die getrennte Heizkostenabrechnung einer Anlage (Weg d) steht als eigene Zeile unter der Orientierung.
test('letzte Heizkostenabrechnung einer Anlage als eigene Zeile', () => {
  const s = depositSettlement(TENANCY, ENTRIES, { ...INFO, lastHeating: { label: '2024/2025', balanceCents: 4200, openCents: 4200 }, pending: ['2025', 'Heizkosten 2025/2026'] }, TODAY)
  expect(s?.lastHeatingStatement?.replace(/\u00a0/g, ' ')).toBe('Heizkostenabrechnung 2024/2025: Guthaben 42,00 €, noch offen')
  expect(s?.pending).toEqual(['Abrechnung für 2025 ist noch nicht abgeschlossen', 'Abrechnung für Heizkosten 2025/2026 ist noch nicht abgeschlossen'])
  expect(depositSettlement(TENANCY, ENTRIES, INFO, TODAY)?.lastHeatingStatement).toBeNull()
})

// Nachzügler: Invariante über zufällige Buchungen und Einbehalte (fester Startwert). Was auszuzahlen bleibt und der
// Einbehalt ergeben zusammen den Stand; keiner ist negativ; der Einbehalt übersteigt den Stand nie; die Zeilen summieren
// sich zum Stand, solange er nicht unter 0 liegt.
test('Invariante: Auszahlung plus Einbehalt ist der Stand, nichts negativ', () => {
  let seed = 228
  const rand = (n: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648
    return seed % n
  }
  const kinds = ['received', 'interest', 'applied', 'refunded'] as const
  for (let run = 0; run < 500; run++) {
    const entries: DepositEntry[] = Array.from({ length: 1 + rand(6) }, (_, i) => {
      const kind = kinds[rand(4)] ?? 'received'
      return { id: `e${i}`, tenancyId: 't', date: `2025-0${1 + rand(9)}-1${rand(10)}`, kind, amountCents: 1 + rand(300000), ...(kind === 'applied' ? { purpose: 'damage' as const } : {}) }
    })
    const hold = rand(3) === 0 ? {} : { depositHoldCents: 1 + rand(400000), depositHoldNote: 'Grund' }
    const s = depositSettlement({ ...TENANCY, ...hold }, entries, INFO, TODAY) ?? expect.fail('keine Aufstellung')
    const held = s.hold?.cents ?? 0
    expect(s.payoutCents + held).toBe(s.balanceCents)
    expect(s.payoutCents).toBeGreaterThanOrEqual(0)
    expect(held).toBeGreaterThanOrEqual(0)
    expect(held).toBeLessThanOrEqual(s.balanceCents)
    const sum = s.rows.reduce((a, r) => a + r.cents, 0)
    expect(s.balanceCents).toBe(Math.max(0, sum))
  }
})

test('Praxistest 5: der Grund einer Verrechnung steht auch im Druck, andere Notizen nicht; Ausstehendes heißt nicht abgeschlossen', () => {
  const applied: DepositEntry = { id: 'c', tenancyId: 't', date: '2026-01-10', kind: 'applied', amountCents: 30000, purpose: 'damage', note: 'Wand im Bad' }
  const s = depositSettlement(TENANCY, [...ENTRIES, applied], INFO, TODAY)
  expect(s?.rows.find((r) => r.date === '2026-01-10')?.printNote).toBe('Wand im Bad')
  expect(s?.rows.find((r) => r.note === 'Zinsen 2022 bis 2025')?.printNote).toBeUndefined()
  expect(s?.pending).toEqual(['Abrechnung für 2025 ist noch nicht abgeschlossen'])
})

// Durchsicht #1036, S2: Aufrechnen lässt sich nur mit einer fälligen Forderung (§ 387 BGB); was in Raten gestundet ist,
// zählt nicht gegen die Kaution.
test('in Raten gestundete Forderung: gegen die Kaution zählt nur der überfällige Teil', () => {
  const rates = { label: 'Schaden: Tür vom 10.01.2026', openCents: 500000, installmentPlanId: 'r1' }
  const none = depositSettlement(TENANCY, ENTRIES, INFO, TODAY, [{ ...rates, installmentOverdueCents: 0 }]) ?? expect.unreachable()
  expect(none.beyondDeposit).toBeNull()
  expect(none.claims.map((l) => l.replace(/\u00a0/g, ' '))).toEqual(['Schaden: Tür vom 10.01.2026: offen 5.000,00 €, davon fällig 0,00 € (Rest in Raten gestundet, noch nicht verrechenbar)'])
  const all = depositSettlement(TENANCY, ENTRIES, INFO, TODAY, [{ ...rates, installmentOverdueCents: 500000 }]) ?? expect.unreachable()
  expect(all.beyondDeposit).not.toBeNull()
})

test('dem Erwerber übergeben (#1169): eigene Zeile zuletzt, nichts auszuzahlen, der Betrag für den Brief', () => {
  const s = depositSettlement(TENANCY, [{ id: 'h', tenancyId: 't', date: '2025-12-31', kind: 'handedOver', amountCents: 241234 }, ...ENTRIES], INFO, TODAY)
  expect(s?.rows.map((r) => [r.label, r.cents]).at(-1)).toEqual(['Übergabe an den Erwerber', -241234])
  expect([s?.balanceCents, s?.payoutCents, s?.handedOverCents]).toEqual([0, 0, 241234])
})
