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
