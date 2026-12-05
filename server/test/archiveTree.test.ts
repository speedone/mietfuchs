// Baum der Unterlagen (#802, Entwurf 5.1, 5.1a, 5.2, 14.6, 15): shared/archiveTree.ts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildArchiveTree, findNode, type ArchiveInput, type ArchiveNode } from '../../shared/archiveTree.ts'
import type { DocumentFolder, Property, StoredDocument, Unit, UploadInfo } from '../../shared/types.ts'

const TODAY = '2026-12-05'

function property(id: string, name: string, extra: Partial<Property> = {}): Property {
  return { id, name, kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null, ...extra }
}
function unit(id: string, propertyId: string, name: string): Unit {
  return { id, propertyId, name, areaM2: 50, participates: true }
}
function doc(id: string, extra: Partial<StoredDocument>): StoredDocument {
  return {
    id, propertyId: 'p1', unitId: null, tenancyId: null, subjectLabel: 'Objekt', kind: 'sonstiges', date: '2025-01-01', title: id,
    file: `${id}.pdf`, originalName: `${id}.pdf`, mimeType: 'application/pdf', sizeBytes: 1, sha256: 'x', text: null,
    issuedInvoiceNumber: null, lockedUntil: null, lockRule: null, retainUntil: null, retainRule: null, inTaxZip: false,
    createdAt: '2025-01-01T00:00:00.000Z', equipmentId: null, workId: null, damageId: null, folderId: null, serial: 1,
    permanent: false, validUntil: null, generatedRef: null, ...extra,
  }
}
function upload(file: string, extra: Partial<UploadInfo> = {}): UploadInfo {
  return { file, size: 1, mtime: '', originalName: file, mimeType: 'application/pdf', uploadedAt: '2025-02-01T00:00:00.000Z', sha256: 'x', propertyId: null, year: null, invoiceDate: null, kind: 'receipt', folderId: null, serial: 7, ...extra }
}
function input(extra: Partial<ArchiveInput>): ArchiveInput {
  return { properties: [], units: [], tenancies: [], equipment: [], damages: [], works: [], folders: [], documents: [], uploads: [], costItems: [], uploadLinks: {}, ...extra }
}
const labels = (nodes: ArchiveNode[]): string[] => nodes.map((n) => n.label)
const must = (nodes: ArchiveNode[], id: string): ArchiveNode => findNode(nodes, id) ?? assert.fail(`Knoten ${id} fehlt`)

test('Baum: sechs Wohnungen, laufender Mieter oben, ab drei früheren gesammelt', () => {
  const units = ['EG links', 'EG rechts', '1. OG links', '1. OG rechts', '2. OG links', '2. OG rechts'].map((n, i) => unit(`u${i}`, 'p1', n))
  const tree = buildArchiveTree(input({
    properties: [property('p1', 'Musterstr. 5')],
    units,
    tenancies: [
      { id: 't1', unitId: 'u0', tenantName: 'Schulz', start: '2021-03-01', end: null },
      { id: 't2', unitId: 'u0', tenantName: 'Meier', start: '2017-01-01', end: '2021-02-28' },
      { id: 't3', unitId: 'u0', tenantName: 'Weber', start: '2014-01-01', end: '2016-12-31' },
      { id: 't4', unitId: 'u0', tenantName: 'Kurz', start: '2010-01-01', end: '2013-12-31' },
      { id: 't5', unitId: 'u1', tenantName: 'Lang', start: '2019-01-01', end: '2022-12-31' },
    ],
  }), { today: TODAY })
  const house = must(tree, 'property:p1')
  assert.deepEqual(labels(house.children), ['Haus allgemein', '1. OG links', '1. OG rechts', '2. OG links', '2. OG rechts', 'EG links', 'EG rechts'])
  // Am Haus: Geräte und Schäden immer, Arbeiten nur mit Inhalt (14.6).
  assert.deepEqual(labels(must(tree, 'common:p1').children), ['Geräte & Prüfungen', 'Schäden'])
  const eg = must(tree, 'unit:u0')
  assert.deepEqual(labels(eg.children), ['Schulz (seit 2021)', 'Frühere Mieter (3)'])
  assert.deepEqual(labels(must(tree, 'former:u0').children), ['Meier (2017-2021)', 'Weber (2014-2016)', 'Kurz (2010-2013)'])
  // Ein früherer Mieter allein wird nicht gesammelt; leere Mietfuchs-Ordner unter der Wohnung fehlen.
  assert.deepEqual(labels(must(tree, 'unit:u1').children), ['Lang (2019-2022)'])
  assert.equal(tree.at(-1)?.kind, 'archivedProperties')
})

test('Baum: Eigentumswohnung ist eine Ebene, Unterlagen der Gemeinschaft unter „Gemeinschaftseigentum“', () => {
  const tree = buildArchiveTree(input({
    properties: [property('p1', 'ETW Lindenweg', { kind: 'etw' })],
    units: [unit('u1', 'p1', 'Wohnung 4')],
    tenancies: [{ id: 't1', unitId: 'u1', tenantName: 'Schulz', start: '2021-03-01', end: null }],
    documents: [doc('weg', { kind: 'abrechnung' }), doc('mv', { unitId: 'u1', tenancyId: 't1', kind: 'mietvertrag' }), doc('ea', { unitId: 'u1', kind: 'energieausweis' })],
  }), { today: TODAY })
  const p = must(tree, 'property:p1')
  assert.equal(findNode(tree, 'unit:u1'), null)
  assert.deepEqual(labels(p.children), ['Gemeinschaftseigentum', 'Schulz (seit 2021)'])
  assert.deepEqual(must(tree, 'common:p1').entries.map((e) => e.id), ['weg'])
  assert.deepEqual(p.entries.map((e) => e.id), ['ea'])
  assert.deepEqual(must(tree, 'tenancy:t1').entries.map((e) => e.id), ['mv'])
})

test('Baum: Beleg einer Position nur für EG links liegt unter EG links, mehrere Wohnungen unter Haus allgemein, Eingang fehlt', () => {
  const tree = buildArchiveTree(input({
    properties: [property('p1', 'Haus')],
    units: [unit('u1', 'p1', 'EG links'), unit('u2', 'p1', 'EG rechts')],
    tenancies: [{ id: 't1', unitId: 'u1', tenantName: 'Schulz', start: '2021-03-01', end: null }, { id: 't2', unitId: 'u2', tenantName: 'Lang', start: '2021-03-01', end: null }],
    uploads: [upload('eg.pdf'), upload('alle.pdf'), upload('eingang.pdf'), upload('foto.jpg', { kind: 'meterPhoto' }), upload('ordner.pdf', { folderId: 'f1' })],
    costItems: [
      { id: 'c1', propertyId: 'p1', category: 'Wasser', description: 'Wasser', amountCents: 41230, invoiceFile: 'eg.pdf', tenancyAmounts: { t1: 41230 } },
      { id: 'c2', propertyId: 'p1', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 1000, invoiceFile: 'alle.pdf', tenancyAmounts: { t1: 500, t2: 500 } },
      { id: 'c3', propertyId: 'p1', category: 'Versicherung', description: 'Police', amountCents: 2000, invoiceFile: 'ordner.pdf' },
    ],
    folders: [{ id: 'f1', parentFolderId: null, propertyId: 'p1', unitId: null, tenancyId: null, equipmentId: null, damageId: null, workId: null, name: 'Versicherungen', createdAt: '' }],
  }), { today: TODAY })
  assert.deepEqual(must(tree, 'unit:u1').entries.map((e) => [e.id, e.amountCents, e.kind]), [['eg.pdf', 41230, 'rechnung']])
  assert.deepEqual(must(tree, 'common:p1').entries.map((e) => e.id), ['alle.pdf'])
  // Ein eigener Ordner am Haus hängt unter Haus allgemein, nach den Mietfuchs-Ordnern.
  assert.deepEqual(labels(must(tree, 'common:p1').children), ['Geräte & Prüfungen', 'Schäden', 'Versicherungen'])
  assert.deepEqual(must(tree, 'folder:f1').entries.map((e) => e.id), ['ordner.pdf'])
  const all = JSON.stringify(tree)
  assert.ok(!all.includes('eingang.pdf') && !all.includes('foto.jpg'))
})

test('Baum: Beleg einer Arbeit am Gerät liegt beim Gerät, das Gerät erscheint unter der Wohnung erst mit Inhalt', () => {
  const tree = buildArchiveTree(input({
    properties: [property('p1', 'Haus')],
    units: [unit('u1', 'p1', 'EG links')],
    equipment: [{ id: 'e1', propertyId: 'p1', unitId: 'u1', label: 'Gastherme' }, { id: 'e2', propertyId: 'p1', unitId: 'u1', label: 'Herd' }],
    works: [{ id: 'w1', propertyId: 'p1', unitId: 'u1', equipmentId: 'e1', damageId: null, kind: 'maintenance', doneOn: '2025-05-02', costItemIds: ['c1'] }],
    uploads: [upload('wartung.pdf')],
    costItems: [{ id: 'c1', propertyId: 'p1', category: 'Wartung', description: 'Wartung', amountCents: 15000, invoiceFile: 'wartung.pdf', directUnitId: 'u1' }],
  }), { today: TODAY })
  assert.deepEqual(labels(must(tree, 'unit:u1').children), ['Geräte & Prüfungen'])
  assert.deepEqual(labels(must(tree, 'devices:u1').children), ['Gastherme'])
  assert.deepEqual(must(tree, 'device:e1').entries.map((e) => e.id), ['wartung.pdf'])
})

test('Baum: archiviertes Objekt unter „Archivierte Objekte“, eigener Ordner ganz oben darüber', () => {
  const folder: DocumentFolder = { id: 'f1', parentFolderId: null, propertyId: null, unitId: null, tenancyId: null, equipmentId: null, damageId: null, workId: null, name: 'Finanzierung Sparkasse', createdAt: '' }
  const tree = buildArchiveTree(input({
    properties: [property('p1', 'Musterstr. 5'), property('p2', 'Altbau', { archivedOn: '2026-06-30', archiveReason: 'verkauft' })],
    folders: [folder, { ...folder, id: 'f2', parentFolderId: 'f1', name: 'Tilgung' }],
    documents: [doc('dv', { propertyId: null, folderId: 'f2', kind: 'darlehen' })],
  }), { today: TODAY })
  assert.deepEqual(tree.map((n) => n.id), ['property:p1', 'folder:f1', 'archived'])
  const archived = must(tree, 'archived')
  assert.deepEqual(archived.children.map((n) => [n.id, n.archived]), [['property:p2', true]])
  assert.deepEqual(must(tree, 'folder:f2').entries.map((e) => e.id), ['dv'])
  assert.equal(must(tree, 'folder:f1').custom, true)
})

// Durchsicht Steuer T5: Ein künftiges Mietverhältnis (Nachmieter steht schon fest) steht hinter dem laufenden.
test('Baum: der laufende Mieter steht vor dem künftigen', () => {
  const tree = buildArchiveTree(input({
    properties: [property('p1', 'Musterstr. 5')],
    units: [unit('u0', 'p1', 'EG links')],
    tenancies: [
      { id: 't1', unitId: 'u0', tenantName: 'Schulz', start: '2021-03-01', end: '2026-12-31' },
      { id: 't2', unitId: 'u0', tenantName: 'Neu', start: '2027-01-01', end: null },
    ],
  }), { today: TODAY })
  assert.deepEqual(labels(must(tree, 'unit:u0').children), ['Schulz (seit 2021)', 'Neu (seit 2027)'])
})
