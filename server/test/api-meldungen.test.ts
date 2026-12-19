// Integrationstests gegen den echten Server: Meldungen (#893, Entwurf docs/superpowers/specs/2026-12-19-meldungen-design.md).
// Eine Meldung ist eine Zeile in `damages` mit `kind = 'request'` (E1): ohne Ursache und Versicherung (E2), erledigt über
// eine Arbeit mit `damageDone` (E4) oder direkt (E5), im Cockpit als Sammelzeile (E9), nie in der Kalenderdatei. Ohne
// Angabe bleibt jeder Eintrag ein Schaden wie bisher.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Damage, StoredDocument, UpcomingDeadlines, Unit, WorkEntry } from '../../shared/types.ts'
import { type Server, errorFrom, withEnv } from '../testing/api.ts'
import { journalOf } from '../testing/revert.ts'

const TODAY = '2026-12-05'
const post = <T>(s: Server, url: string, body: unknown) => s.api<T>(url, { method: 'POST', body: JSON.stringify(body) })
const put = <T>(s: Server, url: string, body: unknown) => s.api<T>(url, { method: 'PUT', body: JSON.stringify(body) })
const send = (s: Server, method: string, url: string, body?: unknown) =>
  fetch(`${s.base}${url}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
async function refused(res: Response, status: number, pattern: RegExp): Promise<void> {
  assert.equal(res.status, status, await res.clone().text())
  assert.match(await errorFrom(res), pattern)
}
const damageOf = async (s: Server, id: string): Promise<Damage> =>
  (await s.api<Damage[]>('/api/damages')).find((d) => d.id === id) ?? assert.fail('Eintrag fehlt')

test('Meldungen: ohne Angabe ein Schaden wie bisher, mit kind eine Meldung; Verlauf nennt sie', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const unit = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 80, participates: true })
    const damage = await post<Damage>(s, '/api/damages', { unitId: unit.id, title: 'Riss', noticedOn: '2026-11-02' })
    assert.equal(damage.kind, null, 'Voreinstellung: Schaden')
    const request = await post<Damage>(s, '/api/damages', { kind: 'request', unitId: unit.id, title: 'Nachschlüssel', noticedOn: '2026-11-03', reportedBy: 'Frau Kunz' })
    assert.equal(request.kind, 'request')
    assert.equal(request.cause, 'unknown')
    assert.equal(request.status, 'open')
    const [created] = await journalOf(s, '?limit=1')
    assert.match(created?.title ?? '', /^Meldung angelegt: Nachschlüssel/)
    await put<Damage>(s, `/api/damages/${request.id}`, { status: 'commissioned', ifUnchanged: request })
    const [changed] = await journalOf(s, '?limit=1')
    assert.match(changed?.title ?? '', /^Meldung geändert/)
    // Ein Teilrumpf ohne `kind` lässt die Art stehen.
    assert.equal((await put<Damage>(s, `/api/damages/${request.id}`, { title: 'Zwei Nachschlüssel' })).kind, 'request')
    assert.equal((await send(s, 'DELETE', `/api/damages/${request.id}`)).status, 200)
    const [removed] = await journalOf(s, '?limit=1')
    assert.match(removed?.title ?? '', /^Meldung gelöscht/)
  })
})

test('Meldungen: keine Ursache, keine Versicherung; Wechsel zum Schaden und zurück', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const base = { kind: 'request', title: 'Abfluss verstopft', noticedOn: '2026-11-02' }
    await refused(await send(s, 'POST', '/api/damages', { ...base, cause: 'tenant' }), 400, /Meldung.*Ursache|Ursache.*Meldung/)
    await refused(await send(s, 'POST', '/api/damages', { ...base, insurance: 'claimed' }), 400, /Meldung.*Versicherung|Versicherung.*Meldung/)
    await refused(await send(s, 'POST', '/api/damages', { ...base, kind: 'anliegen' }), 400, /Art/)
    // Die Voreinstellungen des Formulars sind erlaubt.
    const request = await post<Damage>(s, '/api/damages', { ...base, cause: 'unknown', insurance: null })
    const asDamage = await put<Damage>(s, `/api/damages/${request.id}`, { kind: null, cause: 'tenant' })
    assert.equal(asDamage.kind, null)
    assert.equal(asDamage.cause, 'tenant')
    await refused(await send(s, 'PUT', `/api/damages/${request.id}`, { kind: 'request' }), 400, /Ursache/)
    const back = await put<Damage>(s, `/api/damages/${request.id}`, { kind: 'request', cause: 'unknown' })
    assert.equal(back.kind, 'request')
  })
})

test('Meldungen: erledigt über die Arbeit (damageDone) mit dem Tag der Arbeit, in einem Eintrag des Verlaufs', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const unit = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 80, participates: true })
    const request = await post<Damage>(s, '/api/damages', { kind: 'request', unitId: unit.id, title: 'Tür quietscht', noticedOn: '2026-11-02' })
    const work = await post<WorkEntry>(s, '/api/works', { kind: 'repair', unitId: unit.id, doneOn: '2026-11-10', damageId: request.id, damageDone: true })
    const [entry] = await journalOf(s, '?limit=1')
    const detail = await s.api<{ changes: { table: string }[] }>(`/api/journal/${entry?.id}`)
    assert.deepEqual([...new Set(detail.changes.map((c) => c.table))].sort(), ['damages', 'works'], 'ein Vorgang, ein Eintrag')
    const done = await damageOf(s, request.id)
    assert.equal(done.status, 'done')
    assert.equal(done.doneOn, '2026-11-10')
    // Schon erledigt: Ein späteres Speichern der Arbeit mit damageDone lässt den Tag stehen.
    await put<WorkEntry>(s, `/api/works/${work.id}`, { doneOn: '2026-11-12', damageDone: true })
    assert.equal((await damageOf(s, request.id)).doneOn, '2026-11-10')

    // Tag der Arbeit vor der Meldung: abgelehnt, nichts geschrieben.
    const second = await post<Damage>(s, '/api/damages', { kind: 'request', unitId: unit.id, title: 'Fenster undicht', noticedOn: '2026-11-20' })
    const works = (await s.api<WorkEntry[]>('/api/works')).length
    await refused(await send(s, 'POST', '/api/works', { kind: 'repair', doneOn: '2026-11-15', damageId: second.id, damageDone: true }), 400, /vor dem Tag/)
    assert.equal((await s.api<WorkEntry[]>('/api/works')).length, works)
    // Ohne damageDone bleibt sie offen; ohne damageId wird damageDone übergangen.
    await post<WorkEntry>(s, '/api/works', { kind: 'repair', doneOn: '2026-11-21', damageId: second.id })
    assert.equal((await damageOf(s, second.id)).status, 'open')
    await post<WorkEntry>(s, '/api/works', { kind: 'repair', doneOn: '2026-11-21', damageDone: true })
    // Mit PUT über eine neu gesetzte Verknüpfung.
    const other = await post<WorkEntry>(s, '/api/works', { kind: 'repair', doneOn: '2026-11-22' })
    await put<WorkEntry>(s, `/api/works/${other.id}`, { damageId: second.id, damageDone: true })
    assert.equal((await damageOf(s, second.id)).doneOn, '2026-11-22')
    await refused(await send(s, 'POST', '/api/works', { kind: 'repair', doneOn: '2026-11-22', damageDone: 'ja' }), 400, /erledigt/)
  })
})

test('Meldungen: Sammelzeile in „Demnächst fällig“, nie in der Kalenderdatei; Schäden zählen nicht', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const upcoming = async () => (await s.api<UpcomingDeadlines>('/api/upcoming')).items.filter((i) => i.kind === 'requestsOpen')
    assert.deepEqual(await upcoming(), [], 'ohne Meldung kein Eintrag')
    await post<Damage>(s, '/api/damages', { title: 'Wasserfleck', noticedOn: '2026-10-01' })
    assert.deepEqual(await upcoming(), [], 'ein Schaden zählt nicht')
    await post<Damage>(s, '/api/damages', { kind: 'request', title: 'Abfluss', noticedOn: '2026-11-02' })
    await post<Damage>(s, '/api/damages', { kind: 'request', title: 'Klingel', noticedOn: '2026-10-15', status: 'commissioned' })
    await post<Damage>(s, '/api/damages', { kind: 'request', title: 'Licht', noticedOn: '2026-09-01', status: 'done', doneOn: '2026-09-03' })
    assert.deepEqual(await upcoming(), [{ kind: 'requestsOpen', id: 'requestsOpen', date: TODAY, count: 2, oldest: '2026-10-15' }])
    const ics = await (await fetch(`${s.base}/api/calendar.ics`)).text()
    assert.doesNotMatch(ics, /Meldung|Abfluss|Klingel/)
  })
})

test('Meldungen: Stand „abgelehnt oder zurückgezogen“ ohne Tag, nicht offen, keine Arbeit erledigt ihn', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const request = await post<Damage>(s, '/api/damages', { kind: 'request', title: 'Neues Bad', noticedOn: '2026-11-02' })
    await refused(await send(s, 'PUT', `/api/damages/${request.id}`, { status: 'declined', doneOn: '2026-11-03' }), 400, /nur zum Stand „erledigt“/)
    const declined = await put<Damage>(s, `/api/damages/${request.id}`, { status: 'declined' })
    assert.equal(declined.status, 'declined')
    assert.equal(declined.doneOn, null)
    assert.deepEqual((await s.api<UpcomingDeadlines>('/api/upcoming')).items.filter((i) => i.kind === 'requestsOpen'), [])
    await post<WorkEntry>(s, '/api/works', { kind: 'other', doneOn: '2026-11-20', damageId: request.id, damageDone: true })
    assert.equal((await damageOf(s, request.id)).status, 'declined', 'ein abgelehnter Eintrag bleibt abgelehnt')
  })
})

test('Meldungen: Dokumente nennen die Meldung im Bezug und ziehen beim Wechsel der Art mit; PUT mit neuer Verknüpfung erledigt nur den neuen Eintrag', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const unit = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 80, participates: true })
    const request = await post<Damage>(s, '/api/damages', { kind: 'request', unitId: unit.id, title: 'Schimmel im Bad', noticedOn: '2026-11-02' })
    const doc = await post<StoredDocument>(s, '/api/documents', { kind: 'notiz', title: 'Anruf', date: '2026-11-02', text: 'Mieterin rief an', damageId: request.id })
    assert.match(doc.subjectLabel, /^Meldung Schimmel im Bad/)
    await put<Damage>(s, `/api/damages/${request.id}`, { kind: null })
    const [after] = (await s.api<StoredDocument[]>('/api/documents')).filter((d) => d.id === doc.id)
    assert.match(after?.subjectLabel ?? '', /^Schaden Schimmel im Bad/)

    const first = await post<Damage>(s, '/api/damages', { kind: 'request', title: 'Klingel', noticedOn: '2026-11-02' })
    const second = await post<Damage>(s, '/api/damages', { kind: 'request', title: 'Licht', noticedOn: '2026-11-02' })
    const work = await post<WorkEntry>(s, '/api/works', { kind: 'repair', doneOn: '2026-11-05', damageId: first.id })
    await put<WorkEntry>(s, `/api/works/${work.id}`, { damageId: second.id, damageDone: true })
    assert.equal((await damageOf(s, first.id)).status, 'open')
    assert.equal((await damageOf(s, second.id)).status, 'done')
  })
})

// Durchsicht #893, Soll 3: Wer nur Meldungen erfasst, liest beim Löschen des Objekts „Meldung“, nicht „Schaden“.
test('Meldungen: die Sperre beim Löschen des Objekts zählt Meldungen und Schäden getrennt', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const second = await post<{ id: string }>(s, '/api/properties', { name: 'Zweites Haus' })
    await post<Damage>(s, `/api/damages?property=${second.id}`, { kind: 'request', title: 'Klingel', noticedOn: '2026-11-02' })
    const one = await s.api<{ blocked: string | null }>(`/api/properties/${second.id}/removal`)
    assert.match(one.blocked ?? '', /1 Meldung\b/)
    assert.doesNotMatch(one.blocked ?? '', /Schaden/)
    await post<Damage>(s, `/api/damages?property=${second.id}`, { title: 'Riss', noticedOn: '2026-11-02' })
    const both = await s.api<{ blocked: string | null }>(`/api/properties/${second.id}/removal`)
    assert.match(both.blocked ?? '', /1 Schaden\b/)
    assert.match(both.blocked ?? '', /1 Meldung\b/)
  })
})

// Nachgang #893: „abgelehnt oder zurückgezogen“ gibt es nur bei der Meldung. Ein Schaden aus älteren Daten behält ihn,
// solange weder Stand noch Art sich ändern.
test('Meldungen: Stand „abgelehnt“ nicht für einen Schaden, ein gespeicherter bleibt', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    await refused(await send(s, 'POST', '/api/damages', { title: 'Riss', noticedOn: '2026-11-02', status: 'declined' }), 400, /nur bei einer Meldung/)
    const request = await post<Damage>(s, '/api/damages', { kind: 'request', title: 'Nachschlüssel', noticedOn: '2026-11-02', status: 'declined' })
    await refused(await send(s, 'PUT', `/api/damages/${request.id}`, { kind: null }), 400, /nur bei einer Meldung/)
    const damage = await post<Damage>(s, '/api/damages', { title: 'Riss', noticedOn: '2026-11-02' })
    await refused(await send(s, 'PUT', `/api/damages/${damage.id}`, { status: 'declined' }), 400, /nur bei einer Meldung/)
  })
})

// Nachgang #893: Sätze über Objektgrenzen nennen die Meldung.
test('Meldungen: 409 der Vorschaltung und Wechsel des Mietverhältnisses sagen „Meldung“', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const [first] = await s.api<{ id: string }[]>('/api/properties')
    if (!first) return assert.fail('kein Objekt')
    const other = await post<{ id: string }>(s, '/api/properties', { name: 'Zweites Haus' })
    const eg = await post<Unit>(s, `/api/units?property=${first.id}`, { name: 'EG', areaM2: 80, participates: true })
    const foreign = await post<Unit>(s, `/api/units?property=${other.id}`, { name: 'Fremd', areaM2: 50, participates: true })
    const tenancy = await post<{ id: string }>(s, `/api/tenancies?property=${first.id}`, { unitId: eg.id, tenantName: 'Erika Muster', start: '2024-01-01', end: null, persons: 1 })
    const request = await post<Damage>(s, `/api/damages?property=${first.id}`, { kind: 'request', unitId: eg.id, tenancyId: tenancy.id, title: 'Klingel', noticedOn: '2026-11-02' })
    await refused(await send(s, 'PUT', `/api/damages/${request.id}?property=${other.id}`, { title: 'y' }), 409, /^Diese Meldung gehört zu/)
    await refused(await send(s, 'PUT', `/api/tenancies/${tenancy.id}`, { unitId: foreign.id }), 400, /weil eine Meldung des bisherigen Objekts es nennt\. Bitte entfernen Sie es zuerst bei der Meldung\./)
  })
})
