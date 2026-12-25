import { expect, test } from 'vitest'
import { nothingOpenText, openNotes, placeDevices, placeDue, placeMeters, placeUnits, propertyFacts, propertyHistory, propertyOpenDamages, tenanciesOpen, unitOpenCount, unitFacts, unitHistory, unitOccupancy, unitOpenDamages, unitTenancies, type PlaceData, type PlaceMoney } from './placeFile'
import type { DutyListItem } from '../../shared/maintenance/duties.ts'
import type { CustomReminder, Damage, Equipment, Meter, Reading, Property, RentStatementView, Tenancy, Unit, WorkEntry } from '../../shared/types.ts'

const TODAY = '2026-12-23'
const unit = (id: string, over: Partial<Unit> = {}): Unit => ({ id, propertyId: 'p', name: id.toUpperCase(), areaM2: 50, ...over } as Unit)
const tenancy = (id: string, unitId: string, start: string, end: string | null = null): Tenancy =>
  ({ id, unitId, tenantName: `Mieter ${id}`, persons: 1, personHistory: [], start, end, prepayments: [], prepaymentOverrides: {}, baseRents: [] } as unknown as Tenancy)
const work = (id: string, over: Partial<WorkEntry>): WorkEntry =>
  ({ id, propertyId: 'p', unitId: null, equipmentId: null, damageId: null, kind: 'repair', description: id, contractor: '', doneOn: '2026-05-01', dutyEquipmentIds: [], ...over } as unknown as WorkEntry)
const damage = (id: string, over: Partial<Damage>): Damage =>
  ({ id, propertyId: 'p', unitId: 'eg', tenancyId: null, kind: 'damage', title: id, status: 'open', noticedOn: '2026-06-01', doneOn: null, ...over } as unknown as Damage)
const device = (id: string, over: Partial<Equipment> = {}): Equipment =>
  ({ id, propertyId: 'p', unitId: 'eg', label: id, quantity: 1, installedOn: null, removedOn: null, ownership: 'landlord', ...over } as unknown as Equipment)
const view = (tenancyId: string, o: { arrears?: number; credit?: number; from?: string } = {}): RentStatementView => ({
  statement: { year: 2026, asOf: TODAY, tenancyId, tenantName: `Mieter ${tenancyId}`, unitName: '', row: null, months: [], open: [], openTotalCents: o.arrears ?? 0,
    account: { notDemandableCents: 0, deferredCents: 0, closingBalanceCents: o.credit ?? 0 }, recording: { rentRecorded: true, from: o.from ?? null, rentReceivedCents: 1, afterAsOf: false, prepaid: [] } },
  depositRentCents: 0, reminder: { asOf: TODAY, open: [], totalCents: 0 },
})
const money = (views: RentStatementView[], o: Partial<PlaceMoney> = {}): PlaceMoney =>
  ({ views, settlements: { claims: [], unassigned: [], staleDesignations: [] }, claims: { claims: [], stale: [] }, plans: [], deposits: [], increases: [], objections: [], ...o })
const PROPERTY = { name: 'Haus Birke', address: '', archivedOn: null }
const data = (over: Partial<PlaceData> = {}): PlaceData => ({
  units: [unit('eg'), unit('og')], tenancies: [tenancy('alt', 'eg', '2020-01-01', '2023-12-31'), tenancy('neu', 'eg', '2024-01-01'), tenancy('oben', 'og', '2022-01-01')],
  damages: [], works: [], equipment: [], meters: [], readings: [], duties: [], reminders: [], ...over,
})

test('Offen je Mietverhältnis nach der Regel seiner Akte: Rückstand, Guthaben nach dem Auszug, Kaution, lose Zahlung; Fremdes nicht', () => {
  const d = data()
  d.tenancies = d.tenancies.map((t) => (t.id === 'neu' ? { ...t, depositCents: 150000 } : t))
  const m = money([view('alt', { credit: 500 }), view('neu', { arrears: 10000 }), view('oben', { arrears: 1 })], { claims: { claims: [], stale: [{ paymentId: 'z', tenancyId: 'neu', date: '2026-02-01', cents: 5000, designatedClaim: 'weg' }] } })
  const open = tenanciesOpen(unitTenancies(d, 'eg'), m, PROPERTY)
  expect(open.map((t) => [t.tenancyId, t.items.map((i) => [i.key, i.tone])])).toEqual([['alt', [['rent:credit', 'neutral']]], ['neu', [['rent', 'red'], ['stale:z', 'neutral'], ['deposit', 'neutral']]]])
})

test('„Nichts offen“ nur ohne Vorbehalt; gleiche Vorbehalte einmal, fehlender Auszug zählt nie als nichts offen', () => {
  const d = data()
  const all = (views: RentStatementView[]) => tenanciesOpen(d.tenancies, money(views), PROPERTY)
  const clean = all([view('alt'), view('neu'), view('oben')])
  expect(openNotes(clean)).toEqual([])
  expect(nothingOpenText(clean)).toBe('Nichts offen.')
  const some = all([view('alt', { from: '2022-01' }), view('neu'), view('oben')])
  expect(openNotes(some)).toEqual(['Mieter alt: Monate vor Januar 2022 sind nicht erfasst und fehlen hier.'])
  expect(nothingOpenText(some)).toBe('Sonst ist nichts offen.')
  expect(openNotes(all([view('alt', { from: '2022-01' }), view('neu', { from: '2022-01' }), view('oben', { from: '2022-01' })]))).toEqual(['Alle Mietverhältnisse: Monate vor Januar 2022 sind nicht erfasst und fehlen hier.'])
  expect(openNotes(tenanciesOpen(unitTenancies(d, 'og'), money([view('oben', { from: '2022-01' })]), PROPERTY))).toEqual(['Monate vor Januar 2022 sind nicht erfasst und fehlen hier.'])
  expect(nothingOpenText(all([view('alt'), view('neu')]))).toBe('Sonst ist nichts offen.')
})

test('Wohnung mit Zimmern: Was in den Zimmern offen ist, ist auch in der Wohnung offen', () => {
  const d = data({ units: [unit('eg'), unit('z1', { parentUnitId: 'eg' }), unit('og')], tenancies: [tenancy('a', 'z1', '2024-01-01'), tenancy('oben', 'og', '2024-01-01')], damages: [damage('Fenster', { unitId: 'z1' })] })
  expect(unitTenancies(d, 'eg').map((t) => t.id)).toEqual(['a'])
  expect(unitTenancies(d, 'z1').map((t) => t.id)).toEqual(['a'])
  expect(unitOpenDamages(d, 'eg').map((o) => o.key)).toEqual(['damage:Fenster'])
})

test('Einheiten: nur laufende Mieter als Bewohner; mit Wohnung nur ihre Zimmer', () => {
  const d = data({ units: [unit('eg'), unit('z1', { parentUnitId: 'eg' }), unit('og')], tenancies: [tenancy('alt', 'z1', '2020-01-01', '2023-12-31'), tenancy('neu', 'z1', '2024-01-01')] })
  expect(placeUnits(d, TODAY, 'eg').map((u) => [u.row.unitId, u.running.map((r) => r.tenancyId)])).toEqual([['z1', ['neu']]])
  expect(placeUnits(d, TODAY).map((u) => u.row.unitId).sort()).toEqual(['eg', 'og', 'z1'])
})

test('Eckdaten: Stand und Schlüssel; Leeres steht nicht da', () => {
  const u = unit('eg', { lockKeys: [{ kind: 'Haustür', count: 3 }] } as unknown as Partial<Unit>)
  const d = data({ units: [u, unit('og')] })
  const row = unitOccupancy(d, 'eg', TODAY)
  if (!row) throw new Error('Einheit fehlt')
  const facts = unitFacts(u, row)
  expect(facts.map((f) => f.label)).toEqual(expect.arrayContaining(['Stand heute', 'Fläche', 'Schlüssel']))
  expect(facts.map((f) => f.label)).not.toContain('Merkmale')
  expect(facts.every((f) => f.value.trim() !== '')).toBe(true)
})

test('Geräte und Zähler: Ausgebautes fehlt, die jüngste Ablesung zählt, das Haus für sich', () => {
  const meters = [{ id: 'm1', name: 'Küche', unitId: 'eg', type: 'kaltwasser', meterNumber: '77', unit: 'm³' }, { id: 'm2', name: 'Kaltwasser', unitId: null, type: 'kaltwasser', meterNumber: '', unit: 'm³' }] as unknown as Meter[]
  const readings = [{ id: 'r1', meterId: 'm1', date: '2025-12-31', value: 12.5 }, { id: 'r2', meterId: 'm1', date: '2024-12-31', value: 3 }] as Reading[]
  const d = data({ equipment: [device('Therme'), device('Alt', { removedOn: '2025-01-01' } as Partial<Equipment>), device('Heizung', { unitId: null })], meters, readings })
  expect(placeDevices(d, 'eg', TODAY).map((l) => l.text)).toEqual(['Therme'])
  expect(placeDevices(d, null, TODAY).map((l) => l.text)).toEqual(['Heizung'])
  expect(placeMeters(d, 'eg').map((l) => [l.text, l.note])).toEqual([['Küche (Kaltwasser)', 'Nr. 77, 12,5 m³ am 31.12.2025']])
  expect(placeMeters(d, null).map((l) => [l.text, l.note])).toEqual([['Kaltwasser', 'noch nicht abgelesen']])
})

test('Verlauf: Mieterwechsel, Arbeiten der Wohnung und Sammelprüfungen über ihre Geräte, Arbeiten am Haus als solche; Fremdes nicht', () => {
  const d = data({
    equipment: [device('rwm-eg'), device('rwm-og', { unitId: 'og' })],
    works: [work('eigen', { unitId: 'eg' }), work('sammel', { dutyEquipmentIds: ['rwm-eg', 'rwm-og'], doneOn: '2026-07-01' }), work('haus', { doneOn: '2026-04-01' }), work('fremdsammel', { dutyEquipmentIds: ['rwm-og'] }), work('oben', { unitId: 'og' })],
    damages: [damage('Rohr', { status: 'done', doneOn: '2026-06-10' } as Partial<Damage>), damage('Fremd', { unitId: 'og' })],
  })
  expect(unitHistory(d, 'eg').map((e) => e.key)).toEqual(['work:sammel', 'damage:Rohr:done', 'damage:Rohr', 'work:eigen', 'work:haus', 'start:neu', 'end:alt', 'start:alt'])
  expect(unitHistory(d, 'eg').find((e) => e.key === 'work:haus')?.text).toBe('Ganzes Haus, Reparatur: haus')
  expect(unitHistory(d, 'eg').find((e) => e.key === 'end:alt')?.person).toEqual({ tenancyId: 'alt', name: 'Mieter alt' })
})

test('Offen: nur nicht abgeschlossene Schäden dieser Wohnung', () => {
  const d = data({ damages: [damage('Rohr', { status: 'done', doneOn: '2026-06-10' } as Partial<Damage>), damage('Fenster', {}), damage('Fremd', { unitId: 'og' })] })
  expect(unitOpenDamages(d, 'eg').map((o) => o.key)).toEqual(['damage:Fenster'])
})

test('Vorbehalt mehrerer Mietverhältnisse: der Satz spricht nicht von „diesem“ Mietverhältnis', () => {
  const note = 'Für dieses Mietverhältnis sind keine Mieten erfasst.'
  const of = (n: number, text: string | null = note) => Array.from({ length: n }, (_, k) => ({ tenancyId: `t${k}`, name: `M${k}`, unitId: 'u1', items: [], note: text }))
  expect(openNotes([...of(5), ...of(1, null)])).toEqual(['5 Mietverhältnisse: Es sind keine Mieten erfasst.'])
  expect(openNotes([...of(1), ...of(1, null)])).toEqual(['M0: Es sind keine Mieten erfasst.'])
  expect(openNotes(of(1))).toEqual([note])
})

test('Objekt: Arbeiten und Schäden aller Orte, je mit Ort; Sammelprüfung nennt ihre Wohnungen, ab vier nur die Zahl; Mieterwechsel stehen bei der Wohnung', () => {
  const units = ['eg', 'og', 'dg', 'ug'].map((id) => unit(id))
  const d = data({
    units, equipment: [...units.map((u) => device(`rwm-${u.id}`, { unitId: u.id })), device('hof', { unitId: null })],
    works: [work('haus', { doneOn: '2026-05-04' }), work('eigen', { unitId: 'eg', doneOn: '2026-05-03' }), work('zwei', { dutyEquipmentIds: ['rwm-eg', 'rwm-og', 'rwm-eg'], doneOn: '2026-05-02' }),
      work('alle', { dutyEquipmentIds: units.map((u) => `rwm-${u.id}`), doneOn: '2026-05-01' }), work('mitHaus', { dutyEquipmentIds: ['rwm-eg', 'hof'], doneOn: '2026-04-30' })],
    damages: [damage('Fenster', { noticedOn: '2026-04-02' }), damage('Dach', { unitId: null, noticedOn: '2026-04-01' })],
  })
  expect(propertyHistory(d).map((e) => e.text)).toEqual([
    'Ganzes Haus, Reparatur: haus', 'EG, Reparatur: eigen', 'EG und OG, Reparatur: zwei', '4 Einheiten, Reparatur: alle', 'EG und Ganzes Haus, Reparatur: mitHaus', 'EG, Schaden: Fenster', 'Ganzes Haus, Schaden: Dach',
  ])
})

test('Objekt: offene Schäden mit Ort; Zahl je Einheit aus Mietern, Zimmern und Schäden, ohne Stand der Mieten keine', () => {
  const d = data({ damages: [damage('Fenster', {}), damage('Dach', { unitId: null }), damage('alt', { status: 'done', doneOn: '2026-06-02' })] })
  expect(propertyOpenDamages(d).map((o) => o.title)).toEqual(['EG, Schaden: Fenster', 'Ganzes Haus, Schaden: Dach'])
  const open = tenanciesOpen(d.tenancies, money([view('alt', { credit: 500 }), view('neu', { arrears: 100 }), view('oben')]), PROPERTY)
  expect(unitOpenCount(d, open, 'eg')).toBe(3)
  expect(unitOpenCount(d, open, 'og')).toBe(0)
  expect(unitOpenCount(d, null, 'eg')).toBeNull()
})

test('Objekt: Eckdaten nur, was eingetragen ist; Zimmer zählen nicht als Einheiten', () => {
  const p = { id: 'p', name: 'Haus Birke', address: '', kind: 'mfh' } as unknown as Property
  expect(propertyFacts(p, [unit('eg'), unit('z1', { parentUnitId: 'eg' }), unit('og')])).toEqual([{ label: 'Art', value: 'Mehrfamilienhaus' }, { label: 'Einheiten', value: '2, dazu 1 Zimmer' }])
  expect(propertyFacts({ ...p, address: 'Birkenweg 1', lockKeys: [{ kind: 'Haustür', count: 5 }] }, []).map((f) => f.value)).toEqual(['Birkenweg 1', 'Mehrfamilienhaus', '0', '5 × Haustür'])
})

// ---------- Durchsicht von Wohnung und Objekt ----------

test('W1: Ein Schaden am Haus mit betroffenem Mieter steht bei dessen Wohnung, mit Wohnung und Mieter genau einmal', () => {
  const d = data({ damages: [damage('Haustür', { unitId: null, tenancyId: 'neu' }), damage('Fenster', { tenancyId: 'neu' }), damage('Dach', { unitId: null })] })
  expect(unitOpenDamages(d, 'eg').map((o) => o.title)).toEqual(['Ganzes Haus, Schaden: Haustür', 'Schaden: Fenster'])
  expect(unitOpenDamages(d, 'og')).toEqual([])
  expect(unitHistory(d, 'eg').filter((e) => e.key.startsWith('damage:')).map((e) => e.text).sort()).toEqual(['Ganzes Haus, Schaden: Haustür', 'Schaden: Fenster'])
  expect(unitOpenCount(d, tenanciesOpen(d.tenancies, money([view('alt'), view('neu'), view('oben')]), PROPERTY), 'eg')).toBe(2)
})

test('W2: Verlauf und Offenes der Wohnung nennen die Zimmer; die Zahl im Objekt zählt Zimmerposten nur beim Zimmer', () => {
  const d = data({
    units: [unit('wg'), unit('z1', { parentUnitId: 'wg' }), unit('z2', { parentUnitId: 'wg' })], tenancies: [tenancy('vogt', 'z1', '2024-01-01')],
    equipment: [device('rwm-1', { unitId: 'z1' }), device('rwm-2', { unitId: 'z2' })],
    works: [work('heizung', { unitId: 'z1' }), work('melder', { dutyEquipmentIds: ['rwm-2'], doneOn: '2026-04-30' }), work('alle', { dutyEquipmentIds: ['rwm-1', 'rwm-2'], doneOn: '2026-04-29' })],
    damages: [damage('Fenster', { unitId: 'z1' }), damage('Küche', { unitId: 'wg' })],
  })
  expect(unitHistory(d, 'wg').map((e) => e.text)).toEqual(['Z1, Schaden: Fenster', 'Schaden: Küche', 'Z1, Reparatur: heizung', 'Z2, Reparatur: melder', 'Reparatur: alle', 'Z1, Mietbeginn'])
  expect(unitHistory(d, 'z1').map((e) => e.text)).toEqual(['Schaden: Fenster', 'Reparatur: heizung', 'Reparatur: alle', 'Mietbeginn'])
  expect(unitOpenDamages(d, 'wg').map((o) => o.title)).toEqual(['Z1, Schaden: Fenster', 'Schaden: Küche'])
  const open = tenanciesOpen(d.tenancies, money([view('vogt', { arrears: 100 })]), PROPERTY)
  expect(['wg', 'z1', 'z2'].map((id) => unitOpenCount(d, open, id))).toEqual([1, 2, 0])
})

const duty = (id: string, over: Partial<DutyListItem> = {}): DutyListItem =>
  ({ id, dutyKey: 'smoke', title: 'Prüfung der Rauchwarnmelder', equipmentId: id, equipmentLabel: id, kindLabel: 'Rauchwarnmelder', unitId: 'eg', unitName: 'EG', meterId: null, norm: null, setting: null,
    rank: 'due', applies: 'yes', responsible: 'landlord', nextDue: '2026-10-01', latestDue: null, lastDoneOn: '2025-10-01', lastDoneMissing: false, intervalMonths: 12, calendarYears: false, note: null, ...over } as unknown as DutyListItem)
const reminder = (id: string, over: Partial<CustomReminder> = {}): CustomReminder =>
  ({ id, propertyId: 'p', unitId: null, equipmentId: null, title: id, dueOn: '2026-11-01', anchorDay: 1, repeatMonths: null, note: null, doneOn: null, damageId: null, ...over })

test('O1: Überfällige Prüfungen des Vermieters sind offen; Ausgeschaltetes, Fremdes, Künftiges und Unklares nicht', () => {
  const d = data({
    duties: [duty('m-eg'), duty('m-og', { unitId: 'og', unitName: 'OG' }), duty('aus', { applies: 'no' }), duty('weg', { responsible: 'community' }), duty('mieter', { responsible: 'tenant' }),
      duty('spaeter', { nextDue: '2027-10-01' }), duty('unklar', { applies: 'unknown' }), duty('ohneDatum', { lastDoneMissing: true, lastDoneOn: null }),
      duty('eich', { dutyKey: 'calibration', title: 'Eichfrist', unitId: null, unitName: null, meterId: 'z', equipmentId: null, nextDue: '2025-12-31' })],
  })
  const house = placeDue(d, TODAY, PROPERTY, null)
  expect(house.map((o) => `${o.title}: ${o.text}`)).toEqual(['Prüfung der Rauchwarnmelder: Rauchwarnmelder: 2 Wohnungen, seit 01.10.2026 fällig, jährlich, zuletzt 01.10.2025', 'Eichfrist: eich, seit 31.12.2025 fällig, jährlich, zuletzt 01.10.2025'])
  expect(house.map((o) => o.jump)).toEqual([{ label: 'Prüfungen öffnen', target: 'wartung', focus: { kind: 'duties', id: 'm-eg' } }, { label: 'Zähler öffnen', target: 'zaehler', focus: { kind: 'meter', id: 'z' } }])
  const flat = placeDue(d, TODAY, PROPERTY, 'eg')
  expect(flat.map((o) => o.jump)).toEqual([{ label: 'Prüfung öffnen', target: 'wartung', focus: { kind: 'duty', id: 'm-eg' } }])
  expect(unitOpenCount(d, tenanciesOpen(d.tenancies, money([view('alt'), view('neu'), view('oben')]), PROPERTY), 'eg', placeDue(d, TODAY, PROPERTY, 'eg', false))).toBe(1)
  // Was erst nach dem Übergang fällig wurde, ist nicht mehr Sache des Veräußerers
  expect(placeDue(d, TODAY, { ...PROPERTY, archivedOn: '2026-03-31' }, null).map((o) => o.title)).toEqual(['Eichfrist'])
})

test('O1: Überfällige eigene Termine an ihrem Ort, auch am Gerät der Wohnung oder in ihrem Zimmer; Erledigtes und Künftiges nicht', () => {
  const d = data({
    units: [unit('eg'), unit('z1', { parentUnitId: 'eg' }), unit('og')], equipment: [device('therme')],
    reminders: [reminder('Filter', { equipmentId: 'therme' }), reminder('Bett', { unitId: 'z1' }), reminder('Dachrinne'), reminder('fertig', { doneOn: '2026-11-02' }), reminder('bald', { dueOn: '2026-12-31' }), reminder('alle', { propertyId: null })],
  })
  expect(placeDue(d, TODAY, PROPERTY, 'eg').map((o) => o.title)).toEqual(['Termin: Filter', 'Termin: Bett'])
  expect(placeDue(d, TODAY, PROPERTY, null).map((o) => o.title)).toEqual(['Termin: Filter', 'Termin: Bett', 'Termin: Dachrinne', 'Termin: alle'])
  expect(placeDue(d, TODAY, PROPERTY, 'z1')[0]?.jump).toEqual({ label: 'Termin öffnen', target: 'wartung', focus: { kind: 'reminder', id: 'Bett' } })
})

// #1361: Der jüngste Stand ist der letzte in der Reihenfolge, in der gerechnet wird: am selben Tag der später eingetragene,
// bei zwei Zählerwechseln der neue Stand des letzten, auch wenn er zuerst eingetragen wurde.
test('Zähler in der Akte: jüngster Stand am Tag zweier Ablesungen oder Wechsel', () => {
  const meters = [{ id: 'm1', name: 'Küche', unitId: 'eg', type: 'kaltwasser', meterNumber: '', unit: 'm³' }] as unknown as Meter[]
  const note = (readings: Reading[]) => placeMeters(data({ meters, readings }), 'eg')[0]?.note
  const first = { id: 'r0', meterId: 'm1', date: '2024-12-31', value: 1000 } as Reading
  const [a, b] = [{ id: 'a', meterId: 'm1', date: '2025-07-01', value: 0, replacement: true, oldEndValue: 1300 }, { id: 'b', meterId: 'm1', date: '2025-07-01', value: 500, replacement: true, oldEndValue: 0 }] as Reading[]
  expect(note([first, a!, b!])).toBe('500 m³ am 01.07.2025')
  expect(note([first, b!, a!])).toBe('500 m³ am 01.07.2025')
  expect(note([first, { id: 'x', meterId: 'm1', date: '2025-07-01', value: 5 }, { id: 'y', meterId: 'm1', date: '2025-07-01', value: 6 }] as Reading[])).toBe('6 m³ am 01.07.2025')
})
