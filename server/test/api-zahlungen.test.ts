// Die Art einer Zahlung über die Routen (#280): gespeichert und geliefert, fehlend Miete, unbekannt 400,
// ein Teilrumpf ändert sie nicht; Mietkonto und Steuerübersicht führen die Zahlungen aus der Abrechnung
// gesondert; ein Backup einer Datenbank von vor der Spalte kommt mit „rent“ zurück. Der Monat laut Verwendungszweck
// (#281): setzen und leeren über PUT, 400 an einer Zahlung aus der Abrechnung und außerhalb des Mietverhältnisses, im
// Mietkonto wirksam und im Backup erhalten.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import AdmZip from 'adm-zip'
import { applyMigrations, connect, loadMigrations } from '../src/db/client.ts'
import type { MarkPaidPayment, MarkPaidPlan, Payment, Property, RentLedger, RentStatementView, SettlementClaims, TaxReport, Tenancy, Unit } from '../../shared/types.ts'
import type { ArchiveOpenItem } from '../../shared/archive.ts'
import { errorFrom, jsonOf, restore, startServer, startServerIn, withEnv, type Server } from '../testing/api.ts'
import { journalOf, revert } from '../testing/revert.ts'
import { openFreshDatabase } from '../testing/freshDatabase.ts'
import { createEntity, insertPayments } from '../src/db/repository.ts'
import { readPayments } from '../src/db/read.ts'

test('Zahlungen: Art gespeichert und geliefert, fehlend Miete, unbekannt 400, Teilrumpf lässt sie stehen', async () => {
  const s = await startServer()
  try {
    const post = <T>(route: string, body: unknown) => s.api<T>(route, { method: 'POST', body: JSON.stringify(body) })
    const eg = await post<Unit>('/api/units', { name: 'EG', areaM2: 80, participates: true })
    const t = await post<Tenancy>('/api/tenancies', {
      unitId: eg.id, tenantName: 'A', persons: 1, start: '2025-01-01', end: null,
      prepayments: [{ from: '2025-01', monthlyCents: 15000 }], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 65000 }],
    })
    for (let m = 1; m <= 12; m++) await post('/api/payments', { tenancyId: t.id, date: `2025-${String(m).padStart(2, '0')}-03`, amountCents: 80000 })
    const guthaben = await post<Payment>('/api/payments', { tenancyId: t.id, date: '2025-06-15', amountCents: -20000, kind: 'settlement', note: 'Guthaben 2024' })
    assert.equal(guthaben.kind, 'settlement')

    const res = await fetch(`${s.base}/api/payments`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tenancyId: t.id, date: '2025-07-01', amountCents: 100, kind: 'kaution' }),
    })
    assert.equal(res.status, 400)
    assert.match((await jsonOf<{ error: string }>(res)).error, /Unbekannte Art der Zahlung/)

    // Teilrumpf ohne Art
    const geaendert = await s.api<Payment>(`/api/payments/${guthaben.id}`, { method: 'PUT', body: JSON.stringify({ note: 'Abrechnung 2024' }) })
    assert.equal(geaendert.kind, 'settlement')

    const alle = await s.api<Payment[]>('/api/payments')
    assert.equal(alle.length, 13)
    assert.deepEqual([...new Set(alle.filter((p) => p.id !== guthaben.id).map((p) => p.kind))], ['rent'])

    const ledger = await s.api<RentLedger>('/api/rentledger/2025')
    assert.equal(ledger.rows[0]?.months[11]?.status, 'paid')
    assert.equal(ledger.rows[0]?.settlementYearCents, -20000)
    assert.equal(ledger.totals.settlementYearCents, -20000)
    assert.equal(ledger.totals.openCents, 0)

    const tax = await s.api<TaxReport>('/api/taxreport/2025')
    assert.equal(tax.income.paidCents, 960000 - 20000)
    assert.equal(tax.income.settlementRefundsCents, 20000)
    assert.equal(tax.income.settlementBackPaymentsCents, 0)
  } finally {
    s.stop()
  }
})

test('Zahlungen: ein Backup mit einer Datenbank von vor der Spalte kommt mit der Art „rent“ zurück', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-zahlungsart-backup-'))
  const s = await startServer()
  try {
    const file = path.join(dir, 'mietfuchs.sqlite')
    const c = await connect(file)
    const migrations = await loadMigrations()
    const bis = migrations.findIndex((m) => m.tag.endsWith('_zahlungsart'))
    if (bis < 0) assert.fail('Schritt …_zahlungsart fehlt')
    applyMigrations(c, migrations.slice(0, bis))
    c.exec(`INSERT INTO units (id, property_id, name, area_m2, participates) VALUES ('u', 'objekt-1', 'EG', 50, 1)`)
    c.exec(`INSERT INTO tenancies (id, unit_id, tenant_name, persons, start) VALUES ('t', 'u', 'Mieter', 1, '2025-01-01')`)
    c.exec(`INSERT INTO payments (id, tenancy_id, date, amount_cents) VALUES ('p1', 't', '2025-01-03', 80000), ('p2', 't', '2025-06-15', -20000)`)
    c.close()
    const zip = new AdmZip()
    zip.addFile('mietfuchs.sqlite', fs.readFileSync(file))
    const r = await restore(s, zip.toBuffer())
    assert.equal(r.status, 200, JSON.stringify(r.body))
    const alle = await s.api<Payment[]>('/api/payments')
    assert.deepEqual(alle.map((p) => [p.id, p.kind]), [['p1', 'rent'], ['p2', 'rent']])
    // Älter als der Monat laut Verwendungszweck (#281): keine Bestimmung.
    assert.deepEqual(alle.map((p) => p.designatedMonth ?? null), [null, null])
  } finally {
    s.stop()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('Zahlungen: Monat laut Verwendungszweck setzen und leeren, 400 an der Abrechnung und außerhalb, im Mietkonto wirksam, im Backup erhalten', async () => {
  const s = await startServer()
  try {
    const post = <T>(route: string, body: unknown) => s.api<T>(route, { method: 'POST', body: JSON.stringify(body) })
    const put = (id: string, body: unknown) => fetch(`${s.base}/api/payments/${id}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const eg = await post<Unit>('/api/units', { name: 'EG', areaM2: 80, participates: true })
    const t = await post<Tenancy>('/api/tenancies', {
      unitId: eg.id, tenantName: 'A', persons: 1, start: '2025-01-01', end: null,
      prepayments: [{ from: '2025-01', monthlyCents: 20000 }], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 60000 }],
    })
    // Am 01.01. 100 € (das Objekt erfasst ab Januar, #281), am 03.02. eine Monatsmiete: ohne Bestimmung deckt sie zuerst
    // die offenen Vorauszahlungen, dann die Kaltmiete Januar; beide Monate bleiben teilweise offen.
    await post('/api/payments', { tenancyId: t.id, date: '2025-01-01', amountCents: 10000 })
    const feb = await post<Payment>('/api/payments', { tenancyId: t.id, date: '2025-02-03', amountCents: 80000 })
    const guthaben = await post<Payment>('/api/payments', { tenancyId: t.id, date: '2025-06-15', amountCents: -20000, kind: 'settlement' })
    const before = (await s.api<RentLedger>('/api/rentledger/2025')).rows[0]?.months ?? assert.fail('keine Zeile')
    assert.deepEqual([before[0]?.status, before[1]?.status], ['partial', 'partial'])

    const set = await put(feb.id, { designatedMonth: '2025-02' })
    assert.equal(set.status, 200)
    assert.equal((await jsonOf<Payment>(set)).designatedMonth, '2025-02')
    const after = (await s.api<RentLedger>('/api/rentledger/2025')).rows[0]?.months ?? assert.fail('keine Zeile')
    assert.deepEqual([after[0]?.status, after[1]?.status], ['partial', 'paid'], 'die Bestimmung gilt (§ 366 Abs. 1 BGB)')

    const atSettlement = await put(guthaben.id, { designatedMonth: '2025-06' })
    assert.equal(atSettlement.status, 400)
    assert.match((await jsonOf<{ error: string }>(atSettlement)).error, /Eine Zahlung aus der Abrechnung gilt dem Saldo, nicht einem Monat\./)
    const outside = await put(feb.id, { designatedMonth: '2024-12' })
    assert.equal(outside.status, 400)
    assert.match((await jsonOf<{ error: string }>(outside)).error, /außerhalb des Mietverhältnisses\. Das Mietverhältnis besteht seit 01\.01\.2025\./)
    const form = await put(feb.id, { designatedMonth: 'Februar' })
    assert.equal(form.status, 400)

    // Im Backup erhalten: einspielen, und der Monat ist noch da.
    const backup = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
    const cleared = await put(feb.id, { designatedMonth: null })
    assert.equal(cleared.status, 200)
    assert.equal((await jsonOf<Payment>(cleared)).designatedMonth, undefined)
    const r = await restore(s, backup)
    assert.equal(r.status, 200, JSON.stringify(r.body))
    const back = await s.api<Payment[]>('/api/payments')
    assert.deepEqual(back.filter((p) => p.date !== '2025-01-01').map((p) => [p.id, p.designatedMonth ?? null]), [[feb.id, '2025-02'], [guthaben.id, null]])
  } finally {
    s.stop()
  }
})

test('Mietkonto über die Route: eine versandte Abrechnung macht die nicht gezahlte Vorauszahlung nicht mehr einzeln einforderbar (#281 E5)', async () => {
  // Fester Tag vor dem Ende der Frist 2024: Die Reife misst heute, auch in der Ansicht 2025 (Praxistest vor 0.22).
  const s = await startServerIn(fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-')), { NKA_TEST_TODAY: '2025-06-15' })
  try {
    const post = <T>(route: string, body: unknown) => s.api<T>(route, { method: 'POST', body: JSON.stringify(body) })
    const eg = await post<Unit>('/api/units', { name: 'EG', areaM2: 80, participates: true })
    const t = await post<Tenancy>('/api/tenancies', {
      unitId: eg.id, tenantName: 'A', persons: 1, start: '2024-01-01', end: '2024-12-31',
      prepayments: [{ from: '2024-01', monthlyCents: 20000 }], prepaymentOverrides: {}, baseRents: [{ from: '2024-01', monthlyCents: 60000 }],
    })
    await post('/api/costItems', { period: '2024-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 50000, key: 'area' })
    // Januar bis November gezahlt, der Dezember fehlt ganz: 200 € Vorauszahlung und 600 € Kaltmiete offen.
    for (let m = 1; m <= 11; m++) await post('/api/payments', { tenancyId: t.id, date: `2024-${String(m).padStart(2, '0')}-03`, amountCents: 80000 })
    const open = await s.api<RentLedger>('/api/rentledger/2025')
    assert.deepEqual(open.carriedOnly.map((r) => [r.openCents, r.notDemandableCents]), [[80000, 0]], 'ohne erteilte Abrechnung: alles einforderbar (Frist bis 31.12.2025)')

    // Abgeschlossen und am 01.03.2025 versandt, ohne Jahreskorrektur: Sie rechnet das Soll an. Seit #790 nur mit der
    // ausdrücklichen Wahl „bei den vereinbarten bleiben“.
    const close = (body: unknown) => fetch(`${s.base}/api/settlement/2024/close`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const asked = await close({ sentAt: '2025-03-01' })
    assert.equal(asked.status, 409)
    const { prepaymentToken } = await jsonOf<{ prepaymentToken: string }>(asked)
    const closed = await close({ sentAt: '2025-03-01', prepaymentChoice: { token: prepaymentToken, choices: { [t.id]: 'agreed' } } })
    assert.equal(closed.status, 201, JSON.stringify(await jsonOf(closed)))
    const l = await s.api<RentLedger>('/api/rentledger/2025')
    assert.deepEqual(l.carriedOnly, [{
      tenancyId: t.id, tenantName: 'A', unitName: 'EG', end: '2024-12-31', openCents: 60000, notDemandableCents: 20000,
      notDemandable: [{ reason: 'creditedAsPaid', label: '2024', cents: 20000, differenceCents: 20000 }],
    }])
    assert.equal(l.totals.openCents, 60000)
    assert.equal(l.totals.notDemandableCents, 20000)
  } finally {
    s.stop()
  }
})

// Praxistest vor 0.22: Juni ganz offen (560 € Kaltmiete + 160 € Vorauszahlung), Abrechnung 2025 mit „Gezahlte ansetzen“
// abgeschlossen und im Februar 2026 versandt. Die 160 € stecken damit in der Nachzahlung. Das Mietkonto 2025 (Kopfzahl,
// Zeile, Auszug) zählte sie trotzdem als Rückstand, weil es die Abrechnungsreife am 31.12.2025 maß, die offenen Posten
// daneben aber von heute sind; ebenso die Rückfrage beim Archivieren mit Übergang am 31.12.2025. Jede Sicht nennt nun
// 560 € Rückstand, und Rückstand + offener Posten ist, was der Mieter wirklich schuldet.
test('Mietkonto: nach „Gezahlte ansetzen“ und Versand zählt die offene Vorauszahlung in keiner Sicht als Rückstand, auch im Vorjahr', async () => {
  await withEnv({ NKA_TEST_TODAY: '2026-03-15' }, async (s) => {
    const post = <T>(route: string, body: unknown) => s.api<T>(route, { method: 'POST', body: JSON.stringify(body) })
    const eg = await post<Unit>('/api/units', { name: 'EG', areaM2: 80, participates: true })
    const t = await post<Tenancy>('/api/tenancies', {
      unitId: eg.id, tenantName: 'Schulz', persons: 1, start: '2025-01-01', end: '2025-06-30',
      prepayments: [{ from: '2025-01', monthlyCents: 16000 }], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 56000 }],
    })
    await post('/api/costItems', { period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 120000, key: 'area' })
    for (let m = 1; m <= 5; m++) await post('/api/payments', { tenancyId: t.id, date: `2025-0${m}-03`, amountCents: 72000 })
    const close = (body: unknown) => fetch(`${s.base}/api/settlement/2025/close`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const asked = await close({ sentAt: '2026-02-01' })
    assert.equal(asked.status, 409)
    const { prepaymentToken } = await jsonOf<{ prepaymentToken: string }>(asked)
    const closed = await close({ sentAt: '2026-02-01', prepaymentChoice: { token: prepaymentToken, choices: { [t.id]: 'paid' } } })
    assert.equal(closed.status, 201, JSON.stringify(await jsonOf(closed)))

    const claims = await s.api<SettlementClaims>('/api/settlement-claims')
    const claim = claims.claims.find((c) => c.tenancyId === t.id) ?? assert.fail('offener Posten fehlt')
    // Angerechnet sind die gezahlten 5 × 160 €; der Kostenanteil ist der Saldo plus diese Anrechnung.
    const costShare = claim.dueCents + 5 * 16000
    const owed = 6 * 56000 + costShare - 5 * 72000

    const l2025 = await s.api<RentLedger>('/api/rentledger/2025')
    const row = l2025.rows.find((r) => r.tenancyId === t.id) ?? assert.fail('Zeile fehlt')
    assert.deepEqual([row.arrearsCents, row.notDemandableCents, row.notDemandable.map((n) => n.reason)], [56000, 16000, ['inStatement']])
    assert.equal(l2025.totals.openCents, 56000)
    const view = await s.api<RentStatementView>(`/api/rentledger/2025/statement/${t.id}`)
    assert.deepEqual(view.statement.open.map((o) => [o.month, o.openCents]), [['2025-06', 56000]])
    assert.equal(view.statement.openTotalCents, 56000)
    assert.equal(view.reminder.totalCents, 56000)
    const l2026 = await s.api<RentLedger>('/api/rentledger/2026')
    assert.deepEqual(l2026.carriedOnly.map((c) => [c.openCents, c.notDemandableCents]), [[56000, 16000]])
    // Was offen steht, ist was er schuldet, im Vorjahr wie heute.
    assert.equal(row.arrearsCents + claim.openCents, owed)
    assert.equal((l2026.carriedOnly[0]?.openCents ?? 0) + claim.openCents, owed)

    const check = await s.api<{ items: ArchiveOpenItem[] }>('/api/properties/objekt-1/archive-check?archivedOn=2025-12-31&reason=verkauft')
    const rent = check.items.find((i) => i.kind === 'rent' && i.tenancyId === t.id) ?? assert.fail(JSON.stringify(check.items))
    assert.match(rent.text, /560,00\s€ \(Juni 2025\)$/)
  })
})

// Durchsicht S1: Die Reife misst heute, aber nur, was am 31.12. offen war und bis heute nicht gezahlt ist, steckt in der
// Abrechnung. Dezember 2025 erst am 05.01.2026 gezahlt, Abrechnung ohne Rückfrage abgeschlossen und versandt: Die 160 €
// Vorauszahlung sind gezahlt, nicht „im Saldo der Abrechnung“; zum 31.12. war der ganze Dezember Rückstand.
test('Mietkonto: im Januar gezahlter Dezember bleibt zum 31.12. ganz Rückstand, auch nach Versand der Abrechnung', async () => {
  await withEnv({ NKA_TEST_TODAY: '2026-03-15' }, async (s) => {
    const post = <T>(route: string, body: unknown) => s.api<T>(route, { method: 'POST', body: JSON.stringify(body) })
    const eg = await post<Unit>('/api/units', { name: 'EG', areaM2: 80, participates: true })
    const t = await post<Tenancy>('/api/tenancies', {
      unitId: eg.id, tenantName: 'Schulz', persons: 1, start: '2025-01-01', end: null,
      prepayments: [{ from: '2025-01', monthlyCents: 16000 }], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 56000 }],
    })
    await post('/api/costItems', { period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 120000, key: 'area' })
    for (let m = 1; m <= 11; m++) await post('/api/payments', { tenancyId: t.id, date: `2025-${String(m).padStart(2, '0')}-03`, amountCents: 72000 })
    await post('/api/payments', { tenancyId: t.id, date: '2026-01-05', amountCents: 72000 })
    const closed = await fetch(`${s.base}/api/settlement/2025/close`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sentAt: '2026-02-01' }) })
    assert.equal(closed.status, 201, JSON.stringify(await jsonOf(closed)))
    const row = (await s.api<RentLedger>('/api/rentledger/2025')).rows.find((r) => r.tenancyId === t.id) ?? assert.fail('Zeile fehlt')
    assert.deepEqual([row.arrearsCents, row.notDemandableCents, row.notDemandable], [72000, 0, []])
  })
})

// #608: „Offene Monate als bezahlt erfassen“ über die Routen. Der Server rechnet mit festem Tag (NKA_TEST_TODAY).
const markPaidPost = (s: Server, url: string, body: unknown) =>
  fetch(`${s.base}${url}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

test('Monate als bezahlt erfassen: Vorschau, Anlegen in einem Schritt mit einem Eintrag im Verlauf, 409 bei geänderter Marke, 400', async () => {
  await withEnv({ NKA_TEST_TODAY: '2025-04-20' }, async (s) => {
    const post = <T>(route: string, body: unknown) => s.api<T>(route, { method: 'POST', body: JSON.stringify(body) })
    await s.api('/api/properties/objekt-1', { method: 'PUT', body: JSON.stringify({ state: 'NW' }) })
    const eg = await post<Unit>('/api/units', { name: 'EG', areaM2: 80, participates: true })
    const og = await post<Unit>('/api/units', { name: 'OG', areaM2: 60, participates: true })
    const rents = { prepayments: [{ from: '2025-01', monthlyCents: 20000 }], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 60000 }] }
    const a = await post<Tenancy>('/api/tenancies', { unitId: eg.id, tenantName: 'Albers', persons: 1, start: '2025-01-01', end: null, ...rents })
    const b = await post<Tenancy>('/api/tenancies', { unitId: og.id, tenantName: 'Brandt', persons: 1, start: '2025-01-01', end: null, ...rents })
    await post('/api/payments', { tenancyId: a.id, date: '2025-01-03', amountCents: 80000 })
    await post('/api/payments', { tenancyId: b.id, date: '2025-01-03', amountCents: 30000, designatedMonth: '2025-01' })

    const plan = await post<MarkPaidPlan>('/api/rentledger/2025/mark-paid/plan', { tenancyIds: [a.id, b.id], through: '2025-03' })
    assert.deepEqual(plan.payments.map((p) => [p.tenantName, p.month, p.date, p.amountCents]), [
      ['Albers', '2025-02', '2025-02-05', 80000],
      ['Albers', '2025-03', '2025-03-05', 80000],
      ['Brandt', '2025-01', '2025-01-06', 50000],
      ['Brandt', '2025-02', '2025-02-05', 80000],
      ['Brandt', '2025-03', '2025-03-05', 80000],
    ])
    assert.equal(plan.totalCents, 370000)
    assert.deepEqual(plan.unresolved, [])
    assert.deepEqual(plan.othersAffected, [])
    assert.match(plan.token, /^[0-9a-f]{32}$/)

    // 400: kein Mietverhältnis, fremdes Mietverhältnis, Monat nach dem laufenden, anderes Jahr, keine Marke.
    const refused = async (url: string, body: unknown, text: RegExp) => {
      const res = await markPaidPost(s, url, body)
      assert.equal(res.status, 400, url)
      assert.match(await errorFrom(res), text)
    }
    await refused('/api/rentledger/2025/mark-paid/plan', { tenancyIds: [], through: '2025-03' }, /Wählen Sie mindestens ein Mietverhältnis/)
    await refused('/api/rentledger/2025/mark-paid/plan', { tenancyIds: ['gibt-es-nicht'], through: '2025-03' }, /gehört nicht zu diesem Objekt/)
    await refused('/api/rentledger/2025/mark-paid/plan', { tenancyIds: [a.id], through: '2025-05' }, /nicht nach dem laufenden Monat/)
    await refused('/api/rentledger/2025/mark-paid/plan', { tenancyIds: [a.id], through: '2024-12' }, /im Jahr 2025/)
    await refused('/api/rentledger/2025/mark-paid', { tenancyIds: [a.id], through: '2025-03' }, /zuerst die Vorschau/)

    // Ändert sich der Bestand nach der Vorschau, 409 mit der neuen Vorschau; nichts angelegt.
    await post('/api/payments', { tenancyId: a.id, date: '2025-02-04', amountCents: 80000 })
    const stale = await markPaidPost(s, '/api/rentledger/2025/mark-paid', { tenancyIds: [a.id, b.id], through: '2025-03', token: plan.token })
    assert.equal(stale.status, 409)
    const staleBody = await jsonOf<{ error: string, plan: MarkPaidPlan }>(stale)
    assert.match(staleBody.error, /Der Stand hat sich geändert/)
    assert.equal(staleBody.plan.payments.length, 4, 'Februar von Albers ist inzwischen bezahlt')
    assert.equal((await s.api<Payment[]>('/api/payments')).length, 3)

    const created = await markPaidPost(s, '/api/rentledger/2025/mark-paid', { tenancyIds: [a.id, b.id], through: '2025-03', token: staleBody.plan.token })
    assert.equal(created.status, 200, await created.clone().text())
    const done = await jsonOf<{ ok: boolean, count: number, groupId: number | null, payments: (MarkPaidPayment & { id: string })[] }>(created)
    assert.equal(done.count, 4)
    const stored = await s.api<Payment[]>('/api/payments')
    assert.equal(stored.length, 7)
    const added = stored.filter((p) => done.payments.some((d) => d.id === p.id))
    assert.deepEqual(added.map((p) => [p.tenancyId, p.date, p.amountCents, p.kind, p.designatedMonth, p.note]).sort(), [
      [a.id, '2025-03-05', 80000, 'rent', '2025-03', 'als bezahlt erfasst'],
      [b.id, '2025-01-06', 50000, 'rent', '2025-01', 'als bezahlt erfasst'],
      [b.id, '2025-02-05', 80000, 'rent', '2025-02', 'als bezahlt erfasst'],
      [b.id, '2025-03-05', 80000, 'rent', '2025-03', 'als bezahlt erfasst'],
    ].sort())
    const ledger = await s.api<RentLedger>('/api/rentledger/2025')
    for (const row of ledger.rows) assert.deepEqual(row.months.slice(0, 3).map((m) => m.status), ['paid', 'paid', 'paid'], row.tenantName)

    // Ein Eintrag im Verlauf, mit der Zahl; danach ist nichts mehr offen.
    const [newest] = await journalOf(s)
    assert.equal(newest?.title, '4 Mietzahlungen als bezahlt erfasst')
    assert.equal(newest?.rows, 4)
    // #1004: Die Antwort nennt die Gruppe, damit die Seite genau diesen Lauf zurücknehmen kann
    assert.equal(done.groupId, newest?.id)
    const again = await post<MarkPaidPlan>('/api/rentledger/2025/mark-paid/plan', { tenancyIds: [a.id, b.id], through: '2025-03' })
    assert.deepEqual(again.payments, [])
    // Rückgängig nimmt alle vier zurück.
    await revert(s, newest?.id ?? assert.fail('kein Eintrag'))
    assert.equal((await s.api<Payment[]>('/api/payments')).length, 3)
  })
})

test('Monate als bezahlt erfassen: Zahlungen ganz oder gar nicht; bei einem Fehler wird keine angelegt', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-als-bezahlt-'))
  const opened = await openFreshDatabase(dataDir)
  try {
    await opened.write(async (db) => {
      await createEntity(db, 'units', 'u', { propertyId: 'objekt-1', name: 'EG', areaM2: 50, participates: true })
      await createEntity(db, 'tenancies', 't', { unitId: 'u', tenantName: 'Mieter', persons: 1, start: '2025-01-01' })
    })
    let n = 0
    const ids = () => `p${++n}`
    const good = { tenancyId: 't', date: '2025-01-06', amountCents: 80000, kind: 'rent', designatedMonth: '2025-01', note: 'als bezahlt erfasst' }
    // Der zweite Rumpf nennt einen Monat außerhalb des Mietverhältnisses: `guardPayment` lehnt ab.
    await assert.rejects(opened.write((db) => insertPayments(db, [good, { ...good, designatedMonth: '2024-12' }], ids, 'x')), /außerhalb des Mietverhältnisses/)
    assert.deepEqual(await opened.read(readPayments), [])
    assert.deepEqual((await opened.write((db) => insertPayments(db, [good, { ...good, date: '2025-02-05', designatedMonth: '2025-02' }], ids, 'x'))).ids, ['p3', 'p4'])
    assert.equal((await opened.read(readPayments)).length, 2)
  } finally {
    opened.close()
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
})

test('Monate als bezahlt erfassen (Durchsicht M1): die Vorschau für 2025 nennt, was sich im Mietkonto 2026 ändert', async () => {
  await withEnv({ NKA_TEST_TODAY: '2026-11-08' }, async (s) => {
    const post = <T>(route: string, body: unknown) => s.api<T>(route, { method: 'POST', body: JSON.stringify(body) })
    const eg = await post<Unit>('/api/units', { name: 'EG', areaM2: 80, participates: true })
    const og = await post<Unit>('/api/units', { name: 'OG', areaM2: 60, participates: true })
    const rents = (from: string) => ({ prepayments: [{ from, monthlyCents: 20000 }], prepaymentOverrides: {}, baseRents: [{ from, monthlyCents: 60000 }] })
    const a = await post<Tenancy>('/api/tenancies', { unitId: eg.id, tenantName: 'Albers', persons: 1, start: '2020-01-01', end: null, ...rents('2020-01') })
    const b = await post<Tenancy>('/api/tenancies', { unitId: og.id, tenantName: 'Brandt', persons: 1, start: '2026-01-01', end: null, ...rents('2026-01') })
    for (const m of ['06', '07', '08', '09', '10']) {
      await post('/api/payments', { tenancyId: a.id, date: `2026-${m}-03`, amountCents: 80000 })
      await post('/api/payments', { tenancyId: b.id, date: `2026-${m}-03`, amountCents: 80000 })
    }
    const before = await s.api<RentLedger>('/api/rentledger/2026')
    const plan = await post<MarkPaidPlan>('/api/rentledger/2025/mark-paid/plan', { tenancyIds: [a.id], through: '2025-12' })
    assert.equal(plan.payments.length, 12)
    assert.deepEqual(plan.othersAffected.map((x) => [x.tenantName, x.year, x.reason, x.beforeCents]),
      [['Albers', 2026, 'recordingStart', before.rows.find((r) => r.tenancyId === a.id)?.arrearsCents], ['Brandt', 2026, 'recordingStart', before.rows.find((r) => r.tenancyId === b.id)?.arrearsCents]])
    const res = await markPaidPost(s, '/api/rentledger/2025/mark-paid', { tenancyIds: [a.id], through: '2025-12', token: plan.token })
    assert.equal(res.status, 200)
    const after = await s.api<RentLedger>('/api/rentledger/2026')
    assert.deepEqual(after.rows.map((r) => [r.tenantName, r.arrearsCents]), plan.othersAffected.map((x) => [x.tenantName, x.afterCents]), 'die Vorschau nannte die Beträge danach')
  })
})

// Auszug des Mietkontos und Zahlungserinnerung (#696): die Zahlen der Route sind die des Mietkontos; die Erinnerung
// kommt immer aus der Ansicht des laufenden Jahres, auch wenn ein vergangenes Jahr gezeigt wird; nichts wird gespeichert.
test('Mietkonto-Auszug: Zeile wie im Mietkonto, Erinnerung aus dem laufenden Jahr, auch für Ausgezogene, 404 ohne Mietverhältnis', async () => {
  await withEnv({ NKA_TEST_TODAY: '2026-03-20' }, async (s) => {
    const post = <T>(route: string, body: unknown) => s.api<T>(route, { method: 'POST', body: JSON.stringify(body) })
    const eg = await post<Unit>('/api/units', { name: 'EG', areaM2: 80, participates: true })
    const og = await post<Unit>('/api/units', { name: 'OG', areaM2: 60, participates: true })
    const tenancy = (unitId: string, tenantName: string, end: string | null) => post<Tenancy>('/api/tenancies', {
      unitId, tenantName, persons: 1, start: '2025-01-01', end,
      prepayments: [{ from: '2025-01', monthlyCents: 10000 }], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 50000 }],
    })
    const a = await tenancy(eg.id, 'A', null)
    const gone = await tenancy(og.id, 'Ausgezogen', '2025-10-31')
    // A zahlt 2025 bis November, im Januar 2026 den Dezember nach; Januar bis März 2026 fehlen.
    for (let m = 1; m <= 11; m++) await post('/api/payments', { tenancyId: a.id, date: `2025-${String(m).padStart(2, '0')}-03`, amountCents: 60000 })
    await post('/api/payments', { tenancyId: a.id, date: '2026-01-10', amountCents: 60000, designatedMonth: '2025-12' })
    for (let m = 1; m <= 8; m++) await post('/api/payments', { tenancyId: gone.id, date: `2025-${String(m).padStart(2, '0')}-03`, amountCents: 60000 })
    const journalBefore = (await journalOf(s)).length

    const ledger2025 = await s.api<RentLedger>('/api/rentledger/2025')
    const ledger2026 = await s.api<RentLedger>('/api/rentledger/2026')
    const old = await s.api<RentStatementView>(`/api/rentledger/2025/statement/${a.id}`)
    assert.deepEqual(old.statement.row, ledger2025.rows.find((r) => r.tenancyId === a.id))
    // Zum 31.12.2025 war der Dezember offen; heute ist er bezahlt, offen sind Januar bis März 2026.
    assert.deepEqual(old.statement.open.map((o) => o.month), ['2025-12'])
    // Der Auszug eines vergangenen Jahres steht wie die Ansicht zum 31.12.: Der Dezember bleibt dort offen, ohne die
    // Zahlung von 2026; der Tag der späteren Deckung kommt aus der Zeile (`paidLaterOn`), der Brief nennt ihn.
    assert.equal(old.statement.months[11]?.openCents, 60000)
    assert.deepEqual(old.statement.months[11]?.payments, [])
    assert.equal(old.statement.row?.months[11]?.paidLaterOn, '2026-01-10')
    assert.deepEqual(old.reminder.open.map((o) => [o.month, o.openCents]), [['2026-01', 60000], ['2026-02', 60000], ['2026-03', 60000]])
    assert.equal(old.reminder.totalCents, ledger2026.rows.find((r) => r.tenancyId === a.id)?.arrearsCents)
    assert.equal(old.reminder.asOf, '2026-03-20')
    assert.ok(old.reminder.open.every((o) => typeof o.dueOn === 'string'))

    const left = await s.api<RentStatementView>(`/api/rentledger/2026/statement/${gone.id}`)
    assert.equal(left.statement.row, null)
    assert.equal(left.reminder.totalCents, ledger2026.carriedOnly.find((r) => r.tenancyId === gone.id)?.openCents)
    assert.equal(left.reminder.totalCents, 120000)
    assert.deepEqual(left.reminder.open.map((o) => o.month), ['2025-09', '2025-10'])
    // #1140: auch ohne Zeile im Jahr sagt der Auszug, was das Konto führt
    assert.deepEqual(left.statement.account, { notDemandableCents: 0, notDemandable: [], deferredCents: 0, closingBalanceCents: -120000 })

    // Mietkonto ab Januar 2025 geführt, wie der Mietbeginn; der Ausgezogene hat für 2026 nichts vorausgezahlt
    assert.deepEqual(left.statement.recording, { rentRecorded: true, from: null, rentReceivedCents: 480000, afterAsOf: false, prepaid: [] })
    assert.equal(left.depositRentCents, 0)

    const missing = await fetch(`${s.base}/api/rentledger/2026/statement/fremd`)
    assert.equal(missing.status, 404)
    assert.match((await jsonOf<{ error: string }>(missing)).error, /Mietverhältnis gibt es in diesem Objekt nicht/)
    assert.equal((await journalOf(s)).length, journalBefore, 'der Auszug schreibt nichts in den Verlauf')
    // #1140: Was im Jahr aus der Kaution auf die Miete verrechnet ist, steht im Gezahlten und daneben
    await post('/api/deposit-entries', { tenancyId: a.id, date: '2025-01-02', kind: 'received', amountCents: 100000 })
    await post('/api/deposit-entries', { tenancyId: a.id, date: '2026-03-10', kind: 'applied', purpose: 'rent', amountCents: 25000 })
    const applied = await s.api<RentStatementView>(`/api/rentledger/2026/statement/${a.id}`)
    assert.equal(applied.depositRentCents, 25000)
    assert.equal(applied.statement.row?.paidYearCents, 85000)
  })
})

// Durchsicht S2: Der Auszug gilt nur dem gewählten Objekt. Ein Mietverhältnis eines anderen Objekts gibt die Route mit
// dessen Kennung nicht heraus (404, kein Name, keine Zahl); mit seinem eigenen Objekt schon.
test('Mietkonto-Auszug: Mietverhältnis eines anderen Objekts mit ?property= ergibt 404 und liefert nichts aus', async () => {
  await withEnv({ NKA_TEST_TODAY: '2026-03-20' }, async (s) => {
    const post = <T>(route: string, body: unknown) => s.api<T>(route, { method: 'POST', body: JSON.stringify(body) })
    const [haus] = await s.api<Property[]>('/api/properties')
    if (!haus) return assert.fail('kein Objekt')
    const zwei = await post<Property>('/api/properties', { name: 'Haus Zwei', kind: 'mehrfamilienhaus', address: '' })
    const unit = await post<Unit>(`/api/units?property=${zwei.id}`, { name: 'EG', areaM2: 80, participates: true })
    const fremd = await post<Tenancy>(`/api/tenancies?property=${zwei.id}`, {
      unitId: unit.id, tenantName: 'Mieterin Zwei', persons: 1, start: '2025-01-01', end: null,
      prepayments: [{ from: '2025-01', monthlyCents: 10000 }], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 50000 }],
    })
    const own = await s.api<RentStatementView>(`/api/rentledger/2026/statement/${fremd.id}?property=${zwei.id}`)
    assert.equal(own.statement.tenantName, 'Mieterin Zwei')
    const res = await fetch(`${s.base}/api/rentledger/2026/statement/${fremd.id}?property=${haus.id}`)
    assert.equal(res.status, 404)
    assert.doesNotMatch(await res.text(), /Mieterin Zwei|50000|60000|statement|reminder/)
  })
})
