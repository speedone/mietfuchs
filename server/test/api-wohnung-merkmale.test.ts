// Integrationstests: Merkmale der Wohnung (#1156). Freie Begriffe an der Einheit ohne eigene Bedeutung und ohne Einfluss
// auf Geld. Gleich sind Groß- und Kleinschreibung, Leerzeichen am Rand und mehrfache Leerzeichen; die Schreibweise der
// ersten Verwendung gilt über alle Objekte. „Merkmale verwalten“ benennt um, führt zusammen und löscht in einem Schritt,
// den der Verlauf zurücknimmt.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Property, Tenancy, Unit, UnitFeatureCount } from '../../shared/types.ts'
import { cleanFeature, featureKey, FEATURE_MAX_LENGTH, FEATURES_PER_UNIT } from '../../shared/unitFeatures.ts'
import { archive, databaseOfV080, errorFrom, jsonOf, postJson, putJson, restore, startServer, withProperties, type Server } from '../testing/api.ts'
import { dumpStock, journalOf, newest, revert } from '../testing/revert.ts'

const create = async (s: Server, name: string, features: unknown, property = 'objekt-1'): Promise<Unit> => {
  const res = await postJson(s, `/api/units?property=${property}`, { propertyId: property, name, areaM2: 50, participates: true, features })
  assert.equal(res.status, 201)
  return jsonOf<Unit>(res)
}
const terms = (s: Server) => s.api<UnitFeatureCount[]>('/api/unit-features')
const featuresOf = async (s: Server, id: string, property = 'objekt-1') => (await s.api<Unit[]>(`/api/units?property=${property}`)).find((u) => u.id === id)?.features

test('Merkmale: der Schlüssel eines Begriffs', () => {
  assert.equal(featureKey('  Große   Küche '), featureKey('große küche'))
  assert.equal(featureKey('Bu\u0308gelzimmer'), featureKey('Bügelzimmer'), 'zusammengesetzte Umlaute sind dieselben')
  assert.notEqual(featureKey('Balkon'), featureKey('Balkone'))
  // Kommt beim Kopieren aus Webseiten und Textprogrammen mit und ist nicht zu sehen
  for (const same of ['Bal\u200bkon', 'Bal\u00adkon', '\ufeffBalkon', 'Balkon\u0000']) assert.equal(cleanFeature(same), 'Balkon', JSON.stringify(same))
  assert.equal(cleanFeature('Große\tKüche\r\nneu'), 'Große Küche neu')
  assert.equal(cleanFeature('Bu\u200b\u0308gelzimmer'), 'Bügelzimmer')
})

test('Merkmale: Schreibweise der ersten Verwendung über alle Objekte, Teilrumpf lässt stehen, leer oder null entfernt', async () => {
  await withProperties(async (s, b) => {
    const eg = await create(s, 'EG', [' Einbauküche ', 'balkon', 'BALKON'])
    assert.deepEqual(eg.features, ['balkon', 'Einbauküche'], 'getrimmt, einmal, nach Namen')
    const other = await create(s, 'OG', ['Balkon', 'EINBAUKÜCHE', 'große  Küche'], b.id)
    assert.deepEqual(other.features, ['balkon', 'Einbauküche', 'große Küche'])
    const plain = await create(s, 'Garage', undefined)
    assert.equal('features' in plain, false, 'ohne Angabe fehlt das Feld')
    assert.deepEqual(await terms(s), [{ name: 'balkon', units: 2 }, { name: 'Einbauküche', units: 2 }, { name: 'große Küche', units: 1 }])

    assert.equal((await putJson(s, `/api/units/${eg.id}?property=objekt-1`, { name: 'EG links' })).status, 200)
    assert.deepEqual(await featuresOf(s, eg.id), ['balkon', 'Einbauküche'])
    assert.equal((await putJson(s, `/api/units/${eg.id}?property=objekt-1`, { features: null })).status, 200)
    assert.equal(await featuresOf(s, eg.id), undefined)
    assert.equal((await putJson(s, `/api/units/${other.id}?property=${b.id}`, { features: [] })).status, 200)
    assert.deepEqual(await terms(s), [], 'ein Begriff ohne Wohnung ist weg')
  })
})

test('Merkmale: zu lang, zu viele, mit Komma oder kein Text ist eine 400 mit Satz, gespeichert wird nichts', async () => {
  const s = await startServer()
  try {
    const u = await create(s, 'EG', ['Balkon'])
    const put = async (features: unknown) => {
      const res = await putJson(s, `/api/units/${u.id}`, { features })
      assert.equal(res.status, 400, JSON.stringify(features).slice(0, 60))
      return errorFrom(res)
    }
    assert.match(await put(['x'.repeat(FEATURE_MAX_LENGTH + 1)]), /höchstens 40 Zeichen/)
    assert.match(await put(Array.from({ length: FEATURES_PER_UNIT + 1 }, (_, i) => `Merkmal ${i}`)), /höchstens 30 Merkmale/)
    assert.match(await put(['Bad, Küche']), /Komma/)
    assert.match(await put(['Keller', '\u200b\u0000']), /braucht einen Namen/)
    assert.match(await put([42]), /Merkmale/)
    assert.match(await put('Balkon'), /Merkmale/)
    assert.deepEqual(await featuresOf(s, u.id), ['Balkon'])
    // Leere Einträge zählen nicht, dieselben nur einmal
    assert.equal((await putJson(s, `/api/units/${u.id}`, { features: ['', '  ', ...Array.from({ length: 40 }, () => 'Keller')] })).status, 200)
    assert.deepEqual(await featuresOf(s, u.id), ['Keller'])
  } finally {
    s.stop()
  }
})

test('Merkmale verwalten: umbenennen wirkt über alle Objekte in einem Eintrag, der Verlauf nimmt es zurück', async () => {
  await withProperties(async (s, b) => {
    const eg = await create(s, 'EG', ['Balkon', 'Keller'])
    const og = await create(s, 'OG', ['balkon'], b.id)
    const before = await dumpStock(s.dataDir)
    const res = await postJson(s, '/api/unit-features/rename', { from: 'BALKON', to: ' Loggia ' })
    assert.equal(res.status, 200)
    const done = await jsonOf<{ name: string; units: number; merged: boolean; groupId: number }>(res)
    assert.deepEqual({ name: done.name, units: done.units, merged: done.merged }, { name: 'Loggia', units: 2, merged: false })
    assert.deepEqual(await featuresOf(s, eg.id), ['Keller', 'Loggia'])
    assert.deepEqual(await featuresOf(s, og.id, b.id), ['Loggia'])
    const top = await newest(s)
    assert.equal(top.id, done.groupId)
    assert.match(top.description, /„Balkon“.*„Loggia“/)
    await revert(s, top.id)
    assert.deepEqual(await dumpStock(s.dataDir), before)
    // Nur die Schreibweise ändern ist kein Zusammenführen
    const spelling = await postJson(s, '/api/unit-features/rename', { from: 'Balkon', to: 'BALKON' })
    assert.equal(spelling.status, 200)
    assert.deepEqual(await terms(s), [{ name: 'BALKON', units: 2 }, { name: 'Keller', units: 1 }])
  })
})

test('Merkmale verwalten: derselbe Name schreibt nichts und gibt keine Nummer für „Rückgängig“ heraus', async () => {
  const s = await startServer()
  try {
    await create(s, 'EG', ['Balkon'])
    const count = (await journalOf(s)).length
    const res = await postJson(s, '/api/unit-features/rename', { from: 'balkon', to: ' Balkon ' })
    assert.equal(res.status, 200)
    // Die Nummer gehörte sonst der nächsten, fremden Änderung, und „Rückgängig“ nähme sie zurück
    assert.deepEqual(await jsonOf<unknown>(res), { name: 'Balkon', units: 1, merged: false, groupId: null })
    assert.equal((await journalOf(s)).length, count)
  } finally {
    s.stop()
  }
})

test('Merkmale verwalten: auf einen vorhandenen Begriff umbenennen fragt nach und führt dann zusammen', async () => {
  const s = await startServer()
  try {
    const both = await create(s, 'EG', ['Wanne', 'Badewanne'])
    const one = await create(s, 'OG', ['Wanne'])
    await create(s, 'DG', ['Badewanne'])
    const count = (await journalOf(s)).length
    const ask = await postJson(s, '/api/unit-features/rename', { from: 'Wanne', to: 'badewanne' })
    assert.equal(ask.status, 409)
    const body = await jsonOf<{ error: string; question?: string }>(ask)
    assert.equal(body.question, 'mergeFeature')
    assert.match(body.error, /„Badewanne“/)
    assert.deepEqual(await featuresOf(s, one.id), ['Wanne'], 'die Rückfrage schreibt nichts')
    assert.equal((await journalOf(s)).length, count)
    const before = await dumpStock(s.dataDir)
    const done = await postJson(s, '/api/unit-features/rename', { from: 'Wanne', to: 'badewanne', merge: true })
    assert.equal(done.status, 200)
    assert.deepEqual(await featuresOf(s, both.id), ['Badewanne'])
    assert.deepEqual(await featuresOf(s, one.id), ['Badewanne'])
    assert.deepEqual(await terms(s), [{ name: 'Badewanne', units: 3 }])
    assert.match((await newest(s)).description, /zusammengeführt/)
    await revert(s, (await newest(s)).id)
    assert.deepEqual(await dumpStock(s.dataDir), before)
  } finally {
    s.stop()
  }
})

test('Merkmale verwalten: löschen, unbekannter Begriff, ungültiger Name', async () => {
  const s = await startServer()
  try {
    const eg = await create(s, 'EG', ['Balkon', 'Keller'])
    await create(s, 'OG', ['Keller'])
    const before = await dumpStock(s.dataDir)
    const gone = await postJson(s, '/api/unit-features/delete', { name: 'keller' })
    assert.equal(gone.status, 200)
    assert.equal((await jsonOf<{ units: number }>(gone)).units, 2)
    assert.deepEqual(await featuresOf(s, eg.id), ['Balkon'])
    await revert(s, (await newest(s)).id)
    assert.deepEqual(await dumpStock(s.dataDir), before)
    assert.equal((await postJson(s, '/api/unit-features/delete', { name: 'Sauna' })).status, 404)
    assert.equal((await postJson(s, '/api/unit-features/rename', { from: 'Sauna', to: 'Pool' })).status, 404)
    for (const to of ['', '   ', 'a,b', 'x'.repeat(41), null, 5]) assert.equal((await postJson(s, '/api/unit-features/rename', { from: 'Balkon', to })).status, 400, String(to))
    assert.deepEqual(await dumpStock(s.dataDir), before)
  } finally {
    s.stop()
  }
})

test('Merkmale: im Backup erhalten; ältere Backups kommen ohne an', async () => {
  const s = await startServer()
  try {
    const u = await create(s, 'EG', ['Balkon', 'Keller'])
    const backup = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
    assert.equal((await putJson(s, `/api/units/${u.id}`, { features: ['Sauna'] })).status, 200)
    const back = await restore(s, backup)
    assert.equal(back.status, 200, JSON.stringify(back.body))
    assert.deepEqual(await featuresOf(s, u.id), ['Balkon', 'Keller'])
    const json = await restore(s, archive({}, { units: [{ id: 'u1', name: 'EG', areaM2: 50, participates: true }], tenancies: [], costItems: [], meters: [], readings: [], payments: [], settings: {} }))
    assert.equal(json.status, 200, JSON.stringify(json.body))
    assert.equal('features' in ((await s.api<Unit[]>('/api/units'))[0] ?? {}), false)
    assert.deepEqual(await terms(s), [])
    const old = await restore(s, archive({ 'mietfuchs.sqlite': await databaseOfV080(2025) }, null))
    assert.equal(old.status, 200, JSON.stringify(old.body))
    assert.deepEqual(await terms(s), [])
  } finally {
    s.stop()
  }
})

test('Merkmale: beim Verschieben der Wohnung und beim Mieterwechsel bleiben sie, mit der Wohnung gehen sie; die Suche findet sie', async () => {
  await withProperties(async (s, b: Property) => {
    const u = await create(s, 'EG', ['Kaminofen'])
    const t = await jsonOf<Tenancy>(await postJson(s, '/api/tenancies?property=objekt-1', { unitId: u.id, tenantName: 'Becker', persons: 1, start: '2025-01-01', end: null, personHistory: [], prepayments: [], prepaymentOverrides: {}, baseRents: [] }))
    const change = await postJson(s, `/api/tenancies/${t.id}/change?property=objekt-1`, { end: '2025-06-30', readings: [], newTenancy: { tenantName: 'Klein', persons: 1, personHistory: [], start: '2025-07-01', baseRents: [{ from: '2025-07', monthlyCents: 50000 }], prepayments: [], prepaymentOverrides: {} } })
    assert.equal(change.status, 200, await change.clone().text())
    assert.deepEqual(await featuresOf(s, u.id), ['Kaminofen'])
    assert.equal((await putJson(s, `/api/units/${u.id}?property=objekt-1`, { propertyId: b.id })).status, 200)
    assert.deepEqual(await featuresOf(s, u.id, b.id), ['Kaminofen'])
    const found = JSON.stringify(await s.api<unknown>('/api/search?q=kaminofen'))
    assert.ok(found.includes(u.id), found)
    assert.equal((await fetch(`${s.base}/api/units/${u.id}?property=${b.id}`, { method: 'DELETE' })).status, 200)
    assert.deepEqual(await terms(s), [])
  })
})

test('Merkmale: ändern die Abrechnung nicht', async () => {
  const s = await startServer()
  try {
    const u = await create(s, 'EG', undefined)
    await postJson(s, '/api/tenancies', { unitId: u.id, tenantName: 'Becker', persons: 1, start: '2025-01-01', end: null, personHistory: [], prepayments: [{ from: '2025-01', monthlyCents: 10000 }], prepaymentOverrides: {}, baseRents: [] })
    await postJson(s, '/api/costItems', { period: '2025', category: 'Grundsteuer', description: 'Bescheid', amountCents: 60000, key: 'area' })
    const read = () => s.api<unknown>('/api/settlement/2025')
    const before = await read()
    assert.equal((await putJson(s, `/api/units/${u.id}`, { features: ['Aufzug', 'Balkon'] })).status, 200)
    assert.deepEqual(await read(), before)
  } finally {
    s.stop()
  }
})
