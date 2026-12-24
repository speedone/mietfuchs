// @vitest-environment jsdom
// Die Logik der Seite Unterlagen (#802, Entwurf 5.3, 5.4): Suche, Pfad, Tastatur des Baums, Sichten, Ablegen und
// Verschieben, gemerkter Zustand.
import { beforeEach, expect, test } from 'vitest'
import { applyTable, EMPTY_TABLE_STATE } from './tableView'
import { listCsv } from './listExport'
import { foldSearch, matchesWords } from '../../shared/search.ts'
import { buildArchiveTree, type ArchiveInput } from '../../shared/archiveTree.ts'
import type { DocumentFolder, Property, StoredDocument, Tenancy, Unit, UploadInfo } from '../../shared/types.ts'
import {
  nodeFile,
  inboxWaiting, inboxWaitingText,
  allHits, canHoldFolders, createdFolderId, refOrigin, documentPlaceBody, folderCreateBody, folderIdOf, moveTargets, placeBody, nodePath, readUnterlagenState, searchArchive, searchTenancies, archiveTableSpec, folderListSpec, folderSheet, treeKey, treeRows, viewEntries,
  writeUnterlagenState, yearsOf, zipHref, EMPTY_UNTERLAGEN_STATE,
} from './unterlagenView'

const TODAY = '2026-12-05'
const property = { id: 'p1', name: 'Musterstr. 5', kind: 'mehrfamilienhaus', archivedOn: null } as unknown as Property
const units = [{ id: 'u1', propertyId: 'p1', name: 'EG links', parentUnitId: null }] as unknown as Unit[]
const tenancies = [{ id: 't1', unitId: 'u1', tenantName: 'Schulz', start: '2021-03-01', end: null }] as unknown as Tenancy[]
const folder: DocumentFolder = { id: 'f1', parentFolderId: null, propertyId: 'p1', unitId: null, tenancyId: 't1', equipmentId: null, damageId: null, workId: null, name: 'Streit Nebenkosten 2025', createdAt: '2025-01-01T00:00:00Z' }
const doc = (patch: Partial<StoredDocument>): StoredDocument => ({
  id: 'd1', propertyId: 'p1', unitId: null, tenancyId: null, equipmentId: null, workId: null, damageId: null, subjectLabel: 'Objekt', kind: 'sonstiges',
  date: '2025-01-10', title: 'Brief', file: 'x-brief.pdf', originalName: 'brief_original.pdf', mimeType: 'application/pdf', sizeBytes: 10, sha256: 'x',
  text: null, issuedInvoiceNumber: null, lockedUntil: null, lockRule: null, retainUntil: null, retainRule: null, inTaxZip: false, createdAt: '2025-01-10T00:00:00Z',
  folderId: null, serial: 7, permanent: false, validUntil: null, generatedRef: null,
  ...patch,
})
const upload = { file: 'rechnung.pdf', originalName: 'Stadtwerke.pdf', kind: 'receipt', serial: 142, invoiceDate: '2025-01-14', uploadedAt: '2025-01-15T00:00:00Z', folderId: null } as unknown as UploadInfo
const input = (): ArchiveInput => ({
  properties: [property], units, tenancies, equipment: [], damages: [], works: [], folders: [folder],
  documents: [
    doc({ id: 'brief', tenancyId: 't1', unitId: 'u1', folderId: 'f1' }),
    doc({ id: 'vertrag', tenancyId: 't1', unitId: 'u1', kind: 'mietvertrag', title: 'Mietvertrag', date: '2021-02-15', serial: 3, permanent: true, originalName: 'vertrag.pdf' }),
    doc({ id: 'ausweis', kind: 'energieausweis', title: 'Energieausweis', date: '2022-05-01', serial: 4, permanent: true, validUntil: '2032-05-01', originalName: 'ausweis.pdf' }),
  ],
  uploads: [upload],
  costItems: [{ id: 'c1', propertyId: 'p1', category: 'Wasser', description: 'Wasser 2025', vendor: 'Stadtwerke', amountCents: 41230, invoiceFile: 'rechnung.pdf', directUnitId: null, participantUnitIds: null, tenancyAmounts: null, customShares: null, paidOn: null }] as unknown as ArchiveInput['costItems'],
  uploadLinks: {},
})
const tree = () => buildArchiveTree(input(), { today: TODAY })

beforeEach(() => sessionStorage.clear())

test('Suche nach Belegnummer mit und ohne Nullen und nach Betrag findet die Rechnung mit ihrem Platz', () => {
  for (const q of ['142', '0142', '412,30']) {
    const hits = searchArchive(tree(), q)
    expect(hits.map((h) => h.entry.id), q).toEqual(['rechnung.pdf'])
    expect(hits[0]?.path).toEqual(['Musterstr. 5', 'Haus allgemein'])
    expect(hits[0]?.nodeId).toBe('common:p1')
  }
})

test('Suche über Titel, Art, Bezug (Mieter) und Originalnamen; jedes Wort muss vorkommen', () => {
  expect(searchArchive(tree(), 'schulz brief').map((h) => h.entry.id)).toEqual(['brief'])
  expect(searchArchive(tree(), 'Mietvertrag').map((h) => h.entry.id)).toEqual(['vertrag'])
  expect(searchArchive(tree(), 'brief_original').map((h) => h.entry.id)).toEqual(['brief'])
  expect(searchArchive(tree(), 'energieausweis').map((h) => h.entry.id)).toEqual(['ausweis'])
  expect(searchArchive(tree(), '   ')).toEqual([])
})

test('Mieternummer (#902): findet die Unterlagen des Mieters und sein Mietverhältnis, auch eines ohne Unterlagen', () => {
  const numbered = [
    { ...tenancies[0], tenantNumber: 'M-2021/04' },
    { id: 't2', unitId: 'u1', tenantName: 'Leer', start: '2019-01-01', end: '2020-12-31', tenantNumber: 'M-2019/01' },
  ] as unknown as Tenancy[]
  const t = buildArchiveTree({ ...input(), tenancies: numbered }, { today: TODAY })
  const ofSchulz = allHits(t).filter((h) => h.path.includes('Schulz (seit 2021)')).map((h) => h.entry.id).sort()
  expect(ofSchulz.length).toBeGreaterThan(0)
  expect(searchArchive(t, 'm-2021/04').map((h) => h.entry.id).sort()).toEqual(ofSchulz)
  expect(searchTenancies(t, 'M-2019/01')).toEqual([{ nodeId: 'tenancy:t2', label: 'Leer (2019-2020)', tenantNumber: 'M-2019/01', path: ['Musterstr. 5', 'EG links'] }])
  expect(searchTenancies(t, 'schulz').map((h) => h.nodeId)).toEqual(['tenancy:t1'])
  expect(searchTenancies(t, '   ')).toEqual([])
  // Durchsicht K2: mehrere Wörter über Name, Nummer, Wohnung und Objekt zusammen; eine Jahreszahl allein listet nicht
  // jedes Mietverhältnis über „(seit 2021)“.
  expect(searchTenancies(t, 'Schulz EG').map((h) => h.nodeId)).toEqual(['tenancy:t1'])
  expect(searchTenancies(t, 'musterstr leer').map((h) => h.nodeId)).toEqual(['tenancy:t2'])
  expect(searchTenancies(t, 'M-2019/01 links').map((h) => h.nodeId)).toEqual(['tenancy:t2'])
  // „2020“ steht nur im Zeitraum von „Leer (2019-2020)“; „2021“ findet ohne Nummer nichts, mit Nummer M-2021/04 den Mieter.
  expect(searchTenancies(t, '2020')).toEqual([])
  expect(searchTenancies(tree(), '2021')).toEqual([])
  expect(searchTenancies(t, '2021').map((h) => h.nodeId)).toEqual(['tenancy:t1'])
  // Ohne Nummer findet die Nummer nichts, und der Name eines Mieters findet sein Mietverhältnis wie zuvor.
  expect(searchArchive(tree(), 'M-2021/04')).toEqual([])
  expect(searchTenancies(tree(), 'schulz')).toEqual([{ nodeId: 'tenancy:t1', label: 'Schulz (seit 2021)', tenantNumber: null, path: ['Musterstr. 5', 'EG links'] }])
})

test('Pfad eines eigenen Ordners für die Pfadzeile', () => {
  expect(nodePath(tree(), 'folder:f1').map((n) => n.label)).toEqual(['Musterstr. 5', 'EG links', 'Schulz (seit 2021)', 'Streit Nebenkosten 2025'])
  expect(nodePath(tree(), 'gibtsnicht')).toEqual([])
})

test('Tastatur nach dem W3C-Muster: rechts klappt auf, dann ins erste Kind; links zum Elternknoten; Pos1/Ende', () => {
  const t = tree()
  let rows = treeRows(t, new Set())
  expect(rows.map((r) => r.id)).toEqual(['property:p1', 'archived'])
  expect(treeKey('ArrowRight', 'property:p1', rows, new Set())).toEqual({ expand: 'property:p1' })
  const open = new Set(['property:p1'])
  rows = treeRows(t, open)
  expect(rows.map((r) => r.id).slice(0, 3)).toEqual(['property:p1', 'common:p1', 'unit:u1'])
  expect(rows[1]?.level).toBe(2)
  expect(treeKey('ArrowRight', 'property:p1', rows, open)).toEqual({ focus: 'common:p1' })
  expect(treeKey('ArrowLeft', 'unit:u1', rows, open)).toEqual({ focus: 'property:p1' })
  expect(treeKey('ArrowLeft', 'property:p1', rows, open)).toEqual({ collapse: 'property:p1' })
  expect(treeKey('ArrowDown', 'property:p1', rows, open)).toEqual({ focus: 'common:p1' })
  expect(treeKey('ArrowUp', 'common:p1', rows, open)).toEqual({ focus: 'property:p1' })
  expect(treeKey('Home', 'unit:u1', rows, open)).toEqual({ focus: 'property:p1' })
  expect(treeKey('End', 'property:p1', rows, open)).toEqual({ focus: 'archived' })
  expect(treeKey('Enter', 'unit:u1', rows, open)).toEqual({ select: 'unit:u1' })
  expect(treeKey('x', 'unit:u1', rows, open)).toBeNull()
})

test('Sicht nach Jahr: Dauerunterlagen, die im Jahr gelten, getrennt von den Unterlagen des Jahres', () => {
  const y2025 = viewEntries(tree(), input(), { view: 'year', year: '2025', kind: '' })
  expect(y2025.permanent.map((h) => h.entry.id)).toEqual(['ausweis', 'vertrag'])
  expect(y2025.entries.map((h) => h.entry.id)).toEqual(['rechnung.pdf', 'brief'])
  const y2033 = viewEntries(tree(), input(), { view: 'year', year: '2033', kind: '' })
  expect(y2033.permanent.map((h) => h.entry.id)).toEqual(['vertrag'])
  expect(yearsOf(tree())).toEqual(['2025', '2022', '2021'])
})

test('Sicht nach Art', () => {
  expect(viewEntries(tree(), input(), { view: 'kind', year: '', kind: 'mietvertrag' }).entries.map((h) => h.entry.id)).toEqual(['vertrag'])
  expect(viewEntries(tree(), input(), { view: 'kind', year: '', kind: 'rechnung' }).entries.map((h) => h.entry.id)).toEqual(['rechnung.pdf'])
})

// #1051 Schritt 3: Die Listen der Unterlagen sortieren über den Baustein der Tabellen. Ursprünglich bleibt „neueste zuerst“
// (die Reihenfolge von `allHits` und der Sichten); die Köpfe sortieren nach Nr., Datum, Art, Titel, Platz und Betrag.
test('Tabelle der Unterlagen: Spalten sortieren, Art als Chip', () => {
  const hits = allHits(tree())
  const ids = (state: Partial<typeof EMPTY_TABLE_STATE>) => applyTable(hits, archiveTableSpec, { ...EMPTY_TABLE_STATE, ...state }).rows.map((h) => h.entry.id)
  expect(ids({ sort: { column: 'date', dir: 'desc' } })).toEqual(['rechnung.pdf', 'brief', 'ausweis', 'vertrag'])
  expect(ids({ sort: { column: 'title', dir: 'asc' } })).toEqual(['brief', 'ausweis', 'vertrag', 'rechnung.pdf'])
  expect(ids({ sort: { column: 'serial', dir: 'desc' } })).toEqual(['rechnung.pdf', 'brief', 'ausweis', 'vertrag'])
  expect(ids({ sort: { column: 'amount', dir: 'asc' } })[0]).toBe('rechnung.pdf')
  const result = applyTable(hits, archiveTableSpec, { ...EMPTY_TABLE_STATE, filters: ['kind-mietvertrag', 'kind-energieausweis'] })
  expect([...result.shown].sort()).toEqual(['document:ausweis', 'document:vertrag'])
  expect(archiveTableSpec.columns.filter((c) => !c.in || c.in.includes('sort')).map((c) => c.label)).toEqual(['Nr.', 'Datum', 'Art', 'Titel', 'Platz', 'Betrag'])
})

// Eine Regel fürs Falten (#1051 Schritt 3): Die Suche der Unterlagen findet wie die Tabellen „mueller“ in „Müller“,
// „strasse“ in „Straße“ und Beträge in technischer Schreibweise.
test('Suche faltet wie die Tabellen: Umlaute, ß und Beträge mit Punkt', () => {
  const data = input()
  data.documents.push(doc({ id: 'strasse', title: 'Straßenreinigung Müller', serial: 9 }))
  const t = buildArchiveTree(data, { today: TODAY })
  expect(searchArchive(t, 'strasse mueller').map((h) => h.entry.id)).toEqual(['strasse'])
  expect(searchArchive(t, '412.30').map((h) => h.entry.id)).toEqual(['rechnung.pdf'])
})

test('Ein gemerkter Zustand mit der früheren Sortierung bleibt lesbar', () => {
  sessionStorage.setItem('mietfuchs.unterlagen', JSON.stringify({ ...EMPTY_UNTERLAGEN_STATE, selected: 'unit:u1', sort: 'title' }))
  expect(readUnterlagenState().selected).toBe('unit:u1')
})

test('Ablegen: der Platz eines Knotens wird zum Rumpf, ein eigener Ordner mit `folderId`', () => {
  const t = tree()
  const at = (id: string) => nodePath(t, id).at(-1) ?? expect.fail(id)
  expect(documentPlaceBody(at('folder:f1'))).toEqual({ propertyId: 'p1', fields: { tenancyId: 't1', folderId: 'f1' } })
  expect(documentPlaceBody(at('unit:u1'))).toEqual({ propertyId: 'p1', fields: { unitId: 'u1' } })
  expect(documentPlaceBody(at('common:p1'))).toEqual({ propertyId: 'p1', fields: {} })
  expect(canHoldFolders(at('unit:u1'))).toBe(true)
  expect(canHoldFolders(at('property:p1'))).toBe(false)
  expect(canHoldFolders(at('archived'))).toBe(false)
})

test('Verschieben nach …: ein Beleg nur in eigene Ordner seines Objekts oder zurück an seinen Platz', () => {
  const t = tree()
  const receipt = searchArchive(t, '0142')[0]?.entry ?? expect.fail('kein Beleg')
  expect(moveTargets(t, receipt, 'p1').map((o) => o.id)).toEqual(['folder:f1'])
  const letter = searchArchive(t, 'brief')[0]?.entry ?? expect.fail('kein Brief')
  const ids = moveTargets(t, letter, 'p1').map((o) => o.id)
  expect(ids).toContain('unit:u1')
  expect(ids).toContain('tenancy:t1')
  expect(ids).not.toContain('folder:f1')
})

// #892: Ein Schaden mit Mietverhältnis steht als Verweis auch im Ordner des Mieters. Suche und Sichten zählen ihn einmal,
// Ablegen dort legt am Schaden ab, ein eigener Ordner im Verweis behält seine Kennung, und der Verweis ist kein Ziel.
test('Verweis auf einen Schaden im Ordner des Mieters: einmal gezählt, Ablage und Ordner am Original', () => {
  const data: ArchiveInput = {
    ...input(),
    damages: [{ id: 'dm1', propertyId: 'p1', unitId: 'u1', equipmentId: null, tenancyId: 't1', title: 'Fenster undicht', noticedOn: '2026-03-01' }],
    folders: [folder, { ...folder, id: 'f2', tenancyId: null, damageId: 'dm1', name: 'Fotos' }],
    documents: [doc({ id: 'foto', unitId: 'u1', damageId: 'dm1', title: 'Foto Fenster' }), doc({ id: 'bild', unitId: 'u1', damageId: 'dm1', folderId: 'f2', title: 'Bild' })],
  }
  const t = buildArchiveTree(data, { today: TODAY })
  const at = (id: string) => nodePath(t, id).at(-1) ?? expect.fail(id)
  const ref = at('ref:t1:damage:dm1')
  expect(ref.entries.map((e) => e.id)).toEqual(['foto'])
  expect(allHits(t).filter((h) => h.entry.id === 'foto').map((h) => h.nodeId)).toEqual(['damage:dm1'])
  expect(searchArchive(t, 'Foto Fenster').map((h) => h.nodeId)).toEqual(['folder:f2', 'damage:dm1'])
  expect(documentPlaceBody(ref)).toEqual({ propertyId: 'p1', fields: { damageId: 'dm1' } })
  const refFolder = at('ref:t1:folder:f2')
  expect(folderIdOf(refFolder)).toBe('f2')
  expect(documentPlaceBody(refFolder)).toEqual({ propertyId: 'p1', fields: { damageId: 'dm1', folderId: 'f2' } })
  expect(folderCreateBody(refFolder, 'Neu')).toEqual({ name: 'Neu', parentFolderId: 'f2' })
  const foto = allHits(t).find((h) => h.entry.id === 'foto')?.entry ?? expect.fail('kein Foto')
  const targets = moveTargets(t, foto, 'p1')
  expect(targets.map((o) => o.id)).toEqual(['folder:f2'])
  expect(placeBody(foto, targets[0] ?? expect.fail('kein Ziel'))).toEqual({ folderId: 'f2' })
})

test('ZIP-Adressen und gemerkter Zustand', () => {
  expect(zipHref({ node: 'tenancy:t1' })).toBe('/api/archive/zip?node=tenancy%3At1')
  expect(zipHref({ view: 'year:2025' })).toBe('/api/archive/zip?view=year%3A2025')
  expect(readUnterlagenState()).toEqual(EMPTY_UNTERLAGEN_STATE)
  writeUnterlagenState({ ...EMPTY_UNTERLAGEN_STATE, selected: 'unit:u1', expanded: ['property:p1'], query: 'x', view: 'year', year: '2025' })
  expect(readUnterlagenState()).toMatchObject({ selected: 'unit:u1', expanded: ['property:p1'], query: 'x', view: 'year', year: '2025' })
  sessionStorage.setItem('mietfuchs.unterlagen', '{"view":"quatsch","expanded":"nein"}')
  expect(readUnterlagenState()).toEqual(EMPTY_UNTERLAGEN_STATE)
})

// Durchsicht S3: Vorleser nennen „2 von 3“ je Ebene; dafür trägt jede Zeile Größe und Stelle unter ihrem Elternknoten.
test('Baum: Stelle und Zahl der Geschwister je Zeile', () => {
  const rows = treeRows(tree(), new Set(['property:p1']))
  const of = (id: string) => rows.find((r) => r.id === id) ?? expect.fail(id)
  expect([of('property:p1').posInSet, of('property:p1').setSize]).toEqual([1, 2])
  expect([of('archived').posInSet, of('archived').setSize]).toEqual([2, 2])
  const kids = rows.filter((r) => r.parentId === 'property:p1')
  expect(kids.map((r) => r.posInSet)).toEqual(kids.map((_, i) => i + 1))
  expect(new Set(kids.map((r) => r.setSize))).toEqual(new Set([kids.length]))
})

test('inboxWaiting: Belege ohne Position zählen, verknüpfte, gebuchte und Zählerfotos nicht', () => {
  const up = (file: string, kind: 'receipt' | 'meterPhoto' = 'receipt') => ({ file, kind }) as unknown as ArchiveInput['uploads'][number]
  const input = {
    uploads: [up('a.pdf'), up('b.pdf'), up('c.pdf'), up('d.jpg', 'meterPhoto'), up('e.pdf')],
    costItems: [{ id: 'c1', invoiceFile: 'a.pdf' }] as unknown as ArchiveInput['costItems'],
    uploadLinks: { 'b.pdf': ['c1'], 'e.pdf': [], 'c.pdf': ['geloescht'] },
  } as unknown as ArchiveInput
  // c.pdf nennt nur eine Position, die es nicht mehr gibt: Der Eingang zeigt ihn ohne Position (receiptCards), er zählt.
  expect(inboxWaiting(input)).toBe(2)
  expect(inboxWaitingText(1)).toBe('Im Eingang wartet 1 Datei auf Sie.')
  expect(inboxWaitingText(3)).toBe('Im Eingang warten 3 Dateien auf Sie.')
})

// Durchsicht #892 S1, S3: Ein Unterordner, im Verweis angelegt, wird dort gewählt; der Verweis nennt den Ort des Originals.
test('Verweis: neuer Unterordner bleibt im Ordner des Mieters, Ort des Originals in Worten', () => {
  const data: ArchiveInput = {
    ...input(),
    damages: [
      { id: 'dm1', propertyId: 'p1', unitId: 'u1', equipmentId: null, tenancyId: 't1', title: 'Fenster undicht', noticedOn: '2026-03-01' },
      { id: 'dm2', propertyId: 'p1', unitId: null, equipmentId: null, tenancyId: 't1', title: 'Dach undicht', noticedOn: '2026-02-01' },
    ],
  }
  const t = buildArchiveTree(data, { today: TODAY })
  const at = (id: string) => nodePath(t, id).at(-1) ?? expect.fail(id)
  expect(createdFolderId(at('ref:t1:damage:dm1'), 'f9')).toBe('ref:t1:folder:f9')
  expect(createdFolderId(at('damage:dm1'), 'f9')).toBe('folder:f9')
  expect(createdFolderId(null, 'f9')).toBe('folder:f9')
  expect(refOrigin(t, at('ref:t1:damage:dm1'))).toBe('Musterstr. 5 › EG links › Schäden')
  expect(refOrigin(t, at('ref:t1:damage:dm2'))).toBe('Musterstr. 5 › Haus allgemein › Schäden')
  expect(refOrigin(t, at('damage:dm1'))).toBeNull()
})

test('Druck und CSV der Unterlagen: Belegnummer, Tag, Betrag, Platz und was die Zeile sonst sagt (#1140)', () => {
  const entry = { source: 'document', id: 'd1', serial: 7, date: '2026-02-03', kind: 'mietvertrag', title: 'Vertrag', amountCents: 1250, costItemId: null, generated: true, locked: false, retainUntil: '2030-12-31', permanent: true, file: 'x.pdf', originalName: 'scan.pdf', category: null, allocable: null } as const
  const rows = [{ entry: { ...entry }, path: ['Haus', 'EG'], nodeId: 'n', propertyId: 'p' }]
  const csv = (spec: typeof archiveTableSpec) => listCsv({ spec, state: EMPTY_TABLE_STATE, result: applyTable(rows, spec, EMPTY_TABLE_STATE) }).replace('\ufeff', '').trimEnd().split('\r\n')
  const all = csv(archiveTableSpec)
  expect(all[0]).toBe('Nr.;Datum;Art;Titel;Platz;Betrag (EUR);Datei;Hinweis')
  expect(all[1]).toContain(';03.02.2026;Mietvertrag;Vertrag;Haus › EG;12,50;scan.pdf;')
  expect(all[1]).toContain('dauerhaft; von Mietfuchs; Aufbewahren bis 31.12.2030')
  const folder = csv(folderListSpec(() => 'Aufbewahren mindestens bis 31.12.2035'))
  expect(folder[0]).not.toContain('Platz')
  expect(folder[1]).toContain('Aufbewahren mindestens bis 31.12.2035')
})

test('Blatt eines Ordners: das Objekt nur, wo es eins gibt, und kein Name doppelt (#1140)', () => {
  const at = (...path: [string, string][]) => { const { propertyOf: _of, ...sheet } = folderSheet(path.map(([kind, label]) => ({ kind, label }) as { kind: 'property'; label: string })); return sheet }
  expect(at(['folder', 'Mietverträge'])).toEqual({ title: 'Unterlagen: Mietverträge', place: '', context: [] })
  expect(at(['property', 'Lindenweg 12'])).toEqual({ title: 'Unterlagen', place: 'Lindenweg 12', context: [] })
  expect(at(['property', 'Lindenweg 12'], ['unit', 'EG'], ['tenancy', 'Becker'])).toEqual({ title: 'Unterlagen: Becker', place: 'Lindenweg 12', context: [{ label: 'Ordner', value: 'EG › Becker' }] })
  expect(at(['archivedProperties', 'Archivierte Objekte'], ['property', 'Alt'], ['common', 'Haus allgemein'])).toMatchObject({ title: 'Unterlagen: Haus allgemein', place: 'Alt' })
})

test('Suche der Listen: Eine bloße Zahl trifft kein Datum (#1139)', () => {
  const text = foldSearch('Rechnung 03.12.2025 45,00')
  expect([['12'], ['45'], ['2025'], ['03.12']].map((w) => matchesWords(text, w))).toEqual([false, true, true, true])
})

test('Akte zum Ordner: Objekt und Haus allgemein führen zum Objekt, auch bei einer Eigentumswohnung; Gruppen haben keine', () => {
  const anchor = { propertyId: 'p', unitId: null, tenancyId: null, equipmentId: null, damageId: null, workId: null }
  expect(nodeFile({ kind: 'property', label: 'Birke', anchor: { ...anchor, unitId: 'u' } }, 'Birke')).toEqual({ propertyId: 'p', name: 'Birke' })
  expect(nodeFile({ kind: 'common', label: 'Haus allgemein', anchor }, 'Birke')).toEqual({ propertyId: 'p', name: 'Birke' })
  expect(nodeFile({ kind: 'unit', label: 'EG', anchor: { ...anchor, unitId: 'u' } }, 'Birke')).toEqual({ unitId: 'u', propertyId: 'p', name: 'EG' })
  expect(nodeFile({ kind: 'tenancy', label: 'Erika Muster (seit 2021)', anchor: { ...anchor, tenancyId: 't' } }, 'Birke')).toEqual({ tenancyId: 't', propertyId: 'p', name: 'Erika Muster' })
  expect(nodeFile({ kind: 'devices', label: 'Geräte', anchor: { ...anchor, unitId: 'u' } }, 'Birke')).toBeNull()
})
