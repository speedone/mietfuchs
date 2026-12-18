// Aufrechnung eines Guthabens gegen offene Grundmiete im Anschreiben (#1013), über die Routen: Wahl je Mieter, Einfrieren
// mit dem Abschluss, gebundene Buchungen mit dem Versanddatum, Wegfall mit Versanddatum und Wiederöffnen, Rückfrage, wenn
// ein Monat inzwischen bezahlt ist, und die Gegenprobe in offenen Posten und Mietkonto.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Payment, PaymentListItem, RentStatementView, Settlement, SettlementClaims, StatementLetter, Tenancy, TenancyLetter, Unit } from '../../shared/types.ts'
import { withEnv, type Server } from '../testing/api.ts'

const json = (s: Server, method: string, url: string, body?: unknown) =>
  fetch(`${s.base}${url}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })

// Ein Mieter seit 2025 mit 700 € Kaltmiete und 150 € Vorauszahlung, 2025 alles bezahlt; 1.200 € Grundsteuer ergeben bei
// 1.800 € Vorauszahlungen 600 € Guthaben. 2026 zahlt er im Januar und Februar nur die Vorauszahlung: Je 700 € Grundmiete offen.
async function stock(s: Server, costCents = 120000): Promise<{ tenancy: Tenancy, propertyId: string }> {
  const unit = await s.api<Unit>('/api/units', { method: 'POST', body: JSON.stringify({ name: 'EG', areaM2: 80, participates: true }) })
  const tenancy = await s.api<Tenancy>('/api/tenancies', {
    method: 'POST',
    body: JSON.stringify({ unitId: unit.id, tenantName: 'Mieter EG', persons: 1, start: '2025-01-01', end: null,
      prepayments: [{ from: '2025-01', monthlyCents: 15000 }], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 70000 }] }),
  })
  for (let m = 1; m <= 12; m++) {
    await s.api('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: tenancy.id, date: `2025-${String(m).padStart(2, '0')}-02`, amountCents: 85000 }) })
  }
  for (const date of ['2026-01-02', '2026-02-02']) await s.api('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: tenancy.id, date, amountCents: 15000 }) })
  await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer 2025', amountCents: costCents, key: 'area' }) })
  const propertyId = (await s.api<{ id: string }[]>('/api/properties'))[0]?.id ?? assert.fail('kein Objekt')
  return { tenancy, propertyId }
}
const letterOf = (st: Settlement, tenancyId: string): StatementLetter => st.letters?.[tenancyId] ?? assert.fail(`kein Anschreiben für ${tenancyId}`)
const offsetPayments = async (s: Server): Promise<PaymentListItem[]> => (await s.api<PaymentListItem[]>('/api/payments')).filter((p) => p.fromOffset === true)
const short = (p: Payment) => [p.date, p.amountCents, p.kind, p.designatedMonth ?? null, p.designatedComponent ?? null, p.designatedSettlement ?? null]
const openRent = async (s: Server, tenancyId: string): Promise<number> => (await s.api<RentStatementView>(`/api/rentledger/2026/statement/${tenancyId}`)).reminder.totalCents
const claimOf = async (s: Server, tenancyId: string) => (await s.api<SettlementClaims>('/api/settlement-claims')).claims.find((c) => c.tenancyId === tenancyId) ?? assert.fail('Posten fehlt')

test('#1013: Wahl, Einfrieren, Buchung mit dem Versanddatum, Wegfall und Gegenprobe', () => withEnv({ NKA_TEST_TODAY: '2026-02-25' }, async (s) => {
  const { tenancy, propertyId } = await stock(s)
  // Ohne Wahl wie bisher: das Guthaben steht im Baustein `credit`, keine Aufrechnung.
  const before = await s.api<Settlement>('/api/settlement/2025')
  assert.equal(letterOf(before, tenancy.id).offset, undefined)
  assert.equal(before.statements[0]?.balanceCents, 60000)

  assert.equal((await json(s, 'PUT', `/api/settlement/2025/letters/${tenancy.id}`, { texts: {}, offset: 'ja' })).status, 400, 'nur true oder false')
  assert.equal((await json(s, 'PUT', `/api/settlement/2025/letters/${tenancy.id}`, { texts: {}, offset: true })).status, 200)
  assert.deepEqual(await s.api<Record<string, TenancyLetter>>('/api/settlement/2025/letters'), { [tenancy.id]: { texts: {}, adjustment: null, offset: true } })
  // Eine spätere Änderung der Texte lässt die Wahl stehen.
  assert.equal((await json(s, 'PUT', `/api/settlement/2025/letters/${tenancy.id}`, { texts: { greeting: 'Viele Grüße' } })).status, 200)
  const open = await s.api<Settlement>('/api/settlement/2025')
  assert.deepEqual(letterOf(open, tenancy.id).offset, { months: [{ month: '2026-01', cents: 60000 }], cents: 60000, creditCents: 60000, openAfterCents: 80000 })

  const rentBefore = await openRent(s, tenancy.id)
  assert.equal(rentBefore, 140000)
  // Abschließen ohne Versanddatum: eingefroren, noch keine Buchung.
  assert.equal((await json(s, 'POST', '/api/settlement/2025/close', {})).status, 201)
  assert.deepEqual(letterOf(await s.api<Settlement>('/api/settlement/2025'), tenancy.id).offset?.cents, 60000)
  assert.deepEqual(await offsetPayments(s), [])
  // Die Wahl lässt sich am eingefrorenen Anschreiben nicht mehr ändern.
  assert.equal((await json(s, 'PUT', `/api/settlement/2025/letters/${tenancy.id}`, { texts: {}, offset: false })).status, 409)

  // Mit dem Versanddatum entstehen beide Buchungen: Miete Januar (nur Grundmiete) und die Auszahlung des Guthabens.
  assert.equal((await json(s, 'PUT', '/api/settlement/2025/close', { sentAt: '2026-02-24' })).status, 200)
  const booked = await offsetPayments(s)
  assert.deepEqual(booked.map(short).sort(), [
    ['2026-02-24', -60000, 'settlement', null, null, `objekt:${propertyId}|2025-01`],
    ['2026-02-24', 60000, 'rent', '2026-01', 'baseRent', null],
  ].sort())
  assert.equal(booked.reduce((a, p) => a + p.amountCents, 0), 0, 'Summe 0: kein Geld fließt')
  assert.equal(await openRent(s, tenancy.id), rentBefore - 60000, 'der Rückstand sinkt genau um den Betrag')
  assert.equal((await claimOf(s, tenancy.id)).openCents, 0, 'das Guthaben ist ausgeglichen')
  // Auszug des Mietkontos: Der Januar ist um genau diesen Betrag getilgt, die Vorauszahlung bleibt gezahlt.
  const statement = (await s.api<RentStatementView>(`/api/rentledger/2026/statement/${tenancy.id}`)).statement
  assert.deepEqual(statement.open.map((o) => [o.month, o.openCents]), [['2026-01', 10000], ['2026-02', 70000]])

  // Gebunden: Betrag, Datum, Art und Löschen gehen nur über das Versanddatum.
  const rent = booked.find((p) => p.kind === 'rent') ?? assert.fail('Miete fehlt')
  const changed = await json(s, 'PUT', `/api/payments/${rent.id}`, { ...rent, amountCents: 50000 })
  assert.equal(changed.status, 409)
  assert.match(((await changed.json()) as { error: string }).error, /Aufrechnung im Anschreiben/)
  assert.equal((await json(s, 'DELETE', `/api/payments/${rent.id}`)).status, 409)
  assert.equal((await json(s, 'PUT', `/api/payments/${rent.id}`, { note: 'Notiz' })).status, 200, 'die Notiz bleibt frei')
  // Die Verschmelzung behält, dass die Miete nur die Grundmiete tilgt (die Spalte kommt nie aus dem Rumpf).
  assert.equal((await s.api<Payment[]>('/api/payments')).find((p) => p.id === rent.id)?.designatedComponent, 'baseRent')

  // Versanddatum geändert: dieselben Buchungen mit dem neuen Tag, nicht doppelt.
  assert.equal((await json(s, 'PUT', '/api/settlement/2025/close', { sentAt: '2026-02-25' })).status, 200)
  assert.deepEqual((await offsetPayments(s)).map((p) => [p.date, p.amountCents]).sort(), [['2026-02-25', -60000], ['2026-02-25', 60000]])
  // Versanddatum entfernt: beide fallen weg, alles wie vorher.
  assert.equal((await json(s, 'PUT', '/api/settlement/2025/close', { sentAt: null })).status, 200)
  assert.deepEqual(await offsetPayments(s), [])
  assert.equal(await openRent(s, tenancy.id), rentBefore)
  assert.equal((await claimOf(s, tenancy.id)).openCents, -60000)

  // Wieder gesetzt und dann wieder geöffnet: Auch das nimmt beide weg.
  assert.equal((await json(s, 'PUT', '/api/settlement/2025/close', { sentAt: '2026-02-24' })).status, 200)
  assert.equal((await offsetPayments(s)).length, 2)
  assert.equal((await json(s, 'DELETE', '/api/settlement/2025/close')).status, 200)
  assert.deepEqual(await offsetPayments(s), [])
  assert.equal(await openRent(s, tenancy.id), rentBefore)
}))

test('#1013: Abschluss mit Versanddatum bucht sofort; ist ein Monat inzwischen bezahlt, fragt das Versanddatum nach', () => withEnv({ NKA_TEST_TODAY: '2026-02-25' }, async (s) => {
  const { tenancy } = await stock(s)
  assert.equal((await json(s, 'PUT', `/api/settlement/2025/letters/${tenancy.id}`, { texts: {}, offset: true })).status, 200)
  assert.equal((await json(s, 'POST', '/api/settlement/2025/close', { sentAt: '2026-02-24' })).status, 201)
  assert.equal((await offsetPayments(s)).length, 2)
  assert.equal((await json(s, 'PUT', '/api/settlement/2025/close', { sentAt: null })).status, 200)

  // Der Mieter zahlt die Januarmiete inzwischen selbst.
  await s.api('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: tenancy.id, date: '2026-02-25', amountCents: 70000, designatedMonth: '2026-01' }) })
  const asked = await json(s, 'PUT', '/api/settlement/2025/close', { sentAt: '2026-02-25' })
  assert.equal(asked.status, 409)
  const body = await asked.json() as { error: string, offsetChanged?: { tenancyId: string, tenantName: string, months: { month: string, frozenCents: number, openCents: number }[] }[] }
  assert.deepEqual(body.offsetChanged, [{ tenancyId: tenancy.id, tenantName: 'Mieter EG', months: [{ month: '2026-01', frozenCents: 60000, openCents: 0 }] }])
  assert.match(body.error, /Januar 2026/)
  // Nichts geschrieben: kein Versanddatum, keine Buchung.
  assert.equal((await s.api<Settlement & { closed?: { sentAt: string | null } }>('/api/settlement/2025')).closed?.sentAt, null)
  assert.deepEqual(await offsetPayments(s), [])
  // Bestätigt: gebucht wird nur, was noch offen ist (hier nichts); das Guthaben bleibt auszuzahlen.
  assert.equal((await json(s, 'PUT', '/api/settlement/2025/close', { sentAt: '2026-02-25', confirmOffset: true })).status, 200)
  assert.deepEqual(await offsetPayments(s), [])
  assert.equal((await claimOf(s, tenancy.id)).openCents, -60000)
}))

test('#1013: nicht wählbar in der getrennten Heizkostenabrechnung und ohne Guthaben ohne Wirkung', () => withEnv({ NKA_TEST_TODAY: '2026-02-25' }, async (s) => {
  const { tenancy } = await stock(s)
  // Mehr Kosten: Nachzahlung statt Guthaben. Die Wahl bleibt gespeichert, aber das Anschreiben rechnet nichts auf.
  await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-01', category: 'Müllabfuhr', description: 'Müll', amountCents: 100000, key: 'area' }) })
  assert.equal((await json(s, 'PUT', `/api/settlement/2025/letters/${tenancy.id}`, { texts: {}, offset: true })).status, 200)
  assert.equal(letterOf(await s.api<Settlement>('/api/settlement/2025'), tenancy.id).offset, undefined)
  assert.equal((await json(s, 'POST', '/api/settlement/2025/close', { sentAt: '2026-02-24' })).status, 201)
  assert.deepEqual(await offsetPayments(s), [])
  assert.equal((await json(s, 'PUT', `/api/heating-settlement/x/2025/letters/${tenancy.id}`, { texts: {}, offset: true })).status, 400)
}))

// Durchsicht M1: gemessen wird am Versanddatum, mit den Zahlungen bis zu diesem Tag und ohne die eigenen Buchungen.
test('#1013 M1: Tippfehler im Versanddatum nach einer späteren Zahlung fragt nicht und behält die Aufrechnung', () => withEnv({ NKA_TEST_TODAY: '2026-03-10' }, async (s) => {
  const { tenancy } = await stock(s)
  assert.equal((await json(s, 'PUT', `/api/settlement/2025/letters/${tenancy.id}`, { texts: {}, offset: true })).status, 200)
  assert.equal((await json(s, 'POST', '/api/settlement/2025/close', { sentAt: '2026-02-24' })).status, 201)
  // Nach dem Versand zahlt der Mieter 700 € ohne Verwendungszweck.
  await s.api('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: tenancy.id, date: '2026-03-05', amountCents: 70000 }) })
  const corrected = await json(s, 'PUT', '/api/settlement/2025/close', { sentAt: '2026-02-23' })
  assert.equal(corrected.status, 200, await corrected.text())
  assert.deepEqual((await offsetPayments(s)).map(short).sort(), [
    ['2026-02-23', -60000, 'settlement', null, null, (await offsetPayments(s)).find((p) => p.kind === 'settlement')?.designatedSettlement ?? null],
    ['2026-02-23', 60000, 'rent', '2026-01', 'baseRent', null],
  ].sort())
  assert.equal((await claimOf(s, tenancy.id)).openCents, 0)
}))

test('#1013 M1: Versanddatum nachgetragen, nachdem der Mieter die Miete später selbst gezahlt hat', () => withEnv({ NKA_TEST_TODAY: '2026-03-10' }, async (s) => {
  const { tenancy } = await stock(s)
  assert.equal((await json(s, 'PUT', `/api/settlement/2025/letters/${tenancy.id}`, { texts: {}, offset: true })).status, 200)
  assert.equal((await json(s, 'POST', '/api/settlement/2025/close', {})).status, 201)
  // Nach dem Versand (24.02.) zahlt der Mieter den Januar selbst; das Versanddatum kommt erst danach in Mietfuchs.
  await s.api('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: tenancy.id, date: '2026-03-05', amountCents: 70000, designatedMonth: '2026-01' }) })
  const sent = await json(s, 'PUT', '/api/settlement/2025/close', { sentAt: '2026-02-24' })
  assert.equal(sent.status, 200, await sent.text())
  assert.deepEqual((await offsetPayments(s)).map((p) => [p.date, p.amountCents, p.designatedMonth ?? null]).sort(), [['2026-02-24', -60000, null], ['2026-02-24', 60000, '2026-01']].sort())
}))

// Durchsicht S3: Fällig heißt fällig am Versanddatum, nicht am Tag des Abschlusses.
test('#1013 S3: ein Monat, der am Versanddatum noch nicht fällig war, wird nicht gebucht und fragt nach', () => withEnv({ NKA_TEST_TODAY: '2026-03-10' }, async (s) => {
  const { tenancy } = await stock(s, 20000)
  assert.equal((await json(s, 'PUT', `/api/settlement/2025/letters/${tenancy.id}`, { texts: {}, offset: true })).status, 200)
  assert.deepEqual(letterOf(await s.api<Settlement>('/api/settlement/2025'), tenancy.id).offset?.months, [{ month: '2026-01', cents: 70000 }, { month: '2026-02', cents: 70000 }])
  assert.equal((await json(s, 'POST', '/api/settlement/2025/close', {})).status, 201)
  const asked = await json(s, 'PUT', '/api/settlement/2025/close', { sentAt: '2026-02-02' })
  assert.equal(asked.status, 409)
  const body = await asked.json() as { offsetChanged?: { months: { month: string, openCents: number }[] }[] }
  assert.deepEqual(body.offsetChanged?.[0]?.months.map((m) => [m.month, m.openCents]), [['2026-02', 0]])
  assert.equal((await json(s, 'PUT', '/api/settlement/2025/close', { sentAt: '2026-02-02', confirmOffset: true })).status, 200)
  assert.deepEqual((await offsetPayments(s)).map((p) => [p.amountCents, p.designatedMonth ?? null]).sort(), [[-70000, null], [70000, '2026-01']].sort())
}))

// Durchsicht S1: Das Guthaben, das am Versanddatum schon ausgezahlt war, rechnet nicht mehr auf.
test('#1013 S1: die Auszahlungsseite ist auf das am Versanddatum offene Guthaben begrenzt und fragt nach', () => withEnv({ NKA_TEST_TODAY: '2026-03-10' }, async (s) => {
  const { tenancy, propertyId } = await stock(s)
  assert.equal((await json(s, 'PUT', `/api/settlement/2025/letters/${tenancy.id}`, { texts: {}, offset: true })).status, 200)
  assert.equal((await json(s, 'POST', '/api/settlement/2025/close', {})).status, 201)
  // 200 € des Guthabens sind schon ausgezahlt.
  await s.api('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: tenancy.id, date: '2026-02-10', amountCents: -20000, kind: 'settlement', designatedSettlement: `objekt:${propertyId}|2025-01` }) })
  const asked = await json(s, 'PUT', '/api/settlement/2025/close', { sentAt: '2026-02-24' })
  assert.equal(asked.status, 409)
  const body = await asked.json() as { error: string, offsetChanged?: { credit?: { frozenCents: number, openCents: number } }[] }
  assert.deepEqual(body.offsetChanged?.[0]?.credit, { frozenCents: 60000, openCents: 40000 })
  assert.match(body.error, /Guthaben im Brief 600,00\s€, am Versanddatum noch offen 400,00\s€/)
  assert.doesNotMatch(body.error, /öffnen Sie die Abrechnung wieder/)
  assert.equal((await json(s, 'PUT', '/api/settlement/2025/close', { sentAt: '2026-02-24', confirmOffset: true })).status, 200)
  assert.deepEqual((await offsetPayments(s)).map((p) => p.amountCents).sort((a, b) => a - b), [-40000, 40000])
  assert.equal((await claimOf(s, tenancy.id)).openCents, 0)
}))
