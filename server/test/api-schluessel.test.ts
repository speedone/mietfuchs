// Schlüssel je Einheit und Objekt (#1198): speichern in der Reihenfolge der Eingabe, Teilrumpf, Ablehnung, Entfernen, Rücksprung.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { startServer } from '../testing/api.ts'
import { newest } from '../testing/revert.ts'
import type { Property, Unit } from '../../shared/types.ts'

test('Schlüssel an Wohnung und Objekt: speichern, Teilrumpf, Ablehnung mit Satz, Entfernen, Zurücksetzen im Verlauf', async () => {
  const s = await startServer()
  try {
    const send = <T>(method: string, route: string, body: unknown) => s.api<T>(route, { method, body: JSON.stringify(body) })
    const [haus] = await s.api<Property[]>('/api/properties')
    if (!haus) assert.fail('kein Objekt')
    assert.equal('lockKeys' in haus, false)
    const og = await send<Unit>('POST', '/api/units', { propertyId: haus.id, name: 'OG', areaM2: 60, participates: true })
    assert.equal('lockKeys' in og, false)
    // Schon beim Anlegen, an beiden
    const first = [{ kind: 'Garage', count: 2 }]
    const dg = await send<Unit>('POST', '/api/units', { propertyId: haus.id, name: 'DG', areaM2: 40, participates: true, lockKeys: first })
    assert.deepEqual((await s.api<Unit[]>(`/api/units?property=${haus.id}`)).find((u) => u.id === dg.id)?.lockKeys, first)
    const neu = await send<Property>('POST', '/api/properties', { name: 'Zweites Haus', lockKeys: first })
    assert.deepEqual((await s.api<Property[]>('/api/properties')).find((p) => p.id === neu.id)?.lockKeys, first)
    const found = await s.api<{ groups: { kind: string; hits: { id: string }[] }[] }>('/api/search?q=Garage')
    assert.deepEqual(found.groups.find((g) => g.kind === 'unit')?.hits.map((h) => h.id), [dg.id], 'die Suche findet die Art')
    const keys = [{ kind: 'Wohnungstür', count: 3 }, { kind: 'Briefkasten', count: 1 }]
    for (const [route, read] of [
      [`/api/units/${og.id}`, async () => (await s.api<Unit[]>(`/api/units?property=${haus.id}`)).find((u) => u.id === og.id)],
      [`/api/properties/${haus.id}`, async () => (await s.api<Property[]>('/api/properties')).find((p) => p.id === haus.id)],
    ] as const) {
      await send('PUT', route, { lockKeys: [{ kind: '  Wohnungstür ', count: 3 }, keys[1]] })
      assert.deepEqual((await read())?.lockKeys, keys)
      await send('PUT', route, { name: 'Neu' })
      assert.deepEqual((await read())?.lockKeys, keys, 'ein Teilrumpf lässt die Schlüssel stehen')
      for (const bad of ['x', [{ kind: '', count: 1 }], [{ kind: '\u200b', count: 1 }], [{ kind: 'Tor', count: 0 }], [{ kind: 'Tor', count: 1.5 }], [{ kind: 'Tor', count: 1 }, { kind: 'tor', count: 2 }], [{ kind: 'x'.repeat(61), count: 1 }]]) {
        const res = await fetch(`${s.base}${route}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ lockKeys: bad }) })
        assert.equal(res.status, 400, JSON.stringify(bad))
        assert.match(String(((await res.json()) as { error: string }).error), /Schlüssel/)
      }
      assert.deepEqual((await read())?.lockKeys, keys)
      await send('PUT', route, { lockKeys: null })
      assert.equal('lockKeys' in ((await read()) ?? {}), false)
      const last = (await newest(s)).id
      const preview = await send<{ token: string }>('POST', `/api/journal/${last}/revert/preview`, { mode: 'including' })
      await send('POST', `/api/journal/${last}/revert`, { mode: 'including', token: preview.token })
      assert.deepEqual((await read())?.lockKeys, keys, 'der Rücksprung bringt sie zurück')
    }
  } finally {
    await s.stop()
  }
})
