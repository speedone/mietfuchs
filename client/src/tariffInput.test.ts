// Zähler mit zwei Tarifen (#1023): zwei Felder, gespeichert werden Summe und NT. Ohne zwei Tarife bleiben die Rümpfe gleich.
import { describe, expect, test } from 'vitest'
import { lastLowHint, asksTariffReason, emptyMeterForm, meterBody, meterToForm, withMeterType } from './meterForm'
import { askedTariffs, buildReadingBody, buildReadingUpdate, EMPTY_READING, readingsForQuestion, readingToForm } from './readingForm'
import { buildOnDateBody, onDateQuestion } from './readingsOnDate'
import { bothTariffsOn, isStandProblem, lowKey, parseTariffs, singleHintsOn, standText, tariffNote } from './tariffInput'
import { meterProblem, standOf } from './tenantChange'
import { emptySwapForm, swapBody } from './heatingForm'
import { readingQuestionLines } from '../../shared/readingQuestion.ts'
import type { Meter, Reading } from './types'

const meter: Meter = { id: 'm', propertyId: 'o', name: 'Strom', unitId: null, type: 'strom', unit: 'kWh', twoTariffs: true }
const single: Meter = { ...meter, id: 's', twoTariffs: undefined }
const last: Reading = { id: 'r1', meterId: 'm', date: '2024-12-31', value: 6000.5, lowValue: 2000.2 }

describe('zwei Felder, ein Stand', () => {
  test('Summe ohne Gleitkommarest, beide leer ist kein Stand, eines leer ist nie 0', () => {
    expect(parseTariffs('0,1', '0,2')).toEqual({ value: 0.3, lowValue: 0.2 })
    expect(parseTariffs('1.234,5', '0')).toEqual({ value: 1234.5, lowValue: 0 })
    expect(parseTariffs(' ', '')).toBeNull()
    expect(parseTariffs('5', '')).toMatchObject({ tariff: 'low', short: 'Stand NT fehlt' })
    expect(parseTariffs('', '5')).toMatchObject({ tariff: 'high', short: 'Stand HT fehlt' })
    expect(isStandProblem(parseTariffs('5', 'x'))).toBe(true)
  })
  test('Anzeige mit beiden Ständen, bei einem Tarif wie bisher', () => {
    expect(tariffNote(last)).toBe('HT 4.000,3, NT 2.000,2')
    expect(standText(last, 'kWh')).toBe('6.000,5 kWh (HT 4.000,3, NT 2.000,2)')
    expect(standText({ value: 12 }, 'm³')).toBe('12 m³')
  })
})

describe('Fenster der Ablesung', () => {
  test('beide Stände Pflicht, der Rumpf trägt Summe und NT', () => {
    const form = { ...EMPTY_READING, date: '2025-12-31', value: '5.000', lowValue: '2.500' }
    const asked = askedTariffs(form, meter, [last], null)
    expect(asked).toEqual({ value: true, oldEnd: false })
    expect(buildReadingBody(form, 'm', false, asked)).toEqual({ body: { meterId: 'm', date: '2025-12-31', value: 7500, lowValue: 2500, replacement: undefined, oldEndValue: undefined, note: undefined } })
    const missing = buildReadingBody({ ...form, lowValue: '' }, 'm', false, asked)
    expect('problems' in missing && missing.problems.map((p) => p.field)).toEqual(['lowValue'])
  })
  test('ein Tarif: der Rumpf kennt keine neuen Felder', () => {
    const form = { ...EMPTY_READING, date: '2025-12-31', value: '5' }
    const built = buildReadingBody(form, 's', false, askedTariffs(form, single, [], null))
    expect('body' in built && Object.keys(built.body).sort()).toEqual(['date', 'meterId', 'note', 'oldEndValue', 'replacement', 'value'])
  })
  test('Zählerwechsel von einem auf zwei Tarife: Endstand einfach, Startstand doppelt', () => {
    const form = { ...EMPTY_READING, date: '2025-06-30', replacement: true, newTwoTariffs: true, value: '1', lowValue: '2', oldEndValue: '900' }
    const asked = askedTariffs(form, single, [{ id: 'x', meterId: 's', date: '2024-12-31', value: 800 }], null)
    expect(asked).toEqual({ value: true, oldEnd: false })
    expect(buildReadingBody(form, 's', true, asked)).toMatchObject({ body: { value: 3, lowValue: 2, oldEndValue: 900, newTwoTariffs: true } })
    // Haken „Zählerwechsel“ wieder weg: wie bisher ein Stand
    expect(askedTariffs({ ...form, replacement: false }, single, [], null).value).toBe(false)
  })
  test('Zählerwechsel zwischen zwei Geräten mit zwei Tarifen fragt den Endstand doppelt, leer bleibt erlaubt', () => {
    const form = { ...EMPTY_READING, date: '2025-06-30', replacement: true, value: '0', lowValue: '0', oldEndValue: '5000', oldEndLowValue: '2500' }
    const asked = askedTariffs(form, meter, [last], null)
    expect(asked).toEqual({ value: true, oldEnd: true })
    expect(buildReadingBody(form, 'm', false, asked)).toMatchObject({ body: { value: 0, lowValue: 0, oldEndValue: 7500, oldEndLowValue: 2500 } })
    expect(buildReadingBody({ ...form, oldEndValue: '', oldEndLowValue: '' }, 'm', false, asked)).toMatchObject({ body: { oldEndValue: null } })
    const half = buildReadingBody({ ...form, oldEndLowValue: '' }, 'm', false, asked)
    expect('problems' in half && half.problems.map((p) => p.field)).toEqual(['oldEndLowValue'])
  })
  test('Bearbeiten zeigt HT und NT und schickt dieselben Werte zurück; vor dem Wechsel bleibt es ein Stand', () => {
    const swap: Reading = { id: 'r2', meterId: 'm', date: '2025-06-30', value: 3, lowValue: 1, replacement: true, oldEndValue: 7000.5, oldEndLowValue: 2500.2 }
    const form = readingToForm(swap)
    expect([form.value, form.lowValue, form.oldEndValue, form.oldEndLowValue]).toEqual(['2', '1', '4500,3', '2500,2'])
    const asked = askedTariffs(form, meter, [last, swap], swap)
    expect(buildReadingUpdate(form, asked)).toMatchObject({ body: { value: 3, lowValue: 1, oldEndValue: 7000.5, oldEndLowValue: 2500.2 } })
    // Ohne Umstellung ist ein Stand mit einem Wert die Summe, und das Feld heißt so
    const old: Reading = { id: 'r0', meterId: 'm', date: '2023-12-31', value: 5000 }
    const before = askedTariffs(readingToForm(old), meter, [old, last], old)
    expect(before).toEqual({ value: false, oldEnd: false, isSum: true })
    expect(buildReadingUpdate(readingToForm(old), before)).toMatchObject({ body: { value: 5000, valueIsSum: true } })
    // Hinter den Zählerwechsel gerückt fragt das Fenster HT und NT
    expect(askedTariffs({ ...readingToForm(old), date: '2025-09-30' }, meter, [old, last, swap], old)).toEqual({ value: true, oldEnd: false })
  })
})

describe('Formular des Zählers', () => {
  test('Umstellen auf einem Zählerwechsel: Der Hinweis nennt den Weg, falls schon der alte Zähler zwei Tarife hatte', () => {
    expect(lastLowHint({ date: '2025-06-30' })).not.toMatch(/Zählerwechsel/)
    expect(lastLowHint({ date: '2025-06-30', replacement: true })).toMatch(/Am 30\.06\.2025 steht ein Zählerwechsel.*löschen Sie dann zuerst/)
  })
  const named = { ...emptyMeterForm(), name: 'Strom' }
  test('zwei Tarife gibt es nur beim Strom; ohne sie bleibt der Rumpf wie bisher', () => {
    const two = { ...withMeterType(named, 'strom'), twoTariffs: true }
    expect(meterBody(two, null)).toMatchObject({ body: { twoTariffs: true } })
    const other = meterBody(withMeterType(two, 'kaltwasser'), null)
    expect('body' in other && 'twoTariffs' in other.body).toBe(false)
    const one = meterBody(withMeterType(named, 'strom'), null)
    expect('body' in one && 'twoTariffs' in one.body).toBe(false)
  })
  test('mit Ständen: voreingestellt führt der Weg über den Zählerwechsel, sonst nur mit ausdrücklicher Wahl', () => {
    const form = { ...meterToForm(single, true), twoTariffs: true }
    expect(asksTariffReason(form)).toBe(true)
    const refused = meterBody(form, null)
    expect('problems' in refused && refused.problems.map((p) => p.field)).toEqual(['twoTariffs'])
    expect(meterBody({ ...form, tariffReason: 'sum' }, null)).toMatchObject({ body: { twoTariffs: true, readingsAreSum: true } })
    expect(asksTariffReason({ ...meterToForm(single, false), twoTariffs: true })).toBe(false)
    // Schon umgestellt: keine Frage, die Angabe geht weiter mit
    expect(meterBody(meterToForm(meter, true), null)).toMatchObject({ body: { twoTariffs: true } })
  })
})

describe('bisher nur HT abgelesen', () => {
  const form = { ...meterToForm(single, true), twoTariffs: true, tariffReason: 'highOnly' as const }
  test('der Rumpf nennt den Stand NT am letzten alten Stand; ohne ihn wird gefragt', () => {
    const built = meterBody({ ...form, lastLow: '2.000,5' }, null)
    expect(built).toMatchObject({ body: { twoTariffs: true, lastLowValue: 2000.5 } })
    expect('body' in built && 'readingsAreSum' in built.body).toBe(false)
    for (const lastLow of ['', 'x', '-1']) {
      const refused = meterBody({ ...form, lastLow }, null)
      expect('problems' in refused && refused.problems.map((p) => p.field)).toEqual(['lastLow'])
    }
  })
})

describe('Umstellung auf zwei Tarife bearbeiten', () => {
  test('ein berichtigter Stand HT bleibt eine Umstellung und wird kein Zählerwechsel mit altem Endstand', () => {
    const swap: Reading = { id: 'r2', meterId: 'm', date: '2024-12-31', value: 6000, lowValue: 2000, replacement: true, oldEndValue: 4000 }
    const asked = askedTariffs(readingToForm(swap), meter, [swap], swap)
    expect(asked).toEqual({ value: true, oldEnd: false, switched: true })
    expect(buildReadingUpdate({ ...readingToForm(swap), value: '4.100' }, asked)).toMatchObject({ body: { value: 6100, lowValue: 2000, replacement: true, oldEndValue: 4100 } })
  })
})

describe('Stände vor der Umstellung', () => {
  const change: Reading = { id: 'r2', meterId: 'm', date: '2024-12-31', value: 6000, lowValue: 2000, replacement: true, oldEndValue: 4000 }
  const early: Reading = { id: 'r0', meterId: 'm', date: '2023-12-31', value: 3000 }
  test('eine neue Ablesung davor fragt einen Wert und sagt welchen; danach und ohne Umstellung beide', () => {
    const at = (date: string, readings: Reading[]) => askedTariffs({ ...EMPTY_READING, date }, meter, readings, null)
    expect(at('2024-06-30', [early, change])).toMatchObject({ value: false, hint: expect.stringMatching(/nur den Stand HT.*31\.12\.2024/) })
    expect(at('2025-06-30', [early, change])).toEqual({ value: true, oldEnd: false })
    expect(at('2024-06-30', [last])).toEqual({ value: true, oldEnd: false })
  })
  test('an der letzten Ablesung davor lässt sich NT nachtragen; leer bleibt sie HT allein', () => {
    const asked = (lowValue: string) => askedTariffs({ ...readingToForm(early), lowValue }, meter, [early, change], early)
    expect(asked('')).toEqual({ value: false, oldEnd: false, laterLow: true })
    expect(buildReadingUpdate(readingToForm(early), asked(''))).toMatchObject({ body: { value: 3000 } })
    const full = asked('1.200')
    expect(buildReadingUpdate({ ...readingToForm(early), lowValue: '1.200' }, full)).toMatchObject({ body: { value: 4200, lowValue: 1200 } })
    // Verglichen wird mit HT und NT der bisherigen Umstellung
    const lines = (low: number) => readingQuestionLines({ meterId: 'm', date: early.date, value: 3000 + low, lowValue: low, replacement: false }, readingsForQuestion([early, change], 'm', full, early.date, 'r0'), { today: '2026-01-05', editingId: 'r0' })
    expect(lines(1200)).toEqual([])
    expect(lines(2500).join()).toMatch(/Stand NT 2\.500 liegt über/)
    const older: Reading = { ...early, id: 'r9', date: '2022-12-31', value: 2000 }
    expect(askedTariffs(readingToForm(older), meter, [older, early, change], older).laterLow).toBeUndefined()
  })
})

describe('Summe statt HT eingetragen (1.8.0)', () => {
  // Der Zähler zeigt 1.8.0 8.000, HT 5.200, NT 2.800; davor HT 4.000, NT 2.000
  const before: Reading = { id: 'r', meterId: 'm', date: '2024-12-31', value: 6000, lowValue: 2000 }
  const lines = (high: number, low: number, previous: Reading[] = [before]) => readingQuestionLines({ meterId: 'm', date: '2025-12-31', value: high + low, lowValue: low, replacement: false }, previous, { today: '2026-01-05', unit: 'kWh', meterType: 'strom' })
  test('gefragt wird bei HT und bei NT, auch wenn kaum etwas verbraucht wurde', () => {
    expect(lines(8000, 2800).join()).toMatch(/Stand HT 8\.000 kWh .*Summe.*1\.8\.0/)
    expect(lines(6000, 2000)).toHaveLength(1)
    expect(lines(5200, 8000).join()).toMatch(/Stand NT 8\.000 kWh .*Summe/)
    // Vor der Umstellung war nur die Summe bekannt
    expect(lines(8000, 2800, [{ ...before, lowValue: undefined }])).toHaveLength(1)
  })
  test('nicht gefragt wird bei richtigen Ständen, am neuen Zähler und ohne Vorgänger', () => {
    expect(lines(5200, 2800)).toEqual([])
    expect(lines(1200, 800, [{ ...before, value: 15, lowValue: 5 }])).toEqual([])
    expect(lines(2400, 1600, [{ ...before, value: 2000, lowValue: 800 }])).toEqual([])
    expect(lines(8000, 2800, [])).toEqual([])
    expect(lines(500, 300, [{ ...before, value: 0, lowValue: 0 }])).toEqual([])
  })
})

describe('Heizungstausch', () => {
  test('ein Zähler mit zwei Tarifen gibt beide Stände mit, einer allein wird genannt', () => {
    const form = { ...emptySwapForm({ name: 'Gas' }), date: '2025-07-01', energy: 'heatPump' as const }
    const both = new Set(['m'])
    expect(swapBody({ ...form, meterValues: { m: '1.000', [lowKey('m')]: '500' } }, { energy: 'gas' }, [meter], both)).toMatchObject({ body: { meterReadings: [{ meterId: 'm', value: 1500, lowValue: 500 }] } })
    expect(swapBody({ ...form, meterValues: { m: '1.000' } }, { energy: 'gas' }, [meter], both)).toEqual({ error: expect.stringMatching(/Strom.*Stand NT/) })
    expect('error' in swapBody(form, { energy: 'gas' }, [meter], both)).toBe(false)
  })
})

describe('Stichtag und Mieterwechsel', () => {
  test('welche Zähler an einem Tag beide Stände brauchen', () => {
    const readings: Reading[] = [{ id: 'a', meterId: 'm', date: '2023-12-31', value: 1 }, last]
    expect([...bothTariffsOn([meter, single], readings, '2025-12-31')]).toEqual(['m'])
    expect([...bothTariffsOn([meter, single], readings, '2024-06-30')]).toEqual(['m'])
    const changed: Reading[] = [{ id: 'a', meterId: 'm', date: '2023-12-31', value: 1 }, { ...last, value: 6000, lowValue: 2000, replacement: true, oldEndValue: 4000 }]
    expect([...bothTariffsOn([meter, single], changed, '2024-06-30')]).toEqual([])
    expect([...singleHintsOn([meter, single], changed, '2024-06-30').keys()]).toEqual(['m'])
    expect([...bothTariffsOn([meter, single], readings, '')]).toEqual(['m'])
  })
  test('Stichtag: Rumpf, Meldung am richtigen Feld und Rückfrage bei vertauschten Ständen', () => {
    const both = new Set(['m'])
    const values = { m: '2.500', [lowKey('m')]: '4.500', s: '7' }
    const built = buildOnDateBody({ date: '2025-12-31', values }, [meter, single], both)
    expect(built).toEqual({ body: { date: '2025-12-31', readings: [{ meterId: 'm', value: 7000, lowValue: 4500 }, { meterId: 's', value: 7 }] } })
    if ('body' in built) expect(onDateQuestion(built.body, [meter, single], [last], '2026-01-05')?.lines.join()).toMatch(/Stand HT 2\.500 kWh liegt unter .* vertauscht/)
    const half = buildOnDateBody({ date: '2025-12-31', values: { m: '1' } }, [meter], both)
    expect('problems' in half && half.problems.map((p) => p.field)).toEqual(['low:m'])
  })
  test('Mieterwechsel: beide Stände oder keiner', () => {
    const both = new Set(['m'])
    expect(standOf('m', { m: '10', [lowKey('m')]: '5' }, both)).toEqual({ value: 15, lowValue: 5 })
    expect(standOf('s', { s: '10' }, both)).toEqual({ value: 10 })
    expect(meterProblem([meter], { m: '10' }, both)).toMatch(/Stand NT/)
    expect(meterProblem([meter], {}, both)).toBeNull()
  })
})
