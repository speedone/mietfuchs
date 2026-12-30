import type { PropertyKind, Settings } from '../types'
import { PROPERTY_KIND_LABELS } from '../types'
import { ACQUISITION_COST_LABEL, ACQUISITION_WARN_LABEL, inheritedFieldHint, RENT_EXTRA_PURPOSE, RENT_EXTRA_SUMMARY, rentExtraOpen, CABLE_LABELS, COMBINE_HINT, COMBINE_LABEL, RENT_ELSEWHERE_HINT, RENT_ELSEWHERE_LABEL, rentElsewhereSinceText, GROUND_TAX_FILE_NUMBER_MAX, PURCHASE_LABELS, showsRentedPart, purchaseHints, showsSpreadRest, TAX_HEADER_FIELDS, TAX_HEADER_LABELS, type CableAnswer, type PropertyField, type PropertyForm, type SpreadRestItem } from '../propertyForm'
import SpreadRestField from './SpreadRestField'
import Term from './Term'
import TightMarketField from './TightMarketField'
import RentCapField from './RentCapField'
import FederalStateField from './FederalStateField'
import IbanInput from './IbanInput'
import LockKeyFields from './LockKeyFields'
import { PROPERTY_LOCK_KEY_KINDS } from '../../../shared/lockKeys.ts'
import Field from './Field'
import PropertyVatFields from './PropertyVatFields'
import { pasteAsLine } from '../pasteLine'
import { addressFieldGap } from '../../../shared/invoiceAddress.ts'
import { showsVatSettings } from '../vatSettingsForm'
import type { FormErrors } from './ErrorSummary'
import { ACQUISITION_WARN_PERCENT_DEFAULT } from '../../../shared/acquisition.ts'
import { LAW_AS_OF, valueAt } from '../../../shared/law/register.ts'
import { estgAcquisitionRelated, yearsWord } from '../../../shared/law/estg.ts'
import type { PropertyPart } from '../focus'

// Die Felder eines Objekts, dieselben im Seitenfenster „Objekt anlegen“ (NewPropertyDrawer) und „Objekt bearbeiten“
// (PropertyCard), wie bei Wohnungen und Mietverhältnissen ein Formular für beides. Vorher legte ein schmales
// Fenster nur Name, Art und Adresse an, in anderer Reihenfolge und mit „Name“ statt „Bezeichnung“.
export default function PropertyFields({ form, setForm, errors, storedIban, spreadItems = [], sold = null, part = null, settings = null, rentElsewhereFrom, selfUse = false }: {
  form: PropertyForm
  setForm: (form: PropertyForm) => void
  errors: FormErrors<PropertyField>
  // Die gespeicherte IBAN des Objekts; ein neues hat keine.
  storedIban: string | null
  // Der gespeicherte Monat zu „Mieten in einem anderen Programm“ (#1119), nur zur Anzeige.
  rentElsewhereFrom?: string
  // Wird ein Teil selbst genutzt (#1148)? Nur dann fragt „Kauf“ nach dem vermieteten Teil. Ein neues Objekt hat noch keine Wohnungen.
  selfUse?: boolean
  // Die Kosten des Objekts, für das Ende der Verteilung (#262 PR 4); ein neues Objekt hat keine.
  spreadItems?: readonly SpreadRestItem[]
  // Das Jahr des Verkaufs, das ohne Eintrag für dieses Ende gilt (#1521).
  sold?: number | null
  // Der Teil, zu dem ein Sprung führt (#554): aufgeklappt, und das Fenster setzt den Fokus in sein erstes Feld
  // (`data-autofocus`, Drawer.tsx).
  part?: PropertyPart | null
  // Die Einstellungen (#761): An leeren Feldern steht, was aus ihnen geerbt wird.
  // Und für die Umsatzsteuer (#316): Der Abschnitt erscheint erst, wenn dort ein Status oder eine Nummer steht.
  settings?: (Pick<Settings, 'landlordName' | 'iban' | 'landlordAddress' | 'landlordContact'> & Partial<Pick<Settings, 'vatStatus' | 'taxNumber' | 'vatId'>>) | null
}) {
  const showsRest = showsSpreadRest(spreadItems, form.spreadRestSaved)
  return (
    <>
      <div className="field-grid">
        <Field label="Bezeichnung" required width="l" {...errors.field('name')}>
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="z. B. Mehrfamilienhaus Musterstraße" />
        </Field>
        <Field label="Adresse" width="l">
          <input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} placeholder="Straße Nr., PLZ Ort" />
        </Field>
        <Field label="Art">
          <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as PropertyKind })}>
            {(Object.keys(PROPERTY_KIND_LABELS) as PropertyKind[]).map((k) => <option key={k} value={k}>{PROPERTY_KIND_LABELS[k]}</option>)}
          </select>
        </Field>
        {/* Fristen nach Werktagen hängen an den Feiertagen am Ort (shared/deadlines.ts). */}
        <FederalStateField value={form.state} year={new Date().getFullYear()} onChange={(state) => setForm({ ...form, state })} />
        {/* #121: Bei einer Anlage ab dem 01.12.2021 war das TV-Signal nie umlagefähig. */}
        <Field label={<>Kabel- oder <Term id="cableTv">Antennenanlage</Term></>}>
          <select value={form.cable} onChange={(e) => setForm({ ...form, cable: e.target.value as CableAnswer })}>
            {(Object.keys(CABLE_LABELS) as CableAnswer[]).map((k) => <option key={k} value={k}>{CABLE_LABELS[k]}</option>)}
          </select>
        </Field>
      </div>
      {/* #946: nur Übersicht der Aufstellung, keine Zahl ändert sich; aus ist jede Position eine Zeile. */}
      <label className="checkline">
        <input type="checkbox" checked={form.combine} onChange={(e) => setForm({ ...form, combine: e.target.checked })} />
        <Term id="combinedPositions">{COMBINE_LABEL}</Term>
      </label>
      <p className="muted">{COMBINE_HINT}</p>
      {/* #1119: zugeklappt, denn die meisten führen die Mieten hier; den Monat bestimmt der Server. */}
      <details className="extra-details" open={part === 'rentElsewhere' || form.rentElsewhereSaved || undefined} data-autofocus={part === 'rentElsewhere' || undefined}>
        <summary>Mieteinzug</summary>
        <label className="checkline">
          <input type="checkbox" checked={form.rentElsewhere} onChange={(e) => setForm({ ...form, rentElsewhere: e.target.checked })} />
          <Term id="rentElsewhere">{RENT_ELSEWHERE_LABEL}</Term>
        </label>
        <p className="muted">{RENT_ELSEWHERE_HINT}{form.rentElsewhere && form.rentElsewhereSaved && rentElsewhereFrom ? ` ${rentElsewhereSinceText(rentElsewhereFrom)}` : ''}</p>
      </details>
      {/* #765: Was nur Mieterhöhung und § 43 GModG brauchen, zugeklappt. */}
      <details className="extra-details" open={rentExtraOpen(form) || undefined}>
        <summary>{RENT_EXTRA_SUMMARY}</summary>
        <small className="muted">{RENT_EXTRA_PURPOSE}</small>
        <div className="field-grid">
          {/* Heizung PR 18: § 5d CO2KostAufG, mit der Geltung der Verordnung. */}
          <TightMarketField value={form.tightMarket} from={form.tightMarketFrom} to={form.tightMarketTo} onChange={(c) => setForm({ ...form, ...c })} />
          {/* #191: Kappungsgrenze nach § 558 Abs. 3 BGB für die Mieterhöhung. */}
          <RentCapField value={form.rentCap} onChange={(rentCap) => setForm({ ...form, rentCap })} />
        </div>
      </details>
      {/* #1148: nur für den Bericht „Rendite und Geldfluss“, zugeklappt, solange nichts eingetragen ist. */}
      <details className="extra-details" open={part === 'purchase' || part === 'purchaseRented' || part === 'purchaseCosts' || Object.values(form.purchaseSaved).some((v) => v !== '')}>
        <summary>Kauf</summary>
        <p className="muted">
          Alles freiwillig und nur für den Bericht „Rendite und Geldfluss“. Abrechnung, Mietkonto und Steuer ändern sich dadurch nicht.
          Der Wert nur des Gebäudes gehört unter „Für die Steuer (Anlage V)“. Die Kaufnebenkosten zählen in der Mietrendite nach Kosten;
          gab es keine, tragen Sie 0 ein.
        </p>
        <div className="field-grid">
          <Field label={PURCHASE_LABELS.purchasePrice} width="s" {...errors.field('purchasePrice')} hint="Mit Grund und Boden, ohne Kaufnebenkosten.">
            <input inputMode="decimal" data-autofocus={part === 'purchase' || undefined} value={form.purchasePrice} onChange={(e) => setForm({ ...form, purchasePrice: e.target.value })} />
          </Field>
          <Field label={<><Term id="purchaseCosts">Kaufnebenkosten</Term> (€)</>} width="s" {...errors.field('purchaseCosts')} hint="Etwa Grunderwerbsteuer, Notar, Grundbuch und Makler.">
            <input inputMode="decimal" data-autofocus={part === 'purchaseCosts' || undefined} value={form.purchaseCosts} onChange={(e) => setForm({ ...form, purchaseCosts: e.target.value })} />
          </Field>
          {/* Beim Sprung hierher gleich da: Die Wohnungen laden nach dem Fenster, und der Fokus fände das Feld sonst nicht */}
          {(part === 'purchaseRented' || showsRentedPart(selfUse, form)) && (
            <Field label={PURCHASE_LABELS.rentedPurchasePrice} width="s" {...errors.field('rentedPurchasePrice')}
              hint={selfUse || part === 'purchaseRented' ? 'Sie nutzen einen Teil selbst: der Anteil am Kaufpreis für die vermieteten Räume, etwa nach Wohnfläche. Auf ihn bezieht sich dann die Rendite.' : 'Zählt nur, wenn Sie einen Teil selbst nutzen. Das ist zurzeit bei keiner Wohnung eingetragen.'}>
              <input inputMode="decimal" data-autofocus={part === 'purchaseRented' || undefined} value={form.rentedPurchasePrice} onChange={(e) => setForm({ ...form, rentedPurchasePrice: e.target.value })} />
            </Field>
          )}
        </div>
        <div role="status">{purchaseHints(form).map((t) => <div key={t} className="warn">{t}</div>)}</div>
      </details>
      {/* #96 PR 2 (Entwurf B3): Kopf der Anlage V, zugeklappt, solange nichts eingetragen ist. */}
      <details className="extra-details" open={part === 'tax' || part === 'spreadRest' || TAX_HEADER_FIELDS.some((f) => form.taxSaved[f] !== '') || form.spreadRestSaved !== '' || form.acquisitionCostSaved !== ''} data-autofocus={part === 'tax' || undefined}>
        <summary>Für die Steuer (Anlage V)</summary>
        <p className="muted">
          Alles freiwillig; die Steuerübersicht zeigt es im Kopf der Anlage V. Liegen die Gebäude dieses Objekts auf
          verschiedenen Grundstücken, geben Sie je Grundstück eine eigene Anlage V ab; teilen Sie die Zahlen dann bitte mit
          Ihrem Steuerberater auf.
        </p>
        <div className="field-grid">
          <Field label={TAX_HEADER_LABELS.groundTaxFileNumber} width="m" hint="Steht auf dem Grundsteuermessbescheid. In der Anlage V ohne Sonderzeichen." {...errors.field('groundTaxFileNumber')}>
            <input value={form.groundTaxFileNumber} maxLength={GROUND_TAX_FILE_NUMBER_MAX} onChange={(e) => setForm({ ...form, groundTaxFileNumber: e.target.value })} />
          </Field>
          {TAX_HEADER_FIELDS.filter((f) => f !== 'groundTaxFileNumber').map((f) => (
            <Field key={f} label={TAX_HEADER_LABELS[f]} {...errors.field(f)}
              hint={f === 'ownershipTransferOn' ? <>Übergang von Besitz, Nutzen und Lasten; ab hier laufen die {yearsWord(valueAt(estgAcquisitionRelated, LAW_AS_OF).years)} Jahre für <Term id="acquisitionRelatedCosts">anschaffungsnahe Herstellungskosten</Term>.</> : undefined}>
              <input type="date" value={form[f]} onChange={(e) => setForm({ ...form, [f]: e.target.value })} />
            </Field>
          ))}
        </div>
        {/* #801 PR 7 (Entwurf 8.3): Mit den Anschaffungskosten rechnet die Steuerübersicht die Summe zur 15-%-Grenze. */}
        <div className="field-grid">
          <Field label={ACQUISITION_COST_LABEL} width="s" {...errors.field('acquisitionCost')}
            hint={<>Ohne Grund und Boden, ohne Umsatzsteuer. Dann rechnet die Steuerübersicht die Summe für <Term id="acquisitionRelatedCosts">anschaffungsnahe Herstellungskosten</Term>.</>}>
            <input inputMode="decimal" value={form.acquisitionCost} onChange={(e) => setForm({ ...form, acquisitionCost: e.target.value })} />
          </Field>
          <Field label={ACQUISITION_WARN_LABEL} width="s" hint={`Leer heißt ${ACQUISITION_WARN_PERCENT_DEFAULT} %.`} {...errors.field('acquisitionWarn')}>
            <input inputMode="numeric" value={form.acquisitionWarn} placeholder={String(ACQUISITION_WARN_PERCENT_DEFAULT)} onChange={(e) => setForm({ ...form, acquisitionWarn: e.target.value })} />
          </Field>
        </div>
        {/* #262 PR 4 (E-7): nur mit einer verteilten Position oder einem gespeicherten Jahr. */}
        {showsRest && <SpreadRestField jumped={part === 'spreadRest'} value={form.spreadRestYear} saved={form.spreadRestSaved} items={spreadItems} sold={sold} onChange={(spreadRestYear) => setForm({ ...form, spreadRestYear })} />}
      </details>
      <LockKeyFields rows={form.lockKeys} kinds={PROPERTY_LOCK_KEY_KINDS} errorOf={errors.field} onRemoved={errors.clear} onChange={(lockKeys) => setForm({ ...form, lockKeys })}
        hint="Was es für das ganze Haus gibt, etwa Generalschlüssel oder Heizungsraum. Die Schlüssel einer Wohnung tragen Sie an der Wohnung ein." />
      {/* #316 S1-4.2: eigene Angaben zur Umsatzsteuer, nur mit Angaben in Einstellungen oder Objekt. */}
      <PropertyVatFields form={form.vat} onChange={(vat) => setForm({ ...form, vat })} saved={form.vatSaved} landlord={settings} field={(f) => errors.field(f)} jumped={part === 'vat'} />
      <details className="extra-details" open={part === 'landlord' || form.own} data-autofocus={part === 'landlord' || undefined}>
        <summary>Abweichender Vermieter oder Bankverbindung</summary>
        <p className="muted">
          Etwa beim Haus der Eltern oder einer Erbengemeinschaft. Ohne Haken, und für jedes leere Feld,
          gelten Vermieter, IBAN, Zahlungsfrist, Anschrift und Kontakt aus den Einstellungen.
        </p>
        <label className="checkline">
          <input type="checkbox" checked={form.own} onChange={(e) => setForm({ ...form, own: e.target.checked })} />
          Für dieses Objekt abweichend
        </label>
        {form.own && (
          <div className="field-grid">
            <Field label="Vermieter" width="l" hint={inheritedFieldHint('landlordName', form.landlordName, settings)}>
              <input value={form.landlordName} onChange={(e) => setForm({ ...form, landlordName: e.target.value })} />
            </Field>
            <IbanInput label="IBAN" value={form.iban} stored={storedIban} onChange={(iban) => setForm({ ...form, iban })} hint={inheritedFieldHint('iban', form.iban, settings)} {...errors.field('iban')} />
            <Field label="Zahlungsfrist (Tage)" width="s" {...errors.field('paymentDeadlineDays')}>
              <input inputMode="numeric" value={form.paymentDeadlineDays} onChange={(e) => setForm({ ...form, paymentDeadlineDays: e.target.value })} />
            </Field>
            {/* Teil 2 von #415: Rücksendeangabe und Fußzeile des Briefs */}
            {/* #761: Leer geerbt; das Feld nennt, was aus den Einstellungen kommt. */}
            <Field label="Anschrift des Vermieters" width="l" hint={addressFieldGap(form.landlordAddress, form.vat.own === 'own' || showsVatSettings(settings)) ?? inheritedFieldHint('landlordAddress', form.landlordAddress, settings)}>
              <input value={form.landlordAddress} onChange={(e) => setForm({ ...form, landlordAddress: e.target.value })} onPaste={pasteAsLine((landlordAddress) => setForm({ ...form, landlordAddress }))} placeholder="Straße Nr., PLZ Ort" />
            </Field>
            <Field label="Kontakt" width="l" hint={inheritedFieldHint('landlordContact', form.landlordContact, settings)}>
              <input value={form.landlordContact} onChange={(e) => setForm({ ...form, landlordContact: e.target.value })} placeholder="Telefon oder E-Mail" />
            </Field>
          </div>
        )}
      </details>
    </>
  )
}
