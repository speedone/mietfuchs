// Gemeinsamer Bestand der Tests zum Versand je Mieter (#699) und zu den Einwendungen (#1016)
import assert from 'node:assert/strict'
import type { HeatingPlant, Property, Tenancy, Unit } from '../../shared/types.ts'
import type { Server } from './api.ts'

export const json = (s: Server, method: string, url: string, body?: unknown) =>
  fetch(`${s.base}${url}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
export const post = <T>(s: Server, url: string, body: unknown) => s.api<T>(url, { method: 'POST', body: JSON.stringify(body) })
export const ok = async (res: Response, status = 200) => assert.equal(res.status, status, await res.clone().text())

// Gasheizung vom Messdienst, Heizperiode Mai bis April, getrennt abgerechnet (wie api-abschluss.test.ts).
// `over`: weitere Angaben zur Anlage, etwa Name und versorgte Wohnungen.
export async function separatePlant(s: Server, over: object = {}): Promise<HeatingPlant> {
  const { plant } = await post<{ plant: HeatingPlant }>(s, '/api/heating-plants', { energy: 'gas', method: 'service', ...over })
  const url = `/api/heating-plants/${plant.id}`
  const rules = { startMonth: 5, changes: [] }
  const { token } = await post<{ token: string }>(s, `${url}/period/preview`, { rules })
  await ok(await json(s, 'PUT', `${url}/period`, { rules, answers: { understood: true, token } }))
  const wanted = { separate: true, month: '2025-05' }
  const preview = await post<{ token: string; steps: { tenancyId: string; rows: { from: string }[] }[] }>(s, `${url}/separate/preview`, wanted)
  const steps = Object.fromEntries(preview.steps.map((st) => [st.tenancyId, Object.fromEntries(st.rows.map((r) => [r.from, 2000]))]))
  await ok(await json(s, 'PUT', `${url}/separate`, { ...wanted, answers: { understood: true, steps, token: preview.token } }))
  await post(s, '/api/costItems', { period: '2025-05', category: 'Heizung und Warmwasser', description: 'Messdienst', amountCents: 150000, key: 'area', heatingPlantId: plant.id, taxYear: 2026, ...(plant.units ? { participantUnitIds: plant.units.map((u) => u.unitId) } : {}) })
  return plant
}
// Zwei Wohnungen: Adler (EG) wohnt weiter, Berger (OG) ist ausgezogen.
export async function house(s: Server) {
  const eg = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 50, participates: true })
  const og = await post<Unit>(s, '/api/units', { name: 'OG', areaM2: 50, participates: true })
  const base = { persons: 1, start: '2025-01-01', prepayments: [{ from: '2025-01', monthlyCents: 5000 }], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 50000 }] }
  const a = await post<Tenancy>(s, '/api/tenancies', { ...base, unitId: eg.id, tenantName: 'Adler', end: null })
  const b = await post<Tenancy>(s, '/api/tenancies', { ...base, unitId: og.id, tenantName: 'Berger', end: '2025-12-31' })
  await post(s, '/api/costItems', { period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 200000, key: 'area' })
  const propertyId = (await s.api<Property[]>('/api/properties'))[0]?.id ?? assert.fail('kein Objekt')
  return { a, b, eg, og, propertyId }
}
