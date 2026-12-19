// Integrationstests: Daten der Mieterhöhung (#191, PR 1). Art der Miete, Ausschluss, Art und Indexwert je Stufe über die
// Routen der Mietverhältnisse, Kappungsgrenzen-Verordnung am Objekt; 400 mit Satz; Backup und Verlauf. Jeder Test
// startet den Server mit NKA_DATA_DIR auf einem Wegwerf-Ordner (startServerIn in testing/api.ts setzt auch CI,
// NKA_UPDATE_URL und NKA_HOST).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Property, RentComparableOffer, RentComparableUse, RentEntry, RentIncreasePlan, Tenancy, Unit } from '../../shared/types.ts'
import { errorFrom, restore, startServer, startServerIn, type Server } from '../testing/api.ts'
import { journalOf, revert } from '../testing/revert.ts'
import { tenancyStamp } from '../../shared/tenancyStamp.ts'

const post = <T>(s: Server, url: string, body: unknown) => s.api<T>(url, { method: 'POST', body: JSON.stringify(body) })
const put = (s: Server, url: string, body: unknown) =>
  fetch(`${s.base}${url}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
const BASE = { personHistory: [], end: null, prepayments: [], prepaymentOverrides: {} }
const INDEXED: RentEntry[] = [
  { from: '2024-01', monthlyCents: 68500, reason: 'agreement', index: { month: '2023-10', value: 94.2, base: 2020 } },
  { from: '2025-03', monthlyCents: 77153, reason: 'index', index: { month: '2024-12', value: 106.1, base: 2020 } },
]

test('Mieterhöhung, Daten: über die Routen anlegen, lesen, Teilrumpf lässt stehen, 400 mit Satz', async () => {
  const s = await startServer()
  try {
    const u = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 50, participates: true })
    const t = await post<Tenancy>(s, '/api/tenancies', { ...BASE, unitId: u.id, tenantName: 'Index', persons: 1, start: '2024-01-01', rentKind: 'index', rentIncreaseExcluded: false, baseRents: INDEXED })
    assert.equal(t.rentKind, 'index')
    assert.equal(t.rentIncreaseExcluded, false)
    assert.deepEqual(t.baseRents, INDEXED)
    const read = async () => (await s.api<Tenancy[]>('/api/tenancies')).find((x) => x.id === t.id)
    assert.equal((await put(s, `/api/tenancies/${t.id}`, { tenantName: 'Index-Neu' })).status, 200)
    assert.deepEqual((await read())?.baseRents, INDEXED)
    // Indexmiete ohne Index: abgelehnt mit einem Satz, nichts geändert.
    const refused = await put(s, `/api/tenancies/${t.id}`, { rentKind: 'free' })
    assert.equal(refused.status, 400)
    assert.match(await errorFrom(refused), /Die Stufe ab 01\.2024 trägt einen Indexwert\. Einen Indexwert gibt es nur bei einer Indexmiete\./)
    assert.equal((await read())?.rentKind, 'index')
    const bad = await put(s, `/api/tenancies/${t.id}`, { baseRents: [{ from: '2024-01', monthlyCents: 68500, reason: 'mietspiegel' }] })
    assert.equal(bad.status, 400)
    assert.match(await errorFrom(bad), /Art der Stufe ist unbekannt/)
    // Ein Mietverhältnis ohne Angaben schickt die Felder nicht.
    const plain = await post<Tenancy>(s, '/api/tenancies', { ...BASE, unitId: u.id, tenantName: 'Ohne', persons: 1, start: '2023-01-01', end: '2023-12-31', baseRents: [{ from: '2023-01', monthlyCents: 50000 }] })
    assert.equal('rentKind' in plain, false)
    assert.deepEqual(plain.baseRents, [{ from: '2023-01', monthlyCents: 50000 }])
  } finally {
    s.stop()
  }
})

// #1041: Die Ausstattung der Vergleichswohnung kommt als Vorschlag aus „Ausstattung & Wartung“; dient eine Wohnung in einem
// offenen Verlangen als Vergleichswohnung, nennt `comparable-uses` es für ihr eigenes Mietverhältnis, und das Angebot
// trägt an einer Wohnung mit eigenem offenen Verlangen `increaseOpen`. Alles nur lesend.
test('#1041 Vergleichswohnungen: Ausstattung als Vorschlag, Verwendung in offenen Verlangen, offenes Verlangen der Wohnung', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-'))
  const s = await startServerIn(dataDir, { NKA_TEST_TODAY: '2026-11-20' })
  try {
    const a = await post<Property>(s, '/api/properties', { name: 'Haus A', kind: 'mfh', address: 'Gartenweg 1\n12345 Musterstadt', rentCapReduced: false, state: 'BY' })
    const own = await post<Unit>(s, `/api/units?property=${a.id}`, { name: 'EG links', areaM2: 60, participates: true, floor: 'EG' })
    const near = await post<Unit>(s, `/api/units?property=${a.id}`, { name: 'OG rechts', areaM2: 64, participates: true, floor: '1. OG' })
    await post(s, `/api/equipment?property=${a.id}`, { unitId: near.id, kind: 'kitchen', label: 'Einbauküche', quantity: 1 })
    await post(s, `/api/equipment?property=${a.id}`, { unitId: near.id, kind: 'smokeAlarm', quantity: 2 })
    const rented = (unitId: string, cents: number, tenantName: string) =>
      post<Tenancy>(s, `/api/tenancies?property=${a.id}`, { ...BASE, unitId, tenantName, persons: 1, start: '2020-01-01', rentKind: 'free', rentIncreaseExcluded: false, baseRents: [{ from: '2020-01', monthlyCents: cents }] })
    const t = await rented(own.id, 50000, 'Becker')
    const n = await rented(near.id, 60000, 'Nachbar')
    const offer = await s.api<RentComparableOffer>(`/api/tenancies/${t.id}/rent-increase/comparables?property=${a.id}`)
    assert.deepEqual(offer.candidates.map((c) => [c.unitId, c.equipment, c.increaseOpen]), [[near.id, 'Einbauküche', false]])
    // Ein Entwurf für die Nachbarwohnung nennt die Wohnung von Becker als Vergleichswohnung aus dem Bestand.
    const request = { kind: 'comparison', allStepsEntered: true, residential: true, noThirdPartyFunds: true, comparisonCentsPerM2: 1000 }
    const plan = await post<{ token: string }>(s, `/api/tenancies/${n.id}/rent-increase/plan`, request)
    const cmp = (address: string) => ({ address, location: 'EG', areaM2: 60, centsPerM2: 1100 })
    const letter = {
      justification: 'comparables', comparables: [{ ...cmp('Gartenweg 1, 12345 Musterstadt'), unitId: own.id, equipment: 'Balkon' }, cmp('Ahornweg 3'), cmp('Ahornweg 5')],
      qualifiedSurvey: 'no', recipientName: 'Nachbar', allLandlordsNamed: true, allTenantsNamed: true, extraParagraph: '',
    }
    const created = await fetch(`${s.base}/api/tenancies/${n.id}/rent-increases?property=${a.id}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ request, letter, token: plan.token }) })
    assert.equal(created.status, 201, await created.clone().text())
    const journalBefore = (await journalOf(s)).length
    const uses = await s.api<RentComparableUse[]>(`/api/tenancies/${t.id}/rent-increase/comparable-uses?property=${a.id}`)
    assert.deepEqual(uses.map((x) => [x.tenancyId, x.tenantName, x.label, x.status]), [[n.id, 'Nachbar', 'Haus A, OG rechts', 'draft']])
    assert.deepEqual(await s.api<RentComparableUse[]>(`/api/tenancies/${n.id}/rent-increase/comparable-uses?property=${a.id}`), [])
    const after = await s.api<RentComparableOffer>(`/api/tenancies/${t.id}/rent-increase/comparables?property=${a.id}`)
    assert.equal(after.candidates[0]?.increaseOpen, true)
    assert.equal((await journalOf(s)).length, journalBefore, 'nichts geschrieben')
    assert.equal((await fetch(`${s.base}/api/tenancies/gibtsnicht/rent-increase/comparable-uses`)).status, 404)
  } finally {
    s.stop()
  }
})

test('Mieterhöhung, Vergleichswohnungen aus dem Bestand (#793): über alle Objekte, nur lesend, 404', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-'))
  const s = await startServerIn(dataDir, { NKA_TEST_TODAY: '2026-11-20' })
  try {
    const a = await post<Property>(s, '/api/properties', { name: 'Haus A', kind: 'mfh', address: 'Gartenweg 1\n12345 Musterstadt' })
    const b = await post<Property>(s, '/api/properties', { name: 'Haus B', kind: 'mfh', address: 'Am Markt 3, 12345 Musterstadt' })
    const own = await post<Unit>(s, `/api/units?property=${a.id}`, { name: 'EG links', areaM2: 60, participates: true, floor: 'EG' })
    const near = await post<Unit>(s, `/api/units?property=${a.id}`, { name: 'OG rechts', areaM2: 64, participates: true, floor: '1. OG' })
    const far = await post<Unit>(s, `/api/units?property=${b.id}`, { name: 'Wohnung 2', areaM2: 61.5, participates: true })
    const inclusive = await post<Unit>(s, `/api/units?property=${b.id}`, { name: 'Wohnung 3', areaM2: 55, participates: true })
    const rented = (unitId: string, property: string, cents: number, over: Partial<Tenancy> = {}) =>
      post<Tenancy>(s, `/api/tenancies?property=${property}`, { ...BASE, unitId, tenantName: 'Mieter', persons: 1, start: '2021-01-01', baseRents: [{ from: '2021-01', monthlyCents: cents }], ...over })
    const t = await rented(own.id, a.id, 50000)
    await rented(near.id, a.id, 70400)
    await rented(far.id, b.id, 73800)
    await rented(inclusive.id, b.id, 80000, { costModel: 'inclusive' })
    const journalBefore = (await journalOf(s)).length
    const offer = await s.api<RentComparableOffer>(`/api/tenancies/${t.id}/rent-increase/comparables?property=${a.id}`)
    assert.deepEqual(offer.candidates.map((c) => [c.unitId, c.address, c.location, c.centsPerM2, c.sameProperty]), [
      [near.id, 'Gartenweg 1, 12345 Musterstadt', '1. OG', 1100, true],
      [far.id, 'Am Markt 3, 12345 Musterstadt', 'Wohnung 2', 1200, false],
    ])
    assert.deepEqual(offer.skipped.map((x) => [x.unitId, x.label]), [[inclusive.id, 'Haus B, Wohnung 3']])
    assert.match(offer.skipped[0]?.reason ?? '', /^Inklusivmiete/)
    assert.equal((await journalOf(s)).length, journalBefore, 'nichts geschrieben')
    assert.equal((await fetch(`${s.base}/api/tenancies/gibtsnicht/rent-increase/comparables`)).status, 404)
  } finally {
    s.stop()
  }
})

test('Mieterhöhung, Daten: Kappungsgrenzen-Verordnung am Objekt über die Route, ein anderer Wert ist ein Satz', async () => {
  const s = await startServer()
  try {
    const p = await post<Property>(s, '/api/properties', { name: 'Haus', kind: 'mfh', address: '', rentCapReduced: true })
    assert.equal(p.rentCapReduced, true)
    assert.equal((await put(s, `/api/properties/${p.id}`, { rentCapReduced: false })).status, 200)
    const read = async () => (await s.api<Property[]>('/api/properties')).find((x) => x.id === p.id)
    assert.equal((await read())?.rentCapReduced, false)
    const bad = await put(s, `/api/properties/${p.id}`, { rentCapReduced: 'ja' })
    assert.equal(bad.status, 400)
    assert.match(await errorFrom(bad), /Kappungsgrenzen-Verordnung gilt, ist ja, nein oder „weiß nicht“/)
  } finally {
    s.stop()
  }
})

test('Mieterhöhung, Daten: im Backup erhalten, im Verlauf zurückzunehmen', async () => {
  const s = await startServer()
  try {
    const u = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 50, participates: true })
    const t = await post<Tenancy>(s, '/api/tenancies', { ...BASE, unitId: u.id, tenantName: 'Becker', persons: 1, start: '2024-01-01', rentKind: 'index', baseRents: INDEXED })
    const backup = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
    const read = async () => (await s.api<Tenancy[]>('/api/tenancies')).find((x) => x.id === t.id)
    assert.equal((await put(s, `/api/tenancies/${t.id}`, { baseRents: [{ from: '2024-01', monthlyCents: 68500, reason: 'modernization' }] })).status, 200)
    assert.deepEqual((await read())?.baseRents, [{ from: '2024-01', monthlyCents: 68500, reason: 'modernization' }])
    const [top] = await journalOf(s, '?limit=1')
    if (!top) return assert.fail('kein Eintrag im Verlauf')
    await revert(s, top.id)
    assert.deepEqual((await read())?.baseRents, INDEXED)
    assert.equal((await put(s, `/api/tenancies/${t.id}`, { rentKind: null, baseRents: [] })).status, 200)
    const back = await restore(s, backup)
    assert.equal(back.status, 200, JSON.stringify(back.body))
    assert.equal((await read())?.rentKind, 'index')
    assert.deepEqual((await read())?.baseRents, INDEXED)
  } finally {
    s.stop()
  }
})

test('Mieterhöhung, Daten: die Marke des Formulars erfasst Art, Indexwert, Art der Miete und Ausschluss (Durchsicht)', async () => {
  const s = await startServer()
  try {
    const u = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 50, participates: true })
    const t = await post<Tenancy>(s, '/api/tenancies', { ...BASE, unitId: u.id, tenantName: 'Index', persons: 1, start: '2024-01-01', baseRents: [{ from: '2024-01', monthlyCents: 68500 }] })
    const read = async () => (await s.api<Tenancy[]>('/api/tenancies')).find((x) => x.id === t.id) ?? assert.fail('Mietverhältnis fehlt')
    const alt = tenancyStamp(await read())
    // Ein anderer Weg (zweiter Tab) ergänzt Art und Index der Stufe; das Formular kennt das nicht.
    const first = await put(s, `/api/tenancies/${t.id}`, { ifUnchanged: alt, rentKind: 'index', baseRents: INDEXED })
    assert.equal(first.status, 200)
    const stale = await put(s, `/api/tenancies/${t.id}`, { ifUnchanged: alt, baseRents: [{ from: '2024-01', monthlyCents: 68500 }] })
    assert.equal(stale.status, 409)
    assert.deepEqual((await read()).baseRents, INDEXED)
    // Auch eine Änderung nur an Art der Miete oder Ausschluss ändert die Marke.
    const neu = tenancyStamp(await read())
    assert.equal((await put(s, `/api/tenancies/${t.id}`, { ifUnchanged: neu, rentIncreaseExcluded: true })).status, 200)
    const staleExcl = await put(s, `/api/tenancies/${t.id}`, { ifUnchanged: neu, tenantName: 'X' })
    assert.equal(staleExcl.status, 409)
  } finally {
    s.stop()
  }
})

test('Mieterhöhung, Daten: die Marke eines Mietverhältnisses ohne die neuen Felder bleibt, wie sie war', () => {
  const stamp = tenancyStamp({ start: '2024-01-01', end: null, prepayments: [{ from: '2024-01', monthlyCents: 10000 }], heatingPrepayments: [], flatRates: [], baseRents: [{ from: '2024-01', monthlyCents: 50000 }], personHistory: [] })
  assert.equal(stamp, '["2024-01-01",null,["2024-01=10000"],[],[],["2024-01=50000"],[]]')
})

// PR 2 (Rechnung): POST /api/tenancies/:id/rent-increase/plan rechnet nur lesend aus dem Bestand und den Eingaben.
test('Mieterhöhung, Rechnung: Plan über die Route, nur lesend, 404 und 400 mit Satz', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-'))
  const s = await startServerIn(dataDir, { NKA_TEST_TODAY: '2026-11-20' })
  try {
    const p = await post<Property>(s, '/api/properties', { name: 'Haus', kind: 'mfh', address: '', rentCapReduced: false, state: 'BY' })
    const u = await post<Unit>(s, `/api/units?property=${p.id}`, { name: 'EG', areaM2: 60, participates: true })
    const t = await post<Tenancy>(s, `/api/tenancies?property=${p.id}`, { ...BASE, unitId: u.id, tenantName: 'Becker', persons: 1, start: '2020-01-01', rentKind: 'free', rentIncreaseExcluded: false, baseRents: [{ from: '2020-01', monthlyCents: 50000 }] })
    const journalBefore = (await journalOf(s)).length
    const plan = await post<RentIncreasePlan>(s, `/api/tenancies/${t.id}/rent-increase/plan`, { kind: 'comparison', allStepsEntered: true, residential: true, noThirdPartyFunds: true, comparisonCentsPerM2: 1000 })
    assert.equal(plan.state, 'possible', plan.reasons.join(' '))
    assert.equal(plan.receivedOn, '2026-11-20', 'Vorgabe ist heute laut Server')
    assert.equal(plan.effectiveFrom, '2027-02')
    assert.equal(plan.cap?.percent, 20, 'Kappungsgrenze vom Objekt')
    assert.equal(plan.maxCents, 60000)
    assert.deepEqual(plan.consent, { consentEnd: '2027-01-31', consentEndOnWorkday: '2027-02-01', suitFrom: '2027-02-02', suitEnd: '2027-04-30' })
    assert.equal((await journalOf(s)).length, journalBefore, 'nichts geschrieben')
    const missing = await fetch(`${s.base}/api/tenancies/gibtsnicht/rent-increase/plan`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'comparison' }) })
    assert.equal(missing.status, 404)
    for (const body of [{ kind: 'mietspiegel' }, { kind: 'comparison', receivedOn: '2026-02-31' }, { kind: 'comparison', comparisonCentsPerM2: -1 }, { kind: 'comparison', comparisonCentsPerM2: Number.MAX_SAFE_INTEGER }, { kind: 'index', toIndex: { month: '2026-10', value: 106.15, base: 2020 } }, { kind: 'comparison', rentCap: 'vielleicht' }, { kind: 'comparison', receivedOn: '1990-03-05' }, { kind: 'comparison', receivedOn: '9999-12-20' }, { kind: 'comparison', rentAtCapDateOn: '2024-02-30' }]) {
      const bad = await fetch(`${s.base}/api/tenancies/${t.id}/rent-increase/plan`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      assert.equal(bad.status, 400, JSON.stringify(body))
      assert.match(await errorFrom(bad), /\.$/, 'ein ganzer Satz')
    }
  } finally {
    s.stop()
  }
})

test('Mieterhöhung, Art der Einheit (#316, E26): Gewerbe gilt nicht, ein Zimmer fragt die Wohnung, ohne Wahl wie heute', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-'))
  const s = await startServerIn(dataDir, { NKA_TEST_TODAY: '2026-11-20' })
  try {
    const request = { kind: 'comparison', allStepsEntered: true, residential: true, noThirdPartyFunds: true, receivedOn: '2026-11-20', comparisonCentsPerM2: 900 }
    const tenancyIn = async (u: Unit) => post<Tenancy>(s, '/api/tenancies', { ...BASE, unitId: u.id, tenantName: u.name, persons: 1, start: '2020-01-01', rentKind: 'free', rentIncreaseExcluded: false, baseRents: [{ from: '2020-01', monthlyCents: 50000 }] })
    const planOf = async (t: Tenancy) => post<RentIncreasePlan>(s, `/api/tenancies/${t.id}/rent-increase/plan`, request)
    const shop = await post<Unit>(s, '/api/units', { name: 'Laden', areaM2: 100, participates: true, kind: 'gewerbe' })
    const notChosen = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 60, participates: true })
    const office = await post<Unit>(s, '/api/units', { name: 'Büro', areaM2: 80, participates: true, kind: 'gewerbe' })
    const room = await post<Unit>(s, '/api/units', { name: 'Zimmer 1', areaM2: 20, participates: true, parentUnitId: office.id })
    const shopPlan = await planOf(await tenancyIn(shop))
    assert.equal(shopPlan.state, 'notApplicable')
    assert.match(shopPlan.reasons.join(' '), /§ 578 BGB/)
    assert.equal((await planOf(await tenancyIn(room))).state, 'notApplicable')
    assert.equal((await planOf(await tenancyIn(notChosen))).state, 'possible')
  } finally {
    s.stop()
  }
})
