// Die Listen der Seite „Ausstattung & Wartung“ mit Filter, Gruppen, Druck und Datei (#1139, #1140, #1125): dieselben Zeilen
// wie am Bildschirm, und auf Blatt und in der Datei fehlt kein Vermerk.
import { describe, expect, test } from 'vitest'
import type { CustomReminder, Damage, Equipment, Unit, WorkEntry } from '../../shared/types.ts'
import type { DutyListItem } from '../../shared/maintenance/duties.ts'
import { damageRows } from './damageForm'
import { dutyGroups, reminderRows } from './dutyView'
import { equipmentAreas } from './equipmentForm'
import { listCsv, listPlan } from './listExport'
import { dutyTableRows, dutyTableSpec, equipmentTableRows, equipmentTableSpec, historyTableSpec, mergeDuties, reminderTableSpec, requestTableRows, requestTableSpec, shownDutyGroups } from './maintenanceTable'
import { historyRows } from './maintenanceView'
import { applyTable, EMPTY_TABLE_STATE, groupTable, sumsText, type TableSpec, type TableState } from './tableView'
import { workRows } from './workForm'

const TODAY = '2026-04-20'
const plain = (s: string) => s.replace(/\u00a0/g, ' ')
const view = <R>(rows: readonly R[], spec: TableSpec<R>, s: Partial<TableState> = {}) => {
  const state = { ...EMPTY_TABLE_STATE, ...s }
  return { spec, state, result: applyTable(rows, spec, state) }
}
const sheet = <R>(v: ReturnType<typeof view<R>>) => {
  const plan = listPlan(v)
  return { heads: plan.columns.map((c) => c.label), rows: plan.sections.flatMap((s) => s.groups.flatMap((g) => g.rows.map((r) => r.cells.map(plain)))), total: plan.total === null ? null : plain(plan.total) }
}
const csv = <R>(v: ReturnType<typeof view<R>>) => listCsv(v).replace('\ufeff', '').trimEnd().split('\r\n')

const damage = (patch: Partial<Damage>): Damage => ({
  id: 'd1', propertyId: 'p1', unitId: 'u1', equipmentId: null, tenancyId: 't1', noticedOn: '2026-03-01', reportedBy: 'Frau Becker', title: 'Schlüssel verloren',
  description: 'Haustür', cause: 'unknown', insurance: null, status: 'open', doneOn: null, kind: 'request', contractor: null, ...patch,
})
const work: WorkEntry = {
  id: 'w1', propertyId: 'p1', unitId: 'u1', equipmentId: null, dutyKey: null, kind: 'repair', doneOn: '2026-03-10', contractor: null, byCommunity: false,
  description: 'Zylinder getauscht', note: 'zwei Schlüssel', damageId: 'd1', costItemIds: ['c1'], dutyEquipmentIds: [],
}
const units = [{ id: 'u1', name: 'EG' }, { id: 'u2', name: 'OG' }]
const costs = [{ id: 'c1', amountCents: 18000, vendor: null }]
const tenancies = [{ id: 't1', tenantName: 'Becker' }]

describe('Erledigt & Schäden', () => {
  const damages = [damage({}), damage({ id: 'd2', kind: null, title: 'Tür', cause: 'tenant', reportedBy: null, status: 'done', doneOn: '2026-04-02', noticedOn: '2026-04-01' })]
  const rows = historyRows(workRows([work], units, [], costs), damageRows(damages, units, [], [work], costs))
  const reminders = [{ id: 'r1', damageId: 'd1', title: 'Schlosser', dueOn: '2026-03-12', doneOn: null }, { id: 'r2', damageId: 'd1', title: 'Vorbei', dueOn: '2026-03-05', doneOn: '2026-03-05' }]
  const spec = historyTableSpec({ works: [work], costs, tenancies, reminders })
  test('Blatt: Zeilen wie am Bildschirm, mit Notiz, „gemeldet von“, Ursache und Mieter', () => {
    const s = sheet(view(rows, spec))
    expect(s.heads).toEqual(['Am', 'Art', 'Was', 'Wo', 'Mieter', 'Stand', 'Kosten'])
    expect(s.rows).toEqual([
      ['01.04.2026', 'Schaden', 'Tür\nUrsache: durch den Mieter', 'Wohnung EG', 'Becker', 'erledigt am 02.04.2026', ''],
      ['10.03.2026', 'Reparatur', 'Zylinder getauscht\nzwei Schlüssel', 'Wohnung EG', '', 'erledigt', '180,00 €'],
      ['01.03.2026', 'Meldung', 'Schlüssel verloren\ngemeldet von Frau Becker\nTermin: Schlosser am 12.03.2026\nKosten stehen auch bei der Arbeit', 'Wohnung EG', 'Becker', 'offen', '180,00 €'],
    ])
  })
  test('Summe: die Kosten einer Arbeit zählen beim Schaden nicht noch einmal, und das steht dabei', () => {
    expect(plain(sumsText(spec, rows) ?? '')).toBe('Kosten 180,00 € (Kosten einer Arbeit zum Schaden nur einmal gezählt)')
    expect(plain(sumsText(spec, rows.filter((r) => r.kind === 'work')) ?? '')).toBe('Kosten 180,00 €')
    // Ohne verknüpfte Rechnung ist nichts bekannt, nicht 0,00 €
    expect(sumsText(spec, rows.filter((r) => r.kind === 'damage' && r.row.damage.id === 'd2'))).toBeNull()
  })
  test('nur Schäden und Meldungen, nur offene: als Filter', () => {
    const ids = (filters: string[]) => [...view(rows, spec, { filters }).result.shown]
    expect(ids(['damage', 'request'])).toEqual(['d:d2', 'd:d1'])
    expect(ids(['damage', 'request', 'open'])).toEqual(['d:d1'])
    expect(ids(['work'])).toEqual(['w:w1'])
  })
  test('CSV: Angaben in eigenen Spalten, Betrag als Zahl', () => {
    const lines = csv(view(rows, spec, { filters: ['damage', 'request', 'open'] }))
    expect(lines[0]).toBe('Am;Art;Was;Wo;Mieter;Stand;Kosten (EUR);gemeldet von;Dienstleister;Ursache;Notiz;Hinweis;Termine')
    expect(lines.slice(1)).toEqual(['01.03.2026;Meldung;Schlüssel verloren;Wohnung EG;Becker;offen;180,00;Frau Becker;;;;Kosten stehen auch bei der Arbeit;Schlosser am 12.03.2026'])
  })
  test('#901, #1224 „beauftragt“ und Termin stehen zusammen an der Zeile, in der Suche und in der Datei', () => {
    const both = historyRows([], damageRows([damage({ contractor: 'Schlosserei Nord' })], units, [], [], []))
    expect(sheet(view(both, spec)).rows[0]?.[2]).toBe('Schlüssel verloren\ngemeldet von Frau Becker\nbeauftragt: Schlosserei Nord\nTermin: Schlosser am 12.03.2026')
    expect(spec.text(both[0]!)).toMatch(/Schlosserei Nord.*Schlosser am 12\.03\.2026/)
    expect(csv(view(both, spec))[1]).toBe('01.03.2026;Meldung;Schlüssel verloren;Wohnung EG;Becker;offen;;Frau Becker;Schlosserei Nord;;;;Schlosser am 12.03.2026')
  })
  test('gruppiert nach Art', () => {
    const v = view(rows, spec, { group: 'kind' })
    expect((groupTable(spec, v.state, v.result) ?? []).map((g) => g.label)).toEqual(['Meldung', 'Reparatur', 'Schaden'])
  })
})

test('Offene Meldungen: mit Mieter und Beschreibung, die älteste zuerst', () => {
  const rows = requestTableRows([damage({}), damage({ id: 'd0', noticedOn: '2026-01-05', title: 'Klingel', description: null, reportedBy: null, tenancyId: null, status: 'commissioned' }), damage({ id: 'd9', status: 'done' })], units, [], tenancies)
  const s = sheet(view(rows, requestTableSpec))
  expect(s.heads).toEqual(['Gemeldet am', 'Was', 'Wo', 'Mieter', 'Stand'])
  expect(s.rows).toEqual([['05.01.2026', 'Klingel', 'Wohnung EG', '', 'beauftragt'], ['01.03.2026', 'Schlüssel verloren\nHaustür', 'Wohnung EG', 'Becker', 'offen']])
  expect(csv(view(rows, requestTableSpec))[2]).toBe('01.03.2026;Schlüssel verloren;Haustür;Wohnung EG;Becker;offen;Frau Becker')
})

describe('Ausstattung', () => {
  const eq = (patch: Partial<Equipment> & { id: string }): Equipment => ({ propertyId: 'p1', unitId: null, kind: 'heating', label: 'Gastherme', quantity: 1, ...patch })
  const all = [
    eq({ id: 'a', installedOn: '2018', manufacturer: 'Muster', model: 'M1', condition: 'good', removedOn: '2026-01-15' }),
    eq({ id: 'b', installedOn: '2026-01', replacesId: 'a' }),
    eq({ id: 'c', unitId: 'u1', kind: 'smokeAlarm', label: 'Rauchwarnmelder', quantity: 3, ownership: 'tenant' }),
  ]
  const own = [{ id: 'u1', propertyId: 'p1', name: 'EG', areaM2: 60, participates: true }] as Unit[]
  test('Blatt nennt Ort, Hersteller, Verlauf und „ausgebaut“', () => {
    const s = sheet(view(equipmentTableRows(equipmentAreas(all, own, TODAY, true)), equipmentTableSpec))
    expect(s.heads).toEqual(['Wo', 'Art', 'Bezeichnung', 'Anzahl', 'Seit', 'Eigentum', 'Zustand'])
    expect(s.rows[0]?.[2]).toBe('Gastherme\nMuster M1\nausgebaut 15.01.2026')
    expect(s.rows[1]?.[2]).toContain('erneuert')
    expect(s.rows[2]?.[0]).toBe('EG (60 m²)')
    expect(s.rows[2]?.[4]).toBe('unbekannt')
  })
  test('eine Art über alle Wohnungen: gruppieren und filtern', () => {
    const rows = equipmentTableRows(equipmentAreas(all, own, TODAY, false))
    const v = view(rows, equipmentTableSpec, { group: 'kind' })
    expect((groupTable(equipmentTableSpec, v.state, v.result) ?? []).map((g) => g.count)).toEqual([1, 1])
    expect([...view(rows, equipmentTableSpec, { filters: ['kind-smokeAlarm'] }).result.shown]).toEqual(['c'])
  })
})

describe('Prüfungen', () => {
  const duty = (patch: Partial<DutyListItem> & { id: string }): DutyListItem => ({
    dutyKey: 'smokeAlarm.check', title: 'Rauchwarnmelder prüfen', rank: 'due', norm: 'LBO', applies: 'yes', responsible: 'landlord', intervalMonths: 12, calendarYears: false,
    nextDue: '2026-05-01', latestDue: null, lastDoneOn: '2025-05-01', lastDoneMissing: false, equipmentId: 'e1', equipmentLabel: 'Rauchwarnmelder', kindLabel: 'Rauchwarnmelder', unitName: 'EG', meterId: null, note: null,
    ...patch,
  }) as unknown as DutyListItem
  const items = [
    duty({ id: '1' }), duty({ id: '2', equipmentId: 'e2', unitName: 'OG' }),
    duty({ id: '3', title: 'Heizung warten', rank: 'recommended', dutyKey: 'x' as never, nextDue: '2026-01-01', equipmentLabel: 'Heizung', unitName: null, responsible: 'community' as never }),
  ]
  const groups = dutyGroups(items, TODAY)
  const rows = dutyTableRows(groups)
  test('jede Prüfung einzeln, mit Dringlichkeit, Stand und Hinweis', () => {
    const lines = csv(view(rows, dutyTableSpec))
    expect(lines[0]).toBe('Dringlichkeit;Prüfung;Wo;Termin;fällig am;Grundlage;Stand;Hinweis')
    expect(lines).toHaveLength(4)
    expect(lines[1]).toContain('Jetzt oder in den nächsten 90 Tagen;Rauchwarnmelder prüfen;"Rauchwarnmelder, EG"'.replace(/"/g, ''))
    expect(lines[1]).toContain(';01.05.2026;')
    expect(lines[1]).toContain(';offen;')
    expect(lines[3]).toContain('Zuständig:')
  })
  test('die Karten zeigen nur, was passt; gleiche Prüfungen bleiben eine Zeile', () => {
    const all = view(rows, dutyTableSpec)
    expect(shownDutyGroups(groups, all.result.rows, (k) => all.result.shown.has(k), null).map((g) => [g.key, g.rows.length, g.bundles.length])).toEqual([['soon', 2, 1], ['community', 1, 1]])
    const og = view(rows, dutyTableSpec, { query: 'OG' })
    expect(shownDutyGroups(groups, og.result.rows, (k) => og.result.shown.has(k), null).map((g) => [g.key, g.rows.map((r) => r.id)])).toEqual([['soon', ['2']]])
  })
  test('Blatt: gleiche Prüfungen in einer Zeile, ohne Bedienhinweise, gleiche Erläuterungen einmal darunter', () => {
    const missing = [1, 2, 3].map((n) => duty({ id: `m${n}`, unitName: `Whg ${n}`, dutyKey: `k${Math.min(n, 2)}` as never, title: `Pflicht ${Math.min(n, 2)}`, nextDue: '2020-01-01', lastDoneOn: null, lastDoneMissing: true }))
    const shared = [1, 2].map((n) => duty({ id: `g${n}`, unitName: null, equipmentLabel: `Anlage ${n}`, dutyKey: `g${n}` as never, responsible: 'community' as never }))
    const list = dutyGroups([duty({ id: '1' }), duty({ id: '2', unitName: 'OG' }), ...missing, ...shared], TODAY)
    const v = view(dutyTableRows(list), dutyTableSpec)
    const plan = listPlan(v, list.map((g) => ({ title: g.title, rows: v.result.rows.filter((r) => r.group === g.key) })), mergeDuties)
    expect(plan.count).toBe(7)
    expect(plan.sections.map((s) => [s.title, s.groups.flatMap((g) => g.rows).length])).toEqual([['Jetzt oder in den nächsten 90 Tagen', 1], ['Datum der letzten Prüfung fehlt', 2], ['Durch die Gemeinschaft', 2]])
    expect(plan.sections[0]?.groups[0]?.rows[0]?.cells.slice(0, 2)).toEqual(['Rauchwarnmelder prüfen', 'Rauchwarnmelder: 2 Wohnungen'])
    expect(JSON.stringify(plan)).not.toContain('Tragen Sie')
    expect(plan.sections[2]?.notes).toHaveLength(1)
    expect(plan.sections[2]?.notes[0]).toMatch(/^Für alle Zeilen: Zuständig: .*Verwaltung an\.$/)
    expect(plan.columns.map((c) => c.label)).not.toContain('Hinweis')
  })
  test('Blatt: Prüfungen mit verschiedenen Hinweisen stehen getrennt, jeder Hinweis bleibt', () => {
    const [a, b, c] = dutyTableRows(dutyGroups([duty({ id: '1' }), duty({ id: '2', unitName: 'OG' }), duty({ id: '3', unitName: 'DG' })], TODAY)).map((r) => ({ ...r, sheetNotes: r.id === '2' ? ['Grund B'] : [] }))
    if (!a || !b || !c) throw new Error('Zeilen fehlen')
    const merged = mergeDuties([a, b, c])
    expect(merged.map((r) => r.sheetNotes)).toEqual([[], ['Grund B']])
    expect(merged[0]?.where).toBe('Rauchwarnmelder: 2 Wohnungen')
    expect(merged[1]?.where).toContain('OG')
  })
  test('nach Wohnung gruppiert: eine Karte je Wohnung, jede Prüfung einzeln', () => {
    const v = view(rows, dutyTableSpec, { group: 'where' })
    const cards = shownDutyGroups(groups, v.result.rows, (k) => v.result.shown.has(k), groupTable(dutyTableSpec, v.state, v.result))
    expect(cards.map((g) => [g.title, g.bundles.length])).toEqual([['EG', 1], ['OG', 1], ['Ganzes Haus', 1]])
  })
})

test('Eigene Termine: Stand, Notiz und Datum stehen auch in der Datei', () => {
  const r = (patch: Partial<CustomReminder> & { id: string }) => ({ propertyId: 'p1', unitId: null, equipmentId: null, title: 'Dachrinne', dueOn: '2026-04-01', repeatMonths: 12, note: 'Leiter mitnehmen', doneOn: null, ...patch }) as CustomReminder
  const rows = reminderRows([r({ id: '1', damageId: 'm1' }), r({ id: '2', doneOn: '2026-04-02', note: null, repeatMonths: null })], TODAY, { units: new Map(), equipment: new Map(), damages: [{ id: 'm1', kind: 'request', title: 'Abfluss' } as Damage] })
  const lines = csv(view(rows, reminderTableSpec))
  expect(lines[0]).toBe('Termin;Wann;Termin am;Wiederholung und Ort;Stand;Notiz;Meldung oder Schaden')
  expect(lines[1]).toBe('Dachrinne;seit 01.04.2026 fällig;01.04.2026;jährlich;abgelaufen;Leiter mitnehmen;Meldung: Abfluss')
  expect(lines[2]).toContain('erledigt am 02.04.2026')
})
