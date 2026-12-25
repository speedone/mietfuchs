// Integrationstests gegen den echten Server: die Ausstattung (#801, PR 3, Entwurf 4, 10.2, 12). Anlegen mit den
// Prüfungen des Repositorys (Art, Ort, Anzahl, „Eingebaut seit“, Antworten, Mieter, Heizanlage), Ändern mit
// `ifUnchanged`, Erneuern, Rauchwarnmelder für alle Wohnungen, Wohnung löschen und verschieben, Objekt löschen,
// Rücksprung und Backup.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Equipment, Property, Tenancy, Unit, UnitDependents } from '../../shared/types.ts'
import { type Server, errorFrom, restore, startServer } from '../testing/api.ts'
import { journalOf, revert } from '../testing/revert.ts'

const post = <T>(s: Server, url: string, body: unknown) => s.api<T>(url, { method: 'POST', body: JSON.stringify(body) })
const send = (s: Server, method: string, url: string, body?: unknown) =>
  fetch(`${s.base}${url}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
const list = (s: Server, query = '') => s.api<Equipment[]>(`/api/equipment${query}`)

async function stock(s: Server): Promise<{ unit: Unit, tenancy: Tenancy }> {
  const unit = await post<Unit>(s, '/api/units', { name: '1. OG', areaM2: 80, participates: true })
  const tenancy = await post<Tenancy>(s, '/api/tenancies', {
    unitId: unit.id, tenantName: 'Erika Mustermann', persons: 1, start: '2021-03-01', end: null,
    prepayments: [{ from: '2021-03', monthlyCents: 15000 }], prepaymentOverrides: {}, baseRents: [{ from: '2021-03', monthlyCents: 80000 }],
  })
  return { unit, tenancy }
}

async function refused(res: Response, status: number, pattern: RegExp): Promise<void> {
  assert.equal(res.status, status, await res.clone().text())
  assert.match(await errorFrom(res), pattern)
}

test('Ausstattung: anlegen, lesen, Voreinstellungen und Prüfungen beim Anlegen', async () => {
  const s = await startServer()
  try {
    const { unit } = await stock(s)
    const bath = await post<Equipment>(s, '/api/equipment', { unitId: unit.id, kind: 'bathroom', label: '', quantity: 1, installedOn: '2019' })
    assert.equal(bath.label, 'Bad/Sanitär', 'ohne Bezeichnung die der Art')
    assert.equal(bath.installedOn, '2019')
    assert.equal(bath.unitId, unit.id)
    assert.ok(bath.propertyId)
    const house = await post<Equipment>(s, '/api/equipment', { unitId: null, kind: 'elevator', label: 'Aufzug Treppenhaus', quantity: 1, answers: { mainIntervalMonths: 24 } })
    assert.deepEqual(house.answers, { mainIntervalMonths: 24 })
    assert.deepEqual((await list(s)).map((e) => e.id).sort(), [bath.id, house.id].sort())

    await refused(await send(s, 'POST', '/api/equipment', { unitId: null, kind: 'spaceship', quantity: 1 }), 400, /Art/)
    await refused(await send(s, 'POST', '/api/equipment', { unitId: unit.id, kind: 'bathroom', quantity: 0 }), 400, /Anzahl/)
    await refused(await send(s, 'POST', '/api/equipment', { unitId: unit.id, kind: 'bathroom', quantity: 1.5 }), 400, /Anzahl/)
    await refused(await send(s, 'POST', '/api/equipment', { unitId: unit.id, kind: 'bathroom', quantity: 1, installedOn: '2019-13' }), 400, /^Einbau: Der 13\.2019 ist kein Monat/)
    await refused(await send(s, 'POST', '/api/equipment', { unitId: unit.id, kind: 'elevator', quantity: 1 }), 400, /zum Haus/)
    await refused(await send(s, 'POST', '/api/equipment', { unitId: null, kind: 'bathroom', quantity: 1 }), 400, /Wohnung/)
    await refused(await send(s, 'POST', '/api/equipment', { unitId: null, kind: 'elevator', quantity: 1, answers: { fuel: 'gas' } }), 400, /stellt Mietfuchs/)
    await refused(await send(s, 'POST', '/api/equipment', { unitId: null, kind: 'elevator', quantity: 1, answers: { mainIntervalMonths: 'zwei' } }), 400, /passt nicht/)
    await refused(await send(s, 'POST', '/api/equipment', { unitId: 'gibt-es-nicht', kind: 'bathroom', quantity: 1 }), 400, /Wohnung/)
    // „Weiß ich nicht“ fällt weg
    const heat = await post<Equipment>(s, '/api/equipment', { unitId: null, kind: 'heating', quantity: 1, answers: { fuel: 'gas', condensing: null } })
    assert.deepEqual(heat.answers, { fuel: 'gas' })
  } finally {
    s.stop()
  }
})

test('Ausstattung: Mieter und Erstattung nur bei „vom Mieter eingebaut“, Mietverhältnis der Wohnung', async () => {
  const s = await startServer()
  try {
    const { unit, tenancy } = await stock(s)
    const other = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 50, participates: true })
    await refused(await send(s, 'POST', '/api/equipment', { unitId: unit.id, kind: 'kitchen', quantity: 1, ownership: 'owned', tenantTenancyId: tenancy.id }), 400, /Mieter/)
    await refused(await send(s, 'POST', '/api/equipment', { unitId: other.id, kind: 'kitchen', quantity: 1, ownership: 'tenant', tenantTenancyId: tenancy.id }), 400, /Mietverhältnis/)
    const kitchen = await post<Equipment>(s, '/api/equipment', { unitId: unit.id, kind: 'kitchen', label: 'Einbauküche', quantity: 1, ownership: 'tenant', tenantTenancyId: tenancy.id, tenantReimbursed: false })
    assert.equal(kitchen.tenantTenancyId, tenancy.id)
    assert.equal(kitchen.tenantReimbursed, false)
    // Wechsel des Eigentums leert die Angaben zum Mieter
    const owned = await s.api<Equipment>(`/api/equipment/${kitchen.id}`, { method: 'PUT', body: JSON.stringify({ ownership: 'owned' }) })
    assert.equal(owned.tenantTenancyId, null)
    assert.equal(owned.tenantReimbursed, null)
    // Das Mietverhältnis löschen leert den Verweis
    const again = await s.api<Equipment>(`/api/equipment/${kitchen.id}`, { method: 'PUT', body: JSON.stringify({ ownership: 'tenant', tenantTenancyId: tenancy.id }) })
    assert.equal(again.tenantTenancyId, tenancy.id)
    assert.equal((await send(s, 'DELETE', `/api/tenancies/${tenancy.id}`)).status, 200)
    const [after] = await list(s)
    assert.equal(after.tenantTenancyId, null)
    assert.equal(after.ownership, 'tenant')
  } finally {
    s.stop()
  }
})

test('Ausstattung: Heizanlage nur an Heizung, Therme und Wärmepumpe desselben Objekts', async () => {
  const s = await startServer()
  try {
    const { plant } = await post<{ plant: { id: string } }>(s, '/api/heating-plants', { energy: 'gas', method: 'manual' })
    await refused(await send(s, 'POST', '/api/equipment', { unitId: null, kind: 'roof', quantity: 1, heatingPlantId: plant.id }), 400, /Heizanlage/)
    const heating = await post<Equipment>(s, '/api/equipment', { unitId: null, kind: 'heating', quantity: 1, heatingPlantId: plant.id })
    assert.equal(heating.heatingPlantId, plant.id)
    await refused(await send(s, 'POST', '/api/equipment', { unitId: null, kind: 'heating', quantity: 1, heatingPlantId: 'gibt-es-nicht' }), 400, /Heizanlage/)
  } finally {
    s.stop()
  }
})

test('Ausstattung: Ändern nach Anwesenheit des Schlüssels, zweites Fenster, Löschen', async () => {
  const s = await startServer()
  try {
    const { unit } = await stock(s)
    const item = await post<Equipment>(s, '/api/equipment', { unitId: unit.id, kind: 'kitchen', label: 'Einbauküche', quantity: 4, manufacturer: 'Muster', note: 'Kunststoff' })
    const changed = await s.api<Equipment>(`/api/equipment/${item.id}`, { method: 'PUT', body: JSON.stringify({ quantity: 5, ifUnchanged: item }) })
    assert.equal(changed.quantity, 5)
    assert.equal(changed.manufacturer, 'Muster', 'nicht genannte Schlüssel bleiben')
    const cleared = await s.api<Equipment>(`/api/equipment/${item.id}`, { method: 'PUT', body: JSON.stringify({ manufacturer: null }) })
    assert.equal(cleared.manufacturer, null)
    const stale = await send(s, 'PUT', `/api/equipment/${item.id}`, { quantity: 9, ifUnchanged: item })
    assert.equal(stale.status, 409)
    await refused(await send(s, 'PUT', `/api/equipment/${item.id}`, { unitId: null }), 400, /Wohnung/)
    assert.equal((await send(s, 'DELETE', `/api/equipment/${item.id}`)).status, 200)
    assert.equal((await send(s, 'DELETE', `/api/equipment/${item.id}`)).status, 404)
    assert.equal((await send(s, 'PUT', `/api/equipment/${item.id}`, { quantity: 1 })).status, 404)
  } finally {
    s.stop()
  }
})

test('Ausstattung: Erneuern beendet die alte Zeile am Vortag und verweist von der neuen auf sie', async () => {
  const s = await startServer()
  try {
    const { unit } = await stock(s)
    const old = await post<Equipment>(s, '/api/equipment', { unitId: unit.id, kind: 'smokeAlarm', quantity: 3, installedOn: '2015', manufacturer: 'Alt', ownership: 'rented', answers: { inspectionMode: 'C' } })
    await refused(await send(s, 'POST', `/api/equipment/${old.id}/renew`, { installedOn: '2025' }), 400, /Tag/)
    const res = await post<{ old: Equipment, renewed: Equipment }>(s, `/api/equipment/${old.id}/renew`, { installedOn: '2025-03-01', quantity: 4, manufacturer: 'Neu' })
    assert.equal(res.old.removedOn, '2025-02-28')
    assert.equal(res.renewed.replacesId, old.id)
    assert.equal(res.renewed.installedOn, '2025-03-01')
    assert.equal(res.renewed.quantity, 4)
    assert.equal(res.renewed.manufacturer, 'Neu')
    assert.equal(res.renewed.ownership, 'rented', 'Eigentum und Antworten gehen mit')
    assert.deepEqual(res.renewed.answers, { inspectionMode: 'C' })
    assert.equal(res.renewed.unitId, unit.id)
    await refused(await send(s, 'POST', `/api/equipment/${old.id}/renew`, { installedOn: '2026-01-01' }), 409, /ausgebaut|erneuert/)
    await refused(await send(s, 'POST', `/api/equipment/${res.renewed.id}/renew`, { installedOn: '2024-01-01' }), 400, /nach/)
    // Durchsicht K7: Das Fenster schickt das Eigentum des neuen Geräts; Angaben zum Mieter fallen dann weg.
    const tenantBuilt = await post<Equipment>(s, '/api/equipment', { unitId: unit.id, kind: 'kitchen', quantity: 1, installedOn: '2018', ownership: 'tenant', tenantReimbursed: false })
    const owned = await post<{ old: Equipment, renewed: Equipment }>(s, `/api/equipment/${tenantBuilt.id}/renew`, { installedOn: '2025-06-01', ownership: 'owned' })
    assert.equal(owned.renewed.ownership, 'owned')
    assert.equal(owned.renewed.tenantReimbursed, null)
    const [entry] = await journalOf(s, '?limit=1')
    assert.match(entry.title, /erneuert/)
  } finally {
    s.stop()
  }
})

// Durchsicht S1 (Entwurf 4.1): In einer `replacesId`-Kette überlappen alte und neue Zeile nie, sonst zählen Geräte doppelt.
test('Ausstattung: Ändern lehnt eine Überlappung in der Kette des Erneuerns ab', async () => {
  const s = await startServer()
  try {
    const { unit } = await stock(s)
    const old = await post<Equipment>(s, '/api/equipment', { unitId: unit.id, kind: 'smokeAlarm', quantity: 3, installedOn: '2015' })
    const { renewed } = await post<{ old: Equipment, renewed: Equipment }>(s, `/api/equipment/${old.id}/renew`, { installedOn: '2025-03-01' })
    await refused(await send(s, 'PUT', `/api/equipment/${old.id}`, { removedOn: null }), 400, /überschneid/)
    await refused(await send(s, 'PUT', `/api/equipment/${old.id}`, { removedOn: '2025' }), 400, /überschneid/)
    await refused(await send(s, 'PUT', `/api/equipment/${renewed.id}`, { installedOn: '2025-02-01' }), 400, /überschneid/)
    await refused(await send(s, 'PUT', `/api/equipment/${renewed.id}`, { installedOn: null }), 400, /überschneid/)
    // Ohne Überlappung bleibt beides frei: früher ausgebaut, später eingebaut.
    assert.equal((await s.api<Equipment>(`/api/equipment/${old.id}`, { method: 'PUT', body: JSON.stringify({ removedOn: '2025-01' }) })).removedOn, '2025-01')
    assert.equal((await s.api<Equipment>(`/api/equipment/${renewed.id}`, { method: 'PUT', body: JSON.stringify({ installedOn: '2025-04' }) })).installedOn, '2025-04')
  } finally {
    s.stop()
  }
})

test('Ausstattung: Rauchwarnmelder für alle Wohnungen in einem Schritt', async () => {
  const s = await startServer()
  try {
    const { unit } = await stock(s)
    const eg = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 50, participates: true })
    const dg = await post<Unit>(s, '/api/units', { name: 'DG', areaM2: 40, participates: true })
    const created = await post<Equipment[]>(s, '/api/equipment/smoke-alarms', {
      installedOn: '2020', ownership: 'rented',
      units: [{ unitId: unit.id, quantity: 3 }, { unitId: eg.id, quantity: 2 }, { unitId: dg.id, quantity: null }],
    })
    assert.equal(created.length, 2, 'leere Anzahl heißt keine')
    assert.deepEqual(created.map((e) => [e.unitId, e.quantity, e.kind, e.ownership, e.installedOn]).sort(), [
      [unit.id, 3, 'smokeAlarm', 'rented', '2020'], [eg.id, 2, 'smokeAlarm', 'rented', '2020'],
    ].sort())
    const [entry] = await journalOf(s, '?limit=1')
    assert.match(entry.title, /Rauchwarnmelder/)
    await refused(await send(s, 'POST', '/api/equipment/smoke-alarms', { units: [{ unitId: unit.id, quantity: 0 }] }), 400, /Anzahl/)
    await refused(await send(s, 'POST', '/api/equipment/smoke-alarms', { units: [] }), 400, /Wohnung/)
  } finally {
    s.stop()
  }
})

test('Ausstattung: Wohnung löschen nimmt sie mit, verschieben lehnt ab, Objekt mit Ausstattung bleibt', async () => {
  const s = await startServer()
  try {
    const { unit } = await stock(s)
    await post<Equipment>(s, '/api/equipment', { unitId: unit.id, kind: 'bathroom', quantity: 1 })
    await post<Equipment>(s, '/api/equipment', { unitId: null, kind: 'roof', quantity: 1 })
    const deps = await s.api<UnitDependents>(`/api/units/${unit.id}/dependents`)
    assert.equal(deps.equipment, 1)
    const b = await s.api<Property>('/api/properties', { method: 'POST', body: JSON.stringify({ name: 'Gartenweg 3', kind: 'mfh' }) })
    await refused(await send(s, 'PUT', `/api/units/${unit.id}`, { propertyId: b.id }), 400, /Ausstattung/)
    const [a] = (await s.api<Property[]>('/api/properties')).filter((p) => p.id !== b.id)
    assert.equal((await send(s, 'DELETE', `/api/units/${unit.id}?property=${a.id}`)).status, 200)
    assert.deepEqual((await list(s, `?property=${a.id}`)).map((e) => e.kind), ['roof'])
    await refused(await send(s, 'DELETE', `/api/properties/${a.id}`), 409, /Ausstattung/)
    // Ändern mit einem anderen Objekt in der Adresse
    const [roof] = await list(s, `?property=${a.id}`)
    assert.equal((await send(s, 'PUT', `/api/equipment/${roof.id}?property=${b.id}`, { quantity: 2 })).status, 409)
  } finally {
    s.stop()
  }
})

// Durchsicht K2: Hat der Mieter der Wohnung etwas am Haus eingebaut, sagt die Ablehnung genau das.
test('Ausstattung: Verschieben nennt Ausstattung am Haus, die ein Mieter der Wohnung eingebaut hat', async () => {
  const s = await startServer()
  try {
    const { unit, tenancy } = await stock(s)
    await post<Equipment>(s, '/api/equipment', { unitId: null, kind: 'windows', label: 'Markise', quantity: 1, ownership: 'tenant', tenantTenancyId: tenancy.id })
    const b = await s.api<Property>('/api/properties', { method: 'POST', body: JSON.stringify({ name: 'Gartenweg 3', kind: 'mfh' }) })
    await refused(await send(s, 'PUT', `/api/units/${unit.id}`, { propertyId: b.id }), 400, /Ausstattung am Haus, die ein Mieter der Wohnung eingebaut hat/)
  } finally {
    s.stop()
  }
})

test('Ausstattung: Rücksprung und Backup bringen den Stand zurück', async () => {
  const s = await startServer()
  try {
    const { unit } = await stock(s)
    const kept = await post<Equipment>(s, '/api/equipment', { unitId: unit.id, kind: 'bathroom', quantity: 1, answers: {} })
    const zip = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
    const item = await post<Equipment>(s, '/api/equipment', { unitId: null, kind: 'drinkingWater', quantity: 1, answers: { showers: true } })
    const [entry] = await journalOf(s, '?limit=1')
    assert.match(entry.title, /^Gerät angelegt/)
    await revert(s, entry.id)
    assert.deepEqual((await list(s)).map((e) => e.id), [kept.id])
    await restore(s, zip)
    assert.deepEqual((await list(s)).map((e) => e.id), [kept.id])
    assert.ok(item.id)
  } finally {
    s.stop()
  }
})

// Praxisrunde A: Nach dem Anlegen stand jede Prüfung als „überfällig seit dem Einbau“ da. Beim Anlegen fragt das Fenster
// je Pflicht nach der letzten Prüfung (`lastDone`, Pflicht je Datum); eingetragen wird nur, was genannt ist (Durchsicht M1:
// ein Wartungsdatum setzte Abgasmessung und Kehren mit, eine Zwischenprüfung die Hauptprüfung des Aufzugs).
test('Ausstattung: letzte Prüfung beim Anlegen gilt nur für die genannte Pflicht; unbekannt bleibt leer', async () => {
  const s = await startServer()
  try {
    const { unit } = await stock(s)
    const eg = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 50, participates: true })
    const created = await post<Equipment[]>(s, '/api/equipment/smoke-alarms', {
      installedOn: '2017', lastDone: { 'smokeAlarm.inspection': '2026-03-01' }, units: [{ unitId: unit.id, quantity: 3 }, { unitId: eg.id, quantity: 2 }],
    })
    type Item = { equipmentId: string | null, dutyKey: string, rank: string, lastDoneOn: string | null, lastDoneMissing: boolean }
    const duties = await s.api<{ items: Item[] }>('/api/duties')
    for (const e of created) {
      const own = duties.items.filter((d) => d.equipmentId === e.id)
      const inspection = own.find((d) => d.dutyKey === 'smokeAlarm.inspection')
      assert.equal(inspection?.lastDoneOn, '2026-03-01')
      assert.equal(inspection?.lastDoneMissing, false)
      assert.ok(own.filter((d) => d.dutyKey !== 'smokeAlarm.inspection').every((d) => d.lastDoneOn === null), 'nur die genannte Pflicht')
    }
    const gas = await post<Equipment>(s, '/api/equipment', { unitId: unit.id, kind: 'gasHeater', quantity: 1, installedOn: '2012', answers: { fuel: 'gas' }, lastDone: { 'heating.maintenance': '2026-10-01' } })
    const lift = await post<Equipment>(s, '/api/equipment', { unitId: null, kind: 'elevator', quantity: 1, installedOn: '2010', lastDone: { 'elevator.interim': '2026-06-01' } })
    const heating = await post<Equipment>(s, '/api/equipment', { unitId: null, kind: 'heating', quantity: 1, installedOn: '2012', lastDone: {} })
    const after = await s.api<{ items: Item[] }>('/api/duties')
    const of = (e: Equipment, key: string) => after.items.find((d) => d.equipmentId === e.id && d.dutyKey === key)?.lastDoneOn
    assert.equal(of(gas, 'heating.maintenance'), '2026-10-01')
    assert.equal(of(gas, 'heating.measurement'), null, 'Wartung ist keine Abgasmessung')
    assert.equal(of(gas, 'heating.chimney'), null, 'Wartung ist kein Kehren')
    assert.equal(of(lift, 'elevator.interim'), '2026-06-01')
    assert.equal(of(lift, 'elevator.main'), null, 'Zwischenprüfung ist keine Hauptprüfung')
    assert.ok(after.items.filter((d) => d.equipmentId === heating.id).every((d) => d.lastDoneOn === null))
    await refused(await send(s, 'POST', '/api/equipment', { unitId: null, kind: 'heating', quantity: 1, lastDone: { 'heating.maintenance': '2099-01-01' } }), 400, /Zukunft/)
    await refused(await send(s, 'POST', '/api/equipment', { unitId: null, kind: 'heating', quantity: 1, lastDone: { 'elevator.main': '2026-01-01' } }), 400, /Prüfung/)
    assert.equal((await list(s)).filter((e) => e.kind === 'heating').length, 1, 'abgelehnt heißt nichts angelegt')
  } finally {
    s.stop()
  }
})

// #1052, Durchsicht M1: Ein neuer Energieausweis übernimmt die Werte des alten nicht; sonst nennte das nächste Schreiben
// einer Mieterhöhung veraltete Werte. Ohne Angaben im Rumpf sind sie leer, mit Angaben gelten diese.
test('#1052 Energieausweis erneuern: die Werte des alten gehen nicht mit', async () => {
  const s = await startServer()
  try {
    await stock(s)
    const old = await post<Equipment>(s, '/api/equipment', { unitId: null, kind: 'energyCertificate', label: 'Energieausweis', quantity: 1, installedOn: '2014-05-01', answers: { energyBasis: 'consumption', energyKwh: 180, energyClass: 'F', fuel: 'oil' } })
    const plain = await post<{ renewed: Equipment }>(s, `/api/equipment/${old.id}/renew`, { installedOn: '2024-05-01' })
    assert.deepEqual(plain.renewed.answers, {})
    const next = await post<{ renewed: Equipment }>(s, `/api/equipment/${plain.renewed.id}/renew`, { installedOn: '2025-05-01', answers: { energyBasis: 'demand', energyKwh: 70 } })
    assert.deepEqual(next.renewed.answers, { energyBasis: 'demand', energyKwh: 70 })
  } finally {
    s.stop()
  }
})

// ---------- Ausweis für einzelne Wohnungen (#1074) ----------

const certificate = (over: Record<string, unknown> = {}) => ({ unitId: null, kind: 'energyCertificate', label: 'Energieausweis', quantity: 1, installedOn: '2020-05-01', ...over })

test('#1074 Energieausweis für einzelne Wohnungen: anlegen, prüfen, ändern, Rücksprung', async () => {
  const s = await startServer()
  try {
    const { unit } = await stock(s)
    const rear = await post<Unit>(s, '/api/units', { name: 'Hinterhaus', areaM2: 50, participates: true })
    const plain = await post<Equipment>(s, '/api/equipment', certificate())
    assert.equal('forUnitIds' in plain, false, 'ohne Einschränkung wie bisher')
    const front = await post<Equipment>(s, '/api/equipment', certificate({ forUnitIds: [unit.id, unit.id] }))
    assert.deepEqual(front.forUnitIds, [unit.id])
    assert.deepEqual((await list(s)).find((e) => e.id === front.id)?.forUnitIds, [unit.id])

    await refused(await send(s, 'POST', '/api/equipment', certificate({ forUnitIds: [] })), 400, /mindestens eine Wohnung/)
    await refused(await send(s, 'POST', '/api/equipment', certificate({ forUnitIds: 'alle' })), 400, /unlesbar/)
    await refused(await send(s, 'POST', '/api/equipment', certificate({ forUnitIds: ['weg'] })), 400, /gibt es in diesem Objekt nicht/)
    await refused(await send(s, 'POST', '/api/equipment', { unitId: null, kind: 'elevator', quantity: 1, forUnitIds: [unit.id] }), 400, /nur beim Energieausweis/)
    const other = await post<Property>(s, '/api/properties', { name: 'Anderes Haus', kind: 'mfh' })
    const foreign = await post<Unit>(s, `/api/units?property=${other.id}`, { name: 'Fremd', areaM2: 40, participates: true })
    await refused(await send(s, 'PUT', `/api/equipment/${front.id}`, { forUnitIds: [foreign.id] }), 400, /gibt es in diesem Objekt nicht/)

    // Ein Speichern ohne die Angabe lässt die Liste stehen, der gesehene Stand schützt sie
    const noted = await s.api<Equipment>(`/api/equipment/${front.id}`, { method: 'PUT', body: JSON.stringify({ note: 'Vorn', ifUnchanged: front }) })
    assert.deepEqual(noted.forUnitIds, [unit.id])
    const both = await s.api<Equipment>(`/api/equipment/${front.id}`, { method: 'PUT', body: JSON.stringify({ forUnitIds: [unit.id, rear.id], ifUnchanged: noted }) })
    assert.deepEqual(both.forUnitIds, [unit.id, rear.id])
    assert.equal((await send(s, 'PUT', `/api/equipment/${front.id}`, { forUnitIds: null, ifUnchanged: noted })).status, 409, 'inzwischen geändert')
    const all = await s.api<Equipment>(`/api/equipment/${front.id}`, { method: 'PUT', body: JSON.stringify({ forUnitIds: null, ifUnchanged: both }) })
    assert.equal('forUnitIds' in all, false)
    const [entry] = await journalOf(s, '?limit=1')
    await revert(s, entry?.id ?? assert.fail('kein Eintrag'))
    assert.deepEqual((await list(s, `?property=${unit.propertyId}`)).find((e) => e.id === front.id)?.forUnitIds, [unit.id, rear.id])
  } finally {
    s.stop()
  }
})

test('#1074 Energieausweis erneuern: ersetzt nur seinen Vorgänger, der des Nachbarhauses bleibt gültig', async () => {
  const s = await startServer()
  try {
    const { unit } = await stock(s)
    const rear = await post<Unit>(s, '/api/units', { name: 'Hinterhaus', areaM2: 50, participates: true })
    const front = await post<Equipment>(s, '/api/equipment', certificate({ forUnitIds: [unit.id] }))
    const back = await post<Equipment>(s, '/api/equipment', certificate({ forUnitIds: [rear.id] }))
    const { old, renewed } = await post<{ old: Equipment, renewed: Equipment }>(s, `/api/equipment/${front.id}/renew`, { installedOn: '2026-05-01' })
    assert.deepEqual([old.removedOn, old.forUnitIds], ['2026-04-30', [unit.id]])
    assert.deepEqual([renewed.replacesId, renewed.forUnitIds], [front.id, [unit.id]])
    assert.deepEqual((await list(s)).find((e) => e.id === back.id), back)
    // Ein weiterer, frei angelegter Ausweis beendet ebenfalls keinen anderen
    await post<Equipment>(s, '/api/equipment', certificate({ installedOn: '2026-06-01', forUnitIds: [rear.id] }))
    assert.deepEqual((await list(s)).find((e) => e.id === back.id), back)
  } finally {
    s.stop()
  }
})

test('#1074 Wohnung eines Ausweises: Löschen nimmt sie heraus, Verschieben wird abgelehnt, das Backup behält die Liste', async () => {
  const s = await startServer()
  try {
    const { unit } = await stock(s)
    const rear = await post<Unit>(s, '/api/units', { name: 'Hinterhaus', areaM2: 50, participates: true })
    const cert = await post<Equipment>(s, '/api/equipment', certificate({ forUnitIds: [rear.id] }))
    const other = await post<Property>(s, '/api/properties', { name: 'Anderes Haus', kind: 'mfh' })
    const own = unit.propertyId
    await refused(await send(s, 'PUT', `/api/units/${rear.id}`, { propertyId: other.id }), 400,
      /Energieausweis „Energieausweis“ \(ausgestellt 01\.05\.2020\).*Öffnen Sie dazu unter „Ausstattung & Wartung“ den Ausweis und ändern Sie „Gilt für“: Er nennt nur diese Wohnung, wählen Sie eine andere oder löschen Sie den Ausweis\./)
    // Ein zweiter Ausweis, ersetzt und für beide Wohnungen: Der Weg nennt auch „Ausgebaute zeigen“
    const old = await post<Equipment>(s, '/api/equipment', certificate({ propertyId: own, label: 'Alter Ausweis', installedOn: '2012', removedOn: '2020-04-30', forUnitIds: [unit.id, rear.id] }))
    await refused(await send(s, 'PUT', `/api/units/${rear.id}`, { propertyId: other.id }), 400, /„Alter Ausweis“ \(ausgestellt 2012, ersetzt\).*Wohnung ab.*„Ausgebaute zeigen“/)
    assert.deepEqual((await s.api<UnitDependents>(`/api/units/${rear.id}/dependents`)).certificates,
      [{ name: '„Energieausweis“ (ausgestellt 01.05.2020)', sole: true }, { name: '„Alter Ausweis“ (ausgestellt 2012, ersetzt)', sole: false }])
    assert.deepEqual((await s.api<UnitDependents>(`/api/units/${unit.id}/dependents`)).certificates.map((c) => c.sole), [false])
    assert.equal((await send(s, 'DELETE', `/api/equipment/${old.id}`)).status, 200)
    const zip = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
    assert.equal((await send(s, 'DELETE', `/api/units/${rear.id}`)).status, 200)
    assert.deepEqual((await list(s, `?property=${own}`)).find((e) => e.id === cert.id)?.forUnitIds, [], 'gilt weiter nicht für das ganze Objekt')
    await restore(s, zip)
    assert.deepEqual((await list(s, `?property=${own}`)).find((e) => e.id === cert.id)?.forUnitIds, [rear.id])
  } finally {
    s.stop()
  }
})
