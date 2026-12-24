// „Wo“ und „Gerät (optional)“ (#1222), gemeinsam für Meldung, Schaden, Arbeit und Termin. Logik in placeChoice.ts.
import type { PlaceChoice } from '../placeChoice'
import Field from './Field'

export default function PlaceFields({ choice, onChange, whereHint, deviceHint }: {
  choice: PlaceChoice
  onChange: (place: string) => void
  whereHint?: string
  deviceHint?: string
}) {
  const { where, wheres, device, devices } = choice
  return (
    <>
      <Field label="Wo" hint={whereHint}>
        <select value={where} onChange={(e) => {
          const v = wheres.find((o) => o.value === e.target.value)?.value
          if (v !== undefined) onChange(v)
        }}>
          {wheres.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </Field>
      {devices && (
        <Field label="Gerät (optional)" hint={deviceHint}>
          <select value={device} onChange={(e) => {
            const v = devices.find((o) => o.value === e.target.value)?.value
            if (v !== undefined) onChange(v === '' ? where : v)
          }}>
            {devices.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>
      )}
    </>
  )
}
