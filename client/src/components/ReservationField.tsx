// „Eine Rechnung steht noch aus“ (#1021) in der Rückfrage zum Abschließen: zugeklappt nur eine Zeile, denn die meisten
// schließen ohne Vorbehalt ab. Die Rückfrage hält ihren Inhalt fest, deshalb führt das Feld seinen Stand selbst und meldet ihn.
import { Fragment, useState } from 'react'
import { RESERVABLE_CATEGORIES } from '../../../shared/reservation.ts'

export default function ReservationField({ onChange }: { onChange: (categories: string[]) => void }) {
  const [chosen, setChosen] = useState<string[]>([])
  function toggle(category: string, on: boolean) {
    const next = RESERVABLE_CATEGORIES.filter((c) => (c === category ? on : chosen.includes(c)))
    setChosen(next)
    onChange(next)
  }
  return (
    <details className="mt-3">
      <summary>Eine Rechnung steht noch aus? <span className="font-normal">Kostenart wählen …</span></summary>
      <fieldset className="field-group mt-2">
        <legend className="field-legend">Abrechnung vorbehalten für</legend>
        <p className="muted m-0">
          Das Anschreiben nennt diese Kostenarten. Kommt die Rechnung, erfassen Sie sie als Kosten dieses Zeitraums und legen eine
          Nachberechnung an; die Abrechnung selbst bleibt unverändert. Nach Ablauf der Abrechnungsfrist hilft der
          Vorbehalt nur, soweit Sie ohne Ihr Verschulden nicht früher abrechnen konnten.
        </p>
        <div className="grid gap-x-4 sm:grid-cols-2">
          {RESERVABLE_CATEGORIES.map((c) => (
            <label key={c} className="checkline">
              <input type="checkbox" checked={chosen.includes(c)} onChange={(e) => toggle(c, e.target.checked)} />{' '}
              {/* Am Schrägstrich trennbar, sonst ragt „Beleuchtung/Allgemeinstrom“ aus dem Fenster */}
              <span>{c.split('/').map((part, i) => <Fragment key={part}>{i > 0 && <>/<wbr /></>}{part}</Fragment>)}</span>
            </label>
          ))}
        </div>
      </fieldset>
    </details>
  )
}
