// Darlehen mit einem gespeicherten Tag, den es nicht gibt (#1398): kein Serverfehler, kein NaN, keine erfundene Frist. Ein
// unlesbarer Tag zählt wie nicht angegeben, und wo deshalb eine Erinnerung fehlt, sagt es „Demnächst fällig“.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import type { PropertyReturn } from '../../shared/propertyReturn.ts'
import type { Loan, Property, UpcomingDeadlines } from '../../shared/types.ts'
import { databaseFile } from '../src/db/open.ts'
import { withEnv, type Server } from '../testing/api.ts'
import { call, createKey } from '../testing/apiV1.ts'
import { json, ok, post } from '../testing/dispatchHouse.ts'

const NOW = { NKA_TEST_TODAY: '2026-02-20' }
function sql(s: Server, text: string, ...values: string[]): void {
  const db = new DatabaseSync(databaseFile(s.dataDir))
  try { assert.ok(Number(db.prepare(text).run(...values).changes) > 0, text) } finally { db.close() }
}

test('Zinsbindung mit unlesbarem Tag: Hinweis statt Erinnerung und statt Serverfehler; ein überlaufender Tag erinnert am wirklichen', () => withEnv(NOW, async (s) => {
  const id = (await s.api<Property[]>('/api/properties'))[0]?.id ?? assert.fail('kein Objekt')
  const loan = await post<Loan>(s, `/api/loans?property=${id}`, { label: 'Hausbank', amountCents: 10_000_000, paidOutOn: '2016-01-01', terms: [{ validFrom: null, rateMilli: 2000, paymentCents: 50_000, repaymentKind: 'annuity', fixedUntil: '2026-12-31' }] })
  const { key } = await createKey(s)
  const own = async () => (await s.api<UpcomingDeadlines>(`/api/upcoming?property=${id}`)).items.filter((i) => i.kind === 'loanFixedRate' || i.kind === 'unreadableDay')
  const deadlines = async () => { const res = await call(s, key, `/properties/${id}/deadlines`); assert.equal(res.status, 200, res.text); return res }
  assert.deepEqual((await own()).map((i) => [i.kind, i.date]), [['loanFixedRate', '2026-12-31']])

  sql(s, 'UPDATE loan_terms SET fixed_until = ?', '2026-13-01')
  const [row] = await own()
  assert.ok(row?.kind === 'unreadableDay' && row.about === 'loan')
  assert.deepEqual([row.stored, row.loanId, row.label, row.propertyIds, row.date], ['2026-13-01', loan.id, 'Hausbank', [id], '2026-02-20'])
  const { text } = await deadlines()
  assert.match(text, /"unreadableDay"/)
  assert.doesNotMatch(text, /2026-13-01/)
  const ics = await fetch(`${s.base}/api/calendar.ics`)
  assert.equal(ics.status, 200)
  assert.doesNotMatch(await ics.text(), /Hausbank/)

  sql(s, 'UPDATE loan_terms SET fixed_until = ?', '2026-02-30')
  assert.deepEqual((await own()).map((i) => [i.kind, i.date]), [['loanFixedRate', '2026-03-02']])
  await deadlines()
}))

test('„Ausgezahlt am“ und „Ende des Darlehens“ mit unlesbarem Tag: Zinsen und Tilgung des Jahres stehen da, als fehlte die Angabe', () => withEnv(NOW, async (s) => {
  const id = (await s.api<Property[]>('/api/properties'))[0]?.id ?? assert.fail('kein Objekt')
  const other = await post<Property>(s, '/api/properties', { name: 'Haus B' })
  const parts = (a: number, b: number) => [{ propertyId: id, unitId: null, amountCents: a }, { propertyId: other.id, unitId: null, amountCents: b }]
  const loan = await post<Loan>(s, `/api/loans?property=${id}`, { label: 'Hausbank', amountCents: 10_000_000, paidOutOn: '2025-01-01', endsOn: '2030-06-30', splits: [{ validFrom: null, parts: parts(5_000_000, 5_000_000) }, { validFrom: '2025-07-01', parts: parts(2_500_000, 7_500_000) }] })
  await ok(await json(s, 'PUT', `/api/loans/${loan.id}/years/2025?property=${id}`, { interestCents: 200_000, principalCents: 100_000, balanceCents: 9_900_000 }))
  // Das laufende Jahr hat keine Bankwerte und nennt nur Gründe; hier geht es um die Anteile von 2025
  const report = async () => { const res = await fetch(`${s.base}/api/property-return?property=${id}&year=2025`); assert.equal(res.status, 200, await res.clone().text()); return ((await res.json()) as PropertyReturn).cash.find((y) => y.year === 2025) }
  const valid = await report()
  assert.match(JSON.stringify(valid), /"interestCents":74795/)
  sql(s, "UPDATE loans SET paid_out_on = '2025-10-99', ends_on = '2025-12-99'")
  assert.deepEqual(await report(), valid)
}))
