import { describe, expect, it } from 'vitest'
import type { CostItem, CostsByUnit, Equipment, WorkEntry } from '../../shared/types.ts'
import {
  costsChartOf, placeOfWork, withDuty, withKind, withPlace, workBody, workCostChoices, workCostEmptyText, workDeleteQuestion, workDutyOptions, workDutyTargets, workFormOf,
  workPlaceOptions, workPresetForDuties, workRows,
} from './workForm'
import { DUTY_SPECS, type DutyKey } from '../../shared/maintenance/catalog.ts'

const work = (patch: Partial<WorkEntry> = {}): WorkEntry => ({
  id: 'w1', propertyId: 'p1', unitId: null, equipmentId: null, dutyKey: null, kind: 'repair', doneOn: '2026-03-04',
  contractor: null, byCommunity: false, description: null, note: null, damageId: null, costItemIds: [], dutyEquipmentIds: [], ...patch,
})
type Eq = Pick<Equipment, 'id' | 'label' | 'unitId' | 'removedOn' | 'kind'>
const eq = (patch: Partial<Eq> = {}): Eq => ({ id: 'e1', label: 'Gastherme', unitId: 'u1', removedOn: null, kind: 'heating', ...patch })
const units = [{ id: 'u1', name: 'EG' }, { id: 'u2', name: 'OG' }]

describe('Arbeit: Formular', () => {
  it('Art oder Ort ohne Pflicht leeren die Pflicht im Formular: angezeigt wird, was gespeichert wird', () => {
    const form = workFormOf(null, '2026-12-05', { place: 'equipment:e1', dutyKey: 'heating.maintenance' })
    expect(withKind(form, 'repair').dutyKey).toBe('')
    expect(withKind(form, '').dutyKey).toBe('')
    expect(withKind(form, 'maintenance').dutyKey).toBe('heating.maintenance')
    expect(withPlace(form, 'unit:u1').dutyKey).toBe('')
    expect(workDutyOptions([eq()], withKind(form, 'repair'))).toBeNull()
  })

  it('die Pflichten in der Auswahl tragen kurze Beschriftungen (höchstens 30 Zeichen, das Gerät steht schon unter „Wo“)', () => {
    for (const key of Object.keys(DUTY_SPECS) as DutyKey[]) {
      const options = workDutyOptions([], { place: '', kind: 'inspection', dutyKey: key }) ?? []
      const label = options.find((o) => o.value === key)?.label ?? ''
      expect(label.length, `${key}: ${label}`).toBeLessThanOrEqual(30)
      expect(label).not.toBe('')
    }
  })

  it('ein neues Formular übernimmt die Zeile, an der „Arbeit anlegen“ gewählt wurde', () => {
    expect(workFormOf(null, '2026-12-05', { place: 'equipment:e1', dutyKey: 'heating.maintenance' })).toMatchObject({
      kind: 'inspection', doneOn: '2026-12-05', place: 'equipment:e1', dutyKey: 'heating.maintenance',
    })
    expect(workFormOf(null, '2026-12-05').kind).toBe('')
  })

  it('eine gespeicherte Arbeit ergibt ihr Formular und daraus denselben Rumpf', () => {
    const w = work({ equipmentId: 'e1', unitId: 'u1', kind: 'maintenance', dutyKey: 'heating.maintenance', contractor: 'Firma', costItemIds: ['c1'] })
    const form = workFormOf(w, '2026-12-05')
    expect(form.place).toBe('equipment:e1')
    const checked = workBody(form, '2026-12-05')
    expect(checked).toEqual({ body: {
      kind: 'maintenance', doneOn: '2026-03-04', unitId: null, equipmentId: 'e1', dutyKey: 'heating.maintenance', contractor: 'Firma',
      byCommunity: false, description: null, note: null, damageId: null, costItemIds: ['c1'], dutyEquipmentIds: [],
    } })
  })

  it('meldet fehlende Art, ein Datum in der Zukunft und zu lange Texte je mit Feld', () => {
    const form = { ...workFormOf(null, '2026-12-05'), doneOn: '2026-12-06', contractor: 'x'.repeat(121) }
    const checked = workBody(form, '2026-12-05')
    expect('problems' in checked && checked.problems.map((p) => p.field)).toEqual(['kind', 'doneOn', 'contractor'])
  })

  it('eine Pflicht geht nur bei Prüfung oder Wartung an einem Gerät mit', () => {
    const form = { ...workFormOf(null, '2026-12-05', { place: 'equipment:e1', dutyKey: 'heating.maintenance' }), kind: 'repair' as const }
    const checked = workBody(form, '2026-12-05')
    expect('body' in checked && checked.body.dutyKey).toBeNull()
  })

  it('der Ort: Haus, Wohnung, Gerät', () => {
    expect(placeOfWork(work())).toBe('')
    expect(placeOfWork(work({ unitId: 'u2' }))).toBe('unit:u2')
    expect(placeOfWork(work({ unitId: 'u2', equipmentId: 'e1' }))).toBe('equipment:e1')
  })
})

describe('Arbeit: Auswahlfelder enthalten den gespeicherten Wert', () => {
  it('Wo: ein ausgebautes Gerät nur, wenn die Arbeit es nennt; ein unbekannter Wert bleibt sichtbar', () => {
    const removed = eq({ id: 'e2', label: 'Alte Therme', removedOn: '2025-01-01' })
    expect(workPlaceOptions(units, [eq(), removed], '').map((o) => o.value)).toEqual(['', 'unit:u1', 'unit:u2', 'equipment:e1'])
    expect(workPlaceOptions(units, [eq(), removed], 'equipment:e2').map((o) => o.value)).toContain('equipment:e2')
    expect(workPlaceOptions(units, [], 'equipment:gone').at(-1)).toEqual({ value: 'equipment:gone', label: 'Nicht mehr vorhanden' })
    expect(workPlaceOptions(units, [eq()], '')[3]?.label).toBe('Gastherme (EG)')
    expect(workPlaceOptions(units, [], '', 'etw')[0]?.label).toBe('Gemeinschaftseigentum')
  })

  it('Prüfpflicht: nur die Pflichten des Geräts, nur bei Prüfung oder Wartung, die gespeicherte immer', () => {
    expect(workDutyOptions([eq()], { place: 'unit:u1', kind: 'inspection', dutyKey: '' })).toBeNull()
    expect(workDutyOptions([eq()], { place: 'equipment:e1', kind: 'repair', dutyKey: '' })).toBeNull()
    const options = workDutyOptions([eq()], { place: 'equipment:e1', kind: 'maintenance', dutyKey: '' })
    expect(options?.[0]).toEqual({ value: '', label: 'Keine' })
    expect(options?.map((o) => o.value)).toContain('heating.maintenance')
    const kept = workDutyOptions([eq({ kind: 'other' })], { place: 'equipment:e1', kind: 'repair', dutyKey: 'heating.maintenance' })
    expect(kept?.map((o) => o.value)).toContain('heating.maintenance')
  })
})

describe('Arbeit: Sammelerledigung für mehrere Geräte', () => {
  const alarms = [
    eq({ id: 'a1', label: 'Rauchwarnmelder', unitId: 'u1', kind: 'smokeAlarm' }),
    eq({ id: 'a2', label: 'Rauchwarnmelder', unitId: 'u2', kind: 'smokeAlarm' }),
    eq({ id: 'a3', label: 'Rauchwarnmelder', unitId: 'u2', kind: 'smokeAlarm', removedOn: '2025-01-01' }),
  ]
  const all = [eq(), ...alarms]

  it('„Wo“ bietet alle Geräte einer Art an, sobald es mindestens zwei eingebaute gibt', () => {
    const options = workPlaceOptions(units, all, '')
    expect(options.find((o) => o.value === 'kind:smokeAlarm')?.label).toBe('Alle Rauchwarnmelder (2)')
    expect(options.some((o) => o.value === 'kind:heating')).toBe(false)
  })

  it('eine Pflicht gewählt: „Erledigt die Prüfung für“ nennt jedes eingebaute Gerät der Art, vorbelegt mit allen', () => {
    const start = withPlace(workFormOf(null, '2026-12-05', { kind: 'maintenance' }), 'kind:smokeAlarm')
    expect(workDutyOptions(all, start)?.map((o) => o.value)).toContain('smokeAlarm.inspection')
    const form = withDuty(start, 'smokeAlarm.inspection', all)
    expect(form.dutyEquipmentIds).toEqual(['a1', 'a2'])
    expect(workDutyTargets(units, all, form)).toEqual([
      { id: 'a1', label: 'Rauchwarnmelder (EG)', checked: true },
      { id: 'a2', label: 'Rauchwarnmelder (OG)', checked: true },
    ])
    const checked = workBody({ ...form, dutyEquipmentIds: ['a2'] }, '2026-12-05')
    expect('body' in checked && checked.body).toMatchObject({ unitId: null, equipmentId: null, dutyKey: 'smokeAlarm.inspection', dutyEquipmentIds: ['a2'] })
    expect(workBody({ ...form, dutyEquipmentIds: [] }, '2026-12-05')).toMatchObject({ problems: [{ field: 'dutyEquipmentIds' }] })
  })

  it('ohne Pflicht ist eine Arbeit an „Alle …“ eine Arbeit am Haus', () => {
    const form = withPlace(workFormOf(null, '2026-12-05', { kind: 'repair' }), 'kind:smokeAlarm')
    expect(workDutyTargets(units, all, form)).toBeNull()
    expect(workBody(form, '2026-12-05')).toMatchObject({ body: { unitId: null, equipmentId: null, dutyKey: null, dutyEquipmentIds: [] } })
  })

  it('eine gespeicherte Sammelerledigung ergibt ihr Formular, auch mit einem inzwischen ausgebauten Gerät', () => {
    const w = work({ kind: 'inspection', dutyKey: 'smokeAlarm.inspection', dutyEquipmentIds: ['a1', 'a3'] })
    const form = workFormOf(w, '2026-12-05', {}, all)
    expect(form).toMatchObject({ place: 'kind:smokeAlarm', dutyEquipmentIds: ['a1', 'a3'] })
    expect(workDutyTargets(units, all, form)?.map((t) => [t.id, t.checked])).toEqual([['a1', true], ['a2', false], ['a3', true]])
    expect(workPlaceOptions(units, all, form.place).some((o) => o.value === 'kind:smokeAlarm')).toBe(true)
  })

  it('die Vorbelegung aus einer zusammengefassten Zeile nennt Art, Pflicht und Geräte', () => {
    const form = workFormOf(null, '2026-12-05', { place: 'kind:smokeAlarm', dutyKey: 'smokeAlarm.inspection', dutyEquipmentIds: ['a2'] })
    expect(form).toMatchObject({ kind: 'inspection', dutyKey: 'smokeAlarm.inspection', dutyEquipmentIds: ['a2'], doneOn: '2026-12-05' })
  })

  it('„Erledigt eintragen“: ein Gerät ergibt die Arbeit am Gerät, mehrere die Arbeit an der Art; Art nach der Pflicht', () => {
    const one = { equipmentId: 'a1', dutyKey: 'smokeAlarm.inspection', title: 'Inspektion und Wartung der Rauchwarnmelder' }
    const two = { ...one, equipmentId: 'a2' }
    expect(workPresetForDuties([one], all)).toEqual({ place: 'equipment:a1', dutyKey: 'smokeAlarm.inspection', kind: 'maintenance', done: true })
    expect(workPresetForDuties([one, two], all)).toEqual({ place: 'kind:smokeAlarm', dutyKey: 'smokeAlarm.inspection', kind: 'maintenance', dutyEquipmentIds: ['a1', 'a2'], done: true })
    expect(workPresetForDuties([{ equipmentId: 'e1', dutyKey: 'heating.measurement', title: 'Abgasmessung' }], all).kind).toBe('inspection')
    // Aus dem Cockpit kommt der Sprung, bevor die Seite die Ausstattung geladen hat: die Art aus der Zeile selbst.
    const early = [{ ...one, kindLabel: 'Rauchwarnmelder' }, { ...two, kindLabel: 'Rauchwarnmelder' }]
    expect(workPresetForDuties(early, []).place).toBe('kind:smokeAlarm')
  })

  it('in der Liste steht die Arbeit an der Art mit der Zahl der Geräte', () => {
    const [row] = workRows([work({ kind: 'inspection', dutyKey: 'smokeAlarm.inspection', dutyEquipmentIds: ['a1', 'a2'] })], units, all, [])
    expect(row?.where).toBe('Rauchwarnmelder, 2 Geräte')
  })
})

describe('Arbeit: Kosten verknüpfen', () => {
  const cost = (id: string, period: string, extra: Partial<CostItem> = {}) =>
    ({ id, period, category: 'Nicht umlagefähig', description: `Rechnung ${id}`, amountCents: 12345, vendor: 'Firma', ...extra }) as Pick<CostItem, 'id' | 'period' | 'category' | 'description' | 'amountCents' | 'vendor'>
  it('nennt Positionen im Jahr der Arbeit und daneben, dazu jede schon verknüpfte; neueste zuerst', () => {
    const items = [cost('a', '2026-01'), cost('b', '2020-01'), cost('c', '2027-01'), cost('d', '2023-01')]
    const choices = workCostChoices(items, '2026-03-04', ['b'])
    expect(choices.map((c) => c.id)).toEqual(['c', 'a', 'b'])
    expect(choices.find((c) => c.id === 'b')?.linked).toBe(true)
    expect(choices[0]?.label).toContain('123,45')
  })

  it('bei einer Reparatur stehen nicht umlagefähige Positionen vorn, umlagefähige wie die Wartung der Rauchwarnmelder danach (Praxisrunde B)', () => {
    const items = [
      cost('rwm', '2026-01', { category: 'Sonstige Betriebskosten', description: 'Wartung Rauchwarnmelder 2026' }),
      cost('rep', '2025-01', { description: 'Leitung Bad' }),
    ]
    expect(workCostChoices(items, '2026-06-18', [], 'repair').map((c) => c.id)).toEqual(['rep', 'rwm'])
    expect(workCostChoices(items, '2026-06-18', [], 'maintenance').map((c) => c.id)).toEqual(['rwm', 'rep'])
  })

  it('ohne Tag der Arbeit kein Satz über „das Jahr der Arbeit“', () => {
    expect(workCostEmptyText('')).toBe('Noch keine Kostenposition in diesem Objekt. Erfassen Sie die Rechnung mit „Kostenposition anlegen“.')
    expect(workCostEmptyText('2026-06-18')).toBe('Keine Kostenposition in diesem Objekt aus 2025 bis 2027. Erfassen Sie die Rechnung mit „Kostenposition anlegen“.')
  })
})

describe('Arbeit: Liste', () => {
  it('Zeilen jüngste zuerst, Ort in Worten, Summe der verknüpften Kosten', () => {
    const list = [work({ id: 'a', equipmentId: 'e1', unitId: 'u1', costItemIds: ['c1', 'c2'], dutyKey: 'heating.maintenance', contractor: 'Firma' }), work({ id: 'b', doneOn: '2025-02-01' })]
    const rows = workRows([...list].reverse(), units, [eq()], [{ id: 'c1', amountCents: 100 }, { id: 'c2', amountCents: 250 }])
    expect(rows.map((r) => r.work.id)).toEqual(['a', 'b'])
    expect(rows[0]).toMatchObject({ where: 'Gastherme, Wohnung EG', costCents: 350, costCount: 2, kind: 'Reparatur' })
    expect(rows[0]?.what).toContain('von Firma')
    expect(rows[1]?.where).toBe('Ganzes Haus')
  })

  it('ohne eingetragenen Ausführenden gilt der Rechnungssteller der verknüpften Positionen', () => {
    const costs = [{ id: 'c1', amountCents: 100, vendor: 'Dach Meier' }, { id: 'c2', amountCents: 50, vendor: 'Dach Meier' }, { id: 'c3', amountCents: 10, vendor: null }]
    const [row] = workRows([work({ costItemIds: ['c1', 'c2', 'c3'] })], units, [], costs)
    expect(row?.what).toBe('von Dach Meier')
    const [own] = workRows([work({ contractor: 'Selbst', costItemIds: ['c1'] })], units, [], costs)
    expect(own?.what).toBe('von Selbst')
    const [two] = workRows([work({ costItemIds: ['c1', 'c4'] })], units, [], [...costs, { id: 'c4', amountCents: 1, vendor: 'Glaser' }])
    expect(two?.what).toBe('von Dach Meier, Glaser')
  })

  it('die Rückfrage zum Löschen sagt, was bleibt', () => {
    expect(workDeleteQuestion({ costItemIds: ['c1'], dutyKey: 'x' })).toContain('Kostenpositionen bleiben')
    expect(workDeleteQuestion({ costItemIds: [], dutyKey: null })).not.toContain('Kostenpositionen')
  })
})

describe('Kosten je Wohnung: Grafik aus denselben Zahlen wie die Tabelle', () => {
  it('zwei Reihen je Zeile', () => {
    const report: CostsByUnit = { year: 2026, totalCents: 600, rows: [
      { unitId: 'u1', name: 'EG', runningCents: 100, maintenanceCents: 200, fromWorksCents: 0, totalCents: 300, items: [] },
      { unitId: null, name: 'Ganzes Haus', runningCents: 300, maintenanceCents: 0, fromWorksCents: 0, totalCents: 300, items: [] },
    ] }
    const chart = costsChartOf(report)
    expect(chart.categories).toEqual(['EG', 'Ganzes Haus'])
    expect(chart.series.map((s) => s.values)).toEqual([[100, 300], [200, 0]])
  })
})
