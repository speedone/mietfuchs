// Steckbrief je Wohnung im Reiter „Geräte“ der Seite „Ausstattung & Wartung“ (#801, Entwurf 2026-12-05-archiv-und-wartung-
// ui-design.md, 9.4) ohne React. Er rechnet nichts Neues, er sammelt, was die Seite schon geladen hat:
//
// - **Ausstattung**: eingebaute Geräte der Wohnung, gleiche Bezeichnung zusammen mit der Stückzahl („Rauchwarnmelder (3)“).
// - **Als Nächstes**: Termine der Pflichten der Wohnung (auch die Eichfrist ihrer Zähler), wie der Server sie rechnet,
//   und nach denselben Regeln wie der Jahresplan: ohne Ausgeschaltetes und reine Information; was Mieter oder
//   Gemeinschaft veranlassen, mit der Zuständigkeit (`note`); eine offene Frage („Angabe fehlt“) und ein fehlendes Datum
//   der letzten Prüfung („Datum fehlt“) ohne Termin, nie als Termin aus einem unbekannten Datum. Ohne Termin zuletzt.
// - **Zuletzt**: Arbeiten und Schäden der Wohnung und ihrer Geräte, neueste zuerst, mit den Kosten der verknüpften
//   Positionen (ein Schaden: die seiner Arbeiten, jede Position einmal; die Arbeit sagt dann „im Schaden enthalten“);
//   ohne Position `null`, nicht 0. Eine Sammelarbeit (`dutyEquipmentIds`, etwa die Wartung aller Rauchwarnmelder) zählt
//   bei jeder Wohnung mit einem ihrer Geräte; reicht sie über die Wohnung hinaus, steht ihr Betrag nicht hier (er gehört
//   allen), sondern „für n Geräte“.
// - **Unterlagen**: der Ordner der Wohnung im Baum der Seite Unterlagen, aus `buildArchiveTree` (bei einer vermieteten
//   Eigentumswohnung ist das der Ordner des Objekts), samt Pfad (`documentsPath`, bei einem archivierten Objekt unter
//   „Archivierte Objekte“).
import { buildArchiveTree, type ArchiveNode } from '../../shared/archiveTree.ts'
import { DUTY_GROUP_TITLES } from './dutyView'
import type { DutyListItem } from '../../shared/maintenance/duties.ts'
import type { CostItem, Damage, Equipment, Property, Unit, WorkEntry } from '../../shared/types.ts'
import { WORK_KIND_LABELS } from '../../shared/works.ts'

export type UnitProfileInput = {
  property: Property
  units: readonly Unit[]
  equipment: readonly Equipment[]
  duties: readonly DutyListItem[]
  works: readonly WorkEntry[]
  damages: readonly Damage[]
  costItems: readonly Pick<CostItem, 'id' | 'amountCents'>[]
  today: string
}
export type UnitProfile = {
  equipment: string[]
  next: { label: string; due: string | null; note: string | null }[]
  recent: { label: string; date: string; cents: number | null }[]
  documentsNodeId: string
  // Kennungen vom obersten Knoten bis zum Ordner (zum Aufklappen in den Unterlagen)
  documentsPath: string[]
}

export const PROFILE_NEXT_MAX = 5
export const PROFILE_RECENT_MAX = 8

function placePath(tree: readonly ArchiveNode[], unitId: string): ArchiveNode[] {
  for (const n of tree) {
    if ((n.kind === 'unit' || n.kind === 'property') && n.anchor.unitId === unitId) return [n]
    const below = placePath(n.children, unitId)
    if (below.length > 0) return [n, ...below]
  }
  return []
}

function nextNote(d: DutyListItem, today: string): string | null | undefined {
  if (d.applies === 'no' || d.rank === 'info') return undefined
  if (d.responsible === 'community') return DUTY_GROUP_TITLES.community
  if (d.responsible === 'tenant') return DUTY_GROUP_TITLES.tenant
  if (d.applies === 'unknown') return 'Angabe fehlt'
  if (d.nextDue === null) return undefined
  if (d.lastDoneMissing && d.nextDue < today) return 'Datum fehlt'
  return null
}

export function unitProfile(unitId: string, input: UnitProfileInput): UnitProfile {
  const { property, today } = input
  const installed = input.equipment.filter((e) => e.unitId === unitId && !(e.removedOn && e.removedOn <= today))
  const counts = new Map<string, number>()
  for (const e of installed) counts.set(e.label, (counts.get(e.label) ?? 0) + e.quantity)
  const equipment = [...counts].map(([label, n]) => (n > 1 ? `${label} (${n})` : label))

  const next = input.duties
    .filter((d) => d.unitId === unitId)
    .flatMap((d) => {
      const note = nextNote(d, today)
      if (note === undefined) return []
      const due = note === 'Angabe fehlt' || note === 'Datum fehlt' ? null : d.nextDue
      return [{ label: `${d.title}: ${d.equipmentLabel}`, due, note, id: d.id }]
    })
    .sort((a, b) => (a.due === b.due ? (a.id < b.id ? -1 : 1) : a.due === null ? 1 : b.due === null ? -1 : a.due < b.due ? -1 : 1))
    .slice(0, PROFILE_NEXT_MAX)
    .map(({ label, due, note }) => ({ label, due, note }))

  const ownEquipment = new Set(input.equipment.filter((e) => e.unitId === unitId).map((e) => e.id))
  const here = (x: { unitId: string | null; equipmentId: string | null; dutyEquipmentIds?: readonly string[] }) =>
    x.unitId === unitId || (x.equipmentId !== null && ownEquipment.has(x.equipmentId)) || (x.dutyEquipmentIds ?? []).some((e) => ownEquipment.has(e))
  const listedDamages = new Set(input.damages.filter(here).map((d) => d.id))
  // Meldungen (#893) heißen im Steckbrief so.
  const requests = new Set(input.damages.filter((d) => d.kind === 'request').map((d) => d.id))
  const amount = new Map(input.costItems.map((c) => [c.id, c.amountCents]))
  const sum = (ids: Iterable<string>): number | null => {
    const known = [...new Set(ids)].filter((id) => amount.has(id))
    return known.length === 0 ? null : known.reduce((s, id) => s + (amount.get(id) ?? 0), 0)
  }
  // Am selben Tag der Schaden vor der Arbeit, wie in „Erledigt & Schäden“.
  const recent = [
    ...input.works.filter(here).map((w) => {
      const base = w.description ? `${WORK_KIND_LABELS[w.kind]}: ${w.description}` : WORK_KIND_LABELS[w.kind]
      // Sammelarbeit über die Wohnung hinaus: der Betrag gehört allen Geräten, nicht dieser Wohnung.
      const shared = w.dutyEquipmentIds.length > 0 && w.dutyEquipmentIds.some((e) => !ownEquipment.has(e))
      if (shared) return { label: `${base} (für ${w.dutyEquipmentIds.length} Geräte)`, date: w.doneOn, cents: null, rank: 1 }
      const inDamage = w.damageId !== null && listedDamages.has(w.damageId)
      const request = inDamage && requests.has(w.damageId ?? '')
      return { label: inDamage ? `${base} (${request ? 'in der Meldung' : 'im Schaden'} enthalten)` : base, date: w.doneOn, cents: sum(w.costItemIds), rank: 1 }
    }),
    ...input.damages.filter(here).map((d) => ({
      label: `${d.kind === 'request' ? 'Meldung' : 'Schaden'}: ${d.title}`, date: d.noticedOn,
      cents: sum(input.works.filter((w) => w.damageId === d.id).flatMap((w) => w.costItemIds)), rank: 0,
    })),
  ]
    .sort((a, b) => (a.date > b.date ? -1 : a.date < b.date ? 1 : a.rank - b.rank))
    .slice(0, PROFILE_RECENT_MAX)
    .map(({ label, date, cents }) => ({ label, date, cents }))

  const tree = buildArchiveTree({
    properties: [property], units: input.units.filter((u) => u.propertyId === property.id), tenancies: [], equipment: [], damages: [], works: [],
    folders: [], documents: [], uploads: [], costItems: [], uploadLinks: {},
  }, { today })
  const path = placePath(tree, unitId).map((n) => n.id)
  const documentsPath = path.length > 0 ? path : [`property:${property.id}`]
  return { equipment, next, recent, documentsNodeId: documentsPath.at(-1) ?? `property:${property.id}`, documentsPath }
}
