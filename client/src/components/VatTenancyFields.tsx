// Umsatzsteuer am Mietverhältnis (#316, Plan S1-4.2) im Seitenfenster der Stammdaten. Logik in vatForm.ts; die Fragen
// erscheinen in der Reihenfolge, in der die Antworten etwas entscheiden. Speichert nichts selbst: Jede Wahl ändert das
// Formular über `onChange`, gespeichert wird mit „Speichern“ im Fuß des Fensters. An einer Wohnung ohne gespeicherte
// Option zeigt der Baustein nichts. Am Stellplatz (#890, `vatModeOf`) dieselben Fragen ohne die Nutzung, mit eigenen
// Antworten zur Vereinbarung, zum Ende und zum Grund.
import type { UnitKind } from '../types'
import {
  VAT_ADVICE, VAT_AGREED_LABEL, VAT_AGREED_OPTIONS, VAT_CONSENT_LABEL, VAT_END_REASON_HINTS, VAT_END_REASON_OPTIONS,
  VAT_INVOICED_HINT, VAT_INVOICED_LABEL, VAT_INVOICED_OPTIONS, VAT_NO_SMALL_BUSINESS, VAT_ON_TOP_LABEL, VAT_ON_TOP_OPTIONS, onTopHint, VAT_ENTERED_HINT, VAT_ENTERED_LABEL, enteredReadings, VAT_ENTERED_NET, VAT_ENTERED_OPTIONS,
  VAT_LOST_REASON_OPTIONS, VAT_PARKING_END_REASON_HINTS, VAT_PARKING_ELSEWHERE, VAT_PARKING_LABEL, parkingEndReasonOptions, parkingLostReasonOptions, VAT_PARKING_NO_HINT, VAT_PARKING_OPTIONS, VAT_PARKING_YES_HINT, vatModeOf, VAT_UNTIL_LABEL, VAT_USAGE_HINT, lostTaxMissingHint, vatLostReasonLabel, vatStoredLostReasonLabel, type LostTax, VAT_USAGE_NO_TEXT, VAT_USAGE_OPTIONS, endReasonMissingHint, vatEndReasonLabel, vatQuestions, vatUsageLabel,
  type VatField, type VatForm,
} from '../vatForm'
import Field from './Field'
import { NoticeBox } from './Notice'
import MonthField from './MonthField'

type FieldProps = { id: string; error?: string; onFix: () => void }
type Props = {
  form: VatForm
  onChange: (next: VatForm) => void
  unitKind: UnitKind | null
  // #890, Nachprüfung 3: Die Einheit verlässt während einer Stufe parking per Staffel die Art Stellplatz (`parkingKindLeft`).
  parkingKindLeft?: boolean
  // Ausgestellte Rechnungen mit Steuer für Monate ab dem Ende (`issuedAfterOf`, aus dem Archiv); `null` ohne.
  issuedAfter: { count: number; vatCents: number } | null
  // Monate einer geltenden Rechnung mit Steuer vor dem Beginn bzw. ohne Option (`lostTaxOf`, N2); `null` ohne.
  lost?: LostTax | null
  start: string
  today: string
  // Durchsicht S1: die Beträge oben (Zeilen des Formulars) für die Vorschau zu netto oder brutto.
  amounts?: { baseRents: readonly { from: string; amount: string }[]; prepayments: readonly { from: string; amount: string }[] }
  field: (f: VatField) => FieldProps
}

export default function VatTenancyFields({ form, onChange, unitKind, parkingKindLeft, issuedAfter, lost = null, start, today, amounts, field }: Props) {
  const questions = vatQuestions(form, { unitKind, issuedAfter, lost, start })
  if (questions.length === 0) return null
  const set = (patch: Partial<VatForm>) => onChange({ ...form, ...patch })
  const pick = <T extends string>(options: readonly { value: T; label: string }[], value: string, fallback: T): T => options.find((o) => o.value === value)?.value ?? fallback
  const mode = vatModeOf(form, unitKind)
  const parking = mode !== 'opted'
  const agreedOptions = parking ? VAT_PARKING_OPTIONS : VAT_AGREED_OPTIONS
  const agreedHint = parking ? (form.agreed === 'yes' ? VAT_PARKING_YES_HINT : VAT_PARKING_NO_HINT) : form.agreed === 'yes' ? VAT_NO_SMALL_BUSINESS : undefined
  const endOptions = parking ? parkingEndReasonOptions(form.endReason) : VAT_END_REASON_OPTIONS
  const lostOptions = parking ? parkingLostReasonOptions(form.lostReason) : VAT_LOST_REASON_OPTIONS
  const reasonHint = (reason: Exclude<VatForm['endReason'], ''>): string | undefined => (parking ? VAT_PARKING_END_REASON_HINTS[reason] : undefined) ?? VAT_END_REASON_HINTS[reason]
  return (
    <div className="field-group">
      <div className="field-group-label">Umsatzsteuer</div>
      {(mode === 'parkingElsewhere' || (mode === 'parking' && parkingKindLeft === true)) && form.agreed === 'yes' && <NoticeBox level="warning" action={VAT_PARKING_ELSEWHERE} />}
      <Field label={parking ? VAT_PARKING_LABEL : VAT_AGREED_LABEL} hint={agreedHint}>
        <select value={form.agreed} onChange={(e) => set({ agreed: pick(agreedOptions, e.target.value, 'no') })}>
          {agreedOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </Field>
      {form.agreed === 'yes' && (
        <MonthField label="Umsatzsteuer ab Monat" placeholder="ab Einzug" value={form.from} start={start} today={today} {...field('vatFrom')} onChange={(from) => set({ from })} />
      )}
      {questions.includes('lostReason') && (
        <Field label={lost !== null ? vatLostReasonLabel(lost.from) : vatStoredLostReasonLabel(form.storedLostFrom ?? '')} hint={form.lostReason !== '' ? reasonHint(form.lostReason) : lost !== null ? lostTaxMissingHint(lost) : undefined}>
          <select value={form.lostReason} onChange={(e) => set({ lostReason: pick(lostOptions, e.target.value, '') })}>
            {lostOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>
      )}
      {questions.includes('lostConsentOn') && (
        <Field label={VAT_CONSENT_LABEL} {...field('vatLostConsentOn')}>
          <input type="date" value={form.lostConsentOn} onChange={(e) => set({ lostConsentOn: e.target.value })} />
        </Field>
      )}
      {questions.includes('usage') && (
        <>
          <Field label={vatUsageLabel(form.year)} hint={form.usage === 'no' ? VAT_USAGE_NO_TEXT : VAT_USAGE_HINT}>
            <select value={form.usage} onChange={(e) => set({ usage: pick(VAT_USAGE_OPTIONS, e.target.value, '') })}>
              {VAT_USAGE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </Field>
          {form.usage === 'yes' && (
            <Field label="Bestätigt am" required {...field('vatConfirmedOn')}>
              <input type="date" value={form.confirmedOn} onChange={(e) => set({ confirmedOn: e.target.value })} />
            </Field>
          )}
        </>
      )}
      {questions.includes('onTop') && (
        <Field label={VAT_ON_TOP_LABEL} required hint={onTopHint(form)} {...field('vatOnTop')}>
          <select value={form.onTop} onChange={(e) => set({ onTop: pick(VAT_ON_TOP_OPTIONS, e.target.value, '') })}>
            {VAT_ON_TOP_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>
      )}
      {questions.includes('entered') && (
        <Field label={VAT_ENTERED_LABEL} required hint={form.entered === 'net' ? VAT_ENTERED_NET : form.entered === '' ? VAT_ENTERED_HINT : undefined} {...field('vatEntered')}>
          <select value={form.entered} onChange={(e) => set({ entered: pick(VAT_ENTERED_OPTIONS, e.target.value, '') })}>
            {VAT_ENTERED_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>
      )}
      {questions.includes('entered') && amounts && enteredReadings(form, { start, today, ...amounts }).map((line) => <p key={line} className="muted m-0">{line}</p>)}
      {questions.includes('until') && (
        <MonthField label={VAT_UNTIL_LABEL} value={form.until} start={start} today={today} {...field('vatUntil')} onChange={(until) => set({ until })} />
      )}
      {questions.includes('endReason') && (
        <Field label={vatEndReasonLabel(form.until)} hint={form.endReason === '' ? (issuedAfter === null ? undefined : endReasonMissingHint(issuedAfter)) : reasonHint(form.endReason)}>
          <select value={form.endReason} onChange={(e) => set({ endReason: pick(endOptions, e.target.value, '') })}>
            {endOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>
      )}
      {questions.includes('consentOn') && (
        <Field label={VAT_CONSENT_LABEL} {...field('vatConsentOn')}>
          <input type="date" value={form.consentOn} onChange={(e) => set({ consentOn: e.target.value })} />
        </Field>
      )}
      {questions.includes('prepaymentInvoiced') && (
        <Field label={VAT_INVOICED_LABEL} hint={VAT_INVOICED_HINT}>
          <select value={form.prepaymentInvoiced} onChange={(e) => set({ prepaymentInvoiced: pick(VAT_INVOICED_OPTIONS, e.target.value, '') })}>
            {VAT_INVOICED_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>
      )}
      {form.agreed === 'yes' && <small className="muted">{VAT_ADVICE}</small>}
    </div>
  )
}
