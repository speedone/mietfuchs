// Die CSV-Datei der Bank (#1018): Spalten, Vorspann, Vorgemerktes, letzter Tag und Konto. Aufbau der Dateien nach öffentlich
// beschriebenen Umsatzexporten, Inhalt erfunden.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { looksLikeBankFile, isTableFile } from '../src/bank/read.ts'
import { bankTableDecisionsOf, readBankTable, type BankTableContext, type BankTableRead } from '../src/bank/table.ts'
import type { BankTableDecisions } from '../../shared/bankTable.ts'

const OWN = 'DE89370400440532013000'
const TENANT = 'DE02120300000000202051'
const CTX: BankTableContext = { accounts: [], today: '2026-02-20' }
const read = (csv: string | Buffer, decisions: Partial<BankTableDecisions> = {}, ctx: Partial<BankTableContext> = {}): BankTableRead => {
  const r = readBankTable(typeof csv === 'string' ? Buffer.from(csv) : csv, { values: {}, ...decisions }, { ...CTX, ...ctx })
  assert.ok('preview' in r, JSON.stringify(r))
  return r
}
const yes = (day: string) => ({ values: { [`complete:${day}`]: 'yes', allCredits: 'yes' } })
const entries = (r: BankTableRead) => (r.read?.statements ?? []).flatMap((s) => s.entries.map((e) => [e.bookingDate, e.amountCents, e.counterpartyName, e.counterpartyIban, e.purpose]))
const targets = (r: BankTableRead) => r.preview.columns.map((c) => c.target)
const notes = (r: BankTableRead) => r.preview.notices.map((n) => n.text).join('\n')

const CAMT_HEAD = '"Auftragskonto";"Buchungstag";"Valutadatum";"Buchungstext";"Verwendungszweck";"Glaeubiger ID";"Kundenreferenz (End-to-End)";"Beguenstigter/Zahlungspflichtiger";"Kontonummer/IBAN";"BIC (SWIFT-Code)";"Betrag";"Waehrung";"Info"\n'
const camtRow = (day: string, amount: string, { info = 'Umsatz gebucht', name = 'Erika Muster', iban = TENANT, text = 'GUTSCHR. UEBERWEISUNG', purpose = 'Miete', own = OWN, currency = 'EUR' } = {}) =>
  `"${own}";"${day}";"${day}";"${text}";"${purpose}";"";"NOTPROVIDED";"${name}";"${iban}";"X";"${amount}";"${currency}";"${info}"\n`

test('#1018 eigenes Konto in der Spalte, zweistelliges Jahr, Vorgemerktes', () => {
  const csv = CAMT_HEAD + camtRow('05.02.26', '850,00', { info: 'Umsatz vorgemerkt' }) + camtRow('04.02.26', '850,00') + camtRow('03.02.26', '-1143,41', { name: 'Medien GmbH', iban: '', text: 'FOLGELASTSCHRIFT', purpose: 'EREF+25SVWZ+Rechnung 7' })
  const open = read(csv)
  assert.deepEqual(targets(open), ['account', 'bookingDate', 'valueDate', 'bookingText', 'purpose', null, 'reference', 'party', 'partyIban', null, 'amount', 'currency', 'status'])
  assert.deepEqual([open.read, open.preview.questions.map((q) => q.id)], [null, ['complete:2026-02-04']])
  const r = read(csv, yes('2026-02-04'))
  assert.deepEqual(entries(r), [['2026-02-04', 85000, 'Erika Muster', TENANT, 'Miete'], ['2026-02-03', -114341, 'Medien GmbH', null, 'Rechnung 7']])
  assert.deepEqual([r.read?.statements[0]?.accountIban, r.read?.statements[0]?.createdAt, r.read?.statements[0]?.entries[0]?.endToEndId, r.read?.pendingSkipped], [OWN, '2026-02-05', null, 1])
  assert.match(notes(r), /Ein Umsatz ist erst vorgemerkt \(Zeile 2\)/)
  assert.deepEqual(r.preview.sums, { count: 2, from: '2026-02-03', to: '2026-02-04', credits: 1, creditCents: 85000, debits: 1, debitCents: 114341 })
})

test('#1018 langer Vorspann mit Konto und Tag der Datei, Windows-1252: nichts zu fragen', () => {
  const text = ['Umsatzanzeige;Datei erstellt am: 09.02.2026 15:23', '', `IBAN;${OWN.replace(/(.{4})/g, '$1 ')}`, 'Kontoname;Girokonto', 'Bank;Beispielbank', 'Kunde;Max Muster', 'Zeitraum;01.01.2026 - 09.02.2026', 'Saldo;66.331,90;EUR', '', 'Sortierung;Datum absteigend', '',
    'In der CSV-Datei finden Sie alle bereits gebuchten Umsätze. Vorgemerkte Umsätze sind nicht dabei.', '', 'Buchung;Wertstellungsdatum;Auftraggeber/Empfänger;Buchungstext;Verwendungszweck;Betrag;Währung',
    '09.02.2026;09.02.2026;Käthe Öl;Gutschrift;Miete heute;700,00;EUR', '08.02.2026;08.02.2026;Käthe Öl;Gutschrift;Miete;1.200,00;EUR', ''].join('\r\n')
  const r = read(Buffer.from(text, 'latin1'), { values: { allCredits: 'yes' } })
  assert.deepEqual([r.preview.questions.filter((q) => q.id !== 'allCredits'), r.preview.headerLine, r.read?.statements[0]?.accountIban, r.read?.statements[0]?.createdAt], [[], 14, OWN, '2026-02-09'])
  assert.deepEqual(entries(r)[1], ['2026-02-08', 120000, 'Käthe Öl', null, 'Miete'])
  assert.match(notes(r), /keine IBAN der Gegenseite/)
})

test('#1018 Name je Richtung aus zwei Spalten, Betrag ohne Cent', () => {
  const csv = `\ufeff"Girokonto";"${OWN}"\n""\n"Kontostand vom 09.02.2026:";"4.093,32 €"\n""\n"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID"\n`
    + `"08.02.26";"08.02.26";"Gebucht";"Erika Muster";"Max Eigen";"Miete";"Eingang";"${TENANT}";"850";""\n"05.02.26";"05.02.26";"Gebucht";"Max Eigen";"Bau GmbH";"Farbe";"Ausgang";"";"-62,3";""\n`
  const r = read(csv, yes('2026-02-08'))
  assert.deepEqual(entries(r), [['2026-02-08', 85000, 'Erika Muster', TENANT, 'Miete'], ['2026-02-05', -6230, 'Bau GmbH', null, 'Farbe']])
})

test('#1018 Soll und Haben: als zwei Spalten, neben „Betrag“, als Kennzeichen mit und ohne Namen', () => {
  const two = `Buchungstag;Wert;Begünstigter / Auftraggeber;Verwendungszweck;IBAN / Kontonummer;Soll;Haben;Währung\n2.2.2026;2.2.2026;Bau GmbH;Farbe;;-74,8;;EUR\n1.2.2026;1.2.2026;Erika Muster;Miete;${TENANT};;850;EUR\nKontostand;2.2.2026;;;;;1.000,00;EUR\n`
  const answer = { values: { 'complete:2026-02-02': 'yes', 'iban:': OWN } }
  const r = read(two, answer)
  assert.deepEqual(entries(r).map((e) => e[1]), [-7480, 85000])
  assert.match(notes(r), /Salden und Summen .*: Zeile 4 „Kontostand“ 1\.000,00/)
  assert.deepEqual(entries(read(two.replace(';-74,8;;', ';74,80;;'), answer)).map((e) => e[1]), [-7480, 85000], 'Soll ohne Minus')
  const both = 'Buchungstag;Wert;Verwendungszweck;Betrag;Soll;Haben;Währung\n2.2.2026;2.2.2026;Farbe;-74,8;-74,8;;EUR\n1.2.2026;1.2.2026;Miete;850;;850;EUR\n'
  assert.deepEqual([targets(read(both)), entries(read(both, answer)).map((e) => e[1])], [['bookingDate', 'valueDate', 'purpose', 'amount', null, null, 'currency'], [-7480, 85000]])
  for (const name of ['Soll/Haben', ' ']) {
    const flag = `"Buchungstag";"Valuta";"Empfänger/Zahlungspflichtiger";"Vorgang/Verwendungszweck";"Währung";"Umsatz";"${name}"\n"02.02.2026";"02.02.2026";"Bau GmbH";"Farbe\nund Lack";"EUR";"74,80";"S"\n"01.02.2026";"01.02.2026";"Erika Muster";"Miete";"EUR";"850,00";"H"\n"31.01.2026";"";"";"";"Anfangssaldo";"100,00";"H"\n`
    assert.deepEqual(entries(read(flag, answer)).map((e) => [e[1], e[4]]), [[-7480, 'Farbe und Lack'], [85000, 'Miete']], name)
  }
})

test('#1018 ohne Kopfzeile zeigt der Inhalt Tag, Betrag, Text und Konto', () => {
  const r = read(`03.02.2026;Überweisung ERIKA MUSTER ${TENANT} Miete;850,00;;;;'${OWN}'\n03.02.2026;Lastschrift Bau GmbH;-24,00;;;;'${OWN}'\n`, yes('2026-02-03'))
  assert.deepEqual([targets(r), entries(r).map((e) => e[1]), r.read?.statements[0]?.accountIban], [['bookingDate', 'purpose', 'amount', null, null, null, 'account'], [85000, -2400], OWN])
})

test('#1018 zwei gleiche Umsätze am selben Tag bleiben zwei, eine Datei mit zwei Konten sind zwei Auszüge', () => {
  const twice = read(CAMT_HEAD + camtRow('04.02.26', '20,00') + camtRow('04.02.26', '20,00'), yes('2026-02-04'))
  assert.equal(entries(twice).length, 2)
  const accounts = read(CAMT_HEAD + camtRow('04.02.26', '20,00') + camtRow('04.02.26', '30,00', { own: TENANT }), yes('2026-02-04'))
  assert.deepEqual(accounts.read?.statements.map((s) => [s.accountIban, s.entries.length]), [[OWN, 1], [TENANT, 1]])
})

test('#1018 ein Tag mit Vorgemerktem oder Unlesbarem bleibt ganz aus, eine fremde Währung nur die Zeile', () => {
  const rows = camtRow('04.02.26', '10,00') + camtRow('03.02.26', '20,00') + camtRow('03.02.26', '5,00', { info: 'Umsatz vorgemerkt' }) + camtRow('02.02.26', '30,00') + camtRow('02.02.26', 'zehn') + camtRow('01.02.26', '40,00') + camtRow('01.02.26', '50,00', { currency: 'USD' })
  const r = read(CAMT_HEAD + rows, yes('2026-02-04'))
  assert.deepEqual(entries(r).map((e) => e[1]), [1000, 4000])
  assert.match(notes(r), /Zeile 6: „zehn“.* Der 02\.02\.2026 bleibt deshalb ganz aus/)
  assert.match(notes(r), /Am 03\.02\.2026 fehlt noch ein vorgemerkter Umsatz.* ab dem 03\.02\.2026 herunter/)
  assert.match(notes(r), /Zeile 8: Nicht eingelesen wird eine Buchung in fremder Währung, denn Mietfuchs führt nur Euro: Eingang über 50,00 USD am 01\.02\.2026/)
  assert.match(read(CAMT_HEAD + camtRow('04.02.26', '10,00') + camtRow('32.02.26', '10,00')).preview.problem ?? '', /Zeile 3.*Buchungstag/)
})

test('#1018 „Gesamtmiete“ und „offen“ im Zweck sind Umsätze, keine Salden und nichts Vorgemerktes', () => {
  const r = read(`Buchungstag;Valuta;Verwendungszweck;Betrag;Auftragskonto\n04.02.2026;04.02.2026;Gesamtmiete;850,00;${OWN}\n03.02.2026;03.02.2026;offen;5,00;${OWN}\noffen;;Gas;-7,00;${OWN}\n`, yes('2026-02-04'))
  assert.deepEqual([entries(r).map((e) => e[1]), r.read?.pendingSkipped], [[85000, 500], 1])
})

test('#1018 der letzte Tag: heute nie, „Nein“ lässt ihn aus, bei falscher Antwort bleibt die Frage', () => {
  const csv = CAMT_HEAD + camtRow('20.02.26', '10,00') + camtRow('19.02.26', '-20,00')
  assert.deepEqual([read(csv).preview.questions, read(csv).read?.statements[0]?.createdAt], [[], '2026-02-20'])
  const no = read(csv, { values: { 'complete:2026-02-20': 'no' } }, { today: '2026-03-01' })
  assert.equal(no.read?.statements[0]?.createdAt, '2026-02-20')
  assert.equal(read(csv, { values: { 'complete:2026-02-20': 'vielleicht' } }, { today: '2026-03-01' }).read, null)
})

test('#1018 ohne IBAN der Datei: bekannte Konten zur Wahl, sonst die IBAN; „IBAN“ mit dem eigenen Konto ist keine Gegenseite', () => {
  const csv = 'Buchungstag;Valuta;Verwendungszweck;Betrag;Währung\n04.02.2026;04.02.2026;Miete;850,00;EUR\n03.02.2026;03.02.2026;Farbe;-5,00;EUR\n'
  const done = { 'complete:2026-02-04': 'yes' }
  assert.deepEqual(read(csv, { values: done }).preview.questions.filter((q) => q.iban).map((q) => [q.id, q.problem]), [['iban:', null]])
  assert.notEqual(read(csv, { values: { ...done, 'iban:': 'DE00123' } }).preview.questions[0]?.problem, null)
  const accounts = [{ key: OWN, label: 'Mietkonto' }, { key: '12345678/99', label: 'Altes Konto' }]
  assert.deepEqual(read(csv, { values: done }, { accounts }).preview.questions[0]?.options.map((o) => o.value), [OWN, '12345678/99', 'other'])
  assert.deepEqual([OWN, '12345678/99'].map((k) => read(csv, { values: { ...done, 'account:': k } }, { accounts }).read?.statements.map((s) => [s.accountIban, s.accountOtherId])), [[[OWN, null]], [[null, '12345678/99']]])
  // Eine Kontonummer ohne IBAN: gefragt, mit dem passenden Konto
  const number = read(CAMT_HEAD + camtRow('04.02.26', '-1,00', { own: '532013000' }), { values: done }, { accounts })
  assert.deepEqual(number.preview.questions.slice(0, 1).map((q) => [q.id, q.options.map((o) => o.value)]), [['account:532013000', [OWN, 'other']]])
  const own = `Buchungstag;Wertstellung;Umsatzart;Buchungstext;Betrag;Währung;IBAN\n04.02.2026;04.02.2026;Gutschrift;Erika Muster Miete;850;EUR;${OWN}\n03.02.2026;03.02.2026;Lastschrift;Farbe;-5;EUR;${OWN}\n`
  assert.equal(targets(read(own, {}, { accounts })).at(-1), 'account')
})

test('#1018 Daten mit Schrägstrich: gefragt, wenn der Tag nicht feststeht', () => {
  const csv = `Buchungstag;Valuta;Betrag;Währung;Auftragskonto\n03/02/2026;03/02/2026;5,00;EUR;${OWN}\n`
  assert.deepEqual(read(csv).preview.questions.map((q) => q.id), ['dateOrder'])
  assert.deepEqual(entries(read(csv, { values: { dateOrder: 'dayFirst', allCredits: 'yes', 'complete:2026-02-03': 'yes' } }))[0]?.[0], '2026-02-03')
})

test('#1018 eigene Zuordnung, doppelte und fehlende Spalten, alles ohne Minus, eigene Liste', () => {
  const csv = `Tag;Wer;Euro;Text\n04.02.2026;Erika;850,00;Miete\n03.02.2026;Bau;5,00;Farbe\n`
  const r = read(csv)
  assert.deepEqual([r.preview.header, targets(r)], [true, ['bookingDate', null, 'amount', 'purpose']])
  const chosen = read(csv, { columns: ['bookingDate', 'party', 'amount', 'purpose'], values: { 'iban:': OWN, 'complete:2026-02-04': 'yes', allCredits: 'yes' } })
  assert.equal(entries(chosen)[0]?.[2], 'Erika')
  assert.equal(chosen.preview.questions.find((q) => q.id === 'allCredits')?.answer, 'yes')
  assert.match(read(csv, { columns: ['bookingDate', 'amount', 'amount', null] }).preview.problem ?? '', /„Betrag“ ist zwei Spalten zugeordnet/)
  assert.match(read(csv, { columns: [null, null, 'amount', null] }).preview.problem ?? '', /Buchungstag/)
  assert.match(notes(read('Datum;Mieter;Wohnung;Betrag\n04.02.2026;Erika Muster;EG;850,00\n')), /eigenen Liste.*„Zahlungen einlesen“/)
  assert.equal(bankTableDecisionsOf('{"columns":["quatsch"],"values":{},"answers":{}}'), null)
})

test('#1018 Rücklastschrift im Buchungstext, IBAN des Zahlers im Zweck', () => {
  // #1512: Als Kennzeichen der Bank zählt nur der Buchungstext; das Wort im Zweck wertet der Vorschlag aus (bank/match.ts)
  const inPurpose = read(CAMT_HEAD + camtRow('04.02.26', '-850,00', { purpose: 'Rücklastschrift Miete' }), yes('2026-02-04'))
  assert.equal(inPurpose.read?.statements[0]?.entries[0]?.reversal, false)
  const back = read(CAMT_HEAD + camtRow('04.02.26', '-850,00', { text: 'RÜCKLASTSCHRIFT' }), yes('2026-02-04'))
  assert.equal(back.read?.statements[0]?.entries[0]?.reversal, true)
  const csv = (zweck: string, amount = '850,00') => `Buchungstag;Valuta;Verwendungszweck;Betrag;Währung;Auftragskonto\n04.02.2026;04.02.2026;${zweck};${amount};EUR;${OWN}\n`
  const party = (text: string) => entries(read(text, yes('2026-02-04')))[0]?.[3]
  assert.deepEqual([party(csv(`Miete EREF: 1 IBAN: ${TENANT} BIC: X`)), party(csv(`IBAN: ${TENANT}`, '-5,00')), party(csv(`IBAN: ${TENANT} IBAN: DE75512108001245126199`)), party(csv(`IBAN: ${OWN}`))], [TENANT, null, null, null])
})

test('#1018 eine Umsatzliste der Bank gilt als Kontoauszug, eigene Tabellen nicht', () => {
  const bank = Buffer.from(CAMT_HEAD + camtRow('04.02.26', '1,00'))
  assert.deepEqual([looksLikeBankFile(bank, 'beleg.txt'), isTableFile(bank, 'umsaetze.txt')], [true, true])
  for (const own of ['Datum;Mieter;Wohnung;Betrag;Zahlungsart\n1.1.2026;A;EG;5;Miete\n', 'Rechnungsdatum;Betrag;Währung\n1.1.2026;5;EUR\n', 'Zählernummer;Datum;Stand\n1;1.1.2026;5\n', 'Ein Brief, mit Komma\n']) assert.equal(looksLikeBankFile(Buffer.from(own), 'x.csv'), false, own)
  assert.equal(isTableFile(Buffer.from('<xml/>'), 'x.csv'), false)
})

// ---------- Durchsicht ----------
test('#1018 M2: eine leere Spalte verdrängt keine gefüllte, und für die Gegenseite zählt die mit gültigen IBANs', () => {
  const csv = (number: string) => `Buchungstag;Name;Kontonummer;IBAN;Betrag;Verwendungszweck\n04.02.2026;Erika;${number};${TENANT};850,00;Miete\n03.02.2026;Bau;${number};DE75512108001245126199;-5,00;Farbe\n`
  for (const number of ['', '532013000']) assert.deepEqual(targets(read(csv(number))), ['bookingDate', 'party', null, 'partyIban', 'amount', 'purpose'], number)
})

test('#1018 W1: Saldenzeilen stören die Erkennung nicht; ohne Minus und ohne Soll/Haben wird gefragt', () => {
  const flag = `Buchungstag;Valuta;Empfänger;Verwendungszweck;Umsatz; \n02.02.2026;02.02.2026;Bau GmbH;Rechnung 7;74,80;S\n01.02.2026;01.02.2026;Erika Muster;Miete;850,00;H\n31.01.2026;31.01.2026;;;100,00;Anfangssaldo\n`
  assert.deepEqual([targets(read(flag)).at(-1), entries(read(flag, { values: { 'complete:2026-02-02': 'yes', 'iban:': OWN } })).map((e) => e[1])], ['direction', [-7480, 85000]])
  const csv = `Buchungstag;Valuta;Verwendungszweck;Betrag;Auftragskonto\n04.02.2026;04.02.2026;Rechnung 7;74,80;${OWN}\n`
  const done = { 'complete:2026-02-04': 'yes' }
  const open = read(csv, { values: done })
  assert.deepEqual([open.read, open.preview.questions.filter((q) => q.answer === '').map((q) => q.id)], [null, ['allCredits']])
  assert.equal(entries(read(csv, { values: { ...done, allCredits: 'yes' } })).length, 1)
  const no = read(csv, { values: { ...done, allCredits: 'no' } })
  assert.equal(no.read, null)
  assert.match(notes(no), /Soll und Haben unterscheidet.*camt oder MT940.*Reiter „Zahlungen“/)
})

test('#1018 Nachprüfung: ein Minus in einer ausgelassenen Zeile zählt; sonst nennt die Frage ein Beispiel', () => {
  const csv = CAMT_HEAD + camtRow('05.02.26', '-30,00', { info: 'Umsatz vorgemerkt' }) + camtRow('04.02.26', '850,00')
  assert.deepEqual(read(csv).preview.questions.map((q) => q.id), ['complete:2026-02-04'])
  const hint = (...rows: string[]) => read(CAMT_HEAD + rows.join('')).preview.questions.find((q) => q.id === 'allCredits')?.hint ?? ''
  assert.match(hint(camtRow('04.02.26', '900,00'), camtRow('03.02.26', '850,00', { purpose: 'Kaution zurück' })), /Mit „Ja“ gilt zum Beispiel „Kaution zurück“, 850,00 €, als Eingang\.$/)
  assert.match(hint(camtRow('04.02.26', '1200,00', { purpose: 'Miete Mai' }), camtRow('03.02.26', '850,00')), /„Miete Mai“, 1\.200,00 €, als Eingang/)
})

test('#1018 W2: Steht in einer Namensspalte immer der eigene Name, gilt die andere', () => {
  const csv = (head: string) => `Buchungstag;Valuta;${head};Verwendungszweck;Betrag;Auftragskonto\n04.02.2026;04.02.2026;Max Eigen;Erika Muster;Miete;850,00;${OWN}\n03.02.2026;03.02.2026;Max Eigen;Bau GmbH;Farbe;-5,00;${OWN}\n`
  for (const head of ['Auftraggeber;Empfänger', 'Name;Zahlungsbeteiligter', 'Name;Empfänger']) assert.deepEqual(entries(read(csv(head), yes('2026-02-04'))).map((e) => e[2]), ['Erika Muster', 'Bau GmbH'], head)
})

test('#1018 W4: Kostenart, Gegenkonto oder Rechnungssteller im Kopf: kein Kontoauszug', () => {
  for (const own of ['Kostenart', 'Gegenkonto', 'Rechnungssteller']) assert.equal(looksLikeBankFile(Buffer.from(`Buchungsdatum;${own};Betrag;Währung;Text\n04.02.2026;Wasser;5,00;EUR;x\n`), 'x.csv'), false, own)
})

test('#1018 Saldo je Zeile: Er gilt nur, wenn er von Zeile zu Zeile aufgeht', () => {
  const file = (rows: string[]) => read(`IBAN;${OWN}\n\nBuchungstag;Wertstellung;Name;Verwendungszweck;Betrag;Saldo;Währung\n${rows.join('\n')}\n`, yes('2026-02-04')).read?.statements.map((s) => [s.openingBalanceCents, s.closingBalanceCents])
  const rows = ['04.02.2026;04.02.2026;Bau GmbH;Farbe;-50,00;1.800,00;EUR', '03.02.2026;03.02.2026;Erika Muster;Miete;850,00;1.850,00;EUR']
  assert.deepEqual(file(rows), [[100000, 180000]])
  assert.deepEqual(file([...rows].reverse()), [[100000, 180000]])
  assert.deepEqual(file(rows.map((r) => r.replace('1.850,00', '1.800,00'))), [[null, null]])
  // Auch eine einzelne Zeile trägt ihren Saldo
  assert.deepEqual(file(rows.slice(0, 1)), [[185000, 180000]])
})

test('#1018 jeder Betrag mit drei Stellen: erst gefragt, dann gelesen', () => {
  const csv = `IBAN;${OWN}\n\nBuchungstag;Wertstellung;Name;Verwendungszweck;Betrag;Währung\n04.02.2026;04.02.2026;Bau GmbH;Farbe;-120.500;EUR\n03.02.2026;03.02.2026;Erika Muster;Miete;850.000;EUR\n`
  const open = read(csv, yes('2026-02-04'))
  assert.deepEqual([open.read, open.preview.sums, open.preview.questions.map((q) => [q.id, q.options.map((o) => o.label)])], [null, null, [['amountStyle', ['-120.500,00 €', '-120,50 €']]]])
  const values = { ...yes('2026-02-04').values, amountStyle: 'cents' }
  assert.deepEqual(entries(read(csv, { values })).map((e) => e[1]), [-12050, 85000])
  assert.deepEqual(entries(read(csv, { values: { ...values, amountStyle: 'thousands' } })).map((e) => e[1]), [-12050000, 85000000])
})

test('#1018 „Umsatz vorgemerkt“ nur im Verwendungszweck: Der Umsatz bleibt aus; steht mehr daneben, ein Hinweis', () => {
  const file = (purpose: string) => read(`IBAN;${OWN}\n\nBuchungstag;Wertstellung;Name;Verwendungszweck;Betrag;Währung\n05.02.2026;;Shop;${purpose};-9,99;EUR\n03.02.2026;03.02.2026;Erika Muster;Miete;850,00;EUR\n`, { values: { 'complete:2026-02-05': 'yes', 'complete:2026-02-03': 'yes' } })
  assert.deepEqual([entries(file('Umsatz vorgemerkt')).length, file('Umsatz vorgemerkt').read?.pendingSkipped], [1, 1])
  assert.equal(entries(file('Umsatz vorgemerkt Kartenzahlung Shop')).length, 2)
  assert.match(notes(file('Umsatz vorgemerkt Kartenzahlung Shop')), /Zeile 4: .*Verwendungszweck.*vorgemerkt/)
  for (const plainText of ['Miete offen', 'offen', 'Termin vorgemerkt', 'Miete Februar']) {
    assert.equal(entries(file(plainText)).length, 2)
    assert.doesNotMatch(notes(file(plainText)), /vorgemerkt/)
  }
})
