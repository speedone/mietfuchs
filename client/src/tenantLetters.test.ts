// Brief an mehrere Mieter (#1227), ohne DOM.
import { expect, test } from 'vitest'
import { EMPTY_FREE_LETTER } from '../../shared/freeLetter.ts'
import { freeLetter } from './freeLetter'
import { groupState, letterGroup, pickedRecipients, rowNote, toggleGroup, wholeKeys } from './tenantLetters'
import type { Property, Settings, Tenancy, Unit } from './types'

const SETTINGS = { landlordName: 'Petra Vermieterin', landlordAddress: 'Gartenweg 3, 54321 Beispielstadt', landlordContact: '', iban: '', paymentDeadlineDays: 30 } as unknown as Settings
const property = { id: 'h', name: 'Haus Birke', address: 'Lindenweg 12, 12345 Musterstadt' } as unknown as Property
const unit = (n: number, over: Partial<Unit> = {}) => ({ id: `u${n}`, propertyId: 'h', name: `WE ${n}`, ...over }) as unknown as Unit
const tenancy = (n: number, tenantName: string, over: Partial<Tenancy> = {}) => ({ id: `t${n}`, unitId: `u${n}`, tenantName, start: '2020-01-01', end: null, ...over }) as unknown as Tenancy
const today = '2026-12-24'

test('#1227 zehn Wohnungen, zwei leer, eine Garage desselben Mieters: jeder Mieter genau ein Brief', () => {
  const units = [...Array.from({ length: 10 }, (_, k) => unit(k + 1)), unit(11, { name: 'Garage 1', kind: 'stellplatz' })]
  const tenancies = [...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => tenancy(n, `Mieter ${n}`)), tenancy(11, ' mieter  3 '), tenancy(9, 'Ausgezogen', { end: '2026-06-30' })]
  const g = letterGroup({ property, units, tenancies, settings: SETTINGS, today })
  const to = pickedRecipients([g], new Set(wholeKeys(g)))
  expect(to.map((r) => r.name)).toEqual([1, 2, 3, 4, 5, 6, 7, 8].map((n) => `Mieter ${n}`))
  const garage = g.rows.find((r) => r.recipient.unitName === 'Garage 1')
  expect(garage?.whole).toBe(false)
  const all = new Set(wholeKeys(g))
  expect(garage && rowNote(garage, all)).toBe('bekommt den Brief schon für WE 3')
  all.delete('t3')
  expect(garage && rowNote(garage, all)).toBe('bekommt keinen Brief, WE 3 ist abgewählt')
  all.add('t11')
  expect(garage && rowNote(garage, all)).toBe('')
  // § 568 BGB gilt nur für Wohnraum
  expect([garage?.recipient.residential, g.rows[0]?.recipient.residential]).toEqual([false, true])
  expect(g.rows.some((r) => r.recipient.name === 'Ausgezogen')).toBe(false)
  // Kein Brief nennt Angaben eines anderen
  const texts = { ...EMPTY_FREE_LETTER, subject: 'Für {Name}', body: '{Name}, {Wohnung}, {Objekt}, {Datum}' }
  for (const r of to) {
    const text = JSON.stringify(freeLetter(texts, r))
    for (const other of to) if (other !== r) { expect(text).not.toContain(other.name); expect(text).not.toContain(other.unitName) }
  }
})

test('#1227 nur eine Garage: Ihr Mieter bekommt den Brief; künftige und gekündigte stehen mit Vermerk da', () => {
  const g = letterGroup({
    property, units: [unit(1), unit(2), unit(3, { name: 'Garage' })], settings: SETTINGS, today,
    tenancies: [tenancy(1, 'Neu', { start: '2027-02-01' }), tenancy(2, 'Geht', { end: '2027-01-31' }), tenancy(3, 'Nur Garage')],
  })
  expect(g.rows.map((r) => [r.recipient.name, rowNote(r, new Set()), r.whole])).toEqual([['Neu', 'Einzug am 01.02.2027', false], ['Geht', 'endet am 31.01.2027', true], ['Nur Garage', '', true]])
})

test('#1227 zwei Wohnungen mit gleichem Namen sind zwei Mieter und bekommen beide Post', () => {
  const g = letterGroup({ property, units: [unit(1), unit(2)], tenancies: [tenancy(1, 'Müller'), tenancy(2, 'Müller')], settings: SETTINGS, today })
  expect(wholeKeys(g)).toEqual(['t1', 't2'])
})

test('#1227 „Ganzes Objekt“ an, teils, aus', () => {
  const g = letterGroup({ property, units: [unit(1), unit(2)], tenancies: [tenancy(1, 'A'), tenancy(2, 'B')], settings: SETTINGS, today })
  expect(groupState(g, new Set())).toBe('none')
  expect(groupState(g, new Set(['t1']))).toBe('some')
  const all = toggleGroup(g, new Set(['t1', 'x']))
  expect(groupState(g, all)).toBe('all')
  expect([...toggleGroup(g, all)]).toEqual(['x'])
})
