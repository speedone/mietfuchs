// @vitest-environment jsdom
// Die Zelle „Umlageschlüssel“ einer ausgewerteten Position mit dem Schlüssel nach Anzahl der Geräte (#801, Entwurf 7):
// angeboten nur mit Geräten im Objekt, die Art angezeigt wie gemerkt, auch ohne Geräte dieser Art.
import { afterEach, expect, test } from 'vitest'
import { useState } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { EquipmentKind } from '../types'
import AiKeyCell, { type KeyCellValue } from './AiKeyCell'

afterEach(cleanup)

let last: KeyCellValue
function Harness({ initial, kinds }: { initial: KeyCellValue; kinds: EquipmentKind[] }) {
  const [p, setP] = useState(initial)
  last = p
  return <AiKeyCell position={p} units={[]} deviceKinds={kinds} onChange={(patch) => setP((x) => { last = { ...x, ...patch }; return last })} />
}
const row = (patch: Partial<KeyCellValue> = {}): KeyCellValue => ({ category: 'Sonstige Betriebskosten', key: 'area', allocation: null, externalTotalAmount: '', ...patch })
const select = (name: string) => screen.getByRole('combobox', { name }) as HTMLSelectElement

test('Ohne Geräte kein Schlüssel nach Geräten; mit einer Art ist sie beim Wählen gesetzt, im Zustand', () => {
  render(<Harness initial={row()} kinds={[]} />)
  expect([...select('Umlageschlüssel').options].map((o) => o.value)).not.toContain('devices')
  cleanup()
  render(<Harness initial={row()} kinds={['smokeAlarm']} />)
  fireEvent.change(select('Umlageschlüssel'), { target: { value: 'devices' } })
  expect(select('Art der Geräte').value).toBe('smokeAlarm')
  expect(last.allocation).toMatchObject({ key: 'devices', deviceKind: 'smokeAlarm' })
})

test('Mehrere Arten: die Auswahl beginnt mit „Bitte wählen“ wie im Kostenformular (Durchsicht K5)', () => {
  render(<Harness initial={row()} kinds={['smokeAlarm', 'windows']} />)
  fireEvent.change(select('Umlageschlüssel'), { target: { value: 'devices' } })
  const kind = select('Art der Geräte')
  expect(kind.value).toBe('')
  expect(kind.options[kind.selectedIndex]?.text).toBe('Bitte wählen')
})

test('Gemerkte Art ohne Geräte: angezeigt wie gemerkt, mit Zusatz', () => {
  const allocation = { key: 'devices' as const, meterType: null, directUnitId: null, customShares: null, participantUnitIds: null, externalBasis: null, deviceKind: 'windows' as const }
  render(<Harness initial={row({ key: 'devices', allocation })} kinds={['smokeAlarm']} />)
  const kind = select('Art der Geräte')
  expect(kind.value).toBe('windows')
  expect(kind.options[kind.selectedIndex]?.text).toBe('Fenster (keine Geräte)')
  fireEvent.change(kind, { target: { value: 'smokeAlarm' } })
  expect(last.allocation?.deviceKind).toBe('smokeAlarm')
})
