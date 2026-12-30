// #1552: Was nach dem Anlegen einer Ratenvereinbarung über einen Mietrückstand in ihren Monaten wieder offen wird, gehört nicht zu ihr.
// Eine Rücklastschrift der früheren Zahlung nimmt keine gezahlte Rate zurück; eine zurückgegebene Rate schon. Sollwerte von Hand.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { InstallmentOptions, InstallmentPlanView, Payment, RatePaymentProposal, RentLedger, RentStatementView, Tenancy, Unit, UpcomingDeadlines } from '../../shared/types.ts'
import { inDatabase, withEnv, type Server } from '../testing/api.ts'
import { installmentPlans } from '../src/db/schema.ts'

const post = <T>(s: Server, url: string, body: unknown) => s.api<T>(url, { method: 'POST', body: JSON.stringify(body) })
type Booking = readonly [date: string, cents: number, month?: string]
type Stand = { paid: number; open: number; overdue: number; outside: number; arrears: number; lapsedOn?: string; capped?: true }
type Case = {
  today?: string
  before?: readonly Booking[] // Zahlungen auf den April vor dem Anlegen, sonst 500 € am 03.04.
  agreed?: number // für den April vereinbart, sonst 300 €
  rates?: readonly (readonly [string, number])[]
  after?: readonly Booking[]
  prepaymentCents?: number // von den Mieten Vorauszahlung, die Kaltmiete ist der Rest
  rent?: number // im Monat, sonst 800 €
  marchPaid?: number // im März nur so viel gezahlt, der Rest ist mit vereinbart
  own?: readonly string[] // Monate, deren Miete in `after` steht
  change?: (s: Server, t: Tenancy, payments: Payment[]) => Promise<unknown>
}
const RATES = [['2026-07-01', 10000], ['2026-08-03', 10000], ['2026-09-01', 10000]] as const
const FIRST_TWO: Booking[] = [['2026-07-01', 10000, '2026-04'], ['2026-08-03', 10000, '2026-04']]
const RETURN: Booking = ['2026-05-04', -50000, '2026-04']

// 800 € Kaltmiete ab März 2026, jeder Monat außer dem April pünktlich gezahlt. Am 02.05. über den offenen April vereinbart.
async function standOf(s: Server, c: Case): Promise<{ stand: Stand; view: InstallmentPlanView; tenancy: Tenancy }> {
  const today = c.today ?? '2026-08-10'
  const rent = c.rent ?? 80000
  const prepayments = c.prepaymentCents ? [{ from: '2026-03', monthlyCents: c.prepaymentCents }] : []
  const unit = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 80, participates: true })
  const t = await post<Tenancy>(s, '/api/tenancies', { unitId: unit.id, tenantName: 'Erika Mustermann', persons: 1, start: '2026-03-01', end: null, prepayments, prepaymentOverrides: {}, baseRents: [{ from: '2026-03', monthlyCents: rent - (c.prepaymentCents ?? 0) }] })
  const pay = ([date, amountCents, designatedMonth]: Booking) => post<Payment>(s, '/api/payments', { tenancyId: t.id, date, amountCents, kind: 'rent', ...(designatedMonth ? { designatedMonth } : {}) })
  await pay(['2026-03-03', c.marchPaid ?? rent, '2026-03'])
  const before: Payment[] = []
  for (const b of c.before ?? [['2026-04-03', 50000, '2026-04'] as const]) before.push(await pay(b))
  const agreed = c.agreed ?? 30000
  await post(s, '/api/installment-plans', { tenancyId: t.id, subject: 'arrears', agreedOn: '2026-05-02', months: [...(c.marchPaid ? [{ month: '2026-03', cents: rent - c.marchPaid }] : []), { month: '2026-04', cents: agreed }], rates: (c.rates ?? RATES).map(([dueOn, cents]) => ({ dueOn, cents })), acceleration: true })
  // Angelegt ist sie sonst am Tag des Tests
  await inDatabase(s, (db) => db.update(installmentPlans).set({ createdOn: '2026-05-02' }))
  for (const m of ['05', '06', '07', '08', '09']) if (`2026-${m}-06` <= today && !c.own?.includes(m)) await pay([`2026-${m}-06`, rent, `2026-${m}`])
  for (const b of c.after ?? []) await pay(b)
  await c.change?.(s, t, before)
  const [view] = await s.api<InstallmentPlanView[]>('/api/installment-plans')
  assert.ok(view)
  const arrears = (await s.api<RentLedger>('/api/rentledger/2026')).rows.find((r) => r.tenancyId === t.id)?.arrearsCents ?? assert.fail('keine Zeile')
  assert.equal(view.overdueCents + (view.outsideCents ?? 0) <= arrears, true, 'der Rückstand im Mietkonto enthält beides')
  // Mahnung und Fristen nennen dieselben Beträge
  assert.equal((await s.api<RentStatementView>(`/api/rentledger/2026/statement/${t.id}`)).reminder.totalCents, arrears, 'Mahnung')
  const due = (await s.api<UpcomingDeadlines>('/api/upcoming')).items.filter((i) => i.kind === 'installment').filter((i) => i.rate !== undefined && (view.rates[i.rate]?.dueOn ?? today) < today)
  assert.equal(due.reduce((a, i) => a + (i.openCents ?? 0), 0), view.overdueCents, 'Fristen')
  const stand: Stand = { paid: view.paidCents, open: view.openCents, overdue: view.overdueCents, outside: view.outsideCents ?? 0, arrears, ...(view.lapsedOn ? { lapsedOn: view.lapsedOn } : {}), ...(view.capped ? { capped: true as const } : {}) }
  return { stand, view, tenancy: t }
}
const check = (name: string, c: Case, expected: Stand) =>
  test(`Raten und Rückgabe (#1552): ${name}`, () => withEnv({ NKA_TEST_TODAY: c.today ?? '2026-08-10' }, async (s) => assert.deepEqual((await standOf(s, c)).stand, expected)))

const setRent = (monthlyCents: number) => (s: Server, t: Tenancy) => s.api(`/api/tenancies/${t.id}`, { method: 'PUT', body: JSON.stringify({ ...t, baseRents: [{ from: '2026-03', monthlyCents: 80000 }, { from: '2026-04', monthlyCents }, { from: '2026-05', monthlyCents: 80000 }] }) })

check('ohne Rückgabe, zwei Raten gezahlt', { after: FIRST_TWO }, { paid: 20000, open: 10000, overdue: 0, outside: 0, arrears: 0 })
check('Teilzahlung zurückgegeben, zwei Raten pünktlich gezahlt', { after: [RETURN, ...FIRST_TWO] }, { paid: 20000, open: 10000, overdue: 0, outside: 50000, arrears: 50000 })
check('vor der ersten Rate', { today: '2026-05-20', after: [RETURN] }, { paid: 0, open: 30000, overdue: 0, outside: 50000, arrears: 50000 })
check('alle Raten gezahlt', { today: '2026-09-10', after: [RETURN, ...FIRST_TWO, ['2026-09-01', 10000, '2026-04']] }, { paid: 30000, open: 0, overdue: 0, outside: 50000, arrears: 50000 })
check('keine Rate gezahlt', { after: [RETURN] }, { paid: 0, open: 30000, overdue: 20000, outside: 50000, arrears: 70000, lapsedOn: '2026-07-01' })
check('Raten ohne Monat überwiesen, einen Tag vor der Fälligkeit', { after: [RETURN, ['2026-06-30', 10000], ['2026-07-31', 10000]] }, { paid: 20000, open: 10000, overdue: 0, outside: 50000, arrears: 50000 })
check('eine Rate selbst zurückgegeben', { after: [...FIRST_TWO, ['2026-08-05', -10000, '2026-04']] }, { paid: 10000, open: 20000, overdue: 10000, outside: 0, arrears: 10000, lapsedOn: '2026-08-03' })
check('Teilzahlung und eine Rate zurückgegeben', { after: [RETURN, ...FIRST_TWO, ['2026-08-05', -10000, '2026-04']] }, { paid: 10000, open: 20000, overdue: 10000, outside: 50000, arrears: 60000, lapsedOn: '2026-08-03' })
// Der Betrag nennt die alte Zahlung, nicht die Rate vom 01.07.: Sie bleibt gezahlt, im April sind 500 € daneben offen (#1532).
check('Teilzahlung erst nach der ersten Rate zurückgegeben', { after: [['2026-07-01', 10000, '2026-04'], ['2026-07-02', -50000, '2026-04'], ['2026-08-03', 10000, '2026-04']] }, { paid: 20000, open: 10000, overdue: 0, outside: 50000, arrears: 50000 })
// 300 € in Raten zu 50, 100 und 150 €. Die Teilzahlung kommt erst nach der Junimiete zurück und wird am 02.07. noch einmal gezahlt.
const STEPS = [['2026-07-01', 5000], ['2026-07-15', 10000], ['2026-08-15', 15000]] as const
const AGAIN: Booking[] = [['2026-06-20', -50000, '2026-04'], ['2026-07-01', 5000, '2026-04'], ['2026-07-02', 50000, '2026-04'], ['2026-07-15', 10000, '2026-04']]
check('Rückgabe nach einer späteren Miete, danach noch einmal gezahlt', { rates: STEPS, after: AGAIN }, { paid: 15000, open: 15000, overdue: 0, outside: 0, arrears: 0 })
check('dazu die zweite Rate zurückgegeben', { today: '2026-08-20', rates: STEPS, after: [...AGAIN, ['2026-07-18', -10000, '2026-04']] }, { paid: 5000, open: 25000, overdue: 25000, outside: 0, arrears: 25000, lapsedOn: '2026-07-15' })
// Der Betrag der Rückgabe nennt die Rate, auch wenn zuletzt die 500 € gezahlt wurden
check('Rate zurückgegeben, nachdem die Teilzahlung noch einmal gezahlt ist', { rates: STEPS, after: [['2026-06-20', -50000, '2026-04'], ['2026-07-01', 5000, '2026-04'], ['2026-07-15', 10000, '2026-04'], ['2026-08-02', 50000, '2026-04'], ['2026-08-05', -10000, '2026-04']] }, { paid: 5000, open: 25000, overdue: 10000, outside: 0, arrears: 10000, lapsedOn: '2026-07-15' })
// Die erste Rate fehlt: Die 100 € sind trotzdem eine Rate und decken zuerst die ältere
check('nur die zweite Rate gezahlt', { rates: STEPS, after: [['2026-05-04', -50000, '2026-04'], ['2026-07-15', 10000, '2026-04']] }, { paid: 10000, open: 20000, overdue: 5000, outside: 50000, arrears: 55000, lapsedOn: '2026-07-15' })
// #1532: Die Rate vom 01.07. gilt ab der Rückgabe als nie gezahlt. Dann hatte die Zahlung vom 10.07. zuerst sie zu decken: 100 € Rate, 150 € daneben
check('Rate zurückgegeben, danach war schon mehr als eine Rate gezahlt', { today: '2026-08-02', after: [RETURN, ['2026-07-01', 10000, '2026-04'], ['2026-07-10', 25000, '2026-04'], ['2026-07-15', -10000, '2026-04']] }, { paid: 10000, open: 20000, overdue: 0, outside: 35000, arrears: 35000 })
// Eine Zahlung etwas über der Rate kommt zurück und noch einmal an: Sie war eine Rate und ist es wieder, 41 € decken das daneben Offene
check('Zahlung über der Rate zurückgegeben und noch einmal gezahlt', { today: '2026-07-20', rates: [['2026-07-01', 30000]], after: [['2026-07-01', 34100, '2026-04'], ['2026-07-08', -50000, '2026-04'], ['2026-07-15', -34100, '2026-04'], ['2026-07-18', 34100, '2026-04']] }, { paid: 30000, open: 0, overdue: 0, outside: 45900, arrears: 45900 })
// 300 € ohne Monat deckten am 28.06. die Raten; ohne die Junimiete gehören sie zu ihr. Die Raten sind wieder offen, nichts ist daneben offen
check('Miete eines anderen Monats zurückgegeben, danach war ohne Monat gezahlt', { today: '2026-07-20', after: [['2026-06-28', 30000], ['2026-07-10', -80000, '2026-06']] }, { paid: 0, open: 30000, overdue: 10000, outside: 0, arrears: 60000, lapsedOn: '2026-07-01' })
// Zwei gleiche Beträge: Das Mietkonto nimmt die Teilzahlung zurück, die den April nennt, nicht die Rate ohne Monat (#1532)
check('Teilzahlung und Rate gleich hoch, die mit Monat ist zurückgegeben', { today: '2026-07-20', before: [['2026-04-03', 10000, '2026-04']], rates: [['2026-07-01', 10000], ['2026-08-03', 20000]], after: [['2026-07-01', 10000], ['2026-07-10', -10000, '2026-04']] }, { paid: 10000, open: 20000, overdue: 0, outside: 50000, arrears: 50000 })
// 700 € Kaltmiete und 150 € Vorauszahlung: Ohne die 500 € verteilt sich die Rate im April anders auf beide. Sie bleibt trotzdem gezahlt
check('Teilzahlung erst nach der Rate zurückgegeben, mit Vorauszahlung', { today: '2026-07-20', rent: 85000, prepaymentCents: 15000, agreed: 35000, rates: [['2026-07-01', 35000]], after: [['2026-07-01', 35000, '2026-04'], ['2026-07-08', -50000, '2026-04']] }, { paid: 35000, open: 0, overdue: 0, outside: 50000, arrears: 50000 })
// Die Rate kam ohne Monat vor der Junimiete, zurück geht sie für den April
check('Rate ohne Monat vor der Fälligkeit gezahlt und zurückgegeben', { today: '2026-06-25', before: [['2026-04-03', 65000, '2026-04']], agreed: 15000, rates: [['2026-06-10', 15000]], own: ['06'], after: [['2026-06-01', 15000], ['2026-06-03', 80000, '2026-06'], ['2026-06-08', -15000, '2026-04']] }, { paid: 0, open: 15000, overdue: 15000, outside: 0, arrears: 15000, lapsedOn: '2026-06-10' })
// 841 € ohne Monat deckten den April; ohne die Maimiete gehören sie zu ihr, und die Rate ist wieder offen
check('Miete eines anderen Monats zurückgegeben, eine spätere Zahlung deckt ihn ganz', { today: '2026-06-25', before: [], agreed: 80000, rates: [['2026-06-15', 80000]], after: [['2026-06-12', 84100], ['2026-06-15', -80000, '2026-05']] }, { paid: 4100, open: 75900, overdue: 75900, outside: 0, arrears: 75900, lapsedOn: '2026-06-15' })
// Teilzahlung und Rate gleich hoch, dazu Vorauszahlung: Zurück ging die mit Monat (#1532). Dass die Rate dadurch einen Teil der Vorauszahlung
// deckt, macht sie nicht zur zurückgegebenen
check('Teilzahlung und Rate gleich hoch, mit Vorauszahlung', { today: '2026-07-20', prepaymentCents: 15000, before: [['2026-04-03', 40000, '2026-04']], agreed: 40000, rates: [['2026-07-01', 40000]], after: [['2026-07-01', 40000], ['2026-07-08', -40000, '2026-04']] }, { paid: 40000, open: 0, overdue: 0, outside: 40000, arrears: 40000 })
// Teilzahlung, Rate und Vorauszahlung gleich hoch: Die Tilgung öffnet nur, was die Rate deckte. Zurück ging trotzdem die Teilzahlung
check('Teilzahlung, Rate und Vorauszahlung gleich hoch', { today: '2026-07-20', rent: 85000, prepaymentCents: 15000, before: [['2026-04-03', 15000, '2026-04']], agreed: 70000, rates: [['2026-06-01', 15000], ['2026-12-01', 55000]], after: [['2026-06-01', 15000], ['2026-07-10', -15000, '2026-04']] }, { paid: 15000, open: 55000, overdue: 0, outside: 15000, arrears: 15000 })
// März und April vereinbart: Die Rate deckte Vorauszahlungen beider Monate, die Tilgung nennt nach der Rückgabe keine der beiden Zahlungen
check('Teilzahlung und Rate gleich hoch, zwei Monate vereinbart', { today: '2026-08-25', rent: 85000, prepaymentCents: 20000, marchPaid: 5000, own: ['06'], before: [['2026-04-11', 25000, '2026-04']], agreed: 60000, rates: [['2026-06-05', 25000], ['2026-06-17', 25000], ['2026-07-03', 90000]], after: [['2026-06-01', 25000], ['2026-06-03', 85000, '2026-06'], ['2026-08-20', -25000, '2026-04']] }, { paid: 25000, open: 115000, overdue: 115000, outside: 25000, arrears: 140000, lapsedOn: '2026-06-17' })
check('zwei Rückgaben', { before: [['2026-04-03', 30000, '2026-04'], ['2026-04-10', 20000, '2026-04']], after: [['2026-05-04', -20000, '2026-04'], ['2026-05-05', -30000, '2026-04'], ...FIRST_TWO] }, { paid: 20000, open: 10000, overdue: 0, outside: 50000, arrears: 50000 })
// 600 €: 500 € aus dem April, 100 € aus dem März, der nicht vereinbart ist.
check('Rückgabe größer als die Teilzahlung', { after: [['2026-05-04', -60000, '2026-04'], ...FIRST_TWO] }, { paid: 20000, open: 10000, overdue: 0, outside: 50000, arrears: 60000 })
check('Rückgabe vor dem Anlegen, der ganze April vereinbart', { agreed: 80000, rates: [['2026-07-01', 40000], ['2026-09-01', 40000]], before: [['2026-04-03', 50000, '2026-04'], ['2026-04-30', -50000, '2026-04']], after: [['2026-07-01', 40000, '2026-04']] }, { paid: 40000, open: 40000, overdue: 0, outside: 0, arrears: 0 })
check('Rückgabe vor dem Anlegen, nur ein Teil vereinbart', { before: [['2026-04-03', 50000, '2026-04'], ['2026-04-30', -50000, '2026-04']], after: FIRST_TWO }, { paid: 20000, open: 10000, overdue: 0, outside: 50000, arrears: 50000 })
check('der zurückgegebene Betrag ist noch einmal gezahlt', { after: [RETURN, ['2026-05-20', 50000, '2026-04'], ...FIRST_TWO] }, { paid: 20000, open: 10000, overdue: 0, outside: 0, arrears: 0 })
check('Miete für den April nachträglich um 50 € erhöht', { after: FIRST_TWO, change: setRent(85000) }, { paid: 20000, open: 10000, overdue: 0, outside: 5000, arrears: 5000 })
// 750 − 500 = 250 € waren zu zahlen, 200 € sind gezahlt: offen 50 €, und 50 € haben sich ohne Zahlung erledigt.
check('Miete für den April nachträglich um 50 € gemindert', { after: FIRST_TWO, change: setRent(75000) }, { paid: 25000, open: 5000, overdue: 0, outside: 0, arrears: 0, capped: true })
check('die Teilzahlung nachträglich gelöscht', { after: FIRST_TWO, change: (s, _t, [p]) => s.api(`/api/payments/${p?.id}`, { method: 'DELETE' }) }, { paid: 20000, open: 10000, overdue: 0, outside: 50000, arrears: 50000 })
check('die Teilzahlung nachträglich auf 400 € geändert', { after: FIRST_TWO, change: (s, _t, [p]) => s.api(`/api/payments/${p?.id}`, { method: 'PUT', body: JSON.stringify({ ...p, amountCents: 40000 }) }) }, { paid: 20000, open: 10000, overdue: 0, outside: 10000, arrears: 10000 })

test('Raten und Rückgabe (#1552): Monate, Mahnung, Fristen und Vorschlag für die nächste Zahlung', () => withEnv({ NKA_TEST_TODAY: '2026-08-10' }, async (s) => {
  const { view, tenancy } = await standOf(s, { after: [RETURN, ['2026-07-01', 10000, '2026-04']] })
  // Eine Rate gezahlt, die vom 03.08. überfällig; daneben 500 € zurückgegeben
  assert.deepEqual(view.openMonths, [{ month: '2026-04', cents: 20000 }])
  assert.deepEqual(view.rates.map((r) => r.state), ['paid', 'overdue', 'open'])
  const { reminder } = await s.api<RentStatementView>(`/api/rentledger/2026/statement/${tenancy.id}`)
  assert.equal(reminder.totalCents, 60000)
  assert.deepEqual(reminder.open.map((o) => [o.month, o.openCents]), [['2026-04', 60000]])
  const items = (await s.api<UpcomingDeadlines>('/api/upcoming')).items.filter((i) => i.kind === 'installment')
  assert.deepEqual(items.map((i) => [i.rate, i.openCents]).filter(([k]) => k !== 2), [[1, 10000]])
  const proposal = await s.api<RatePaymentProposal>(`/api/installment-plans/${view.id}/rates/1/proposal?today=2026-08-10`)
  assert.deepEqual(proposal.payments, [{ designatedMonth: '2026-04', cents: 10000 }])
}))

// 720 € Miete, davon 160 € Vorauszahlung; für Juni 2025 sind 300 € gezahlt, 420 € offen. Die Abrechnung 2025 rechnet nur Gezahltes an,
// die 160 € Vorauszahlung sind damit gezahlt (zuerst getilgt), dazu 140 € Kaltmiete. Vereinbart sind die offenen 420 € Kaltmiete.
test('Raten und Rückgabe (#1552): Monat mit Vorauszahlung im Saldo einer Abrechnung', () => withEnv({ NKA_TEST_TODAY: '2026-03-15' }, async (s) => {
  const eg = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 80, participates: true })
  const t = await post<Tenancy>(s, '/api/tenancies', { unitId: eg.id, tenantName: 'Schulz', persons: 1, start: '2025-01-01', end: null, prepayments: [{ from: '2025-01', monthlyCents: 16000 }], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 56000 }] })
  await post(s, '/api/costItems', { period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 120000, key: 'area' })
  const pay = (date: string, amountCents: number, designatedMonth: string) => post<Payment>(s, '/api/payments', { tenancyId: t.id, date, amountCents, kind: 'rent', designatedMonth })
  let june: Payment | undefined
  for (let k = 0; k < 15; k++) {
    const m = `${2025 + Math.floor(k / 12)}-${String(k % 12 + 1).padStart(2, '0')}`
    const p = await pay(`${m}-03`, m === '2025-06' ? 30000 : 72000, m)
    if (m === '2025-06') june = p
  }
  const close = (body: unknown) => fetch(`${s.base}/api/settlement/2025/close`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const asked = await close({ sentAt: '2026-02-01' })
  if (asked.status === 409) {
    const { prepaymentToken } = await asked.json() as { prepaymentToken: string }
    assert.equal((await close({ sentAt: '2026-02-01', prepaymentChoice: { token: prepaymentToken, choices: { [t.id]: 'paid' } } })).status, 201)
  } else assert.equal(asked.status, 201)
  const { months } = await s.api<InstallmentOptions>(`/api/installment-plans/options?tenancyId=${t.id}`)
  const agreed = months.reduce((a, m) => a + m.cents, 0)
  assert.deepEqual(months, [{ month: '2025-06', cents: 42000 }])
  await post(s, '/api/installment-plans', { tenancyId: t.id, subject: 'arrears', agreedOn: '2026-03-01', months, rates: [{ dueOn: '2026-03-10', cents: 10000 }, { dueOn: '2026-04-10', cents: agreed - 10000 }] })
  await inDatabase(s, (db) => db.update(installmentPlans).set({ createdOn: '2026-03-04' }))
  const stand = async () => {
    const [v] = await s.api<InstallmentPlanView[]>('/api/installment-plans')
    const arrears = (await s.api<RentLedger>('/api/rentledger/2026')).rows.find((r) => r.tenancyId === t.id)?.arrearsCents
    return { paid: v?.paidCents, open: v?.openCents, overdue: v?.overdueCents, outside: v?.outsideCents ?? 0, arrears }
  }
  assert.deepEqual(await stand(), { paid: 0, open: agreed, overdue: 10000, outside: 0, arrears: 10000 })
  // Die Miete für März kommt am 05.03. zurück: Sie gehört in keinen Monat der Vereinbarung
  await pay('2026-03-05', -72000, '2026-03')
  assert.deepEqual(await stand(), { paid: 0, open: agreed, overdue: 10000, outside: 0, arrears: 82000 })
  // Die Zahlung für Juni nachträglich gelöscht: 140 € Kaltmiete sind neben der Vereinbarung offen. Die 160 € Vorauszahlung hat die
  // Abrechnung angerechnet, einzeln verlangen lassen sie sich nicht mehr.
  await s.api(`/api/payments/${june?.id}`, { method: 'DELETE' })
  assert.deepEqual(await stand(), { paid: 0, open: agreed, overdue: 10000, outside: 14000, arrears: 96000 })
}))
