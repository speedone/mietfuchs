// Globale Suche (#1060): Schreibweise, Stufen und der Index über den Bestand (server/src/search.ts). Die Route selbst prüft
// api-suche.test.ts. Leistung: der Maßstab des Entwurfs, 500 Wohnungen in 50 Objekten.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dateSearchText, matchTier, searchWords, SEARCH_LIMIT } from '../../shared/search.ts'
import { buildSearchIndex, runSearch, type SearchSource } from '../src/search.ts'
import { periodKey } from '../../shared/period.ts'

type Src = SearchSource
const property = (id: string, name: string, over: Partial<Src['properties'][number]> = {}): Src['properties'][number] => ({ id, name, address: '', ...over })
const unit = (id: string, propertyId: string, name: string, over: Partial<Src['units'][number]> = {}): Src['units'][number] => ({ id, propertyId, name, areaM2: 60, ...over })
const tenancy = (id: string, unitId: string, tenantName: string, start: string, end: string | null = null): Src['tenancies'][number] => ({ id, unitId, tenantName, start, end })
const empty = (): Src => ({ properties: [], units: [], tenancies: [], costItems: [], payments: [], meters: [], uploads: [], documents: [], equipment: [], damages: [] })
const kinds = (r: ReturnType<typeof runSearch>) => r.groups.map((g) => g.kind)

test('Schreibweise: Wörter ohne Umlaute, Eurozeichen trennt, Daten in allen Schreibweisen', () => {
  assert.deepEqual(searchWords('  Müller  800 € '), ['muller', '800'])
  assert.deepEqual(searchWords('Mueller'), ['muller'])
  assert.deepEqual(searchWords('Straße'), ['strasse'])
  assert.equal(dateSearchText('2025-03-14'), '14.03.2025 03.2025 03/2025 2025-03-14')
  assert.equal(dateSearchText('2025-03'), '03.2025 03/2025 2025-03')
  assert.equal(dateSearchText(null), '')
})

test('Stufen: gleich, Anfang, Wortanfang, im Titel, nur im Text; kein Treffer ohne jedes Wort', () => {
  assert.equal(matchTier(['becker'], 'becker', 'becker eg'), 0)
  assert.equal(matchTier(['beck'], 'becker', 'becker eg'), 1)
  assert.equal(matchTier(['schmidt'], 'anna schmidt', 'anna schmidt'), 2)
  assert.equal(matchTier(['midt'], 'anna schmidt', 'anna schmidt'), 3)
  assert.equal(matchTier(['eg'], 'becker', 'becker eg'), 4)
  assert.equal(matchTier(['becker', 'og'], 'becker', 'becker eg'), null)
  assert.equal(matchTier([], 'becker', 'becker'), null)
})

test('Index: Mieter mit Wohnung und Zeitraum, gefunden ohne Umlaut und über die Mieternummer', () => {
  const src = empty()
  src.properties.push(property('p1', 'Lindenweg 12', { address: 'Lindenweg 12, 12345 Musterstadt' }), property('p2', 'Am Bach 3'))
  src.units.push(unit('u1', 'p1', 'Wohnung 3'), unit('u2', 'p2', 'EG'))
  src.tenancies.push({ ...tenancy('t1', 'u1', 'Jürgen Müller', '2024-04-01'), tenantNumber: 'M-17' }, tenancy('t2', 'u2', 'Anna Becker', '2020-01-01', '2023-12-31'))
  const index = buildSearchIndex(src)
  const res = runSearch(index, 'mueller')
  const group = res.groups.find((g) => g.kind === 'tenancy') ?? assert.fail('keine Gruppe Mietverhältnisse')
  assert.equal(group.total, 1)
  const hit = group.hits[0] ?? assert.fail('kein Treffer')
  assert.deepEqual({ id: hit.id, title: hit.title, detail: hit.detail, propertyId: hit.propertyId, propertyName: hit.propertyName, tier: hit.tier },
    { id: 't1', title: 'Jürgen Müller', detail: 'Wohnung 3 · seit 04/2024', propertyId: 'p1', propertyName: 'Lindenweg 12', tier: 2 })
  assert.equal(runSearch(index, 'm-17').groups.find((g) => g.kind === 'tenancy')?.hits[0]?.id, 't1')
  const becker = runSearch(index, 'becker').groups.find((g) => g.kind === 'tenancy')?.hits[0] ?? assert.fail('Becker fehlt')
  assert.equal(becker.detail, 'EG · 01/2020 bis 12/2023')
  assert.deepEqual(kinds(runSearch(index, 'musterstadt')), ['property'])
  // Nur ein Objekt: die Treffer der anderen fallen weg
  assert.deepEqual(kinds(runSearch(index, 'becker', { only: 'p1' })), [])
  assert.deepEqual(kinds(runSearch(index, 'becker', { only: 'p2' })), ['tenancy'])
})

test('Index: Position und Zahlung über Betrag („800 €“, „412“) und Datum, mit Zeitraum und Kalenderjahr', () => {
  const src = empty()
  src.properties.push(property('p1', 'Haus', { periodRules: { startMonth: 7, changes: [] } }))
  src.units.push(unit('u1', 'p1', 'OG'))
  src.tenancies.push(tenancy('t1', 'u1', 'Becker', '2024-01-01'))
  src.costItems.push({ id: 'c1', propertyId: 'p1', period: periodKey('2024-07'), category: 'Grundsteuer', description: 'Bescheid 2024', vendor: 'Stadtkasse', amountCents: 80000, paidOn: '2024-08-15' })
  src.costItems.push({ id: 'c2', propertyId: 'p1', period: periodKey('2024-07'), category: 'Strom', description: '', amountCents: 41250 })
  src.payments.push({ id: 'z1', tenancyId: 't1', date: '2025-03-03', amountCents: 80000, kind: 'rent', note: 'März' })
  const index = buildSearchIndex(src)
  const res = runSearch(index, '800 €')
  assert.deepEqual(kinds(res), ['costItem', 'payment'])
  const cost = res.groups[0]?.hits[0] ?? assert.fail('keine Position')
  assert.deepEqual({ title: cost.title, detail: cost.detail, amountCents: cost.amountCents, date: cost.date, period: cost.period },
    { title: 'Grundsteuer (Bescheid 2024)', detail: 'Stadtkasse · 2024/2025', amountCents: 80000, date: '2024-08-15', period: periodKey('2024-07') })
  const pay = res.groups[1]?.hits[0] ?? assert.fail('keine Zahlung')
  assert.deepEqual({ title: pay.title, detail: pay.detail, period: pay.period, calendarYear: pay.calendarYear },
    { title: 'Becker', detail: 'Miete · OG · März', period: periodKey('2024-07'), calendarYear: 2025 })
  assert.equal(runSearch(index, '412').groups[0]?.hits[0]?.id, 'c2')
  // Eine Zahl zählt nur am Anfang einer Zahl: „00“ steckt in „800,00“, ist aber kein Betrag
  assert.deepEqual(runSearch(index, '00 €').groups, [])
  assert.equal(matchTier(['800'], 'x', 'x 1.800,00 2800'), null)
  assert.equal(matchTier(['800'], 'x', 'x 800,00'), 4)
  assert.deepEqual(kinds(runSearch(index, '03.2025')), ['payment'])
  assert.deepEqual(runSearch(index, '1.234,56').groups, [])
})

test('Index: Zähler, Beleg, Dokument, Gerät und Schaden mit ihren Angaben', () => {
  const src = empty()
  src.properties.push(property('p1', 'Haus', { archivedOn: '2025-06-30' }))
  src.units.push(unit('u1', 'p1', 'EG'))
  src.meters.push({ id: 'm1', propertyId: 'p1', unitId: 'u1', type: 'kaltwasser', meterNumber: 'KW-4711', name: 'Kaltwasser EG' })
  src.costItems.push({ id: 'c1', propertyId: 'p1', period: periodKey('2025-01'), category: 'Wasser', description: '', amountCents: 1000, invoiceFile: 'a.pdf' })
  src.uploads.push({ file: 'a.pdf', originalName: 'Rechnung Stadtwerke.pdf', propertyId: null, year: null, invoiceDate: '2025-02-01', kind: 'receipt', serial: 7 })
  src.uploads.push({ file: 'b.jpg', originalName: 'foto.jpg', propertyId: 'p1', year: 2025, invoiceDate: null, kind: 'meterPhoto', serial: null })
  src.documents.push({ id: 'd1', propertyId: 'p1', unitId: 'u1', tenancyId: null, subjectLabel: 'Wohnung EG', kind: 'mietvertrag', date: '2024-05-01', title: 'Mietvertrag Becker', text: null })
  src.equipment.push({ id: 'e1', propertyId: 'p1', unitId: null, kind: 'gasHeater', label: 'Gastherme Vaillant' })
  src.damages.push({ id: 'x1', propertyId: 'p1', unitId: 'u1', title: 'Wasserschaden Bad', description: 'Silikonfuge', noticedOn: '2025-01-10', contractor: null })
  const index = buildSearchIndex(src)
  const meter = runSearch(index, '4711').groups[0]?.hits[0] ?? assert.fail('kein Zähler')
  assert.deepEqual({ kind: meter.kind, title: meter.title, detail: meter.detail, archived: meter.archived }, { kind: 'meter', title: 'KW-4711', detail: 'Kaltwasser · EG', archived: true })
  // #1263: Die Marktlokation führt zum Zähler, sein Titel bleibt die Zählernummer
  src.meters.push({ id: 'm2', propertyId: 'p1', unitId: null, type: 'strom', meterNumber: 'ST-1', name: 'Hausstrom', marketLocation: '41373559241' })
  assert.deepEqual(runSearch(buildSearchIndex(src), '41373559241').groups[0]?.hits.map((h) => [h.id, h.title]), [['m2', 'ST-1']])
  // Durchsicht #1267: in Gruppen, wie sie auf der Rechnung steht; eine Telefonnummer mit elf Ziffern findet ihren Text weiter
  assert.deepEqual(runSearch(buildSearchIndex(src), '41 373 559 241').groups.flatMap((g) => g.hits.map((h) => h.id)), ['m2'])
  assert.equal(runSearch(buildSearchIndex(src), '41 373 559 242').groups.length, 0)
  const receipt = runSearch(index, 'stadtwerke').groups.find((g) => g.kind === 'receipt')?.hits[0] ?? assert.fail('kein Beleg')
  assert.deepEqual({ id: receipt.id, detail: receipt.detail, propertyId: receipt.propertyId, date: receipt.date, inInbox: receipt.inInbox }, { id: 'a.pdf', detail: 'Nr. 7 · Wasser', propertyId: 'p1', date: '2025-02-01', inInbox: undefined })
  assert.equal(runSearch(index, 'foto').groups.length, 0, 'ein Zählerfoto ist kein Beleg')
  const doc = runSearch(index, 'mietvertrag').groups[0]?.hits[0] ?? assert.fail('kein Dokument')
  assert.deepEqual({ kind: doc.kind, detail: doc.detail }, { kind: 'document', detail: 'Mietvertrag · Wohnung EG' })
  assert.equal(runSearch(index, 'vaillant').groups[0]?.hits[0]?.kind, 'equipment')
  const damage = runSearch(index, 'silikon').groups[0]?.hits[0] ?? assert.fail('kein Schaden')
  assert.deepEqual({ kind: damage.kind, title: damage.title, detail: damage.detail }, { kind: 'damage', title: 'Wasserschaden Bad', detail: 'Schaden · EG' })
})

test('Index: ein Darlehen über Bezeichnung und Bank, einmal, bei jedem beteiligten Objekt', () => {
  const src = empty()
  src.properties.push(property('p1', 'Lindenweg 12'), property('p2', 'Am Bach 3'), property('p3', 'Hof 1'))
  src.loans = [{ id: 'l1', label: 'Kauf 2019', lender: 'Beispielbank', propertyIds: ['p1', 'p2'] }]
  const index = buildSearchIndex(src)
  const hits = (q: string, scope = {}) => (runSearch(index, q, scope).groups.find((g) => g.kind === 'loan')?.hits ?? []).map((h) => [h.id, h.title, h.detail, h.propertyId, h.propertyName])
  assert.deepEqual(hits('kauf'), [['l1', 'Kauf 2019', 'Darlehen · Beispielbank', 'p1', 'Lindenweg 12']])
  assert.deepEqual(hits('beispielbank', { prefer: 'p2' }).map((h) => h[3]), ['p2'])
  assert.deepEqual(hits('beispielbank', { only: 'p2' }).map((h) => h[4]), ['Am Bach 3'])
  assert.deepEqual(hits('beispielbank', { only: 'p3' }), [])
})

test('Rangfolge: bessere Stufe vor neuerem Datum; je Art höchstens SEARCH_LIMIT, Gesamtzahl daneben', () => {
  const src = empty()
  src.properties.push(property('p1', 'Haus'))
  for (let i = 0; i < SEARCH_LIMIT + 10; i++) src.costItems.push({ id: `c${i}`, propertyId: 'p1', period: periodKey('2025-01'), category: i === 3 ? 'Wasser' : 'Abwasser', description: `Nr ${i}`, amountCents: 100 + i, paidOn: `2025-01-${String((i % 28) + 1).padStart(2, '0')}` })
  const res = runSearch(buildSearchIndex(src), 'wasser')
  const costs = res.groups.find((g) => g.kind === 'costItem') ?? assert.fail('keine Positionen')
  assert.equal(costs.total, SEARCH_LIMIT + 10)
  assert.equal(costs.hits.length, SEARCH_LIMIT)
  assert.equal(costs.hits[0]?.id, 'c3', 'Titelanfang vor Wortinnerem')
  assert.ok(costs.hits.every((h, i, all) => i === 0 || (all[i - 1]?.tier ?? 0) <= h.tier))
  const sameTier = costs.hits.slice(1, 6).map((h) => h.date ?? '')
  assert.deepEqual(sameTier, [...sameTier].sort().reverse(), 'in der Stufe das neuere Datum zuerst')
  assert.deepEqual(runSearch(buildSearchIndex(src), 'w').groups, [], 'unter zwei Zeichen keine Arbeit')
  // Das gewählte Objekt in derselben Stufe zuerst, auch vor dem Schnitt
  src.properties.push(property('p2', 'Anderes'))
  src.costItems.push({ id: 'z', propertyId: 'p2', period: periodKey('2025-01'), category: 'Abwasser', description: '', amountCents: 1, paidOn: '2020-01-01' })
  const preferred = runSearch(buildSearchIndex(src), 'wasser', { prefer: 'p2' }).groups[0]?.hits ?? []
  assert.deepEqual(preferred.slice(0, 2).map((h) => h.id), ['c3', 'z'])
})

test('Leistung: 50 Objekte, 500 Wohnungen, 50.000 Zahlungen; Index unter 3 s, Suche unter 300 ms', () => {
  const src = empty()
  const names = ['Müller', 'Schmidt', 'Becker', 'Weiß', 'Schäfer', 'Hoffmann', 'Koch', 'Richter', 'Klein', 'Wolf']
  for (let p = 0; p < 50; p++) {
    src.properties.push(property(`p${p}`, `Straße ${p}`, { address: `Hauptstraße ${p}, 1000${p % 10} Stadt` }))
    for (let k = 0; k < 150; k++) src.costItems.push({ id: `c${p}-${k}`, propertyId: `p${p}`, period: periodKey(`${2021 + (k % 5)}-01`), category: ['Grundsteuer', 'Wasser', 'Müllabfuhr', 'Strom'][k % 4] ?? 'Strom', description: `Rechnung ${k}`, vendor: 'Stadtwerke', amountCents: 1000 + k * 37, paidOn: `${2021 + (k % 5)}-03-01` })
    for (let k = 0; k < 100; k++) src.documents.push({ id: `d${p}-${k}`, propertyId: `p${p}`, unitId: null, tenancyId: null, subjectLabel: 'Haus allgemein', kind: 'sonstiges', date: '2024-01-01', title: `Schreiben ${k}`, text: null })
    for (let k = 0; k < 60; k++) src.equipment.push({ id: `e${p}-${k}`, propertyId: `p${p}`, unitId: null, kind: 'smokeAlarm', label: `Rauchwarnmelder ${k}` })
    for (let k = 0; k < 150; k++) src.uploads.push({ file: `f${p}-${k}.pdf`, originalName: `Beleg ${k}.pdf`, propertyId: `p${p}`, year: 2024, invoiceDate: '2024-05-05', kind: 'receipt', serial: k })
  }
  for (let u = 0; u < 500; u++) {
    src.units.push(unit(`u${u}`, `p${u % 50}`, `Wohnung ${u}`))
    src.meters.push({ id: `m${u}a`, propertyId: `p${u % 50}`, unitId: `u${u}`, type: 'kaltwasser', meterNumber: `KW${u}`, name: 'Kaltwasser' }, { id: `m${u}b`, propertyId: `p${u % 50}`, unitId: `u${u}`, type: 'warmwasser', meterNumber: `WW${u}`, name: 'Warmwasser' })
    for (let t = 0; t < 3; t++) {
      const id = `t${u}-${t}`
      src.tenancies.push(tenancy(id, `u${u}`, `${names[(u + t) % names.length] ?? 'X'} ${u}`, `${2015 + t * 4}-01-01`, t < 2 ? `${2018 + t * 4}-12-31` : null))
      for (let m = 0; m < 34; m++) src.payments.push({ id: `${id}-${m}`, tenancyId: id, date: `${2022 + Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, '0')}-03`, amountCents: 65000 + u, kind: 'rent' })
    }
  }
  assert.ok(src.payments.length >= 50000)
  const t0 = performance.now()
  const index = buildSearchIndex(src)
  const built = performance.now() - t0
  assert.ok(built < 3000, `Index in ${Math.round(built)} ms`)
  for (const q of ['müller', '650 €', '03.2024', 'wasser stadtwerke', 'rauch']) {
    const t1 = performance.now()
    const res = runSearch(index, q)
    const took = performance.now() - t1
    assert.ok(took < 300, `„${q}“ in ${Math.round(took)} ms`)
    assert.ok(res.groups.length > 0, `„${q}“ findet etwas`)
    assert.ok(res.groups.every((g) => g.hits.length <= SEARCH_LIMIT))
  }
})
