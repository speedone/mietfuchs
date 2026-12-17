// Die Karte „CO₂-Kosten“ einer Heizperiode (Heizung PR 6, Entwurf 11.3). Die Logik steht in
// co2Form.ts; hier wird nur gezeigt und gespeichert.
import Card from '../components/Card'
import { useId, useState, type ReactNode } from 'react'
import DisclosureButton from './DisclosureButton'
import { api, errorText } from '../api'
import { useConfirm, useToast } from './feedback'
import Term from './Term'
import { useOpenWhenDiffers } from '../useDraft'
import { CO2_ANSWER_OPTIONS, CO2_EMISSIONS_FIELD, CO2_ENCLOSED_JOINT, CO2_ENTRY_OPTIONS, CO2_ENTRY_QUESTION, CO2_EXAMPLE, CO2_NOT_A_SIGN, CO2_QUESTION, co2AnswerLabel, co2Body, co2EnclosedHelp, co2FormGaps, co2EntryLabel, co2Labels, co2ToForm, includesWaterNote, isEnclosed, probeLine, probeQuestion, showsEntry, type Co2Form } from '../co2Form'
import { andList } from '../../../shared/wording.ts'
import type { HeatingPeriodView, Tenancy } from '../types'
import { ErrorSummary, useFormError } from './ErrorSummary'
import { NoticeBox } from './Notice'
import { useOptionalProperty, withProperty } from '../property'

type TextKey = 'usersTotal' | 'vacancyTotal' | 'kgPerM2' | 'emissionsKg' | 'serviceArea' | 'landlordPercent' | 'totalCo2' | 'landlordCo2' | 'selfLandlord' | 'unitsCount' | 'fuelGross' | 'fuelNet'

// `hasSelfUsed` (Laienprobe B22): Nur wenn eine Wohnung des Objekts selbst bewohnt ist, gibt es das
// Feld für ihren CO₂-Anteil; im ganz vermieteten Haus hielt man es sonst für den eigenen Anteil.
// `homeowners` (Abdeckung V14): Bei einer Eigentumswohnung rechnet die Gemeinschaft ab; gefragt ist der eigene Anteil.
// `offersEnclosed` (#704, Durchsicht S11): Ohne CO₂-Kosten (Pellets, Holz, Wärmepumpe) gibt es die Wahl „liegt bei“ nicht.
// `joint` (Durchsicht S2): Im selben Gebäude oder in derselben Linie heizt eine weitere Anlage; bei „liegt bei“ fragt die
// Karte dann nach dem Ausstoß dieser Anlage, den die gemeinsame Einstufung braucht.
export default function Co2Card({ view, tenancies, unitsCount, hasSelfUsed = false, homeowners = false, offersEnclosed = true, joint = false, onSaved }: { view: HeatingPeriodView; tenancies: Tenancy[]; unitsCount: number; hasSelfUsed?: boolean; homeowners?: boolean; offersEnclosed?: boolean; joint?: boolean; onSaved: () => void }) {
  const propertyId = useOptionalProperty()?.property?.id
  const ctx = { items: view.items, unitsCount, homeowners, offersEnclosed, joint }
  const labels = co2Labels(homeowners)
  const [form, setForm] = useState<Co2Form>(() => co2ToForm(view.co2, ctx))
  // Fehler als Sammelmeldung oben in der Karte (#346, Schritt 3)
  const errors = useFormError()
  const setError = errors.set
  const [busy, setBusy] = useState(false)
  // Eine ungespeicherte Eingabe zählt als offenes Formular (#346, 7a), verglichen mit dem gespeicherten Stand.
  const markSaved = useOpenWhenDiffers(form, co2ToForm(view.co2, ctx))
  const toast = useToast()
  const confirm = useConfirm()
  const set = <K extends keyof Co2Form>(key: K, value: Co2Form[K]) => setForm((f) => ({ ...f, [key]: value }))
  const probe = probeLine(form, ctx)
  const waterNote = includesWaterNote(form, ctx)
  const serviceItems = view.items.filter((i) => i.key === 'amounts')
  const billed = tenancies.filter((t) => serviceItems.some((i) => (i.tenancyAmounts?.[t.id] ?? 0) > 0))
  const enclosed = isEnclosed(form)
  const enclosedHelp = co2EnclosedHelp(homeowners)
  const [moreOpen, setMoreOpen] = useState(false)
  const moreId = useId()
  const service = (form.answer === 'deducted' || form.answer === 'shown') && !enclosed
  const gaps = service ? co2FormGaps(form, view.co2?.areaM2 ?? null) : []
  const url = withProperty(`/api/heating-plants/${view.plantId}/periods/${view.period}/co2`, propertyId)

  async function save() {
    const r = co2Body(form, ctx)
    if ('error' in r) {
      setError(r.error)
      return
    }
    // Laienprobe B20: Geht die Probe nicht auf, wird nicht still gespeichert.
    if (probe && !probe.ok) {
      const ok = await confirm({
        title: 'Die Probe geht nicht auf',
        message: probeQuestion(probe.text, 'Prüfen Sie den Betrag der Position und Ihre Antwort auf die Frage nach der Abzugszeile.'),
        confirmLabel: 'Trotzdem speichern',
      })
      if (!ok) return
    }
    setBusy(true)
    try {
      await api(url, { method: 'PUT', body: JSON.stringify(r.body) })
      setError('')
      markSaved()
      toast('CO₂-Angaben gespeichert.')
      onSaved()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    const ok = await confirm({
      title: 'CO₂-Angaben entfernen?',
      message: 'Die Abrechnung rechnet diese Heizperiode dann wieder ohne CO₂-Aufteilung.',
      confirmLabel: 'Entfernen',
      danger: true,
    })
    if (!ok) return
    try {
      await api(url, { method: 'DELETE' })
      toast('CO₂-Angaben entfernt.')
      onSaved()
    } catch (e) {
      setError(errorText(e))
    }
  }

  // Sichtprüfung S5/E38: Ein Fachbegriff steht als Wort in der Beschriftung, nicht als zweite Zeile dahinter.
  const text = (key: TextKey, label: ReactNode) => (
    <label className="field">
      <span>{label}</span>
      <input value={form[key]} inputMode="decimal" disabled={view.closed} onChange={(e) => set(key, e.target.value)} />
    </label>
  )

  return (
    <Card title={<Term id="co2Split">CO₂-Kosten</Term>} level={3}>
      <ErrorSummary errors={errors} />
      {view.closed && <p className="muted">Diese Heizperiode ist abgeschlossen; die Angaben lassen sich nicht mehr ändern.</p>}
      <label className="field">
        {CO2_QUESTION}
        <select
          aria-label="Abzugszeile"
          value={form.answer}
          disabled={view.closed}
          onChange={(e) => set('answer', CO2_ANSWER_OPTIONS.find((o) => o.value === e.target.value)?.value ?? '')}
        >
          {CO2_ANSWER_OPTIONS.map((o) => <option key={o.value} value={o.value}>{co2AnswerLabel(o, homeowners)}</option>)}
        </select>
      </label>
      <p className="muted">{CO2_EXAMPLE} · <Term id="co2Deducted">Was ist die Abzugszeile?</Term></p>
      <p className="muted">{CO2_NOT_A_SIGN}</p>
      {form.answer === 'unsplit' && (
        <NoticeBox level="warning" action={<>Ohne Aufteilung darf jeder Mieter seinen Anteil an den Heizkosten kürzen; die Abrechnung nennt die Beträge. Bitten Sie {homeowners ? 'die Verwaltung der Gemeinschaft' : 'den Messdienst'} um eine Abrechnung mit CO₂-Aufteilung.</>} />
      )}
      {/* #704 (Durchsicht M1): Nur nach „Ja“ die zweite Wahl, eintragen oder nicht eintragen, weil die Abrechnung beiliegt. */}
      {showsEntry(form, ctx) && (
        <label className="field">
          {CO2_ENTRY_QUESTION}
          <select
            aria-label="CO₂-Angaben eintragen"
            value={form.entry}
            disabled={view.closed}
            onChange={(e) => set('entry', CO2_ENTRY_OPTIONS.find((o) => o.value === e.target.value)?.value ?? 'enter')}
          >
            {CO2_ENTRY_OPTIONS.map((o) => <option key={o.value} value={o.value}>{co2EntryLabel(o, homeowners)}</option>)}
          </select>
        </label>
      )}
      {enclosed && (
        <>
          {/* Sichtprüfung vor 0.19: offen nur Voraussetzung und Wirkung, Rechts- und Steuertext unter „Mehr dazu“ (S33) */}
          <p className="muted">{enclosedHelp.short}</p>
          <DisclosureButton open={moreOpen} onToggle={() => setMoreOpen((o) => !o)} closedLabel="Mehr dazu" openLabel="Weniger" controls={moreId} className="btn ghost small" />
          <div id={moreId} hidden={!moreOpen}>
            {enclosedHelp.more.map((t) => <p key={t} className="muted">{t}</p>)}
          </div>
          {joint && (
            <>
              <div className="row">{text('emissionsKg', CO2_EMISSIONS_FIELD)}</div>
              <small className="muted">{CO2_ENCLOSED_JOINT}</small>
            </>
          )}
        </>
      )}
      {waterNote && <NoticeBox level="warning" action={waterNote} />}
      {service && (
        <>
          {/* Sichtprüfung E38: der Hilfetext unmittelbar unter seinem Feld, das Kästchen neben seiner Beschriftung */}
          <div className="row">
            {form.usersTotalApprox ? text('vacancyTotal', 'Beträge leerer oder nicht eingetragener Einheiten (€)') : text('usersTotal', labels.usersTotal)}
            <label className="field checkline">
              <span>
                <input type="checkbox" checked={form.usersTotalApprox} disabled={view.closed} onChange={(e) => set('usersTotalApprox', e.target.checked)} />
                Ich finde diese Zeile nicht
              </span>
            </label>
          </div>
          {!form.usersTotalApprox && (
            <small className="muted">{labels.usersTotalHelp}</small>
          )}
          <div className="row">
            {text('unitsCount', labels.unitsCount)}
          </div>
          <small className="muted">
            {(homeowners || !view.co2) && labels.unitsHelp}
            <Term id="serviceUnits">Was ist eine Nutzeinheit?</Term>
          </small>
          <div className="row">
            {text('kgPerM2', <>CO₂-Ausstoß je m² und Jahr (kg) für die <Term id="co2Stage">Einstufung</Term></>)}
            {text('emissionsKg', CO2_EMISSIONS_FIELD)}
            {text('serviceArea', <><Term id="co2Area">Wohnfläche</Term> laut Abrechnung (m²)</>)}
            {text('landlordPercent', 'Anteil des Vermieters (%)')}
            {text('totalCo2', 'CO₂-Kosten insgesamt (€)')}
            {text('landlordCo2', labels.landlordCo2)}
            {form.answer === 'deducted' && (hasSelfUsed || form.selfLandlord.trim() !== '') && text('selfLandlord', 'davon für Ihre selbst bewohnte Wohnung')}
          </div>
          {/* Laienprobe B21: die Berechnungsgrundlagen der Einstufung (§ 7 Abs. 3 CO2KostAufG). #761: dieselbe Regel wie der
              Hinweis der Abrechnung (`co2FormGaps`); vorher nannte die Karte nur Ausstoß und Fläche als Mindestangaben. */}
          {gaps.length > 0 && (
            <NoticeBox level="warning" action={<>
              Für den Ausweis in der Abrechnung fehlen noch {andList(gaps)}, wie auf der CO₂-Seite der Abrechnung angegeben.
              Die Abrechnung muss den Anteil der Mieter, die Einstufung und ihre Berechnungsgrundlagen nennen,
              sonst darf jeder Mieter seinen Anteil an den Heizkosten kürzen (§ 7 Abs. 3 und 4 CO2KostAufG). Ob ein Gericht weitere Angaben
              verlangt, ist nicht entschieden; legen Sie deshalb {homeowners ? 'die Einzelabrechnung (Heizung) Ihrer Wohnung' : 'die Abrechnung des Messdienstes'} bei.
            </>} />
          )}
          {serviceItems.length > 1 && (
            <label className="field">
              Position mit dem CO₂-Anteil
              <select value={form.costItemId} disabled={view.closed} onChange={(e) => set('costItemId', e.target.value)}>
                <option value="">die größte Position</option>
                {serviceItems.map((i) => <option key={i.id} value={i.id}>{i.description}</option>)}
              </select>
            </label>
          )}
          {billed.length > 0 && (
            <div className="field-group">
              <div className="field-group-label">vom Vermieter übernommen, je Mieter</div>
              {/* Laienprobe B23: Ohne Angabe druckt Mietfuchs eine Näherung; maßgeblich ist der Messdienst. */}
              <p className="muted">
                Nennt die Einzelabrechnung eines Mieters einen Betrag „vom Vermieter übernommen“, tragen Sie ihn hier ein. Ohne Angabe
                rechnet Mietfuchs ihn näherungsweise nach dem Anteil an den Heizkosten, und der Ausdruck verweist auf die Einzelabrechnung
                {homeowners ? ' (Heizung) Ihrer Wohnung' : ' des Messdienstes'}; deren Betrag ist maßgeblich.
              </p>
              {billed.map((t) => (
                <label className="field" key={t.id}>
                  {t.tenantName}
                  <input value={form.reliefs[t.id] ?? ''} inputMode="decimal" disabled={view.closed} onChange={(e) => set('reliefs', { ...form.reliefs, [t.id]: e.target.value })} />
                </label>
              ))}
            </div>
          )}
          <details className="extra-details">
            <summary>Weitere Angaben</summary>
            <div className="row">
              {text('fuelGross', 'Brennstoffkosten laut Abrechnung (vor Abzug)')}
              {text('fuelNet', 'davon verteilt')}
            </div>
          </details>
          {probe && <div className={probe.ok ? 'hint' : 'error'}>Probe: {probe.text}</div>}
        </>
      )}
      {!view.closed && (
        <div className="row">
          <button className="btn" disabled={busy} onClick={() => void save()}>Speichern<span className="sr-only">{': CO₂-Angaben'}</span></button>
          {view.co2 && <button className="btn ghost danger-ghost ml-auto" onClick={() => void remove()}>CO₂-Angaben entfernen …</button>}
        </div>
      )}
    </Card>
  )
}
