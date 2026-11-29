// Integrationstest: Export der Abrechnung als JSON und CSV (#415, Teil 3), offen und abgeschlossen.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { CostItem, Property, Settlement, Tenancy, Unit } from '../../shared/types.ts'
import type { SettlementExport } from '../src/settlementExport.ts'
import type { SettlementOverview } from '../../shared/tenantOverview.ts'
import { eq } from 'drizzle-orm'
import { closedSettlements, properties as propertiesTable } from '../src/db/schema.ts'
import { inDatabase, startServer, type Server } from '../testing/api.ts'
import { OVERVIEW_CSV_HEADER } from '../src/tenantOverview.ts'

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
    assert.equal(json.version, 1)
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
    assert.equal(part.sums.balanceCents, page.statements.reduce((sum, st) => sum + st.balanceCents, 0))
    assert.equal(part.sums.creditCents, page.statements.reduce((sum, st) => sum + Math.max(st.balanceCents, 0), 0))
    assert.equal(part.sums.backPaymentCents, page.statements.reduce((sum, st) => sum + Math.max(-st.balanceCents, 0), 0))
    assert.ok(part.sums.creditCents > 0 && part.sums.backPaymentCents > 0, 'beide Richtungen kommen vor')
    assert.equal(part.sums.creditCents - part.sums.backPaymentCents, part.sums.balanceCents)
    // Der Brief nennt 65 € statt bisher 40 €.
    const row = settled.find((r) => r.tenancyId === nachzahler.id) ?? assert.fail('Zeile fehlt')
    assert.equal(row.adjustment, 'announced')
    assert.deepEqual([row.beforeMonthlyCents, row.newMonthlyCents, row.changeMonthlyCents], [4000, 6500, 2500])
    assert.equal(row.fromMonth, page.letters?.[nachzahler.id]?.adjustment.from)
    // Das Mietverhältnis mit Pauschale steht mit Grund da und zählt in keine Summe.
    const unsettled = part.rows.find((r) => !r.settled) ?? assert.fail('keine Zeile ohne Abrechnung')
    assert.equal(unsettled.tenantName, 'Pauschal Paula')
    assert.equal(unsettled.settled ? '' : unsettled.reason, 'Nebenkosten als Pauschale, Heizung als Pauschale')
    assert.equal(part.sums.count, 2)
    assert.deepEqual(o.sums, part.sums)

    // Abgeschlossen und versendet: der eingefrorene Stand, auch wenn sich die Kosten danach ändern.
    await closeIt(s, '/api/settlement/2025/close')
    assert.equal((await overviewOf(s, 'scope=property&period=2025')).parts[0]?.state.kind, 'closed')
    assert.equal((await fetch(`${s.base}/api/settlement/2025/close`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sentAt: '2026-03-01' }) })).status, 200)
    const item = (await s.api<CostItem[]>('/api/costItems'))[0] ?? assert.fail('keine Position')
    await s.api(`/api/costItems/${item.id}`, { method: 'PUT', body: JSON.stringify({ amountCents: 300000 }) })
    const frozen = await overviewOf(s, 'scope=property&period=2025')
    assert.deepEqual(frozen.parts[0]?.state.kind === 'sent' ? frozen.parts[0].state.sentAt : null, '2026-03-01')
    assert.deepEqual(frozen.parts[0]?.rows, part.rows.map((r) => r), 'die Zeilen des Abschlusses sind die des Entwurfs')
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
      assert.equal(part?.sums.balanceCents, page.statements.reduce((sum, st) => sum + st.balanceCents, 0), `${part?.propertyId}: Saldo`)
      assert.equal(part?.sums.costsCents, page.statements.reduce((sum, st) => sum + st.totalShareCents, 0), `${part?.propertyId}: Kosten`)
    }
    assert.equal(o.sums.balanceCents, o.parts.reduce((sum, p) => sum + p.sums.balanceCents, 0))
    assert.equal(o.sums.count, 3)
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
    const blank = lines.indexOf('')
    assert.equal(blank - 1, 4, 'vier Mietverhältnisse in der Tabelle: drei im Haus, eines im Maihaus')
    assert.ok(lines.slice(1, blank).every((l) => l.split(';').length === OVERVIEW_CSV_HEADER.length), 'jede Zeile hat alle Spalten')
    assert.match(lines[blank + 1] ?? '', /^Summe;/)
    assert.match(lines[blank + 2] ?? '', /^Saldo \(Guthaben abzüglich Nachzahlung\);/)
    assert.ok(lines.slice(1, blank).some((l) => l.includes('ohne Abrechnung: Nebenkosten als Pauschale')))
    assert.ok(lines.slice(1, blank).some((l) => l.startsWith('Haus Mai mit einem sehr langen Namen;Mieterin im Maihaus;EG;01.05.2025;30.04.2026;Entwurf;')))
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
    assert.match(row.splitText ?? '', /^Davon entfallen .* auf Heizung und Warmwasser \(bisher 120,00.€\) und .* auf die übrigen Nebenkosten \(bisher 180,00.€\)\.$/)
    const csv = await (await fetch(`${s.base}/api/settlement-overview?scope=property&period=2025&format=csv`)).text()
    const cells = csv.split('\r\n')[1]?.split(';') ?? []
    assert.equal(cells[OVERVIEW_CSV_HEADER.indexOf('davon Heizung neu je Monat (EUR)')], (row.heatingNewCents / 100).toFixed(2).replace('.', ','))
    assert.equal(cells[OVERVIEW_CSV_HEADER.indexOf('Bezeichnung des Heizteils')], 'Heizung')
  } finally {
    s.stop()
  }
})
