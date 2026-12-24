// Freie Briefe (#1226) über die Schnittstelle: Vorlagen und Ablage in den Unterlagen.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { FiledLetterRef, FreeLetterContent, FreeLetterTemplate, Property, StoredDocument, Tenancy, Unit } from '../../shared/types.ts'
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
    const texts = TEXTS
    const letter = { tenancyId: t.id, date: '2026-12-24', content: content('er kommt.') }
    const { documents: [first] } = await post<{ documents: string[] }>(s, '/api/letters', { letters: [letter] })
    // Ein zweiter Druck desselben Briefs am selben Tag ist kein zweiter Eintrag; bei geändertem Text fragt Mietfuchs
    assert.deepEqual((await post<{ documents: string[] }>(s, '/api/letters', { letters: [letter] })).documents, [first])
    const changed = { letters: [{ ...letter, content: content('er kommt doch nicht.') }], texts }
    const asked = await send(s, 'POST', '/api/letters', changed)
    assert.equal(asked.status, 409)
    assert.equal((await asked.json() as { question?: string }).question, 'sameLetter')
    const second = (await post<{ documents: string[] }>(s, '/api/letters', { ...changed, same: 'add' })).documents[0]
    assert.notEqual(second, first)
    const fixed = { letters: [{ ...letter, content: content('er kommt am Montag.') }], texts, same: 'replace' }
    assert.deepEqual((await post<{ documents: string[] }>(s, '/api/letters', fixed)).documents, [second])
    assert.deepEqual(await s.api(`/api/documents/${second}/letter`), { ...content('er kommt am Montag.'), texts })
    // Ausgangstext ist nur, was seinen Text mit Platzhaltern hat und noch am Mietverhältnis hängt
    const offered = async () => (await s.api<FiledLetterRef[]>(`/api/letters?tenancy=${t.id}`)).map((d) => d.id)
    assert.deepEqual(await offered(), [second])
    assert.equal((await send(s, 'POST', '/api/letters', { letters: [letter], texts: { ...texts, body: '{Mieter}' } })).status, 400)
    assert.deepEqual(await s.api('/api/letters/tenant-names'), ['Becker'])
    const long = await send(s, 'POST', '/api/letters', { letters: [letter], texts: { ...texts, body: 'a'.repeat(10001) } })
    assert.equal(long.status, 400)
    assert.match(await errorFrom(long), /^Text: Bitte fassen Sie den Text kürzer \(höchstens 10\.000 Zeichen\)/)
    // Alles oder nichts: ein unbekanntes Mietverhältnis verwirft den ganzen Lauf
    const mixed = await send(s, 'POST', '/api/letters', { letters: [{ ...letter, content: { ...content('neu'), subject: 'Neu' } }, { ...letter, tenancyId: 'gibt-es-nicht', content: content('neu') }] })
    assert.ok(mixed.status >= 400 && mixed.status < 500, String(mixed.status))
    const docs = await s.api<StoredDocument[]>(`/api/documents?tenancy=${t.id}&property=${p.id}`)
    assert.equal(docs.length, 2)
    const filed = docs.find((d) => d.id === first)
    assert.deepEqual([filed?.kind, filed?.title, filed?.file, filed?.inTaxZip, filed?.date], ['schreiben', 'Brief: Schornsteinfeger', null, false, '2026-12-24'])
    assert.deepEqual(await s.api(`/api/documents/${first}/letter`), { ...letter.content, texts: null })
    assert.equal((await send(s, 'PUT', `/api/documents/${second}?property=${p.id}`, { ...docs.find((d) => d.id === second), propertyId: p.id, tenancyId: null, unitId: null })).status, 200)
    assert.deepEqual(await offered(), [], 'umgehängt')
    assert.equal((await send(s, 'DELETE', `/api/documents/${first}?confirm=1&property=${p.id}`)).status, 200)
    assert.equal((await fetch(`${s.base}/api/documents/${first}/letter`)).status, 404)
    const titles = (await journalOf(s)).map((e) => e.title)
    for (const title of ['Briefvorlage gespeichert', 'Briefvorlage geändert', 'Briefvorlage gelöscht', 'Brief in den Unterlagen abgelegt']) assert.ok(titles.some((t) => t.startsWith(title)), titles.join(' | '))
  } finally {
    s.stop()
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
})

test('#1227 ein großer Lauf: 500 Briefe zu 10.000 Zeichen mit Umlauten werden abgelegt; darüber ein verständlicher Satz', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-'))
  const s = await startServerIn(dataDir, {})
  try {
    const p = await post<Property>(s, '/api/properties', { name: 'Haus', kind: 'mfh', address: '' })
    const u = await post<Unit>(s, `/api/units?property=${p.id}`, { name: 'EG', areaM2: 60, participates: true })
    const t = await post<Tenancy>(s, `/api/tenancies?property=${p.id}`, { unitId: u.id, tenantName: 'Becker', persons: 1, personHistory: [], start: '2020-01-01', end: null, prepayments: [], prepaymentOverrides: {} })
    const letters = (n: number, body: string) => Array.from({ length: n }, (_, k) => ({ tenancyId: t.id, date: '2026-12-24', content: { ...content(body), subject: `Brief ${k}` } }))
    const done = await send(s, 'POST', '/api/letters', { letters: letters(500, 'ä'.repeat(10000)), texts: TEXTS })
    assert.equal(done.status, 201)
    assert.equal(new Set((await done.json() as { documents: string[] }).documents).size, 500)
    const many = await send(s, 'POST', '/api/letters', { letters: letters(501, 'kurz') })
    assert.equal(many.status, 400)
    assert.match(await errorFrom(many), /höchstens 500 Briefe auf einmal/)
    const huge = await send(s, 'POST', '/api/letters', { letters: letters(500, 'ä'.repeat(25000)) })
    assert.equal(huge.status, 413)
    assert.match(await errorFrom(huge), /in mehreren Durchgängen/)
  } finally {
    s.stop()
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
})
