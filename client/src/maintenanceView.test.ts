// Reiter der Seite „Ausstattung & Wartung“ (#801, Entwurf 2026-12-05 Abschnitt 9): drei Reiter, alte Kennungen leiten
// weiter, „Anstehend“ zeigt oben nur, was jetzt zu tun ist, und „Erledigt & Schäden“ ist eine Liste nach Datum.
import { expect, test } from 'vitest'
import { MAINTENANCE_TABS, MAINTENANCE_TAB_LABELS, historyRows, maintenanceTabFor, splitDutyGroups } from './maintenanceView'
import { dutyGroups } from './dutyView'
import type { DutyListItem } from '../../shared/maintenance/duties.ts'
import type { Damage, WorkEntry } from '../../shared/types.ts'
import { damageRows } from './damageForm'
import { workRows } from './workForm'

const TODAY = '2026-12-05'
const duty = (patch: Partial<DutyListItem> & Pick<DutyListItem, 'id'>): DutyListItem => ({
  equipmentId: 'e1', dutyKey: 'smokeAlarm.inspection', title: 'Rauchwarnmelder prüfen', rank: 'due', lawParam: 'x', applies: 'yes',
  intervalMonths: 12, calendarYears: false, lastDoneOn: '2026-03-01', nextDue: '2027-03-01', latestDue: null, responsible: 'landlord',
  costCategory: null, note: null, lastDoneMissing: false, equipmentLabel: 'Rauchwarnmelder', kindLabel: 'Rauchwarnmelder', unitId: 'u1',
  unitName: 'EG', meterId: null, norm: 'BauO', setting: null, ...patch,
})

test('drei Reiter in fester Reihenfolge mit ihren Namen', () => {
  expect(MAINTENANCE_TABS).toEqual(['anstehend', 'geraete', 'erledigt'])
  expect(MAINTENANCE_TABS.map((t) => MAINTENANCE_TAB_LABELS[t])).toEqual(['Anstehend', 'Geräte', 'Erledigt & Schäden'])
})

test('alte Reiter leiten weiter, „Kosten je Wohnung“ in deren Reiter der Kosten', () => {
  expect(maintenanceTabFor('pruefungen')).toEqual({ tab: 'anstehend' })
  expect(maintenanceTabFor('ausstattung')).toEqual({ tab: 'geraete' })
  expect(maintenanceTabFor('arbeiten')).toEqual({ tab: 'erledigt' })
  expect(maintenanceTabFor('schaeden')).toEqual({ tab: 'erledigt' })
  expect(maintenanceTabFor('kosten')).toEqual({ page: 'kosten', section: 'costsByUnit' })
  expect(maintenanceTabFor('geraete')).toEqual({ tab: 'geraete' })
  expect(maintenanceTabFor('quatsch')).toBeNull()
})

test('Anstehend: oben nur die nächsten 90 Tage und offene Angaben, der Rest eingeklappt mit Zahl', () => {
  const groups = dutyGroups([
    duty({ id: 'soon', nextDue: '2027-01-10' }),
    duty({ id: 'over', nextDue: '2026-11-12', dutyKey: 'gas.flue', title: 'Abgasmessung' }),
    duty({ id: 'later', nextDue: '2027-09-01', dutyKey: 'heating.maintenance', title: 'Heizungswartung', rank: 'recommended' }),
    duty({ id: 'q', applies: 'unknown', dutyKey: 'water.legionella', title: 'Legionellen' }),
    duty({ id: 'missing', lastDoneOn: null, lastDoneMissing: true, nextDue: '2018-01-01', dutyKey: 'extinguisher', title: 'Feuerlöscher' }),
    duty({ id: 'gem', responsible: 'community', dutyKey: 'elevator', title: 'Aufzug' }),
    duty({ id: 'mieter', responsible: 'tenant', dutyKey: 'gas.boiler', title: 'Gastherme' }),
    duty({ id: 'info', rank: 'info', dutyKey: 'info.x', title: 'Hinweis' }),
  ], TODAY)
  const { top, folded } = splitDutyGroups(groups)
  expect(top.map((g) => g.key)).toEqual(['overdue', 'soon', 'missingDate', 'unknown'])
  expect(folded.map((f) => f.label)).toEqual(['Später (1)', 'Sache der Gemeinschaft (1)', 'Sache der Mieter (1)', 'Zur Information (1)'])
  // Nie rot wegen eines unbekannten Datums: die Pflicht ohne letzte Prüfung trägt keine Stufe.
  expect(top.find((g) => g.key === 'missingDate')?.rows.every((r) => r.level === 'neutral')).toBe(true)
  expect(top.find((g) => g.key === 'overdue')?.rows[0]?.level).toBe('overdue')
})

const work = (patch: Partial<WorkEntry> & Pick<WorkEntry, 'id' | 'doneOn'>): WorkEntry => ({
  propertyId: 'p1', unitId: null, equipmentId: null, dutyKey: null, kind: 'repair', contractor: null, byCommunity: false,
  description: 'Reparatur', note: null, damageId: null, costItemIds: [], dutyEquipmentIds: [], ...patch,
})
const damage = (patch: Partial<Damage> & Pick<Damage, 'id' | 'noticedOn'>): Damage => ({
  propertyId: 'p1', unitId: null, equipmentId: null, tenancyId: null, reportedBy: null, title: 'Wasserschaden', description: null,
  cause: 'unknown', insurance: null, status: 'open', doneOn: null, kind: null, ...patch,
})

test('Erledigt & Schäden: eine Liste nach Datum, Filter „nur Schäden“ und „nur offen“', () => {
  const works = workRows([work({ id: 'w1', doneOn: '2026-03-04' }), work({ id: 'w2', doneOn: '2026-10-01' })], [], [], [])
  const damages = damageRows([damage({ id: 'd1', noticedOn: '2026-05-01' }), damage({ id: 'd2', noticedOn: '2026-11-01', status: 'done', doneOn: '2026-11-20' })], [], [], [], [])
  const ids = (f: { onlyDamages: boolean; onlyOpen: boolean }) => historyRows(works, damages, f).map((r) => (r.kind === 'work' ? r.row.work.id : r.row.damage.id))
  expect(ids({ onlyDamages: false, onlyOpen: false })).toEqual(['d2', 'w2', 'd1', 'w1'])
  expect(ids({ onlyDamages: true, onlyOpen: false })).toEqual(['d2', 'd1'])
  expect(ids({ onlyDamages: false, onlyOpen: true })).toEqual(['d1'])
})
