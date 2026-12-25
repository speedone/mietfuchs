import { describe, expect, it } from 'vitest'
import type { Equipment, RentFeature, Tenancy, Unit } from '../../shared/types.ts'
import {
  asksCertificateUnits, certificateUnits, certificateUnitsLabel, unitsWithoutCertificate,
  CONDITION_OPTIONS, OWNERSHIP_OPTIONS, answerOptions, emptyEquipmentForm, emptySmokeAlarmsForm, equipmentAreas, equipmentFormBody,
  equipmentKindOptions, formFromEquipment, smokeAlarmUnits, historyOf, parsePartialDate, partialDateLabel, removedCount, renewBody, renewFormOf,
  lastDoneDuties, responsibleOptions, smokeAlarmsBody, tenantFixtureFeatures, withKind,
  placeOptions, equipmentFieldsOf, renewNoteOf,
} from './equipmentForm'

const eq = (over: Partial<Equipment> & Pick<Equipment, 'id'>): Equipment => ({
  propertyId: 'p1', unitId: 'u1', kind: 'kitchen', label: 'Küche', quantity: 1, ...over,
})
const unit = (id: string, name: string, areaM2 = 50): Unit => ({ id, propertyId: 'p1', name, areaM2, participates: true })

describe('Auswahlfelder der Ausstattung', () => {
  it('bietet an der Wohnung nur Arten für Wohnungen, die gespeicherte Art aber immer', () => {
    const atUnit = equipmentKindOptions('unit').map((o) => o.value)
    expect(atUnit).toContain('kitchen')
    expect(atUnit).not.toContain('elevator')
    expect(equipmentKindOptions('unit', 'elevator').map((o) => o.value)).toContain('elevator')
    expect(equipmentKindOptions('property').map((o) => o.value)).not.toContain('kitchen')
  })

  it('enthält für jede gespeicherte Angabe eine Option', () => {
    for (const v of ['owned', 'rented', 'tenant', '']) expect(OWNERSHIP_OPTIONS.some((o) => o.value === v)).toBe(true)
    for (const v of ['good', 'fair', 'poor', '']) expect(CONDITION_OPTIONS.some((o) => o.value === v)).toBe(true)
    const yesNo = answerOptions('showers')
    expect(yesNo?.map((o) => o.value)).toEqual(['', 'yes', 'no'])
    expect(answerOptions('litres')).toBeNull()
    expect(answerOptions('fuel')?.some((o) => o.value === 'oil')).toBe(true)
  })

  it('nennt in der Voreinstellung der Zuständigkeit, wer es dann ist', () => {
    expect(responsibleOptions({ ownership: '' }, 'u1', 'mfh')[0].label).toBe('Vermieter (Vorgabe)')
    expect(responsibleOptions({ ownership: 'tenant' }, 'u1', 'mfh')[0].label).toBe('Mieter (Vorgabe)')
    expect(responsibleOptions({ ownership: '' }, null, 'etw')[0].label).toBe('Gemeinschaft (Vorgabe)')
  })

  // Praxisrunde A: „Vermieter (Vorgabe)“ und „Vermieter“ standen beide da. Die Vorgabe steht nur einmal, außer sie ist
  // ausdrücklich gespeichert (dann zeigt die Auswahl den gespeicherten Wert).
  it('nennt die Vorgabe nicht ein zweites Mal', () => {
    const labels = responsibleOptions({ ownership: '', responsible: '' }, 'u1', 'mfh').map((o) => o.label)
    expect(labels.filter((l) => l.startsWith('Vermieter'))).toEqual(['Vermieter (Vorgabe)'])
    expect(responsibleOptions({ ownership: '', responsible: 'landlord' }, 'u1', 'mfh').some((o) => o.value === 'landlord')).toBe(true)
  })

  // Praxisrunde A: Fragen, deren Antwort die angelegten Wohnungen geben, sind vorbelegt (überschreibbar).
  it('beantwortet die Zahl der Wohnungen aus den angelegten Wohnungen', () => {
    expect(answerOptions('buildingUnits6Plus', { unitCount: 6, propertyKind: 'mfh' })?.[0]?.label).toBe('Ja, laut 6 Wohnungen')
    expect(answerOptions('buildingUnits3Plus', { unitCount: 2, propertyKind: 'mfh' })?.[0]?.label).toBe('Nein, laut 2 Wohnungen')
    expect(answerOptions('buildingUnits6Plus', { unitCount: 1, propertyKind: 'etw' })?.[0]?.label).toBe('Weiß ich nicht')
    expect(answerOptions('showers', { unitCount: 6, propertyKind: 'mfh' })?.[0]?.label).toBe('Weiß ich nicht')
  })
})

describe('„Eingebaut seit“', () => {
  it('liest Jahr, Monat und Tag deutsch und technisch', () => {
    expect(parsePartialDate('2018')).toBe('2018')
    expect(parsePartialDate('3.2018')).toBe('2018-03')
    expect(parsePartialDate('15.03.2018')).toBe('2018-03-15')
    expect(parsePartialDate('2018-03')).toBe('2018-03')
    expect(parsePartialDate(' 2018-03-15 ')).toBe('2018-03-15')
    expect(parsePartialDate('31.02.2018')).toBeNull()
    expect(parsePartialDate('18')).toBeNull()
    expect(parsePartialDate('März')).toBeNull()
  })

  it('zeigt die gespeicherte Form deutsch', () => {
    expect(partialDateLabel('2018')).toBe('2018')
    expect(partialDateLabel('2018-03')).toBe('03.2018')
    expect(partialDateLabel('2018-03-15')).toBe('15.03.2018')
    expect(partialDateLabel(null)).toBe('')
  })
})

describe('Formular eines Geräts', () => {
  it('schickt die Bezeichnung der Art, wenn keine eigene eingetragen ist, und Geleertes als null', () => {
    const r = equipmentFormBody({ ...emptyEquipmentForm('unit', 'kitchen'), installedOn: '2018' })
    if (!('body' in r)) return expect.fail(`Erwartet war ein Rumpf, gemeldet: ${r.problems.map((p) => p.text).join(' ')}`)
    expect(r.body).toMatchObject({ kind: 'kitchen', label: 'Küche', quantity: 1, installedOn: '2018', removedOn: null, ownership: null, manufacturer: null, answers: {}, lastDone: {} })
  })

  // Praxisrunde A, Durchsicht M1: beim Anlegen je wiederkehrender Pflicht die letzte Prüfung; leer heißt „weiß ich nicht“.
  // Ein Tag für alle setzte mit der Wartung auch Abgasmessung und Kehren, mit der Zwischenprüfung die Hauptprüfung.
  it('fragt beim Anlegen je Pflicht nach der letzten Prüfung, bei genau einer mit einem Feld', () => {
    const stock = { unitCount: 6, propertyKind: 'mfh' as const }
    const gas = { ...emptyEquipmentForm('unit', 'gasHeater'), installedOn: '2012', answers: { fuel: 'gas' } }
    const asked = lastDoneDuties(gas, stock)
    expect(asked.map((d) => d.dutyKey)).toEqual(expect.arrayContaining(['heating.measurement', 'heating.maintenance']))
    expect(asked.find((d) => d.dutyKey === 'heating.maintenance')?.label).toBe('Zuletzt: Wartung der Heizung')
    const r = equipmentFormBody({ ...gas, lastDone: { 'heating.maintenance': '2026-10-01', 'heating.measurement': '' } }, stock)
    expect('body' in r && r.body.lastDone).toEqual({ 'heating.maintenance': '2026-10-01' })
    expect(lastDoneDuties({ ...emptyEquipmentForm('property', 'elevator'), installedOn: '2010' }, stock).map((d) => d.dutyKey)).toEqual(['elevator.main', 'elevator.interim'])
    const smoke = lastDoneDuties({ ...emptyEquipmentForm('unit', 'smokeAlarm'), installedOn: '2017' }, stock)
    expect(smoke).toEqual([{ dutyKey: 'smokeAlarm.inspection', label: 'Wann zuletzt geprüft bzw. gewartet?' }])
    expect(lastDoneDuties(emptyEquipmentForm('unit', 'kitchen'), stock)).toEqual([])
    // Eine Pflicht, die nicht mehr gefragt ist (andere Antwort), geht nicht mit.
    const oil = equipmentFormBody({ ...emptyEquipmentForm('unit', 'kitchen'), lastDone: { 'heating.maintenance': '2026-10-01' } }, stock)
    expect('body' in oil && oil.body.lastDone).toEqual({})
  })

  // Durchsicht S2: wie der Server, ein Ausbau zählt bis zum Letzten, ein Einbau ab dem Ersten (shared/equipment.ts).
  it('Ausbau im Jahr eines Einbaus im Mai ist erlaubt, wie beim Server', () => {
    const r = equipmentFormBody({ ...emptyEquipmentForm('unit', 'kitchen'), installedOn: '05.2018', removedOn: '2018' })
    if (!('body' in r)) return expect.fail(r.problems.map((p) => p.text).join(' '))
    expect([r.body.installedOn, r.body.removedOn]).toEqual(['2018-05', '2018'])
  })

  it('meldet Anzahl, Datum und Ausbau vor dem Einbau je mit Feld', () => {
    const r = equipmentFormBody({ ...emptyEquipmentForm('unit', 'kitchen'), quantity: '0', installedOn: '2020', removedOn: '2019' })
    if (!('problems' in r)) return expect.fail('Erwartet waren Meldungen')
    expect(r.problems.map((p) => p.field)).toEqual(['quantity', 'removedOn'])
    const bad = equipmentFormBody({ ...emptyEquipmentForm('unit', 'kitchen'), installedOn: 'irgendwann' })
    if (!('problems' in bad)) return expect.fail('Erwartet war eine Meldung')
    expect(bad.problems[0].field).toBe('installedOn')
  })

  it('schickt die Angaben zum Mieter nur bei „Vom Mieter eingebaut“', () => {
    const base = { ...emptyEquipmentForm('unit', 'kitchen'), tenantTenancyId: 't1', tenantReimbursed: 'no' as const }
    const owned = equipmentFormBody({ ...base, ownership: 'owned' })
    const tenant = equipmentFormBody({ ...base, ownership: 'tenant' })
    if (!('body' in owned) || !('body' in tenant)) return expect.fail('Erwartet waren Rümpfe')
    expect([owned.body.tenantTenancyId, owned.body.tenantReimbursed]).toEqual([null, null])
    expect([tenant.body.tenantTenancyId, tenant.body.tenantReimbursed]).toEqual(['t1', false])
  })

  it('wandelt Antworten in ihre Art und lässt „Weiß ich nicht“ weg', () => {
    const form = { ...emptyEquipmentForm('property', 'oilTank'), answers: { litres: '5.000', underground: 'yes', protectedArea: '' } }
    const r = equipmentFormBody(form)
    if (!('body' in r)) return expect.fail('Erwartet war ein Rumpf')
    expect(r.body.answers).toEqual({ litres: 5000, underground: true })
  })

  it('behält beim Wechsel der Art nur die Antworten, die die neue Art fragt', () => {
    const heating = { ...emptyEquipmentForm('unit', 'heating'), heatingPlantId: 'h1', answers: { fuel: 'gas', buildingUnits6Plus: 'yes' } }
    const pump = withKind(heating, 'heatPump')
    expect(pump.answers).toEqual({ buildingUnits6Plus: 'yes' })
    expect(pump.heatingPlantId).toBe('h1')
    expect(withKind(heating, 'kitchen').heatingPlantId).toBe('')
    expect(withKind(heating, 'gasHeater').heatingPlantId).toBe('h1')
  })

  it('zeigt ein gespeichertes Gerät so, wie es gespeichert ist, und schickt es unverändert zurück', () => {
    const saved = eq({ id: 'e1', kind: 'stove', label: 'Feuerstätte/Ofen', quantity: 2, installedOn: '2018-03', ownership: 'tenant', tenantTenancyId: 't1', tenantReimbursed: true, note: 'im Wohnzimmer' })
    const form = formFromEquipment(saved)
    expect(form.label).toBe('')
    expect(form.installedOn).toBe('03.2018')
    const r = equipmentFormBody(form)
    if (!('body' in r)) return expect.fail('Erwartet war ein Rumpf')
    expect(r.body).toMatchObject({ kind: 'stove', label: 'Feuerstätte/Ofen', quantity: 2, installedOn: '2018-03', tenantTenancyId: 't1', tenantReimbursed: true, note: 'im Wohnzimmer' })
  })
})

describe('Erneuern', () => {
  const old = eq({ id: 'e1', kind: 'smokeAlarm', label: 'Rauchwarnmelder', quantity: 3, installedOn: '2016' })

  it('verlangt einen Tag nach dem Einbau des bisherigen Geräts', () => {
    const base = { quantity: '3', manufacturer: '', model: '', ownership: 'owned' as const }
    const early = renewBody({ ...base, installedOn: '2016-06-01' }, old)
    if (!('problems' in early)) return expect.fail('Erwartet war eine Meldung')
    expect(early.problems[0].field).toBe('installedOn')
    const year = renewBody({ ...base, installedOn: '2026' }, old)
    expect('problems' in year).toBe(true)
    const ok = renewBody({ ...base, installedOn: '2026-12-05', quantity: '4', manufacturer: ' Hekatron ' }, old)
    if (!('body' in ok)) return expect.fail('Erwartet war ein Rumpf')
    expect(ok.body).toEqual({ installedOn: '2026-12-05', quantity: 4, manufacturer: 'Hekatron', model: null, ownership: 'owned' })
  })

  // Durchsicht K7: Ein neues Gerät baut meist der Vermieter ein; das Eigentum des alten (gemietet, vom Mieter) geht
  // nicht still mit.
  it('belegt das Eigentum mit „vom Vermieter gekauft“ vor, nicht mit dem des alten Geräts', () => {
    const rented = { ...old, ownership: 'rented' as const }
    expect(renewFormOf(rented, '2026-12-05')).toEqual({ installedOn: '2026-12-05', quantity: '3', manufacturer: '', model: '', ownership: 'owned' })
  })
})

describe('Rauchwarnmelder für alle Wohnungen', () => {
  const units = [unit('u1', 'EG'), unit('u2', 'OG')]

  // Durchsicht K5: nur Wohnungen, keine Zimmer einer Wohnung und keine Garagen oder Stellplätze (ohne Fläche und ohne
  // Bewohner, wie `isGarageLike` der Berechnung). Eine Wohnung mit vergessener Fläche, aber Bewohnern bleibt.
  it('bietet nur Wohnungen an, keine Zimmer und keine Stellplätze', () => {
    const all = [
      unit('w', 'EG'), { ...unit('z', 'Zimmer 1', 12), parentUnitId: 'w' }, unit('g', 'Garage', 0), unit('f', 'OG ohne Fläche', 0),
      { ...unit('s', 'Stellplatz eigen', 0), participates: false, selfUsed: true, selfPersons: 0 },
    ]
    const tenancies = [
      { id: 't1', unitId: 'g', tenantName: 'A', persons: 0, start: '2020-01-01', end: null },
      { id: 't2', unitId: 'f', tenantName: 'B', persons: 2, start: '2020-01-01', end: null },
    ] as Tenancy[]
    expect(smokeAlarmUnits(all, tenancies).map((u) => u.id)).toEqual(['w', 'f'])
    // Mit Staffel zählt nur sie, auch wenn die Personenzahl daneben etwas anderes sagt
    const history = (persons: number) => [{ from: '2020-01-01', persons }]
    const contradicting = tenancies.map((t) => (t.id === 't1' ? { ...t, persons: 1, personHistory: history(0) } : { ...t, persons: 0, personHistory: history(2) }))
    expect(smokeAlarmUnits(all, contradicting).map((u) => u.id)).toEqual(['w', 'f'])
  })

  it('legt nur Wohnungen mit Anzahl an und verlangt mindestens eine', () => {
    const r = smokeAlarmsBody({ ...emptySmokeAlarmsForm(), counts: { u1: '3', u2: '' }, installedOn: '2017' }, units)
    if (!('body' in r)) return expect.fail('Erwartet war ein Rumpf')
    expect(r.body).toEqual({ installedOn: '2017', ownership: null, lastDone: {}, units: [{ unitId: 'u1', quantity: 3 }] })
    // Praxisrunde A: die letzte Prüfung gilt für alle Melder; leer heißt „weiß ich nicht“.
    const known = smokeAlarmsBody({ ...emptySmokeAlarmsForm(), counts: { u1: '3' }, lastDoneOn: '2026-03-01' }, units)
    expect('body' in known && known.body.lastDone).toEqual({ 'smokeAlarm.inspection': '2026-03-01' })
    const none = smokeAlarmsBody(emptySmokeAlarmsForm(), units)
    if (!('problems' in none)) return expect.fail('Erwartet war eine Meldung')
    expect(none.problems[0].field).toBe('counts')
    const bad = smokeAlarmsBody({ ...emptySmokeAlarmsForm(), counts: { u2: 'drei' } }, units)
    if (!('problems' in bad)) return expect.fail('Erwartet war eine Meldung')
    expect(bad.problems[0].text).toContain('„OG“')
  })
})

describe('Die Seite', () => {
  const units = [unit('u1', 'EG', 62.5), unit('u2', 'OG')]
  const first = eq({ id: 'a', kind: 'smokeAlarm', label: 'Rauchwarnmelder', installedOn: '2016', removedOn: '2025-02-28' })
  const second = eq({ id: 'b', kind: 'smokeAlarm', label: 'Rauchwarnmelder', installedOn: '2025-03-01', replacesId: 'a' })
  const house = eq({ id: 'c', unitId: null, kind: 'elevator', label: 'Aufzug' })

  it('beschreibt den Verlauf über die erneuerten Geräte', () => {
    expect(historyOf(second, [first, second])).toBe('seit 2016, erneuert 01.03.2025')
    expect(historyOf(first, [first, second])).toBeNull()
  })

  it('ordnet nach Haus und Wohnungen und blendet Ausgebaute nur auf Wunsch ein', () => {
    const areas = equipmentAreas([first, second, house], units, '2026-12-05', false)
    expect(areas.map((a) => a.title)).toEqual(['Ganzes Haus', 'EG (62,5 m²)', 'OG (50 m²)'])
    expect(areas[0].rows.map((r) => r.eq.id)).toEqual(['c'])
    expect(areas[1].rows.map((r) => r.eq.id)).toEqual(['b'])
    expect(equipmentAreas([first, second, house], units, '2026-12-05', true)[1].rows.map((r) => r.eq.id)).toEqual(['a', 'b'])
    expect(removedCount([first, second, house], '2026-12-05')).toBe(1)
    // Praxisrunde A: Bei einer Eigentumswohnung heißt der Ort „Gemeinschaftseigentum“.
    expect(equipmentAreas([house], units, '2026-12-05', false, 'etw')[0].title).toBe('Gemeinschaftseigentum')
    expect(placeOptions(units, null, 'etw')[0].label).toBe('Gemeinschaftseigentum')
    expect(placeOptions(units, null, 'mfh')[0].label).toBe('Ganzes Haus')
  })
})

describe('Ausstattung in der Mieterhöhung', () => {
  const kitchen = eq({ id: 'k', label: 'Einbauküche', ownership: 'tenant', tenantTenancyId: 't1' })
  const floor = eq({ id: 'f', kind: 'flooring', label: 'Parkett', ownership: 'tenant' })
  const paid = eq({ id: 'p', kind: 'bathroom', label: 'Bad', ownership: 'tenant', tenantReimbursed: true })
  const other = eq({ id: 'o', kind: 'stove', label: 'Kaminofen', ownership: 'tenant', tenantTenancyId: 't0' })
  const own = eq({ id: 'w', kind: 'windows', label: 'Fenster', ownership: 'owned' })
  const gone = eq({ id: 'g', kind: 'doors', label: 'Türen', ownership: 'tenant', removedOn: '2024' })
  const all = [kitchen, floor, paid, other, own, gone]

  it('schlägt nur nicht erstattete Einbauten dieses Mieters als Merkmal vor, das nicht zählt', () => {
    const got = tenantFixtureFeatures(all, 'u1', 't1', [], '2027-01-01')
    expect(got).toEqual<RentFeature[]>([
      { label: 'Einbauküche', kind: 'percent', amount: 0, byTenant: true },
      { label: 'Parkett', kind: 'percent', amount: 0, byTenant: true },
    ])
  })

  it('lässt Merkmale aus, die schon in der Liste stehen', () => {
    const existing: RentFeature[] = [{ label: 'einbauküche', kind: 'percent', amount: 0, byTenant: true }]
    expect(tenantFixtureFeatures(all, 'u1', 't1', existing, '2027-01-01').map((f) => f.label)).toEqual(['Parkett'])
  })
})

describe('#1074 Energieausweis für einzelne Wohnungen', () => {
  const flats = [{ id: 'v', name: 'Vorderhaus', areaM2: 60 }, { id: 'h', name: 'Hinterhaus', areaM2: 50 }, { id: 'z', name: 'Zimmer', parentUnitId: 'h' }] as Unit[]
  const cert = (patch: Partial<Equipment>): Equipment => ({ ...eq({ id: 'a' }), unitId: null, kind: 'energyCertificate', label: 'Energieausweis', ...patch })
  const bodyOf = (form: ReturnType<typeof formFromEquipment>) => { const out = equipmentFormBody(form); return 'body' in out ? out.body : out.problems.map((p) => p.short) }
  it('„Gilt für“ erst ab zwei Wohnungen und nur beim Ausweis; Gespeichertes immer', () => {
    const form = formFromEquipment(cert({}))
    expect(asksCertificateUnits(form, flats)).toBe(true)
    expect(asksCertificateUnits(form, flats.slice(1))).toBe(false)
    expect(asksCertificateUnits({ ...form, onlyUnits: true }, flats.slice(1))).toBe(true)
    expect(asksCertificateUnits({ ...form, kind: 'elevator' }, flats)).toBe(false)
    // Ein Haus mit Garage: nichts zu fragen, ob mit Art „Stellplatz“ oder ohne Art und Fläche
    const garage = (patch: Partial<Unit>) => [...flats.slice(1), { id: 'g', name: 'Garage', areaM2: 0, ...patch }] as Unit[]
    expect(asksCertificateUnits(form, garage({}))).toBe(false)
    expect(asksCertificateUnits(form, garage({ kind: 'stellplatz', areaM2: 15 }))).toBe(false)
    expect(certificateUnits(garage({ kind: 'stellplatz' })).map((u) => u.id)).toEqual(['h'])
    expect(certificateUnits(garage({ kind: 'stellplatz' }), ['g']).map((u) => u.id)).toEqual(['h', 'g'])
  })
  it('Rumpf: ganzes Objekt, gewählte Wohnungen, keine gewählt; andere Arten nennen die Angabe nicht', () => {
    expect(bodyOf(formFromEquipment(cert({})))).toMatchObject({ forUnitIds: null })
    expect(bodyOf(formFromEquipment(cert({ forUnitIds: ['h'] })))).toMatchObject({ forUnitIds: ['h'] })
    expect(bodyOf(formFromEquipment(cert({ forUnitIds: [] })))).toEqual(['Wohnung fehlt'])
    expect(bodyOf(withKind(formFromEquipment(cert({ forUnitIds: ['h'] })), 'elevator'))).not.toHaveProperty('forUnitIds')
  })
  it('Liste und „Erneuern“ nennen die Wohnungen', () => {
    expect(certificateUnitsLabel(cert({}), flats)).toBeNull()
    expect(certificateUnitsLabel(cert({ forUnitIds: ['h'] }), flats)).toBe('gilt für Hinterhaus')
    expect(certificateUnitsLabel(cert({ forUnitIds: [] }), flats)).toBe('gilt für keine Wohnung mehr')
    expect(renewNoteOf(cert({ forUnitIds: ['h'] }), flats)).toContain('Der neue gilt für Hinterhaus, wie der bisherige; die Ausweise der übrigen Wohnungen bleiben')
  })
  it('Wohnungen ohne Ausweis nur, wenn alle heutigen Ausweise beschränkt sind', () => {
    const names = (all: Equipment[]) => unitsWithoutCertificate(all, flats, '2026-12-25').map((u) => u.name)
    expect(names([])).toEqual([])
    expect(names([cert({ forUnitIds: ['v'] })])).toEqual(['Hinterhaus'])
    expect(names([cert({ forUnitIds: ['v'] }), cert({ id: 'b' })])).toEqual([])
    expect(names([cert({ forUnitIds: ['v'] }), cert({ id: 'b', removedOn: '2020' })])).toEqual(['Hinterhaus'])
  })
})

describe('#1052 Energieausweis', () => {
  it('Art und Klasse als Auswahl, Kennwert als Zahl; nur am Haus', () => {
    expect(answerOptions('energyBasis')?.map((o) => o.label)).toEqual(['Weiß ich nicht', 'Bedarfsausweis', 'Verbrauchsausweis'])
    expect(answerOptions('energyClass')?.map((o) => o.value)).toEqual(['', 'A+', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'])
    expect(answerOptions('energyKwh')).toBeNull()
    expect(equipmentKindOptions('property').some((o) => o.value === 'energyCertificate')).toBe(true)
    expect(equipmentKindOptions('unit').some((o) => o.value === 'energyCertificate')).toBe(false)
  })
  it('Angaben gespeichert wie eingegeben, Kennwert als ganze Zahl', () => {
    const form = { ...withKind(emptyEquipmentForm('property'), 'energyCertificate'), installedOn: '05.2021', answers: { energyBasis: 'consumption', energyKwh: '120', energyClass: 'D', fuel: 'gas' } }
    const out = equipmentFormBody(form)
    if (!('body' in out)) return expect.unreachable()
    expect(out.body.answers).toEqual({ energyBasis: 'consumption', energyKwh: 120, energyClass: 'D', fuel: 'gas' })
    expect('problems' in equipmentFormBody({ ...form, answers: { energyKwh: '120,5' } })).toBe(true)
  })
  it('Erneuern: der Satz sagt, dass die Werte des alten Ausweises nicht mitgehen', () => {
    expect(renewNoteOf({ ...eq({ id: 'a' }), kind: 'energyCertificate', label: 'Energieausweis', installedOn: '2014' })).toBe('Der bisherige Energieausweis (ausgestellt 2014) gilt als ersetzt am Tag vor dem neuen und bleibt unter „Ausgebaute zeigen“ im Verlauf. Seine Werte gehen nicht mit: Tragen Sie die des neuen Ausweises danach im Fenster zum Bearbeiten ein.')
    expect(renewNoteOf(eq({ id: 'k', installedOn: '2019' }))).toBe('Das bisherige Gerät (seit 2019) gilt als ausgebaut am Tag vor dem Einbau des neuen und bleibt unter „Ausgebaute zeigen“ im Verlauf.')
  })
  it('Felder: „Ausgestellt am“, Angaben aus dem Ausweis, ohne Anzahl, Hersteller, Eigentum und Zustand', () => {
    expect(equipmentFieldsOf('energyCertificate')).toEqual({ installedOn: 'Ausgestellt am (Jahr genügt)', questions: 'Angaben aus dem Energieausweis', device: false, create: 'Energieausweis anlegen', removedOn: 'Ersetzt oder ungültig ab' })
    expect(equipmentFieldsOf('kitchen')).toEqual({ installedOn: 'Eingebaut seit (Jahr genügt)', questions: 'Angaben, die über Prüfungen entscheiden', device: true, create: 'Gerät anlegen', removedOn: 'Ausgebaut am' })
  })
})
