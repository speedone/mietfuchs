// Art der Arbeitskosten im Kostenformular (#698): Vorschlag, eigene Wahl, gespeicherte Position ohne Angabe, Übernahme.
import { expect, test } from 'vitest'
import { buildCostItemBody, EMPTY_ITEM_FORM, itemToForm, laborKindOf, showsLaborKind, type ItemForm } from './costForm'
import type { CostItem, Unit } from './types'
import { calendarPeriod } from '../../shared/period.ts'

const UNITS: Unit[] = [{ propertyId: 'o', id: 'u1', name: 'EG', areaM2: 50, participates: true }]
const form = (patch: Partial<ItemForm> = {}): ItemForm => ({ ...EMPTY_ITEM_FORM, category: 'Hauswart', description: 'Hausmeister', amount: '100,00', ...patch })
const item = (patch: Partial<CostItem> = {}): CostItem => ({ id: 'k', propertyId: 'o', period: calendarPeriod(2025), category: 'Hauswart', description: 'Hausmeister', amountCents: 10000, key: 'area', ...patch })
const body = (f: ItemForm) => { const r = buildCostItemBody(f, UNITS, 2025); if ('error' in r) throw new Error(r.error); return r.body }

test('ohne Lohnanteil kein Feld und keine Angabe im Rumpf', () => {
  expect(showsLaborKind(form())).toBe(false)
  expect(showsLaborKind(form({ labor35a: '0' }))).toBe(false)
  expect(body(form())).not.toHaveProperty('labor35aKind')
})

test('neue Position: der Vorschlag folgt Kostenart und Beschreibung, bis eine Art gewählt ist', () => {
  const f = form({ labor35a: '80,00' })
  expect(laborKindOf(f)).toBe('dienstleistung')
  expect(laborKindOf({ ...f, category: 'Aufzug', description: 'Wartung' })).toBe('handwerk')
  expect(laborKindOf({ ...f, category: 'Sonstige Betriebskosten', description: 'Diverses' })).toBe('')
  const chosen = { ...f, labor35aKind: 'beschaeftigung' as const }
  expect(laborKindOf({ ...chosen, category: 'Aufzug' })).toBe('beschaeftigung')
  expect(body(chosen).labor35aKind).toBe('beschaeftigung')
  // bewusst „nicht angegeben“ leert
  expect(body({ ...f, labor35aKind: '' }).labor35aKind).toBeNull()
})

test('gespeichert mit Lohnanteil ohne Art: bleibt ohne, auch beim Speichern von etwas anderem', () => {
  const f = itemToForm(item({ labor35aCents: 8000 }))
  expect(laborKindOf(f)).toBe('')
  expect(body({ ...f, vendor: 'Neu' }).labor35aKind).toBeNull()
  expect(laborKindOf(itemToForm(item({ labor35aCents: 8000, labor35aKind: 'handwerk' })))).toBe('handwerk')
  // gespeichert ohne Lohnanteil: wird einer eingetragen, gilt der Vorschlag wie an einer neuen Position
  expect(laborKindOf({ ...itemToForm(item()), labor35a: '80,00' })).toBe('dienstleistung')
})
