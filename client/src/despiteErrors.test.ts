// Rückfragen vor Druck und Abschluss (despiteErrors.ts).
import { expect, test } from 'vitest'
import type { Notice } from './types'
import { closeErrorsQuestion, closeMessage, closeWarnings, completenessQuestion, exportQuestion, printQuestion } from './despiteErrors'
import { undistributedDeadlineNotice } from './undistributed'

const FEHLER: Notice = { code: 'tenancy.overlap', level: 'error', title: 'Mietverhältnisse überschneiden sich', text: 'EG: zugleich.', subject: { kind: 'tenancy', id: 't1' } }

// #409: Auch mit Fehlern fragt die erste Rückfrage zum Abschließen, ob alle Rechnungen vorliegen; sonst
// verspräche der Abschluss eine Vollständigkeit, die Mietfuchs nicht kennen kann.
test('Rückfrage zum Abschließen fragt nach allen Rechnungen des Zeitraums (#409)', () => {
  expect(closeMessage('2025', 'mfh')).toMatch(/^Liegen alle Rechnungen für 2025 vor/)
  expect(closeErrorsQuestion('Abrechnung 2025 abschließen?', [FEHLER], completenessQuestion('2025', 'mfh'))?.message).toContain('Liegen alle Rechnungen für 2025 vor')
  expect(closeErrorsQuestion('Abrechnung 2025 abschließen?', [], completenessQuestion('2025', 'mfh'))).toBeNull()
})

// Durchsicht zu #409, Befund 3: Hausgeld nennt die Frage nur bei einer Eigentumswohnung, bei der getrennten
// Heizkostenabrechnung die Rechnungen der Heizung.
test('Rückfrage zum Abschließen nennt die Rechnungen, die zur Abrechnung passen (#409)', () => {
  expect(closeMessage('2025', 'etw')).toMatch(/Hausgeld/)
  expect(closeMessage('2025', 'mfh')).not.toMatch(/Hausgeld/)
  expect(closeMessage('2025', undefined)).not.toMatch(/Hausgeld/)
  const heating = closeMessage('2024/2025', 'etw', true)
  expect(heating).toMatch(/^Liegen alle Rechnungen für 2024\/2025 vor/)
  expect(heating).toMatch(/Brennstoff/)
  expect(heating).not.toMatch(/Hausgeld|Heizkostenabrechnung/)
})

// #415 Teil 3: Der Export einer offenen Abrechnung mit Fehlern fragt wie der Druck; die Datei trägt dann `draft`.
test('Rückfrage vor dem Export: nur bei einer offenen Abrechnung mit Fehlern', () => {
  const q = exportQuestion([FEHLER], false)
  expect(q?.cancelLabel).toBe('Nicht exportieren')
  expect(q?.confirmLabel).toBe('Trotzdem exportieren')
  expect(q?.message).toContain('Entwurf')
  expect(q?.errors).toEqual([FEHLER])
  expect(exportQuestion([FEHLER], true)).toBeNull()
  expect(exportQuestion([], false)).toBeNull()
})

// #760 Punkt 1: Nimmt ein Fehler Kosten aus der Verteilung, nennen beide Rückfragen den Betrag und was der Brief daraus macht.
test('Rückfragen vor Druck und Abschluss nennen den Betrag, der nicht verteilt ist (#760)', () => {
  const u = { cents: 372000, items: ['Heizöl', 'Wartung'], errors: [FEHLER] }
  const plain = (s: string | undefined) => (s ?? '').replace(/[  ]/g, ' ')
  const druck = plain(printQuestion([FEHLER], false, u)?.message)
  expect(druck).toContain('Kosten von 3.720,00 € nicht auf die Mieter verteilt („Heizöl“, „Wartung“)')
  expect(druck).toContain('Das Anschreiben nennt deshalb kein Guthaben und keine Nachzahlung, sondern einen vorläufigen Stand.')
  const abschluss = plain(closeErrorsQuestion('Abrechnung 2025 abschließen?', [FEHLER], completenessQuestion('2025', 'mfh'), u)?.message)
  expect(abschluss).toContain('Kosten von 3.720,00 € nicht auf die Mieter verteilt')
  expect(abschluss).toContain('Nach dem Abschluss nennt das Anschreiben das Ergebnis ohne diese Kosten als Guthaben oder Nachzahlung, und auch ein Vorschlag für die neue Vorauszahlung rechnet ohne sie.')
  // Ohne nicht verteilte Kosten bleiben beide Texte, wie sie waren.
  expect(printQuestion([FEHLER], false, null)?.message).toBe(printQuestion([FEHLER], false)?.message)
  expect(plain(printQuestion([FEHLER], false)?.message)).not.toContain('nicht auf die Mieter verteilt')
})

test('#763: Guthaben trotz offener Vorauszahlungen fragt vor dem Druck bis zum Versand und für die gewählten Mieter mit Guthaben', async () => {
  const { creditArrearsQuestion } = await import('./despiteErrors')
  const arrears = (id: string): Notice => ({ code: 'prepayment.arrears', level: 'warning', title: 'Rückstand im Mietkonto', text: 'Von den Vorauszahlungen …', subject: { kind: 'rentLedger', id } })
  const statements = [{ tenancyId: 't1', tenantName: 'Anna Becker', balanceCents: 12000 }, { tenancyId: 't2', tenantName: 'Familie Yilmaz', balanceCents: -5000 }]
  const q = creditArrearsQuestion([arrears('t1'), arrears('t2')], statements, false, 'all')
  expect(q?.title).toBe('Guthaben trotz offener Vorauszahlungen')
  expect(q?.message).toMatch(/^Bei Anna Becker ergibt die Abrechnung ein Guthaben, obwohl Vorauszahlungen/)
  expect(q?.errors.map((n) => n.subject?.id)).toEqual(['t1'])
  expect(creditArrearsQuestion([arrears('t2')], statements, false, 'all')).toBeNull()
  expect(creditArrearsQuestion([arrears('t1')], statements, true, 'all')).toBeNull()
  // #790: Wer beim Abschließen zwischen gezahlten und vereinbarten Vorauszahlungen gewählt hat, wird vor dem Druck nicht noch einmal gefragt.
  expect(creditArrearsQuestion([arrears('t1')], statements, false, 'all', ['t1'])).toBeNull()
  const { decidedArrears } = await import('./despiteErrors')
  expect(decidedArrears({ prepaymentArrears: [{ tenancyId: 't1', tenantName: 'Anna Becker', unitName: 'EG', agreedCents: 1, paidCents: 0, openCents: 1 }] })).toEqual(['t1'])
  expect(decidedArrears({})).toEqual([])
  expect(creditArrearsQuestion([arrears('t1')], statements, false, 't2')).toBeNull()
  expect(creditArrearsQuestion([], statements, false, 'all')).toBeNull()
})

// #762, Punkt 2: Die Rückfrage beim Abschließen nennt Zahl und Titel der offenen Warnungen derselben Seite, zusammengefasst in
// einem Satz (eine Rückfrage, keine Checkliste je Hinweis). Fehler sperren wie bisher über `closeErrorsQuestion`.
test('#762: Abschließen nennt die offenen Warnungen mit Zahl und Titel', () => {
  const w = (title: string): Notice => ({ code: 'x.warn', level: 'warning', title, text: `${title}.` })
  expect(closeWarnings([])).toBeNull()
  expect(closeWarnings([w('Absender fehlt')])).toBe('Offen ist außerdem eine Warnung: „Absender fehlt“. Sie steht auf dieser Seite unter „Zu prüfen“; abgeschlossen wird der Stand mit ihr.')
  expect(closeWarnings([w('Absender fehlt'), w('Bankverbindung fehlt'), w('Absender fehlt')])).toBe('Offen sind außerdem 3 Warnungen: „Absender fehlt“ und „Bankverbindung fehlt“. Sie stehen auf dieser Seite unter „Zu prüfen“; abgeschlossen wird der Stand mit ihnen.')
  // In beiden Rückfragen, ohne Fehler und mit Fehlern
  expect(closeMessage('2025', 'mfh', false, [w('Absender fehlt')])).toContain('„Absender fehlt“')
  expect(closeErrorsQuestion('Abrechnung 2025 abschließen?', [FEHLER, w('Absender fehlt')], completenessQuestion('2025', 'mfh'))?.message).toContain('Offen ist außerdem eine Warnung: „Absender fehlt“')
})

test('#762 K4: die Zahl der Warnungen zählt wie „Zu prüfen“ (gleiche Hinweise mehrerer Mieter als einer)', () => {
  const w = (title: string): Notice => ({ code: 'x.warn', level: 'warning', title, text: `${title}.` })
  expect(closeWarnings([w('Anschrift fehlt'), w('Anschrift fehlt'), w('Absender fehlt')], 2)).toMatch(/^Offen sind außerdem 2 Warnungen: „Anschrift fehlt“ und „Absender fehlt“/)
  expect(closeWarnings([w('Anschrift fehlt'), w('Anschrift fehlt')], 1)).toMatch(/^Offen ist außerdem eine Warnung/)
})

// Rechtliche Ergänzung (#762): Beide Rückfragen zum vorläufigen Stand nennen die Abrechnungsfrist mit Datum.
test('Rückfragen vor Druck und Abschluss nennen bei nicht verteilten Kosten das Fristende (#762)', () => {
  const u = { cents: 372000, items: ['Heizöl'], errors: [FEHLER], deadline: '2026-12-31' }
  const plain = (s: string | undefined) => (s ?? '').replace(/[  ]/g, ' ')
  for (const message of [printQuestion([FEHLER], false, u)?.message, closeErrorsQuestion('Abrechnung 2025 abschließen?', [FEHLER], completenessQuestion('2025', 'mfh'), u)?.message]) {
    expect(plain(message)).toContain('Die Abrechnung muss den Mietern bis zum 31.12.2026 zugehen (§ 556 Abs. 3 Satz 2 BGB).')
    expect(plain(message)).toContain('VIII ZR 190/06, Rn. 13')
  }
  // Ohne Frist bleibt der Text wie bisher.
  expect(printQuestion([FEHLER], false, { ...u, deadline: null })?.message).not.toContain('zugehen')
})

// #791: Beim vorläufigen Stand nannte die Rückfrage zum Abschließen den Fristsatz und danach noch einmal den Titel der
// Warnung, die denselben Satz trägt („Abrechnungsfrist und nicht verteilte Kosten“). Die Warnung zählt dann nicht mit.
test('#791: der Fristsatz steht beim Abschließen einmal, nicht noch als Titel der Warnung', () => {
  const u = { cents: 372000, items: ['Heizöl'], errors: [FEHLER], deadline: '2026-12-31' }
  const frist = undistributedDeadlineNotice(u) ?? expect.fail('keine Warnung zur Frist')
  const absender: Notice = { code: 'x.warn', level: 'warning', title: 'Absender fehlt', text: 'Absender fehlt.' }
  const only = closeErrorsQuestion('Abrechnung 2025 abschließen?', [FEHLER, frist], completenessQuestion('2025', 'mfh'), u, 1)?.message ?? ''
  expect(only).toContain('zugehen (§ 556 Abs. 3 Satz 2 BGB)')
  expect(only).not.toContain('Abrechnungsfrist und nicht verteilte Kosten')
  expect(only).not.toContain('Offen ist außerdem')
  const both = closeErrorsQuestion('Abrechnung 2025 abschließen?', [FEHLER, frist, absender], completenessQuestion('2025', 'mfh'), u, 2)?.message ?? ''
  expect(both).toContain('Offen ist außerdem eine Warnung: „Absender fehlt“.')
  // Ohne Frist im Satz bleibt die Warnung in der Aufzählung.
  expect(closeErrorsQuestion('Abrechnung 2025 abschließen?', [FEHLER, frist], completenessQuestion('2025', 'mfh'), null, 1)?.message).toContain('„Abrechnungsfrist und nicht verteilte Kosten“')
})

// #316 (S1-6a.3, Spezifikation 6.3 Nr. 1): Eine Position ohne Angabe zur enthaltenen Umsatzsteuer oder der fehlende Status
// sperrt den Abschluss; die Rückfrage bietet kein „Trotzdem abschließen“, sondern führt zur Angabe.
test('Knopf „Trotzdem abschließen“ fehlt bei der Steuersperre', () => {
  const sperre: Notice = { code: 'vat.input-unknown', level: 'error', title: 'Enthaltene Umsatzsteuer nicht angegeben', text: '„Strom“: …', subject: { kind: 'costItem', id: 'c1' } }
  const status: Notice = { code: 'vat.status-missing', level: 'warning', title: 'Status zur Umsatzsteuer fehlt', text: 'Laden: …', subject: { kind: 'tenancy', id: 't1' } }
  for (const notices of [[sperre, FEHLER], [status]]) {
    const q = closeErrorsQuestion('Abrechnung 2025 abschließen?', notices, completenessQuestion('2025', 'mfh')) ?? expect.unreachable('keine Rückfrage')
    expect(q.blocked).toBe(true)
    expect(q.confirmLabel).not.toMatch(/abschließen/i)
    expect(q.errors.map((n) => n.code)).toEqual(notices.filter((n) => n.code.startsWith('vat.')).map((n) => n.code))
    expect(q.message).toMatch(/lässt sich noch nicht abschließen/)
  }
  // Ohne Sperre wie bisher
  expect(closeErrorsQuestion('Abrechnung 2025 abschließen?', [FEHLER], completenessQuestion('2025', 'mfh'))?.blocked).toBeUndefined()
})

// Geldprüfung S1-6a, M1: Die getrennte Heizkostenabrechnung rechnet die Umsatzsteuer noch nicht. Dann fehlt keine Angabe;
// die Rückfrage sagt, warum nicht abgeschlossen wird und welche Wege es gibt.
test('Steuersperre nach Weg d: Rückfrage nennt den Grund statt einer fehlenden Angabe', () => {
  const weg: Notice = { code: 'vat.heating-separate-open', level: 'error', title: 'Umsatzsteuer in der getrennten Heizkostenabrechnung noch nicht gerechnet', text: 'Laden: …', subject: { kind: 'tenancy', id: 't1' } }
  const q = closeErrorsQuestion('Heizkostenabrechnung abschließen?', [weg], completenessQuestion('2025/26', 'mfh', true)) ?? expect.unreachable('keine Rückfrage')
  expect(q.blocked).toBe(true)
  expect(q.message).not.toMatch(/fehlt eine Angabe/)
  expect(q.message).toMatch(/rechnet die Umsatzsteuer .* noch nicht/)
  expect(q.message).toMatch(/Abrechnung des Objekts/)
})
