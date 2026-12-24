// Wohnungen aus einer Tabelle über die Routen (#1019): Vorschau schreibt nichts, ein Schritt im Verlauf, abgeschlossene Abrechnungen bleiben.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { jsonOf, startServer, type Server } from '../testing/api.ts'
import { dumpStock, journalOf, revert } from '../testing/revert.ts'
import type { UnitImportDecisions, UnitImportPreview } from '../../shared/unitImport.ts'
import type { ImportResult } from '../../shared/tableImport.ts'
import type { Property, Unit } from '../../shared/types.ts'

const post = <T>(s: Server, path: string, body: unknown) => s.api<T>(path, { method: 'POST', body: JSON.stringify(body) })
const send = (s: Server, path: string, csv: string, decisions?: UnitImportDecisions, token?: string) => {
  const fd = new FormData()
  fd.append('table', new Blob([csv], { type: 'text/csv' }), 'wohnungen.csv')
  if (decisions) fd.append('decisions', JSON.stringify(decisions))
  if (token !== undefined) fd.append('token', token)
  return fetch(`${s.base}/api/import/units${path}`, { method: 'POST', body: fd })
}
const ok = async <T>(res: Response) => { assert.equal(res.status, 200, await res.clone().text()); return jsonOf<T>(res) }
const planOf = async (s: Server, csv: string, query = '', decisions?: UnitImportDecisions) => ok<UnitImportPreview>(await send(s, `/plan${query}`, csv, decisions))
const importIt = async (s: Server, csv: string, query = '', decisions?: UnitImportDecisions) => ok<ImportResult>(await send(s, query, csv, decisions, (await planOf(s, csv, query, decisions)).token))
const withServer = async (run: (s: Server) => Promise<void>) => { const s = await startServer(); try { await run(s) } finally { s.stop() } }
const HEAD = 'Wohnung;Etage;Fläche;Art;Nutzung;Zimmer\r\n'

test('#1019 Vorschau schreibt nichts; Anlegen und Ergänzen in einem Schritt mit Rückgängig; wie im Formular', () => withServer(async (s) => {
  const first = await post<Unit>(s, '/api/units', { name: 'EG links', areaM2: 65.5, participates: true, selfUsed: false, notes: 'Bad neu', usageChanges: [{ from: '2020-01-01', usage: 'vermietet' }] })
  const csv = `${HEAD}EG links;EG;68;Wohnung;vermietet;3\r\nOG;1. OG;70,5 m²;Wohnung;vermietet;2\r\nKaputt;;groß;;vermietet;\r\n`
  const fill: UnitImportDecisions = { values: {}, answers: { 2: 'fill' } }
  const before = await dumpStock(s.dataDir)
  const preview = await planOf(s, csv, '', fill)
  assert.deepEqual([preview.ready, preview.summary.create, preview.summary.fill, preview.summary.rejected, 'creates' in preview, 'fills' in preview], [true, 1, 1, 1, false, false])
  assert.deepEqual(await dumpStock(s.dataDir), before)
  assert.equal((await send(s, '', csv)).status, 400)
  assert.equal((await send(s, '', csv, undefined, 'x')).status, 409)
  const steps = (await journalOf(s)).length
  const done = await importIt(s, csv, '', fill)
  assert.deepEqual([done.sentence, done.created], ['Eine Wohnung aus einer Tabelle eingelesen, 1 ergänzt.', 1])
  assert.match(done.rejected ?? '', /Zeile 4: Fläche/)
  const units = await s.api<Unit[]>('/api/units')
  const kept = units.find((u) => u.id === first.id)!
  assert.deepEqual(kept, { ...first, kind: 'wohnung', floor: 'EG', rooms: 3 })
  const made = units.find((u) => u.name === 'OG')!
  const typed = await post<Unit>(s, '/api/units', { name: 'OG', areaM2: 70.5, participates: true, selfUsed: false, kind: 'wohnung', floor: '1. OG', rooms: 2 })
  assert.deepEqual({ ...made, id: '' }, { ...typed, id: '' })
  await s.api(`/api/units/${typed.id}`, { method: 'DELETE' })
  assert.deepEqual((await planOf(s, csv)).rows.map((r) => r.kind), ['known', 'known', 'rejected'])
  const journal = await journalOf(s)
  assert.equal(journal.length, steps + 3)
  await revert(s, journal.find((j) => /aus einer Tabelle/.test(j.description))!.id)
  assert.deepEqual(await s.api<Unit[]>('/api/units'), [first])
  assert.match(await (await fetch(`${s.base}/api/import/units/template`)).text(), /Fläche/)
}))

test('#1019 das Objekt kommt aus der Auswahl; eine abgeschlossene Abrechnung bleibt, wie sie ist', () => withServer(async (s) => {
  const [home] = await s.api<Property[]>('/api/properties')
  const query = `?property=${home!.id}`
  const unit = await post<Unit>(s, `/api/units${query}`, { name: 'EG', areaM2: 50, participates: true })
  await post(s, `/api/tenancies${query}`, { unitId: unit.id, tenantName: 'Erika Muster', start: '2020-01-01', end: null, persons: 1, prepayments: [{ from: '2020-01', monthlyCents: 10000 }] })
  await post(s, `/api/costItems${query}`, { year: 2024, category: 'Grundsteuer', description: 'Bescheid', amountCents: 60000, key: 'area' })
  type Settlement = { statements: { tenancyId: string; costTotalCents?: number }[] }
  const settled = () => s.api<Settlement>(`/api/settlement/2024${query}`)
  await post(s, `/api/settlement/2024/close${query}`, {})
  const before = (await settled()).statements
  assert.equal(before.length, 1)
  const second = await post<Property>(s, '/api/properties', { name: 'Haus B' })
  await importIt(s, `Objekt;${HEAD}Haus B;EG;;90;;vermietet;\r\n`, `?property=${second.id}`)
  assert.deepEqual([(await s.api<Unit[]>(`/api/units?property=${second.id}`)).length, (await s.api<Unit[]>(`/api/units${query}`)).length], [1, 1])
  await importIt(s, `${HEAD}OG;;50;;vermietet;\r\n`, query)
  assert.equal((await s.api<Unit[]>(`/api/units${query}`)).length, 2)
  assert.deepEqual((await settled()).statements, before)
}))
