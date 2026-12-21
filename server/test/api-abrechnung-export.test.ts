// Integrationstest: Export der Abrechnung als JSON und CSV (#415, Teil 3), offen und abgeschlossen.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { CostItem, Property, Settlement, Tenancy, Unit } from '../../shared/types.ts'
import type { SettlementExport } from '../src/settlementExport.ts'
import type { OverviewRow, OverviewSettledRow, SettlementOverview } from '../../shared/tenantOverview.ts'
import { eq } from 'drizzle-orm'
import { closedSettlements, properties as propertiesTable } from '../src/db/schema.ts'
import { inDatabase, restore, startServer, startServerIn, type Server } from '../testing/api.ts'
import { OVERVIEW_CSV_HEADER } from '../src/tenantOverview.ts'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

test('Export: JSON und CSV mit den Zahlen der Abrechnung, eingefroren nach dem Abschluss', async () => {
  const s = await startServer()
  try {
    await s.api('/api/settings', { method: 'PUT', body: JSON.stringify({ landlordName: 'Max Vermieter' }) })
    const unit = await s.api<Unit>('/api/units', { method: 'POST', body: JSON.stringify({ name: 'EG', areaM2: 60, participates: true }) })
    await s.api<Tenancy>('/api/tenancies', { method: 'POST', body: JSON.stringify({ unitId: unit.id, tenantName: 'Erika Mustermann', persons: 1, start: '2024-01-01', end: null, prepayments: [{ from: '2024-01', monthlyCents: 4000 }] }) })
    const item = await s.api<CostItem>('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 60000, key: 'area' }) })

    const res = await fetch(`${s.base}/api/settlement/2025/export?format=json`)
    assert.equal(res.status, 200)
    assert.match(res.headers.get('content-type') ?? '', /application\/json/)
    assert.match(res.headers.get('content-disposition') ?? '', /attachment; filename="?abrechnung-.*-2025\.json"?/)
    const json = (await res.json()) as SettlementExport
    assert.equal(json.format, 'mietfuchs-abrechnung')
    assert.equal(json.version, 2)
    const st = json.statements[0] ?? assert.fail('keine Abrechnung')
    assert.equal(st.tenantName, 'Erika Mustermann')
    assert.equal(st.totalShareCents, 60000)
    assert.equal(st.prepaymentCents, 48000)
    assert.equal(st.balanceCents, -12000)
    assert.equal(json.closed, null)

    const csvRes = await fetch(`${s.base}/api/settlement/2025/export?format=csv`)
    assert.match(csvRes.headers.get('content-type') ?? '', /text\/csv/)
    assert.match(csvRes.headers.get('content-disposition') ?? '', /\.csv"?/)
    const bytes = Buffer.from(await csvRes.arrayBuffer())
    assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'BOM')
    const csv = bytes.toString('utf8')
    assert.ok(csv.includes('Mieter;Wohnung;'))
    assert.ok(csv.includes('Nachzahlung') && csv.includes('120,00'))

    assert.equal((await fetch(`${s.base}/api/settlement/2025/export?format=xml`)).status, 400)
    assert.equal((await fetch(`${s.base}/api/settlement/2025/export`)).status, 400)

    assert.equal((await fetch(`${s.base}/api/settlement/2025/close`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 201)
    const closed = (await (await fetch(`${s.base}/api/settlement/2025/export?format=json`)).json()) as SettlementExport
    assert.ok(closed.closed)
    assert.equal(closed.statements[0]?.balanceCents, -12000)
    assert.equal(closed.draft, false)

    // Der eingefrorene Stand bleibt, auch wenn sich die Kosten danach ändern (S2, K6).
    await s.api(`/api/costItems/${item.id}`, { method: 'PUT', body: JSON.stringify({ amountCents: 120000 }) })
    const later = (await (await fetch(`${s.base}/api/settlement/2025/export?format=json`)).json()) as SettlementExport
    assert.equal(later.statements[0]?.balanceCents, -12000)
    assert.equal(later.statements[0]?.totalShareCents, 60000)
    assert.ok(later.statements[0]?.adjustment, 'das eingefrorene Anschreiben bringt die Anpassung mit')

    // Ein Stand ohne Abrechnungen lässt sich nicht ausgeben: 409 mit Satz (S2).
    await inDatabase(s, async (db) => {
      const [row] = await db.select().from(closedSettlements)
      if (!row) return assert.fail('kein Abschluss')
      await db.update(closedSettlements).set({ settlement: {} }).where(eq(closedSettlements.id, row.id))
    })
    const broken = await fetch(`${s.base}/api/settlement/2025/export?format=json`)
    assert.equal(broken.status, 409)
    assert.match(((await broken.json()) as { error: string }).error, /nicht als Daten/)
  } finally {
    s.stop()
  }
})

// Die Anpassung je Mieter einer offenen Abrechnung steht unter dem Schlüssel `letterDoc` (Objekt und Zeitraum); der Export
// las sie vorher unter dem nackten Zeitraum und lieferte die Vorgabe statt der Wahl des Mieters (Durchsicht zu #317).
test('Export: die Anpassung je Mieter einer offenen Abrechnung ist die gespeicherte, wie auf der Abrechnung', async () => {
  const s = await startServer()
  try {
    const unit = await s.api<Unit>('/api/units', { method: 'POST', body: JSON.stringify({ name: 'EG', areaM2: 60, participates: true }) })
    const tenancy = await s.api<Tenancy>('/api/tenancies', { method: 'POST', body: JSON.stringify({ unitId: unit.id, tenantName: 'Erika Mustermann', persons: 1, start: '2024-01-01', end: null, prepayments: [{ from: '2024-01', monthlyCents: 4000 }] }) })
    await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 60000, key: 'area' }) })
    await s.api(`/api/settlement/2025/letters/${tenancy.id}`, { method: 'PUT', body: JSON.stringify({ texts: {}, adjustment: { mode: 'custom', cents: 6500 } }) })
    const json = (await (await fetch(`${s.base}/api/settlement/2025/export?format=json`)).json()) as SettlementExport
    assert.deepEqual({ mode: json.statements[0]?.adjustment?.mode, newCents: json.statements[0]?.adjustment?.newCents }, { mode: 'custom', newCents: 6500 })
  } finally {
    s.stop()
  }
})

// ---------- Übersicht „Ergebnis je Mieter“ (#773) ----------

const post = async <T>(s: Server, route: string, body: unknown): Promise<T> => {
  const res = await fetch(`${s.base}${route}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const answer: unknown = await res.json()
  if (!res.ok) assert.fail(`POST ${route} → ${res.status}: ${JSON.stringify(answer)}`)
  return answer as T
}
const overviewOf = (s: Server, query: string) => s.api<SettlementOverview>(`/api/settlement-overview?${query}`)
const closeIt = async (s: Server, path: string) => assert.equal((await fetch(`${s.base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 201)

// Ein Haus mit einem Mieter mit Abrechnung (Nachzahlung, 40 € Vorauszahlung im Monat), einem mit Guthaben und einem mit
// Pauschale (ohne Abrechnung).
async function houseWithThree(s: Server, propertyQuery = ''): Promise<{ nachzahler: Tenancy, guthaben: Tenancy }> {
  const unit = (name: string) => post<Unit>(s, `/api/units${propertyQuery}`, { name, areaM2: 60, participates: true })
  const rent = (u: Unit, tenantName: string, monthlyCents: number, extra: object = {}) =>
    post<Tenancy>(s, `/api/tenancies${propertyQuery}`, { unitId: u.id, tenantName, persons: 1, start: '2024-01-01', end: null, prepayments: [{ from: '2024-01', monthlyCents }], ...extra })
  const nachzahler = await rent(await unit('EG'), 'Erika Mustermann', 4000)
  const guthaben = await rent(await unit('OG'), 'Hans Beispiel', 9000)
  await rent(await unit('DG'), 'Pauschal Paula', 0, { costModel: 'flatRate', heatingModel: 'flatRate', flatRates: [{ from: '2024-01', monthlyCents: 15000 }] })
  await post<CostItem>(s, `/api/costItems${propertyQuery}`, { period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 180000, key: 'area' })
  return { nachzahler, guthaben }
}

test('Übersicht je Mieter, ein Objekt: Zahlen der Seite Abrechnung, Guthaben und Nachzahlung getrennt, Pauschale mit Grund, neue Vorauszahlung laut Brief', async () => {
  const s = await startServer()
  try {
    const { nachzahler } = await houseWithThree(s)
    await s.api(`/api/settlement/2025/letters/${nachzahler.id}`, { method: 'PUT', body: JSON.stringify({ texts: {}, adjustment: { mode: 'custom', cents: 6500 } }) })
    const page = await s.api<Settlement>('/api/settlement/2025')
    const o = await overviewOf(s, 'scope=property&period=2025')
    assert.equal(o.scope, 'property')
    assert.equal(o.year, 2025)
    const part = o.parts[0] ?? assert.fail('kein Teil')
    assert.equal(o.parts.length, 1)
    assert.deepEqual(part.state, { kind: 'draft' })
    assert.equal(part.period?.label, '2025')
    // Jede Zeile hat die Zahlen der Abrechnung der Seite, gleiche Reihenfolge.
    const settled = part.rows.flatMap((r) => (r.settled ? [r] : []))
    assert.deepEqual(settled.map((r) => [r.tenancyId, r.costsCents, r.prepaymentCents, r.balanceCents]), page.statements.map((st) => [st.tenancyId, st.totalShareCents, st.prepaymentCents, st.balanceCents]))
    assert.equal(part.sums.total.balanceCents, page.statements.reduce((sum, st) => sum + st.balanceCents, 0))
    assert.equal(part.sums.total.creditCents, page.statements.reduce((sum, st) => sum + Math.max(st.balanceCents, 0), 0))
    assert.equal(part.sums.total.backPaymentCents, page.statements.reduce((sum, st) => sum + Math.max(-st.balanceCents, 0), 0))
    assert.ok(part.sums.total.creditCents > 0 && part.sums.total.backPaymentCents > 0, 'beide Richtungen kommen vor')
    assert.equal(part.sums.total.creditCents - part.sums.total.backPaymentCents, part.sums.total.balanceCents)
    // Der Brief nennt 65 € statt bisher 40 €.
    const row = settled.find((r) => r.tenancyId === nachzahler.id) ?? assert.fail('Zeile fehlt')
    assert.equal(row.adjustment, 'announced')
    assert.deepEqual([row.beforeMonthlyCents, row.newMonthlyCents, row.changeMonthlyCents], [4000, 6500, 2500])
    assert.equal(row.fromMonth, page.letters?.[nachzahler.id]?.adjustment.from)
    // Das Mietverhältnis mit Pauschale steht mit Grund da und zählt in keine Summe.
    const unsettled = part.rows.find((r) => !r.settled) ?? assert.fail('keine Zeile ohne Abrechnung')
    assert.equal(unsettled.tenantName, 'Pauschal Paula')
    assert.equal(unsettled.settled ? '' : unsettled.reason, 'Betriebskosten als Pauschale, Heizung als Pauschale')
    assert.equal(part.sums.total.count, 2)
    assert.deepEqual(o.sums, part.sums)

    // Abgeschlossen und versendet: der eingefrorene Stand, auch wenn sich die Kosten danach ändern.
    await closeIt(s, '/api/settlement/2025/close')
    assert.equal((await overviewOf(s, 'scope=property&period=2025')).parts[0]?.state.kind, 'closed')
    assert.equal((await fetch(`${s.base}/api/settlement/2025/close`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sentAt: '2026-03-01' }) })).status, 200)
    const item = (await s.api<CostItem[]>('/api/costItems'))[0] ?? assert.fail('keine Position')
    await s.api(`/api/costItems/${item.id}`, { method: 'PUT', body: JSON.stringify({ amountCents: 300000 }) })
    const frozen = await overviewOf(s, 'scope=property&period=2025')
    assert.deepEqual(frozen.parts[0]?.state.kind === 'sent' ? frozen.parts[0].state.sentAt : null, '2026-03-01')
    // #763: Der Abschluss nennt dazu, was offen ist (ohne Zahlung das ganze Ergebnis); sonst dieselben Zeilen.
    assert.deepEqual(frozen.parts[0]?.rows.flatMap((r) => (r.settled ? [r.openBalanceCents === r.balanceCents] : [])), [true, true])
    const withoutState = (rows: readonly OverviewRow[] | undefined) => rows?.map((r) => {
      if (!r.settled) return r
      const { openBalanceCents: _open, ...rest } = r
      return { ...rest, state: null }
    })
    assert.deepEqual(withoutState(frozen.parts[0]?.rows), withoutState(part.rows), 'die Zeilen des Abschlusses sind die des Entwurfs')
    assert.equal(frozen.parts[0]?.rows.find((r) => r.settled && r.tenancyId === nachzahler.id)?.settled && (frozen.parts[0]?.rows.find((r) => r.settled && r.tenancyId === nachzahler.id) as { newMonthlyCents: number }).newMonthlyCents, 6500)
    // Fehler: kein Umfang, kein Jahr, kein Zeitraum
    assert.equal((await fetch(`${s.base}/api/settlement-overview`)).status, 400)
    assert.equal((await fetch(`${s.base}/api/settlement-overview?scope=all`)).status, 400)
    assert.equal((await fetch(`${s.base}/api/settlement-overview?scope=property&period=nix`)).status, 400)
    assert.equal((await fetch(`${s.base}/api/settlement-overview?scope=all&year=2025&format=xml`)).status, 400)
  } finally {
    s.stop()
  }
})

test('Übersicht je Mieter, alle Objekte: je Objekt der Zeitraum des Jahres, abgeschlossen und offen, ohne Abrechnung mit Satz, Summen wie die Seiten', async () => {
  const s = await startServer()
  try {
    const [haus] = await s.api<Property[]>('/api/properties')
    if (!haus) assert.fail('kein Objekt')
    await houseWithThree(s, `?property=${haus.id}`)
    // Zweites Objekt, Zeitraum Mai bis April: 2025 beginnt am 01.05.2025.
    const mai = await post<Property>(s, '/api/properties', { name: 'Haus Mai mit einem sehr langen Namen', kind: 'mehrfamilienhaus', address: '' })
    await inDatabase(s, async (db) => { await db.update(propertiesTable).set({ periodStartMonth: 5 }).where(eq(propertiesTable.id, mai.id)) })
    const unit = await post<Unit>(s, `/api/units?property=${mai.id}`, { name: 'EG', areaM2: 80, participates: true })
    await post<Tenancy>(s, `/api/tenancies?property=${mai.id}`, { unitId: unit.id, tenantName: 'Mieterin im Maihaus', persons: 2, start: '2024-01-01', end: null, prepayments: [{ from: '2024-01', monthlyCents: 5000 }] })
    await post<CostItem>(s, `/api/costItems?property=${mai.id}`, { period: '2025-05', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 120000, key: 'area', taxYear: 2025 })
    // Drittes Objekt ohne etwas.
    const leer = await post<Property>(s, '/api/properties', { name: 'Leeres Objekt', kind: 'sonstiges', address: '' })
    await closeIt(s, `/api/settlement/2025/close?property=${haus.id}`)

    const o = await overviewOf(s, 'scope=all&year=2025')
    assert.deepEqual(o.parts.map((p) => [p.propertyId, p.state.kind, p.period?.key]), [[haus.id, 'closed', '2025-01'], [mai.id, 'draft', '2025-05'], [leer.id, 'draft', '2025-01']])
    assert.equal(o.parts[1]?.period?.from, '2025-05-01')
    assert.equal(o.parts[1]?.period?.to, '2026-04-30')
    // Das Objekt ohne Mietverhältnis hat keine Zeilen.
    assert.deepEqual(o.parts[2]?.rows, [])
    // Jeder Teil hat die Summen der Seite Abrechnung seines Objekts.
    for (const [part, period] of [[o.parts[0], '2025'], [o.parts[1], '2025-05']] as const) {
      const page = await s.api<Settlement>(`/api/settlement/${period}?property=${part?.propertyId}`)
      assert.equal(part?.sums.total.balanceCents, page.statements.reduce((sum, st) => sum + st.balanceCents, 0), `${part?.propertyId}: Saldo`)
      assert.equal(part?.sums.total.costsCents, page.statements.reduce((sum, st) => sum + st.totalShareCents, 0), `${part?.propertyId}: Kosten`)
    }
    assert.equal(o.sums.total.balanceCents, o.parts.reduce((sum, p) => sum + p.sums.total.balanceCents, 0))
    assert.equal(o.sums.total.count, 3)
    // Ein Jahr, in dem im Objekt mit Mai-Beginn noch nichts liegt, ist kein Fehler.
    assert.equal((await overviewOf(s, 'scope=all&year=2030')).parts.length, 3)
    // Ein Objekt der Anfrage muss genannt sein, wenn es mehrere gibt (wie die übrigen Routen).
    assert.equal((await fetch(`${s.base}/api/settlement-overview?scope=property&period=2025`)).status, 400)
    assert.equal((await fetch(`${s.base}/api/settlement-overview?scope=property&period=2025-05&property=${mai.id}`)).status, 200)

    // Datei: Kopfzeile, eine Zeile je Mietverhältnis, Summen nach einer Leerzeile; Name nach dem Muster der Abrechnung.
    const res = await fetch(`${s.base}/api/settlement-overview?scope=all&year=2025&format=csv`)
    assert.match(res.headers.get('content-type') ?? '', /text\/csv/)
    assert.match(res.headers.get('content-disposition') ?? '', /filename="?ergebnis-je-mieter-alle-Objekte-2025\.csv"?/)
    const bytes = Buffer.from(await res.arrayBuffer())
    assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf])
    const lines = bytes.toString('utf8').slice(1).split('\r\n')
    assert.equal(lines[0], OVERVIEW_CSV_HEADER.join(';'))
    assert.equal(lines.at(-1), '', 'CRLF am Ende')
    const table = lines.slice(1, -1)
    assert.equal(table.length, 4, 'vier Mietverhältnisse: drei im Haus, eines im Maihaus; keine Summenzeile, keine Leerzeile')
    assert.ok(table.every((l) => l.split(';').length === OVERVIEW_CSV_HEADER.length), 'jede Zeile hat alle Spalten')
    assert.ok(table.some((l) => l.includes(';Pauschale;') && l.includes('ohne Abrechnung: Betriebskosten als Pauschale')))
    assert.ok(table.some((l) => l.startsWith(`Haus Mai mit einem sehr langen Namen;${mai.id};`) && l.includes(';Mieterin im Maihaus;EG;Betriebskosten;2025/2026;01.05.2025;30.04.2026;Entwurf;')))
  } finally {
    s.stop()
  }
})

test('Übersicht je Mieter: bei getrennter Heizvorauszahlung beide Teile wie im Brief, eigene Zahl für den Heizteil', async () => {
  const s = await startServer()
  try {
    const unit = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 60, participates: true })
    const t = await post<Tenancy>(s, '/api/tenancies', { unitId: unit.id, tenantName: 'Erika Mustermann', persons: 1, start: '2024-01-01', end: null, prepayments: [{ from: '2024-01', monthlyCents: 18000 }], heatingPrepayments: [{ from: '2024-01', monthlyCents: 12000 }] })
    await post(s, '/api/costItems', { period: '2025-01', category: 'Heizung und Warmwasser', description: 'Heizung', amountCents: 150000, key: 'area' })
    await post(s, '/api/costItems', { period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 200000, key: 'area' })
    const page = await s.api<Settlement>('/api/settlement/2025')
    const letter = page.letters?.[t.id] ?? assert.fail('kein Anschreiben')
    const row = (await overviewOf(s, 'scope=property&period=2025')).parts[0]?.rows[0]
    if (!row?.settled) return assert.fail('keine Abrechnung')
    assert.equal(row.newMonthlyCents, letter.adjustment.newCents)
    assert.equal(row.heatingNewCents, letter.adjustment.heatingCents ?? null)
    assert.ok(row.heatingNewCents !== null, 'getrennte Vorauszahlung: der Teil der Heizung steht dabei')
    assert.equal(row.heatingLabel, 'Heizung')
    assert.equal(row.beforeMonthlyCents, 30000)
    assert.equal(row.heatingBeforeCents, 12000)
    const csv = await (await fetch(`${s.base}/api/settlement-overview?scope=property&period=2025&format=csv`)).text()
    const cells = csv.split('\r\n')[1]?.split(';') ?? []
    assert.equal(cells[OVERVIEW_CSV_HEADER.indexOf('davon Heizung neu je Monat (EUR)')], (row.heatingNewCents / 100).toFixed(2).replace('.', ','))
    assert.equal(cells[OVERVIEW_CSV_HEADER.indexOf('davon Heizung bisher je Monat (EUR)')], '120,00')
    assert.equal(cells[OVERVIEW_CSV_HEADER.indexOf('Bezeichnung des Heizteils')], 'Heizung')
  } finally {
    s.stop()
  }
})

// Eine Stufe der Staffel nach dem Zeitraum gilt schon: Wer seit 01/2026 150 € zahlt, bekommt „bisher 150 €“ und keine
// Änderung, wenn der Brief ab 01/2027 150 € nennt (Durchsicht von #773, A1). „Bisher“ ist die Rate im Monat vor dem Beginn
// der neuen Vorauszahlung, nicht die am Ende des Zeitraums.
test('Übersicht je Mieter: „bisher“ ist die Rate im Monat vor der neuen, offen und nach dem Abschluss; ein früherer Abschluss ohne die Angabe nennt keins', async () => {
  const s = await startServerIn(fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-')), { NKA_TEST_TODAY: '2026-03-10' })
  try {
    const unit = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 60, participates: true })
    const t = await post<Tenancy>(s, '/api/tenancies', { unitId: unit.id, tenantName: 'Erika Mustermann', persons: 1, start: '2024-01-01', end: null, prepayments: [{ from: '2024-01', monthlyCents: 10000 }, { from: '2026-01', monthlyCents: 15000 }] })
    await post(s, '/api/costItems', { period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 180000, key: 'area' })
    assert.equal((await fetch(`${s.base}/api/settlement/2025/letters/${t.id}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ adjustment: { mode: 'custom', cents: 16000, from: '2027-01' } }) })).status, 200)
    const rowOf = async (): Promise<OverviewSettledRow> => {
      const r = (await overviewOf(s, 'scope=property&period=2025')).parts[0]?.rows[0]
      return r?.settled ? r : assert.fail('keine Abrechnung')
    }
    const open = await rowOf()
    assert.deepEqual([open.beforeMonthlyCents, open.newMonthlyCents, open.changeMonthlyCents, open.fromMonth], [15000, 16000, 1000, '2027-01'])
    await closeIt(s, '/api/settlement/2025/close')
    const closed = await rowOf()
    assert.deepEqual([closed.beforeMonthlyCents, closed.newMonthlyCents, closed.changeMonthlyCents], [15000, 16000, 1000])
    // Ändert sich die Staffel danach, bleibt der Abschluss, wie er war.
    await s.api(`/api/tenancies/${t.id}`, { method: 'PUT', body: JSON.stringify({ prepayments: [{ from: '2024-01', monthlyCents: 10000 }, { from: '2026-01', monthlyCents: 15000 }, { from: '2026-09', monthlyCents: 17000 }] }) })
    assert.equal((await rowOf()).beforeMonthlyCents, 15000)
    // Ein Abschluss ohne die Angabe (vor #773): kein „bisher“, keine Änderung, dafür der Vermerk.
    await inDatabase(s, async (db) => {
      const [row] = await db.select().from(closedSettlements)
      if (!row) return assert.fail('kein Abschluss')
      const stand = JSON.parse(JSON.stringify(row.settlement)) as { letters: Record<string, { adjustment: Record<string, unknown> }> }
      for (const l of Object.values(stand.letters)) { delete l.adjustment.beforeCents; delete l.adjustment.heatingBeforeCents }
      await db.update(closedSettlements).set({ settlement: stand }).where(eq(closedSettlements.id, row.id))
    })
    const old = await rowOf()
    assert.deepEqual([old.adjustment, old.beforeMonthlyCents, old.beforeMissing, old.newMonthlyCents, old.changeMonthlyCents], ['announced', null, true, 16000, null])
    assert.match(await (await fetch(`${s.base}/api/settlement-overview?scope=property&period=2025&format=csv`)).text(), /bisherige Vorauszahlung in diesem älteren Abschluss nicht gespeichert/)
  } finally {
    s.stop()
  }
})

test('Übersicht je Mieter: ein unlesbarer oder neuerer Abschluss eines Objekts ist ein Satz in seinem Teil, die übrigen Objekte erscheinen', async () => {
  const s = await startServer()
  try {
    const [haus] = await s.api<Property[]>('/api/properties')
    if (!haus) assert.fail('kein Objekt')
    await houseWithThree(s, `?property=${haus.id}`)
    const zwei = await post<Property>(s, '/api/properties', { name: 'Haus Zwei', kind: 'mehrfamilienhaus', address: '' })
    const unit = await post<Unit>(s, `/api/units?property=${zwei.id}`, { name: 'EG', areaM2: 80, participates: true })
    await post<Tenancy>(s, `/api/tenancies?property=${zwei.id}`, { unitId: unit.id, tenantName: 'Mieterin Zwei', persons: 1, start: '2024-01-01', end: null, prepayments: [{ from: '2024-01', monthlyCents: 5000 }] })
    await post<CostItem>(s, `/api/costItems?property=${zwei.id}`, { period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 120000, key: 'area' })
    await closeIt(s, `/api/settlement/2025/close?property=${zwei.id}`)
    // Ohne die Pflichtfelder der Landlord-Zeilen, wie sie `frozenExportable` verlangt: Die Übersicht braucht sie nicht.
    await inDatabase(s, async (db) => {
      const [row] = await db.select().from(closedSettlements)
      if (!row) return assert.fail('kein Abschluss')
      const stand = JSON.parse(JSON.stringify(row.settlement)) as Record<string, unknown>
      delete stand.landlord
      delete stand.totalCostsCents
      await db.update(closedSettlements).set({ settlement: stand }).where(eq(closedSettlements.id, row.id))
    })
    const lesbar = await overviewOf(s, 'scope=all&year=2025')
    assert.deepEqual(lesbar.parts.map((p) => [p.propertyName, p.problems.length, p.rows.length > 0]), [[haus.name, 0, true], ['Haus Zwei', 0, true]], 'ohne landlord und Gesamtkosten bleibt der Stand lesbar')
    // Statements kaputt: ein Satz, kein 409, kein Rat zum Wiederöffnen
    await inDatabase(s, async (db) => {
      const [row] = await db.select().from(closedSettlements)
      if (!row) return assert.fail('kein Abschluss')
      await db.update(closedSettlements).set({ settlement: { statements: 'kaputt' } }).where(eq(closedSettlements.id, row.id))
    })
    const res = await fetch(`${s.base}/api/settlement-overview?scope=all&year=2025`)
    assert.equal(res.status, 200)
    const kaputt = (await res.json()) as SettlementOverview
    const zweiTeil = kaputt.parts.find((p) => p.propertyName === 'Haus Zwei') ?? assert.fail('Haus Zwei fehlt')
    assert.equal(zweiTeil.problems.length, 1)
    assert.match(zweiTeil.problems[0] ?? '', /Haus Zwei.*2025.*Mieterabrechnungen/)
    assert.doesNotMatch(zweiTeil.problems[0] ?? '', /wieder öffnen|Wiederöffnen/i)
    assert.ok((kaputt.parts.find((p) => p.propertyName === haus.name)?.rows.length ?? 0) > 0, 'das andere Objekt erscheint')
    assert.match(await (await fetch(`${s.base}/api/settlement-overview?scope=all&year=2025&format=csv`)).text(), /Haus Zwei;[^\r\n]*Mieterabrechnungen/)
  } finally {
    s.stop()
  }
})

// Die Fixture 0.19.0+heizung (Erlenstraße 9 mit getrennter Heizkostenabrechnung): Das Ergebnis der Betriebskostenabrechnung
// und das der Heizkostenabrechnung desselben Mieters stehen beide da, die Heizvorauszahlung steht in der Heizzeile, und die
// Summen stimmen mit den Seiten überein (Durchsicht von #773, A2).
const FIXTURE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'releases', '0.19.0+heizung', 'backup.zip')
test('Übersicht je Mieter, Fixture 0.19.0+heizung: Betriebskosten- und Heizkostenabrechnung desselben Mieters, Summen wie die Seiten', async () => {
  const s = await startServerIn(fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-')), { NKA_TEST_TODAY: '2026-10-27' })
  try {
    assert.equal((await restore(s, fs.readFileSync(FIXTURE))).status, 200)
    const o = await overviewOf(s, 'scope=all&year=2024')
    const erle = o.parts.find((p) => p.propertyName === 'Erlenstraße 9') ?? assert.fail('Erlenstraße 9 fehlt')
    const heizung = erle.rows.flatMap((r) => (r.settled && r.kind === 'heating' ? [r] : []))
    assert.ok(heizung.length > 0, 'die Heizkostenabrechnung steht da')
    const first = heizung[0] ?? assert.fail('keine Heizzeile')
    assert.equal(first.prepaymentScope, 'heating')
    assert.ok(first.plantName !== null)
    // Dieselbe Zuordnung wie die Seite Abrechnung (Durchsicht von #773): die Heizperiode, die im Zeitraum ENDET.
    // Im Jahr 2024 endet 2023/2024 (Mai bis April), nicht 2024/2025.
    assert.equal(first.periodLabel, '2023/2024')
    assert.deepEqual([...new Set(heizung.map((r) => r.periodLabel))], ['2023/2024'])
    // dasselbe Mietverhältnis hat auch seine Zeile der Betriebskostenabrechnung, direkt davor, mit „ohne Heizung“
    const at = erle.rows.indexOf(first)
    const before = erle.rows.slice(0, at).filter((r) => r.tenancyId === first.tenancyId).at(-1)
    assert.ok(before?.settled && before.kind === 'operating' && before.prepaymentScope === 'withoutHeating', 'Betriebskostenzeile desselben Mieters mit „ohne Heizung“')
    // Die Heizkostenabrechnung 2023/2024 ist offen und beendet, aber es sind keine Kosten erfasst: kein Ergebnis (nicht „Guthaben
    // 1.080,00 €“ aus den Vorauszahlungen allein), nicht in den Summen. Die Betriebskosten sind abgeschlossen und bleiben.
    assert.ok(heizung.every((r) => r.state.kind === 'draft' && r.caveat === 'noCosts'), 'offen, beendet, ohne Kosten')
    assert.deepEqual([erle.sums.heating.count, erle.sums.heating.creditCents, erle.sums.heating.balanceCents], [0, 0, 0])
    const op = await s.api<Settlement>(`/api/settlement/2024?property=${erle.propertyId}`)
    assert.equal(erle.sums.operating.balanceCents, op.statements.reduce((sum, st) => sum + st.balanceCents, 0))
    assert.equal(erle.sums.total.balanceCents, erle.sums.operating.balanceCents)
    assert.ok(erle.sums.total.count === erle.sums.operating.count)
    const lists = await s.api<{ plantId: string; period: { key: string; from: string; to: string } }[]>(`/api/heating-settlements?property=${erle.propertyId}`)
    assert.deepEqual(lists.filter((h) => h.period.to >= '2024-01-01' && h.period.to <= '2024-12-31').map((h) => h.period.key), ['2023-05'])
    const csv = await (await fetch(`${s.base}/api/settlement-overview?scope=all&year=2024&format=csv`)).text()
    assert.match(csv, /;Heizkosten;2023\/2024;/)
    assert.match(csv, /;Betriebskosten;2024;/)
    // Eine Zeile ohne Ergebnis: alle Betragsspalten leer, Stand Entwurf, Hinweis mit dem Satz
    const heizLine = csv.split('\r\n').find((l) => l.includes(';Heizkosten;')) ?? assert.fail('keine Heizzeile')
    assert.match(heizLine, /Entwurf;;;;;;;;;;;;;;;noch keine Kosten erfasst, noch kein Ergebnis|noch keine Kosten erfasst, noch kein Ergebnis/)
    // Allgemein: bisher, neu, Änderung, neu ab und die Heizteile nur bei „angekündigt“, über alle Zeilen aller Objekte
    for (const year of [2023, 2024, 2025]) {
      const text = await (await fetch(`${s.base}/api/settlement-overview?scope=all&year=${year}&format=csv`)).text()
      for (const line of text.slice(1).split('\r\n').slice(1).filter((l) => l !== '')) {
        const c = line.split(';')
        const at = (n: (typeof OVERVIEW_CSV_HEADER)[number]): string => c[OVERVIEW_CSV_HEADER.indexOf(n)] ?? ''
        if (at('Anpassung') === 'angekündigt') continue
        for (const n of ['Vorauszahlung bisher je Monat (EUR)', 'Vorauszahlung neu je Monat (EUR)', 'Änderung je Monat (EUR)', 'neu ab', 'davon Heizung bisher je Monat (EUR)', 'davon Heizung neu je Monat (EUR)', 'Bezeichnung des Heizteils'] as const) assert.equal(at(n), '', `${year}: ${n} in ${line.slice(0, 80)}`)
      }
    }
  } finally {
    s.stop()
  }
})

// Eine offene Abrechnung, deren Zeitraum noch läuft, hat in der Übersicht kein Ergebnis (Durchsicht von #773): Die Seite zeigt
// dort einen Entwurf mit Rückfragen; die Übersicht ist eine Auswertung und nennt keinen unreifen Betrag. Ein Abschluss bleibt.
test('Übersicht je Mieter: ein laufender Zeitraum und eine Abrechnung ohne erfasste Kosten haben kein Ergebnis und zählen nicht', async () => {
  const s = await startServerIn(fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-')), { NKA_TEST_TODAY: '2025-09-30' })
  try {
    const unit = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 60, participates: true })
    await post<Tenancy>(s, '/api/tenancies', { unitId: unit.id, tenantName: 'Erika Mustermann', persons: 1, start: '2024-01-01', end: null, prepayments: [{ from: '2024-01', monthlyCents: 16000 }] })
    // 2025 läuft noch (heute 30.09.): kein Ergebnis, obwohl die Seite ein Guthaben rechnet
    const page = await s.api<Settlement>('/api/settlement/2025')
    assert.ok((page.statements[0]?.balanceCents ?? 0) > 0, 'die Seite rechnet ein Guthaben')
    const laufend = (await overviewOf(s, 'scope=property&period=2025')).parts[0]
    const row = laufend?.rows[0]
    if (!row?.settled) return assert.fail('keine Zeile')
    assert.equal(row.caveat, 'running')
    assert.equal(laufend?.sums.total.count, 0)
    const csv = await (await fetch(`${s.base}/api/settlement-overview?scope=property&period=2025&format=csv`)).text()
    assert.match(csv, /;Betriebskosten;2025;01\.01\.2025;31\.12\.2025;Entwurf;;;;;;;;;alle Nebenkosten;;;;;;;;Zeitraum läuft noch, noch kein Ergebnis/)
    // 2024 ist beendet, aber ohne Kosten: kein Guthaben aus den Vorauszahlungen allein
    const ohne = (await overviewOf(s, 'scope=property&period=2024')).parts[0]?.rows[0]
    if (!ohne?.settled) return assert.fail('keine Zeile 2024')
    assert.equal(ohne.caveat, 'noCosts')
    // Mit Kosten ist es ein Ergebnis; abgeschlossen bleibt es, wie es ist
    await post<CostItem>(s, '/api/costItems', { period: '2024-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 60000, key: 'area' })
    const reif = (await overviewOf(s, 'scope=property&period=2024')).parts[0]
    assert.deepEqual([reif?.rows[0]?.settled && reif.rows[0].caveat, reif?.sums.total.count], [null, 1])
    await closeIt(s, '/api/settlement/2024/close')
    assert.equal((await overviewOf(s, 'scope=property&period=2024')).parts[0]?.sums.total.count, 1)
  } finally {
    s.stop()
  }
})

// #760: Eine Position ohne Verteilbasis wegen eines Fehlers (Einzelbeträge über der Rechnung), die nur das EG trägt: In der
// Übersicht hat das EG kein Ergebnis („unvollständig“), das OG behält seins.
test('Übersicht je Mieter: nicht verteilte Kosten nur beim betroffenen Mieter ohne Ergebnis (#760)', async () => {
  const s = await startServer()
  try {
    const unit = (name: string) => post<Unit>(s, '/api/units', { name, areaM2: 60, participates: true })
    const rent = (u: Unit, tenantName: string) => post<Tenancy>(s, '/api/tenancies', { unitId: u.id, tenantName, persons: 1, start: '2024-01-01', end: null, prepayments: [{ from: '2024-01', monthlyCents: 10000 }] })
    const eg = await unit('EG')
    const a = await rent(eg, 'Anna Albers')
    const b = await rent(await unit('OG'), 'Bernd Bauer')
    await post<CostItem>(s, '/api/costItems', { period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 120000, key: 'area' })
    await post<CostItem>(s, '/api/costItems', { period: '2025-01', category: 'Sonstige Betriebskosten', description: 'Nur EG', amountCents: 50000, key: 'amounts', participantUnitIds: [eg.id], tenancyAmounts: { [a.id]: 60000 }, namedTenancyIds: [a.id] })
    const page = await s.api<Settlement>('/api/settlement/2025')
    assert.deepEqual(page.undistributed?.map((u) => u.tenancyIds), [[a.id]])
    const rows = (await overviewOf(s, 'scope=property&period=2025')).parts[0]?.rows ?? assert.fail('kein Teil')
    const of = (id: string) => rows.find((r) => r.tenancyId === id && r.settled)
    const ra = of(a.id)
    const rb = of(b.id)
    assert.deepEqual([ra?.settled && ra.caveat, rb?.settled && rb.caveat], ['undistributed', null])
  } finally {
    s.stop()
  }
})

// #947 Punkt 3: Guthaben und Nachzahlung getrennt als Filter, in der Übersicht wie in der Datei
test('#947: Übersicht je Mieter nur mit Guthaben bzw. nur mit Nachzahlung, auch als Datei', async () => {
  const s = await startServer()
  try {
    const { nachzahler, guthaben } = await houseWithThree(s)
    const credit = await overviewOf(s, 'scope=property&period=2025&result=credit')
    assert.equal(credit.result, 'credit')
    assert.deepEqual(credit.parts[0]?.rows.map((r) => r.tenancyId), [guthaben.id])
    assert.equal(credit.sums.total.backPaymentCents, 0)
    const back = await overviewOf(s, 'scope=property&period=2025&result=backPayment')
    assert.deepEqual(back.parts[0]?.rows.map((r) => r.tenancyId), [nachzahler.id])
    assert.equal(back.sums.total.creditCents, 0)
    const all = await overviewOf(s, 'scope=property&period=2025&result=all')
    assert.equal(all.result, undefined)
    assert.equal(all.parts[0]?.rows.length, 3)
    const file = await fetch(`${s.base}/api/settlement-overview?scope=property&period=2025&result=backPayment&format=csv`)
    assert.match(file.headers.get('content-disposition') ?? '', /nachzahlungen\.csv/)
    const csv = await file.text()
    assert.match(csv, /Erika Mustermann/)
    assert.doesNotMatch(csv, /Hans Beispiel|Pauschal Paula/)
    assert.equal((await fetch(`${s.base}/api/settlement-overview?scope=property&period=2025&result=plus`)).status, 400)
  } finally {
    s.stop()
  }
})

// #1011: Die Mieternummer steht im Export nur, wo es eine gibt; nach dem Abschluss die des eingefrorenen Anschreibens.
test('#1011: Export und Übersicht mit Mieternummer, nach dem Abschluss die eingefrorene', async () => {
  const s = await startServer()
  try {
    await s.api('/api/settings', { method: 'PUT', body: JSON.stringify({ landlordName: 'Max Vermieter' }) })
    const unit = await s.api<Unit>('/api/units', { method: 'POST', body: JSON.stringify({ name: 'EG', areaM2: 60, participates: true }) })
    const tenancy = await s.api<Tenancy>('/api/tenancies', { method: 'POST', body: JSON.stringify({ unitId: unit.id, tenantName: 'Erika Mustermann', tenantNumber: '4711', persons: 1, start: '2024-01-01', end: null, prepayments: [{ from: '2024-01', monthlyCents: 4000 }] }) })
    await s.api<CostItem>('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 60000, key: 'area' }) })
    const json = async (): Promise<SettlementExport> => (await (await fetch(`${s.base}/api/settlement/2025/export?format=json`)).json()) as SettlementExport
    const csvHead = async (): Promise<string> => (await (await fetch(`${s.base}/api/settlement/2025/export?format=csv`)).text()).replace(/^\uFEFF/, '').split('\r\n')[0] ?? ''
    assert.equal((await json()).statements[0]?.tenantNumber, '4711')
    assert.ok((await csvHead()).endsWith(';Mieternummer'))
    const overview = (await (await fetch(`${s.base}/api/settlement-overview?scope=property&period=2025&format=csv`)).text()).replace(/^\uFEFF/, '').split('\r\n')
    assert.equal(overview[0], [...OVERVIEW_CSV_HEADER, 'Mieternummer'].join(';'))
    assert.ok(overview[1]?.endsWith(';4711'), overview[1])

    assert.equal((await fetch(`${s.base}/api/settlement/2025/close`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 201)
    await s.api(`/api/tenancies/${tenancy.id}`, { method: 'PUT', body: JSON.stringify({ tenantNumber: '9999' }) })
    assert.equal((await json()).statements[0]?.tenantNumber, '4711', 'eingefroren im Anschreiben')
    const overviewNow = async (): Promise<string[]> => (await (await fetch(`${s.base}/api/settlement-overview?scope=property&period=2025&format=csv`)).text()).replace(/^\uFEFF/, '').split('\r\n')
    assert.ok((await overviewNow())[1]?.endsWith(';4711'), 'Durchsicht: die Übersicht nimmt abgeschlossen die eingefrorene wie der Export')
    await s.api(`/api/tenancies/${tenancy.id}`, { method: 'PUT', body: JSON.stringify({ tenantNumber: '' }) })
    assert.equal((await json()).statements[0]?.tenantNumber, '4711')
  } finally {
    s.stop()
  }
})
