// Sperre des Abschlusses bei der Umsatzsteuer (#316, Plan S1-6a.3, Spezifikation 6.3): Was die Zahlen eines Mieters mit
// Umsatzsteuer falsch einfröre, sperrt den Abschluss des Zeitraums an beiden Routen (Objekt und getrennte
// Heizkostenabrechnung), und „trotzdem“ hebt das nicht auf. Was nur die Rechnung betrifft (Steuernummer), sperrt nicht;
// Wiederöffnen bleibt nach einer Rücknahme der Option möglich (E10).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { HeatingPlant, Notice, Settlement, SettlementClaims, TaxReport, Tenancy, TenancyVatStep, Unit } from '../../shared/types.ts'
import { type Server, jsonOf, startServer } from '../testing/api.ts'
import { errorToken } from '../src/closeQuestion.ts'

type Question = { error: string; errorNotices?: Notice[]; errorToken?: string; vatBlocked?: Notice[] }

const sender = (s: Server) => (url: string, method: string, body?: unknown) =>
  fetch(`${s.base}${url}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
const opted = (from: string, over: Partial<TenancyVatStep> = {}): TenancyVatStep =>
  ({ from, treatment: 'opted', onTop: 'yes', amountsBasis: 'gross', optedAreaM2: null, endReason: null, consentOn: null, ...over })

// Ein Laden mit Option ab 2025 (Vermieter führt Umsatzsteuer ab; Beträge brutto erfasst, wie vor dem Umstieg) und eine
// Wohnung ohne.
async function shopAndFlat(s: Server, vat: TenancyVatStep[] = [opted('2025-01')]): Promise<{ shop: Tenancy, flat: Tenancy }> {
  const send = sender(s)
  assert.equal((await send('/api/settings', 'PUT', { vatStatus: [{ from: '2025-01-01', status: 'regular' }] })).status, 200)
  const laden = await s.api<Unit>('/api/units', { method: 'POST', body: JSON.stringify({ name: 'Laden', areaM2: 100, participates: true, kind: 'gewerbe' }) })
  const wohnung = await s.api<Unit>('/api/units', { method: 'POST', body: JSON.stringify({ name: 'EG', areaM2: 80, participates: true, kind: 'wohnung' }) })
  const shop = await s.api<Tenancy>('/api/tenancies', { method: 'POST', body: JSON.stringify({
    unitId: laden.id, tenantName: 'Bäckerei Korn', persons: 1, start: '2025-01-01', end: null,
    prepayments: [{ from: '2025-01', monthlyCents: 20000 }], prepaymentOverrides: {}, baseRents: [], vat,
  }) })
  const flat = await s.api<Tenancy>('/api/tenancies', { method: 'POST', body: JSON.stringify({
    unitId: wohnung.id, tenantName: 'Erika Muster', persons: 2, start: '2025-01-01', end: null,
    prepayments: [{ from: '2025-01', monthlyCents: 15000 }], prepaymentOverrides: {}, baseRents: [],
  }) })
  return { shop, flat }
}
const item = (over: Record<string, unknown>) =>
  ({ period: '2025-01', category: 'Allgemeinstrom', description: 'Allgemeinstrom', amountCents: 50000, key: 'area', ...over })

test('Position ohne Steuerangabe sperrt den Abschluss für alle: 409 nennt Position und Mieter, nichts eingefroren', async () => {
  const s = await startServer()
  try {
    const send = sender(s)
    await shopAndFlat(s)
    await s.api('/api/costItems', { method: 'POST', body: JSON.stringify(item({})) })
    const live = await s.api<Settlement>('/api/settlement/2025')
    assert.ok((live.notices ?? []).some((n) => n.code === 'vat.input-unknown'), 'Vorbedingung: Fehler vat.input-unknown')
    // Praxistest 0.22: ohne Geschlecht des Mieters („der …; ihm“ las sich bei einer Mieterin falsch).
    const text = (live.notices ?? []).find((n) => n.code === 'vat.input-unknown')?.text ?? ''
    assert.doesNotMatch(text, /, der mit Umsatzsteuer/)
    assert.match(text, /auf das Mietverhältnis von Bäckerei Korn verteilt, das mit Umsatzsteuer abgerechnet wird/)
    const res = await send('/api/settlement/2025/close', 'POST', {})
    assert.equal(res.status, 409)
    const body = await jsonOf<Question>(res)
    assert.deepEqual((body.vatBlocked ?? []).map((n) => n.code), ['vat.input-unknown'])
    assert.equal(body.errorToken, undefined, 'keine Marke: nichts zu bestätigen')
    assert.match(body.error, /„Allgemeinstrom“/)
    assert.match(body.error, /Bäckerei Korn/)
    assert.doesNotMatch(body.error, /Trotzdem abschließen/)
    assert.equal((await s.api<Settlement>('/api/settlement/2025')).closed, null)
  } finally {
    s.stop()
  }
})

test('„Trotzdem abschließen“ hebt die Steuersperre nicht auf (Stelle 65)', async () => {
  const s = await startServer()
  try {
    const send = sender(s)
    await shopAndFlat(s)
    await s.api('/api/costItems', { method: 'POST', body: JSON.stringify(item({})) })
    const errors = ((await s.api<Settlement>('/api/settlement/2025')).notices ?? []).filter((n) => n.level === 'error')
    const res = await send('/api/settlement/2025/close', 'POST', { despiteErrors: errorToken(errors) })
    assert.equal(res.status, 409)
    assert.equal((await s.api<Settlement>('/api/settlement/2025')).closed, null)
  } finally {
    s.stop()
  }
})

test('Status zur Umsatzsteuer fehlt bei einer Option: Abschluss gesperrt, auch mit Angabe zur enthaltenen Steuer', async () => {
  const s = await startServer()
  try {
    const send = sender(s)
    await shopAndFlat(s)
    // Der Status fällt nach dem Anlegen weg (Rückfrage beim Wechsel bestätigt; ebenso aus einem älteren Backup).
    assert.equal((await send('/api/settings', 'PUT', { vatStatus: [{ from: '2024-01-01', status: 'none' }], confirmVatStatus: true })).status, 200)
    await s.api('/api/costItems', { method: 'POST', body: JSON.stringify(item({ inputVatCents: 7983 })) })
    const res = await send('/api/settlement/2025/close', 'POST', {})
    assert.equal(res.status, 409)
    const body = await jsonOf<Question>(res)
    assert.deepEqual((body.vatBlocked ?? []).map((n) => n.code), ['vat.status-missing'])
  } finally {
    s.stop()
  }
})

test('fehlende Steuernummer sperrt nicht den Abschluss (6.3 Nr. 2)', async () => {
  const s = await startServer()
  try {
    const send = sender(s)
    await shopAndFlat(s)
    await s.api('/api/costItems', { method: 'POST', body: JSON.stringify(item({ inputVatCents: 7983 })) })
    const res = await send('/api/settlement/2025/close', 'POST', {})
    assert.equal(res.status, 201, await res.text())
    assert.notEqual((await s.api<Settlement>('/api/settlement/2025')).closed, null)
  } finally {
    s.stop()
  }
})

// Eine Anlage nach Weg d mit Heizperiode ab Mai 2025 und Heizstaffeln von 50,00 € je Mieter (Probe der Geldprüfung S1-6a).
async function separateHeating(s: Server): Promise<{ plant: HeatingPlant, url: string }> {
  const send = sender(s)
  const { plant } = await jsonOf<{ plant: HeatingPlant }>(await send('/api/heating-plants', 'POST', { energy: 'gas', method: 'service' }))
  const marke = async (url: string, body: unknown) => (await jsonOf<{ token: string }>(await send(url, 'POST', body))).token
  const regeln = { startMonth: 5, changes: [] }
  await send(`/api/heating-plants/${plant.id}/period`, 'PUT', { rules: regeln, answers: { understood: true, token: await marke(`/api/heating-plants/${plant.id}/period/preview`, { rules: regeln }) } })
  const getrennt = { separate: true, month: '2025-05' }
  const vorschau = await jsonOf<{ token: string; steps: { tenancyId: string; rows: { from: string }[] }[] }>(await send(`/api/heating-plants/${plant.id}/separate/preview`, 'POST', getrennt))
  const stufen = Object.fromEntries(vorschau.steps.map((st) => [st.tenancyId, Object.fromEntries(st.rows.map((r) => [r.from, 5000]))]))
  assert.equal((await send(`/api/heating-plants/${plant.id}/separate`, 'PUT', { ...getrennt, answers: { understood: true, steps: stufen, token: vorschau.token } })).status, 200)
  return { plant, url: `/api/heating-settlement/${plant.id}/2025-05` }
}
const messdienst = (plantId: string, over: Record<string, unknown> = {}) =>
  item({ period: '2025-05', category: 'Heizung und Warmwasser', description: 'Messdienst', amountCents: 150000, heatingPlantId: plantId, taxYear: 2026, ...over })

test('gleiche Sperre bei der getrennten Heizkostenabrechnung (Weg d)', async () => {
  const s = await startServer()
  try {
    const send = sender(s)
    await shopAndFlat(s)
    const { plant, url } = await separateHeating(s)
    await s.api('/api/costItems', { method: 'POST', body: JSON.stringify(messdienst(plant.id)) })
    const live = await s.api<Settlement>(url)
    assert.ok((live.notices ?? []).some((n) => n.code === 'vat.input-unknown'), `Vorbedingung: ${JSON.stringify((live.notices ?? []).map((n) => n.code))}`)
    const errors = (live.notices ?? []).filter((n) => n.level === 'error')
    const res = await send(`${url}/close`, 'POST', { despiteErrors: errorToken(errors) })
    assert.equal(res.status, 409)
    const body = await jsonOf<Question>(res)
    assert.ok((body.vatBlocked ?? []).some((n) => n.code === 'vat.input-unknown'), JSON.stringify((body.vatBlocked ?? []).map((n) => n.code)))
    assert.match(body.error, /„Messdienst“/)
    assert.equal((await s.api<Settlement>(url)).closed, null)
  } finally {
    s.stop()
  }
})

// Geldprüfung S1-6a, M1, aufgehoben mit S1-6d: Die getrennte Heizkostenabrechnung rechnet ein eigenes `charge`, die
// Heizvorauszahlung zählt mit ihrer Steuer. Der Laden „zuzüglich“, umgestellt (Heizstaffel 42,02 netto, 7,98 Steuer, 50,00
// brutto), Messdienst 1.190,00 € mit 190,00 € Steuer nach Fläche 100 : 80:
//   Anteil Laden 1.190,00 × 100/180 = 661,11 (Hare), darin Steuer 190,00 × 100/180 = 105,56 (`distributeWithinShares`)
//   netto 661,11 − 105,56 = 555,55, Umsatzsteuer round(555,55 × 19 %) = 105,55, Kosten 555,55 + 105,55 = 661,10
//   Heizvorauszahlung Mai 2025 bis April 2026: 12 × 50,00 = 600,00, darin 12 × 7,98 = 95,76 Steuer, netto 504,24
//   Saldo 600,00 − 661,10 = −61,10 (Nachzahlung) = netto −51,31 + Steuer −9,79
// Vorher fror der Abschluss 504,24 − 661,11 = −156,87 ein.
test('Weg d mit Mieter mit Umsatzsteuer: eigenes charge, Heizvorauszahlung mit Steuer, Nachzahlung 61,10 €', async () => {
  const s = await startServer()
  try {
    const send = sender(s)
    const { shop, flat } = await shopAndFlat(s)
    const { plant, url } = await separateHeating(s)
    assert.equal((await send(`/api/tenancies/${shop.id}/vat-convert`, 'PUT', { from: '2025-01' })).status, 200)
    await s.api('/api/costItems', { method: 'POST', body: JSON.stringify(messdienst(plant.id, { amountCents: 119000, inputVatCents: 19000 })) })
    const live = await s.api<Settlement>(url)
    assert.deepEqual((live.notices ?? []).filter((n) => n.code === 'vat.heating-separate-open'), [])
    const laden = live.statements.find((st) => st.tenancyId === shop.id) ?? assert.fail('keine Abrechnung des Ladens')
    assert.equal(laden.totalShareCents, 66111)
    assert.equal(laden.prepaymentCents, 60000)
    const c = laden.charge ?? assert.fail('kein charge')
    assert.equal(c.netCents, 55555)
    assert.equal(c.outputVatCents, 10555)
    assert.equal(c.costsCents, 66110)
    assert.equal(c.assignedInputVatCents, 10556)
    assert.deepEqual([c.prepayment.grossCents, c.prepayment.netCents, c.prepayment.vatCents], [60000, 50424, 9576])
    assert.deepEqual([c.balance.grossCents, c.balance.netCents, c.balance.vatCents], [-6110, -5131, -979])
    assert.equal(laden.balanceCents, -6110)
    const wohnung = live.statements.find((st) => st.tenancyId === flat.id) ?? assert.fail('keine Abrechnung der Wohnung')
    assert.equal(wohnung.charge, undefined, 'Wohnungsmieter wie bisher')
    assert.equal(wohnung.balanceCents, wohnung.prepaymentCents - wohnung.totalShareCents)
    const res = await send(`${url}/close`, 'POST', {})
    assert.equal(res.status, 201, await res.text())
    const closed = await s.api<Settlement>(url)
    assert.equal(closed.statements.find((st) => st.tenancyId === shop.id)?.balanceCents, -6110)
  } finally {
    s.stop()
  }
})

// K1 aus der Durchsicht Geld S1-5: Eine überschriebene Vorauszahlung trägt Steuer im Verhältnis Steuer/Brutto des Solls,
// gezählt nur über die Bestandteile dieser Abrechnung. Die Abrechnung des Objekts 2025 rechnet die NK-Vorauszahlung aller
// Monate an, die Heizstaffel ab Mai gehört Weg d. Nach dem Aufteilen und dem Umstieg (brutto):
//   NK Jan bis Apr 4 × 200,00 (darin 31,93), Mai bis Dez 8 × 150,00 (darin 23,95), Heizung Mai bis Dez 8 × 50,00
//   Steuer im Soll dieser Abrechnung 4 × 31,93 + 8 × 23,95 = 319,32, Brutto 800,00 + 1.200,00 = 2.000,00
//   überschrieben 2.000,00 → Steuer round(2.000,00 × 319,32 / 2.000,00) = 319,32
// Vorher zählten im Brutto auch die Heizmonate (8 × 50,00): round(2.000,00 × 319,32 / 2.400,00) = 266,10.
test('K1: Überschreibung bei Weg d: Steuer nur aus den Bestandteilen dieser Abrechnung', async () => {
  const s = await startServer()
  try {
    const send = sender(s)
    const { shop } = await shopAndFlat(s)
    await separateHeating(s)
    assert.equal((await send(`/api/tenancies/${shop.id}/vat-convert`, 'PUT', { from: '2025-01' })).status, 200)
    const t = (await s.api<Tenancy[]>('/api/tenancies')).find((x) => x.id === shop.id) ?? assert.fail('Laden fehlt')
    assert.equal((await send(`/api/tenancies/${shop.id}`, 'PUT', { ...t, prepaymentOverrides: { '2025': 200000 } })).status, 200)
    await s.api('/api/costItems', { method: 'POST', body: JSON.stringify(item({ inputVatCents: 7983 })) })
    const live = await s.api<Settlement>('/api/settlement/2025')
    const laden = live.statements.find((st) => st.tenancyId === shop.id) ?? assert.fail('keine Abrechnung des Ladens')
    assert.equal(laden.prepaymentCents, 200000)
    assert.equal(laden.charge?.prepayment.vatCents, 31932)
  } finally {
    s.stop()
  }
})

test('M1: Weg d ohne Mieter mit Umsatzsteuer schließt wie bisher ab', async () => {
  const s = await startServer()
  try {
    const send = sender(s)
    await shopAndFlat(s, [])
    const { plant, url } = await separateHeating(s)
    await s.api('/api/costItems', { method: 'POST', body: JSON.stringify(messdienst(plant.id)) })
    const live = await s.api<Settlement>(url)
    assert.deepEqual((live.notices ?? []).filter((n) => n.code.startsWith('vat.')).map((n) => n.code), [])
    const res = await send(`${url}/close`, 'POST', {})
    assert.equal(res.status, 201, await res.text())
  } finally {
    s.stop()
  }
})

// Geldprüfung S1-6a, S1: Der fehlende Status sperrt an beiden Routen gleich (Spezifikation 6.3 Nr. 1). Vorher entstand
// `vat.status-missing` nur mit `charge`, also nur in der Abrechnung des Objekts; nach Weg d ging der Abschluss mit 201 durch.
test('S1: Status zur Umsatzsteuer fehlt sperrt auch die getrennte Heizkostenabrechnung', async () => {
  const s = await startServer()
  try {
    const send = sender(s)
    await shopAndFlat(s)
    const { plant, url } = await separateHeating(s)
    assert.equal((await send('/api/settings', 'PUT', { vatStatus: [{ from: '2024-01-01', status: 'none' }], confirmVatStatus: true })).status, 200)
    await s.api('/api/costItems', { method: 'POST', body: JSON.stringify(messdienst(plant.id, { amountCents: 119000 })) })
    const res = await send(`${url}/close`, 'POST', {})
    assert.equal(res.status, 409, await res.clone().text())
    const body = await jsonOf<Question>(res)
    assert.deepEqual((body.vatBlocked ?? []).map((n) => n.code), ['vat.status-missing'])
    assert.equal((await s.api<Settlement>(url)).closed, null)
  } finally {
    s.stop()
  }
})

test('E10: Wiederöffnen nach Rücknahme der Option ohne Datum der Zustimmung ist erlaubt (200)', async () => {
  const s = await startServer()
  try {
    const send = sender(s)
    await shopAndFlat(s, [opted('2025-01'), opted('2025-07', { treatment: 'exempt', onTop: 'no', endReason: 'withdrawn' })])
    await s.api('/api/costItems', { method: 'POST', body: JSON.stringify(item({ inputVatCents: 7983 })) })
    assert.equal((await send('/api/settlement/2025/close', 'POST', {})).status, 201)
    const reopened = await send('/api/settlement/2025/close', 'DELETE')
    assert.equal(reopened.status, 200, await reopened.text())
    assert.equal((await s.api<Settlement>('/api/settlement/2025')).closed, null)
  } finally {
    s.stop()
  }
})

test('M2: Steuerseite zählt die Steuer des ausgezahlten Guthabens mit dem Tag der Auszahlung zur vereinnahmten Steuer', async () => {
  const s = await startServer()
  try {
    const send = sender(s)
    const { shop } = await shopAndFlat(s)
    await s.api('/api/costItems', { method: 'POST', body: JSON.stringify(item({ inputVatCents: 7983 })) })
    assert.equal((await send('/api/settlement/2025/close', 'POST', {})).status, 201)
    const { claims } = await s.api<SettlementClaims>('/api/settlement-claims')
    const claim = claims.find((c) => c.tenancyId === shop.id) ?? assert.fail('kein Posten des Ladens')
    const dueVat = claim.dueVatCents ?? assert.fail('Posten ohne Steuer')
    assert.ok(claim.dueCents < 0 && dueVat < 0, 'Guthaben mit Steuer')
    const before = await s.api<TaxReport>('/api/taxreport/2026')
    const entry = (r: TaxReport) => r.vatNotYet?.find((e) => e.tenancyId === shop.id) ?? assert.fail('kein Eintrag des Ladens')
    assert.equal(entry(before).vatCents, 0)
    await s.api('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: shop.id, date: '2026-03-02', amountCents: claim.dueCents, kind: 'settlement' }) })
    assert.equal(entry(await s.api<TaxReport>('/api/taxreport/2026')).vatCents, dueVat)
    assert.equal(entry(await s.api<TaxReport>('/api/taxreport/2025')).vatCents, 0, 'im Jahr der Abrechnung nichts')
  } finally {
    s.stop()
  }
})
