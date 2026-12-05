// Kalender (#801, PR 8, Entwurf 2026-12-04-wartung-design.md, 9.3 und 9.4): die Datei zum Herunterladen über die Route
// und die Abo-Adresse mit Geheimnis, die von der Anmeldung ausgenommen ist. Die Erzeugung der Datei im Einzelnen
// (Faltung, Maskierung, UID) prüft kalender.test.ts an der reinen Funktion.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Property, Tenancy, Unit } from '../../shared/types.ts'
import { rawRequest, signIn, startServerIn, withEnv, type Server } from '../testing/api.ts'

const post = <T>(s: Server, url: string, body: unknown) => s.api<T>(url, { method: 'POST', body: JSON.stringify(body) })
const unfold = (text: string): string => text.replace(/\r\n /g, '')
const summaries = (text: string): string[] => unfold(text).split('\r\n').filter((l) => l.startsWith('SUMMARY:'))

// Zwei Objekte, je eine Abrechnungsfrist (gleicher Zeitraum), ein Mieter mit Namen, eine Staffelstufe mit Beträgen und ein
// eigener Termin für alle Objekte mit Notiz.
async function twoProperties(s: Server): Promise<{ own: Property; other: Property }> {
  const [first] = await s.api<Property[]>('/api/properties')
  const own = first ?? assert.fail('Objekt fehlt')
  await s.api(`/api/properties/${own.id}`, { method: 'PUT', body: JSON.stringify({ name: 'Lindenstraße 5' }) })
  const other = await post<Property>(s, '/api/properties', { name: 'Gartenweg 3' })
  for (const p of [own, other]) {
    const unit = await post<Unit>(s, `/api/units?property=${p.id}`, { propertyId: p.id, name: 'EG', areaM2: 80, participates: true })
    await post<Tenancy>(s, `/api/tenancies?property=${p.id}`, {
      unitId: unit.id, tenantName: 'Erika Mustermann', persons: 1, start: '2024-01-01', end: null, rentKind: 'staggered',
      prepayments: [{ from: '2024-01', monthlyCents: 15000 }], prepaymentOverrides: {},
      baseRents: [{ from: '2024-01', monthlyCents: 80000, reason: 'agreement' }, { from: '2027-01', monthlyCents: 84000, reason: 'staggered' }],
    })
    await post(s, `/api/costItems?property=${p.id}`, { propertyId: p.id, period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 60000, key: 'area' })
  }
  await post(s, '/api/custom-reminders', { allProperties: true, title: 'Versicherung prüfen', dueOn: '2027-06-30', repeatMonths: 12, note: 'Makler Krause anrufen' })
  return { own: { ...own, name: 'Lindenstraße 5' }, other }
}

test('Kalenderdatei: alle Objekte oder eines, ganztägig, ohne Namen und Beträge; mit names=1 der Mieter in DESCRIPTION', async () => {
  await withEnv({ NKA_TEST_TODAY: '2026-11-20' }, async (s) => {
    const { own, other } = await twoProperties(s)
    const res = await fetch(`${s.base}/api/calendar.ics`)
    assert.equal(res.status, 200)
    assert.match(res.headers.get('content-type') ?? '', /^text\/calendar; charset=utf-8/)
    assert.match(res.headers.get('content-disposition') ?? '', /attachment; filename="mietfuchs-termine\.ics"/)
    const all = await res.text()
    assert.ok(all.startsWith('BEGIN:VCALENDAR\r\n'))
    const titles = summaries(all)
    // Je Objekt die Abrechnungsfrist und die Staffelstufe (im Fenster von 730 Tagen), der Termin für alle einmal
    assert.ok(titles.includes('SUMMARY:Lindenstraße 5: Abrechnung 2025 versenden (Frist)'), titles.join('\n'))
    assert.ok(titles.includes('SUMMARY:Gartenweg 3: Abrechnung 2025 versenden (Frist)'))
    assert.ok(titles.includes('SUMMARY:Gartenweg 3: Neue Stufe der Staffelmiete\\, EG'))
    assert.equal(titles.filter((t) => t.includes('Versicherung prüfen')).length, 1)
    for (const word of ['Erika', 'Mustermann', 'Krause', '840', '800', '€']) assert.equal(unfold(all).includes(word), false, word)

    const named = await (await fetch(`${s.base}/api/calendar.ics?names=1`)).text()
    assert.ok(unfold(named).includes('Mieter: Erika Mustermann'))
    assert.ok(unfold(named).includes('Makler Krause anrufen'))
    assert.equal(summaries(named).some((t) => t.includes('Erika')), false, 'der Name steht nie im Titel')

    const one = await (await fetch(`${s.base}/api/calendar.ics?property=${other.id}`)).text()
    assert.equal(summaries(one).some((t) => t.includes(own.name)), false)
    assert.ok(summaries(one).some((t) => t.includes('Gartenweg 3')))
    assert.ok(summaries(one).some((t) => t.includes('Versicherung prüfen')), 'ein Termin für alle Objekte gilt auch hier')
    assert.equal((await fetch(`${s.base}/api/calendar.ics?property=gibt-es-nicht`)).status, 404)
  })
})

// ---------- Abo-Adresse (Entwurf 9.4) ----------

type Feed = { enabled: boolean; path?: string }
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-'))
const FEED_PATH = /^\/api\/calendar\/[0-9a-f]{64}\.ics$/
const secretOf = (feedPath: string): string => feedPath.slice('/api/calendar/'.length, -'.ics'.length)

test('Abo: ohne Anmeldung erreichbar im Netz mit Passwort, falsches und altes Geheimnis 404, andere Routen gesperrt', async () => {
  const s = await startServerIn(tmp(), { NKA_HOST: '0.0.0.0', NKA_TEST_TODAY: '2026-11-20' })
  try {
    const signed = await signIn(s)
    const asJson = { 'content-type': 'application/json' }
    // Angemeldet ein Termin, damit die Datei etwas enthält
    const reminder = await signed.fetch('/api/custom-reminders', { method: 'POST', headers: asJson, body: JSON.stringify({ allProperties: true, title: 'Dachrinne reinigen', dueOn: '2027-03-31', note: 'Herr Krause' }) })
    assert.equal(reminder.status, 201)

    // Ab Werk aus; verwalten nur mit Sitzung
    assert.deepEqual(await (await signed.fetch('/api/calendar-feed')).json(), { enabled: false })
    assert.equal((await fetch(`${s.base}/api/calendar-feed`)).status, 401)
    assert.equal((await fetch(`${s.base}/api/calendar-feed`, { method: 'POST' })).status, 401)

    const created = await signed.fetch('/api/calendar-feed', { method: 'POST' })
    assert.equal(created.status, 200)
    const first = (await created.json() as Feed).path ?? assert.fail('keine Adresse')
    assert.match(first, FEED_PATH)
    assert.deepEqual(await (await signed.fetch('/api/calendar-feed')).json(), { enabled: true }, 'die Adresse steht danach nirgends mehr')

    // Ohne Anmeldung: die Datei, immer ohne Namen und Notiz, auch mit names=1
    const open = await fetch(`${s.base}${first}?names=1`)
    assert.equal(open.status, 200)
    assert.match(open.headers.get('content-type') ?? '', /^text\/calendar/)
    assert.equal(open.headers.get('cache-control'), 'no-store')
    const text = unfold(await open.text())
    assert.ok(text.includes('SUMMARY:Alle Objekte: Dachrinne reinigen'), text)
    assert.equal(text.includes('Krause'), false)
    assert.equal((await fetch(`${s.base}${first}`, { method: 'HEAD' })).status, 200)

    // Falsches Geheimnis: 404, nie 401, und der Pfad steht nicht in der Antwort
    const refused = await fetch(`${s.base}/api/calendar/${'0'.repeat(64)}.ics`)
    assert.equal(refused.status, 404)
    assert.equal((await refused.text()).includes('0'.repeat(64)), false)

    // Andere Routen und andere Schreibweisen bleiben gesperrt
    const secret = secretOf(first)
    const locked: [string, string][] = [
      ['GET', '/api/units'], ['GET', '/api/calendar.ics'], ['GET', '/api/backup'], ['GET', '/api/calendar'],
      ['POST', first], ['PUT', first], ['DELETE', first],
      ['GET', first.toUpperCase()], ['GET', first.replace('/api/', '/API/')], ['GET', `${first}/`], ['GET', first.replace('/calendar/', '/calendar//')],
      ['GET', `/api/calendar/${secret.toUpperCase()}.ics`], ['GET', `/api/calendar/${secret}.ics/../../units`], ['GET', `/api/calendar/${secret}.ics%2F..%2F..%2Funits`],
      ['GET', `/api/calendar/${secret}%2eics`], ['GET', `/api/calendar/${secret.slice(0, 63)}.ics`], ['GET', `/api/calendar/${secret}0.ics`],
      ['GET', `/api/calendar/${secret}.ics/units`], ['GET', `/uploads/${secret}.ics`],
    ]
    for (const [method, urlPath] of locked) {
      const r = await rawRequest(s.base, { method, urlPath })
      assert.equal(r.status, 401, `${method} ${urlPath}`)
    }

    // Erneuern: die alte Adresse gilt nicht mehr, die neue schon
    const second = (await (await signed.fetch('/api/calendar-feed', { method: 'POST' })).json() as Feed).path ?? assert.fail('keine neue Adresse')
    assert.notEqual(second, first)
    assert.equal((await fetch(`${s.base}${first}`)).status, 404)
    assert.equal((await fetch(`${s.base}${second}`)).status, 200)

    // Gespeichert ist nur der Hash, in secrets.json, nicht in der Datenbank
    const stored = fs.readFileSync(path.join(s.dataDir, 'secrets.json'), 'utf8')
    assert.equal(stored.includes(secretOf(second)), false)
    assert.match(stored, /"calendarFeed"/)

    // Ausschalten: auch die neue Adresse ist ungültig
    assert.equal((await signed.fetch('/api/calendar-feed', { method: 'DELETE' })).status, 200)
    assert.equal((await fetch(`${s.base}${second}`)).status, 404)
    assert.deepEqual(await (await signed.fetch('/api/calendar-feed')).json(), { enabled: false })

    // Kein Geheimnis im Protokoll
    for (const out of [s.output(), s.errorOutput()]) {
      assert.equal(out.includes(secret), false)
      assert.equal(out.includes(secretOf(second)), false)
    }
  } finally {
    s.stop()
  }
})

test('Abo: Backup und Wiederherstellen ändern das Geheimnis nicht', async () => {
  await withEnv({}, async (s) => {
    const address = (await post<Feed>(s, '/api/calendar-feed', {})).path ?? assert.fail('keine Adresse')
    const backup = await fetch(`${s.base}/api/backup`)
    assert.equal(backup.status, 200)
    const zip = Buffer.from(await backup.arrayBuffer())
    assert.equal(zip.includes(Buffer.from('calendarFeed')), false, 'das Geheimnis steht nicht im Backup')
    const form = new FormData()
    form.append('file', new Blob([zip], { type: 'application/zip' }), 'backup.zip')
    const restored = await fetch(`${s.base}/api/restore`, { method: 'POST', body: form })
    assert.equal(restored.status, 200, await restored.clone().text())
    assert.equal((await fetch(`${s.base}${address}`)).status, 200)
    assert.deepEqual(await s.api('/api/calendar-feed'), { enabled: true })
  })
})
