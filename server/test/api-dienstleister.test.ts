// Dienstleister (#901) über die Schnittstelle: Verzeichnis, Vorschläge, neuer Name an Arbeiten und Schäden, Suche.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Contractor, ContractorList, CostItem, Damage, Property, StoredDocument, WorkEntry } from '../../shared/types.ts'
import type { SearchResponse } from '../../shared/search.ts'
import { errorFrom, startServerIn, type Server } from '../testing/api.ts'

const send = (s: Server, method: string, url: string, body?: unknown) =>
  fetch(`${s.base}${url}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
const post = <T>(s: Server, url: string, body: unknown) => s.api<T>(url, { method: 'POST', body: JSON.stringify(body) })

test('#901 Dienstleister: nur der Name ist Pflicht, Vorschläge aus dem Bestand, ein neuer Name zieht mit', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-'))
  const s = await startServerIn(dataDir, {})
  try {
    const p = await post<Property>(s, '/api/properties', { name: 'Haus', kind: 'mfh', address: '' })
    const work = await post<WorkEntry>(s, `/api/works?property=${p.id}`, { kind: 'repair', doneOn: '2025-05-02', contractor: 'Glaserei Klar' })
    const damage = await post<Damage>(s, `/api/damages?property=${p.id}`, { title: 'Scheibe', noticedOn: '2025-05-01', contractor: 'glaserei  klar' })
    assert.equal(damage.contractor, 'glaserei  klar')
    const cost = await post<CostItem>(s, `/api/costItems?property=${p.id}`, { period: '2025-01', category: 'Wasserversorgung', description: '', amountCents: 1000, key: 'area', vendor: 'Stadtwerke' })
    assert.deepEqual(await s.api<ContractorList>('/api/contractors'), { contractors: [], suggestions: ['Glaserei Klar', 'Stadtwerke'] })

    const c = await post<Contractor>(s, '/api/contractors', { name: ' Glaserei  Klar ', phone: '01234 5678', customerNumber: 'K-77', note: '' })
    assert.deepEqual(c, { id: c.id, name: 'Glaserei Klar', trade: null, contactPerson: null, address: null, phone: '01234 5678', emergencyPhone: null, email: null, customerNumber: 'K-77', note: null })
    assert.deepEqual((await s.api<ContractorList>('/api/contractors')).suggestions, ['Stadtwerke'])
    const twice = await send(s, 'POST', '/api/contractors', { name: 'GLASEREI KLAR' })
    assert.equal(twice.status, 400)
    assert.match(await errorFrom(twice), /„Glaserei Klar“ gibt es schon/)
    assert.match(await errorFrom(await send(s, 'POST', '/api/contractors', { name: '  ' })), /Bitte geben Sie den Namen an/)
    assert.match(await errorFrom(await send(s, 'POST', '/api/contractors', { name: 'x'.repeat(121) })), /Höchstens 120 Zeichen/)

    const found = await s.api<SearchResponse>('/api/search?q=k-77')
    assert.deepEqual(found.groups.map((g) => [g.kind, g.hits[0]?.title]), [['contractor', 'Glaserei Klar']])

    // Ein anderes Fenster hat inzwischen gespeichert
    assert.equal((await send(s, 'PUT', `/api/contractors/${c.id}`, { trade: 'Glas', ifUnchanged: { ...c, phone: 'alt' } })).status, 409)
    const next = await s.api<Contractor>(`/api/contractors/${c.id}`, { method: 'PUT', body: JSON.stringify({ name: 'Glaserei Klar GmbH' }) })
    assert.equal(next.phone, '01234 5678')
    assert.equal((await s.api<WorkEntry[]>(`/api/works?property=${p.id}`)).find((w) => w.id === work.id)?.contractor, 'Glaserei Klar GmbH')
    assert.equal((await s.api<Damage[]>(`/api/damages?property=${p.id}`)).find((d) => d.id === damage.id)?.contractor, 'Glaserei Klar GmbH')
    // Der Rechnungssteller bleibt, wie er auf der Rechnung steht
    await s.api(`/api/contractors/${(await post<Contractor>(s, '/api/contractors', { name: 'Stadtwerke' })).id}`, { method: 'PUT', body: JSON.stringify({ name: 'Stadtwerke Musterstadt' }) })
    assert.equal((await s.api<CostItem[]>(`/api/costItems?property=${p.id}`)).find((x) => x.id === cost.id)?.vendor, 'Stadtwerke')

    assert.equal((await send(s, 'DELETE', `/api/contractors/${c.id}`)).status, 200)
    assert.equal((await send(s, 'DELETE', `/api/contractors/${c.id}`)).status, 404)
    assert.equal((await s.api<WorkEntry[]>(`/api/works?property=${p.id}`))[0]?.contractor, 'Glaserei Klar GmbH')
  } finally {
    s.stop()
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
})

test('#1228 der Brief an einen Dienstleister hängt an der Arbeit oder am Objekt und nennt im Titel, an wen', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-'))
  const s = await startServerIn(dataDir, {})
  try {
    const p = await post<Property>(s, '/api/properties', { name: 'Haus', kind: 'mfh', address: '' })
    const work = await post<WorkEntry>(s, `/api/works?property=${p.id}`, { kind: 'repair', doneOn: '2025-05-02', contractor: 'Glaserei Klar' })
    const content = { head: { sender: 'Max', senderAddress: '', returnLine: '', recipient: ['Glaserei Klar'], info: [] }, subject: 'Reklamation', salutation: 'Guten Tag,', body: 'undicht.', greeting: 'Gruß', signature: 'Max' }
    const letters = [{ workId: work.id, date: '2025-05-03', content }, { propertyId: p.id, date: '2025-05-03', content }]
    const first = await post<{ documents: string[] }>(s, '/api/letters', { letters })
    assert.deepEqual(await post<{ documents: string[] }>(s, '/api/letters', { letters }), first)
    const docs = await s.api<StoredDocument[]>(`/api/documents?property=${p.id}`)
    assert.deepEqual(first.documents.map((id) => docs.find((d) => d.id === id)).map((d) => [d?.workId, d?.propertyId, d?.tenancyId, d?.title, d?.inTaxZip]), [
      [work.id, p.id, null, 'Brief an Glaserei Klar: Reklamation', false], [null, p.id, null, 'Brief an Glaserei Klar: Reklamation', false],
    ])
    // Genau ein Bezug
    assert.equal((await send(s, 'POST', '/api/letters', { letters: [{ workId: work.id, propertyId: p.id, date: '2025-05-03', content }] })).status, 400)
    assert.deepEqual(await s.api(`/api/works/${work.id}/invoice-numbers`), [])
  } finally {
    s.stop()
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
})
