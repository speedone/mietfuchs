// Dienstleister (#901) über die Schnittstelle: Verzeichnis, Vorschläge, neuer Name an Arbeiten und Schäden, Suche.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Contractor, ContractorList, CostItem, Damage, FiledLetterRef, Property, StoredDocument, Tenancy, Unit, WorkEntry } from '../../shared/types.ts'
import type { SearchResponse } from '../../shared/search.ts'
import { chatRequests, errorFrom, LONG_TEXT, PDF, startServerIn, withOllama, type Server } from '../testing/api.ts'
import { journalOf, revert } from '../testing/revert.ts'
import { invoice, xmlOf } from '../testing/eInvoiceXml.ts'
import { suggestedAddress, type ContractorInvoices } from '../../shared/contractorAddress.ts'
import type { ContractorImportPreview } from '../../shared/contractorImport.ts'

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
    assert.deepEqual(await s.api<ContractorList>('/api/contractors'), { contractors: [], suggestions: ['Glaserei Klar'], vendors: ['Stadtwerke'] })

    const c = await post<Contractor>(s, '/api/contractors', { name: ' Glaserei  Klar ', phone: '01234 5678', customerNumber: 'K-77', note: '' })
    assert.deepEqual(c, { id: c.id, name: 'Glaserei Klar', trade: null, contactPerson: null, address: null, phone: '01234 5678', emergencyPhone: null, email: null, customerNumber: 'K-77', note: null })
    assert.deepEqual((await s.api<ContractorList>('/api/contractors')).vendors, ['Stadtwerke'])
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
    const letters = [{ workId: work.id, contractor: 'Glaserei Klar', date: '2025-05-03', content }, { propertyId: p.id, contractor: 'Glaserei Klar', date: '2025-05-03', content }]
    const first = await post<{ documents: string[] }>(s, '/api/letters', { letters })
    assert.deepEqual(await post<{ documents: string[] }>(s, '/api/letters', { letters }), first)
    const docs = await s.api<StoredDocument[]>(`/api/documents?property=${p.id}`)
    assert.deepEqual(first.documents.map((id) => docs.find((d) => d.id === id)).map((d) => [d?.workId, d?.propertyId, d?.tenancyId, d?.title, d?.inTaxZip]), [
      [work.id, p.id, null, 'Brief an Glaserei Klar: Reklamation', false], [null, p.id, null, 'Brief an Glaserei Klar: Reklamation', false],
    ])
    // Genau ein Bezug
    assert.equal((await send(s, 'POST', '/api/letters', { letters: [{ workId: work.id, propertyId: p.id, contractor: 'Glaserei Klar', date: '2025-05-03', content }] })).status, 400)
    // Ohne den Namen der Firma wird nichts abgelegt, das später niemandem zuzuordnen wäre
    assert.equal((await send(s, 'POST', '/api/letters', { letters: [{ workId: work.id, date: '2025-05-03', content }] })).status, 400)
    assert.equal((await send(s, 'GET', `/api/works/gibt-es-nicht/invoice-numbers?property=${p.id}`)).status, 404)
    const other = await post<Property>(s, '/api/properties', { name: 'Haus 2', kind: 'mfh', address: '' })
    assert.equal((await send(s, 'GET', `/api/works/${work.id}/invoice-numbers?property=${other.id}`)).status, 409)
    assert.deepEqual(await s.api(`/api/works/${work.id}/invoice-numbers?property=${p.id}`), [])
  } finally {
    s.stop()
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
})

test('#1228 als Ausgangstext nur Briefe an genau diesen Empfänger, auch nach Löschen des Mietverhältnisses und neuem Firmennamen', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-'))
  const s = await startServerIn(dataDir, {})
  try {
    const p = await post<Property>(s, '/api/properties', { name: 'Haus', kind: 'mfh', address: '' })
    const u = await post<Unit>(s, `/api/units?property=${p.id}`, { name: 'EG', areaM2: 60, participates: true })
    const tenant = (tenantName: string, start: string, end: string | null) => post<Tenancy>(s, `/api/tenancies?property=${p.id}`, { unitId: u.id, tenantName, persons: 1, personHistory: [], start, end, prepayments: [], prepaymentOverrides: {} })
    const erika = await tenant('Erika Geheim', '2020-01-01', '2024-12-31')
    const ben = await tenant('Ben Neu', '2025-01-01', null)
    // Die Arbeit hängt an der Meldung von Ben: Der Brief an die Firma steht in seinen Unterlagen, aber nicht als Brief an ihn
    const damage = await post<Damage>(s, `/api/damages?property=${p.id}`, { title: 'Siphon', noticedOn: '2025-05-01', unitId: u.id, tenancyId: ben.id })
    const work = await post<WorkEntry>(s, `/api/works?property=${p.id}`, { kind: 'repair', doneOn: '2025-05-02', damageId: damage.id, unitId: u.id })
    const firm = await post<Contractor>(s, '/api/contractors', { name: 'Sanitär Muster' })
    const TEXTS = { subject: 'x', salutation: '{Anrede}', body: 'x', greeting: 'Gruß' }
    const content = (subject: string) => ({ head: { sender: 'Max', senderAddress: '', returnLine: '', recipient: ['X'], info: [] }, subject, salutation: 'Guten Tag,', body: subject, greeting: 'Gruß', signature: 'Max' })
    await post(s, '/api/letters', { letters: [
      { tenancyId: erika.id, date: '2025-05-03', content: content('Mietschulden') }, { tenancyId: ben.id, date: '2025-05-03', content: content('An Ben') },
    ], texts: TEXTS })
    await post(s, '/api/letters', { texts: TEXTS, letters: [
      { workId: work.id, contractor: 'sanitär  muster', date: '2025-05-03', content: content('Reklamation') }, { propertyId: p.id, contractor: 'Maler Bunt', date: '2025-05-04', content: content('Farbe') },
    ] })
    const titles = async (query: string) => (await s.api<FiledLetterRef[]>(`/api/letters?${query}`)).map((l) => l.title)
    const firmQuery = (name: string) => `contractor=${encodeURIComponent(name)}`
    assert.equal((await send(s, 'DELETE', `/api/tenancies/${erika.id}?confirm=1&property=${p.id}`)).status, 200)
    assert.ok((await s.api<StoredDocument[]>(`/api/documents?property=${p.id}`)).some((d) => d.title === 'Brief: Mietschulden' && d.tenancyId === null))
    assert.deepEqual(await titles(firmQuery('Sanitär Muster')), ['Brief an X: Reklamation'])
    assert.deepEqual(await titles(firmQuery('maler bunt')), ['Brief an X: Farbe'])
    assert.deepEqual(await titles(`tenancy=${ben.id}`), ['Brief: An Ben'])
    // Umbenannt: der Brief zieht mit; eine neue Firma unter dem alten Namen bekommt ihn nicht
    await s.api(`/api/contractors/${firm.id}`, { method: 'PUT', body: JSON.stringify({ name: 'Sanitär Nord' }) })
    await post(s, '/api/contractors', { name: 'Sanitär Muster' })
    assert.deepEqual(await titles(firmQuery('Sanitär Nord')), ['Brief an X: Reklamation'])
    assert.deepEqual(await titles(firmQuery('Sanitär Muster')), [])
    assert.equal((await send(s, 'GET', '/api/letters')).status, 400)

    // Auch der Abgleich am selben Tag gilt nur für diesen Empfänger: „Ersetzen“ trifft nie den Brief eines anderen
    type Filed = { documents: string[] }
    const letterOf = async (id: string | undefined) => (await s.api<{ body: string }>(`/api/documents/${id}/letter`)).body
    const firmLetter = (body: string) => ({ workId: work.id, contractor: 'Sanitär Muster', date: '2025-05-03', content: { ...content('Reklamation'), body } })
    const [first] = (await s.api<FiledLetterRef[]>(`/api/letters?${firmQuery('Sanitär Nord')}`)).map((l) => l.id)
    const other = (await post<Filed>(s, '/api/letters', { texts: TEXTS, same: 'replace', letters: [firmLetter('an die neue Firma')] })).documents[0]
    assert.notEqual(other, first)
    assert.equal(await letterOf(first), 'Reklamation')
    assert.deepEqual(await titles(firmQuery('Sanitär Muster')), ['Brief an X: Reklamation'])

    // Ein umgehängter Brief: Annas Text landet weder bei Ben, noch gilt er bei ihr als abgelegt
    const anna = await tenant('Anna Alt', '2018-01-01', '2019-12-31')
    const annaLetter = (body: string) => ({ tenancyId: anna.id, date: '2025-05-03', content: { ...content('Klingel'), body } })
    const [moved] = (await post<Filed>(s, '/api/letters', { texts: TEXTS, letters: [annaLetter('eins')] })).documents
    const doc = (await s.api<StoredDocument[]>(`/api/documents?property=${p.id}`)).find((d) => d.id === moved)
    assert.equal((await send(s, 'PUT', `/api/documents/${moved}?property=${p.id}`, { ...doc, tenancyId: ben.id, unitId: null })).status, 200)
    const again = (await post<Filed>(s, '/api/letters', { texts: TEXTS, letters: [annaLetter('eins')] })).documents[0]
    assert.notEqual(again, moved)
    assert.deepEqual((await post<Filed>(s, '/api/letters', { texts: TEXTS, same: 'replace', letters: [annaLetter('zwei')] })).documents, [again])
    assert.equal(await letterOf(moved), 'eins')

    // Der Name eines gelöschten Mieters steht noch am abgelegten Brief; der einer Firma ist keiner
    await post(s, '/api/letters', { texts: TEXTS, letters: [{ ...annaLetter('drei'), content: { ...content('Zähler'), head: { ...content('').head, recipient: ['Anna Alt', 'Weg 1'] } } }] })
    assert.equal((await send(s, 'DELETE', `/api/tenancies/${anna.id}?confirm=1&property=${p.id}`)).status, 200)
    const names = await s.api<string[]>('/api/letters/tenant-names')
    assert.ok(names.includes('Anna Alt') && names.includes('Ben Neu') && !names.includes('Sanitär Muster'), names.join())
  } finally {
    s.stop()
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
})

test('#1277 mehrere auf einmal: ein Schritt im Verlauf, ganz oder gar nicht, nur Leeres wird gefüllt', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-'))
  const s = await startServerIn(dataDir, {})
  try {
    const batch = (body: unknown) => send(s, 'POST', '/api/contractors/batch', body)
    const names = async () => (await s.api<ContractorList>('/api/contractors')).contractors.map((c) => c.name)
    const old = await post<Contractor>(s, '/api/contractors', { name: 'Dach Meier', phone: '0123' })
    const res = await batch({ create: [{ name: 'Glaserei Klar', address: 'Weg 1, 01067 Dresden' }, { name: 'Stadtwerke' }], fill: [{ id: old.id, values: { address: 'Gasse 2, 12345 Ort' } }] })
    assert.equal(res.status, 200)
    assert.deepEqual(await res.json(), { created: 2, filled: 1, sentence: '2 Dienstleister angelegt, bei einem Dienstleister Angaben ergänzt.' })
    const list = (await s.api<ContractorList>('/api/contractors')).contractors
    assert.deepEqual(list.map((c) => [c.name, c.address, c.phone]), [['Dach Meier', 'Gasse 2, 12345 Ort', '0123'], ['Glaserei Klar', 'Weg 1, 01067 Dresden', null], ['Stadtwerke', null, null]])

    // Eine Ablehnung schreibt nichts, auch nicht die guten Zeilen davor
    const refused = async (body: unknown, status: number, text: RegExp) => {
      const r = await batch(body)
      assert.equal(r.status, status)
      assert.match(await errorFrom(r), text)
      assert.deepEqual(await names(), ['Dach Meier', 'Glaserei Klar', 'Stadtwerke'])
    }
    await refused({ create: [{ name: 'Neu' }, { name: 'STADTWERKE' }] }, 409, /„Stadtwerke“ gibt es schon.*Gespeichert wurde nichts/s)
    await refused({ create: [{ name: 'Neu' }, { name: 'neu ' }] }, 400, /zweimal/)
    await refused({ create: [{ name: 'Neu' }, { name: 'Glaserei Klar GmbH' }] }, 409, /ähnlich wie „Glaserei Klar“/)
    await refused({ create: [{ name: 'Neu GmbH' }, { name: 'Neu' }] }, 409, /ähnlich wie „Neu GmbH“/)
    await refused({ create: [{ name: 'Neu' }, { name: '' }] }, 400, /Bitte geben Sie den Namen an/)
    await refused({ create: [{ name: 'Neu' }], fill: [{ id: old.id, values: { phone: '999' } }] }, 409, /„Dach Meier“.*Telefon.*schon/)
    await refused({ create: [{ name: 'Neu' }], fill: [{ id: old.id, values: { name: 'Anders' } }] }, 400, /Name/)
    await refused({ create: [{ name: 'Neu' }], fill: [{ id: 'weg', values: { trade: 'Dach' } }] }, 404, /gibt es nicht/)
    await refused({ create: [], fill: [] }, 400, /mindestens einen/)
    await refused({ create: 'x' }, 400, /nicht lesbar/)

    const ok = await batch({ create: [{ name: 'Glaserei Klar GmbH', despiteSimilar: true }] })
    assert.equal(ok.status, 200)

    // Rückgängig nimmt jeden Stapel als Ganzes zurück
    const [last, first] = await journalOf(s)
    assert.deepEqual([last?.description, first?.description], ['Ein Dienstleister angelegt', '2 Dienstleister angelegt, bei einem Dienstleister Angaben ergänzt'])
    await revert(s, first?.id ?? 0)
    assert.deepEqual((await s.api<ContractorList>('/api/contractors')).contractors, [{ ...old }])
  } finally {
    s.stop()
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
})

test('#1277 Anschrift aus vorhandenen E-Rechnungen: je Name, ohne etwas zu speichern; ein PDF liest der Browser', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-'))
  const s = await startServerIn(dataDir, { OLLAMA_URL: 'http://127.0.0.1:9' })
  const sendInvoice = async (route: string, name: string, xml: string, pdf = false) => {
    const fd = new FormData()
    fd.append('file', new Blob([pdf ? '%PDF-1.4' : xml], { type: pdf ? 'application/pdf' : 'application/xml' }), name)
    if (pdf) fd.append('eInvoiceXml', new Blob([xml], { type: 'application/xml' }), 'factur-x.xml')
    const res = await fetch(`${s.base}${route}`, { method: 'POST', body: fd })
    assert.equal(res.status, 200)
    return (await res.json() as { file: string }).file
  }
  const at = (line: string) => ({ lines: [line], postcode: '01067', city: 'Dresden', country: 'DE' })
  try {
    const p = await post<Property>(s, '/api/properties', { name: 'Haus', kind: 'mfh', address: '' })
    const cost = (vendor: string, invoiceFile?: string) => post(s, `/api/costItems?property=${p.id}`, { period: '2025-01', category: 'Wasserversorgung', description: '', amountCents: 1000, key: 'area', vendor, ...(invoiceFile ? { invoiceFile } : {}) })
    const old = await sendInvoice('/api/intake', 'alt.xml', xmlOf(invoice({ number: 'A1', issueDate: '2023-01-02', sellerAddress: at('Altweg 1') })))
    const young = await sendInvoice('/api/upload', 'neu.xml', xmlOf(invoice({ number: 'A2', issueDate: '2025-01-02', sellerAddress: at('Neuweg 2') })))
    const pdf = await sendInvoice('/api/intake', 'zugferd.pdf', xmlOf(invoice({ number: 'A3', seller: 'Klar AG', issueDate: '2025-02-02' })), true)
    await cost('Haustechnik Beispiel GmbH', old)
    await cost('Haustechnik Beispiel GmbH', young)
    await cost('Klar AG', pdf)
    await cost('Ohne Rechnung')
    const c = await post<Contractor>(s, '/api/contractors', { name: 'Klar AG' })
    const journal = (await journalOf(s)).length
    const found = await s.api<ContractorInvoices[]>('/api/contractors/invoices')
    assert.deepEqual(found.map((i) => i.name).sort(), ['Haustechnik Beispiel GmbH', 'Klar AG'])
    const house = found.find((i) => i.contractorId === null)!
    assert.deepEqual(suggestedAddress(house.addresses), { address: 'Neuweg 2, 01067 Dresden', date: '2025-01-02', file: young, seller: 'Haustechnik Beispiel GmbH', other: { address: 'Altweg 1, 01067 Dresden', date: '2023-01-02' } })
    assert.equal(house.receipt, null)
    const clear = found.find((i) => i.contractorId === c.id)!
    assert.deepEqual([clear.addresses, clear.pdfs, clear.receipt?.file], [[], [{ file: pdf, date: '2025-02-02' }], pdf])

    const fd = new FormData()
    fd.append('eInvoiceXml', new Blob([xmlOf(invoice())], { type: 'application/xml' }), 'x.xml')
    assert.deepEqual(await (await fetch(`${s.base}/api/contractors/e-invoice-address`, { method: 'POST', body: fd })).json(), { found: { address: 'Werkstraße 7, 12345 Musterstadt', date: '2025-03-14', seller: invoice().seller } })
    assert.equal((await journalOf(s)).length, journal, 'Lesen schreibt nichts')
    // Wer eine Anschrift hat, wird nicht mehr gefragt
    assert.equal((await send(s, 'PUT', `/api/contractors/${c.id}`, { name: 'Klar AG', address: 'Eigene 1' })).status, 200)
    assert.deepEqual((await s.api<ContractorInvoices[]>('/api/contractors/invoices')).map((i) => i.name), ['Haustechnik Beispiel GmbH'])
    // Eine fehlende Datei ist kein Fehler, nur kein Vorschlag
    fs.rmSync(path.join(dataDir, 'uploads', young))
    assert.equal(suggestedAddress((await s.api<ContractorInvoices[]>('/api/contractors/invoices'))[0]!.addresses)?.address, 'Altweg 1, 01067 Dresden')
  } finally {
    await s.stop()
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
})

test('#1277 Anschrift per KI: nur zum gespeicherten Beleg, schreibt nichts, Empfänger und Erfundenes fallen weg, Fehler mit Grund', async () => {
  await withOllama(async (s, ollama) => {
    const fd = new FormData()
    fd.append('file', new Blob([PDF], { type: 'application/pdf' }), 'rechnung.pdf')
    const { file } = await (await fetch(`${s.base}/api/upload`, { method: 'POST', body: fd })).json() as { file: string }
    const journal = (await journalOf(s)).length
    const read = (pdfText: string, existingFile = file) => {
      const body = new FormData()
      body.append('existingFile', existingFile)
      body.append('pdfText', pdfText)
      return fetch(`${s.base}/api/contractors/read-address`, { method: 'POST', body })
    }
    assert.equal(chatRequests(ollama).length, 0, 'gefragt wird erst auf Knopfdruck')
    const good = await (await read(`Glas Klar GmbH, Neuweg 2, 01067 Dresden. ${LONG_TEXT}`)).json() as { address: string | null }
    assert.equal(good.address, 'Neuweg 2, 01067 Dresden')
    const invented = await (await read(LONG_TEXT)).json() as { address: string | null; reason: string }
    assert.deepEqual([invented.address, invented.reason], [null, 'Die gelesene Anschrift steht so nicht auf der Rechnung.'])
    assert.equal((await read(LONG_TEXT, 'fehlt.pdf')).status, 400)
    assert.equal((await journalOf(s)).length, journal, 'Lesen schreibt nichts')
    await s.api('/api/settings', { method: 'PUT', body: JSON.stringify({ ollamaUrl: 'http://127.0.0.1:9', ollamaModel: 'test' }) })
    const failed = await read(LONG_TEXT)
    assert.equal(failed.status, 502)
    assert.equal((await failed.json() as { reason: string }).reason, 'unreachable')
  })
})

test('#1277 Tabelle einlesen: Vorschau schreibt nichts, danach ein Schritt im Verlauf; veraltete Vorschau 409', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-'))
  const s = await startServerIn(dataDir, {})
  const table = (route: string, csv: string, fields: Record<string, string> = {}) => {
    const fd = new FormData()
    fd.append('table', new Blob([csv], { type: 'text/csv' }), 'liste.csv')
    for (const [k, v] of Object.entries(fields)) fd.append(k, v)
    return fetch(`${s.base}${route}`, { method: 'POST', body: fd })
  }
  try {
    const old = await post<Contractor>(s, '/api/contractors', { name: 'Dach Meier', phone: '1' })
    const csv = 'Name;Telefon;PLZ;Ort\r\nDach Meier;2;01067;Dresden\r\nKlar AG;0351 1;;\r\n'
    const decisions = JSON.stringify({ answers: { 2: `fill:${old.id}` } })
    const journal = (await journalOf(s)).length
    const preview = await (await table('/api/import/contractors/plan', csv, { decisions })).json() as ContractorImportPreview
    assert.deepEqual([preview.summary.create, preview.summary.fill], [1, 1])
    assert.ok(!('batch' in preview))
    assert.equal((await journalOf(s)).length, journal)
    assert.equal((await table('/api/import/contractors', csv, { decisions })).status, 400, 'ohne Marke')
    const stale = await table('/api/import/contractors', csv, { decisions, token: 'x' })
    assert.equal(stale.status, 409)
    assert.equal((await stale.json() as { preview: ContractorImportPreview }).preview.token, preview.token)
    const done = await table('/api/import/contractors', csv, { decisions, token: preview.token })
    assert.equal(done.status, 200, await done.clone().text())
    const { contractors } = await s.api<ContractorList>('/api/contractors')
    assert.deepEqual(contractors.map((c) => [c.name, c.phone, c.address]), [['Dach Meier', '1', '01067 Dresden'], ['Klar AG', '0351 1', null]])
    const [entry] = await journalOf(s)
    assert.equal((await journalOf(s)).length, journal + 1)
    assert.match(entry!.description, /^Ein Dienstleister angelegt, bei einem Dienstleister Angaben ergänzt \(aus einer Tabelle\)/)
    await revert(s, entry!.id)
    assert.deepEqual((await s.api<ContractorList>('/api/contractors')).contractors, [old])
    assert.match(await (await fetch(`${s.base}/api/import/contractors/template`)).text(), /Sanitär Muster/)
    assert.equal((await table('/api/import/contractors/plan', '')).status, 400)
  } finally {
    await s.stop()
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
})
