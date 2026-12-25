// Ein Mietverhältnis, dessen Einzug sich nicht lesen lässt (#1374; so etwas kommt über ein Backup oder den Umstieg herein),
// an **jeder** lesenden Route der Oberfläche. Die Liste der Routen liest der Test aus index.ts: Eine neue Route ist damit
// von selbst dabei und muss sich einordnen. Erlaubt ist nur dreierlei: Die Antwort hängt gar nicht am Einzug (sie ist
// dieselbe wie mit lesbarem Einzug), sie lehnt mit dem einen Satz ab (409), oder sie steht unten mit Begründung als
// Ausnahme. Nie erlaubt: still weiterrechnen, als gäbe es den Mieter nicht, ein 500 oder „Invalid time value“.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import type { Tenancy, Unit } from '../../shared/types.ts'
import { besideServer, startServer, withEnv, type Server } from '../testing/api.ts'

const post = <T>(s: Server, route: string, body: unknown) => s.api<T>(route, { method: 'POST', body: JSON.stringify(body) })
// Schreibt an den Routen vorbei in den Bestand, wie ihn ein altes Backup oder der Umstieg mitbringen kann.
const directly = async (s: Server, sql: string): Promise<void> => {
  const c = await besideServer(s.dataDir)
  try {
    c.exec(sql)
  } finally {
    c.close()
  }
}
const ROUTES = [...fs.readFileSync(path.join(import.meta.dirname, '..', 'src', 'index.ts'), 'utf8').matchAll(/^app\.get\('(\/api[^']*)'/gm)].map((m) => String(m[1]))
const SENTENCE = /fehlt der Einzug oder er ist kein Datum/
// Antworten mit 200, die den Satz selbst tragen: Übersichten über mehrere Objekte oder Zeiträume, in denen das eine
// Objekt seinen Grund nennt und die übrigen nicht aufhält.
// `/api/bank/tenancies`: die Auswahl im Kontoauszug, ein Konto empfängt Mieten mehrerer Häuser (Nachzug zu #1374).
const SAYS_IT = new Set(['/api/tax/overview', '/api/tax/overview/years', '/api/cost-per-area', '/api/result-history', '/api/bank/tenancies'])
// Ausnahmen mit Begründung.
const EXCEPT = new Map([
  ['/api/archive', 'zeigt den gespeicherten Bestand selbst'],
  ['/api/backup', 'das Backup trägt den Bestand, wie er ist'],
  ['/api/backup/status', 'Prüfsumme des Bestands'],
  ['/api/calendar.ics', 'Abo-Datei über alle Objekte für ein Kalenderprogramm: Das Objekt trägt nichts bei, die Seite Fristen sagt den Grund'],
])
// Angaben, ohne die eine Route gar nicht rechnet.
const QUERY = new Map([['/api/tax/overview', '?year=2025'], ['/api/costs-by-unit', '?year=2025'], ['/api/small-repairs', '?year=2025'], ['/api/waste-report', '?year=2025']])

test('Unlesbarer Einzug: Jede lesende Route hängt nicht am Einzug, lehnt mit dem Satz ab oder ist eine begründete Ausnahme; die Stammdaten bleiben erreichbar', async () => {
  await withEnv({ NKA_TEST_TODAY: '2026-03-01' }, async (s) => {
    const eg = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 80, participates: true })
    await post(s, '/api/units', { name: 'OG', areaM2: 60, participates: true })
    const t = await post<Tenancy>(s, '/api/tenancies', { unitId: eg.id, tenantName: 'Familie Krumm', persons: 2, start: '2025-01-01', end: null, prepayments: [{ from: '2025-01', monthlyCents: 15000 }], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 60000 }] })
    await post(s, '/api/payments', { tenancyId: t.id, date: '2025-03-03', amountCents: 50000 })
    await post(s, '/api/costItems', { year: 2025, category: 'Grundsteuer', description: 'G', amountCents: 120000, key: 'area' })
    const m = await post<{ id: string }>(s, '/api/meters', { name: 'Wasser EG', unitId: eg.id, type: 'kaltwasser', unit: 'm³' })
    await post(s, '/api/readings', { meterId: m.id, date: '2025-01-02', value: 1 })
    await post(s, '/api/readings', { meterId: m.id, date: '2025-12-30', value: 40 })
    const asked = ROUTES.filter((route) => !/:(?!year\b|period\b|id\b|tenancyId\b)/.test(route) && (!route.includes(':id') || route.startsWith('/api/tenancies/:id')))
    assert.ok(asked.length > 95, `nur ${asked.length} von ${ROUTES.length} Routen gefragt`)
    const good = new Map<string, string>()
    const refusing = new Set<string>()
    const wrong: string[] = []
    for (const start of ['2025-01-01', '', 'unbekannt', '2025-13-01', '99.99.2025']) {
      await directly(s, `UPDATE tenancies SET start = '${start}' WHERE id = '${t.id}'`)
      for (const route of asked) {
        const url = route.replace(':year', '2025').replace(':period', '2025').replace(':id', t.id).replace(':tenancyId', t.id)
        const res = await fetch(`${s.base}${url}${QUERY.get(route) ?? ''}`)
        // Der Einzug selbst darf in der Antwort stehen (Stammdaten), deshalb zählt er beim Vergleich nicht mit.
        const text = (await res.text()).replaceAll(start === '' ? '\u0000' : start, '<Einzug>').replaceAll('2025-01-01', '<Einzug>')
        if (start === '2025-01-01') {
          good.set(route, text)
          continue
        }
        const where = `${route} mit Einzug „${start}“`
        if (res.status >= 500 || /Invalid time/.test(text)) wrong.push(`${where}: ${res.status} ${text.slice(0, 120)}`)
        else if (res.status === 409 && SENTENCE.test(text)) refusing.add(route)
        // Die Müllmeldung vermerkt einen leeren Einzug an der Zeile und zählt den Mieter bis zum Auszug (Durchsicht K4)
        else if (route === '/api/waste-report' && start === '' && /"missingStart":true/.test(text)) continue
        else if (SAYS_IT.has(route) ? SENTENCE.test(text) : EXCEPT.has(route) || text === good.get(route)) continue
        else wrong.push(`${where}: antwortet ${res.status} und anders als mit lesbarem Einzug, aber ohne den Satz`)
      }
    }
    assert.deepEqual(wrong, [])
    // Berichte, die mit dem Einzug rechnen, lehnen ab; vorher zeigten sie die Wohnung still als leer.
    for (const route of ['/api/vacancy/:year', '/api/waste-report', '/api/rent-history', '/api/rent-increase-overview', '/api/settlement/:period', '/api/rentledger/:year', '/api/taxreport/:year', '/api/upcoming']) assert.ok(refusing.has(route), `${route} lehnt nicht ab`)
    // Die Stammdaten bleiben erreichbar, und der Einzug lässt sich berichtigen.
    assert.equal((await s.api<Tenancy[]>('/api/tenancies')).length, 1)
    assert.equal((await s.api<Unit[]>('/api/units')).length, 2)
    const fixed = await fetch(`${s.base}/api/tenancies/${t.id}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ start: '2025-02-01' }) })
    assert.equal(fixed.status, 200, await fixed.text())
    assert.equal((await fetch(`${s.base}/api/vacancy/2025`)).status, 200)
  })
})
