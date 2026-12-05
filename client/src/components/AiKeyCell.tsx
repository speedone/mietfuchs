// Die Zelle „Umlageschlüssel“ einer ausgewerteten Position („Auswertung prüfen“, #141, #170).
// Die Auswahl zeigt den gemerkten Schlüssel als Eintrag, auch wenn er nicht unter den angebotenen
// steht: Angezeigt wird, was gespeichert wird. Bei „laut Gemeinschaftsabrechnung“ steht
// darunter das Feld für die Kosten der Gemeinschaft im Jahr.
import type { CostKey, EquipmentKind, MeterType, Unit } from '../types'
import { KEY_LABELS, METER_TYPE_LABELS, isNotAllocable } from '../types'
import type { Allocation } from '../../../shared/allocation.ts'
import { aiKeyOptions, meterTypeOptions } from '../costForm'
import { deviceKindOptions } from '../deviceKeyForm'

// Was die Zelle von einer Zeile liest und ändert.
export type KeyCellValue = { category: string; key: CostKey; allocation: Allocation | null; externalTotalAmount: string }

type Props = {
  position: KeyCellValue
  units: Unit[]
  // Zählertypen der Wohnungen (`costMeterTypes`); ohne sie gibt es „nach Verbrauch“ hier nicht (#795).
  meterTypes?: readonly MeterType[]
  // Arten mit Geräten im Objekt (`costDeviceKinds`, #801); ohne sie gibt es „nach Anzahl der Geräte“ hier nicht.
  deviceKinds?: readonly EquipmentKind[]
  onChange: (patch: Partial<KeyCellValue>) => void
}

// Ein Verbrauchsschlüssel aus der Zeile: nur der Zählertyp, keine Teilnehmer oder Anteile (die wählt das Formular).
const meterAllocation = (meterType: MeterType | null): Allocation =>
  ({ key: 'meter', meterType, directUnitId: null, customShares: null, participantUnitIds: null, externalBasis: null })
// Ebenso nach Geräten (#801): nur die Art; ob der Mietvertrag die Verteilung vorsieht, fragt das Formular.
const deviceAllocation = (deviceKind: EquipmentKind | null): Allocation =>
  ({ key: 'devices', meterType: null, directUnitId: null, customShares: null, participantUnitIds: null, externalBasis: null, ...(deviceKind ? { deviceKind } : {}) })

export default function AiKeyCell({ position: p, units, meterTypes = [], deviceKinds = [], onChange }: Props) {
  // Nicht umlagefähig (#142): verteilt wird nie, also kein Schlüssel.
  if (isNotAllocable(p.category)) return <span className="muted">trägt der Vermieter</span>
  const a = p.allocation && p.allocation.key === p.key ? p.allocation : null
  const names = (ids: string[]) => ids.map((id) => units.find((u) => u.id === id)?.name ?? '?').join(', ')
  return (
    <>
      {/* Wechselt jemand den Schlüssel, gilt der gemerkte nicht mehr. */}
      <select aria-label="Umlageschlüssel" value={p.key} onChange={(e) => {
        const key = e.target.value as CostKey
        // Gibt es nur einen Zählertyp, ist er gewählt, im Zustand und nicht nur in der Anzeige (wie `withKey`).
        onChange({ key, allocation: key === 'meter' ? meterAllocation(meterTypes.length === 1 ? meterTypes[0] ?? null : null)
          : key === 'devices' ? deviceAllocation(deviceKinds.length === 1 ? deviceKinds[0] ?? null : null) : null })
      }}>
        {aiKeyOptions(p.key, meterTypes, deviceKinds).map((k) => <option key={k} value={k}>{KEY_LABELS[k]}</option>)}
      </select>
      {p.key === 'meter' && (
        <select aria-label="Zählertyp" value={a?.meterType ?? ''} onChange={(e) => {
          const meterType = e.target.value === '' ? null : e.target.value as MeterType
          // Nur der Zählertyp wechselt; gemerkte Teilnehmer bleiben (Durchsicht zu #795, S1).
          onChange({ allocation: a ? { ...a, meterType } : meterAllocation(meterType) })
        }}>
          {!a?.meterType && <option value="">Zählertyp wählen</option>}
          {meterTypeOptions([...meterTypes], a?.meterType ?? '').map((t) => <option key={t} value={t}>{METER_TYPE_LABELS[t]}</option>)}
        </select>
      )}
      {p.key === 'devices' && (
        <select aria-label="Art der Geräte" value={a?.deviceKind ?? ''} onChange={(e) => {
          const kind = deviceKindOptions(deviceKinds, a?.deviceKind ?? '').find((o) => o.value === e.target.value)?.value ?? null
          onChange({ allocation: a ? { ...a, deviceKind: kind ?? undefined } : deviceAllocation(kind) })
        }}>
          {!a?.deviceKind && <option value="">Bitte wählen</option>}
          {deviceKindOptions(deviceKinds, a?.deviceKind ?? '').map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      )}
      {/* Hervorgehoben (Durchsicht): Diese Zeile trifft nur einzelne Wohnungen und ist deshalb
          nicht vorab angehakt. */}
      {a?.participantUnitIds && <div><span className="chip gelb">nur {names(a.participantUnitIds)}</span></div>}
      {a?.key === 'direct' && a.directUnitId && <div><span className="chip gelb">direkt {names([a.directUnitId])}</span></div>}
      {p.key === 'external' && (
        <input
          aria-label="Kosten der Gemeinschaft (ganze Anlage) €"
          value={p.externalTotalAmount}
          onChange={(e) => onChange({ externalTotalAmount: e.target.value })}
          placeholder="Kosten der Gemeinschaft €"
          inputMode="decimal"
          className="input-cell"
        />
      )}
    </>
  )
}
