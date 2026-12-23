// Einwendungen (#1016): Hinweis auf die verspätete, Vorbelegung und Prüfung des Fensters.
import { describe, expect, test } from 'vitest'
import { deadlineText, lateText, objectionBody, objectionFormOf } from './objectionView'
import type { ObjectionTenant, SettlementObjection } from './types'

const adler: ObjectionTenant = { tenancyId: 'a', tenantName: 'Adler', sentAt: '2026-01-20', deadline: '2027-01-31', earlier: false }
const stored: SettlementObjection = { ...adler, id: 'o1', receivedOn: '2026-03-01', status: 'done', note: null }

describe('verspätet (§ 556 Abs. 3 Satz 6 BGB)', () => {
  test('erst nach dem letzten Tag der Frist, mit Satz 6 und der Näherung', () => {
    expect(lateText('2027-01-31', '2027-01-31')).toBeNull()
    expect(lateText('2027-02-01', '2027-01-31')).toMatch(/am 31\.01\.2027.*nicht zu vertreten.*Satz 6.*Zugang/)
    expect(lateText('', '2027-01-31')).toBeNull()
  })
  test('ohne Frist (Gewerbe) kein Hinweis', () => {
    expect(lateText('2030-01-01', null)).toBeNull()
    expect(deadlineText({ sentAt: '2026-01-20', deadline: null })).toBeNull()
    expect(deadlineText(adler)).toBe('Einwendungsfrist bis 31.01.2027, gerechnet ab dem Versand am 20.01.2026.')
  })
})

describe('Fenster', () => {
  test('ein einziger Mieter ist gewählt, mehrere nicht; der Stand beginnt offen', () => {
    expect(objectionFormOf(null, [adler])).toEqual({ tenancyId: 'a', receivedOn: '', status: 'open', note: '' })
    expect(objectionFormOf(null, [adler, { ...adler, tenancyId: 'b' }]).tenancyId).toBe('')
    expect(objectionFormOf(stored, []).status).toBe('done')
  })
  test('prüft Mieter und Tag, eine verspätete wird angenommen', () => {
    const form = { tenancyId: 'a', receivedOn: '2027-03-01', status: 'open' as const, note: ' x ' }
    expect(objectionBody(form, '2026-01-20', '2027-03-01')).toEqual({ body: { ...form, note: 'x' } })
    const fields = (r: ReturnType<typeof objectionBody>) => ('problems' in r ? r.problems.map((p) => p.field) : [])
    expect(fields(objectionBody({ ...form, tenancyId: '', receivedOn: '' }, null, '2027-03-01'))).toEqual(['tenancyId', 'receivedOn'])
    expect(fields(objectionBody({ ...form, receivedOn: '2027-03-02' }, null, '2027-03-01'))).toEqual(['receivedOn'])
    expect(fields(objectionBody({ ...form, receivedOn: '2026-01-19' }, '2026-01-20', '2027-03-01'))).toEqual(['receivedOn'])
  })
})
