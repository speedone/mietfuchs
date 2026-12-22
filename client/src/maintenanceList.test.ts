// Liste der Meldungen, Schäden und Arbeiten zum Drucken (#1125): dieselben Zeilen wie am Bildschirm, der Filter als Satz.
import { expect, test } from 'vitest'
import type { Damage, WorkEntry } from '../../shared/types.ts'
import { damageRows } from './damageForm'
import { historyList, openRequestsList } from './maintenanceList'
import { historyRows } from './maintenanceView'
import { workRows } from './workForm'

const plain = (rows: readonly (readonly string[])[]) => rows.map((r) => r.map((c) => c.replace(/\u00a0/g, ' ')))
const damage = (patch: Partial<Damage>): Damage => ({
  id: 'd1', propertyId: 'p1', unitId: 'u1', equipmentId: null, tenancyId: 't1', noticedOn: '2026-03-01', reportedBy: 'Frau Becker', title: 'Schlüssel verloren',
  description: 'Haustür', cause: 'unknown', insurance: null, status: 'open', doneOn: null, kind: 'request', ...patch,
})
const work: WorkEntry = {
  id: 'w1', propertyId: 'p1', unitId: 'u1', equipmentId: null, dutyKey: null, kind: 'repair', doneOn: '2026-03-10', contractor: null, byCommunity: false,
  description: 'Zylinder getauscht', note: 'zwei Schlüssel', damageId: 'd1', costItemIds: ['c1'], dutyEquipmentIds: [],
}
const units = [{ id: 'u1', name: 'EG' }]
const costs = [{ id: 'c1', amountCents: 18000, vendor: null }]

test('Erledigt & Schäden: Zeilen und Filter wie am Bildschirm', () => {
  const damages = [damage({}), damage({ id: 'd2', kind: null, title: 'Tür', cause: 'tenant', reportedBy: null, status: 'done', doneOn: '2026-04-02', noticedOn: '2026-04-01' })]
  const rows = (f: { onlyDamages: boolean; onlyOpen: boolean }) => historyList(historyRows(workRows([work], units, [], costs), damageRows(damages, units, [], [work], costs), f), f, [{ id: 't1', tenantName: 'Becker' }], 'Haus')
  const all = rows({ onlyDamages: false, onlyOpen: false })
  expect(all.columns.map((c) => c.label)).toEqual(['Am', 'Art', 'Was', 'Wo', 'Mieter', 'Stand', 'Kosten'])
  expect(all.facts).toEqual([{ label: 'Objekt', value: 'Haus' }, { label: 'Auswahl', value: 'alle Einträge' }])
  expect(plain(all.rows)).toEqual([
    ['01.04.2026', 'Schaden', 'Tür\nUrsache: durch den Mieter', 'Wohnung EG', 'Becker', 'erledigt am 02.04.2026', '-'],
    ['10.03.2026', 'Reparatur', 'Zylinder getauscht\nzwei Schlüssel', 'Wohnung EG', '-', 'erledigt', '180,00 €'],
    ['01.03.2026', 'Meldung', 'Schlüssel verloren\ngemeldet von Frau Becker', 'Wohnung EG', 'Becker', 'offen', '180,00 €'],
  ])
  expect(rows({ onlyDamages: true, onlyOpen: false }).facts[1]?.value).toBe('nur Schäden und Meldungen')
  const open = rows({ onlyDamages: true, onlyOpen: true })
  expect(open.facts[1]?.value).toBe('nur Schäden und Meldungen, nur offene')
  expect(open.rows).toHaveLength(1)
})

test('Offene Meldungen: mit Mieter und Beschreibung', () => {
  const list = openRequestsList([damage({})], units, [], [{ id: 't1', tenantName: 'Becker' }], '')
  expect(list.title).toBe('Offene Meldungen')
  expect(list.rows).toEqual([['01.03.2026', 'Schlüssel verloren\nHaustür', 'Wohnung EG', 'Becker', 'offen']])
})
