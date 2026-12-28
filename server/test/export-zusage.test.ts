// Kompatibilitätszusage ab 1.0 (#447), Teil „Exportformate“: Die Form der Exporte ist hier gebunden, damit sie sich
// nicht nebenbei ändert. Was die Zusage meint, steht in docs/daten-backup.md („Exporte und ihre Form“):
//
// - **JSON-Export der Abrechnung** (`format: mietfuchs-abrechnung`, `version`): der Export eines festen Bestands gegen
//   die eingecheckte Datei fixtures/export/abrechnung-v<version>.json. Der Bestand ist Beispiel A der eigenen
//   Heizkostenabrechnung (server/testing/selfHeating.ts), weil er jeden Teil der Form füllt (Positionen, Sonderzeilen,
//   Heizungsblöcke).
// - **CSV-Export der Abrechnung**, **die Übersicht „Ergebnis je Mieter“ (#773)**, **„Kosten je Wohnung“ (#801)**, **„Betriebskosten je m² im Verlauf“ (#1101)**, **die Müllmeldung (#964)**, **„Miete im Verlauf“ (#1107)**, **„Leerstand und Mietausfall“ (#1108)**, **„Ergebnisse der Abrechnungen über die Jahre“ (#1109)**, **„Instandhaltung je Objekt“ (#1110)** und **die beiden CSV-Dateien des Steuer-ZIP**: die Kopfzeile jeder Datei wortgleich,
//   in jeder ihrer Spielarten.
//
// **Die Regel für das JSON** (dieselbe wie in der Doku): Vorhandene Felder behalten Namen, Art und Bedeutung; neue
// Felder können dazukommen, wer den Export liest, ignoriert unbekannte. Entfernen, Umbenennen oder eine andere
// Bedeutung verlangen `version` + 1 und einen Eintrag im CHANGELOG. Texte, die nur Anzeige sind (`DISPLAY_TEXT`),
// gehören nicht zur Zusage. Der Test unterscheidet deshalb drei Fälle, je mit eigener Ansage:
//   (a) Formbruch: ein Feld der Fixture fehlt oder hat eine andere Art.
//   (b) additiv: es gibt neue Felder. Erlaubt; die Fixture wird neu erzeugt, das CHANGELOG nennt sie.
//   (c) gleiche Form, anderer Wert: Die Berechnung von Beispiel A hat sich geändert. Kein Exportthema.
//
// **Die Fixture wird nie von selbst überschrieben.** Neu erzeugen:
//     GOLDEN=diff node --test test/export-zusage.test.ts      (im Ordner server/)
// dann liegt das Ist-Ergebnis als abrechnung-v<version>.actual.json daneben und wird von Hand übernommen.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { periodKey } from '../../shared/period.ts'
import { computeSettlement, taxReport } from '../src/calc.ts'
import { EXPORT_FORMAT, EXPORT_VERSION, settlementExportCsv, settlementExportJson, type ExportableSettlement } from '../src/settlementExport.ts'
import { incomeCsv, planTaxArchive, type TaxSplitOfItem } from '../src/taxReceipts.ts'
import { wasteReport, wasteReportCsv } from '../src/wasteReport.ts'
import { rentHistoryCsv, rentHistoryReport } from '../src/rentHistory.ts'
import { RENT_HISTORY_CSV_HEADER } from '../../shared/rentHistory.ts'
import { CSV_ABRECHNUNG, CSV_ANPASSUNG, CSV_E_RECHNUNG, CSV_STAND, CSV_UMFASST, OVERVIEW_CSV_HEADER, overviewCsv, overviewOf } from '../src/tenantOverview.ts'
import { OVERVIEW_REASON_CODES } from '../../shared/tenantOverview.ts'
import { selfSnapshot } from '../testing/selfHeating.ts'
import { caseCOption, VAT_CASE_YEAR } from '../testing/vatCases.ts'
import { snapshotOf } from '../src/snapshot.ts'
import { lettersOf } from '../../shared/letter.ts'
import { PERMANENT_FOLDER, OTHER_DOCUMENTS_FOLDER, planTaxDocuments } from '../src/taxDocuments.ts'
import { COSTS_BY_UNIT_HEADER, costsByUnitCsv } from '../src/costsByUnit.ts'
import { SURPLUS_CSV_HEADER, surplusYearsCsv } from '../src/surplusYears.ts'
import { VACANCY_CSV_HEADER, vacancyCsv, vacancyReport } from '../src/vacancy.ts'
import { resultHistoryCsv } from '../src/resultHistory.ts'
import { RESULT_HISTORY_CSV_HEADER } from '../../shared/resultHistory.ts'
import { propertyReturnCsv, RETURN_CSV_HEADER } from '../../shared/propertyReturnCsv.ts'
import { MAINTENANCE_CSV_HEADER, maintenanceHistoryCsv } from '../src/maintenanceHistory.ts'
import { COST_PER_AREA_HEADER, costPerAreaCsv } from '../src/costPerArea.ts'

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'export')
const REGENERATE = 'GOLDEN=diff node --test test/export-zusage.test.ts (im Ordner server/)'
const firstLine = (csv: string): string => csv.replace(/^﻿/, '').split('\r\n')[0] ?? assert.fail('leere Datei')

// Felder, deren Text nur Anzeige ist (aus der Berechnung erzeugte Sätze und Beschriftungen): gebunden ist ihre Art,
// nicht ihr Wortlaut. Als Pfad ohne Listenstellen.
const DISPLAY_TEXT = new Set([
  '.period.label',
  '.errors[].title',
  '.statements[].prepaymentNote',
  '.statements[].rows[].description', '.statements[].rows[].keyLabel', '.statements[].rows[].basisText',
  '.landlord.rows[].description', '.landlord.rows[].keyLabel', '.landlord.rows[].basisText',
  '.heating[].co2Check.findings[].texts[]',
  '.heating[].self.dhw.steps[]',
  '.heating[].info.contacts[].name', '.heating[].info.contacts[].url', '.heating[].info.contacts[].what', '.heating[].info.contactsChecked',
])

type FormDiff = { broken: string[], added: string[], changed: string[] }
const kindOf = (v: unknown): string => (v === null ? 'null' : Array.isArray(v) ? 'Liste' : typeof v === 'object' ? 'Objekt' : typeof v === 'string' ? 'Text' : typeof v === 'number' ? 'Zahl' : typeof v)
const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)

// Vergleicht die eingecheckte Fassung (`old`) mit dem Export von heute. `at` ist die Stelle, `generic` derselbe Pfad
// ohne Listenstellen (für `DISPLAY_TEXT`).
function formDiff(old: unknown, now: unknown, at = '', generic = '', out: FormDiff = { broken: [], added: [], changed: [] }): FormDiff {
  if (kindOf(old) !== kindOf(now)) {
    out.broken.push(`${at || '(Wurzel)'}: ${kindOf(old)} wurde ${kindOf(now)}`)
  } else if (Array.isArray(old) && Array.isArray(now)) {
    if (old.length !== now.length) out.changed.push(`${at}: ${old.length} Einträge, heute ${now.length}`)
    for (let i = 0; i < Math.min(old.length, now.length); i++) formDiff(old[i], now[i], `${at}[${i}]`, `${generic}[]`, out)
  } else if (isObject(old) && isObject(now)) {
    for (const [k, v] of Object.entries(old)) {
      if (k in now) formDiff(v, now[k], `${at}.${k}`, `${generic}.${k}`, out)
      else out.broken.push(`${at}.${k}: fehlt`)
    }
    for (const k of Object.keys(now)) if (!(k in old)) out.added.push(`${at}.${k}`)
  } else if (old !== now && !DISPLAY_TEXT.has(generic)) {
    out.changed.push(`${at}: ${JSON.stringify(old)} wurde ${JSON.stringify(now)}`)
  }
  return out
}

const BREAK = (n: number): string =>
  `Formbruch im JSON-Export der Abrechnung (${n} Stellen): Ein Feld der Fassung ${EXPORT_VERSION} fehlt oder hat eine andere Art. Vorhandene Felder behalten Namen, Art und Bedeutung ` +
  '(Kompatibilitätszusage, docs/daten-backup.md). Ist der Bruch gewollt: `version` anheben (`EXPORT_VERSION` in server/src/settlementExport.ts), die Änderung im CHANGELOG nennen und die neue Form als ' +
  `abrechnung-v${EXPORT_VERSION + 1}.json daneben einchecken (${REGENERATE}); abrechnung-v${EXPORT_VERSION}.json bleibt als Beleg der alten Fassung liegen. ` +
  'Liefert nur Beispiel A an dieser Stelle etwas anderes (etwa null statt eines Blocks), ist erst die Rechnung zu klären.'
const CALC = (n: number): string =>
  `Die Berechnung von Beispiel A hat sich geändert (${n} Stellen bei gleicher Form): Das ist kein Exportthema, sondern ein Befund der Rechnung. Die Fixture wird dafür nicht einfach neu erzeugt; ` +
  'erst klären, warum Beispiel A (server/testing/selfHeating.ts) anders rechnet. Ist die neue Zahl richtig und gewollt, die Fixture mit Begründung erneuern.'
const ADDED = (n: number): string =>
  `Der JSON-Export der Abrechnung hat ${n} neue Felder. Das ist additiv und erlaubt (wer den Export liest, ignoriert unbekannte Felder), \`version\` bleibt ${EXPORT_VERSION}: ` +
  `die Fixture neu erzeugen mit ${REGENERATE}, die .actual.json als abrechnung-v${EXPORT_VERSION}.json übernehmen, die neuen Felder im CHANGELOG nennen und in docs/daten-backup.md nachtragen.`

// Vergleicht einen Export mit der eingecheckten Fassung `<name>.json`; mit GOLDEN=diff entsteht daneben `<name>.actual.json`.
function goldenExport(name: string, actual: string): void {
  const file = path.join(DIR, `${name}.json`)
  if (process.env.GOLDEN === 'diff') fs.writeFileSync(path.join(DIR, `${name}.actual.json`), actual, 'utf8')
  assert.ok(fs.existsSync(file), `Zur Fassung ${EXPORT_VERSION} des JSON-Exports fehlt die Datei ${path.basename(file)}. Erzeugen mit ${REGENERATE}, dann die .actual.json unter diesem Namen einchecken.`)
  const stored: unknown = JSON.parse(fs.readFileSync(file, 'utf8'))
  const now: unknown = JSON.parse(actual)
  const diff = formDiff(stored, now)
  // In dieser Reihenfolge: Ein Bruch geht vor, und eine geänderte Zahl darf nicht mit „additiv, neu erzeugen“ untergehen.
  assert.deepEqual(diff.broken.slice(0, 30), [], BREAK(diff.broken.length))
  assert.deepEqual(diff.changed.slice(0, 30), [], CALC(diff.changed.length))
  assert.deepEqual(diff.added.slice(0, 30), [], ADDED(diff.added.length))
}

test('JSON-Export der Abrechnung: Form und Zahlen eines festen Bestands wie in der eingecheckten Fassung', () => {
  const computed = computeSettlement(selfSnapshot())
  goldenExport(`abrechnung-v${EXPORT_VERSION}`, `${JSON.stringify(settlementExportJson({ ...computed, closed: null }, { id: 'objekt-1', name: 'Beispiel A' }), null, 2)}\n`)
})

// Durchsicht S1 (#316, S1-6c): Beispiel A hat keinen Mieter mit Umsatzsteuer. Fall C1 (Laden mit Option, zuzüglich, netto
// geführte Staffel) bindet die Felder, die nur dort Werte tragen: `charge.byRate[]`, `prepaymentBasis`,
// `adjustment.basis` und `invoice` (noch null). Eigene Datei neben abrechnung-v2.json, damit Beispiel A und der Vergleich der
// Fassungen bleiben, wie sie sind.
test('JSON-Export der Abrechnung: Fall C1 mit Umsatzsteuer wie in der eingecheckten Fassung', () => {
  const src = caseCOption()
  const computed = computeSettlement(snapshotOf(src, VAT_CASE_YEAR))
  const letters = lettersOf(computed, {
    settings: { landlordName: 'Max', iban: '', paymentDeadlineDays: 30 }, property: null,
    tenancies: src.tenancies.map((t) => ({ id: t.id, end: t.end, prepayments: t.prepayments, correspondenceAddress: '' })),
    installation: {}, propertyTexts: {}, own: {}, asOf: '2026-03-01',
  })
  const json = settlementExportJson({ ...computed, closed: null, letters }, { id: 'objekt-c', name: 'Fall C' })
  const laden = json.statements.find((st) => st.tenancyId === 't-laden') ?? assert.fail('kein Laden')
  assert.ok(laden.charge.byRate.length > 0)
  assert.equal(laden.prepaymentBasis, 'net')
  assert.equal(laden.adjustment?.basis, 'net')
  assert.equal(laden.invoice, null)
  goldenExport(`abrechnung-v${EXPORT_VERSION}-ust`, `${JSON.stringify(json, null, 2)}\n`)
})

// Fassung 2 (#316, S1-6c): Die Fassung 1 bleibt als Beleg liegen. Gegenüber ihr kommen nur Felder hinzu (`charge`,
// `invoice` je Mieter, `inputVatCents` je Zeile); geändert ist nur `version`, gebrochen nichts. Was die Fassung bricht,
// ist die Beziehung `balanceCents = prepaymentCents − totalShareCents` bei einem Mieter mit Umsatzsteuer
// (vat-exporte.test.ts), nicht die Form.
// Ein Betrag ist in Fassung 2 berichtigt (#1464), Fassung 1 bleibt, wie sie war: der Vorschlag für Mieter C2 (Einzug 01.10.2025).
// Heizung 655,10 - 56,26 € auf 360 ‰ der Gradtage, Warmwasser 95,65 - 7,91 € auf 92 von 365 Tagen: im Jahr 1.663,44 + 348,10 €,
// ein Zwölftel 167,63 €, also 168 € statt 227 €.
test('JSON-Export der Abrechnung: Fassung 2 ergänzt Fassung 1 nur', () => {
  const read = (v: number): unknown => JSON.parse(fs.readFileSync(path.join(DIR, `abrechnung-v${v}.json`), 'utf8'))
  const diff = formDiff(read(1), read(2))
  assert.deepEqual(diff.broken, [])
  assert.deepEqual(diff.changed, ['.version: 1 wurde 2', '.statements[3].suggestedMonthlyCents: 22700 wurde 16800'])
  const added = new Set(diff.added.map((a) => a.replace(/\[\d+\]/g, '[]')))
  assert.deepEqual([...added].sort(), ['.landlord.rows[].inputVatCents', '.statements[].charge', '.statements[].invoice', '.statements[].rows[].inputVatCents'])
})

test('JSON-Export der Abrechnung: der Formvergleich unterscheidet Bruch, neues Feld, andere Zahl und Anzeigetext', () => {
  const old = { version: 1, statements: [{ tenancyId: 'A', balanceCents: 100, prepaymentNote: 'ein Satz', rows: [{ shareCents: 1, basisText: '60 von 120 m²', kind: null }] }] }
  const st = old.statements[0] ?? assert.fail('keine Abrechnung')
  const row = st.rows[0] ?? assert.fail('keine Zeile')
  const withRow = (r: unknown): unknown => ({ ...old, statements: [{ ...st, rows: [r] }] })
  assert.deepEqual(formDiff(old, structuredClone(old)), { broken: [], added: [], changed: [] })
  // (a) Feld fehlt, heißt anders oder hat eine andere Art
  assert.deepEqual(formDiff(old, withRow({ basisText: row.basisText, kind: null })).broken, ['.statements[0].rows[0].shareCents: fehlt'])
  assert.deepEqual(formDiff(old, withRow({ ...row, shareCents: '1' })).broken, ['.statements[0].rows[0].shareCents: Zahl wurde Text'])
  assert.deepEqual(formDiff(old, withRow({ ...row, kind: 'co2Relief' })).broken, ['.statements[0].rows[0].kind: null wurde Text'])
  // (b) neues Feld, sonst nichts
  assert.deepEqual(formDiff(old, withRow({ ...row, neu: 1 })), { broken: [], added: ['.statements[0].rows[0].neu'], changed: [] })
  // (c) andere Zahl, andere Zahl der Zeilen
  assert.deepEqual(formDiff(old, withRow({ ...row, shareCents: 2 })).changed, ['.statements[0].rows[0].shareCents: 1 wurde 2'])
  assert.equal(formDiff(old, { ...old, statements: [{ ...st, rows: [row, row] }] }).changed.length, 1)
  // Anzeigetext: nach Art, nicht nach Wortlaut
  assert.deepEqual(formDiff(old, { ...old, statements: [{ ...st, prepaymentNote: 'anders', rows: [{ ...row, basisText: '60 von 120 Quadratmetern' }] }] }), { broken: [], added: [], changed: [] })
  assert.equal(formDiff(old, withRow({ ...row, basisText: null })).broken.length, 1)
  // Kennungen sind kein Anzeigetext
  assert.equal(formDiff(old, { ...old, statements: [{ ...st, tenancyId: 'B' }] }).changed.length, 1)
})

test('JSON-Export der Abrechnung: Kennung und Fassung stehen vorn, und die Fixture trägt dieselbe Fassung', () => {
  const stored: unknown = JSON.parse(fs.readFileSync(path.join(DIR, `abrechnung-v${EXPORT_VERSION}.json`), 'utf8'))
  if (stored === null || typeof stored !== 'object') assert.fail('die Fixture ist kein Objekt')
  assert.deepEqual(Object.keys(stored).slice(0, 2), ['format', 'version'])
  assert.equal(Reflect.get(stored, 'format'), EXPORT_FORMAT)
  assert.equal(Reflect.get(stored, 'version'), EXPORT_VERSION)
  assert.equal(EXPORT_FORMAT, 'mietfuchs-abrechnung', 'die Kennung des Formats ändert sich nie; eine neue Form bekommt eine neue Fassung')
})

const statement: ExportableSettlement['statements'][number] = {
  tenancyId: 't1', unitId: 'u1', tenantName: 'Mieter', unitName: 'EG', persons: 2, days: 365, personDays: 730, periodStart: '2025-01-01', periodEnd: '2025-12-31',
  rows: [{ costItemId: 'c1', category: 'Grundsteuer', description: 'Grundsteuer', totalCents: 60000, key: 'area', keyLabel: 'Wohnfläche', shareCents: 30000 }],
  totalShareCents: 30000, total35aCents: 0, prepaymentCents: 48000, prepaymentOverridden: false, suggestedMonthlyCents: 2500, balanceCents: 18000,
}
const settlement: ExportableSettlement = {
  period: { key: periodKey('2025-01'), from: '2025-01-01', to: '2025-12-31', short: false, label: '2025' },
  deadline: '2026-12-31', totalCostsCents: 60000, statements: [statement], landlord: { totalCents: 30000, rows: [] }, closed: null,
}

const CHANGED = 'Die Kopfzeile fällt unter die Kompatibilitätszusage ab 1.0 (docs/daten-backup.md, „Exporte und ihre Form“): Eine Änderung braucht einen Eintrag im CHANGELOG, und die Doku nennt die neue Kopfzeile.'

test('CSV-Export der Abrechnung: Kopfzeile wortgleich, mit und ohne Kosten der Gemeinschaft', () => {
  assert.equal(firstLine(settlementExportCsv(settlement)),
    'Mieter;Wohnung;Zeitraum von;Zeitraum bis;Zeile;Kostenart;Beschreibung;Gesamtkosten;Schlüssel;Basis;Anteil;davon Lohnanteil § 35a', CHANGED)
  const external = { ...statement, rows: statement.rows.map((r) => ({ ...r, key: 'external' as const })) }
  assert.equal(firstLine(settlementExportCsv({ ...settlement, statements: [external] })),
    'Mieter;Wohnung;Zeitraum von;Zeitraum bis;Zeile;Kostenart;Beschreibung;Gesamtkosten bzw. Anteil an der Gemeinschaft;Schlüssel;Basis;Anteil;davon Lohnanteil § 35a', CHANGED)
})

// #1011: Die Mieternummer kommt nur hinzu, wo es eine gibt: als Feld `tenantNumber` im JSON und als letzte Spalte
// „Mieternummer“ der CSV. Ohne Nummer bleibt beides wortgleich (Kopfzeile oben, Fixtures). Die Nummer des eingefrorenen
// Anschreibens geht vor der des Mietverhältnisses von heute.
test('#1011: Mieternummer im Export nur, wo es eine gibt, die des Anschreibens vor der von heute', () => {
  const other = { ...statement, tenancyId: 't2', tenantName: 'Zweite' }
  const two: ExportableSettlement = { ...settlement, statements: [statement, other] }
  const numbers = new Map([['t2', ' 4712 ']])
  const json = settlementExportJson(two, { id: 'p', name: 'H' }, numbers)
  assert.equal('tenantNumber' in (json.statements[0] ?? assert.fail('keine Abrechnung')), false)
  assert.equal(json.statements[1]?.tenantNumber, '4712')
  const lines = settlementExportCsv(two, numbers).split('\r\n').filter(Boolean)
  assert.equal(firstLine(settlementExportCsv(two, numbers)), 'Mieter;Wohnung;Zeitraum von;Zeitraum bis;Zeile;Kostenart;Beschreibung;Gesamtkosten;Schlüssel;Basis;Anteil;davon Lohnanteil § 35a;Mieternummer')
  for (const l of lines.slice(1)) assert.equal(l.split(';').length, 13, l)
  assert.ok(lines.filter((l) => l.startsWith('Zweite;')).every((l) => l.endsWith(';4712')))
  assert.ok(lines.filter((l) => !l.startsWith('Zweite;') && l !== lines[0]).every((l) => l.endsWith(';')))
  // Eingefroren im Anschreiben: geht vor der Nummer von heute
  const frozenLetter = { values: { Mieternummer: 'A-1' } } as unknown as NonNullable<ExportableSettlement['letters']>[string]
  const withLetter = settlementExportJson({ ...two, letters: { t2: frozenLetter } }, { id: 'p', name: 'H' }, numbers)
  assert.equal(withLetter.statements[1]?.tenantNumber, 'A-1')
  // Ohne jede Nummer: wie bisher
  assert.equal(firstLine(settlementExportCsv(two, new Map())), firstLine(settlementExportCsv(settlement)))
})

// Durchsicht #1011: Nach dem Abschluss zählt nur die Nummer des eingefrorenen Anschreibens, wie im Nachdruck. Ein Stand
// ohne Nummer darin (vor #1011 oder ohne Nummer abgeschlossen) nennt keine, auch wenn heute eine eingetragen ist.
test('#1011: abgeschlossen nur die eingefrorene Mieternummer, nie die von heute', () => {
  const closed: ExportableSettlement = { ...settlement, closed: { closedAt: '2026-02-01T10:00:00.000Z', sentAt: null } as ExportableSettlement['closed'] }
  const today = new Map([['t1', 'heute']])
  assert.equal('tenantNumber' in (settlementExportJson(closed, { id: 'p', name: 'H' }, today).statements[0] ?? assert.fail('keine Abrechnung')), false)
  assert.equal(firstLine(settlementExportCsv(closed, today)), firstLine(settlementExportCsv(settlement)))
  const frozenLetter = { values: { Mieternummer: 'A-1' } } as unknown as NonNullable<ExportableSettlement['letters']>[string]
  assert.equal(settlementExportJson({ ...closed, letters: { t1: frozenLetter } }, { id: 'p', name: 'H' }, today).statements[0]?.tenantNumber, 'A-1')
})

test('CSV-Export der Abrechnung: die Werte der Spalte „Zeile“ für Positionen, Summen und Ergebnis', () => {
  const kinds = (s: ExportableSettlement): string[] => settlementExportCsv(s).split('\r\n').slice(1).filter(Boolean).map((l) => l.split(';')[4] ?? '')
  assert.deepEqual(kinds(settlement), ['Position', 'Summe Ihrer Kosten', 'Geleistete Vorauszahlungen', 'Guthaben'], CHANGED)
  assert.equal(kinds({ ...settlement, statements: [{ ...statement, balanceCents: -100 }] }).at(-1), 'Nachzahlung', CHANGED)
  assert.equal(kinds({ ...settlement, statements: [{ ...statement, balanceCents: 0 }] }).at(-1), 'Ausgeglichen', CHANGED)
  // Umsatzsteuer (#316, S1-6c): nur bei einem Mieter, dessen Aufstellung eine Rechnung ist
  const charge = {
    costsCents: 30000, netCents: 25210, exemptCents: 0, outputVatCents: 4790, assignedInputVatCents: 0,
    byRate: [{ rate: 19, included: true, netCents: 25210, vatCents: 4790 }],
    prepayment: { grossCents: 48000, netCents: 40336, vatCents: 7664, invoiced: true, openGrossCents: 0, openVatCents: 0 },
    balance: { grossCents: 18000, netCents: 15126, vatCents: 2874 },
  }
  assert.deepEqual(kinds({ ...settlement, statements: [{ ...statement, charge }] }), ['Position', 'Summe Ihrer Kosten', 'Summe netto', 'Umsatzsteuer 19 %', 'Summe brutto',
    'Geleistete Vorauszahlungen', 'Vorauszahlungen netto', 'Umsatzsteuer auf Vorauszahlungen', 'Guthaben'], CHANGED)
  const mixed = { ...charge, exemptCents: 100, byRate: [{ rate: 7, included: false, netCents: 25110, vatCents: 4790 }] }
  assert.ok(kinds({ ...settlement, statements: [{ ...statement, charge: mixed }] }).includes('steuerfrei nach § 4 Nr. 12 UStG'), CHANGED)
  assert.ok(kinds({ ...settlement, statements: [{ ...statement, charge: mixed }] }).includes('Umsatzsteuer 7 %'), CHANGED)
})

const OVERVIEW_HEAD = 'Objekt;Objekt-Kennung;Mietverhältnis-Kennung;Mieter;Wohnung;Abrechnung;Abrechnungszeitraum;Zeitraum von;Zeitraum bis;Stand;abgeschlossen am;versendet am;' +
  'Kosten (EUR);Vorauszahlungen (EUR);Ergebnis (EUR);Guthaben (EUR);Nachzahlung (EUR);Anpassung;Vorauszahlung umfasst;Vorauszahlung bisher je Monat (EUR);' +
  'Vorauszahlung neu je Monat (EUR);Änderung je Monat (EUR);neu ab;davon Heizung bisher je Monat (EUR);davon Heizung neu je Monat (EUR);Bezeichnung des Heizteils;Hinweis;' +
  // Umsatzsteuer (#316, S1-6c), am Ende
  'Kosten netto (EUR);steuerfrei (EUR);Umsatzsteuer auf Kosten (EUR);Vorauszahlungen netto (EUR);Umsatzsteuer auf Vorauszahlungen (EUR);' +
  'Ergebnis netto (EUR);Umsatzsteuer im Ergebnis (EUR);Rechnungsnummer;E-Rechnung'
test('CSV „Ergebnis je Mieter“ (#773): Kopfzeile wortgleich, neue Spalten nur am Ende', () => {
  assert.equal(firstLine(overviewCsv(overviewOf('all', 2025, []))), OVERVIEW_HEAD, CHANGED)
  assert.equal(OVERVIEW_CSV_HEADER.join(';'), OVERVIEW_HEAD, CHANGED)
})

const COSTS_BY_UNIT_HEAD = 'Einheit;Betriebskosten (EUR);Erhaltung und Reparatur (EUR);davon aus Arbeiten (EUR);Summe (EUR)'
const costsByUnitFile = (): string => costsByUnitCsv([{ property: '', report: { year: 2025, totalCents: 0, rows: [] } }])
test('CSV „Kosten je Wohnung“ (#801): Kopfzeile wortgleich, neue Spalten nur am Ende', () => {
  assert.equal(firstLine(costsByUnitFile()), COSTS_BY_UNIT_HEAD, CHANGED)
  assert.equal(COSTS_BY_UNIT_HEADER, COSTS_BY_UNIT_HEAD, CHANGED)
})

const SURPLUS_HEAD = 'Jahr;Objekt;Einnahmen (EUR);Werbungskosten (EUR);Überschuss (EUR);Veränderung zum Vorjahr (EUR);Veränderung zum Vorjahr (%);Hinweis'
const surplusFile = (): string => surplusYearsCsv({ fromYear: null, toYear: 2025, properties: [], totals: [] }, { kind: 'all' })
test('CSV „Überschuss je Jahr“ (#1100): Kopfzeile wortgleich, neue Spalten nur am Ende', () => {
  assert.equal(firstLine(surplusFile()), SURPLUS_HEAD, CHANGED)
  assert.equal(SURPLUS_CSV_HEADER, SURPLUS_HEAD, CHANGED)
})

const COST_PER_AREA_HEAD = 'Zeitraum;von;bis;Stand;Teil;Kostenart;Betrag (EUR);Fläche (m²);je m² (EUR);Veränderung zum vorigen Zeitraum (%);Hinweis'
const costPerAreaFile = (): string => costPerAreaCsv({ propertyName: 'H', periods: [] })
test('CSV „Betriebskosten je m² im Verlauf“ (#1101): Kopfzeile wortgleich, neue Spalten nur am Ende', () => {
  assert.equal(firstLine(costPerAreaFile()), COST_PER_AREA_HEAD, CHANGED)
  assert.equal(COST_PER_AREA_HEADER, COST_PER_AREA_HEAD, CHANGED)
})

const VACANCY_HEAD = 'Jahr;Objekt;Art;Einheit;Mieter;Leerstand (Tage);Leerstand (Monate);Zeiträume;Zuletzt vereinbarte Kaltmiete (EUR);Entgangene Kaltmiete, Schätzung (EUR);Mietrückstand laut Mietkonto (EUR);Hinweis;Leerstandsmiete (EUR)'
const vacancyFile = (): string => vacancyCsv(vacancyReport({ property: { id: 'p', name: 'H' }, units: [], tenancies: [], year: 2025, today: '2026-01-10', ledger: { error: 'x' } }))
test('CSV „Leerstand und Mietausfall“ (#1108): Kopfzeile wortgleich, neue Spalten nur am Ende', () => {
  assert.equal(firstLine(vacancyFile()), VACANCY_HEAD, CHANGED)
  assert.equal(VACANCY_CSV_HEADER, VACANCY_HEAD, CHANGED)
})

const MAINTENANCE_HEAD = 'Jahr;Einheit;Fläche (m²);Erhaltung (EUR);davon aus Arbeiten (EUR);je m² (EUR);Werbungskosten Erhaltung (EUR);Arbeiten;Hinweis'
const maintenanceFile = (): string => maintenanceHistoryCsv({ propertyId: 'p', propertyName: 'H', toYear: 2025, cappedFrom: null, areaM2: 0, rows: [], years: [], average: null })
test('CSV „Instandhaltung“ (#1110): Kopfzeile wortgleich, neue Spalten nur am Ende', () => {
  assert.equal(firstLine(maintenanceFile()), MAINTENANCE_HEAD, CHANGED)
  assert.equal(MAINTENANCE_CSV_HEADER, MAINTENANCE_HEAD, CHANGED)
})

// Die Müllmeldung (#964): die zwölf Monate stehen als „MM.JJJJ“ zwischen Einheit und Personenmonaten.
const WASTE_HEAD = 'Eingang;Einheit;01.2025;02.2025;03.2025;04.2025;05.2025;06.2025;07.2025;08.2025;09.2025;10.2025;11.2025;12.2025;Personenmonate;Vermerk'
const wasteFile = (): string => wasteReportCsv(wasteReport({ property: { id: 'p', name: 'H', address: 'Weg 1\n12345 Ort' }, units: [], tenancies: [], year: 2025, countDay: 1, includeSelf: false }))
test('CSV Müllmeldung (#964): Kopfzeile wortgleich, neue Spalten nur am Ende', () => {
  assert.equal(firstLine(wasteFile()), WASTE_HEAD, CHANGED)
})

// Miete im Verlauf (#1107): feste Kopfzeile, je Wohnung und Stichtag eine Zeile.
const RENT_HISTORY_HEAD = 'Einheit;Zimmer;Fläche (m²);Stichtag;Mieter;Kaltmiete (EUR);Kaltmiete je m² (EUR);Inklusivmiete;Letzte Änderung;Art der letzten Änderung'
const rentHistoryFile = (): string => rentHistoryCsv(rentHistoryReport({ property: { id: 'p', name: 'H' }, units: [], tenancies: [], today: '2025-06-01' }))
test('CSV Miete im Verlauf (#1107): Kopfzeile wortgleich, neue Spalten nur am Ende', () => {
  assert.equal(firstLine(rentHistoryFile()), RENT_HISTORY_HEAD, CHANGED)
  assert.equal(RENT_HISTORY_CSV_HEADER, RENT_HISTORY_HEAD, CHANGED)
})

// Ergebnisse der Abrechnungen über die Jahre (#1109): feste Kopfzeile, je Zeitraum und Mietverhältnis eine Zeile.
const RESULT_HISTORY_HEAD = 'Zeitraum;Zeitraum von;Zeitraum bis;Stand;Mietverhältnis-Kennung;Mieter;Wohnung;Kosten (EUR);Vorauszahlungen (EUR);Ergebnis Betriebskosten (EUR);Ergebnis Heizkosten (EUR);Ergebnis (EUR);Vorauszahlung je Monat (EUR);Deckung durch Vorauszahlungen (%);Hinweis'
const resultHistoryFile = (): string => resultHistoryCsv({ propertyId: 'p', propertyName: 'H', today: '2025-06-01', periods: [], tenants: [] })
test('CSV Ergebnisse über die Jahre (#1109): Kopfzeile wortgleich, neue Spalten nur am Ende', () => {
  assert.equal(firstLine(resultHistoryFile()), RESULT_HISTORY_HEAD, CHANGED)
  assert.equal(RESULT_HISTORY_CSV_HEADER, RESULT_HISTORY_HEAD, CHANGED)
})

// Die Spalten mit festen Werten: Wer sie liest, filtert danach. Ein Wert ändert sich in 1.x nicht (docs/daten-backup.md).
test('CSV „Ergebnis je Mieter“ (#773): die festen Werte der Spalten Abrechnung, Stand, Anpassung und Vorauszahlung umfasst', () => {
  assert.deepEqual(Object.values(CSV_ABRECHNUNG), ['Betriebskosten', 'Heizkosten'], CHANGED)
  assert.deepEqual(OVERVIEW_REASON_CODES, ['Pauschale', 'Inklusivmiete', 'Nutzungswechsel'], CHANGED)
  assert.deepEqual(Object.values(CSV_STAND), ['Entwurf', 'abgeschlossen', 'versendet'], CHANGED)
  assert.deepEqual(Object.values(CSV_ANPASSUNG), ['angekündigt', 'keine', 'kein Anschreiben'], CHANGED)
  assert.deepEqual(Object.values(CSV_UMFASST), ['alle Nebenkosten', 'ohne Heizung', 'Heizung'], CHANGED)
  assert.deepEqual(Object.values(CSV_E_RECHNUNG), ['ja', 'nein'], CHANGED)
})

// Die Übersicht.csv des Steuer-ZIP hat vier Spielarten: Die Spalten „unentgeltlich“ (#257) und „verteilt“ (#262) stehen
// nur, wenn es so einen Teil gibt.
test('Steuer-ZIP, Übersicht.csv: Kopfzeile wortgleich in allen vier Spielarten', () => {
  const split = (over: Partial<TaxSplitOfItem>): Map<string, TaxSplitOfItem> => new Map([['c1', { privateCents: 0, deductibleCents: 100, ...over }]])
  const head = (over: Partial<TaxSplitOfItem>): string => firstLine(planTaxArchive([], new Map(), new Map(), split(over)).overviewCsv)
  assert.equal(head({}), 'Gruppe;Kostenart;Beschreibung;Rechnungssteller;Betrag (EUR);privat (EUR);abziehbar (EUR);Lohnanteil § 35a (EUR);Beleg;Jahr der Zahlung', CHANGED)
  assert.equal(head({ gratuitousCents: 1 }),
    'Gruppe;Kostenart;Beschreibung;Rechnungssteller;Betrag (EUR);privat (EUR);unentgeltlich § 21 Abs. 2 EStG (EUR);abziehbar (EUR);Lohnanteil § 35a (EUR);Beleg;Jahr der Zahlung', CHANGED)
  assert.equal(head({ deferredCents: 1 }),
    'Gruppe;Kostenart;Beschreibung;Rechnungssteller;Betrag (EUR);privat (EUR);verteilt § 82b EStDV (EUR);abziehbar (EUR);Lohnanteil § 35a (EUR);Beleg;Jahr der Zahlung', CHANGED)
  assert.equal(head({ gratuitousCents: 1, deferredCents: 1 }),
    'Gruppe;Kostenart;Beschreibung;Rechnungssteller;Betrag (EUR);privat (EUR);unentgeltlich § 21 Abs. 2 EStG (EUR);verteilt § 82b EStDV (EUR);abziehbar (EUR);Lohnanteil § 35a (EUR);Beleg;Jahr der Zahlung', CHANGED)
})

// Die Steuerübersicht desselben Bestands (Beispiel A, 2025): Auf die Zahlen kommt es hier nicht an, nur auf die Kopfzeile.
const noIncome = taxReport(selfSnapshot())

test('Steuer-ZIP, Einnahmen.csv: Kopfzeile wortgleich, das Jahr steht in zwei Spalten', () => {
  assert.equal(firstLine(incomeCsv(noIncome)),
    'Wohnung;Mieter;Beginn;Ende;an Angehörige vermietet;Miete ohne Umlagen (EUR);davon Inklusivmiete (EUR);davon ohne vereinbarte Miete (EUR);Umlagen laufend (EUR);davon Pauschale (EUR);' +
    'Abrechnung Nachzahlung/Erstattung (EUR);Mieten für frühere Jahre (EUR);Einnahmen 2025, Summe der Zeilen (EUR);darin aus dem Vorjahr nach der Zehn-Tage-Regel (EUR);' +
    'nicht darin, zählt im Folgejahr nach der Zehn-Tage-Regel (EUR);gezahlt 2025 laut Datum, zum Abgleich mit dem Kontoauszug (EUR)', CHANGED)
})

// Dokumente im Steuer-ZIP (#802, Entwurf 11.5): Ordnernamen und Kopfzeile von `Dokumente.csv` (Durchsicht S3).
const documentsCsv = (): string => planTaxDocuments([{
  id: 'd', propertyId: 'p', unitId: null, tenancyId: null, equipmentId: null, workId: null, damageId: null, subjectLabel: 'Objekt H', kind: 'versicherung', date: '2025-01-10', title: 'Police',
  file: 'dddddddddddddddd-p.pdf', originalName: 'p.pdf', mimeType: 'application/pdf', sizeBytes: 1, sha256: 'x', text: null, issuedInvoiceNumber: null,
  lockedUntil: null, lockRule: null, retainUntil: null, retainRule: null, inTaxZip: true, createdAt: '2025-01-10T00:00:00Z',
  folderId: null, serial: null, permanent: false, validUntil: null, generatedRef: null,
}], { tenancies: [], units: [], unassigned: true }, 'p', 2025).csv ?? assert.fail('keine Dokumente.csv')

test('Steuer-ZIP, Dokumente.csv: Kopfzeile wortgleich, Ordner „00 Dauerunterlagen“ und „Weitere Dokumente“', () => {
  assert.equal(firstLine(documentsCsv()), 'Nummer;Art;Datum;Titel;Bezug;Dauerunterlage;Dateiname', CHANGED)
  assert.deepEqual([PERMANENT_FOLDER, OTHER_DOCUMENTS_FOLDER], ['00 Dauerunterlagen', 'Weitere Dokumente'], CHANGED)
})

test('alle CSV-Exporte: Byte-Order-Mark, Semikolon, Zeilenende CRLF', () => {
  for (const [name, csv] of [['Abrechnung', settlementExportCsv(settlement)], ['Rendite und Geldfluss', propertyReturnCsv([])], ['Übersicht.csv', planTaxArchive([], new Map()).overviewCsv], ['Einnahmen.csv', incomeCsv(noIncome)], ['Ergebnis je Mieter', overviewCsv(overviewOf('all', 2025, []))], ['Dokumente.csv', documentsCsv()], ['Kosten je Wohnung', costsByUnitFile()], ['Müllmeldung', wasteFile()], ['Überschuss je Jahr', surplusFile()], ['Betriebskosten je m²', costPerAreaFile()], ['Miete im Verlauf', rentHistoryFile()], ['Leerstand und Mietausfall', vacancyFile()], ['Ergebnisse über die Jahre', resultHistoryFile()], ['Instandhaltung', maintenanceFile()]] as const) {
    assert.ok(csv.startsWith('﻿'), `${name}: Byte-Order-Mark`)
    assert.ok(csv.endsWith('\r\n') && !csv.replace(/\r\n/g, '').includes('\n'), `${name}: Zeilenende CRLF`)
    assert.ok(firstLine(csv).includes(';'), `${name}: Semikolon`)
  }
})

// Die Nutzerdoku nennt die Form, auf die sich die Zusage bezieht. Steht dort etwas anderes als im Programm, gilt keins.
test('docs/daten-backup.md nennt die Fassung des JSON-Exports, sein Beispiel, seine Felder und jede Kopfzeile wortgleich', () => {
  const doc = fs.readFileSync(path.join(DIR, '..', '..', '..', '..', 'docs', 'daten-backup.md'), 'utf8')
  const need = (text: string): void => assert.ok(doc.includes(text), `In docs/daten-backup.md („Exporte und ihre Form“) fehlt: ${text}`)
  need(`"format": "${EXPORT_FORMAT}"`)
  need(`"version": ${EXPORT_VERSION}`)
  need(`server/test/fixtures/export/abrechnung-v${EXPORT_VERSION}.json`)
  need(`\`${firstLine(settlementExportCsv(settlement))}\``)
  need(`\`${firstLine(planTaxArchive([], new Map()).overviewCsv)}\``)
  need(`\`${firstLine(incomeCsv(noIncome))}\``)
  need(`\`${OVERVIEW_CSV_HEADER.join(';')}\``)
  need(`\`${firstLine(documentsCsv())}\``)
  need(`\`${COSTS_BY_UNIT_HEADER}\``)
  need(`\`${SURPLUS_CSV_HEADER}\``)
  need(`\`${VACANCY_CSV_HEADER}\``)
  need(`\`${RETURN_CSV_HEADER}\``)
  need(`\`${MAINTENANCE_CSV_HEADER}\``)
  need(`\`${COST_PER_AREA_HEADER}\``)
  need(`\`${firstLine(wasteFile()).replace(/2025/g, '<Jahr>')}\``)
  need(`\`${RENT_HISTORY_CSV_HEADER}\``)
  need(`\`${RESULT_HISTORY_CSV_HEADER}\``)
  need(`\`${PERMANENT_FOLDER}/\``)
  need(`\`${OTHER_DOCUMENTS_FOLDER}/\``)
  for (const column of ['Gesamtkosten bzw. Anteil an\nder Gemeinschaft', 'unentgeltlich § 21 Abs. 2 EStG (EUR)', 'verteilt § 82b EStDV (EUR)']) need(`\`${column}\``)
  // Die Felder der obersten Ebene, je Mieter und je Zeile, wie die Tabelle sie nennt.
  const json = settlementExportJson(settlement, { id: 'p', name: 'H' })
  const first = json.statements[0] ?? assert.fail('keine Abrechnung')
  for (const key of [...Object.keys(json), ...Object.keys(first), ...Object.keys(first.rows[0] ?? assert.fail('keine Zeile'))]) need(`\`${key}\``)
})
