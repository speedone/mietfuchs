// Integrationstests gegen den echten Server: gespeicherte Ansichten der Berichte (#1147). Anlegen, Umbenennen, Einstellung ändern,
// Löschen, doppelte Namen, Prüfung der Eingaben, zwei Fenster zugleich, Rücksprung und Backup, auch eines ohne Ansichten. Was eine
// Ansicht beim Öffnen vom Bestand noch vorfindet, entscheidet die Oberfläche (client/src/reportViewState.test.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Property, ReportViewSettings, SavedReportView } from '../../shared/types.ts'
import { type Server, errorFrom, restore, withEnv } from '../testing/api.ts'
import { journalOf, revert } from '../testing/revert.ts'

const PATH = '/api/report-views'
const SETTINGS: ReportViewSettings = { v: 1, properties: { kind: 'all' }, time: { kind: 'default' }, filters: ['item:rent'], group: 'tenant', choices: { items: true } }
const list = (s: Server) => s.api<SavedReportView[]>(PATH)
const send = (s: Server, method: string, url: string, body?: unknown) =>
  fetch(`${s.base}${url}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
const create = (s: Server, name: string, settings: unknown = SETTINGS) => s.api<SavedReportView>(PATH, { method: 'POST', body: JSON.stringify({ name, report: 'openItems', settings }) })
async function refused(res: Response, status: number, pattern: RegExp): Promise<void> {
  assert.equal(res.status, status, await res.clone().text())
  assert.match(await errorFrom(res), pattern)
}

test('Ansicht: anlegen, umbenennen, Einstellung ändern, löschen; die Liste steht nach Namen', async () => {
  await withEnv({}, async (s) => {
    assert.deepEqual(await list(s), [])
    const b = await create(s, '  Posten für   die Beraterin ')
    assert.deepEqual(b, { id: b.id, name: 'Posten für die Beraterin', report: 'openItems', settings: SETTINGS })
    const a = await create(s, 'Älteste Posten')
    assert.deepEqual((await list(s)).map((v) => v.name), ['Älteste Posten', 'Posten für die Beraterin'])

    // Umbenennen lässt die Einstellung stehen, Speichern der Einstellung den Namen
    const renamed = await s.api<SavedReportView>(`${PATH}/${a.id}`, { method: 'PUT', body: JSON.stringify({ name: 'Alte Posten' }) })
    assert.deepEqual(renamed, { ...a, name: 'Alte Posten' })
    const fixed: ReportViewSettings = { v: 1, properties: { kind: 'current' }, time: { kind: 'year', year: 2024 }, filters: [] }
    assert.deepEqual(await s.api<SavedReportView>(`${PATH}/${a.id}`, { method: 'PUT', body: JSON.stringify({ settings: fixed }) }), { ...a, name: 'Alte Posten', settings: fixed })

    await s.api(`${PATH}/${a.id}`, { method: 'DELETE' })
    assert.deepEqual((await list(s)).map((v) => v.id), [b.id])
    await refused(await send(s, 'DELETE', `${PATH}/${a.id}`), 404, /Diese Ansicht gibt es nicht \(mehr\)/)
    await refused(await send(s, 'PUT', `${PATH}/${a.id}`, { name: 'X' }), 404, /Diese Ansicht gibt es nicht/)
  })
})

test('Ansicht: ohne Namen, zu lang, doppelt oder mit unlesbarer Einstellung schreibt nichts, auch nicht in den Verlauf', async () => {
  await withEnv({}, async (s) => {
    const first = await create(s, 'Offene Posten')
    const other = await create(s, 'Anderes')
    const before = (await journalOf(s)).length
    const body = { name: 'Neu', report: 'openItems', settings: SETTINGS }
    await refused(await send(s, 'POST', PATH, { ...body, name: '  ' }), 400, /geben Sie der Ansicht einen Namen/)
    await refused(await send(s, 'POST', PATH, { ...body, name: 'x'.repeat(81) }), 400, /höchstens 80 Zeichen/)
    // Groß und Klein und Leerzeichen machen keinen neuen Namen
    await refused(await send(s, 'POST', PATH, { ...body, name: ' offene  posten' }), 409, /„Offene Posten“ gibt es schon/)
    await refused(await send(s, 'PUT', `${PATH}/${other.id}`, { name: 'OFFENE POSTEN' }), 409, /„Offene Posten“ gibt es schon/)
    for (const name of ['a\u0000b', '\u200b', 'Offene\u200b Posten', '\u202eabc', 'a\u00adb', '\u3164']) await refused(await send(s, 'POST', PATH, { ...body, name }), 400, /unsichtbare Zeichen/)
    await refused(await send(s, 'POST', PATH, { ...body, report: '' }), 400, /Bericht/)
    await refused(await send(s, 'POST', PATH, { ...body, report: '<b>' }), 400, /Bericht/)
    for (const settings of [
      undefined, null, 'x', [], { ...SETTINGS, v: 2 }, { ...SETTINGS, properties: { kind: 'some', items: [] } }, { ...SETTINGS, properties: { kind: 'other' } },
      { ...SETTINGS, time: { kind: 'year', year: '2024' } }, { ...SETTINGS, time: { kind: 'years', from: 2025, to: 2024 } }, { ...SETTINGS, filters: [1] },
      { ...SETTINGS, filters: ['x'.repeat(301)] }, { ...SETTINGS, choices: { items: 'ja' } }, { ...SETTINGS, choices: { day: 1.5 } }, { ...SETTINGS, properties: { kind: 'all', known: [1] } }, { ...SETTINGS, area: { from: 1, to: '' } }, { ...SETTINGS, group: 5 },
    ]) await refused(await send(s, 'POST', PATH, { ...body, settings }), 400, /Einstellung/)
    await refused(await send(s, 'POST', PATH, { ...body, settings: { ...SETTINGS, properties: { kind: 'some', items: [{ id: 'gibtsnicht', name: 'Weg' }] } } }), 400, /„Weg“ gibt es nicht \(mehr\)/)
    assert.deepEqual((await list(s)).map((v) => v.id).sort(), [first.id, other.id].sort())
    assert.equal((await journalOf(s)).length, before)
    // Den eigenen Namen behalten oder anders schreiben ist kein Doppel
    assert.equal((await s.api<SavedReportView>(`${PATH}/${first.id}`, { method: 'PUT', body: JSON.stringify({ name: 'Offene posten' }) })).name, 'Offene posten')
  })
})

test('Ansicht: Zahlen im Namen zählen als Zahlen, Emoji bleiben; der Zähltag und die Objekte von „Alle“ kommen zurück', async () => {
  await withEnv({}, async (s) => {
    const settings: ReportViewSettings = { ...SETTINGS, properties: { kind: 'all', known: ['a'] }, choices: { day: 15, self: false } }
    for (const name of ['Büro 10', 'Büro 2', 'Älteste 👨‍👩‍👧']) assert.deepEqual((await create(s, name, settings)).settings, settings)
    assert.deepEqual((await list(s)).map((v) => v.name), ['Älteste 👨‍👩‍👧', 'Büro 2', 'Büro 10'])
  })
})

test('Ansicht: zwei Fenster zugleich; das zweite bekommt den Stand von jetzt statt ihn zu überschreiben', async () => {
  await withEnv({}, async (s) => {
    const seen = await create(s, 'Offene Posten')
    const now = await s.api<SavedReportView>(`${PATH}/${seen.id}`, { method: 'PUT', body: JSON.stringify({ name: 'Neuer Name', ifUnchanged: seen }) })
    const res = await send(s, 'PUT', `${PATH}/${seen.id}`, { settings: { ...SETTINGS, filters: [] }, ifUnchanged: seen })
    assert.equal(res.status, 409)
    const answer = await res.json() as { stale: boolean, current: SavedReportView, error: string }
    assert.equal(answer.stale, true)
    assert.deepEqual(answer.current, now)
    assert.match(answer.error, /^Die Ansicht wurde inzwischen geändert/)
    assert.deepEqual(await list(s), [now])
  })
})

test('Ansicht: ein gelöschtes Objekt lässt sie stehen, und umbenennen geht weiter', async () => {
  await withEnv({}, async (s) => {
    const p = await s.api<Property>('/api/properties', { method: 'POST', body: JSON.stringify({ name: 'Verkauft' }) })
    const v = await create(s, 'Nur eins', { ...SETTINGS, properties: { kind: 'some', items: [{ id: p.id, name: 'Verkauft' }] } })
    await s.api(`/api/properties/${p.id}`, { method: 'DELETE' })
    assert.deepEqual(await list(s), [v])
    assert.equal((await s.api<SavedReportView>(`${PATH}/${v.id}`, { method: 'PUT', body: JSON.stringify({ name: 'Umbenannt' }) })).name, 'Umbenannt')
  })
})

test('Ansicht: Verlauf nennt sie, Rücksprung holt eine gelöschte zurück', async () => {
  await withEnv({}, async (s) => {
    const v = await create(s, 'Offene Posten')
    await s.api(`${PATH}/${v.id}`, { method: 'DELETE' })
    const [top, before] = await journalOf(s)
    assert.equal(top?.description, 'Ansicht gelöscht')
    assert.match(before?.title ?? '', /Offene Posten/)
    assert.ok(top)
    await revert(s, top.id)
    assert.deepEqual(await list(s), [v])
  })
})

test('Ansicht: steht im Backup; ein Backup ohne Ansichten bringt keine mit', async () => {
  await withEnv({}, async (s) => {
    const backup = async () => Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
    const without = await backup()
    const v = await create(s, 'Offene Posten')
    const withView = await backup()
    await s.api(`${PATH}/${v.id}`, { method: 'DELETE' })
    assert.equal((await restore(s, withView)).status, 200)
    assert.deepEqual(await list(s), [v])
    assert.equal((await restore(s, without)).status, 200)
    assert.deepEqual(await list(s), [])
  })
})
