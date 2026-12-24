// Freie Briefe (#1226) über die Schnittstelle: Vorlagen und Ablage in den Unterlagen.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { FreeLetterContent, FreeLetterTemplate, Property, StoredDocument, Tenancy, Unit } from '../../shared/types.ts'
import { errorFrom, startServerIn, type Server } from '../testing/api.ts'
import { journalOf } from '../testing/revert.ts'

const send = (s: Server, method: string, url: string, body?: unknown) =>
  fetch(`${s.base}${url}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
const post = <T>(s: Server, url: string, body: unknown) => s.api<T>(url, { method: 'POST', body: JSON.stringify(body) })
const TEXTS = { subject: 'Schornsteinfeger', salutation: '{Anrede}', body: 'er kommt in {Wohnung}.', greeting: 'Viele Grüße' }
const content = (body: string): FreeLetterContent => ({
  head: { sender: 'Max', senderAddress: '', returnLine: '', recipient: ['Becker', 'Lindenweg 12'], info: [{ label: null, value: '24.12.2026' }] },
  subject: 'Schornsteinfeger', salutation: 'Guten Tag Becker,', body, greeting: 'Viele Grüße', signature: 'Max',
})

test('#1226 Vorlagen und Ablage', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-'))
  const s = await startServerIn(dataDir, {})
  try {
    const t1 = await post<FreeLetterTemplate>(s, '/api/letter-templates', { audience: 'tenant', name: 'Termin', ...TEXTS })
    const twice = await send(s, 'POST', '/api/letter-templates', { audience: 'tenant', name: ' termin ', ...TEXTS })
    assert.equal(twice.status, 409)
    assert.match(await errorFrom(twice), /Eine Vorlage „Termin“ gibt es schon/)
    // Je Empfängerart eigene Namen
    assert.equal((await send(s, 'POST', '/api/letter-templates', { audience: 'contractor', name: 'Termin', ...TEXTS, body: 'Hallo' })).status, 201)
    const bad = await send(s, 'PUT', `/api/letter-templates/${t1.id}`, { ...t1, body: 'Hallo {Mieter}' })
    assert.equal(bad.status, 400)
    assert.match(await errorFrom(bad), /Text: Den Platzhalter \{Mieter\} gibt es nicht/)
    assert.equal((await send(s, 'PUT', `/api/letter-templates/${t1.id}`, { ...t1, name: 'Termin 2' })).status, 200)
    assert.deepEqual((await s.api<FreeLetterTemplate[]>('/api/letter-templates')).map((t) => t.name).sort(), ['Termin', 'Termin 2'])
    assert.equal((await send(s, 'DELETE', `/api/letter-templates/${t1.id}`)).status, 200)
    assert.equal((await send(s, 'DELETE', `/api/letter-templates/${t1.id}`)).status, 404)

    const p = await post<Property>(s, '/api/properties', { name: 'Haus', kind: 'mfh', address: 'Lindenweg 12, 12345 Musterstadt' })
    const u = await post<Unit>(s, `/api/units?property=${p.id}`, { name: 'EG', areaM2: 60, participates: true })
    const t = await post<Tenancy>(s, `/api/tenancies?property=${p.id}`, { unitId: u.id, tenantName: 'Becker', persons: 2, personHistory: [], start: '2020-01-01', end: null, prepayments: [], prepaymentOverrides: {} })
    const letter = { tenancyId: t.id, date: '2026-12-24', content: content('er kommt.') }
    const { documents: [first] } = await post<{ documents: string[] }>(s, '/api/letters', { letters: [letter] })
    // Ein zweiter Druck desselben Briefs am selben Tag ist kein zweiter Eintrag, ein geänderter schon
    assert.deepEqual((await post<{ documents: string[] }>(s, '/api/letters', { letters: [letter] })).documents, [first])
    assert.notEqual((await post<{ documents: string[] }>(s, '/api/letters', { letters: [{ ...letter, content: content('er kommt doch nicht.') }] })).documents[0], first)
    // Alles oder nichts: ein unbekanntes Mietverhältnis verwirft den ganzen Lauf
    const mixed = await send(s, 'POST', '/api/letters', { letters: [{ ...letter, content: content('neu') }, { ...letter, tenancyId: 'gibt-es-nicht', content: content('neu') }] })
    assert.ok(mixed.status >= 400 && mixed.status < 500, String(mixed.status))
    const docs = await s.api<StoredDocument[]>(`/api/documents?tenancy=${t.id}&property=${p.id}`)
    assert.equal(docs.length, 2)
    const filed = docs.find((d) => d.id === first)
    assert.deepEqual([filed?.kind, filed?.title, filed?.file, filed?.inTaxZip, filed?.date], ['schreiben', 'Brief: Schornsteinfeger', null, false, '2026-12-24'])
    assert.deepEqual(await s.api(`/api/documents/${first}/letter`), letter.content)
    assert.equal((await send(s, 'DELETE', `/api/documents/${first}?confirm=1&property=${p.id}`)).status, 200)
    assert.equal((await fetch(`${s.base}/api/documents/${first}/letter`)).status, 404)
    const titles = (await journalOf(s)).map((e) => e.title)
    for (const title of ['Briefvorlage gespeichert', 'Briefvorlage geändert', 'Briefvorlage gelöscht', 'Brief in den Unterlagen abgelegt']) assert.ok(titles.some((t) => t.startsWith(title)), titles.join(' | '))
  } finally {
    s.stop()
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
})
