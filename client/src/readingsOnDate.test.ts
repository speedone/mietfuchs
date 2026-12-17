import { describe, expect, test } from 'vitest'
import { buildOnDateBody, onDateCreatedText, onDateQuestion, type OnDateForm } from './readingsOnDate'
import type { Meter, Reading } from './types'

const meter = (id: string, name: string, over: Partial<Meter> = {}): Meter => ({
  id, propertyId: 'p1', name, unitId: null, type: 'kaltwasser', unit: 'm³', ...over,
} as Meter)
const reading = (meterId: string, date: string, value: number): Reading => ({ id: `${meterId}-${date}`, meterId, date, value } as Reading)
const meters = [meter('m1', 'Hauptzähler'), meter('m2', 'Wohnung 1 Kaltwasser')]

describe('Zählerstände zu einem Stichtag (#1004)', () => {
  test('schickt nur ausgefüllte Zeilen, als Zahl gelesen', () => {
    const form: OnDateForm = { date: '2025-12-31', values: { m1: '1.234,5', m2: '  ' } }
    expect(buildOnDateBody(form, meters)).toEqual({ body: { date: '2025-12-31', readings: [{ meterId: 'm1', value: 1234.5 }] } })
  })

  test('meldet fehlendes Datum, keinen Stand und jede Zeile ohne Zahl mit dem Namen des Zählers', () => {
    expect(buildOnDateBody({ date: '', values: {} }, meters)).toEqual({ problems: [
      { field: 'date', short: 'Datum fehlt', text: 'Bitte das Datum der Ablesung angeben.' },
      { text: 'Bitte tragen Sie mindestens einen Zählerstand ein.' },
    ] })
    const checked = buildOnDateBody({ date: '2025-12-31', values: { m1: 'abc', m2: '-3' } }, meters)
    expect(checked).toEqual({ problems: [
      { field: 'value:m1', short: 'Keine Zahl', text: 'Hauptzähler: Den Zählerstand bitte als Zahl angeben, z. B. 1.234,5.' },
      { field: 'value:m2', short: 'Keine Zahl', text: 'Wohnung 1 Kaltwasser: Den Zählerstand bitte als Zahl angeben, z. B. 1.234,5.' },
    ] })
  })

  test('fragt mit den Sätzen der einzelnen Ablesung, je Zähler mit Namen, sonst nicht', () => {
    const readings = [reading('m1', '2024-12-31', 100), reading('m2', '2024-12-31', 50)]
    const body = { date: '2025-12-31', readings: [{ meterId: 'm1', value: 90 }, { meterId: 'm2', value: 60 }] }
    const q = onDateQuestion(body, meters, readings, '2026-01-10')
    expect(q?.title).toBe('Zählerstände trotzdem anlegen?')
    expect(q?.confirmLabel).toBe('Trotzdem anlegen')
    expect(q?.lines).toEqual(['Hauptzähler: Der Stand 90 m³ liegt unter dem vorigen Stand 100 m³ vom 31.12.2024; der Verbrauch dazwischen wäre negativ. Wurde der Zähler getauscht, erfassen Sie den Wechsel auf der Seite „Zähler“ als Ablesung mit dem Haken „Zählerwechsel“; hier lassen Sie das Feld dann leer.'])
    expect(onDateQuestion({ ...body, readings: [{ meterId: 'm2', value: 60 }] }, meters, readings, '2026-01-10')).toBeNull()
  })

  test('nennt die Zahl in der Bestätigung', () => {
    expect(onDateCreatedText(1, '2025-12-31')).toBe('1 Zählerstand zum 31.12.2025 angelegt.')
    expect(onDateCreatedText(12, '2025-12-31')).toBe('12 Zählerstände zum 31.12.2025 angelegt.')
  })
})
