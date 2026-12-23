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
import { once } from 'node:events'
import type { CustomReminder, Property, RentStatementView, TaxOverview, Tenancy, Unit, UpcomingDeadlines } from '../../shared/types.ts'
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
    // #991: Der Verlauf sagt, was geschah, wie Knopf und Mitteilung
    const newest = async () => (await s.api<{ title: string }[]>('/api/journal?limit=1'))[0]?.title ?? ''
    assert.match(await newest(), /^Objekt archiviert/)
    // `PUT /api/properties/:id` ändert den Schalter nie (Bearbeiten bleibt möglich)
    await s.api(`/api/properties/${p.id}`, { method: 'PUT', body: JSON.stringify({ name: 'Lindenstraße 1', archivedOn: null }) })
    assert.equal((await propertyOf(s, p.id)).archivedOn, '2026-06-30')
    assert.equal((await send(s, 'PUT', '/api/properties/gibtsnicht/archive', { archivedOn: null })).status, 404)
    assert.equal((await send(s, 'PUT', `/api/properties/${p.id}/archive`, { archivedOn: null })).status, 200)
    assert.match(await newest(), /^Objekt wiederhergestellt/)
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

// Integrationsdurchsicht 0.22 (Geld, Muss): verkauft mit Übergang 31.12.2025, die Mietverhältnisse laufen ohne Ende
// weiter (§ 566 Abs. 1 BGB: der Erwerber tritt ein), ab 2026 ist keine Zahlung erfasst, heute 15.09.2026. Die
// Rückfrage nennt die bis zum Übergang offenen Monate. Seit #1161 endet das Mietkonto ohne Mietende mit dem Übergang, damit auch die
// gedachte Verrechnung und die Zeile der Anlage V im Jahr danach.
test('Verkauft mit laufenden Mietverhältnissen (#1161): Rückfrage nennt offene Monate; danach steht keine Miete mehr offen; Tag ändern und Wiederherstellen stellt den Stand her', async () => {
  const s = await startServerIn(fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-')), { NKA_TEST_TODAY: '2026-09-15' })
  try {
    const [p] = await s.api<Property[]>('/api/properties')
    if (!p) return assert.fail('kein Objekt')
    await post<Property>(s, '/api/properties', { name: 'Ahornweg', kind: 'mfh', address: '' })
    const u1 = await post<Unit>(s, `/api/units?property=${p.id}`, { name: 'EG', areaM2: 60, participates: true })
    const u2 = await post<Unit>(s, `/api/units?property=${p.id}`, { name: 'OG', areaM2: 60, participates: true })
    const a = await post<Tenancy>(s, `/api/tenancies?property=${p.id}`, {
      unitId: u1.id, tenantName: 'Schulz', persons: 1, start: '2024-01-01', end: null, prepaymentOverrides: {},
      baseRents: [{ from: '2024-01', monthlyCents: 60000 }], prepayments: [{ from: '2024-01', monthlyCents: 5000 }],
      parking: 'separate', parkingRents: [{ from: '2024-01', monthlyCents: 5000 }],
    })
    const b = await post<Tenancy>(s, `/api/tenancies?property=${p.id}`, {
      unitId: u2.id, tenantName: 'Weber', persons: 1, start: '2024-01-01', end: null, prepaymentOverrides: {},
      baseRents: [{ from: '2024-01', monthlyCents: 55000 }], prepayments: [{ from: '2024-01', monthlyCents: 5000 }],
      caretakerFees: [{ from: '2024-01', monthlyCents: 10000 }],
    })
    // 2025 voll gezahlt, nur Schulz bleibt den November schuldig
    for (let m = 1; m <= 12; m++) {
      const date = `2025-${String(m).padStart(2, '0')}-03`
      if (m !== 11) await post(s, '/api/payments', { tenancyId: a.id, date, amountCents: 70000, kind: 'rent' })
      await post(s, '/api/payments', { tenancyId: b.id, date, amountCents: 50000, kind: 'rent' })
    }
    // Vor dem Archivieren mit dem Übergang aus dem Fenster
    const check = await s.api<{ items: ArchiveOpenItem[] }>(`/api/properties/${p.id}/archive-check?archivedOn=2025-12-31&reason=verkauft`)
    const of = (kind: string) => check.items.filter((i) => i.kind === kind)
    // Laufende Mietverhältnisse sind nichts Offenes: Das Mietkonto endet mit dem Übergang von selbst.
    assert.deepEqual(of('tenancy'), [], JSON.stringify(check.items))
    const rent = of('rent')
    assert.equal(rent.length, 1, JSON.stringify(check.items))
    assert.match(rent[0]?.text ?? '', /Schulz/)
    assert.match(rent[0]?.text ?? '', /700,00\s€/)
    assert.match(rent[0]?.text ?? '', /November bis Dezember 2025/)
    type Ledger = { rows: { tenancyId: string, arrearsCents: number, rentTransfer?: { from: string, whole?: true } }[], totals: { openCents: number, sollYearCents: number } }
    const ledger = (year: number) => s.api<Ledger>(`/api/rentledger/${year}?property=${p.id}`)
    const archive = (body: object) => send(s, 'PUT', `/api/properties/${p.id}/archive`, body)
    const plain = { 2025: await ledger(2025), 2026: await ledger(2026) }
    assert.ok(plain[2026].totals.openCents > 70000)
    // Selbst genutzt: derselbe Vermieter, dieselben Zahlen
    await archive({ archivedOn: '2025-12-31', reason: 'selbstgenutzt' })
    assert.deepEqual(await ledger(2026), plain[2026])

    await archive({ archivedOn: '2025-12-31', reason: 'verkauft' })
    const sold = await ledger(2026)
    assert.equal(sold.totals.openCents, 70000, 'nur der November')
    assert.ok(sold.rows.every((r) => r.rentTransfer?.from === '2026-01' && r.rentTransfer.whole === true))
    assert.deepEqual((await ledger(2025)).rows, plain[2025].rows, 'das Jahr davor ist unverändert')
    // Zahlungserinnerung: nichts nach dem Übergang (die Dezemberzahlung tilgte zuerst den November, § 366)
    const letter = await s.api<RentStatementView>(`/api/rentledger/2026/statement/${a.id}?property=${p.id}`)
    assert.deepEqual(letter.reminder.open.map((o) => o.month), ['2025-11', '2025-12'])
    assert.equal(letter.reminder.totalCents, 70000)
    // Steuer 2026: keine gedachte Verrechnung, kein Soll, keine Anlage V
    const tax = await s.api<{ income: { paidCents: number, sollCents: number } }>(`/api/taxreport/2026?property=${p.id}`)
    assert.deepEqual([tax.income.paidCents, tax.income.sollCents], [0, 0])
    const overview = await s.api<TaxOverview>('/api/tax/overview?year=2026')
    const row = overview.rows.find((r) => r.propertyId === p.id)
    if (!row || !row.ok) return assert.fail(JSON.stringify(row))
    assert.deepEqual([row.hasRental, row.number, overview.totals.sollCents], [false, null, 0])
    const y2025 = (await s.api<TaxOverview>('/api/tax/overview?year=2025')).rows.find((r) => r.propertyId === p.id)
    assert.ok(y2025 && y2025.ok && y2025.hasRental && y2025.number === 1, JSON.stringify(y2025))
    // Der Rückstand bis zum Übergang bleibt genannt, sonst nichts zu Miete und Mietverhältnis
    const done = await s.api<{ items: ArchiveOpenItem[] }>(`/api/properties/${p.id}/archive-check`)
    assert.deepEqual(done.items.filter((i) => ['rent', 'tenancy', 'installment'].includes(i.kind)).map((i) => i.kind), ['rent'])

    // Anderer Tag: Januar bis März gehören wieder dem bisherigen Vermieter
    await archive({ archivedOn: '2026-03-31', reason: 'verkauft' })
    const moved = await ledger(2026)
    assert.equal(moved.rows.find((r) => r.tenancyId === a.id)?.arrearsCents, 70000 + 3 * 70000)
    // Wiederherstellen: der alte Stand
    await archive({ archivedOn: null })
    assert.deepEqual({ 2025: await ledger(2025), 2026: await ledger(2026) }, plain)
  } finally {
    s.stop()
  }
})

// Durchsicht #802, Befund 1 (Muss): Ohne eine erfasste Mietzahlung führt das Objekt kein Mietkonto (wie `ledgerInUse` in
// calc.ts und die Seite Mietkonto); die Rückfrage nennt dann keinen Rückstand, sonst stünde die ganze Miete als offen da.
test('Rückfrage: ohne erfasste Mietzahlung kein Rückstand im Mietkonto', async () => {
  const { s, p } = await setup()
  try {
    const check = await s.api<{ items: ArchiveOpenItem[] }>(`/api/properties/${p.id}/archive-check?archivedOn=2026-06-30&reason=verkauft`)
    assert.ok(!check.items.some((i) => i.kind === 'rent'), JSON.stringify(check.items))
  } finally {
    s.stop()
  }
})

// Durchsicht #802, Befund 3, nach der rechtlichen Nachprüfung (M1): Ob die Kaution übergeht (§ 566a BGB) oder beim
// Veräußerer bleibt, hängt am Auszug vor der Eintragung (BGH VIII ZR 219/06, Leitsatz a); beides kennt Mietfuchs nicht.
// Ein Mietende am oder nach dem Übergang eines verkauften oder übertragenen Objekts bleibt deshalb in Demnächst fällig,
// gekennzeichnet (`acquirer`), statt zu verschwinden.
test('Verkauft, Mietende am Übergang: Kaution bleibt in Demnächst fällig, gekennzeichnet', async () => {
  const { s, p, t } = await setup()
  try {
    await post(s, '/api/deposit-entries', { tenancyId: t.id, date: '2024-01-01', kind: 'received', amountCents: 150000 })
    await s.api(`/api/tenancies/${t.id}?property=${p.id}`, { method: 'PUT', body: JSON.stringify({ end: '2026-06-30' }) })
    const plain = await s.api<UpcomingDeadlines>(`/api/upcoming?property=${p.id}`)
    assert.ok(plain.items.some((i) => i.kind === 'deposit'), JSON.stringify(plain.items))
    await send(s, 'PUT', `/api/properties/${p.id}/archive`, { archivedOn: '2026-06-30', reason: 'selbstgenutzt' })
    const own = await s.api<UpcomingDeadlines>(`/api/upcoming?property=${p.id}`)
    assert.ok(own.items.some((i) => i.kind === 'deposit'), JSON.stringify(own.items))
    await send(s, 'PUT', `/api/properties/${p.id}/archive`, { archivedOn: null })
    await send(s, 'PUT', `/api/properties/${p.id}/archive`, { archivedOn: '2026-06-30', reason: 'verkauft' })
    const sold = await s.api<UpcomingDeadlines>(`/api/upcoming?property=${p.id}`)
    const soldDeposit = sold.items.find((i) => i.kind === 'deposit')
    if (soldDeposit?.kind !== 'deposit') return assert.fail(JSON.stringify(sold.items))
    assert.equal(soldDeposit.acquirer, true)
    for (const i of [...plain.items, ...own.items]) if (i.kind === 'deposit') assert.equal(i.acquirer, undefined, JSON.stringify(i))
    // Ende vor dem Übergang: ein Auszug beim Veräußerer, ohne Kennzeichen (BGH VIII ZR 219/06, Leitsatz a)
    await s.api(`/api/tenancies/${t.id}?property=${p.id}`, { method: 'PUT', body: JSON.stringify({ end: '2026-06-29' }) })
    const before = await s.api<UpcomingDeadlines>(`/api/upcoming?property=${p.id}`)
    const beforeDeposit = before.items.find((i) => i.kind === 'deposit')
    if (beforeDeposit?.kind !== 'deposit') return assert.fail(JSON.stringify(before.items))
    assert.equal(beforeDeposit.acquirer, undefined)
    // Läuft das Mietverhältnis weiter, nennt die Rückfrage die Übergabe der Kaution
    await s.api(`/api/tenancies/${t.id}?property=${p.id}`, { method: 'PUT', body: JSON.stringify({ end: null }) })
    const check = await s.api<{ items: ArchiveOpenItem[] }>(`/api/properties/${p.id}/archive-check`)
    const handover = check.items.find((i) => i.kind === 'deposit')
    assert.match(handover?.text ?? '', /Übergeben Sie sie dem Erwerber/, JSON.stringify(check.items))
    assert.match(handover?.norm ?? '', /§ 566a/)
  } finally {
    s.stop()
  }
})

// Praxistest vor 0.22: Die Kaution eines Mieters, der vor dem Übergang ausgezogen ist und dessen Kaution noch nicht
// abgerechnet ist, fehlte unter „Was offen bleibt“ (gezählt wurden nur Mietverhältnisse, die am Übergang noch liefen).
// Sie bleibt beim Veräußerer: Der Erwerber tritt in Abwicklung und Kautionsabrede nicht ein (BGH VIII ZR 219/06,
// Leitsatz a). Der Satz sagt das, nicht „übergeben Sie sie dem Erwerber“.
test('Rückfrage: Kaution eines vor dem Übergang ausgezogenen Mieters bleibt offen, mit eigenem Satz', async () => {
  const { s, p, t } = await setup()
  try {
    await post(s, '/api/deposit-entries', { tenancyId: t.id, date: '2024-01-01', kind: 'received', amountCents: 169240 })
    await s.api(`/api/tenancies/${t.id}?property=${p.id}`, { method: 'PUT', body: JSON.stringify({ end: '2026-03-31' }) })
    for (const reason of ['verkauft', 'selbstgenutzt']) {
      const check = await s.api<{ items: ArchiveOpenItem[] }>(`/api/properties/${p.id}/archive-check?archivedOn=2026-06-30&reason=${reason}`)
      const deposit = check.items.find((i) => i.kind === 'deposit') ?? assert.fail(`${reason}: ${JSON.stringify(check.items)}`)
      assert.match(deposit.text, /^Kaution Schulz: 1\.692,40\s€\. Das Mietverhältnis endete am 31\.03\.2026/)
      assert.match(deposit.text, reason === 'verkauft' ? /rechnen Sie sie selbst mit dem Mieter ab/ : /rechnen Sie selbst mit dem Mieter ab/)
      assert.equal(deposit.tenancyId, t.id)
      if (reason === 'verkauft') {
        assert.match(deposit.norm ?? '', /VIII ZR 219\/06, Leitsatz a/)
        // Nur der Auszug vor der Eintragung schließt den Erwerber aus, nicht schon das Mietende (Rn. 8 und 9)
        assert.match(deposit.text, /bevor der Erwerber im Grundbuch eingetragen wurde/)
        assert.match(deposit.text, /noch in der Wohnung/)
      }
      else assert.doesNotMatch(deposit.text, /Erwerber/)
    }
  } finally {
    s.stop()
  }
})

// Durchsicht K4: Der Rückstand bis zum Übergang zählt nur Zahlungen bis zum Übergang. Vorher deckten Zahlungen zwischen
// Übergang und 31.12. desselben Jahres ihn schon (die Deckung rechnete bis zum Jahresende).
test('Rückfrage: eine Zahlung nach dem Übergang mindert den Rückstand bis zum Übergang nicht', async () => {
  const { s, p, t } = await setup('2026-03-15')
  try {
    for (let i = 0; i < 17; i++) {
      const y = 2024 + Math.floor(i / 12)
      await post(s, '/api/payments', { tenancyId: t.id, date: `${y}-${String((i % 12) + 1).padStart(2, '0')}-03`, amountCents: 65000, kind: 'rent' })
    }
    // Juni 2025 erst nach dem Übergang am 30.06.2025 gezahlt
    await post(s, '/api/payments', { tenancyId: t.id, date: '2025-07-10', amountCents: 65000, kind: 'rent', designatedMonth: '2025-06' })
    const check = await s.api<{ items: ArchiveOpenItem[] }>(`/api/properties/${p.id}/archive-check?archivedOn=2025-06-30&reason=verkauft`)
    const rent = check.items.find((i) => i.kind === 'rent') ?? assert.fail(JSON.stringify(check.items))
    assert.match(rent.lead?.text ?? '', /bis zum 30\.06\.2025/)
    assert.match(rent.text, /: 650,00\s€ \(Juni 2025\)$/)
  } finally {
    s.stop()
  }
})

// Durchsicht #802, Befund 4: Ein Mietverhältnis, das erst nach dem Übergang beginnt, gehört nicht in den Bestand des
// Veräußerers; die Rückfrage nennt es mit eigenem Satz.
test('Rückfrage: Mietverhältnis, das nach dem Übergang beginnt, mit eigenem Satz', async () => {
  const { s, p } = await setup()
  try {
    const u = await post<Unit>(s, `/api/units?property=${p.id}`, { name: 'OG', areaM2: 50, participates: true })
    const later = await post<Tenancy>(s, `/api/tenancies?property=${p.id}`, { unitId: u.id, tenantName: 'Neumann', persons: 1, start: '2026-01-01', end: null, prepayments: [{ from: '2026-01', monthlyCents: 5000 }], prepaymentOverrides: {}, baseRents: [{ from: '2026-01', monthlyCents: 50000 }] })
    const check = await s.api<{ items: ArchiveOpenItem[] }>(`/api/properties/${p.id}/archive-check?archivedOn=2025-12-31&reason=verkauft`)
    const item = check.items.find((i) => i.kind === 'tenancy' && i.tenancyId === later.id)
    if (!item) return assert.fail(JSON.stringify(check.items))
    assert.match(item.text, /Neumann/)
    assert.match(item.text, /nach dem Übergang/)
    assert.match(item.text, /Erwerber/)
    assert.match(item.text, /kein Auszug/)
    assert.doesNotMatch(item.text, /hat kein Ende/)
  } finally {
    s.stop()
  }
})

// #1161: Eine Ratenvereinbarung über Mieten, die nach dem Übergang dem Erwerber gebühren, bleibt stehen, die Rückfrage nennt sie.
test('Rückfrage: Ratenvereinbarung mit Monaten nach dem Übergang', async () => {
  const { s, p, t } = await setup('2026-04-15')
  try {
    for (let m = 1; m <= 12; m++) await post(s, '/api/payments', { tenancyId: t.id, date: `2025-${String(m).padStart(2, '0')}-03`, amountCents: 65000, kind: 'rent' })
    const { months } = await s.api<{ months: { month: string, cents: number }[] }>(`/api/installment-plans/options?tenancyId=${t.id}&property=${p.id}`)
    assert.ok(months.some((m) => m.month === '2026-02') && months.some((m) => m.month === '2026-01'), JSON.stringify(months))
    const totalCents = months.reduce((a, m) => a + m.cents, 0)
    const res = await send(s, 'POST', `/api/installment-plans?property=${p.id}`, { tenancyId: t.id, subject: 'arrears', agreedOn: '2026-04-15', months, rates: [{ dueOn: '2026-05-15', cents: totalCents }] })
    assert.equal(res.status, 201, await res.clone().text())
    const plans = async (query: string) => (await s.api<{ items: ArchiveOpenItem[] }>(`/api/properties/${p.id}/archive-check?${query}`)).items.filter((i) => i.kind === 'installment')
    const found = await plans('archivedOn=2026-01-31&reason=verkauft')
    assert.equal(found.length, 1)
    assert.match(found[0]?.text ?? '', /Schulz.*ab Februar 2026/)
    assert.deepEqual(await plans('archivedOn=2026-01-31&reason=selbstgenutzt'), [])
    assert.deepEqual(await plans('archivedOn=2026-04-30&reason=verkauft'), [], 'alle Monate vor dem Übergang')
    await send(s, 'PUT', `/api/properties/${p.id}/archive`, { archivedOn: '2026-01-31', reason: 'verkauft' })
    // #1185: Was dem Erwerber gebührt, gilt nicht als gezahlt
    const [view] = await s.api<{ paidCents: number; untracked?: { reason: string; from: string }[] }[]>(`/api/installment-plans?property=${p.id}`)
    assert.equal(view?.paidCents, 0, JSON.stringify(view))
    assert.deepEqual(view.untracked?.map((u) => [u.reason, u.from]), [['acquirer', '2026-02']])
  } finally {
    s.stop()
  }
})

// Durchsicht #802, Befunde 5 und 6: Liegt der Übergang in der Zukunft, nennt der Satz den Stichtag, bis zu dem gerechnet
// ist; offene Monate des Vorjahrs stehen in der Aufzählung.
test('Rückfrage: Rückstand mit Stichtag vor dem Übergang und offenen Monaten des Vorjahrs', async () => {
  const { s, p, t } = await setup('2026-09-15')
  try {
    for (let m = 1; m <= 11; m++) await post(s, '/api/payments', { tenancyId: t.id, date: `2025-${String(m).padStart(2, '0')}-03`, amountCents: 65000, kind: 'rent' })
    const future = await s.api<{ items: ArchiveOpenItem[] }>(`/api/properties/${p.id}/archive-check?archivedOn=2026-12-31&reason=verkauft`)
    const rent = future.items.find((i) => i.kind === 'rent')
    if (!rent) return assert.fail(JSON.stringify(future.items))
    assert.match(rent.lead?.text ?? '', /15\.09\.2026/)
    assert.match(rent.lead?.text ?? '', /31\.12\.2026/)
    const january = await s.api<{ items: ArchiveOpenItem[] }>(`/api/properties/${p.id}/archive-check?archivedOn=2026-01-15&reason=verkauft`)
    const jan = january.items.find((i) => i.kind === 'rent')
    if (!jan) return assert.fail(JSON.stringify(january.items))
    assert.match(jan.text, /Dezember 2025/)
    assert.match(jan.lead?.text ?? '', /15\.01\.2026/)
  } finally {
    s.stop()
  }
})

// #1184: Ein Rückstand in Raten ist gestundet, nicht erlassen; die Rückfrage nennt ihn wie ohne Vereinbarung.
test('Rückfrage: nennt den Rückstand auch, wenn er ganz in Raten vereinbart ist, vor und nach dem Archivieren', async () => {
  const { s, p, t } = await setup('2026-01-20')
  try {
    for (let m = 1; m <= 12; m++) if (m !== 8 && m !== 9) await post(s, '/api/payments', { tenancyId: t.id, date: `2025-${String(m).padStart(2, '0')}-03`, amountCents: 65000, kind: 'rent', designatedMonth: `2025-${String(m).padStart(2, '0')}` })
    await post(s, '/api/payments', { tenancyId: t.id, date: '2026-01-03', amountCents: 65000, kind: 'rent', designatedMonth: '2026-01' })
    const rentOf = async (query = '') => (await s.api<{ items: ArchiveOpenItem[] }>(`/api/properties/${p.id}/archive-check${query}`)).items.filter((i) => i.kind === 'rent').map((i) => i.text)
    const without = await rentOf('?archivedOn=2026-01-20&reason=verkauft')
    assert.equal(without.length, 1, JSON.stringify(without))
    const { months } = await s.api<{ months: { month: string, cents: number }[] }>(`/api/installment-plans/options?property=${p.id}&tenancyId=${t.id}`)
    const total = months.reduce((a, m) => a + m.cents, 0)
    assert.ok(total > 0)
    await post(s, `/api/installment-plans?property=${p.id}`, { tenancyId: t.id, subject: 'arrears', agreedOn: '2026-01-10', months, rates: [{ dueOn: '2026-03-15', cents: total }] })
    assert.deepEqual(await rentOf('?archivedOn=2026-01-20&reason=verkauft'), without)
    await send(s, 'PUT', `/api/properties/${p.id}/archive`, { archivedOn: '2026-01-20', reason: 'verkauft' })
    assert.deepEqual(await rentOf(), without)
  } finally {
    s.stop()
  }
})

// Durchsicht #1184, M1: Die Stundung bleibt in der Tilgung. Eine Miete ohne Monat nach der Vereinbarung tilgt die laufende
// Miete und nicht den gestundeten Monat, wie im Mietkonto; die Rückfrage nannte sonst bezahlte Monate und zu wenig.
test('Rückfrage: laufende Mieten ohne Monat nach der Ratenvereinbarung ändern den gestundeten Rückstand nicht', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-'))
  let s = await startServerIn(dir, { NKA_TEST_TODAY: '2026-10-20' })
  try {
    const [p] = await s.api<Property[]>('/api/properties')
    if (!p) return assert.fail('kein Objekt')
    const u = await post<Unit>(s, `/api/units?property=${p.id}`, { name: 'EG', areaM2: 60, participates: true })
    const t = await post<Tenancy>(s, `/api/tenancies?property=${p.id}`, { unitId: u.id, tenantName: 'Schulz', persons: 1, start: '2026-01-01', end: null, prepaymentOverrides: {}, baseRents: [{ from: '2026-01', monthlyCents: 50000 }], prepayments: [{ from: '2026-01', monthlyCents: 0 }] })
    for (const m of ['01', '02', '03', '04', '05', '06', '07', '10']) await post(s, '/api/payments', { tenancyId: t.id, date: `2026-${m}-03`, amountCents: 50000, kind: 'rent', designatedMonth: `2026-${m}` })
    await post(s, `/api/installment-plans?property=${p.id}`, {
      tenancyId: t.id, subject: 'arrears', agreedOn: '2026-10-20', months: [{ month: '2026-08', cents: 50000 }, { month: '2026-09', cents: 50000 }], rates: [{ dueOn: '2027-02-15', cents: 50000 }, { dueOn: '2027-03-15', cents: 50000 }],
    })
    const ended = once(s.child, 'exit')
    s.child.kill()
    await ended
    s = await startServerIn(dir, { NKA_TEST_TODAY: '2026-12-20' })
    // Novembermiete, dann die für Dezember zwei Tage vor Monatsbeginn
    for (const date of ['2026-11-02', '2026-11-30']) await post(s, '/api/payments', { tenancyId: t.id, date, amountCents: 50000, kind: 'rent' })
    const rentOf = async (query = '') => (await s.api<{ items: ArchiveOpenItem[] }>(`/api/properties/${p.id}/archive-check${query}`)).items.filter((i) => i.kind === 'rent').map((i) => i.text.replace(/\s/g, ' '))
    const expected = ['Schulz: 1.000,00 € (August bis September 2026)']
    assert.deepEqual(await rentOf('?archivedOn=2026-12-20&reason=verkauft'), expected)
    assert.deepEqual(await rentOf('?archivedOn=2026-11-30&reason=verkauft'), expected)
    await send(s, 'PUT', `/api/properties/${p.id}/archive`, { archivedOn: '2026-11-30', reason: 'verkauft' })
    assert.deepEqual(await rentOf(), expected)
  } finally {
    s.stop()
  }
})
