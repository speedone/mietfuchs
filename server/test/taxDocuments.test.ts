// Dokumente im Steuer-ZIP (#802, Entwurf 11.5): welche Dokumente in welchen Ordner kommen und was `Dokumente.csv` sagt.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { StoredDocument } from '../../shared/types.ts'
import { planTaxDocuments } from '../src/taxDocuments.ts'

const doc = (id: string, patch: Partial<StoredDocument>): StoredDocument => ({
  id, propertyId: 'p1', unitId: null, tenancyId: null, equipmentId: null, workId: null, damageId: null, subjectLabel: 'Objekt Haus', kind: 'sonstiges', date: '2025-05-01', title: id,
  file: `${id.padEnd(16, '0')}-${id}.pdf`, originalName: `${id}.pdf`, mimeType: 'application/pdf', sizeBytes: 10, sha256: 'x', text: null,
  issuedInvoiceNumber: null, lockedUntil: null, lockRule: null, retainUntil: null, retainRule: null, inTaxZip: true, createdAt: '2025-05-01T00:00:00Z',
  folderId: null, serial: null, permanent: false, validUntil: null, generatedRef: null,
  ...patch,
})
const tenancies = [{ id: 't1', start: '2021-03-01', end: null }, { id: 't2', start: '2019-01-01', end: '2023-12-31' }]

test('Steuer-ZIP: Verträge laufender Mietverhältnisse unabhängig vom Datum, übrige Dokumente nur aus dem Jahr', () => {
  const docs = [
    doc('vertrag', { kind: 'mietvertrag', tenancyId: 't1', date: '2021-02-15', title: 'Mietvertrag', subjectLabel: 'Mietverhältnis Wohnung 1. OG, ab 01.03.2021' }),
    doc('alt', { kind: 'mietvertrag', tenancyId: 't2', date: '2019-01-01' }), // Mietverhältnis 2023 beendet
    doc('nachtrag', { kind: 'nachtrag', tenancyId: 't1', date: '2024-01-01', inTaxZip: false }), // abgewählt
    doc('versicherung', { kind: 'versicherung', date: '2025-01-10', title: 'Gebäudeversicherung' }),
    doc('vorjahr', { kind: 'versicherung', date: '2024-01-10' }),
    doc('foto', { kind: 'foto', date: '2025-07-01', inTaxZip: false }),
    doc('anderes', { kind: 'versicherung', date: '2025-01-10', propertyId: 'p2' }),
    doc('notiz', { kind: 'notiz', file: null, originalName: null, text: 'x', date: '2025-03-01', title: '=SUMME(A1)' }),
  ]
  const plan = planTaxDocuments(docs, tenancies, 'p1', 2025)
  assert.deepEqual(plan.files, [
    { zipPath: 'Verträge/2021-02-15 Mietvertrag.pdf', file: 'vertrag000000000-vertrag.pdf' },
    { zipPath: 'Weitere Dokumente/2025-01-10 Gebäudeversicherung.pdf', file: 'versicherung0000-versicherung.pdf' },
  ])
  assert.equal(plan.csv,
    '\uFEFFArt;Datum;Titel;Bezug;Dateiname\r\n' +
    'Mietvertrag;15.02.2021;Mietvertrag;Mietverhältnis Wohnung 1. OG, ab 01.03.2021;Verträge/2021-02-15 Mietvertrag.pdf\r\n' +
    'Versicherung;10.01.2025;Gebäudeversicherung;Objekt Haus;Weitere Dokumente/2025-01-10 Gebäudeversicherung.pdf\r\n' +
    "Notiz;01.03.2025;'=SUMME(A1);Objekt Haus;\r\n")
})

test('Steuer-ZIP: gleiche Namen bekommen eine Nummer, Zeichen, die kein Dateiname trägt, werden zum Bindestrich', () => {
  const docs = [
    doc('a', { kind: 'versicherung', date: '2025-01-10', title: 'Police: Haus/Wohnung' }),
    doc('b', { kind: 'versicherung', date: '2025-01-10', title: 'Police: Haus/Wohnung' }),
  ]
  assert.deepEqual(planTaxDocuments(docs, tenancies, 'p1', 2025).files.map((f) => f.zipPath), [
    'Weitere Dokumente/2025-01-10 Police- Haus-Wohnung.pdf',
    'Weitere Dokumente/2025-01-10 Police- Haus-Wohnung (2).pdf',
  ])
})

test('Steuer-ZIP: ohne Dokumente keine Liste', () => {
  assert.deepEqual(planTaxDocuments([], tenancies, 'p1', 2025), { files: [], csv: null })
})

// Durchsicht K5: Ein Mietverhältnis ohne lesbaren Beginn (gespeichert vor der Prüfung des Tags) läuft nicht in jedem
// Jahr; sein Vertrag zählt dann wie einer ohne Mietverhältnis nach seinem Datum.
test('Steuer-ZIP: Ein Vertrag zu einem Mietverhältnis ohne lesbaren Beginn zählt nach seinem Datum', () => {
  const spans = [{ id: 't3', start: '', end: null }]
  const docs = [doc('ohne', { kind: 'mietvertrag', tenancyId: 't3', date: '2019-04-01', title: 'Mietvertrag' })]
  assert.deepEqual(planTaxDocuments(docs, spans, 'p1', 2025).files, [])
  assert.deepEqual(planTaxDocuments(docs, spans, 'p1', 2019).files.map((f) => f.zipPath), ['Verträge/2019-04-01 Mietvertrag.pdf'])
})

// Festhalte-Test vor dem Umbau auf `00 Dauerunterlagen` (#802, Plan Task 5 Schritt 1): welche Dateien je Jahr ins
// Steuer-ZIP kommen. Der Umbau ändert die Pfade, nicht die Menge; einzige gewollte Ausnahme ist die Versicherung, die
// nach Entwurf 6 dauerhaft gilt (Prüfung dazu unten).
const PINNED_STOCK = [
  doc('mv', { kind: 'mietvertrag', tenancyId: 't2', date: '2018-12-01', permanent: true }),
  doc('na', { kind: 'nachtrag', tenancyId: 't2', date: '2021-06-01', permanent: true }),
  doc('ku', { kind: 'kuendigung', tenancyId: 't2', date: '2023-09-30', permanent: true }),
  doc('sp', { kind: 'stellplatzvertrag', date: '2020-04-01', permanent: true }),
  doc('fo', { kind: 'foto', date: '2021-08-01' }),
  doc('vs', { kind: 'versicherung', date: '2020-01-15', permanent: true }),
]
const PINNED_FILES: Record<number, string[]> = {
  2019: ['mv', 'na', 'ku'],
  2020: ['mv', 'na', 'ku', 'sp', 'vs'],
  2021: ['mv', 'na', 'ku', 'fo'],
  2022: ['mv', 'na', 'ku'],
  2023: ['mv', 'na', 'ku'],
  2024: [],
}
const filesOf = (plan: { files: { file: string }[] }): string[] => plan.files.map((f) => f.file.replace(/0*-.*$/, '')).sort()

test('Steuer-ZIP: Menge der Dateien je Jahr 2019 bis 2024 (festgehalten vor dem Umbau)', () => {
  for (const [year, expected] of Object.entries(PINNED_FILES)) {
    assert.deepEqual(filesOf(planTaxDocuments(PINNED_STOCK, tenancies, 'p1', Number(year))), [...expected].sort(), year)
  }
})
