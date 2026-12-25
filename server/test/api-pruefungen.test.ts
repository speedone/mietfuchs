// Integrationstests gegen den echten Server: Prüfungen und eigene Termine (#801, PR 4, Entwurf 5, 9 und 10.3). Liste
// der Pflichten je Objekt, Einstellung je Pflicht (eigener Abstand nur nach der Regel von `dutiesOf`, letzte Prüfung,
// ausgeschaltet mit Grund), eigene Termine (Objekt, alle Objekte, Erledigt mit und ohne Wiederholung), „Demnächst
// fällig“ mit beiden Arten, Wohnung löschen, Rücksprung und Backup. Die Regeln im Einzelnen prüft pruefungen.test.ts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { CustomReminder, Damage, Equipment, Meter, Property, Unit, UnitDependents, UpcomingDeadlines } from '../../shared/types.ts'
import type { DutyListItem } from '../../shared/maintenance/duties.ts'
import { type Server, errorFrom, restore, withEnv } from '../testing/api.ts'
import { journalOf, revert } from '../testing/revert.ts'

const TODAY = '2026-12-05'
const post = <T>(s: Server, url: string, body: unknown) => s.api<T>(url, { method: 'POST', body: JSON.stringify(body) })
const put = <T>(s: Server, url: string, body: unknown) => s.api<T>(url, { method: 'PUT', body: JSON.stringify(body) })
const send = (s: Server, method: string, url: string, body?: unknown) =>
  fetch(`${s.base}${url}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
const duties = async (s: Server, query = '') => (await s.api<{ today: string, items: DutyListItem[] }>(`/api/duties${query}`)).items
const reminders = (s: Server, query = '') => s.api<CustomReminder[]>(`/api/custom-reminders${query}`)

async function refused(res: Response, status: number, pattern: RegExp): Promise<void> {
  assert.equal(res.status, status, await res.clone().text())
  assert.match(await errorFrom(res), pattern)
}

test('Prüfungen: Liste je Gerät mit Rechtsgrundlage, Eichfrist aus dem Zähler, Einstellung mit Regeln', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const unit = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 80, participates: true })
    const alarms = await post<Equipment>(s, '/api/equipment', { unitId: unit.id, kind: 'smokeAlarm', quantity: 3, installedOn: '2024-03-01' })
    const meter = await post<Meter>(s, '/api/meters', { name: 'Kaltwasser EG', unitId: unit.id, type: 'kaltwasser', unit: 'm³', calibratedUntil: 2027 })
    const items = await duties(s)
    const inspection = items.find((d) => d.equipmentId === alarms.id && d.dutyKey === 'smokeAlarm.inspection')
    if (!inspection) return assert.fail('Inspektion der Rauchwarnmelder fehlt')
    assert.equal(inspection.unitName, 'EG')
    assert.ok(inspection.norm, 'mit Rechtsgrundlage')
    assert.equal(inspection.setting, null)
    // Die Eichfrist steht als Pflicht da, gelesen aus dem Zähler (E14), nicht gespeichert.
    const calibration = items.find((d) => d.meterId === meter.id)
    if (!calibration) return assert.fail('Eichfrist fehlt')
    assert.equal(calibration.nextDue, '2027-12-31')
    assert.equal(calibration.rank, 'due')

    // Letzte Prüfung trägt den nächsten Termin.
    const saved = await put<{ setting: { lastDoneOn: string } | null }>(s, `/api/equipment/${alarms.id}/duties/smokeAlarm.inspection`, { lastDoneOn: '2026-11-01' })
    assert.equal(saved.setting?.lastDoneOn, '2026-11-01')
    const after = (await duties(s)).find((d) => d.id === inspection.id)
    assert.equal(after?.lastDoneOn, '2026-11-01')
    assert.ok(after?.nextDue && after.nextDue > TODAY)

    await refused(await send(s, 'PUT', `/api/equipment/${alarms.id}/duties/elevator.main`, { lastDoneOn: '2026-11-01' }), 400, /gibt es für diese Ausstattung nicht/)
    await refused(await send(s, 'PUT', `/api/equipment/${alarms.id}/duties/smokeAlarm.inspection`, { lastDoneOn: '2026-12-24' }), 400, /Zukunft/)
    await refused(await send(s, 'PUT', `/api/equipment/${alarms.id}/duties/smokeAlarm.inspection`, { intervalMonths: 0 }), 400, /ganze Zahl/)
    await refused(await send(s, 'PUT', `/api/equipment/${alarms.id}/duties/smokeAlarm.inspection`, { lastDueMonth: '2026-11', lastDoneOn: '2026-11-01' }), 400, /Aufzug/)
    assert.equal((await send(s, 'PUT', `/api/equipment/gibt-es-nicht/duties/smokeAlarm.inspection`, {})).status, 404)

    // Ausgeschaltet mit Grund: trifft nicht zu, mit dem Grund als Notiz.
    await put(s, `/api/equipment/${alarms.id}/duties/smokeAlarm.inspection`, { disabledReason: 'Wartet der Mieter' })
    const off = (await duties(s)).find((d) => d.id === inspection.id)
    assert.equal(off?.applies, 'no')
    assert.equal(off?.note, 'Wartet der Mieter')
    // Ohne jede Angabe fällt die Zeile weg.
    assert.deepEqual(await put(s, `/api/equipment/${alarms.id}/duties/smokeAlarm.inspection`, {}), { setting: null })
    assert.equal((await duties(s)).find((d) => d.id === inspection.id)?.setting, null)
    const [entry] = await journalOf(s, '?limit=1')
    assert.match(entry.title, /Prüfung eingestellt/)
  })
})

test('Prüfungen: ein eigener Abstand bei gesetzlicher Frist nur kürzer', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const elevator = await post<Equipment>(s, '/api/equipment', { unitId: null, kind: 'elevator', quantity: 1, installedOn: '2020-05-01' })
    const main = (await duties(s)).find((d) => d.equipmentId === elevator.id && d.dutyKey === 'elevator.main')
    if (!main || main.intervalMonths === null) return assert.fail('Hauptprüfung des Aufzugs mit Abstand fehlt')
    await refused(await send(s, 'PUT', `/api/equipment/${elevator.id}/duties/elevator.main`, { intervalMonths: main.intervalMonths + 1 }), 400, /nur kürzer/)
    const shorter = main.intervalMonths - 1
    await put(s, `/api/equipment/${elevator.id}/duties/elevator.main`, { intervalMonths: shorter })
    assert.equal((await duties(s)).find((d) => d.id === main.id)?.intervalMonths, shorter)
  })
})

test('Eigene Termine: anlegen, ändern, erledigen mit und ohne Wiederholung, für alle Objekte', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const unit = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 80, participates: true })
    const once = await post<CustomReminder>(s, '/api/custom-reminders', { title: 'Dachrinne reinigen', dueOn: '2026-12-20', unitId: unit.id })
    assert.equal(once.unitId, unit.id)
    assert.equal(once.anchorDay, 20)
    assert.ok(once.propertyId)
    const yearly = await post<CustomReminder>(s, '/api/custom-reminders', { title: 'Grundsteuer prüfen', dueOn: '2027-01-31', repeatMonths: 1, allProperties: true })
    assert.equal(yearly.propertyId, null)

    await refused(await send(s, 'POST', '/api/custom-reminders', { title: '', dueOn: '2026-12-20' }), 400, /Titel/)
    await refused(await send(s, 'POST', '/api/custom-reminders', { title: 'x', dueOn: '2026-13-01' }), 400, /01\.13\.2026 ist kein Datum/)
    await refused(await send(s, 'POST', '/api/custom-reminders', { title: 'x', dueOn: '2026-12-01', allProperties: true, unitId: unit.id }), 400, /keiner Wohnung/)
    await refused(await send(s, 'PUT', `/api/custom-reminders/${yearly.id}`, { allProperties: false }), 400, /nachträglich/)

    // Monatsletzter bleibt Monatsletzter: 31.01. → 28.02. → 31.03.
    const first = await post<CustomReminder>(s, `/api/custom-reminders/${yearly.id}/done`, {})
    assert.equal(first.dueOn, '2027-02-28')
    assert.equal((await post<CustomReminder>(s, `/api/custom-reminders/${yearly.id}/done`, {})).dueOn, '2027-03-31')
    // Ohne Wiederholung: erledigt am Tag.
    const done = await post<CustomReminder>(s, `/api/custom-reminders/${once.id}/done`, { on: '2026-12-01' })
    assert.equal(done.doneOn, '2026-12-01')
    await refused(await send(s, 'POST', `/api/custom-reminders/${once.id}/done`, { on: '2026-12-24' }), 400, /Zukunft/)
    // Ein neuer Termin öffnet ihn wieder.
    const reopened = await put<CustomReminder>(s, `/api/custom-reminders/${once.id}`, { dueOn: '2027-06-15' })
    assert.equal(reopened.doneOn, null)
    assert.equal(reopened.anchorDay, 15)

    // Ein zweites Objekt sieht den Termin für alle, nicht den des ersten.
    const b = await s.api<Property>('/api/properties', { method: 'POST', body: JSON.stringify({ name: 'Gartenweg 3', kind: 'mfh' }) })
    assert.deepEqual((await reminders(s, `?property=${b.id}`)).map((r) => r.id), [yearly.id])
    // Ändern mit einem anderen Objekt in der Adresse lehnt ab, ein Termin für alle gehört zu jedem.
    assert.equal((await send(s, 'PUT', `/api/custom-reminders/${once.id}?property=${b.id}`, { title: 'y' })).status, 409)
    assert.equal((await send(s, 'PUT', `/api/custom-reminders/${yearly.id}?property=${b.id}`, { title: 'Grundsteuer' })).status, 200)

    // Wohnung löschen nimmt ihren Termin mit und sagt es vorher.
    const [a] = (await s.api<Property[]>('/api/properties')).filter((p) => p.id !== b.id)
    assert.equal((await s.api<UnitDependents>(`/api/units/${unit.id}/dependents?property=${a.id}`)).reminders, 1)
    assert.equal((await send(s, 'DELETE', `/api/units/${unit.id}?property=${a.id}`)).status, 200)
    assert.deepEqual((await reminders(s, `?property=${a.id}`)).map((r) => r.id), [yearly.id])
    assert.equal((await send(s, 'DELETE', `/api/custom-reminders/${yearly.id}?property=${a.id}`)).status, 200)
    assert.equal((await send(s, 'DELETE', `/api/custom-reminders/${yearly.id}`)).status, 404)
  })
})

// Durchsicht M1, M2: Das Fenster schickt immer den ganzen Rumpf samt `dueOn`. Ein unveränderter Tag setzt den Ankertag
// nicht neu und öffnet einen erledigten Termin nicht wieder.
test('Eigene Termine: Bearbeiten mit dem ganzen Rumpf des Fensters behält Ankertag und Erledigt', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const monthly = await post<CustomReminder>(s, '/api/custom-reminders', { title: 'Monatlich', dueOn: '2026-10-31', repeatMonths: 1 })
    const a = await post<CustomReminder>(s, `/api/custom-reminders/${monthly.id}/done`, { on: '2026-11-01' })
    assert.equal(a.dueOn, '2026-11-30')
    const edited = await put<CustomReminder>(s, `/api/custom-reminders/${monthly.id}`, { title: 'Monatlich', dueOn: a.dueOn, repeatMonths: 1, note: 'neu', unitId: null, equipmentId: null })
    assert.equal(edited.anchorDay, 31)
    assert.equal((await post<CustomReminder>(s, `/api/custom-reminders/${monthly.id}/done`, {})).dueOn, '2026-12-31')

    const once = await post<CustomReminder>(s, '/api/custom-reminders', { title: 'Einmal', dueOn: '2026-11-20' })
    await post(s, `/api/custom-reminders/${once.id}/done`, {})
    const noted = await put<CustomReminder>(s, `/api/custom-reminders/${once.id}`, { title: 'Einmal', dueOn: '2026-11-20', repeatMonths: null, note: 'Rechnung abgeheftet', unitId: null, equipmentId: null })
    assert.equal(noted.doneOn, TODAY)
    assert.ok(!(await s.api<UpcomingDeadlines>('/api/upcoming')).items.some((i) => i.id === `custom:${once.id}`), 'erledigt bleibt erledigt')
    // Ein neuer Tag oder eine neue Wiederholung öffnen ihn weiter.
    const repeated = await put<CustomReminder>(s, `/api/custom-reminders/${once.id}`, { title: 'Einmal', dueOn: '2026-11-20', repeatMonths: 12, note: null, unitId: null, equipmentId: null })
    assert.equal(repeated.doneOn, null)
  })
})

// Durchsicht S1: Die Einstellung einer Prüfung nimmt den gesehenen Stand (`ifUnchanged`); ohne Zeile gilt er als leer.
test('Prüfungen: zwei Fenster, eine Einstellung; der zweite Stand wird abgelehnt', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const lift = await post<Equipment>(s, '/api/equipment', { unitId: null, kind: 'elevator', quantity: 1, installedOn: '2020-05-01' })
    const url = `/api/equipment/${lift.id}/duties/elevator.main`
    const first = await put<{ setting: Record<string, unknown> }>(s, url, { lastDoneOn: '2026-05-01', ifUnchanged: {} })
    assert.equal(first.setting.lastDoneOn, '2026-05-01')
    const res = await send(s, 'PUT', url, { lastDoneOn: '2026-04-01', ifUnchanged: {} })
    assert.equal(res.status, 409, await res.clone().text())
    const body = await res.json() as { stale?: boolean, error: string }
    assert.equal(body.stale, true)
    assert.match(body.error, /inzwischen geändert/)
    assert.equal((await duties(s)).find((d) => d.equipmentId === lift.id && d.dutyKey === 'elevator.main')?.setting?.lastDoneOn, '2026-05-01')
    assert.equal((await send(s, 'PUT', url, { lastDoneOn: '2026-04-01', ifUnchanged: first.setting })).status, 200)
  })
})

// Durchsicht S3: Ein eigener Abstand bei der Zwischenprüfung wirkt nicht; die Ablehnung nennt den wahren Grund.
test('Prüfungen: Zwischenprüfung des Aufzugs ohne eigenen Abstand, mit Grund', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const lift = await post<Equipment>(s, '/api/equipment', { unitId: null, kind: 'elevator', quantity: 1, installedOn: '2020-05-01' })
    await refused(await send(s, 'PUT', `/api/equipment/${lift.id}/duties/elevator.interim`, { intervalMonths: 6 }), 400, /Mitte der Frist der Hauptprüfung.*bei der Hauptprüfung ein/)
  })
})

// Durchsicht K4: Fenster und Server einig. Kehren: der Bescheid entscheidet, kein eigener Abstand. Abgasmessung: kürzer geht.
test('Prüfungen: Kehren ohne eigenen Abstand, Abgasmessung kürzer als die Frist in Kalenderjahren', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const heating = await post<Equipment>(s, '/api/equipment', { unitId: null, kind: 'heating', quantity: 1, installedOn: '2010-05-01', answers: { fuel: 'oil', nominalKw4Plus: true } })
    await refused(await send(s, 'PUT', `/api/equipment/${heating.id}/duties/heating.chimney`, { lastDoneOn: '2026-03-01', intervalMonths: 6 }), 400, /Feuerstättenbescheid.*Termin laut Bescheid oder Prüfbuch/)
    assert.equal((await send(s, 'PUT', `/api/equipment/${heating.id}/duties/heating.measurement`, { lastDoneOn: '2026-03-01', intervalMonths: 6 })).status, 200)
    const measurement = (await duties(s)).find((d) => d.equipmentId === heating.id && d.dutyKey === 'heating.measurement')
    assert.equal(measurement?.nextDue, '2026-09-01')
  })
})

// Durchsicht S4: Ein Termin laut Bescheid oder Prüfbuch verlängert keine gesetzliche Frist; ausgenommen, was der
// Feuerstättenbescheid festlegt (Kehren, Feuerstättenschau).
test('Prüfungen: Termin laut Bescheid nach der gesetzlichen Frist abgelehnt, beim Kehren nicht', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const lift = await post<Equipment>(s, '/api/equipment', { unitId: null, kind: 'elevator', quantity: 1, installedOn: '2020-05-01' })
    const url = `/api/equipment/${lift.id}/duties/elevator.main`
    await refused(await send(s, 'PUT', url, { lastDoneOn: '2026-05-01', dueOverride: '2035-01-01' }), 400, /nach der gesetzlichen Frist \(spätestens \d\d\.\d\d\.\d{4}\)/)
    assert.equal((await send(s, 'PUT', url, { lastDoneOn: '2026-05-01', dueOverride: '2027-01-31' })).status, 200)
    const heating = await post<Equipment>(s, '/api/equipment', { unitId: null, kind: 'heating', quantity: 1, installedOn: '2010-05-01', answers: { fuel: 'oil', nominalKw4Plus: true } })
    assert.equal((await send(s, 'PUT', `/api/equipment/${heating.id}/duties/heating.chimney`, { lastDoneOn: '2026-03-01', dueOverride: '2035-01-01' })).status, 200)
  })
})

// Durchsicht K5: Zwei Tabs drücken „Erledigt“ auf denselben Termin; der zweite rückt ihn nicht ein zweites Mal weiter.
test('Eigene Termine: Erledigt mit dem gesehenen Stand, der zweite Tab wird abgelehnt', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const seen = await post<CustomReminder>(s, '/api/custom-reminders', { title: 'Heizöl prüfen', dueOn: '2026-12-31', repeatMonths: 1 })
    const first = await send(s, 'POST', `/api/custom-reminders/${seen.id}/done`, { ifUnchanged: seen })
    assert.equal(first.status, 200)
    assert.equal((await first.json() as CustomReminder).dueOn, '2027-01-31')
    const second = await send(s, 'POST', `/api/custom-reminders/${seen.id}/done`, { ifUnchanged: seen })
    assert.equal(second.status, 409)
    const body = await second.json() as { error: string, stale?: boolean }
    assert.equal(body.stale, true)
    assert.match(body.error, /Der Termin wurde inzwischen geändert/)
    assert.equal((await reminders(s)).find((r) => r.id === seen.id)?.dueOn, '2027-01-31')
  })
})

test('Demnächst fällig: Pflicht und eigener Termin, ohne Information und ohne Erledigtes', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const unit = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 80, participates: true })
    const alarms = await post<Equipment>(s, '/api/equipment', { unitId: unit.id, kind: 'smokeAlarm', quantity: 3, installedOn: '2024-03-01' })
    await put(s, `/api/equipment/${alarms.id}/duties/smokeAlarm.inspection`, { lastDoneOn: '2025-12-20' })
    const reminder = await post<CustomReminder>(s, '/api/custom-reminders', { title: 'Hausordnung aushängen', dueOn: '2027-01-10' })
    const later = await post<CustomReminder>(s, '/api/custom-reminders', { title: 'Zu spät', dueOn: '2027-12-10' })
    const { items } = await s.api<UpcomingDeadlines>('/api/upcoming')
    const duty = items.find((i) => i.kind === 'duty')
    if (!duty || duty.kind !== 'duty') return assert.fail('Pflicht fehlt in „Demnächst fällig“')
    assert.equal(duty.equipmentId, alarms.id)
    assert.equal(duty.unitName, 'EG')
    const custom = items.filter((i) => i.kind === 'custom')
    assert.deepEqual(custom.map((i) => i.id), [`custom:${reminder.id}`])
    assert.ok(later.id)
    await post(s, `/api/custom-reminders/${reminder.id}/done`, {})
    assert.equal((await s.api<UpcomingDeadlines>('/api/upcoming')).items.filter((i) => i.kind === 'custom').length, 0)
  })
})

test('Prüfungen und Termine: Rücksprung und Backup bringen den Stand zurück', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const elevator = await post<Equipment>(s, '/api/equipment', { unitId: null, kind: 'elevator', quantity: 1, installedOn: '2020-05-01' })
    const kept = await post<CustomReminder>(s, '/api/custom-reminders', { title: 'Bleibt', dueOn: '2027-01-10' })
    await put(s, `/api/equipment/${elevator.id}/duties/elevator.main`, { lastDoneOn: '2026-05-01' })
    const zip = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
    await post<CustomReminder>(s, '/api/custom-reminders', { title: 'Weg', dueOn: '2027-01-11' })
    const [entry] = await journalOf(s, '?limit=1')
    assert.match(entry.title, /Termin angelegt/)
    await revert(s, entry.id)
    assert.deepEqual((await reminders(s)).map((r) => r.id), [kept.id])
    await put(s, `/api/equipment/${elevator.id}/duties/elevator.main`, {})
    await restore(s, zip)
    assert.deepEqual((await reminders(s)).map((r) => r.id), [kept.id])
    assert.equal((await duties(s)).find((d) => d.equipmentId === elevator.id && d.dutyKey === 'elevator.main')?.setting?.lastDoneOn, '2026-05-01')
  })
})

// #1224: Termin und Meldung hängen zusammen, ohne einander zu erledigen.
test('Termin zur Meldung: verknüpfen, lösen, erledigen lässt sie offen, nur im selben Objekt', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const [own] = await s.api<Property[]>('/api/properties')
    const other = await post<Property>(s, '/api/properties', { name: 'Gartenweg 3' })
    const at = `?property=${own.id}`
    const unit = await post<Unit>(s, `/api/units${at}`, { name: 'EG', areaM2: 80, participates: true })
    const tenancy = await post<{ id: string }>(s, `/api/tenancies${at}`, { unitId: unit.id, tenantName: 'Erika Mustermann', persons: 1, start: '2024-01-01', end: null, prepayments: [] })
    const request = await post<Damage>(s, `/api/damages${at}`, { kind: 'request', unitId: unit.id, tenancyId: tenancy.id, reportedBy: 'Erika Mustermann', title: 'Abfluss verstopft', noticedOn: '2026-12-01' })
    const foreign = await post<Damage>(s, `/api/damages?property=${other.id}`, { title: 'Zaun', noticedOn: '2026-12-01' })
    const body = { title: 'Abfluss verstopft', dueOn: '2026-12-10', unitId: unit.id }
    const linked = await post<CustomReminder>(s, `/api/custom-reminders${at}`, { ...body, damageId: request.id })
    assert.equal(linked.damageId, request.id)
    assert.equal((await post<CustomReminder>(s, `/api/custom-reminders${at}`, { ...body, title: 'Ohne' })).damageId, null)

    await refused(await send(s, 'POST', `/api/custom-reminders${at}`, { ...body, damageId: foreign.id }), 400, /in diesem Objekt nicht/)
    await refused(await send(s, 'PUT', `/api/custom-reminders/${linked.id}${at}`, { damageId: foreign.id }), 400, /in diesem Objekt nicht/)
    await refused(await send(s, 'POST', '/api/custom-reminders', { title: 'Alle', dueOn: '2026-12-10', allProperties: true, damageId: request.id }), 400, /alle Objekte/)
    assert.ok((await send(s, 'PUT', `/api/custom-reminders/${linked.id}?property=${other.id}`, { damageId: null })).status >= 400, 'falsches Objekt in der Adresse')

    // Ein Rumpf ohne Verweis lässt ihn stehen, `null` löst ihn
    assert.equal((await put<CustomReminder>(s, `/api/custom-reminders/${linked.id}${at}`, { note: 'Klingeln' })).damageId, request.id)
    assert.equal((await put<CustomReminder>(s, `/api/custom-reminders/${linked.id}${at}`, { damageId: null })).damageId, null)
    await put(s, `/api/custom-reminders/${linked.id}${at}`, { damageId: request.id })
    // Der Verlauf nennt die Meldung mit ihrem Titel statt mit der Kennung (`UNCONSTRAINED_PARENTS`)
    const [change] = await journalOf(s, '?limit=1')
    const detail = await s.api<{ changes: { table: string, refs: Record<string, string> }[] }>(`/api/journal/${change.id}`)
    assert.match(detail.changes.find((c) => c.table === 'custom_reminders')?.refs[`damage_id=${request.id}`] ?? '', /Abfluss verstopft/)

    // Einmal in „Demnächst fällig“, und der Kalender nennt den Mieter der Meldung nicht
    const { items } = await s.api<UpcomingDeadlines>(`/api/upcoming${at}`)
    assert.equal(items.filter((i) => i.kind === 'custom' && i.reminderId === linked.id).length, 1)
    const ics = await (await fetch(`${s.base}/api/calendar.ics${at}`)).text()
    assert.equal(ics.split(/SUMMARY:[^\r\n]*: Abfluss verstopft/).length - 1, 1, ics)
    assert.doesNotMatch(ics, /Mustermann/)

    const done = await post<CustomReminder>(s, `/api/custom-reminders/${linked.id}/done${at}`, {})
    assert.deepEqual([done.doneOn, done.damageId], [TODAY, request.id])
    assert.equal((await s.api<Damage[]>(`/api/damages${at}`)).find((d) => d.id === request.id)?.status, 'open')
  })
})

test('Termin zur Meldung: Löschen der Meldung oder ihrer Wohnung löst den Verweis, Rückgängig und Backup bringen ihn zurück', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const unit = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 80, participates: true })
    const request = await post<Damage>(s, '/api/damages', { kind: 'request', unitId: unit.id, title: 'Abfluss', noticedOn: '2026-12-01' })
    // Der Termin steht am Haus: Er überlebt die Wohnung, die ihre Meldung mitnimmt.
    const linked = await post<CustomReminder>(s, '/api/custom-reminders', { title: 'Installateur', dueOn: '2026-12-10', damageId: request.id })
    const refOf = async () => (await reminders(s)).find((r) => r.id === linked.id)?.damageId
    const zip = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())

    assert.ok((await send(s, 'DELETE', `/api/damages/${request.id}`)).ok)
    assert.equal(await refOf(), null)
    const [entry] = await journalOf(s, '?limit=1')
    await revert(s, entry.id)
    assert.equal(await refOf(), request.id)

    assert.ok((await send(s, 'DELETE', `/api/units/${unit.id}`)).ok)
    assert.equal(await refOf(), null)
    await restore(s, zip)
    assert.equal(await refOf(), request.id)
    assert.equal((await s.api<Damage[]>('/api/damages')).length, 1)
  })
})

// #1238: Der Termin an einem Gerät zieht mit ihm um, wie Arbeiten und Meldungen.
test('Gerät in eine andere Wohnung: sein Termin zieht mit, überlebt die alte Wohnung, Rückgängig stellt beides her', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const eg = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 80, participates: true })
    const og = await post<Unit>(s, '/api/units', { name: 'OG', areaM2: 80, participates: true })
    const boiler = await post<Equipment>(s, '/api/equipment', { kind: 'heating', label: 'Therme', unitId: eg.id, quantity: 1 })
    const request = await post<Damage>(s, '/api/damages', { kind: 'request', title: 'Kalt', equipmentId: boiler.id, noticedOn: '2026-12-01' })
    const own = await post<CustomReminder>(s, '/api/custom-reminders', { title: 'Monteur', dueOn: '2026-12-10', equipmentId: boiler.id, damageId: request.id })
    const other = await post<CustomReminder>(s, '/api/custom-reminders', { title: 'Fenster', dueOn: '2026-12-10', unitId: eg.id })
    const unitOf = async (id: string) => (await reminders(s)).find((r) => r.id === id)?.unitId

    await put(s, `/api/equipment/${boiler.id}`, { unitId: og.id })
    assert.equal(await unitOf(own.id), og.id)
    assert.equal(await unitOf(other.id), eg.id, 'ein Termin ohne dieses Gerät bleibt')

    const [entry] = await journalOf(s, '?limit=1')
    const detail = await s.api<{ changes: { table: string, refs: Record<string, string> }[] }>(`/api/journal/${entry.id}`)
    assert.ok(detail.changes.some((c) => c.table === 'custom_reminders'), 'ein Eintrag im Verlauf für Gerät und Termin')
    await revert(s, entry.id)
    assert.equal(await unitOf(own.id), eg.id)
    assert.equal((await s.api<Equipment[]>('/api/equipment')).find((e) => e.id === boiler.id)?.unitId, eg.id)

    await put(s, `/api/equipment/${boiler.id}`, { unitId: null })
    assert.equal(await unitOf(own.id), null, 'das Gerät ans Haus')
    await put(s, `/api/equipment/${boiler.id}`, { unitId: og.id })
    assert.ok((await send(s, 'DELETE', `/api/units/${eg.id}`)).ok)
    assert.deepEqual((await reminders(s)).map((r) => r.id), [own.id])
  })
})
