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
