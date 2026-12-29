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


// Pfade des Formats 2, die die Stände dieses Tests nicht füllen, mit Grund. Die Rechnung (#316, S1-7.1) legt der Abschluss
// nur für Mieter mit Umsatzsteuer an; der Beispielbestand hat keinen. Gefüllt und zurückgelesen in api-rechnung.test.ts.
const NOT_YET_WRITTEN: Record<string, string> = {
  reservations: 'nur mit Vorbehalt beim Abschließen (api-nachberechnung.test.ts)',
  // #947: Den Grund, aus dem die Vorgabe der Vorlage zurückhält, schreibt der Brief nur mit eigenen Vorgaben.
  'letters.*.dates': 'der Beispielbestand hat keine Termine der Vorlage (api-anschreiben.test.ts, prepayment-steps.test.ts, „#1038“)',
  'letters.*.dates.adjustFromMonths': 'der Beispielbestand hat keine Termine der Vorlage (api-anschreiben.test.ts, prepayment-steps.test.ts, „#1038“)',
  'letters.*.adjustment.withheld': 'der Beispielbestand hat keine Vorgaben der Anpassung (api-anschreiben.test.ts, „#947, S-b“)',
  'letters.*.adjustment.withheld.reason': 'der Beispielbestand hat keine Vorgaben der Anpassung (api-anschreiben.test.ts, „#947, S-b“)',
  'letters.*.adjustment.withheld.suggestedCents': 'der Beispielbestand hat keine Vorgaben der Anpassung (api-anschreiben.test.ts, „#947, S-b“)',
  'letters.*.adjustment.withheld.beforeCents': 'der Beispielbestand hat keine Vorgaben der Anpassung (api-anschreiben.test.ts, „#947, S-b“)',
  'letters.*.adjustment.withheld.minCents': 'der Beispielbestand hat keine Vorgaben der Anpassung (api-anschreiben.test.ts, „#947, S-b“)',
  // #1506: Das steht nur nach einem Kesseltausch, bei dem allein die alte Anlage getrennt abgerechnet hat.
  suggestionIncludesHeating: 'der Beispielbestand hat keinen Kesseltausch mit getrennter alter Anlage (calc-vorschlag-heizmass.test.ts, „#1506“)',
  // #1011: Die Mieternummer trägt das Anschreiben nur, wenn das Mietverhältnis eine hat (`values` selbst steht immer da).
  'letters.*.values.Mieternummer': 'der Beispielbestand hat keine Mieternummer (api-abrechnung-export.test.ts, api-anschreiben.test.ts, „#1011“)',
  'statements[].invoice': 'der Beispielbestand hat keinen Mieter mit Umsatzsteuer (api-rechnung.test.ts)',
  'statements[].invoice.number': 'der Beispielbestand hat keinen Mieter mit Umsatzsteuer (api-rechnung.test.ts)',
  'statements[].invoice.eInvoiceFile': 'der Beispielbestand hat keinen Mieter mit Umsatzsteuer (api-rechnung.test.ts)',
  // #316 S1-6d: Steuer im Vorrat und in Überträgen entsteht nur mit Angabe an den Brennstoffpositionen; der Beispielbestand
  // (seedHeating) führt keine Umsatzsteuer. Gerechnet und geprüft in vat-vorrat.test.ts und vat-heizung-abgeleitet.test.ts.
  'heating[].fuel.carries[].inputVatCents': 'der Beispielbestand der Heizung hat keine Umsatzsteuer an Lieferungen',
  'heating[].stock.opening.layers[].vatCents': 'der Beispielbestand der Heizung hat keine Umsatzsteuer im Vorrat',
  'heating[].stock.closing.layers[].vatCents': 'der Beispielbestand der Heizung hat keine Umsatzsteuer im Vorrat',
  'heating[].stock.handover.layers[].vatCents': 'der Beispielbestand der Heizung hat keine Umsatzsteuer im Vorrat',
  // #316, Umbau nach S1-6e: Steuer der Zeilen nur mit Angabe an den Positionen und einem Mieter mit Umsatzsteuer; geprüft
  // in fuel-invariant.test.ts (s2) über eingefrorene Stände.
  'statements[].rows[].inputVatCents': 'der Beispielbestand hat keine Umsatzsteuer',
  'landlord.rows[].inputVatCents': 'der Beispielbestand hat keine Umsatzsteuer',
}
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
    // Ein Haus für die Übersicht „Ergebnis je Mieter“ (#773): ein ausgezogener Mieter (`letters.*.ended`), ein Mieter mit
    // Pauschale und einer ganz in einer Zeit ohne Vermietung (`notSettled`, mit Vorauszahlungen).
    const uebersicht: { id: string } = await api.post('/api/properties', { name: 'Übersichtshaus 1', kind: 'mfh', address: '' })
    const q = `?property=${uebersicht.id}`
    const unitOf = (name: string, extra: object = {}): Promise<{ id: string }> => api.post(`/api/units${q}`, { name, areaM2: 60, participates: true, ...extra })
    const rent = async (unit: { id: string }, tenantName: string, extra: object): Promise<unknown> => api.post(`/api/tenancies${q}`, { unitId: unit.id, tenantName, persons: 1, start: '2024-01-01', end: null, ...extra })
    await rent(await unitOf('EG'), 'Ausgezogen Anton', { end: '2025-06-30', prepayments: [{ from: '2024-01', monthlyCents: 5000 }] })
    await rent(await unitOf('OG'), 'Pauschal Paula', { costModel: 'flatRate', heatingModel: 'flatRate', flatRates: [{ from: '2024-01', monthlyCents: 15000 }], prepayments: [] })
    await rent(await unitOf('DG', { usageChanges: [{ from: '2025-03-01', usage: 'eigen' }] }), 'Nutzungswechsel Nora', { start: '2025-03-01', prepayments: [{ from: '2025-03', monthlyCents: 10000 }] })
    // Eine bewohnte Einheit ohne Wohnfläche (Durchsicht #1101, 5): `areaBasisMissingUnits`.
    await rent(await unitOf('Souterrain', { areaM2: 0 }), 'Ohne Fläche Olga', { prepayments: [{ from: '2024-01', monthlyCents: 5000 }] })
    // Ein Laden mit Umsatzsteuer, Zuschlag nicht vereinbart (#316): Das Anschreiben nennt die Art des Vorschlags
    // (`letters.*.adjustment.basis`).
    await rent(await unitOf('Laden', { kind: 'gewerbe' }), 'Laden Lotte', {
      prepayments: [{ from: '2024-01', monthlyCents: 8000 }],
      vat: [{ from: '2024-01', treatment: 'opted', onTop: 'no', amountsBasis: 'gross', optedAreaM2: null, endReason: null, consentOn: null }],
    })
    await api.post(`/api/costItems${q}`, { period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 120000, key: 'area' })
    {
      const res = await fetch(`${s.base}/api/settlement/2025/close${q}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sentAt: '2026-03-20' }) })
      const body: any = await res.json().catch(() => ({}))
      const again = res.status === 409 && body.errorToken
        ? await fetch(`${s.base}/api/settlement/2025/close${q}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sentAt: '2026-03-20', despiteErrors: body.errorToken }) })
        : res
      assert.equal(again.status, 201, `Übersichtshaus 2025: HTTP ${again.status} ${JSON.stringify(body).slice(0, 300)}`)
    }
    // Ein eigenes Haus mit einem Mieter mit Guthaben und offener Grundmiete 2026, der die Aufrechnung im Anschreiben
    // gewählt hat (#1013, `letters.*.offset`). Eigenes Haus, weil Mietzahlungen das Mietkonto des Objekts einschalten.
    {
      const house: { id: string } = await api.post('/api/properties', { name: 'Aufrechnungshaus 1', kind: 'mfh', address: '' })
      const hq = `?property=${house.id}`
      const unit: { id: string } = await api.post(`/api/units${hq}`, { name: 'EG', areaM2: 60, participates: true })
      const t: { id: string } = await api.post(`/api/tenancies${hq}`, { unitId: unit.id, tenantName: 'Aufrechnung Arne', persons: 1, start: '2024-01-01', end: null,
        prepayments: [{ from: '2024-01', monthlyCents: 30000 }], baseRents: [{ from: '2024-01', monthlyCents: 50000 }] })
      for (let m = 1; m <= 12; m++) await api.post(`/api/payments${hq}`, { tenancyId: t.id, date: `2025-${String(m).padStart(2, '0')}-02`, amountCents: 80000 })
      await api.post(`/api/costItems${hq}`, { period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 120000, key: 'area' })
      await api.put(`/api/settlement/2025/letters/${t.id}${hq}`, { texts: {}, offset: true, offsetBenefitsConfirmed: true })
      await api.post(`/api/settlement/2025/close${hq}`, { sentAt: '2026-03-20' })
    }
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
    // Eine Ausnahme, die die Berechnung inzwischen füllt, fällt weg (sonst prüfte niemand den Pfad).
    const nowWritten = Object.keys(NOT_YET_WRITTEN).filter((p) => stands.some((st) => valuesAt(st, p.split('.')).some(filled)))
    assert.deepEqual(nowWritten, [], 'Diese Pfade füllt die Berechnung inzwischen; die Ausnahme in NOT_YET_WRITTEN entfällt.')
    const missing = FROZEN_EXTRACT_PATHS.filter((p) => !(p in NOT_YET_WRITTEN) && !stands.some((st) => valuesAt(st, p.split('.')).some(filled)))
    assert.deepEqual(missing, [], 'Diese Pfade des Speicherformats füllt die Berechnung in keinem Stand; benennt sie ein Feld um oder lässt es weg, läse das Folgejahr still nichts.')
  } finally {
    s.stop()
    removeDataDir(dataDir)
  }
})
