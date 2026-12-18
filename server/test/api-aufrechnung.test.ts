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
  // Durchsicht S4a: ohne die Bestätigung zu Bürgergeld und Sozialhilfe keine Wahl (§ 394 BGB, BGH IX ZR 310/12).
  const unconfirmed = await json(s, 'PUT', `/api/settlement/2025/letters/${tenancy.id}`, { texts: {}, offset: true })
  assert.equal(unconfirmed.status, 400)
  assert.match(((await unconfirmed.json()) as { error: string }).error, /IX ZR 310\/12/)
  assert.deepEqual(await s.api<Record<string, TenancyLetter>>('/api/settlement/2025/letters'), {})
  assert.equal((await json(s, 'PUT', `/api/settlement/2025/letters/${tenancy.id}`, { texts: {}, offset: true, offsetBenefitsConfirmed: true })).status, 200)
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
  assert.equal((await json(s, 'PUT', `/api/settlement/2025/letters/${tenancy.id}`, { texts: {}, offset: true, offsetBenefitsConfirmed: true })).status, 200)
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
  assert.equal((await json(s, 'PUT', `/api/settlement/2025/letters/${tenancy.id}`, { texts: {}, offset: true, offsetBenefitsConfirmed: true })).status, 200)
  assert.equal(letterOf(await s.api<Settlement>('/api/settlement/2025'), tenancy.id).offset, undefined)
  assert.equal((await json(s, 'POST', '/api/settlement/2025/close', { sentAt: '2026-02-24' })).status, 201)
  assert.deepEqual(await offsetPayments(s), [])
  assert.equal((await json(s, 'PUT', `/api/heating-settlement/x/2025/letters/${tenancy.id}`, { texts: {}, offset: true, offsetBenefitsConfirmed: true })).status, 400)
}))

// Durchsicht M1: gemessen wird am Versanddatum, mit den Zahlungen bis zu diesem Tag und ohne die eigenen Buchungen.
test('#1013 M1: Tippfehler im Versanddatum nach einer späteren Zahlung fragt nicht und behält die Aufrechnung', () => withEnv({ NKA_TEST_TODAY: '2026-03-10' }, async (s) => {
  const { tenancy } = await stock(s)
  assert.equal((await json(s, 'PUT', `/api/settlement/2025/letters/${tenancy.id}`, { texts: {}, offset: true, offsetBenefitsConfirmed: true })).status, 200)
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
  assert.equal((await json(s, 'PUT', `/api/settlement/2025/letters/${tenancy.id}`, { texts: {}, offset: true, offsetBenefitsConfirmed: true })).status, 200)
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
  assert.equal((await json(s, 'PUT', `/api/settlement/2025/letters/${tenancy.id}`, { texts: {}, offset: true, offsetBenefitsConfirmed: true })).status, 200)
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
  assert.equal((await json(s, 'PUT', `/api/settlement/2025/letters/${tenancy.id}`, { texts: {}, offset: true, offsetBenefitsConfirmed: true })).status, 200)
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

// Durchsicht S2: Wird ein Monat nach dem Buchen der Aufrechnung als vorher bezahlt erfasst, geht die Aufrechnung für ihn
// ins Leere; das Mietkonto nennt es mit Betrag, und die Buchung tilgt keine Vorauszahlung.
test('#1013 S2: eine Aufrechnung gegen einen beim Versand schon bezahlten Monat nennt das Mietkonto', () => withEnv({ NKA_TEST_TODAY: '2026-03-10' }, async (s) => {
  const { tenancy } = await stock(s)
  assert.equal((await json(s, 'PUT', `/api/settlement/2025/letters/${tenancy.id}`, { texts: {}, offset: true, offsetBenefitsConfirmed: true })).status, 200)
  assert.equal((await json(s, 'POST', '/api/settlement/2025/close', { sentAt: '2026-02-24' })).status, 201)
  type Row = { tenancyId: string, offsetMissed?: { month: string, cents: number }[] }
  const rowOf = async () => (await s.api<{ rows: Row[] }>('/api/rentledger/2026')).rows.find((r) => r.tenancyId === tenancy.id) ?? assert.fail('keine Zeile')
  assert.equal((await rowOf()).offsetMissed, undefined)
  // Nachgetragen: Der Januar war am 20.02. schon bezahlt.
  await s.api('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: tenancy.id, date: '2026-02-20', amountCents: 70000, designatedMonth: '2026-01' }) })
  assert.deepEqual((await rowOf()).offsetMissed, [{ month: '2026-01', cents: 60000 }])
}))

// Durchsicht S3 (Oberfläche): Die Abrechnung nennt je Mieter mit Guthaben, wie viel Grundmiete fälliger Monate heute offen
// ist (`offsetOpen`); nur dann bietet das Fenster die Aufrechnung an. Ohne geführtes Mietkonto und ohne Rückstand nichts.
test('#1013 D-S3: offsetOpen nennt offene Grundmiete nur bei Guthaben und geführtem Mietkonto', () => withEnv({ NKA_TEST_TODAY: '2026-02-25' }, async (s) => {
  const { tenancy } = await stock(s)
  assert.deepEqual((await s.api<Settlement>('/api/settlement/2025')).offsetOpen, { [tenancy.id]: 140000 })
  for (const date of ['2026-02-10', '2026-02-11']) await s.api('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: tenancy.id, date, amountCents: 70000 }) })
  assert.deepEqual((await s.api<Settlement>('/api/settlement/2025')).offsetOpen, {})
}))

test('#1013 D-S3: Nachzahlung: kein Eintrag in offsetOpen', () => withEnv({ NKA_TEST_TODAY: '2026-02-25' }, async (s) => {
  await stock(s, 300000)
  assert.deepEqual((await s.api<Settlement>('/api/settlement/2025')).offsetOpen, {})
}))

// Durchsicht D-S1: Im Auszug des Mietkontos (und damit in der Erinnerung) trägt die Miete aus der Aufrechnung den Zeitraum
// der Abrechnung, mit deren Guthaben sie aufgerechnet wurde.
test('#1013 D-S1: Auszug des Mietkontos nennt die Aufrechnung mit dem Zeitraum', () => withEnv({ NKA_TEST_TODAY: '2026-02-25' }, async (s) => {
  const { tenancy } = await stock(s)
  assert.equal((await json(s, 'PUT', `/api/settlement/2025/letters/${tenancy.id}`, { texts: {}, offset: true, offsetBenefitsConfirmed: true })).status, 200)
  assert.equal((await json(s, 'POST', '/api/settlement/2025/close', { sentAt: '2026-02-24' })).status, 201)
  const view = await s.api<RentStatementView>(`/api/rentledger/2026/statement/${tenancy.id}`)
  const jan = view.statement.months.find((m) => m.month === '2026-01') ?? assert.fail('Januar fehlt')
  assert.deepEqual(jan.payments.map((p) => [p.cents, p.fromOffset ?? null]), [[15000, null], [60000, '2025']])
}))

// Durchsicht G-S6: mehrere Mieter in einer Abrechnung. Gebucht wird nur bei dem, der wählt und offene Grundmiete hat;
// je Mieter ergeben die Buchungen 0, und die Posten der übrigen bleiben, wie sie waren.
test('#1013 G-S6: mehrere Mieter: nur wer wählt und offen hat, bekommt Buchungen, je Mieter Summe 0', () => withEnv({ NKA_TEST_TODAY: '2026-02-25' }, async (s) => {
  const { tenancy: a } = await stock(s)
  const more = async (name: string, payRent: boolean): Promise<Tenancy> => {
    const unit = await s.api<Unit>('/api/units', { method: 'POST', body: JSON.stringify({ name, areaM2: 80, participates: true }) })
    const t = await s.api<Tenancy>('/api/tenancies', { method: 'POST', body: JSON.stringify({ unitId: unit.id, tenantName: `Mieter ${name}`, persons: 1, start: '2025-01-01', end: null,
      prepayments: [{ from: '2025-01', monthlyCents: 15000 }], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 70000 }] }) })
    for (let m = 1; m <= 12; m++) await s.api('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: t.id, date: `2025-${String(m).padStart(2, '0')}-02`, amountCents: 85000 }) })
    for (const date of ['2026-01-02', '2026-02-02']) await s.api('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: t.id, date, amountCents: payRent ? 85000 : 15000 }) })
    return t
  }
  const b = await more('OG', true)
  const c = await more('DG', false)
  assert.equal((await json(s, 'PUT', `/api/settlement/2025/letters/${a.id}`, { texts: {}, offset: true, offsetBenefitsConfirmed: true })).status, 200)
  assert.equal((await json(s, 'PUT', `/api/settlement/2025/letters/${b.id}`, { texts: {}, offset: true, offsetBenefitsConfirmed: true })).status, 200)
  // Vor dem Abschluss gibt es keine offenen Posten; das Guthaben je Mieter steht in der Abrechnung.
  const credits = new Map((await s.api<Settlement>('/api/settlement/2025')).statements.map((st) => [st.tenancyId, -st.balanceCents]))
  const openBefore = await openRent(s, a.id)
  assert.equal((await json(s, 'POST', '/api/settlement/2025/close', { sentAt: '2026-02-24' })).status, 201)
  const booked = await offsetPayments(s)
  assert.deepEqual([...new Set(booked.map((p) => p.tenancyId))], [a.id], 'nur der Mieter mit Wahl und offener Grundmiete')
  assert.equal(booked.reduce((x, p) => x + p.amountCents, 0), 0)
  const rent = booked.filter((p) => p.kind === 'rent').reduce((x, p) => x + p.amountCents, 0)
  assert.equal(await openRent(s, a.id), openBefore - rent)
  const claimsAfter = new Map((await s.api<SettlementClaims>('/api/settlement-claims')).claims.map((x) => [x.tenancyId, x.openCents]))
  assert.ok(rent > 0)
  assert.equal(claimsAfter.get(a.id), (credits.get(a.id) ?? 0) + rent, 'das Guthaben sinkt um genau den Betrag')
  assert.equal(claimsAfter.get(b.id), credits.get(b.id), 'bezahlt: nichts aufgerechnet')
  assert.equal(claimsAfter.get(c.id), credits.get(c.id), 'nicht gewählt: nichts aufgerechnet')
}))

// Durchsicht G-S6: über den Jahreswechsel durch die Routen. Die Abrechnung 2025 geht am 20.01.2026 hinaus und rechnet
// gegen die Grundmiete Dezember 2025 auf: Im Mietkonto 2025 steht die Buchung beim Dezember als Zahlung nach dem 31.12.,
// die Steuer 2025 bleibt, 2026 zählt sie als Miete für ein früheres Jahr und als Erstattung aus der Abrechnung.
test('#1013 G-S6: Jahreswechsel: Aufrechnung im Januar gegen Dezember, Mietkonto und Steuer durch die Routen', () => withEnv({ NKA_TEST_TODAY: '2026-01-25' }, async (s) => {
  const unit = await s.api<Unit>('/api/units', { method: 'POST', body: JSON.stringify({ name: 'EG', areaM2: 80, participates: true }) })
  const t = await s.api<Tenancy>('/api/tenancies', { method: 'POST', body: JSON.stringify({ unitId: unit.id, tenantName: 'Mieter EG', persons: 1, start: '2025-01-01', end: null,
    prepayments: [{ from: '2025-01', monthlyCents: 15000 }], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 70000 }] }) })
  for (let m = 1; m <= 12; m++) await s.api('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: t.id, date: `2025-${String(m).padStart(2, '0')}-02`, amountCents: m === 12 ? 15000 : 85000 }) })
  // Den Januar zahlt er ausdrücklich für Januar; sonst tilgte die Zahlung zuerst den Dezember.
  await s.api('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: t.id, date: '2026-01-02', amountCents: 85000, designatedMonth: '2026-01' }) })
  await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer 2025', amountCents: 120000, key: 'area' }) })
  type Income = { income: { received?: { formerYearsCents: number }, settlementRefundsCents: number } }
  const tax = (y: number) => s.api<Income>(`/api/taxreport/${y}`)
  const [tax25, tax26] = [await tax(2025), await tax(2026)]
  assert.equal((await json(s, 'PUT', `/api/settlement/2025/letters/${t.id}`, { texts: {}, offset: true, offsetBenefitsConfirmed: true })).status, 200)
  assert.deepEqual(letterOf(await s.api<Settlement>('/api/settlement/2025'), t.id).offset?.months, [{ month: '2025-12', cents: 60000 }])
  assert.equal((await json(s, 'POST', '/api/settlement/2025/close', { sentAt: '2026-01-20' })).status, 201)
  assert.deepEqual((await offsetPayments(s)).map(short).sort(), [
    ['2026-01-20', -60000, 'settlement', null, null, `objekt:${(await s.api<{ id: string }[]>('/api/properties'))[0]?.id}|2025-01`],
    ['2026-01-20', 60000, 'rent', '2025-12', 'baseRent', null],
  ].sort())
  const dec = (await s.api<RentStatementView>(`/api/rentledger/2025/statement/${t.id}`)).statement.months.find((m) => m.month === '2025-12') ?? assert.fail('Dezember fehlt')
  assert.deepEqual(dec.laterPayments.map((p) => [p.date, p.cents, p.fromOffset ?? null]), [['2026-01-20', 60000, '2025']])
  const after25 = await tax(2025)
  assert.deepEqual([after25.income.received, after25.income.settlementRefundsCents], [tax25.income.received, tax25.income.settlementRefundsCents], '2025 bleibt unberührt')
  const after26 = await tax(2026)
  assert.equal((after26.income.received?.formerYearsCents ?? 0) - (tax26.income.received?.formerYearsCents ?? 0), 60000)
  assert.equal(after26.income.settlementRefundsCents - tax26.income.settlementRefundsCents, 60000)
}))

// Durchsicht G-S6: ein Stellplatz mit Umsatzsteuer (regelbesteuert). Aufgerechnet wird die Grundmiete brutto, wie das
// Mietkonto sie fordert; Summe 0, Rückstand und Guthaben sinken um genau den Betrag.
test('#1013 G-S6: Stellplatz mit Umsatzsteuer: aufgerechnet wird brutto, Summe 0', () => withEnv({ NKA_TEST_TODAY: '2026-02-25' }, async (s) => {
  const unit = await s.api<Unit>('/api/units', { method: 'POST', body: JSON.stringify({ name: 'Stellplatz 4', areaM2: 0, participates: true, kind: 'stellplatz' }) })
  const created = await json(s, 'POST', '/api/tenancies', {
    unitId: unit.id, tenantName: 'Nachbar Lenz', persons: 1, start: '2025-01-01', end: null,
    prepayments: [{ from: '2025-01', monthlyCents: 2000 }], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 5000 }],
    vat: [{ from: '2025-01', treatment: 'parking', onTop: 'yes', amountsBasis: 'net', optedAreaM2: null, endReason: null, consentOn: null }], vatEnteredNet: true, vatStatusAnswer: 'regular',
  })
  assert.equal(created.status, 201, await created.clone().text())
  const t = await created.json() as Tenancy
  for (let m = 1; m <= 12; m++) await s.api('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: t.id, date: `2025-${String(m).padStart(2, '0')}-02`, amountCents: 8330 }) })
  for (const date of ['2026-01-02', '2026-02-02']) await s.api('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: t.id, date, amountCents: 2380 }) })
  await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer Stellplatz', amountCents: 6000, key: 'direct', directUnitId: unit.id }) })
  const credit = -((await s.api<Settlement>('/api/settlement/2025')).statements.find((st) => st.tenancyId === t.id)?.balanceCents ?? assert.fail('keine Abrechnung'))
  assert.ok(credit < -11900, `Guthaben über die offene Miete (${credit})`)
  const openBefore = await openRent(s, t.id)
  assert.equal((await json(s, 'PUT', `/api/settlement/2025/letters/${t.id}`, { texts: {}, offset: true, offsetBenefitsConfirmed: true })).status, 200)
  let closed = await json(s, 'POST', '/api/settlement/2025/close', { sentAt: '2026-02-24' })
  if (closed.status === 409) {
    const question = await closed.json() as { errorToken?: string }
    closed = await json(s, 'POST', '/api/settlement/2025/close', { sentAt: '2026-02-24', despiteErrors: question.errorToken })
  }
  assert.equal(closed.status, 201, await closed.clone().text())
  const booked = await offsetPayments(s)
  assert.deepEqual(booked.filter((p) => p.kind === 'rent').map((p) => [p.designatedMonth, p.amountCents]).sort(), [['2026-01', 5950], ['2026-02', 5950]])
  assert.equal(booked.reduce((x, p) => x + p.amountCents, 0), 0)
  assert.equal(await openRent(s, t.id), openBefore - 11900)
  assert.equal((await claimOf(s, t.id)).openCents, credit + 11900)
}))

// Gegenprüfung N1: Ein Abschluss mit Versanddatum rechnet die Aufrechnung im Anschreiben am Versanddatum (Fälligkeit,
// Offenes, Guthaben) wie die Buchung; Brief und Buchung stimmen überein. Heute ist der 20.03., versandt am 10.03.: Der
// März ist am 10.03. noch nicht im Rückstand, der Brief rechnet ihn also nicht auf, und gebucht wird nichts.
test('#1013 N1: zurückdatiertes Versanddatum beim Abschluss: der Brief rechnet am Versanddatum, nicht heute', () => withEnv({ NKA_TEST_TODAY: '2026-03-20' }, async (s) => {
  const { tenancy } = await stock(s)
  for (const month of ['01', '02']) await s.api('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: tenancy.id, date: `2026-${month}-05`, amountCents: 70000, designatedMonth: `2026-${month}` }) })
  await s.api('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: tenancy.id, date: '2026-03-02', amountCents: 15000 }) })
  assert.equal((await json(s, 'PUT', `/api/settlement/2025/letters/${tenancy.id}`, { texts: {}, offset: true, offsetBenefitsConfirmed: true })).status, 200)
  // Heute ist der März offen; der offene Brief rechnet gegen ihn auf.
  assert.deepEqual(letterOf(await s.api<Settlement>('/api/settlement/2025'), tenancy.id).offset?.months, [{ month: '2026-03', cents: 60000 }])
  assert.equal((await json(s, 'POST', '/api/settlement/2025/close', { sentAt: '2026-03-10' })).status, 201)
  assert.equal(letterOf(await s.api<Settlement>('/api/settlement/2025'), tenancy.id).offset, undefined, 'am 10.03. war nichts fällig: keine Aufrechnung im Brief')
  assert.deepEqual(await offsetPayments(s), [])
  assert.equal((await claimOf(s, tenancy.id)).openCents, -60000, 'das Guthaben ist auszuzahlen, wie der Brief sagt')
}))

// Versandt am 24.02., abgeschlossen am 10.04.: Der März war am 24.02. nicht fällig und steht nicht im Brief.
test('#1013 N1: Versanddatum 24.02. beim Abschluss am 10.04.: der Brief nennt nur, was am 24.02. fällig war', () => withEnv({ NKA_TEST_TODAY: '2026-04-10' }, async (s) => {
  const { tenancy } = await stock(s, 10000)
  await s.api('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: tenancy.id, date: '2026-03-02', amountCents: 15000 }) })
  assert.equal((await json(s, 'PUT', `/api/settlement/2025/letters/${tenancy.id}`, { texts: {}, offset: true, offsetBenefitsConfirmed: true })).status, 200)
  assert.ok((letterOf(await s.api<Settlement>('/api/settlement/2025'), tenancy.id).offset?.months ?? []).some((m) => m.month === '2026-03'), 'heute ist der März fällig')
  assert.equal((await json(s, 'POST', '/api/settlement/2025/close', { sentAt: '2026-02-24' })).status, 201)
  const offset = letterOf(await s.api<Settlement>('/api/settlement/2025'), tenancy.id).offset
  assert.deepEqual(offset?.months, [{ month: '2026-01', cents: 70000 }, { month: '2026-02', cents: 70000 }])
  const rent = (await offsetPayments(s)).filter((p) => p.kind === 'rent')
  assert.deepEqual(rent.map((p) => [p.designatedMonth, p.amountCents]).sort(), [['2026-01', 70000], ['2026-02', 70000]], 'gebucht, was der Brief erklärt')
}))

// Gegenprüfung N1: Bleibt beim Abschluss mit Versanddatum ein Unterschied zwischen Brief und Buchbarem (hier war ein Teil des
// Guthabens vor dem Versand schon ausgezahlt), fragt der Abschluss wie das spätere Versanddatum und schreibt nichts.
test('#1013 N1: Abschluss mit Versanddatum fragt bei einem Unterschied nach, nie still', () => withEnv({ NKA_TEST_TODAY: '2026-03-10' }, async (s) => {
  const { tenancy, propertyId } = await stock(s)
  assert.equal((await json(s, 'PUT', `/api/settlement/2025/letters/${tenancy.id}`, { texts: {}, offset: true, offsetBenefitsConfirmed: true })).status, 200)
  // Abgeschlossen, 200 € ausgezahlt, wieder geöffnet: Die Auszahlung bleibt der Abrechnung zugeordnet.
  assert.equal((await json(s, 'POST', '/api/settlement/2025/close', {})).status, 201)
  const payout = await json(s, 'POST', '/api/payments', { tenancyId: tenancy.id, date: '2026-02-10', amountCents: -20000, kind: 'settlement', designatedSettlement: `objekt:${propertyId}|2025-01` })
  assert.equal(payout.status, 201, await payout.clone().text())
  assert.equal((await json(s, 'DELETE', '/api/settlement/2025/close')).status, 200)
  const documentsBefore = (await s.api<unknown[]>('/api/documents')).length
  const asked = await json(s, 'POST', '/api/settlement/2025/close', { sentAt: '2026-02-24' })
  assert.equal(asked.status, 409)
  const body = await asked.json() as { error: string, offsetChanged?: { credit?: { frozenCents: number, openCents: number } }[] }
  assert.deepEqual(body.offsetChanged?.[0]?.credit, { frozenCents: 60000, openCents: 40000 })
  assert.match(body.error, /am Versanddatum noch offen 400,00\s€/)
  // Nichts geschrieben: nicht abgeschlossen, keine Buchung, kein Eintrag „von Mietfuchs“.
  assert.equal((await s.api<Settlement & { closed?: unknown }>('/api/settlement/2025')).closed ?? null, null)
  assert.deepEqual(await offsetPayments(s), [])
  assert.equal((await s.api<unknown[]>('/api/documents')).length, documentsBefore)
  assert.equal((await json(s, 'POST', '/api/settlement/2025/close', { sentAt: '2026-02-24', confirmOffset: true })).status, 201)
  assert.deepEqual((await offsetPayments(s)).map((p) => p.amountCents).sort((a, b) => a - b), [-40000, 40000])
  assert.equal((await claimOf(s, tenancy.id)).openCents, 0)
}))
