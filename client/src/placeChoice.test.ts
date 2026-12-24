import { expect, test } from 'vitest'
import type { Equipment } from '../../shared/types.ts'
import { deviceHint, placeChoice, whereHint } from './placeChoice'

type Eq = Pick<Equipment, 'id' | 'label' | 'unitId' | 'removedOn' | 'kind'>
const eq = (patch: Partial<Eq> = {}): Eq => ({ id: 'e1', label: 'Gastherme', unitId: 'u1', removedOn: null, kind: 'heating', ...patch })
const units = [{ id: 'u1', name: 'EG' }, { id: 'u2', name: 'OG' }]
const values = (o: readonly { value: string }[] | null) => o?.map((x) => x.value) ?? null

test('„Wo“ nennt bei zehn Wohnungen mit je acht Geräten nur Haus und Wohnungen (#1222)', () => {
  const many = Array.from({ length: 10 }, (_, i) => ({ id: `u${i}`, name: `Nr. ${i}` }))
  const devices = many.flatMap((u) => Array.from({ length: 8 }, (_, k) => eq({ id: `${u.id}-${k}`, unitId: u.id, label: `Gerät ${k}` })))
  const c = placeChoice(many, devices, 'unit:u3')
  expect(c.wheres).toHaveLength(11)
  expect(c.wheres.every((o) => o.value === '' || o.value.startsWith('unit:'))).toBe(true)
  expect(c.devices?.map((o) => o.label)).toEqual(['Kein Gerät', ...Array.from({ length: 8 }, (_, k) => `Gerät ${k}`)])
})

test('Das Gerät steht bei seiner Wohnung bzw. am Haus; ohne Geräte fehlt das Feld', () => {
  const lift = eq({ id: 'e2', label: 'Aufzug', unitId: null, kind: 'elevator' })
  expect(placeChoice(units, [eq(), lift], 'equipment:e1')).toMatchObject({ where: 'unit:u1', device: 'equipment:e1' })
  expect(placeChoice(units, [eq(), lift], 'equipment:e2')).toMatchObject({ where: '', device: 'equipment:e2' })
  expect(values(placeChoice(units, [eq(), lift], '').devices)).toEqual(['', 'equipment:e2'])
  expect(placeChoice(units, [eq(), lift], 'unit:u2').devices).toBeNull()
  expect(placeChoice(units, [], '', 'etw').wheres[0]?.label).toBe('Gemeinschaftseigentum')
})

test('Der gespeicherte Wert bleibt wählbar: ausgebautes und unbekanntes Gerät, unbekannte Wohnung', () => {
  const removed = eq({ id: 'e9', label: 'Alte Therme', removedOn: '2025-01-01' })
  expect(values(placeChoice(units, [eq(), removed], 'unit:u1').devices)).toEqual(['', 'equipment:e1'])
  expect(placeChoice(units, [removed], 'equipment:e9').devices?.at(-1)).toEqual({ value: 'equipment:e9', label: 'Alte Therme' })
  expect(placeChoice(units, [], 'equipment:weg').devices?.at(-1)).toEqual({ value: 'equipment:weg', label: 'Nicht mehr vorhanden' })
  expect(placeChoice(units, [], 'unit:weg').wheres.at(-1)).toEqual({ value: 'unit:weg', label: 'Nicht mehr vorhanden' })
})

test('Alle Geräte einer Art nur bei der Arbeit, am Haus und vor den Geräten', () => {
  const alarms = [eq({ id: 'a1', kind: 'smokeAlarm' }), eq({ id: 'a2', unitId: 'u2', kind: 'smokeAlarm' }), eq({ id: 'a3', kind: 'smokeAlarm', removedOn: '2025-01-01' })]
  expect(placeChoice(units, alarms, '').devices).toBeNull()
  expect(placeChoice(units, alarms, '', null, true).devices).toEqual([{ value: '', label: 'Kein Gerät' }, { value: 'kind:smokeAlarm', label: 'Alle Rauchwarnmelder (2)' }])
  expect(values(placeChoice(units, alarms, 'unit:u1', null, true).devices)).toEqual(['', 'equipment:a1'])
  // Gespeichert für eine Art, von der nur noch eines eingebaut ist
  expect(placeChoice(units, alarms.slice(0, 1), 'kind:smokeAlarm', null, true)).toMatchObject({ where: '', device: 'kind:smokeAlarm' })
})

test('Der Weg zu „Erledigt die Prüfung“ steht am Gerät, bis eines gewählt ist', () => {
  expect(deviceHint('inspection', '')).toMatch(/„Erledigt die Prüfung“/)
  expect(deviceHint('maintenance', 'unit:u1')).toMatch(/„Erledigt die Prüfung“/)
  expect(deviceHint('repair', '')).toBeUndefined()
  expect(deviceHint('inspection', 'equipment:e1')).toBeUndefined()
})

test('Am Haus sagt „Wo“, dass Geräte einer Wohnung bei ihrer Wohnung stehen; mit gewählter Wohnung oder gewähltem Gerät nicht', () => {
  const alarms = [eq({ id: 'a1', kind: 'smokeAlarm' }), eq({ id: 'a2', unitId: 'u2', kind: 'smokeAlarm' })]
  const lift = eq({ id: 'e2', label: 'Aufzug', unitId: null, kind: 'elevator' })
  const hint = (equipment: Eq[], place: string, kind: 'maintenance' | 'repair' = 'maintenance') => whereHint(kind, placeChoice(units, equipment, place, null, true), equipment)
  expect(hint([eq()], '')).toMatch(/Wählen Sie die Wohnung, dann das Gerät/)
  // Das Haus hat eigene Geräte oder „Alle Rauchwarnmelder“
  expect(hint(alarms, '')).toMatch(/Für das Gerät einer Wohnung wählen Sie zuerst die Wohnung/)
  expect(hint([eq(), lift], '')).toMatch(/Für das Gerät einer Wohnung wählen Sie zuerst die Wohnung/)
  expect(hint([lift], '')).toBeUndefined()
  expect(hint([lift, eq({ removedOn: '2025-01-01' })], '')).toBeUndefined()
  expect(hint([eq()], 'unit:u2')).toBeUndefined()
  expect(hint([eq(), lift], 'equipment:e2')).toBeUndefined()
  expect(hint([eq()], '', 'repair')).toBeUndefined()
})
