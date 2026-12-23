// Integrationstests: Sicht „Kann weg“ (#802, Entwurf 5.1a, shared/discard.ts). `GET /api/archive/discardable` nennt je
// beendetem Mietverhältnis den Tag, ab dem sein Ordner angeboten wird, nur wenn er erreicht ist; löscht nichts. Jeder Server
// mit NKA_DATA_DIR auf einem Wegwerf-Ordner (startServerIn setzt CI, NKA_UPDATE_URL und NKA_HOST).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Property, Tenancy, Unit } from '../../shared/types.ts'
import { type Server, startServerIn } from '../testing/api.ts'

type Discardable = { tenancyId: string; from: string; end: string; documents: number }
const post = <T>(s: Server, url: string, body: unknown) => s.api<T>(url, { method: 'POST', body: JSON.stringify(body) })

async function setup(today: string, sent2021: string | null): Promise<{ s: Server, gone: Tenancy }> {
  const s = await startServerIn(fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-')), { NKA_TEST_TODAY: today })
  const eg = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 60, participates: true })
  const og = await post<Unit>(s, '/api/units', { name: 'OG', areaM2: 60, participates: true })
  const gone = await post<Tenancy>(s, '/api/tenancies', { unitId: eg.id, tenantName: 'Schulz', persons: 1, start: '2020-01-01', end: '2021-03-31', prepayments: [], prepaymentOverrides: {} })
  await post(s, '/api/tenancies', { unitId: og.id, tenantName: 'Weber', persons: 1, start: '2020-01-01', end: null, prepayments: [{ from: '2020-01', monthlyCents: 4000 }], prepaymentOverrides: {} })
  for (const y of [2020, 2021]) await post(s, '/api/costItems', { period: `${y}-01`, category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 60000, key: 'area' })
  assert.equal((await fetch(`${s.base}/api/settlement/2020/close`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sentAt: '2021-05-01' }) })).status, 201)
  assert.equal((await fetch(`${s.base}/api/settlement/2021/close`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(sent2021 ? { sentAt: sent2021 } : {}) })).status, 201)
  // Nachzahlungen bezahlt (2022 eingegangen): kein offener Posten, letzte Einnahme 2022
  const claims = await s.api<{ claims: { tenancyId: string; openCents: number }[] }>('/api/settlement-claims')
  for (const c of claims.claims.filter((x) => x.tenancyId === gone.id && x.openCents > 0)) {
    await post(s, '/api/payments', { tenancyId: gone.id, date: '2022-05-20', amountCents: c.openCents, kind: 'settlement' })
  }
  return { s, gone }
}

test('Kann weg: Auszug 31.03.2021, letzte Abrechnung zugegangen 10.05.2022: Nachzahlung 2022 gezahlt: ab 01.01.2030 (Steuerjahr 2022 + 7), vorher nicht; der laufende Mieter nie', async () => {
  const { s, gone } = await setup('2030-01-02', '2022-05-10')
  try {
    const list = await s.api<Discardable[]>('/api/archive/discardable')
    assert.deepEqual(list.map((d) => [d.tenancyId, d.from, d.end]), [[gone.id, '2030-01-01', '2021-03-31']])
  } finally {
    s.stop()
  }
  const early = await setup('2029-12-30', '2022-05-10')
  try {
    assert.deepEqual(await early.s.api<Discardable[]>('/api/archive/discardable'), [])
  } finally {
    early.s.stop()
  }
})

test('Kann weg: eine Abrechnung ohne Versanddatum sperrt', async () => {
  const { s } = await setup('2031-01-02', null)
  try {
    assert.deepEqual(await s.api<Discardable[]>('/api/archive/discardable'), [])
  } finally {
    s.stop()
  }
})

test('Kann weg, #699: „noch nicht versendet“ beim Mieter sperrt, auch wenn die übrigen ihre Abrechnung haben', async () => {
  const { s, gone } = await setup('2030-01-02', '2022-05-10')
  try {
    const res = await fetch(`${s.base}/api/settlement/2021/dispatch/${gone.id}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ownDate: true, sentAt: null }) })
    assert.equal(res.status, 200)
    assert.deepEqual(await s.api<Discardable[]>('/api/archive/discardable'), [])
  } finally {
    s.stop()
  }
})

test('Kann weg, #1016: eine offene Einwendung sperrt, eine erledigte nicht', async () => {
  const { s, gone } = await setup('2030-01-02', '2022-05-10')
  try {
    const url = '/api/settlement/2021/objections'
    const list = await post<{ objections: { id: string }[] }>(s, url, { tenancyId: gone.id, receivedOn: '2022-06-01', status: 'open' })
    assert.deepEqual(await s.api<Discardable[]>('/api/archive/discardable'), [])
    await s.api(`${url}/${list.objections[0]?.id}`, { method: 'PUT', body: JSON.stringify({ receivedOn: '2022-06-01', status: 'done' }) })
    assert.equal((await s.api<Discardable[]>('/api/archive/discardable')).length, 1)
  } finally {
    s.stop()
  }
})

test('Kann weg: eine Notiz mit „Aufbewahren bis“ 2040 hält den Ordner zurück (Durchsicht)', async () => {
  const { s, gone } = await setup('2030-01-02', '2022-05-10')
  try {
    await post(s, '/api/documents', { kind: 'notiz', date: '2021-03-31', tenancyId: gone.id, title: 'Übergabe', text: 'Schlüssel zurück.', retainUntil: '2040-12-31' })
    assert.deepEqual(await s.api<Discardable[]>('/api/archive/discardable'), [])
  } finally {
    s.stop()
  }
})

test('Kann weg: Kaution 01.03.2023 für einen Schaden einbehalten: frühestens ab 01.01.2031 (BFH IX R 48/96)', async () => {
  for (const [today, expected] of [['2030-06-01', null], ['2031-01-02', '2031-01-01']] as const) {
    const { s, gone } = await setup(today, '2022-05-10')
    try {
      await post(s, '/api/deposit-entries', { tenancyId: gone.id, kind: 'received', date: '2020-01-01', amountCents: 100000 })
      await post(s, '/api/deposit-entries', { tenancyId: gone.id, kind: 'applied', purpose: 'damage', date: '2023-03-01', amountCents: 40000 })
      await post(s, '/api/deposit-entries', { tenancyId: gone.id, kind: 'refunded', date: '2023-03-01', amountCents: 60000 })
      const list = await s.api<Discardable[]>('/api/archive/discardable')
      assert.deepEqual(list.map((d) => d.from), expected === null ? [] : [expected], today)
    } finally {
      s.stop()
    }
  }
})

test('Kann weg: nur ein verkauftes oder übertragenes Objekt hält Mietverhältnisse am Übergang zurück, „selbst genutzt“ nicht', async () => {
  for (const [reason, count] of [['selbstgenutzt', 1], ['verkauft', 0]] as const) {
    const { s } = await setup('2030-01-02', '2022-05-10')
    try {
      const [p] = await s.api<Property[]>('/api/properties')
      if (!p) return assert.fail('kein Objekt')
      const res = await fetch(`${s.base}/api/properties/${p.id}/archive`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ archivedOn: '2021-03-31', reason }) })
      assert.equal(res.status, 200)
      assert.equal((await s.api<Discardable[]>('/api/archive/discardable')).length, count, reason)
    } finally {
      s.stop()
    }
  }
})

// #1169: Nach der Übergabe der Kaution an den Erwerber bleibt die Haftung (§ 566a Satz 2 BGB). Der Ordner steht deshalb auch dann
// nicht hier, wenn das Objekt später wiederhergestellt wurde. Gegenprobe: dieselbe Buchung als Rückzahlung.
test('Kann weg: eine dem Erwerber übergebene Kaution hält den Ordner zurück, auch nach dem Wiederherstellen', async () => {
  const { s, gone } = await setup('2032-01-02', '2022-05-10')
  try {
    const [p] = await s.api<Property[]>('/api/properties')
    const archive = (body: unknown) => s.api(`/api/properties/${p?.id}/archive`, { method: 'PUT', body: JSON.stringify(body) })
    await post(s, '/api/deposit-entries', { tenancyId: gone.id, kind: 'received', date: '2020-01-01', amountCents: 100000 })
    await archive({ archivedOn: '2021-03-31', reason: 'verkauft' })
    const booked = await post<{ id: string }>(s, '/api/deposit-entries', { tenancyId: gone.id, kind: 'handedOver', date: '2021-04-10', amountCents: 100000 })
    await archive({ archivedOn: null })
    assert.deepEqual(await s.api<Discardable[]>('/api/archive/discardable'), [])
    await s.api(`/api/deposit-entries/${booked.id}`, { method: 'PUT', body: JSON.stringify({ kind: 'refunded' }) })
    assert.equal((await s.api<Discardable[]>('/api/archive/discardable')).length, 1)
  } finally {
    s.stop()
  }
})

// #1035 (Durchsicht des Entwurfs S2): Eine Zahlung auf eine Kleinreparatur ist eine Einnahme und verlängert die
// Aufbewahrung; eine offene Kleinreparatur hält den Ordner wie ein offener Posten.
test('Kann weg: Erstattung einer Kleinreparatur 2024 gezahlt: ab 01.01.2032; offen: nie', async () => {
  const withRepair = async (s: Server, gone: Tenancy): Promise<string> => {
    const [eg] = await s.api<Unit[]>('/api/units')
    await s.api(`/api/tenancies/${gone.id}`, { method: 'PUT', body: JSON.stringify({ smallRepair: { perRepairCents: 10000, yearCents: 30000 } }) })
    const item = await post<{ id: string }>(s, '/api/costItems', { period: '2021-01', category: 'Nicht umlagefähig', description: 'Hahn', amountCents: 5000, key: 'direct', directUnitId: eg?.id, smallRepair: { tenancyId: gone.id, repairedOn: '2021-03-01' } })
    return item.id
  }
  for (const [today, expected] of [['2031-01-02', null], ['2032-01-02', '2032-01-01']] as const) {
    const { s, gone } = await setup(today, '2022-05-10')
    try {
      const id = await withRepair(s, gone)
      await post(s, '/api/payments', { tenancyId: gone.id, date: '2024-02-01', amountCents: 5000, kind: 'tenantClaim', designatedClaim: `kleinreparatur:${id}` })
      const list = await s.api<Discardable[]>('/api/archive/discardable')
      assert.deepEqual(list.map((d) => d.from), expected === null ? [] : [expected], today)
    } finally {
      s.stop()
    }
  }
  const { s, gone } = await setup('2035-01-02', '2022-05-10')
  try {
    await withRepair(s, gone)
    assert.deepEqual(await s.api<Discardable[]>('/api/archive/discardable'), [], 'offene Erstattung')
  } finally {
    s.stop()
  }
  // Integrationsdurchsicht 0.27: zu viel gezahlt hält den Ordner ebenso, denn der Vermieter schuldet die Erstattung.
  const over = await setup('2035-01-02', '2022-05-10')
  try {
    const id = await withRepair(over.s, over.gone)
    await post(over.s, '/api/payments', { tenancyId: over.gone.id, date: '2024-02-01', amountCents: 6000, kind: 'tenantClaim', designatedClaim: `kleinreparatur:${id}` })
    assert.deepEqual(await over.s.api<Discardable[]>('/api/archive/discardable'), [], 'zu viel gezahlt, zu erstatten')
  } finally {
    over.s.stop()
  }
})
