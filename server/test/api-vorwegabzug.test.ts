// Integrationstests gegen den echten Server: Vorwegabzug für Gewerbe (#1015, Schritt 0147). Speichern und Lesen als Betrag
// oder Prozentsatz, die Prüfungen des Repositorys (400 mit Satz), das Wegfallen beim Wechsel auf einen Schlüssel ohne
// Vorwegabzug, die Abrechnung, Rücksprung und Backup.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { CostItem, PeriodChangePreview, Settlement, Tenancy, Unit } from '../../shared/types.ts'
import type { CommercialClosedPart } from '../../shared/commercialShare.ts'
import { type Server, errorFrom, restore, startServer } from '../testing/api.ts'
import { dumpStock, journalOf, revert } from '../testing/revert.ts'

const post = <T>(s: Server, url: string, body: unknown) => s.api<T>(url, { method: 'POST', body: JSON.stringify(body) })
const put = <T>(s: Server, url: string, body: unknown) => s.api<T>(url, { method: 'PUT', body: JSON.stringify(body) })
const send = (s: Server, method: string, url: string, body: unknown) =>
  fetch(`${s.base}${url}`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
const items = (s: Server) => s.api<CostItem[]>('/api/costItems')

async function refused(res: Response, pattern: RegExp): Promise<void> {
  assert.equal(res.status, 400, await res.clone().text())
  assert.match(await errorFrom(res), pattern)
}

// Ein Laden und zwei Wohnungen mit je 50 m².
async function house(s: Server): Promise<{ shop: Tenancy, a: Tenancy, b: Tenancy }> {
  const rent = async (name: string, kind?: 'gewerbe') => {
    const u = await post<Unit>(s, '/api/units', { name, areaM2: 50, participates: true, ...(kind ? { kind } : {}) })
    return post<Tenancy>(s, '/api/tenancies', {
      unitId: u.id, tenantName: `Mieter ${name}`, persons: 1, start: '2020-01-01', end: null,
      prepayments: [{ from: '2020-01', monthlyCents: 10000 }], prepaymentOverrides: {}, baseRents: [{ from: '2020-01', monthlyCents: 50000 }],
    })
  }
  return { shop: await rent('Laden', 'gewerbe'), a: await rent('A'), b: await rent('B') }
}
const shareOf = (st: Settlement, tenancyId: string) => st.statements.find((x) => x.tenancyId === tenancyId)?.rows.reduce((sum, r) => sum + r.shareCents, 0)
const base = { year: 2025, category: 'Müllbeseitigung', description: 'Müllabfuhr', amountCents: 100000, key: 'area' }

test('Vorwegabzug: speichern, lesen, abrechnen; ein Teilrumpf lässt ihn stehen, null nimmt ihn heraus', async () => {
  const s = await startServer()
  try {
    const { shop, a, b } = await house(s)
    const item = await post<CostItem>(s, '/api/costItems', { ...base, commercialShare: { mode: 'percent', basisPoints: 3000 } })
    assert.deepEqual(item.commercialShare, { mode: 'percent', basisPoints: 3000 })
    assert.deepEqual((await items(s)).find((c) => c.id === item.id)?.commercialShare, { mode: 'percent', basisPoints: 3000 }, 'gelesen wie gespeichert')
    const st = await s.api<Settlement>('/api/settlement/2025')
    assert.equal(shareOf(st, shop.id), 30000)
    assert.equal(shareOf(st, a.id), 35000)
    assert.equal(shareOf(st, b.id), 35000)
    assert.equal((await put<CostItem>(s, `/api/costItems/${item.id}`, { description: 'Müll' })).commercialShare?.mode, 'percent')
    const amount = await put<CostItem>(s, `/api/costItems/${item.id}`, { commercialShare: { mode: 'amount', amountCents: 25000 } })
    assert.deepEqual(amount.commercialShare, { mode: 'amount', amountCents: 25000 })
    assert.equal(shareOf(await s.api<Settlement>('/api/settlement/2025'), shop.id), 25000)
    const off = await put<CostItem>(s, `/api/costItems/${item.id}`, { commercialShare: null })
    assert.equal(off.commercialShare, undefined)
    assert.equal((await items(s)).find((c) => c.id === item.id)?.commercialShare, undefined)
  } finally {
    s.stop()
  }
})

test('Vorwegabzug: abgelehnt bei Heizkosten, nicht umlagefähig, falschem Schlüssel, Vorzeichen, Höhe und Form', async () => {
  const s = await startServer()
  try {
    await house(s)
    const pct = { commercialShare: { mode: 'percent', basisPoints: 3000 } }
    await refused(await send(s, 'POST', '/api/costItems', { ...base, ...pct, category: 'Heizung und Warmwasser' }), /Heizkostenverordnung/)
    await refused(await send(s, 'POST', '/api/costItems', { ...base, ...pct, category: 'Nicht umlagefähig' }), /umlagefähigen/)
    await refused(await send(s, 'POST', '/api/costItems', { ...base, ...pct, key: 'direct' }), /nach Fläche, Personen, Einheiten/)
    await refused(await send(s, 'POST', '/api/costItems', { ...base, commercialShare: { mode: 'percent', basisPoints: 0 } }), /über 0/)
    await refused(await send(s, 'POST', '/api/costItems', { ...base, commercialShare: { mode: 'percent', basisPoints: 10001 } }), /höchstens bei 100/)
    await refused(await send(s, 'POST', '/api/costItems', { ...base, commercialShare: { mode: 'amount', amountCents: -500 } }), /Vorzeichen/)
    await refused(await send(s, 'POST', '/api/costItems', { ...base, commercialShare: { mode: 'amount', amountCents: 100001 } }), /höher als der Rechnungsbetrag/)
    await refused(await send(s, 'POST', '/api/costItems', { ...base, commercialShare: { mode: 'amount', amountCents: 12.5 } }), /ganzen Cent/)
    await refused(await send(s, 'POST', '/api/costItems', { ...base, commercialShare: { mode: 'meter' } }), /ganzen Cent/)
    assert.deepEqual(await items(s), [], 'nichts gespeichert')
  } finally {
    s.stop()
  }
})

test('Vorwegabzug: fällt beim Wechsel auf einen Schlüssel ohne Vorwegabzug weg; ausdrücklich genannt 400', async () => {
  const s = await startServer()
  try {
    await house(s)
    const item = await post<CostItem>(s, '/api/costItems', { ...base, commercialShare: { mode: 'percent', basisPoints: 3000 } })
    // Wechsel zwischen Schlüsseln mit Vorwegabzug lässt ihn stehen.
    assert.deepEqual((await put<CostItem>(s, `/api/costItems/${item.id}`, { key: 'persons' })).commercialShare, { mode: 'percent', basisPoints: 3000 })
    const direct = await put<CostItem>(s, `/api/costItems/${item.id}`, { key: 'direct', directUnitId: null })
    assert.equal(direct.commercialShare, undefined)
    await refused(await send(s, 'PUT', `/api/costItems/${item.id}`, { key: 'direct', commercialShare: { mode: 'percent', basisPoints: 3000 } }), /nach Fläche, Personen, Einheiten/)
  } finally {
    s.stop()
  }
})

test('Vorwegabzug: Rücksprung und Backup bringen ihn zurück', async () => {
  const s = await startServer()
  try {
    await house(s)
    const item = await post<CostItem>(s, '/api/costItems', { ...base, commercialShare: { mode: 'amount', amountCents: 25000 } })
    const zip = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
    await put<CostItem>(s, `/api/costItems/${item.id}`, { commercialShare: null })
    const [entry] = await journalOf(s, '?limit=1')
    await revert(s, entry.id)
    assert.deepEqual((await items(s)).find((c) => c.id === item.id)?.commercialShare, { mode: 'amount', amountCents: 25000 })
    await put<CostItem>(s, `/api/costItems/${item.id}`, { commercialShare: { mode: 'percent', basisPoints: 1000 } })
    await restore(s, zip)
    assert.deepEqual((await items(s)).find((c) => c.id === item.id)?.commercialShare, { mode: 'amount', amountCents: 25000 })
  } finally {
    s.stop()
  }
})

// Zeitraumwechsel (Integrationsdurchsicht nach #982): Eine Position mit Leistungszeitraum über die neue Grenze wird nach
// Tagen geteilt; jeder Teil trägt den Vorwegabzug der ganzen Rechnung (`commercialShare: 'whole'` in SPLIT_FIELDS). Ein
// Prozentsatz gilt je Teil, ein fester Betrag geht fortlaufend gerundet nach Tagen auf die Teile und ergibt zusammen genau
// den Betrag. Die Regel der Kleinreparatur (ganz verschieben) trifft eine solche Position nie: Eine Kleinreparatur ist
// nicht umlagefähig, und dort gibt es keinen Vorwegabzug (`allowsCommercialShare`).
// Rechnung 2025, neuer Zeitraum ab Mai: Rumpf Januar bis April (120 Tage), dann Mai 2025 bis April 2026 (245 Tage davon).
// Fester Betrag 250,00 €: Rumpf round(25.000 × 120 / 365) = 82,19 €, danach 250,00 € − 82,19 € = 167,81 €.
test('Vorwegabzug: beim Wechsel des Zeitraums geteilt, trägt jeder Teil seinen Anteil, zusammen genau der Betrag', async () => {
  const s = await startServer()
  try {
    const { shop } = await house(s)
    const service = { serviceFrom: '2025-01-01', serviceTo: '2025-12-31' }
    const percent = await post<CostItem>(s, '/api/costItems', { ...base, ...service, commercialShare: { mode: 'percent', basisPoints: 3000 } })
    const amount = await post<CostItem>(s, '/api/costItems', { ...base, ...service, category: 'Straßenreinigung', description: 'Straßenreinigung', commercialShare: { mode: 'amount', amountCents: 25000 } })
    const rules = { startMonth: 1, changes: ['2025-05'] }
    const preview = await post<PeriodChangePreview>(s, `/api/properties/${percent.propertyId}/period/preview`, { rules })
    assert.deepEqual(preview.blocked, [])
    for (const id of [percent.id, amount.id]) {
      const move = preview.moves.find((m) => m.costItemId === id) ?? assert.fail(`${id} wird nicht geteilt`)
      assert.equal(move.note, undefined, 'geteilt nach Tagen, nicht ganz verschoben')
      assert.deepEqual(move.parts.map((p) => p.period), ['2025-01', '2025-05'])
    }
    const res = await send(s, 'PUT', `/api/properties/${percent.propertyId}/period`, { rules, answers: { groups: {}, overrides: {}, taxYears: {}, token: preview.token, understood: true } })
    assert.equal(res.status, 200, await res.clone().text())

    const all = await s.api<CostItem[]>(`/api/costItems?property=${percent.propertyId}`)
    const partsOf = (category: string) => all.filter((c) => c.category === category && (c.period === '2025-01' || c.period === '2025-05'))
      .sort((a, b) => (a.period < b.period ? -1 : 1))
    const shopShare = async (period: string, category: string) => {
      const st = await s.api<Settlement>(`/api/settlement/${period}?property=${percent.propertyId}`)
      const rows = st.statements.find((x) => x.tenancyId === shop.id)?.rows.filter((r) => partsOf(category).some((p) => p.id === r.costItemId)) ?? []
      assert.equal(rows.length, 1, `eine Zeile ${category} in ${period}`)
      return rows[0] ?? assert.fail('keine Zeile')
    }
    // Prozent: jeder Teil trägt denselben Satz, der Abzug ist 30 % seines Betrags.
    const pParts = partsOf('Müllbeseitigung')
    assert.equal(pParts.length, 2)
    assert.equal(pParts.reduce((a, p) => a + p.amountCents, 0), 100000)
    for (const p of pParts) {
      assert.deepEqual(p.commercialShare, { mode: 'percent', basisPoints: 3000 })
      const row = await shopShare(p.period, 'Müllbeseitigung')
      assert.equal(row.commercialShare?.deductedCents, Math.round(p.amountCents * 0.3))
      assert.equal(row.shareCents, Math.round(p.amountCents * 0.3))
    }
    // Fester Betrag: jeder Teil nennt den Betrag der ganzen Rechnung, abgezogen wird der Anteil nach Tagen.
    const aParts = partsOf('Straßenreinigung')
    assert.equal(aParts.length, 2)
    for (const p of aParts) assert.deepEqual(p.commercialShare, { mode: 'amount', amountCents: 25000 })
    const first = await shopShare('2025-01', 'Straßenreinigung')
    const second = await shopShare('2025-05', 'Straßenreinigung')
    assert.equal(first.commercialShare?.deductedCents, 8219)
    assert.equal(second.commercialShare?.deductedCents, 16781)
    assert.equal(first.shareCents + second.shareCents, 25000, 'zusammen genau der feste Betrag')
  } finally {
    s.stop()
  }
})

// Integrationsdurchsicht vor 0.26.0: Der Vorwegabzug gilt für die ganze Rechnung (`whole` in SPLIT_FIELDS). Wird er an
// einem Teil einer geteilten Rechnung gesetzt, geändert oder entfernt, schreibt der Server ihn in derselben Transaktion an
// alle Teile derselben Quelle. Straßenreinigung 1.200,00 € für 01.07.2025 bis 30.06.2026, geteilt in 604,93 € (184 Tage)
// und 595,07 €; „fest 300,00 €“ am Teil 2025 ergibt 151,23 € + 148,77 € = 300,00 € für den Laden (vorher nur 151,23 €
// plus ein Drittel des Teils 2026, zusammen 349,59 €).
async function splitStreet(s: Server): Promise<CostItem[]> {
  const res = await send(s, 'POST', '/api/costItems/split', {
    period: '2025-01', category: 'Straßenreinigung', description: 'Straßenreinigung', amountCents: 120000, key: 'area',
    serviceFrom: '2025-07-01', serviceTo: '2026-06-30',
  })
  assert.equal(res.status, 201, await res.clone().text())
  const parts = (await res.json() as CostItem[]).sort((a, b) => (a.period < b.period ? -1 : 1))
  assert.deepEqual(parts.map((p) => [p.period, p.amountCents]), [['2025-01', 60493], ['2026-01', 59507]])
  return parts
}
async function streetShares(s: Server, tenancyIds: string[]): Promise<{ byTenancy: Map<string, number>, total: number }> {
  const parts = (await items(s)).filter((c) => c.category === 'Straßenreinigung')
  const byTenancy = new Map<string, number>()
  let total = 0
  for (const period of [...new Set(parts.map((p) => p.period))]) {
    const st = await s.api<Settlement>(`/api/settlement/${period}`)
    const ids = new Set(parts.filter((p) => p.period === period).map((p) => p.id))
    for (const x of st.statements) {
      const cents = x.rows.filter((r) => ids.has(r.costItemId)).reduce((sum, r) => sum + r.shareCents, 0)
      if (tenancyIds.includes(x.tenancyId)) byTenancy.set(x.tenancyId, (byTenancy.get(x.tenancyId) ?? 0) + cents)
      total += cents
    }
  }
  return { byTenancy, total }
}

test('Vorwegabzug an einem Teil gilt für alle Teile der Rechnung: Laden genau 300,00 €, auch nach einem Zeitraumwechsel', async () => {
  const s = await startServer()
  try {
    const { shop, a, b } = await house(s)
    const [first, second] = await splitStreet(s)
    const share = { mode: 'amount', amountCents: 30000 }
    await put<CostItem>(s, `/api/costItems/${first?.id}`, { commercialShare: share })
    const parts = (await items(s)).filter((c) => c.category === 'Straßenreinigung')
    for (const p of parts) assert.deepEqual(p.commercialShare, share, `Teil ${p.period} trägt den Vorwegabzug der Rechnung`)
    const before = await streetShares(s, [shop.id, a.id, b.id])
    assert.equal(before.byTenancy.get(shop.id), 30000, 'Laden insgesamt genau 300,00 €')
    assert.equal(before.total, 120000, 'alle Anteile zusammen 1.200,00 €')
    assert.equal((before.byTenancy.get(a.id) ?? 0) + (before.byTenancy.get(b.id) ?? 0), 90000)

    // Ein späterer Zeitraumwechsel ändert die Summe nicht.
    const rules = { startMonth: 1, changes: ['2026-04'] }
    const preview = await post<PeriodChangePreview>(s, `/api/properties/${first?.propertyId}/period/preview`, { rules })
    const res = await send(s, 'PUT', `/api/properties/${first?.propertyId}/period`, { rules, answers: { groups: {}, overrides: {}, taxYears: {}, token: preview.token, understood: true } })
    assert.equal(res.status, 200, await res.clone().text())
    const after = await streetShares(s, [shop.id, a.id, b.id])
    assert.equal(after.byTenancy.get(shop.id), 30000, 'Laden nach dem Wechsel weiter 300,00 €')
    assert.equal(after.total, 120000)

    // Geändert und entfernt an einem anderen Teil: wieder alle.
    const others = (await items(s)).filter((c) => c.category === 'Straßenreinigung')
    const last = others[others.length - 1] ?? assert.fail('kein Teil')
    await put<CostItem>(s, `/api/costItems/${last.id}`, { commercialShare: { mode: 'percent', basisPoints: 2000 } })
    for (const p of (await items(s)).filter((c) => c.category === 'Straßenreinigung')) assert.deepEqual(p.commercialShare, { mode: 'percent', basisPoints: 2000 })
    await put<CostItem>(s, `/api/costItems/${last.id}`, { commercialShare: null })
    for (const p of (await items(s)).filter((c) => c.category === 'Straßenreinigung')) assert.equal(p.commercialShare, undefined)
    assert.equal(second?.period, '2026-01', 'der zweite Teil liegt im Zeitraum 2026')
    assert.equal(second?.sourceId, first?.sourceId, 'beide Teile gehören zu einer Quelle')
  } finally {
    s.stop()
  }
})

test('Vorwegabzug an einem Teil: ein Schritt im Verlauf, Rückgängig nimmt ihn an allen Teilen zurück', async () => {
  const s = await startServer()
  try {
    await house(s)
    const [first, second] = await splitStreet(s)
    const before = await journalOf(s)
    await put<CostItem>(s, `/api/costItems/${second?.id}`, { commercialShare: { mode: 'amount', amountCents: 30000 } })
    const street = async () => (await items(s)).filter((c) => c.category === 'Straßenreinigung').map((p) => p.commercialShare)
    assert.deepEqual(await street(), [{ mode: 'amount', amountCents: 30000 }, { mode: 'amount', amountCents: 30000 }])
    const journal = await journalOf(s)
    assert.equal(journal.length, before.length + 1, 'ein Eintrag im Verlauf')
    const entry = journal[0] ?? assert.fail('kein Eintrag')
    await revert(s, entry.id)
    assert.deepEqual(await street(), [undefined, undefined], 'beide Teile ohne Vorwegabzug')
    assert.equal(first?.period, '2025-01', 'der erste Teil liegt im Zeitraum 2025')
    assert.equal(first?.sourceId, second?.sourceId, 'beide Teile gehören zu einer Quelle')
  } finally {
    s.stop()
  }
})

// Am Teil einer geteilten Rechnung gilt die Grenze der ganzen Rechnung (Summe aller Teile der Quelle), nicht die des Teils:
// 700,00 € am Teil über 604,93 € geht, 1.200,01 € nicht.
test('Vorwegabzug an einem Teil: höchstens der Betrag der ganzen Rechnung', async () => {
  const s = await startServer()
  try {
    await house(s)
    const [first] = await splitStreet(s)
    const ok = await put<CostItem>(s, `/api/costItems/${first?.id}`, { commercialShare: { mode: 'amount', amountCents: 70000 } })
    assert.deepEqual(ok.commercialShare, { mode: 'amount', amountCents: 70000 })
    await refused(await send(s, 'PUT', `/api/costItems/${first?.id}`, { commercialShare: { mode: 'amount', amountCents: 120001 } }), /höher als der Betrag der ganzen Rechnung/)
    for (const p of (await items(s)).filter((c) => c.category === 'Straßenreinigung')) assert.deepEqual(p.commercialShare, { mode: 'amount', amountCents: 70000 })
  } finally {
    s.stop()
  }
})

// Durchsicht von fix/vorwegabzug-teile, M1 (Szenario A): Ein Schlüsselwechsel an einem Teil nimmt nur diesem Teil den
// Vorwegabzug, nicht den übrigen. Das Formular schickt dabei `commercialShare: null` (das Feld steht beim Schlüssel
// „direkt“ nicht); auch das entfernt nichts an den übrigen Teilen. Der Teil 2025 behält 151,23 € für den Laden.
test('Vorwegabzug an einem Teil: ein Schlüsselwechsel am anderen Teil nimmt ihn nur diesem Teil', async () => {
  for (const body of [(unitId: string) => ({ key: 'direct', directUnitId: unitId }), (unitId: string) => ({ key: 'direct', directUnitId: unitId, commercialShare: null })]) {
    const s = await startServer()
    try {
      const { shop, a } = await house(s)
      const [first, second] = await splitStreet(s)
      const share = { mode: 'amount', amountCents: 30000 }
      await put<CostItem>(s, `/api/costItems/${first?.id}`, { commercialShare: share })
      await put<CostItem>(s, `/api/costItems/${second?.id}`, body(a.unitId))
      const parts = (await items(s)).filter((c) => c.category === 'Straßenreinigung').sort((x, y) => (x.period < y.period ? -1 : 1))
      assert.deepEqual(parts.map((p) => p.commercialShare), [share, undefined], JSON.stringify(body('…')))
      const st = await s.api<Settlement>('/api/settlement/2025')
      const row = st.statements.find((x) => x.tenancyId === shop.id)?.rows.find((r) => r.costItemId === first?.id) ?? assert.fail('keine Zeile des Ladens')
      assert.equal(row.shareCents, 15123, 'Laden 2025 weiter 151,23 €')
    } finally {
      s.stop()
    }
  }
})

// M1 (Szenario B): Teil 2026 hat schon den Schlüssel „direkt“. Wird am Teil 2025 „fest 300 €“ gesetzt, bekommt Teil 2026
// keinen Vorwegabzug (er kann keinen tragen und wird übersprungen). Eine Notiz an Teil 2026 nimmt dem Teil 2025 danach nichts.
test('Vorwegabzug an einem Teil: ein Teil ohne passenden Schlüssel wird übersprungen, eine Notiz dort ändert nichts', async () => {
  const s = await startServer()
  try {
    const { a } = await house(s)
    const [first, second] = await splitStreet(s)
    await put<CostItem>(s, `/api/costItems/${second?.id}`, { key: 'direct', directUnitId: a.unitId })
    const share = { mode: 'amount', amountCents: 30000 }
    await put<CostItem>(s, `/api/costItems/${first?.id}`, { commercialShare: share })
    const shares = async () => (await items(s)).filter((c) => c.category === 'Straßenreinigung').sort((x, y) => (x.period < y.period ? -1 : 1)).map((p) => p.commercialShare)
    assert.deepEqual(await shares(), [share, undefined], 'Teil 2026 ohne Vorwegabzug')
    await put<CostItem>(s, `/api/costItems/${second?.id}`, { note: 'Rechnung kam spät' })
    assert.deepEqual(await shares(), [share, undefined], 'Teil 2025 behält ihn')
  } finally {
    s.stop()
  }
})

// Durchsicht S1: Liegt ein anderer Teil in einer abgeschlossenen Abrechnung, lehnt der Server ab (409, nennt den Zeitraum)
// statt still in den abgeschlossenen Zeitraum durchzugreifen. Unverändert dort gilt das nicht.
test('Vorwegabzug an einem Teil: ein anderer Teil in einer abgeschlossenen Abrechnung sperrt mit 409', async () => {
  const s = await startServer()
  try {
    await house(s)
    const [first, second] = await splitStreet(s)
    await put<CostItem>(s, `/api/costItems/${second?.id}`, { commercialShare: { mode: 'amount', amountCents: 30000 } })
    const closedOf = async (id: string | undefined) => (await s.api<{ parts: CommercialClosedPart[] }>(`/api/costItems/${id}/commercial-closed`)).parts
    assert.deepEqual(await closedOf(second?.id), [], 'vor dem Abschluss')
    const close = await send(s, 'POST', '/api/settlement/2025/close', {})
    assert.equal(close.status, 201, await close.clone().text())
    // Das Formular fragt vorher, welche Teile abgeschlossen sind, mit ihrem Wert; der eigene Teil gehört dazu.
    const fromSecond = await closedOf(second?.id)
    assert.deepEqual(fromSecond, [{ id: first?.id, label: '2025', own: false, carries: true, share: { mode: 'amount', amountCents: 30000 } }])
    assert.deepEqual(await closedOf(first?.id), [{ id: first?.id, label: '2025', own: true, carries: true, share: { mode: 'amount', amountCents: 30000 } }])
    const res = await send(s, 'PUT', `/api/costItems/${second?.id}`, { commercialShare: { mode: 'amount', amountCents: 20000 } })
    assert.equal(res.status, 409, await res.clone().text())
    assert.match(await errorFrom(res), /Abrechnung 2025 ist abgeschlossen/)
    const street = async () => (await items(s)).filter((c) => c.category === 'Straßenreinigung').map((c) => c.commercialShare)
    assert.deepEqual(await street(), [{ mode: 'amount', amountCents: 30000 }, { mode: 'amount', amountCents: 30000 }], 'nichts gespeichert')
    // Eine andere Angabe am offenen Teil geht weiter; das Formular schickt dabei den unveränderten Vorwegabzug mit.
    const ok = await send(s, 'PUT', `/api/costItems/${second?.id}`, { note: 'geprüft', commercialShare: { mode: 'amount', amountCents: 30000 } })
    assert.equal(ok.status, 200, await ok.clone().text())
    assert.equal((await items(s)).find((c) => c.id === second?.id)?.note, 'geprüft')
    assert.deepEqual(await street(), [{ mode: 'amount', amountCents: 30000 }, { mode: 'amount', amountCents: 30000 }])
  } finally {
    s.stop()
  }
})

// Dritte Durchsicht, S1: Ändert sich der Vorwegabzug am bearbeiteten Teil nicht, speichert der Server, auch wenn ein
// abgeschlossener Teil einen anderen Wert trägt; das Formular warnt dann ebenso wenig.
test('Vorwegabzug an einem Teil: unveränderter Wert speichert trotz abweichendem abgeschlossenem Teil', async () => {
  const s = await startServer()
  try {
    const { a } = await house(s)
    const [first, second] = await splitStreet(s)
    await put<CostItem>(s, `/api/costItems/${second?.id}`, { commercialShare: { mode: 'amount', amountCents: 30000 } })
    const direct = await send(s, 'PUT', `/api/costItems/${first?.id}`, { key: 'direct', directUnitId: a.unitId })
    assert.equal(direct.status, 200, await direct.clone().text())
    assert.equal((await send(s, 'POST', '/api/settlement/2025/close', {})).status, 201)
    const back = await send(s, 'PUT', `/api/costItems/${first?.id}`, { key: 'area', directUnitId: null })
    assert.equal(back.status, 200, await back.clone().text())
    const parts = (await s.api<{ parts: CommercialClosedPart[] }>(`/api/costItems/${second?.id}/commercial-closed`)).parts
    assert.deepEqual(parts, [{ id: first?.id, label: '2025', own: false, carries: true, share: null }])
    const ok = await send(s, 'PUT', `/api/costItems/${second?.id}`, { note: 'geprüft', commercialShare: { mode: 'amount', amountCents: 30000 } })
    assert.equal(ok.status, 200, await ok.clone().text())
    const street = (await items(s)).filter((c) => c.category === 'Straßenreinigung').map((c) => c.commercialShare)
    assert.deepEqual(street, [undefined, { mode: 'amount', amountCents: 30000 }])
    // Eine Änderung träfe den abgeschlossenen Teil, der ihn tragen kann: 409.
    const changed = await send(s, 'PUT', `/api/costItems/${second?.id}`, { commercialShare: { mode: 'amount', amountCents: 20000 } })
    assert.equal(changed.status, 409, await changed.clone().text())
  } finally {
    s.stop()
  }
})

// Zweite Durchsicht, S1: Am abgeschlossenen Teil selbst geändert, wanderte der neue Wert sonst in den offenen Teil.
test('Vorwegabzug an einem Teil: der abgeschlossene Teil selbst sperrt mit 409', async () => {
  const s = await startServer()
  try {
    await house(s)
    const [first] = await splitStreet(s)
    await put<CostItem>(s, `/api/costItems/${first?.id}`, { commercialShare: { mode: 'amount', amountCents: 30000 } })
    assert.equal((await send(s, 'POST', '/api/settlement/2025/close', {})).status, 201)
    for (const commercialShare of [{ mode: 'amount', amountCents: 20000 }, null]) {
      const res = await send(s, 'PUT', `/api/costItems/${first?.id}`, { commercialShare })
      assert.equal(res.status, 409, await res.clone().text())
      assert.match(await errorFrom(res), /Abrechnung 2025 ist abgeschlossen/)
    }
    const street = (await items(s)).filter((c) => c.category === 'Straßenreinigung').map((c) => c.commercialShare)
    assert.deepEqual(street, [{ mode: 'amount', amountCents: 30000 }, { mode: 'amount', amountCents: 30000 }], 'nichts gespeichert')
    // Ohne Änderung des Vorwegabzugs bleibt der abgeschlossene Teil bearbeitbar wie jede Position.
    const ok = await send(s, 'PUT', `/api/costItems/${first?.id}`, { note: 'geprüft', commercialShare: { mode: 'amount', amountCents: 30000 } })
    assert.equal(ok.status, 200, await ok.clone().text())
  } finally {
    s.stop()
  }
})

test('Vorwegabzug: Positionen ohne Quelle, unbekannte Kennung und fremdes Objekt an der Route der abgeschlossenen Teile', async () => {
  const s = await startServer()
  try {
    await house(s)
    const whole = await post<CostItem>(s, '/api/costItems', { ...base, commercialShare: { mode: 'amount', amountCents: 30000 } })
    assert.equal((await send(s, 'POST', '/api/settlement/2025/close', {})).status, 201)
    assert.deepEqual(await s.api(`/api/costItems/${whole.id}/commercial-closed`), { parts: [] }, 'ohne Quelle wie bisher')
    // Ohne Quelle bleibt alles wie bisher: Eine Position in einer abgeschlossenen Abrechnung lässt sich ändern.
    assert.equal((await send(s, 'PUT', `/api/costItems/${whole.id}`, { commercialShare: { mode: 'amount', amountCents: 20000 } })).status, 200)
    const gone = await send(s, 'GET', '/api/costItems/gibt-es-nicht/commercial-closed', undefined)
    assert.equal(gone.status, 404, await gone.clone().text())
    const own = whole.propertyId
    const other = await post<{ id: string }>(s, '/api/properties', { name: 'Gartenweg 3' })
    const wrong = await send(s, 'GET', `/api/costItems/${whole.id}/commercial-closed?property=${other.id}`, undefined)
    assert.equal(wrong.status, 409, await wrong.clone().text())
    assert.equal((await send(s, 'GET', `/api/costItems/${whole.id}/commercial-closed?property=${own}`, undefined)).status, 200)
  } finally {
    s.stop()
  }
})

// Durchsicht S2: Nach dem Löschen eines Teils ist die Summe der Teile kleiner als ein gespeicherter fester Betrag. Ein
// Speichern ohne Änderung des Vorwegabzugs geht weiter (geprüft wird nur eine geänderte Angabe), eine Änderung wird gegen
// die Summe der vorhandenen Teile geprüft.
test('Vorwegabzug an einem Teil: nach dem Löschen eines Teils speicherbar, solange er sich nicht ändert', async () => {
  const s = await startServer()
  try {
    await house(s)
    const [first, second] = await splitStreet(s)
    await put<CostItem>(s, `/api/costItems/${first?.id}`, { commercialShare: { mode: 'amount', amountCents: 70000 } })
    assert.equal((await send(s, 'DELETE', `/api/costItems/${second?.id}`, undefined)).status, 200)
    const same = await send(s, 'PUT', `/api/costItems/${first?.id}`, { note: 'Teil 2026 gelöscht', commercialShare: { mode: 'amount', amountCents: 70000 } })
    assert.equal(same.status, 200, await same.clone().text())
    await refused(await send(s, 'PUT', `/api/costItems/${first?.id}`, { commercialShare: { mode: 'amount', amountCents: 69000 } }), /höher als der Betrag der ganzen Rechnung/)
  } finally {
    s.stop()
  }
})

// Drei Teile (Leistungszeitraum über drei Kalenderjahre): 1.000,01 € mit „fest 333,33 €“ ergibt für den Laden genau
// 333,33 € (fortlaufend gerundet), ein Prozentsatz gilt an jedem Teil für dessen Betrag.
async function splitThree(s: Server): Promise<CostItem[]> {
  const res = await send(s, 'POST', '/api/costItems/split', {
    period: '2025-01', category: 'Straßenreinigung', description: 'Straßenreinigung', amountCents: 100001, key: 'area',
    serviceFrom: '2025-07-01', serviceTo: '2027-06-30',
  })
  assert.equal(res.status, 201, await res.clone().text())
  const parts = (await res.json() as CostItem[]).sort((a, b) => (a.period < b.period ? -1 : 1))
  assert.deepEqual(parts.map((p) => p.period), ['2025-01', '2026-01', '2027-01'])
  assert.equal(parts.reduce((sum, p) => sum + p.amountCents, 0), 100001)
  return parts
}

test('Vorwegabzug an einem Teil von dreien: fester Betrag zusammen genau, Prozent je Teil', async () => {
  const s = await startServer()
  try {
    const { shop, a, b } = await house(s)
    const parts = await splitThree(s)
    const middle = parts[1] ?? assert.fail('kein mittlerer Teil')
    await put<CostItem>(s, `/api/costItems/${middle.id}`, { commercialShare: { mode: 'amount', amountCents: 33333 } })
    const fixed = await streetShares(s, [shop.id, a.id, b.id])
    assert.equal(fixed.byTenancy.get(shop.id), 33333, 'Laden über drei Teile genau 333,33 €')
    assert.equal(fixed.total, 100001)
    await put<CostItem>(s, `/api/costItems/${middle.id}`, { commercialShare: { mode: 'percent', basisPoints: 2000 } })
    for (const p of parts) {
      const st = await s.api<Settlement>(`/api/settlement/${p.period.slice(0, 4)}`)
      const row = st.statements.find((x) => x.tenancyId === shop.id)?.rows.find((r) => r.costItemId === p.id) ?? assert.fail(`keine Zeile ${p.period}`)
      assert.equal(row.commercialShare?.deductedCents, Math.round(p.amountCents * 0.2), `20 % von ${p.period}`)
      assert.equal(row.shareCents, Math.round(p.amountCents * 0.2))
    }
  } finally {
    s.stop()
  }
})

// Der Rücksprung über das Setzen am Teil stellt den Bestand zeilengleich wieder her (mit `rowid`).
test('Vorwegabzug an einem Teil: Rücksprung zeilengleich', async () => {
  const s = await startServer()
  try {
    await house(s)
    const [first] = await splitStreet(s)
    await put<CostItem>(s, `/api/costItems/${first?.id}`, { commercialShare: { mode: 'percent', basisPoints: 2500 } })
    const before = await dumpStock(s.dataDir)
    await put<CostItem>(s, `/api/costItems/${first?.id}`, { commercialShare: { mode: 'amount', amountCents: 30000 } })
    const [entry] = await journalOf(s, '?limit=1')
    await revert(s, entry?.id ?? assert.fail('kein Eintrag'))
    const after = await dumpStock(s.dataDir)
    assert.deepEqual(after, before)
  } finally {
    s.stop()
  }
})
