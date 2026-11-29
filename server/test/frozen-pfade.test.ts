// Jeder Pfad des Speicherformats (`FrozenExtract`, server/src/frozenStand.ts) kommt in einem frisch über die API
// abgeschlossenen Stand vor (#759, Muss 1 b der Durchsicht).
//
// **Wozu, neben der Typprüfung.** `FROZEN_EXTRACT_COVERED` sagt zur Übersetzungszeit, dass jedes Feld des Auszugs im
// Typ des gestempelten Stands steht. Ob die Berechnung ein optionales Feld (Vorrat, Übertrag, Endstände, Anpassung je
// Teil) auch wirklich **füllt**, sieht der Übersetzer nicht: Schriebe sie es unter einem anderen Namen in einen Zusatz
// oder ließe es weg, läse das Folgejahr still nichts. Hier schließt der Server von heute Abrechnungen mit eigener
// Heizkostenabrechnung, Vorrat, Brennstoffübertrag, storniertem Übertrag, Betriebsstrom-Abzug, Eigennutzung, getrennter
// Heizung und Anpassung je Teil ab (der Bestand der Fixture 0.19.0+heizung, scripts/altbestand-heizung.mjs, dazu zwei
// Folgejahre), und jeder Pfad muss in mindestens einem dieser Stände einen Wert haben.
//
// **Derselbe Bestand, ein anderer Server.** Der Test nimmt dasselbe `seedHeating` wie die Fixture `0.19.0+heizung`, aber
// mit dem Server von heute. Ändert sich das Skript später, prüft er einen anderen Bestand als die eingefrorene Fixture;
// das ist gewollt: Dieser Test sichert, dass die Berechnung von heute jeden Pfad füllt, die Fixture die Werte von damals.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { FROZEN_EXTRACT_PATHS } from '../src/frozenStand.ts'
import { besideServer, removeDataDir, startServerIn } from '../testing/api.ts'
import { seedHeating } from '../../scripts/altbestand-heizung.mjs'

// Die Werte eines Pfads (`heating[].stock.closing.layers[].date`, `letters.*.adjustment`) in einem Stand.
function valuesAt(v: unknown, parts: readonly string[]): unknown[] {
  if (parts.length === 0) return [v]
  if (v === null || typeof v !== 'object') return []
  const [head = '', ...rest] = parts
  const list = head.endsWith('[]')
  const key = list ? head.slice(0, -2) : head
  const next = key === '*' ? Object.values(v) : [Reflect.get(v, key)]
  return next.flatMap((x) => (x === undefined ? [] : list ? (Array.isArray(x) ? x.flatMap((e) => valuesAt(e, rest)) : []) : valuesAt(x, rest)))
}
const filled = (x: unknown): boolean => x !== undefined && x !== null && !(Array.isArray(x) && x.length === 0)

test('Jeder Pfad des Speicherformats kommt in einem frisch abgeschlossenen Stand vor (#759)', { timeout: 240000 }, async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-pfade-'))
  const s = await startServerIn(dataDir, { NKA_TEST_TODAY: '2026-10-27' })
  try {
    const call = async (method: string, p: string, body?: unknown): Promise<any> => {
      const res = await fetch(`${s.base}${p}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
      const text = await res.text()
      if (!res.ok) throw new Error(`${method} ${p}: HTTP ${res.status} ${text.slice(0, 300)}`)
      return text ? JSON.parse(text) : null
    }
    const api = { base: s.base, get: (p: string) => call('GET', p), post: (p: string, b?: unknown) => call('POST', p, b), put: (p: string, b?: unknown) => call('PUT', p, b) }
    await seedHeating(api, { YEAR: 2025, PREV: 2024 })

    // Dazu die Folgejahre: Ulmenhof übernimmt seinen Anfangsbestand eingefroren aus dem Vorjahr (Anfangsbestand mit
    // Lieferdatum), Birkenweg bucht seinen Übertrag in das schon abgeschlossene Vorjahr, nachdem die Rechnung danach
    // berichtigt wurde (`bookedCents`).
    const properties: { id: string, name: string }[] = await api.get('/api/properties')
    const id = (name: string) => properties.find((p) => p.name === name)?.id ?? assert.fail(`${name} fehlt`)
    const birke = id('Birkenweg 3')
    const items: { id: string, description: string }[] = await api.get(`/api/costItems?property=${birke}`)
    const span = items.find((c) => c.description === 'Erdgas 2024/2025') ?? assert.fail('die Rechnung über die Jahresgrenze fehlt')
    await api.put(`/api/costItems/${span.id}?property=${birke}`, { amountCents: 221500 })
    // Eine Nachberechnung, die erst nach dem Abschluss des Vorjahrs kommt und in dieses zurückreicht: Ihren Teil dort hat
    // nie ein Mieter getragen, er steht beim Vermieter (`landlordBorne`).
    const plants: { id: string }[] = await api.get(`/api/heating-plants?property=${birke}`)
    const plant = plants[0] ?? assert.fail('die Anlage am Birkenweg fehlt')
    const late = await api.post(`/api/heating-plants/${plant.id}/deliveries`, {
      label: 'Erdgas Nachberechnung', invoiceFrom: '2024-10-01', invoiceTo: '2025-03-31', invoiceDate: '2025-04-20', energyKwh: 1800, gasBasis: 'hs', emissionsKg: 327, co2CostCents: 2140,
    })
    await api.post(`/api/costItems?property=${birke}`, {
      year: 2025, category: 'Heizung und Warmwasser', key: 'area', heatingPlantId: plant.id, heatingPart: 'fuel', description: 'Erdgas Nachberechnung',
      amountCents: 18700, fuelDeliveryId: late.id ?? late.delivery?.id,
    })
    for (const name of ['Ulmenhof 7', 'Birkenweg 3']) {
      const res = await fetch(`${s.base}/api/settlement/2025/close?property=${id(name)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sentAt: '2026-03-20' }) })
      const body: any = await res.json().catch(() => ({}))
      const again = res.status === 409 && body.errorToken
        ? await fetch(`${s.base}/api/settlement/2025/close?property=${id(name)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sentAt: '2026-03-20', despiteErrors: body.errorToken }) })
        : res
      assert.equal(again.status, 201, `${name} 2025: HTTP ${again.status} ${JSON.stringify(body).slice(0, 300)}`)
    }

    const beside = await besideServer(dataDir)
    let stands: unknown[] = []
    try {
      stands = ['closed_settlements', 'closed_settlement_history', 'closed_heating_settlements']
        .flatMap((t) => beside.rows(`SELECT settlement FROM ${t}`).map((r): unknown => JSON.parse(String(r[0]))))
    } finally {
      beside.close()
    }
    assert.ok(stands.length >= 6, `nur ${stands.length} Stände`)
    const missing = FROZEN_EXTRACT_PATHS.filter((p) => !stands.some((st) => valuesAt(st, p.split('.')).some(filled)))
    assert.deepEqual(missing, [], 'Diese Pfade des Speicherformats füllt die Berechnung in keinem Stand; benennt sie ein Feld um oder lässt es weg, läse das Folgejahr still nichts.')
  } finally {
    s.stop()
    removeDataDir(dataDir)
  }
})
