// Der Ort in den Fenstern „Meldung“, „Schaden“, „Arbeit“ und „Termin“ (#1222), ohne React: „Wo“ nennt nur das Haus und
// die Wohnungen, darunter steht „Gerät (optional)“ mit den Geräten dieses Orts. Gespeichert wird weiter ein Wert (`place`):
// '' das ganze Haus, `unit:<Wohnung>`, `equipment:<Gerät>`, bei der Arbeit auch `kind:<Art>` (alle Geräte einer Art).
// Beide Auswahlen enthalten immer den gespeicherten Wert.
import { kindSpec } from '../../shared/maintenance/catalog.ts'
import { mayFulfilDuty } from '../../shared/works.ts'
import type { Equipment, PropertyKind, Unit, WorkKind } from '../../shared/types.ts'
import { houseLabel } from './equipmentForm'
import { unitText } from './unitText'

type Option = { value: string; label: string }
type PlaceEquipment = Pick<Equipment, 'id' | 'label' | 'unitId' | 'removedOn' | 'kind'>
// `device` ist '' ohne Gerät, sonst `place`; `devices` ist `null`, wenn es hier keines gibt.
export type PlaceChoice = { where: string; wheres: Option[]; device: string; devices: Option[] | null }
const GONE = 'Nicht mehr vorhanden'

// Arten mit mindestens zwei eingebauten Geräten und Pflichten (Sammelerledigung).
function groupKinds(equipment: readonly PlaceEquipment[]): string[] {
  const count = new Map<string, number>()
  for (const e of equipment) if (!e.removedOn) count.set(e.kind, (count.get(e.kind) ?? 0) + 1)
  return [...count].filter(([k, n]) => n >= 2 && kindSpec(k).duties.length > 0).map(([k]) => k)
}

export function placeChoice(units: readonly Pick<Unit, 'id' | 'name'>[], equipment: readonly PlaceEquipment[], place: string, propertyKind?: PropertyKind | null, withKinds = false): PlaceChoice {
  const isDevice = place.startsWith('equipment:') || place.startsWith('kind:')
  const unitId = place.startsWith('unit:') ? place.slice('unit:'.length)
    : place.startsWith('equipment:') ? equipment.find((e) => e.id === place.slice('equipment:'.length))?.unitId ?? null : null
  const where = unitId === null ? '' : `unit:${unitId}`
  const wheres: Option[] = [{ value: '', label: houseLabel(propertyKind) }, ...units.map((u) => ({ value: `unit:${u.id}`, label: unitText(u.name) }))]
  if (!wheres.some((o) => o.value === where)) wheres.push({ value: where, label: GONE })

  const kinds = withKinds && unitId === null ? groupKinds(equipment) : []
  if (place.startsWith('kind:') && !kinds.includes(place.slice('kind:'.length))) kinds.push(place.slice('kind:'.length))
  const found: Option[] = [
    ...kinds.map((k) => ({ value: `kind:${k}`, label: `Alle ${kindSpec(k).plural} (${equipment.filter((e) => e.kind === k && !e.removedOn).length})` })),
    ...equipment.filter((e) => e.unitId === unitId && (!e.removedOn || place === `equipment:${e.id}`)).map((e) => ({ value: `equipment:${e.id}`, label: e.label })),
  ]
  if (isDevice && !found.some((o) => o.value === place)) found.push({ value: place, label: GONE })
  return { where, wheres, device: isDevice ? place : '', devices: found.length === 0 ? null : [{ value: '', label: 'Kein Gerät' }, ...found] }
}

// Bei der Arbeit hängt „Erledigt die Prüfung“ am Gerät; bis eines gewählt ist, sagt das Feld den Weg dorthin.
export const deviceHint = (kind: WorkKind | '', place: string): string | undefined =>
  kind !== '' && mayFulfilDuty(kind) && (place === '' || place.startsWith('unit:'))
    ? 'Wählen Sie das Gerät, erscheint „Erledigt die Prüfung“.' : undefined
// Am Haus stehen die Geräte der Wohnungen nicht zur Wahl; „Wo“ sagt den Weg, auch neben eigenen Geräten des Hauses und
// „Alle Rauchwarnmelder“. Mit gewählter Wohnung oder gewähltem Gerät nicht.
export function whereHint(kind: WorkKind | '', choice: Pick<PlaceChoice, 'where' | 'device' | 'devices'>, equipment: readonly Pick<Equipment, 'unitId' | 'removedOn'>[]): string | undefined {
  if (kind === '' || !mayFulfilDuty(kind) || choice.where !== '' || choice.device !== '') return undefined
  if (!equipment.some((e) => e.unitId !== null && !e.removedOn)) return undefined
  return choice.devices === null
    ? 'Geräte stehen bei ihrer Wohnung: Wählen Sie die Wohnung, dann das Gerät, und „Erledigt die Prüfung“ erscheint.'
    : 'Für das Gerät einer Wohnung wählen Sie zuerst die Wohnung.'
}
