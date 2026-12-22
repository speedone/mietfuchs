// Liste der Meldungen, Schäden und Arbeiten zum Drucken (#1125), ohne React (maintenanceList.test.ts): dieselben Zeilen wie
// am Bildschirm, ohne die Knöpfe, und der gesetzte Filter als Satz im Kopf des Blatts. Eine zweite Zeile einer Zelle
// (gemeldet von, Ursache, Notiz) trennt ein Zeilenumbruch. Gezeichnet in components/ListPrint.tsx.
import { fmtDate, fmtEuro } from './api'
import { damagePlaceText, openRequests } from './damageForm'
import type { HistoryFilter, HistoryRow } from './maintenanceView'
import type { PrintList } from './printList'
import { DAMAGE_STATUS_LABELS, isRequest } from '../../shared/damages.ts'
import type { Damage, Equipment, Tenancy, Unit } from '../../shared/types.ts'

const facts = (propertyName: string, choice: string): PrintList['facts'] => [...(propertyName ? [{ label: 'Objekt', value: propertyName }] : []), { label: 'Auswahl', value: choice }]
const columns = (...labels: string[]): PrintList['columns'] => labels.map((label) => ({ label }))
const lines = (...parts: (string | null | false | undefined)[]): string => parts.filter(Boolean).join('\n')

const tenantName = (d: Damage, tenancies: readonly Pick<Tenancy, 'id' | 'tenantName'>[]): string => tenancies.find((t) => t.id === d.tenancyId)?.tenantName ?? '-'

export function historyList(rows: readonly HistoryRow[], filter: HistoryFilter, tenancies: readonly Pick<Tenancy, 'id' | 'tenantName'>[], propertyName: string): PrintList {
  const set = [...(filter.onlyDamages ? ['nur Schäden und Meldungen'] : []), ...(filter.onlyOpen ? ['nur offene'] : [])]
  return {
    title: filter.onlyDamages || filter.onlyOpen ? 'Meldungen und Schäden' : 'Arbeiten, Meldungen und Schäden',
    facts: facts(propertyName, set.length > 0 ? set.join(', ') : 'alle Einträge'),
    columns: [...columns('Am', 'Art', 'Was', 'Wo', 'Mieter', 'Stand'), { label: 'Kosten', num: true }],
    rows: rows.map((h) => {
      const cost = h.row.costCount === 0 ? '-' : fmtEuro(h.row.costCents)
      if (h.kind === 'work') return [h.row.date, h.row.kind, lines(h.row.what || '-', h.row.work.note), h.row.where, '-', 'erledigt', cost]
      const d = h.row.damage
      return [
        h.row.date, h.row.kindLabel, lines(d.title, d.reportedBy && `gemeldet von ${d.reportedBy}`, !isRequest(d) && `Ursache: ${h.row.cause}`),
        h.row.where, tenantName(d, tenancies), h.row.status, cost,
      ]
    }),
  }
}

export function openRequestsList(
  damages: readonly Damage[], units: readonly Pick<Unit, 'id' | 'name'>[], equipment: readonly Pick<Equipment, 'id' | 'label'>[], tenancies: readonly Pick<Tenancy, 'id' | 'tenantName'>[], propertyName: string,
): PrintList {
  return {
    title: 'Offene Meldungen',
    facts: facts(propertyName, 'nur offene, die älteste zuerst'),
    columns: columns('Gemeldet am', 'Was', 'Wo', 'Mieter', 'Stand'),
    rows: openRequests(damages).map((d) => [
      fmtDate(d.noticedOn), lines(d.title, d.description), damagePlaceText(d, units, equipment), tenantName(d, tenancies), DAMAGE_STATUS_LABELS[d.status],
    ]),
  }
}
