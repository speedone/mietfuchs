// Woher eine abgeschlossene Abrechnung von der heutigen Rechnung abweicht (#1373), an einem Bestand, den Mietfuchs 0.29.0
// angelegt und abgeschlossen hat. fixtures/abweichung/0.29.0-mit-verlauf.zip ist dessen `GET /api/backup?journal=1`, am
// 01.03.2026 erzeugt und nie erneuert (wie fixtures/releases): zwei Objekte, beide für 2025 abgeschlossen und versendet.
//   Lindenweg 12:    das Beispiel aus #1367; 0.29.0 rechnet 500 / 250 €, heute 533,33 / 266,67 €. Dazu 200 € Grundsteuer.
//   Gartenstraße 3:  Wohngemeinschaft mit einem Zimmer, das erst leer steht und dann nicht dazugehört (#1368): ein Cent.
// Die Datei liegt im Datenordner statt eingespielt zu werden, wie nach einem Update.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import AdmZip from 'adm-zip'
import { sql } from 'drizzle-orm'
import type { CostItem, Property, Reading, Settlement, SettlementComparison, SupplementPreview, SupplementsAnswer, Unit } from '../../shared/types.ts'
import { inDatabase, removeDataDir, restore, serverRoot, startServerIn, withEnv, type Server } from '../testing/api.ts'
import { house, json, ok, post, separatePlant } from '../testing/dispatchHouse.ts'

const ZIP = path.join(serverRoot, 'test', 'fixtures', 'abweichung', '0.29.0-mit-verlauf.zip')
const WATER = 'Wasser/Abwasser'

// `prepare` ändert die Datei, bevor der Server von heute sie öffnet.
async function updated(work: (s: Server, homes: { main: string; shared: string }) => Promise<void>, prepare?: (dataDir: string) => Promise<void>): Promise<void> {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-abweichung-'))
  new AdmZip(ZIP).extractEntryTo('mietfuchs.sqlite', dataDir)
  // Schon das Öffnen löscht Verlauf, der nach der wirklichen Uhr älter als zwölf Monate ist (`pruneJournal`): Der der Datei ist
  // von eben, sonst kippten die Tests ein Jahr nach ihrer Erzeugung (#1419). Darum an Mietfuchs vorbei.
  const file = new DatabaseSync(path.join(dataDir, 'mietfuchs.sqlite'))
  file.prepare('UPDATE change_groups SET at = ?').run(new Date().toISOString())
  file.close()
  await prepare?.(dataDir)
  const s = await startServerIn(dataDir, { NKA_TEST_TODAY: '2026-06-01' })
  try {
    const list = await s.api<Property[]>('/api/properties')
    const id = (name: string) => list.find((p) => p.name === name)?.id ?? assert.fail(name)
    await work(s, { main: id('Lindenweg 12'), shared: id('Gartenstraße 3') })
  } finally { s.stop(); removeDataDir(dataDir) }
}
const deviationOf = async (s: Server, property: string): Promise<SettlementComparison> => (await s.api<Settlement>(`/api/settlement/2025?property=${property}`)).deviation ?? assert.fail('ohne Vergleich')
const short = (c: SettlementComparison) => c.deviations.map((d) => [d.tenantName, d.differenceCents, d.cause, d.calculationCents])
const itemOf = async (s: Server, property: string, category: string) =>
  (await s.api<CostItem[]>(`/api/costItems?property=${property}`)).find((c) => c.category === category) ?? assert.fail(category)
const raise = async (s: Server, property: string, category: string, amountCents: number) => {
  const item = await itemOf(s, property, category)
  await ok(await json(s, 'PUT', `/api/costItems/${item.id}?property=${property}`, { ...item, amountCents }))
}
// Einen Vorbehalt kennt 0.29.0 nicht; er kommt für die Nachberechnung in den eingefrorenen Stand.
const reserve = (dataDir: string) => inDatabase({ dataDir }, async (db) => {
  await db.run(sql`UPDATE closed_settlements SET settlement = json_set(settlement, '$.reservations', json_array(${WATER}))`)
})

test('#1373: Unter 0.29.0 abgeschlossen, nichts geändert: Der Unterschied kommt allein aus der Rechnung', () => updated(async (s, { main }) => {
  const c = await deviationOf(s, main)
  assert.deepEqual([c.cause, c.versions?.closed], ['calculation', '0.29.0'])
  assert.deepEqual(short(c), [['Adler', -3333, 'calculation', -3333], ['Berger', -1667, 'calculation', -1667]])
}))

test('#1373: Erst danach geänderte Kosten, gelöschte Ablesungen und Fremdes: Der Teil aus der Rechnung bleibt derselbe', () => updated(async (s, { main, shared }) => {
  // Was die Abrechnung nicht berührt, ist kein Grund: das andere Objekt und das nächste Jahr
  await raise(s, shared, WATER, 20000)
  await post(s, `/api/costItems?property=${main}`, { period: '2026-01', category: 'Grundsteuer', description: '', amountCents: 5000, key: 'area' })
  assert.deepEqual([(await deviationOf(s, main)).cause, (await deviationOf(s, shared)).cause], ['calculation', 'both'])

  await raise(s, main, 'Grundsteuer', 24000)
  const both = await deviationOf(s, main)
  assert.equal(both.cause, 'both')
  assert.deepEqual(both.deviations.map((d) => [d.cause, d.calculationCents]), [['both', -3333], ['both', -1667]])
  assert.ok(both.deviations.every((d) => d.differenceCents < (d.calculationCents ?? 0)))

  // Zurück auf den alten Betrag: Es bleibt nur die Rechnung, obwohl der Verlauf Änderungen kennt
  await raise(s, main, 'Grundsteuer', 20000)
  assert.equal((await deviationOf(s, main)).cause, 'calculation')
  // Eine gelöschte Ablesung nimmt der Vergleich ebenso zurück
  const reading = (await s.api<Reading[]>(`/api/readings?property=${main}`)).find((r) => r.value === 100) ?? assert.fail()
  await ok(await json(s, 'DELETE', `/api/readings/${reading.id}`))
  await raise(s, main, 'Grundsteuer', 24000)
  assert.deepEqual((await deviationOf(s, main)).deviations.map((d) => [d.cause, d.calculationCents]), [['both', -3333], ['both', -1667]])
}))

test('#1373: Ein Cent aus dem Runden ist gekennzeichnet, zählt in der Übersicht nicht und ergibt keine Nachberechnung', () => updated(async (s, { shared }) => {
  const c = await deviationOf(s, shared)
  assert.deepEqual(c.deviations.map((d) => [d.differenceCents, d.rounding, d.cause]), [[-1, true, 'calculation']])
  assert.doesNotMatch(await (await fetch(`${s.base}/api/settlement-overview?property=${shared}&period=2025`)).text(), /Die heutige Rechnung ergäbe/)

  const url = `/api/settlement/2025/supplements`
  const q = `?property=${shared}`
  const preview = async () => {
    const res = await json(s, 'POST', `${url}/preview${q}`, { categories: [WATER] })
    await ok(res)
    return await res.json() as SupplementPreview
  }
  const p = await preview()
  assert.equal(p.cause, undefined)
  assert.ok(p.stand.statements.every((x) => x.balanceCents === 0 && x.rows.every((r) => r.differenceCents === 0)))
  assert.match(p.notes.join(' '), /höchstens um einen Cent/)
  // Kommt die Rechnung, zählt der ganze Unterschied, mit dem Cent
  await raise(s, shared, WATER, 20000)
  const real = await preview()
  assert.equal(real.stand.statements.reduce((a, x) => a + x.balanceCents, 0) < -7000, true)
  assert.equal(real.cause?.kind, 'both')
}, reserve))

test('#1373: Neben dem Cent ein neuer Lohnanteil: Die Nachberechnung weist ihn aus', () => updated(async (s, { shared }) => {
  const item = await itemOf(s, shared, WATER)
  await ok(await json(s, 'PUT', `/api/costItems/${item.id}?property=${shared}`, { ...item, labor35aCents: 3000 }))
  const res = await json(s, 'POST', `/api/settlement/2025/supplements/preview?property=${shared}`, { categories: [WATER] })
  await ok(res)
  const p = await res.json() as SupplementPreview
  assert.ok(p.stand.statements.reduce((a, x) => a + x.rows.reduce((b, r) => b + (r.laborDifferenceCents ?? 0), 0), 0) > 2000)
  assert.doesNotMatch(p.notes.join(' '), /höchstens um einen Cent/)
}, reserve))

// `count` Zeilen im Verlauf, wie sie etwa ein eingelesener Kontoauszug hinterlässt
const logRows = (table: string, count: number) => (dataDir: string) => inDatabase({ dataDir }, async (db) => {
  await db.run(sql`INSERT INTO change_groups (at, method, route, description, schema_steps) SELECT ${new Date().toISOString()}, 'POST', '/api/x', 'Test', max(schema_steps) FROM change_groups`)
  await db.run(sql`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${count})
    INSERT INTO change_log (group_id, table_name, row_key, op, after) SELECT (SELECT max(id) FROM change_groups), ${table}, json_object('id', 'x' || i), 'insert', '{}' FROM n`)
})
test('#1373: Ein großer Kontoauszug zählt nicht mit; bei zu vielen Änderungen an den Angaben ist Schluss, und zwar nur einmal', async () => {
  await updated(async (s, { main }) => assert.equal((await deviationOf(s, main)).cause, 'calculation'), logRows('bank_transactions', 20000))
  await updated(async (s, { main }) => {
    const c = await deviationOf(s, main)
    assert.deepEqual([c.cause, c.unknownReason], ['unknown', 'tooManyChanges'])
    // Der Versuch ist gemerkt, auch nach einer Änderung (`replayAt`)
    await inDatabase(s, async (db) => { await db.run(sql`DELETE FROM change_log WHERE row_key LIKE '{"id":"x%'`) })
    await raise(s, main, 'Grundsteuer', 24000)
    assert.equal((await deviationOf(s, main)).cause, 'unknown')
  }, logRows('readings', 20000))
})

test('#1373: Nachberechnung nur aus der Rechnung sagt es; danach zählt, was seit ihr geschah', () => updated(async (s, { main }) => {
  const q = `?property=${main}`
  const url = `/api/settlement/2025/supplements`
  const preview = async () => {
    const res = await json(s, 'POST', `${url}/preview${q}`, { categories: [WATER] })
    await ok(res)
    return await res.json() as SupplementPreview
  }
  assert.deepEqual((await preview()).cause, { kind: 'calculation', calculationCents: -5000 })
  await raise(s, main, WATER, 120000)
  const p = await preview()
  assert.deepEqual(p.cause, { kind: 'both', calculationCents: -5000 })
  assert.equal(p.stand.statements.reduce((a, x) => a + x.balanceCents, 0), -21000)
  await ok(await json(s, 'POST', `${url}${q}`, { categories: [WATER], token: p.token }), 201)
  assert.equal((await s.api<SupplementsAnswer>(`${url}${q}`)).supplements.length, 1)
  assert.deepEqual((await deviationOf(s, main)).deviations, [])
  await raise(s, main, WATER, 110000)
  assert.equal((await preview()).cause?.kind, 'inputs')
  const c = await deviationOf(s, main)
  assert.deepEqual([c.cause, c.deviations.map((d) => d.calculationCents)], ['inputs', [0, 0]])
}, reserve))

test('#1373: Reicht der Verlauf nicht bis zum Abschluss oder passt er nicht, bleibt der Grund offen', async () => {
  await updated(async (s, { main }) => {
    const c = await deviationOf(s, main)
    assert.deepEqual([c.cause, c.deviations[0]?.cause], ['unknown', undefined])
  }, (dataDir) => inDatabase({ dataDir }, async (db) => { await db.run(sql`DELETE FROM change_groups`) }))
  // Am Verlauf vorbei geändert: Die Zeile steht nicht mehr so da, wie der Verlauf sie hinterließ
  await updated(async (s, { main }) => {
    await raise(s, main, 'Grundsteuer', 24000)
    await inDatabase(s, async (db) => { await db.run(sql`UPDATE cost_items SET amount_cents = 25000 WHERE amount_cents = 24000`) })
    assert.equal((await deviationOf(s, main)).cause, 'unknown')
  })
  // Das Backup eingespielt: Der Verlauf hat eine Schranke
  await withEnv({ NKA_TEST_TODAY: '2026-06-01' }, async (s) => {
    await restore(s, fs.readFileSync(ZIP))
    const main = (await s.api<Property[]>('/api/properties')).find((p) => p.name === 'Lindenweg 12') ?? assert.fail()
    assert.equal((await deviationOf(s, main.id)).cause, 'unknown')
  })
})

test('#1373: Mit derselben Version sind es immer die Angaben, und der Bestand bleibt unberührt', () => withEnv({ NKA_TEST_TODAY: '2026-03-01' }, async (s) => {
  const { a, propertyId } = await house(s)
  await ok(await json(s, 'POST', '/api/settlement/2025/close', {}), 201)
  assert.equal((await deviationOf(s, propertyId)).cause, undefined)
  await ok(await json(s, 'PUT', `/api/tenancies/${a.id}`, { ...a, tenantName: 'Adler-Neu', prepayments: [{ from: '2025-01', monthlyCents: 6000 }] }))
  const third = await post<Unit>(s, '/api/units', { name: 'DG', areaM2: 50, participates: true })
  await post(s, '/api/tenancies', { ...a, id: undefined, unitId: third.id, tenantName: 'Neu' })
  // Ein anderer Zeitraum, erst seitdem abgeschlossen und wieder geöffnet, ist zusammen nichts
  await ok(await json(s, 'POST', '/api/settlement/2024/close', {}), 201)
  await ok(await json(s, 'DELETE', '/api/settlement/2024/close'))
  const journal = await inDatabase(s, (db) => db.get<[number]>(sql`SELECT max(id) FROM change_log`))
  const c = await deviationOf(s, propertyId)
  assert.equal(c.cause, 'inputs')
  assert.deepEqual(c.deviations.map((d) => [d.direction, d.cause]).sort(), [['added', 'inputs'], ['tenant', 'inputs'], ['tenant', 'inputs']])
  // Zurückgerollt: kein Eintrag im Verlauf, und die Daten sind die von heute
  assert.deepEqual(await inDatabase(s, (db) => db.get<[number]>(sql`SELECT max(id) FROM change_log`)), journal)
  assert.equal((await s.api<Unit[]>('/api/units')).length, 3)
}))

test('#1373: Ein vorher abgeschlossener Zeitraum desselben Objekts, seitdem wieder geöffnet: nicht feststellbar', () => withEnv({ NKA_TEST_TODAY: '2026-03-01' }, async (s) => {
  const { propertyId } = await house(s)
  await ok(await json(s, 'POST', '/api/settlement/2024/close', {}), 201)
  await ok(await json(s, 'POST', '/api/settlement/2025/close', {}), 201)
  await ok(await json(s, 'DELETE', '/api/settlement/2024/close'))
  await raise(s, propertyId, 'Grundsteuer', 240000)
  assert.equal((await deviationOf(s, propertyId)).cause, 'unknown')
}))

test('#1373: Auch die getrennte Heizkostenabrechnung nennt den Grund', () => withEnv({ NKA_TEST_TODAY: '2026-06-01' }, async (s) => {
  const { propertyId } = await house(s)
  const plant = await separatePlant(s)
  const url = `/api/heating-settlement/${plant.id}/2025-05`
  await ok(await json(s, 'POST', `${url}/close`, {}), 201)
  await raise(s, propertyId, 'Heizung und Warmwasser', 180000)
  const c = (await s.api<Settlement>(url)).deviation ?? assert.fail()
  assert.equal(c.cause, 'inputs')
  assert.ok(c.deviations.length > 0 && c.deviations.every((d) => d.calculationCents === 0))
}))
