// Kosten aus einer Tabelle über die Routen (#1024): Vorschau schreibt nichts, Einlesen nur mit ihrer Marke, ein Schritt im Verlauf,
// und jede Position ist dieselbe, die das Formular anlegte.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { eq } from 'drizzle-orm'
import { heatingPlants } from '../src/db/schema.ts'
import { inDatabase, jsonOf, startServer, type Server } from '../testing/api.ts'
import { dumpStock, journalOf, revert } from '../testing/revert.ts'
import type { CostImportDecisions, CostImportPreview } from '../../shared/costImport.ts'
import type { ImportResult } from '../../shared/tableImport.ts'
import type { CostItem, HeatingPlant, Property, Tenancy, Unit } from '../../shared/types.ts'

const post = <T>(s: Server, path: string, body: unknown) => s.api<T>(path, { method: 'POST', body: JSON.stringify(body) })
const send = (s: Server, path: string, csv: string, decisions?: CostImportDecisions, token?: string) => {
  const fd = new FormData()
  fd.append('table', new Blob([csv], { type: 'text/csv' }), 'kosten.csv')
  if (decisions) fd.append('decisions', JSON.stringify(decisions))
  if (token !== undefined) fd.append('token', token)
  return fetch(`${s.base}/api/import/costs${path}`, { method: 'POST', body: fd })
}
const planOf = async (s: Server, csv: string, decisions?: CostImportDecisions, query = '') => {
  const res = await send(s, `/plan${query}`, csv, decisions)
  assert.equal(res.status, 200, await res.clone().text())
  return jsonOf<CostImportPreview>(res)
}
const importIt = async (s: Server, csv: string, decisions?: CostImportDecisions, query = '') => {
  const res = await send(s, query, csv, decisions, (await planOf(s, csv, decisions, query)).token)
  assert.equal(res.status, 200, await res.clone().text())
  return jsonOf<ImportResult>(res)
}
const itemsOf = (s: Server, query = '') => s.api<CostItem[]>(`/api/costItems${query}`)
const withServer = async (run: (s: Server) => Promise<void>) => { const s = await startServer(); try { await run(s) } finally { s.stop() } }
const HEAD = 'Zeitraum;Rechnungsdatum;Kostenart;Beschreibung;Rechnungssteller;Betrag;Lohnanteil;Bezahlt am;Notiz\r\n'

test('#1024 Vorschau schreibt nichts, Einlesen in einem Schritt mit Rückgängig, zweimal ergibt nichts Neues', () => withServer(async (s) => {
  const csv = `${HEAD}01.07.2024 - 30.06.2025;15.07.2024;Sach- und Haftpflichtversicherung;Gebäude;Muster AG;365,00;;;Police 7\r\n2025;01.03.2025;Gartenpflege;Rasen;Grün;480;360;05.03.2025;\r\n2025;;Müllabfuhr;Gutschrift;Stadt;-24,50;;;\r\n`
  const before = await dumpStock(s.dataDir)
  const preview = await planOf(s, csv)
  assert.ok(!('writes' in preview))
  assert.deepEqual([preview.ready, preview.summary.create, preview.summary.amountCents], [true, 3, 82050])
  assert.deepEqual(await dumpStock(s.dataDir), before)
  assert.equal((await send(s, '', csv)).status, 400, 'ohne Marke')
  const stale = await send(s, '', csv, undefined, 'x')
  assert.equal(stale.status, 409)
  assert.equal((await jsonOf<{ preview: CostImportPreview }>(stale)).preview.token, preview.token)
  const steps = (await journalOf(s)).length
  assert.equal((await importIt(s, csv)).sentence, '3 Kostenpositionen aus einer Tabelle eingelesen (1 in 2024 und 3 in 2025).')
  const items = await itemsOf(s)
  const parts = items.filter((i) => i.vendor === 'Muster AG')
  assert.deepEqual([items.length, parts.length, parts.reduce((a, i) => a + i.amountCents, 0), new Set(parts.map((i) => i.sourceId)).size, parts[1]?.note], [4, 2, 36500, 1, 'Police 7'])
  const again = await planOf(s, csv)
  assert.deepEqual([again.rows.map((r) => r.kind), again.ready], [['known', 'known', 'known'], false])
  const journal = await journalOf(s)
  assert.equal(journal.length, steps + 1)
  assert.match(journal[0]!.description, /^3 Kostenpositionen aus einer Tabelle eingelesen/)
  await revert(s, journal[0]!.id)
  assert.deepEqual(await itemsOf(s), [])
  assert.match(await (await fetch(`${s.base}/api/import/costs/template`)).text(), /Zeitraum oder Jahr/)
}))

test('#1024 eine eingelesene Position ist dieselbe wie aus dem Formular; der Schlüssel kommt aus dem Vorjahr', () => withServer(async (s) => {
  const [a, b] = [await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 60, participates: true }), await post<Unit>(s, '/api/units', { name: 'OG', areaM2: 40, participates: true })]
  await post(s, '/api/costItems', { period: '2024-01', category: 'Aufzug', description: 'Wartung', amountCents: 100, key: 'custom', customShares: { [a.id]: 70, [b.id]: 30 } })
  await importIt(s, `${HEAD}2025;;Aufzug;Wartung;Lift AG;90,00;40;03.02.2025;Hinweis\r\n`)
  const [, read] = await itemsOf(s)
  await post<CostItem>(s, '/api/costItems', { period: '2025-01', category: 'Aufzug', description: 'Wartung', vendor: 'Lift AG', amountCents: 9000, labor35aCents: 4000, labor35aKind: 'handwerk', key: 'custom', customShares: { [a.id]: 70, [b.id]: 30 }, paidOn: '2025-02-03', note: 'Hinweis' })
  const typed = (await itemsOf(s))[2]
  assert.ok(read && typed)
  assert.deepEqual({ ...read, id: '' }, { ...typed, id: '' })
}))

test('#1024 abgeschlossen sperrt; ein unüblicher Zahlungstag und ein anderer Leistungszeitraum fragen wie im Formular', () => withServer(async (s) => {
  const unit = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 60, participates: true })
  await post<Tenancy>(s, '/api/tenancies', { unitId: unit.id, tenantName: 'Muster', start: '2020-01-01', end: null, persons: 1, prepayments: [{ from: '2020-01', amountCents: 100 }] })
  await post(s, '/api/costItems', { period: '2023-01', category: 'Aufzug', description: 'Wartung', amountCents: 100, key: 'area' })
  const closing = await fetch(`${s.base}/api/settlement/2023/close`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
  assert.ok(closing.ok, await closing.text())
  const csv = `${HEAD}2023;;Aufzug;Nachtrag;;5;;;\r\n01.07.2023-30.06.2024;;Aufzug;Vertrag;;12;;;\r\n2025;;Aufzug;Wartung;;90;;03.02.2035;\r\n`
  const p = await planOf(s, csv)
  assert.deepEqual([p.rows.map((r) => r.kind), p.ready], [['rejected', 'rejected', 'doubt'], false])
  assert.match(p.rows[0]!.notes[0]!, /2023 ist abgeschlossen/)
  assert.match(p.rows[2]!.notes[0]!, /2035/)
  const res = await importIt(s, csv, { values: {}, answers: { 4: 'create' } })
  assert.deepEqual([res.created, res.sentence], [1, 'Eine Kostenposition aus einer Tabelle eingelesen (2025).'])
  assert.match(res.rejected ?? '', /^2 Zeilen lassen sich nicht einlesen\. Zeile 2: Die Abrechnung 2023 ist abgeschlossen.* Zeile 3: Die Abrechnung 2023/)
  const cross = 'Jahr;von;bis;Kostenart;Beschreibung;Betrag\r\n2025;01.01.2024;31.12.2024;Grundsteuer;Bescheid;600\r\n'
  const asked = await planOf(s, cross)
  assert.equal(asked.rows[0]?.kind, 'doubt')
  assert.match(asked.rows[0]!.notes[0]!, /liegt ganz im Abrechnungszeitraum 2024/)
}))

test('#1024 das Objekt kommt aus der Auswahl; Umsatzsteuer nur mit Mietern, die sie zahlen; Heizkosten an der Anlage', () => withServer(async (s) => {
  const [home] = await s.api<Property[]>('/api/properties')
  const own = `?property=${home!.id}`
  await post<Unit>(s, `/api/units${own}`, { name: 'EG', areaM2: 60, participates: true })
  const second = await post<Property>(s, '/api/properties', { name: 'Hauptstr. 1' })
  const query = `?property=${second.id}`
  await importIt(s, 'Objekt;Jahr;Kostenart;Beschreibung;Betrag\r\nHauptstr. 1;2025;Aufzug;Wartung;9\r\n', undefined, query)
  assert.deepEqual([(await itemsOf(s, query)).length, (await itemsOf(s, own)).length], [1, 0])
  assert.equal((await planOf(s, 'Jahr;Kostenart;Beschreibung;Betrag;MwSt\r\n2025;Aufzug;Wartung;9;1,44\r\n', undefined, own)).vat, false)
  const { plant } = await post<{ plant: HeatingPlant }>(s, `/api/heating-plants${own}`, { name: 'Keller', energy: 'gas', method: 'manual' })
  await inDatabase(s, async (db) => { await db.update(heatingPlants).set({ periodStartMonth: 7 }).where(eq(heatingPlants.id, plant.id)) })
  await importIt(s, 'Zeitraum;Rechnungsdatum;Kostenart;Beschreibung;Betrag\r\n2025;15.08.2025;Heizung und Warmwasser;Gas;900\r\n', undefined, own)
  const [gas] = await itemsOf(s, own)
  assert.deepEqual([gas?.heatingPlantId, gas?.period, gas?.taxYear], [plant.id, '2024-07', 2025])
  const again = await planOf(s, 'Zeitraum;Rechnungsdatum;Kostenart;Beschreibung;Betrag\r\n2025;15.08.2025;Heizung und Warmwasser;Gas;900\r\n', undefined, own)
  assert.deepEqual([again.rows[0]?.kind, again.rows[0]?.periods[0]?.label], ['known', '2025'], 'genannt wird die Abrechnung, in der die Rechnung steht')
}))

test('#1024 1.000 Zeilen in vertretbarer Zeit', () => withServer(async (s) => {
  const csv = `${HEAD}${Array.from({ length: 1000 }, (_, i) => `${2016 + (i % 10)};01.0${1 + (i % 9)}.2025;Sonstige Betriebskosten;Posten ${i} x;Firma ${i};${i + 1},00;;;`).join('\r\n')}\r\n`
  const start = performance.now()
  assert.equal((await importIt(s, csv)).created, 1000)
  const again = await planOf(s, csv)
  assert.equal(again.rows.filter((r) => r.kind === 'known').length, 1000)
  assert.ok(performance.now() - start < 30_000, `${Math.round(performance.now() - start)} ms`)
}))
