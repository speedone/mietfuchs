// Mietverhältnisse aus einer Tabelle einlesen (#695, zweite Stufe) über die Routen: Vorschau schreibt nichts, Einlesen
// nur mit der Marke, ein Eintrag im Verlauf mit Rückgängig, das Objekt aus der Auswahl, abgeschlossene Zeiträume
// unberührt, und das Eingelesene rechnet wie ein im Formular angelegtes Mietverhältnis.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { errorFrom, jsonOf, startServer, type Server } from '../testing/api.ts'
import { dumpStock, journalOf, newest, revert } from '../testing/revert.ts'
import type { Property, Tenancy, TenancyImportDecisions, TenancyImportPreview, Unit } from '../../shared/types.ts'

const jsonPost = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) })
const formOf = (csv: string | Buffer, fields: Record<string, string> = {}): FormData => {
  const fd = new FormData()
  fd.append('table', new Blob([csv], { type: 'text/csv' }), 'mieter.csv')
  for (const [k, v] of Object.entries(fields)) fd.append(k, v)
  return fd
}
const planRaw = (s: Server, csv: string | Buffer, decisions?: TenancyImportDecisions, query = '') =>
  fetch(`${s.base}/api/import/tenancies/plan${query}`, { method: 'POST', body: formOf(csv, decisions ? { decisions: JSON.stringify(decisions) } : {}) })
const planOf = async (s: Server, csv: string | Buffer, decisions?: TenancyImportDecisions, query = ''): Promise<TenancyImportPreview> => {
  const res = await planRaw(s, csv, decisions, query)
  assert.equal(res.status, 200, await res.clone().text())
  return jsonOf<TenancyImportPreview>(res)
}
const importRaw = (s: Server, csv: string | Buffer, token: string, decisions?: TenancyImportDecisions, query = '') =>
  fetch(`${s.base}/api/import/tenancies${query}`, { method: 'POST', body: formOf(csv, { token, ...(decisions ? { decisions: JSON.stringify(decisions) } : {}) }) })

const HEAD = 'Wohnung;Mieter;Einzug;Auszug;Personen;Kaltmiete;Vorauszahlung;Gilt ab\r\n'
const tenanciesOf = (s: Server, query = '') => s.api<Tenancy[]>(`/api/tenancies${query}`)

test('Vorlage: CSV mit Kopfzeile und Beispiel; ohne Wohnung „EG links“ ist das Beispiel eine Wahl, kein Fehler', async () => {
  const s = await startServer()
  try {
    await s.api<Unit>('/api/units', jsonPost({ name: 'Erdgeschoss', areaM2: 60, participates: true }))
    const res = await fetch(`${s.base}/api/import/tenancies/template`)
    assert.equal(res.status, 200)
    assert.match(res.headers.get('content-disposition') ?? '', /filename="mietverhaeltnisse-vorlage\.csv"/)
    const bytes = Buffer.from(await res.arrayBuffer())
    assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf])
    const preview = await planOf(s, bytes)
    assert.deepEqual(preview.entries.map((e) => e.status), ['choose'])
  } finally { s.stop() }
})

test('Vorschau schreibt nichts; Einlesen legt an, was sie zeigt, als einen Schritt im Verlauf mit Rückgängig', async () => {
  const s = await startServer()
  try {
    const eg = await s.api<Unit>('/api/units', jsonPost({ name: 'EG links', areaM2: 60, participates: true }))
    const og = await s.api<Unit>('/api/units', jsonPost({ name: 'OG rechts', areaM2: 70, participates: true }))
    const csv = `${HEAD}EG links;Familie Müller;01.03.2024;;2;650,00;180,00;\r\nEG links;Familie Müller;01.03.2024;;;;200,00;01.2025\r\n` +
      'OG rechts;Herr Schmidt;2024-01-15;2025-06-30;1;520;150;\r\nOG rechts;Frau Lang;31.04.2025;;1;;;\r\n'
    const before = await dumpStock(s.dataDir)
    const journalBefore = (await journalOf(s)).length
    const preview = await planOf(s, csv)
    assert.deepEqual(preview.entries.map((e) => [e.lines, e.status]), [[[2, 3], 'new'], [[4], 'new'], [[5], 'rejected']])
    assert.match(preview.entries[2]?.message ?? '', /^Zeile 5: Der Einzug: Das Datum „31\.04\.2025“ gibt es nicht\.$/)
    assert.equal(preview.ready, true)
    assert.deepEqual(await dumpStock(s.dataDir), before, 'die Vorschau schreibt nichts')
    assert.equal((await journalOf(s)).length, journalBefore)

    const without = await fetch(`${s.base}/api/import/tenancies`, { method: 'POST', body: formOf(csv) })
    assert.equal(without.status, 400)
    assert.equal((await importRaw(s, csv, 'x'.repeat(64))).status, 409)

    const done = await importRaw(s, csv, preview.token)
    assert.equal(done.status, 200, await done.clone().text())
    assert.deepEqual(await jsonOf(done), { ok: true, sentence: '2 Mietverhältnisse aus einer Tabelle eingelesen.', written: 2 })
    const stored = await tenanciesOf(s)
    const mueller = stored.find((t) => t.tenantName === 'Familie Müller') ?? assert.fail('Familie Müller fehlt')
    assert.deepEqual([mueller.unitId, mueller.start, mueller.end, mueller.persons], [eg.id, '2024-03-01', null, 2])
    assert.deepEqual(mueller.baseRents.map((r) => [r.from, r.monthlyCents]), [['2024-03', 65000]])
    assert.deepEqual(mueller.prepayments, [{ from: '2024-03', monthlyCents: 18000 }, { from: '2025-01', monthlyCents: 20000 }])
    const schmidt = stored.find((t) => t.tenantName === 'Herr Schmidt') ?? assert.fail('Herr Schmidt fehlt')
    assert.deepEqual([schmidt.unitId, schmidt.start, schmidt.end, schmidt.personHistory], [og.id, '2024-01-15', '2025-06-30', [{ from: '2024-01-15', persons: 1 }]])

    // Das Eingelesene rechnet wie angelegt: Das Mietkonto kennt das Soll.
    const ledger = await s.api<{ rows: { tenancyId: string }[] }>('/api/rentledger/2025')
    assert.ok(ledger.rows.some((r) => r.tenancyId === mueller.id), 'Mietkonto mit dem eingelesenen Mietverhältnis')

    const top = await newest(s)
    assert.equal(top.description, '2 Mietverhältnisse aus einer Tabelle eingelesen')
    // Noch einmal dieselbe Datei: alles schon da.
    const again = await planOf(s, csv)
    assert.deepEqual(again.entries.map((e) => e.status), ['duplicate', 'duplicate', 'rejected'])
    assert.equal(again.ready, false)

    await revert(s, top.id)
    assert.deepEqual(await dumpStock(s.dataDir), before, 'Rückgängig nimmt genau die eingelesenen Mietverhältnisse heraus')
  } finally { s.stop() }
})

test('Rückfragen: Wohnung wählen und Überschneidung bestätigen; Stand ändert sich dazwischen: 409 mit neuer Vorschau', async () => {
  const s = await startServer()
  try {
    const eg = await s.api<Unit>('/api/units', jsonPost({ name: 'EG links', areaM2: 60, participates: true }))
    await s.api<Tenancy>('/api/tenancies', jsonPost({ unitId: eg.id, tenantName: 'Vormieter', start: '2020-01-01', end: '2024-03-31', persons: 1, personHistory: [{ from: '2020-01-01', persons: 1 }] }))
    const csv = `${HEAD}Erdgeschoss links;A;01.03.2024;;1;500;100;\r\n`
    const first = await planOf(s, csv)
    assert.deepEqual(first.entries.map((e) => e.status), ['choose'])
    const key = first.choices[0]?.key ?? assert.fail('keine Wahl')
    const chosen: TenancyImportDecisions = { units: { [key]: eg.id }, confirmed: [] }
    const asked = await planOf(s, csv, chosen)
    assert.deepEqual(asked.entries.map((e) => e.status), ['question'])
    assert.equal(asked.ready, false)
    assert.equal((await importRaw(s, csv, asked.token, chosen)).status, 400, 'ohne Bestätigung nichts anzulegen')
    const yes: TenancyImportDecisions = { ...chosen, confirmed: [2] }
    const confirmed = await planOf(s, csv, yes)
    assert.equal(confirmed.ready, true)
    // Inzwischen legt ein anderes Fenster dasselbe an: Die Marke stimmt nicht mehr.
    await s.api('/api/tenancies', jsonPost({ unitId: eg.id, tenantName: 'A', start: '2024-03-01', persons: 1, personHistory: [{ from: '2024-03-01', persons: 1 }] }))
    const res = await importRaw(s, csv, confirmed.token, yes)
    assert.equal(res.status, 409)
    const body = await jsonOf<{ preview: TenancyImportPreview }>(res)
    assert.deepEqual(body.preview.entries.map((e) => e.status), ['rejected'])
    assert.equal((await tenanciesOf(s)).length, 2)
  } finally { s.stop() }
})

test('Objekt aus der Auswahl: Wohnungen des anderen Objekts kennt die Vorschau nicht, eine Antwort mit ihnen gilt nicht', async () => {
  const s = await startServer()
  try {
    const [first] = await s.api<Property[]>('/api/properties')
    assert.ok(first)
    const eg = await s.api<Unit>('/api/units', jsonPost({ name: 'EG links', areaM2: 60, participates: true }))
    const second = await s.api<Property>('/api/properties', jsonPost({ name: 'Zweites Haus' }))
    const there = await s.api<Unit>(`/api/units?property=${second.id}`, jsonPost({ name: 'EG links', areaM2: 50, participates: true, propertyId: second.id }))
    const csv = `${HEAD}EG links;A;01.03.2024;;1;;;\r\n`
    const missing = await planRaw(s, csv)
    assert.equal(missing.status, 400)
    assert.match(await errorFrom(missing), /Welches Objekt/)
    const p = await planOf(s, csv, undefined, `?property=${second.id}`)
    assert.deepEqual(p.entries.map((e) => e.unitId), [there.id])
    assert.deepEqual(p.units.map((u) => u.id), [there.id])
    const unknown = `${HEAD}Dach;B;01.03.2024;;1;;;\r\n`
    const key = (await planOf(s, unknown, undefined, `?property=${second.id}`)).choices[0]?.key ?? assert.fail('keine Wahl')
    const crossed = await planOf(s, unknown, { units: { [key]: eg.id }, confirmed: [] }, `?property=${second.id}`)
    assert.deepEqual(crossed.entries.map((e) => e.status), ['choose'])
    assert.equal((await importRaw(s, csv, p.token, undefined, `?property=${second.id}`)).status, 200)
    assert.deepEqual((await tenanciesOf(s, `?property=${second.id}`)).map((t) => t.unitId), [there.id])
    assert.equal((await tenanciesOf(s, `?property=${first.id}`)).length, 0)
  } finally { s.stop() }
})

test('Abgeschlossener Zeitraum bleibt unberührt; die Wohnung mit Zimmern lehnt der Wächter ab', async () => {
  const s = await startServer()
  try {
    const eg = await s.api<Unit>('/api/units', jsonPost({ name: 'EG links', areaM2: 60, participates: true }))
    await s.api<Tenancy>('/api/tenancies', jsonPost({ unitId: eg.id, tenantName: 'Alt', start: '2020-01-01', end: '2024-12-31', persons: 1, personHistory: [{ from: '2020-01-01', persons: 1 }], prepayments: [{ from: '2020-01', monthlyCents: 10000 }] }))
    await s.api('/api/costItems', jsonPost({ category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 50000, key: 'flaeche', period: '2024-01' }))
    const send = (body: unknown) => fetch(`${s.base}/api/settlement/2024/close`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    let closed = await send({})
    if (closed.status === 409) closed = await send({ despiteErrors: (await jsonOf<{ errorToken?: string }>(closed)).errorToken })
    assert.equal(closed.status, 201, await closed.clone().text())
    const og = await s.api<Unit>('/api/units', jsonPost({ name: 'OG', areaM2: 80, participates: true }))
    await s.api<Unit>('/api/units', jsonPost({ name: 'Zimmer 1', areaM2: 20, participates: true, parentUnitId: og.id }))
    const csv = `${HEAD}EG links;B;01.06.2024;;1;;;\r\nEG links;C;01.01.2025;;1;;;\r\nOG;D;01.01.2025;;1;;;\r\n`
    const p = await planOf(s, csv)
    assert.deepEqual(p.entries.map((e) => e.status), ['rejected', 'new', 'rejected'])
    assert.match(p.entries[0]?.message ?? '', /abgeschlossenen Zeitraum 2024/)
    assert.match(p.entries[2]?.message ?? '', /^Zeile 4: Die Wohnung „OG“ hat Zimmer/)
  } finally { s.stop() }
})

test('Datei: keine Datei, fehlende Spalte, unlesbare Antworten: je ein Satz', async () => {
  const s = await startServer()
  try {
    const sentence = async (res: Response, pattern: RegExp) => {
      assert.equal(res.status, 400, await res.clone().text())
      const text = await errorFrom(res)
      assert.match(text, pattern)
      assert.match(text, /[.!?]$/)
    }
    await sentence(await fetch(`${s.base}/api/import/tenancies/plan`, { method: 'POST', body: new FormData() }), /Bitte wählen Sie eine CSV-Datei mit Mietverhältnissen/)
    await sentence(await planRaw(s, 'Wohnung;Einzug\r\nEG;01.01.2025\r\n'), /fehlt die Spalte „Mieter“/)
    await sentence(await fetch(`${s.base}/api/import/tenancies/plan`, { method: 'POST', body: formOf(`${HEAD}EG;A;01.01.2025;;1;;;\r\n`, { decisions: '{' }) }), /nicht lesbar/)
  } finally { s.stop() }
})

test('Abgeschlossene getrennte Heizkostenabrechnung (Weg d): Stand eines Heizkostenverteilers und Mietverhältnis darin abgelehnt', async () => {
  const s = await startServer()
  try {
    const eg = await s.api<Unit>('/api/units', jsonPost({ name: 'EG links', areaM2: 60, participates: true }))
    const json = async <T>(res: Response): Promise<T> => {
      assert.ok(res.ok, `${res.status} ${await res.clone().text()}`)
      return await res.json() as T
    }
    const send = (method: string, url: string, body: unknown) => fetch(`${s.base}${url}`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const { plant } = await json<{ plant: { id: string } }>(await send('POST', '/api/heating-plants', { energy: 'gas', method: 'service' }))
    const rules = { startMonth: 5, changes: [] }
    const periodToken = (await json<{ token: string }>(await send('POST', `/api/heating-plants/${plant.id}/period/preview`, { rules }))).token
    await json(await send('PUT', `/api/heating-plants/${plant.id}/period`, { rules, answers: { understood: true, token: periodToken } }))
    const separate = { separate: true, month: '2025-05' }
    const preview = await json<{ token: string }>(await send('POST', `/api/heating-plants/${plant.id}/separate/preview`, separate))
    await json(await send('PUT', `/api/heating-plants/${plant.id}/separate`, { ...separate, answers: { understood: true, steps: {}, token: preview.token } }))
    await s.api('/api/costItems', jsonPost({ period: '2025-05', category: 'Heizung und Warmwasser', description: 'Messdienst', amountCents: 150000, key: 'area', heatingPlantId: plant.id, taxYear: 2026 }))
    const url = `/api/heating-settlement/${plant.id}/2025-05/close`
    let closed = await send('POST', url, {})
    if (closed.status === 409) closed = await send('POST', url, { despiteErrors: (await jsonOf<{ errorToken?: string }>(closed)).errorToken })
    assert.equal(closed.status, 201, await closed.clone().text())

    // Mietverhältnisse: eines in der abgeschlossenen Heizperiode 2025/2026, eines danach.
    const p = await planOf(s, `${HEAD}EG links;A;01.03.2026;;1;;;\r\nEG links;B;01.05.2026;;1;;;\r\n`)
    assert.deepEqual(p.entries.map((e) => e.status), ['rejected', 'new'])
    assert.match(p.entries[0]?.message ?? '', /^Zeile 2: Das Mietverhältnis bestünde in der abgeschlossenen Heizkostenabrechnung .*2025.*2026/)

    // Zählerstände: der Heizkostenverteiler am Ende der Heizperiode abgelehnt, danach und Kaltwasser nicht.
    await s.api('/api/meters', jsonPost({ name: 'HKV Küche', unitId: eg.id, type: 'hkv', unit: '', hcaScale: 'unit', meterNumber: 'H-1' }))
    await s.api('/api/meters', jsonPost({ name: 'Kaltwasser', unitId: eg.id, type: 'kaltwasser', unit: 'm³', meterNumber: 'K-1' }))
    const fd = new FormData()
    fd.append('table', new Blob(['Zählernummer;Datum;Stand\r\nH-1;30.04.2026;300\r\nH-1;31.05.2026;320\r\nK-1;30.04.2026;10\r\n'], { type: 'text/csv' }), 'z.csv')
    const res = await fetch(`${s.base}/api/import/readings/plan`, { method: 'POST', body: fd })
    assert.equal(res.status, 200, await res.clone().text())
    const readings = await jsonOf<{ rows: { status: string; message?: string }[] }>(res)
    assert.deepEqual(readings.rows.map((r) => r.status), ['rejected', 'new', 'new'])
    assert.match(readings.rows[0]?.message ?? '', /^Zeile 2: Der 30\.04\.2026 liegt in der abgeschlossenen Heizkostenabrechnung/)
  } finally { s.stop() }
})

// Integrationsdurchsicht 0.21 K4: Rechnet die Anlage der Wohnung die Heizkosten getrennt ab, führt das Mietverhältnis
// eine eigene Heizvorauszahlung. Die Tabelle kennt nur eine Vorauszahlung; sie wird als NK-Vorauszahlung angelegt, und die
// Vorschau sagt, wo die Heizvorauszahlung nachzutragen ist. Ohne Vorauszahlung in der Tabelle kein Hinweis.
test('Getrennte Heizkostenabrechnung: die Vorschau sagt, dass die Vorauszahlung als NK-Vorauszahlung angelegt wird', async () => {
  const s = await startServer()
  try {
    await s.api<Unit>('/api/units', jsonPost({ name: 'EG links', areaM2: 60, participates: true }))
    await s.api<Unit>('/api/units', jsonPost({ name: 'OG', areaM2: 60, participates: true }))
    // Durchsicht K-b: C zog aus, bevor die getrennte Abrechnung (ab 05.2025) begann; für ihn kein Hinweis.
    const csv = `${HEAD}EG links;A;01.06.2025;;1;600;150;\r\nOG;B;01.06.2025;;1;600;;\r\nOG;C;01.01.2024;31.03.2025;1;600;150;\r\n`
    const before = await planOf(s, csv)
    assert.deepEqual(before.entries.map((e) => e.note), [undefined, undefined, undefined], 'ohne Anlage kein Hinweis')
    const json = async <T>(res: Response): Promise<T> => {
      assert.ok(res.ok, `${res.status} ${await res.clone().text()}`)
      return await res.json() as T
    }
    const send = (method: string, url: string, body: unknown) => fetch(`${s.base}${url}`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const { plant } = await json<{ plant: { id: string } }>(await send('POST', '/api/heating-plants', { energy: 'gas', method: 'service', name: 'Gaskessel' }))
    const rules = { startMonth: 5, changes: [] }
    const periodToken = (await json<{ token: string }>(await send('POST', `/api/heating-plants/${plant.id}/period/preview`, { rules }))).token
    await json(await send('PUT', `/api/heating-plants/${plant.id}/period`, { rules, answers: { understood: true, token: periodToken } }))
    const separate = { separate: true, month: '2025-05' }
    const preview = await json<{ token: string }>(await send('POST', `/api/heating-plants/${plant.id}/separate/preview`, separate))
    await json(await send('PUT', `/api/heating-plants/${plant.id}/separate`, { ...separate, answers: { understood: true, steps: {}, token: preview.token } }))
    const p = await planOf(s, csv)
    assert.deepEqual(p.entries.map((e) => e.status), ['new', 'new', 'new'])
    assert.match(p.entries[0]?.note ?? '', /^Die Heizkosten dieser Wohnung rechnet die Heizanlage „[^“]+“ mit eigener Heizvorauszahlung ab\. Die Vorauszahlung der Tabelle wird als NK-Vorauszahlung angelegt\./)
    assert.match(p.entries[0]?.note ?? '', /Stammdaten unter „Mietverhältnisse“ in der Staffel „Heizvorauszahlung je Monat“/)
    assert.equal(p.entries[1]?.note, undefined, 'ohne Vorauszahlung in der Tabelle kein Hinweis')
    assert.equal(p.entries[2]?.note, undefined, 'Auszug vor Beginn der getrennten Abrechnung: kein Hinweis')
  } finally { s.stop() }
})
