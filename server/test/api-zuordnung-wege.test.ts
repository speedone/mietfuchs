// Zuordnung zur Finanzierung (#1148): alle Wege, auf denen eine Kostenposition entsteht, sich teilt, kopiert, umzieht oder
// ersetzt wird. **Die Zuordnung bleibt, wandert mit oder wird sichtbar neu gefragt, nie geht sie still verloren**, sonst
// zählten Zinsen im Bericht doppelt. Kommt ein Weg dazu, gehört er in diese Liste:
//
//   Bearbeiten, Mehrfachbearbeitung, Beleg an eine vorhandene Position (Eingang: `patchCostItemIn`)   bleibt
//   Aufteilen auf Zeiträume, beim Anlegen und nachträglich (`writeCostItemParts`)                      alle Teile erben sie
//   Wechsel des Abrechnungszeitraums: verschieben, teilen, zusammenlegen (`rewriteCostItemFamily`)     wandert mit; widersprechen
//                                                                                                       sich Teile, lehnt er ab
//   „Aus dem Vorjahr übernehmen“, Rechnungssteller (`financingFrom`)                                    wandert mit, sonst fragt
//                                                                                                       die Seite (Kosten.vorjahr)
//   Umhängen in ein anderes Objekt                                                                      bleibt; ist es am Darlehen
//                                                                                                       nicht beteiligt, nennt es der Bericht
//   Rücksprung im Verlauf, Backup                                                                      kommt zurück (api-geldfluss-raten)
//   Neu aus Beleg, Betriebsstrom-Abzug                                                                 hat keine Vorlage; der Bericht
//                                                                                                       nennt sie nach der Beschreibung
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { costItemMark } from '../../shared/costBulk.ts'
import { cashRows } from '../../shared/cashFlow.ts'
import type { PropertyReturn } from '../../shared/propertyReturn.ts'
import type { BookingPreview, CostItem, HeatingPlant, ItemFinancing, LineDecision, Loan, Property } from '../../shared/types.ts'
import { assessmentOf, evaluate, RECHNUNGEN, type Server, withEnv, withOllama } from '../testing/api.ts'
import { newest, revert } from '../testing/revert.ts'

const NOW = { NKA_TEST_TODAY: '2027-02-05' }
const send = <T>(s: Server, method: string, url: string, body?: unknown) => s.api<T>(url, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
const SPAN = { serviceFrom: '2025-07-01', serviceTo: '2026-06-30', confirmTaxYear: true, confirmPaidOn: true, confirmServicePeriod: true }
async function setup(s: Server) {
  const [property] = await s.api<Property[]>('/api/properties')
  if (!property) return assert.fail('kein Objekt')
  const loan = await send<Loan>(s, 'POST', '/api/loans', { label: 'Bank', amountCents: 10_000_000, paidOutOn: '2020-01-01' })
  const other = await send<Loan>(s, 'POST', '/api/loans', { label: 'Zweites', amountCents: 10_000_000, paidOutOn: '2020-01-01' })
  const all = () => s.api<CostItem[]>(`/api/costItems?property=${property.id}`)
  // Die Beschreibung verrät nichts: Ohne Zuordnung wären es gewöhnliche Kosten
  const item = async (description: string, more: Record<string, unknown> = {}) => {
    const c = await send<CostItem>(s, 'POST', '/api/costItems', { year: 2026, category: 'Nicht umlagefähig', description, amountCents: 1_200_000, key: 'area', ...more })
    await assign(c.id)
    return c
  }
  const assign = (id: string, loanId = loan.id) => send(s, 'PUT', `/api/costItems/${id}/financing`, { decision: 'interest', loanId })
  const decisions = async (id = property.id) => new Map((await s.api<ItemFinancing[]>(`/api/item-financing?property=${id}`)).map((x) => [x.costItemId, x.loanId]))
  const named = async (text: string) => (await all()).filter((c) => c.description.startsWith(text))
  const assigned = async (text: string, count: number) => {
    const [items, saved] = [await named(text), await decisions()]
    assert.deepEqual(items.map((c) => saved.get(c.id) ?? 'verloren'), Array.from({ length: count }, () => loan.id), text)
    return items
  }
  const period = async (startMonth: number, changes: string[] = []) => {
    const rules = { startMonth, changes }
    const { token } = await send<{ token: string }>(s, 'POST', `/api/properties/${property.id}/period/preview`, { rules })
    return fetch(`${s.base}/api/properties/${property.id}/period`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ rules, answers: { groups: {}, overrides: {}, taxYears: {}, token, understood: true } }) })
  }
  return { property, loan, other, item, assign, decisions, named, assigned, period }
}

test('Bearbeiten, Aufteilen, Rücksprung und Umhängen behalten die Zuordnung', async () => {
  await withEnv(NOW, async (s) => {
    const { loan, item, assigned, decisions } = await setup(s)
    const edited = await item('Bearbeitet')
    await send(s, 'PUT', `/api/costItems/${edited.id}`, { amountCents: 5, note: 'geprüft' })
    await assigned('Bearbeitet', 1)

    const split = await item('Lastschrift')
    await send(s, 'PUT', `/api/costItems/${split.id}/split`, SPAN)
    const parts = await assigned('Lastschrift', 2)
    assert.equal(parts.reduce((a, c) => a + c.amountCents, 0), 1_200_000)
    await revert(s, (await newest(s)).id)
    await assigned('Lastschrift', 1)

    // Eine übernommene Rechnung, die gleich beim Anlegen geteilt wird
    await send(s, 'POST', '/api/costItems/split', { year: 2026, category: 'Nicht umlagefähig', description: 'Neu geteilt', amountCents: 900, key: 'area', ...SPAN, financingFrom: edited.id })
    await assigned('Neu geteilt', 2)

    const moved = await item('Umgehängt')
    const b = await send<Property>(s, 'POST', '/api/properties', { name: 'Haus B' })
    await send(s, 'PUT', `/api/costItems/${moved.id}`, { propertyId: b.id })
    assert.equal((await decisions(b.id)).get(moved.id), loan.id)
    const { cash } = await s.api<PropertyReturn>(`/api/property-return?property=${b.id}`)
    const row = cashRows([{ name: 'Haus B', years: cash }]).find((r) => r.year === 2026)
    assert.equal(row?.after?.otherCents, 1_200_000)
    assert.match(row?.notes.join(' ') ?? '', /12\.000,00 €, auf dieses Objekt entfällt/)
  })
})

test('Wechsel des Abrechnungszeitraums: zusammengelegte und neu geteilte Teile behalten sie, ein Widerspruch wird abgelehnt', async () => {
  await withEnv(NOW, async (s) => {
    const { other, item, assign, assigned, named, period, decisions } = await setup(s)
    const c = await item('Lastschrift')
    await send(s, 'PUT', `/api/costItems/${c.id}/split`, SPAN)
    // Nur der Teil, der wegfällt, ist zugeordnet: Der bleibende bekommt sie
    const [first] = await assigned('Lastschrift', 2)
    if (!first) return
    for (const part of await named('Lastschrift')) {
      await send(s, 'DELETE', `/api/costItems/${part.id}/financing`)
      const merged = await period(7)
      assert.equal(merged.status, 200, await merged.text())
      await assigned('Lastschrift', 1)
      await revert(s, (await newest(s)).id)
      await assign(part.id)
    }
    await assign(first.id, other.id)
    const refused = await period(7)
    assert.equal(refused.status, 409)
    assert.match(await refused.text(), /verschieden zugeordnet.*Gespeichert wurde nichts/)
    assert.equal((await decisions()).size, 2)
    await assign(first.id)
    assert.equal((await period(7)).status, 200)
    await assigned('Lastschrift', 1)
    assert.equal((await period(1)).status, 200)
    await assigned('Lastschrift', 2)
  })
})

// Ein stehen bleibender Teil je Jahr nimmt den wegfallenden seines Jahres auf: Beide bekommen die Zuordnung, nicht nur der erste
test('Zusammenlegen auf mehrere stehende Teile: Jeder bekommt die Zuordnung der Rechnung', async () => {
  await withEnv(NOW, async (s) => {
    const { item, named, period, assigned } = await setup(s)
    const short = await period(1, ['2024-05', '2025-01', '2025-05', '2026-01'])
    assert.equal(short.status, 200, await short.text())
    const c = await item('Lastschrift', { year: undefined, period: '2024-01' })
    await send(s, 'PUT', `/api/costItems/${c.id}/split`, { ...SPAN, serviceFrom: '2024-01-01', serviceTo: '2025-12-31' })
    const parts = await assigned('Lastschrift', 4)
    const standing = parts.filter((x) => x.period.endsWith('-01'))
    assert.equal(standing.length, 2)
    for (const x of standing) await send(s, 'DELETE', `/api/costItems/${x.id}/financing`)
    const long = await period(1)
    assert.equal(long.status, 200, await long.text())
    await assigned('Lastschrift', 2)
    assert.deepEqual((await named('Lastschrift')).map((x) => x.id).sort(), standing.map((x) => x.id).sort(), 'die stehenden Teile bleiben')
  })
})

test('Teile verschieden zugeordnet, Wechsel mit gleicher Zahl der Teile: abgelehnt, weil Beträge die Zuordnung wechseln würden', async () => {
  await withEnv(NOW, async (s) => {
    const { other, item, assign, assigned, named, period, decisions } = await setup(s)
    const c = await item('Lastschrift')
    await send(s, 'PUT', `/api/costItems/${c.id}/split`, { ...SPAN, serviceFrom: '2025-11-01', serviceTo: '2026-08-31' })
    const [first] = await assigned('Lastschrift', 2)
    if (!first) return
    const state = async () => ({ parts: (await named('Lastschrift')).map((x) => [x.id, x.period, x.amountCents]), saved: [...await decisions()].sort() })
    await assign(first.id, other.id)
    const before = await state()
    const refused = await period(7)
    assert.equal(refused.status, 409)
    assert.match(await refused.text(), /verschieden zugeordnet.*Gespeichert wurde nichts/)
    assert.deepEqual(await state(), before)
    // Ändert der Wechsel an den Teilen nichts, stört der Widerspruch nicht
    const later = await period(1, ['2027-05'])
    assert.equal(later.status, 200, await later.text())
    assert.deepEqual(await state(), before)
    // Ohne Widerspruch geht derselbe Wechsel
    await assign(first.id)
    const done = await period(7)
    assert.equal(done.status, 200, await done.text())
    await assigned('Lastschrift', 2)
  })
})

test('Mehrfachbearbeitung und Wechsel der Heizperiode behalten die Zuordnung', async () => {
  await withEnv(NOW, async (s) => {
    const { property, item, assigned } = await setup(s)
    const picked = [await item('Gemeinsam 1', { category: 'Grundsteuer' }), await item('Gemeinsam 2', { category: 'Grundsteuer' })]
    const changed = await send<CostItem[]>(s, 'PUT', '/api/cost-items/bulk', { items: picked.map((c) => ({ id: c.id, mark: costItemMark(c) })), change: { key: 'units' } })
    assert.deepEqual(changed.map((c) => c.key), ['units', 'units'])
    await assigned('Gemeinsam', 2)

    const { plant } = await send<{ plant: HeatingPlant }>(s, 'POST', '/api/heating-plants', { energy: 'gas', method: 'manual', propertyId: property.id })
    const heating = await item('Wärme', { category: 'Heizung und Warmwasser', heatingPlantId: plant.id })
    const rules = { startMonth: 5, changes: [] }
    const { token } = await send<{ token: string }>(s, 'POST', `/api/heating-plants/${plant.id}/period/preview`, { rules })
    await send(s, 'PUT', `/api/heating-plants/${plant.id}/period`, { rules, answers: { understood: true, token } })
    const [moved] = await assigned('Wärme', 1)
    assert.deepEqual([moved?.id, moved?.period], [heating.id, '2025-05'], 'die Position ist umgezogen')
  })
})

test('Beleg an eine vorhandene Position gebucht: Die Zuordnung bleibt', async () => {
  await withOllama(async (s) => {
    const { item, assigned } = await setup(s)
    const c = await item('Wasser 2026', { category: 'Wasser/Abwasser' })
    const a = assessmentOf(await evaluate(s, 'WASSER'))
    const decisions: LineDecision[] = [{ idx: 0, action: 'link', costItemId: c.id }, { idx: 1, action: 'link', costItemId: c.id }]
    const { token } = await send<BookingPreview>(s, 'POST', `/api/assessments/${a.id}/plan`, { decisions })
    await send(s, 'POST', `/api/assessments/${a.id}/book`, { decisions, token })
    const [booked] = await assigned('Wasser 2026', 1)
    assert.deepEqual([booked?.id, booked?.amountCents, booked?.invoiceFile], [c.id, 150_000, a.file], 'gebucht')
  }, { invoices: RECHNUNGEN })
})
