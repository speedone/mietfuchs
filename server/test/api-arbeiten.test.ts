// Integrationstests gegen den echten Server: erledigte Arbeiten (#801, PR 5, Entwurf 6) und die Auswertung „Kosten je
// Wohnung“ (6.5). Arbeit anlegen, ändern, löschen mit den Regeln aus db/works.ts; eine Prüfung oder Wartung mit Pflicht
// setzt deren letzte Prüfung (6.4) und gelöscht gilt wieder die vorige; Verknüpfung nur mit Kostenpositionen desselben
// Objekts, nie eine zweite Buchung; Dokumente an Gerät und Arbeit (6.3); Wohnung löschen und verschieben; Kosten je
// Wohnung mit der Invariante „Summe der Zeilen = Summe der Positionen im Steuerbericht“ und der CSV-Datei.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { CostItem, CostsByUnit, Equipment, Property, StoredDocument, TaxReport, Unit, UnitDependents, WorkEntry } from '../../shared/types.ts'
import type { DutyListItem } from '../../shared/maintenance/duties.ts'
import { sql } from 'drizzle-orm'
import { type Server, errorFrom, inDatabase, restore, withEnv } from '../testing/api.ts'
import { journalOf } from '../testing/revert.ts'

const TODAY = '2026-12-05'
const post = <T>(s: Server, url: string, body: unknown) => s.api<T>(url, { method: 'POST', body: JSON.stringify(body) })
const put = <T>(s: Server, url: string, body: unknown) => s.api<T>(url, { method: 'PUT', body: JSON.stringify(body) })
const send = (s: Server, method: string, url: string, body?: unknown) =>
  fetch(`${s.base}${url}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
const duties = async (s: Server) => (await s.api<{ today: string, items: DutyListItem[] }>('/api/duties')).items

async function refused(res: Response, status: number, pattern: RegExp): Promise<void> {
  assert.equal(res.status, status, await res.clone().text())
  assert.match(await errorFrom(res), pattern)
}

test('Arbeiten: anlegen, ändern, löschen; eine Wartung mit Pflicht setzt die letzte Prüfung, gelöscht gilt die vorige', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const unit = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 80, participates: true })
    const alarms = await post<Equipment>(s, '/api/equipment', { unitId: unit.id, kind: 'smokeAlarm', quantity: 3, installedOn: '2024-03-01' })
    await put(s, `/api/equipment/${alarms.id}/duties/smokeAlarm.inspection`, { lastDoneOn: '2025-11-01' })
    const before = (await duties(s)).find((d) => d.equipmentId === alarms.id && d.dutyKey === 'smokeAlarm.inspection')
    assert.equal(before?.lastDoneOn, '2025-11-01')

    // Das Gerät bestimmt die Wohnung, auch ohne Angabe.
    const work = await post<WorkEntry>(s, '/api/works', { equipmentId: alarms.id, kind: 'inspection', dutyKey: 'smokeAlarm.inspection', doneOn: '2026-11-20', contractor: 'Elektro Muster' })
    assert.equal(work.unitId, unit.id)
    assert.deepEqual(work.costItemIds, [])
    assert.equal(work.byCommunity, false)
    const after = (await duties(s)).find((d) => d.id === before?.id)
    assert.equal(after?.lastDoneOn, '2026-11-20', 'die Arbeit ist die letzte Prüfung')
    assert.ok(after?.nextDue && after.nextDue > '2027-01-01')
    const [entry] = await journalOf(s, '?limit=1')
    assert.match(entry.title, /Arbeit eingetragen/)

    // Ändern nach Anwesenheit des Schlüssels; mit `ifUnchanged` nur auf dem gesehenen Stand.
    const changed = await put<WorkEntry>(s, `/api/works/${work.id}`, { note: 'Alle drei geprüft', ifUnchanged: work })
    assert.equal(changed.note, 'Alle drei geprüft')
    assert.equal(changed.dutyKey, 'smokeAlarm.inspection')
    await refused(await send(s, 'PUT', `/api/works/${work.id}`, { note: 'anders', ifUnchanged: work }), 409, /geändert/)
    // Die Art wechselt zur Reparatur: Die Pflicht fällt weg, wenn der Rumpf keine nennt.
    const repair = await put<WorkEntry>(s, `/api/works/${work.id}`, { kind: 'repair' })
    assert.equal(repair.dutyKey, null)
    assert.equal((await duties(s)).find((d) => d.id === before?.id)?.lastDoneOn, '2025-11-01', 'ohne Pflicht gilt wieder die Einstellung')
    await put(s, `/api/works/${work.id}`, { kind: 'maintenance', dutyKey: 'smokeAlarm.inspection' })
    assert.equal((await duties(s)).find((d) => d.id === before?.id)?.lastDoneOn, '2026-11-20')

    // Gelöscht gilt wieder die vorige Angabe.
    assert.equal((await send(s, 'DELETE', `/api/works/${work.id}`)).status, 200)
    assert.equal((await duties(s)).find((d) => d.id === before?.id)?.lastDoneOn, '2025-11-01')
    assert.equal((await send(s, 'DELETE', `/api/works/${work.id}`)).status, 404)
    assert.deepEqual(await s.api<WorkEntry[]>('/api/works'), [])
  })
})

test('Arbeiten: Regeln (Zukunft, Pflicht nur bei Prüfung und Wartung am Gerät, Kostenposition nur desselben Objekts)', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const [first] = await s.api<Property[]>('/api/properties')
    if (!first) return assert.fail('kein Objekt')
    const other = await post<Property>(s, '/api/properties', { name: 'Zweites Haus' })
    const unit = await post<Unit>(s, `/api/units?property=${first.id}`, { name: 'EG', areaM2: 80, participates: true })
    const otherUnit = await post<Unit>(s, `/api/units?property=${other.id}`, { name: 'Fremd', areaM2: 50, participates: true })
    const alarms = await post<Equipment>(s, `/api/equipment?property=${first.id}`, { unitId: unit.id, kind: 'smokeAlarm', quantity: 1 })
    const own = await post<CostItem>(s, `/api/costItems?property=${first.id}`, { year: 2026, category: 'Nicht umlagefähig', description: 'Melder', amountCents: 12000, key: 'direct', directUnitId: unit.id })
    const foreign = await post<CostItem>(s, `/api/costItems?property=${other.id}`, { year: 2026, category: 'Nicht umlagefähig', description: 'Fremd', amountCents: 5000, key: 'area' })
    const url = `/api/works?property=${first.id}`

    await refused(await send(s, 'POST', url, { kind: 'repair', doneOn: '2026-12-24' }), 400, /Zukunft/)
    await refused(await send(s, 'POST', url, { kind: 'putzen', doneOn: '2026-12-01' }), 400, /Art der Arbeit/)
    await refused(await send(s, 'POST', url, { kind: 'repair', doneOn: '01.12.2026' }), 400, /JJJJ-MM-TT/)
    await refused(await send(s, 'POST', url, { kind: 'repair', equipmentId: alarms.id, dutyKey: 'smokeAlarm.inspection', doneOn: '2026-12-01' }), 400, /nur eine Prüfung oder Wartung/)
    await refused(await send(s, 'POST', url, { kind: 'inspection', dutyKey: 'smokeAlarm.inspection', doneOn: '2026-12-01' }), 400, /gehört zu einem Gerät/)
    await refused(await send(s, 'POST', url, { kind: 'inspection', equipmentId: alarms.id, dutyKey: 'elevator.main', doneOn: '2026-12-01' }), 400, /gibt es für diese Ausstattung nicht/)
    await refused(await send(s, 'POST', url, { kind: 'repair', unitId: otherUnit.id, doneOn: '2026-12-01' }), 400, /Wohnung gibt es in diesem Objekt nicht/)
    await refused(await send(s, 'POST', url, { kind: 'repair', costItemIds: [foreign.id], doneOn: '2026-12-01' }), 400, /anderen Objekt/)
    await refused(await send(s, 'POST', url, { kind: 'repair', contractor: 'x'.repeat(121), doneOn: '2026-12-01' }), 400, /zu lang/)

    // Verknüpft: die Position bleibt, wie sie ist, kein zweiter Betrag.
    const items = (await s.api<CostItem[]>(`/api/costItems?property=${first.id}`)).length
    const work = await post<WorkEntry>(s, url, { kind: 'repair', unitId: unit.id, costItemIds: [own.id, own.id], doneOn: '2026-12-01', byCommunity: true })
    assert.deepEqual(work.costItemIds, [own.id])
    assert.equal(work.byCommunity, true)
    assert.equal((await s.api<CostItem[]>(`/api/costItems?property=${first.id}`)).length, items)
    // Eine verknüpfte Position wechselt nicht das Objekt: sonst verwiese die Arbeit über die Grenze, und das eigene
    // Backup spielte sich nicht mehr ein.
    await refused(await send(s, 'PUT', `/api/costItems/${own.id}?property=${first.id}`, { ...own, key: 'area', directUnitId: null, propertyId: other.id }), 400, /Arbeit vom 01\.12\.2026/)
    assert.equal((await s.api<CostItem[]>(`/api/costItems?property=${first.id}`)).find((c) => c.id === own.id)?.propertyId, first.id)
    const backup = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
    assert.equal((await restore(s, backup)).status, 200, 'das eigene Backup spielt sich ein')
    // Gelöschte Position: die Verknüpfung fällt mit (CASCADE), die Arbeit bleibt.
    assert.equal((await send(s, 'DELETE', `/api/costItems/${own.id}?property=${first.id}`)).status, 200)
    assert.deepEqual((await s.api<WorkEntry[]>(url))[0]?.costItemIds, [])
    // Im anderen Objekt gewählt: 409 wie bei jedem Datensatz.
    await refused(await send(s, 'PUT', `/api/works/${work.id}?property=${other.id}`, { note: 'x' }), 409, /gehört zu/)
    assert.deepEqual(await s.api<WorkEntry[]>(`/api/works?property=${other.id}`), [])
  })
})

test('Arbeiten: Dokumente an Gerät und Arbeit; Löschen lässt sie am Objekt; Wohnung löschen und verschieben', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const unit = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 80, participates: true })
    const alarms = await post<Equipment>(s, '/api/equipment', { unitId: unit.id, kind: 'smokeAlarm', quantity: 2 })
    const work = await post<WorkEntry>(s, '/api/works', { equipmentId: alarms.id, kind: 'maintenance', doneOn: '2026-10-01' })
    const atEquipment = await post<StoredDocument>(s, '/api/documents', { kind: 'notiz', date: '2026-10-01', text: 'Bedienungsanleitung', equipmentId: alarms.id })
    assert.equal(atEquipment.unitId, unit.id, 'das Gerät bestimmt die Wohnung')
    assert.equal(atEquipment.equipmentId, alarms.id)
    assert.equal(atEquipment.workId, null)
    assert.match(atEquipment.subjectLabel, /^Ausstattung Rauchwarnmelder, Wohnung EG$/)
    const atWork = await post<StoredDocument>(s, '/api/documents', { kind: 'notiz', date: '2026-10-01', text: 'Prüfprotokoll', workId: work.id })
    assert.equal(atWork.equipmentId, alarms.id, 'die Arbeit bestimmt das Gerät')
    assert.match(atWork.subjectLabel, /^Arbeit Wartung vom 01\.10\.2026, Rauchwarnmelder, Wohnung EG$/)
    assert.deepEqual((await s.api<StoredDocument[]>(`/api/documents?equipment=${alarms.id}`)).map((d) => d.id).sort(), [atEquipment.id, atWork.id].sort())
    assert.deepEqual((await s.api<StoredDocument[]>(`/api/documents?work=${work.id}`)).map((d) => d.id), [atWork.id])
    await refused(await send(s, 'POST', '/api/documents', { kind: 'notiz', date: '2026-10-01', text: 'x', equipmentId: 'gibt-es-nicht' }), 404, /Ausstattung gibt es nicht/)

    // Arbeit gelöscht: das Dokument bleibt am Gerät.
    await send(s, 'DELETE', `/api/works/${work.id}`)
    const kept = (await s.api<StoredDocument[]>('/api/documents')).find((d) => d.id === atWork.id)
    assert.equal(kept?.workId, null)
    assert.equal(kept?.equipmentId, alarms.id)
    // Gerät gelöscht: beide Dokumente bleiben an der Wohnung.
    await send(s, 'DELETE', `/api/equipment/${alarms.id}`)
    for (const d of await s.api<StoredDocument[]>('/api/documents')) {
      assert.equal(d.equipmentId, null)
      assert.equal(d.unitId, unit.id)
    }

    // Wohnung mit Arbeit: die Löschfrage zählt sie, Verschieben lehnt ab, Löschen nimmt sie mit.
    await post<WorkEntry>(s, '/api/works', { unitId: unit.id, kind: 'repair', doneOn: '2026-09-01', description: 'Fenster' })
    assert.equal((await s.api<UnitDependents>(`/api/units/${unit.id}/dependents`)).works, 1)
    const [first] = await s.api<Property[]>('/api/properties')
    const other = await post<Property>(s, '/api/properties', { name: 'Zweites Haus' })
    await refused(await send(s, 'PUT', `/api/units/${unit.id}?property=${first?.id}`, { propertyId: other.id }), 400, /erledigte Arbeiten/)
    assert.equal((await send(s, 'DELETE', `/api/units/${unit.id}`)).status, 200)
    assert.deepEqual(await s.api<WorkEntry[]>(`/api/works?property=${first?.id}`), [])
  })
})

test('Arbeiten: Gerät in eine andere Wohnung, Arbeit an anderen Ort: Arbeiten und Dokumente ziehen mit', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const eg = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 80, participates: true })
    const og = await post<Unit>(s, '/api/units', { name: 'OG', areaM2: 80, participates: true })
    const alarm = await post<Equipment>(s, '/api/equipment', { unitId: eg.id, kind: 'smokeAlarm', quantity: 1 })
    const work = await post<WorkEntry>(s, '/api/works', { equipmentId: alarm.id, kind: 'inspection', dutyKey: 'smokeAlarm.inspection', doneOn: '2026-06-01' })
    const atWork = await post<StoredDocument>(s, '/api/documents', { kind: 'notiz', date: '2026-06-01', text: 'Protokoll', workId: work.id })
    const atAlarm = await post<StoredDocument>(s, '/api/documents', { kind: 'notiz', date: '2026-06-01', text: 'Anleitung', equipmentId: alarm.id })
    const doc = async (id: string) => (await s.api<StoredDocument[]>('/api/documents')).find((d) => d.id === id) ?? assert.fail('Dokument fehlt')

    await put(s, `/api/equipment/${alarm.id}`, { unitId: og.id })
    assert.equal((await s.api<WorkEntry[]>('/api/works'))[0]?.unitId, og.id, 'die Arbeit folgt ihrem Gerät')
    for (const id of [atWork.id, atAlarm.id]) {
      const d = await doc(id)
      assert.equal(d.unitId, og.id)
      assert.match(d.subjectLabel, /Wohnung OG$/)
    }
    // Die alte Wohnung löschen nimmt die Arbeit nicht mehr mit.
    assert.equal((await send(s, 'DELETE', `/api/units/${eg.id}`)).status, 200)
    assert.equal((await s.api<WorkEntry[]>('/api/works')).length, 1)

    // Die Arbeit wechselt an das ganze Haus: ihr Dokument folgt, das Dokument am Gerät bleibt dort.
    await put(s, `/api/works/${work.id}`, { equipmentId: null, unitId: null, dutyKey: null })
    const moved = await doc(atWork.id)
    assert.equal(moved.equipmentId, null)
    assert.equal(moved.unitId, null)
    assert.match(moved.subjectLabel, /^Arbeit Prüfung vom 01\.06\.2026$/)
    assert.equal((await doc(atAlarm.id)).equipmentId, alarm.id)
  })
})

test('Arbeiten im Verlauf: Tag deutsch, Gerät und Arbeit eines Dokuments mit Namen', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const alarm = await post<Equipment>(s, '/api/equipment', { kind: 'elevator', quantity: 1 })
    const work = await post<WorkEntry>(s, '/api/works', { equipmentId: alarm.id, kind: 'repair', doneOn: '2026-06-01' })
    const [workEntry] = await journalOf(s, '?limit=1')
    assert.match(workEntry?.title ?? '', /01\.06\.2026/)
    assert.doesNotMatch(workEntry?.title ?? '', /2026-06-01/)
    await post<StoredDocument>(s, '/api/documents', { kind: 'notiz', date: '2026-06-01', text: 'Protokoll', workId: work.id })
    const [docEntry] = await journalOf(s, '?limit=1')
    const detail = await s.api<{ changes: { table: string, refs: Record<string, string> }[] }>(`/api/journal/${docEntry?.id}`)
    const refs = detail.changes.find((c) => c.table === 'documents')?.refs ?? assert.fail('keine Zeile des Dokuments')
    assert.equal(refs[`equipment_id=${alarm.id}`], alarm.label)
    assert.match(refs[`work_id=${work.id}`] ?? '', /01\.06\.2026/)
  })
})

test('Wohnung verschieben: ein Dokument an einem Gerät einer anderen Wohnung nennt der Satz verständlich', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const [first] = await s.api<Property[]>('/api/properties')
    const eg = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 80, participates: true })
    const og = await post<Unit>(s, '/api/units', { name: 'OG', areaM2: 80, participates: true })
    const alarm = await post<Equipment>(s, '/api/equipment', { unitId: og.id, kind: 'smokeAlarm', quantity: 1 })
    const doc = await post<StoredDocument>(s, '/api/documents', { kind: 'notiz', date: '2026-06-01', text: 'Anleitung', equipmentId: alarm.id })
    // Ein Stand von vor dem Mitziehen: Das Dokument steht noch bei der Wohnung, in der das Gerät früher hing.
    await inDatabase(s, (db) => db.run(sql`UPDATE documents SET unit_id = ${eg.id} WHERE id = ${doc.id}`))
    const other = await post<Property>(s, '/api/properties', { name: 'Zweites Haus' })
    const res = await send(s, 'PUT', `/api/units/${eg.id}?property=${first?.id}`, { propertyId: other.id })
    assert.equal(res.status, 400, await res.clone().text())
    const text = await errorFrom(res)
    assert.match(text, /Dokumente an Geräten oder Arbeiten einer anderen Wohnung/)
    assert.doesNotMatch(text, /null/)
  })
})

test('Kosten je Wohnung: Zuordnung je Einheit, Erhaltung getrennt, davon aus Arbeiten; Summe gleich Steuerbericht; CSV', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const eg = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 80, participates: true })
    const og = await post<Unit>(s, '/api/units', { name: 'OG', areaM2: 60, participates: true })
    const cost = (body: Record<string, unknown>) => post<CostItem>(s, '/api/costItems', { year: 2025, key: 'area', ...body })
    await cost({ category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 50000 })
    await cost({ category: 'Gartenpflege', description: 'Garten', amountCents: 30000, key: 'direct', directUnitId: og.id })
    const bad = await cost({ category: 'Nicht umlagefähig', description: 'Bad EG', amountCents: 80000, key: 'direct', directUnitId: eg.id, vendor: 'Sanitär Muster' })
    await cost({ category: 'Nicht umlagefähig', description: 'Dach', amountCents: 200000 })
    await cost({ category: 'Zuführung Erhaltungsrücklage', description: 'Rücklage', amountCents: 40000 })
    await post<WorkEntry>(s, '/api/works', { unitId: eg.id, kind: 'repair', doneOn: '2025-05-10', contractor: 'Sanitär Muster', costItemIds: [bad.id] })

    const result = await s.api<CostsByUnit>('/api/costs-by-unit?year=2025')
    assert.deepEqual(result.rows.map((r) => r.name), ['EG', 'OG', 'Ganzes Haus'])
    const [rowEg, rowOg, house] = result.rows
    if (!rowEg || !rowOg || !house) return assert.fail('drei Zeilen erwartet')
    assert.deepEqual([rowEg.runningCents, rowEg.maintenanceCents, rowEg.fromWorksCents, rowEg.totalCents], [0, 80000, 80000, 80000])
    assert.deepEqual([rowOg.runningCents, rowOg.maintenanceCents, rowOg.totalCents], [30000, 0, 30000])
    assert.deepEqual([house.runningCents, house.maintenanceCents, house.totalCents], [50000, 200000, 250000])
    assert.equal(rowEg.items[0]?.works[0]?.contractor, 'Sanitär Muster')
    assert.equal(rowEg.items[0]?.vendor, 'Sanitär Muster')

    // Invariante (Entwurf 14.1): Summe der Zeilen = Summe der Positionen im Steuerbericht, ohne Zuführung zur Rücklage.
    const tax = await s.api<TaxReport>('/api/taxreport/2025')
    const fromTax = tax.expenses.items.filter((i) => !i.operatingPowerBalance && !i.co2RefundPaidOut && !i.spreadFrom && i.category !== 'Zuführung Erhaltungsrücklage')
      .reduce((sum, i) => sum + i.amountCents, 0)
    assert.equal(result.totalCents, fromTax)
    assert.equal(result.rows.reduce((sum, r) => sum + r.totalCents, 0), result.totalCents)
    assert.equal(result.totalCents, 360000)

    // Ein anderes Jahr: die Wohnungen stehen da, ohne Kosten.
    const empty = await s.api<CostsByUnit>('/api/costs-by-unit?year=2024')
    assert.deepEqual(empty.rows.map((r) => [r.name, r.totalCents]), [['EG', 0], ['OG', 0]])
    assert.equal((await send(s, 'GET', '/api/costs-by-unit?year=abc')).status, 400)

    const csv = await fetch(`${s.base}/api/costs-by-unit?year=2025&format=csv`)
    assert.match(csv.headers.get('content-type') ?? '', /text\/csv/)
    const bytes = Buffer.from(await csv.arrayBuffer())
    assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'mit BOM')
    const lines = bytes.subarray(3).toString('utf8').split('\r\n')
    assert.equal(lines[0], 'Einheit;Betriebskosten (EUR);Erhaltung und Reparatur (EUR);davon aus Arbeiten (EUR);Summe (EUR)')
    assert.equal(lines[1], 'EG;0,00;800,00;800,00;800,00')
    assert.equal(lines[4], 'Summe 2025;800,00;2800,00;800,00;3600,00')
  })
})

// Sammelerledigung (Praxisrunde A, #801): Die Wartungsfirma prüft alle Rauchwarnmelder des Hauses an einem Tag. Eine
// Arbeit am Haus erledigt die Pflicht für jedes gewählte Gerät (`dutyEquipmentIds`, Tabelle `work_equipment`).
test('Arbeiten: eine Arbeit erledigt die Pflicht für mehrere Geräte; Regeln, Ändern, Löschen, Backup', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const [first] = await s.api<Property[]>('/api/properties')
    if (!first) return assert.fail('kein Objekt')
    const units: Unit[] = []
    for (const name of ['EG', 'OG', 'DG']) units.push(await post<Unit>(s, '/api/units', { name, areaM2: 60, participates: true }))
    const alarms = await post<Equipment[]>(s, '/api/equipment/smoke-alarms', { units: units.map((u) => ({ unitId: u.id, quantity: 2 })), installedOn: '2018' })
    const heating = await post<Equipment>(s, '/api/equipment', { kind: 'heating', quantity: 1, installedOn: '2015' })
    const ids = alarms.map((a) => a.id)
    const [a0, a1, a2] = ids
    if (!a0 || !a1 || !a2) return assert.fail('drei Melder erwartet')
    const inspection = async (id: string) => (await s.api<{ items: DutyListItem[] }>(`/api/duties?property=${first.id}`)).items.find((d) => d.equipmentId === id && d.dutyKey === 'smokeAlarm.inspection')

    const work = await post<WorkEntry>(s, '/api/works', { kind: 'inspection', dutyKey: 'smokeAlarm.inspection', dutyEquipmentIds: ids, doneOn: '2026-03-01', contractor: 'Brandschutz Meyer' })
    assert.equal(work.unitId, null, 'mehrere Wohnungen: die Arbeit steht am Haus')
    assert.equal(work.equipmentId, null)
    assert.deepEqual([...work.dutyEquipmentIds].sort(), [...ids].sort())
    for (const id of ids) assert.equal((await inspection(id))?.lastDoneOn, '2026-03-01', 'jedes gewählte Gerät gilt als geprüft')

    // Regeln: nur Geräte, deren Art die Pflicht kennt; nur mit Pflicht; nicht neben einem einzelnen Gerät.
    await refused(await send(s, 'POST', '/api/works', { kind: 'inspection', dutyKey: 'smokeAlarm.inspection', dutyEquipmentIds: [...ids, heating.id], doneOn: '2026-03-01' }), 400, /gibt es für diese Ausstattung nicht/)
    await refused(await send(s, 'POST', '/api/works', { kind: 'repair', dutyEquipmentIds: ids, doneOn: '2026-03-01' }), 400, /Prüfpflicht/)
    await refused(await send(s, 'POST', '/api/works', { kind: 'inspection', dutyKey: 'smokeAlarm.inspection', equipmentId: a0, dutyEquipmentIds: ids, doneOn: '2026-03-01' }), 400, /entweder/)
    const other = await post<Property>(s, '/api/properties', { name: 'Zweites Haus' })
    const foreign = await post<Equipment>(s, `/api/equipment?property=${other.id}`, { kind: 'smokeAlarm', quantity: 1 })
    await refused(await send(s, 'POST', `/api/works?property=${first.id}`, { kind: 'inspection', dutyKey: 'smokeAlarm.inspection', dutyEquipmentIds: [a0, foreign.id], doneOn: '2026-03-01' }), 400, /in diesem Objekt nicht/)

    // Ein einziges Gerät: die Arbeit steht an ihm, wie bisher.
    const single = await post<WorkEntry>(s, `/api/works?property=${first.id}`, { kind: 'maintenance', dutyKey: 'smokeAlarm.inspection', dutyEquipmentIds: [a1], doneOn: '2026-04-01' })
    assert.equal(single.equipmentId, a1)
    assert.equal(single.unitId, units[1]?.id)
    assert.deepEqual(single.dutyEquipmentIds, [])
    await send(s, 'DELETE', `/api/works/${single.id}?property=${first.id}`)

    // Ändern: ein Gerät abgewählt, dessen Prüfung fällt auf die vorige Angabe zurück.
    const changed = await put<WorkEntry>(s, `/api/works/${work.id}?property=${first.id}`, { dutyEquipmentIds: [a1, a2], ifUnchanged: work })
    assert.deepEqual([...changed.dutyEquipmentIds].sort(), [a1, a2].sort())
    assert.equal((await inspection(a0))?.lastDoneOn, null)
    assert.equal((await inspection(a1))?.lastDoneOn, '2026-03-01')
    // Andere Art ohne Pflicht: die Geräteliste fällt mit der Pflicht weg.
    const repaired = await put<WorkEntry>(s, `/api/works/${work.id}?property=${first.id}`, { kind: 'repair', dutyKey: null })
    assert.deepEqual(repaired.dutyEquipmentIds, [])
    await put(s, `/api/works/${work.id}?property=${first.id}`, { kind: 'inspection', dutyKey: 'smokeAlarm.inspection', dutyEquipmentIds: ids })

    // Ein Gerät gelöscht: Es fällt aus der Arbeit, die Arbeit bleibt.
    await send(s, 'DELETE', `/api/equipment/${a2}?property=${first.id}`)
    const afterDelete = (await s.api<WorkEntry[]>(`/api/works?property=${first.id}`)).find((w) => w.id === work.id)
    assert.deepEqual([...(afterDelete?.dutyEquipmentIds ?? [])].sort(), [a0, a1].sort())

    const backup = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
    assert.equal((await restore(s, backup)).status, 200, 'das eigene Backup spielt sich ein')
    assert.equal((await s.api<WorkEntry[]>(`/api/works?property=${first.id}`)).find((w) => w.id === work.id)?.dutyEquipmentIds.length, 2)
    // Ein Verweis auf ein Gerät eines anderen Objekts (nur von Hand möglich) hält das Einspielen auf.
    await inDatabase(s, (db) => db.run(sql`INSERT INTO work_equipment (work_id, equipment_id) VALUES (${work.id}, ${foreign.id})`))
    const broken = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
    const answer = await restore(s, broken)
    assert.notEqual(answer.status, 200)
    assert.match(answer.body.error ?? '', /anderen Objekts/)
  })
})
