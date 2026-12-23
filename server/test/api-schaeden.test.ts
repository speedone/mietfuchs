// Integrationstests gegen den echten Server: Schäden (#801, PR 7, Entwurf 8). Schaden erfassen, ändern, löschen mit den
// Regeln aus db/damages.ts (Ort aus Gerät oder Mietverhältnis, Stand bis erledigt, Ursache, Versicherung); Arbeiten und
// Dokumente am Schaden, ohne Fremdschlüssel und in jedem Löschweg geleert; Wohnung löschen und verschieben, Objekt
// löschen, Gerät umhängen; Verlauf und Backup. Dazu die Summe zur 15-%-Grenze an der Steuerübersicht (Entwurf 8.3) und
// der Vergleich: ohne Anschaffungskosten bleibt der Bericht, wie er war.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { CostItem, Damage, Equipment, Property, StoredDocument, TaxReport, Tenancy, Unit, UnitDependents, WorkEntry } from '../../shared/types.ts'
import { sql } from 'drizzle-orm'
import { type Server, errorFrom, inDatabase, restore, withEnv } from '../testing/api.ts'
import { journalOf } from '../testing/revert.ts'

const TODAY = '2026-12-05'
const post = <T>(s: Server, url: string, body: unknown) => s.api<T>(url, { method: 'POST', body: JSON.stringify(body) })
const put = <T>(s: Server, url: string, body: unknown) => s.api<T>(url, { method: 'PUT', body: JSON.stringify(body) })
const send = (s: Server, method: string, url: string, body?: unknown) =>
  fetch(`${s.base}${url}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
const tenancyBody = (unitId: string, tenantName: string) =>
  ({ unitId, tenantName, persons: 1, start: '2024-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [] })

async function refused(res: Response, status: number, pattern: RegExp): Promise<void> {
  assert.equal(res.status, status, await res.clone().text())
  assert.match(await errorFrom(res), pattern)
}

test('Schäden: erfassen mit Voreinstellungen, ändern mit ifUnchanged, erledigt mit Tag, löschen', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const unit = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 80, participates: true })
    const damage = await post<Damage>(s, '/api/damages', { unitId: unit.id, title: '  Balkontür beschädigt ', noticedOn: '2026-11-02', reportedBy: 'Mieterin per Telefon' })
    assert.equal(damage.title, 'Balkontür beschädigt')
    assert.equal(damage.cause, 'unknown', 'Voreinstellung der Ursache')
    assert.equal(damage.status, 'open')
    assert.equal(damage.insurance, null)
    assert.equal(damage.doneOn, null)
    assert.equal(damage.unitId, unit.id)
    const [entry] = await journalOf(s, '?limit=1')
    assert.match(entry?.title ?? '', /Schaden angelegt/)
    assert.match(entry?.title ?? '', /Balkontür/)

    const changed = await put<Damage>(s, `/api/damages/${damage.id}`, { cause: 'wear', insurance: 'none', status: 'commissioned', ifUnchanged: damage })
    assert.equal(changed.cause, 'wear')
    assert.equal(changed.reportedBy, 'Mieterin per Telefon', 'ein Teilrumpf lässt die übrigen Angaben stehen')
    await refused(await send(s, 'PUT', `/api/damages/${damage.id}`, { title: 'anders', ifUnchanged: damage }), 409, /geändert/)

    const done = await put<Damage>(s, `/api/damages/${damage.id}`, { status: 'done', doneOn: '2026-11-20' })
    assert.equal(done.doneOn, '2026-11-20')
    // Ein anderer Stand nimmt den Tag mit.
    const reopened = await put<Damage>(s, `/api/damages/${damage.id}`, { status: 'open' })
    assert.equal(reopened.doneOn, null)

    assert.deepEqual((await s.api<Damage[]>('/api/damages')).map((d) => d.id), [damage.id])
    assert.equal((await send(s, 'DELETE', `/api/damages/${damage.id}`)).status, 200)
    assert.equal((await send(s, 'DELETE', `/api/damages/${damage.id}`)).status, 404)
    assert.equal((await send(s, 'PUT', `/api/damages/${damage.id}`, { title: 'x' })).status, 404)
    assert.deepEqual(await s.api<Damage[]>('/api/damages'), [])
  })
})

test('Schäden: jede Angabe wird geprüft (400 mit Satz)', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const base = { title: 'Riss', noticedOn: '2026-11-02' }
    await refused(await send(s, 'POST', '/api/damages', { ...base, title: '  ' }), 400, /Titel/)
    await refused(await send(s, 'POST', '/api/damages', { ...base, title: 'x'.repeat(121) }), 400, /zu lang/)
    await refused(await send(s, 'POST', '/api/damages', { ...base, noticedOn: '02.11.2026' }), 400, /JJJJ-MM-TT/)
    await refused(await send(s, 'POST', '/api/damages', { ...base, noticedOn: '2026-12-24' }), 400, /Zukunft/)
    await refused(await send(s, 'POST', '/api/damages', { ...base, cause: 'Blitz' }), 400, /Ursache/)
    await refused(await send(s, 'POST', '/api/damages', { ...base, insurance: 'vielleicht' }), 400, /Versicherung/)
    await refused(await send(s, 'POST', '/api/damages', { ...base, status: 'fertig' }), 400, /Stand/)
    await refused(await send(s, 'POST', '/api/damages', { ...base, doneOn: '2026-11-10' }), 400, /nur zum Stand „erledigt“/)
    await refused(await send(s, 'POST', '/api/damages', { ...base, status: 'done', doneOn: '2026-11-01' }), 400, /vor dem Tag/)
    await refused(await send(s, 'POST', '/api/damages', { ...base, description: 'x'.repeat(2001) }), 400, /zu lang/)
    await refused(await send(s, 'POST', '/api/damages', { ...base, unitId: 'gibt-es-nicht' }), 400, /Wohnung/)
    assert.deepEqual(await s.api<Damage[]>('/api/damages'), [], 'nichts geschrieben')
  })
})

test('Schäden: Ort aus Gerät und Mietverhältnis, nichts über Objektgrenzen', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const [first] = await s.api<Property[]>('/api/properties')
    if (!first) return assert.fail('kein Objekt')
    const other = await post<Property>(s, '/api/properties', { name: 'Zweites Haus' })
    const eg = await post<Unit>(s, `/api/units?property=${first.id}`, { name: 'EG', areaM2: 80, participates: true })
    const og = await post<Unit>(s, `/api/units?property=${first.id}`, { name: 'OG', areaM2: 80, participates: true })
    const foreign = await post<Unit>(s, `/api/units?property=${other.id}`, { name: 'Fremd', areaM2: 50, participates: true })
    const tenancy = await post<Tenancy>(s, `/api/tenancies?property=${first.id}`, tenancyBody(eg.id, 'Erika Muster'))
    const boiler = await post<Equipment>(s, `/api/equipment?property=${first.id}`, { unitId: og.id, kind: 'smokeAlarm', quantity: 1 })
    const url = `/api/damages?property=${first.id}`

    // Durchsicht S3: Ein Mietverhältnis als Verursacher verlegt den Schaden nicht in seine Wohnung (Haustür, Treppenhaus).
    const viaTenancy = await post<Damage>(s, url, { tenancyId: tenancy.id, title: 'Haustür beschädigt', noticedOn: '2026-10-01', cause: 'tenant' })
    assert.equal(viaTenancy.unitId, null, 'der Ort bleibt das Haus')
    assert.equal(viaTenancy.tenancyId, tenancy.id)
    const door = await post<Equipment>(s, `/api/equipment?property=${first.id}`, { unitId: null, kind: 'other', label: 'Haustür', quantity: 1 })
    const viaHouseDevice = await post<Damage>(s, url, { equipmentId: door.id, tenancyId: tenancy.id, title: 'Schloss verbogen', noticedOn: '2026-10-01', cause: 'tenant' })
    assert.equal(viaHouseDevice.unitId, null, 'ein Gerät am Haus bleibt am Haus')
    assert.equal(viaHouseDevice.tenancyId, tenancy.id)
    const changed = await put<Damage>(s, `/api/damages/${viaTenancy.id}?property=${first.id}`, { title: 'Haustür beschädigt (2)' })
    assert.equal(changed.unitId, null, 'ein Teilrumpf verlegt ihn nicht')
    assert.equal(changed.tenancyId, tenancy.id)
    // An einer Wohnung bleibt nur ein Mietverhältnis dieser Wohnung.
    await refused(await send(s, 'PUT', `/api/damages/${viaTenancy.id}?property=${first.id}`, { unitId: og.id, tenancyId: tenancy.id }), 400, /anderen Wohnung/)
    const viaDevice = await post<Damage>(s, url, { equipmentId: boiler.id, title: 'Melder defekt', noticedOn: '2026-10-01' })
    assert.equal(viaDevice.unitId, og.id, 'das Gerät bestimmt die Wohnung')
    await refused(await send(s, 'POST', url, { unitId: og.id, tenancyId: tenancy.id, title: 'x', noticedOn: '2026-10-01' }), 400, /anderen Wohnung/)
    await refused(await send(s, 'POST', url, { unitId: eg.id, equipmentId: boiler.id, title: 'x', noticedOn: '2026-10-01' }), 400, /anderen Wohnung/)
    await refused(await send(s, 'POST', url, { unitId: foreign.id, title: 'x', noticedOn: '2026-10-01' }), 400, /in diesem Objekt nicht/)
    // Ein Schaden wechselt nicht das Objekt: `propertyId` im Rumpf zählt beim Ändern nicht.
    const kept = await put<Damage>(s, `/api/damages/${viaDevice.id}?property=${first.id}`, { propertyId: other.id, title: 'Melder defekt (2)' })
    assert.equal(kept.propertyId, first.id)
    // `?property=` eines anderen Objekts: 409 der Vorschaltung.
    await refused(await send(s, 'PUT', `/api/damages/${viaDevice.id}?property=${other.id}`, { title: 'y' }), 409, /Dieser Schaden gehört zu/)

    // Ein Gerät wechselt die Wohnung: der Schaden zieht mit.
    await put(s, `/api/equipment/${boiler.id}?property=${first.id}`, { unitId: eg.id })
    assert.equal((await s.api<Damage[]>(url)).find((d) => d.id === viaDevice.id)?.unitId, eg.id)
  })
})

test('Schäden: Arbeiten und Dokumente am Schaden; Löschen leert die Verweise ohne Fremdschlüssel', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const [first] = await s.api<Property[]>('/api/properties')
    if (!first) return assert.fail('kein Objekt')
    const other = await post<Property>(s, '/api/properties', { name: 'Zweites Haus' })
    const unit = await post<Unit>(s, `/api/units?property=${first.id}`, { name: 'EG', areaM2: 80, participates: true })
    const damage = await post<Damage>(s, `/api/damages?property=${first.id}`, { unitId: unit.id, title: 'Fenster gesprungen', noticedOn: '2026-09-01', cause: 'thirdParty' })
    const foreignDamage = await post<Damage>(s, `/api/damages?property=${other.id}`, { title: 'Dach', noticedOn: '2026-09-01' })

    const work = await post<WorkEntry>(s, `/api/works?property=${first.id}`, { kind: 'repair', unitId: unit.id, doneOn: '2026-09-10', damageId: damage.id })
    assert.equal(work.damageId, damage.id)
    await refused(await send(s, 'POST', `/api/works?property=${first.id}`, { kind: 'repair', doneOn: '2026-09-10', damageId: foreignDamage.id }), 400, /Schaden/)
    // Eine Arbeit am ganzen Haus darf zu einem Schaden der Wohnung gehören.
    const roof = await post<WorkEntry>(s, `/api/works?property=${first.id}`, { kind: 'repair', doneOn: '2026-09-11', damageId: damage.id })
    assert.equal(roof.unitId, null)

    const photo = await post<StoredDocument>(s, `/api/documents?property=${first.id}`, { kind: 'notiz', date: '2026-09-01', text: 'Foto folgt', damageId: damage.id })
    assert.equal(photo.damageId, damage.id)
    assert.equal(photo.unitId, unit.id, 'der Schaden bestimmt die Wohnung')
    assert.match(photo.subjectLabel, /^Schaden Fenster gesprungen, Wohnung EG$/)
    await refused(await send(s, 'POST', `/api/documents?property=${first.id}`, { kind: 'notiz', date: '2026-09-01', text: 'x', damageId: damage.id, workId: work.id }), 400, /Schaden oder an einem anderen Bezug/)
    assert.deepEqual((await s.api<StoredDocument[]>(`/api/documents?property=${first.id}&damage=${damage.id}`)).map((d) => d.id), [photo.id])

    // Titel ändern: der Bezug in Worten zieht mit.
    await put(s, `/api/damages/${damage.id}`, { title: 'Fenster eingeworfen' })
    assert.match((await s.api<StoredDocument[]>(`/api/documents?property=${first.id}`))[0]?.subjectLabel ?? '', /^Schaden Fenster eingeworfen/)

    // Im Verlauf hat der Verweis des Dokuments einen Namen.
    const [docEntry] = await journalOf(s, '?limit=1')
    const detail = await s.api<{ changes: { table: string, refs: Record<string, string> }[] }>(`/api/journal/${docEntry?.id}`)
    assert.equal(detail.changes.find((c) => c.table === 'documents')?.refs[`damage_id=${damage.id}`], 'Fenster eingeworfen')

    assert.equal((await send(s, 'DELETE', `/api/damages/${damage.id}`)).status, 200)
    const works = await s.api<WorkEntry[]>(`/api/works?property=${first.id}`)
    assert.equal(works.length, 2, 'Arbeiten bleiben')
    assert.ok(works.every((w) => w.damageId === null), 'ohne Verweis')
    const docs = await s.api<StoredDocument[]>(`/api/documents?property=${first.id}`)
    assert.equal(docs[0]?.damageId, null, 'das Dokument bleibt ohne Verweis')
    assert.match(docs[0]?.subjectLabel ?? '', /^Schaden Fenster eingeworfen/, 'der Bezug in Worten bleibt')
  })
})

test('Schäden: Wohnung löschen nimmt sie mit, leert Verweise; verschieben gesperrt; Objekt löschen gesperrt; Backup', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const [first] = await s.api<Property[]>('/api/properties')
    if (!first) return assert.fail('kein Objekt')
    const other = await post<Property>(s, '/api/properties', { name: 'Zweites Haus' })
    const eg = await post<Unit>(s, `/api/units?property=${first.id}`, { name: 'EG', areaM2: 80, participates: true })
    const og = await post<Unit>(s, `/api/units?property=${first.id}`, { name: 'OG', areaM2: 80, participates: true })
    const tenancyOg = await post<Tenancy>(s, `/api/tenancies?property=${first.id}`, tenancyBody(og.id, 'Max Muster'))
    const damage = await post<Damage>(s, `/api/damages?property=${first.id}`, { unitId: eg.id, title: 'Wasserfleck', noticedOn: '2026-09-01' })
    const work = await post<WorkEntry>(s, `/api/works?property=${first.id}`, { kind: 'repair', doneOn: '2026-09-10', damageId: damage.id })
    const note = await post<StoredDocument>(s, `/api/documents?property=${first.id}`, { kind: 'notiz', date: '2026-09-01', text: 'Gutachten', damageId: damage.id })

    assert.equal((await s.api<UnitDependents>(`/api/units/${eg.id}/dependents`)).damages, 1)
    await refused(await send(s, 'PUT', `/api/units/${eg.id}?property=${first.id}`, { propertyId: other.id }), 400, /Schäden/)
    // Ein Schaden im Haus nennt das Mietverhältnis der OG als Verursacher: Die OG wechselt ebenso nicht.
    const byTenant = await post<Damage>(s, `/api/damages?property=${first.id}`, { title: 'Treppenhaus verkratzt', noticedOn: '2026-09-01', tenancyId: tenancyOg.id, unitId: og.id })
    await put(s, `/api/damages/${byTenant.id}`, { unitId: eg.id })
    assert.equal((await s.api<Damage[]>(`/api/damages?property=${first.id}`)).find((d) => d.id === byTenant.id)?.tenancyId, null, 'eine andere Wohnung nimmt das Mietverhältnis mit')
    await put(s, `/api/damages/${byTenant.id}`, { tenancyId: tenancyOg.id, unitId: null })
    assert.equal((await s.api<Damage[]>(`/api/damages?property=${first.id}`)).find((d) => d.id === byTenant.id)?.unitId, null, 'am Haus mit dem Mietverhältnis der OG')
    await refused(await send(s, 'PUT', `/api/units/${og.id}?property=${first.id}`, { propertyId: other.id }), 400, /Schäden/)

    const removal = await s.api<{ blocked: string | null }>(`/api/properties/${first.id}/removal`)
    assert.match(removal.blocked ?? '', /2 Schäden/)

    const backup = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
    assert.equal((await restore(s, backup)).status, 200, 'das eigene Backup spielt sich ein')
    assert.equal((await s.api<Damage[]>(`/api/damages?property=${first.id}`)).length, 2)

    assert.equal((await send(s, 'DELETE', `/api/units/${eg.id}`)).status, 200)
    assert.deepEqual((await s.api<Damage[]>(`/api/damages?property=${first.id}`)).map((d) => d.id), [byTenant.id])
    assert.equal((await s.api<WorkEntry[]>(`/api/works?property=${first.id}`)).find((w) => w.id === work.id)?.damageId, null)
    assert.equal((await s.api<StoredDocument[]>(`/api/documents?property=${first.id}`)).find((d) => d.id === note.id)?.damageId, null)
    const dangling = await inDatabase(s, (db) => db.all<[number]>(sql`SELECT count(*) FROM works WHERE damage_id IS NOT NULL AND damage_id NOT IN (SELECT id FROM damages)`))
    assert.equal(dangling[0]?.[0], 0)
  })
})

test('Steuer: ohne Anschaffungskosten bleibt der Bericht gleich; mit ihnen die Summe nach Leistung (Rn. 60, 61, 63, 67)', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const [first] = await s.api<Property[]>('/api/properties')
    if (!first) return assert.fail('kein Objekt')
    const unit = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 80, participates: true })
    await put(s, `/api/properties/${first.id}`, { ownershipTransferOn: '2024-07-01' })
    const cost = (description: string, amountCents: number, extra: Record<string, unknown> = {}) =>
      post<CostItem>(s, '/api/costItems', { year: 2025, category: 'Nicht umlagefähig', description, amountCents, key: 'area', ...extra })
    const repair = await cost('Fenster neu', 300000, { paidOn: '2025-03-01' })
    const refund = await cost('Erstattung Versicherung', -100000, { paidOn: '2025-04-01' })
    const service = await cost('Wartung Heizung', 50000, { paidOn: '2025-05-01' })
    const late = await cost('Dach', 900000, { serviceFrom: '2027-08-01', serviceTo: '2027-08-31', paidOn: '2025-06-01' })
    await post(s, '/api/costItems', { year: 2025, category: 'Hausstrom', description: 'Strom', amountCents: 70000, key: 'area' })

    const without = await s.api<TaxReport>('/api/taxreport/2025')
    assert.equal(without.acquisitionSum, undefined)

    const damage = await post<Damage>(s, '/api/damages', { unitId: unit.id, title: 'Fenster eingeworfen', noticedOn: '2025-02-01', cause: 'thirdParty', insurance: 'paid' })
    await post(s, '/api/works', { kind: 'repair', unitId: unit.id, doneOn: '2025-02-20', damageId: damage.id, costItemIds: [repair.id, refund.id] })
    await post(s, '/api/works', { kind: 'maintenance', doneOn: '2025-05-01', costItemIds: [service.id] })
    // Vergleich: Schäden und Arbeiten ändern nichts an den Zahlen der Steuer.
    assert.deepEqual(await s.api<TaxReport>('/api/taxreport/2025'), without, 'ohne Anschaffungskosten unverändert, auch mit Schäden')

    await put(s, `/api/properties/${first.id}`, { buildingAcquisitionCostCents: 1_500_000 })
    const withSum = await s.api<TaxReport>('/api/taxreport/2025')
    const { acquisitionSum, ...rest } = withSum
    assert.deepEqual(rest, without, 'nur das neue Feld kommt dazu')
    assert.ok(acquisitionSum)
    assert.equal(acquisitionSum.until, '2027-07-01')
    assert.equal(acquisitionSum.limitCents, 225000)
    // Fenster 3.000 € minus Erstattung 1.000 €; Wartung nicht (Rn. 60), Dach nach dem Fristende nicht (Rn. 63).
    assert.equal(acquisitionSum.totalCents, 200000)
    assert.equal(acquisitionSum.exemptCents, 200000, 'Schaden durch Dritte, nur bei Nachweis ausgenommen')
    assert.equal(acquisitionSum.level, 'warn', '200.000 ≥ 80 % von 225.000')
    assert.equal(acquisitionSum.warnPercent, 80)
    void late

    await put(s, `/api/properties/${first.id}`, { acquisitionWarnPercent: 95 })
    assert.equal((await s.api<TaxReport>('/api/taxreport/2025')).acquisitionSum?.level, 'below')
    await put(s, `/api/properties/${first.id}`, { buildingAcquisitionCostCents: 1_000_000 })
    assert.equal((await s.api<TaxReport>('/api/taxreport/2025')).acquisitionSum?.level, 'over')
    // Außerhalb der Jahre des Hinweises kein Feld.
    assert.equal((await s.api<TaxReport>('/api/taxreport/2023')).acquisitionSum, undefined)

    await refused(await send(s, 'PUT', `/api/properties/${first.id}`, { buildingAcquisitionCostCents: -5 }), 400, /Anschaffungskosten/)
    await refused(await send(s, 'PUT', `/api/properties/${first.id}`, { acquisitionWarnPercent: 150 }), 400, /Warnen ab/)
    await put(s, `/api/properties/${first.id}`, { buildingAcquisitionCostCents: null })
    assert.deepEqual(await s.api<TaxReport>('/api/taxreport/2025'), without, 'geleert wieder wie vorher')
  })
})

test('Steuer: Übergang vor 2004 mit Anschaffungskosten bricht den Bericht nicht (Durchsicht M1)', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const [first] = await s.api<Property[]>('/api/properties')
    if (!first) return assert.fail('kein Objekt')
    await put(s, `/api/properties/${first.id}`, { ownershipTransferOn: '1999-05-01', buildingAcquisitionCostCents: 1_500_000 })
    const res = await send(s, 'GET', '/api/taxreport/2025')
    assert.equal(res.status, 200, await res.clone().text())
    assert.equal(((await res.json()) as TaxReport).acquisitionSum, undefined, '2025 liegt weit nach der Frist')
    const early = await send(s, 'GET', '/api/taxreport/2000')
    assert.equal(early.status, 200, await early.clone().text())
  })
})

test('Dokumente eines Mietverhältnisses: auch die an seinem Schaden und an dessen Arbeit, keine fremden (#1168)', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const unit = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 80, participates: true })
    const mine = await post<Tenancy>(s, '/api/tenancies', tenancyBody(unit.id, 'Muster'))
    const damage = await post<Damage>(s, '/api/damages', { tenancyId: mine.id, title: 'Balkontür', noticedOn: '2026-11-02' })
    const foreign = await post<Damage>(s, '/api/damages', { unitId: unit.id, title: 'Dach', noticedOn: '2026-11-02' })
    const work = await post<WorkEntry>(s, '/api/works', { damageId: damage.id, unitId: unit.id, kind: 'repair', doneOn: '2026-11-10', description: 'Balkontür gerichtet' })
    const note = (body: Record<string, unknown>) => post<StoredDocument>(s, '/api/documents', { kind: 'notiz', date: '2026-11-03', text: 'Foto', ...body })
    const own = [await note({ tenancyId: mine.id }), await note({ damageId: damage.id }), await note({ workId: work.id })]
    await note({ damageId: foreign.id })
    const got = await s.api<StoredDocument[]>(`/api/documents?tenancy=${mine.id}`)
    assert.deepEqual(got.map((d) => d.id).sort(), own.map((d) => d.id).sort())
  })
})

test('Dokumente eines Mietverhältnisses bei zwei Objekten: nichts aus dem anderen, auch nicht über Schaden und Arbeit (#1168)', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const [first] = await s.api<Property[]>('/api/properties')
    if (!first) return assert.fail('kein Objekt')
    const second = await post<Property>(s, '/api/properties', { name: 'Zweites Haus' })
    const fill = async (p: string, name: string) => {
      const at = `?property=${p}`
      const unit = await post<Unit>(s, `/api/units${at}`, { name, areaM2: 80, participates: true })
      const tenancy = await post<Tenancy>(s, `/api/tenancies${at}`, tenancyBody(unit.id, name))
      const damage = await post<Damage>(s, `/api/damages${at}`, { tenancyId: tenancy.id, title: 'Fenster', noticedOn: '2026-11-02' })
      const work = await post<WorkEntry>(s, `/api/works${at}`, { damageId: damage.id, unitId: unit.id, kind: 'repair', doneOn: '2026-11-10', description: 'gerichtet' })
      const docs: string[] = []
      for (const ref of [{ tenancyId: tenancy.id }, { damageId: damage.id }, { workId: work.id }]) {
        docs.push((await post<StoredDocument>(s, `/api/documents${at}`, { kind: 'notiz', date: '2026-11-03', text: 'Foto', ...ref })).id)
      }
      return { tenancy: tenancy.id, docs: docs.sort() }
    }
    const a = await fill(first.id, 'Hier'), b = await fill(second.id, 'Dort')
    const ids = async (tenancy: string, p: string) => (await s.api<StoredDocument[]>(`/api/documents?tenancy=${tenancy}&property=${p}`)).map((d) => d.id).sort()
    assert.deepEqual(await ids(a.tenancy, first.id), a.docs)
    assert.deepEqual(await ids(b.tenancy, second.id), b.docs)
    assert.deepEqual(await ids(b.tenancy, first.id), [], 'ein fremdes Mietverhältnis im falschen Objekt')
  })
})
