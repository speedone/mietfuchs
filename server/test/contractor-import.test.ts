// #1277: Dienstleister aus einer Tabelle (tableImport/contractorImport.ts), rein: Spalten, Zeilen, Doppeleinträge, Zahlen.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Contractor } from '../../shared/types.ts'
import { contractorKey, contractorSimilarKey } from '../../shared/contractors.ts'
import type { ContractorImportAnswer, ContractorImportDecisions } from '../../shared/contractorImport.ts'
import { textField } from '../../shared/csv.ts'
import { CONTRACTOR_TABLE, CONTRACTOR_TEMPLATE, contractorDecisionsOf, contractorImportToken, planContractorImport } from '../src/tableImport/contractorImport.ts'
import { csvTemplate, readCsv } from '../src/tableImport/csv.ts'
import { makeDice } from '../../shared/testing/random.ts'

const contractor = (id: string, name: string, over: Partial<Contractor> = {}): Contractor =>
  ({ id, name, trade: null, contactPerson: null, address: null, phone: null, emergencyPhone: null, email: null, customerNumber: null, note: null, ...over })
const plan = (csv: string | Buffer, list: Contractor[] = [], decisions: Partial<ContractorImportDecisions> = {}) => {
  const read = readCsv(typeof csv === 'string' ? Buffer.from(csv, 'utf8') : csv, CONTRACTOR_TABLE)
  if ('problem' in read) return assert.fail(read.problem)
  return planContractorImport(read.table, list, { answers: {}, ...decisions })
}
const textsOf = (p: ReturnType<typeof plan>) => p.notices.map((n) => n.text).join(' ')
const targets = (p: ReturnType<typeof plan>) => p.columns.map((c) => c.target)

test('#1277 deutsche Tabelle in Windows-1252 und UTF-8 mit Marke: Spalten erkannt, führende Nullen bleiben', () => {
  const text = 'Firma;Straße;PLZ;Ort;Telefon;Mobil\r\n"Müller; Söhne ""Bad""";Werkstraße 7;01067;Dresden;0351 123;0171 456\r\n'
  for (const data of [Buffer.from(text, 'latin1'), Buffer.from(`﻿${text}`, 'utf8')]) {
    const p = plan(data)
    assert.deepEqual(targets(p), ['name', 'street', 'postcode', 'city', 'phone', 'mobile'])
    assert.deepEqual(p.batch.create.map(({ name, address, phone, note }) => ({ name, address, phone, note })),
      [{ name: 'Müller; Söhne "Bad"', address: 'Werkstraße 7, 01067 Dresden', phone: '0351 123', note: 'Mobil: 0171 456' }])
    assert.equal(p.rows[0]?.line, 2)
  }
})

test('#1277 die Vorlage und die eigene Ausfuhr lassen sich einlesen; Formeln bleiben Text', () => {
  const p = plan(csvTemplate(CONTRACTOR_TEMPLATE))
  assert.equal(p.problem, null)
  assert.ok(p.columns.every((c) => c.target !== null))
  assert.equal(p.batch.create[0]?.address, 'Werkstraße 7, 01067 Dresden')
  const own = plan(`Name;Telefon;Notiz\n${textField('=HYPERLINK("x")')};${textField('+49 351 1')};${textField('@x')}\n`)
  assert.deepEqual([own.batch.create[0]?.name, own.batch.create[0]?.phone, own.batch.create[0]?.note], ['=HYPERLINK("x")', '+49 351 1', '@x'])
  assert.equal(textField(own.batch.create[0]!.name), `"'=HYPERLINK(""x"")"`, 'die Ausfuhr entschärft den Text wieder')
  assert.equal(plan('Name;Telefon\nKlar;="0351123"\n').batch.create[0]?.phone, '0351123')
})

test('#1277 ohne Kopfzeile rät der Vorschlag am Inhalt, und die erste Zeile ist ein Eintrag', () => {
  const csv = '\nKlar AG;Neuweg 2;01067;Dresden;0351 123456;info@klar.example\nDach Meier;Weg 1a;04109;Leipzig;0341 98765;meier@dach.example\n'
  const p = plan(csv)
  assert.equal(p.header, false)
  assert.deepEqual(targets(p), ['name', 'street', 'postcode', 'city', 'phone', 'email'])
  assert.deepEqual(p.rows.map((r) => [r.line, r.name]), [[2, 'Klar AG'], [3, 'Dach Meier']])
  assert.equal(p.batch.create[0]?.address, 'Neuweg 2, 01067 Dresden')
  assert.deepEqual(plan(csv, [], { header: true }).rows.map((r) => r.name), ['Dach Meier'], 'mit dem Häkchen zählt die erste Zeile nicht, die Spalten rät weiter der Inhalt')
})

test('#1277 Spalten: Firma und Person getrennt, Wahl des Vermieters geht vor, doppeltes Ziel ist ein Satz', () => {
  const csv = 'Firma;Vorname;Nachname;Telefon;Telefon 2;Rabatt\nKlar AG;Eva;Glas;0351 1;0351 2;5 %\n;Hans;Müller;;;\n'
  const p = plan(csv)
  assert.deepEqual(targets(p), ['name', 'firstName', 'lastName', 'phone', null, null])
  assert.deepEqual(p.batch.create.map((c) => [c.name, c.contactPerson]), [['Klar AG', 'Eva Glas'], ['Hans Müller', null]])
  assert.deepEqual(targets(plan('Firma;Name\nKlar;Eva\n')), ['name', 'contactPerson'])
  assert.deepEqual(targets(plan('Name;Vorname\nGlas;Eva\n')), ['lastName', 'firstName'])
  assert.equal(plan(csv, [], { columns: ['name', null, null, 'phone', 'note', 'note'] }).batch.create[0]?.note, 'Telefon 2: 0351 2\nRabatt: 5 %')
  const twice = plan(csv, [], { columns: ['name', null, null, 'phone', 'phone', null] })
  assert.match(twice.problem ?? '', /„Telefon“ ist zwei Spalten zugeordnet/)
  assert.equal(twice.ready, false)
})

test('#1277 Vorhandenes bleibt: ergänzt wird nur Leeres nach Antwort, Abweichendes wird genannt', () => {
  const list = [contractor('c1', 'Klar AG', { phone: '0351 / 123' })]
  const csv = 'Name;Telefon;E-Mail\nklar  ag;0351 999;info@klar.example\n'
  const asked = plan(csv, list)
  assert.deepEqual([asked.rows[0]?.kind, asked.rows[0]?.action, asked.ready, asked.summary.undecided], ['fill', null, false, 1])
  assert.deepEqual(asked.rows[0]?.targets, [{ id: 'c1', name: 'Klar AG', fields: ['E-Mail'] }])
  assert.deepEqual(asked.rows[0]?.notes, ['Telefon: Im Verzeichnis steht „0351 / 123“, das bleibt.', 'Ist es jemand anderes, legen Sie die Zeile unter eigenem Namen an.'])
  assert.deepEqual(plan(csv, list, { answers: { 2: 'fill:c1' } }).batch, { create: [], fill: [{ id: 'c1', values: { email: 'info@klar.example' } }] })
  const known = plan('Name;Telefon\nKlar AG;+49 351 123\n', list)
  assert.deepEqual([known.rows[0]?.kind, known.rows[0]?.notes], ['known', []], 'dieselbe Nummer in anderer Schreibweise')
})

test('#1277 mögliche Doppeleinträge sind eine Rückfrage, gegen das Verzeichnis und in der Datei; gleiche Nachnamen nicht', () => {
  const list = [contractor('c1', 'Müller GmbH')]
  const csv = 'Name;Telefon\nFa. Mueller;0351 1\nHans Müller;0351 2\nEva Müller;0351 3\nDach Meier;\nDACH-Meier e.K.;\nDach Meier;\nMÜLLER;0351 4\n'
  const p = plan(csv, list)
  assert.deepEqual(p.rows.map((r) => r.kind), ['similar', 'new', 'new', 'new', 'similar', 'repeated', 'similar'])
  assert.deepEqual(p.batch.create.map((c) => c.name), ['Hans Müller', 'Eva Müller', 'Dach Meier'])
  assert.deepEqual(p.rows[4]?.notes, ['Ähnlich wie „Dach Meier“ in Zeile 5.'])
  const q = plan(csv, list, { answers: { 2: 'fill:c1', 3: 'skip', 6: 'create', 8: 'fill:c1' } })
  assert.deepEqual(q.batch.fill, [{ id: 'c1', values: { phone: '0351 1' } }])
  assert.deepEqual(q.batch.create.map((c) => [c.name, c.despiteSimilar]), [['Eva Müller', undefined], ['Dach Meier', undefined], ['DACH-Meier e.K.', true]])
  assert.match(q.rows[6]?.notes.at(-1) ?? '', /schon mit Zeile 2 ergänzt/)
})

test('#1277 Fehler je Zeile und Hinweise auf vom Tabellenprogramm verdorbene Zahlen', () => {
  const p = plan(`Name;Telefon;PLZ;Ort\n;0351 1;;\n${'x'.repeat(300)};;;\nKlar;;;;zu viel\nEins;4,9123E+11;;\nZwei;351123456;1067;Dresden\n`)
  assert.deepEqual(p.rows.map((r) => r.kind), ['rejected', 'rejected', 'rejected', 'new', 'new'])
  assert.match(p.rows[0]?.notes[0] ?? '', /Name fehlt/)
  assert.match(p.rows[1]?.notes[0] ?? '', /Höchstens/)
  assert.match(p.rows[2]?.notes[0] ?? '', /mehr Spalten/)
  assert.equal(p.batch.create[0]?.phone, null)
  assert.match(p.rows[3]?.notes[0] ?? '', /umgeschrieben/)
  assert.deepEqual(p.rows[4]?.notes.map((n) => n.split(':')[0]), ['Telefon', 'PLZ'])
  assert.equal(p.batch.create[1]?.phone, '351123456', 'ergänzt wird nichts')
})

test('#1277 1.000 Zeilen gegen 1.000 Einträge in weniger als zwei Sekunden; die Marke hängt an Bestand und Antworten', () => {
  const list = Array.from({ length: 1000 }, (_, i) => contractor(`c${i}`, `Firma ${i} GmbH`))
  const csv = `Name;Telefon;Ort\n${Array.from({ length: 1000 }, (_, i) => `Firma ${i + 500};0351 ${i};Dresden`).join('\n')}\n`
  const start = performance.now()
  const p = plan(csv, list)
  assert.ok(performance.now() - start < 2000)
  assert.deepEqual([p.summary.total, p.summary.create, p.summary.undecided], [1000, 500, 500])
  assert.equal(contractorImportToken(p), contractorImportToken(plan(csv, list)))
  assert.notEqual(contractorImportToken(p), contractorImportToken(plan(csv, list.slice(1, 900))))
  assert.notEqual(contractorImportToken(p), contractorImportToken(plan(csv, list, { answers: { 2: 'create' } })))
})

test('#1277 Antworten: unlesbare sind keine', () => {
  assert.deepEqual(contractorDecisionsOf(undefined), { answers: {} })
  assert.deepEqual(contractorDecisionsOf('{"header":false,"columns":["name",null],"answers":{"2":"fill:c1"}}'), { header: false, columns: ['name', null], answers: { 2: 'fill:c1' } })
  for (const bad of ['x', '[]', '{}', '{"answers":{"2":"weg"}}', '{"answers":{},"columns":["id"]}', '{"answers":{},"header":1}']) assert.equal(contractorDecisionsOf(bad), null, bad)
})

// Kopfzeilen, wie sie Vermieter wirklich haben. Jede Datei muss ohne Zutun denselben Handwerker ergeben.
const KLAR = { name: 'Klar GmbH', address: 'Werkstraße 7, 01067 Dresden', phone: '0351 1234567' }
const OUTLOOK_DE = 'Anrede;Vorname;Weitere Vornamen;Nachname;Suffix;Firma;Abteilung;Position;Straße geschäftlich;Straße geschäftlich 2;Ort geschäftlich;Region geschäftlich;Postleitzahl geschäftlich;Land/Region geschäftlich;Straße privat;Ort privat;Postleitzahl privat;Fax geschäftlich;Telefon geschäftlich;Telefon privat;Mobiltelefon;E-Mail-Adresse;Priorität;Geschlecht;Notizen'
const OUTLOOK_EN = 'Title,First Name,Middle Name,Last Name,Suffix,Company,Department,Job Title,Business Street,Business Street 2,Business City,Business State,Business Postal Code,Business Country/Region,Home Street,Home City,Home Postal Code,Business Fax,Business Phone,Home Phone,Mobile Phone,E-mail Address,Priority,Gender,Notes'
const GOOGLE = 'First Name,Middle Name,Last Name,Organization Name,Organization Title,Notes,Labels,E-mail 1 - Label,E-mail 1 - Value,Phone 1 - Label,Phone 1 - Value,Address 1 - Label,Address 1 - Formatted,Address 1 - Street,Address 1 - City,Address 1 - PO Box,Address 1 - Region,Address 1 - Postal Code,Address 1 - Country'
const GOOGLE_OLD = 'Name,Given Name,Family Name,Group Membership,E-mail 1 - Type,E-mail 1 - Value,Phone 1 - Type,Phone 1 - Value,Address 1 - Type,Address 1 - Formatted,Address 1 - Street,Address 1 - City,Address 1 - Postal Code,Address 1 - Country,Organization 1 - Name'
const HEADERS: [string, string, Partial<typeof KLAR> & { contactPerson?: string; email?: string; emergencyPhone?: string }][] = [
  ['von Hand', 'Firma;Telefon;Straße;PLZ;Ort\nKlar GmbH;0351 1234567;Werkstraße 7;01067;Dresden', KLAR],
  ['Hausnummer als „Nr.“', 'Firma;Straße;Nr.;PLZ;Ort;Tel.\nKlar GmbH;Werkstraße;7;01067;Dresden;0351 1234567', KLAR],
  ['laufende Nummer als „Nr.“', 'Nr.;Firma;Straße;PLZ;Ort;Telefon\n1;Klar GmbH;Werkstraße 7;01067;Dresden;0351 1234567', KLAR],
  ['Titelzeile mit leeren Zellen', 'Meine Handwerker;;;\n;;;\nFirma;Straße;PLZ/Ort;Telefon\nKlar GmbH;Werkstraße 7;01067 Dresden;0351 1234567', KLAR],
  ['Titelzeile ohne Trennzeichen, Komma', 'Meine Handwerker\nFirma,Telefon,Anschrift\nKlar GmbH,0351 1234567,"Werkstraße 7, 01067 Dresden"', KLAR],
  ['Titelzeile mit Komma, Semikolon', 'Handwerker, Stand 2025\nFirma;Telefon;Anschrift\nKlar GmbH;0351 1234567;Werkstraße 7, 01067 Dresden', KLAR],
  ['Titelzeile, die selbst wie eine Spalte heißt', 'Dienstleister;;\nName;Telefon;Anschrift\nKlar GmbH;0351 1234567;Werkstraße 7, 01067 Dresden', KLAR],
  ['Buchhaltung mit „Name 1“', 'Kreditorennr.;Name 1;Name 2;Straße;PLZ;Ort;Telefon 1;E-Mail\n70001;Klar GmbH;;Werkstraße 7;01067;Dresden;0351 1234567;info@klar.example', { ...KLAR, email: 'info@klar.example' }],
  ['eigene Worte', 'Bezeichnung der Firma;Tel. Büro;Straße + Hausnr.;Postleitzahl;Wohnort;Mailkontakt\nKlar GmbH;0351 1234567;Werkstraße 7;01067;Dresden;info@klar.example', { ...KLAR, email: 'info@klar.example' }],
  ['Firma und Ansprechpartner', 'Gewerk;Firma;Ansprechpartner;Telefon;Notdienst;Adresse;PLZ;Ort\nGlas;Klar GmbH;Eva Glas;0351 1234567;0171 1;Werkstraße 7;01067;Dresden', { ...KLAR, contactPerson: 'Eva Glas', emergencyPhone: '0171 1' }],
  ['Outlook deutsch', `${OUTLOOK_DE}\n;Eva;;Glas;;Klar GmbH;;;Werkstraße 7;;Dresden;;01067;Deutschland;;;;;0351 1234567;;;info@klar.example;Normal;Keine Angabe;`, { ...KLAR, contactPerson: 'Eva Glas', email: 'info@klar.example' }],
  ['Outlook englisch', `${OUTLOOK_EN}\n,Eva,,Glas,,Klar GmbH,,,Werkstraße 7,,Dresden,,01067,Germany,,,,,0351 1234567,,,info@klar.example,Normal,Unspecified,`, { ...KLAR, contactPerson: 'Eva Glas', email: 'info@klar.example' }],
  ['Google Kontakte', `${GOOGLE}\nEva,,Glas,Klar GmbH,,,* myContacts,* Work,info@klar.example,Work,0351 1234567,Work,"Werkstraße 7\n01067 Dresden\nDE",Werkstraße 7,Dresden,,,01067,DE`, { ...KLAR, contactPerson: 'Eva Glas', email: 'info@klar.example' }],
  ['Google Kontakte, ältere Ausfuhr', `${GOOGLE_OLD}\nEva Glas,Eva,Glas,* myContacts,Work,info@klar.example,Work,0351 1234567,Work,Werkstraße 7,Werkstraße 7,Dresden,01067,Germany,Klar GmbH`, { ...KLAR, contactPerson: 'Eva Glas', email: 'info@klar.example' }],
  ['Google Kontakte, Privatperson', `${GOOGLE_OLD}\nEva Glas,Eva,Glas,,,,Mobile,0351 1234567,Home,Werkstraße 7,Werkstraße 7,Dresden,01067,,`, { ...KLAR, name: 'Eva Glas', contactPerson: undefined }],
  ['Outlook deutsch, nur private Angaben', `${OUTLOOK_DE}\n;Eva;;Glas;;;;;;;;;;;Werkstraße 7;Dresden;01067;;;0351 1234567;;;Normal;Keine Angabe;`, { ...KLAR, name: 'Eva Glas' }],
]
for (const [label, csv, want] of HEADERS) {
  test(`#1277 Kopfzeile erkannt: ${label}`, () => {
    const p = plan(`${csv}\n`)
    assert.equal(p.problem, null)
    const c = p.batch.create[0]
    const got = c && { name: c.name, address: c.address, phone: c.phone, ...('contactPerson' in want ? { contactPerson: c.contactPerson ?? undefined } : {}), ...(want.email ? { email: c.email } : {}), ...(want.emergencyPhone ? { emergencyPhone: c.emergencyPhone } : {}) }
    assert.deepEqual(got, want)
    assert.equal(p.rows.filter((r) => r.kind === 'rejected').length, 0)
    assert.ok(!p.notices.some((n) => n.level === 'warning') || /Buchhaltung/.test(label), JSON.stringify(p.notices))
  })
}

test('#1277 was über den Spaltennamen steht, wird genannt; eine wiederholte Kopfzeile wird kein Dienstleister', () => {
  const p = plan('Meine Handwerker;;\nFirma;Telefon;Ort\nKlar;0351 1;Dresden\nFirma;Telefon;Ort\nGlas;0351 2;Dresden\n')
  assert.equal(p.headerLine, 2)
  assert.match(p.notices[0]?.text ?? '', /„Meine Handwerker“.*nicht eingelesen/)
  assert.deepEqual(p.rows.map((r) => [r.line, r.kind]), [[3, 'new'], [4, 'heading'], [5, 'new']])
  assert.deepEqual(p.batch.create.map((c) => c.name), ['Klar', 'Glas'])
  // Ohne Häkchen werden Spaltennamen trotzdem keine Dienstleister
  assert.deepEqual(plan('Firma;Telefon\nKlar;0351 1\n', [], { header: false }).rows.map((r) => r.kind), ['heading', 'new'])
  // Ein voller Eintrag über der Kopfzeile ist kein Titel
  assert.deepEqual(plan('Klar;0351 123456;Dresden\nFirma;Telefon;Ort\nGlas;0351 234567;Dresden\n').rows.map((r) => r.kind), ['new', 'heading', 'new'])
})

test('#1277 jede Spalte mit Inhalt und ohne Ziel wird genannt, ab einer', () => {
  assert.match(textsOf(plan('Firma;Telefon;Rabatt\nKlar;0351 1;5 %\n')), /ohne Ziel: .*„Rabatt“ \(z\. B\. „5 %“\)/)
  assert.match(textsOf(plan('Klar GmbH;Sanitär;0351 123456\nGlas AG;Glaser;0351 234567\n')), /„Spalte 2“ \(z\. B\. „Sanitär“\)/)
  const chosen = plan('Firma;Telefon;Rabatt\nKlar;0351 1;5 %\n', [], { columns: ['name', 'phone', null] })
  assert.deepEqual(chosen.notices.map((n) => n.level), ['hint'], 'nach eigener Wahl nur noch ein Hinweis')
  assert.match(textsOf(plan('Sehr geehrte Damen und Herren\nanbei erhalten Sie das Angebot\nMit freundlichen Grüßen\n')), /nur Namen.*richtige Datei/)
  assert.match(textsOf(plan('Firma;Straße;Haus;Ort\nKlar;Werkstraße;7;Dresden\n')), /Hausnummer/)
})

test('#1277 zusammengesetzte Spaltennamen: alle Teile müssen dasselbe meinen', () => {
  assert.deepEqual(targets(plan('Name/Firma;Telefon/Mobil;Gewerk / Leistung;Telefon/E-Mail;Telefon/Fax\nKlar;0351 1;Glas;x;y\n')), ['name', 'phone', 'trade', null, null])
  assert.deepEqual(targets(plan('Firma;Tel. / Handy\nKlar;0351 1\n')), ['name', 'phone'])
})

test('#1277 eine Spalte aus Nummern ist nie der Name', () => {
  for (const [head, name] of [['Kreditor', 'Name1'], ['Lieferant', 'Firma'], ['Firma', 'Name']]) {
    const p = plan(`${head};${name};Ort\n70001;Klar GmbH;Dresden\n70002;Glas AG;Leipzig\n`)
    assert.deepEqual(p.batch.create.map((c) => c.name), ['Klar GmbH', 'Glas AG'])
    assert.match(textsOf(p), new RegExp(`ohne Ziel: .*„${head}“`))
  }
  assert.deepEqual(plan('70001;Klar GmbH;0351 123456\n70002;Glas AG;0351 234567\n').batch.create.map((c) => c.name), ['Klar GmbH', 'Glas AG'])
})

test('#1277 unsichere Kopfzeile: Die Zeile bleibt in der Vorschau, und Mietfuchs fragt', () => {
  const asks = (csv: string, first: string, question = true) => {
    const p = plan(csv)
    assert.equal(p.header, false, csv)
    assert.equal(p.rows[0]?.name, first)
    assert.equal(/Ist die erste Zeile die Überschrift\?/.test(textsOf(p)), question, csv)
    return p
  }
  assert.deepEqual(asks('Müller GmbH;Handwerker;0351 1234567\nMaurer;Handwerker;0351 2234567\nMaler;Handwerker;0351 3234567\n', 'Müller GmbH', false).batch.create.map((c) => c.name), ['Müller GmbH', 'Maurer', 'Maler'])
  asks('Name;0351 1234567\nKlar;0351 2234567\n', 'Name', false)
  asks('Firma;Rabatt\nKlar;5 %\n', 'Firma')
  const words = 'Wer;Wie erreichbar;Wo\nKlar GmbH;0351 1234567;Werkstraße 7, 01067 Dresden\n'
  assert.deepEqual(targets(asks(words, 'Wer')), ['name', 'phone', 'address'])
  assert.deepEqual(plan(words, [], { header: true }).batch.create.map((c) => [c.name, c.phone]), [['Klar GmbH', '0351 1234567']])
  assert.doesNotMatch(textsOf(plan(words, [], { header: false })), /Überschrift/)
  // Einspaltig: Ein „Betrieb“ in Zeile 4 schluckt nicht die Namen darüber
  assert.deepEqual(plan('Klar\nGlas\nDach Meier\nBetrieb\nRohr\n').batch.create.map((c) => c.name), ['Klar', 'Glas', 'Dach Meier', 'Betrieb', 'Rohr'])
  // Spaltennamen neben Nummern oder Adressen sind keine
  assert.equal(plan('Klar;Handwerker;Kontakt;0351 1234567\nGlas;Handwerker;Kontakt;0351 2234567\n').rows[0]?.kind, 'new')
})

test('#1277 ist die Firma leer, ist der Ansprechpartner der Name, und die Zeile sagt es', () => {
  for (const second of ['Name', 'Ansprechpartner']) {
    const p = plan(`Firma;${second};Telefon\nKlar AG;Eva Glas;0351 1\n;Hans Huber;0171 2\n`)
    assert.deepEqual(p.batch.create.map((c) => [c.name, c.contactPerson]), [['Klar AG', 'Eva Glas'], ['Hans Huber', null]])
    assert.match(p.rows[1]?.notes.join(' ') ?? '', /keine Firma.*Ansprechpartner/)
  }
})

test('#1277 Ort neben der Adresse geht nicht verloren; Ausland und vierstellige PLZ', () => {
  const address = (csv: string) => plan(csv).batch.create[0]?.address
  assert.equal(address('Firma;Adresse;Ort\nKlar;Berliner Straße 5;Berlin\n'), 'Berliner Straße 5, Berlin')
  assert.equal(address('Firma;Adresse;Ort\nKlar;Weg 5, Berlin;Berlin\n'), 'Weg 5, Berlin')
  assert.equal(address('Firma;Adresse;PLZ;Ort\nKlar;Weg 5, 10115 Berlin;10115;Berlin\n'), 'Weg 5, 10115 Berlin')
  assert.equal(address('Firma;Adresse;Ort\nKlar;Dresden;Dresden\n'), 'Dresden')
  const wien = plan('Firma;Straße;PLZ;Ort;Land\nKlar;Ring 1;1010;Wien;Österreich\nGlas;Weg 2;01067;Dresden;Deutschland\n')
  assert.deepEqual(wien.batch.create.map((c) => c.address), ['Ring 1, 1010 Wien, Österreich', 'Weg 2, 01067 Dresden'])
  assert.deepEqual(wien.rows[0]?.notes, [])
})

test('#1277 gleicher Name mit anderer Anschrift: beide wählbar, die zweite unter eigenem Namen', () => {
  const csv = 'Name;Straße;PLZ;Ort\nHans Müller;Weg 1;01067;Dresden\nHans Müller;Ring 2;80331;München\nHans Müller;Weg 1;01067;Dresden\nHans Müller;Allee 3;80331;München\n'
  const p = plan(csv)
  assert.deepEqual(p.rows.map((r) => [r.kind, r.action, r.createAs]), [['new', 'create', undefined], ['repeated', null, 'Hans Müller (München)'], ['repeated', null, undefined], ['repeated', null, 'Hans Müller (Allee 3)']])
  assert.match(p.rows[1]?.notes[0] ?? '', /schon in Zeile 2, dort mit der Anschrift „Weg 1, 01067 Dresden“/)
  assert.equal(p.summary.undecided, 2)
  assert.deepEqual(plan(csv, [], { answers: { 3: 'create', 5: 'skip' } }).batch.create.map((c) => c.name), ['Hans Müller', 'Hans Müller (München)'])
  // Ausgelassen zählt nicht mit: Die nächste Zeile ist dann selbst wählbar, aber nie von allein dabei
  const skipped = plan(csv, [], { answers: { 2: 'skip' } })
  assert.deepEqual([skipped.batch.create.length, skipped.rows[1]?.createAs, skipped.rows[1]?.action], [0, 'Hans Müller', null])
  assert.match(skipped.rows[1]?.notes[0] ?? '', /Zeile 2, die Sie auslassen/)
  const second = plan(csv, [], { answers: { 2: 'skip', 3: 'create' } })
  assert.deepEqual(second.batch.create.map((c) => [c.name, c.address]), [['Hans Müller', 'Ring 2, 80331 München']])
  assert.equal(second.rows[2]?.createAs, 'Hans Müller (Dresden)')
  // Steht der Name mit anderer Anschrift im Verzeichnis, gilt dasselbe
  const known = plan('Name;Straße;PLZ;Ort\nHans Müller;Ring 2;80331;München\n', [contractor('c1', 'Hans Müller', { address: 'Weg 1, 01067 Dresden' })], { answers: { 2: 'create' } })
  assert.deepEqual([known.rows[0]?.kind, known.batch.create[0]?.name], ['known', 'Hans Müller (München)'])
})

test('#1277 5.001 Zeilen ohne Kopfzeile: Die Vorschau sagt es, nicht erst das Einlesen; der Rat passt zu Adressen', () => {
  const lines = (n: number) => `${Array.from({ length: n }, (_, i) => `Betrieb ${i} GmbH;0351 ${100000 + i}`).join('\n')}\n`
  assert.equal(plan(lines(5000)).ready, true)
  const p = plan(lines(5001))
  assert.equal(p.ready, false)
  assert.match(p.problem ?? '', /5\.000.*Anfangsbuchstaben/)
  const read = readCsv(Buffer.from(lines(5002)), CONTRACTOR_TABLE)
  assert.match('problem' in read ? read.problem : '', /Anfangsbuchstaben/)
})

test('#1277 zufällige Listen: Kein Name entsteht zweimal, kein ähnlicher ohne Bestätigung, und jede Zeile hat einen Befund', () => {
  const dice = makeDice(7)
  const pick = <T>(list: readonly T[]): T => list[dice(list.length)]!
  const names = ['Hans Müller', 'hans  müller', 'Müller GmbH', 'Fa.Müller', 'Hans Müller München', 'Klar', 'Klar AG', 'Firma', '']
  const places = ['Weg 1;01067;Dresden', 'Ring 2;80331;München', 'Allee 3;80331;München', ';;']
  const answers: (ContractorImportAnswer | undefined)[] = [undefined, 'create', 'skip', 'fill', 'fill:c0']
  for (let run = 0; run < 400; run++) {
    const list = [0, 1].filter(() => pick([true, false])).map((i) => contractor(`c${i}`, ['Müller GmbH', 'Hans Müller'][i]!, { address: pick([null, 'Weg 1, 01067 Dresden']) }))
    const rows = Array.from({ length: 8 }, () => `${pick(names)};${pick(places)};${pick(['', '0351 1'])}`)
    const given = Object.fromEntries(rows.flatMap((_, i) => { const a = pick(answers); return a ? [[i + 2, a]] : [] }))
    const p = plan(`Name;Straße;PLZ;Ort;Telefon\n${rows.join('\n')}\n`, list, { answers: given })
    const at = JSON.stringify([rows, given])
    const keys = new Set(list.map((c) => contractorKey(c.name)))
    const similar = new Set(list.map((c) => contractorSimilarKey(c.name)))
    for (const c of p.batch.create) {
      assert.ok(!keys.has(contractorKey(c.name)), at)
      assert.ok(c.despiteSimilar || !similar.has(contractorSimilarKey(c.name)), at)
      keys.add(contractorKey(c.name))
      similar.add(contractorSimilarKey(c.name))
    }
    assert.equal(new Set(p.batch.fill.map((f) => f.id)).size, p.batch.fill.length, at)
    assert.equal(p.rows.filter((r) => r.action !== null).length, p.batch.create.length + p.batch.fill.length, at)
    for (const r of p.rows) assert.ok(r.action !== null || r.notes.length > 0 || given[r.line] === 'skip' || r.kind === 'fill' || r.kind === 'known', at)
  }
})

test('#1277 weicht eine vorhandene Angabe ab, genügt die Sammelwahl nicht: Ergänzt wird nur nach eigener Antwort', () => {
  for (const [column, now, next] of [['Anschrift', { address: 'Weg 1, 01067 Dresden' }, 'Gasse 9, 80331 München'], ['Telefon', { phone: '0351 1' }, '089 2'], ['E-Mail', { email: 'a@a.example' }, 'b@b.example'], ['Kundennummer', { customerNumber: '1' }, '2']] as const) {
    const list = [contractor('c1', 'Hans Müller', now)]
    const csv = `Name;${column};Notdienst\nHans Müller;${next};0171 5\n`
    const bulk = plan(csv, list, { answers: { 2: 'fill' } })
    assert.deepEqual([bulk.rows[0]?.differs, bulk.rows[0]?.action, bulk.batch.fill, bulk.summary.undecided], [true, null, [], 1], column)
    assert.deepEqual(plan(csv, list, { answers: { 2: 'fill:c1' } }).batch.fill, [{ id: 'c1', values: { emergencyPhone: '0171 5' } }])
  }
  const plainRow = plan('Name;Telefon\nHans Müller;089 2\n', [contractor('c1', 'Hans Müller')], { answers: { 2: 'fill' } })
  assert.deepEqual([plainRow.rows[0]?.differs, plainRow.batch.fill.length], [undefined, 1])
})

test('#1277 „Name (Ort)“ mit gleicher Anschrift ist derselbe: keine Frage nach einem dritten', () => {
  const list = [contractor('c1', 'Hans Müller', { address: 'Weg 1, 01067 Dresden' }), contractor('c2', 'Hans Müller (München)', { address: 'Gasse 9, 80331 München' })]
  const p = plan('Name;Anschrift;Telefon\nHans Müller;Gasse 9, 80331 München;089 2\n', list)
  assert.deepEqual([p.rows[0]?.kind, p.rows[0]?.createAs, p.rows[0]?.targets[0]?.id], ['fill', undefined, 'c2'])
  assert.match(p.rows[0]?.notes[0] ?? '', /als „Hans Müller \(München\)“/)
})

test('#1277 Gleichnamige ohne Anschrift: Ein anderes Telefon macht sie wählbar, in der Datei und gegen das Verzeichnis', () => {
  const p = plan('Name;Telefon\nHans Müller;0351 1\nHans Müller;089 2\nHans Müller;+49 351 1\n')
  assert.deepEqual(p.rows.map((x) => x.createAs), [undefined, 'Hans Müller (2)', undefined])
  assert.match(p.rows[1]?.notes[0] ?? '', /mit dem Telefon „0351 1“/)
  assert.equal(plan('Name;Telefon\nHans Müller;089 2\n', [contractor('c1', 'Hans Müller', { phone: '0351 1' })]).rows[0]?.createAs, 'Hans Müller (2)')
})

test('#1277 Land: nur ein bekanntes kommt in die Anschrift, sonst bleibt die Spalte ohne Ziel', () => {
  const p = plan('Firma;Ort;Land\nKlar;Dresden;Sachsen\n')
  assert.deepEqual([p.batch.create[0]?.address, p.columns[2]?.target], ['Dresden', null])
  assert.match(textsOf(p), /ohne Ziel: .*„Land“ \(z\. B\. „Sachsen“\)/)
  const mixed = plan('Firma;Ort;Land\nKlar;Dresden;DEU\nGlas;Wien;AT\nRohr;Wien;Austria\nDach;Ort;Nirgendwo\n')
  assert.deepEqual(mixed.batch.create.map((c) => c.address), ['Dresden', 'Wien, AT', 'Wien, Austria', 'Ort'])
  assert.match(mixed.rows[3]?.notes.join(' ') ?? '', /„Nirgendwo“/)
})

test('#1277 fünf Listen aus der Nachprüfung', () => {
  const made = (p: ReturnType<typeof plan>) => p.batch.create.map((c) => [c.name, c.address, c.phone])
  const one = plan(Buffer.from('Meine Handwerker;;;;;;\nStand Dezember;;;;;;\nGewerk;Firma;Ansprechpartner;Straße;Nr;PLZ/Ort;Handy\nSanitär;Klar GmbH;;Werkstraße;7;01067 Dresden;0171 1\n;Glas AG;;Hofstraße;2;04109 Leipzig;0171 2\n;;Hans Huber;Am Markt;3;01067 Dresden;0171 3\n', 'latin1'))
  assert.deepEqual(made(one), [['Klar GmbH', 'Werkstraße 7, 01067 Dresden', '0171 1'], ['Glas AG', 'Hofstraße 2, 04109 Leipzig', '0171 2'], ['Hans Huber', 'Am Markt 3, 01067 Dresden', '0171 3']])
  const two = plan('Klar GmbH;Sanitär;0351 1234567;Werkstraße 7, 01067 Dresden\nGlas AG;Glaser;0341 1234567;Hofstraße 2, 04109 Leipzig\n')
  assert.deepEqual(made(two), [['Klar GmbH', 'Werkstraße 7, 01067 Dresden', '0351 1234567'], ['Glas AG', 'Hofstraße 2, 04109 Leipzig', '0341 1234567']])
  assert.match(textsOf(two), /„Spalte 2“ \(z\. B\. „Sanitär“\)/)
  const three = plan('First Name,Last Name,Organization Name,Labels,Phone 1 - Label,Phone 1 - Value,Phone 2 - Label,Phone 2 - Value\nEva,Glas,Klar GmbH,* myContacts,Work,0351 1,Mobile,0171 1\n')
  assert.deepEqual(made(three), [['Klar GmbH', null, '0351 1']])
  assert.match(textsOf(three), /„Phone 2 - Value“ \(z\. B\. „0171 1“\)/)
  const four = plan('Kreditor;Name1;Straße;PLZ;Ort\n70001;Klar GmbH;Werkstraße 7;01067;Dresden\n70002;Glas AG;Hofstraße 2;04109;Leipzig\n')
  assert.deepEqual(made(four), [['Klar GmbH', 'Werkstraße 7, 01067 Dresden', null], ['Glas AG', 'Hofstraße 2, 04109 Leipzig', null]])
  assert.match(textsOf(four), /„Kreditor“/)
  const text = 'Firma\tAnschrift\tKd.-Nr.\tTelefon/Mobil\nKlar GmbH\tWerkstraße 7, 01067 Dresden\tK-1\t0351 1 / 0171 1\nGlas AG\tHofstraße 2, 04109 Leipzig\tK-2\t0341 2\n'
  const five = plan(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]))
  assert.deepEqual(made(five), [['Klar GmbH', 'Werkstraße 7, 01067 Dresden', '0351 1 / 0171 1'], ['Glas AG', 'Hofstraße 2, 04109 Leipzig', '0341 2']])
  assert.deepEqual(five.batch.create.map((c) => c.customerNumber), ['K-1', 'K-2'])
})

// ---------- Invarianten über zufällige Listen ----------
const randomPick = (seed: number) => {
  const dice = makeDice(seed)
  return <T>(list: readonly T[]): T => list[dice(list.length)]!
}

test('#1277 dieselbe Liste ein zweites Mal: nichts Neues und keine Frage nach einem neuen Eintrag', () => {
  const pick = randomPick(11)
  for (let run = 0; run < 400; run++) {
    const row = () => [pick(['Hans Müller', 'Hans  müller', 'Müller GmbH', 'Fa. Müller', 'Klar']), pick(['Weg 1, 01067 Dresden', 'Ring 2, 80331 München', 'Allee 3, 80331 München', '']), pick(['', '0351 1', '089 2']), pick(['', 'a@a.example'])].join(';')
    const csv = `Name;Anschrift;Telefon;E-Mail\n${Array.from({ length: 7 }, row).join('\n')}\n`
    const before = pick([[], [contractor('c0', 'Hans Müller', { address: pick([null, 'Weg 1, 01067 Dresden']), phone: pick([null, '0351 1']) })]])
    // Allem zustimmen, was gefragt wird; eine Antwort kann die nächste Zeile ändern
    const answers: ContractorImportDecisions['answers'] = {}
    let p = plan(csv, before)
    for (let i = 0; i < 20; i++) {
      const open = p.rows.find((x) => x.action === null && answers[x.line] === undefined && (x.kind === 'similar' || x.createAs || x.targets.length > 0))
      if (!open) break
      answers[open.line] = open.kind === 'similar' || open.createAs ? 'create' : `fill:${open.targets[0]!.id}`
      p = plan(csv, before, { answers })
    }
    const after = before.map((c) => ({ ...c, ...p.batch.fill.find((f) => f.id === c.id)?.values }))
    p.batch.create.forEach(({ despiteSimilar: _seen, ...c }, i) => after.push(contractor(`n${i}`, c.name, c)))
    const again = plan(csv, after)
    const at = JSON.stringify([csv, before, answers, again.rows], null, 1)
    assert.deepEqual(again.batch, { create: [], fill: [] }, at)
    assert.ok(again.rows.every((x) => x.createAs === undefined && x.kind !== 'similar' && x.kind !== 'new'), at)
  }
})

test('#1277 still verloren geht nichts: Jeder Wert steht im Ergebnis oder in einem Hinweis', () => {
  const pick = randomPick(23)
  const heads = ['Firma', 'Name', 'Name 1', 'Name 2', 'Vorname', 'Nachname', 'Ansprechpartner', 'Gewerk', 'Telefon', 'Telefon 2', 'Telefon/Mobil', 'Mobil', 'Notdienst', 'E-Mail', 'Adresse', 'Straße', 'Nr.', 'PLZ', 'Ort', 'Land', 'Kundennummer', 'Notiz', 'Rabatt', 'Labels', 'Anrede', 'Telefon privat', 'Ort privat', 'Kreditor', 'Fax', '']
  for (let run = 0; run < 1500; run++) {
    const width = pick([2, 3, 4, 6, 9])
    const columns = Array.from({ length: width }, () => pick(heads))
    let n = 0
    const value = (head: string) => {
      n++
      const word = `Wert${String.fromCharCode(97 + (n % 26))}${String.fromCharCode(97 + (Math.floor(n / 26) % 26))}x`
      if (pick([true, false, false])) return ''
      if (/Tel|Mobil|Notd|Fax/.test(head)) return `0351 ${1000 + n}`
      if (/PLZ|Kred/.test(head)) return String(10000 + n)
      return head === 'Land' ? pick(['Deutschland', 'AT', 'Sachsen']) : head === 'E-Mail' ? `${word}@a.example` : head === 'Straße' ? pick([word, `${word} ${n}`]) : word
    }
    const body = Array.from({ length: pick([1, 3, 5]) }, () => columns.map(value))
    const lines = [...(pick([true, false]) ? [['Titel oben', ...columns.slice(1).map(() => '')]] : []), ...(pick([true, true, false]) ? [columns] : []), ...body]
    const csv = `${lines.map((l) => l.join(';')).join('\n')}\n`
    const read = readCsv(Buffer.from(csv), CONTRACTOR_TABLE)
    if ('problem' in read) continue
    const p = plan(csv)
    if (p.problem !== null) continue
    const notices = textsOf(p)
    const at = `${csv}\n${notices}\n${JSON.stringify(p.rows, null, 1)}`
    for (const [i, cells] of lines.entries()) {
      if (cells.every((c) => c === '')) continue
      const row = p.rows.find((x) => x.line === i + 1)
      const unread = p.columns.flatMap((c, k) => (c.target === null && c.sample !== null && notices.includes(`„${c.name}“`) ? [k] : []))
      // Die Zeile mit den Spaltennamen steht als Beschriftung der Spalten da, ein Titel darüber im Hinweis
      const shown = row ? `${row.name}\n${row.details.map((d) => d.value).join('\n')}\n${row.notes.join('\n')}\n${notices}` : `${p.columns.map((c) => c.name).join('\n')}\n${notices}`
      if (row && ['heading', 'rejected'].includes(row.kind)) { assert.ok(row.notes.length > 0, at); continue }
      for (const [k, cell] of cells.entries()) if (cell !== '' && !(row && unread.includes(k))) assert.ok(shown.includes(cell), `„${cell}“ fehlt\n${at}`)
    }
  }
})

test('#1277 Zahl in der Kopfzeile: ab drei erkannten Spalten sicher, bei zweien eine Frage; Spaltennamen sind nie vorausgewählt', () => {
  const sure = plan('Dienstleister;Gewerk;Telefon;E-Mail;Straße;PLZ;Ort;Rechnungen 2025\nKlar GmbH;Glas;0351 1;a@a.example;Weg 1;01067;Dresden;3\n')
  assert.equal(sure.header, true)
  assert.deepEqual(sure.batch.create.map((c) => [c.name, c.phone]), [['Klar GmbH', '0351 1']])
  assert.match(textsOf(sure), /„Rechnungen 2025“/)

  const csv = 'Firma;Telefon;Umsatz 2025\nKlar GmbH;0351 1234567;100\nGlas AG;0351 2234567;200\n'
  const p = plan(csv)
  assert.match(textsOf(p), /Ist die erste Zeile die Überschrift\?/)
  assert.deepEqual([p.header, p.rows[0]?.asks, p.rows[0]?.action, p.summary.undecided], [false, true, null, 1])
  assert.deepEqual(p.batch.create.map((c) => c.name), ['Klar GmbH', 'Glas AG'])
  assert.deepEqual(plan(csv, [], { answers: { 2: 'skip', 1: 'create' } }).batch.create.map((c) => c.name), ['Firma', 'Glas AG'])
  assert.deepEqual(plan(csv, [], { header: true }).batch.create.map((c) => [c.name, c.phone]), [['Klar GmbH', '0351 1234567'], ['Glas AG', '0351 2234567']])

  // Unter einem Titel fragt Mietfuchs nach der richtigen Zeile
  const titled = `Meine Handwerker;;\n${csv}`
  assert.match(textsOf(plan(titled)), /Ist Zeile 2 die Überschrift\?/)
  assert.deepEqual([plan(titled).headerLine, plan(titled).rows[1]?.asks], [2, true])
  assert.deepEqual(plan(titled, [], { header: true }).batch.create.map((c) => c.name), ['Klar GmbH', 'Glas AG'])

  // Eine einzelne erkannte Zelle neben einer Nummer bleibt ein Eintrag; heißt er wie eine Spalte, entscheidet der Vermieter
  const entry = plan('Müller GmbH;Handwerker;0351 1234567\nMaurer;Handwerker;0351 2234567\n')
  assert.deepEqual([entry.rows[0]?.action, /Überschrift/.test(textsOf(entry))], ['create', false])
  assert.equal(plan('Name;0351 1234567\nKlar;0351 2234567\n').rows[0]?.asks, true)
})

test('#1277 Tel1, Tel 1, Tel 2 und Fax1 sind Spaltennamen', () => {
  for (const [head, want] of [['Firma;Tel1;Fax1', ['name', 'phone', null]], ['Firma;Tel 1;Tel 2', ['name', 'phone', null]], ['Wer;Tel 2;Fax1', [null, 'phone', null]]] as const) {
    const p = plan(`${head}\nKlar;0351 1;0351 2\n`)
    assert.deepEqual([p.header, targets(p)], [true, want], head)
  }
})

test('#1525: eine E-Mail ohne @ bekommt einen Hinweis wie die kurze PLZ', () => {
  const p = plan('Name;E-Mail\nMüller GmbH;keine-mail\nMeier GmbH;info@meier.example\n')
  assert.deepEqual(p.rows.map((r) => r.notes), [['E-Mail: „keine-mail“ ist keine E-Mail-Adresse, es fehlt das @.'], []])
})
