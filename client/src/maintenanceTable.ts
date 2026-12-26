// Die Listen der Seite „Ausstattung & Wartung“ (#1139, #1140, vorher maintenanceList.ts aus #1125): Suche, Filter, Gruppen,
// Druck und CSV für Erledigtes und Schäden, offene Meldungen, Geräte, Prüfungen und eigene Termine. Ohne React
// (maintenanceTable.test.ts). Was am Bildschirm als zweite Zeile in der Zelle steht (Notiz, „gemeldet von“, Ursache), steht
// auf dem Blatt genauso; in der Datei hat jede Angabe ihre Spalte.
import { readDay } from '../../shared/readDay.ts'
import { DAMAGE_STATUS_LABELS, damageNoun, isDamageClosed, isRequest } from '../../shared/damages.ts'
import { RESPONSIBLE_LABELS } from '../../shared/equipment.ts'
import { EQUIPMENT_KINDS, kindSpec } from '../../shared/maintenance/catalog.ts'
import type { CostItem, CustomReminder, Damage, Equipment, Tenancy, Unit, WorkEntry } from '../../shared/types.ts'
import { damagePlaceText, openReminderLines, openRequests } from './damageForm'
import { DUTY_GROUP_TITLES, DUTY_LEVEL_TEXT, dutyBundles, type DutyGroup, type DutyGroupKey, type DutyRow, type ReminderRow } from './dutyView'
import { certificateUnitsLabel, conditionLabel, ownershipLabel, partialDateLabel, type EquipmentArea, type EquipmentRow } from './equipmentForm'
import type { HistoryRow } from './maintenanceView'
import { workContractors } from './workForm'
import { centsSearchText, type TableGroup, type TableSpec } from './tableView'

const lines = (...parts: (string | null | false | undefined)[]): string => parts.filter(Boolean).join('\n')
type Names = readonly Pick<Tenancy, 'id' | 'tenantName'>[]
const tenantOf = (d: Pick<Damage, 'tenancyId'>, tenancies: Names): string | null => tenancies.find((t) => t.id === d.tenancyId)?.tenantName ?? null

// ---------- Erledigt & Schäden ----------

export const historyKeyOf = (kind: HistoryRow['kind'], id: string): string => `${kind === 'work' ? 'w' : 'd'}:${id}`
export const historyKey = (h: HistoryRow): string => historyKeyOf(h.kind, h.kind === 'work' ? h.row.work.id : h.row.damage.id)
// Die Kosten stehen an der Arbeit und noch einmal an dem Schaden, zu dem sie gehört.
export const COST_AT_WORK_NOTE = 'Kosten stehen auch bei der Arbeit'

export function historyTableSpec({ works, costs, tenancies, reminders = [] }: {
  works: readonly Pick<WorkEntry, 'damageId' | 'costItemIds'>[]
  costs: readonly (Pick<CostItem, 'id' | 'amountCents'> & { vendor?: string | null })[]
  tenancies: Names
  // Eigene Termine zu Meldungen und Schäden (#1224)
  reminders?: readonly Pick<CustomReminder, 'id' | 'title' | 'dueOn' | 'doneOn' | 'damageId'>[]
}): TableSpec<HistoryRow> {
  const amount = new Map(costs.map((c) => [c.id, c.amountCents]))
  const costIds = (h: HistoryRow): readonly string[] => (h.kind === 'work' ? h.row.work.costItemIds : works.filter((w) => w.damageId === h.row.damage.id).flatMap((w) => w.costItemIds))
  const kind = (h: HistoryRow): string => (h.kind === 'work' ? h.row.kind : h.row.kindLabel)
  const title = (h: HistoryRow): string => (h.kind === 'work' ? h.row.what : h.row.damage.title)
  const tenant = (h: HistoryRow): string | null => (h.kind === 'work' ? null : tenantOf(h.row.damage, tenancies))
  const reporter = (h: HistoryRow): string | null => (h.kind === 'work' ? null : h.row.damage.reportedBy)
  const contractor = (h: HistoryRow): string | null => (h.kind === 'work' ? workContractors(h.row.work, costs).join(', ') || null : h.row.damage.contractor)
  const cause = (h: HistoryRow): string | null => (h.kind === 'work' || isRequest(h.row.damage) ? null : h.row.cause)
  const note = (h: HistoryRow): string | null => (h.kind === 'work' ? h.row.work.note : null)
  const dates = (h: HistoryRow): string[] => (h.kind === 'work' ? [] : openReminderLines(h.row.damage.id, reminders).map((r) => r.text))
  const status = (h: HistoryRow): string => (h.kind === 'work' ? 'erledigt' : h.row.status)
  const cents = (h: HistoryRow): number | null => (h.row.costCount === 0 ? null : h.row.costCents)
  const hint = (h: HistoryRow): string | null => (h.kind === 'damage' && h.row.costCount > 0 ? COST_AT_WORK_NOTE : null)
  const isOpen = (h: HistoryRow): boolean => h.kind === 'damage' && !isDamageClosed(h.row.damage.status)
  return {
    key: historyKey,
    text: (h) => [kind(h), title(h), h.row.where, tenant(h), reporter(h), contractor(h), cause(h), note(h), ...dates(h), status(h), h.row.costCount > 0 && centsSearchText(h.row.costCents)].filter(Boolean).join(' '),
    columns: [
      { id: 'on', label: 'Am', value: (h) => h.on, format: 'date' },
      { id: 'kind', label: 'Art', value: kind, then: (h) => h.on },
      { id: 'what', label: 'Was', value: title, show: (h) => lines(title(h) || '-', reporter(h) && `gemeldet von ${reporter(h)}`, h.kind === 'damage' && h.row.damage.contractor && `beauftragt: ${h.row.damage.contractor}`, cause(h) && `Ursache: ${cause(h)}`, note(h), ...dates(h).map((t) => `Termin: ${t}`), hint(h)), in: ['sort', 'print'] },
      { id: 'title', label: 'Was', value: title, in: ['csv'] },
      { id: 'where', label: 'Wo', value: (h) => h.row.where, then: (h) => h.on },
      { id: 'tenant', label: 'Mieter', value: tenant, in: ['print', 'csv'] },
      { id: 'status', label: 'Stand', value: (h) => (isOpen(h) ? 0 : 1), then: (h) => h.on, show: status },
      { id: 'cost', label: 'Kosten', value: cents, format: 'cents' },
      { id: 'reporter', label: 'gemeldet von', value: reporter, in: ['csv'] },
      { id: 'contractor', label: 'Dienstleister', value: contractor, in: ['csv'] },
      { id: 'cause', label: 'Ursache', value: cause, in: ['csv'] },
      { id: 'note', label: 'Notiz', value: note, in: ['csv'] },
      { id: 'hint', label: 'Hinweis', value: hint, in: ['csv'] },
      { id: 'reminders', label: 'Termine', value: (h) => dates(h).join(', ') || null, in: ['csv'] },
    ],
    groupings: [
      { id: 'kind', label: 'Art', of: (h) => ({ key: kind(h), label: kind(h) }) },
      { id: 'where', label: 'Wo', of: (h) => ({ key: h.row.where, label: h.row.where }) },
      { id: 'status', label: 'Stand', of: (h) => (isOpen(h) ? { key: 'open', label: 'Offen', order: 0 } : { key: 'closed', label: 'Erledigt oder abgelehnt', order: 1 }) },
      { id: 'year', label: 'Jahr', of: (h) => ({ key: h.on.slice(0, 4), label: h.on.slice(0, 4), order: -Number(h.on.slice(0, 4)) }) },
    ],
    // Jede Kostenposition einmal: Eine Arbeit und ihr Schaden nennen denselben Betrag. Ohne verknüpfte Rechnung ist nichts
    // bekannt, dann fehlt die Summe.
    sums: [{
      label: 'Kosten', format: 'cents',
      of: (rows) => {
        const ids = new Set(rows.flatMap(costIds))
        return ids.size === 0 ? null : [...ids].reduce((sum, id) => sum + (amount.get(id) ?? 0), 0)
      },
      note: (rows) => {
        const ids = rows.flatMap((h) => [...new Set(costIds(h))])
        return new Set(ids).size < ids.length ? 'Kosten einer Arbeit zum Schaden nur einmal gezählt' : null
      },
    }],
    filters: [
      { id: 'work', label: 'Arbeit', group: 'Art', test: (h) => h.kind === 'work' },
      { id: 'damage', label: 'Schaden', group: 'Art', test: (h) => h.kind === 'damage' && !isRequest(h.row.damage) },
      { id: 'request', label: 'Meldung', group: 'Art', test: (h) => h.kind === 'damage' && isRequest(h.row.damage) },
      { id: 'open', label: 'offen', group: 'Stand', test: isOpen },
      { id: 'closed', label: 'erledigt oder abgelehnt', group: 'Stand', test: (h) => !isOpen(h) },
    ],
  }
}

// ---------- Offene Meldungen ----------

export type RequestTableRow = { damage: Damage; where: string; tenant: string | null }
export const requestTableRows = (damages: readonly Damage[], units: readonly Pick<Unit, 'id' | 'name'>[], equipment: readonly Pick<Equipment, 'id' | 'label'>[], tenancies: Names): RequestTableRow[] =>
  openRequests(damages).map((damage) => ({ damage, where: damagePlaceText(damage, units, equipment), tenant: tenantOf(damage, tenancies) }))

export const requestTableSpec: TableSpec<RequestTableRow> = {
  key: (r) => r.damage.id,
  text: (r) => [r.damage.title, r.damage.description, r.where, r.tenant, r.damage.reportedBy].filter(Boolean).join(' '),
  columns: [
    { id: 'on', label: 'Gemeldet am', value: (r) => r.damage.noticedOn, format: 'date' },
    { id: 'what', label: 'Was', value: (r) => r.damage.title, show: (r) => lines(r.damage.title, r.damage.description), in: ['sort', 'print'] },
    { id: 'title', label: 'Was', value: (r) => r.damage.title, in: ['csv'] },
    { id: 'description', label: 'Beschreibung', value: (r) => r.damage.description, in: ['csv'] },
    { id: 'where', label: 'Wo', value: (r) => r.where, then: (r) => r.damage.noticedOn },
    { id: 'tenant', label: 'Mieter', value: (r) => r.tenant, then: (r) => r.damage.noticedOn },
    { id: 'status', label: 'Stand', value: (r) => DAMAGE_STATUS_LABELS[r.damage.status], then: (r) => r.damage.noticedOn },
    { id: 'reporter', label: 'gemeldet von', value: (r) => r.damage.reportedBy, in: ['csv'] },
  ],
  groupings: [
    { id: 'where', label: 'Wo', of: (r) => ({ key: r.where, label: r.where }) },
    { id: 'tenant', label: 'Mieter', none: 'Ohne Mieter', of: (r) => (r.tenant ? { key: r.damage.tenancyId ?? r.tenant, label: r.tenant } : null) },
    { id: 'status', label: 'Stand', of: (r) => ({ key: r.damage.status, label: DAMAGE_STATUS_LABELS[r.damage.status] }) },
  ],
  filters: (['open', 'commissioned'] as const).map((s) => ({ id: s, label: DAMAGE_STATUS_LABELS[s], group: 'Stand', test: (r: RequestTableRow) => r.damage.status === s })),
}

// ---------- Geräte ----------

export type EquipmentTableRow = EquipmentRow & { area: Pick<EquipmentArea, 'key' | 'title'>; order: number; only: string | null }
export const equipmentTableRows = (areas: readonly EquipmentArea[], units: readonly Unit[] = []): EquipmentTableRow[] =>
  areas.flatMap((area, order) => area.rows.map((r) => ({ ...r, area, order, only: certificateUnitsLabel(r.eq, units) })))

const maker = (r: EquipmentTableRow): string => [r.eq.manufacturer, r.eq.model].filter(Boolean).join(' ')
const removed = (r: EquipmentTableRow): string | null => (r.eq.removedOn ? partialDateLabel(r.eq.removedOn) : null)
export const equipmentTableSpec: TableSpec<EquipmentTableRow> = {
  key: (r) => r.eq.id,
  text: (r) => [r.area.title, kindSpec(r.eq.kind).label, r.eq.label, maker(r), r.only, r.history, ownershipLabel(r.eq.ownership), conditionLabel(r.eq.condition)].filter(Boolean).join(' '),
  columns: [
    { id: 'where', label: 'Wo', value: (r) => r.order, show: (r) => r.area.title, in: ['print', 'csv'] },
    { id: 'kind', label: 'Art', value: (r) => kindSpec(r.eq.kind).label, then: (r) => r.eq.label },
    { id: 'label', label: 'Bezeichnung', value: (r) => r.eq.label, show: (r) => lines(r.eq.label, maker(r), r.only, r.history, removed(r) && `ausgebaut ${removed(r)}`), in: ['sort', 'print'] },
    { id: 'name', label: 'Bezeichnung', value: (r) => r.eq.label, in: ['csv'] },
    { id: 'maker', label: 'Hersteller und Modell', value: (r) => maker(r) || null, in: ['csv'] },
    { id: 'quantity', label: 'Anzahl', value: (r) => r.eq.quantity, format: 'number' },
    { id: 'since', label: 'Seit', value: (r) => r.eq.installedOn ?? null, show: (r) => partialDateLabel(r.eq.installedOn) || 'unbekannt' },
    { id: 'removed', label: 'Ausgebaut', value: removed, in: ['csv'] },
    { id: 'ownership', label: 'Eigentum', value: (r) => ownershipLabel(r.eq.ownership) || null },
    { id: 'condition', label: 'Zustand', value: (r) => conditionLabel(r.eq.condition) || null },
    { id: 'history', label: 'Verlauf', value: (r) => r.history, in: ['csv'] },
  ],
  groupings: [
    { id: 'kind', label: 'Art', of: (r) => ({ key: r.eq.kind, label: kindSpec(r.eq.kind).label }) },
    { id: 'since', label: 'Jahr des Einbaus', none: 'Einbau unbekannt', of: (r) => (r.eq.installedOn ? { key: r.eq.installedOn.slice(0, 4), label: r.eq.installedOn.slice(0, 4) } : null) },
    { id: 'ownership', label: 'Eigentum', none: 'Ohne Angabe', of: (r) => { const text = ownershipLabel(r.eq.ownership); return text ? { key: text, label: text } : null } },
    { id: 'condition', label: 'Zustand', none: 'Ohne Angabe', of: (r) => { const text = conditionLabel(r.eq.condition); return text ? { key: text, label: text } : null } },
  ],
  filters: [
    ...EQUIPMENT_KINDS.map(({ kind, label }) => ({ id: `kind-${kind}`, label, group: 'Art', test: (r: EquipmentTableRow) => r.eq.kind === kind })),
    { id: 'house', label: 'am Haus', group: 'Ort', test: (r) => r.eq.unitId === null },
    { id: 'units', label: 'in Wohnungen', group: 'Ort', test: (r) => r.eq.unitId !== null },
  ],
}

// ---------- Prüfungen ----------

export type DutyTableRow = DutyRow & { group: DutyGroupKey }
// In der Reihenfolge der Karten, also nach Dringlichkeit
export const dutyTableRows = (groups: readonly DutyGroup[]): DutyTableRow[] => groups.flatMap((g) => g.rows.map((r) => ({ ...r, group: g.key })))

const GROUP_KEYS = Object.keys(DUTY_GROUP_TITLES) as DutyGroupKey[]
const RANKS = [
  { id: 'legal', label: 'gesetzlich', ranks: ['due', 'dutyNoInterval'] },
  { id: 'advice', label: 'empfohlen', ranks: ['recommended'] },
  { id: 'info', label: 'zur Information', ranks: ['info'] },
]
const dutyUnit = (r: DutyTableRow): string => r.item.unitName ?? 'Ganzes Haus'
export const dutyTableSpec: TableSpec<DutyTableRow> = {
  key: (r) => r.id,
  text: (r) => [r.title, r.where, r.when, r.basis, r.note].filter(Boolean).join(' '),
  columns: [
    { id: 'group', label: 'Dringlichkeit', value: (r) => GROUP_KEYS.indexOf(r.group), show: (r) => DUTY_GROUP_TITLES[r.group], in: ['print', 'csv'] },
    { id: 'title', label: 'Prüfung', value: (r) => r.title },
    { id: 'where', label: 'Wo', value: (r) => r.where, then: (r) => r.title },
    { id: 'when', label: 'Termin', value: (r) => r.item.nextDue, show: (r) => r.when },
    // Unter „Datum der letzten Prüfung fehlt“ ist der Tag nur aus dem Einbau gerechnet; die Seite nennt ihn nicht
    { id: 'due', label: 'fällig am', value: (r) => (r.group === 'missingDate' || r.group === 'off' ? null : r.item.nextDue), format: 'date', in: ['csv'] },
    { id: 'basis', label: 'Grundlage', value: (r) => r.basis },
    { id: 'level', label: 'Stand', value: (r) => DUTY_LEVEL_TEXT[r.level] || null, in: ['print', 'csv'] },
    { id: 'note', label: 'Hinweis', value: (r) => r.sheetNotes.join(' ') || null, parts: (r) => r.sheetNotes, in: ['print', 'csv'] },
  ],
  groupings: [
    { id: 'where', label: 'Wohnung', of: (r) => (r.item.unitName === null ? { key: 'haus', label: dutyUnit(r), order: '\uffff' } : { key: r.item.unitId ?? r.item.unitName, label: r.item.unitName }) },
    { id: 'title', label: 'Prüfung', of: (r) => ({ key: r.item.dutyKey, label: r.title }) },
    { id: 'responsible', label: 'Zuständig', of: (r) => ({ key: r.item.responsible, label: RESPONSIBLE_LABELS[r.item.responsible] }) },
  ],
  filters: [
    ...GROUP_KEYS.map((k) => ({ id: `group-${k}`, label: DUTY_GROUP_TITLES[k], group: 'Dringlichkeit', test: (r: DutyTableRow) => r.group === k })),
    ...RANKS.map((x) => ({ id: `rank-${x.id}`, label: x.label, group: 'Grundlage', test: (r: DutyTableRow) => x.ranks.includes(r.item.rank) })),
  ],
}

// Auf dem Blatt wie in der Karte: gleiche Prüfungen mit gleichem Termin in einer Zeile („6 Wohnungen“)
// Verschiedene Hinweise (etwa der Grund einer ausgeschalteten Prüfung) trennen: Sonst stünde der erste für alle.
export const mergeDuties = (rows: readonly DutyTableRow[]): DutyTableRow[] => {
  const first = rows[0]
  if (first === undefined) return []
  return dutyBundles(rows, first.group).flatMap((b) => {
    const byNotes = new Map<string, DutyTableRow[]>()
    for (const r of b.rows as DutyTableRow[]) byNotes.set(r.sheetNotes.join('\n'), [...(byNotes.get(r.sheetNotes.join('\n')) ?? []), r])
    return [...byNotes.values()].flatMap((same) => dutyBundles(same, first.group)).map((x) => ({ ...(x.rows[0] as DutyTableRow), where: x.where, when: x.when }))
  })
}

// Die Karten der Liste: nur, was zu sehen ist, in der gewählten Reihenfolge; `grouped` (Gruppieren nach) ersetzt die Karten
// nach Dringlichkeit durch eine je Gruppe, dann steht jede Prüfung für sich.
export type DutyCard = Omit<DutyGroup, 'key'> & { key: string }
export function shownDutyGroups(groups: readonly DutyGroup[], rows: readonly DutyTableRow[], isShown: (key: string) => boolean, grouped: readonly TableGroup<DutyTableRow>[] | null): DutyCard[] {
  const visible = (list: readonly DutyTableRow[]) => list.filter((r) => isShown(r.id))
  const cards: DutyCard[] = grouped !== null
    ? grouped.map((g) => ({ key: g.key, title: g.label, rows: visible(g.rows), bundles: visible(g.rows).flatMap((r) => dutyBundles([r], r.group)) }))
    : groups.map((g) => {
      const own = visible(rows.filter((r) => r.group === g.key))
      return { key: g.key, title: g.title, rows: own, bundles: dutyBundles(own, g.key) }
    })
  return cards.filter((c) => c.rows.length > 0)
}

// ---------- Eigene Termine ----------

const reminderStatus = (r: ReminderRow): string => (r.done ? 'erledigt' : DUTY_LEVEL_TEXT[r.level] || 'später')
// „Meldung: Abfluss verstopft“ (#1224)
export const reminderAbout = (r: Pick<ReminderRow, 'damage'>): string | null => (r.damage ? `${damageNoun(r.damage)}: ${r.damage.title}` : null)
export const reminderTableSpec: TableSpec<ReminderRow> = {
  key: (r) => r.id,
  text: (r) => [r.title, r.when, r.detail, reminderAbout(r), r.reminder.note].filter(Boolean).join(' '),
  columns: [
    { id: 'title', label: 'Termin', value: (r) => r.title, show: (r) => lines(r.title, reminderAbout(r), r.reminder.note), in: ['sort', 'print'] },
    { id: 'name', label: 'Termin', value: (r) => r.title, in: ['csv'] },
    { id: 'when', label: 'Wann', value: (r) => r.reminder.dueOn, show: (r) => r.when },
    { id: 'due', label: 'Termin am', value: (r) => (readDay(r.reminder.dueOn) === null ? null : r.reminder.dueOn), format: 'date', in: ['csv'] },
    { id: 'detail', label: 'Wiederholung und Ort', value: (r) => r.detail },
    { id: 'status', label: 'Stand', value: reminderStatus, in: ['print', 'csv'] },
    { id: 'note', label: 'Notiz', value: (r) => r.reminder.note, in: ['csv'] },
    { id: 'about', label: 'Meldung oder Schaden', value: reminderAbout, in: ['csv'] },
  ],
  groupings: [
    { id: 'status', label: 'Stand', of: (r) => ({ key: reminderStatus(r), label: reminderStatus(r) }) },
    { id: 'year', label: 'Jahr', of: (r) => (readDay(r.reminder.dueOn) === null ? { key: 'unlesbar', label: 'Tag unlesbar' } : { key: r.reminder.dueOn.slice(0, 4), label: r.reminder.dueOn.slice(0, 4) }) },
  ],
  filters: [
    { id: 'open', label: 'offen', group: 'Stand', test: (r) => !r.done },
    { id: 'done', label: 'erledigt', group: 'Stand', test: (r) => r.done },
  ],
}
