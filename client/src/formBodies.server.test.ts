// Die Rümpfe der Formulare gegen den echten Server (Praxisprüfung zu #801): Der Schlüssel „nach Anzahl der Geräte“ ließ
// sich im Formular nicht speichern, weil das Formular Felder, die nicht zum Schlüssel gehören, als `null` schickt und der
// Wächter des Servers `null` als Angabe las. Die Tests auf beiden Seiten sahen das nicht: Die Formulartests prüften nur
// den Rumpf, die API-Tests schickten von Hand geschriebene Rümpfe ohne diese Felder. Hier baut der Body-Builder des
// Clients den Rumpf, und der Server muss ihn annehmen, beim Anlegen und beim Ändern aus dem gespeicherten Stand.
//
// Wer einen Wächter für ein Formular dieses Vorhabens (Kosten, Mietverhältnis, Ausstattung, Prüfungen, Arbeiten, Schäden)
// schreibt oder einen Body-Builder ändert, ergänzt hier den Weg des Formulars.
//
// Server und Startgriff werden wie in heatingTodo.berechnung.test.ts über einen Pfad in einer Variablen geladen: vitest
// lädt das Modul, die Typprüfung des Clients folgt ihm nicht. `startServer` setzt die Pflichtangaben jedes Serverstarts
// (Wegwerf-Ordner in NKA_DATA_DIR, CI, NKA_UPDATE_URL auf einen geschlossenen Port, NKA_HOST=127.0.0.1).
import { afterAll, beforeAll, expect, test } from 'vitest'
import type { CostItem, Equipment, Tenancy, Unit } from './types'
import type { DutyListItem } from '../../shared/maintenance/duties.ts'
import { calendarYearPeriod } from '../../shared/period.ts'
import { localDay } from '../../shared/today.ts'
import { EMPTY_ITEM_FORM, buildCostItemBody, itemToForm, type ItemForm } from './costForm'
import { withDeviceAgreement } from './deviceKeyForm'
import { emptyEquipmentForm, emptySmokeAlarmsForm, equipmentFormBody, formFromEquipment, lastDoneDuties, smokeAlarmsBody } from './equipmentForm'
import { withDuty, withPlace, workBody, workFormOf } from './workForm'
import { invoiceLinkBody, workInvoiceForm, workInvoiceStart } from './workInvoice'
import type { Damage, Meter, WorkEntry } from '../../shared/types.ts'
import { damageBody, damageFormOf } from './damageForm'
import { dutySettingsBody, dutySettingsFormOf } from './dutyForm'
import { parkingBody } from './parkingForm'
import { vatBody, vatFormOf } from './vatForm'
import { buildCaretakerTasks, buildSchedule } from './tenancyModel'
import { anchorOfKey, asDocumentBody, classifyIntake, placeKeyOf } from './intakeClassify'
import { propertyBody, propertyToForm } from './propertyForm'
import type { ItemFinancing, Loan } from '../../shared/types.ts'
import { financingBody, financingToForm } from './financingForm'
import { divide, loanBody, loanToForm, newLoanForm, newRepaymentForm, newYearForm, repaymentBody, savedYear, setPart, yearBody } from './loanForm'
import { tenantNumberBody } from './tenantNumber'
import { asPaymentMethod, paymentMethodOf } from './paymentMethod'
import type { HeatingPeriodView, HeatingPlant, Property } from './types'
import { emptyOperatingPowerForm, operatingPowerFormOf, operatingPowerPreview, operatingPowerRequest } from './operatingPowerForm'

type Server = { base: string; stop: () => void; api: <T>(path: string, init?: RequestInit) => Promise<T> }
const API = new URL('../../server/testing/api.ts', import.meta.url).href
const { startServer } = (await import(/* @vite-ignore */ API)) as { startServer: () => Promise<Server> }

const TODAY = localDay(new Date())
const PERIOD = calendarYearPeriod(2025)

let s: Server
let units: Unit[]
let tenancies: Tenancy[]
beforeAll(async () => {
  s = await startServer()
  const post = <T>(path: string, body: unknown) => s.api<T>(path, { method: 'POST', body: JSON.stringify(body) })
  for (const [name, alarms] of [['EG', 1], ['OG', 3]] as const) {
    const u = await post<Unit>('/api/units', { name, areaM2: 50, participates: true })
    await post<Equipment>('/api/equipment', { unitId: u.id, kind: 'smokeAlarm', quantity: alarms, installedOn: '2018' })
    await post<Tenancy>('/api/tenancies', {
      unitId: u.id, tenantName: `Mieter ${name}`, persons: 1, start: '2020-01-01', end: null,
      prepayments: [{ from: '2020-01', monthlyCents: 10000 }], prepaymentOverrides: {}, baseRents: [{ from: '2020-01', monthlyCents: 50000 }],
    })
  }
  units = await s.api<Unit[]>('/api/units')
  tenancies = await s.api<Tenancy[]>('/api/tenancies')
}, 120000)
afterAll(() => s?.stop())

// Wie die Seiten schicken: JSON, die Antwort des Servers bei einer Ablehnung im Fehler.
async function send<T>(method: 'POST' | 'PUT', path: string, body: unknown): Promise<T> {
  const res = await fetch(`${s.base}${path}`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const text = await res.text()
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status}: ${text}`)
  return JSON.parse(text) as T
}
function bodyOf<B>(result: { body: B } | { problems: unknown } | { error: string }): B {
  if (!('body' in result)) throw new Error(`Das Formular lehnt ab: ${JSON.stringify(result)}`)
  return result.body
}

test('Kosten: Schlüssel nach Anzahl der Geräte, angelegt und geändert mit dem Rumpf des Formulars', async () => {
  const form: ItemForm = { ...EMPTY_ITEM_FORM, category: 'Sonstige Betriebskosten', description: 'Wartung Rauchwarnmelder', amount: '40,00', key: 'devices', deviceKind: 'smokeAlarm' }
  const agreed = withDeviceAgreement(form, 'all', units, tenancies, PERIOD)
  const created = await send<CostItem>('POST', '/api/costItems', bodyOf(buildCostItemBody(agreed, units, PERIOD, tenancies)))
  expect(created.key).toBe('devices')
  expect(created.keyAgreedTenancyIds?.length).toBe(2)
  // Ändern: das Formular aus dem gespeicherten Stand, wie Kosten.tsx es öffnet.
  const edit = { ...itemToForm(created), description: 'Wartung RWM' }
  const edited = await send<CostItem>('PUT', `/api/costItems/${created.id}`, bodyOf(buildCostItemBody(edit, units, PERIOD, tenancies)))
  expect(edited.description).toBe('Wartung RWM')
  expect(edited.deviceKind).toBe('smokeAlarm')
  // Ohne Vereinbarung ebenso.
  const none = withDeviceAgreement(form, 'none', units, tenancies, PERIOD)
  expect((await send<CostItem>('POST', '/api/costItems', bodyOf(buildCostItemBody(none, units, PERIOD, tenancies)))).key).toBe('devices')
})

test('Kosten: Vorwegabzug für Gewerbe (#1015) angelegt, geändert, bei einer Gutschrift und wieder ohne', async () => {
  const form: ItemForm = { ...EMPTY_ITEM_FORM, category: 'Müllabfuhr', description: 'Müllabfuhr', amount: '1.000,00', key: 'area', commercialMode: 'percent', commercialValue: '12,5' }
  const created = await send<CostItem>('POST', '/api/costItems', bodyOf(buildCostItemBody(form, units, PERIOD, tenancies)))
  expect(created.commercialShare).toEqual({ mode: 'percent', basisPoints: 1250 })
  const edited = await send<CostItem>('PUT', `/api/costItems/${created.id}`, bodyOf(buildCostItemBody({ ...itemToForm(created), description: 'Müll' }, units, PERIOD, tenancies)))
  expect(edited.commercialShare).toEqual({ mode: 'percent', basisPoints: 1250 })
  const credit = await send<CostItem>('POST', '/api/costItems', bodyOf(buildCostItemBody({ ...form, amount: '-100,00', commercialMode: 'amount', commercialValue: '40,00' }, units, PERIOD, tenancies)))
  expect(credit.commercialShare).toEqual({ mode: 'amount', amountCents: -4000 })
  const off = await send<CostItem>('PUT', `/api/costItems/${created.id}`, bodyOf(buildCostItemBody({ ...itemToForm(edited), commercialMode: '' }, units, PERIOD, tenancies)))
  expect(off.commercialShare).toBeUndefined()
})

test('Mietverhältnis: Stellplatz und Hauswarttätigkeiten mit den Teilen des Rumpfs der Stammdaten, auch wieder ohne', async () => {
  const tenancy = tenancies[0] ?? expect.unreachable('kein Mietverhältnis')
  const parts = (parking: Parameters<typeof parkingBody>[0], tasks: Parameters<typeof buildCaretakerTasks>[0], fees: { from: string; amount: string }[]) => {
    const p = parkingBody(parking, tenancy.start)
    const c = buildCaretakerTasks(tasks, tenancy.start)
    const f = buildSchedule(fees, tenancy.start, 'caretakerFee')
    if ('problems' in p || 'problem' in c || 'problems' in f) throw new Error('Das Formular lehnt ab')
    return { ...p.body, caretakerTasks: c.tasks, caretakerFees: f.schedule }
  }
  const withAll = await send<Tenancy>('PUT', `/api/tenancies/${tenancy.id}`, parts(
    { parking: 'separate', parkingLabel: 'TG 4', parkingUnitId: '', parkingRents: [{ from: '', amount: '50,00' }] },
    [{ task: 'Gartenpflege', from: '', until: '' }], [{ from: '', amount: '20,00' }],
  ))
  expect(withAll.parking).toBe('separate')
  expect(withAll.caretakerTasks?.length).toBe(1)
  const included = await send<Tenancy>('PUT', `/api/tenancies/${tenancy.id}`, parts({ parking: 'included', parkingLabel: '', parkingUnitId: '', parkingRents: [] }, [], []))
  expect(included.parking).toBe('included')
  const none = await send<Tenancy>('PUT', `/api/tenancies/${tenancy.id}`, parts({ parking: '', parkingLabel: '', parkingUnitId: '', parkingRents: [] }, [], []))
  expect(none.parking).toBeUndefined()
  expect(none.caretakerTasks).toBeUndefined()
})

test('Mietverhältnis: Mieternummer (#902) mit dem Rumpf des Formulars gesetzt und geleert', async () => {
  const tenancy = tenancies[1] ?? expect.unreachable('kein zweites Mietverhältnis')
  const set = await send<Tenancy>('PUT', `/api/tenancies/${tenancy.id}`, tenantNumberBody(' W-OG/01 '))
  expect(set.tenantNumber).toBe('W-OG/01')
  // Geleert: Der Rumpf nennt den Schlüssel mit null, sonst bliebe die Nummer stehen.
  const cleared = await send<Tenancy>('PUT', `/api/tenancies/${tenancy.id}`, tenantNumberBody(''))
  expect(cleared.tenantNumber).toBeUndefined()
})

test('Mietverhältnis: Zahlungsweg (#945) aus dem Formular gesetzt und zurückgesetzt', async () => {
  const tenancy = tenancies[1] ?? expect.unreachable('kein zweites Mietverhältnis')
  const set = await send<Tenancy>('PUT', `/api/tenancies/${tenancy.id}`, { paymentMethod: asPaymentMethod('lastschrift') })
  expect(set.paymentMethod).toBe('lastschrift')
  expect(paymentMethodOf(set)).toBe('lastschrift')
  const back = await send<Tenancy>('PUT', `/api/tenancies/${tenancy.id}`, { paymentMethod: asPaymentMethod('ueberweisung') })
  expect(back.paymentMethod).toBeUndefined()
  expect(paymentMethodOf(back)).toBe('ueberweisung')
})

test('Mietverhältnis: Umsatzsteuer (#316) mit dem Rumpf des Formulars angelegt, geändert und wieder entfernt', async () => {
  const shop = await send<Unit>('POST', '/api/units', { name: 'Laden', areaM2: 80, participates: true, kind: 'gewerbe' })
  const base = {
    unitId: shop.id, tenantName: 'Bäckerei Korn', persons: 1, start: '2026-01-01', end: null,
    prepayments: [{ from: '2026-01', monthlyCents: 20000 }], prepaymentOverrides: {}, baseRents: [{ from: '2026-01', monthlyCents: 150000 }],
  }
  const form = { ...vatFormOf({}, 2026), agreed: 'yes' as const, onTop: 'yes' as const, entered: 'gross' as const, usage: 'yes' as const, confirmedOn: '2026-01-05', until: '01.2028', endReason: 'contractEnd' as const }
  const created = await send<Tenancy>('POST', '/api/tenancies', { ...base, ...bodyOf(vatBody(form, base.start, TODAY)) })
  expect(created.vat?.map((v) => [v.from, v.treatment])).toEqual([['2026-01', 'opted'], ['2028-01', 'exempt']])
  expect(created.vatConfirmations?.[0]?.answer).toBe('yes')
  // Ändern aus dem gespeicherten Stand, wie Stammdaten.tsx es öffnet.
  const edit = { ...vatFormOf(created, 2026), onTop: 'no' as const }
  const edited = await send<Tenancy>('PUT', `/api/tenancies/${created.id}`, bodyOf(vatBody(edit, base.start, TODAY)))
  expect(edited.vat?.[0]?.onTop).toBe('no')
  // Ohne Option: alle drei Listen leer.
  const removed = await send<Tenancy>('PUT', `/api/tenancies/${created.id}`, bodyOf(vatBody({ ...vatFormOf(edited, 2026), agreed: 'no' }, base.start, TODAY)))
  expect(removed.vat ?? []).toEqual([])
  expect(removed.vatConfirmations ?? []).toEqual([])
})

// Praxistest 0.22: „netto“ beim ersten Eintragen der Option geht mit dem Rumpf des Formulars durch; die Beträge bleiben,
// wie eingegeben, und gelten netto.
test('Mietverhältnis: Umsatzsteuer mit netto eingetragenen Beträgen angelegt', async () => {
  const shop = await send<Unit>('POST', '/api/units', { name: 'Laden 2', areaM2: 80, participates: true, kind: 'gewerbe' })
  const base = {
    unitId: shop.id, tenantName: 'Bäckerei Krume', persons: 1, start: '2026-01-01', end: null,
    prepayments: [{ from: '2026-01', monthlyCents: 38000 }], prepaymentOverrides: {}, baseRents: [{ from: '2026-01', monthlyCents: 145000 }],
  }
  const form = { ...vatFormOf({}, 2026), agreed: 'yes' as const, onTop: 'yes' as const, entered: 'net' as const, usage: 'yes' as const, confirmedOn: '2026-01-05' }
  const created = await send<Tenancy>('POST', '/api/tenancies', { ...base, ...bodyOf(vatBody(form, base.start, TODAY)) })
  expect(created.vat?.map((v) => [v.from, v.amountsBasis])).toEqual([['2026-01', 'net']])
  expect(created.baseRents.map((r) => r.monthlyCents)).toEqual([145000])
  // Wieder geöffnet und gespeichert: bleibt netto, ohne neue Frage.
  const again = await send<Tenancy>('PUT', `/api/tenancies/${created.id}`, bodyOf(vatBody(vatFormOf(created, 2026), base.start, TODAY)))
  expect(again.vat?.map((v) => v.amountsBasis)).toEqual(['net'])
})

test('Objekt: eigene Angaben zur Umsatzsteuer (#316) mit dem Rumpf des Formulars gesetzt und wieder zurück', async () => {
  const [stored] = await s.api<Property[]>('/api/properties')
  if (!stored) throw new Error('kein Objekt')
  const unchanged = propertyBody(propertyToForm(stored))
  if ('error' in unchanged) throw new Error(unchanged.error)
  expect('ownVatEntity' in unchanged || 'vatStatus' in unchanged).toBe(false)
  const form = propertyToForm(stored)
  const own = propertyBody({ ...form, vat: { ...form.vat, own: 'own', steps: [{ from: '2026-01-01', status: 'regular' }], taxNumber: '21/815/08150' } })
  if ('error' in own) throw new Error(own.error)
  const saved = await send<Property>('PUT', `/api/properties/${stored.id}`, own)
  expect(saved).toMatchObject({ ownVatEntity: true, vatStatus: [{ from: '2026-01-01', status: 'regular' }], taxNumber: '21/815/08150' })
  const back = propertyToForm(saved)
  const plain = propertyBody({ ...back, vat: { ...back.vat, own: 'settings' } })
  if ('error' in plain) throw new Error(plain.error)
  const reset = await send<Property>('PUT', `/api/properties/${stored.id}`, plain)
  expect(reset.ownVatEntity ?? false).toBe(false)
  expect(reset.vatStatus ?? []).toEqual([])
  expect(reset.taxNumber ?? null).toBeNull()
})

test('Kosten: vom Mieter als Hauswart erledigt, angelegt und geändert', async () => {
  const form: ItemForm = { ...EMPTY_ITEM_FORM, category: 'Gartenpflege', description: 'Gartenpflege', amount: '300,00', key: 'area', doneByCaretaker: true }
  const created = await send<CostItem>('POST', '/api/costItems', bodyOf(buildCostItemBody(form, units, PERIOD, tenancies)))
  expect(created.doneByCaretaker).toBe(true)
  const edited = await send<CostItem>('PUT', `/api/costItems/${created.id}`, bodyOf(buildCostItemBody({ ...itemToForm(created), doneByCaretaker: false }, units, PERIOD, tenancies)))
  expect(edited.doneByCaretaker).toBeUndefined()
})

test('Ausstattung: am Haus und an der Wohnung angelegt, vom Mieter eingebaut, geändert', async () => {
  const unit = units[0] ?? expect.unreachable('keine Wohnung')
  const tenancy = tenancies.find((t) => t.unitId === unit.id) ?? expect.unreachable('kein Mietverhältnis')
  const house = await send<Equipment>('POST', '/api/equipment', { ...bodyOf(equipmentFormBody(emptyEquipmentForm('property'))), unitId: null })
  const kitchen = await send<Equipment>('POST', '/api/equipment', {
    ...bodyOf(equipmentFormBody({ ...emptyEquipmentForm('unit', 'kitchen'), ownership: 'tenant', tenantTenancyId: tenancy.id, tenantReimbursed: 'no' })), unitId: unit.id,
  })
  expect(kitchen.tenantTenancyId).toBe(tenancy.id)
  for (const eq of [house, kitchen]) {
    const edited = await send<Equipment>('PUT', `/api/equipment/${eq.id}`, { ...bodyOf(equipmentFormBody({ ...formFromEquipment(eq), note: 'geändert' })), unitId: eq.unitId ?? null })
    expect(edited.note).toBe('geändert')
  }
})

test('Ausstattung: letzte Prüfung beim Anlegen aus dem Formular, auch für alle Rauchwarnmelder', async () => {
  const stock = { unitCount: units.filter((u) => !u.parentUnitId).length, propertyKind: 'mfh' as const }
  const heatingForm = { ...emptyEquipmentForm('property', 'heating'), installedOn: '2012', answers: { fuel: 'gas' }, lastDone: { 'heating.maintenance': '2026-10-01' } }
  expect(lastDoneDuties(heatingForm, stock).map((q) => q.dutyKey)).toContain('heating.maintenance')
  const heating = await send<Equipment>('POST', '/api/equipment', { ...bodyOf(equipmentFormBody(heatingForm, stock)), unitId: null })
  const dwellings = units.filter((u) => !u.parentUnitId)
  const alarms = await send<Equipment[]>('POST', '/api/equipment/smoke-alarms', bodyOf(smokeAlarmsBody({ ...emptySmokeAlarmsForm(), counts: Object.fromEntries(dwellings.map((u) => [u.id, '2'])), lastDoneOn: '2026-03-01' }, dwellings)))
  const { items } = await s.api<{ items: DutyListItem[] }>('/api/duties')
  // Nur die genannte Pflicht (Durchsicht M1): die Wartung, nicht Abgasmessung oder Kehren.
  expect(items.filter((d) => d.equipmentId === heating.id && d.lastDoneOn === '2026-10-01').map((d) => d.dutyKey)).toEqual(['heating.maintenance'])
  for (const a of alarms) expect(items.find((d) => d.equipmentId === a.id && d.dutyKey === 'smokeAlarm.inspection')?.lastDoneOn).toBe('2026-03-01')
})

test('Prüfungen: Einstellung einer Pflicht mit dem Rumpf des Formulars', async () => {
  const { items } = await s.api<{ items: DutyListItem[] }>('/api/duties')
  const item = items.find((i) => i.equipmentId !== null && i.kindLabel === 'Rauchwarnmelder') ?? expect.unreachable('keine Pflicht des Rauchwarnmelders')
  const form = { ...dutySettingsFormOf(item), lastDoneOn: TODAY }
  await send('PUT', `/api/equipment/${item.equipmentId}/duties/${item.dutyKey}`, { ...bodyOf(dutySettingsBody(form, item, TODAY)), ifUnchanged: item.setting ?? {} })
})

test('Arbeiten und Schäden: am Haus, an der Wohnung und am Gerät angelegt und geändert', async () => {
  const unit = units[0] ?? expect.unreachable('keine Wohnung')
  const alarm = (await s.api<Equipment[]>('/api/equipment')).find((e) => e.kind === 'smokeAlarm' && e.unitId === unit.id) ?? expect.unreachable('kein Rauchwarnmelder')
  const { items } = await s.api<{ items: DutyListItem[] }>('/api/duties')
  const duty = items.find((i) => i.equipmentId === alarm.id)?.dutyKey ?? expect.unreachable('keine Pflicht am Gerät')
  for (const place of ['', `unit:${unit.id}`, `equipment:${alarm.id}`]) {
    const damage = await send<{ id: string }>('POST', '/api/damages', bodyOf(damageBody({ ...damageFormOf(null, TODAY, place), title: 'Tür klemmt' }, TODAY)))
    const stored = (await s.api<Parameters<typeof damageFormOf>[0][]>('/api/damages')).find((d) => d?.id === damage.id) ?? null
    await send('PUT', `/api/damages/${damage.id}`, bodyOf(damageBody({ ...damageFormOf(stored, TODAY), description: 'geändert' }, TODAY)))
    const preset = place.startsWith('equipment:') ? { place, dutyKey: duty } : { place, kind: 'repair' as const, damageId: damage.id }
    const work = await send<{ id: string }>('POST', '/api/works', bodyOf(workBody(workFormOf(null, TODAY, preset), TODAY)))
    const storedWork = (await s.api<Parameters<typeof workFormOf>[0][]>('/api/works')).find((w) => w?.id === work.id) ?? null
    await send('PUT', `/api/works/${work.id}`, bodyOf(workBody({ ...workFormOf(storedWork, TODAY), note: 'geändert' }, TODAY)))
  }
})

// #893: Meldung mit dem Rumpf des Formulars, erledigt über die Arbeit mit „Meldung damit erledigt“.
test('Meldung: angelegt, geändert und über die Arbeit erledigt, mit den Rümpfen der Formulare', async () => {
  const unit = units[0] ?? expect.unreachable('keine Wohnung')
  const place = `unit:${unit.id}`
  const request = await send<Damage>('POST', '/api/damages', bodyOf(damageBody({ ...damageFormOf(null, TODAY, place, [], [], 'request'), title: 'Abfluss verstopft' }, TODAY)))
  expect(request.kind).toBe('request')
  await send('PUT', `/api/damages/${request.id}`, bodyOf(damageBody({ ...damageFormOf(request, TODAY), description: 'Bad' }, TODAY)))
  const damages = await s.api<Damage[]>('/api/damages')
  const form = workFormOf(null, TODAY, { place, kind: 'repair', damageId: request.id, damageDone: true })
  await send('POST', '/api/works', bodyOf(workBody(form, TODAY, damages)))
  const done = (await s.api<Damage[]>('/api/damages')).find((d) => d.id === request.id)
  expect(done).toMatchObject({ kind: 'request', status: 'done', doneOn: TODAY })
})

test('Rechnung aus der Arbeit (Praxisrunde B): Position aus der Vorbelegung angelegt, dann über den Teilrumpf mit der Arbeit verknüpft', async () => {
  const unit = units[0] ?? expect.unreachable('keine Wohnung')
  const work = await send<WorkEntry>('POST', '/api/works', bodyOf(workBody({ ...workFormOf(null, TODAY, { place: `unit:${unit.id}`, kind: 'repair' }), contractor: 'Sanitär Klein', doneOn: '2025-06-18' }, TODAY)))
  const meters = await s.api<Meter[]>('/api/meters')
  for (const refund of [false, true]) {
    const form: ItemForm = { ...workInvoiceForm(workInvoiceStart(work, { title: 'Wasserfleck' }, refund), units, meters), amount: refund ? '-300,00' : '1.200,00' }
    const item = await send<CostItem>('POST', '/api/costItems', bodyOf(buildCostItemBody(form, units, PERIOD, tenancies)))
    expect(item).toMatchObject({ category: 'Nicht umlagefähig', amountCents: refund ? -30000 : 120000 })
    const fresh = (await s.api<WorkEntry[]>('/api/works')).find((w) => w.id === work.id) ?? expect.unreachable('Arbeit fehlt')
    const link = invoiceLinkBody(fresh, [item.id]) ?? expect.unreachable('schon verknüpft')
    await send('PUT', `/api/works/${work.id}`, link)
  }
  const linked = (await s.api<WorkEntry[]>('/api/works')).find((w) => w.id === work.id)
  expect(linked?.costItemIds).toHaveLength(2)
})

test('Arbeiten: Sammelerledigung an allen Rauchwarnmeldern, angelegt und geändert mit dem Rumpf des Formulars', async () => {
  const equipment = await s.api<Equipment[]>('/api/equipment')
  const alarms = equipment.filter((e) => e.kind === 'smokeAlarm' && !e.removedOn)
  expect(alarms.length).toBeGreaterThan(1)
  const form = withDuty(withPlace(workFormOf(null, TODAY, { kind: 'maintenance' }), 'kind:smokeAlarm'), 'smokeAlarm.inspection', equipment)
  const work = await send<{ id: string, dutyEquipmentIds: string[] }>('POST', '/api/works', bodyOf(workBody({ ...form, contractor: 'Brandschutz' }, TODAY)))
  expect([...work.dutyEquipmentIds].sort()).toEqual(alarms.map((a) => a.id).sort())
  const stored = (await s.api<Parameters<typeof workFormOf>[0][]>('/api/works')).find((w) => w?.id === work.id) ?? null
  const again = workFormOf(stored, TODAY, {}, equipment)
  const edited = await send<{ dutyEquipmentIds: string[] }>('PUT', `/api/works/${work.id}`, bodyOf(workBody({ ...again, dutyEquipmentIds: again.dutyEquipmentIds.slice(1) }, TODAY)))
  expect(edited.dutyEquipmentIds.length).toBe(alarms.length - 1)
})

test('Eingang (#802): ein Dokument aus dem Posteingang mit dem Rumpf aus intakeClassify, am Mietverhältnis und am Haus', async () => {
  const props = await s.api<{ id: string }[]>('/api/properties')
  const propertyId = props[0]?.id ?? expect.fail('kein Objekt')
  const upload = async (name: string) => {
    const fd = new FormData()
    fd.append('file', new Blob(['%PDF-1.4\n'], { type: 'application/pdf' }), name)
    const res = await fetch(`${s.base}/api/upload`, { method: 'POST', body: fd })
    return ((await res.json()) as { file: string }).file
  }
  const ctx = { units, tenancies, today: TODAY }
  for (const name of ['Mietvertrag Mieter OG.pdf', 'Energieausweis.pdf']) {
    const file = await upload(name)
    const guess = classifyIntake({ name, type: 'application/pdf' }, ctx)
    const place = anchorOfKey(placeKeyOf(guess.place), ctx, propertyId)
    const doc = await send<{ kind: string; tenancyId: string | null; serial: number | null }>('POST', `/api/uploads/${encodeURIComponent(file)}/as-document`,
      asDocumentBody({ kind: guess.kind, date: '2025-01-15', title: name, place, folderId: null }, propertyId))
    expect(doc.kind).toBe(guess.kind)
    expect(doc.serial).not.toBeNull()
    expect(doc.tenancyId).toBe(guess.place?.tenancyId ?? null)
  }
})

// #891: Die Karte „Betriebsstrom“ bucht mit ihrem Rumpf, öffnet mit dem, was der Server gespeichert hat, und ändert die
// Buchung mit demselben Rumpf und `replace`, ohne eine zweite anzulegen.
test('Betriebsstrom: geschätzt gebucht, wieder geöffnet und geändert mit dem Rumpf der Karte', async () => {
  const { plant } = await send<{ plant: HeatingPlant }>('POST', '/api/heating-plants', { name: 'Gas', energy: 'gas', method: 'manual' })
  await send<CostItem>('POST', '/api/costItems', { period: '2025-01', category: 'Heizung und Warmwasser', description: 'Gas 2025', amountCents: 300000, key: 'area', heatingPart: 'fuel', heatingPlantId: plant.id })
  const strom = await send<CostItem>('POST', '/api/costItems', { period: '2025-01', category: 'Beleuchtung/Allgemeinstrom', description: 'Hausstrom 2025', amountCents: 105000, key: 'area' })
  const form = {
    ...emptyOperatingPowerForm(), generalItemId: strom.id, billKwh: '3.000', heatingDays: '220',
    devices: [{ label: 'Umwälzpumpe', watts: '45,5', hours: '24', days: '' }, { label: 'Warmwasserpumpe', watts: '25', hours: '2', days: '365' }],
  }
  await send('POST', `/api/heating-plants/${plant.id}/operating-power`, operatingPowerRequest(form, '2025-01'))
  const views = await s.api<HeatingPeriodView[]>(`/api/heating-plants/${plant.id}/periods?period=2025`)
  const view = views[0]?.operatingPower ?? expect.unreachable('keine gespeicherte Schätzung')
  const reopened = operatingPowerFormOf(view, [strom.id])
  expect(reopened).toEqual(form)
  const bookedId = view.estimate?.deductionId ?? expect.unreachable('kein gebuchter Abzug')
  const changed = { ...reopened, heatingDays: '200' }
  const result = await send<{ replaced: boolean; deduction: CostItem }>('POST', `/api/heating-plants/${plant.id}/operating-power`, { ...operatingPowerRequest(changed, '2025-01'), replace: bookedId })
  expect(result.replaced).toBe(true)
  const items = (await s.api<CostItem[]>('/api/costItems')).filter((c) => c.operatingPower !== undefined)
  const preview = operatingPowerPreview(changed, [strom])
  if (!preview.ok) return expect.unreachable(preview.text)
  expect(items.map((c) => c.amountCents).sort((a, b) => a - b)).toEqual([-preview.cents, preview.cents])
})

// #1148: Darlehen, Jahreswert und Sondertilgung mit den Rümpfen der Fenster, wieder geöffnet und unverändert gespeichert.
test('Darlehen: angelegt, aufgeteilt, Jahreswert und Sondertilgung mit den Rümpfen der Fenster', async () => {
  const [house] = await s.api<Property[]>('/api/properties')
  const unit = units[0]
  if (!house || !unit) return expect.unreachable('Bestand fehlt')
  const q = `?property=${house.id}`
  const whole = await send<Loan>('POST', `/api/loans${q}`, bodyOf(loanBody({ ...newLoanForm(house.id), label: 'Kauf', amount: '100.000', iban: 'DE58123456780123456789', fixedUntil: '2030-06-30' }, null)))
  expect(loanBody(loanToForm(whole), whole)).toEqual({ body: { label: 'Kauf', lender: null, iban: whole.iban, amountCents: 10_000_000, paidOutOn: null, firstPaymentOn: null, endsOn: null, note: null, splits: whole.splits, terms: whole.terms } })
  const form = setPart(setPart(divide(loanToForm(whole)), 0, 0, { amount: '60.000' }), 0, 1, { place: `${house.id}/${unit.id}`, amount: '30.000' })
  const shared = await send<Loan>('PUT', `/api/loans/${whole.id}${q}`, { ...bodyOf(loanBody(form, whole)), ifUnchanged: whole })
  expect(shared.splits[0]?.parts.map((p) => [p.unitId, p.amountCents])).toEqual([[null, 6_000_000], [unit.id, 3_000_000]])
  const { year, values } = bodyOf(yearBody({ ...newYearForm(shared, TODAY), year: '2024', interest: '0', balance: '90.000' }, TODAY, { hasFile: false, isNew: true, loan: shared }))
  const withYear = await send<Loan>('PUT', `/api/loans/${whole.id}/years/${year}${q}`, { ...values, ifUnchanged: savedYear(shared, year) })
  expect(withYear.years).toEqual([{ year: 2024, interestCents: 0, principalCents: null, balanceCents: 9_000_000 }])
  const extra = await send<Loan>('POST', `/api/loans/${whole.id}/repayments${q}`, bodyOf(repaymentBody({ ...newRepaymentForm(), date: '2024-06-30', amount: '5.000' }, TODAY)))
  expect(extra.repayments.map((r) => [r.kind, r.date, r.amountCents])).toEqual([['extra', '2024-06-30', 500_000]])
  // Zuordnung einer Zinsposition mit dem Rumpf des Fensters (Schritt 4)
  const cost = await send<CostItem>('POST', `/api/costItems${q}`, { period: '2024-01', category: 'Nicht umlagefähig', description: 'Darlehenszinsen', amountCents: 100, key: 'area' })
  const assigned = await send<ItemFinancing>('PUT', `/api/costItems/${cost.id}/financing${q}`, { ...bodyOf(financingBody({ ...financingToForm(null), decision: 'interest', loanId: whole.id }, cost, [extra])), ifUnchanged: {} })
  expect(assigned).toEqual({ costItemId: cost.id, decision: 'interest', loanId: whole.id })
  expect(bodyOf(financingBody(financingToForm(assigned), cost, [extra]))).toEqual({ decision: 'interest', loanId: whole.id })
  // Ablösung mit dem neuen Darlehen, danach die Jahreswerte geleert
  const next = await send<Loan>('POST', `/api/loans${q}`, bodyOf(loanBody({ ...newLoanForm(house.id), label: 'Neu' }, null)))
  const paid = await send<Loan>('POST', `/api/loans/${whole.id}/repayments${q}`, bodyOf(repaymentBody({ kind: 'payoff', date: '2025-06-30', amount: '85.000', newLoanId: next.id }, TODAY)))
  expect(paid.repayments.find((r) => r.kind === 'payoff')?.newLoanId).toBe(next.id)
  const cleared = bodyOf(yearBody({ ...newYearForm(paid, TODAY), year: '2024' }, TODAY, { hasFile: false, isNew: false, loan: paid }))
  expect((await send<Loan>('PUT', `/api/loans/${whole.id}/years/2024${q}`, { ...cleared.values, ifUnchanged: savedYear(paid, 2024) })).years).toEqual([])
})
