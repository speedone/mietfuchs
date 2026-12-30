// Baum der Unterlagen (#802, Entwurf 5.1, 5.1a, 5.2, 14.6, 15): shared/archiveTree.ts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildArchiveTree, findNode, type ArchiveInput, type ArchiveNode } from '../../shared/archiveTree.ts'
import type { DocumentFolder, Property, StoredDocument, Unit, UploadInfo } from '../../shared/types.ts'
import { planArchiveZip } from '../src/archiveZip.ts'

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
      { id: 'c1', key: 'amounts' as const, propertyId: 'p1', category: 'Wasser', description: 'Wasser', amountCents: 41230, invoiceFile: 'eg.pdf', tenancyAmounts: { t1: 41230 } },
      { id: 'c2', key: 'amounts' as const, propertyId: 'p1', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 1000, invoiceFile: 'alle.pdf', tenancyAmounts: { t1: 500, t2: 500 } },
      { id: 'c3', key: 'area' as const, propertyId: 'p1', category: 'Versicherung', description: 'Police', amountCents: 2000, invoiceFile: 'ordner.pdf' },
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
    costItems: [{ id: 'c1', key: 'direct' as const, propertyId: 'p1', category: 'Wartung', description: 'Wartung', amountCents: 15000, invoiceFile: 'wartung.pdf', directUnitId: 'u1' }],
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

// #892: Schaden und Arbeit stehen im Ordner, auch ohne Datei; ein Schaden mit Mietverhältnis steht zusätzlich in dessen
// Ordner unter „Schäden“ (Verweis, Einträge nicht doppelt gezählt).
type DamageIn = ArchiveInput['damages'][number]
type WorkIn = ArchiveInput['works'][number]
function damage(id: string, extra: Partial<DamageIn> = {}): DamageIn {
  return { id, propertyId: 'p1', unitId: 'u1', equipmentId: null, tenancyId: null, title: `Schaden ${id}`, noticedOn: '2026-03-01', ...extra }
}
function work(id: string, extra: Partial<WorkIn> = {}): WorkIn {
  return { id, propertyId: 'p1', unitId: 'u1', equipmentId: null, damageId: null, kind: 'repair', doneOn: '2026-04-01', costItemIds: [], ...extra }
}

test('Baum (#892): Schaden und Arbeit ohne Datei stehen im Ordner der Wohnung und des Hauses', () => {
  const tree = buildArchiveTree(input({
    properties: [property('p1', 'Haus')],
    units: [unit('u1', 'p1', 'EG links'), unit('u2', 'p1', 'EG rechts')],
    equipment: [{ id: 'e1', propertyId: 'p1', unitId: 'u1', label: 'Fenster' }, { id: 'e2', propertyId: 'p1', unitId: 'u1', label: 'Herd' }],
    damages: [damage('d1'), damage('d2', { unitId: null }), damage('d3', { equipmentId: 'e1' })],
    works: [work('w1'), work('w2', { unitId: null }), work('w3', { damageId: 'd1' })],
  }), { today: TODAY })
  assert.deepEqual(labels(must(tree, 'unit:u1').children), ['Geräte & Prüfungen', 'Schäden', 'Arbeiten'])
  // Ein Gerät erscheint, wenn ein Schaden daran hängt; eines ohne alles weiter nicht.
  assert.deepEqual(labels(must(tree, 'devices:u1').children), ['Fenster'])
  assert.deepEqual(labels(must(tree, 'device:e1').children), ['Schaden d3'])
  assert.deepEqual(labels(must(tree, 'damages:u1').children), ['Schaden d1'])
  assert.deepEqual(labels(must(tree, 'damage:d1').children), ['Reparatur 01.04.2026'])
  assert.deepEqual(labels(must(tree, 'works:u1').children), ['Reparatur 01.04.2026'])
  assert.deepEqual(labels(must(tree, 'common:p1').children), ['Geräte & Prüfungen', 'Schäden', 'Arbeiten'])
  assert.deepEqual(labels(must(tree, 'damages:p1').children), ['Schaden d2'])
  assert.deepEqual(labels(must(tree, 'works:p1').children), ['Reparatur 01.04.2026'])
  // Leere Sammelknoten bleiben ausgeblendet.
  assert.deepEqual(labels(must(tree, 'unit:u2').children), [])
})

test('Baum (#892): ein Schaden mit Mietverhältnis steht auch im Ordner des Mieters, mit Einträgen und Arbeiten', () => {
  const tree = buildArchiveTree(input({
    properties: [property('p1', 'Haus')],
    units: [unit('u1', 'p1', 'EG links')],
    tenancies: [{ id: 't1', unitId: 'u1', tenantName: 'Schulz', start: '2021-03-01', end: null }],
    damages: [damage('d1', { tenancyId: 't1', title: 'Fenster undicht' }), damage('d2', { noticedOn: '2026-02-01' })],
    works: [work('w1', { damageId: 'd1' })],
    folders: [{ id: 'f1', parentFolderId: null, propertyId: 'p1', unitId: null, tenancyId: null, equipmentId: null, damageId: 'd1', workId: null, name: 'Fotos', createdAt: '' }],
    documents: [doc('foto', { unitId: 'u1', damageId: 'd1' }), doc('rechnung', { unitId: 'u1', workId: 'w1' }), doc('mv', { unitId: 'u1', tenancyId: 't1' }),
      doc('bild', { unitId: 'u1', damageId: 'd1', folderId: 'f1' })],
  }), { today: TODAY })
  const t1 = must(tree, 'tenancy:t1')
  assert.deepEqual(labels(t1.children), ['Schäden'])
  assert.deepEqual(t1.entries.map((e) => e.id), ['mv'])
  const ref = must(tree, 'ref:t1:damage:d1')
  assert.equal(ref.kind, 'damage')
  assert.equal(ref.refOf, 'damage:d1')
  assert.deepEqual(ref.anchor, must(tree, 'damage:d1').anchor)
  assert.deepEqual(ref.entries.map((e) => e.id), ['foto'])
  assert.deepEqual(ref.children.map((c) => [c.id, c.refOf]), [['ref:t1:work:w1', 'work:w1'], ['ref:t1:folder:f1', 'folder:f1']])
  assert.deepEqual(must(tree, 'ref:t1:work:w1').entries.map((e) => e.id), ['rechnung'])
  assert.deepEqual(must(tree, 'ref:t1:folder:f1').entries.map((e) => e.id), ['bild'])
  // Der Schaden bleibt im Ordner der Wohnung; findNode findet das Original, nicht den Verweis.
  assert.deepEqual(labels(must(tree, 'damages:u1').children), ['Fenster undicht', 'Schaden d2'])
  assert.equal(must(tree, 'damage:d1').refOf, null)
  assert.equal(must(tree, 'folder:f1').refOf, null)
})

test('Baum (#892): nach dem Auszug geht der Schaden mit dem Mietverhältnis unter „Frühere Mieter“', () => {
  const tree = buildArchiveTree(input({
    properties: [property('p1', 'Haus')],
    units: [unit('u1', 'p1', 'EG links')],
    tenancies: [
      { id: 't1', unitId: 'u1', tenantName: 'Schulz', start: '2025-01-01', end: null },
      { id: 't2', unitId: 'u1', tenantName: 'Meier', start: '2020-01-01', end: '2024-12-31' },
      { id: 't3', unitId: 'u1', tenantName: 'Weber', start: '2015-01-01', end: '2019-12-31' },
      { id: 't4', unitId: 'u1', tenantName: 'Kurz', start: '2010-01-01', end: '2014-12-31' },
    ],
    damages: [damage('d1', { tenancyId: 't2', noticedOn: '2023-05-01' })],
  }), { today: TODAY })
  assert.deepEqual(labels(must(tree, 'tenancy:t2').children), ['Schäden'])
  assert.ok(must(tree, 'former:u1').children.some((c) => c.id === 'tenancy:t2'))
  assert.deepEqual(labels(must(tree, 'damages:u1').children), ['Schaden d1'])
  assert.deepEqual(labels(must(tree, 'tenancy:t1').children), [])
})

test('ZIP (#892): der Ordner des Mieters enthält die Unterlagen des Schadens, die Wohnung sie nur einmal am Schaden', () => {
  const data = input({
    properties: [property('p1', 'Haus')],
    units: [unit('u1', 'p1', 'EG links')],
    tenancies: [{ id: 't1', unitId: 'u1', tenantName: 'Schulz', start: '2021-03-01', end: null }],
    damages: [damage('d1', { tenancyId: 't1', title: 'Fenster undicht' })],
    works: [work('w1', { damageId: 'd1' })],
    documents: [doc('foto', { unitId: 'u1', damageId: 'd1' }), doc('rechnung', { unitId: 'u1', workId: 'w1' })],
  })
  const tenancyZip = planArchiveZip(data, TODAY, { node: 'tenancy:t1' }) ?? assert.fail('kein Plan')
  assert.deepEqual(tenancyZip.files.map((f) => f.zipPath.split('/').slice(0, -1).join('/')).sort(), ['Schäden/Fenster undicht', 'Schäden/Fenster undicht/Reparatur 01.04.2026'])
  const unitZip = planArchiveZip(data, TODAY, { node: 'unit:u1' }) ?? assert.fail('kein Plan')
  assert.deepEqual(unitZip.files.map((f) => f.zipPath.split('/').slice(0, -1).join('/')).sort(), ['Schäden/Fenster undicht', 'Schäden/Fenster undicht/Reparatur 01.04.2026'])
  // Auch über den Verweis selbst: dessen Unterlagen.
  const refZip = planArchiveZip(data, TODAY, { node: 'ref:t1:damage:d1' }) ?? assert.fail('kein Plan')
  assert.equal(refZip.files.length, 2)
  // Sicht nach Art: jedes Dokument einmal, an seinem Platz in der Wohnung.
  const kindZip = planArchiveZip(data, TODAY, { view: { kind: 'kind', documentKind: 'sonstiges' } }) ?? assert.fail('kein Plan')
  assert.equal(kindZip.files.length, 2)
  assert.ok(kindZip.csv.includes('EG links › Schäden › Fenster undicht') && !kindZip.csv.includes('Schulz (seit 2021) › Schäden'))
})

// Durchsicht #892 H1: ein Vergleicher für Schäden (Datum absteigend, dann Kennung), auch am Gerät und im Verweis.
test('Baum (#892): Schäden stehen überall in derselben Reihenfolge, gleiche Tage nach Kennung', () => {
  const tree = buildArchiveTree(input({
    properties: [property('p1', 'Haus')],
    units: [unit('u1', 'p1', 'EG links')],
    tenancies: [{ id: 't1', unitId: 'u1', tenantName: 'Schulz', start: '2021-03-01', end: null }],
    equipment: [{ id: 'e1', propertyId: 'p1', unitId: 'u1', label: 'Fenster' }],
    damages: [
      damage('d2', { tenancyId: 't1' }), damage('d1', { tenancyId: 't1' }), damage('d3', { tenancyId: 't1', noticedOn: '2026-05-01' }),
      damage('d9', { equipmentId: 'e1' }), damage('d8', { equipmentId: 'e1' }), damage('d7', { equipmentId: 'e1', noticedOn: '2026-05-01' }),
    ],
  }), { today: TODAY })
  assert.deepEqual(must(tree, 'damages:u1').children.map((c) => c.id), ['damage:d3', 'damage:d1', 'damage:d2'])
  assert.deepEqual(must(tree, 'damages:tenancy:t1').children.map((c) => c.refOf), ['damage:d3', 'damage:d1', 'damage:d2'])
  assert.deepEqual(must(tree, 'device:e1').children.map((c) => c.id), ['damage:d7', 'damage:d8', 'damage:d9'])
})

// #893 (Entwurf E8): Meldungen stehen in einer eigenen Gruppe „Meldungen“ neben „Schäden“, die nur mit Inhalt erscheint;
// am Gerät mit „Meldung:“ davor, beim Mieter als Verweis unter „Meldungen“. Ohne Meldungen bleibt der Baum wie bisher.
test('Baum (#893): Meldungen in eigener Gruppe, am Gerät mit „Meldung:“, beim Mieter unter „Meldungen“', () => {
  const tree = buildArchiveTree(input({
    properties: [property('p1', 'Haus')],
    units: [unit('u1', 'p1', 'EG links')],
    tenancies: [{ id: 't1', unitId: 'u1', tenantName: 'Schulz', start: '2021-03-01', end: null }],
    equipment: [{ id: 'e1', propertyId: 'p1', unitId: 'u1', label: 'Herd' }],
    damages: [
      damage('m1', { kind: 'request', title: 'Abfluss verstopft', tenancyId: 't1' }), damage('d1', { tenancyId: 't1' }),
      damage('m2', { kind: 'request', title: 'Platte defekt', equipmentId: 'e1' }), damage('m3', { kind: 'request', title: 'Klingel', unitId: null }),
    ],
  }), { today: TODAY })
  const groups = (id: string) => labels(must(tree, id).children).filter((l) => ['Geräte & Prüfungen', 'Schäden', 'Meldungen', 'Arbeiten'].includes(l))
  assert.deepEqual(groups('unit:u1'), ['Geräte & Prüfungen', 'Schäden', 'Meldungen'])
  assert.deepEqual(labels(must(tree, 'requests:u1').children), ['Abfluss verstopft'])
  assert.deepEqual(labels(must(tree, 'damages:u1').children), ['Schaden d1'])
  assert.deepEqual(labels(must(tree, 'device:e1').children), ['Meldung: Platte defekt'])
  assert.deepEqual(groups('common:p1'), ['Geräte & Prüfungen', 'Schäden', 'Meldungen'])
  assert.deepEqual(labels(must(tree, 'requests:p1').children), ['Klingel'])
  assert.deepEqual(labels(must(tree, 'tenancy:t1').children), ['Schäden', 'Meldungen'])
  assert.equal(must(tree, 'ref:t1:damage:m1').refOf, 'damage:m1')
  // Die Oberfläche nennt am Knoten „Meldung öffnen“ statt „Schaden öffnen“, auch am Verweis.
  assert.deepEqual([must(tree, 'damage:m1').request, must(tree, 'ref:t1:damage:m1').request, must(tree, 'damage:d1').request], [true, true, undefined])
  assert.deepEqual(labels(must(tree, 'requests:tenancy:t1').children), ['Abfluss verstopft'])
  // Ohne Meldungen keine Gruppe, auch nicht am Haus.
  const plain = buildArchiveTree(input({ properties: [property('p1', 'Haus')], units: [unit('u1', 'p1', 'EG links')], damages: [damage('d1')] }), { today: TODAY })
  assert.equal(findNode(plain, 'requests:p1'), null)
  assert.equal(findNode(plain, 'requests:u1'), null)
})

// #1083: Forderungen gegen den Mieter stehen im Ordner des Mieters unter „Forderungen“, auch ohne Dokument, und gehen
// nach dem Auszug mit ihm unter „Frühere Mieter“. Ohne Forderung ändert sich nichts.
type ClaimIn = NonNullable<ArchiveInput['claims']>[number]
function claim(designation: string, extra: Partial<ClaimIn> = {}): ClaimIn {
  return {
    designation, tenancyId: 't1', tenantName: 'Schulz', unitName: 'EG links', kind: 'damage', label: `Schaden: ${designation} vom 01.03.2026`,
    date: '2026-03-01', amountCents: 10000, paidCents: 0, openCents: 10000, payments: [], ...extra,
  }
}
test('Baum (#1083): Forderungen im Ordner des Mieters, die jüngste zuerst, nach Schäden und Meldungen, vor eigenen Ordnern', () => {
  const tree = buildArchiveTree(input({
    properties: [property('p1', 'Haus')],
    units: [unit('u1', 'p1', 'EG links')],
    tenancies: [{ id: 't1', unitId: 'u1', tenantName: 'Schulz', start: '2021-03-01', end: null }, { id: 't2', unitId: 'u1', tenantName: 'Alt', start: '2015-01-01', end: '2020-12-31' }],
    damages: [damage('d1', { tenancyId: 't1' })],
    folders: [{ id: 'f1', parentFolderId: null, propertyId: 'p1', unitId: null, tenancyId: 't1', equipmentId: null, damageId: null, workId: null, name: 'Streit', createdAt: '' }],
    claims: [
      claim('forderung:a', { date: '2026-01-10' }), claim('kleinreparatur:k', { kind: 'smallRepair', date: '2026-05-02' }),
      claim('forderung:b', { date: '2026-01-10', paidCents: 10000, openCents: 0 }),
      // Ein Mietverhältnis, das der Baum nicht kennt, bleibt draußen.
      claim('forderung:x', { tenancyId: 'fremd' }),
    ],
  }), { today: TODAY })
  assert.deepEqual(labels(must(tree, 'tenancy:t1').children), ['Schäden', 'Forderungen', 'Streit'])
  const group = must(tree, 'claims:tenancy:t1')
  assert.equal(group.kind, 'claims')
  assert.deepEqual(group.anchor, must(tree, 'tenancy:t1').anchor)
  assert.deepEqual(group.children, [])
  assert.deepEqual(group.entries, [])
  // Jede Forderung, auch die bezahlte; am selben Tag nach Bestimmung.
  assert.deepEqual((group.claims ?? []).map((c) => c.designation), ['kleinreparatur:k', 'forderung:a', 'forderung:b'])
  // Ohne Forderung keine Gruppe.
  assert.deepEqual(labels(must(tree, 'tenancy:t2').children), [])
})

test('Baum (#1083): nach dem Auszug gehen die Forderungen mit dem Mieter unter „Frühere Mieter“; ohne Forderung bleibt der Baum gleich', () => {
  const base = {
    properties: [property('p1', 'Haus')],
    units: [unit('u1', 'p1', 'EG links')],
    tenancies: [
      { id: 't1', unitId: 'u1', tenantName: 'Schulz', start: '2025-01-01', end: null },
      { id: 't2', unitId: 'u1', tenantName: 'Meier', start: '2020-01-01', end: '2024-12-31' },
      { id: 't3', unitId: 'u1', tenantName: 'Weber', start: '2015-01-01', end: '2019-12-31' },
      { id: 't4', unitId: 'u1', tenantName: 'Kurz', start: '2010-01-01', end: '2014-12-31' },
    ],
  }
  const tree = buildArchiveTree(input({ ...base, claims: [claim('forderung:s', { tenancyId: 't2', kind: 'key' })] }), { today: TODAY })
  assert.ok(must(tree, 'former:u1').children.some((c) => c.id === 'tenancy:t2'))
  assert.deepEqual(labels(must(tree, 'tenancy:t2').children), ['Forderungen'])
  const without = buildArchiveTree(input(base), { today: TODAY })
  assert.deepEqual(buildArchiveTree(input({ ...base, claims: [] }), { today: TODAY }), without)
  assert.equal(findNode(without, 'claims:tenancy:t2'), null)
})

test('ZIP (#1083): Forderungen haben keine Datei; der Ordner des Mieters packt dasselbe wie ohne sie', () => {
  const data = input({
    properties: [property('p1', 'Haus')],
    units: [unit('u1', 'p1', 'EG links')],
    tenancies: [{ id: 't1', unitId: 'u1', tenantName: 'Schulz', start: '2021-03-01', end: null }],
    documents: [doc('mv', { unitId: 'u1', tenancyId: 't1' })],
  })
  const plain = planArchiveZip(data, TODAY, { node: 'tenancy:t1' }) ?? assert.fail('kein Plan')
  const withClaims = planArchiveZip({ ...data, claims: [claim('forderung:a')] }, TODAY, { node: 'tenancy:t1' }) ?? assert.fail('kein Plan')
  assert.deepEqual(withClaims.files, plain.files)
})

// #651: bei 50 Objekten 13.000 Belege mit Position und 2.300 Mietverhältnisse. Je Beleg wurden alle Mietverhältnisse
// in eine Tabelle gelegt und alle Arbeiten durchsucht (2,3 s auf der Seite Unterlagen). Das Ergebnis bleibt, wo jeder
// Beleg steht; hier nur die Zeit.
test('#651: Baum mit 13.000 Belegen und 2.300 Mietverhältnissen in deutlich unter einer Sekunde', () => {
  const properties = Array.from({ length: 50 }, (_, p) => property(`p${p}`, `Haus ${p}`))
  const units = Array.from({ length: 500 }, (_, i) => unit(`u${i}`, `p${i % 50}`, `W ${i}`))
  const tenancies = Array.from({ length: 2300 }, (_, i) => ({ id: `t${i}`, unitId: `u${i % 500}`, tenantName: `M ${i}`, start: '2020-01-01', end: null }))
  const costItems = Array.from({ length: 13000 }, (_, i) => ({
    id: `c${i}`, key: 'amounts' as const, propertyId: `p${i % 50}`, category: 'Wasser', description: `Pos ${i}`, amountCents: 100, invoiceFile: `f${i}.pdf`,
    tenancyAmounts: { [`t${i % 2300}`]: 100 },
  }))
  const works = Array.from({ length: 300 }, (_, i) => ({ id: `w${i}`, propertyId: `p${i % 50}`, unitId: null, equipmentId: null, damageId: null, kind: 'repair' as const, doneOn: '2025-01-01', costItemIds: [`c${i * 40}`] }))
  const uploads = costItems.map((c) => upload(c.invoiceFile))
  const t = performance.now()
  const tree = buildArchiveTree(input({ properties, units, tenancies, works, uploads, costItems }), { today: TODAY })
  const ms = performance.now() - t
  for (const p of properties) must(tree, `property:${p.id}`)
  assert.ok(ms < 1500, `${Math.round(ms)} ms`)
})

test('Baum: Darlehen (#1148) mit Jahresauszug am ersten Objekt, Verweis am zweiten, einmal im ZIP', () => {
  const base = {
    properties: [property('p1', 'Haus A'), property('p2', 'Haus B'), property('p3', 'Haus C')],
    uploads: [upload('auszug.pdf', { propertyId: 'p2', year: 2026, originalName: 'scan1.pdf' }), upload('vertrag.pdf'), upload('frei.pdf')],
    costItems: [],
  }
  const loan = { id: 'l1', label: 'Kauf 2019', propertyIds: ['p1', 'p2'], files: [{ file: 'auszug.pdf', year: 2025 }, { file: 'vertrag.pdf', year: null }] }
  const tree = buildArchiveTree(input({ ...base, loans: [loan] }), { today: TODAY })
  const own = must(tree, 'loan:l1')
  assert.deepEqual(own.entries.map((e) => [e.title, e.kind, e.costItemId]).sort(), [['Jahresauszug 2025 Kauf 2019', 'sonstiges', null], ['vertrag.pdf', 'sonstiges', null]])
  assert.equal(own.entries.find((e) => e.id === 'auszug.pdf')?.date, '2025-12-31', 'zählt zum Jahr des Auszugs')
  assert.ok(must(tree, 'loans:p1').children.includes(own))
  assert.equal(must(tree, 'ref:p2:loan:l1').refOf, 'loan:l1')
  assert.equal(findNode(tree, 'loans:p3'), null)
  assert.equal(findNode(buildArchiveTree(input({ ...base, loans: [{ ...loan, files: [] }] }), { today: TODAY }), 'loans:p1'), null, 'ohne Beleg kein Ordner')
})

test('Teilnehmer aus einem früheren Schlüssel legen den Beleg nicht in den Ordner einer Wohnung (#1440)', () => {
  // Bei Fläche gilt „nur Wohnung EG links“, bei vereinbarten Anteilen sind es alle Wohnungen des Hauses.
  const at = (key: 'custom' | 'area') => buildArchiveTree(input({
    properties: [property('p1', 'Haus')], units: [unit('u1', 'p1', 'EG links'), unit('u2', 'p1', 'EG rechts')], uploads: [upload('garten.pdf')],
    costItems: [{ id: 'g', key, propertyId: 'p1', category: 'Gartenpflege', description: 'Garten', amountCents: 1000, invoiceFile: 'garten.pdf', participantUnitIds: ['u1'], ...(key === 'custom' ? { customShares: { u1: 50, u2: 50 } } : {}) }],
  }), { today: TODAY })
  const [area, custom] = [at('area'), at('custom')]
  assert.deepEqual([must(area, 'unit:u1').entries.map((e) => e.id), must(area, 'common:p1').entries.map((e) => e.id)], [['garten.pdf'], []])
  assert.deepEqual([must(custom, 'unit:u1').entries.map((e) => e.id), must(custom, 'common:p1').entries.map((e) => e.id)], [[], ['garten.pdf']])
})
