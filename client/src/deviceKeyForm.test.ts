// Formularlogik zum Schlüssel nach Anzahl der Geräte (#801, Entwurf 7): welche Arten angeboten werden, was die Auswahl
// bei einer gespeicherten Art ohne Geräte zeigt, und die Frage nach der Vereinbarung im Mietvertrag.
import { expect, test } from 'vitest'
import type { Equipment, Tenancy, Unit } from './types'
import { calendarPeriod, calendarYearPeriod } from '../../shared/period.ts'
import { DEVICE_KEY_KINDS } from '../../shared/deviceKey.ts'
import { EMPTY_ITEM_FORM, aiKeyOptions, buildCostItemBody, costKeyOptions, itemToForm, type ItemForm } from './costForm'
import { costDeviceKinds, deviceAgreementOf, deviceKindOptions, withDeviceAgreement, withKeyAgreed } from './deviceKeyForm'

const unit = (id: string, name: string): Unit => ({ propertyId: 'objekt-1', id, name, areaM2: 50, participates: true })
const UNITS = [unit('u1', 'EG'), unit('u2', 'OG')]
const tenancy = (id: string, unitId: string, tenantName: string): Tenancy => ({
  id, unitId, tenantName, persons: 1, personHistory: [], start: '2020-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [],
})
const TENANCIES = [tenancy('t1', 'u1', 'Anna Becker'), tenancy('t2', 'u2', 'Jonas Hartmann')]
const PERIOD = calendarYearPeriod(2025)
const device = (patch: Partial<Equipment>): Equipment => ({ id: 'e', propertyId: 'objekt-1', unitId: 'u1', kind: 'smokeAlarm', label: '', quantity: 1, ...patch })
const form = (patch: Partial<ItemForm> = {}): ItemForm => ({ ...EMPTY_ITEM_FORM, category: 'Sonstige Betriebskosten', description: 'Wartung', amount: '40,00', key: 'devices', deviceKind: 'smokeAlarm', ...patch })

test('Arten im Objekt: nur Geräte an einer Wohnung, die im Schlüssel zählen, in der Reihenfolge des Katalogs', () => {
  expect(costDeviceKinds([])).toEqual([])
  expect(costDeviceKinds([
    device({ kind: 'windows' }), device({ kind: 'smokeAlarm' }), device({ kind: 'smokeAlarm', unitId: 'u2' }),
    device({ kind: 'extinguisher', unitId: null }), device({ kind: 'kitchen', ownership: 'tenant' }), device({ kind: 'other' }),
    device({ kind: 'stove', responsible: 'tenant' }), device({ kind: 'bathroom', quantity: 0 }),
  ])).toEqual(['smokeAlarm', 'windows'])
})

test('Schlüssel: „nach Anzahl der Geräte“ nur mit Geräten im Objekt oder wenn gespeichert; die KI-Zeile ebenso', () => {
  expect(costKeyOptions([], 'area')).not.toContain('devices')
  expect(costKeyOptions([], 'area', false, ['smokeAlarm'])).toContain('devices')
  expect(costKeyOptions([], 'devices')).toContain('devices')
  expect(aiKeyOptions('area')).not.toContain('devices')
  expect(aiKeyOptions('area', [], ['smokeAlarm'])).toContain('devices')
  expect(aiKeyOptions('devices')).toContain('devices')
})

test('Art der Geräte: die gespeicherte steht immer in der Auswahl, ohne Geräte mit Zusatz', () => {
  expect(deviceKindOptions(['smokeAlarm', 'windows'], '')).toEqual([
    { value: 'smokeAlarm', label: 'Rauchwarnmelder' }, { value: 'windows', label: 'Fenster' },
  ])
  expect(deviceKindOptions(['windows'], 'smokeAlarm')).toEqual([
    { value: 'windows', label: 'Fenster' }, { value: 'smokeAlarm', label: 'Rauchwarnmelder (keine Geräte)' },
  ])
  // Durchsicht K5: auch mit Zusatz höchstens rund 30 Zeichen, sonst schneidet das Feld ab; am längsten ist
  // „Warmwasserbereiter (keine Geräte)“ mit 33.
  for (const k of DEVICE_KEY_KINDS) for (const o of deviceKindOptions([], k)) expect(o.label.length, o.label).toBeLessThanOrEqual(33)
})

test('Vereinbarung: ohne Liste „Nein oder weiß nicht“, alle Mieter „Ja, bei allen“, sonst „Bei einzelnen“', () => {
  expect(deviceAgreementOf(form(), UNITS, TENANCIES, PERIOD)).toBe('none')
  expect(deviceAgreementOf(form({ keyAgreed: ['t1'] }), UNITS, TENANCIES, PERIOD)).toBe('some')
  expect(deviceAgreementOf(form({ keyAgreed: ['t1', 't2'] }), UNITS, TENANCIES, PERIOD)).toBe('all')
  // „Bei einzelnen“ bleibt gewählt, auch bevor ein Mieter angehakt ist.
  const some = withDeviceAgreement(form(), 'some', UNITS, TENANCIES, PERIOD)
  expect(deviceAgreementOf(some, UNITS, TENANCIES, PERIOD)).toBe('some')
  expect(withDeviceAgreement(form(), 'all', UNITS, TENANCIES, PERIOD).keyAgreed).toEqual(['t1', 't2'])
  expect(withDeviceAgreement(form({ keyAgreed: ['t1'] }), 'none', UNITS, TENANCIES, PERIOD).keyAgreed).toEqual([])
  expect(withKeyAgreed(some, 't2', true).keyAgreed).toEqual(['t2'])
  expect(withKeyAgreed(form({ keyAgreed: ['t1', 't2'] }), 't1', false).keyAgreed).toEqual(['t2'])
})

test('Rumpf: Art und Vereinbarung nur beim Schlüssel nach Geräten, die Vereinbarung nur mit Mietern der Position', () => {
  const built = buildCostItemBody(form({ keyAgreed: ['t1', 'fremd'] }), UNITS, PERIOD, TENANCIES)
  if (!('body' in built)) throw new Error(built.error)
  expect(built.body.deviceKind).toBe('smokeAlarm')
  expect(built.body.keyAgreedTenancyIds).toEqual(['t1'])
  const none = buildCostItemBody(form({ deviceKind: '' }), UNITS, PERIOD, TENANCIES)
  expect('error' in none && none.error).toMatch(/Art der Geräte/)
  const area = buildCostItemBody(form({ key: 'area', keyAgreed: ['t1'] }), UNITS, PERIOD, TENANCIES)
  if (!('body' in area)) throw new Error(area.error)
  expect('deviceKind' in area.body || 'keyAgreedTenancyIds' in area.body).toBe(false)
})

test('Gespeicherte Position: Art und Vereinbarung im Formular', () => {
  const f = itemToForm({
    id: 'c1', propertyId: 'objekt-1', period: calendarPeriod(2025), category: 'Sonstige Betriebskosten', description: 'Wartung', amountCents: 4000,
    key: 'devices', deviceKind: 'windows', keyAgreedTenancyIds: ['t2'],
  })
  expect([f.deviceKind, f.keyAgreed, f.deviceAgreement]).toEqual(['windows', ['t2'], ''])
})
