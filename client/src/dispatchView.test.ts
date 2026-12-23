import { expect, test } from 'vitest'
import { commonLabel, DELIVERY_MAX, dispatchBody, dispatchFormOf, dispatchText, groupsText, settlementDispatch, tenantDispatchLine } from './dispatchView'

const statements = [{ tenancyId: 'a', tenantName: 'Adler' }, { tenancyId: 'b', tenantName: 'Berger' }]
const own = (sentAt: string | null, delivery: string | null = null) => ({ tenancyId: 'b', ownDate: true, sentAt, delivery })
const at = (sentAt: string | null, dispatches?: ReturnType<typeof own>[]) => {
  const o = settlementDispatch({ closed: { closedAt: '2026-01-10T00:00:00.000Z', sentAt, ...(dispatches ? { dispatches } : {}) }, statements })
  if (!o) throw new Error('kein Versand')
  return o
}

test('Der Stand in Worten: ohne Abweichung wie bisher, sonst mit Namen', () => {
  expect(settlementDispatch({ closed: null, statements })).toBeNull()
  expect(dispatchText(at(null))).toBe('noch nicht versendet')
  expect(dispatchText(at('2026-01-20'))).toBe('versendet am 20.01.2026')
  expect(dispatchText(at('2026-01-20', [own(null)]))).toBe('noch nicht versendet an Berger')
  expect(dispatchText(at('2026-01-20', [own('2026-02-10')]))).toBe('zuletzt versendet am 10.02.2026')
  expect(dispatchText(at(null, [own('2026-02-10')]))).toBe('noch nicht versendet an Adler')
  expect(groupsText(at('2026-01-20', [own('2026-02-10')]))).toBe('Adler am 20.01.2026, Berger am 10.02.2026')
})

test('Beim Mieter steht nur, was eingetragen ist', () => {
  const line = (d: ReturnType<typeof own>) => tenantDispatchLine({ sentAt: '2026-01-20', dispatches: [d] }, 'b')
  expect(tenantDispatchLine({ sentAt: '2026-01-20' }, 'b')).toBeNull()
  expect(tenantDispatchLine(null, 'b')).toBeNull()
  expect(line(own(null))).toBe('noch nicht versendet')
  expect(line(own('2026-02-10', 'Einwurf mit Zeugen'))).toBe('versendet am 10.02.2026; Zustellung: Einwurf mit Zeugen')
  expect(tenantDispatchLine({ sentAt: null, dispatches: [{ tenancyId: 'b', ownDate: false, sentAt: null, delivery: 'Post' }] }, 'b')).toBe('Zustellung: Post')
})

test('Fenster „Versand“: Vorgabe, Prüfung und Rumpf', () => {
  expect(dispatchFormOf(undefined)).toEqual({ mode: 'common', sentAt: '', delivery: '' })
  expect(dispatchFormOf(own(null)).mode).toBe('none')
  expect(dispatchFormOf(own('2026-02-10')).mode).toBe('own')
  expect(commonLabel('2026-01-20')).toBe('Wie die übrigen: am 20.01.2026')
  const body = (f: Parameters<typeof dispatchBody>[0]) => dispatchBody(f, '2025-12-31', '2026-03-01')
  // Ein stehengebliebenes Datum zählt nur bei „an einem anderen Tag“.
  expect(body({ mode: 'none', sentAt: '2026-02-10', delivery: '  ' })).toEqual({ body: { ownDate: true, sentAt: null, delivery: null } })
  // Was nicht versendet ist, ist auch nicht zugestellt.
  expect(body({ mode: 'none', sentAt: '', delivery: 'Einwurf' })).toEqual({ body: { ownDate: true, sentAt: null, delivery: null } })
  expect(body({ mode: 'common', sentAt: '2026-02-10', delivery: ' Post ' })).toEqual({ body: { ownDate: false, sentAt: null, delivery: 'Post' } })
  expect(body({ mode: 'own', sentAt: '2026-02-10', delivery: '' })).toEqual({ body: { ownDate: true, sentAt: '2026-02-10', delivery: null } })
  expect(body({ mode: 'own', sentAt: '', delivery: '' })).toMatchObject({ problems: [{ field: 'sentAt' }] })
  expect(body({ mode: 'own', sentAt: '2026-04-01', delivery: 'x'.repeat(DELIVERY_MAX + 1) })).toMatchObject({ problems: [{ field: 'sentAt' }, { field: 'delivery' }] })
})
