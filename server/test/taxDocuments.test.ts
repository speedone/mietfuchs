// Dokumente im Steuer-ZIP (#802, Entwurf 11.5): welche Dokumente in welchen Ordner kommen und was `Dokumente.csv` sagt.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { StoredDocument } from '../../shared/types.ts'
import { defaultPermanent } from '../../shared/documents.ts'
import { planTaxDocuments, takesUnassignedDocuments } from '../src/taxDocuments.ts'

// Wie gespeichert: „gilt dauerhaft“ nach der Art, wenn der Test nichts anderes sagt (Datenschritt 0124, insertDocument).
const doc = (id: string, patch: Partial<StoredDocument>): StoredDocument => ({
  id, propertyId: 'p1', unitId: null, tenancyId: null, equipmentId: null, workId: null, damageId: null, subjectLabel: 'Objekt Haus', kind: 'sonstiges', date: '2025-05-01', title: id,
  file: `${id.padEnd(16, '0')}-${id}.pdf`, originalName: `${id}.pdf`, mimeType: 'application/pdf', sizeBytes: 10, sha256: 'x', text: null,
  issuedInvoiceNumber: null, lockedUntil: null, lockRule: null, retainUntil: null, retainRule: null, inTaxZip: true, createdAt: '2025-05-01T00:00:00Z',
  folderId: null, serial: null, validUntil: null, generatedRef: null,
  permanent: defaultPermanent(patch.kind ?? 'sonstiges'),
  ...patch,
})
const tenancies = [{ id: 't1', unitId: 'u1', tenantName: 'Erika Mustermann', start: '2021-03-01', end: null }, { id: 't2', unitId: 'u1', tenantName: 'Max Alt', start: '2019-01-01', end: '2023-12-31' }]
const ctx = { tenancies, units: [{ id: 'u1', name: '1. OG' }], unassigned: true }

test('Steuer-ZIP: Dauerunterlagen, die im Jahr gelten, übrige Dokumente nur aus dem Jahr, nach Art gegliedert', () => {
  const docs = [
    doc('vertrag', { kind: 'mietvertrag', unitId: 'u1', tenancyId: 't1', date: '2021-02-15', title: 'Mietvertrag', subjectLabel: 'Mietverhältnis Wohnung 1. OG, ab 01.03.2021', serial: 7 }),
    doc('alt', { kind: 'mietvertrag', unitId: 'u1', tenancyId: 't2', date: '2019-01-01' }), // Mietverhältnis 2023 beendet
    doc('nachtrag', { kind: 'nachtrag', tenancyId: 't1', date: '2024-01-01', inTaxZip: false }), // abgewählt
    doc('versicherung', { kind: 'versicherung', date: '2025-01-10', title: 'Gebäudeversicherung' }),
    doc('bescheid', { kind: 'bescheid', date: '2025-02-01', title: 'Grundsteuer 2025', serial: 12 }),
    doc('vorjahr', { kind: 'schreiben', date: '2024-01-10' }),
    doc('foto', { kind: 'foto', date: '2025-07-01', inTaxZip: false }),
    doc('anderes', { kind: 'versicherung', date: '2025-01-10', propertyId: 'p2' }),
    doc('notiz', { kind: 'notiz', file: null, originalName: null, text: 'x', date: '2025-03-01', title: '=SUMME(A1)' }),
  ]
  const plan = planTaxDocuments(docs, ctx, 'p1', 2025)
  assert.deepEqual(plan.files, [
    { zipPath: '00 Dauerunterlagen/2021-02-15 Mietvertrag - 1. OG Mustermann [0007].pdf', file: 'vertrag000000000-vertrag.pdf', source: 'document' },
    { zipPath: '00 Dauerunterlagen/2025-01-10 Versicherung - Haus - Gebäudeversicherung.pdf', file: 'versicherung0000-versicherung.pdf', source: 'document' },
    { zipPath: 'Bescheide/2025-02-01 Bescheid - Haus - Grundsteuer 2025 [0012].pdf', file: 'bescheid00000000-bescheid.pdf', source: 'document' },
  ])
  assert.equal(plan.csv,
    '\uFEFFNummer;Art;Datum;Titel;Bezug;Dauerunterlage;Dateiname\r\n' +
    '0007;Mietvertrag;15.02.2021;Mietvertrag;Mietverhältnis Wohnung 1. OG, ab 01.03.2021;ja;00 Dauerunterlagen/2021-02-15 Mietvertrag - 1. OG Mustermann [0007].pdf\r\n' +
    ';Versicherung;10.01.2025;Gebäudeversicherung;Objekt Haus;ja;00 Dauerunterlagen/2025-01-10 Versicherung - Haus - Gebäudeversicherung.pdf\r\n' +
    '0012;Bescheid;01.02.2025;Grundsteuer 2025;Objekt Haus;nein;Bescheide/2025-02-01 Bescheid - Haus - Grundsteuer 2025 [0012].pdf\r\n' +
    ";Notiz;01.03.2025;'=SUMME(A1);Objekt Haus;nein;\r\n")
  // Mieternamen stehen im Namen der Datei, nie im Bezug in Worten.
  assert.ok(!docs.some((d) => d.subjectLabel.includes('Mustermann')))
})

test('Steuer-ZIP: gleiche Namen bekommen eine Nummer, Zeichen, die kein Dateiname trägt, fallen weg', () => {
  const docs = [
    doc('a', { kind: 'schreiben', date: '2025-01-10', title: 'Police: Haus/Wohnung' }),
    doc('b', { kind: 'schreiben', date: '2025-01-10', title: 'Police: Haus/Wohnung' }),
  ]
  assert.deepEqual(planTaxDocuments(docs, ctx, 'p1', 2025).files.map((f) => f.zipPath), [
    'Weitere Dokumente/2025-01-10 Schreiben - Haus - Police Haus Wohnung.pdf',
    'Weitere Dokumente/2025-01-10 Schreiben - Haus - Police Haus Wohnung (2).pdf',
  ])
})

test('Steuer-ZIP: ohne Dokumente keine Liste', () => {
  assert.deepEqual(planTaxDocuments([], ctx, 'p1', 2025), { files: [], csv: null })
})

// Durchsicht K5: Ein Mietverhältnis ohne lesbaren Beginn (gespeichert vor der Prüfung des Tags) läuft nicht in jedem
// Jahr; sein Vertrag zählt dann wie einer ohne Mietverhältnis nach seinem Datum.
test('Steuer-ZIP: Ein Vertrag zu einem Mietverhältnis ohne lesbaren Beginn zählt nach seinem Datum', () => {
  const spans = { tenancies: [{ id: 't3', unitId: 'u1', tenantName: 'X', start: '', end: null }], units: [], unassigned: true }
  const docs = [doc('ohne', { kind: 'mietvertrag', tenancyId: 't3', date: '2019-04-01', title: 'Mietvertrag' })]
  assert.deepEqual(planTaxDocuments(docs, spans, 'p1', 2025).files, [])
  assert.equal(planTaxDocuments(docs, spans, 'p1', 2019).files.length, 1)
})

// Ein Dokument in einem eigenen Ordner ganz oben (ohne Objekt) mit Haken gehört in das Steuer-ZIP jedes Objekts.
test('Steuer-ZIP: Darlehensvertrag ohne Objekt in jedem Objekt unter „Ohne Objekt“', () => {
  const docs = [doc('dv', { kind: 'darlehen', propertyId: null, subjectLabel: 'Ohne Objekt', date: '2019-05-01', title: 'Sparkasse', folderId: 'f1' })]
  for (const p of ['p1', 'p2']) {
    assert.deepEqual(planTaxDocuments(docs, ctx, p, 2025).files.map((f) => f.zipPath), ['00 Dauerunterlagen/Ohne Objekt/2019-05-01 Darlehensvertrag - Ohne Objekt - Sparkasse.pdf'])
  }
})

// Durchsicht Steuer T1: In Dokumente.csv sagt der Bezug, dass es für alle Objekte gilt. Und ein Objekt eines anderen
// Vermieters (Erbengemeinschaft am Objekt) bekommt die Dokumente ohne Objekt nicht: Die gehören dem Vermieter aus den
// Einstellungen, ihr privates Darlehen nicht in den ZIP für den Steuerberater der Gemeinschaft.
test('Steuer-ZIP: Dokumente ohne Objekt nur bei Objekten desselben Vermieters, Bezug „Ohne Objekt (gilt für alle Objekte)“', () => {
  const docs = [doc('dv', { kind: 'darlehen', propertyId: null, subjectLabel: 'Ohne Objekt', date: '2019-05-01', title: 'Sparkasse', folderId: 'f1' })]
  const csv = planTaxDocuments(docs, ctx, 'p1', 2025).csv ?? assert.fail('keine Liste')
  assert.match(csv, /;Ohne Objekt \(gilt für alle Objekte\);/)
  assert.deepEqual(planTaxDocuments(docs, { ...ctx, unassigned: false }, 'p2', 2025), { files: [], csv: null })
  const settings = { landlordName: 'Anna Beispiel' }
  assert.equal(takesUnassignedDocuments({ landlordName: null }, settings), true)
  assert.equal(takesUnassignedDocuments({ landlordName: ' Anna Beispiel ' }, settings), true)
  assert.equal(takesUnassignedDocuments({ landlordName: 'Erbengemeinschaft Beispiel' }, settings), false)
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
// Gewollte Änderung (Durchsicht Steuer T3): Nachtrag und Kündigung kommen erst ab dem Jahr ihres Datums, nicht mehr in
// jedes Jahr des Mietverhältnisses (vorher 2019 bis 2023 je ['mv', 'na', 'ku']); der Mietvertrag bleibt in jedem Jahr.
const PINNED_FILES: Record<number, string[]> = {
  2019: ['mv'],
  2020: ['mv', 'sp', 'vs'],
  2021: ['mv', 'na', 'fo'],
  2022: ['mv', 'na'],
  2023: ['mv', 'na', 'ku'],
  2024: [],
}
const filesOf = (plan: { files: { file: string }[] }): string[] => plan.files.map((f) => f.file.replace(/0*-.*$/, '')).sort()

// Nach dem Umbau dieselbe Menge; die Versicherung gilt dauerhaft (Entwurf 6) und kommt ab ihrem Jahr in jedes weitere.
test('Steuer-ZIP: Menge der Dateien je Jahr 2019 bis 2024 wie vor dem Umbau, nur die Versicherung gilt dauerhaft und Nachtrag wie Kündigung erst ab ihrem Datum', () => {
  for (const [year, expected] of Object.entries(PINNED_FILES)) {
    const want = Number(year) > 2020 ? [...expected, 'vs'] : expected
    assert.deepEqual(filesOf(planTaxDocuments(PINNED_STOCK, ctx, 'p1', Number(year))), [...want].sort(), year)
  }
})

test('Steuer-ZIP: der Jahresauszug eines Darlehens (#1148) liegt bei „Weitere Dokumente“ und steht in der Liste, auch ohne ein Dokument', () => {
  const one = { file: '1_a.pdf', title: 'Jahresauszug 2025 Kauf 2019', date: '2025-12-31', serial: 7, originalName: 'scan.pdf' }
  const plan = planTaxDocuments([], ctx, 'p1', 2025, [one, { ...one, file: '2_b.pdf' }])
  assert.deepEqual(plan.files.map((f) => [f.file, f.source]), [['1_a.pdf', 'upload'], ['2_b.pdf', 'upload']])
  assert.ok(plan.files.every((f) => /^Weitere Dokumente\/.*Jahresauszug 2025 Kauf 2019.*\.pdf$/.test(f.zipPath)), JSON.stringify(plan.files))
  assert.notEqual(plan.files[0]?.zipPath, plan.files[1]?.zipPath)
  assert.match(plan.csv ?? '', /31\.12\.2025;Jahresauszug 2025 Kauf 2019;Darlehen;nein/)
})
