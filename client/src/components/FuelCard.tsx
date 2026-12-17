// Die Karte „Lieferungen“ einer Heizperiode (Heizung PR 7, Entwurf 3.2, 5.4, 11.4): die Rechnungen des
// Versorgers, die in dieser Heizperiode enden, und bei freien Schlüsseln die Verknüpfung der Positionen.
// Mietfuchs teilt jede Rechnung auf die Heizperioden auf; die Abrechnung zeigt, wie.
import { useOptionalProperty, withProperty } from '../property'
import Card from '../components/Card'
import { useRef, useState } from 'react'
import { api, errorText, fmtEuro } from '../api'
import { useConfirm, useToast } from './feedback'
import Term from './Term'
import DraftActions from './DraftActions'
import { useDraft } from '../useDraft'
import { asksCo2Facts, fuelRequiredProblems, STOCK_BIO_ONLY_ZERO, GAS_BASIS_LABEL, GAS_BASIS_MISSING, gasBasisMissing, defaultGrade, deliveryLine, deliveryOptions, deliveryUnitId, emptyFuelForm, fuelBody, fuelToForm, GAS_BASIS_OPTIONS, gradeOptions, METERED_QUANTITY_OPTIONS, STOCK_QUANTITY_OPTIONS, stockFuelBody, unitWordFor, type FuelField, type FuelForm, type FuelPartForm } from '../fuelForm'
import { aiRequest, progressText, type AiProgress } from '../aiRequest'
import { asStored, heatingUpload, STORED_NOT_EVALUATED, storeReceipt } from '../aiUpload'
import { failureOf } from '../aiFailure'
import { KeptReceipt } from './KeptReceipt'
import { fuelChecks, fuelFormFromExtraction } from '../fuelImport'
import { CREDIT_ANSWERS, CREDIT_QUESTION, creditAction, creditOnlyOf, creditTargetOptions, emptyReassignForm, PAYMENT_GUIDE, reassignBody, RETURNED_HINT, RETURNED_QUESTION, STANDALONE_DONE, type CreditAnswer, type ReassignForm } from '../fuelCredit'
import { isStockEnergy } from '../../../shared/fuelStock.ts'
import { billingEnergy } from '../../../shared/heatDelivery.ts'
import { startYearOf } from '../../../shared/period.ts'
import { deliveryLinkedText } from '../../../shared/fuelDelivery.ts'
import type { AiFailure, FuelDelivery, FuelExtractResult, HeatingEnergy, HeatingMethod, HeatingPeriodView, HeatingPlant, Unit } from '../types'
import { ErrorSummary, useFormError } from './ErrorSummary'
import Drawer from './Drawer'
import { useSaving } from '../useSaving'
import Field from './Field'
import { NoticeBox } from './Notice'

type TextKey = Exclude<keyof FuelForm, 'usedByService' | 'quantityUnit' | 'unitId' | 'gasBasis' | 'grade' | 'parts'>

// Die Spalten einer Teilmenge laut Rechnung (Heizung PR 20).
const PART_FIELDS: readonly { key: keyof FuelPartForm; label: string }[] = [
  { key: 'from', label: 'von' }, { key: 'to', label: 'bis' }, { key: 'energyKwh', label: 'kWh' }, { key: 'amount', label: 'Betrag' },
  { key: 'fixed', label: 'davon fest' }, { key: 'emissionsKg', label: 'kg CO₂' }, { key: 'co2Cost', label: 'CO₂-Kosten' },
]
const EMPTY_PART: FuelPartForm = { from: '', to: '', energyKwh: '', amount: '', fixed: '', emissionsKg: '', co2Cost: '' }

export default function FuelCard({ plant, view, deliveries, allDeliveries, allItems, units = [], findings = {}, onSaved, onOpenAiSettings }: {
  plant: { id: string; method: HeatingMethod; energy?: HeatingEnergy } & Partial<Pick<HeatingPlant, 'supply' | 'units' | 'contracting' | 'heatGeneration' | 'gmodg43InstalledOn' | 'propertyId'>>
  view: HeatingPeriodView
  deliveries: FuelDelivery[]
  // #251: Alle Lieferungen der Anlage und alle Positionen mit Lieferung, für die Gutschrift ohne Rechnung (ihre Summe und
  // die Lieferung, die sie berichtigt, kann in einer anderen Heizperiode stehen). Fehlen sie, gelten die dieser.
  allDeliveries?: readonly FuelDelivery[]
  allItems?: readonly { fuelDeliveryId?: string | null; amountCents: number }[]
  // Die Wohnungen des Objekts, für die Rechnung einer Etagenheizung (Heizung PR 9).
  units?: readonly Pick<Unit, 'id' | 'name'>[]
  // Die Befunde der CO₂-Prüfung je Lieferung (Heizung PR 17, Durchsicht von #246, R-K7), aus dem Blatt für
  // den Messdienst, also aus derselben Prüfung wie die Abrechnung.
  findings?: Readonly<Record<string, readonly string[]>>
  onSaved: () => void
  // Fehler mit Ausweg (#487): die KI-Einstellungen öffnen
  onOpenAiSettings?: () => void
}) {
  const propertyId = useOptionalProperty()?.property?.id
  // Die Lieferung im Seitenfenster (#346 Schritt 7): 'neu' oder die Kennung der Lieferung, `null` ohne Fenster.
  const [editing, setEditing] = useState<string | null>(null)
  // Ein Formular mit dem Vorschlag der KI gilt schon beim Öffnen als geändert gegenüber dem leeren Formular
  // (`changedFrom`, Durchsicht S2): Seiten-, Objekt- und Zeitraumwechsel wie Esc, ✕ und Klick daneben fragen, bevor die
  // gelesene Rechnung verloren geht. Ein von Hand geöffnetes zählt erst mit der ersten Eingabe.
  const [fromAi, setFromAi] = useState(false)
  const [form, setForm] = useState<FuelForm>(emptyFuelForm)
  // Fehler der Karte (Entfernen, Gutschrift, Auslesen) als Sammelmeldung oben in der Karte (#346, Schritt 3)
  const errors = useFormError()
  const setError = errors.set
  // Fehler des Formulars im Fuß des Seitenfensters, je mit Feld (#346, Schritt 7)
  const formErrors = useFormError<FuelField>()
  // Heizung PR 20: die Prüfungen einer mit der KI gelesenen Rechnung und der Fortschritt beim Lesen.
  const [checks, setChecks] = useState<string[]>([])
  const [reading, setReading] = useState<AiProgress | null | 'start'>(null)
  // Fehler mit Ausweg (#487): Die KI ist gescheitert, die Rechnung ist gespeichert (Eingang). Die Datei bleibt für einen neuen
  // Versuch im Browser, an den Server geht dann nur ihr Name.
  // „Von Hand erfassen“ lässt ihn stehen: Wer das Fenster ohne Speichern schließt, hat den Ausweg wieder vor sich; erst
  // eine angelegte Lieferung erledigt ihn (Durchsicht #487).
  const [kept, setKept] = useState<{ failure: AiFailure; file: File } | null>(null)
  // #690: gespeichert, aber nicht ausgewertet, ohne Grund vom Server (Verbindung weg); die Datei bleibt für einen
  // neuen Versuch, der den gespeicherten Beleg nennt.
  const [storedOnly, setStoredOnly] = useState<{ file: File; name: string } | null>(null)
  // Der Bereich des Auslesens behält den Fokus nach „Erneut versuchen“, sonst fiele er auf body (Durchsicht #487)
  const aiArea = useRef<HTMLDivElement>(null)
  // #251: die offene Frage zu einer Gutschrift ohne Rechnung.
  const [credit, setCredit] = useState<{ id: string; answer: CreditAnswer } | null>(null)
  const [reassign, setReassign] = useState<ReassignForm>(emptyReassignForm)
  const toast = useToast()
  // Kein doppeltes Speichern (Durchsicht S1): `busy` an Fenster und Knopf, ein zweiter Aufruf fällt weg.
  const saving = useSaving()
  const confirm = useConfirm()
  const service = plant.method === 'service'
  // Heizöl, Flüssiggas, Pellets, Holz und Kohle (Heizung PR 8): Lieferdatum und Menge für den Vorrat.
  // Heizung PR 16: nach der Energie der Abrechnung; bei Contracting sind Lieferungen Wärmerechnungen.
  const energy = plant.energy === undefined ? undefined : billingEnergy({ energy: plant.energy, contracting: plant.contracting })
  const stock = energy !== undefined && isStockEnergy(energy)
  // Heizung PR 18: Netzentgelte und Biobrennstoff nur bei einer Heizung nach § 43 Abs. 1 GModG; Netzentgelte nur bei
  // der Belieferung mit Gas, bei Contracting nach dem Brennstoff des Lieferanten (`plant.energy`).
  const halfSplit = (plant.gmodg43InstalledOn ?? null) !== null
  const gasDelivered = plant.energy === 'gas'
  const set = <K extends keyof FuelForm>(key: K, value: FuelForm[K]) => setForm((f) => ({ ...f, [key]: value }))
  const options = deliveryOptions(deliveries)
  // Beim Vorrat (Durchsicht von #237, M5): der Betrag aus den verknüpften Positionen dieser Heizperiode.
  const linkedText = (id: string): string => {
    const linked = view.items.filter((i) => i.fuelDeliveryId === id)
    return linked.length === 0 ? 'noch keine Position verknüpft' : `Betrag laut Position ${fmtEuro(linked.reduce((a, i) => a + i.amountCents, 0))}`
  }

  function open(d: FuelDelivery | null) {
    // Heizung PR 11: Die Zeile der Heizwerttabelle ist nur vorbelegt, wo es genau eine gibt.
    setForm(d ? fuelToForm(d) : { ...emptyFuelForm(), grade: energy ? defaultGrade(energy) : '' })
    setEditing(d ? d.id : 'neu')
    setFromAi(false)
    setChecks([])
    setError('')
    formErrors.clear()
  }

  function close() {
    setEditing(null)
    setFromAi(false)
    formErrors.clear()
  }

  // Heizung PR 20 (#103): Die KI liest die Rechnung, das Formular einer neuen Lieferung ist damit vorbelegt;
  // gespeichert wird erst mit „Anlegen“. Der Beleg liegt mit Objekt und Jahr im Eingang.
  async function readInvoice(file: File, stored?: string) {
    setReading('start')
    setError('')
    setKept(null)
    setStoredOnly(null)
    // #690: erst speichern, dann auswerten. Was danach scheitert, kostet nur die Auswertung.
    let name = stored ?? null
    try {
      const placement = plant.propertyId ? { propertyId: plant.propertyId, year: startYearOf(view.period) } : null
      name ??= await storeReceipt(file, placement)
      const fd = asStored(await heatingUpload(file, placement), name)
      const r = await aiRequest<FuelExtractResult>(withProperty(`/api/heating-plants/${plant.id}/fuel-invoice`, propertyId), fd, { onProgress: setReading })
      // Durchsicht S1: nur vorbelegen, was die Karte unten zeigt (CO₂-Felder, Bezug der kWh bei Gas).
      const co2 = plant.energy === undefined || asksCo2Facts({ energy: plant.energy, contracting: plant.contracting, heatGeneration: plant.heatGeneration ?? null })
      const place = { method: plant.method, stock, halfSplit, co2, gas: !stock && energy === 'gas' }
      setForm(fuelFormFromExtraction(r.extraction, { ...emptyFuelForm(), grade: energy ? defaultGrade(energy) : '' }, place))
      setChecks(fuelChecks(r.extraction, place))
      formErrors.clear()
      setEditing('neu')
      setFromAi(true)
    } catch (e) {
      const failure = failureOf(e)
      if (failure) setKept({ failure, file })
      else {
        setError(errorText(e))
        if (name !== null) setStoredOnly({ file, name })
      }
    } finally {
      setReading(null)
    }
  }

  async function save() {
    // Erst die Pflichtangaben, alle auf einmal am Feld (#346 Schritt 7); danach die Prüfung des Rumpfs wie bisher.
    const missing = fuelRequiredProblems(form, { stock, perUnit: plant.supply === 'perUnit' })
    if (missing.length > 0) {
      formErrors.report(missing)
      return
    }
    const unit = deliveryUnitId(form, { supply: plant.supply ?? 'central' })
    if ('error' in unit) {
      formErrors.show(unit.error)
      return
    }
    const r = stock ? stockFuelBody(form, plant.method, { halfSplit }) : fuelBody(form, plant.method, { halfSplit })
    if ('error' in r) {
      formErrors.show(r.error)
      return
    }
    // Die Wohnung nur bei einer Etagenheizung; sonst bleibt der Rumpf, wie er war.
    const body = plant.supply === 'perUnit' ? { ...r.body, unitId: unit.unitId } : r.body
    try {
      if (editing === 'neu') await api(withProperty(`/api/heating-plants/${plant.id}/deliveries`, propertyId), { method: 'POST', body: JSON.stringify(body) })
      else await api(withProperty(`/api/fuel-deliveries/${editing}`, propertyId), { method: 'PUT', body: JSON.stringify(body) })
      const created = editing === 'neu'
      if (created) { setKept(null); setStoredOnly(null) }
      close()
      setError('')
      toast(created ? 'Lieferung angelegt.' : 'Lieferung gespeichert.')
      onSaved()
    } catch (e) {
      // Lehnt der Server ab, bleibt das Fenster offen und zeigt seinen Satz (#146).
      formErrors.show(errorText(e))
    }
  }

  async function remove(d: FuelDelivery) {
    // #757 Punkt 2: Hängt eine Position an der Lieferung, lehnt der Server ab (Fremdschlüssel RESTRICT). Die Karte sagt
    // denselben Satz gleich, statt erst zu fragen; gezählt über alle Positionen mit Lieferung, auch anderer Zeiträume.
    // Im Fenster ist der Knopf dann gesperrt und nennt den Grund (`linkedReason`); die Abfrage hier bleibt als Sicherung
    if (linkedReason(d) !== null) return
    const ok = await confirm({
      title: 'Lieferung löschen?',
      message: d.estimated ? 'Die Schätzung entfällt; die Abrechnung rechnet ohne sie.' : 'Die Lieferung entfällt; an ihr hängt keine Position.',
      confirmLabel: 'Löschen',
      danger: true,
    })
    if (!ok) return
    try {
      await api(withProperty(`/api/fuel-deliveries/${d.id}`, propertyId), { method: 'DELETE' })
      close()
      toast('Lieferung gelöscht.')
      onSaved()
    } catch (e) {
      // Gelöscht wird im Fenster „Lieferung bearbeiten“ (#991): der Fehler in dessen Sammelmeldung
      formErrors.show(errorText(e))
    }
  }
  function linkedReason(d: FuelDelivery): string | null {
    const linked = (allItems ?? view.items).filter((i) => i.fuelDeliveryId === d.id).length
    return linked > 0 ? deliveryLinkedText(d.label, linked) : null
  }


  const itemsForCredit = allItems ?? view.items
  const credits = new Map(creditOnlyOf(deliveries, itemsForCredit).map((c) => [c.delivery.id, c.cents]))

  async function answer(d: FuelDelivery, value: CreditAnswer) {
    setCredit({ id: d.id, answer: value })
    setReassign(emptyReassignForm())
    setError('')
    const action = creditAction(value, d)
    if (action.kind !== 'save') return
    try {
      await api(withProperty(action.url, propertyId), { method: 'PUT', body: JSON.stringify(action.body) })
      toast('Angabe gespeichert.')
      setCredit(null)
      onSaved()
    } catch (e) {
      setError(errorText(e))
    }
  }

  async function assign(d: FuelDelivery) {
    const r = reassignBody(reassign)
    if ('error' in r) {
      setError(r.error)
      return
    }
    try {
      const result = await api<{ sourceEmpty: boolean }>(withProperty(`/api/fuel-deliveries/${d.id}/reassign-credit`, propertyId), { method: 'POST', body: JSON.stringify(r.body) })
      setCredit(null)
      setError('')
      toast('Gutschrift zugeordnet.')
      if (result?.sourceEmpty) {
        const ok = await confirm({
          title: 'Leere Lieferung entfernen?',
          message: `An der Lieferung „${d.label || 'Lieferung'}“ hängt keine Position mehr.`,
          confirmLabel: 'Entfernen',
          defaultChoice: 'cancel',
        })
        if (ok) await api(withProperty(`/api/fuel-deliveries/${d.id}`, propertyId), { method: 'DELETE' })
      }
      onSaved()
    } catch (e) {
      setError(errorText(e))
    }
  }

  const creditBlock = (d: FuelDelivery, cents: number) => {
    const name = `„${d.label || 'Lieferung'}“`
    const open = credit?.id === d.id ? credit.answer : null
    const targets = creditTargetOptions(d, allDeliveries ?? deliveries, itemsForCredit)
    return (
      <div className="field-group">
        <div className="field-group-label">
          Die Positionen ergeben zusammen {fmtEuro(cents)}: eine <Term id="fuelDelivery">Gutschrift ohne Rechnung</Term>. <strong>{CREDIT_QUESTION}</strong>
        </div>
        {d.creditNoteKind === 'standalone' && <p className="muted">{STANDALONE_DONE}</p>}
        <span className="row">
          {CREDIT_ANSWERS.map((a) => (
            <button key={a.value} className={open === a.value ? 'btn' : 'btn secondary'} onClick={() => void answer(d, a.value)}>{a.label}</button>
          ))}
        </span>
        {open === 'payment' && <NoticeBox level="hint" action={PAYMENT_GUIDE} />}
        {open === 'reassign' && (<>
          <label className="field">
            Lieferung, die die Gutschrift berichtigt
            <select aria-label={`Lieferung, die die Gutschrift ${name} berichtigt`} value={reassign.targetId} onChange={(e) => setReassign((f) => ({ ...f, targetId: targets.find((o) => o.value === e.target.value)?.value ?? '' }))}>
              {targets.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </label>
          <label className="checkline">
            <input type="checkbox" checked={reassign.returned} onChange={(e) => setReassign((f) => ({ ...f, returned: e.target.checked }))} />
            {RETURNED_QUESTION}
          </label>
          <small className="muted">{RETURNED_HINT}</small>
          {reassign.returned && (
            <div className="row">
              <label className="field">Menge der Rechnung, berichtigt<input aria-label="Menge der Rechnung, berichtigt" inputMode="decimal" value={reassign.quantity} onChange={(e) => setReassign((f) => ({ ...f, quantity: e.target.value }))} /></label>
              <label className="field">CO₂-Ausstoß, berichtigt (kg)<input aria-label="CO₂-Ausstoß, berichtigt (kg)" inputMode="decimal" value={reassign.emissionsKg} onChange={(e) => setReassign((f) => ({ ...f, emissionsKg: e.target.value }))} /></label>
              <label className="field">CO₂-Kosten, berichtigt<input aria-label="CO₂-Kosten, berichtigt" inputMode="decimal" value={reassign.co2Cost} onChange={(e) => setReassign((f) => ({ ...f, co2Cost: e.target.value }))} /></label>
            </div>
          )}
          <div className="row">
            <button className="btn" onClick={() => void assign(d)}>Zuordnen</button>
            <button className="btn secondary" onClick={() => setCredit(null)}>Abbrechen</button>
          </div>
        </>)}
      </div>
    )
  }

  // Ein Feld des Formulars; die Pflichtfelder mit Sternchen und Meldung am Feld (#346 Schritt 7).
  const isRequired = (key: TextKey): key is TextKey & FuelField => (stock ? key === 'deliveredAt' || key === 'quantity' : key === 'invoiceFrom' || key === 'invoiceTo')
  const text = (key: TextKey, label: string, mode: 'decimal' | 'text' = 'decimal') => (
    <Field label={label} required={isRequired(key)} {...(isRequired(key) ? formErrors.field(key) : {})}>
      <input value={form[key]} inputMode={mode === 'decimal' ? 'decimal' : undefined} type={key === 'invoiceFrom' || key === 'invoiceTo' || key === 'deliveredAt' || key === 'invoiceDate' ? 'date' : 'text'} onChange={(e) => set(key, e.target.value)} />
    </Field>
  )

  return (
    // Neues anlegen oben rechts im Kartenkopf (#346 Schritt 7b); das Auslesen mit der KI bleibt unter der Liste.
    <Card title={<Term id="accrualPrinciple">Lieferungen</Term>} level={3} aside={!view.closed && editing === null ? <button className="btn small secondary" onClick={() => open(null)}>+ Lieferung anlegen</button> : undefined}>
      <ErrorSummary errors={errors} />
      {stock ? (
        <p className="muted">
          Tragen Sie jede Lieferung mit Lieferdatum und Menge ein, wie auf der Rechnung. Was davon in dieser Heizperiode verbraucht wurde,
          ergibt die Karte „Vorrat“ aus Anfangs- und Endbestand (<Term id="fuelStock">Bestandsrechnung</Term>).
          {!service && ' Den Betrag nimmt Mietfuchs aus der verknüpften Kostenposition; ohne Verknüpfung geht die Bestandsrechnung nicht auf.'}
        </p>
      ) : (
        <p className="muted">
          Tragen Sie jede Rechnung Ihres Versorgers mit ihrem Rechnungszeitraum ein. Reicht sie über die Heizperiode hinaus, teilt Mietfuchs sie
          auf: nach einem Zählerstand zum Stichtag, nach Teilmengen der Rechnung oder nach <Term id="degreeDays">Gradtagen</Term>.
        </p>
      )}
      {plant.supply === 'perUnit' && (
        <p className="muted">
          Etagenheizung: Tragen Sie die Rechnung jeder Wohnung mit ihrer Wohnung ein. Nennt eine Sammelrechnung mehrere Zählpunkte, tragen
          Sie für jede Wohnung eine eigene Lieferung mit ihrem Teil ein. Beim Mieterwechsel teilt Mietfuchs die Rechnung der Wohnung nach
          Tagen auf die Mieter auf, nicht nach einem Zwischenstand des Gaszählers.
        </p>
      )}
      {deliveries.length === 0 && <p className="muted">{stock ? 'Noch keine Lieferung in dieser Heizperiode.' : 'Noch keine Lieferung, die in dieser Heizperiode endet.'}</p>}
      <ul className="plain">
        {deliveries.map((d) => (
          <li key={d.id}>
            <strong>{d.label || 'Lieferung'}</strong> {deliveryLine(d)}
            {stock && !service && <span className="muted"> · {linkedText(d.id)}</span>}
            {(findings[d.id] ?? []).map((f) => <NoticeBox key={f} level="hint" action={f} />)}
            {!view.closed && !service && credits.has(d.id) && creditBlock(d, credits.get(d.id) ?? 0)}
            {!view.closed && (
              <span className="row">
                <button className="btn small secondary" onClick={() => open(d)}>✎ Bearbeiten<span className="sr-only">{`: Lieferung ${d.label || ''}`}</span></button>
              </span>
            )}
          </li>
        ))}
      </ul>
      {!service && view.items.length > 0 && (
        <div className="field-group">
          <div className="field-group-label">Welche Position gehört zu welcher Rechnung? Abschläge, Schlussrechnung und Gutschrift einer Rechnung gehören zur selben Lieferung. Ohne Verknüpfung grenzt Mietfuchs nichts ab und verteilt die Position ganz in ihrem Zeitraum.</div>
          {view.items.map((i) => (
            <LinkRow key={i.id} item={i} options={options} closed={view.closed} onSaved={onSaved} />
          ))}
        </div>
      )}
      {editing !== null && (
        <Drawer
          // Eine andere Lieferung im offenen Fenster ist ein neues Formular (Durchsicht S3)
          key={editing}
          open
          title={editing === 'neu' ? 'Lieferung anlegen' : 'Lieferung bearbeiten'}
          subtitle={`Heizperiode ${view.label}`}
          width={560}
          onClose={close}
          onSubmit={() => void saving.run(save)}
          busy={saving.busy}
          value={form}
          changedFrom={fromAi ? { value: { ...emptyFuelForm(), grade: energy ? defaultGrade(energy) : '' } } : undefined}
          errors={formErrors}
          remove={(() => { const d = deliveries.find((x) => x.id === editing); return d ? { onRemove: () => void remove(d), reason: linkedReason(d) } : undefined })()}
          actions={<button className="btn" disabled={saving.busy} onClick={() => void saving.run(save)}>{editing === 'neu' ? 'Anlegen' : 'Speichern'}</button>}
        >
          {checks.length > 0 && <NoticeBox level="warning"><ul>{checks.map((c) => <li key={c}>{c}</li>)}</ul></NoticeBox>}
          {plant.supply === 'perUnit' && (
            <Field label="Wohnung" required {...formErrors.field('unitId')}>
              <select value={form.unitId} onChange={(e) => set('unitId', e.target.value)}>
                <option value="">Bitte wählen</option>
                {units.filter((u) => !plant.units || plant.units.some((x) => x.unitId === u.id)).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
            </Field>
          )}
          {text('label', 'Bezeichnung', 'text')}
          {stock ? (<>
            <div className="row">
              {text('deliveredAt', 'Lieferdatum')}
              {text('invoiceDate', 'Rechnungsdatum (leer: Lieferdatum)')}
            </div>
            <div className="row">
              {text('quantity', 'Menge')}
              <Field label="Einheit der Menge" required {...formErrors.field('quantityUnit')}>
                <select value={form.quantityUnit} onChange={(e) => set('quantityUnit', STOCK_QUANTITY_OPTIONS.find((o) => o.value === e.target.value)?.value ?? '')}>
                  {STOCK_QUANTITY_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </Field>
              {service && text('amount', 'Rechnungsbetrag')}
            </div>
            {/* Heizung PR 11: für den Warmwasseranteil der Heizwert laut Rechnung, sonst die Zeile der Tabelle (§ 9 Abs. 3 HeizkostenV). */}
            <div className="row">
              {text('heatingValue', `Heizwert laut Rechnung (kWh je ${unitWordFor(form.quantityUnit)})`)}
              {form.heatingValue.trim() === '' && energy !== undefined && gradeOptions(energy).length > 0 && (
                <label className="field">
                  Steht kein Heizwert auf der Rechnung: Brennstoff laut Heizkostenverordnung
                  <select value={form.grade} onChange={(e) => set('grade', gradeOptions(energy ?? 'other').find((o) => o.value === e.target.value)?.value ?? '')}>
                    {(energy ? gradeOptions(energy) : []).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </label>
              )}
            </div>
          </>) : (<>
            <div className="row">
              {text('invoiceFrom', 'Rechnungszeitraum von')}
              {text('invoiceTo', 'bis')}
            </div>
            <div className="row">
              {service && text('amount', 'Rechnungsbetrag')}
              {text('fixed', 'davon fester Preisbestandteil (Grund-, Mess-, Verrechnungspreis)')}
              {text('energyKwh', 'Energie (kWh)')}
            </div>
            {/* Heizung PR 20: die Menge laut Rechnung, wie sie auf dem Beleg steht. */}
            <div className="row">
              {text('quantity', 'Menge')}
              <label className="field">
                Einheit
                <select aria-label="Einheit der Menge laut Rechnung" value={form.quantityUnit} onChange={(e) => set('quantityUnit', METERED_QUANTITY_OPTIONS.find((o) => o.value === e.target.value)?.value ?? '')}>
                  {METERED_QUANTITY_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </label>
            </div>
            {energy === 'gas' && (<>
              <label className="field">
                {GAS_BASIS_LABEL}
                <select aria-label={GAS_BASIS_LABEL} value={form.gasBasis} onChange={(e) => set('gasBasis', GAS_BASIS_OPTIONS.find((o) => o.value === e.target.value)?.value ?? '')}>
                  {GAS_BASIS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </label>
              <small className="muted">Steht bei der Umrechnung von m³ in kWh „Brennwert“ auf der Rechnung, wählen Sie „nach Brennwert“. Für den <Term id="gasCalorificBasis">Warmwasseranteil nach einer Formel</Term> hängt der Faktor davon ab.</small>
              {gasBasisMissing(form, view) && <NoticeBox level="warning" action={GAS_BASIS_MISSING} />}
            </>)}
          </>)}
          {/* Bei Strom einer Wärmepumpe gibt es keine CO₂-Kosten aufzuteilen (§ 2 Abs. 1 CO2KostAufG). */}
          {(plant.energy === undefined || asksCo2Facts({ energy: plant.energy, contracting: plant.contracting, heatGeneration: plant.heatGeneration ?? null })) && (
            <div className="row">
              {text('emissionsKg', 'CO₂-Ausstoß laut Rechnung (kg)')}
              {text('co2Cost', 'CO₂-Kosten laut Rechnung')}
              {text('emissionFactor', 'Emissionsfaktor laut Rechnung (kg CO₂ je kWh)')}
            </div>
          )}
          {/* Heizung PR 20: Teilmengen laut Rechnung (Stufe 3), etwa bei einer Preisänderung; nicht beim Vorrat. */}
          {!stock && (
            <div className="field-group">
              <div className="field-group-label">Teilmengen laut Rechnung, wenn die Rechnung Teilzeiträume mit eigener Menge und eigenem Betrag ausweist</div>
              {form.parts.map((p, i) => (
                <div className="row" key={i}>
                  {PART_FIELDS.map((f) => (
                    <label className="field" key={f.key}>
                      {f.label}
                      <input
                        aria-label={`Teilmenge ${i + 1}: ${f.label}`}
                        type={f.key === 'from' || f.key === 'to' ? 'date' : 'text'}
                        inputMode={f.key === 'from' || f.key === 'to' ? undefined : 'decimal'}
                        value={p[f.key]}
                        onChange={(e) => set('parts', form.parts.map((q, j) => (j === i ? { ...q, [f.key]: e.target.value } : q)))}
                      />
                    </label>
                  ))}
                  <button className="icon-btn danger" type="button" aria-label="Teilmenge entfernen" onClick={() => set('parts', form.parts.filter((_, j) => j !== i))}>🗑</button>
                </div>
              ))}
              <div className="row"><button className="btn small secondary field-add" type="button" onClick={() => set('parts', [...form.parts, EMPTY_PART])}>+ weitere Teilmenge</button></div>
            </div>
          )}
          {halfSplit && (
            <div className="row">
              {!stock && gasDelivered && text('gridFee', 'Netzentgelte laut Rechnung (€, ohne Entgelte des Messstellenbetreibers; § 40 Abs. 3 Nr. 4 EnWG)')}
              {text('bioCost', 'Biobrennstoff, Preisbestandteil nach § 3 Abs. 1 Nr. 6 CO2KostAufG (€)')}
            </div>
          )}
          {halfSplit && stock && <small className="muted">Bei Brennstoff aus dem Tank nur 0, wenn die Lieferung keinen Pflichtanteil an Biobrennstoff enthält. {STOCK_BIO_ONLY_ZERO}</small>}
          {!stock && (
            <details className="extra-details">
              <summary>Weitere Angaben</summary>
              {text('sharePercent', 'Anteil dieser Heizperiode am Verbrauch (%), wenn bekannt')}
            </details>
          )}
          {service && (
            <label className="checkline">
              <input type="checkbox" checked={form.usedByService} onChange={(e) => set('usedByService', e.target.checked)} />
              vom Messdienst angesetzt
            </label>
          )}
        </Drawer>
      )}
      <div ref={aiArea} tabIndex={-1}>
      {!view.closed && editing === null && (
        <div className="row">
          {reading === null ? (
            <label className="btn secondary">
              Rechnung mit KI auslesen
              <input type="file" className="sr-only" aria-label="Rechnung mit KI auslesen" accept="application/pdf,image/*" onChange={(e) => { const f = e.target.files?.[0]; if (f) void readInvoice(f) }} />
            </label>
          ) : <span className="muted">{progressText(reading === 'start' ? null : reading)}</span>}
        </div>
      )}
      {/* „Von Hand erfassen“ öffnet das Formular einer neuen Lieferung: Die Karte hat es selbst, und eine Lieferung
          trägt keinen Beleg; die Rechnung bleibt im Eingang. */}
      {!view.closed && editing === null && reading === null && kept && (
        <KeptReceipt failure={kept.failure} onManual={() => open(null)} onOpenSettings={onOpenAiSettings}
          onRetry={() => { aiArea.current?.focus(); void readInvoice(kept.file, kept.failure.file) }} />
      )}
      {!view.closed && editing === null && reading === null && !kept && storedOnly && (
        <div className="row" role="status">
          <span className="muted">{STORED_NOT_EVALUATED}</span>
          <button type="button" className="btn secondary" onClick={() => { aiArea.current?.focus(); void readInvoice(storedOnly.file, storedOnly.name) }}>Erneut versuchen</button>
        </div>
      )}
      </div>
    </Card>
  )
}

// Die Verknüpfung einer Position mit ihrer Lieferung (#309): ein Entwurf an der Zeile, erst „Speichern“ schickt
// ihn an die Position, danach lädt die Seite neu. Ein Fehler steht an der Zeile.
function LinkRow({ item, options, closed, onSaved }: {
  item: { id: string; description: string; fuelDeliveryId?: string | null }
  options: readonly { value: string; label: string }[]
  closed: boolean
  onSaved: () => void
}) {
  // Verschwindet die gewählte Lieferung aus der Liste, ist der Entwurf verworfen (Durchsicht zu #309, MUSS 2).
  const draft = useDraft(item.fuelDeliveryId ?? '', { scope: item.id, isValid: (v) => options.some((o) => o.value === v) })
  const what = `Lieferung zu „${item.description}“`
  const propertyId = useOptionalProperty()?.property?.id
  async function link(deliveryId: string) {
    await api(withProperty(`/api/costItems/${item.id}`, propertyId), { method: 'PUT', body: JSON.stringify({ fuelDeliveryId: deliveryId === '' ? null : deliveryId }) })
    onSaved()
  }
  return (
    <div className="row center">
      <label className="field">
        {item.description}
        <select aria-label={what} value={draft.value} disabled={closed || draft.saving} onChange={(e) => draft.set(options.find((o) => o.value === e.target.value)?.value ?? '')}>
          {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </label>
      <DraftActions draft={draft} onSave={link} what={what} />
    </div>
  )
}
