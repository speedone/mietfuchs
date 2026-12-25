// Einwendungen (#1016): Hinweis auf die verspätete, Vorbelegung und Prüfung des Fensters.
import { describe, expect, test } from 'vitest'
import { deadlineText, lateText, objectionBody, objectionFormOf, objectionVersion, sentDayText } from './objectionView'
import { versionFor } from '../../shared/objection.ts'
import type { ObjectionTenant, SettlementObjection } from './types'

const version = { sentAt: '2026-01-20', deadline: '2027-01-31', lastDay: '2027-02-01', earlier: false }
const adler: ObjectionTenant = { tenancyId: 'a', tenantName: 'Adler', versions: [version] }
const stored: SettlementObjection = { tenancyId: 'a', tenantName: 'Adler', ...version, id: 'o1', receivedOn: '2026-03-01', status: 'done', note: null }

describe('verspätet (§ 556 Abs. 3 Satz 6 BGB)', () => {
  test('erst nach dem letzten Tag der Frist, mit Satz 6 und der Näherung', () => {
    // Das Ende am Sonntag, 31.01.2027: Der Montag zählt noch (§ 193 BGB)
    expect(lateText('2027-02-01', version)).toBeNull()
    expect(lateText('2027-02-02', version)).toMatch(/^Vermutlich verspätet: .*bis etwa 31\.01\.2027.*nicht zu vertreten.*Satz 6.*Zugang.*§ 193 BGB.*keiner Entscheidung/)
    expect(lateText('2027-02-02', { deadline: '2027-01-29', lastDay: '2027-01-29' })).not.toContain('193')
    expect(lateText('', version)).toBeNull()
  })
  test('ohne Frist (Gewerbe) kein Hinweis', () => {
    expect(lateText('2030-01-01', { deadline: null, lastDay: null })).toBeNull()
    expect(deadlineText({ sentAt: '2026-01-20', deadline: null })).toBeNull()
    expect(deadlineText(version)).toBe('Einwendungsfrist bis etwa 31.01.2027, gerechnet ab dem Versand am 20.01.2026.')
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

test('Welche Fassung gilt, sagt der Tag des Eingangs; ohne passende die älteste, damit die Prüfung sie nennt', () => {
  const old = { ...version, earlier: true }
  const corrected = { ...version, sentAt: '2026-03-20' }
  const both = [corrected, old]
  expect(versionFor(both, '')).toBe(corrected)
  expect(versionFor(both, '2026-03-20')).toBe(corrected)
  expect(versionFor(both, '2026-03-19')).toBe(old)
  expect(versionFor(both, '2026-01-01')).toBe(old)
  expect(versionFor([], '2026-01-01')).toBeNull()
})
test('Ein unveränderter Tag vor einem später berichtigten Versanddatum hindert „Erledigt“ nicht', () => {
  const form = { tenancyId: 'a', receivedOn: '2026-03-01', status: 'done' as const, note: '' }
  expect(objectionBody(form, '2026-03-10', '2026-04-01', '2026-03-01')).toHaveProperty('body')
  expect(objectionBody({ ...form, receivedOn: '2026-03-02' }, '2026-03-10', '2026-04-01', '2026-03-01')).toHaveProperty('problems')
})
test('Bearbeiten: Ein geänderter Tag wählt die Fassung neu, der gespeicherte und ein leerer behalten sie', () => {
  const old = { ...version, earlier: true }
  const corrected = { ...version, sentAt: '2026-03-20' }
  const tenants = [{ ...adler, versions: [corrected, old] }]
  const late = { ...stored, ...corrected, receivedOn: '2026-03-25' }
  const at = (o: SettlementObjection | null, receivedOn: string, list = tenants) => objectionVersion(o, list, { tenancyId: 'a', receivedOn })
  expect(at(late, '2026-03-01')).toBe(old)
  expect(at({ ...stored, ...old, receivedOn: '2026-03-19' }, '2026-03-30')).toBe(corrected)
  expect(at(late, '2026-03-25')).toBe(late)
  expect(at(late, '')).toBe(late)
  // Kein Versand mehr eingetragen: die gespeicherte
  expect(at(late, '2026-03-01', [])).toBe(late)
  expect(at(null, '2026-03-01')).toBe(old)
  expect(at(null, '', [])).toBeNull()
})

// #1374: ein gespeichertes Versanddatum, das kein Tag ist
describe('Versanddatum unlesbar', () => {
  test('kein geratenes Datum, sondern ein Satz, der sagt, wo es zu berichtigen ist', () => {
    const text = deadlineText({ sentAt: '2025-07', deadline: null, sentAtUnreadable: true })
    expect(text).toBe('Das Versanddatum dieser Abrechnung („2025-07“) lässt sich nicht als Datum lesen. Deshalb nennt Mietfuchs keine Einwendungsfrist. Tragen Sie das Versanddatum an der Abrechnung neu ein.')
    expect(deadlineText({ sentAt: '', deadline: null, sentAtUnreadable: true })).toMatch(/^Das Versanddatum dieser Abrechnung lässt sich nicht/)
    expect(deadlineText({ sentAt: '2026-01-20', deadline: '2027-01-20' })).toMatch(/bis etwa 20\.01\.2027/)
    // Eine frühere Fassung lässt sich nicht mehr ändern: nur der Wert und die Folge, keine Aufforderung.
    expect(deadlineText({ sentAt: '2025-07', deadline: null, sentAtUnreadable: true, earlier: true })).toBe('Das Versanddatum dieser früheren Fassung („2025-07“) lässt sich nicht als Datum lesen. Deshalb nennt Mietfuchs keine Einwendungsfrist.')
    expect(deadlineText({ sentAt: '', deadline: null, sentAtUnreadable: true, earlier: false })).toMatch(/Tragen Sie das Versanddatum an der Abrechnung neu ein\.$/)
    expect(sentDayText('2025-13-01')).toBe('„2025-13-01“')
    expect(sentDayText('2026-01-20')).toBe('20.01.2026')
    expect(lateText('2027-02-02', { deadline: null, lastDay: null })).toBeNull()
  })
})
