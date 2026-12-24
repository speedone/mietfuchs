// Vorlagen eigener Texte in Zahlungserinnerungen und im Schreiben zur Forderung (#1225) über die Schnittstelle.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Property } from '../../shared/types.ts'
import type { DemandLetterTemplates } from '../../shared/demandLetterTexts.ts'
import { errorFrom, startServerIn, type Server } from '../testing/api.ts'
import { journalOf } from '../testing/revert.ts'

const send = (s: Server, method: string, url: string, body: unknown) =>
  fetch(`${s.base}${url}`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

test('#1225 Vorlage für alle Objekte und je Objekt, je Art getrennt; ein unbekannter Platzhalter wird abgelehnt', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-'))
  const s = await startServerIn(dataDir, {})
  try {
    const make = (name: string) => s.api<Property>('/api/properties', { method: 'POST', body: JSON.stringify({ name, kind: 'mfh', address: 'Lindenweg 12, 12345 Musterstadt' }) })
    const [a, b] = [await make('Haus A'), await make('Haus B')]
    const read = (kind: string, p: Property) => s.api<DemandLetterTemplates>(`/api/demand-letter-texts/${kind}?property=${p.id}`)
    const empty = await read('claimStatement', a)
    assert.deepEqual([empty.installation, empty.property], [{}, {}])
    const bad = await send(s, 'PUT', '/api/demand-letter-texts/claimStatement', { texts: { greeting: 'Gruß', intro: 'Hallo {Name}' } })
    assert.equal(bad.status, 400)
    assert.match(await errorFrom(bad), /Einleitung: Den Platzhalter \{Name\} gibt es nicht/)
    assert.deepEqual(await read('claimStatement', a), empty, 'nichts halb gespeichert')
    const purpose = await send(s, 'PUT', `/api/properties/${a.id}/demand-letter-texts/claimStatement`, { texts: { purpose: 'Kaution {Mieter}' } })
    assert.match(await errorFrom(purpose), /ohne das Wort „Kaution“/)
    assert.equal((await send(s, 'PUT', '/api/demand-letter-texts/mahnung', { texts: {} })).status, 404)
    assert.equal((await send(s, 'PUT', '/api/properties/gibt-es-nicht/demand-letter-texts/claimStatement', { texts: {} })).status, 404)

    assert.equal((await send(s, 'PUT', '/api/demand-letter-texts/claimStatement', { texts: { greeting: 'Viele Grüße', intro: 'Guten Tag {Mieter}.' } })).status, 200)
    assert.equal((await send(s, 'PUT', `/api/properties/${a.id}/demand-letter-texts/claimStatement`, { texts: { greeting: 'Herzliche Grüße', closing: '' } })).status, 200)
    assert.deepEqual(await read('claimStatement', a), { ...empty, installation: { greeting: 'Viele Grüße', intro: 'Guten Tag {Mieter}.' }, property: { greeting: 'Herzliche Grüße', closing: '' } })
    assert.deepEqual((await read('claimStatement', b)).property, {})
    assert.deepEqual((await read('claimReminder', a)).installation, {})
    assert.equal((await send(s, 'PUT', `/api/properties/${a.id}/demand-letter-texts/claimStatement`, { texts: { greeting: null } })).status, 200)
    assert.deepEqual((await read('claimStatement', a)).property, { closing: '' })
    const titles = (await journalOf(s)).map((e) => e.title)
    assert.ok(titles.includes('Texte eines Schreibens an Mieter geändert') && titles.includes('Texte eines Schreibens an Mieter für das Objekt geändert'), titles.join(' | '))
  } finally {
    s.stop()
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
})
