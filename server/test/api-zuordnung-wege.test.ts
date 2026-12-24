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
import { cashRows } from '../../shared/cashFlow.ts'
import type { PropertyReturn } from '../../shared/propertyReturn.ts'
import type { CostItem, ItemFinancing, Loan, Property } from '../../shared/types.ts'
import { type Server, withEnv } from '../testing/api.ts'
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
  const period = async (startMonth: number) => {
    const rules = { startMonth, changes: [] }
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
