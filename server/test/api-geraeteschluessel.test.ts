// Integrationstests gegen den echten Server: der Schlüssel nach Anzahl der Geräte (#801, PR 6, Entwurf 7). Speichern
// und Lesen von Art und Vereinbarung (Schritt 0121), die Prüfungen des Repositorys (400 mit Satz), das Geradeziehen
// beim Wechsel des Schlüssels, die Abrechnung aus der Ausstattung, Rücksprung und Backup.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { CostItem, Equipment, Settlement, Tenancy, Unit } from '../../shared/types.ts'
import { type Server, errorFrom, restore, startServer } from '../testing/api.ts'
import { journalOf, revert } from '../testing/revert.ts'

const post = <T>(s: Server, url: string, body: unknown) => s.api<T>(url, { method: 'POST', body: JSON.stringify(body) })
const put = <T>(s: Server, url: string, body: unknown) => s.api<T>(url, { method: 'PUT', body: JSON.stringify(body) })
const send = (s: Server, method: string, url: string, body: unknown) =>
  fetch(`${s.base}${url}`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
const items = (s: Server) => s.api<CostItem[]>('/api/costItems')

async function refused(res: Response, pattern: RegExp): Promise<void> {
  assert.equal(res.status, 400, await res.clone().text())
  assert.match(await errorFrom(res), pattern)
}

// Zwei Wohnungen gleicher Fläche, 1 und 3 Rauchwarnmelder; die Wartung (40 €) trägt A 10 €, B 30 €.
async function house(s: Server): Promise<{ a: Tenancy, b: Tenancy }> {
  const unit = async (name: string, alarms: number) => {
    const u = await post<Unit>(s, '/api/units', { name, areaM2: 50, participates: true })
    await post<Equipment>(s, '/api/equipment', { unitId: u.id, kind: 'smokeAlarm', quantity: alarms, installedOn: '2018' })
    return post<Tenancy>(s, '/api/tenancies', {
      unitId: u.id, tenantName: `Mieter ${name}`, persons: 1, start: '2020-01-01', end: null,
      prepayments: [{ from: '2020-01', monthlyCents: 10000 }], prepaymentOverrides: {}, baseRents: [{ from: '2020-01', monthlyCents: 50000 }],
    })
  }
  return { a: await unit('A', 1), b: await unit('B', 3) }
}
const shareOf = (st: Settlement, tenancyId: string) => st.statements.find((x) => x.tenancyId === tenancyId)?.rows.reduce((sum, r) => sum + r.shareCents, 0)

test('Geräteschlüssel: speichern, lesen, abrechnen; ohne Vereinbarung die Warnung mit Betrag', async () => {
  const s = await startServer()
  try {
    const { a, b } = await house(s)
    const item = await post<CostItem>(s, '/api/costItems', {
      year: 2025, category: 'Sonstige Betriebskosten', description: 'Wartung Rauchwarnmelder', amountCents: 4000, key: 'devices', deviceKind: 'smokeAlarm', keyAgreedTenancyIds: [a.id],
    })
    assert.equal(item.deviceKind, 'smokeAlarm')
    assert.deepEqual(item.keyAgreedTenancyIds, [a.id])
    assert.deepEqual((await items(s)).find((c) => c.id === item.id)?.keyAgreedTenancyIds, [a.id], 'gelesen wie gespeichert')
    const st = await s.api<Settlement>('/api/settlement/2025')
    assert.equal(shareOf(st, a.id), 1000)
    assert.equal(shareOf(st, b.id), 3000)
    const row = st.statements.find((x) => x.tenancyId === b.id)?.rows[0]
    assert.equal(row?.keyLabel, 'Anzahl der Geräte (Rauchwarnmelder)')
    const warning = (st.notices ?? []).find((n) => n.code === 'devices.key-unconfirmed') ?? assert.fail('keine Warnung')
    assert.match(warning.text, /Nach Fläche trüge weniger: Mieter B \(B\) 20,00 € statt 30,00 €, kürzbar 10,00 €\./)
    assert.doesNotMatch(warning.text, /Mieter A/)
    // Ein Teilrumpf lässt Art und Vereinbarung stehen; mit allen vereinbart keine Warnung mehr.
    assert.equal((await put<CostItem>(s, `/api/costItems/${item.id}`, { description: 'Wartung RWM' })).deviceKind, 'smokeAlarm')
    await put<CostItem>(s, `/api/costItems/${item.id}`, { keyAgreedTenancyIds: [a.id, b.id] })
    const agreed = await s.api<Settlement>('/api/settlement/2025')
    assert.ok(!(agreed.notices ?? []).some((n) => n.code === 'devices.key-unconfirmed'))
    // Wechsel des Schlüssels: Art und Vereinbarung fallen weg, auch zurück nach Geräten muss die Art neu gewählt werden.
    const byArea = await put<CostItem>(s, `/api/costItems/${item.id}`, { key: 'area' })
    assert.equal(byArea.deviceKind, undefined)
    assert.equal(byArea.keyAgreedTenancyIds, undefined)
    await refused(await send(s, 'PUT', `/api/costItems/${item.id}`, { key: 'devices' }), /Art von Geräten/)
  } finally {
    s.stop()
  }
})

test('Geräteschlüssel: abgelehnt bei Heizkosten, nicht umlagefähig, Einzelbeträgen, ohne oder mit falscher Art', async () => {
  const s = await startServer()
  try {
    const { a } = await house(s)
    const base = { year: 2025, description: 'Probe', amountCents: 1000, key: 'devices', deviceKind: 'smokeAlarm' }
    await refused(await send(s, 'POST', '/api/costItems', { ...base, category: 'Heizung und Warmwasser' }), /Heizkostenverordnung/)
    await refused(await send(s, 'POST', '/api/costItems', { ...base, category: 'Nicht umlagefähig' }), /umlagefähige/)
    await refused(await send(s, 'POST', '/api/costItems', { ...base, category: 'Sonstige Betriebskosten', deviceKind: undefined }), /Art von Geräten/)
    await refused(await send(s, 'POST', '/api/costItems', { ...base, category: 'Sonstige Betriebskosten', deviceKind: 'other' }), /Sonstiges/)
    await refused(await send(s, 'POST', '/api/costItems', { ...base, category: 'Sonstige Betriebskosten', deviceKind: 'elevator' }), /Art von Geräten/)
    await refused(await send(s, 'POST', '/api/costItems', { ...base, category: 'Sonstige Betriebskosten', deviceKind: 42 }), /Art von Geräten/)
    await refused(await send(s, 'POST', '/api/costItems', { ...base, category: 'Sonstige Betriebskosten', tenancyAmounts: { [a.id]: 500 } }), /Einzelbeträge/)
    const res = await send(s, 'POST', '/api/costItems', { ...base, category: 'Sonstige Betriebskosten', keyAgreedTenancyIds: ['gibt-es-nicht'] })
    assert.equal(res.status, 400, await res.clone().text())
    assert.deepEqual(await items(s), [], 'nichts gespeichert')
  } finally {
    s.stop()
  }
})

// Praxisprüfung: Das Formular schickt jedes Feld, das nicht zum Schlüssel gehört, ausdrücklich als `null` (shared/costItem.ts,
// `CostItemBody`); der Wächter las `null` als Angabe und lehnte jedes Speichern aus dem Formular ab. Leere Einzelbeträge
// sind ebenso keine Angabe. Den Rumpf des echten Formulars schickt client/src/formBodies.server.test.ts.
test('Geräteschlüssel: `null` und leere Einzelbeträge sind keine Angabe, Anlegen und Ändern mit dem Rumpf des Formulars', async () => {
  const s = await startServer()
  try {
    const { a, b } = await house(s)
    const nulls = { tenancyAmounts: null, externalBasis: null, selfAmounts: null, customShares: null, participantUnitIds: null }
    const base = { year: 2025, category: 'Sonstige Betriebskosten', description: 'Wartung', amountCents: 4000, key: 'devices', deviceKind: 'smokeAlarm' }
    const created = await post<CostItem>(s, '/api/costItems', { ...base, ...nulls, keyAgreedTenancyIds: [a.id] })
    assert.equal(created.deviceKind, 'smokeAlarm')
    const edited = await put<CostItem>(s, `/api/costItems/${created.id}`, { ...base, ...nulls, description: 'Wartung RWM', keyAgreedTenancyIds: [a.id, b.id] })
    assert.deepEqual(edited.keyAgreedTenancyIds, [a.id, b.id])
    const empty = await post<CostItem>(s, '/api/costItems', { ...base, tenancyAmounts: {}, selfAmounts: {} })
    assert.equal(empty.key, 'devices')
    // Eine Angabe bleibt eine Angabe.
    await refused(await send(s, 'PUT', `/api/costItems/${created.id}`, { tenancyAmounts: { [a.id]: 500 } }), /Einzelbeträge/)
    await refused(await send(s, 'PUT', `/api/costItems/${created.id}`, { externalBasis: { measure: 'mea', total: 1000, totalCents: 4000 } }), /Gemeinschaftsabrechnung/)
  } finally {
    s.stop()
  }
})

test('Geräteschlüssel: ohne Geräte der Art Fehler, Rücksprung und Backup bringen Art und Vereinbarung zurück', async () => {
  const s = await startServer()
  try {
    const { a } = await house(s)
    const windows = await post<CostItem>(s, '/api/costItems', { year: 2025, category: 'Sonstige Betriebskosten', description: 'Fenster', amountCents: 1000, key: 'devices', deviceKind: 'windows' })
    const st = await s.api<Settlement>('/api/settlement/2025')
    assert.ok((st.notices ?? []).some((n) => n.code === 'devices.none' && n.level === 'error'))
    assert.equal(st.landlord.rows.filter((r) => r.costItemId === windows.id).reduce((sum, r) => sum + r.shareCents, 0), 1000)
    await s.api(`/api/costItems/${windows.id}`, { method: 'DELETE' })

    const item = await post<CostItem>(s, '/api/costItems', { year: 2025, category: 'Sonstige Betriebskosten', description: 'Wartung', amountCents: 4000, key: 'devices', deviceKind: 'smokeAlarm', keyAgreedTenancyIds: [a.id] })
    const zip = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
    await put<CostItem>(s, `/api/costItems/${item.id}`, { key: 'units' })
    const [entry] = await journalOf(s, '?limit=1')
    await revert(s, entry.id)
    const back = (await items(s)).find((c) => c.id === item.id)
    assert.equal(back?.deviceKind, 'smokeAlarm')
    assert.deepEqual(back?.keyAgreedTenancyIds, [a.id])
    await put<CostItem>(s, `/api/costItems/${item.id}`, { key: 'units' })
    await restore(s, zip)
    const restored = (await items(s)).find((c) => c.id === item.id)
    assert.equal(restored?.key, 'devices')
    assert.deepEqual(restored?.keyAgreedTenancyIds, [a.id])
  } finally {
    s.stop()
  }
})
