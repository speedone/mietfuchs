// Mieter mit Hauswarttätigkeiten über die Routen (#830): Tätigkeiten (je Art ab und bis) und Vergütung werden am
// Mietverhältnis gespeichert und geliefert, die Markierung „vom Mieter als Hauswart erledigt“ an der Kostenposition, ein Teilrumpf lässt sie stehen, `null` entfernt sie, Unbekanntes ist eine 400 mit Satz. Abrechnung,
// Mietkonto und Steuerübersicht lesen sie über denselben Schnappschuss.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { CaretakerTaskSpan, CostItem, DepositStatementInfo, Payment, RentLedger, Settlement, TaxReport, Tenancy, Unit } from '../../shared/types.ts'
import { tenancyStamp } from '../../shared/tenancyStamp.ts'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { jsonOf, startServer, startServerIn } from '../testing/api.ts'

test('Hauswarttätigkeit: gespeichert, Teilrumpf lässt stehen, null entfernt, Unbekanntes 400; Abrechnung, Mietkonto und Steuer folgen', async () => {
  const s = await startServer()
  try {
    const post = <T>(route: string, body: unknown) => s.api<T>(route, { method: 'POST', body: JSON.stringify(body) })
    const put = <T>(route: string, body: unknown) => s.api<T>(route, { method: 'PUT', body: JSON.stringify(body) })
    const raw = (route: string, body: unknown) => fetch(`${s.base}${route}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const eg = await post<Unit>('/api/units', { name: 'EG', areaM2: 50, participates: true })
    const og = await post<Unit>('/api/units', { name: 'OG', areaM2: 50, participates: true })
    const tenancyBody = (unitId: string, tenantName: string) => ({
      unitId, tenantName, persons: 1, start: '2025-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 50000 }],
    })
    const a = await post<Tenancy>('/api/tenancies', tenancyBody(eg.id, 'Becker'))
    const b = await post<Tenancy>('/api/tenancies', tenancyBody(og.id, 'Yilmaz'))
    assert.equal(a.caretakerTasks, undefined, 'ohne Angabe keine Hauswarttätigkeit')
    assert.equal(a.caretakerFees, undefined)

    const garden: CaretakerTaskSpan = { task: 'Gartenpflege', from: '2025-01' }
    const stairs: CaretakerTaskSpan = { task: 'Gebäudereinigung', from: '2024-01', until: '2024-12' }
    const tasks: CaretakerTaskSpan[] = [garden, stairs]
    const t1 = await put<Tenancy>(`/api/tenancies/${a.id}`, {
      caretakerTasks: [garden, { ...stairs, until: '2024-12' }],
      caretakerFees: [{ from: '2025-01', monthlyCents: 5000 }],
    })
    assert.deepEqual(t1.caretakerTasks, tasks, 'sortiert nach Art und Beginn')
    assert.deepEqual(t1.caretakerFees, [{ from: '2025-01', monthlyCents: 5000 }])
    const t2 = await put<Tenancy>(`/api/tenancies/${a.id}`, { tenantName: 'Becker, Anna' })
    assert.deepEqual(t2.caretakerTasks, tasks, 'ein Teilrumpf lässt die Angabe stehen')
    assert.equal(t2.caretakerFees?.length, 1)
    // Durchsicht K1: Ein offenes Formular mit dem Stand vor den Hauswarttätigkeiten überschreibt sie nicht (409).
    const stale = await raw(`/api/tenancies/${a.id}`, { ifUnchanged: tenancyStamp(a), caretakerTasks: null, caretakerFees: [] })
    assert.equal(stale.status, 409)
    const liste = await s.api<Tenancy[]>('/api/tenancies')
    assert.deepEqual(liste.find((t) => t.id === a.id)?.caretakerTasks, tasks)

    for (const [body, text] of [
      [{ caretakerTasks: [{ task: 'Hausverwaltung', from: '2025-01' }] }, /^Hauswarttätigkeit: /],
      [{ caretakerTasks: ['Gartenpflege'] }, /^Hauswarttätigkeit: /],
      [{ caretakerTasks: [{ task: 'Gartenpflege', from: '2025-06', until: '2025-05' }] }, /vor dem Monat „ab“/],
      [{ caretakerTasks: [{ task: 'Gartenpflege', from: '2025-01' }, { task: 'Gartenpflege', from: '2025-06' }] }, /überschneiden sich/],
      [{ caretakerTasks: 'Gartenpflege' }, /Liste/],
      [{ caretakerFees: [{ from: '2025-13', monthlyCents: 5000 }] }, /^Vergütung für Hauswarttätigkeiten: /],
      [{ caretakerFees: [{ from: '2025-01', monthlyCents: -1 }] }, /^Vergütung für Hauswarttätigkeiten: /],
    ] as const) {
      const res = await raw(`/api/tenancies/${a.id}`, body)
      assert.equal(res.status, 400, JSON.stringify(body))
      assert.match((await jsonOf<{ error: string }>(res)).error, text)
    }
    assert.deepEqual((await s.api<Tenancy[]>('/api/tenancies')).find((t) => t.id === a.id)?.caretakerTasks, tasks, 'nach der Ablehnung unverändert')

    // Abrechnung: Gartenpflege 1.000 € nach Fläche. Becker pflegt den Garten selbst, Yilmaz trägt wie bisher 500 €.
    // Ohne Markierung an der Position trägt Becker wie jeder andere (Durchsicht M2).
    const garten = await post<CostItem>('/api/costItems', { year: 2025, category: 'Gartenpflege', description: 'Gartenpflege', amountCents: 100000, key: 'area' })
    assert.equal(garten.doneByCaretaker, undefined)
    const vorher = await s.api<Settlement>('/api/settlement/2025')
    assert.equal(vorher.statements.find((x) => x.tenancyId === a.id)?.rows.reduce((sum, r) => sum + r.shareCents, 0), 50000)
    const markiert = await put<CostItem>(`/api/costItems/${garten.id}`, { doneByCaretaker: true })
    assert.equal(markiert.doneByCaretaker, true)
    assert.equal((await put<CostItem>(`/api/costItems/${garten.id}`, { description: 'Gartenpflege 2025' })).doneByCaretaker, true, 'ein Teilrumpf lässt die Markierung stehen')
    // Gegenprüfung: Ein Wechsel der Kostenart setzt sie zurück, auch zwischen zwei Tätigkeiten.
    const versuch = await post<CostItem>('/api/costItems', { year: 2025, category: 'Gartenpflege', description: 'Probe', amountCents: 0, key: 'area', doneByCaretaker: true })
    assert.equal(versuch.doneByCaretaker, true)
    assert.equal((await put<CostItem>(`/api/costItems/${versuch.id}`, { category: 'Gebäudereinigung' })).doneByCaretaker, undefined)
    assert.equal((await put<CostItem>(`/api/costItems/${versuch.id}`, { category: 'Gartenpflege', doneByCaretaker: true })).doneByCaretaker, true, 'ausdrücklich mitgeschickt gilt die Angabe')
    await s.api(`/api/costItems/${versuch.id}`, { method: 'DELETE' })
    // Bei einer Kostenart ohne Hauswarttätigkeit fällt sie weg.
    const grund = await post<CostItem>('/api/costItems', { year: 2025, category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 0, key: 'area', doneByCaretaker: true })
    assert.equal(grund.doneByCaretaker, undefined)
    const st = await s.api<Settlement>('/api/settlement/2025')
    const share = (tenancyId: string) => st.statements.find((x) => x.tenancyId === tenancyId)?.rows.reduce((sum, r) => sum + r.shareCents, 0)
    assert.equal(share(a.id), 0)
    assert.equal(share(b.id), 50000)
    const codes = (st.notices ?? []).map((n) => n.code)
    assert.ok(codes.includes('caretaker.exempt'), codes.join(', '))
    assert.ok(codes.includes('caretaker.fee'), codes.join(', '))

    // Mietkonto: Becker überweist 450 €, Yilmaz 500 €; die verrechnete Vergütung deckt den Rest.
    for (let m = 1; m <= 12; m++) {
      const date = `2025-${String(m).padStart(2, '0')}-03`
      await post<Payment>('/api/payments', { tenancyId: a.id, date, amountCents: 45000, kind: 'rent' })
      await post<Payment>('/api/payments', { tenancyId: b.id, date, amountCents: 50000, kind: 'rent' })
    }
    const ledger = await s.api<RentLedger>('/api/rentledger/2025')
    const row = ledger.rows.find((r) => r.tenancyId === a.id) ?? assert.fail('keine Zeile für Becker')
    assert.equal(row.caretakerOffsetCents, 60000)
    assert.equal(row.paidYearCents, 600000)
    assert.equal(row.arrearsCents, 0)
    // Die Verrechnung ist keine erfasste Zahlung: Die Liste der Zahlungen kennt sie nicht.
    assert.equal((await s.api<Payment[]>('/api/payments')).filter((p) => p.tenancyId === a.id).length, 12)

    const tax = await s.api<TaxReport>('/api/taxreport/2025')
    assert.equal(tax.income.paidCents, 1200000)

    const t3 = await put<Tenancy>(`/api/tenancies/${a.id}`, { caretakerTasks: null, caretakerFees: [] })
    assert.equal(t3.caretakerTasks, undefined)
    assert.equal(t3.caretakerFees, undefined)
    const ohne = await s.api<Settlement>('/api/settlement/2025')
    assert.equal(ohne.statements.find((x) => x.tenancyId === a.id)?.rows.reduce((sum, r) => sum + r.shareCents, 0), 50000)
    assert.equal((await s.api<RentLedger>('/api/rentledger/2025')).rows.find((r) => r.tenancyId === a.id)?.arrearsCents, 60000)
  } finally {
    await s.stop()
  }
})

// Gegenprüfung von M1: Die Kautionsaufstellung nimmt den Endsaldo zum 31.12. als Schuld. Mit dem Stichtag 15.10.2026 darf
// die Verrechnung von November und Dezember dort nicht fehlen: offen 800 €, nicht 1.000 €.
test('Hauswartvergütung: die Kautionsaufstellung rechnet die Verrechnung bis Dezember mit', async () => {
  const s = await startServerIn(fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-')), { NKA_TEST_TODAY: '2026-10-15' })
  try {
    const post = <T>(route: string, body: unknown) => s.api<T>(route, { method: 'POST', body: JSON.stringify(body) })
    const eg = await post<Unit>('/api/units', { name: 'EG', areaM2: 50, participates: true })
    const t = await post<Tenancy>('/api/tenancies', {
      unitId: eg.id, tenantName: 'Becker', persons: 1, start: '2026-01-01', end: '2026-12-31', prepayments: [], prepaymentOverrides: {},
      baseRents: [{ from: '2026-01', monthlyCents: 50000 }], caretakerFees: [{ from: '2026-01', monthlyCents: 10000 }],
    })
    for (let m = 1; m <= 10; m++) await post<Payment>('/api/payments', { tenancyId: t.id, date: `2026-${String(m).padStart(2, '0')}-03`, amountCents: 40000, kind: 'rent' })
    const info = (await s.api<DepositStatementInfo[]>('/api/deposit-entries/statements')).find((x) => x.tenancyId === t.id) ?? assert.fail('keine Aufstellung')
    assert.equal(info.openRentCents, 80000)
  } finally {
    await s.stop()
  }
})
