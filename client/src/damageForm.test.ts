import { describe, expect, it } from 'vitest'
import type { Damage } from '../../shared/types.ts'
import {
  DAMAGE_CAUSE_OPTIONS, DAMAGE_INSURANCE_OPTIONS, damageStatusOptions, damageBody, damageDeleteQuestion, damageFormOf, damagePlaceText, damageRows,
  DEPOSIT_DAMAGE_TEXT, INSURANCE_REFUND_TEXT, damageRecordLines, damageTenancyOptions, depositJumpOf, insuranceHint, withDamagePlace, withDamageStatus, workDamageOptions, clipLabel,
} from './damageForm'
import { DEPOSIT_PURPOSE_LABELS } from './depositForm'
import { damageSubjectOptions } from './documentForm'
import { workPlaceOptions } from './workForm'

const damage = (patch: Partial<Damage> = {}): Damage => ({
  id: 's1', propertyId: 'p1', unitId: 'u1', equipmentId: null, tenancyId: null, noticedOn: '2026-11-02', reportedBy: 'Mieterin',
  title: 'Balkontür beschädigt', description: null, cause: 'unknown', insurance: null, status: 'open', doneOn: null, kind: null, contractor: null, ...patch,
})
const today = '2026-12-05'

describe('Schaden: Formular', () => {
  it('ein gespeicherter Schaden ergibt sein Formular und daraus denselben Rumpf', () => {
    const d = damage({ tenancyId: 't1', cause: 'tenant', insurance: 'claimed', status: 'done', doneOn: '2026-11-20', description: 'Glas', contractor: 'Glaserei Klar' })
    const checked = damageBody(damageFormOf(d, today), today)
    expect(checked).toEqual({ body: {
      kind: null, title: 'Balkontür beschädigt', noticedOn: '2026-11-02', reportedBy: 'Mieterin', unitId: 'u1', equipmentId: null, tenancyId: 't1',
      description: 'Glas', cause: 'tenant', insurance: 'claimed', status: 'done', doneOn: '2026-11-20', contractor: 'Glaserei Klar',
    } })
  })

  it('neu: heute, offen, Ursache unbekannt, Ort vorbelegt', () => {
    const form = damageFormOf(null, today, 'equipment:e1')
    expect(form).toMatchObject({ noticedOn: today, status: 'open', cause: 'unknown', insurance: '', place: 'equipment:e1' })
  })

  it('meldet fehlenden Titel, Tag in der Zukunft und „erledigt“ vor dem Schaden je mit Feld', () => {
    const form = { ...damageFormOf(null, today), noticedOn: '2026-12-06', status: 'done' as const, doneOn: '2026-12-01' }
    const checked = damageBody(form, today)
    expect('problems' in checked && checked.problems.map((p) => p.field)).toEqual(['title', 'noticedOn', 'doneOn'])
    const early = damageBody({ ...form, title: 'x', noticedOn: '2026-12-02' }, today)
    expect('problems' in early && early.problems.map((p) => p.field)).toEqual(['doneOn'])
  })

  it('ein anderer Stand nimmt „erledigt am“ mit, „erledigt“ schlägt heute vor', () => {
    const done = withDamageStatus(damageFormOf(null, today), 'done', today)
    expect(done.doneOn).toBe(today)
    expect(withDamageStatus(done, 'open', today).doneOn).toBe('')
  })

  it('ein anderer Ort lässt ein Mietverhältnis einer anderen Wohnung fallen', () => {
    const tenancies = [{ id: 't1', unitId: 'u1' }, { id: 't2', unitId: 'u2' }]
    const equipment = [{ id: 'e1', unitId: 'u1' }]
    const form = { ...damageFormOf(null, today, 'unit:u1'), tenancyId: 't1' }
    expect(withDamagePlace(form, 'equipment:e1', equipment, tenancies).tenancyId).toBe('t1')
    expect(withDamagePlace(form, 'unit:u2', equipment, tenancies).tenancyId).toBe('')
    // Am Haus darf jedes Mietverhältnis Verursacher sein (Durchsicht S3).
    expect(withDamagePlace(form, '', equipment, tenancies).tenancyId).toBe('t1')
  })

  // Praxisrunde A (gleiche Regel wie Praxisprüfung #802, eine Umsetzung): Hat die Wohnung am Tag „bemerkt am“ genau ein Mietverhältnis, steht es vorgewählt.
  it('wählt das einzige laufende Mietverhältnis der Wohnung vor', () => {
    const tenancies = [
      { id: 'alt', unitId: 'u1', start: '2015-01-01', end: '2020-12-31' },
      { id: 't1', unitId: 'u1', start: '2021-01-01', end: null },
      { id: 't2', unitId: 'u2', start: '2021-01-01', end: null },
      { id: 't3', unitId: 'u2', start: '2022-01-01', end: null },
    ]
    const equipment = [{ id: 'e1', unitId: 'u1' }]
    const fresh = damageFormOf(null, today)
    expect(withDamagePlace(fresh, 'unit:u1', equipment, tenancies).tenancyId).toBe('t1')
    expect(withDamagePlace(fresh, 'equipment:e1', equipment, tenancies).tenancyId).toBe('t1')
    expect(withDamagePlace(fresh, 'unit:u2', equipment, tenancies).tenancyId).toBe('')
    expect(withDamagePlace(fresh, '', equipment, tenancies).tenancyId).toBe('')
    // Eine eigene Wahl bleibt.
    expect(withDamagePlace({ ...fresh, place: 'unit:u1', tenancyId: 'alt' }, 'equipment:e1', equipment, tenancies).tenancyId).toBe('alt')
  })
})

describe('Schaden: Auswahlfelder', () => {
  it('jede Beschriftung höchstens 30 Zeichen', () => {
    for (const o of [...DAMAGE_CAUSE_OPTIONS, ...damageStatusOptions({ kind: 'request', status: 'open' }), ...DAMAGE_INSURANCE_OPTIONS]) expect(o.label.length).toBeLessThanOrEqual(30)
  })

  it('Mietverhältnisse der Wohnung, das gespeicherte immer', () => {
    const tenancies = [
      { id: 't1', unitId: 'u1', tenantName: 'Alt', start: '2020-01-01', end: '2024-12-31' },
      { id: 't2', unitId: 'u1', tenantName: 'Neu', start: '2025-01-01', end: null },
      { id: 't3', unitId: 'u2', tenantName: 'Andere', start: '2025-01-01', end: null },
    ]
    const units = [{ id: 'u1', name: 'EG' }, { id: 'u2', name: 'OG' }]
    expect(damageTenancyOptions(tenancies, units, 'u1', '').map((o) => o.value)).toEqual(['', 't2', 't1'])
    expect(damageTenancyOptions(tenancies, units, 'u1', 't3').map((o) => o.value)).toEqual(['', 't2', 't3', 't1'])
    expect(damageTenancyOptions(tenancies, units, 'u1', 'weg').at(-1)).toEqual({ value: 'weg', label: 'Nicht mehr vorhanden' })
  })

  it('lange Titel und Namen gekürzt, damit das Auswahlfeld nichts abschneidet (Durchsicht K4)', () => {
    const long = damage({ title: 'Wasserschaden in der Küche nach Rohrbruch im Obergeschoss' })
    for (const o of workDamageOptions([long], '')) expect(o.label.length).toBeLessThanOrEqual(30)
    expect(workDamageOptions([long], '')[1]?.label).toBe('Wasserschaden in…, 02.11.2026')
    for (const o of damageSubjectOptions([long])) expect(o.label.length).toBeLessThanOrEqual(30)
    expect(damageSubjectOptions([damage()])[0]?.label).toBe('Schaden: Balkontür beschädigt')
    const tenancies = [
      { id: 't1', unitId: 'u1', tenantName: 'Maximiliane Musterfrau-Beispielhausen', start: '2020-01-01', end: '2024-12-31' },
      { id: 't2', unitId: 'u1', tenantName: 'Erika Muster', start: '2025-01-01', end: null },
    ]
    const units = [{ id: 'u1', name: 'Dachgeschoss links' }]
    const labels = damageTenancyOptions(tenancies, units, 'u1', '').map((o) => o.label)
    for (const l of labels) expect(l.length).toBeLessThanOrEqual(32)
    // Praxisprüfung #802: nicht mitten im Wort; an einer Wohnung steht sie schon unter „Wo“, deshalb nur der Name.
    expect(labels).toEqual(['Keines', 'Erika Muster', 'Maximiliane…, bis 2024'])
    const house = damageTenancyOptions(tenancies, units, null, '').map((o) => o.label)
    for (const l of house) expect(l.length).toBeLessThanOrEqual(32)
    expect(house).toEqual(['Keines', 'Erika Muster (Dachgeschoss…)', 'Maximiliane… (Dachg…), bis 2024'])
    expect(damageTenancyOptions([{ id: 't9', unitId: 'u9', tenantName: 'Frau Schulz', start: '2020-01-01', end: null }], [{ id: 'u9', name: '1. OG links' }], null, '')[1]?.label)
      .toBe('Frau Schulz (1. OG links)')
  })

  it('kürzt Titel an einer Wortgrenze, ein langes Wort notfalls mittendrin', () => {
    expect(clipLabel('Wasserfleck an der Decke Bad', 18)).toBe('Wasserfleck an…')
    expect(clipLabel('Donaudampfschifffahrtsgesellschaft', 12)).toBe('Donaudampfs…')
    expect(clipLabel('Kurz', 12)).toBe('Kurz')
  })

  it('der einzige Mieter der Wohnung ist vorgewählt (Praxisprüfung #802)', () => {
    const tenancies = [
      { id: 't1', unitId: 'u1', tenantName: 'Alt', start: '2018-01-01', end: '2019-12-31' },
      { id: 't2', unitId: 'u1', tenantName: 'Frau Schulz', start: '2020-01-01', end: null },
      { id: 't3', unitId: 'u2', tenantName: 'A', start: '2020-01-01', end: null },
      { id: 't4', unitId: 'u2', tenantName: 'B', start: '2021-01-01', end: null },
    ]
    const equipment = [{ id: 'e1', unitId: 'u1' }]
    const blank = damageFormOf(null, today)
    expect(withDamagePlace(blank, 'unit:u1', equipment, tenancies).tenancyId).toBe('t2')
    expect(withDamagePlace(blank, 'equipment:e1', equipment, tenancies).tenancyId).toBe('t2')
    // Zwei laufende Mietverhältnisse: keine Vorwahl; am Haus auch nicht.
    expect(withDamagePlace(blank, 'unit:u2', equipment, tenancies).tenancyId).toBe('')
    expect(withDamagePlace(blank, '', equipment, tenancies).tenancyId).toBe('')
    // Maßgeblich ist der Tag „bemerkt am“: 2019 wohnte noch der Vormieter dort.
    expect(withDamagePlace({ ...blank, noticedOn: '2019-06-01' }, 'unit:u1', equipment, tenancies).tenancyId).toBe('t1')
    // Vorbelegter Ort beim Anlegen aus der Zeile einer Wohnung
    expect(damageFormOf(null, today, 'unit:u1', equipment, tenancies).tenancyId).toBe('t2')
  })

  it('„Zum Schaden“ der Arbeit: offene, der gespeicherte auch erledigt', () => {
    const list = [damage(), damage({ id: 's2', status: 'done', title: 'Alt' })]
    expect(workDamageOptions(list, '').map((o) => o.value)).toEqual(['', 's1'])
    expect(workDamageOptions(list, 's2').map((o) => o.value)).toEqual(['', 's1', 's2'])
  })
})

describe('Schaden: Arbeiten und Dokumente im Fenster (Durchsicht K5)', () => {
  it('Arbeiten nach Tag, dann Dokumente nach Datum, jeweils das jüngste zuerst', () => {
    const works = [
      { id: 'w1', kind: 'repair' as const, doneOn: '2026-11-20', contractor: 'Glaserei' },
      { id: 'w2', kind: 'inspection' as const, doneOn: '2026-12-01', contractor: null },
    ]
    const documents = [{ id: 'd1', title: 'Foto', date: '2026-11-03' }, { id: 'd2', title: 'Gutachten', date: '2026-11-10' }]
    expect(damageRecordLines(works, documents)).toEqual([
      { key: 'w:w2', text: 'Arbeit: Prüfung am 01.12.2026' },
      { key: 'w:w1', text: 'Arbeit: Reparatur am 20.11.2026, Glaserei' },
      { key: 'd:d2', text: 'Dokument: Gutachten, 10.11.2026' },
      { key: 'd:d1', text: 'Dokument: Foto, 03.11.2026' },
    ])
    expect(damageRecordLines([], [])).toEqual([])
  })
})

describe('Schaden: Kaution und Versicherung', () => {
  it('Sprung zur Kaution nur bei Ursache Mieter mit Mietverhältnis', () => {
    expect(depositJumpOf({ cause: 'tenant', tenancyId: 't1' })).toBe('t1')
    expect(depositJumpOf({ cause: 'tenant', tenancyId: '' })).toBeNull()
    expect(depositJumpOf({ cause: 'wear', tenancyId: 't1' })).toBeNull()
  })

  it('erstattet: der Weg über die Gutschrift', () => {
    expect(insuranceHint({ insurance: 'paid' })).toMatch(/Gutschrift/)
    expect(insuranceHint({ insurance: 'claimed' })).toBeNull()
  })
  it('Wege mit den Worten der Seiten: Zweck „Schaden“ der Kaution, Gutschrift in „Nicht umlagefähig“ (Durchsicht S4)', () => {
    expect(DEPOSIT_DAMAGE_TEXT).toContain(`als Verrechnung mit dem Zweck „${DEPOSIT_PURPOSE_LABELS.damage}“`)
    expect(DEPOSIT_DAMAGE_TEXT).not.toMatch(/verrechnet: Schaden/)
    expect(INSURANCE_REFUND_TEXT).toMatch(/Kostenart „Nicht umlagefähig“/)
    expect(INSURANCE_REFUND_TEXT).toMatch(/mit der Arbeit/)
    expect(INSURANCE_REFUND_TEXT).toMatch(/Betriebskostenabrechnung bleibt unberührt/)
    expect(INSURANCE_REFUND_TEXT).toMatch(/in der Steuer mindert sie/)
    expect(INSURANCE_REFUND_TEXT).not.toMatch(/Abrechnung und Steuer/)
  })
})

describe('Schaden: Liste', () => {
  it('offene zuerst, Kosten aus den Positionen seiner Arbeiten, jede Position einmal', () => {
    const list = [damage({ id: 's1', status: 'done', doneOn: '2026-11-10' }), damage({ id: 's2', noticedOn: '2026-10-01', unitId: null })]
    const works = [{ damageId: 's1', costItemIds: ['c1', 'c2'] }, { damageId: 's1', costItemIds: ['c2'] }, { damageId: null, costItemIds: ['c3'] }]
    const costs = [{ id: 'c1', amountCents: 10_000 }, { id: 'c2', amountCents: -2_500 }, { id: 'c3', amountCents: 999 }]
    const rows = damageRows(list, [{ id: 'u1', name: 'EG' }], [], works, costs)
    expect(rows.map((r) => r.damage.id)).toEqual(['s2', 's1'])
    expect(rows[0]).toMatchObject({ where: 'Ganzes Haus', status: 'offen', works: 0, costCount: 0 })
    expect(rows[1]).toMatchObject({ where: 'Wohnung EG', status: 'erledigt am 10.11.2026', works: 2, costCents: 7_500, costCount: 2 })
  })

  it('„Wohnung“ steht nur davor, wo der Name nicht schon so beginnt', () => {
    const names = [{ id: 'a', name: 'Wohnung 5' }, { id: 'b', name: 'EG links' }, { id: 'c', name: 'Einliegerwohnung' }]
    expect(names.map((u) => damagePlaceText({ unitId: u.id, equipmentId: null }, names, []))).toEqual(['Wohnung 5', 'Wohnung EG links', 'Einliegerwohnung'])
    expect(workPlaceOptions(names, [], 'house').map((o) => o.label)).toEqual(expect.arrayContaining(['Wohnung 5', 'Wohnung EG links']))
  })

  it('die Löschfrage nennt die Arbeiten', () => {
    expect(damageDeleteQuestion(0)).not.toMatch(/Arbeit/)
    expect(damageDeleteQuestion(2)).toMatch(/Die 2 Arbeiten dazu bleiben/)
  })
})
