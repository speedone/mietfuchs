// Versand je Mieter (#699, shared/sentAt.ts): Ohne Abweichung gilt das gemeinsame Datum; die Abrechnung ist erst versendet,
// wenn jeder Mieter ein Datum hat.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dispatchOverview, tenantSentAt } from '../../shared/sentAt.ts'
import type { SettlementDispatch } from '../../shared/types.ts'

const A = { tenancyId: 'a' }
const B = { tenancyId: 'b' }
const own = (tenancyId: string, sentAt: string | null): SettlementDispatch => ({ tenancyId, ownDate: true, sentAt, delivery: null })

test('ohne Abweichung gilt das gemeinsame Datum für jeden Mieter', () => {
  assert.equal(tenantSentAt({ sentAt: '2026-03-01' }, 'a'), '2026-03-01')
  assert.deepEqual(dispatchOverview({ sentAt: '2026-03-01' }, [A, B]), { complete: true, partly: false, missing: [], last: '2026-03-01', groups: [{ sentAt: '2026-03-01', tenants: [A, B] }] })
  assert.deepEqual(dispatchOverview({ sentAt: null }, [A, B]), { complete: false, partly: false, missing: [A, B], last: null, groups: [] })
})

test('eine Notiz zur Zustellung ändert das Datum nicht', () => {
  const closed = { sentAt: '2026-03-01', dispatches: [{ tenancyId: 'a', ownDate: false, sentAt: null, delivery: 'Einwurf' }] }
  assert.equal(tenantSentAt(closed, 'a'), '2026-03-01')
  assert.equal(dispatchOverview(closed, [A, B]).complete, true)
})

test('„noch nicht versendet“ hält die Abrechnung offen und nennt den Mieter', () => {
  const o = dispatchOverview({ sentAt: '2026-03-01', dispatches: [own('b', null)] }, [A, B])
  assert.deepEqual([o.complete, o.partly, o.missing, o.last], [false, true, [B], '2026-03-01'])
})

test('eigene Daten für alle machen sie ohne gemeinsames Datum vollständig', () => {
  const o = dispatchOverview({ sentAt: null, dispatches: [own('a', '2026-04-02'), own('b', '2026-03-05')] }, [A, B])
  assert.equal(o.complete, true)
  assert.equal(o.last, '2026-04-02')
  assert.deepEqual(o.groups.map((g) => g.sentAt), ['2026-03-05', '2026-04-02'])
})

test('ohne lesbare Mieter zählt das gemeinsame Datum', () => {
  assert.equal(dispatchOverview({ sentAt: '2026-03-01' }, []).complete, true)
  assert.equal(dispatchOverview({ sentAt: null }, []).complete, false)
})

test('#699: Ist der einzige Mieter „noch nicht versendet“, wird er trotz gemeinsamem Datum genannt', () => {
  const o = dispatchOverview({ sentAt: '2026-01-20', dispatches: [{ tenancyId: 'b', ownDate: true, sentAt: null, delivery: null }] }, [{ tenancyId: 'b' }])
  assert.deepEqual([o.complete, o.partly, o.missing.length, o.last], [false, true, 1, null])
})

test('fehlt das Feld sentAt, ist die Abrechnung nicht versendet', () => {
  const old = {} as { sentAt: string | null }
  assert.equal(tenantSentAt(old, 'a'), null)
  for (const tenants of [[], [{ tenancyId: 'a' }]]) assert.deepEqual([dispatchOverview(old, tenants).complete, dispatchOverview(old, tenants).last], [false, null])
})
