// #1081 (aus Diskussion #1080): Was der Mieter bekommt, sagt einheitlich „Betriebskostenabrechnung“ bzw. „Betriebskosten“,
// der Begriff aus § 556 BGB und der BetrKV, nie „Nebenkosten“. Geprüft an einer Beispielabrechnung: Anschreiben samt
// Betreff, Verwendungszweck und Ankündigung der neuen Vorauszahlung, der Eintrag „von Mietfuchs“ beim Abschluss, die
// Bausteine und Beispiele der Vorlage und der Text der E-Rechnung. Eingefrorene Anschreiben behalten ihren Wortlaut
// (api-anschreiben.test.ts, letter.test.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Settlement, StatementLetter, StoredDocument, Tenancy, Unit } from '../../shared/types.ts'
import { DEFAULT_LETTER_TEXTS, LETTER_FIELDS, adjustedPrepaymentLabel, closedBeforeBetriebskosten, printedSettlementTitle, printedSettlementWord, settlementTitle, splitSentence } from '../../shared/letter.ts'
import { calendarYearPeriod, settlementPeriod } from '../../shared/period.ts'
import { type Server, startServerIn } from '../testing/api.ts'

const WORD = /nebenkosten/i
const noOldWord = (where: string, text: string): void => assert.doesNotMatch(text, WORD, `${where}: ${text}`)
const post = <T>(s: Server, url: string, body: unknown) => s.api<T>(url, { method: 'POST', body: JSON.stringify(body) })

test('#1081: Bezeichnung, Art der Vorauszahlung und Aufteilung sagen „Betriebskosten“', () => {
  const period = settlementPeriod(calendarYearPeriod(2025))
  assert.equal(settlementTitle({ period, heatingPeriods: [] }), 'Betriebskostenabrechnung 2025')
  assert.equal(settlementTitle({ period, heatingPeriods: [], scope: { kind: 'heating', plantId: 'a', plantName: 'Anlage' } }), 'Heizkostenabrechnung 2025', 'Heizkosten bleiben Heizkosten')
  assert.equal(adjustedPrepaymentLabel({ scope: 'all' }, false), 'monatliche Betriebskostenvorauszahlung')
  assert.equal(adjustedPrepaymentLabel({ scope: 'all' }, true), 'monatliche Vorauszahlung für die übrigen Betriebskosten (ohne Heizung)')
  assert.equal(adjustedPrepaymentLabel({ scope: 'heating' }, true), 'monatliche Heizkostenvorauszahlung')
  // Integrationsdurchsicht 0.27.0, M1: Nachdruck ohne eingefrorenes Anschreiben (LegacyStatement.tsx) wie damals.
  assert.equal(adjustedPrepaymentLabel({ scope: 'all' }, false, true), 'monatliche Nebenkostenvorauszahlung')
  assert.equal(adjustedPrepaymentLabel({ scope: 'all' }, true, true), 'monatliche Vorauszahlung für die übrigen Nebenkosten (ohne Heizung)')
  assert.equal(adjustedPrepaymentLabel({ scope: 'heating' }, false, true), 'monatliche Heizkostenvorauszahlung')
  noOldWord('Aufteilung', splitSentence(29200, 12500, 30000, 12000))
  noOldWord('Aufteilung mit Wasser', splitSentence(34200, 17500, 30000, 12000, true))
  for (const [block, text] of Object.entries(DEFAULT_LETTER_TEXTS)) noOldWord(`Baustein ${block}`, text)
  for (const f of LETTER_FIELDS) noOldWord(`Beispiel {${f.id}}`, f.example)
})

test('#1081: E-Rechnung zur Abrechnung nennt die Umlage der Betriebskosten', () => {
  for (const file of ['../src/invoice.ts', ...fs.readdirSync(new URL('../src/eInvoice/', import.meta.url)).map((f) => `../src/eInvoice/${f}`)]) {
    // Ohne Kommentare (Zeilen- und Blockkommentare) bleibt nur Code; Bezeichner sind englisch, also trifft jedes
    // „Nebenkosten“ darin einen Text, der in die Rechnung gehen kann.
    const code = fs.readFileSync(new URL(file, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1')
    noOldWord(file, code.match(/.*nebenkosten.*/i)?.[0] ?? '')
  }
})

test('#1081: Anschreiben, Verwendungszweck, Ankündigung und der Eintrag beim Abschluss sagen „Betriebskosten“', async () => {
  const s = await startServerIn(fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-')), { NKA_TEST_TODAY: '2026-03-10' })
  try {
    await s.api('/api/settings', { method: 'PUT', body: JSON.stringify({ landlordName: 'Max Vermieter', iban: 'DE02120300000000202051', paymentDeadlineDays: 14 }) })
    const unit = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 60, participates: true })
    // Zwei Staffeln mit einer echten Heizanlage (wie api-zweite-vorauszahlung-wasser.test.ts): Das Anschreiben nennt die
    // Teile der neuen Vorauszahlung ({Aufteilung}) und die „übrigen Betriebskosten“.
    const tenancy = await post<Tenancy>(s, '/api/tenancies', { unitId: unit.id, tenantName: 'Erika Mustermann', persons: 1, start: '2024-01-01', end: null, prepayments: [{ from: '2024-01', monthlyCents: 30000 }] })
    const { plant } = await post<{ plant: { id: string } }>(s, '/api/heating-plants', { energy: 'gas', method: 'service' })
    await post(s, '/api/costItems', { period: '2025-01', category: 'Heizung und Warmwasser', description: 'Messdienst', amountCents: 150000, key: 'area', heatingPlantId: plant.id })
    await post(s, '/api/costItems', { period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 200000, key: 'area' })
    const preview = await post<{ token: string }>(s, `/api/heating-plants/${plant.id}/separate/preview`, { separate: true, month: '2025-01' })
    await s.api(`/api/heating-plants/${plant.id}/separate`, { method: 'PUT', body: JSON.stringify({ separate: true, month: '2025-01', answers: { steps: { [tenancy.id]: { '2025-01': 12000 } }, token: preview.token } }) })

    const live = await s.api<Settlement>('/api/settlement/2025')
    const letter: StatementLetter = live.letters?.[tenancy.id] ?? assert.fail('kein Anschreiben')
    assert.equal(letter.texts.subject, 'Betriebskostenabrechnung 2025, Wohnung EG')
    assert.match(letter.values.Aufteilung, /übrigen Betriebskosten/, 'Beispiel mit Aufteilung')
    assert.match(letter.values.Vorauszahlungsart, /Betriebskosten/)
    for (const [block, text] of Object.entries(letter.texts)) noOldWord(`Anschreiben ${block}`, text)
    for (const [field, text] of Object.entries(letter.values)) noOldWord(`Wert {${field}}`, text)

    const closing = await fetch(`${s.base}/api/settlement/2025/close`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sentAt: '2026-03-02' }) })
    assert.equal(closing.status, 201, await closing.clone().text())
    const docs = (await s.api<StoredDocument[]>(`/api/documents?tenancy=${tenancy.id}`)).filter((d) => d.generatedRef !== null)
    assert.deepEqual(docs.map((d) => d.title), ['Betriebskostenabrechnung 2025'])
    const closed = await s.api<Settlement>('/api/settlement/2025')
    // Der Druck entscheidet über den Wortlaut nach der Version, die eingefroren hat; die Route muss sie nennen.
    assert.match(closed.mietfuchsVersion ?? '', /^\d+\.\d+\.\d+/)
    for (const [block, text] of Object.entries(closed.letters?.[tenancy.id]?.texts ?? assert.fail('kein eingefrorenes Anschreiben'))) noOldWord(`eingefroren ${block}`, text)
  } finally {
    s.stop()
  }
})

// Durchsicht S3: Ob eine abgeschlossene Abrechnung den alten Wortlaut behält, entscheidet die Version, die sie eingefroren
// hat, nicht der Anfang ihres Titels. Vorher hießen die Anlagen jeder Abrechnung „Nebenkostenabrechnung“, auch die einer
// Heizkostenabrechnung und die mit dem Titel „Betriebskosten 2026, darin Heiz- und Warmwasserkosten …“.
test('#1081: Nachdruck: vor 0.27.0 abgeschlossen bleibt der Wortlaut von damals, danach der neue', () => {
  const period = settlementPeriod(calendarYearPeriod(2026))
  const closed = { closedAt: '2027-03-01T10:00:00.000Z', sentAt: '2027-03-02' }
  const heatingScope = { kind: 'heating' as const, plantId: 'a', plantName: 'Anlage' }
  const darin = { period, heatingPeriods: [{ plantId: 'a', period: { ...period, key: '2025-05' as Settlement['period']['key'], from: '2025-05-01', to: '2026-04-30', label: '2025/2026' } }] }
  // offen: heute
  assert.equal(printedSettlementWord({ period, closed: null }), 'Betriebskostenabrechnung')
  assert.equal(printedSettlementTitle({ period, closed: null }), 'Betriebskostenabrechnung 2026')
  // vor 0.27.0 abgeschlossen oder ohne Angabe der Version (vor #759): wie damals
  for (const mietfuchsVersion of ['0.26.0', '0.13.1', undefined]) {
    assert.equal(printedSettlementWord({ period, closed, mietfuchsVersion }), 'Nebenkostenabrechnung', String(mietfuchsVersion))
    assert.equal(printedSettlementWord({ period, closed, mietfuchsVersion, scope: heatingScope }), 'Nebenkostenabrechnung', 'Heizkostenabrechnung von damals')
    assert.equal(printedSettlementWord({ ...darin, closed, mietfuchsVersion }), 'Nebenkostenabrechnung', 'Titel „Betriebskosten …, darin“ von damals')
    assert.equal(printedSettlementTitle({ period, closed, mietfuchsVersion }), 'Nebenkostenabrechnung 2026', 'ohne Anschreiben (vor #415)')
  }
  // ab 0.27.0 (auch eine Vorabversion) abgeschlossen: der neue Wortlaut, die Heizkostenabrechnung heißt Heizkostenabrechnung
  for (const mietfuchsVersion of ['0.27.0', '0.27.0-rc.1', '1.0.0']) {
    assert.equal(printedSettlementWord({ period, closed, mietfuchsVersion }), 'Betriebskostenabrechnung', mietfuchsVersion)
    assert.equal(printedSettlementWord({ period, closed, mietfuchsVersion, scope: heatingScope }), 'Heizkostenabrechnung')
    assert.equal(printedSettlementTitle({ period, closed, mietfuchsVersion }), 'Betriebskostenabrechnung 2026')
  }
  assert.equal(closedBeforeBetriebskosten('0.26.9'), true)
  assert.equal(closedBeforeBetriebskosten('0.27.0'), false)
})

// Durchsicht 2, S1: Zuerst entscheidet der eingefrorene Titel ({Abrechnung} des Anschreibens), die Version nur, wo er nichts
// sagt. Sonst hieße eine vor dem Versionssprung (main trägt bis zum Release 0.26.0) mit neuem Wortlaut abgeschlossene
// Abrechnung an den Anlagen „Nebenkostenabrechnung“, im Betreff „Betriebskostenabrechnung“.
test('#1081: Nachdruck: der eingefrorene Titel geht der Version vor', () => {
  const period = settlementPeriod(calendarYearPeriod(2026))
  const closed = { closedAt: '2027-03-01T10:00:00.000Z', sentAt: '2027-03-02' }
  const frozen = (title: string) => ({ t1: { values: { Abrechnung: title } } })
  assert.equal(printedSettlementWord({ period, closed, mietfuchsVersion: '0.26.0', letters: frozen('Betriebskostenabrechnung 2026') }), 'Betriebskostenabrechnung')
  assert.equal(printedSettlementWord({ period, closed, mietfuchsVersion: '0.27.0', letters: frozen('Nebenkostenabrechnung 2026') }), 'Nebenkostenabrechnung')
  // Der Titel sagt nichts (Heizkostenabrechnung, „Betriebskosten …, darin“): dann die Version.
  const heatingScope = { kind: 'heating' as const, plantId: 'a', plantName: 'Anlage' }
  assert.equal(printedSettlementWord({ period, closed, mietfuchsVersion: '0.26.0', scope: heatingScope, letters: frozen('Heizkostenabrechnung 2026') }), 'Nebenkostenabrechnung')
  assert.equal(printedSettlementWord({ period, closed, mietfuchsVersion: '0.27.0', scope: heatingScope, letters: frozen('Heizkostenabrechnung 2026') }), 'Heizkostenabrechnung')
  assert.equal(printedSettlementWord({ period, closed, mietfuchsVersion: '0.26.0', letters: frozen('Betriebskosten 2026, darin Heiz- und Warmwasserkosten 01.05.2025–30.04.2026') }), 'Nebenkostenabrechnung')
})

// #1097: Auch die übrige Oberfläche (Seiten, Formulare, Hinweise der Berechnung, Lexikon, Anleitungen) sagt „Betriebskosten“,
// der Begriff aus § 556 BGB und der BetrKV. Geprüft wird der Quelltext ohne Kommentare und Tests; jedes verbliebene
// „Nebenkosten“ steht mit Grund in der Liste. Ein Eintrag, der nichts mehr trifft, ist ebenfalls ein Fehler: Die Liste
// wird nur kürzer.
const KEPT_NEBENKOSTEN: readonly { file: string; text: string; reason: string }[] = [
  // Nachdruck alter Abschlüsse (#1081)
  { file: 'shared/letter.ts', text: "LEGACY_SETTLEMENT_WORD = 'Nebenkostenabrechnung'", reason: 'Nachdruck einer vor 0.27.0 abgeschlossenen Abrechnung wie damals' },
  { file: 'shared/letter.ts', text: "legacy ? 'Nebenkosten' : 'Betriebskosten'", reason: 'Nachdruck einer vor 0.27.0 abgeschlossenen Abrechnung wie damals' },
  // Suchwörter: Wer „Nebenkosten“ tippt oder in seiner Tabelle stehen hat, soll weiter finden bzw. eingelesen werden
  { file: 'client/src/globalSearch.ts', text: "abrechnung: 'Nebenkostenabrechnung Betriebskostenabrechnung", reason: 'Suchwort der globalen Suche' },
  { file: 'shared/glossary.ts', text: 'Umgangssprachlich heißen sie oft Nebenkosten.', reason: 'Suchwort und Verweis im Lexikon (Umlagefähige Betriebskosten)' },
  { file: 'shared/guides.ts', text: 'im Alltag oft Nebenkostenabrechnung genannt', reason: 'Suchwort der Hilfe (Anleitung „Die erste Abrechnung“)' },
  { file: 'server/src/tableImport/tenancyImport.ts', text: "'nebenkostenvorauszahlung', 'nkvorauszahlung'", reason: 'Spaltenköpfe einer fremden Tabelle beim Einlesen' },
  // Dateiformat
  { file: 'shared/tenantOverviewCsv.ts', text: "all: 'alle Nebenkosten'", reason: 'fester Wert der CSV „Ergebnis je Mieter“ (docs/daten-backup.md), Dateiformat' },
  // Inklusivmiete: „inkl. Nebenkosten“ ist die gelebte Angabe, Anlage V fragt in Zeile 24 nach „Neben- / Betriebskosten“
  { file: 'client/src/occupancy.ts', text: "INCLUSIVE_NOTE = 'inkl. Nebenkosten'", reason: 'Kurzvermerk der Inklusivmiete' },
  { file: 'client/src/taxIncome.ts', text: 'davon Inklusivmieten (Nebenkosten eingeschlossen)', reason: 'Inklusivmiete, Anlage V Zeile 24' },
  { file: 'shared/vacancyCsv.ts', text: "'Schätzung mit Inklusivmiete (Nebenkosten eingeschlossen)'", reason: 'Inklusivmiete, Hinweis der CSV „Leerstand und Mietausfall“ (#1108)' },
  { file: 'client/src/taxView.ts', text: "'Anlage V: Nebenkosten nicht gesondert vereinbart.'", reason: 'Angabe der Anlage V (Zeile 24)' },
  { file: 'client/src/pages/Steuer.tsx', text: 'Bei einer Inklusivmiete sind die Nebenkosten nicht gesondert vereinbart.', reason: 'Angabe der Anlage V (Zeile 24)' },
  { file: 'client/src/pages/Steuer.tsx', text: 'oder nur für einen Teil der Nebenkosten (nur kalt oder nur die Heizung). Die Zeile fragt für das ganze Objekt, ob Nebenkosten gesondert vereinbart sind.', reason: 'Angabe der Anlage V (Zeile 24)' },
  // Gewerbe, Stellplatz, Lager: § 556 BGB und die BetrKV gelten nicht, umgelegt wird nach Vertrag, auch über die BetrKV hinaus
  { file: 'shared/glossary.ts', text: "title: 'Nebenkosten bei Gewerbe, Stellplatz oder Lager'", reason: 'kein Wohnraum, BetrKV gilt nicht' },
  { file: 'shared/glossary.ts', text: 'regeln nur Wohnraum. Nebenkosten trägt der Mieter, soweit', reason: 'kein Wohnraum, BetrKV gilt nicht' },
  { file: 'shared/law/rules.ts', text: "title: 'Umlage der Nebenkosten bei Gewerbe, Stellplatz oder Lager'", reason: 'kein Wohnraum, BetrKV gilt nicht' },
  { file: 'shared/law/rules.ts', text: 'der Mieter trägt Nebenkosten, soweit der Vertrag ihre Umlage bestimmt', reason: 'kein Wohnraum, BetrKV gilt nicht' },
  { file: 'server/src/calc.ts', text: 'der Mieter trägt Nebenkosten, soweit der Vertrag sie bestimmt', reason: 'kein Wohnraum, BetrKV gilt nicht' },
  { file: 'client/src/components/ContractAgreementFields.tsx', text: 'trägt der Mieter Nebenkosten, soweit der Vertrag sie bestimmt', reason: 'kein Wohnraum, BetrKV gilt nicht' },
  { file: 'shared/guides.ts', text: 'bei einer separat vermieteten Garage Nebenkosten', reason: 'separat vermietete Garage: kein Wohnraum, BetrKV gilt nicht' },
  { file: 'client/src/tenancyModel.ts', text: "nonResidential(w) ? 'Nebenkosten' : 'Betriebskosten'", reason: 'Überschneidung an Stellplatz, Lager, Gewerbe: kein Wohnraum, BetrKV gilt nicht' },
  // Umsatzsteuer: Die Option nach § 9 UStG gibt es nur bei Gewerbe, Stellplatz und Lager (siehe oben)
  { file: 'shared/glossary.ts', text: 'Dann tragen Miete und Nebenkosten Umsatzsteuer', reason: 'Option zur Umsatzsteuer, nur ohne Wohnraum' },
  { file: 'server/src/calc.ts', text: "warn('vat.on-top-unknown'", reason: 'Option zur Umsatzsteuer, nur ohne Wohnraum' },
  { file: 'server/src/calc.ts', text: "warn('vat.not-agreed'", reason: 'Option zur Umsatzsteuer, nur ohne Wohnraum' },
  { file: 'server/src/calc.ts', text: "warn('vat.treatment-changed'", reason: 'Option zur Umsatzsteuer, nur ohne Wohnraum' },
  // Kabelfernsehen: „Nebenkostenprivileg“ ist der eingeführte Name; der Titel des Registers friert in Abrechnungen ein
  { file: 'server/src/calc.ts', text: "makeNotice('tv-signal.partial-year'", reason: 'Fachwort Nebenkostenprivileg' },
  { file: 'server/src/calc.ts', text: "makeNotice('tv-signal.ended'", reason: 'Fachwort Nebenkostenprivileg' },
  { file: 'shared/law/bgb-betrkv.ts', text: "title: 'Kabelfernsehen über die Nebenkosten'", reason: 'Titel friert als AppliedValue in Abrechnungen ein' },
  { file: 'shared/law/rules.ts', text: "title: 'Kabelfernsehen über die Nebenkosten'", reason: 'Titel friert als AppliedValue in Abrechnungen ein' },
  // Kaufnebenkosten: etwas anderes
  { file: 'shared/glossary.ts', text: 'einschließlich der anteiligen Nebenkosten des Kaufs', reason: 'Nebenkosten des Kaufs (Anschaffungskosten)' },
  { file: 'shared/glossary.ts', text: 'entfallen 80 % der Nebenkosten von 20.000 €', reason: 'Nebenkosten des Kaufs (Anschaffungskosten)' },
  // Produktbeschreibung wie Website und Store
  { file: 'client/src/App.tsx', text: "'Nebenkosten im Griff'", reason: 'Leitsatz der Marke in der Seitenleiste' },
  // Erkennung im Verwendungszweck: Mieter schreiben das Wort, die Oberfläche zeigt es nicht
  { file: 'server/src/bank/purposeClaims.ts', text: 'vorbehalt|nebenkosten|nk|heizkosten', reason: 'Wort in Überweisungen der Mieter, nicht angezeigt' },
  { file: 'server/src/bank/importPlan.ts', text: 'nebenkosten|betriebskosten|heizkosten', reason: 'Suchwort im Verwendungszweck fremder Umsätze (#1558), nicht angezeigt' },
  { file: 'server/src/tableImport/paymentImport.ts', text: "'kaltmiete', 'nebenkosten', 'nk'", reason: 'Wort in Tabellen und Überweisungen (#1024), nicht angezeigt' },
  { file: 'server/src/tableImport/paymentImport.ts', text: "'mieteundnebenkosten', 'vorauszahlung'", reason: 'Wort in Tabellen und Überweisungen (#1024), nicht angezeigt' },
  { file: 'server/src/tableImport/paymentImport.ts', text: "settlement: ['abrechnung', 'nebenkostenabrechnung'", reason: 'Wort in Tabellen und Überweisungen (#1024), nicht angezeigt' },
  { file: 'server/src/tableImport/paymentImport.ts', text: "text.replace(/\\bNK\\b/gi, 'Nebenkosten')", reason: 'Wort in Tabellen und Überweisungen (#1024), nicht angezeigt' },
  { file: 'server/src/tableImport/unitImport.ts', text: "'warmmiete', 'nebenkosten'", reason: 'Spaltenköpfe einer fremden Tabelle beim Einlesen (#1019), nicht angezeigt' },
  // Prompts an das Modell: keine Oberfläche, eine Änderung verlangte einen KI-Prüflauf
  { file: 'server/src/extract.ts', text: 'Du bist ein Assistent für die Nebenkostenabrechnung', reason: 'Prompt an das Modell' },
  { file: 'server/src/extract.ts', text: 'für eine Nebenkostenabrechnung:', reason: 'Prompt an das Modell' },
  { file: 'server/src/extract.ts', text: '(Wasser, Strom oder Wärme) für eine Nebenkostenabrechnung', reason: 'Prompt an das Modell' },
  { file: 'server/src/extractHeating.ts', text: 'SERVICE_PROMPT = `Du bist ein Assistent für die Nebenkostenabrechnung', reason: 'Prompt an das Modell' },
  { file: 'server/src/extractHeating.ts', text: 'FUEL_PROMPT = `Du bist ein Assistent für die Nebenkostenabrechnung', reason: 'Prompt an das Modell' },
  { file: 'server/src/extractReadingList.ts', text: 'für die Nebenkostenabrechnung eines privaten Vermieters', reason: 'Prompt an das Modell' },
]

const ROOT = new URL('../../', import.meta.url)
function sourceFiles(dir: string): string[] {
  return fs.readdirSync(new URL(dir, ROOT), { withFileTypes: true }).flatMap((e) => {
    const rel = `${dir}/${e.name}`
    if (e.isDirectory()) return e.name === 'node_modules' || e.name === 'testing' ? [] : sourceFiles(rel)
    return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [rel] : []
  })
}
// Kommentare fallen weg, ihre Zeilenumbrüche bleiben, damit die gemeldete Zeile stimmt. Ein „//“ zählt als Kommentar nur am
// Zeilenanfang oder nach Leerraum und nur, wenn davor in der Zeile jede Art Anführungszeichen geschlossen ist (Durchsicht
// C3: sonst fiel „Text // Nebenkosten“ in einer Zeichenkette heraus). Bewusst einfach: über Zeilen reichende Vorlagen sieht
// es nicht.
function withoutLineComment(line: string): string {
  for (let at = line.indexOf('//'); at !== -1; at = line.indexOf('//', at + 2)) {
    if (at > 0 && !/\s/.test(line[at - 1] ?? '')) continue
    const before = line.slice(0, at).replace(/\\./g, '')
    if (['\'', '"', '`'].every((q) => before.split(q).length % 2 === 1)) return line.slice(0, at)
  }
  return line
}
const withoutComments = (code: string): string =>
  code.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, '')).split('\n').map(withoutLineComment).join('\n')

test('#1097: Die Oberfläche sagt „Betriebskosten“, verbliebenes „Nebenkosten“ nur mit Grund', () => {
  const unexpected: string[] = []
  const used = new Set<number>()
  for (const file of ['client/src', 'shared', 'server/src'].flatMap(sourceFiles)) {
    const lines = withoutComments(fs.readFileSync(new URL(file, ROOT), 'utf8')).split('\n')
    lines.forEach((line, i) => {
      // Kaufnebenkosten (#1148: Grunderwerbsteuer, Notar, Makler) sind ein eigener Begriff, keine Betriebskosten.
      if (!WORD.test(line.replace(/Kaufnebenkosten/g, ''))) return
      const hit = KEPT_NEBENKOSTEN.findIndex((k) => k.file === file && line.includes(k.text))
      if (hit === -1) unexpected.push(`${file}:${i + 1}: ${line.trim().slice(0, 160)}`)
      else used.add(hit)
    })
  }
  assert.deepEqual(unexpected, [], '„Nebenkosten“ ohne Grund in der Liste')
  assert.deepEqual(KEPT_NEBENKOSTEN.filter((_, i) => !used.has(i)).map((k) => `${k.file}: ${k.text}`), [], 'Eintrag trifft nichts mehr')
})

// Durchsicht C3: Ein „//“ in einer Zeichenkette ist kein Kommentar; sonst fiele ein „Nebenkosten“ dahinter durch den Wächter.
test('#1097: der Wächter nimmt nur echte Kommentare heraus', () => {
  assert.match(withoutComments("const a = 'Text // Nebenkosten'"), /Nebenkosten/)
  assert.match(withoutComments('const b = `${x} // Nebenkosten`'), /Nebenkosten/)
  assert.match(withoutComments("const u = 'https://example.org' + ' Nebenkosten'"), /Nebenkosten/)
  assert.doesNotMatch(withoutComments('foo() // Nebenkosten'), /Nebenkosten/)
  assert.doesNotMatch(withoutComments('  // Nebenkosten'), /Nebenkosten/)
  assert.doesNotMatch(withoutComments('/* Nebenkosten */ const c = 1'), /Nebenkosten/)
  assert.equal(withoutComments('a\n/* x\ny */\nb').split('\n').length, 4, 'Zeilen bleiben')
})
