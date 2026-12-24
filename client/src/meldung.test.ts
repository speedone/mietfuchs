// Meldungen (#893, Entwurf docs/superpowers/specs/2026-12-19-meldungen-design.md): Formular, Listen, Auswahlfelder und
// Vorbelegungen ohne React. Eine Meldung ist ein Schaden mit `kind: 'request'`.
import { describe, expect, it } from 'vitest'
import type { Damage, Equipment, WorkEntry } from '../../shared/types.ts'
import {
  damageBody, damageFormOf, damageKindOptions, damageRows, damageStaleFields, damageStatusOptions, openRequests, withDamageKind, workDamageOptions,
} from './damageForm'
import { damageSubjectOptions, documentKindFor } from './documentForm'
import { historyTableSpec } from './maintenanceTable'
import { historyRows } from './maintenanceView'
import { applyTable, EMPTY_TABLE_STATE } from './tableView'
import { renewableEquipment, workBody, workFormOf, workRows } from './workForm'
import { GUIDES } from '../../shared/guides.ts'

const TODAY = '2026-12-05'
const entry = (patch: Partial<Damage> = {}): Damage => ({
  id: 'm1', propertyId: 'p1', unitId: 'u1', equipmentId: null, tenancyId: null, noticedOn: '2026-11-02', reportedBy: null,
  title: 'Abfluss verstopft', description: null, cause: 'unknown', insurance: null, status: 'open', doneOn: null, kind: 'request', contractor: null, ...patch,
})

describe('Meldung: Formular', () => {
  it('neu als Meldung: Art im Rumpf, ohne Ursache und Versicherung, Sätze nennen die Meldung', () => {
    const form = damageFormOf(null, TODAY, '', [], [], 'request')
    expect(form.kind).toBe('request')
    const empty = damageBody(form, TODAY)
    expect('problems' in empty && empty.problems[0]?.text).toMatch(/^Meldung: .*was gemeldet wurde/)
    const result = damageBody({ ...form, title: 'Nachschlüssel', cause: 'tenant', insurance: 'claimed' }, TODAY)
    if (!('body' in result)) return expect.fail('kein Rumpf')
    expect(result.body).toMatchObject({ kind: 'request', cause: 'unknown', insurance: null })
  })
  it('ein Schaden bleibt ohne Art (null), wie bisher', () => {
    const result = damageBody({ ...damageFormOf(null, TODAY), title: 'Riss' }, TODAY)
    if (!('body' in result)) return expect.fail('kein Rumpf')
    expect(result.body.kind).toBeNull()
  })
  it('Wechsel zur Meldung nur ohne Ursache und Versicherung, mit Grund', () => {
    const damage = damageFormOf(entry({ kind: null, cause: 'tenant' }), TODAY)
    expect(damageKindOptions(damage)).toEqual([
      { value: '', label: 'Schaden', disabled: false },
      { value: 'request', label: 'Meldung', disabled: true, reason: 'Eine Meldung hat keine Ursache und keine Versicherung: Setzen Sie zuerst die Ursache auf „unbekannt“ und leeren Sie die Versicherung.' },
    ])
    expect(withDamageKind(damageFormOf(entry(), TODAY), '').kind).toBeNull()
  })
})

describe('Meldung: Listen', () => {
  it('in der Liste als „Meldung“, abgelehnt mit eigenem Stand und nicht offen', () => {
    const rows = damageRows([entry({ id: 'a', status: 'declined' }), entry({ id: 'b' }), entry({ id: 'c', kind: null })], [{ id: 'u1', name: 'EG' }], [], [], [])
    expect(rows.map((r) => [r.damage.id, r.kindLabel, r.status])).toEqual([
      ['b', 'Meldung', 'offen'], ['c', 'Schaden', 'offen'], ['a', 'Meldung', 'abgelehnt oder zurückgezogen'],
    ])
    const spec = historyTableSpec({ works: [], costs: [], tenancies: [] })
    expect([...applyTable(historyRows([], rows), spec, { ...EMPTY_TABLE_STATE, filters: ['open'] }).shown]).toEqual(['d:b', 'd:c'])
  })
  it('offene Meldungen: nur Meldungen, nicht erledigt oder abgelehnt, die älteste zuerst', () => {
    const list = openRequests([
      entry({ id: 'a', noticedOn: '2026-11-10' }), entry({ id: 'b', noticedOn: '2026-10-01', status: 'commissioned' }),
      entry({ id: 'c', status: 'done', doneOn: '2026-11-20' }), entry({ id: 'd', status: 'declined' }), entry({ id: 'e', kind: null }),
    ])
    expect(list.map((d) => d.id)).toEqual(['b', 'a'])
  })
  it('an der Arbeit: „Meldung:“ vor einer Meldung, abgelehnte nicht, der gespeicherte immer', () => {
    const options = workDamageOptions([entry({ id: 'a' }), entry({ id: 'b', kind: null, title: 'Riss' }), entry({ id: 'c', status: 'declined' })], '')
    expect(options.map((o) => o.label)).toEqual(['Keinem', 'Meldung: Abfluss…, 02.11.2026', 'Riss, 02.11.2026'])
    expect(workDamageOptions([entry({ id: 'c', status: 'declined' })], 'c').map((o) => o.value)).toEqual(['', 'c'])
  })
  it('Dokumente: „Meldung:“ als Bezug, keine vorbelegte Art „Foto“', () => {
    expect(damageSubjectOptions([entry()])[0]?.label).toBe('Meldung: Abfluss verstopft')
    expect(documentKindFor('d:m1', { damages: [entry()] })).toBe('')
    expect(documentKindFor('d:m1', { damages: [entry({ kind: null })] })).toBe('foto')
  })
})

describe('Meldung: Arbeit', () => {
  const work = (patch: Partial<WorkEntry> = {}): WorkEntry => ({
    id: 'w1', propertyId: 'p1', unitId: null, equipmentId: null, dutyKey: null, kind: 'repair', doneOn: '2026-11-10', contractor: null,
    byCommunity: false, description: null, note: null, damageId: null, costItemIds: [], dutyEquipmentIds: [], ...patch,
  })
  it('aus einer Meldung: „damit erledigt“ vorbelegt und im Rumpf; vor dem Tag der Meldung ein Problem', () => {
    const form = workFormOf(null, TODAY, { kind: 'repair', damageId: 'm1', damageDone: true })
    expect(form.damageDone).toBe(true)
    const ok = workBody(form, TODAY, [entry()])
    if (!('body' in ok)) return expect.fail('kein Rumpf')
    expect(ok.body.damageDone).toBe(true)
    const early = workBody({ ...form, doneOn: '2026-11-01' }, TODAY, [entry()])
    expect('problems' in early && early.problems[0]).toMatchObject({ field: 'doneOn', short: 'Vor der Meldung' })
    const damageEarly = workBody({ ...form, doneOn: '2026-11-01' }, TODAY, [entry({ kind: null })])
    expect('problems' in damageEarly && damageEarly.problems[0]).toMatchObject({ field: 'doneOn', short: 'Vor dem Schaden' })
    // Ohne Haken oder ohne Verknüpfung kein Feld im Rumpf.
    const plain = workBody({ ...form, damageDone: false }, TODAY, [entry()])
    expect('body' in plain && 'damageDone' in plain.body).toBe(false)
    const none = workBody({ ...form, damageId: '' }, TODAY, [entry()])
    expect('body' in none && 'damageDone' in none.body).toBe(false)
    expect(workFormOf(work({ damageId: 'm1' }), TODAY).damageDone).toBe(false)
  })
  it('„Gerät erneuern“ nur bei einer Erneuerung an einem Gerät, das noch eingebaut und nicht ersetzt ist', () => {
    const equipment: Equipment[] = [
      { id: 'e1', propertyId: 'p1', unitId: 'u1', kind: 'heating', label: 'Therme', quantity: 1 },
      { id: 'e2', propertyId: 'p1', unitId: 'u1', kind: 'heating', label: 'Alt', quantity: 1, removedOn: '2026-01-01' },
    ]
    const form = workFormOf(null, TODAY, { kind: 'renewal', place: 'equipment:e1' })
    expect(renewableEquipment(form, equipment, TODAY)?.id).toBe('e1')
    expect(renewableEquipment({ ...form, kind: 'repair' }, equipment, TODAY)).toBeNull()
    expect(renewableEquipment({ ...form, place: 'equipment:e2' }, equipment, TODAY)).toBeNull()
    expect(renewableEquipment(form, [...equipment, { id: 'e3', propertyId: 'p1', unitId: 'u1', kind: 'heating', label: 'Neu', quantity: 1, replacesId: 'e1' }], TODAY)).toBeNull()
  })
})

// Durchsicht Soll 2: Die Anleitung beschreibt die Liste „Erledigt & Schäden“ so, wie sie sortiert ist (neueste oben).
describe('Meldung: Anleitung gegen die Liste', () => {
  it('die Arbeit vom 05.11. steht über der Meldung vom 02.11., und die Anleitung sagt „darüber“', () => {
    const request = entry({ status: 'done', doneOn: '2026-11-05' })
    const w: WorkEntry = { id: 'w1', propertyId: 'p1', unitId: 'u1', equipmentId: null, dutyKey: null, kind: 'repair', doneOn: '2026-11-05', contractor: null,
      byCommunity: false, description: null, note: null, damageId: 'm1', costItemIds: [], dutyEquipmentIds: [] }
    const rows = historyRows(workRows([w], [{ id: 'u1', name: 'EG' }], [], []), damageRows([request], [{ id: 'u1', name: 'EG' }], [], [w], []))
    expect(rows.map((r) => r.kind)).toEqual(['work', 'damage'])
    const step = GUIDES.tenantRequests.steps.find((s) => s.view === 'erledigt')?.text ?? ''
    expect(step).toMatch(/die Arbeit darüber/)
  })
})

// Nachgang #893: Feldnamen bei geändertem Stand wie im Fenster; „abgelehnt oder zurückgezogen“ nur bei der Meldung.
describe('Meldung: Feldnamen und Stand', () => {
  it('geänderter Stand nennt die Felder so, wie das Fenster der Meldung sie zeigt', () => {
    expect(damageStaleFields('request')).toMatchObject({ title: 'Was wurde gemeldet', noticedOn: 'Gemeldet am' })
    expect(damageStaleFields(null)).toMatchObject({ title: 'Titel', noticedOn: 'Bemerkt am' })
  })
  it('„abgelehnt oder zurückgezogen“ wählbar nur bei der Meldung; ein alter Schaden zeigt ihn, bietet ihn aber nicht an', () => {
    const values = (o: { value: string; disabled?: boolean }[]) => o.filter((x) => !x.disabled).map((x) => x.value)
    expect(values(damageStatusOptions({ kind: 'request', status: 'open' }))).toEqual(['open', 'commissioned', 'done', 'declined'])
    expect(values(damageStatusOptions({ kind: null, status: 'open' }))).toEqual(['open', 'commissioned', 'done'])
    const old = damageStatusOptions({ kind: null, status: 'declined' })
    expect(old.find((o) => o.value === 'declined')).toMatchObject({ disabled: true, label: 'abgelehnt oder zurückgezogen' })
    // Zum Schaden nur mit einem anderen Stand.
    const kinds = damageKindOptions({ kind: 'request', cause: 'unknown', insurance: '', status: 'declined' })
    expect(kinds.find((o) => o.value === '')).toMatchObject({ disabled: true, reason: expect.stringMatching(/Stand/) })
  })
})
