import { useState } from 'react'
import InfoTip from './InfoTip'
import Card from '../components/Card'
import type { HeatingPeriodView, HeatingPlant } from '../types'
import { api, errorText } from '../api'
import { useToast } from './feedback'
import Term from './Term'
import { useOpenWhenDiffers } from '../useDraft'
import {
  CONTRACT_HELP, CONTRACT_OPTIONS, contractBody, contractToForm, dwdHint, infoBody, infoToForm, REFERENCE_HELP, REFERENCE_HELP_NOT_COMPUTED, REFERENCE_HELP_SERVICE,
  REFERENCE_SOURCE_PLACEHOLDER, REFERENCE_SOURCE_PLACEHOLDER_SERVICE, REFERENCE_WAY, REFERENCE_WAY_TITLE, type ContractForm, type InfoForm,
} from '../heatingInfoForm'
import { inheritedText } from '../heatingRulesForm'
import { ErrorSummary, useFormError } from './ErrorSummary'
import { useOptionalProperty, withProperty } from '../property'

// Karte „Angaben zur Abrechnung (§ 6a)“ (Heizung PR 14): was Mietfuchs für die Informationen nach § 6a Abs. 3
// HeizkostenV nicht selbst kennt. Die Vergleiche (Nr. 4, 5) rechnet Mietfuchs nur bei eigener Abrechnung; dort
// fragt die Karte den Vergleichswert und die Klimafaktoren, je mit Quelle.
export default function HeatingInfoCard({ plant, view, onChanged }: { plant: HeatingPlant; view: HeatingPeriodView; onChanged: () => void }) {
  const propertyId = useOptionalProperty()?.property?.id
  const toast = useToast()
  const [form, setForm] = useState<InfoForm>(() => infoToForm(view.info))
  const [contract, setContract] = useState<ContractForm>(() => contractToForm(view.rules.consumerContract))
  // Fehler als Sammelmeldung oben in der Karte (#346, Schritt 3)
  const errors = useFormError()
  const setError = errors.set
  // Eine ungespeicherte Eingabe zählt als offenes Formular: Seiten-, Objekt- und Zeitraumwechsel fragen (#346, 7a).
  const markSaved = useOpenWhenDiffers({ form, contract }, { form: infoToForm(view.info), contract: contractToForm(view.rules.consumerContract) })
  const self = plant.method === 'self'
  // #690 Punkt 7: Wer ohne Ablesedienst selbst abrechnet, hat dessen Vergleichswerte nicht; die Hilfe nennt dann einen
  // Weg ohne ihn.
  const byService = view.capture === 'serviceValues'
  // Wo Mietfuchs den Vergleich nach Nr. 4 (bei freien Schlüsseln auch Nr. 5) nicht rechnet: Heizkostenverteiler,
  // Werte des Ablesedienstes, freie Schlüssel oder ausgenommene Wärme (Durchsicht von #243, R-W1).
  const attaches = !self || (view.capture ?? 'heatMeter') !== 'heatMeter' || view.rules.exemptionScope === 'heat'
  // Durchsicht M2: Den Weg zum Vergleichswert nennt die Karte nur, wo Mietfuchs Nr. 4 selbst rechnet.
  const computesComparison = self && !attaches
  const set = (k: keyof InfoForm) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value })
  async function save() {
    const r = infoBody(form, !self || byService)
    if ('error' in r) return setError(r.error)
    const c = contractBody(contract)
    if ('error' in c) return setError(c.error)
    try {
      await api(withProperty(`/api/heating-plants/${plant.id}/periods/${view.period}/info`, propertyId), { method: 'PUT', body: JSON.stringify(r.body) })
      // Der Verbrauchervertrag gilt wie die Angaben zu § 11 ab dieser Heizperiode; gespeichert wird er nur, wenn er
      // sich gegenüber dem geltenden ändert, damit eine geerbte Antwort nicht still zur eigenen wird.
      if (c.body.consumerContract !== view.rules.consumerContract) {
        await api(withProperty(`/api/heating-plants/${plant.id}/periods/${view.period}/rules`, propertyId), { method: 'PUT', body: JSON.stringify(c.body) })
      }
      setError('')
      markSaved()
      toast('Angaben gespeichert.')
      onChanged()
    } catch (e) {
      setError(errorText(e))
    }
  }
  const fromContract = inheritedText(view.rules.fromPeriod.consumerContract, view.period)
  return (
    <Card title={<Term id="billingInfo">Angaben zur Abrechnung (§ 6a)</Term>} level={3} className="no-print">
      <ErrorSummary errors={errors} />
      <p className="muted">
        Mietfuchs druckt die Informationen nach § 6a HeizkostenV mit der Abrechnung; was fehlt, nennt sie mit der Kürzung der Mieter.{' '}
        <InfoTip label="Woher kommen die Angaben?">
          Energieträger und Kontaktadressen kennt Mietfuchs selbst, die Entgelte der Erfassung aus den Positionen mit dem Teil
          „Messdienst, Ablesung, Geräte“.
        </InfoTip>
      </p>
      {/* Breit genug für den Platzhalter (Durchsicht von #243, R-K11; #346 Schritt 7b) */}
      <label className="field width-full">
        <span>Steuern, Abgaben und Zölle laut Rechnung des Versorgers</span>
        <input value={form.taxes} disabled={view.closed} onChange={set('taxes')} placeholder="z. B. Energiesteuer 312,00 €, USt. 19 %" />
      </label>
      <p className="muted">Übernehmen Sie, was die Rechnung des Versorgers dazu ausweist; die Angabe erscheint so auf der Abrechnung.</p>
      {plant.energy === 'districtHeating' && (
        <>
          <div className="row">
            <label className="field">
              <span>Treibhausgasemissionen laut Versorger (g CO₂-Äquivalent je kWh)</span>
              <input inputMode="decimal" value={form.ghg} disabled={view.closed} onChange={set('ghg')} />
            </label>
            <label className="field">
              <span>Primärenergiefaktor des Netzes</span>
              <input inputMode="decimal" value={form.pef} disabled={view.closed} onChange={set('pef')} />
            </label>
          </div>
          <p className="muted">Beide Werte nennt der Fernwärmeversorger. Die jährliche Menge rechnet Mietfuchs aus den Kilowattstunden Ihrer Lieferungen.</p>
        </>
      )}
      {self && (
        <>
          <div className="row">
            <label className="field">
              <span>Vergleichswert eines Durchschnittsnutzers (kWh je m² Wohnfläche)</span>
              <input inputMode="decimal" value={form.reference} disabled={view.closed} onChange={set('reference')} />
            </label>
            <label className="field width-full">
              <span>Quelle des Vergleichswerts</span>
              <input value={form.referenceSource} disabled={view.closed} onChange={set('referenceSource')} placeholder={byService ? REFERENCE_SOURCE_PLACEHOLDER_SERVICE : REFERENCE_SOURCE_PLACEHOLDER} />
            </label>
          </div>
          <p className="muted">{byService ? REFERENCE_HELP_SERVICE : computesComparison ? REFERENCE_HELP : REFERENCE_HELP_NOT_COMPUTED}</p>
          {computesComparison && (
            <details className="extra-details">
              <summary>{REFERENCE_WAY_TITLE}</summary>
              {REFERENCE_WAY.map((line) => <p key={line} className="muted">{line}</p>)}
            </details>
          )}
          <div className="row">
            <label className="field">
              <span><Term id="climateFactor">Klimafaktor</Term> dieser Heizperiode</span>
              <input inputMode="decimal" value={form.climateFactor} disabled={view.closed} onChange={set('climateFactor')} />
            </label>
            <label className="field">
              <span>Klimafaktor der vorigen Heizperiode</span>
              <input inputMode="decimal" value={form.climateFactorPrev} disabled={view.closed} onChange={set('climateFactorPrev')} />
            </label>
            <label className="field width-full">
              <span>Quelle der Klimafaktoren</span>
              <input value={form.climateSource} disabled={view.closed} onChange={set('climateSource')} placeholder="z. B. Deutscher Wetterdienst, Klimafaktoren" />
            </label>
          </div>
          <p className="muted">{dwdHint(view.info.postalCode, view.from, view.to)} Ist der Faktor der vorigen Heizperiode schon in der Karte der vorigen Heizperiode eingetragen, lassen Sie das Feld leer.</p>
        </>
      )}
      {attaches && (
        <>
          <label className="field width-full">
            <span>Der Vergleich des Ablesedienstes liegt der Abrechnung bei: Quelle</span>
            <input value={form.comparisonSource} disabled={view.closed} onChange={set('comparisonSource')} placeholder="z. B. Anlage zur Abrechnung" />
          </label>
          <p className="muted">
            {self && view.capture === 'serviceValues'
              ? 'Mit Werten des Ablesedienstes rechnet Mietfuchs die Vergleiche mit einem Durchschnittsnutzer (Nr. 4) und mit dem vorhergehenden Abrechnungszeitraum (Nr. 5) nicht.'
              : self
              ? 'Mit Heizkostenverteilern oder für das Warmwasser allein rechnet Mietfuchs den Vergleich mit einem Durchschnittsnutzer (Nr. 4) nicht.'
              : 'Bei freien Schlüsseln rechnet Mietfuchs die Vergleiche mit einem Durchschnittsnutzer (Nr. 4) und mit dem vorhergehenden Abrechnungszeitraum (Nr. 5) nicht.'}
            {' '}Legt Ihr Ablesedienst einen solchen Vergleich bei, nennen Sie ihn hier; dann gilt die Angabe als zugänglich gemacht, und die Abrechnung nennt ihn mit dieser Quelle.
          </p>
        </>
      )}
      <label className="field">
        <span>Ist Ihr Mietvertrag ein Verbrauchervertrag?</span>
        <select value={contract.contract} disabled={view.closed} onChange={(e) => setContract({ ...contract, contract: e.target.value as ContractForm['contract'] })}>
          {CONTRACT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </label>
      {contract.contract === 'yes' && (
        <label className="field">
          <span>Information zur Streitbeilegung nach dem Verbraucherstreitbeilegungsgesetz</span>
          <input value={contract.disputeText} disabled={view.closed} onChange={(e) => setContract({ ...contract, disputeText: e.target.value })} />
        </label>
      )}
      <p className="muted">
        {CONTRACT_HELP}{fromContract ? ` ${fromContract}` : ''}
      </p>
      {!view.closed && (
        <div className="row">
          <button className="btn" onClick={() => void save()}>Speichern<span className="sr-only">: Angaben zur Abrechnung</span></button>
        </div>
      )}
    </Card>
  )
}
