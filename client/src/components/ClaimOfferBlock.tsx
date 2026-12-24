// „Forderung anlegen“ in den Fenstern „Meldung“, „Schaden“ und „Arbeit“ (#1125): der Satz und der Knopf ins Mietkonto. Gibt
// es die Forderung schon, führt er zu ihr; deckt eine Kleinreparatur nur einen Teil der Kosten, stehen beide da. Ob und womit, entscheidet claimStart.ts; das Fenster speichert vorher.
import type { ClaimOffer, ClaimStart, ClaimStock } from '../claimStart'
import type { TenantClaimView } from '../../../shared/types.ts'

// Was die Seite den Fenstern mitgibt: der Bestand und die beiden Wege ins Mietkonto
export type ClaimWay = { stock: ClaimStock; onNew: (start: ClaimStart) => void; onShow: (claim: TenantClaimView) => void }

export default function ClaimOfferBlock({ offer, changed, busy, onNew, onShow }: {
  offer: ClaimOffer
  // Ungespeicherte Eingaben im Fenster: Der Knopf speichert sie zuerst und sagt es.
  changed: boolean
  busy: boolean
  onNew: () => void
  onShow: (claim: TenantClaimView) => void
}) {
  const { existing, canCreate } = offer
  const showLabel = changed ? 'Speichern und im Mietkonto öffnen' : 'Im Mietkonto öffnen'
  const newLabel = changed ? 'Speichern und Forderung anlegen' : '+ Forderung anlegen'
  return (
    <fieldset className="field-group">
      <legend className="field-legend">Forderung an den Mieter</legend>
      <p className="muted m-0">{offer.text}</p>
      <div className="flex flex-wrap gap-2">
        {existing && <button type="button" className="btn small secondary" disabled={busy} onClick={() => onShow(existing)}>{showLabel}</button>}
        {canCreate && <button type="button" className="btn small secondary" disabled={busy} onClick={onNew}>{newLabel}</button>}
      </div>
    </fieldset>
  )
}
