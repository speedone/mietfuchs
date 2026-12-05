// Steckbrief je Wohnung im Reiter „Geräte“ der Seite „Ausstattung & Wartung“ (#801, Entwurf 2026-12-05-archiv-und-wartung-
// ui-design.md, 9.4) ohne React. Er rechnet nichts Neues, er sammelt, was die Seite schon geladen hat:
//
// - **Ausstattung**: eingebaute Geräte der Wohnung, gleiche Bezeichnung zusammen mit der Stückzahl („Rauchwarnmelder (3)“).
// - **Als Nächstes**: Termine der Pflichten der Wohnung (auch die Eichfrist ihrer Zähler), wie der Server sie rechnet;
//   ohne Ausgeschaltetes und ohne Termin aus einem fehlenden Datum der letzten Prüfung (der steht ruhig im Reiter
//   „Anstehend“, nie hier als Termin).
// - **Zuletzt**: Arbeiten und Schäden der Wohnung und ihrer Geräte, neueste zuerst, mit den Kosten der verknüpften
//   Positionen (ein Schaden: die seiner Arbeiten, jede Position einmal); ohne Position `null`, nicht 0.
// - **Unterlagen**: der Ordner der Wohnung im Baum der Seite Unterlagen, aus `buildArchiveTree` (bei einer vermieteten
//   Eigentumswohnung ist das der Ordner des Objekts).
import { buildArchiveTree, type ArchiveNode } from '../../shared/archiveTree.ts'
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
  next: { label: string; due: string }[]
  recent: { label: string; date: string; cents: number | null }[]
  documentsNodeId: string
}

export const PROFILE_NEXT_MAX = 5
export const PROFILE_RECENT_MAX = 8

function placeNode(tree: readonly ArchiveNode[], unitId: string): ArchiveNode | null {
  for (const n of tree) {
    if ((n.kind === 'unit' || n.kind === 'property') && n.anchor.unitId === unitId) return n
    const below = placeNode(n.children, unitId)
    if (below) return below
  }
  return null
}

export function unitProfile(unitId: string, input: UnitProfileInput): UnitProfile {
  const { property, today } = input
  const installed = input.equipment.filter((e) => e.unitId === unitId && !(e.removedOn && e.removedOn <= today))
  const counts = new Map<string, number>()
  for (const e of installed) counts.set(e.label, (counts.get(e.label) ?? 0) + e.quantity)
  const equipment = [...counts].map(([label, n]) => (n > 1 ? `${label} (${n})` : label))

  const next = input.duties
    .filter((d) => d.unitId === unitId && d.applies !== 'no' && !d.lastDoneMissing && d.nextDue !== null)
    .sort((a, b) => ((a.nextDue ?? '') < (b.nextDue ?? '') ? -1 : (a.nextDue ?? '') > (b.nextDue ?? '') ? 1 : a.id < b.id ? -1 : 1))
    .slice(0, PROFILE_NEXT_MAX)
    .map((d) => ({ label: `${d.title}: ${d.equipmentLabel}`, due: d.nextDue ?? '' }))

  const ownEquipment = new Set(input.equipment.filter((e) => e.unitId === unitId).map((e) => e.id))
  const here = (x: { unitId: string | null; equipmentId: string | null }) => x.unitId === unitId || (x.equipmentId !== null && ownEquipment.has(x.equipmentId))
  const amount = new Map(input.costItems.map((c) => [c.id, c.amountCents]))
  const sum = (ids: Iterable<string>): number | null => {
    const known = [...new Set(ids)].filter((id) => amount.has(id))
    return known.length === 0 ? null : known.reduce((s, id) => s + (amount.get(id) ?? 0), 0)
  }
  // Am selben Tag der Schaden vor der Arbeit, wie in „Erledigt & Schäden“.
  const recent = [
    ...input.works.filter(here).map((w) => ({
      label: w.description ? `${WORK_KIND_LABELS[w.kind]}: ${w.description}` : WORK_KIND_LABELS[w.kind], date: w.doneOn, cents: sum(w.costItemIds), rank: 1,
    })),
    ...input.damages.filter(here).map((d) => ({
      label: `Schaden: ${d.title}`, date: d.noticedOn,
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
  const documentsNodeId = placeNode(tree, unitId)?.id ?? `property:${property.id}`
  return { equipment, next, recent, documentsNodeId }
}
