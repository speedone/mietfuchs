// Der Druck der Abrechnung (#415): Informationsblock, Kopf der Abrechnung, Fußvermerk, Ergebniskasten und die Tabelle nach
// § 35a EStG, ohne DOM geprüft. Die Werte kommen aus dem Anschreiben (abgeschlossen also eingefroren) und der Abrechnung.
import { describe, expect, test } from 'vitest'
import type { Statement, StatementLetter } from './types'
import { reservationParagraph } from '../../shared/reservation.ts'
import { balanceLabel, contactRows, correctionLine, letterDateOf, footnoteText, infoRows, labor35aTable, labor35aKindMissing, labor35aNotApplicable, letterParagraphs, resultRows, statementHeadRows, statementParagraphs, senderMissing, ibanMissing, printsAsInvoice, payOnOf, tenantNumberShown } from './letterView'

const plain = (s: string) => s.replace(/[\u00a0\u202f]/g, ' ')

const st = (over: Partial<Statement> = {}): Statement => ({
  tenancyId: 't1', unitId: 'u1', tenantName: 'Anna Becker', unitName: 'EG links', persons: 2, days: 365, personDays: 730,
  periodStart: '2025-01-01', periodEnd: '2025-12-31', rows: [], totalShareCents: 350054, total35aCents: 0, prepaymentCents: 336000,
  prepaymentOverridden: false, suggestedMonthlyCents: 29200, balanceCents: -14054, ...over,
})
const values = { Abrechnung: 'Nebenkostenabrechnung 2025', Objekt: 'Lindenweg 12', Wohnung: 'EG links' } as StatementLetter['values']
const letter = (over: Partial<StatementLetter> = {}): StatementLetter => ({
  texts: {} as StatementLetter['texts'], adjustment: { mode: 'none', newCents: null }, values,
  sender: { name: 'Klaus Wegener', returnLine: 'Klaus Wegener · Ahornstraße 3, 12345 Musterstadt', address: 'Ahornstraße 3, 12345 Musterstadt', contact: 'Tel. 0123 456789, E-Mail klaus@example.org', footer: '' },
  premises: { address: 'Lindenweg 12, 12345 Musterstadt', areaM2: 72 },
  ...over,
})

test('Kontakt des Vermieters: Telefon und E-Mail werden erkannt, Freitext bleibt ohne Beschriftung', () => {
  expect(contactRows('Tel. 0123 456789, E-Mail klaus@example.org')).toEqual([
    { label: 'Telefon', value: '0123 456789' }, { label: 'E-Mail', value: 'klaus@example.org' },
  ])
  expect(contactRows('klaus@example.org · 0171 2345678')).toEqual([
    { label: 'E-Mail', value: 'klaus@example.org' }, { label: 'Telefon', value: '0171 2345678' },
  ])
  expect(contactRows('Telefon: 030 123; Fax 030 124; Mobil 0171 1')).toEqual([
    { label: 'Telefon', value: '030 123' }, { label: 'Telefax', value: '030 124' }, { label: 'Mobil', value: '0171 1' },
  ])
  expect(contactRows('Sprechzeiten montags')).toEqual([{ label: null, value: 'Sprechzeiten montags' }])
  // Durchsicht K3: Ein Komma trennt nur vor einer erkannten Telefonnummer oder E-Mail; Zeilenumbruch und Semikolon immer.
  expect(contactRows('Sprechzeiten Mo, Mi 9–12 Uhr')).toEqual([{ label: null, value: 'Sprechzeiten Mo, Mi 9–12 Uhr' }])
  expect(contactRows('Sprechzeiten Mo, Mi 9–12 Uhr, Tel. 0123 456789')).toEqual([
    { label: null, value: 'Sprechzeiten Mo, Mi 9–12 Uhr' }, { label: 'Telefon', value: '0123 456789' },
  ])
  expect(contactRows('Hausverwaltung, 2. OG\nklaus@example.org')).toEqual([
    { label: null, value: 'Hausverwaltung, 2. OG' }, { label: 'E-Mail', value: 'klaus@example.org' },
  ])
  // Der Kontakt aus dem Beispielbestand (scripts/demo-stock.mjs im Druckprobenlauf)
  expect(contactRows('Tel. 0123 456789, E-Mail klaus.wegener@example.org')).toEqual([
    { label: 'Telefon', value: '0123 456789' }, { label: 'E-Mail', value: 'klaus.wegener@example.org' },
  ])
  expect(contactRows('')).toEqual([])
  expect(contactRows(undefined)).toEqual([])
})

test('Informationsblock nach DIN 5008: Ansprechpartner, Kontakt, Ort und Datum', () => {
  expect(infoRows(letter().sender, '24.10.2026')).toEqual([
    { label: 'Ansprechpartner', value: 'Klaus Wegener' },
    { label: 'Telefon', value: '0123 456789' },
    { label: 'E-Mail', value: 'klaus@example.org' },
    { label: null, value: 'Musterstadt, 24.10.2026' },
  ])
  // Ohne Anschrift des Vermieters kein Ort; ohne Kontakt (Abschluss aus Teil 1) nur, was es gibt.
  expect(infoRows({ name: 'Klaus Wegener', returnLine: 'x' }, '24.10.2026')).toEqual([
    { label: 'Ansprechpartner', value: 'Klaus Wegener' }, { label: 'Datum', value: '24.10.2026' },
  ])
  expect(infoRows(undefined, '24.10.2026')).toEqual([{ label: 'Datum', value: '24.10.2026' }])
})

test('Kopf der Abrechnung: Mieter, Mietobjekt, Wohnung, Wohnfläche, Zeitraum und Personen', () => {
  const period = { from: '2025-01-01', to: '2025-12-31' }
  expect(statementHeadRows(st(), letter(), { period, persons: '2 Personen' }).map((r) => [r.label, plain(r.value)])).toEqual([
    ['Mieter', 'Anna Becker'],
    ['Mietobjekt', 'Lindenweg 12, 12345 Musterstadt'],
    ['Wohnung', 'EG links'],
    ['Wohnfläche', '72 m²'],
    ['Abrechnungszeitraum', '01.01.2025 – 31.12.2025 (365 Tage)'],
    ['Personen', '2 Personen'],
  ])
  // Auszug: der eigene Nutzungszeitraum daneben. Ohne Fläche (Garage, vor dieser Änderung eingefroren) keine Zeile, ohne
  // Anschrift der Name des Objekts.
  const moved = statementHeadRows(st({ periodEnd: '2025-06-30', days: 181 }), letter({ premises: undefined }), { period, persons: '1 Person' })
  expect(moved.map((r) => [r.label, plain(r.value)])).toEqual([
    ['Mieter', 'Anna Becker'],
    ['Mietobjekt', 'Lindenweg 12'],
    ['Wohnung', 'EG links'],
    ['Abrechnungszeitraum', '01.01.2025 – 31.12.2025'],
    ['Ihr Nutzungszeitraum', '01.01.2025 – 30.06.2025 (181 Tage)'],
    ['Personen', '1 Person'],
  ])
  expect(statementHeadRows(st(), letter({ premises: { address: 'X', areaM2: 64.5 } }), { period, persons: null }).find((r) => r.label === 'Wohnfläche')?.value).toBe('64,5 m²')
  // #1627: Rechnet die Abrechnung mit einer geschätzten Zimmerfläche, sagt es auch der Kopf; ein früherer Abschluss trägt die Angabe nicht.
  expect(statementHeadRows(st(), letter({ premises: { address: 'X', areaM2: 45, areaEstimated: true } }), { period, persons: null }).find((r) => r.label === 'Wohnfläche')?.value).toBe('45 m² (geschätzt)')
})

test('Fußvermerk je Seite: Abrechnung, Objekt und Wohnung, ohne Namen des Mieters', () => {
  expect(footnoteText(letter())).toBe('Nebenkostenabrechnung 2025 · Lindenweg 12, EG links')
  // Nennt die Wohnung das Objekt schon (Eigentumswohnung), steht es nicht doppelt da.
  expect(footnoteText(letter({ values: { ...values, Objekt: 'Kastanienallee 5, WE 7', Wohnung: 'WE 7, 2. OG rechts' } }))).toBe('Nebenkostenabrechnung 2025 · Kastanienallee 5, WE 7, 2. OG rechts')
})

test('Ergebniskasten ohne Zeitraum: der steht im Kopf der Abrechnung', () => {
  expect(resultRows(st(), 30).map((r) => r.label)).toEqual(['Ihre Kosten', 'Ihre Vorauszahlungen', 'Nachzahlung', 'Zahlbar'])
})

// #1038: Nennt der Text der Nachzahlung {Zahlungstag}, nennt der Ergebniskasten denselben Tag statt der Frist nach Zugang.
test('#1038: Zahlungstag im Ergebniskasten nur, wenn der Text ihn nennt', () => {
  const withDay = letter({ texts: { backPayment: 'Bitte zahlen Sie bis zum {Zahlungstag}.' } as StatementLetter['texts'], values: { ...values, Zahlungsfrist: '30' } })
  expect(payOnOf(withDay, '2026-03-15')).toBe('2026-04-14')
  expect(payOnOf(letter({ texts: { backPayment: 'Innerhalb von {Zahlungsfrist} Tagen.' } as StatementLetter['texts'] }), '2026-03-15')).toBe(null)
  expect(payOnOf(withDay, '2026-03-15', 14)).toBe('2026-03-29')
  expect(resultRows(st(), 30, null, null, '2026-04-14').map((r) => [r.label, plain(r.value)]).at(-1)).toEqual(['Zahlbar', 'bis zum 14.04.2026'])
  // Die Lastschrift geht vor
  expect(resultRows(st(), 30, null, '2026-04-20', '2026-04-14').map((r) => r.label).at(-1)).toBe('Einzug')
})

test('§ 35a EStG als Tabelle: Leistung, Gesamtbetrag, Lohnanteil, Ihr Anteil', () => {
  const rows = [
    { costItemId: 'k1', category: 'Hauswart', description: 'Hausmeisterdienst', totalCents: 180000, keyLabel: 'Wohnfläche', shareCents: 48000, labor35aCents: 40000 },
    { costItemId: 'k2', category: 'Grundsteuer', description: 'Grundsteuer', totalCents: 61240, keyLabel: 'Wohnfläche', shareCents: 16331, labor35aCents: 0 },
    { costItemId: 'k3', category: 'Schornsteinfeger', description: 'Schornsteinfeger', totalCents: 9530, keyLabel: 'Wohnfläche', shareCents: 2541, labor35aCents: 1685 },
  ]
  const show = (t: ReturnType<typeof labor35aTable>) => ({ full: t.full, rows: t.rows.map((r) => ({ ...r, total: plain(r.total), labor: plain(r.labor), share: plain(r.share) })) })
  const full = labor35aTable(st({ rows }), letter({ labor35a: { k1: { amountCents: 180000, laborCents: 150000 }, k3: { amountCents: 9530, laborCents: 6320 } } }))
  expect(show(full)).toEqual({ full: true, rows: [
    { service: 'Hauswart: Hausmeisterdienst', total: '1.800,00 €', labor: '1.500,00 €', share: '400,00 €' },
    { service: 'Schornsteinfeger', total: '95,30 €', labor: '63,20 €', share: '16,85 €' },
  ] })
  // Durchsicht K2: Ein Anschreiben, das vor dieser Änderung eingefroren wurde, kennt Rechnungsbetrag und Lohnanteil nicht;
  // dann stehen nur Leistung und Ihr Anteil da, keine leeren Spalten.
  expect(show(labor35aTable(st({ rows }), letter()))).toEqual({ full: false, rows: [
    { service: 'Hauswart: Hausmeisterdienst', total: '', labor: '', share: '400,00 €' },
    { service: 'Schornsteinfeger', total: '', labor: '', share: '16,85 €' },
  ] })
  expect(labor35aTable(st({ rows }), null).full).toBe(false)
})

// Praxistest: Ohne Namen des Vermieters druckte das Anschreiben weder Absender noch Unterschrift, ohne Warnung.
describe('Absender fehlt (senderMissing)', () => {
  test('ohne Namen und ohne Unterschrift fehlt der Absender; ein Name an einer der beiden Stellen genügt', () => {
    expect(senderMissing({ sender: '', signature: '', paper: false })).toBe(true)
    expect(senderMissing({ sender: '  ', signature: null, paper: false })).toBe(true)
    expect(senderMissing({ sender: 'Max Vermieter', signature: '', paper: false })).toBe(false)
    // Eine eigene Unterschrift nennt den Erklärenden ebenso (§ 126b BGB verlangt keinen Briefkopf).
    expect(senderMissing({ sender: '', signature: 'Erika Muster', paper: false })).toBe(false)
  })

  test('mit Briefpapier trägt das Papier den Absender; Mietfuchs sieht es nicht und warnt nicht', () => {
    expect(senderMissing({ sender: '', signature: '', paper: true })).toBe(false)
  })
})

// Systemprüfung: Ohne IBAN bat der Brief um Überweisung der Nachzahlung, ohne ein Konto zu nennen, und nichts wies darauf hin.
describe('Bankverbindung fehlt (ibanMissing)', () => {
  const sentence = 'Es ergibt sich eine Nachzahlung von 120,00 €. Bitte überweisen Sie den Betrag innerhalb von 30 Tagen nach Zugang dieser Abrechnung.'
  const missing = (over: Partial<Parameters<typeof ibanMissing>[0]> = {}) => ibanMissing({ balanceCents: -12000, iban: '', sentence, paper: false, ...over })

  test('nur bei einer Nachzahlung, deren Satz zur Überweisung auffordert und kein Konto nennt', () => {
    expect(missing()).toBe(true)
    expect(missing({ iban: 'DE02 1203 0000 0000 2020 51' })).toBe(false)
    // Guthaben und ausgeglichen: Es ist nichts zu überweisen.
    expect(missing({ balanceCents: 12000 })).toBe(false)
    expect(missing({ balanceCents: 0 })).toBe(false)
  })

  // Durchsicht (S2): wie beim Absender. Mit Briefpapier trägt das Papier die Bankverbindung, und Mietfuchs sieht es nicht.
  test('mit Briefpapier kein Hinweis', () => {
    expect(missing({ paper: true })).toBe(false)
  })

  test('wer bar oder per Lastschrift kassiert und den Satz so schreibt, bekommt keinen Hinweis; im Zweifel keiner', () => {
    expect(missing({ sentence: 'Die Nachzahlung von 120,00 € ziehe ich mit der nächsten Miete per Lastschrift ein.' })).toBe(false)
    expect(missing({ sentence: '' })).toBe(false)
    expect(missing({ sentence: null })).toBe(false)
    // Durchsicht (S2): Das Wort allein ist keine Aufforderung, und eine verneinte ist keine.
    expect(missing({ sentence: 'Bitte keine Überweisung, ich buche den Betrag ab.' })).toBe(false)
    expect(missing({ sentence: 'Bitte überweisen Sie nichts, ich buche den Betrag von 120,00 € ab.' })).toBe(false)
    expect(missing({ sentence: 'Eine Überweisung ist nicht nötig.' })).toBe(false)
    // Die Verneinung eines anderen Satzes zählt nicht.
    expect(missing({ sentence: 'Ihre Vorauszahlungen haben nicht gereicht. Bitte überweisen Sie 120,00 €.' })).toBe(true)
    // Das Konto steht im eigenen Text statt im Platzhalter.
    expect(missing({ sentence: 'Bitte überweisen Sie 120,00 € auf das Konto DE02 1203 0000 0000 2020 51.' })).toBe(false)
    expect(missing({ sentence: 'Bitte überweisen Sie 120,00 € auf das Konto DE02120300000000202051.' })).toBe(false)
  })
})

// #760 Punkt 1: Nimmt ein Fehler Kosten aus der Verteilung, kündigt der Brief keine Erstattung und keine Anpassung an.
describe('Vorläufiger Stand (#760)', () => {
  const u = { cents: 372000, items: ['Heizöl'], errors: [] }
  const texts = { ...letter().texts, subject: 'Betreff', intro: 'Einleitung.', credit: 'Es ergibt sich ein Guthaben von 2.400,00 €. Der Betrag wird Ihnen erstattet.', adjustSuggestion: 'Neue Vorauszahlung 100,00 €.', receipts: 'Belege.', greeting: 'Gruß' } as StatementLetter['texts']
  const withCredit = letter({ texts, adjustment: { mode: 'suggestion', newCents: 10000 } })
  test('Anschreiben: statt Guthaben und Anpassung der Satz zum vorläufigen Stand, an derselben Stelle', () => {
    const blocks = letterParagraphs(withCredit, 240000, { date: '2026-02-01', attachments: 0 }, u)
    expect(blocks.map((p) => p.block)).toEqual(['subject', 'intro', 'provisional', 'receipts', 'greeting'])
    expect(plain(blocks.find((p) => p.block === 'provisional')?.text ?? '')).toBe('Diese Abrechnung ist vorläufig: Kosten von 3.720,00 € („Heizöl“) sind darin noch nicht verteilt, weil Angaben dazu fehlen oder sich widersprechen. Ein Guthaben oder eine Nachzahlung ergibt sich erst aus der vollständigen Abrechnung.')
    // Ohne nicht verteilte Kosten wie bisher.
    expect(letterParagraphs(withCredit, 240000, { date: '2026-02-01', attachments: 0 }).map((p) => p.block)).toEqual(['subject', 'intro', 'credit', 'adjustSuggestion', 'receipts', 'greeting'])
  })
  test('Ohne Anschreiben unter der Tabelle ebenso', () => {
    expect(statementParagraphs(withCredit, 240000, { date: '2026-02-01', attachments: 0 }, u).map((p) => p.block)).toEqual(['provisional', 'receipts'])
    expect(statementParagraphs(withCredit, 240000, { date: '2026-02-01', attachments: 0 }, null).map((p) => p.block)).toEqual(['credit', 'adjustSuggestion', 'receipts'])
  })
  test('Ergebniskasten: kein Guthaben, sondern vorläufig mit dem Betrag, der nicht verteilt ist', () => {
    expect(resultRows(st({ balanceCents: 240000 }), 30, u).map((r) => [r.label, plain(r.value)])).toEqual([
      ['Ihre Kosten', '3.500,54 €'], ['Ihre Vorauszahlungen', '3.360,00 €'], ['Ergebnis', 'vorläufig'], ['Nicht verteilt', '3.720,00 €'],
    ])
    expect(balanceLabel(240000, false, u)).toBe('Vorläufiges Ergebnis: Kosten von 3.720,00 € sind noch nicht verteilt'.replace(' €', ' €'))
    expect(balanceLabel(240000, false, null)).toBe('Guthaben zu Ihren Gunsten')
  })
})

test('#698 § 35a nach Art: Gruppen in der Reihenfolge des Musters mit den Zwischensummen des Servers, Fehlendes zuletzt', () => {
  const row = (costItemId: string, labor35aCents: number, labor35aKind?: 'handwerk' | 'dienstleistung') =>
    ({ costItemId, category: 'Hauswart', description: costItemId, totalCents: 180000, keyLabel: 'Wohnfläche', shareCents: 48000, labor35aCents, ...(labor35aKind ? { labor35aKind } : {}) })
  const rows = [row('Dach', 100, 'handwerk'), row('Alt', 50), row('Garten', 200, 'dienstleistung'), row('Aufzug', 300, 'handwerk')]
  const s = st({ rows, total35aByKind: { dienstleistung: 200, handwerk: 400, ohneAngabe: 50 } })
  expect(labor35aTable(s, null).groups.map((g) => [g.group, g.rows.length, plain(g.subtotal)])).toEqual([
    ['dienstleistung', 1, '2,00 €'], ['handwerk', 2, '4,00 €'], ['ohneAngabe', 1, '0,50 €'],
  ])
  expect(labor35aKindMissing(s)).toContain('„Alt“')
  // ohne Summen je Art (jeder frühere Abschluss) die eine Liste wie zuvor
  expect(labor35aTable(st({ rows: [row('Alt', 50)] }), null).groups).toEqual([])
  expect(labor35aKindMissing(st({ rows: [row('Dach', 100, 'handwerk')] }))).toBeNull()
})

test('#316 E26 Bescheinigung nach § 35a EStG: bei Gewerbe ein Satz statt der Tabelle, ohne Wahl wie heute', () => {
  expect(labor35aNotApplicable({ unitKind: 'gewerbe', total35aCents: 1200 })).toBe('Für Gewerbe gibt es keine Bescheinigung nach § 35a EStG.')
  expect(labor35aNotApplicable({ unitKind: 'gewerbe', total35aCents: 0 })).toBeNull()
  expect(labor35aNotApplicable({ total35aCents: 1200 })).toBeNull()
  expect(labor35aNotApplicable({ unitKind: 'wohnung', total35aCents: 1200 })).toBeNull()
})

// #316, S1-6b: Die Abrechnung eines Mieters mit Umsatzsteuer ist eine Rechnung: Kopf mit Rechnungsnummer (sobald
// ausgestellt) und Steuernummer, Ergebniskasten mit den Kosten samt Steuer. Ohne Steuer wie bisher.
const shopCharge = {
  costsCents: 273700, netCents: 230000, exemptCents: 0, outputVatCents: 43700, assignedInputVatCents: 20400, byRate: [{ rate: 19, included: false, netCents: 230000, vatCents: 43700 }],
  prepayment: { grossCents: 285600, netCents: 240000, vatCents: 45600, invoiced: true, openGrossCents: 0, openVatCents: 0 },
  balance: { grossCents: 11900, netCents: 10000, vatCents: 1900 },
}
const shop = (over: Partial<Statement> = {}) => st({ totalShareCents: 250400, prepaymentCents: 285600, balanceCents: 11900, charge: shopCharge, ...over })
const vatPeriod = { from: '2025-01-01', to: '2025-12-31' }
const vatValues = { ...values, Rechnungsnummer: 'LW-2025-B-0001', SteuernummerVermieter: '12/345/67890' } as StatementLetter['values']

test('USt: Ergebniskasten des Ladens nennt die Kosten samt Umsatzsteuer', () => {
  expect(resultRows(shop(), 30).map((r) => [r.label, plain(r.value)])).toEqual([
    ['Ihre Kosten (mit Umsatzsteuer)', '2.737,00 €'], ['Ihre Vorauszahlungen', '2.856,00 €'], ['Guthaben', '119,00 €'],
  ])
  expect([resultRows(st(), 30)[0]?.label, plain(resultRows(st(), 30)[0]?.value ?? '')]).toEqual(['Ihre Kosten', '3.500,54 €'])
})

test('USt: Kopf der Rechnung mit Rechnungsnummer und Steuernummer; ohne Steuer keine Zeilen', () => {
  const rows = statementHeadRows(shop(), letter({ values: vatValues }), { period: vatPeriod, persons: null })
  expect(rows.slice(-2)).toEqual([{ label: 'Rechnung Nr.', value: 'LW-2025-B-0001' }, { label: 'Steuernummer', value: '12/345/67890' }])
  const noNumber = statementHeadRows(shop(), letter({ values: { ...vatValues, Rechnungsnummer: '' } }), { period: vatPeriod, persons: null })
  expect(noNumber.map((r) => r.label)).not.toContain('Rechnung Nr.')
  expect(statementHeadRows(st(), letter({ values: vatValues }), { period: vatPeriod, persons: null }).map((r) => r.label)).not.toContain('Steuernummer')
})

// Durchsicht von S1-6b, S3 und K1: Ergebniskasten und Tabelle nehmen dieselbe Bedingung; die Kopfzeile nennt die Art der Nummer.
test('Durchsicht S3: mit nicht verteilten Kosten nennt der Ergebniskasten wie die Tabelle keine Kosten mit Umsatzsteuer', () => {
  const undistributed = { cents: 5000, items: ['Hauswart'], errors: [] }
  expect(printsAsInvoice(shop(), null)).toBe(true)
  expect(printsAsInvoice(shop(), undistributed)).toBe(false)
  expect(printsAsInvoice(shop(), null, true)).toBe(false)
  expect(resultRows(shop(), 30, undistributed)[0]?.label).toBe('Ihre Kosten')
})

test('Durchsicht K1: Kopfzeile „USt-IdNr.“, wenn das Anschreiben eine USt-IdNr. trägt', () => {
  const rows = statementHeadRows(shop(), letter({ values: { ...vatValues, SteuernummerVermieter: 'DE123456789' } }), { period: vatPeriod, persons: null })
  expect(rows.at(-1)).toEqual({ label: 'USt-IdNr.', value: 'DE123456789' })
})

// #316 (S1-7.2, Fall G4): Das Anschreiben einer Berichtigung sagt, welche Rechnung sie berichtigt, warum, was aus dem
// früheren Ergebnis wird und dass die Steuer aus den Vorauszahlungen zurückgeht; ein fester Absatz vor dem Ergebnis.
describe('Berichtigung im Anschreiben (#316, G4)', () => {
  const texts = { ...letter().texts, subject: 'Betreff', intro: 'Einleitung.', backPayment: 'Es ergibt sich eine Nachzahlung von 104,00 €.', credit: 'Guthaben.', receipts: 'Belege.', greeting: 'Gruß' } as StatementLetter['texts']
  const correction = { number: 'HS4K-K-2025-M7K3-20270915093012', corrects: 'HS4K-B-2025-M7K3-20260315093012', correctsOn: '2026-03-15', reason: 'withdrawn' as const, previousBalanceCents: 11900, prepaymentVatRefundCents: 45600, issuedOn: '2027-09-15' }
  const g4 = 'Diese Abrechnung (Rechnung Nr. HS4K-K-2025-M7K3-20270915093012) berichtigt die Rechnung Nr. HS4K-B-2025-M7K3-20260315093012 vom 15.03.2026, ' +
    'weil die Option zur Umsatzsteuer zurückgenommen ist und das Finanzamt der Berichtigung zugestimmt hat. ' +
    'Die bisherige Rechnung wies ein Guthaben von 119,00 € aus, jetzt ergibt sich eine Nachzahlung von 104,00 €. ' +
    'Ihre Vorauszahlungen sind deshalb ohne Umsatzsteuer abgesetzt; die darin gezahlte Umsatzsteuer von 456,00 € wird Ihnen erstattet bzw. im Mietkonto gutgeschrieben.'
  const print = { date: '2027-09-20', attachments: 0 }
  test('Anschreiben: Absatz vor dem Satz zur Nachzahlung, Wortlaut im Fall G4', () => {
    const blocks = letterParagraphs(letter({ texts, correction }), -10400, print)
    expect(blocks.map((p) => p.block)).toEqual(['subject', 'intro', 'correction', 'backPayment', 'receipts', 'greeting'])
    expect(plain(blocks.find((p) => p.block === 'correction')?.text ?? '')).toBe(g4)
  })
  test('Ohne Anschreiben unter der Tabelle ebenso; ohne Berichtigung wie bisher', () => {
    expect(statementParagraphs(letter({ texts, correction }), -10400, print).map((p) => p.block)).toEqual(['correction', 'backPayment', 'receipts'])
    expect(letterParagraphs(letter({ texts }), -10400, print).map((p) => p.block)).toEqual(['subject', 'intro', 'backPayment', 'receipts', 'greeting'])
    expect(statementParagraphs(letter({ texts }), -10400, print).map((p) => p.block)).toEqual(['backPayment', 'receipts'])
  })
  test('Gleiches Ergebnis, andere Gründe, ohne Steuer aus den Vorauszahlungen', () => {
    const same = letterParagraphs(letter({ texts, correction: { ...correction, reason: 'reopen', previousBalanceCents: 5000, prepaymentVatRefundCents: 0 } }), 5000, print)
    expect(plain(same.find((p) => p.block === 'correction')?.text ?? '')).toBe('Diese Abrechnung (Rechnung Nr. HS4K-K-2025-M7K3-20270915093012) berichtigt die Rechnung Nr. HS4K-B-2025-M7K3-20260315093012 vom 15.03.2026, ' +
      'weil sich Angaben der Abrechnung geändert haben. Am Ergebnis ändert sich nichts: Es bleibt bei einem Guthaben von 50,00 €.')
    const left = letterParagraphs(letter({ texts, correction: { ...correction, reason: 'usageLeft', previousBalanceCents: -2000, prepaymentVatRefundCents: 0 } }), 0, print)
    expect(plain(left.find((p) => p.block === 'correction')?.text ?? '')).toContain('weil die Voraussetzungen für die Umsatzsteuer auf die Miete entfallen sind. Die bisherige Rechnung wies eine Nachzahlung von 20,00 € aus, jetzt ergibt sich weder eine Nachzahlung noch ein Guthaben.')
  })
  test('Kopf der Aufstellung (Seite und Druck): eine Zeile mit der berichtigten Rechnung und beiden Ergebnissen', () => {
    expect(plain(correctionLine(letter({ correction }), -10400) ?? '')).toBe('Berichtigung der Rechnung Nr. HS4K-B-2025-M7K3-20260315093012 vom 15.03.2026: bisher Guthaben 119,00 €, jetzt Nachzahlung 104,00 €.')
    expect(plain(correctionLine(letter({ correction: { ...correction, previousBalanceCents: -10400 } }), -10400) ?? '')).toBe('Berichtigung der Rechnung Nr. HS4K-B-2025-M7K3-20260315093012 vom 15.03.2026: Ergebnis unverändert, Nachzahlung 104,00 €.')
    expect(correctionLine(letter(), -10400)).toBeNull()
    expect(correctionLine(null, -10400)).toBeNull()
  })
  // Durchsicht F3: Nachträglich über „Rechnung ausstellen“ ausgestellt, trüge das Anschreiben mit dem Absatz sonst den Tag
  // der Zustellung des Abschlusses und läge vor der Berichtigung, die es nennt.
  test('Datum des Anschreibens: nie vor dem Tag der Berichtigung; ohne Berichtigung wie bisher', () => {
    expect(letterDateOf('2027-03-01', letter({ correction }), '2027-10-01')).toBe('2027-09-15')
    expect(letterDateOf('2027-09-20', letter({ correction }), '2027-10-01')).toBe('2027-09-20')
    expect(letterDateOf(null, letter({ correction }), '2027-10-01')).toBe('2027-10-01')
    expect(letterDateOf('2027-03-01', letter(), '2027-10-01')).toBe('2027-03-01')
    expect(letterDateOf(null, null, '2027-10-01')).toBe('2027-10-01')
  })
})

// Praxistest 0.22: Ein Laden zeigte im Kopf „Wohnung EG Laden“, „Wohnfläche“ und „0 Personen“. Mit gewählter Art nennt der
// Kopf sie, die Fläche heißt „Fläche“, und Personen stehen nur, wenn eine Zeile nach Personen verteilt.
test('Kopf der Abrechnung bei Gewerbe: Art statt Wohnung, Fläche, Personen nur beim Personenschlüssel', () => {
  const period = { from: '2025-01-01', to: '2025-12-31' }
  // Die Beschriftungen trägt der Stand (Durchsicht S3, vom Server beim Rechnen gesetzt).
  const laden = st({ unitName: 'EG Laden', unitKind: 'gewerbe', persons: 0, personDays: 0, headLabels: { unit: 'Gewerbeeinheit', area: 'Fläche', persons: false } })
  const rows = statementHeadRows(laden, letter(), { period, persons: '0 Personen' }).map((r) => r.label)
  expect(rows).toEqual(['Mieter', 'Mietobjekt', 'Gewerbeeinheit', 'Fläche', 'Abrechnungszeitraum'])
  const nachPersonen = st({ unitKind: 'gewerbe', persons: 3, headLabels: { unit: 'Gewerbeeinheit', area: 'Fläche', persons: true } })
  expect(statementHeadRows(nachPersonen, letter(), { period, persons: '3 Personen' }).map((r) => r.label)).toContain('Personen')
  // Ein älterer Stand ohne Beschriftungen druckt wie damals; eine Wohnung zeigt Personen wie bisher.
  expect(statementHeadRows(st({ unitKind: 'gewerbe' }), letter(), { period, persons: '2 Personen' }).map((r) => r.label)).toEqual(['Mieter', 'Mietobjekt', 'Wohnung', 'Wohnfläche', 'Abrechnungszeitraum', 'Personen'])
  expect(statementHeadRows(st({ unitKind: 'wohnung' }), letter(), { period, persons: '2 Personen' }).map((r) => r.label)).toContain('Personen')
})

// #945: Zahlt der Mieter per Lastschrift, nennt der Ergebniskasten den Tag des Einzugs statt der Zahlungsfrist, und das
// Anschreiben setzt beim Druck den Tag aus Datum des Briefs und eingefrorener Zahlungsfrist ein.
test('#945: Lastschrift: Einzugstag im Anschreiben und im Ergebniskasten', () => {
  const debit = letter({ debit: true, values: { ...values, Zahlungsfrist: '21' } as StatementLetter['values'], texts: { backPayment: 'Bitte überweisen Sie.', backPaymentDebit: 'Eingezogen am {Einzugstag}.' } as StatementLetter['texts'] })
  expect(letterParagraphs(debit, -14054, { date: '2026-03-15', attachments: 0 }).map((p) => [p.block, p.text])).toEqual([['backPaymentDebit', 'Eingezogen am 05.04.2026.']])
  expect(statementParagraphs(debit, -14054, { date: '2026-03-15', attachments: 0 }).map((p) => p.block)).toEqual(['backPaymentDebit'])
  expect(resultRows(st(), 21, null, '2026-04-05').slice(-1)).toEqual([{ label: 'Einzug', value: 'per Lastschrift am 05.04.2026' }])
  expect(resultRows(st({ balanceCents: 4000 }), 21, null, '2026-04-05').map((r) => r.label)).toEqual(['Ihre Kosten', 'Ihre Vorauszahlungen', 'Guthaben'])
  expect(resultRows(st(), 21).slice(-1)).toEqual([{ label: 'Zahlbar', value: 'innerhalb von 21 Tagen nach Zugang' }])
})

// #1011: Mit dem Schalter „Mieternummer“ steht die Nummer im Informationsblock des Briefs und im Kopf der Aufstellung,
// aus dem Anschreiben (abgeschlossen eingefroren), sonst vom Mietverhältnis; ohne Schalter oder ohne Nummer nichts.
test('#1011: Mieternummer im Informationsblock und im Kopf der Aufstellung, nur mit Schalter', () => {
  // Offen: das Anschreiben rechnet heute, ohne Nummer darin gilt die beim Mietverhältnis.
  expect(tenantNumberShown(letter({ values: { ...values, Mieternummer: 'M-4711' } }), { tenantNumber: 'M-9999' }, true, false)).toBe('M-4711')
  expect(tenantNumberShown(letter(), { tenantNumber: 'M-9999' }, true, false)).toBe('M-9999')
  expect(tenantNumberShown(letter({ values: { ...values, Mieternummer: 'M-4711' } }), { tenantNumber: 'M-9999' }, false, false)).toBe(null)
  expect(tenantNumberShown(null, {}, true, false)).toBe(null)
  expect(tenantNumberShown(null, { tenantNumber: '  ' }, true, false)).toBe(null)
  // Abgeschlossen (Durchsicht): nur die eingefrorene Nummer, damit der Nachdruck wortgleich bleibt. Fehlt sie im Stand
  // (vor #1011 oder ohne Nummer abgeschlossen), bleibt das Feld leer, auch wenn heute eine eingetragen ist.
  expect(tenantNumberShown(letter({ values: { ...values, Mieternummer: 'M-4711' } }), { tenantNumber: 'M-9999' }, true, true)).toBe('M-4711')
  expect(tenantNumberShown(letter(), { tenantNumber: 'M-9999' }, true, true)).toBe(null)
  expect(tenantNumberShown(null, { tenantNumber: 'M-9999' }, true, true)).toBe(null)

  const info = infoRows(letter().sender, '24.10.2026', 'M-4711')
  expect(info.map((r) => r.label)).toContain('Mieternummer')
  expect(info.at(-1)?.value).toContain('24.10.2026')
  expect(infoRows(letter().sender, '24.10.2026')).toEqual(infoRows(letter().sender, '24.10.2026', null))
  expect(infoRows(letter().sender, '24.10.2026', null).map((r) => r.label)).not.toContain('Mieternummer')

  const head = statementHeadRows(st(), letter(), { period: vatPeriod, persons: null, tenantNumber: 'M-4711' })
  expect(head.slice(0, 2)).toEqual([{ label: 'Mieter', value: st().tenantName }, { label: 'Mieternummer', value: 'M-4711' }])
  expect(statementHeadRows(st(), letter(), { period: vatPeriod, persons: null }).map((r) => r.label)).not.toContain('Mieternummer')
})

// #1021: Der Vorbehalt steht nach Ergebnis und Anpassung, mit und ohne Anschreiben; ohne ihn bleibt alles gleich.
test('Vorbehalt je Kostenart: ein fester Absatz nach dem Ergebnis', () => {
  const texts = { ...letter({}).texts, subject: 'S', intro: 'I', backPayment: 'N', receipts: 'B', greeting: 'G' }
  const reservation = reservationParagraph(['Grundsteuer'])
  const print = { date: '2026-03-01', attachments: 0 }
  const blocks = (l: ReturnType<typeof letter>) => letterParagraphs(l, -100, print).map((p) => p.block)
  const plainBlocks = blocks(letter({ texts }))
  const withIt = blocks(letter({ texts, reservation }))
  expect(withIt.filter((b) => b !== 'reservation')).toEqual(plainBlocks)
  expect(withIt[withIt.indexOf('reservation') - 1]).toBe('backPayment')
  expect(withIt[withIt.indexOf('reservation') + 1]).toBe('receipts')
  expect(statementParagraphs(letter({ texts, reservation }), -100, print).map((p) => p.block)).toContain('reservation')
  expect(reservation).toContain('„Grundsteuer“')
  // ohne jeden Baustein danach
  expect(blocks(letter({ texts: Object.fromEntries(Object.keys(texts).map((k) => [k, ''])) as typeof texts, reservation }))).toEqual(['reservation'])
})
