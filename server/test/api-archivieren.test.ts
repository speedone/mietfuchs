// Integrationstests: Objekte archivieren (#802, Entwurf docs/superpowers/specs/2026-12-05-archiv-und-wartung-ui-design.md,
// Abschnitt 15). `PUT /api/properties/:id/archive` setzt Übergang, Grund und beim Verkauf freiwillig den Kaufvertrag;
// `null` stellt wieder her. `GET /api/properties/:id/archive-check` nennt, was offen bleibt. Erinnerungen nach dem Übergang
// entfallen; Steuer und Gesamtsicht zeigen ein Jahr mit Zahlungen weiter (Review Focus 3). Jeder Server mit NKA_DATA_DIR
// auf einem Wegwerf-Ordner (startServerIn setzt CI, NKA_UPDATE_URL und NKA_HOST).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { CustomReminder, Property, TaxOverview, Tenancy, Unit, UpcomingDeadlines } from '../../shared/types.ts'
import type { ArchiveOpenItem } from '../../shared/archive.ts'
import { type Server, errorFrom, startServerIn } from '../testing/api.ts'

const TODAY = '2026-07-15'
const send = (s: Server, method: string, url: string, body?: unknown) =>
  fetch(`${s.base}${url}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
const post = <T>(s: Server, url: string, body: unknown) => s.api<T>(url, { method: 'POST', body: JSON.stringify(body) })

async function setup(today: string = TODAY): Promise<{ s: Server, p: Property, other: Property, t: Tenancy }> {
  const s = await startServerIn(fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-')), { NKA_TEST_TODAY: today })
  const [p] = await s.api<Property[]>('/api/properties')
  if (!p) return assert.fail('kein Objekt')
  await s.api(`/api/properties/${p.id}`, { method: 'PUT', body: JSON.stringify({ purchaseContractOn: '2018-03-01' }) })
  const other = await post<Property>(s, '/api/properties', { name: 'Ahornweg', kind: 'mfh', address: '' })
  const u = await post<Unit>(s, `/api/units?property=${p.id}`, { name: 'EG', areaM2: 60, participates: true })
  const t = await post<Tenancy>(s, `/api/tenancies?property=${p.id}`, { unitId: u.id, tenantName: 'Schulz', persons: 1, start: '2024-01-01', end: null, prepayments: [{ from: '2024-01', monthlyCents: 5000 }], prepaymentOverrides: {}, baseRents: [{ from: '2024-01', monthlyCents: 60000 }] })
  await post(s, `/api/costItems?property=${p.id}`, { period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 60000, key: 'area' })
  return { s, p, other, t }
}
const propertyOf = async (s: Server, id: string) => (await s.api<Property[]>('/api/properties')).find((x) => x.id === id) ?? assert.fail('Objekt fehlt')

test('Archivieren: Übergang, Grund und Kaufvertrag; falsche Angaben 400; Wiederherstellen leert alles', async () => {
  const { s, p } = await setup()
  try {
    for (const [body, msg] of [
      [{ archivedOn: '2026-06-30' }, /Grund/],
      [{ archivedOn: '30.06.2026', reason: 'verkauft' }, /Übergang/],
      [{ archivedOn: '2026-06-30', reason: 'irgendwas' }, /Grund/],
      [{ archivedOn: '2026-06-30', reason: 'selbstgenutzt', saleContractOn: '2026-04-01' }, /Kaufvertrag/],
      [{ archivedOn: '2026-06-30', reason: 'verkauft', saleContractOn: 'gestern' }, /Kaufvertrag/],
    ] as const) {
      const res = await send(s, 'PUT', `/api/properties/${p.id}/archive`, body)
      assert.equal(res.status, 400, JSON.stringify(body))
      assert.match(await errorFrom(res), msg)
    }
    assert.equal((await propertyOf(s, p.id)).archivedOn, undefined, 'nichts geschrieben')
    const ok = await send(s, 'PUT', `/api/properties/${p.id}/archive`, { archivedOn: '2026-06-30', reason: 'verkauft', saleContractOn: '2026-04-01' })
    assert.equal(ok.status, 200, await ok.clone().text())
    const archived = await propertyOf(s, p.id)
    assert.deepEqual([archived.archivedOn, archived.archiveReason, archived.saleContractOn], ['2026-06-30', 'verkauft', '2026-04-01'])
    // `PUT /api/properties/:id` ändert den Schalter nie (Bearbeiten bleibt möglich)
    await s.api(`/api/properties/${p.id}`, { method: 'PUT', body: JSON.stringify({ name: 'Lindenstraße 1', archivedOn: null }) })
    assert.equal((await propertyOf(s, p.id)).archivedOn, '2026-06-30')
    assert.equal((await send(s, 'PUT', '/api/properties/gibtsnicht/archive', { archivedOn: null })).status, 404)
    assert.equal((await send(s, 'PUT', `/api/properties/${p.id}/archive`, { archivedOn: null })).status, 200)
    const back = await propertyOf(s, p.id)
    assert.deepEqual([back.archivedOn, back.archiveReason, back.saleContractOn], [undefined, undefined, undefined])
  } finally {
    s.stop()
  }
})

test('Archivieren: Erinnerung nach dem Übergang entfällt, die offene Abrechnung bleibt; die Prüfung nennt, was offen ist', async () => {
  const { s, p, t } = await setup()
  try {
    await post<CustomReminder>(s, `/api/custom-reminders?property=${p.id}`, { title: 'Dachrinne reinigen', dueOn: '2026-09-01' })
    const before = await s.api<UpcomingDeadlines>(`/api/upcoming?property=${p.id}`)
    assert.ok(before.items.some((i) => i.kind === 'custom'))
    await send(s, 'PUT', `/api/properties/${p.id}/archive`, { archivedOn: '2026-06-30', reason: 'verkauft' })
    const after = await s.api<UpcomingDeadlines>(`/api/upcoming?property=${p.id}`)
    assert.ok(!after.items.some((i) => i.kind === 'custom'), JSON.stringify(after.items.map((i) => i.kind)))
    assert.deepEqual(after.items.filter((i) => i.kind === 'settlement'), before.items.filter((i) => i.kind === 'settlement'))
    // Die Kalenderdatei nennt den Termin auch nicht mehr
    assert.doesNotMatch(await (await fetch(`${s.base}/api/calendar.ics?property=${p.id}`)).text(), /Dachrinne/)

    await post(s, '/api/deposit-entries', { tenancyId: t.id, kind: 'received', date: '2024-01-01', amountCents: 120000 })
    const check = await s.api<{ items: ArchiveOpenItem[] }>(`/api/properties/${p.id}/archive-check`)
    const kinds = check.items.map((i) => i.kind)
    assert.ok(kinds.includes('settlement'), kinds.join(', '))
    assert.ok(kinds.includes('deposit'), kinds.join(', '))
    assert.match(check.items.find((i) => i.kind === 'settlement')?.text ?? '', /Abrechnung 2025/)
  } finally {
    s.stop()
  }
})

test('Archiviert 30.06.2026, Erstattung 2027 gezahlt: Steuer 2027 und Gesamtsicht 2027 nennen das Objekt, gekennzeichnet (Review Focus 3)', async () => {
  const { s, p } = await setup()
  try {
    await post(s, `/api/costItems?property=${p.id}`, { period: '2026-01', category: 'Grundsteuer', description: 'Grundsteuer 2026', amountCents: 60000, key: 'area', paidOn: '2026-02-15' })
    await post(s, `/api/costItems?property=${p.id}`, { period: '2026-01', category: 'Gebäudeversicherung', description: 'Erstattung Versicherung', amountCents: -12000, key: 'area', paidOn: '2027-02-10', confirmPaidOn: true })
    await send(s, 'PUT', `/api/properties/${p.id}/archive`, { archivedOn: '2026-06-30', reason: 'verkauft' })
    const report = await s.api<{ expenses: { items: { description: string }[] } }>(`/api/taxreport/2027?property=${p.id}`)
    assert.ok(report.expenses.items.some((i) => /Erstattung/.test(i.description)), JSON.stringify(report.expenses.items))
    const overview = await s.api<TaxOverview>('/api/tax/overview?year=2027')
    const row = overview.rows.find((r) => r.propertyId === p.id)
    assert.ok(row, 'Objekt fehlt in der Gesamtsicht 2027')
    assert.equal(row.archivedOn, '2026-06-30')
  } finally {
    s.stop()
  }
})

test('Archiviert 30.06.2026, heute 2028: Prüfung nennt nur den beim Übergang abgelaufenen Zeitraum, keine Frist für 2027 (VIII ZR 168/03)', async () => {
  const { s, p } = await setup('2028-10-15')
  try {
    for (const period of ['2026-01', '2027-01']) {
      await post(s, `/api/costItems?property=${p.id}`, { period, category: 'Grundsteuer', description: `Grundsteuer ${period}`, amountCents: 60000, key: 'area' })
    }
    const settlementsOf = (check: { items: ArchiveOpenItem[] }) => check.items.filter((i) => i.kind === 'settlement').map((i) => /Abrechnung (\S+)/.exec(i.text)?.[1])
    // Vor dem Archivieren: die Prüfung rechnet mit dem eingegebenen Übergang, nicht mit heute
    const ahead = await s.api<{ items: ArchiveOpenItem[] }>(`/api/properties/${p.id}/archive-check?archivedOn=2026-06-30`)
    assert.deepEqual(settlementsOf(ahead), ['2025'])
    await send(s, 'PUT', `/api/properties/${p.id}/archive`, { archivedOn: '2026-06-30', reason: 'verkauft' })
    const check = await s.api<{ items: ArchiveOpenItem[] }>(`/api/properties/${p.id}/archive-check`)
    assert.deepEqual(settlementsOf(check), ['2025'])
    const upcoming = await s.api<UpcomingDeadlines>(`/api/upcoming?property=${p.id}`)
    const ids = upcoming.items.map((i) => i.id)
    assert.ok(!ids.includes('settlement:2027-01'), ids.join(', '))
    assert.doesNotMatch(await (await fetch(`${s.base}/api/calendar.ics?property=${p.id}`)).text(), /Abrechnung 2027/)
  } finally {
    s.stop()
  }
})
