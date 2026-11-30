// Ergebnis der abgeschlossenen Abrechnung als offener Posten (#763) über die Route `GET /api/settlement-claims`:
// Nachzahlung und Guthaben je Mietverhältnis, auch ausgezogen, Teilzahlung, Löschen, Wiederöffnen und neuer Abschluss.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Payment, SettlementClaims, Tenancy, Unit } from '../../shared/types.ts'
import { withEnv, type Server } from '../testing/api.ts'

const json = (s: Server, method: string, url: string, body?: unknown) =>
  fetch(`${s.base}${url}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })

async function tenancy(s: Server, name: string, over: Record<string, unknown> = {}): Promise<Tenancy> {
  const unit = await s.api<Unit>('/api/units', { method: 'POST', body: JSON.stringify({ name, areaM2: 80, participates: true }) })
  return s.api<Tenancy>('/api/tenancies', {
    method: 'POST',
    body: JSON.stringify({ unitId: unit.id, tenantName: `Mieter ${name}`, persons: 1, start: '2025-01-01', end: null,
      prepayments: [{ from: '2025-01', monthlyCents: 15000 }], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 70000 }], ...over }),
  })
}
const close = async (s: Server, sentAt: string) => {
  const closed = await json(s, 'POST', '/api/settlement/2025-01/close', {})
  assert.equal(closed.status, 201, await closed.clone().text())
  assert.equal((await json(s, 'PUT', '/api/settlement/2025-01/close', { sentAt })).status, 200)
}
const claims = (s: Server) => s.api<SettlementClaims>('/api/settlement-claims')
const row = (c: SettlementClaims) => c.claims.map((x) => [x.tenantName, x.label, x.dueCents, x.openCents, x.payments.map((p) => p.cents)])
const pay = (s: Server, tenancyId: string, date: string, amountCents: number) =>
  s.api<Payment>('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId, date, amountCents, kind: 'settlement' }) })

test('#763: Nachzahlung und Guthaben als offener Posten, Teilzahlung, Löschen, Wiederöffnen, neuer Abschluss', () => withEnv({ NKA_TEST_TODAY: '2026-05-15' }, async (s) => {
  // Zwei Mieter mit je 1.800 € Vorauszahlung; einer zieht Mitte des Jahres aus (900 €).
  const a = await tenancy(s, 'EG')
  const b = await tenancy(s, 'OG', { end: '2025-06-30' })
  assert.deepEqual((await claims(s)).claims, [], 'nichts abgeschlossen: nichts Neues')
  // 4.200 € Grundsteuer nach Fläche, je Wohnung 2.100 € übers Jahr: EG 300 € Nachzahlung, OG anteilig 1.050 € gegen 900 €.
  await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer 2025', amountCents: 420000, key: 'area' }) })
  // Die Live-Berechnung allein ergibt keinen Posten.
  assert.deepEqual((await claims(s)).claims, [])
  await close(s, '2026-02-20')
  const first = await claims(s)
  const eg = first.claims.find((c) => c.tenancyId === a.id) ?? assert.fail('Posten EG fehlt')
  const og = first.claims.find((c) => c.tenancyId === b.id) ?? assert.fail('Posten des Ausgezogenen fehlt')
  assert.ok(eg.dueCents > 0 && eg.openCents === eg.dueCents, 'Nachzahlung offen')
  assert.equal(og.tenancyEnd, '2025-06-30', 'ausgezogen, trotzdem da')

  const p1 = await pay(s, a.id, '2026-03-10', 10000)
  const partial = (await claims(s)).claims.find((c) => c.tenancyId === a.id)
  assert.deepEqual([partial?.openCents, partial?.payments.map((p) => p.cents)], [eg.dueCents - 10000, [10000]], 'Teilzahlung')

  // Eine Miete zählt nie.
  await s.api('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: a.id, date: '2026-03-11', amountCents: 10000 }) })
  assert.equal((await claims(s)).claims.find((c) => c.tenancyId === a.id)?.openCents, eg.dueCents - 10000)

  // Löschen stellt den Rest wieder her.
  assert.equal((await json(s, 'DELETE', `/api/payments/${p1.id}`)).status, 200)
  assert.equal((await claims(s)).claims.find((c) => c.tenancyId === a.id)?.openCents, eg.dueCents)
  const p2 = await pay(s, a.id, '2026-03-12', 10000)

  // Wieder geöffnet: kein Posten mehr, die Zahlung steht als nicht zugeordnet da und zählt nicht doppelt.
  assert.equal((await json(s, 'DELETE', '/api/settlement/2025-01/close')).status, 200)
  const reopened = await claims(s)
  assert.deepEqual(reopened.claims, [])
  assert.deepEqual(reopened.unassigned.map((u) => [u.paymentId, u.cents, u.tenantName]), [[p2.id, 10000, 'Mieter EG']])

  // Mit höheren Kosten neu abgeschlossen: Dieselbe Zahlung rechnet gegen das neue Ergebnis.
  await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-01', category: 'Müllabfuhr', description: 'Müll', amountCents: 20000, key: 'area' }) })
  await close(s, '2026-03-20')
  const again = await claims(s)
  const eg2 = again.claims.find((c) => c.tenancyId === a.id) ?? assert.fail('Posten EG fehlt')
  assert.ok(eg2.dueCents > eg.dueCents)
  assert.equal(eg2.openCents, eg2.dueCents - 10000)
  assert.deepEqual(again.unassigned, [])
  // Der Rest bezahlt: beglichen.
  await pay(s, a.id, '2026-04-01', eg2.openCents)
  assert.equal((await claims(s)).claims.find((c) => c.tenancyId === a.id)?.openCents, 0)
  assert.equal(row(await claims(s)).length, 2)
}))

test('#763: Guthaben ausgezahlt (negative Zahlung) ist beglichen; Vorzeichen nie vertauscht', () => withEnv({ NKA_TEST_TODAY: '2026-05-15' }, async (s) => {
  const a = await tenancy(s, 'EG')
  await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer 2025', amountCents: 120000, key: 'area' }) })
  await close(s, '2026-02-20')
  const credit = (await claims(s)).claims[0] ?? assert.fail('Posten fehlt')
  assert.equal(credit.dueCents, -60000, 'Guthaben 600 €')
  await pay(s, a.id, '2026-03-01', 25000)
  assert.equal((await claims(s)).claims[0]?.openCents, -60000, 'eine Zahlung des Mieters mindert kein Guthaben')
  await pay(s, a.id, '2026-03-02', -60000)
  assert.equal((await claims(s)).claims[0]?.openCents, 0)
}))

// Nachprüfung (a): Eine Bestimmung für eine Abrechnung, in der das Mietverhältnis kein Ergebnis hat, wäre sofort veraltet.
test('#763: Für Abrechnung lehnt eine Abrechnung ab, in der das Mietverhältnis kein Ergebnis hat', () => withEnv({ NKA_TEST_TODAY: '2026-05-15' }, async (s) => {
  await tenancy(s, 'EG')
  const later = await tenancy(s, 'OG', { start: '2026-01-01', prepayments: [{ from: '2026-01', monthlyCents: 15000 }], baseRents: [{ from: '2026-01', monthlyCents: 70000 }] })
  await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer 2025', amountCents: 210000, key: 'area' }) })
  await close(s, '2026-02-20')
  const d = (await claims(s)).claims[0]?.designation ?? assert.fail('Posten fehlt')
  const res = await json(s, 'POST', '/api/payments', { tenancyId: later.id, date: '2026-03-01', amountCents: 1000, kind: 'settlement', designatedSettlement: d })
  assert.equal(res.status, 400)
  assert.match(((await res.json()) as { error: string }).error, /kein Ergebnis/)
}))
